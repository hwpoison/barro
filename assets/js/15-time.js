/* ======== 15 · TIEMPO — grabadora DVR: pausa, REBOBINADO REAL y vuelta al presente ======== */
'use strict';
/* ---------------- GRABADORA (DVR) ----------------
   El juego GRABA continuamente la simulación en un búfer circular
   de 90 s a 30 capturas por segundo de tiempo de simulación. Cada
   captura guarda el estado COMPLETO necesario para reconstruir el
   mundo tal como estaba en ese instante:
     · coche: posición, orientación, velocidades, rpm, marcha,
       estado de cada rueda (giro, compresión, salud, amortiguador,
       rueda perdida, barro), barro de la carrocería, ahogado,
       motor muerto, dormido, clavado;
     · daño: hp por zona, abolladuras, piezas desprendidas y los
       cortes de chapa (userData.cut) y los rayones (scrData);
     · cuerpos: TODOS los de BODIES (rocas, conos, señales, restos
       desprendidos) con su malla, velocidad, giro y reposo — un
       resto que aparece después se retira al rebobinar y uno que
       existía entonces vuelve a la escena;
     · terreno: las grillas deform/churn/packed/skid/flood/
       floodSeed NO se copian enteras (380×380 × 6 sería inviable):
       cada captura guarda el DELTA contra la captura anterior
       (celdas cambiadas con valor viejo y nuevo — los surcos solo
       tocan unas decenas de celdas por captura). Avanzar aplica el
       delta hacia adelante y rebobinar lo aplica hacia atrás, así
       el terreno se reconstruye celda a celda en ambos sentidos;
     · agua: el volumen de cada pond (Pond.d), la lista de celdas
       inundadas del río y las OLAS de superficie (WaterBody.h/hp)
       en forma dispersa — solo las celdas con ola visible
       (|h| > 0,0001), que en calma son cero — con su temporizador
       de actividad, así la superficie vuelve ondulada tal como
       estaba y sigue ondulando desde ahí si se reanuda en vivo;
     · efectos (TODO el mundo visible, también los salpicados):
       las partículas de salpicadura — agua, barro, arena, chispas
       y terrones del sistema `parts` — y el humo del sistema
       `smkParts`, SOLO las activas en ese instante (posición,
       velocidad, vida, tipo, tamaño, giro y color, en arreglos
       tipados compactos). Al restaurarlas, su aspecto (alpha,
       estiramiento, tamaño de la niebla, tono del humo) se
       re-deriva con las mismas fórmulas de stepParticles/
       stepSmoke, así quedan EXACTAMENTE como se veían — una
       salpicadura queda congelada en el aire en la pausa, viaja
       hacia atrás al rebobinar y, si se le da play en el pasado,
       sigue su vuelo desde ahí con su velocidad y vida grabadas.
     · audio (pase general DVR-3): los DISPAROS de sonido no se
       capturan por fotograma sino como EVENTOS en la bitácora de
       10-audio (instante + muestra + ganancia + tasa, incluido el
       «motor muriendo»): dvrScrub despacha los que el cursor
       cruza en cada cuadro y el emisor general los reproduce a
       la inversa (rebobinando) o más veloces (avanzando), igual
       que los loops — el sonido del viaje aplica a TODA la
       simulación, no solo a las voces continuas. La bitácora se
       poda con la ventana de 90 s, se trunca al bifurcar con
       play y se limpia al reiniciar la historia.
   Con 30 capturas/s el rebobinado NO salta de captura en
   captura: la reproducción INTERPOLA entre cada par de capturas
   adyacentes (posición con lerp, orientación con slerp, ruedas,
   cuerpos y hasta la profundidad de los surcos vía el delta de
   grillas aplicado en fracción), así el movimiento sale a la
   velocidad de cuadro de la pantalla (60 Hz o la que haya) y no
   a pasos de 33 ms. Sin interpolar, a la velocidad inicial de la
   rampa (0,30×) cada captura duraba ~110 ms en pantalla: eso
   era el tironeo. Las partículas y las olas también se interpolan
   (posición y altura entre las dos capturas vecinas; lo que solo
   existe en una de ellas toma el valor de la más cercana). Lo
   DISCRETO (daño, abolladuras, piezas, volumen de ponds,
   inundación) no se interpola: se aplica solo cuando cambia la
   captura más cercana, no en cada sub-paso interpolado — antes
   cada salto reconstruía la chapa, la malla de inundación y las
   superficies de agua enteras, y ese costo por escalón sumaba
   más tirones todavía.

   LOS CONTROLES (modelo grabadora, no máquina del tiempo) —
   CONTROL TOTAL de la posición en el tiempo:
     · REBOBINAR (⏪ / tecla ,) es de MANTENER APRETADO: mientras
       se mantiene (toque largo en el móvil o mouse en escritorio)
       la historia grabada se reproduce HACIA ATRÁS; al SOLTAR
       queda en PAUSA en ese punto exacto — cuánto se rebobina lo
       decide el tiempo que se mantiene apretado. La velocidad del
       recorrido tiene RAMPA (scrubRate): arranca a 0,30× y acelera
       progresivamente hasta 6× mientras se mantiene, para ubicar
       el punto con precisión sin saltos bruscos al empezar. Al
       llegar al inicio de la grabación se queda en pausa ahí.
     · AVANZAR (⏩ / tecla .) es igual, mantener apretado con la
       misma rampa, y SOLO existe si se rebobinó antes: recorre la
       historia grabada hacia adelante y al soltar pausa en ese
       punto. NUNCA acelera el tiempo en vivo: en el presente no
       hace nada.
     · PLAY (pausa/play / tecla P): en vivo, pausa y congela el
       instante. Pausado en el pasado — tras rebobinar o avanzar —
       el botón pasa a play y al tocarlo la simulación reanuda EN
       VIVO desde ESE instante exacto (dvrPlayLive): el juego
       continúa desde ahí, con el mundo — coche, cuerpos, terreno,
       agua, partículas — tal como estaba en ese momento, y la
       historia grabada MÁS ALLÁ de ese punto se descarta y se
       SOBRESCRIBE a medida que se juega la nueva línea. Esa es la
       gracia de volver en el tiempo: play NO reproduce la historia
       hasta el presente; reproducir lo grabado hacia adelante es
       trabajo exclusivo de AVANZAR. Pausado en el presente, play
       reanuda el vivo normal, sin tocar la historia.
     · ATAJO DE LOS PEDALES: pausado en un punto del tiempo,
       pisar el pedal táctil ACELERAR o el de FRENO también es
       play — reanuda EN VIVO desde ese instante exacto con la
       misma bifurcación (timePedalPlay → dvrPlayLive), cableado
       en el pointerdown de #tGas y #tBrake en 12-input. Vale
       para toda pausa: en el pasado bifurca y en el presente
       simplemente sigue en vivo; y si el otro dedo todavía
       mantiene rebobinar/avanzar, el pedal corta el recorrido y
       juega desde el punto alcanzado. Al despausar así, la
       órbita de controles de tiempo se pliega sola
       (setTimeCluster(false) en 13-ui). Manejando en vivo, los
       pedales son solo pedales.
     · Y el AVANCE mantenido, al llegar EXACTAMENTE al presente —
       el instante donde había comenzado el rebobinado — SE
       DETIENE Y QUEDA EN PAUSA en ese presente: la simulación en
       vivo no se retoma sola; para seguir jugando hay que darle a
       play, ya en el presente. Así, mantener el avance apretado de
       más nunca despausa el juego por accidente.
     · LIMITE DE RETROCESO (30 s): rebobinar nunca pasa de 30 s
       hacia atras desde el presente (timeMinPosF, calculado sobre
       los tiempos de captura). El boton del reloj de arena ES el
       medidor del presupuesto: su arena se vacia a medida que se
       retrocede y se llena mientras el tiempo avanza hacia
       adelante (con AVANZAR o al reanudar en vivo); si se vacia,
       la regresion se detiene en pausa en ese punto y rebobinar
       no vuelve a arrancar hasta recuperar presupuesto.
   En el móvil los tres viven en el despliegue del botón de tiempo
   de la botonera (#timeCluster, junto a la cámara lenta cíclica),
   con cableado multitáctil por puntero: se pueden mantener
   apretados mientras otro dedo sigue en un pedal.
   Mientras se está en el pasado (pausa, rebobinado o avance) la
   simulación NO corre: los pedales no manejan el coche y el mundo que se
   ve es la grabación — pero PISAR un pedal sí despausa en vivo
   desde ese punto (timePedalPlay, abajo). Al volver al presente con AVANZAR el mundo
   queda tal como estaba en ese instante — nada se descarta — pero
   en PAUSA, hasta el play explícito que pasa a vivo; con PLAY en
   el pasado, en cambio, el futuro grabado se descarta en ese
   momento y la historia se reescribe desde ahí.
   Cambiar de vehículo invalida la grabación (otro coche, otra
   historia) y el búfer arranca de nuevo. */
