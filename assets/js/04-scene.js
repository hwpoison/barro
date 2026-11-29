'use strict';
/* ---------------- SCENE ---------------- */
const container=document.getElementById('scene');
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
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
scene.add(new THREE.HemisphereLight(0xbfd9ea,0x5a4a33,0.5));
// El nivel controla la cantidad de píxeles dibujados, el alcance, las sombras,
// las partículas y las huellas. Alto es el nivel de arranque.
const GFX_PRESETS={
  bajo: {pixelRatio:1,   shadows:false, shadowMap:0,  fogNear:40, fogFar:120, far:220, particles:0.35, rutSub:1, rutRadius:0, rutLimit:0},
  medio:{pixelRatio:1.25,shadows:true,  shadowMap:2048,  fogNear:60, fogFar:180, far:360, particles:0.65, rutSub:2, rutRadius:16, rutLimit:16},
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
/* Terrain mesh in blocks: one vertex per deformation cell. A rut only touches
   the vertices and normals around it, only its block is re-uploaded to the GPU,
   and blocks outside the camera are not drawn. */
const BLOCK=48; // quads per block side
const terrMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.96,metalness:0});
/* ---- Real mud textures (Poly Haven brown_mud_02, CC0 — Rob Tuytel) ----
   Texturas de barro CC0: Poly Haven — Rob Tuytel (https://polyhaven.com/a/brown_mud_02).
   Cargadas como archivos del proyecto (assets/textures/, vía
   texLoad en 01-assets: fetch + blob, no TextureLoader).
   Layered onto the mud zones only by a minimal onBeforeCompile injection
   on the standard terrain material above — no custom ShaderMaterial.
   A per-vertex attribute (aMudInfo) carries the mud mask (x: zone weight,
   feathered at the pit/bank edges) and the live rut depth (y, updated by
   the same dirty-cell refresh that moves the vertices). The diffuse photo
   is tiled by world position (3.2 m tiles, mirrored wrap) and re-scaled by
   the flat vertex colour's luminance, so the zone tint of each mud level,
   the per-cell noise and the rut darkening all survive under the photo
   detail; the photo's own roughness is reduced only where a rut has
   disturbed the soil (wetter and glossier in the ruts); the photo's normal
   map gives clump and crack relief in mud only. Outside the mud the
   terrain keeps its flat look. The diffuse gates the whole effect:
   uMudEnabled flips to 1 only when it arrives, so a missing file degrades
   to the flat look instead of black mud; the normal map and the
   packed roughness (roughUniforms below) have their own gates for
   the same reason. */
const mudUniforms={
  tMudDiff:{value:null}, tMudNorm:{value:null},
  uMudEnabled:{value:0}, uMudNormOn:{value:0}
};
{
  /* Por texLoad (01-assets): fetch + blob, NO TextureLoader —
     el canal <img> no entregaba las fotos en el equipo del
     jugador y el mundo quedaba en colores planos. */
  const mk=(file,srgb,on)=>{
    const t=texLoad('assets/textures/'+file,()=>{on();});
    t.wrapS=t.wrapT=THREE.MirroredRepeatWrapping; // mirrored tiles: no seams, less obvious repetition
    if(srgb)t.colorSpace=THREE.SRGBColorSpace;
    trackSurfaceTexture(t);
    return t;
  };
  mudUniforms.tMudDiff.value =mk('brown_mud_02_diff_1k.jpg',  true, ()=>{mudUniforms.uMudEnabled.value=1;});
  mudUniforms.tMudNorm.value =mk('brown_mud_02_normal_1k.jpg',false,()=>{mudUniforms.uMudNormOn.value=1;});
}
/* ---- Real sand, grass, cement & dirt textures (Poly Haven, CC0) ----
   Arena: sand_01 (https://polyhaven.com/a/sand_01) · Pasto:
   leafy_grass (https://polyhaven.com/a/leafy_grass) · Cemento:
   concrete_floor_02 (https://polyhaven.com/a/concrete_floor_02),
   applied to the perimeter cement track · Tierra: dirt
   (https://polyhaven.com/a/dirt — Charlotte Baglioni), tierra
   compactada polvorienta con piedritas, applied to the dirt roads,
   the NE whoops and the east test banks. Same treatment as the mud
   above: loaded from the project files (assets/textures/), layered
   by the same onBeforeCompile injection, gated per map so a missing
   file degrades to the flat zone colour. A second per-vertex
   attribute (aGndInfo: x sand, y grass, z cement, w asphalt) carries
   the zone masks — sampled from the cached zone grid on a 5×5
   stencil (±2 cells ≈ ±1 m) so every boundary feathers instead of
   ending on the zone rectangle. Sand and grass are re-scaled by the
   flat vertex colour's luminance over the photo's own mean linear
   luminance (sand 0.287, grass 0.219, measured on the embedded
   files), so zone brightness, moisture darkening and rut shading
   survive under the photo detail, exactly like the mud. The cement
   is re-scaled per channel by the flat colour over the photo's
   mean linear RGB (0.202, 0.170, 0.117), so the track's painted
   edge lines and dashed yellow centre line keep their hue under
   the concrete detail instead of washing out to grey. */
const gndUniforms={
  tSandDiff:{value:null}, tSandNorm:{value:null},
  uSandEnabled:{value:0}, uSandNormOn:{value:0},
  tGrassDiff:{value:null}, tGrassNorm:{value:null},
  uGrassEnabled:{value:0}, uGrassNormOn:{value:0},
  /* tCemRough stays loaded (but is no longer a terrain-shader
     sampler): the crash-test wall in 06-damage borrows it as its
     roughnessMap. The terrain's own cement roughness now comes
     from the shared pack below. */
  tCemDiff:{value:null}, tCemRough:{value:null}, tCemNorm:{value:null},
  uCemEnabled:{value:0}, uCemNormOn:{value:0},
  tAsphDiff:{value:null}, tAsphNorm:{value:null},
  uAsphEnabled:{value:0}, uAsphNormOn:{value:0},
  /* Dirt gets its own diffuse + normal samplers; its zone weight
     rides a separate float attribute (aDirtF) because aGndInfo's
     vec4 was already full. Its roughness adds NO sampler: the
     photo's roughness is near-uniform (mean 0.944, σ 0.01 measured
     on dirt_rough_1k.jpg), so it is a constant in the shader, the
     same treatment grass and asphalt already had. */
  tDirtDiff:{value:null}, tDirtNorm:{value:null},
  uDirtEnabled:{value:0}, uDirtNormOn:{value:0}
};
/* ---- Packed roughness (ONE sampler for three zones) ----
   The terrain fragment program used to sample 15 photo textures
   (diffuse+roughness+normal × 5 zones); with the directional
   shadow map that is 16 fragment texture units — exactly the
   WebGL2 minimum, and on drivers that report/enforce that limit
   the terrain program fails to LINK and three.js silently draws
   NO terrain at all (the whole ground vanishes, water and props
   keep rendering on their own smaller programs). The five
   roughness photos are smooth greyscale maps, so mud / sand /
   cement roughness now share one packed texture (R/G/B =
   rough_pack.jpg, generated from the three Poly Haven roughness
   files); grass, asphalt and dirt roughness are near-uniform in
   the photos (~0.95 / ~0.88 / ~0.94) and became constants in the
   shader.
   Total terrain samplers: 6 diffuse + 6 normal + 1 pack = 13,
   +1 shadow map = 14 — still under the 16-unit minimum, with two
   units to spare. (Dirt added only its diffuse and normal; its
   roughness is the constant above, NOT a thirteenth photo.) */
const roughUniforms={ tRoughPack:{value:null}, uRoughPackOn:{value:0} };
{
  const mk=(file,srgb,on)=>{
    const t=texLoad('assets/textures/'+file,()=>{on();});
    t.wrapS=t.wrapT=THREE.MirroredRepeatWrapping;
    if(srgb)t.colorSpace=THREE.SRGBColorSpace;
    trackSurfaceTexture(t);
    return t;
  };
  gndUniforms.tSandDiff.value  =mk('sand_01_diff_1k.jpg',       true, ()=>{gndUniforms.uSandEnabled.value=1;});
  gndUniforms.tSandNorm.value  =mk('sand_01_normal_1k.jpg',     false,()=>{gndUniforms.uSandNormOn.value=1;});
  gndUniforms.tGrassDiff.value =mk('leafy_grass_diff_1k.jpg',   true, ()=>{gndUniforms.uGrassEnabled.value=1;});
  gndUniforms.tGrassNorm.value =mk('leafy_grass_normal_1k.jpg', false,()=>{gndUniforms.uGrassNormOn.value=1;});
  gndUniforms.tCemDiff.value   =mk('concrete_floor_02_diff_1k.jpg',   true, ()=>{gndUniforms.uCemEnabled.value=1;});
  gndUniforms.tCemRough.value  =mk('concrete_floor_02_rough_1k.jpg',  false,()=>{});
  gndUniforms.tCemNorm.value   =mk('concrete_floor_02_nor_gl_1k.jpg', false,()=>{gndUniforms.uCemNormOn.value=1;});
  roughUniforms.tRoughPack.value=mk('rough_pack.jpg',                false,()=>{roughUniforms.uRoughPackOn.value=1;});
  /* Asfalto liso: clean_asphalt (Poly Haven, CC0 —
     https://polyhaven.com/a/clean_asphalt), fine-grained and
     smooth, for the south test pad (zone 'asphalt'). Mean linear
     luminance 0.0611, same luminance re-scale recipe. */
  gndUniforms.tAsphDiff.value  =mk('clean_asphalt_diff_1k.jpg',   true, ()=>{gndUniforms.uAsphEnabled.value=1;});
  gndUniforms.tAsphNorm.value  =mk('clean_asphalt_nor_gl_1k.jpg', false,()=>{gndUniforms.uAsphNormOn.value=1;});
  /* Tierra: dirt (Poly Haven, CC0 — Charlotte Baglioni,
     https://polyhaven.com/a/dirt). Mean linear luminance 0.087,
     measured on the embedded file with the same sRGB→linear
     recipe as the other zones. */
  gndUniforms.tDirtDiff.value  =mk('dirt_diff_1k.jpg',    true, ()=>{gndUniforms.uDirtEnabled.value=1;});
  gndUniforms.tDirtNorm.value  =mk('dirt_nor_gl_1k.jpg',  false,()=>{gndUniforms.uDirtNormOn.value=1;});
}
/* Mud mask weight for a world position: 1 inside the mud pit (x −42..−11,
   z 13..45, the same rect zoneAt uses), feathered ~2.4 m outward over the
   surrounding soil so the photo texture never ends on a hard rectangle
   edge; ~0.95 on the wet river banks (riverbed + wetmud band, RIVER
   z0−4.5 .. z1+4.5). A faint per-vertex hash breaks the feather line. */
