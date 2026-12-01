'use strict';
/* ======== 10-SFX · BANCO ELEGIDO + MOTOR DE EFECTOS EXTENSIBLE ========
   Los sonidos que Guille eligió en el «Banco de sonidos del barro»:
   26 en la primera ronda (v123), 22 más en la segunda (v125) y
   2 en la tercera (v132, los acelerones V8 fs-505321/369486) —
   variantes para ALTERNAR dentro del mismo comportamiento (tres
   golpes de carrocería, tres de suspensión, dos metales fuertes,
   dos clangs ligeros, dos choques fuertes, dos vidrios, tres
   raspados, tres salpicaduras, cuatro grava, dos barro) y tres
   comportamientos nuevos: derrape, rodadura en asfalto y rodadura
   en arena. Cada uno con SU recorte, su loop y su comportamiento.
   Los archivos viven en assets/audio/sfx/fs-<id de Freesound>.mp3 y el
   recorte elegido ya viene cocido en el archivo (ffmpeg al integrar),
   así el juego no descarga nada de Freesound: cero fetch externo.

   VARIANTES: cuando un comportamiento tiene más de un sonido, el
   disparo rota entre ellos (sfxPlayPool) y los loops de rodadura
   rotan la variante activa cada ~6 s (sfxLoopPoolSet): los golpes
   repetidos no suenan idénticos, que era el pedido de Guille.

   CÓMO SE AGREGA UN SONIDO NUEVO (el motor queda preparado para eso):
   1. Dejar el archivo en assets/audio/sfx/.
   2. Agregar UNA entrada a SFX_CATALOG con su comportamiento.
   Nada más: la carga, el loop con voz invertida para el rebobinado,
   la pausa, la cámara lenta y el mute salen de los mecanismos
   generales que ya existen (auOneShot / auLoop / auDirVoices).

   Tipos de entrada:
   - 'shot'  : one-shot. Suena con sfxPlay(id,{gain,rate}) y hereda la
               bitácora del DVR (al rebobinar suena al revés, como
               todo disparo del juego).
   - 'loop'  : voz continua con voz invertida registrada; su ganancia
               la maneja la ley de sfxUpdate (clima, superficie…) o
               sfxLoopSet(id, valor, tau) desde cualquier sistema.
   - 'engine': capa de motor; no la carga este módulo sino
               10-engine-audio desde la ficha del vehículo
               (08-vehicles), que apunta al mismo archivo.

   Notas de Guille que mandan sobre el código:
   - fs-842171 (clang ligero): SOLO para golpes muy pero muy ligeros
     de metal contra metal → en la matriz de impactos (10-impact)
     su capa está capada a severidad < 0,12 y ganancia ≤ 0,14.
   - fs-438869 (viento fuerte): Guille pidió buscar OTRO alternativo;
     este queda integrado tal como lo eligió mientras el Banco suma
     candidatos nuevos para reemplazarlo.

   MIXER EN VIVO (v127, 10-mixer-live): este catálogo es el banco
   INTEGRADO de respaldo. Al arrancar, 10-mixer-live consulta la
   base del mixer (assets/mixer/mixer-db.json, generada desde el
   servidor del Banco) y, si trae datos, manda ella: sfxPlay,
   sfxLoopSet y la voz de derrape consultan mixerEntryGain /
   mixerLayerGain en CADA uso — el volumen guardado de cada
   selección multiplica su ganancia, una entrada cuyo fs ya no
   está elegido en el banco no suena, y la mezcla primaria del
   compositor regula las capas de derrape y rodadura. Cambiar la
   mezcla = reemplazar la base; este código no se toca. */
