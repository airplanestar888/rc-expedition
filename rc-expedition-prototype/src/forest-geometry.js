
import * as THREE from 'three';
import { hikingTrailMask, rockClimbCenter } from './trail-layout.js';

const smooth = THREE.MathUtils.smoothstep;
const point = new THREE.Vector3();
const down = new THREE.Vector3(0, -1, 0);

function classify(obj) {
  for (let node = obj; node; node = node.parent) {
    // The exporter splits each object by material. Rejoin those pieces here,
    // otherwise every piece is rounded alone and the trunks open at the seams.
    const name = node.name.replace(/_Geometry(_\d+)?$/, '');
    if (name === 'Terrain_Study_Section') return { name, group: 'section' };
    if (name.startsWith('Terrain_')) return { name, group: 'ground' };
    if (name === 'Obstacle_Mud_Basin') return { name, group: 'ground' };
    if (name === 'Water_Stream_Surface') return { name, group: 'water' };
    if (name === 'Water_Riffle_Accents') return { name, group: 'riffle' };
    if (name.startsWith('Forest_Proxy_Rock_')) return { name, group: 'stone' };
    if (name.startsWith('Forest_Proxy_') || /Root_Fan|Exposed_Root|Branch|Windfall|Fallen_Limb/.test(name)) {
      return { name, group: 'bark' };
    }
    if (name.startsWith('Obstacle_')) return { name, group: 'stone' };
  }
  return null;
}

export function separateVisualMeshes(asset) {
  const parts = new Map();
  asset.updateMatrixWorld(true);
  asset.traverse(mesh => {
    if (!mesh.isMesh) return;
    const kind = classify(mesh);
    if (!kind) return;
    if (!parts.has(kind.name)) parts.set(kind.name, { ...kind, meshes: [] });
    parts.get(kind.name).meshes.push(mesh);
  });
  return [...parts.values()];
}

function meshData(meshes) {
  const pos = [];
  const color = [];
  const triangles = [];
  const lookup = new Map();
  for (const mesh of meshes) {
    const attr = mesh.geometry.getAttribute('position');
    const tint = mesh.geometry.getAttribute('color');
    const index = mesh.geometry.index;
    const remap = [];
    for (let i = 0; i < attr.count; i++) {
      point.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld);
      const key = [point.x, point.y, point.z].map(v => Math.round(v * 1e5)).join('/');
      if (!lookup.has(key)) {
        lookup.set(key, pos.length / 3);
        pos.push(point.x, point.y, point.z);
        color.push(tint ? (tint.getX(i) + tint.getY(i)) * 0.5 : 0.14);
      }
      remap.push(lookup.get(key));
    }
    for (let i = 0; i < (index?.count ?? remap.length); i += 3) {
      const a = remap[index?.getX(i) ?? i];
      const b = remap[index?.getX(i + 1) ?? (i + 1)];
      const c = remap[index?.getX(i + 2) ?? (i + 2)];
      if (a !== b && b !== c && c !== a) triangles.push(a, b, c);
    }
  }
  return { pos, color, triangles };
}

function geometry(data, field) {
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(data.pos, 3));
  if (field) out.setAttribute('forestData', new THREE.Float32BufferAttribute(field, 4));
  out.setIndex(data.triangles);
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

function hash(x, y) {
  const n = Math.sin(x * 23.741 + y * 19.827) * 9472.23;
  return n - Math.floor(n);
}

function shoreFields(info, x, z) {
  const rows = info.waterStations;
  if (!rows.length) return { edge: Infinity, wet: 0 };
  let i = 1;
  while (i < rows.length - 1 && rows[i][0] < x) i++;
  const a = rows[i - 1];
  const b = rows[i];
  const t = THREE.MathUtils.clamp((x - a[0]) / (b[0] - a[0]), 0, 1);
  const near = THREE.MathUtils.lerp(a[1], b[1], t);
  const far = THREE.MathUtils.lerp(a[2], b[2], t);
  const edge = Math.max(near - z, z - far, rows[0][0] - x, x - rows.at(-1)[0]);
  return { edge, wet: 1 - smooth(edge, 0.0, 0.95) };
}

