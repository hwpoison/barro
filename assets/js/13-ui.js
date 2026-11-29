/* ======== 13 · UI — cableado de paneles y controles, palanca de cambios y paneles arrastrables ======== */
'use strict';
/* ---------------- UI WIRING ---------------- */
const $=id=>document.getElementById(id);
/* Null-safe wiring: assigning .onclick on a missing element throws
   "Cannot set properties of null (setting 'onclick')" and kills the
   whole wiring block (seen on phones). wire() looks the element up
   and no-ops when it is absent, so one missing id can never break
   the rest of the UI. Every handler below goes through it. */
const wire=(id,prop,fn)=>{const el=$(id); if(el)el[prop]=fn;};
function syncToggles(){
  const map={togAWD:opts.awd,togLock:opts.lock,togLow:opts.low,togTC:opts.tc,togAssist:opts.assist>0};
  for(const id in map){const el=$(id); if(el)el.classList.toggle('on',!!map[id]);}
}
wire('togAWD','onclick',()=>{if(spec.drive)return;opts.awd=!opts.awd;syncToggles();});
wire('togLock','onclick',()=>{opts.lock=!opts.lock;syncToggles();});
wire('togLow','onclick',()=>{opts.low=!opts.low;syncToggles();});
wire('togTC','onclick',()=>{opts.tc=!opts.tc;syncToggles();});
wire('togAssist','onclick',()=>{opts.assist=opts.assist>0?0:VD.CONFIG.steer.assist;syncToggles();});
/* --- Slow motion (panel Cámara lenta) --------------------------------
   State lives in slowMo (09-physics-state); the main loop reads it
   through timeScale(). This block owns every control: the panel's
   toggle button, the 0.10×–1.00× slider, the preset steps, the ☰
   menu switch (menuSlowmo, wired with the menu block below) and the
   gauge's HUD line, which shows the live scale while active. The
   T key (12-input) calls toggleSlowmo() too. Picking a scale on
   the slider or a preset while inactive arms it for the next
   activation; the presets also switch the mode on, so one tap on
   0,25× is enough to see the world slow down. */
const fmtScale=v=>v.toFixed(2).replace('.',',')+'×';
function syncSlowmoUI(){
  const on=slowMo.active, label=fmtScale(slowMo.scale);
  const btn=$('btnSlowmoToggle');
  if(btn){ btn.classList.toggle('on',on); const lb=btn.querySelector('.lbl'); if(lb)lb.textContent='Cámara lenta: '+(on?'ACTIVA':'desactivada')+' (T)'; }
  const rng=$('slowmoRange'); if(rng&&document.activeElement!==rng) rng.value=String(slowMo.scale);
  const val=$('slowmoVal'); if(val)val.textContent=label;
  document.querySelectorAll('.slowmoPreset').forEach(b=>b.classList.toggle('on',Math.abs(parseFloat(b.dataset.scale)-slowMo.scale)<0.001));
  const hud=$('slowmoLine');
  if(hud){ hud.style.display=on?'block':'none'; if(on)hud.textContent='Cámara lenta '+label; }
  const mm=$('menuSlowmoSt'); if(mm)mm.textContent=on?('● activa · '+label):'○ desactivada';
  /* Botón de cámara lenta del despliegue de tiempo (#timeCluster):
     muestra SIEMPRE la velocidad activa como texto — la elegida
     (0,50× / 0,25×) o 1× cuando está desactivada (el X1 del ciclo)
     — y la clase .on marca que hay cámara lenta activa, para que
     panel, menú, tecla T y botonera nunca se desincronicen. */
  const tq=$('tSlowmo');
  if(tq){ tq.textContent=on?label:'1×'; tq.classList.toggle('on',on); tq.setAttribute('aria-pressed',on?'true':'false'); }
}
/* --- Presets de rendimiento / gráficos (menú ☰) ---------------------
   La lógica vive en 04-scene (GFX_PRESETS + applyGfxPreset: pixel
   ratio, sombras, distancia de dibujo, anisotropía de texturas y
   tasa de partículas). Acá solo se refleja el activo: marca
   «● activo» + resaltado .gfxOn en el botón del preset elegido.
   syncGfxUI lo llama applyGfxPreset tras cada cambio y el menú al
   abrirse (syncMarks), así nunca se desincroniza. */
function syncGfxUI(){
  document.querySelectorAll('[data-gfx-st]').forEach(s=>{ s.textContent=(s.dataset.gfxSt===gfxPreset)?'● activo':'○'; });
  document.querySelectorAll('[data-gfx]').forEach(b=>b.classList.toggle('gfxOn',b.dataset.gfx===gfxPreset));
}
syncGfxUI();
function setSlowmoScale(v){
  slowMo.scale=clamp(parseFloat(v)||1,0.05,1);
  syncSlowmoUI();
}
function setSlowmoActive(on){
  slowMo.active=!!on;
  car.asleep=false; car.restT=0; // wake the car so the change is visible at once
  syncSlowmoUI();
}
function toggleSlowmo(){ setSlowmoActive(!slowMo.active); }
wire('btnSlowmoToggle','onclick',()=>toggleSlowmo());
/* --- Botones de acción MULTITÁCTILES de la botonera ------------------
   bindTapBtn: acción al pointerdown (no al click) con Pointer
   Events y un conjunto de pointerIds PROPIO por botón. Es la
   corrección del «voy acelerando y no puedo apretar otro botón»:
   con click, el segundo dedo no siempre disparaba mientras otro
   toque estaba activo; con pointerdown por elemento, cada dedo es
   un puntero independiente y ningún botón bloquea a los demás —
   igual que los pedales (bindTouch en 12-input) y que los botones
   de mantener apretado de la grabadora (bindHoldBtn en 15-time).
   La acción se dispara una sola vez por contacto (cuando el
   conjunto pasa de vacío a ocupado) y el pointerdown se detiene
   (stopPropagation) para que ni el arrastre de cámara del canvas
   —que solo escucha al canvas— ni el cierre del menú se queden
   con el toque. Lo usan los botones que se tocan MANEJANDO:
   #tSlowmo (ciclo), #tResetRepair, #tTime, #tFullscreen (abajo) y
   #tPause (15-time). */
