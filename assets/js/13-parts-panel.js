/* ======== ESTADO DE PIEZAS — diagnóstico de la simulación ======== */
'use strict';

const partsPanel=$('panelParts');
const partCards=new Map(),partHotspots=new Map();
const partsDiagram=$('partsDiagram');
let partsPanelSpec=null,partsPanelTimer=0,partsView='body',focusedPart='frente';
const partStatus={failed:'Fallo',critical:'Crítico',warning:'Cerca del límite',wear:'Dañada',healthy:'Bien'};
const wheelNamesInDiagram=['Rueda delantera izquierda','Rueda delantera derecha','Rueda trasera izquierda','Rueda trasera derecha'];

function partCard(parent,key,label){
  const row=document.createElement('div'),name=document.createElement('strong');
  const status=document.createElement('span'),detail=document.createElement('small');
  row.className='part-card';row.dataset.part=key;
  name.textContent=label;status.className='part-status';
  row.append(name,status,detail);parent.append(row);
  partCards.set(key,{row,status,detail,label,reserve:1,state:'healthy'});
}
function buildPartsPanel(){
  partsPanelSpec=spec;
  partCards.clear();
  const map=$('partsMap'),system=$('partsSystem'),mounts=$('partsMounts');
  for(const group of [map,system,mounts])group.replaceChildren();
  for(const zone of ['frente','izquierda','techo','derecha','bajos','atras'])
    partCard(map,zone,zone==='techo'&&spec.driverView?'Halo':HP_NAMES[zone]);
  wheelNamesInDiagram.forEach((name,i)=>partCard(map,'wheel'+i,name));
  partCard(system,'frame',spec.structure?.frame==='laminate'?'Monocasco':'Chasis');
  partCard(system,'engine','Motor');
  if(sumpSpec())partCard(system,'oil','Aceite');
  for(const m of vehicleMounts())partCard(mounts,m.part,m.label||PART_NAMES[m.part]||m.part);
  buildPartsDiagram();
}
function buildPartsDiagram(){
  const body=partsView==='body';
  $('partsBodyView').classList.toggle('on',body);
  $('partsSystemView').classList.toggle('on',!body);
  $('partsBodyView').setAttribute('aria-pressed',String(body));
  $('partsSystemView').setAttribute('aria-pressed',String(!body));
  partsDiagram.dataset.view=partsView;
  partsDiagram.classList.toggle('parts-formula',!!spec.driverView);
  partsDiagram.classList.toggle('parts-rear-engine',engineZone()==='atras');
  const keys=body?['bumperF','frente','wheel0','wheel1','izquierda','techo','derecha','wheel2','wheel3','atras','rearPanel','bumperR']:
    ['frame','engine','bajos','hood','oil'];
  const available=keys.filter(key=>partCards.has(key));
  if(!available.includes(focusedPart))focusedPart=body?'frente':'engine';
  partHotspots.clear();
  const holder=$('partsHotspots');
  holder.replaceChildren();
  for(const key of available){
    const part=partCards.get(key),button=document.createElement('button');
    button.type='button';button.className='parts-hotspot';button.dataset.part=key;
    button.onclick=()=>{
      focusedPart=key;
      for(const [id,hotspot] of partHotspots)hotspot.setAttribute('aria-pressed',String(id===key));
      updateFocusedPart();
    };
    holder.append(button);
    button.setAttribute('aria-pressed',String(key===focusedPart));
    partHotspots.set(key,button);
    updateHotspot(key,part);
  }
  updateFocusedPart();
}
function setDiagramView(next){
  if(partsView===next||!partsPanelSpec)return;
  partsView=next;
  buildPartsDiagram();
}
wire('partsBodyView','onclick',()=>setDiagramView('body'));
wire('partsSystemView','onclick',()=>setDiagramView('systems'));

