import * as THREE from 'three';
import { timberMaterial } from './trail-layout.js';
import { makeRoadLine, makeSigns } from './trail-signs.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const BOARDS = { plank: 0x877052, pale: 0x9a8262, mid: 0x75604a, frame: 0x5c4b39, rails: 0x6b5742 };

// Forest Track V01: a point-to-point road measured along its exported centre line.
export function createRoad(info) {
  const line = info.centerline;
  const along = [0];
  for (let i = 1; i < line.length; i++) {
    along.push(along[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][2] - line[i - 1][2]));
  }
  function nearest(x, z) {
    let distance = Infinity, station = 0;
    for (let i = 1; i < line.length; i++) {
      const [ax, , az] = line[i - 1], [bx, , bz] = line[i];
      const dx = bx - ax, dz = bz - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
      if (d < distance) { distance = d; station = lerp(along[i - 1], along[i], t); }
    }
    return { distance, station };
  }
  function at(station) {
    let i = 1;
    while (i < line.length - 1 && along[i] < station) i++;
    const a = line[i - 1], b = line[i];
    const t = clamp((station - along[i - 1]) / (along[i] - along[i - 1]), 0, 1);
    return { x: lerp(a[0], b[0], t), z: lerp(a[2], b[2], t), yaw: Math.atan2(b[0] - a[0], b[2] - a[2]) };
  }
  const gates = info.gates.map(gate => {
    const { station } = nearest(gate.x, gate.z);
    const { yaw } = at(station);
    return { ...gate, station, dx: Math.sin(yaw), dz: Math.cos(yaw) };
  });
  const from = site => {
    const { station } = nearest(site.x, site.z);
    const next = gates.findIndex(gate => gate.station > station + 0.02);
    return next < 0 ? gates.length : next;
  };
  const [start, one, two, three, , five, finish] = gates.map(gate => gate.station);
  const bridge = [one + 0.45, one + 1.93];
  const mud = [three + 1.63, three + 3.03];
  const distance = (x, z) => nearest(x, z).distance;
  return {
    nearest, at, distance, gates, from, length: along.at(-1),
    sites: {
      start: at(start + 0.38), bridge: at(one - 0.35), bend: at(two), mud: at(three + 0.5), hairpin: at(five),
    },
    mask(x, z) {
      const variation = 0.03 * Math.sin(x * 8 + z * 7) + 0.02 * Math.sin(z * 13 - x * 11);
      return 1 - smoothstep(distance(x, z) + variation, 0.40, 0.60);
    },
    mudMask(x, z) {
      const { distance: d, station } = nearest(x, z);
      const edge = 0.05 * Math.sin(x * 11 + z * 7);
      return (1 - smoothstep(d + edge, 0.22, 0.40)) * smoothstep(station + edge, mud[0], mud[0] + 0.3) *
        (1 - smoothstep(station + edge, mud[1] - 0.3, mud[1]));
    },
    area(x, z) {
      const { distance: d, station } = nearest(x, z);
      if (d > 0.6) return 'Off road';
      if (station > bridge[0] && station < bridge[1]) return 'Bridge';
      if (station > mud[0] && station < mud[1]) return 'Mud';
      if (station > finish) return 'Finish';
      const passed = gates.filter(gate => gate.station <= station).length - 1;
      return passed < 1 ? 'Start' : 'Checkpoint ' + passed;
    },
    // Follow the cut corners of the terrain so the fence always has ground.
    fence() {
      const { minX, maxX, minZ, maxZ } = info.bounds;
      const [x0, x1, z0, z1] = [minX + 0.28, maxX - 0.28, minZ + 0.28, maxZ - 0.28], cut = 0.5;
      return [[x0 + cut, z0], [x1 - cut, z0], [x1, z0 + cut], [x1, z1 - cut],
        [x1 - cut, z1], [x0 + cut, z1], [x0, z1 - cut], [x0, z0 + cut]];
    },
  };
}