function bindTapBtn(id,fn){
  const el=$(id); if(!el)return;
  el.style.touchAction='none';
  const held=new Set();
  el.addEventListener('pointerdown',e=>{
    e.stopPropagation();
    const was=held.size;
    held.add(e.pointerId);
    try{el.setPointerCapture(e.pointerId);}catch(_){}
    if(was===0)fn();
  });
  const end=e=>{ held.delete(e.pointerId); };
  el.addEventListener('pointerup',end);
  el.addEventListener('pointercancel',end);
  el.addEventListener('lostpointercapture',end);
  el.addEventListener('contextmenu',e=>e.preventDefault());
}
/* --- Cámara lenta CÍCLICA del despliegue de tiempo ------------------
   El botón de cámara lenta de #timeCluster NO es un interruptor:
   cada toque alterna la velocidad en el ciclo 0,50× → 0,25× → 1×
   (X1 = desactivada, velocidad normal) → 0,50×… El botón muestra
   siempre la velocidad activa (syncSlowmoUI). Es el MISMO estado
   slowMo del panel Cámara lenta, el menú ☰ y la tecla T (que sigue
   siendo interruptor on/off con la última escala): si la escala
   actual viene del deslizador del panel y no está en el ciclo
   (0,10×, 0,75×…), el próximo toque entra al ciclo por 0,50×. */
const SLOWMO_CYCLE=[0.5,0.25,1];
function cycleSlowmo(){
  const cur=slowMo.active?slowMo.scale:1;
  let next=SLOWMO_CYCLE[0];
  for(let i=0;i<SLOWMO_CYCLE.length;i++){
    if(Math.abs(SLOWMO_CYCLE[i]-cur)<0.001){ next=SLOWMO_CYCLE[(i+1)%SLOWMO_CYCLE.length]; break; }
  }
  if(next>=1){ slowMo.scale=1; setSlowmoActive(false); }
  else{ setSlowmoScale(next); if(!slowMo.active)setSlowmoActive(true); }
  syncSlowmoUI();
}
bindTapBtn('tSlowmo',()=>cycleSlowmo());
/* Restaurar la posición con el vehículo YA reparado en un solo
   toque (repairVehicle + resetCar, que de por sí también repara y
   repone los conos; la llamada explícita garantiza la reparación
   aunque cambie ese detalle). */
bindTapBtn('tResetRepair',()=>{ if(typeof repairVehicle==='function')repairVehicle(); resetCar(); });
/* --- Botón de TIEMPO (reloj de arena SVG) y su ÓRBITA animada -------
   #tTime es el ÚNICO botón de tiempo de la botonera: reemplaza a
   los botones sueltos de la grabadora. Al presionarlo, los cuatro
   controles de #timeCluster (rebobinar · pausa/play · avanzar ·
   cámara lenta cíclica) ORBITAN a su alrededor: aparecen en arco
   sobre el reloj con la animación CSS de main.css (clase .timeOpen
   en #touchQuick: vuelo escalonado con rebote hasta su órbita), en
   la zona libre encima de la botonera — sin tapar el freno de
   mano, los pedales ni las direccionales —; al
   presionarlo de nuevo se pliegan hacia el reloj. DOBLE TOQUE
   sobre el reloj: pausa el juego y abre la órbita a la vez. El estado
   abierto vive solo en la clase y en aria-expanded/aria-hidden;
   los cuatro controles los cablea 15-time (mantener apretado /
   play) y cycleSlowmo (arriba). */
function setTimeCluster(open){
  const bar=$('touchQuick'), btn=$('tTime'), cl=$('timeCluster');
  if(bar)bar.classList.toggle('timeOpen',!!open);
  if(btn){ btn.classList.toggle('on',!!open); btn.setAttribute('aria-expanded',open?'true':'false'); }
  if(cl)cl.setAttribute('aria-hidden',open?'false':'true');
  /* SIN ARMADO DIFERIDO (corrección raíz del «rebobinar/avanzar
     no responde»): esta función ya NO arma los satélites con
     ningún temporizador. La versión anterior agregaba la clase
     .timeArmed con un setTimeout de 400 ms y los satélites solo
     capturaban toques con esa clase: en el teléfono, con el hilo
     principal cargado, el temporizador se postergaba — o el
     usuario cerraba y reabría antes — y los botones quedaban
     visibles pero sin recibir un solo toque. Ahora la captura
     la manda el CSS solo con .timeOpen (ver la nota en main.css)
     y el doble toque se protege por geometría: #tTime queda por
     encima (z-index) de los satélites mientras se solapan en el
     vuelo de despliegue. Abrir la órbita = satélites activos al
     instante; cerrarla = inertes al instante. */
}
/* Toque simple: abre/cierra la órbita, como siempre. DOBLE TOQUE
   (dos toques seguidos dentro de 450 ms): atajo que PAUSA y ABRE
   la órbita a la vez — queda el juego congelado con los controles
   de tiempo ya desplegados, listo para rebobinar. El segundo
   toque NO vuelve a alternar la órbita (la deja abierta sí o sí)
   y la pausa solo se ACTIVA: si el juego ya estaba pausado, el
   doble toque no lo despausa (toggleTimePause solo se llama en
   vivo). Tras un doble toque, la marca vuelve a −1e4:
   el tercer toque cuenta como simple y cierra la órbita. La
   marca arranca también en −1e4: el primer toque de la sesión
   nunca puede leerse como doble por cercano que esté al origen
   de performance.now(). La ventana era de 320 ms y en el
   teléfono quedaba corta para un doble toque real (bajar, subir
   y volver a bajar el dedo); además el segundo toque ni siquiera
   llegaba a este manejador mientras los satélites recién
   desplegados tapaban el botón — eso lo corrige el orden de
   pintado en main.css: #tTime va por encima (z-index:3) de los
   satélites, así el toque sobre la zona del reloj durante el
   vuelo de despliegue es del reloj y no del satélite apilado. */
