'use strict';
/* ======== 10-MIXER-LIVE · EL JUEGO CONSULTA LA BASE DEL MIXER ========
   Pedido de Guille (2026-11-30): «hago cambios por el mixer, se
   guarda en tu servidor, con una orden, tu simplemente colocas el
   banco del mixer en el juego y listo, no intervienes codigo ni
   nada, hay una especie de base de datos que consulta el juego» +
   «probá que el juego lea el mixer en vivo».

   EL MECANISMO (v127). El juego consulta UNA base de datos del
   mixer: el archivo `assets/mixer/mixer-db.json`, generado desde
   el servidor del Banco de sonidos (sus acciones getSelections +
   getMixes: selecciones con comportamiento, recorte, loop,
   volumen y nota, más la cola de mezclas con su primaria). Al
   arrancar, este módulo lo lee por fetch (mismo origen, sin
   depender de ningún servidor externo en el teléfono) y APLICA
   los datos sobre el motor de efectos (10-sfx) EN VIVO, sin
   tocar código:

   - VOLUMEN por sonido: el volumen guardado de cada selección
     multiplica la ganancia de su entrada del catálogo (disparos
     vía sfxPlay, loops vía sfxLoopSet, voces de derrape).
   - ALTAS Y BAJAS: una entrada del catálogo cuyo Freesound id YA
     NO está entre las selecciones del banco queda DESACTIVADA
     (no suena; los llamadores caen a sus respaldos de siempre).
     Con la base actual eso apaga tres sonidos que Guille ya
     había retirado del banco y el juego todavía reproducía:
     el derrape fs-481668 y los vientos fs-438869 / fs-438866.
   - MEZCLA PRIMARIA (si la cola del compositor tiene alguna):
     sus capas mandan sobre el derrape y la rodadura — qué
     sonidos de cada capa suenan y cuáles no, el volumen de cada
     uno y el volumen maestro por capa (skidVol / rollVol).
   - Una selección cuyo archivo TODAVÍA no vive en el juego no
     puede sonar (el audio no viaja en la base, solo los datos):
     el panel la lista como «sin archivo en el juego» y hace
     falta el pack de audio de siempre para esa única parte.

   INTEGRAR UNA MEZCLA NUEVA = reemplazar mixer-db.json. Ningún
   módulo JS se toca: esa es la «orden» de Guille hecha mecanismo.

   PRUEBA EN VIVO, sin recompilar nada (panel «Mixer en vivo»,
   menú ☰):
   - «Cargar JSON del mixer…»: toma el JSON exportado desde el
     banco (o un mixer-db.json nuevo) y lo aplica en la sesión.
   - «Probar endpoint…»: intenta leer la base DIRECTO desde una
     URL en el momento (POST {action:'getSelections'} como hace
     el cliente del banco, con GET de respaldo). El resultado —
     éxito o el motivo exacto del fallo — queda en el panel.
     Hoy el servidor del banco no expone una URL pública que el
     navegador pueda consultar (el banco no está compartido y
     sus acciones exigen la sesión de la plataforma), así que la
     vía que funciona es la base en archivo; la prueba lo
     demuestra en pantalla en vez de prometerlo.
   - «Restaurar banco integrado»: vuelve al comportamiento
     cocido en el código (v126), sin los datos del mixer.

   SEGURIDAD DE LA LECTURA: una base vacía, corrupta o inalcanzable
   NUNCA deja al juego sin sonidos — se conserva el banco
   integrado y el panel dice por qué. Nada se guarda en el
   dispositivo: los datos viven en el archivo de base (o en la
   sesión, si se cargan a mano) y se releen en cada arranque.

   EVENTOS CONECTADOS AL MIXER (v131). Pedido de Guille:
   «conectá los eventos de sonido del juego al mixer, y del
   mixer poder manipularlos». Hasta la v130 el juego leía de
   cada selección solo su volumen: el EVENTO (behavior) que el
   mixer le asignaba a un sonido no tenía ningún efecto — mover
   un sonido de un evento a otro en el mixer no cambiaba nada
   en el juego, y no había forma de apagar un evento entero.
   Ahora mixerApply construye además el mapa EVENTO → sonidos
   (mixerBehaviorIds) a partir del behavior de cada selección, y:

   - ENCENDER / APAGAR: una selección con on:false queda
     desactivada («apagado en el mixer»), y apagar un EVENTO en
     el mixer es apagar sus selecciones — el interruptor del
     grupo en la página del mixer hace exactamente eso.
   - REASIGNAR: los disparos (sfxPlay), los pools de variantes
     (impactos, salpicaduras, raspados…), los loops de rodadura
     y ambiente (sfxLoopSet / sfxLoopPoolSet) y la rotación del
     derrape resuelven sus sonidos POR EVENTO contra ese mapa:
     si un sonido se movió a otro evento, suena en el nuevo y
     deja de sonar en el viejo; un evento sin sonidos asignados
     queda mudo. Las capas de motor con archivo del banco
     (ralentí SUV / camión / buggy) multiplican su ganancia por
     la de su selección, así que su volumen y su interruptor
     también mandan desde el mixer.
   - Todo llega en vivo por el BroadcastChannel de siempre o
     por la base en archivo al arrancar: sin recompilar ni
     recargar. Sin datos del mixer (modo integrado) el mapa no
     existe y cada evento suena con el catálogo cocido, igual
     que siempre. */
