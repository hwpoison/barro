'use strict';
/* ======== 10-IMPACT · MATRIZ DE IMPACTOS + MODO DE PRUEBA ========
   Pedido de Guille (2026-11-30): al soltar el auto desde arriba, la
   velocidad de caída es alta y el sonido caía en el nivel «choque
   fuerte» — sonaba a estrellarse contra un muro cuando lo que pasó
   fue un ATERRIZAJE. La fuerza era real; el TIPO de impacto no.

   La matriz reemplaza los escalones de severidad de playImpactSound
   (10-audio) por tres ejes combinados:

   1. INTENSIDAD CONTINUA. La severidad es una curva suave de la
      velocidad normal y la energía del contacto (sin saltos de
      nivel): regula el VOLUMEN maestro y el TONO (rate) de todas
      las capas. Un golpe de 30 suena apenas más fuerte que uno
      de 25; no cambia de muestra por cruzar un umbral.

   2. TIPO Y MATERIAL, no solo fuerza. Cada llamador declara el
      tipo — 'landing' (aterrizaje sobre las ruedas), 'crash'
      (carrocería contra algo), 'body' (un cuerpo suelto contra
      el suelo) — y el material — 'ground' (suelo blando/tierra),
      'cement' (duro), 'rock', 'wall', 'metal'. Un aterrizaje suena
      a SUSPENSIÓN + thud de neumáticos; la chapa (doblado) solo
      entra si la caída es extrema (severidad ≥ landMetalFrom) y el
      choque grande con vidrio queda reservado a crash contra
      material duro con severidad alta.

   3. MEZCLA POR CAPAS. Cada impacto suma capas con ganancia
      propia según los dos ejes: grave (thud de carrocería),
      suspensión, metal (clang), chapa (doblado), choque grande y
      vidrio. Las capas con más de una muestra ALTERNAN entre
      variantes (índice rotativo) y cada disparo lleva un jitter
      de tono ±0,03: dos golpes iguales no suenan idénticos.

   La nota de Guille sobre el clang ligero (fs-842171) sigue
   mandando: solo crash contra material duro con severidad < 0,12
   y ganancia capada a 0,14.

   AJUSTE DE OÍDO: IMPACT_TUNE lo mueven los deslizadores del
   panel «Prueba de impactos» (menú ☰): volumen general, desde
   qué severidad entra el metal en un choque y desde qué
   severidad un aterrizaje suma chapa. El panel también dispara
   los ensayos (caídas de 0,5 / 2 / 5 m y choques contra roca a
   20 / 60 / 120 km/h) y muestra la ÚLTIMA medición: tipo,
   material, velocidad, energía, severidad y la ganancia de cada
   capa que sonó — así Guille puede decir «a esta altura debería
   sonar así» con el número en pantalla. */
const IMPACT_TUNE={master:1,metalFrom:0.35,landMetalFrom:0.82,crashFrom:0.60};
let impactLast=null;                 // última medición (para el panel de prueba)
const impactHist=[];                 // últimas 5 mediciones
const _impactVar={thud:0,crash:0,bend:0};
let _impactGateT=-9;                 // compuerta global anti-ametralladora (tiempo de simulación)

/* Severidad continua 0..1: mandan la velocidad normal del contacto
   y la energía, lo que sea mayor — como antes, pero sin escalones
   en la SALIDA: acá solo se calcula el número; las capas lo leen
   como curva. Las curvas son de POTENCIA (no smoothstep) para que
   el extremo bajo no quede mudo: con smoothstep una caída de
   0,5 m (3,1 m/s) daba severidad 0,03 — inaudible — y el salto a
   2 m era desproporcionado. Medido con esta ley: caída 0,5 m →
   0,28 · 2 m → 0,76 · 5 m → 1,00; choque a 20 km/h → ~0,55 ·
   60 km/h → 1,00. */
