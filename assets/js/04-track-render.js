/* ======== 04 · PISTAS — recta, óvalo, Laguna Seca y sectores cargados ======== */
'use strict';

/* ---- Pista de velocidad: the east apron slab mesh ----
   The deformation grid in 04-terrain-render ends at the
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
const apronPaint=new THREE.MeshBasicMaterial({color:0xece7c6});
function buildApronPaint(start,end){
  const vertices=[];
  function stripe(x,z,w,d){
    const l=Math.max(x,start),r=Math.min(x+w,end);
    if(r<=l)return;
    const y=baseHeight(l,z)+.025;
    vertices.push(l,y,z,l,y,z+d,r,y,z,r,y,z,l,y,z+d,r,y,z+d);
  }
  for(let x=Math.max(100,Math.floor(start/10)*10);x<Math.min(2100,end);x+=10){
    stripe(x,14,6,.16);stripe(x,22,6,.16);
    if(x%100===0)stripe(x,14,.32,2);
  }
  for(const x of [100,1800,1870])stripe(x,14,.45,8);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  return new THREE.Mesh(g,apronPaint);
}

const ovalSize=96,ovalSections=new Map();
const ovalRoadMaterial=new THREE.MeshLambertMaterial({vertexColors:true});
const ovalGrassMaterial=new THREE.MeshLambertMaterial({color:0x637c46});
const ovalPaintMaterial=new THREE.MeshBasicMaterial({color:0xf4f0da});
{
  const o=OVAL,rows=[];
  for(let i=0;i<96;i++)rows.push([o.left+(o.right-o.left)*i/96,o.radius,0,1]);
  for(let i=0;i<128;i++){const a=Math.PI*i/128;rows.push([o.right+o.radius*Math.sin(a),o.radius*Math.cos(a),Math.sin(a),Math.cos(a)]);}
  for(let i=0;i<96;i++)rows.push([o.right-(o.right-o.left)*i/96,-o.radius,0,-1]);
  for(let i=0;i<128;i++){const a=Math.PI*i/128;rows.push([o.left-o.radius*Math.sin(a),-o.radius*Math.cos(a),-Math.sin(a),-Math.cos(a)]);}
  for(let i=0;i<rows.length;i++){
    const a=rows[i],b=rows[(i+1)%rows.length];
    const key=lagKey(Math.floor((a[0]+b[0])/(2*ovalSize)),Math.floor((a[1]+b[1])/(2*ovalSize)));
    if(!ovalSections.has(key))ovalSections.set(key,[]);
    ovalSections.get(key).push([a,b]);
  }
}
function buildOvalChunk(ix,iz){
  const group=new THREE.Group(),x=ix*ovalSize,z=iz*ovalSize;
  const turf=new THREE.Mesh(new THREE.PlaneGeometry(ovalSize,ovalSize),ovalGrassMaterial);
  turf.rotation.x=-Math.PI/2;turf.position.set(x+ovalSize/2,-.018,z+ovalSize/2);turf.receiveShadow=true;group.add(turf);
  const segments=ovalSections.get(lagKey(ix,iz));
  if(!segments)return group;
  const pos=[],colors=[],indices=[],w=OVAL.half;
  function band(d,e,color){
    const c=new THREE.Color(color);
    for(const pair of segments){
      const first=pos.length/3;
      for(const [px,pz,nx,nz] of pair)for(const r of [d,e]){
        const bx=px+nx*r,bz=pz+nz*r;pos.push(bx,ovalHeight(bx,bz),bz);colors.push(c.r,c.g,c.b);
      }
      indices.push(first,first+1,first+2,first+2,first+1,first+3);
    }
  }
  for(let i=OVAL.shoulder;i>0;i--)band(-w-i,-w-i+1,0x938974);
  band(-w,-w+.22,0xe0bc55);band(-w+.22,w-.22,0x44474b);band(w-.22,w,0xf0eee4);
  for(let i=0;i<OVAL.shoulder;i++)band(w+i,w+i+1,0x938974);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setIndex(indices);geo.computeVertexNormals();
  const road=new THREE.Mesh(geo,ovalRoadMaterial);road.receiveShadow=true;group.add(road);
  const finishX=(OVAL.left+OVAL.right)/2;
  if(Math.floor(finishX/ovalSize)===ix&&Math.floor(OVAL.radius/ovalSize)===iz){
    const finish=new THREE.Mesh(new THREE.PlaneGeometry(1,2*w),ovalPaintMaterial);
    finish.rotation.x=-Math.PI/2;finish.position.set(finishX,.132,OVAL.radius);group.add(finish);
  }
  return group;
}

const streamedSectors=[],residentChunks=new Map();
const worldStream={x:NaN,z:NaN,aheadX:NaN,aheadZ:NaN,preset:null,homeReady:false,queue:[]};
function updateApronMaterial(material){
  for(const {object} of residentChunks.values())if(object.userData.apron)object.children[0].material=material;
}
function chunkDistance(x,z,left,bottom,right,top){
  return Math.hypot(Math.max(left-x,0,x-right),Math.max(bottom-z,0,z-top));
}
function updateWorldChunks(x,z){
  const distance=scene.fog.far;
  const followsCar=Math.hypot(car.pos.x-x,car.pos.z-z)<45;
  const lookX=x+(followsCar?car.vel.x*1.2:0),lookZ=z+(followsCar?car.vel.z*1.2:0);
  const stepX=Math.floor(x/16),stepZ=Math.floor(z/16),aheadX=Math.floor(lookX/24),aheadZ=Math.floor(lookZ/24);
  const state=worldStream;
  const recenter=stepX!==state.x||stepZ!==state.z||aheadX!==state.aheadX||aheadZ!==state.aheadZ||state.preset!==gfxPreset;
  if(recenter){
    Object.assign(state,{x:stepX,z:stepZ,aheadX,aheadZ,preset:gfxPreset,homeReady:false});
    const pending=[];
    for(const s of streamedSectors){
      const padded=distance+30;
      if(chunkDistance(x,z,s.x0,s.z0,s.x1,s.z1)>padded&&chunkDistance(lookX,lookZ,s.x0,s.z0,s.x1,s.z1)>padded)continue;
      const left=Math.max(Math.floor(s.x0/s.size),Math.floor((Math.min(x,lookX)-padded)/s.size));
      const right=Math.min(Math.ceil(s.x1/s.size)-1,Math.floor((Math.max(x,lookX)+padded)/s.size));
      const bottom=s.singleRow?0:Math.max(Math.floor(s.z0/s.size),Math.floor((Math.min(z,lookZ)-padded)/s.size));
      const top=s.singleRow?0:Math.min(Math.ceil(s.z1/s.size)-1,Math.floor((Math.max(z,lookZ)+padded)/s.size));
      for(let j=bottom;j<=top;j++)for(let i=left;i<=right;i++){
        const key=s.id+':'+lagKey(i,j);
        if(residentChunks.has(key))continue;
        const entry={s,i,j,key};
        const d=distanceToSectorChunk(entry,x,z),ahead=distanceToSectorChunk(entry,lookX,lookZ);
        if(d<=padded||ahead<=distance)pending.push({...entry,d:Math.min(d,ahead+44)});
      }
    }
    for(const [key,entry] of residentChunks){
      if(Math.min(distanceToSectorChunk(entry,x,z),distanceToSectorChunk(entry,lookX,lookZ))<=distance+76)continue;
      scene.remove(entry.object);
      entry.object.traverse(n=>{if(n.isInstancedMesh)n.dispose();if(n.geometry&&!n.userData.sharedGeometry)n.geometry.dispose();});
      residentChunks.delete(key);
    }
    pending.sort((a,b)=>a.d-b.d);
    state.queue=pending;
  }
  if(!state.homeReady)state.homeReady=updateHomeTerrainChunks(x,z,distance);
  if(!state.queue.length){
    const lagVisible=lagUploads.length&&x>=LAG.minX-distance&&x<=LAG.maxX+distance;
    if(lagVisible&&lagUploads.length)lagUploads.shift()();
    else updateLagKerbs();
    return;
  }
  const start=performance.now();
  for(let n=0;n<(compactRender?1:3)&&state.queue.length&&(n===0||performance.now()-start<2);n++){
    const entry=state.queue.shift();
    entry.object=entry.s.build(entry.i,entry.j);scene.add(entry.object);
    residentChunks.set(entry.key,entry);
  }
}
function distanceToSectorChunk({s,i,j},x,z){
  const bottom=s.singleRow?s.z0:j*s.size,top=s.singleRow?s.z1:(j+1)*s.size;
  return chunkDistance(x,z,i*s.size,bottom,(i+1)*s.size,top);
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
const lagUploads=[];
let lagTexturesRequested=false;
function requestLagTextures(){
  if(lagTexturesRequested)return;
  lagTexturesRequested=true;
  const maps=[
    [lagAsphMat,'map','asphalt_track_diff_1k.jpg'],[lagGrassMat,'map','grass_ground_diff_1k.jpg'],
    [lagAsphMat,'normalMap','asphalt_track_nor_gl_1k.jpg'],[lagGrassMat,'normalMap','grass_ground_nor_gl_1k.jpg']
  ];
  for(const [material,slot,file] of maps){
    const diffuse=slot==='map';
    const texture=texLoad('assets/textures/'+file,loaded=>{
      material[slot]=loaded;
      if(diffuse)material.color.setRGB(1,1,1);
      material.needsUpdate=true;
    },upload=>lagUploads.push(upload));
    texture.wrapS=texture.wrapT=THREE.MirroredRepeatWrapping;
    if(diffuse)texture.colorSpace=THREE.SRGBColorSpace;
    trackSurfaceTexture(texture);
  }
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
function lagSceneryHeight(x,z){
  return lagHill(x,z)-.025-.18*(1-sstep(10,16,lagDistance(x,z)));
}
function buildLagChunk(ix,iz){
  requestLagTextures();
  const x0=ix*96,z0=iz*96;
  // --- Laderas: foto grass_ground, UV planar cada 2,5 m (el ancho del tile). ---
  const hPos=[],hUv=[],hIdx=[];
  for(let j=0;j<=16;j++)for(let i=0;i<=16;i++){
    const x=x0+i*6,z=z0+j*6;
    hPos.push(x,lagSceneryHeight(x,z),z);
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
  for(const k of lagPieces.get(lagKey(ix,iz))||[]){
    const row=lagRoadRow(k),next=lagRoadRow((k+1)%lagLine.length);
    const u0=k*lagSegLen/8,u1=(k+1)*lagSegLen/8;
    const a=rPos.length/3;
    rVertex(row,5,u0,0);rVertex(row,6,u0,1);rVertex(next,5,u1,0);rVertex(next,6,u1,1);
    rIdx.push(a,a+1,a+2,a+1,a+3,a+2);
    if(k===0){
      for(let c=0;c<12;c++)for(let r=0;r<2;r++){
        const start=c*.96-5.76,end=start+.96,from=r*.8/lagSegLen,to=(r+1)*.8/lagSegLen;
        const base=dPos.length/3;
        for(const [along,offset] of [[from,start],[from,end],[to,start],[to,end]]){
          const q=lagPositionAt(along,offset);
          dVertexAt(q.x,lagHill(q.x,q.z)+.018,q.z,(r+c)%2?0x28292b:0xeee8d7);
        }
        dIdx.push(base,base+1,base+2,base+1,base+3,base+2);
      }
    }
    dQuad(row,next,4,5,0xeee8d7); // línea blanca izquierda (5,83–6 m)
    dQuad(row,next,6,7,0xeee8d7); // línea blanca derecha
    dQuad(row,next,0,1,0xb29d7c); // arcén de grava izquierdo (7,25–16 m)
    dQuad(row,next,10,11,0xb29d7c); // arcén de grava derecho
    const kerbColor=k%2?0xa13f30:0xd7cfbc;
    dQuad(row,next,1,4,kerbColor);
    dQuad(row,next,7,10,kerbColor);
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
  const group=new THREE.Group();group.add(hills,road,details);
  group.userData.lagTile=lagKey(ix,iz);
  requestLagKerbs();
  addLagMarkers(group);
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
   curva la pieza recta se acorta (ver lagTileKerbPlacements) y sigue
   la curvatura real sin dejar huecos.
   La pieza se aplasta en Y a 0,065 m, exactamente el bache
   lagCurb: la física no cambia (el coche sigue apoyando a
   lagHill+lagCurb) y la rueda nunca atraviesa el piano. Los
   pianos son visuales: las matrices se agrupan por celda y la
   geometría es compartida. Cada celda crea sólo sus instancias. */
