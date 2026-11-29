'use strict';
/* ================================================================
   TERRAMECHANICS — Bekker pressure–sinkage, Pacejka-style tire,
   persistent rut deformation grid, water buoyancy/drag.
   ================================================================ */
const V3=(x,y,z)=>new THREE.Vector3(x||0,y||0,z||0);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const sstep=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};

