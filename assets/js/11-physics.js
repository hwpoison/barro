/* ======== 11 · PHYSICS — paso fijo 240 Hz: transmisión, suspensión, neumáticos, agua, contactos ======== */
'use strict';
/* Physics step (fixed 240 Hz) */
const _tf={}; // scratch output of VD.tyreForces
const _up=V3(),_fwd=V3(),_right=V3(),_wp=V3(),_wv=V3(),_force=V3(),_torque=V3(),_tmp=V3(),_tmp2=V3(),_r=V3(),_n=V3(),_wf=V3(),_wr=V3(),_f=V3(),_qi=new THREE.Quaternion();
let stuckTimer=0, isStuck=false, maxWaterDepth=0, displacedLiters=0, fxTimer=0;
/* Force F applied at offset r (world axes, from the centre of mass) */
function applyAt(F,r){ _force.add(F); _torque.add(_tmp2.copy(r).sub(centerOffset()).cross(F)); }
function pointVelocity(out,r){ return out.copy(car.angVel).cross(lever.copy(r).sub(centerOffset())).add(car.vel); }
/* Normalised tyre curve: peak = 1 at rho = 1, mild fall-off when sliding */
/* (tyre curve now lives in the VEHICLE DYNAMICS MODULE: VD.tyreForces) */
const isMudZone=z=>z==='mud'||z==='mudShallow'||z==='mudDeep'||z==='wetmud';
const isPavement=z=>z==='asphalt'||z==='cement';
// Q = ancho × velocidad × profundidad. El caudal del dibujo escala con
// la rotación, por lo que su profundidad efectiva se deriva a 300 km/h.
function raceWetGrip(compound,depth,speed,pressure,width){
  if(depth<=0)return 1;
  const drained=compound.race.drain/(width*(300/3.6));
  const residual=Math.max(0,depth-drained);
  const threshold=28*Math.sqrt(clamp(pressure,.52,1.1));
  const lift=sstep(.0007,.008,residual)*sstep(threshold,threshold+26,speed);
  const wet=sstep(0,.0045,residual+.25*depth);
  return (1-compound.filmLoss*wet)*(1-.9*lift);
}
function tyreContactWater(terrain,groundY,normal){
  return Math.max(weatherFilm(terrain.zone,normal),terrain.waterY-groundY||0);
}

