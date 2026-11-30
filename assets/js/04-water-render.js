/* ======== 04 · AGUA VISUAL — mallas, olas y orillas ======== */
'use strict';

/* Water surfaces */
const waterMat=new THREE.MeshStandardMaterial({color:0x2f5a63,transparent:true,opacity:0.74,roughness:0.12,metalness:0,depthWrite:false});
const isMudSpot=(x,z)=>zoneAt(x,z).startsWith('mud');
/* WaterBody(x0,z0,width,depth,level,cell): one rectangular grid of cells of size `cell` metres starting at world
   (x0,z0), resting surface at `level`. For a pond, set `body.pond = <Pond>` right after construction and call
   refresh() a few times so the edge alpha settles. Per-cell arrays: h/hp/hn wave height now/previous/next,
   wet (1 = water simulated here), base (resting surface), ground (terrain height), dep (pond real depth).
   Each water body is a grid of surface heights obeying a damped wave equation.
   Moving bodies shift water from where they arrive to where they leave (volume
   is conserved), which gives bow waves, wakes and reflections off the banks. */
const waveMat=new THREE.MeshStandardMaterial({vertexColors:true,transparent:true,opacity:0.76,roughness:0.12,metalness:0,depthWrite:false});
// Los sólidos opacos escriben su profundidad antes del pase transparente.
 // Así el agua sigue visible entre piezas y se mezcla sobre las caras sumergidas.
 // Las cajas de desplazamiento pertenecen exclusivamente a la simulación.
