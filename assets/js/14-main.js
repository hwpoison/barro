/* ======== 14 · MAIN — sincronización de mallas, cámara, HUD y bucle principal ======== */
'use strict';
/* ---------------- MESH SYNC + CAMERA + HUD ---------------- */
const camPos=V3(0,4,54), _look=V3();
const MUD_TINT=new THREE.Color(0x5a3d22);
// Ajustar el centro del mapa a su cuadrícula en el plano de la luz impide
// que el patrón de sombra resbale sobre la chapa al moverse unos milímetros.
const lightOffset=V3(50,70,30),lightDir=lightOffset.clone().normalize();
const shadowU=V3().crossVectors(V3(0,1,0),lightDir).normalize();
const shadowV=V3().crossVectors(lightDir,shadowU);
function followSun(center){
  const s=sun.shadow,c=s.camera;
  const sx=(c.right-c.left)/s.mapSize.x,sy=(c.top-c.bottom)/s.mapSize.y;
  const u=center.dot(shadowU),v=center.dot(shadowV);
  sun.target.position.copy(center)
    .addScaledVector(shadowU,Math.round(u/sx)*sx-u)
    .addScaledVector(shadowV,Math.round(v/sy)*sy-v);
  sun.position.copy(sun.target.position).add(lightOffset);
}
function syncMesh(){
  vehMesh.grp.position.copy(view.pos); vehMesh.grp.quaternion.copy(view.quat);
  car.wheels.forEach((w,i)=>{
    const g=vehMesh.wheelGroups[i], v=view.wheels[i];
    const drop=(spec.travel+0.18)-Math.min(v.compression,wheelTop(i)); // nunca por encima del pasarruedas
    // Wheel-group origin IS the wheel centre: it must sit exactly `drop` below the
    // attach point so the tyre's contact patch coincides with the physics ground.
    g.wg.position.set(w.local.x, w.local.y - drop, w.local.z);
    if(crushMotion){
      const f=crushFraction(drawTime());
      if(f<1)g.wg.position.lerpVectors(crushMotion.wheels[i],w.local,f).y-=drop;
    }
    g.wg.rotation.z=(w.corner?.rim||0)*0.09*Math.sin(v.spin);
    g.spinG.scale.setScalar(tyreRadius(w)/spec.radius);
    g.steerG.rotation.y=-v.steer; // forward is -Z: steer sign flips vs the old +Z model
    g.spinG.rotation.x=-v.spin;
    g.wg.visible=!w.lost;
    g.spinG.rotation.z=w.health<70?Math.sin(v.spin)*(70-w.health)*0.0022:0; // bent wheel wobbles
    const mud=(w.mud||0)*0.85,children=g.spinG.children.length;
    // Al cargar el GLB aparece otro grupo y sus materiales también se tiñen.
    if(g.drawnMud===mud&&g.mudChildCount===children)return;
    g.drawnMud=mud;g.mudChildCount=children;
    g.spinG.traverse(o=>{
      if(!o.isMesh)return;
      if(!o.userData.base){o.material=o.material.clone();o.userData.base=o.material.color.clone();}
      o.material.color.copy(o.userData.base).lerp(MUD_TINT,mud);
    });
  });
  followSun(view.pos);
}
let hudTimer=0;
function updateHUD(dt){
  hudTimer-=dt; if(hudTimer>0)return; hudTimer=0.12;
  const kmh=Math.abs((car._speedFwd||0)*3.6);
  $('speed').innerHTML=kmh.toFixed(0)+' <small>km/h</small>';
  $('rpmFill').style.width=clamp(car.rpm/spec.redline*100,0,100)+'%';
  $('rpmTxt').textContent=Math.round(car.rpm)+' rpm'+(opts.low?' · REDUCTORA':'');
  document.querySelector('#gearLine b').textContent=reverse?'R':(car.gear===0?'N':String(car.gear));
  syncShifter();
  const ct=car._centerTerrain||TERRAINS.dirt;
  $('terrainName').textContent=ct.name||'—';
  $('terrainName').style.color = ct.zone==='riverbed'||ct.zone==='wetmud' ? '#5ec8e6' : ct.zone==='mudShallow' ? '#b5c98d' : ct.zone==='mud' ? '#c98d54' : ct.zone==='mudDeep' ? '#ff8a5c' : ct.zone==='sand' ? '#ffd98a' : ct.zone==='cement' ? '#d7dcde' : '#ffb454';
  $('terrainSub').textContent=(ct.sub||'')+(ct.moist&&ct.zone!=='mud'?' · humedad '+(ct.moist*100).toFixed(0)+'%':'');
  $('stuckBanner').style.display=isStuck?'block':'none';
  { const b=car._beta||0, sliding=Math.abs(b)>0.14&&Math.abs(car._speedFwd||0)>2.5;
    $('driftLine').style.display=sliding?'block':'none';
    if(sliding)$('driftLine').textContent='↯ Derrape '+Math.abs(b*57.3).toFixed(0)+'°'; }
  $('waterLine').style.display=car._anyWater?'block':'none';
  if(car._anyWater)$('waterLine').textContent='Vadeo: '+(maxWaterDepth*100).toFixed(0)+' cm';
  car.wheels.forEach((w,i)=>{
    $('wl'+i).textContent=Math.round(w.load);
    /* the wheel's small line reports damper damage first (landing
       damage, 11-physics) and tyre mud packing otherwise */
    $('wm'+i).textContent=(w.damper!==undefined&&w.damper<99.5)?'amort. '+Math.round(w.damper)+'%':((w.mud||0)>0.02?Math.round(w.mud*100)+'%':'');
    $('ws'+i).style.width=clamp(w.compression/spec.travel*100,0,100)+'%';
    $('wp'+i).textContent=Math.round(Math.abs(w.slip)*100);
    $('wsl'+i).style.width=clamp(Math.abs(w.slip)*100,0,100)+'%';
    $('wh'+i).textContent=(w.sink*100).toFixed(0);
    $('wsi'+i).style.width=clamp(w.sink*100/45*100,0,100)+'%';
  });
  $('tMass').textContent=spec.mass+' kg';
  const press=((spec.mass*9.81/4)/1000)/((tire.width)*(spec.radius*0.9))*tire.pressMul;
  $('tPress').textContent=press.toFixed(0)+' kPa · neum. '+tire.name;
  $('tSink').textContent=((car._avgSink||0)*100).toFixed(1)+' cm';
  $('tRut').textContent=((car._maxRut||0)*100).toFixed(1)+' cm';
  $('tTorque').textContent=Math.round(Math.abs(car._torquePerWheel||0))+' Nm · motor '+spec.engineTorque+' Nm';
  { const te=$('tEngine');
    if(te){ if(car.engineDead){ te.textContent='MUERTO — sin potencia, reparar'; te.style.color='#ff7a5c'; }
      else if(car.drowned){ te.textContent='AHOGADO'; te.style.color='#5ec8e6'; }
      else { te.textContent='OK · integridad '+(typeof damageGlobalHp==='function'?Math.round(damageGlobalHp()):100)+'%'; te.style.color=''; } } }
  const fl=car.wheels[0].load+car.wheels[1].load, rl=car.wheels[2].load+car.wheels[3].load, tot=Math.max(1,fl+rl);
  $('tTransfer').textContent='del. '+(fl/tot*100).toFixed(0)+'% / tras. '+(rl/tot*100).toFixed(0)+'%';
}
/* ---------------- MAIN LOOP ---------------- */
resetCar();
let lastT=performance.now();
const PHYS_DT=1/240; let physAcc=0;
/* What gets drawn: a blend of the previous and current physics states */
const view={pos:V3(),quat:new THREE.Quaternion(),wheels:[0,1,2,3].map(()=>({compression:0,spin:0,steer:0}))};
const prev={pos:V3(),quat:new THREE.Quaternion(),wheels:[0,1,2,3].map(()=>({compression:0,spin:0,steer:0}))};
// Poses por paso fijo, también para las rocas y las piezas recién desprendidas.
// Solo el render usa la interpolación: rayos, fuerzas y capturas ven la pose física.
const bodyPoses=new WeakMap(),renderedBodies=[];
let viewAlpha=1,bodyPoseTime=-Infinity;
function drawTime(){return timeCtl.mode==='live'?simTime-(1-viewAlpha)*PHYS_DT:simTime;}
function saveBodyPoses(){
  bodyPoseTime=simTime;
  for(const o of BODIES){
    let p=bodyPoses.get(o);
    if(!p){p={pos:V3(),q:new THREE.Quaternion(),actual:V3(),rotation:new THREE.Quaternion()};bodyPoses.set(o,p);}
    p.pos.copy(o.mesh.position);p.q.copy(o.mesh.quaternion);
  }
}
function displayBodies(){
  if(timeCtl.mode!=='live'||viewAlpha>=1||Math.abs(simTime-bodyPoseTime-PHYS_DT)>1e-7)return;
  for(const o of BODIES){
    const p=bodyPoses.get(o),m=o.mesh;
    if(!p||p.pos.distanceToSquared(m.position)>1||p.pos.equals(m.position)&&p.q.equals(m.quaternion))continue;
    p.actual.copy(m.position);p.rotation.copy(m.quaternion);renderedBodies.push(o);
    m.position.lerpVectors(p.pos,p.actual,viewAlpha);m.quaternion.copy(p.q).slerp(p.rotation,viewAlpha);
  }
}
function restoreBodies(){
  for(const o of renderedBodies){const p=bodyPoses.get(o);o.mesh.position.copy(p.actual);o.mesh.quaternion.copy(p.rotation);o.mesh.updateMatrixWorld(true);}
  renderedBodies.length=0;
}
function savePrev(){
  prev.pos.copy(car.pos); prev.quat.copy(car.quat);
  car.wheels.forEach((w,i)=>{const p=prev.wheels[i];p.compression=w.compression;p.spin=w.spinVis;p.steer=w.steer;});
}
function updateView(a){
  viewAlpha=a;
  if(prev.pos.distanceToSquared(car.pos)>1)a=1; // reset or teleport: do not sweep across the map
  view.pos.lerpVectors(prev.pos,car.pos,a); view.quat.copy(prev.quat).slerp(car.quat,a);
  car.wheels.forEach((w,i)=>{const p=prev.wheels[i],v=view.wheels[i];
    v.compression=lerp(p.compression,w.compression,a);v.spin=lerp(p.spin,w.spinVis,a);v.steer=lerp(p.steer,w.steer,a);});
}
/* Performance readout (bottom-right plate, also in the Menu dropdown):
   FPS average + recent minimum over each ~0.5 s window, frame time,
   and the renderer's own draw calls / triangles from the last render;
   JS heap when the browser exposes performance.memory. */
