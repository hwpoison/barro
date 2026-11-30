/* ======== 07 · PARTICLES — salpicaduras con shader, colisión con el casco, abanico corona y humo ======== */
'use strict';
/* Splash / dust particles — dedicated shader (was: one 64 px radial
   sprite at a fixed size for everything, so mud, water and dust all
   read as the same soft dots). Now each particle carries a KIND and
   the fragment shader shapes it accordingly:
   - WATER (kind 1): a teardrop droplet — round belly, tapered tail,
     a specular glint at the upper left and a brighter refraction rim;
     it STRETCHES vertically as it falls faster and fades out at the
     end of its arc.
   - MUD / DIRT / SAND (kind 0): a thick clump — an irregular fbm
     noise blob (procedural 256 px texture, no asset) with a dense
     opaque core, lumpy light/dark shading and a slow tumble; it
     stays opaque and only fades in its last moments, like real
     thrown soil.
   - SPARK (kind 2): a small hot disc with a white core.
   - SHEET / FILAMENT (kind 3): a tapered streak — thin at both
     ends, stretched along its motion — the blades and filaments a
     real splash is made of (crown walls, stretched ligaments).
     Bright colours get a white-hot core (water glinting); dark
     colours stay matte (mud blades). Emitted in crown fans by
     spawnSplashFan: sheets on a rising arc, droplets of widely
     varied sizes around them, one big slow clump for mud.
   - MIST (kind 4): a big, very faint fbm puff that grows and
     dissipates — the fine spray haze around a hard splash.
   Per-particle size / alpha / rotation / stretch are attributes, so
   the whole cloud is still one draw call. */