const DVR_FPS=30, DVR_MAX=Math.round(DVR_FPS*90); // 90 s de historia grabada
const DVR_REWIND_SEC=30; // LIMITE DE RETROCESO: como maximo 30 s hacia atras desde el presente; el reloj de arena se vacia al retroceder y se llena al avanzar, y vacio la regresion se detiene
const timeCtl={mode:'live',cursor:-1,playPos:0,holdDir:0,holdT:0}; // mode: live | paused | rewind | forward · holdDir/holdT: rampa de velocidad del mantener apretado (0 = no viene de un mantener, p. ej. play = 1× siempre)
const dvr={
  frames:[],prev:null,lastCap:-9,grpKey:'',capSpec:'',
  cutsKey:null,cutsSnap:null,scrHash:null,scrSnap:null,
  appliedCuts:null,appliedScr:null,appliedIdx:-999,appliedDentSig:null,
  gridBase:-1,partial:null,floodVersion:-1,floodSnap:null,bodySnaps:null,prevWakes:null
};
const DVR_GRIDS=[deform,churn,packed,skid,flood,floodSeed]; // el orden importa: 0 = deform (slump)
const replayTyreSurfaces=Object.fromEntries(Object.entries(TERRAINS).map(([zone,surface])=>[zone,{...surface,zone}]));
replayTyreSurfaces.solid={...TERRAINS.cement,zone:'solid'};
function timeHead(){ return dvr.frames.length-1; }
function timeOffset(){ // segundos grabados entre la posición (fraccionaria) y el presente
  const f=dvr.frames; if(f.length<2||timeCtl.cursor<0)return 0;
  const p=clamp(timeCtl.playPos,0,f.length-1), i=Math.floor(p), a=p-i, j=Math.min(i+1,f.length-1);
  return Math.max(0,f[f.length-1].t-(f[i].t+(f[j].t-f[i].t)*a));
}
// Sólo se examinan las capturas al iniciar ⏪ desde el presente. La pose se
// compara con la final: varios avances diminutos sí suman un cambio visible.
const DVR_IDLE_SECONDS=1;
let rewindOrigin=null;
function movedSince(a,b){
  const dx=a.px-b.px,dy=a.py-b.py,dz=a.pz-b.pz;
  const dot=Math.abs(a.qx*b.qx+a.qy*b.qy+a.qz*b.qz+a.qw*b.qw);
  return dx*dx+dy*dy+dz*dz>0.0001||dot<0.99999;
}
function recordedSceneChanged(a,b){
  const c=a.car,d=b.car;
  if(a.weather?.mode!==b.weather?.mode||a.weather?.windSpeed!==b.weather?.windSpeed||a.weather?.windFrom!==b.weather?.windFrom||
     Math.abs((a.weather?.hour??0)-(b.weather?.hour??0))>.025)return true;
  if(movedSince(c,d)||Math.abs(c.rpm-d.rpm)>100||Math.abs(c.bodyMud-d.bodyMud)>0.015||
     c.gear!==d.gear||c.pinned!==d.pinned||c.dead!==d.dead||c.drowned!==d.drowned||
     c.ignition!==d.ignition||c.beam!==d.beam||c.hazards!==d.hazards||c.rainLamp!==d.rainLamp||
     c.parkingBrake!==d.parkingBrake||c.pitLimiter!==d.pitLimiter||c.braking!==d.braking||
     a.oilSpots!==b.oilSpots||a.dentSig!==b.dentSig||a.cutsSnap!==b.cutsSnap||a.scrSnap!==b.scrSnap||
     a.tyreMarkStart!==b.tyreMarkStart||a.tyreMarkEnd!==b.tyreMarkEnd||
     a.bayMesh!==b.bayMesh||a.bodies.length!==b.bodies.length||a.wheels.length!==b.wheels.length)return true;
  for(const k in a.hp)if(Math.abs(a.hp[k]-b.hp[k])>0.1)return true;
  for(const k in a.parts)if(!!a.parts[k]!==!!b.parts[k])return true;
  for(const k in a.gear2)if(a.gear2[k]!==b.gear2[k])return true;
  for(let i=0;i<a.wheels.length;i++){
    const w=a.wheels[i],v=b.wheels[i];
    if(w.corner!==v.corner||Math.abs(w.pressure-v.pressure)>0.015||w.lost!==v.lost||Math.abs(w.spin-v.spin)>0.04||Math.abs(w.comp-v.comp)>0.005||
       Math.abs(w.steer-v.steer)>0.015||Math.abs(w.health-v.health)>0.1||
       Math.abs(w.damper-v.damper)>0.1||Math.abs(w.mud-v.mud)>0.015||Math.abs(w.temp-v.temp)>1)return true;
  }
  for(let i=0;i<a.bodies.length;i++){
    const u=a.bodies[i],v=b.bodies[i];
    if(u.marks!==v.marks||u.o!==v.o||u.flat!==v.flat||u.up!==v.up||movedSince(u,v))return true;
  }
  // Efectos transitorios y caudales visibles también pertenecen al mundo.
  if(a.fx.n||b.fx.n||a.smk.n||b.smk.n)return true;
  for(const f of [a,b])for(const wave of f.waves)for(let i=0;i<wave.n;i++)
    if(Math.abs(wave.h[i])>0.003||Math.abs(wave.hp[i])>0.003)return true;
  for(let i=0;i<a.ponds.length;i++){
    const u=a.ponds[i],v=b.ponds[i];if(u===v)continue;
    for(let j=0;j<u.length;j++)if(Math.abs(u[j]-v[j])>0.003)return true;
  }
  return false;
}
function rewindStartIndex(){
  const frames=dvr.frames,head=frames.length-1,end=frames[head];
  // Las grillas son deltas reversibles. Sólo se guardan aquí las celdas que
  // cambian durante la búsqueda para detectar también una deformación lenta.
  const touched=DVR_GRIDS.map(()=>new Map()),threshold=[0.003,0.01,0.01,0.01,0.003,0];
  const sound=typeof auEventLog==='undefined'?undefined:auEventLog[auEventLog.length-1];
  for(let i=head;i>0;i--){
    const cur=frames[i],prev=frames[i-1];
    let changed=recordedSceneChanged(prev,end)||(sound&&sound.t>prev.t&&sound.t<=end.t);
    if(!changed&&cur.delta)for(let g=0;g<cur.delta.length&&!changed;g++){
      const delta=cur.delta[g];if(!delta)continue;
      const ref=touched[g];
      for(let j=0;j<delta.idx.length;j++){
        const cell=delta.idx[j];
        if(!ref.has(cell))ref.set(cell,delta.nv[j]);
        if(Math.abs(ref.get(cell)-delta.ov[j])>threshold[g]){changed=true;break;}
      }
    }
    if(changed)return end.t-cur.t>=DVR_IDLE_SECONDS?i:head;
  }
  return end.t-frames[0].t>=DVR_IDLE_SECONDS?0:head;
}
function timeMinPosF(){
  const f=dvr.frames,head=f.length-1;if(head<1)return 0;
  return positionAtTime((rewindOrigin??f[head].t)-DVR_REWIND_SEC);
}
function positionAtTime(target){
  const f=dvr.frames,head=f.length-1;if(head<1||target<=f[0].t)return 0;
  if(target>=f[head].t)return head;
  let lo=0,hi=head;
  while(hi-lo>1){const mid=(lo+hi)>>1;if(f[mid].t<=target)lo=mid;else hi=mid;}
  return lo+clamp((target-f[lo].t)/(f[hi].t-f[lo].t),0,1);
}
function timeRewindFrac(){
  const head=timeHead();if(head<0)return 1;
  const skipped=rewindOrigin===null?0:dvr.frames[head].t-rewindOrigin;
  return clamp(1-(timeOffset()-skipped)/DVR_REWIND_SEC,0,1);
}
/* ---------------- CAPTURA (solo en vivo) ---------------- */
function dvrGridDelta(grid,previous,blocks){
  let delta=null;
  for(const block of blocks){
    const end=Math.min(grid.length,(block+1)*64);
    for(let i=block*64;i<end;i++){
      const value=grid[i];if(value===previous[i])continue;
      if(!delta)delta={idx:[],ov:[],nv:[]};
      delta.idx.push(i);delta.ov.push(previous[i]);delta.nv.push(value);previous[i]=value;
    }
  }
  return delta;
}
// La versión avanza al mover, restaurar o reiniciar el agua. Las capturas
// comparten sólo copias inmutables; el solver conserva su propio búfer.
const pondSnapshots=new WeakMap();
function capturePondDepth(pond){
  let stored=pondSnapshots.get(pond);
  if(!stored||stored.version!==pond.version){
    stored={version:pond.version,depth:pond.d.slice()};
    pondSnapshots.set(pond,stored);
  }
  return stored.depth;
}
// Limita las capturas completas adicionales: ráfagas cortas a 120 Hz,
 // con crédito que se repone en tiempo simulado y conserva el historial largo.
