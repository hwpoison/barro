'use strict';
/* ---------------- INPUT ---------------- */
const keys={};
let camMode=0; const CAMNAMES=['persecución','lejana','cenital'];
/* Free-orbit camera: drag on the 3D canvas only (UI/pedals are separate
   elements, so orbiting never fights the driving controls). */
const orbit={on:false,yaw:null,pitch:0.42,dist:11};
let orbitAdjusted=false;
/* ---- Cámara NOCLIP (vuelo libre) ----------------------------------
   El botón 🎥 de la esquina superior (#tNoclip, junto a ⛶) desata
   la cámara del vehículo: vuela libre por el mapa para explorarlo
   sin estar atada al coche, y al apretarlo de nuevo se restaura
   la cámara de persecución (la rama normal de 14-main vuelve a
   mandar en el frame siguiente). Al activarse hereda la posición
   y la dirección de mirada actuales de la cámara, así no hay
   salto. Controles: arrastrar sobre el escenario MIRA (yaw/pitch);
   W A S D / flechas desplazan en el plano de la mirada; Espacio o
   E sube, Q o C baja; Shift vuela rápido; la rueda avanza o
   retrocede sobre la mirada. EN TÁCTIL manda el JOYSTICK
   ANALÓGICO
   (#ncPad en index.html): al activarse el noclip se ocultan TODOS
   los botones de la interfaz (clase .noclip-on en el body, CSS de
   main.css — el único botón que queda es el propio 🎥, para
   salir) y aparece el joystick abajo a la izquierda — un vector
   continuo: la cámara se mueve en la dirección del pulgar y con
   velocidad proporcional a cuánto se lo desplaza de la base, nada
   de direcciones discretas — con subir/bajar abajo a la derecha: un
   dedo mantiene el joystick para moverse MIENTRAS el otro dedo
   arrastra sobre el escenario para mirar — multitáctil real,
   porque el joystick captura su propio puntero y la mirada sigue a UN puntero del canvas
   (_ncLookId, el primero que toca el escenario). Al desactivar el
   noclip la clase se va y todos los botones vuelven tal como
   estaban (el ocultado es solo CSS: ningún display inline se
   toca). updateNoclip corre con rawDt (tiempo real) desde la
   sección de cámara de 14-main, FUERA de la simulación: funciona
   igual con el tiempo pausado o en el pasado, para explorar el
   mapa tranquilo. Mientras está activo, las teclas de manejo no
   llegan al coche (readKeys sale temprano y los atajos C/O/E/Q
   quedan gated) y los pedales quedan ocultos con el resto. */
const noclip={on:false,pos:V3(0,6,16),yaw:0,pitch:-0.15,speed:14};
/* Estado táctil de vuelo: subir/bajar siguen como botones
   (bindTouch de #ncUp/#ncDown, abajo) y el MOVIMIENTO en el plano
   es el JOYSTICK ANALÓGICO ncJoy — vector continuo x (lateral) /
   y (avance), cada uno en −1..1 tras la zona muerta, que escribe
   el cableado del joystick más abajo y lee updateNoclip junto a
   las teclas. ncJoy.id es el puntero dueño del joystick mientras
   se lo arrastra (null = suelto, vector en cero). Y puntero
   de mirada: el primer puntero que toca el canvas en noclip es el
   que rota la cámara al arrastrar; los demás toques del canvas no
   rotan ni avanzan (el avance con dos dedos se reemplazó por el
   joystick: con el joystick presente, un segundo dedo en el escenario ya no
   debe empujar la cámara, solo mirar con el primero). */
