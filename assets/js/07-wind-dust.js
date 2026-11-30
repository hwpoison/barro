/* Polvo ambiental por erosión eólica. La simulación visual emite parcelas
   de polvo, no granos individuales ni pérdida de volumen del terreno. */
'use strict';

// Diámetro de los granos que inician la saltación (micras), arcilla en
// porcentaje y humedad gravimétrica estimada a partir de la humedad del juego.
// En la grava solo contamos los finos sueltos entre las piedras.
const windDustSoils={
  dirt:{grain:110,clay:14,dry:.009,water:.22,roughness:.005,exposure:.48,supply:.88,tint:0xb39a79,loft:1},
  sand:{grain:185,clay:2,dry:.002,water:.16,roughness:.002,exposure:.82,supply:1,tint:0xd4bb8b,loft:.64},
  gravel:{grain:125,clay:7,dry:.006,water:.15,roughness:.012,exposure:.30,supply:.25,tint:0xaaa493,loft:.67}
};
for(const profile of Object.values(windDustSoils)){
  profile.shear=.40*profile.exposure/Math.log1p(10/profile.roughness);
  profile.capillaryLimit=.0014*profile.clay**2+.17*profile.clay;
}
function dustVaporPressureFactor(temp){
  return Math.exp(17.27*temp/(temp+237.3)); // razón respecto a 0 °C
}
function windDustPotential(profile,windSpeed,wetness,soilC,airC,rain){
  const airDensity=101325/(287.05*(airC+273.15));
  const grain=profile.grain*1e-6;
  // Shao y Lu (2000): gravedad del grano mineral y cohesión en suelo seco.
  const dryThreshold=Math.sqrt(.0123*((2650-airDensity)*9.81*grain+.0003/grain)/airDensity);
  const evaporation=dustVaporPressureFactor(soilC)/dustVaporPressureFactor(airC);
  const skinWet=wetness/(wetness+(1-wetness)*evaporation);
  // Fécan et al. (1999): la cohesión capilar aumenta por encima de w'.
  const excess=Math.max(0,100*(profile.dry+profile.water*skinWet)-profile.capillaryLimit);
  const threshold=dryThreshold*Math.sqrt(1+1.21*excess**.68);
  const shear=windSpeed*profile.shear,ratio=shear/threshold;
  const loose=profile.supply*(1-sstep(.22,.67,skinWet));
  return sstep(1,2.65,ratio)*loose*(1-sstep(.06,.72,rain));
}
const windDustPulses=8;
function emitWindDust(dt){
  const speed=weather.wind.length();
  if(speed<6||weather.rain>=.72)return;
  // Muestreo local y acotado. El reloj meteorológico se restaura con el DVR.
  const pulse=weather.seconds*windDustPulses;
  if(Math.floor(pulse+1e-8)===Math.floor(pulse-dt*windDustPulses+1e-8))return;
  const samples=compactRender?7:11,maxPuffs=compactRender?2:3;
  const range=compactRender?21:29;
  let emitted=0;
  for(let i=0;i<samples&&emitted<maxPuffs;i++){
    const angle=Math.random()*2*Math.PI,radius=2+range*Math.sqrt(Math.random());
    const x=car.pos.x+Math.cos(angle)*radius,z=car.pos.z+Math.sin(angle)*radius;
    if(!Object.hasOwn(windDustSoils,zoneAt(x,z)))continue;
    const ground=groundHeight(x,z);
    if(waterSurfaceAt(x,z,ground)>ground+.0008)continue;
    const soil=soilMaterialAt(x,z),profile=windDustSoils[soil.zone];
    const soilC=weatherRoadTemperature(soil.zone,null,x,z);
    const chance=windDustPotential(profile,speed,soil.moist??0,soilC,weather.airC,weather.rain);
    if(Math.random()>=chance)continue;
    const height=.09+Math.random()*.11,advection=windAtHeight(height)*(.72+Math.random()*.40);
    const rise=(.28+Math.random()*.55)*profile.loft;
    spawnParticle(x,ground+height,z,weather.wind.x*advection,rise,weather.wind.z*advection,profile.tint,
      (.85+Math.random()*1.20)*profile.loft,.46,
      {kind:FX_WIND_DUST,size:.55+Math.random()*.78,alpha:.10+chance*.20});
    emitted++;
  }
}
