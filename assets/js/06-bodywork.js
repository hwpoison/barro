/* ======== 06 · CARROCERÍA — deformación de mallas, casco, pintura y bajos ======== */
'use strict';

// Crear una copia del tren inferior con los materiales del modelo. Se hornea
// solo al plastificar: los vehículos sanos conservan su suspensión animada.
function frameUnderbody(){
  if(!vehMesh.chassis)updateChassis();
  let cache=vehMesh.frameCopy;
  if(cache&&cache.source===vehMesh.chassis)return cache;
  if(cache){vehMesh.grp.remove(cache.group);cache.group.traverse(m=>m.geometry?.dispose());}
  const group=new THREE.Group();group.userData.chassis=true;
  vehMesh.grp.updateMatrixWorld(true);
  const inv=vehMesh.grp.matrixWorld.clone().invert(),mats=new Map();
  const M=new THREE.Matrix4(),p=V3(),c=new THREE.Color();
  const parts=vehMesh.chassis.userData.parts;
  const moving=new Set([parts.arms,parts.shocks,parts.coils,parts.shafts,parts.axleT,parts.diffs,parts.extra.tie,parts.extra.panhard].flat(3).filter(Boolean));
  const originals=new Map();
  vehMesh.chassis.traverse(m=>{
    if(!m.isMesh||!m.visible)return;
    originals.set(m,m.visible);
    M.multiplyMatrices(inv,m.matrixWorld);
    const geom=m.geometry,src=geom.attributes.position,index=geom.index;
    const count=index?.count??src.count,isMoving=moving.has(m);
    const positions=new Float32Array(count*3);
    let colors=geom.attributes.color?new Float32Array(count*3):null;
    for(let i=0;i<count;i++){
      const j=index?index.getX(i):i;
      p.fromBufferAttribute(src,j).applyMatrix4(M).toArray(positions,i*3);
      if(colors)c.fromBufferAttribute(geom.attributes.color,j).toArray(colors,i*3);
    }
    let vertices=positions;
    if(count<100&&!isMoving){
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.BufferAttribute(vertices,3));
      if(colors)g.setAttribute('color',new THREE.BufferAttribute(colors,3));
      const refined=subdivide(g,0.30,false);
      vertices=refined.attributes.position.array;colors=refined.attributes.color?.array;
    }
    /* Si la malla original se tiñe por colores de vértice (el piso),
       la copia pierde ese atributo (vertexColors=false abajo): se
       hornea el color MEDIO de los vértices en el color del material
       clonado, para que el piso copiado conserve su tono — en el F1,
       el negro del carbono; sin esto, al doblarse el bastidor su
       piso plano se veía blanco. */
    let avg=null;
    if(colors?.length){
      avg=new THREE.Color(0,0,0);
      for(let i=0;i<colors.length;i+=3){avg.r+=colors[i];avg.g+=colors[i+1];avg.b+=colors[i+2];}
      const n=colors.length/3;avg.r/=n;avg.g/=n;avg.b/=n;
    }
    // Reunir las caras por material reduce el coste de dibujo de los bajos.
    const mat=Array.isArray(m.material)?m.material[0]:m.material;
    const key=isMoving?m:mat;
    let batch=mats.get(key);
    if(!batch){batch={chunks:[],length:0,mat,moving:isMoving,avg};mats.set(key,batch);}
    batch.chunks.push(vertices);batch.length+=vertices.length;
  });
  for(const {mat:material,chunks,length,moving,avg} of mats.values()){
    const vertices=new Float32Array(length);
    let offset=0;
    for(const chunk of chunks){vertices.set(chunk,offset);offset+=chunk.length;}
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.BufferAttribute(vertices.slice(),3));
    geo.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(length),3));
    const mesh=new THREE.Mesh(geo,material.clone());mesh.material.vertexColors=false;
    if(material.vertexColors&&avg)mesh.material.color.multiply(avg); // tono medio horneado (ver arriba)
    mesh.userData.moving=moving;mesh.userData.frameBase=vertices;group.add(mesh);
  }
  vehMesh.grp.add(group);return vehMesh.frameCopy={group,source:vehMesh.chassis,state:null,moving,originals};
}
// En una malla sin índices cada triángulo tiene tres vértices propios.
 // Reproducir el redondeo Float32 antes de normalizar, igual que el renderer.
function damageNormals(g){
  const p=g.attributes.position,n=g.attributes.normal;
  if(g.index||p.itemSize!==3||!n||n.itemSize!==3||n.count!==p.count||
     !(p.array instanceof Float32Array)||!(n.array instanceof Float32Array)||
     p.isInterleavedBufferAttribute||n.isInterleavedBufferAttribute){g.computeVertexNormals();return;}
  const v=p.array,out=n.array;
  for(let i=0;i<v.length;i+=9){
    const ax=v[i+6]-v[i+3],ay=v[i+7]-v[i+4],az=v[i+8]-v[i+5];
    const bx=v[i]-v[i+3],by=v[i+1]-v[i+4],bz=v[i+2]-v[i+5];
    let x=Math.fround(ay*bz-az*by),y=Math.fround(az*bx-ax*bz),z=Math.fround(ax*by-ay*bx);
    const inv=1/(Math.sqrt(x*x+y*y+z*z)||1);
    x*=inv;y*=inv;z*=inv;
    out[i]=out[i+3]=out[i+6]=x;out[i+1]=out[i+4]=out[i+7]=y;out[i+2]=out[i+5]=out[i+8]=z;
  }
  n.needsUpdate=true;
}
function syncFrameUnderbody(){
  if(!frameState){
    if(vehMesh.frameCopy){
      const cache=vehMesh.frameCopy;cache.group.visible=false;
      if(cache.state){for(const [m,visible] of cache.originals)m.visible=visible;cache.state=null;}
    }
    if(vehMesh.chassis)vehMesh.chassis.visible=true;return;
  }
  const cache=frameUnderbody();vehMesh.chassis.visible=true;cache.group.visible=true;
  if(cache.state===frameState)return;
  cache.state=frameState;
  for(const [m,visible] of cache.originals)m.visible=visible&&cache.moving.has(m)&&!frameState.split;
  for(const m of cache.group.children){
    m.visible=!m.userData.moving||frameState.split;
    const base=m.userData.frameBase,pos=m.geometry.attributes.position,p=V3();
    for(let i=0;i<pos.count;i+=3){
      const removed=rearGone((base[i*3+2]+base[i*3+5]+base[i*3+8])/3);
      for(let j=i;j<i+3;j++){warpFrame(p.fromArray(base,(removed?i:j)*3));pos.setXYZ(j,p.x,p.y,p.z);}
    }
    pos.needsUpdate=true;damageNormals(m.geometry);m.geometry.computeBoundingSphere();
  }
}

