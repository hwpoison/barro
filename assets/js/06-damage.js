/* ======== 06 · DAMAGE — colisiones, daño mecánico, deformación de carrocería y señalización ======== */
'use strict';
/* ======== COLLISIONS AND DAMAGE ========
   FÍSICA ACTUAL: ver «MOTOR DE CUERPO RÍGIDO UNIFICADO» más abajo (reemplaza a los antiguos
   bodyStrikeCar/collideBodies; las notas de cabecera que los citan quedaron históricas). */
const hp={frente:100,atras:100,izquierda:100,derecha:100,techo:100,bajos:100};
const HP_NAMES={frente:'Frente',atras:'Atrás',izquierda:'Izquierda',derecha:'Derecha',techo:'Techo',bajos:'Bajos'};
const dents=[]; let dentVersion=0, damageOn=true, simTime=0, lastHit=-9, lastConeTap=-9;
const hpf=k=>hp[k]/100;
/* ======== MOTOR MUERTO POR DAÑO (car.engineDead) ========
   El motor vive en el FRENTE (su foto aparece al volar el capó) y
   la potencia ya escala con hpf('frente') en 11-physics. Con daño
   severo el motor MUERE y no vuelve a arrancar hasta reparar:
   muere cuando la integridad GLOBAL (media de las 6 zonas) cae a
   ≤40% — el coche está destrozado por todas partes — o cuando el
   frente solo cae a ≤8% (vano motor destruido) aunque el resto
   aguante. Es un estado con pestillo: hp solo baja, así que una
   vez muerto ningún golpe lo «arregla»; solo repairVehicle()
   (🔧 Reparar, que también llama resetCar) lo revive. Mientras
   tanto: par motor = 0 (11-physics), las rpm caen a 0, el loop de
   audio se apaga con su sonido de motor muriendo (10-audio), el
   aviso de daños y la telemetría dicen MOTOR MUERTO, y sale humo
   denso del vano. El coche sigue siendo un cuerpo: rueda, lo
   empujan, lo arrastran y se lo puede agarrar con el mouse —
   simplemente no se mueve por sus propios medios. Con el daño
   desactivado (damageOn=false) nunca muere. */
const ENGINE_DEAD_AVG=40, ENGINE_DEAD_FRONT=8;
function damageGlobalHp(){ let s=0; for(const k in hp)s+=hp[k]; return s/6; }
function checkEngineDeath(){
  if(car.engineDead||!damageOn)return;
  const sump=sumpSpec();
  if(damageGlobalHp()>ENGINE_DEAD_AVG&&hp[engineZone()]>ENGINE_DEAD_FRONT&&!(car.oilLeak&&car.oilLitres<=0))return;
  car.engineDead=true;
  if(typeof playEngineDying==='function')playEngineDying();
  if(typeof spawnSmoke==='function'){ // bocanada de humo oscuro del vano motor al morir
    const w=_dmgP.set(0,0.5,engineZ()).applyQuaternion(car.quat).add(car.pos);
    for(let k=0;k<9;k++)spawnSmoke(w.x+(Math.random()-0.5)*0.4,w.y,w.z+(Math.random()-0.5)*0.4,(Math.random()-0.5)*0.8,1.1+Math.random()*0.8,(Math.random()-0.5)*0.8,true);
  }
}
// Propiedades efectivas de conjuntos del juego (no fichas de homologación).
// Módulo y tensión en Pa; endurecimiento y deformación de fallo, adimensionales.
const shellMaterials={
  steel:{modulus:200e9,yieldStress:250e6,hardening:.18,failureStrain:.24},
  alloy:{modulus:70e9,yieldStress:175e6,hardening:.12,failureStrain:.16},
  laminate:{modulus:85e9,yieldStress:320e6,hardening:.04,failureStrain:.055}
};
const contactModulus={wood:9e9,metal:200e9,cement:32e9,rock:48e9,rubber:.04e9};
const PANEL_YIELD={techo:3,frente:7,atras:6,izquierda:4,derecha:4,bajos:10};
function shellMaterial(zone){
  const body=spec.structure;
  const m=body?.zones?.[zone]??(zone==='frame'?body?.frame:body?.skin);
  return typeof m==='object'&&m?m:shellMaterials[m]||shellMaterials.steel;
}
function panelYield(z){
  // Sección eficaz que transmite carga al plegarse la chapa.
  const gauge=spec.structure?.gauge??.001;
  return shellMaterial(z).yieldStress*gauge*spec.wid*.085*(spec.damageProfile?.yield?.[z]??PANEL_YIELD[z])/5;
}
function impactShare(zone,modulus){
  // Dos resortes en serie soportan la misma fuerza; el más flexible absorbe
  // más trabajo. La chapa plegada es más flexible que un bloque macizo.
  const skin=shellMaterial(zone),span=spec.structure?.panelSpan??spec.wid*.22;
  const k=skin.modulus*Math.sqrt((spec.structure?.gauge??.001)/span);
  return modulus/(modulus+k);
}
function impactModulus(mat,body){
  return body?.stone?.modulus??body?.impactModulus??contactModulus[mat]??(mat==null&&body?contactModulus.rubber:contactModulus.cement);
}
function crushResponse(zone,work,modulus){
  const mat=shellMaterial(zone),force=panelYield(zone);
  const span=spec.structure?.panelSpan??spec.wid*.22;
  const share=impactShare(zone,modulus);
  const elastic=span*mat.yieldStress/mat.modulus;
  const plastic=Math.max(0,work*share-.5*force*elastic);
  // Integral de F(x)=Fy*(1+h*x/span), invertida sin restas inestables.
  const travel=plastic/force;
  return 2*travel/(1+Math.sqrt(1+2*mat.hardening*travel/span));
}
function frameFailure(){
  const m=shellMaterial('frame');
  return spec.damageProfile?.frameBreak??(m.failureStrain*spec.wheelbase/(spec.structure?.railHeight??.18));
}
function zoneOf(local,dirLocal){
  const hw=spec.wid/2, hl=spec.len/2;
  return local.y>0.55&&dirLocal.y<-0.5?'techo':local.y<-0.15&&Math.abs(dirLocal.y)>0.6?'bajos':
    Math.abs(local.z)/hl>=Math.abs(local.x)/hw*0.9?(local.z<0?'frente':'atras'):(local.x<0?'izquierda':'derecha');
}
/* Añade o profundiza una abolladura. */
function existingDent(local,dir){return dents.find(d=>d.p.distanceToSquared(local)<(d.r*.45)**2&&d.d.dot(dir)>.7);}
function addDent(local,dir,depth,r,limit,near){
  if(near){ if(near.depth>=limit)return false; near.depth=Math.min(limit,near.depth+depth); near.r=Math.max(near.r,r); }
  else{ dents.push({p:local.clone(),d:dir.clone().normalize(),depth:Math.min(depth,limit),r,seed:Math.random()*100}); if(dents.length>40)dents.shift(); }
  dentVersion++; return true;
}
// Límites normalizados a la caja de la carrocería en pose de reposo.
// Un modelo puede declarar sus propios anclajes en spec.damageProfile.mounts.
const partMounts=[
  {part:'bumperF',zone:'frente',limit:50,max:[1,0.38,0.07],massFraction:0.008},
  {part:'hood',zone:'frente',limit:20,min:[0,0.36,0.028],max:[1,0.68,0.30],up:0.75,massFraction:0.012},
  {part:'bumperR',zone:'atras',limit:50,min:[0,0,0.93],max:[1,0.38,1],massFraction:0.008},
  {part:'rearPanel',label:'panel trasero',zone:'atras',limit:16,min:[0.08,0.38,0.92],max:[0.92,0.79,1],massFraction:0.013}
];
// Dos fijaciones por defecto, o posiciones normalizadas declaradas por el modelo.
// Los estados son inmutables para que dos capturas sanas compartan memoria.
let mountHealth={};
function pinLocal(m,i){
  const v=m.pins?.[i];
  if(v)return V3(v[0]*spec.wid,v[1]*spec.bodyH,v[2]*spec.len);
  return V3((i?1:-1)*spec.wid*0.36,m.part==='hood'?spec.bodyH*0.45:0,(m.zone==='frente'?-1:1)*spec.len*(m.part==='hood'?0.33:0.46));
}
function hitMounts(zone,local,depth){
  for(const m of vehicleMounts()){
    if(m.zone!==zone)continue;
    const before=mountHealth[m.part]||[1,1],next=before.slice();
    for(let i=0;i<2;i++){
      const dist=pinLocal(m,i).distanceTo(local)/Math.max(spec.wid*0.65,0.2);
      next[i]=Math.max(0,before[i]-depth*185/Math.max(1,100-m.limit)/(1+dist*dist));
    }
    mountHealth={...mountHealth,[m.part]:next};
    if(Math.min(...next)>0)continue;
    if(!partsLost[m.part]&&!pendingParts.includes(m.part))pendingParts.push(m.part);
    else if(Math.max(...next)===0){
      const body=debris.find(o=>o.pin?.part===m.part);if(body)body.pin=null;
    }
  }
}
function attachSurvivingPin(body,name,center){
  const health=mountHealth[name];
  if(!health||Math.max(...health)<=0)return;
  const mount=vehicleMounts().find(m=>m.part===name);
  const anchor=pinLocal(mount,health[0]>health[1]?0:1);
  body.pin={part:name,anchor,local:anchor.clone().sub(center)};
}
const pinAxes=[V3(1,0,0),V3(0,1,0),V3(0,0,1)];
function solvePin(d,dt){
  const pin=d.o.pin;if(!pin)return;
  const target=pin.anchor.clone().applyQuaternion(car.quat).add(car.pos);
  const actual=pin.local.clone().applyQuaternion(d.q).add(d.o.mesh.position);
  const c={a:d,b:carDyn,ra:actual.clone().sub(d.x),rb:target.clone().sub(carDyn.x)};
  const error=actual.sub(target);
  for(const n of pinAxes){
    const k=d.im+carDyn.im+angTerm(d,c.ra,n)+angTerm(carDyn,c.rb,n);
    const j=-(relVel(c,_rv).dot(n)+clamp(error.dot(n)*0.15/dt,-2,2))/k;
    _P.copy(n).multiplyScalar(j);
    impulse(d,c.ra,_P,1,d.v,d.w);impulse(carDyn,c.rb,_P,-1,car.vel,car.angVel);
  }
}

function vehicleMounts(){return spec.damageProfile?.mounts??partMounts;}
const defaultSump={zone:'frente',x:0,y:-0.14,z:-0.29,capacity:5,limit:48};
function sumpSpec(){return spec.damageProfile?.sump===false?null:(spec.damageProfile?.sump??defaultSump);}
// Viga longitudinal entre los ejes: la flexión plástica crece con el trabajo
// absorbido y el brazo de palanca. En los extremos domina la chapa local.
let frameState=null;
function frameLoad(local,dir,work){
  if(frameState?.split||work<=0)return;
  const span=spec.wheelbase, u=local.z/span+0.5;
  if(u<=0||u>=1)return;
  const transverse=Math.hypot(dir.x,dir.y);
  const m=shellMaterial('frame'),h=spec.structure?.railHeight??.18;
  // Momento plástico de los dos largueros (o sección equivalente del monocasco).
  const moment=m.yieldStress*(spec.structure?.railWall??.003)*h*h;
  const load=work*4*u*(1-u)*transverse/(moment*(spec.damageProfile?.frameStrength??1));
  if(load<0.035)return;
  chassisPoints(); // conservar el perfil en reposo antes de cambiar los vértices
  const old=frameState;
  // En una zona de flexión de longitud 2a, la deformación de la fibra
  // exterior es aproximadamente (h/2)*curvatura. Limitar la resultante
  // evita duplicar la flexión cuando un golpe llega en diagonal.
  const a=h;
  const maxSlope=2*a*m.failureStrain/h;
  const dx=(old?.x||0)+dir.x/transverse*load*.5;
  const dy=(old?.y||0)+dir.y/transverse*load*.5;
  const factor=Math.min(1,maxSlope/Math.max(1e-12,Math.hypot(dx,dy)));
  // El trabajo que supera la capacidad de doblarse sigue contando para
  // el fallo de la sección aunque ya no aumente la pendiente visible.
  frameState={z:old?.z??local.z,x:dx*factor,y:dy*factor,
    halfZone:a,strain:(old?.strain||0)+load,split:false};
  dentVersion++;
  for(const w of car.wheels)setCorner(w,w.corner||healthyCorner);
}
function warpFrame(p,f=frameState){
  if(!f)return p;
  if(f.seam){
    // Reunir las dos orillas en la misma costura; la caída suave conserva
    // la longitud fuera de la franja de triángulos que atraviesan el corte.
    const dz=p.z-f.z,band=.24,t=Math.max(0,Math.min(1,(Math.abs(dz)-band)/band));
    const edge=f.z+.025*Math.sin(5*p.y+2*p.x);
    p.z+=(edge-p.z)*(1-t*t*(3-2*t));
  }
  // Los ejes delimitan el tramo que flexiona. Tanto el desplazamiento
  // como su pendiente llegan a cero en ambos apoyos.
  const half=spec.wheelbase*.5, dz=p.z-f.z;
  const shortest=half-Math.abs(f.z);
  if(shortest<=0||Math.abs(p.z)>=half)return p;
  const sideSpan=half-(dz>=0?f.z:-f.z);
  const t=Math.abs(dz)/sideSpan;
  const rail=spec.structure?.railHeight??.18;
  const amplitude=Math.min(shortest/1.5,rail*1.5);
  const offset=amplitude*(1-t)*(1-t)*(1+2*t);
  p.x+=f.x*offset;p.y+=f.y*offset;
  return p;
}
function rearGone(z){return frameState?.split&&z>frameState.z;}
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

