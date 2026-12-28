import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

// Keep the vehicle inside the rendered terrain. A low timber fence follows
// the ground. Its collision faces are vertical so tires cannot climb them.
export function mountForestEdge(world, terrain, edges = [[-5.65,-5.22],[5.65,-5.22],[5.65,4.96],[-5.65,4.96]]) {
  const parts = [];
  const floor = (x,z) => {
    const ray = new RAPIER.Ray({x,y:3,z},{x:0,y:-1,z:0});
    const hit = world.castRay(ray,5,true,undefined,undefined,undefined,undefined,
      c => terrain.solid.get(c.handle)==='ground');
    return hit ? 3-hit.timeOfImpact : 0.22;
  };
  for (let i=0;i<edges.length;i++) {
    const [x,z] = edges[i], [u,v] = edges[(i+1)%edges.length];
    const length = Math.hypot(u-x,v-z);
    const count = Math.ceil(length/0.42);
    const at = t => {
      const px=x+(u-x)*t, pz=z+(v-z)*t;
      return new THREE.Vector3(px,floor(px,pz),pz);
    };
    let a = at(0);
    for (let j=1;j<=count;j++) {
      const b = at(j/count);
      const center = a.clone().lerp(b,0.5);
      const dir = b.clone().sub(a);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1,0,0),dir.clone().normalize());
      parts.push([a.clone().add(new THREE.Vector3(0,.09,0)),new THREE.Quaternion(),[.052,.51,.052],0x453628]);
      for (const h of [0.04,0.20]) parts.push([center.clone().add(new THREE.Vector3(0,h,0)),q,
        [dir.length()+0.046,.158,.039],j%2 ? 0x6f5a44 : 0x5f4d3b]);
      a=b;
    }
    const fence = RAPIER.ColliderDesc.cuboid(length/2+.021,1.3,.021)
      .setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.atan2(z-v,u-x)))
      .setTranslation((x+u)/2,0.8,(z+v)/2).setFriction(0.12);
    terrain.solid.set(world.createCollider(fence).handle,'Forest_Fence');
  }
  const timber = new THREE.MeshStandardMaterial({roughness:0.94});
  timber.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vBoard;\nvarying vec2 vBoardUv;\n' + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nvBoard = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\nvBoardUv = position.xy;');
    shader.fragmentShader = 'varying vec3 vBoard;\nvarying vec2 vBoardUv;\n' + shader.fragmentShader.replace('#include <color_fragment>',
      `#include <color_fragment>
      float along = vBoard.x + vBoard.z;
      float grain = sin(vBoard.y * 410.0 + sin(along * 9.0) * 2.2) * 0.5 + sin(vBoard.y * 173.0 + sin(along * 5.3 + 1.7) * 3.1) * 0.5;
      float stain = 0.5 + 0.5 * sin(along * 3.7 + sin(vBoard.y * 21.0 + along * 1.3));
      float edge = smoothstep(0.36, 0.5, abs(vBoardUv.y));
      diffuseColor.rgb *= (0.86 + 0.13 * grain) * (1.0 - 0.42 * edge);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.98, 0.62), stain * 0.55);`);
  };
  const wood = new THREE.InstancedMesh(new THREE.BoxGeometry(),timber,parts.length);
  parts.forEach(([pos,q,size,color],i)=>{
    wood.setMatrixAt(i,new THREE.Matrix4().compose(pos,q,new THREE.Vector3(...size)));
    wood.setColorAt(i,new THREE.Color(color));
  });
  wood.castShadow=wood.receiveShadow=true;
  world.step();
  return wood;
}
