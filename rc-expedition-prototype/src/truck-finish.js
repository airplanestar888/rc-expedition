import * as THREE from 'three';
import { FOREST_SUN } from './forest-atmosphere.js';

const GRAIN = 32;
const clamp = THREE.MathUtils.clamp;

// How each family of materials wears. Bump is a slope, dust and rim are amounts.
const FINISH = {
  paint: { bump: 0.045, wear: 0.16, dust: 0.62, rim: 0.30 },
  plastic: { bump: 0.24, wear: 0.24, dust: 0.72, rim: 0.20 },
  rubber: { bump: 0.36, wear: 0.16, dust: 1.0, rim: 0.10 },
  metal: { bump: 0.09, wear: 0.26, dust: 0.66, rim: 0.20 },
  glass: { bump: 0, wear: 0.10, dust: 0.36, rim: 0.36 },
};

function family(material) {
  const name = material.name;
  if (/lamp|lens|light pipe|marker/i.test(name)) return null;
  if (/rubber/i.test(name)) return 'rubber';
  if (/glass|glazing/i.test(name)) return 'glass';
  if (/orange/i.test(name)) return 'paint';
  if (/steel|gunmetal|silver/i.test(name)) return 'metal';
  return 'plastic';
}

// Tiling value noise with its slope. Mipmaps fade the fine grain with distance
// so the truck does not shimmer in the chase view.
function grainTexture() {
  let seed = 71933;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const n = GRAIN, value = Float32Array.from({ length: n ** 3 }, random);
  const index = (x, y, z) => ((z + n) % n * n + (y + n) % n) * n + (x + n) % n;
  const data = new Uint8Array(n ** 3 * 4);
  const pack = v => Math.round(clamp(v * 0.5 + 0.5, 0, 1) * 255);
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = index(x, y, z);
    data.set([value[i] * 255,
      pack((value[index(x + 1, y, z)] - value[index(x - 1, y, z)]) * 0.9),
      pack((value[index(x, y + 1, z)] - value[index(x, y - 1, z)]) * 0.9),
      pack((value[index(x, y, z + 1)] - value[index(x, y, z - 1)]) * 0.9)], i * 4);
  }
  const texture = new THREE.Data3DTexture(data, n, n, n);
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function boxBlur(source, size, radius) {
  let from = source;
  const strides = [1, size[0], size[0] * size[1]];
  for (let axis = 0; axis < 3; axis++) {
    const to = new Float32Array(from.length), stride = strides[axis], length = size[axis];
    for (let start = 0; start < from.length; start++) {
      if (Math.floor(start / stride) % length) continue;
      let sum = 0;
      const get = i => i < 0 || i >= length ? 1 : from[start + i * stride];
      for (let i = -radius; i <= radius; i++) sum += get(i);
      for (let i = 0; i < length; i++) {
        to[start + i * stride] = sum / (radius * 2 + 1);
        sum += get(i + radius + 1) - get(i - radius);
      }
    }
    from = to;
  }
  return from;
}