const MIXER_DB_URL='assets/mixer/mixer-db.json';
const mixerLive={
  mode:'integrado',        // 'integrado' | 'vivo'
  source:null,             // de dónde salieron los datos aplicados
  exportedAt:null,         // sello de exportación de la base leída
  loadedAt:null,           // cuándo se aplicó en esta sesión
  nSel:0,                  // selecciones leídas
  gain:{},                 // fs -> multiplicador de ganancia (volumen del mixer)
  off:{},                  // fs -> motivo (no elegido / apagado en su capa)
  missing:[],              // selecciones sin archivo en el juego [{fs,behavior}]
  primaryMix:null,         // mezcla primaria aplicada (o null)
  layerGain:{skid:1,roll:1},
  behaviorIds:null,        // evento (behavior) -> [ids del catálogo] según el mixer
  log:[],                  // bitácora de lecturas y pruebas (para el panel)
};
function mixerLog(msg){
  mixerLive.log.unshift(msg);
  if(mixerLive.log.length>6)mixerLive.log.pop();
  mixerLiveRender();
}
/* Ganancia que el mixer asigna a una entrada del catálogo
   (10-sfx la consulta en cada disparo, loop y voz de derrape):
   1 = banco integrado (sin datos del mixer); 0 = desactivada. */
function mixerEntryGain(entry){
  if(!entry||mixerLive.mode!=='vivo')return 1;
  if(mixerLive.off[entry.fs])return 0;
  const g=mixerLive.gain[entry.fs];
  return (typeof g==='number'&&isFinite(g))?g:1;
}
function mixerLayerGain(layer){
  if(mixerLive.mode!=='vivo')return 1;
  return mixerLive.layerGain[layer]||1;
}
/* Eventos conectados (v131): los ids del catálogo que el mixer
   tiene asignados HOY a un evento (el behavior de las
   selecciones), en el orden del catálogo. Devuelve null sin
   datos del mixer (modo integrado: manda el catálogo cocido) y
   un arreglo — posiblemente vacío — con datos: un evento sin
   sonidos asignados en el mixer queda mudo en el juego. */
function mixerBehaviorIds(behavior){
  if(mixerLive.mode!=='vivo'||!mixerLive.behaviorIds)return null;
  return mixerLive.behaviorIds[behavior]||[];
}
/* Normaliza lo que venga: el mixer-db.json propio
   ({selections, mixes, primaryMix}), la respuesta de las
   acciones del banco ({selections} / {data:{selections}} /
   {result:{...}}) o el JSON que exporta el banco (un arreglo
   pelado de selecciones). Devuelve null si no hay selecciones
   utilizables. */
