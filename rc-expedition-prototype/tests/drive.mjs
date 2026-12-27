
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createLoader } from '../src/assets.js';
import { STEP, createTerrainQueries, createWorld, mountTerrain } from '../src/terrain.js';
import { DriveInput } from '../src/drive-input.js';
import { DriveLog } from '../src/drive-log.js';
import { Rover, WHEELS } from '../src/rover.js';
import { fitHikingTerrain, HIKING_HEADING, HIKING_LOOP, mountFootbridge } from '../src/trail-layout.js';
import { scenarios, testDriver } from './routes.mjs';

await RAPIER.init();
const directory = new URL('../public/assets/', import.meta.url);
const cfg = name => fs.readFile(new URL(name, directory), 'utf8').then(JSON.parse);
const [vehicle, terrainInfo] = await Promise.all([cfg('vehicle.json'), cfg('terrain.json')]);
const reports = {};

async function load(name) {
  const file = await fs.readFile(new URL(name, directory));
  const data = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  assert.equal(data.asset.version, '2.0');
  assert.ok(data.extensionsUsed.includes('EXT_meshopt_compression'));
  assert.equal(data.images, undefined);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  return { file, gltf: await createLoader().parseAsync(buffer, '') };
}

const truck = await load('rc-crawler-v01.glb');
const field = await load('rc-forest-terrain-v01.glb');
const chassis = truck.gltf.scene.getObjectByName('Chassis');
assert.ok(chassis && truck.gltf.scene.getObjectByName('Body').parent === chassis);
const bounds = new THREE.Box3().setFromObject(truck.gltf.scene, true);
const size = bounds.getSize(new THREE.Vector3());

