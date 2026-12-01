/* ======== AUDIO DE MOTOR GRABADO — capas por RPM y carga ======== */
'use strict';

const engineAudio=(()=>{
  const recordings=new Map();
  let voice=null;
  function load(path){
    if(!recordings.has(path))recordings.set(path,auDecode(path).catch(()=>null));
    return recordings.get(path);
  }
  function stop(){
    if(!voice)return;
    for(const layer of voice.layers){
      const index=auDirVoices.indexOf(layer.mix);
      if(index>=0)auDirVoices.splice(index,1);
      layer.src.stop();layer.rev.stop();
      for(const node of [layer.src,layer.rev,layer.mix.f,layer.mix.r,layer.gain])node.disconnect();
    }
    voice.filter.disconnect();
    voice.gain.disconnect();
    voice=null;
  }
  function addLayer(target,config,buffer){
    const gain=audioCtx.createGain(),f=audioCtx.createGain(),r=audioCtx.createGain();
    gain.gain.value=0;f.gain.value=1-revMix;r.gain.value=revMix;
    f.connect(gain);r.connect(gain);gain.connect(target.filter);
    const src=audioCtx.createBufferSource(),rev=audioCtx.createBufferSource();
    src.buffer=buffer;rev.buffer=auRevBuf(buffer);src.loop=rev.loop=true;
    src.connect(f);rev.connect(r);src.start();rev.start();
    const mix={f,r};auDirVoices.push(mix);
    /* Capas con archivo del banco (fs-<id>.mp3): su selección del
       mixer manda en vivo — volumen e interruptor (v131,
       10-mixer-live). Las grabaciones .wav propias no tienen
       selección y quedan con ganancia 1. */
    const fm=/fs-(\d+)\.mp3/.exec(config.path||'');
    target.layers.push({config,buffer,gain,src,rev,mix,weight:0,fs:fm?+fm[1]:0});
  }
  function select(profile){
    if(!audioCtx||voice?.profile===profile)return;
    stop();
    if(!profile?.engineLayers?.length)return;
    const filter=audioCtx.createBiquadFilter(),gain=audioCtx.createGain();
    filter.type='lowpass';filter.Q.value=.55;gain.gain.value=0;
    filter.connect(gain);gain.connect(masterGain);
    const target={profile,filter,gain,layers:[]};
    voice=target;
    for(const layer of profile.engineLayers)load(layer.path).then(buffer=>{
      if(buffer&&voice===target)addLayer(target,layer,buffer);
    });
  }
  function closest(rpm){
    let best=null;
    for(const layer of voice?.layers||[]){
      if(!best||Math.abs(Math.log(rpm/layer.config.rpm))<Math.abs(Math.log(rpm/best.config.rpm)))best=layer;
    }
    return best;
  }
  function update(t,rate,off,cockpit){
    if(!voice?.layers.length)return;
    const rpm=Math.max(1,car.rpm),load=car.engineLoad||0,overrun=car.engineOverrun||0;
    const cut=clamp(car.engineCut||0,0,1),speed=clamp(rpm/spec.redline,0,1);
    let total=0;
    for(const layer of voice.layers){
      const [a,b,c,d]=layer.config.band;
      const rise=b>a?sstep(a,b,rpm):1, fall=d>c?1-sstep(c,d,rpm):1;
      layer.weight=rise*fall;
      total+=layer.weight;
    }
    const nearest=total<=.001?closest(rpm):null;
    for(const layer of voice.layers){
      const pitch=clamp(rpm/layer.config.rpm,.13,8)*rate;
      layer.src.playbackRate.setTargetAtTime(pitch,t,.022);
      layer.rev.playbackRate.setTargetAtTime(pitch,t,.022);
      const mg=layer.fs&&typeof mixerEntryGain==='function'?mixerEntryGain({fs:layer.fs}):1;
      layer.gain.gain.setTargetAtTime((nearest?(layer===nearest?1:0):Math.sqrt(layer.weight/total))*mg,t,.045);
    }
    const race=voice.profile.race;
    const cutoff=(race?1450:1850)+3800*speed+3600*load+1250*overrun;
    const cabinFilter=cockpit&&spec.cabin ? .67 : 1;
    voice.filter.frequency.setTargetAtTime(off?240:cutoff*cabinFilter*Math.min(rate,1),t,.035);
    const volume=(race?1:.86)*(.095+.065*speed+.175*load+.043*overrun)*(1-cut*.35);
    voice.gain.gain.setTargetAtTime(off?0:volume,t,off?.07:.028);
  }
  return {select,update,closest};
})();
