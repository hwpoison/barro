/* Iluminación, cielo y lluvia local a la cámara. El clima físico vive en 03. */
'use strict';

const daySky=new THREE.Color(0x8fb8d8),cloudSky=new THREE.Color(0x63747c),nightSky=new THREE.Color(0x182333);
const dayFog=new THREE.Color(0x9db8c4),cloudFog=new THREE.Color(0x7b8990),nightFog=new THREE.Color(0x202e3a);
const noonLight=new THREE.Color(0xfff1d6),lowLight=new THREE.Color(0xffa15d);
const clearHemi=new THREE.Color(0xbfd9ea),overcastHemi=new THREE.Color(0xc1c9cc);
const sunEast=V3(),sunNorth=V3();
const sunDisc=new THREE.Mesh(new THREE.SphereGeometry(1.7,12,8),
  new THREE.MeshBasicMaterial({color:0xffe0a3,fog:false,depthWrite:false}));
sunDisc.visible=false;scene.add(sunDisc);
const terrainWeatherUniforms={
  uWeatherWet:{value:new THREE.Vector4()},uSoilWeatherWet:{value:0}
};

function cloudTexture(){
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=64;
  const ctx=canvas.getContext('2d'),img=ctx.createImageData(128,64);
  const hash=(x,y)=>{
    const value=Math.sin(x*127.1+y*311.7)*43758.5453;
    return value-Math.floor(value);
  };
  function noise(x,y,size){
    const a=Math.floor(x),b=Math.floor(y),u=sstep(0,1,x-a),v=sstep(0,1,y-b);
    return lerp(lerp(hash(a%size,b),hash((a+1)%size,b),u),
      lerp(hash(a%size,b+1),hash((a+1)%size,b+1),u),v);
  }
  for(let y=0;y<64;y++)for(let x=0;x<128;x++){
    const a=x/128,b=y/64,k=(y*128+x)*4;
    const cloud=noise(a*8,b*7,8)*.61+noise(a*16,b*14,16)*.27+noise(a*32,b*28,32)*.12;
    const l=Math.round(165+65*sstep(.42,.85,cloud));
    img.data[k]=l;img.data[k+1]=l+4;img.data[k+2]=l+8;
    img.data[k+3]=Math.round(255*sstep(.34,.67,cloud)*sstep(.03,.14,b)*(1-sstep(.44,.54,b)));
  }
  ctx.putImageData(img,0,0);
  const texture=new THREE.CanvasTexture(canvas);
  texture.wrapS=THREE.RepeatWrapping;texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}
const cloudsMaterial=new THREE.MeshBasicMaterial({map:cloudTexture(),side:THREE.BackSide,
  transparent:true,depthWrite:false,fog:false,opacity:0});
const cloudsMesh=new THREE.Mesh(new THREE.SphereGeometry(188,24,12),cloudsMaterial);
cloudsMesh.visible=false;cloudsMesh.frustumCulled=false;scene.add(cloudsMesh);

const rainCount=compactRender?125:245,rainSeeds=new Float32Array(rainCount*3),rainLines=new Float32Array(rainCount*6);
for(let i=0;i<rainSeeds.length;i++){
  const n=Math.sin(i*79.391+17.67)*43758.5453;
  rainSeeds[i]=n-Math.floor(n);
}
const rainGeometry=new THREE.BufferGeometry(),rainPosition=new THREE.BufferAttribute(rainLines,3);
rainPosition.setUsage(THREE.DynamicDrawUsage);
rainGeometry.setAttribute('position',rainPosition);
const rainMaterial=new THREE.LineBasicMaterial({color:0xcdddf2,transparent:true,opacity:.37,depthWrite:false});
const rainMesh=new THREE.LineSegments(rainGeometry,rainMaterial);
rainMesh.frustumCulled=false;rainMesh.visible=false;scene.add(rainMesh);