function impactSeverity(speed,work){
  const sv=Math.pow(clamp(((speed||0)-1.5)/9,0,1),0.8);
  const sw=Math.pow(clamp(((work||0)-800)/55000,0,1),0.7);
  return clamp(Math.max(sv,sw),0,1);
}
const IMPACT_HARD={rock:1,wall:1,cement:1,metal:1};
const IMPACT_KIND_ES={landing:'Aterrizaje',crash:'Choque',body:'Cuerpo contra el suelo'};
const IMPACT_MAT_ES={ground:'suelo',cement:'cemento',rock:'roca',wall:'muro',metal:'metal'};

/* LA MATRIZ. speed: velocidad normal del impacto (m/s); work:
   energía del contacto (J); kind: 'landing'|'crash'|'body';
   mat: 'ground'|'cement'|'rock'|'wall'|'metal'; distance:
   atenuación por distancia al coche (cuerpos sueltos). */
function impactMix(speed,work,kind,mat,distance){
  if(!audioCtx)return;
  speed=Math.max(0,speed||0); work=Math.max(0,work||0);
  if(speed<1.2&&work<400)return;
  if(typeof simTime==='number'){ if(simTime-_impactGateT<0.09)return; _impactGateT=simTime; }
  kind=kind||'crash'; mat=mat||'ground';
  const sev=impactSeverity(speed,work);
  const att=1/(1+(distance||0)*0.16);
  /* Volumen maestro continuo: piso audible + curva de potencia. */
  const G=(0.10+0.80*Math.pow(sev,1.3))*att*IMPACT_TUNE.master;
  if(G<0.015)return;
  const hard=!!IMPACT_HARD[mat];
  const jit=()=>(Math.random()-0.5)*0.06;
  const rateBase=1.07-0.20*sev; // lo más fuerte, lo más grave
  const L={thud:0,susp:0,metal:0,metalLight:0,bend:0,crash:0,glass:0};
  /* — GRAVE (thud): siempre está; es el cuerpo del golpe. En un
     aterrizaje pesa un poco menos porque manda la suspensión. */
  L.thud=G*(kind==='landing'?0.72:0.9);
  /* — SUSPENSIÓN: protagonista del aterrizaje; en un choque solo
     acompaña si el golpe es serio (la carrocería se hunde). */
  if(kind==='landing')L.susp=G*(0.50+0.60*sev);
  else if(sev>0.5)L.susp=G*0.5*(sev-0.5);
  /* — METAL (clang fuerte): choque contra material duro desde
     metalFrom; contra suelo, tarde y apagado; en aterrizaje,
     NUNCA (eso era el bug: la caída sonaba a muro). */
  if(kind==='crash'){
    if(hard&&sev>=IMPACT_TUNE.metalFrom)L.metal=G*0.85*sstep(IMPACT_TUNE.metalFrom,0.85,sev);
    else if(!hard&&sev>=0.55)L.metal=G*0.30*sstep(0.55,0.9,sev);
    /* — CLANG LIGERO (nota de Guille): solo muy pero muy ligero,
       metal contra metal, capado a 0,14. */
    if(hard&&sev<0.12)L.metalLight=Math.min(G*0.6,0.14);
  }
  /* — CHAPA (doblado): en un aterrizaje solo si la caída es
     extrema (≥ landMetalFrom); en un choque serio acompaña al
     metal como crujido secundario. */
  if(kind==='landing'){ if(sev>=IMPACT_TUNE.landMetalFrom)L.bend=G*0.38*sstep(IMPACT_TUNE.landMetalFrom,1,sev); }
  else if(kind==='crash'&&sev>=0.62)L.bend=G*0.30*sstep(0.62,0.95,sev);
  /* — CHOQUE GRANDE + VIDRIO: reservado al crash contra duro. */
  if(kind==='crash'&&hard&&sev>=IMPACT_TUNE.crashFrom){
    L.crash=G*0.95*sstep(IMPACT_TUNE.crashFrom,0.95,sev);
    L.glass=L.crash*(sev>0.8?0.7:0.3);
  }
  /* Normalización de la pila: si la suma de capas pasa de 2,0 se
     escala TODO junto (la mezcla conserva sus proporciones, solo
     baja el total) — sin esto, un choque máximo sumaba ~3,5 de
     ganancia simultánea y saturaba la salida. */
  const sum=L.thud+L.susp+L.metal+L.metalLight+L.bend+L.crash+L.glass;
  if(sum>2.0){ const k=2.0/sum; for(const key in L)L[key]*=k; }
  /* ===== Despacho por capas, con variantes rotativas =====
     Desde la v125 cada capa con varias elecciones de Guille rota
     entre TODAS sus variantes vía sfxPlayPool (10-sfx): tres
     golpes de carrocería, tres suspensiones, dos metales, dos
     clangs ligeros, dos choques fuertes y dos vidrios. */
  const hasSfx=typeof sfxPlay==='function';
  const hasPool=typeof sfxPlayPool==='function';
  const playPool=(name,opts)=>hasPool?sfxPlayPool(name,opts):(hasSfx?sfxPlay(name,opts):false);
  if(L.thud>0.02){
    _impactVar.thud++;
    /* Alterna las variantes elegidas de carrocería con el tap
       grabado de siempre: las texturas de grave se reparten. */
    if(!hasSfx||_impactVar.thud%3===0||!playPool('bodyThud',{gain:L.thud,rate:rateBase+jit()})){
      const lb=(typeof eventSample==='function'&&eventSample('impactLight'))||(typeof hitLightBuf!=='undefined'?hitLightBuf:null);
      if(lb)auOneShot(lb,L.thud*0.8,rateBase+jit());
    }
  }
  if(L.susp>0.02&&hasSfx)playPool('suspension',{gain:L.susp,rate:0.92+0.10*sev+jit()});
  if(L.metalLight>0.005&&hasSfx)playPool('metalLight',{gain:L.metalLight,rate:1.02+jit()});
  if(L.metal>0.02&&hasSfx)playPool('metalHeavy',{gain:L.metal,rate:0.96-0.10*sev+jit()});
  if(L.bend>0.02&&hasSfx){ _impactVar.bend++; sfxPlay(_impactVar.bend%2?'bendShort':'bendLong',{gain:L.bend,rate:0.97+jit()}); }
  if(L.crash>0.02){
    _impactVar.crash++;
    /* Alterna las variantes elegidas de choque con el choque
       grabado de siempre. */
    if(!hasSfx||_impactVar.crash%3===0||!playPool('crashHeavy',{gain:L.crash,rate:0.99-0.08*sev+jit()})){
      const hb=(typeof eventSample==='function'&&eventSample('impactHeavy'))||(typeof crashExteriorBuf!=='undefined'?crashExteriorBuf:null);
      if(hb)auOneShot(hb,L.crash*0.85,1.0-0.10*sev+jit());
    }
    if(L.glass>0.02&&hasSfx){ sfxPlay('crashGlass',{gain:L.glass,rate:0.98+jit()}); if(sev>0.85)playPool('glassBreak',{gain:L.glass*0.6,rate:0.95+Math.random()*0.1}); }
  }
  /* Medición para el modo de prueba: queda registrada suene el
     panel o no; el panel la lee al abrirse y en vivo. */
  impactLast={kind,mat,speed,work,sev,G,layers:{...L},t:(typeof simTime==='number'?simTime:0)};
  impactHist.unshift(impactLast); if(impactHist.length>5)impactHist.pop();
  impactTestRender();
}
/* Aterrizaje sobre las ruedas: lo llama 11-physics con la
   velocidad vertical de la esquina que tocó (s). El material lo
   da la zona bajo la rueda: pavimento = cemento, el resto suelo.
   La energía es la del vehículo entero a esa velocidad de caída. */