const LAG_KERB_D=6.625; // centro de la banda de pianos (6–7,25 m)
const LAG_KERB_H=0.065; // alto del piano, igual al bache lagCurb
const LAG_KERB_SY=LAG_KERB_H/0.138; // aplastado en Y de la pieza
let lagKerbRequest=false,lagKerbParts=null;
function requestLagKerbs(){
  if(lagKerbRequest)return;
  lagKerbRequest=true;
  loadGLB('assets/models/kerb_straight.glb').then(glb=>{
    lagKerbParts=[];
    for(const node of glb.json.nodes){
      if(node.mesh==null)continue;
      const sc=node.scale||[1,1,1],tr=node.translation||[0,0,0];
      const transform=new THREE.Matrix4().makeScale(...sc).setPosition(...tr);
      for(const mesh of glb.buildMesh(node.mesh).children){
        mesh.geometry.applyMatrix4(transform);lagKerbParts.push(mesh);
      }
    }
  }).catch(err=>console.warn('[laguna] piano 3D:',err.message));
}
function updateLagKerbs(){
  if(!lagKerbParts?.length)return;
  for(const {object} of residentChunks.values()){
    if(!object.userData.lagTile||object.userData.kerbsReady)continue;
    object.userData.kerbsReady=true;
    if(addLagKerbs(object))return;
  }
}
function lagTileKerbPlacements(key){
  const list=[];
  for(const k of lagPieces.get(key)||[])for(const side of [-1,1])for(let i=0;i<3;i++){
    const a=lagPositionAt(k+i/3,side*LAG_KERB_D);
    const b=lagPositionAt(k+(i+1)/3,side*LAG_KERB_D);
    const ay=lagHill(a.x,a.z),by=lagHill(b.x,b.z);
    let tx=b.x-a.x,ty=by-ay,tz=b.z-a.z;
    const length=Math.hypot(tx,ty,tz);if(length<.01)continue;
    tx/=length;ty/=length;tz/=length;
    const across=Math.hypot(tx,tz),zx=-tz/across,zz=tx/across;
    list.push({px:(a.x+b.x)*.5,py:(ay+by)*.5+.003,pz:(a.z+b.z)*.5,
      xx:tx,xy:ty,xz:tz,yx:-zz*ty,yy:zz*tx-zx*tz,yz:zx*ty,zx,zy:0,zz,sx:length/4,sy:LAG_KERB_SY,sz:1});
  }
  return list;
}
function addLagKerbs(group){
  const list=lagTileKerbPlacements(group.userData.lagTile);
  if(!list.length)return false;
  const matrix=new THREE.Matrix4(),basis=new THREE.Matrix4(),position=V3(),scale=V3();
  const x=V3(),y=V3(),z=V3(),rotation=new THREE.Quaternion();
  for(const part of lagKerbParts){
    const mesh=new THREE.InstancedMesh(part.geometry,part.material,list.length);
    for(let i=0;i<list.length;i++){
      const t=list[i];
      basis.makeBasis(x.set(t.xx,t.xy,t.xz),y.set(t.yx,t.yy,t.yz),z.set(t.zx,t.zy,t.zz));
      rotation.setFromRotationMatrix(basis);
      matrix.compose(position.set(t.px,t.py,t.pz),rotation,scale.set(t.sx,t.sy,t.sz));
      mesh.setMatrixAt(i,matrix);
    }
    mesh.instanceMatrix.needsUpdate=true;
    mesh.userData.sharedGeometry=true;
    mesh.receiveShadow=true;mesh.computeBoundingSphere();group.add(mesh);
  }
  return true;
}