// Solo se crean buffers visuales para geometrías que realmente cambian.
// No se copian vértices en el DVR: guarda una referencia a la descripción del golpe.
const renderShapes=new WeakMap(),swappedShapes=[];
function displayShape(mesh,under,motion,f,toCar,fromCar){
  if(!mesh.visible)return;
  const target=mesh.geometry,base=under?mesh.userData.frameBase:mesh.userData.crush;
  if(!base)return;
  let rec=renderShapes.get(mesh);
  const version=under?dentVersion:mesh.userData.damageVersion;
  const rebuild=rec?.target!==target||rec.motion!==motion||rec.version!==version;
  const marks=rebuild&&!under?meshDents(mesh,motion.marks,toCar):null;
  if(marks&&!mesh.userData.damageActive&&!marks.length&&!motion.frame)return;
  if(!rec||rec.target!==target){
    const geo=new THREE.BufferGeometry();
    for(const [k,v] of Object.entries(target.attributes))geo.setAttribute(k,v);
    geo.setIndex(target.index);for(const group of target.groups)geo.addGroup(group.start,group.count,group.materialIndex);
    const pos=target.attributes.position.clone(),norm=target.attributes.normal.clone();
    pos.setUsage(THREE.DynamicDrawUsage);norm.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position',pos);geo.setAttribute('normal',norm);
    rec?.geo.dispose();
    rec={target,geo,pos,norm};renderShapes.set(mesh,rec);
  }
  const end=target.attributes.position,normal=target.attributes.normal;
  if(rebuild){
    rec.motion=motion;rec.version=version;
    const p=V3(),positions=rec.pos.array;let changed=false;
    for(let tri=0;tri<positions.length;tri+=9){
      const cut=under?rearGone((base[tri+2]+base[tri+5]+base[tri+8])/3):mesh.userData.cut?.has(tri);
      for(let j=tri;j<tri+9;j+=3){
        p.fromArray(cut?end.array:base,j);
        if(!cut){
          if(under)warpFrame(p,motion.frame);
          else if(marks.length||motion.frame){
            if(shapeVertex(p.applyMatrix4(toCar),marks,motion.frame))p.applyMatrix4(fromCar);
            else p.fromArray(base,j);
          }
        }
        p.toArray(positions,j);
        if(Math.abs(p.x-end.array[j])+Math.abs(p.y-end.array[j+1])+Math.abs(p.z-end.array[j+2])>0.0001)changed=true;
      }
    }
    rec.changed=changed;
    if(changed){
      if(!rec.start){rec.start=new Float32Array(positions.length);rec.startNormal=new Float32Array(positions.length);}
      rec.start.set(positions);damageNormals(rec.geo);rec.startNormal.set(rec.norm.array);
      rec.geo.computeBoundingSphere();rec.geo.boundingSphere.union(target.boundingSphere);
    }
  }
  if(!rec.changed)return;
  const out=rec.pos.array,n=rec.norm.array;
  for(let j=0;j<out.length;j++){
    out[j]=lerp(rec.start[j],end.array[j],f);
    n[j]=lerp(rec.startNormal[j],normal.array[j],f);
  }
  rec.pos.needsUpdate=true;rec.norm.needsUpdate=true;
  swappedShapes.push(mesh);mesh.geometry=rec.geo;
}
function displayCrush(time){
  if(compactRender&&!slowMo.active&&timeCtl.mode==='live')return;
  const f=crushFraction(time);if(f>=1)return;
  vehMesh.grp.updateMatrixWorld(true);
  const inv=vehMesh.grp.matrixWorld.clone().invert(),M=new THREE.Matrix4(),Mi=new THREE.Matrix4();
  for(const mesh of bodyMeshes()){
    // El destino debe corresponder al golpe actual, no a una malla aún en cola.
    if(mesh.userData.damageVersion!==dentVersion)continue;
    M.multiplyMatrices(inv,mesh.matrixWorld);Mi.copy(M).invert();
    displayShape(mesh,false,crushMotion,f,M,Mi);
  }
  const group=vehMesh.frameCopy?.group;
  if(group?.visible)for(const mesh of group.children)displayShape(mesh,true,crushMotion,f);
}
function restoreShapes(){
  for(const mesh of swappedShapes)mesh.geometry=renderShapes.get(mesh).target;
  swappedShapes.length=0;
}

