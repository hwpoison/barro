'use strict';
/* ================================================================
   TERRAMECHANICS — Bekker pressure–sinkage, Pacejka-style tire,
   persistent rut deformation grid, water buoyancy/drag.
   ================================================================ */
const V3=(x,y,z)=>new THREE.Vector3(x||0,y||0,z||0);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const sstep=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};

// WebGL consume el intervalo cuando dibuja. Si un parche queda fuera de
// cámara, acumulamos sus cambios en un solo intervalo hasta la siguiente carga.
function markBufferRange(attribute,first,last){
  const start=first*attribute.itemSize,end=(last+1)*attribute.itemSize;
  const pending=attribute.updateRanges[0];
  if(pending){
    const upper=Math.max(end,pending.start+pending.count);
    pending.start=Math.min(start,pending.start);pending.count=upper-pending.start;
  }else attribute.addUpdateRange(start,end-start);
  attribute.needsUpdate=true;
}
