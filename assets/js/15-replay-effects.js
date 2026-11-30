/* ======== 15 · EFECTOS GRABADOS — salpicaduras, humo y olas ======== */
'use strict';

const replayEffects=(()=>{
  let waveTouched=null;

  /* ---------------- INSTANTÁNEAS DE EFECTOS (salpicados, humo, olas) ----------------
     Solo se guarda lo ACTIVO en el instante (una salpicadura vive
     ~1 s; en calma no hay nada que guardar), en arreglos tipados
     compactos por captura. El aspecto visual NO se guarda: se
     re-deriva al restaurar con las mismas fórmulas de
     stepParticles/stepSmoke, así lo
     restaurado se ve idéntico a lo que el paso de simulación habría
     dibujado en ese instante, sin coste de almacenamiento extra. */
  /* Salpicaduras (parts/pPos/pCol de 07-particles): por partícula,
     ranura, posición, color (hex) y 12 campos dinámicos:
     vx,vy,vz, vida, vidaMáx, gravedad, tipo, tamaño, giro, velGiro,
     alphaBase, esAgua. */
  function dvrSnapFx(){
    const {start,count}=pGeo.drawRange,end=start+count;
    let n=0; for(let i=start;i<end;i++)if(parts[i].life>0)n++;
    const s={n,idx:new Uint16Array(n),pos:new Float32Array(n*3),hex:new Uint32Array(n),dat:new Float32Array(n*12),cursor:pCursor};
    let k=0;
    for(let i=start;i<end;i++){
      const p=parts[i]; if(p.life<=0)continue;
      s.idx[k]=i; s.pos[k*3]=pPos[i*3]; s.pos[k*3+1]=pPos[i*3+1]; s.pos[k*3+2]=pPos[i*3+2];
      s.hex[k]=(Math.round(clamp(pCol[i*3],0,1)*255)<<16)|(Math.round(clamp(pCol[i*3+1],0,1)*255)<<8)|Math.round(clamp(pCol[i*3+2],0,1)*255);
      const d=k*12;
      s.dat[d]=p.vx; s.dat[d+1]=p.vy; s.dat[d+2]=p.vz; s.dat[d+3]=p.life; s.dat[d+4]=p.maxLife; s.dat[d+5]=p.g;
      s.dat[d+6]=p.kind; s.dat[d+7]=p.size; s.dat[d+8]=p.rot; s.dat[d+9]=p.rotV; s.dat[d+10]=p.alpha0; s.dat[d+11]=p.w?1:0;
      k++;
    }
    return s;
  }
  /* Humo (smkParts/smkPos de 07-particles): por bocanada, ranura,
     posición y 12 campos: vx,vy,vz, edad, edadMáx, tamaño, crecimiento,
     tono, tonoFinal, pico, giroVel, giro. Activa = edad < edadMáx. */
  function dvrSnapSmk(){
    const {start,count}=smkGeo.drawRange,end=start+count;
    let n=0; for(let i=start;i<end;i++)if(smkParts[i].max>0&&smkParts[i].life<smkParts[i].max)n++;
    const s={n,idx:new Uint16Array(n),pos:new Float32Array(n*3),dat:new Float32Array(n*12),cursor:smkCursor};
    let k=0;
    for(let i=start;i<end;i++){
      const p=smkParts[i]; if(!(p.max>0&&p.life<p.max))continue;
      s.idx[k]=i; s.pos[k*3]=smkPos[i*3]; s.pos[k*3+1]=smkPos[i*3+1]; s.pos[k*3+2]=smkPos[i*3+2];
      const d=k*12;
      s.dat[d]=p.vx; s.dat[d+1]=p.vy; s.dat[d+2]=p.vz; s.dat[d+3]=p.life; s.dat[d+4]=p.max; s.dat[d+5]=p.size;
      s.dat[d+6]=p.grow; s.dat[d+7]=p.shade; s.dat[d+8]=p.shadeEnd; s.dat[d+9]=p.peak; s.dat[d+10]=p.spin; s.dat[d+11]=p.rot;
      k++;
    }
    return s;
  }
  /* Olas (WaterBody.h/hp de 04-water-render): por cuerpo, las celdas con
     ola visible (|h| o |hp| > 0,0001 = 0,1 mm) con su h y hp, más el
     temporizador de actividad y el acumulador del paso de onda, para
     que al reanudar en vivo la superficie siga ondulando desde ahí. */
  function dvrSnapWaves(){
    return waterBodies.map(b=>{
      const cached=b.waveSnapshot;
      if(cached){
        if(cached.active===b.active&&cached.acc===b.acc)return cached;
        return b.waveSnapshot={...cached,active:b.active,acc:b.acc};
      }
      let n=0; const h=b.h, hp=b.hp;
      for(let k=0;k<h.length;k++)if(h[k]>1e-4||h[k]<-1e-4||hp[k]>1e-4||hp[k]<-1e-4)n++;
      const s={n,idx:new Int32Array(n),h:new Float32Array(n),hp:new Float32Array(n),active:b.active,acc:b.acc};
      let j=0;
      for(let k=0;k<h.length;k++)if(h[k]>1e-4||h[k]<-1e-4||hp[k]>1e-4||hp[k]<-1e-4){ s.idx[j]=k; s.h[j]=h[k]; s.hp[j]=hp[k]; j++; }
      b.waveSnapshot=s;
      return s;
    });
  }

  /* ---- Efectos restaurados: salpicaduras, humo y olas --------------
     Se aplican desde dvrApplyContinuous en CADA busca (también con
     a=0): la membresía (qué partículas existían) la manda la captura
     MÁS CERCANA y los valores continuos (posición, velocidad, vida,
     altura de ola) se interpolan entre las dos capturas vecinas —
     una partícula presente en ambas vuela suave hacia atrás; una
     que nació o murió entre capturas aparece/desaparece en el punto
     medio, igual que los booleanos del coche. Al quedar restaurados
     el objeto dinámico COMPLETO (velocidad, vida, gravedad), si el
     jugador reanuda en vivo desde el pasado (play), stepParticles y
     stepSmoke siguen su curso desde ese estado exacto. */
  function dvrApplyFx(sA,sB,a){
    const B=sB||sA; if(B===sA)a=0;
    const N=a<0.5?sA:B;
    // Los índices se capturan en orden ascendente. Recorrer la otra captura
    // una sola vez conserva la interpolación cuando un efecto nace o termina.
    const other=N===sA?B:sA;
    let cursor=0;
    // Tras una restauración consecutiva las ranuras externas ya están limpias.
    const range=pGeo.drawRange;
    const first=pGeo.userData.replayClean?range.start:0;
    const end=pGeo.userData.replayClean?range.start+range.count:PMAX;
    for(let i=first;i<end;i++){ parts[i].life=0; pAlpha[i]=0; pPos[i*3+1]=-50; }
    const L=(x,y)=>a<=0?x:(a>=1?y:x+(y-x)*a);
    for(let k=0;k<N.n;k++){
      const i=N.idx[k], p=parts[i], dN=k*12;
      while(cursor<other.n&&other.idx[cursor]<i)cursor++;
      const match=cursor<other.n&&other.idx[cursor]===i?cursor:-1;
      const ka=N===sA?k:match,kb=N===sA?match:k;
      const oA=ka*12,oB=kb*12;
      const pick=(f)=>{ // campo f: interpola si la partícula está en ambas capturas; si no, el de la cercana
        if(oA>=0&&oB>=0)return L(sA.dat[oA+f],B.dat[oB+f]);
        return N.dat[dN+f];
      };
      if(match<0){pPos[i*3]=N.pos[k*3];pPos[i*3+1]=N.pos[k*3+1];pPos[i*3+2]=N.pos[k*3+2];}
      else {
        pPos[i*3]=L(sA.pos[ka*3],B.pos[kb*3]); pPos[i*3+1]=L(sA.pos[ka*3+1],B.pos[kb*3+1]); pPos[i*3+2]=L(sA.pos[ka*3+2],B.pos[kb*3+2]); }
      const hex=N.hex[k];
      // La captura empaqueta directamente los canales que usa el shader.
      pCol[i*3]=((hex>>>16)&255)/255;pCol[i*3+1]=((hex>>>8)&255)/255;pCol[i*3+2]=(hex&255)/255;
      p.vx=pick(0); p.vy=pick(1); p.vz=pick(2); p.life=pick(3); p.maxLife=pick(4); p.g=pick(5);
      p.kind=N.dat[dN+6]; p.size=pick(7); p.rot=pick(8); p.rotV=N.dat[dN+9]; p.alpha0=N.dat[dN+10]; p.w=N.dat[dN+11]>0.5;
      pKind[i]=p.kind+(p.w?8:0);
      updateSprayVelocity(i,p);writeSprayAppearance(i,p);
    }
    pCursor=N.cursor;
    restoreEffectRange(pGeo,pGeoBuffers,N);
  }
  function dvrApplySmk(sA,sB,a){
    const B=sB||sA; if(B===sA)a=0;
    const N=a<0.5?sA:B;
    // Los índices se capturan en orden ascendente. Recorrer la otra captura
    // una sola vez conserva la interpolación cuando un efecto nace o termina.
    const other=N===sA?B:sA;
    let cursor=0;
    // Tras una restauración consecutiva las ranuras externas ya están limpias.
    const range=smkGeo.drawRange;
    const first=smkGeo.userData.replayClean?range.start:0;
    const end=smkGeo.userData.replayClean?range.start+range.count:SMK_MAX;
    for(let i=first;i<end;i++){ const p=smkParts[i]; p.life=1; p.max=0; smkAlpha[i]=0; smkPos[i*3+1]=-999; }
    const L=(x,y)=>a<=0?x:(a>=1?y:x+(y-x)*a);
    for(let k=0;k<N.n;k++){
      const i=N.idx[k], p=smkParts[i], dN=k*12;
      while(cursor<other.n&&other.idx[cursor]<i)cursor++;
      const match=cursor<other.n&&other.idx[cursor]===i?cursor:-1;
      const ka=N===sA?k:match,kb=N===sA?match:k;
      const oA=ka*12,oB=kb*12;
      const pick=(f)=>{
        if(oA>=0&&oB>=0)return L(sA.dat[oA+f],B.dat[oB+f]);
        return N.dat[dN+f];
      };
      if(oA>=0&&oB>=0){ smkPos[i*3]=L(sA.pos[ka*3],B.pos[kb*3]); smkPos[i*3+1]=L(sA.pos[ka*3+1],B.pos[kb*3+1]); smkPos[i*3+2]=L(sA.pos[ka*3+2],B.pos[kb*3+2]); }
      else {smkPos[i*3]=N.pos[k*3];smkPos[i*3+1]=N.pos[k*3+1];smkPos[i*3+2]=N.pos[k*3+2];}
      p.vx=pick(0); p.vy=pick(1); p.vz=pick(2); p.life=pick(3); p.max=pick(4); p.size=pick(5);
      p.grow=N.dat[dN+6]; p.shade=N.dat[dN+7]; p.shadeEnd=N.dat[dN+8]; p.peak=N.dat[dN+9]; p.spin=N.dat[dN+10]; p.rot=pick(11);
      writeSmokeAppearance(i,p);
    }
    smkCursor=N.cursor;
    restoreEffectRange(smkGeo,smkGeoBuffers,N);
  }
  function restoreEffectRange(geometry,attributes,snapshot){
    const range=geometry.drawRange,oldFirst=range.start,oldEnd=oldFirst+range.count;
    const count=snapshot.n,first=count?snapshot.idx[0]:0,end=count?snapshot.idx[count-1]+1:0;
    geometry.userData.replayClean=true;
    geometry.setDrawRange(first,end-first);
    const dirtyFirst=oldEnd>oldFirst?(count?Math.min(oldFirst,first):oldFirst):first;
    const dirtyEnd=Math.max(oldEnd>oldFirst?oldEnd:0,end);
    if(dirtyEnd>dirtyFirst)for(const attr of attributes)markBufferRange(attr,dirtyFirst,dirtyEnd-1);
  }
  /* Olas interpoladas: la unión de celdas de A y B se reescribe en
     cada busca (las que la aplicación anterior había tocado se
     limpian primero, vía waveTouched); una celda ausente en una
     captura vale 0 en ese extremo — la ola nace y muere fundida, sin
     saltos. El temporizador de actividad sale de la captura cercana:
     al reanudar en vivo, WaterBody.step sigue desde ese estado. */
  // Las normales leen los dos vecinos inmediatos. En una costura el mismo
  // vértice está duplicado en ambas franjas de dibujo.
  function markReplayWaveStrip(b,k){
    const x=k%b.nx,w=b.stripWidth,last=b.parts.length-1;
    const first=Math.min(last,Math.max(0,Math.floor((x-2)/w)));
    const end=Math.min(last,Math.floor((x+1)/w));
    b.parts[first].dirty=true;b.parts[end].dirty=true;
  }
  function dvrApplyWaves(wA,wB,a){
    const B=wB||wA; if(B===wA)a=0;
    const N=a<0.5?wA:B;
    const L=(x,y)=>a<=0?x:(a>=1?y:x+(y-x)*a);
    if(!waveTouched)waveTouched=waterBodies.map(()=>[]);
    waterBodies.forEach((b,bi)=>{
      const sA=wA?wA[bi]:null, sB=wB?wB[bi]:null, sN=N?N[bi]:null;
      if(!sA||!sN)return;
      b.waveSnapshot=null;
      const touched=waveTouched[bi];
      // Se puede conservar la malla si las dos capturas y el dibujo anterior
      // están en reposo. Una orilla editada o un regreso del vivo la invalidan.
      if(b.replayingWaves&&b.replayFlat&&!sA.n&&!sB?.n&&!touched.length&&
         !b.parts.some(p=>p.dirty||p.shoreDirty)){
        b.active=sN.active;b.acc=sN.acc;return;
      }
      const partial=b.replayingWaves&&!b.replayAll;
      b.replayAll=false;
      if(!b.replayingWaves){b.h.fill(0);b.hp.fill(0);b.replayingWaves=true;}
      b.awake.fill(0); b.hn.fill(0);
      for(const k of touched){markReplayWaveStrip(b,k); b.h[k]=0; b.hp[k]=0; }
      touched.length=0;
      // Las capturas guardan índices crecientes. Un recorrido combinado restaura
      // la unión, incluidas las ondas que nacen o desaparecen entre fotogramas.
      let ia=0,ib=0;
      const countB=sB?sB.n:0;
      while(ia<sA.n||ib<countB){
        const ka=ia<sA.n?sA.idx[ia]:Infinity;
        const kb=ib<countB?sB.idx[ib]:Infinity;
        const k=Math.min(ka,kb);
        b.h[k]=L(ka===k?sA.h[ia]:0,kb===k?sB.h[ib]:0);
        b.hp[k]=L(ka===k?sA.hp[ia]:0,kb===k?sB.hp[ib]:0);
        if(ka===k)ia++;
        if(kb===k)ib++;
        markReplayWaveStrip(b,k);touched.push(k);
      }
      for(const k of touched)b.awake[Math.min(b.awake.length-1,Math.floor((k%b.nx)/b.stripWidth))]=1;
      b.active=sN.active; b.acc=sN.acc;
      b.upload(true,partial);
      b.replayFlat=!touched.length;
    });
  }

  return {
    capture(frame){
      frame.fx=dvrSnapFx();
      frame.smk=dvrSnapSmk();
      frame.waves=dvrSnapWaves();
    },
    restore(first,last,alpha){
      if(first.fx)dvrApplyFx(first.fx,last.fx,alpha);
      if(first.smk)dvrApplySmk(first.smk,last.smk,alpha);
      if(first.waves)dvrApplyWaves(first.waves,last.waves,alpha);
    },
    reset(){waveTouched=null;}
  };
})();
