
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { STEP } from './terrain.js';
import { prepareWheel, integrateWheel, resetWheelDrive } from './wheel-drive.js';
import { tireSurface } from './tire-surface.js';

export const WHEELS = ['FL', 'FR', 'RL', 'RR'];
const MASS = 2.65;
export const WHEEL_FORCE = 10.2;
const DRIVE_FORCE = 34;
const REST = 0.046;
const LOADED = 0.026;
const TRAVEL = 0.039;
// Soft mud: how far the tread sinks, and the pull it takes to push it aside
// as a share of the wheel's load, on the Track and Flags. Damp soil on the banks is half as soft.
const MUD_SINK = 0.005;
const MUD_DRAG = 0.35;
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
const BODY_UP_TO_AXLE = new THREE.Quaternion().setFromAxisAngle(FORWARD, -Math.PI / 2);
const FOOTPRINT = [[0, 0], [-0.016, 0], [0.016, 0], [0, 0.025], [0, -0.025],
  [0, 0.040], [0, -0.040], [-0.015, 0.031], [0.015, 0.031], [-0.015, -0.031], [0.015, -0.031]];
// Sample the leading and trailing arcs before the solid tire guard hits
// a step. The smaller effective radius follows the circle at each offset.
const TRAIL_FOOTPRINT = [...FOOTPRINT, [0, 0.049], [0, -0.049], [0, 0.054], [0, -0.054]];
const ZERO = { x: 0, y: 0, z: 0 };
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;

function surfaceGrip(wheel) {
  if (/Bridge|Root|Branch|Windfall|Fallen/.test(wheel.surface)) return wheel.wet ? 1.23 : 1.53;
  if (/Rock|Slab|Outcrop|Cobbles/.test(wheel.surface)) return wheel.wet ? 1.44 : 1.73;
  if (/Gravel|Scree/.test(wheel.surface)) return wheel.wet ? 1.29 : 1.44;
  return wheel.wet ? 1.34 : 1.62;
}

function softness(wheel) {
  if (wheel.material !== 'mud') return 0;
  return /Mud/.test(wheel.surface) ? 1 : 0.5;
}

function state() {
  return { p: new THREE.Vector3(), q: new THREE.Quaternion(),
    wheels: WHEELS.map(() => ({ y: 0, steering: 0, spin: 0, length: REST, contact: false, wet: false, surface: '',
      depth: 0, mire: 0, normalLoad: 0, slip: 0 })) };
}

export class Rover {
  constructor(world, terrain, info, { relaxed = false } = {}) {
    this.relaxed = relaxed;
    this.supportNormal = new THREE.Vector3();
    this.assist = new THREE.Vector3();
    this.world = world;
    this.terrain = terrain;
    this.isBarrier = c => /^(Forest_Proxy_Trunk|Forest_Fence)/.test(terrain.solid.get(c.handle) || '');
    this.tireSupport = relaxed ? c => terrain.isSolid(c) && !this.isBarrier(c) : terrain.isSolid;
    this.bumper = new THREE.Vector3();
    this.travel = new THREE.Vector3();
    this.info = info;
    this.previous = state();
    this.current = state();
    this.steer = 0;
    this.holdBias = 0;
    this.wet = false;
    this.axes = WHEELS.map(label => new THREE.Vector3(...info.wheels[label]));
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setCcdEnabled(true).setCanSleep(false).setLinearDamping(0.20).setAngularDamping(1.48)
      .setAdditionalMassProperties(MASS, { x: 0, y: 0.087, z: 0.014 },
        { x: 0.049, y: 0.054, z: 0.016 }, IDENTITY));

    const hull = [
      [[0.053, 0.014, 0.090], [0, 0.081, -0.004]],
      [[0.065, 0.031, 0.202], [0, 0.132, 0.001]],
      [[0.057, 0.024, 0.054], [0, 0.185, 0.010]],
      [[0.073, 0.009, 0.014], [0, 0.107, 0.223]],
      [[0.073, 0.007, 0.013], [0, 0.103, -0.225]],
    ];
    this.hull = hull.map(([half, pos]) => world.createCollider(RAPIER.ColliderDesc.roundCuboid(...half, 0.002)
      .setTranslation(...pos).setDensity(0).setFriction(0.70).setRestitution(0), this.body));

