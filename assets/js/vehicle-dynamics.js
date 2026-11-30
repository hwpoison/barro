/*==== VEHICLE DYNAMICS MODULE: BEGIN (identical to vehicle_dynamics.js; copy it out verbatim) ====*/
/* =====================================================================================
   VEHICLE DYNAMICS MODULE  (v1)  —  pure functions, no THREE.js, no DOM, no game globals
   -------------------------------------------------------------------------------------
   WHAT IT IS
     The "driving feel" layer of the mud/water vehicle sandbox, isolated so another project
     (or another agent) can drop it in. It owns everything that decides how the car behaves
     when it slides, grips, steers or brakes. It does NOT own the rigid body, suspension,
     terrain, water or rendering: those stay in the host game and only talk to this module
     through the calls listed in "INTEGRATION" below.

   PHYSICS IT IMPLEMENTS (and the real-life reason for each)
     1. Tyre force = Pacejka "Magic Formula" shape  y = sin(C·atan(B·x − E·(B·x − atan(B·x))))
        - B (stiffness) is solved so the force peaks exactly at the surface's peak slip (xp).
        - C is solved from the SLIDING RATIO: grip left when the tyre is fully sliding relative to
          its peak (sin(C·π/2) = ratio). Hard tarmac drops to ~80 % when sliding, soft soil barely
          drops. That fall-off is what makes a slide feel like a slide: once past the limit, grip
          is a little lower, so the car keeps rotating until the driver unloads it.
     2. Combined slip = friction ellipse. Longitudinal slip (wheelspin / lock) and slip angle are
        normalised by their own peak and merged into one slip vector; the force points along it.
        So braking or accelerating while turning steals lateral grip (and the other way round).
        A locked rear wheel (handbrake) keeps almost no lateral force -> the rear steps out.
     3. Load sensitivity: grip coefficient falls as vertical load rises (real tyres are not
        perfectly linear). Weight transfer therefore costs grip on the loaded side/axle.
     4. Relaxation length: a tyre needs ~0.3 m of rolling to build slip angle; modelled as a
        first-order lag on slip angle. Gives progressive, non-twitchy response, blended out at
        parking speed.
     5. Steering: road-wheel angle lock shrinks with speed (a driver cannot use 35° at 100 km/h),
        BUT when the body is sliding, the full lock becomes available again (real drifters use
        large counter-steer angles at speed).
     6. Counter-steer assist: automatically steers toward the velocity vector in proportion to
        body side-slip angle β (what a skilled driver does, what many sims offer for keyboard or
        touch input). Strength 0..1; 0 = off.
     7. Brakes: front/rear bias, optional separate handbrake (rear wheels only) that can lock them.
     8. Aero drag: F = ½ρ·CdA·v² along the velocity vector.

   UNITS: SI. metres, seconds, newtons, radians. Slip ratio is dimensionless.
   SIGN CONVENTIONS (must match the host): forward = +x_tyre; +steer / +right = turn right;
     slipAngle = atan(vLateral / vRef) with vLateral positive to the RIGHT of the tyre;
     the returned lateral force Fy opposes slip angle (negative when slipAngle is positive).

   INTEGRATION  (everything the host must call; ~6 touch points)
     VD.CONFIG                                    tweak numbers here only
     VD.tyreForces(inp, out)                      per wheel, per physics substep, after you know slip
     VD.relaxSlipAngle(state, aNow, speed, dt)    per wheel, per substep  (state = any per-wheel object)
     VD.loadFactor(Fz, Fz0)                       multiply your friction coefficient by this
     VD.steerAngle(inp)                           once per substep -> road-wheel angle (front wheels)
     VD.bodySlip(vFwd, vRight)                    side-slip angle β of the body (also for a HUD)
     VD.brakeTorque(inp)                          per wheel per substep (service + handbrake + engine brake)
     VD.aeroDragK(CdA)                            F_drag = -k · |v| · v  (k returned)
   A host that uses a different rigid-body/engine can reuse the module unchanged as long as it can
   provide: slip ratio, slip angle, vertical load, friction coefficient and the peak-slip values.
   ===================================================================================== */
