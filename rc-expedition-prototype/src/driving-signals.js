
import * as THREE from 'three';
import { WHEEL_FORCE } from './rover.js';

const { clamp } = THREE.MathUtils;
const saturate = value => clamp(value, 0, 1);
const axisY = new THREE.Vector3(0, 1, 0);
const right = new THREE.Vector3(1, 0, 0);
const forward = new THREE.Vector3(0, 0, 1);

// Derive effects from the same contact solver the player uses. This class only reads it.
export class DrivingSignals {
  constructor() {
    this.axle = new THREE.Vector3();
    this.heading = new THREE.Vector3();
    this.normal = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.worldRotation = new THREE.Quaternion();
    this.contactPoint = new THREE.Vector3();
    this.sampleNormal = new THREE.Vector3();
    this.patchVelocity = new THREE.Vector3();
    this.previous = [];
  }

  reset(rover) {
    this.previous = rover.current.wheels.map(wheel => ({
      spin: wheel.spin, stroke: wheel.length, surface: 'air', contact: false, steering: wheel.steering,
    }));
  }

  update(rover, input, dt) {
    const { current, controller } = rover;
    if (this.previous.length !== 4) this.reset(rover);
    const previous = this.previous;
    const orientation = this.worldRotation.copy(current.q);
    const speed = Math.abs(rover.speed || 0);
    let totalSpin = 0;
    let totalLoad = 0;
    let totalSlip = 0;
    let steerMotion = 0;
    let suspension = 0;
    let immersion = 0;
    let submerged = 0;

    const wheels = current.wheels.map((wheel, index) => {
      const prev = previous[index];
      const point = wheel.contact ? controller.wheelContactPoint(index, this.contactPoint) : null;
      const surface = wheel.material === 'rock' ? 'gravel' : wheel.material;
      const angular = (wheel.spin - prev.spin) / Math.max(dt, 0.002);
      const rollingSpeed = angular * rover.info.wheelRadius;
      const normal = point ? controller.wheelContactNormal(index, this.sampleNormal) : null;
      const velocity = point ? rover.body.velocityAtPoint(point, this.patchVelocity) : null;
      this.normal.set(normal?.x ?? 0, normal?.y ?? 1, normal?.z ?? 0).normalize();
      this.axle.copy(right).applyAxisAngle(axisY, wheel.steering).applyQuaternion(orientation);
      this.axle.addScaledVector(this.normal, -this.axle.dot(this.normal)).normalize();
      this.heading.copy(this.axle).cross(this.normal).normalize();
      this.velocity.copy(velocity || { x: 0, y: 0, z: 0 });
      const sideways = this.velocity.dot(this.axle);
      const driveVelocity = this.velocity.dot(this.heading);
      const applied = Math.abs(wheel.motorTorque) / rover.info.wheelRadius;
      const delivered = Math.abs(wheel.driveForce);
      const saturation = applied > 0.3 ? saturate((applied - delivered) / applied) : 0;
      const spinDelta = Math.abs(rollingSpeed - driveVelocity);
      const slip = wheel.contact ? Math.max(wheel.slip, saturate((Math.abs(sideways) * 2.2 + spinDelta * 0.78) / 1.12 + saturation * 0.55)) : 0;
      const load = saturate(applied / WHEEL_FORCE) * (wheel.contact ? 1 : 0.22);
      const supported = Math.max(Math.abs(rollingSpeed), Math.abs(driveVelocity) * 0.75);
      const splash = surface === 'water' && prev.surface !== 'water' && supported > 0.10;
      const strokeSpeed = Math.max(0, (prev.stroke - wheel.length) / dt);
      const force = controller.wheelSuspensionForce(index) || 0;
      const impact = wheel.contact ?
        saturate((strokeSpeed - 0.22) / 0.95 + (!prev.contact && force > 4 ? force / 80 : 0)) : 0;
      totalSpin += Math.abs(rollingSpeed);
      totalLoad += load;
      totalSlip += slip;
      suspension = Math.max(suspension, impact);
      steerMotion = Math.max(steerMotion, Math.abs(wheel.steering - prev.steering) / dt);
      immersion += Number(surface === 'water');
      const depth = surface === 'water' ? saturate(wheel.depth / 0.060) : 0;
      submerged += depth / 4;
      Object.assign(prev, { spin: wheel.spin, stroke: wheel.length, surface, contact: wheel.contact, steering: wheel.steering });
      return { surface, contact: wheel.contact, spin: rollingSpeed, speed: supported, slip, load, splash, depth,
        impact, patchSpeed: driveVelocity, normalLoad: wheel.normalLoad,
        point: point ? { x: point.x, y: point.y, z: point.z } : null,
        heading: { x: this.heading.x, z: this.heading.z }, sideways };
    });

    return { wheels, speed, wheelSpeed: totalSpin / 4, throttle: Math.abs(input.throttle || 0),
      load: totalLoad / 4, slip: totalSlip / 4, servo: steerMotion, suspension, immersion, submerged };
  }
}


