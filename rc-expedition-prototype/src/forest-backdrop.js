import * as THREE from 'three';
import { HAZE_GLSL } from './forest-atmosphere.js';

const TAU = Math.PI * 2;
const DOWN = { x: 0, y: -1, z: 0 };
const { clamp, lerp, smoothstep } = THREE.MathUtils;

function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}

// Distant stand painted straight into the haze. It replaces hundreds of
// trees and leaves no hard line where the instanced trunks end.
function distantStand() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position.z = gl_Position.w * 0.99999;
      }`,
    fragmentShader: `
      varying vec3 vDirection;
      ${HAZE_GLSL}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                   mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec3 dir = normalize(vDirection);
        // Unwrap on a pair of axes so the noise has no seam behind the player.
        float turn = atan(dir.z, dir.x) / 6.2831853 + 0.5;
        vec2 around = normalize(dir.xz) * 7.0;
        vec3 haze = forestHaze(dir);
        float leaves = noise(around * 2.1 + dir.y * 9.0) * 0.6 + noise(around * 6.3 - dir.y * 23.0) * 0.4;
        vec3 color = haze * (0.90 + 0.55 * smoothstep(0.46, 0.72, leaves) * smoothstep(0.02, 0.30, dir.y));
        for (int layer = 0; layer < 3; layer++) {
          float depth = float(layer);
          float count = 118.0 - depth * 31.0;
          float x = turn * count + dir.y * (hash(vec2(depth, 4.0)) - 0.5) * 2.0;
          float id = mod(floor(x), count);
          float seed = hash(vec2(id, depth + 1.7));
          float centre = 0.32 + 0.36 * hash(vec2(id, depth + 9.1));
          float width = mix(0.045, 0.19, seed * seed) * (1.0 + 0.7 * smoothstep(0.03, -0.05, dir.y));
          float edge = 0.018 + 0.012 * depth;
          float trunk = 1.0 - smoothstep(width - edge, width + edge, abs(fract(x) - centre - dir.y * (seed - 0.5) * 0.5));
          trunk *= step(0.24, hash(vec2(id, depth + 5.3)));
          color = mix(color, haze * (0.80 - 0.14 * depth), trunk);
        }
        float crown = smoothstep(0.42, 0.70, leaves + dir.y * 0.62);
        color = mix(color, haze * vec3(0.52, 0.62, 0.44), crown * 0.72 * smoothstep(0.05, 0.24, dir.y));
        float brush = smoothstep(0.045, -0.02, dir.y - 0.055 * noise(around * 5.0));
        color = mix(color, haze * vec3(0.60, 0.68, 0.48), brush * 0.8);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), material);
  dome.name = 'Distant stand';
  dome.frustumCulled = false;
  dome.renderOrder = 1;
  return dome;
}

function trunkGeometry() {
  const profile = [[0, 1.75], [0.012, 1.32], [0.035, 1.08], [0.12, 0.96], [0.5, 0.78], [1, 0.5]];
  const sides = 9;
  const position = [], uv = [], index = [];
  profile.forEach(([y, radius], row) => {
    for (let k = 0; k <= sides; k++) {
      const a = k / sides * TAU;
      const flare = 1 + (row < 2 ? 0.16 * Math.sin(a * 3) : 0);
      position.push(Math.cos(a) * radius * flare, y, Math.sin(a) * radius * flare);
      uv.push(k / sides * 2, y * 9);
      if (row && k < sides) {
        const i = row * (sides + 1) + k, j = i - sides - 1;
        index.push(j, i, j + 1, j + 1, i, i + 1);
      }
    }
  });
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}

