'use strict';
/* ======== 10-SOUND-NOW · MINI LABEL DE EVENTO DE SONIDO EN VIVO ========
   Pedido de Guille (2026-11-30): «un mini label en la UI que
   muestre en tiempo real qué evento de sonido está ocurriendo
   en ese instante. O cuál mezcla se está ejecutando. Un label
   activable/desactivable, bien sencillo».

   Qué muestra (#soundNow, arriba al centro):
   - Los DISPAROS, APILADOS como una lista que se va refrescando
     (#soundNowFeed, pedido de Guille 2026-11-30): cada disparo
     nuevo entra ARRIBA con su nombre del banco — «Choque fuerte
     · fs-237375», «Bocina · fs-349922» — y empuja a los
     anteriores hacia abajo, cada vez más atenuados; la lista
     guarda como máximo 5 y cada evento vive ~6 s: al vencer (o
     al quedar fuera por la llegada de otros) el más viejo se
     DESVANECE y desaparece. Un mismo disparo repetido en menos
     de 1,2 s no se apila dos veces: renueva el tiempo del que
     ya está arriba. Los impactos se resumen como UN evento con
     su tipo, material, severidad y capas («Impacto: Choque ·
     roca · 72% · choque+vidrio+metal»), no como la lluvia de
     capas sueltas.
   - La CABECERA (#soundNowText) muestra las VOCES CONTINUAS
     audibles en este instante: derrape (y si es el fuerte),
     rodadura en grava / barro / asfalto / arena, lluvia, viento,
     chillido de neumático, barro, agua, rodadura de rocas.
   - Sin nada de eso, el motor en marcha con sus rpm; si no,
     «Sonido: —». El punto ámbar queda encendido mientras haya
     algo sonando o algún evento vivo en la pila.
   - Y, cuando el mixer en vivo (10-mixer-live) tiene mezcla
     primaria, su nombre va al final: «… · Mezcla: <nombre>»;
     sin primaria pero con base aplicada, «Mixer en vivo».

   Cómo lo sabe, sin tocar ninguna ley de sonido:
   - auOneShot (10-audio) es el ÚNICO emisor de disparos del
     juego: se envuelve UNA vez y cada buffer que sale se
     traduce a su nombre (banco elegido vía sfxBufs, muestras
     directas conocidas — roca, salpicadura, golpe leve… — o
     muestras por vehículo vía eventBuffers).
   - impactMix (10-impact) se envuelve para resumir el impacto
     entero y silenciar por 350 ms las notificaciones de sus
     capas sueltas.
   - Las voces continuas se LEEN cada 250 ms de las ganancias
     que ya existen (sfxLoopGains, sfxSkid, voces de neumático,
     churn de agua/barro, rodadura de rocas): el label no
     interviene en el audio, solo lo observa. Los disparos del
     recorrido del DVR salen por auEmit, no por auOneShot, así
     que rebobinar no inunda el label.

   Activar / desactivar: la × del propio label lo oculta y el
   menú ☰ lo vuelve a mostrar («Evento de sonido», interruptor
   como el de Sonido). La elección se guarda con las demás
   preferencias del juego (13-preferences la restaura). */
let soundNowEnabled=true;
let soundNowLast={text:'',at:-1e9};
let soundNowGuardUntil=-1e9; // tras un impacto, sus capas sueltas no pisan el resumen
const soundNowEl=document.getElementById('soundNow');
/* Pila de eventos: la lista que se refresca desplazando al más
   viejo. Máximo 5 visibles; cada uno vive 6 s y sale con un
   desvanecido de 450 ms (la clase .leaving del CSS). */
const SOUND_NOW_FEED_MAX=5, SOUND_NOW_FEED_LIFE=6000, SOUND_NOW_FEED_FADE=450;
const soundNowFeed=[]; // {text, at, el} — el índice 0 es el más nuevo (arriba)