const detailBudget={credit:18,time:0};
/* Instantánea de cuerpos con compartición por referencia (mismo patrón
   que cutsSnap/scrSnap/capturePondDepth): un cuerpo quieto reutiliza su
   envoltorio anterior y solo un cuerpo movido o cambiado recibe uno
   nuevo; la restauración solo lee estos campos, así que compartir es
   seguro y evita retener ~20 KB por captura en cuerpos estáticos. */
function dvrSnapBodies(){
  if(!dvr.bodySnaps)dvr.bodySnaps=new WeakMap();
  return BODIES.map(o=>{
    const prev=dvr.bodySnaps.get(o), m=o.mesh;
    if(prev&&
      prev.px===m.position.x&&prev.py===m.position.y&&prev.pz===m.position.z&&
      prev.qx===m.quaternion.x&&prev.qy===m.quaternion.y&&prev.qz===m.quaternion.z&&prev.qw===m.quaternion.w&&
      prev.vx===o.vel.x&&prev.vy===o.vel.y&&prev.vz===o.vel.z&&
      prev.ax===o.ang.x&&prev.ay===o.ang.y&&prev.az===o.ang.z&&
      prev.pin===o.pin&&prev.anchorBase===o.anchorBase&&prev.anchorWear===o.anchorWear&&prev.anchorTime===o.anchorTime&&
      prev.marks===o.marks&&prev.cracks===o.cracks&&prev.lastStoneHit===o.lastStoneHit&&
      prev.rest===!!o.rest&&prev.sink===(o.sink||0)&&prev.carved===(o.carved||0)&&prev.up===!!o.uprooted&&prev.flat===!!o.flat)
      return prev;
    const s={o,px:m.position.x,py:m.position.y,pz:m.position.z,
      qx:m.quaternion.x,qy:m.quaternion.y,qz:m.quaternion.z,qw:m.quaternion.w,
      vx:o.vel.x,vy:o.vel.y,vz:o.vel.z,ax:o.ang.x,ay:o.ang.y,az:o.ang.z,
      pin:o.pin,anchorBase:o.anchorBase,anchorWear:o.anchorWear,anchorTime:o.anchorTime,marks:o.marks,cracks:o.cracks,lastStoneHit:o.lastStoneHit,rest:!!o.rest,sink:o.sink||0,carved:o.carved||0,up:!!o.uprooted,flat:!!o.flat};
    dvr.bodySnaps.set(o,s);
    return s;
  });
}
const pondFluxSnapshots=new WeakMap();
function dvrSnapPondFlow(p){
  let flux=null;
  if(p.flowing){
    flux=pondFluxSnapshots.get(p);
    if(!flux||flux.version!==p.version){
      flux={version:p.version,x:p.fluxX.slice(),z:p.fluxZ.slice()};
      pondFluxSnapshots.set(p,flux);
    }
  }
  return {flowing:p.flowing,dirty:p.groundDirty,acc:p.acc,x:flux?.x??null,z:flux?.z??null};
}
function dvrSnapWakes(){
  const wheels=car.wheels,bodyStart=hullProbes.length+wheels.length;
  const count=bodyStart+BODIES.length,prev=dvr.prevWakes;
  let out=prev?.length===count?prev:new Array(count);
  for(let i=0;i<count;i++){
    const p=i<hullProbes.length?hullProbes[i]:i<bodyStart?wheels[i-hullProbes.length].waterProbe:BODIES[i-bodyStart].waterProbe;
    const q=prev?.[i];
    let next=null;
    if(p&&p.body){
      next=q&&q[0]===p.x&&q[1]===p.y&&q[2]===p.z&&q[3]===p.v&&q[4]===p.sub&&q[5]===p.body&&q[6]===p.lastX&&q[7]===p.lastZ
        ?q:[p.x,p.y,p.z,p.v,p.sub,p.body,p.lastX,p.lastZ];
    }
    // Copiar antes de escribir: las capturas pasadas conservan su propia lista.
    if(out===prev){if(next===q)continue;out=prev.slice();}
    out[i]=next;
  }
  dvr.prevWakes=out;
  return out;
}
function dvrCapture(){
  if(timeCtl.mode!=='live')return;
  // Mayor resolución durante el golpe en cámara lenta. Fuera de esa ventana
  // se conserva la cadencia normal y el mismo límite total de capturas.
  const elapsed=simTime-dvr.lastCap;
  const detailed=((crushMotion&&simTime-crushMotion.time<crushMotion.duration+0.07)||
    (lastContactDetail<=simTime&&simTime-lastContactDetail<0.14));
  if(dvr.frames.length&&elapsed<1/DVR_FPS-1e-4){
    const interval=slowMo.active?1/120:1/60;
    if(!detailed||elapsed<interval-1e-4)return;
    const credit=Math.min(18,detailBudget.credit+3*Math.max(0,simTime-detailBudget.time));
    if(credit<1)return;
    detailBudget.credit=credit-1;detailBudget.time=simTime;
  }
  /* La historia solo se descarta con un cambio de NEUMÁTICO
     (misma specKey, malla reconstruida → uuid nuevo): la grabación
     era de otra goma. Un cambio de VEHÍCULO (specKey distinta) la
     CONSERVA: el cambio en caliente (13-ui) no reinicia nada, y
     cada captura guarda su specKey para que al rebobinar/avanzar
     por el cambio se vea el vehículo de ese instante
     (dvrApplyDiscrete reconstruye la malla al cruzarlo). */
  const gk=vehMesh.grp.uuid;
  if(dvr.grpKey&&gk!==dvr.grpKey&&dvr.capSpec===specKey)dvrResetHistory();
  dvr.grpKey=gk; dvr.capSpec=specKey;
  dvr.lastCap=simTime;
  const fr={t:simTime,specKey,tyreMarkStart,tyreMarkEnd,weather:captureWeather()};
  /* Grillas por delta contra la captura anterior (ver cabecera) */
  if(!dvr.prev){
    dvr.prev=DVR_GRIDS.map(a=>a.slice());
    fr.delta=null; // fotograma base: sin delta, el estado ES el inicial
  } else {
    fr.delta=DVR_GRIDS.map((grid,g)=>dvrGridDelta(grid,dvr.prev[g],historyBlocks[g]));
  }
  for(const blocks of historyBlocks)blocks.clear();
  const C=car;
  fr.car={px:C.pos.x,py:C.pos.y,pz:C.pos.z,qx:C.quat.x,qy:C.quat.y,qz:C.quat.z,qw:C.quat.w,
    vx:C.vel.x,vy:C.vel.y,vz:C.vel.z,wx:C.angVel.x,wy:C.angVel.y,wz:C.angVel.z,
    rpm:C.rpm,gear:C.gear,asleep:!!C.asleep,drowned:!!C.drowned,flood:C.flood||0,bodyMud:C.bodyMud||0,
    shift:C.shiftT||0,engineLoad:C.engineLoad||0,engineCut:C.engineCut||0,
    engineOverrun:C.engineOverrun||0,gearboxRPM:C.gearboxRPM||0,
    ignition:C.ignition,beam:C.beam,hazards:C.hazards,rainLamp:C.rainLamp,
    parkingBrake:C.parkingBrake,pitLimiter:C.pitLimiter,braking:C.braking,
    dead:!!C.engineDead,pinned:!!C.pinned,sf:C._speedFwd||0,beta:C._beta||0,torq:C._torquePerWheel||0,
    avgSink:C._avgSink||0,maxRut:C._maxRut||0,anyW:!!C._anyWater,maxWD:maxWaterDepth,stuck:stuckTimer,
    ct:C._centerTerrain?{name:C._centerTerrain.name,sub:C._centerTerrain.sub,zone:C._centerTerrain.zone,moist:C._centerTerrain.moist}:null};
  fr.wheels=C.wheels.map(w=>({corner:w.corner,pressure:w.pressure??1,lastStrike:w.lastStrike,om:w.omega,comp:w.compression,spin:w.spinVis,steer:w.steer,health:w.health,
    damper:w.damper,lost:!!w.lost,mud:w.mud||0,sink:w.sink,load:w.load,slip:w.slip,ct:!!w.contact,
    temp:w.temperature,slide:w.tyreSlide||0,rho:w.rho||0,angle:w.slipAngle||0,water:w.waterDepth||0,zone:w.terrain?.zone,
    dig:w.dig||0,sinkS:w.sinkS,loadF:w.loadF,gy:w.groundY,hx:w.hx,hz:w.hz,airT:w.airT||0}));
  fr.hp={}; for(const k in hp)fr.hp[k]=hp[k];
  fr.dents=dents.map(d=>({px:d.p.x,py:d.p.y,pz:d.p.z,dx:d.d.x,dy:d.d.y,dz:d.d.z,depth:d.depth,r:d.r,seed:d.seed}));
  /* Firma barata de las abolladuras: la restauración discreta
     solo reconstruye la chapa si la firma cambió de verdad. */
  { let dh=dents.length*4099; for(const d of dents)dh=(dh*31+((d.depth*1e4)|0)+((d.p.x*8)|0)*7+((d.p.z*8)|0)*13+((d.r*1e3)|0)*17)|0; fr.dentSig=dh; }
  fr.oilSpots=oilSpots;fr.oilLitres=C.oilLitres;fr.oilLeak=C.oilLeak;fr.oilPending=C.oilPending;
  fr.crushMotion=crushMotion;fr.releaseDue=releaseDue;
  fr.frameState=frameState;fr.massState=massState;fr.mountHealth=mountHealth;
  fr.pendingParts=pendingParts.slice();fr.parts={}; for(const k in partsLost)fr.parts[k]=partsLost[k];
  fr.gear2={manual:manualGear,lever:autoLever,mode:transMode};
  fr.bodies=dvrSnapBodies();
  // Los caudales y el avance parcial del frente también pertenecen a la
  // línea temporal. Sólo los charcos activos necesitan guardar sus dos campos.
  fr.hydrology={
    dirtyRiver:riverGroundDirty,clock:waterClock,shoreClock:_waterT,floodClock:floodAcc,
    ponds:PONDS.map(dvrSnapPondFlow),
    front:Array.from(floodProgressCells,k=>[k,floodProg[k]]),
    flows:Array.from(floodCurrent,([k,v])=>[k,v[0],v[1]]),
    // Sólo se copia el historial compacto de emisores con agua.
    wakes:dvrSnapWakes()
  };
  fr.ponds=PONDS.map(capturePondDepth);
  if(floodVersion!==dvr.floodVersion||!dvr.floodSnap){dvr.floodVersion=floodVersion;dvr.floodSnap=floodList.slice();}
  fr.floodList=dvr.floodSnap; fr.floodPending=floodPending;
  /* Efectos COMPLETOS del instante: salpicaduras, humo y olas —
     el rebobinado los devuelve tal como estaban (ver cabecera). */
  replayEffects.capture(fr);
  fr.bayMesh=vehMesh.grp.children.find(o=>o.userData.engineBay)||null;
  /* Cortes de chapa: instantánea compartida que solo se renueva
     cuando cambian (dentVersion / piezas), no en cada captura. */
  const ck=dentVersion;
  if(ck!==dvr.cutsKey||!dvr.cutsSnap){
    dvr.cutsKey=ck;
    dvr.cutsSnap={list:bodyMeshes().map(m=>m.userData.cut?[...m.userData.cut.entries()]:null)};
  }
  fr.cutsSnap=dvr.cutsSnap;
  /* Rayones: igual — copia solo si el contenido cambió (hash). */
  let sh=scrCursor*4096+SCR_U.uScrN.value;
  for(let i=0;i<scrData.length;i+=61)sh=(sh*31+(scrData[i]*997|0))|0;
  if(sh!==dvr.scrHash||!dvr.scrSnap){ dvr.scrHash=sh; dvr.scrSnap={data:scrData.slice(),cursor:scrCursor,n:SCR_U.uScrN.value}; }
  fr.scrSnap=dvr.scrSnap;
  dvr.frames.push(fr);
  while(dvr.frames.length>DVR_MAX+288||dvr.frames.length>1&&fr.t-dvr.frames[0].t>90)dvr.frames.shift(); // búfer circular: cae lo más viejo
  /* La bitácora de EVENTOS DE AUDIO (10-audio) vive en la misma
     ventana que la historia: lo que sale del búfer deja de
     poder sonar en el recorrido. */
  if(typeof auEventsPrune==='function')auEventsPrune(dvr.frames.length?dvr.frames[0].t:simTime);
  timeCtl.cursor=timeHead(); timeCtl.playPos=timeCtl.cursor;
}
function dvrResetHistory(){
  detailBudget.credit=18;detailBudget.time=simTime;
  rewindOrigin=null;
  dvr.frames.length=0; dvr.prev=null; dvr.lastCap=-9;
  if(typeof auEventsClear==='function')auEventsClear(); // sin historia no hay eventos que sonar en el recorrido
  dvr.cutsKey=null; dvr.cutsSnap=null; dvr.scrHash=null; dvr.scrSnap=null;
  replayRiverList=null;
  dvr.floodVersion=-1; dvr.floodSnap=null; dvr.bodySnaps=null; dvr.prevWakes=null;
  dvr.appliedCuts=null; dvr.appliedScr=null;
  dvr.gridBase=-1; dvr.partial=null; dvr.appliedIdx=-999; dvr.appliedDentSig=null;
  replayEffects.reset();
  timeCtl.cursor=-1; timeCtl.playPos=0;
  if(timeCtl.mode!=='live')timeCtl.mode='live';
  syncTimeUI();
}
/* ---------------- RESTAURACIÓN ---------------- */
/* Aplica el delta de grillas de un fotograma: dir +1 = hacia
   adelante (valores nuevos), −1 = hacia atrás (valores viejos).
   Devuelve cuántas celdas tocaron la deformación. */
