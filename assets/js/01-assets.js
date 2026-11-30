'use strict';
/* ======== ASSETS COMO ARCHIVOS DEL PROYECTO ========
   Los 5 modelos GLB de vehículos, el piano 3D de Laguna Seca, las
   23 texturas reales (barro, arena, pasto, cemento, asfalto y tierra
   de Poly Haven CC0 — difusas, normales y el pack de rugosidad
   compartido —, la foto de roca, la del vano motor y la de los bajos,
   más el asfalto de circuito y el pasto seco de Laguna) y los 17
   audios por sample (motor, barro,
   rocas, colisiones, rodadura y ambientes) viven como archivos
   reales bajo assets/ (models/, textures/, audio/) y se cargan
   desde el mismo origen que sirve la página.
   Antes vivían incrustados en base64 dentro de este módulo
   (EMBED_B64): el base64 infla cada byte ~33 % y, sumado a las
   copias sueltas de los mismos archivos, el juego rondaba los
   21 MB. Ahora cada archivo se transfiere una sola vez y a su
   tamaño natural.
   Se conservan los puntos de acceso de siempre, así que
   ningún módulo cambia su forma de pedir un asset:
   - embedDataUri(path, mime): devuelve la ruta tal cual.
   - embedBytes(path): devuelve una PROMESA del Uint8Array con
     los bytes del archivo (fetch + arrayBuffer). Sus dos únicos
     consumidores (loadGLB en 08-vehicles y auDecode en 10-audio)
     ya trabajaban dentro de cadenas de promesas.
   - texLoad(path, onOk): el canal de las TEXTURAS (ver abajo).
   (No hay kernel WASM en uso: ningún módulo lo referencia.) */
function embedDataUri(path,mime){
  return path;
}
// En una copia abierta desde el móvil, reutilizar los GLB y audios del HTML
// descargable. El índice se lee una sola vez y no ejecuta JavaScript del archivo.
let packagedAssets;
function packagedBytes(path){
  if(!packagedAssets){
    const link=document.querySelector('a[href^="data:text/html;base64,"]');
    const html=link?atob(link.getAttribute('href').split(',')[1]):'';
    const marker='const EMBED_B64=',first=html.indexOf(marker),end=html.indexOf('};',first);
    packagedAssets=first>=0&&end>first?JSON.parse(html.slice(first+marker.length,end+1)):{};
  }
  const chunks=packagedAssets[path];if(!chunks)return null;
  return Uint8Array.from(atob(chunks.join('')),c=>c.charCodeAt(0));
}
async function embedBytes(path){
  if(location.protocol==='file:'||location.protocol==='content:'){
    const local=packagedBytes(path);if(local)return local;
  }
  try{
    const r=await fetch(path);if(!r.ok)throw Error('HTTP '+r.status);
    return new Uint8Array(await r.arrayBuffer());
  }catch(err){const local=packagedBytes(path);if(local)return local;throw err;}
}
/* ======== TEXTURAS POR FETCH, NO POR <img> ========
   Las texturas NO se cargan con THREE.TextureLoader: ese
   cargador pide cada .jpg creando un elemento <img>, y en el
   equipo del jugador ese canal de red nunca entregó una sola
   foto (con su VPN de por medio las peticiones de imagen no
   llegan, mientras el juego, los modelos y los audios — que
   viajan por fetch — funcionan siempre). El resultado era el
   «degradado elegante» de siempre: cada mapa con su compuerta
   en 0 y el mundo en colores planos, sin un solo error visible
   porque los callbacks de error estaban vacíos.
   texLoad usa el canal que SÍ funciona: fetch del archivo
   (mismo origen), blob local y decodificación de la imagen
   desde ese blob (sin segunda petición de red). Si el fetch
   falla, reintenta por la vía directa de siempre (la ruta como
   src de imagen) antes de rendirse. Devuelve la THREE.Texture
   en el acto, como hacía TextureLoader.load, y avisa por onOk
   cuando la foto ya está decodificada y subida (las compuertas
   u*Enabled de 04-scene y las asignaciones de 06-damage cuelgan
   de ese aviso). Nada falla en silencio: cada textura suma a
   texStats, que el panel de Rendimiento muestra como
   «tex ok/total», y los fallos van a la consola. */
const texStats={ok:0,fail:0,total:0};
function texLoad(path,onOk,scheduleUpload){
  texStats.total++;
  const tex=new THREE.Texture();
  let settled=false;
  const done=function(img){
    const publish=()=>{tex.image=img;tex.needsUpdate=true;texStats.ok++;if(onOk)onOk(tex);};
    if(scheduleUpload)scheduleUpload(publish);
    else publish();
  };
  const direct=function(){
    const img=new Image();
    img.onload=function(){ if(settled)return; settled=true; done(img); };
    img.onerror=function(){
      if(settled)return; settled=true; texStats.fail++;
      console.warn('[texturas] no se pudo cargar: '+path);
    };
    img.src=path;
  };
  fetch(path).then(function(r){
    if(!r.ok)throw new Error('HTTP '+r.status);
    return r.blob();
  }).then(function(blob){
    const url=URL.createObjectURL(blob), img=new Image();
    img.onload=function(){
      URL.revokeObjectURL(url);
      if(settled)return; settled=true; done(img);
    };
    img.onerror=function(){ URL.revokeObjectURL(url); if(!settled)direct(); };
    img.src=url;
  }).catch(function(){ if(!settled)direct(); });
  return tex;
}