function findTrunks(parts) {
  return parts.filter(p => p.name.startsWith('Forest_Proxy_')).map(part => {
    const data = meshData(part.meshes);
    const box = new THREE.Box3();
    for (let j = 0; j < data.pos.length; j += 3) {
      point.fromArray(data.pos, j);
      box.expandByPoint(point);
    }
    // The lower ring locates the main trunk even if the top is leaning.
    let x = 0;
    let z = 0;
    let n = 0;
    for (let j = 0; j < data.pos.length; j += 3) {
      if (data.pos[j + 1] > box.min.y + Math.min(0.46, (box.max.y - box.min.y) * 0.35)) continue;
      x += data.pos[j];
      z += data.pos[j + 2];
      n++;
    }
    x /= n;
    z /= n;
    let radius = 0;
    for (let j = 0; j < data.pos.length; j += 3) {
      if (data.pos[j + 1] < box.min.y + 0.48) {
        radius = Math.max(radius, Math.hypot(data.pos[j] - x, data.pos[j + 2] - z));
      }
    }
    return { x, z, radius: Math.min(radius, 0.79), bottom: box.min.y, top: box.max.y };
  });
}

function createGround(parts, info, trunks) {
  const data = meshData(parts.flatMap(part => part.meshes));
  const field = [];
  for (let i = 0; i < data.pos.length; i += 3) {
    const x = data.pos[i];
    const z = data.pos[i + 2];
    // Thin, uneven soil lips lap over the wood at both landings.
    // Only the visible surface rises, leaving the tire collision mesh smooth.
    if (info.routeDistance) {
      const side = Math.abs(x - 4), inset = 2.9 - Math.abs(z - 4.5);
      const bank = (1 - smooth(side, 1.02, 1.23)) * (1 - smooth(Math.abs(inset), .04, .32));
      const shoulder = smooth(side, .55, .94);
      data.pos[i+1] += bank * (.002 + .007 * hash(x,z) + .020 * shoulder);
    }
    const path = info.trailMask ? info.trailMask(x, z) : Math.max(smooth(data.color[i / 3], 0.109, 0.208), hikingTrailMask(x, z) * 0.9,
      info.routeDistance ? 0.9 * (1 - smooth(info.routeDistance(x, z) + 0.04 * Math.sin(x * 9 + z * 7), 0.22, 0.46)) : 0);
    const { edge, wet } = shoreFields(info, x, z);
    let occlusion = 1;
    for (const tree of trunks) {
      const d = Math.hypot(x - tree.x, z - tree.z);
      occlusion = Math.min(occlusion, 0.67 + 0.33 * smooth(d, tree.radius * 0.65, tree.radius + 0.44));
    }
    const inBed = 1 - smooth(edge, -0.026, 0.08);
    const mud = info.mudMask?.(x, z) ?? 0;
    field.push(path, Math.max(wet, mud), occlusion, Math.max(inBed, mud));
  }
  return geometry(data, field);
}

function labelIslands(data) {
  const parent = Array.from({ length: data.pos.length / 3 }, (_, i) => i);
  function find(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < data.triangles.length; i += 3) {
    const id = find(data.triangles[i]);
    parent[find(data.triangles[i + 1])] = id;
    parent[find(data.triangles[i + 2])] = id;
  }
  const extents = new Map();
  for (let i = 0; i < parent.length; i++) {
    const root = find(i);
    parent[i] = root;
    if (!extents.has(root)) extents.set(root, new THREE.Box3());
    extents.get(root).expandByPoint(point.fromArray(data.pos, i * 3));
  }
  return { parent, extents };
}

// Exported roots are capped tubes. Make their render faces consistent at
// the welded seams before calculating shading normals.
function outwardTube(data) {
  const { pos, triangles } = data;
  const links = Array.from({ length: triangles.length / 3 }, () => []);
  const seen = new Map();
  for (let face = 0; face < links.length; face++) {
    for (let j = 0; j < 3; j++) {
      const a = triangles[face * 3 + j], b = triangles[face * 3 + (j + 1) % 3];
      const key = Math.min(a, b) + '/' + Math.max(a, b);
      const first = seen.get(key);
      if (!first) seen.set(key, { face, direction: a < b });
      else {
        const flip = first.direction === (a < b);
        links[face].push([first.face, flip]);
        links[first.face].push([face, flip]);
      }
    }
  }
  const sign = new Int8Array(links.length);
  for (let start = 0; start < links.length; start++) {
    if (sign[start]) continue;
    sign[start] = 1;
    const component = [start];
    let volume = 0;
    for (let k = 0; k < component.length; k++) {
      const face = component[k];
      const a = triangles[face * 3] * 3, b = triangles[face * 3 + 1] * 3, c = triangles[face * 3 + 2] * 3;
      volume += sign[face] * (
        pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) -
        pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) +
        pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c])
      );
      for (const [neighbor, flip] of links[face]) {
        if (sign[neighbor]) continue;
        sign[neighbor] = flip ? -sign[face] : sign[face];
        component.push(neighbor);
      }
    }
    for (const face of component) {
      if (sign[face] * (volume < 0 ? -1 : 1) > 0) continue;
      const b = face * 3 + 1, c = b + 1;
      [triangles[b], triangles[c]] = [triangles[c], triangles[b]];
    }
  }
}