// La grabadora modifica directamente estas dos capas, incluso al deshacer
// una interpolación fraccionaria. Ambas pueden cambiar la orilla del río.
let replayShoreRevision=0,replayRiverRevision=-1,replayRiverList=null;
function replayWaterDelta(layer,indices){
  if(layer===4||layer===5){replayShoreRevision++;return;}
  if(layer!==0)return;
  let river=false;
  for(const k of indices){
    const x=cellPos(k%GRID_N),z=cellPos(Math.floor(k/GRID_N));
    if(flood[k]>-1e8)river=true;
    for(const b of waterBodies){
      if(x<b.x0-CELL||x>b.x0+(b.nx-1)*b.dx+CELL||
         z<b.z0-CELL||z>b.z0+(b.nz-1)*b.dz+CELL)continue;
      b.replayFlat=false;
      for(const part of b.parts)part.dirty=true;
      if(b.pond)b.replayDepth=null;else river=true;
    }
  }
  if(river)replayShoreRevision++;
}
function dvrApplyDelta(fr,dir){
  if(!fr||!fr.delta)return 0;
  let touched=0;
  fr.delta.forEach((d,g)=>{
    if(!d)return;
    replayWaterDelta(g,d.idx);
    const arr=DVR_GRIDS[g], vals=dir>0?d.nv:d.ov;
    for(let j=0;j<d.idx.length;j++){
      const i=d.idx[j]; arr[i]=vals[j];
      dirtyCells.add(i);
      if(g===0){ slumpSet.add(i); touched++; }
    }
  });
  return touched;
}
/* ---- Interpolación de grillas ----------------------------------
   dvr.gridBase es la captura ENTERA cuyo estado de grillas está
   aplicado con exactitud (sin parcial). Un delta parcial aplica
   la fracción `a` del delta de la captura j sobre la base j−1:
   celda = viejo + (nuevo − viejo)·a — idempotente, porque se
   calcula siempre desde viejo/nuevo guardados, así cambiar `a`
   en cada cuadro de pantalla no acumula error. dvrClearPartial
   devuelve las celdas tocadas a su valor de base exacto antes de
   mover la base a otra captura. */
