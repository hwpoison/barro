/* ======== 05 · VEHICLE VISUAL — volumen del casco, bajos, chasis construido y malla de inundación ======== */
'use strict';
/* ======== hull volume (water stays out of it) and underbody ======== */
function hullBox(){
  const key=!!vehMesh._realModel;
  if(vehMesh.box&&vehMesh.boxKey===key)return vehMesh.box;
  vehMesh.grp.updateMatrixWorld(true);
  const toGrp=new THREE.Matrix4().copy(vehMesh.grp.matrixWorld).invert(), M=new THREE.Matrix4(), v=V3(), box=new THREE.Box3();
  for(const m of bodyMeshes()){
    M.multiplyMatrices(toGrp,m.matrixWorld);
    const a=m.userData.crush&&m.userData.crush.length?m.userData.crush:m.geometry.attributes.position.array;
    for(let i=0;i<a.length;i+=3)box.expandByPoint(v.fromArray(a,i).applyMatrix4(M));
  }
  vehMesh.box=box; vehMesh.boxKey=key; return box;
}
const steelMat=new THREE.MeshStandardMaterial({color:0x34363a,roughness:0.55,metalness:0.65});
const panMat=new THREE.MeshStandardMaterial({color:0x1b1c1e,roughness:0.85,metalness:0.3});
const tankMat=new THREE.MeshStandardMaterial({color:0x55585e,roughness:0.45,metalness:0.7});
const UP_Y=V3(0,1,0), _s0=V3(), _s1=V3(), _sd=V3(), _s2=V3();
function setRod(mesh,a,b){ // stretch a unit cylinder between two points
  _sd.copy(b).sub(a); const len=_sd.length();
  mesh.position.copy(a).addScaledVector(_sd,0.5); mesh.scale.set(1,len,1);
  mesh.quaternion.setFromUnitVectors(UP_Y,_sd.divideScalar(len||1));
}
/* ======== MUESTREO DEL CASCO REAL ========
   Recorre los triángulos reales del casco (GLB o procedural) en coords del grupo del
   vehículo y entrega puntos repartidos cada ~step metros. Lo usan el ajuste de los
   pasarruedas (tope de suspensión) y el perfil del piso del chasis. */
function sampleBody(step,fn){
  vehMesh.grp.updateMatrixWorld(true);
  const toGrp=new THREE.Matrix4().copy(vehMesh.grp.matrixWorld).invert(), M=new THREE.Matrix4();
  const A=V3(),B=V3(),C=V3(),P=V3();
  for(const m of bodyMeshes()){
    M.multiplyMatrices(toGrp,m.matrixWorld);
    const pos=m.geometry.attributes.position, idx=m.geometry.index, n=idx?idx.count:pos.count;
    for(let t=0;t<n;t+=3){
      const g=k=>idx?idx.getX(t+k):t+k;
      A.fromBufferAttribute(pos,g(0)).applyMatrix4(M); B.fromBufferAttribute(pos,g(1)).applyMatrix4(M); C.fromBufferAttribute(pos,g(2)).applyMatrix4(M);
      const L=Math.max(A.distanceTo(B),B.distanceTo(C),C.distanceTo(A)), N=clamp(Math.ceil(L/step),1,48);
      for(let i=0;i<=N;i++)for(let j=0;j<=N-i;j++){
        const a=i/N,b=j/N; P.copy(A).multiplyScalar(1-a-b).addScaledVector(B,a).addScaledVector(C,b); fn(P);
      }
    }
  }
}
/* ======== PASARRUEDAS ↔ RUEDA (tope de suspensión real) ========
   Los 3 GLB traen el pasarruedas pegado a la cubierta en reposo: cualquier compresión
   metía la rueda dentro del guardabarros. Al cargar el modelo se mide, para cada rueda
   (y para todo el giro de la dirección en las delanteras), cuánto puede subir la
   cubierta REAL (radio y ancho medidos del GLB) antes de tocar un triángulo del casco.
   · Si el hueco no alcanza el recorrido de compresión deseado (BUMP_TRAVEL), la
     carrocería se eleva lo que falta (suspensión «levantada», como un 4×4 preparado).
   · vehMesh.wheelTop[i] = compresión máxima de esa rueda: 11-physics la usa como tope
     (bump-stop progresivo + apoyo rígido) y 14-main nunca dibuja la rueda más arriba.
   Resultado: la cubierta nunca atraviesa la chapa, ni en la física ni en la vista. */
const ARCH_GAP=0.015;                                // luz mínima cubierta↔chapa a tope
function wheelAttach(){ // anclajes de rueda (igual que resetWheels): sirve aunque car aún no exista
  if(typeof car!=='undefined'&&car.wheels&&car.wheels.length===4)return car.wheels;
  const hx=spec.track/2, hz=spec.wheelbase/2;
  return [[-hx,-hz],[hx,-hz],[-hx,hz],[hx,hz]].map((a,i)=>({local:V3(a[0],-0.05,a[1]),front:i<2}));
}
function compNominal(){ return clamp(spec.mass*9.81/4/spec.spring,0,spec.travel); }
function wheelTop(i){ const t=vehMesh&&vehMesh.wheelTop; return t&&t[i]!=null?t[i]:spec.travel+0.1; }
function fitWheelArches(meshObj,key,bodyHolder){
  const restLen=spec.travel+0.18, compNom=compNominal();
  // tamaño real de la cubierta visible (GLB): radio y medio ancho
  const wb=new THREE.Box3(), sz=V3();
  meshObj.wheelGroups[0].spinG.children.filter(c=>c.visible).forEach(c=>wb.expandByObject(c));
  meshObj.grp.updateMatrixWorld(true);
  if(wb.isEmpty()){ sz.set(tire.width,spec.radius*2,spec.radius*2); } else wb.getSize(sz);
  const R=Math.max(sz.y,sz.z)/2, hw=sz.x/2;
  meshObj.wheelR=R; meshObj.wheelHW=hw;
  const lock=(VD.CONFIG.steer&&VD.CONFIG.steer.lockMax)||0.6;
  const steers=[[-lock,-lock*0.5,0,lock*0.5,lock],[0]];
  const WS=wheelAttach();
  const h=WS.map(()=>1e9);
  const cen=WS.map(w=>V3(w.local.x,w.local.y-(restLen-compNom),w.local.z));
  sampleBody(0.03,P=>{
    WS.forEach((w,i)=>{
      const dx=P.x-cen[i].x, dy=P.y-cen[i].y, dz0=P.z-cen[i].z;
      if(dy<=0||Math.abs(dx)>hw+R||Math.abs(dz0)>R+hw)return;
      for(const a of steers[w.front?0:1]){
        const c=Math.cos(a), s=Math.sin(a), x=dx*c+dz0*s, z=-dx*s+dz0*c;
        if(Math.abs(x)>hw||Math.abs(z)>=R)continue;
        if(z*z+dy*dy<R*R)continue; // ya solapado por diseño del modelo (borde del recorte): no limita la subida
        const hh=dy-Math.sqrt(R*R-z*z); if(hh<h[i])h[i]=hh;
      }
    });
  });
  const hs=h.map(x=>x>5?0.5:x), hMin=Math.min(...hs);
  const lift=clamp((spec.model?.bumpTravel??0.1)-hMin,0,0.16);
  if(bodyHolder)bodyHolder.position.y+=lift;
  meshObj.archLift=lift;
  meshObj.wheelTop=hs.map(x=>clamp(compNom+x+lift-ARCH_GAP,compNom+0.03,spec.travel+0.1));
  meshObj.box=null; meshObj.chassisKey=null;
}
/* ======== CHASIS INTEGRADO AL MODELO ========
   Reemplaza la vieja «placa con 4 ruedas»: el piso se modela A PARTIR DEL CASCO REAL.
   · Perfil: por cada rebanada en Z se mide el contorno y el punto más bajo de la
     carrocería; el piso sigue ese contorno (metido 5 cm dentro de los zócalos, que lo
     enmarcan) y esa altura, con túnel central y «bolsillos» elevados sobre cada eje.
   · Pasarruedas (tubs): un cilindro abierto alrededor de cada cubierta, dimensionado con
     el recorrido real (wheelTop) y, adelante, con el barrido de la dirección.
   · Debajo: largueros que copian las subidas del piso, travesaños, caja/transfer,
     escape con silenciador, tanque, cubrecárter, ganchos de remolque, auxilio (pickup).
   · Móvil (updateChassis): eje rígido con diferencial, brazos tirados y barra Panhard
     (SUV/pickup) o parrillas dobles con palieres (rally), amortiguadores con espiral
     y barra de dirección. Todo queda fuera del volumen que barre cada rueda.
   La cara inferior plana del GLB (que tapaba todo esto) se oculta solo donde el piso
   nuevo la reemplaza (atributo aHide → discard en el shader de la carrocería); la
   superficie de colisión del casco NO cambia. */