// Round larger silhouettes by moving only render vertices. Small cobbles
// keep their original triangle budget and use the same textured shading.
function softenShell(part) {
  const data = meshData(part.meshes);
  const bark = part.group === 'bark';
  const trunk = part.name.startsWith('Forest_Proxy_');
  if (bark && !trunk) outwardTube(data);
  const { parent, extents } = labelIslands(data);
  const insert = new Set();
  const vertexCount = data.pos.length / 3;
  const field = [];
  const extent = new THREE.Vector3();
  const midpoint = new THREE.Vector3();
  for (const [id, box] of extents) {
    box.getSize(extent);
    if (bark || Math.max(extent.x, extent.z) > 0.22) insert.add(id);
  }

  for (let i = 0; i < vertexCount; i++) {
    const box = extents.get(parent[i]);
    box.getCenter(midpoint);
    point.fromArray(data.pos, i * 3);
    const h = smooth(point.y, box.min.y, Math.max(box.max.y, box.min.y + 0.003));
    const seed = hash(midpoint.x, midpoint.z);
    if (trunk && point.y > box.min.y + 0.13) {
      const angle = Math.atan2(point.z - midpoint.z, point.x - midpoint.x);
      const ripple = 0.017 * Math.sin(angle * 8.0 + h * 5.7 + seed) + 0.007 * Math.sin(point.y * 4.45 + angle * 4.0);
      point.x += Math.cos(angle) * ripple;
      point.z += Math.sin(angle) * ripple;
      point.toArray(data.pos, i * 3);
    }
    // Sink the cut foot of a stump so it never shows above sloping ground.
    if (part.name.includes('Stump_') && point.y < box.min.y + 0.05) data.pos[i * 3 + 1] -= 0.32;
    const rootGrain = trunk ? 1 : (box.max.x - box.min.x > box.max.z - box.min.z ? 0 : 0.33);
    field.push(seed, h, THREE.MathUtils.lerp(0.66, 1.0, smooth(h, 0.0, 0.44)), rootGrain);
  }

  const edgeOpposites = new Map();
  const key = (a, b) => Math.min(a, b) + '/' + Math.max(a, b);
  for (let i = 0; i < data.triangles.length; i += 3) {
    const a = data.triangles[i], b = data.triangles[i + 1], c = data.triangles[i + 2];
    if (!insert.has(parent[a])) continue;
    for (const [u, v, other] of [[a, b, c], [b, c, a], [c, a, b]]) {
      const id = key(u, v);
      if (!edgeOpposites.has(id)) edgeOpposites.set(id, [other, -1, -1]);
      else edgeOpposites.get(id)[1] = other;
    }
  }
  const aPos = new THREE.Vector3();
  const bPos = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const opposite = new THREE.Vector3();
  const mid = (a, b) => {
    const edge = edgeOpposites.get(key(a, b));
    if (edge[2] >= 0) return edge[2];
    const position = aPos.fromArray(data.pos, a * 3).lerp(bPos.fromArray(data.pos, b * 3), 0.5);
    if (edge[1] >= 0) {
      delta.fromArray(data.pos, edge[0] * 3).lerp(opposite.fromArray(data.pos, edge[1] * 3), 0.5);
      delta.sub(position).multiplyScalar(0.13);
      delta.clampLength(0, trunk ? 0.027 : 0.009);
      position.add(delta);
    }
    edge[2] = data.pos.length / 3;
    data.pos.push(position.x, position.y, position.z);
    for (let k = 0; k < 4; k++) field.push((field[a * 4 + k] + field[b * 4 + k]) * 0.5);
    return edge[2];
  };
  const indices = [];
  for (let j = 0; j < data.triangles.length; j += 3) {
    const a = data.triangles[j], b = data.triangles[j + 1], c = data.triangles[j + 2];
    if (!insert.has(parent[a])) {
      indices.push(a, b, c);
      continue;
    }
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    indices.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  data.triangles = indices;
  return { data, field };
}

function batchShells(parts) {
  const data = { pos: [], triangles: [] };
  const field = [];
  for (const part of parts) {
    const shell = softenShell(part);
    const offset = data.pos.length / 3;
    for (const v of shell.data.pos) data.pos.push(v);
    for (const i of shell.data.triangles) data.triangles.push(i + offset);
    for (const v of shell.field) field.push(v);
  }
  return geometry(data, field);
}

// Cull render tiles independently. Copy the already-smoothed normals across
// tile boundaries so the mask and lighting stay continuous.
function tile(source, size) {
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  const field = source.getAttribute('forestData');
  const tiles = new Map();
  const indices = source.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    const x = (position.getX(a) + position.getX(b) + position.getX(c)) / 3;
    const z = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3;
    const key = Math.floor(x / size) + ',' + Math.floor(z / size);
    if (!tiles.has(key)) tiles.set(key, { lookup: new Map(), pos: [], nor: [], data: [], idx: [] });
    const area = tiles.get(key);
    for (const id of [a, b, c]) {
      if (!area.lookup.has(id)) {
        area.lookup.set(id, area.pos.length / 3);
        area.pos.push(position.getX(id), position.getY(id), position.getZ(id));
        area.nor.push(normal.getX(id), normal.getY(id), normal.getZ(id));
        area.data.push(field.getX(id), field.getY(id), field.getZ(id), field.getW(id));
      }
      area.idx.push(area.lookup.get(id));
    }
  }
  return [...tiles.values()].map(({ pos, nor, data, idx }) => {
    const part = new THREE.BufferGeometry();
    part.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    part.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    part.setAttribute('forestData', new THREE.Float32BufferAttribute(data, 4));
    part.setIndex(idx);
    part.computeBoundingSphere();
    return part;
  });
}