// Fill the parts into a coarse grid, then store how open the air is around each
// cell: red for panel gaps, green for wheel arches and the underside.
export function openField(parts, cell) {
  const box = new THREE.Box3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const { position } of parts) for (let i = 0; i < position.count; i++) box.expandByPoint(a.fromBufferAttribute(position, i));
  box.expandByScalar(cell * 7);
  const span = box.getSize(new THREE.Vector3());
  const size = span.toArray().map(v => Math.ceil(v / cell));
  const [nx, ny, nz] = size, open = new Float32Array(nx * ny * nz);
  const solid = new Uint8Array(open.length);
  for (const { position, index } of parts) {
    const count = index ? index.count : position.count;
    for (let i = 0; i < count; i += 3) {
      const at = j => index ? index.getX(i + j) : i + j;
      a.fromBufferAttribute(position, at(0)).sub(box.min).divideScalar(cell);
      b.fromBufferAttribute(position, at(1)).sub(box.min).divideScalar(cell).sub(a);
      c.fromBufferAttribute(position, at(2)).sub(box.min).divideScalar(cell).sub(a);
      const steps = Math.ceil(Math.max(b.length(), c.length(), b.distanceTo(c)) * 1.6) + 1;
      for (let u = 0; u <= steps; u++) for (let v = 0; v <= steps - u; v++) {
        const s = u / steps, t = v / steps;
        solid[(Math.floor(a.z + b.z * s + c.z * t) * ny + Math.floor(a.y + b.y * s + c.y * t)) * nx +
          Math.floor(a.x + b.x * s + c.x * t)] = 1;
      }
    }
  }
  // Air reached from outside is open. Sealed cavities stay dark.
  const queue = new Int32Array(open.length);
  let head = 0, tail = 1;
  open[0] = 1;
  while (head < tail) {
    const i = queue[head++], x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny));
    for (const [ok, next] of [[x > 0, i - 1], [x < nx - 1, i + 1], [y > 0, i - nx], [y < ny - 1, i + nx],
      [z > 0, i - nx * ny], [z < nz - 1, i + nx * ny]]) {
      if (ok && !solid[next] && !open[next]) { open[next] = 1; queue[tail++] = next; }
    }
  }
  const near = boxBlur(open, size, 1), far = boxBlur(boxBlur(open, size, 2), size, 2);
  const data = new Uint8Array(open.length * 2);
  for (let i = 0; i < open.length; i++) {
    data[i * 2] = near[i] * 255;
    data[i * 2 + 1] = far[i] * 255;
  }
  const texture = new THREE.Data3DTexture(data, nx, ny, nz);
  texture.format = THREE.RGFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { texture, origin: box.min.clone(), extent: new THREE.Vector3(nx, ny, nz).multiplyScalar(cell), cell };
}

const VERTEX = `
attribute vec3 restPosition;
attribute vec3 restNormal;
varying vec3 vRest;
varying vec3 vRestNormal;
varying vec3 vTruckNormal;
`;

const FRAGMENT = `
precision highp sampler3D;
uniform sampler3D uGrain, uOpen;
uniform vec3 uOpenOrigin, uOpenExtent, uSun;
uniform float uOpenCell, uBump, uWear, uDust, uRim;
#ifdef TRUCK_WHEEL
uniform vec3 uTireFinish; // dust, moisture, clay
#endif
uniform mat3 normalMatrix;
varying vec3 vRest;
varying vec3 vRestNormal;
varying vec3 vTruckNormal;
vec4 truckGrain(float scale) { return texture(uGrain, vRest * scale / ${GRAIN.toFixed(1)}); }
vec2 truckOpen(float reach) {
  return texture(uOpen, (vRest + normalize(vRestNormal) * uOpenCell * reach - uOpenOrigin) / uOpenExtent).rg;
}
`;

