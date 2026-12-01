/* ======== 06 · DAÑOS — impactos, daños mecánicos, piezas y aceite ======== */
'use strict';
// El solver de 06-rigid-bodies entrega los impactos a damageAt().
const hp={frente:100,atras:100,izquierda:100,derecha:100,techo:100,bajos:100};
const HP_NAMES={frente:'Frente',atras:'Atrás',izquierda:'Izquierda',derecha:'Derecha',techo:'Techo',bajos:'Bajos'};
const dents=[]; let dentVersion=0, damageOn=true, simTime=0, lastHit=-9, lastConeTap=-9;
const hpf=k=>hp[k]/100;
/* ======== MOTOR MUERTO POR DAÑO (car.engineDead) ========
   El motor vive en el FRENTE (su foto aparece al volar el capó) y
   la potencia ya escala con hpf('frente') en 11-physics. Con daño
   severo el motor MUERE y no vuelve a arrancar hasta reparar:
   muere cuando la integridad GLOBAL (media de las 6 zonas) cae a
   ≤40% — el coche está destrozado por todas partes — o cuando el
   frente solo cae a ≤8% (vano motor destruido) aunque el resto
   aguante. Es un estado con pestillo: hp solo baja, así que una
   vez muerto ningún golpe lo «arregla»; solo repairVehicle()
   (🔧 Reparar, que también llama resetCar) lo revive. Mientras
   tanto: par motor = 0 (11-physics), las rpm caen a 0, el loop de
   audio se apaga con su sonido de motor muriendo (10-audio), el
   aviso de daños y la telemetría dicen MOTOR MUERTO, y sale humo
   denso del vano. El coche sigue siendo un cuerpo: rueda, lo
   empujan, lo arrastran y se lo puede agarrar con el mouse —
   simplemente no se mueve por sus propios medios. Con el daño
   desactivado (damageOn=false) nunca muere. */
