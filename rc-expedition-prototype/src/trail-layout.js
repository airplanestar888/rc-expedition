import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

// World coordinates in metres. The hiking loop stays entirely above the south bank.
export const HIKING_LOOP = [
  [-2.54, 2.64, 0.716], [-2.34, 3.33, 0.785], [-1.80, 3.63, 0.852],
  [-1.36, 3.45, 0.818], [-0.93, 3.13, 0.736], [-0.84, 2.82, 0.682],
  [-1.08, 2.27, 0.614], [-1.63, 2.23, 0.646], [-2.15, 2.32, 0.698], [-2.54, 2.64, 0.716],
];
export const HIKING_HEADING = 2.14;
const BRIDGE_X = -1.96;
const BRIDGE_PROFILE = [[-1.03, 0.280], [-0.78, 0.320], [0.72, 0.320], [1.03, 0.287]];
const BRIDGE_WIDTH = 0.84;
const SOUTH_LINK = [
  [-1.63, 2.23, 0.646], [-1.42, 1.95, 0.603], [-1.21, 1.62, 0.524],
  [-1.19, 1.36, 0.456], [-1.42, 1.08, 0.347], [BRIDGE_X, 1.05, 0.287],
];
const NORTH_LINK = [
  [BRIDGE_X, -1.03, 0.280], [-1.62, -1.17, 0.281],
  [-1.43, -1.34, 0.323], [-1.30, -1.60, 0.413],
];
const FORDS = [
  { x: -1.03, width: 0.39, profile: [
    [-1.32, 0.296], [-1.10, 0.235], [-0.82, 0.212], [-0.58, 0.200], [-0.29, 0.183],
    [0.04, 0.179], [0.30, 0.192], [0.59, 0.221], [0.76, 0.239],
  ] },
  { x: 1.90, width: 0.37, profile: [
    [-2.15, 0.326], [-1.94, 0.260], [-1.65, 0.226], [-1.30, 0.214], [-0.95, 0.210],
    [-0.62, 0.220], [-0.32, 0.240], [-0.03, 0.270], [0.17, 0.326],
  ] },
];
const ROCK_LINE = [
  [-2.98, 1.085], [-2.69, 0.985], [-2.40, 0.827], [-2.10, 0.649],
  [-1.87, 0.518], [-1.62, 0.425], [-1.38, 0.331],
];
const SOUTH_BANK_EXIT = [
  [-0.34, 0.107], [-0.15, 0.117], [0.06, 0.146], [0.25, 0.185],
  [0.46, 0.228], [0.66, 0.285], [0.81, 0.319],
];

function heightAt(rows, z) {
  let i = 1;
  while (i < rows.length - 1 && rows[i][0] < z) i++;
  const [za, ya] = rows[i - 1], [zb, yb] = rows[i];
  return lerp(ya, yb, clamp((z - za) / (zb - za), 0, 1));
}

const trails = [HIKING_LOOP, SOUTH_LINK, NORTH_LINK];

function closestTrail(x, z) {
  let distance = Infinity;
  let level = 0;
  for (const path of trails) {
    for (let i = 1; i < path.length; i++) {
      const [ax, az, ay] = path[i - 1], [bx, bz, by] = path[i];
      const dx = bx - ax, dz = bz - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
      if (d >= distance) continue;
      distance = d;
      level = lerp(ay, by, t);
    }
  }
  return { distance, level };
}

export function hikingTrailMask(x, z) {
  if (x < -3.3 || x > -0.1 || z < -2.3 || z > 4.4) return 0;
  return 1 - smoothstep(closestTrail(x, z).distance, 0.25, 0.49);
}

export function onFootbridge(x, z) {
  return Math.abs(x - BRIDGE_X) < BRIDGE_WIDTH * 0.5 + 0.05 &&
    z > BRIDGE_PROFILE[0][0] - 0.04 && z < BRIDGE_PROFILE.at(-1)[0] + 0.04;
}

