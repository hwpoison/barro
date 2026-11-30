/* ======== 06 · OBJETOS DEL MAPA — señales, conos, piedras y barreras ======== */
'use strict';
const nodesBeforeScenery=new Set(scene.children);
const signPanelAero={
  center:V3(0,1.7,0),width:3.4,height:1.05,thickness:.0032,
  postCenter:V3(0,.9,0),postDiameter:.12,postLength:1.8
};

function resetCones(){for(const c of cones){c.mesh.position.copy(c.home);c.mesh.rotation.set(0,0,0);c.v.set(0,0,0);c.moving=false;c.rest=true;c.flat=false;if(c.ang)c.ang.set(0,0,0);c.restOff=c.home.y-groundHeight(c.home.x,c.home.z);}}
/* Props: signs, rocks, trees, cones */
function makeSign(text,x,z,rotY,color){
  const cv=document.createElement('canvas');cv.width=512;cv.height=160;const g=cv.getContext('2d');
  g.fillStyle='#221c14';g.fillRect(0,0,512,160);g.strokeStyle=color;g.lineWidth=10;g.strokeRect(8,8,496,144);
  g.fillStyle=color;g.font='bold 62px system-ui,"Segoe UI",Roboto,Arial,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(text,256,84);
  const tex=new THREE.CanvasTexture(cv);
  const grp=new THREE.Group();
  const {center,width,height,thickness,postCenter,postDiameter,postLength}=signPanelAero;
  const postRadius=postDiameter/2;
  const board=new THREE.Mesh(new THREE.BoxGeometry(width,height,.08),new THREE.MeshStandardMaterial({map:tex,roughness:0.7}));
  board.position.copy(center);board.castShadow=true;grp.add(board);
  const post=new THREE.Mesh(new THREE.CylinderGeometry(postRadius,postRadius,postLength),new THREE.MeshStandardMaterial({color:0x777b80,roughness:0.78,metalness:0.48}));
  post.position.copy(postCenter);grp.add(post);
  grp.position.set(x,baseHeight(x,z),z);grp.rotation.y=rotY;scene.add(grp);
  // Chapa de aluminio de 3,2 mm, poste de acero y herrajes. El cimiento queda en el suelo.
  const panelMass=width*height*thickness*2700,postMass=postLength*3.72,mass=panelMass+postMass+3;
  const centerY=(panelMass*center.y+postMass*post.position.y+3*1.6)/mass;
  // Valores efectivos de rotura por golpe (N·m·s y N·s) y de flexión sostenida.
  return initBody({mesh:grp,vel:V3(),ang:V3(),kind:'sign',contactMaterial:'metal',
    anchorImpulse:105,anchorShearImpulse:220,
    aeroPanel:signPanelAero,anchorStiffness:150000,anchorYieldMoment:8500,
    collider:{center:V3(0,centerY,0),density:2800,gyration2:0.9,hulls:[
      boxPts(V3(-1.7,1.175,-0.04),V3(1.7,2.225,0.04)),cylPts(0.06,0,1.8,0.06,8)]},
    mass,r:0.95,R:1.0,rest:true,cy:centerY,cyEff:centerY,
    restOff:0,uprooted:false,x,z,y:grp.position.y});
}
makeSign('BARRO LIVIANO',-8,16,0.5,'#9ed07a'); makeSign('BARRO MEDIO',-8,27,0.5,'#ffb454'); makeSign('BARRO PROFUNDO',-8,38,0.5,'#ff5d3a'); makeSign('ARENA',8,20,-0.5,'#ffd98a');
makeSign('RÍO · VADEO',6,-6,0,'#5ec8e6'); makeSign('SALTOS',14,-24,0,'#9ed07a');
makeSign('GRAVA',-9,-24,0,'#cfc8b8');
makeSign('CHARCO',8.4,41.8,-0.5,'#5ec8e6');
makeSign('PISTA DE CEMENTO',9.5,58.5,-0.45,'#d7dcde');
/* Pista de velocidad: the sign stands on the grass at the south
   shoulder of the east gateway, facing the drivers who approach
   from the map — the gate itself is the gap in the east berm. */
