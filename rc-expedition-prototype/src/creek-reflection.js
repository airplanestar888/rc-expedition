
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

export function creekReflection(visual, stream, terrainInfo, uniforms, software) {
  const rows = terrainInfo.waterStations;
  const a = rows[0], b = rows.at(-1);
  const centre = rows.reduce((best, row) => Math.abs(row[0]) < Math.abs(best[0]) ? row : best, a);
  const width = b[0] - a[0];
  const centreZ = (Math.min(...rows.map(row => row[1])) + Math.max(...rows.map(row => row[2]))) / 2;
  const depth = Math.max(...rows.map(row => row[2])) - Math.min(...rows.map(row => row[1]));
  const mirror = new Reflector(new THREE.PlaneGeometry(width + 0.15, depth + 0.22), {
    textureWidth: software ? 224 : 384,
    textureHeight: software ? 140 : 240,
    multisample: 0,
    clipBias: 0.004,
  });
  mirror.name = 'Low resolution creek reflection probe';
  mirror.position.set(0, centre[3], centreZ);
  const normal = new THREE.Vector3(-(b[3] - a[3]) / width, 1, 0).normalize();
  mirror.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  mirror.material.colorWrite = false;
  mirror.material.depthWrite = false;
  mirror.material.depthTest = false;
  mirror.renderOrder = 2;
  visual.add(mirror);
  uniforms.texture.value = mirror.getRenderTarget().texture;

  let last = -Infinity;
  let interval = software ? 145 : 76;
  const update = mirror.onBeforeRender;
  const inverse = new THREE.Matrix4();
  const previousCamera = new THREE.Vector3(Infinity, Infinity, Infinity);
  const previousRotation = new THREE.Quaternion();
  mirror.onBeforeRender = function(renderer, scene, camera) {
    const time = performance.now();
    const displacement = previousCamera.distanceToSquared(camera.position);
    const angle = previousRotation.angleTo(camera.quaternion);
    if (displacement < 0.12 && angle < 0.24 && time - last < interval) return;
    if (displacement < 0.00012 && angle < 0.014 && time - last < 380) return;
    last = time;
    previousCamera.copy(camera.position);
    previousRotation.copy(camera.quaternion);
    const visible = stream.visible;
    stream.visible = false;
    try {
      update.call(this, renderer, scene, camera);
      inverse.copy(this.matrixWorld).invert();
      uniforms.projection.value.copy(this.material.uniforms.textureMatrix.value).multiply(inverse);
      uniforms.ready.value = 1;
    } finally {
      stream.visible = visible;
    }
  };
  return high => {
    mirror.visible = high;
    uniforms.ready.value = 0;
    last = -Infinity;
    interval = software ? 140 : 92;
  };
}