const ncPad={up:false,down:false};
const ncJoy={x:0,y:0,id:null};
let _ncLookId=null;
const _ncDir=V3(), _ncRight=V3(), _ncMove=V3(), _ncLook=V3();
function setNoclip(on){
  if(on===noclip.on){ if(typeof syncNoclipUI==='function')syncNoclipUI(); return; }
  noclip.on=on;
  /* Entrar o salir del vuelo libre es manipular la cámara (v121):
     el auto-orientado espera 2 s nuevos al volver a la órbita. */
  if(typeof cameraMotion!=='undefined')cameraMotion.orbitGrace=0;
  if(on){
    noclip.pos.copy(camera.position);
    camera.getWorldDirection(_ncDir);
    noclip.yaw=Math.atan2(-_ncDir.x,-_ncDir.z);
    noclip.pitch=Math.asin(clamp(_ncDir.y,-1,1));
  } else {
    /* Al salir: ningún dedo fantasma queda «apretando» subir/bajar ni
       el joystick queda desplazado, y ningún puntero queda dueño
       de la mirada. */
    ncPad.up=ncPad.down=false;
    ncJoy.x=0; ncJoy.y=0; ncJoy.id=null;
    const th=document.getElementById('ncJoyThumb'); if(th)th.style.transform='';
    const jy=document.getElementById('ncJoy'); if(jy)jy.classList.remove('held');
    _ncLookId=null;
  }
  if(typeof syncNoclipUI==='function')syncNoclipUI();
  updateCamBtn();
}
function updateNoclip(rawDt){
  if(!noclip.on)return;
  const sp=noclip.speed*((keys.ShiftLeft||keys.ShiftRight)?2.6:1);
  _ncDir.set(-Math.sin(noclip.yaw)*Math.cos(noclip.pitch),Math.sin(noclip.pitch),-Math.cos(noclip.yaw)*Math.cos(noclip.pitch));
  _ncRight.set(-_ncDir.z,0,_ncDir.x).normalize();
  _ncMove.set(0,0,0);
  if(keys.KeyW||keys.ArrowUp)_ncMove.add(_ncDir);
  if(keys.KeyS||keys.ArrowDown)_ncMove.sub(_ncDir);
  if(keys.KeyD||keys.ArrowRight)_ncMove.add(_ncRight);
  if(keys.KeyA||keys.ArrowLeft)_ncMove.sub(_ncRight);
  /* Joystick analógico: vector continuo — dirección según el
     ángulo del pulgar y magnitud (velocidad) según su distancia
     al centro de la base, ya con zona muerta aplicada al leerlo. */
  if(ncJoy.y)_ncMove.addScaledVector(_ncDir,ncJoy.y);
  if(ncJoy.x)_ncMove.addScaledVector(_ncRight,ncJoy.x);
  if(keys.Space||keys.KeyE||ncPad.up)_ncMove.y+=1;
  if(keys.KeyQ||keys.KeyC||ncPad.down)_ncMove.y-=1;
  /* (El avance táctil con dos dedos en el escenario se eliminó:
     lo reemplaza el joystick analógico — un dedo en el joystick
     mueve la cámara y el otro dedo en el escenario es SOLO mirada.) */
  /* La MAGNITUD manda en la velocidad (tope 1): con teclas el
     vector vale 1 (o √2 en diagonal, recortado a 1) como siempre,
     y con el joystick un desplazamiento a mitad de recorrido vuela
     a mitad de velocidad — movimiento proporcional de verdad, no
     solo dirección continua. */
  const mag=Math.min(1,_ncMove.length());
  if(mag>1e-4){
    _ncMove.normalize().multiplyScalar(sp*mag*rawDt);
    noclip.pos.add(_ncMove);
  }
  /* Límites del vuelo: el cuadrado de siempre, abierto al este
     sobre la pista de velocidad (APRON, 03-terrain) igual que el
     borde físico del coche en 11-physics. */
  if(car.pos.x>=LAG.minX-8){
    noclip.pos.x=clamp(noclip.pos.x,LAG.minX,LAG.maxX);noclip.pos.z=clamp(noclip.pos.z,-LAG.maxZ,LAG.maxZ);
  }else if(car.pos.x>=OVAL.minX-5){
    noclip.pos.x=clamp(noclip.pos.x,OVAL.minX,OVAL.maxX);
    noclip.pos.z=clamp(noclip.pos.z,-OVAL.maxZ,OVAL.maxZ);
  }else{
  if(noclip.pos.x>88)noclip.pos.z=clamp(noclip.pos.z,-62,62);
  noclip.pos.x=clamp(noclip.pos.x,-88,Math.abs(noclip.pos.z)<=62?APRON.x1-2:88);
  noclip.pos.z=clamp(noclip.pos.z,-88,88);
  }
  const floor=car.pos.x>=LAG.minX-8?lagHill(noclip.pos.x,noclip.pos.z):0;
  noclip.pos.y=clamp(noclip.pos.y,floor+.3,floor+60);
  camera.position.copy(noclip.pos);
  _ncLook.copy(noclip.pos).add(_ncDir);
  camera.lookAt(_ncLook);
}
function setOrbit(on,persist=true){
  if(on&&noclip.on)setNoclip(false); // activar la órbita apaga el noclip
  const changed=orbit.on!==on;
  orbit.on=on;
  if(on&&orbit.yaw===null){
    _tmp.set(0,0,1).applyQuaternion(car.quat);
    orbit.yaw=Math.atan2(_tmp.x,_tmp.z);
  }
  if(persist&&changed)storeOrbitPreference();
  /* Entrada en órbita (v119): después de guardar la preferida, el
     deslizamiento siembra orbit.* desde la cámara actual para volver
     a la cámara libre sin salto. Al entrar, la gracia del
     auto-orientado siempre empieza de cero (antes dependía de que
     pasara un cuadro con la órbita apagada). */
  if(on&&changed){
    if(typeof cameraMotion!=='undefined')cameraMotion.orbitGrace=0;
    if(typeof beginOrbitEntryGlide==='function')beginOrbitEntryGlide();
  }
  /* Salida de órbita a persecución (v122): la persecución toma la
     posición exacta de la órbita — distancia horizontal y altura —
     así al volver a la persecución a mano (tecla O, botón de órbita
     o de cámara) la cámara no cae a los valores del modo: conserva
     el ángulo de altura y el zoom del usuario. El rumbo solo se
     siembra si el auto-orientado no lo sembró ya en este cuadro
     (chaseFresh): en la entrega, el rumbo es el suavizado hacia
     atrás, no el preferido guardado. En la entrega esto re-siembra
     distancia y altura con los mismos valores (idempotente). */
  if(!on&&changed&&(camMode===0||camMode===1)&&!noclip.on&&typeof cameraMotion!=='undefined'){
    cameraMotion.chaseDist=Math.cos(orbit.pitch)*orbit.dist;
    cameraMotion.chaseHeight=Math.sin(orbit.pitch)*orbit.dist+.4;
    if(!cameraMotion.chaseFresh)cameraMotion.chaseYaw=orbit.yaw;
  }
  const b=$('btnOrbit');
  if(b){
    b.setAttribute('aria-pressed',String(on));
    const label=b.querySelector('.lbl');
    if(label)label.textContent=on?'Cámara libre fija · Volver a la vista anterior (O)':'Cámara libre: orbitá arrastrando (O)';
  }
  updateCamBtn();
}
const _pointers=new Map(); let _pinchD=0;
/* Posición de apoyo de cada dedo (v119): la órbita solo se enciende
   con un arrastre deliberado — el desplazamiento neto desde el apoyo
   debe superar ORBIT_DRAG_SLOP. Un pulgar apoyado sobre el lienzo
   (o un roce al pulsar un pedal, que cae fuera del botón de 64 px)
   tiembla unos pocos píxeles, y antes bastaban 2 px de un solo
   evento para encender la órbita "sola". */