const ENGINE_DEAD_AVG=40, ENGINE_DEAD_FRONT=8;
function damageGlobalHp(){ let s=0; for(const k in hp)s+=hp[k]; return s/6; }
function checkEngineDeath(){
  if(car.engineDead||!damageOn)return;
  const sump=sumpSpec();
  if(damageGlobalHp()>ENGINE_DEAD_AVG&&hp[engineZone()]>ENGINE_DEAD_FRONT&&!(car.oilLeak&&car.oilLitres<=0))return;
  car.engineDead=true;
  if(car.ignition&&typeof playEngineDying==='function')playEngineDying();
  if(typeof spawnSmoke==='function'){ // bocanada de humo oscuro del vano motor al morir
    const w=_dmgP.set(0,0.5,engineZ()).applyQuaternion(car.quat).add(car.pos);
    for(let k=0;k<9;k++)spawnSmoke(w.x+(Math.random()-0.5)*0.4,w.y,w.z+(Math.random()-0.5)*0.4,(Math.random()-0.5)*0.8,1.1+Math.random()*0.8,(Math.random()-0.5)*0.8,true);
  }
}
// Propiedades efectivas de conjuntos del juego (no fichas de homologación).
// Módulo y tensión en Pa; endurecimiento y deformación de fallo, adimensionales.
const shellMaterials={
  steel:{modulus:200e9,yieldStress:250e6,hardening:.18,failureStrain:.24},
  alloy:{modulus:70e9,yieldStress:175e6,hardening:.12,failureStrain:.16},
  laminate:{modulus:85e9,yieldStress:320e6,hardening:.04,failureStrain:.055}
};
const contactModulus={wood:9e9,metal:200e9,cement:32e9,rock:48e9,rubber:.04e9};
const PANEL_YIELD={techo:3,frente:7,atras:6,izquierda:4,derecha:4,bajos:10};
function shellMaterial(zone){
  const body=spec.structure;
  const m=body?.zones?.[zone]??(zone==='frame'?body?.frame:body?.skin);
  return typeof m==='object'&&m?m:shellMaterials[m]||shellMaterials.steel;
}
function panelYield(z){
  // Sección eficaz que transmite carga al plegarse la chapa.
  const gauge=spec.structure?.gauge??.001;
  return shellMaterial(z).yieldStress*gauge*spec.wid*.085*(spec.damageProfile?.yield?.[z]??PANEL_YIELD[z])/5;
}
function impactShare(zone,modulus){
  // Dos resortes en serie soportan la misma fuerza; el más flexible absorbe
  // más trabajo. La chapa plegada es más flexible que un bloque macizo.
  const skin=shellMaterial(zone),span=spec.structure?.panelSpan??spec.wid*.22;
  const k=skin.modulus*Math.sqrt((spec.structure?.gauge??.001)/span);
  return modulus/(modulus+k);
}
function impactModulus(mat,body){
  return body?.stone?.modulus??body?.impactModulus??contactModulus[mat]??(mat==null&&body?contactModulus.rubber:contactModulus.cement);
}
function crushResponse(zone,work,modulus){
  const mat=shellMaterial(zone),force=panelYield(zone);
  const span=spec.structure?.panelSpan??spec.wid*.22;
  const share=impactShare(zone,modulus);
  const elastic=span*mat.yieldStress/mat.modulus;
  const plastic=Math.max(0,work*share-.5*force*elastic);
  // Integral de F(x)=Fy*(1+h*x/span), invertida sin restas inestables.
  const travel=plastic/force;
  return 2*travel/(1+Math.sqrt(1+2*mat.hardening*travel/span));
}
function frameFailure(){
  const m=shellMaterial('frame');
  return spec.damageProfile?.frameBreak??(m.failureStrain*spec.wheelbase/(spec.structure?.railHeight??.18));
}
function zoneOf(local,dirLocal){
  const hw=spec.wid/2, hl=spec.len/2;
  return local.y>0.55&&dirLocal.y<-0.5?'techo':local.y<-0.15&&Math.abs(dirLocal.y)>0.6?'bajos':
    Math.abs(local.z)/hl>=Math.abs(local.x)/hw*0.9?(local.z<0?'frente':'atras'):(local.x<0?'izquierda':'derecha');
}
/* Añade o profundiza una abolladura. */
function existingDent(local,dir){return dents.find(d=>d.p.distanceToSquared(local)<(d.r*.45)**2&&d.d.dot(dir)>.7);}
function addDent(local,dir,depth,r,limit,near){
  if(near){ if(near.depth>=limit)return false; near.depth=Math.min(limit,near.depth+depth); near.r=Math.max(near.r,r); }
  else{ dents.push({p:local.clone(),d:dir.clone().normalize(),depth:Math.min(depth,limit),r,seed:Math.random()*100}); if(dents.length>40)dents.shift(); }
  dentVersion++; return true;
}
// Límites normalizados a la caja de la carrocería en pose de reposo.
// Un modelo puede declarar sus propios anclajes en spec.damageProfile.mounts.
const partMounts=[
  {part:'bumperF',zone:'frente',limit:50,max:[1,0.38,0.07],massFraction:0.008},
  {part:'hood',zone:'frente',limit:20,min:[0,0.36,0.028],max:[1,0.68,0.30],up:0.75,massFraction:0.012},
  {part:'bumperR',zone:'atras',limit:50,min:[0,0,0.93],max:[1,0.38,1],massFraction:0.008},
  {part:'rearPanel',label:'panel trasero',zone:'atras',limit:16,min:[0.08,0.38,0.92],max:[0.92,0.79,1],massFraction:0.013}
];
// Dos fijaciones por defecto, o posiciones normalizadas declaradas por el modelo.
// Los estados son inmutables para que dos capturas sanas compartan memoria.
let mountHealth={};
function pinLocal(m,i){
  const v=m.pins?.[i];
  if(v)return V3(v[0]*spec.wid,v[1]*spec.bodyH,v[2]*spec.len);
  return V3((i?1:-1)*spec.wid*0.36,m.part==='hood'?spec.bodyH*0.45:0,(m.zone==='frente'?-1:1)*spec.len*(m.part==='hood'?0.33:0.46));
}
function hitMounts(zone,local,depth){
  for(const m of vehicleMounts()){
    if(m.zone!==zone)continue;
    const before=mountHealth[m.part]||[1,1],next=before.slice();
    for(let i=0;i<2;i++){
      const dist=pinLocal(m,i).distanceTo(local)/Math.max(spec.wid*0.65,0.2);
      next[i]=Math.max(0,before[i]-depth*185/Math.max(1,100-m.limit)/(1+dist*dist));
    }
    mountHealth={...mountHealth,[m.part]:next};
    if(Math.min(...next)>0)continue;
    if(!partsLost[m.part]&&!pendingParts.includes(m.part))pendingParts.push(m.part);
    else if(Math.max(...next)===0){
      const body=debris.find(o=>o.pin?.part===m.part);if(body)body.pin=null;
    }
  }
}
function attachSurvivingPin(body,name,center){
  const health=mountHealth[name];
  if(!health||Math.max(...health)<=0)return;
  const mount=vehicleMounts().find(m=>m.part===name);
  const anchor=pinLocal(mount,health[0]>health[1]?0:1);
  body.pin={part:name,anchor,local:anchor.clone().sub(center)};
}
const pinAxes=[V3(1,0,0),V3(0,1,0),V3(0,0,1)];
function solvePin(d,dt){
  const pin=d.o.pin;if(!pin)return;
  const target=pin.anchor.clone().applyQuaternion(car.quat).add(car.pos);
  const actual=pin.local.clone().applyQuaternion(d.q).add(d.o.mesh.position);
  const c={a:d,b:carDyn,ra:actual.clone().sub(d.x),rb:target.clone().sub(carDyn.x)};
  const error=actual.sub(target);
  for(const n of pinAxes){
    const k=d.im+carDyn.im+angTerm(d,c.ra,n)+angTerm(carDyn,c.rb,n);
    const j=-(relVel(c,_rv).dot(n)+clamp(error.dot(n)*0.15/dt,-2,2))/k;
    _P.copy(n).multiplyScalar(j);
    impulse(d,c.ra,_P,1,d.v,d.w);impulse(carDyn,c.rb,_P,-1,car.vel,car.angVel);
  }
}

