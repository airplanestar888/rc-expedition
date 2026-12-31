import * as THREE from 'three';

// The linked Blender tires have their origin on the bottom sidewall.
// Vary soil by world position so dirt never repeats across a stack.
export function wornRubber() {
  const rubber = new THREE.MeshStandardMaterial({
    name: 'Weathered black rubber', color: 0x171614, roughness: .96,
    envMapIntensity: .21, metalness: 0,
  });
  rubber.onBeforeCompile = shader => {
    const varying = 'varying vec3 rubberPosition; varying vec2 tireProfile;\n';
    shader.vertexShader = varying + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      rubberPosition = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz;
      tireProfile = vec2(length(position.xz), position.y) * .25;
    `);
    shader.fragmentShader = varying + shader.fragmentShader.replace('#include <common>', `
      #include <common>
      float rubberHash(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
        q += dot(q,q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float soilNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.-2.*f);
        return mix(mix(rubberHash(i),rubberHash(i+vec2(1,0)),f.x),
                   mix(rubberHash(i+vec2(0,1)),rubberHash(i+1.),f.x),f.y);
      }
    `).replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 p = rubberPosition.xz + rubberPosition.y * vec2(.66,-.83);
      float grit = soilNoise(p*315.);
      float grime = soilNoise(p*15.)*.58 + soilNoise(p*54.)*.24 + grit*.18;
      float baseMud = 1.-smoothstep(.34,.49,rubberPosition.y);
      float groove = 1.-smoothstep(.212,.221,tireProfile.x);
      float mud = smoothstep(.55,.88,grime+.15*baseMud+.055*groove);
      diffuseColor.rgb *= (.79+.44*grit) * smoothstep(.118,.155,tireProfile.x);
      diffuseColor.rgb += vec3(.054,.031,.014)*mud;
    `);
  };
  return rubber;
}