const PMAX=1200;
const pGeo=new THREE.BufferGeometry();
const pPos=new Float32Array(PMAX*3),pCol=new Float32Array(PMAX*3);
const pSize=new Float32Array(PMAX),pAlpha=new Float32Array(PMAX),pRot=new Float32Array(PMAX),pKind=new Float32Array(PMAX),pStretch=new Float32Array(PMAX);
const pVelocity=new Float32Array(PMAX*3);
pGeo.setAttribute('aVelocity',new THREE.BufferAttribute(pVelocity,3));
pGeo.setAttribute('position',new THREE.BufferAttribute(pPos,3));
pGeo.setAttribute('aCol',new THREE.BufferAttribute(pCol,3));
pGeo.setAttribute('aSize',new THREE.BufferAttribute(pSize,1));
pGeo.setAttribute('aAlpha',new THREE.BufferAttribute(pAlpha,1));
pGeo.setAttribute('aRot',new THREE.BufferAttribute(pRot,1));
pGeo.setAttribute('aKind',new THREE.BufferAttribute(pKind,1));
pGeo.setAttribute('aStretch',new THREE.BufferAttribute(pStretch,1));
const pCanvas=document.createElement('canvas');pCanvas.width=pCanvas.height=256;
{ // fbm value noise baked once (R channel) — the clump breakup map
  let _seed=987654321; const rnd=()=>{ _seed=(_seed*1103515245+12345)&0x7fffffff; return _seed/0x7fffffff; };
  const LAT=32, lat=new Float32Array(LAT*LAT); for(let i=0;i<LAT*LAT;i++)lat[i]=rnd();
  const latAt=(x,y)=>lat[((y%LAT+LAT)%LAT)*LAT+((x%LAT+LAT)%LAT)];
  const vnoise=(x,y)=>{ const xi=Math.floor(x), yi=Math.floor(y), xf=x-xi, yf=y-yi, u=xf*xf*(3-2*xf), v=yf*yf*(3-2*yf);
    return latAt(xi,yi)*(1-u)*(1-v)+latAt(xi+1,yi)*u*(1-v)+latAt(xi,yi+1)*(1-u)*v+latAt(xi+1,yi+1)*u*v; };
  const fbm=(x,y)=>{ let a=0.52,s=0; for(let o=0;o<5;o++){ s+=a*vnoise(x,y); x=x*2.13+13.7; y=y*2.13+7.9; a*=0.55; } return s; };
  const g=pCanvas.getContext('2d'), img=g.createImageData(256,256), d=img.data;
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){
    const n=fbm(x/256*7+2.3,y/256*7+5.9)*0.72+fbm(x/256*19+8.1,y/256*19+3.4)*0.42;
    const o=(y*256+x)*4; const v=Math.round(Math.min(1,Math.max(0,n))*255);
    d[o]=v; d[o+1]=v; d[o+2]=v; d[o+3]=255;
  }
  g.putImageData(img,0,0);
}
const pMat=new THREE.ShaderMaterial({
  uniforms:{uTex:{value:new THREE.CanvasTexture(pCanvas)},uScale:{value:330*Math.min(devicePixelRatio,1.75)}},
  transparent:true, depthWrite:false,
  vertexShader:[
    'attribute vec3 aCol; attribute float aSize; attribute float aAlpha; attribute float aRot; attribute float aKind; attribute float aStretch;',
    'uniform float uScale; attribute vec3 aVelocity;',
    'varying vec3 vC; varying float vA; varying float vR; varying float vK; varying float vSt;',
    'void main(){ vC=aCol; vA=aAlpha; vR=aRot; vK=aKind; vSt=aStretch;',
    '  vec4 mv=modelViewMatrix*vec4(position,1.0);',
    // Orientación en pantalla tomada de la velocidad proyectada de la gota.
    '  if(aKind==1.0 || aKind==3.0 || aKind==9.0 || aKind==11.0 || aKind==13.0){vec3 vel=mat3(modelViewMatrix)*aVelocity;',
    '    vec2 dir=vel.xy+mv.xy*(vel.z/max(0.01,-mv.z));',
    '    if(dot(dir,dir)>0.0001)vR=atan(dir.x,dir.y);}',
    '  gl_PointSize=aSize*(uScale/max(1.0,-mv.z));',
    '  gl_Position=projectionMatrix*mv; }'
  ].join('\n'),
  fragmentShader:[
    'uniform sampler2D uTex;',
    'varying vec3 vC; varying float vA; varying float vR; varying float vK; varying float vSt;',
    'void main(){',
    '  vec2 pc=gl_PointCoord*2.0-1.0;',           // -1..1, y down (top = -1)
    '  float c=cos(vR), s=sin(vR);',
    '  vec2 rp=mat2(c,-s,s,c)*pc;',
    '  vec3 col=vC; float a=0.0;',
    // Gotas y láminas dejan ver el fondo. Un borde estrecho y un reflejo
    // localizado describen su curvatura; la neblina tiene menor espesor óptico.
    '  if(vK>12.5){',
    '    float d=length(rp*vec2(1.65,1.0));',
    '    float n=texture2D(uTex,rp*0.5+0.5).r;',
    '    a=(1.0-smoothstep(0.06,0.96,d+(0.52-n)*0.55))*(0.30+0.70*n);',
    '  }else if(vK>7.5){',
    '    vec2 q=rp; float edge; float glint; float thickness;',
    '    if(vK>11.5){',
    '      float n=texture2D(uTex,rp*0.5+0.5).r;',
    '      a=(1.0-smoothstep(0.12,0.96,length(rp)+(0.5-n)*0.65))*n*0.58;',
    '      col=mix(vC,vec3(0.77,0.86,0.90),0.45);',
    '    }else{',
    '      if(vK>10.5){',
    '        q.x=q.x*(2.2+vSt)-0.58*(q.y*q.y-0.35);',
    '        edge=length(q); thickness=0.15;',
    '      }else{',
    '        q.x*=1.25+vSt; q.x/=0.9+0.19*q.y;',
    '        edge=length(q); thickness=0.24;',
    '      }',
    '      float rim=smoothstep(0.48,0.88,edge);',
    '      glint=1.0-smoothstep(0.02,0.25,length((q-vec2(-0.27,-0.48))*vec2(1.6,0.8)));',
    '      a=(1.0-smoothstep(0.82,1.0,edge))*(thickness+0.33*rim+0.39*glint);',
    '      col=mix(vC,vec3(0.85,0.92,0.96),0.10+0.38*rim+0.48*glint);',
    '    }',
    '  }else if(vK>6.5){',
    '    float spine=rp.x-0.20*(rp.y*rp.y-0.3);',
    '    float blade=abs(spine)*4.8+abs(rp.y)*0.92;',
    '    a=1.0-smoothstep(0.78,0.96,blade); col*=0.78+0.30*(1.0-abs(rp.y));',
    '  } else if(vK>5.5){',
    '    vec2 grid=rp*3.5; vec2 tile=floor(grid);',
    '    vec2 off=texture2D(uTex,fract(tile*0.197+0.31)).rg*0.55;',
    '    vec2 grain=fract(grid)-0.24-off;',
    '    a=(1.0-smoothstep(0.08,0.24,abs(grain.x)+abs(grain.y)*0.75))*(1.0-smoothstep(0.52,0.98,length(rp)));',
    '  } else if(vK>4.5){',
    '    float edge=max(abs(rp.x)*1.38+rp.y*0.32,abs(rp.y)*1.6-rp.x*0.38);',
    '    a=1.0-smoothstep(0.75,0.96,edge); col*=0.72+0.33*step(0.0,rp.x+rp.y*0.5);',
    '  } else if(vK>3.5){',                               // mist: big soft fbm puff, very faint
    '    float d=length(rp);',
    '    float n=texture2D(uTex,rp*0.5+0.5).r;',
    '    a=(1.0-smoothstep(0.15,0.94,d+(0.53-n)*0.8))*(0.18+0.82*n);',
    '    col=mix(vC,vec3(1.0),0.22);',
    '  } else if(vK>2.5){',                        // sheet / filament: tapered streak
    '    vec2 q=rp; q.x=q.x*(2.8+vSt)-0.55*(q.y*q.y-0.35);',          // stretched along its motion
    '    float taper=sqrt(max(0.0,1.0-q.y*q.y));', // lens profile: thin at both ends
    '    float d=abs(q.x)/max(taper,0.02);',
    '    a=(1.0-smoothstep(0.30,0.92,d))*0.92;',
    '    float core=(1.0-smoothstep(0.0,0.55,d));',
    '    float lum=dot(vC,vec3(0.3333));',         // bright sheets glint white; mud stays matte
    '    col=mix(vC,vec3(1.0),core*smoothstep(0.30,0.85,lum)*0.65);',
    '  } else if(vK>1.5){',                         // spark: hot disc, white core
    '    float d=length(rp);',
    '    a=(1.0-smoothstep(0.08,1.0,d));',
    '    col=mix(vC,vec3(1.0),(1.0-smoothstep(0.0,0.55,d))*0.7);',
    '  } else if(vK>0.5){',                        // water droplet
    '    vec2 q=rp; q.x*=1.5+vSt;',              // elongate with fall speed
    '    q.x/=(1.0-0.42*(1.0-smoothstep(-1.0,0.25,q.y)));', // taper the tail (top)
    '    float d=length(vec2(q.x,q.y*0.94));',
    '    a=(1.0-smoothstep(0.70,1.0,d))*0.92;',
    '    float hi=(1.0-smoothstep(0.0,0.42,length(rp-vec2(-0.34,-0.40))));', // specular glint
    '    float rim=smoothstep(0.30,0.95,d)*0.28;', // bright refraction rim
    '    col=mix(vC,vec3(1.0),clamp(hi*0.85+rim,0.0,1.0));',
    '  } else {',                                  // mud / dirt clump
    '    vec2 q=rp*1.18; float d=length(q);',
    '    float n=texture2D(uTex,rp*0.5+0.5).r;',
    '    float edge=0.48+0.54*n; d=max(abs(q.x)*1.22+0.21*q.y,abs(q.y)-0.24*q.x);',                 // noise eats the rim: chunky edge
    '    a=1.0-smoothstep(edge-0.16,edge,d);',
    '    col=vC*(0.76+0.42*n);',                   // lumpy shading, dark thick heart
    '  }',
    '  a*=vA;',
    '  if(a<0.004) discard;',
    '  gl_FragColor=vec4(col,a); }'
  ].join('\n')
});
const points=new THREE.Points(pGeo,pMat);
points.frustumCulled=false;points.renderOrder=3;scene.add(points);
const parts=[];for(let i=0;i<PMAX;i++){parts.push({life:0,maxLife:1,vx:0,vy:0,vz:0,g:9.8,w:false,kind:0,size:0.2,rot:0,rotV:0,alpha0:0.9});pPos[i*3+1]=-50;}
const pGeoBuffers=Object.values(pGeo.attributes);
for(const attr of pGeoBuffers)attr.setUsage(THREE.DynamicDrawUsage);
pGeo.setDrawRange(0,0);
let pCursor=0;
const FX_WIND_DUST=13;
const _c=new THREE.Color();
/* ---- Hull collision for splash particles -------------------------
   Splash particles used to fly THROUGH the body and out of the
   roof: nothing ever tested them against the vehicle. Now every
   particle is tested, each step, against the same body box the
   water shader keeps the water out of (hullBox(): the body meshes'
   Box3 in vehicle space — wheels excluded, so spray below the
   floor pan and beside the tyres is untouched). A particle found
   inside is pushed out through its nearest face and its velocity
   reflected off that face, damped (mist just stops against the
   panel), so spray bounces and slides off the bodywork and the
   roof instead of crossing them. spawnParticle also ejects (no
   reflection) so a wheel emitter can never birth a particle
   already inside the body volume. */