let _tTimeLastTap=-1e4;
bindTapBtn('tTime',()=>{
  const now=performance.now();
  const isDouble=now-_tTimeLastTap<450;
  _tTimeLastTap=isDouble?-1e4:now;
  if(isDouble){
    if(typeof timeCtl!=='undefined'&&timeCtl.mode==='live'&&typeof toggleTimePause==='function')toggleTimePause();
    setTimeCluster(true);
    return;
  }
  const bar=$('touchQuick');
  setTimeCluster(!(bar&&bar.classList.contains('timeOpen')));
});
/* --- Cámara noclip (🎥, esquina superior junto a ⛶) ------------------
   setNoclip vive en 12-input (estado + vuelo); acá solo se refleja
   el estado en los dos botones (la esquina y el del panel
   Controles) y se cablean: la esquina con bindTapBtn (pointerdown
   multitáctil, usable manejando) y el panel con click, como los
   demás botones de panel. Al activarlo, la cámara hereda posición
   y mirada (sin salto); al desactivarlo, vuelve la persecución.
   MODO EXPLORACIÓN: con el noclip activo, el body lleva la clase
   .noclip-on — el CSS oculta TODOS los botones y paneles de la
   interfaz (solo queda el propio botón de noclip, para salir) y
   muestra el joystick analógico de vuelo (#ncPad); al desactivarlo, la
   clase se va y cada botón y panel vuelve EXACTAMENTE como
   estaba, porque el ocultado es solo CSS y ningún display inline
   se toca. */
function syncNoclipUI(){
  const on=(typeof noclip!=='undefined')&&noclip.on;
  document.body.classList.toggle('noclip-on',on);
  const pad=$('ncPad');
  if(pad){
    pad.setAttribute('aria-hidden',on?'false':'true');
    /* El pad se muestra TAMBIÉN por estilo en línea, no solo por
       la regla CSS de la clase .noclip-on: la visibilidad del
       joystick no puede depender de una única cadena (clase en el
       body → una regla al final de la hoja) — si esa regla no se
       aplica en el WebView del teléfono, el noclip se activa, la
       interfaz se oculta… y el joystick no aparece, que es lo que
       reportó el usuario. El estilo en línea manda sobre la hoja
       y garantiza el pad visible y usable al entrar, y oculto al
       salir, pase lo que pase con el CSS. */
    pad.style.display=on?'block':'none';
    pad.style.position='fixed'; pad.style.inset='0'; pad.style.zIndex='33'; pad.style.pointerEvents='none';
  }
  const b=$('tNoclip');
  if(b){ b.classList.toggle('on',on); b.setAttribute('aria-pressed',on?'true':'false'); b.title=on?'Cámara noclip: ACTIVA — tocá para volver a la de persecución':'Cámara noclip: volá libre por el mapa'; }
  const pb=$('btnNoclip');
  if(pb){ const lb=pb.querySelector('.lbl'); if(lb)lb.textContent=on?'Cámara noclip: ACTIVA — tocá para volver a persecución':'Cámara noclip: volá libre por el mapa'; }
}
bindTapBtn('tNoclip',()=>{ if(typeof setNoclip==='function')setNoclip(!noclip.on); });
wire('btnNoclip','onclick',()=>{ if(typeof setNoclip==='function')setNoclip(!noclip.on); });
syncNoclipUI();
/* --- Pantalla completa (esquina superior izquierda, #topLeft) -------
   El botón ⛶ vive en la esquina superior, junto al Menú — NO en la
   botonera inferior. Solo a pedido del usuario, con su toque: en
   móviles la API exige un gesto, así que NUNCA se intenta al
   cargar. Entrar: document.documentElement.requestFullscreen();
   salir: document.exitFullscreen(). El estado del botón NO lo
   decide el click sino el evento fullscreenchange (y su variante
   webkit), así también se sincroniza cuando se sale con el gesto /
   botón del sistema. Si el navegador no soporta la API (sin
   requestFullscreen en <html> o sin exitFullscreen), el botón se
   oculta y nada se rompe; cualquier rechazo de la promesa (sin
   gesto válido, iframe sin permiso, etc.) se traga en silencio y
   el botón queda en su estado real. */
function fsElement(){ return document.fullscreenElement||document.webkitFullscreenElement||null; }
function fsSupported(){
  const el=document.documentElement;
  return !!((el.requestFullscreen||el.webkitRequestFullscreen)&&(document.exitFullscreen||document.webkitExitFullscreen));
}
function syncFullscreenUI(){
  const btn=$('tFullscreen'); if(!btn)return;
  const on=!!fsElement();
  btn.classList.toggle('on',on);
  btn.setAttribute('aria-pressed',on?'true':'false');
  btn.title=on?'Salir de pantalla completa':'Entrar en pantalla completa';
}
/* Best-effort: fijar la orientación horizontal al entrar en
   pantalla completa. Detección de soporte + try/catch + catch
   silencioso: iOS y escritorio no lo soportan (o exigen estar ya
   en pantalla completa) y deben seguir funcionando igual. Sin
   dimensiones fijas de ningún teléfono: manda el viewport real. */