function dvrClearPartial(){
  if(!dvr.partial)return;
  const fr=dvr.frames[dvr.partial.j]; dvr.partial=null;
  if(!fr||!fr.delta)return;
  fr.delta.forEach((d,g)=>{
    if(!d)return;
    replayWaterDelta(g,d.idx);
    const arr=DVR_GRIDS[g];
    for(let j=0;j<d.idx.length;j++){ const i=d.idx[j]; arr[i]=d.ov[j]; dirtyCells.add(i); if(g===0)slumpSet.add(i); }
  });
}
function dvrApplyPartial(j,a){
  const fr=dvr.frames[j]; if(!fr||!fr.delta)return 0;
  let touched=0, any=false;
  fr.delta.forEach((d,g)=>{
    if(!d)return; any=true;
    replayWaterDelta(g,d.idx);
    const arr=DVR_GRIDS[g];
    for(let k=0;k<d.idx.length;k++){
      const i=d.idx[k]; arr[i]=d.ov[k]+(d.nv[k]-d.ov[k])*a;
      dirtyCells.add(i);
      if(g===0){ slumpSet.add(i); touched++; }
    }
  });
  if(any)dvr.partial={j};
  return touched;
}
/* ---- Estado DISCRETO de una captura ------------------------------
   Lo que no se interpola (daño, abolladuras, piezas, cortes,
   rayones, caja, membresía de cuerpos, agua e inundación). Se
   aplica SOLO cuando cambia la captura discreta vigente
   (dvr.appliedIdx): los sub-pasos interpolados entre dos
   capturas no reconstruyen chapa ni mallas de agua. */
function dvrApplyDiscrete(fr,idx){
  if(idx===dvr.appliedIdx)return;
  detailBudget.time=fr.t;lastContactDetail=-Infinity;
  dvr.appliedIdx=idx;
  showTyreMarks(fr.tyreMarkStart,fr.tyreMarkEnd);
  /* Si la captura es de OTRO vehículo (se grabó antes/después de un
     cambio en caliente), la malla vigente pasa a ser la de ESE
     instante: se reconstruye en el sitio (13-ui) ANTES de aplicar
     hp/abolladuras/cortes/vano, que son de esa ficha. El daño NO
     se repara acá: lo aplica el propio fotograma justo después. */
  if(fr.specKey&&fr.specKey!==specKey&&VEHICLES[fr.specKey])rebuildVehicleMeshFor(fr.specKey);
  car.oilLitres=fr.oilLitres;car.oilLeak=fr.oilLeak;car.oilPending=fr.oilPending;
  if(oilSpots!==fr.oilSpots){oilSpots=fr.oilSpots;drawOil();}
  for(const k in hp)hp[k]=fr.hp[k];
  const changedFrame=frameState!==fr.frameState;
  if(fr.dentSig!==dvr.appliedDentSig){
    dvr.appliedDentSig=fr.dentSig;
    dents.length=0;
    for(const d of fr.dents)dents.push({p:V3(d.px,d.py,d.pz),d:V3(d.dx,d.dy,d.dz),depth:d.depth,r:d.r,seed:d.seed});
    dentVersion++; // la chapa (y su caché de triángulos) se redibuja con estas abolladuras
  }
  // También hay flexión de los bajos sin una nueva abolladura de chapa.
  else if(changedFrame)dentVersion++;
  crushMotion=fr.crushMotion;releaseDue=fr.releaseDue;
  frameState=fr.frameState;massState=fr.massState;mountHealth=fr.mountHealth;
  pendingParts.length=0;pendingParts.push(...fr.pendingParts);
  for(const k in partsLost)partsLost[k]=!!fr.parts[k];
  /* Cortes de chapa + vano motor, solo si la instantánea cambió */
  if(fr.cutsSnap&&fr.cutsSnap!==dvr.appliedCuts){
    dvr.appliedCuts=fr.cutsSnap;
    const ms=bodyMeshes();
    if(ms.length===fr.cutsSnap.list.length)ms.forEach((m,i)=>{
      const c=fr.cutsSnap.list[i];
      if(c)m.userData.cut=new Map(c); else if(m.userData.cut)m.userData.cut.clear();
      invalidateBodyContact();
    });
  }
  const bay=vehMesh.grp.children.find(o=>o.userData.engineBay)||null;
  if(fr.parts.hood){ if(fr.bayMesh&&bay!==fr.bayMesh)vehMesh.grp.add(fr.bayMesh); }
  else if(bay)vehMesh.grp.remove(bay);
  /* Rayones, solo si la instantánea cambió */
  if(fr.scrSnap&&fr.scrSnap!==dvr.appliedScr){
    dvr.appliedScr=fr.scrSnap;
    scrData.set(fr.scrSnap.data); scrCursor=fr.scrSnap.cursor; SCR_U.uScrN.value=fr.scrSnap.n;
    scrTex.needsUpdate=true; strokes=[];
  }
  manualGear=fr.gear2.manual; autoLever=fr.gear2.lever; transMode=fr.gear2.mode;
  reverse=(effectiveGear()===-1);
  if(typeof syncShifter==='function')syncShifter();
  /* Cuerpos: entran los que existían entonces y salen los que
     aparecieron después. La membresía manda sobre las piezas
     desprendidas (debris) y sobre los cuerpos de SITUACIÓN
     (o.sit: las rocas que spawnea el panel): antes de su spawn
     NO existían, así que la busca los retira del mundo (BODIES,
     obstacles y escena) y al avanzar de nuevo sobre su spawn la
     misma membresía los repone tal como estaban; si la línea se
     bifurca en vivo desde el pasado (dvrPlayLive trunca las
     capturas futuras), lo spawneado en el futuro descartado ya
     salió acá y no vuelve. Los cuerpos del mundo sin marca
     (rocas, conos, señales) existen desde el inicio y están en
     todas las capturas: la membresía nunca los toca. La
     geometría de una roca de situación NO se libera al salir:
     la misma busca puede reponerla al avanzar. */
  const inFrame=new Set(fr.bodies.map(b=>b.o));
  for(let i=BODIES.length-1;i>=0;i--){
    const o=BODIES[i];
    if((o.kind==='debris'||o.rock||o.sit)&&!inFrame.has(o)){
      BODIES.splice(i,1);
      const di=debris.indexOf(o); if(di>=0)debris.splice(di,1);
      const oi=obstacles.indexOf(o); if(oi>=0)obstacles.splice(oi,1);
      if(bodyGrab.body===o)releaseBodyGrab();
      scene.remove(o.mesh);
      if(o.rock)o.mesh.geometry.dispose();
    }
  }
  for(const b of fr.bodies){
    const o=b.o;
    if(!BODIES.includes(o)){
      BODIES.push(o);
      if(o.kind==='debris'){ debris.push(o); scene.add(o.mesh); }
      else if(o.rock||o.sit){ if(o.rock&&!obstacles.includes(o))obstacles.push(o); scene.add(o.mesh); }
    }
    /* Posición/orientación/velocidad NO van acá: son continuas
       y las pone dvrApplyContinuous interpoladas. Acá solo las
       banderas discretas del cuerpo. */
    if(o.rock){showFissures(o,b.marks);o.cracks=b.cracks??0;o.lastStoneHit=b.lastStoneHit??-Infinity;}
    o.pin=b.pin;o.anchorBase=b.anchorBase;o.anchorWear=b.anchorWear;o.anchorTime=b.anchorTime;
    o.rest=b.rest; o.sink=b.sink; o.carved=b.carved; o.uprooted=b.up; o.flat=b.flat;
    o.calmT=0; o.onCar=false; o.crushAcc=0;
  }
  /* Agua: volumen de ponds (su suelo se re-deriva de la
     deformación ya restaurada) e inundación del río. Las OLAS ya
     NO se aplanan: las restaura dvrApplyWaves interpoladas, desde
     la instantánea dispersa de la captura (ver cabecera). Acá solo
     se refresca la orilla de los ponds contra el terreno
     restaurado; la subida de la superficie la hace dvrApplyWaves. */
  PONDS.forEach((p,i)=>{ if(fr.ponds[i]){ p.d.set(fr.ponds[i]); p.ground(); p.seen=deformVersion; p.flowing=1; p.version++; } });
  const rebuildRiver=replayRiverList!==fr.floodList||replayRiverRevision!==replayShoreRevision;
  if(rebuildRiver)floodList=fr.floodList.slice();
  floodPending=fr.floodPending; floodProg.fill(0);
  const hyd=fr.hydrology;
  riverGroundDirty=!!hyd?.dirtyRiver;
  waterClock=hyd?.clock||0; _waterT=hyd?.shoreClock||0; floodAcc=hyd?.floodClock||0;
  floodProgressCells.clear();floodCurrent.clear();
  if(hyd){
    for(const [k,v] of hyd.front){floodProgressCells.add(k);floodProg[k]=v;}
    for(const [k,x,z] of hyd.flows)floodCurrent.set(k,[x,z]);
  }
  PONDS.forEach((p,i)=>{
    pondFluxSnapshots.delete(p);
    const saved=hyd?.ponds[i];p.groundDirty=!!saved?.dirty;p.acc=saved?.acc||0;
    p.flowing=saved?saved.flowing:1;
    if(saved?.x){p.fluxX.set(saved.x);p.fluxZ.set(saved.z);}
    else{p.fluxX.fill(0);p.fluxZ.fill(0);}
  });
  const probes=[...hullProbes,...car.wheels.map(w=>waterProbe(w)),...fr.bodies.map(b=>waterProbe(b.o))];
  probes.forEach((p,i)=>{
    const state=hyd?.wakes[i];p.capacity=0;
    if(state)[p.x,p.y,p.z,p.v,p.sub,p.body,p.lastX,p.lastZ]=state;
    else{p.body=null;p.v=p.sub=0;p.y=p.lastX=p.lastZ=undefined;}
  });
  floodSeen=deformVersion; floodVersion++;
  if(rebuildRiver){
    riverSupply();buildFloodMesh();
    replayRiverList=fr.floodList;replayRiverRevision=replayShoreRevision;
  }
  riverTiles.clear();
  for(const p of PONDS)p.updateEdgeLevel();
  for(const b of waterBodies){
    if(b.pond){
      const depth=fr.ponds[PONDS.indexOf(b.pond)];
      if(!depth||b.replayDepth!==depth||!b.shoreSettled){
        b.refresh(b.pond.p.x,b.pond.p.z,b.pond.rad,null);
        b.replayDepth=depth;
      }
    }
    else if(rebuildRiver)b.refresh(0,b.z0+(b.nz-1)*b.dz/2,WORLD,null);
  }
  warm.clear(); // el warm-start del solver no cruza de un instante a otro
}
/* ---- Estado CONTINUO interpolado ---------------------------------
   Todo lo que se mueve de forma continua entre dos capturas
   adyacentes A (índice i) y B (i+1), con fracción a∈[0,1]:
   posición del coche y de los cuerpos con lerp, orientación con
   slerp, velocidades, rpm, y cada rueda (compresión, giro —
   spinVis es un ángulo acumulado, su lerp directo es el camino
   corto correcto —, dirección, hundimiento, carga, desliz).
   Los booleanos y la marcha toman la captura MÁS CERCANA
   (a<0,5 → A; si no, B). Con a=0 el resultado es A exacto. */
