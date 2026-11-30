/* ======== HUELLAS — banda de contacto, material y grabación ======== */
'use strict';

// Color en luz lineal (THREE.Color), opacidad de rodadura, de arrastre
// y tipo de perfil: 0 caucho, 1 superficie barrida, 2 tierra impresa.
const tyreMarkProfiles={
  asphalt: [0x171616,0,0.53,0],
  cement: [0x36332e,0,0.65,0],
  grass: [0x687041,0.23,0.57,1,0x605035],
  dirt: [0x705338,0.20,0.48,1],
  gravel: [0x82745d,0.15,0.39,1],
  sand: [0xae8651,0.32,0.32,2],
  mudShallow: [0x604430,0.30,0.38,2],
  mud: [0x493223,0.35,0.36,2],
  mudDeep: [0x39271c,0.36,0.37,2],
  wetmud: [0x4c362b,0.28,0.35,2],
  riverbed: [0x675844,0.13,0.24,2],
  transfer: [0x644631,0.62,0.31,2]
};
for(const profile of Object.values(tyreMarkProfiles)){
  profile[0]=new THREE.Color(profile[0]);
  profile[4]=profile[4]===undefined?profile[0]:new THREE.Color(profile[4]);
}
const tyreMarkMaterial=new THREE.MeshLambertMaterial({
  vertexColors:true,transparent:true,depthWrite:false,side:THREE.DoubleSide,
  polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-3
});
tyreMarkMaterial.onBeforeCompile=shader=>{
  shader.vertexShader=shader.vertexShader
    .replace('#include <common>','#include <common>\nattribute vec4 aTyreMark;\nvarying vec4 vTyreMark;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\nvTyreMark=aTyreMark;');
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>',`#include <common>
varying vec4 vTyreMark;
float trailNoise(vec2 p){
  p=fract(p*vec2(.1031,.11369));
  p+=dot(p,p.yx+19.19);
  return fract((p.x+p.y)*p.x);
}`)
    .replace('#include <color_fragment>',`#include <color_fragment>
float across=abs(vTyreMark.x), along=vTyreMark.y;
float grain=trailNoise(floor(vec2(vTyreMark.x*41.0,along*108.0)));
float edgeNoise=trailNoise(vec2(floor(along*19.0),sign(vTyreMark.x)));
float edge=1.0-smoothstep(.73-.15*edgeNoise,1.0,across);
float streak=trailNoise(vec2(floor(vTyreMark.x*29.0),floor(along*1.8)));
if(vTyreMark.z<.5){
  diffuseColor.a*=edge*(.56+.24*streak+.20*grain);
}else{
  float block=abs(fract(along/.16+across*.76)-.5);
  float lugs=1.0-smoothstep(.25,.42,block);
  float tread=mix(1.0,.38+.62*lugs,vTyreMark.w);
  float shoulders=vTyreMark.z>1.5?mix(.64,1.0,smoothstep(.32,.83,across)):1.0;
  diffuseColor.a*=edge*tread*shoulders*(.54+.46*grain);
}`);
};

// Un segmento por rueda y muestra de 60 Hz como máximo. El límite de
// 32 768 mantiene más de 90 s de segmentos hasta en el caso más denso.
// El DVR sólo guarda los dos índices del intervalo visible.
const TYRE_MARK_BATCH=256, TYRE_MARK_BATCHES=128, tyreMarkBatches=[];
let tyreMarkStart=0,tyreMarkEnd=0,tyreMarkViewStart=0,tyreMarkViewEnd=0;
const tyreMarkPoint=V3(),tyreMarkColor=new THREE.Color();
const lagMarkBands=[[0,1],[4,5],[5,6],[6,7],[10,11]];
function syncTyreMarkBatch(batch,from,to){
  const start=Math.max(0,from-batch.start),end=Math.min(batch.count,to-batch.start);
  batch.mesh.visible=end>start;
  batch.mesh.geometry.setDrawRange(start*6,Math.max(0,end-start)*6);
}
function showTyreMarks(from,to){
  if(tyreMarkViewStart===from&&tyreMarkViewEnd===to)return;
  tyreMarkViewStart=from;tyreMarkViewEnd=to;
  for(const batch of tyreMarkBatches)syncTyreMarkBatch(batch,from,to);
}
function discardTyreMarkBatch(batch){
  scene.remove(batch.mesh);batch.mesh.geometry.dispose();
}
function branchTyreMarks(){
  tyreMarkStart=tyreMarkViewStart;tyreMarkEnd=tyreMarkViewEnd;
  while(tyreMarkBatches.length&&tyreMarkBatches.at(-1).start>=tyreMarkEnd)
    discardTyreMarkBatch(tyreMarkBatches.pop());
  const last=tyreMarkBatches.at(-1);
  if(last)last.count=Math.min(last.count,tyreMarkEnd-last.start);
}
function clearTyreMarks(){
  tyreMarkStart=tyreMarkEnd;
  showTyreMarks(tyreMarkStart,tyreMarkEnd);
  for(const wheel of car.wheels)wheel.skidX=undefined;
}
function newTyreMarkBatch(){
  const geometry=new THREE.BufferGeometry();
  for(const [name,size] of [['position',3],['color',4],['aTyreMark',4]]){
    geometry.setAttribute(name,new THREE.BufferAttribute(new Float32Array(TYRE_MARK_BATCH*4*size),size)
      .setUsage(THREE.DynamicDrawUsage));
  }
  const indices=new Uint16Array(TYRE_MARK_BATCH*6);
  for(let i=0;i<TYRE_MARK_BATCH;i++){
    const v=i*4;indices.set([v,v+1,v+2,v+1,v+3,v+2],i*6);
  }
  geometry.setIndex(new THREE.BufferAttribute(indices,1));
  geometry.boundingSphere=new THREE.Sphere();
  const mesh=new THREE.Mesh(geometry,tyreMarkMaterial);mesh.receiveShadow=true;
  scene.add(mesh);
  const batch={mesh,bounds:new THREE.Box3(),start:tyreMarkEnd,count:0};
  tyreMarkBatches.push(batch);
  if(tyreMarkBatches.length>TYRE_MARK_BATCHES)discardTyreMarkBatch(tyreMarkBatches.shift());
  return batch;
}

// Altura de las caras visibles en Laguna. La pista visual une secciones
// de ~5 m, mientras el contacto físico consulta la curva de altura.
function markTriangleY(x,z,a,i,b,j,c,k){
  const ax=a[i],az=a[i+2],dx=b[j]-ax,dz=b[j+2]-az,ex=c[k]-ax,ez=c[k+2]-az;
  const den=dx*ez-dz*ex;
  if(Math.abs(den)<1e-8)return undefined;
  const u=((x-ax)*ez-(z-az)*ex)/den,v=(dx*(z-az)-dz*(x-ax))/den;
  if(u>=-1e-6&&v>=-1e-6&&u+v<=1.000001)return a[i+1]+u*(b[j+1]-a[i+1])+v*(c[k+1]-a[i+1]);
}
function tyreMarkY(x,z){
  if(x<LAG.minX-8){
    if(x>=OVAL.minX-5&&zoneAt(x,z)==='grass')return 0;
    return groundHeight(x,z);
  }
  const distance=lagDistance(x,z);
  if(distance<17){
    const index=Math.floor(lagAlong),n=lagLine.length;
    for(let k=index-1;k<=index+1;k++){
      const row=lagRoadRow((k+n)%n),next=lagRoadRow((k+1+n)%n);
      for(const [left,right] of lagMarkBands){
        const a=left*3,b=right*3;
        const h=markTriangleY(x,z,row,a,row,b,next,a)??markTriangleY(x,z,row,b,next,b,next,a);
        if(h!==undefined)return h;
      }
    }
    if(distance>=6&&distance<7.25)return lagHill(x,z)+lagCurb(distance);
  }
  // Mismas diagonales y nodos que buildLagChunk en la ladera.
  const x0=Math.floor(x/6)*6,z0=Math.floor(z/6)*6,u=(x-x0)/6,v=(z-z0)/6;
  const a=lagSceneryHeight(x0,z0+6),b=lagSceneryHeight(x0+6,z0);
  if(u+v<=1)return (1-u-v)*lagSceneryHeight(x0,z0)+u*b+v*a;
  return (1-u)*a+(1-v)*b+(u+v-1)*lagSceneryHeight(x0+6,z0+6);
}
function appendTyreMark(w,x,z,sx,sz,u,alpha,tread,profile,abrasion){
  let batch=tyreMarkBatches.at(-1);
  if(!batch||batch.count===TYRE_MARK_BATCH||batch.start+batch.count!==tyreMarkEnd)batch=newTyreMarkBatch();
  const geometry=batch.mesh.geometry, at=geometry.attributes, offset=batch.count*4;
  const color=tyreMarkColor.copy(profile[0]).lerp(profile[4],abrasion);
  for(let i=0;i<4;i++){
    const end=i>=2,s=i%2?1:-1;
    const px=end?x+s*sx:w.skidX+s*w.markSideX,pz=end?z+s*sz:w.skidZ+s*w.markSideZ;
    tyreMarkPoint.set(px,tyreMarkY(px,pz)+.018,pz);
    at.position.setXYZ(offset+i,tyreMarkPoint.x,tyreMarkPoint.y,tyreMarkPoint.z);
    batch.bounds.expandByPoint(tyreMarkPoint);
    at.color.setXYZW(offset+i,color.r,color.g,color.b,end?alpha:w.markAlpha);
    at.aTyreMark.setXYZW(offset+i,s,end?u:w.markU,profile[3],tread);
  }
  markBufferRange(at.position,offset,offset+3);
  markBufferRange(at.color,offset,offset+3);
  markBufferRange(at.aTyreMark,offset,offset+3);
  batch.bounds.getBoundingSphere(geometry.boundingSphere);
  batch.count++;tyreMarkEnd++;tyreMarkViewEnd=tyreMarkEnd;
  syncTyreMarkBatch(batch,tyreMarkStart,tyreMarkEnd);
}
function recordTyreMark(w,terr,x,z,width,halfLength,vLong,vLat,travel,abrasion,load){
  const water=terr.waterDepth,hard=terr.zone==='asphalt'||terr.zone==='cement';
  const muddy=hard&&w.mud>.16&&abrasion<.38&&water<.008;
  const profile=tyreMarkProfiles[muddy?'transfer':terr.zone];
  const rolling=(muddy?sstep(.16,.8,w.mud):1)*sstep(.35,2,travel);
  const damp=hard?1-sstep(.001,.021,water):1-.55*sstep(.01,.16,water);
  const alpha=clamp((profile[1]*rolling+profile[2]*abrasion)*damp*load,0,.85);
  const continued=w.skidX!==undefined&&w.markProfile===profile;
  const distance=continued?Math.hypot(x-w.skidX,z-w.skidZ):0;
  const forward=Math.abs(vLong)/Math.max(.1,travel),side=Math.abs(vLat)/Math.max(.1,travel);
  const halfWidth=width*.5*(travel>.1?forward:1)+Math.min(halfLength,.38)*side;
  const sign=vLong<0?-1:1;
  const inv=1/Math.max(.1,travel),vx=(vLong*w.hx+vLat*w.hz)*inv,vz=(vLong*w.hz-vLat*w.hx)*inv;
  const sx=(travel>.1?vz:sign*w.hz)*halfWidth,sz=-(travel>.1?vx:sign*w.hx)*halfWidth;
  const minGap=hard?.12:.21;
  const tread=(tire.race?.tread??(tire===TIRES.mud?1:tire===TIRES.road?.36:.72))*(1-abrasion);
  if(travel<.3&&hard&&abrasion>.45&&alpha>.06){
    if(!continued||!w.markBurn||distance>=minGap){
      // Una rueda que gira en el sitio marca una sola vez su parche.
      const length=Math.min(halfLength,.28);
      w.skidX=x-w.hx*length;w.skidZ=z-w.hz*length;
      w.markSideX=w.hz*width*.5;w.markSideZ=-w.hx*width*.5;
      w.markU=0;w.markAlpha=alpha*.5;
      appendTyreMark(w,x+w.hx*length,z+w.hz*length,w.markSideX,w.markSideZ,length*2,alpha*.5,tread,profile,abrasion);
      w.skidX=x;w.skidZ=z;w.markAlpha=alpha;w.markProfile=profile;
    }
    w.markBurn=true;return;
  }
  if(w.markBurn){w.markBurn=false;w.skidX=undefined;return;}
  if(alpha<.022){
    if(continued&&distance>=.04&&distance<1.6)
      appendTyreMark(w,x,z,sx,sz,w.markU+distance,0,tread,profile,abrasion);
    w.skidX=undefined;return;
  }
  if(!continued||distance>4){
    w.markProfile=profile;w.markU=0;w.markAlpha=0;
  }else if(distance>=minGap){
    // Mantener el orden de los bordes incluso al invertir la marcha.
    if(sx*w.markSideX+sz*w.markSideZ<0){w.skidX=undefined;return;}
    appendTyreMark(w,x,z,sx,sz,w.markU+distance,alpha,tread,profile,abrasion);
    w.markU+=distance;w.markAlpha=alpha;
  }else return;
  w.skidX=x;w.skidZ=z;w.markSideX=sx;w.markSideZ=sz;
}