const VD=(function(){
  'use strict';
  const clamp=(v,a,b)=>v<a?a:v>b?b:v;
  const lerp=(a,b,t)=>a+(b-a)*t;
  const sstep=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};

  /* ---------------------------------- tunables ---------------------------------- */
  const CONFIG={
    tyre:{
      slideRatioHard:0.80,  // grip kept when fully sliding on hard surfaces (tarmac, gravel)
      slideRatioSoft:0.97,  // ...and on soft ones (mud, deep sand): almost no fall-off
      shapeEHard:-0.5,      // Magic-Formula curvature factor E on hard surfaces (sharper peak)
      shapeESoft:0.0,       // ...and on soft ones (rounded peak)
      latGrip:1.0,          // lateral peak grip relative to longitudinal (real tyres: 0.9-1.0)
      loadSens:0.10,        // mu loss per +100 % of static load  (0 = none)
      relaxLen:0.30,        // m of rolling to build slip angle
      relaxFullSpeed:4,     // m/s above which the lag is fully applied
      relaxOffSpeed:1       // m/s below which slip angle is instantaneous (parking stays damped)
    },
    steer:{
      lockMax:0.58,         // rad, road-wheel angle at standstill (~33°)
      lockSpeedRef:13,      // m/s at which the usable lock has halved (lock = max/(1+(v/ref)^2))
      assist:0.8,           // counter-steer assist strength 0..1 (0 = off). Host may override per frame.
      assistMinSpeed:3,     // m/s forward speed below which the assist is inactive
      slideOn:0.05,         // rad  (~3°) body side-slip where assist and extra lock start
      slideFull:0.35,       // rad (~20°) where they are fully active
      assistGain:1.15,      // steer angle per radian of β (real counter-steer ≈ β + a bit)
      assistYawDamp:0.06    // rad of steer per rad/s of yaw rate that is "in excess" (stops snap-spins)
    },
    brake:{
      frontShare:0.34, rearShare:0.22, // fraction of weight·radius per axle at full pedal
      pedalGain:1.15,
      handbrake:0.45,                  // rear-only torque = factor · m·g·r  (enough to lock)
      drag:4                           // Nm of residual bearing drag per wheel
    },
    aero:{rho:1.2}
  };

  /* ---------------------------- Magic Formula, normalised ---------------------------- */
  /* y(x) with peak exactly 1 at x = 1 and y(∞) = sliding ratio s.
     C comes from s:   sin(C·π/2) = s  with C in (1,2)  ->  C = 2 − (2/π)·asin(s).
     B comes from the peak position: argument at the peak must be tan(π/(2C)).               */
  function shapeCoeffs(slideRatio,E,out){
    const C=2-(2/Math.PI)*Math.asin(clamp(slideRatio,0.5,0.999));
    const T=Math.tan(Math.PI/(2*C));
    let u=T;                                  // solve  u − E·(u − atan u) = T   (|E|<1: converges fast)
    for(let i=0;i<5;i++)u=T+E*(u-Math.atan(u));
    out.C=C; out.B=u; out.E=E; return out;    // B is for x already normalised by its peak (peak at x=1)
  }
  function mf(x,k){ // x >= 0
    const bx=k.B*x;
    return Math.sin(k.C*Math.atan(bx-k.E*(bx-Math.atan(bx))));
  }

  /* ------------------------------------ tyre forces ------------------------------------ */
  /* inp: {slipRatio, slipAngle, Fz, mu, kPeak, aPeak, softness, vRef}
       slipRatio  κ = (ωr − v_long)/vRef          (positive: wheel faster than ground -> drive force)
       slipAngle  α rad                           (see sign conventions)
       Fz         vertical load, N
       mu         peak friction coefficient already including surface, tyre, wetness, load factor
       kPeak/aPeak slip ratio / slip angle where the force peaks on this surface (soft soil: later)
       softness   0 (hard) .. 1 (soft soil): picks the sliding ratio and curve shape
       vRef       reference speed for the stiffness estimate (m/s)
     out: {Fx, Fy, stiff, rho, grip}  — reused object, no allocation.
       Fx   longitudinal force on the car from this tyre (+ forward)
       Fy   lateral force (opposes α)
       stiff dFx/dω-ish stiffness used by the host's implicit wheel-spin integration
       rho  combined normalised slip (1 = at the limit, >1 = sliding)
       grip fraction of the available grip currently used (y(rho)) — handy for skid sounds/marks */
  const _k={C:1.4,B:1,E:0};
  const _cache={s:-1,E:99,C:0,B:0};
  function tyreForces(inp,out){
    const T=CONFIG.tyre, soft=clamp(inp.softness,0,1);
    const s=lerp(inp.slideRatio??T.slideRatioHard,T.slideRatioSoft,soft), E=lerp(T.shapeEHard,T.shapeESoft,soft);
    if(_cache.s!==s||_cache.E!==E){shapeCoeffs(s,E,_k);_cache.s=s;_cache.E=E;_cache.C=_k.C;_cache.B=_k.B;}
    else{_k.C=_cache.C;_k.B=_cache.B;_k.E=E;}
    const nx=inp.slipRatio/inp.kPeak, ny=inp.slipAngle/inp.aPeak, rho=Math.hypot(nx,ny);
    // Cada dirección desarrolla fuerza según su propio deslizamiento. La
    // elipse limita la resultante por la carga disponible en ese contacto.
    // En el slick la fuerza combinada sigue la dirección del deslizamiento
    // normalizado: una rueda bloqueada conserva poca autoridad lateral.
    const coupled=inp.slideRatio!==undefined&&rho>0?mf(rho,_k)/rho:null;
    const longitudinal=coupled===null?Math.sign(nx)*mf(Math.abs(nx),_k):nx*coupled;
    const lateral=coupled===null?Math.sign(ny)*mf(Math.abs(ny),_k):ny*coupled;
    const demand=Math.hypot(longitudinal,lateral);
    const scale=inp.mu*inp.Fz/Math.max(1,demand);
    out.rho=rho; out.grip=Math.min(1,demand);
    out.Fx=scale*longitudinal;
    out.Fy=-scale*lateral*T.latGrip;
    out.stiff=inp.mu*inp.Fz*_k.C*_k.B/(inp.kPeak*inp.vRef)*Math.max(0,1-rho*0.8);
    return out;
  }
  /* multiply mu by this: grip falls with load, rises a little when the tyre is unloaded */
  function loadFactor(Fz,Fz0){return clamp(1-CONFIG.tyre.loadSens*(Fz/Fz0-1),0.8,1.08);}

  /* first-order lag of slip angle (tyre relaxation). state.aLag is kept between calls. */
  function relaxSlipAngle(state,aNow,speed,dt){
    const T=CONFIG.tyre;
    state.aLag=state.aLag===undefined?aNow:state.aLag+(aNow-state.aLag)*(1-Math.exp(-Math.max(speed,1)/T.relaxLen*dt));
    return lerp(aNow,state.aLag,sstep(T.relaxOffSpeed,T.relaxFullSpeed,speed));
  }

  /* ------------------------------------- steering ------------------------------------- */
  /* body side-slip angle β (rad): angle between where the car points and where it travels.
     Positive = the velocity vector points to the right of the nose. Only meaningful going forward. */
  function bodySlip(vFwd,vRight){return Math.atan2(vRight,Math.max(Math.abs(vFwd),0.5))*(vFwd<0?-1:1);}

  /* inp: {steer(-1..1 driver), vFwd, vRight, yawRate, bias, assist}
       yawRate  rad/s about the vertical, positive turning RIGHT (clockwise seen from above)
       bias     constant offset in rad (e.g. damaged steering pulling to one side)
       assist   optional 0..1 override of CONFIG.steer.assist
     returns road-wheel angle in rad (+ right). */
  function steerAngle(inp){
    const S=CONFIG.steer, sp=Math.abs(inp.vFwd), beta=bodySlip(inp.vFwd,inp.vRight);
    const lockMax=inp.setup?.lockMax??S.lockMax, lockRef=inp.setup?.lockSpeedRef??S.lockSpeedRef;
    const slide=sstep(S.slideOn,S.slideFull,Math.abs(beta))*(inp.vFwd>S.assistMinSpeed?1:0);
    // lock shrinks with speed, but full lock is available again once the body is sliding
    const lockSpeed=lockMax/(1+(sp/lockRef)**2);
    const lock=lerp(lockSpeed,lockMax,slide);
    let a=inp.steer*lock+(inp.bias||0);
    const k=inp.assist===undefined?S.assist:inp.assist;
    if(k>0&&slide>0){
      // steer toward the velocity vector; damp yaw that is rotating faster than the slide needs
      const target=clamp(beta*S.assistGain,-lockMax,lockMax);
      const damp=-clamp(inp.yawRate||0,-3,3)*S.assistYawDamp;
      a+=k*slide*(target+damp);
    }
    return clamp(a,-lockMax,lockMax);
  }

  /* ------------------------------------- brakes ------------------------------------- */
  /* inp: {front, brake(0..1), handbrake(bool|0..1), mass, radius, g, rearHealth(0..1), engineBrake(Nm), setup}
     returns the braking torque (Nm, magnitude) on that wheel. The host applies it against wheel rotation. */
  function brakeTorque(inp){
    const B=CONFIG.brake, g=inp.g||9.81, mgr=inp.mass*g*inp.radius;
    const setup=inp.setup;
    const share=setup?setup.capacity*(inp.front?setup.frontBias:1-setup.frontBias)/2:(inp.front?B.frontShare:B.rearShare)*B.pedalGain;
    let t=mgr*share*inp.brake*(inp.front?1:0.6+0.4*(inp.rearHealth===undefined?1:inp.rearHealth))
         +(inp.engineBrake||0)+B.drag;
    if(inp.handbrake&&!inp.front)t+=mgr*(setup?.handbrake??B.handbrake)*(inp.handbrake===true?1:inp.handbrake);
    return t;
  }
  // Par admisible según la fuerza longitudinal que queda después de girar.
  // El término de inercia acerca la rueda al objetivo de deslizamiento.
  function assistedTorque(request,capacity,lateral,radius,slip,target,vRef,inertia){
    const available=Math.sqrt(Math.max(0,capacity*capacity-lateral*lateral))*radius;
    const recovery=(target-slip)*vRef/radius*inertia*12;
    return Math.min(request,Math.max(0,available*.94+recovery));
  }

  /* ------------------------------------- aero ------------------------------------- */
  /* returns k such that F_drag = -k·|v|·v   (CdA in m², e.g. SUV ≈ 0.75, hatchback ≈ 0.65) */
  function aeroDragK(CdA){return 0.5*CONFIG.aero.rho*CdA;}

  function wheelSteer(angle,lateral,wheelbase,ackermann=0){
    if(!ackermann||!angle)return angle;
    const tangent=Math.tan(angle);
    return Math.atan(tangent/(1-ackermann*lateral*tangent/wheelbase));
  }
  function floorLoadFactor(rideHeight,rake){
    const height=sstep(.025,.070,rideHeight)*(1-.84*sstep(.105,.235,rideHeight));
    return height*(1-.32*sstep(.035,.095,Math.abs(rake)));
  }

  return {CONFIG,wheelSteer,floorLoadFactor,shapeCoeffs,mf,tyreForces,loadFactor,relaxSlipAngle,bodySlip,steerAngle,brakeTorque,assistedTorque,aeroDragK};
})();
/*==== VEHICLE DYNAMICS MODULE: END ====*/
