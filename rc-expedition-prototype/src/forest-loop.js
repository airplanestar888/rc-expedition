import * as THREE from 'three';

const { lerp, smoothstep } = THREE.MathUtils;
export const loopSites = {
  start: { x: -1.96, z: 2.72, yaw: Math.PI },
  bridge: { x: -1.96, z: 1.38, yaw: Math.PI },
  bend: { x: -1.96, z: -2.34, yaw: Math.PI },
  eastFord: { x: 1.90, z: -2.73, yaw: 0 },
};

// Signed distance to a rounded rectangle. Both straights pass through
// the original crossings. The same curve drives ground, soil and foliage.
export function loopDistance(x, z) {
  const dx = Math.abs(x + 0.03) - 0.38;
  const dz = Math.abs(z + 0.42) - 2.51;
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0) - 1.55;
}

export function loopMask(x, z) {
  const variation = 0.035 * Math.sin(x * 8 + z * 7) + 0.023 * Math.sin(z * 13 - x * 11);
  return 1 - smoothstep(Math.abs(loopDistance(x, z)) + variation, 0.51, 0.82);
}

function loopLevel(x, z) {
  // Both approaches meet the end planks. The other side of the loop
  // runs just under the surface of the creek for a shallow splash.
  const east = smoothstep(x, -1.02, 0.98);
  const bank = z < 0 ? 0.279 : 0.286;
  const bridge = bank + 0.018 * smoothstep(Math.abs(z), 0.94, 1.22)
    + 0.21 * smoothstep(Math.abs(z), 1.12, 4.38);
  const ford = 0.212 + 0.15 * smoothstep(Math.abs(z + 1.11), 0.49, 2.0)
    + 0.12 * smoothstep(Math.abs(z + 1.11), 2.0, 3.6);
  const ripple = smoothstep(Math.abs(z + 0.42), 3.1, 3.9) * 0.0035 * Math.sin(z * 5.1 + x) * Math.sin(x * 3.2 + z * 2.7);
  return lerp(bridge, ford, east) + ripple;
}

export function fitForestLoop(asset) {
  // Move obstructing trunks to the fringe, keeping their bases buried.
  const moves = {
    Trunk_02: [0.45, -0.19, 0], Trunk_06: [-1.15, -0.73, 0.59],
    Trunk_07: [0.24, -0.48, 1.48], Trunk_08: [0.64, -0.55, 0.1],
    Trunk_11: [0.89, -0.18, 0], Trunk_12: [-0.98, -0.69, -0.45],
    Trunk_17: [-0.37, -0.95, -0.37], Trunk_20: [1.77, -0.25, -1.12],
    Stump_30: [0, -0.36, 0.61],
  };
  asset.updateMatrixWorld(true);
  const p = new THREE.Vector3(), inverse = new THREE.Matrix4();
  const bases = new Map();
  asset.traverse(mesh => {
    if (!mesh.isMesh) return;
    let owner = mesh;
    while (owner && !/^(Terrain_|Obstacle_|Forest_Proxy_)/.test(owner.name)) owner = owner.parent;
    if (!owner) return;
    if (owner.parent?.name.startsWith('Forest_Proxy_')) owner = owner.parent;
    const move = moves[owner.name.replace('Forest_Proxy_', '')];
    const tree = owner.name.startsWith('Forest_Proxy_');
    const stump = owner.name.includes('Stump_');
    if (tree && !bases.has(owner)) bases.set(owner, new THREE.Box3().setFromObject(owner, true).min.y);
    const bottom = bases.get(owner) ?? 0;
    const ground = owner.name.startsWith('Terrain_');
    mesh.geometry = mesh.geometry.clone();
    const pos = mesh.geometry.attributes.position;
    inverse.copy(mesh.matrixWorld).invert();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (tree) {
        if (move) { p.x += move[0]; p.y += move[1]; p.z += move[2]; }
        if (stump) p.y -= 0.31;
        else {
          // Extend the flared base into the bank even where the road was cut.
          const foot = 1 - smoothstep(p.y - bottom - (move?.[1] ?? 0), 0.04, 1.5);
          p.y -= (0.25 + Math.max(0, bottom + (move?.[1] ?? 0) - 0.21)) * foot;
        }
      } else {
        const { x, z } = p;
        p.y -= 0.68 * Math.max(0, p.y - 0.55);
        const offset = loopDistance(x, z);
        // Runoff on the outside of a bend should not be a launch ramp.
        const apron = smoothstep(Math.abs(z + 0.42), 2.3, 3.95);
        const weight = 1 - smoothstep(Math.abs(offset), 0.86 + (offset > 0 ? apron * 0.73 : 0),
          1.76 + (offset > 0 ? apron * 1.12 : 0));
        
        const underDeck = x < -0.9 && Math.abs(z) < 1.03;
        const level = underDeck ? lerp(0.14, loopLevel(x, z), smoothstep(Math.abs(z), 0.55, 0.98)) : loopLevel(x, z);
        // Bury hard obstacles a little beyond the shoulder, without
        // raising any distant stones along with the road.
        const y = ground && owner.name !== 'Terrain_Study_Section' ? level : Math.min(p.y, level - 0.045);
        p.y = lerp(p.y, y, ground ? weight : Math.sqrt(weight));
      }
      p.applyMatrix4(inverse);
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
  });
}

// Lightweight paper markers like a homemade RC course. The soft flags
// stand outside the wheel line and do not act as collision barriers.
export function makeTrailFlags(terrain) {
  return makeFlags(terrain, loopPins());
}

function loopPins() {
  const pins = [[-2.72, 1.13], [-1.20, 1.13], [-2.72, -1.14], [-1.20, -1.14],
    [1.14, -2.13], [2.66, -2.13], [1.14, 0.04], [2.66, 0.04]];
  for (const side of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      if (side === 1 && i === -2) continue;
      const angle = i * 0.56;
      pins.push([-0.03 + Math.sin(angle) * 2.64, -0.42 + side * (2.51 + 2.38 * Math.cos(angle))]);
    }
  }
  return pins;
}

export function makeFlags(terrain, pins, color) {
  const group = new THREE.Group();
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.006, 0.009, 0.36, 7),
    new THREE.MeshStandardMaterial({ color: 0xb98f5c }), pins.length);
  const paper = new THREE.BufferGeometry();
  paper.setAttribute('position', new THREE.Float32BufferAttribute([
    0,0,0, 0,-0.113,0, 0.075,-0.094,0.015, 0.075,-0.022,0.015, 0.213,-0.052,-0.006,
  ], 3));
  paper.setIndex([0,1,2, 2,3,0, 3,2,4]);
  paper.computeVertexNormals();
  const flags = new THREE.InstancedMesh(paper, new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide, roughness: 0.8, emissive: 0x451104,
  }), pins.length);
  const dummy = new THREE.Object3D();
  pins.forEach(([x,z],i) => {
    const y = terrain.height(x,z,3) ?? 0;
    dummy.position.set(x,y+0.16,z);
    dummy.rotation.set(0,0,0.06 * Math.sin(i*3.7));
    dummy.updateMatrix();
    poles.setMatrixAt(i,dummy.matrix);
    dummy.translateY(0.172);
    dummy.rotateY(color == null ? 0.44 + 0.28*Math.sin(i*7) : Math.PI / 4);
    dummy.updateMatrix();
    flags.setMatrixAt(i,dummy.matrix);
    flags.setColorAt(i,new THREE.Color(color ?? (i%2 ? 0xffb222 : 0xf64c16)));
  });
  poles.castShadow = flags.castShadow = true;
  group.add(poles,flags);
  return group;
}
