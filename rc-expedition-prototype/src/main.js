
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createLoader } from './assets.js';
import { STEP, createWorld, mountTerrain } from './terrain.js';
import { Rover, RoverModel, WHEELS } from './rover.js';
import { ChaseCamera } from './chase-camera.js';
import { createForestView } from './forest-view.js';
import { FOREST_SUN } from './forest-atmosphere.js';
import { DrivingSignals } from './driving-signals.js';
import { TrailEffects } from './trail-effects.js';
import { ForestAudio, renderRecordingAudio } from './forest-audio.js';
import { fitHikingTerrain, mountFootbridge } from './trail-layout.js';
import { DriveInput, drivingKeys } from './drive-input.js';
import { fitForestLoop, loopSites, loopMask, makeTrailFlags } from './forest-loop.js';
import { createLens } from './cinema.js';
import { mountForestEdge } from './forest-edge.js';
import { buildRoadProps, createRoad, fitRoad } from './road-track.js';
import { COURSES, CourseProgress, makeCourseFlags, routeDistance, STAGES, stageFrom } from './stages.js';
import { finishTruck } from './truck-finish.js';
import { DriveLog } from './drive-log.js';
import './style.css';

const mount = document.querySelector('#view');
const message = document.querySelector('#loading');
const locations = document.querySelector('#location');
const resetButton = document.querySelector('#reset');
const soundButton = document.querySelector('#sound');
const volumeControl = document.querySelector('#volume');
const graphics = document.querySelector('#graphics');
const speedText = document.querySelector('#speed');
const surfaceText = document.querySelector('#surface');
const driveMode = document.querySelector('#drive-mode');
const wheelCards = WHEELS.map(label => {
  const card = document.querySelector('[data-wheel="' + label + '"]');
  return { card, value: card.querySelector('.measure'), fill: card.querySelector('.stroke i') };
});
const parameters = new URLSearchParams(location.search);
const stage = stageFrom(parameters);
const relaxed = stage !== 'forest';
const onRoad = stage === 'track';
const courseText = document.querySelector('#course');
const input = new DriveInput();
const controls = () => input.sample();
const menu = document.querySelector('#menu');
const cameraButton = document.querySelector('#camera');
document.body.classList.toggle('relaxed', relaxed);
document.querySelector('[data-map="' + stage + '"]').setAttribute('aria-current', 'page');
if (relaxed) {
  locations.replaceChildren(...Object.entries(onRoad ? {
    start: 'Start line', bridge: 'Bridge', bend: 'First bend', mud: 'Mud', hairpin: 'Last hairpin',
  } : {
    start: 'Forest trail', bridge: 'Footbridge', bend: 'Bend', eastFord: 'Stream bank',
  }).map(([value, name]) => new Option(name, value)));
}

function telemetry(rover) {
  const sample = rover.telemetry();
  const speed = Math.abs(sample.speed);
  speedText.textContent = (speed < 0.015 ? 0 : speed * 3.6).toFixed(1);
  const wet = sample.wet;
  const contacts = sample.wheels.filter(wheel => wheel.contact).length;
  surfaceText.textContent = contacts === 0 ? 'Airborne' : (wet ? 'Stream · ' : '') + contacts + '/4 contacts';
  surfaceText.dataset.state = wet ? 'wet' : contacts === 0 ? 'air' : 'dry';
  driveMode.textContent = rover.crawling ? '4WD · Crawl' : '4WD';
  sample.wheels.forEach((wheel, i) => {
    const { card, value, fill } = wheelCards[i];
    const state = wheel.wet ? 'wet' : wheel.contact ? 'contact' : 'air';
    card.dataset.state = state;
    value.textContent = wheel.contact ? (wheel.slip > 0.58 ? 'Slip' : Math.round(wheel.compression) + ' mm') : 'Air';
    value.title = wheel.contact ? Math.round(wheel.normalLoad) + ' N wheel load' : 'No wheel contact';
    fill.style.transform = 'scaleX(' + THREE.MathUtils.clamp(wheel.compression / 39, 0, 1).toFixed(3) + ')';
  });
}

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not load ' + url);
  return response.json();
}

