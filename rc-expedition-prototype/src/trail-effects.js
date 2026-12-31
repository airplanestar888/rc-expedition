
import * as THREE from 'three';
import { rockClimbCenter } from './trail-layout.js';

const SIZE = 348;
const AIR = 64;
const { clamp } = THREE.MathUtils;
const rgba = [new THREE.Color('#ba9d71'), new THREE.Color('#65462d'),
  new THREE.Color('#c0d1bf'), new THREE.Color('#ffe4aa')];

const vertexShader = `
attribute float fxSize;
attribute float fxAlpha;
attribute float fxKind;
attribute vec3 fxTint;
uniform float uPixels;
varying float vAlpha;
varying float vKind;
varying vec3 vTint;
void main() {
  vec4 eye = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * eye;
  gl_PointSize = clamp(fxSize * uPixels / max(0.035, -eye.z), 0.8, 105.0);
  vAlpha = fxAlpha;
  vKind = fxKind;
  vTint = fxTint;
}
`;
const fragmentShader = `
varying float vAlpha;
varying float vKind;
varying vec3 vTint;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r = dot(d, d);
  float alpha = exp(-2.85 * r) * (1.0 - smoothstep(0.55, 1.0, r));
  vec3 tint = vTint;
  if (vKind > 0.5 && vKind < 2.5) {
    alpha = pow(max(0.0, 1.0 - r), 0.54);
    float gloss = pow(max(0.0, 1.0 - 1.77 * dot(d + vec2(0.28, 0.31), d + vec2(0.28, 0.31))), 3.0);
    // Droplets are clear in the middle, with a bright rim and one glint.
    if (vKind > 1.5) {
      alpha *= clamp(0.16 + 0.42 * r + gloss, 0.0, 1.0);
      tint *= 0.62 + gloss * 1.5;
    } else tint *= 0.77 + gloss * 0.52;
  }
  gl_FragColor = vec4(tint, vAlpha * alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function pointPool(size, name) {
  const geometry = new THREE.BufferGeometry();
  const arrays = {
    position: new Float32Array(size * 3), fxSize: new Float32Array(size), fxAlpha: new Float32Array(size),
    fxKind: new Float32Array(size), fxTint: new Float32Array(size * 3),
  };
  for (const [key, data] of Object.entries(arrays)) {
    geometry.setAttribute(key, new THREE.BufferAttribute(data, key === 'position' || key === 'fxTint' ? 3 : 1)
      .setUsage(THREE.DynamicDrawUsage));
  }
  geometry.setDrawRange(0, 0);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true, uniforms: { uPixels: { value: 530 } },
    vertexShader, fragmentShader,
  });
  const object = new THREE.Points(geometry, material);
  object.frustumCulled = false;
  object.renderOrder = 6;
  object.name = name;
  return { geometry, arrays, object, material };
}

export class TrailEffects {
  constructor(scene, ripples, terrain, lightWells) {
    this.pool = pointPool(SIZE, 'Pooled tire particles');
    this.air = pointPool(AIR, 'Sunlit airborne motes');
    this.slots = Array.from({ length: SIZE }, () => ({}));
    this.motes = Array.from({ length: AIR }, () => [Math.random(), Math.random(), Math.random(), Math.random()]);
    this.credits = [0, 0, 0, 0];
    this.ripples = ripples;
    this.terrain = terrain;
    this.lightWells = lightWells;
    this.lightAxis = new THREE.Vector3();
    this.waveIndex = 0;
    this.next = 0;
    this.rippleCooldown = [0, 0, 0, 0];
    this.time = 0;
    this.totals = { dust: 0, mud: 0, splash: 0, ripples: 0, wetDust: 0 };
    scene.add(this.pool.object, this.air.object);
  }

  reset() {
    for (const p of this.slots) p.life = 0;
    this.credits.fill(0);
    this.rippleCooldown.fill(0);
    for (const wave of this.ripples.value) wave.set(0, 0, 0, 0);
  }

  spawn(wheel, kind, intensity, spread) {
    const p = this.slots[this.next];
    this.next = (this.next + 1) % SIZE;
    const { point, heading } = wheel;
    const r = Math.random;
    const scale = 0.6 + intensity * 0.67;
    const kick = Math.sign(wheel.spin) || 1;
    p.x = point.x - heading.x * 0.046 * kick + (r() - 0.5) * 0.047;
    p.z = point.z - heading.z * 0.046 * kick + (r() - 0.5) * 0.047;
    p.y = point.y + 0.018 + r() * 0.018;
    const water = kind === 2 ? this.terrain.waterHeight(point.x, point.z) : null;
    p.floor = water ?? point.y;
    if (water != null) p.y = Math.max(p.y, water + 0.009);
    const eject = (kind === 0 ? 0.20 : 0.39) * scale * (0.50 + r());
    p.vx = -heading.x * eject * kick + (r() - 0.5) * spread;
    p.vz = -heading.z * eject * kick + (r() - 0.5) * spread;
    p.vy = (kind === 0 ? 0.075 + r() * 0.21 : 0.25 + r() * 0.85) * scale;
    p.kind = kind;
    p.life = p.max = kind === 0 ? 0.43 + r() * 0.55 : 0.32 + r() * 0.26;
    p.radius = kind === 0 ? 0.027 + r() * 0.025 : kind === 2 ? 0.0035 + r() * r() * 0.008 : 0.005 + r() * 0.011;
    p.opacity = kind === 0 ? 0.17 + intensity * 0.16 : 0.61 + intensity * 0.25;
    if (kind === 0) {
      this.totals.dust++;
      this.totals.wetDust += Number(wheel.surface === 'water' || wheel.surface === 'mud');
    } else {
      this.totals[kind === 1 ? 'mud' : 'splash']++;
    }
  }

  ripple(wheel, intensity) {
    const ring = this.ripples.value[this.waveIndex];
    this.waveIndex = (this.waveIndex + 1) % this.ripples.value.length;
    ring.set(wheel.point.x, wheel.point.z, 0.002, 0.19 + intensity * 0.74);
    this.totals.ripples++;
  }

  emit(sample, dt) {
    for (const [i, wheel] of sample.wheels.entries()) {
      this.rippleCooldown[i] -= dt;
      if (!wheel.contact || !wheel.point) {
        this.credits[i] = 0;
        continue;
      }
      const ratio = clamp(wheel.speed / 1.32, 0, 1.0);
      const motion = clamp((Math.abs(wheel.spin) - 0.09) / 0.82, 0, 1);
      const energy = clamp(0.22 + ratio * 0.50 + wheel.slip * 0.49, 0, 1);
      let kind = -1;
      let rate = 0;
      if (wheel.surface === 'soil' || wheel.surface === 'gravel') {
        kind = 0;
        const { x, z } = wheel.point;
        const looseScree = this.terrain.challenge && z > -3.42 && z < -1.64 && Math.abs(x - rockClimbCenter(z)) < 0.54;
        const density = wheel.surface === 'gravel' ? 0.48 : 1;
        rate = density * motion * energy * (looseScree ? 25 + 25 * wheel.slip : 25);
      } else if (wheel.surface === 'mud') {
        kind = 1;
        rate = motion * energy * (this.terrain.routeDistance ? 32 : 17);
      } else if (wheel.surface === 'water') {
        kind = 2;
        rate = wheel.speed > 0.10 ? energy * 25 : 0;
        if (wheel.splash) {
          for (let j = 0; j < 8; j++) this.spawn(wheel, kind, energy, 0.68);
        }
        if (this.rippleCooldown[i] <= 0 && (wheel.splash || wheel.speed > 0.14)) {
          this.ripple(wheel, energy);
          this.rippleCooldown[i] = 0.14 + (1 - ratio) * 0.11;
        }
      }
      if (kind === -1 || rate === 0) {
        this.credits[i] = 0;
        continue;
      }
      this.credits[i] += rate * dt;
      while (this.credits[i] >= 1) {
        this.credits[i] -= 1;
        this.spawn(wheel, kind, energy, kind === 0 ? 0.24 : 0.58);
      }
    }
  }

  write(pool, i, x, y, z, size, alpha, kind) {
    const arrays = pool.arrays;
    const at = i * 3;
    arrays.position[at] = x;
    arrays.position[at + 1] = y;
    arrays.position[at + 2] = z;
    arrays.fxSize[i] = size;
    arrays.fxAlpha[i] = alpha;
    arrays.fxKind[i] = kind;
    rgba[kind].toArray(arrays.fxTint, at);
  }

  flush(pool, count, pixels) {
    for (const name of Object.keys(pool.arrays)) {
      const attribute = pool.geometry.getAttribute(name);
      attribute.clearUpdateRanges();
      if (count) attribute.addUpdateRange(0, count * attribute.itemSize);
      attribute.needsUpdate = count > 0;
    }
    pool.geometry.setDrawRange(0, count);
    pool.material.uniforms.uPixels.value = pixels;
  }

  tick(dt, viewHeight, chasePosition) {
    this.time += dt;
    const t = this.time;
    for (const wave of this.ripples.value) {
      if (wave.w <= 0) continue;
      wave.z += dt;
      if (wave.z > 1.05) wave.w = 0;
    }
    let count = 0;
    for (const p of this.slots) {
      if (!(p.life > 0)) continue;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy += (p.kind === 0 ? -0.025 : -5.4) * dt;
      if (p.life < 0 || (p.kind !== 0 && p.y < p.floor)) {
        p.life = 0;
        continue;
      }
      const age = 1 - p.life / p.max;
      const a = clamp(age * 14, 0, 1) * Math.pow(p.life / p.max, p.kind === 0 ? 1.75 : 0.64);
      const radius = p.radius * (p.kind === 0 ? 1 + age * 2.2 : 1.1 - age * 0.44);
      this.write(this.pool, count++, p.x, p.y, p.z, radius, p.opacity * a, p.kind);
    }
    this.flush(this.pool, count, viewHeight * 0.98);

    const airCount = AIR;
    for (let i = 0; i < airCount; i++) {
      const seed = this.motes[i];
      const well = this.lightWells[i % this.lightWells.length];
      this.lightAxis.set(0, 1, 0).applyQuaternion(well.mesh.quaternion);
      const climb = (0.12 + seed[2] * 0.69) * well.length + 0.16 * Math.sin(t * 0.24 + i);
      const azimuth = i * 2.399 + t * 0.31;
      const reach = well.radius * (0.30 + seed[0] * 0.46);
      const x = well.bottom.x + this.lightAxis.x * climb + Math.cos(azimuth) * reach;
      const z = well.bottom.z + this.lightAxis.z * climb + Math.sin(azimuth) * reach;
      const y = well.bottom.y + this.lightAxis.y * climb + 0.07 * Math.sin(t * 0.51 + i);
      const near = clamp(Math.hypot(x - chasePosition.x, z - chasePosition.z) / 0.88, 0, 1);
      this.write(this.air, i, x, y, z, 0.005 + seed[3] * 0.013,
        near * (0.22 + 0.53 * well.brightness) * (0.71 + 0.29 * Math.sin(t * 1.8 + i)), 3);
    }
    this.flush(this.air, airCount, viewHeight * 0.98);
  }
}