function fsLockLandscape(){
  try{
    const o=window.screen&&screen.orientation;
    if(o&&typeof o.lock==='function'){ const lp=o.lock('landscape'); if(lp&&typeof lp.catch==='function')lp.catch(()=>{}); }
  }catch(_){ /* sin soporte: seguir sin bloquear */ }
}
function fsUnlockOrientation(){
  try{
    const o=window.screen&&screen.orientation;
    if(o&&typeof o.unlock==='function')o.unlock();
  }catch(_){ /* sin soporte: nada que liberar */ }
}
function toggleFullscreen(){
  if(!fsSupported())return;
  try{
    if(fsElement()){
      const p=document.exitFullscreen?document.exitFullscreen():(document.webkitExitFullscreen?document.webkitExitFullscreen():null);
      if(p&&typeof p.catch==='function')p.catch(()=>{});
    }else{
      const el=document.documentElement;
      const p=el.requestFullscreen?el.requestFullscreen():(el.webkitRequestFullscreen?el.webkitRequestFullscreen():null);
      if(p&&typeof p.catch==='function')p.catch(()=>{});
      /* Una vez RESUELTA la entrada, intentar el bloqueo a
         horizontal (la API de orientación lo exige así en Chrome
         Android). Si la promesa no existe (webkit), se intenta
         igual y el fracaso es silencioso. */
      if(p&&typeof p.then==='function')p.then(()=>fsLockLandscape(),()=>{});
      else fsLockLandscape();
    }
  }catch(_){ /* sin soporte real: no hacer nada, sin errores */ }
  syncFullscreenUI();
}
{
  const fsBtn=$('tFullscreen');
  if(fsBtn){
    if(!fsSupported())fsBtn.style.display='none';
    else bindTapBtn('tFullscreen',()=>toggleFullscreen()); // pointerdown multitáctil: responde también con otro dedo en un pedal (el gesto vale como activación para la API)
  }
  /* Al entrar Y al salir de pantalla completa no basta con el
     botón: hay que re-distribuir controles y paneles a los
     extremos del viewport NUEVO. syncFullscreenUI solo cambiaba
     el botón y applyOrientation retornaba temprano si el flag
     landscape no cambiaba (entrar sin girar el teléfono), así que
     todo quedaba pegado al ancho del viewport vertical. Acá se
     fuerza el relayout (applyOrientation(true)) y se re-ejecuta a
     ~120 ms y ~450 ms porque el viewport se asienta de forma
     asíncrona tras la transición. Al salir se libera el bloqueo
     de orientación intentado al entrar. */
  const fsRelayout=()=>{
    syncFullscreenUI();
    applyOrientation(true);
    setTimeout(()=>applyOrientation(true),120);
    setTimeout(()=>applyOrientation(true),450);
    if(!fsElement())fsUnlockOrientation();
  };
  document.addEventListener('fullscreenchange',fsRelayout);
  document.addEventListener('webkitfullscreenchange',fsRelayout);
  syncFullscreenUI();
}
wire('slowmoRange','oninput',e=>setSlowmoScale(e.target.value));
document.querySelectorAll('.slowmoPreset').forEach(b=>{ b.onclick=()=>{ setSlowmoScale(b.dataset.scale); if(!slowMo.active)setSlowmoActive(true); }; });
syncSlowmoUI();
/* --- Gear lever wiring --- */
function setAutoLever(v){
  if(v==='R'&&(car._speedFwd||0)>1.5)return; // don't slam reverse at speed
  autoLever=v; syncShifter();
}
function setManualGear(g){
  const sf=car._speedFwd||0;
  if(g===-1&&sf>1.5)return;
  if(g>=1&&sf<-1.5)return;
  manualGear=g; syncShifter();
}
function setTransMode(m){
  if(m===transMode){syncShifter();return;}
  if(m==='manual'){ manualGear=car.gear===-1?-1:car.gear===0?0:clamp(car.gear,1,topGear()); }
  else { autoLever=manualGear===-1?'R':manualGear===0?'N':'D'; if(manualGear>=1)car.gear=manualGear; }
  transMode=m; syncShifter();
}
function shiftUp(){
  if(transMode==='manual'){setManualGear(Math.min(topGear(),manualGear+1));}
  else setAutoLever(autoLever==='R'?'N':'D');
}
function shiftDown(){
  if(transMode==='manual'){setManualGear(Math.max(-1,manualGear-1));}
  else setAutoLever(autoLever==='D'?'N':'R');
}
/* The gear lever UI left the vehicle panel (parameters only there now):
   the box is driven from the gauge's −/+ buttons and the M / E / Q keys.
   syncShifter only keeps the gauge's mode line up to date. */
let _shifterKey='';
function syncShifter(){
  const auto=transMode==='auto', eff=effectiveGear();
  const key=transMode+'|'+autoLever+'|'+manualGear+'|'+eff;
  if(key===_shifterKey)return;
  _shifterKey=key;
  const ml=$('modeLine'); if(ml)ml.textContent=auto?('AUTO · '+autoLever+(autoLever==='D'?eff:'')):('MANUAL · '+(manualGear===-1?'R':manualGear===0?'N':manualGear+'ª'));
  const tm=$('togTransMode'); if(tm){ tm.textContent=auto?'Automática':'Manual'; tm.classList.toggle('on',auto); }
}
wire('btnGShiftUp','onclick',()=>shiftUp());
wire('btnGShiftDown','onclick',()=>shiftDown());
wire('togTransMode','onclick',()=>setTransMode(transMode==='auto'?'manual':'auto'));
/* --- Draggable panels ------------------------------------------------
   EVERY floating panel can be moved: grab it by its title (the h2 of
   the telemetry / category panels, the grip line of Ayuda) or, for
   the headless plates (velocímetro, terreno, rendimiento), by any
   part that is not a control. Mouse and touch (pointer events).
   Positions live in panelPos — memory of this session only. */
