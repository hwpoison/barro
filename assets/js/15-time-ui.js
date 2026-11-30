/* ======== 15 · CONTROLES DE TIEMPO — reloj, indicadores y botones ======== */
'use strict';

/* ARENA DEL RELOJ (#tTime): la arena de arriba ES el presupuesto -
   se vacia a medida que se retrocede y se llena al avanzar (con
   el adelantar o al reanudar en vivo, que vuelve al presente). La
   llama syncTimeUI en cada invocacion - dvrScrub la invoca en cada
   cuadro durante el recorrido, asi la animacion es continua - y
   recalcula los poligonos de arena del SVG con la fraccion viva:
   arriba, un triangulo que se achica hacia el cuello; abajo, el
   monton que crece desde la base. Vacio del todo: clase .hgEmpty
   en el boton (borde de aviso en main.css) y el titulo lo dice. */
let _hgTitleKey='';
/* La MISMA arena se dibuja en dos relojes: el del botón móvil
   #tTime (hgSandTop/hgSandBot) y el del título del panel
   TIEMPO · GRABADORA (hgSandTopP/hgSandBotP, ids propios para no
   duplicar los del botón). _hgSand aplica la fracción viva a un
   par de polígonos; el aviso de reloj vacío (.hgEmpty y el
   título) sigue siendo solo del botón móvil. */
function _hgSand(top,bot,frac){
  if(!top||!bot)return;
  if(frac<=0.005){ top.style.display='none'; }
  else{
    top.style.display='';
    const y=11.4-8.6*frac, hw=3.05*frac;
    top.setAttribute('points',(12-hw).toFixed(2)+','+y.toFixed(2)+' '+(12+hw).toFixed(2)+','+y.toFixed(2)+' 12,11.4');
  }
  const fb=1-frac;
  if(fb<=0.005){ bot.style.display='none'; }
  else{
    bot.style.display='';
    const yb=20.9-8.2*fb, hwb=Math.max(0,(yb-12)*0.36);
    bot.setAttribute('points',(12-hwb).toFixed(2)+','+yb.toFixed(2)+' '+(12+hwb).toFixed(2)+','+yb.toFixed(2)+' 15.1,20.9 8.9,20.9');
  }
}
function updateHourglass(){
  const frac=timeRewindFrac();
  _hgSand($('hgSandTop'),$('hgSandBot'),frac);
  _hgSand($('hgSandTopP'),$('hgSandBotP'),frac);
  const btn=$('tTime');
  if(btn){
    btn.classList.toggle('hgEmpty',frac<=0.005);
    const key=String(Math.round(timeOffset()*10));
    if(key!==_hgTitleKey){ _hgTitleKey=key; btn.title='Tiempo: los controles orbitan alrededor de este boton - retroceso disponible: '+(frac*DVR_REWIND_SEC).toFixed(1).replace('.',',')+' s de '+DVR_REWIND_SEC+' s'; }
  }
}
/* ---------------- UI ---------------- */
const fmtSeg=v=>v.toFixed(1).replace('.',',')+' s';
let _timeUiKey='';
function syncTimeUI(){
  const mode=timeCtl.mode, head=timeHead(), cur=timeCtl.cursor;
  updateHourglass(); // la arena refleja el presupuesto vivo en CADA llamada, tambien entre cambios de clave (dvrScrub llama por cuadro durante el recorrido)
  const off=timeOffset(), atPresent=cur>=head, hasPast=timeCtl.playPos>timeMinPosF()+1e-4&&dvr.frames.length>1;
  const key=mode+'|'+cur+'|'+head+'|'+off.toFixed(1)+'|'+(dvr.frames.length?dvr.frames[dvr.frames.length-1].t.toFixed(0):'');
  if(key===_timeUiKey)return;
  _timeUiKey=key;
  const rec=dvr.frames.length>1?dvr.frames[head].t-dvr.frames[0].t:0;
  let line='';
  const holdRate=(mode==='rewind'&&timeCtl.holdDir===-1)||(mode==='forward'&&timeCtl.holdDir===1)?scrubRate():1;
  const rateTxt=holdRate>1.02?(' · ×'+holdRate.toFixed(1).replace('.',',')):'';
  if(mode==='paused')line=atPresent?'Pausa':'En el pasado · −'+fmtSeg(off);
  else if(mode==='rewind')line='Rebobinando'+rateTxt+' · −'+fmtSeg(off);
  else if(mode==='forward')line='Volviendo al presente'+rateTxt+' · −'+fmtSeg(off);
  const hud=$('timeLine');
  /* El texto va al span #timeLineTxt: el #timeLine lleva el icono
     de pausa SVG dibujado (como los demás botones, nada de emoji)
     y un textContent sobre el contenedor lo borraría. */
  if(hud){ hud.style.display=line?'block':'none'; const tx=$('timeLineTxt'); if(tx)tx.textContent=line; else if(line)hud.textContent=line; }
  const st=$('timeState');
  if(st)st.textContent=mode==='live'?('● En vivo · grabando ('+fmtSeg(Math.max(0,rec))+' de historia)')
    :mode==='paused'?(atPresent?'Pausa en el presente':'Pausa en el pasado · −'+fmtSeg(off)+' del presente · play reanuda EN VIVO desde ahí y sobrescribe el futuro grabado')
    :mode==='rewind'?('Rebobinando · −'+fmtSeg(off))
    :('Volviendo al presente · −'+fmtSeg(off));
  const setBtn=(id,on,dis,pressed)=>{
    const b=$(id); if(!b)return;
    b.classList.toggle('on',!!on);
    b.classList.toggle('dis',!!dis);
    b.setAttribute('aria-pressed',on?'true':'false');
    if(dis)b.setAttribute('aria-disabled','true'); else b.removeAttribute('aria-disabled');
  };
  setBtn('tPause',mode==='paused',false);
  setBtn('btnTimePause',mode==='paused',false);
  setBtn('tRew',mode==='rewind',!hasPast&&mode!=='rewind');
  setBtn('btnTimeRew',mode==='rewind',!hasPast&&mode!=='rewind');
  setBtn('tFwd',mode==='forward',atPresent);
  setBtn('btnTimeFwd',mode==='forward',atPresent);
  /* Los botones de pausa/play llevan ICONOS SVG (pausa/play), no
     texto: la clase .on que setBtn ya puso (pausado = .on) es la
     que muestra el icono de play y oculta el de pausa vía CSS, y
     en el botón del panel solo cambia la etiqueta de texto. Nada
     de textContent sobre el botón: borraría los SVG. */
  const pb2=$('btnTimePause'); if(pb2){ const lb=pb2.querySelector('.lbl'); if(lb)lb.textContent=(mode==='paused'?'Reanudar':'Pausa'); }
}
/* --- Cableado de los controles ------------------------------------
   Pausa/Play de la botonera: bindTapBtn (13-ui) — pointerdown
   multitáctil, responde con otro dedo en un pedal. El del panel
   queda con click, como los demás controles de panel.
   Rebobinar/Avanzar: bindHoldBtn — MANTENER APRETADO con Pointer
   Events y pointerId propio (toque largo en el móvil y mouse en
   escritorio por el mismo camino): pointerdown arranca el
   recorrido, pointerup/cancel/captura perdida lo frena y pausa
   en el punto exacto. Cada botón guarda si SU contacto llegó a
   poner el modo en marcha (live): soltar un botón que no arrancó
   nada nunca pausa un play en curso. La captura de puntero es
   por botón y por dedo, así el dedo que mantiene ⏪ no interfiere
   con el que acelera ni con el que toca ⏸. */