const _downPos=new Map(); const ORBIT_DRAG_SLOP=12;
const _cv=renderer.domElement;
/* ---- Vehicle grab with the mouse/touch — physical, by the point ----
   A press that lands ON the vehicle model (raycast against
   vehMesh.grp, wheels and chassis included) grabs the car BY THE
   CLICKED POINT: the point is stored in vehicle-local space and,
   while held, a spring inside the physics step (11-physics) pulls
   THAT point toward the pointer target with the force applied at
   the point itself — so the body pendulums, twists and can be
   flipped over depending on where it is held, exactly like
   picking the real car up by that spot.
   The target moves in 3D: pointer motion drags it over the
   camera-facing plane through the grab point (sideways AND up —
   the car can be lifted clean off the ground), and the mouse
   wheel while holding pushes the target toward/away from the
   camera (depth). Physics is NEVER suspended: on release the
   spring simply lets go and the car keeps whatever velocity and
   spin it had. A press that misses the car changes nothing: the
   orbit behaviour below runs exactly as before. */
const carGrab={active:false,pointerId:-1,local:V3(),target:V3()};
// Agarre por punto local. Un cartel anclado exige un arrastre intencional.
const bodyGrab={body:null,pointerId:-1,engaged:false,startX:0,startY:0,local:V3(),target:V3()};
function releaseBodyGrab(){
  bodyGrab.body=null;bodyGrab.pointerId=-1;bodyGrab.engaged=false;
  _cv.style.cursor='';
}
const _ray=new THREE.Raycaster(), _ndc=new THREE.Vector2(), _dragP=V3();
const _grabPlane=new THREE.Plane(), _grabN=V3(), _grabQ=new THREE.Quaternion();
function _setRay(e){
  // El área interactiva coincide con la imagen que queda tras el recorte.
  const r=container.getBoundingClientRect();
  _ndc.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);
  _ray.setFromCamera(_ndc,camera);
}
function _dragPoint(e,target){
  _setRay(e);
  // drag plane: through the current target, facing the camera, so
  // moving the pointer up on screen lifts the held body in the world
  camera.getWorldDirection(_grabN);
  _grabPlane.setFromNormalAndCoplanarPoint(_grabN,target);
  return !!_ray.ray.intersectPlane(_grabPlane,_dragP);
}
function _grabPoint(e){ return _dragPoint(e,carGrab.target); }
function _clampTarget(t){
  t.x=clamp(t.x,-86,86);
  t.z=clamp(t.z,-86,86);
  t.y=clamp(t.y,0.15,26);
}
function _clampGrabTarget(){ _clampTarget(carGrab.target); }
function clampBodyGrabTarget(){
  const t=bodyGrab.target;
  t.x=clamp(t.x,-BODY_LIM_X,BODY_LIM_X);
  t.z=clamp(t.z,-BODY_LIM_Z,BODY_LIM_Z);
  const ground=groundHeight(t.x,t.z);
  t.y=clamp(t.y,ground+.15,ground+26);
}
_cv.addEventListener('pointerdown',e=>{
  /* Apoyar el dedo en el lienzo es manipular la cámara (v121):
     reinicia la gracia del auto-orientado al instante, aunque el
     toque dure menos de un cuadro (la puerta por _pointers solo lo
     ve si corre un cuadro con el dedo puesto). No toca orbitYawPref:
     el yaw no cambió todavía y la preferida sigue válida. */
  if(typeof cameraMotion!=='undefined')cameraMotion.orbitGrace=0;
  _pointers.set(e.pointerId,{x:e.clientX,y:e.clientY}); _downPos.set(e.pointerId,{x:e.clientX,y:e.clientY}); _cv.setPointerCapture(e.pointerId);
  if(noclip.on&&_ncLookId===null)_ncLookId=e.pointerId; // el primer dedo en el escenario es el de MIRAR (el del pad nunca llega al canvas: es otro elemento)
  if(!noclip.on&&!carGrab.active&&!bodyGrab.body&&(e.button===undefined||e.button===0)&&vehMesh?.grp){
    _setRay(e);
    const roots=new Map([[vehMesh.grp,null]]);
    for(const o of BODIES){
      if(!o.dead&&o.mesh.visible&&(o.rock||o.kind==='sign'))roots.set(o.mesh,o);
    }
    for(const {object,point} of _ray.intersectObjects([...roots.keys()],true)){
      let root=object;
      while(root?.visible&&!roots.has(root))root=root.parent;
      if(!root?.visible)continue;
      const o=roots.get(root);
      if(o){
        bodyGrab.body=o;bodyGrab.pointerId=e.pointerId;
        bodyGrab.startX=e.clientX;bodyGrab.startY=e.clientY;
        bodyGrab.engaged=!isAnchored(o);
        bodyGrab.target.copy(point);
        o.mesh.worldToLocal(bodyGrab.local.copy(point));
      }else{
        carGrab.active=true;carGrab.pointerId=e.pointerId;
        carGrab.target.copy(point);
        carGrab.local.copy(point).sub(car.pos).applyQuaternion(_grabQ.copy(car.quat).invert());
        car.asleep=false;car.restT=0;
      }
      _cv.style.cursor='grabbing';
      break;
    }
  }
});
_cv.addEventListener('pointermove',e=>{
  if(!_pointers.has(e.pointerId))return;
  const prev=_pointers.get(e.pointerId);
  const dx=e.clientX-prev.x, dy=e.clientY-prev.y;
  _pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(carGrab.active&&e.pointerId===carGrab.pointerId){
    if(_grabPoint(e)){ carGrab.target.copy(_dragP); _clampGrabTarget(); }
    return; // the grab owns this pointer: no orbit while holding the car
  }
  if(bodyGrab.body&&e.pointerId===bodyGrab.pointerId){
    if(!bodyGrab.engaged&&Math.hypot(e.clientX-bodyGrab.startX,e.clientY-bodyGrab.startY)<4)return;
    if(_dragPoint(e,bodyGrab.target)){
      bodyGrab.engaged=true;
      bodyGrab.target.copy(_dragP);clampBodyGrabTarget();
    }
    return;
  }
  if(noclip.on){ // en noclip el arrastre es MIRAR: ni órbita ni agarres — rota SOLO el puntero de mirada (_ncLookId), así el dedo del pad (en su elemento) y cualquier otro toque no pelean con la rotación
    if(e.pointerId===_ncLookId){ noclip.yaw-=dx*0.0052; noclip.pitch=clamp(noclip.pitch-dy*0.0042,-1.45,1.45); }
    return;
  }
  if(!orbit.on){
    /* La órbita se enciende solo con un arrastre deliberado (v119):
       desplazamiento neto desde el apoyo mayor que ORBIT_DRAG_SLOP.
       Antes bastaban 2 px de un solo evento: un pulgar apoyado o un
       roce al pulsar un pedal encendía la órbita "sola". */
    const down=_downPos.get(e.pointerId);
    const moved=down?Math.hypot(e.clientX-down.x,e.clientY-down.y):Infinity;
    if(moved>ORBIT_DRAG_SLOP&&(e.pointerType==='mouse'||_pointers.size===1))setOrbit(true); else return;
  }
  if(_pointers.size===1){
    orbit.yaw-=dx*.0055;
    orbit.pitch=clamp(orbit.pitch+dy*.004,.06,1.35);
    orbitAdjusted=true;
    /* Cancelación síncrona (v121): el arrastre cancela al instante el
       deslizamiento de entrada y la preferida guardada, sin esperar al
       próximo cuadro — un arrastre más corto que un cuadro también
       manda. (El chequeo por orbitAdjusted en 14-camera sigue como
       respaldo.) */
    if(typeof cameraMotion!=='undefined'){cameraMotion.orbitGlide=null;cameraMotion.orbitYawPref=null;}
  }
  else if(_pointers.size===2){
    const pts=[..._pointers.values()];
    const d=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);
    if(_pinchD>0&&d>0){
      orbit.dist=clamp(orbit.dist*_pinchD/d,4.5,30);
      orbitAdjusted=true;
      if(typeof cameraMotion!=='undefined'){cameraMotion.orbitGlide=null;cameraMotion.orbitYawPref=null;}
    }
    _pinchD=d;
  }
});
const _endPointer=e=>{
  _pointers.delete(e.pointerId); _downPos.delete(e.pointerId); if(_pointers.size<2)_pinchD=0;
  if(e.pointerId===_ncLookId){ // soltó el dedo de mirada: pasa el mando al siguiente puntero del canvas, si queda alguno
    _ncLookId=null;
    if(noclip.on&&_pointers.size)_ncLookId=_pointers.keys().next().value;
  }
  if(orbitAdjusted&&!_pointers.size){storeOrbitPreference();orbitAdjusted=false;}
  if(carGrab.active&&e.pointerId===carGrab.pointerId){
    carGrab.active=false; carGrab.pointerId=-1; _cv.style.cursor='';
    // release: velocities are NOT touched — the car flies, falls or
    // keeps spinning with whatever the spring had given it
  }
  if(bodyGrab.body&&e.pointerId===bodyGrab.pointerId)releaseBodyGrab();
};
_cv.addEventListener('pointerup',_endPointer);
_cv.addEventListener('pointercancel',_endPointer);
_cv.addEventListener('lostpointercapture',_endPointer);
_cv.addEventListener('wheel',e=>{ e.preventDefault();
  if(noclip.on){ // en noclip la rueda avanza/retrocede sobre la mirada
    _ncDir.set(-Math.sin(noclip.yaw)*Math.cos(noclip.pitch),Math.sin(noclip.pitch),-Math.cos(noclip.yaw)*Math.cos(noclip.pitch));
    noclip.pos.addScaledVector(_ncDir,-Math.sign(e.deltaY)*2.2);
    noclip.pos.y=clamp(noclip.pos.y,0.3,60);
    return;
  }
  if(carGrab.active){ // while holding the car, the wheel is depth: push/pull the grab target along the view direction
    camera.getWorldDirection(_grabN);
    carGrab.target.addScaledVector(_grabN,-Math.sign(e.deltaY)*1.1); _clampGrabTarget(); return;
  }
  if(bodyGrab.body){
    if(!e.deltaY)return;
    bodyGrab.engaged=true;
    camera.getWorldDirection(_grabN);
    bodyGrab.target.addScaledVector(_grabN,-Math.sign(e.deltaY)*1.1);clampBodyGrabTarget();return;
  }
  /* La rueda es manipulación de la cámara (v121): reinicia la gracia
     del auto-orientado y cancela un ajuste en curso al instante — el
     zoom del usuario manda y el auto-orientado no pelea con él. Si
     hay un ajuste en marcha, el yaw queda donde va (sin salto) y la
     posición actual pasa a ser la preferencia, igual que al arrastrar. */
  if(typeof cameraMotion!=='undefined'){cameraMotion.orbitGrace=0;cameraMotion.orbitYawPref=null;}
  if(!orbit.on)setOrbit(true);
  const factor=1+Math.sign(e.deltaY)*.09;
  const g=(typeof cameraMotion!=='undefined')?cameraMotion.orbitGlide:null;
  if(g){
    /* Zum durante el deslizamiento de entrada (v119): el zoom mueve
       el destino, no la posición en vuelo — la cámara sigue
       deslizando hasta la preferida con el nuevo zoom, y se guarda
       el destino (no los valores en vuelo, que pisarían la
       preferida con el rumbo trasero). */
    g.d1=clamp(g.d1*factor,4.5,30);
    storePreference('orbit',{on:true,yaw:g.y1,pitch:g.p1,dist:g.d1});
  }else{
    orbit.dist=clamp(orbit.dist*factor,4.5,30);
    storeOrbitPreference();
  }
},{passive:false});
/* Pull-to-refresh / overscroll guard: block the browser gesture on the
   canvas and page, without touching pedal or panel behaviour. */
