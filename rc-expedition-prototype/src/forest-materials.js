
import * as THREE from 'three';

const VERTEX_HEADER = [
  'attribute vec4 forestData;',
  'varying vec4 vForestData;',
  'varying vec3 vForestWorld;',
  'varying vec3 vForestNormal;',
].join('\n');

const VERTEX_FIELDS = [
  '#include <begin_vertex>',
  'vForestData = forestData;',
  'vForestWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
  'vForestNormal = normalize( mat3(modelMatrix) * normal );',
  '#ifdef USE_INSTANCING',
  '  vForestWorld = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;',
  '  vForestNormal = inverseTransformDirection( transformedNormal, viewMatrix );',
  '#endif',
].join('\n');

const TIRE_CONTACT = `
uniform vec4 uTireContacts[4];

float tireContactOcclusion(vec3 surfacePoint) {
  float occlusion = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 contact = uTireContacts[i];
    vec2 d = (surfacePoint.xz - contact.xz) / vec2(0.057, 0.067);
    float heightMask = 1.0 - smoothstep(0.012, 0.078, abs(surfacePoint.y - contact.y));
    occlusion = max(occlusion, exp(-1.2 * dot(d, d)) * contact.w * heightMask);
  }
  return 0.752 * occlusion;
}
`;

const COMMON = `
varying vec4 vForestData;
varying vec3 vForestWorld;
varying vec3 vForestNormal;
uniform vec4 uUnderbodyContact;
uniform vec2 uCreekLevel;

${TIRE_CONTACT}

float forestHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float forestNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(forestHash(i), forestHash(i + vec2(1.0, 0.0)), u.x),
             mix(forestHash(i + vec2(0.0, 1.0)), forestHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float forestContact() {
  vec2 d = (vForestWorld.xz - uUnderbodyContact.xz) / vec2(0.192, 0.234);
  float underbody = exp(-1.26 * dot(d, d)) *
    (1.0 - smoothstep(0.045, 0.17, abs(vForestWorld.y - uUnderbodyContact.y)));
  return clamp(tireContactOcclusion(vForestWorld) + 0.78 * underbody, 0.0, 0.96);
}
`;

