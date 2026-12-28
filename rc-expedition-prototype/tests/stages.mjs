import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createLoader } from '../src/assets.js';
import { STEP, createWorld, mountTerrain } from '../src/terrain.js';
import { Rover } from '../src/rover.js';
import { DriveInput } from '../src/drive-input.js';
import { mountForestEdge } from '../src/forest-edge.js';
import { fitForestLoop, loopSites } from '../src/forest-loop.js';
import { fitHikingTerrain, mountFootbridge } from '../src/trail-layout.js';
import { COURSES, CourseProgress, STAGES, stageFrom } from '../src/stages.js';

await RAPIER.init();
const asset = name => readFile(new URL('../public/assets/' + name, import.meta.url));
const info = JSON.parse(await asset('vehicle.json'));
const map = JSON.parse(await asset('terrain.json'));
assert.deepEqual(STAGES.map(stage => stageFrom(new URL(stage.href, 'http://localhost/').searchParams)), ['track', 'flags', 'forest']);

async function load(relaxed) {
  const data = await asset('rc-forest-terrain-v01.glb');
  const { scene } = await createLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '');
  const world = createWorld();
  relaxed ? fitForestLoop(scene) : fitHikingTerrain(scene);
  const terrain = mountTerrain(world, scene, map);
  mountFootbridge(world, terrain, relaxed);
  world.step();
  if (relaxed) mountForestEdge(world, terrain);
  return { world, rover: new Rover(world, terrain, info, { relaxed }) };
}

// Finish each stage with keys only, deciding ten times a second. Like a careful
// player, lift off above the chosen pace and back up when the truck is stuck.
function run(name, rover, site, route, { pace = 9, lookahead = 0.42, seconds = 60, next = 1, until = Infinity } = {}) {
  const input = new DriveInput(), progress = new CourseProgress(COURSES[name].gates);
  const points = [[site.x, site.z], ...route].map(p => new THREE.Vector2(...p));
  const along = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + points[i].distanceTo(points[i - 1]));
  const at = s => {
    let i = 1;
    while (i < points.length - 1 && along[i] < s) i++;
    return points[i - 1].clone().lerp(points[i], THREE.MathUtils.clamp((s - along[i - 1]) / (along[i] - along[i - 1]), 0, 1));
  };
  const here = new THREE.Vector2(), facing = new THREE.Vector3(), passed = [];
  const hold = (key, active) => active ? input.held.has(key) || input.down(key) : input.up(key);
  progress.reset(next, true);
  rover.settle(site);
  let station = 0, stuck = 0, backing = 0, reversed = 0, steepest = 0;
  for (let i = 0; i < seconds * 10 && !progress.finished && progress.next < until; i++) {
    here.set(rover.current.p.x, rover.current.p.z);
    let nearest = Infinity;
    for (let s = Math.max(0, station - 0.3); s < station + 0.5; s += 0.02) {
      const d = at(s).distanceTo(here);
      if (d < nearest) { nearest = d; station = s; }
    }
    const target = at(station + lookahead);
    facing.set(0, 0, 1).applyQuaternion(rover.current.q);
    const diff = Math.atan2(target.x - here.x, target.y - here.y) - Math.atan2(facing.x, facing.z);
    const turn = Math.atan2(Math.sin(diff), Math.cos(diff));
    if (!backing) {
      stuck = Math.abs(rover.speed) < 0.05 && i > 5 ? stuck + 1 : 0;
      if (stuck > 8 || Math.abs(turn) > 1.05) { backing = 9; reversed++; stuck = 0; }
    } else backing--;
    const steer = backing ? -turn : turn;
    hold('KeyA', steer > 0.07);
    hold('KeyD', steer < -0.07);
    hold('KeyW', !backing && rover.speed < pace);
    hold('KeyS', !!backing);
    for (let j = 0; j < 18; j++) {
      const command = input.sample(), before = progress.next;
      rover.step(command);
      progress.step(rover.current.p, STEP, !!command.throttle);
      if (progress.next !== before) passed.push(+progress.time.toFixed(1));
    }
    const t = rover.telemetry();
    steepest = Math.max(steepest, Math.abs(t.roll), Math.abs(t.pitch));
  }
  const result = { name, pace, finished: progress.finished, time: +progress.time.toFixed(1), gates: passed, reversed,
    steepest: Math.round(steepest * 180 / Math.PI), end: rover.current.p.toArray().map(v => +v.toFixed(2)) };
  console.log(JSON.stringify(result));
  return result;
}

const lap = [[-1.96, 1], [-1.96, -1.2], [-1.96, -2.7], [-1.5, -3.95], [-0.4, -4.48], [0.5, -4.45], [1.5, -3.85], [1.9, -2.8],
  [1.9, -1], [1.9, 1.2], [1.8, 2.4], [1.2, 3.35], [0.3, 3.64], [-0.6, 3.6], [-1.5, 3.1], [-1.9, 2.2], [-1.96, 1.2]];
const { start, route, respawn } = COURSES.forest;
const parts = {
  async flags() {
    const { rover } = await load(true);
    assert.ok(run('flags', rover, loopSites.start, lap).finished);
  },
  async lap(pace) {
    const { rover } = await load(false);
    assert.ok(run('forest', rover, start, route, { pace: Number(pace), lookahead: 0.34, seconds: 200 }).finished,
      'The Forest stage must be possible with a keyboard');
  },
  // R must return the truck to four tires, with the next gate still in reach.
  async respawn(...gates) {
    const { rover } = await load(false);
    for (const next of gates.map(Number)) {
      const site = respawn[next];
      rover.settle(site);
      assert.equal(rover.current.wheels.filter(wheel => wheel.contact).length, 4, 'Bad respawn before gate ' + next);
      const ahead = ([x, z]) => (x - site.x) * Math.sin(site.yaw) + (z - site.z) * Math.cos(site.yaw) > 0.15;
      const away = ([x, z]) => Math.hypot(x - site.x, z - site.z);
      const nearest = route.filter(ahead).sort((a, b) => away(a) - away(b))[0];
      const rest = run('forest', rover, site, route.slice(route.indexOf(nearest)),
        { pace: 0.3, lookahead: 0.34, next, until: next + 1, seconds: 60 });
      assert.ok(rest.gates.length, 'Cannot reach gate ' + next + ' after a respawn');
    }
  },
};
const [part, ...values] = process.argv.slice(2);
if (part) {
  await parts[part](...values);
  process.exit(0);
}
// The drives do not depend on each other, so each runs in its own process.
const file = fileURLToPath(import.meta.url);
const codes = await Promise.all([['flags'], ['lap', '0.24'], ['lap', '0.3'], ['lap', '0.36'], ['respawn', '2', '3', '4', '5', '6'], ['respawn', '7', '8', '9', '10']]
  .map(args => new Promise(done => spawn(process.execPath, [file, ...args], { stdio: 'inherit' }).on('close', done))));
assert.ok(codes.every(code => code === 0), 'A stage drive failed');

// Crossing the finish line first, as at the start of the lap, must not count.
const progress = new CourseProgress(COURSES.flags.gates);
progress.step({ x: -1.96, z: 2.3 }, STEP, true);
progress.step({ x: -1.96, z: 2.0 }, STEP, true);
assert.equal(progress.next, 1);
console.log('Stage checks passed.');
