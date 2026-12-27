
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

function rng(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}

function makeBuffer(ctx, seconds, seed, sample) {
  const length = Math.round(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  const rand = rng(seed);
  for (let i = 0; i < length; i++) channel[i] = sample(i / ctx.sampleRate, rand, seconds);
  return buffer;
}

function noiseLoop(ctx, seconds, seed, kind) {
  let slow = 0, medium = 0, fast = 0;
  return makeBuffer(ctx, seconds, seed, (t, random, end) => {
    const white = random() * 2 - 1;
    slow = slow * 0.989 + white * 0.011;
    medium = medium * 0.876 + white * 0.124;
    fast = fast * 0.55 + white * 0.45;
    let value = white * 0.22 + medium * 0.35;
    if (kind === 'wind') value = slow * 2.3 + medium * 0.20;
    if (kind === 'creek') {
      const flicker = 0.62 + 0.17 * Math.sin(t * 17.6) + 0.16 * Math.sin(t * 31.1 + 1);
      value = (fast - slow * 0.7) * flicker + slow * 0.42;
    }
    if (kind === 'leaves') value = (white - medium) * (0.30 + 0.19 * Math.sin(t * 11.6 + medium));
    return value * Math.min(1, t * 29, (end - t) * 29);
  });
}

function transientBuffer(ctx, kind, seed) {
  let lower = 0;
  let prev = 0;
  const seconds = { gravel: 0.118, suspension: 0.102, wet: 0.23, mud: 0.156 }[kind];
  return makeBuffer(ctx, seconds, seed, (t, random) => {
    const w = 2 * random() - 1;
    lower = lower * 0.91 + 0.09 * w;
    const grit = w - 0.71 * prev;
    prev = w;
    const attack = Math.min(1, 235 * t);
    if (kind === 'gravel') {
      const impacts = Math.exp(-t * 42) + 0.65 * Math.exp(-Math.abs(t - 0.027) * 111) +
        0.34 * Math.exp(-Math.abs(t - 0.064) * 95);
      return (0.25 * grit + 0.55 * lower + 0.13 * Math.sin(t * 2920) * Math.exp(-t * 55)) * impacts * attack;
    }
    if (kind === 'suspension') {
      const knock = 0.37 * Math.sin(t * 1730) + 0.17 * Math.sin(t * 3250) + 0.09 * Math.sin(t * 5320);
      return (knock + 0.42 * lower + 0.13 * w) * Math.exp(-t * 48) * attack;
    }
    if (kind === 'mud') {
      const bubble = Math.sin(TAU * (221 * t - 380 * t * t));
      return (0.76 * lower + 0.10 * w + 0.24 * bubble) * Math.exp(-t * 23) * attack;
    }
    const fizz = (0.30 * w + 0.80 * lower) * Math.exp(-t * 15);
    const droplets = 0.14 * Math.sin(TAU * (1150 * t - 770 * t * t)) * Math.exp(-t * 24) +
      (t > 0.069 ? 0.13 * Math.sin(t * 12143) * Math.exp(-(t - 0.069) * 44) : 0);
    return (fizz + droplets) * attack;
  });
}

function birdBuffer(ctx, style) {
  const event = style === 0 ? [[0.04, .13, 2170, 870], [.27, .11, 2750, -780], [.47, .082, 2380, 420]] :
    style === 1 ? [[0.02, .14, 2780, -510], [.25, .17, 1960, 950]] :
      [[0.07, .18, 1840, 630], [.34, .060, 2470, -480], [.45, .058, 2080, -290]];
  return makeBuffer(ctx, .80, 9403 + style, t => {
    let value = 0;
    for (const [begin, duration, base, sweep] of event) {
      const u = (t - begin) / duration;
      if (u <= 0 || u >= 1) continue;
      const elapsed = t - begin;
      const phase = TAU * (base * elapsed + 0.5 * sweep * elapsed * u) + Math.sin(u * TAU * 2.3) * 1.05;
      value += (0.46 * Math.sin(phase) + 0.06 * Math.sin(phase * 1.99)) * Math.pow(Math.sin(u * Math.PI), 2);
    }
    return value;
  });
}

const xyz = (paramX, paramY, paramZ, v, time, smoothing) => {
  paramX.setTargetAtTime(v.x, time, smoothing);
  paramY.setTargetAtTime(v.y, time, smoothing);
  paramZ.setTargetAtTime(v.z, time, smoothing);
};

export class ForestAudio {
  constructor(stations) {
    this.stations = stations;
    this.context = null;
    this.unlocked = false;
    this.busy = null;
    this.muted = false;
    this.volume = 0.70;
    this.tallies = { gravel: 0, suspension: 0, wet: 0, mud: 0, birds: 0 };
    this.eventTime = {};
    this.sourcesActive = 0;
    this.spinNoise = rng(60773);
  }

  async enable() {
    if (this.busy) return this.busy;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error('Web Audio is unavailable in this browser');
    if (!this.context) this.setup(new Audio({ latencyHint: 'interactive' }));
    const context = this.context;
    this.busy = context.resume().then(() => {
      this.unlocked = context.state === 'running';
      this.level(this.volume, this.muted);
      return this.unlocked;
    }).finally(() => { this.busy = null; });
    return this.busy;
  }

  setup(ctx) {
    this.context = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.18;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.levelBuffer = new Float32Array(this.analyser.fftSize);
    this.master.connect(compressor);
    compressor.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    this.vehicle = this.panner(0.54, 0.57);
    this.forestBird = this.panner(1.2, 0.61);
    this.motor = this.tone('sine', 288, this.vehicle, 3400);
    this.commutation = this.tone('triangle', 806, this.vehicle, 2800);
    this.gear = this.tone('triangle', 456, this.vehicle, 1270);
    this.servo = this.tone('triangle', 725, this.vehicle, 2150);
    this.buffers = Object.fromEntries(['gravel', 'suspension', 'wet', 'mud'].map((kind, i) =>
      [kind, [0, 1, 2].map(j => transientBuffer(ctx, kind, 1806 + i * 13 + j * 37))]));
    this.birds = [0, 1, 2].map(i => birdBuffer(ctx, i));
    const rollingNoise = noiseLoop(ctx, 2.4, 121, 'road');
    this.tread = this.loop(rollingNoise, this.vehicle, 'bandpass', 610, 0.0);
    this.brush = this.loop(rollingNoise, this.vehicle, 'bandpass', 2640, 0.0);

    const left = this.panner(3.2, 0.35);
    const right = this.panner(3.2, 0.35);
    xyz(left.positionX, left.positionY, left.positionZ, { x: -5.5, y: 4.8, z: -1.6 }, 0, .01);
    xyz(right.positionX, right.positionY, right.positionZ, { x: 4.6, y: 5.8, z: 0.3 }, 0, .01);
    this.windL = this.loop(noiseLoop(ctx, 5.8, 13694, 'wind'), left, 'lowpass', 510, 0.13);
    this.windR = this.loop(noiseLoop(ctx, 6.9, 4962, 'wind'), right, 'lowpass', 610, 0.11);
    this.leavesL = this.loop(noiseLoop(ctx, 4.9, 1413, 'leaves'), left, 'bandpass', 1190, 0.068);
    this.leavesR = this.loop(noiseLoop(ctx, 5.6, 12318, 'leaves'), right, 'bandpass', 1640, 0.053);
    this.waterLoops = [-2.2, 2.9].map((x, i) => {
      const closest = this.stations.reduce((a, b) => Math.abs(a[0] - x) < Math.abs(b[0] - x) ? a : b);
      const pan = this.panner(0.9, 0.78);
      xyz(pan.positionX, pan.positionY, pan.positionZ, { x, y: closest[3] + .11, z: (closest[1] + closest[2]) / 2 }, 0, .01);
      return this.loop(noiseLoop(ctx, 4.7 + i * .83, 7930 + i * 417, 'creek'), pan, 'bandpass', 700 + i * 330, 0.15);
    });
    this.nextBird = 0.85;
  }

  panner(refDistance, rolloffFactor) {
    const node = this.context.createPanner();
    node.panningModel = 'equalpower';
    node.distanceModel = 'inverse';
    node.refDistance = refDistance;
    node.rolloffFactor = rolloffFactor;
    node.maxDistance = 31;
    node.connect(this.master);
    return node;
  }

  tone(type, frequency, destination, lowpass) {
    const c = this.context;
    const source = c.createOscillator();
    const filter = c.createBiquadFilter();
    const gain = c.createGain();
    source.type = type;
    source.frequency.value = frequency;
    filter.type = 'lowpass';
    filter.frequency.value = lowpass;
    filter.Q.value = 0.33;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(destination);
    source.start();
    return { source, filter, gain: gain.gain };
  }

  loop(buffer, destination, type, frequency, level) {
    const c = this.context;
    const source = c.createBufferSource();
    const filter = c.createBiquadFilter();
    const gain = c.createGain();
    source.buffer = buffer;
    source.loop = true;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = type === 'bandpass' ? 0.58 : 0.38;
    gain.gain.value = level;
    source.connect(filter).connect(gain).connect(destination);
    source.start();
    return { gain: gain.gain, frequency: filter.frequency, rate: source.playbackRate };
  }

  toneAt(voice, pitch, level, seconds, t) {
    voice.source.frequency.setTargetAtTime(pitch, t, seconds);
    voice.gain.setTargetAtTime(level, t, seconds);
  }

  oneShot(kind, level, pitch, t, destination = this.vehicle) {
    if (this.sourcesActive >= 15 && !this.offline) return;
    const ctx = this.context;
    const player = ctx.createBufferSource();
    const gain = ctx.createGain();
    const family = kind === 'birds' ? this.birds : this.buffers[kind];
    player.buffer = family[Math.floor(this.spinNoise() * family.length)];
    player.playbackRate.value = pitch;
    gain.gain.value = level;
    player.connect(gain).connect(destination);
    this.sourcesActive++;
    this.tallies[kind]++;
    player.onended = () => { this.sourcesActive--; player.disconnect(); gain.disconnect(); };
    player.start(t);
  }

  level(volume, muted) {
    this.volume = clamp(volume);
    this.muted = muted;
    if (!this.context) return;
    const at = this.context.currentTime;
    this.master.gain.setTargetAtTime(muted ? 0 : this.volume * 0.93, at, 0.022);
  }

  render(sample, position, cameraPosition, cameraDirection, cameraUp, timestamp) {
    if (!sample || (!this.offline && (!this.unlocked || this.context.state !== 'running'))) return;
    const ctx = this.context;
    const t = timestamp ?? ctx.currentTime;
    const listener = ctx.listener;
    xyz(listener.positionX, listener.positionY, listener.positionZ, cameraPosition, t, .035);
    xyz(listener.forwardX, listener.forwardY, listener.forwardZ, cameraDirection, t, .035);
    xyz(listener.upX, listener.upY, listener.upZ, cameraUp, t, .035);
    xyz(this.vehicle.positionX, this.vehicle.positionY, this.vehicle.positionZ,
      { x: position.x, y: position.y + .118, z: position.z }, t, .025);

    const throttle = sample.throttle;
    const speed = clamp(sample.speed / 1.36);
    const rolling = clamp(sample.wheelSpeed / 1.47);
    const load = sample.load;
    const active = clamp(throttle * 0.94 + rolling * 0.49);
    const fundamental = 153 + 360 * rolling + 124 * throttle + 44 * load;
    this.toneAt(this.motor, fundamental, 0.076 * active * (0.43 + load * 0.57), .049, t);
    this.toneAt(this.commutation, fundamental * 2.87 + Math.sin(t * 23) * 8,
      0.047 * active * (0.52 + load * 0.48), .042, t);
    this.toneAt(this.gear, 178 + rolling * 708 + load * 48, 0.068 * (speed * 0.76 + load * 0.24), .064, t);
    const servo = clamp(sample.servo / 3.25);
    this.toneAt(this.servo, 510 + 435 * servo + Math.sin(t * 42.7) * 32, servo * 0.057, .027, t);
    this.brush.gain.setTargetAtTime(active * (0.035 + 0.095 * load), t, .085);
    this.brush.frequency.setTargetAtTime(1880 + rolling * 1330, t, .08);
    const scrub = sample.wheels.reduce((sum,w) => sum + (w.contact ? w.slip * clamp(w.speed/1.48) : 0), 0)/4;
    const treadSpeed = Math.max(speed, scrub);
    const dry = sample.wheels.filter(w => w.surface === 'soil' || w.surface === 'gravel').length / 4;
    const wet = sample.wheels.filter(w => w.surface === 'mud' || w.surface === 'water').length / 4;
    this.tread.gain.setTargetAtTime(treadSpeed * (dry * 0.23 + wet * 0.11) * (0.48 + 0.80 * sample.slip), t, .076);
    this.tread.frequency.setTargetAtTime(450 + treadSpeed * 550 + sample.slip * 530 - wet * 140, t, .081);

    const since = key => t - (this.eventTime[key] ?? -10);
    const event = (key, volume, playback) => {
      this.eventTime[key] = t;
      this.oneShot(key, volume, playback, t);
    };
    if (dry && treadSpeed > 0.17 && since('gravel') > lerp(0.24, 0.068, speed)) {
      event('gravel', (0.09 + 0.12 * sample.slip + speed * 0.024) * (0.55 + 0.45 * dry),
        0.86 + this.spinNoise() * 0.30);
    }
    if (sample.suspension > 0.31 && since('suspension') > 0.16) {
      event('suspension', 0.13 + sample.suspension * 0.25, 0.93 + this.spinNoise() * 0.22);
    }
    const splashes = sample.splashes ?? sample.wheels.filter(w => w.splash).length;
    if ((splashes || (sample.immersion && speed > 0.16)) && since('wet') > (splashes ? 0.085 : 0.14)) {
      event('wet', 0.20 + speed * 0.21 + splashes * 0.04, 0.83 + this.spinNoise() * 0.30);
    }
    if (wet && !sample.immersion && speed > 0.17 && since('mud') > 0.22) {
      event('mud', 0.095 + sample.slip * 0.10, 0.89 + this.spinNoise() * 0.28);
    }
    this.windL.gain.setTargetAtTime(0.13 + 0.021 * Math.sin(t * 0.71), t, .30);
    this.windR.gain.setTargetAtTime(0.11 + 0.026 * Math.sin(t * 0.63 + 1.5), t, .32);
    this.leavesL.gain.setTargetAtTime(0.050 + 0.019 * Math.sin(t * 1.19 + 0.3), t, .25);
    this.leavesR.gain.setTargetAtTime(0.051 + 0.024 * Math.cos(t * 0.94 - 0.8), t, .28);
    if (t >= this.nextBird) {
      const right = this.tallies.birds % 2 === 0;
      xyz(this.forestBird.positionX, this.forestBird.positionY, this.forestBird.positionZ,
        { x: right ? 4.7 : -5.3, y: 4.5, z: right ? -5.1 : -2.6 }, t, .038);
      this.oneShot('birds', 0.22, 0.87 + this.spinNoise() * 0.19, t + .052, this.forestBird);
      this.nextBird = t + 3.8 + this.spinNoise() * 5.4;
    }
  }

  readStats() {
    let peak = 0;
    if (this.analyser) {
      this.analyser.getFloatTimeDomainData(this.levelBuffer);
      for (const value of this.levelBuffer) peak = Math.max(peak, Math.abs(value));
    }
    return { running: this.unlocked, muted: this.muted, volume: this.volume, peak, ...this.tallies };
  }
}



// Use the same audio graph on the capture clock so software-renderer stalls
// do not slow the recorded crawler or stretch the timing of impacts.
export async function renderRecordingAudio(stations, frames, fps, volume) {
  const sampleRate = 48000;
  const context = new OfflineAudioContext(2, Math.ceil(frames.length / fps * sampleRate), sampleRate);
  const engine = new ForestAudio(stations);
  engine.offline = true;
  engine.setup(context);
  engine.level(volume, false);
  for (const [i, frame] of frames.entries()) {
    if (!frame) continue;
    const { sample, position, camera, direction, up } = frame;
    engine.render(sample, position, camera, direction, up, i / fps);
  }
  const buffer = await context.startRendering();
  const wave = new ArrayBuffer(44 + buffer.length * 4);
  const view = new DataView(wave);
  function ascii(offset, word) {
    for (let i = 0; i < word.length; i++) view.setUint8(offset + i, word.charCodeAt(i));
  }
  ascii(0, 'RIFF');
  view.setUint32(4, wave.byteLength - 8, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, buffer.length * 4, true);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  for (let i = 0; i < buffer.length; i++) {
    view.setInt16(44 + 4 * i, Math.round(clamp(left[i], -1, 1) * 32767), true);
    view.setInt16(46 + 4 * i, Math.round(clamp(right[i], -1, 1) * 32767), true);
  }
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([wave], { type: 'audio/wav' }));
  });
  return { base64, tallies: engine.tallies };
}