function vehicleMounts(){return spec.damageProfile?.mounts??partMounts;}
const defaultSump={zone:'frente',x:0,y:-0.14,z:-0.29,capacity:5,limit:48};
function sumpSpec(){return spec.damageProfile?.sump===false?null:(spec.damageProfile?.sump??defaultSump);}
// Viga longitudinal entre los ejes: la flexión plástica crece con el trabajo
// absorbido y el brazo de palanca. En los extremos domina la chapa local.
let frameState=null;
function frameLoad(local,dir,work){
  if(frameState?.split||work<=0)return;
  const span=spec.wheelbase, u=local.z/span+0.5;
  if(u<=0||u>=1)return;
  const transverse=Math.hypot(dir.x,dir.y);
  const m=shellMaterial('frame'),h=spec.structure?.railHeight??.18;
  // Momento plástico de los dos largueros (o sección equivalente del monocasco).
  const moment=m.yieldStress*(spec.structure?.railWall??.003)*h*h;
  const load=work*4*u*(1-u)*transverse/(moment*(spec.damageProfile?.frameStrength??1));
  if(load<0.035)return;
  chassisPoints(); // conservar el perfil en reposo antes de cambiar los vértices
  const old=frameState;
  // En una zona de flexión de longitud 2a, la deformación de la fibra
  // exterior es aproximadamente (h/2)*curvatura. Limitar la resultante
  // evita duplicar la flexión cuando un golpe llega en diagonal.
  const a=h;
  const maxSlope=2*a*m.failureStrain/h;
  const dx=(old?.x||0)+dir.x/transverse*load*.5;
  const dy=(old?.y||0)+dir.y/transverse*load*.5;
  const factor=Math.min(1,maxSlope/Math.max(1e-12,Math.hypot(dx,dy)));
  // El trabajo que supera la capacidad de doblarse sigue contando para
  // el fallo de la sección aunque ya no aumente la pendiente visible.
  frameState={z:old?.z??local.z,x:dx*factor,y:dy*factor,
    halfZone:a,strain:(old?.strain||0)+load,split:false};
  dentVersion++;
  for(const w of car.wheels)setCorner(w,w.corner||healthyCorner);
}
function warpFrame(p,f=frameState){
  if(!f)return p;
  if(f.seam){
    // Reunir las dos orillas en la misma costura; la caída suave conserva
    // la longitud fuera de la franja de triángulos que atraviesan el corte.
    const dz=p.z-f.z,band=.24,t=Math.max(0,Math.min(1,(Math.abs(dz)-band)/band));
    const edge=f.z+.025*Math.sin(5*p.y+2*p.x);
    p.z+=(edge-p.z)*(1-t*t*(3-2*t));
  }
  // Los ejes delimitan el tramo que flexiona. Tanto el desplazamiento
  // como su pendiente llegan a cero en ambos apoyos.
  const half=spec.wheelbase*.5, dz=p.z-f.z;
  const shortest=half-Math.abs(f.z);
  if(shortest<=0||Math.abs(p.z)>=half)return p;
  const sideSpan=half-(dz>=0?f.z:-f.z);
  const t=Math.abs(dz)/sideSpan;
  const rail=spec.structure?.railHeight??.18;
  const amplitude=Math.min(shortest/1.5,rail*1.5);
  const offset=amplitude*(1-t)*(1-t)*(1+2*t);
  p.x+=f.x*offset;p.y+=f.y*offset;
  return p;
}
function rearGone(z){return frameState?.split&&z>frameState.z;}
// La geometría final continúa disponible para el detector de contactos.
// El dibujo recorre desde la forma visible en el instante del nuevo golpe.
let crushMotion=null,releaseDue=null,lastContactDetail=-Infinity;
function crushFraction(time,motion=crushMotion){
  if(!motion)return 1;
  const u=clamp((time-motion.time)/motion.duration,0,1);
  return u*u*(3-2*u);
}
function beginCrush(depth){
  const old=crushMotion,f=crushFraction(simTime),previous=old?.marks||[];
  const marks=dents.map(d=>{
    const b=f<1?previous.find(p=>p.seed===d.seed):null;
    return {...d,depth:f<1?lerp(b?.depth||0,d.depth,f):d.depth,r:b?lerp(b.r,d.r,f):d.r};
  });
  let frame=frameState;
  if(frame&&f<1)frame={...frame,x:lerp(old.frame?.x||0,frame.x,f),y:lerp(old.frame?.y||0,frame.y,f)};
  const wheels=car.wheels.map((w,i)=>f<1?old.wheels[i].clone().lerp(w.local,f):w.local.clone());
  return {time:simTime,duration:clamp(0.045+0.045*depth,0.05,0.105),marks,frame,wheels};
}
function panelStroke(zone,local,span,mat){
  const skin=span*Math.sqrt(mat.failureStrain)*1.8;
  // Un golpe alto dispone también del recorrido de aplastamiento de la cabina.
  // El límite coincide con el desplazamiento máximo de shapeVertex.
  return zone==='techo'?Math.min(.6,skin+Math.max(0,local.y-spec.bodyH)*.5):skin;
}
function yieldPanel(zone,local,dir,depth){
  const mat=shellMaterial(zone),span=spec.structure?.panelSpan??spec.wid*.22;
  // Tras agotarse el recorrido local, el trabajo restante carga los anclajes y el bastidor.
  const fold=panelStroke(zone,local,span,mat);
  const near=zone==='bajos'?null:existingDent(local,dir);
  const remaining=Math.max(0,fold-(near?.depth||0));
  const localDepth=Math.min(depth,remaining),excess=depth-localDepth;
  const frameWork=excess*panelYield(zone)*(1+mat.hardening*(localDepth+.5*excess)/span);
  const visualStart=beginCrush(depth),version=dentVersion;
  hp[zone]=Math.max(0,hp[zone]-Math.min(1,(localDepth*.40+excess)/fold)*100);
  if(zone!=='bajos')addDent(local,dir,localDepth,clamp(span+Math.sqrt(localDepth*span),.16,spec.wid*.72),fold,near);
  frameLoad(local,dir,frameWork);
  loadFrame(local,dir,frameWork/panelYield(zone));
  hitMounts(zone,local,depth);
  if(dentVersion!==version){
    crushMotion=visualStart;
    if(releaseDue===null&&(pendingParts.length||frameState&&!frameState.split&&frameState.strain>=frameFailure()))
      releaseDue=simTime+visualStart.duration;
  }
  const sump=sumpSpec();
  if(sump&&(zone===sump.zone||zone==='bajos')&&hp[zone]<sump.limit){
    // Un golpe bajo lejos del cárter puede dañar el piso sin perforar el depósito.
    const dx=local.x/spec.wid-sump.x,dz=local.z/spec.len-sump.z;
    if(dx*dx+dz*dz<0.15)car.oilLeak=Math.max(car.oilLeak||0,(sump.limit-hp[zone])/sump.limit*0.16);
  }
  checkEngineDeath();
}
function damageAt(local,dirLocal,speed,mat,otherMass,contactEnergy,body){
  // local: punto en ejes del coche; dirLocal: hacia dónde se empuja la chapa; otherMass: omitido = inamovible
  if(!damageOn||speed<1.6)return;
  const m=vehicleMass(), mu=otherMass?m*otherMass/(m+otherMass):m;
  const zone=zoneOf(local,dirLocal);
  const energy=contactEnergy??(0.5*mu*speed*speed);
  const modulus=impactModulus(mat,body);
  const depth=crushResponse(zone,energy,modulus);
  if(depth<0.012)return;
  if(simTime-lastHit<0.18&&_dmgLast.distanceTo(local)<0.5)return;
  lastHit=simTime; _dmgLast.copy(local);
  yieldPanel(zone,local,dirLocal,depth);
  /* El sonido sigue al material que golpea: si es una ROCA, su
     propio one-shot de piedra ya suena por el pase de contactos
     del solver (rockImpactSounds, con la misma velocidad de
     acercamiento), así que aquí NO va el impacto genérico por
     niveles — disparar los dos metía el «clank» metálico anterior
     (la sartén / el golpe de metal) en el medio del golpe de
     piedra, el sonido a tubo de metal que reportó el usuario. */
  if(mat==='wood'&&!otherMass)playWoodContact(speed,m);
  else if(mat!=='rock'&&mat!=='wood')playImpactSound(speed,energy,0,mat);
  mechanicalHit(local,Math.sqrt(2*energy*impactShare(zone,modulus)/m),dirLocal,mat);
  const w=_dmgP.copy(local).applyQuaternion(car.quat).add(car.pos);
  if(mat)addScratch(w,car.vel,speed,mat);
  for(let k=0;k<Math.min(26,depth*80);k++)spawnParticle(w.x,w.y,w.z,(Math.random()-0.5)*4+car.vel.x*0.3,Math.random()*3.5,(Math.random()-0.5)*4+car.vel.z*0.3,
    k%3?0xffc45a:0x9aa0a6,0.3+Math.random()*0.5,9);
}
const _dmgLast=V3();
const _dmgP=V3();
/* ======== MECHANICAL DAMAGE: wheels and parts that come off ======== */
const debris=[], partsLost={bumperF:false,hood:false,bumperR:false};
/* Marca de las situaciones de prueba (13-ui): las rocas que spawnea
   el panel nacen con o.sit=true. Una pieza desprendida hereda la
   marca SOLO por causa, nunca por mera presencia: si el daño que la
   soltó vino de un cuerpo sit — el pase de contactos anota sitHitT
   cuando un cuerpo sit impacta o aplasta el coche — o si la soltó
   el propio panel («Perder una rueda» marca su pieza en el acto en
   13-ui; «Motor muerto» arma la ventana acotada sitDebrisT porque
   su desprendimiento se difiere vía pendingParts). Una pieza
   perdida en un choque ajeno, aunque haya una roca de situación
   tirada en el mundo, NO se marca. clearSitRemains borra SOLO los
   cuerpos marcados: las rocas, conos y señales del mundo, el
   vehículo y su daño quedan intactos. */
