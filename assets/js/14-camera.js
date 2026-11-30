/* ======== 14 · CÁMARA — persecución, órbita, conductor y noclip ======== */
'use strict';

const cameraTarget=V3(),cameraBack=V3();
const cockpitRotation=new THREE.Quaternion();
const cameraMotion={airTime:0,landingTime:0,cockpit:false,chaseYaw:null};
const cameraViewport={width:innerWidth,height:innerHeight,pixelRatio:devicePixelRatio,aspect:NaN};
function resetCameraMotion(){
  cameraMotion.airTime=0;cameraMotion.landingTime=0;
  cameraMotion.cockpit=false;cameraMotion.chaseYaw=null;
}
function syncCameraViewport(){
  const width=innerWidth,height=innerHeight,pixelRatio=devicePixelRatio;
  if(width<1||height<1)return;
  if(width===cameraViewport.width&&height===cameraViewport.height&&pixelRatio===cameraViewport.pixelRatio)return;
  Object.assign(cameraViewport,{width,height,pixelRatio});
  camera.aspect=width/height;
  setSceneResolution(GFX_PRESETS[gfxPreset],true);
}
const cockpitDash=$('cockpitDash'),cockpitRev=$('cockpitRev');
function updateCockpitDash(){
  if(cockpitDash.hidden)return;
  $('cockpitGear').textContent=car.gear<0?'R':car.gear===0?'N':String(car.gear);
  $('cockpitSpeed').textContent=Math.round(Math.abs(car._speedFwd||0)*3.6)+' km/h';
  $('cockpitRPM').textContent=Math.round(car.rpm)+' rpm';
  const fraction=clamp(car.rpm/spec.redline,0,1);
  cockpitRev.style.setProperty('--rev-fill',Math.round(fraction*12)/12*100+'%');
  cockpitDash.classList.toggle('at-cut',car.engineCut>.1||fraction>.96);
}
// Three.js mide el campo vertical. En horizontal móvil se encuadra la
// pista por su apertura horizontal sin recortar los instrumentos en exceso.
function drivingFov(aspect,mode,landscape=false){
  const cockpit=mode==='formula'||mode==='cockpit';
  const vertical=mode==='formula'?70:mode==='cockpit'?64:mode==='overhead'?62:57;
  const horizontal=mode==='formula'?66:mode==='cockpit'?59:mode==='overhead'?50:52;
  const toVertical=degrees=>2*Math.atan(Math.tan(degrees*Math.PI/360)/aspect)*180/Math.PI;
  const landscapeHorizontal=mode==='formula'?98:mode==='cockpit'?92:86;
  const base=landscape&&mode!=='overhead'
    ?clamp(toVertical(landscapeHorizontal),cockpit?54:45,vertical):vertical;
  const maximum=Math.min(aspect<1?100:vertical,toVertical(112));
  return Math.min(Math.max(base,toVertical(horizontal)),maximum);
}
function updateCameraMotion(dt,cockpit){
  if(!cockpit){
    cameraMotion.airTime=0;cameraMotion.landingTime=0;cameraMotion.cockpit=false;
    return;
  }
  const grounded=car.wheels.some(w=>!w.lost&&w.contact);
  if(!grounded)cameraMotion.airTime+=dt;
  else{
    if(cameraMotion.airTime>.08)cameraMotion.landingTime=.28;
    cameraMotion.airTime=0;
  }
  cameraMotion.landingTime=Math.max(0,cameraMotion.landingTime-dt);
}
function updateChaseCamera(dt,live){
  const lookY=view.pos.y+1;
  if(camMode===2){
    camera.position.set(view.pos.x,view.pos.y+26,view.pos.z+.5);
    camera.lookAt(view.pos.x,lookY,view.pos.z);
    return;
  }
  const portraitWeight=1-sstep(.45,1,camera.aspect);
  const back=(camMode===0?9.5:17)*(1+.28*portraitWeight);
  const height=(camMode===0?3.4:7)*(1+.18*portraitWeight);
  cameraBack.set(0,0,1).applyQuaternion(view.quat);
  let yaw=cameraMotion.chaseYaw??0;
  if(cameraBack.x**2+cameraBack.z**2>.01){
    const target=Math.atan2(cameraBack.x,cameraBack.z);
    const delta=target-yaw;
    yaw=cameraMotion.chaseYaw===null||!live?target:
      yaw+Math.atan2(Math.sin(delta),Math.cos(delta))*(-Math.expm1(-dt/.12));
  }
  cameraMotion.chaseYaw=yaw;
  // Amortiguar el rumbo sin retrasar el desplazamiento junto al coche.
  camera.position.set(view.pos.x+Math.sin(yaw)*back,view.pos.y+height,view.pos.z+Math.cos(yaw)*back);
  camera.lookAt(view.pos.x,lookY,view.pos.z);
}
function updateGameCamera(rawDt,tmMode){
  syncCameraViewport();
  const driving=!noclip.on&&!orbit.on&&camMode!==2;
  const cockpit=camMode===3&&driving;
  const authoredView=cockpit?spec.driverView:null;
  const mode=cockpit?(authoredView?'formula':'cockpit'):camMode===2&&!orbit.on&&!noclip.on?'overhead':driving?'chase':'free';
  const dt=clamp(rawDt,0,.05);
  updateCameraMotion(dt,cockpit);
  if(mode!=='chase')cameraMotion.chaseYaw=null;
  const landscape=camera.aspect>1&&(compactRender||document.body.classList.contains('landscape'));
  const fov=drivingFov(camera.aspect,mode,landscape);
  const near=cockpit?(authoredView?.near??.065):.1;
  if(Math.abs(camera.fov-fov)>.02||camera.near!==near||cameraViewport.aspect!==camera.aspect){
    camera.fov=fov;camera.near=near;cameraViewport.aspect=camera.aspect;
    camera.updateProjectionMatrix();
  }
  if(cockpitDash.hidden!==!authoredView){
    cockpitDash.hidden=!authoredView;
    updateCockpitDash();
  }
  /* NOCLIP (12-input): la cámara vuela libre, desacoplada del
     vehículo y de la simulación — se actualiza con rawDt en
     cada frame, así que funciona también con el tiempo pausado
     o en el pasado. Al desactivarlo se restituye la vista elegida. */
  if(noclip.on){
    updateNoclip(rawDt);
    return;
  }
  if(orbit.on){
    const horizontal=Math.cos(orbit.pitch)*orbit.dist;
    camera.position.set(view.pos.x+Math.sin(orbit.yaw)*horizontal,
      view.pos.y+Math.sin(orbit.pitch)*orbit.dist+.4,view.pos.z+Math.cos(orbit.yaw)*horizontal);
    camera.lookAt(view.pos.x,view.pos.y+.8,view.pos.z);
    return;
  }
  if(camMode===3){
    // Coordenadas de los ojos en metros respecto al origen físico del vehículo.
    // Copiar la pose interpolada mantiene el peralte y funciona en el rebobinado.
    if(vehMesh.driverEyeLocal)cameraTarget.copy(vehMesh.driverEyeLocal);
    else if(authoredView)cameraTarget.fromArray(authoredView.fallbackEye);
    else if(spec.driverEye)cameraTarget.fromArray(spec.driverEye);
    else cameraTarget.set(0,spec.bodyH*.85,-spec.wheelbase*.1);
    camera.position.copy(cameraTarget.applyQuaternion(view.quat)).add(view.pos);
    // Los ojos siguen el coche; la mirada amortigua el cabeceo al aterrizar.
    if(!cameraMotion.cockpit||tmMode!=='live')cockpitRotation.copy(view.quat);
    else{
      const damping=cameraMotion.landingTime>0?.145:cameraMotion.airTime>0?.082:.047;
      cockpitRotation.slerp(view.quat,1-Math.exp(-dt/damping));
    }
    cameraMotion.cockpit=true;
    camera.quaternion.copy(cockpitRotation);camera.rotateX(authoredView?.pitch??-.035);
    return;
  }
  updateChaseCamera(dt,tmMode==='live');
}
