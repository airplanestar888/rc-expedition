import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

// Keep the vehicle inside the rendered terrain. A low timber fence follows
// the ground. Its collision faces are vertical so tires cannot climb them.
export function mountForestEdge(world, terrain) {
  const edges = [[-5.65,-5.22],[5.65,-5.22],[5.65,4.96],[-5.65,4.96]];
  const parts = [];
  const floor = (x,z) => {
    const ray = new RAPIER.Ray({x,y:3,z},{x:0,y:-1,z:0});
    const hit = world.castRay(ray,5,true,undefined,undefined,undefined,undefined,
      c => terrain.solid.get(c.handle)==='ground');
    return hit ? 3-hit.timeOfImpact : 0.22;
  };
  for (let i=0;i<edges.length;i++) {
    const [x,z] = edges[i], [u,v] = edges[(i+1)%4];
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
      parts.push([a.clone().add(new THREE.Vector3(0,.09,0)),new THREE.Quaternion(),[.052,.51,.052],0x503525]);
      for (const h of [0.04,0.20]) parts.push([center.clone().add(new THREE.Vector3(0,h,0)),q,
        [dir.length()+0.046,.158,.039],j%2 ? 0x93613c : 0x795338]);
      a=b;
    }
    const fence = RAPIER.ColliderDesc.cuboid(Math.abs(x-u)/2+.021,1.3,Math.abs(z-v)/2+.021)
      .setTranslation((x+u)/2,0.8,(z+v)/2).setFriction(0.12);
    terrain.solid.set(world.createCollider(fence).handle,'Forest_Fence');
  }
  const wood = new THREE.InstancedMesh(new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({roughness:0.91}),parts.length);
  parts.forEach(([pos,q,size,color],i)=>{
    wood.setMatrixAt(i,new THREE.Matrix4().compose(pos,q,new THREE.Vector3(...size)));
    wood.setColorAt(i,new THREE.Color(color));
  });
  wood.castShadow=wood.receiveShadow=true;
  world.step();
  return wood;
}
