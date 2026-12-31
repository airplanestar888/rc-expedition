
import * as THREE from 'three';
import { CHALLENGE_CLEARING, clearingMask, hikingTrailMask, onFootbridge } from './trail-layout.js';
import { loopDistance } from './forest-loop.js';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const TAU = Math.PI * 2;
const FRONT_CENTRE = [[-7, 0.60], [-5.7, 0.16], [-4.6, -0.69], [-3.4, -1.53],
  [-2.5, -1.58], [-1.4, -1.27], [-0.56, -1.06], [0.47, -1.25], [1.60, -1.95],
  [2.63, -2.53], [3.5, -2.67], [5.4, -3.09]];

function rand(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}

function lineX(z) {
  for (let i = 1; i < FRONT_CENTRE.length; i++) {
    const [a, ax] = FRONT_CENTRE[i - 1], [b, bx] = FRONT_CENTRE[i];
    if (z <= b) return THREE.MathUtils.lerp(ax, bx, THREE.MathUtils.clamp((z - a) / (b - a), 0, 1));
  }
  return FRONT_CENTRE.at(-1)[1];
}

class PlantBuilder {
  constructor() {
    this.positions = [];
    this.uvs = [];
    this.colors = [];
    this.bend = [];
    this.indices = [];
  }

  blade({ origin, azimuth, length, spread, rise, droop, contour, atlas, segments = 6, roll = 0, twist = 0, tint, bladeBend = 1 }) {
    const base = this.positions.length / 3;
    const sx = Math.cos(azimuth), sz = Math.sin(azimuth);
    const fx = -sz, fz = sx;
    const [left, top, right, bottom] = atlas;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const bend = t * t;
      const along = length * spread * (0.32 * t + 0.68 * t * t);
      const y = length * (rise * t - droop * Math.pow(t, 2.28));
      const lateral = roll * length * t * t;
      const width = length * contour(t);
      for (let side = -1; side <= 1; side++) {
        const x = origin[0] + fx * along + sx * (lateral + side * width);
        const z = origin[2] + fz * along + sz * (lateral + side * width);
        const crease = (side ? -Math.sin(t * Math.PI) * width * 0.24 : width * 0.07);
        this.positions.push(x, origin[1] + y + crease + side * (lateral * 0.25 + width * twist * t), z);
        this.uvs.push(THREE.MathUtils.lerp(left, right, (side + 1) / 2),
          1 - THREE.MathUtils.lerp(bottom, top, t));
        const vein = side === 0 ? 1 : 0.91;
        const tone = THREE.MathUtils.lerp(0.68, 1.06, t) * vein;
        this.colors.push(tint[0] * tone, tint[1] * tone, tint[2] * tone);
        this.bend.push(bend * bladeBend);
      }
      if (i) {
        const j = base + 3 * (i - 1);
        this.indices.push(j, j + 3, j + 1, j + 1, j + 3, j + 4,
          j + 1, j + 4, j + 2, j + 2, j + 4, j + 5);
      }
    }
  }

  finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setAttribute('leafBend', new THREE.Float32BufferAttribute(this.bend, 1));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

const FERN_UV = [
  [0.086, 0.102, 0.221, 0.950],
  [0.309, 0.020, 0.469, 0.772],
  [0.713, 0.103, 0.853, 0.908],
];
const TWIG_UV = [0.500, 0.028, 0.842, 0.661];
const UNIT_UV = [0, 0, 1, 1];

function fernClump(seed, count) {
  const rng = rand(seed);
  const plants = new PlantBuilder();
  for (let i = 0; i < count; i++) {
    const height = 0.40 + rng() * 0.31;
    plants.blade({ origin: [0, 0.003, 0], azimuth: TAU * i / count + 0.55 * rng(),
      length: height, spread: 0.80 + rng() * 0.26, rise: 0.86 + rng() * 0.34, droop: 0.62 + rng() * 0.30,
      twist: (i % 2 ? 1 : -1) * (0.35 + 0.4 * ((i * 0.618) % 1)), contour: () => 0.103, atlas: FERN_UV[i % 3], segments: 7, roll: (rng() - 0.5) * 0.25,
      tint: [0.86 + rng() * 0.18, 0.98 + rng() * 0.13, 0.78 + rng() * 0.16] });
  }
  return plants.finish();
}