const panelPos={};
function makeDraggable(el,handle){
  if(!el)return;
  const grab=handle||el;
  grab.classList.add('dragHandle');
  grab.addEventListener('pointerdown',e=>{
    if(e.target.closest&&e.target.closest('button,select,input,a,textarea'))return;
    const r=el.getBoundingClientRect();
    const drag={dx:e.clientX-r.left,dy:e.clientY-r.top,id:e.pointerId};
    el.classList.add('dragging');
    try{grab.setPointerCapture(e.pointerId);}catch(_){}
    const move=ev=>{
      if(ev.pointerId!==drag.id)return;
      const w=el.offsetWidth,h=el.offsetHeight;
      const nx=clamp(ev.clientX-drag.dx,4,Math.max(4,innerWidth-w-4));
      const ny=clamp(ev.clientY-drag.dy,4,Math.max(4,innerHeight-h-4));
      el.style.left=nx+'px'; el.style.top=ny+'px';
      el.style.right='auto'; el.style.bottom='auto';
      panelPos[el.id]={x:nx,y:ny};
    };
    const up=ev=>{
      if(ev.pointerId!==drag.id)return;
      el.classList.remove('dragging');
      grab.removeEventListener('pointermove',move);
      grab.removeEventListener('pointerup',up);
      grab.removeEventListener('pointercancel',up);
    };
    grab.addEventListener('pointermove',move);
    grab.addEventListener('pointerup',up);
    grab.addEventListener('pointercancel',up);
    e.preventDefault();
  });
}
{
  const tele=$('telemetry');
  makeDraggable(tele,tele?tele.querySelector('h2'):null);
  document.querySelectorAll('.catPanel').forEach(p=>makeDraggable(p,p.querySelector('h2')));
  makeDraggable($('help'),$('helpGrip'));
  makeDraggable($('gauge'));
  makeDraggable($('terrainBox'));
  makeDraggable($('perfBox'));
}
/* Default layout of the category panels: stacked in the right
   column (on narrow screens a second column opens on the left, and
   Controles sits bottom-left on wide screens) — until the user
   drags any of them somewhere else. */
function stackCatPanels(){
  const ids=['panelVehicle','panelTire','panelDrive','panelDiff','panelGearbox','panelControls','panelTime','panelSituations'];
  /* Modo horizontal (body.landscape, ver el bloque de orientación al
     final de este módulo): columnas más angostas (200 px, el ancho
     .catPanel de las reglas landscape en main.css), la derecha
     arranca bajo el velocímetro compacto (y=118) y hay segunda
     columna a la izquierda desde arriba — la pantalla es baja y
     ningún panel puede nacer pegado al borde inferior. Controles ya
     NO va fijo abajo a la izquierda: ahí están los pedales táctiles. */
  const land=document.body.classList.contains('landscape');
  const narrow=innerWidth<=760;
  const colW=land?200:(narrow?196:228);
  const edge=land?6:8;
  const cols=[{x:innerWidth-colW-edge,y:land?118:(narrow?182:232)}];
  if(narrow||land)cols.push({x:edge,y:land?48:58});
  let ci=0, y=cols[0].y;
  ids.forEach(id=>{
    const el=$(id); if(!el)return;
    if(el.style.display==='none')return; // hidden panels take no column space; they get stacked when opened from the ☰ menu
    if(panelPos[id]){ el.style.left=panelPos[id].x+'px'; el.style.top=panelPos[id].y+'px'; el.style.right='auto'; el.style.bottom='auto'; return; }
    if(id==='panelControls'&&!narrow&&!land){ el.style.left='8px'; el.style.top='auto'; el.style.right='auto'; el.style.bottom='8px'; return; }
    const h=el.offsetHeight;
    if(y+h>innerHeight-6&&ci<cols.length-1){ ci++; y=cols[ci].y; }
    el.style.left=Math.max(4,cols[ci].x)+'px'; el.style.top=y+'px';
    el.style.right='auto'; el.style.bottom='auto';
    y+=h+6;
  });
}
stackCatPanels();
/* Default panel visibility, enforced explicitly at startup (not
   left to whatever the markup/CSS happened to say): the ONLY
   panel visible is Rendimiento (perfBox, FPS). Everything else —
   Vehículo, Controles, Telemetría, Ayuda, Neumático, Tracción y
   ayudas, Diferenciales, Caja de cambios, Cámara lenta and
   Terreno actual — starts hidden and only opens from the
   ☰ dropdown. Every panel carries a × close button in its
   top-right corner (static in the markup; created here as a
   fallback if one is missing) that hides it again — the
   dropdown reopens it. */
const PANEL_IDS=['telemetry','help','panelVehicle','panelTire','panelDrive','panelDiff','panelGearbox','panelControls','panelSlowmo','panelTime','panelSituations','perfBox','terrainBox'];
{
  for(const id of ['telemetry','help','panelSlowmo','panelTime','panelSituations','terrainBox','panelTire','panelDrive','panelDiff','panelGearbox','panelVehicle','panelControls']){ const el=$(id); if(el)el.style.display='none'; }
  for(const id of ['perfBox']){ const el=$(id); if(el&&el.style.display==='none')el.style.display='block'; }
  const wireClose=(b,el)=>{
    if(b.dataset.wired)return;
    b.dataset.wired='1';
    b.addEventListener('pointerdown',e=>e.stopPropagation()); // never starts a panel drag
    b.addEventListener('click',e=>{ e.stopPropagation(); el.style.display='none'; });
  };
  for(const id of PANEL_IDS){
    const el=$(id); if(!el)continue;
    let b=el.querySelector('.panelClose');
    if(!b){
      b=document.createElement('button');
      b.className='panelClose'; b.type='button'; b.textContent='×';
      b.title='Cerrar panel'; b.setAttribute('aria-label','Cerrar panel');
      el.appendChild(b);
    }
    wireClose(b,el);
  }
}
/* Mostrar el panel TIEMPO · GRABADORA desde los atajos de
   escritorio (J / L / K / H en 12-input): si está oculto aparece
   en su columna, igual que al abrirlo desde el menú ☰; si ya se
   ve, el atajo NO lo toca — ni lo mueve, ni lo cierra (un atajo
   de tiempo nunca oculta el panel que acaba de pedir). */
