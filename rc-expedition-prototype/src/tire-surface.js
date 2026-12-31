import { MathUtils } from 'three';
const { clamp, lerp, smoothstep } = MathUtils;
const saturate = value => clamp(value, 0, 1);
function shoreline(stations, x, z) {
  if (!stations || stations.length < 2) return Infinity;
  let upper = 1;
  while (upper < stations.length - 1 && stations[upper][0] < x) upper++;
  const a = stations[upper - 1];
  const b = stations[upper];
  const t = saturate((x - a[0]) / (b[0] - a[0]));
  return Math.max(stations[0][0]-x, x-stations.at(-1)[0], lerp(a[1], b[1], t) - z, z - lerp(a[2], b[2], t));
}

function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const u = smoothstep(x - ix, 0, 1), v = smoothstep(z - iz, 0, 1);
  const hash = (a, b) => {
    const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
    return value - Math.floor(value);
  };
  return lerp(lerp(hash(ix, iz), hash(ix + 1, iz), u),
    lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v);
}

function dampSoil(x, z, shore) {
  // Use the same world-space wet patches as the terrain shading, with a
  // small margin for the extra moisture painted into the walking path.
  const strata = valueNoise(x * 1.28 + 3.2, z * 1.28 + 3.2);
  const grain = valueNoise(x * 5.85 - 9.5, z * 5.85 - 9.5);
  const bank = 1 - smoothstep(shore, 0, 0.95);
  const dampBank = smoothstep(bank * 0.89 + strata * 0.31 + grain * 0.10, 0.34, 0.75);
  const pocket = smoothstep(valueNoise(x * 2.35 - 6.5, z * 2.35 - 6.5) * 0.79 + grain * 0.22, 0.45, 0.77);
  const pathMoisture = 0.14 * smoothstep(valueNoise(x * 2.45 + 8, z * 2.45 + 8), 0.29, 0.73);
  return Math.max(dampBank, pocket * 0.76 + pathMoisture) >= 0.57;
}

export function tireSurface(wheel, point, terrain, stations) {
  if (!wheel.contact || !point) return 'air';
  const water = terrain.waterHeight(point.x, point.z);
  if (wheel.wet || (water != null && water > point.y + 0.0005)) return 'water';
  const name = wheel.surface || '';
  if (/Bridge|Footbridge|Root|Branch|Fallen|Windfall|Trunk|Stump/.test(name)) return 'wood';
  const shore = shoreline(stations, point.x, point.z);
  if (/Mud|mud/.test(name)) return 'mud';
  if (/Rock|Slab|Outcrop|Cobbles/.test(name)) return 'rock';
  if (shore < 0.32 || /Streambed|Ford_Riffles|Stream_Bank/.test(name) ||
    (name === 'ground' && Number.isFinite(shore) && dampSoil(point.x, point.z, shore))) return 'mud';
  if (/Rocky|Outcrop|Gravel|Cobbles/.test(name)) return 'gravel';
  return 'soil';
}


