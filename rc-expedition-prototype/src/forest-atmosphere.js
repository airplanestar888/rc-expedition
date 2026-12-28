
import * as THREE from 'three';

export const FOREST_SUN = new THREE.Vector3(5.4, 5.1, -6.3);
const SUN_VECTOR = FOREST_SUN.clone().normalize();

// Haze is olive in the shade and turns gold towards the sun. The distant
// stand uses the same function, so far trees dissolve into their background.
const HAZE_SHADE = new THREE.Color(0.170, 0.190, 0.112);
export const HAZE_GLSL = `
vec3 forestHaze(vec3 direction) {
  float toward = max(dot(direction, vec3(${SUN_VECTOR.toArray().map(v => v.toFixed(5)).join(', ')})), 0.0);
  return vec3(${HAZE_SHADE.toArray().map(v => v.toFixed(4)).join(', ')}) + vec3(0.74, 0.50, 0.215) * toward * toward * (0.45 + 0.55 * toward);
}
`;
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogRay;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogRay = mvPosition.xyz * mat3(viewMatrix);\n#endif';
THREE.ShaderChunk.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying vec3 vFogRay;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  ${HAZE_GLSL}
#endif`;
THREE.ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  float fogDistance = length(vFogRay);
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * fogDistance * fogDistance);
  #else
    float fogFactor = smoothstep(fogNear, fogFar, fogDistance);
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, forestHaze(vFogRay / max(fogDistance, 0.001)), fogFactor);
#endif`;

const vertex = `
varying vec3 vWorld;
void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const fragment = `
uniform vec3 uCentre;
uniform vec3 uAxis;
uniform float uRadius;
uniform float uHalfLength;
uniform float uBrightness;
uniform float uTime;
varying vec3 vWorld;

void main() {
  vec3 origin = cameraPosition - uCentre;
  vec3 ray = normalize(vWorld - cameraPosition);
  float axialStart = dot(origin, uAxis);
  float axialDelta = dot(ray, uAxis);
  vec3 radialStart = origin - uAxis * axialStart;
  vec3 radialDelta = ray - uAxis * axialDelta;
  bool inside = abs(axialStart) < uHalfLength && dot(radialStart, radialStart) < uRadius * uRadius;
  if (gl_FrontFacing == inside) discard;
  float qa = max(0.00001, dot(radialDelta, radialDelta));
  float qb = dot(radialStart, radialDelta);
  float qc = dot(radialStart, radialStart) - uRadius * uRadius;
  float discriminant = qb * qb - qa * qc;
  if (discriminant <= 0.0) discard;
  float halfSpan = sqrt(discriminant);
  float entry = (-qb - halfSpan) / qa;
  float exit = (-qb + halfSpan) / qa;
  float axisSafe = abs(axialDelta) < 0.00001 ? 0.00001 : axialDelta;
  float low = (-uHalfLength - axialStart) / axisSafe;
  float high = (uHalfLength - axialStart) / axisSafe;
  entry = max(0.02, max(entry, min(low, high)));
  exit = min(exit, max(low, high));
  float lengthInVolume = exit - entry;
  if (lengthInVolume <= 0.0) discard;
  float density = 0.0;
  for (int i = 0; i < 5; i++) {
    float s = mix(entry, exit, (float(i) + 0.5) / 5.0);
    vec3 p = origin + ray * s;
    float h = dot(p, uAxis);
    vec3 r = p - h * uAxis;
    float lateral = length(r) / uRadius;
    float softWall = exp(-lateral * lateral * 4.9) * (1.0 - smoothstep(0.65, 1.0, lateral));
    float along = 1.0 - smoothstep(0.64, 1.0, abs(h) / uHalfLength);
    float wind = 0.82 + 0.18 * sin(uTime * 0.88 + p.x * 5.1 + p.z * 4.4 + h * 2.0);
    density += softWall * along * wind;
  }
  float falloff = smoothstep(0.28, 1.08, entry);
  float intensity = clamp(density * lengthInVolume * uBrightness * 0.2 * falloff, 0.0, 0.19);
  gl_FragColor = vec4(vec3(1.0, 0.78, 0.43), intensity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createAtmosphere(scene, terrain) {
  const group = new THREE.Group();
  group.name = 'Low-density sunlight shafts';
  scene.add(group);
  const time = { value: 0 };
  const shafts = terrain.shafts ?? [
    [-2.62, 1.35, 0.31, 5.8, 0.52],
    [-2.20, 0.51, 0.11, 5.5, 0.24],
    [-1.55, -1.19, 0.31, 6.2, 0.54],
    [-0.97, -1.47, 0.105, 5.3, 0.27],
    [-0.51, -0.14, 0.35, 5.5, 0.45],
    [0.55, -2.20, 0.22, 6.3, 0.34],
    [1.90, -0.92, 0.25, 6.1, 0.32],
    [-3.24, -1.65, 0.19, 5.9, 0.26],
    [3.03, -3.70, 0.29, 6.7, 0.34],
  ];
  const probes = [];
  for (const [x, z, radius, length, brightness] of shafts) {
    const floor = (terrain.height(x, z, 3.3) ?? 0.2) + 0.04;
    const centre = new THREE.Vector3(x, floor, z).addScaledVector(SUN_VECTOR, length * 0.5);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 14, 1, true),
      new THREE.ShaderMaterial({
        uniforms: { uCentre: { value: centre }, uAxis: { value: SUN_VECTOR }, uRadius: { value: radius },
          uHalfLength: { value: length / 2 }, uBrightness: { value: brightness }, uTime: time },
        vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      }));
    cone.position.copy(centre);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), SUN_VECTOR);
    cone.renderOrder = 5;
    group.add(cone);
    probes.push({ mesh: cone, bottom: new THREE.Vector3(x, floor, z), radius, length, brightness });
  }
  scene.fog = new THREE.FogExp2(HAZE_SHADE, 0.066);
  return {
    update(dt) { time.value += dt; },
    quality(high) { group.children.forEach((shaft, i) => { shaft.visible = high || i === 0 || i === 2 || i === 4; }); },
    probes, shafts: shafts.length,
  };
}