export function buildForestMeshes(asset, info, materials) {
  const parts = separateVisualMeshes(asset);
  const trunks = findTrunks(parts);
  const visual = new THREE.Group();
  visual.name = 'Forest render surfaces';
  const byKind = kind => parts.filter(part => part.group === kind);
  function insert(name, geometry, material, shadow) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    visual.add(mesh);
    return mesh;
  }
  for (const [name, source, material, size, shadow] of [
    ['Worn soil and banks', createGround(byKind('ground'), info, trunks), materials.ground, 3.1, false],
    ['Rounded mossy stones', batchShells(byKind('stone')), materials.stone, 3.7, true],
    ['Trunks, roots and windfall', batchShells(byKind('bark')), materials.bark, 4.2, true],
  ]) {
    tile(source, size).forEach((geometry, index) => insert(name + ' ' + (index + 1), geometry, material, shadow));
    source.dispose();
  }
  const creek = byKind('water').flatMap(part => part.meshes);
  const stream = creek.length ? insert('Creek surface', geometry(meshData(creek)), materials.water, false) : null;
  if (stream) stream.renderOrder = 3;
  const section = byKind('section').flatMap(part => part.meshes);
  if (section.length) insert('Cutaway boundary', geometry(meshData(section)), section[0].material, true);
  return { visual, trunks, stream };
}

function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}

function leafGeometry(long) {
  const pos = [];
  const colours = [];
  const indices = [];
  const rows = long ? 7 : 6;
  for (let j = 0; j < rows; j++) {
    const t = j / (rows - 1);
    const wave = Math.sin(t * Math.PI);
    const width = Math.max(0.012, wave * (long ? 0.29 : 0.47));
    const curl = t * t * 0.116 - t * 0.10;
    for (let col = -1; col <= 1; col++) {
      pos.push(width * col * (1 + 0.07 * Math.sin(j * 2.7 * col)), curl + (col === 0 ? 0.037 * wave : 0), t - 0.47);
      const v = col === 0 ? 0.93 : 0.59 + Math.sin(t * 13.0 + col) * 0.14;
      colours.push(v, v * (col === 0 ? 0.94 : 0.83), v * 0.76);
    }
    if (j) {
      const i = (j - 1) * 3;
      for (let k = 0; k < 2; k++) indices.push(i + k, i + k + 3, i + k + 1, i + k + 1, i + k + 3, i + k + 4);
    }
  }
  const shape = geometry({ pos, triangles: indices });
  shape.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  return shape;
}

