import ridge from './ridge.json' with { type: 'json' };
import * as THREE from 'three';
import { makeFlags } from './forest-loop.js';

// The three maps are played in this order.
export const STAGES = [
  { id: 'track', name: 'Controls', href: './', note: 'Practice driving, steering, braking, and reversing.' },
  { id: 'flags', name: 'Terrain', href: './?flags', note: 'Try the wooden bridge, dirt bends, and shallow water.' },
  { id: 'forest', name: 'Challenge', href: './?technical', note: 'Red Ridge · Take the high bridge or ford the river.' },
];

export function stageFrom(parameters) {
  return parameters.has('technical') ? 'forest' : parameters.has('flags') ? 'flags' : 'track';
}

const gate = (name, x, z, dx, dz, width) => {
  const length = Math.hypot(dx, dz);
  return { name, x, z, dx: dx / length, dz: dz / length, width };
};

// Gates in driving order. The first entry is the start and is never counted.
// `from` gives the next gate when the player begins at another location.
export const COURSES = {
  flags: {
    gates: [
      gate('Start', -1.96, 2.72, 0, -1, 0.95), gate('1', -1.96, 0, 0, -1, 0.95), gate('2', -0.03, -4.48, 1, 0, 0.95),
      gate('3', 1.90, -1.05, 0, 1, 0.95), gate('Finish', -1.96, 2.15, 0, -1, 0.95),
    ],
    guides: ['','Cross the wooden bridge.','Follow the flags on the dirt bend.','Drive through the shallow ford.','Follow the flags back to the finish.'],
    loop: true,
    from: { start: 1, bridge: 1, bend: 2, eastFord: 3 },
  },
  // Both crossings rejoin before the ridge checkpoint.
  forest: {
    start: { x: -10, z: -8, yaw: Math.PI / 2 },
    gates: [
      gate('Start', -10,-8,1,0,1.15),
      gate('Rock bowl',9,-6.7,0,1,1.18),
      gate('Cedar bend',-10,-1.9,0,1,1.18),
      gate('River exit',2,8.7,-1,0,1.18),
      gate('Finish',-10,9,0,1,1.15),
    ],
    route: [...ridge.approach.slice(1), ...ridge.ford, ...ridge.exit],
    shortcut: [ridge.approach.at(-1), ...ridge.bridge, ridge.exit[0]],
    guides: ['', 'Pass the rock garden and sweep right through the yellow flags.',
      'Follow the winding descent to the yellow flags under the trees.',
      'Turn right onto the red bridge or keep left for the shallow ford. Both lead to the ridge.',
      'Climb the ridge. Brake before the bend and follow the flags to the finish.'],
    pins: {
      1: [[-7,-9.05],[-4,-9.75],[0,-10.05],[4,-10],[7.9,-9.36],[9.55,-8.2]],
      2: [[8.5,-4.15],[5,-3.49],[1,-3.94],[-2,-4.2],[-6,-3.5],[-9.97,-4.46],[-10.88,-3]],
      3: [[-10.54,-.25],[-8.8,1.15],[-5,1.46],[-1,1.06],[2,1.06],[6.5,-.97],[9.7,1.3],[9.8,6.9],[8,9.34],[4.5,9.76]],
      4: [[-.75,7.46],[-3.74,5.77],[-6,4.72],[-8.77,4.9],[-10.45,6.14],[-11.05,7.96]],
    },
    from: {start:1, rocks:1, mud:3, fork:3, ford:3, bridge:3, hill:4, downhill:4},
    respawn: {
      2:{x:6.6,z:-4.6,yaw:-Math.PI/2},
      3:{x:-7,z:.5,yaw:Math.PI/2},
      4:{x:1,z:8.7,yaw:-Math.PI/2},
    },
  },
};

const DRILLS = [
  { guide: 'Hold W or ↑ to drive forward.', target: 0.32,
    measure: (command, speed) => command.throttle > 0 && speed > 0.05 ? speed : 0 },
  { guide: 'While moving forward, steer with A/D or ←/→.', target: 0.22,
    measure: (command, speed) => command.throttle > 0 && Math.abs(command.turn) > 0.30 && speed > 0.08 ? speed : 0 },
  { guide: 'Hold Space or Brake until the truck stops.', target: 0.10,
    measure: (command, speed) => command.brake && Math.abs(speed) < 0.05 ? 1 : 0 },
  { guide: 'Hold S or ↓ to back up.', target: 0.24,
    measure: (command, speed) => command.throttle < 0 && speed < -0.05 ? -speed : 0 },
];

// The driving drills count actual movement, so a tap while blocked cannot advance them.
export class ControlPractice {
  constructor() { this.reset(); }

  reset() {
    this.next = 0;
    this.amount = 0;
  }

  get finished() { return this.next >= DRILLS.length; }

