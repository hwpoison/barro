/* ======== 06 · CUERPOS RÍGIDOS — formas, contactos y resolución ======== */
'use strict';

const _cL=V3(), _cN=V3(), _cP=V3(), _cR=V3(), _cV=V3(), _cA=V3(), _cB=V3(), _cC=V3(), _cQ=new THREE.Quaternion();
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
  if(bodyGrab.body===o)releaseBodyGrab();
  return true;
}
function registerStone(mesh,R,stone,mass){
  const o=initBody({mesh,R,stone,mass,rock:true,kind:'rock',r:R*0.85,
    tyreGrip:stone.friction,vel:V3(),ang:V3(),rest:true,cy:0,cyEff:0,
    x:mesh.position.x,y:mesh.position.y,z:mesh.position.z,generation:0,cracks:0,lastStoneHit:-Infinity});
  obstacles.push(o);tintStone(mesh,stone);return o;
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
  const planes=[], faces=[], edges=[],airFaces=[],a=V3(),b=V3();
  let airArea=0;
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
    let area=0;
    const center=V3();
    ring.forEach((v,i)=>{
      const end=ring[(i+1)%ring.length]; add(v.clone().add(end).multiplyScalar(0.5));
      if(!edges.some(e=>e[0]===end&&e[1]===v||e[0]===v&&e[1]===end))edges.push([v,end]);
      const triangleArea=Math.abs(a.copy(v).sub(c).cross(b.copy(end).sub(c)).dot(n))*.5;
      area+=triangleArea;
      center.addScaledVector(a.copy(v).add(end).add(c),triangleArea/3);
    });
    if(area>0){
      airFaces.push({n,center:center.divideScalar(area),area});
      airArea+=area;
    }
  });
  let rad=0; for(const v of V)rad=Math.max(rad,v.length());
  return {V,S,planes,faces,edges,rad,airFaces,airArea};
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
  } else if(o.collider){
    // Cada lista convexa se expresa en los ejes locales de la malla.
    // Tanto el solucionador como las sondas usan estos mismos volúmenes.
    const c=o.collider;com.copy(c.center);dens=c.density;
    const children=c.hulls.map(vertices=>makeShape(vertices.map(v=>v.clone().sub(com))));
    o.com=com;o.dens=dens;o.inertia=o.mass*c.gyration2;
    o.shape={children,S:children.flatMap(h=>h.S),V:children.flatMap(h=>h.V),
      planes:[],rad:Math.max(...children.map(h=>h.rad)),
      airFaces:children.flatMap(h=>h.airFaces),airArea:children.reduce((area,h)=>area+h.airArea,0)};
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
  else if(o.mass>=60){
    const distance=car.pos.distanceTo(p);
    if(distance<48)playImpactSound(vImp,work,distance,'ground','body');
  }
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
  const t=sampleTerrain(d.x.x,d.x.z), mu=terrainMu(t)*(o.groundGrip??1);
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
    const impulse=speed/invMass;
    const bending=impulse*arm/d.o.anchorImpulse;
    const shear=d.o.anchorShearImpulse?impulse*Math.hypot(c.n.x,c.n.z)/d.o.anchorShearImpulse:0;
    if(bending*bending+shear*shear<1)continue;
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
    if(o.dead||!isAnchored(o))continue;
    let load=loads.get(o);
    if(weather.effectiveWind>0){
      if(!load){load={bend:V3()};loads.set(o,load);}
      const d=o.dyn;
      if(o.aeroPanel)applyPanelWind(d,o.aeroPanel,dt,load.bend);
      else{
        hullWindLoad(d,groundHeight(d.x.x,d.x.z));
        load.bend.addScaledVector(_windTorque,dt)
          .addScaledVector(_g.copy(d.x).sub(o.mesh.position).cross(_windForce),dt);
      }
    }
    if(!load&&!o.anchorBase)continue;
    if(!o.anchorBase)o.anchorBase=o.mesh.quaternion.clone();
    const target=_q1.copy(o.anchorBase);
    if(load&&load.bend.lengthSq()>1e-10){
      const moment=load.bend.length();
      const stiffness=o.anchorStiffness??o.anchorImpulse/.016;
      target.premultiply(_q2.setFromAxisAngle(_g.copy(load.bend).divideScalar(moment),
        Math.min(.18,moment/(dt*stiffness))));
    }
    o.mesh.quaternion.slerp(target,1-Math.exp(-12*dt));
    if(!load&&o.mesh.quaternion.angleTo(target)<0.0003){o.mesh.quaternion.copy(target);o.anchorBase=null;}
  }
  for(const [o,load] of loads){
    const yieldMoment=o.anchorYieldMoment??o.anchorImpulse*18;
    const m=load.bend.length();
    // Cede al golpe o por esfuerzo sostenido por encima del momento resistente.
    // Un solo pico de reacción contra el suelo no cuenta como empuje sostenido.
    const overload=clamp(m/(dt*yieldMoment)-1,0,3);
    if(!overload&&!o.anchorWear)continue;
    if(simTime-(o.anchorTime??-Infinity)>dt*2)o.anchorWear=0;
    o.anchorTime=simTime;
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
const _bodyWater={},_bodyAir=V3();
const _panelArm=V3(),_panelLocalAir=V3(),_panelInverse=new THREE.Quaternion();
function panelAirAt(d,center){
  // Perfil logarítmico aproximado de viento, referenciado a 10 m.
  const arm=_panelArm.copy(center).sub(d.o.com).applyQuaternion(d.q);
  const x=d.x.x+arm.x,z=d.x.z+arm.z;
  const windScale=windAtHeight(d.x.y+arm.y-groundHeight(x,z));
  const air=_bodyAir.copy(d.w).cross(arm).add(d.v).addScaledVector(weather.wind,-windScale);
  return _panelLocalAir.copy(air).applyQuaternion(_panelInverse);
}
function applyPanelWind(d,panel,dt,bend,netForce){
  _panelInverse.copy(d.q).invert();
  const air=panelAirAt(d,panel.center);
  // Presión por eje local ∝ área × velocidad normal al cuadrado.
  const force=_bodyAir.set(
    -VD.aeroDragK(panel.height*panel.thickness)*air.x*Math.abs(air.x),
    -VD.aeroDragK(panel.width*panel.thickness)*air.y*Math.abs(air.y),
    -VD.aeroDragK(1.28*panel.width*panel.height)*air.z*Math.abs(air.z));
  applyPanelLoad(d,force,dt,bend,netForce);
  panelAirAt(d,panel.postCenter);
  const crossSpeed=Math.hypot(air.x,air.z);
  const postDrag=VD.aeroDragK(1.1*panel.postDiameter*panel.postLength)*crossSpeed;
  force.set(-postDrag*air.x,0,-postDrag*air.z);
  applyPanelLoad(d,force,dt,bend,netForce);
}
function applyPanelLoad(d,force,dt,bend,netForce){
  force.applyQuaternion(d.q).multiplyScalar(dt);
  if(netForce){
    netForce.add(force);bend.add(_g.copy(_panelArm).cross(force));
  }else if(bend){
    // El anclaje resiste el momento respecto al pie, no al centro de masa.
    bend.add(_g.copy(d.x).sub(d.o.mesh.position).add(_panelArm).cross(force));
  }else impulse(d,_panelArm,force,1,d.v,d.w);
}
const _windForce=V3(),_windTorque=V3(),_windAxis=V3(),_windLocal=V3(),_windV=V3(),_windW=V3();
const _windUp=V3(),_windR=V3(),_windLoad=V3(),_windTangent=V3();
const _windInverse=new THREE.Quaternion();
function hullWindLoad(d,ground){
  _windForce.set(0,0,0);_windTorque.set(0,0,0);
  _windInverse.copy(d.q).invert();
  _windLocal.copy(weather.wind).applyQuaternion(_windInverse);
  _windV.copy(d.v).applyQuaternion(_windInverse);_windW.copy(d.w).applyQuaternion(_windInverse);
  _windUp.set(0,1,0).applyQuaternion(_windInverse);
  const height=d.x.y-ground;
  const pressure=VD.aeroDragK(d.o.rock ? .85 : 1);
  for(const {n,center,area} of d.sh.airFaces){
    const scale=windAtHeight(height+center.dot(_windUp));
    _windR.copy(_windW).cross(center).add(_windV).addScaledVector(_windLocal,-scale);
    const normalSpeed=_windR.dot(n);
    if(normalSpeed<=0)continue;
    const force=-pressure*area*normalSpeed*normalSpeed;
    _windForce.addScaledVector(n,force);
    _windTorque.addScaledVector(_windR.copy(center).cross(n),force);
  }
  _windForce.applyQuaternion(d.q);_windTorque.applyQuaternion(d.q);
}
function windOvercomesSupport(d,ground,windSpeed){
  const {o,sh}=d,weight=o.mass*9.81;
  // Cota barata antes de proyectar las caras de cuerpos dormidos.
  const topSpeed=windSpeed*windAtHeight(d.x.y+sh.rad-ground);
  if(VD.aeroDragK(sh.airArea*1.28)*topSpeed*topSpeed<weight*.02)return false;
  // En reposo, una ráfaga con el mismo rumbo solo cambia la presión (v²).
  const cached=o.restWind??(o.restWind={pos:V3(),quat:new THREE.Quaternion(),force:V3(),torque:V3()});
  const speed2=windSpeed*windSpeed;
  if(cached.from!==weather.windFrom||cached.ground!==ground||(o.aeroPanel&&cached.deform!==deformVersion)||
     !cached.pos.equals(d.x)||!cached.quat.equals(d.q)){
    if(o.aeroPanel){
      _windForce.set(0,0,0);_windTorque.set(0,0,0);
      applyPanelWind(d,o.aeroPanel,1,_windTorque,_windForce);
    }else hullWindLoad(d,ground);
    cached.from=weather.windFrom;cached.ground=ground;cached.deform=deformVersion;
    cached.pos.copy(d.x);cached.quat.copy(d.q);
    cached.force.copy(_windForce).divideScalar(speed2);
    cached.torque.copy(_windTorque).divideScalar(speed2);
  }else{
    _windForce.copy(cached.force).multiplyScalar(speed2);
    _windTorque.copy(cached.torque).multiplyScalar(speed2);
  }
  const normal=groundNormal(d.x.x,d.x.z);
  const load=_windLoad.copy(_windForce);load.y-=weight;
  const supported=-load.dot(normal);
  if(supported<=0)return true;
  const friction=terrainMu(sampleTerrain(d.x.x,d.x.z))*(o.groundGrip??1);
  if(load.addScaledVector(normal,supported).length()>friction*supported)return true;
  const localUp=_windUp.copy(normal).applyQuaternion(_windInverse.copy(d.q).invert());
  let bottom=Infinity;
  for(const point of sh.V)bottom=Math.min(bottom,point.dot(localUp));
  // Momento respecto de la huella; el peso resiste hasta el borde de apoyo.
  const torque=_windAxis.copy(normal).multiplyScalar(-bottom).cross(load).add(_windTorque);
  torque.addScaledVector(normal,-torque.dot(normal));
  if(torque.lengthSq()<1e-8)return false;
  const edge=_windTangent.copy(torque).normalize().cross(normal).applyQuaternion(_windInverse);
  let support=.04*sh.rad;
  for(const point of sh.V){
    if(point.dot(localUp)<=bottom+.02)support=Math.max(support,point.dot(edge));
  }
  return torque.length()>supported*support;
}
let pairStep=0;
function solveWorld(dt,carSupports){
  if(!indexReady)indexSolids();indexReady=false;pairStep++;
  const carAsleep=!!car.asleep;
  carDyn.x=bodyCenter.copy(car.pos).add(centerOffset()); carDyn.v=car.vel; carDyn.w=car.angVel; carDyn.im=carAsleep||car.pinned?0:1/vehicleMass();
  carDyn.pv.set(0,0,0); carDyn.pw.set(0,0,0);
  contacts.length=0;
  const list=solverBodies,awake=solverAwake,hanging=solverPinned;
  const windSpeed=weather.wind.length();
  list.length=awake.length=hanging.length=0;
  for(const o of BODIES){
    if(o.dead)continue;
    const grabbed=bodyGrab.engaged&&bodyGrab.body===o;
    if(grabbed){
      wakeBody(o);
      if(isAnchored(o)){o.uprooted=true;o.anchorBase=null;o.anchorWear=0;}
    }
    if(o.pin||o.rest&&o.onCar&&!carAsleep)wakeBody(o);
    const d=bodyDyn(o); d.grabbed=grabbed; list.push(d);
    // Un objeto dormido se reactiva si el agua recién llegada logra levantarlo.
    if(!d.im&&o.rest&&!isAnchored(o)){
      const level=waterSurfaceAt(d.x.x,d.x.z),r=o.waterRadius||d.sh.rad*0.8;
      const submerged=clamp((level-d.x.y+r)/(2*r),0,1);
      if(submerged*1000*(o.displacement||o.mass/o.dens)>o.mass*1.02||
         (windSpeed>0&&windOvercomesSupport(d,groundHeight(d.x.x,d.x.z),windSpeed))){
        wakeBody(o);d.im=1/o.mass;d.ii=1/o.inertia;
      }
    }
    if(!d.im)continue;
    awake.push(d); o.ground=false; o.onCar=false;
    d.v.y-=9.81*dt;
    if(windSpeed>0){
      if(o.aeroPanel)applyPanelWind(d,o.aeroPanel,dt);
      else{
        hullWindLoad(d,groundHeight(d.x.x,d.x.z));
        d.v.addScaledVector(_windForce,dt*d.im);
        d.w.addScaledVector(_windTorque,dt*d.ii);
      }
    }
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
      _g.copy(bodyGrab.local).applyQuaternion(d.q).add(o.mesh.position); // punto agarrado
      const r=_g.clone().sub(d.x), pv=d.w.clone().cross(r).add(d.v);
      const F=bodyGrab.target.clone().sub(_g).multiplyScalar(42).addScaledVector(pv,-11.6);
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
          if(mat==='wood')playWoodContact(2.5,o.mass);
          else if(o.kind!=='rock')playImpactSound(2.5,o.force*o.crushAcc);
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
    if(o.dead||!o.onCar||o.mass<4*vehicleMass()||(bodyGrab.engaged&&bodyGrab.body===o))continue;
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
