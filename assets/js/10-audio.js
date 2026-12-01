/* ======== 10 · AUDIO — SFX y loops CC0: motor, barro, agua, impactos y ambientes ======== */
'use strict';
/* Las grabaciones se cargan desde assets/audio, con créditos en README.md.
   10-engine-audio mezcla las capas de cada vehículo con el régimen y la carga.
   Este mezclador controla el ambiente, los neumáticos, el agua, el barro y
   los impactos. La grabadora conserva los eventos y funde las voces hacia
   sus buffers invertidos durante el rebobinado. La pausa suspende el contexto
   y el botón Sonido controla la ganancia maestra. */
let audioCtx=null, masterGain=null, audioMuted=false;
/* Rocas con sonido (esta ronda): dos one-shots CC0 de Freesound
   incrustados como todo el audio — golpe liviano «rock hit»
   (Link-Boy #414853) y golpe pesado de roca/ladrillo (InMotionAudio
   #702860) — y un loop de rodadura de piedras (iwanPlays #567249,
   «Bricks/Stones/Rocks/Gravel Falling», CC0) cosido sin costura
   con makeLoopSeamless tras un lowpass, cuya ganancia sigue en
   updateAudio a las rocas que ruedan en contacto con algo. Los
   disparos de impacto viven en 06-damage (bodyGroundImpact para el
   suelo, rockImpactSounds para el resto de pares del solver) y el
   volumen sigue la energía: velocidad de acercamiento × masa en
   escala logarítmica, atenuado por distancia al coche. Todo pasa
   por masterGain: el interruptor Sonido silencia también esto.
   - Pase «tubo de metal» (usuario: «tiene un sonido extraño en el
     medio, el anterior, como de un tubo de metal pegando»),
     medido con FFT por ventanas de 50 ms sobre los archivos:
     eran TRES cosas. (1) La muestra PESADA era casi toda una
     resonancia pura sostenida a ~2,73 kHz (tonalidad 0,69-0,83
     en el ataque, RMS 0,20) con otra a ~1,62 kHz — el anillo de
     un tubo metálico hueco, no un golpe de piedra. Corregida en
     el archivo: dos pares de notch en cascada (2760 Hz ancho
     460, 1620 Hz ancho 300) + lowpass 6,2 kHz, cola muerta
     recortada (0,92 -> 0,42 s) y nivel restaurado (+4,9 dB,
     pico -1,3 dB): el ataque ahora lo domina el cuerpo a
     ~1,3 kHz (tonalidad 0,45, RMS 0,136). (2) La muestra LIVIANA
     traía DOS golpes: el «clac» de piedra a 0,02 s y un segundo
     evento casi tan fuerte (RMS 0,123 contra 0,161) a ~0,35 s,
     dominado por 4-7,4 kHz — el tintineo extraño «en el medio»
     de cada golpe suave. Recortada al primer golpe (0,30 s,
     fade final 0,20-0,30). (3) En el código, damageAt disparaba
     TAMBIÉN el impacto genérico por niveles (sartén / golpe de
     metal) cuando una roca golpeaba el coche, y lo mismo el
     aplastamiento sostenido: el sonido ANTERIOR sonaba dentro
     del golpe de piedra. Ahora el sonido sigue al material:
     mat 'rock' no dispara el genérico ni en damageAt ni en el
     aplastamiento (06-damage); la piedra suena solo a piedra. */
let rockHitLightBuf=null, rockHitHeavyBuf=null;
let rockRollGain=null, rockRollFilter=null, rockRollSrc=null;
let ambWindGain=null, ambRiverGain=null;
let splashBuf=null;
let hitLightBuf=null, woodTap=null, crashExteriorBuf=null, crashInteriorBuf=null, crashMetalBuf=null;
let churnGain=null, churnSrc=null;
let mudBuf=null, mudChurnGain=null, mudChurnSrc=null;
let splashCooldown=0, prevAnyWater=false, audioT=0;
let audioRateScale=1; // factor de velocidad de reproducción suavizado que sigue a timeScale() (cámara lenta); lo aplica updateAudio a cada loop y auOneShot a cada disparo
let smGear=1;
/* Tiempo DVR y audio (esta ronda, ver la nota «DVR pass» de la
   cabecera): compuerta de silencio total en pausa, voces
   INVERTIDAS para el rebobinado y tasa firmada del recorrido. */
let timeGate=null; // ganancia en serie tras masterGain: 1 en vivo/recorrido, 0 en pausa (silencio total sin tocar el mute)
let auUserGestured=false; // ya hubo UNA interacción real del usuario: habilita el reintento de resume() por activación persistente en updateAudio (pase DVR-2)
let auSuspendedByPause=false; // el contexto está suspendido POR la pausa de la grabadora: ni auGesture ni el reintento deben reanudarlo — solo salir de la pausa
let auTimeMode='live'; // modo de tiempo vigente para el audio: live | paused | rewind | forward (lo actualiza updateAudio; auOneShot lo respeta)
let auPrevSimTime=-1; // simTime del cuadro anterior: detecta los saltos hacia atrás para el enforcement de coherencia temporal (auFixTimelineStamps)
let revMix=0; // fundido direccional suavizado: 0 = voces normales, 1 = voces invertidas (rebobinado)
// La voz de carrera se mezcla en 10-race-audio.
let churnRevSrc=null, churnFwdGain=null, churnRevGain=null; // churn de agua: idem
let mudRevSrc=null, mudFwdGain=null, mudRevGain=null; // squelch de barro: idem
let rockRevSrc=null, rockFwdGain=null, rockRevGain=null; // rodadura de rocas: idem
let ambForestGain=null; // ganancia del loop de bosque (para fundirlo durante el recorrido)
/* COHERENCIA DEL AMBIENTE (pedido de Guille: «si es de noche se
   escuchan los pájaros cantar»): el loop de bosque ES canto de
   pájaros diurnos, y su ley vieja lo fijaba a 0,05 sin mirar la
   hora — sonaba igual a mediodía que a las 3 de la mañana. Ahora
   TODO el ambiente pasa por las condiciones reales de la
   simulación, leídas cada cuadro de las mismas fuentes que la
   imagen (weather.sun de 03-weather sale de la hora solar;
   weather.rain / weather.effectiveWind del clima vigente):
   - ambDayFactor(): 0 de noche cerrada, 1 con el sol ya arriba,
     con la franja del crepúsculo en el medio (el sol cruza el
     horizonte con sun.y = 0 hacia las ~04:45 y ~19:15; el canto
     amanece un poco antes, como el coro del alba real, y se
     apaga al caer la tarde). En el recorrido del DVR la hora se
     restaura con la grabación, así que el ambiente suena como
     sonaba en ese instante de la historia.
   - Los pájaros además se refugian: con lluvia presente cantan
     mucho menos y con temporal casi nada, y el viento fuerte
     también los tapa. De noche no queda silencio muerto: siguen
     el viento y el río, que no dependen de la luz.
   - El viento (las DOS voces: el loop ambient-wind de este
     módulo y el «Viento suave» del banco en 10-sfx) tenía piso
     constante: sonaba brisa en calma absoluta, quieto y sin
     viento del clima. Ahora ambas voces nacen de cero y crecen
     con el viento real (el del clima o el aire del avance). */
function ambDayFactor(){
  if(typeof weather==='undefined'||!weather||!weather.sun)return 1;
  return sstep(-0.07,0.16,weather.sun.y);
}
/* Gancho de verificación (sonda/arnés): el estado de coherencia
   del ambiente tal como lo está calculando la ley en vivo. */
window.__ambience=()=>({
  hour:(typeof weather!=='undefined'&&weather)?weather.hour:null,
  sunY:(typeof weather!=='undefined'&&weather&&weather.sun)?weather.sun.y:null,
  day:ambDayFactor(),
  rain:(typeof weather!=='undefined'&&weather)?weather.rain:0,
  wind:(typeof weather!=='undefined'&&weather)?weather.effectiveWind:0,
  forest:ambForestGain?ambForestGain.gain.value:null,
  windAmb:ambWindGain?ambWindGain.gain.value:null,
  river:ambRiverGain?ambRiverGain.gain.value:null
});
/* Pase GENERAL DVR-3 (ver cabecera): registro direccional de
   loops, caché de buffers invertidos y bitácora de eventos de
   disparo — el mecanismo ÚNICO del sonido en el viaje en el
   tiempo, para toda la simulación. */