  step(command, speed, dt) {
    if (this.finished) return;
    const drill = DRILLS[this.next];
    this.amount += drill.measure(command, speed) * dt;
    if (this.amount >= drill.target) {
      this.next++;
      this.amount = 0;
    }
  }

  label() { return this.finished ? 'Controls complete' : 'Control practice ' + (this.next + 1) + '/' + DRILLS.length; }

  guide() { return DRILLS[this.next]?.guide ?? ''; }
}

// Gates count only in order and in the driving direction.
export class CourseProgress {
  constructor(gates) {
    this.gates = gates;
    this.reset(1, true);
  }

  reset(next, timed) {
    this.next = next;
    this.timed = timed;
    this.running = false;
    this.time = 0;
    this.last = null;
  }

  // Return to a passed gate without stopping the clock.
  resume() { this.last = null; }

  get finished() { return this.next >= this.gates.length; }

  step(position, dt, driving) {
    this.running ||= driving;
    if (!this.running || this.finished) return;
    this.time += dt;
    const target = this.gates[this.next];
    const x = position.x - target.x, z = position.z - target.z;
    const ahead = x * target.dx + z * target.dz, side = Math.abs(x * target.dz - z * target.dx);
    if (this.last !== null && this.last < 0 && ahead >= 0 && side < (target.width ?? 0.68)) {
      this.next++;
      this.last = null;
    } else this.last = side < 1.6 ? ahead : null;
  }

  label() {
    const seconds = this.time.toFixed(1) + ' s';
    if (this.finished) return 'Finish' + (this.timed ? ' · ' + seconds : '');
    const total = this.gates.length - 2;
    const passed = Math.max(0, this.next - 1);
    return (passed === total ? 'Next: finish' : 'Checkpoint ' + passed + '/' + total) + (this.timed ? ' · ' + seconds : '');
  }
}

function checkered() {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) {
    context.fillStyle = (x + y) % 2 ? '#1d1b18' : '#f1ead8';
    context.fillRect(x * 16, y * 16, 16, 16);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Horizontal distance to the driving line.
export function routeDistance({ start, route }) {
  const line = [[start.x, start.z], ...route];
  return (x, z) => {
    let nearest = Infinity;
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1], dx = line[i][0] - ax, dz = line[i][1] - az;
      const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      nearest = Math.min(nearest, Math.hypot(x - ax - t * dx, z - az - t * dz));
    }
    return nearest;
  };
}

function finishFlags(terrain, places, finish) {
  const group = new THREE.Group();
  const pole = new THREE.CylinderGeometry(0.008, 0.011, 0.56, 8);
  const wood = new THREE.MeshStandardMaterial({ color: 0xb98f5c, roughness: 0.8 });
  const cloth = new THREE.PlaneGeometry(0.24, 0.16, 8, 1);
  for (let i = 0; i < cloth.attributes.position.count; i++) {
    const x = cloth.attributes.position.getX(i) + 0.12;
    cloth.attributes.position.setXYZ(i, x, cloth.attributes.position.getY(i) - x * 0.06, 0.016 * Math.sin(x * 26));
  }
  cloth.computeVertexNormals();
  const paint = new THREE.MeshStandardMaterial({ map: checkered(), side: THREE.DoubleSide, roughness: 0.85 });
  for (const [x, z] of places) {
    const marker = new THREE.Group();
    marker.position.set(x, terrain.height(x, z, 3) ?? 0, z);
    marker.rotation.y = Math.atan2(-finish.dx, -finish.dz);
    const stick = new THREE.Mesh(pole, wood), flag = new THREE.Mesh(cloth, paint);
    stick.position.y = 0.25;
    flag.position.y = 0.44;
    for (const mesh of [stick, flag]) mesh.castShadow = mesh.receiveShadow = true;
    marker.add(stick, flag);
    group.add(marker);
  }
  return group;
}

// Paper flags beside each gate, checkered at the finish, without collision.
export function makeCourseFlags(terrain, { gates, pins = {}, loop = false }) {
  const group = new THREE.Group();
  group.name = 'Stage flags';
  const legs = gates.map((target, i) => {
    const last = i === gates.length - 1;
    if (!i || (loop && !last)) return null;
    const sides = [-1, 1].map(side => {
      const reach = (target.posts ?? target.width - 0.08) * side;
      return [target.x + target.dz * reach, target.z - target.dx * reach];
    });
    const leg = new THREE.Group();
    if (last) leg.add(finishFlags(terrain, sides, target));
    else leg.add(makeFlags(terrain, sides, 0xffcf23));
    if (pins[i]) leg.add(makeFlags(terrain, pins[i], 0xff5416));
    group.add(leg);
    return leg;
  });
  return { group, update(next) {
    if (loop) return;
    const active = Math.min(next, gates.length - 1);
    legs.forEach((leg, i) => { if (leg) leg.visible = i === active; });
  } };
}