makeSign('VELOCIDAD',70,40,-Math.PI/2+0.35,'#d7dcde');
for(const b of BANKS)makeSign(b.name,BANK_X+8,(b.z0+b.z1)/2,-Math.PI/2,b.mat==='mud'?'#c98d54':'#ffd98a');
/* Real rock texture (Poly Haven rock_face_03, CC0 —
   https://polyhaven.com/a/rock_face_03): loaded from the project
   files (assets/textures/) like every other asset and assigned on load, so a
   missing file degrades to the flat stone colour instead of black
   rocks. Diffuse + roughness + OpenGL normal map; the dodecahedron
   UVs wrap the photo around each stone. */
const rockMat=new THREE.MeshStandardMaterial({color:0x77705f,roughness:0.95});
/* Stone shader: the photo alone tiles identically on every rock,
   so a world-space procedural layer is injected over it — large
   mineral mottling (patches of lighter/darker stone at ~3 m
   scale), fine crystalline grain (~7 cm) in the albedo, and
   roughness that varies with the same noise so worn faces catch
   the light differently from fresh ones. World position (not UV)
   drives it, so two rocks never share the same pattern and the
   pattern does not swim when a rock rolls. */
rockMat.onBeforeCompile=(shader)=>{
  shader.vertexShader=shader.vertexShader
    .replace('#include <common>','#include <common>\nvarying vec3 vRockW;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvRockW=(modelMatrix*vec4(transformed,1.0)).xyz;');
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>',`#include <common>
varying vec3 vRockW;
float rHash(vec3 p){ return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453); }
float rNoise(vec3 p){
  vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(rHash(i),rHash(i+vec3(1,0,0)),f.x),mix(rHash(i+vec3(0,1,0)),rHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(rHash(i+vec3(0,0,1)),rHash(i+vec3(1,0,1)),f.x),mix(rHash(i+vec3(0,1,1)),rHash(i+vec3(1,1,1)),f.x),f.y),f.z);
}`)
    .replace('#include <color_fragment>',`#include <color_fragment>
