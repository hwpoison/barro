/* ======== 04 · ESCENA — renderer, cámara, luces y calidad ======== */
'use strict';

/* ---------------- SCENE ---------------- */
const container=document.getElementById('scene');
const compactRender=matchMedia('(pointer: coarse)').matches||Math.min(innerWidth,innerHeight)<=560;
const renderer=new THREE.WebGLRenderer({antialias:!compactRender});
renderer.setPixelRatio(Math.min(devicePixelRatio,compactRender?1.25:1.75));
renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.05;
container.appendChild(renderer.domElement);
const scene=new THREE.Scene();
scene.background=new THREE.Color(0x8fb8d8);
scene.fog=new THREE.Fog(0x9db8c4,90,240);
const camera=new THREE.PerspectiveCamera(62,innerWidth/innerHeight,0.1,600);
const sun=new THREE.DirectionalLight(0xfff1d6,2.6);
sun.position.set(50,70,30); sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);
sun.shadow.camera.left=-60;sun.shadow.camera.right=60;sun.shadow.camera.top=60;sun.shadow.camera.bottom=-60;sun.shadow.camera.far=220;
scene.add(sun); scene.add(sun.target);
const skyFill=new THREE.HemisphereLight(0xbfd9ea,0x5a4a33,.5);
scene.add(skyFill);
// El nivel controla la cantidad de píxeles dibujados, el alcance, las sombras,
// las partículas y las huellas. Alto es el nivel de arranque.
const GFX_PRESETS={
  bajo: {pixelRatio:1,   shadows:false, shadowMap:0,  fogNear:40, fogFar:120, far:220, particles:0.35, rutSub:1, rutRadius:0, rutLimit:0},
  medio:{pixelRatio:1.25,shadows:true,  shadowMap:compactRender?1024:2048,  fogNear:60, fogFar:180, far:360, particles:0.65, rutSub:2, rutRadius:16, rutLimit:16},
  alto: {pixelRatio:1.75,shadows:true,  shadowMap:2048,  fogNear:90, fogFar:240, far:600, particles:1, rutSub:4, rutRadius:24, rutLimit:32},
  ultra:{pixelRatio:3,   shadows:true,  shadowMap:4096,   fogNear:120,fogFar:340, far:900, particles:1.5, rutSub:4, rutRadius:32, rutLimit:48}
};
let gfxPreset='alto';
const gfxState={preset:'alto',particleRate:1};
// En Three.js modificar la anisotropía y needsUpdate recrea el almacenamiento
// de la textura. Configurar el filtro sólo al cargar conserva las fotos y mipmaps.
function trackSurfaceTexture(texture){
  texture.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
}
const surfaceSize=new THREE.Vector2();
let renderScale=1;
function setSceneResolution(p,resize=false){
  const nativeRatio=Math.min(devicePixelRatio||1,p.pixelRatio);
  const ratio=nativeRatio*renderScale;
  const capacity=renderer.getPixelRatio();
  // Sólo Ultra puede necesitar una superficie mayor. Al bajar se reutiliza
  // la superficie que ya funciona y se dibuja en un rectángulo más pequeño.
  if(nativeRatio>capacity)renderer.setPixelRatio(nativeRatio);
  if(resize)renderer.setSize(innerWidth,innerHeight);
  const backing=renderer.getPixelRatio();
  renderer.getDrawingBufferSize(surfaceSize);
  const width=Math.max(1,Math.min(surfaceSize.x,Math.floor(innerWidth*ratio)));
  const height=Math.max(1,Math.min(surfaceSize.y,Math.floor(innerHeight*ratio)));
  renderer.setViewport(0,0,width/backing,height/backing);
  renderer.setScissor(0,0,width/backing,height/backing);
  const partial=width<surfaceSize.x||height<surfaceSize.y;
  renderer.setScissorTest(partial);
  // WebGL cuenta desde abajo. Se amplía ese rectángulo hasta llenar #scene;
  // el recorte no mueve los controles ni modifica las coordenadas de la cámara.
  const style=renderer.domElement.style;
  style.position='absolute';style.left='0';style.bottom='0';style.transformOrigin='left bottom';
  container.style.overflow='hidden';
  style.transform=partial?'scale('+surfaceSize.x/width+','+surfaceSize.y/height+')':'none';
  if(typeof pMat!=='undefined')pMat.uniforms.uScale.value=330*ratio;
  if(typeof smkMat!=='undefined')smkMat.uniforms.uScale.value=330*ratio;
}
function applyGfxPreset(name){
  const p=GFX_PRESETS[name];
  if(!p||name===gfxPreset)return;
  if(typeof recordQualitySwitch==='function')recordQualitySwitch(gfxPreset,name);
  setRutQuality(GFX_PRESETS[gfxPreset],p);
  gfxPreset=name; gfxState.preset=name; gfxState.particleRate=p.particles;
  renderScale=1;
  setSceneResolution(p);
  // Mantener la luz en la misma variante GLSL evita crear una segunda
  // familia de programas para toda la escena al entrar en Bajo. Allí se
  // suspende el pase de sombras y la intensidad cero oculta el último mapa.
  const shadow=sun.shadow;
  /* El mapa de sombras se hornea en CADA cuadro en todo nivel con
     sombras, también en Medio: la malla del vehículo se dibuja desde
     la pose interpolada entre pasos de física (updateView en
     14-main) y el sol la sigue con esa misma pose, así que un mapa
     actualizado a menos ritmo (antes Medio lo refrescaba a 15 Hz)
     deja la sombra proyectada saltando en escalones detrás del
     coche, como a fotogramas bajos, aunque el juego vaya fluido.
     Medio ahorra por pixel ratio, partículas, surcos y niebla —
     no por la cadencia de la sombra. */
  renderer.shadowMap.autoUpdate=p.shadows;
  renderer.shadowMap.needsUpdate=p.shadows;
  shadow.intensity=p.shadows?1:0;
  if(p.shadows&&shadow.mapSize.x!==p.shadowMap){
    if(shadow.map){
      if(shadow.map.depthTexture){shadow.map.depthTexture.dispose();shadow.map.depthTexture=null;}
      shadow.map.dispose();shadow.map=null;
    }
    shadow.mapSize.set(p.shadowMap,p.shadowMap);
  }
  applyTerrainQuality();
  document.documentElement.dataset.graphics=name;
  updateTerrainDistance(true);
  /* Distancia de dibujo: far de cámara + niebla */
  camera.far=p.far; camera.updateProjectionMatrix();
  scene.fog.near=p.fogNear; scene.fog.far=p.fogFar;
  if(typeof syncGfxUI==='function')syncGfxUI();
}