const SURFACE = `
#include <color_fragment>
vec4 grainFine = truckGrain(620.0);
vec4 grainMid = truckGrain(210.0);
float patches = truckGrain(27.0).r * 0.62 + truckGrain(71.0).r * 0.38;
float gap = smoothstep(0.30, 0.97, truckOpen(1.7).r);
float cavity = smoothstep(0.12, 0.93, truckOpen(3.6).g);
float truckAO = mix(0.26, 1.0, gap) * mix(0.34, 1.0, cavity);
float upward = normalize(vTruckNormal).y;
float bed = 0.0, roof = 0.0;
#ifdef TRUCK_WHEEL
  // The tread picks up soil, while the hub stays cleaner.
  float settled = 0.20 + 0.52 * smoothstep(0.036, 0.057, length(vRest.yz)) + 0.30 * (1.0 - gap);
#else
  // Dust lies on level panels, in the gaps and along the sills.
  float settled = 0.36 * smoothstep(0.45, 0.98, upward) + 0.34 * (1.0 - gap) +
    0.62 * (1.0 - smoothstep(0.085, 0.150, vRest.y + 0.03 * (patches - 0.5)));
  float level = smoothstep(0.35, 0.85, normalize(vRestNormal).y);
  // Wind keeps the roof clean apart from a thin line along its edge.
  roof = smoothstep(0.200, 0.210, vRest.y) * level;
  float roofEdge = min(0.063 - abs(vRest.x), min(vRest.z + 0.041, 0.047 - vRest.z));
  settled = mix(settled, 0.03 + 0.20 * (1.0 - smoothstep(0.001, 0.008, roofEdge + 0.005 * (patches - 0.5))), roof);
  // Soil in the bed collects against the walls and between the floor ribs.
  bed = level * step(abs(vRest.x), 0.066) * step(-0.215, vRest.z) * step(vRest.z, -0.053) *
    step(0.121, vRest.y) * step(vRest.y, 0.140);
  float side = max(0.063 - abs(vRest.x), 0.0), end = max(min(vRest.z + 0.212, -0.055 - vRest.z), 0.0);
  float drift = 0.55 * exp(-side / 0.008) + 0.55 * exp(-end / 0.011) + 0.75 * exp(-length(vec2(side, end)) / 0.017);
  float groove = 1.0 - smoothstep(0.1233, 0.1241, vRest.y);
  settled = mix(settled, 0.03 + drift * (0.65 + 0.7 * patches) + groove * (0.22 + 0.38 * patches), bed);
#endif
float truckDust = clamp(settled * mix(0.42, 1.0, smoothstep(0.18, 0.82, patches * 0.62 + grainMid.r * 0.38)) * uDust, 0.0, 0.85);
#ifdef TRUCK_WHEEL
  truckDust *= uTireFinish.x * (1.-uTireFinish.y);
#endif
vec3 soil = mix(vec3(0.235, 0.158, 0.092), vec3(0.300, 0.165, 0.070), bed) * (0.78 + 0.44 * grainMid.r);
diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 + (patches - 0.5) * 0.14), soil, truckDust);
#ifdef TRUCK_WHEEL
  float tread = smoothstep(.029,.046,length(vRest.yz));
  float film = uTireFinish.y * tread;
  float clayCover = uTireFinish.z * tread * clamp(.34 + .65*grainMid.r + .48*(1.-gap),0.,1.);
  vec3 coating = mix(vec3(.18,.093,.039), vec3(.058,.022,.007),film);
  diffuseColor.rgb = mix(diffuseColor.rgb*(1.-.53*film),coating*(.63+.65*patches),clayCover);
#endif
`;

const LIGHT = `
#include <aomap_fragment>
reflectedLight.indirectDiffuse *= truckAO;
reflectedLight.indirectSpecular *= truckAO * (1.0 - truckDust * 0.7);
reflectedLight.directDiffuse *= mix(1.0, truckAO, 0.30);
reflectedLight.directSpecular *= mix(1.0, truckAO, 0.55);
#ifdef TRUCK_WHEEL
  float bead = pow(1.-clamp(dot(normal,geometryViewDir),0.,1.),3.);
  reflectedLight.indirectSpecular += vec3(.19,.21,.22)*film*truckAO*(.04+bead);
#endif
#ifdef USE_CLEARCOAT
  clearcoatSpecularIndirect *= truckAO * (1.0 - truckDust);
  clearcoatSpecularDirect *= 1.0 - truckDust;
#endif
// Grazing light from the canopy, warmer towards the low sun.
float grazing = pow(1.0 - clamp(dot(normal, geometryViewDir), 0.0, 1.0), 4.0);
float sunward = clamp(dot(normal, (viewMatrix * vec4(uSun, 0.0)).xyz) * 0.6 + 0.4, 0.0, 1.0);
reflectedLight.indirectSpecular += mix(vec3(0.24, 0.29, 0.22), vec3(1.0, 0.76, 0.46), sunward) *
  (grazing * uRim * truckAO * (1.0 - 0.6 * truckDust) * smoothstep(-0.55, 0.35, upward));
`;