const SFX_CATALOG=[
  /* Motores — capas de motor (kind 'engine', ver 08-vehicles) */
  {id:'suvIdle',   fs:522225, kind:'engine', behavior:'Loop motor ralentí SUV',        author:'Nox_Sound',       license:'CC0'},
  {id:'truckIdle', fs:128160, kind:'engine', behavior:'Loop motor ralentí camión diésel', author:'ibirdfilm',    license:'CC0'},
  {id:'truckMid',  fs:637514, kind:'engine', behavior:'Loop motor ralentí camión diésel', author:'kyles',        license:'CC0'},
  {id:'buggyRun',  fs:178666, kind:'engine', behavior:'Loop motor buggy',              author:'Hanbaal',         license:'CC0'},
  /* Motores — disparos y loop preparado */
  {id:'f1Start',   fs:44767,  kind:'shot',   behavior:'Arranque F1',    author:'rfhache',  license:'CC BY 4.0', gain:0.85},
  {id:'horn',      fs:349922, kind:'shot',   behavior:'Bocina',         author:'DeVern',   license:'CC0',       gain:0.9, cooldown:0.35},
  {id:'electric',  fs:824119, kind:'loop',   behavior:'Motor eléctrico', author:'derjuli', license:'CC0'}, // sin vehículo eléctrico todavía: la voz queda cargada y lista (sfxLoopSet) para cuando exista uno
  /* Acelerones V8 (v132): los dos que la v131 dejó anotados «sin
     archivo en el juego» en la base del mixer. Recortes cocidos en
     el archivo, como todos: fs-505321 2,88–5,66 s y fs-369486
     25,94–29,59 s. El 505321 trae su evento del banco («Acelerón
     V8», ya en la lista de eventos del mixer); el 369486 llega
     SIN evento asignado, tal como está en el banco: queda cargado
     y el mixer puede moverlo a cualquier evento (al reasignarlo
     suena por _sfxPlayRaw desde el evento destino, como todo
     sonido sin evento propio). Ninguno tiene disparador propio
     en el motor todavía: como el eléctrico, quedan listos. */
  {id:'v8Rev',     fs:505321, kind:'shot',   behavior:'Acelerón V8',   author:'marcelweiss', license:'CC0'},
  {id:'v8Rev2',    fs:369486, kind:'shot',   behavior:'',              author:'jimmygu3',    license:'CC BY 4.0'},
  /* Choques y metal — disparos por capas en playImpactSound / playMetalCrash */
  {id:'crashHeavy', fs:237375, kind:'shot',  behavior:'Choque fuerte',            author:'squareal',      license:'CC0'},
  {id:'crashHeavy2',fs:420356, kind:'shot',  behavior:'Choque fuerte',            author:'CogFireStudios',license:'CC0'},
  {id:'crashGlass', fs:99960,  kind:'shot',  behavior:'Choque fuerte con vidrio', author:'CGEffex',       license:'CC BY 4.0'},
  {id:'metalHeavy', fs:103632, kind:'shot',  behavior:'Golpe metálico fuerte',    author:'Benboncan',     license:'CC BY 4.0'},
  {id:'metalHeavy2',fs:121658, kind:'shot',  behavior:'Golpe metálico fuerte',    author:'Halleck',       license:'CC BY 4.0'},
  {id:'metalLight', fs:842171, kind:'shot',  behavior:'Golpe metálico ligero',    author:'AardsReal',     license:'CC0', cooldown:0.5},
  {id:'metalLight2',fs:125404, kind:'shot',  behavior:'Golpe metálico ligero',    author:'jasonLON',      license:'CC0', cooldown:0.5},
  {id:'bendShort',  fs:395445, kind:'shot',  behavior:'Doblado de chapa',         author:'murkertrer',    license:'CC BY 4.0'},
  {id:'bendLong',   fs:557159, kind:'shot',  behavior:'Doblado de chapa',         author:'ItzelCruz',     license:'CC BY 3.0'},
  {id:'glassBreak', fs:330800, kind:'shot',  behavior:'Rotura de vidrio',         author:'Czarcazas',     license:'CC BY 3.0'},
  {id:'glassBreak2',fs:221528, kind:'shot',  behavior:'Rotura de vidrio',         author:'unfa',          license:'CC0'},
  {id:'metalScrape',fs:714397, kind:'shot',  behavior:'Raspado de metal',         author:'LoafDV',        license:'CC BY 4.0', cooldown:0.4},
  {id:'scrape2',    fs:697758, kind:'shot',  behavior:'Raspado de metal',         author:'SoundDesignForYou', license:'CC0', cooldown:0.4},
  {id:'scrape3',    fs:78488,  kind:'shot',  behavior:'Raspado de metal',         author:'Benboncan',     license:'CC BY 4.0', cooldown:0.4},
  {id:'bodyThud',   fs:35111,  kind:'shot',  behavior:'Golpe de carrocería',      author:'digifishmusic', license:'CC BY 4.0'},
  {id:'bodyThud2',  fs:276271, kind:'shot',  behavior:'Golpe de carrocería',      author:'theshaggyfreak',license:'CC BY 4.0'},
  {id:'bodyThud3',  fs:424031, kind:'shot',  behavior:'Golpe de carrocería',      author:'mandymatz',     license:'CC0'},
  {id:'suspension', fs:203039, kind:'shot',  behavior:'Golpe de suspensión',      author:'jjhouse4',      license:'CC BY 4.0', cooldown:0.2},
  {id:'susp2',      fs:389630, kind:'shot',  behavior:'Golpe de suspensión',      author:'_stubb',        license:'CC0', cooldown:0.2},
  {id:'susp3',      fs:504626, kind:'shot',  behavior:'Golpe de suspensión',      author:'leonelmail',    license:'CC0', cooldown:0.2},
  /* Neumáticos y agua */
  {id:'gravelRoll', fs:251661, kind:'loop',  behavior:'Rodadura en grava',        author:'OBXJohn',       license:'CC0'},
  {id:'gravelRoll2',fs:251662, kind:'loop',  behavior:'Rodadura en grava',        author:'OBXJohn',       license:'CC0'},
  {id:'gravelRoll3',fs:577504, kind:'loop',  behavior:'Rodadura en grava',        author:'TRP',           license:'CC0'},
  {id:'gravelRoll4',fs:336847, kind:'loop',  behavior:'Rodadura en grava',        author:'omnisounddesign',license:'CC BY 4.0'}, // elegido como pasada suelta; como rodadura continua entra como variante de loop
  {id:'mudRoll',    fs:637197, kind:'loop',  behavior:'Rodadura en barro',        author:'kyles',         license:'CC0'},
  {id:'mudRoll2',   fs:637196, kind:'loop',  behavior:'Rodadura en barro',        author:'kyles',         license:'CC0'}, // idem: elegido como tramo suelto, entra como variante de loop
  {id:'asphaltRoll',fs:591079, kind:'loop',  behavior:'Rodadura en asfalto',      author:'orlandorizo',   license:'CC0'},
  {id:'sandRoll',   fs:750595, kind:'loop',  behavior:'Rodadura en arena',        author:'Irmsch',        license:'CC0'}, // idem: elegido como tramo suelto, entra como loop de arena
  {id:'waterSplash',fs:563021, kind:'shot',  behavior:'Salpicadura de agua',      author:'cookies+policy',license:'CC0'},
  {id:'splash2',    fs:207139, kind:'shot',  behavior:'Salpicadura de agua',      author:'ahill86',       license:'CC0'},
  {id:'splash3',    fs:381698, kind:'shot',  behavior:'Salpicadura de agua',      author:'bengomori',     license:'CC0'},
  /* Derrape: voz CONTINUA gobernada por el deslizamiento real
     (ley en sfxUpdate, ver «DERAPE» más abajo). El fs-454687 lleva
     la nota de Guille «es un derrape muy fuerte»: toma el relevo
     solo con deslizamiento extremo. Las entradas quedan como
     'shot' porque sfxInit así carga sus buffers en sfxBufs, de
     donde la voz de derrape construye sus loops. */
  {id:'skid1',      fs:481668, kind:'shot',  behavior:'Derrape',                  author:'craigsmith',    license:'CC0'},
  {id:'skid2',      fs:71739,  kind:'shot',  behavior:'Derrape',                  author:'audible-edge',  license:'CC0'},
  {id:'skid3',      fs:76804,  kind:'shot',  behavior:'Derrape',                  author:'audible-edge',  license:'CC0'},
  {id:'skidStrong', fs:454687, kind:'shot',  behavior:'Derrape',                  author:'YleArkisto',    license:'CC BY 4.0'},
  /* Ambiente — loops con ley en sfxUpdate */
  {id:'rainLight',  fs:501243, kind:'loop',  behavior:'Lluvia ligera',            author:'shelbyshark',   license:'CC0'},
  {id:'rainHeavy',  fs:136971, kind:'loop',  behavior:'Lluvia fuerte',            author:'DWOBoyle',      license:'CC BY 4.0'},
  {id:'windSoft',   fs:181252, kind:'loop',  behavior:'Viento suave',             author:'mario1298',     license:'CC0'},
  {id:'windStrong', fs:438869, kind:'loop',  behavior:'Viento fuerte',            author:'craigsmith',    license:'CC0'},
  {id:'windDesert', fs:438866, kind:'loop',  behavior:'Viento de desierto',       author:'craigsmith',    license:'CC0'},
  {id:'thunder',    fs:501242, kind:'loop',  behavior:'Trueno lejano',            author:'shelbyshark',   license:'CC0'},
];
const SFX_BY_ID={}; for(const e of SFX_CATALOG)SFX_BY_ID[e.id]=e;
const sfxBufs={};       // id -> AudioBuffer (solo 'shot')
const sfxLoopGains={};  // id -> GainNode de salida (solo 'loop')
const sfxLastPlay={};   // id -> instante (reloj de audio) del último disparo, para los cooldown
/* Arranque: lo llama initAudio (10-audio) cuando el contexto nace.
   Cada archivo que falte o no decodifique deja su hueco en silencio
   y el sonido de respaldo de siempre sigue sonando (p. ej. la
   salpicadura vieja si fs-563021 no cargó): nada se rompe. */