const _dvrQA=new THREE.Quaternion(), _dvrQB=new THREE.Quaternion();
function dvrApplyContinuous(frA,frB,a){
  restoreWeather(frA.weather,frB?.weather,a);
  const B=frB||frA; if(B===frA)a=0;
  const L=(x,y)=>a<=0?x:(a>=1?y:x+(y-x)*a), N=a<1?frA:B; // N = captura cercana (discretos sueltos)
  simTime=L(frA.t,B.t); stuckTimer=N.car.stuck; isStuck=false;
  const C=car, s=frA.car, sB=B.car, sn=N.car;
  C.pos.set(L(s.px,sB.px),L(s.py,sB.py),L(s.pz,sB.pz));
  _dvrQA.set(s.qx,s.qy,s.qz,s.qw); _dvrQB.set(sB.qx,sB.qy,sB.qz,sB.qw);
  C.quat.copy(_dvrQA); if(a>0)C.quat.slerp(_dvrQB,a);
  C.vel.set(L(s.vx,sB.vx),L(s.vy,sB.vy),L(s.vz,sB.vz)); C.angVel.set(L(s.wx,sB.wx),L(s.wy,sB.wy),L(s.wz,sB.wz));
  C.rpm=L(s.rpm,sB.rpm); C.gear=sn.gear; C.asleep=sn.asleep; C.drowned=sn.drowned; C.flood=L(s.flood,sB.flood);
  C.shiftT=L(s.shift,sB.shift);C.engineLoad=L(s.engineLoad,sB.engineLoad);C.engineCut=L(s.engineCut,sB.engineCut);
  C.engineOverrun=L(s.engineOverrun,sB.engineOverrun);C.gearboxRPM=L(s.gearboxRPM,sB.gearboxRPM);
  C.ignition=sn.ignition??true;C.beam=sn.beam??0;C.hazards=!!sn.hazards;C.rainLamp=!!sn.rainLamp;
  C.parkingBrake=!!sn.parkingBrake;C.pitLimiter=!!sn.pitLimiter;C.braking=!!sn.braking;
  C.bodyMud=L(s.bodyMud,sB.bodyMud); C.engineDead=sn.dead; C.pinned=sn.pinned; C.pinT=0; C.restT=0;
  C._speedFwd=L(s.sf,sB.sf); C._beta=L(s.beta,sB.beta); C._torquePerWheel=L(s.torq,sB.torq); C._avgSink=L(s.avgSink,sB.avgSink);
  C._maxRut=L(s.maxRut,sB.maxRut); C._anyWater=sn.anyW; maxWaterDepth=L(s.maxWD,sB.maxWD);
  C._centerTerrain=sn.ct?Object.assign({},TERRAINS[sn.ct.zone]||TERRAINS.dirt,{name:sn.ct.name,sub:sn.ct.sub,zone:sn.ct.zone,moist:sn.ct.moist}):TERRAINS.dirt;
  C.wheels.forEach((w,i)=>{
    const f=frA.wheels[i]; if(!f)return;
    const g=B.wheels[i]||f, h=N.wheels[i]||f;
    setCorner(w,h.corner||healthyCorner);w.pressure=L(f.pressure,g.pressure);w.lastStrike=h.lastStrike;
    w.omega=L(f.om,g.om); w.compression=L(f.comp,g.comp); w.spinVis=L(f.spin,g.spin); w.steer=L(f.steer,g.steer); w.health=L(f.health,g.health);
    w.damper=L(f.damper,g.damper); w.lost=h.lost; w.mud=L(f.mud,g.mud); w.sink=L(f.sink,g.sink); w.load=L(f.load,g.load); w.slip=L(f.slip,g.slip);
    w.temperature=L(f.temp,g.temp);w.thermalGrip=tyreTemperatureGrip(w.temperature,tire.thermal);
    w.tyreSlide=L(f.slide,g.slide);w.rho=L(f.rho,g.rho);w.slipAngle=L(f.angle,g.angle);w.waterDepth=L(f.water,g.water);
    w.terrain=replayTyreSurfaces[h.zone]||replayTyreSurfaces.dirt;
    w.contact=h.ct; w.dig=L(f.dig,g.dig); w.sinkS=L(f.sinkS,g.sinkS); w.loadF=L(f.loadF,g.loadF); w.groundY=L(f.gy,g.gy); w.hx=L(f.hx,g.hx); w.hz=L(f.hz,g.hz);
    w.airT=L(f.airT,g.airT); w.landVy=undefined; w.aLag=undefined; w.lastX=undefined; w.skidX=undefined;
  });
  /* Cuerpos presentes en la escena: los que están en A y en B se
     interpolan; los que solo están en una, toman esa. */
  const mapB=new Map(); for(const b of B.bodies)mapB.set(b.o,b);
  const seen=new Set();
  const put=(bA,bB)=>{
    const o=bA.o, bb=bB||bA;
    o.mesh.position.set(L(bA.px,bb.px),L(bA.py,bb.py),L(bA.pz,bb.pz));
    _dvrQA.set(bA.qx,bA.qy,bA.qz,bA.qw); _dvrQB.set(bb.qx,bb.qy,bb.qz,bb.qw);
    o.mesh.quaternion.copy(_dvrQA); if(a>0&&bB)o.mesh.quaternion.slerp(_dvrQB,a);
    o.vel.set(L(bA.vx,bb.vx),L(bA.vy,bb.vy),L(bA.vz,bb.vz)); o.ang.set(L(bA.ax,bb.ax),L(bA.ay,bb.ay),L(bA.az,bb.az));
    const d=bodyDyn(o); o.x=d.x.x; o.z=d.x.z; o.y=o.mesh.position.y;
  };
  for(const b of frA.bodies){ if(!BODIES.includes(b.o))continue; seen.add(b.o); put(b,mapB.get(b.o)); }
  for(const b of B.bodies){ if(seen.has(b.o)||!BODIES.includes(b.o))continue; put(b,b); }
  /* Efectos del mundo: salpicaduras, humo y olas también viajan
     en el tiempo, interpolados como el resto del continuo. */
  replayEffects.restore(frA,B,a);
}
/* Mueve la posición de reproducción a `pos` FRACCIONARIA:
   1) grillas a la base entera i = ⌊pos⌋ por deltas, más la
      fracción del delta de i+1 (surcos que se profundizan de
      forma continua, en ambos sentidos);
   2) estado discreto de la captura más cercana (solo si cambió);
   3) estado continuo interpolado A→B con a = pos − i.
   Funciona igual hacia adelante y hacia atrás, y con cualquier
   velocidad de la rampa: a 0,30× cada cuadro de pantalla avanza
   ~0,15 capturas y la interpolación lo vuelve movimiento, no
   escalones. timeCtl.cursor queda en ⌊pos⌋ (la base entera). */
