/* ======== NEUMÁTICOS — balance térmico por rueda ======== */
'use strict';

function tyreTemperatureGrip(temperature,compound){
  const cold=1-sstep(compound.cold,compound.min,temperature);
  const hot=sstep(compound.max,compound.hot,temperature);
  return 1-compound.coldLoss*cold-compound.hotLoss*hot;
}
function resetTyreHeat(w){
  w.temperature=tire.thermal.start;
  w.thermalGrip=tyreTemperatureGrip(w.temperature,tire.thermal);
}

// C dT/dt = potencia interna + suma de conductancias × (Tmedio - T).
// Capacidad y conductancia efectivas de la banda, en J/K y W/K.
function stepTyreHeat(w,dt,capacity,speed,contact,roadC,waterDepth,tyreWork,brakeWork,airSpeed=speed){
  const air=6+2.1*Math.sqrt(airSpeed);
  const road=contact?4+.34*speed:0;
  const wetted=waterDepth/(waterDepth+.004);
  const water=wetted*(44+5*speed);
  const exchange=air+road+water;
  const power=tyreWork+brakeWork*.035;
  const equilibrium=(power+air*weather.airC+(road+water)*roadC)/exchange;
  w.temperature+=(equilibrium-w.temperature)*(-Math.expm1(-exchange*dt/capacity));
  w.thermalGrip=tyreTemperatureGrip(w.temperature,tire.thermal);
}
