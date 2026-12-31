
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
import { timberMaterial, mountFootbridge } from './trail-layout.js';
import { DriveInput, drivingKeys } from './drive-input.js';
import { fitForestLoop, loopSites, loopMask, makeTrailFlags } from './forest-loop.js';
import { createLens } from './cinema.js';
import { mountForestEdge } from './forest-edge.js';
import { buildRoadBridge, createRoad, fitRoad } from './road-track.js';
import { ridgeFinish } from './ridge-finishes.js';
import { wornRubber } from './worn-rubber.js';
import { ControlPractice, COURSES, CourseProgress, makeCourseFlags, routeDistance, STAGES, stageFrom } from './stages.js';
import { finishTruck } from './truck-finish.js';
import { DriveLog } from './drive-log.js';

const mount = document.querySelector('#view');
const message = document.querySelector('#loading');
const loadingStatus = document.querySelector('#loading-status');
const loadingProgress = document.querySelector('#loading-progress');
const locations = document.querySelector('#location');
const resetButton = document.querySelector('#reset');
const soundButton = document.querySelector('#sound');
const volumeControl = document.querySelector('#volume');
const speedText = document.querySelector('#speed');
const surfaceText = document.querySelector('#surface');
const driveMode = document.querySelector('#drive-mode');
const wheelCards = WHEELS.map(label => {
  const card = document.querySelector('[data-wheel="' + label + '"]');
  return { card, value: card.querySelector('.measure'), fill: card.querySelector('.stroke i') };
});
const parameters = new URLSearchParams(location.search);
const stage = stageFrom(parameters);
document.querySelector('#loading-stage').textContent = STAGES.find(entry => entry.id === stage).name;
const relaxed = stage !== 'forest';
const onRoad = stage === 'track';
const courseHUD = document.querySelector('#course');
const courseText = document.querySelector('#course-status');
const courseGuide = document.querySelector('#course-guide');
const input = new DriveInput(!relaxed);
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

function loadingStep(step, text) {
  loadingProgress.value = step;
  loadingStatus.textContent = text;
}

function fitStageShadow(sun, { minX, maxX, minZ, maxZ }) {
  // Cover the playable surfaces and the banks in light space. Keep the
  // projection fixed so the edge of a tree's shadow never follows the RC.
  const direction = FOREST_SUN.clone().normalize();
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize();
  const up = direction.clone().cross(right);
  const centre = sun.target.position.set((minX + maxX) / 2, 1.25, (minZ + maxZ) / 2);
  sun.position.copy(centre).addScaledVector(direction, 28);
  const corners = new THREE.Box2();
  const offset = new THREE.Vector3();
  for (const x of [minX - 0.8, maxX + 0.8]) {
    for (const y of [-0.6, 3.2]) {
      for (const z of [minZ - 0.8, maxZ + 0.8]) {
        offset.set(x, y, z).sub(centre);
        corners.expandByPoint(new THREE.Vector2(offset.dot(right), offset.dot(up)));
      }
    }
  }
  const camera = sun.shadow.camera;
  camera.left = corners.min.x;
  camera.right = corners.max.x;
  camera.bottom = corners.min.y;
  camera.top = corners.max.y;
  camera.near = 0.5;
  camera.far = 48;
  camera.updateProjectionMatrix();
}

async function warmStage(renderer, scene, camera) {
  const target = new THREE.WebGLRenderTarget(256, 160, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
  });
  const culled = [];
  try {
    renderer.setRenderTarget(target);
    await renderer.compileAsync(scene, camera);
    // Upload off-screen forest tiles in this low-resolution pass as well.
    scene.traverseVisible(object => {
      if (object.geometry && object.frustumCulled) {
        culled.push(object);
        object.frustumCulled = false;
      }
    });
    renderer.render(scene, camera);
  } finally {
    for (const object of culled) object.frustumCulled = true;
    renderer.setRenderTarget(null);
    target.dispose();
  }
}

async function waitForStageFrame(gl) {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  gl.flush();
  try {
    let status;
    do {
      await new Promise(requestAnimationFrame);
      status = gl.clientWaitSync(fence, 0, 0);
    } while (status === gl.TIMEOUT_EXPIRED);
    if (status === gl.WAIT_FAILED) throw new Error('The first frame could not be rendered.');
  } finally {
    gl.deleteSync(fence);
  }
}