function updateRainVisuals(){
  rainMesh.visible=weather.rain>.025;
  if(!rainMesh.visible)return;
  const density=Math.sqrt(weather.rain/weatherModes.hurricane.rain);
  const n=Math.min(rainCount,Math.floor(rainCount*density)),width=28,depth=17;
  const clock=weather.seconds,fall=12;
  // Lluvia en un volumen local reutilizable. Dibuja un solo lote y se
  // reconstruye a partir del reloj restaurado cuando se usa la grabadora.
  const vx=weather.wind.x*.65,vz=weather.wind.z*.65;
  const sx=weather.driftX,sz=weather.driftZ,sy=clock*fall;
  for(let i=0;i<n;i++){
    const j=i*3,k=i*6;
    const x=wrapWeatherAngle(rainSeeds[j]*width+sx,width)-width*.5;
    const z=wrapWeatherAngle(rainSeeds[j+2]*width+sz,width)-width*.5;
    const y=wrapWeatherAngle(rainSeeds[j+1]*depth-sy,depth)-depth*.45;
    const streak=.037+.018*rainSeeds[j];
    rainLines[k]=x;rainLines[k+1]=y;rainLines[k+2]=z;
    rainLines[k+3]=x-vx*streak;rainLines[k+4]=y+fall*streak;rainLines[k+5]=z-vz*streak;
  }
  rainMesh.position.copy(camera.position);
  rainGeometry.setDrawRange(0,n*2);
  rainPosition.needsUpdate=true;rainMaterial.opacity=.22+.42*density;
}

function updateWeatherVisuals(center){
  const {sun:dir,cloud,rain}=weather;
  const day=sstep(-.18,.25,dir.y),light=sstep(-.03,.27,dir.y);
  scene.background.copy(nightSky).lerp(daySky,day).lerp(cloudSky,cloud*day*.9);
  scene.fog.color.copy(nightFog).lerp(dayFog,day).lerp(cloudFog,cloud*day*.82);
  cloudsMesh.visible=cloud>.09;
  if(cloudsMesh.visible){
    cloudsMesh.position.copy(camera.position);
    cloudsMaterial.map.offset.x=wrapWeatherAngle(weather.seconds*.001+weather.driftX*.0004,1);
    cloudsMaterial.opacity=day*cloud*.82;
  }
  const {fogNear}=GFX_PRESETS[gfxPreset];
  scene.fog.near=fogNear*(1-.83*sstep(0,weatherModes.hurricane.rain,rain));
  skyFill.color.copy(clearHemi).lerp(overcastHemi,cloud);
  skyFill.intensity=(.26+.24*day)*(1+.12*cloud);
  sun.color.copy(lowLight).lerp(noonLight,sstep(.04,.54,dir.y));
  sun.intensity=2.65*light*(1-.88*cloud);
  sun.shadow.intensity=GFX_PRESETS[gfxPreset].shadows?light*(1-.82*cloud):0;

  // Colocar la luz a lo largo del vector celeste. Ajustar al texel del
  // mapa de sombras reduce el temblor cuando la luz sigue al vehículo.
  const s=sun.shadow,c=s.camera;
  const sx=(c.right-c.left)/s.mapSize.x,sy=(c.top-c.bottom)/s.mapSize.y;
  sunEast.set(dir.z,0,-dir.x).normalize();
  sunNorth.crossVectors(dir,sunEast);
  const u=center.dot(sunEast),v=center.dot(sunNorth);
  sun.target.position.copy(center)
    .addScaledVector(sunEast,Math.round(u/sx)*sx-u)
    .addScaledVector(sunNorth,Math.round(v/sy)*sy-v);
  sun.position.copy(sun.target.position).addScaledVector(dir,95);

  sunDisc.visible=dir.y>.015&&cloud<.66;
  if(sunDisc.visible)sunDisc.position.copy(camera.position).addScaledVector(dir,175);
  terrainWeatherUniforms.uWeatherWet.value.set(weatherWet('sand'),weatherWet('grass'),weatherWet('cement'),weatherWet('asphalt'));
  terrainWeatherUniforms.uSoilWeatherWet.value=weatherWet('dirt');
  const asphaltWet=weatherWet('asphalt'),grassWet=weatherWet('grass');
  lagAsphMat.color.setHex(lagAsphMat.map?0xffffff:0x484a4b).multiplyScalar(1-.40*asphaltWet);
  lagAsphMat.roughness=lerp(.95,.38,asphaltWet);
  lagGrassMat.color.setHex(lagGrassMat.map?0xffffff:0x91815c).multiplyScalar(1-.24*grassWet);
  ovalRoadMaterial.color.setScalar(1-.30*weatherWet('cement'));
  updateRainVisuals();
}