async function start() {
  const path = import.meta.env.BASE_URL + 'assets/';
  const loader = createLoader();
  const [truck, terrainAsset, vehicleInfo, terrainInfo] = await Promise.all([
    loader.loadAsync(path + 'rc-crawler-v01.glb'),
    loader.loadAsync(path + (onRoad ? 'rc-forest-track-v01.glb' : 'rc-forest-terrain-v01.glb')),
    json(path + 'vehicle.json'),
    json(path + (onRoad ? 'track.json' : 'terrain.json')),
    RAPIER.init(),
  ]);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#818d93');
  scene.fog = new THREE.Fog('#818d93', 11, 29);
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  function preference(key, value) {
    try {
      if (value !== undefined) localStorage.setItem('rc-expedition-' + key, value);
      return localStorage.getItem('rc-expedition-' + key);
    } catch { return null; }
  }
  const gl = renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : '';
  const software = /swiftshader|llvmpipe|software/i.test(gpu);
  const chooseQuality = parameters.get('quality') ?? preference('quality') ?? (software ? 'low' : 'high');
  graphics.value = chooseQuality === 'low' ? 'low' : 'high';
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.16;
  const lens = createLens(renderer);
  mount.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', 'Interactive low chase view of the RC crawler');

  const sky = new THREE.HemisphereLight(0xd1e3ff, 0x8f653e, 0.52);
  const sun = new THREE.DirectionalLight(0xffd097, 4.75);
  sun.castShadow = true;
  const shadow = sun.shadow;
  shadow.mapSize.setScalar(software ? 1024 : 2048);
  shadow.radius = 2.4;
  shadow.autoUpdate = false;
  shadow.camera.left = shadow.camera.bottom = -3.6;
  shadow.camera.right = shadow.camera.top = 3.6;
  shadow.camera.near = 0.5;
  shadow.camera.far = 19;
  shadow.normalBias = 0.0035;
  shadow.bias = -0.00013;
  scene.add(sky, sun, sun.target);
  const world = createWorld();
  const road = onRoad ? createRoad(terrainInfo) : null;
  if (road) {
    fitRoad(terrainAsset.scene);
    terrainInfo.trailMask = road.mask;
    terrainInfo.mudMask = road.mudMask;
  } else if (relaxed) {
    fitForestLoop(terrainAsset.scene);
    terrainInfo.trailMask = loopMask;
  } else {
    fitHikingTerrain(terrainAsset.scene);
    terrainInfo.routeDistance = routeDistance(COURSES.forest);
  }
  const terrain = mountTerrain(world, terrainAsset.scene, terrainInfo);
  terrain.trailMask = terrainInfo.trailMask;
  terrain.routeDistance = terrainInfo.routeDistance;
  if (road) {
    terrain.road = road;
    terrain.shafts = [0.4, 3.1, 5.6, 8.2, 12.6, 15.4, 19.2, 22.6, 26.4].map((station, i) => {
      const { x, z, yaw } = road.at(station);
      const side = (i % 2 ? 1 : -1) * (0.25 + i % 3 * 0.2);
      return [x + Math.cos(yaw) * side, z - Math.sin(yaw) * side, 0.14 + i % 3 * 0.09, 5.6 + i % 2 * 0.6, 0.28 + i % 3 * 0.11];
    });
  }
  // Ground queries only answer after a step.
  if (road) world.step();
  const bridge = road ? buildRoadProps(terrainAsset.scene, road, terrain) : mountFootbridge(world, terrain, relaxed);
  scene.add(truck.scene);
  const rim = new THREE.DirectionalLight(0xffe1ae, 1.30);
  rim.position.set(-4.5, 1.5, 1.6);
  truck.scene.traverse(node => {
    if (node.isMesh && node.material.name.includes('orange')) node.material.roughness = 0.30;
  });
  finishTruck(truck.scene);
  scene.add(rim);
  world.step();
  if (road) scene.add(mountForestEdge(world, terrain, road.fence()));
  else if (relaxed) scene.add(mountForestEdge(world,terrain), makeTrailFlags(terrain));
  const forest = await createForestView({
    renderer, scene, asset: terrainAsset.scene, terrain, terrainInfo, bridge, software,
    path: import.meta.env.BASE_URL + 'forest/',
  });

  const effects = new TrailEffects(scene, forest.ripples, terrain, forest.lightWells);
  const audio = new ForestAudio(terrainInfo.waterStations);
  volumeControl.value = preference('volume') ?? '70';
  const showSound = () => {
    soundButton.textContent = audio.muted ? 'Sound off' : 'Sound on';
    soundButton.setAttribute('aria-pressed', String(!audio.muted));
  };
  audio.level(Number(volumeControl.value) / 100, preference('sound') === 'off');
  showSound();
  // Sound is on by default, but browsers hold it until the first key or click.
  const gestures = ['pointerdown', 'pointerup', 'keydown'];
  const startSound = () => {
    if (audio.muted) return;
    audio.enable().then(running => {
      if (running) gestures.forEach(type => window.removeEventListener(type, startSound, true));
    }).catch(error => {
      gestures.forEach(type => window.removeEventListener(type, startSound, true));
      soundButton.textContent = 'Sound unavailable';
      soundButton.title = error.message;
    });
  };
  gestures.forEach(type => window.addEventListener(type, startSound, true));
  startSound();
  soundButton.addEventListener('click', () => {
    audio.level(Number(volumeControl.value) / 100, !audio.muted);
    preference('sound', audio.muted ? 'off' : 'on');
    showSound();
    startSound();
    soundButton.blur();
  });
  document.addEventListener('visibilitychange', () => audio.pause(document.hidden));
  volumeControl.addEventListener('pointerup', () => volumeControl.blur());
  volumeControl.addEventListener('input', () => {
    preference('volume', volumeControl.value);
    audio.level(Number(volumeControl.value) / 100, audio.muted);
  });
  const camera = new THREE.PerspectiveCamera(49, 1, 0.023, 66);
  const resize = () => {
    const w = mount.clientWidth;
    const h = mount.clientHeight;
    if (w === 0 || h === 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  function applyQuality() {
    const high = graphics.value === 'high';
    forest.quality(high);
    effects.high = high;
    renderer.setPixelRatio(Math.min(software ? (high ? 1.0 : 0.62) : (high ? 1.5 : 1.0), devicePixelRatio));
    const resolution = high ? (software ? 1024 : 1536) : 768;
    if (shadow.mapSize.x !== resolution) {
      shadow.mapSize.setScalar(resolution);
      shadow.map?.dispose();
      shadow.map = null;
    }
    shadow.needsUpdate = true;
    resize();
  }
  graphics.addEventListener('change', () => {
    preference('quality', graphics.value);
    applyQuality();
    graphics.blur();
  });
  new ResizeObserver(resize).observe(mount);
  applyQuality();

  const rover = new Rover(world, terrain, vehicleInfo, { relaxed });
  const model = new RoverModel(truck.scene, vehicleInfo, rover);
  const chase = new ChaseCamera(camera, terrain);
  const course = COURSES[stage];
  const progress = new CourseProgress(road ? road.gates : course.gates);
  const flags = course ? makeCourseFlags(terrain, course) : null;
  if (flags) scene.add(flags.group);
  courseText.hidden = false;
  const sites = road ? road.sites : relaxed ? loopSites : {
    start: COURSES.forest.start,
    rootLine: terrainInfo.defaultSpawn,
    roots: { x: -2.33, z: 2.24, yaw: 2.64 },
    bridge: { x: -1.96, z: 1.13, yaw: Math.PI },
    ford: { x: -1.04, z: 0.65, yaw: Math.PI },
    climb: { x: -1.10, z: -1.21, yaw: -2.89 },
    eastFord: { x: 1.90, z: -0.05, yaw: Math.PI },
    downhill: { x: -1.46, z: -2.66, yaw: 0.13 },
  };
  let accumulator = 0;
  let nowPrevious;
  let frameMs = 0;
  let isReset = false;
  let reviewCamera = null;
  let lastSample = null;
  let lastAudioSample = null;
  let pendingSplash = 0;
  let pendingImpact = 0;
  let pendingServo = 0;
  let reactionSteps = 0;
  let lightClock = 0;
  const lastSunRoot = new THREE.Vector3(Infinity, Infinity, Infinity);
  const audioDirection = new THREE.Vector3();
  const audioUp = new THREE.Vector3();
  const signals = new DrivingSignals();

  const started = new Date().toISOString();
  const log = new DriveLog(relaxed, import.meta.hot && import.meta.env.VITE_DRIVE_LOG === '1' ? samples => {
    import.meta.hot.send('rc:drive', { started, relaxed, map: stage, probe: parameters.has('test'), samples });
  } : null, road);
  const heldKeys = () => [...input.held].map(key => key.replace(/^Key/, '')).join('+');
  const inspector = document.querySelector('#drive-log');
  window.addEventListener('pagehide', () => log.flush());
  const timer = setInterval(() => log.flush(), 800);
  if (import.meta.hot) import.meta.hot.dispose(() => { clearInterval(timer); log.flush(); });
  document.querySelector('#download-log').addEventListener('click', event => {
    const data = new Blob([JSON.stringify({ started, relaxed, samples: log.rows }, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(data);
    link.download = 'RC-' + started.replaceAll(':', '-') + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
    event.currentTarget.blur();
  });
  function simulationStep(command) {
    rover.step(command);
    progress.step(rover.current.p, STEP, !!command.throttle);
    log.step(rover, command, heldKeys());
    if (++reactionSteps === 3) {
      const dt = STEP * reactionSteps;
      reactionSteps = 0;
      lastSample = signals.update(rover, command, dt);
      effects.emit(lastSample, dt);
      pendingSplash += lastSample.wheels.filter(wheel => wheel.splash).length;
      pendingImpact = Math.max(pendingImpact, lastSample.suspension);
      pendingServo = Math.max(pendingServo, lastSample.servo);
    }
  }

  function cameraContext() {
    return { relaxed, speed: rover.speed, wet: rover.wet, crawl: rover.crawling, rough: rover.current.wheels.some(wheel =>
      !wheel.contact || /Rocks|Rocky|Root|Footbridge|Outcrop/.test(wheel.surface)) };
  }

  // The finish card offers the next map. Driving input rests while it is open.
  const finishCard = document.querySelector('#finish');
  const nextStage = document.querySelector('#next-stage');
  const stageIndex = STAGES.findIndex(entry => entry.id === stage);
  const following = STAGES[stageIndex + 1];
  document.querySelector('#finish-stage').textContent = 'Stage ' + (stageIndex + 1) + ' of ' + STAGES.length;
  document.querySelector('#finish-title').textContent = following ? STAGES[stageIndex].name + ' complete' : 'Expedition complete';
  document.querySelector('#finish-note').textContent = following
    ? 'Next: ' + following.name + '. ' + following.note : 'That was the last and hardest trail.';
  const link = new URL((following ?? STAGES[0]).href, location.href);
  if (parameters.has('test')) link.searchParams.set('test', '');
  nextStage.href = link.href;
  nextStage.textContent = following ? 'Next stage' : 'Back to stage 1';
  function finishStage() {
    if (finishCard.open) return;
    input.clear();
    menu.open = false;
    const time = document.querySelector('#finish-time');
    time.hidden = !progress.timed;
    time.textContent = progress.time.toFixed(1) + ' s';
    finishCard.show();
    nextStage.focus();
  }
  document.querySelector('#replay').addEventListener('click', () => { locations.value = 'start'; reset('start'); });

  function reset(name = locations.value || 'start', reason = 'reset', checkpoint = false) {
    isReset = true;
    input.clear();
    finishCard.close();
    const respawn = checkpoint && name === 'start' && !progress.finished ? course?.respawn?.[progress.next] : null;
    const site = respawn ?? sites[name] ?? sites.start;
    rover.settle(site);
    if (respawn) progress.resume();
    else progress.reset(road ? road.from(site) : course.from[name] ?? 1, name === 'start' || !sites[name]);
    accumulator = 0;
    reactionSteps = 0;
    signals.reset(rover);
    lastSample = signals.update(rover, { brake: true }, STEP * 3);
    lastSample.suspension = 0;
    pendingSplash = pendingImpact = pendingServo = 0;
    effects.reset();
    lastSunRoot.set(Infinity, Infinity, Infinity);
    model.sync(1);
    chase.update(model.root, 0, true, cameraContext());
    telemetry(rover);
    log.begin(name,rover,reason);
    isReset = false;
  }

  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'KeyL' && !event.repeat) inspector.hidden = !inspector.hidden;
    if (event.code === 'KeyC' && !event.repeat) cameraButton.click();
    if (event.code === 'KeyH' && !event.repeat) document.body.classList.toggle('clean');
    if (finishCard.open && event.code !== 'KeyR') return;
    if (event.target.matches?.('button, input, select, summary') && ['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.code)) return;
    if (event.code === 'KeyR' && !event.repeat) {
      if (event.shiftKey || finishCard.open) locations.value = 'start';
      reset(undefined, 'reset', !event.shiftKey);
    }
    if (!drivingKeys.has(event.code)) return;
    event.preventDefault();
    menu.open = false;
    input.down(event.code);
  });
  window.addEventListener('keyup', event => input.up(event.code));
  cameraButton.addEventListener('click', () => {
    chase.wide = !chase.wide;
    cameraButton.textContent = chase.wide ? 'High view' : 'Close view';
    cameraButton.blur();
  });
  for (const button of document.querySelectorAll('[data-drive]')) {
    button.addEventListener('pointerdown', event => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      input.down(button.dataset.drive);
    });
    button.addEventListener('lostpointercapture', () => input.up(button.dataset.drive));
  }
  mount.addEventListener('pointerdown', () => {
    menu.open = false;
    document.activeElement?.blur();
  });
  window.addEventListener('blur', () => input.clear());
  document.addEventListener('visibilitychange', () => { if (document.hidden) input.clear(); });
  locations.addEventListener('change', () => { reset(locations.value); locations.blur(); menu.open = false; });
  resetButton.addEventListener('click', () => { locations.value = 'start'; reset(); resetButton.blur(); menu.open = false; });
  reset('start','spawn');

  if (parameters.has('test')) {
    window.rcProbe = {
      trace: () => log.rows,
      course: () => ({ next: progress.next, finished: progress.finished, label: progress.label() }),
      place: (site, next) => {
        rover.settle(site);
        progress.next = next;
        progress.resume();
      },
      setReviewCamera: pose => {
        if (!parameters.has('capture')) return;
        reviewCamera = pose;
        draw(1, 0);
      },
      visualStats: () => ({
        ...renderer.info.render, textures: renderer.info.memory.textures, software,
        leaves: forest.leaves, twigs: forest.twigs, plants: forest.plants, shafts: forest.shafts,
        activePlants: forest.activePlants(), activeShafts: forest.activeShafts(), pixelRatio: renderer.getPixelRatio(),
      }),
      soundStats: () => audio.readStats(),
      effectsStats: () => ({ ...effects.totals }),
      frameAudio: () => ({
        sample: lastAudioSample, position: model.root.position.clone(), camera: camera.position.clone(),
        direction: audioDirection.clone(), up: audioUp.clone(),
      }),
      recordAudio: (frames, fps) => {
        if (!parameters.has('capture')) return null;
        return renderRecordingAudio(terrainInfo.waterStations, frames, fps, audio.volume);
      },
      frameImage: () => parameters.has('capture') ? renderer.domElement.toDataURL('image/jpeg', 0.92).split(',')[1] : '',
      snapshot: () => ({ ...rover.telemetry(), camera: camera.position.toArray(),
        cameraGoal: chase.goal.toArray(), cameraPivot: chase.pivot.toArray(),
        cameraHeading: chase.heading.toArray(), cameraLook: chase.look.toArray(), root: model.root.position.toArray(),
        rootRotation: model.root.quaternion.toArray(),
        visuals: model.wheels.map(o => ({ position: o.position.toArray(), rotation: o.quaternion.toArray() })) }),
      capture: (key, steps, input) => {
        if (key) {
          locations.value = key;
          reset(key);
        }
        for (let i = 0; i < steps; i++) simulationStep(input);
        draw(1, steps * STEP);
      },
    };
  }
  function draw(alpha, dt) {
    model.sync(alpha);
    chase.update(model.root, dt, false, cameraContext());
    if (reviewCamera) {
      if (reviewCamera.position) model.root.position.fromArray(reviewCamera.position);
      if (reviewCamera.rotation) model.root.quaternion.fromArray(reviewCamera.rotation);
      camera.position.fromArray(reviewCamera.camera);
      camera.lookAt(new THREE.Vector3().fromArray(reviewCamera.look));
    }
    forest.update(model, rover, dt, camera);
    lightClock += dt;
    const fastShadows = graphics.value === 'high' && !software;
    const minDelay = fastShadows ? 0.032 : 0.14;
    if (lastSunRoot.distanceToSquared(model.root.position) > 0.045 ||
        (lightClock >= minDelay && lastSunRoot.distanceToSquared(model.root.position) > 0.0013) ||
        lightClock > 0.35) {
      lastSunRoot.copy(model.root.position);
      const step = 7.2 / shadow.mapSize.x;
      sun.target.position.set(Math.round(lastSunRoot.x / step) * step, lastSunRoot.y,
        Math.round(lastSunRoot.z / step) * step);
      sun.position.copy(FOREST_SUN).add(sun.target.position);
      shadow.needsUpdate = true;
      lightClock = 0;
    }
    effects.tick(dt, renderer.domElement.height, camera.position);
    camera.getWorldDirection(audioDirection);
    log.view(audioDirection, frameMs);
    if (!inspector.hidden) {
      const s = log.rows.at(-1);
      inspector.textContent = [
        '#' + s.run + '   ' + s.t.toFixed(2) + ' s   ' + (relaxed ? s.area : locations.selectedOptions[0]?.text ?? s.area),
        'X ' + s.x.toFixed(2) + '   Y ' + s.y.toFixed(2) + '   Z ' + s.z.toFixed(2),
        (s.keys || '–') + '   Throttle ' + s.gas.toFixed(2) + '   Steering ' + s.steer.toFixed(1) + '°',
        'Heading ' + s.heading.toFixed(1) + '°   Camera ' + log.cameraYaw.toFixed(1) + '°',
        'Forward ' + s.speed.toFixed(2) + '   Right ' + s.lateral.toFixed(2) + ' m/s',
        s.contacts + '/4 tires   Pitch ' + s.pitch.toFixed(1) + '°   ' + log.frameMs + ' ms/frame',
        s.hit.join(', ') || (s.limitedBy ? 'Near ' + s.limitedBy : s.wet ? 'Stream' : ''),
        'ID   RPM    Load  Force  Slip   Surface',
        ...s.wheels.map(w => w.id + Math.round(w.rpm).toString().padStart(6) +
          w.loadN.toFixed(1).padStart(7) + 'N' + w.forceN.toFixed(1).padStart(6) + 'N' +
          Math.round(100*w.slip).toString().padStart(5) + '%   ' +
          (w.material === 'air' ? 'Airborne' : w.material)),
        s.parked ? 'Parking brake engaged' : '',
      ].join('\n');
    }
    audioUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    lastAudioSample = { ...lastSample, splashes: pendingSplash, suspension: pendingImpact,
      servo: Math.max(pendingServo, lastSample.servo) };
    pendingSplash = pendingImpact = pendingServo = 0;
    audio.render(lastAudioSample, model.root.position, camera.position, audioDirection, audioUp);
    if (!relaxed) telemetry(rover);
    flags?.update(progress.next);
    const text = progress.label();
    if (courseText.textContent !== text) courseText.textContent = text;
    if (progress.finished) finishStage();
    document.body.classList.toggle('moving', Math.abs(rover.speed) > 0.09);
    if (graphics.value === 'high') lens(scene, camera, model.root.position);
    else renderer.render(scene, camera);
  }
  function frame(now) {
    frameMs = now - (nowPrevious ?? now);
    log.frameMs = Math.round(frameMs);
    const dt = THREE.MathUtils.clamp(frameMs / 1000, 0, 0.16);
    nowPrevious = now;
    if (!isReset && !parameters.has('capture')) {
      accumulator += dt;
      while (accumulator >= STEP) {
        simulationStep(finishCard.open ? { brake: true } : controls());
        accumulator -= STEP;
      }
      const { x, y, z } = rover.current.p;
      const { minX, maxX, minZ, maxZ } = terrainInfo.bounds;
      if (x < minX - 0.35 || x > maxX + 0.35 || z < minZ - 0.35 || z > maxZ + 0.35 || y < -0.65) {
        log.record(rover, {}, heldKeys(), 'outside-map');
        reset(undefined, 'auto-reset', true);
      }
      draw(accumulator / STEP, dt);
    }
    requestAnimationFrame(frame);
  }
  draw(1, 0);
  document.body.dataset.ready = 'true';
  message.hidden = true;
  requestAnimationFrame(frame);
}

start().catch(error => {
  console.error(error);
  message.textContent = 'The prototype could not load. ' + error.message;
  document.body.dataset.ready = 'error';
});