function chassisLayout(){
  const box=hullBox(), restLen=spec.travel+0.18, compNom=compNominal();
  const R=vehMesh.wheelR||spec.radius, hw=vehMesh.wheelHW||tire.width/2, Rt=R+0.035;
  const solid=hardware().suspension==='axle'; // buggy y F1: suspensión independiente (parrillas/palieres), no eje rígido
  const lock=(VD.CONFIG.steer&&VD.CONFIG.steer.lockMax)||0.6;
  const NB=72, z0=box.min.z, dzb=(box.max.z-box.min.z)/NB;
  const minY=new Float32Array(NB).fill(1e9), xMin=new Float32Array(NB).fill(1e9), xMax=new Float32Array(NB).fill(-1e9), sideMax=new Float32Array(NB).fill(0);
  const yb=box.min.y, band=yb+Math.min(0.3,(box.max.y-box.min.y)*0.25);
  sampleBody(0.035,P=>{
    const b=clamp(Math.floor((P.z-z0)/dzb),0,NB-1);
    if(P.y<minY[b])minY[b]=P.y;
    if(P.y<band){ if(P.x<xMin[b])xMin[b]=P.x; if(P.x>xMax[b])xMax[b]=P.x; }
    if(P.y<band+0.4)sideMax[b]=Math.max(sideMax[b],Math.abs(P.x));
  });
  // relleno de huecos y suavizado (un panel puede faltar en una rebanada)
  for(let b=0;b<NB;b++)if(minY[b]>1e8){ const a=minY[b-1]<1e8?b-1:b+1; if(a>=0&&a<NB){minY[b]=minY[a];xMin[b]=xMin[a];xMax[b]=xMax[a];} }
  const sm=new Float32Array(NB); for(let b=0;b<NB;b++){ let s=0,n=0; for(let k=-2;k<=2;k++){const q=b+k; if(q>=0&&q<NB&&minY[q]<1e8){s+=minY[q];n++;}} sm[b]=n?s/n:yb; }
  const bin=z=>clamp(Math.floor((z-z0)/dzb),0,NB-1);
  const wheels=wheelAttach().map((w,i)=>{
    const top=wheelTop(i), ct=w.local.y-(restLen-top), cy=w.local.y-(restLen-compNom), side=Math.sign(w.local.x)||1;
    const inOff=hw+(w.front?R*Math.sin(lock)*0.8+0.05:0.07);   // pared interna del tub: fuera del barrido de la dirección
    return {i,w,side,x:w.local.x,z:w.local.z,top,ct,cy,front:w.front,xin:Math.abs(w.local.x)-inOff};
  });
  const axles=[[wheels[0],wheels[1]],[wheels[2],wheels[3]]].map(([l,r])=>({l,r,z:(l.z+r.z)/2,ct:Math.max(l.ct,r.ct),cy:(l.cy+r.cy)/2,
    xin:Math.min(l.xin,r.xin),front:l.front}));
  axles.forEach(a=>{ a.yP=a.ct+(solid?0.22:0.12); }); // techo del bolsillo: por encima del diferencial con la rueda a tope
  const zF=axles[0].z, zR=axles[1].z;
  const floorBase=z=>{ const b=bin(z); return Math.min(sm[b],minY[b]+0.06)+0.035; };
  /* FÓRMULA 1 — piso PLANO de carbono: una sola altura para todo el
     fondo (la base más baja medida entre los ejes), sin túnel, sin
     bolsillos de eje y sin nervios de chapa; solo sube el difusor
     trasero. Es la base PROPIA del F1: nada del bastidor de
     largueros, escape, tanque y cubrecárter de los otros coches
     (buildChassis, con esta misma bandera, no le pone ninguna de
     esas piezas). */
  const f1=hardware().floor==='carbon';
  let yFlat=floorBase((zF+zR)/2);
  if(f1){ let m=Infinity; for(let b=0;b<NB;b++){ const z=z0+(b+0.5)*dzb; if(z>zF-0.3&&z<zR+0.3)m=Math.min(m,floorBase(z)); } if(isFinite(m))yFlat=m; }
  const floorY=(x,z)=>{
    if(f1){ let y=yFlat; const dz=z-(zR+0.30); if(dz>0)y+=Math.min(0.17,dz*0.28); return y; } // plano + difusor trasero
    let y=floorBase(z);
    for(const a of axles){ const t=1-sstep(Rt+0.02,Rt+0.24,Math.abs(z-a.z)); if(t>0)y=Math.max(y,lerp(y,a.yP,t)); }
    const tz=sstep(zF+Rt+0.05,zF+Rt+0.3,z)*(1-sstep(zR-Rt-0.3,zR-Rt-0.05,z)); // túnel en el habitáculo
    return y+0.1*tz*(1-sstep(0.13,0.24,Math.abs(x)));
  };
  const edge=z=>{ // contorno del piso en esa Z: dentro de los zócalos y fuera de los tubs
    const b=bin(z); let xl=xMin[b]+0.05, xr=xMax[b]-0.05;
    for(const a of axles)if(Math.abs(z-a.z)<Rt){ xl=Math.max(xl,-a.xin); xr=Math.min(xr,a.xin); }
    return [xl,xr];
  };
  return {box,R,hw,Rt,solid,NB,z0,dzb,minY,xMin,xMax,sideMax,yb,bin,wheels,axles,zF,zR,floorY,edge,restLen,compNom,f1,yFlat};
}
function chassisMats(){
  return {
    floor:new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.82,metalness:0.35,side:THREE.DoubleSide,vertexColors:true}),
    liner:new THREE.MeshStandardMaterial({color:0x161718,roughness:0.95,metalness:0.05,side:THREE.DoubleSide}),
    frame:new THREE.MeshStandardMaterial({color:0x232427,roughness:0.6,metalness:0.55}),
    steel:steelMat.clone(), cast:tankMat.clone(),
    exhaust:new THREE.MeshStandardMaterial({color:0x6b5a4a,roughness:0.7,metalness:0.5}),
    tank:new THREE.MeshStandardMaterial({color:0x1f2022,roughness:0.75,metalness:0.2}),
    spring:new THREE.MeshStandardMaterial({color:0xb0281e,roughness:0.45,metalness:0.4}),
    hook:new THREE.MeshStandardMaterial({color:0xc23a1c,roughness:0.5,metalness:0.4}),
    rubber:new THREE.MeshStandardMaterial({color:0x111213,roughness:0.95})
  };
}
let _coilGeo=null;
function coilGeo(){ // espiral de radio 1 y altura 1 (se escala por la longitud del amortiguador)
  if(_coilGeo)return _coilGeo;
  class Helix extends THREE.Curve{ getPoint(t,o=V3()){ const a=t*Math.PI*2*6.5; return o.set(Math.cos(a),t-0.5,Math.sin(a)); } }
  _coilGeo=new THREE.TubeGeometry(new Helix(),130,0.11,5,false); return _coilGeo;
}
function buildChassis(){
  const L=chassisLayout();
  const {box,R,hw,Rt,solid,wheels,axles,zF,zR,floorY,edge,yb}=L;
  const M=chassisMats();
  // En un empate de profundidad, la piel exterior tiene prioridad sobre
  // el piso generado. También se hereda al clonar un piso deformado.
  M.floor.polygonOffset=true;M.floor.polygonOffsetUnits=2;
  const g=new THREE.Group(); g.userData.chassis=true; g.userData.mats=M;
  const add=(geo,mat,x,y,z)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;g.add(m);return m;};
  const bx=(w,h,d,mat,x,y,z)=>add(new THREE.BoxGeometry(w,h,d),mat,x,y,z);
  const beam=(a,b,w,h,mat)=>{ // viga de sección rectangular entre dos puntos
    const d=_sd.copy(b).sub(a), len=d.length(), m=add(new THREE.BoxGeometry(w,len,h),mat,0,0,0);
    m.position.copy(a).addScaledVector(d,0.5); m.quaternion.setFromUnitVectors(UP_Y,d.divideScalar(len||1)); return m;
  };
  const tube=(pts,r,mat)=>add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),Math.max(8,pts.length*6),r,8,false),mat,0,0,0);
  /* ---- piso ---- */
  if(L.f1){
    /* PISO PLANO DE CARBONO del Fórmula 1: placa a altura CONSTANTE
       (yFlat del layout) que sigue solo el contorno en planta del
       casco, desde detrás del eje delantero hasta el difusor, que
       sube hacia atrás (floorY ya trae la rampa). Sin faldones, sin
       nervios estampados y con la veta del carbono en damero fino
       en los colores de vértice. El material es el del piso
       genérico con el acabado del carbono (más liso y metálico);
       el barro lo oscurece por la misma vía de updateChassis. */
    M.floor.roughness=0.5; M.floor.metalness=0.3;
    const NX=16, pos=[], col=[], idx=[], rows=[];
    const cC=new THREE.Color(0x17181a), cD=new THREE.Color(0x26282c), cc=new THREE.Color();
    const za=zF-0.05, zb=box.max.z-0.05, n=44;
    for(let k=0;k<=n;k++){
      const z=lerp(za,zb,k/n), [xl,xr]=edge(z); if(!(xr-xl>0.1)){rows.push(null);continue;}
      const base=pos.length/3; rows.push({base,z});
      for(let i=0;i<=NX;i++){
        const x=lerp(xl,xr,i/NX); pos.push(x,floorY(x,z),z);
        const weave=((Math.floor(x*22)+Math.floor(z*22))%2)?0.05:-0.05; // damero de la fibra
        cc.copy(cC).lerp(cD,clamp(0.5+0.5*Math.sin(x*1.3+z*0.9),0,1)*0.7+weave);
        col.push(cc.r,cc.g,cc.b);
      }
    }
    for(let k=0;k+1<rows.length;k++){ const a=rows[k], b=rows[k+1]; if(!a||!b)continue;
      for(let i=0;i<NX;i++){ const p=a.base+i, q=b.base+i; idx.push(p,p+1,q, p+1,q+1,q); } }
    const fg=new THREE.BufferGeometry(); fg.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); fg.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
    fg.setIndex(idx); fg.computeVertexNormals(); const fm=add(fg,M.floor,0,0,0); g.userData.floor=fm;
  } else {
  /* ---- piso: grilla que sigue el contorno y la altura reales del casco ---- */
  const zs=[]; {
    const za=box.min.z+0.06, zb=box.max.z-0.06, n=56;
    for(let k=0;k<=n;k++)zs.push(za+(zb-za)*k/n);
    for(const a of axles)for(const e of [-Rt,Rt])for(const o of [-0.002,0.002])zs.push(a.z+e+o);
    zs.sort((p,q)=>p-q);
  }
  const NX=16, pos=[], col=[], idx=[], rows=[];
  const cA=new THREE.Color(0x56595e), cB=new THREE.Color(0x3c3e43), cMud=new THREE.Color(0x5a4630), cc=new THREE.Color();
  for(const z of zs){
    const [xl,xr]=edge(z); if(!(xr-xl>0.1)){rows.push(null);continue;}
    const base=pos.length/3; rows.push({base,z,xl,xr});
    for(let i=0;i<=NX;i++){
      const x=lerp(xl,xr,i/NX), y=floorY(x,z); pos.push(x,y,z);
      const nearW=Math.min(...axles.map(a=>Math.abs(z-a.z)))/1.2, e=Math.abs(i/NX-0.5)*2;
      const rib=Math.abs(((z-box.min.z)/0.32)%1-0.5)<0.07?0.35:0;           // nervios estampados de la chapa del piso
      cc.copy(cA).lerp(cB,clamp(0.3+0.25*Math.sin(x*2.3+z*1.7)+rib,0,1)).lerp(cMud,clamp(0.55-nearW,0,0.5)*e+0.08*e);
      col.push(cc.r,cc.g,cc.b);
    }
  }
  for(let k=0;k+1<rows.length;k++){ const a=rows[k], b=rows[k+1]; if(!a||!b)continue;
    for(let i=0;i<NX;i++){ const p=a.base+i, q=b.base+i; idx.push(p,p+1,q, p+1,q+1,q); } }
  // faldones: del borde del piso hacia arriba, cierran la vista entre piso y zócalo
  const skirt=(xa,ya,za,xb,yb2,zb)=>{ const s=pos.length/3; pos.push(xa,ya,za, xb,yb2,zb, xa,ya+0.24,za, xb,yb2+0.24,zb);
    for(let k=0;k<4;k++)col.push(cB.r,cB.g,cB.b); idx.push(s,s+1,s+2, s+1,s+3,s+2); };
  for(let k=0;k+1<rows.length;k++){ const a=rows[k], b=rows[k+1]; if(!a||!b)continue;
    for(const i of [0,NX]){ const pa=(a.base+i)*3, pb=(b.base+i)*3; skirt(pos[pa],pos[pa+1],pos[pa+2],pos[pb],pos[pb+1],pos[pb+2]); } }
  for(const r of [rows.find(Boolean),[...rows].reverse().find(Boolean)])if(r)
    for(let i=0;i<NX;i++){ const pa=(r.base+i)*3, pb=(r.base+i+1)*3; skirt(pos[pa],pos[pa+1],pos[pa+2],pos[pb],pos[pb+1],pos[pb+2]); }
  { const fg=new THREE.BufferGeometry(); fg.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); fg.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
    fg.setIndex(idx); fg.computeVertexNormals(); const fm=add(fg,M.floor,0,0,0); g.userData.floor=fm; /* sin receiveShadow: la cara doble daba «acné» de sombra en bandas */ }
  } // fin del piso genérico (el F1 usa su placa plana de carbono, arriba)
  /* ---- pasarruedas (tubs) ---- */
  if(!L.f1) // el F1 es de ruedas descubiertas: no hay pasarruedas que forrar
  for(const W of wheels){
    const a=axles[W.i<2?0:1], xin=W.side*a.xin, b=L.bin(W.z);
    const xout=W.side*Math.max(Math.abs(xin)+0.05,Math.min(L.sideMax[L.bin(W.z-Rt)],L.sideMax[b],L.sideMax[L.bin(W.z+Rt)])-0.02);
    const prof=[]; // perfil (z,y): pared delantera, arco por arriba, pared trasera
    const yLow=yb+0.02; prof.push([W.z-Rt,yLow]);
    for(let k=0;k<=24;k++){ const ph=-Math.PI/2+Math.PI*k/24; prof.push([W.z+Rt*Math.sin(ph),W.ct+Rt*Math.cos(ph)]); }
    prof.push([W.z+Rt,yLow]);
    const tp=[], ti=[];
    prof.forEach(([z,y])=>tp.push(xin,y,z, xout,y,z));
    for(let k=0;k+1<prof.length;k++){ const p=k*2; ti.push(p,p+1,p+2, p+1,p+3,p+2); }
    // pared interna: solo por encima del techo del bolsillo (abajo pasan palieres y brazos)
    const yW=a.yP-0.01, s0=tp.length/3;
    for(let k=0;k<=24;k++){ const ph=-Math.PI/2+Math.PI*k/24, z=W.z+Rt*Math.sin(ph), y=W.ct+Rt*Math.cos(ph);
      tp.push(xin,Math.min(y,yW),z, xin,Math.max(y,yW),z); }
    for(let k=0;k<24;k++){ const p=s0+k*2; ti.push(p,p+1,p+2, p+1,p+3,p+2); }
    const tg=new THREE.BufferGeometry(); tg.setAttribute('position',new THREE.Float32BufferAttribute(tp,3)); tg.setIndex(ti); tg.computeVertexNormals();
    add(tg,M.liner,0,0,0);
  }
  /* ---- tren motriz y bastidor ----
     El F1 no lleva NADA de esto: ni largueros, ni travesaños, ni
     caja/transfer, ni cubrecárter, ni escape con silenciador, ni
     tanque, ni ganchos — bajo su piso plano de carbono no cuelga
     ninguna pieza de coche de calle. updateChassis solo necesita
     que gearbox/tcase EXISTAN como posiciones (mueven el cardán,
     invisible en el F1): quedan dos bloques ocultos sobre el piso,
     a la altura del motor trasero. */
  const railX=Math.max(0.22,Math.min(axles[0].xin,axles[1].xin)-0.1); // lo lee parts más abajo: vive fuera de la rama genérica
  let gearbox=null, tcase=null;
  if(L.f1){
    // Grupo motopropulsor central: el bloque y las bancadas pertenecen al
    // bastidor y se doblan o viajan con su sección al romperse.
    const z=engineZ(),y=floorY(0,z);
    bx(spec.wid*.23,.16,spec.len*.12,M.cast,0,y+.10,z);
    for(const side of [-1,1]){
      const bank=bx(spec.wid*.10,.12,spec.len*.12,M.frame,side*spec.wid*.09,y+.19,z);
      bank.rotation.z=-side*.42;
    }
    gearbox=bx(.23,.15,.32,M.cast,0,y+.09,zR);
  } else {
  /* ---- bastidor: largueros que copian las subidas del piso + travesaños ---- */
  const za=box.min.z+0.18, zb=box.max.z-0.22, railY=(x,z)=>floorY(x,z)-0.065;
  for(const s of [-1,1]){ let prev=null;
    for(let k=0;k<=28;k++){ const z=lerp(za,zb,k/28), p=V3(s*railX,railY(s*railX,z),z); if(prev)beam(prev,p,0.075,0.11,M.frame); prev=p; } }
  const cross=z=>beam(V3(-railX,railY(-railX,z),z),V3(railX,railY(railX,z),z),0.08,0.09,M.frame);
  [za+0.02,zb-0.02,(zF+zR)/2-0.25,(zF+zR)/2+0.35].forEach(cross);
  for(const a of axles){ cross(a.z-(Rt+0.12)); cross(a.z+(Rt+0.12)); }
  /* ---- tren motriz fijo ---- */
  const tunY=z=>floorY(0,z);
  const zGb=zF+Rt+0.42; gearbox=bx(0.3,0.24,0.62,M.cast,0,tunY(zGb)-0.14,zGb);
  const zTc=zGb+0.48; tcase=bx(0.34,0.2,0.3,M.cast,0.04,tunY(zTc)-0.13,zTc);
  const skidZ0=box.min.z+0.12, skidZ1=zF-Rt*0.4;
  if(skidZ1-skidZ0>0.15)bx(Math.min(railX*2+0.1,1.0),0.025,skidZ1-skidZ0,M.steel,0,floorY(0,(skidZ0+skidZ1)/2)-0.12,(skidZ0+skidZ1)/2);
  // escape: sigue el piso (sube sobre el eje trasero como en un auto real)
  const exX=-Math.min(0.3,railX-0.06), exPts=[];
  for(let k=0;k<=18;k++){ const z=lerp(zF+Rt*0.6,zR-Rt-0.75,k/18); exPts.push(V3(exX*(k?1:0.4),floorY(exX,z)-0.07,z)); }
  tube(exPts,0.032,M.exhaust);
  const zMf=zR-Rt-0.48, mufY=floorY(exX,zMf)-0.11;
  { const mf=add(new THREE.CylinderGeometry(0.11,0.11,0.5,14),M.exhaust,exX,mufY,zMf); mf.rotation.x=Math.PI/2; mf.scale.set(1.25,1,0.8); }
  const tail=[]; for(let k=0;k<=10;k++){ const z=lerp(zMf+0.25,box.max.z-0.04,k/10); const x=exX-0.14*k/10;
    tail.push(V3(x,Math.min(floorY(x,z)-0.06,lerp(mufY,yb+0.06,sstep(0.6,1,k/10))),z)); }
  tube(tail,0.03,M.exhaust);
  // tanque de combustible delante del eje trasero, del lado opuesto al escape
  { const zT=zR-Rt-0.45, xT=Math.min(0.32,railX-0.04); bx(0.5,0.2,0.55,M.tank,xT-0.02,floorY(xT,zT)-0.12,zT);
    for(const dz of [-0.2,0.2])beam(V3(xT-0.3,floorY(xT,zT+dz)-0.225,zT+dz),V3(xT+0.24,floorY(xT,zT+dz)-0.225,zT+dz),0.025,0.012,M.steel); }
  // ganchos de remolque
  for(const [z,dir] of [[box.min.z+0.1,-1],[box.max.z-0.1,1]])for(const s of [-1,1]){
    const t=add(new THREE.TorusGeometry(0.05,0.014,6,12),M.hook,s*railX,railY(s*railX,z)-0.03,z+dir*0.04); t.rotation.y=Math.PI/2; }
  // auxilio bajo la caja de la pickup
  if(hardware().spare&&box.max.z-(zR+Rt)>0.75){ const z=(zR+Rt+box.max.z)/2+0.05, y=floorY(0,z)-0.11;
    const sp=add(new THREE.CylinderGeometry(R*0.92,R*0.92,0.2,18),M.rubber,0,y,z); }
  } // fin del tren motriz genérico (el F1 no lleva ninguna de estas piezas)
  /* ---- partes móviles (las posiciona updateChassis cada cuadro) ---- */
  const rod=(r,mat)=>add(new THREE.CylinderGeometry(r,r,1,10),mat||M.steel,0,0,0);
  const parts={solid,wheels,axles,railX,R,hw,arms:[],shocks:[],coils:[],shafts:[],axleT:[],diffs:[],extra:{}};
  // Un modelo con brazos propios solo necesita el mecanismo generado durante la carga.
  parts.authored=vehMesh._realModel&&hardware().suspensionVisual==='model';
  if(!parts.authored){
  wheels.forEach(W=>{
    parts.arms.push(solid?[rod(0.03,M.frame)]:[rod(0.024,M.frame),rod(0.024,M.frame),rod(0.02,M.frame),rod(0.02,M.frame)]);
    const pushrod=hardware().suspension==='pushrod';
    parts.shocks.push(rod(pushrod?.016:.022,pushrod?M.frame:M.steel));
    parts.coils.push(pushrod?null:add(coilGeo(),M.spring,0,0,0));
  });
  axles.forEach((a,k)=>{
    // Un transaxle trasero solo necesita diferencial y palieres en su eje.
    if(hardware().engineBay==='rearBlock'&&a.front){
      parts.diffs.push(null);parts.shafts.push(null);parts.axleT.push(null);return;
    }
    parts.diffs.push(add(new THREE.SphereGeometry(solid?.14:.12,14,10),M.cast,0,0,0));
    parts.shafts.push(tcase?rod(.035,M.steel):null);
    if(solid){ parts.axleT.push(rod(0.05,M.cast)); }
    else parts.axleT.push([rod(0.026,M.steel),rod(0.026,M.steel)]); // palieres
  });
  if(solid)parts.extra.panhard=[rod(0.02,M.frame),rod(0.02,M.frame)];
  parts.extra.tie=rod(0.018,M.steel);
  }
  parts.gearbox=gearbox; parts.tcase=tcase;
  g.userData.parts=parts;
  vehMesh.grp.add(g); vehMesh.chassis=g;
  hideUnderside(L);
}
/* La cara inferior plana del GLB tapaba el chasis: se marcan (aHide=1) solo los
   triángulos que miran hacia abajo, quedan POR DEBAJO del piso nuevo y caen dentro de su
   contorno; el shader de carrocería los descarta. Colisiones y daños usan el casco entero. */
