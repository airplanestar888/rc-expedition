import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CELL = 512, COLUMNS = 4, ROWS = 2;
const WOOD = 7;
const WIDTH = 0.158, HEIGHT = 0.128, GAP = 0.003;

function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sheet(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d');
}

// Long wavering strokes, used as grain and to scrape paint along that grain.
function strokes(c, rng, count, size, styles, thickness, length) {
  c.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = rng() * size - length * 0.3, y = rng() * size, reach = length * (0.25 + rng());
    c.strokeStyle = styles[Math.floor(rng() * styles.length)];
    c.lineWidth = 0.6 + rng() * rng() * thickness;
    c.beginPath();
    c.moveTo(x, y);
    c.bezierCurveTo(x + reach * 0.3, y + (rng() - 0.5) * 12, x + reach * 0.7, y + (rng() - 0.5) * 12, x + reach, y + (rng() - 0.5) * 8);
    c.stroke();
  }
}

function wood(c, rng) {
  c.fillStyle = '#80674a';
  c.fillRect(0, 0, CELL, CELL);
  strokes(c, rng, 420, CELL, ['rgba(60,42,26,.34)', 'rgba(168,140,104,.30)', 'rgba(92,70,46,.36)', 'rgba(125,112,92,.25)'], 6, 420);
  for (let i = 0; i < 2; i++) {
    const x = 80 + rng() * 350, y = 80 + rng() * 350;
    for (let r = 17; r > 2; r -= 4) {
      c.fillStyle = r % 8 > 3 ? 'rgba(58,38,22,.45)' : 'rgba(104,76,48,.5)';
      c.beginPath();
      c.ellipse(x, y, r * 1.8, r, 0, 0, Math.PI * 2);
      c.fill();
    }
  }
}

function lettering(c, label, color) {
  c.fillStyle = color;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const word = label.length > 1;
  c.font = `900 ${word ? 150 : 400}px "Arial Black", Impact, "Arial", sans-serif`;
  const box = c.measureText(label);
  const y = (word ? (label === 'FINISH' ? 366 : 146) : 256) + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2;
  c.save();
  c.translate(CELL / 2, y);
  if (word) c.scale(Math.min(1, 425 / box.width), 1);
  c.fillText(label, 0, 0);
  c.restore();
  if (word || label === '1') return;
  // Stencil bridge.
  c.globalCompositeOperation = 'destination-out';
  c.fillRect(CELL / 2 - 7, 0, 14, CELL);
  c.globalCompositeOperation = 'source-over';
}

function paintPanel(c, label, rng) {
  wood(c, rng);
  const coat = sheet(CELL, CELL);
  const checkpoint = label.length === 1;
  coat.fillStyle = checkpoint ? '#c9501f' : '#d8cdb2';
  coat.fillRect(0, 0, CELL, CELL);
  strokes(coat, rng, 150, CELL, checkpoint ? ['rgba(232,120,62,.20)', 'rgba(120,42,16,.17)'] : ['rgba(255,250,232,.22)', 'rgba(120,102,72,.18)'], 12, 500);
  if (label === 'FINISH') for (let y = 0; y < 3; y++) for (let x = 0; x < 8; x++) {
    coat.fillStyle = (x + y) % 2 ? '#2a2621' : '#e8dfc8';
    coat.fillRect(32 + x * 56, 40 + y * 66, 56, 66);
  }
  if (label === 'START') {
    coat.fillStyle = '#c9501f';
    coat.fillRect(0, 318, CELL, 76);
  }
  const letters = sheet(CELL, CELL);
  lettering(letters, label, checkpoint ? '#efe7d2' : '#2a2621');
  coat.drawImage(letters.canvas, 0, 0);
  // Wear: thin scrapes along the grain, chips gathered at the edges.
  coat.globalCompositeOperation = 'destination-out';
  strokes(coat, rng, 60, CELL, ['rgba(0,0,0,.6)', 'rgba(0,0,0,.35)'], 3, 170);
  coat.fillStyle = '#000';
  for (let i = 0; i < 300; i++) {
    const along = rng() * CELL, inset = rng() * rng() * rng() * 60, side = Math.floor(rng() * 4);
    const x = side === 0 ? inset : side === 1 ? CELL - inset : along, y = side === 2 ? inset : side === 3 ? CELL - inset : along;
    coat.beginPath();
    coat.ellipse(x, y, 3 + rng() * 15, 2 + rng() * 5, (rng() - 0.5) * 0.3, 0, Math.PI * 2);
    coat.fill();
  }
  c.drawImage(coat.canvas, 0, 0);
  // Rain dirt towards the bottom.
  const dirt = c.createLinearGradient(0, CELL * 0.55, 0, CELL);
  dirt.addColorStop(0, 'rgba(62,46,30,0)');
  dirt.addColorStop(1, 'rgba(62,46,30,.36)');
  c.fillStyle = dirt;
  c.fillRect(0, 0, CELL, CELL);
}