function sfxInit(){
  if(!audioCtx)return;
  for(const e of SFX_CATALOG){
    if(e.kind==='engine')continue; // las capas de motor las decodifica 10-engine-audio
    const path='assets/audio/sfx/fs-'+e.fs+'.mp3';
    if(e.kind==='loop'){
      auDecode(path).then(b=>{ sfxLoopGains[e.id]=auLoop(makeLoopSeamless(b),0); }).catch(()=>{});
    }else{
      auDecode(path).then(b=>{ sfxBufs[e.id]=b; }).catch(()=>{});
    }
  }
}
/* Disparo de un 'shot' del catálogo. Devuelve true si sonó (para que
   el llamador pueda caer a su respaldo cuando el archivo no cargó).
   gain/rate del llamador se multiplican por los de la entrada. */
/* Disparo crudo de una entrada del catálogo, sin resolver
   eventos: lo usan sfxPlay (tras resolver el evento del mixer)
   y los pools, cuyos miembros ya vienen resueltos. */
function _sfxPlayRaw(id,opts){
  const e=SFX_BY_ID[id], buf=sfxBufs[id];
  if(!e||!buf||!audioCtx)return false;
  /* Mixer en vivo: 0 = el banco ya no elige este sonido (no suena
     y el llamador cae a su respaldo); si no, su volumen guardado. */
  const mg=(typeof mixerEntryGain==='function')?mixerEntryGain(e):1;
  if(mg<=0)return false;
  const cd=e.cooldown||0;
  if(cd>0){
    const now=audioCtx.currentTime;
    if(now-(sfxLastPlay[id]||-9)<cd)return false;
    sfxLastPlay[id]=now;
  }
  auOneShot(buf,(e.gain??1)*mg*((opts&&opts.gain)??1),(opts&&opts.rate)||1);
  return true;
}
function sfxPlay(id,opts){
  const e=SFX_BY_ID[id];
  if(!e||!audioCtx)return false;
  /* Eventos conectados al mixer (v131, 10-mixer-live): si en el
     mixer este sonido se movió a OTRO evento, el evento que lo
     pedía suena con los sonidos que hoy tiene asignados, en
     rotación; si el evento quedó sin sonidos, no suena nada.
     Los candidatos se disparan CRUDOS (_sfxPlayRaw): el sonido
     asignado suena él, no se vuelve a resolver por su evento de
     catálogo. Sin datos del mixer, mixerBehaviorIds devuelve
     null y el disparo sigue con el catálogo integrado. */
  if(typeof mixerBehaviorIds==='function'){
    const ids=mixerBehaviorIds(e.behavior);
    if(ids&&ids.indexOf(id)<0){
      if(!ids.length)return false;
      const start=_behIdx[e.behavior]||0;
      for(let k=0;k<ids.length;k++){
        const cand=ids[(start+k)%ids.length];
        if(_sfxPlayRaw(cand,opts)){ _behIdx[e.behavior]=((start+k)+1)%ids.length; return true; }
      }
      return false;
    }
  }
  return _sfxPlayRaw(id,opts);
}
/* ===== VARIANTES POR COMPORTAMIENTO =====
   Guille puede guardar VARIOS sonidos para el mismo efecto y el
   juego los ALterna: cada disparo rota a la siguiente variante
   (si una está en enfriamiento o no cargó, prueba la siguiente).
   Las claves son el comportamiento; los valores, ids del catálogo. */