const TERRAIN_MAPS = `
vec2 xy = vForestWorld.xz;
float strata = forestNoise(xy * 1.28 + 3.2);
float grain = forestNoise(xy * 5.85 - 9.5);
float wet = smoothstep(0.34, 0.75, vForestData.y * 0.89 + strata * 0.31 + grain * 0.10);
float dampPocket = smoothstep(0.45, 0.77, forestNoise(xy * 2.35 - 6.5) * 0.79 + grain * 0.22);
float pathWet = 0.23 * vForestData.x * smoothstep(0.29, 0.73, forestNoise(xy * 2.45 + 8.0));
wet = max(wet, max(vForestData.w * 0.89, dampPocket * 0.76 + pathWet));
wet *= 1.0 - vForestData.x * (1.0 - vForestData.y) * 0.84;
// Height above the creek gives an even wet margin along the real shoreline.
float aboveCreek = vForestWorld.y - uCreekLevel.x - uCreekLevel.y * vForestWorld.x;
float margin = smoothstep(0.05, 0.4, vForestData.y) * (1.0 - smoothstep(0.004, 0.052 + 0.035 * grain, aboveCreek));
wet = max(wet, margin * 0.96);
float foliage = (1.0 - vForestData.x) * smoothstep(0.22, 0.73, strata * 0.76 + grain * 0.33 + 0.19);
foliage *= 1.0 - wet * 0.73;
#ifdef PACKED_TRAIL
  // Broad exposed earth with an irregular transition into the leaf layer.
  float fray = forestNoise(xy * 39.0) - 0.5;
  float worn = smoothstep(0.10, 0.89, vForestData.x + fray * 0.31 + (grain - 0.5) * 0.35);
  foliage = (1.0 - worn) * (0.80 + 0.20 * grain);
#endif
vec3 layer = vec3(1.0 - foliage, foliage, wet);
layer.xy *= 1.0 - wet;
vec2 walkUv = xy * 0.59 + vec2(0.29, -0.13);
vec2 leafUv = xy * 0.92 + vec2(0.87, 0.55);
vec2 mudUv = xy * 0.70 - vec2(0.39, 0.61);
vec4 surfaceColor = texture2D(uSoilColor, walkUv) * layer.x +
                    texture2D(uLitterColor, leafUv) * layer.y +
                    texture2D(uMudColor, mudUv) * layer.z;
vec4 surfaceDetail = texture2D(uSoilDetail, walkUv) * layer.x +
                     texture2D(uLitterDetail, leafUv) * layer.y +
                     texture2D(uMudDetail, mudUv) * layer.z;
vec3 forestDelta = vec3(surfaceDetail.r * 2.0 - 1.0, 0.0, surfaceDetail.g * 2.0 - 1.0);
float reliefAmount = mix(0.86, 0.55, wet);
float forestRoughness = mix(max(0.67, surfaceColor.a), 0.26 + grain * 0.29, wet * 0.87);
float forestAO = mix(0.53, 1.0, surfaceDetail.a) * vForestData.z;
vec3 hue = mix(vec3(0.84, 1.04, 0.71), vec3(1.52, 1.19, 0.82), vForestData.x);
float variation = 0.86 + 0.25 * strata;
float mossPatch = smoothstep(0.50, 0.74, forestNoise(xy * 1.7 + 21.0) * 0.66 + grain * 0.36) * (1.0 - vForestData.x) * (1.0 - margin);
vec3 mossTone = vec3(0.150, 0.150, 0.026) * (0.55 + 0.7 * forestNoise(xy * 46.0)) * (0.35 + 4.6 * surfaceColor.g);
diffuseColor.rgb *= mix(surfaceColor.rgb * hue * variation * mix(1.05, 0.78, wet), mossTone, mossPatch * 0.70);
diffuseColor.rgb *= 1.0 - 0.30 * margin;
#ifdef PACKED_TRAIL
  float compact = worn * (1.0 - wet);
  vec3 hardpan = vec3(0.36, 0.193, 0.087) * (0.66 + 0.32 * grain + 0.27 * strata + 0.19 * fray);
  diffuseColor.rgb *= mix(vec3(0.61, 0.72, 0.53), vec3(1.0), worn);
  diffuseColor.rgb = mix(diffuseColor.rgb, hardpan, 0.64 * compact);
  reliefAmount *= 1.0 - 0.68 * compact;
  forestRoughness = mix(forestRoughness, 0.84, compact);
  // Contact shade and scuffed earth just under the iron anchor shoes.
  vec2 foot = abs(vec2(abs(xy.x-4.)-.98,abs(xy.y-4.5)-2.89));
  float shoe = length(max(foot-vec2(.085,.095),0.));
  float landing = (1.-smoothstep(.015,.32,foot.y))*(1.-smoothstep(.83,1.17,abs(xy.x-4.)));
  diffuseColor.rgb *= 1.-.65*exp(-shoe*18.);
  diffuseColor.rgb *= 1.-landing*(.14+.16*fray);
  // Water settles between churned clods in the mud basin. Use the same
  // world coordinates as the soft terrain, never the creek or dry track.
  vec2 basin = abs(xy - vec2(-3.,.2));
  float clay = 1.-smoothstep(.92,1.20,max(basin.x,basin.y)+fray*.14);
  float pool = 0.;
  if (clay > .001) {
    float clod = forestNoise(xy*14.)*.44 + forestNoise(xy*4.3)*.40 + .16*(fray+.5);
    float hollow = clod + 6.*(vForestWorld.y-.324);
    pool = 1.-smoothstep(.43,.49,hollow);
    float pressure = texture2D(uImprints, (xy-vec2(-3.,.2))/2.56+.5).r;
    pool *= 1.-pressure*.77;
    float lip = 1.-smoothstep(.0,.09,abs(hollow-.47));
    vec3 earth=mix(vec3(.029,.011,.004),vec3(.139,.055,.019),clod);
    vec3 slurry=mix(earth*(.67+fray*.52),vec3(.061,.027,.011),pool);
    diffuseColor.rgb=mix(diffuseColor.rgb,slurry*(1.-lip*.42)*(1.-pressure*.65),clay);
    forestRoughness=mix(forestRoughness,mix(.41,.095,pool),clay);
    float ripple=0.;
    for(int k=0;k<4;k++){
      vec2 delta=xy-uTireContacts[k].xz;
      float r=length(delta);
      ripple+=uTireContacts[k].w*sin(r*135.)*exp(-r*17.);
    }
    forestDelta=mix(forestDelta,vec3(.025*fray+ripple,.0,.018*grain+ripple*.6),pool*clay);
    reliefAmount=mix(reliefAmount,.93,clay);
  }
#endif
#ifdef FOREST_MEADOW
  float meadow = 1.0 - smoothstep(0.53, 1.12, length((xy - uMeadow.xy) / uMeadow.zw));
  vec3 meadowGrass = vec3(0.117, 0.158, 0.044) * (0.68 + 0.36 * grain + 0.16 * strata);
  diffuseColor.rgb = mix(diffuseColor.rgb, meadowGrass, meadow * 0.84);
#endif
`;