function dvrSeekFloat(pos){
  const frames=dvr.frames; if(!frames.length)return;
  pos=clamp(pos,0,frames.length-1);
  const i=Math.floor(pos), a=pos-i, j=Math.min(i+1,frames.length-1);
  let base=dvr.gridBase;
  if(base<0||base>frames.length-1)base=i;
  dvrClearPartial(); // las grillas vuelven a la base entera exacta
  let touched=0;
  if(i>base)for(let k=base+1;k<=i;k++)touched+=dvrApplyDelta(frames[k],1);
  else if(i<base)for(let k=base;k>i;k--)touched+=dvrApplyDelta(frames[k],-1);
  dvr.gridBase=i;
  if(a>0&&j>i)touched+=dvrApplyPartial(j,a);
  if(touched)deformVersion++;
  // Las roturas empiezan en su instante registrado, incluso al retroceder.
  dvrApplyDiscrete(frames[i],i);
  dvrApplyContinuous(frames[i],a>0?frames[j]:null,a);
  timeCtl.cursor=i;
}
/* Busca una captura ENTERA exacta (bordes: inicio y presente). */
function dvrSeek(target){
  const frames=dvr.frames; if(!frames.length)return;
  target=clamp(Math.round(target),0,frames.length-1);
  timeCtl.playPos=target;
  dvrSeekFloat(target);
}
/* ---------------- REPRODUCCIÓN (rebobinar / avanzar) ---------------- */
/* Velocidad del recorrido al MANTENER APRETADO: arranca LENTA
   (0,30×) y acelera de forma progresiva mientras se mantiene —
   duplicación suave (×2 cada ~1,1 s) hasta un tope de 6× — para
   que los primeros instantes sean de precisión (nada de saltos
   bruscos al empezar) y un mantenimiento largo recorra los 90 s
   sin esperar un minuto y medio. El PLAY (▶) NO pasa por acá:
   play nunca reproduce la grabación (ver dvrPlayLive). */
function scrubRate(){
  if(!timeCtl.holdDir)return timeScale();
  return timeScale()*Math.min(6,0.3*Math.pow(2,timeCtl.holdT*0.9));
}
/* TASA DE AUDIO DEL TIEMPO (para 10-audio): cómo debe sonar el
   mundo según el modo de la grabadora —
     · 'live'    → null: el audio usa su camino de siempre
                   (timeScale() de cámara lenta);
     · 'paused'  → 0: SILENCIO TOTAL — pausado todo, no se
                   escucha nada: updateAudio cierra la compuerta
                   de tiempo y suprime los disparos;
     · 'rewind'  → −scrubRate(): el sonido va A LA INVERSA, a la
                   velocidad del recorrido (las voces continuas
                   suenan con sus buffers invertidos, ver 10-audio);
     · 'forward' → +scrubRate(): el sonido suena MÁS VELOZ, a la
                   velocidad del avance mantenido (hasta 6×).
   La rampa es la misma del recorrido visual: arranca a 0,30× y
   acelera mientras se mantiene apretado. */
function timeAudioRate(){
  if(timeCtl.mode==='live')return null;
  if(timeCtl.mode==='paused')return 0;
  if(timeCtl.mode==='rewind')return -scrubRate();
  if(timeCtl.mode==='forward')return scrubRate();
  return 1;
}
function dvrScrub(rawDt){
  /* GUARDIA DE RAÍZ: el recorrido de la grabación SOLO existe
     mientras un mantener apretado está activo (modos 'rewind' /
     'forward', puestos por startTimeRew/startTimeFwd y cerrados
     por stopTimeScrub al soltar). Fuera de esos modos esta
     función no mueve NADA: sin la guardia, el sentido por defecto
     era +1 (hacia adelante) y cualquier llamada en pausa o en
     vivo reproducía la historia hasta el presente — exactamente
     el «doy play y el avance se dispara hasta el último momento»
     que reportó el usuario. PLAY jamás llama a dvrScrub: su
     camino es toggleTimePause → dvrPlayLive (bifurcación en
     vivo), y esta guardia hace esa separación estructural, no
     solo convencional. */
  if(timeCtl.mode!=='rewind'&&timeCtl.mode!=='forward')return;
  const head=timeHead(); if(head<1)return;
  const dir=timeCtl.mode==='rewind'?-1:1;
  /* SONIDO DEL RECORRIDO (pase general DVR-3, 10-audio): los
     DISPAROS grabados en la bitácora de eventos suenan al ser
     cruzados por el cursor — a la inversa rebobinando, más
     veloces avanzando, por el emisor general auEmit. tA es el
     instante de simulación ANTES de mover el cursor en este
     cuadro; tras la busca, simTime es el instante alcanzado.
     El despacho va ANTES de cualquier setTimeMode('paused'):
     la magnitud se lee del modo de recorrido aún vigente. */
  const tA=simTime;
  const fireSnd=()=>{ if(typeof auScrubEvents==='function')auScrubEvents(tA,simTime); };
  if(timeCtl.holdDir===dir)timeCtl.holdT+=rawDt; // el tiempo mantenido manda en la rampa
  timeCtl.playPos=positionAtTime(tA+dir*scrubRate()*rawDt);
  if(dir<0&&timeCtl.playPos<=timeMinPosF()){
    /* LIMITE DE RETROCESO alcanzado: 30 s atras desde el presente
       (o el inicio de la grabacion, lo que llegue antes). El reloj
       se vacio: la regresion se DETIENE y queda en pausa en ese
       punto exacto; mantener rebobinar apretado no sigue. */
    timeCtl.playPos=timeMinPosF(); dvrSeekFloat(timeCtl.playPos); fireSnd(); setTimeMode('paused'); return;
  }
  if(timeCtl.playPos<=0){
    timeCtl.playPos=0; dvrSeek(0); fireSnd(); setTimeMode('paused'); return;
  }
  if(timeCtl.playPos>=head){
    timeCtl.playPos=head; dvrSeek(head); fireSnd(); setTimeMode('paused'); return; // presente alcanzado: PAUSA en el presente — NO se retoma el vivo solo; hace falta un play explícito (así mantener ⏩ de más no despausa el juego por accidente)
  }
  dvrSeekFloat(timeCtl.playPos); // FRACCIONARIO: interpolado entre capturas, nunca redondeado a la captura entera (eso era el tironeo)
  fireSnd();
  syncTimeUI();
}
/* (Las partículas y el humo ya NO se limpian al salir del vivo:
   están grabados en cada captura y la busca los restaura tal como
   estaban en ese instante — congelados en la pausa, viajando hacia
   atrás al rebobinar. Ver 15-replay-effects.) */