/* ---- bodywork deformation ---- */
function subdivide(geo,maxEdge,buildNormals=true){
  const names=Object.keys(geo.attributes),indices=geo.index?.array;
  // Un vértice contiene todos sus atributos en doble precisión. Cada nivel
  // usa su propio punto medio, reutilizable tras terminar sus dos hijos.
  const attrs=names.map(n=>geo.attributes[n]), sizes=attrs.map(a=>a.itemSize);
  const arrays=attrs.map(a=>!a.normalized&&!a.isInterleavedBufferAttribute&&!a.isFloat16BufferAttribute?a.array:null);
  const offsets=[];let stride=0;
  for(const size of sizes){offsets.push(stride);stride+=size;}
  const sourceCount=indices?indices.length:geo.attributes.position.count;
  let capacity=sourceCount;
  const out=sizes.map(size=>new Float32Array(capacity*size)),P=offsets[names.indexOf('position')];
  let written=0;
  const vertex=()=>new Float64Array(stride),A=vertex(),B=vertex(),C=vertex();
  const mids=Array.from({length:7},vertex);
  function read(index,v){
    if(indices)index=indices[index];
    for(let n=0;n<attrs.length;n++){
      const start=index*sizes[n],dest=offsets[n],array=arrays[n];
      if(array)for(let k=0;k<sizes[n];k++)v[dest+k]=array[start+k];
      else for(let k=0;k<sizes[n];k++)v[dest+k]=attrs[n].getComponent(index,k);
    }
    return v;
  }
  function write(v){
    if(written===capacity){
      capacity=Math.max(3,capacity*2);
      for(let n=0;n<attrs.length;n++){
        const next=new Float32Array(capacity*sizes[n]);next.set(out[n]);out[n]=next;
      }
    }
    for(let n=0;n<attrs.length;n++){
      const start=written*sizes[n];
      for(let k=0;k<sizes[n];k++)out[n][start+k]=v[offsets[n]+k];
    }
    written++;
  }
  let count=0;
  const len2=(a,b)=>{
    const x=a[P]-b[P],y=a[P+1]-b[P+1],z=a[P+2]-b[P+2];
    return x*x+y*y+z*z;
  };
  const maxEdge2=maxEdge*maxEdge;
  function tri(a,b,c,depth){
    if(depth<7&&count<30000){
      let ab=len2(a,b),bc=len2(b,c),ca=len2(c,a),m=Math.max(ab,bc,ca);
      // En aristas casi empatadas, conservar el desempate histórico de
      // Math.hypot. El orden de triángulos identifica los cortes del DVR.
      const epsilon=m*1e-14;
      let limit=maxEdge2;
      if((m>maxEdge2&&((m-ab<=epsilon)+(m-bc<=epsilon)+(m-ca<=epsilon)>1))||
        Math.abs(m-maxEdge2)<=epsilon){
        ab=Math.hypot(a[P]-b[P],a[P+1]-b[P+1],a[P+2]-b[P+2]);
        bc=Math.hypot(b[P]-c[P],b[P+1]-c[P+1],b[P+2]-c[P+2]);
        ca=Math.hypot(c[P]-a[P],c[P+1]-a[P+1],c[P+2]-a[P+2]);
        m=Math.max(ab,bc,ca);
        limit=maxEdge;
      }
      if(m>limit){
        const l=m===ab?a:m===bc?b:c,r=m===ab?b:m===bc?c:a,q=mids[depth];
        for(let k=0;k<stride;k++)q[k]=(l[k]+r[k])/2;
        if(m===ab){tri(a,q,c,depth+1);tri(q,b,c,depth+1);}
        else if(m===bc){tri(a,b,q,depth+1);tri(a,q,c,depth+1);}
        else{tri(a,b,q,depth+1);tri(q,b,c,depth+1);}
        return;
      }
    }
    count++;write(a);write(b);write(c);
  }
  const groups=geo.groups.length?geo.groups:[{start:0,count:sourceCount,materialIndex:0}];
  const g=new THREE.BufferGeometry(), newGroups=[];
  for(const gr of groups){
    const start=count*3;
    for(let i=gr.start;i<gr.start+gr.count;i+=3)tri(read(i,A),read(i+1,B),read(i+2,C),0);
    newGroups.push([start,count*3-start,gr.materialIndex]);
  }
  names.forEach((n,i)=>g.setAttribute(n,new THREE.BufferAttribute(written===capacity?out[i]:out[i].slice(0,written*sizes[i]),sizes[i])));
  if(geo.groups.length)newGroups.forEach(x=>g.addGroup(...x));
  if(buildNormals)g.computeVertexNormals();
  return g;
}
function bodyMeshes(){
  const list=[], wheels=new Set(vehMesh.wheelGroups.map(w=>w.wg));
  const walk=o=>{if(!o.visible||o.userData.engineBay||o.userData.underbody||o.userData.chassis||wheels.has(o))return;if(o.isMesh)list.push(o);o.children.forEach(walk);};
  vehMesh.grp.children.forEach(walk);
  return list;
}
let _drawnDents='',bodyContactRevision=0;
function invalidateBodyContact(){bodyContactRevision++;}
const preparedBodywork=new WeakMap();
let primedBody=null,prepQueued=false;
function preparedPanel(mesh){
  let result=preparedBodywork.get(mesh);
  if(result?.source!==mesh.geometry){
    result={source:mesh.geometry,deformation:subdivide(mesh.geometry,compactRender?.32:.24,false)};
    preparedBodywork.set(mesh,result);
  }
  return result.deformation;
}
function prepareDamagedPanel(mesh){
  if(mesh.userData.crush)return;
  mesh.geometry=preparedPanel(mesh);
  mesh.userData.crush=Float32Array.from(mesh.geometry.attributes.position.array);
  preparedBodywork.delete(mesh);
}
function primeBodywork(){
  if(!vehMesh._realModel||primedBody===vehMesh)return;
  const next=bodyMeshes().find(mesh=>!mesh.userData.crush&&!preparedBodywork.has(mesh));
  if(next)preparedPanel(next);
  else{primedBody=vehMesh;shellPoints();}
}
function scheduleBodyworkPreparation(frameStart){
  if(!vehMesh._realModel||primedBody===vehMesh||prepQueued)return;
  if(typeof requestIdleCallback!=='function'){
    if(performance.now()-frameStart<5)primeBodywork();
    return;
  }
  prepQueued=true;
  requestIdleCallback(deadline=>{
    prepQueued=false;
    if(deadline.timeRemaining()>=5&&simTime-lastContactDetail>.18)primeBodywork();
  });
}
// La cola visual limita las mallas recalculadas por cuadro. El solver
// consulta la última geometría publicada y los cortes ya efectuados.
const DMG_MESHES_PER_FRAME=compactRender?1:2;
let _dmgQueue=[], _dmgQueueKey='';
const dentBounds=new THREE.Box3();
function meshDents(mesh,marks,toCar){
  if(!marks.length)return marks;
  const data=mesh.userData;
  if(!data.dentBounds){
    mesh.geometry.computeBoundingBox();
    data.dentBounds=mesh.geometry.boundingBox.clone();
  }
  dentBounds.copy(data.dentBounds).applyMatrix4(toCar);
  return marks.filter(({p,r})=>{
    const reach=r+1e-7,min=dentBounds.min,max=dentBounds.max;
    return p.x+reach>=min.x&&p.x-reach<=max.x&&p.y+reach>=min.y&&p.y-reach<=max.y&&p.z+reach>=min.z&&p.z-reach<=max.z;
  });
}
function shapeVertex(v,marks,frame){
  let ox=0,oy=0,oz=0;
  for(const d of marks){
    const dx=v.x-d.p.x,dy=v.y-d.p.y,dz=v.z-d.p.z;
    if(Math.abs(dx)>d.r||Math.abs(dy)>d.r||Math.abs(dz)>d.r)continue;
    const q2=(dx*dx+dy*dy+dz*dz)/(d.r*d.r);
    if(q2>=1)continue;
    // crumple: smooth falloff with position-based wrinkles (shared vertices move alike)
    const f=(1-q2)*d.depth*(0.9+0.14*Math.sin(v.x*7+d.seed)*Math.sin(v.y*9+v.z*6));
    ox+=d.d.x*f; oy+=d.d.y*f; oz+=d.d.z*f;
  }
  const o2=ox*ox+oy*oy+oz*oz, k=o2>0.36?0.6/Math.sqrt(o2):1; // metal cannot collapse forever
  if(!frame&&o2===0)return false;
  if(frame)warpFrame(v,frame);
  v.x+=ox*k; v.y+=oy*k; v.z+=oz*k;
  return true;
}
function updateDamageMesh(){
  const key=dentVersion+':'+vehMesh.grp.uuid+':'+!!vehMesh._realModel;
  if(key===_drawnDents)return;
  if(key!==_dmgQueueKey){ _dmgQueue=bodyMeshes(); _dmgQueueKey=key; }
  if(!_dmgQueue.length){ _drawnDents=key; return; }
  const grp=vehMesh.grp; grp.updateMatrixWorld(true);
  const toGrp=new THREE.Matrix4().copy(grp.matrixWorld).invert(), M=new THREE.Matrix4(), Mi=new THREE.Matrix4(), v=V3();
  let done=0;
  while(_dmgQueue.length&&done<DMG_MESHES_PER_FRAME){
    const m=_dmgQueue.shift(),data=m.userData;
    const fresh=!data.crush,cut=data.cut;
    M.multiplyMatrices(toGrp,m.matrixWorld);
    const marks=meshDents(m,dents,M);
    const active=!!(marks.length||frameState||cut?.size);
    if(fresh&&!active)continue;
    if(fresh)prepareDamagedPanel(m);
    const changed=active||data.damageActive;
    data.damageActive=active;data.damageVersion=dentVersion;
    if(!fresh&&!changed)continue;
    done++;
    const base=data.crush,pos=m.geometry.attributes.position,positions=pos.array;
    if(!active)positions.set(base);
    else{
      Mi.copy(M).invert();
      for(let tri=0;tri<positions.length;tri+=9){
        if(cut?.has(tri)){
          for(let j=tri;j<tri+9;j+=3){positions[j]=base[tri];positions[j+1]=base[tri+1];positions[j+2]=base[tri+2];}
          continue;
        }
        for(let j=tri;j<tri+9;j+=3){
          v.fromArray(base,j);
          if(marks.length||frameState){
            if(shapeVertex(v.applyMatrix4(M),marks,frameState))v.applyMatrix4(Mi);
            else v.fromArray(base,j);
          }
          v.toArray(positions,j);
        }
      }
    }
    pos.needsUpdate=true; damageNormals(m.geometry); m.geometry.computeBoundingSphere();
  }
  if(done)invalidateBodyContact();
  if(!_dmgQueue.length)_drawnDents=key;
}