function grassClump(seed, blades) {
  const rng = rand(seed);
  const builder = new PlantBuilder();
  for (let i = 0; i < blades; i++) {
    const length = 0.075 + rng() * 0.19;
    builder.blade({ origin: [(rng() - 0.5) * 0.064, -0.005, (rng() - 0.5) * 0.064],
      azimuth: rng() * TAU, length, spread: 0.38 + rng() * 0.56, rise: 0.91 + rng() * 0.25, droop: 0.13 + rng() * 0.36,
      contour: t => 0.024 * Math.pow(1 - t, 0.6) + 0.001, atlas: UNIT_UV, segments: 2,
      roll: (rng() - 0.5) * 0.42, tint: [0.52 + rng() * 0.46, 0.60 + rng() * 0.34, 0.36 + rng() * 0.30] });
  }
  return builder.finish();
}

function leafySpray(seed, canopy) {
  const rng = rand(seed);
  const builder = new PlantBuilder();
  const count = canopy ? 8 : 7;
  for (let i = 0; i < count; i++) {
    const length = canopy ? 0.64 + rng() * 0.32 : 0.15 + rng() * 0.26;
    builder.blade({ origin: [(rng() - 0.5) * length * 0.27, 0.02 + rng() * length * 0.16,
      (rng() - 0.5) * length * 0.29], azimuth: (i * 2.399 + rng() * 0.35) % TAU,
      length, spread: 0.79 + rng() * 0.25, rise: 0.45 + rng() * 0.35,
      droop: canopy ? 0.46 + rng() * 0.63 : 0.19 + rng() * 0.31, contour: () => 0.27,
      atlas: TWIG_UV, segments: canopy ? 3 : 4, roll: (rng() - 0.5) * 0.58,
      tint: [0.79 + rng() * 0.24, 0.87 + rng() * 0.17, 0.69 + rng() * 0.18], bladeBend: canopy ? 1.38 : 0.94 });
  }
  return builder.finish();
}

const WIND_HEADER = `
attribute float leafBend;
uniform float uLeafTime;
uniform float uLeafWind;
`;

const WIND = `
#include <begin_vertex>
vec3 pivot = vec3(0.0);
#ifdef USE_INSTANCING
  pivot = instanceMatrix[3].xyz;
#endif
float phase = uLeafTime * 1.39 + pivot.x * 1.60 + pivot.z * 1.09 + position.z * 2.7;
float secondary = sin(uLeafTime * 2.77 + pivot.z * 2.01 - pivot.x * 2.33);
transformed.x += leafBend * uLeafWind * (sin(phase) * 0.72 + secondary * 0.28);
transformed.z += leafBend * uLeafWind * cos(phase * 0.81 + 1.3) * 0.67;
transformed.y += leafBend * uLeafWind * secondary * 0.25;
`;