// La geometría final continúa disponible para el detector de contactos.
// El dibujo recorre desde la forma visible en el instante del nuevo golpe.
let crushMotion=null,releaseDue=null,lastContactDetail=-Infinity;
function crushFraction(time,motion=crushMotion){
  if(!motion)return 1;
  const u=clamp((time-motion.time)/motion.duration,0,1);
  return u*u*(3-2*u);
}
function beginCrush(depth){
  const old=crushMotion,f=crushFraction(simTime),previous=old?.marks||[];
  const marks=dents.map(d=>{
    const b=f<1?previous.find(p=>p.seed===d.seed):null;
    return {...d,depth:f<1?lerp(b?.depth||0,d.depth,f):d.depth,r:b?lerp(b.r,d.r,f):d.r};
  });
  let frame=frameState;
  if(frame&&f<1)frame={...frame,x:lerp(old.frame?.x||0,frame.x,f),y:lerp(old.frame?.y||0,frame.y,f)};
  const wheels=car.wheels.map((w,i)=>f<1?old.wheels[i].clone().lerp(w.local,f):w.local.clone());
  return {time:simTime,duration:clamp(0.045+0.045*depth,0.05,0.105),marks,frame,wheels};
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

function panelStroke(zone,local,span,mat){
  const skin=span*Math.sqrt(mat.failureStrain)*1.8;
  // Un golpe alto dispone también del recorrido de aplastamiento de la cabina.
  // El límite coincide con el desplazamiento máximo de shapeVertex.
  return zone==='techo'?Math.min(.6,skin+Math.max(0,local.y-spec.bodyH)*.5):skin;
}
function yieldPanel(zone,local,dir,depth){
  const mat=shellMaterial(zone),span=spec.structure?.panelSpan??spec.wid*.22;
  // Tras agotarse el recorrido local, el trabajo restante carga los anclajes y el bastidor.
  const fold=panelStroke(zone,local,span,mat);
  const near=zone==='bajos'?null:existingDent(local,dir);
  const remaining=Math.max(0,fold-(near?.depth||0));
  const localDepth=Math.min(depth,remaining),excess=depth-localDepth;
  const frameWork=excess*panelYield(zone)*(1+mat.hardening*(localDepth+.5*excess)/span);
  const visualStart=beginCrush(depth),version=dentVersion;
  hp[zone]=Math.max(0,hp[zone]-Math.min(1,(localDepth*.40+excess)/fold)*100);
  if(zone!=='bajos')addDent(local,dir,localDepth,clamp(span+Math.sqrt(localDepth*span),.16,spec.wid*.72),fold,near);
  frameLoad(local,dir,frameWork);
  loadFrame(local,dir,frameWork/panelYield(zone));
  hitMounts(zone,local,depth);
  if(dentVersion!==version){
    crushMotion=visualStart;
    if(releaseDue===null&&(pendingParts.length||frameState&&!frameState.split&&frameState.strain>=frameFailure()))
      releaseDue=simTime+visualStart.duration;
  }
  const sump=sumpSpec();
  if(sump&&(zone===sump.zone||zone==='bajos')&&hp[zone]<sump.limit){
    // Un golpe bajo lejos del cárter puede dañar el piso sin perforar el depósito.
    const dx=local.x/spec.wid-sump.x,dz=local.z/spec.len-sump.z;
    if(dx*dx+dz*dz<0.15)car.oilLeak=Math.max(car.oilLeak||0,(sump.limit-hp[zone])/sump.limit*0.16);
  }
  checkEngineDeath();
}
function damageAt(local,dirLocal,speed,mat,otherMass,contactEnergy,body){
  // local: punto en ejes del coche; dirLocal: hacia dónde se empuja la chapa; otherMass: omitido = inamovible
  if(!damageOn||speed<1.6)return;
  const m=vehicleMass(), mu=otherMass?m*otherMass/(m+otherMass):m;
  const zone=zoneOf(local,dirLocal);
  const energy=contactEnergy??(0.5*mu*speed*speed);
  const modulus=impactModulus(mat,body);
  const depth=crushResponse(zone,energy,modulus);
  if(depth<0.012)return;
  if(simTime-lastHit<0.18&&_dmgLast.distanceTo(local)<0.5)return;
  lastHit=simTime; _dmgLast.copy(local);
  yieldPanel(zone,local,dirLocal,depth);
  /* El sonido sigue al material que golpea: si es una ROCA, su
     propio one-shot de piedra ya suena por el pase de contactos
     del solver (rockImpactSounds, con la misma velocidad de
     acercamiento), así que aquí NO va el impacto genérico por
     niveles — disparar los dos metía el «clank» metálico anterior
     (la sartén / el golpe de metal) en el medio del golpe de
     piedra, el sonido a tubo de metal que reportó el usuario. */
  if(mat==='wood'&&!otherMass)playWoodContact(speed,m);
  else if(mat!=='rock'&&mat!=='wood')playImpactSound(speed);
  mechanicalHit(local,Math.sqrt(2*energy*impactShare(zone,modulus)/m),dirLocal,mat);
  const w=_dmgP.copy(local).applyQuaternion(car.quat).add(car.pos);
  if(mat)addScratch(w,car.vel,speed,mat);
  for(let k=0;k<Math.min(26,depth*80);k++)spawnParticle(w.x,w.y,w.z,(Math.random()-0.5)*4+car.vel.x*0.3,Math.random()*3.5,(Math.random()-0.5)*4+car.vel.z*0.3,
    k%3?0xffc45a:0x9aa0a6,0.3+Math.random()*0.5,9);
}
const _dmgLast=V3();
const _dmgP=V3(), _cL=V3(), _cN=V3(), _cP=V3(), _cR=V3(), _cV=V3(), _cA=V3(), _cB=V3(), _cC=V3(), _cQ=new THREE.Quaternion();
function invInertia(v){ // world vector -> I^-1 v
  return carInvI(v);
}
/* Rigid impulse at a body point. pL: local point, n: world normal pushing the car, pen: overlap */
function hitResponse(pL,n,pen,mat,sharp){
  _cR.copy(pL).applyQuaternion(car.quat);
  pointVelocity(_cV,_cR);
  const vn=_cV.dot(n);
  scrapeCheck(_gzP.copy(car.pos).add(_cR),_cV,n,mat,sharp); // a graze along the surface scratches even with no normal impact
  car.pos.addScaledVector(n,Math.min(pen,0.08));
  if(vn>=0)return;
  car.asleep=false; car.restT=0;
  _cR.sub(centerOffset());
  _cA.copy(_cR).cross(n); invInertia(_cA); _cA.cross(_cR);
  const j=-vn*1.12/(1/vehicleMass()+Math.max(0,n.dot(_cA)));
  car.vel.addScaledVector(n,j/vehicleMass());
  car.angVel.add(invInertia(_cB.copy(_cR).cross(_cA.copy(n).multiplyScalar(j))).multiplyScalar(0.8));
  _cV.addScaledVector(n,-vn); // sliding friction along the surface
  car.vel.addScaledVector(_cV,-Math.min(0.12,0.3*j/vehicleMass()/(_cV.length()+0.1)));
  damageAt(pL,_cN.copy(n).applyQuaternion(_cQ.copy(car.quat).invert()),-vn,mat,undefined,0.5*j*(-vn)*(1-0.12));
}
/* ======== MOTOR DE CUERPO RÍGIDO UNIFICADO ========
   Un solo solver para todo (vehículo, rocas, conos, señales, piezas sueltas, suelo,
   muros), a 240 Hz dentro del paso físico del coche:
     · forma real: casco convexo de cada cuerpo (no esferas);
     · impulsos secuenciales con warm-start, fricción de Coulomb y corrección de
       penetración separada (no inyecta energía);
     · el coche toca los cuerpos con puntos muestreados de su carrocería real;
     · daño por energía de impacto y aplastamiento por peso sostenido. */
const ROCK_DENSITY=2700;
// Parámetros de juego. La densidad fija la masa; el trabajo de rotura se
// escala con la superficie de la nueva grieta, no con la masa del vehículo.
const STONES={
  sandstone:{modulus:12e9,density:2250,toughness:10500,friction:0.85,bounce:0.08,tint:0xc69767},
  limestone:{modulus:34e9,density:2500,toughness:21500,friction:0.74,bounce:0.13,tint:0xd6ceae},
  granite:{modulus:65e9,density:2700,toughness:45000,friction:0.69,bounce:0.19,tint:0xb2afba}
};
const stoneTypes=Object.values(STONES);
function tintStone(mesh,stone){
  const col=new THREE.Color(stone.tint), pos=mesh.geometry.attributes.position;
  const colors=new Float32Array(pos.count*3);
  for(let i=0;i<pos.count;i++)col.toArray(colors,i*3);
  mesh.geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  mesh.material.vertexColors=true;
}
// Ordena las caras convexas y descompone el sólido en tetraedros para
// obtener volumen y centro de masas reales, también en trozos asimétricos.
function stonePoly(points){
  const sh=makeShape(points), triangles=[],centroid=V3();
  let volume=0;
  for(let i=0;i<sh.faces.length;i++){
    const face=sh.faces[i],center=V3(),n=sh.planes[i].n;
    for(const p of face)center.add(p);
    center.divideScalar(face.length);
    const u=face[0].clone().sub(center).normalize(),v=n.clone().cross(u);
    const ring=face.map(p=>{const d=p.clone().sub(center);return {p,a:Math.atan2(d.dot(v),d.dot(u))};}).sort((a,b)=>a.a-b.a);
    for(let j=1;j<ring.length-1;j++){
      const a=ring[0].p,b=ring[j].p,c=ring[j+1].p;
      const vol=a.dot(b.clone().cross(c))/6;
      volume+=vol;centroid.addScaledVector(a.clone().add(b).add(c),vol/4);
      triangles.push(a,b,c);
    }
  }
  if(volume<1e-6)return null;
  centroid.divideScalar(volume);
  return {volume,centroid,triangles};
}
function stoneFragmentGeometry(poly){
  const positions=[],uv=[];
  for(let i=0;i<poly.triangles.length;i+=3){
    const [a,b,c]=poly.triangles.slice(i,i+3);
    const normal=b.clone().sub(a).cross(c.clone().sub(a));
    const ax=Math.abs(normal.x),ay=Math.abs(normal.y),az=Math.abs(normal.z);
    for(const p of [a,b,c]){
      positions.push(p.x-poly.centroid.x,p.y-poly.centroid.y,p.z-poly.centroid.z);
      uv.push(ax>=ay&&ax>=az?p.z:p.x,ay>=ax&&ay>=az?p.z:p.y);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();g.computeBoundingSphere();
  return g;
}
function splitStone(o,point,normal){
  const sh=bodyShape(o),inv=o.mesh.quaternion.clone().invert();
  const local=point.clone().sub(o.mesh.position).applyQuaternion(inv);
  const axis=normal.clone().applyQuaternion(inv).normalize();
  // El impacto descentrado inclina la grieta. Se limita el desplazamiento
  // del plano para evitar esquirlas numéricamente degeneradas.
  const tangent=local.clone().addScaledVector(axis,-local.dot(axis));
  axis.addScaledVector(tangent,0.85/o.R).normalize();
  const offset=clamp(local.dot(axis)*0.28,-o.R*0.26,o.R*0.26);
  const halves=[[],[]];
  for(const v of sh.V){const h=axis.dot(v)-offset;
    if(h<=1e-6)halves[0].push(v);if(h>=-1e-6)halves[1].push(v);}
  for(const [a,b] of sh.edges){
    const da=axis.dot(a)-offset,db=axis.dot(b)-offset;
    if(da*db>=0)continue;
    const p=a.clone().lerp(b,da/(da-db));halves[0].push(p);halves[1].push(p);
  }
  const polys=halves.map(stonePoly);
  if(polys.some(p=>!p))return false;
  const total=polys[0].volume+polys[1].volume;
  if(polys.some(p=>p.volume<total*0.055))return false;
  // El padre sale después de resolver el impacto. Cada centro hereda v + ω×r;
  // no se añade un impulso explosivo al crear los dos cuerpos.
  const mean=V3();
  for(const p of polys)mean.addScaledVector(p.centroid,p.volume/total);
  for(const p of polys){
    const mesh=new THREE.Mesh(stoneFragmentGeometry(p),o.mesh.material);
    const r=p.centroid.clone().sub(mean).applyQuaternion(o.mesh.quaternion);
    mesh.position.copy(o.mesh.position).add(r);mesh.quaternion.copy(o.mesh.quaternion);
    mesh.castShadow=o.mesh.castShadow;mesh.receiveShadow=o.mesh.receiveShadow;
    const R=Math.max(...p.triangles.map(v=>v.distanceTo(p.centroid)));
    const child=registerStone(mesh,R,o.stone,o.mass*p.volume/total);
    child.generation=o.generation+1;child.sit=o.sit;child.rest=false;
    child.lastStoneHit=simTime;child.vel.copy(o.ang).cross(r).add(o.vel);child.ang.copy(o.ang);scene.add(mesh);
  }
  BODIES.splice(BODIES.indexOf(o),1);obstacles.splice(obstacles.indexOf(o),1);scene.remove(o.mesh);
  o.mesh.geometry.dispose(); // Three puede volver a subirla si se rebobina hasta el padre.
  if(typeof rockGrab!=='undefined'&&rockGrab.rock===o){rockGrab.active=false;rockGrab.pointerId=-1;rockGrab.rock=null;}
  return true;
}
function registerStone(mesh,R,stone,mass){
  const o=initBody({mesh,R,stone,mass,rock:true,kind:'rock',r:R*0.85,
    tyreGrip:stone.friction,vel:V3(),ang:V3(),rest:true,cy:0,cyEff:0,
    x:mesh.position.x,y:mesh.position.y,z:mesh.position.z,generation:0,cracks:0,lastStoneHit:-Infinity});
  mesh.userData.rockRef=o;obstacles.push(o);tintStone(mesh,stone);return o;
}
const stoneHitBuffer=new Map();
function collectStoneHits(){
  // Se acumula el trabajo del manifold antes de decidir una rotura. El peso
  // en reposo y la corrección artificial de penetración no causan fatiga.
  const hits=stoneHitBuffer;hits.clear();
  for(const c of contacts){
    const a=c.a?.o,b=c.b?.o;
    if(c.depth<0||c.vn0>=-1.6||c.jn<=0||(!a?.rock&&!b?.rock))continue;
    const work=normalWork(c);if(work<=0)continue;
    function accumulate(o,other){
      if(!o?.rock||o.mass/o.stone.density<0.013||simTime-o.lastStoneHit<0.10)return;
      const local=c.carLocal||c.wheel?.local;
      const zone=local?zoneOf(local,_l.copy(c.n).applyQuaternion(_q1.copy(car.quat).invert()).multiplyScalar(c.a?.isCar?1:-1)):'bajos';
      const share=c.withCar||c.a?.isCar||c.b?.isCar?1-impactShare(zone,o.stone.modulus):
        other?.rock?other.stone.modulus/(other.stone.modulus+o.stone.modulus):1;
      const bed=c.ground?1/(1+8*TERRAINS[zoneAt(c.p.x,c.p.z)].deform):1;
      const e=work*share*bed;
      let h=hits.get(o);
      if(!h){h={energy:0,peak:0,contact:c};hits.set(o,h);}
      h.energy+=e;if(e>h.peak){h.peak=e;h.contact=c;}
    }
    accumulate(a,b);accumulate(b,a);
  }
  return hits;
}
// Una fisura vive en las coordenadas de la roca. Sus trazos se mantienen
// dentro de la cara golpeada. El historial comparte los vértices inmutables.
const fissureMaterial=new THREE.LineBasicMaterial({color:0x302b27});
function showFissures(o,marks){
  if(o.marks===marks)return;
  o.marks=marks;
  if(o.lines){o.mesh.remove(o.lines);o.lines.geometry.dispose();o.lines=null;}
  if(!marks?.length)return;
  const geometry=new THREE.BufferGeometry().setFromPoints(marks.flat());
  o.lines=new THREE.LineSegments(geometry,fissureMaterial);o.mesh.add(o.lines);
}
function bruiseStone(o,c,ratio){
  const sh=bodyShape(o),local=o.mesh.worldToLocal(c.p.clone());
  let fi=0,gap=-Infinity;
  sh.planes.forEach((pl,i)=>{const s=pl.n.dot(local)-pl.d;if(s>gap){fi=i;gap=s;}});
  const face=sh.faces[fi],n=sh.planes[fi].n,center=V3();for(const v of face)center.add(v);center.divideScalar(face.length);
  const near=face.reduce((a,b)=>a.distanceToSquared(local)<b.distanceToSquared(local)?a:b);
  const far=face.reduce((a,b)=>a.distanceToSquared(near)>b.distanceToSquared(near)?a:b);
  const at=near.clone().lerp(center,0.32).addScaledVector(n,0.002);
  if(ratio>0.10){
    const mid=at.clone().lerp(center,0.65).lerp(face[(face.indexOf(near)+1)%face.length],0.17).addScaledVector(n,0.002);
    const end=center.clone().lerp(far,Math.min(0.84,ratio)).addScaledVector(n,0.003);
    showFissures(o,[...(o.marks||[]).slice(-3),[at,mid,mid,end]]);
  }
  const outward=n.clone().applyQuaternion(o.mesh.quaternion);
  for(let k=0;k<Math.min(9,1+Math.floor(5*ratio));k++){
    const v=o.vel.clone().multiplyScalar(0.35).addScaledVector(outward,0.4+Math.random()*1.1);
    spawnParticle(c.p.x,c.p.y,c.p.z,v.x+(Math.random()-0.5),v.y+0.6+Math.random(),v.z+(Math.random()-0.5),o.stone.tint,0.25+Math.random()*0.28,9.81,{size:0.025+Math.random()*0.045});
  }
}
function fractureContacts(hits){
  let pieces=0;if(hits.size)for(const o of BODIES)if(o.generation>0)pieces++;
  for(const [o,h] of hits){
    const threshold=o.stone.toughness*Math.pow(o.mass/o.stone.density,2/3);
    const ratio=h.energy/threshold;
    if(ratio<0.045)continue;
    o.lastStoneHit=simTime;
    // La primera carga suele producir desconchados. Una fractura completa
    // exige una sobrecarga extrema o daño previo más otro impacto fuerte.
    const through=ratio>=12||(o.cracks>=0.45&&ratio>=4.5-2*o.cracks);
    if(through&&o.generation<2&&pieces+(o.generation?1:2)<=48&&splitStone(o,h.contact.p,h.contact.n)){
      pieces+=o.generation?1:2;continue;
    }
    bruiseStone(o,h.contact,ratio);
    o.cracks=Math.min(1,o.cracks+0.12*Math.min(ratio,2.5));
  }
}

const BODIES=[];
function bodyPos(o,out){ return out.copy(o.mesh.position).setY(o.mesh.position.y+(o.cyEff||0)); }
function bodyMat(o){ return o.contactMaterial??(o.kind==='rock'?'rock':null); }
function initBody(o){
  if(!o.vel)o.vel=o.v; if(!o.ang)o.ang=V3();
  if(o.sink===undefined)o.sink=0; if(o.carved===undefined)o.carved=0;
  o.onCar=false; o.calmT=0; o.ground=false; o.shape=null; o.id=BODIES.length+'_'+Math.random().toString(36).slice(2,6);
  BODIES.push(o); return o;
}

/* ---- formas: casco convexo ---- */
function makeShape(pts){
  const V=[];
  for(const p of pts)if(!V.some(q=>q.distanceToSquared(p)<1e-6))V.push(p.clone());
  const planes=[], faces=[], edges=[], a=V3(), b=V3();
  for(let i=0;i<V.length;i++)for(let j=i+1;j<V.length;j++)for(let k=j+1;k<V.length;k++){
    const n=a.subVectors(V[j],V[i]).cross(b.subVectors(V[k],V[i])); if(n.lengthSq()<1e-9)continue; n.normalize();
    let d=n.dot(V[i]), hi=-1e9, lo=1e9;
    for(const v of V){const s=n.dot(v)-d; if(s>hi)hi=s; if(s<lo)lo=s;
      // Un plano con vértices a ambos lados ya no puede ser una cara exterior.
      if(hi>1e-3&&lo< -1e-3)break;}
    if(hi>1e-3){ if(lo<-1e-3)continue; n.negate(); d=-d; }
    if(planes.some(p=>p.n.dot(n)>0.999))continue;
    planes.push({n:n.clone(),d}); faces.push(V.filter(v=>Math.abs(n.dot(v)-d)<2e-3));
  }
  const S=V.slice(), add=p=>{if(!S.some(q=>q.distanceToSquared(p)<4e-4))S.push(p);};
  faces.forEach((f,fi)=>{ // centro de cara y puntos medios de arista
    const c=V3(); f.forEach(v=>c.add(v)); c.divideScalar(f.length); add(c);
    const n=planes[fi].n, u=f[0].clone().sub(c).normalize(), w=n.clone().cross(u);
    const ring=f.slice().sort((p,q)=>{
      a.copy(p).sub(c);b.copy(q).sub(c);
      return Math.atan2(a.dot(w),a.dot(u))-Math.atan2(b.dot(w),b.dot(u));
    });
    ring.forEach((v,i)=>{
      const end=ring[(i+1)%ring.length]; add(v.clone().add(end).multiplyScalar(0.5));
      if(!edges.some(e=>e[0]===end&&e[1]===v||e[0]===v&&e[1]===end))edges.push([v,end]);
    });
  });
  let rad=0; for(const v of V)rad=Math.max(rad,v.length());
  return {V,S,planes,faces,edges,rad};
}
function boxPts(min,max){const o=[];for(const x of [min.x,max.x])for(const y of [min.y,max.y])for(const z of [min.z,max.z])o.push(V3(x,y,z));return o;}
function cylPts(r,y0,y1,r1,n){const o=[];for(let i=0;i<n;i++){const a=i/n*Math.PI*2;o.push(V3(Math.cos(a)*r,y0,Math.sin(a)*r));o.push(V3(Math.cos(a)*r1,y1,Math.sin(a)*r1));}return o;}
/* forma + centro de masas (local de la malla) + inercia + densidad (para flotar) */
function bodyShape(o){
  if(o.shape)return o.shape;
  let pts=[], com=V3(), dens=ROCK_DENSITY;
  if(o.kind==='rock'){
    const P=o.mesh.geometry.attributes.position; for(let i=0;i<P.count;i++)pts.push(V3().fromBufferAttribute(P,i));
    dens=o.stone.density; o.inertia=0.30*o.mass*o.R*o.R;
  } else if(o.kind==='cone'){
    pts=cylPts(0.32,-0.375,0.375,0.02,8); dens=350; o.inertia=o.mass*0.05;
  } else if(o.collider){
    // Cada lista convexa se expresa en los ejes locales de la malla.
    // Tanto el solucionador como las sondas usan estos mismos volúmenes.
    const c=o.collider;com.copy(c.center);dens=c.density;
    const children=c.hulls.map(vertices=>makeShape(vertices.map(v=>v.clone().sub(com))));
    o.com=com;o.dens=dens;o.inertia=o.mass*c.gyration2;
    o.shape={children,S:children.flatMap(h=>h.S),V:children.flatMap(h=>h.V),
      planes:[],rad:Math.max(...children.map(h=>h.rad))};
    return o.shape;
  } else {
    o.mesh.updateMatrixWorld(true);
    const inv=o.mesh.matrixWorld.clone().invert(), M=new THREE.Matrix4(), box=new THREE.Box3(), v=V3();
    o.mesh.traverse(m=>{ if(!m.isMesh)return; M.multiplyMatrices(inv,m.matrixWorld); const P=m.geometry.attributes.position;
      for(let i=0;i<P.count;i++)box.expandByPoint(v.fromBufferAttribute(P,i).applyMatrix4(M)); });
    box.getCenter(com); const s=box.getSize(V3()).multiplyScalar(0.5); s.set(Math.max(s.x,0.05),Math.max(s.y,0.05),Math.max(s.z,0.05));
    const d=[s.x,s.y,s.z], thin=d.indexOf(Math.min(...d)), o1=(thin+1)%3, o2=(thin+2)%3;
    if(Math.abs(d[o1]-d[o2])<0.06&&d[o1]>d[thin]*1.4){ // rueda: cilindro, puede rodar
      for(let i=0;i<10;i++)for(const h of [-1,1]){const a=i/10*Math.PI*2,c=[0,0,0];c[thin]=h*d[thin];c[o1]=Math.cos(a)*d[o1];c[o2]=Math.sin(a)*d[o2];pts.push(V3(...c));}
    } else pts=boxPts(s.clone().negate(),s);
    dens=2000; o.inertia=o.mass*(s.x*s.x+s.y*s.y+s.z*s.z)/4.5;
  }
  o.com=com; o.dens=dens; o.shape=makeShape(pts);
  return o.shape;
}
function makeRock(mesh,x,z,R,stone=stoneTypes[Math.floor(Math.random()*stoneTypes.length)]){
  // Los bloques iniciales son dodecaedros regulares de radio circunscrito R.
  const o=registerStone(mesh,R,stone,stone.density*2.785163863*R**3);
  /* apoyada sobre una cara y algo asentada en el suelo */
  const sh=bodyShape(o), down=V3(0,-1,0);
  const n=sh.planes[0].n.clone().applyQuaternion(mesh.quaternion);
  mesh.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(n,down));
  const low=Math.min(...sh.V.map(v=>v.clone().applyQuaternion(mesh.quaternion).y));
  mesh.position.y=groundHeight(x,z)-low-0.04*R; o.y=mesh.position.y;
  return o;
}

/* ---- hundimiento en suelo blando (mismo modelo de Bekker que las ruedas) ---- */
function bodySinkTarget(o,t){
  if(!t||t.deform<=0.01)return 0;
  const a=Math.max(0.18,o.R*0.5);
  return Math.min(bekkerSink((o.mass*9.81/1000)/(Math.PI*a*a),t,a*2),t.deform,o.R*0.5);
}
function bodyGroundImpact(o,vImp,p,work){
  const t=sampleTerrain(p.x,p.z);
  if(t.deform>0.01){
    const st=bodySinkTarget(o,t);
    // Integrate the same bearing law as static sinkage: W = integral A*k*z^n dz.
    const radius=Math.max(0.18,o.R*0.5), area=Math.PI*radius*radius;
    const stiffness=t.bearing*1000*(0.55+0.45*radius*2/0.30);
    const exponent=1+t.n;
    const penetration=Math.pow(Math.pow(st,exponent)+work*exponent/(area*stiffness),1/exponent);
    const target=Math.min(t.deform,penetration,o.R*0.62);
    if(target>deformAt(p.x,p.z)+0.01){ carveBowl(p.x,p.z,Math.max(0.32,o.R*0.5),target); o.carved=target; }
    
  }
  const wy=waterSurfaceAt(p.x,p.z), gy=groundHeight(p.x,p.z);
  const hl=Math.hypot(o.vel.x,o.vel.z)||1, pw=clamp(0.5+vImp*0.22,0.6,2.4);
  if(wy>gy-0.05)spawnSplashFan(p.x,wy+0.04,p.z,o.vel.x/hl,o.vel.z/hl,pw,0xbfe6ee,true);
  else emitSurfaceImpact(t,p.x,gy+0.03,p.z,o.vel.x/hl,o.vel.z/hl,vImp);
  /* Una roca que golpea el suelo suena a PIEDRA (su propio one-shot
     CC0, volumen por energía — ver playRockImpact en 10-audio);
     cualquier otro cuerpo pesado conserva el impacto genérico. */
  if(o.kind==='rock'&&typeof playRockImpact==='function')playRockImpact(clamp(vImp,1.2,11),o.mass,car.pos.distanceTo(p));
  else if(o.mass>=60&&typeof playImpactSound==='function'&&car.pos.distanceTo(p)<48)playImpactSound(clamp(vImp*0.8,1.5,9));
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
  updateDamageMesh();
  const box=hullBox(); if(!box||!isFinite(box.min.x))return null;
  updateDamageMesh();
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
  const key=dentVersion+':'+vehMesh.grp.uuid+':'+!!vehMesh._realModel;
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

/* ---- envoltorios dinámicos ---- */
const _iq=new THREE.Quaternion();
let massState=null;
const massOffset=V3(),bodyCenter=V3(),lever=V3();
function vehicleMass(){return massState?.mass??spec.mass;}
function centerOffset(){return massState?massOffset.copy(massState.center).applyQuaternion(car.quat):massOffset.set(0,0,0);}
function nominalInertia(){const m=spec.mass;return V3(m*(spec.len**2+1.21)/12*1.1,m*(spec.len**2+spec.wid**2)/12,m*(spec.wid**2+1.21)/12*1.5);}
let inertiaSpec=null,intactInertia=null;
function carInertia(){
  if(massState)return massState.inertia;
  if(inertiaSpec!==spec){inertiaSpec=spec;intactInertia=nominalInertia();}
  return intactInertia;
}
function separateMass(piece,local){
  const m=vehicleMass(),rest=m-piece.mass;
  const old=massState?.center||V3(),r=local.clone().sub(old);
  const center=old.clone().addScaledVector(r,-piece.mass/rest);
  // Teorema de ejes paralelos, en los tres ejes usados por el integrador.
  bodyShape(piece);
  const I=carInertia().clone(),factor=piece.mass*m/rest,own=piece.inertia;
  I.x=Math.max(I.x*0.08,I.x-own-factor*(r.y*r.y+r.z*r.z));
  I.y=Math.max(I.y*0.08,I.y-own-factor*(r.x*r.x+r.z*r.z));
  I.z=Math.max(I.z*0.08,I.z-own-factor*(r.x*r.x+r.y*r.y));
  car.vel.addScaledVector(piece.vel.clone().sub(car.vel),-piece.mass/rest);
  massState={mass:rest,center,inertia:I};
}
function carInvI(t){ const I=carInertia(); t.applyQuaternion(_iq.copy(car.quat).invert()); t.x/=I.x;t.y/=I.y;t.z/=I.z; return t.applyQuaternion(car.quat); }
const carDyn={isCar:true,im:0,x:null,v:null,w:null,pv:V3(),pw:V3()};
function bodyDyn(o){
  const sh=bodyShape(o);
  const d=o.dyn||(o.dyn={o,x:V3(),v:null,w:null,q:null,pv:V3(),pw:V3()});
  d.v=o.vel; d.w=o.ang; d.q=o.mesh.quaternion; d.sh=sh;
  d.x.copy(o.com).applyQuaternion(d.q).add(o.mesh.position);
  const fixed=o.rest||isAnchored(o);
  d.im=fixed?0:1/o.mass; d.ii=fixed?0:1/o.inertia;
  d.pv.set(0,0,0); d.pw.set(0,0,0); d.impactContact=null; d.groundWork=0;
  return d;
}
const _k1=V3(),_k2=V3(),_frictionTrial=V3();
function angTerm(d,r,n){ // n·((I⁻¹(r×n))×r)
  if(!d||!d.im)return 0;
  _k1.copy(r).cross(n); _k2.copy(_k1);
  if(d.isCar)carInvI(_k2); else _k2.multiplyScalar(d.ii);
  return Math.max(0,_k1.dot(_k2));
}
function impulse(d,r,P,sign,v,w){
  if(!d||!d.im)return;
  v.addScaledVector(P,sign*d.im);
  _k1.copy(r).cross(P).multiplyScalar(sign);
  if(d.isCar)carInvI(_k1); else _k1.multiplyScalar(d.ii);
  w.add(_k1);
}
function relVel(c,out,pseudo){
  out.set(0,0,0);
  if(c.a&&c.a.im){const v=pseudo?c.a.pv:c.a.v,w=pseudo?c.a.pw:c.a.w; out.copy(w).cross(c.ra).add(v);}
  if(c.b&&c.b.im){const v=pseudo?c.b.pv:c.b.v,w=pseudo?c.b.pw:c.b.w; _k2.copy(w).cross(c.rb).add(v); out.sub(_k2);}
  return out;
}

/* ---- generación de contactos ----
   n apunta hacia donde debe moverse A (alejándose de B). */
const contacts=[],solverBodies=[],solverAwake=[],solverPinned=[];
const warm=new Map();
function addContact(a,b,p,n,depth,mu,key,pair){
  const c={a,b,n:n.clone(),p:p.clone(),ra:a?p.clone().sub(a.x):V3(),rb:b?p.clone().sub(b.x):V3(),depth,mu,key,pair,jn:0,jp:0,ft:V3()};
  contacts.push(c); return c;
}
/* reduce un conjunto de puntos a un "manifold": el más profundo y los más separados */
function reduce(list,max){
  if(list.length<=max)return list;
  let best=0; list.forEach((c,i)=>{if(c.depth>list[best].depth)best=i;});
  const sel=[list.splice(best,1)[0]];
  const md=list.map(c=>c.p.distanceToSquared(sel[0].p));
  while(sel.length<max&&list.length){
    let k=0; for(let i=1;i<list.length;i++)if(md[i]>md[k])k=i;
    const s=list.splice(k,1)[0]; md.splice(k,1); sel.push(s);
    for(let i=0;i<list.length;i++)md[i]=Math.min(md[i],list[i].p.distanceToSquared(s.p));
  }
  return sel;
}
/* ¿punto (en local del casco) dentro? devuelve cara de salida */
function inHull(sh,p,margin){
  if(sh.children){
    let deepest=null;
    for(const child of sh.children){const h=inHull(child,p,margin);if(h&&(!deepest||h.depth>deepest.depth))deepest=h;}
    return deepest;
  }
  let best=-1e9, bi=-1;
  for(let i=0;i<sh.planes.length;i++){const s=sh.planes[i].n.dot(p)-sh.planes[i].d; if(s>margin)return null; if(s>best){best=s;bi=i;}}
  return {depth:margin-best,n:sh.planes[bi].n};
}
const _l=V3(),_q1=new THREE.Quaternion(),_q2=new THREE.Quaternion(),_p=V3(),_nn=V3();
/* ---- SONDAS DEL CUERPO CONTRA LOS TRIÁNGULOS REALES DEL CASCO ----
   Antes el contacto cuerpo↔carrocería solo comprobaba si los puntos de muestra de
   la chapa caían DENTRO del casco convexo del cuerpo. Un vértice o una arista de la
   roca que se acerca a una cara grande de la chapa no tocaba ningún punto de muestra:
   la roca se quedaba flotando (o se hundía) hasta que una muestra entraba. Ahora cada
   vértice, punto medio de arista y centro de cara del cuerpo busca el triángulo más
   cercano (rejilla XZ de bodyTris) y genera un contacto, ESPECULATIVO hasta PROBE_GAP
   de separación (el solver deja acercarse justo hasta tocar), así la roca llega a
   apoyarse sobre la chapa con distancia ≈ 0. */
const PROBE_GAP=0.003, PROBE_MAX_BEHIND=0.22;
const _prTri=new THREE.Triangle(), _prC=V3(), _prN=V3(), _prP=V3(), _prD=V3(), _prK=V3();
function probeBodyVsShell(d,T,cl,toCar,out){
  const S=d.sh.S||d.sh.V; if(!S||!S.length)return;
  const g=PROBE_GAP, v=T.v, bb=T.bb;
  for(let k=0;k<S.length;k++){
    _prP.copy(S[k]).applyQuaternion(toCar).add(cl); // punto del cuerpo en ejes del coche
    if(_prP.y<T.hy0-g||_prP.y>T.hy1+g||_prP.x<T.hx0-g||_prP.x>T.hx1+g||_prP.z<T.hz0-g||_prP.z>T.hz1+g)continue;
    const ix0=clamp(Math.floor((_prP.x-g-T.x0)/T.cell),0,T.gnx-1), ix1=clamp(Math.floor((_prP.x+g-T.x0)/T.cell),0,T.gnx-1);
    const iz0=clamp(Math.floor((_prP.z-g-T.z0)/T.cell),0,T.gnz-1), iz1=clamp(Math.floor((_prP.z+g-T.z0)/T.cell),0,T.gnz-1);
    const qid=++T.qid; let bestD=1e9, bestT=-1;
    for(let iz=iz0;iz<=iz1;iz++)for(let ix=ix0;ix<=ix1;ix++){
      const cell=T.grid[iz*T.gnx+ix];
      for(let c=0;c<cell.length;c++){
        const t=cell[c]; if(T.stamp[t]===qid)continue; T.stamp[t]=qid;
        const b=t*6;
        if(_prP.x<bb[b]-g||_prP.x>bb[b+3]+g||_prP.y<bb[b+1]-PROBE_MAX_BEHIND||_prP.y>bb[b+4]+PROBE_MAX_BEHIND||_prP.z<bb[b+2]-g||_prP.z>bb[b+5]+g)continue;
        const o=t*9;
        _prTri.a.set(v[o],v[o+1],v[o+2]); _prTri.b.set(v[o+3],v[o+4],v[o+5]); _prTri.c.set(v[o+6],v[o+7],v[o+8]);
        _prTri.closestPointToPoint(_prP,_prC);
        const dd=_prC.distanceToSquared(_prP);
        if(dd<bestD){bestD=dd;bestT=t;_prK.copy(_prC);}
      }
    }
    if(bestT<0)continue;
    const o=bestT*9;
    _prTri.a.set(v[o],v[o+1],v[o+2]); _prTri.b.set(v[o+3],v[o+4],v[o+5]); _prTri.c.set(v[o+6],v[o+7],v[o+8]);
    _prTri.getNormal(_prN);
    // la chapa es una lámina: la cara "útil" es la que mira al centro del cuerpo
    if(_prN.dot(_prD.copy(cl).sub(_prK))<0)_prN.negate();
    const dist=Math.sqrt(bestD), s=_prD.copy(_prP).sub(_prK).dot(_prN); // s>0: fuera de la chapa; s<0: ya la atravesó
    if(s>=0&&dist>g)continue;
    if(s<-PROBE_MAX_BEHIND||(s<0&&bestD-s*s>g*g))continue; // ya al otro lado: otro contacto se encargará
    let nx=_prN.x, ny=_prN.y, nz=_prN.z, depth;
    if(s>=0){ // separado: dirección real punto→chapa (vértice contra arista/esquina incluidos)
      if(dist>1e-4){ _prD.copy(_prP).sub(_prK).divideScalar(dist); nx=_prD.x; ny=_prD.y; nz=_prD.z; }
      depth=-dist;
    } else depth=-s;
    out.push({depth,p:_prK.clone(),n:V3(nx,ny,nz),key:k,pt:_prP.clone()});
  }
}
function contactCar(d){
  if(d.o.pin)return;
  const o=d.o;
  const reach=d.sh.rad+spec.len*0.5+1.6;
  if(car.pos.distanceToSquared(d.x)>reach*reach)return;
  const S=shellPoints(); if(!S)return;
  const cl=_l.copy(d.x).sub(car.pos).applyQuaternion(_q1.copy(car.quat).invert()).clone();
  const rel=_q2.copy(d.q).invert().multiply(car.quat); // car local -> body local
  const R2=(d.sh.rad+0.02)**2, found=[], p=V3();
  const grid=S.grid,r=d.sh.rad+.02;
  const ix0=clamp(Math.floor((cl.x-r-grid.x)/grid.cell),0,grid.nx-1),ix1=clamp(Math.floor((cl.x+r-grid.x)/grid.cell),0,grid.nx-1);
  const iz0=clamp(Math.floor((cl.z-r-grid.z)/grid.cell),0,grid.nz-1),iz1=clamp(Math.floor((cl.z+r-grid.z)/grid.cell),0,grid.nz-1);
  for(let iz=iz0;iz<=iz1;iz++)for(let i=grid.offsets[iz*grid.nx+ix0],end=grid.offsets[iz*grid.nx+ix1+1];i<end;i+=3){
    const dx=S[i]-cl.x,dy=S[i+1]-cl.y,dz=S[i+2]-cl.z; if(dx*dx+dy*dy+dz*dz>R2)continue;
    p.set(dx,dy,dz).applyQuaternion(rel);
    const h=inHull(d.sh,p,0.012); if(!h)continue;
    found.push({depth:h.depth,p:V3(S[i],S[i+1],S[i+2]),n:h.n,i});
  }
  /* sondas del cuerpo contra los triángulos (vértices/aristas de la roca sobre caras de la chapa) */
  const probes=[], T=bodyTris();
  if(T&&o.kind!=='debris'){
    const toCar=rel.clone().invert(); // body local -> car local
    probeBodyVsShell(d,T,cl,toCar,probes);
  }
  if(!found.length&&!probes.length)return;
  for(const f of reduce(found,10)){
    _p.copy(f.p).applyQuaternion(car.quat).add(car.pos);
    _nn.copy(f.n).applyQuaternion(d.q).negate(); // empuja el cuerpo fuera del coche
    const c=addContact(d,carDyn,_p,_nn,f.depth-0.012,o.kind==='rock'?0.65:0.5,o.id+'c'+Math.round(f.p.x*7)+','+Math.round(f.p.y*7)+','+Math.round(f.p.z*7),o);
    c.carLocal=f.p; c.withCar=true;
    if(o.kind==='rock'){ const lp=_p.copy(_nn.set(S[f.i],S[f.i+1],S[f.i+2])).sub(cl).applyQuaternion(rel);
      let k=0; for(const pl of d.sh.planes)if(pl.n.dot(lp)-pl.d>-0.09)k++;
      c.sharp=k>=3?1:k===2?0.65:0.15; }
    else c.sharp=o.kind==='cone'?0:o.kind==='sign'?0.5:0.7; // goma no raya
  }
  for(const f of reduce(probes,10)){
    _p.copy(f.p).applyQuaternion(car.quat).add(car.pos);
    _nn.copy(f.n).applyQuaternion(car.quat); // normal de la chapa hacia el cuerpo = hacia donde A debe moverse
    const c=addContact(d,carDyn,_p,_nn,f.depth,o.kind==='rock'?0.65:0.5,o.id+'v'+f.key,o);
    c.carLocal=f.p; c.withCar=true; c.probe=true;
    c.sharp=o.kind==='rock'?0.65:o.kind==='cone'?0:o.kind==='sign'?0.5:0.7;
  }
}
// Proxies compartidos por todas las ruedas. Las formas quedan en coordenadas
// del centro de masa; solo se transforma el rayo cuando el cuerpo está cerca.
const tyreSolids=[], tyreRayOrigin=V3(), tyreRayDir=V3(), tyreWorldUp=V3(0,1,0);
const tyrePoint=V3(), tyreReaction=V3(), tyreArm=V3(), tyreAngular=V3();
function cacheTyreSolid(owner,shape,center,rotation,body){
  const s=owner.tyreProxy||(owner.tyreProxy={center:V3(),inv:new THREE.Quaternion()});
  s.center.copy(center); s.rotation=rotation; s.inv.copy(rotation).invert();
  s.shape=shape; s.body=body; tyreSolids.push(s);
}
// La celda contiene el centro del cuerpo. La búsqueda se amplía con el mayor
// radio registrado para incluir volúmenes que cruzan la frontera entre celdas.
const solidCells=new Map(),cellPool=[],nearby=[];
let maxSolidRadius=0,indexReady=false;
// Reutilizar las cubetas si las identidades, el orden y las celdas siguen
// iguales. También se comprueba al restaurar una pose de la grabadora.
const indexedBodies=[],indexedKeys=[];
function indexSolids(){
  let changed=false,count=0,radius=0;
  for(const o of BODIES){
    if(o.dead)continue;
    const sh=bodyShape(o),p=tyrePoint.copy(o.com).applyQuaternion(o.mesh.quaternion).add(o.mesh.position);
    const key=Math.floor(p.x/8)+65536*Math.floor(p.z/8);
    if(indexedBodies[count]!==o||indexedKeys[count]!==key){
      changed=true;indexedBodies[count]=o;indexedKeys[count]=key;
    }
    radius=Math.max(radius,sh.rad);count++;
  }
  maxSolidRadius=radius;
  if(!changed&&indexedBodies.length===count)return;
  indexedBodies.length=indexedKeys.length=count;
  for(const bucket of solidCells.values()){bucket.length=0;cellPool.push(bucket);}
  solidCells.clear();
  for(let i=0;i<count;i++){
    const key=indexedKeys[i];let bucket=solidCells.get(key);
    if(!bucket){bucket=cellPool.pop()||[];solidCells.set(key,bucket);}
    bucket.push(indexedBodies[i]);
  }
}
function solidsNear(center,r){
  nearby.length=0;const reach=r+maxSolidRadius;
  for(let z=Math.floor((center.z-reach)/8);z<=Math.floor((center.z+reach)/8);z++)
    for(let x=Math.floor((center.x-reach)/8);x<=Math.floor((center.x+reach)/8);x++){
      const bucket=solidCells.get(x+65536*z);if(bucket)for(const o of bucket)nearby.push(o);
    }
  return nearby;
}
function collectTyreSolids(){
  indexSolids();indexReady=true;tyreSolids.length=0;
  const reach=Math.max(spec.len,spec.wid)*0.7+spec.radius+spec.travel+1;
  for(const o of solidsNear(car.pos,reach)){
    const sh=bodyShape(o), q=o.mesh.quaternion;
    tyrePoint.copy(o.com).applyQuaternion(q).add(o.mesh.position);
    if(tyrePoint.distanceToSquared(car.pos)<(reach+sh.rad)**2)
      cacheTyreSolid(o,sh,tyrePoint,q,o);
  }
  function fixed(o,box){
    if(Math.abs(car.pos.x-o.x)>reach+(box?o.hx:o.r)||Math.abs(car.pos.z-o.z)>reach+(box?o.hz:o.r))return;
    if(!o.tyreFixed){
      const bottom=o.y??baseHeight(o.x,o.z), h=(o.top-bottom)/2;
      const pts=box?boxPts(V3(-o.hx,-h,-o.hz),V3(o.hx,h,o.hz)):cylPts(o.r,-h,h,o.r,8);
      o.tyreFixed={shape:makeShape(pts),center:V3(o.x,bottom+h,o.z),q:new THREE.Quaternion()};
    }
    const f=o.tyreFixed; cacheTyreSolid(o,f.shape,f.center,f.q,null);
  }
  for(const o of obstacles)if(!o.rock)fixed(o,false);
  for(const wall of walls)fixed(wall,true);
}
// Intersección de un segmento con los semiespacios de un convexo. También
// detecta una placa más fina que el paso entre dos muestras del neumático.
function castSolidSegment(s,start,dir,length,out){
  tyreRayOrigin.copy(start).sub(s.center).applyQuaternion(s.inv);
  tyreRayDir.copy(dir).applyQuaternion(s.inv);
  let hit=false;
  for(let k=0;k<(s.shape.children?.length||1);k++){
    const hull=s.shape.children?s.shape.children[k]:s.shape;
    let enter=-Infinity,exit=length,face=null;
    for(const pl of hull.planes){
      const gap=pl.d-pl.n.dot(tyreRayOrigin), slope=pl.n.dot(tyreRayDir);
      if(Math.abs(slope)<1e-8){if(gap<0){exit=-Infinity;break;}continue;}
      const t=gap/slope;
      if(slope<0){if(t>enter){enter=t;face=pl.n;}}
      else exit=Math.min(exit,t);
      if(enter>exit)break;
    }
    if(face&&enter>=0&&enter<=exit&&enter<out.t){
      out.t=enter;out.n.copy(face).applyQuaternion(s.rotation);
      out.p.copy(start).addScaledVector(dir,enter);out.s=s;hit=true;
    }
  }
  return hit;
}
const tyreDown=V3(0,-1,0), tyreCast={p:V3(),n:V3()}, tyreAcross=[0,-0.43,0.43], tyreAlong=[0,-0.62,0.62];
function findTyreSupport(w,x,y,z,reach){
  w.solid=null;
  if(w.lost||!tyreSolids.length)return;
  const hit=w.solidHit||(w.solidHit={n:V3(),p:V3()});
  for(const s of tyreSolids){
    const range=s.shape.rad+tyreRadius(w)+tyreWidth(w);
    if(Math.abs(x-s.center.x)>range||Math.abs(z-s.center.z)>range)continue;
    for(const a of tyreAcross)for(const b of tyreAlong){
      const lateral=a*tyreWidth(w), forward=b*tyreRadius(w);
      tyrePoint.set(x+w.hz*lateral+w.hx*forward,y,z-w.hx*lateral+w.hz*forward);
      tyreCast.t=Infinity;
      if(!castSolidSegment(s,tyrePoint,tyreDown,reach,tyreCast)||tyreCast.n.y<0.58)continue;
      const level=tyreCast.p.y-tyreRadius(w)*(1-Math.sqrt(1-b*b));
      if(level<=w.groundY)continue;
      w.groundY=level;w.solid=s;hit.n.copy(tyreCast.n);hit.p.copy(tyreCast.p);
    }
  }
}
// Los flancos también chocan, incluso al volcar. El resorte ya resuelve
// las caras de apoyo: el solucionador rígido solo recibe los demás contactos.
const tyreUp=V3(),tyreHub=V3(),tyreAxis=V3(),tyreForward=V3(),tyreDir=V3();
function tyreSideContacts(){
  if(!tyreSolids.length)return;
  tyreUp.copy(tyreWorldUp).applyQuaternion(car.quat);
  for(const [i,w] of car.wheels.entries()){
    if(w.lost)continue;
    tyreHub.copy(w.local);tyreHub.y-=spec.travel+0.18-w.compression;
    tyreHub.applyQuaternion(car.quat).add(car.pos);
    tyreAxis.set(Math.cos(w.steer),0,Math.sin(w.steer)).applyQuaternion(car.quat);
    tyreForward.set(Math.sin(w.steer),0,-Math.cos(w.steer)).applyQuaternion(car.quat);
    for(const s of tyreSolids){
      if(s.center.distanceToSquared(tyreHub)>(s.shape.rad+Math.hypot(tyreRadius(w),tyreWidth(w)/2))**2)continue;
      let best=0,n=null,p=null;
      for(let j=0;j<10;j++){
        const side=j>=8,angle=j*Math.PI/4;
        if(side)tyreDir.copy(tyreAxis).multiplyScalar(j===8?1:-1);
        else tyreDir.copy(tyreForward).multiplyScalar(Math.cos(angle)).addScaledVector(tyreUp,Math.sin(angle));
        const len=side?tyreWidth(w)/2:tyreRadius(w);
        for(const offset of (side?[0]:tyreAcross)){
          tyrePoint.copy(tyreHub).addScaledVector(tyreAxis,offset*tyreWidth(w));
          tyreCast.t=Infinity;
          if(!castSolidSegment(s,tyrePoint,tyreDir,len,tyreCast))continue;
          if(w.solid===s&&tyreCast.n.dot(w.solidHit.n)>0.85&&w.contact)continue;
          const depth=(len-tyreCast.t)*-tyreDir.dot(tyreCast.n);
          if(depth>best){best=depth;n=tyreCast.n.clone();p=tyreCast.p.clone();}
        }
      }
      if(!p)continue;
      const o=s.body,d=o&&o.dyn;
      if(o&&d&&!d.im){
        if(!isAnchored(o)){wakeBody(o);d.im=1/o.mass;d.ii=1/o.inertia;}}
      const contact=addContact(carDyn,d,p,n,best,0.55,'tyre'+i+':'+(o?o.id:s.center.toArray().join(',')),o);
      contact.wheel=w;
      if(car.asleep&&d&&d.v.lengthSq()>0.0225){car.asleep=false;car.restT=0;}
    }
  }
}

function terrainMu(t){ return clamp(t.deform>=0.15?0.45:(t.mu||0.7)*0.85,0.3,0.85); }
function contactGround(d){
  const o=d.o; if(d.x.y-d.sh.rad>groundHeight(d.x.x,d.x.z)+d.sh.rad+0.3)return;
  const found=[];
  d.sh.S.forEach((lp,i)=>{
    const p=lp.clone().applyQuaternion(d.q).add(d.x);
    const g=groundHeight(p.x,p.z), pen=g-p.y;
    if(pen>-0.008)found.push({p,depth:pen,i});
  });
  if(!found.length)return;
  const t=sampleTerrain(d.x.x,d.x.z), mu=terrainMu(t);
  for(const f of reduce(found,6)){
    const n=groundNormal(f.p.x,f.p.z);
    addContact(d,null,f.p,n,Math.min(f.depth*n.y,0.15),mu,o.id+'g'+f.i,o).ground=true;
  }
  o.ground=true;
}
function contactStatic(d){
  const o=d.o, found=[];
  for(const w of walls){
    if(Math.abs(d.x.x-w.x)>w.hx+d.sh.rad||Math.abs(d.x.z-w.z)>w.hz+d.sh.rad)continue;
    d.sh.S.forEach((lp,i)=>{
      const p=lp.clone().applyQuaternion(d.q).add(d.x);
      const ox=w.hx-Math.abs(p.x-w.x), oz=w.hz-Math.abs(p.z-w.z), oy=w.top-p.y;
      if(ox<=0||oz<=0||oy<=0||oy>1.5)return;
      const n=oy<ox&&oy<oz?V3(0,1,0):ox<oz?V3(Math.sign(d.x.x-w.x)||1,0,0):V3(0,0,Math.sign(d.x.z-w.z)||1);
      found.push({p,n,depth:Math.min(ox,oy,oz),i:'w'+i});
    });
  }
  obstacles.forEach((s,si)=>{
    if(s.rock)return;
    const dx=d.x.x-s.x, dz=d.x.z-s.z, rr=d.sh.rad*0.82+s.r;
    if(dx*dx+dz*dz>=rr*rr)return;
    const top=s.top!==undefined?s.top:s.y+3;
    if(d.x.y+d.sh.rad<s.y||d.x.y-d.sh.rad>top)return;
    const l=Math.hypot(dx,dz)||1e-4, n=V3(dx/l,0,dz/l);
    found.push({p:V3(s.x+n.x*s.r,clamp(d.x.y,s.y,top),s.z+n.z*s.r),n,depth:rr-l,i:'o'+si});
  });
  for(const f of reduce(found,6))addContact(d,null,f.p,f.n,f.depth,0.6,o.id+f.i,o);
}
// Las cajas de la mitad desprendida sirven para la búsqueda amplia. Resolver
// la roca contra la superficie visible evita que descanse sobre un hueco.
const sectionFaces=new WeakMap(),clipScratch=[[],[]];
function rockSection(rock,section){
  let faces=sectionFaces.get(section.o);
  if(!faces){
    faces=[];const root=section.o.mesh;root.updateMatrixWorld(true);
    const inv=root.matrixWorld.clone().invert(),m=new THREE.Matrix4();
    root.traverseVisible(mesh=>{
      if(!mesh.isMesh)return;
      m.multiplyMatrices(inv,mesh.matrixWorld);
      const pos=mesh.geometry.attributes.position,idx=mesh.geometry.index;
      for(let i=0;i<(idx?idx.count:pos.count);i+=3){
        const tri=[0,1,2].map(j=>V3().fromBufferAttribute(pos,idx?idx.getX(i+j):i+j).applyMatrix4(m).sub(section.o.com));
        const n=tri[1].clone().sub(tri[0]).cross(tri[2].clone().sub(tri[0]));
        if(n.lengthSq()>1e-12)faces.push({tri,n:n.normalize(),box:new THREE.Box3().setFromPoints(tri)});
      }
    });sectionFaces.set(section.o,faces);
  }
  const center=rock.x.clone().sub(section.x).applyQuaternion(_q1.copy(section.q).invert());
  const rot=_q2.copy(rock.q).invert().multiply(section.q),found=[],normal=V3(),r=rock.sh.rad;
  for(let i=0;i<faces.length;i++){
    const {box,n,tri}=faces[i];if(box.distanceToPoint(center)>r)continue;
    let src=clipScratch[0],dst=clipScratch[1],count=3;
    for(let j=0;j<3;j++)(src[j]||=V3()).copy(tri[j]).sub(center).applyQuaternion(rot);
    normal.copy(n).applyQuaternion(rot);if(normal.dot(src[0])>0)normal.negate();
    const faceD=normal.dot(src[0]);
    for(const pl of rock.sh.planes){
      let out=0,last=src[count-1],a=pl.n.dot(last)-pl.d;
      for(let j=0;j<count;j++){
        const cur=src[j],b=pl.n.dot(cur)-pl.d;
        if((a<=0)!==(b<=0))(dst[out++]||=V3()).lerpVectors(last,cur,a/(a-b));
        if(b<=0)(dst[out++]||=V3()).copy(cur);
        last=cur;a=b;
      }
      count=out;if(!out)break;[src,dst]=[dst,src];
    }
    if(!count)continue;
    const p=V3();for(let j=0;j<count;j++)p.add(src[j]);p.divideScalar(count);
    let min=Infinity;for(const v of rock.sh.V)min=Math.min(min,normal.dot(v));
    found.push({p:p.applyQuaternion(rock.q).add(rock.x),n:normal.clone().applyQuaternion(rock.q),depth:Math.max(0,faceD-min),i});
  }
  for(const f of reduce(found,6)){
    const c=addContact(rock,section,f.p,f.n,f.depth,.7,rock.o.id+'section'+section.o.id+':'+f.i,rock.o);c.other=section.o;
  }
}

function contactPair(A,B){
  if(A.o.rock&&B.o.frameSection){rockSection(A,B);return;}
  if(B.o.rock&&A.o.frameSection){rockSection(B,A);return;}
  const found=[];
  const test=(X,Y,flip,tag)=>{ // puntos de X dentro de Y
    const iq=Y.q.clone().invert();
    X.sh.S.forEach((lp,i)=>{
      const p=lp.clone().applyQuaternion(X.q).add(X.x);
      if(p.distanceToSquared(Y.x)>Y.sh.rad*Y.sh.rad)return;
      const h=inHull(Y.sh,_l.copy(p).sub(Y.x).applyQuaternion(iq),0.006); if(!h)return;
      const n=h.n.clone().applyQuaternion(Y.q); if(flip)n.negate();
      found.push({p,n,depth:h.depth-0.006,i:tag+i});
    });
  };
  test(A,B,false,'a'); test(B,A,true,'b');
  // Dos placas pueden cruzarse por sus aristas sin contener ningún vértice.
  // El pase más caro solo se ejecuta cuando las muestras no dieron contacto.
  if(!found.length){
    const start=V3(),dir=V3(),hit={p:V3(),n:V3()};
    const edgesAgainst=(from,to,flip)=>{
      const proxy={shape:to.sh,center:to.x,rotation:to.q,inv:to.q.clone().invert()};
      let id=0;
      for(const hull of from.sh.children||[from.sh])for(const [a,b] of hull.edges){
        start.copy(a).applyQuaternion(from.q).add(from.x);
        dir.subVectors(b,a).applyQuaternion(from.q);
        const len=dir.length();if(len<1e-6)continue;dir.divideScalar(len);
        hit.t=Infinity;id++;
        if(!castSolidSegment(proxy,start,dir,len,hit))continue;
        const depth=Math.min((len-hit.t)*Math.max(0,-dir.dot(hit.n)),0.08);
        found.push({p:hit.p.clone(),n:hit.n.clone().multiplyScalar(flip?-1:1),depth,i:(flip?'eb':'ea')+id});
      }
    };
    edgesAgainst(A,B,false);edgesAgainst(B,A,true);
  }
  for(const f of reduce(found,6)){ const c=addContact(A,B,f.p,f.n,f.depth,0.7,A.o.id+B.o.id+f.i,A.o); c.other=B.o; }
}
function wakeBody(o){ if(o.rest){ o.rest=false; o.calmT=0; } }
function isAnchored(o){return !!o.anchorImpulse&&!o.uprooted;}
// El anclaje recibe el momento del impulso resuelto respecto al pie del poste.
function releaseImpactAnchors(awake){
  for(const c of contacts){
    const d=isAnchoredBody(c.a)?c.a:isAnchoredBody(c.b)?c.b:null;
    if(!d||c.depth<0)continue;
    const speed=-relVel(c,_rv).dot(c.n);if(speed<=0)continue;
    const other=d===c.a?c.b:c.a,r=d===c.a?c.ra:c.rb;
    const invMass=1/d.o.mass+_g.copy(r).cross(c.n).lengthSq()/d.o.inertia+
      (other?.im||0)+angTerm(other,d===c.a?c.rb:c.ra,c.n);
    const arm=_g.copy(c.p).sub(d.o.mesh.position).cross(c.n).length();
    if(speed*arm/invMass<d.o.anchorImpulse)continue;
    // Al ceder, el mismo solver reparte el impulso una sola vez entre ambas masas.
    d.o.uprooted=true;wakeBody(d.o);d.im=1/d.o.mass;d.ii=1/d.o.inertia;
    awake.push(d);
  }
}
function isAnchoredBody(d){return d?.o&&isAnchored(d.o);}
function resolveAnchors(dt){
  const loads=new Map();
  for(const c of contacts){
    if(!c.jn||!(c.a?.o?.anchorImpulse||c.b?.o?.anchorImpulse))continue;
    for(const [d,sign] of [[c.a,1],[c.b,-1]]){
      const o=d?.o;if(!o||!isAnchored(o))continue;
      const j=_P.copy(c.n).multiplyScalar(c.jn).add(c.ft).multiplyScalar(sign);
      let load=loads.get(o);if(!load){load={bend:V3()};loads.set(o,load);}
      load.bend.add(_g.copy(c.p).sub(o.mesh.position).cross(j));

    }
  }
  // Flexión elástica respecto del pie, también al retirar la carga.
  for(const o of BODIES){
    if(!isAnchored(o))continue;
    const load=loads.get(o);if(!load&&!o.anchorBase)continue;
    if(!o.anchorBase)o.anchorBase=o.mesh.quaternion.clone();
    const target=_q1.copy(o.anchorBase);
    if(load&&load.bend.lengthSq()>1e-10){
      const moment=load.bend.length();
      target.premultiply(_q2.setFromAxisAngle(_g.copy(load.bend).divideScalar(moment),
        Math.min(0.18,moment/(dt*o.anchorImpulse)*0.016)));
    }
    o.mesh.quaternion.slerp(target,1-Math.exp(-12*dt));
    if(!load&&o.mesh.quaternion.angleTo(target)<0.0003){o.mesh.quaternion.copy(target);o.anchorBase=null;}
  }
  for(const [o,load] of loads){
    const yieldMoment=o.anchorImpulse;
    const m=load.bend.length();
    // Cede al golpe o por esfuerzo sostenido por encima del momento resistente.
    if(simTime-(o.anchorTime??-Infinity)>dt*2)o.anchorWear=0;
    o.anchorTime=simTime;
    // Un solo pico de reacción contra el suelo no cuenta como empuje sostenido.
    const overload=clamp(m/(dt*yieldMoment*18)-1,0,3);
    o.anchorWear=clamp((o.anchorWear||0)+dt*(overload||-2),0,1);
    if(o.anchorWear<1)continue;
    o.uprooted=true;wakeBody(o);o.calmT=0;
  }
}
/* ---- paso del mundo: velocidades -> contactos -> impulsos -> posiciones de cuerpos ---- */
/* Envolvente del MUNDO ENTERO para la red de seguridad de cuerpos
   (ver el clamp en la integración de solveWorld): llega hasta el
   fin de Laguna Seca más margen. NO es el borde de ningún mapa. */
const BODY_LIM_X=LAG.maxX+200, BODY_LIM_Z=LAG.maxZ+200;
const _rv=V3(),_P=V3(),_t=V3(),_g=V3();
const _bodyWater={};
let pairStep=0;
function solveWorld(dt,carSupports){
  if(!indexReady)indexSolids();indexReady=false;pairStep++;
  const carAsleep=!!car.asleep;
  carDyn.x=bodyCenter.copy(car.pos).add(centerOffset()); carDyn.v=car.vel; carDyn.w=car.angVel; carDyn.im=carAsleep||car.pinned?0:1/vehicleMass();
  carDyn.pv.set(0,0,0); carDyn.pw.set(0,0,0);
  contacts.length=0;
  const list=solverBodies,awake=solverAwake,hanging=solverPinned;
  list.length=awake.length=hanging.length=0;
  for(const o of BODIES){
    if(o.dead)continue;
    const grabbed=typeof rockGrab!=='undefined'&&rockGrab.active&&rockGrab.rock===o;
    if(grabbed){ wakeBody(o); o.uprooted=true; }
    if(o.pin||o.rest&&o.onCar&&!carAsleep)wakeBody(o);
    const d=bodyDyn(o); d.grabbed=grabbed; list.push(d);
    // Un objeto dormido se reactiva si el agua recién llegada logra levantarlo.
    if(!d.im&&o.rest&&!isAnchored(o)){
      const level=waterSurfaceAt(d.x.x,d.x.z),r=o.waterRadius||d.sh.rad*0.8;
      const submerged=clamp((level-d.x.y+r)/(2*r),0,1);
      if(submerged*1000*(o.displacement||o.mass/o.dens)>o.mass*1.02){
        wakeBody(o);d.im=1/o.mass;d.ii=1/o.inertia;
      }
    }
    if(!d.im)continue;
    awake.push(d); o.ground=false; o.onCar=false;
    d.v.y-=9.81*dt;
    // El arrastre amortigua la velocidad relativa al fluido. Una pieza libre
    // deriva con la corriente y genera la estela en su propio centro de masa.
    const water=sampleWater(_bodyWater,d.x.x,d.x.z), radius=o.waterRadius||d.sh.rad*0.8;
    const bottom=d.x.y-radius, f=clamp((Math.min(water.level,bottom+2*radius)-Math.max(bottom,water.bed))/(2*radius),0,1);
    const capacity=o.displacement||o.mass/o.dens;
    recordImmersion(waterProbe(o),water,d.x.x,d.x.z,bottom,f*capacity,capacity,Math.max(0.25,radius),0,d.v.y);
    if(f>0){
      d.v.y+=9.81*f*Math.min(1000*capacity/o.mass,1.6)*dt;
      const drag=1-Math.exp(-2.2*f*dt);
      d.v.x+=(water.vx-d.v.x)*drag;d.v.z+=(water.vz-d.v.z)*drag;d.v.y*=1-drag;
      d.w.multiplyScalar(Math.exp(-2*f*dt));
    }
    if(d.grabbed){
      _g.copy(rockGrab.local).applyQuaternion(d.q).add(o.mesh.position); // punto agarrado
      const r=_g.clone().sub(d.x), pv=d.w.clone().cross(r).add(d.v);
      const F=rockGrab.target.clone().sub(_g).multiplyScalar(42).addScaledVector(pv,-11.6);
      const aMax=9.81*(1.06+0.55*(900/(o.mass+900))); if(F.length()>aMax)F.setLength(aMax);
      impulse(d,r,F.multiplyScalar(o.mass*dt),1,d.v,d.w);
      d.w.multiplyScalar(Math.exp(-1.5*dt));
    }
  }
  for(const d of awake){
    d.processedPairStep=pairStep;
    contactCar(d); contactGround(d); contactStatic(d);
    for(const candidate of solidsNear(d.x,d.sh.rad)){
      const e=candidate.dyn;
      if(e===d||(e.im&&e.processedPairStep===pairStep))continue;
      const rr=d.sh.rad+e.sh.rad; if(d.x.distanceToSquared(e.x)>=rr*rr)continue;
      const n0=contacts.length; contactPair(d,e);
      if(contacts.length>n0&&!e.im){
        const sp=d.v.length();
        if(sp>0.15&&e.o.rock){
          // Su masa debe participar YA en el impulso, incluso si estaba dormida.
          wakeBody(e.o);e.im=1/e.o.mass;e.ii=1/e.o.inertia;awake.push(e);
        }else if(sp>0.15&&!isAnchored(e.o))wakeBody(e.o);
      }
    }
  }
  /* el coche en marcha también toca cuerpos dormidos */
  if(!carAsleep)for(const d of list){
    if(d.im)continue;
    const n0=contacts.length; contactCar(d);
    if(contacts.length===n0)continue;
    if(isAnchored(d.o))continue;
    wakeBody(d.o);
    if(!d.o.rest){ d.im=1/d.o.mass; d.ii=1/d.o.inertia; }
  }
  /* topes duros del coche contra el suelo (suspensión a fondo, panza, techo) */
  if(!carAsleep&&carSupports)for(const s of carSupports)
    addContact(carDyn,s.body?s.body.dyn:null,s.p,s.n,s.depth,s.mu,s.key,null).support=true;

  tyreSideContacts();
  releaseImpactAnchors(awake);
  /* preparar + warm start */
  for(const c of contacts){
    c.kn=(c.a?c.a.im:0)+(c.b?c.b.im:0)+angTerm(c.a,c.ra,c.n)+angTerm(c.b,c.rb,c.n);
    c.bias=Math.min(0.9,Math.max(0,c.depth-0.008)*0.2/dt);
    relVel(c,_rv); c.vn0=_rv.dot(c.n);
    const sa=c.a?.o?.stone,sb=c.b?.o?.stone;
    let bounce=0.12;
    if(sa||sb){
      const stone=sa||sb;
      c.mu*=Math.sqrt((sa&&sb?Math.sqrt(sa.friction*sb.friction):stone.friction)/0.7);
      bounce=sa&&sb?Math.min(sa.bounce,sb.bounce):stone.bounce;
      if(c.ground&&c.vn0<-2)bounce/=1+8*TERRAINS[zoneAt(c.p.x,c.p.z)].deform;
    }
    c.target=c.vn0<-2?-bounce*c.vn0:0;
    // Durante el plegado, el cuerpo conserva la velocidad normal necesaria
    // para recorrer la abolladura. Todos los puntos del panel usan su material.
    if(damageOn&&c.withCar&&c.vn0<-1.6&&c.kn>0&&
       simTime-(c.pair.lastCar??-Infinity)>.15){
      const inward=c.n.clone().negate().applyQuaternion(_q1.copy(car.quat).invert());
      const zone=zoneOf(c.carLocal,inward), speed=-c.vn0;
      const modulus=impactModulus(bodyMat(c.pair),c.pair);
      const travel=crushResponse(zone,.5*speed*speed/c.kn,modulus);
      if(zone!=='bajos'&&travel>=.012){
        const span=spec.structure?.panelSpan??spec.wid*.22;
        const remaining=panelStroke(zone,c.carLocal,span,shellMaterial(zone))-
          (existingDent(c.carLocal,inward)?.depth||0);
        const stroke=Math.max(0,Math.min(travel,remaining));
        if(stroke>=.012)c.target=-Math.min(speed*.75,stroke/clamp(.045+.045*travel,.05,.105));
      }
    }
    if(c.depth<0)c.target=Math.min(0,c.target)+c.depth/dt; // contacto especulativo: aún hay hueco
  }
  for(const c of contacts){
    const w=warm.get(c.key); if(!w||c.vn0<-1||w.kn!==undefined&&Math.abs(w.kn-c.kn)>Math.max(.001,c.kn*.25))continue;
    c.jn=w.jn*0.9; c.ft.copy(w.ft).addScaledVector(c.n,-w.ft.dot(c.n)).multiplyScalar(0.9);
    _P.copy(c.n).multiplyScalar(c.jn).add(c.ft);
    impulse(c.a,c.ra,_P,1,c.a&&c.a.v,c.a&&c.a.w); impulse(c.b,c.rb,_P,-1,c.b&&c.b.v,c.b&&c.b.w);
  }
  const apply=(c,P,pseudo)=>{
    if(c.a)impulse(c.a,c.ra,P,1,pseudo?c.a.pv:c.a.v,pseudo?c.a.pw:c.a.w);
    if(c.b)impulse(c.b,c.rb,P,-1,pseudo?c.b.pv:c.b.v,pseudo?c.b.pw:c.b.w);
  };
  for(const d of awake)if(d.o.pin)hanging.push(d);
  for(let it=0;it<12;it++){
    for(const d of hanging)solvePin(d,dt);
    for(const c of contacts){
    if(c.kn<=0)continue;
    relVel(c,_rv);
    const old=c.jn; c.jn=Math.max(0,old+(c.target-_rv.dot(c.n))/c.kn);
    if(c.jn!==old)apply(c,_P.copy(c.n).multiplyScalar(c.jn-old),false);
    relVel(c,_rv); _t.copy(_rv).addScaledVector(c.n,-_rv.dot(c.n));
    const vt=_t.length();
    if(vt>1e-6){
      _t.divideScalar(vt);
      const kt=(c.a?c.a.im:0)+(c.b?c.b.im:0)+angTerm(c.a,c.ra,_t)+angTerm(c.b,c.rb,_t);
      const nf=_frictionTrial.copy(c.ft).addScaledVector(_t,-vt/kt), lim=c.mu*c.jn;
      const len2=nf.lengthSq();
      if(len2>lim*lim)nf.multiplyScalar(lim/Math.sqrt(len2));
      apply(c,_P.copy(nf).sub(c.ft),false); c.ft.copy(nf);
    }
    /* corrección de penetración (pseudo-velocidades) */
    const bias=c.bias;
    if(bias>0){
      relVel(c,_rv,true);
      const o2=c.jp; c.jp=Math.max(0,o2+(bias-_rv.dot(c.n))/c.kn);
      if(c.jp!==o2)apply(c,_P.copy(c.n).multiplyScalar(c.jp-o2),true);
    }
  }
  }
  warm.clear();
  for(const c of contacts){
    if(c.vn0<-2.5&&c.jn>1)lastContactDetail=simTime;
    warm.set(c.key,{kn:c.kn,jn:c.jn,ft:c.ft.clone()});
    // Trabajo tangencial del contacto: una pieza que arrastra su borde corta
    // terreno solo dentro de la capacidad plástica y profundidad alcanzable.
    if(c.ground&&c.a.o.kind==='debris'&&c.jn>0&&c.ft.lengthSq()>0.01){
      relVel(c,_rv);_rv.addScaledVector(c.n,-_rv.dot(c.n));
      const slip=_rv.length(),work=-c.ft.dot(_rv);
      if(slip>0.35&&work>0.2&&TERRAINS[zoneAt(c.p.x,c.p.z)].deform>0.01)
        breakSoil(c.p.x,c.p.z,c.p.y-0.015,work,_rv.x/slip,_rv.z/slip,Math.max(0.015,Math.min(0.22,c.a.o.R*0.08)));
    }
    if(c.ground&&c.jn>0&&c.vn0<0){
      c.a.groundWork+=normalWork(c);
      if(!c.a.impactContact||c.vn0<c.a.impactContact.vn0)c.a.impactContact=c;
    }
  }
  for(const c of contacts){
    const o=c.a?.o?.pin?c.a.o:c.b?.o?.pin?c.b.o:null;
    if(o&&c.vn0<-1.5&&normalWork(c)>o.mass*2.5)o.pin=null;
  }
  if(damageOn)for(const c of contacts){
    if(!c.wheel||c.vn0>=-3||!c.jn||simTime-(c.wheel.lastStrike??-Infinity)<0.12)continue;
    const speed=Math.sqrt(2*normalWork(c)/Math.max(1,vehicleMass()*0.09));
    if(speed<2.8)continue;
    c.wheel.lastStrike=simTime;
    strikeWheel(c.wheel,speed,c.n.clone().applyQuaternion(car.quat.clone().invert()),!c.b||c.b.o.rock||c.b.o.kind==='debris');
  }
  resolveAnchors(dt);
  carReactions(dt,carAsleep);
  rockImpactSounds();
  const stoneHits=collectStoneHits();
  updatePinned(dt);

  /* integrar y dormir cuerpos */
  for(const d of awake){
    const o=d.o;
    if(o.ground){ // resistencia a la rodadura
      const soft=sampleTerrain(d.x.x,d.x.z).deform>=0.1;
      d.w.multiplyScalar(Math.exp(-(soft?3:0.8)*dt));
    }
    if(d.v.length()>40)d.v.setLength(40); if(d.w.length()>20)d.w.setLength(20);
    d.x.addScaledVector(_g.copy(d.v).add(d.pv),dt);
    _g.copy(d.w).add(d.pw); const wl=_g.length();
    if(wl>1e-5)d.q.premultiply(_q1.setFromAxisAngle(_g.divideScalar(wl),wl*dt)).normalize();
    const floor=groundHeight(d.x.x,d.x.z);
    if(d.x.y<floor-d.sh.rad*0.6){ d.x.y=floor; if(d.v.y<0)d.v.y=0; }
    /* Red contra un cuerpo disparado al infinito, con la envolvente
       del mundo entero — antes clampaba a ±87 (el mapa de origen) y
       teletransportaba a ese cuadrado cada roca/cono/cartel de
       situación spawneado en la recta, el óvalo o Laguna Seca en su
       primer paso de física: por eso las situaciones «dejaban de
       funcionar» fuera del mapa de origen. Los spawns ya son
       relativos al coche (sitTopY/makeRock/sitSpawnRock, 13-ui) y
       no suponen coordenadas: con la envolvente correcta funcionan
       en todas partes sin tocar nada más. */
    if(Math.abs(d.x.x)>BODY_LIM_X){d.x.x=Math.sign(d.x.x)*BODY_LIM_X;d.v.x*=-0.3;}
    if(Math.abs(d.x.z)>BODY_LIM_Z){d.x.z=Math.sign(d.x.z)*BODY_LIM_Z;d.v.z*=-0.3;}
    o.mesh.position.copy(o.com).applyQuaternion(d.q).negate().add(d.x);
    o.x=d.x.x; o.z=d.x.z; o.y=o.mesh.position.y;
    /* asentamiento en suelo blando por su propio peso */
    if(o.ground){
      const impact=d.impactContact?-d.impactContact.vn0:0;
      if(impact>1.6&&simTime-(o.lastThud||-9)>0.3){ o.lastThud=simTime; bodyGroundImpact(o,impact,d.impactContact.p,Math.min(d.groundWork,0.5*o.mass*impact*impact)); }
      const t=sampleTerrain(d.x.x,d.x.z), st=bodySinkTarget(o,t);
      if(st>o.sink)o.sink=lerp(o.sink,st,1-Math.exp(-1.6*dt));
      const da=deformAt(d.x.x,d.x.z); o.carved=da;
      if(t.deform>0.01&&o.sink-o.carved>0.02){ carveBowl(d.x.x,d.x.z,Math.max(0.32,o.R*0.5),o.sink); o.carved=o.sink; }
    }
    const calm=!d.grabbed&&d.v.lengthSq()<0.006&&d.w.lengthSq()<0.015&&(o.ground||o.onCar||contacts.some(c=>c.a===d||c.b===d));
    o.calmT=calm?o.calmT+dt:0;
    if(o.calmT>0.6&&!o.onCar){ o.rest=true; o.vel.set(0,0,0); o.ang.set(0,0,0); }
  }
  fractureContacts(stoneHits);
}
/* lo que el coche recibe: daño por impacto, aplastamiento por peso, despertar */
function normalWork(c){
  if(c.vn0>=0||c.jn<=0)return 0;
  relVel(c,_rv);
  return 0.5*c.jn*Math.max(0,-c.vn0-_rv.dot(c.n));
}
function carReactions(dt,carAsleep){
  const pairs=new Map();
  for(const c of contacts){
    if(!c.withCar||c.depth<0||c.jn<=0)continue;
    let g=pairs.get(c.pair); if(!g)pairs.set(c.pair,g={J:0,energy:0,v:0,c});
    g.J+=c.jn;
    g.energy+=normalWork(c);
    if(-c.vn0>g.v){g.v=-c.vn0;g.c=c;}
  }
  car._loadOnBody=0;
  // cada contacto con el coche puede arañar: cuenta el deslizamiento, el filo y la fuerza
  for(const c of contacts){
    if(!c.withCar||!c.sharp||c.jn<=0)continue;
    const o=c.pair, mat=o.kind==='debris'?'metal':bodyMat(o); if(!mat)continue;
    relVel(c,_rv); _rv.addScaledVector(c.n,-_rv.dot(c.n));
    const slide=_rv.length(); if(slide<0.25)continue;
    scrape(o.id,c.carLocal,_rv.clone().applyQuaternion(_q1.copy(car.quat).invert()),slide,mat,c.sharp,c.jn/dt*2);
  }
  for(const [o,g] of pairs){
    const c=g.c; o.onCar=true;
    if(carAsleep&&o.vel.length()>0.15){ car.asleep=false; car.restT=0; }
    const nCar=_t.copy(c.n).negate().applyQuaternion(_q1.copy(car.quat).invert()).clone(); // hacia dentro del coche
    const local=c.carLocal.clone();
    o.force=lerp(o.force||0,g.J/dt,1-Math.exp(-dt/0.12)); car._loadOnBody+=o.force;
    const mat=o.kind==='debris'?'metal':bodyMat(o);
    const fresh=simTime-(o.lastCar===undefined?-9:o.lastCar)>0.15;
    o.lastCar=simTime;
    if(fresh&&mat==='wood'&&g.v>.35&&g.J>0)playWoodContact(g.v,o.mass);
    if(g.v>1.6&&fresh){ if(o.sit)sitHitT=simTime; damageAt(local,nCar,g.v,mat,o.mass,Math.min(g.energy,0.5*(vehicleMass()*o.mass/(vehicleMass()+o.mass))*g.v*g.v),o); o.force=0; }
    else if(damageOn&&!isAnchored(o)&&c.n.y>0.4){ // peso sostenido por encima de la resistencia del panel
      const Fy=panelYield(zoneOf(local,nCar));
      if(o.force>Fy){
        o.crushAcc=(o.crushAcc||0)+0.3*clamp(o.force/Fy-1,0.1,1.5)*dt;
        if(o.crushAcc>0.04){
          if(o.sit)sitHitT=simTime;
          yieldPanel(zoneOf(local,nCar),local,nCar,o.crushAcc);
          if(o.kind!=='rock')playImpactSound(2.5);
          o.crushAcc=0;
        }
      }
    }
  }
}
/* ======== SONIDO DE IMPACTO DE LAS ROCAS (golpes entre cuerpos) ========
   Los golpes roca↔suelo ya suenan en bodyGroundImpact. Este pase
   cubre el resto de pares del solver unificado: roca↔coche,
   roca↔roca, roca↔cono, roca↔señal, roca↔restos y roca↔muro/árbol
   (contactos estáticos). Lee vn0 — la velocidad de acercamiento
   ANTES del impulso, ya calculada en la preparación de contactos —
   así el volumen sigue la energía real del golpe. Anti-spam: el
   solver corre a 240 Hz, así que cada roca tiene su propio
   enfriamiento (0,13 s de simTime) y el pase entero suena como
   máximo 3 golpes por subpaso; los contactos con el suelo se
   saltan (son de bodyGroundImpact) y un roce lento no suena. */
function rockImpactSounds(){
  if(typeof playRockImpact!=='function')return;
  let played=0;
  for(const c of contacts){
    if(played>=3)break;
    if(c.ground||c.vn0>-1.15)continue;
    const ao=c.a&&c.a.o, bo=c.b&&c.b.o;
    const rocks=[];
    if(ao&&ao.kind==='rock')rocks.push(ao);
    if(bo&&bo.kind==='rock'&&bo!==ao)rocks.push(bo);
    for(const rock of rocks){
      if(played>=3)break;
      if(simTime-(rock._sndT===undefined?-9:rock._sndT)<0.13)continue;
      rock._sndT=simTime;
      playRockImpact(clamp(-c.vn0,1.15,11),rock.mass,car.pos.distanceTo(c.p));
      played++;
    }
  }
}
/* Una carga de varias veces el peso del coche encima lo deja aplastado contra el suelo:
   no puede moverlo (ni el motor ni el empuje de la propia piedra) hasta que se la quiten. */
function updatePinned(dt){
  const grabbed=typeof carGrab!=='undefined'&&carGrab.active;
  let heavy=false;
  for(const o of BODIES){
    if(o.dead||!o.onCar||o.mass<4*vehicleMass()||(typeof rockGrab!=='undefined'&&rockGrab.active&&rockGrab.rock===o))continue;
    const l=_g.copy(o.dyn.x).sub(car.pos).applyQuaternion(_q1.copy(car.quat).invert());
    if(l.y>0.8&&Math.abs(l.x)<spec.wid/2+o.R*0.4&&Math.abs(l.z)<spec.len/2+o.R*0.4){heavy=true;break;}
  }
  car.pinT=heavy&&!grabbed?Math.min(0.8,(car.pinT||0)+dt):Math.max(0,(car.pinT||0)-dt*2);
  car.pinned=!grabbed&&(car.pinned?car.pinT>0.1:car.pinT>0.35);
}
/* trabajo por fotograma (la física de cuerpos corre dentro de physicsStep) */
function stepBodies(dt){
  for(const o of BODIES){
    if(o.dead||!o.rest||o.onCar||isAnchored(o))continue;
    o.checkT=(o.checkT||Math.random()*0.3)-dt; if(o.checkT>0)continue; o.checkT=0.3;
    const d=bodyDyn(o); // ¿sigue apoyado? (surco excavado debajo, apoyo retirado)
    let gap=1e9; for(const lp of d.sh.V){const p=lp.clone().applyQuaternion(d.q).add(d.x); gap=Math.min(gap,p.y-groundHeight(p.x,p.z));}
    if(gap<0.07)continue;
    if(!BODIES.some(q=>q!==o&&!q.dead&&q.rest&&q.mesh.position.y<o.mesh.position.y&&q.mesh.position.distanceTo(o.mesh.position)<(q.R+o.R)*1.05))wakeBody(o);
  }
}
const obstacles=[], walls=[], cones=[];
// Centro de presión por cara: dos puntos a igual profundidad en extremos
// opuestos se equilibran. Así un choque simétrico no inventa un par de giro.
const wallBasis=new THREE.Matrix4();
const wallFaces=Array.from({length:6},()=>({sum:V3(),weight:0,depth:0}));
const wallNormals=[V3(1,0,0),V3(-1,0,0),V3(0,1,0),V3(0,-1,0),V3(0,0,1),V3(0,0,-1)];
function collideWall(b){
  const S=shellPoints();if(!S)return;
  for(const face of wallFaces){face.sum.set(0,0,0);face.weight=0;face.depth=0;}
  const cy=(b.top+b.y)*.5,hy=(b.top-b.y)*.5;
  // Proyectar la caja en los ejes del coche para omitir filas enteras.
  // Los valores absolutos dan su extensión incluso si el coche está volcado.
  const inv=_q1.copy(car.quat).invert();
  _cP.set(b.x-car.pos.x,cy-car.pos.y,b.z-car.pos.z).applyQuaternion(inv);
  const e=wallBasis.makeRotationFromQuaternion(inv).elements;
  const rx=Math.abs(e[0])*b.hx+Math.abs(e[4])*hy+Math.abs(e[8])*b.hz;
  const rz=Math.abs(e[2])*b.hx+Math.abs(e[6])*hy+Math.abs(e[10])*b.hz;
  const grid=S.grid;
  const x0=clamp(Math.floor((_cP.x-rx-grid.x)/grid.cell),0,grid.nx-1),x1=clamp(Math.floor((_cP.x+rx-grid.x)/grid.cell),0,grid.nx-1);
  const z0=clamp(Math.floor((_cP.z-rz-grid.z)/grid.cell),0,grid.nz-1),z1=clamp(Math.floor((_cP.z+rz-grid.z)/grid.cell),0,grid.nz-1);
  for(let row=z0;row<=z1;row++)for(let i=grid.offsets[row*grid.nx+x0],end=grid.offsets[row*grid.nx+x1+1];i<end;i+=3){
    _cL.fromArray(S,i);_cP.copy(_cL).applyQuaternion(car.quat).add(car.pos);
    const x=_cP.x-b.x,y=_cP.y-cy,z=_cP.z-b.z;
    const dx=b.hx-Math.abs(x),dy=hy-Math.abs(y),dz=b.hz-Math.abs(z);
    if(dx<=0||dy<=0||dz<=0)continue;
    const depth=Math.min(dx,dy,dz);
    const f=wallFaces[depth===dz?(z>0?4:5):depth===dx?(x>0?0:1):(y>0?2:3)];
    f.sum.addScaledVector(_cL,depth);f.weight+=depth;f.depth=Math.max(f.depth,depth);
  }
  let best=0;
  for(let i=1;i<6;i++)if(wallFaces[i].weight>wallFaces[best].weight)best=i;
  const face=wallFaces[best];if(!face.weight)return;
  const p=face.sum.multiplyScalar(1/face.weight);
  _cP.copy(p).applyQuaternion(car.quat).add(car.pos);
  const edge=best>=4?b.hx-Math.abs(_cP.x-b.x):b.hz-Math.abs(_cP.z-b.z);
  hitResponse(p,wallNormals[best],face.depth,'cement',edge<.2?1:.4);
}
function collideWorld(dt){
  /* This box is ONLY the car's proxy against STATICS (trunks,
     posts, walls below): y1 reaches the roof (bodyH+0.4, cabin
     +0.62 / open +0.15) so a post cannot clip the cabin.
     Dynamic BODIES no longer use this box at all — the bodies
     loop further down tests them against the real shell
     triangles (sphereCarHit), exactly like bodyStrikeCar. */
  const hw=spec.wid/2, hl=spec.len/2, y0=-0.38, y1=spec.bodyH+0.4+(spec.cabin?0.62:0.15);
  _cQ.copy(car.quat).invert(); const inv=_cQ.clone();
  // trunks and posts (STATICS: infinite mass) against the oriented body box
  for(const o of obstacles){
    if(o.rock)continue; // rocks are dynamic bodies: handled by the bodies loop below
    const dx=o.x-car.pos.x, dz=o.z-car.pos.z;
    if(dx*dx+dz*dz>(hl+o.r+0.6)**2)continue;
    const cy=o.top!==undefined?clamp(car.pos.y,o.y,o.top):o.y;
    _cL.set(dx,cy-car.pos.y,dz).applyQuaternion(inv);
    _cP.set(clamp(_cL.x,-hw,hw),clamp(_cL.y,y0,y1),clamp(_cL.z,-hl,frameState?.split?frameState.z:hl));
    _cB.copy(_cP).sub(_cL); let d=_cB.length();
    if(d>=o.r)continue;
    if(d<1e-4){_cB.set(-_cL.x,0,-_cL.z);d=0;}
    const pt=_cP.clone(), n=_cB.normalize().applyQuaternion(car.quat).clone();
    hitResponse(pt,n,o.r-d,'wood'); // trees and posts: wood scrapes, softer than rock
  }
  for(const wall of walls){
    if(Math.abs(car.pos.x-wall.x)>wall.hx+hl+0.5||Math.abs(car.pos.z-wall.z)>wall.hz+hl+0.5)continue;
    collideWall(wall);
  }
  // (cones are bodies now: the bodies loop above knocks them by mass, stepBodies integrates them)
}
/* ======== MECHANICAL DAMAGE: wheels and parts that come off ======== */
const debris=[], partsLost={bumperF:false,hood:false,bumperR:false};
/* Marca de las situaciones de prueba (13-ui): las rocas que spawnea
   el panel nacen con o.sit=true. Una pieza desprendida hereda la
   marca SOLO por causa, nunca por mera presencia: si el daño que la
   soltó vino de un cuerpo sit — el pase de contactos anota sitHitT
   cuando un cuerpo sit impacta o aplasta el coche — o si la soltó
   el propio panel («Perder una rueda» marca su pieza en el acto en
   13-ui; «Motor muerto» arma la ventana acotada sitDebrisT porque
   su desprendimiento se difiere vía pendingParts). Una pieza
   perdida en un choque ajeno, aunque haya una roca de situación
   tirada en el mundo, NO se marca. clearSitRemains borra SOLO los
   cuerpos marcados: las rocas, conos y señales del mundo, el
   vehículo y su daño quedan intactos. */
let sitDebrisT=-1e9, sitHitT=-1e9;
const PART_NAMES={bumperF:'parachoques delantero',hood:'capó',bumperR:'parachoques trasero'};
const pendingParts=[];
function addDebris(obj,vel,radius,spin,mass){
  scene.add(obj);
  /* Detached parts are bodies too: they join the registry and
     collide with rocks, cones, signs, the car and statics via
     the same passes (their own stepDebris keeps water buoyancy
     and ground handling, which are environment, not pair cases). */

  const piece=initBody({obj,mesh:obj,v:vel,vel,r:radius,R:radius,spin,ang:spin,rest:false,kind:'debris',
    mass:mass??(radius>0.2?24:15),cy:0,cyEff:0,holdMul:1,restOff:0,x:obj.position.x,z:obj.position.z,y:obj.position.y});
  piece.sit=(simTime-sitHitT>=0&&simTime-sitHitT<0.5)||(simTime-sitDebrisT>=0&&simTime-sitDebrisT<2); // resto de situación solo si la causa fue una situación (ver sitHitT/sitDebrisT)
  debris.push(piece);return piece;
}
function loseWheel(i){
  const w=car.wheels[i]; if(w.lost)return;
  w.lost=true; w.health=0; car.asleep=false;
  playMetalCrash(0.45);
  const g=vehMesh.wheelGroups[i]; vehMesh.grp.updateMatrixWorld(true);
  const copy=g.spinG.clone(true);
  // El golpe se resuelve antes del dibujo: usa la posición física de la maza.
  copy.position.copy(w.local);copy.position.y-=spec.travel+0.18-w.compression;
  copy.position.applyQuaternion(car.quat).add(car.pos);
  g.spinG.getWorldQuaternion(copy.quaternion);
  const velocity=pointVelocity(V3(),copy.position.clone().sub(car.pos));
  const axle=V3(1,0,0).applyQuaternion(copy.quaternion);
  const piece=addDebris(copy,velocity,spec.radius*0.8,axle.multiplyScalar(-w.omega).add(car.angVel));
  separateMass(piece,copy.position.clone().sub(car.pos).applyQuaternion(car.quat.clone().invert()));
  // La cubierta conserva su volumen efectivo y su historial al separarse.
  piece.displacement=tyreWidth(w)*Math.PI*spec.radius**2*0.7*0.8;
  piece.waterRadius=spec.radius;piece.waterProbe=w.waterProbe;w.waterProbe=null;

}
// Deformación permanente por esquina. El desplazamiento del anclaje se
// aplica a la geometría que consultan tanto suspensión como colisiones.
const healthyCorner=Object.freeze({rail:0,dx:0,dy:0,dz:0,toe:0,rim:0,spring:1,leak:0});
function setCorner(w,state){
  if(!w.origin)w.origin=w.local.clone();
  w.corner=state;w.local.copy(w.origin);w.local.x+=state.dx;w.local.y+=state.dy;w.local.z+=state.dz;warpFrame(w.local);
}
function tyreRadius(w){return spec.radius*(0.76+0.24*(w.pressure??1));}
function loadFrame(local,dir,depth){
  if(depth<0.045)return;
  for(const w of car.wheels){
    const base=w.origin||w.local,side=Math.sign(base.x);
    const along=(local.z-base.z)/(spec.wheelbase*0.62),across=(local.x-base.x)/(spec.track*0.80);
    const bend=Math.max(0,depth-0.045)*Math.exp(-along*along-across*across);
    if(bend<0.004)continue;
    const c=w.corner||healthyCorner,vertical=Math.abs(dir.y),lateral=Math.abs(dir.x);
    setCorner(w,{...c,rail:clamp(c.rail+bend,0,1),
      dx:clamp(c.dx+bend*(dir.x*0.11-side*vertical*0.045),-0.15,0.15),
      dy:clamp(c.dy+bend*dir.y*0.14,-0.18,0.18),dz:clamp(c.dz+bend*dir.z*0.14,-0.18,0.18),
      toe:clamp(c.toe+bend*(side*vertical*0.06+dir.x*0.12),-0.3,0.3),
      spring:clamp(c.spring-bend*vertical*0.55,0,1)});
    if(!w.lost)w.damper=Math.max(0,(w.damper??100)-bend*(vertical*55+lateral*10));
  }
}
function strikeWheel(w,speed,dir,hard){
  if(w.lost||speed<2.8)return;
  const c=w.corner||healthyCorner,load=Math.min(1.5,(speed-2.8)/9);
  const side=Math.sign(w.local.x),lateral=Math.abs(dir.x),vertical=Math.abs(dir.y);
  setCorner(w,{...c,toe:clamp(c.toe+(dir.x+side*dir.z*0.35)*load*0.12,-0.3,0.3),
    rim:clamp(c.rim+load*(0.12+0.38*lateral),0,1),
    spring:clamp(c.spring-load*(0.22*vertical+0.09),0,1),
    leak:Math.max(c.leak,hard&&speed>6?Math.min(0.8,(speed-6)*(0.025+0.04*lateral)):0)});
  w.damper=Math.max(0,(w.damper??100)-load*(10+35*vertical));
}
function mechanicalHit(local,speed,dir=V3(0,0,1),mat){
  car.wheels.forEach((w,i)=>{
    if(w.lost)return;
    const near=Math.hypot(local.x-w.local.x,(local.z-w.local.z)*0.8);
    if(near<1.05&&local.y<w.local.y+spec.radius*1.5){
      strikeWheel(w,speed*(1-near*0.45),dir,['rock','metal','cement'].includes(mat));
      w.health-=Math.max(0,speed-5.5)*10*(1.2-near*0.5);
      if(w.health<=0)loseWheel(i);
    }
  });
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
function sectionCollider(group){
  const bounds=new THREE.Box3(),boxes=Array.from({length:4},()=>new THREE.Box3());
  const wheels=[],v=V3();
  for(const mesh of group.children){
    if(mesh.userData.sectionWheel){wheels.push(mesh);continue;}
    mesh.geometry.computeBoundingBox();bounds.union(mesh.geometry.boundingBox);
  }
  const length=Math.max(0.01,bounds.max.z-bounds.min.z);
  for(const mesh of group.children){
    if(mesh.userData.sectionWheel)continue;
    const pos=mesh.geometry.attributes.position;
    for(let i=0;i<pos.count;i++){
      v.fromBufferAttribute(pos,i);
      boxes[clamp(Math.floor(4*(v.z-bounds.min.z)/length),0,3)].expandByPoint(v);
    }
  }
  const hulls=[];
  boxes.forEach((box,i)=>{
    if(box.isEmpty())return;
    box.min.z=bounds.min.z+i*length/4;box.max.z=box.min.z+length/4;
    hulls.push(boxPts(box.min,box.max));
  });
  for(const wheel of wheels){
    const pts=[],r=wheel.userData.sectionWheel,secW=(spec.tyreW?spec.tyreW[1]:tire.width); // la sección que se parte es la trasera: su ancho manda
    for(let i=0;i<10;i++)for(const side of [-1,1]){
      const a=i*Math.PI/5;
      pts.push(V3(side*secW/2,r*Math.sin(a),r*Math.cos(a)).applyQuaternion(wheel.quaternion).add(wheel.position));
    }
    hulls.push(pts);
  }
  const size=bounds.getSize(V3());
  return {center:V3(),density:1800,gyration2:Math.max(0.04,size.lengthSq()/12),hulls};
}

function detachPart(name){
  const section=name==='frameSection';
  if(partsLost[name]||section&&(!frameState||frameState.split))return;
  updateDamageMesh();
  vehMesh.grp.updateMatrixWorld(true);
  const toGrp=new THREE.Matrix4().copy(vehMesh.grp.matrixWorld).invert(), M=new THREE.Matrix4(),box=hullBox();
  const meshes=bodyMeshes();
  for(const m of meshes){
    if(!m.userData.crush){m.geometry=subdivide(m.geometry,0.24);m.userData.crush=Float32Array.from(m.geometry.attributes.position.array);}
  }
  const H=box.max.y-box.min.y, L=box.max.z-box.min.z;
  const mount=section?{}:vehicleMounts().find(m=>m.part===name);
  if(!mount||box.isEmpty())return;
  const size=box.getSize(V3()), unit=V3(),lo=mount.min||[0,0,0],hi=mount.max||[1,1,1];
  function inside(c,n){
    if(section)return c.z>frameState.z;
    unit.copy(c).sub(box.min);
    for(let i=0;i<3;i++){
      const value=unit.getComponent(i)/Math.max(1e-5,size.getComponent(i));
      if(value<lo[i]||value>hi[i])return false;
    }
    return mount.up===undefined||n.y>mount.up;
  }
  if(section){
    frameState={...frameState,seam:true};dentVersion++;updateDamageMesh();
  }
  const piece=new THREE.Group(), a=V3(), b2=V3(), c2=V3(), mid=V3(), n=V3(), sum=V3(); let total=0;
  for(const m of meshes){
    M.multiplyMatrices(toGrp,m.matrixWorld);
    const base=m.userData.crush, cut=m.userData.cut||(m.userData.cut=new Map());
    const verts=[];
    for(let i=0;i<base.length;i+=9){
      if(cut.has(i))continue;
      a.fromArray(base,i).applyMatrix4(M); b2.fromArray(base,i+3).applyMatrix4(M); c2.fromArray(base,i+6).applyMatrix4(M);
      mid.copy(a).add(b2).add(c2).divideScalar(3);
      n.copy(c2).sub(b2).cross(_dmgP.copy(a).sub(b2)).normalize();
      if(!inside(mid,n))continue;
      // Selección en reposo; la pieza desprendida conserva su chapa abollada.
      const pos=m.geometry.attributes.position;
      a.fromBufferAttribute(pos,i/3).applyMatrix4(M);b2.fromBufferAttribute(pos,i/3+1).applyMatrix4(M);c2.fromBufferAttribute(pos,i/3+2).applyMatrix4(M);
      cut.set(i,name);
      for(const p of [a,b2,c2]){verts.push(p.x,p.y,p.z);sum.add(p);total++;}
    }
    if(verts.length){
      const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3)); g.computeVertexNormals();
      const src=Array.isArray(m.material)?m.material[0]:m.material, mat=src.clone(); mat.side=THREE.DoubleSide; mat.vertexColors=false;
      const pm=new THREE.Mesh(g,mat); pm.castShadow=true; piece.add(pm);
    }
  }
  if(!total)return;
  if(section){
    syncFrameUnderbody();
    // Clasificación en la pose original; ambas mitades heredan la misma flexión.
    for(const m of vehMesh.frameCopy.group.children){
      const base=m.userData.frameBase,pos=m.geometry.attributes.position,verts=[];
      for(let i=0;i<pos.count;i+=3){
        if((base[i*3+2]+base[i*3+5]+base[i*3+8])/3<=frameState.z)continue;
        for(let j=i;j<i+3;j++)verts.push(pos.getX(j),pos.getY(j),pos.getZ(j));
      }
      if(!verts.length)continue;
      const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));geo.computeVertexNormals();
      piece.add(new THREE.Mesh(geo,m.material));
    }
  }
  partsLost[name]=true; dentVersion++;
  if(name==='hood'&&hardware().engineBay!=='rearBlock'){
    const W=box.max.x-box.min.x;
    const baySide=new THREE.MeshStandardMaterial({color:0x26272a,roughness:0.6,metalness:0.6});
    /* El F1 NO lleva el motor de los otros coches: al perder la
       cubierta se ve su monocasco de carbono — bloque oscuro de
       carbono, sin la foto del vano Toyota. Los demás conservan
       la foto real en la cara superior (+y), como siempre. */
    const bayMat=hardware().engineBay!=='photo'
      ?new THREE.MeshStandardMaterial({color:0x17181b,roughness:0.5,metalness:0.35})
      :[baySide,baySide,engineTopMat(),baySide,baySide,baySide]; // box material order [+x,-x,+y,-y,+z,-z]: the real engine photo goes on the TOP (+y) face
    const bay=new THREE.Mesh(new THREE.BoxGeometry(W*0.62,H*0.2,L*0.2),bayMat);
    bay.position.set(0,box.min.y+H*0.34,box.min.z+L*0.17); bay.userData.engineBay=true; bay.userData.crush=true; vehMesh.grp.add(bay);
  }
  playMetalCrash(0.55);
  sum.divideScalar(total);
  piece.children.forEach(ch=>ch.geometry.translate(-sum.x,-sum.y,-sum.z));
  if(section){
    // Las ruedas aún montadas viajan con el tren trasero; las ya perdidas
    // conservan su cuerpo independiente y su masa ya fue descontada.
    car.wheels.forEach((w,i)=>{
      if(w.lost||w.local.z<=frameState.z)return;
      const wheel=vehMesh.wheelGroups[i].spinG.clone(true);
      wheel.userData.sectionWheel=tyreRadius(w);wheel.scale.setScalar(tyreRadius(w)/spec.radius);
      wheel.position.copy(w.local).sub(sum);wheel.position.y-=spec.travel+0.18-w.compression;
      wheel.rotation.set(-w.spinVis,-w.steer,0);piece.add(wheel);w.lost=true;w.contact=false;w.load=0;
    });
  }
  piece.position.copy(sum).applyQuaternion(car.quat).add(car.pos);
  piece.quaternion.copy(car.quat);
  const velocity=pointVelocity(V3(),piece.position.clone().sub(car.pos));
  const fraction=section?clamp((box.max.z-frameState.z)/L,0.20,0.68):0;
  const mass=section?vehicleMass()*fraction:Math.max(0.5,spec.mass*(mount.massFraction??0.01));
  const body=addDebris(piece,velocity,section?spec.len*fraction*0.55:0.12,car.angVel.clone(),mass);
  if(section)body.collider=sectionCollider(piece);
  separateMass(body,sum);
  if(section){
    body.frameSection=true;frameState={...frameState,split:true};car.engineDead=true;car.asleep=false;
    for(const p of debris)if(p.pin&&rearGone(p.pin.anchor.z))p.pin=null;
    syncFrameUnderbody();
  }else attachSurvivingPin(body,name,sum);
}
function stepDebris(dt){
  if(releaseDue!==null&&simTime+1e-9<releaseDue)return;
  releaseDue=null;
  while(pendingParts.length)detachPart(pendingParts.pop());
  if(frameState&&!frameState.split&&frameState.strain>=frameFailure())detachPart('frameSection');
}
/* Botón «Limpiar restos» del panel Situaciones: retira del mundo
   SOLO los cuerpos marcados sit (rocas spawneadas por el panel y
   piezas que esos impactos desprendieron). Sale del registro
   BODIES, de obstacles (el raycast del agarre) y de debris, suelta
   la roca si el agarre con el mouse la estaba sosteniendo, y purga
   los cuadros de la grabadora que lo referencian: sin la purga, al
   rebobinar la restauración lo repondría en BODIES sin malla en la
   escena (un cuerpo invisible que sigue chocando). NO toca el
   vehículo ni su daño: una rueda perdida sigue perdida, solo
   desaparece la pieza suelta que quedó tirada. */