const SFX_POOLS={
  crashHeavy:['crashHeavy','crashHeavy2'],
  metalHeavy:['metalHeavy','metalHeavy2'],
  metalLight:['metalLight','metalLight2'],
  glassBreak:['glassBreak','glassBreak2'],
  metalScrape:['metalScrape','scrape2','scrape3'],
  bodyThud:['bodyThud','bodyThud2','bodyThud3'],
  suspension:['suspension','susp2','susp3'],
  waterSplash:['waterSplash','splash2','splash3'],
};
const _poolIdx={};
const _behIdx={}; // rotación al reasignar un evento desde el mixer (v131)
function sfxPlayPool(name,opts){
  let ids=SFX_POOLS[name];
  if(!ids)return sfxPlay(name,opts);
  /* Eventos conectados (v131): el pool suena con los sonidos que
     el mixer tiene asignados hoy al evento del pool. */
  if(typeof mixerBehaviorIds==='function'){
    const first=SFX_BY_ID[ids[0]];
    const dyn=first?mixerBehaviorIds(first.behavior):null;
    if(dyn)ids=dyn.filter(cid=>{ const ce=SFX_BY_ID[cid]; return ce&&ce.kind==='shot'; });
  }
  if(!ids.length)return false;
  const start=_poolIdx[name]||0;
  for(let k=0;k<ids.length;k++){
    const i=(start+k)%ids.length;
    if(_sfxPlayRaw(ids[i],opts)){ _poolIdx[name]=(i+1)%ids.length; return true; }
  }
  return false;
}
/* Ganancia de un 'loop' del catálogo (0 si todavía no cargó).
   Mixer en vivo: la ganancia pedida se multiplica por la del
   mixer para esa entrada (0 si el banco ya no la elige). */
