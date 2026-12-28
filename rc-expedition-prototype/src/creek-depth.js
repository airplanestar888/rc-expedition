import * as THREE from 'three';

const DOWN = { x: 0, y: -1, z: 0 };

// Bake the water depth once from the collision bed. The surface shader uses
// it to fade into the bank instead of ending on a hard polygon edge.
export function creekDepth(terrain, info) {
  const rows = info.waterStations;
  const first = rows[0], last = rows.at(-1);
  const slope = (last[3] - first[3]) / (last[0] - first[0]);
  const level = new THREE.Vector2(first[3] - slope * first[0], slope);
  const minZ = Math.min(...rows.map(row => row[1])) - 0.1;
  const maxZ = Math.max(...rows.map(row => row[2])) + 0.1;
  const area = new THREE.Vector4(first[0], minZ, last[0] - first[0], maxZ - minZ);
  const width = 256, height = 72;
  const data = new Uint8Array(width * height);
  const bed = collider => {
    const name = terrain.solid.get(collider.handle);
    return name !== undefined && name !== 'Woodland_Footbridge' && name !== 'Forest_Fence';
  };
  for (let j = 0; j < height; j++) {
    let k = 0;
    for (let i = 0; i < width; i++) {
      const x = area.x + (i + 0.5) / width * area.z;
      const z = area.y + (j + 0.5) / height * area.w;
      // Start just above the water. A ray that starts inside a bank finds no bed.
      const hit = terrain.cast({ x, y: level.x + slope * x + 0.03, z }, DOWN, 0.6, bed);
      let depth = hit && hit.normal.y > 0 ? hit.timeOfImpact - 0.03 : 0;
      // The road was cut below the water at the ford, so the bed alone does not
      // reach zero there. Taper towards the ends of the surface mesh as well.
      while (k < rows.length - 2 && rows[k + 1][0] < x) k++;
      const a = rows[k], b = rows[k + 1], t = (x - a[0]) / (b[0] - a[0]);
      const inside = Math.min(z - THREE.MathUtils.lerp(a[1], b[1], t), THREE.MathUtils.lerp(a[2], b[2], t) - z);
      depth *= THREE.MathUtils.smoothstep(inside + 0.03 * Math.sin(x * 9 + z * 5), 0.01, 0.20);
      data[j * width + i] = Math.round(THREE.MathUtils.clamp(depth / 0.2, 0, 1) * 255);
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { texture, area, level };
}