function impactLanding(s,terr){
  const zone=terr&&terr.zone;
  const mat=(zone==='cement'||zone==='asphalt')?'cement':'ground';
  impactMix(clamp(s,0,14),0.5*vehicleMass()*s*s,'landing',mat,0);
}

/* ================= MODO DE PRUEBA DE IMPACTOS =================
   Panel «Prueba de impactos» (index.html, #panelImpact): ensayos
   reproducibles + medición en pantalla + deslizadores de ajuste.
   Cada ensayo repone el coche entero (resetCar repara) y deja la
   física real decidir el golpe: nada suena «de mentira», lo que
   se mide es el impacto de verdad. */
function impactTestArm(msg){
  const el=document.getElementById('impactReadout');
  if(el)el.innerHTML='<div class="impArm">'+msg+'</div>';
}
function impactTestDrop(h){
  if(typeof timeCtl!=='undefined'&&timeCtl.mode!=='live'&&typeof dvrPlayLive==='function')dvrPlayLive();
  const restH=spec.radius+spec.travel+0.15; // altura del centro en reposo sobre el suelo
  resetCar(0,44,0,restH+h);
  if(typeof syncSpawnView==='function')syncSpawnView();
  impactTestArm('Caída de '+String(h).replace('.',',')+' m en curso… el aterrizaje se mide solo.');
}
function impactTestCrash(kmh){
  if(typeof sitPlace!=='function'||typeof sitSpawnRock!=='function')return;
  const spd=kmh/3.6;
  sitPlace(240,18,-Math.PI/2,spd); // recta de cemento, rumbo +X, ya a la velocidad del ensayo
  const cx=car.pos.x+15, cz=car.pos.z, gy=groundHeight(cx,cz);
  sitSpawnRock(1.6,V3(cx,gy+1.6*0.85,cz),V3(),V3()); // roca enorme plantada 15 m por delante
  impactTestArm('Choque contra roca a '+kmh+' km/h en curso… el impacto se mide solo.');
}
function impactLayerRow(name,g){
  const pct=Math.round(clamp(g,0,1)*100);
  return '<div class="impRow"><span>'+name+'</span><i><b style="width:'+pct+'%"></b></i><b class="impPct">'+pct+'%</b></div>';
}
function impactTestRender(){
  const el=document.getElementById('impactReadout');
  if(!el||!impactLast)return;
  const m=impactLast, L=m.layers;
  el.innerHTML=
    '<div class="impHead"><b>'+(IMPACT_KIND_ES[m.kind]||m.kind)+' · '+(IMPACT_MAT_ES[m.mat]||m.mat)+'</b></div>'+
    '<div class="impNums">Velocidad <b>'+m.speed.toFixed(1)+' m/s</b> ('+Math.round(m.speed*3.6)+' km/h) · Energía <b>'+(m.work/1000).toFixed(1)+' kJ</b> · Severidad <b>'+Math.round(m.sev*100)+'%</b></div>'+
    impactLayerRow('Grave (thud)',L.thud)+
    impactLayerRow('Suspensión',L.susp)+
    impactLayerRow('Metal',Math.max(L.metal,L.metalLight))+
    impactLayerRow('Chapa',L.bend)+
    impactLayerRow('Choque grande',L.crash)+
    impactLayerRow('Vidrio',L.glass)+
    (impactHist.length>1?'<div class="impHist">Anteriores: '+impactHist.slice(1).map(h=>(IMPACT_KIND_ES[h.kind]||h.kind)+' '+Math.round(h.sev*100)+'%').join(' · ')+'</div>':'');
}
/* Cableado del panel: botones de ensayo y deslizadores de ajuste
   (escriben IMPACT_TUNE en vivo; el próximo impacto ya suena con
   el ajuste nuevo). */
{
  const bind=(id,fn)=>{ const el=document.getElementById(id); if(el)el.addEventListener('click',fn); };
  bind('impDrop05',()=>impactTestDrop(0.5));
  bind('impDrop2',()=>impactTestDrop(2));
  bind('impDrop5',()=>impactTestDrop(5));
  bind('impCrash20',()=>impactTestCrash(20));
  bind('impCrash60',()=>impactTestCrash(60));
  bind('impCrash120',()=>impactTestCrash(120));
  const slider=(id,key,out,fmt)=>{
    const el=document.getElementById(id), o=document.getElementById(out);
    if(!el)return;
    el.addEventListener('input',()=>{ IMPACT_TUNE[key]=parseFloat(el.value); if(o)o.textContent=fmt(IMPACT_TUNE[key]); });
  };
  slider('impTuneMaster','master','impTuneMasterVal',v=>'×'+v.toFixed(2).replace('.',','));
  slider('impTuneMetal','metalFrom','impTuneMetalVal',v=>Math.round(v*100)+'%');
  slider('impTuneLand','landMetalFrom','impTuneLandVal',v=>Math.round(v*100)+'%');
}