document.addEventListener('touchmove',e=>{ if(e.target===_cv||e.target===document.body)e.preventDefault(); },{passive:false});
document.addEventListener('gesturestart',e=>e.preventDefault());
addEventListener('keydown',e=>{
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();
  keys[e.code]=true;
  if(e.code==='KeyR'&&!e.repeat)restartCurrentMap();
  if(e.code==='KeyC'&&!noclip.on&&!e.repeat)cycleCamera(); // en noclip, C es «bajar»
  if(e.code==='KeyO'&&!noclip.on&&!e.repeat)setOrbit(!orbit.on);
  /* L tiene dos trabajos según el momento de la grabadora: con
     la historia en el pasado (el cursor detrás del presente) es
     el AVANCE mantenido de la grabadora — mantener para volver
     hacia el presente, soltar y queda en pausa en ese punto
     (keyup), espejo del punto — y el panel de tiempo aparece;
     EN VIVO (o pausado en el presente, sin nada que avanzar)
     sigue siendo el bloqueo de diferencial de siempre. La guarda
     de repetición evita que mantenerla puesta alterne el bloqueo
     sin parar mientras se recorre. */
  if(e.code==='KeyL'&&!e.repeat){
    if(typeof timeCtl!=='undefined'&&typeof timeHead==='function'&&typeof startTimeFwd==='function'&&timeCtl.cursor<timeHead()){ startTimeFwd(); if(typeof showTimePanel==='function')showTimePanel(); }
    else if(!spec.roadAssist){ opts.lock=!opts.lock; syncToggles();storeDrivingOptions(); }
  }
  if(!e.repeat&&e.code==='KeyT'&&typeof toggleSlowmo==='function')toggleSlowmo(); // cámara lenta on/off (panel in 13-ui)
  if(!e.repeat&&e.code==='Space'&&!noclip.on&&typeof timePedalPlay==='function')timePedalPlay(); // freno de mano por teclado (Espacio): también es play pausado en un punto del tiempo, igual que el botón táctil de la palanca
  if(!e.repeat&&!noclip.on&&(e.code==='KeyW'||e.code==='KeyS'||e.code==='ArrowUp'||e.code==='ArrowDown')&&typeof timePedalPlay==='function')timePedalPlay(); // ACELERAR/FRENO por teclado: en escritorio también son play pausado en un punto del tiempo (también en el pasado, con bifurcación), igual que los pedales táctiles ACELERAR/FRENO y que el Espacio; en vivo timePedalPlay no hace nada y la tecla maneja normal desde ese mismo instante (keys[] ya quedó en true)
  if(!e.repeat&&e.code==='KeyP'&&typeof toggleTimePause==='function')toggleTimePause(); // grabadora: pausa (15-time)
  if(!e.repeat&&e.code==='Comma'&&typeof startTimeRew==='function')startTimeRew(); // grabadora: rebobinar MIENTRAS se mantiene la tecla; al soltar, pausa (keyup)
  if(!e.repeat&&e.code==='Period'&&typeof startTimeFwd==='function')startTimeFwd(); // grabadora: avanzar MIENTRAS se mantiene la tecla (solo desde el pasado)
  /* ATAJOS DE TIEMPO DE ESCRITORIO (además de P / coma / punto,
     que siguen como están): J rebobina mantenido, K pausa/play,
     H cicla la cámara lenta — y al activarse cualquiera aparece
     el panel TIEMPO · GRABADORA (showTimePanel en 13-ui). La L
     (avanzar mantenido) vive arriba, junto a su otro trabajo de
     bloqueo. J y coma / L y punto comparten start/stop: soltar
     cualquiera de las dos teclas de un mismo sentido pausa en el
     punto alcanzado. */
  if(!e.repeat&&e.code==='KeyJ'&&typeof startTimeRew==='function'){ startTimeRew(); if(typeof showTimePanel==='function')showTimePanel(); } // grabadora: rebobinar MIENTRAS se mantiene J; al soltar, pausa (keyup)
  if(!e.repeat&&e.code==='KeyK'&&typeof toggleTimePause==='function'){ toggleTimePause(); if(typeof showTimePanel==='function')showTimePanel(); } // grabadora: pausa/play, espejo de P
  if(!e.repeat&&e.code==='KeyH'&&typeof cycleSlowmo==='function'){ cycleSlowmo(); if(typeof showTimePanel==='function')showTimePanel(); } // cámara lenta: cicla 0,50× → 0,25× → 1×, como el botón de la órbita móvil (la T sigue siendo el interruptor on/off)
  if(!e.repeat&&e.code==='KeyB'&&typeof sfxHorn==='function')sfxHorn(); // bocina elegida por Guille (10-sfx)
  if(!e.repeat&&e.code==='KeyM')setTransMode(transMode==='auto'?'manual':'auto');
  if(!e.repeat&&e.code==='KeyE'&&!noclip.on)shiftUp(); // en noclip, E es «subir»
  if(!e.repeat&&e.code==='KeyQ'&&!noclip.on)shiftDown(); // en noclip, Q es «bajar»
});
addEventListener('keyup',e=>{keys[e.code]=false;
  if(e.code==='Comma'&&typeof stopTimeScrub==='function')stopTimeScrub('rewind'); // soltar , = pausa en ese punto del rebobinado
  if(e.code==='Period'&&typeof stopTimeScrub==='function')stopTimeScrub('forward'); // soltar . = pausa en ese punto del avance
  if(e.code==='KeyJ'&&typeof stopTimeScrub==='function')stopTimeScrub('rewind'); // soltar J = pausa en ese punto del rebobinado
  if(e.code==='KeyL'&&typeof stopTimeScrub==='function')stopTimeScrub('forward'); // soltar L tras avanzar = pausa en ese punto; si la L actuó como bloqueo el modo no es 'forward' y esto no hace nada
});
function readKeys(){
  if(noclip.on){ // en noclip las teclas vuelan la cámara (updateNoclip), no manejan el coche
    input.throttle=0; input.brake=0; input.handbrake=false; input.steerKey=0; input.steerTarget=0;
    return;
  }
  const up=keys.KeyW||keys.ArrowUp, down=keys.KeyS||keys.ArrowDown;
  if(transMode==='manual'){
    // Gas is gas in whatever gear the lever holds (R rolls backwards, N only revs); S is purely brake.
    reverse=(manualGear===-1);
    input.throttle=up?1:0;
    input.brake=down?1:0;
  } else {
    // Auto: S at a standstill drops the lever into R, W puts it back in D.
    if(down&&(car._speedFwd||0)<0.6&&!up)autoLever='R';
    if(up)autoLever='D';
    reverse=(autoLever==='R');
    input.throttle=up?1:(reverse&&down?1:0);
    input.brake=(down&&!reverse)?1:0;
  }
  input.handbrake=!!keys.Space; // rear-wheel handbrake only; S / FRENO are the service brakes
  const l=keys.KeyA||keys.ArrowLeft, r=keys.KeyD||keys.ArrowRight;
  const target=(l?-1:0)+(r?1:0);
  input.steerKey=target;
  if(keys.ShiftLeft||keys.ShiftRight){if(spec.gearbox?.lowRange!==false&&!opts.low){opts.low=true;syncToggles();storeDrivingOptions();}}
}
/* MULTITÁCTIL REAL: cada control táctil (pedales, direccionales y
   freno de mano) se maneja con Pointer Events y lleva SU PROPIO
   conjunto de pointerIds. Ningún manejador usa un toque global ni
   cancela a los demás: un dedo puede quedar fijo en ACELERAR
   mientras otro aprieta la cámara lenta, rebobina o restaura, y
   cada botón recibe su pointerdown/up de forma independiente
   (antes esto iba con touchstart/mouse por elemento y los botones
   de acción con click, y con un dedo ocupado el segundo toque no
   llegaba). La captura de puntero es POR ELEMENTO y POR pointerId:
   el pointerup de ese dedo llega a su botón aunque se deslice
   fuera, sin tocar el estado de los otros controles. */