// Sculpt the imported scene before both the render mesh and collision mesh are built.
// The Blender source and original GLB stay usable as the terrain baseline.
export function fitHikingTerrain(asset) {
  const point = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  asset.updateMatrixWorld(true);
  asset.traverse(mesh => {
    if (!mesh.isMesh) return;
    let name = '';
    for (let node = mesh; node; node = node.parent) {
      if (/^(Terrain_|Obstacle_)/.test(node.name)) { name = node.name; break; }
    }
    const ground = /Terrain_(South|North|Gravel_Streambed)/.test(name);
    const bedStone = /Streambed_Cobbles|Two_Ford_Riffles|Stream_Bank_Scree/.test(name);
    const trailStone = /Woodland_Surface_Gravel/.test(name);
    const drySlab = /Rocky_Climbs_and_Slabs/.test(name);
    const southRoots = /Root_Fan_South/.test(name);
    const bankBranch = name === 'Obstacle_Fallen_Branch_Bank';
    if (!ground && !bedStone && !trailStone && !drySlab && !southRoots && !bankBranch) return;
    const attr = mesh.geometry.getAttribute('position');
    mesh.geometry = mesh.geometry.clone();
    const positions = mesh.geometry.getAttribute('position');
    inverse.copy(mesh.matrixWorld).invert();
    for (let i = 0; i < attr.count; i++) {
      point.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld);
      const { x, z } = point;
      const original = point.y;
      if ((ground || trailStone) && x > -3.25 && x < -0.12 && z > -2.2 && z < 4.42) {
        const { distance, level } = closestTrail(x, z);
        const rootSlope = smoothstep(z, 1.14, 1.31) * (1 - smoothstep(x, -1.94, -1.62));
        const weight = (1 - smoothstep(distance, 0.29, 0.63)) * (1 - rootSlope);
        const grade = level + 0.004 * Math.sin(x * 17 + z * 11);
        point.y = lerp(point.y, ground ? grade : Math.min(point.y, grade + 0.013), weight);
      }
      if (southRoots) {
        const approach = 1 - smoothstep(Math.abs(x - BRIDGE_X), 0.32, 0.51);
        const upperEdge = 1 - smoothstep(Math.abs(z - 1.06), 0.16, 0.35);
        point.y = lerp(point.y, Math.min(point.y, 0.297), approach * upperEdge);
      }
      if ((ground || drySlab || trailStone) && z > -3.14 && z < -1.26) {
        const center = lerp(-1.10, -1.33, clamp((-z - 1.21) / 1.65, 0, 1));
        const edge = Math.max(-2.98 - z, z + 1.38);
        const weight = (1 - smoothstep(Math.abs(x - center), 0.135, 0.38)) * (1 - smoothstep(edge, 0, 0.16));
        const grade = heightAt(ROCK_LINE, z) + 0.006 * Math.sin(z * 22 + x * 27);
        point.y = lerp(point.y, ground ? grade : Math.min(point.y, grade + 0.025), weight);
      }
      if (ground || bedStone) {
        for (const ford of FORDS) {
          const rows = ford.profile;
          const edge = z < rows[0][0] ? rows[0][0] - z : z - rows.at(-1)[0];
          const weight = (1 - smoothstep(Math.abs(x - ford.x), ford.width, ford.width + 0.24)) *
            (1 - smoothstep(edge, 0, 0.23));
          if (weight === 0) continue;
          const grade = heightAt(rows, z) + 0.003 * Math.sin(z * 22 + x * 16);
          point.y = lerp(point.y, ground ? grade : Math.min(point.y, grade + 0.011), weight);
        }
      }
      if ((ground || bedStone || bankBranch) && Math.abs(x) < 0.56 && z > -0.50 && z < 0.97) {
        const edge = Math.max(-0.34 - z, z - 0.81);
        const weight = (1 - smoothstep(Math.abs(x), 0.27, 0.56)) * (1 - smoothstep(edge, 0, 0.16));
        const grade = heightAt(SOUTH_BANK_EXIT, z) + 0.006 * Math.sin(z * 25 + x * 16);
        point.y = lerp(point.y, ground ? grade : Math.min(point.y, grade + 0.006), weight);
      }
      if (point.y !== original) {
        point.applyMatrix4(inverse);
        positions.setXYZ(i, point.x, point.y, point.z);
      }
    }
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
  });
}

