'use strict';
/* ---------------- VEHICLES ---------------- */
// Cada ficha declara montaje visual, ejes motrices, mecánica y mezcla de audio.
const VEHICLES={
  van:{equipment:{lamps:{head:1,tail:0}},name:'Miniván',model:{file:'assets/models/minivan.glb',scale:2,body:['van_with_wheels_and_lights','lights_brakes','lights_head'],wheels:['wheel_fl','wheel_fr','wheel_bl','wheel_br']},
    drive:'front',audio:{roll:.88,squeal:.82,impact:.90,engineLayers:[
      {path:'assets/audio/recorded-van-idle.wav',rpm:602,band:[0,0,1100,2100]},
      {path:'assets/audio/recorded-van-pull.wav',rpm:1408,band:[1100,2100,Infinity,Infinity]}
    ]},mass:1650,engineTorque:245,redline:6200,wheelbase:2.655,track:1.824,radius:.462,clearance:.17,
    spring:35000,damping:3400,travel:.24,color:0x428aa0,len:4.38,wid:2.70,bodyH:.83,cabin:true,hardware:{suspension:'wishbone',engineBay:'block'}},

  buggy:{equipment:{lamps:{head:'Headlight',tail:'Taillight'}},audio:{engineLayers:[
      {path:'assets/audio/sfx/fs-178666.mp3',rpm:2500,band:[0,0,3500,5200]}, // go-kart elegido por Guille (recorte 5,06–34,97): Hanbaal (CC0), ver 10-sfx
      {path:'assets/audio/recorded-buggy-sport.wav',rpm:6050,band:[3500,5200,Infinity,Infinity]}
    ]},model:{file:'assets/models/rally.glb',radius:0.33,bumpTravel:0.14},structure:{skin:'alloy',frame:'steel',gauge:.00085,railWall:.0025,railHeight:.15},hardware:{suspension:'wishbone',engineBay:'block'},name:'Buggy',mass:780, engineTorque:210,redline:6800,wheelbase:2.45,track:1.55,radius:0.36,clearance:0.34,
    spring:26000,damping:2600,travel:0.42,color:0xe86a1e,len:3.5,wid:1.85,bodyH:0.55,cabin:false},
  suv:{equipment:{lamps:{head:'Headlight',tail:'Taillight',hazards:'Indicator'}},audio:{engineLayers:[
      {path:'assets/audio/sfx/fs-522225.mp3',rpm:820,band:[0,0,1350,2500]}, // ralentí elegido por Guille: Peugeot 308 de Nox_Sound (CC0), ver 10-sfx
      {path:'assets/audio/recorded-suv-pull.wav',rpm:1622,band:[1350,2500,Infinity,Infinity]}
    ]},model:{file:'assets/models/suv.glb',radius:0.38,bumpTravel:0.11},structure:{skin:'steel',frame:'steel',gauge:.0011,railWall:.0035,railHeight:.18},hardware:{suspension:'axle',engineBay:'photo'},name:'SUV 4×4',mass:1950,engineTorque:420,redline:5600,wheelbase:2.80,track:1.62,radius:0.37,clearance:0.27,
    spring:42000,damping:3800,travel:0.30,color:0x2e6da4,len:4.3,wid:1.95,bodyH:0.72,cabin:true},
  truck:{equipment:{lamps:{head:'Headlight',tail:'Taillight'}},audio:{engineLayers:[
      {path:'assets/audio/sfx/fs-128160.mp3',rpm:620,band:[0,0,1150,2200]}, // diésel al ralentí elegido por Guille: ibirdfilm (CC0), ver 10-sfx
      {path:'assets/audio/sfx/fs-637514.mp3',rpm:1500,band:[1000,1600,2300,3000]}, // diésel en régimen estable, el segundo elegido para el mismo comportamiento: kyles (CC0)
      {path:'assets/audio/recorded-pickup-pull.wav',rpm:1814,band:[1150,2200,Infinity,Infinity]}
    ]},model:{file:'assets/models/truck.glb',radius:0.4,bumpTravel:0.1},structure:{skin:'steel',frame:'steel',gauge:.0014,railWall:.0045,railHeight:.22},hardware:{suspension:'axle',engineBay:'photo',spare:true},name:'Camioneta cargada',mass:3400,engineTorque:640,redline:4200,wheelbase:3.20,track:1.70,radius:0.40,clearance:0.30,
    spring:68000,damping:5600,travel:0.26,color:0x707a4a,len:5.0,wid:2.05,bodyH:0.8,cabin:true,bed:true},
  /* Fórmula 1: monoplaza de ruedas descubiertas (modelo «Formula Racer»
     de vinish.dev, CC BY 4.0). Parámetros de un F1 moderno llevados a la
     escala del juego: 800 kg, batalla larga (3,60 m), despeje mínimo
     (0,10 m — el piso roza en tierra suelta y se atasca en barro),
     suspensión muy rígida y de recorrido corto (0,14 m), corte a
     13 500 rpm, carga aerodinámica repartida por eje y arrastre por configuración. Es
     tracción trasera: al elegirlo, 13-ui desconecta el 4×4.
     PROPIO DEL F1 (no comparte piezas con los otros coches):
     · tyreW: anchos REALES de sus slicks, medidos del GLB —
       0,305 m delante y 0,405 m detrás, radio 0,36 en ambos ejes.
       La física por rueda lee tyreWidth(w) (abajo), así que la
       huella, el hundimiento Bekker, el surco y el spray usan el
       ancho de SU eje, no el del preset de neumático elegido.
     · damageProfile.sump: el cárter va ATRÁS (motor central
       trasero), no en el frente como en los coches de motor
       delantero: un golpe frontal no le rompe el cárter.
     · Su vano al perder la cubierta es monocasco de carbono visto
       y sus bajos un piso plano de carbono (05/06), y su sonido de
       motor es una grabación real de un V8 de F1 (10-audio): nada
       de la foto del vano Toyota ni del diésel de los demás. */
  f1:{equipment:{lamps:{rain:'Lamp_Red'},pitSpeed:80/3.6},audio:{race:true,engineLayers:[
      {path:'assets/audio/engine-f1-ears68-idle.wav',rpm:6716,band:[0,0,7400,10100]},
      {path:'assets/audio/recorded-f1-mid.wav',rpm:11250,band:[7400,10100,10800,13100]},
      {path:'assets/audio/engine-f1-ears68-load.wav',rpm:15034,band:[10800,13100,Infinity,Infinity]}
    ]},gearbox:{ratios:[0,5.8,4.3,3.45,2.88,2.48,2.18,1.96,1.80],final:3.35,shift:.11,lowRange:false},aero:{frontWing:.72,rearWing:1.02,floor:1.70,floorFront:.46,inducedDrag:.085},steering:{lockMax:.39,lockSpeedRef:24,ackermann:.65},model:{file:'assets/models/f1.glb',radius:0.36,bumpTravel:0.06},drive:'rear',tyreOptions:['f1slick','f1inter','f1wet'],structure:{skin:'laminate',frame:'laminate',gauge:.0017,railWall:.006,railHeight:.20},hardware:{suspension:'pushrod',suspensionVisual:'model',floor:'carbon',engineBay:'rearBlock',sound:'race'},name:'Fórmula 1',mass:800,engineTorque:520,redline:13500,wheelbase:3.60,track:1.58,radius:0.36,clearance:0.10,
    spring:52000,damping:4200,travel:0.14,color:0xa50e1e,len:5.9,wid:1.95,bodyH:0.5,cabin:false,cdA:.97,
    engineIdle:3800,driverView:{modelEye:[0,.93,-.24],fallbackEye:[0,.25,.24],pitch:-.10,near:.045},
    tyreW:[0.305,0.405],
    brakes:{frontBias:.64,capacity:2.05,handbrake:0},engineBrakeFactor:.047,
    roadAssist:true,
    damageProfile:{mounts:[
      {part:'bumperF',label:'alerón delantero',zone:'frente',limit:58,max:[1,1,.15],massFraction:.012},
      {part:'hood',label:'cubierta del motor',zone:'atras',limit:28,min:[.2,.38,.54],max:[.8,1,.83],up:.18,pins:[[-.20,.42,.23],[.20,.42,.23]],massFraction:.009},
      {part:'bumperR',label:'alerón trasero',zone:'atras',limit:54,min:[0,0,.86],massFraction:.014}
    ],sump:{zone:'atras',x:0,y:-0.14,z:0.30,capacity:4.5,limit:48}}}
};
// Las piezas opcionales se eligen por configuración, también en nuevos modelos.
function hardware(){return spec.hardware||{};}
function engineZone(){return sumpSpec()?.zone||(hardware().engineBay==='rearBlock'?'atras':'frente');}
function engineZ(){return (sumpSpec()?.z??(engineZone()==='atras'?.30:-.29))*spec.len;}
const TIRES={
  road:{firmGrip:1.06,looseGrip:0.91,name:'calle',width:0.24,muMul:0.92,pressMul:1.25,
    thermal:{start:22,cold:5,min:32,max:72,hot:125,coldLoss:.14,hotLoss:.24,capacity:4400,hysteresis:.008}},
  at:{firmGrip:1,looseGrip:1,name:'all-terrain',width:0.285,muMul:1.0,pressMul:1.0,
    thermal:{start:22,cold:0,min:28,max:68,hot:122,coldLoss:.11,hotLoss:.24,capacity:5200,hysteresis:.011}},
  mud:{firmGrip:0.94,looseGrip:1.08,name:'mud-terrain',width:0.34,muMul:1.06,pressMul:0.78,
    thermal:{start:22,cold:0,min:24,max:64,hot:116,coldLoss:.10,hotLoss:.25,capacity:5900,hysteresis:.016}},
  // Caudal por cubierta (m³/s) a 300 km/h, aproximado a partir de los datos de Pirelli.
  f1slick:{firmGrip:1.42,looseGrip:.60,filmLoss:.52,kPeak:.09,aPeak:.085,slideRatio:.73,
    name:'slick F1',width:0.355,muMul:1.0,pressMul:1.1,race:{drain:0,tread:0},
    thermal:{start:75,cold:24,min:90,max:115,hot:156,coldLoss:.34,hotLoss:.32,capacity:2600,hysteresis:.011}},
  f1inter:{firmGrip:1.23,looseGrip:.72,filmLoss:.29,kPeak:.10,aPeak:.10,slideRatio:.77,
    name:'intermedio F1',width:0.355,muMul:1,pressMul:1,race:{drain:.038,tread:.42,mark:0x36bd54},
    thermal:{start:55,cold:19,min:65,max:90,hot:121,coldLoss:.25,hotLoss:.36,capacity:2450,hysteresis:.018}},
  f1wet:{firmGrip:1.05,looseGrip:.78,filmLoss:.19,kPeak:.11,aPeak:.11,slideRatio:.81,
    name:'lluvia extrema F1',width:0.355,muMul:1,pressMul:1,race:{drain:.076,tread:.65,mark:0x3488ed},
    thermal:{start:43,cold:15,min:48,max:72,hot:102,coldLoss:.20,hotLoss:.40,capacity:2350,hysteresis:.023}}
};
/* Ancho de la cubierta de UNA rueda: si el vehículo declara los
   suyos por eje (spec.tyreW = [delantero, trasero], caso del F1),
   manda el de su eje; si no, el del preset de neumático activo,
   como siempre. Toda la física por rueda (huella, Bekker, agua,
   apoyos sólidos) pasa por acá: la MISMA lógica de ruedas para
   todos, con las medidas de cada coche. */