/* ---- REAL BODY GEOMETRY: sphere vs the ACTUAL shell triangles ----
   WHY THE ROCK USED TO FLOAT (bug fixed in this round): the old
   top contact was a HEIGHTFIELD rasterized from the shell, and it
   was wrong in three independent ways:
   1) buildBodySurface walked the geometry's VERTEX ARRAY in
      consecutive triples (t, t+1, t+2) as if it were triangle
      soup — but the GLB body (and every BoxGeometry panel) is
      INDEXED: the real triangles live in the index buffer, so
      those triples were random vertex combinations. Rasterizing
      them painted phantom surface heights — up to roof height —
      over the hood, the windshield slope and the bed: an
      invisible, bumpy slab the rock rested on.
   2) Where the raster had holes (-Infinity: vertical walls,
      gaps between panels), the code silently fell back to the
      spec BOX top (y1 = bodyH+0.4+cabin ≈ 1.74 m in car space),
      a flat invisible ceiling well above the real panels.
   3) The height was sampled only under the body's CENTRE, so a
      large rock bridging roof edge and hood could never touch
      both: it hung from whichever sample the centre read.
   THE FIX: no box, no heightfield for body-vs-car contacts at
   all. The shell's REAL triangles (index buffer honoured, dent
   deformation applied by updateDamageMesh, detached parts cut
   out) are cached in vehMesh.grp space (= car-local space) in a
   flat Float32Array with per-triangle AABBs and an XZ bucket
   grid, rebuilt only when the shell changes (dentVersion /
   vehicle switch). A body is a sphere (Rc = 0.92·R, as before);
   its contact is the CLOSEST POINT ON THE CLOSEST REAL TRIANGLE
   — vertex, edge or face, whichever the stone actually reaches
   first — with the normal from that point to the centre and the
   penetration Rc − distance. The rock now grazes and rests on
   every vertex of the vehicle: hood, windshield slope, roof
   edges, fenders, the pickup bed floor and walls. A hard landing
   still dents through damageAt, and because the cache rebuilds
   on dentVersion, the dented panel is the surface the rock
   settles into. The only box left is a deep-inside fallback: if
   a centre somehow tunnels INSIDE the real mesh bounds farther
   than Rc from every panel, it exits through the nearest REAL
   face of the mesh's own bounding box (hullBox), never a spec
   slab. Both body-vs-car paths use this one query —
   bodyStrikeCar (moving body) and the bodies loop in
   collideWorld (car driving into a body) — so they can never
   disagree about where the surface is again. */
let _tris=null, _trisKey='';
function buildBodyTris(){
  const box=hullBox(); if(!box||!isFinite(box.min.x))return null;
  vehMesh.grp.updateMatrixWorld(true);
  const toGrp=new THREE.Matrix4().copy(vehMesh.grp.matrixWorld).invert(), M=new THREE.Matrix4();
  const meshes=bodyMeshes();
  let capacity=0;
  for(const m of meshes)capacity+=(m.geometry.index||m.geometry.attributes.position).count*3;
  const storage=new Float32Array(capacity);
  let write=0;
  for(const m of meshes){
    M.multiplyMatrices(toGrp,m.matrixWorld);
    const pos=m.geometry.attributes.position, idx=m.geometry.index, cut=m.userData.cut;
    const indices=idx?.array,count=idx?.count??pos.count,e=M.elements;
    const xyz=pos.itemSize===3&&!pos.isInterleavedBufferAttribute&&!pos.normalized&&!pos.isFloat16BufferAttribute?pos.array:null;
    for(let t=0;t<count;t+=3){
      const first=indices?indices[t]:t;
      if(cut?.has(first*3))continue;
      for(let j=t;j<t+3;j++){
        const i=indices?indices[j]:j,k=i*3;
        const x=xyz?xyz[k]:pos.getX(i),y=xyz?xyz[k+1]:pos.getY(i),z=xyz?xyz[k+2]:pos.getZ(i);
        storage[write++]=e[0]*x+e[4]*y+e[8]*z+e[12];
        storage[write++]=e[1]*x+e[5]*y+e[9]*z+e[13];
        storage[write++]=e[2]*x+e[6]*y+e[10]*z+e[14];
      }
    }
  }
  if(!write)return null;
  const v=write===capacity?storage:storage.subarray(0,write),n=write/9;
  // El chasis doblado puede sobresalir del volumen original.
  let hx0=Infinity,hy0=Infinity,hz0=Infinity,hx1=-Infinity,hy1=-Infinity,hz1=-Infinity;
  for(let i=0;i<v.length;i+=3){
    const x=v[i],y=v[i+1],z=v[i+2];
    hx0=Math.min(hx0,x);hy0=Math.min(hy0,y);hz0=Math.min(hz0,z);
    hx1=Math.max(hx1,x);hy1=Math.max(hy1,y);hz1=Math.max(hz1,z);
  }
  const bb=new Float32Array(n*6), cell=0.5;
  const gnx=Math.max(1,Math.ceil((hx1-hx0)/cell)), gnz=Math.max(1,Math.ceil((hz1-hz0)/cell));
  const grid=[]; for(let i=0;i<gnx*gnz;i++)grid.push([]);
  for(let t=0;t<n;t++){
    const o=t*9;
    const mnx=Math.min(v[o],v[o+3],v[o+6]), mxx=Math.max(v[o],v[o+3],v[o+6]);
    const mny=Math.min(v[o+1],v[o+4],v[o+7]), mxy=Math.max(v[o+1],v[o+4],v[o+7]);
    const mnz=Math.min(v[o+2],v[o+5],v[o+8]), mxz=Math.max(v[o+2],v[o+5],v[o+8]);
    bb[t*6]=mnx; bb[t*6+1]=mny; bb[t*6+2]=mnz; bb[t*6+3]=mxx; bb[t*6+4]=mxy; bb[t*6+5]=mxz;
    const ix0=clamp(Math.floor((mnx-hx0)/cell),0,gnx-1), ix1=clamp(Math.floor((mxx-hx0)/cell),0,gnx-1);
    const iz0=clamp(Math.floor((mnz-hz0)/cell),0,gnz-1), iz1=clamp(Math.floor((mxz-hz0)/cell),0,gnz-1);
    for(let iz=iz0;iz<=iz1;iz++)for(let ix=ix0;ix<=ix1;ix++)grid[iz*gnx+ix].push(t);
  }
  return {v,bb,n,cell,x0:hx0,z0:hz0,gnx,gnz,grid,stamp:new Int32Array(n),qid:0,hx0,hy0,hz0,hx1,hy1,hz1};
}
function bodyTris(){
  if(!vehMesh||!vehMesh.grp)return null;
  const key=bodyContactRevision+':'+vehMesh.grp.uuid+':'+!!vehMesh._realModel;
  if(_trisKey!==key){ _trisKey=key; _tris=buildBodyTris(); }
  return _tris;
}
/* ---- puntos de contacto de la carrocería real (se rehacen al abollar) ---- */
let _shell=null, _shellSrc=null;
function shellPoints(){
  const s=bodyTris(); if(!s)return null;
  if(s===_shellSrc)return _shell;
  const out=[], v=s.v, STEP=0.09;
  // Misma cuantización que el detector. Un byte por celda ocupable evita
  // fabricar claves de texto para muestras que coinciden en una misma cara.
  const unit=.065,x0=Math.round(s.hx0/unit)-1,y0=Math.round(s.hy0/unit)-1,z0=Math.round(s.hz0/unit)-1;
  const w=Math.round(s.hx1/unit)-x0+2,h=Math.round(s.hy1/unit)-y0+2,d=Math.round(s.hz1/unit)-z0+2;
  const size=w*h*d;
  const used=Number.isSafeInteger(size)&&size>0&&size<=1048576?new Uint8Array(size):null;
  let sparse;
  const push=(x,y,z)=>{
    const ix=Math.round(x/unit)-x0,iy=Math.round(y/unit)-y0,iz=Math.round(z/unit)-z0;
    if(used&&ix>=0&&ix<w&&iy>=0&&iy<h&&iz>=0&&iz<d){
      const k=(iz*h+iy)*w+ix;if(used[k])return;used[k]=1;
    }else{
      sparse??=new Set();
      const k=Math.round(x/unit)+','+Math.round(y/unit)+','+Math.round(z/unit);
      if(sparse.has(k))return;sparse.add(k);
    }
    out.push(x,y,z);
  };
  const edge2=(a,b)=>{
    const x=v[a]-v[b],y=v[a+1]-v[b+1],z=v[a+2]-v[b+2];
    return x*x+y*y+z*z;
  };
  for(let t=0;t<s.n;t++){
    const o=t*9;
    let steps=Math.sqrt(Math.max(edge2(o,o+3),edge2(o,o+6),edge2(o+3,o+6)))/STEP;
    if(Math.abs(steps-Math.round(steps))<1e-12){
      const edge=(a,b)=>Math.hypot(v[a]-v[b],v[a+1]-v[b+1],v[a+2]-v[b+2]);
      steps=Math.max(edge(o,o+3),edge(o,o+6),edge(o+3,o+6))/STEP;
    }
    const N=clamp(Math.ceil(steps),1,30);
    for(let i=0;i<=N;i++)for(let j=0;j<=N-i;j++){const a=i/N,b=j/N,c=1-a-b;
      push(v[o]*c+v[o+3]*a+v[o+6]*b, v[o+1]*c+v[o+4]*a+v[o+7]*b, v[o+2]*c+v[o+5]*a+v[o+8]*b);}
  }
  // Agrupar una vez al cambiar la chapa. Los cuerpos pequeños solo consultan
  // bandas cercanas; los desplazamientos de cada banda son contiguos en memoria.
  const cell=.48, nx=Math.max(1,Math.ceil((s.hx1-s.hx0)/cell)),nz=Math.max(1,Math.ceil((s.hz1-s.hz0)/cell));
  const bins=Array.from({length:nx*nz},()=>[]);
  for(let i=0;i<out.length;i+=3){
    const x=clamp(Math.floor((out[i]-s.hx0)/cell),0,nx-1),z=clamp(Math.floor((out[i+2]-s.hz0)/cell),0,nz-1);
    bins[z*nx+x].push(out[i],out[i+1],out[i+2]);
  }
  const offsets=new Uint32Array(bins.length+1);_shell=new Float32Array(out.length);
  for(let i=0;i<bins.length;i++){_shell.set(bins[i],offsets[i]);offsets[i+1]=offsets[i]+bins[i].length;}
  _shell.grid={cell,nx,nz,x:s.hx0,z:s.hz0,offsets};_shellSrc=s;return _shell;
}