function bindTouch(id,on,off){
  const el=document.getElementById(id);
  if(!el)return; // a missing touch button must never break the boot
  el.style.touchAction='none';
  const held=new Set();
  el.addEventListener('pointerdown',e=>{
    e.preventDefault(); e.stopPropagation();
    held.add(e.pointerId);
    try{el.setPointerCapture(e.pointerId);}catch(_){}
    el.classList.add('held'); on();
  });
  const end=e=>{
    if(!held.delete(e.pointerId))return;
    if(held.size===0){ el.classList.remove('held'); off&&off(); }
  };
  el.addEventListener('pointerup',end);
  el.addEventListener('pointercancel',end);
  el.addEventListener('lostpointercapture',end);
  el.addEventListener('contextmenu',e=>e.preventDefault());
}
const touchState={gas:false,brake:false,left:false,right:false,hand:false};
bindTouch('tHand',()=>{
  touchState.hand=true;
  /* EL FRENO DE MANO TAMBIÉN ES PLAY durante el viaje en el
     tiempo: pausado en un punto del pasado, apretar la palanca
     despausa y reanuda la simulación EN VIVO desde ese instante
     exacto — la misma bifurcación que play, ACELERAR y FRENO —
     vía timePedalPlay (15-time), que además pliega sola la
     órbita de botones del tiempo al despausar. En vivo (o ya en
     el presente) no hace nada extra: la palanca es solo palanca
     y readTouch la aplica normal desde ese mismo instante. */
  if(typeof timePedalPlay==='function')timePedalPlay();
},()=>touchState.hand=false);
bindTouch('tGas',()=>{
  touchState.gas=true;
  /* ATAJO DE PLAY CON EL ACELERADOR: pausado en un punto del
     tiempo, pisar ACELERAR reanuda la simulación EN VIVO desde
     ese instante exacto — la misma bifurcación que el botón de
     play — y la órbita de tiempo se pliega sola. La decisión
     vive en timePedalPlay (15-time), junto a la máquina de
     estados: cubre la pausa en el pasado, la pausa en el
     presente y hasta el pedal pisado con el rebobinado aún en
     curso. Acá solo se llama: la cadena de guardas typeof y la
     condición exacta que vivía en este handler era la raíz de
     que el atajo fallara en la práctica. (15-time carga después
     que este módulo: la guarda typeof se resuelve al tocar, no
     al cargar.) El dedo queda apoyado y, ya en vivo, readTouch
     acelera normal desde ese mismo instante. */
  if(typeof timePedalPlay==='function')timePedalPlay();
},()=>touchState.gas=false);
/* --- Joystick ANALÓGICO de la cámara NOCLIP (#ncJoy) -----------
   Reemplaza a la cruz digital de direcciones discretas: el pulgar
   se apoya en la base y la DESPLAZA; el desplazamiento es un
   vector continuo que updateNoclip aplica tal cual — dirección =
   ángulo del pulgar, velocidad = distancia al centro (con zona
   muerta del 12 % reescalada, para que el centro sea un cero
   estable y el resto del recorrido sea proporcional). El thumb
   visual sigue al pulgar recortado al radio de la base. Cableado
   por puntero propio, como los pedales: el joystick captura SU
   dedo, así se puede mantener desplazado MIENTRAS el otro dedo
   arrastra sobre el canvas para mirar (_ncLookId) — multitáctil
   simultáneo de verdad. Al soltar, el vector vuelve a cero y el
   thumb al centro. Subir/bajar siguen como botones (bindTouch). */