const _pq=new THREE.Quaternion(), _pl=V3(), _pv=V3();
function collideParticleHull(i,p,reflect){
  const hb=hullBox(); if(!hb)return;
  _pq.copy(car.quat).invert();
  _pl.set(pPos[i*3],pPos[i*3+1],pPos[i*3+2]).sub(car.pos).applyQuaternion(_pq);
  const mn=hb.min, mx=hb.max;
  if(_pl.x<mn.x||_pl.x>mx.x||_pl.y<mn.y||_pl.y>mx.y||_pl.z<mn.z||_pl.z>mx.z)return;
  const dxn=_pl.x-mn.x, dxp=mx.x-_pl.x, dyn=_pl.y-mn.y, dyp=mx.y-_pl.y, dzn=_pl.z-mn.z, dzp=mx.z-_pl.z;
  let m=dxn, ax=0, sg=-1;
  if(dxp<m){m=dxp;ax=0;sg=1;} if(dyn<m){m=dyn;ax=1;sg=-1;} if(dyp<m){m=dyp;ax=1;sg=1;}
  if(dzn<m){m=dzn;ax=2;sg=-1;} if(dzp<m){ax=2;sg=1;}
  _pv.set(p.vx,p.vy,p.vz).applyQuaternion(_pq);
  const rest=p.kind===4?0:0.28; // mist does not bounce, it presses and stops
  if(ax===0){ _pl.x=(sg<0?mn.x:mx.x)+sg*0.01; if(reflect){_pv.x=sg*Math.abs(_pv.x)*rest; _pv.y*=0.78; _pv.z*=0.78;} }
  else if(ax===1){ _pl.y=(sg<0?mn.y:mx.y)+sg*0.01; if(reflect){_pv.y=sg*Math.abs(_pv.y)*rest; _pv.x*=0.78; _pv.z*=0.78;} }
  else { _pl.z=(sg<0?mn.z:mx.z)+sg*0.01; if(reflect){_pv.z=sg*Math.abs(_pv.z)*rest; _pv.x*=0.78; _pv.y*=0.78;} }
  _pl.applyQuaternion(car.quat).add(car.pos);
  pPos[i*3]=_pl.x; pPos[i*3+1]=_pl.y; pPos[i*3+2]=_pl.z;
  if(reflect){ _pv.applyQuaternion(car.quat); p.vx=_pv.x; p.vy=_pv.y; p.vz=_pv.z; }
}
// Lee el mismo triángulo que dibuja la superficie: en la orilla también
// cuenta el alfa de sus vértices. Se consulta al emitir, no durante el vuelo.
function liquidSprayAppearance(x,z,tint){
  const b=waterBodies.find(body=>body.contains(x,z));
  if(!b){
    tint.copy(WATER_BASE).multiply(waveMat.color).convertLinearToSRGB();
    const level=floodSurface(x,z);
    return waveMat.opacity*sstep(0,0.04,level-groundHeight(x,z));
  }
  const gx=(x-b.x0)/b.dx,gz=(z-b.z0)/b.dz;
  const i=Math.min(b.nx-2,Math.floor(gx)),j=Math.min(b.nz-2,Math.floor(gz));
  const part=b.parts[Math.floor(i/b.stripWidth)],attr=part.g.attributes.color.array;
  const a=(j*part.W+i-part.s0)*4,u=gx-i,v=gz-j,d=Math.max(0,u+v-1);
  const bottom=a+4*part.W;
  const sample=c=>(1-u-v+d)*attr[a+c]+(u-d)*attr[a+4+c]+
    (v-d)*attr[bottom+c]+d*attr[bottom+4+c];
  const mat=part.material;
  tint.setRGB(sample(0),sample(1),sample(2)).multiply(mat.color).convertLinearToSRGB();
  return clamp(sample(3)*mat.opacity,0,1);
}
// Los índices conservan su orden original para las transparencias y la grabadora.
function includeEffectSlot(geometry,index){
  geometry.userData.replayClean=false;
  const range=geometry.drawRange;
  if(!range.count){geometry.setDrawRange(index,1);return;}
  const first=Math.min(range.start,index),end=Math.max(range.start+range.count,index+1);
  geometry.setDrawRange(first,end-first);
}
function spawnParticle(x,y,z,vx,vy,vz,hex,life,grav,opt){
  /* Presets de rendimiento (04-scene, gfxState.particleRate): con
     tasa <1 (Bajo/Medio) se descarta esta proporción de spawns al
     azar — TODAS las emisiones pasan por acá o por spawnSplashFan,
     así que la cantidad total de partículas escala con el preset. */
  if(typeof gfxState!=='undefined'&&gfxState.particleRate<1&&Math.random()>=gfxState.particleRate)return;
  const i=pCursor;includeEffectSlot(pGeo,i);
  if(pGeoBuffers[0].updateRanges.length){
    for(const attr of pGeoBuffers)markBufferRange(attr,i,i);
  }
  pCursor=(pCursor+1)%PMAX;const p=parts[i];
  p.life=life;p.maxLife=Math.max(0.05,life);p.vx=vx;p.vy=vy;p.vz=vz;p.g=grav||9.8;p.w=!!opt?.water;
  p.kind=(opt&&opt.kind!==undefined)?opt.kind:(p.w?1:(hex===0xffc45a?2:0));
  if(p.kind===1){ p.size=0.09+Math.random()*0.13; p.alpha0=0.85; p.rot=0; p.rotV=0; }        // droplets: small, glassy
  else if(p.kind===2){ p.size=0.05+Math.random()*0.07; p.alpha0=1.0; p.rot=0; p.rotV=0; }     // sparks: tiny
  else if(p.kind===3){ p.size=0.18+Math.random()*0.14; p.alpha0=0.85; p.rot=(Math.random()-0.5)*0.9; p.rotV=(Math.random()-0.5)*1.5; } // sheets/filaments
  else if(p.kind===4||p.kind===FX_WIND_DUST){ p.size=0.5+Math.random()*0.5; p.alpha0=0.16; p.rot=Math.random()*6.28; p.rotV=(Math.random()-0.5)*0.4; }
  else { p.size=0.15+Math.random()*0.23; p.alpha0=0.96; p.rot=Math.random()*6.28; p.rotV=(Math.random()-0.5)*7; } // clumps: bigger, tumbling
  if(opt&&opt.size)p.size=opt.size;
  if(opt&&opt.alpha!==undefined)p.alpha0=opt.alpha;
  pPos[i*3]=x;pPos[i*3+1]=y;pPos[i*3+2]=z;_c.setHex(hex);
  if(p.w)p.alpha0*=liquidSprayAppearance(opt.sourceX??x,opt.sourceZ??z,_c);
  pCol[i*3]=_c.r;pCol[i*3+1]=_c.g;pCol[i*3+2]=_c.b;
  pSize[i]=p.size;pKind[i]=p.kind+(p.w?8:0);pRot[i]=p.rot;pStretch[i]=0;pAlpha[i]=0;
  collideParticleHull(i,p,false);updateSprayVelocity(i,p); // never born inside the body volume
}
/* Crown fan — the shape a real splash takes (see the reference
   sequence): material leaves the tyre / impact point as a rising
   crown of stretched SHEETS and filaments, with droplets of widely
   varied sizes breaking off the rim, plus a mist puff for water or
   one big slow clump for mud. (dx,dz) = horizontal throw direction,
   power scales every velocity. All arcs are ballistic (gravity in
   stepParticles), nothing is painted on. */