const auDirVoices=[]; // pares {f, r} de ganancias direccionales de TODO loop continuo: auApplyDirMix funde entre la voz normal (f) y la INVERTIDA (r) según revMix
const auRevCache=new Map(); // buffer -> su copia invertida (auRevBuf): cualquier muestra se puede reproducir al revés sin código por sonido
const auEventLog=[]; // bitácora de disparos en vivo {t, buf, g, rate, off, dying}: la grabadora los reproduce al cruzarlos (auScrubEvents)
let mudPrevD=[-1,-1,-1,-1], mudDefSm=[0,0,0,0]; // per-wheel deformation tracking (deformation pass, see header): previous w.sink and smoothed positive sink rate
/* Tyre rolling voices (tyre pass, see header): one generated noise
   buffer feeding a lowpassed roll voice, a bandpassed grit/crackle
   voice (LFO flutter) and a narrow squeal voice. All start silent;
   updateAudio mixes them per wheel and per surface. */
let tyreRollGain=null, tyreRollFilter=null, tyreGritGain=null, tyreGritFilter=null, tyreGritLfoDepth=null, tyreSquealGain=null, tyreSquealFilter=null;
let tyreSrcRoll=null, tyreSrcGrit=null, tyreSrcSqueal=null; const tyreLfos=[]; // fuentes y LFO de neumático: su playbackRate sigue la escala de tiempo en updateAudio
const TYRE_PROFILES={
  asphalt:{roll:0.17,freq:980, grit:0.015,gfreq:3000},
  cement: {roll:0.16,freq:920, grit:0.012,gfreq:2800},
  dirt:   {roll:0.21,freq:640, grit:0.09, gfreq:1800},
  grass:  {roll:0.12,freq:430, grit:0.004,gfreq:1500},
  gravel: {roll:0.18,freq:780, grit:0.36, gfreq:2700},
  sand:   {roll:0.20,freq:500, grit:0.15, gfreq:1500},
  mudShallow:{roll:0.075,freq:330,grit:0.010,gfreq:1200},
  mud:    {roll:0.065,freq:300, grit:0.008,gfreq:1100},
  mudDeep:{roll:0.055,freq:270, grit:0.006,gfreq:1000},
  wetmud: {roll:0.055,freq:280, grit:0.006,gfreq:1000},
  riverbed:{roll:0.16,freq:580, grit:0.20, gfreq:2000}
};
const tyreZoneSm={}; for(const k in TYRE_PROFILES)tyreZoneSm[k]=0; // JS-side low-passed zone weights: the crossfade
let tyreSinkSm=0; // low-passed weighted sinkage (darkens the roll filter on soft ground)
async function auDecode(path){
  const bytes=await embedBytes(path);
  if(!bytes)throw new Error('audio no disponible: '+path);
  return audioCtx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
}
/* Make a buffer loop seamlessly: drop the last `fade` seconds and
   blend them into the head, so the last sample of the loop flows
   into the first with an ordinary in-recording step instead of the
   raw file's level jump (the wrap click heard as knocking). */
function makeLoopSeamless(buf,loopSec){
  const fade=Math.min(Math.floor(buf.sampleRate*0.4),Math.floor(buf.length/4));
  if(fade<1024)return buf;
  /* Optional explicit loop length (seconds): the engine idle uses a
     phase-aligned length measured from the recording itself (see
     the surge note in the header): at the default length the wrap
     fell between combustion pulses and ate one every loop. */
  const len=loopSec>0?Math.min(Math.floor(buf.sampleRate*loopSec),buf.length-fade):buf.length-fade;
  const out=audioCtx.createBuffer(buf.numberOfChannels,len,buf.sampleRate);
  for(let ch=0;ch<buf.numberOfChannels;ch++){
    const d=buf.getChannelData(ch), o=out.getChannelData(ch);
    o.set(d.subarray(0,len));
    for(let i=0;i<fade;i++){ const t=i/fade; o[i]=d[i]*t+d[len+i]*(1-t); }
  }
  return out;
}
function reverseBuffer(buf){
  const out=audioCtx.createBuffer(buf.numberOfChannels,buf.length,buf.sampleRate);
  for(let ch=0;ch<buf.numberOfChannels;ch++){
    const d=buf.getChannelData(ch), o=out.getChannelData(ch);
    for(let i=0;i<buf.length;i++)o[i]=d[buf.length-1-i];
  }
  return out;
}
/* Copia invertida de CUALQUIER buffer, con caché: la pieza que
   hace el reversing GENERAL — no hace falta una muestra «al
   revés» por sonido; toda muestra presente o futura se da
   vuelta acá, una sola vez, y queda guardada. */
function auRevBuf(buf){
  let r=auRevCache.get(buf);
  if(!r){ r=reverseBuffer(buf); auRevCache.set(buf,r); }
  return r;
}
/* EMISOR GENERAL de one-shots: el ÚNICO punto por el que sale
   cualquier disparo del juego (pase DVR-3). Aplica la tasa
   FIRMADA del tiempo: signo +1 reproduce el buffer con la tasa
   multiplicada por `mag`; signo −1 reproduce el buffer
   INVERTIDO a esa misma magnitud — el MISMO sonido dado vuelta,
   con su ataque al final, como suena una grabación al revés.
   En vivo lo llama auOneShot con la escala de cámara lenta; en
   el recorrido lo llama auScrubEvents con la magnitud del viaje.
   El offset (saltar el ataque de la muestra) solo tiene sentido
   hacia adelante: al revés el ataque ES el final del sonido. */
function auEmit(buf,g,rate,off,sign,mag){
  if(!buf||!audioCtx)return;
  const src=audioCtx.createBufferSource();
  src.buffer=sign<0?auRevBuf(buf):buf;
  src.playbackRate.value=Math.max(0.05,(rate||1)*(mag||1));
  const gn=audioCtx.createGain(); gn.gain.value=g;
  src.connect(gn); gn.connect(masterGain);
  src.start(0,sign<0?0:(off||0));
}
/* BITÁCORA DE EVENTOS (pase DVR-3): en vivo, cada disparo se
   anota con su instante de simulación. La grabadora poda la
   bitácora con su ventana de 90 s (auEventsPrune desde
   dvrCapture), la trunca al bifurcar con play (auEventsTruncate
   desde dvrPlayLive: el futuro sobrescrito deja de existir
   también como sonido) y la limpia al reiniciar la historia
   (auEventsClear desde dvrResetHistory). */
function auLogEvent(buf,g,rate,off,dying){
  if(typeof simTime!=='number')return;
  auEventLog.push({t:simTime,buf:buf||null,g:g||0,rate:rate||1,off:off||0,dying:!!dying});
  if(auEventLog.length>800)auEventLog.splice(0,auEventLog.length-800); // cota dura además de la poda por ventana
}
function auEventsPrune(tMin){ while(auEventLog.length&&auEventLog[0].t<tMin-0.001)auEventLog.shift(); }
function auEventsTruncate(tMax){ while(auEventLog.length&&auEventLog[auEventLog.length-1].t>tMax+1e-6)auEventLog.pop(); }
function auEventsClear(){ auEventLog.length=0; }
/* DESPACHO DEL RECORRIDO: lo llama dvrScrub (15-time) con los
   instantes de simulación entre los que el cursor se movió en
   este cuadro. Todo evento cruzado se reproduce por el emisor
   general con la dirección del movimiento: hacia adelante, más
   veloz (magnitud del recorrido, misma ley que los loops:
   max(1,|tasa|) capada a 3×); hacia atrás, A LA INVERSA y en
   orden inverso — lo último que pasó suena primero, como en
   una cinta rebobinada de verdad. Convención de bordes sin
   solape entre cuadros consecutivos: adelante (tA, tB],
   atrás [tA, tB). */