const NC_JOY_R=42, NC_JOY_DEAD=0.12;
function _ncJoyApply(joy,thumb,e){
  const r=joy.getBoundingClientRect();
  let dx=e.clientX-(r.left+r.width/2), dy=e.clientY-(r.top+r.height/2);
  const d=Math.hypot(dx,dy);
  if(d>NC_JOY_R){ dx*=NC_JOY_R/d; dy*=NC_JOY_R/d; }
  let vx=dx/NC_JOY_R, vy=-dy/NC_JOY_R;
  const m=Math.hypot(vx,vy);
  if(m<NC_JOY_DEAD){ vx=0; vy=0; }
  else { const s=((m-NC_JOY_DEAD)/(1-NC_JOY_DEAD))/m; vx*=s; vy*=s; }
  ncJoy.x=vx; ncJoy.y=vy;
  if(thumb)thumb.style.transform='translate('+dx.toFixed(1)+'px,'+dy.toFixed(1)+'px)';
}
{
  const joy=document.getElementById('ncJoy'), thumb=document.getElementById('ncJoyThumb');
  if(joy){
    joy.style.touchAction='none';
    joy.addEventListener('pointerdown',e=>{
      e.preventDefault(); e.stopPropagation();
      if(ncJoy.id!==null)return;
      ncJoy.id=e.pointerId;
      try{joy.setPointerCapture(ncJoy.id);}catch(_){}
      joy.classList.add('held');
      _ncJoyApply(joy,thumb,e);
    });
    joy.addEventListener('pointermove',e=>{
      if(e.pointerId===ncJoy.id)_ncJoyApply(joy,thumb,e);
    });
    const joyEnd=e=>{
      if(e.pointerId!==ncJoy.id)return;
      ncJoy.id=null; ncJoy.x=0; ncJoy.y=0;
      joy.classList.remove('held');
      if(thumb)thumb.style.transform='';
    };
    joy.addEventListener('pointerup',joyEnd);
    joy.addEventListener('pointercancel',joyEnd);
    joy.addEventListener('lostpointercapture',joyEnd);
    joy.addEventListener('contextmenu',e=>e.preventDefault());
  }
}
bindTouch('ncUp',()=>ncPad.up=true,()=>ncPad.up=false);
bindTouch('ncDown',()=>ncPad.down=true,()=>ncPad.down=false);
bindTouch('tBrake',()=>{
  touchState.brake=true;
  /* EL FRENO DESPAUSA IGUAL QUE EL ACELERADOR: pausado en un
     punto del tiempo, pisar FRENO también es play — reanuda EN
     VIVO desde ese instante exacto (timePedalPlay en 15-time,
     con bifurcación si es el pasado) y la órbita de tiempo se
     pliega sola. El dedo queda apoyado y, ya en vivo, readTouch
     frena normal desde ese mismo instante. */
  if(typeof timePedalPlay==='function')timePedalPlay();
},()=>touchState.brake=false);
bindTouch('tLeft',()=>touchState.left=true,()=>touchState.left=false);
bindTouch('tRight',()=>touchState.right=true,()=>touchState.right=false);
function readTouch(){
  if(transMode==='manual'){
    if(touchState.gas)input.throttle=1; // direction comes from the lever gear (R/N/1..5)
    if(touchState.brake)input.brake=1;
  } else {
    if(touchState.gas){autoLever='D';reverse=false;input.throttle=1;}
    if(touchState.brake){ if((car._speedFwd||0)>0.6){input.brake=1;} else {autoLever='R';reverse=true;input.throttle=1;} }
  }
  if(!touchState.gas&&!touchState.brake&&!keys.KeyW&&!keys.KeyS&&!keys.ArrowUp&&!keys.ArrowDown&&!keys.Space){input.throttle=0;input.brake=0;}
  if(touchState.hand)input.handbrake=true;
  const t=(touchState.left?-1:0)+(touchState.right?1:0);
  input.steerTarget=clamp((input.steerKey||0)+t,-1,1);
}