function foliageMaterials({ map, color, time, amplitude, alphaCut, sightline }) {
  const material = new THREE.MeshStandardMaterial({
    name: 'Living forest foliage', map, color, roughness: 0.73, vertexColors: true,
    alphaTest: alphaCut, side: THREE.DoubleSide,
  });
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking, map, alphaTest: alphaCut, side: THREE.DoubleSide,
  });
  for (const target of [material, depth]) {
    target.onBeforeCompile = shader => {
      shader.uniforms.uLeafTime = time;
      // The shadow map refreshes only a few times a second while parked. Keep its
      // leaves still, otherwise their shadows jump instead of swaying.
      shader.uniforms.uLeafWind = { value: target === depth ? 0 : amplitude };
      shader.vertexShader = WIND_HEADER + shader.vertexShader.replace('#include <begin_vertex>', WIND);
      if (target === material) {
        if (sightline) {
          shader.uniforms.uChaseEye = sightline.eye;
          shader.uniforms.uChaseTruck = sightline.truck;
          shader.vertexShader = 'varying vec3 vLeafWorld;\n' + shader.vertexShader.replace('#include <project_vertex>',
            `vec4 leafWorld = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              leafWorld = instanceMatrix * leafWorld;
            #endif
            vLeafWorld = (modelMatrix * leafWorld).xyz;
            #include <project_vertex>`);
          shader.fragmentShader = 'varying vec3 vLeafWorld; uniform vec3 uChaseEye; uniform vec3 uChaseTruck;\n' +
            shader.fragmentShader.replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
            vec3 sight = uChaseTruck - uChaseEye;
            float along = dot(vLeafWorld - uChaseEye, sight) / max(dot(sight, sight), 0.001);
            float gap = length(vLeafWorld - mix(uChaseEye, uChaseTruck, clamp(along, 0.0, 1.0)));
            float window = (1.0 - smoothstep(0.12, 0.29, gap)) * (1.0 - smoothstep(1.00, 1.16, along));
            float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (window > 0.0 && grain < window) discard;`);
        }
        // Leaves are thin, so light both faces as the upper one. Flipped normals
        // made every frond seen from the side or below turn black.
        shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>',
          '#include <normal_fragment_maps>\nvec3 leafUp = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;\nnormal *= dot(normal, leafUp) < 0.0 ? -1.0 : 1.0;\nnormal = normalize(mix(normal, leafUp, 0.42));');
        // Thin leaves retain a controlled amount of transmitted sky light.
        shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>',
          '#include <aomap_fragment>\nreflectedLight.indirectSpecular *= vec3(0.62, 0.60, 0.40);\nfloat leafTransmission = 0.40 + 0.60 * max(0.0, -dot(normal, normalize((viewMatrix * vec4(0.43, 0.80, -0.40, 0.0)).xyz)));\nreflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.66, 0.54, 0.26) * leafTransmission;');
      }
    };
    target.customProgramCacheKey = () => 'living-foliage-' + target.type + (sightline && target === material ? '-chase' : '');
  }
  return { material, depth };
}

function plantShape(shape, material, rows, kind, groups, size = 4.5) {
  const tiles = new Map();
  for (const row of rows) {
    const key = Math.floor(row[0] / size) + ',' + Math.floor(row[2] / size);
    if (!tiles.has(key)) tiles.set(key, []);
    tiles.get(key).push(row);
  }
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const result = [];
  for (const tile of tiles.values()) {
    const mesh = new THREE.InstancedMesh(shape, material.material, tile.length);
    mesh.name = kind + ' instances';
    mesh.customDepthMaterial = material.depth;
    mesh.castShadow = kind !== 'Grass';
    mesh.receiveShadow = true;
    tile.forEach(([x, y, z, scale, yaw, pitch, roll, shade], id) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(pitch, yaw, roll, 'YXZ');
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(id, dummy.matrix);
      tint.setRGB(0.71 + shade * 0.26, 0.73 + shade * 0.29, 0.61 + shade * 0.35);
      mesh.setColorAt(id, tint);
    });
    mesh.computeBoundingSphere();
    mesh.boundingSphere.radius += 0.22;
    groups.add(mesh);
    result.push(mesh);
  }
  return result;
}

function terrainHeight(terrain, x, z) {
  return terrain.cast({ x, y: 3.4, z }, DOWN, 4.5);
}

function branchData(rows, link) {
  const p = [], index = [], field = [];
  const start = new THREE.Vector3();
  const end = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const point = new THREE.Vector3();
  for (const r of rows) {
    start.set(r[0], r[1], r[2]);
    end.set(r[3], r[4], r[5]);
    direction.subVectors(end, start).normalize();
    right.crossVectors(direction, UP).normalize();
    up.crossVectors(right, direction).normalize();
    const first = p.length / 3;
    const segment = 4, sides = 6;
    for (let j = 0; j <= segment; j++) {
      const t = j / segment;
      centre.lerpVectors(start, end, t);
      centre.y -= Math.sin(t * Math.PI) * 0.15;
      const radius = r[6] * Math.pow(1.0 - t, 0.72) + 0.005;
      for (let k = 0; k < sides; k++) {
        const a = k * TAU / sides;
        point.copy(centre).addScaledVector(right, Math.cos(a) * radius).addScaledVector(up, Math.sin(a) * radius);
        p.push(point.x, point.y, point.z);
        field.push(r[7], t * 0.65, 0.88, link);
        if (j) {
          const v = first + (j - 1) * sides + k, next = first + (j - 1) * sides + (k + 1) % sides;
          index.push(v, next, next + sides, v, next + sides, v + sides);
        }
      }
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  shape.setAttribute('forestData', new THREE.Float32BufferAttribute(field, 4));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}

export async function growForest({ visual, terrain, trunks, path, bark, software, outer }) {
  const loader = new THREE.TextureLoader();
  const [fernMap, canopyMap] = await Promise.all([
    loader.loadAsync(path + 'fern-foliage.webp'), loader.loadAsync(path + 'canopy-foliage.webp'),
  ]);
  for (const texture of [fernMap, canopyMap]) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = software ? 2 : 6;
  }
  const group = new THREE.Group();
  group.name = 'Instanced forest canopy and understory';
  visual.add(group);
  const time = { value: 0 };
  const sightline = { eye: { value: new THREE.Vector3() }, truck: { value: new THREE.Vector3() } };
  const rng = rand(741623);
  const plants = { Ferns: [], Grass: [], Understory: [], Canopy: [] };
  const photoPlant = (map, color, amplitude, alphaCut, cutaway = false) =>
    foliageMaterials({ map, color, time, amplitude, alphaCut, sightline: cutaway ? sightline : null });
  const materials = {
    Ferns: photoPlant(fernMap, '#d2d9a1', 0.045, 0.35, true),
    Grass: photoPlant(null, '#66753a', 0.031, 0),
    Understory: photoPlant(canopyMap, '#b8cd90', 0.038, 0.48, true),
    Canopy: photoPlant(canopyMap, '#c8d494', 0.077, 0.48),
  };
  function place(kind, x, z, scale, placement = 'forest') {
    if (terrain.waterHeight(x, z) != null || (!terrain.road && onFootbridge(x, z))) return;
    if (placement === 'forest' && (terrain.trailMask ?? hikingTrailMask)(x, z) > (kind === 'Grass' ? 0.55 : 0.08)) return;
    if (placement !== 'clearing' && terrain.routeDistance?.(x, z) < (kind === 'Grass' ? 0.45 : 0.55)) return;
    if (terrain.challenge && kind !== 'Grass' && clearingMask(x, z) > 0.24) return;
    const hit = terrainHeight(terrain, x, z);
    if (!hit || hit.normal.y < 0.48 || hit.timeOfImpact < 0.67) return;
    if (trunks.some(tree => Math.hypot(x - tree.x, z - tree.z) < tree.radius * 0.84)) return;
    const y = 3.4 - hit.timeOfImpact - 0.007;
    plants[kind].push([x, y, z, scale, rng() * TAU, (rng() - 0.5) * 0.14,
      (rng() - 0.5) * 0.20, rng()]);
  }
  const heroFerns = [
    [-3.13, 2.58, 1.02], [-3.14, 2.06, 0.86], [-1.96, 2.22, 0.84], [-1.51, 1.82, 0.76],
    [-3.42, 2.22, 1.04], [-3.72, 1.85, 0.59], [-3.21, 1.65, 0.79], [-2.93, 1.41, 0.63],
    [-1.27, 2.41, 1.06], [-0.87, 2.18, 0.68], [-0.85, 1.83, 0.80], [-0.45, 1.30, 0.66],
    [-2.34, 0.73, 0.71], [-2.02, -0.15, 0.67], [-2.58, -0.93, 0.85], [-2.74, -1.27, 0.59],
    [-0.36, -1.15, 0.67], [-0.59, -1.69, 0.76], [-2.86, -2.12, 0.92], [-2.62, -2.66, 0.80],
    [-0.30, -2.86, 0.88], [0.57, -2.54, 0.72], [0.71, -0.68, 0.96], [2.94, -0.62, 0.84],
  ];
  for (const [x, z, scale] of heroFerns) place('Ferns', x, z, scale);
  for (let i = 0; i < 111; i++) {
    const tree = trunks[i % trunks.length];
    const angle = rng() * TAU;
    const reach = 0.55 + rng() * 1.3;
    const x = tree.x + Math.sin(angle) * reach;
    const z = tree.z + Math.cos(angle) * reach;
    if (x < -5.85 || x > 5.98 || z < -6.75 || z > 5.14 || Math.abs(x - lineX(z)) < 0.72) continue;
    if (z > -2.01 && z < 0.16 && Math.abs(x - 1.93) < 0.68) continue;
    place(i % 4 === 0 ? 'Ferns' : 'Understory', x, z, 0.43 + rng() * 0.57);
  }
  for (let i = 0; i < 755; i++) {
    const z = -5.92 + rng() * 10.98;
    const focus = i % 3 > 0;
    const x = focus ? lineX(z) + (rng() < 0.5 ? -1 : 1) * (0.60 + rng() * 1.55) : -5.82 + rng() * 11.81;
    if (x < -5.92 || x > 6.01 || Math.abs(x - lineX(z)) < 0.52) continue;
    place('Grass', x, z, 0.46 + rng() * 0.60);
  }
  // The easy loop has its own verge. Plant along it in loose drifts and leave
  // the driving line and the view across the bends open.
  if (terrain.routeDistance) {
    for (let i = 0; i < 5500; i++) {
      const x = rng()*24-12, z = rng()*20-10;
      const d = terrain.routeDistance(x,z);
      if (d < 1 || (d > 2 && rng() < .56)) continue;
      place(i%15 === 0 ? 'Ferns' : i%9 === 0 ? 'Understory' : 'Grass', x,z,.44+.61*rng());
    }
  } else if (terrain.trailMask) {
    for (let i = 0; i < 1500; i++) {
      const x = -5.5 + rng() * 11, z = -5.1 + rng() * 9.9;
      const verge = terrain.road ? terrain.road.distance(x, z) + 0.2 : Math.abs(loopDistance(x, z));
      const drift = Math.sin(x * 1.9 + 0.7) * Math.cos(z * 2.3) + 0.5 * Math.sin(x * 4.1 - z * 3.3);
      if (verge < 0.66 || drift < 0.05 + rng() * 0.7) continue;
      const kind = verge > 0.95 && i % 13 === 0 ? 'Ferns' : verge > 0.88 && i % 7 === 0 ? 'Understory' : 'Grass';
      place(kind, x, z, kind === 'Grass' ? 0.40 + rng() * 0.62 : 0.42 + rng() * 0.46);
    }
  }
  if (terrain.challenge) {
    for (const side of [-1, 1]) {
      for (let x = -5.45; x < 1.45; x += 0.24) {
        const z = 2.66 + side * (0.58 + rng() * 0.27);
        place('Understory', x, z, 1.1 + rng() * 1.05, 'verge');
        if (rng() > 0.35) place('Ferns', x + 0.12, z, 0.74 + rng() * 0.39, 'verge');
      }
      for (let z = -3.72; z < -1.86; z += 0.24) {
        const x = 1.92 + side * (0.58 + rng() * 0.32);
        place('Understory', x, z, 1.05 + rng() * 0.82, 'verge');
      }
    }
    const meadow = CHALLENGE_CLEARING;
    for (let x = meadow.x - meadow.rx; x <= meadow.x + meadow.rx; x += 0.14) {
      for (let z = meadow.z - meadow.rz; z <= meadow.z + meadow.rz; z += 0.14) {
        const px = x + (rng() - 0.5) * 0.11;
        const pz = z + (rng() - 0.5) * 0.11;
        if (rng() < clearingMask(px, pz)) place('Grass', px, pz, 0.26 + rng() * 0.24, 'clearing');
      }
    }
  }
  const branches = [];
  for (const [i, tree] of trunks.entries()) {
    const height = tree.top - tree.bottom;
    if (height < 2.2) continue;
    for (let k = 0; k < 6; k++) {
      const angle = k * TAU / 3 + rng() * 1.12 + i * 2.21;
      const reach = 0.82 + rng() * 0.83;
      const y = tree.bottom + height * (0.56 + k % 3 * 0.11 + (k > 2 ? 0.035 : 0));
      const xEnd = tree.x + reach * Math.cos(angle);
      const zEnd = tree.z + reach * Math.sin(angle);
      const yEnd = y + 0.23 + rng() * 0.28;
      branches.push([tree.x, y, tree.z, xEnd, yEnd, zEnd, 0.041 + rng() * 0.040, rng()]);
      for (let j = 0; j < 5; j++) {
        const a = angle + (rng() - 0.5) * 1.35;
        const d = reach * (0.39 + 0.24 * j);
        plants.Canopy.push([tree.x + Math.cos(a) * d, yEnd + rng() * 0.45,
          tree.z + Math.sin(a) * d, 0.68 + rng() * 0.69, rng() * TAU,
          (rng() - 0.5) * 0.54, (rng() - 0.5) * 0.44, rng()]);
      }
    }
  }
  // Lower boughs frame the water and leave the travel corridor open. They are
  // sited for the creek terrain, as are the hanging sprays below.
  for (const side of terrain.road ? [] : [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = 0.70 - i * 1.02;
      const x = lineX(z) + side * (1.57 + rng() * 0.72);
      const y = 2.72 + i * 0.19 + rng() * 0.22;
      const tree = trunks.reduce((best, t) =>
        Math.hypot(t.x - x, t.z - z) < Math.hypot(best.x - x, best.z - z) ? t : best, trunks[0]);
      branches.push([tree.x, y - 0.2, tree.z, x - side * 0.69, y + 0.11, z, 0.055, rng()]);
      for (let j = 0; j < 5; j++) {
        plants.Canopy.push([x - side * 0.28 * j, y + 0.13 * rng(), z + (rng() - 0.5) * 0.85,
          0.86 + 0.30 * rng(), rng() * TAU, (rng() - 0.5) * 0.67, (rng() - 0.5) * 0.50, rng()]);
      }
    }
  }
  // Hand-sited hanging sprays frame the chase view while staying above it.
  for (const [ax, ay, az, bx, by, bz] of terrain.road ? [] : [
    [-0.68, 2.28, 1.46, -1.79, 2.05, 0.28],
    [-3.39, 2.39, 1.90, -2.96, 2.06, 0.22],
    [-2.69, 2.50, -2.55, -2.13, 2.16, -1.58],
    [0.05, 2.48, -1.5, -0.78, 2.15, -0.62],
    [1.22, 2.38, -3.33, 0.57, 2.05, -2.04],
  ]) {
    branches.push([ax, ay, az, bx, by, bz, 0.048, rng()]);
    for (let i = 0; i < 7; i++) {
      const t = 0.36 + 0.09 * i;
      plants.Canopy.unshift([THREE.MathUtils.lerp(ax, bx, t) + (rng() - 0.5) * 0.63,
        THREE.MathUtils.lerp(ay, by, t) + (rng() - 0.5) * 0.28, THREE.MathUtils.lerp(az, bz, t),
        0.58 + rng() * 0.50, rng() * TAU, (rng() - 0.5) * 0.74, (rng() - 0.5) * 0.45, 0.34 + rng() * 0.49]);
    }
  }
  const limbs = new THREE.Mesh(branchData(branches, 0.23), bark);
  limbs.name = 'Canopy boughs';
  limbs.castShadow = true;
  limbs.receiveShadow = true;
  group.add(limbs);

  const batches = [
    ...plantShape(fernClump(128, 8), materials.Ferns, plants.Ferns, 'Ferns', group),
    ...plantShape(grassClump(301, 15), materials.Grass, plants.Grass, 'Grass', group),
    ...plantShape(leafySpray(402, false), materials.Understory, plants.Understory, 'Understory', group),
    ...plantShape(leafySpray(602, true), materials.Canopy, plants.Canopy, 'Canopy', group),
  ];
  if (outer) {
    for (const [kind, shape] of [['Ferns', fernClump(77, 6)], ['Understory', leafySpray(402, false)], ['Canopy', leafySpray(602, true)]]) {
      const added = plantShape(shape, materials[kind], outer[kind], 'Outer ' + kind, group, 9);
      for (const mesh of added) mesh.castShadow = false;
      batches.push(...added);
    }
  }
  return { update(dt, eye, truck) {
    time.value += dt;
    sightline.eye.value.copy(eye);
    sightline.truck.value.copy(truck).y += 0.12;
  },
    active: () => batches.reduce((n, mesh) => n + mesh.count, 0),
    counts: Object.fromEntries(Object.entries(plants).map(([name, items]) => [name, items.length])) };
}