    // Slightly inset rolling guards give ray wheels a solid leading and side
    // edge at roots and slabs. The rays are still the suspension and drive.
    this.guards = this.axes.map(axis => world.createCollider(
      RAPIER.ColliderDesc.roundCylinder(0.020, 0.046, 0.004)
        .setRotation(BODY_UP_TO_AXLE).setTranslation(axis.x, axis.y, axis.z)
        .setDensity(0).setFriction(0.10).setRestitution(0.0), this.body));
    this.differentials = [0, 1].map(() => world.createCollider(
      RAPIER.ColliderDesc.roundCuboid(0.011, 0.010, 0.012, 0.002)
        .setDensity(0).setFriction(0.65), this.body));
    this.waterProbe = world.createCollider(RAPIER.ColliderDesc.cuboid(0.106, 0.042, 0.175)
      .setTranslation(0, 0.035, 0).setDensity(0).setSensor(true), this.body);
    this.guardRotation = new THREE.Quaternion();
    this.forward = new THREE.Vector3();
    this.rayStart = new THREE.Vector3();
    this.down = new THREE.Vector3();
  }

  reset(site) {
    if (this.controller) this.world.removeVehicleController(this.controller);
    const { position, rotation } = this.terrain.spawnPose(site, this.info.wheels);
    this.body.setTranslation(position, true);
    this.body.setRotation(rotation, true);
    this.body.setLinvel(ZERO, true);
    this.body.setAngvel(ZERO, true);
    this.body.resetForces(true);
    this.body.resetTorques(true);
    this.steer = 0;
    this.holdBias = 0;
    this.wet = false;
    this.crawling = false;
    this.blockedBy = '';
    this.parked = false;
    this.groundedTime = 0;
    if (this.relaxed) {
      this.body.setEnabledRotations(true, true, true, true);
      this.body.setEnabledTranslations(true, true, true, true);
    }
    this.controller = this.world.createVehicleController(this.body);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;
    this.axes.forEach((axis, i) => {
      const dir = { x: 0, y: -1, z: 0 };
      const axle = { x: -1, y: 0, z: 0 };
      this.controller.addWheel({ x: axis.x, y: axis.y + LOADED, z: axis.z }, dir, axle, REST, this.info.wheelRadius);
      this.controller.setWheelMaxSuspensionTravel(i, TRAVEL);
      this.controller.setWheelSuspensionStiffness(i, 128);
      this.controller.setWheelSuspensionCompression(i, 6.3);
      this.controller.setWheelSuspensionRelaxation(i, 7.7);
      this.controller.setWheelMaxSuspensionForce(i, 53);
      this.controller.setWheelSideFrictionStiffness(i, 2.0);
      this.controller.setWheelFrictionSlip(i, 1.42);
      for (const snapshot of [this.previous, this.current]) {
        snapshot.p.copy(position);
        snapshot.q.copy(rotation);
        resetWheelDrive(snapshot.wheels[i]);
        Object.assign(snapshot.wheels[i], {
          y: axis.y, steering: 0, spin: 0, length: LOADED, contact: false, wet: false, surface: '',
          depth: 0, mire: 0, normalLoad: 0, slip: 0,
        });
      }
    });
    this.moveGuards();
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  moveGuards() {
    this.axes.forEach(({ x, z }, i) => {
      const wheel = this.current.wheels[i];
      this.guards[i].setTranslationWrtParent({ x, y: wheel.y, z });
      this.guardRotation.setFromAxisAngle(UP, wheel.steering).multiply(BODY_UP_TO_AXLE);
      this.guards[i].setRotationWrtParent(this.guardRotation);
    });
    for (let axle = 0; axle < 2; axle++) {
      const i = axle * 2;
      const y = (this.current.wheels[i].y + this.current.wheels[i + 1].y) * 0.5;
      this.differentials[axle].setTranslationWrtParent({ x: axle === 0 ? -0.013 : 0, y: y - 0.003, z: this.axes[i].z });
    }
  }

  probeTire(i, steering) {
    // Short rays cover the tread footprint. Feed the best supporting point
    // into Rapier with the tire's circular cross-section at that offset.
    const axis = this.axes[i];
    const rotation = this.body.rotation();
    const position = this.body.translation();
    const down = this.down.set(0, -1, 0).applyQuaternion(rotation);
    const radius = this.info.wheelRadius;
    const sink = this.current.wheels[i].mire * MUD_SINK;
    const sin = Math.sin(steering);
    const cos = Math.cos(steering);
    let best = REST + 0.001;
    let bestX = axis.x;
    let bestZ = axis.z;
    let bestRadius = radius - sink;
    for (const [x, z] of (this.relaxed ? TRAIL_FOOTPRINT : FOOTPRINT)) {
      const rx = axis.x + x * cos + z * sin;
      const rz = axis.z - x * sin + z * cos;
      const r = Math.sqrt(radius * radius - z * z) - (x !== 0 ? 0.0008 : 0) - sink;
      this.rayStart.set(rx, axis.y + LOADED, rz).applyQuaternion(rotation).add(position);
      const hit = this.terrain.cast(this.rayStart, down, r + REST, this.tireSupport);
      if (!hit) continue;
      // A vertical face above axle height is not drivable tread.
      if (this.relaxed && z !== 0 && hit.timeOfImpact < LOADED - 0.002) continue;
      const opposing = -(hit.normal.x * down.x + hit.normal.y * down.y + hit.normal.z * down.z);
      if (opposing < 0.27) continue;
      const support = hit.timeOfImpact - r;
      if (support < best - 0.00042) {
        best = support;
        bestRadius = r;
        bestX = rx;
        bestZ = rz;
      }
    }
    this.controller.setWheelChassisConnectionPointCs(i, { x: bestX, y: axis.y + LOADED, z: bestZ });
    this.controller.setWheelRadius(i, bestRadius);
  }

  // Counter the downhill part of gravity only. The suspension still carries
  // the normal load, and airborne or inverted cars get no assistance.
  slopeAssist(facing, supported) {
    if (supported < 2 || this.current.q.w ** 2 + this.current.q.y ** 2 < 0.72) return 0;
    const normal = this.supportNormal.set(0, 0, 0);
    for (let i = 0; i < 4; i++) {
      if (!this.current.wheels[i].contact) continue;
      const n = this.controller.wheelContactNormal(i);
      if (n && n.y > 0.4) normal.add(n);
    }
    normal.normalize();
    if (normal.y < 0.50) return 0;
    const uphill = this.assist.copy(UP).addScaledVector(normal, -normal.y);
    const amount = THREE.MathUtils.smoothstep(uphill.length(), 0.025, 0.16);
    uphill.multiplyScalar(amount * 9.81 * MASS * 0.92);
    const compensated = uphill.dot(facing);
    this.body.applyImpulse(uphill.multiplyScalar(STEP), true);
    return compensated;
  }

  // A little yaw damping keeps the rear axle from continuing to swing
  // after a keyboard correction. Never turn the car without wheel speed.
  steeringAssist(speed, velocity) {
    const up = this.supportNormal.copy(UP).applyQuaternion(this.current.q);
    if (up.y < 0.72) return;
    const omega = this.body.angvel();
    const yawRate = up.dot(omega);
    const targetRate = speed * Math.tan(this.steer) / 0.295;
    const delta = clamp(targetRate - yawRate, -3, 3) * (1 - Math.exp(-17 * STEP));
    this.body.applyTorqueImpulse(this.assist.copy(up).multiplyScalar(delta * 0.054), true);
    const side = this.assist.copy(RIGHT).applyQuaternion(this.current.q);
    const impulse = -side.dot(velocity) * MASS * (1 - Math.exp(-14 * STEP));
    this.body.applyImpulse(side.multiplyScalar(impulse), true);
  }

  // Ease off against solid trunks and fences. Check only the commanded
  // direction so the opposite pedal always remains available for recovery.
  bumperLimit(target, facing) {
    this.blockedBy = '';
    if (!this.relaxed || !target) return target;
    const sign = Math.sign(target);
    const direction = this.travel.copy(facing).multiplyScalar(sign);
    let distance = 0.49;
    for (const x of [0, -0.095, 0.095]) {
      const p = this.bumper.set(x,0.091,0).applyQuaternion(this.current.q).add(this.current.p);
      const hit = this.terrain.cast(p,direction,distance,this.isBarrier);
      if (!hit) continue;
      distance = hit.timeOfImpact;
      this.blockedBy = this.terrain.solid.get(hit.collider.handle);
    }
    if (!this.blockedBy) return target;
    // Reduce impact speed without cutting the motor or parking before contact.
    return sign * Math.min(Math.abs(target), Math.max(0.36, (distance - 0.235) * 6.5));
  }

  settle(site) {
    this.reset(site);
    // Allow the tires to find their contact patches before holding the chassis.
    for (let i = 0; i < 90; i++) this.step({ brake: true }, true);
    // Hidden setup travel isn't player movement or a visible animation frame.
    this.previous.p.copy(this.current.p);
    this.previous.q.copy(this.current.q);
  }

  wheelAngle(i) {
    if (i >= 2 || Math.abs(this.steer) <= 0.0001) return 0;
    const sign = Math.sign(this.steer);
    const radius = 0.295 / Math.tan(Math.abs(this.steer));
    return sign * Math.atan(0.295 / (radius - this.axes[i].x * sign));
  }

  step({ throttle = 0, turn = 0, brake = false, crawl = false }, settling = false) {
    this.crawling = crawl;
    const current = this.current;
    const previous = this.previous;
    const dx = current.p.x - previous.p.x;
    const dy = current.p.y - previous.p.y;
    const dz = current.p.z - previous.p.z;
    previous.p.copy(current.p);
    previous.q.copy(current.q);
    current.wheels.forEach((wheel, i) => Object.assign(previous.wheels[i], wheel));
    const velocity = this.body.linvel();
    const facing = this.forward.copy(FORWARD).applyQuaternion(this.body.rotation());
    const speed = facing.dot(velocity);
    const immersion = current.wheels.reduce((sum, wheel) => sum + clamp(wheel.depth / 0.060, 0, 1), 0) * 0.25;
    const trailSpeed = mix(1.89, 1.02, clamp(immersion * 2.6, 0, 1));
    const topSpeed = this.relaxed
      ? (crawl ? 0.52 : throttle >= 0 ? mix(1.48, 1.20, immersion) : 0.92)
      : (crawl ? 0.19 : throttle >= 0 ? trailSpeed : 0.82);
    const steerLimit = this.relaxed
      ? mix(0.54, 0.34, clamp(Math.abs(speed) / 1.46, 0, 1))
      : mix(0.56, 0.29, clamp(Math.abs(speed) / 1.90, 0, 1));
    this.steer = mix(this.steer, turn * steerLimit, 1 - Math.exp(-(this.relaxed ? (turn ? 19 : 27) : 12) * STEP));
    const opposing = throttle !== 0 && Math.sign(throttle) * speed < -0.16;
    const targetSpeed = this.bumperLimit(topSpeed * throttle, facing);
    const stopping = brake || (!this.relaxed && opposing) || targetSpeed === 0;
    const supported = current.wheels.reduce((total, wheel) => total + (wheel.contact ? 1 : 0), 0);
    // End-of-step velocity includes the gravity impulse. Use actual wheelbase
    // travel for hill hold so a stationary truck never creeps uphill.
    const travelSpeed = this.relaxed ? (dx * facing.x + dy * facing.y + dz * facing.z) / STEP : speed;
    this.holdBias = stopping && supported >= 2 && Math.abs(speed) < (this.relaxed ? 0.045 : 0.18)
      ? clamp(this.holdBias - travelSpeed * (this.relaxed ? 360 : 140) * STEP, -5, 5) : 0;
    const park = (brake || throttle === 0) && supported >= 3 &&
      Math.abs(speed) < (this.parked ? 0.12 : 0.05);
    if (!this.relaxed) {
      // Engine braking alone cannot stop lateral creep on a cross-slope.
      // Sleep on static ground only after the suspension has settled.
      const omega = this.body.angvel();
      this.groundedTime = supported >= 3 ? this.groundedTime + STEP : 0;
      const settled = this.groundedTime >= 0.05 && Math.abs(velocity.y) < 0.08 &&
        Math.hypot(velocity.x, velocity.z) < 0.20 && Math.hypot(omega.x, omega.y, omega.z) < 0.45;
      if (!settling && park && settled) {
        if (!this.parked) this.body.sleep();
        this.parked = true;
        this.speed = this.holdBias = 0;
        current.wheels.forEach((wheel, i) => {
          wheel.steering = this.wheelAngle(i);
          wheel.rimSpeed = wheel.roadSpeed = wheel.rpm = wheel.slip = 0;
          wheel.driveForce = wheel.motorTorque = 0;
        });
        return;
      }
      if (this.parked) this.body.wakeUp();
      this.parked = false;
    } else if (park !== this.parked) {
      this.parked = park;
      this.body.setEnabledRotations(true, !park, true, true);
      this.body.setEnabledTranslations(!park, true, !park, true);
      if (park) {
        this.body.setLinvel({x:0, y:velocity.y, z:0}, true);
      }
    }
    // Damp lateral motion on release without changing powered steering on the technical trail.
    if (supported >= 3 && !this.parked && (this.relaxed || (!settling && throttle === 0))) {
      this.steeringAssist(speed, velocity);
    }
    const compensation = this.relaxed ? this.slopeAssist(facing, supported) : 0;
    const hold = MASS * 9.81 * facing.y - compensation + this.holdBias;
    // The speed command sets pace independently of the torque needed to carry
    // the crawler uphill. Rapier still limits the torque at each contact patch.
    const error = (stopping ? 0 : targetSpeed) - speed;
    const limited = stopping ? DRIVE_FORCE : mix(20, DRIVE_FORCE, Math.min(1, Math.abs(throttle) * 3));
    // Freewheel on level ground. Blend back into hill hold as speed drops.
    const coast = this.relaxed && !brake && !crawl && !throttle;
    const resistance = coast ? mix(106, 12, THREE.MathUtils.smoothstep(Math.abs(speed), 0.07, 0.45)) : 112;
    const gain = brake || (this.relaxed && opposing) ? 144 : stopping ? resistance : 78;
    const requested = clamp(error * gain + hold, -limited, limited);
    const totalLoad = current.wheels.reduce((total, wheel) => total + wheel.normalLoad, 0);
    const totalGrip = current.wheels.reduce((sum, wheel) => sum + wheel.gripLimit, 0);
    const unloadedSpeed = stopping ? 0 : topSpeed * throttle * 1.68;
    current.wheels.forEach((wheel, i) => {
      const steering = this.wheelAngle(i);
      this.controller.setWheelSteering(i, steering);
      this.probeTire(i, steering);
      const share = supported === 0 ? 0.25 : wheel.contact
        ? mix(1 / supported, wheel.normalLoad / Math.max(1, totalLoad), compensation ? 0.65 : 0.32) : 0;
      // Bias drive toward loaded tires while retaining drive on a slipping axle.
      const fraction = this.relaxed && totalGrip > 0
        ? mix(share, wheel.gripLimit / totalGrip, 0.62) : share;
      const demand = clamp(requested * fraction, -WHEEL_FORCE, WHEEL_FORCE);
      const force = prepareWheel(wheel, demand, unloadedSpeed, this.info.wheelRadius, brake, this.relaxed);
      // Avoid the zero-motor brake path in Rapier 0.21 on first contact.
      this.controller.setWheelEngineForce(i, Math.abs(force) > 1e-7 ? force : 1e-7);
      this.controller.setWheelFrictionSlip(i, surfaceGrip(wheel));
      this.controller.setWheelSideFrictionStiffness(i, wheel.wet ? 1.62 : 1.95);
    });

    if (immersion > 0) {
      const drag = immersion * Math.hypot(velocity.x, velocity.z) * 1.25 * STEP;
      this.body.applyImpulse({ x: -velocity.x * drag, y: 0, z: -velocity.z * drag }, true);
    }
    const pull = current.wheels.reduce((sum, wheel) => sum + wheel.mire * wheel.normalLoad, 0) * MUD_DRAG;
    if (pull > 0) {
      const pace = Math.hypot(velocity.x, velocity.z);
      const drag = pull * STEP / Math.max(pace, 0.20);
      this.body.applyImpulse({ x: -velocity.x * drag, y: 0, z: -velocity.z * drag }, true);
    }
    this.controller.updateVehicle(STEP, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, this.tireSupport);
    this.axes.forEach((axis, i) => {
      const wheel = current.wheels[i];
      wheel.contact = this.controller.wheelIsInContact(i);
      wheel.length = clamp(this.controller.wheelSuspensionLength(i), REST - TRAVEL, REST + TRAVEL);
      wheel.y = axis.y + LOADED - wheel.length;
      wheel.steering = this.controller.wheelSteering(i);
      const point = wheel.contact ? this.controller.wheelContactPoint(i) : null;
      const floor = wheel.contact ? this.controller.wheelGroundObject(i) : null;
      const water = point ? this.terrain.waterHeight(point.x, point.z) : null;
      wheel.surface = floor ? (this.terrain.solid.get(floor.handle) ?? '') : '';
      wheel.depth = water !== null ? Math.max(0, water - point.y) : 0;
      wheel.wet = wheel.depth > 0.001;
      wheel.normalLoad = wheel.contact ? Math.max(0, this.controller.wheelSuspensionForce(i) || 0) : 0;
      wheel.material = tireSurface(wheel, point, this.terrain, this.terrain.stations);
      // Ease in and out so the truck settles into mud instead of dropping.
      // The technical trail keeps its own traction, where mud already slips.
      if (this.relaxed) wheel.mire = mix(wheel.mire, softness(wheel), 1 - Math.exp(-14 * STEP));
    });
    this.moveGuards();
    this.world.step();
    current.p.copy(this.body.translation());
    current.q.copy(this.body.rotation());
    // Read patch velocity after collision resolution, especially when a
    // bumper is touching a wall that counters the drive impulse.
    current.wheels.forEach((wheel, i) => integrateWheel(wheel, i, this, brake, !stopping));
    this.inSensor = this.terrain.sensorOverlap(this.waterProbe);
    this.wet = this.inSensor || current.wheels.some(wheel => wheel.wet);
    this.speed = this.forward.copy(FORWARD).applyQuaternion(current.q).dot(this.body.linvel());
  }

  telemetry() {
    return {
      position: this.current.p.toArray(),
      rotation: this.current.q.toArray(),
      speed: this.speed ?? 0,
      pitch: Math.asin(clamp(this.forward.copy(FORWARD).applyQuaternion(this.current.q).y, -1, 1)),
      roll: Math.asin(clamp(this.forward.copy(RIGHT).applyQuaternion(this.current.q).y, -1, 1)),
      wet: this.wet,
      inSensor: this.inSensor ?? false,
      wheels: this.current.wheels.map(w => ({ ...w, compression: (REST - w.length) * 1000 })),
    };
  }
}