function sfxLoopSet(id,value,tau){
  /* Eventos conectados (v131): si el mixer reasignó el sonido de
     este evento, la ley de cada cuadro maneja el loop asignado
     hoy y el original queda en silencio. */
  if(typeof mixerBehaviorIds==='function'&&SFX_BY_ID[id]){
    const ids=mixerBehaviorIds(SFX_BY_ID[id].behavior);
    if(ids&&ids.indexOf(id)<0){
      let target=null;
      for(const cid of ids){ const ce=SFX_BY_ID[cid]; if(ce&&ce.kind==='loop'){ target=cid; break; } }
      if(target)sfxLoopSet(target,value,tau);
      const g0=sfxLoopGains[id];
      if(g0&&audioCtx)g0.gain.setTargetAtTime(0,audioCtx.currentTime,tau||0.3);
      return;
    }
  }
  const g=sfxLoopGains[id];
  if(g&&audioCtx){
    let v=value;
    if(typeof mixerEntryGain==='function'&&SFX_BY_ID[id])v*=mixerEntryGain(SFX_BY_ID[id]);
    g.gain.setTargetAtTime(clamp(v,0,1),audioCtx.currentTime,tau||0.3);
  }
}
/* Loops con variantes (grava, barro): suena UNA variante por vez
   y la activa rota cada ~6 s con fundido — si sonaran todas a la
   vez se duplicaría el volumen y chocarían las fases. Si la
   variante activa no cargó, suena la primera que sí cargó. */
const SFX_LOOP_POOLS={
  gravelRoll:['gravelRoll','gravelRoll2','gravelRoll3','gravelRoll4'],
  mudRoll:['mudRoll','mudRoll2'],
};
const _loopPoolState={};
function sfxLoopPoolSet(name,value,tau,dt){
  let ids=SFX_LOOP_POOLS[name];
  if(!ids){ sfxLoopSet(name,value,tau); return; }
  /* Eventos conectados (v131): las variantes del pool son los
     loops que el mixer tiene asignados hoy al evento; una
     variante que el mixer sacó del evento se apaga en el acto,
     aunque ya estuviera sonando. */
  if(typeof mixerBehaviorIds==='function'){
    const first=SFX_BY_ID[ids[0]];
    const dyn=first?mixerBehaviorIds(first.behavior):null;
    if(dyn){
      ids=dyn.filter(cid=>{ const ce=SFX_BY_ID[cid]; return ce&&ce.kind==='loop'; });
      for(const oid of SFX_LOOP_POOLS[name])if(ids.indexOf(oid)<0){
        const g0=sfxLoopGains[oid];
        if(g0&&audioCtx)g0.gain.setTargetAtTime(0,audioCtx.currentTime,0.4);
      }
    }
  }
  let st=_loopPoolState[name];
  if(!st)st=_loopPoolState[name]={idx:0,t:0};
  st.t+=(dt||0);
  if(ids.length&&st.t>6){ st.t=0; st.idx=(st.idx+1)%ids.length; }
  let active=ids[st.idx];
  if(!sfxLoopGains[active])for(const id of ids)if(sfxLoopGains[id]){ active=id; break; }
  for(const id of ids)sfxLoopSet(id,id===active?value:0,id===active?(tau||0.3):0.6);
}
/* Raspado de metal: lo llama scrape() (06-bodywork) cada vez que un
   roce muerde la chapa; el cooldown de la entrada (0,4 s) y la
   ganancia por deslizamiento evitan la ametralladora de disparos. */
function sfxScrape(slide,force){
  sfxPlayPool('metalScrape',{gain:clamp(0.10+slide*0.05,0.10,0.42),rate:clamp(0.9+slide*0.03,0.9,1.25)});
}
/* Bocina (fs-349922, recorte 0–0,31 s elegido por Guille): tecla B
   y botón en el panel de Controles. */