float rMot=rNoise(vRockW*0.35);
float rGrain=rNoise(vRockW*14.0);
diffuseColor.rgb*= (0.82+0.36*rMot)*(0.94+0.12*rGrain);`)
    .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
roughnessFactor=clamp(roughnessFactor+(rMot-0.5)*0.3+(rGrain-0.5)*0.12,0.55,1.0);`);
};
rockMat.customProgramCacheKey=()=>'rock-v1';
{
  /* Por texLoad (01-assets), como todas las texturas: el canal
     <img> de TextureLoader no entregaba las fotos en el equipo
     del jugador. */
  const rmk=(file,srgb,assign)=>{
    const t=texLoad('assets/textures/'+file,()=>assign(t));
    t.wrapS=t.wrapT=THREE.RepeatWrapping;
    if(srgb)t.colorSpace=THREE.SRGBColorSpace;
    trackSurfaceTexture(t);
    return t;
  };
  rmk('rock_face_03_diff_1k.jpg',  true, t=>{rockMat.map=t;rockMat.color.set(0xffffff);rockMat.needsUpdate=true;});
  rmk('rock_face_03_rough_1k.jpg', false,t=>{rockMat.roughnessMap=t;rockMat.needsUpdate=true;});
  rmk('rock_face_03_nor_gl_1k.jpg',false,t=>{rockMat.normalMap=t;rockMat.normalScale.set(0.7,0.7);rockMat.needsUpdate=true;});
}
for(let i=0;i<26;i++){
  const a=Math.random()*Math.PI*2,r=55+Math.random()*35,x=Math.cos(a)*r,z=Math.sin(a)*r;
  if(Math.abs(x)<10||Math.abs(z-46)<9)continue; if(cementFactorAt(x,z)>0)continue; // keep the cement track clear
  if(apronFactorAt(x,z)>0.02)continue; // keep the speed-track gate corridor clear
  const rr=0.5+Math.random()*1.4; const rock=new THREE.Mesh(new THREE.DodecahedronGeometry(rr,0),rockMat);
  rock.position.set(x,baseHeight(x,z)+0.2,z);rock.rotation.set(Math.random()*3,Math.random()*3,Math.random()*3);rock.castShadow=true;scene.add(rock);
  makeRock(rock,x,z,rr); // Masa según el volumen y la litología de este bloque.
}
// Decoración inmóvil: agrupar copias por prototipo y sector conserva el
// descarte por cámara. Los cuerpos que pueden moverse siguen siendo independientes.
const sceneryBatches=new Map();
function addSceneryInstance(prototype,x,y,z,scale){
  const key=prototype.uuid+','+Math.floor(x/48)+','+Math.floor(z/48);
  let batch=sceneryBatches.get(key);
  if(!batch){batch={prototype,matrices:[]};sceneryBatches.set(key,batch);}
  const matrix=new THREE.Matrix4().makeScale(scale,1,scale);
  matrix.setPosition(x,y,z);batch.matrices.push(matrix);
}
function finishSceneryInstances(){
  for(const {prototype,matrices} of sceneryBatches.values()){
    const mesh=new THREE.InstancedMesh(prototype.geometry,prototype.material,matrices.length);
    matrices.forEach((matrix,index)=>mesh.setMatrixAt(index,matrix));
    mesh.castShadow=true;mesh.computeBoundingSphere();scene.add(mesh);
  }
  sceneryBatches.clear();
}
const trunkMat=new THREE.MeshStandardMaterial({color:0x5a4632,roughness:0.9});
const leafMat=new THREE.MeshStandardMaterial({color:0x49682e,roughness:0.9});
const trunkPrototype=new THREE.Mesh(new THREE.CylinderGeometry(0.16,0.24,2.6),trunkMat);
const crownPrototype=new THREE.Mesh(new THREE.ConeGeometry(1,3.4,7),leafMat);
for(let i=0;i<40;i++){
  const a=Math.random()*Math.PI*2,r=62+Math.random()*30,x=Math.cos(a)*r,z=Math.sin(a)*r;
  if(Math.abs(x)<10||Math.abs(z-46)<9)continue; if(cementFactorAt(x,z)>0)continue; // keep the cement track clear
  if(apronFactorAt(x,z)>0.02)continue; // keep the speed-track gate corridor clear
  const y=baseHeight(x,z);
  addSceneryInstance(trunkPrototype,x,y+1.3,z,1);
  addSceneryInstance(crownPrototype,x,y+4.1,z,1.5+Math.random());
  obstacles.push({x,z,y,top:y+2.6,r:0.24});
}
/* Visible map border: low earth berms at ±90 m, matching the physical
   clamp in the physics step — the car bumps them and cannot leave.
   The EAST berm is split in two: the gap between them (z −55..55) is
   the gate onto the pista de velocidad (03-terrain, APRON), and the
   physics border in 11 opens only through that same gap. */
