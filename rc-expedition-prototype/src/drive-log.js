import { Vector3, MathUtils } from 'three';
import { loopDistance } from './forest-loop.js';
import { STEP } from './terrain.js';
import { WHEELS } from './rover.js';

const round = v => Math.round(v * 10000) / 10000;
const degrees = rad => round(MathUtils.radToDeg(rad));
const heading = v => degrees(Math.atan2(v.x, -v.z));
const forward = new Vector3(), delta = new Vector3(), left = new Vector3();

export function areaAt(x, z) {
  if (Math.abs(loopDistance(x,z)) > 0.86) return 'Off trail';
  if (z < -2.93) return 'North bend';
  if (z > 2.09) return 'South bend';
  if (x < 0) return Math.abs(z) <= 1.03 ? 'Footbridge' : z > 0 ? 'Bridge approach' : 'Bridge exit';
  return z < -1.86 ? 'Stream entry' : z < -0.35 ? 'Stream' : 'Stream exit';
}

export class DriveLog {
  constructor(relaxed, send = null, road = null) {
    this.areaAt = road?.area ?? areaAt;
    this.offsetAt = road?.distance ?? loopDistance;
    this.relaxed = relaxed;
    this.send = send;
    this.rows = [];
    this.pending = [];
    this.tick = this.run = 0;
    this.frameMs = 0;
    this.cameraYaw = null;
    this.lastActive = -Infinity;
  }

  flush() {
    if (this.pending.length && this.send) this.send(this.pending.splice(0));
  }

  begin(site, rover, reason) {
    this.site = site;
    this.run++;
    this.tick = 0;
    this.lastKeys = '';
    this.lastActive = 0;
    this.cameraYaw = null;
    this.record(rover, {}, '', reason);
  }

  step(rover, command, keys) {
    this.tick++;
    // Wheel speed along the chassis misses sideways drift on a cross-slope.
    const moved = rover.current.p.distanceToSquared(rover.previous.p) > (0.01 * STEP) ** 2;
    if (keys || command.throttle || command.turn || command.brake || moved) this.lastActive = this.tick;
    const interval = this.tick - this.lastActive < 2 / STEP ? 9 : Math.round(1 / STEP);
    if (keys !== this.lastKeys || rover.parked !== this.rows.at(-1)?.parked || this.tick % interval === 0) {
      this.record(rover, command, keys, 'sample');
    }
    this.lastKeys = keys;
  }

  record(car, cmd, keys, event) {
    const {p,q,wheels} = car.current;
    const {x,y,z} = p;
    forward.set(0,0,1).applyQuaternion(q);
    left.set(1,0,0).applyQuaternion(q);
    delta.subVectors(p, car.previous.p).multiplyScalar(1/STEP);
    const obstacles = new Set();
    for (const collider of [...car.guards,...car.hull,...car.differentials]) {
      car.world.contactPairsWith(collider, other => {
        const name = car.terrain.solid.get(other.handle);
        if (!name) return;
        car.world.contactPair(collider,other,m => {
          for (let j=0;j<m.numContacts();j++) {
            if (m.contactDist(j) <= 0.004) obstacles.add(name);
          }
        });
      });
    }
    const row = {
      run:this.run, site:this.site, t:round(this.tick*STEP), wallMs:Math.round(performance.now()), frameMs:this.frameMs,
      event, keys, gas:round(cmd.throttle||0), turn:round(cmd.turn||0), brake:!!cmd.brake, slow:!!cmd.crawl,
      x:round(x), y:round(y), z:round(z), area:this.relaxed?this.areaAt(x,z):this.site,
      offset:this.relaxed?round(this.offsetAt(x,z)):null, heading:heading(forward), camera:this.cameraYaw,
      pitch:degrees(Math.asin(MathUtils.clamp(forward.y,-1,1))),
      roll:degrees(Math.asin(MathUtils.clamp(left.y,-1,1))), upright:round(1-2*(q.x*q.x+q.z*q.z)),
      steer:degrees(car.steer), speed:round(delta.dot(forward)), lateral:round(-delta.dot(left)),
      vx:round(delta.x), vz:round(delta.z), wet:car.wet,
      tires:wheels.map(w=>w.contact?w.surface:'air'), contacts:wheels.filter(w=>w.contact).length,
      wheels:wheels.map((w,i)=>({
        id:WHEELS[i], material:w.material, rpm:round(w.rpm), loadN:round(w.normalLoad),
        torqueNm:round(w.motorTorque), forceN:round(w.driveForce), slip:round(w.slip),
      })),
      parked:car.parked, hit:[...obstacles], limitedBy:car.blockedBy || '',
    };
    this.rows.push(row);
    if (this.rows.length>3000) this.rows.splice(0,500);
    if (this.send) {
      this.pending.push(row);
      if (this.pending.length >= 10 || event !== 'sample') this.flush();
    }
    return row;
  }

  view(direction, ms) {
    this.frameMs = Math.round(ms);
    this.cameraYaw = heading(direction);
  }
}