const lagMarkerTiles=new Map(),lagBoardMaterials=new Map(),lagBoardGeometry=new THREE.PlaneGeometry(1.35,.86);
const lagPoleGeometry=new THREE.BoxGeometry(.055,.7,.055);
const lagPoleMaterial=new THREE.MeshLambertMaterial({color:0x515453});
function lagPositionAt(k,offset){
  const n=lagLine.length,i=((Math.floor(k)%n)+n)%n,f=k-Math.floor(k);
  const a=lagLine[i],b=lagLine[(i+1)%n];
  const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
  return {x:lerp(a.x,b.x,f)-dz/len*offset,z:lerp(a.z,b.z,f)+dx/len*offset,yaw:Math.atan2(-dx,-dz)};
}
for(const i of [86,154,304,384,488,652])for(const metres of [100,50]){
  const marker=lagPositionAt(i-metres/lagSegLen,-8.5);
  marker.label=String(metres);
  const key=lagKey(Math.floor(marker.x/96),Math.floor(marker.z/96));
  if(!lagMarkerTiles.has(key))lagMarkerTiles.set(key,[]);
  lagMarkerTiles.get(key).push(marker);
}
function lagBoardMaterial(label){
  if(lagBoardMaterials.has(label))return lagBoardMaterials.get(label);
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=76;
  const g=canvas.getContext('2d');g.fillStyle='#f4f2e9';g.fillRect(0,0,128,76);
  g.fillStyle='#242526';g.font='bold 55px sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(label,64,41);
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
  const material=new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide});
  lagBoardMaterials.set(label,material);
  return material;
}
function addLagMarkers(group){
  for(const marker of lagMarkerTiles.get(group.userData.lagTile)||[]){
    const y=lagHill(marker.x,marker.z);
    const board=new THREE.Mesh(lagBoardGeometry,lagBoardMaterial(marker.label));
    const pole=new THREE.Mesh(lagPoleGeometry,lagPoleMaterial);
    board.position.set(marker.x,y+1,marker.z);board.rotation.y=marker.yaw;
    pole.position.set(marker.x,y+.34,marker.z);
    board.userData.sharedGeometry=pole.userData.sharedGeometry=true;
    group.add(board,pole);
  }
}
streamedSectors.push({id:'laguna',x0:LAG.minX,x1:LAG.maxX,z0:-LAG.maxZ,z1:LAG.maxZ,size:96,build:buildLagChunk});
streamedSectors.push({id:'oval',x0:OVAL.minX,x1:OVAL.maxX,z0:-OVAL.maxZ,z1:OVAL.maxZ,size:ovalSize,build:buildOvalChunk});

streamedSectors.push({id:'recta',x0:WORLD/2-.25,x1:APRON.x1+21,z0:-67,z1:67,size:192,singleRow:true,build(ix){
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
  const mesh=new THREE.Mesh(g,terrainRenderMaterial());mesh.receiveShadow=true;
  const group=new THREE.Group();group.userData.apron=true;group.add(mesh,buildApronPaint(start,end));return group;
}});