const SHELL_MAPS = `
vec3 worldNormal = normalize(vForestNormal);
vec3 weights = pow(abs(worldNormal), vec3(5.0));
weights /= dot(weights, vec3(1.0));
#ifdef FOREST_BARK
  float tile = 1.06;
#else
  float tile = 0.72;
#endif
vec3 p = vForestWorld * tile + vForestData.x * 1.6;
vec2 uvX = p.zy;
vec2 uvY = p.xz;
vec2 uvZ = p.xy;
#ifdef FOREST_BARK
  float alongRoot = 1.0 - step(0.5, vForestData.w);
  float rootX = 1.0 - step(0.17, vForestData.w);
  uvX = mix(uvX, p.yz, alongRoot * (1.0 - rootX));
  uvY = mix(uvY, p.zx, alongRoot * rootX);
  uvZ = mix(uvZ, p.yx, alongRoot * rootX);
#endif
vec4 Xc = texture2D(uShellColor, uvX);
vec4 Yc = texture2D(uShellColor, uvY);
vec4 Zc = texture2D(uShellColor, uvZ);
vec4 Xn = texture2D(uShellDetail, uvX);
vec4 Yn = texture2D(uShellDetail, uvY);
vec4 Zn = texture2D(uShellDetail, uvZ);
vec4 surfaceColor = Xc * weights.x + Yc * weights.y + Zc * weights.z;
vec4 surfaceDetail = Xn * weights.x + Yn * weights.y + Zn * weights.z;
vec2 ax = Xn.rg * 2.0 - 1.0, ay = Yn.rg * 2.0 - 1.0, az = Zn.rg * 2.0 - 1.0;
vec3 forestDelta = vec3(0.0, ax.y, ax.x) * weights.x +
                   vec3(ay.x, 0.0, ay.y) * weights.y +
                   vec3(az.x, az.y, 0.0) * weights.z;
float mossMask = forestNoise(vForestWorld.xz * 7.9 + vForestWorld.y * 2.7) * 0.64 +
              forestNoise(vForestWorld.xz * 16.3 - vForestWorld.y * 3.4) * 0.36;
float moss = smoothstep(0.54, 0.82, mossMask + 0.18 * worldNormal.y);
float wash = 0.81 + vForestData.x * 0.34;
float forestRoughness = surfaceColor.a;
float forestAO = mix(0.53, 1.0, surfaceDetail.a) * vForestData.z;
#ifdef FOREST_BARK
  moss *= (1.0 - smoothstep(0.18, 0.65, vForestData.y)) * 0.86;
  vec3 woody = surfaceColor.rgb * vec3(1.12, 1.05, 0.94);
  float endGrain = smoothstep(0.92, 0.995, vForestData.y) * pow(max(worldNormal.y, 0.0), 7.0);
  float rings = 0.78 + 0.22 * sin(length(fract(p.xz + 0.27) - 0.5) * 148.0 + mossMask * 5.1);
  woody = mix(woody, surfaceColor.rgb * 0.6 + vec3(0.16, 0.105, 0.055) * rings, endGrain * 0.8);
  float reliefAmount = 0.98;
  diffuseColor.rgb *= mix(woody, woody * vec3(0.69, 1.20, 0.56) + vec3(0.014, 0.033, 0.006), moss) * wash;
#else
  float reliefAmount = 0.85;
  vec3 rocky = surfaceColor.rgb * vec3(1.23, 1.19, 0.96);
  diffuseColor.rgb *= mix(rocky, rocky * vec3(0.73, 1.11, 0.60) + vec3(0.013, 0.034, 0.005), moss * 0.8) * wash;
  forestRoughness = max(0.55, forestRoughness);
#endif
`;

