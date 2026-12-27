
import * as THREE from 'three';

export function scenarios(defaultSpawn) {
  return [
    { id: 'roots', label: 'Exposed roots', site: defaultSpawn, throttle: 0.63,
      route: [[-2.53, 2.64], [-2.35, 2.16], [-2.13, 1.77], [-1.91, 1.39]],
      feature: 'Obstacle_Root_Fan_South', elevation: -0.17 },
    { id: 'ford', label: 'Hiking-path ford', site: { x: -1.03, z: 0.62, yaw: Math.PI }, throttle: 0.72,
      route: [[-1.03, 0.62], [-1.03, -0.38], [-1.03, -1.19]], water: true },
    { id: 'eastFord', label: 'Off-trail ford', site: { x: 1.90, z: -0.05, yaw: Math.PI }, throttle: 0.73,
      route: [[1.90, -0.05], [1.90, -1.12], [1.90, -2.07]], water: true },
    { id: 'climb', label: 'Rocky climb', site: { x: -1.10, z: -1.21, yaw: -2.89 }, throttle: 0.80,
      route: [[-1.10, -1.21], [-1.20, -1.8], [-1.33, -2.42], [-1.33, -2.9]],
      feature: 'Obstacle_Rocky_Climbs_and_Slabs', elevation: 0.55 },
    { id: 'downhill', label: 'Downhill slope', site: { x: -1.46, z: -2.66, yaw: 0.13 }, throttle: 0.37,
      route: [[-1.46, -2.66], [-1.42, -1.9], [-1.29, -1.4], [-1.12, -1.0]], elevation: -0.55 },
  ];
}

// Steering inputs for repeatable test drives. The game does not import this file.
export function testDriver(test) {
  const points = test.route.map(point => new THREE.Vector2(...point));
  const distances = [0];
  for (let i = 1; i < points.length; i++) {
    distances.push(distances.at(-1) + points[i].distanceTo(points[i - 1]));
  }
  const total = distances.at(-1);
  function at(s) {
    let i = 1;
    while (i < distances.length - 1 && distances[i] < s) i++;
    const alpha = Math.min(1, (s - distances[i - 1]) / (distances[i] - distances[i - 1]));
    return points[i - 1].clone().lerp(points[i], alpha);
  }
  return sample => {
    const position = new THREE.Vector2(sample.position[0], sample.position[2]);
    let best = Infinity;
    let along = 0;
    for (let i = 1; i < points.length; i++) {
      const edge = points[i].clone().sub(points[i - 1]);
      const u = THREE.MathUtils.clamp(position.clone().sub(points[i - 1]).dot(edge) / edge.lengthSq(), 0, 1);
      const d = position.distanceToSquared(points[i - 1].clone().addScaledVector(edge, u));
      if (d < best) {
        best = d;
        along = THREE.MathUtils.lerp(distances[i - 1], distances[i], u);
      }
    }
    const target = at(along + 0.49).sub(position);
    const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion().fromArray(sample.rotation));
    const angle = Math.atan2(target.x, target.y) - Math.atan2(facing.x, facing.z);
    const error = Math.atan2(Math.sin(angle), Math.cos(angle));
    const done = position.distanceTo(points.at(-1)) < 0.17 || along > total - 0.12;
    return { done, along, total, input: done ? { brake: true } :
      { throttle: test.throttle, turn: THREE.MathUtils.clamp(error * 2.7, -1, 1) } };
  };
}

