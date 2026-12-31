
import * as THREE from 'three';

const OFFSETS = [
  [0, 0], [0, 0.16],
  [-0.23, 0.09], [0.23, 0.09],
  [-0.39, 0.18], [0.39, 0.18],
  [0, 0.32], [-0.44, 0.32], [0.44, 0.32],
];

export class ChaseCamera {
  constructor(camera, terrain) {
    this.camera = camera;
    this.terrain = terrain;
    this.heading = new THREE.Vector3(0, 0, 1);
    this.goalHeading = new THREE.Vector3();
    this.pivot = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.goalLook = new THREE.Vector3();
    this.goal = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.sideProbe = new THREE.Vector3();
    this.origin = new THREE.Vector3();
    this.candidate = new THREE.Vector3();
    this.sweep = new THREE.Vector3();
    this.bias = 0;
    this.wide = false;
    this.pace = 0;
    this.offset = 0;
    this.departed = false;
    this.clearance = 1;
  }

  // The centre and four edge rays reserve space around the near plane.
  visibleDistance(from, to) {
    this.direction.subVectors(to, from);
    const length = this.direction.length();
    if (length < 1e-6) return 0;
    this.direction.multiplyScalar(1 / length);
    this.sideProbe.set(this.direction.z, 0, -this.direction.x).normalize();
    let limit = length;
    for (const [side, up] of [[0, 0], [-0.060, 0], [0.060, 0], [0, -0.047], [0, 0.053]]) {
      this.origin.copy(from).addScaledVector(this.sideProbe, side);
      this.origin.y += up;
      const hit = this.terrain.cast(this.origin, this.direction, length + 0.012);
      if (hit) limit = Math.min(limit, Math.max(0.14, hit.timeOfImpact - 0.055));
    }
    return limit;
  }

  update(root, dt, force = false, driving = {}) {
    this.goalHeading.set(0, 0, 1).applyQuaternion(root.quaternion);
    this.goalHeading.y = 0;
    if (this.goalHeading.lengthSq() > 0.08) this.goalHeading.normalize();
    else this.goalHeading.copy(this.heading);
    const relaxed = driving.relaxed;
    const ease = force ? 1 : 1 - Math.exp(-4.8 * dt);
    this.pace = THREE.MathUtils.lerp(this.pace, Math.min(1, Math.abs(driving.speed || 0) / 1.55), ease);
    if (force) this.departed = false;
    if (this.pace > 0.07) this.departed = true;
    this.offset = THREE.MathUtils.lerp(this.offset, relaxed && !this.wide && !this.departed ? 0.26 : 0, ease);
    if (this.offset) this.goalHeading.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.offset);
    this.heading.lerp(this.goalHeading, force ? 1 : 1 - Math.exp(-(relaxed ? 10 : 7.2) * dt)).normalize();
    this.right.set(this.heading.z, 0, -this.heading.x);
    this.pivot.copy(root.position);
    this.pivot.y += 0.185;
    const technical = !relaxed && (driving.wet || driving.rough || driving.crawl);
    // Frame both towers as the mud opens onto the fork. Keep steering aligned.
    const fork = relaxed || this.wide ? 0 : THREE.MathUtils.smoothstep(this.heading.x, .45, .85) *
      (1 - THREE.MathUtils.smoothstep(Math.hypot(root.position.x + 1, root.position.z), .5, 3));
    const distance = this.wide ? 1.53 : relaxed ? 0.91 + this.pace * 0.24 : (technical ? 1.15 : 1.12) + .39 * fork;
    const height = this.wide ? 1.34 : relaxed ? 0.375 + this.pace * 0.25 : technical ? 0.70 : 0.58;
    let score = -Infinity;
    let nextBias = this.bias;
    for (const [shoulder, lift] of OFFSETS) {
      this.candidate.copy(root.position).addScaledVector(this.heading, -distance).addScaledVector(this.right, shoulder);
      this.candidate.y += height + lift;
      const floor = this.terrain.cast({ x: this.candidate.x, y: root.position.y + 1.16, z: this.candidate.z },
        { x: 0, y: -1, z: 0 }, 2.5);
      if (floor && floor.timeOfImpact > 0.018 && floor.normal.y > 0.42) {
        this.candidate.y = Math.max(this.candidate.y, root.position.y + 1.30 - floor.timeOfImpact);
      }
      const length = this.candidate.distanceTo(this.pivot);
      const limit = this.visibleDistance(this.pivot, this.candidate);
      const candidateScore = Math.min(limit, distance) - Math.abs(shoulder) * 0.42 - lift * 0.53 -
        Math.abs(shoulder - this.bias) * 0.085;
      if (candidateScore > score) {
        score = candidateScore;
        this.goal.copy(this.candidate);
        if (limit < length) this.goal.copy(this.pivot).addScaledVector(this.direction, limit);
        this.clearance = limit;
        nextBias = shoulder;
      }
      if (!shoulder && !lift && length - limit < 0.018) break;
    }
    this.bias = nextBias;
    this.goalLook.copy(root.position).addScaledVector(this.heading, this.wide ? 0.39 : relaxed ? 0.32 + this.pace * 0.30 : technical ? 0.61 : 0.80);
    this.goalLook.y += relaxed ? 0.131 : technical ? 0.072 : 0.128;
    this.goalLook.y += .19 * fork;
    const snapLook = force || this.look.distanceToSquared(this.goalLook) > 2.0;
    this.look.lerp(this.goalLook, snapLook ? 1 : 1 - Math.exp(-11 * dt));
    const snap = force || this.camera.position.distanceToSquared(this.goal) > 1.6;
    this.sweep.copy(this.camera.position).lerp(this.goal, snap ? 1 : 1 - Math.exp(-(relaxed ? 14 : 8.8) * dt));
    const limit = this.visibleDistance(this.pivot, this.sweep);
    if (limit + 0.01 < this.sweep.distanceTo(this.pivot)) {
      // Move to a clear shoulder promptly if interpolation sweeps into a trunk.
      this.sweep.copy(this.goal);
    }
    this.camera.position.copy(this.sweep);
    this.camera.lookAt(this.look);
  }
}