function mixerNormalize(data){
  if(!data||typeof data!=='object')return null;
  if(Array.isArray(data))return {selections:data,mixes:[],primaryMix:null,exportedAt:null};
  const root=data.selections?data:(data.data&&data.data.selections?data.data:(data.result&&data.result.selections?data.result:null));
  if(!root||!Array.isArray(root.selections))return null;
  const mixes=Array.isArray(root.mixes)?root.mixes:(Array.isArray(data.mixes)?data.mixes:[]);
  let primary=root.primaryMix||data.primaryMix||null;
  if(!primary&&mixes.length)primary=mixes.find(m=>m&&m.isPrimary)||null;
  return {selections:root.selections,mixes,primaryMix:primary,exportedAt:root.exportedAt||data.exportedAt||null};
}
/* Aplica unos datos del mixer sobre el motor de efectos.
   Devuelve true si se aplicaron; si los datos no sirven, no
   toca nada y devuelve false (el banco integrado sigue). */
function mixerApply(data,sourceLabel){
  const norm=mixerNormalize(data);
  if(!norm)return false;
  const sels=norm.selections.filter(s=>s&&typeof s.freesoundId==='number');
  if(!sels.length)return false; // una base vacía jamás apaga el juego entero
  const gain={}, selFs={}, explicitOff={};
  for(const s of sels){
    selFs[s.freesoundId]=s;
    const v=typeof s.volume==='number'?s.volume:100;
    gain[s.freesoundId]=clamp(v,0,150)/100;
    if(s.on===false)explicitOff[s.freesoundId]=1; // interruptor del mixer (v131)
  }
  const off={}, missing=[];
  const catFs={};
  if(typeof SFX_CATALOG!=='undefined')for(const e of SFX_CATALOG)catFs[e.fs]=e;
  for(const fs in catFs){
    const e=catFs[fs];
    if(e.kind==='engine')continue; // las capas de motor se cargan por la ficha del vehículo, no por este motor
    if(!selFs[fs])off[fs]='ya no está elegido en el banco';
  }
  /* Mapa EVENTO → sonidos (v131): para cada entrada del
     catálogo, el evento que manda es el behavior de SU
     selección en el mixer, no el cocido en el catálogo. Una
     selección sin evento (behavior vacío) no suena en ningún
     evento; una entrada sin selección tampoco (ya está en off). */
  const behaviorIds={};
  if(typeof SFX_CATALOG!=='undefined')for(const e of SFX_CATALOG){
    const s=selFs[e.fs];
    if(!s)continue;
    const b=typeof s.behavior==='string'?s.behavior:'';
    if(!b)continue;
    (behaviorIds[b]||(behaviorIds[b]=[])).push(e.id);
  }
  for(const s of sels)if(!catFs[s.freesoundId])missing.push({fs:s.freesoundId,behavior:s.behavior||''});
  /* Mezcla primaria: sus capas pisan la selección general —
     un sonido apagado en su capa no suena, y cada sonido suma
     su volumen propio; los volúmenes maestros por capa quedan
     en layerGain para la ley de derrape/rodadura de 10-sfx. */
  const layerGain={skid:1,roll:1};
  const pm=norm.primaryMix;
  if(pm){
    const applyLayer=(list,key)=>{
      if(!Array.isArray(list))return;
      for(const it of list){
        if(!it||typeof it.freesoundId!=='number')continue;
        if(it.on===false)off[it.freesoundId]='apagado en su capa de la mezcla primaria';
        else{
          delete off[it.freesoundId];
          const v=typeof it.volume==='number'?it.volume:100;
          gain[it.freesoundId]=(gain[it.freesoundId]??1)*(clamp(v,0,100)/100);
        }
      }
      if(key==='skid'&&typeof pm.skidVol==='number')layerGain.skid=clamp(pm.skidVol,0,100)/100;
      if(key==='roll'&&typeof pm.rollVol==='number')layerGain.roll=clamp(pm.rollVol,0,100)/100;
    };
    applyLayer(pm.skidSounds,'skid');
    applyLayer(pm.rollSounds,'roll');
  }
  /* El interruptor de cada selección manda último (v131):
     «No suena» en el mixer apaga el sonido aunque una capa de
     la mezcla primaria lo tuviera encendido. */
  for(const fs in explicitOff)off[fs]='apagado en el mixer';
  mixerLive.mode='vivo';
  mixerLive.source=sourceLabel;
  mixerLive.exportedAt=norm.exportedAt;
  mixerLive.loadedAt=new Date();
  mixerLive.nSel=sels.length;
  mixerLive.gain=gain;
  mixerLive.off=off;
  mixerLive.missing=missing;
  mixerLive.primaryMix=pm||null;
  mixerLive.layerGain=layerGain;
  mixerLive.behaviorIds=behaviorIds;
  mixerLiveRender();
  return true;
}
function mixerRestoreIntegrated(){
  mixerLive.mode='integrado';
  mixerLive.source=null;
  mixerLive.exportedAt=null;
  mixerLive.loadedAt=null;
  mixerLive.nSel=0;
  mixerLive.gain={};
  mixerLive.off={};
  mixerLive.missing=[];
  mixerLive.primaryMix=null;
  mixerLive.layerGain={skid:1,roll:1};
  mixerLive.behaviorIds=null;
  mixerLiveRender();
}
/* Fetch con tiempo límite: una red lenta o bloqueada (la VPN de
   Guille) no puede colgar el arranque del juego. */
