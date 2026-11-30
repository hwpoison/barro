/* Controles meteorológicos y telemetría de la superficie bajo el coche. */
'use strict';

const weatherPanel=$('panelWeather');
const weatherButtons=Array.from(document.querySelectorAll('[data-weather]'));
let previousWeatherPanel='';
function changeWeather(changes){
  if(timeCtl.mode!=='live')dvrPlayLive();
  setWeatherSettings(changes);
  const {mode,hour,advance,windSpeed,windFrom}=weather;
  storePreference('weather',{mode,hour,advance,windSpeed,windFrom});
  if(weather.effectiveWind>0){car.asleep=false;car.restT=0;}
  updateWeatherPanel(true);
}
for(const button of weatherButtons)button.onclick=()=>changeWeather({mode:button.dataset.weather});
wire('weatherHour','oninput',e=>changeWeather({hour:Number(e.target.value)/60}));
wire('weatherWind','oninput',e=>changeWeather({windSpeed:Number(e.target.value)/3.6}));
wire('weatherBearing','oninput',e=>changeWeather({windFrom:Number(e.target.value)}));
wire('weatherAdvance','onclick',()=>changeWeather({advance:!weather.advance}));
function updateWeatherPanel(force=false){
  if(!weatherPanel||weatherPanel.style.display==='none')return;
  const zone=car._centerTerrain?.zone??zoneAt(car.pos.x,car.pos.z);
  const minutes=Math.floor(weather.hour*60);
  const wind=Math.round(weather.windSpeed*3.6),actualWind=Math.round(weather.effectiveWind*3.6);
  const heading=Math.round(weather.windFrom)%360;
  const wet=Math.round(weatherWet(zone)*100),temp=Math.round(weatherRoadTemperature(zone,null,car.pos.x,car.pos.z));
  let contactFilm=-1;
  for(const w of car.wheels){
    if(w.contact&&!w.lost)contactFilm=Math.max(contactFilm,tyreContactWater(w.terrain,w.groundY,w.cn));
  }
  const film=(contactFilm>=0?contactFilm:weatherFilm(zone))*1000;
  const filmText=film.toFixed(1)+' mm '+(contactFilm>=0?'máx. bajo las ruedas':'en la superficie');
  const key=[weather.mode,weather.advance,minutes,wind,actualWind,heading,zone,wet,temp,filmText].join('|');
  if(!force&&key===previousWeatherPanel)return;
  previousWeatherPanel=key;
  const text=(id,value)=>{const node=$(id);if(node.textContent!==value)node.textContent=value;};
  const values={weatherHour:minutes,weatherWind:wind,weatherBearing:heading};
  for(const id in values){
    const node=$(id);
    if(document.activeElement!==node)node.value=String(values[id]);
  }
  text('weatherClock',String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0'));
  text('weatherWindSpeed',actualWind+' km/h'+(actualWind>wind?' · mínimo del huracán':''));
  const cardinal=['N','NE','E','SE','S','SO','O','NO'][Math.round(heading/45)%8];
  text('weatherHeading',cardinal+' · '+heading+'°');
  text('weatherSurface',TERRAINS[zone]?.name||'Superficie');
  text('weatherDamp',wet+'% húmeda');
  text('weatherTemp','Suelo '+temp+' °C');
  text('weatherFilm',filmText);
  $('weatherWetFill').style.width=wet+'%';
  for(const button of weatherButtons){
    const on=button.dataset.weather===weather.mode;
    button.classList.toggle('on',on);button.setAttribute('aria-pressed',String(on));
  }
  $('weatherAdvance').classList.toggle('on',weather.advance);
  $('weatherAdvance').setAttribute('aria-pressed',String(weather.advance));
}
