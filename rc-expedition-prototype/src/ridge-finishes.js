import * as THREE from 'three';

// World-space grain follows the boards across the span. Weathering is strongest
// at the wet feet, in joints and along the raised curb.
const helpers = `
varying vec3 vRidge;
float hashR(vec2 p) {
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noiseR(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hashR(i),hashR(i+vec2(1,0)),f.x),mix(hashR(i+vec2(0,1)), hashR(i+1.),f.x),f.y);
}
`;
const oak = `
  vec3 p=vRidge;
  float board=floor(p.z*10.);
  float seed=hashR(vec2(board,12.));
  float edge=min(fract(p.z*10.),1.-fract(p.z*10.));
  float side=abs(p.x-4.);
  vec2 uv=vec2(p.x,p.z + 0.13*p.y);
  float knot=length(vec2((p.x-3.24-seed*1.52)*.45, (fract(p.z*10.)-.5)*.10));
  uv.y+=seed+.006*sin(uv.x*9.+seed*17.)+.018*exp(-knot*28.);
  float grain=noiseR(uv*vec2(7.,156.));
  float streak=noiseR(uv*vec2(3.,58.));
  float stain=noiseR(p.xz*4.)*.55+noiseR(p.xz*17.)*.45;
  float split=smoothstep(.75,.86,noiseR(uv*vec2(5.1,199.)));
  vec3 wood=mix(vec3(.088,.027,.007),vec3(.35,.167,.059),.22+.44*seed+.34*streak);
  wood=mix(wood,vec3(.17,.094,.044),stain*.44);
  wood*= (.71+.54*grain)*(.68+.54*stain)*(1.-split*.52);
  wood*=mix(.48,1.,smoothstep(.012,.106,edge));
  wood*=1.-.62*exp(-knot*73.);
  float moss=smoothstep(.62,.88,stain+.19*grain)*smoothstep(.54,.88,side);
  diffuseColor.rgb=mix(wood*vec3(1.05,.91,.76),vec3(.047,.068,.018),moss*.83);
  // Dust extends farther along the curbs. Use the trail's actual soil UVs.
  float inset = 2.9 - abs(p.z-4.5);
  float verge = smoothstep(.56,.90,side);
  float grit = noiseR(p.xz*86.);
  float depth = inset + .25*(stain-.50) + .11*(grit-.5) - .18*verge;
  float silt = 1.-smoothstep(.02,.56,depth);
  float dust = silt*(.76+.23*grit)*(1.-smoothstep(.39,.51,p.y)*.64);
  vec3 soil = texture2D(uBankSoil,p.xz*.59+vec2(.29,-.13)).rgb;
  vec3 loam = mix(soil*vec3(1.52,1.19,.82),vec3(.36,.193,.087),.64);
  diffuseColor.rgb = mix(diffuseColor.rgb,loam*(.62+.33*stain+.19*grit),dust);
  diffuseColor.rgb *= 1.-.38*exp(-abs(side-.882)*36.);

`;
const iron = `
  vec3 p=vRidge;
  vec2 uv=vec2(p.x+p.z*.81,p.y-p.z*.47);
  float pits=noiseR(uv*163.);
  float runs=noiseR(uv*vec2(63.,4.));
  float stain=noiseR(uv*8.)*.45+noiseR(uv*32.)*.22+pits*.17+runs*.16;
  float foot=1.-smoothstep(.34,.97,p.y);
  float rust=smoothstep(.61,.74,stain+.19*foot);
  diffuseColor.rgb*=.60+.49*runs+.29*pits;
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.094,.035,.009)*(.4+pits),rust);
  diffuseColor.rgb*=1.-.46*foot;
  float dirt = (1.-smoothstep(.36,.425,p.y+.036*(stain-.5))) * smoothstep(2.6,2.87,abs(p.z-4.5));
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.067,.027)*(.55+pits),dirt*.82);
`;

export function ridgeFinish(wood, color = 0xffffff) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness:wood ? .86 : .63, metalness:wood ? 0 : .38 });
  if (wood) mat.envMapIntensity = .48;
  mat.customProgramCacheKey = () => wood ? 'ridge-oak' : 'ridge-iron';
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vRidge;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vRidge=(modelMatrix*vec4(position,1.)).xyz;');
    if (wood) shader.uniforms.uBankSoil = {value: mat.userData.soil};
    shader.fragmentShader = (wood ? 'uniform sampler2D uBankSoil;\n' : '') + helpers + shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n{'+(wood ? oak : iron)+'}');
  };
  return mat;
}
