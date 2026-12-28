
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

// Blend the start with what would follow the end, so the loop has no gap.
function noiseLoop(ctx, seconds, seed, kind) {
  const overlap = 0.5;
  const source = noise(ctx, seconds + overlap, seed, kind).getChannelData(0);
  const length = Math.round(ctx.sampleRate * seconds), fade = source.length - length;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const u = Math.min(1, i / fade) * Math.PI / 2;
    channel[i] = i < fade ? source[i] * Math.sin(u) + source[length + i] * Math.cos(u) : source[i];
  }
  return buffer;
}

function noise(ctx, seconds, seed, kind) {
  let slow = 0, medium = 0, fast = 0;
  return makeBuffer(ctx, seconds, seed, (t, random) => {
    const white = random() * 2 - 1;
    slow = slow * 0.989 + white * 0.011;
    medium = medium * 0.876 + white * 0.124;
    fast = fast * 0.55 + white * 0.45;
    let value = white * 0.22 + medium * 0.35;
    // Air through branches: no bass, or it reads as distant thunder.
    if (kind === 'wind') value = (medium - slow) * 1.5;
    if (kind === 'creek') {
      const flicker = 0.62 + 0.17 * Math.sin(t * 17.6) + 0.16 * Math.sin(t * 31.1 + 1);
      value = (fast - slow * 0.7) * flicker + slow * 0.42;
    }
    if (kind === 'leaves') value = (white - medium) * (0.30 + 0.10 * Math.sin(t * 11.6 + medium) + 0.09 * Math.sin(t * 7.3));
    return value;
  });
}

// A stream is many small bubbles over a faint wash. Plain noise only sounds like static.
function brookBuffer(ctx, seconds, seed) {
  const wash = noiseLoop(ctx, seconds, seed, 'creek');
  const channel = wash.getChannelData(0), length = channel.length, rate = ctx.sampleRate;
  const random = rng(seed + 77);
  let low = 0;
  for (let i = 0; i < length; i++) {
    low = low * 0.93 + channel[i] * 0.07;
    channel[i] = low * 0.30;
  }
  for (let n = 0; n < seconds * 46; n++) {
    const start = Math.floor(random() * length), pitch = 330 + 900 * random() ** 1.7;
    const decay = 26 + random() * 50, level = 0.04 + 0.22 * random() ** 3, rise = 1.5 + random() * 5;
    const count = Math.floor(rate * 4.5 / decay);
    for (let i = 0; i < count; i++) {
      const t = i / rate;
      channel[(start + i) % length] += level * Math.sin(TAU * pitch * (t + rise * t * t / 2)) * Math.exp(-t * decay) * Math.min(1, t * 500);
    }
  }
  return wash;
}

