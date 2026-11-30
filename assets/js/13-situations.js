/* ======== SITUACIONES — superficies y ensayos reproducibles ======== */
'use strict';

function sitUp(){ return V3(0,1,0).applyQuaternion(car.quat); }
function sitRoofY(){ const b=(typeof hullBox==='function')?hullBox():null; return (b&&isFinite(b.max.y))?b.max.y:spec.bodyH+0.6; }
/* Punto más alto del casco EN EL MUNDO en este instante, como
   offset vertical desde car.pos: las 8 esquinas de la caja real
   (hullBox, espacio local) rotadas por la orientación actual.
   Derecho coincide con el techo (sitRoofY); VOLCADO, el techo
   queda abajo y el punto alto es el piso dado vuelta — las
   rocas de caída y la del techo se miden desde acá para caer o
   apoyarse siempre desde ARRIBA del vehículo, esté como esté,
   y no spawnear debajo de él. */
function sitTopY(){
  const b=(typeof hullBox==='function')?hullBox():null;
  if(!b||!isFinite(b.max.y))return spec.bodyH+0.6;
  let top=-Infinity;
  for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z]){
    const wy=V3(x,y,z).applyQuaternion(car.quat).y; if(wy>top)top=wy;
  }
  return top;
}
function sitSpawnRock(R,center,vel,ang){
  const mesh=new THREE.Mesh(new THREE.DodecahedronGeometry(R,0),rockMat);
  mesh.position.copy(center);
  mesh.rotation.set(Math.random()*3,Math.random()*3,Math.random()*3);
  mesh.castShadow=true; scene.add(mesh);
  const o=makeRock(mesh,center.x,center.z,R,STONES[$('sitStone').value]); // registra el cuerpo y le da masa real; lo apoya en el suelo…
  mesh.position.copy(center); o.y=center.y;   // …y acá vuelve al punto de spawn, despierto y con su velocidad
  o.vel.copy(vel); o.ang.copy(ang||V3());
  o.rest=false; o.calmT=0; o.onCar=false;
  o.sit=true; // marca de situación: «Limpiar restos» (clearSitRemains, 06) retira solo los cuerpos marcados
  car.asleep=false; car.restT=0;
  return o;
}
function sitDropRock(R,gap){ // roca enorme sobre el vehículo, a «gap» metros sobre su punto más alto EN EL MUNDO (sitTopY): cae desde arriba aunque el vehículo esté volcado
  const c=car.pos.clone();
  c.y+=sitTopY()+R*0.92+gap;
  c.x+=(Math.random()-0.5)*0.5;
  c.z+=(Math.random()-0.5)*0.5;
  sitSpawnRock(R,c,V3(),V3((Math.random()-0.5)*1.2,(Math.random()-0.5)*1.2,(Math.random()-0.5)*1.2));
}
// Repite punto de partida, velocidad y giro de las ruedas con el daño actual.
function testMudCrossing(){
  // La ribera húmeda desemboca en el vado. Salir fuera de los terraplenes de cemento.
  const river=RIVERS[0],z=river.z1+1.8;
  let x=-12;while(x<WORLD/2&&zoneAt(x,z)!=='wetmud')x+=1;
  const previous=car.pos.clone(),inverse=car.quat.clone().invert();
  chooseStart('yard');
  car.pos.set(x,groundHeight(x,z)+spec.radius+spec.travel+0.12,z);car.quat.identity();
  car.vel.set(0,0,-12);car.angVel.set(0,0,0);car.asleep=false;car.pinned=false;car.restT=car.pinT=0;
  for(const piece of debris)if(piece.pin){
    piece.mesh.position.sub(previous).applyQuaternion(inverse).add(car.pos);
    piece.mesh.quaternion.premultiply(inverse);piece.vel.copy(car.vel);piece.ang.set(0,0,0);
  }
  for(const w of car.wheels){
    w.steer=0;w.solid=null;w.contact=false;w.compVel=0;w.over=0;w.compression=0;
    w.lastX=w.skidX=w.lastDepth=w.aLag=undefined;w.omega=w.lost?0:12/spec.radius;
  }
  warm.clear();
}
// El ensayo solo fija las condiciones iniciales. El mismo contacto, trabajo
// de impacto y resistencia del bastidor deciden el resultado durante el juego.
function sitSideImpact(speed){
  const b=hullBox(),side=V3(1,0,0).applyQuaternion(car.quat);
  const center=V3(0,b.min.y+(b.max.y-b.min.y)*0.44,0).applyQuaternion(car.quat).add(car.pos);
  const R=0.75,travel=2.5,origin=center.clone().addScaledVector(side,-(spec.wid*0.5+R+travel));
  origin.y+=0.5*9.81*(travel/speed)**2;
  const rock=sitSpawnRock(R,origin,side.multiplyScalar(speed).add(car.vel),V3());
  rock.mesh.quaternion.identity();
  return rock;
}
wire('sitSide','onclick',()=>sitSideImpact(16));
wire('sitSideSevere','onclick',()=>sitSideImpact(36));
// Cada ensayo prepara pose y velocidad; los contactos y daños quedan
// a cargo de la misma simulación que se usa al conducir libremente.
const situationSurfaces={
  cement:[100,18,-Math.PI/2],asphalt:[0,59,0],dirt:[0,46,0],grass:[39,67,0],
  gravel:[-31,-36,0],sand:[37,31,0],mudShallow:[-33,18,0],mud:[-33,27,0],
  mudDeep:[-32,37,0],wetmud:[16,RIVERS[0].z1+2,0]
};
const lagStart=lagPositionAt(0,0);
const mapStarts={
  yard:[0,44,0],runway:situationSurfaces.cement,
  oval:[(OVAL.left+OVAL.right)/2,OVAL.radius,-Math.PI/2],
  laguna:[lagStart.x,lagStart.z,lagStart.yaw]
};
let chosenStart='yard';
function mapRegion(x,z){
  if(x>=LAG.minX-8)return 'laguna';
  if(x>=OVAL.minX-5)return 'oval';
  return x>WORLD/2&&Math.abs(z)<=APRON.halfW+12?'runway':'yard';
}
function startPoint(id){
  if(Object.hasOwn(mapStarts,id))return mapStarts[id];
  const surface=typeof id==='string'&&id.startsWith('surface:')?id.slice(8):'';
  return Object.hasOwn(situationSurfaces,surface)?situationSurfaces[surface]:null;
}
function chooseStart(id){
  chosenStart=id;storePreference('start',id);
}
function resetAtChosenStart(){
  const [x,z,yaw]=startPoint(chosenStart)||mapStarts.yard;
  resetCar(x,z,yaw,chosenStart==='yard'?1.1:spec.radius+spec.travel+.15);
}
function placeAtStart(){
  resetAtChosenStart();
  syncSpawnView();
}
function restartCurrentMap(){
  if(timeCtl.mode!=='live')dvrPlayLive();
  const [x,z]=startPoint(chosenStart)||mapStarts.yard;
  const region=mapRegion(car.pos.x,car.pos.z);
  if(region!==mapRegion(x,z))chooseStart(region);
  placeAtStart();
}
function syncSpawnView(){
  resetCameraMotion();savePrev();updateView(1);
  syncToggles();syncShifter();
}
function sitPlace(x,z,yaw=0,speed=0,start=mapRegion(x,z)){
  if(timeCtl.mode!=='live')dvrPlayLive();
  chooseStart(start);
  resetCar(x,z,yaw,spec.radius+spec.travel+.15);
  car.vel.set(0,0,-speed).applyQuaternion(car.quat);
  if(speed>0){
    for(const w of car.wheels)w.omega=speed/tyreRadius(w);
    const finalDrive=(spec.gearbox?.final??3.9)*(lowRangeEnabled()?2.6:1);
    const rpm=speed/spec.radius*finalDrive*60/(2*Math.PI);
    while(car.gear<topGear()&&rpm*ratios()[car.gear]>spec.redline*.68)car.gear++;
    manualGear=car.gear;
    if(car.ignition)car.rpm=Math.min(spec.redline,Math.max(engineIdleRpm(),rpm*ratios()[car.gear]));
  }
  syncSpawnView();
}
wire('sitSurfaceGo','onclick',()=>{
  const name=$('sitSurface').value;
  if(Object.hasOwn(situationSurfaces,name)){
    const [x,z,yaw]=situationSurfaces[name];
    sitPlace(x,z,yaw,0,'surface:'+name);
  }
});
wire('sitYard','onclick',()=>{
  if(timeCtl.mode!=='live')dvrPlayLive();
  chooseStart('yard');placeAtStart();
});
wire('sitLaguna','onclick',()=>sitPlace(...mapStarts.laguna));
wire('sitCorkscrew','onclick',()=>{
  const start=lagPositionAt(464,0);
  sitPlace(start.x,start.z,start.yaw,75/3.6);
});
wire('sitOval','onclick',()=>sitPlace(...mapStarts.oval));
wire('sitRunway','onclick',()=>sitPlace(...mapStarts.runway));
wire('sitBrake','onclick',()=>sitPlace(1760,18,-Math.PI/2,100/3.6));
wire('sitSplit','onclick',()=>sitPlace((OVAL.left+OVAL.right)/2-24,OVAL.radius+OVAL.half,-Math.PI/2,65/3.6));
wire('sitRollingTurn','onclick',()=>sitPlace(OVAL.right-32,OVAL.radius,-Math.PI/2,100/3.6));
wire('sitSlope','onclick',()=>sitPlace(RAMP.x,(RAMP.baseS+RAMP.lipS)/2));
wire('sitBarrier','onclick',()=>sitPlace(APRON.x1-31,18,-Math.PI/2,80/3.6));
wire('sitMudCross','onclick',testMudCrossing);
wire('sitRockHigh','onclick',()=>sitDropRock(1.5,18));
wire('sitRockMid','onclick',()=>sitDropRock(1.5,7));
wire('sitRockLow','onclick',()=>sitDropRock(1.5,1.5));
wire('sitRockShot','onclick',()=>{ // roca disparada de frente, con tiro parabólico compensado al centro del casco
  const b=(typeof hullBox==='function')?hullBox():null;
  const cy=(b&&isFinite(b.max.y))?(b.max.y+b.min.y)/2:0.6;
  const fwd=V3(0,0,-1).applyQuaternion(car.quat); fwd.y=0;
  if(fwd.lengthSq()<1e-4)fwd.set(0,0,-1); fwd.normalize();
  const target=car.pos.clone().addScaledVector(sitUp(),cy+0.2);
  const dist=17, speed=26, t=dist/speed;
  const spawn=target.clone().addScaledVector(fwd,dist);
  const vel=target.clone().sub(spawn).divideScalar(t); vel.y+=0.5*9.81*t; // compensa la caída durante el vuelo
  sitSpawnRock(1.1,spawn,vel,V3(2.2,0.8,0.4));
});
wire('sitRain','onclick',()=>{ // varias rocas sobre y alrededor del vehículo
  for(let i=0;i<8;i++){
    const R=0.55+Math.random()*0.6, a=Math.random()*Math.PI*2, rad=Math.random()*6.5;
    const c=car.pos.clone();
    c.x+=Math.cos(a)*rad; c.z+=Math.sin(a)*rad; c.y+=13+Math.random()*7;
    sitSpawnRock(R,c,V3(0,-2,0),V3((Math.random()-0.5)*2,(Math.random()-0.5)*2,(Math.random()-0.5)*2));
  }
});
wire('sitRoof','onclick',()=>{ // roca apoyada sobre el vehículo: nace con la velocidad del coche y la fricción la lleva; se apoya en el punto más alto EN EL MUNDO (sitTopY), así con el coche volcado queda sobre el piso dado vuelta y no debajo
  const R=0.6;
  const c=car.pos.clone(); c.y+=sitTopY()+R*0.92+0.12;
  sitSpawnRock(R,c,car.vel.clone(),car.angVel.clone());
});
wire('sitDrop','onclick',()=>{ // el vehículo cae desde altura: el daño de suspensión lo hace el aterrizaje real
  car.pos.y+=11; car.vel.set(0,0,0); car.angVel.set(0,0,0);
  car.asleep=false; car.restT=0;
});
wire('sitFlip','onclick',()=>{ // vuelco: giro de 180° sobre el eje longitudinal local y caída sobre el techo
  car.quat.multiply(new THREE.Quaternion().setFromAxisAngle(V3(0,0,1),Math.PI));
  car.pos.y+=1.0; car.vel.set(0,0,0); car.angVel.set(0,0,0);
  car.asleep=false; car.restT=0;
});
wire('sitEngine','onclick',()=>{ // daño total por la vía general: yieldPanel por zona + pestillo de muerte del motor
  sitDebrisT=simTime; // las piezas que este daño desprenda (vía pendingParts) nacen marcadas como restos de situación
  if(!damageOn){damageOn=true;syncDamageOption();storePreference('damage',true);}
  const hl=spec.len/2, hw=spec.wid/2;
  yieldPanel('frente',V3(0,0.25,-hl),V3(0,0,1),0.95);
  yieldPanel('atras',V3(0,0.25,hl),V3(0,0,-1),0.95);
  yieldPanel('izquierda',V3(-hw,0.25,0),V3(1,0,0),0.95);
  yieldPanel('derecha',V3(hw,0.25,0),V3(-1,0,0),0.95);
  yieldPanel('techo',V3(0,sitRoofY(),0),V3(0,-1,0),0.95);
  yieldPanel('bajos',V3(0,-0.3,0),V3(0,1,0),0.95);
  checkEngineDeath();
});
wire('sitWheel','onclick',()=>{ // desprende una rueda sana al azar, por el sistema general de desprendimiento
  const alive=car.wheels.map((w,i)=>w.lost?-1:i).filter(i=>i>=0);
  if(alive.length){ const d0=debris.length; loseWheel(alive[Math.floor(Math.random()*alive.length)]);
    for(let i=d0;i<debris.length;i++)debris[i].sit=true; } // la pieza nace en el acto: se marca explícitamente como resto de situación
});
wire('sitClear','onclick',()=>clearSitRemains()); // retira solo los restos marcados de las situaciones (rocas y piezas), sin tocar el mundo ni el vehículo