function spawnSplashFan(x,y,z,dx,dz,power,hex,water){
  const nS=power>0.9?3:2;
  for(let k=0;k<nS;k++){ // sheets on the rising arc of the crown
    const sp=(1.1+Math.random()*1.5)*power, el=0.75+Math.random()*0.65;
    spawnParticle(x,y+0.04,z,dx*sp+(Math.random()-0.5)*0.9,sp*el+0.7,dz*sp+(Math.random()-0.5)*0.9,
      hex,0.38+Math.random()*0.24,water?7:8.5,{water,kind:3,size:0.15+Math.random()*0.16,alpha:water?0.78:0.95});
  }
  for(let k=0;k<3;k++){ // droplets / small clumps breaking off, wide size spread
    const sp=(0.7+Math.random()*1.9)*power;
    spawnParticle(x,y+0.03,z,dx*sp+(Math.random()-0.5)*1.7,1.0+Math.random()*1.7*power,dz*sp+(Math.random()-0.5)*1.7,
      hex,0.45+Math.random()*0.35,water?7:8.5,
      water?{water,kind:1,size:0.035+Math.pow(Math.random(),1.8)*0.17,alpha:0.9}
            :{kind:0,size:0.06+Math.pow(Math.random(),1.6)*0.22,alpha:0.97});
  }
  if(water){ // fine spray haze
    if(Math.random()<0.65)spawnParticle(x,y+0.10,z,dx*power*0.35,0.5+Math.random()*0.5,dz*power*0.35,
      hex,0.7+Math.random()*0.4,1.2,{water,kind:4,size:0.5+Math.random()*0.5,alpha:0.15});
  } else { // mud crowns with one big slow clump
    spawnParticle(x,y+0.05,z,dx*power*0.5,(1.1+Math.random()*0.9)*power,dz*power*0.5,
      hex,0.55+Math.random()*0.3,9,{kind:0,size:0.24+Math.random()*0.20,alpha:0.98});
  }
  /* Ultra (particleRate >1): el abanico suma gotas/terrones extra —
     la única vía de superar la cantidad «de fábrica», porque el
     descarte probabilístico de spawnParticle solo puede restar. */
  if(typeof gfxState!=='undefined'&&gfxState.particleRate>1){
    const extra=Math.round(3*(gfxState.particleRate-1));
    for(let k=0;k<extra;k++){
      const sp=(0.7+Math.random()*1.9)*power;
      spawnParticle(x,y+0.03,z,dx*sp+(Math.random()-0.5)*1.7,1.0+Math.random()*1.7*power,dz*sp+(Math.random()-0.5)*1.7,
        hex,0.45+Math.random()*0.35,water?7:8.5,
        water?{water,kind:1,size:0.035+Math.pow(Math.random(),1.8)*0.17,alpha:0.9}
              :{kind:0,size:0.06+Math.pow(Math.random(),1.6)*0.22,alpha:0.97});
    }
  }
}
// Una tasa por segundo evita ráfagas de cantidad fija. La parte fraccionaria
// se sortea una vez, sin acumular emisiones pendientes al parar o rebobinar.
function sprayCount(rate,dt){
  const expected=Math.min(4,Math.max(0,rate*dt)),whole=Math.floor(expected);
  return whole+(Math.random()<expected-whole?1:0);
}
function emitContactSpray(terrain,x,y,z,forward,side,vLong,vLat,slip,slipWork,load,nominal,width,dt,burial=0,radius=0){
  const profile=terrain.spray||TERRAINS.dirt.spray;
  if(load<=0)return;
  // Una película deja salir barro junto con el agua. Cuando la rueda queda
  // sumergida, la estela superficial de agua toma el relevo.
  const depth=terrain.waterDepth||0;
  const exposure=profile.pickup&&radius>0?1-sstep(0.025,radius*0.7,depth):Number(depth<=0.025);
  if(!exposure)return;
  const moisture=clamp(terrain.moist||0,0,1),speed=Math.hypot(vLong,vLat);
  // La potencia disipada por unidad de carga mide cuánto está raspando la rueda.
  // Un pedal a fondo con el coche detenido no aporta energía al efecto.
  const shear=Math.min(Math.hypot(slip,vLat),slipWork/Math.max(load,1));
  const abrasion=Math.max(0,shear-profile.threshold);
  // El neumático recoge barro al girar dentro del surco. Una rueda bloqueada
  // puede raspar el suelo, pero no transportar terrones hacia arriba por su arco.
  const tread=vLong+slip;
  const immersion=radius>0?clamp(burial/radius,0,0.8):0;
  const spin=Math.min(Math.abs(slip),Math.abs(tread));
  const churn=profile.pickup*Math.sqrt(immersion)*sstep(0.2,5,spin)*sstep(0,1.3,shear);
  const carried=churn*Math.min(Math.abs(tread),12);
  const loaded=Math.sqrt(clamp(load/nominal,0,3));
  const rate=exposure*Math.min(75+30*churn,(profile.roll*speed+profile.shear*abrasion+6*carried)*loaded);
  const count=sprayCount(rate*Math.max(1,gfxState.particleRate),dt);
  for(let i=0;i<count;i++){
    const cloud=Math.random()<profile.cloud*(1-moisture);
    if(profile.kind===FX_CLOUD&&!cloud)continue;
    const peeled=churn>0&&Math.random()<churn;
    const kind=peeled&&profile.kind===FX_SHEET&&Math.random()<0.45?FX_CLAY:cloud?FX_CLOUD:profile.kind;
    // El terrón sale desde el flanco que asciende. Al invertir la marcha
    // cambian tanto el punto de desprendimiento como el sentido del abanico.
    const angle=peeled?(0.4+0.8*Math.random())*Math.sqrt(immersion):0;
    const release=-Math.sign(tread)*radius*Math.sin(angle);
    const rise=radius*(1-Math.cos(angle));
    const across=(Math.random()-0.5)*width*(1+0.65*churn),trail=Math.random()*dt;
    const fx=forward.x*vLong+side.x*vLat,fz=forward.z*vLong+side.z*vLat;
    const throwLong=clamp(-slip*0.32-vLong*0.10,-6,6);
    const throwSide=clamp(vLat*0.28+across/width*(0.6+abrasion*0.14),-4,4);
    const loft=carried*(0.11+0.14*Math.abs(across)/width)+profile.lift*(0.5+Math.min(4,0.08*speed+0.28*abrasion))*(0.55+Math.random());
    const size=(cloud?Math.max(0.30,profile.size):profile.size)*(0.55+Math.random())*(1+0.02*Math.min(abrasion,10))*(1+0.65*churn);
    spawnParticle(x+side.x*across+forward.x*release-fx*trail,y+0.045+rise,z+side.z*across+forward.z*release-fz*trail,
      forward.x*throwLong+side.x*throwSide,loft,forward.z*throwLong+side.z*throwSide,
      cloud?profile.cloudColor:terrain.color,cloud?0.72+Math.random()*0.35:0.26+loft*0.16,cloud?0.40:9.81,
      {kind,size,alpha:cloud?0.15+0.14*clamp(abrasion/8,0,1):0.92});
  }
}
// Choque o aterrizaje: arroja fragmentos del material realmente removido.
function emitSurfaceImpact(terrain,x,y,z,dx,dz,speed){
  const profile=terrain.spray||TERRAINS.dirt.spray;
  if(profile.kind===FX_CLOUD||terrain.waterDepth>0.025)return;
  const power=clamp(speed,0,12);
  for(let j=0;j<Math.min(9,Math.floor(power*1.15));j++){
    const angle=Math.random()*2*Math.PI,kick=power*(0.12+0.24*Math.random());
    const cloud=Math.random()<profile.cloud*(1-(terrain.moist||0));
    spawnParticle(x,y+0.04,z,dx*kick+Math.cos(angle)*kick,kick*(0.6+profile.lift),
      dz*kick+Math.sin(angle)*kick,cloud?profile.cloudColor:terrain.color,
      cloud?0.8:0.3+power*0.025,cloud?0.6:9.81,
      {kind:cloud?FX_CLOUD:profile.kind,size:(cloud?0.35:profile.size)*(0.55+Math.random()),alpha:cloud?0.22:0.92});
  }
}
function emitWaterTrail(x,y,z,hx,hz,long,lat,spin,sub,radius,width,dt){
  const speed=Math.hypot(long,lat),force=clamp(speed+0.45*Math.abs(spin-long),0,24);
  const wet=clamp(sub/Math.max(radius*0.65,0.01),0,1);
  const count=sprayCount(Math.min(95,force*6)*wet*Math.max(1,gfxState.particleRate),dt);
  for(let i=0;i<count;i++){
    const sign=Math.random()<0.5?-1:1,back=-Math.sign(long||spin);
    const lateral=sign*(0.5+Math.random())*force*(0.08+0.14*wet)+0.12*lat;
    const rear=back*force*(0.08+Math.random()*0.22),trail=Math.random()*dt;
    const u=Math.random(),kind=u<0.28*wet?FX_SHEET:u>1-0.13*clamp(force/12,0,1)?FX_CLOUD:FX_DROP;
    const size=(kind===FX_SHEET?0.26:kind===FX_CLOUD?0.46:0.08)*(0.5+Math.random())*(0.6+force*0.05);
    spawnParticle(x+hz*sign*width*0.45-(hx*long+hz*lat)*trail,y+0.035,
      z-hx*sign*width*0.45-(hz*long-hx*lat)*trail,hx*rear+hz*lateral,
      (0.35+force*0.16)*(0.45+Math.random()),hz*rear-hx*lateral,
      0xbfe6ee,kind===FX_CLOUD?0.75:0.30+force*0.018,kind===FX_CLOUD?1:9.81,
      {water:true,sourceX:x,sourceZ:z,kind,size,alpha:kind===FX_CLOUD?0.15:kind===FX_SHEET?0.57:0.8});
  }
}
function updateSprayVelocity(i,p){
  pVelocity[i*3]=p.vx;pVelocity[i*3+1]=p.vy;pVelocity[i*3+2]=p.vz;
}
const _dropWater={};
function writeSprayAppearance(i,p){
  const remain=p.life/p.maxLife, age=1-remain, fadeIn=Math.min(1,age/0.05);
  pRot[i]=p.rot; pStretch[i]=0; pSize[i]=p.size;
  if(p.kind===1){ pAlpha[i]=p.alpha0*fadeIn*Math.min(1,remain/0.32); pStretch[i]=p.vy<0?clamp(-p.vy*0.06,0,0.65):clamp(p.vy*0.02,0,0.2); }
  else if(p.kind===2){ pAlpha[i]=p.alpha0*fadeIn*remain; }
  else if(p.kind===3){ pAlpha[i]=p.alpha0*fadeIn*Math.min(1,remain/0.45); pStretch[i]=clamp(Math.hypot(p.vx,p.vy,p.vz)*0.10,0.3,1.5); }
  else if(p.kind===4){ pAlpha[i]=p.alpha0*fadeIn*Math.pow(remain,1.2); pSize[i]=p.size*(1+age*1.7); }
  else if(p.kind===FX_WIND_DUST){pAlpha[i]=p.alpha0*sstep(0,.20,age)*remain;pSize[i]=p.size*(1+age*.7);}
  else { pAlpha[i]=p.alpha0*fadeIn*Math.min(1,remain/0.14); }
}
function stepParticles(dt){
  pGeo.userData.replayClean=false;
  const range=pGeo.drawRange,previousStart=range.start,end=previousStart+range.count;
  if(!range.count)return;
  let landed=0,first=end,last=-1;
  for(let i=range.start;i<end;i++){const p=parts[i];if(p.life<=0)continue;p.life-=dt;
    // La bruma y el polvo pierden velocidad horizontal en el aire; los granos
    // y las briznas conservan más impulso, las piedras siguen su arco balístico.
    const windDust=p.kind===FX_WIND_DUST;
    const ground=windDust?groundHeight(pPos[i*3],pPos[i*3+2]):0;
    const drag=windDust?6:p.kind===FX_CLOUD?3.2:p.kind===FX_BLADE?1.9:p.kind===FX_GRAIN?.85:0;
    const blend=1-1/(1+drag*dt);
    const exposure=windDust?windAtHeight(pPos[i*3+1]-ground):1;
    p.vx+=(weather.wind.x*exposure-p.vx)*blend;p.vz+=(weather.wind.z*exposure-p.vz)*blend;
    p.vy-=p.g*dt;pPos[i*3]+=p.vx*dt;pPos[i*3+1]+=p.vy*dt;pPos[i*3+2]+=p.vz*dt;
    if(windDust&&pPos[i*3+1]<ground&&p.vy<0)p.life=0;
    collideParticleHull(i,p,true); // the body is solid to spray: bounce/slide off, never through
    if(p.w&&p.vy<0&&landed<6){ // spray falling back onto water: small ripple, volume-neutral
      const x=pPos[i*3],y=pPos[i*3+1],z=pPos[i*3+2],sf=sampleWater(_dropWater,x,z).level;
      if(sf>-1e8&&y<sf){landed++;p.life=0;pPos[i*3+1]=-50;pAlpha[i]=0;
        const bd=_dropWater.body;
        if(bd){const a=0.0004*(1+Math.min(-p.vy,6)*0.25);bd.splat(x,z,-a,0.22);bd.splat(x,z,a,0.45);}
        continue;}}
    if(p.life<=0){pPos[i*3+1]=-50;pAlpha[i]=0;continue;}
    first=Math.min(first,i);last=i;
    updateSprayVelocity(i,p);
    if(p.kind!==1&&p.kind!==2)p.rot+=p.rotV*dt;
    writeSprayAppearance(i,p);
  }
  pGeo.setDrawRange(first,last<first?0:last-first+1);
  for(const attr of pGeoBuffers)markBufferRange(attr,previousStart,end-1);
}
/* (Drawn ripple rings were removed at the user's request: the water
   surface now shows ONLY its real deformation — the WaterBody wave
   grid and the Pond/flood levels. Nothing is painted on top of it.) */
