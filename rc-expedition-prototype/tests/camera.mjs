
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { ChaseCamera } from '../src/chase-camera.js';
import { createWorld, createTerrainQueries } from '../src/terrain.js';

await RAPIER.init();
const world = createWorld();
const floor = world.createCollider(RAPIER.ColliderDesc.cuboid(4, 0.10, 4).setTranslation(0, -0.10, 0));
const trunk = world.createCollider(RAPIER.ColliderDesc.cylinder(1.8, 0.205).setTranslation(0, 1.8, -0.69));
world.step();
const terrain = createTerrainQueries(world, new Map([[floor.handle, 'terrain'], [trunk.handle, 'trunk']]));
const cam = new THREE.PerspectiveCamera(49, 1.6, 0.023, 66);
const chase = new ChaseCamera(cam, terrain);
const rover = new THREE.Object3D();

for (let i = 0; i < 72; i++) {
  rover.position.x = -0.63 + 1.26 * i / 71;
  chase.update(rover, 1 / 60, i === 0);
  const ray = cam.position.clone().sub(chase.pivot);
  const hit = terrain.cast(chase.pivot, ray.clone().normalize(), ray.length() - 0.001);
  assert.equal(hit, null, 'Tree obstructed the chase-to-crawler sightline at frame ' + i);
  assert.ok(cam.position.y > 0.18);
}
rover.position.set(0, 0, 0);
chase.update(rover, 1 / 60, true);
assert.ok(Math.abs(cam.position.x) > 0.20, 'The trailing camera did not use a clearance shoulder');
rover.position.set(0.85, 0, 0.16);
chase.update(rover, 1 / 60, true);
const trailHeight = cam.position.y;
chase.update(rover, 1 / 60, true, { wet: true });
assert.ok(cam.position.y > trailHeight + 0.12, 'The water view did not reveal more of the ground');
const wetRay = cam.position.clone().sub(chase.pivot);
assert.equal(terrain.cast(chase.pivot, wetRay.clone().normalize(), wetRay.length() - 0.001), null);
console.log('Chase cleared the trunk, selected a clear shoulder and raised the view for the stream.');