/* Real engine photo for the engine bay: a CC0 photograph of a real
   engine bay (Toyota Pickup 3VZ-E — block, covers, hoses, cables,
   battery, reservoirs; Roach350, Wikimedia Commons, CC0) applied
   to the TOP face of the bay block that appears when the hood is
   torn off, so opening the hood line reveals a real engine.
   Loaded from the embedded copy like every other asset. */
let _engineTex=null;
function engineTopMat(){
  if(!_engineTex){
    _engineTex=texLoad('assets/textures/engine-bay.jpg');
    _engineTex.colorSpace=THREE.SRGBColorSpace;
  }
  return new THREE.MeshStandardMaterial({map:_engineTex,roughness:0.72,metalness:0.25});
}
/* Real underbody photo for the car's floor (Skoda Fabia underbody
   by Agravain, Wikimedia Commons, CC BY-SA 3.0, cropped): a thin plate
   fitted to the body shell's bounding box (same measurement
   detachPart uses), with the photo on its BOTTOM (-y) face — so
   flipping the car with the mouse grab shows a real floor pan,
   exhaust, shafts and axles instead of flat paint. The plate is
   visual only (physics untouched), is excluded from the paint
   systems via userData.underbody, and is (re)built by
   applyRealModel whenever a vehicle model is applied. */
let _underMat=null;
function underbodyMat(){
  if(!_underMat){
    const tex=texLoad('assets/textures/underbody.jpg');
    tex.colorSpace=THREE.SRGBColorSpace; trackSurfaceTexture(tex);
    _underMat=new THREE.MeshStandardMaterial({map:tex,roughness:0.8,metalness:0.3});
  }
  return _underMat;
}
function addUnderbodyPlate(){
  /* Reemplazada: la placa plana «con 4 ruedas» ya no existe. El piso del chasis lo modela
     buildChassis (05) a partir del casco real; acá solo se retiran placas viejas y se
     fuerza a reconstruir el chasis con el modelo recién aplicado. */
  if(!vehMesh||!vehMesh.grp)return;
  vehMesh.grp.children.filter(o=>o.userData.underbody).forEach(o=>vehMesh.grp.remove(o));
  vehMesh.box=null; vehMesh.chassisKey=null;
}
/* Cut the triangles of a region out of the body shell and throw them as one piece */
// Aproxima el volumen de la sección con cuatro bandas longitudinales.
// Las ruedas conservan una banda de contacto propia, sin rellenar el hueco
// que separa un neumático descubierto del piso del monoplaza.

/* Chassis dirt (restored pre-v21.5 system, with a more realistic
   splatter shader): the GLB body materials are cloned per mesh (the
   loader shares them with the wheels, which must NOT get splattered —
   wheels stain only through their own w.mud tint) and patched with
   onBeforeCompile so mud splatter darkens the LOW band of the body
   with a multi-octave fbm breakup: broad blotches, a mid layer, fine
   droplets and upward streaks thrown behind the wheels, and the
   dirtied area turns matte. Driven by shared uniforms fed here from
   the physics accumulation (car.bodyMud: hull contact + wheel spray
   in mud). In open water the visual level does NOT follow the linear
   physics rinse: it decays exponentially (dirt *= exp(-0.85*dt)) —
   the mud loosens and washes off gradually, never instantly. */
const DIRT_U={uDirt:{value:0},uDirtColor:{value:new THREE.Color(0x4a3826)}};
/* ---- Chassis scratches (rayones) ----
   El sistema v4 vive justo debajo («ARAÑAZOS DE LA PINTURA»):
   scrape() registra cada roce como un trazo en una DataTexture
   (SCRATCH_N=192) que el shader de carrocería (patchBodyDirt,
   fusionado con el de suciedad) pinta sobre la chapa real. */
