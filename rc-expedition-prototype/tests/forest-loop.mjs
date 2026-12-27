import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createLoader } from '../src/assets.js';
import { STEP, createTerrainQueries, createWorld, mountTerrain } from '../src/terrain.js';
import { Rover } from '../src/rover.js';
import { DriveInput } from '../src/drive-input.js';
import { fitForestLoop, loopDistance, loopSites } from '../src/forest-loop.js';
import { mountForestEdge } from '../src/forest-edge.js';
import { mountFootbridge } from '../src/trail-layout.js';

await RAPIER.init();
const asset = name => readFile(new URL('../public/assets/' + name, import.meta.url));
const info = JSON.parse(await asset('vehicle.json'));
const map = JSON.parse(await asset('terrain.json'));
const data = await asset('rc-forest-terrain-v01.glb');
const { scene } = await createLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '');
const world = createWorld();
fitForestLoop(scene);
const terrain = mountTerrain(world, scene, map);
mountFootbridge(world, terrain, true);
world.step();
mountForestEdge(world,terrain);
const rover = new Rover(world, terrain, info, { relaxed: true });
const input = new DriveInput();
function settle(car, site) {
  input.clear();
  car.reset(site);
  for (let i = 0; i < 90; i++) car.step({ brake: true });
}
function drive(car, seconds) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) car.step(input.sample());
}

for (const angle of [0, 15, 25, 35, 42]) {
  const slope = THREE.MathUtils.degToRad(angle);
  const axis = new THREE.Vector3(0, Math.sin(slope), Math.cos(slope));
  const ramp = createWorld();
  const surface = ramp.createCollider(RAPIER.ColliderDesc.cuboid(4,0.1,6)
    .setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),-slope)));
  const query = createTerrainQueries(ramp,new Map([[surface.handle,'ground']]));
  ramp.step();
  const car = new Rover(ramp,query,info,{relaxed:true});
  const origin = { x:0, z:0, yaw:0 };
  settle(car,origin);
  const position = () => car.current.p.dot(axis);
  input.down('KeyW');
  drive(car,0.6);
  input.up('KeyW');
  input.down('Space');
  drive(car,0.4);
  input.up('Space');
  const stopped = position();
  drive(car,1);
  const drift = position() - stopped;
  const from = position();
  input.down('KeyW');
  let min = 0;
  for (let i=0;i<180;i++) {
    car.step(input.sample());
    min = Math.min(min,position()-from);
  }
  console.log(angle,'deg. Neutral drift, rollback and restart (mm)',[drift,min,position()-from].map(n=>Math.round(n*1000)));
  assert.ok(Math.abs(drift)<0.012 && min>-0.005 && position()-from>0.8);
  if (!angle) {
    const distances = [false,true].map(brake=>{
      settle(car,origin);
      input.down('KeyW');
      drive(car,1);
      const before = position();
      input.up('KeyW');
      if(brake) input.down('Space');
      drive(car,1);
      return position()-before;
    });
    console.log('Coast and brake (cm)',distances.map(n=>Math.round(n*100)));
    assert.ok(distances[0]>2*distances[1]);
    settle(car,origin);
    input.down('KeyW'); input.up('KeyW');
    drive(car,0.3);
    assert.ok(position()>0.01,'A short tap was lost');
  }
  ramp.free();
}

settle(rover,loopSites.start);
input.down('KeyW');
drive(rover,4);
assert.ok(Math.abs(rover.current.p.x-loopSites.start.x)<0.08 && rover.current.p.z < -2.65);
console.log('Straight crossing at 4 s',rover.current.p.toArray());

// A keyboard driver with discrete steering decisions at 10 Hz, no analogue input.
settle(rover,loopSites.start);
input.down('KeyW');
const f = new THREE.Vector3();
let maxError=0, wet=false, bridge=false, finished=false;
for(let i=0;i<190;i++){
  const {x,z}=rover.current.p;
  const cx=THREE.MathUtils.clamp(x,-0.41,0.35), cz=THREE.MathUtils.clamp(z,-2.93,2.09);
  const outward=Math.atan2(x-cx,z-cz);
  const error=loopDistance(x,z);
  const target=outward-Math.PI/2-Math.atan2(error,0.62);
  f.set(0,0,1).applyQuaternion(rover.current.q);
  const diff=target-Math.atan2(f.x,f.z);
  const turn=Math.atan2(Math.sin(diff),Math.cos(diff));
  for(const [key,active] of [['KeyA',turn>0.045],['KeyD',turn< -0.045]]) {
    if(active) input.down(key);
    else input.up(key);
  }
  drive(rover,0.1);
  maxError=Math.max(maxError,Math.abs(error));
  wet ||= rover.wet;
  bridge ||= rover.current.wheels.some(w=>w.surface==='Woodland_Footbridge');
  if(wet && x< -1.6 && z>1.5 && z<2.6){finished=true;break;}
}
console.log({wet,bridge,finished,maxError});
assert.ok(bridge && wet && finished && maxError<0.6);
world.free();