function mixerFetch(url,opts,timeoutMs){
  const ctl=(typeof AbortController!=='undefined')?new AbortController():null;
  const timer=ctl?setTimeout(()=>ctl.abort(),timeoutMs||8000):null;
  const o=Object.assign({},opts||{});
  if(ctl)o.signal=ctl.signal;
  o.cache='no-store';
  return fetch(url,o).then(r=>{ if(timer)clearTimeout(timer); return r; },
    err=>{ if(timer)clearTimeout(timer); throw err; });
}
/* Lectura de la base en archivo: la consulta de cada arranque. */
function mixerLoadFromDb(){
  return mixerFetch(MIXER_DB_URL,null,8000)
    .then(r=>{ if(!r.ok)throw new Error('HTTP '+r.status); return r.json(); })
    .then(data=>{
      if(mixerApply(data,'base del mixer · '+MIXER_DB_URL))mixerLog('Base leída al arrancar: '+mixerLive.nSel+' selecciones aplicadas desde '+MIXER_DB_URL+'.');
      else mixerLog('La base '+MIXER_DB_URL+' no trajo selecciones utilizables; sigue el banco integrado.');
    })
    .catch(err=>{ mixerLog('Sin base del mixer ('+((err&&err.name==='AbortError')?'tiempo agotado':(err&&err.message)||'red')+'); sigue el banco integrado.'); });
}
/* Prueba de lectura EN VIVO desde una URL: primero como habla el
   cliente del banco (POST {action, args} a su endpoint de
   acciones) y, si eso no devuelve datos, con un GET simple por
   si la URL ya es el JSON. El resultado queda en el panel. */
