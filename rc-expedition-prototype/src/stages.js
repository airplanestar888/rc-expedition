import * as THREE from 'three';
import { makeFlags } from './forest-loop.js';

// The three maps are played in this order, from the easiest to the hardest.
export const STAGES = [
  { id: 'track', name: 'Track', href: './', note: 'Forest road with a bridge and mud.' },
  { id: 'flags', name: 'Flags', href: './?flags', note: 'One lap over the bridge and through the stream.' },
  { id: 'forest', name: 'Forest', href: './?technical', note: 'The whole forest: rocks, a ridge, a steep valley and a stream. Take it slowly.' },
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
    loop: true,
    from: { start: 1, bridge: 1, bend: 2, eastFord: 3 },
  },
  // A tour of the whole forest: around the hiking trail, over the bridge, up the
  // rocks to the north ridge, east and down the valley, through the stream, over
  // the south-east hill and home along the south bank.
  forest: {
    start: { x: -2.54, z: 2.64, yaw: 0.2 },
    gates: [
      gate('Start', -2.54, 2.64, 0.2, 0.98, 0.6), gate('1', -1.60, 3.50, 1, -0.1, 0.6),
      gate('2', -1.96, 0.9, 0, -1, 0.6), gate('3', -1.43, -1.34, 0.5, -0.86, 0.82),
      gate('4', -1.33, -2.72, 0, -1, 0.6), gate('5', -0.50, -5.54, 0.87, -0.5, 0.6),
      gate('6', 1.95, -3.80, 0, 1, 0.6), gate('7', 1.90, 0.45, 0, 1, 0.6),
      gate('8', 2.12, 2.70, 0, 1, 0.6), gate('9', 0.95, 4.30, -0.9, -0.4, 0.6),
      gate('Finish', -1.95, 2.55, -1, 0.1, 0.6),
    ],
    route: [
      [-2.45, 3.00], [-2.15, 3.38], [-1.60, 3.50], [-1.15, 3.20], [-0.98, 2.70], [-1.10, 2.15], [-1.28, 1.70],
      [-1.48, 1.35], [-1.84, 1.02], [-1.96, 0.60], [-1.96, -0.95], [-1.62, -1.20], [-1.35, -1.50], [-1.22, -1.90],
      [-1.32, -2.42], [-1.30, -2.85], [-1.25, -3.40], [-1.38, -3.95], [-1.45, -4.45], [-1.25, -4.95], [-0.88, -5.32],
      [-0.35, -5.62], [0.35, -5.76], [1.00, -5.76], [1.50, -5.62], [1.88, -5.28], [1.98, -4.75], [1.97, -4.30], [1.95, -3.80], [1.94, -3.00], [1.90, -2.00],
      [1.90, -0.60], [1.90, 0.45], [1.95, 1.30], [2.05, 2.20], [2.15, 2.95], [2.20, 3.50], [2.14, 3.95],
      [1.88, 4.32], [1.42, 4.45], [0.95, 4.30], [0.55, 3.92], [0.28, 3.40], [0.00, 2.98], [-0.42, 2.74], [-0.95, 2.62], [-1.45, 2.58], [-1.95, 2.55], [-2.60, 2.62],
    ],
    // Single flags on the outside of the turns, by the gate they lead to.
    pins: {
      1: [[-2.72, 3.52]], 2: [[-0.50, 2.95], [-1.86, 2.02]], 3: [[-1.95, -1.62]], 4: [[-1.92, -2.10], [-0.72, -2.02]],
      5: [[-0.85, -3.75], [-1.95, -4.35], [-1.40, -5.62]], 6: [[0.70, -5.30], [1.70, -6.10], [2.50, -5.05], [1.42, -4.70]],
      7: [[1.40, -2.30], [2.45, -0.40]], 8: [[1.45, 1.55], [2.55, 2.30]], 9: [[2.70, 3.55], [2.45, 4.60], [1.45, 4.92]],
      10: [[0.08, 3.72], [0.62, 3.30], [-0.10, 2.45], [-1.15, 2.05]],
    },
    from: { start: 1, rootLine: 1, roots: 1, bridge: 2, ford: 1, climb: 3, eastFord: 6, downhill: 1 },
    // Where R puts the truck back after each gate, so one slip does not cost the run.
    respawn: {
      2: { x: -1.60, z: 3.50, yaw: 1.75 }, 3: { x: -1.96, z: 1.13, yaw: Math.PI }, 4: { x: -1.10, z: -1.21, yaw: -2.89 },
      5: { x: -1.25, z: -3.20, yaw: 3.1 }, 6: { x: -0.55, z: -5.52, yaw: 1.9 }, 7: { x: 1.94, z: -3.50, yaw: 0 },
      8: { x: 1.90, z: 0.55, yaw: 0 }, 9: { x: 2.13, z: 2.80, yaw: 0 }, 10: { x: 0.95, z: 4.30, yaw: -2.1 },
    },
  },
};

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
// The Forest route crosses itself, so only the next two gates are flagged there.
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
    const paper = [...(last ? [] : sides), ...(pins[i] ?? [])];
    if (paper.length) leg.add(makeFlags(terrain, paper));
    group.add(leg);
    return leg;
  });
  return { group, update(next) {
    if (!loop) legs.forEach((leg, i) => { if (leg) leg.visible = i === next || i === next + 1 || (next >= gates.length && i === gates.length - 1); });
  } };
}
