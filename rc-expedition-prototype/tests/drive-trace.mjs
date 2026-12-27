import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createLoader } from '../src/assets.js';
import { STEP, createWorld, mountTerrain } from '../src/terrain.js';
import { Rover } from '../src/rover.js';
import { DriveInput } from '../src/drive-input.js';
import { fitForestLoop, loopSites } from '../src/forest-loop.js';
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
import { mountForestEdge } from '../src/forest-edge.js';
mountForestEdge(world,terrain);
const rover = new Rover(world, terrain, info, { relaxed: true });
const input = new DriveInput();
function settle(car, site) {
  input.clear();
  car.reset(site);
  for (let i = 0; i < 90; i++) car.step({ brake: true });
}
import { DriveLog } from '../src/drive-log.js';
import { writeFile } from 'node:fs/promises';
const log = new DriveLog(true);
const cases = [
  ['lurus', [[9,'W']]],
  ['kanan singkat', [[1,'W'],[.2,'WD'],[5,'W']]],
  ['kiri singkat', [[1,'W'],[.2,'WA'],[5,'W']]],
  ['mundur', [[4,'S']]],
  ['tikungan', [[3.9,'W'],[1.2,'WD'],[3,'W']]],
  ['putar', [[6,'WD']]],
  ['lepas dari pagar', [[7,'W'],[1.5,'S']]],
];
for (const [name,route] of cases) {
  settle(rover,loopSites.start);
  log.begin('start',rover,name);
  let last='';
  for(const [duration,keys] of route){
    for(const k of last) if(!keys.includes(k)) input.up('Key'+k);
    for(const k of keys) if(!last.includes(k)) input.down('Key'+k);
    last=keys;
    for(let i=0;i<Math.round(duration/STEP);i++){
      const cmd=input.sample();
      rover.step(cmd);
      log.step(rover,cmd,keys);
      const {x,y,z}=rover.current.p;
      const {minX,maxX,minZ,maxZ}=map.bounds;
      if(x<minX-.35||x>maxX+.35||z<minZ-.35||z>maxZ+.35||y<-.65){
        log.record(rover,cmd,keys,'auto-reset'); break;
      }
    }
  }
  const samples=log.rows.filter(r=>r.run===log.run);
  console.log(name);
  assert.ok(!samples.some(r=>r.event==='auto-reset'||r.upright<0),'Unexpected fall on '+name);
  assert.ok(!samples.some(r=>r.tires.some(t=>/^Forest_/.test(t))), 'Tire climbed a tree or fence');
  if (name==='lurus') {
    assert.equal(samples.at(-1).limitedBy,'Forest_Fence');
    assert.ok(Math.abs(samples.at(-1).heading)<3);
  }
  if (name==='lepas dari pagar') assert.ok(samples.at(-1).z > -4.2 && samples.at(-1).speed < -0.5);
  for(const r of samples.filter((r,i)=>i%10===0||i===samples.length-1))
    console.log(r.t,r.keys,r.x,r.z,Math.round(r.heading),r.speed,r.contacts,r.area,r.hit.join(','),r.event);
}
await writeFile(new URL('../review/drive-after.json',import.meta.url),JSON.stringify(log.rows,null,1));
world.free();