assert.ok(Math.abs(size.x - 0.23858) < 0.00012 && Math.abs(size.z - 0.48128) < 0.00012);
for (const name of WHEELS) {
  const wheel = truck.gltf.scene.getObjectByName('Wheel_' + name);
  assert.equal(wheel.parent, chassis);
  assert.ok(wheel.position.distanceTo(new THREE.Vector3(...vehicle.wheels[name])) < 1e-6);
  assert.equal(Math.sign(wheel.position.z), name.startsWith('F') ? 1 : -1);
  assert.equal(Math.sign(wheel.position.x), name.endsWith('L') ? 1 : -1);
  assert.ok(wheel.quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
  assert.ok(wheel.scale.distanceTo(new THREE.Vector3(1, 1, 1)) < 1e-6);
}
const terrainBounds = new THREE.Box3().setFromObject(field.gltf.scene.getObjectByName('Terrain_Study_Section'), true).getSize(new THREE.Vector3());
assert.ok(Math.abs(terrainBounds.x - 12.35) < 0.003 && Math.abs(terrainBounds.z - 12.52) < 0.003);
reports.assets = {
  vehicleMetres: [size.z, size.x, size.y].map(v => +v.toFixed(5)),
  terrainMetres: [terrainBounds.x, terrainBounds.z].map(v => +v.toFixed(3)),
  vehicleBytes: truck.file.length, terrainBytes: field.file.length,
  axes: '+Z forward, +Y up, +X left; local X wheel spin',
  wheelPivots: vehicle.wheels,
};

const flatWorld = createWorld();
const flatCollider = flatWorld.createCollider(RAPIER.ColliderDesc.cuboid(8, 0.15, 8).setTranslation(0, -0.15, 0));
const wall = flatWorld.createCollider(RAPIER.ColliderDesc.cuboid(1.2, 0.38, 0.006).setTranslation(0, 0.38, 4.20));
const flat = createTerrainQueries(flatWorld, new Map([[flatCollider.handle, 'flat'], [wall.handle, '12 mm barrier']]));
flatWorld.step();
const bench = new Rover(flatWorld, flat, vehicle);
const vent = { x: 0, z: 0, yaw: 0 };
bench.settle(vent);
function flatGap(rover) {
  const orientation = rover.current.q;
  const centre = rover.current.p;
  return Math.max(...rover.axes.map((axis, i) =>
    Math.abs(new THREE.Vector3(axis.x, rover.current.wheels[i].y, axis.z).applyQuaternion(orientation).y
      + centre.y - vehicle.wheelRadius)));
}
let gap = flatGap(bench);
assert.equal(bench.current.wheels.filter(wheel => wheel.contact).length, 4);
assert.ok(gap < 0.002);
for (let i = 0; i < 350; i++) {
  bench.step({ throttle: 1 });
  gap = Math.max(gap, flatGap(bench));
}
const peak = bench.speed;
assert.ok(peak > 1.15 && gap < 0.003);
assert.ok(bench.current.wheels.every(w => w.spin > 10));
const before = bench.current.p.z;
let steps = 0;
while (Math.abs(bench.speed) > 0.05 && steps++ < 180) bench.step({ brake: true });
const distance = bench.current.p.z - before;
assert.ok(Math.abs(bench.speed) <= 0.05 && distance < 0.35);
reports.flatBrake = { speedKmh: +(peak * 3.6).toFixed(2), stopMetres: +distance.toFixed(3),
  maxTireGapMm: +(gap * 1000).toFixed(2), stoppedInSeconds: +(steps * STEP).toFixed(2) };
bench.settle(vent);
for (let i = 0; i < 360; i++) bench.step({ throttle: 0.55, turn: 0.8 });
assert.ok(bench.current.p.x > 0.15 && bench.current.wheels[0].steering > bench.current.wheels[1].steering);
reports.steering = { displacementMetres: bench.current.p.toArray().map(x => +x.toFixed(3)),
  frontAnglesDegrees: bench.current.wheels.slice(0, 2).map(w => +(w.steering * 180 / Math.PI).toFixed(1)) };

bench.settle({ x: 0, z: 3.25, yaw: 0 });
bench.body.setLinvel({ x: 0, y: 0, z: 8 }, true);
let furthest = -Infinity;
for (let i = 0; i < 170; i++) {
  bench.step({ throttle: 1 });
  furthest = Math.max(furthest, bench.current.p.z);
}
assert.ok(furthest + 0.233 < 4.22, 'High-speed chassis passed into the 12 mm wall');
reports.ccdWall = { impactSetupMetresPerSecond: 8, wallThicknessMm: 12,
  wallNearFace: 4.194, furthestFrontProxy: +(furthest + 0.233).toFixed(3) };

reports.crawlRamps = [];
for (const degrees of [15, 25, 30, 35]) {
  const grade = Math.tan(THREE.MathUtils.degToRad(degrees));
  const rampWorld = createWorld();
  const ramp = rampWorld.createCollider(RAPIER.ColliderDesc.trimesh(
    Float32Array.from([-3, -3 * grade, -3, 3, -3 * grade, -3, 3, 4 * grade, 4, -3, 4 * grade, 4]),
    Uint32Array.from([0, 3, 2, 0, 2, 1]), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.85));
  const rampTerrain = createTerrainQueries(rampWorld, new Map([[ramp.handle, 'ground']]));
  rampWorld.step();
  const crawler = new Rover(rampWorld, rampTerrain, vehicle);
  crawler.settle(vent);
  const axis = new THREE.Vector3(0, grade, 1).normalize();
  const from = crawler.current.p.dot(axis);
  let minTravel = 0;
  for (let step = 0; step < 360; step++) {
    crawler.step({ throttle: 0.12 });
    minTravel = Math.min(minTravel, crawler.current.p.dot(axis) - from);
  }
  const travelled = crawler.current.p.dot(axis) - from;
  const crawlSpeed = crawler.speed * 3.6;
  const stopFrom = crawler.current.p.dot(axis);
  for (let step = 0; step < 360; step++) crawler.step({});
  const stopped = crawler.current.p.dot(axis);
  for (let step = 0; step < 360; step++) crawler.step({ throttle: 1, crawl: true });
  const restarted = crawler.current.p.dot(axis) - stopped;
  assert.ok(travelled > 0.18 && minTravel > -0.015, degrees + '° dry crawl stalled or rolled backward');
  assert.ok(Math.abs(stopped - stopFrom) < 0.04 && restarted > 0.26, degrees + '° hill hold or restart failed');
  assert.ok(crawler.current.wheels.every(w => w.contact));
  reports.crawlRamps.push({ degrees, travelledMm: Math.round(travelled * 1000), speedKmh: +crawlSpeed.toFixed(2),
    neutralDriftMm: Math.round((stopped - stopFrom) * 1000), restartedMm: Math.round(restarted * 1000) });
  rampWorld.free();
}

const world = createWorld();
fitHikingTerrain(field.gltf.scene);
const terrain = mountTerrain(world, field.gltf.scene, terrainInfo);
mountFootbridge(world, terrain);
world.step();
const rover = new Rover(world, terrain, vehicle);
const testResults = [];
for (const scenario of scenarios(terrainInfo.defaultSpawn)) {
  rover.settle(scenario.site);
  const start = rover.current.p.clone();
  const driver = testDriver(scenario);
  const surfaces = new Set();
  let maxPitch = 0;
  let maxRoll = 0;
  let lowestStroke = Infinity;
  let highestStroke = 0;
  let waterSteps = 0;
  let finalFrame;
  let largestPenetration = 0;
  let observedWetTread = false;
  for (let i = 0; i < Math.round(7 / STEP); i++) {
    const sample = rover.telemetry();
    finalFrame = driver(sample);
    if (finalFrame.done) break;
    rover.step(finalFrame.input);
    assert.ok(rover.current.p.toArray().every(Number.isFinite));
    const data = rover.telemetry();
    maxPitch = Math.max(maxPitch, Math.abs(data.pitch));
    maxRoll = Math.max(maxRoll, Math.abs(data.roll));
    waterSteps += Number(data.inSensor);
    for (const wheel of data.wheels) {
      assert.ok(Number.isFinite(wheel.spin));
      if (!wheel.contact) continue;
      assert.ok(wheel.surface && !wheel.surface.includes('Water'), 'Suspension rode on a water sensor');
      surfaces.add(wheel.surface);
      observedWetTread ||= wheel.wet;
      lowestStroke = Math.min(lowestStroke, wheel.compression);
      highestStroke = Math.max(highestStroke, wheel.compression);
    }
    for (const hull of rover.hull) {
      world.contactPairsWith(hull, collider => {
        if (!terrain.solid.has(collider.handle)) return;
        world.contactPair(hull, collider, manifold => {
          for (let j = 0; j < manifold.numContacts(); j++) {
            largestPenetration = Math.max(largestPenetration, -manifold.contactDist(j));
          }
        });
      });
    }
  }
  const elevation = rover.current.p.y - start.y;
  const result = {
    test: scenario.label, completed: finalFrame.done, drivenMetres: +finalFrame.along.toFixed(2),
    elevationMetres: +elevation.toFixed(2), peakPitchDegrees: +(maxPitch * 180 / Math.PI).toFixed(1),
    peakRollDegrees: +(maxRoll * 180 / Math.PI).toFixed(1), suspensionRangeMm: +(highestStroke - lowestStroke).toFixed(1),
    sensorSeconds: +(waterSteps * STEP).toFixed(2), hullContactPenetrationMm: +(largestPenetration * 1000).toFixed(2),
    surfaces: [...surfaces],
  };
  console.log(JSON.stringify(result));
  assert.ok(finalFrame.done, scenario.label + ' did not reach the end of its test section');
  if (scenario.feature) assert.ok(surfaces.has(scenario.feature));
  if (scenario.water) assert.ok(waterSteps > 80 && observedWetTread && surfaces.has('ground'));
  if (scenario.elevation > 0) assert.ok(elevation > scenario.elevation);
  if (scenario.elevation < 0) assert.ok(elevation < scenario.elevation);
  assert.ok(largestPenetration < 0.018);
  testResults.push(result);
}
reports.drives = testResults;

function driveAccess(label, site, points, options = {}) {
  rover.settle(site);
  const route = testDriver({ route: points, throttle: options.throttle ?? 0.55 });
  let stoppedInWater = false;
  let wetFrames = 0;
  let footbridgeContacts = 0;
  let done = false;
  const start = rover.current.p.clone();
  for (let step = 0; step < 10 / STEP; step++) {
    const sample = rover.telemetry();
    const next = route(sample);
    done = next.done;
    if (sample.wet) wetFrames++;
    if (sample.wheels.some(wheel => wheel.surface === 'Woodland_Footbridge')) footbridgeContacts++;
    if (done) break;
    if (options.pauseInStream && !stoppedInWater && wetFrames === 55) {
      for (let pause = 0; pause < 180; pause++) rover.step({ brake: true });
      stoppedInWater = true;
    }
    rover.step(next.input);
  }
  assert.ok(done, label + ' did not reach the exit');
  const finish = new THREE.Vector2(rover.current.p.x, rover.current.p.z);
  assert.ok(finish.distanceTo(new THREE.Vector2(...points.at(-1))) < 0.28, label + ' left the route at the exit');
  if (options.pauseInStream) assert.ok(stoppedInWater && !rover.current.wheels.some(wheel => wheel.wet));
  else assert.equal(wetFrames, 0, label + ' took the crawler into the stream');
  if (options.bridge) assert.ok(footbridgeContacts > 70, 'Crawler did not drive on the physical deck');
  return { label, displacementMetres: +rover.current.p.distanceTo(start).toFixed(2), stoppedInWater,
    wetSeconds: +(wetFrames * STEP).toFixed(2), deckContactSeconds: +(footbridgeContacts * STEP).toFixed(2) };
}

const walking = HIKING_LOOP.slice(-5).reverse().map(([x, z]) => [x, z]);
reports.access = [
  driveAccess('South hiking trail', { ...terrainInfo.defaultSpawn, yaw: HIKING_HEADING }, walking),
  driveAccess('Dry footbridge', { x: -1.96, z: 1.13, yaw: Math.PI },
    [[-1.96, 1.13], [-1.96, 0.22], [-1.96, -0.79], [-1.70, -1.24]], { bridge: true }),
];
for (const route of scenarios(terrainInfo.defaultSpawn).filter(route => route.water)) {
  for (const offset of [-0.08, 0.08]) {
    const first = [route.site.x + offset, route.site.z];
    reports.access.push(driveAccess(route.label + ' from ' + offset + ' m', { ...route.site, x: first[0] },
      [first, ...route.route.slice(1)], { pauseInStream: true, throttle: 0.7 }));
  }
}
rover.settle({ x: 0, z: 0.52, yaw: Math.PI });
for (let step = 0; step < 231; step++) rover.step({ throttle: 1 });
assert.ok(rover.wet && rover.current.p.z < -0.10, 'Crawler did not enter the unmarked south bank');
const recoveryStart = rover.current.p.z;
const heading = new THREE.Vector3();
for (let step = 0; step < 1000; step++) {
  const { x, z } = rover.current.p;
  if (!rover.wet && z > 0.53) break;
  heading.set(0, 0, 1).applyQuaternion(rover.current.q);
  const desired = Math.atan2(x, -0.36);
  const error = desired - Math.atan2(heading.x, heading.z);
  const turn = THREE.MathUtils.clamp(-2.6 * Math.atan2(Math.sin(error), Math.cos(error)), -1, 1);
  rover.step({ throttle: -0.64, turn });
}
assert.ok(!rover.wet && rover.current.p.z > 0.53,
  'Crawler could not reverse out at the south bank: ' + JSON.stringify(rover.current.p.toArray()));
reports.bankRecovery = { reversedMetres: +(rover.current.p.z - recoveryStart).toFixed(2), exitedWater: !rover.wet };
console.log(JSON.stringify({ crawlRamps: reports.crawlRamps, access: reports.access, bankRecovery: reports.bankRecovery }));

// Drive into a trunk from its south side using the actual terrain and collider.
rover.settle({ x: -0.68, z: 2.62, yaw: Math.PI });
let literalTrunk = '';
let nearestZ = Infinity;
for (let i = 0; i < 540; i++) {
  rover.step({ throttle: 1 });
  nearestZ = Math.min(nearestZ, rover.current.p.z);
  for (const collider of [...rover.hull, ...rover.guards]) {
    world.contactPairsWith(collider, target => {
      const name = terrain.solid.get(target.handle) ?? '';
      if (name.startsWith('Forest_Proxy')) literalTrunk = name;
    });
  }
}
assert.ok(literalTrunk && nearestZ > 1.62, 'Crawler passed through the test tree');
reports.terrainImpact = { collider: literalTrunk, nearestCentreZ: +nearestZ.toFixed(3) };

// Use the same spawn, controls and log as the technical trail in the browser.
const climb = scenarios(terrainInfo.defaultSpawn).find(s => s.id === 'climb');
const input = new DriveInput();
const log = new DriveLog(false);
function tick() {
  const cmd = input.sample();
  rover.step(cmd);
  log.step(rover, cmd, [...input.held].join('+'));
}
function verifyHold(seconds) {
  const start = rover.current.p.clone();
  const rotation = rover.current.q.clone();
  let drift = 0;
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    tick();
    drift = Math.max(drift, start.distanceTo(rover.current.p));
    assert.ok(rover.parked && rotation.equals(rover.current.q), 'Rocky Climb turned without input');
  }
  assert.ok(drift < 0.0001, 'Rocky Climb drifted at rest');
  assert.ok(rover.current.wheels.every(w => w.rpm === 0));
  return drift * 1000;
}
reports.rockyHold = [];
for (const key of ['KeyW', 'KeyS']) {
  input.clear();
  rover.settle(climb.site);
  log.begin(climb.id, rover, 'spawn');
  const driftMm = verifyHold(30);
  assert.ok(log.rows.at(-1).t >= 29 && log.rows.at(-1).parked);
  const start = rover.current.p.clone();
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(rover.current.q);
  input.down(key);
  tick();
  assert.ok(!rover.parked && !rover.body.isSleeping(), key + ' did not release the brake');
  for (let i = 1; i < 0.3 / STEP; i++) tick();
  const distance = rover.current.p.clone().sub(start).dot(forward);
  assert.ok((key === 'KeyW' ? distance : -distance) > 0.05, key + ' drove in the wrong direction');
  input.up(key);
  const released = rover.current.p.clone();
  let ticks = 0;
  while (!rover.parked && ticks < 0.5 / STEP) { tick(); ticks++; }
  const coast = released.distanceTo(rover.current.p);
  assert.ok(rover.parked && coast < 0.08, key + ' did not stop on release');
  const afterStopMm = verifyHold(5);
  reports.rockyHold.push({ key, driftMm, afterStopMm, travelMm: Math.round(distance * 1000),
    stoppingMm: Math.round(coast * 1000), stoppingSeconds: +(ticks * STEP).toFixed(3) });
}
console.log('Rocky Climb idle and restart', reports.rockyHold);

const review = new URL('../review/', import.meta.url);
await fs.mkdir(review, { recursive: true });
await fs.writeFile(new URL('physics-results.json', review), JSON.stringify(reports, null, 2) + '\n');
console.log('Asset, flat, impact, root, ford, climb and downhill checks passed.');