function updateHotspot(key,part){
  const button=partHotspots.get(key);
  if(!button)return;
  if(button.dataset.state!==part.state)button.dataset.state=part.state;
  const label=part.label+' · '+(part.status.textContent||partStatus[part.state]);
  if(button.title!==label){button.title=label;button.setAttribute('aria-label',label);}
}
function setPartCard(key,reserve,detail,label){
  const part=partCards.get(key);
  part.reserve=clamp(reserve,0,1);
  const state=reserve<=0?'failed':reserve<=.25?'critical':reserve<=.55?'warning':reserve<.995?'wear':'healthy';
  const text=label||partStatus[state];
  part.state=state;
  if(part.row.dataset.state!==state)part.row.dataset.state=state;
  if(part.status.textContent!==text)part.status.textContent=text;
  if(part.detail.textContent!==detail)part.detail.textContent=detail;
  updateHotspot(key,part);
}
function partText(id,value){
  const node=$(id);
  if(node.textContent!==value)node.textContent=value;
}
function updateFocusedPart(){
  const part=partCards.get(focusedPart);
  if(!part)return;
  const focus=$('partsFocus');
  if(focus.dataset.state!==part.state)focus.dataset.state=part.state;
  partText('partsFocusName',part.label);
  partText('partsFocusStatus',part.status.textContent||partStatus[part.state]);
  partText('partsFocusDetail',part.detail.textContent||'');
  const fill=$('partsReserveFill'),width=Math.round(part.reserve*100)+'%';
  if(fill.style.width!==width)fill.style.width=width;
  const wheel=focusedPart.startsWith('wheel')?car.wheels[Number(focusedPart.slice(5))]:null;
  const thermal=$('partsThermal'),hasTemperature=!!wheel&&!wheel.lost&&Number.isFinite(wheel.temperature);
  if(thermal.hidden===hasTemperature)thermal.hidden=!hasTemperature;
  if(!hasTemperature)return;
  const {min,max}=tire.thermal,span=max-min;
  const start=min-span*.8,end=max+span*.8;
  const marker=$('partsTemperatureMarker'),position=Math.round(clamp((wheel.temperature-start)/(end-start),0,1)*100)+'%';
  if(marker.style.left!==position)marker.style.left=position;
  partText('partsThermalLabel','Rango óptimo '+Math.round(min)+'–'+Math.round(max)+' °C');
}
function updatePartsPanel(dt,force=false){
  if(!partsPanel||partsPanel.style.display==='none')return;
  partsPanelTimer-=dt;
  if(!force&&partsPanelTimer>0&&partsPanelSpec===spec)return;
  partsPanelTimer=.18;
  if(partsPanelSpec!==spec)buildPartsPanel();
  const percent=v=>Math.round(clamp(v,0,1)*100)+'%';
  for(const zone of Object.keys(hp))setPartCard(zone,hpf(zone),percent(hpf(zone)));
  car.wheels.forEach((w,i)=>{
    const pressure=w.pressure??1,damper=(w.damper??100)/100,spring=w.corner?.spring??1;
    const health=Math.min(w.health/100,pressure,damper,spring,1-(w.corner?.rim||0),1-Math.abs(w.corner?.toe||0)/.3);
    const t=w.temperature,compound=tire.thermal;
    const thermal=t<compound.min?'frío':t>compound.max?'caliente':'en rango';
    setPartCard('wheel'+i,w.lost?0:health,w.lost?'Sin rueda':
      Math.round(t)+' °C · '+thermal+' · pres. '+percent(pressure)+' · amort. '+percent(damper),w.lost?'Perdida':null);
  });
  const frameReserve=frameState?.split?0:1-(frameState?.strain||0)/frameFailure();
  setPartCard('frame',frameReserve,frameState?.split?'Sección separada':percent(frameReserve)+' de reserva');
  const engineReserve=Math.min((hp[engineZone()]-ENGINE_DEAD_FRONT)/(100-ENGINE_DEAD_FRONT),
    (damageGlobalHp()-ENGINE_DEAD_AVG)/(100-ENGINE_DEAD_AVG));
  setPartCard('engine',car.engineDead||car.drowned?0:engineReserve,
    car.engineDead?'Sin potencia':car.drowned?'Admisión inundada':!car.ignition?'Apagado':percent(engineReserve)+' de reserva');
  const sump=sumpSpec();
  if(sump){
    const oil=car.oilLitres??sump.capacity,loss=car.oilLeak||0;
    setPartCard('oil',loss?Math.min(.5,oil/sump.capacity):oil/sump.capacity,
      oil.toFixed(1)+' L'+(loss?' · −'+loss.toFixed(2)+' L/s':''));
  }
  for(const m of vehicleMounts()){
    const pins=mountHealth[m.part]||[1,1];
    const hanging=partsLost[m.part]&&debris.some(o=>o.pin?.part===m.part);
    setPartCard(m.part,partsLost[m.part]?0:Math.min(...pins),
      partsLost[m.part]?(hanging?'Una fijación aún sostiene la pieza':'Pieza desprendida'):'Fijaciones '+pins.map(percent).join(' / '),
      partsLost[m.part]?(hanging?'Suelta':'Perdida'):null);
  }
  updateFocusedPart();
}