const _perf={last:performance.now(),acc:0,frames:0,physicsMs:0,recMs:0,renderMs:0,workMs:0,maxGap:0,shown:performance.now()};
// Conserva una referencia previa y mide el nuevo nivel después de que termine
// la transición. Se usa la mediana para que un fotograma lento aislado no domine.
const qualitySample={gaps:[],elapsed:0,skipUntil:0,pending:null};
function typicalFps(gaps){
  const sorted=gaps.slice().sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);
  return Math.round(1000/((sorted[mid]+sorted[(sorted.length-1)>>1])/2));
}
function recordQualitySwitch(from,to){
  const q=qualitySample;
  q.pending=q.gaps.length>=4?{from,to,fps:typicalFps(q.gaps)}:null;
  q.skipUntil=performance.now()+1500;q.gaps.length=0;q.elapsed=0;
  $('perfSwitch').textContent='';
}
function sampleQualityFrame(now,gap){
  const q=qualitySample;
  if(document.hidden||now-gap<q.skipUntil||gap<=0)return;
  q.gaps.push(gap);q.elapsed+=gap;
  while(q.gaps.length>4&&q.elapsed-q.gaps[0]>=2000)q.elapsed-=q.gaps.shift();
  if(q.pending&&q.elapsed>=2000&&q.gaps.length>=4){
    const {from,to,fps}=q.pending;q.pending=null;
    $('perfSwitch').textContent=from+' '+fps+' → '+to+' '+typicalFps(q.gaps)+' FPS';
  }
}
document.addEventListener('visibilitychange',()=>{
  qualitySample.gaps.length=0;qualitySample.elapsed=0;qualitySample.skipUntil=performance.now();
});
function perfTick(nowT){
  const gap=nowT-_perf.last; _perf.last=nowT;
  sampleQualityFrame(nowT,gap);
  if(gap>0&&!document.hidden){ _perf.acc+=gap; _perf.frames++; if(gap>_perf.maxGap)_perf.maxGap=gap; }
  if(nowT-_perf.shown<500||!_perf.frames)return;
  _perf.shown=nowT;
  const avgMs=_perf.acc/_perf.frames;
  $('perfFps').textContent=(1000/Math.max(avgMs,0.01)).toFixed(0)+' FPS';
  $('perfMin').textContent=(1000/Math.max(_perf.maxGap,0.01)).toFixed(0);
  const gaps=qualitySample.gaps;
  const sorted=gaps.length>=20?gaps.slice().sort((a,b)=>a-b):null;
  $('perfMs').textContent=avgMs.toFixed(1)+' ms'+(sorted?' · P99 '+sorted[Math.ceil(sorted.length*0.99)-1].toFixed(1)+' ms':'');
  $('perfPhys').textContent=(_perf.physicsMs/_perf.frames).toFixed(1)+' ms';
  $('perfCost').textContent=gfxPreset+(renderScale<1?' '+Math.round(renderScale*100)+'%':'')+' · rec '+(_perf.recMs/_perf.frames).toFixed(1)+
    ' · dibujo '+(_perf.renderMs/_perf.frames).toFixed(1)+' · CPU '+(_perf.workMs/_perf.frames).toFixed(1)+' ms'+
    (frameGpu.ms===null||frameGpu.preset!==gfxPreset?'':' · GPU '+frameGpu.ms.toFixed(1)+' ms');
  const ri=renderer.info.render;
  $('perfDraw').textContent=ri.calls;
  $('perfTris').textContent=ri.triangles>=1000?(ri.triangles/1000).toFixed(1)+'k':ri.triangles;
  if(performance.memory)$('perfMem').textContent=(performance.memory.usedJSHeapSize/1048576).toFixed(0)+' MB';
  else $('perfMemWrap').style.display='none';
  /* Texturas realmente cargadas (texLoad en 01-assets): si el
     número no llega al total, el mundo se ve en colores planos
     y acá queda el porqué a la vista, sin abrir la consola. */
  $('perfTex').textContent=texStats.ok+'/'+texStats.total+(texStats.fail?' · '+texStats.fail+' fallaron':'');
  tuneSceneResolution(nowT,sorted);
  _perf.acc=0; _perf.recMs=_perf.renderMs=_perf.workMs=0; _perf.physicsMs=0; _perf.frames=0; _perf.maxGap=0;
}
// Consulta opcional de GPU, una por segundo. Nunca esperar por el resultado:
 // la lectura sólo se hace en otro cuadro, después de QUERY_RESULT_AVAILABLE.