/* ======== ARAÑAZOS DE LA PINTURA (general para cualquier superficie) ========
   scrape() recibe cada roce: punto, velocidad de deslizamiento, dureza del material,
   FILO del contacto (cara lisa 0.15 · arista 0.65 · punta 1) y fuerza. El trazo sigue
   el recorrido real sobre la chapa; se guarda en una textura que lee el shader.
   v4 (rayado realista):
   · Cada trazo guarda también la NORMAL de la chapa donde nació y si sus extremos son
     libres o empalman con el tramo vecino. El shader solo lo pinta en caras que miran
     igual y a ≤2,8 cm del plano del roce: se acabó el «sangrado» a paneles de atrás
     (manchas/triángulos blancos en pilares, bordes y caras internas).
   · Un roce es una BANDA, no 3 líneas: halo de barniz opaco/blanquecino, estrías finas
     paralelas al deslizamiento (ruido alargado, con antialias por distancia), borde
     irregular que respira a lo largo y, si es profundo, núcleo de imprimación → chapa
     desnuda con labio oscuro. Los tramos encadenados empalman sin cortes; solo los
     extremos libres se afinan.
   · El ancho sale del FILO: una pared lisa deja una banda ancha y suave, una arista de
     roca un surco angosto y profundo. Pasar de nuevo por el mismo lugar lo profundiza. */
const SCRATCH_N=192, SCR_TX=4;
const scrData=new Float32Array(SCRATCH_N*4*SCR_TX); // por trazo: [x,y,z,profundidad][dx,dy,dz,semiancho][nx,ny,nz,extremos][s0 del encadenado,semilla,-,-]
const scrTex=new THREE.DataTexture(scrData,SCR_TX,SCRATCH_N,THREE.RGBAFormat,THREE.FloatType);
scrTex.needsUpdate=true;
const SCR_U={uScr:{value:scrTex},uScrN:{value:0}};
let scrCursor=0, strokes=[];
const SCR_HARD={rock:1.0,metal:1.0,cement:0.9,asphalt:0.8,gravel:0.55,wood:0.5};
function clearScratches(){ scrData.fill(0); scrCursor=0; strokes=[]; SCR_U.uScrN.value=0; scrTex.needsUpdate=true; }
const _tri=new THREE.Triangle(), _cp=V3(), _sp=V3(), _sq=V3(), _scN=V3();
/* punto de la chapa real más cercano (coords del coche) y su normal; null si no hay chapa a <maxD */
function nearestPanel(p,maxD){
  const s=bodyTris(); if(!s)return null;
  const cx=v=>clamp(Math.floor((v-s.x0)/s.cell),0,s.gnx-1), cz=v=>clamp(Math.floor((v-s.z0)/s.cell),0,s.gnz-1);
  const id=++s.qid;
  let best=maxD*maxD, out=null;
  for(let iz=cz(p.z-maxD);iz<=cz(p.z+maxD);iz++)for(let ix=cx(p.x-maxD);ix<=cx(p.x+maxD);ix++)for(const t of s.grid[iz*s.gnx+ix]){
    if(s.stamp[t]===id)continue;s.stamp[t]=id;
    const o=t*6, b=s.bb;
    if(p.x<b[o]-maxD||p.x>b[o+3]+maxD||p.y<b[o+1]-maxD||p.y>b[o+4]+maxD||p.z<b[o+2]-maxD||p.z>b[o+5]+maxD)continue;
    _tri.a.fromArray(s.v,t*9); _tri.b.fromArray(s.v,t*9+3); _tri.c.fromArray(s.v,t*9+6);
    _tri.closestPointToPoint(p,_cp); const d=_cp.distanceToSquared(p);
    if(d<best){best=d; out=_sp.copy(_cp); _tri.getNormal(_scN);}
  }
  return out&&{p:out.clone(),n:_scN.clone()};
}
/* quita la deformación de las abolladuras: el rayón queda pegado a la chapa aunque se hunda después */
function toUndented(p){
  const o=V3();
  for(const d of dents){ const q=p.distanceTo(d.p)/d.r; if(q<1)o.addScaledVector(d.d,(1-q*q)*d.depth); }
  if(o.length()>0.6)o.setLength(0.6);
  return p.clone().sub(o);
}
function writeStroke(k){
  const i=k.i*4*SCR_TX, a=k.a, b=k.b;
  scrData[i]=a.x; scrData[i+1]=a.y; scrData[i+2]=a.z; scrData[i+3]=k.depth;
  scrData[i+4]=b.x-a.x; scrData[i+5]=b.y-a.y; scrData[i+6]=b.z-a.z; scrData[i+7]=k.width;
  scrData[i+8]=k.n.x; scrData[i+9]=k.n.y; scrData[i+10]=k.n.z; scrData[i+11]=k.caps;
  scrData[i+12]=k.s0; scrData[i+13]=k.seed; scrData[i+14]=0; scrData[i+15]=0;
  scrTex.needsUpdate=true;
}
function newStroke(src,a,b,depth,width,n,caps,seed,s0){
  // los tramos de un mismo roce comparten semilla y llevan su largo acumulado (s0): el ruido sigue continuo en los empalmes
  const k={src,i:scrCursor,a:a.clone(),b:b.clone(),depth,width,n:n.clone(),caps,seed:seed===undefined?Math.floor(Math.random()*256):seed,s0:s0||0,t:simTime};
  scrCursor=(scrCursor+1)%SCRATCH_N; SCR_U.uScrN.value=Math.min(SCRATCH_N,SCR_U.uScrN.value+1);
  strokes=strokes.filter(s=>s.i!==k.i&&simTime-s.t<0.2); strokes.push(k); writeStroke(k);
  return k;
}
/* local: punto en coords del coche; dirLocal: sentido del deslizamiento */
function scrape(src,local,dirLocal,slide,mat,sharp,force){
  const hard=SCR_HARD[mat];
  if(!damageOn||!hard||!vehMesh||!vehMesh.grp||slide<0.25)return;
  // una cara lisa solo marca si se aprieta y arrastra; una arista o punta marca casi siempre
  const press=clamp(force/2500,0,1), bite=hard*sharp*(0.35+0.65*press)*clamp(0.35+slide/4,0,1);
  if(bite<0.07)return;
  const hit=nearestPanel(local,0.35); if(!hit)return;
  if(typeof sfxScrape==='function')sfxScrape(slide,force); // raspado de metal elegido (10-sfx), con su propio enfriamiento
  const p=toUndented(hit.p), nrm=hit.n, depth=clamp(bite*1.25,0.15,1);
  // semiancho de la banda según el filo: pared lisa = banda ancha, punta de roca = surco fino
  const edge=clamp((sharp-0.15)/0.85,0,1), width=lerp(0.055,0.007,Math.pow(edge,0.7))*(0.7+0.5*press)*(0.8+0.4*depth);
  const dir=dirLocal.clone(); dir.addScaledVector(nrm,-dir.dot(nrm)); // el roce corre sobre la chapa
  if(dir.lengthSq()<1e-6)dir.copy(dirLocal); dir.normalize();
  let near=null, nd=0.3;
  for(const k of strokes){ if(k.src!==src||simTime-k.t>0.15)continue; const d=k.b.distanceTo(p);
    // un trazo solo continúa en el sentido del roce; otro punto de contacto abre su propio surco
    if(d<nd&&k.n.dot(nrm)>0.5&&(d<0.04||Math.abs(p.clone().sub(k.b).dot(dir))>d*0.8)){nd=d;near=k;} }
  if(!near){
    const t=dir.clone().multiplyScalar(clamp(slide*0.015,0.03,0.12));
    newStroke(src,p.clone().sub(t),p.clone().add(t),depth,width,nrm,3); return;
  }
  near.t=simTime; near.depth=Math.min(1,Math.max(near.depth,depth)+0.015); near.width=Math.max(near.width,width);
  if(nd<0.015){ writeStroke(near); return; }
  if(near.a.distanceTo(p)<=0.22){ near.b.copy(p); near.n.add(nrm).normalize(); writeStroke(near); }
  else { // encadena tramos cortos: sigue las curvas del panel y empalma sin corte
    near.caps&=1; writeStroke(near);
    newStroke(src,near.b.clone(),p,near.depth,near.width,nrm,2,near.seed,near.s0+near.a.distanceTo(near.b));
  }
}
const _scrQ=new THREE.Quaternion(), _scrW=V3(), _scrD=V3(), _gzP=V3();
const worldToCar=(w,out)=>out.copy(w).sub(car.pos).applyQuaternion(_scrQ.copy(car.quat).invert());
/* golpe seco contra material duro: deja una marca corta */
function addScratch(worldPoint,worldDir,speed,mat){
  const p=worldToCar(worldPoint,V3()), d=_scrD.copy(worldDir).applyQuaternion(_scrQ.copy(car.quat).invert());
  if(d.lengthSq()<0.04)d.set(0,0,-1);
  scrape('golpe'+Math.round(simTime*10),p,d,speed,mat,0.6,3000);
}
/* roce continuo en coords de mundo (muros, postes, árboles) */
function scrapeCheck(worldPt,worldVel,worldN,mat,sharp,src){
  if(!mat)return;
  const v=_scrW.copy(worldVel).addScaledVector(worldN,-worldVel.dot(worldN)), s=v.length();
  if(s<0.25)return;
  const d=v.clone().applyQuaternion(_scrQ.copy(car.quat).invert());
  scrape(src||mat,worldToCar(worldPt,V3()),d,s,mat,sharp===undefined?0.55:sharp,2500);
}