function clearSitRemains(){
  const gone=new Set();
  for(let i=BODIES.length-1;i>=0;i--){
    const o=BODIES[i];
    if(!o.sit)continue;
    BODIES.splice(i,1); gone.add(o);
    const oi=obstacles.indexOf(o); if(oi>=0)obstacles.splice(oi,1);
    const di=debris.indexOf(o); if(di>=0)debris.splice(di,1);
    if(typeof rockGrab!=='undefined'&&rockGrab.rock===o){ rockGrab.active=false; rockGrab.pointerId=-1; rockGrab.rock=null; }
    scene.remove(o.mesh);
    if(o.kind==='rock'&&o.mesh.geometry)o.mesh.geometry.dispose(); // geometría única por roca spawneada; la de los restos es compartida con el vehículo y no se libera
  }
  // Un padre ya partido puede existir únicamente en capturas antiguas.
  if(typeof dvr!=='undefined')for(const fr of dvr.frames)for(const b of fr.bodies)if(b.o.sit)gone.add(b.o);
  if(!gone.size)return 0;
  if(typeof dvr!=='undefined'&&dvr.frames)for(const fr of dvr.frames)if(fr.bodies){
    // Las sondas de agua terminan con una entrada por cuerpo en el mismo orden.
    const wakes=fr.hydrology?.wakes;
    if(wakes){const head=wakes.length-fr.bodies.length;
      fr.hydrology.wakes=wakes.filter((_,i)=>i<head||!gone.has(fr.bodies[i-head].o));}
    fr.bodies=fr.bodies.filter(b=>!gone.has(b.o));
  }
  car.asleep=false; car.restT=0; // un apoyo que desaparece no debe dejar el coche dormido en el aire
  return gone.size;
}
function clearDebris(){
  for(const d of debris)scene.remove(d.obj);
  debris.length=0; for(let i=BODIES.length-1;i>=0;i--)if(BODIES[i].kind==='debris')BODIES.splice(i,1);
  pendingParts.length=0; for(const k in partsLost)partsLost[k]=false;
  car.wheels.forEach(w=>{w.lost=false;w.health=100;w.damper=100;w.airT=0;w.landVy=undefined;});
  car.flood=0; car.drowned=false; car.bodyMud=0;
  if(vehMesh)vehMesh.grp.children.filter(o=>o.userData.engineBay).forEach(o=>vehMesh.grp.remove(o));
  if(vehMesh)bodyMeshes().forEach(m=>m.userData.cut&&m.userData.cut.clear());
}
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
let _drawnDents='';
// El dibujo actualiza hasta dos mallas por llamada. El detector de
// contactos también puede adelantar la cola al pedir la chapa actual.
const DMG_MESHES_PER_FRAME=2;
let _dmgQueue=[], _dmgQueueKey='';
const dentBounds=new THREE.Box3();
function meshDents(mesh,marks,toCar){
  if(!marks.length)return marks;
  const data=mesh.userData;
  data.dentBounds??=new THREE.Box3().setFromArray(data.crush);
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
    if(!m.userData.crush){
      if(!dents.length&&!frameState&&!cut?.size)continue;
      const g=subdivide(m.geometry,0.24,false); // Las normales se calculan debajo, sobre la abolladura final.
      m.geometry=g; m.userData.crush=Float32Array.from(g.attributes.position.array);
    }
    M.multiplyMatrices(toGrp,m.matrixWorld);
    const marks=meshDents(m,dents,M);
    const active=!!(marks.length||frameState||cut?.size);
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
  if(!_dmgQueue.length)_drawnDents=key;
}
// El aceite se mide en litros. Las manchas comparten una sola malla y el
// historial conserva la lista por referencia hasta la siguiente deposición.
let oilSpots=[],oilMesh=null;
const oilPose=new THREE.Object3D(), oilSource=V3(), oilZ=V3(0,0,1);
function drawOil(){
  if(!oilMesh&&!oilSpots.length)return;
  if(!oilMesh){
    oilMesh=new THREE.InstancedMesh(new THREE.CircleGeometry(1,14),new THREE.MeshStandardMaterial({
      color:0x191713,roughness:0.24,transparent:true,opacity:0.76,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2
    }),64);
    oilMesh.frustumCulled=false;scene.add(oilMesh);
  }
  let visible=0;
  oilSpots.forEach((s,i)=>{
    if(!oilSurface(s))return;
    const radius=s.r*Math.sqrt(oilCoverage(s));if(radius<0.018)return;
    oilPose.position.copy(oilWorld).addScaledVector(oilNormal,0.009);
    oilPose.quaternion.setFromUnitVectors(oilZ,oilNormal);
    oilPose.scale.set(radius,radius*0.84,1);oilPose.updateMatrix();oilMesh.setMatrixAt(visible++,oilPose.matrix);
  });
  oilMesh.count=visible;oilMesh.instanceMatrix.needsUpdate=true;
}
// El neumático pierde adherencia sobre la zona mojada, con transición al borde.
// Centros y normales locales para una mancha adherida. El origen de un proxy
// se reconstruye desde la pose física, incluso durante la reproducción.
const oilWorld=V3(),oilNormal=V3(),oilHit={p:V3(),n:V3()},oilWater={};
function oilSurface(s){
  oilWorld.set(s.x,s.y,s.z);oilNormal.copy(s.n);
  if(s.owner?.body){
    const o=s.owner.body;
    if(!BODIES.includes(o))return false;
    oilWorld.applyQuaternion(o.mesh.quaternion).add(o.mesh.position);
    oilNormal.applyQuaternion(o.mesh.quaternion);
  }else if(s.water){
    const age=Math.max(0,simTime-s.t);
    oilWorld.x+=s.vx*age;oilWorld.z+=s.vz*age;
    oilWorld.y=waterSurfaceAt(oilWorld.x,oilWorld.z);
    if(oilWorld.y<groundHeight(oilWorld.x,oilWorld.z))return false;
  }else if(!s.owner){
    oilWorld.y=groundHeight(s.x,s.z);oilNormal.copy(groundNormal(s.x,s.z));
  }
  return true;
}
function oilCoverage(s){return Math.exp(-s.absorb*Math.max(0,simTime-s.t));}
function oilGrip(x,z,owner=null){
  let grip=1;
  for(const s of oilSpots){
    if(s.owner!==owner||s.water||!oilSurface(s))continue;
    const radius=s.r*Math.sqrt(oilCoverage(s));if(radius<0.018)continue;
    const dx=(x-oilWorld.x)/radius,dz=(z-oilWorld.z)/(radius*0.84),r2=dx*dx+dz*dz;
    if(r2<1)grip=Math.min(grip,1-0.52*(1-r2)*oilCoverage(s));
  }
  return grip;
}
function depositOil(source,litres){
  const ground=groundHeight(source.x,source.z),water=sampleWater(oilWater,source.x,source.z);
  let y=Math.max(ground,water.level),owner=null,floating=water.level>ground+0.025;
  const n=floating?tyreWorldUp.clone():groundNormal(source.x,source.z).clone();
  for(const s of tyreSolids){
    oilHit.t=Infinity;
    if(castSolidSegment(s,source,tyreDown,Math.max(0,source.y-y),oilHit)&&oilHit.p.y>=y){
      y=oilHit.p.y;owner=s;floating=false;n.copy(oilHit.n);
    }
  }
  const p=V3(source.x,y,source.z);
  if(owner?.body){
    const o=owner.body,inv=o.mesh.quaternion.clone().invert();
    p.sub(o.mesh.position).applyQuaternion(inv);n.applyQuaternion(inv);
  }
  const spots=oilSpots.slice(),i=spots.findIndex(s=>s.owner===owner&&s.water===floating&&
    !floating&&Math.hypot(s.x-p.x,s.y-p.y,s.z-p.z)<Math.max(0.14,s.r*0.75));
  const old=spots[i],volume=litres+(old?old.litres*oilCoverage(old):0);
  const spot={owner,water:floating,x:old?.x??p.x,y:old?.y??p.y,z:old?.z??p.z,n,t:simTime,litres:volume,
    absorb:owner||floating?0:Math.min(0.09,TERRAINS[zoneAt(source.x,source.z)].deform*0.25),
    vx:water.vx||0,vz:water.vz||0,r:Math.min(floating?2:1.3,Math.sqrt(volume)*(floating?1.4:0.74))};
  if(i>=0)spots[i]=spot;else{if(spots.length===64)spots.shift();spots.push(spot);}
  oilSpots=spots;drawOil();
}
function stepOil(dt){
  const sump=sumpSpec();
  if(!sump||!damageOn||!car.oilLeak||car.oilLitres<=0)return;
  const volume=Math.min(car.oilLitres,car.oilLeak*dt);
  car.oilLitres-=volume;if(car.oilLitres<=0)checkEngineDeath();car.oilPending=(car.oilPending||0)+volume;
  if(car.oilPending<0.045&&car.oilLitres>0)return;
  const p=oilSource.set(sump.x*spec.wid,sump.y,sump.z*spec.len).applyQuaternion(car.quat).add(car.pos);
  depositOil(p,car.oilPending);
  car.oilPending=0;
}
function repairVehicle(){crushMotion=null;releaseDue=null;frameState=null;for(const w of car.wheels){setCorner(w,healthyCorner);w.pressure=1;w.lastStrike=-Infinity;}massState=null;mountHealth={};car.oilLitres=sumpSpec()?.capacity??0;car.oilPending=0;car.oilLeak=0;clearDebris();clearScratches();for(const k in hp)hp[k]=100;dents.length=0;dentVersion++;car.engineDead=false;}
function resetCones(){for(const c of cones){c.mesh.position.copy(c.home);c.mesh.rotation.set(0,0,0);c.v.set(0,0,0);c.moving=false;c.rest=true;c.flat=false;if(c.ang)c.ang.set(0,0,0);c.restOff=c.home.y-groundHeight(c.home.x,c.home.z);}}
let _smokeT=0;
function updateDamageHUD(dt){
  const bad=Object.keys(hp).filter(k=>hp[k]<99.5).map(k=>HP_NAMES[k]+' '+Math.round(100-hp[k])+'%');
  const gone=car.wheels.map((w,i)=>w.lost?['del. izq.','del. der.','tras. izq.','tras. der.'][i]:null).filter(Boolean);
  if(gone.length)bad.push('SIN RUEDA '+gone.join(', '));
  /* Damper (shock absorber) damage from hard landings, per wheel —
     see the landing block in 11-physics Pass 1/2. A corner under
     ~99% is listed; when every damper is under 60% the whole
     suspension reads as compromised. */
  const WHEEL_SHORT=['del. izq.','del. der.','tras. izq.','tras. der.'];
  car.wheels.forEach((w,i)=>{ if(!w.lost&&w.damper!==undefined&&w.damper<99.5)bad.push('amort. '+WHEEL_SHORT[i]+' al '+Math.round(w.damper)+'%'); });
  car.wheels.forEach((w,i)=>{
    const c=w.corner;if(!c)return;
    const name=WHEEL_SHORT[i]||String(i+1);
    if(c.rail>0.10)bad.push('larguero '+name+' doblado');
    if(w.lost)return;
    if(Math.abs(c.toe)>0.025)bad.push('alineación '+name+' '+(c.toe*180/Math.PI).toFixed(1)+'°');
    if(c.rim>0.12)bad.push('llanta '+name+' descentrada');
    if(c.leak)bad.push('neumático '+name+' · presión '+Math.round(100*(w.pressure??1))+'%');
    if(c.spring<0.65)bad.push('resorte '+name+(c.spring<0.10?' quebrado':' vencido'));
  });
  if(car.wheels.every(w=>w.damper!==undefined&&w.damper<60))bad.push('SUSPENSIÓN TOTAL COMPROMETIDA');
  for(const k in partsLost)if(partsLost[k]&&k!=='frameSection')bad.push((debris.some(o=>o.pin?.part===k)?'suelto: ':'sin ')+(vehicleMounts().find(m=>m.part===k)?.label||PART_NAMES[k]||k));
  if(frameState)bad.push(frameState.split?'CHASIS PARTIDO':'Flexión del chasis '+Math.round(Math.atan(Math.hypot(frameState.x,frameState.y))*180/Math.PI)+'°');
  if(car.oilLeak)bad.push('fuga de aceite · '+car.oilLitres.toFixed(1)+' L');
  if(car.drowned)bad.push('MOTOR AHOGADO');
  if(car.engineDead)bad.unshift('MOTOR MUERTO — sin potencia hasta reparar con Reparar');
  $('dmgLine').style.display=bad.length?'block':'none';
  $('dmgLine').textContent='Daño: '+bad.join(' · ');
  _smokeT+=dt;
  if((hp[engineZone()]<45||car.engineDead)&&_smokeT>0.06){ // overheating engine smokes (dedicated smoke system: textured puffs that grow, spin, lighten and dissipate); a dead engine smokes dark and steady
    _smokeT=0;
    const w=_dmgP.set((Math.random()-0.5)*0.5,0.45,engineZ()).applyQuaternion(view.quat).add(view.pos);
    spawnSmoke(w.x,w.y,w.z,(Math.random()-0.5)*0.5,0.9+Math.random()*0.6,(Math.random()-0.5)*0.5,hp[engineZone()]<20||!!car.engineDead);
  }
}