function showTimePanel(){
  const el=$('panelTime'); if(!el)return;
  if(el.style.display==='none'||getComputedStyle(el).display==='none'){ el.style.display='block'; stackCatPanels(); }
}
/* Menu button (top-left): opens a dropdown whose entries show/hide
   the panels. The ONLY panel visible at load is the performance
   readout (Rendimiento / FPS); every other panel starts hidden
   and only appears when opened from here (and closes again with
   its × button). The ☰ marks (syncMarks / isShown) read the live
   display state, so they reflect this initial state as-is.
   Choosing an entry toggles its panel and closes the dropdown.
   The Sonido entry is a switch: it flips the master mute in
   place and keeps the dropdown open. */
{
  const drop=$('menuDrop'), btn=$('btnMenu');
  if(drop&&btn){
  const isShown=id=>{const el=$(id); return !!el&&el.style.display!=='none'&&getComputedStyle(el).display!=='none';};
  const syncMarks=()=>{ drop.querySelectorAll('[data-st]').forEach(s=>{ s.textContent=isShown(s.dataset.st)?'● visible':'○ oculto'; }); if(typeof syncMuteBtn==='function')syncMuteBtn(); if(typeof syncSlowmoUI==='function')syncSlowmoUI(); if(typeof syncGfxUI==='function')syncGfxUI(); };
  const setOpen=open=>{ drop.classList.toggle('open',open); btn.setAttribute('aria-expanded',open?'true':'false'); if(open)syncMarks(); };
  btn.onclick=e=>{ e.stopPropagation(); setOpen(!drop.classList.contains('open')); };
  drop.addEventListener('pointerdown',e=>e.stopPropagation());
  drop.querySelectorAll('[data-panel]').forEach(b=>{
    b.onclick=()=>{
      const el=$(b.dataset.panel); if(!el){ setOpen(false); return; }
      const show=!isShown(b.dataset.panel);
      el.style.display=show?'block':'none';
      if(show)stackCatPanels(); // place a freshly opened category panel in the column instead of on top of the others
      setOpen(false);
    };
  });
  $('menuDriver').onclick=()=>{
    if(noclip.on)setNoclip(false);setOrbit(false);camMode=camMode===3?0:3;
    updateCamBtn();setOpen(false);
  };
  const mm=$('menuMute');
  if(mm)mm.onclick=e=>{ e.stopPropagation(); if(typeof toggleAudioMute==='function')toggleAudioMute(); };
  const ms=$('menuSlowmo');
  if(ms)ms.onclick=e=>{ e.stopPropagation(); if(typeof toggleSlowmo==='function')toggleSlowmo(); syncMarks(); };
  // Cerramos el menú al elegir calidad: su fondo desenfocado se compone
  // sobre cada fotograma mientras está abierto, especialmente caro en móvil.
  drop.querySelectorAll('[data-gfx]').forEach(b=>{
    b.onclick=e=>{e.stopPropagation();setOpen(false);applyGfxPreset(b.dataset.gfx);};
  });
  document.addEventListener('pointerdown',()=>setOpen(false));
  document.addEventListener('keydown',e=>{ if(e.code==='Escape')setOpen(false); });
  }
}
wire('btnReset','onclick',()=>resetCar());
wire('btnClearRuts','onclick',()=>{for(let g=0;g<4;g++)markWholeLayer(g);churn.forEach((v,i)=>{if(v){churn[i]=0;dirtyCells.add(i);}});packed.fill(0);skid.fill(0);car.asleep=false;car.restT=0;deform.fill(0);for(let i=0;i<GRID_N*GRID_N;i++)dirtyCells.add(i);refreshDeformedVertices();PONDS.forEach(pd=>pd.reset());floodReset();slumpSet.clear();waterBodies.forEach(b=>{b.refresh(b.pond?b.pond.p.x:view.pos.x,b.pond?b.pond.p.z:b.z0+(b.nz-1)*b.dz/2,WORLD,null);b.upload(true);});});
function updateCamBtn(){const indicator=$('driverState');if(indicator)indicator.textContent=camMode===3&&!noclip.on?'● activa':'○ inactiva';const b=$('btnCam'); if(b){const lb=b.querySelector('.lbl'); if(lb)lb.textContent='Cámara: '+(CAMNAMES[camMode]||'conductor')+' (C)';}}
wire('btnCam','onclick',()=>{setOrbit(false);camMode=(camMode+1)%CAMNAMES.length;updateCamBtn();});
wire('btnOrbit','onclick',()=>setOrbit(!orbit.on));
const vehicleSelect=$('selVehicle');
if(vehicleSelect){vehicleSelect.replaceChildren();for(const [key,v] of Object.entries(VEHICLES))vehicleSelect.add(new Option(v.name+' · '+v.mass+' kg',key));vehicleSelect.value=specKey;}
/* Opciones que dependen de la ficha vigente (spec ya asignada):
   el Fórmula 1 es tracción trasera — se desconecta el 4×4 al
   elegirlo — y corre SOLO con sus slicks propios (305 delante /
   405 detrás, spec.tyreW): al elegirlo se impone su preset de
   neumático y el selector queda bloqueado; al salir del F1 se
   vuelve al all-terrain de siempre y el selector se libera. */
function applySpecOptions(){
  if(spec.drive&&opts.awd){ opts.awd=false; syncToggles(); }
  const selT=$('selTire');
  if(spec.fixedTire){ tire=TIRES[spec.fixedTire]; if(selT){ selT.value=spec.fixedTire; selT.disabled=true; } }
  else{ if(tire===TIRES.f1slick){ tire=TIRES.at; if(selT)selT.value='at'; } if(selT)selT.disabled=false; }
}
/* Reconstruye la malla del vehículo `key` EN EL SITIO: ficha, malla
   y ruedas nuevas, misma pose y mismo mundo. Lo usa el selector
   (cambio en caliente) y el DVR al cruzar un cambio de vehículo
   rebobinando o avanzando (dvrApplyDiscrete, 15-time). */
