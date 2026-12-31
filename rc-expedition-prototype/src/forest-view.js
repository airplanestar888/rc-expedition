
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { growForest } from './forest-foliage.js';
import { createAtmosphere } from './forest-atmosphere.js';
import { creekReflection } from './creek-reflection.js';
import { buildForestMeshes, scatterForest } from './forest-geometry.js';
import { createBackdrop } from './forest-backdrop.js';
import { creekDepth } from './creek-depth.js';
import { addDeckContactShadows, createContactField, createForestMaterial, createStreamMaterial } from './forest-materials.js';
import { CHALLENGE_CLEARING } from './trail-layout.js';

async function loadTextureSet(path, anisotropy) {
  const loader = new THREE.TextureLoader();
  const packs = await Promise.all(['soil', 'litter', 'mud', 'stone', 'bark'].map(async kind => {
    const [color, detail] = await Promise.all([
      loader.loadAsync(path + kind + '-color.webp'),
      loader.loadAsync(path + kind + '-detail.webp'),
    ]);
    color.colorSpace = THREE.SRGBColorSpace;
    for (const texture of [color, detail]) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = anisotropy;
    }
    return [kind, { color, detail }];
  }));
  return Object.fromEntries(packs);
}

export async function createForestView({ renderer, scene, asset, terrain, terrainInfo, bridge, software, path }) {
  const [textures, panorama] = await Promise.all([
    loadTextureSet(path, Math.min(software ? 2 : 8, renderer.capabilities.getMaxAnisotropy())),
    new HDRLoader().loadAsync(path + 'forest-light.hdr'),
  ]);
  panorama.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = panorama;
  scene.environmentRotation.y = 1.25;
  scene.environmentIntensity = 0.57;
  scene.background = panorama;
  scene.backgroundRotation.y = 2.04;
  scene.backgroundIntensity = 1.55;
  scene.backgroundBlurriness = 0.018;
  scene.fog = new THREE.Fog('#626c54', 13, 41);
  const contact = createContactField();
  const mud = terrainInfo.routeDistance ? mudImprints() : null;
  if (mud) contact.imprints = { value: mud.texture };
  const waveClock = { value: 0 };
  const ripples = { value: Array.from({ length: 12 }, () => new THREE.Vector4()) };
  const reflection = { projection: { value: new THREE.Matrix4() }, texture: { value: null }, ready: { value: 0 } };
  const hasCreek = terrainInfo.waterStations.length > 0;
  const creek = hasCreek ? creekDepth(terrain, terrainInfo) : null;
  const materials = {
    ground: createForestMaterial('ground', textures, contact, creek, terrainInfo.challenge ? CHALLENGE_CLEARING : null, Boolean(terrainInfo.routeDistance)),
    stone: createForestMaterial('stone', textures, contact),
    bark: createForestMaterial('bark', textures, contact),
    water: hasCreek ? createStreamMaterial(waveClock, reflection, ripples, creek) : null,
  };
  const { visual, trunks, stream } = buildForestMeshes(asset, terrainInfo, materials);
  visual.add(bridge);
  if (terrainInfo.routeDistance) bridge.children[0].material.userData.soil = textures.soil.color;
  addDeckContactShadows(bridge.children[0].material, contact, Boolean(terrain.trailMask));
  // Continue the treeline beyond the edge of the playable mesh. Keep it
  // out of physics, the reflection pass and the dynamic shadow atlas.
  let backdrop = null;
  if (terrain.trailMask) {
    backdrop = createBackdrop({ terrain, info: terrainInfo, trunks, barkMap: textures.bark.color, groundMaterial: materials.ground });
    scene.add(backdrop.group);
    scene.background = null;
  }
  if (stream) creekReflection(visual, stream, terrainInfo, reflection, software);
  const decoration = scatterForest(terrain, terrainInfo, trunks, materials.stone);
  visual.add(decoration.group);
  scene.add(visual);
  const foliage = await growForest({ visual, terrain, trunks, path, bark: materials.bark, software, outer: backdrop?.plants });
  const atmosphere = createAtmosphere(scene, terrain);

  const position = new THREE.Vector3();
  function update(model, rover, dt, camera) {
    waveClock.value += dt;
    foliage.update(dt, camera.position, model.root.position);
    atmosphere.update(dt);
    for (let i = 0; i < model.wheels.length; i++) {
      model.wheels[i].getWorldPosition(position);
      contact.tires.value[i].set(position.x, position.y - rover.info.wheelRadius, position.z,
        rover.current.wheels[i].contact ? 1 : 0);
    }
    mud?.stamp(contact.tires.value, dt);
    contact.body.value.set(model.root.position.x, model.root.position.y + 0.02, model.root.position.z, 1);
  }
  return {
    update, ripples, leaves: decoration.leaves, twigs: decoration.twigs,
    plants: foliage.counts, shafts: atmosphere.shafts, lightWells: atmosphere.probes,
    activePlants: foliage.active, activeShafts: () => atmosphere.probes.filter(p => p.mesh.visible).length,
  };
}


// A small local pressure map lets clay retain wheel paths after contact.
function mudImprints() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillRect(0,0,256,256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const last = [];
  let remaining = 0;
  function stamp(wheels, dt) {
    let dirty = remaining > 0;
    if (dirty) {
      remaining -= dt;
      ctx.fillStyle = remaining <= 0 ? 'black' : 'rgba(0,0,0,' + (1-Math.exp(-dt*.6)) + ')';
      ctx.fillRect(0,0,256,256);
    }
    wheels.forEach(({x,z,w}, i) => {
      const u=128+(x+3)*100, v=128+(z-.2)*100;
      if (!w || u<0 || u>256 || v<0 || v>256) { last[i]=null; return; }
      const prev=last[i];
      ctx.lineCap='round';
      ctx.beginPath();
      if (prev && Math.hypot(prev.u-u,prev.v-v)<40) ctx.moveTo(prev.u,prev.v);
      else ctx.moveTo(u,v);
      ctx.lineTo(u+.01,v);
      for (const [width,color] of [[8,'#505050'],[5,'white']]) {
        ctx.lineWidth=width;
        ctx.strokeStyle=color;
        ctx.stroke();
      }
      last[i]={u,v};
      dirty=true;
      remaining=5;
    });
    if (dirty) texture.needsUpdate=true;
  }
  return {texture,stamp};
}