const LIGHT_MODULATION = `
#include <aomap_fragment>
float contactOcclusion = forestContact();
float canopy = forestNoise(vForestWorld.xz * 1.13 + vForestWorld.y * 0.37);
canopy = mix(canopy, forestNoise(vForestWorld.xz * 3.5 - vForestWorld.y * 0.48), 0.34);
float skyOpening = mix(0.28, 1.08, smoothstep(0.34, 0.63, canopy));
reflectedLight.indirectDiffuse *= forestAO * (1.0 - contactOcclusion * 0.78);
// Under a canopy wet ground mirrors leaves and trunks, not open blue sky.
reflectedLight.indirectSpecular *= mix(forestAO, 1.0, 0.25) * vec3(0.74, 0.66, 0.46);
reflectedLight.indirectDiffuse *= vec3(1.10, 1.0, 0.80);
reflectedLight.directDiffuse *= skyOpening * (1.0 - contactOcclusion * 0.58);
reflectedLight.directSpecular *= skyOpening;
#ifdef PACKED_TRAIL
  // Soft canopy reflection in flat pools, strongest at grazing angles.
  if (clay > .001) {
    float grazing = pow(1.-max(dot(normal,normalize(vViewPosition)),0.),3.);
    reflectedLight.indirectSpecular += clay*pool*(.045+.31*grazing)*
      vec3(.89,.75,.54)*(.40+.87*canopy)*(1.-contactOcclusion);
  }
#endif
`;

export function createContactField() {
  return {
    tires: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, -10, 0, 0)) },
    body: { value: new THREE.Vector4(0, -10, 0, 0) },
  };
}

export function addDeckContactShadows(material, contacts, shadeUnderbody) {
  const timberShader = material.onBeforeCompile;
  const body = shadeUnderbody ? contacts.body : { value: new THREE.Vector4(0, 0, 0, 0) };
  material.onBeforeCompile = shader => {
    timberShader(shader);
    shader.uniforms.uTireContacts = contacts.tires;
    shader.uniforms.uDeckBody = body;
    shader.vertexShader = 'varying vec3 vDeckPoint;\n' + shader.vertexShader
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 deckPoint = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          deckPoint = instanceMatrix * deckPoint;
        #endif
        vDeckPoint = (modelMatrix * deckPoint).xyz;`);
    shader.fragmentShader = `varying vec3 vDeckPoint;
      uniform vec4 uDeckBody;
      ${TIRE_CONTACT}
    ` + shader.fragmentShader
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        float tireOcclusion = tireContactOcclusion(vDeckPoint);
        reflectedLight.indirectDiffuse *= 1.0 - tireOcclusion * 0.78;
        reflectedLight.directDiffuse *= 1.0 - tireOcclusion * 0.58;`)
      .replace('#include <opaque_fragment>', `
        vec3 d = (vDeckPoint - uDeckBody.xyz) / vec3(.17, .15, .24);
        outgoingLight *= 1.0 - 0.93 * uDeckBody.w * exp(-dot(d, d));
        #include <opaque_fragment>`);
  };
}