if(typeof bindTapBtn==='function')bindTapBtn('tPause',()=>toggleTimePause());
else wire('tPause','onclick',()=>toggleTimePause());
wire('btnTimePause','onclick',()=>toggleTimePause());
function bindHoldBtn(id,dir,start){
  const el=$(id); if(!el)return;
  el.style.touchAction='none';
  let pid=null, live=false;
  el.addEventListener('pointerdown',e=>{
    e.preventDefault(); e.stopPropagation();
    if(pid!==null)return;
    pid=e.pointerId;
    try{el.setPointerCapture(pid);}catch(_){}
    start();
    live=(timeCtl.mode===dir);
  });
  const end=e=>{
    if(pid===null||e.pointerId!==pid)return;
    pid=null;
    if(live)stopTimeScrub(dir);
    live=false;
  };
  el.addEventListener('pointerup',end);
  el.addEventListener('pointercancel',end);
  el.addEventListener('lostpointercapture',end);
  el.addEventListener('contextmenu',e=>e.preventDefault());
}
bindHoldBtn('tRew','rewind',startTimeRew);
bindHoldBtn('btnTimeRew','rewind',startTimeRew);
bindHoldBtn('tFwd','forward',startTimeFwd);
bindHoldBtn('btnTimeFwd','forward',startTimeFwd);
syncTimeUI();