function auScrubEvents(tA,tB){
  if(!audioCtx||!auEventLog.length||tA===tB)return;
  const tr=(typeof timeAudioRate==='function')?timeAudioRate():null;
  const mag=clamp(Math.max(1,Math.abs(tr||1)),1,3);
  const fwd=tB>tA, lo=Math.min(tA,tB), hi=Math.max(tA,tB), hits=[];
  for(const ev of auEventLog)if(fwd?(ev.t>lo&&ev.t<=hi):(ev.t>=lo&&ev.t<hi))hits.push(ev);
  hits.sort((a,b)=>fwd?a.t-b.t:b.t-a.t);
  for(const ev of hits){
    if(ev.dying)auDyingSound(fwd?1:-1,mag,1/mag);
    else if(ev.buf)auEmit(ev.buf,ev.g,ev.rate,ev.off,fwd?1:-1,mag);
  }
}
/* Loop continuo CON voz invertida registrada (pase DVR-3): la
   voz normal y la invertida (auRevBuf) se anotan en auDirVoices
   y auApplyDirMix las funde según revMix — así TODO loop que
   nace por acá (ambiente: bosque, viento, río) suena al revés
   al rebobinar y más veloz al avanzar, sin código por loop.
   Devuelve la ganancia de salida, que la ley de cada ambiente
   sigue manejando como antes. */
function auLoop(buf,gainVal){
  const g=audioCtx.createGain(); g.gain.value=gainVal; g.connect(masterGain);
  const f=audioCtx.createGain(); f.gain.value=1; f.connect(g);
  const r=audioCtx.createGain(); r.gain.value=0; r.connect(g);
  const s1=audioCtx.createBufferSource(); s1.buffer=buf; s1.loop=true; s1.connect(f); s1.start();
  const s2=audioCtx.createBufferSource(); s2.buffer=auRevBuf(buf); s2.loop=true; s2.connect(r); s2.start();
  auDirVoices.push({f,r});
  return g;
}
function auOneShot(buf,gainVal,rate,offset){
  if(!buf||!audioCtx)return;
  /* En VIVO: sale por el emisor general con la escala de tiempo
     vigente (cámara lenta) y queda REGISTRADO en la bitácora —
     así la grabadora lo puede sonar a la inversa o acelerado al
     cruzar su instante durante el recorrido. Fuera del vivo los
     llamadores directos se suprimen: en pausa manda el silencio
     total, y durante el recorrido los disparos llegan SOLO
     desde la bitácora (auScrubEvents) — un borde de updateAudio
     (chapoteo, rev de largada) no debe duplicar el que la
     grabación ya trae. Los llamadores de física solo existen en
     vivo de todos modos. */
  if(auTimeMode!=='live')return;
  auEmit(buf,gainVal,rate||1,offset||0,1,audioRateScale);
  auLogEvent(buf,gainVal,rate||1,offset||0,false);
}
/* Copy of a buffer starting `startSec` in (drops the splash attack). */
function cropBuffer(buf,startSec){
  const off=Math.min(Math.floor(buf.sampleRate*startSec),buf.length-1024);
  if(off<=0)return buf;
  const out=audioCtx.createBuffer(buf.numberOfChannels,buf.length-off,buf.sampleRate);
  for(let ch=0;ch<buf.numberOfChannels;ch++)out.getChannelData(ch).set(buf.getChannelData(ch).subarray(off));
  return out;
}
/* Continuous mud/water churn: splash body (attack cropped) looped
   seamlessly behind a lowpass; its gain is driven per-frame by slip,
   so churning swells and fades instead of knocking per retrigger. */
function startChurn(buf){
  if(churnSrc||!buf)return;
  const loopBuf=makeLoopSeamless(cropBuffer(buf,0.11));
  const f=audioCtx.createBiquadFilter(); f.type='lowpass'; f.frequency.value=900; f.Q.value=0.4;
  churnGain=audioCtx.createGain(); churnGain.gain.value=0;
  f.connect(churnGain); churnGain.connect(masterGain);
  /* Voz normal + voz INVERTIDA (rebobinado), fundidas por
     churnFwdGain/churnRevGain según revMix en updateAudio. */
  churnFwdGain=audioCtx.createGain(); churnFwdGain.gain.value=1; churnFwdGain.connect(f);
  churnRevGain=audioCtx.createGain(); churnRevGain.gain.value=0; churnRevGain.connect(f);
  auDirVoices.push({f:churnFwdGain,r:churnRevGain}); // registro direccional general (pase DVR-3)
  churnSrc=audioCtx.createBufferSource();
  churnSrc.buffer=loopBuf; churnSrc.loop=true;
  churnSrc.connect(churnFwdGain); churnSrc.start();
  churnRevSrc=audioCtx.createBufferSource();
  churnRevSrc.buffer=reverseBuffer(loopBuf); churnRevSrc.loop=true;
  churnRevSrc.connect(churnRevGain); churnRevSrc.start();
}
/* Collision one-shots (all CC0, Freesound — credits in the panel),
   tiered by the normal impact speed damageAt() already gated: it
   refuses hits under 2.2 m/s and re-fires at most every 0.18 s, so
   one crash cannot retrigger per physics substep. Volume follows
   the impact speed inside each tier; the rate jitters slightly so
   repeated hits don't sound stamped from the same mould. */
function playWoodContact(speed,mass){
  auOneShot(woodTap,clamp(speed*.045,.025,.45),clamp(1.05-Math.log1p(mass)*.045,.65,1));
}
// Muestras cortas opcionales por vehículo. auOneShot las conserva en el DVR.
const eventBuffers=new Map();
let loadedAudioProfile=null;
function eventSample(key){
  const path=spec.audio?.assets?.[key];if(!path||!audioCtx)return null;
  if(!eventBuffers.has(path)){eventBuffers.set(path,null);auDecode(path).then(b=>eventBuffers.set(path,b)).catch(()=>{});}
  return eventBuffers.get(path);
}
function isCockpitView(){ return camMode===3&&!orbit.on&&!noclip.on; }
function playImpactSound(speed,work=.5*vehicleMass()*speed*speed,distance=0,mat,kind){
  if(!audioCtx||work<=0)return;
  /* MATRIZ DE IMPACTOS (10-impact): la mezcla la decide la matriz
     por tipo y material con intensidad continua. El llamador puede
     declarar mat/kind; sin declaración se asume choque contra
     suelo, el caso genérico de siempre. El código por escalones
     de abajo queda SOLO como respaldo si la matriz no cargó. */
  if(typeof impactMix==='function'){ impactMix(speed,work,kind||'crash',mat||'ground',distance||0); return; }
  // La energía normal del contacto gobierna el volumen. La velocidad distingue roce de choque.
  const severity=Math.max(sstep(2.5,10,speed),sstep(3500,45000,work));
  const gain=(.09+.59*sstep(250,45000,work))*(spec.audio?.impact??1)/(1+distance*.16);
  const light=eventSample('impactLight')||hitLightBuf;
  const heavy=eventSample('impactHeavy')||(distance===0&&isCockpitView()?crashInteriorBuf||crashExteriorBuf:crashExteriorBuf||crashInteriorBuf);
  if(light&&(!heavy||severity<.999))auOneShot(light,gain*Math.sqrt(heavy?1-severity:1),1.07-.15*severity);
  if(heavy&&(!light||severity>.001))auOneShot(heavy,gain*Math.sqrt(light?severity:1),1.04-.12*severity);
  /* Capas del banco elegido por Guille (10-sfx): el choque se viste
     por severidad — golpe de carrocería en lo medio, clang fuerte en
     lo serio, choque en capas y vidrio en lo peor. El clang LIGERO
     (fs-842171) obedece la nota de Guille: solo golpes muy pero muy
     ligeros (severidad < 0,10) y con la ganancia capada a 0,14. */
  if(typeof sfxPlay==='function'){
    /* Con variantes cargadas (v125) cada capa rota entre todas las
       elecciones de Guille para ese comportamiento. */
    const P=(n,o)=>(typeof sfxPlayPool==='function')?sfxPlayPool(n,o):sfxPlay(n,o);
    if(severity>=0.88){ P('crashHeavy',{gain:gain*0.9,rate:1.02-0.1*severity}); sfxPlay('crashGlass',{gain:gain*0.8}); P('glassBreak',{gain:gain*0.55,rate:0.95+Math.random()*0.1}); }
    else if(severity>=0.72)P('crashHeavy',{gain:gain*0.9,rate:1.02-0.1*severity});
    else if(severity>=0.45)P('metalHeavy',{gain:gain*0.5});
    else if(severity>=0.16)P('bodyThud',{gain:gain*0.55});
    else if(severity<0.10)P('metalLight',{gain:Math.min(gain*0.5,0.14)});
  }
}
function playMetalCrash(g=.5){
  auOneShot(eventSample('chassisBreak')||crashMetalBuf,Math.min(g,.38),.96);
  /* Doblado de chapa del banco elegido: el doblez corto acompaña
     cada desprendimiento y el largo (recorte 7,05–8 s) solo cuando
     el golpe que suelta la pieza es serio. */
  if(typeof sfxPlay==='function'){
    sfxPlay('bendShort',{gain:Math.min(g,0.5)});
    if(g>=0.5)sfxPlay('bendLong',{gain:Math.min(g*0.8,0.45)});
  }
}
/* Golpe de ROCA (one-shot CC0): lo llaman 06-damage con la
   velocidad de acercamiento real del contacto, la masa real de la
   piedra y la distancia al coche (el oyente). Nivel por energía:
   la velocidad manda y la masa entra en logaritmo (una roca de
   50 t no suena 50 veces más que una de 1 t, pero sí más grave:
   el rate baja con la masa). Golpe fuerte o piedra enorme →
   muestra pesada; el resto, el «clac» liviano. */