function sfxHorn(){ sfxPlay('horn',{gain:1}); }
const btnHornEl=document.getElementById('btnHorn');
if(btnHornEl)btnHornEl.addEventListener('pointerdown',ev=>{ ev.preventDefault(); sfxHorn(); });
/* Estado del trueno: la grabación elegida es una cama larga de
   lluvia con retumbos; como loop suena de fondo muy bajo y cada
   7–18 s un retumbo sube y decae, solo con lluvia presente. */
const sfxThunder={next:6,until:-1,peak:0};
/* ===== DERRAPE: VOZ CONTINUA GOBERNADA POR EL DESLIZAMIENTO =====
   (v126; reporte de Guille: «recién frené y se reprodujo el sonido
   entero de la frenada, como que le da play al sonido entero».)
   Antes el derrape era un DISPARO: al abrirse el deslizamiento
   sonaba la grabación ENTERA (2–7 s) y se redisparaba cada 2,2 s
   si el derrape seguía — el clip mandaba, no la física. Ahora es
   una voz en loop por variante (patrón churn de 10-audio: fuente
   cosida sin costura con makeLoopSeamless + voz invertida
   registrada en auDirVoices, así hereda pausa, rebobinado,
   cámara lenta y mute) cuya ganancia y tono siguen AL
   DESLIZAMIENTO REAL en cada cuadro:
   - entra solo con deslizamiento sobre pavimento (el mismo
     w.tyreSlide que deja las marcas, con el descuento por agua
     de la voz procedural de neumático) y velocidad > 3 m/s;
   - histéresis: abre a 0,45 y cierra a 0,32, sin parpadeo en el
     borde; al dejar de patinar se funde en ~0,1 s — nunca suena
     el clip entero por inercia;
   - volumen y tono suben con el deslizamiento y la velocidad.
   Variantes: cada episodio nuevo rota a la siguiente grabación
   elegida (skid1→2→3→…); el fs-454687 («derrape muy fuerte») es
   una voz aparte que toma el relevo solo con deslizamiento
   extremo y lo devuelve al bajar.

   GRADUACIÓN (v131; reporte de Guille: «una leve frenada cae
   como derrape fuerte»). La ley anterior graduaba mal en tres
   puntos: (1) el deslizamiento crudo de UN cuadro mandaba — un
   pico de una sola rueda al pisar el borde de una losa o un
   ciclo del ABS disparaba la voz como si fuera sostenido;
   (2) la ganancia NACÍA en 0,18 al cruzar el umbral (26 % del
   máximo): una frenada leve ya sonaba presente, sin rampa;
   (3) la variante extrema tomaba el relevo a 0,82 crudo y a
   casi todo volumen, con cambio de timbre brusco. Ahora la ley
   trabaja sobre el deslizamiento SUAVIZADO (ataque ~0,09 s,
   relajación ~0,22 s: los picos de un cuadro no cuentan, el
   patinaje real sí), la ganancia nace en CERO en el umbral y
   crece con curva de potencia (0,45 → 0 · 0,65 → ~0,13 ·
   0,88 → ~0,55 · 1 → 0,68), y la extrema exige deslizamiento
   suavizado ≥ 0,88 — sostenido, no un pico — y cede bajo 0,80.
   Con la mezcla primaria de Guille aplicada, además, la
   extrema está apagada en su capa y el derrape suena solo con
   fs-71739 al volumen de capa 40 %: buena parte de lo que se
   oía «fuerte» venía del banco integrado sin su mezcla. */