export function createForestMaterial(kind, textures, contacts, creek, meadow, wornTrail = false) {
  const isGround = kind === 'ground';
  const material = new THREE.MeshStandardMaterial({
    name: 'Forest ' + kind,
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0,
  });
  material.customProgramCacheKey = () => 'forest-v2-' + kind + (meadow ? '-meadow' : '') + (wornTrail ? '-packed' : '');
  material.onBeforeCompile = shader => {
    shader.uniforms.uTireContacts = contacts.tires;
    shader.uniforms.uUnderbodyContact = contacts.body;
    shader.uniforms.uCreekLevel = { value: creek?.level ?? new THREE.Vector2(-10, 0) };
    let packHeader = '';
    const packs = isGround ? ['Soil', 'Litter', 'Mud'] : ['Shell'];
    for (const label of packs) {
      packHeader += 'uniform sampler2D u' + label + 'Color;\nuniform sampler2D u' + label + 'Detail;\n';
      const source = isGround ? label.toLowerCase() : kind;
      shader.uniforms['u' + label + 'Color'] = { value: textures[source].color };
      shader.uniforms['u' + label + 'Detail'] = { value: textures[source].detail };
    }
    if (kind === 'bark') packHeader += '#define FOREST_BARK\n';
    if (wornTrail) {
      packHeader += '#define PACKED_TRAIL\nuniform sampler2D uImprints;\n';
      shader.uniforms.uImprints = contacts.imprints;
    }
    if (meadow) {
      packHeader += '#define FOREST_MEADOW\nuniform vec4 uMeadow;\n';
      shader.uniforms.uMeadow = { value: new THREE.Vector4(meadow.x, meadow.z, meadow.rx, meadow.rz) };
    }
    shader.vertexShader = VERTEX_HEADER + '\n' + shader.vertexShader.replace('#include <begin_vertex>', VERTEX_FIELDS);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + packHeader + COMMON)
      .replace('#include <map_fragment>', isGround ? TERRAIN_MAPS : SHELL_MAPS)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = forestRoughness;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' +
        'vec3 viewDelta = (viewMatrix * vec4(forestDelta, 0.0)).xyz;\n' +
        'viewDelta -= normal * dot(normal, viewDelta);\nnormal = normalize(normal + reliefAmount * viewDelta);')
      .replace('#include <aomap_fragment>', LIGHT_MODULATION)
      .replace('#include <opaque_fragment>', 'outgoingLight *= 1.0 - 0.79 * contactOcclusion;\n#include <opaque_fragment>');
  };
  return material;
}