function playRockImpact(speed,mass,dist){
  if(!audioCtx||speed<1.1)return;
  const att=clamp(1-dist/55,0,1); if(att<=0.02)return;
  const mF=clamp(Math.log10((mass||10)+10)/3.2,0.25,1.15);
  const heavy=speed>4.2||mass>2500;
  const buf=heavy?rockHitHeavyBuf:rockHitLightBuf; if(!buf)return;
  const g=clamp((0.10+speed*0.055)*mF,0.03,0.60)*att;
  const rate=clamp((heavy?0.85:1.06)+(1-mF)*0.30+(Math.random()-0.5)*0.09,0.6,1.3);
  auOneShot(buf,g,rate);
}
/* Loop de rodadura de piedras: la grabación CC0 cosida sin costura
   tras un lowpass grave; arranca muda y updateAudio le da la
   ganancia según las rocas que estén rodando en contacto. */
function startRockRoll(buf){
  if(rockRollSrc||!buf)return;
  const loopBuf=makeLoopSeamless(buf);
  rockRollFilter=audioCtx.createBiquadFilter(); rockRollFilter.type='lowpass'; rockRollFilter.frequency.value=520; rockRollFilter.Q.value=0.4;
  rockRollGain=audioCtx.createGain(); rockRollGain.gain.value=0;
  rockRollFilter.connect(rockRollGain); rockRollGain.connect(masterGain);
  /* Voz normal + voz INVERTIDA (rebobinado), como el churn. */
  rockFwdGain=audioCtx.createGain(); rockFwdGain.gain.value=1; rockFwdGain.connect(rockRollFilter);
  rockRevGain=audioCtx.createGain(); rockRevGain.gain.value=0; rockRevGain.connect(rockRollFilter);
  auDirVoices.push({f:rockFwdGain,r:rockRevGain}); // registro direccional general (pase DVR-3)
  rockRollSrc=audioCtx.createBufferSource();
  rockRollSrc.buffer=loopBuf; rockRollSrc.loop=true;
  rockRollSrc.connect(rockFwdGain); rockRollSrc.start();
  rockRevSrc=audioCtx.createBufferSource();
  rockRevSrc.buffer=reverseBuffer(loopBuf); rockRevSrc.loop=true;
  rockRevSrc.connect(rockRevGain); rockRevSrc.start();
}
/* El motor MUERE por daño (06-damage lo llama una sola vez, al
   cruzar el umbral): el propio buffer del ralentí en un one-shot
   que tose dos veces y se desploma — rate de 0,95 a 0,32 y
   lowpass cerrándose en ~1,4 s — mientras el loop principal se
   apaga por la rama engOff de updateAudio. Sin archivo nuevo:
   es la misma grabación CC0 del motor, muriendo. */
function playEngineDying(){
  if(!audioCtx||!masterGain)return;
  auDyingSound(1,audioRateScale,1); // en vivo: tasas por la escala vigente, duraciones reales — idéntico a como sonaba
  auLogEvent(null,0,0,0,true); // y el evento queda en la bitácora: al cruzarlo en el recorrido suena transformado, como todo disparo (pase DVR-3)
}
/* El sonido de morir, parametrizado por el mecanismo general
   (pase DVR-3): signo −1 usa el buffer del ralentí INVERTIDO;
   `mag` multiplica las tasas y `durK` escala las duraciones de
   las rampas (en el recorrido: mag = magnitud del viaje y
   durK = 1/mag, así acelerado dura menos y rebobinado se
   desploma hacia atrás en el mismo tiempo de cinta). */
function auDyingSound(sign,mag,durK){
  if(!audioCtx||!masterGain)return;
  const layer=engineAudio.closest(Math.max(1,car.rpm));
  if(!layer)return;
  const buf=layer.buffer;
  const from=clamp(car.rpm/layer.config.rpm,.18,8);
  const to=Math.max(.13,from*.28);
  const t=audioCtx.currentTime, dk=durK||1;
  const src=audioCtx.createBufferSource(); src.buffer=sign<0?auRevBuf(buf):buf; src.loop=true;
  const f=audioCtx.createBiquadFilter(); f.type='lowpass'; f.Q.value=0.5;
  f.frequency.setValueAtTime(spec.audio?.race?2900:1700,t); f.frequency.exponentialRampToValueAtTime(90,t+1.4*dk);
  const g=audioCtx.createGain();
  g.gain.setValueAtTime(0.20,t);
  g.gain.linearRampToValueAtTime(0.04,t+0.18*dk); g.gain.linearRampToValueAtTime(0.18,t+0.30*dk);
  g.gain.linearRampToValueAtTime(0.03,t+0.48*dk); g.gain.linearRampToValueAtTime(0.13,t+0.58*dk);
  g.gain.exponentialRampToValueAtTime(0.001,t+1.5*dk);
  src.playbackRate.setValueAtTime(from*mag,t); src.playbackRate.exponentialRampToValueAtTime(Math.max(0.05,to*mag),t+1.4*dk);
  src.connect(f); f.connect(g); g.connect(masterGain);
  src.start(t); src.stop(t+1.6*dk);
}
/* Churned-mud loop: a real mud-squelch recording (ahill86, CC0),
   a dense 5 s stretch looped seamlessly behind a lower lowpass
   than the water splash, so dug-up mud sounds thick and sucking
   instead of splashy. Its gain is driven in updateAudio by mud
   slip, sinkage and throttle. */
function startMudChurn(buf){
  if(mudChurnSrc||!buf)return;
  const loopBuf=makeLoopSeamless(buf);
  const f=audioCtx.createBiquadFilter(); f.type='lowpass'; f.frequency.value=800; f.Q.value=0.4;
  mudChurnGain=audioCtx.createGain(); mudChurnGain.gain.value=0;
  f.connect(mudChurnGain); mudChurnGain.connect(masterGain);
  /* Voz normal + voz INVERTIDA (rebobinado), como el churn. */
  mudFwdGain=audioCtx.createGain(); mudFwdGain.gain.value=1; mudFwdGain.connect(f);
  mudRevGain=audioCtx.createGain(); mudRevGain.gain.value=0; mudRevGain.connect(f);
  auDirVoices.push({f:mudFwdGain,r:mudRevGain}); // registro direccional general (pase DVR-3)
  mudChurnSrc=audioCtx.createBufferSource();
  mudChurnSrc.buffer=loopBuf; mudChurnSrc.loop=true;
  mudChurnSrc.connect(mudFwdGain); mudChurnSrc.start();
  mudRevSrc=audioCtx.createBufferSource();
  mudRevSrc.buffer=reverseBuffer(loopBuf); mudRevSrc.loop=true;
  mudRevSrc.connect(mudRevGain); mudRevSrc.start();
}
/* Seamless generated rolling-noise buffer: white noise through a
   one-pole lowpass cascade (pink-ish, most energy where tyre roar
   lives), with the tail crossfaded into the head exactly like
   makeLoopSeamless does for recordings, then peak-normalised.
   Generated once at init — no file, no fetch, nothing to embed. */
