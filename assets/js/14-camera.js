/* ======== 14 · CÁMARA — persecución, órbita, conductor y noclip ======== */
'use strict';

const cameraTarget=V3(),cameraBack=V3();
const cockpitRotation=new THREE.Quaternion();
/* Auto-orientación en marcha (v118, gracia 2 s desde v121): gracia de 2 s tras despertar,
   velocidad angular capada con acercamiento exponencial, y zoom del
   usuario conservado en la persecución hasta cambiar de modo.
   Entrada en órbita (v119): al volver a la cámara libre, la cámara
   desliza desde donde está hasta la posición preferida del usuario
   (suavizado de entrada/salida, sin tirón), y el auto-orientado ya
   no destruye esa posición preferida. Entrega a persecución (v119):
   la persecución toma la posición exacta de la órbita — altura y
   distancia horizontal — así conserva la altura y el zoom del
   usuario, como en las primeras versiones. Salida manual de órbita
   (v122): volver a la persecución a mano (tecla O, botón de órbita
   o de cámara) también toma la posición exacta de la órbita, no los
   valores del modo — antes solo la entrega del auto-orientado
   sembraba la altura, y al salir a mano la cámara caía a la altura
   del modo. El primer cuadro tras la entrega usa el rumbo sembrado
   sin suavizar, para que el traspaso no salte a ninguna distancia. */
const CAM_ORBIT_GRACE=2,CAM_ORBIT_MAX_SPEED=.8,CAM_ORBIT_APPROACH=.5;
const cameraMotion={airTime:0,landingTime:0,cockpit:false,chaseYaw:null,orbitGrace:0,chaseDist:null,chaseCamMode:null,orbitGlide:null,orbitYawPref:null,chaseHeight:null,chaseFresh:false};
const cameraViewport={width:innerWidth,height:innerHeight,pixelRatio:devicePixelRatio,aspect:NaN};
function resetCameraMotion(){
  cameraMotion.airTime=0;cameraMotion.landingTime=0;
  cameraMotion.cockpit=false;cameraMotion.chaseYaw=null;
  cameraMotion.orbitGrace=0;cameraMotion.chaseDist=null;cameraMotion.chaseCamMode=null;
  cameraMotion.orbitGlide=null;cameraMotion.orbitYawPref=null;cameraMotion.chaseHeight=null;cameraMotion.chaseFresh=false;
}
/* Entrada en órbita (v119): siembra el deslizamiento de regreso a la
   cámara libre. Guarda la posición preferida (orbit.*) como destino y
   siembra orbit.* desde la posición actual de la cámara, para que el
   regreso sea continuo. Duración según la distancia a recorrer
   (0,5 s base + 0,45 s por radián, entre 0,6 s y 1,4 s; 90° ≈ 1,2 s).
   Sin deslizamiento si la cámara aún no se posicionó nunca (origen
   exacto = carga inicial): la órbita queda directamente en la
   preferida. */
