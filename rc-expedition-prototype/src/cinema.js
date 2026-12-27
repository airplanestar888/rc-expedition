import * as THREE from 'three';

// One depth-aware lens pass. Keep the truck and its immediate driving line
// sharp, with softer highlights beyond the next few metres.
export function createLens(renderer) {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
    samples: Math.min(4, renderer.capabilities.maxSamples),
    depthTexture: new THREE.DepthTexture(1, 1),
  });
  const uniforms = {
    frame: { value: target.texture }, depth: { value: target.depthTexture },
    pixel: { value: new THREE.Vector2() }, clip: { value: new THREE.Vector2() },
    focus: { value: 1 }, radius: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, depthWrite: false, depthTest: false,
    vertexShader: `
      varying vec2 tex;
      void main(){ tex = uv; gl_Position = vec4(position.xy,0.,1.); }
    `,
    fragmentShader: `
      varying vec2 tex;
      uniform sampler2D frame, depth;
      uniform vec2 pixel, clip;
      uniform float focus, radius;
      void main(){
        float z = texture2D(depth, tex).x;
        float dist = clip.x * clip.y / (clip.y + z * (clip.x-clip.y));
        float blur = smoothstep(focus+1.05, focus+8.8, dist);
        blur += 0.55*(1.-smoothstep(0.13,focus*0.52,dist));
        vec3 c = texture2D(frame,tex).rgb;
        vec3 sum = c, glow = vec3(0.);
        for (int i=0; i<12; i++) {
          float a = float(i)*2.39996;
          vec2 ray = vec2(cos(a),sin(a))*sqrt(float(i)+0.5)*pixel*radius;
          vec3 tap = texture2D(frame,tex+ray*blur*1.46).rgb;
          sum += tap;
          vec3 l = texture2D(frame,tex+ray*4.2).rgb;
          glow += max(l-0.9,vec3(0.));
        }
        c = sum/13. + min(glow/12.,vec3(2.))*0.105;
        float y = dot(c,vec3(.2126,.7152,.0722));
        c *= mix(vec3(.91,1.00,1.07),vec3(1.11,1.025,.93),smoothstep(.045,.56,y));
        c = max(vec3(0.),mix(vec3(y),c,1.12));
        c *= mix(0.80,1.12,smoothstep(0.05,0.53,y));
        vec2 d = tex-.5;
        c *= 1.04 - 0.69*dot(d,d);
        gl_FragColor = vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const screen = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return (scene, camera, subject) => {
    const { width, height } = renderer.domElement;
    target.setSize(width, height);
    uniforms.pixel.value.set(1 / width, 1 / height);
    uniforms.radius.value = height / 820;
    uniforms.clip.value.set(camera.near, camera.far);
    uniforms.focus.value = camera.position.distanceTo(subject);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(quad, screen);
  };
}