export function scatterForest(terrain, info, trunks, stoneMaterial) {
  const group = new THREE.Group();
  group.name = 'Instanced woodland litter';
  const rng = random(246773);
  const leafMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.81, vertexColors: true, side: THREE.DoubleSide,
  });
  const capacity = 910;
  const leaves = [false, true].map(long => new THREE.InstancedMesh(leafGeometry(long), leafMaterial, capacity));
  const twigs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.003, 0.006, 1, 6),
    new THREE.MeshStandardMaterial({ color: '#6a5033', roughness: 0.85 }), 85);
  const palettes = ['#b18b56', '#86653f', '#5a4731', '#90714e', '#a97438', '#574a27', '#c29252', '#697045'];
  const counts = [0, 0];
  const dummy = new THREE.Object3D();
  const axis = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3();
  const yaw = new THREE.Quaternion();
  const color = new THREE.Color();
  let twigCount = 0;
  for (let i = 0; i < 2330; i++) {
    const near = i % 4 !== 0;
    const x = info.routeDistance ? rng()*24-12 : near ? -4.1 + rng() * 7.9 : -5.9 + rng() * 11.8;
    const z = info.routeDistance ? rng()*20-10 : near ? -3.1 + rng() * 7.8 : -6.7 + rng() * 11.9;
    const shore = shoreFields(info, x, z);
    if (shore.edge < -0.024 || trunks.some(t => Math.hypot(x - t.x, z - t.z) < t.radius * 0.88)) continue;
    const hit = terrain.cast({ x, y: 3.5, z }, down, 4);
    if (!hit || hit.normal.y < 0.55 || hit.timeOfImpact < 0.8) continue;
    normal.copy(hit.normal).normalize();
    const y = 3.5 - hit.timeOfImpact;
    const atTrail = Math.abs(x - (-1.59 - 0.34 * z));
    if (info.routeDistance && info.trailMask(x, z) > 0.58) continue;
    if (info.trailMask ? info.trailMask(x, z) > 0.5 && rng() < 0.82 : atTrail < 0.65 && rng() < 0.34) continue;
    const variant = rng() > 0.49 ? 1 : 0;
    if (counts[variant] >= capacity) continue;
    dummy.position.set(x, y + 0.0025, z);
    dummy.quaternion.setFromUnitVectors(axis, normal).multiply(yaw.setFromAxisAngle(axis, rng() * Math.PI * 2));
    const size = 0.027 + rng() * rng() * 0.078;
    dummy.scale.set(size * (0.76 + rng() * 0.35), size, size);
    dummy.updateMatrix();
    const leaf = leaves[variant];
    leaf.setMatrixAt(counts[variant], dummy.matrix);
    color.set(palettes[Math.floor(rng() * palettes.length)]);
    leaf.setColorAt(counts[variant]++, color);
    if (i % 19 === 0 && twigCount < twigs.count) {
      dummy.position.y = y + 0.004;
      dummy.rotateX(Math.PI * 0.5);
      dummy.scale.setScalar(1.0);
      dummy.scale.y = 0.067 + rng() * 0.16;
      dummy.updateMatrix();
      twigs.setMatrixAt(twigCount++, dummy.matrix);
    }
  }
  for (let k = 0; k < leaves.length; k++) {
    leaves[k].count = counts[k];
    leaves[k].receiveShadow = true;
    group.add(leaves[k]);
  }
  twigs.count = twigCount;
  twigs.receiveShadow = true;
  group.add(twigs);
  if (info.challenge) {
    const chips = new THREE.IcosahedronGeometry(1, 1);
    const field = Array.from({ length: chips.attributes.position.count }, () => [0.55, 0, 0.91, 0]).flat();
    chips.setAttribute('forestData', new THREE.Float32BufferAttribute(field, 4));
    const scree = new THREE.InstancedMesh(chips, stoneMaterial, 132);
    const stoneColors = ['#d4c9ab', '#dad9cf', '#c9d0ba', '#e3d5bc'];
    let count = 0;
    for (let i = 0; i < scree.count; i++) {
      const z = -3.42 + rng() * 1.78;
      const offset = (rng() - 0.5) * 1.48;
      const x = rockClimbCenter(z) + offset;
      const hit = terrain.cast({ x, y: 2.5, z }, down, 2.2);
      if (!hit || hit.normal.y < 0.50 || /Root|Trunk/.test(terrain.solid.get(hit.collider.handle))) continue;
      const size = 0.008 + rng() ** 2 * (Math.abs(offset) < 0.25 ? 0.014 : 0.067);
      dummy.position.set(x, 2.5 - hit.timeOfImpact, z);
      dummy.quaternion.setFromUnitVectors(axis, normal.copy(hit.normal).normalize())
        .multiply(yaw.setFromAxisAngle(axis, rng() * Math.PI * 2));
      dummy.scale.set(size * 1.42, size * 0.42, size);
      dummy.updateMatrix();
      scree.setMatrixAt(count, dummy.matrix);
      scree.setColorAt(count++, color.set(stoneColors[i % stoneColors.length]));
    }
    scree.name = 'Loose stones on the climb';
    scree.count = count;
    scree.receiveShadow = true;
    group.add(scree);
  }
  return { group, leaves: counts[0] + counts[1], twigs: twigCount };
}