export function createStreamMaterial(clock, reflection, ripples, creek) {
  const water = new THREE.MeshPhysicalMaterial({
    name: 'Reflective shallow water',
    color: new THREE.Color('#5d6a4c'),
    roughness: 0.12,
    metalness: 0.11,
    ior: 1.333,
    transparent: true,
    opacity: 0.29,
    depthWrite: false,
    envMapIntensity: 2.05,
  });
  water.customProgramCacheKey = () => 'forest-stream-v3';
  water.onBeforeCompile = shader => {
    shader.uniforms.uWaterClock = clock;
    shader.uniforms.uWake = ripples;
    shader.uniforms.uCreekDepth = { value: creek.texture };
    shader.uniforms.uCreekArea = { value: creek.area };
    shader.uniforms.uCreekProjection = reflection.projection;
    shader.uniforms.uCreekReflection = reflection.texture;
    shader.uniforms.uReflectionReady = reflection.ready;
    shader.vertexShader = 'varying vec3 vCreek;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvCreek = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = 'uniform float uWaterClock;\nvarying vec3 vCreek;\n' +
      'uniform vec4 uWake[12];\nuniform sampler2D uCreekDepth;\nuniform vec4 uCreekArea;\nuniform mat4 uCreekProjection;\nuniform sampler2D uCreekReflection;\nuniform float uReflectionReady;\n' +
      shader.fragmentShader
      .replace('#include <normal_fragment_maps>', `
#include <normal_fragment_maps>
// Bend the wave fronts and vary their height so they never line up in rows.
float drift = sin(dot(vCreek.xz, vec2(3.1, -2.3)) - 0.42*uWaterClock) + 0.6*sin(dot(vCreek.xz, vec2(-1.7, 5.9)) + 0.31*uWaterClock);
float swell = 1.0 + 0.45*sin(dot(vCreek.xz, vec2(4.3, 3.7)) - 0.55*uWaterClock);
float a = dot(vCreek.xz, vec2(11.0, 26.0)) - 1.9*uWaterClock + 1.5*drift;
float b = dot(vCreek.xz, vec2(-16.0, 39.0)) + 1.6*uWaterClock - 1.1*drift;
float c = dot(vCreek.xz, vec2(38.0, 10.0)) - 2.1*uWaterClock + 1.3*drift;
vec3 ripple = vec3(0.035*cos(a) - 0.019*cos(b) + 0.022*cos(c),
                   0.0, 0.052*cos(a) + 0.030*cos(b) + 0.007*cos(c)) * 1.2 * swell;
float wakeHighlight = 0.0;
for (int i = 0; i < 12; i++) {
  vec4 wavelet = uWake[i];
  if (wavelet.w < 0.001) continue;
  vec2 reach = vCreek.xz - wavelet.xy;
  float distanceFromDrop = length(reach);
  float offset = distanceFromDrop - (0.014 + wavelet.z * 0.32);
  float localized = exp(-abs(offset) * 94.0) * exp(-3.25 * wavelet.z) * wavelet.w;
  ripple.xz += reach / max(distanceFromDrop, 0.007) * sin(offset * 119.0) * localized * 0.30;
  wakeHighlight += localized * 0.34;
}
vec3 wave = normalize(vec3(0.0, 1.0, 0.0) + ripple);
normal = normalize((viewMatrix * vec4(wave, 0.0)).xyz);
float incidence = clamp(dot(wave, normalize(cameraPosition - vCreek)), 0.0, 1.0);
float fresnel = 0.0204 + 0.9796 * pow(1.0 - incidence, 5.0);
float creekDepth = texture2D(uCreekDepth, (vCreek.xz - uCreekArea.xy) / uCreekArea.zw).r * 0.2;
float body = smoothstep(0.012, 0.11, creekDepth);
float shoreFade = smoothstep(0.0, 0.010, creekDepth + 0.002 * sin(a * 0.7) + 0.0015 * cos(c));
diffuseColor.a = clamp(0.17 + 0.20 * body + 1.6 * fresnel, 0.18, 0.74) * shoreFade;
diffuseColor.rgb = mix(diffuseColor.rgb * 1.15, diffuseColor.rgb * vec3(0.42, 0.52, 0.44), body);
`)
      .replace('#include <opaque_fragment>', `
vec4 mirrored = uCreekProjection * vec4(vCreek, 1.0);
vec2 projectedUv = mirrored.xy / max(abs(mirrored.w), 0.001) + ripple.xz * 0.095;
vec2 margin = min(projectedUv, vec2(1.0) - projectedUv);
float valid = smoothstep(0.0, 0.045, min(margin.x, margin.y)) * step(0.001, mirrored.w);
// Soften the small reflection target and cap its highlights. Unclamped sky
// texels are what turned the glints into bright squares.
vec3 mirroredLight = vec3(0.0);
for (int i = 0; i < 4; i++) {
  vec2 tap = vec2(i < 2 ? -0.5 : 0.5, i == 0 || i == 3 ? -1.4 : 1.4) * vec2(0.0036, 0.0046);
  mirroredLight += min(texture2D(uCreekReflection, projectedUv + tap).rgb, vec3(1.3)) * 0.25;
}
outgoingLight = mix(outgoingLight, mirroredLight * vec3(0.85, 0.97, 0.88),
                    uReflectionReady * valid * (0.30 + 0.63 * fresnel));
outgoingLight += vec3(0.44, 0.50, 0.40) * min(0.30, wakeHighlight);
#include <opaque_fragment>
`);
  };
  return water;
}