function rebuildVehicleMeshFor(key){
  specKey=key; spec=VEHICLES[key];
  scene.remove(vehMesh.grp); vehMesh=buildVehicleMesh(spec); applyRealModel(vehMesh,specKey); resetWheels(); applySpecOptions();
}
wire('selVehicle','onchange',e=>{
  /* El valor del selector se valida ANTES de tocar el estado: un
     change con un valor sin vehículo (en algunos WebView de Android
     el selector nativo puede entregar un valor transitorio vacío al
     abrir o cancelar el desplegable) dejaba spec=undefined, y con
     eso el bucle moría en cada fotograma leyendo spec.len
     (collectTyreSolids, 06) mientras el panel ya mostraba el
     vehículo nuevo y el lienzo quedaba congelado en el anterior —
     el juego «no arrancaba» y el coche visible no era el del panel.
     Sin vehículo válido no se cambia nada y el selector vuelve al
     vehículo actual: panel, spec y malla nunca se desincronizan. */
  const nextSpec=VEHICLES[e.target.value];
  if(!nextSpec){ e.target.value=specKey; return; }
  /* Cambio EN CALIENTE: el vehículo nuevo alterna al actual EN EL
     LUGAR, sin reiniciar nada — ni pose, ni terreno, ni agua, ni
     conos/restos, ni la historia del DVR (cada captura guarda su
     specKey y la historia se conserva, 15-time). Si el tiempo no
     está en vivo, primero se bifurca a vivo desde el instante
     visible (dvrPlayLive) y se pliega la órbita del panel TIEMPO,
     igual que al darle play en el pasado; después se reconstruye
     la malla y el vehículo nuevo arranca impecable
     (swapVehicleState, 09). Nada de resetCar(). */
  if(typeof timeCtl!=='undefined'&&timeCtl.mode!=='live'){
    if(typeof dvrPlayLive==='function')dvrPlayLive();
    if(typeof setTimeCluster==='function')setTimeCluster(false);
  }
  rebuildVehicleMeshFor(e.target.value);
  swapVehicleState();
});
wire('btnRepair','onclick',()=>{repairVehicle();resetCones();});
/* --- Panel SITUACIONES ------------------------------------------------
   Situaciones de prueba para los sistemas de daño. El panel lleva
   SOLO botones (sin descripciones) y cada botón se apoya en un
   sistema general que ya existe — nada de casos especiales por
   modo:
     · las rocas nacen con makeRock (06-damage): masa real por
       volumen × densidad del material elegido, entran en el registro BODIES
       y las resuelve el mismo solver unificado que todo lo demás;
       makeRock las apoya en el suelo, así que acá se REUBICA la
       malla en el punto de spawn y se le da velocidad/giro inicial:
       desde ese instante es una roca más del mundo.
     · las alturas de caída se miden desde el punto más alto del
       casco EN EL MUNDO en ese instante (sitTopY: las esquinas de
       la caja real de hullBox, 05, rotadas por la orientación
       actual), no desde una constante ni desde el techo local:
       derecho es el techo, volcado es el piso dado vuelta, y la
       roca cae siempre desde arriba del vehículo, esté como
       esté. Vale para el buggy, la SUV, la pickup, el F1 y
       cualquier modelo futuro.
     · «Motor muerto» aplica el daño por la vía general yieldPanel
       (hp por zona, abolladuras, piezas que se desprenden) y el
       pestillo checkEngineDeath hace el resto; «Perder una rueda»
       llama a loseWheel, el mismo desprendimiento que produce un
       golpe real contra una rueda.
     · «Caída» y «Vuelco» solo cambian la pose/velocidad del coche:
       el daño de aterrizaje (amortiguadores, panza, techo) lo
       calcula la física de siempre al tocar el suelo.
     · «Limpiar restos» retira solo lo que el panel spawneó: las
       rocas nacen marcadas (o.sit) y las piezas desprendidas por
       esos impactos heredan la marca en addDebris (06);
       clearSitRemains borra únicamente los cuerpos marcados, sin
       tocar las rocas/conos/señales del mundo ni el vehículo. */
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
// Misma masa y velocidad frente al poste; solo cambia la altura del blanco.
function testSignImpact(height){
  const f=V3(0,0,-1).applyQuaternion(car.quat);f.y=0;if(f.lengthSq()<0.01)f.set(0,0,-1);f.normalize();
  const at=car.pos.clone().addScaledVector(f,spec.len*0.5+4);
  const sign=makeSign('PRUEBA',at.x,at.z,Math.atan2(f.x,f.z),'#e6c98c');sign.sit=true;
  const origin=sign.mesh.position.clone().addScaledVector(f,-1.3);
  origin.y+=height+0.5*9.81*(1.3/5)**2;
  const stone=sitSpawnRock(0.13,origin,f.multiplyScalar(5),V3());stone.mesh.quaternion.identity();
}
// Repite punto de partida, velocidad y giro de las ruedas con el daño actual.
function testMudCrossing(){
  // La ribera húmeda desemboca en el vado. Salir fuera de los terraplenes de cemento.
  const river=RIVERS[0],z=river.z1+1.8;
  let x=-12;while(x<WORLD/2&&zoneAt(x,z)!=='wetmud')x+=1;
  const previous=car.pos.clone(),inverse=car.quat.clone().invert();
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
wire('sitLaguna','onclick',()=>{
  resetCar();const a=lagLine[0],b=lagLine[1];
  car.pos.set(a.x,groundHeight(a.x,a.z)+spec.radius+spec.travel+.15,a.z);
  car.quat.setFromAxisAngle(V3(0,1,0),Math.atan2(a.x-b.x,a.z-b.z));
  warm.clear();camPos.copy(car.pos);syncToggles();syncShifter();
});
wire('sitOval','onclick',()=>{
  resetCar();const x=(OVAL.left+OVAL.right)/2-24,z=OVAL.radius;
  car.pos.set(x,groundHeight(x,z)+spec.radius+spec.travel+.15,z);
  car.quat.setFromAxisAngle(V3(0,1,0),-Math.PI/2);
  warm.clear();syncToggles();syncShifter();
});
wire('sitRunway','onclick',()=>{
  resetCar();car.quat.setFromAxisAngle(V3(0,1,0),-Math.PI/2);
  car.pos.set(100,groundHeight(100,18)+spec.radius+spec.travel+.15,18);
  opts.low=false;transMode='auto';autoLever='D';warm.clear();syncToggles();syncShifter();
});
wire('sitMudCross','onclick',testMudCrossing);
wire('sitSignLow','onclick',()=>testSignImpact(0.25));
wire('sitSignHigh','onclick',()=>testSignImpact(1.85));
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
  if(!damageOn){ damageOn=true; const td=$('togDamage'); if(td){ td.classList.add('on'); td.textContent='Daño activado'; } }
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
wire('togDamage','onclick',e=>{damageOn=!damageOn;e.target.classList.toggle('on',damageOn);e.target.textContent=damageOn?'Daño activado':'Daño desactivado';});
wire('selDiff','onchange',e=>{opts.diff=e.target.value;car.asleep=false;e.target.blur();});
wire('selTire','onchange',e=>{ ensureSpec(); if(e.target.value==='f1slick'&&!spec.fixedTire)e.target.value='at'; tire=TIRES[e.target.value]||TIRES.at; scene.remove(vehMesh.grp); vehMesh=buildVehicleMesh(spec); applyRealModel(vehMesh,specKey);});
syncToggles(); updateCamBtn(); syncShifter();
/* --- Modo horizontal (landscape) -----------------------------------
   SÍ se puede detectar el giro, por tres vías redundantes:
   matchMedia('(orientation: landscape)') como señal principal,
   screen.orientation (change) y el evento orientationchange, con
   resize como respaldo para webviews donde alguna vía llega tarde.
   NO se usa screen.orientation.lock(): bloquear exige pantalla
   completa + gesto del usuario y no funciona en todos los
   navegadores móviles; este modo solo DETECTA el giro y adapta el
   layout (clase .landscape en <body>/<html>, reglas al final de
   main.css), y al volver a vertical la clase se quita y todo
   regresa a la disposición de siempre.
   La clase solo se aplica en contexto móvil (puntero grueso, o
   viewport bajo ≤560 px): un escritorio ancho también es
   "landscape" para matchMedia y NO debe cambiar su layout.
   Al cambiar de orientación: se re-apilan los paneles de categoría
   (stackCatPanels ya sabe de landscape), las posiciones arrastradas
   por el usuario (panelPos) se re-encuadran dentro del viewport
   nuevo para que ningún panel quede fuera de pantalla, y se
   despacha un resize para que cámara/render (14-main) tomen el
   tamaño nuevo aun en webviews que no lo disparan al girar. */
const _landMQ=(typeof matchMedia==='function')?matchMedia('(orientation: landscape)'):null;
const _coarseMQ=(typeof matchMedia==='function')?matchMedia('(pointer: coarse)'):null;
let _isLandscape=null;
function applyOrientation(force){
  let land;
  if(_landMQ)land=_landMQ.matches;
  else if(window.screen&&screen.orientation&&typeof screen.orientation.angle==='number')land=Math.abs(screen.orientation.angle)===90;
  else land=innerWidth>innerHeight;
  const mobileCtx=(_coarseMQ&&_coarseMQ.matches)||innerHeight<=560;
  land=!!land&&mobileCtx;
  /* force===true salta el retorno temprano: re-encuadra panelPos en
     el viewport ACTUAL, re-apila los paneles y despacha resize
     aunque el flag landscape no haya cambiado. Lo usa el cambio a
     pantalla completa (entrar/salir SIN girar el teléfono dejaba
     controles y paneles pegados al ancho del viewport vertical).
     La comparación es estricta porque varios listeners pasan el
     EVENTO como primer argumento (resize, change del MQ) y eso no
     debe contar como forzado. Sin argumento, comportamiento de
     siempre. */
  if(force!==true&&land===_isLandscape)return;
  _isLandscape=land;
  document.body.classList.toggle('landscape',land);
  document.documentElement.classList.toggle('landscape',land);
  for(const id in panelPos){
    const el=$(id); if(!el)continue;
    const w=el.offsetWidth||200, h=el.offsetHeight||80;
    panelPos[id].x=clamp(panelPos[id].x,4,Math.max(4,innerWidth-w-4));
    panelPos[id].y=clamp(panelPos[id].y,4,Math.max(4,innerHeight-h-4));
  }
  stackCatPanels();
  window.dispatchEvent(new Event('resize'));
}
if(_landMQ){ if(_landMQ.addEventListener)_landMQ.addEventListener('change',applyOrientation); else if(_landMQ.addListener)_landMQ.addListener(applyOrientation); }
if(window.screen&&screen.orientation&&screen.orientation.addEventListener)screen.orientation.addEventListener('change',applyOrientation);
window.addEventListener('orientationchange',()=>setTimeout(applyOrientation,60));
window.addEventListener('resize',applyOrientation);
applyOrientation();
/* Wheel telemetry DOM */
const wheelTele=$('wheelTele');
const wheelNames=['DELANTERA IZQ.','DELANTERA DER.','TRASERA IZQ.','TRASERA DER.'];
if(wheelTele)wheelTele.innerHTML=wheelNames.map((n,i)=>`
 <div class="wheelRow"><b>${['FL','FR','RL','RR'][i]}<small id="wm${i}" style="display:block;color:#c9a06a;font-weight:400"></small></b>
 <span>carga <b id="wl${i}">0</b> N<div class="bar susp"><i id="ws${i}"></i></div></span>
 <span>patina <b id="wp${i}">0</b>%<div class="bar slip"><i id="wsl${i}"></i></div></span>
 <span>hunde <b id="wh${i}">0</b> cm<div class="bar sink"><i id="wsi${i}"></i></div></span></div>`).join('');