let sitDebrisT=-1e9, sitHitT=-1e9;
const PART_NAMES={bumperF:'parachoques delantero',hood:'capó',bumperR:'parachoques trasero'};
const pendingParts=[];
function addDebris(obj,vel,radius,spin,mass){
  scene.add(obj);
  /* Detached parts are bodies too: they join the registry and
     collide with rocks, cones, signs, the car and statics via
     the same passes (their own stepDebris keeps water buoyancy
     and ground handling, which are environment, not pair cases). */

  const piece=initBody({obj,mesh:obj,v:vel,vel,r:radius,R:radius,spin,ang:spin,rest:false,kind:'debris',
    mass:mass??(radius>0.2?24:15),cy:0,cyEff:0,holdMul:1,restOff:0,x:obj.position.x,z:obj.position.z,y:obj.position.y});
  piece.sit=(simTime-sitHitT>=0&&simTime-sitHitT<0.5)||(simTime-sitDebrisT>=0&&simTime-sitDebrisT<2); // resto de situación solo si la causa fue una situación (ver sitHitT/sitDebrisT)
  debris.push(piece);return piece;
}
function loseWheel(i){
  const w=car.wheels[i]; if(w.lost)return;
  w.lost=true; w.health=0; car.asleep=false;
  playMetalCrash(0.45);
  const g=vehMesh.wheelGroups[i]; vehMesh.grp.updateMatrixWorld(true);
  const copy=g.spinG.clone(true);
  // El golpe se resuelve antes del dibujo: usa la posición física de la maza.
  copy.position.copy(w.local);copy.position.y-=spec.travel+0.18-w.compression;
  copy.position.applyQuaternion(car.quat).add(car.pos);
  g.spinG.getWorldQuaternion(copy.quaternion);
  const velocity=pointVelocity(V3(),copy.position.clone().sub(car.pos));
  const axle=V3(1,0,0).applyQuaternion(copy.quaternion);
  const piece=addDebris(copy,velocity,spec.radius*0.8,axle.multiplyScalar(-w.omega).add(car.angVel));
  separateMass(piece,copy.position.clone().sub(car.pos).applyQuaternion(car.quat.clone().invert()));
  // La cubierta conserva su volumen efectivo y su historial al separarse.
  piece.displacement=tyreWidth(w)*Math.PI*spec.radius**2*0.7*0.8;
  piece.waterRadius=spec.radius;piece.waterProbe=w.waterProbe;w.waterProbe=null;

}
// Deformación permanente por esquina. El desplazamiento del anclaje se
// aplica a la geometría que consultan tanto suspensión como colisiones.
const healthyCorner=Object.freeze({rail:0,dx:0,dy:0,dz:0,toe:0,rim:0,spring:1,leak:0});
function setCorner(w,state){
  if(!w.origin)w.origin=w.local.clone();
  w.corner=state;w.local.copy(w.origin);w.local.x+=state.dx;w.local.y+=state.dy;w.local.z+=state.dz;warpFrame(w.local);
}
function tyreRadius(w){return spec.radius*(0.76+0.24*(w.pressure??1));}
function loadFrame(local,dir,depth){
  if(depth<0.045)return;
  for(const w of car.wheels){
    const base=w.origin||w.local,side=Math.sign(base.x);
    const along=(local.z-base.z)/(spec.wheelbase*0.62),across=(local.x-base.x)/(spec.track*0.80);
    const bend=Math.max(0,depth-0.045)*Math.exp(-along*along-across*across);
    if(bend<0.004)continue;
    const c=w.corner||healthyCorner,vertical=Math.abs(dir.y),lateral=Math.abs(dir.x);
    setCorner(w,{...c,rail:clamp(c.rail+bend,0,1),
      dx:clamp(c.dx+bend*(dir.x*0.11-side*vertical*0.045),-0.15,0.15),
      dy:clamp(c.dy+bend*dir.y*0.14,-0.18,0.18),dz:clamp(c.dz+bend*dir.z*0.14,-0.18,0.18),
      toe:clamp(c.toe+bend*(side*vertical*0.06+dir.x*0.12),-0.3,0.3),
      spring:clamp(c.spring-bend*vertical*0.55,0,1)});
    if(!w.lost)w.damper=Math.max(0,(w.damper??100)-bend*(vertical*55+lateral*10));
  }
}
function strikeWheel(w,speed,dir,hard){
  if(w.lost||speed<2.8)return;
  const c=w.corner||healthyCorner,load=Math.min(1.5,(speed-2.8)/9);
  const side=Math.sign(w.local.x),lateral=Math.abs(dir.x),vertical=Math.abs(dir.y);
  setCorner(w,{...c,toe:clamp(c.toe+(dir.x+side*dir.z*0.35)*load*0.12,-0.3,0.3),
    rim:clamp(c.rim+load*(0.12+0.38*lateral),0,1),
    spring:clamp(c.spring-load*(0.22*vertical+0.09),0,1),
    leak:Math.max(c.leak,hard&&speed>6?Math.min(0.8,(speed-6)*(0.025+0.04*lateral)):0)});
  w.damper=Math.max(0,(w.damper??100)-load*(10+35*vertical));
}
function mechanicalHit(local,speed,dir=V3(0,0,1),mat){
  car.wheels.forEach((w,i)=>{
    if(w.lost)return;
    const near=Math.hypot(local.x-w.local.x,(local.z-w.local.z)*0.8);
    if(near<1.05&&local.y<w.local.y+spec.radius*1.5){
      strikeWheel(w,speed*(1-near*0.45),dir,['rock','metal','cement'].includes(mat));
      w.health-=Math.max(0,speed-5.5)*10*(1.2-near*0.5);
      if(w.health<=0)loseWheel(i);
    }
  });
}
function sectionCollider(group){
  const bounds=new THREE.Box3(),boxes=Array.from({length:4},()=>new THREE.Box3());
  const wheels=[],v=V3();
  for(const mesh of group.children){
    if(mesh.userData.sectionWheel){wheels.push(mesh);continue;}
    mesh.geometry.computeBoundingBox();bounds.union(mesh.geometry.boundingBox);
  }
  const length=Math.max(0.01,bounds.max.z-bounds.min.z);
  for(const mesh of group.children){
    if(mesh.userData.sectionWheel)continue;
    const pos=mesh.geometry.attributes.position;
    for(let i=0;i<pos.count;i++){
      v.fromBufferAttribute(pos,i);
      boxes[clamp(Math.floor(4*(v.z-bounds.min.z)/length),0,3)].expandByPoint(v);
    }
  }
  const hulls=[];
  boxes.forEach((box,i)=>{
    if(box.isEmpty())return;
    box.min.z=bounds.min.z+i*length/4;box.max.z=box.min.z+length/4;
    hulls.push(boxPts(box.min,box.max));
  });
  for(const wheel of wheels){
    const pts=[],r=wheel.userData.sectionWheel,secW=(spec.tyreW?spec.tyreW[1]:tire.width); // la sección que se parte es la trasera: su ancho manda
    for(let i=0;i<10;i++)for(const side of [-1,1]){
      const a=i*Math.PI/5;
      pts.push(V3(side*secW/2,r*Math.sin(a),r*Math.cos(a)).applyQuaternion(wheel.quaternion).add(wheel.position));
    }
    hulls.push(pts);
  }
  const size=bounds.getSize(V3());
  return {center:V3(),density:1800,gyration2:Math.max(0.04,size.lengthSq()/12),hulls};
}

