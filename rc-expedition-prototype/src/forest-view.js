
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { growForest } from './forest-foliage.js';
import { createAtmosphere } from './forest-atmosphere.js';
import { creekReflection } from './creek-reflection.js';
import { buildForestMeshes, scatterForest } from './forest-geometry.js';
import { createBackdrop } from './forest-backdrop.js';
import { creekDepth } from './creek-depth.js';
import { createContactField, createForestMaterial, createStreamMaterial } from './forest-materials.js';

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
  const waveClock = { value: 0 };
  const ripples = { value: Array.from({ length: 12 }, () => new THREE.Vector4()) };
  const reflection = { projection: { value: new THREE.Matrix4() }, texture: { value: null }, ready: { value: 0 } };
  const hasCreek = terrainInfo.waterStations.length > 0;
  const creek = hasCreek ? creekDepth(terrain, terrainInfo) : null;
  const materials = {
    ground: createForestMaterial('ground', textures, contact, creek),
    stone: createForestMaterial('stone', textures, contact),
    bark: createForestMaterial('bark', textures, contact),
    water: hasCreek ? createStreamMaterial(waveClock, reflection, ripples, creek) : null,
  };
  const { visual, trunks, stream } = buildForestMeshes(asset, terrainInfo, materials);
  visual.add(bridge);
  // Continue the treeline beyond the edge of the playable mesh. Keep it
  // out of physics, the reflection pass and the dynamic shadow atlas.
  let backdrop = null;
  if (terrain.trailMask) {
    backdrop = createBackdrop({ terrain, info: terrainInfo, trunks, barkMap: textures.bark.color, groundMaterial: materials.ground });
    scene.add(backdrop.group);
    scene.background = null;
    const deck = bridge.children[0].material;
    const timberShader = deck.onBeforeCompile;
    deck.onBeforeCompile = shader => {
      timberShader(shader);
      shader.uniforms.bodyShadow = contact.body;
      shader.vertexShader = 'varying vec3 deckPos;\n' + shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\n deckPos = vec3(0.0);\n vec4 deckPoint = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n deckPoint = instanceMatrix * deckPoint;\n#endif\n deckPos = (modelMatrix * deckPoint).xyz;');
      shader.fragmentShader = 'uniform vec4 bodyShadow; varying vec3 deckPos;\n' +
        shader.fragmentShader.replace('#include <opaque_fragment>', `
          vec3 d = (deckPos - bodyShadow.xyz) / vec3(.17,.15,.24);
          outgoingLight *= 1.0 - 0.93 * exp(-dot(d,d));
          #include <opaque_fragment>`);
    };
  }
  const reflectionQuality = stream ? creekReflection(visual, stream, terrainInfo, reflection, software) : () => {};
  const decoration = scatterForest(terrain, terrainInfo, trunks);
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
    contact.body.value.set(model.root.position.x, model.root.position.y + 0.02, model.root.position.z, 1);
  }
  return {
    update, ripples, leaves: decoration.leaves, twigs: decoration.twigs,
    plants: foliage.counts, shafts: atmosphere.shafts, lightWells: atmosphere.probes,
    activePlants: foliage.active, activeShafts: () => atmosphere.probes.filter(p => p.mesh.visible).length,
    quality(high) { foliage.quality(high); atmosphere.quality(high); reflectionQuality(high); },
  };
}