function beginOrbitEntryGlide(){
  if(!camera||!view||!view.pos)return;
  if(camera.position.x===0&&camera.position.y===0&&camera.position.z===0)return;
  if(!Number.isFinite(orbit.yaw)||!Number.isFinite(orbit.pitch)||!Number.isFinite(orbit.dist))return;
  const rx=camera.position.x-view.pos.x,ry=camera.position.y-view.pos.y,rz=camera.position.z-view.pos.z;
  const horizontal=Math.hypot(rx,rz);
  const yaw=horizontal>.05?Math.atan2(rx,rz):orbit.yaw;
  const pitch=clamp(Math.atan2(ry-.4,horizontal),.06,1.35);
  const dist=clamp(Math.hypot(horizontal,ry-.4),4.5,30);
  const span=Math.max(Math.abs(Math.atan2(Math.sin(orbit.yaw-yaw),Math.cos(orbit.yaw-yaw))),Math.abs(orbit.pitch-pitch)*1.5,Math.abs(orbit.dist-dist)/15);
  cameraMotion.orbitGlide={y0:yaw,p0:pitch,d0:dist,y1:orbit.yaw,p1:orbit.pitch,d1:orbit.dist,t:0,dur:clamp(.5+.45*span,.6,1.4)};
  orbit.yaw=yaw;orbit.pitch=pitch;orbit.dist=dist;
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
  /* Altura y distancia de persecución (v119): al entregar el
     auto-orientado se siembran desde la órbita del usuario — la
     distancia horizontal cos(pitch)*dist y la altura
     sin(pitch)*dist+.4 — así la posición es exactamente la misma que
     la de la órbita en ese instante (sin salto) y la persecución
     conserva la altura y el zoom del usuario hasta cambiar de modo.
     Null = valores del modo. */
  const back=cameraMotion.chaseDist??(camMode===0?9.5:17)*(1+.28*portraitWeight);
  const height=cameraMotion.chaseHeight??(camMode===0?3.4:7)*(1+.18*portraitWeight);
  cameraBack.set(0,0,1).applyQuaternion(view.quat);
  let yaw=cameraMotion.chaseYaw??0;
  if(cameraMotion.chaseFresh){
    /* Entrega del auto-orientado (v122): el primer cuadro usa el
       rumbo sembrado tal cual, sin el paso del suavizado — así la
       posición no salta ni un centímetro en el traspaso, a
       cualquier distancia. Después el suavizado sigue normal. */
    cameraMotion.chaseFresh=false;
  }else if(cameraBack.x**2+cameraBack.z**2>.01){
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
  /* El zoom y la altura conservados solo viven dentro de un modo de
     persecución: al cambiar de modo (0↔1, o a conductor/cenital)
     vuelven a los valores del modo. */
  if(cameraMotion.chaseCamMode!==camMode){cameraMotion.chaseCamMode=camMode;cameraMotion.chaseDist=null;cameraMotion.chaseHeight=null;cameraMotion.chaseFresh=false;}
  /* Sin órbita no hay gracia que acumular: al entrar en órbita el
     temporizador siempre empieza de cero. */
  if(!orbit.on)cameraMotion.orbitGrace=0;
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
    /* AUTO-ORIENTACIÓN EN MARCHA (v118): con la cámara libre y el
       coche en marcha, la órbita vuelve sola detrás del coche, pero
       despacio y solo tras 2 s seguidos en marcha y sin tocar la
       cámara. Si el coche se para o el usuario vuelve a arrastrar,
       el temporizador se reinicia y la cámara se queda donde está.
       Al entregar, la persecución conserva el zoom del usuario
       (orbit.dist) hasta que cambie de modo de cámara. Solo en vivo
       y en los modos de persecución (0/1): parado, pausado,
       rebobinando, en conductor/cenital/noclip o con el dedo puesto,
       la cámara libre no se mueve. */
    let exitedOrbit=false;
    /* Un ajuste manual (arrastre/pellizco pone orbitAdjusted) cancela
       el deslizamiento de entrada al instante: el dedo manda desde
       ese cuadro, y descarta el yaw preferido guardado — la posición
       arrastrada pasa a ser la preferencia. */
    if(orbitAdjusted){cameraMotion.orbitGlide=null;cameraMotion.orbitYawPref=null;}
    const autoOrbitReady=(camMode===0||camMode===1)&&tmMode==='live'&&Math.abs(car._speedFwd||0)>1&&_pointers.size===0&&Number.isFinite(orbit.yaw);
    if(autoOrbitReady&&!cameraMotion.orbitGlide){
      cameraMotion.orbitGrace+=dt;
      if(cameraMotion.orbitGrace>=CAM_ORBIT_GRACE){
        /* El deslizamiento del yaw pisa la posición preferida del
           usuario: se guarda una vez al empezar y se restituye al
           entregar, así la cámara libre sobrevive al auto-orientado. */
        if(cameraMotion.orbitYawPref==null)cameraMotion.orbitYawPref=orbit.yaw;
        cameraBack.set(0,0,1).applyQuaternion(view.quat);
        const target=Math.atan2(cameraBack.x,cameraBack.z);
        const delta=Math.atan2(Math.sin(target-orbit.yaw),Math.cos(target-orbit.yaw));
        /* Velocidad angular capada (0,8 rad/s) con acercamiento
           exponencial cerca del objetivo (constante 0,5 s): sin
           tirón inicial y aterrizaje suave. 90° tardan ~2,5 s. */
        const speed=Math.min(CAM_ORBIT_MAX_SPEED,Math.abs(delta)/CAM_ORBIT_APPROACH);
        orbit.yaw+=Math.sign(delta)*Math.min(Math.abs(delta),speed*dt);
        const remainder=Math.atan2(Math.sin(target-orbit.yaw),Math.cos(target-orbit.yaw));
        if(Math.abs(remainder)<.05){
          /* Entrega órbita→persecución (v119): la persecución toma
             la posición exacta de la órbita — rumbo (chaseYaw),
             distancia horizontal cos(pitch)*dist y altura
             sin(pitch)*dist+.4 — así no hay salto y la persecución
             conserva la altura y el zoom del usuario, como en las
             primeras versiones. */
          cameraMotion.chaseYaw=orbit.yaw;
          cameraMotion.chaseDist=Math.cos(orbit.pitch)*orbit.dist;
          cameraMotion.chaseHeight=Math.sin(orbit.pitch)*orbit.dist+.4;
          cameraMotion.chaseFresh=true;
          if(Number.isFinite(cameraMotion.orbitYawPref))orbit.yaw=cameraMotion.orbitYawPref;
          cameraMotion.orbitYawPref=null;
          setOrbit(false);exitedOrbit=true;
        }
      }
    }else if(!autoOrbitReady){cameraMotion.orbitGrace=0;}
    if(!exitedOrbit){
      /* DESLIZAMIENTO DE ENTRADA (v119): al volver a la órbita la
         cámara desliza desde donde está hasta la posición preferida
         (suavizado de entrada/salida, llega exacta al final, sin
         cola asintótica). Mientras desliza, la gracia se mantiene:
         los 2 s de quietud cuentan una vez llegada. */
      const g=cameraMotion.orbitGlide;
      if(g){
        g.t+=dt;
        const u=clamp(g.t/g.dur,0,1),s=u*u*(3-2*u);
        orbit.yaw=g.y0+Math.atan2(Math.sin(g.y1-g.y0),Math.cos(g.y1-g.y0))*s;
        orbit.pitch=g.p0+(g.p1-g.p0)*s;
        orbit.dist=g.d0+(g.d1-g.d0)*s;
        if(u>=1)cameraMotion.orbitGlide=null;
      }
      const horizontal=Math.cos(orbit.pitch)*orbit.dist;
      camera.position.set(view.pos.x+Math.sin(orbit.yaw)*horizontal,
        view.pos.y+Math.sin(orbit.pitch)*orbit.dist+.4,view.pos.z+Math.cos(orbit.yaw)*horizontal);
      camera.lookAt(view.pos.x,view.pos.y+.8,view.pos.z);
      return;
    }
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