function makeRollNoiseBuffer(){
  const sr=audioCtx.sampleRate, len=Math.floor(sr*4), fade=Math.floor(sr*0.35);
  const buf=audioCtx.createBuffer(1,len,sr), o=buf.getChannelData(0);
  const raw=new Float32Array(len+fade);
  let b0=0,b1=0,b2=0;
  for(let i=0;i<raw.length;i++){
    const w=Math.random()*2-1;
    b0=0.997*b0+0.029*w; b1=0.985*b1+0.032*w; b2=0.95*b2+0.048*w; // pink-ish tilt
    raw[i]=(b0+b1+b2+w*0.05)*3.2;
  }
  let peak=0;
  for(let i=0;i<len;i++){ o[i]=raw[i]; if(Math.abs(o[i])>peak)peak=Math.abs(o[i]); }
  for(let i=0;i<fade;i++){ const t=i/fade; o[i]=raw[i]*t+raw[len+i]*(1-t); }
  const g=peak>0.01?0.85/peak:1;
  for(let i=0;i<len;i++)o[i]*=g;
  return buf;
}
/* Start the three tyre voices (silent) off the one noise buffer.
   The grit source runs detuned (1.37x) so its crackle does not
   correlate with the roll bed; the squeal source at 0.83x into a
   narrow bandpass. LFOs flutter the grit gain continuously —
   stones crunching is amplitude chaos, not a steady tone — with
   the flutter DEPTH itself driven per frame, so smooth surfaces
   get a steady bed and gravel gets the flutter. */
function startTyreLoops(){
  if(tyreRollGain||!audioCtx)return;
  const buf=makeRollNoiseBuffer();
  const mk=(rate)=>{ const s=audioCtx.createBufferSource(); s.buffer=buf; s.loop=true; s.playbackRate.value=rate; return s; };
  tyreRollFilter=audioCtx.createBiquadFilter(); tyreRollFilter.type='lowpass'; tyreRollFilter.frequency.value=600; tyreRollFilter.Q.value=0.3;
  tyreRollGain=audioCtx.createGain(); tyreRollGain.gain.value=0;
  const rs=mk(1.0); tyreSrcRoll=rs; rs.connect(tyreRollFilter); tyreRollFilter.connect(tyreRollGain); tyreRollGain.connect(masterGain); rs.start();
  tyreGritFilter=audioCtx.createBiquadFilter(); tyreGritFilter.type='bandpass'; tyreGritFilter.frequency.value=2400; tyreGritFilter.Q.value=0.6;
  tyreGritGain=audioCtx.createGain(); tyreGritGain.gain.value=0;
  tyreGritLfoDepth=audioCtx.createGain(); tyreGritLfoDepth.gain.value=0;
  for(const f of [13.7,29.3]){
    const lfo=audioCtx.createOscillator(); lfo.frequency.value=f;
    lfo.connect(tyreGritLfoDepth); lfo.start(); tyreLfos.push({osc:lfo,base:f});
  }
  tyreGritLfoDepth.connect(tyreGritGain.gain);
  const gs=mk(1.37); tyreSrcGrit=gs; gs.connect(tyreGritFilter); tyreGritFilter.connect(tyreGritGain); tyreGritGain.connect(masterGain); gs.start();
  tyreSquealFilter=audioCtx.createBiquadFilter(); tyreSquealFilter.type='bandpass'; tyreSquealFilter.frequency.value=1050; tyreSquealFilter.Q.value=9;
  tyreSquealGain=audioCtx.createGain(); tyreSquealGain.gain.value=0;
  const qs=mk(0.83); tyreSrcSqueal=qs; qs.connect(tyreSquealFilter); tyreSquealFilter.connect(tyreSquealGain); tyreSquealGain.connect(masterGain); qs.start();
}
function initAudio(){
  if(audioCtx)return;
  try{
    audioCtx=new (window.AudioContext||window.webkitAudioContext)();
    masterGain=audioCtx.createGain(); masterGain.gain.value=audioMuted?0:0.9;
    /* Compuerta de TIEMPO en serie tras el master: la maneja
       updateAudio según la grabadora — 1 en vivo y durante el
       recorrido, 0 en PAUSA (silencio total: ni loops, ni
       disparos, ni ambiente). Es independiente del mute (que
       vive en masterGain): ambos se multiplican. */
    timeGate=audioCtx.createGain(); timeGate.gain.value=1;
    masterGain.connect(timeGate); timeGate.connect(audioCtx.destination);
    auDecode('assets/audio/mud-splash-hq.mp3').then(b=>{ splashBuf=b; startChurn(b); })
      .catch(()=>auDecode('assets/audio/mud-splash-lq.mp3').then(b=>{ splashBuf=b; startChurn(b); }).catch(()=>{}));
    auDecode('assets/audio/ambient-forest.ogg').then(b=>{ ambForestGain=auLoop(b,0); }).catch(()=>{}); // arranca mudo: la ley de updateAudio lo sube solo si es de día (si no, al cargar de noche se oía un soplo de pájaros antes del primer cuadro)
    auDecode('assets/audio/ambient-wind.ogg').then(b=>{ ambWindGain=auLoop(b,0.03); }).catch(()=>{});
    auDecode('assets/audio/ambient-river.ogg').then(b=>{ ambRiverGain=auLoop(b,0.0); }).catch(()=>{});
    auDecode('assets/audio/recorded-car-tap.wav').then(b=>{ hitLightBuf=b; }).catch(()=>{});
    auDecode('assets/audio/recorded-crash-exterior.wav').then(b=>{ crashExteriorBuf=b; }).catch(()=>{});
    auDecode('assets/audio/recorded-crash-interior.wav').then(b=>{ crashInteriorBuf=b; }).catch(()=>{});
    auDecode('assets/audio/recorded-metal-detach.wav').then(b=>{ crashMetalBuf=b; }).catch(()=>{});
    auDecode('assets/audio/recorded-wood-tap.wav').then(b=>{ woodTap=b; }).catch(()=>{});
    auDecode('assets/audio/mud-churn-squelch.mp3').then(b=>{ mudBuf=b; startMudChurn(b); }).catch(()=>{});
    auDecode('assets/audio/rock-hit-light.mp3').then(b=>{ rockHitLightBuf=b; }).catch(()=>{});
    auDecode('assets/audio/rock-hit-heavy.mp3').then(b=>{ rockHitHeavyBuf=b; }).catch(()=>{});
    auDecode('assets/audio/rock-roll-loop.mp3').then(b=>{ startRockRoll(b); }).catch(()=>{});
    startTyreLoops(); // generated in code (see makeRollNoiseBuffer): no decode, no file
    engineAudio.select(spec.audio);
    if(typeof sfxInit==='function')sfxInit(); // banco de efectos elegidos (10-sfx): carga sus disparos y loops
  }catch(e){}
}
/* Arranque del audio con el primer gesto — EN FASE DE CAPTURA
   y sobre TODOS los eventos de activación (pase DVR-2, ver la
   nota de cabecera): la versión anterior solo escuchaba
   pointerdown/touchstart/keydown, pero los pedales hacen
   preventDefault() sobre su pointerdown y nunca generan click
   ni touchend, mientras el Menú y el botón de pausa sí — y en
   el WebView del teléfono el desbloqueo efectivo llega con
   click/touchend. Resultado: el sonido «recién se escuchaba al
   abrir el menú». Ahora cualquier evento de activación, en
   captura (antes de bajar al objetivo, inmune a todo
   stopPropagation), crea y reanuda el contexto; y si aun así el
   contexto quedara suspendido, updateAudio reintenta el
   resume() amparado en la activación persistente del documento
   (auUserGestured): tras la primera interacción real el sonido
   arranca a más tardar en el cuadro siguiente. La ÚNICA
   excepción: un contexto suspendido POR LA PAUSA de la
   grabadora no lo reanuda ningún gesto — tocar play/pedales
   cambia el MODO, y es el enforcement de updateAudio el que
   reanuda al ver el modo fuera de pausa. */
function auGesture(){
  auUserGestured=true;
  initAudio();
  if(audioCtx&&audioCtx.state!=='running'&&!auSuspendedByPause)audioCtx.resume();
}
addEventListener('pointerdown',auGesture,{capture:true,passive:true});
addEventListener('pointerup',auGesture,{capture:true,passive:true});
addEventListener('touchstart',auGesture,{capture:true,passive:true});
addEventListener('touchend',auGesture,{capture:true,passive:true});
addEventListener('click',auGesture,{capture:true,passive:true});
addEventListener('keydown',auGesture,{capture:true});
/* Master mute (panel button AND the ☰ menu's Sonido switch).
   EVERY source — engine loop, impacts, splash, churned mud, rev,
   ambience — routes through masterGain, so zeroing it silences the
   whole game while all loops keep running underneath; unmuting
   ramps the gain back and the sound resumes exactly where it
   should be. The state lives in `audioMuted` for the whole session
   (and initAudio honours it if audio starts after muting). */