function mudFactorAt(x,z){
  let f=0;
  const pdx=Math.max(-42-x,0,x+11), pdz=Math.max(13-z,0,z-45);
  f=Math.max(f,1-sstep(0,2.4,Math.hypot(pdx,pdz)));
  const bz0=RIVER.z0-4.5, bz1=RIVER.z1+4.5;
  const bdz=z<bz0?bz0-z:(z>bz1?z-bz1:0);
  f=Math.max(f,(1-sstep(0,2.4,bdz))*0.95);
  if(f>0){
    const n=Math.abs(Math.sin(x*3.7+z*9.13)*43758.5453)%1;
    f=clamp(f*(0.88+0.24*n),0,1);
  }
  return f;
}
terrMat.onBeforeCompile=(shader)=>{
  Object.assign(shader.uniforms,mudUniforms,gndUniforms,roughUniforms);
  shader.vertexShader=shader.vertexShader
    .replace('#include <common>','#include <common>\nattribute vec2 aMudInfo;\nvarying vec2 vMudInfo;\nvarying vec2 vMudWorld;\nattribute vec4 aGndInfo;\nvarying vec4 vGndInfo;\nattribute float aDirtF;\nvarying float vDirtF;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvMudInfo=aMudInfo;\nvMudWorld=position.xz;\nvGndInfo=aGndInfo;\nvDirtF=aDirtF;');
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>',`#include <common>
uniform sampler2D tMudDiff; uniform sampler2D tMudNorm;
uniform float uMudEnabled; uniform float uMudNormOn;
uniform sampler2D tSandDiff; uniform sampler2D tSandNorm;
uniform float uSandEnabled; uniform float uSandNormOn;
uniform sampler2D tGrassDiff; uniform sampler2D tGrassNorm;
uniform float uGrassEnabled; uniform float uGrassNormOn;
uniform sampler2D tCemDiff; uniform sampler2D tCemNorm;
uniform float uCemEnabled; uniform float uCemNormOn;
uniform sampler2D tAsphDiff; uniform sampler2D tAsphNorm;
uniform float uAsphEnabled; uniform float uAsphNormOn;
uniform sampler2D tDirtDiff; uniform sampler2D tDirtNorm;
uniform float uDirtEnabled; uniform float uDirtNormOn;
uniform sampler2D tRoughPack; uniform float uRoughPackOn;
varying vec2 vMudInfo; varying vec2 vMudWorld; varying vec4 vGndInfo; varying float vDirtF;`)
    /* Diffuse: run after color_fragment, so diffuseColor already holds
       the flat zone colour with rut darkening. The photo replaces the
       flat fill but is re-scaled by the flat luminance (photo mean
       linear luminance ~0.059), keeping zone brightness, the per-cell
       noise and the rut shading; ruts get a further dark, wet push.
       A coarse second sample of the same photo modulates brightness
       at ~45 m scale so the 3.2 m tiling does not read as a pattern
       across the pit.
       BRILLO (corrección): la fijación a la luminancia plana va
       SUAVIZADA al 50 % — cada factor es 0.5+0.5×(plano/media) en
       vez de (plano/media) a secas. La fijación completa dejaba las
       fotos demasiado oscuras en el teléfono: varias zonas planas
       son mucho más oscuras que su foto (pasto ×0,53, cemento
       ×~0,6, barro húmedo ×0,46) y el factor escalar además corría
       el tono (el canal verde del pasto caía un 37 %), mientras las
       zonas sin foto (grava) se veían brillantes en la misma luz.
       A mitad de camino la foto queda cerca de su nivel natural y
       TODA la modulación sigue pasando por el mismo factor (tinte
       de zona, humedad, surcos y derrapes oscurecen igual que
       antes, solo que alrededor de un nivel más luminoso). */
    .replace('#include <color_fragment>',`#include <color_fragment>
float mudF=vMudInfo.x*uMudEnabled;
float mudRut=vMudInfo.y;
vec2 mudUv=vMudWorld*0.3125;
vec3 mudTex=vec3(0.0);
if(mudF>0.003){
  mudTex=texture2D(tMudDiff,mudUv).rgb;
  vec3 mudMacro=texture2D(tMudDiff,mudUv*0.022+vec2(0.37,0.73)).rgb;
  float macroLum=dot(mudMacro,vec3(0.3333));
  mudTex*=clamp(0.45+0.55*(macroLum/0.059),0.7,1.3);
  float flatLum=max(dot(diffuseColor.rgb,vec3(0.3333)),0.0015);
  vec3 mudCol=mudTex*(0.5+0.5*(flatLum/0.059))*(1.0-0.28*mudRut);
  diffuseColor.rgb=mix(diffuseColor.rgb,mudCol,clamp(mudF*(0.86+0.14*mudRut),0.0,1.0));
}
/* Sand & grass photos, same recipe as the mud: tiled by world
   position, re-scaled by the flat luminance over each photo's own
   mean (sand 0.287, grass 0.219), coarse macro sample against
   tiling repetition, ruts darken the photo too. sandF/grassF and
   the UVs are declared here and reused by the roughness and
   normal chunks below. */
float sandF=vGndInfo.x*uSandEnabled;
vec2 sandUv=vMudWorld*0.3125;
if(sandF>0.003){
  vec3 sTex=texture2D(tSandDiff,sandUv).rgb;
  vec3 sMacro=texture2D(tSandDiff,sandUv*0.022+vec2(0.61,0.17)).rgb;
  sTex*=clamp(0.45+0.55*(dot(sMacro,vec3(0.3333))/0.287),0.7,1.3);
  float sFlat=max(dot(diffuseColor.rgb,vec3(0.3333)),0.0015);
  vec3 sCol=sTex*(0.5+0.5*(sFlat/0.287))*(1.0-0.30*mudRut);
  diffuseColor.rgb=mix(diffuseColor.rgb,sCol,clamp(sandF*(0.88+0.12*mudRut),0.0,1.0));
}
float grassF=vGndInfo.y*uGrassEnabled;
vec2 grassUv=vMudWorld*0.45;
if(grassF>0.003){
  vec3 gTex=texture2D(tGrassDiff,grassUv).rgb;
  vec3 gMacro=texture2D(tGrassDiff,grassUv*0.022+vec2(0.23,0.41)).rgb;
  gTex*=clamp(0.45+0.55*(dot(gMacro,vec3(0.3333))/0.219),0.7,1.3);
  float gFlat=max(dot(diffuseColor.rgb,vec3(0.3333)),0.0015);
  vec3 gCol=gTex*(0.5+0.5*(gFlat/0.219))*(1.0-0.22*mudRut);
  diffuseColor.rgb=mix(diffuseColor.rgb,gCol,clamp(grassF*0.92,0.0,1.0));
}
/* Cement photo (perimeter track), same tiling/macro recipe, but
   re-scaled PER CHANNEL by the flat colour over the photo's mean
   linear RGB (0.202, 0.170, 0.117): the slab's own grey and the
   painted white edge lines / yellow centre dashes keep their hue,
   with the worn concrete detail multiplied through them. cemF and
   cemUv are reused by the roughness and normal chunks below. */
float cemF=vGndInfo.z*uCemEnabled;
/* Smooth track edge: the grid weight alone leaves the ring's
   contour stepped at the 0.5 m cell pitch, so the cement factor
   is also faded ANALYTICALLY by radial distance to the ring
   (centre-line radius 68 m, half width 5 m — TRACK in
   03-terrain): the visible edge becomes a clean circle with a
   ~0.9 m feather no matter what the cells do. cemF is shared by
   the roughness and normal chunks, so all three fade together. */
float ringF=1.0-smoothstep(4.55,5.45,abs(length(vMudWorld)-68.0));
/* The east speed apron (APRON in 03-terrain) wears the same cement
   photo: its factor is 1 inside the slab rectangle (x 76..868,
   z ±55 — the in-map blend strip included) and feathers ~2.5 m
   outside it. cemF takes the MAX of ring and apron, so each surface
   keeps its own clean edge and neither fades the other. */
vec2 apOut=max(abs(vMudWorld-vec2(472.0,0.0))-vec2(396.0,55.0),0.0);
float apF=1.0-smoothstep(0.0,2.5,length(apOut));
cemF*=max(ringF,apF);
vec2 cemUv=vMudWorld*0.3125;
if(cemF>0.003){
  vec3 cTex=texture2D(tCemDiff,cemUv).rgb;
  vec3 cMacro=texture2D(tCemDiff,cemUv*0.022+vec2(0.13,0.59)).rgb;
  cTex*=clamp(0.45+0.55*(dot(cMacro,vec3(0.3333))/0.163),0.7,1.3);
  vec3 cCol=cTex*(vec3(0.5)+0.5*(diffuseColor.rgb/vec3(0.202,0.170,0.117)));
  diffuseColor.rgb=mix(diffuseColor.rgb,cCol,clamp(cemF*0.94,0.0,1.0));
}
/* Smooth asphalt photo (south test pad), same luminance recipe
   (photo mean 0.0611): fine grain, low relief — the pad reads as
   real worn tarmac instead of rough aggregate. */
float asphF=vGndInfo.w*uAsphEnabled;
vec2 asphUv=vMudWorld*0.3125;
if(asphF>0.003){
  vec3 aTex=texture2D(tAsphDiff,asphUv).rgb;
  vec3 aMacro=texture2D(tAsphDiff,asphUv*0.022+vec2(0.47,0.29)).rgb;
  aTex*=clamp(0.45+0.55*(dot(aMacro,vec3(0.3333))/0.0611),0.7,1.3);
  float aFlat=max(dot(diffuseColor.rgb,vec3(0.3333)),0.0015);
  vec3 aCol=aTex*(0.5+0.5*(aFlat/0.0611))*(1.0-0.25*mudRut);
  diffuseColor.rgb=mix(diffuseColor.rgb,aCol,clamp(asphF*0.94,0.0,1.0));
}
/* Dirt photo (dirt roads, NE whoops, east test banks), same
   luminance recipe (photo mean 0.087): compacted dusty earth
   with small stones; the flat colour's luminance re-scale keeps
   the road tint, the jump-ramp bands, moisture darkening and the
   dark skid lines (stampSkid folds into the vertex colour) under
   the photo detail. dirtF and dirtUv are declared here and reused
   by the roughness and normal chunks below. */
float dirtF=vDirtF*uDirtEnabled;
vec2 dirtUv=vMudWorld*0.3125;
if(dirtF>0.003){
  vec3 dTex=texture2D(tDirtDiff,dirtUv).rgb;
  vec3 dMacro=texture2D(tDirtDiff,dirtUv*0.022+vec2(0.53,0.81)).rgb;
  dTex*=clamp(0.45+0.55*(dot(dMacro,vec3(0.3333))/0.087),0.7,1.3);
  float dFlat=max(dot(diffuseColor.rgb,vec3(0.3333)),0.0015);
  vec3 dCol=dTex*(0.5+0.5*(dFlat/0.087))*(1.0-0.28*mudRut);
  diffuseColor.rgb=mix(diffuseColor.rgb,dCol,clamp(dirtF*(0.88+0.12*mudRut),0.0,1.0));
}`)
    /* Roughness: untouched mud stays MATTE — the photo's own
       roughness (~0.95) at full strength, barely mixed in. Only mud
       the wheels have actually disturbed (mudRut, the live rut depth
       carried in aMudInfo.y) turns wet: its roughness is scaled down
       toward gloss and mixed in strongly. No rut, no sheen — the pit
       does not wear a uniform wet film. */
    .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
/* Roughness photos for mud / sand / cement come from ONE packed
   texture (R/G/B channels, sampled once — all three zones tile at
   the same 0.3125 scale, so mudUv serves for all). Grass,
   asphalt and dirt roughness are near-uniform in their photos,
   so they use constants (0.95 / 0.88 / 0.94) instead of three
   more samplers. */
if(uRoughPackOn>0.5){
  vec3 roughPack=texture2D(tRoughPack,mudUv).rgb;
  if(mudF>0.003){
    float wet=smoothstep(0.04,0.55,mudRut);
    float mudRough=roughPack.r*mix(1.0,0.38,wet);
    roughnessFactor=mix(roughnessFactor,clamp(mudRough,0.08,1.0),mudF*mix(0.35,0.92,wet));
  }
  if(sandF>0.003){
    float wetS=smoothstep(0.04,0.55,mudRut);
    float sRough=roughPack.g*mix(1.0,0.6,wetS);
    roughnessFactor=mix(roughnessFactor,clamp(sRough,0.08,1.0),sandF*mix(0.4,0.85,wetS));
  }
  if(cemF>0.003){
    roughnessFactor=mix(roughnessFactor,clamp(roughPack.b,0.08,1.0),cemF*0.7);
  }
}
if(grassF>0.003){
  roughnessFactor=mix(roughnessFactor,0.95,grassF*0.55);
}
if(asphF>0.003){
  roughnessFactor=mix(roughnessFactor,0.88,asphF*0.75);
}
if(dirtF>0.003){
  float wetD=smoothstep(0.04,0.55,mudRut);
  roughnessFactor=mix(roughnessFactor,0.94*mix(1.0,0.7,wetD),dirtF*mix(0.5,0.85,wetD));
}`)
    /* Normal detail: terrain is an up-facing heightfield, so the
       tangent frame is world X/Z; perturb the shading normal with
       the photo's clumps and cracks, mud zones only. */
    .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