const frameGpu={ext:renderer.getContext().getExtension('EXT_disjoint_timer_query_webgl2'),pending:null,next:0,ms:null,preset:'',scale:1};
let nextResolutionCheck=0;
function tuneSceneResolution(now,gaps){
  if(!gaps||qualitySample.elapsed<1500||document.hidden||now<nextResolutionCheck||gfxPreset==='bajo')return;
  const median=gaps[gaps.length>>1],cpu=_perf.workMs/_perf.frames;
  const gpu=frameGpu.preset===gfxPreset&&frameGpu.scale===renderScale?frameGpu.ms:null;
  let scale=renderScale;
  // La mediana de dos segundos evita bajar resolución por un choque aislado.
  // Sin cronómetro de GPU, bajar sólo si la CPU tiene margen.
  if(median>21&&(gpu===null?cpu<median*.75:gpu>13)){
    scale=Math.max(.7,Math.round((scale-.1)*10)/10);
  }else if(median<18&&gpu!==null&&gpu<8){
    scale=Math.min(1,Math.round((scale+.1)*10)/10);
  }
  if(scale===renderScale)return;
  renderScale=scale;
  setSceneResolution(GFX_PRESETS[gfxPreset]);
  frameGpu.ms=null;
  nextResolutionCheck=now+2500;
  qualitySample.gaps.length=0;qualitySample.elapsed=0;
}
renderer.domElement.addEventListener('webglcontextlost',()=>{
  frameGpu.pending=null;frameGpu.ext=null;frameGpu.ms=null;
});
renderer.domElement.addEventListener('webglcontextrestored',()=>{
  frameGpu.ext=renderer.getContext().getExtension('EXT_disjoint_timer_query_webgl2');
});
function beginGpuSample(now){
  if(!frameGpu.ext)return false;
  const gl=renderer.getContext(),pending=frameGpu.pending;
  if(pending){
    if(gl.getParameter(frameGpu.ext.GPU_DISJOINT_EXT)){
      gl.deleteQuery(pending);frameGpu.pending=null;frameGpu.ms=null;return false;
    }
    if(!gl.getQueryParameter(pending,gl.QUERY_RESULT_AVAILABLE))return false;
    if(frameGpu.preset===gfxPreset&&frameGpu.scale===renderScale)frameGpu.ms=gl.getQueryParameter(pending,gl.QUERY_RESULT)/1e6;
    gl.deleteQuery(pending);frameGpu.pending=null;
  }
  if(now<frameGpu.next)return false;
  frameGpu.next=now+1000;
  if(frameGpu.preset!==gfxPreset)frameGpu.ms=null;
  frameGpu.preset=gfxPreset;
  frameGpu.scale=renderScale;
  const query=gl.createQuery();if(!query)return false;
  gl.beginQuery(frameGpu.ext.TIME_ELAPSED_EXT,query);frameGpu.pending=query;return true;
}
// Tiempo de la llamada WebGL en CPU, incluidos posibles bloqueos del driver.
// La GPU trabaja de forma asíncrona; no se fuerza su sincronización para medir.
function drawFrame(start){
  // Las sombras se hornean en cada dibujo en todo nivel que las tenga
  // (autoUpdate en applyGfxPreset, 04-scene): el mapa se genera desde
  // la pose interpolada de ESTE cuadro, la misma que dibuja la malla,
  // para que la sombra siga al vehículo sin escalones. Bajo omite el pase.
  updateWorldChunks(camera.position.x,camera.position.z);
  updateTerrainDistance();
  const renderStart=performance.now();
  const timed=beginGpuSample(renderStart);
  try{displayCrush(drawTime());displayBodies();renderer.render(scene,camera);}
  finally{restoreBodies();restoreShapes();if(timed)renderer.getContext().endQuery(frameGpu.ext.TIME_ELAPSED_EXT);}
  const end=performance.now();
  _perf.renderMs+=end-renderStart;_perf.workMs+=end-start;
}
let _terrChkFrames=0;
// Fondo cartográfico en caché por zona. La flecha usa la misma pose que la cámara.
const driverMap=document.getElementById('driverMap');
let mapTile='',mapBase=null,mapTime=-Infinity;
function updateDriverMap(now){
  if(driverMap.style.display!=='block'||now-mapTime<100)return;
  mapTime=now;
  const x=view.pos.x,z=view.pos.z,lag=x>=LAG.minX-8,oval=!lag&&x>=OVAL.minX-5,strip=!oval&&x>95;
  const cx=lag?LAG.cx:oval?(OVAL.left+OVAL.right)/2:strip?128*Math.round(x/128):0;
  const scale=lag?Math.max(620*lagScale/220,510*lagScale/200):oval?(OVAL.maxX-OVAL.minX+20)/220:strip?1.55:1.02;
  const key=lag?'laguna':oval?'oval':strip?'strip'+cx:'yard';
  if(key!==mapTile){
    mapTile=key;if(!mapBase)mapBase=document.createElement('canvas');
    mapBase.width=220;mapBase.height=200;
    const g=mapBase.getContext('2d'),pixels=g.createImageData(220,200);
    for(let j=0;j<200;j++)for(let i=0;i<220;i++){
      const px=cx+(i-110)*scale,pz=(j-100)*scale;
      const outside=lag?(px<LAG.minX||px>LAG.maxX||Math.abs(pz)>LAG.maxZ):oval?(px<OVAL.minX||px>OVAL.maxX||Math.abs(pz)>OVAL.maxZ):
        !(Math.abs(px)<=95&&Math.abs(pz)<=95)&&!onApron(px,pz);
      const zone=outside?null:zoneAt(px,pz);
      const color=outside?0x273034:zone==='riverbed'?0x478895:TERRAINS[zone]?.color??0x67654d;
      const n=(j*220+i)*4;pixels.data[n]=color>>16;pixels.data[n+1]=(color>>8)&255;
      pixels.data[n+2]=color&255;pixels.data[n+3]=255;
    }
    g.putImageData(pixels,0,0);
  }
  const g=driverMap.getContext('2d');g.drawImage(mapBase,0,0);
  _look.set(0,0,-1).applyQuaternion(view.quat);
  g.save();g.translate(110+(x-cx)/scale,100+z/scale);g.rotate(Math.atan2(_look.x,-_look.z));
  g.beginPath();g.moveTo(0,-9);g.lineTo(6,7);g.lineTo(0,4);g.lineTo(-6,7);g.closePath();
  g.fillStyle='#ffcf64';g.strokeStyle='#181912';g.lineWidth=2;g.fill();g.stroke();g.restore();
}
function animate(){
  requestAnimationFrame(animate);
  try{
    /* Terrain safety net (04-scene): once the terrain program has
       had its first renders, verify it actually compiled on this
       GPU; if not, the blocks swap to the flat fallback material
       instead of leaving the world without ground. */
    if(_terrChkFrames<300){_terrChkFrames++; if(_terrChkFrames===10||_terrChkFrames===120||_terrChkFrames===300)checkTerrainProgram();}
    const nowT=performance.now();
    perfTick(nowT);
    const rawDt=Math.min((nowT-lastT)/1000,0.05); lastT=nowT;
    /* Slow motion (09-physics-state / panel Cámara lenta): simDt is
       the frame's time as the WORLD sees it. Physics accumulates
       simDt (fewer 240 Hz substeps per real second, same fixed step,
       so the simulation stays stable and identical, just slower)
       and every animation system — particles, smoke, water waves,
       ponds and slumping, debris, rocks, damage smoke — advances by
       simDt too. Input smoothing, camera, HUD refresh and audio
       keep rawDt: the driver stays responsive while time crawls. */
    const simDt=rawDt*timeScale();
    readKeys(); readTouch();
    input.steer=lerp(input.steer||0,input.steerTarget||0,1-Math.exp(-(input.steerTarget?7:11)*rawDt));
    /* Grabadora DVR (15-time): en vivo la simulación corre como
       siempre y cada fotograma se CAPTURA en el búfer — mundo
       completo, incluidos salpicaduras, humo y olas. En pausa,
       rebobinado o avance la simulación NO corre: el mundo que se
       ve es la grabación (dvrScrub mueve el cursor y restaura el
       estado grabado, efectos incluidos) o queda congelado en el
       instante de la pausa, y la entrada del conductor se anula
       tras leerla para que ninguna palanca se mueva sola al volver
       (la excepción es el pointerdown de los pedales: ACELERAR o
       FRENO pausado en un punto del tiempo despausan en vivo
       desde ahí vía timePedalPlay, 15-time, y pliegan la órbita). Al llegar el AVANCE al
       presente, dvrScrub deja el modo en 'paused' SOBRE el
       presente: la simulación en vivo NO se retoma sola. Y el
       PLAY pausado en el PASADO no reproduce la grabación:
       dvrPlayLive (15-time) reanuda 'live' desde ese instante
       exacto y descarta el futuro grabado, que se sobrescribe a
       medida que se juega la nueva línea. */
    const tmMode=(typeof timeCtl!=='undefined')?timeCtl.mode:'live';
    if(tmMode==='live'){
      physAcc+=simDt;
      /* Vehicle grab (12-input): nothing special here — the grab is a
         spring force INSIDE the physics step applied at the clicked
         point, so a held car keeps simulating (pendulum, spin,
         collisions, water) and the view interpolation works exactly
         as it does when driving. */
      // Medimos el lote completo para distinguir carga de física y tiempo total
      // en el teléfono sin hacer lecturas de reloj en cada subpaso.
      const physicsStart=performance.now();
      while(physAcc>=PHYS_DT){
        // La interpolación usa las poses justo anteriores al último paso de este dibujo.
        if(physAcc-PHYS_DT<PHYS_DT){savePrev();saveBodyPoses();}
        physicsStep(PHYS_DT);stepDebris(PHYS_DT);advanceWaterClock(PHYS_DT);physAcc-=PHYS_DT;
        // Conservar el instante físico del impacto incluso entre dos dibujos lentos.
        if(simTime-lastContactDetail<.14)dvrCapture();}
      _perf.physicsMs+=performance.now()-physicsStart;
      updateView(physAcc/PHYS_DT);
      stepSmoke(simDt);
      refreshDeformedVertices();
      const recStart=performance.now();
      dvrCapture();_perf.recMs+=performance.now()-recStart;
    } else {
      input.throttle=0; input.brake=0; input.handbrake=false; input.steerTarget=0;
      if(tmMode==='rewind'||tmMode==='forward')dvrScrub(rawDt);
      bodyPoseTime=-Infinity;savePrev(); updateView(1); // la vista ES el fotograma restaurado, sin interpolación
      refreshDeformedVertices();
    }
    updateAudio(rawDt);
    if(oilSpots.length)drawOil();
    updateDamageMesh(); updateDamageHUD(tmMode==='live'?simDt:0);
    if(tmMode==='live')stepBodies(simDt);
    updateBodyMud(); updateChassis();syncFrameUnderbody();
    syncMesh(); updateHUD(rawDt);
    updateDriverMap(nowT);
    // camera
    /* NOCLIP (12-input): la cámara vuela libre, desacoplada del
       vehículo y de la simulación — se actualiza con rawDt en
       cada frame, así que funciona también con el tiempo pausado
       o en el pasado. Al desactivarlo, las ramas de abajo vuelven
       a mandar y la cámara queda en la de persecución. */
    if(typeof noclip!=='undefined'&&noclip.on){
      updateNoclip(rawDt);
      drawFrame(nowT);
      return;
    }
    if(orbit.on){
      const cx=view.pos.x+Math.sin(orbit.yaw)*Math.cos(orbit.pitch)*orbit.dist;
      const cz=view.pos.z+Math.cos(orbit.yaw)*Math.cos(orbit.pitch)*orbit.dist;
      const cy=view.pos.y+Math.sin(orbit.pitch)*orbit.dist+0.4;
      /* Regreso lento a la cámara de persecución: SOLO cuando el
         jugador ya soltó la cámara libre (ningún puntero sobre el
         escenario y pasó el plazo de gracia de 1,2 s desde el último
         uso — arrastre, pellizco o rueda, ver 12-input) Y el coche
         va andando (>1 m/s). El progreso (orbit.returnT) avanza en
         ~3,5 s de marcha continua y la posición se mezcla hacia el
         objetivo EXACTO de la cámara de persecución con un
         smoothstep (arranque y llegada suaves); al completarse,
         setOrbit(false) entrega el control a esa rama y, como la
         cámara ya está en su objetivo, no hay salto. Si el coche se
         detiene, el progreso se congela donde está (ni avanza ni
         retrocede); si el jugador vuelve a tocar la cámara, 12-input
         pone returnT a 0 y el regreso se cancela. Mientras la usa,
         la cámara no se mueve sola. */
      const inUse=_pointers.size>0||(performance.now()-(orbit.lastUse||0))<1200;
      const moving=Math.abs(car._speedFwd||0)>1||car.vel.length()>1.5;
      /* PAUSA = la cámara NO se reacomoda: el regreso solo avanza
         con el tiempo EN VIVO (tmMode 'live'). Pausado o en el
         pasado, returnT queda congelado donde está y la cámara
         libre se queda donde el jugador la dejó — aunque el
         fotograma grabado tenga velocidad, porque _speedFwd viene
         de la grabación, no de un manejo real. */
      if(!inUse&&moving&&tmMode==='live')orbit.returnT=Math.min(1,(orbit.returnT||0)+rawDt/3.5);
      if(orbit.returnT>=1){
        setOrbit(false); // cae a la rama de persecución en este mismo frame, sin renderizar la órbita
      } else {
        let tx=cx,ty=cy,tz=cz,lookY=view.pos.y+0.8;
        const rt=orbit.returnT||0;
        if(rt>0){
          const b=rt*rt*(3-2*rt); // smoothstep
          const aF2=camera.aspect<1?1.55:1;
          const back2=(camMode===0?9.5:camMode===1?17:0.5)*aF2, hgt2=(camMode===0?3.4:camMode===1?7:26)*(camera.aspect<1?1.25:1);
          _tmp.set(0,0,1).applyQuaternion(view.quat); // behind the car (forward is -Z)
          let hx=view.pos.x+_tmp.x*back2, hy=view.pos.y+hgt2, hz=view.pos.z+_tmp.z*back2;
          if(camMode===2){ hx=view.pos.x; hy=view.pos.y+26; hz=view.pos.z+0.5; }
          tx=cx+(hx-cx)*b; ty=cy+(hy-cy)*b; tz=cz+(hz-cz)*b; lookY=view.pos.y+0.8+0.2*b;
        }
        camPos.lerp(_look.set(tx,ty,tz),1-Math.pow(0.0001,rawDt));
        camera.position.copy(camPos);
        camera.lookAt(view.pos.x,lookY,view.pos.z);
        drawFrame(nowT);
        return;
      }
    }
    if(camMode===3){
      // Coordenadas de los ojos en metros respecto al origen físico del vehículo.
      // Copiar la pose interpolada mantiene el peralte y funciona en el rebobinado.
      if(spec.driverEye)_look.fromArray(spec.driverEye);
      else _look.set(0,spec.bodyH*.85,-spec.wheelbase*.1);
      camera.position.copy(_look.applyQuaternion(view.quat)).add(view.pos);
      camera.quaternion.copy(view.quat);camera.rotateX(-.035);
      camPos.copy(camera.position);drawFrame(nowT);return;
    }
    const aF=camera.aspect<1?1.55:1;
    const back=(camMode===0?9.5:camMode===1?17:0.5)*aF, hgt=(camMode===0?3.4:camMode===1?7:26)*(camera.aspect<1?1.25:1);
    _tmp.set(0,0,1).applyQuaternion(view.quat); // behind the car (forward is -Z)
    _look.copy(view.pos).addScaledVector(_tmp,back); _look.y=view.pos.y+hgt;
    if(camMode===2){_look.set(view.pos.x,view.pos.y+26,view.pos.z+0.5);}
    camPos.lerp(_look,1-Math.pow(0.0018,rawDt));
    camera.position.copy(camPos);
    camera.lookAt(view.pos.x,view.pos.y+1,view.pos.z);
    drawFrame(nowT);
  }catch(err){
    const b=document.getElementById('errBox');b.style.display='block';b.textContent='Error en el bucle: '+err.message;
  }
}
animate();
/* Boot loading bar (index.html): every module has loaded and
   the first frame has run — the game is ready to play. */
if(window.__bootDone)window.__bootDone();
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();setSceneResolution(GFX_PRESETS[gfxPreset],true);});