const btnMuteEl=document.getElementById('btnMute');
function syncMuteBtn(){
  if(btnMuteEl){ btnMuteEl.classList.toggle('muted',!!audioMuted); const lb=btnMuteEl.querySelector('.lbl'); if(lb)lb.textContent=audioMuted?'Sonido: silenciado':'Sonido: activado'; }
  const mm=document.getElementById('menuMuteSt');
  if(mm)mm.textContent=audioMuted?'○ silenciado':'● activado';
}
function setAudioMuted(m){
  audioMuted=!!m;
  if(masterGain&&audioCtx)masterGain.gain.setTargetAtTime(audioMuted?0:0.9,audioCtx.currentTime,0.03);
  syncMuteBtn();
}
function toggleAudioMute(){ setAudioMuted(!audioMuted);storePreference('muted',audioMuted); }
if(btnMuteEl)btnMuteEl.onclick=()=>toggleAudioMute();
syncMuteBtn();
/* Fundido direccional GENERAL (pase DVR-3): reparte revMix
   entre la voz normal y la INVERTIDA de TODO loop continuo
   registrado en auDirVoices — motor, churn, squelch, rodadura
   de rocas y el ambiente entero (bosque, viento, río). revMix
   0 = todo normal; 1 = todo al revés (rebobinado). Ningún loop
   se nombra acá: el que se registra al nacer queda cubierto,
   hoy y en el futuro. Las voces de neumático son ruido
   generado — estadísticamente idéntico al revés, sin dirección
   que invertir — y siguen la ley de tasa como todo lo demás. */
function auApplyDirMix(t){
  const f=1-revMix, r=revMix;
  for(const v of auDirVoices){
    v.f.gain.setTargetAtTime(f,t,0.05);
    v.r.gain.setTargetAtTime(r,t,0.05);
  }
}
/* COHERENCIA TEMPORAL DE LOS ENFRIAMIENTOS (ver la nota de
   cabecera): las compuertas que espacian los disparos viven en
   los módulos de física y daño y se miden en simTime — lastHit
   (06-damage; también compuerta del raspado de pared en
   03-terrain), car._lastSlam / car._lastLandSnd (11-physics) y,
   por cuerpo, o.lastThud / o.lastCar / o._sndT (06-damage). La
   grabadora NO las captura en sus fotos ni las reinicia al
   bifurcar, así que tras rebobinar y reanudar en vivo desde el
   pasado quedaban en el FUTURO de la línea vigente y cada
   compuerta leía un transcurrido negativo: choques, rocas y
   aterrizajes mudos hasta que simTime volvía a alcanzar la
   marca vieja (hasta ~30 s). Enforcement único, acá: si simTime
   retrocedió desde el cuadro anterior — cada cuadro del
   rebobinado y el primer cuadro tras una bifurcación — toda
   marca por delante de simTime vuelve a −9 («nunca», el
   centinela que ya usan las compuertas). En vivo continuo
   simTime nunca retrocede y esta función no toca nada. */