const PROBES=[-50,-25,25,50].map(a=>[Math.sin(a*Math.PI/180),Math.cos(a*Math.PI/180)]);
const _wq=new THREE.Quaternion(), _wl=V3(), _wdl=V3(); // wall-impact scratch temps (Pass 2)
// Integral de una sección circular desde la parte inferior hasta la cota h.
function tyreArea(radius,depth){
  if(depth<=0)return 0;
  const h=radius-Math.min(depth,2*radius);
  return radius*radius*Math.acos(clamp(h/radius,-1,1))-h*Math.sqrt(Math.max(0,radius*radius-h*h));
}
const _wheelWater={},_hullWater={},_intakeWater={};
const _airRelative=V3();
const _upNormal=V3(0,1,0),_dryWater={level:-Infinity,bed:-Infinity,vx:0,vz:0,depth:0,body:null};
function physicsStep(dt){
  ensureSpec(); // red de seguridad (08): un spec roto se cura acá, nunca congela el bucle
  for(const w of car.wheels)if(w.corner?.leak&&!w.lost&&damageOn&&(w.pressure??1)>0){
    w.pressure=Math.max(0,(w.pressure??1)-w.corner.leak*dt);
    car.asleep=false;car.restT=0;
  }
  car.braking=input.brake>.05;
  const powered=enginePowered();
  const handbrake=hasParkingBrake()&&(input.handbrake||car.parkingBrake);
  if(!car.asleep||car.wheels.some(w=>w.solid?.body))collectTyreSolids();
  stepOil(dt);
  // Si se retira o se mueve un apoyo mientras el coche duerme, vuelve a
  // evaluar la suspensión aunque el conductor no toque el acelerador.
  if(car.asleep&&car.wheels.some(w=>w.solid?.body&&(!tyreSolids.includes(w.solid)||
      w.solid.body.vel.lengthSq()>0.0025||w.solid.body.ang.lengthSq()>0.0025))){
    car.asleep=false;car.restT=0;
  }
  if(car.asleep&&input.throttle>=0.05){car.asleep=false;car.restT=0;}
  if(typeof carGrab!=='undefined'&&carGrab.active){car.asleep=false;car.restT=0;} // a grabbed car never sleeps
  if(car.asleep){
    if(input.throttle<0.05){
      car.vel.set(0,0,0);car.angVel.set(0,0,0);car._speedFwd=0;
      car.rpm=lerp(car.rpm,powered?engineIdleRpm():0,1-Math.exp(-6*dt));
      car.engineLoad=car.engineCut=car.engineOverrun=car.gearboxRPM=0;
      for(const w of car.wheels){
        w.omega=w.slip=w.slipAngle=w.rho=w.tyreSlide=0;
        if(!w.lost)stepTyreHeat(w,dt,tire.thermal.capacity*tyreWidth(w)/tire.width,0,w.contact,
          weatherRoadTemperature(w.terrain.zone,w.cn,w.surfaceX,w.surfaceZ),
          Math.max(w.waterDepth||0,w.contact?tyreContactWater(w.terrain,w.groundY,w.cn):0),
          0,0,weather.wind.length());
      }
      stuckTimer=0;isStuck=false;simTime+=dt;solveWorld(dt);return;
    }
    car.asleep=false;car.restT=0;
  }
  if(!indexReady)collectTyreSolids();
  _up.set(0,1,0).applyQuaternion(car.quat);
  _fwd.set(0,0,-1).applyQuaternion(car.quat);
  _right.set(1,0,0).applyQuaternion(car.quat);
  const mass=vehicleMass(), g=9.81;
  const footprint=Math.hypot(spec.len,spec.wid)*.65+spec.radius+spec.travel;
  const flatDry=car.pos.x>WORLD/2+footprint&&isFlatApron(car.pos.x,car.pos.z,footprint);
  const dryRegion=Math.abs(car.pos.x)>WORLD/2+footprint;
  _force.set(0,-mass*g,0); _torque.set(0,0,0);
  /* Mouse grab (12-input): a stiff spring pulls the GRABBED POINT
     (carGrab.local, vehicle space) toward the pointer target, with
     the force applied AT that point via applyAt — so it torques
     the body around the hold: lift by a corner and the car tips,
     hold it high and it pendulums underneath, yank it sideways and
     it can roll over. Capped at ~3.2× the car's weight so it can
     always lift it clean off the ground but never explodes, and
     damped at ζ≈0.75 so it swings a little instead of locking
     rigidly to the pointer. On release nothing is zeroed: the car
     keeps the velocity and spin the spring gave it. */
  if(typeof carGrab!=='undefined'&&carGrab.active){
    _r.copy(carGrab.local).applyQuaternion(car.quat);
    _wp.copy(car.pos).add(_r);
    pointVelocity(_wv,_r);
    _f.copy(carGrab.target).sub(_wp).multiplyScalar(mass*55).addScaledVector(_wv,-mass*11);
    const fMax=mass*g*3.2; if(_f.lengthSq()>fMax*fMax)_f.setLength(fMax);
    applyAt(_f,_r);
  }
  // body-frame inertia: x = pitch (length), y = yaw, z = roll (width)
  const inertia=carInertia();
  const speedFwd=car.vel.dot(_fwd);
  const airRelative=_airRelative.copy(car.vel).sub(weather.wind),airSpeed=airRelative.length();
  // bent steering pulls toward the damaged side
  /* DYNAMICS MODULE: road-wheel angle from driver input, speed-dependent lock, and counter-steer assist.
     vRight/yawRate use the module's convention (+right). Body side-slip is kept for the HUD. */
  const vRightB=car.vel.dot(_right);
  car._beta=VD.bodySlip(speedFwd,vRightB);
  const targetSteer=VD.steerAngle({steer:input.steer,vFwd:speedFwd,vRight:vRightB,yawRate:-car.angVel.dot(_up),
    bias:(hpf('izquierda')-hpf('derecha'))*0.05,assist:opts.assist,setup:spec.steering});
  /* ---- Drivetrain ---- */
  const drivenWheels=car.wheels.filter(w=>driven(w));
  const nDriven=drivenWheels.length;
  const finalDrive=(spec.gearbox?.final??3.9)*(lowRangeEnabled()?2.6:1);
  const rpmAt=(omega,gear)=>Math.abs(omega)*(gear===-1?3.2:ratios()[gear]||0)*finalDrive*60/(2*Math.PI);
  car.shiftT=Math.max(0,(car.shiftT||0)-dt);
  const previousGear=car.gear;
  if(transMode==='manual') car.gear=manualGear;
  else if(autoLever==='R') car.gear=-1;
  else if(autoLever==='N') car.gear=0;
  else {
    if(car.gear<1||car.gear>topGear()) car.gear=1;
    // shift on road speed (not on wheelspin), with a delay to avoid hunting
    const road=Math.abs(speedFwd)/spec.radius;
    if(car.shiftT===0){
      if(car.gear<topGear()&&rpmAt(road,car.gear)>spec.redline*(0.45+0.37*input.throttle)){car.gear++;car.shiftT=shiftTime();}
      else if(car.gear>1&&(rpmAt(road,car.gear)<spec.redline*0.28||(input.throttle>0.9&&rpmAt(road,car.gear-1)<spec.redline*0.62))){car.gear--;car.shiftT=shiftTime();}
    }
  }
  if(spec.engineIdle&&transMode==='manual'&&previousGear!==car.gear&&previousGear>0&&car.gear>0)car.shiftT=shiftTime();
  reverse=(car.gear===-1);
  const gearRatio=car.gear===-1?3.2:car.gear===0?0:ratios()[car.gear];
  const totalRatio=gearRatio*finalDrive;
  const drivenOmega=drivenWheels.reduce((a,w)=>a+w.omega,0)/nDriven;
  const rpmWheels=Math.abs(drivenOmega*totalRatio)*60/(2*Math.PI);
  const idle=engineIdleRpm();
  const rpmTarget=Math.max(gearRatio?rpmWheels:0,idle+input.throttle*(gearRatio?spec.redline*.35:spec.redline-idle-50));
  /* Motor muerto: no hay ralentí — las rpm caen a 0 y ahí quedan
     hasta reparar (el tacómetro del HUD lo muestra tal cual). */
  if(!powered)car.rpm=Math.max(0,lerp(car.rpm,0,1-Math.exp(-3.5*dt)));
  else car.rpm=clamp(lerp(car.rpm,rpmTarget,1-Math.exp(-14*dt)),750,spec.redline+300);
  const x=clamp((car.rpm-750)/(spec.redline-750),0,1);
  const limiter=spec.engineIdle?
    1-sstep(spec.redline-180,spec.redline+150,Math.max(rpmWheels,car.rpm)):
    clamp((spec.redline+250-rpmWheels)/250,0,1);
  const shiftFactor=car.shiftT>shiftTime()*.78?.35:1;
  const dir=reverse?-1:1;
  /* Motor muerto por daño (06-damage) o ahogado: par CERO — el
     acelerador no responde y el coche no se mueve por sus propios
     medios (sí rueda, lo empujan y se lo puede agarrar). */
  const pitCut=car.pitLimiter&&spec.equipment?.pitSpeed&&gearRatio>0
    ?sstep(spec.equipment.pitSpeed-1.6,spec.equipment.pitSpeed,Math.max(0,speedFwd)):0;
  const engTorque=(powered?1-pitCut:0)*(0.5+0.5*hpf(engineZone()))*spec.engineTorque*input.throttle*(0.78+0.34*Math.sin(x*Math.PI*0.85))*limiter*shiftFactor*dir;
  const torquePerWheel=gearRatio?engTorque*totalRatio*0.82/nDriven:0;
  car._torquePerWheel=torquePerWheel;
  const engineBrakeMax=spec.engineTorque*(spec.engineBrakeFactor??.12)*totalRatio;
  const engBrake=gearRatio&&(!powered||input.throttle<0.05)?engineBrakeMax*clamp(rpmWheels/spec.redline,0,1)/nDriven:0;
  car.engineLoad=clamp(Math.abs(engTorque)/spec.engineTorque,0,1);
  car.engineCut=1-limiter*shiftFactor*(1-pitCut);
  car.engineOverrun=clamp(engBrake*nDriven/Math.max(1,engineBrakeMax),0,1);
  car.gearboxRPM=gearRatio?Math.abs(drivenOmega)*60/(2*Math.PI)*finalDrive:0;

  let totalSink=0,totalRut=0,contactCount=0,anyWater=false; displacedLiters=0; maxWaterDepth=0;
  fxTimer+=dt; const effectDt=fxTimer,fx=fxTimer>=1/60; if(fx)fxTimer=0; // particles at 60 Hz, not per substep
  const restLen=spec.travel+0.18;
  const staticLoad=mass*g/4;
  const racingTyre=!!tire.race;
  const tc=tractionControl(),abs=brakeAssist(),locking=diffLocked();
  let requestedDrive=0,deliveredDrive=0;

  /* ---- Pass 1: suspension ray of each wheel ---- */
  car.wheels.forEach((w,wi)=>{
    const radius=tyreRadius(w);
    w.steer=lerp(w.steer,(w.front?VD.wheelSteer(targetSteer,w.local.x,spec.wheelbase,spec.steering?.ackermann):0)+(w.corner?.toe||0)+(w.corner?.rim||0)*0.045*Math.sin(w.spinVis),1-Math.exp(-26*dt)); // steering servo, fast enough to catch a slide
    _r.copy(w.local).applyQuaternion(car.quat);
    const px=car.pos.x+_r.x, py=car.pos.y+_r.y, pz=car.pos.z+_r.z;
    w.surfaceX=px;w.surfaceZ=pz;
    const base=baseHeight(px,pz),rut=deformAt(px,pz);
    const terr=sampleTerrain(px,pz,base-rut); w.terrain=terr;
    // Bekker sinkage from the real (filtered) wheel load; soil gives way progressively
    w.loadF=lerp(w.loadF===undefined?staticLoad:w.loadF,w.contact?w.load:staticLoad,1-Math.exp(-4*dt));
    if(terr.deform<=0.01)w.sinkS=0;
    else{
      const loadP=clamp(w.loadF,staticLoad*0.5,staticLoad*6),width=tyreWidth(w);
      const cell=cellAt(px,pz),soft=terr.deform>=0.1?1:0;
      const target=Math.min(terr.deform,(1+soft*(0.2*churn[cell]-0.3*packed[cell]))*
        clamp(bekkerSink((loadP/1000)/(width*radius*0.9)*tire.pressMul,terr,width),0,0.55));
      const limit=Math.min(target,radius*.75);
      w.sinkS=w.sinkS===undefined?limit:lerp(w.sinkS,limit,1-Math.exp(-(target>w.sinkS?7:3)*dt));
    }
    w.rut=rut;
    const depth=wheelSupportDepth(rut,w.sinkS);
    w.groundY=base-depth;
    {
      const cs=Math.cos(w.steer),sn=Math.sin(w.steer);
      let hx=_fwd.x*cs+_right.x*sn, hz=_fwd.z*cs+_right.z*sn; const hl=Math.hypot(hx,hz)||1; hx/=hl; hz/=hl;
      /* ---- Pendiente montable vs PARED ----
         Una sonda solo levanta la rueda como rampa hasta la
         pendiente montable (CLIMB_MAX, 50°): lo que sube más
         empinado NO levanta la rueda — lo resuelve soilWheel
         (03-terrain) como pared, con la normal real de la cara,
         la resistencia del suelo y su rotura (breakSoil). */
      const gyBase=w.groundY;
      if(!flatDry)for(const [s,c] of PROBES){
        const qx=px+hx*s*radius, qz=pz+hz*s*radius;
        let h=baseHeight(qx,qz)-wheelSupportDepth(deformAt(qx,qz),w.sinkS);
        // lo que sube más que la pendiente montable no levanta la rueda: lo resuelve soilWheel como pared
        h=Math.min(h,gyBase+Math.tan(CLIMB_MAX)*Math.abs(s)*radius+0.02);
        const need=h-radius*(1-c);
        if(need>w.groundY)w.groundY=need;
      }
      w.hx=hx; w.hz=hz;
      w.cn=flatDry?_upNormal:slopeNormal(px,pz,radius);
    }
    findTyreSupport(w,px,py,pz,restLen+radius);
    if(w.solid){
      const t=w.hardSurface||(w.hardSurface={...TERRAINS.cement,zone:'solid'});
      t.mu=w.solid.body?.tyreGrip??0.7;t.waterY=terr.waterY;t.waterDepth=Math.max(0,t.waterY-w.groundY);
      w.terrain=t;w.cn=w.solidHit.n;w.sinkS=0;w.rut=0;w.lastX=w.skidX=undefined;
    }
    w.sink=w.solid?0:depth;
    // En una pendiente montable, intersectar el eje del amortiguador con
    // el plano tangente. Las paredes las resuelve soilWheel; conservar allí
    // la proyección vertical, como en los apoyos sobre cuerpos sólidos.
    const surface=w.solid?null:w.cn;
    const projection=surface?surface.dot(_up):_up.y;
    const height=(py-w.groundY)*(surface?.y??1);
    const dist=_up.y>.35&&projection>.35?height/projection:1e3;
    /* Tope real: la cubierta no puede subir más que lo que deja el pasarruedas del modelo
       (wheelTop, medido en 05-vehicle-visual). Lo que sobra pasa al apoyo rígido (w.over →
       soilBody), igual que antes al pasar el final de carrera: la chapa se apoya en la rueda. */
    const top=wheelTop(wi);
    const compression=w.lost?0:clamp(restLen+radius-dist,0,top);
    w.over=w.lost||dist>=1e3?0:Math.max(0,restLen+radius-dist-(top-0.02));
    const was=w.contact;
    w.contact=compression>0.001;
    w.compVel=was?clamp((compression-w.compression)/dt,-3,3):0;
    w.compression=compression;
    /* Landing capture for damper damage (applied in Pass 2): time
       airborne accumulates per wheel; on touchdown after a real
       fall (>0.12 s airborne) the wheel POINT's vertical velocity
       is recorded — car.vel plus the angular contribution
       (ω × r).y = ωz·rx − ωx·rz — so a nose-first or one-corner
       landing loads that corner's damper, not the whole car. */
    if(w.contact){
      if(!was&&(w.airT||0)>0.12&&!w.lost)
        w.landVy=car.vel.y+car.angVel.z*_r.x-car.angVel.x*_r.z;
      w.airT=0;
    } else w.airT=(w.airT||0)+dt;
  });

  /* ---- Pass 2: suspension, anti-roll bars, tyres ---- */
  car.wheels.forEach((w,wi)=>{
    const radius=tyreRadius(w);
    const isDriven=driven(w);
    const mate=car.wheels[wi^1];
    // an open diff sends the power to the missing side; limited slip or lock keep some
    const driveT=isDriven&&!w.lost?torquePerWheel*(mate.lost&&!locking?(opts.diff==='lsd'?0.5:0.12):1):0;
    const terr=w.terrain;
    // wheel + reflected driveline inertia
    const wheelInertia=0.012*radius*radius*mass;
    const Iw=wheelInertia+(isDriven?clamp(0.18*totalRatio*totalRatio/nDriven,0,45):0);
    // DYNAMICS MODULE: service brakes (front/rear bias), engine braking, and a rear-only handbrake that can lock the wheels
    const engineDrag=isDriven?engBrake:0;
    let brakeT=VD.brakeTorque({front:w.front,brake:input.brake,handbrake,mass,radius:radius,g,rearHealth:hpf('atras'),engineBrake:engineDrag,setup:spec.brakes})
      +(input.throttle<0.05&&Math.abs(speedFwd)<0.4?mass*g*radius*0.3:0); // vehículo detenido: queda frenado
    let Ft=0, stiff=0, tyreWork=0, heatSpeed=Math.abs(speedFwd), tyreWater=0,appliedDrive=driveT;
    _r.copy(w.local); _r.y-=restLen+radius-w.compression; _r.applyQuaternion(car.quat); // contact patch

    if(w.contact){
      contactCount++; totalSink+=w.sink; totalRut=Math.max(totalRut,w.rut);
      /* ---- Damper damage from hard landings (per wheel) ----
         w.landVy was captured in Pass 1 at touchdown: the wheel
         point's vertical velocity after >0.12 s airborne. Impact
         speed s maps to drop height h = s²/2g — measured bands:
         s ≤ 3.4 m/s (≈0.6 m drop) is a normal landing, no damage;
         to 6 m/s (≈1.8 m) the struck damper loses (s−3.4)·6 %
         (≤16%); to 8.5 m/s (≈3.7 m) it loses (s−6)·10 % more
         (≤41% total); beyond that (s−8.5)·12 % more — a 12 m/s
         touchdown (≈7.3 m drop) nearly blows it (−83%) — AND the
         slam goes through the whole car: every other damper loses
         10+(s−8.5)·2 % and the underbody (hp.bajos) takes
         (s−8.5)·3. The whole-car slam is applied ONCE per landing
         event (car._lastSlam, 0.3 s window): on a flat landing all
         four wheels touch within a few substeps of each other, and
         without the guard each one would re-apply the global hit
         to the other three, quadrupling it. Damage is permanent
         until repair, like dents. A damaging touchdown also kicks
         up a burst of dust/debris at the struck corner and plays
         the tiered impact thud (once per landing, _lastLandSnd). */
      if(w.landVy!==undefined){
        const s=-w.landVy; w.landVy=undefined;
        if(s>1.5)emitSurfaceImpact(terr,car.pos.x+_r.x,w.groundY,car.pos.z+_r.z,0,0,s);
        if(damageOn&&s>3.4&&w.damper!==undefined){
          let loss=(Math.min(s,6)-3.4)*6;
          if(s>6)loss+=(Math.min(s,8.5)-6)*10;
          if(s>8.5)loss+=(s-8.5)*12;
          w.damper=clamp(w.damper-loss,0,100);
          if(s>6){const c=w.corner||healthyCorner;setCorner(w,{...c,spring:Math.max(0,c.spring-(s-6)*0.045)});}
          if(s>8.5&&simTime-(car._lastSlam===undefined?-9:car._lastSlam)>0.3){
            car._lastSlam=simTime;
            for(const ow of car.wheels)if(ow!==w&&ow.damper!==undefined)ow.damper=clamp(ow.damper-(10+(s-8.5)*2),0,100);
            hp.bajos=Math.max(0,hp.bajos-(s-8.5)*3);
            checkEngineDeath();
          }
          /* Audible feedback: a landing hard enough to hurt a
             damper SLAMS — the same tiered impact one-shot body
             crashes use (playImpactSound has no gate of its own,
             so a flat four-wheel touchdown would fire it once per
             corner in consecutive substeps; car._lastLandSnd,
             0.25 s window, keeps it to one thud per landing). */
          if(simTime-(car._lastLandSnd===undefined?-9:car._lastLandSnd)>0.25){
            car._lastLandSnd=simTime;
            /* MATRIZ DE IMPACTOS (10-impact): el aterrizaje suena
               como aterrizaje — suspensión + thud, chapa solo si
               la caída es extrema — y NO como el choque genérico
               por niveles que sonaba antes (una caída alta caía
               en el nivel «choque fuerte» y sonaba a muro). */
            if(typeof impactLanding==='function')impactLanding(s,terr);
            else if(typeof playImpactSound==='function')playImpactSound(clamp(s,2.5,11));
          }
        }
      }
      const isMudTerr=isMudZone(terr.zone);
      const partner=car.wheels[wi^1];
      const bump=Math.max(0,w.compression-Math.min(spec.travel,wheelTop(wi)-0.05)); // bump-stop: arranca 5 cm antes del tope del pasarruedas
      /* Damper health feeds the suspension itself: damping scales
         1 → 0.25 as the damper dies (that corner turns soft and
         bouncy, oscillating instead of settling), and under 35%
         the spring term drops to 0.85 — the corner sags and rides
         lower, bottoming sooner. A BLOWN damper (≤10%) is worse
         still: damping falls to 0.15 (the corner bounces almost
         undamped, the tyre pattering off the ground) and the
         spring term to 0.68, so that corner sits visibly lower
         and bottoms out on bumps a healthy corner absorbs. */
      const dHealth=w.damper===undefined?100:w.damper;
      const dampF=dHealth<=0?0:dHealth<=10?0.15:0.25+0.75*(dHealth/100);
      const spring=w.corner?.spring??1;
      const springF=spring<0.10?0:(dHealth<=10?0.68:dHealth<35?0.85:1)*spring;
      let Fz=spec.spring*springF*w.compression+spec.spring*5*bump
        +(0.5+0.5*hpf('bajos'))*spec.damping*dampF*(isMudTerr?1.6:1)*w.compVel*(w.compVel>0?1:1.25)
        +(partner.lost?0:spec.spring*0.55*(w.compression-partner.compression)); // anti-roll bar
      Fz=clamp(Fz,0,mass*g*1.8);
      w.load=Fz;
      if(damageOn&&bump>0.03&&w.compVel>2.6){w.health-=(w.compVel-2.6)*bump*60;if(w.health<=0)loseWheel(wi);}
      const px=car.pos.x+_r.x, pz=car.pos.z+_r.z;
      _wr.copy(w.local).applyQuaternion(car.quat); // attach point
      { const cn=w.cn&&w.cn.dot(_up)>0.6?w.cn:_up; applyAt(_f.copy(cn).multiplyScalar(Fz),_wr); }

      // tyre frame lying on the ground plane (works on ramps and banks)
      _n.copy(w.solid||flatDry?w.cn:groundNormal(px,pz));
      const cosS=Math.cos(w.steer),sinS=Math.sin(w.steer);
      _wf.copy(_fwd).multiplyScalar(cosS).addScaledVector(_right,sinS);
      _wf.addScaledVector(_n,-_wf.dot(_n)).normalize();
      _wr.copy(_n).cross(_wf);
      pointVelocity(_wv,_r);
      const support=w.solid&&w.solid.body;
      if(support){
        tyreArm.copy(w.solidHit.p).sub(w.solid.center);
        _wv.sub(tyreAngular.copy(support.ang).cross(tyreArm).add(support.vel));
      }
      const vLong=_wv.dot(_wf), vLat=_wv.dot(_wr), travelSpeed=Math.hypot(vLong,vLat);
      const sx=w.omega*radius-vLong;
      const vRef=Math.max(2,Math.abs(vLong));
      const slipRatio=clamp(sx/vRef,-1.5,1.5);
      // instant below 1 m/s (parking stays damped), fully relaxed above 4 m/s
      const aNow=Math.atan(vLat/vRef), speed=Math.abs(vLong);
      const slipAngle=VD.relaxSlipAngle(w,aNow,speed,dt); // DYNAMICS MODULE: tyre relaxation (state lives in w.aLag)
      w.slip=slipRatio; w.slipAngle=slipAngle;

      // combined slip (friction ellipse). Loose soil peaks later than asphalt.
      const px0=car.pos.x+_r.x, pz0=car.pos.z+_r.z;
      { // tread loading / cleaning
        const clog=tire===TIRES.mud?0.55:tire===TIRES.road?1.25:1; // open lugs pack less
        const roll=Math.abs(vLong), surf=Math.abs(w.omega*radius);
        let m=w.mud||0;
        if(terr.waterY-w.groundY>0.05) m-=m*(0.9+roll*0.3)*dt; // water rinses, on any terrain
        else if(isMudTerr) m+=(1-m)*(roll*0.12+surf*0.02)*clog*dt;
        else m-=m*roll*0.025/clog*dt;
        m-=m*Math.max(0,surf-6)*0.05/clog*dt; // centrifugal self-cleaning
        w.mud=clamp(m,0,1);
      }
      const mudLoss=(w.mud||0)*(isMudTerr?0.12:0.28)*(tire===TIRES.mud?0.6:1);
      const here=cellAt(px0,pz0), slick=terr.deform>=0.1?churn[here]*(isMudTerr?0.18:0.08):0;
      const pavement=isPavement(terr.zone);
      const rainFilm=weatherFilm(terr.zone,w.cn);
      tyreWater=tyreContactWater(terr,w.groundY,w.cn);
      const wetFilm=terr.zone==='riverbed'?0:Math.max(clamp((terr.waterY-w.groundY)/.05,0,1),sstep(0,.004,rainFilm));
      const wetGrip=racingTyre&&pavement?raceWetGrip(tire,tyreWater,travelSpeed,w.pressure??1,tyreWidth(w)):
        1-wetFilm*(terr.deform<0.1?(tire.filmLoss??.28):0);
      const treadGrip=racingTyre?(pavement?tire.firmGrip:w.solid?1:tire.looseGrip):
        lerp(tire.firmGrip??1,tire.looseGrip??1,clamp(terr.deform/.30,0,1));
      const mu=treadGrip*terr.mu*(0.52+0.48*(w.pressure??1))*(1-0.15*(w.corner?.rim||0))*(!oilSpots.length?1:oilGrip(px,pz,w.solid||null))*wetGrip*tire.muMul*(1-mudLoss)*(1-slick)*VD.loadFactor(Fz,staticLoad)*w.thermalGrip;
      const onRaceSurface=racingTyre&&pavement;
      const kPeak=onRaceSurface?tire.kPeak:0.12+terr.deform*0.45;
      const aPeak=onRaceSurface?tire.aPeak:0.13+terr.deform*0.25;
      /* DYNAMICS MODULE: Magic-Formula tyre with friction ellipse. softness (0 tarmac .. 1 deep mud) sets how
         much grip is lost once sliding and how round the peak is. w.grip/w.rho feed effects (skid marks, sound). */
      VD.tyreForces({slipRatio,slipAngle,Fz,mu,kPeak,aPeak,softness:terr.deform/0.5,vRef,slideRatio:onRaceSurface?tire.slideRatio:undefined},_tf);
      Ft=_tf.Fx; let Fy=_tf.Fy; stiff=_tf.stiff; w.grip=_tf.grip; w.rho=_tf.rho;
        if(tc&&driveT){
        const sign=Math.sign(driveT);
        appliedDrive=sign*VD.assistedTorque(Math.abs(driveT),mu*Fz,Fy,radius,slipRatio*sign,kPeak*.84,vRef,Iw);
      }
      if(abs&&input.brake>0&&!(handbrake&&!w.front)&&speed>2){
        const drag=engineDrag+VD.CONFIG.brake.drag;
        brakeT=drag+VD.assistedTorque(Math.max(0,brakeT-drag),mu*Fz,Fy,radius,
          -slipRatio*Math.sign(vLong),kPeak*.85,vRef,Iw);
      }
      heatSpeed=travelSpeed;
      // La fricción calienta el caucho. El arrastre que remueve suelo
      // se calcula más abajo y no se convierte en calor del neumático.
      const patchWork=Math.max(0,Ft*sx)+Math.max(0,-Fy*vLat);
      const rubberShare=lerp(.68,.20,clamp(terr.deform/.30,0,1));
      tyreWork=patchWork*rubberShare+tire.thermal.hysteresis*Fz*travelSpeed;
      const slide=Math.hypot(sx,vLat);
      w.tyreSlide=sstep(.75,1.65,w.rho)*sstep(.65,4,slide)*sstep(.35,3,patchWork/Math.max(Fz,1));

      // soil resistances act on the vehicle, they do not spin the wheel
      const roll=Math.tanh(vLong*1.5);
      const fresh=Math.max(0,w.sinkS-Math.max(0,w.rut));
      let cRes=terr.crr+0.14*(1-(w.pressure??1))+(w.sinkS*0.6+fresh*0.4)*terr.rrSink*0.25+w.rut*0.08;
      // in mud, a locked diff (all lugs pawing together) keeps resistance below the available grip
      if(isMudTerr) cRes=Math.min(cRes,mu*(locking?0.72:1.06));
      if(!racingTyre||w.over>.02)cRes+=Math.max(0,Fz/staticLoad-2.2)*0.32; // arrastre al hacer tope
      let Fres=-cRes*Fz*roll;
      if(isMudTerr) Fres+=clamp(-vLong*(240+2600*w.sink)*(terr.deform/0.45),-0.35*Fz,0.35*Fz);
      const latResist=terr.deform>=0.3?1:terr.deform>=0.15?0.55:0.18;
      if(!onRaceSurface)Fy+=clamp(-vLat*(180+2600*w.sink)*latResist,-0.45*Fz,0.45*Fz); // empuje lateral del suelo

      // longitudinal force at the patch; lateral force slightly higher (roll centre)
      applyAt(_f.copy(_wf).multiplyScalar(Ft+Fres),_r);
      applyAt(_f.copy(_wr).multiplyScalar(Fy),_tmp.copy(_r).addScaledVector(_up,0.28));

      // Transfiere al objeto la reacción normal y el esfuerzo de tracción en el punto real.
      if(support&&(!isAnchored(support))){
        wakeBody(support);
        tyreReaction.copy(w.cn).multiplyScalar(Fz).addScaledVector(_wf,Ft+Fres).addScaledVector(_wr,Fy).multiplyScalar(-dt);
        support.vel.addScaledVector(tyreReaction,1/support.mass);
        support.ang.addScaledVector(tyreAngular.copy(tyreArm).cross(tyreReaction),1/support.inertia);
      }

      // El trabajo tangencial (N·m) deforma la huella incluso al deslizar de
      // lado. La misma potencia abre menos volumen en un material resistente.
      const patchWidth=tyreWidth(w);
      const halfLength=Math.max(patchWidth*0.35,Math.sqrt(Math.max(0.001,2*radius*Math.min(w.sinkS,radius))));
      const area=Math.max(patchWidth*2*halfLength,0.01);
      const slipPower=Math.abs(Ft*sx)+Math.abs(Fy*vLat);
      const strength=soilStrength(terr)*(1+0.45*packed[here]-0.22*churn[here]);
      w.dig=(w.dig||0)*Math.exp(-travelSpeed*dt*1.5);
      if(Number.isFinite(strength)){
        const slipDepth=slipPower*dt/(area*strength);
        w.dig=Math.min(w.dig+slipDepth*0.12,terr.deform*0.35);
      }
      if(fx&&!w.solid){
        const target=Math.min(w.sinkS+w.dig,radius*0.75,terr.deform);
        const gap=w.lastX===undefined?0:Math.hypot(px-w.lastX,pz-w.lastZ);
        const changed=w.lastX===undefined||w.lastDepth===undefined||Math.abs(target-w.lastDepth)>0.001;
        if(terr.deform>0.01&&(changed||gap>0.04)){
          const steps=gap<2?Math.max(1,Math.ceil(gap/(CELL*0.5))):1;
          for(let k=1;k<=steps;k++){
            const t=k/steps, x=steps===1?px:lerp(w.lastX,px,t),z=steps===1?pz:lerp(w.lastZ,pz,t);
            stampSoil(x,z,target,w.hx,w.hz,patchWidth/2,halfLength,false);
          }
          w.lastX=px;w.lastZ=pz;w.lastDepth=target;
        }else if(terr.deform<=0.01){w.lastX=undefined;w.lastDepth=undefined;}
        const abrasion=w.tyreSlide;
        recordTyreMark(w,terr,px,pz,patchWidth,halfLength,vLong,vLat,travelSpeed,abrasion,clamp(Fz/staticLoad,0,1.4));
        // La rejilla gruesa solo deja un halo de césped arrancado. La
        // banda precisa de arriba registra la huella en todos los pisos.
        if(terr.zone==='grass'&&abrasion>.2)
          stampSkid(px,pz,.026*abrasion,w.hx,w.hz,patchWidth);
        if(Number.isFinite(strength)){
          const shear=clamp(slipPower/(strength*area),0,8);
          workSoil(px,pz,shear*0.0025,Math.min(travelSpeed,8)*0.004/(1+shear));
        }
      }
      // rut walls: crossing or leaving a track pushes the tyre sideways
      if(!w.solid&&Math.abs(vLong)>0.5){
        const lx=_wr.x*0.4, lz=_wr.z*0.4;
        const wall=(deformAt(px+lx,pz+lz)-deformAt(px-lx,pz-lz))/0.8; // + = deeper to the right
        applyAt(_f.copy(_wr).multiplyScalar(clamp(wall*0.35,-0.15,0.15)*Fz),_tmp.copy(_r).addScaledVector(_up,0.28));
      }
      if(fx&&!w.solid){
        if(rainFilm>.001&&travelSpeed>6&&terr.waterDepth<.015)
          emitWaterTrail(px,w.groundY+.01,pz,w.hx,w.hz,vLong,vLat,w.omega*radius,rainFilm*8,radius,patchWidth,effectDt);
        else emitContactSpray(terr,px,w.groundY,pz,_wf,_wr,vLong,vLat,sx,slipPower,Fz,staticLoad,patchWidth,effectDt,Math.min(terr.deform,w.sinkS+w.dig),radius);
      }
      // implicit wheel-spin integration (stable at any grip level)
      w.omega+=dt*(appliedDrive-Ft*radius)/(Iw+dt*radius*radius*stiff);
    } else {
      w.lastX=w.lastDepth=w.skidX=undefined;w.load=0;w.slip=0;w.slipAngle=0;w.rho=0;w.tyreSlide=0;w.waterDepth=0;w.aLag=undefined;
      w.omega+=dt*(driveT-w.omega*0.6)/Iw;
    }
    requestedDrive+=Math.abs(driveT);deliveredDrive+=Math.abs(appliedDrive);
    // El agua actúa aunque la suspensión esté extendida y el neumático en el aire.
    // El punto inferior se obtiene del centro físico, no de la altura del suelo.
    if(!w.lost){
      _r.copy(w.local);_r.y-=restLen-w.compression;_r.applyQuaternion(car.quat);
      const x=car.pos.x+_r.x,z=car.pos.z+_r.z,R=radius;
      const bottom=car.pos.y+_r.y-R, water=sampleWater(_wheelWater,x,z);
      // El volumen enterrado pertenece al suelo. En la orilla sólo queda agua
      // entre el lecho deformado y la superficie, aun cuando la rueda cave más.
      const depth=Math.max(0,water.level-Math.max(bottom,water.bed));
      const top=clamp(water.level-bottom,0,2*R),buried=clamp(water.bed-bottom,0,top);
      const sub=top-buried,area=tyreArea(R,top)-tyreArea(R,buried);
      w.waterDepth=depth;
      tyreWater=Math.max(tyreWater,depth);
      const capacity=tyreWidth(w)*Math.PI*R*R*0.7,volume=tyreWidth(w)*0.7*area;
      // Fuera del agua sólo se borra la estela anterior; la sonda se crea al entrar.
      if(sub||w.waterProbe){
        pointVelocity(_wv,_r);_wv.x-=water.vx;_wv.z-=water.vz;
        const longitudinal=_wv.x*w.hx+_wv.z*w.hz,lateral=_wv.x*w.hz-_wv.z*w.hx;
        recordImmersion(waterProbe(w),water,x,z,bottom,volume,capacity,Math.max(R,tyreWidth(w))*1.6,Math.abs(w.omega*R-longitudinal),_wv.y);
        if(sub>0.02){
          anyWater=true;maxWaterDepth=Math.max(maxWaterDepth,depth);displacedLiters+=volume*1000;
          // Al perder apoyo desaparece la carga del chasis, pero queda la
          // masa de la rueda (I = m R²/2). Limita el impulso horizontal
          // de entrada para conservar la respuesta del vadeo original.
          const wheelMass=2*wheelInertia/(R*R);
          const limit=Math.max(w.contact?w.load:0,1.6*g*wheelMass);
          const along=clamp(-27*tyreWidth(w)*sub*longitudinal*Math.abs(longitudinal),-limit,limit);
          const side=clamp(-550*R*1.6*sub*lateral*Math.abs(lateral),-0.6*limit,0.6*limit);
          // Centro de área del segmento circular sumergido, medido desde la maza.
          const upper=Math.max(0,top*(2*R-top)),lower=Math.max(0,buried*(2*R-buried));
          _r.y-=2*(upper*Math.sqrt(upper)-lower*Math.sqrt(lower))/(3*Math.max(area,1e-8));
          applyAt(_f.set(along*w.hx+side*w.hz,Math.min(9810*volume*0.8,0.2*mass*g/4),along*w.hz-side*w.hx),_r);
          if(fx){
            const reach=clamp((bottom+2*R-water.level)/R+0.2,0,1);
            emitWaterTrail(x,water.level,z,w.hx,w.hz,longitudinal,lateral,w.omega*R,sub*reach,R,tyreWidth(w),effectDt);
          }
        }
      }
    }else w.waterDepth=0;
    // brakes oppose rotation and can lock the wheel, never reverse it
    const dw=brakeT*dt/(Iw+(w.contact?dt*radius*radius*stiff:0));
    const beforeBrake=Math.abs(w.omega);
    w.omega=Math.abs(w.omega)<=dw?0:w.omega-Math.sign(w.omega)*dw;
    if(!w.lost){
      const afterBrake=Math.abs(w.omega);
      const frictionShare=clamp(1-(engineDrag+VD.CONFIG.brake.drag)/Math.max(1,brakeT),0,1);
      const brakeWork=.5*Iw*(beforeBrake-afterBrake)*(beforeBrake+afterBrake)/dt*frictionShare;
      stepTyreHeat(w,dt,tire.thermal.capacity*tyreWidth(w)/tire.width,heatSpeed,w.contact,
        weatherRoadTemperature(terr.zone,w.cn,w.surfaceX,w.surfaceZ),
        tyreWater,tyreWork,brakeWork,airSpeed);
    }
    // El límite numérico depende del desarrollo más largo y del corte del motor.
    const maxOmega=Math.max(90,spec.redline*Math.PI/30/(ratios()[topGear()]*finalDrive)*1.2);
    w.omega=clamp(w.omega,-maxOmega,maxOmega);
  });
  if(requestedDrive>0)car.engineLoad*=deliveredDrive/requestedDrive;
  /* Differentials. Equal torque to independent wheels already behaves as an open
     diff; limited slip and lock add the coupling between the two sides. */
  [0,2].forEach(i=>{
    const a=car.wheels[i],b=car.wheels[i+1];
    if(!(driven(a)))return;
    if(locking){a.omega=b.omega=(a.omega+b.omega)/2;return;}
    if(opts.diff!=='lsd')return;
    // clutch pack: preload plus a share of the drive torque resists speed difference
    const Iw=0.012*spec.radius*spec.radius*mass+clamp(0.18*totalRatio*totalRatio/nDriven,0,45);
    const T=spec.roadAssist?32+.18*deliveredDrive/nDriven:90+.55*Math.abs(torquePerWheel);
    const d=(a.omega-b.omega)/2, move=Math.sign(d)*Math.min(Math.abs(d),T*dt/Iw);
    a.omega-=move;b.omega+=move;
  });
  // transfer case: front and rear axles at the same average speed (not with open centre)
  // (the handbrake decouples the rear axle from the centre coupling, as a real 4x4 does, otherwise locking the rear would lock the front too)
  if(awdEnabled()&&!handbrake&&(opts.diff!=='open'||locking)){const W=car.wheels, d=(W[0].omega+W[1].omega-W[2].omega-W[3].omega)/4;
    W[0].omega-=d;W[1].omega-=d;W[2].omega+=d;W[3].omega+=d;}
  car.wheels.forEach((w,i)=>{if(w.lost)w.omega=car.wheels[i^1].lost?0:car.wheels[i^1].omega;});
  car.wheels.forEach(w=>{w.spinVis+=w.omega*dt;});

  /* ---- Suelo contra carrocería y neumáticos (ver «SUELO CONTRA VEHÍCULO») ---- */
  const hw=spec.wid/2, hl=spec.len/2;
  const supports=[];
  car.wheels.forEach((w,i)=>{
    if(!w.solid&&!flatDry)soilWheel(w,w.hx||0,w.hz||-1,dt);
    if(!(w.over>0))return;
    const p=w.local.clone(); p.y-=restLen+tyreRadius(w)-w.compression; p.applyQuaternion(car.quat).add(car.pos);
    supports.push({p:w.solid?w.solidHit.p:p,body:w.solid&&w.solid.body,n:w.solid?w.cn:groundNormal(p.x,p.z),depth:Math.min(w.over,0.15),mu:0.8,key:'whl'+i});
  });
  soilBody(dt,supports);
  /* Bare hubs where a wheel is missing */
  let bodyTouch=0;
  for(const w of car.wheels){
    if(!w.lost||rearGone(w.local.z))continue;
    _r.set(w.local.x,-0.05-restLen+0.08-spec.radius*0.3,w.local.z).applyQuaternion(car.quat);
    const pen=groundHeight(car.pos.x+_r.x,car.pos.z+_r.z)-(car.pos.y+_r.y);
    if(pen<=0)continue;
    pointVelocity(_wv,_r);
    const N=clamp(mass*45*pen-mass*5*_wv.y,0,mass*14), vh=Math.hypot(_wv.x,_wv.z), ff=vh>1e-4?Math.min(0.32*N,mass*vh*3)/vh:0;
    applyAt(_f.set(-_wv.x*ff,N,-_wv.z*ff),_r); bodyTouch++;
    /* What the dragging hub throws up depends on the SURFACE under
       it (hubScrapeKind, 03-terrain): sparks ONLY on hard ground
       (cement / asphalt). On grass it tears up grass-and-soil
       clumps — metal on grass makes no sparks; on mud, sand and
       the riverbed it throws that material; dirt/gravel give dust.
       Colours are the zones' own, kinds reuse the particle shader
       (2 = spark, 0 = clump). */
    if(fx&&vh>1.5){
      const hx=car.pos.x+_r.x, hz=car.pos.z+_r.z, hzone=zoneAt(hx,hz), hkind=hubScrapeKind(hzone);
      const hy=car.pos.y+_r.y+0.05;
      if(hkind==='spark'){
        if(Math.random()<0.6)spawnParticle(hx,hy,hz,(Math.random()-0.5)*2.5-_wv.x*0.12,Math.random()*2.2,(Math.random()-0.5)*2.5-_wv.z*0.12,0xffc45a,0.3+Math.random()*0.25,9,{kind:2});
      } else if(Math.random()<0.45){
        emitSurfaceImpact(sampleTerrain(hx,hz),hx,hy,hz,-_wv.x/vh,-_wv.z/vh,Math.min(vh,4));
      }
    }
  }
  /* WATER -> HULL: 3x5 sample points under the body. Each gets drag opposing its velocity, buoyancy capped at
     45% of weight in total, and vertical damping. Also soft-soil ploughing. Needs only waterSurfaceAt(). */
  const cw=sampleTerrain(car.pos.x,car.pos.z);
  let hullIndex=0,leadingWet=null;
  const cellVol=spec.len*spec.wid*0.22/15;
  let subDepth=0, mudPts=0, wetPts=0;
  if(flatDry){
    for(const probe of hullProbes)if(probe.volume){probe.volume=0;probe.sampleBody=null;}
  }else for(const lx of [-hw*0.85,0,hw*0.85])for(const lz of [-hl,-hl/2,0,hl/2,hl]){
    if(rearGone(lz)){hullIndex++;continue;}
    warpFrame(_r.set(lx,chassisFloorY(),lz)).applyQuaternion(car.quat); // el plano del casco es el piso MEDIDO del modelo (03), no una constante
    const px=car.pos.x+_r.x, py=car.pos.y+_r.y, pz=car.pos.z+_r.z, soil=TERRAINS[zoneAt(px,pz)];
    const water=dryRegion?_dryWater:sampleWater(_hullWater,px,pz);
    const sub=Math.max(0,Math.min(water.level,py+0.7)-Math.max(py,water.bed));
    const pen=soil.deform>=.1?groundHeight(px,pz)-py:0;
    if(sub>0||pen>0)pointVelocity(_wv,_r);
    // Cada columna comparte volumen y posición entre Arquímedes y las ondas.
    recordImmersion(hullProbes[hullIndex++],water,px,pz,py,cellVol*sub,cellVol*0.7,Math.sqrt(spec.len*spec.wid/15),0,sub>0?_wv.y:0);
    if(sub>0&&py>baseHeight(px,pz)-1){
      const probe=hullProbes[hullIndex-1];
      if(!leadingWet||(probe.px-leadingWet.px)*car.vel.x+(probe.pz-leadingWet.pz)*car.vel.z>0)leadingWet=probe;
      wetPts++; subDepth=Math.max(subDepth,Math.min(sub,0.8));
      const vx=_wv.x-water.vx,vz=_wv.z-water.vz;
      const drag=mass*(0.05+0.045*Math.hypot(vx,_wv.y,vz))*Math.min(sub,0.4);
      const hullBuoyMax=0.45*mass*9.81/15; // whole hull can never lift more than 45% of its weight
      applyAt(_f.set(-vx*drag,Math.min(1000*9.81*cellVol*sub*0.85,hullBuoyMax)-_wv.y*mass*0.35*sub,-vz*drag),_r);
      displacedLiters+=cellVol*sub*1000;
    }
    if(pen>0){
      mudPts++;
      const k=mass*Math.min(pen,0.3)*0.9;
      applyAt(_f.set(clamp(-_wv.x*k,-mass,mass),0,clamp(-_wv.z*k,-mass,mass)),_r);
      // the hull ploughs the ground it drags through
      if(fx&&Math.hypot(_wv.x,_wv.z)>0.25) stampSoil(px,pz,Math.min(deformAt(px,pz)+pen*0.5,soil.deform*0.9),_fwd.x,_fwd.z,spec.wid/6,spec.len/10,false);
    }
  }
  if(subDepth>0.03){
    _torque.addScaledVector(car.angVel,-mass*0.6*subDepth);
    maxWaterDepth=Math.max(maxWaterDepth,subDepth);
    if(fx&&car.vel.length()>1.2&&Math.random()<0.4){
      const vx=car.vel.x-leadingWet.flowX,vz=car.vel.z-leadingWet.flowZ,speed=Math.hypot(vx,vz);
      if(speed>1.2)spawnSplashFan(leadingWet.px,leadingWet.level+0.06,leadingWet.pz,vx/speed,vz/speed,clamp(speed*0.25,0.5,1.5),0xbfe6ee,true);
    }
  }
  // mud cakes on the body from contact and wheel spray; water rinses it
  const spray=car.wheels.reduce((t,w)=>t+(!w.lost&&w.contact&&isMudZone(w.terrain.zone)?Math.min(Math.abs(w.omega*spec.radius),12):0),0);
  car.bodyMud=clamp((car.bodyMud||0)+dt*(mudPts*0.025+spray*0.0018)-dt*wetPts*0.03,0,1);
  // water over the air intake drowns the engine
  _r.set(0,0.12,-hl*0.8).applyQuaternion(car.quat);
  const intakeWet=!dryRegion&&sampleWater(_intakeWater,car.pos.x+_r.x,car.pos.z+_r.z).level>car.pos.y+_r.y;
  car.flood=clamp((car.flood||0)+(intakeWet?dt:-dt*0.35),0,1.8);
  if(car.flood>1.4&&!car.drowned){
    car.drowned=true;
    if(car.ignition&&!car.engineDead)playEngineDying();
  }else if(car.flood<=0)car.drowned=false;
  const aero=spec.aero;
  let dragArea=spec.cdA||0.75;
  const airForward=airRelative.dot(_fwd);
  if(aero&&airForward>0&&_up.y>0){
    const heights=car.wheels;
    const frontTravel=(heights[0].compression+heights[1].compression)*.5;
    const rearTravel=(heights[2].compression+heights[3].compression)*.5;
    const rideHeight=spec.clearance+mass*g/(4*spec.spring)-(frontTravel+rearTravel)*.5;
    const floor=VD.floorLoadFactor(rideHeight,rearTravel-frontTravel)*hpf('bajos')*
      sstep(0,1,contactCount/3);
    const frontWing=aero.frontWing*(partsLost.bumperF ? .14 : lerp(.3,1,hpf('frente')));
    const rearWing=aero.rearWing*(partsLost.bumperR ? .14 : lerp(.3,1,hpf('atras')));
    const frontArea=frontWing+aero.floor*aero.floorFront*floor;
    const rearArea=rearWing+aero.floor*(1-aero.floorFront)*floor;
    const q=VD.aeroDragK(1)*airForward*airForward*_up.y;
    // Cargas separadas en los ejes: la suspensión y los neumáticos reciben
    // el cabeceo y la transferencia de carga mediante los apoyos normales.
    _r.copy(_fwd).multiplyScalar(spec.wheelbase*.5);
    applyAt(_f.copy(_up).multiplyScalar(-q*frontArea),_r);
    _r.negate();
    applyAt(_f.copy(_up).multiplyScalar(-q*rearArea),_r);
    dragArea+=aero.inducedDrag*(frontArea+rearArea);
  }
  _force.addScaledVector(airRelative,-VD.aeroDragK(dragArea)*airSpeed);
  if(weather.effectiveWind>0){
    const crosswind=airRelative.dot(_right);
    const sideArea=Math.max(0,spec.len*spec.bodyH*.62-dragArea);
    _r.copy(_fwd).multiplyScalar(spec.wheelbase*.08);
    applyAt(_f.copy(_right).multiplyScalar(-VD.aeroDragK(sideArea)*crosswind*Math.abs(crosswind)),_r);
  }
  /* Integrate (semi-implicit, rotation in the body frame) */
  car.vel.addScaledVector(_force,dt/mass);
  _qi.copy(car.quat).invert();
  _torque.applyQuaternion(_qi); car.angVel.applyQuaternion(_qi);
  car.angVel.x+=_torque.x/inertia.x*dt; car.angVel.y+=_torque.y/inertia.y*dt; car.angVel.z+=_torque.z/inertia.z*dt;
  car.angVel.applyQuaternion(car.quat);
  // thick mud calms the body, only while the tyres are actually in it
  const grounded=contactCount/4;
  const mudK=isMudZone(cw.zone)?grounded:0;
  car.angVel.multiplyScalar(Math.exp(-(0.15+0.5*grounded+1.8*mudK)*dt));
  if(car.angVel.length()>6)car.angVel.setLength(6);
  if(car.pinned){car.vel.set(0,0,0);car.angVel.set(0,0,0);}
  solveWorld(dt,supports);
  car.pos.add(centerOffset());
  car.pos.addScaledVector(car.vel,dt).addScaledVector(carDyn.pv,dt);
  _tmp.copy(car.angVel).add(carDyn.pw);
  const wlen=_tmp.length();
  if(wlen>1e-6){_qi.setFromAxisAngle(_tmp.divideScalar(wlen),wlen*dt);car.quat.premultiply(_qi).normalize();}
  car.pos.sub(centerOffset());
  // safety floor
  const floorY=groundHeight(car.pos.x,car.pos.z)-(faceNormal(car.pos.x,car.pos.z,_sn).y>0.8?0.45:1.6);
  if(car.pos.y<floorY){car.pos.y=floorY;if(car.vel.y<0)car.vel.y=0;}
  /* Map limit: physical border at ±88 m (matching the visible berm ring).
     Hitting it clamps the position and kills the outward velocity with a
     soft bounce; anything that somehow leaves the WHOLE WORLD respawns
     at start (envelope guard below — it must never fire in normal
     driving anywhere).
     LIMITS ARE BY REGION, not a step function of x. The old maxZ snapped
     88→57 the instant the car crossed x=88 and maxX only knew the gate
     (|z| ≤ halfW): a car on the shoulder (z=60) driving east was
     teleported from x=1000 back to x=88 with its front destroyed, and a
     car at z=80 crossing x=88 snapped sideways 80→57. Now the speed
     sector is gate OR corridor — east of the berm within the sector's
     visible edge (|z| ≤ halfW+12 = 67, where the kerbs run, 06) — and
     its east limit is x=2171 (APRON.x1+21), the END of the sector,
     BEHIND the concrete barrier at x=2146: the barrier stops the car
     through the general wall law, the clamp is only a backstop.
     The x clamp applies FIRST and inCorridor/maxZ are recomputed from
     the clamped x before the z clamp, so a car stopped by the east
     berm (x=88, |z|>55) never sees the corridor's 67 limit. The damage
     branch stays as it was: hitting the berm at speed IS a real impact
     and must damage. The oval and Laguna borders are untouched (they
     are teleport islands by design). */
  const LIM=88;
  const inGate=Math.abs(car.pos.z)<=APRON.halfW;
  let inCorridor=car.pos.x>LIM&&Math.abs(car.pos.z)<=APRON.halfW+12;
  const oval=car.pos.x>=OVAL.minX-5;
  const lag=car.pos.x>=LAG.minX-8;
  const minX=lag?LAG.minX:oval?OVAL.minX:-LIM;
  const maxX=lag?LAG.maxX:oval?OVAL.maxX:(inGate||inCorridor)?APRON.x1+21:LIM;
  let maxZ=lag?LAG.maxZ:oval?OVAL.maxZ:(inGate||inCorridor)?APRON.halfW+12:LIM;
  for(const ax of ['x','z']){const limAx=ax==='x'?maxX:maxZ;const v=car.vel[ax]*Math.sign(car.pos[ax]);
    if((Math.abs(car.pos[ax])>limAx&&v>2.2||ax==='x'&&oval&&car.pos.x<minX&&car.vel.x< -2.2)){const n=V3();n[ax]=ax==="x"&&car.pos.x<minX?1:-Math.sign(car.pos[ax]);const nl=n.applyQuaternion(car.quat.clone().invert());
      damageAt(V3(-nl.x*spec.wid/2,0.1,-nl.z*spec.len/2),nl,Math.abs(v));}}
  if(car.pos.x>maxX){car.pos.x=maxX;if(car.vel.x>0)car.vel.x*=-0.22;car.angVel.multiplyScalar(0.72);}
  else if(car.pos.x<minX){car.pos.x=minX;if(car.vel.x<0)car.vel.x*=-0.22;car.angVel.multiplyScalar(0.72);}
  inCorridor=car.pos.x>LIM&&Math.abs(car.pos.z)<=APRON.halfW+12;
  maxZ=lag?LAG.maxZ:oval?OVAL.maxZ:(inGate||inCorridor)?APRON.halfW+12:LIM;
  if(car.pos.z>maxZ){car.pos.z=maxZ;if(car.vel.z>0)car.vel.z*=-0.22;car.angVel.multiplyScalar(0.72);}
  else if(car.pos.z<-maxZ){car.pos.z=-maxZ;if(car.vel.z<0)car.vel.z*=-0.22;car.angVel.multiplyScalar(0.72);}
  if(car.pos.x<-200||car.pos.x>LAG.maxX+200||Math.abs(car.pos.z)>LAG.maxZ+200||!isFinite(car.pos.y))resetAtChosenStart();
  simTime+=dt; collideWorld(dt);
  /* Rest detection: no throttle, all but still and supported -> freeze */
  const calm=input.throttle<0.05&&contactCount>=3&&car.vel.length()<0.35&&car.angVel.length()<0.35;
  car.restT=calm?(car.restT||0)+dt:0;
  if(calm){const k=Math.exp(-5*dt); car.vel.multiplyScalar(k); car.angVel.multiplyScalar(k);} // soil absorbs the last wobble
  if(car.restT>0.6&&car.vel.length()<0.06&&car.angVel.length()<0.06&&!BODIES.some(o=>o.onCar&&!o.rest&&(o.calmT<0.6||o.crushAcc>0.02))){
    car.asleep=true; // coche y carga se duermen juntos
    for(const o of BODIES)if(o.onCar){o.rest=true;o.vel.set(0,0,0);o.ang.set(0,0,0);}
  }
  /* Stuck detection */
  const drivenSlip=car.wheels.reduce((s,w)=>s+Math.abs(w.slip),0)/4;
  if(input.throttle>0.4&&Math.abs(speedFwd)<0.45&&drivenSlip>0.35)stuckTimer+=dt;else stuckTimer=Math.max(0,stuckTimer-dt*1.5);
  isStuck=stuckTimer>1.6;
  car._speedFwd=speedFwd; car._avgSink=contactCount?totalSink/contactCount:0; car._maxRut=totalRut; car._anyWater=anyWater||(subDepth>0.03);
  car._centerTerrain=cw;
}