export class RoverModel {
  constructor(asset, info, rover, wheelFinishes) {
    this.rover = rover;
    this.root = asset.getObjectByName('Chassis');
    if (!this.root) throw new Error('GLB is missing Chassis');
    this.wheels = WHEELS.map(label => asset.getObjectByName('Wheel_' + label));
    this.tireFinishes = this.wheels.map(wheel => wheelFinishes.get(wheel).value);
    this.axles = ['F', 'R'].map(label => asset.getObjectByName('Axle_' + label));
    this.shocks = WHEELS.map(label => {
      const obj = asset.getObjectByName('Shock_' + label);
      const spec = info.shocks[label];
      const upper = new THREE.Vector3(...spec.upper);
      const lower = new THREE.Vector3(...spec.lower);
      const axis = new THREE.Vector3(...info.axles[label[0]]);
      const neutral = lower.clone().sub(upper);
      return { obj, upper, localLower: lower.sub(axis), neutralLength: neutral.length(),
        neutralDirection: neutral.normalize(), neutralRotation: obj.quaternion.clone() };
    });
    this.y = [0, 0, 0, 0];
    this.qA = new THREE.Quaternion();
    this.qB = new THREE.Quaternion();
    this.dir = new THREE.Vector3();
    asset.traverse(obj => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }

  resetTireFinish() {
    this.rover.current.wheels.forEach((wheel, i) => {
      const mud = wheel.material === 'mud' ? (/mud/i.test(wheel.surface) ? 1 : .25) : 0;
      const wet = wheel.material === 'water' ? 1 : mud;
      this.tireFinishes[i].set(1 - wet, wet, mud);
    });
  }

  updateTireFinish(dt) {
    this.rover.current.wheels.forEach((wheel, i) => {
      const finish = this.tireFinishes[i];
      if (wheel.material === 'water') {
        const rinsing = mix(4.5, 8, clamp(wheel.depth / 0.030, 0, 1));
        finish.x = Math.max(0, finish.x - rinsing * dt);
        finish.z = Math.max(0, finish.z - rinsing * dt);
        finish.y = Math.min(1, finish.y + 7 * dt);
        return;
      }
      // Coating follows each contact patch independently of water immersion.
      if (wheel.material === 'mud') {
        const layer = /mud/i.test(wheel.surface) ? 1 : .25;
        finish.y = Math.max(finish.y - .15*dt, Math.min(layer, finish.y + 9*dt));
        finish.z = Math.max(finish.z - .09*dt, Math.min(layer, finish.z + 5*dt));
        finish.x = Math.max(0, finish.x - 7*layer*dt);
        return;
      }
      finish.y = Math.max(0, finish.y - (finish.z > 0 ? .16 : .36) * dt);
      if (wheel.contact && (wheel.material === 'soil' || wheel.material === 'gravel')) {
        const travel = Math.abs(wheel.roadSpeed) * dt;
        finish.z = Math.max(0, finish.z - travel * .095);
        finish.x = Math.min(1, finish.x + travel * 0.72 * (1 - 0.70 * finish.y));
      }
    });
  }

  sync(alpha) {
    const { previous, current } = this.rover;
    this.root.position.lerpVectors(previous.p, current.p, alpha);
    this.root.quaternion.slerpQuaternions(previous.q, current.q, alpha);
    this.wheels.forEach((obj, i) => {
      const p = previous.wheels[i];
      const c = current.wheels[i];
      this.y[i] = mix(p.y, c.y, alpha);
      obj.position.y = this.y[i];
      this.qA.setFromAxisAngle(UP, mix(p.steering, c.steering, alpha));
      this.qB.setFromAxisAngle(RIGHT, mix(p.spin, c.spin, alpha));
      obj.quaternion.copy(this.qA).multiply(this.qB);
    });
    this.axles.forEach((obj, a) => {
      const index = a * 2;
      obj.position.y = (this.y[index] + this.y[index + 1]) * 0.5;
      obj.quaternion.setFromAxisAngle(FORWARD, Math.atan2(this.y[index] - this.y[index + 1], 0.182));
    });
    this.shocks.forEach((shock, i) => {
      const axle = this.axles[i < 2 ? 0 : 1];
      const axis = this.dir.copy(shock.localLower).applyQuaternion(axle.quaternion)
        .add(axle.position).sub(shock.upper);
      shock.obj.scale.y = axis.length() / shock.neutralLength;
      this.qA.setFromUnitVectors(shock.neutralDirection, axis.normalize());
      shock.obj.quaternion.copy(this.qA).multiply(shock.neutralRotation);
    });
  }
}