function finish(source, kind, field, grain, tire) {
  const spec = FINISH[kind];
  const material = source.clone();
  material.defines = { ...material.defines, ...(tire ? { TRUCK_WHEEL: '' } : {}) };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      uGrain: { value: grain }, uOpen: { value: field.texture },
      uOpenOrigin: { value: field.origin }, uOpenExtent: { value: field.extent }, uOpenCell: { value: field.cell },
      uSun: { value: FOREST_SUN.clone().normalize() },
      uBump: { value: spec.bump }, uWear: { value: spec.wear }, uDust: { value: spec.dust }, uRim: { value: spec.rim },
    });
    if (tire) shader.uniforms.uTireFinish = tire;
    shader.vertexShader = VERTEX + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvRest = restPosition;\nvRestNormal = restNormal;\nvTruckNormal = mat3(modelMatrix) * objectNormal;');
    shader.fragmentShader = FRAGMENT + shader.fragmentShader
      .replace('#include <color_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor += ((patches - 0.5) + (grainMid.r - 0.5) * 0.7) * uWear * (1.0 - 0.75 * roof);
        #ifdef TRUCK_WHEEL
          roughnessFactor = mix(roughnessFactor, .13 + .15*grainMid.r, film);
        #endif
        roughnessFactor = clamp(mix(roughnessFactor, 0.94, truckDust), 0.08, 1.0);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - truckDust;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 relief = normalMatrix * ((grainMid.gba - 0.5) * 1.2 + (grainFine.gba - 0.5));
        normal = normalize(normal - (relief - normal * dot(relief, normal)) * (uBump + 0.22 * truckDust) * (1.0 - 0.8 * roof));`)
      .replace('#include <aomap_fragment>', LIGHT);
  };
  material.customProgramCacheKey = () => 'truck-finish' + (tire ? '-wheel' : '');
  return material;
}

// Adds wear to the exported materials. Shapes, colours and collision stay as they were.
export function finishTruck(asset) {
  asset.updateMatrixWorld(true);
  const chassis = asset.getObjectByName('Chassis');
  const groups = new Map();
  asset.traverse(mesh => {
    if (!mesh.isMesh) return;
    let wheel = null;
    for (let node = mesh; node; node = node.parent) if (/^Wheel_(FL|FR|RL|RR)$/.test(node.name)) wheel = node;
    const frame = wheel ?? chassis;
    if (!groups.has(frame)) groups.set(frame, []);
    groups.get(frame).push(mesh);
  });
  const inverse = new THREE.Matrix4(), matrix = new THREE.Matrix4(), normals = new THREE.Matrix3(), v = new THREE.Vector3();
  function rest(mesh, frame) {
    const { position, normal } = mesh.geometry.attributes;
    matrix.multiplyMatrices(inverse.copy(frame.matrixWorld).invert(), mesh.matrixWorld);
    normals.getNormalMatrix(matrix);
    const p = new Float32Array(position.count * 3), n = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(p, i * 3);
      v.fromBufferAttribute(normal, i).applyMatrix3(normals).normalize().toArray(n, i * 3);
    }
    return { position: new THREE.BufferAttribute(p, 3), normal: new THREE.BufferAttribute(n, 3), index: mesh.geometry.index };
  }
  const grain = grainTexture();
  const sharedFields = new Map();
  const wheelFinishes = new Map();
  for (const [frame, meshes] of groups) {
    const wheel = frame !== chassis;
    const parts = meshes.map(mesh => rest(mesh, frame));
    // Wheels fill the arches of the body field. Left wheels share one field, as do right ones.
    const key = wheel ? meshes[0].geometry.uuid : 'body';
    let field = sharedFields.get(key);
    if (!field) {
      const occluders = wheel ? parts : [...groups.values()].flat().map(mesh => rest(mesh, chassis));
      field = openField(occluders, wheel ? 0.003 : 0.0045);
      sharedFields.set(key, field);
    }
    const tire = wheel ? { value: new THREE.Vector3(1, 0, 0) } : null;
    if (tire) wheelFinishes.set(frame, tire);
    const materials = new Map();
    meshes.forEach((mesh, i) => {
      const kind = family(mesh.material);
      if (!kind) return;
      mesh.geometry.setAttribute('restPosition', parts[i].position);
      mesh.geometry.setAttribute('restNormal', parts[i].normal);
      if (!materials.has(mesh.material)) {
        materials.set(mesh.material, finish(mesh.material, kind, field, grain, tire));
      }
      mesh.material = materials.get(mesh.material);
    });
  }
  return wheelFinishes;
}