const sfxSkidVoices={}; // id -> {out,srcF,srcR}
function sfxSkidVoice(id){
  let v=sfxSkidVoices[id];
  if(v||!sfxBufs[id]||!audioCtx)return v||null;
  const loopBuf=makeLoopSeamless(sfxBufs[id]);
  const out=audioCtx.createGain(); out.gain.value=0; out.connect(masterGain);
  const f=audioCtx.createGain(); f.gain.value=1; f.connect(out);
  const r=audioCtx.createGain(); r.gain.value=0; r.connect(out);
  auDirVoices.push({f,r});
  const srcF=audioCtx.createBufferSource(); srcF.buffer=loopBuf; srcF.loop=true; srcF.connect(f); srcF.start();
  const srcR=audioCtx.createBufferSource(); srcR.buffer=auRevBuf(loopBuf); srcR.loop=true; srcR.connect(r); srcR.start();
  v=sfxSkidVoices[id]={out,srcF,srcR};
  return v;
}
const SFX_SKID_IDS=['skid1','skid2','skid3'];
const sfxSkid={on:false,strong:false,idx:-1,cur:null,slideSm:0};
function sfxSkidUpdate(hv,dt){
  /* Eventos conectados (v131): la rotación recorre los sonidos
     que el mixer tiene asignados hoy al evento «Derrape» (sin
     datos del mixer, la rotación integrada de siempre), siempre
     filtrados por la ganancia del mixer — una variante que el
     banco ya no elige, o que la mezcla primaria apagó en su
     capa, no suena; el «muy fuerte» también puede quedar fuera
     (y si el mixer lo movió a otro evento, pierde su papel). */
  let baseIds=SFX_SKID_IDS, strongId='skidStrong';
  if(typeof mixerBehaviorIds==='function'){
    const dyn=mixerBehaviorIds('Derrape');
    if(dyn){
      baseIds=dyn.filter(cid=>cid!=='skidStrong'&&SFX_BY_ID[cid]&&SFX_BY_ID[cid].kind==='shot');
      strongId=dyn.indexOf('skidStrong')>=0?'skidStrong':null;
    }
  }
  const skidIds=(typeof mixerEntryGain==='function')
    ?baseIds.filter(id=>mixerEntryGain(SFX_BY_ID[id])>0):baseIds;
  const strongOk=!!strongId&&((typeof mixerEntryGain!=='function')||mixerEntryGain(SFX_BY_ID.skidStrong)>0);
  /* Deslizamiento duro sobre pavimento: el peor de las 4 ruedas. */
  let slideHard=0;
  for(let i=0;i<4;i++){
    const w=car.wheels[i];
    if(!w.contact||!w.terrain)continue;
    const z=w.terrain.zone;
    if(z!=='asphalt'&&z!=='cement')continue;
    const wet=clamp((w.waterDepth||0)/0.22,0,1);
    const sl=(w.tyreSlide||0)*(1-wet);
    if(sl>slideHard)slideHard=sl;
  }
  /* Suavizado del deslizamiento (v131): ataque rápido y
     relajación más lenta — un pico de un cuadro no abre ni
     refuerza la voz; el patinaje sostenido sí. */
  const step=Math.min(0.05,Math.max(0.001,dt||0.016));
  const tauSm=slideHard>sfxSkid.slideSm?0.09:0.22;
  sfxSkid.slideSm+=(slideHard-sfxSkid.slideSm)*(1-Math.exp(-step/tauSm));
  const slideSm=sfxSkid.slideSm;
  if(!sfxSkid.on&&hv>3&&slideSm>0.45&&(skidIds.length||strongOk)){ sfxSkid.on=true; sfxSkid.idx=(sfxSkid.idx+1)%Math.max(1,skidIds.length); }
  else if(sfxSkid.on&&(hv<2.2||slideSm<0.32)){ sfxSkid.on=false; sfxSkid.strong=false; }
  let want=null;
  if(sfxSkid.on){
    if(slideSm>=0.88&&strongOk)sfxSkid.strong=true;
    else if(slideSm<0.80||!strongOk)sfxSkid.strong=false;
    want=sfxSkid.strong?strongId:(skidIds.length?skidIds[sfxSkid.idx%skidIds.length]:null);
  }
  const tNow=audioCtx.currentTime;
  for(const id in sfxSkidVoices)if(id!==want)sfxSkidVoices[id].out.gain.setTargetAtTime(0,tNow,0.06);
  if(!want){ sfxSkid.cur=null; return; }
  const v=sfxSkidVoice(want);
  if(!v)return;
  sfxSkid.cur=want;
  /* La ganancia suma la ley del deslizamiento — que ahora nace
     en cero en el umbral y crece con curva de potencia (v131) —
     × el volumen que el mixer guardó para esa grabación × el
     maestro de la capa. */
  const mg=(typeof mixerEntryGain==='function')?mixerEntryGain(SFX_BY_ID[want]):1;
  const lg=(typeof mixerLayerGain==='function')?mixerLayerGain('skid'):1;
  v.out.gain.setTargetAtTime(clamp(0.68*Math.pow(sstep(0.45,1,slideSm),1.4),0,0.68)*mg*lg,tNow,0.07);
  const rate=(0.82+0.34*slideSm+0.10*clamp(hv/30,0,1))*(typeof audioRateScale==='number'?audioRateScale:1);
  v.srcF.playbackRate.setTargetAtTime(rate,tNow,0.1);
  v.srcR.playbackRate.setTargetAtTime(rate,tNow,0.1);
}
/* Ley por cuadro de los loops del catálogo: clima (lluvia, viento,
   trueno) y rodadura real sobre grava y barro (con las mismas
   participaciones por zona suavizadas de las voces de neumático,
   tyreZoneSm). Lo llama updateAudio (10-audio) con su reloj. */