function texture(canvas, color = true) {
  const map = new THREE.CanvasTexture(canvas);
  if (color) map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

function signMaterial(labels) {
  const atlas = sheet(CELL * COLUMNS, CELL * ROWS);
  for (let i = 0; i <= WOOD; i++) {
    const cell = sheet(CELL, CELL), rng = random(4100 + i * 37);
    if (i === WOOD) {
      wood(cell, rng);
      cell.fillStyle = '#57534c';
      cell.fillRect(CELL - 48, CELL - 48, 48, 48);
    } else if (labels[i]) paintPanel(cell, labels[i], rng);
    atlas.drawImage(cell.canvas, (i % COLUMNS) * CELL, Math.floor(i / COLUMNS) * CELL);
  }
  const map = texture(atlas.canvas);
  return new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 0.7, roughness: 0.86 });
}

// Place 0..1 coordinates inside one atlas cell, with a margin against bleeding.
function cellUV(cell, u, v) {
  const m = 0.012;
  return [((cell % COLUMNS) + m + THREE.MathUtils.clamp(u, 0, 1) * (1 - 2 * m)) / COLUMNS,
    1 - (Math.floor(cell / COLUMNS) + 1 - m - THREE.MathUtils.clamp(v, 0, 1) * (1 - 2 * m)) / ROWS];
}

function plank(cell, low, high, rng) {
  const shape = new THREE.Shape(), w = WIDTH / 2 - 0.003, r = 0.006, steps = 7;
  const y0 = low + 0.003, y1 = high - 0.003, wave = () => (rng() - 0.5) * 0.0016;
  const l = -w + wave() * 2, e = w + wave() * 2;
  shape.moveTo(l + r, y0);
  for (let i = 1; i < steps; i++) shape.lineTo(THREE.MathUtils.lerp(l + r, e - r, i / steps), y0 + wave());
  shape.lineTo(e - r, y0);
  shape.quadraticCurveTo(e, y0, e, y0 + r);
  shape.lineTo(e + wave(), (y0 + y1) / 2);
  shape.lineTo(e, y1 - r);
  shape.quadraticCurveTo(e, y1, e - r, y1);
  for (let i = steps - 1; i > 0; i--) shape.lineTo(THREE.MathUtils.lerp(l + r, e - r, i / steps), y1 + wave());
  shape.lineTo(l + r, y1);
  shape.quadraticCurveTo(l, y1, l, y1 - r);
  shape.lineTo(l, y0 + r);
  shape.quadraticCurveTo(l, y0, l + r, y0);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 3, curveSegments: 5 });
  const { position, normal, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const u = position.getX(i) / WIDTH + 0.5, v = position.getY(i) / HEIGHT + 0.5;
    uv.setXY(i, ...cellUV(normal.getZ(i) > 0.3 ? cell : WOOD, u, v * 0.86 + 0.12));
    if (normal.getZ(i) > 0.3) uv.setXY(i, ...cellUV(cell, u, v));
  }
  return geometry;
}

function stake(length, rng) {
  const geometry = new THREE.CylinderGeometry(0.0145, 0.0185, length, 12, 12);
  const { position, uv } = geometry.attributes;
  const phase = rng() * 6, bend = (rng() - 0.5) * 0.006;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i), a = Math.atan2(z, x);
    const swell = 1 + 0.07 * Math.sin(a * 3 + phase + y * 9) + 0.05 * Math.sin(a * 5 - y * 31);
    position.setXYZ(i, x * swell + bend * Math.sin(y * 9 + phase), y, z * swell);
    uv.setXY(i, ...cellUV(WOOD, (y / length + 0.5) * 0.88, uv.getX(i) * 0.85 + 0.13));
  }
  geometry.computeVertexNormals();
  return geometry.toNonIndexed();
}