function tyreWidth(w){ return spec.tyreW?(w&&w.front?spec.tyreW[0]:spec.tyreW[1]):tire.width; }
let spec=VEHICLES.suv, tire=TIRES.at;
const MODEL_FILES=Object.fromEntries(Object.entries(VEHICLES).map(([key,v])=>[key,v.model.file]));
function engineIdleRpm(){return spec.engineIdle??850;}
function driven(w){return spec.drive==='front'?w.front:spec.drive==='rear'?!w.front:opts.awd||!w.front;}
let specKey='suv';
/* Red de seguridad del spec activo: spec y specKey se cambian
   siempre juntos y ya validados (13-ui), pero si cualquier camino
   los desincronizara, la física muere en el primer spec.len que lee
   y el bucle queda congelado para siempre. ensureSpec() los
   recompone desde specKey (o el SUV por defecto) y resincroniza el
   selector del panel; physicsStep (11) lo llama al entrar, así un
   estado roto se cura solo en el siguiente subpaso en vez de
   trabar el juego. */
function ensureSpec(){
  if(spec&&VEHICLES[specKey]===spec)return;
  if(!VEHICLES[specKey])specKey='suv';
  spec=VEHICLES[specKey];
  const sv=document.getElementById('selVehicle');
  if(sv&&sv.value!==specKey)sv.value=specKey;
}
/* ---- Minimal GLB loader (classic script, no modules): these models are
   untextured PBR with interleaved POSITION/NORMAL + uint16 indices. ---- */