function hideUnderside(L){
  vehMesh.grp.updateMatrixWorld(true);
  const toGrp=new THREE.Matrix4().copy(vehMesh.grp.matrixWorld).invert(), Mm=new THREE.Matrix4(), nm=new THREE.Matrix3();
  const A=V3(),B=V3(),C=V3(),N=V3(),Cn=V3();
  for(const m of bodyMeshes()){
    if(m.geometry.index){ const ng=m.geometry.toNonIndexed(); m.geometry.dispose(); m.geometry=ng; }
    const pos=m.geometry.attributes.position, hide=new Float32Array(pos.count);
    Mm.multiplyMatrices(toGrp,m.matrixWorld);
    for(let t=0;t<pos.count;t+=3){
      A.fromBufferAttribute(pos,t).applyMatrix4(Mm); B.fromBufferAttribute(pos,t+1).applyMatrix4(Mm); C.fromBufferAttribute(pos,t+2).applyMatrix4(Mm);
      N.copy(C).sub(B).cross(_s2.copy(A).sub(B)).normalize();
      if(N.y>-0.8)continue;
      Cn.copy(A).add(B).add(C).divideScalar(3);
      let ok=true;
      // dentro del contorno del casco (en la zona de ruedas lo que no cubre el piso lo cubren los tubs)
      for(const P of [A,B,C,Cn]){ const b=L.bin(P.z), xl=L.xMin[b]+0.02, xr=L.xMax[b]-0.02; if(P.x<xl-0.03||P.x>xr+0.03||P.z<L.box.min.z+0.04||P.z>L.box.max.z-0.04||P.y>L.floorY(P.x,P.z)+0.005||(L.f1&&P.z<L.zF-0.05)){ok=false;break;} } // F1: delante del eje delantero no hay placa (morro y ala conservan su propia cara inferior)
      if(ok)hide[t]=hide[t+1]=hide[t+2]=1;
    }
    m.geometry.setAttribute('aHide',new THREE.BufferAttribute(hide,1));
  }
}
function updateChassis(){
  if(!vehMesh.chassis||vehMesh.chassisKey!==vehMesh.boxKey){
    if(vehMesh.chassis)vehMesh.grp.remove(vehMesh.chassis);
    hullBox(); buildChassis(); vehMesh.chassisKey=vehMesh.boxKey;
  }
  const P=vehMesh.chassis.userData.parts, {solid,wheels,axles,railX,hw}=P;
  if(!P.authored){
  const pos=vehMesh.wheelGroups.map(w=>w.wg.position);
  const hub=[V3(),V3(),V3(),V3()];
  wheels.forEach((W,i)=>hub[i].copy(pos[i]).setX(pos[i].x-W.side*hw*0.55)); // cara interna de la maza
  axles.forEach((a,k)=>{
    const l=a.l.i, r=a.r.i, dir=a.front?1:-1;          // hacia el centro del auto
    const diff=P.diffs[k];
    if(!diff)return;
    if(solid){
      // eje rígido: tubo entre mazas, diferencial corrido hacia el cardán
      setRod(P.axleT[k],hub[l],hub[r]);
      diff.position.copy(hub[l]).add(hub[r]).multiplyScalar(0.5).add(_s0.set(0.12,0,dir*0.08));
    } else {
      diff.position.set(0,a.cy+0.02,a.z+dir*0.04);
      setRod(P.axleT[k][0],diff.position,hub[l]); setRod(P.axleT[k][1],diff.position,hub[r]);
    }
    if(P.shafts[k])setRod(P.shafts[k],diff.position,P.tcase.position);
  });
  wheels.forEach((W,i)=>{
    const s=W.side, a=axles[i<2?0:1], dir=W.front?1:-1, H=hub[i], arms=P.arms[i];
    if(solid){
      // brazo tirado: del larguero (hacia el centro del auto) al tubo del eje
      setRod(arms[0],_s1.set(s*railX,a.yP-0.12,W.z+dir*0.72),_s0.copy(H).setX(s*(Math.abs(H.x)-0.1)).setY(H.y-0.06));
    } else {
      const lo=_s0.copy(H).setY(H.y-0.09), up=_s2.copy(H).setY(H.y+0.1).setX(H.x-s*0.04);
      setRod(arms[0],_s1.set(s*(a.xin-0.04),a.cy-0.05,W.z-0.2),lo); setRod(arms[1],_s1.set(s*(a.xin-0.04),a.cy-0.05,W.z+0.2),lo);
      setRod(arms[2],_s1.set(s*(a.xin-0.02),a.yP-0.05,W.z-0.15),up); setRod(arms[3],_s1.set(s*(a.xin-0.02),a.yP-0.05,W.z+0.15),up);
    }
    // amortiguador + espiral: de la maza (dentro de la llanta) al techo del tub, por dentro de la cubierta
    const bot=_s0.copy(H).setX(H.x-s*0.04).setY(H.y+0.02);
    const topY=solid?a.yP-0.015:Math.min(W.ct+P.R*0.62,a.yP+0.2);
    const top=_s1.set(s*(Math.abs(W.x)-hw-(solid?0.1:0.035)),topY,W.z+(solid?-dir*0.05:0));
    if(solid)bot.setX(top.x);
    if(hardware().suspension==='pushrod'){
      // Varilla desde la mangueta al balancín interior del monocasco.
      top.set(s*railX*.64,a.cy+P.R*.75,W.z+dir*P.R*.38);
    }
    setRod(P.shocks[i],bot,top);
    if(!P.coils[i])return;
    const c=P.coils[i]; _sd.copy(top).sub(bot); const len=_sd.length();
    c.position.copy(bot).addScaledVector(_sd,0.6); c.scale.set(0.065,len*0.62,0.065);
    c.quaternion.setFromUnitVectors(UP_Y,_sd.divideScalar(len||1));
  });
  // barra de dirección entre las mazas delanteras (por detrás del eje)
  setRod(P.extra.tie,_s0.copy(hub[0]).setZ(hub[0].z+0.13).setY(hub[0].y-0.03),_s1.copy(hub[1]).setZ(hub[1].z+0.13).setY(hub[1].y-0.03));
  if(solid){ // barra Panhard en cada eje: del larguero de un lado al eje del otro
    axles.forEach((a,k)=>{ const r=a.r.i, l=a.l.i;
      setRod(P.extra.panhard[k],_s0.set(-railX,a.yP-0.1,a.z+(a.front?0.22:-0.22)),_s1.copy(hub[r]).setX(hub[r].x-0.2).setZ(a.z+(a.front?0.22:-0.22))); });
  }
  }
  // el barro también ensucia los bajos
  const mud=clamp(car.bodyMud||0,0,1), Ms=vehMesh.chassis.userData.mats;
  if(Ms&&Math.abs((Ms._mud||0)-mud)>0.01){ Ms._mud=mud; Ms.floor.color.setHex(0xffffff).lerp(_mudFloorMul,mud*0.7); Ms.frame.color.setHex(0x232427).lerp(_mudUnder,mud*0.6); Ms.liner.color.setHex(0x161718).lerp(_mudUnder,mud*0.75); }
}
const _mudUnder=new THREE.Color(0x4a3826), _mudFloorMul=new THREE.Color(0xc89a68);
// Aproximación del volumen sumergido para el solver de olas.
let _hullSegs=null,_hullSegKey=null;
function hullSegments(){
  const box=hullBox();
  if(_hullSegs&&_hullSegKey===box)return _hullSegs;
  const NB=24, z0=box.min.z, dz=(box.max.z-box.min.z)/NB;
  const xMn=new Float32Array(NB).fill(1e9), xMx=new Float32Array(NB).fill(-1e9);
  vehMesh.grp.updateMatrixWorld(true);
  const toGrp=new THREE.Matrix4().copy(vehMesh.grp.matrixWorld).invert(), M=new THREE.Matrix4(), v=V3();
  for(const m of bodyMeshes()){
    M.multiplyMatrices(toGrp,m.matrixWorld);
    const a=m.userData.crush&&m.userData.crush.length?m.userData.crush:m.geometry.attributes.position.array;
    for(let i=0;i<a.length;i+=3){
      v.fromArray(a,i).applyMatrix4(M);
      const bn=clamp(Math.floor((v.z-z0)/dz),0,NB-1);
      if(v.x<xMn[bn])xMn[bn]=v.x; if(v.x>xMx[bn])xMx[bn]=v.x;
    }
  }
  const segs=[];
  for(let bn=0;bn<NB;bn++){
    if(xMx[bn]<xMn[bn])continue; // rebanada sin carrocería: la anterior ya quedó cerrada por el paso de z
    const cur=segs[segs.length-1];
    if(cur&&Math.abs(cur.z1-(z0+bn*dz))<1e-6){
      const ux0=Math.min(cur.x0,xMn[bn]), ux1=Math.max(cur.x1,xMx[bn]), uw=ux1-ux0;
      // fusionar solo si la unión no es más ancha que NINGUNA de las dos
      // rebanadas: absorber el morro angosto en el segmento del ala no
      // «cuesta» ancho de unión, pero extiende la caja ancha sobre agua
      // abierta — que es justo el rectángulo que se quiere eliminar
      if(uw<=(cur.x1-cur.x0)+0.10&&uw<=(xMx[bn]-xMn[bn])+0.10){ cur.x0=ux0; cur.x1=ux1; cur.z1=z0+(bn+1)*dz; continue; }
    }
    segs.push({x0:xMn[bn],x1:xMx[bn],z0:z0+bn*dz,z1:z0+(bn+1)*dz});
  }
  while(segs.length>HULL_BOXES-4){
    let best=0, cost=Infinity;
    for(let i=0;i<segs.length-1;i++){
      const a=segs[i], b=segs[i+1], w=Math.max(b.x1,a.x1)-Math.min(b.x0,a.x0);
      const c=w*((a.z1-a.z0)+(b.z1-b.z0))-((a.x1-a.x0)*(a.z1-a.z0)+(b.x1-b.x0)*(b.z1-b.z0)); // área de agua que la fusión taparía de más
      if(c<cost){cost=c;best=i;}
    }
    const a=segs[best], b=segs[best+1];
    segs.splice(best,2,{x0:Math.min(a.x0,b.x0),x1:Math.max(a.x1,b.x1),z0:a.z0,z1:b.z1});
  }
  if(segs.length){ segs[0].z0=Math.max(segs[0].z0,box.min.z+0.10); segs[segs.length-1].z1=Math.min(segs[segs.length-1].z1,box.max.z-0.10); }
  _hullSegs=segs; _hullSegKey=box;
  return segs;
}
const hullBoxList=Array.from({length:HULL_BOXES},()=>({mn:V3(),mx:V3()}));
let hullBoxCount=0;
function hullContainsLocal(p){
  for(let i=0;i<hullBoxCount;i++){ const b=hullBoxList[i];
    if(p.x>b.mn.x&&p.x<b.mx.x&&p.y>b.mn.y&&p.y<b.mx.y&&p.z>b.mn.z&&p.z<b.mx.z)return true; }
  return false;
}
function hullBlocks(pose){
  if(!vehMesh.box)return null;
  const b=vehMesh.box, inv=new THREE.Matrix4().compose(pose.pos,pose.quat,_s0.set(1,1,1)).invert();
  let n=0;
  const push=(x0,y0,z0,x1,y1,z1)=>{ if(n>=HULL_BOXES)return;
    hullBoxList[n].mn.set(x0,y0,z0); hullBoxList[n].mx.set(x1,y1,z1); n++; };
  for(const s of hullSegments()){
    if(rearGone(s.z0))continue;
    const z1=frameState?.split?Math.min(frameState.z,s.z1):s.z1;
    const shift=warpFrame(_s1.set(0,0,(s.z0+z1)*0.5));
    push(s.x0+0.05+shift.x,b.min.y+0.04+shift.y,s.z0,s.x1-0.05+shift.x,b.max.y-0.04+shift.y,z1);
  }
  /* Ruedas descubiertas (F1, rally): no son carrocería, pero el agua
     tampoco debe atravesar la cubierta. Una caja por rueda visible,
     en su posición actual del grupo (suspensión incluida). La caja
     sigue la huella REAL de la cubierta en el agua, no su envolvente
     entera: en x manda el medio ancho de SU eje (spec.tyreW si el
     vehículo declara anchos por eje — el trasero del F1 es más ancho
     que el delantero y la caja vieja, medida solo de la rueda
     delantera, le quedaba chica en x y grande en todo lo demás) más
     2 cm, y adelante solo el barrido que la dirección está usando
     AHORA (con las ruedas rectas no queda la losa ancha de antes);
     en z manda la cuerda de la cubierta a un vadeo típico (0,88·R)
     en vez del diámetro entero. Con la envolvente completa, el
     rectángulo seco alrededor de cada rueda quedaba mucho más
     grande que la cubierta y se veía el lecho desnudo alrededor de
     la goma. hullContainsLocal lee las mismas cajas, así que la
     superficie simulada y la dibujada se achican juntas. */
  const R=vehMesh.wheelR||spec.radius, hw=vehMesh.wheelHW||tire.width/2;
  for(let i=0;i<4;i++){
    const g=vehMesh.wheelGroups&&vehMesh.wheelGroups[i];
    if(!g||!g.wg.visible)continue;
    const p=g.wg.position;
    const hwI=spec.tyreW?spec.tyreW[i<2?0:1]/2:hw;
    const steer=i<2?Math.abs(Math.sin(g.steerG?g.steerG.rotation.y:0)):0;
    const xh=hwI+0.02+steer*R*0.55, zh=R*0.88;
    push(p.x-xh,p.y-R*0.99,p.z-zh, p.x+xh,p.y+R*0.99,p.z+zh);
  }
  hullBoxCount=n;
  return inv;
}
// Una muestra compartida por fuerzas, estelas y admisión. El fondo de un
// charco cambia al abrirse una huella; su nivel nominal sólo sirve al llenarlo.
function sampleWater(out,x,z){
  out.bed=-Infinity;out.level=waterSurfaceAt(x,z);out.body=null;out.depth=0;out.vx=0;out.vz=0;
  if(!Number.isFinite(out.level))return out;
  const ground=groundHeight(x,z);out.bed=ground;
  if(out.level<=ground){out.level=-Infinity;return out;}
  out.body=waterBodies.find(b=>b.contains(x,z))||null;
  out.level+=waveAt(x,z,out.body);
  out.depth=Math.max(0,out.level-ground);
  if(!out.depth){out.level=-Infinity;out.body=null;return out;}
  const pond=out.body&&out.body.pond;
  if(pond){
    const i=clamp(Math.round((x-pond.x0)/CELL),0,pond.N-1);
    const j=clamp(Math.round((z-pond.z0)/CELL),0,pond.N-1), k=j*pond.N+i;
    // Promedio de los caudales de entrada/salida. La película mínima evita
    // que una celda casi seca convierta un caudal ínfimo en una gran velocidad.
    const scale=0.5/Math.max(0.03,pond.d[k]);
    out.vx=clamp((pond.fluxX[k]+(i?pond.fluxX[k-1]:0))*scale,-2,2);
    out.vz=clamp((pond.fluxZ[k]+(j?pond.fluxZ[k-pond.N]:0))*scale,-2,2);
  }else{
    const river=RIVERS.find(r=>z>r.z0-3.2&&z<r.z1+3.2);
    if(river){
      const fraction=clamp(out.depth/river.bedDepth,0,1);
      out.vx=(river.velocityX||0)*fraction;out.vz=(river.velocityZ||0)*fraction;
    }
    const front=floodCurrent.get(cellAt(x,z));
    if(front){out.vx+=front[0];out.vz+=front[1];}
  }
  return out;
}
// La sonda pertenece a la pieza física. Conserva la inmersión que produjo
// sus fuerzas durante el último subpaso y su desplazamiento entre pasos de agua.
function waterProbe(owner,key='waterProbe'){
  return owner[key]||(owner[key]={x:0,z:0,v:0,body:null,sub:0});
}
function recordImmersion(d,sample,x,z,bottom,volume,capacity,radius,spin,verticalSpeed){
  d.flowX=sample.vx;d.flowZ=sample.vz;d.sampleBody=sample.body;d.level=sample.level;d.px=x;d.pz=z;d.bottom=bottom;
  d.verticalSpeed=verticalSpeed;d.waterDepth=sample.depth;
  d.volume=volume;d.capacity=capacity;d.radius=radius;d.spin=spin;
}
// Ganancia de transferencia del impulso local a la onda resuelta por la rejilla.
const WATER_FX={impact:4.5,bow:1,splash:1};
function disturb(d,dt){
  if(!d||!d.capacity)return;
  const {px:x,pz:z,bottom:bottomY,capacity:volumeMax,radius,spin,sampleBody:body,volume:v}=d;
  const sub=clamp(v/volumeMax,0,1);
  const dist=Math.hypot(x-d.x,z-d.z), jumped=dist>2||body!==d.body;
  // La velocidad del punto del casco incluye cabeceo y balanceo. Al entrar
  // por primera vez no existe aún una altura anterior de esta sonda.
  const vy=d.verticalSpeed??0, dsub=sub-(jumped?0:(d.sub||0));
  const relocated=d.lastX!==undefined&&Math.hypot(x-d.lastX,z-d.lastZ)>2;
  // La velocidad para la estela usa poses consecutivas; x/z guardan
  // la última huella estampada y pueden permanecer quietos varios pasos.
  const vx=(x-(d.lastX??x))/dt-d.flowX, vz=(z-(d.lastZ??z))/dt-d.flowZ;
  d.lastX=x;d.lastZ=z;
  d.y=bottomY; d.sub=sub;
  if(jumped){d.x=x;d.z=z;d.v=v;d.body=body;}
  if(!body)return;
  const moveSp=Math.hypot(vx,vz); // m/s of this part through the water
  // ENTRY SLAM: water displaced while a part sinks in scales with its downward speed -> crater + ring wave + spray
  if(!relocated&&dsub>0&&vy<-0.4){
    const vIn=Math.min(-vy,15);
    // Impulso del agua recién desplazada (masa de agua × velocidad de entrada).
    // Una sonda ya sumergida deja de impulsar la ola al cesar la penetración.
    const flux=volumeMax*dsub*(vIn-0.4)/Math.max(radius,body.dx)*WATER_FX.impact;
    const depthFactor=clamp((d.waterDepth||0)/Math.max(radius*0.65,0.01),0,1);
    body.impactWave(x,z,radius,flux*depthFactor);
    if(WATER_FX.splash>0&&vIn>1.2&&(typeof fx==='undefined'||fx)){
      const nP=Math.min(6,Math.ceil(vIn*dsub*10*WATER_FX.splash));
      for(let k=0;k<nP;k++){const a=Math.random()*6.283, ca=Math.cos(a), sa=Math.sin(a), sp=(0.7+Math.random())*(0.8+vIn*0.22);
        // crown ring: near-vertical sheets on the wall, droplets breaking off the rim
        if(k%2===0)spawnParticle(x+ca*radius*0.55,d.level+0.05,z+sa*radius*0.55,ca*(0.5+Math.random()*0.7),1.9+vIn*0.55+Math.random()*1.2,sa*(0.5+Math.random()*0.7),0xbfe6ee,0.42+Math.random()*0.2,7,{water:true,sourceX:x,sourceZ:z,kind:3,size:0.20+Math.random()*0.16,alpha:0.8});
        else spawnParticle(x+ca*radius*0.5,d.level+0.05,z+sa*radius*0.5,ca*sp,1.4+vIn*0.5+Math.random()*1.5,sa*sp,0xbfe6ee,0.5+Math.random()*0.4,7,{water:true,sourceX:x,sourceZ:z,kind:1,size:0.04+Math.pow(Math.random(),1.8)*0.16,alpha:0.9});}
      if(vIn>3)spawnParticle(x,d.level+0.12,z,(Math.random()-0.5)*0.5,0.6,(Math.random()-0.5)*0.5,0xbfe6ee,0.8,1.2,{water:true,sourceX:x,sourceZ:z,kind:4,size:0.7+Math.random()*0.5,alpha:0.15});
    }
  }
  if(jumped){
    if(v>0){body.splat(x,z,-v,radius);body.splat(x,z,v,radius*2.2);}
    return;
  }
  // BOW WAVE + V WAKE: height grows with speed squared; volume stays balanced (crest ahead, side crests, trough behind)
  if(sub>0.15&&moveSp>0.6){
    const ux=vx/moveSp, uz=vz/moveSp, s=Math.min(moveSp,10), q=volumeMax*sub*s*s*0.0025*WATER_FX.bow*Math.min(dt*60,2);
    body.splat(x+ux*radius*0.8,z+uz*radius*0.8,q,radius*0.7);
    body.splat(x-uz*radius*1.1-ux*radius*0.3,z+ux*radius*1.1-uz*radius*0.3,q*0.35,radius*0.6);
    body.splat(x+uz*radius*1.1-ux*radius*0.3,z-ux*radius*1.1-uz*radius*0.3,q*0.35,radius*0.6);
    body.splat(x-ux*radius*1.3,z-uz*radius*1.3,-q*1.7,radius*0.7);
  }
  if(sub>0.25&&moveSp>0.8){ // turbulent wake: small random crests and troughs behind the part
    const t=Math.min(moveSp,9)*0.0011*sub*Math.min(dt*60,2), ux=-vx/moveSp, uz=-vz/moveSp;
    for(let k=0;k<2;k++){
      const back=0.4+Math.random()*1.1, jx=(Math.random()-0.5)*1.1, jz=(Math.random()-0.5)*1.1, q=(Math.random()-0.5)*2*t;
      body.splat(x+ux*back+jx,z+uz*back+jz,q,0.45);
      body.splat(x+ux*back-jx,z+uz*back-jz,-q,0.45); // volume stays balanced
    }
  }
  if(dist>0.04||Math.abs(v-d.v)>volumeMax*0.04){
    body.splat(x,z,-v,radius); body.splat(d.x,d.z,d.v,radius);
    d.x=x;d.z=z;d.v=v;
  }
  if(sub>0&&spin>1.5){ // spinning tyres churn the surface
    const a=Math.min(spin,8)*0.0002*sub*Math.min(dt*60,2)*(Math.random()-0.5);
    body.splat(x+(Math.random()-0.5)*0.5,z+(Math.random()-0.5)*0.5,a,0.5);
    body.splat(x+(Math.random()-0.5)*0.9,z+(Math.random()-0.5)*0.9,-a,0.5);
  }
}
const WAVE_COUPLING=0.6; // 0 = waves never push the vehicle, 1 = full local wave height
function waveAt(x,z,b=waterBodies.find(q=>q.contains(x,z))){ if(!b)return 0;
  const fi=(x-b.x0)/b.dx, fj=(z-b.z0)/b.dz, i=Math.floor(fi), j=Math.floor(fj), tx=fi-i, tz=fj-j, nx=b.nx, h=b.h;
  if(i<0||j<0||i>=nx-1||j>=b.nz-1)return 0;
  const k=j*nx+i;
  return clamp(lerp(lerp(h[k],h[k+1],tx),lerp(h[k+nx],h[k+nx+1],tx),tz)*WAVE_COUPLING,-0.08,0.1);
}
/* Surface for flooded cells outside the river's wave grid (inside it, WaterBody already draws them). */
const FLOOD_MAX=12000; // quads
const floodGeo=new THREE.BufferGeometry();
{
  const idx=[]; for(let q=0;q<FLOOD_MAX;q++){const p=q*4;idx.push(p,p+2,p+1,p+2,p+3,p+1);}
  const nor=new Float32Array(FLOOD_MAX*12); for(let i=1;i<nor.length;i+=3)nor[i]=1;
  floodGeo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(FLOOD_MAX*12),3));
  floodGeo.setAttribute('normal',new THREE.BufferAttribute(nor,3));
  floodGeo.setAttribute('color',new THREE.BufferAttribute(new Float32Array(FLOOD_MAX*16),4));
  floodGeo.setIndex(idx); floodGeo.setDrawRange(0,0);
}
{const m=new THREE.Mesh(floodGeo,waveMat); m.renderOrder=2; m.frustumCulled=false; scene.add(m);}
// El río ya dibuja estas filas. Se omiten sólo si los cuatro cuadrados
// vecinos están enteros dentro de la banda; el borde conserva su recorte.
const riverInteriorRow=Uint8Array.from({length:GRID_N},(_,row)=>
  RIVERS.some(r=>cellPos(row-1)>=r.z0-3.2&&cellPos(row+1)<=r.z1+3.2)?1:0);
