/* ======== 09 · PHYSICS STATE — estado del vehículo, entrada del conductor, opciones y caja ======== */
'use strict';
/* ---------------- PHYSICS STATE ---------------- */
const car={
  pos:V3(0,1.2,44), vel:V3(), angVel:V3(), quat:new THREE.Quaternion(),
  oilLitres:sumpSpec()?.capacity??0,oilLeak:0,oilPending:0,
  rpm:900, gear:1, wheels:[], ignition:true, beam:0, hazards:false, rainLamp:false, parkingBrake:false, pitLimiter:false, braking:false, engineDead:false // daño severo → sin motor hasta reparar (06-damage: checkEngineDeath)
};
function enginePowered(){return car.ignition&&!car.engineDead&&!car.drowned;}
function hasParkingBrake(){return spec.brakes?.handbrake!==0;}
function resetVehicleEquipment(){
  car.ignition=true;car.beam=0;
  car.hazards=car.rainLamp=car.parkingBrake=car.pitLimiter=car.braking=false;
}
function resetWheels(){
  car.wheels=[];
  const hx=spec.track/2, hz=spec.wheelbase/2;
  const attach=[[-hx,-hz],[hx,-hz],[-hx,hz],[hx,hz]]; // FL FR RL RR (front = -Z, right = +X)
  for(let i=0;i<4;i++){
    car.wheels.push({local:V3(attach[i][0],-0.05,attach[i][1]),front:i<2,
      compression:0,prevComp:0,load:0,omega:0,slip:0,slipAngle:0,sink:0,rut:0,
      terrain:TERRAINS.dirt,waterDepth:0,contact:false,steer:0,spinVis:0,
      health:100,damper:100,airT:0,landVy:undefined}); // health: wheel integrity %; damper: shock-absorber health % (landing damage, 11-physics)
    resetTyreHeat(car.wheels[i]);
  }
}
resetWheels();
const resetUp=V3(0,1,0);
function resetCar(x=0,z=44,yaw=0,height=1.1){
  car.pos.set(x,groundHeight(x,z)+height,z);car.vel.set(0,0,0);car.angVel.set(0,0,0);
  car.quat.setFromAxisAngle(resetUp,yaw);
  car.drowned=false;car.flood=0;car.braking=false;reverse=false;
  car.rpm=car.ignition?engineIdleRpm():0;car.gear=1;car.shiftT=0;
  car._speedFwd=car._torquePerWheel=0;
  car.engineLoad=car.engineCut=car.engineOverrun=car.gearboxRPM=0;
  if(typeof manualGear!=='undefined'){manualGear=1;autoLever='D';}
  resetWheels();
  car.pinned=false; car.pinT=0; input.steer=0; stuckTimer=0; car.asleep=false; car.restT=0;
  if(typeof repairVehicle==='function'&&typeof cones!=='undefined'){repairVehicle();resetCones();}
  warm.clear();
}
/* Hot vehicle swap (13-ui, selector de vehículo): the incoming vehicle
   starts PRISTINE, but the world does NOT reset — only the state that
   belongs to the vehicle itself is cleared. Position, orientation,
   velocity, spin, sleep state, terrain deformation, water, particles,
   cones, debris and the DVR history all stay exactly as they were:
   this never touches car.pos/quat/vel/angVel/asleep/restT and never
   calls resetCar/resetCones/clearDebris. The caller rebuilds the mesh
   first (rebuildVehicleMeshFor, 13-ui), which also re-runs
   resetWheels() for the new spec's geometry. */
function swapVehicleState(){
  resetVehicleEquipment();
  for(const k in hp)hp[k]=100;
  dents.length=0; dentVersion++;
  car.engineDead=false; car.drowned=false; car.flood=0;
  car.pinned=false; car.pinT=0;
  car.oilLitres=sumpSpec()?.capacity??0; car.oilLeak=0; car.oilPending=0;
  massState=null; mountHealth={}; frameState=null;
  crushMotion=null; releaseDue=null;
  for(const k in partsLost)partsLost[k]=false;
  pendingParts.length=0;
  clearScratches();
  car.rpm=engineIdleRpm();car.gear=1;manualGear=1;autoLever='D';car.shiftT=0;
  car.engineLoad=car.engineCut=car.engineOverrun=car.gearboxRPM=0;
  stuckTimer=0;
}
const input={throttle:0,brake:0,steer:0,handbrake:false};
/* Slow motion: when active, the main loop (14-main) advances the
   simulation by rawDt * scale instead of rawDt — physics substeps,
   particles, smoke, water, debris and rocks all run on that scaled
   dt, so the whole world slows coherently. Scale is the speed the
   user picks in the Cámara lenta panel (0.10× .. 1.00×); the T key,
   the panel button and the ☰ menu switch flip `active`. Camera,
   HUD refresh and audio smoothing keep real time so control stays
   responsive while the world crawls. */
const slowMo={active:false,scale:0.25};
function timeScale(){ return slowMo.active?slowMo.scale:1; }
const opts={awd:true,lock:false,low:false,tc:false,abs:false,raceTC:true,raceABS:true,diff:'std',assist:VD.CONFIG.steer.assist};
function awdEnabled(){return !spec.drive&&opts.awd;}
function lowRangeEnabled(){return spec.gearbox?.lowRange!==false&&opts.low;}
function tractionControl(){return spec.roadAssist?opts.raceTC:opts.tc;}
function brakeAssist(){return spec.roadAssist?opts.raceABS:opts.abs;}
function diffLocked(){return opts.lock&&!spec.roadAssist;}
const GEARS=[0,3.6,2.3,1.6,1.15,0.9]; // idx0 unused, 1..5 forward ratios (reverse ratio 3.2)
let reverse=false;
/* Transmission mode + gear lever state.
   auto:   lever positions R / N / D — the box shifts 1..5 itself in D.
   manual: the driver picks R / N / 1..5 with the lever and it stays there. */
let transMode='auto'; // 'auto' | 'manual'
let autoLever='D';    // 'R' | 'N' | 'D'
let manualGear=1;     // -1 R, 0 N, 1..5
// Los índices de marcha coinciden con la ficha y con la telemetría.
function ratios(){return spec.gearbox?.ratios??GEARS;}
function topGear(){return ratios().length-1;}
function shiftTime(){return spec.gearbox?.shift??.7;}

function effectiveGear(){ return transMode==='manual'?manualGear:(autoLever==='R'?-1:autoLever==='N'?0:Math.max(1,Math.min(topGear(),car.gear||1))); }