// Everything here sits outside the playable fence and has no collider.
export function createBackdrop({ terrain, info, trunks, barkMap, groundMaterial }) {
  const group = new THREE.Group();
  group.name = 'Forest beyond the fence';
  const inset = 0.12;
  const minX = info.bounds.minX + inset, maxX = info.bounds.maxX - inset;
  const minZ = info.bounds.minZ + inset, maxZ = info.bounds.maxZ - inset;
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const isGround = collider => terrain.solid.get(collider.handle) === 'ground';
  const border = angle => {
    const x = Math.cos(angle), z = Math.sin(angle);
    const reach = Math.min((maxX - cx) / Math.max(Math.abs(x), 1e-5), (maxZ - cz) / Math.max(Math.abs(z), 1e-5));
    return { x, z, reach };
  };
  const SEGMENTS = 128;
  // Walk inwards to the first point with ground, since some maps have cut corners.
  const reaches = [];
  const rim = Array.from({ length: SEGMENTS }, (_, i) => {
    const { x, z, reach } = border(i / SEGMENTS * TAU);
    for (let back = 0; back < 1.2; back += 0.06) {
      const r = reach - back;
      const hit = terrain.cast({ x: cx + x * r, y: 3, z: cz + z * r }, DOWN, 5, isGround);
      if (!hit) continue;
      reaches.push(back ? r - 0.05 : r);
      return 3 - hit.timeOfImpact;
    }
    reaches.push(reach);
    return 0.2;
  });
  function level(angle, out) {
    const t = ((angle / TAU % 1) + 1) % 1 * SEGMENTS;
    const i = Math.floor(t) % SEGMENTS;
    const edge = lerp(rim[i], rim[(i + 1) % SEGMENTS], t - Math.floor(t)) - 0.035;
    const { x, z } = border(angle);
    const reach = lerp(reaches[i], reaches[(i + 1) % SEGMENTS], t - Math.floor(t));
    const px = cx + x * (reach + out), pz = cz + z * (reach + out);
    const hill = 0.42 + 0.24 * Math.sin(px * 0.52 + 1.4) * Math.cos(pz * 0.43) + 0.13 * Math.sin(px * 1.2 - pz * 0.9) + out * 0.028;
    return { x: px, y: lerp(edge, hill, smoothstep(out, 0, 3.8)), z: pz };
  }

  const rings = [0, 0.35, 0.9, 1.7, 2.8, 4.4, 7, 11, 17, 26];
  const position = [], field = [], index = [];
  rings.forEach((out, row) => {
    for (let i = 0; i < SEGMENTS; i++) {
      const p = level(i / SEGMENTS * TAU, out);
      position.push(p.x, p.y, p.z);
      field.push(0, 0, 0.9, 0);
      if (row) {
        const a = (row - 1) * SEGMENTS + i, b = (row - 1) * SEGMENTS + (i + 1) % SEGMENTS;
        index.push(a, b, a + SEGMENTS, b, b + SEGMENTS, a + SEGMENTS);
      }
    }
  });
  const floor = new THREE.BufferGeometry();
  floor.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  floor.setAttribute('forestData', new THREE.Float32BufferAttribute(field, 4));
  floor.setIndex(index);
  floor.computeVertexNormals();
  const ground = new THREE.Mesh(floor, groundMaterial);
  ground.name = 'Outer forest floor';
  group.add(ground);

  const rng = random(90217);
  const trees = [];
  for (let attempt = 0; attempt < 1500 && trees.length < 165; attempt++) {
    const angle = rng() * TAU;
    const out = 0.15 + 15 * Math.pow(rng(), 1.25);
    const p = level(angle, out);
    const size = rng();
    const radius = size < 0.62 ? 0.055 + rng() * 0.085 : 0.15 + rng() * 0.17;
    const crowded = other => Math.hypot(p.x - other.x, p.z - other.z) < radius + other.radius + 0.22 + rng() * 0.7;
    if (trees.some(crowded) || trunks.some(crowded)) continue;
    trees.push({ ...p, radius, out });
  }
  const stand = new THREE.InstancedMesh(trunkGeometry(), new THREE.MeshLambertMaterial({ map: barkMap }), trees.length);
  stand.name = 'Outer trunks';
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  trees.forEach((tree, i) => {
    dummy.position.set(tree.x, tree.y - 0.12, tree.z);
    dummy.rotation.set((rng() - 0.5) * 0.10, rng() * TAU, (rng() - 0.5) * 0.10);
    dummy.scale.set(tree.radius, 8 + rng() * 6, tree.radius);
    dummy.updateMatrix();
    stand.setMatrixAt(i, dummy.matrix);
    const shade = 0.42 + rng() * 0.36;
    stand.setColorAt(i, tint.setRGB(shade * 1.04, shade, shade * 0.80));
  });
  group.add(stand, distantStand());

  // Rows use the same layout as the playable planting, so they share meshes
  // and wind with it: x, y, z, scale, yaw, pitch, roll, shade.
  const plants = { Ferns: [], Understory: [], Canopy: [] };
  const sprig = (kind, p, y, scale, tilt) => plants[kind].push([p.x, y, p.z, scale, rng() * TAU,
    (rng() - 0.5) * tilt, (rng() - 0.5) * tilt, rng()]);
  for (let i = 0; i < 120; i++) {
    const p = level(rng() * TAU, 0.1 + 5.5 * Math.pow(rng(), 1.5));
    sprig(i % 3 ? 'Understory' : 'Ferns', p, p.y - 0.02, i % 3 ? 1.2 + rng() * 1.5 : 0.8 + rng() * 0.6, 0.2);
  }
  for (const tree of trees) {
    if (tree.out > 6.5) continue;
    for (let i = 0; i < 3; i++) {
      const a = rng() * TAU, reach = 0.2 + rng() * 0.6;
      const height = clamp(1.7 + rng() * 2.9 + tree.out * 0.10, 1.7, 5.2);
      sprig('Canopy', { x: tree.x + Math.cos(a) * reach, z: tree.z + Math.sin(a) * reach },
        tree.y + height, 0.72 + rng() * 0.62, 0.7);
    }
  }
  return { group, plants };
}