const _glbCache={};
function _accessorArray(json,bin,ai){
  const acc=json.accessors[ai], bv=json.bufferViews[acc.bufferView];
  const comp={5126:Float32Array,5123:Uint16Array,5125:Uint32Array,5121:Uint8Array,5122:Int16Array}[acc.componentType];
  const nComp={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[acc.type];
  const elSize=comp.BYTES_PER_ELEMENT;
  const stride=bv.byteStride||elSize*nComp;
  const base=(bv.byteOffset||0)+(acc.byteOffset||0);
  const out=new comp(acc.count*nComp);
  const dv=new DataView(bin);
  for(let i=0;i<acc.count;i++)for(let c=0;c<nComp;c++){
    const off=base+i*stride+c*elSize;
    out[i*nComp+c]= acc.componentType===5126?dv.getFloat32(off,true)
      : acc.componentType===5123?dv.getUint16(off,true)
      : acc.componentType===5125?dv.getUint32(off,true)
      : acc.componentType===5121?dv.getUint8(off) : dv.getInt16(off,true);
  }
  // Accesores normalizados (p. ej. el piano 3D de Laguna, con
  // posiciones y normales en SHORT normalizado): glTF los define en
  // [-1,1] (con signo) o [0,1] (sin signo). Ningún GLB de vehículo
  // usa normalizados, así que para ellos esto no cambia nada.
  if(acc.normalized){
    const max=acc.componentType===5121?255:acc.componentType===5122?32767:65535;
    const f=new Float32Array(out.length);
    for(let i=0;i<out.length;i++)f[i]=out[i]/max;
    return f;
  }
  return out;
}
// Se resuelve una vez por malla importada. Cuando dos materiales ocupan
// la misma superficie, gana la capa posterior en el orden de autoría.
function surfaceLayers(meshes){
  const planes=new Map(),layers=meshes.map(()=>0);
  const v=[V3(),V3(),V3()],n=V3(),edge=V3();
  // Dos triángulos coplanares se solapan en área solo si no existe un
  // eje separador. Compartir una arista no requiere prioridad de dibujo.
  function overlap(a,b){
    for(const tri of [a,b])for(let i=0;i<6;i+=2){
      const j=(i+2)%6,x=tri[j+1]-tri[i+1],y=tri[i]-tri[j];
      const a0=x*a[0]+y*a[1],a1=x*a[2]+y*a[3],a2=x*a[4]+y*a[5];
      const b0=x*b[0]+y*b[1],b1=x*b[2]+y*b[3],b2=x*b[4]+y*b[5];
      if(Math.min(Math.max(a0,a1,a2),Math.max(b0,b1,b2))-Math.max(Math.min(a0,a1,a2),Math.min(b0,b1,b2))<=1e-9)return false;
    }
    return true;
  }
  meshes.forEach((mesh,layer)=>{
    const g=mesh.geometry,pos=g.attributes.position,idx=g.index;
    for(let i=0;i<(idx?idx.count:pos.count);i+=3){
      for(let j=0;j<3;j++)v[j].fromBufferAttribute(pos,idx?idx.getX(i+j):i+j);
      n.subVectors(v[1],v[0]).cross(edge.subVectors(v[2],v[0]));if(n.lengthSq()<1e-16)continue;n.normalize();
      const axis=Math.abs(n.x)>Math.abs(n.y)?(Math.abs(n.x)>Math.abs(n.z)?0:2):(Math.abs(n.y)>Math.abs(n.z)?1:2);
      const key=[n.x,n.y,n.z,n.dot(v[0])].map(c=>Math.round(c*10000)).join(',');
      let bucket=planes.get(key);if(!bucket){bucket=[];planes.set(key,bucket);}
      const tri=v.flatMap(p=>[p.getComponent((axis+1)%3),p.getComponent((axis+2)%3)]);
      for(const f of bucket){
        if(f.layer===layer||mesh.material===meshes[f.layer].material||layers[layer]>layers[f.layer])continue;
        if(overlap(f.tri,tri))layers[layer]=layers[f.layer]+1;
      }
      bucket.push({layer,tri});
    }
  });
  return layers;
}
function loadGLB(url){
  if(_glbCache[url])return _glbCache[url];
  _glbCache[url]=Promise.resolve().then(()=>embedBytes(url)).then(u8=>{if(!u8)throw new Error('GLB no disponible: '+url);return u8.buffer;}).then(buf=>{
    const dv=new DataView(buf);
    if(dv.getUint32(0,true)!==0x46546C67)throw new Error('not GLB');
    const jlen=dv.getUint32(12,true);
    const json=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,jlen)));
    let binOff=20+jlen; const blen=dv.getUint32(binOff,true);
    const bin=buf.slice(binOff+8,binOff+8+blen);
    const mats=json.materials.map(m=>{
      const pbr=m.pbrMetallicRoughness||{}, bc=pbr.baseColorFactor||[1,1,1,1];
      const mat=new THREE.MeshStandardMaterial({roughness:pbr.roughnessFactor!=null?pbr.roughnessFactor:0.6,metalness:pbr.metallicFactor||0});
      mat.color.setRGB(Math.pow(bc[0],1/2.2),Math.pow(bc[1],1/2.2),Math.pow(bc[2],1/2.2));
      if(m.emissiveFactor)mat.emissive.setRGB(m.emissiveFactor[0],m.emissiveFactor[1],m.emissiveFactor[2]);
      return mat;
    });
    const layerCache=new Map();
    function buildMesh(mi){
      const grp=new THREE.Group();
      json.meshes[mi].primitives.forEach(pr=>{
        const g=new THREE.BufferGeometry();
        g.setAttribute('position',new THREE.BufferAttribute(_accessorArray(json,bin,pr.attributes.POSITION),3));
        if(pr.attributes.NORMAL!=null)g.setAttribute('normal',new THREE.BufferAttribute(_accessorArray(json,bin,pr.attributes.NORMAL),3));
        if(pr.indices!=null)g.setIndex(new THREE.BufferAttribute(_accessorArray(json,bin,pr.indices),1));
        const mesh=new THREE.Mesh(g,mats[pr.material||0]); mesh.castShadow=true; grp.add(mesh);
      });
      let layers=layerCache.get(mi);
      if(!layers){layers=surfaceLayers(grp.children);layerCache.set(mi,layers);}
      grp.children.forEach((mesh,i)=>{
        if(!layers[i])return;
        const mat=mesh.material.clone();
        mat.polygonOffset=true;mat.polygonOffsetUnits=-layers[i];mesh.material=mat;
      });
      return grp;
    }
    const byName={};
    json.nodes.forEach(n=>{ if(n.name)byName[n.name]=n; });
    return {json,buildMesh,byName};
  });
  return _glbCache[url];
}