function sfxUpdate(dt,t){
  if(!audioCtx||typeof car==='undefined'||!car.vel)return;
  const rain=(typeof weather!=='undefined')?weather.rain:0;
  sfxLoopSet('rainLight',0.30*sstep(0.04,0.35,rain)*(1-0.55*sstep(0.9,1.8,rain)),0.4);
  sfxLoopSet('rainHeavy',0.38*sstep(0.7,1.6,rain),0.4);
  /* Trueno: cama apenas audible + retumbos programados. */
  if(rain>0.15){
    sfxThunder.next-=dt;
    if(sfxThunder.next<=0&&sfxThunder.until<0){ sfxThunder.until=2.2+Math.random()*1.8; sfxThunder.peak=0.22+Math.random()*0.30; sfxThunder.next=7+Math.random()*11; }
  }
  let thunderGain=0.012*sstep(0.15,0.6,rain);
  if(sfxThunder.until>0){ sfxThunder.until-=dt; thunderGain=Math.max(thunderGain,sfxThunder.peak*Math.max(0,sfxThunder.until/2.5)); }
  sfxLoopSet('thunder',thunderGain,0.25);
  /* Viento: el efectivo del clima contra el aire que mueve el coche. */
  const hv=Math.hypot(car.vel.x,car.vel.z);
  const eff=Math.max((typeof weather!=='undefined'?weather.effectiveWind:0),hv*0.5);
  /* Coherencia del viento (misma ley que ambient-wind en
     10-audio): el «Viento suave» nacía a pleno (0,13) con
     eff = 0 — brisa perpetua en calma absoluta. Ahora crece
     desde cero con el viento real y cede al fuerte como antes. */
  sfxLoopSet('windSoft',0.13*sstep(0.2,2.0,eff)*(1-sstep(7,16,eff)),0.5);
  sfxLoopSet('windStrong',0.30*sstep(9,22,eff),0.5);
  /* Participaciones por zona (suma suavizada de las 4 ruedas). */
  let smSum=0,gravelShare=0,mudShare=0,sandShare=0,pavedShare=0;
  if(typeof tyreZoneSm!=='undefined'){
    for(const k in tyreZoneSm)smSum+=tyreZoneSm[k];
    if(smSum>0.01){
      gravelShare=(tyreZoneSm.gravel||0)/smSum;
      mudShare=((tyreZoneSm.mudShallow||0)+(tyreZoneSm.mud||0)+(tyreZoneSm.mudDeep||0)+(tyreZoneSm.wetmud||0))/smSum;
      sandShare=(tyreZoneSm.sand||0)/smSum;
      pavedShare=((tyreZoneSm.asphalt||0)+(tyreZoneSm.cement||0))/smSum;
    }
  }
  sfxLoopSet('windDesert',0.20*sstep(12,26,eff)*Math.max(sandShare,0.25*sstep(14,26,eff)),0.5);
  const rollGate=sstep(0.4,2.2,hv);
  /* Volumen maestro de la capa de rodadura de la mezcla primaria
     del mixer (1 con el banco integrado). */
  const rollM=(typeof mixerLayerGain==='function')?mixerLayerGain('roll'):1;
  sfxLoopPoolSet('gravelRoll',0.55*gravelShare*rollGate*rollM,0.18,dt);
  sfxLoopPoolSet('mudRoll',0.50*mudShare*rollGate*rollM,0.18,dt);
  /* Rodadura en asfalto y en arena: comportamientos nuevos de la
     segunda ronda; se suman a la voz procedural de neumático como
     ya hacían la grava y el barro elegidos. */
  sfxLoopSet('asphaltRoll',0.45*pavedShare*rollGate*rollM,0.18);
  sfxLoopSet('sandRoll',0.50*sandShare*rollGate*rollM,0.18);
  /* Derrape sobre pavimento: voz continua gobernada por el
     deslizamiento real (ver «DERAPE» arriba) — suena SOLO
     mientras las ruedas patinan de verdad y se corta al dejar
     de patinar; ya no es un clip que se reproduce entero. Sobre
     tierra/grava no hay derrape grabado: ahí el neumático ya
     suena a su manera. */
  sfxSkidUpdate(hv,dt);
}