const bermMat=new THREE.MeshStandardMaterial({color:0x6a5136,roughness:1});
[[0,-90,WORLD,0],[0,90,WORLD,0],[-90,0,0,1],[90,-75,40,1],[90,75,40,1]].forEach(b=>{
  const len=b[2]||WORLD;
  const berm=new THREE.Mesh(new THREE.BoxGeometry(b[3]?0.9:len,0.7,b[3]?len:0.9),bermMat);
  berm.position.set(b[0],0.3,b[1]);berm.castShadow=true;berm.receiveShadow=true;scene.add(berm);
});
const coneMat=new THREE.MeshStandardMaterial({color:0xe86a1e,roughness:0.6});
const coneBaseMat=new THREE.MeshStandardMaterial({color:0x252324,roughness:.96});
const coneHeight=.711,coneHalfBase=.1715,coneBaseHeight=.043;
const coneBaseGeometry=new THREE.BoxGeometry(2*coneHalfBase,coneBaseHeight,2*coneHalfBase);
const coneShellGeometry=new THREE.CylinderGeometry(.024,.145,coneHeight-coneBaseHeight,10);
const coneCollider={center:V3(0,.10,0),density:1060,gyration2:.03,hulls:[
  boxPts(V3(-coneHalfBase,0,-coneHalfBase),V3(coneHalfBase,coneBaseHeight,coneHalfBase)),
  cylPts(.145,coneBaseHeight,coneHeight,.024,8)
]};
function placeCone(x,z){
  const c=new THREE.Group(),base=new THREE.Mesh(coneBaseGeometry,coneBaseMat),shell=new THREE.Mesh(coneShellGeometry,coneMat);
  base.position.y=coneBaseHeight/2;shell.position.y=(coneHeight+coneBaseHeight)/2;
  base.castShadow=shell.castShadow=true;c.add(base,shell);
  const y=groundHeight(x,z);
  c.position.set(x,y,z);scene.add(c);
  const v=V3();
  // Cono vial de 28 pulgadas y 10 lb con lastre de caucho en el pie.
  cones.push(initBody({mesh:c,home:c.position.clone(),v,vel:v,kind:'cone',mass:4.54,
    collider:coneCollider,contactMaterial:'rubber',groundGrip:1.20,
    r:coneHalfBase,R:.62,rest:true,restOff:0,x,y,z}));
}
[[-6,50],[6,50],[-6,-32],[6,-32],[-9,-14],[9,-14]].forEach(([x,z])=>placeCone(x,z));
[-1,1].forEach(sg=>{
  placeCone(sg*(RAMP.halfW+.5),RAMP.lipS+.4);
  placeCone(sg*(RAMP.halfW+.5),RAMP.lipN-.4);
  placeCone(92,sg*54);
});
/* Tall marker poles with orange pennants at both ends of each ramp,
   plus a sign on each approach — the ramps must be findable from
   down the road, not just visible once you are on top of them. */