/* Props: signs, rocks, trees, cones */
function makeSign(text,x,z,rotY,color){
  const cv=document.createElement('canvas');cv.width=512;cv.height=160;const g=cv.getContext('2d');
  g.fillStyle='#221c14';g.fillRect(0,0,512,160);g.strokeStyle=color;g.lineWidth=10;g.strokeRect(8,8,496,144);
  g.fillStyle=color;g.font='bold 62px system-ui,"Segoe UI",Roboto,Arial,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(text,256,84);
  const tex=new THREE.CanvasTexture(cv);
  const grp=new THREE.Group();
  const board=new THREE.Mesh(new THREE.BoxGeometry(3.4,1.05,0.08),new THREE.MeshStandardMaterial({map:tex,roughness:0.7}));
  board.position.y=1.7;board.castShadow=true;grp.add(board);
  const post=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,1.8),new THREE.MeshStandardMaterial({color:0x5a4632,roughness:0.9}));
  post.position.y=0.9;grp.add(post);
  grp.position.set(x,baseHeight(x,z),z);grp.rotation.y=rotY;scene.add(grp);
  /* A sign is a BODY too (30 kg, collision sphere around the
     board, centre 1.05 m up): planted and anchored (holdMul 8)
     until a blow beats its hold — from the car, a rock, anything
     — then it uproots, tips over its base and lies as a body. */
  return initBody({mesh:grp,vel:V3(),ang:V3(),kind:'sign',contactMaterial:'wood',anchorImpulse:110,
    collider:{center:V3(0,1.25,0),density:600,gyration2:0.8,hulls:[
      boxPts(V3(-1.7,1.175,-0.04),V3(1.7,2.225,0.04)),cylPts(0.06,0,1.8,0.06,8)]},mass:30,r:0.95,R:1.0,rest:true,cy:1.05,cyEff:1.05,
    holdMul:8,restOff:0,uprooted:false,tipA:0,tipW:0,tipAxis:null,x,z,y:grp.position.y});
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
[[-6,50],[6,50],[-6,-32],[6,-32],[-9,-14],[9,-14]].forEach(p=>{
  const c=new THREE.Mesh(new THREE.ConeGeometry(0.32,0.75,10),coneMat);
  c.position.set(p[0],baseHeight(p[0],p[1])+0.37,p[1]);c.castShadow=true;scene.add(c);
  /* A traffic cone is a BODY (4 kg): it joins the universal
     registry and is knocked, carried and collided by the same
     solver as everything else — no cone-specific physics. */
  const co={mesh:c,home:c.position.clone(),v:V3(),moving:false,kind:'cone',mass:4,r:0.30,R:0.38,
    rest:true,flat:false,restOff:c.position.y-groundHeight(p[0],p[1]),x:p[0],z:p[1],y:c.position.y};
  co.vel=co.v; cones.push(initBody(co));
});
/* Jump-ramp lip markers: one cone at each corner of both lips */
[-1,1].forEach(sg=>{
  [[sg*(RAMP.halfW+0.5),RAMP.lipS+0.4],[sg*(RAMP.halfW+0.5),RAMP.lipN-0.4]].forEach(p=>{
    const c=new THREE.Mesh(new THREE.ConeGeometry(0.32,0.75,10),coneMat);
    c.position.set(p[0],baseHeight(p[0],p[1])+0.37,p[1]);c.castShadow=true;scene.add(c);
  });
});
/* Speed-track gate markers: one plain cone at each corner of the
   east berm gap, on the slab's edge lines (decorative, like the
   ramp lip markers — not bodies). */
[-1,1].forEach(sg=>{
  const c=new THREE.Mesh(new THREE.ConeGeometry(0.32,0.75,10),coneMat);
  c.position.set(92,baseHeight(92,sg*54)+0.37,sg*54);c.castShadow=true;scene.add(c);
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
     CC0 — texture objects shared with the terrain shader, 04-scene). */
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
