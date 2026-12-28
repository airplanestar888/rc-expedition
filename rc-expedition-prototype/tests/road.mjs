import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createLoader } from '../src/assets.js';
import { STEP, createWorld, mountTerrain } from '../src/terrain.js';
import { Rover } from '../src/rover.js';
import { DriveInput } from '../src/drive-input.js';
import { mountForestEdge } from '../src/forest-edge.js';
import { CourseProgress } from '../src/stages.js';
import { createRoad, fitRoad } from '../src/road-track.js';

await RAPIER.init();
const asset = name => readFile(new URL('../public/assets/' + name, import.meta.url));
const info = JSON.parse(await asset('vehicle.json'));
const map = JSON.parse(await asset('track.json'));
const data = await asset('rc-forest-track-v01.glb');
const { scene } = await createLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '');
const world = createWorld();
fitRoad(scene);
const terrain = mountTerrain(world, scene, map);
const road = createRoad(map);
world.step();
mountForestEdge(world, terrain, road.fence());
const rover = new Rover(world, terrain, info, { relaxed: true });
const input = new DriveInput();
const progress = new CourseProgress(road.gates);
const forward = new THREE.Vector3();

for (const [name, site] of Object.entries(road.sites)) {
  rover.settle(site);
  assert.equal(rover.current.wheels.filter(wheel => wheel.contact).length, 4, name + ' must start on four tires');
}

// Keyboard driver: steering keys only, one decision every tenth of a second.
function run(aim) {
  input.clear();
  rover.settle(road.sites.start);
  progress.reset(1, true);
  input.down('KeyW');
  const surfaces = new Set();
  let maxError = 0, slowest = Infinity;
  for (let i = 0; i < 600 && !progress.finished; i++) {
    const { x, z } = rover.current.p;
    const { distance, station } = road.nearest(x, z);
    const target = road.at(station + 0.5);
    forward.set(0, 0, 1).applyQuaternion(rover.current.q);
    const side = aim * 0.2;
    const tx = target.x + Math.cos(target.yaw) * side, tz = target.z - Math.sin(target.yaw) * side;
    const diff = Math.atan2(tx - x, tz - z) - Math.atan2(forward.x, forward.z);
    const turn = Math.atan2(Math.sin(diff), Math.cos(diff));
    for (const [key, active] of [['KeyA', turn > 0.05], ['KeyD', turn < -0.05]]) active ? input.down(key) : input.up(key);
    for (let j = 0; j < 18; j++) {
      const command = input.sample();
      rover.step(command);
      progress.step(rover.current.p, STEP, !!command.throttle);
    }
    maxError = Math.max(maxError, distance);
    if (i > 15) slowest = Math.min(slowest, Math.abs(rover.speed));
    for (const wheel of rover.current.wheels) if (wheel.contact) surfaces.add(wheel.material + ':' + wheel.surface);
  }
  return { aim, finished: progress.finished, time: +progress.time.toFixed(1), maxError: +maxError.toFixed(3), slowest: +slowest.toFixed(2),
    end: rover.current.p.toArray().map(v => +v.toFixed(2)), surfaces: [...surfaces] };
}
for (const aim of [0, -1, 1]) {
  const result = run(aim);
  console.log(result);
  assert.ok(result.finished && result.maxError < 0.45 && result.slowest > 0.3);
  assert.ok(result.surfaces.some(s => s.includes('Bridge')) && result.surfaces.some(s => s.startsWith('mud:')) &&
    result.surfaces.some(s => s.includes('Exposed_Root')), 'Bridge, mud and roots must all be crossed');
}

// Skipping ahead must not count, and neither must passing a gate backwards.
progress.reset(1, true);
progress.step(road.at(road.gates[3].station - 0.1), STEP, true);
progress.step(road.at(road.gates[3].station + 0.1), STEP, true);
assert.equal(progress.next, 1);
progress.step(road.at(road.gates[1].station + 0.1), STEP, true);
progress.step(road.at(road.gates[1].station - 0.1), STEP, true);
assert.equal(progress.next, 1);
progress.step(road.at(road.gates[1].station + 0.1), STEP, true);
assert.equal(progress.next, 2);
const mudStart = road.nearest(-0.6, -1.09), mudEnd = road.nearest(-0.77, 0.29);
console.log('Mud mesh stations', mudStart.station.toFixed(2), mudEnd.station.toFixed(2), 'gate 3', road.gates[3].station.toFixed(2),
  'bridge', road.nearest(-3.09, 0.92).station.toFixed(2), road.nearest(-2.76, -0.53).station.toFixed(2), 'gate 1', road.gates[1].station.toFixed(2));

// The fence keeps the truck in, including across the cut corners.
for (let i = 0; i < 8; i++) {
  const angle = i * Math.PI / 4 + 0.2;
  const hit = terrain.cast({ x: 0.46, y: 1.5, z: -0.33 }, { x: Math.sin(angle), y: 0, z: Math.cos(angle) }, 9,
    c => terrain.solid.get(c.handle) === 'Forest_Fence');
  assert.ok(hit, 'Fence gap at ' + i);
}
console.log('Road map checks passed.');
world.free();