/* ---- Engine smoke: its own point cloud + procedural puff texture ----
   The shared splash points use one small radial sprite at a fixed
   size for everything, which made smoke read as flat grey discs.
   Smoke gets a dedicated system: a puff texture generated on a canvas
   with multi-octave value noise (fbm) — irregular, soft-edged, no
   asset file and no network load — and a shader with per-particle
   size / alpha / shade / rotation in a single draw call. A puff is
   born small and dense, GROWS as it rises, ROTATES slowly, LIGHTENS
   as it cools and its density DISSIPATES with age (fade in, then
   pow(1-t) fade out), so consecutive puffs overlap into a soft,
   irregular column instead of a row of identical stamps. */
const SMK_MAX=170;
const smkCanvas=document.createElement('canvas'); smkCanvas.width=smkCanvas.height=256;
{
  // seeded value-noise fbm (deterministic, no Math.random in the texture)
  let _seed=1234567; const rnd=()=>{ _seed=(_seed*1103515245+12345)&0x7fffffff; return _seed/0x7fffffff; };
  const LAT=32, lat=new Float32Array(LAT*LAT); for(let i=0;i<LAT*LAT;i++)lat[i]=rnd();
  const latAt=(x,y)=>lat[((y%LAT+LAT)%LAT)*LAT+((x%LAT+LAT)%LAT)];
  const vnoise=(x,y)=>{ const xi=Math.floor(x), yi=Math.floor(y), xf=x-xi, yf=y-yi, u=xf*xf*(3-2*xf), v=yf*yf*(3-2*yf);
    return latAt(xi,yi)*(1-u)*(1-v)+latAt(xi+1,yi)*u*(1-v)+latAt(xi,yi+1)*(1-u)*v+latAt(xi+1,yi+1)*u*v; };
  const fbm=(x,y)=>{ let a=0.52,s=0; for(let o=0;o<5;o++){ s+=a*vnoise(x,y); x=x*2.13+13.7; y=y*2.13+7.9; a*=0.55; } return s; };
  const g=smkCanvas.getContext('2d'), img=g.createImageData(256,256), d=img.data;
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){
    const dx=(x-128)/128, dy=(y-128)/128, r=Math.hypot(dx,dy);
    const fall=Math.max(0,1-r); const soft=fall*fall*(3-2*fall);
    const n=fbm(x/256*6+3.1, y/256*6+8.7);           // broad billows
    const n2=fbm(x/256*17+11.3, y/256*17+1.9);       // fine wisps
    let a=soft*Math.max(0,(n*0.78+n2*0.38)-0.30)/0.86; // irregular edge: noise eats the rim
    a=Math.pow(Math.min(1,a),1.25);
    const o=(y*256+x)*4; d[o]=d[o+1]=d[o+2]=255; d[o+3]=Math.round(a*255);
  }
  g.putImageData(img,0,0);
}
const smkGeo=new THREE.BufferGeometry();
const smkPos=new Float32Array(SMK_MAX*3), smkSize=new Float32Array(SMK_MAX), smkAlpha=new Float32Array(SMK_MAX), smkShade=new Float32Array(SMK_MAX), smkRot=new Float32Array(SMK_MAX);
for(let i=0;i<SMK_MAX;i++)smkPos[i*3+1]=-999;
smkGeo.setAttribute('position',new THREE.BufferAttribute(smkPos,3));
smkGeo.setAttribute('aSize',new THREE.BufferAttribute(smkSize,1));
smkGeo.setAttribute('aAlpha',new THREE.BufferAttribute(smkAlpha,1));
smkGeo.setAttribute('aShade',new THREE.BufferAttribute(smkShade,1));
smkGeo.setAttribute('aRot',new THREE.BufferAttribute(smkRot,1));
const smkMat=new THREE.ShaderMaterial({
  uniforms:{uTex:{value:new THREE.CanvasTexture(smkCanvas)},uScale:{value:330*Math.min(devicePixelRatio,1.75)}},
  transparent:true, depthWrite:false,
  vertexShader:[
    'attribute float aSize; attribute float aAlpha; attribute float aShade; attribute float aRot;',
    'uniform float uScale;',
    'varying float vA; varying float vS; varying float vR;',
    'void main(){ vA=aAlpha; vS=aShade; vR=aRot;',
    '  vec4 mv=modelViewMatrix*vec4(position,1.0);',
    '  gl_PointSize=aSize*(uScale/max(1.0,-mv.z));',
    '  gl_Position=projectionMatrix*mv; }'
  ].join('\n'),
  fragmentShader:[
    'uniform sampler2D uTex;',
    'varying float vA; varying float vS; varying float vR;',
    'void main(){ vec2 uv=gl_PointCoord-0.5; float c=cos(vR), s=sin(vR);',
    '  uv=mat2(c,-s,s,c)*uv+0.5;',
    '  float a=texture2D(uTex,uv).a*vA;',
    '  if(a<0.004) discard;',
    '  gl_FragColor=vec4(vec3(vS),a); }'
  ].join('\n')
});
const smkPoints=new THREE.Points(smkGeo,smkMat);
smkPoints.frustumCulled=false; smkPoints.renderOrder=4; scene.add(smkPoints);
const smkParts=[];
for(let i=0;i<SMK_MAX;i++)smkParts.push({life:1,max:0,vx:0,vy:0,vz:0,size:1,grow:1,shade:0.4,shadeEnd:0.6,peak:0.35,spin:0,rot:0});
const smkGeoBuffers=Object.values(smkGeo.attributes);
for(const attr of smkGeoBuffers)attr.setUsage(THREE.DynamicDrawUsage);
smkGeo.setDrawRange(0,0);
let smkCursor=0;
function spawnSmoke(x,y,z,vx,vy,vz,dark){
  /* Misma tasa de partículas de los presets (04-scene): el humo
     también se adelgaza en Bajo/Medio. */
  if(typeof gfxState!=='undefined'&&gfxState.particleRate<1&&Math.random()>=gfxState.particleRate)return;
  const i=smkCursor;includeEffectSlot(smkGeo,i);
  if(smkGeoBuffers[0].updateRanges.length){
    for(const attr of smkGeoBuffers)markBufferRange(attr,i,i);
  }
   smkCursor=(smkCursor+1)%SMK_MAX; const p=smkParts[i];
  p.life=0; p.max=1.7+Math.random()*1.3;
  p.vx=vx; p.vy=vy; p.vz=vz;
  p.size=0.5+Math.random()*0.45; p.grow=0.85+Math.random()*0.6;
  p.shade=dark?0.10+Math.random()*0.05:0.36+Math.random()*0.08;
  p.shadeEnd=Math.min(0.72,p.shade+0.30);
  p.peak=dark?0.44:0.34;
  p.rot=Math.random()*6.28; p.spin=(Math.random()-0.5)*0.7;
  smkPos[i*3]=x; smkPos[i*3+1]=y; smkPos[i*3+2]=z;
}
function writeSmokeAppearance(i,p){
  const t=clamp(p.life/p.max,0,1);
  smkSize[i]=p.size+p.grow*p.life;
  smkAlpha[i]=p.peak*Math.min(1,t/0.15)*Math.pow(1-t,1.25);
  smkShade[i]=p.shade+(p.shadeEnd-p.shade)*t;
  smkRot[i]=p.rot;
}
function stepSmoke(dt){
  smkGeo.userData.replayClean=false;
  const range=smkGeo.drawRange,previousStart=range.start,end=previousStart+range.count;
  if(!range.count)return;
  let first=end,last=-1;
  for(let i=range.start;i<end;i++){
    const p=smkParts[i];
    if(p.life>=p.max){ if(smkPos[i*3+1]>-900){smkPos[i*3+1]=-999;smkAlpha[i]=0;} continue; }
    first=Math.min(first,i);last=i;
    p.life+=dt;
    p.vy+=0.32*dt; // buoyancy: the column keeps rising as it expands
    const dr=Math.exp(-0.55*dt); p.vx=p.vx*dr+weather.wind.x*(1-dr);p.vz=p.vz*dr+weather.wind.z*(1-dr);
    smkPos[i*3]+=p.vx*dt; smkPos[i*3+1]+=p.vy*dt; smkPos[i*3+2]+=p.vz*dt;
    p.rot+=p.spin*dt;
    writeSmokeAppearance(i,p);
  }
  smkGeo.setDrawRange(first,last<first?0:last-first+1);
  for(const attr of smkGeoBuffers)markBufferRange(attr,previousStart,end-1);
}
