import RAPIER from '@dimforge/rapier3d-compat';
import { readFile, writeFile } from 'node:fs/promises';
import { Rover, WHEELS } from '../src/rover.js';
import { createWorld, createTerrainQueries } from '../src/terrain.js';
import assert from 'node:assert/strict';

await RAPIER.init();
const vehicle = JSON.parse(await readFile(new URL('../public/assets/vehicle.json',import.meta.url)));
function rig({step = 0, name = 'Forest_Fence', distance = 0.70, relaxed = true} = {}) {
  const world = createWorld(), solid = new Map();
  function box(x,y,z,w,h,d,tag) {
    const c = world.createCollider(RAPIER.ColliderDesc.cuboid(w/2,h/2,d/2).setTranslation(x,y,z));
    solid.set(c.handle,tag);
    return c;
  }
  const floor=box(0,-.1,0,4,.2,10,'ground');
  if(step)box(0,step/2,distance+.5,1,step,1,name);
  const terrain = createTerrainQueries(world,solid);
  world.step();
  const car = new Rover(world,terrain,vehicle,{relaxed});
  car.reset({x:0,z:0,yaw:0});
  for(let i=0;i<90;i++)car.step({brake:true});
  return {world,car,floor,box,terrain};
}

const report = {};
function sample(car) {
  return car.current.wheels.map((w,i)=>({
    wheel:WHEELS[i], surface:w.material, rpm:Math.round(w.rpm), loadN:+w.normalLoad.toFixed(2),
    forceN:+w.driveForce.toFixed(2), torqueNm:+w.motorTorque.toFixed(3), slip:+w.slip.toFixed(3),
  }));
}

// Motor rotation must not impart any horizontal thrust in free fall.
for(const direction of [1,-1]){
  const {world,car}=rig();
  car.body.setTranslation({x:0,y:4,z:0},true);
  const start=car.current.p.z;
  for(let i=0;i<90;i++) car.step({throttle:direction});
  for(const w of car.current.wheels){
    assert.ok(!w.contact && w.driveForce===0 && w.rpm*direction>220);
  }
  assert.ok(Math.abs(car.current.p.z-start)<0.002);
  report[direction>0?'freeSpin':'freeReverse']=sample(car);
  for(let i=0;i<32;i++) car.step({brake:true});
  assert.ok(car.current.wheels.every(w=>Math.abs(w.rpm)<1));
  world.free();
}

// The left-front tire drops over an edge while three tires still drive.
{
  const {world,car,box,floor}=rig();
  world.removeCollider(floor,true);
  box(0,-.1,-1,2,.2,2,'ground');
  box(-.5,-.1,1,1,.2,2,'ground');
  world.step();
  for(let i=0;i<18;i++)car.step({throttle:1});
  const [fl,fr,rl,rr]=car.current.wheels;
  assert.ok(!fl.contact && fl.driveForce===0 && fl.rpm>fr.rpm);
  assert.ok([fr,rl,rr].every(w=>w.contact && w.driveForce>1));
  report.oneWheelUp=sample(car);
  world.free();
}

// Both front tires leave the ground together. Only the rear patch pair
// may propel the chassis during the short interval before the nose drops.
{
  const {world,car,box,floor}=rig();
  world.removeCollider(floor,true);
  box(0,-.1,-1,2,.2,2,'ground');
  world.step();
  for(let i=0;i<12;i++)car.step({throttle:1});
  const [fl,fr,rl,rr]=car.current.wheels;
  assert.ok([fl,fr].every(w=>!w.contact && w.driveForce===0 && w.rpm>200));
  assert.ok([rl,rr].every(w=>w.contact && w.driveForce>1 && w.rpm<fl.rpm));
  assert.ok(car.current.p.z>0.005 && car.speed>0.1);
  report.frontAxleUp=sample(car);
  world.free();
}

