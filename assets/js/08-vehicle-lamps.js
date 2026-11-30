/* Luces de carrocería y proyección de los faros, sin sombras adicionales. */
'use strict';

const lampColors={head:0xffefce,tail:0xff3020,hazards:0xffae19,rain:0xff2115};
const headBeam=new THREE.SpotLight(0xffefd1,0);
headBeam.penumbra=.62;
// Mantener la misma cantidad de luces evita recompilar los shaders al cambiar de haz.
scene.add(headBeam,headBeam.target);

function buildFallbackLamps(group,s){
  const lamps=s.equipment?.lamps||{};
  const lenses={},headOrigin=V3(0,s.clearance+s.bodyH*.62-.45,-s.len/2-.03);
  for(const role in lamps){
    const front=role==='head'||role==='hazards';
    const height=s.clearance+s.bodyH*(role==='hazards'?.35:.62);
    const material=new THREE.MeshStandardMaterial({color:lampColors[role],emissive:lampColors[role],emissiveIntensity:0});
    const geometry=new THREE.BoxGeometry(role==='rain'?.10:.23,.08,.045);
    lenses[role]=[];
    for(const side of role==='rain'?[0]:[-1,1]){
      const lamp=new THREE.Mesh(geometry,material);
      lamp.position.set(side*s.wid*.36,height,(front?1:-1)*(s.len/2+.02));group.add(lamp);lenses[role].push(lamp);
    }
  }
  return {lenses,headOrigin};
}

function bindModelLamps(glb,bodyMeshes,holder,lamps){
  const lenses={},headOrigin=V3();
  if(!lamps)return {lenses,headOrigin};
  const headBox=new THREE.Box3();
  for(const {index,part} of bodyMeshes){
    const primitives=glb.json.meshes[index].primitives;
    part.children.forEach((mesh,i)=>{
      const materialIndex=primitives[i].material??0;
      const name=glb.json.materials[materialIndex]?.name;
      const role=Object.keys(lamps).find(key=>lamps[key]===materialIndex||lamps[key]===name);
      if(!role)return;
      mesh.material=mesh.material.clone();
      mesh.material.emissive.setHex(lampColors[role]);
      mesh.material.emissiveIntensity=0;
      (lenses[role]??=[]).push(mesh);
      if(role==='head'){
        mesh.geometry.computeBoundingBox();
        headBox.union(mesh.geometry.boundingBox);
      }
    });
  }
  if(!headBox.isEmpty()){
    headBox.getCenter(headOrigin);
    headOrigin.z=headBox.max.z+.025;
    holder.updateMatrix();
    headOrigin.applyMatrix4(holder.matrix);
  }
  return {lenses,headOrigin};
}

function setLampLevel(lenses,level){
  if(lenses)for(const mesh of lenses)mesh.material.emissiveIntensity=level;
}

function updateVehicleLamps(pose){
  const {lenses,headOrigin}=vehMesh.lighting;
  const front=hp.frente>0, rear=hp.atras>0;
  const beam=front&&lenses.head?car.beam:0;
  const hazard=front&&car.hazards&&simTime%0.8<0.4;
  const rain=rear&&car.rainLamp&&simTime%0.48<0.31;
  setLampLevel(lenses.head,beam===2?2.35:beam?1.30:0);
  setLampLevel(lenses.tail,rear?(car.braking?1.9:beam?.42:0):0);
  setLampLevel(lenses.hazards,hazard?1.8:0);
  setLampLevel(lenses.rain,rain?2.4:0);
  headBeam.intensity=beam===2?1100:beam?420:0;
  if(!beam)return;
  headBeam.distance=beam===2?105:56;
  headBeam.angle=beam===2?.25:.42;
  headBeam.position.copy(headOrigin).applyQuaternion(pose.quat).add(pose.pos);
  headBeam.target.position.copy(headOrigin);
  headBeam.target.position.y-=beam===2?.45:1.55;
  headBeam.target.position.z-=18;
  headBeam.target.position.applyQuaternion(pose.quat).add(pose.pos);
}
