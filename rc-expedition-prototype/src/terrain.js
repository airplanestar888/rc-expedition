
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const STEP = 1 / 180;
const DOWN = { x: 0, y: -1, z: 0 };
const NO_SENSORS = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;

export function createWorld() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP;
  world.numSolverIterations = 8;
  world.maxCcdSubsteps = 4;
  world.integrationParameters.lengthUnit = 0.30;
  return world;
}

// Weld material and normal splits so the collision solver sees shared edges.
function collisionMesh(meshes) {
  const vertices = [];
  const indices = [];
  const welded = new Map();
  const point = new THREE.Vector3();
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.index;
    const local = [];
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const key = [point.x, point.y, point.z].map(value => Math.round(value * 1e6)).join(',');
      if (!welded.has(key)) {
        welded.set(key, vertices.length / 3);
        vertices.push(point.x, point.y, point.z);
      }
      local.push(welded.get(key));
    }
    for (let i = 0; i < (index?.count ?? local.length); i += 3) {
      const a = local[index?.getX(i) ?? i];
      const b = local[index?.getX(i + 1) ?? (i + 1)];
      const c = local[index?.getX(i + 2) ?? (i + 2)];
      if (a !== b && b !== c && c !== a) indices.push(a, b, c);
    }
  }
  return { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) };
}

function owner(mesh, names) {
  for (let obj = mesh; obj; obj = obj.parent) {
    if (names.has(obj.name)) return obj.name;
  }
  return null;
}

export function mountTerrain(world, asset, info) {
  const solid = new Map();
  const sensors = new Set();
  const solidNames = new Set(info.solidNames);
  const groups = new Map();
  const visualBatches = new Map();
  const visual = new THREE.Group();
  visual.name = 'Terrain (material batches)';
  asset.updateMatrixWorld(true);
  asset.traverse(obj => {
    if (!obj.isMesh) return;
    const label = owner(obj, solidNames);
    if (label) {
      const group = label.startsWith('Terrain_') ? 'ground' : label;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(obj);
    }
    const isWater = obj.material.transmission > 0 || obj.material.name.startsWith('Water');
    const attrs = Object.keys(obj.geometry.attributes).sort().join(',');
    const key = [obj.material.uuid, attrs, isWater].join('/');
    if (!visualBatches.has(key)) visualBatches.set(key, { geometries: [], material: obj.material, isWater });
    visualBatches.get(key).geometries.push(obj.geometry.clone().applyMatrix4(obj.matrixWorld));
  });
  const flags = RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES | RAPIER.TriMeshFlags.DELETE_DEGENERATE_TRIANGLES;
  for (const [name, meshes] of groups) {
    const { vertices, indices } = collisionMesh(meshes);
    const collider = world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices, flags)
      .setFriction(0.85).setRestitution(0));
    solid.set(collider.handle, name);
  }
  for (const { geometries, material, isWater } of visualBatches.values()) {
    const geometry = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries);
    if (!geometry) throw new Error('Mismatched terrain geometry for ' + material.name);
    // An alpha surface keeps the shallow bed visible without a second scene render.
    if (isWater && material.transmission > 0) {
      material.transmission = 0;
      material.transparent = true;
      material.opacity = 0.44;
      material.depthWrite = false;
    }
    const obj = new THREE.Mesh(geometry, material);
    obj.castShadow = !isWater;
    obj.receiveShadow = true;
    visual.add(obj);
  }
  const rows = info.waterStations;
  for (let i = 0; i < rows.length - 1; i++) {
    const verts = [];
    for (const [x, near, far, top] of [rows[i], rows[i + 1]]) {
      verts.push(x, top + 0.002, near, x, top + 0.002, far, x, top - 0.17, near, x, top - 0.17, far);
    }
    const desc = RAPIER.ColliderDesc.convexHull(Float32Array.from(verts));
    if (!desc) throw new Error('Unable to construct water trigger');
    sensors.add(world.createCollider(desc.setSensor(true)).handle);
  }
  return createTerrainQueries(world, solid, sensors, rows, visual);
}

export function createTerrainQueries(world, solid, sensors = new Set(), stations = [], visual = new THREE.Group()) {
  const isSolid = collider => solid.has(collider.handle);
  function cast(origin, dir, max, filter = isSolid) {
    return world.castRayAndGetNormal(new RAPIER.Ray(origin, dir), max, true, NO_SENSORS,
      undefined, undefined, undefined, filter);
  }

  function height(x, z, ceiling = 10) {
    const hit = cast({ x, y: ceiling, z }, DOWN, 16);
    return hit ? ceiling - hit.timeOfImpact : null;
  }

  function waterHeight(x, z) {
    if (!stations.length || x < stations[0][0] || x > stations.at(-1)[0]) return null;
    let i = 1;
    while (i < stations.length - 1 && stations[i][0] < x) i++;
    const a = stations[i - 1];
    const b = stations[i];
    const t = (x - a[0]) / (b[0] - a[0]);
    const lo = THREE.MathUtils.lerp(a[1], b[1], t);
    const hi = THREE.MathUtils.lerp(a[2], b[2], t);
    return z >= lo && z <= hi ? THREE.MathUtils.lerp(a[3], b[3], t) : null;
  }

  function sensorOverlap(probe) {
    let found = false;
    world.intersectionPairsWith(probe, collider => { found ||= sensors.has(collider.handle); });
    return found;
  }

  function spawnPose(site, wheels) {
    const yaw = site.yaw;
    const heading = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const side = new THREE.Vector3(heading.z, 0, -heading.x);
    const heights = Object.entries(wheels).map(([label, [x, , z]]) => [
      label, height(site.x + side.x * x + heading.x * z, site.z + side.z * x + heading.z * z, 3.5),
    ]);
    if (heights.some(([, y]) => y === null)) throw new Error('Reset point has no ground');
    const { FL, FR, RL, RR } = Object.fromEntries(heights);
    heading.y = ((FL + FR) - (RL + RR)) / (2 * 0.295);
    side.y = ((FL + RL) - (FR + RR)) / (2 * 0.182);
    const up = heading.clone().cross(side).normalize();
    heading.normalize();
    side.crossVectors(up, heading).normalize();
    const rotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, heading));
    return { position: { x: site.x, y: (FL + FR + RL + RR) * 0.25 + 0.014, z: site.z }, rotation };
  }

  return { solid, sensors, visual, cast, height, waterHeight, sensorOverlap, spawnPose, isSolid, stations };
}

