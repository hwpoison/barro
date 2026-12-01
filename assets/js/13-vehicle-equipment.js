/* Mandos instalados en el vehículo actual. */
'use strict';

const vehicleEquipmentPanel=$('panelEquipment');
const vehicleEquipmentButtons=[
  {id:'equipmentIgnition',state:()=>car.ignition,action:()=>{
    if(car.ignition||!car.engineDead&&!car.drowned){car.ignition=!car.ignition;car.asleep=false;car.restT=0;
      if(car.ignition&&specKey==='f1'&&typeof sfxPlay==='function')sfxPlay('f1Start',{gain:1});} // arranque del V8 elegido por Guille (10-sfx)
  }},
  {id:'equipmentLow',available:()=>spec.equipment?.lamps?.head!=null,state:()=>car.beam===1,action:()=>{car.beam=car.beam===1?0:1;}},
  {id:'equipmentHigh',available:()=>spec.equipment?.lamps?.head!=null,state:()=>car.beam===2,action:()=>{car.beam=car.beam===2?0:2;}},
  {id:'equipmentHazards',available:()=>!!spec.equipment?.lamps?.hazards,state:()=>car.hazards,action:()=>{car.hazards=!car.hazards;}},
  {id:'equipmentRain',available:()=>!!spec.equipment?.lamps?.rain,state:()=>car.rainLamp,action:()=>{car.rainLamp=!car.rainLamp;}},
  {id:'equipmentParking',available:hasParkingBrake,state:()=>car.parkingBrake,action:()=>{
    car.parkingBrake=!car.parkingBrake;car.asleep=false;car.restT=0;
  }},
  {id:'equipmentPit',available:()=>!!spec.equipment?.pitSpeed,state:()=>car.pitLimiter,action:()=>{car.pitLimiter=!car.pitLimiter;}}
];
for(const control of vehicleEquipmentButtons){
  control.button=$(control.id);
  wire(control.id,'onclick',()=>{
    if(timeCtl.mode!=='live'||control.available?.()===false)return;
    control.action();storeVehicleEquipment();updateVehicleEquipmentPanel();
  });
}
let equipmentPanelState='';
function updateVehicleEquipmentPanel(){
  if(!vehicleEquipmentPanel||vehicleEquipmentPanel.style.display==='none')return;
  const live=timeCtl.mode==='live';
  const signature=[specKey,live,car.ignition,car.engineDead,car.drowned,car.beam,car.hazards,car.rainLamp,car.parkingBrake,car.pitLimiter].join('|');
  if(signature===equipmentPanelState)return;
  equipmentPanelState=signature;
  $('equipmentVehicle').textContent=spec.name;
  $('equipmentEngineState').textContent=car.engineDead?'Motor averiado':car.drowned?'Admisión inundada':car.ignition?'Motor encendido':'Motor apagado';
  $('equipmentReplay').hidden=live;
  for(const control of vehicleEquipmentButtons){
    const button=control.button,on=control.state();
    button.hidden=control.available?.()===false;
    button.disabled=!live||(control.id==='equipmentIgnition'&&!car.ignition&&(car.engineDead||car.drowned));
    button.classList.toggle('on',on);
    button.setAttribute('aria-pressed',String(on));
  }
}