function bolt() {
  const geometry = new THREE.SphereGeometry(0.0042, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.55);
  const { uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, ...cellUV(WOOD, 0.965, 0.035));
  return geometry.toNonIndexed();
}

// Painted boards on stakes. Each place: { x, z, ground, height, yaw, gate }, with yaw facing the driver.
export function makeSigns(places, labels) {
  const parts = [];
  places.forEach((place, index) => {
    const rng = random(900 + index * 71);
    const length = place.height + 0.085;
    const post = stake(length, rng).translate(0, length / 2 - 0.07, 0);
    const split = (rng() - 0.5) * 0.012;
    const front = 0.0165;
    const board = mergeGeometries([
      plank(place.gate, -HEIGHT / 2, split - GAP / 2, rng), plank(place.gate, split + GAP / 2, HEIGHT / 2, rng),
      bolt().translate(0, HEIGHT * 0.41, 0.011), bolt().translate(0, -HEIGHT * 0.41, 0.011),
    ]).rotateZ((rng() - 0.5) * 0.09).translate(0, place.height - HEIGHT / 2, front);
    parts.push(mergeGeometries([post, board]).rotateX((rng() - 0.5) * 0.05).rotateZ((rng() - 0.5) * 0.06)
      .rotateY(place.yaw).translate(place.x, place.ground, place.z));
  });
  const signs = new THREE.Mesh(mergeGeometries(parts), signMaterial(labels));
  signs.name = 'Painted trail signs';
  signs.castShadow = signs.receiveShadow = true;
  return signs;
}

// Paint on dirt: broken by gravel, and thinnest where the tires run.
function linePaint(checkered, seed) {
  const width = 1024, height = checkered ? 160 : 96, rng = random(seed);
  const c = sheet(width, height);
  const edge = 14;
  if (checkered) for (let y = 0; y < 2; y++) for (let x = 0; x < 10; x++) {
    c.fillStyle = (x + y) % 2 ? 'rgba(34,31,27,.82)' : 'rgba(206,195,170,.86)';
    c.fillRect(12 + x * 100, edge + y * 66, 100, 66);
  } else {
    c.fillStyle = 'rgba(206,195,170,.86)';
    c.fillRect(12, edge, width - 24, height - edge * 2);
  }
  c.globalCompositeOperation = 'destination-out';
  const blot = (x, y, r, alpha) => {
    c.fillStyle = `rgba(0,0,0,${alpha})`;
    c.beginPath();
    c.ellipse(x, y, r * (0.7 + rng() * 0.9), r * (0.5 + rng() * 0.6), rng() * 3, 0, Math.PI * 2);
    c.fill();
  };
  for (let i = 0; i < 1700; i++) blot(rng() * width, rng() * height, 1 + rng() * rng() * 6, 0.3 + rng() * 0.7);
  for (const track of [0.36, 0.64]) for (let i = 0; i < 420; i++) {
    blot((track + (rng() + rng() + rng() - 1.5) * 0.10) * width, rng() * height, 2 + rng() * 7, 0.2 + rng() * 0.5);
  }
  for (let i = 0; i < 130; i++) {
    blot(rng() * width, rng() < 0.5 ? edge + rng() * 3 - 4 : height - edge - rng() * 3 + 4, 2 + rng() * 6, 0.9);
    blot(rng() < 0.5 ? rng() * 26 : width - rng() * 26, rng() * height, 2 + rng() * 6, 0.8);
  }
  return texture(c.canvas);
}

export function makeRoadLine(terrain, gate, { half, depth, checkered = false }) {
  const columns = 72, rows = 6;
  const geometry = new THREE.PlaneGeometry(half * 2, depth, columns, rows);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const across = position.getX(i), along = position.getY(i);
    const x = gate.x - gate.dz * across + gate.dx * along, z = gate.z + gate.dx * across + gate.dz * along;
    position.setXYZ(i, x, (terrain.height(x, z, 3) ?? 0) + 0.004, z);
  }
  geometry.computeVertexNormals();
  const line = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    map: linePaint(checkered, checkered ? 77 : 31), transparent: true, depthWrite: false, roughness: 0.95,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  line.name = checkered ? 'Worn finish line' : 'Worn start line';
  line.receiveShadow = true;
  return line;
}