async function start() {
  const path = import.meta.env.BASE_URL + 'assets/';
  const loader = createLoader();
  const [truck, terrainAsset, vehicleInfo, terrainInfo] = await Promise.all([
    loader.loadAsync(path + 'rc-crawler-v01.glb'),
    loader.loadAsync(path + (onRoad ? 'rc-forest-track-v01.glb' : relaxed ? 'rc-forest-terrain-v01.glb' : 'rc-open-s.glb')),
    json(path + 'vehicle.json'),
    json(path + (onRoad ? 'track.json' : relaxed ? 'terrain.json' : 'open-s.json')),
    RAPIER.init(),
    import('./style.css'),
  ]);
  loadingStep(1, 'Building the forest and loading textures…');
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
  shadow.mapSize.setScalar(Math.min(renderer.capabilities.maxTextureSize, software ? 1536 : 2048));
  shadow.radius = 2.4;
  shadow.autoUpdate = false;
  shadow.normalBias = 0.0035;
  shadow.bias = -0.00013;
  fitStageShadow(sun, terrainInfo.bounds);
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
    terrainAsset.scene.scale.setScalar(.25);
    // Blender linked duplicates share one tire mesh. Keep only the low-poly
    // stack hulls in the asset passed to the physics and terrain builders.
    const tires = terrainAsset.scene.children.filter(node => node.name.startsWith('Used_Tire_'));
    if (tires.length) {
      terrainAsset.scene.updateMatrixWorld(true);
      const barrier = new THREE.InstancedMesh(tires[0].geometry, wornRubber(), tires.length);
      barrier.name = 'Used tire barriers';
      barrier.castShadow = barrier.receiveShadow = true;
      tires.forEach((tire, i) => {
        barrier.setMatrixAt(i, tire.matrixWorld);
        barrier.setColorAt(i, new THREE.Color().setScalar(.78 + .46 * ((i * 37) % 17) / 16));
        tire.removeFromParent();
      });
      scene.add(barrier);
    }
    const main = routeDistance(COURSES.forest);
    const [[x,z], ...route] = COURSES.forest.shortcut;
    const crossing = routeDistance({ start: {x,z}, route });
    terrainInfo.routeDistance = (x,z) => Math.min(main(x,z), crossing(x,z));
    terrainInfo.trailMask = (x, z) => 1 - THREE.MathUtils.smoothstep(
      terrainInfo.routeDistance(x,z) + .046*Math.sin(6*x+4*z) + .04*Math.sin(3*z-x), .81, 1.13);
    terrainInfo.mudMask = (x,z) => 1 - THREE.MathUtils.smoothstep(
      Math.max(Math.abs(x+3), Math.abs(z-.2) - .07*Math.sin(x*6)), .88, 1.18);
  }
  const terrain = mountTerrain(world, terrainAsset.scene, terrainInfo);
  terrain.trailMask = terrainInfo.trailMask;
  terrain.routeDistance = terrainInfo.routeDistance;
  terrain.challenge = terrainInfo.challenge;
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
  const bridge = road ? buildRoadBridge(terrainAsset.scene, road) :
    relaxed ? mountFootbridge(world, terrain, true) : new THREE.Group();
  if (!relaxed) {
    // The ridge has a separate beveled render deck above its plain collider.
    const deck = terrainAsset.scene.getObjectByName(onRoad ? 'Woodland_Footbridge' : 'Ridge_Boards');
    const oak = onRoad ? timberMaterial() : ridgeFinish(true);
    if (onRoad) oak.color.set('#806c54');
    deck.material = oak;
    deck.castShadow = deck.receiveShadow = true;
    bridge.attach(deck);
    if (!onRoad) {
      for (const [name, color] of [['Ridge_Towers', 0xb62913], ['Ridge_Cables', 0x292421], ['Ridge_Caps', 0xc59753], ['Ridge_Fittings', 0x53463c]]) {
        const part = terrainAsset.scene.getObjectByName(name);
        part.material = ridgeFinish(false, color);
        part.castShadow = part.receiveShadow = true;
        bridge.attach(part);
      }
    }
  }
  scene.add(truck.scene);
  const rim = new THREE.DirectionalLight(0xffe1ae, 1.30);
  rim.position.set(-4.5, 1.5, 1.6);
  truck.scene.traverse(node => {
    if (node.isMesh && node.material.name.includes('orange')) node.material.roughness = 0.30;
  });
  const wheelFinishes = finishTruck(truck.scene);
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
  const camera = new THREE.PerspectiveCamera(relaxed ? 49 : 56, 1, 0.023, 66);
  const resize = () => {
    const w = mount.clientWidth;
    const h = mount.clientHeight;
    if (w === 0 || h === 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  renderer.setPixelRatio(Math.min(software ? 1 : 1.5, devicePixelRatio));
  new ResizeObserver(resize).observe(mount);
  resize();

  const rover = new Rover(world, terrain, vehicleInfo, { relaxed });
  const model = new RoverModel(truck.scene, vehicleInfo, rover, wheelFinishes);
  const chase = new ChaseCamera(camera, terrain);
  const course = COURSES[stage];
  const progress = onRoad ? new ControlPractice() : new CourseProgress(course.gates);
  const flags = course ? makeCourseFlags(terrain, course) : null;
  if (flags) scene.add(flags.group);
  courseHUD.hidden = false;
  const sites = road ? road.sites : relaxed ? loopSites : {
    start: COURSES.forest.start,
    rocks: { x: -.5, z: -9, yaw: Math.PI / 2 },
    mud: { x: -5, z: .4, yaw: 1.67 },
    fork: { x: -.95, z: 0, yaw: 1.12 },
    ford: { x: 8.8, z: 1.98, yaw: 0 },
    bridge: { x: 4, z: .73, yaw: 0 },
    hill: { x: 1, z: 8.7, yaw: -1.67 },
    downhill: { x: -5.7, z: 5.85, yaw: -1.68 },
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
  const lastShadowPosition = new THREE.Vector3(Infinity, Infinity, Infinity);
  const lastShadowRotation = new THREE.Quaternion();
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
    model.updateTireFinish(STEP);
    if (onRoad) progress.step(command, rover.speed, STEP);
    else progress.step(rover.current.p, STEP, !!command.throttle);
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
    ? 'Next: ' + following.name + '. ' + following.note : 'Open S complete. All three checkpoints cleared.';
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
    time.textContent = progress.timed ? progress.time.toFixed(1) + ' s' : '';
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
    model.resetTireFinish();
    if (onRoad) progress.reset();
    else if (respawn) progress.resume();
    else progress.reset(course.from[name] ?? 1, stage === 'forest' && (name === 'start' || !sites[name]));
    accumulator = 0;
    reactionSteps = 0;
    signals.reset(rover);
    lastSample = signals.update(rover, { brake: true }, STEP * 3);
    lastSample.suspension = 0;
    pendingSplash = pendingImpact = pendingServo = 0;
    effects.reset();
    shadow.needsUpdate = true;
    model.sync(1);
    chase.update(model.root, 0, true, cameraContext());
    telemetry(rover);
    log.begin(name,rover,reason);
    isReset = false;
  }

  window.addEventListener('keydown', event => {
    if (document.body.dataset.ready !== 'true') return;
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
      course: () => ({ next: progress.next, finished: progress.finished, label: progress.label(), guide: guide() }),
      place: (site, next) => {
        rover.settle(site);
        model.resetTireFinish();
        progress.next = next;
        progress.resume?.();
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
        visuals: model.wheels.map((o, i) => ({
          position: o.position.toArray(), rotation: o.quaternion.toArray(),
          dust: model.tireFinishes[i].x, wetness: model.tireFinishes[i].y, clay: model.tireFinishes[i].z,
        })) }),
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
  function guide() {
    return onRoad ? progress.guide() : course.guides[progress.next] ?? '';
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
    const shadowInterval = software ? 0.16 : 0.09;
    const vehicleMoved = lastShadowPosition.distanceToSquared(model.root.position) > 0.0012 ||
      Math.abs(lastShadowRotation.dot(model.root.quaternion)) < 0.9999;
    if (shadow.needsUpdate || (lightClock >= shadowInterval && vehicleMoved)) {
      lastShadowPosition.copy(model.root.position);
      lastShadowRotation.copy(model.root.quaternion);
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
    const instruction = guide();
    if (courseGuide.textContent !== instruction) courseGuide.textContent = instruction;
    if (progress.finished) finishStage();
    document.body.classList.toggle('moving', Math.abs(rover.speed) > 0.09);
    lens(scene, camera, model.root.position);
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
  loadingStep(2, 'Preparing tree geometry and shaders…');
  await new Promise(requestAnimationFrame);
  await warmStage(renderer, scene, camera);
  loadingStep(3, 'Rendering the first frame and shadows…');
  await new Promise(requestAnimationFrame);
  draw(1, 0);
  await waitForStageFrame(gl);
  loadingProgress.value = loadingProgress.max;
  document.body.dataset.ready = 'true';
  message.hidden = true;
  requestAnimationFrame(frame);
}

start().catch(error => {
  console.error(error);
  loadingProgress.hidden = true;
  loadingStatus.textContent = 'The stage could not load. ' + error.message;
  document.body.dataset.ready = 'error';
});