function auFixTimelineStamps(){
  if(typeof simTime!=='number')return;
  const jumped=auPrevSimTime<0||simTime<auPrevSimTime-1e-6;
  auPrevSimTime=simTime;
  if(!jumped)return;
  if(typeof lastHit!=='undefined'&&lastHit>simTime)lastHit=-9;
  if(typeof car!=='undefined'&&car){
    if(car._lastSlam!==undefined&&car._lastSlam>simTime)car._lastSlam=-9;
    if(car._lastLandSnd!==undefined&&car._lastLandSnd>simTime)car._lastLandSnd=-9;
  }
  if(typeof BODIES!=='undefined'){
    for(const o of BODIES){
      if(o.lastThud!==undefined&&o.lastThud>simTime)o.lastThud=-9;
      if(o.lastCar!==undefined&&o.lastCar>simTime)o.lastCar=-9;
      if(o._sndT!==undefined&&o._sndT>simTime)o._sndT=-9;
    }
  }
}
/* Per-frame audio update, called from the main loop (09-main). */
function updateAudio(dt){
  if(!audioCtx)return;
  engineAudio.select(spec.audio);
  const t=audioCtx.currentTime;
  /* MODO DE TIEMPO (grabadora, 15-time): la tasa firmada manda
     sobre todo lo demás —
       live    → camino de siempre (timeScale, cámara lenta);
       paused  → SILENCIO TOTAL: la compuerta timeGate va a 0 y
                 se vuelve enseguida; los loops quedan corriendo
                 mudos debajo y al despausar el sonido regresa al
                 instante, sin rearme;
       rewind  → las voces suenan A LA INVERSA (fundido a las
                 fuentes de buffer invertido) a la velocidad del
                 recorrido;
       forward → las voces suenan MÁS VELOCES, a la velocidad
                 del avance mantenido.
     Este enforcement va ANTES del corte por audioReady (pase
     DVR-2): antes vivía después y, con el motor aún sin
     decodificar, la pausa no cerraba ni la compuerta — el
     ambiente, que arranca por su cuenta, seguía sonando. Y en
     pausa ya no basta la compuerta: se SUSPENDE el contexto
     entero, que deja de renderizar — ningún loop (motor, agua,
     barro, rocas, neumáticos, ambiente) puede sonar, esté
     cableado como esté. Al salir de la pausa, el mismo
     enforcement reanuda el contexto; y en vivo reintenta el
     resume() si el gesto de arranque no lo desbloqueó (con la
     activación persistente basta un intento por cuadro). */
  const tRate=(typeof timeAudioRate==='function')?timeAudioRate():null;
  auTimeMode=tRate===null?'live':tRate===0?'paused':tRate<0?'rewind':'forward';
  auFixTimelineStamps(); // coherencia temporal: ninguna marca de enfriamiento de disparo puede quedar en el futuro de la línea vigente (ver auFixTimelineStamps)
  if(timeGate)timeGate.gain.setTargetAtTime(auTimeMode==='paused'?0:1,t,0.03);
  if(auTimeMode==='paused'){
    if(audioCtx.state==='running'){ audioCtx.suspend(); auSuspendedByPause=true; } // silencio estructural: el contexto no renderiza, nada suena
    revMix+=(0-revMix)*(1-Math.exp(-Math.max(dt,0.001)/0.08)); // al reanudar, nada de parpadeo de la voz invertida
    auApplyDirMix(t);
    prevAnyWater=!!car._anyWater; // evita un chapoteo fantasma al despausar
    return;
  }
  if(audioCtx.state!=='running'&&(auSuspendedByPause||auUserGestured)){ audioCtx.resume(); auSuspendedByPause=false; }
  const scrubbing=auTimeMode==='rewind'||auTimeMode==='forward';
  audioT+=dt;
  /* El SONIDO sigue la escala de tiempo: en vivo el factor
     objetivo es timeScale() (0,50× / 0,25× de cámara lenta) y
     audioRateScale lo persigue con un paso bajo de ~0,16 s, asi
     motor y efectos se ralentizan - velocidad de reproduccion y
     tono - sin cortes ni saltos, y al volver a 1x todo regresa
     suave a lo normal. En recorrido manda la MAGNITUD de la
     tasa firmada con el piso y el cap del bloque siguiente.
     Cada loop de abajo multiplica su playbackRate por ts. */
  /* En RECORRIDO la magnitud NO hereda la rampa visual desde
     0,30× ni el paso bajo de 0,16 s (pase DVR-2): con ambos, un
     mantenimiento corto sonaba MÁS LENTO en las dos direcciones
     y la dirección era inaudible. La magnitud de audio es
     max(1,|tasa|) aplicada al instante — la rampa de scrubRate
     ya es continua — y capada a 3×: avanzar se oye más veloz
     desde el primer cuadro y rebobinar suena al revés a ≥1×,
     acelerando con el mantenimiento. En vivo manda la cámara
     lenta, con su persecución suave de siempre. */
  let ts;
  if(scrubbing){ audioRateScale=clamp(Math.max(1,Math.abs(tRate)),1,3); ts=audioRateScale; }
  else{
    const tsTarget=(typeof timeScale==='function')?clamp(timeScale(),0.1,1):1;
    audioRateScale+=(tsTarget-audioRateScale)*(1-Math.exp(-Math.max(dt,0.001)/0.16));
    if(Math.abs(tsTarget-audioRateScale)<0.002)audioRateScale=tsTarget;
    ts=audioRateScale;
  }
  /* Fundido direccional: rebobinar lleva revMix a 1 (voces
     invertidas); vivo y avanzar lo devuelven a 0. */
  revMix+=((auTimeMode==='rewind'?1:0)-revMix)*(1-Math.exp(-Math.max(dt,0.001)/0.05)); // fundido rápido (0,05 s): la dirección se oye desde el primer cuadro del recorrido, no medio segundo después
  auApplyDirMix(t);
  splashCooldown=Math.max(0,splashCooldown-dt);
  let slipMax=0, mudWheels=0;
  /* Per-wheel mud aggregates for the squelch law (deformation pass):
     each mud wheel contributes its own rolling displacement, its
     own REAL deformation (sink rate + fresh press + dig) and its
     own slip churn; the sums are normalised by 4 wheels, so the
     loudness follows the total mud being worked, not the single
     worst wheel. */
  let mudRollS=0, mudDefS=0, mudChurnS=0;
  const hv=Math.hypot(car.vel.x,car.vel.z); // ground speed over the soil (rolling or sliding, any direction)
  for(let i=0;i<4;i++){
    const w=car.wheels[i], s=Math.abs(w.slip||0);
    if(s>slipMax)slipMax=s;
    if(!(w.contact&&w.terrain&&isMudZone(w.terrain.zone))){ mudPrevD[i]=-1; mudDefSm[i]*=0.8; continue; }
    mudWheels++;
    const sinkN=clamp((w.sink||0)/0.30,0,1); // 0 on the crust, 1 hub-deep
    /* Deformation rate: w.sink is the max of the Bekker sinkage and
       the carved rut depth, so its positive derivative is exactly
       "the ground under this tyre is giving way right now" — it
       fires when the vehicle sinks in on entry, ploughs deeper
       under load transfer, or digs with wheelspin, and it is zero
       for a wheel settled in its own rut, however deep. */
    const D=w.sink||0;
    let rate=0;
    if(mudPrevD[i]>=0&&dt>0.001&&dt<0.1)rate=clamp(Math.max(0,(D-mudPrevD[i])/dt)/0.30,0,1);
    mudPrevD[i]=D;
    mudDefSm[i]+=(rate-mudDefSm[i])*(1-Math.exp(-dt/0.15));
    /* Fresh press: sinkage ahead of the rut already carved here =
       virgin soil being deformed; only while actually moving over
       it (parked, the un-stamped gap under the tyre is not work). */
    const fresh=clamp(Math.max(0,(w.sinkS||0)-(w.rut||0))/0.18,0,1);
    const digN=clamp((w.dig||0)/0.15,0,1); // extra depth wheelspin is excavating
    const defI=clamp(Math.max(mudDefSm[i],fresh*clamp(hv/2.5,0,1),digN*clamp(s,0,1)),0,1);
    const rollI=clamp(hv/5,0,1)*(0.20+0.80*sinkN);
    const churnI=clamp((s-0.06)/0.90,0,1); // linear in slip (was squared: mid-slip was inaudible, see slip-audibility note)
    mudRollS+=rollI; mudDefS+=defI;
    mudChurnS+=churnI*(0.35+0.65*input.throttle)*(0.50+0.50*sinkN);
  }
  const engOff=!enginePowered();
  const race=!!spec.audio?.race;
  const cockpit=isCockpitView();
  if(loadedAudioProfile!==spec){
    loadedAudioProfile=spec;smGear=car.gear;
    for(const key of Object.keys(spec.audio?.assets||{}))eventSample(key);
  }
  if(car.gear!==smGear&&car.gear>0&&smGear>0&&auTimeMode==='live'){
    const sound=eventSample(car.gear>smGear?'gearUp':'gearDown');
    if(sound)auOneShot(sound,.32,1);
  }
  smGear=car.gear;
  engineAudio.update(t,ts,engOff,cockpit);
  /* Wind breathes slowly; river swells as the vehicle nears the band.
     Durante el RECORRIDO el ambiente sigue esta MISMA ley (pase
     DVR-3: ya no se funde a 0 — es audio de la simulación, con
     voz invertida registrada, y su dirección la funde revMix
     como la de todo loop; el río sigue la posición restaurada
     del coche, así que en la grabación suena donde sonaba). */
  /* Pájaros del bosque: SOLO con luz (ver ambDayFactor en la
     cabecera), atenuados cuando la lluvia los refugia y cuando
     el viento fuerte los tapa. Fundido lento (0,8 s): el canto
     amanece y anochece de forma gradual, sin escalón. */
  if(ambForestGain){
    const birds=0.05*ambDayFactor()
      *(1-0.85*sstep(0.25,1.2,weather.rain||0))
      *(1-0.70*sstep(9,22,weather.effectiveWind||0));
    ambForestGain.gain.setTargetAtTime(birds,t,0.8);
  }
  if(ambWindGain){
    const relWind=Math.hypot(car.vel.x-weather.wind.x,car.vel.z-weather.wind.z);
    const airflow=sstep(8,72,relWind)*(race&&cockpit?.13:.072);
    /* La «respiración» del viento ya no es un piso: se multiplica
       por la brisa real (viento del clima o aire del avance), así
       en calma absoluta — coche quieto, viento en cero — el
       ambiente queda en silencio en vez de soplar de la nada. */
    const breeze=sstep(0.2,2.5,Math.max(weather.effectiveWind||0,relWind*0.6));
    ambWindGain.gain.setTargetAtTime((0.027+0.011*Math.sin(audioT*.23)+0.007*Math.sin(audioT*.071+1.7))*breeze+airflow+.065*sstep(1,20,weather.wind.length()),t,.22);
  }
  if(ambRiverGain){
    const z=car.pos.z, dz=z<RIVER.z0?RIVER.z0-z:z>RIVER.z1?z-RIVER.z1:0;
    ambRiverGain.gain.setTargetAtTime(0.24*Math.pow(clamp(1-Math.hypot(Math.max(0,Math.abs(car.pos.x)-WORLD/2),dz)/42,0,1),1.6),t,0.25);
  }
  /* Churn (continuous, no retriggered transient = no knocking):
     gain follows mud slip under throttle, or water displacement at
     speed; smoothed both ways so it swells and fades like sloshing. */
  const inWater=!!car._anyWater, spd=Math.abs(car._speedFwd||0);
  if(churnGain){
    // water splash loop: water displacement only (mud has its own loop below)
    let churn=0;
    if(inWater)churn=clamp((spd-1.2)*0.10+(slipMax>0.3?0.10:0),0,0.30);
    churnGain.gain.setTargetAtTime(churn,t,0.10);
    const churnRate=(0.92+clamp(spd/30,0,0.16))*ts;
    if(churnSrc)churnSrc.playbackRate.setTargetAtTime(churnRate,t,0.2);
    if(churnRevSrc)churnRevSrc.playbackRate.setTargetAtTime(churnRate,t,0.2);
  }
  /* Churned mud (its own squelch loop, distinct from the water
     splash). Continuous law, no on/off gates, built from the
     per-wheel aggregates above (deformation pass): rolling
     displacement + REAL deformation (sink rate / fresh press /
     dig) + slip churn, the churn swelling a little more when the
     vehicle is barely moving (stuck and digging). Because the
     deformation term is the biggest of the three, the sound now
     answers to the mud actually being worked: loudest on a first
     pass through virgin soil and while sinking or digging in,
     quieter rolling in a rut already carved, silent parked.
     Smoothed at 0.16 s so it tracks the deformation without
     switching (the sink-rate term is already smoothed at 0.15 s
     per wheel, so the two together don't lag audibly). */
  if(mudChurnGain){
    let mg=0, mudRate=0.85;
    if(mudWheels>0){
      const rollA=mudRollS/4, defA=mudDefS/4, churnA=mudChurnS/4;
      const stuck=clamp(1-hv/6,0,1);                 // 1 when barely moving
      mg=clamp(0.16*rollA+0.20*defA+0.52*churnA*(0.65+0.35*stuck),0,0.60);
      mudRate=0.85+0.25*defA+0.20*churnA+clamp(hv/40,0,0.08);
    }
    mudChurnGain.gain.setTargetAtTime(mg,t,0.16);
    if(mudChurnSrc)mudChurnSrc.playbackRate.setTargetAtTime(mudRate*ts,t,0.25);
    if(mudRevSrc)mudRevSrc.playbackRate.setTargetAtTime(mudRate*ts,t,0.25);
  }
  /* One-shot only for the plunge into water, softened: starts past
     the sample's onset transient and the gain is capped. */
  if(splashCooldown<=0&&inWater&&!prevAnyWater){
    /* Salpicaduras elegidas por Guille (fs-563021 y sus dos
       variantes de la v125, rotando); si ninguna cargó, suena la
       de siempre. */
    if(!(typeof sfxPlay==='function'&&((typeof sfxPlayPool==='function')?sfxPlayPool('waterSplash',{gain:clamp(0.22+spd*0.05,0.22,0.55),rate:0.95+Math.random()*0.1}):sfxPlay('waterSplash',{gain:clamp(0.22+spd*0.05,0.22,0.55),rate:0.95+Math.random()*0.1}))))
      auOneShot(splashBuf,clamp(0.18+spd*0.06,0.18,0.45),0.95+Math.random()*0.1,0.07);
    splashCooldown=0.5;
  }
  prevAnyWater=inWater;
  /* Tyre rolling per surface (tyre pass, see header). Per wheel:
     vote for its zone weighted by real load and reduced when
     submerged; zone weights low-passed in JS (tau 0.15 s) and all
     params via setTargetAtTime (0.12 s), so surface changes
     crossfade instead of cutting. Speed law measured in header. */
  if(tyreRollGain){
    /* RECORRIDO (pase DVR-3): las voces de neumático YA NO se
       callan — el viaje en el tiempo aplica a toda la
       simulación. Son ruido generado: estadísticamente idéntico
       al revés (no hay dirección que invertir en ruido), así que
       siguen esta misma mezcla — calculada sobre el estado
       RESTAURADO de la grabación — con la tasa general `ts`
       (magnitud del recorrido): avanzando suenan más veloces y
       rebobinando corren a la velocidad del viaje, como todo. */
    const staticLoad=Math.max(1,spec.mass*9.81/4);
    const raw={}; for(const k in TYRE_PROFILES)raw[k]=0;
    let wSum=0, sinkW=0, slideHard=0;
    for(let i=0;i<4;i++){
      const w=car.wheels[i];
      if(!w.contact||w.lost||!w.terrain)continue;
      const z=TYRE_PROFILES[w.terrain.zone]?w.terrain.zone:'dirt';
      const wet=clamp((w.waterDepth||0)/0.22,0,1);
      const wgt=clamp((w.load||0)/staticLoad,0,1.5)*(1-0.75*wet);
      if(wgt<=0.001)continue;
      raw[z]+=wgt; wSum+=wgt; sinkW+=wgt*clamp((w.sink||0)/0.30,0,1);
      if(isPavement(z)){
        const sl=(w.tyreSlide||0)*(1-wet);
        if(sl>slideHard)slideHard=sl;
      }
    }
    const kSm=1-Math.exp(-dt/0.15);
    let smSum=0;
    for(const k in TYRE_PROFILES){ tyreZoneSm[k]+=(raw[k]-tyreZoneSm[k])*kSm; smSum+=tyreZoneSm[k]; }
    tyreSinkSm+=(((wSum>0.01?sinkW/wSum:0))-tyreSinkSm)*kSm;
    const avgW=clamp(smSum/4,0,1.25);
    let rollT=0, gritT=0;
    if(smSum>0.01){
      let mRoll=0,mFreq=0,mGrit=0,mGfreq=0;
      for(const k in TYRE_PROFILES){
        const p=TYRE_PROFILES[k], f=tyreZoneSm[k]/smSum;
        mRoll+=p.roll*f; mFreq+=p.freq*f; mGrit+=p.grit*f; mGfreq+=p.gfreq*f;
      }
      const sg=sstep(0.35,1.6,hv)*Math.pow(clamp(hv/13,0,1),0.75);
      rollT=0.9*mRoll*sg*avgW;
      gritT=mGrit*sg*avgW;
      const fSpd=0.82+0.45*clamp(hv/16,0,1);
      tyreRollFilter.frequency.setTargetAtTime(Math.max(120,mFreq*fSpd*(1-0.22*tyreSinkSm)),t,0.12);
      tyreGritFilter.frequency.setTargetAtTime(mGfreq*(0.9+0.3*clamp(hv/16,0,1)),t,0.12);
      // Misma abrasión que deja marcas: bloqueo, tracción y deriva.
      const hardShare=(tyreZoneSm.asphalt+tyreZoneSm.cement)/smSum;
      const sqT=.085*slideHard*hardShare*clamp(avgW,0,1);
      tyreSquealGain.gain.setTargetAtTime(sqT*(spec.audio?.squeal??1),t,0.08);
      tyreSquealFilter.frequency.setTargetAtTime(clamp(950+38*hv,950,1650),t,0.1);
    } else {
      tyreSquealGain.gain.setTargetAtTime(0,t,0.08);
    }
    tyreRollGain.gain.setTargetAtTime(rollT*(spec.audio?.roll??1),t,0.12);
    tyreGritGain.gain.setTargetAtTime(gritT*0.8,t,0.12);
    if(tyreGritLfoDepth)tyreGritLfoDepth.gain.setTargetAtTime(gritT*0.45,t,0.12);
    /* Las voces de neumatico tambien siguen la escala: fuentes y
       LFO de crujido multiplican su velocidad por ts. */
    if(tyreSrcRoll)tyreSrcRoll.playbackRate.setTargetAtTime(ts,t,0.12);
    if(tyreSrcGrit)tyreSrcGrit.playbackRate.setTargetAtTime(1.37*ts,t,0.12);
    if(tyreSrcSqueal)tyreSrcSqueal.playbackRate.setTargetAtTime(0.83*ts,t,0.12);
    for(const lf of tyreLfos)lf.osc.frequency.setTargetAtTime(lf.base*ts,t,0.12);
  }
  /* Rodadura de ROCAS (loop CC0, ver startRockRoll): una sola voz
     agregada, como las de neumático. Cada roca despierta y en
     contacto (suelo o sobre el coche) vota con su velocidad de
     superficie — traslación horizontal o giro × radio, lo que
     ruede más — pesada por su masa en logaritmo y atenuada por la
     distancia al coche; la suma se capa y se suaviza a 0,14 s, así
     una piedra que rueda suena continuo, crece al acercarse o al
     rodar más rápido, y calla al detenerse o al quedarse dormida.
     Una roca apoyada quieta sobre el techo no aporta: sin
     velocidad de superficie no hay rodadura. */
  if(rockRollGain){
    let roll=0, wSurf=0;
    if(typeof BODIES!=='undefined'){
      for(const o of BODIES){
        if(o.kind!=='rock'||o.dead||o.rest||!(o.ground||o.onCar)||!o.vel)continue;
        const surf=Math.max(Math.hypot(o.vel.x,o.vel.z),(o.ang?o.ang.length():0)*(o.R||0.5)*0.8);
        if(surf<0.35)continue;
        const d=car.pos.distanceTo(o.mesh.position); if(d>48)continue;
        const mF=clamp(Math.log10(o.mass+10)/3.2,0.25,1.15);
        const w=clamp((surf-0.3)/3.2,0,1)*mF*(1-d/48);
        roll+=w; wSurf+=w*surf;
      }
    }
    roll=clamp(roll*0.55,0,0.5);
    rockRollGain.gain.setTargetAtTime(roll,t,0.14);
    const rockRate=(roll>0.004?clamp(0.8+(wSurf/Math.max(roll,1e-4))*0.05,0.8,1.3):0.9)*ts;
    if(rockRollSrc)rockRollSrc.playbackRate.setTargetAtTime(rockRate,t,0.25);
    if(rockRevSrc)rockRevSrc.playbackRate.setTargetAtTime(rockRate,t,0.25);
    if(rockRollFilter)rockRollFilter.frequency.setTargetAtTime(430+roll*620,t,0.2);
  }
  /* Banco elegido (10-sfx): la ley por cuadro de sus loops —
     lluvia, viento, trueno, rodadura en grava y en barro. */
  if(typeof sfxUpdate==='function')sfxUpdate(dt,t);
}