if(mudF>0.003&&uMudNormOn>0.5){
  vec3 mudN=texture2D(tMudNorm,mudUv).rgb*2.0-1.0;
  vec3 mudWorldN=normalize(vec3(mudN.x*0.55,mudN.z,-mudN.y*0.55));
  normal=normalize(mix(normal,mudWorldN,mudF*0.55));
}
if(sandF>0.003&&uSandNormOn>0.5){
  vec3 sN=texture2D(tSandNorm,sandUv).rgb*2.0-1.0;
  vec3 sWN=normalize(vec3(sN.x*0.45,sN.z,-sN.y*0.45));
  normal=normalize(mix(normal,sWN,sandF*0.5));
}
if(grassF>0.003&&uGrassNormOn>0.5){
  vec3 gN=texture2D(tGrassNorm,grassUv).rgb*2.0-1.0;
  vec3 gWN=normalize(vec3(gN.x*0.5,gN.z,-gN.y*0.5));
  normal=normalize(mix(normal,gWN,grassF*0.5));
}
if(cemF>0.003&&uCemNormOn>0.5){
  vec3 cN=texture2D(tCemNorm,cemUv).rgb*2.0-1.0;
  vec3 cWN=normalize(vec3(cN.x*0.4,cN.z,-cN.y*0.4));
  normal=normalize(mix(normal,cWN,cemF*0.45));
}
if(asphF>0.003&&uAsphNormOn>0.5){
  vec3 aN=texture2D(tAsphNorm,asphUv).rgb*2.0-1.0;
  vec3 aWN=normalize(vec3(aN.x*0.3,aN.z,-aN.y*0.3));
  normal=normalize(mix(normal,aWN,asphF*0.35));
}
if(dirtF>0.003&&uDirtNormOn>0.5){
  vec3 dN=texture2D(tDirtNorm,dirtUv).rgb*2.0-1.0;
  vec3 dWN=normalize(vec3(dN.x*0.45,dN.z,-dN.y*0.45));
  normal=normalize(mix(normal,dWN,dirtF*0.45));
}`);
};
terrMat.customProgramCacheKey=()=>'terrain-gnd-v8';
const NV=GRID_N*GRID_N, baseH=new Float32Array(NV), baseCol=new Float32Array(NV*3);
const cellPos=i=>(i+0.5)*CELL-WORLD/2;
/* Zone index per grid cell, computed ONCE. zoneAt is comparatively
   expensive (ramp profiles with pow(), the river loop) and startup
   needs it per cell for the vertex colours AND nine times per cell
   for the sand/grass photo weights — calling it live for the
   weights alone measured ~6 s of extra startup. Everything
   grid-based reads this cache instead. */
const ZONE_NAMES=Object.keys(TERRAINS);
const zoneGrid=new Uint8Array(NV);
for(let gz=0;gz<GRID_N;gz++)for(let gx=0;gx<GRID_N;gx++)
  zoneGrid[gz*GRID_N+gx]=ZONE_NAMES.indexOf(zoneAt(cellPos(gx),cellPos(gz)));
{
  const c=new THREE.Color();
  for(let gz=0;gz<GRID_N;gz++)for(let gx=0;gx<GRID_N;gx++){
    const x=cellPos(gx),z=cellPos(gz),i=gz*GRID_N+gx;
    baseH[i]=baseHeight(x,z);
    const v=0.92+0.16*((Math.sin(x*12.9898+z*78.233)*43758.5453)%1+1)%1*0.5;
    c.setHex(TERRAINS[ZONE_NAMES[zoneGrid[i]]].color).multiplyScalar(clamp(v,0.85,1.1));
    /* Jump ramps get their own unmistakable finish — pale packed
       earth with dark transverse bands and dark edge strips — so
       they read as built ramps against the dirt road instead of
       blending into it (same 'dirt' zone colour as the road). */
    if(rampHeightAt(x,z)>0.02){
      const s=z>-15?RAMP.baseS-z:z-RAMP.baseN; // metres up the slope
      const edge=Math.abs(x-RAMP.x)>RAMP.halfW-0.55;
      const band=Math.floor(s/1.05)%2===0;
      c.setHex(edge?0x6e5230:(band?0xa5824f:0x93743f)).multiplyScalar(clamp(v,0.9,1.08));
    }
    /* Cement track finish: pale edge lines and a dashed yellow
       centre line painted into the vertex colours (the slab colour
       itself comes from the 'cement' zone above), so the ring reads
       as a built track — levels and corner ramps included — against
       the grass around it. */
    if(ZONE_NAMES[zoneGrid[i]]==='cement'){
      const td=trackDist(x,z);
      const arc=trackAngleDeg(x,z)*Math.PI/180*TRACK.R; // metres travelled along the ring
      if(td>4.05)c.setHex(0xd9d9d2).multiplyScalar(clamp(v,0.92,1.05));
      else if(td<0.38&&Math.floor(arc/3.2)%2===0)c.setHex(0xc9a83c).multiplyScalar(clamp(v,0.9,1.05));
    }
    baseCol[i*3]=c.r;baseCol[i*3+1]=c.g;baseCol[i*3+2]=c.b;
  }
}
/* Sand / grass / cement / asphalt photo weights per grid vertex
   (x: sand, y: grass, z: cement, w: asphalt): fraction of a
   stencil of the cached zone grid in each zone, so the photo
   blend feathers across every zone boundary instead of stopping
   at the zone rectangles. Sand, grass and asphalt use a 5×5
   stencil (±2 cells ≈ ±1 m); the cement ring uses a wider 9×9
   stencil (±4 cells ≈ ±2 m) so its contour is not stepped at
   the cell pitch — and the fragment shader additionally fades
   it analytically by radius (see cemF above). Static: computed
   once here, copied into each block's aGndInfo attribute below. */
const gndW=new Float32Array(NV*4);
/* Dirt photo weight per grid vertex, same 5×5 stencil as sand /
   grass / asphalt, but in its OWN array: aGndInfo's vec4 was
   already full, so the dirt weight rides the separate aDirtF
   float attribute into the shader. */
const dirtW=new Float32Array(NV);
{
  const sandI=ZONE_NAMES.indexOf('sand'), grassI=ZONE_NAMES.indexOf('grass'), cemI=ZONE_NAMES.indexOf('cement'), asphI=ZONE_NAMES.indexOf('asphalt'), dirtI=ZONE_NAMES.indexOf('dirt');
  for(let gz=0;gz<GRID_N;gz++)for(let gx=0;gx<GRID_N;gx++){
    let s=0,g=0,a=0,d=0;
    for(let oz=-2;oz<=2;oz++)for(let ox=-2;ox<=2;ox++){
      const zn=zoneGrid[clamp(gz+oz,0,GRID_N-1)*GRID_N+clamp(gx+ox,0,GRID_N-1)];
      if(zn===sandI)s++; else if(zn===grassI)g++; else if(zn===asphI)a++; else if(zn===dirtI)d++;
    }
    let c=0;
    for(let oz=-4;oz<=4;oz++)for(let ox=-4;ox<=4;ox++){
      if(zoneGrid[clamp(gz+oz,0,GRID_N-1)*GRID_N+clamp(gx+ox,0,GRID_N-1)]===cemI)c++;
    }
    const i=gz*GRID_N+gx;
    gndW[i*4]=s/25; gndW[i*4+1]=g/25; gndW[i*4+2]=c/81; gndW[i*4+3]=a/25;
    dirtW[i]=d/25;
  }
}
function setNormal(arr,o,gx,gz){
  const l=gz*GRID_N+Math.max(0,gx-1), r=gz*GRID_N+Math.min(GRID_N-1,gx+1);
  const d=Math.max(0,gz-1)*GRID_N+gx, u=Math.min(GRID_N-1,gz+1)*GRID_N+gx;
  const nx=(baseH[l]-deform[l])-(baseH[r]-deform[r]), nz=(baseH[d]-deform[d])-(baseH[u]-deform[u]), ny=2*CELL;
  const k=1/Math.hypot(nx,ny,nz); arr[o]=nx*k;arr[o+1]=ny*k;arr[o+2]=nz*k;
}
const blocks=[], NB=Math.ceil((GRID_N-1)/BLOCK);
for(let bz=0;bz<NB;bz++)for(let bx=0;bx<NB;bx++){
  const x0=bx*BLOCK,z0=bz*BLOCK,w=Math.min(BLOCK,GRID_N-1-x0),h=Math.min(BLOCK,GRID_N-1-z0),W=w+1;
  blocks.push({x0,z0,w,h,g:null,m:null,fullIndex:null,firstDirty:Infinity,lastDirty:-1});
}
function openHomeBlock(b){
  const {x0,z0,w,h}=b,W=w+1;
  const pos=new Float32Array(W*(h+1)*3),nor=new Float32Array(pos.length),col=new Float32Array(pos.length),mud=new Float32Array(W*(h+1)*2),gnd=new Float32Array(W*(h+1)*4),dirt=new Float32Array(W*(h+1)),idx=[];
  for(let j=0;j<=h;j++)for(let i=0;i<=w;i++){
    const gx=x0+i,gz=z0+j,c=gz*GRID_N+gx,o=(j*W+i)*3;
    pos[o]=cellPos(gx);pos[o+1]=baseH[c]-deform[c];pos[o+2]=cellPos(gz);
    if(deform[c]||churn[c]||skid[c])dirtyCells.add(c);
    mud[(j*W+i)*2]=mudFactorAt(pos[o],pos[o+2]); // x: mud mask (static); y: rut depth, filled by the refresh
    gnd[(j*W+i)*4]=gndW[c*4]; gnd[(j*W+i)*4+1]=gndW[c*4+1]; gnd[(j*W+i)*4+2]=gndW[c*4+2]; gnd[(j*W+i)*4+3]=gndW[c*4+3]; // x: sand, y: grass, z: cement, w: asphalt weights (static)
    dirt[j*W+i]=dirtW[c]; // dirt photo weight (static, own attribute — aGndInfo vec4 was full)
    col.set(baseCol.subarray(c*3,c*3+3),o); setNormal(nor,o,gx,gz);
    if(i<w&&j<h){const p=j*W+i;idx.push(p,p+W,p+1,p+W,p+W+1,p+1);}
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(pos,3));
  g.setAttribute('normal',new THREE.BufferAttribute(nor,3));
  g.setAttribute('color',new THREE.BufferAttribute(col,3));
  g.setAttribute('aMudInfo',new THREE.BufferAttribute(mud,2));
  g.setAttribute('aGndInfo',new THREE.BufferAttribute(gnd,4));
  g.setAttribute('aDirtF',new THREE.BufferAttribute(dirt,1));
  g.setIndex(idx); g.computeBoundingSphere(); g.boundingSphere.radius+=0.8;
  const m=new THREE.Mesh(g,apronMaterials());m.receiveShadow=true;scene.add(m);
  Object.assign(b,{m,g,fullIndex:g.index,firstDirty:Infinity,lastDirty:-1});
  rutSelectionDirty=true;lastTerrainX=Infinity;
}
/* ---- Pista de velocidad: the east apron slab mesh ----
   The deformation grid (and its block meshes above) ends at the
   world edge x=94.75; the apron is a SEPARATE static mesh that
   starts exactly on that edge column and runs east past the slab's
   end. Every vertex height is baseHeight(x,z) — the same function
   the physics reads — so the drawn slab IS the driven slab: flat 0
   on the cement, feathered at its long edges, following the natural
   ground over the gravel shoulders and the eastern run-off, and
   tucked 1.5 m under at its outer borders so no edge floats over
   the void. It wears the terrain material itself (terrMat):
   aGndInfo carries cement weight 1 on the slab (the shader's
   analytic apron factor, keyed to the same rectangle, does the
   photo fade), aMudInfo / aDirtF stay 0 — no mud mask, no ruts,
   ever. Vertex colours repeat the ring's finish with pale edge
   lines. Static: it never joins dirtyCells /
   refreshDeformedVertices, and the DVR has no state for it. */
// Una sola malla para el carril de 2 km. Barras cada 100 m y dos
// líneas transversales a 70 m entre sí para ensayar frenadas.
{
  const vertices=[];
  function stripe(x,z,w,d){
    const y=baseHeight(x,z)+.025;
    for(const [a,b] of [[0,0],[0,1],[1,0],[1,0],[0,1],[1,1]])vertices.push(x+a*w,y,z+b*d);
  }
  for(let x=100;x<2100;x+=10){stripe(x,14,6,.16);stripe(x,22,6,.16);}
  for(let x=100;x<=2100;x+=100)stripe(x,14,.32,2);
  stripe(100,14,.45,8);stripe(1800,14,.45,8);stripe(1870,14,.45,8);
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  scene.add(new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:0xece7c6})));
}
// Una malla estática para pista, líneas y arcenes. Los vértices consultan
// la misma función de altura que el contacto de las cuatro ruedas.
{
  function buildOvalSector(){
  const group=new THREE.Group();
  const o=OVAL, rows=[], pos=[], colors=[], indices=[];
  function section(x,z,nx,nz){rows.push([x,z,nx,nz]);}
  for(let i=0;i<96;i++)section(o.left+(o.right-o.left)*i/96,o.radius,0,1);
  for(let i=0;i<144;i++){const a=Math.PI*i/144;section(o.right+o.radius*Math.sin(a),o.radius*Math.cos(a),Math.sin(a),Math.cos(a));}
  for(let i=0;i<96;i++)section(o.right-(o.right-o.left)*i/96,-o.radius,0,-1);
  for(let i=0;i<144;i++){const a=Math.PI*i/144;section(o.left-o.radius*Math.sin(a),-o.radius*Math.cos(a),-Math.sin(a),-Math.cos(a));}
  function band(d,e,color){
    const first=pos.length/3,c=new THREE.Color(color);
    for(const [x,z,nx,nz] of rows)for(const r of [d,e]){
      const px=x+nx*r,pz=z+nz*r;pos.push(px,ovalHeight(px,pz),pz);colors.push(c.r,c.g,c.b);
    }
    for(let i=0;i<rows.length;i++){const a=first+2*i,b=first+2*((i+1)%rows.length);indices.push(a,a+1,b,b,a+1,b+1);}
  }
  const w=o.half;
  for(let i=o.shoulder;i>0;i--)band(-w-i,-w-i+1,0x938974);
  band(-w,-w+.22,0xe0bc55);band(-w+.22,w-.22,0x44474b);band(w-.22,w,0xf0eee4);
  for(let i=0;i<o.shoulder;i++)band(w+i,w+i+1,0x938974);
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.setIndex(indices);geo.computeVertexNormals();
  const road=new THREE.Mesh(geo,new THREE.MeshLambertMaterial({vertexColors:true}));road.receiveShadow=true;group.add(road);
  const turf=new THREE.Mesh(new THREE.PlaneGeometry(o.maxX-o.minX+8,2*o.maxZ+8),new THREE.MeshLambertMaterial({color:0x637c46}));
  turf.rotation.x=-Math.PI/2;turf.position.set((o.left+o.right)/2,-.012,0);turf.receiveShadow=true;group.add(turf);
  const finish=new THREE.Mesh(new THREE.PlaneGeometry(1,2*w),new THREE.MeshBasicMaterial({color:0xf4f0da}));
  finish.rotation.x=-Math.PI/2;finish.position.set((o.left+o.right)/2,.13,o.radius);group.add(finish);return group;
  }
  // Registro diferido: crear las tres mallas únicamente al visitar el óvalo.
  function streamOval(x){
    if(x>=OVAL.minX-350&&x<=OVAL.maxX+350){
      if(!streamOval.group){streamOval.group=buildOvalSector();scene.add(streamOval.group);}
    }else if(streamOval.group){
      scene.remove(streamOval.group);streamOval.group.traverse(n=>{if(n.geometry)n.geometry.dispose();if(n.material)n.material.dispose();});streamOval.group=null;
    }
  }
  window.updateOvalSector=streamOval;
}
// Los sectores registran proveedores de geometría. Se conservan las celdas
// próximas a la cámara y se liberan los buffers de las que quedan atrás.
const streamedSectors=[],residentChunks=new Map();
function updateWorldChunks(x,z){
  window.updateOvalSector(x);
  // Reconstruir desde las capas físicas persistentes. La histéresis evita
  // descargar y recrear el mismo bloque al oscilar cerca de su límite.
  const stepX=Math.floor(x/8),stepZ=Math.floor(z/8);
  if(updateWorldChunks.done&&stepX===updateWorldChunks.x&&stepZ===updateWorldChunks.z)return;
  updateWorldChunks.x=stepX;updateWorldChunks.z=stepZ;
  const near=[];
  for(const b of blocks){
    const dx=Math.max(cellPos(b.x0)-x,0,x-cellPos(b.x0+b.w)),dz=Math.max(cellPos(b.z0)-z,0,z-cellPos(b.z0+b.h));
    const d=dx*dx+dz*dz;
    if(b.g&&d>170**2){
      for(const t of liveRutTiles)if(t.block===b)closeRutTile(t);
      scene.remove(b.m);b.g.dispose();b.g=b.m=b.fullIndex=null;b.lastDirty=-1;rutSelectionDirty=true;
    }else if(!b.g&&d<145**2)near.push({b,d});
  }
  near.sort((a,b)=>a.d-b.d);
  for(const t of near.slice(0,3))openHomeBlock(t.b);
  const wanted=new Set(),pending=[];
  for(const s of streamedSectors){
    if(x<s.x0-350||x>s.x1+350||z<s.z0-350||z>s.z1+350)continue;
    const cx=Math.floor(x/s.size),cz=Math.floor(z/s.size);
    const r=s.radius;
    for(let j=cz-r;j<=cz+r;j++)for(let i=cx-r;i<=cx+r;i++){
      if((i+1)*s.size<s.x0||i*s.size>s.x1||(j+1)*s.size<s.z0||j*s.size>s.z1)continue;
      const key=s.id+':'+lagKey(i,j);wanted.add(key);
      if(!residentChunks.has(key))pending.push({s,i,j,key,d:(i+.5-x/s.size)**2+(j+.5-z/s.size)**2});
    }
  }
  for(const [key,obj] of residentChunks)if(!wanted.has(key)){
    scene.remove(obj);obj.traverse(n=>{if(n.geometry)n.geometry.dispose();});residentChunks.delete(key);
  }
  updateWorldChunks.done=near.length<=3&&pending.length<=3;
  pending.sort((a,b)=>a.d-b.d);
  for(const t of pending.slice(0,3)){const obj=t.s.build(t.i,t.j);scene.add(obj);residentChunks.set(t.key,obj);}
}
const lagMaterial=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
/* ---- Laguna Seca con fotos reales (Poly Haven, CC0) ----
   Asfalto: Asphalt Track — Dimitrios Savva
   (https://polyhaven.com/a/asphalt_track) · Pasto seco:
   Grass Ground — Charlotte Baglioni
   (https://polyhaven.com/a/grass_ground). Pianos: geometría 3D
   real (ver ensureLagKerbs). Estos materiales son DEDICADOS a los
   chunks de Laguna: no tocan el shader del terreno (terrMat), así
   que su presupuesto sigue en 13 samplers + mapa de sombras = 14
   de las 16 unidades WebGL2. Nacen con el color plano de siempre
   y la foto se asigna al llegar (igual que las compuertas
   u*Enabled del terreno): si un archivo falta, Laguna se ve como
   antes, nunca en negro. Al llegar la difusa el color pasa a
   blanco para que la foto se vea con su brillo natural. */
const lagAsphMat=new THREE.MeshStandardMaterial({color:0x484a4b,roughness:0.95,metalness:0,side:THREE.DoubleSide});
const lagGrassMat=new THREE.MeshStandardMaterial({color:0x91815c,roughness:1,metalness:0,side:THREE.DoubleSide});
{
  const mk=(file,srgb,on)=>{
    const t=texLoad('assets/textures/'+file,()=>{on();});
    t.wrapS=t.wrapT=THREE.MirroredRepeatWrapping;
    if(srgb)t.colorSpace=THREE.SRGBColorSpace;
    trackSurfaceTexture(t);
    return t;
  };
  const lagAsphDiff=mk('asphalt_track_diff_1k.jpg',true,()=>{lagAsphMat.map=lagAsphDiff;lagAsphMat.color.setRGB(1,1,1);lagAsphMat.needsUpdate=true;});
  const lagAsphNorm=mk('asphalt_track_nor_gl_1k.jpg',false,()=>{lagAsphMat.normalMap=lagAsphNorm;lagAsphMat.needsUpdate=true;});
  const lagGrassDiff=mk('grass_ground_diff_1k.jpg',true,()=>{lagGrassMat.map=lagGrassDiff;lagGrassMat.color.setRGB(1,1,1);lagGrassMat.needsUpdate=true;});
  const lagGrassNorm=mk('grass_ground_nor_gl_1k.jpg',false,()=>{lagGrassMat.normalMap=lagGrassNorm;lagGrassMat.needsUpdate=true;});
}
const lagBands=[-16,-7.25,-7,-6.25,-6,-5.83,5.83,6,6.25,7,7.25,16];
// Dos bandas y dos segmentos comparten coordenadas. Guardarlas en doble
// precisión permite reconstruir exactamente los vértices con sus colores propios.
const lagRoadRows=new Array(lagLine.length);
function lagRoadRow(k){
  if(lagRoadRows[k])return lagRoadRows[k];
  const p=lagLine[k],n=lagLine.length,a=lagLine[(k+n-1)%n],b=lagLine[(k+1)%n];
  const dx=b.x-a.x,dz=b.z-a.z,l=Math.hypot(dx,dz);
  const row=new Float64Array(lagBands.length*3);
  for(let j=0;j<lagBands.length;j++){
    const d=lagBands[j],x=p.x-dz/l*d,z=p.z+dx/l*d;
    row[j*3]=x;row[j*3+1]=lagHill(x,z)+lagCurb(Math.abs(d));row[j*3+2]=z;
  }
  lagRoadRows[k]=row;
  return row;
}
// Largo medio de un segmento de lagLine (≈5 m, puntos equiespaciados).
let lagSegLen=5;{let s=0;for(const g of lagSegments)s+=Math.sqrt(g.lengthSq);lagSegLen=s/lagSegments.length;}
function buildLagChunk(ix,iz){
  const x0=ix*96,z0=iz*96;
  // --- Laderas: foto grass_ground, UV planar cada 2,5 m (el ancho del tile). ---
  const hPos=[],hUv=[],hIdx=[];
  for(let j=0;j<=16;j++)for(let i=0;i<=16;i++){
    const x=x0+i*6,z=z0+j*6;
    hPos.push(x,lagHill(x,z)-.025-.18*(1-sstep(10,16,lagDistance(x,z))),z);
    hUv.push(x/2.5,z/2.5);
    if(i<16&&j<16){const k=j*17+i;hIdx.push(k,k+17,k+1,k+1,k+17,k+18);}
  }
  const hg=new THREE.BufferGeometry();
  hg.setAttribute('position',new THREE.Float32BufferAttribute(hPos,3));
  hg.setAttribute('uv',new THREE.Float32BufferAttribute(hUv,2));
  hg.setIndex(hIdx);hg.computeVertexNormals();
  const hills=new THREE.Mesh(hg,lagGrassMat);hills.receiveShadow=true;
  // --- Pista: foto asphalt_track en la banda de asfalto; líneas, arcenes
  // y cama del piano en una malla de colores planos (lagMaterial). Las
  // bandas pintadas de piano (6–7,25 m) ya no se dibujan: el piano 3D
  // (ensureLagKerbs) va sobre la cama oscura. ---
  const rPos=[],rUv=[],rIdx=[],dPos=[],dCol=[],dIdx=[];
  const dc=new THREE.Color();
  function rVertex(row,band,u,v){const o=band*3;rPos.push(row[o],row[o+1],row[o+2]);rUv.push(u,v);}
  function dVertex(row,band,c){const o=band*3;dPos.push(row[o],row[o+1],row[o+2]);dc.setHex(c);dCol.push(dc.r,dc.g,dc.b);}
  function dVertexAt(x,y,z,c){dPos.push(x,y,z);dc.setHex(c);dCol.push(dc.r,dc.g,dc.b);}
  function dQuad(row,next,j0,j1,c){
    const a=dPos.length/3;
    dVertex(row,j0,c);dVertex(row,j1,c);dVertex(next,j0,c);dVertex(next,j1,c);
    dIdx.push(a,a+1,a+2,a+1,a+3,a+2);
  }
  function bedQuad(row,next,j0,j1){
    // Cama del piano: a la altura del camino (lagHill), SIN el bache
    // lagCurb — el piano 3D aporta esos 0,065 m (ver LAG_KERB_H).
    const a=dPos.length/3;
    for(const [r,j] of [[row,j0],[row,j1],[next,j0],[next,j1]]){
      const o=j*3;dVertexAt(r[o],lagHill(r[o],r[o+2]),r[o+2],0x2e2e2e);
    }
    dIdx.push(a,a+1,a+2,a+1,a+3,a+2);
  }
  for(const k of lagPieces.get(lagKey(ix,iz))||[]){
    const row=lagRoadRow(k),next=lagRoadRow((k+1)%lagLine.length);
    const u0=k*lagSegLen/8,u1=(k+1)*lagSegLen/8;
    if(k===0){
      // Línea de salida: banda de asfalto en color plano, como antes.
      dQuad(row,next,5,6,0xe3dfd0);
    }else{
      const a=rPos.length/3;
      rVertex(row,5,u0,0);rVertex(row,6,u0,1);rVertex(next,5,u1,0);rVertex(next,6,u1,1);
      rIdx.push(a,a+1,a+2,a+1,a+3,a+2);
    }
    dQuad(row,next,4,5,0xeee8d7); // línea blanca izquierda (5,83–6 m)
    dQuad(row,next,6,7,0xeee8d7); // línea blanca derecha
    dQuad(row,next,0,1,0xb29d7c); // arcén de grava izquierdo (7,25–16 m)
    dQuad(row,next,10,11,0xb29d7c); // arcén de grava derecho
    bedQuad(row,next,1,4); // cama del piano izquierdo (6–7,25 m)
    bedQuad(row,next,7,10); // cama del piano derecho
  }
  const rg=new THREE.BufferGeometry();
  rg.setAttribute('position',new THREE.Float32BufferAttribute(rPos,3));
  rg.setAttribute('uv',new THREE.Float32BufferAttribute(rUv,2));
  rg.setIndex(rIdx);rg.computeVertexNormals();
  const road=new THREE.Mesh(rg,lagAsphMat);road.receiveShadow=true;
  const dg=new THREE.BufferGeometry();
  dg.setAttribute('position',new THREE.Float32BufferAttribute(dPos,3));
  dg.setAttribute('color',new THREE.Float32BufferAttribute(dCol,3));
  dg.setIndex(dIdx);dg.computeVertexNormals();
  const details=new THREE.Mesh(dg,lagMaterial);details.receiveShadow=true;
  ensureLagKerbs();
  const group=new THREE.Group();group.add(hills);group.add(road);group.add(details);
  return group;
}
/* ---- Pianos 3D de Laguna Seca ----
   Pieza «Straight red-white kerb» de 3DAssets.dev (CC0, 108 tris,
   4 × 0,138 × 0,65 m), del pack «Formula Race Cars and Grand Prix
   Circuit». La pieza es media roja y media blanca a lo largo, así
   que puesta de punta a punta el piano alterna rojo/blanco cada
   2 m, como los pianos reales (las bandas pintadas alternaban
   cada ~5 m, por segmento). La pieza de curva del mismo pack
   («Corner kerb strip», arco de ~3,5 m) NO se usa: su radio no
   encaja en ninguna curva de Laguna (radio mínimo 8,6 m); en
   curva la pieza recta se acorta (ver lagKerbPlacements) y sigue
   la curvatura real sin dejar huecos.
   La pieza se aplasta en Y a 0,065 m, exactamente el bache
   lagCurb: la física no cambia (el coche sigue apoyando a
   lagHill+lagCurb) y la rueda nunca atraviesa el piano. Los
   pianos son solo visuales: una InstancedMesh por material
   (3 en total), ~2 000 instancias en toda la vuelta, construidas
   una sola vez — nunca por chunk, porque los chunks se crean y
   se destruyen con el streaming. */
const LAG_KERB_D=6.625; // centro de la banda de pianos (6–7,25 m)
const LAG_KERB_H=0.065; // alto del piano, igual al bache lagCurb
const LAG_KERB_SY=LAG_KERB_H/0.138; // aplastado en Y de la pieza
let lagKerbsBuilt=false;
function lagKerbPlacements(){
  // El piano sigue la LÍNEA DESPLAZADA, no la línea central: cada
  // extremo de pieza es el punto de la línea central desplazado
  // 6,625 m a un lado, con la altura lagHill de ESE punto (la ladera
  // se aplana en la caja de la pista, pero en el Corkscrew la cota
  // cambia ~1 m por segmento y la del centro no vale para el borde).
  // Dos piezas vecinas comparten el mismo extremo (mismo arco s y
  // mismo lateral), así que la fila no deja huecos ni en las
  // horquillas, donde el borde exterior es mucho más largo que la
  // línea central y el interior mucho más corto: la pieza se alarga
  // o se acorta sola al medir su cuerda sobre la línea desplazada.
  const n=lagLine.length,segLen=new Float64Array(n);
  let total=0;
  for(let i=0;i<n;i++){segLen[i]=Math.sqrt(lagSegments[i].lengthSq);total+=segLen[i];}
  function kerbPoint(s,side){
    s=((s%total)+total)%total;
    let i=0;while(s>segLen[i]){s-=segLen[i];i=(i+1)%n;}
    const a=lagLine[i],b=lagLine[(i+1)%n],l=segLen[i],u=s/l;
    const x=a.x+(b.x-a.x)*u,z=a.z+(b.z-a.z)*u;
    const seg=lagSegments[i],tl=Math.hypot(seg.dx,seg.dz);
    const lx=-seg.dz/tl*side*LAG_KERB_D,lz=seg.dx/tl*side*LAG_KERB_D;
    const ox=x+lx,oz=z+lz;
    return {x:ox,y:lagHill(ox,oz),z:oz,i};
  }
  function radiusAt(i){
    const a=lagLine[i],b=lagLine[(i+1)%n],c=lagLine[(i+2)%n];
    const v1x=b.x-a.x,v1z=b.z-a.z,v2x=c.x-b.x,v2z=c.z-b.z;
    const l1=Math.hypot(v1x,v1z),l2=Math.hypot(v2x,v2z);
    const ang=Math.asin(clamp((v1x*v2z-v1z*v2x)/(l1*l2),-1,1));
    return Math.abs(ang)<1e-9?Infinity:((l1+l2)/2)/Math.abs(ang);
  }
  const list=[];
  for(const side of [-1,1]){
    let s=0;
    while(s<total){
      const p0=kerbPoint(s,side),R=radiusAt(p0.i);
      let len=clamp(R/12,0.8,4);
      // La cota también curva: en el Corkscrew cae ~1 m por segmento
      // y una pieza recta de 4 m quedaría hasta ~3 cm por encima o
      // por debajo de la carretera en su centro. Acortar hasta que
      // la flecha vertical (cota de la carretera en el punto medio
      // de la cuerda frente a la media de los extremos) baje de
      // 8 mm; el piano es visual, pero debe apoyar en el suelo, no
      // flotar ni enterrarse.
      for(let t=0;t<6;t++){
        const p1=kerbPoint(s+len,side);
        const dev=Math.abs(lagHill((p0.x+p1.x)/2,(p0.z+p1.z)/2)-(p0.y+p1.y)/2);
        if(dev<=0.008||len<=0.4)break;
        len*=0.6;
      }
      const p1=kerbPoint(s+len,side);
      // Tangente 3D (con la pendiente) y lateral horizontal.
      let tx=p1.x-p0.x,ty=p1.y-p0.y,tz=p1.z-p0.z;
      const chord=Math.hypot(tx,ty,tz);tx/=chord;ty/=chord;tz/=chord;
      let zx=-tz,zy=0,zz=tx;const zl=Math.hypot(zx,zy,zz);zx/=zl;zy/=zl;zz/=zl;
      const yx=zy*tz-zz*ty,yy=zz*tx-zx*tz,yz=zx*ty-zy*tx;
      list.push({px:(p0.x+p1.x)/2,py:(p0.y+p1.y)/2,pz:(p0.z+p1.z)/2,
        xx:tx,xy:ty,xz:tz,yx,yy,yz,zx,zy,zz,sx:chord/4,sy:LAG_KERB_SY,sz:1});
      s+=len;
    }
  }
  return list;
}
function ensureLagKerbs(){
  if(lagKerbsBuilt)return;lagKerbsBuilt=true;
  loadGLB('assets/models/kerb_straight.glb').then(glb=>{
    const parts=[];
    for(const node of glb.json.nodes){
      if(node.mesh==null)continue;
      const grp=glb.buildMesh(node.mesh);
      const sc=node.scale||[1,1,1],tr=node.translation||[0,0,0];
      for(const mesh of grp.children){
        const g=mesh.geometry;
        const m=new THREE.Matrix4().makeScale(sc[0],sc[1],sc[2]);
        m.setPosition(tr[0],tr[1],tr[2]);
        g.applyMatrix4(m);
        parts.push({g,mat:mesh.material});
      }
    }
    if(!parts.length)return;
    const list=lagKerbPlacements();
    const M=new THREE.Matrix4(),P=new THREE.Vector3(),Q=new THREE.Quaternion(),S=new THREE.Vector3();
    const X=new THREE.Vector3(),Y=new THREE.Vector3(),Z=new THREE.Vector3(),B=new THREE.Matrix4();
    for(const part of parts){
      const im=new THREE.InstancedMesh(part.g,part.mat,list.length);
      list.forEach((t,i)=>{
        X.set(t.xx,t.xy,t.xz);Y.set(t.yx,t.yy,t.yz);Z.set(t.zx,t.zy,t.zz);
        B.makeBasis(X,Y,Z);
        Q.setFromRotationMatrix(B);S.set(t.sx,t.sy,t.sz);P.set(t.px,t.py,t.pz);
        M.compose(P,Q,S);im.setMatrixAt(i,M);
      });
      im.instanceMatrix.needsUpdate=true;
      im.castShadow=true;im.receiveShadow=true;
      im.computeBoundingSphere();
      scene.add(im);
    }
  }).catch(err=>console.warn('[laguna] piano 3D no cargado: '+(err&&err.message)));
}
streamedSectors.push({id:'laguna',x0:LAG.minX,x1:LAG.maxX,z0:-LAG.maxZ,z1:LAG.maxZ,size:96,radius:3,build:buildLagChunk});

const apronMaterials=()=>gfxPreset==='bajo'?lowTerrainMaterial:terrainShaderFailed?terrFallbackMat:terrMat;
streamedSectors.push({id:'recta',x0:WORLD/2-.25,x1:APRON.x1+21,z0:0,z1:0,size:192,radius:2,build(ix,iz){
  if(iz!==0)return new THREE.Group();
  const xA=WORLD/2-0.25; // 94.75: the grid mesh's east edge column
  const start=Math.max(xA,ix*192),end=Math.min((ix+1)*192,APRON.x1+21);
  const xs=[];for(let x=start;x<end;x+=8)xs.push(x);xs.push(end);
  const zs=[-67,-63,-55,-53.2,-52.2,-51.4,-46,-38,-30,-22,-14,-6,0,6,14,22,30,38,46,51.4,52.2,53.2,55,63,67];
  const nx=xs.length, nz=zs.length;
  const pos=new Float32Array(nx*nz*3), col=new Float32Array(nx*nz*3),
        mud=new Float32Array(nx*nz*2), gnd=new Float32Array(nx*nz*4), dirt=new Float32Array(nx*nz);
  const c=new THREE.Color();
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
    const x=xs[i], z=zs[j], k=j*nx+i, o=k*3;
    const skirt=(x>=APRON.x1+21||j===0||j===nz-1);
    pos[o]=x; pos[o+1]=baseHeight(x,z)-(skirt?1.5:0); pos[o+2]=z;
    const az=Math.abs(z);
    if(skirt||az>63) c.setHex(0x6a5136);                  // tucked earth edge
    else if(az>APRON.halfW) c.setHex(0x8d8578);          // gravel shoulder
    else if(az>=51.4&&az<=52.2) c.setHex(0xd9d9d2);      // pale edge line, as on the ring
    else { const v=0.92+0.16*((Math.sin(x*12.9898+z*78.233)*43758.5453)%1+1)%1*0.5;
           c.setHex(TERRAINS.cement.color).multiplyScalar(clamp(v,0.85,1.1)); }
    col[o]=c.r;col[o+1]=c.g;col[o+2]=c.b;
    if(az<=APRON.halfW&&x<=APRON.x1) gnd[k*4+2]=1;      // cement photo weight on the slab
  }
  const idx=[];
  for(let j=0;j<nz-1;j++)for(let i=0;i<nx-1;i++){const p=j*nx+i;idx.push(p,p+nx,p+1,p+nx,p+nx+1,p+1);}
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(pos,3));
  g.setAttribute('color',new THREE.BufferAttribute(col,3));
  g.setAttribute('aMudInfo',new THREE.BufferAttribute(mud,2));
  g.setAttribute('aGndInfo',new THREE.BufferAttribute(gnd,4));
  g.setAttribute('aDirtF',new THREE.BufferAttribute(dirt,1));
  g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
  const mesh=new THREE.Mesh(g,apronMaterials());mesh.receiveShadow=true;mesh.userData.apron=true;return mesh;
}});
// En Bajo, las zonas lejanas usan los mismos vértices de altura/color pero
// menos triángulos. El perímetro mantiene TODOS los vértices para que cierre
// exactamente contra un bloque vecino de resolución completa.
const farTerrainIndices=new Map();
let lastTerrainX=Infinity,lastTerrainZ=Infinity;
function distantTerrainIndex(w,h){
  const key=w+','+h;
  if(farTerrainIndices.has(key))return farTerrainIndices.get(key);
  const ids=[],stride=w+1,step=4;
  for(let z=0;z<h;z+=step)for(let x=0;x<w;x+=step){
    const r=Math.min(x+step,w),b=Math.min(z+step,h);
    const nw=z*stride+x,sw=b*stride+x,se=b*stride+r,ne=z*stride+r;
    if((x>0&&z>0&&r<w&&b<h)||r-x<2||b-z<2){
      ids.push(nw,sw,ne,sw,se,ne);continue;
    }
    const ring=[nw];
    if(x===0)for(let j=z+1;j<b;j++)ring.push(j*stride+x);
    ring.push(sw);
    if(b===h)for(let i=x+1;i<r;i++)ring.push(b*stride+i);
    ring.push(se);
    if(r===w)for(let j=b-1;j>z;j--)ring.push(j*stride+r);
    ring.push(ne);
    if(z===0)for(let i=r-1;i>x;i--)ring.push(z*stride+i);
    const center=((z+b)>>1)*stride+((x+r)>>1);
    for(let i=0;i<ring.length;i++)ids.push(center,ring[i],ring[(i+1)%ring.length]);
  }
  const index=new THREE.BufferAttribute(new Uint16Array(ids),1);
  farTerrainIndices.set(key,index);return index;
}
function updateTerrainDistance(force=false){
  if(!force&&gfxPreset!=='bajo')return;
  const x=camera.position.x,z=camera.position.z;
  if(!force&&Math.abs(x-lastTerrainX)<1&&Math.abs(z-lastTerrainZ)<1)return;
  lastTerrainX=x;lastTerrainZ=z;
  for(const b of blocks){
    const dx=Math.max(cellPos(b.x0)-x,0,x-cellPos(b.x0+b.w));
    const dz=Math.max(cellPos(b.z0)-z,0,z-cellPos(b.z0+b.h));
    if(!b.g)continue;
    const radius=b.g.index===b.fullIndex?32:28; // histéresis al cruzar el umbral
    const index=gfxPreset==='bajo'&&dx*dx+dz*dz>radius*radius?distantTerrainIndex(b.w,b.h):b.fullIndex;
    if(b.g.index!==index)b.g.setIndex(index);
  }
}
/* ---- Terrain safety net ----
   If the terrain GLSL program ever fails to compile/link on the
   user's GPU/driver, three.js only logs it to the console and the
   ground silently vanishes (water/props use smaller programs and
   keep drawing — the exact failure reported in Nov 2026). After
   the first renders, checkTerrainProgram() (called from the main
   loop, 14-main) inspects the terrain program's diagnostics; on
   failure every block falls back to this plain vertex-coloured
   material — the pre-photo look — so the ground ALWAYS renders. */
const terrFallbackMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.96,metalness:0});
const lowTerrainMaterial=new THREE.MeshLambertMaterial({vertexColors:true});
let terrainShaderFailed=false;
function applyTerrainQuality(){
  const material=gfxPreset==='bajo'?lowTerrainMaterial:terrainShaderFailed?terrFallbackMat:terrMat;
  for(const mesh of residentChunks.values())if(mesh.userData.apron)mesh.material=material; // la losa de la pista de velocidad sigue la misma calidad que el terreno
  for(const b of blocks)if(b.m)b.m.material=material;
  for(const t of liveRutTiles)t.mesh.material=material;
}
let terrProgramVerdict=false;
function checkTerrainProgram(){
  if(terrProgramVerdict)return;
  const progs=(renderer.info&&renderer.info.programs)||[];
  for(const p of progs){
    if(!p||String(p.cacheKey).indexOf('terrain-gnd')<0)continue;
    terrProgramVerdict=true;
    if(p.diagnostics&&p.diagnostics.runnable===false){
      console.warn('Terreno: el programa GLSL no compiló en este GPU; se usa el material plano de respaldo. Detalle:',p.diagnostics.programLog||p.diagnostics.fragmentShader&&p.diagnostics.fragmentShader.log||'');
      rutSelectionDirty=true;
      terrainShaderFailed=true;applyTerrainQuality();
    }
    return;
  }
}
/* Run fn on every block copy of a cell (cells on a border belong to several) */
function forCell(gx,gz,fn){
  for(let bz=Math.max(0,Math.floor((gz-1)/BLOCK));bz<=Math.min(NB-1,Math.floor(gz/BLOCK));bz++)
  for(let bx=Math.max(0,Math.floor((gx-1)/BLOCK));bx<=Math.min(NB-1,Math.floor(gx/BLOCK));bx++){
    const k=blocks[bz*NB+bx],i=gx-k.x0,j=gz-k.z0;
    if(k.g&&i>=0&&j>=0&&i<=k.w&&j<=k.h){
      const vertex=j*(k.w+1)+i;
      k.firstDirty=Math.min(k.firstDirty,vertex);k.lastDirty=Math.max(k.lastDirty,vertex);
      fn(k.g.attributes,vertex*3);
    }
  }
}
// La simulación conserva su rejilla de 50 cm. La malla que se ve cerca de la
// cámara subdivide sólo parches con huellas; limpiar o rebobinar usa la misma rejilla.
const RUT_TILE=8;
const rutMaxSub=Math.max(...Object.values(GFX_PRESETS).map(p=>p.rutSub));
const rutTiles=new Map(), liveRutTiles=new Set();
let rutFocusX=Infinity,rutFocusZ=Infinity,rutSelectionDirty=true;
const rutColumns=Math.ceil((GRID_N-1)/RUT_TILE);
function setRutQuality(previous,next){
  // Sólo cambia la malla visible. Las huellas siguen en la rejilla física,
  // incluso durante una sesión completa en Bajo o al rebobinar.
  if(previous.rutSub!==next.rutSub)for(const t of liveRutTiles)closeRutTile(t);
  if(!next.rutLimit)rutTiles.clear();
  if(!previous.rutLimit&&next.rutLimit){
    // Reconstrucción puntual al salir de Bajo. Así no se mantiene un índice
    // de parches de detalle mientras se conduce en ese nivel.
    for(let k=0;k<deform.length;k++)if(Math.abs(deform[k])>0.0001||skid[k]>0.001)
      dirtyRutTiles(k%GRID_N,Math.floor(k/GRID_N));
  }
  rutSelectionDirty=true;
}
function dirtyRutTiles(gx,gz){
  rutSelectionDirty=true;
  // Dos muestras de margen cubren el soporte del interpolador y sus normales.
  for(let tz=Math.max(0,Math.floor((gz-2)/RUT_TILE));tz<=Math.min(rutColumns-1,Math.floor((gz+2)/RUT_TILE));tz++)
  for(let tx=Math.max(0,Math.floor((gx-2)/RUT_TILE));tx<=Math.min(rutColumns-1,Math.floor((gx+2)/RUT_TILE));tx++){
    const key=tz*rutColumns+tx;
    let t=rutTiles.get(key);
    if(!t){
      if(!deform[gz*GRID_N+gx]&&!skid[gz*GRID_N+gx])continue;
      const x=tx*RUT_TILE,z=tz*RUT_TILE;
      const block=blocks[Math.floor(z/BLOCK)*NB+Math.floor(x/BLOCK)];
      t={key,x,z,block,w:Math.min(RUT_TILE,GRID_N-1-x),h:Math.min(RUT_TILE,GRID_N-1-z)};
      rutTiles.set(key,t);
    }
    t.check=true;
    if(!t.mesh)continue;
    t.xmin=Math.min(t.xmin,gx-2);t.xmax=Math.max(t.xmax,gx+2);
    t.zmin=Math.min(t.zmin,gz-2);t.zmax=Math.max(t.zmax,gz+2);
  }
}
function hasRut(t){
  for(let j=0;j<=t.h;j++)for(let i=0;i<=t.w;i++){
    const k=(t.z+j)*GRID_N+t.x+i;
    if(Math.abs(deform[k])>0.0001||skid[k]>0.001)return true;
  }
  return false;
}
// La B-spline promedia cuatro muestras por eje. Así un pico aislado de la
// rejilla no se convierte en un diente que la superficie deba atravesar.
const rutWeightsBySub=new Map();
for(const {rutSub} of Object.values(GFX_PRESETS)){
  if(rutWeightsBySub.has(rutSub))continue;
  rutWeightsBySub.set(rutSub,Array.from({length:rutSub+1},(_,i)=>{
    const u=i/rutSub,v=1-u;
    return [v*v*v/6,(4-6*u*u+3*u*u*u)/6,(4-6*v*v+3*v*v*v)/6,u*u*u/6];
  }));
}
// Memoria compartida por las actualizaciones secuenciales. Cada fila horizontal
// se filtra una sola vez y se reutiliza para los vértices de las filas vecinas.
const rutRows=new Float64Array((RUT_TILE+3)*(RUT_TILE*rutMaxSub+1));
function filterRutRows(t,W,x0,x1,z0,z1){
  const rutSub=GFX_PRESETS[gfxPreset].rutSub;
  const rutWeights=rutWeightsBySub.get(rutSub);
  const last=Math.min(t.h-1,Math.floor(z1/rutSub))+2;
  for(let j=Math.floor(z0/rutSub)-1;j<=last;j++){
    const row=clamp(t.z+j,0,GRID_N-1)*GRID_N;
    for(let i=x0;i<=x1;i++){
      const cx=Math.min(t.w-1,Math.floor(i/rutSub)),x=t.x+cx;
      const w=rutWeights[i-cx*rutSub];
      rutRows[(j+1)*W+i]=w[0]*deform[row+Math.max(0,x-1)]+w[1]*deform[row+x]+
        w[2]*deform[row+x+1]+w[3]*deform[row+Math.min(GRID_N-1,x+2)];
    }
  }
}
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
const rutDynamic=['position','normal','color','aMudInfo'];
const rutCoverage=new Float64Array((RUT_TILE*rutMaxSub+1)**2);
function setBaseTile(t,visible){
  const b=t.block, index=b.fullIndex, ids=index.array;
  for(let j=0;j<t.h;j++)for(let i=0;i<t.w;i++){
    const x=t.x-b.x0+i,z=t.z-b.z0+j,W=b.w+1,p=z*W+x,k=(z*b.w+x)*6;
    if(visible){ids[k]=p;ids[k+1]=p+W;ids[k+2]=p+1;ids[k+3]=p+W;ids[k+4]=p+W+1;ids[k+5]=p+1;}
    else ids.fill(p,k,k+6); // triángulos degenerados: nunca se superponen dos superficies
  }
  const first=((t.z-b.z0)*b.w+t.x-b.x0)*6;
  markBufferRange(index,first,first+((t.h-1)*b.w+t.w)*6-1);
}
const rutIndices=new Map();
function rutIndexFor(W,H){
  const key=W+','+H;
  if(!rutIndices.has(key)){
    const ids=new Uint16Array((W-1)*(H-1)*6);
    let k=0;
    for(let j=0;j<H-1;j++)for(let i=0;i<W-1;i++){
      const p=j*W+i;
      ids[k++]=p;ids[k++]=p+W;ids[k++]=p+1;
      ids[k++]=p+W;ids[k++]=p+W+1;ids[k++]=p+1;
    }
    rutIndices.set(key,ids);
  }
  // Índices inmutables compartidos en CPU; cada malla libera su propio búfer GPU.
  return new THREE.BufferAttribute(rutIndices.get(key),1);
}
function openRutTile(t){
  const rutSub=GFX_PRESETS[gfxPreset].rutSub;
  const g=new THREE.BufferGeometry(),W=t.w*rutSub+1,H=t.h*rutSub+1;
  for(const [name,a] of Object.entries(t.block.g.attributes))
    g.setAttribute(name,new THREE.BufferAttribute(new Float32Array(W*H*a.itemSize),a.itemSize));
  g.setIndex(rutIndexFor(W,H));
  t.mesh=new THREE.Mesh(g,t.block.m.material);t.mesh.receiveShadow=true;
  t.xmin=t.x;t.xmax=t.x+t.w;t.zmin=t.z;t.zmax=t.z+t.h;
  updateRutTile(t,true);g.computeBoundingSphere();g.boundingSphere.radius+=2;
  scene.add(t.mesh);liveRutTiles.add(t);setBaseTile(t,false);
}
function closeRutTile(t){
  setBaseTile(t,true);scene.remove(t.mesh);t.mesh.geometry.dispose();t.mesh=null;liveRutTiles.delete(t);
}
function updateRutTile(t,initial){
  const rutSub=GFX_PRESETS[gfxPreset].rutSub;
  const rutWeights=rutWeightsBySub.get(rutSub);
  const W=t.w*rutSub+1,H=t.h*rutSub+1,source=t.block.g.attributes,dest=t.mesh.geometry.attributes;
  // Las coordenadas horizontales y las máscaras del material se escriben una
  // vez. Las pasadas siguientes sólo interpolan las componentes que han cambiado.
  const fixed=initial?Object.keys(dest).filter(name=>!rutDynamic.includes(name)):null;
  const srcY=source.position.array,srcNormal=source.normal.array,colors=source.color.array,mud=source.aMudInfo.array;
  const pos=dest.position.array,nor=dest.normal.array,col=dest.color.array,info=dest.aMudInfo.array;
  const x0=Math.max(0,(t.xmin-t.x)*rutSub),x1=Math.min(W-1,(t.xmax-t.x)*rutSub);
  const z0=Math.max(0,(t.zmin-t.z)*rutSub),z1=Math.min(H-1,(t.zmax-t.z)*rutSub);
  // Entre dos parches de detalle la misma B-spline cruza la unión.
  // Sólo se vuelve a la geometría base junto a un vecino de baja resolución.
  const edges=t.edges??0;
  filterRutRows(t,W,x0,x1,z0,z1);
  const coarseW=t.block.w+1;
  for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
    const fx=i/rutSub,fz=j/rutSub,cx=Math.min(t.w-1,Math.floor(fx)),cz=Math.min(t.h-1,Math.floor(fz));
    const x=t.x+cx,z=t.z+cz,u=fx-cx,v=fz-cz,k=z*GRID_N+x,p=j*W+i;
    const a=(z-t.block.z0)*coarseW+x-t.block.x0,b=a+1,c=a+coarseW,d=c+1;
    // La base usa los mismos dos triángulos que el terreno lejano: así rampas,
    // orillas y uniones de parches mantienen el contorno original.
    const wa=Math.max(0,1-u-v),wd=Math.max(0,u+v-1),wb=u-wd,wc=v-wd;
    const o=p*3,a3=a*3,b3=b*3,c3=c*3,d3=d*3;
    pos[o+1]=wa*srcY[a3+1]+wb*srcY[b3+1]+wc*srcY[c3+1]+wd*srcY[d3+1];
    for(let h=0;h<3;h++){
      nor[o+h]=wa*srcNormal[a3+h]+wb*srcNormal[b3+h]+wc*srcNormal[c3+h]+wd*srcNormal[d3+h];
      col[o+h]=wa*colors[a3+h]+wb*colors[b3+h]+wc*colors[c3+h]+wd*colors[d3+h];
    }
    info[p*2+1]=wa*mud[a*2+1]+wb*mud[b*2+1]+wc*mud[c*2+1]+wd*mud[d*2+1];
    if(initial){
      pos[o]=wa*srcY[a3]+wb*srcY[b3]+wc*srcY[c3]+wd*srcY[d3];
      pos[o+2]=wa*srcY[a3+2]+wb*srcY[b3+2]+wc*srcY[c3+2]+wd*srcY[d3+2];
      info[p*2]=wa*mud[a*2]+wb*mud[b*2]+wc*mud[c*2]+wd*mud[d*2];
      for(const name of fixed){
        const attr=dest[name],src=source[name].array,n=attr.itemSize;
        for(let h=0;h<n;h++)attr.array[p*n+h]=wa*src[a*n+h]+wb*src[b*n+h]+wc*src[c*n+h]+wd*src[d*n+h];
      }
    }
    rutCoverage[p]=0;
    // El filtro está limitado por el contacto local: con los cuatro nodos
    // intactos, la corrección de altura, color y normal es exactamente cero.
    if(!(deform[k]||deform[k+1]||deform[k+GRID_N]||deform[k+GRID_N+1]||
         skid[k]||skid[k+1]||skid[k+GRID_N]||skid[k+GRID_N+1]||
         churn[k]||churn[k+1]||churn[k+GRID_N]||churn[k+GRID_N+1]))continue;
    let blend=Math.min(1,edges&1?1:fx,edges&2?1:t.w-fx,edges&4?1:fz,edges&8?1:t.h-fz);
    if(fx<1||t.w-fx<1){
      const left=fx<1,distX=left?fx:t.w-fx;
      if(fz<1&&!(edges&(left?16:32)))blend=Math.min(blend,distX+fz);
      if(t.h-fz<1&&!(edges&(left?64:128)))blend=Math.min(blend,distX+t.h-fz);
    }
    if(blend>0){
      const linear=wa*deform[k]+wb*deform[k+1]+wc*deform[k+GRID_N]+wd*deform[k+GRID_N+1];
      const w=rutWeights[j-cz*rutSub],q=cz*W+i;
      const smooth=w[0]*rutRows[q]+w[1]*rutRows[q+W]+w[2]*rutRows[q+2*W]+w[3]*rutRows[q+3*W];
      const physical=lerp(lerp(deform[k],deform[k+1],u),lerp(deform[k+GRID_N],deform[k+GRID_N+1],u),v);
      // La curva recupera el perfil filtrado de forma gradual. Un recorte
      // brusco de la diferencia con la colisión vuelve a dibujar la cuadrícula.
      const support=lerp(lerp(Math.abs(deform[k]),Math.abs(deform[k+1]),u),
        lerp(Math.abs(deform[k+GRID_N]),Math.abs(deform[k+GRID_N+1]),u),v);
      rutCoverage[p]=support;
      const limit=Math.min(0.055,support),delta=smooth-physical;
      const scaled=limit>0?delta/limit:0;
      const adjust=limit>0?delta/Math.sqrt(1+scaled*scaled):0;
      const display=physical+adjust;
      dest.position.array[p*3+1]+=(linear-display)*blend;
      // Interpolamos únicamente la variación de color de la huella: la
      // textura original y las fronteras de materiales conservan su detalle.
      const su=u,sv=v;
      const da=((1-su)*(1-sv)-wa)*blend,db=(su*(1-sv)-wb)*blend;
      const dc=((1-su)*sv-wc)*blend,dd=(su*sv-wd)*blend;

      for(let h=0;h<3;h++)dest.color.array[p*3+h]+=
        da*(colors[a*3+h]-baseCol[k*3+h])+db*(colors[b*3+h]-baseCol[(k+1)*3+h])+
        dc*(colors[c*3+h]-baseCol[(k+GRID_N)*3+h])+dd*(colors[d*3+h]-baseCol[(k+GRID_N+1)*3+h]);

      dest.aMudInfo.array[p*2+1]+=da*mud[a*2+1]+db*mud[b*2+1]+dc*mud[c*2+1]+dd*mud[d*2+1];
      // El tono de la tierra removida sigue la misma profundidad que el
      // relieve. Se conserva el aporte independiente del derrape y la humedad.
      const shade=(clamp(display/0.3,0,1)-clamp(physical/0.3,0,1))*blend;
      const mudIndex=p*2+1;
      dest.aMudInfo.array[mudIndex]=clamp(dest.aMudInfo.array[mudIndex]+shade,0,1);
      for(let h=0;h<3;h++){
        const base=wa*baseCol[k*3+h]+wb*baseCol[(k+1)*3+h]+
          wc*baseCol[(k+GRID_N)*3+h]+wd*baseCol[(k+GRID_N+1)*3+h];
        dest.color.array[p*3+h]-=base*(h===2?0.30:0.34)*shade;
      }

    }
  }
  // En el perímetro se conserva la normal interpolada del vecino de baja
  // resolución. Dentro se ilumina el perfil curvo realmente dibujado.
  const heights=dest.position.array,normals=dest.normal.array,dy=2*CELL/rutSub;
  for(let j=Math.max(1,z0);j<=Math.min(H-2,z1);j++)for(let i=Math.max(1,x0);i<=Math.min(W-2,x1);i++){
    // Una derivada Sobel de 3×3 reduce el brillo en zigzag en las diagonales.
    const p=j*W+i,o=p*3,m=o+1,up=m-W*3,down=m+W*3;
    const nw=heights[up-3],ne=heights[up+3],sw=heights[down-3],se=heights[down+3];
    const dx=(nw-ne+sw-se+2*(heights[m-3]-heights[m+3]))*0.25;
    const dz=(nw+ne-sw-se+2*(heights[up]-heights[down]))*0.25;
    const depthHere=rutCoverage[p];
    if(!depthHere)continue;
    // La base original puede contener taludes angulosos. Conservar su iluminación
    // fuera del surco y fundir suavemente la transición en el borde del parche.
    const mix=clamp(depthHere/0.035,0,1)*Math.min(1,i/rutSub,j/rutSub,(W-1-i)/rutSub,(H-1-j)/rutSub);
    const inv=1/Math.sqrt(dx*dx+dy*dy+dz*dz);
    normals[o]+=mix*(dx*inv-normals[o]);normals[o+1]+=mix*(dy*inv-normals[o+1]);normals[o+2]+=mix*(dz*inv-normals[o+2]);
  }
  if(!initial)for(const name of rutDynamic)markBufferRange(dest[name],z0*W+x0,z1*W+x1);
  t.xmin=t.zmin=Infinity;t.xmax=t.zmax=-Infinity;
}
function refreshRutDetail(){
  const {rutLimit,rutRadius}=GFX_PRESETS[gfxPreset];
  if(!rutLimit)return;
  const cx=camera.position.x,cz=camera.position.z;
  if(!rutSelectionDirty&&Math.abs(cx-rutFocusX)<0.25&&Math.abs(cz-rutFocusZ)<0.25)return;
  rutSelectionDirty=false;rutFocusX=cx;rutFocusZ=cz;
  const tx=Math.floor((cx+WORLD/2)/(RUT_TILE*CELL)),tz=Math.floor((cz+WORLD/2)/(RUT_TILE*CELL));
  const nearby=[],reach=Math.ceil(rutRadius/(RUT_TILE*CELL));
  for(let z=Math.max(0,tz-reach);z<=Math.min(rutColumns-1,tz+reach);z++)for(let x=Math.max(0,tx-reach);x<=Math.min(rutColumns-1,tx+reach);x++){
    const t=rutTiles.get(z*rutColumns+x);if(!t||!t.block.g)continue;
    if(t.check){t.used=hasRut(t);t.check=false;if(!t.used){rutTiles.delete(t.key);continue;}}
    t.dist=(cellPos(t.x+t.w/2)-cx)**2+(cellPos(t.z+t.h/2)-cz)**2;
    if(t.dist<rutRadius*rutRadius)nearby.push(t);
  }
  nearby.sort((a,b)=>a.dist-b.dist);
  const selected=new Set(nearby.slice(0,rutLimit));
  for(const t of liveRutTiles)if(!selected.has(t))closeRutTile(t);
  const selectedAt=(x,z)=>x>=0&&z>=0&&x<rutColumns&&z<rutColumns&&selected.has(rutTiles.get(z*rutColumns+x));
  for(const t of selected){
    const x=t.x/RUT_TILE,z=t.z/RUT_TILE;
    const edges=(selectedAt(x-1,z)?1:0)|(selectedAt(x+1,z)?2:0)|
      (selectedAt(x,z-1)?4:0)|(selectedAt(x,z+1)?8:0)|
      (selectedAt(x-1,z-1)?16:0)|(selectedAt(x+1,z-1)?32:0)|
      (selectedAt(x-1,z+1)?64:0)|(selectedAt(x+1,z+1)?128:0);
    if(t.edges!==edges){
      t.edges=edges;t.xmin=t.x;t.xmax=t.x+t.w;t.zmin=t.z;t.zmax=t.z+t.h;
    }
    if(!t.mesh)openRutTile(t);
    else{t.mesh.material=t.block.m.material;if(t.xmin<=t.xmax)updateRutTile(t,false);}
  }
}

const _normCells=new Set();
function refreshDeformedVertices(){
  if(!dirtyCells.size){refreshRutDetail();return;}
  dirtyCells.forEach(c=>{
    const gx=c%GRID_N,gz=Math.floor(c/GRID_N),d=clamp(deform[c]/0.3,0,1),wet=(1-0.3*churn[c])*(1+clamp(-deform[c],0,0.2)*1.4);
    if(GFX_PRESETS[gfxPreset].rutLimit)dirtyRutTiles(gx,gz);
    const sk=skid[c], skZone=sk>0.01?ZONE_NAMES[zoneGrid[c]]:null;
    forCell(gx,gz,(at,o)=>{
      at.position.array[o+1]=baseH[c]-deform[c];
      const a=at.color.array;
      a[o]=baseCol[c*3]*(1-0.34*d)*wet;a[o+1]=baseCol[c*3+1]*(1-0.34*d)*wet;a[o+2]=baseCol[c*3+2]*(1-0.30*d)*wet;
      /* Skid marks (03-terrain stampSkid): grass flattens dark and
         brownish where the tyre slid; dirt takes a dark skid line.
         The photo layers re-scale by this colour's luminance, so the
         leafy_grass photo darkens/flattens with the mark too. */
      if(skZone==='grass'){const m=sk*0.82;a[o]=lerp(a[o],0.085,m);a[o+1]=lerp(a[o+1],0.072,m);a[o+2]=lerp(a[o+2],0.034,m);}
      else if(skZone){const shade=1-sk*0.65;a[o]*=shade;a[o+1]*=shade;a[o+2]*=shade;}
      at.aMudInfo.array[(o/3)*2+1]=Math.max(d,skZone==='grass'?sk*0.55:0); // rut depth (or skid, on grass) for the photo-layer shading
    });
    // a height change also tilts the four neighbours
    _normCells.add(c);
    if(gx>0)_normCells.add(c-1); if(gx<GRID_N-1)_normCells.add(c+1);
    if(gz>0)_normCells.add(c-GRID_N); if(gz<GRID_N-1)_normCells.add(c+GRID_N);
  });
  _normCells.forEach(c=>{const gx=c%GRID_N,gz=Math.floor(c/GRID_N);forCell(gx,gz,(at,o)=>setNormal(at.normal.array,o,gx,gz));});
  dirtyCells.clear(); _normCells.clear();
  for(const k of blocks)if(k.lastDirty>=0){
    for(const name of rutDynamic)markBufferRange(k.g.attributes[name],k.firstDirty,k.lastDirty);
    k.firstDirty=Infinity;k.lastDirty=-1;
  }
  refreshRutDetail();
}
/* Water surfaces */
const waterMat=new THREE.MeshStandardMaterial({color:0x2f5a63,transparent:true,opacity:0.74,roughness:0.12,metalness:0,depthWrite:false});
const isMudSpot=(x,z)=>zoneAt(x,z).startsWith('mud');
/* WaterBody(x0,z0,width,depth,level,cell): one rectangular grid of cells of size `cell` metres starting at world
   (x0,z0), resting surface at `level`. For a pond, set `body.pond = <Pond>` right after construction and call
   refresh() a few times so the edge alpha settles. Per-cell arrays: h/hp/hn wave height now/previous/next,
   wet (1 = water simulated here), base (resting surface), ground (terrain height), dep (pond real depth).
   Each water body is a grid of surface heights obeying a damped wave equation.
   Moving bodies shift water from where they arrive to where they leave (volume
   is conserved), which gives bow waves, wakes and reflections off the banks. */
const waveMat=new THREE.MeshStandardMaterial({vertexColors:true,transparent:true,opacity:0.76,roughness:0.12,metalness:0,depthWrite:false});
// Los sólidos opacos escriben su profundidad antes del pase transparente.
 // Así el agua sigue visible entre piezas y se mezcla sobre las caras sumergidas.
 // Las cajas de desplazamiento pertenecen exclusivamente a la simulación.
const HULL_BOXES=16;
const WATER_BASE=new THREE.Color(0x2f5a63);
const waterBodies=[];
class WaterBody{
  constructor(x0,z0,w,d,level,cell,round){
    const nx=this.nx=Math.round(w/cell)+1, nz=this.nz=Math.round(d/cell)+1;
    Object.assign(this,{x0,z0,level,dx:w/(nx-1),dz:d/(nz-1),active:0,acc:0});
    this.h=new Float32Array(nx*nz); this.hp=new Float32Array(nx*nz); this.hn=new Float32Array(nx*nz);
    this.waveSnapshot=null; // Copia inmutable de las alturas para la grabadora.
    this.connected=new Uint8Array(nx*nz); this.wet=new Uint8Array(nx*nz); this.base=new Float32Array(nx*nz).fill(level); this.pond=false;
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const x=x0+i*this.dx, z=z0+j*this.dz;
      const inside=!round||Math.hypot(x-round.x,z-round.z)<=round.r;
      this.ground=this.ground||new Float32Array(nx*nz); this.ground[j*nx+i]=round&&Math.hypot(x-round.x,z-round.z)>round.r?10:baseHeight(x,z);
      this.wet[j*nx+i]=inside&&this.ground[j*nx+i]<level&&i>0&&j>0&&i<nx-1&&j<nz-1?1:0;
    }
    // surface mesh in strips, so only moving strips are re-uploaded and off-screen ones culled
    this.parts=[]; const STRIP=64;
    this.stripWidth=STRIP;
    this.awake=new Uint8Array(Math.ceil((nx-1)/STRIP));
    this.nextAwake=new Uint8Array(this.awake.length);
    for(let s0=0;s0<nx-1;s0+=STRIP){
      const n=Math.min(STRIP,nx-1-s0), W=n+1;
      const pos=new Float32Array(W*nz*3), nor=new Float32Array(W*nz*3), col=new Float32Array(W*nz*4), idx=[];
      for(let j=0;j<nz;j++)for(let i=0;i<W;i++){
        const o=(j*W+i)*3, q=(j*W+i)*4;
        pos[o]=x0+(s0+i)*this.dx; pos[o+1]=level; pos[o+2]=z0+j*this.dz; nor[o+1]=1;
        col[q]=WATER_BASE.r;col[q+1]=WATER_BASE.g;col[q+2]=WATER_BASE.b;
        if(i<n&&j<nz-1){
          const p=j*W+i, cx=pos[o]+this.dx/2, cz=pos[o+2]+this.dz/2;
          idx.push(p,p+W,p+1,p+W,p+W+1,p+1);
        }
      }
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.BufferAttribute(pos,3));
      g.setAttribute('normal',new THREE.BufferAttribute(nor,3));
      g.setAttribute('color',new THREE.BufferAttribute(col,4));
      g.setIndex(idx); g.computeBoundingSphere(); g.boundingSphere.radius+=0.4;
      const m=new THREE.Mesh(g,waveMat); m.renderOrder=2; scene.add(m);
      this.parts.push({g,s0,W,material:m.material});
    }
    waterBodies.push(this);
    this.upload(true);
  }
  contains(x,z){return x>this.x0&&z>this.z0&&x<this.x0+(this.nx-1)*this.dx&&z<this.z0+(this.nz-1)*this.dz;}
  /* add a smooth bump of water of the given volume (m3, negative = hollow). Safe to call every frame:
     displacement only (no velocity), capped per cell, ignores dry cells. */
  splat(x,z,volume,radius){
    const {nx,nz,dx,dz}=this, ci=(x-this.x0)/dx, cj=(z-this.z0)/dz, ri=Math.ceil(radius/dx), rj=Math.ceil(radius/dz);
    const cells=[]; let sum=0;
    for(let j=Math.max(0,Math.floor(cj)-rj);j<=Math.min(nz-1,Math.ceil(cj)+rj);j++)
    for(let i=Math.max(0,Math.floor(ci)-ri);i<=Math.min(nx-1,Math.ceil(ci)+ri);i++){
      const k=j*nx+i; if(!this.wet[k])continue;
      const q=Math.hypot((i-ci)*dx,(j-cj)*dz)/radius; if(q>=1)continue;
      const f=(1-q*q)*(1-q*q); cells.push(k,f); sum+=f;
    }
    if(!sum)return;
    this.waveSnapshot=null;
    // a bump squeezed into a few wet cells (next to the hull / a bank) must not turn into a tall spike:
    // spread it as if the whole disc were wet and let the part that has no water to go to vanish
    const full=Math.PI*radius*radius/(3*dx*dz), unit=volume/(Math.max(sum,full*0.6)*dx*dz);
    const h=this.h, hp=this.hp;
    for(let c=0;c<cells.length;c+=2){
      const k=cells[c], change=unit*cells[c+1];
      // Una perturbación débil no debe recortar una cresta de impacto que pasa.
      const dh=change>0?Math.min(change,Math.max(0,0.16-h[k])):Math.max(change,Math.min(0,-0.14-h[k]));
      const nv=h[k]+dh;
      this.awake[Math.min(this.awake.length-1,Math.floor((k%nx)/this.stripWidth))]=1;
      h[k]=nv; hp[k]+=dh; // moved, not kicked: no velocity is added, so repeated splats cannot pump energy
    }
    this.active=6; // seconds to keep simulating
  }
  // Velocidad inicial en dos lóbulos: depresión bajo el contacto y cresta
  // alrededor. Se normalizan por separado sobre agua mojada para compensar
  // sus volúmenes incluso cuando parte del anillo cae sobre la orilla.
  impactWave(x,z,radius,flux){
    if(!(flux>0))return;
    const {nx,nz,dx,dz}=this, r=Math.max(radius,1.5*Math.max(dx,dz));
    const cx=(x-this.x0)/dx,cz=(z-this.z0)/dz,outer=2*r;
    const cells=this.impactCells||(this.impactCells=[]);cells.length=0;
    let innerSum=0,outerSum=0;
    for(let j=Math.max(1,Math.ceil(cz-outer/dz));j<=Math.min(nz-2,Math.floor(cz+outer/dz));j++){
      for(let i=Math.max(1,Math.ceil(cx-outer/dx));i<=Math.min(nx-2,Math.floor(cx+outer/dx));i++){
        const k=j*nx+i;if(!this.wet[k])continue;
        const q=Math.hypot((i-cx)*dx,(j-cz)*dz)/r;
        if(q>=2)continue;
        const weight=q<1?-((1-q*q)**2):Math.sin(Math.PI*(q-1))**2;
        cells.push(k,weight);
        if(weight<0)innerSum-=weight;else outerSum+=weight;
      }
    }
    if(innerSum<0.1||outerSum<0.1)return;
    this.waveSnapshot=null;
    // h-hp representa velocidad por un paso fijo de 1/60 s. Aplicar el
    // impulso una vez permite que la ecuación de ondas transporte la cresta.
    const stepVolume=flux/(60*dx*dz);
    const unit=Math.min(stepVolume,0.055*Math.min(innerSum,outerSum));
    for(let n=0;n<cells.length;n+=2){
      const k=cells[n],w=cells[n+1];
      this.hp[k]-=unit*w/(w<0?innerSum:outerSum);
      this.awake[Math.floor((k%nx)/this.stripWidth)]=1;
    }
    this.active=6;
  }
  /* advance the wave equation at a fixed 60 Hz; sleeps (and flattens) when nothing disturbed it for ~6 s */
  step(dt){
    this.replayingWaves=false;
    if(this.active<=0&&!(this.peakAll>4e-4))return; // asleep: nothing moving
    this.active=Math.max(this.active-dt,-6); this.acc=Math.min(this.acc+dt,0.05); // after the timer, keep going until waves die out
    const T=1/60, C=2.8, {nx,nz,wet}=this; let moved=false;
    const kx=(C*T/this.dx)**2, kz=(C*T/this.dz)**2;
    while(this.acc>=T){
      this.acc-=T; moved=true;this.waveSnapshot=null;
      const h=this.h,hp=this.hp,hn=this.hn;
      // Cada franja lee el mismo estado anterior. Al alcanzar su borde,
      // la onda despierta la vecina para el siguiente paso, sin costuras.
      this.nextAwake.fill(0);
      for(let sector=0;sector<this.parts.length;sector++){
        if(!this.awake[sector])continue;
        const part=this.parts[sector], first=Math.max(1,part.s0);
        const end=Math.min(nx-1,part.s0+this.stripWidth);
        let peak=0;
        part.dirty=true;
        for(let j=1;j<nz-1;j++)for(let i=first,k=j*nx+first;i<end;i++,k++){
        if(!wet[k]){hn[k]=0;continue;}
        const c=h[k]; // dry neighbours reflect the wave
        const l=wet[k-1]?h[k-1]:c, r=wet[k+1]?h[k+1]:c, u=wet[k-nx]?h[k-nx]:c, d=wet[k+nx]?h[k+nx]:c;
        const visc=(wet[k-1]?h[k-1]-hp[k-1]:0)+(wet[k+1]?h[k+1]-hp[k+1]:0)+(wet[k-nx]?h[k-nx]-hp[k-nx]:0)+(wet[k+nx]?h[k+nx]-hp[k+nx]:0)-4*(c-hp[k]);
        let nv=(c+(c-hp[k])*0.992+visc*0.027+kx*(l+r-2*c)+kz*(u+d-2*c))*0.99991;
        hn[k]=clamp(Number.isFinite(nv)?nv:0,-0.36,0.38); // límite de estabilidad para impactos simultáneos
      }
        // Incluye velocidad y altura: en un cruce por cero la onda sigue viva.
        for(let j=1;j<nz-1;j++){
          const row=j*nx;
          for(let i=first;i<end;i++)peak=Math.max(peak,Math.abs(hn[row+i]),Math.abs(h[row+i]));
          if(sector&&Math.abs(hn[row+first])>1e-6)this.nextAwake[sector-1]=1;
          if(sector+1<this.parts.length&&Math.abs(hn[row+end-1])>1e-6)this.nextAwake[sector+1]=1;
        }
        if(peak>1e-6)this.nextAwake[sector]=1;
        else for(let j=1;j<nz-1;j++){
          const from=j*nx+first,to=j*nx+end;
          h.fill(0,from,to); hp.fill(0,from,to); hn.fill(0,from,to);
        }
      }
      this.awake.set(this.nextAwake);
      this.hp=h; this.h=hn; this.hn=hp;
    }
    if(this.active<=0&&(this.peakAll<=4e-4||this.active<=-6)){this.waveSnapshot=null;this.h.fill(0);this.hp.fill(0);this.hn.fill(0);this.awake.fill(0);this.peakAll=0;this.upload(true);return;}
    if(moved)this.upload();
  }
  /* recompute `wet`/`base`/`dep` in a window around (cx,cz): call when the ground changed (ponds do it
     themselves via version) or the vehicle is near. `hull` (world->local matrix) carves the hull out of the water. */
  refresh(cx,cz,radius,hull){
    const {nx,nz,dx,dz}=this;
    const i0=Math.max(0,Math.floor((cx-radius-this.x0)/dx)), i1=Math.min(nx-1,Math.ceil((cx+radius-this.x0)/dx));
    const j0=Math.max(0,Math.floor((cz-radius-this.z0)/dz)), j1=Math.min(nz-1,Math.ceil((cz+radius-this.z0)/dz));
    for(const part of this.parts)if(part.s0<=i1&&part.s0+part.W>=i0){
      part.dirty=true;part.shoreDirty=true;
    }
    let depthChanged=false;
    const p=hull?_s1:null;
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const k=j*nx+i, x=this.x0+i*dx, z=this.z0+j*dz, ground=this.ground[k]-deformAt(x,z);
      const surface=this.pond?this.pond.surface(x,z):floodSurface(x,z);
      const connected=Number.isFinite(surface)&&surface>ground;
      this.connected[k]=connected?1:0;
      // Un vértice seco forma triángulos con los mojados. Su altura jamás
      // debe arrastrar hacia arriba el borde translúcido de una lámina.
      if(this.pond){this.base[k]=connected?surface:Math.min(ground-0.03,this.pond.dryEdgeLevel);
        const dp=this.dep||(this.dep=new Float32Array(nx*nz)), tgt=this.pond.depthAt(x,z);
        const before=dp[k];
        dp[k]=connected?dp[k]+(tgt-dp[k])*(tgt>dp[k]?0.5:0.25):0; // edge fades in/out over a few updates instead of popping
        if(dp[k]!==before)depthChanged=true;
      }
      const edge=i===0||j===0||i===nx-1||j===nz-1;
      if(this.pond&&edge)this.base[k]=Math.min(ground-0.03,this.pond.dryEdgeLevel);
      let wet=connected&&!edge&&this.base[k]-ground>0.008?1:0;
      if(wet&&hull){p.set(x,this.base[k],z).applyMatrix4(hull);
        if(hullContainsLocal(p))wet=0;}
      this.wet[k]=wet; if(!wet){if(this.h[k]||this.hp[k])this.waveSnapshot=null;this.h[k]=0;this.hp[k]=0;}
    }
    this.shoreSettled=!depthChanged;
  }
  /* write heights, normals and edge alpha into the mesh strips (only strips that changed).
     The colour is one flat water colour: NO foam, wave shading or any other pattern is
     painted on the surface — what the eye sees is only the real vertex displacement
     (heights + the normals derived from them) and the shoreline alpha from real depth. */
  upload(force,onlyDirty=false){
    const {nx,nz,h,dx,dz,level}=this; let pkAll=0;
    for(const p of this.parts){
      // Un cambio de orilla puede pedir subir esta franja aun si no tiene olas.
      if((onlyDirty||!force)&&!p.dirty){pkAll=Math.max(pkAll,p.prevPeak||0);continue;}
      p.dirty=false;
      const at=p.g.attributes, pos=at.position.array, nor=at.normal.array, col=at.color.array;
      // Una onda cambia vértices y normales. La transparencia depende de la
      // profundidad y de la conexión con la fuente; se actualiza por separado.
      const updateShore=force||p.shoreDirty||(!this.pond&&p.soilVersion!==deformVersion);
      let alphaChanged=false;
      const pondDepth=this.pond&&this.dep;
      const twiceDx=2*dx,twiceDz=2*dz;
      let peak=0;
      for(let j=0;j<nz;j++){
        const row=j*nx,up=Math.max(0,j-1)*nx,down=Math.min(nz-1,j+1)*nx;
        for(let i=0;i<p.W;i++){
          const gi=p.s0+i, k=row+gi, o=(j*p.W+i)*3, q=(j*p.W+i)*4, v=h[k];
          // fade out over the last 5 cm of depth; ground above the surface shows dry
          if(updateShore){
            let value=0;
            if(this.connected[k]){
              const depth=pondDepth?pondDepth[k]:this.base[k]-(this.ground[k]-deformAt(this.x0+gi*dx,this.z0+j*dz));
              value=Math.fround(sstep(pondDepth?0.006:0,pondDepth?0.05:0.04,depth));
            }
            if(col[q+3]!==value){col[q+3]=value;alphaChanged=true;}
          }
          const sx=(h[row+Math.min(nx-1,gi+1)]-h[row+Math.max(0,gi-1)])/twiceDx;
          const sz=(h[down+gi]-h[up+gi])/twiceDz;
          const len=1/Math.sqrt(sx*sx+1+sz*sz);
          pos[o+1]=this.base[k]+v; nor[o]=-sx*len; nor[o+1]=len; nor[o+2]=-sz*len;
          peak=Math.max(peak,Math.abs(v));
        }
      }
      if(force||this.active>0||peak>1e-4||p.prevPeak>1e-4)at.position.needsUpdate=at.normal.needsUpdate=true;
      if(alphaChanged)at.color.needsUpdate=true;
      p.shoreDirty=false;p.soilVersion=deformVersion;
      p.prevPeak=peak; pkAll=Math.max(pkAll,peak);
    }
    this.peakAll=pkAll;
  }
}
for(const R of RIVERS){
  const wb=new WaterBody(-WORLD/2,R.z0-3.2,WORLD,R.z1-R.z0+6.4,R.waterY,0.3);
  wb.refresh(0,(R.z0+R.z1)/2,WORLD,null); wb.upload(true);
}
for(const pd of PONDS){
  pd.reset();
  const side=(pd.N-1)*CELL, body=new WaterBody(pd.x0,pd.z0,side,side,pd.p.waterY,pd.p.r>12?0.4:0.25);
  body.pond=pd; for(let n=0;n<10;n++)body.refresh(pd.p.x,pd.p.z,pd.rad,null); body.upload(true);
}