function detachPart(name){
  const section=name==='frameSection';
  if(partsLost[name]||section&&(!frameState||frameState.split))return;
  vehMesh.grp.updateMatrixWorld(true);
  const toGrp=new THREE.Matrix4().copy(vehMesh.grp.matrixWorld).invert(), M=new THREE.Matrix4(),box=hullBox();
  const meshes=bodyMeshes();
  const H=box.max.y-box.min.y, L=box.max.z-box.min.z;
  const mount=section?{}:vehicleMounts().find(m=>m.part===name);
  if(!mount||box.isEmpty())return;
  const overlap=new THREE.Box3(),partBox=box.clone();
  if(section)partBox.min.z=frameState.z;
  else{
    for(let i=0;i<3;i++){
      const min=box.min.getComponent(i),extent=box.max.getComponent(i)-min;
      partBox.min.setComponent(i,min+extent*(mount.min?.[i]??0));
      partBox.max.setComponent(i,min+extent*(mount.max?.[i]??1));
    }
  }
  const size=box.getSize(V3()), unit=V3(),lo=mount.min||[0,0,0],hi=mount.max||[1,1,1];
  function inside(c,n){
    if(section)return c.z>frameState.z;
    unit.copy(c).sub(box.min);
    for(let i=0;i<3;i++){
      const value=unit.getComponent(i)/Math.max(1e-5,size.getComponent(i));
      if(value<lo[i]||value>hi[i])return false;
    }
    return mount.up===undefined||n.y>mount.up;
  }
  if(section){
    frameState={...frameState,seam:true};dentVersion++;
  }
  const piece=new THREE.Group(), a=V3(), b2=V3(), c2=V3(), mid=V3(), n=V3(), sum=V3(); let total=0;
  for(const m of meshes){
    M.multiplyMatrices(toGrp,m.matrixWorld);
    // La caja se mide en reposo igual que el corte de cada triángulo.
    if(!m.userData.dentBounds){m.geometry.computeBoundingBox();m.userData.dentBounds=m.geometry.boundingBox.clone();}
    if(!overlap.copy(m.userData.dentBounds).applyMatrix4(M).intersectsBox(partBox))continue;
    prepareDamagedPanel(m);
    const base=m.userData.crush, cut=m.userData.cut||(m.userData.cut=new Map());
    const marks=meshDents(m,dents,M);
    const verts=[];
    for(let i=0;i<base.length;i+=9){
      if(cut.has(i))continue;
      a.fromArray(base,i).applyMatrix4(M); b2.fromArray(base,i+3).applyMatrix4(M); c2.fromArray(base,i+6).applyMatrix4(M);
      mid.copy(a).add(b2).add(c2).divideScalar(3);
      n.copy(c2).sub(b2).cross(_dmgP.copy(a).sub(b2)).normalize();
      if(!inside(mid,n))continue;
      // Selección en reposo; la pieza desprendida conserva su chapa abollada.
      for(const p of [a,b2,c2])shapeVertex(p,marks,frameState);
      cut.set(i,name);
      for(const p of [a,b2,c2]){verts.push(p.x,p.y,p.z);sum.add(p);total++;}
    }
    if(verts.length){
      const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3)); g.computeVertexNormals();
      const src=Array.isArray(m.material)?m.material[0]:m.material, mat=src.clone(); mat.side=THREE.DoubleSide; mat.vertexColors=false;
      const pm=new THREE.Mesh(g,mat); pm.castShadow=true; piece.add(pm);
    }
  }
  if(!total)return;
  if(section){
    syncFrameUnderbody();
    // Clasificación en la pose original; ambas mitades heredan la misma flexión.
    for(const m of vehMesh.frameCopy.group.children){
      const base=m.userData.frameBase,pos=m.geometry.attributes.position,verts=[];
      for(let i=0;i<pos.count;i+=3){
        if((base[i*3+2]+base[i*3+5]+base[i*3+8])/3<=frameState.z)continue;
        for(let j=i;j<i+3;j++)verts.push(pos.getX(j),pos.getY(j),pos.getZ(j));
      }
      if(!verts.length)continue;
      const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));geo.computeVertexNormals();
      piece.add(new THREE.Mesh(geo,m.material));
    }
  }
  partsLost[name]=true; dentVersion++;invalidateBodyContact();
  if(name==='hood'&&hardware().engineBay!=='rearBlock'){
    const W=box.max.x-box.min.x;
    const baySide=new THREE.MeshStandardMaterial({color:0x26272a,roughness:0.6,metalness:0.6});
    /* El F1 NO lleva el motor de los otros coches: al perder la
       cubierta se ve su monocasco de carbono — bloque oscuro de
       carbono, sin la foto del vano Toyota. Los demás conservan
       la foto real en la cara superior (+y), como siempre. */
    const bayMat=hardware().engineBay!=='photo'
      ?new THREE.MeshStandardMaterial({color:0x17181b,roughness:0.5,metalness:0.35})
      :[baySide,baySide,engineTopMat(),baySide,baySide,baySide]; // box material order [+x,-x,+y,-y,+z,-z]: the real engine photo goes on the TOP (+y) face
    const bay=new THREE.Mesh(new THREE.BoxGeometry(W*0.62,H*0.2,L*0.2),bayMat);
    bay.position.set(0,box.min.y+H*0.34,box.min.z+L*0.17); bay.userData.engineBay=true; bay.userData.crush=true; vehMesh.grp.add(bay);
  }
  playMetalCrash(0.55);
  sum.divideScalar(total);
  piece.children.forEach(ch=>ch.geometry.translate(-sum.x,-sum.y,-sum.z));
  if(section){
    // Las ruedas aún montadas viajan con el tren trasero; las ya perdidas
    // conservan su cuerpo independiente y su masa ya fue descontada.
    car.wheels.forEach((w,i)=>{
      if(w.lost||w.local.z<=frameState.z)return;
      const wheel=vehMesh.wheelGroups[i].spinG.clone(true);
      wheel.userData.sectionWheel=tyreRadius(w);wheel.scale.setScalar(tyreRadius(w)/spec.radius);
      wheel.position.copy(w.local).sub(sum);wheel.position.y-=spec.travel+0.18-w.compression;
      wheel.rotation.set(-w.spinVis,-w.steer,0);piece.add(wheel);w.lost=true;w.contact=false;w.load=0;
    });
  }
  piece.position.copy(sum).applyQuaternion(car.quat).add(car.pos);
  piece.quaternion.copy(car.quat);
  const velocity=pointVelocity(V3(),piece.position.clone().sub(car.pos));
  const fraction=section?clamp((box.max.z-frameState.z)/L,0.20,0.68):0;
  const mass=section?vehicleMass()*fraction:Math.max(0.5,spec.mass*(mount.massFraction??0.01));
  const body=addDebris(piece,velocity,section?spec.len*fraction*0.55:0.12,car.angVel.clone(),mass);
  if(section)body.collider=sectionCollider(piece);
  separateMass(body,sum);
  if(section){
    body.frameSection=true;frameState={...frameState,split:true};car.engineDead=true;car.asleep=false;
    for(const p of debris)if(p.pin&&rearGone(p.pin.anchor.z))p.pin=null;
    syncFrameUnderbody();
  }else attachSurvivingPin(body,name,sum);
}
function stepDebris(dt){
  if(releaseDue!==null&&simTime+1e-9<releaseDue)return;
  releaseDue=null;
  while(pendingParts.length)detachPart(pendingParts.pop());
  if(frameState&&!frameState.split&&frameState.strain>=frameFailure())detachPart('frameSection');
}
/* Botón «Limpiar restos» del panel Situaciones: retira del mundo
   SOLO los cuerpos marcados sit (rocas spawneadas por el panel y
   piezas que esos impactos desprendieron). Sale del registro
   BODIES, de obstacles y de debris, suelta
   la roca si el agarre con el mouse la estaba sosteniendo, y purga
   los cuadros de la grabadora que lo referencian: sin la purga, al
   rebobinar la restauración lo repondría en BODIES sin malla en la
   escena (un cuerpo invisible que sigue chocando). NO toca el
   vehículo ni su daño: una rueda perdida sigue perdida, solo
   desaparece la pieza suelta que quedó tirada. */