// The Blender trunks stop at about two metres, below the top of the chase view.
// Stretch them before the render and collision meshes are built.
export function fitRoad(asset) {
  asset.updateMatrixWorld(true);
  const point = new THREE.Vector3(), inverse = new THREE.Matrix4();
  const bases = new Map();
  asset.traverse(mesh => {
    if (!mesh.isMesh) return;
    let owner = mesh;
    while (owner && !/^Forest_Proxy_Trunk_\d+$/.test(owner.name)) owner = owner.parent;
    if (!owner) return;
    if (!bases.has(owner)) bases.set(owner, new THREE.Box3().setFromObject(owner, true).min.y);
    const base = bases.get(owner);
    const source = mesh.geometry.attributes.position;
    const position = new Float32Array(source.count * 3);
    inverse.copy(mesh.matrixWorld).invert();
    for (let i = 0; i < source.count; i++) {
      point.fromBufferAttribute(source, i).applyMatrix4(mesh.matrixWorld);
      const h = point.y - base;
      point.y = base + (h < 0.35 ? h : 0.35 + (h - 0.35) * 3.9) - 0.05;
      point.applyMatrix4(inverse).toArray(position, i * 3);
    }
    mesh.geometry = mesh.geometry.clone();
    mesh.geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
  });
}

function bake(entries, frame = new THREE.Matrix4()) {
  const position = [], normal = [], color = [];
  const point = new THREE.Vector3(), matrix = new THREE.Matrix4(), normals = new THREE.Matrix3();
  for (const { mesh, tint } of entries) {
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    matrix.multiplyMatrices(frame, mesh.matrixWorld);
    normals.getNormalMatrix(matrix);
    for (let i = 0; i < geometry.attributes.position.count; i++) {
      position.push(...point.fromBufferAttribute(geometry.attributes.position, i).applyMatrix4(matrix));
      normal.push(...point.fromBufferAttribute(geometry.attributes.normal, i).applyMatrix3(normals).normalize());
      color.push(tint.r, tint.g, tint.b);
    }
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  result.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  result.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return result;
}

// The Blender gates only give the places: painted boards and worn lines replace them.
export function buildRoadProps(asset, road, terrain) {
  asset.updateMatrixWorld(true);
  const boards = [], posts = [], centres = {};
  asset.traverse(mesh => {
    if (!mesh.isMesh) return;
    let name = '';
    for (let node = mesh; node; node = node.parent) if (node.name) name = /^(Bridge_|CP\d|Start_|Finish_)/.test(node.name) ? node.name : name;
    const material = mesh.material.name;
    if (name.startsWith('Bridge_')) {
      const kind = Object.keys(BOARDS).reverse().find(key => material.includes(key)) ?? 'plank';
      boards.push({ mesh, tint: new THREE.Color(BOARDS[kind]) });
    } else if (/_(Post|Plate|Number)$/.test(name)) {
      const box = new THREE.Box3().setFromObject(mesh, true);
      centres[name] = box.getCenter(new THREE.Vector3());
      if (name.endsWith('_Post')) posts.push({ name: name.slice(0, -5), box });
    }
  });
  // Bake along the deck so the timber grain follows the boards.
  const middle = road.at((road.nearest(-2.92, 0.2)).station);
  const deck = new THREE.Mesh(bake(boards, new THREE.Matrix4().makeRotationY(-middle.yaw)), timberMaterial());
  deck.material.vertexColors = true;
  deck.rotation.y = middle.yaw;
  deck.castShadow = deck.receiveShadow = true;
  const places = posts.map(({ name, box }) => {
    const { x, z } = centres[name + '_Post'], plate = centres[name + '_Plate'], number = centres[name + '_Number'];
    const gate = name.startsWith('Start') ? 0 : name.startsWith('Finish') ? road.gates.length - 1 : Number(name.slice(2, 4));
    const ground = terrain.height(x, z, 3) ?? box.min.y;
    return { x, z, ground, gate, height: box.max.y + 0.05 - ground, yaw: Math.atan2(number.x - plate.x, number.z - plate.z) };
  });
  const signs = makeSigns(places, road.gates.map(gate => /^\d/.test(gate.name) ? gate.name : gate.name.toUpperCase()));
  const group = new THREE.Group();
  group.name = 'Road bridge and gates';
  group.add(deck, signs, makeRoadLine(terrain, road.gates[0], { half: 0.43, depth: 0.075 }),
    makeRoadLine(terrain, road.gates.at(-1), { half: 0.44, depth: 0.13, checkered: true }));
  return group;
}
