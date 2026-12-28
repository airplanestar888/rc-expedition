import { MathUtils, Vector3 } from 'three';
import { STEP } from './terrain.js';

const { clamp } = MathUtils;
// Equivalent rotational inertia divided by radius squared, in kg.
// Spin is integrated in tread speed (m/s), then converted to wheel angle.
const RIM_MASS = 0.065;
const GRIP = { soil: 1.2, wood: 1.26, rock: 1.34, gravel: 0.97, mud: 0.78, water: 0.69, air: 0 };
const axle = new Vector3(), tangent = new Vector3(), normal = new Vector3();
const point = new Vector3(), velocity = new Vector3();

export function resetWheelDrive(wheel) {
  Object.assign(wheel, { material: 'air', rimSpeed: 0, roadSpeed: 0, rpm: 0, motorTorque: 0,
    driveForce: 0, gripLimit: 0, slip: 0, spin: 0 });
}

export function gripLimit(wheel) {
  return wheel.contact ? wheel.normalLoad * GRIP[wheel.material] : 0;
}

// The motor accelerates even a hanging wheel. Only a supported tread can
// transmit force. The solver receives a request limited by local adhesion.
export function prepareWheel(wheel, demand, unloadedSpeed, radius, brake, relaxed) {
  const airborne = !wheel.contact || wheel.normalLoad < 0.01;
  const rim = wheel.rimSpeed;
  let motor = demand;
  if (airborne) {
    const drag = brake ? 54 : unloadedSpeed ? 14 : 3;
    motor = RIM_MASS * (unloadedSpeed - rim) * (1 - Math.exp(-drag * STEP)) / STEP;
  } else if (unloadedSpeed && demand * unloadedSpeed > 0) {
    // Back EMF reduces motor torque as the tire approaches free-running speed.
    const remaining = Math.max(0, Math.abs(unloadedSpeed) - rim * Math.sign(unloadedSpeed));
    motor = Math.sign(demand) * Math.min(Math.abs(demand), remaining * 10);
  }
  wheel.motorTorque = motor * radius;
  if (!relaxed) return demand; // Keep the technical route's Rapier traction settings.
  if (airborne) return 0;
  const reaction = (rim - wheel.roadSpeed) * RIM_MASS / STEP;
  // Mud only grips by shearing, so the tread has to outrun the ground to pull.
  const direct = unloadedSpeed ? motor * (1 - wheel.mire) : motor;
  return clamp(direct + reaction, -wheel.gripLimit, wheel.gripLimit);
}

export function integrateWheel(wheel, index, car, brake, driving) {
  const { controller, body, info } = car;
  const radius = info.wheelRadius;
  const force = wheel.contact ? (controller.wheelForwardImpulse(index) || 0) / STEP : 0;
  wheel.driveForce = Math.abs(force) < 1e-6 ? 0 : force;
  wheel.gripLimit = gripLimit(wheel);
  wheel.roadSpeed = 0;
  if (wheel.contact) {
    controller.wheelContactPoint(index, point);
    controller.wheelContactNormal(index, normal);
    axle.set(Math.cos(wheel.steering), 0, -Math.sin(wheel.steering)).applyQuaternion(car.current.q);
    tangent.crossVectors(axle, normal).normalize();
    body.velocityAtPoint(point, velocity);
    wheel.roadSpeed = velocity.dot(tangent);
  }
  // Torque left after the measured ground impulse changes angular speed.
  let rim = wheel.rimSpeed + (wheel.motorTorque / radius - wheel.driveForce) * STEP / RIM_MASS;
  if (wheel.contact && !car.relaxed) {
    const reserve = Math.max(0, wheel.gripLimit - Math.abs(force)) * STEP / RIM_MASS;
    rim += clamp(wheel.roadSpeed - rim, -reserve, reserve);
  }
  if (wheel.contact && !driving) {
    // Braking may lock a tire, but cannot drive it backwards.
    if (rim * wheel.rimSpeed < 0) rim = 0;
    if (brake) rim *= Math.exp(-18 * STEP);
  }
  wheel.rimSpeed = clamp(rim, -4.5, 4.5);
  wheel.rpm = wheel.rimSpeed * 30 / (Math.PI * radius);
  wheel.spin += wheel.rimSpeed * STEP / radius;
  const slip = Math.abs(wheel.rimSpeed - wheel.roadSpeed) /
    Math.max(0.24, Math.abs(wheel.roadSpeed), Math.abs(wheel.rimSpeed));
  wheel.slip = wheel.contact ? MathUtils.lerp(wheel.slip, Math.min(1, slip), 0.2) : 0;
}