export function timberMaterial() {
  const timber = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92 });
  timber.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vTimber;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
      vTimber = position;
      #ifdef USE_INSTANCING
        vTimber.z += instanceMatrix[3].z * 1.431;
      #endif`);
    shader.fragmentShader = 'varying vec3 vTimber;\n' + shader.fragmentShader.replace('#include <color_fragment>',
      `#include <color_fragment>
      float fibres = sin(vTimber.z * 740.0 + sin(vTimber.x * 12.0 + vTimber.z * 19.0) * 1.45);
      float bands = sin(vTimber.z * 153.0 + sin(vTimber.x * 23.0 + vTimber.z * 31.0) * 1.18);
      diffuseColor.rgb *= (0.94 + bands * 0.08 + fibres * 0.07) * vec3(1.16, 0.99, 0.83);`);
  };
  return timber;
}

export function mountFootbridge(world, terrain, relaxed = false) {
  const width = relaxed ? 1.64 : BRIDGE_WIDTH;
  const group = new THREE.Group();
  group.name = 'Woodland Footbridge';
  const register = desc => terrain.solid.set(world.createCollider(desc.setFriction(0.87)).handle, 'Woodland_Footbridge');
  const vertices = BRIDGE_PROFILE.flatMap(([z, y]) => [BRIDGE_X - width / 2, y, z, BRIDGE_X + width / 2, y, z]);
  const triangles = [0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5, 4, 6, 5, 5, 6, 7];
  register(RAPIER.ColliderDesc.trimesh(Float32Array.from(vertices), Uint32Array.from(triangles),
    RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES));

  const colors = ['#796247', '#877052', '#715b45', '#8d7558', '#806c54'].map(value => new THREE.Color(value));
  const timber = timberMaterial();
  const plankCount = 37;
  const start = BRIDGE_PROFILE[0][0], end = BRIDGE_PROFILE.at(-1)[0];
  const stride = (end - start) / plankCount;
  const planks = new THREE.InstancedMesh(new THREE.BoxGeometry(width, 0.039, stride - 0.003), timber, plankCount);
  const transform = new THREE.Object3D();
  for (let i = 0; i < plankCount; i++) {
    const z = start + (i + 0.5) * stride;
    const slope = (heightAt(BRIDGE_PROFILE, z + 0.01) - heightAt(BRIDGE_PROFILE, z - 0.01)) / 0.02;
    transform.position.set(BRIDGE_X, heightAt(BRIDGE_PROFILE, z) - 0.0195, z);
    transform.rotation.x = -Math.atan(slope);
    transform.updateMatrix();
    planks.setMatrixAt(i, transform.matrix);
    planks.setColorAt(i, colors[(i * 7 + (i >> 2)) % colors.length]);
  }
  planks.castShadow = planks.receiveShadow = true;
  group.add(planks);
  if (relaxed) return group;
  const beam = new THREE.MeshStandardMaterial({ color: '#544431', roughness: 0.97 });
  for (const side of [-1, 1]) {
    const x = BRIDGE_X + side * (width * 0.5 - 0.018);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.037, 0.055, 1.49), beam);
    rail.position.set(x, 0.344, -0.03);
    rail.castShadow = rail.receiveShadow = true;
    group.add(rail);
    register(RAPIER.ColliderDesc.cuboid(0.0185, 0.0275, 0.745).setTranslation(x, 0.344, -0.03));
    for (const z of [-0.73, 0.66]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.245, 0.082), beam);
      post.position.set(x, 0.233, z);
      post.castShadow = post.receiveShadow = true;
      group.add(post);
      register(RAPIER.ColliderDesc.cuboid(0.038, 0.1225, 0.041).setTranslation(x, 0.233, z));
    }
  }
  return group;
}