function mixerProbeEndpoint(url){
  url=(url||'').trim();
  if(!url){ mixerLog('Pegá primero la URL a probar.'); return; }
  mixerLog('Consultando '+url+' …');
  const tryParse=(data,via)=>{
    if(mixerApply(data,'endpoint en vivo · '+url)){ mixerLog('¡Leyó el mixer en vivo! Datos aplicados desde '+url+' ('+via+').'); return true; }
    return false;
  };
  mixerFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'getSelections',args:{}})},8000)
    .then(r=>r.json().catch(()=>null))
    .then(data=>{
      if(data&&tryParse(data,'POST getSelections'))return;
      return mixerFetch(url,null,8000)
        .then(r=>{ if(!r.ok)throw new Error('HTTP '+r.status); return r.json(); })
        .then(d2=>{ if(!tryParse(d2,'GET'))mixerLog('El endpoint respondió, pero sin selecciones del mixer utilizables. Sigue la base actual.'); });
    })
    .catch(err=>{ mixerLog('No se pudo leer el endpoint ('+((err&&err.name==='AbortError')?'tiempo agotado':(err&&err.message)||'red/CORS')+'). El servidor del banco no expone hoy una URL pública consultable desde el navegador; la base en archivo sigue aplicada.'); });
}
/* ============ PANEL «MIXER EN VIVO» (menú ☰) ============ */
function mixerFmtDate(iso){
  if(!iso)return '—';
  const d=new Date(iso);
  return isNaN(d)?String(iso):d.toLocaleString('es',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
}
function mixerLiveRender(){
  const el=document.getElementById('mixerLiveReadout');
  if(!el)return;
  const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
  let h='';
  if(mixerLive.mode==='vivo'){
    const offList=Object.keys(mixerLive.off).map(fs=>{
      const e=(typeof SFX_CATALOG!=='undefined')?SFX_CATALOG.find(x=>x.fs===+fs):null;
      return 'fs-'+fs+(e?' · '+e.behavior:'');
    });
    h+='<div class="impHead"><b>● EN VIVO — el juego suena según el mixer</b></div>'
      +'<div class="impNums">Fuente: <b>'+esc(mixerLive.source||'')+'</b><br>'
      +'Base exportada: <b>'+mixerFmtDate(mixerLive.exportedAt)+'</b> · aplicada: <b>'+mixerFmtDate(mixerLive.loadedAt&&mixerLive.loadedAt.toISOString())+'</b><br>'
      +'Selecciones leídas: <b>'+mixerLive.nSel+'</b> · eventos conectados: <b>'+(mixerLive.behaviorIds?Object.keys(mixerLive.behaviorIds).length:0)+'</b> · desactivados por el banco: <b>'+offList.length+'</b>'
      +(offList.length?'<br><span style="color:#bdb49e">'+offList.map(esc).join(' · ')+'</span>':'')
      +'</div>'
      +(mixerLive.primaryMix
        ?'<div class="impNums" style="margin-top:6px">Mezcla primaria: <b>'+esc(mixerLive.primaryMix.name||'Sin nombre')+'</b> · deslizamiento '+mixerLive.primaryMix.slipPct+'% · '+mixerLive.primaryMix.speed+' km/h · '+esc(mixerLive.primaryMix.surface||'')+'<br>Volumen de capa — derrape ×'+mixerLive.layerGain.skid.toFixed(2).replace('.',',')+' · rodadura ×'+mixerLive.layerGain.roll.toFixed(2).replace('.',',')+'</div>'
        :'<div class="impNums" style="margin-top:6px">Mezcla primaria: <b>ninguna</b> — la cola de mezclas del banco está vacía; mandan las selecciones.</div>')
      +(mixerLive.missing.length
        ?'<div class="impNums" style="margin-top:6px">Sin archivo en el juego (la base trae el dato, falta el audio): <b>'+mixerLive.missing.map(m=>'fs-'+m.fs).join(' · ')+'</b></div>'
        :'');
  }else{
    h+='<div class="impHead"><b>○ Banco integrado (sin datos del mixer)</b></div>'
      +'<div class="impNums">El juego suena con el banco cocido en el código. Al arrancar consulta <b>'+MIXER_DB_URL+'</b>; si la base está, pasa a EN VIVO solo.</div>';
  }
  if(mixerLive.log.length)h+='<div class="impHist">'+mixerLive.log.map(esc).join('<br>')+'</div>';
  el.innerHTML=h;
}
{
  const bind=(id,fn,ev)=>{ const el=document.getElementById(id); if(el)el.addEventListener(ev||'click',fn); };
  bind('mixerReload',()=>{ mixerLog('Releyendo la base…'); mixerLoadFromDb(); });
  bind('mixerRestore',()=>{ mixerRestoreIntegrated(); mixerLog('Banco integrado restaurado a mano; la base se vuelve a aplicar al recargar el juego.'); });
  bind('mixerProbe',()=>{
    const inp=document.getElementById('mixerEndpoint');
    mixerProbeEndpoint(inp?inp.value:'');
  });
  const fileInp=document.getElementById('mixerFile');
  if(fileInp)fileInp.addEventListener('change',()=>{
    const f=fileInp.files&&fileInp.files[0];
    fileInp.value='';
    if(!f)return;
    f.text().then(txt=>{
      let data=null;
      try{ data=JSON.parse(txt); }catch(_){ mixerLog('«'+f.name+'» no es un JSON válido; no se aplicó nada.'); return; }
      if(mixerApply(data,'archivo cargado a mano · '+f.name))mixerLog('JSON del mixer aplicado en la sesión desde «'+f.name+'»: '+mixerLive.nSel+' selecciones.');
      else mixerLog('«'+f.name+'» no trajo selecciones del mixer utilizables; no se aplicó nada.');
    }).catch(()=>mixerLog('No se pudo leer «'+f.name+'».'));
  });
}
/* ============ CANAL EN VIVO CON EL MIXER EN OTRA PESTAÑA (v128) ============
   La página del mixer (assets/mixer/sound-mixer.html, la ruta
   /sound-mixer del proyecto) corre en otra pestaña del mismo
   origen y publica cada edición por BroadcastChannel; el juego
   la aplica AL MOMENTO con el mismo mixerApply de la base en
   archivo — sin recompilar, sin recargar, sin guardar nada en
   el dispositivo. El mixer pregunta con 'ping' si hay un juego
   abierto y el juego responde 'pong' con su estado; al aplicar
   datos del mixer, el juego confirma con 'applied'. Si el canal
   no existe (navegador viejo o pestañas de distinto origen,
   p. ej. file:// suelto), no pasa nada: quedan la base en
   archivo y la carga manual del panel, como siempre. */
const mixerChannel=(()=>{ try{ return new BroadcastChannel('barro-mixer-live'); }catch(_){ return null; } })();
if(mixerChannel){
  mixerChannel.onmessage=ev=>{
    const m=ev&&ev.data;
    if(!m||typeof m!=='object')return;
    if(m.type==='db'){
      if(mixerApply(m.data,'mixer en otra pestaña · ruta /sound-mixer')){
        mixerLog('Aplicado en vivo desde el mixer en otra pestaña: '+mixerLive.nSel+' selecciones'+(mixerLive.primaryMix?', mezcla primaria «'+(mixerLive.primaryMix.name||'Sin nombre')+'»':'')+'.');
        try{ mixerChannel.postMessage({type:'applied',nSel:mixerLive.nSel,at:Date.now()}); }catch(_){}
      }else mixerLog('El mixer envió datos sin selecciones utilizables; sigue la base actual.');
    }else if(m.type==='ping'){
      try{ mixerChannel.postMessage({type:'pong',mode:mixerLive.mode,nSel:mixerLive.nSel}); }catch(_){}
    }
  };
}
/* Arranque: el panel nace con el estado integrado y la consulta
   a la base corre enseguida; si trae datos, el motor de efectos
   los lee desde el primer sonido (sfxPlay / sfxLoopSet /
   sfxSkidUpdate consultan mixerEntryGain en cada uso). */
mixerLiveRender();
mixerLoadFromDb();
/* Gancho de verificación (sonda/arnés): estado y funciones. */
window.__mixerLive={state:mixerLive,apply:mixerApply,restore:mixerRestoreIntegrated,probe:mixerProbeEndpoint,load:mixerLoadFromDb,channel:mixerChannel};