const HULL_BOXES=16;
const WATER_BASE=new THREE.Color(0x2f5a63);
const waterBodies=[];
class WaterBody{
  constructor(x0,z0,w,d,level,cell,round){
    const nx=this.nx=Math.round(w/cell)+1, nz=this.nz=Math.round(d/cell)+1;
    Object.assign(this,{x0,z0,level,dx:w/(nx-1),dz:d/(nz-1),active:0,acc:0});
    this.h=new Float32Array(nx*nz); this.hp=new Float32Array(nx*nz); this.hn=new Float32Array(nx*nz);
    this.waveSnapshot=null; // Copia inmutable de las alturas para la grabadora.
    this.connected=new Uint8Array(nx*nz); this.wet=new Uint8Array(nx*nz); this.base=new Float32Array(nx*nz).fill(level); this.pond=false;
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const x=x0+i*this.dx, z=z0+j*this.dz;
      const inside=!round||Math.hypot(x-round.x,z-round.z)<=round.r;
      this.ground=this.ground||new Float32Array(nx*nz); this.ground[j*nx+i]=round&&Math.hypot(x-round.x,z-round.z)>round.r?10:baseHeight(x,z);
      this.wet[j*nx+i]=inside&&this.ground[j*nx+i]<level&&i>0&&j>0&&i<nx-1&&j<nz-1?1:0;
    }
    // surface mesh in strips, so only moving strips are re-uploaded and off-screen ones culled
    this.parts=[]; const STRIP=64;
    this.stripWidth=STRIP;
    this.awake=new Uint8Array(Math.ceil((nx-1)/STRIP));
    this.nextAwake=new Uint8Array(this.awake.length);
    for(let s0=0;s0<nx-1;s0+=STRIP){
      const n=Math.min(STRIP,nx-1-s0), W=n+1;
      const pos=new Float32Array(W*nz*3), nor=new Float32Array(W*nz*3), col=new Float32Array(W*nz*4), idx=[];
      for(let j=0;j<nz;j++)for(let i=0;i<W;i++){
        const o=(j*W+i)*3, q=(j*W+i)*4;
        pos[o]=x0+(s0+i)*this.dx; pos[o+1]=level; pos[o+2]=z0+j*this.dz; nor[o+1]=1;
        col[q]=WATER_BASE.r;col[q+1]=WATER_BASE.g;col[q+2]=WATER_BASE.b;
        if(i<n&&j<nz-1){
          const p=j*W+i, cx=pos[o]+this.dx/2, cz=pos[o+2]+this.dz/2;
          idx.push(p,p+W,p+1,p+W,p+W+1,p+1);
        }
      }
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.BufferAttribute(pos,3));
      g.setAttribute('normal',new THREE.BufferAttribute(nor,3));
      g.setAttribute('color',new THREE.BufferAttribute(col,4));
      g.setIndex(idx); g.computeBoundingSphere(); g.boundingSphere.radius+=0.4;
      const m=new THREE.Mesh(g,waveMat); m.renderOrder=2; scene.add(m);
      this.parts.push({g,s0,W,material:m.material});
    }
    waterBodies.push(this);
    this.upload(true);
  }
  contains(x,z){return x>this.x0&&z>this.z0&&x<this.x0+(this.nx-1)*this.dx&&z<this.z0+(this.nz-1)*this.dz;}
  /* add a smooth bump of water of the given volume (m3, negative = hollow). Safe to call every frame:
     displacement only (no velocity), capped per cell, ignores dry cells. */
  splat(x,z,volume,radius){
    const {nx,nz,dx,dz}=this, ci=(x-this.x0)/dx, cj=(z-this.z0)/dz, ri=Math.ceil(radius/dx), rj=Math.ceil(radius/dz);
    const cells=[]; let sum=0;
    for(let j=Math.max(0,Math.floor(cj)-rj);j<=Math.min(nz-1,Math.ceil(cj)+rj);j++)
    for(let i=Math.max(0,Math.floor(ci)-ri);i<=Math.min(nx-1,Math.ceil(ci)+ri);i++){
      const k=j*nx+i; if(!this.wet[k])continue;
      const q=Math.hypot((i-ci)*dx,(j-cj)*dz)/radius; if(q>=1)continue;
      const f=(1-q*q)*(1-q*q); cells.push(k,f); sum+=f;
    }
    if(!sum)return;
    this.waveSnapshot=null;
    // a bump squeezed into a few wet cells (next to the hull / a bank) must not turn into a tall spike:
    // spread it as if the whole disc were wet and let the part that has no water to go to vanish
    const full=Math.PI*radius*radius/(3*dx*dz), unit=volume/(Math.max(sum,full*0.6)*dx*dz);
    const h=this.h, hp=this.hp;
    for(let c=0;c<cells.length;c+=2){
      const k=cells[c], change=unit*cells[c+1];
      // Una perturbación débil no debe recortar una cresta de impacto que pasa.
      const dh=change>0?Math.min(change,Math.max(0,0.16-h[k])):Math.max(change,Math.min(0,-0.14-h[k]));
      const nv=h[k]+dh;
      this.awake[Math.min(this.awake.length-1,Math.floor((k%nx)/this.stripWidth))]=1;
      h[k]=nv; hp[k]+=dh; // moved, not kicked: no velocity is added, so repeated splats cannot pump energy
    }
    this.active=6; // seconds to keep simulating
  }
  // Velocidad inicial en dos lóbulos: depresión bajo el contacto y cresta
  // alrededor. Se normalizan por separado sobre agua mojada para compensar
  // sus volúmenes incluso cuando parte del anillo cae sobre la orilla.
  impactWave(x,z,radius,flux){
    if(!(flux>0))return;
    const {nx,nz,dx,dz}=this, r=Math.max(radius,1.5*Math.max(dx,dz));
    const cx=(x-this.x0)/dx,cz=(z-this.z0)/dz,outer=2*r;
    const cells=this.impactCells||(this.impactCells=[]);cells.length=0;
    let innerSum=0,outerSum=0;
    for(let j=Math.max(1,Math.ceil(cz-outer/dz));j<=Math.min(nz-2,Math.floor(cz+outer/dz));j++){
      for(let i=Math.max(1,Math.ceil(cx-outer/dx));i<=Math.min(nx-2,Math.floor(cx+outer/dx));i++){
        const k=j*nx+i;if(!this.wet[k])continue;
        const q=Math.hypot((i-cx)*dx,(j-cz)*dz)/r;
        if(q>=2)continue;
        const weight=q<1?-((1-q*q)**2):Math.sin(Math.PI*(q-1))**2;
        cells.push(k,weight);
        if(weight<0)innerSum-=weight;else outerSum+=weight;
      }
    }
    if(innerSum<0.1||outerSum<0.1)return;
    this.waveSnapshot=null;
    // h-hp representa velocidad por un paso fijo de 1/60 s. Aplicar el
    // impulso una vez permite que la ecuación de ondas transporte la cresta.
    const stepVolume=flux/(60*dx*dz);
    const unit=Math.min(stepVolume,0.055*Math.min(innerSum,outerSum));
    for(let n=0;n<cells.length;n+=2){
      const k=cells[n],w=cells[n+1];
      this.hp[k]-=unit*w/(w<0?innerSum:outerSum);
      this.awake[Math.floor((k%nx)/this.stripWidth)]=1;
    }
    this.active=6;
  }
  /* advance the wave equation at a fixed 60 Hz; sleeps (and flattens) when nothing disturbed it for ~6 s */
  step(dt){
    this.replayingWaves=false;
    if(this.active<=0&&!(this.peakAll>4e-4))return; // asleep: nothing moving
    this.active=Math.max(this.active-dt,-6); this.acc=Math.min(this.acc+dt,0.05); // after the timer, keep going until waves die out
    const T=1/60, C=2.8, {nx,nz,wet}=this; let moved=false;
    const kx=(C*T/this.dx)**2, kz=(C*T/this.dz)**2;
    while(this.acc>=T){
      this.acc-=T; moved=true;this.waveSnapshot=null;
      const h=this.h,hp=this.hp,hn=this.hn;
      // Cada franja lee el mismo estado anterior. Al alcanzar su borde,
      // la onda despierta la vecina para el siguiente paso, sin costuras.
      this.nextAwake.fill(0);
      for(let sector=0;sector<this.parts.length;sector++){
        if(!this.awake[sector])continue;
        const part=this.parts[sector], first=Math.max(1,part.s0);
        const end=Math.min(nx-1,part.s0+this.stripWidth);
        let peak=0;
        part.dirty=true;
        for(let j=1;j<nz-1;j++)for(let i=first,k=j*nx+first;i<end;i++,k++){
        if(!wet[k]){hn[k]=0;continue;}
        const c=h[k]; // dry neighbours reflect the wave
        const l=wet[k-1]?h[k-1]:c, r=wet[k+1]?h[k+1]:c, u=wet[k-nx]?h[k-nx]:c, d=wet[k+nx]?h[k+nx]:c;
        const visc=(wet[k-1]?h[k-1]-hp[k-1]:0)+(wet[k+1]?h[k+1]-hp[k+1]:0)+(wet[k-nx]?h[k-nx]-hp[k-nx]:0)+(wet[k+nx]?h[k+nx]-hp[k+nx]:0)-4*(c-hp[k]);
        let nv=(c+(c-hp[k])*0.992+visc*0.027+kx*(l+r-2*c)+kz*(u+d-2*c))*0.99991;
        hn[k]=clamp(Number.isFinite(nv)?nv:0,-0.36,0.38); // límite de estabilidad para impactos simultáneos
      }
        // Incluye velocidad y altura: en un cruce por cero la onda sigue viva.
        for(let j=1;j<nz-1;j++){
          const row=j*nx;
          for(let i=first;i<end;i++)peak=Math.max(peak,Math.abs(hn[row+i]),Math.abs(h[row+i]));
          if(sector&&Math.abs(hn[row+first])>1e-6)this.nextAwake[sector-1]=1;
          if(sector+1<this.parts.length&&Math.abs(hn[row+end-1])>1e-6)this.nextAwake[sector+1]=1;
        }
        if(peak>1e-6)this.nextAwake[sector]=1;
        else for(let j=1;j<nz-1;j++){
          const from=j*nx+first,to=j*nx+end;
          h.fill(0,from,to); hp.fill(0,from,to); hn.fill(0,from,to);
        }
      }
      this.awake.set(this.nextAwake);
      this.hp=h; this.h=hn; this.hn=hp;
    }
    if(this.active<=0&&(this.peakAll<=4e-4||this.active<=-6)){this.waveSnapshot=null;this.h.fill(0);this.hp.fill(0);this.hn.fill(0);this.awake.fill(0);this.peakAll=0;this.upload(true);return;}
    if(moved)this.upload();
  }
  /* recompute `wet`/`base`/`dep` in a window around (cx,cz): call when the ground changed (ponds do it
     themselves via version) or the vehicle is near. `hull` (world->local matrix) carves the hull out of the water. */
  refresh(cx,cz,radius,hull){
    const {nx,nz,dx,dz}=this;
    const i0=Math.max(0,Math.floor((cx-radius-this.x0)/dx)), i1=Math.min(nx-1,Math.ceil((cx+radius-this.x0)/dx));
    const j0=Math.max(0,Math.floor((cz-radius-this.z0)/dz)), j1=Math.min(nz-1,Math.ceil((cz+radius-this.z0)/dz));
    for(const part of this.parts)if(part.s0<=i1&&part.s0+part.W>=i0){
      part.dirty=true;part.shoreDirty=true;
    }
    let depthChanged=false;
    const p=hull?_s1:null;
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const k=j*nx+i, x=this.x0+i*dx, z=this.z0+j*dz, ground=this.ground[k]-deformAt(x,z);
      const surface=this.pond?this.pond.surface(x,z):floodSurface(x,z);
      const connected=Number.isFinite(surface)&&surface>ground;
      this.connected[k]=connected?1:0;
      // Un vértice seco forma triángulos con los mojados. Su altura jamás
      // debe arrastrar hacia arriba el borde translúcido de una lámina.
      if(this.pond){this.base[k]=connected?surface:Math.min(ground-0.03,this.pond.dryEdgeLevel);
        const dp=this.dep||(this.dep=new Float32Array(nx*nz)), tgt=this.pond.depthAt(x,z);
        const before=dp[k];
        dp[k]=connected?dp[k]+(tgt-dp[k])*(tgt>dp[k]?0.5:0.25):0; // edge fades in/out over a few updates instead of popping
        if(dp[k]!==before)depthChanged=true;
      }
      const edge=i===0||j===0||i===nx-1||j===nz-1;
      if(this.pond&&edge)this.base[k]=Math.min(ground-0.03,this.pond.dryEdgeLevel);
      let wet=connected&&!edge&&this.base[k]-ground>0.008?1:0;
      if(wet&&hull){p.set(x,this.base[k],z).applyMatrix4(hull);
        if(hullContainsLocal(p))wet=0;}
      this.wet[k]=wet; if(!wet){if(this.h[k]||this.hp[k])this.waveSnapshot=null;this.h[k]=0;this.hp[k]=0;}
    }
    this.shoreSettled=!depthChanged;
  }
  /* write heights, normals and edge alpha into the mesh strips (only strips that changed).
     The colour is one flat water colour: NO foam, wave shading or any other pattern is
     painted on the surface — what the eye sees is only the real vertex displacement
     (heights + the normals derived from them) and the shoreline alpha from real depth. */
  upload(force,onlyDirty=false){
    const {nx,nz,h,dx,dz,level}=this; let pkAll=0;
    for(const p of this.parts){
      // Un cambio de orilla puede pedir subir esta franja aun si no tiene olas.
      if((onlyDirty||!force)&&!p.dirty){pkAll=Math.max(pkAll,p.prevPeak||0);continue;}
      p.dirty=false;
      const at=p.g.attributes, pos=at.position.array, nor=at.normal.array, col=at.color.array;
      // Una onda cambia vértices y normales. La transparencia depende de la
      // profundidad y de la conexión con la fuente; se actualiza por separado.
      const updateShore=force||p.shoreDirty||(!this.pond&&p.soilVersion!==deformVersion);
      let alphaChanged=false;
      const pondDepth=this.pond&&this.dep;
      const twiceDx=2*dx,twiceDz=2*dz;
      let peak=0;
      for(let j=0;j<nz;j++){
        const row=j*nx,up=Math.max(0,j-1)*nx,down=Math.min(nz-1,j+1)*nx;
        for(let i=0;i<p.W;i++){
          const gi=p.s0+i, k=row+gi, o=(j*p.W+i)*3, q=(j*p.W+i)*4, v=h[k];
          // fade out over the last 5 cm of depth; ground above the surface shows dry
          if(updateShore){
            let value=0;
            if(this.connected[k]){
              const depth=pondDepth?pondDepth[k]:this.base[k]-(this.ground[k]-deformAt(this.x0+gi*dx,this.z0+j*dz));
              value=Math.fround(sstep(pondDepth?0.006:0,pondDepth?0.05:0.04,depth));
            }
            if(col[q+3]!==value){col[q+3]=value;alphaChanged=true;}
          }
          const sx=(h[row+Math.min(nx-1,gi+1)]-h[row+Math.max(0,gi-1)])/twiceDx;
          const sz=(h[down+gi]-h[up+gi])/twiceDz;
          const len=1/Math.sqrt(sx*sx+1+sz*sz);
          pos[o+1]=this.base[k]+v; nor[o]=-sx*len; nor[o+1]=len; nor[o+2]=-sz*len;
          peak=Math.max(peak,Math.abs(v));
        }
      }
      if(force||this.active>0||peak>1e-4||p.prevPeak>1e-4)at.position.needsUpdate=at.normal.needsUpdate=true;
      if(alphaChanged)at.color.needsUpdate=true;
      p.shoreDirty=false;p.soilVersion=deformVersion;
      p.prevPeak=peak; pkAll=Math.max(pkAll,peak);
    }
    this.peakAll=pkAll;
  }
}
for(const R of RIVERS){
  const wb=new WaterBody(-WORLD/2,R.z0-3.2,WORLD,R.z1-R.z0+6.4,R.waterY,0.3);
  wb.refresh(0,(R.z0+R.z1)/2,WORLD,null); wb.upload(true);
}
for(const pd of PONDS){
  pd.reset();
  const side=(pd.N-1)*CELL, body=new WaterBody(pd.x0,pd.z0,side,side,pd.p.waterY,pd.p.r>12?0.4:0.25);
  body.pond=pd; for(let n=0;n<10;n++)body.refresh(pd.p.x,pd.p.z,pd.rad,null); body.upload(true);
}
