/* ======== 04 · TERRENO VISUAL — materiales, bloques y surcos ======== */
'use strict';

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
  Object.assign(shader.uniforms,mudUniforms,gndUniforms,roughUniforms,terrainWeatherUniforms);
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
uniform vec4 uWeatherWet; uniform float uSoilWeatherWet;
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
 }
float rainDark=max(max(uWeatherWet.x*vGndInfo.x,uWeatherWet.y*vGndInfo.y),
  max(max(uWeatherWet.z*vGndInfo.z,uWeatherWet.w*vGndInfo.w),uSoilWeatherWet*max(vDirtF,vMudInfo.x)));
diffuseColor.rgb*=1.0-0.34*rainDark;`)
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
 }
float surfaceFilm=max(uWeatherWet.z*vGndInfo.z,uWeatherWet.w*vGndInfo.w);
roughnessFactor=mix(roughnessFactor,0.24,clamp(surfaceFilm*0.78,0.0,1.0));`)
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
terrMat.customProgramCacheKey=()=>'terrain-gnd-weather-v9';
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
  const m=new THREE.Mesh(g,terrainRenderMaterial());m.receiveShadow=true;scene.add(m);
  Object.assign(b,{m,g,fullIndex:g.index,firstDirty:Infinity,lastDirty:-1});
  rutSelectionDirty=true;lastTerrainX=Infinity;
}
// Las zonas lejanas usan los mismos vértices de altura/color pero
// menos triángulos. El perímetro mantiene TODOS los vértices para que cierre
// exactamente contra un bloque vecino de resolución completa.
const farTerrainIndices=new Map();
let lastTerrainX=Infinity,lastTerrainZ=Infinity;
const terrainDetailRadius={bajo:30,medio:40,alto:53,ultra:76};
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
  const x=camera.position.x,z=camera.position.z;
  if(!force&&Math.abs(x-lastTerrainX)<2&&Math.abs(z-lastTerrainZ)<2)return;
  lastTerrainX=x;lastTerrainZ=z;
  for(const b of blocks){
    const dx=Math.max(cellPos(b.x0)-x,0,x-cellPos(b.x0+b.w));
    const dz=Math.max(cellPos(b.z0)-z,0,z-cellPos(b.z0+b.h));
    if(!b.g)continue;
    const radius=terrainDetailRadius[gfxPreset]+(b.g.index===b.fullIndex?3:-3);
    const index=dx*dx+dz*dz>radius*radius?distantTerrainIndex(b.w,b.h):b.fullIndex;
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
   material — the pre-photo look — so the ground ALWAYS renders.
   Desde v119 la red cubre también el programa Lambert que usa
   Bajo (lowTerrainMaterial): antes no tenía respaldo y un fallo
   suyo dejaba el terreno invisible en ese preset. */
const terrFallbackMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.96,metalness:0});
const lowTerrainMaterial=new THREE.MeshLambertMaterial({vertexColors:true});
let terrainShaderFailed=false, lowTerrainFailed=false;
function terrainRenderMaterial(){
  return gfxPreset==='bajo'?(lowTerrainFailed?terrFallbackMat:lowTerrainMaterial):terrainShaderFailed?terrFallbackMat:terrMat;
}
function applyTerrainQuality(){
  const material=terrainRenderMaterial();
  updateApronMaterial(material);
  for(const b of blocks)if(b.m)b.m.material=material;
  for(const t of liveRutTiles)t.mesh.material=material;
}
let terrProgramVerdict=false, lambertProgramVerdict=false;
function checkTerrainProgram(){
  if(terrProgramVerdict&&lambertProgramVerdict)return;
  const progs=(renderer.info&&renderer.info.programs)||[];
  for(const p of progs){
    if(!p)continue;
    const key=String(p.cacheKey||'');
    if(!terrProgramVerdict&&key.indexOf('terrain-gnd')>=0){
      terrProgramVerdict=true;
      if(p.diagnostics&&p.diagnostics.runnable===false){
        console.warn('Terreno: el programa GLSL no compiló en este GPU; se usa el material plano de respaldo. Detalle:',p.diagnostics.programLog||p.diagnostics.fragmentShader&&p.diagnostics.fragmentShader.log||'');
        rutSelectionDirty=true;
        terrainShaderFailed=true;applyTerrainQuality();
      }
    }
    /* Red de seguridad de Bajo (v119): el terreno en Bajo usa el
       material Lambert, que antes no tenía respaldo — si su programa
       falla una vez en la GPU (hipótesis del mapa ausente del
       2026-11-29), el terreno queda invisible. Al fallar, se usa el
       mismo material plano de respaldo que para el texturizado. */
    if(!lambertProgramVerdict&&key.indexOf('lambert')===0){
      lambertProgramVerdict=true;
      if(p.diagnostics&&p.diagnostics.runnable===false){
        console.warn('Terreno (Bajo): el programa Lambert no compiló en este GPU; se usa el material plano de respaldo. Detalle:',p.diagnostics.programLog||p.diagnostics.fragmentShader&&p.diagnostics.fragmentShader.log||'');
        lowTerrainFailed=true;applyTerrainQuality();
      }
    }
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

// Reconstruir desde las capas físicas persistentes. La histéresis evita
// descargar y recrear el mismo bloque al oscilar cerca de su límite.
function updateHomeTerrainChunks(x,z,distance){
  const load=Math.min(145,distance+18),unload=load+35;
  const near=[];
  for(const b of blocks){
    const dx=Math.max(cellPos(b.x0)-x,0,x-cellPos(b.x0+b.w)),dz=Math.max(cellPos(b.z0)-z,0,z-cellPos(b.z0+b.h));
    const d=dx*dx+dz*dz;
    if(b.g&&d>unload**2){
      for(const t of liveRutTiles)if(t.block===b)closeRutTile(t);
      scene.remove(b.m);b.g.dispose();b.g=b.m=b.fullIndex=null;b.lastDirty=-1;rutSelectionDirty=true;
    }else if(!b.g&&d<load**2)near.push({b,d});
  }
  near.sort((a,b)=>a.d-b.d);
  for(const t of near.slice(0,3))openHomeBlock(t.b);
  return near.length<=3;
}