// Check both axles on a split surface under identical throttle.
{
  const {world,car,box,floor}=rig();
  world.removeCollider(floor,true);
  box(.5,-.1,0,1,.2,8,'Mud');
  box(-.5,-.1,0,1,.2,8,'Rock');
  world.step();
  for(let i=0;i<90;i++)car.step({brake:true});
  for(let i=0;i<12;i++)car.step({throttle:1});
  for(const i of [0,2]){
    const mud=car.current.wheels[i], rock=car.current.wheels[i+1];
    assert.ok(mud.material==='mud' && rock.material==='rock');
    assert.ok(mud.driveForce<rock.driveForce && mud.slip>rock.slip && mud.rpm>rock.rpm);
  }
  report.splitSurface=sample(car);
  world.free();
}

// Mud lets the tread sink, costs more pull and slips a little, but the
// truck must still start from rest in it, both ways, and stop.
{
  const drive=(tag,direction)=>{
    const {world,car,floor,terrain}=rig();
    terrain.solid.set(floor.handle,tag);
    for(let i=0;i<120;i++)car.step({brake:true});
    const mean=key=>car.current.wheels.reduce((sum,w)=>sum+w[key],0)/4;
    const low=car.current.wheels[0].y+car.current.p.y;
    for(let i=0;i<270;i++)car.step({throttle:direction});
    const result={low,speed:Math.abs(car.speed),pull:Math.abs(mean('driveForce')),slip:mean('slip')};
    for(let i=0;i<180;i++)car.step({});
    result.rest=Math.abs(car.speed);
    world.free();
    return result;
  };
  for(const direction of [1,-1]){
    const soil=drive('ground',direction), mud=drive('Mud',direction);
    const sink=soil.low-mud.low;
    assert.ok(sink>.003 && sink<.007,'Tread should sink a few millimetres');
    assert.ok(mud.speed<soil.speed*.96 && mud.speed>soil.speed*.8);
    assert.ok(mud.pull>soil.pull+1 && mud.slip>.06 && mud.slip<.3 && soil.slip<.03);
    assert.ok(mud.rest<.02);
    report[direction>0?'mud':'mudReverse']={sinkMm:+(sink*1000).toFixed(1),speed:+mud.speed.toFixed(2),
      soilSpeed:+soil.speed.toFixed(2),pullN:+mud.pull.toFixed(2),slip:+mud.slip.toFixed(2)};
  }
}

// Start 23 cm from a ledge, with the front tire leading edge only 26 mm away.
for(const step of [.032,.042,.080]){
  const {world,car}=rig({step,distance:.23,name:'Forest_Proxy_Stump_01'});
  let push=0,peakSlip=0,atEdge;
  for(let i=0;i<210;i++){
    car.step({throttle:1});
    peakSlip=Math.max(peakSlip,...car.current.wheels.map(w=>w.slip));
    const rear=car.current.wheels[2].driveForce+car.current.wheels[3].driveForce;
    if(car.current.p.z<0.15 && car.current.p.z>0.02 && rear>push){
      push=rear;
      atEdge=sample(car);
    }
  }
  assert.ok(push>5 && !car.parked);
  if(step<.06) assert.ok(car.current.p.z>.8,'Low ledge stalled the truck');
  else assert.ok(car.current.p.z<.1 && peakSlip>.3 && car.current.wheels.slice(2).every(w=>w.driveForce>1),'High ledge should resist drive');
  report['step'+Math.round(step*1000)]={travelM:+car.current.p.z.toFixed(3),peakRearN:+push.toFixed(2),atEdge};
  world.free();
}

{
  const {world,car}=rig({step:.5});
  for(let i=0;i<220;i++)car.step({throttle:1});
  const z=car.current.p.z;
  assert.ok(car.blockedBy==='Forest_Fence' && !car.parked && z>.444 && z<.476);
  assert.ok(car.current.wheels.slice(2).every(w=>w.driveForce>1));
  report.fence=sample(car);
  for(let i=0;i<160;i++)car.step({throttle:-1});
  assert.ok(z-car.current.p.z>.55,'Reverse should release the truck');
  world.free();
}
await writeFile(new URL('../review/wheel-results.json',import.meta.url), JSON.stringify(report,null,2)+'\n');
console.log('4WD tests passed',report.oneWheelUp,report.mud,report.mudReverse,report.step42,report.fence);