/* ---------------- MODOS Y CONTROLES ---------------- */
function setTimeMode(m){
  if(timeCtl.mode===m){ syncTimeUI(); return; }
  const was=timeCtl.mode;
  if(m!=='live'&&was==='live'){
    timeCtl.cursor=timeHead(); timeCtl.playPos=timeCtl.cursor;
    /* Al salir del vivo las grillas están EXACTAS en el presente
       y nada discreto está «aplicado» como pasado: la primera
       busca interpola desde ahí sin saltos. */
    replayRiverList=null;for(const b of waterBodies){b.replayAll=true;b.replayFlat=false;b.replayDepth=null;}
    dvr.gridBase=timeCtl.cursor; dvr.partial=null; dvr.appliedIdx=-999;
  }
  /* OJO: pasar a rewind/forward desde pausa (o entre ellos) NO
     toca playPos: la posición fraccionaria actual ES el punto
     exacto desde el que se sigue — forzarla al cursor entero
     pegaba un salto de hasta media captura en cada arranque. */
  /* Un agarre en curso no cruza al pasado: se suelta. */
  if(m!=='live'){
    if(typeof carGrab!=='undefined'){carGrab.active=false;carGrab.pointerId=-1;}
    if(bodyGrab.body)releaseBodyGrab();
    if(typeof _cv!=='undefined')_cv.style.cursor='';
  }
  if(m==='live'||m==='paused'){ timeCtl.holdDir=0; timeCtl.holdT=0; } // la rampa solo vive durante un mantener apretado
  if(m==='live'){rewindOrigin=null;showTyreMarks(tyreMarkStart,tyreMarkEnd);}
  timeCtl.mode=m;
  syncTimeUI();
}
/* ---------------- PLAY EN VIVO DESDE EL PASADO (bifurcación) ----------------
   Play pausado en el pasado NO reproduce la grabación: reanuda la
   simulación EN VIVO desde el instante exacto de playPos y la
   historia grabada más allá de ese punto se DESCARTA (se
   sobrescribe a medida que se juega). Mecánica:
     · playPos entera: la historia se trunca en ese fotograma; las
       grillas ya están exactas en él y dvr.prev pasa a ser su
       foto, así la próxima captura encadena su delta desde ahí.
     · playPos fraccionaria: el estado visible es la interpolación
       entre los fotogramas i e i+1. Se reconstruye dvr.prev como
       el estado de grillas EXACTO de i (revirtiendo en una copia
       las celdas del parcial ya aplicado), se trunca la historia
       en i y se fuerza una captura inmediata en modo vivo: el
       fotograma nuevo ES el instante bifurcado (su delta de
       grillas sale de prev = estado de i → estado interpolado
       actual, con lo que la cadena de deltas queda íntegra y un
       rebobinado futuro cruza la bifurcación sin error), y las
       partículas, el humo y las olas se capturan tal como se ven.
   dvr.lastCap se ajusta en ambos casos para que la grabación
   continúe al ritmo de 30/s desde el tiempo bifurcado, sin huecos
   ni esperas hasta el antiguo presente. */
function dvrPlayLive(){
  rewindOrigin=null;
  const head=timeHead(), pos=clamp(timeCtl.playPos,0,head);
  if(pos>=head-1e-9){ setTimeMode('live'); return; } // en el presente: vivo normal, historia intacta
  dvrSeekFloat(pos); // el estado exacto (interpolado) queda aplicado: coche, terreno, agua, efectos
  branchTyreMarks();
  /* El futuro grabado se sobrescribe: sus EVENTOS DE AUDIO
     también se descartan (10-audio), o un rebobinado futuro
     sonaría choques de una línea temporal que ya no existe. */
  if(typeof auEventsTruncate==='function')auEventsTruncate(simTime);
  const i=Math.floor(pos), a=pos-i;
  timeCtl.holdDir=0; timeCtl.holdT=0;
  if(a<1e-4){
    dvr.frames.length=i+1;
    dvr.prev=DVR_GRIDS.map(g=>g.slice());
    dvr.gridBase=i; dvr.partial=null;
    dvr.lastCap=dvr.frames[i].t;
    timeCtl.cursor=i; timeCtl.playPos=i;
    timeCtl.mode='live';
    syncTimeUI();
    return;
  }
  const frJ=dvr.frames[i+1];
  const prevAtI=DVR_GRIDS.map((arr,g)=>{
    const cp=arr.slice(), d=frJ&&frJ.delta?frJ.delta[g]:null;
    if(d)for(let k=0;k<d.idx.length;k++)cp[d.idx[k]]=d.ov[k];
    return cp;
  });
  dvr.frames.length=i+1;
  // El instante interpolado puede contener solo una fracción del delta futuro.
  frJ.delta?.forEach((delta,g)=>{if(delta)for(const i of delta.idx)markHistory(g,i);});
  dvr.prev=prevAtI;
  dvr.gridBase=i; dvr.partial=null;
  timeCtl.mode='live';
  dvr.lastCap=simTime-1; // fuerza la captura inmediata del instante bifurcado
  dvrCapture(); // empuja el fotograma del instante exacto como nuevo presente y deja cursor/playPos en él
  syncTimeUI();
}
function toggleTimePause(){
  /* PLAY con control total: en vivo, pausa; pausado en el
     PRESENTE, vuelve a vivo sin tocar la historia; pausado en el
     PASADO, reanuda EN VIVO desde ese instante exacto y el futuro
     grabado se sobrescribe (dvrPlayLive) — reproducir lo grabado
     hacia el presente es solo del avance mantenido; y rebobinando
     o avanzando, pausa sobre la grabación en ese instante. */
  if(timeCtl.mode==='live')setTimeMode('paused');
  else if(timeCtl.mode==='paused'){
    if(timeCtl.playPos>=timeHead()-1e-9)setTimeMode('live');
    else dvrPlayLive();
  }
  else setTimeMode('paused'); // rebobinando o avanzando: pausa sobre la grabación
}
/* ---------------- PLAY CON LOS PEDALES (ACELERAR / FRENO) ----------------
   El atajo de los pedales vive ACÁ, junto a la máquina de
   estados, y los pointerdown de #tGas/#tBrake (12-input) solo lo
   llaman: la versión anterior decidía en 12-input con una cadena
   de guardas typeof sobre timeCtl/dvrPlayLive/timeHead y la
   condición exacta «mode==='paused' y playPos<head» — si el
   estado real del jugador no calzaba EXACTO en esa forma (pausa
   en el presente tras avanzar hasta el final, o el pedal pisado
   una fracción antes de soltar el rebobinado, con el modo aún en
   'rewind'), el toque no despausaba y el atajo «no funcionaba».
   Esta función cubre TODA pausa y todo recorrido en curso:
     · pausado en el PRESENTE → vivo normal, historia intacta;
     · pausado en el PASADO → dvrPlayLive: vivo desde ese
       instante exacto, el futuro grabado se sobrescribe;
     · rebobinando o avanzando (el otro dedo aún mantiene el
       recorrido) → dvrPlayLive desde el playPos alcanzado: el
       recorrido se corta y se juega desde ahí — y al soltar el
       botón de recorrido después, stopTimeScrub no repausa,
       porque el modo ya no es el de su recorrido.
   En vivo no hace nada (el pedal es solo pedal). Al despausar,
   la ÓRBITA de controles de tiempo se pliega sola: el jugador ya
   está manejando y el arco no debe quedar flotando sobre la
   vista (setTimeCluster es de 13-ui, que carga antes). */
function timePedalPlay(){
  if(timeCtl.mode==='live')return false;
  if(timeCtl.mode==='paused'&&timeCtl.playPos>=timeHead()-1e-9)setTimeMode('live');
  else dvrPlayLive();
  if(typeof setTimeCluster==='function')setTimeCluster(false);
  return true;
}
/* MANTENER APRETADO (botones ⏪/⏩ y teclas ,/.): start pone el
   modo en marcha; stop — al soltar el botón o la tecla — pausa
   EXACTAMENTE en el punto alcanzado. Nada de interruptores:
   cuánto se recorre lo decide el tiempo que se mantiene. */
function startTimeRew(){
  if(dvr.frames.length<2)return;
  if(timeCtl.mode==='live'){ timeCtl.cursor=timeHead(); timeCtl.playPos=timeCtl.cursor; }
  if(timeCtl.playPos===timeHead()){
    const start=rewindStartIndex();
    rewindOrigin=dvr.frames[start].t;
    if(start<timeHead()){
      setTimeMode('rewind'); // fija la base real de las grillas antes del salto
      dvrSeek(start);
      if(!start){setTimeMode('paused');return;}
    }
  }
  if(timeCtl.playPos<=timeMinPosF()+1e-9)return; // sin presupuesto: ya se retrocedio el maximo (30 s desde el presente) o se esta en el inicio de la grabacion
  setTimeMode('rewind');
  timeCtl.holdDir=-1; timeCtl.holdT=0; // la rampa arranca de cero: lento al principio
}
function startTimeFwd(){
  /* REGLA DE LA GRABADORA: avanzar solo reproduce lo grabado
     hasta el presente. En el presente no hay nada que avanzar:
     mantener apretado ⏩ no hace nada. */
  if(timeCtl.cursor<timeHead()){
    setTimeMode('forward');
    timeCtl.holdDir=1; timeCtl.holdT=0;
  }
}
function stopTimeScrub(dir){
  if(timeCtl.mode===dir)setTimeMode('paused'); // pausa en el punto exacto alcanzado (setTimeMode limpia la rampa)
}