// Cada reconstrucción visita una celda sólo una vez, sin crear un Set por pasada.
const floodQuadStamp=new Uint8Array(GRID_N*GRID_N);
let floodBuildStamp=0;
function buildFloodMesh(){
  if(++floodBuildStamp>255){floodQuadStamp.fill(0);floodBuildStamp=1;}
  const pos=floodGeo.attributes.position.array, col=floodGeo.attributes.color.array; let n=0;
  for(const c of floodList){
    if(n===FLOOD_MAX)break;
    const cz=Math.floor(c/GRID_N);
    if(riverInteriorRow[cz])continue;
    const cx=c-cz*GRID_N;
    for(let oz=-1;oz<=0;oz++)for(let ox=-1;ox<=0;ox++){ // the four quads touching this cell
      const gx=cx+ox, gz=cz+oz, key=gz*GRID_N+gx;
      if(gx<0||gz<0||gx>=GRID_N-1||gz>=GRID_N-1||floodQuadStamp[key]===floodBuildStamp||n>=FLOOD_MAX)continue;
      floodQuadStamp[key]=floodBuildStamp;
      let za=cellPos(gz), zb=cellPos(gz+1), skip=false;
      for(const R of RIVERS){const a=R.z0-3.2, b=R.z1+3.2;
        if(za>=a&&zb<=b){skip=true;break;}
        if(za<a&&zb>a)zb=a; else if(za<b&&zb>b)za=b;}
      if(skip)continue;
      for(let v=0;v<4;v++){
        const x=gx+(v&1), z=gz+(v>>1), k=z*GRID_N+x, level=flood[k]>-1e8?flood[k]:flood[c];
        const vertex=n*4+v, xyz=vertex*3, rgba=vertex*4;
        pos[xyz]=cellPos(x);pos[xyz+1]=level;pos[xyz+2]=v>>1?zb:za;
        const a=flood[k]>-1e8?sstep(0,0.04,level-(floodBase[k]-deform[k])):0;
        col[rgba]=WATER_BASE.r;col[rgba+1]=WATER_BASE.g;col[rgba+2]=WATER_BASE.b;col[rgba+3]=a;
      }
      n++;
    }
  }
  floodGeo.setDrawRange(0,n*6);
  if(n){
    markBufferRange(floodGeo.attributes.position,0,n*4-1);
    markBufferRange(floodGeo.attributes.color,0,n*4-1);
  }
}
let _floodDrawn=-1;
function stepFlood(dt){
  floodAcc+=dt; if(floodAcc<0.05)return; const el=floodAcc; floodAcc=0;
  // Fuera del frente activo la corriente pierde velocidad; el nivel permanece.
  for(const [k,v] of floodCurrent){
    const decay=Math.exp(-3*el);
    v[0]*=decay; v[1]*=decay;
    if(Math.abs(v[0])+Math.abs(v[1])<0.008)floodCurrent.delete(k);
  }
  const dug=riverGroundDirty;riverGroundDirty=false;
  if(dug||floodPending){
    floodSeen=deformVersion; floodPending=floodRing(el,dug); floodVersion++;
    for(const b of waterBodies)if(!b.pond)b.active=Math.max(b.active,0.3); // redraw the shoreline
  }
  // Una excavación lejana también cambia la máscara de la orilla dibujada.
  for(const tile of riverTiles){
    const span=riverTileSize*CELL, x=(tile%GRID_N+0.5)*span-WORLD/2;
    const z=(Math.floor(tile/GRID_N)+0.5)*span-WORLD/2;
    for(const body of waterBodies)if(!body.pond&&z+span>=body.z0&&z-span<=body.z0+(body.nz-1)*body.dz){
      body.refresh(x,z,span/2+CELL,null); body.active=Math.max(body.active,0.3);
    }
  }
  riverTiles.clear();
  if(_floodDrawn!==floodVersion){_floodDrawn=floodVersion;buildFloodMesh();}
}
let _waterT=0,waterClock=0;
const hullProbes=Array.from({length:15},()=>({x:0,z:0,v:0,body:null}));
function advanceWaterClock(dt){
  // El agua avanza cada cuatro pasos de vehículo, también a 30 FPS o en cámara lenta.
  waterClock+=dt;
  while(waterClock+1e-10>=1/60){waterClock=Math.max(0,waterClock-1/60);stepWater(1/60);}
}
function stepWater(dt){
  advanceWeather(dt);
  emitWindDust(dt);
  stepParticles(dt); // Las gotas que vuelven al agua también usan el reloj físico.
  if(!car.asleep){
    for(const w of car.wheels)if(!w.lost)disturb(w.waterProbe,dt);
    for(const probe of hullProbes)disturb(probe,dt);
  }
  for(const o of BODIES)if(!o.dead&&!o.rest)disturb(o.waterProbe,dt);
  stepSlump(dt);
  stepFlood(dt);
  for(const pd of PONDS)pd.step(dt);
  _waterT+=dt;
  if(_waterT>0.1){_waterT=0;
    let hull;
    const currentHull=()=>{
      if(hull===undefined){hullBox();hull=hullBlocks(car);}
      return hull;
    };
    for(const b of waterBodies){
      if(b.pond&&b.seenPond!==b.pond.version){b.seenPond=b.pond.version;b.refresh(b.pond.p.x,b.pond.p.z,b.pond.rad,currentHull());b.active=Math.max(b.active,1);}
      else if(Math.abs(car.pos.z-(b.z0+(b.nz-1)*b.dz/2))<(b.nz*b.dz)/2+4&&car.pos.x>b.x0-4&&car.pos.x<b.x0+b.nx*b.dx+4){
        b.refresh(car.pos.x,car.pos.z,8,currentHull()); if(!car.asleep)b.active=Math.max(b.active,0.5);}
    }
  }
  for(const b of waterBodies)b.step(dt);
}