let _dirtVis=0, _dirtLastT=-1, _dirtCap=1;
const _dirtColTmp=new THREE.Color();
/* FUSIÓN v4 (build vivo): suciedad + arañazos v4 en UN onBeforeCompile.
   La base aportada traía patchBodyDirt solo con los arañazos (en la base
   los shaders realistas van recortados); aquí se conserva íntegro el
   shader de suciedad del build vivo y se le suma el sistema nuevo:
   trazos en DataTexture (texelFetch), posición desde aBase (la chapa sin
   abollar) vía uToVeh, y descarte aHide de la cara inferior plana del
   GLB, que reemplaza el piso del chasis integrado de 05. */
function patchBodyDirt(mat,vehFrame){
  mat.onBeforeCompile=sh=>{
    sh.uniforms.uDirt=DIRT_U.uDirt; sh.uniforms.uDirtColor=DIRT_U.uDirtColor;
    sh.uniforms.uScr=SCR_U.uScr; sh.uniforms.uScrN=SCR_U.uScrN; sh.uniforms.uToVeh=vehFrame;
    sh.vertexShader='attribute vec3 aBase;\nattribute float aHide;\nuniform mat4 uToVeh;\nvarying vec3 vScrP;\nvarying float vHide;\n'+
      sh.vertexShader
        .replace('#include <common>','#include <common>\nvarying vec3 vDirtPos;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvDirtPos=position;\nvScrP=(uToVeh*vec4(aBase,1.0)).xyz;\nvHide=aHide;');
    sh.fragmentShader=`uniform highp sampler2D uScr;
uniform int uScrN;
varying vec3 vScrP;
varying float vHide;
float sScuff=0.0, sCut=0.0, sDeep=0.0, sEdge=0.0;
float scrHash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float scrNoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(scrHash(i),scrHash(i+vec2(1,0)),f.x),mix(scrHash(i+vec2(0,1)),scrHash(i+vec2(1,1)),f.x),f.y); }
void scratches(){
  vec3 n=normalize(cross(dFdx(vScrP),dFdy(vScrP)));
  float px=length(fwidth(vScrP));
  float aa=clamp(1.0-px*260.0,0.0,1.0);                       // de lejos las estrías se promedian (sin aliasing)
  for(int i=0;i<uScrN;i++){
    vec4 A=texelFetch(uScr,ivec2(0,i),0); if(A.w<=0.0)continue;
    vec4 B=texelFetch(uScr,ivec2(1,i),0);
    float w=B.w; vec3 q=vScrP-A.xyz;
    float L=max(length(B.xyz),1e-4); vec3 d=B.xyz/L;
    float s=dot(q,d);
    if(s<-w-0.02||s>L+w+0.02)continue;
    vec3 off=q-d*clamp(s,0.0,L);
    float r=w*1.25+0.012; if(dot(off,off)>r*r+0.0009)continue;
    vec4 C=texelFetch(uScr,ivec2(2,i),0);
    vec3 N=C.xyz; if(dot(N,n)<0.45)continue;                   // solo caras que miran como la chapa rozada
    float h=dot(off,N); if(abs(h)>0.028)continue;              // y pegadas a ella: no atraviesa a paneles de atrás
    off-=N*h;
    vec3 side=normalize(cross(N,d)+vec3(1e-6));
    float u=dot(off,side);
    vec4 E=texelFetch(uScr,ivec2(3,i),0);
    float caps=C.w, seed=E.y;
    float tl=min(0.4*L+0.008,0.05+w);
    float ea=mod(caps,2.0)>0.5?smoothstep(-0.004,tl,s):step(-0.002,s);       // extremo libre: se afina
    ea*=caps>1.5?1.0-smoothstep(L-tl,L+0.004,s):step(s,L+0.002);              // empalme: continúa sin corte
    if(ea<=0.0)continue;
    float sw=s+E.x+seed*3.17;                                  // coordenada a lo largo de TODO el roce (continua entre tramos)
    u+=(scrNoise(vec2(sw*4.0,seed))-0.5)*w*0.5;                // la banda serpentea un poco
    float wr=w*(0.72+0.5*scrNoise(vec2(sw*16.0,seed+11.0)));   // borde irregular
    float au=abs(u);
    float band=1.0-smoothstep(wr*0.45,wr,au);
    if(band<=0.0)continue;
    float st=scrNoise(vec2(u*430.0+seed,sw*2.2))*0.65+scrNoise(vec2(u*1200.0,sw*6.0+seed))*0.35; // estrías a lo largo del roce
    float streak=mix(0.42,smoothstep(0.5,0.78,st),aa);
    float D=A.w;
    float core=wr*(0.12+0.5*D);
    float inCore=1.0-smoothstep(core*0.55,core,au);
    float scuff=band*ea*(0.45+0.55*streak)*(0.45+0.55*D);
    float cut=inCore*ea*smoothstep(0.3,0.62,D)*mix(0.55,1.0,streak);
    float lip=smoothstep(core*0.7,core,au)*(1.0-smoothstep(core,core*1.7,au))*smoothstep(0.55,0.9,D)*ea;
    sScuff=max(sScuff,scuff); sCut=max(sCut,cut); sDeep=max(sDeep,D*inCore); sEdge=max(sEdge,lip);
  }
}
`+sh.fragmentShader
      .replace('#include <common>',`#include <common>
uniform float uDirt; uniform vec3 uDirtColor; varying vec3 vDirtPos;
float dHash(vec2 g){ return fract(sin(dot(g,vec2(127.1,311.7)))*43758.5453); }
float dNoise(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(dHash(i),dHash(i+vec2(1.0,0.0)),f.x),mix(dHash(i+vec2(0.0,1.0)),dHash(i+vec2(1.0,1.0)),f.x),f.y); }
float dFbm(vec2 p){ float a=0.52, s=0.0; for(int o=0;o<5;o++){ s+=a*dNoise(p); p=p*2.13+vec2(17.3,9.1); a*=0.55; } return s; }
float dFbmHi(vec2 p){ float a=0.5, s=0.0; for(int o=0;o<6;o++){ s+=a*dNoise(p); p=p*2.17+vec2(9.2,23.7); a*=0.52; } return s; }
/* Crisp round droplets: one jittered dot per grid cell, with a
   derivative-based anti-aliased rim — defined edges at any zoom,
   no pixelated speckle. Two scales are layered in dirtAmtAt. */
float dDrops(vec2 p){
  vec2 cell=floor(p); vec2 f=fract(p);
  vec2 ctr=0.22+0.56*vec2(dHash(cell),dHash(cell+19.7));
  float r=0.09+0.17*dHash(cell+7.3);
  float dist=length(f-ctr);
  float w=fwidth(dist)+1e-4;
  return 1.0-smoothstep(r-w,r+w,dist);
}
float dirtThickAt(vec3 p){ return clamp(dFbm(p.xz*9.0+p.y*5.0)*0.7+dFbmHi(p.xz*31.0+p.y*19.0)*0.5,0.0,1.0); }
float dirtAmtAt(vec3 p){
  /* low band: sills, arches and lower doors (GLB local Y: ground ~0.1, roof ~1.6-2.0) */
  float low=1.0-smoothstep(0.30,0.95,p.y);
  float fbm=dFbm(p.xz*5.0+p.y*3.1);
  float edge=dFbmHi(p.xz*23.0+p.y*13.0);            /* fine erosion of the splat border */
  float base=fbm*0.80+edge*0.34;
  float w=fwidth(base)+1e-4;                        /* AA width: border stays sharp, never blocky */
  float splat=smoothstep(0.55-w,0.55+w,base);
  float speck=dDrops(p.xz*46.0+p.y*29.0)*0.85+dDrops(p.xz*120.0+p.y*83.0)*0.65; /* fine droplets, two scales */
  float streak=pow(dFbm(vec2((p.x+p.z)*26.0,p.y*2.6)),1.6)*0.55; /* streaks thrown upward, sharpened */
  float amt=uDirt*low*clamp(splat*1.3+speck*(0.30+0.70*splat)+streak*splat,0.0,1.0);
  return clamp(amt,0.0,0.9);
}`)
      .replace('void main() {','void main() {\n  if(vHide>0.5)discard; // cara inferior plana del GLB: la reemplaza el piso del chasis (05)')
      .replace('#include <color_fragment>',`#include <color_fragment>
// El color y la rugosidad consumen la misma muestra de suciedad.
float dAmt=0.0, dirtThickness=0.0;
if(uDirt>0.0){
  dAmt=dirtAmtAt(vDirtPos);
  dirtThickness=dirtThickAt(vDirtPos);
  float dThick=dirtThickness*dAmt;         /* thick heart vs thin dry rim */
  vec3 dirtCol=mix(uDirtColor*1.22,uDirtColor*0.66,dThick);
  diffuseColor.rgb=mix(diffuseColor.rgb,dirtCol,dAmt); }
if(uScrN>0)scratches();
if(sScuff+sCut>0.0){
  vec3 base=diffuseColor.rgb;
  float lum=dot(base,vec3(0.299,0.587,0.114));
  vec3 hazed=mix(base,vec3(0.40+0.45*lum),0.78);             // barniz rayado: opaco, blanquecino, sin color (se ve claro aun sobre pintura oscura)
  vec3 c=mix(base,hazed,clamp(sScuff,0.0,1.0)*0.88);
  vec3 primer=vec3(0.42,0.43,0.42), metal=vec3(0.78,0.79,0.81);
  c=mix(c,mix(primer,metal,smoothstep(0.55,0.85,sDeep)),sCut); // profundo: imprimación → chapa desnuda
  c*=1.0-0.5*sEdge;                                           // labio oscuro del surco
  diffuseColor.rgb=c;
}`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
roughnessFactor=mix(roughnessFactor,mix(0.86,1.0,dirtThickness),dAmt);
roughnessFactor=mix(mix(roughnessFactor,0.92,sScuff*(1.0-sCut)),0.3,sCut*smoothstep(0.55,0.85,sDeep));`)
      .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\nmetalnessFactor*=1.0-max(sScuff,sCut);'); // sin mapa de entorno el metal se vería negro
  };
  // El programa GLSL se comparte. Three.js crea los uniformes para cada
  // material antes de consultar la caché global; cada panel conserva uToVeh.
  mat.customProgramCacheKey=()=>'body-dirt-scratch-v7';
  mat.needsUpdate=true;
}

const _scrM=new THREE.Matrix4();
function updateBodyMud(){
  const now=performance.now()/1000;
  const dt=_dirtLastT<0?0.016:Math.min(0.1,now-_dirtLastT); _dirtLastT=now;
  const inMudNow=car.wheels.some(w=>w.contact&&w.terrain&&isMudZone(w.terrain.zone));
  if(inMudNow)_dirtCap=1;
  const target=Math.min(clamp(car.bodyMud||0,0,1),_dirtCap);
  if(car._anyWater){
    _dirtVis*=Math.exp(-0.85*dt); // exponential wash in water: gradual, never instant
    _dirtCap=_dirtVis; // what the water washed off does not come back on exit
  } else {
    _dirtVis+=(target-_dirtVis)*(1-Math.exp(-2.5*dt));
    if(target===0)_dirtVis*=Math.exp(-1.2*dt); // repair/reset: fade out
  }
  // dirt colour follows the mud zone the wheels are actually in
  for(const w of car.wheels){
    if(w.contact&&w.terrain&&isMudZone(w.terrain.zone)){
      _dirtColTmp.setHex(w.terrain.color);
      DIRT_U.uDirtColor.value.lerp(_dirtColTmp,1-Math.exp(-0.8*dt));
      break;
    }
  }
  DIRT_U.uDirt.value=_dirtVis;
  for(const m of bodyMeshes()){
    if(!m.geometry.attributes.aBase)m.geometry.setAttribute('aBase',new THREE.BufferAttribute(Float32Array.from(m.userData.crush||m.geometry.attributes.position.array),3));
    if(m.userData._dirtPatched)continue;
    m.userData._dirtPatched=true;
    /* Per-mesh frame into body (grp) space for the scratch shader:
       grpWorld^-1 · meshWorld — pose-invariant, since both move
       rigidly with the same hierarchy. */
    vehMesh.grp.updateMatrixWorld(true);
    const frame={value:new THREE.Matrix4().multiplyMatrices(_scrM.copy(vehMesh.grp.matrixWorld).invert(),m.matrixWorld)};
    const own=x=>{const c=x.clone(); patchBodyDirt(c,frame); return c;};
    m.material=Array.isArray(m.material)?m.material.map(own):own(m.material);
  }
}
