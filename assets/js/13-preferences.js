/* Preferencias del jugador. El DVR y el estado físico viven en la sesión. */
'use strict';

const GAME_PREFERENCES_KEY='barro.preferences.v1';
const preferences=readGamePreferences();
function readGamePreferences(){
  try{
    const value=JSON.parse(localStorage.getItem(GAME_PREFERENCES_KEY));
    if(value&&typeof value==='object'&&!Array.isArray(value))return value;
  }catch(_){}
  return {};
}
function storePreference(key,value){
  preferences[key]=value;
  try{localStorage.setItem(GAME_PREFERENCES_KEY,JSON.stringify(preferences));}
  catch(_){}
}
function storePanelPosition(id){
  storePreference('positions',{...preferences.positions,[id]:panelPos[id]});
}
function storePanelVisibility(id,show){
  storePreference('panels',{...preferences.panels,[id]:show});
}
function storeDrivingOptions(){storePreference('driving',{...opts});}
function storeOrbitPreference(){
  const {on,yaw,pitch,dist}=orbit;
  storePreference('orbit',{on,yaw,pitch,dist});
}
function tyrePreference(){
  if(spec.tyreOptions){
    return spec.tyreOptions.includes(preferences.f1Tyre)?preferences.f1Tyre:spec.tyreOptions[0];
  }
  const key=preferences.tyre;
  return Object.hasOwn(TIRES,key)&&!TIRES[key].race?key:'at';
}
function storeVehicleEquipment(){
  const {ignition,beam,hazards,rainLamp,parkingBrake,pitLimiter}=car;
  const equipment={ignition,beam,hazards,rainLamp,parkingBrake,pitLimiter};
  storePreference('equipment',{...preferences.equipment,[specKey]:equipment});
}
function restoreVehicleEquipment(){
  const saved=preferences.equipment?.[specKey];
  if(!saved)return;
  if(typeof saved.ignition==='boolean')car.ignition=saved.ignition;
  if(spec.equipment?.lamps?.head!=null&&[0,1,2].includes(saved.beam))car.beam=saved.beam;
  car.hazards=!!spec.equipment?.lamps?.hazards&&saved.hazards===true;
  car.rainLamp=!!spec.equipment?.lamps?.rain&&saved.rainLamp===true;
  car.parkingBrake=hasParkingBrake()&&saved.parkingBrake===true;
  car.pitLimiter=!!spec.equipment?.pitSpeed&&saved.pitLimiter===true;
}
function restoreGamePreferences(){
  setWeatherSettings(preferences.weather,true);
  for(const id of [...PANEL_IDS,'gauge']){
    const el=$(id);if(!el)continue;
    const saved=preferences.positions?.[id];
    if(Number.isFinite(saved?.x)&&Number.isFinite(saved?.y))panelPos[id]={x:saved.x,y:saved.y};
    const show=preferences.panels?.[id];
    if(PANEL_IDS.includes(id)&&typeof show==='boolean')el.style.display=show?'block':'none';
  }

  const driving=preferences.driving;
  if(driving){
    for(const key of ['awd','lock','low','tc','abs','raceTC','raceABS']){
      if(typeof driving[key]==='boolean')opts[key]=driving[key];
    }
    if(['std','open','lsd'].includes(driving.diff))opts.diff=driving.diff;
    if(Number.isFinite(driving.assist))opts.assist=clamp(driving.assist,0,1);
  }

  if(Object.hasOwn(VEHICLES,preferences.vehicle)&&specKey!==preferences.vehicle){
    rebuildVehicleMeshFor(preferences.vehicle);
    swapVehicleState();
  }else applySpecOptions();
  if($('selVehicle'))$('selVehicle').value=specKey;
  if($('selDiff'))$('selDiff').value=opts.diff;
  restoreVehicleEquipment();
  if(typeof preferences.damage==='boolean')damageOn=preferences.damage;
  if([0,1,2,3].includes(preferences.camera))camMode=preferences.camera;
  if(preferences.transmission==='manual')transMode='manual';
  const time=preferences.slowMotion;
  if(Number.isFinite(time?.scale))slowMo.scale=clamp(time.scale,.05,1);
  slowMo.active=time?.active===true;
  setAudioMuted(preferences.muted===true);
  if(typeof soundNowSetEnabled==='function'&&typeof preferences.soundNow==='boolean')soundNowSetEnabled(preferences.soundNow,false);

  const graphics=Object.hasOwn(GFX_PRESETS,preferences.graphics)?preferences.graphics:compactRender?'medio':'alto';
  applyGfxPreset(graphics);

  if(startPoint(preferences.start))chosenStart=preferences.start;
  const surface=Object.hasOwn(situationSurfaces,preferences.surface)?preferences.surface:
    chosenStart.startsWith('surface:')?chosenStart.slice(8):null;
  if(surface&&$('sitSurface'))$('sitSurface').value=surface;
  wire('sitSurface','onchange',e=>{
    if(Object.hasOwn(situationSurfaces,e.target.value))storePreference('surface',e.target.value);
  });
  if(Object.hasOwn(STONES,preferences.stone)&&$('sitStone'))$('sitStone').value=preferences.stone;
  wire('sitStone','onchange',e=>storePreference('stone',e.target.value));
  placeAtStart();
  const savedOrbit=preferences.orbit;
  if(savedOrbit){
    if(Number.isFinite(savedOrbit.yaw))orbit.yaw=savedOrbit.yaw;
    if(Number.isFinite(savedOrbit.pitch))orbit.pitch=clamp(savedOrbit.pitch,.06,1.35);
    if(Number.isFinite(savedOrbit.dist))orbit.dist=clamp(savedOrbit.dist,4.5,30);
    setOrbit(savedOrbit.on===true,false);
  }
  layoutPanels();
  updateCamBtn();syncSlowmoUI();syncDamageOption();
}