const flagMat=new THREE.MeshStandardMaterial({color:0xff7a1a,roughness:0.55,side:THREE.DoubleSide});
const poleMat=new THREE.MeshStandardMaterial({color:0x4a3826,roughness:0.9});
const polePrototype=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.06,2.6,8),poleMat);
const flagPrototype=new THREE.Mesh(new THREE.BoxGeometry(0.85,0.5,0.04),flagMat);
function makeFlag(x,z){
  const y=baseHeight(x,z);
  const group=new THREE.Group(),pole=polePrototype.clone(),flag=flagPrototype.clone();
  pole.position.y=1.3;flag.position.set(0.45,2.28,0);group.add(pole,flag);
  group.position.set(x,y,z);scene.add(group);
  initBody({mesh:group,kind:'flag',contactMaterial:'wood',anchorImpulse:12,
    collider:{center:V3(0,1.3,0),density:600,gyration2:0.58,hulls:[
      cylPts(0.06,0,2.6,0.05,8),boxPts(V3(0.025,2.03,-0.02),V3(0.875,2.53,0.02))]},
    x,y,z,mass:6,R:1.4,r:0.06,vel:V3(),ang:V3(),rest:true});
}
[-1,1].forEach(sg=>{
  const fx2=sg*(RAMP.halfW+0.9);
  makeFlag(fx2,RAMP.baseS+0.6); makeFlag(fx2,RAMP.lipS+0.5);
  makeFlag(fx2,RAMP.baseN-0.6); makeFlag(fx2,RAMP.lipN-0.5);
});
finishSceneryInstances();
makeSign('RAMPA DE SALTO',5.6,-1.6,0,'#ffb454');
makeSign('RAMPA DE SALTO',-5.6,-28.6,Math.PI,'#ffb454');
/* Crash-test area next to the start: wall on the asphalt, rocks and posts */
{
  const wallMat=new THREE.MeshStandardMaterial({color:0xa7a49c,roughness:0.9});
  /* The crash-test wall is concrete: it wears the same real cement
     photo as the perimeter track (concrete_floor_02, Poly Haven
     CC0 — texture objects shared with the shader in 04-terrain-render). */
  if(typeof gndUniforms!=='undefined'&&gndUniforms.tCemDiff.value){
    wallMat.map=gndUniforms.tCemDiff.value; wallMat.roughnessMap=gndUniforms.tCemRough.value; wallMat.normalMap=gndUniforms.tCemNorm.value;
    wallMat.color.set(0xffffff);
  }
  const addWall=(x,z,w,d,h=1.3,sink=0)=>{const y=baseHeight(x,z)-sink;const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),wallMat);
    m.position.set(x,y+h/2,z);m.castShadow=true;m.receiveShadow=true;scene.add(m);walls.push({x,y,z,hx:w/2,hz:d/2,top:y+h});};
  addWall(0,72,6,0.8);
  /* End of the 2 km speed straight: a VISIBLE wall of 16 concrete
     blocks across the whole corridor (z −67..+67) at x=2146, so a
     full-speed run ends in a real crash, not in an invisible clamp.
     The blocks live in the same `walls` registry as the crash-test
     wall (same cement-photo material), so the general static-contact
     law (contactStatic + tyre support) is what stops the car — no
     special case. The map clamp behind it (11-physics) sits at
     x=2171, past the barrier: the wall stops you, the clamp is
     only a backstop. «FIN DE PISTA» signs and orange pennants mark
     the end from down the straight; low kerbs (h 0.7, sunk 0.15 so
     they never float over the measured ground line) run along both
     sides of the corridor from x=90 to x=2170 — east of the
     VELOCIDAD gate (|z| ≤ 55), so they block neither the gate nor
     the apron. */
  for(const z of [-62.8,-54.4,-46,-37.6,-29.2,-20.8,-12.4,-4,4.4,12.8,21.2,29.6,38,46.4,54.8,63.2])addWall(2146,z,0.8,8.4,2.0);
  makeSign('FIN DE PISTA',2100,58,-Math.PI/2+0.2,'#ff5d3a');
  makeSign('FIN DE PISTA',2100,-58,-Math.PI/2+0.2,'#ff5d3a');
  makeFlag(2140,60); makeFlag(2140,-60);
  addWall(1130,66.5,2080,0.6,0.7,0.15);
  addWall(1130,-66.5,2080,0.6,0.7,0.15);
  for(const [x,z,r] of [[9,36,0.9],[13,61,0.6],[-12,57,1.1]]){const y=baseHeight(x,z)+r*0.4;
    const m=new THREE.Mesh(new THREE.DodecahedronGeometry(r,0),rockMat);m.position.set(x,y,z);m.castShadow=true;scene.add(m);makeRock(m,x,z,r);}
  for(const [x,z] of [[-10,37],[-10,34],[10,62]]){const y=baseHeight(x,z);
    const m=new THREE.Mesh(new THREE.CylinderGeometry(0.18,0.2,1.5,10),trunkMat);m.position.set(x,y+0.75,z);m.castShadow=true;scene.add(m);obstacles.push({x,z,y,top:y+1.5,r:0.2});}
}

// La colisión de los objetos es independiente de su presencia en la escena.
const sceneryTiles=[];
{
  const buckets=new Map(),dynamic=new Set(BODIES.map(o=>o.mesh));
  for(const mesh of [...scene.children]){
    if(nodesBeforeScenery.has(mesh)||dynamic.has(mesh))continue;
    const box=new THREE.Box3().setFromObject(mesh);
    if(box.isEmpty())continue;
    const key=box.max.x-box.min.x>300?'rail':Math.floor(mesh.position.x/96);
    let tile=buckets.get(key);
    if(!tile){
      tile={group:new THREE.Group(),box:new THREE.Box3()};buckets.set(key,tile);sceneryTiles.push(tile);
    }
    tile.box.union(box);tile.group.add(mesh);
  }
  nodesBeforeScenery.clear();
}
function updateSceneryResidency(x,z,distance){
  for(const {group,box} of sceneryTiles){
    const d=chunkDistance(x,z,box.min.x,box.min.z,box.max.x,box.max.z);
    if(group.parent&&d>distance+36)scene.remove(group);
    else if(!group.parent&&d<=distance+16)scene.add(group);
  }
  for(const o of BODIES){
    if(o.dead)continue;
    const m=o.mesh,limit=distance+(m.parent?36:16)+(o.R||0);
    const near=Math.abs(m.position.x-x)<=limit&&Math.abs(m.position.z-z)<=limit;
    if(!near&&m.parent===scene)scene.remove(m);
    else if(near&&!m.parent)scene.add(m);
  }
}
