/* Clima de la simulación. Hora solar local y balances de humedad por material. */
'use strict';

const weatherModes={
  sun:{cloud:.05,rain:0},
  cloud:{cloud:.86,rain:0},
  drizzle:{cloud:.91,rain:.25},
  rain:{cloud:.96,rain:1},
  downpour:{cloud:.985,rain:2},
  hurricane:{cloud:1,rain:5,minWind:119/3.6}
};
// Captación y drenaje efectivos por segundo simulado. La película máxima
// se expresa en metros. El tiempo de humectación se acorta para el juego.
const weatherMaterials={
  asphalt:{capture:1.0,drain:.027,film:.011},cement:{capture:.93,drain:.036,film:.008},
  dirt:{capture:.83,drain:.018,film:0},grass:{capture:.80,drain:.020,film:0},
  gravel:{capture:.53,drain:.050,film:0},sand:{capture:.47,drain:.055,film:0},
  mudShallow:{capture:.91,drain:.017,film:0},mud:{capture:1,drain:.013,film:0},
  mudDeep:{capture:1,drain:.010,film:0},wetmud:{capture:1,drain:.012,film:0}
};
const weatherZones=Object.keys(weatherMaterials),weatherWetness=new Float64Array(weatherZones.length);
weatherZones.forEach((zone,i)=>{weatherMaterials[zone].index=i;});
const weather={
  mode:'sun',hour:13,advance:true,windSpeed:0,windFrom:0,cloud:.05,rain:0,seconds:0,driftX:0,driftZ:0,
  sun:V3(),wind:V3(),effectiveWind:0,airC:22,sunPower:1
};
const solarLatitude=36.58*Math.PI/180;
const windRoughness=.06,referenceWindLog=Math.log1p(10/windRoughness);
function windAtHeight(height){
  return Math.log1p(clamp(height,0,10)/windRoughness)/referenceWindLog;
}
// Posición solar aproximada para el solsticio boreal de verano. El eje +X
// es este y -Z norte; la hora solar local evita depender del huso del jugador.
function solarDirection(hour,out){
  const declination=23.44*Math.PI/180,ha=(hour-12)*Math.PI/12;
  const cd=Math.cos(declination),sd=Math.sin(declination),sl=Math.sin(solarLatitude),cl=Math.cos(solarLatitude);
  return out.set(-cd*Math.sin(ha),sl*sd+cl*cd*Math.cos(ha),sl*cd*Math.cos(ha)-cl*sd);
}
function wrapWeatherAngle(value,period){return ((value%period)+period)%period;}
function refreshWeatherVectors(){
  solarDirection(weather.hour,weather.sun);
  weather.sunPower=Math.max(0,weather.sun.y)*(1-.79*weather.cloud);
  weather.airC=22-2.6*weather.cloud-3.4*sstep(0,2,weather.rain)-3*(1-sstep(-.15,.16,weather.sun.y));
  const from=weather.windFrom*Math.PI/180;
  const gust=1+.13*Math.sin(weather.seconds*.93)+.07*Math.sin(weather.seconds*2.11);
  weather.effectiveWind=Math.max(weather.windSpeed,weatherModes[weather.mode].minWind??0);
  const speed=weather.effectiveWind*gust;
  weather.wind.set(-Math.sin(from)*speed,0,Math.cos(from)*speed);
}
function weatherDrying(){
  return .034*weather.sunPower+.0009*weather.effectiveWind*(1-.85*weather.cloud);
}
function advanceWeather(dt){
  weather.seconds+=dt;
  if(weather.advance)weather.hour=wrapWeatherAngle(weather.hour+dt*24/3600,24);
  const target=weatherModes[weather.mode];
  weather.cloud=lerp(weather.cloud,target.cloud,1-Math.exp(-dt/2.6));
  weather.rain=lerp(weather.rain,target.rain,1-Math.exp(-dt/1.6));
  refreshWeatherVectors();
  weather.driftX+=weather.wind.x*.65*dt;weather.driftZ+=weather.wind.z*.65*dt;
  const drying=weatherDrying();
  for(const zone of weatherZones){
    const m=weatherMaterials[zone],input=.105*weather.rain*m.capture,rate=input+m.drain+drying;
    const rest=input/rate,i=m.index;
    weatherWetness[i]+=(rest-weatherWetness[i])*(-Math.expm1(-rate*dt));
  }
}
function weatherWet(zone){
  const m=Object.hasOwn(weatherMaterials,zone)?weatherMaterials[zone]:null;
  return m?weatherWetness[m.index]:0;
}
function weatherFilm(zone,normal){
  const m=weatherMaterials[zone];if(!m?.film)return 0;
  const drainage=normal?lerp(.40,1,sstep(.985,1,normal.y)):1;
  // La macrotextura se moja primero. La lámina continua crece al saturarse.
  return m.film*weatherWetness[m.index]**4*drainage;
}
const shadeSamples=new Map(),shadeDistances=[5,14,32,67,120];
let shadeTime=-1;
function terrainSunVisible(x,z){
  if(weather.sun.y<=0)return false;
  if(weather.sun.y>.48||!Number.isFinite(x)||!Number.isFinite(z))return true;
  const minute=Math.floor(weather.hour*60);
  if(minute!==shadeTime){shadeTime=minute;shadeSamples.clear();}
  const ix=Math.round(x/4),iz=Math.round(z/4),key=ix+65536*iz;
  if(shadeSamples.has(key))return shadeSamples.get(key);
  const y=groundHeight(ix*4,iz*4)+.18;
  const visible=shadeDistances.every(d=>groundHeight(ix*4+weather.sun.x*d,iz*4+weather.sun.z*d)<y+weather.sun.y*d);
  shadeSamples.set(key,visible);
  return visible;
}
function weatherRoadTemperature(zone,normal,x,z){
  const angle=normal?Math.max(0,normal.dot(weather.sun)):Math.max(0,weather.sun.y);
  const sun=angle>0&&terrainSunVisible(x,z)?angle*(1-.79*weather.cloud):0;
  const paved=zone==='asphalt'||zone==='cement';
  return weather.airC+(paved?11:2.4)*sun-3.8*weatherWet(zone);
}
function setWeatherSettings(settings,snap=false){
  if(!settings)return;
  if(Object.hasOwn(weatherModes,settings.mode))weather.mode=settings.mode;
  if(Number.isFinite(settings.hour))weather.hour=wrapWeatherAngle(settings.hour,24);
  if(typeof settings.advance==='boolean')weather.advance=settings.advance;
  if(Number.isFinite(settings.windSpeed))weather.windSpeed=clamp(settings.windSpeed,0,50);
  if(Number.isFinite(settings.windFrom))weather.windFrom=wrapWeatherAngle(settings.windFrom,360);
  if(snap){
    const target=weatherModes[weather.mode];
    weather.cloud=target.cloud;weather.rain=target.rain;
  }
  refreshWeatherVectors();
  if(snap){
    const drying=weatherDrying();
    for(const zone of weatherZones){
      const m=weatherMaterials[zone],input=.105*weather.rain*m.capture;
      weatherWetness[m.index]=input/(input+m.drain+drying);
    }
  }
}
function captureWeather(){
  const {mode,hour,advance,windSpeed,windFrom,cloud,rain,seconds,driftX,driftZ}=weather;
  return {mode,hour,advance,windSpeed,windFrom,cloud,rain,seconds,driftX,driftZ,wet:Float32Array.from(weatherWetness)};
}
function restoreWeather(a,b,t){
  if(!a)return;
  b=b||a;
  const discrete=t<.5?a:b;
  weather.mode=discrete.mode;weather.advance=discrete.advance;
  for(const key of ['cloud','rain','seconds','windSpeed','driftX','driftZ'])weather[key]=lerp(a[key],b[key],t);
  const interpolate=(from,to,period)=>wrapWeatherAngle(from+(wrapWeatherAngle(to-from+period/2,period)-period/2)*t,period);
  weather.hour=interpolate(a.hour,b.hour,24);
  weather.windFrom=interpolate(a.windFrom,b.windFrom,360);
  for(let i=0;i<weatherWetness.length;i++)weatherWetness[i]=lerp(a.wet[i],b.wet[i],t);
  refreshWeatherVectors();
}
refreshWeatherVectors();