function buildVehicleMesh(s){
  const grp=new THREE.Group();
  const paint=new THREE.MeshStandardMaterial({color:s.color,roughness:0.38,metalness:0.25});
  const dark=new THREE.MeshStandardMaterial({color:0x1c1c1e,roughness:0.7,metalness:0.2});
  const glass=new THREE.MeshStandardMaterial({color:0x9fc4d8,roughness:0.15,metalness:0.1,transparent:true,opacity:0.8});
  const body=new THREE.Mesh(new THREE.BoxGeometry(s.wid,s.bodyH,s.len),paint);
  body.position.y=s.clearance+s.bodyH/2+0.08;body.castShadow=true;grp.add(body);
  const hood=new THREE.Mesh(new THREE.BoxGeometry(s.wid*0.94,0.14,s.len*0.3),paint);
  hood.position.set(0,s.clearance+s.bodyH+0.13,s.len*0.32);hood.castShadow=true;grp.add(hood);
  if(s.cabin){
    const cab=new THREE.Mesh(new THREE.BoxGeometry(s.wid*0.88,0.55,s.len*0.36),glass);
    cab.position.set(0,s.clearance+s.bodyH+0.36,-s.len*0.02);cab.castShadow=true;grp.add(cab);
    const roof=new THREE.Mesh(new THREE.BoxGeometry(s.wid*0.92,0.07,s.len*0.4),paint);
    roof.position.set(0,s.clearance+s.bodyH+0.66,-s.len*0.02);grp.add(roof);
  } else {
    const roll=new THREE.Mesh(new THREE.TorusGeometry(0.55,0.05,8,14,Math.PI),dark);
    roll.position.set(0,s.clearance+s.bodyH+0.1,-0.2);grp.add(roll);
    const seat=new THREE.Mesh(new THREE.BoxGeometry(1.0,0.4,0.5),dark);
    seat.position.set(0,s.clearance+s.bodyH+0.15,-0.3);grp.add(seat);
  }
  if(s.bed){
    const load=new THREE.Mesh(new THREE.BoxGeometry(s.wid*0.86,0.5,s.len*0.3),new THREE.MeshStandardMaterial({color:0x8a6f4d,roughness:0.9}));
    load.position.set(0,s.clearance+s.bodyH+0.28,-s.len*0.32);load.castShadow=true;grp.add(load);
  }
  const bumperF=new THREE.Mesh(new THREE.BoxGeometry(s.wid,0.18,0.14),dark);bumperF.position.set(0,s.clearance+0.12,s.len/2+0.05);grp.add(bumperF);
  const bumperR=bumperF.clone();bumperR.position.z=-s.len/2-0.05;grp.add(bumperR);
  const lighting=buildFallbackLamps(grp,s);
  // Lower the body shell toward the wheels (physics origin sits ~wheel radius above ground contact)
  // and turn it 180°: the model was authored facing +Z, the physics forward is -Z.
  const bodyG=new THREE.Group(); [...grp.children].forEach(c=>bodyG.add(c)); bodyG.position.y=-0.45; bodyG.rotation.y=Math.PI; grp.add(bodyG);
  scene.add(grp);
  // Wheels
  const wheelGroups=[];
  const tireMat=new THREE.MeshStandardMaterial({color:0x17181a,roughness:0.95});
  const hubMat=new THREE.MeshStandardMaterial({color:0xb9bcc0,roughness:0.3,metalness:0.85});
  for(let i=0;i<4;i++){
    const wg=new THREE.Group();
    const steerG=new THREE.Group(); wg.add(steerG);
    const spinG=new THREE.Group(); steerG.add(spinG);
    const tw=spec.tyreW?(i<2?spec.tyreW[0]:spec.tyreW[1]):tire.width; // ancho por eje si el vehículo declara los suyos (F1: 305/405)
    const tireMesh=new THREE.Mesh(new THREE.CylinderGeometry(s.radius,s.radius,tw,22),tireMat);
    tireMesh.rotation.z=Math.PI/2;tireMesh.castShadow=true;spinG.add(tireMesh);
    // tread blocks (un slick — spec.tyreW — no lleva tacos: banda lisa)
    if(!spec.tyreW)for(let k=0;k<10;k++){
      const a=k/10*Math.PI*2;
      const block=new THREE.Mesh(new THREE.BoxGeometry(tw+0.015,0.045,0.11),tireMat);
      block.position.set(0,Math.sin(a)*s.radius,Math.cos(a)*s.radius);block.rotation.x=-a;spinG.add(block);
    }
    const hub=new THREE.Mesh(new THREE.CylinderGeometry(s.radius*0.5,s.radius*0.5,tw+0.02,12),hubMat);
    hub.rotation.z=Math.PI/2;spinG.add(hub);
    grp.add(wg); wheelGroups.push({wg,steerG,spinG});
  }
  return {grp,wheelGroups,lighting};
}
let vehMesh=buildVehicleMesh(spec);
let _meshToken=0;
function applyRealModel(meshObj,key){
  const token=++_meshToken;
  loadGLB(MODEL_FILES[key]).then(glb=>{
    if(token!==_meshToken||meshObj!==vehMesh)return; // vehicle changed meanwhile
    const model=spec.model, names=model.body||['Body'];
    const bodyNode=glb.byName[names[0]]; if(!bodyNode||bodyNode.mesh==null)return;
    // Body: GLB faces +Z with origin on the ground; physics forward is -Z.
    const bodyHolder=new THREE.Group();
    const bodyMeshes=[];
    for(const name of names){
      const n=glb.byName[name];if(n?.mesh==null)continue;
      const part=glb.buildMesh(n.mesh);
      bodyMeshes.push({index:n.mesh,part});bodyHolder.add(part);
    }
    bodyHolder.scale.setScalar(model.scale??1);
    bodyHolder.rotation.y=Math.PI;
    const compNom=clamp(spec.mass*9.81/4/spec.spring,0,spec.travel);
    const glbR=model.radius??spec.radius;
    bodyHolder.position.y=-0.05-((spec.travel+0.18)-compNom)-glbR;
    meshObj.grp.add(bodyHolder);
    // Hide the procedural body shell (keep nothing else: wheels are separate groups)
    meshObj.grp.children.forEach(c=>{ if(c!==bodyHolder&&!meshObj.wheelGroups.some(w=>w.wg===c)) c.visible=false; });
    // Wheels: GLB wheel mesh is centred on its axle, axis = X — drop it into each spin group.
    const wheelNames=model.wheels||['Wheel_FL','Wheel_FR','Wheel_RL','Wheel_RR'];
    meshObj.wheelGroups.forEach((wg,i)=>{
      const wn=glb.byName[wheelNames[i]]; if(!wn||wn.mesh==null)return;
      wg.spinG.children.forEach(c=>c.visible=false);
      const holder=new THREE.Group();
      if(wn.rotation)holder.rotation.y=Math.PI; // right-side wheels are authored flipped
      const wheel=glb.buildMesh(wn.mesh),mark=tire.race?.mark;
      if(mark&&spec.tyreOptions){
        glb.json.meshes[wn.mesh].primitives.forEach((primitive,j)=>{
          if(glb.json.materials[primitive.material]?.name!=='Tyre_Mark_Yellow')return;
          const mesh=wheel.children[j];
          mesh.material=mesh.material.clone();
          mesh.material.color.setHex(mark);
        });
      }
      holder.scale.setScalar(model.scale??1);holder.add(wheel);
      holder.rotation.y+=Math.PI; // face -Z like the body
      wg.spinG.add(holder);
    });
    meshObj.lighting=bindModelLamps(glb,bodyMeshes,bodyHolder,spec.equipment?.lamps);
    fitWheelArches(meshObj,key,bodyHolder); // tope real rueda↔pasarruedas (05-vehicle-visual)
    if(spec.driverView?.modelEye){
      bodyHolder.updateMatrix();
      meshObj.driverEyeLocal=V3().fromArray(spec.driverView.modelEye).applyMatrix4(bodyHolder.matrix);
    }
    meshObj._realModel=true;
    if(typeof addUnderbodyPlate==='function')addUnderbodyPlate(); // real underbody photo on the floor pan
  }).catch(e=>{ /* keep procedural fallback */ console.warn('Modelo GLB no cargó:',e.message); if(typeof addUnderbodyPlate==='function')addUnderbodyPlate(); });
}
applyRealModel(vehMesh,specKey);

