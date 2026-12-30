import * as THREE from 'three';
import { makeFlags } from './forest-loop.js';
import { timberMaterial } from './trail-layout.js';

// The three maps are played in this order.
export const STAGES = [
  { id: 'track', name: 'Controls', href: './', note: 'Practice driving, steering, braking, and reversing.' },
  { id: 'flags', name: 'Terrain', href: './?flags', note: 'Try the wooden bridge, dirt bends, and shallow water.' },
  { id: 'forest', name: 'Challenge', href: './?technical', note: 'Follow the brush trail up to a rocky overlook, then descend to the clearing.' },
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
  forest: {
    start: { x: -5.18, z: 2.66, yaw: Math.PI / 2 },
    gates: [
      gate('Start', -5.18, 2.66, 1, 0, 0.65),
      gate('Bramble trail', -3.05, 2.66, 1, 0, 0.61),
      gate('Bridge', -1.96, -0.78, 0, -1, 0.49),
      gate('Rock face', -1.28, -1.60, 0.32, -0.95, 0.59),
      gate('Overlook', -1.27, -3.29, 0.08, -0.99, 0.66),
      gate('Ridge turn', -0.50, -5.54, 0.87, -0.50, 0.62),
      gate('Valley', 1.95, -3.80, 0, 1, 0.64),
      gate('Ford exit', 1.90, 0.45, 0, 1, 0.66),
      gate('Back in the brush', -3.85, 2.66, -1, 0, 0.61),
      gate('Finish', -4.56, 4.74, 0.20, 0.98, 0.71),
    ],
    route: [
      [-4.65, 2.66], [-4.05, 2.66], [-3.45, 2.66], [-3.05, 2.66], [-2.70, 2.58],
      [-2.39, 2.39], [-2.14, 2.13], [-2.00, 1.84], [-1.96, 1.55], [-1.96, 1.30],
      [-1.96, 0.85], [-1.96, 0.20], [-1.96, -0.50], [-1.96, -0.95],
      [-1.63, -1.19], [-1.35, -1.48], [-1.21, -1.80], [-1.32, -2.16],
      [-1.33, -2.53], [-1.30, -2.91], [-1.27, -3.29], [-1.34, -3.70],
      [-1.38, -3.95], [-1.45, -4.45], [-1.25, -4.95], [-0.88, -5.32],
      [-0.35, -5.62], [0.35, -5.76], [1.00, -5.76], [1.50, -5.62],
      [1.88, -5.28], [1.98, -4.75], [1.97, -4.30], [1.95, -3.80],
      [1.94, -3.00], [1.90, -2.00], [1.90, -0.60], [1.90, 0.45],
      [1.95, 1.30], [1.98, 1.82], [1.87, 2.16], [1.63, 2.44], [1.24, 2.62],
      [0.82, 2.66], [0.25, 2.66], [-0.35, 2.66], [-0.95, 2.66], [-1.55, 2.66], [-2.15, 2.66],
      [-2.75, 2.66], [-3.35, 2.66], [-3.85, 2.66], [-4.31, 2.71], [-4.63, 2.90],
      [-4.81, 3.20], [-4.82, 3.59], [-4.69, 4.12], [-4.56, 4.74], [-4.49, 5.08],
    ],
    guides: [
      '', 'Drive through the brush.', 'Round the bend and cross the bridge.',
      'Follow the flags to the rocks.', 'Climb the rock face to the overlook.',
      'Follow the edge of the ridge.', 'Round the bend and line up for the descent.',
      'Follow the gully down to the brush.', 'Head back through the brush.',
      'Follow the trail out into the grassy clearing.',
    ],
    pins: {
      2: [[-2.31, 1.66], [-1.61, 1.66]],
      3: [[-2.12, -1.26]],
      4: [[-1.82, -2.13], [-0.85, -2.66]],
      5: [[-1.95, -4.35], [-1.40, -5.62]],
      6: [[0.70, -5.30], [1.70, -6.10], [2.50, -5.05]],
      7: [[1.40, -2.30], [2.45, -0.40]],
      8: [[1.67, 1.66], [0.70, 2.27], [-0.54, 3.13]],
      9: [[-4.22, 3.15], [-5.24, 3.40]],
    },
    turnSigns: {
      2: { x: -2.03, z: 2.72, facing: -1.64, direction: -1 },
      6: { x: 1.26, z: -4.63, facing: -1.65, direction: 1 },
      8: { x: 2.21, z: 1.76, facing: Math.PI, direction: 1 },
    },
    from: { start: 1 },
    respawn: {
      2: { x: -2.70, z: 2.58, yaw: 2.09 },
      3: { x: -1.96, z: -0.86, yaw: Math.PI },
      4: { x: -1.25, z: -1.64, yaw: -2.99 },
      5: { x: -1.25, z: -3.20, yaw: 3.1 },
      6: { x: -0.55, z: -5.52, yaw: 1.9 },
      7: { x: 1.94, z: -3.50, yaw: 0 },
      8: { x: 1.90, z: 0.55, yaw: 0 },
      9: { x: -4.63, z: 2.90, yaw: -0.58 },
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

function makeTurnSigns(terrain, signs, wood) {
  wood.traverse(mesh => {
    if (!mesh.isMesh) return;
    const timber = timberMaterial();
    timber.color.copy(mesh.material.color);
    mesh.material = timber;
    mesh.castShadow = mesh.receiveShadow = true;
  });
  const paint = new THREE.MeshStandardMaterial({
    color: '#ffde9e', emissive: '#ffde9e', emissiveIntensity: 0.30, roughness: 0.92,
  });
  const arrow = new THREE.Shape();
  arrow.moveTo(-0.147, -0.026);
  arrow.lineTo(0.024, -0.026);
  arrow.lineTo(0.024, -0.078);
  arrow.lineTo(0.151, 0);
  arrow.lineTo(0.024, 0.078);
  arrow.lineTo(0.024, 0.026);
  arrow.lineTo(-0.147, 0.026);
  arrow.closePath();
  const arrowhead = new THREE.ShapeGeometry(arrow);

  return Object.entries(signs).map(([checkpoint, sign]) => {
    const marker = new THREE.Group();
    marker.name = 'Wooden turn arrow ' + checkpoint;
    marker.position.set(sign.x, terrain.height(sign.x, sign.z, 3) ?? 0, sign.z);
    marker.rotation.y = sign.facing;
    marker.scale.setScalar(0.78);
    marker.add(wood.clone());
    const mark = new THREE.Mesh(arrowhead, paint);
    mark.position.set(0, 0.662, 0.020);
    mark.scale.x = sign.direction;
    marker.add(mark);
    return marker;
  });
}

// Paper flags beside each gate, checkered at the finish, without collision.
export function makeCourseFlags(terrain, { gates, pins = {}, turnSigns, loop = false }, markerWood) {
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
    const paper = [...(last ? [] : sides), ...(pins[i] ?? [])];
    if (paper.length) leg.add(makeFlags(terrain, paper));
    group.add(leg);
    return leg;
  });
  // Keep the trail signs in the scene during the splash render and throughout the drive.
  if (turnSigns) group.add(...makeTurnSigns(terrain, turnSigns, markerWood));
  return { group, update(next) {
    if (!loop) legs.forEach((leg, i) => { if (leg) leg.visible = i === next || i === next + 1 || (next >= gates.length && i === gates.length - 1); });
  } };
}