function transientBuffer(ctx, kind, seed) {
  let lower = 0;
  let prev = 0;
  const seconds = { gravel: 0.118, suspension: 0.102, wet: 0.23, mud: 0.156, wood: 0.13 }[kind];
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
    if (kind === 'wood') {
      const pitch = 1 + (seed % 7) * 0.035;
      const plank = 0.50 * Math.sin(TAU * 176 * pitch * t) * Math.exp(-t * 30) + 0.30 * Math.sin(TAU * 318 * pitch * t) * Math.exp(-t * 44) +
        0.12 * Math.sin(TAU * 710 * pitch * t) * Math.exp(-t * 80);
      return (plank + 0.30 * lower * Math.exp(-t * 60)) * attack;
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
    this.tallies = { gravel: 0, suspension: 0, wet: 0, mud: 0, wood: 0, birds: 0 };
    this.eventTime = {};
    this.sourcesActive = 0;
    this.spinNoise = rng(60773);
  }

  async enable() {
    if (this.busy) {
      // An attempt the browser blocked completes once this runs inside a key or click.
      this.context.resume();
      return this.busy;
    }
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

  // Silence a background tab.
  pause(hidden) {
    if (this.unlocked) hidden ? this.context.suspend() : this.context.resume();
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
    this.buffers = Object.fromEntries(['gravel', 'suspension', 'wet', 'mud', 'wood'].map((kind, i) =>
      [kind, [0, 1, 2].map(j => transientBuffer(ctx, kind, 1806 + i * 13 + j * 37))]));
    this.birds = [0, 1, 2].map(i => birdBuffer(ctx, i));
    const rollingNoise = noiseLoop(ctx, 2.4, 121, 'road');
    this.tread = this.loop(rollingNoise, this.vehicle, 'bandpass', 610, 0.0);
    this.brush = this.loop(rollingNoise, this.vehicle, 'bandpass', 2640, 0.0);
    this.churn = this.loop(noiseLoop(ctx, 3.7, 5521, 'creek'), this.vehicle, 'bandpass', 560, 0.0);
    this.paddle = 0;
    this.nextDrop = 0;
    this.plank = 0.1;
    this.last = null;

    const left = this.panner(3.2, 0.35);
    const right = this.panner(3.2, 0.35);
    xyz(left.positionX, left.positionY, left.positionZ, { x: -5.5, y: 4.8, z: -1.6 }, 0, .01);
    xyz(right.positionX, right.positionY, right.positionZ, { x: 4.6, y: 5.8, z: 0.3 }, 0, .01);
    this.windL = this.loop(noiseLoop(ctx, 5.8, 13694, 'wind'), left, 'bandpass', 430, 0.0);
    this.windR = this.loop(noiseLoop(ctx, 6.9, 4962, 'wind'), right, 'bandpass', 520, 0.0);
    this.leavesL = this.loop(noiseLoop(ctx, 4.9, 1413, 'leaves'), left, 'bandpass', 1500, 0.0);
    this.leavesR = this.loop(noiseLoop(ctx, 5.6, 12318, 'leaves'), right, 'bandpass', 1850, 0.0);
    this.waterLoops = (this.stations.length ? [-2.2, 2.9] : []).map((x, i) => {
      const closest = this.stations.reduce((a, b) => Math.abs(a[0] - x) < Math.abs(b[0] - x) ? a : b);
      const pan = this.panner(0.55, 1.5);
      xyz(pan.positionX, pan.positionY, pan.positionZ, { x, y: closest[3] + .11, z: (closest[1] + closest[2]) / 2 }, 0, .01);
      return this.loop(brookBuffer(ctx, 6.7 + i * 1.83, 7930 + i * 417), pan, 'lowpass', 1500, 0.24);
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

  // Slow swells with calm between them. The right side hears each one a little later.
  gust(t) {
    const swell = 0.5 + 0.30 * Math.sin(t * 0.43) + 0.24 * Math.sin(t * 0.27 + 1.9) + 0.10 * Math.sin(t * 1.13 + 0.6);
    return 0.06 + 0.94 * clamp(swell) ** 2.4;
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

    const dt = clamp(t - (this.last ?? t), 0, 0.1);
    this.last = t;
    const speed = clamp(sample.speed / 1.36);
    const spin = clamp(sample.wheelSpeed / 1.47, 0, 1.7);
    const load = sample.load;
    const under = sample.submerged ?? 0;
    // An electric motor is geared to the wheels, so its pitch is wheel speed and never the
    // throttle: it drops when water or a climb slows the wheels, and climbs when they spin free.
    // Load makes it louder. Water over the axles muffles it.
    const turning = clamp(spin * 5);
    const effort = clamp(turning * 0.45 + load * 0.55) * (1 - 0.30 * under);
    const fundamental = 92 + 430 * spin;
    this.toneAt(this.motor, fundamental, 0.044 * effort * (0.55 + 0.45 * load), .055, t);
    this.toneAt(this.commutation, fundamental * 2.87 + Math.sin(t * 23) * 6, 0.035 * effort * (0.45 + 0.55 * load), .050, t);
    this.toneAt(this.gear, 120 + spin * 690, 0.052 * turning * (0.35 + 0.35 * clamp(spin) + 0.30 * load) * (1 - 0.30 * under), .060, t);
    this.motor.filter.frequency.setTargetAtTime(lerp(3400, 620, under), t, .09);
    this.commutation.filter.frequency.setTargetAtTime(lerp(2800, 480, under), t, .09);
    this.gear.filter.frequency.setTargetAtTime(lerp(1270, 420, under), t, .09);
    const servo = clamp(sample.servo / 3.25);
    this.toneAt(this.servo, 510 + 435 * servo + Math.sin(t * 42.7) * 12, servo * 0.009, .040, t);

    // Each tire is heard on what it touches. A tire in the air makes no ground sound.
    const tires = { soil: 0, gravel: 0, mud: 0, wood: 0, water: 0 };
    let stir = 0, grit = 0;
    // Ordinary cornering scrubs a little. Only a real slide should be heard as one.
    const skid = slip => clamp((slip - 0.45) / 0.55) ** 2;
    for (const wheel of sample.wheels) {
      if (!wheel.contact || !(wheel.surface in tires)) continue;
      const pace = clamp(wheel.speed / 1.48) * (0.55 + 0.22 * skid(wheel.slip));
      tires[wheel.surface] += pace / 4;
      if (wheel.surface === 'water') stir += clamp(wheel.speed / 1.2, 0, 1.3) * (0.35 + 0.65 * (wheel.depth ?? 0.5)) * (0.75 + 0.5 * wheel.slip) / 4;
      if (wheel.surface === 'soil' || wheel.surface === 'gravel') grit += pace * (wheel.surface === 'gravel' ? 1 : 0.6) / 4;
    }
    const tread = tires.soil * 0.25 + tires.gravel * 0.36 + tires.mud * 0.20 + tires.wood * 0.22 + tires.water * 0.05;
    const rub = tires.soil + tires.gravel + tires.mud + tires.wood + tires.water;
    this.tread.gain.setTargetAtTime(tread * 1.4, t, .076);
    if (rub > 0.01) {
      const tone = (tires.soil * 560 + tires.gravel * 980 + tires.mud * 340 + tires.wood * 300 + tires.water * 320) / rub;
      this.tread.frequency.setTargetAtTime(tone * (0.8 + 0.45 * speed), t, .081);
    }
    this.brush.gain.setTargetAtTime(grit * 0.17, t, .085);
    this.brush.frequency.setTargetAtTime(1880 + clamp(spin) * 1330, t, .08);
    // Lugs push water in pulses that follow the wheels, also when the truck is stuck and spinning.
    this.paddle += dt * TAU * (1.2 + sample.wheelSpeed * 7);
    this.churn.gain.setTargetAtTime(stir ** 0.75 * 0.75 * (0.80 + 0.20 * Math.sin(this.paddle)), t, .035);
    this.churn.frequency.setTargetAtTime(430 + 520 * clamp(stir), t, .08);

    const since = key => t - (this.eventTime[key] ?? -10);
    const event = (key, volume, playback) => {
      this.eventTime[key] = t;
      this.oneShot(key, volume, playback, t);
    };
    const dry = tires.soil + tires.gravel;
    if (dry > 0.08 && since('gravel') > lerp(0.24, 0.075, clamp(dry))) {
      event('gravel', (0.045 + 0.030 * skid(sample.slip) + dry * 0.05) * (tires.gravel > tires.soil ? 1.25 : 0.75),
        0.86 + this.spinNoise() * 0.30);
    }
    if (tires.wood > 0.03 && since('wood') > this.plank) {
      this.plank = clamp(0.085 / Math.max(0.1, sample.speed), 0.07, 0.4) * (0.8 + this.spinNoise() * 0.5);
      event('wood', 0.10 + tires.wood * 0.22, 0.88 + this.spinNoise() * 0.26);
    }
    if (sample.suspension > 0.31 && since('suspension') > 0.16) {
      event('suspension', 0.13 + sample.suspension * 0.25, 0.93 + this.spinNoise() * 0.22);
    }
    const splashes = sample.splashes ?? sample.wheels.filter(w => w.splash).length;
    // A splash for each tire that enters, then loose drops at uneven times while tires stir.
    if (splashes && since('wet') > 0.085) {
      event('wet', 0.20 + speed * 0.24 + splashes * 0.04, 0.80 + this.spinNoise() * 0.25);
    } else if (stir > 0.10 && t >= this.nextDrop) {
      event('wet', 0.05 + stir * 0.13, 0.90 + this.spinNoise() * 0.45);
      this.nextDrop = t + (0.10 + this.spinNoise() * 0.34) / (0.45 + stir);
    }
    if (tires.mud > 0.05 && since('mud') > 0.18 + 0.10 * Math.abs(Math.sin(t * 5.1))) {
      event('mud', 0.07 + tires.mud * 0.16, 0.89 + this.spinNoise() * 0.28);
    }
    const gustL = this.gust(t), gustR = this.gust(t - 1.3);
    this.windL.gain.setTargetAtTime(0.034 * gustL, t, .30);
    this.windR.gain.setTargetAtTime(0.031 * gustR, t, .30);
    this.windL.frequency.setTargetAtTime(380 + 260 * gustL, t, .30);
    this.windR.frequency.setTargetAtTime(430 + 290 * gustR, t, .30);
    this.leavesL.gain.setTargetAtTime(0.004 + 0.034 * gustL, t, .25);
    this.leavesR.gain.setTargetAtTime(0.004 + 0.031 * gustR, t, .25);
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