function clearSitRemains(){
  const gone=new Set();
  for(let i=BODIES.length-1;i>=0;i--){
    const o=BODIES[i];
    if(!o.sit)continue;
    BODIES.splice(i,1); gone.add(o);
    const oi=obstacles.indexOf(o); if(oi>=0)obstacles.splice(oi,1);
    const di=debris.indexOf(o); if(di>=0)debris.splice(di,1);
    if(bodyGrab.body===o)releaseBodyGrab();
    scene.remove(o.mesh);
    if(o.kind==='rock'&&o.mesh.geometry)o.mesh.geometry.dispose(); // geometría única por roca spawneada; la de los restos es compartida con el vehículo y no se libera
  }
  // Un padre ya partido puede existir únicamente en capturas antiguas.
  if(typeof dvr!=='undefined')for(const fr of dvr.frames)for(const b of fr.bodies)if(b.o.sit)gone.add(b.o);
  if(!gone.size)return 0;
  if(typeof dvr!=='undefined'&&dvr.frames)for(const fr of dvr.frames)if(fr.bodies){
    // Las sondas de agua terminan con una entrada por cuerpo en el mismo orden.
    const wakes=fr.hydrology?.wakes;
    if(wakes){const head=wakes.length-fr.bodies.length;
      fr.hydrology.wakes=wakes.filter((_,i)=>i<head||!gone.has(fr.bodies[i-head].o));}
    fr.bodies=fr.bodies.filter(b=>!gone.has(b.o));
  }
  car.asleep=false; car.restT=0; // un apoyo que desaparece no debe dejar el coche dormido en el aire
  return gone.size;
}
function clearDebris(){
  for(const d of debris)scene.remove(d.obj);
  debris.length=0; for(let i=BODIES.length-1;i>=0;i--)if(BODIES[i].kind==='debris')BODIES.splice(i,1);
  pendingParts.length=0; for(const k in partsLost)partsLost[k]=false;
  car.wheels.forEach(w=>{w.lost=false;w.health=100;w.damper=100;w.airT=0;w.landVy=undefined;});
  car.flood=0; car.drowned=false; car.bodyMud=0;
  if(vehMesh)vehMesh.grp.children.filter(o=>o.userData.engineBay).forEach(o=>vehMesh.grp.remove(o));
  if(vehMesh){bodyMeshes().forEach(m=>m.userData.cut&&m.userData.cut.clear());invalidateBodyContact();}
}
// El aceite se mide en litros. Las manchas comparten una sola malla y el
// historial conserva la lista por referencia hasta la siguiente deposición.
let oilSpots=[],oilMesh=null;
const oilPose=new THREE.Object3D(), oilSource=V3(), oilZ=V3(0,0,1);
function drawOil(){
  if(!oilMesh&&!oilSpots.length)return;
  if(!oilMesh){
    oilMesh=new THREE.InstancedMesh(new THREE.CircleGeometry(1,14),new THREE.MeshStandardMaterial({
      color:0x191713,roughness:0.24,transparent:true,opacity:0.76,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2
    }),64);
    oilMesh.frustumCulled=false;scene.add(oilMesh);
  }
  let visible=0;
  oilSpots.forEach((s,i)=>{
    if(!oilSurface(s))return;
    const radius=s.r*Math.sqrt(oilCoverage(s));if(radius<0.018)return;
    oilPose.position.copy(oilWorld).addScaledVector(oilNormal,0.009);
    oilPose.quaternion.setFromUnitVectors(oilZ,oilNormal);
    oilPose.scale.set(radius,radius*0.84,1);oilPose.updateMatrix();oilMesh.setMatrixAt(visible++,oilPose.matrix);
  });
  oilMesh.count=visible;oilMesh.instanceMatrix.needsUpdate=true;
}
// El neumático pierde adherencia sobre la zona mojada, con transición al borde.
// Centros y normales locales para una mancha adherida. El origen de un proxy
// se reconstruye desde la pose física, incluso durante la reproducción.
const oilWorld=V3(),oilNormal=V3(),oilHit={p:V3(),n:V3()},oilWater={};
function oilSurface(s){
  oilWorld.set(s.x,s.y,s.z);oilNormal.copy(s.n);
  if(s.owner?.body){
    const o=s.owner.body;
    if(!BODIES.includes(o))return false;
    oilWorld.applyQuaternion(o.mesh.quaternion).add(o.mesh.position);
    oilNormal.applyQuaternion(o.mesh.quaternion);
  }else if(s.water){
    const age=Math.max(0,simTime-s.t);
    oilWorld.x+=s.vx*age;oilWorld.z+=s.vz*age;
    oilWorld.y=waterSurfaceAt(oilWorld.x,oilWorld.z);
    if(oilWorld.y<groundHeight(oilWorld.x,oilWorld.z))return false;
  }else if(!s.owner){
    oilWorld.y=groundHeight(s.x,s.z);oilNormal.copy(groundNormal(s.x,s.z));
  }
  return true;
}
function oilCoverage(s){return Math.exp(-s.absorb*Math.max(0,simTime-s.t));}
function oilGrip(x,z,owner=null){
  let grip=1;
  for(const s of oilSpots){
    if(s.owner!==owner||s.water||!oilSurface(s))continue;
    const radius=s.r*Math.sqrt(oilCoverage(s));if(radius<0.018)continue;
    const dx=(x-oilWorld.x)/radius,dz=(z-oilWorld.z)/(radius*0.84),r2=dx*dx+dz*dz;
    if(r2<1)grip=Math.min(grip,1-0.52*(1-r2)*oilCoverage(s));
  }
  return grip;
}
function depositOil(source,litres){
  const ground=groundHeight(source.x,source.z),water=sampleWater(oilWater,source.x,source.z);
  let y=Math.max(ground,water.level),owner=null,floating=water.level>ground+0.025;
  const n=floating?tyreWorldUp.clone():groundNormal(source.x,source.z).clone();
  for(const s of tyreSolids){
    oilHit.t=Infinity;
    if(castSolidSegment(s,source,tyreDown,Math.max(0,source.y-y),oilHit)&&oilHit.p.y>=y){
      y=oilHit.p.y;owner=s;floating=false;n.copy(oilHit.n);
    }
  }
  const p=V3(source.x,y,source.z);
  if(owner?.body){
    const o=owner.body,inv=o.mesh.quaternion.clone().invert();
    p.sub(o.mesh.position).applyQuaternion(inv);n.applyQuaternion(inv);
  }
  const spots=oilSpots.slice(),i=spots.findIndex(s=>s.owner===owner&&s.water===floating&&
    !floating&&Math.hypot(s.x-p.x,s.y-p.y,s.z-p.z)<Math.max(0.14,s.r*0.75));
  const old=spots[i],volume=litres+(old?old.litres*oilCoverage(old):0);
  const spot={owner,water:floating,x:old?.x??p.x,y:old?.y??p.y,z:old?.z??p.z,n,t:simTime,litres:volume,
    absorb:owner||floating?0:Math.min(0.09,TERRAINS[zoneAt(source.x,source.z)].deform*0.25),
    vx:water.vx||0,vz:water.vz||0,r:Math.min(floating?2:1.3,Math.sqrt(volume)*(floating?1.4:0.74))};
  if(i>=0)spots[i]=spot;else{if(spots.length===64)spots.shift();spots.push(spot);}
  oilSpots=spots;drawOil();
}
function stepOil(dt){
  const sump=sumpSpec();
  if(!sump||!damageOn||!car.oilLeak||car.oilLitres<=0)return;
  const volume=Math.min(car.oilLitres,car.oilLeak*dt);
  car.oilLitres-=volume;if(car.oilLitres<=0)checkEngineDeath();car.oilPending=(car.oilPending||0)+volume;
  if(car.oilPending<0.045&&car.oilLitres>0)return;
  const p=oilSource.set(sump.x*spec.wid,sump.y,sump.z*spec.len).applyQuaternion(car.quat).add(car.pos);
  depositOil(p,car.oilPending);
  car.oilPending=0;
}
function repairVehicle(){crushMotion=null;releaseDue=null;frameState=null;for(const w of car.wheels){setCorner(w,healthyCorner);w.pressure=1;w.lastStrike=-Infinity;}massState=null;mountHealth={};car.oilLitres=sumpSpec()?.capacity??0;car.oilPending=0;car.oilLeak=0;clearDebris();clearScratches();for(const k in hp)hp[k]=100;dents.length=0;dentVersion++;car.engineDead=false;}
let _smokeT=0;
function updateDamageHUD(dt){
  const bad=Object.keys(hp).filter(k=>hp[k]<99.5).map(k=>HP_NAMES[k]+' '+Math.round(100-hp[k])+'%');
  const gone=car.wheels.map((w,i)=>w.lost?['del. izq.','del. der.','tras. izq.','tras. der.'][i]:null).filter(Boolean);
  if(gone.length)bad.push('SIN RUEDA '+gone.join(', '));
  /* Damper (shock absorber) damage from hard landings, per wheel —
     see the landing block in 11-physics Pass 1/2. A corner under
     ~99% is listed; when every damper is under 60% the whole
     suspension reads as compromised. */
  const WHEEL_SHORT=['del. izq.','del. der.','tras. izq.','tras. der.'];
  car.wheels.forEach((w,i)=>{ if(!w.lost&&w.damper!==undefined&&w.damper<99.5)bad.push('amort. '+WHEEL_SHORT[i]+' al '+Math.round(w.damper)+'%'); });
  car.wheels.forEach((w,i)=>{
    const c=w.corner;if(!c)return;
    const name=WHEEL_SHORT[i]||String(i+1);
    if(c.rail>0.10)bad.push('larguero '+name+' doblado');
    if(w.lost)return;
    if(Math.abs(c.toe)>0.025)bad.push('alineación '+name+' '+(c.toe*180/Math.PI).toFixed(1)+'°');
    if(c.rim>0.12)bad.push('llanta '+name+' descentrada');
    if(c.leak)bad.push('neumático '+name+' · presión '+Math.round(100*(w.pressure??1))+'%');
    if(c.spring<0.65)bad.push('resorte '+name+(c.spring<0.10?' quebrado':' vencido'));
  });
  if(car.wheels.every(w=>w.damper!==undefined&&w.damper<60))bad.push('SUSPENSIÓN TOTAL COMPROMETIDA');
  for(const k in partsLost)if(partsLost[k]&&k!=='frameSection')bad.push((debris.some(o=>o.pin?.part===k)?'suelto: ':'sin ')+(vehicleMounts().find(m=>m.part===k)?.label||PART_NAMES[k]||k));
  if(frameState)bad.push(frameState.split?'CHASIS PARTIDO':'Flexión del chasis '+Math.round(Math.atan(Math.hypot(frameState.x,frameState.y))*180/Math.PI)+'°');
  if(car.oilLeak)bad.push('fuga de aceite · '+car.oilLitres.toFixed(1)+' L');
  if(car.drowned)bad.push('MOTOR AHOGADO');
  if(car.engineDead)bad.unshift('MOTOR MUERTO — sin potencia hasta reparar con Reparar');
  $('dmgLine').style.display=bad.length?'block':'none';
  $('dmgLine').textContent='Daño: '+bad.join(' · ');
  _smokeT+=dt;
  if((hp[engineZone()]<45||car.engineDead)&&_smokeT>0.06){ // overheating engine smokes (dedicated smoke system: textured puffs that grow, spin, lighten and dissipate); a dead engine smokes dark and steady
    _smokeT=0;
    const w=_dmgP.set((Math.random()-0.5)*0.5,0.45,engineZ()).applyQuaternion(view.quat).add(view.pos);
    spawnSmoke(w.x,w.y,w.z,(Math.random()-0.5)*0.5,0.9+Math.random()*0.6,(Math.random()-0.5)*0.5,hp[engineZone()]<20||!!car.engineDead);
  }
}