/* Nombre legible de un buffer que está por sonar. */
function soundNowBufferLabel(buf){
  if(!buf)return null;
  if(typeof sfxBufs!=='undefined'&&typeof SFX_BY_ID!=='undefined'){
    for(const id in sfxBufs){
      if(sfxBufs[id]===buf){ const e=SFX_BY_ID[id]; if(e)return e.behavior+' · fs-'+e.fs; }
    }
  }
  if(typeof eventBuffers!=='undefined'&&typeof spec!=='undefined'&&spec&&spec.audio&&spec.audio.assets){
    for(const entry of eventBuffers){
      if(entry[1]===buf){
        for(const key in spec.audio.assets)if(spec.audio.assets[key]===entry[0])return 'Vehículo · '+key;
      }
    }
  }
  if(typeof rockHitHeavyBuf!=='undefined'&&buf===rockHitHeavyBuf)return 'Golpe de roca · pesado';
  if(typeof rockHitLightBuf!=='undefined'&&buf===rockHitLightBuf)return 'Golpe de roca';
  if(typeof splashBuf!=='undefined'&&buf===splashBuf)return 'Salpicadura de agua';
  if(typeof hitLightBuf!=='undefined'&&buf===hitLightBuf)return 'Golpe leve';
  if(typeof crashMetalBuf!=='undefined'&&buf===crashMetalBuf)return 'Metal desprendido';
  if(typeof woodTap!=='undefined'&&buf===woodTap)return 'Golpe de madera';
  if(typeof crashInteriorBuf!=='undefined'&&buf===crashInteriorBuf)return 'Choque · interior';
  if(typeof crashExteriorBuf!=='undefined'&&buf===crashExteriorBuf)return 'Choque · exterior';
  return 'Efecto de sonido';
}
function soundNowNotify(text){
  if(!text)return;
  const now=performance.now();
  soundNowLast={text:text,at:now};
  const feed=document.getElementById('soundNowFeed');
  if(feed){
    const top=soundNowFeed[0];
    if(top&&top.text===text&&now-top.at<1200){
      /* El mismo disparo otra vez, enseguida: no se apila un
         duplicado; se renueva la vida del que ya está arriba. */
      top.at=now;
    }else{
      const el=document.createElement('div');
      el.className='soundNowItem';
      el.textContent=text;
      feed.insertBefore(el,feed.firstChild);
      soundNowFeed.unshift({text:text,at:now,el:el});
      /* Lo que sobra por abajo sale ya: el más viejo se
         desvanece y desaparece, desplazado por los nuevos. */
      while(soundNowFeed.length>SOUND_NOW_FEED_MAX)soundNowFeedDrop(soundNowFeed[soundNowFeed.length-1]);
      soundNowFeedPaint();
    }
  }
  soundNowRender();
}
/* Saca un evento de la pila: se desvanece y su nodo se retira. */
function soundNowFeedDrop(entry){
  const i=soundNowFeed.indexOf(entry);
  if(i>=0)soundNowFeed.splice(i,1);
  if(entry.el){
    entry.el.classList.add('leaving');
    const el=entry.el;
    setTimeout(()=>{ if(el.parentNode)el.parentNode.removeChild(el); },SOUND_NOW_FEED_FADE);
  }
  soundNowFeedPaint();
}
/* Atenuación por posición: el de arriba, entero; cada escalón
   hacia abajo, más tenue — el desplazamiento se lee de un
   vistazo y el más viejo ya casi no se ve cuando le toca salir. */
function soundNowFeedPaint(){
  for(let i=0;i<soundNowFeed.length;i++){
    if(soundNowFeed[i].el)soundNowFeed[i].el.style.opacity=String(Math.max(0.3,1-i*0.17));
  }
}
/* Barrido de vencidos: el que cumplió su vida sale desvanecido. */
function soundNowFeedPrune(){
  const now=performance.now();
  for(let i=soundNowFeed.length-1;i>=0;i--){
    if(now-soundNowFeed[i].at>SOUND_NOW_FEED_LIFE)soundNowFeedDrop(soundNowFeed[i]);
  }
}
/* Envoltura del emisor general de disparos (10-audio). */
if(typeof auOneShot==='function'){
  const origAuOneShot=auOneShot;
  auOneShot=function(buf,g,rate,off){
    const r=origAuOneShot(buf,g,rate,off);
    if(performance.now()>=soundNowGuardUntil){
      const lab=soundNowBufferLabel(buf);
      if(lab)soundNowNotify(lab);
    }
    return r;
  };
}
/* Envoltura de la matriz de impactos (10-impact): un resumen
   por golpe, con las capas que de verdad sonaron. */
if(typeof impactMix==='function'){
  const origImpactMix=impactMix;
  impactMix=function(speed,work,kind,mat,distance){
    const r=origImpactMix(speed,work,kind,mat,distance);
    if(typeof impactLast!=='undefined'&&impactLast){
      const L=impactLast.layers||{};
      const names=[];
      if(L.crash>0.02)names.push('choque');
      if(L.glass>0.02)names.push('vidrio');
      if(L.metal>0.02||L.metalLight>0.005)names.push('metal');
      if(L.bend>0.02)names.push('chapa');
      if(L.susp>0.02)names.push('suspensión');
      if(L.thud>0.02)names.push('grave');
      const k=(typeof IMPACT_KIND_ES!=='undefined'&&IMPACT_KIND_ES[impactLast.kind])||impactLast.kind;
      const m=(typeof IMPACT_MAT_ES!=='undefined'&&IMPACT_MAT_ES[impactLast.mat])||impactLast.mat;
      soundNowGuardUntil=performance.now()+350;
      soundNowNotify('Impacto: '+k+' · '+m+' · '+Math.round((impactLast.sev||0)*100)+'%'+(names.length?' · '+names.join('+'):''));
    }
    return r;
  };
}
/* Voces continuas audibles AHORA (lectura de ganancias). */
function soundNowActiveLoops(){
  const out=[];
  const add=label=>{ if(label&&out.indexOf(label)<0)out.push(label); };
  if(typeof sfxSkid!=='undefined'&&sfxSkid&&sfxSkid.on)add(sfxSkid.strong?'Derrape fuerte':'Derrape');
  if(typeof sfxLoopGains!=='undefined'&&typeof SFX_BY_ID!=='undefined'){
    for(const id in sfxLoopGains){
      const g=sfxLoopGains[id];
      if(g&&g.gain&&g.gain.value>0.03)add(SFX_BY_ID[id]?SFX_BY_ID[id].behavior:id);
    }
  }
  if(typeof tyreSquealGain!=='undefined'&&tyreSquealGain&&tyreSquealGain.gain.value>0.015)add('Chillido de neumático');
  else if(typeof tyreRollGain!=='undefined'&&tyreRollGain&&tyreRollGain.gain.value>0.03)add('Rodadura de neumático');
  if(typeof mudChurnGain!=='undefined'&&mudChurnGain&&mudChurnGain.gain.value>0.03)add('Barro');
  if(typeof churnGain!=='undefined'&&churnGain&&churnGain.gain.value>0.03)add('Agua');
  if(typeof rockRollGain!=='undefined'&&rockRollGain&&rockRollGain.gain.value>0.03)add('Rodadura de rocas');
  /* Ambiente de 10-audio (no pasa por sfxLoopGains): se lee su
     ganancia real, así el label dice «Pájaros del bosque» solo
     cuando el canto está sonando de verdad — de día; de noche
     su ganancia es 0 (ley de coherencia de 10-audio) y el label
     pasa al viento o al río, que sí suenan sin luz. */
  if(typeof ambForestGain!=='undefined'&&ambForestGain&&ambForestGain.gain.value>0.015)add('Pájaros del bosque');
  if(typeof ambRiverGain!=='undefined'&&ambRiverGain&&ambRiverGain.gain.value>0.03)add('Río');
  if(typeof ambWindGain!=='undefined'&&ambWindGain&&ambWindGain.gain.value>0.04)add('Viento');
  return out;
}
function soundNowEngineText(){
  if(typeof car==='undefined'||!car||car.ignition===false)return '';
  if(typeof enginePowered==='function'&&!enginePowered())return '';
  return 'Motor · '+Math.round(car.rpm||0)+' rpm';
}
function soundNowMixText(){
  if(typeof mixerLive!=='undefined'&&mixerLive){
    if(mixerLive.primaryMix)return 'Mezcla: '+(mixerLive.primaryMix.name||'primaria');
    if(mixerLive.mode==='vivo')return 'Mixer en vivo';
  }
  return '';
}
function soundNowRender(){
  if(!soundNowEnabled)return;
  const txt=document.getElementById('soundNowText');
  const dot=document.getElementById('soundNowDot');
  if(!txt)return;
  /* La cabecera ya no muestra el último disparo: los disparos
     viven en la pila de abajo. Aquí van las voces continuas y,
     si no hay, el motor; el punto también queda encendido
     mientras la pila tenga eventos vivos. */
  let main='',active=soundNowFeed.length>0;
  const loops=soundNowActiveLoops();
  if(loops.length){ main=loops.slice(0,3).join(' + ')+(loops.length>3?' +'+(loops.length-3):''); active=true; }
  else{ const eng=soundNowEngineText(); if(eng){ main=eng; active=true; } }
  const mix=soundNowMixText();
  txt.textContent='Sonido: '+(main||'—')+(mix?' · '+mix:'');
  if(soundNowEl)soundNowEl.title=txt.textContent+(soundNowFeed.length?'\n'+soundNowFeed.map(e=>e.text).join('\n'):'');
  if(dot)dot.className=active?'on':'';
}
/* Activar / desactivar: × del label y menú ☰. */
function soundNowSyncMenu(){
  const st=document.getElementById('soundNowSt');
  if(st)st.textContent=soundNowEnabled?'● visible':'○ oculto';
}
function soundNowSetEnabled(on,store){
  soundNowEnabled=!!on;
  if(soundNowEl)soundNowEl.style.display=soundNowEnabled?'flex':'none';
  soundNowSyncMenu();
  if(store!==false&&typeof storePreference==='function')storePreference('soundNow',soundNowEnabled);
  if(soundNowEnabled)soundNowRender();
}
{
  const offBtn=document.getElementById('soundNowOff');
  if(offBtn)offBtn.addEventListener('click',e=>{ e.stopPropagation(); soundNowSetEnabled(false); });
  const menuBtn=document.getElementById('menuSoundNow');
  if(menuBtn)menuBtn.addEventListener('click',e=>{ e.stopPropagation(); soundNowSetEnabled(!soundNowEnabled); });
}
soundNowSyncMenu();
soundNowRender();
setInterval(()=>{ if(soundNowEnabled){ soundNowFeedPrune(); soundNowRender(); } },250);
/* Gancho de verificación (sonda/arnés). */
window.__soundNow={notify:soundNowNotify,setEnabled:soundNowSetEnabled,render:soundNowRender,
  get enabled(){ return soundNowEnabled; }, get last(){ return soundNowLast; },
  get feed(){ return soundNowFeed.map(e=>e.text); }};
