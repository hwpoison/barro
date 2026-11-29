/* ======== 03 · TERRAIN — suelos, grilla de deformación (surcos), slumping, ponds e inundación del río ======== */
'use strict';
/* ---------------- TERRAIN DEFINITION ---------------- */
const WORLD=190; // world size (m)
/* =====================================================================================
   WATER SYSTEM — INTEGRATION GUIDE (for porting into another project)
   -------------------------------------------------------------------------------------
   Pieces (search for these names):
   1. DATA        RIVERS[] (bands across the map) and PUDDLES[] (round ponds). Add entries to add water.
   2. QUERIES     waterSurfaceAt(x,z) -> surface height or -Infinity.  distToWater(x,z) -> metres to nearest water.
                  Everything else (buoyancy, drag, splashes, engine drowning, wet mud halo) only calls these.
   3. TERRAIN     baseHeight() carves the river bed / pond hollows; zoneAt() gives 'riverbed'/'wetmud'.
                  Replace with your own heightmap: the water code only needs baseHeight(x,z) and deformAt(x,z).
   4. Pond conserva volumen al transferir agua entre caras vecinas. groundChanged(i)
      invalida sólo las cubetas que contienen la celda editada.
   5. WaterBody propaga ondas entre franjas activas. sampleWater devuelve el nivel
      local y la velocidad del fluido para ruedas, casco, cuerpos y admisión.
   6. Cada paso de vehículo alimenta advanceWaterClock. Las estelas, gotas, charcos
      y ondas avanzan a 60 Hz de simulación. El dibujo interpola la pose por separado.
   Invariants that keep it stable (do not remove):
   - splat() moves water (h and hp together) and never adds velocity; volume that has no wet cell is dropped.
   - step() clamps heights to [-0.2,+0.22] m and guards NaN.
   - pondSurface/surface() returns -Infinity unless real water exists AT that point (no ghost film on ruts).
   - Pond edge alpha uses the real water depth, smoothed in refresh(), so shorelines fade instead of flicker.
   ===================================================================================== */
// Water bodies: river band + puddles
const RIVER={z0:-19,z1:-11,waterY:-0.10,bedDepth:0.72,velocityX:0.32,velocityZ:0};
/* Every water body below is simulated by the same code (waves, wake turbulence, buoyancy, drag,
   flow into ruts, edge fade). To add water just add an entry: any number, any size.
   RIVERS: bands running across the map. PUDDLES: round ponds (slurry:true = mud-pit slurry, not drawn as water). */
const RIVERS=[RIVER];
const PUDDLES=[
  {x:-27,z:27,r:6.5,waterY:-0.13,depth:0.30,slurry:true},
  {x:-19,z:37,r:4.2,waterY:-0.14,depth:0.24,slurry:true},
  {x:24, z:34,r:5.0,waterY:-0.10, depth:0.22},
  {x:1.5, z:36.5,r:4.2,waterY:0.03, depth:0.30}
];
const PONDS=[]; // filled by `new Pond(p)` below, one per non-slurry puddle
/* Surface height of whatever water is at (x,z); -Infinity when dry. THE single query the physics uses. */
function waterSurfaceAt(x,z,height){
  // Estar dentro del rectángulo de dibujo no implica estar conectado al cauce.
  const river=floodSurface(x,z);
  if(Number.isFinite(river)&&(height??groundHeight(x,z))<river)return river;
  for(const pd of PONDS){const y=pd.surface(x,z); if(y>-1e8)return y;}
  return -Infinity;
}
/* Horizontal distance (m) to the nearest water edge, 0 inside. Drives the wet-mud halo around water. */
function distToWater(x,z,limit=1e9){
  let d=limit;
  for(const R of RIVERS){if(z<R.z0)d=Math.min(d,R.z0-z); else if(z>R.z1)d=Math.min(d,z-R.z1); else d=0;}
  for(const p of PUDDLES){
    if(d===0)break;
    const dx=x-p.x,dz=z-p.z;
    // Una sola componente ya basta para descartar los charcos lejanos.
    if(Math.abs(dx)-p.r>d||Math.abs(dz)-p.r>d)continue;
    d=Math.min(d,Math.max(0,Math.hypot(dx,dz)-p.r));
  }
  return d;
}
// Terrain parameter table (Bekker-inspired, tuned for feel)
// kc, kphi -> bearing stiffness; n exponent; mu friction; crr rolling resist; deform = max rut depth
// Parámetros de juego: heave es la fracción excavada que forma bordes;
// density (kg/m³) determina la resistencia inercial; mark regula el rastro superficial.
// Respuesta visual del contacto. roll y shear son tasas por velocidad de
// rodadura y deslizamiento; las dimensiones están en metros. Un material nuevo
// puede reutilizar un perfil o definir el suyo sin conocer el vehículo.
const FX_CLAY=0, FX_DROP=1, FX_SHEET=3, FX_CLOUD=4, FX_STONE=5, FX_GRAIN=6, FX_BLADE=7;
// pickup regula cuánto material adherido levanta la banda al salir del surco.
function sprayProfile(kind,roll,shear,size,lift,cloud,cloudColor,threshold=0,pickup=0){
  return {kind,roll,shear,size,lift,cloud,cloudColor,threshold,pickup};
}
const TERRAINS={
  asphalt:{spray:sprayProfile(FX_CLOUD,0,2.4,0.40,0.28,1,0xb5b5af,2.5),heave:0,density:2350,mark:0.8,name:'ASFALTO',  mu:0.95,crr:0.012,bearing:9000,n:0.6,deform:0.004,rrSink:0.15,color:0x3c3a38,sub:'μ 0.95 · agarre máximo'},
  cement: {spray:sprayProfile(FX_CLOUD,0,1.9,0.32,0.22,1,0xc6c1b6,2.5),heave:0,density:2400,mark:0.9,name:'CEMENTO',  mu:0.92,crr:0.014,bearing:9000,n:0.6,deform:0,   rrSink:0.1, color:0x9d9d97,sub:'μ 0.92 · duro, sin deformación'},
  dirt:   {spray:sprayProfile(FX_CLAY,0.32,2.9,0.09,0.48,0.55,0xaf8e67),repose:45,slump:0.15,wicking:1,heave:0.35,density:1700,mark:0.5,name:'TIERRA',   mu:0.80,crr:0.030,bearing:2600,n:0.8,deform:0.12, rrSink:0.5, color:0x7a5c38,sub:'μ 0.80 · firme, se marca'},
  grass:  {spray:sprayProfile(FX_BLADE,0.03,2.4,0.13,0.55,0.04,0x88724e),repose:50,slump:0.08,wicking:1,heave:0.18,density:1450,mark:0.75,name:'PASTO',    mu:0.62,crr:0.055,bearing:1500,n:0.9,deform:0.08, rrSink:0.7, color:0x5d7a36,sub:'μ 0.62 · blando superficial'},
  gravel: {spray:sprayProfile(FX_STONE,0.48,3.2,0.085,0.55,0.18,0xa29781),repose:36,slump:0.25,wicking:0,heave:0.7,density:1700,mark:0.18,name:'GRAVA',    mu:0.68,crr:0.045,bearing:1900,n:0.85,deform:0.05,rrSink:0.6, color:0x8d8578,sub:'μ 0.68 · suelta, salpica'},
  sand:   {spray:sprayProfile(FX_GRAIN,0.85,4.6,0.17,0.38,0.28,0xd9bf8b),repose:33,slump:0.25,wicking:1,heave:0.7,density:1550,mark:0.22,name:'ARENA',    mu:0.55,crr:0.16, bearing:620, n:1.1,deform:0.30, rrSink:1.6, color:0xc9a86a,sub:'μ 0.55 · se hunde y frena mucho'},
  mudShallow:{spray:sprayProfile(FX_CLAY,0.38,3.0,0.105,0.52,0,0,0,0.55),repose:28,slump:0.06,wicking:1,heave:0.6,density:1600,mark:0.18,name:'BARRO LIVIANO',mu:0.54,crr:0.14, bearing:850, n:1.05,deform:0.18,rrSink:0.8, color:0x5d4630,sub:'μ 0.54 · espeso: se marca y cava sin atascar'},
  mud:    {spray:sprayProfile(FX_CLAY,0.60,3.8,0.15,0.60,0,0,0,0.85),repose:20,slump:0.04,wicking:1,heave:0.8,density:1650,mark:0.1,name:'BARRO MEDIO',mu:0.44,crr:0.23, bearing:480, n:1.15,deform:0.32,rrSink:1.5, color:0x4a3826,sub:'μ 0.44 · espeso y viscoso: se ara, no se flota'},
  mudDeep:{spray:sprayProfile(FX_CLAY,0.80,4.4,0.21,0.45,0,0,0,1),repose:13,slump:0.03,wicking:1,heave:0.88,density:1700,mark:0.08,name:'BARRO PROFUNDO',mu:0.34,crr:0.33, bearing:260, n:1.30,deform:0.50,rrSink:2.4, color:0x40301f,sub:'μ 0.34 · profundo y muy espeso: atasco casi seguro sin bloqueo'},
  wetmud: {spray:sprayProfile(FX_SHEET,0.85,4.8,0.22,0.65,0,0,0,0.94),repose:16,slump:0.05,wicking:0,heave:0.92,density:1750,mark:0.06,name:'BARRO HÚMEDO',mu:0.27,crr:0.35,bearing:190,n:1.35,deform:0.55,rrSink:2.8,color:0x3a2c1e,sub:'μ 0.27 · junto al agua: más blando y resbaloso'},
  riverbed:{spray:sprayProfile(FX_STONE,0.34,2.8,0.11,0.38,0,0),repose:26,slump:0.15,wicking:0,heave:0.55,density:1850,mark:0.14,name:'LECHO DEL RÍO',mu:0.45,crr:0.13,bearing:800,n:1.0,deform:0.22,rrSink:1.4,color:0x6a5b40,sub:'grava y barro bajo el agua'}
};
/* River jump ramps: one on each bank, aligned at x=0 on the dirt
   road, lips facing each other across the water so the river can be
   jumped bank to bank and landed on the opposite ramp. They are pure
   base height (below), so the vehicle climbs them, launches off the
   lip and lands on them, and the rut/deform layer still applies on
   top. The profile is convex (pow 1.35): flat where it merges with
   the road, ~15° at the lip. Zone is packed dirt (firm, light
   rutting) and the moisture halo is kept off them, so the lip stays
   a lip. Lip height works out to ~0.61 m over the -0.72 m bed. */
const RAMP={x:0,halfW:2.6,h:1.3,lipS:-10.6,baseS:-4.0,lipN:-19.4,baseN:-26.0};
function rampHeightAt(x,z){
  const dx=Math.abs(x-RAMP.x); if(dx>RAMP.halfW+1.6)return 0;
  const lat=1-sstep(RAMP.halfW-0.8,RAMP.halfW+1.6,dx);
  if(lat<=0)return 0;
  let t=-1;
  if(z<=RAMP.baseS&&z>=RAMP.lipS) t=(RAMP.baseS-z)/(RAMP.baseS-RAMP.lipS);       // south ramp, rises toward the river
  else if(z>=RAMP.baseN&&z<=RAMP.lipN) t=(z-RAMP.baseN)/(RAMP.lipN-RAMP.baseN); // north ramp, mirror image
  if(t<0)return 0;
  return RAMP.h*Math.pow(t,1.35)*lat;
}
function onJumpRamp(x,z){ return rampHeightAt(x,z)>0.02; }
/* ======== CEMENT TRACK — anillo perimetral con niveles ========
   A paved ring around the whole play area: centreline radius
   TRACK.R (68 m), 10 m wide (radial 63..73 m), divided into four
   LEVEL plateaus joined by corner RAMPS, so a full lap climbs and
   descends through every level:
     Sur   (z+, ángulo ~90°)  → 0.0 m (a ras de suelo, conecta con
                                la plataforma de asfalto del sur)
     Este  (x+, ángulo ~0°)   → 0.9 m
     Oeste (x−, ángulo ~180°) → 1.8 m
     Norte (z−, ángulo ~270°) → 2.7 m
   Each plateau spans ±25° around its sector centre; the 40° of arc
   between plateaus (~47 m at r=68) is a smoothstep ramp between
   the two levels (steepest change 1.8 m over that arc ≈ 4%).
   The elevation is pure baseHeight (below): zoneAt returns
   'cement' on the ring (mu alto, deform 0 — no ruts, no sinkage),
   and the height blends to the natural ground over a 2.2 m feather
   outside the paved band, so the vehicle rolls on and off the ring
   anywhere. Where the ring crosses the river band (east at its
   0.9 m level, west at its 1.8 m level) it runs as a raised
   causeway over the water: dry cement, no wading. Angles:
   atan2(z,x) in degrees —
   0° = este, 90° = sur (z+), 180° = oeste, 270° = norte (z−). */
const TRACK={R:68,halfW:5,plateauHalf:25,
  sectors:[{c:0,h:0.9},{c:90,h:0.0},{c:180,h:1.8},{c:270,h:2.7},{c:360,h:0.9}]};
function trackAngleDeg(x,z){ let d=Math.atan2(z,x)*180/Math.PI; if(d<0)d+=360; return d; }
function trackHeightAt(x,z){
  const d=trackAngleDeg(x,z), S=TRACK.sectors;
  for(let i=0;i<S.length-1;i++){
    const a=S[i], b=S[i+1];
    if(d<=a.c+TRACK.plateauHalf) return a.h;                    // plateau of sector a (also wraps d near 0/360)
    if(d<b.c-TRACK.plateauHalf)                                 // corner ramp a -> b
      return lerp(a.h,b.h,sstep(a.c+TRACK.plateauHalf,b.c-TRACK.plateauHalf,d));
  }
  return S[S.length-1].h;
}
function trackDist(x,z){ return Math.abs(Math.hypot(x,z)-TRACK.R); } // metres from the centreline
function onCementTrack(x,z){ return trackDist(x,z)<=TRACK.halfW; }
function cementFactorAt(x,z){ return 1-sstep(TRACK.halfW,TRACK.halfW+2.2,trackDist(x,z)); } // 1 on the slab, feathered off its edges
/* ======== PISTA DE VELOCIDAD — recta enorme de cemento pegada al este ========
   A top-speed straight ATTACHED to the east side of the map, reached
   by driving — no teleport: the east berm has a gate in it (06) and
   the physics border (11) opens only through that gate. Geometry:
   the slab proper runs x 90..850 at height 0, 110 m wide (z ±55);
   west of x=90 a 14 m blend strip INSIDE the existing map (x 76..90)
   eases the natural ground down to slab level (crossing the river
   band as a dry causeway, like the ring does), so the seam has no
   step and no gap. The slab's long edges feather over the outer 8 m
   (z 47..55) back toward the natural ground — soft edges all round.
   The slab is zone 'cement' (TERRAINS.cement: μ 0.92, deform 0), so
   by the engine's own definition it cannot rut, sink or hold water:
   soilCapacity is 0 there, stampSoil/stampSkid/breakSoil skip it by
   their grid bounds, and the deformation grid / flood system simply
   end at the world edge (deformAt returns 0 outside the grid, below)
   — the DVR records no grid state for the slab because there is
   none to record; car and body state record as usual. Beyond the
   slab the world border clamps at x=848 and |z|=57 (11-physics),
   over gravel shoulders (zone 'gravel', z 55..63) that the slab
   mesh (04-scene) draws following baseHeight. */
const APRON={x0:90,x1:2150,halfW:55,blend:14,edge:8};
// Distancia firmada al eje de una pista con dos rectas y dos semicírculos.
const OVAL={left:3220,right:3700,radius:140,half:9,shoulder:7,angle:6*Math.PI/180,minX:3040,maxX:3880,maxZ:180};
function ovalOffset(x,z){return Math.hypot(x-clamp(x,OVAL.left,OVAL.right),z)-OVAL.radius;}
function ovalHeight(x,z){
  const d=ovalOffset(x,z),w=OVAL.half;
  if(Math.abs(d)>=w+OVAL.shoulder)return 0;
  // El peralte entra durante los últimos 65 m de recta; el arcén vuelve al nivel del campo.
  const bank=1-sstep(0,65,Math.min(x-OVAL.left,OVAL.right-x));
  return (.12+(clamp(d,-w,w)+w)*Math.tan(OVAL.angle)*bank)*(1-sstep(w,w+OVAL.shoulder,Math.abs(d)));
}
const LAG={cx:7200,minX:5920,maxX:8480,maxZ:620,tile:96,width:6};
// Contorno adaptado de Will Pittenger, CC BY-SA 3.0 (créditos en Controles).
const lagAnchors=[[277.787,560.326],[289.158,561.482],[300.6,561.469],[312.043,561.369],[323.485,561.256],[334.927,561.087],[346.367,560.817],[357.802,560.404],[369.229,559.802],[380.641,558.965],[392.018,557.759],[403.148,555.142],[413.881,551.189],[424.297,546.453],[434.638,541.555],[444.926,536.544],[455.164,531.433],[465.357,526.233],[475.511,520.957],[485.632,515.619],[495.729,510.234],[504.777,503.36],[508.623,492.783],[506.087,481.697],[499.225,472.653],[489.205,467.534],[477.998,469.039],[468.936,475.952],[461.023,484.217],[452.408,491.721],[442.967,498.184],[433.166,504.086],[422.988,509.31],[412.43,513.714],[401.569,517.31],[390.518,520.273],[379.355,522.787],[368.079,524.572],[356.972,522.102],[348.355,514.794],[343.978,504.333],[341.201,493.233],[338.62,482.084],[336.209,470.899],[333.935,459.684],[331.763,448.449],[329.657,437.202],[327.579,425.949],[325.495,414.697],[323.37,403.454],[321.357,392.195],[322.456,380.853],[327.013,370.448],[335.597,362.997],[345.271,356.886],[355.028,350.907],[364.87,345.071],[374.8,339.384],[384.816,333.851],[394.917,328.474],[405.097,323.249],[415.442,318.369],[426.259,314.646],[437.314,311.699],[448.524,309.411],[459.797,307.446],[471.083,305.56],[482.38,303.737],[493.684,301.962],[504.993,300.217],[516.304,298.482],[527.613,296.74],[538.919,294.971],[550.218,293.161],[561.368,290.737],[570.884,284.472],[578.354,275.886],[581.31,264.902],[581.136,253.492],[576.871,242.982],[570.929,233.203],[564.915,223.467],[558.831,213.776],[552.681,204.126],[546.467,194.517],[540.197,184.946],[533.873,175.409],[527.502,165.904],[521.089,156.426],[514.642,146.973],[508.165,137.539],[501.667,128.12],[495.153,118.713],[488.629,109.312],[482.101,99.913],[475.576,90.513],[467.905,82.228],[456.974,79.381],[445.545,78.817],[434.106,78.551],[422.663,78.472],[411.221,78.537],[399.815,79.372],[388.805,82.384],[378.104,86.436],[367.529,90.806],[357.048,95.399],[346.617,100.104],[336.187,104.81],[325.71,109.412],[315.147,113.81],[304.467,117.918],[293.76,121.954],[283.132,126.195],[272.709,130.914],[262.826,136.669],[253.208,142.868],[243.105,148.218],[232.18,151.572],[220.907,153.513],[209.538,154.808],[198.194,156.304],[188.647,161.627],[189.622,172.661],[190.873,183.825],[185.965,194.02],[176.749,200.781],[166.916,206.627],[156.692,211.763],[145.954,215.695],[135.07,219.224],[124.742,224.106],[115.503,230.833],[107.593,239.08],[101.352,248.652],[97.211,259.29],[96.327,270.627],[99.594,281.549],[105.982,291.004],[113.157,299.917],[120.52,308.676],[128.025,317.314],[135.623,325.87],[143.267,334.386],[150.91,342.902],[158.505,351.461],[166.008,360.1],[173.356,368.871],[179.349,378.582],[180.244,389.722],[174.953,399.82],[168.236,409.084],[161.371,418.239],[154.402,427.314],[147.35,436.326],[140.241,445.292],[133.096,454.231],[125.94,463.16],[118.797,472.1],[111.693,481.07],[104.649,490.088],[97.689,499.171],[90.919,508.393],[88.981,519.268],[98.276,524.634],[109.659,525.792],[120.874,528.047],[132.065,530.435],[143.258,532.813],[154.453,535.181],[165.651,537.536],[176.852,539.879],[188.055,542.208],[199.262,544.522],[210.471,546.822],[221.684,549.107],[232.899,551.377],[244.117,553.634],[255.338,555.877],[266.562,558.107]];
// Trazado compacto al inicio. Sólo las mallas cercanas se materializan.
const lagCurve=new THREE.CatmullRomCurve3(lagAnchors.map(([x,z])=>V3(x-335,0,z-320)),true);
lagCurve.arcLengthDivisions=2048;lagCurve.updateArcLengths();
const lagScale=3602/lagCurve.getLength(),lagLine=lagCurve.getSpacedPoints(720).slice(0,-1);
for(const p of lagLine)p.multiplyScalar(lagScale).add(V3(LAG.cx,0,0));
// Geometría estática del circuito: conservar los mismos dobles y el orden
// original de proyección, también en los empalmes entre segmentos.
const lagSegments=lagLine.map((a,i)=>{
  const b=lagLine[(i+1)%lagLine.length],dx=b.x-a.x,dz=b.z-a.z;
  return {x:a.x,z:a.z,dx,dz,lengthSq:dx*dx+dz*dz};
});
const lagBins=new Map(),lagPieces=new Map();
function lagKey(ix,iz){return ix+','+iz;}
function lagIndex(map,id,x,z,r){
  for(let j=Math.floor((z-r)/96);j<=Math.floor((z+r)/96);j++)
  for(let i=Math.floor((x-r)/96);i<=Math.floor((x+r)/96);i++){
    const key=lagKey(i,j);if(!map.has(key))map.set(key,[]);map.get(key).push(id);
  }
}
for(let i=0;i<lagLine.length;i++){
  const a=lagLine[i],b=lagLine[(i+1)%lagLine.length];
  lagIndex(lagBins,i,(a.x+b.x)/2,(a.z+b.z)/2,24);
  lagIndex(lagPieces,i,(a.x+b.x)/2,(a.z+b.z)/2,0);
}
let lagAlong=0,lagLastX=NaN,lagLastZ=NaN,lagLastD=Infinity;
// Subceldas inmutables. La distancia a un segmento cambia como máximo lo
// recorrido: dos radios de celda bastan para excluir candidatos imposibles.
const lagFine=new Map();
let lagFineKey=NaN,lagFineList=null;
function lagCandidates(x,z){
  const ix=Math.floor(x/8),iz=Math.floor(z/8),key=ix+iz*65536;
  if(key===lagFineKey)return lagFineList;
  lagFineKey=key;
  const cached=lagFine.get(key);if(cached)return lagFineList=cached;
  const coarse=lagBins.get(lagKey(Math.floor(x/96),Math.floor(z/96)));
  if(!coarse)return lagFineList=null;
  const cx=ix*8+4,cz=iz*8+4,dist=[];
  let best=Infinity;
  for(const i of coarse){
    const a=lagLine[i],b=lagLine[(i+1)%720],dx=b.x-a.x,dz=b.z-a.z;
    const u=clamp(((cx-a.x)*dx+(cz-a.z)*dz)/(dx*dx+dz*dz),0,1);
    const d=Math.hypot(cx-a.x-u*dx,cz-a.z-u*dz);dist.push(d);best=Math.min(best,d);
  }
  const list=coarse.filter((_,j)=>dist[j]<=best+8*Math.SQRT2+1e-9);
  lagFine.set(key,list);return lagFineList=list;
}
function lagDistance(x,z){
  if(x===lagLastX&&z===lagLastZ)return lagLastD;
  lagLastX=x;lagLastZ=z;
  let best=Infinity;const ids=lagCandidates(x,z);
  if(ids)for(const i of ids){
    const seg=lagSegments[i],rx=x-seg.x,rz=z-seg.z;
    const u=clamp((rx*seg.dx+rz*seg.dz)/seg.lengthSq,0,1);
    const ex=rx-u*seg.dx,ez=rz-u*seg.dz;const dd=ex*ex+ez*ez;if(dd<best){best=dd;lagAlong=i+u;}}
  return lagLastD=Math.sqrt(best);
}
// Loma del Corkscrew y caída hacia la curva 9, en las coordenadas del plano.
// Perfil longitudinal por distancia: la ladera se aplana transversalmente
// en la caja de la pista; una montaña analítica sola inclinaría ambos ejes.
const lagElevations=[[0,5],[.15,3],[.30,4],[.405,8],[.53,31],[0.6611,48],[0.7001,30],[.766,16],[.845,9],[.91,6],[1,5]];
function lagRoadHeight(f){
  let i=1;while(i<lagElevations.length-1&&f>lagElevations[i][0])i++;
  const a=lagElevations[i-1],b=lagElevations[i];return lerp(a[1],b[1],sstep(a[0],b[0],f));
}
// Cache escalar de cotas (no mallas). La escapatoria continúa a la altura
// de la curva cercana y se mezcla con las lomas a una escala de 48 m.
const lagRelief=new Map();
function lagGroundNode(i,j){
  const key=lagKey(i,j);if(lagRelief.has(key))return lagRelief.get(key);
  let sum=0,weight=0;
  for(let k=0;k<720;k+=6){const p=lagLine[k],d=400+(p.x-i*48)**2+(p.z-j*48)**2,w=1/(d*d);
    sum+=w*lagRoadHeight(k/720);weight+=w;}
  const h=sum/weight;lagRelief.set(key,h);return h;
}
const lagKnotHeight=lagLine.map((_,k)=>lagRoadHeight(k/720));
// Las cuatro cotas de la celda son estáticas y sirven a todas las sondas cercanas.
const lagPatch={i:NaN,j:NaN,h00:0,h10:0,h01:0,h11:0};
function lagHill(x,z){
  const d=lagDistance(x,z);
  // Interpolar cotas vecinas evita escalones al cambiar la proyeccion de
  // segmento en el borde interior de las curvas cerradas.
  let road=0;
  if(d<18){
    let weight=0;const center=Math.round(lagAlong);
    for(let j=-6;j<=6;j++){
      const k=(center+j+720)%720,p=lagLine[k];
      const w=Math.max(0,1-((x-p.x)**2+(z-p.z)**2)/484)**3;
      road+=w*lagKnotHeight[k];weight+=w;
    }
    road=weight?road/weight:lagRoadHeight(lagAlong/720);
    if(d<=8)return road;
  }
  const i=Math.floor(x/48),j=Math.floor(z/48),u=x/48-i,v=z/48-j;
  if(i!==lagPatch.i||j!==lagPatch.j){
    lagPatch.i=i;lagPatch.j=j;
    lagPatch.h00=lagGroundNode(i,j);lagPatch.h10=lagGroundNode(i+1,j);
    lagPatch.h01=lagGroundNode(i,j+1);lagPatch.h11=lagGroundNode(i+1,j+1);
  }
  const ground=lerp(lerp(lagPatch.h00,lagPatch.h10,u),lerp(lagPatch.h01,lagPatch.h11,u),v);
  return d>=18?ground:lerp(road,ground,sstep(8,18,d));
}
function lagCurb(d){return .065*sstep(6,6.25,d)*(1-sstep(7,7.25,d));}

function apronFactorAt(x,z){
  if(x<APRON.x0-APRON.blend||x>APRON.x1+30)return 0;
  const fx=x<APRON.x0?sstep(APRON.x0-APRON.blend,APRON.x0,x):(1-sstep(APRON.x1,APRON.x1+30,x));
  const fz=1-sstep(APRON.halfW-APRON.edge,APRON.halfW,Math.abs(z));
  return fx*fz;
}
function onApron(x,z){ return x>=APRON.x0&&x<=APRON.x1&&Math.abs(z)<=APRON.halfW; }
/* What a bare hub (lost wheel) or any metal part throws up while
   DRAGGING on the ground — decided by the surface under the part,
   not by the part: sparks only fly off HARD surfaces (cement,
   asphalt — rock faces are obstacles, not a ground zone). On grass
   the hub tears up grass/soil clumps (never sparks); on mud, sand
   and the riverbed it throws that material; dirt/gravel give dust.
   11-physics (bare-hub block) maps each kind to its particles. */
function hubScrapeKind(zone){
  if(zone==='asphalt'||zone==='cement') return 'spark';
  if(zone==='grass') return 'grass';
  if(zone==='sand') return 'sand';
  if(zone==='mud'||zone==='mudShallow'||zone==='mudDeep'||zone==='wetmud'||zone==='riverbed') return 'mud';
  return 'dust'; // dirt, gravel
}
/* ======== SUELO CONTRA VEHÍCULO (general: cualquier talud, surco, rampa o pared del terreno) ========
   · la fuerza actúa según la NORMAL real de la superficie (una pendiente desvía hacia arriba,
     una pared frena);
   · el suelo aguanta hasta una presión según material y humedad: lento = se marca,
     rápido = cede, se excava y la pared se rompe;
   · la carrocería solo se abolla si el suelo aguanta más que la chapa. */

const CLIMB_MAX=50*Math.PI/180;         // pendiente máxima que una rueda puede montar rodando
function soilStrength(t){ return t.deform<=0.01?Infinity:t.bearing*150; } // Pa
function faceNormal(x,z,out){
  const e=0.25;
  return out.set(groundHeight(x-e,z)-groundHeight(x+e,z),2*e,groundHeight(x,z-e)-groundHeight(x,z+e)).normalize();
}
/* Pendiente de la geometría natural (rampas, taludes), sin el ruido de los surcos. */
function slopeNormal(x,z,e){
  const n=V3(baseHeight(x-e,z)-baseHeight(x+e,z),2*e,baseHeight(x,z-e)-baseHeight(x,z+e)).normalize();
  return n.y<Math.cos(CLIMB_MAX)?null:n;
}
function wheelSupportDepth(relief,sink){
  // El signo negativo representa un borde elevado que también soporta carga.
  // Un surco preexistente mantiene su fondo aunque llegue una rueda más pequeña.
  return Math.min(0,relief)+Math.max(relief,sink);
}
/* ======== API de surcos anterior (compatibilidad) ========
   La fusión v6 reemplazó wheelRut/carveRut por wheelSupportDepth/
   stampSoil, y el bucle actual ya no llama a estas funciones. Se
   conservan con su implementación original (la de la copia BASE)
   porque los módulos se cargan como archivos separados: una caché
   que mezcle un 11-physics anterior con este 03-terrain reventaba
   el bucle en cada cuadro con «wheelRut is not defined». Con las
   dos APIs presentes, cualquier combinación de versiones funciona. */
function wheelRut(x,z,maxDepth){
  const d=deformAt(x,z);
  return d>maxDepth&&!bankAt(x,z)&&Math.abs(baseHeight(x+0.5,z)-baseHeight(x-0.5,z))+Math.abs(baseHeight(x,z+0.5)-baseHeight(x,z-0.5))<0.3?maxDepth:d;
}
const underwater=(x,z)=>waterSurfaceAt(x,z)>baseHeight(x,z)-0.04;
function carveRut(x,z,depth,hx,hz){
  // Oriented tyre footprint with a flat floor and smooth shoulders. Cells are
  // pressed TO a depth (max), never accumulated, so repeating it changes nothing.
  const _dz=TERRAINS[zoneAt(x,z)], core=Math.max(0.36,tire.width), edge=_dz&&_dz.deform>=0.3?0.40:_dz&&_dz.deform>=0.15?0.32:0.26, reach=core+edge+0.32;
  const gx=Math.round((x+WORLD/2)/CELL-0.5), gz=Math.round((z+WORLD/2)/CELL-0.5);
  const n=Math.ceil((reach+0.15)/CELL)+1;
  let removed=0; const sides=[]; let sideSum=0;
  for(let dz=-n;dz<=n;dz++)for(let dx=-n;dx<=n;dx++){
    const cx=gx+dx,cz=gz+dz; if(cx<0||cz<0||cx>=GRID_N||cz>=GRID_N)continue;
    const ox=(cx+0.5)*CELL-WORLD/2-x, oz=(cz+0.5)*CELL-WORLD/2-z;
    const along=Math.abs(ox*hx+oz*hz), side=Math.abs(ox*hz-oz*hx);
    const d=Math.hypot(Math.max(0,along-core),Math.max(0,side-core));
    const i=gridIdx(cx,cz);
    if(d<edge){
      const nv=Math.max(deform[i],depth*(1-sstep(0,edge,d)));
      if(nv-deform[i]>0.001){removed+=nv-deform[i];deform[i]=nv;markHistory(0,i);dirtyCells.add(i);slumpSet.add(i);deformVersion++;}
    }
    // cells beside the footprint that can receive the displaced soil
    else if(side>core&&side<reach+0.15&&along<core+0.3){
      const f=1-Math.abs(side-(core+edge+0.1))/0.5;
      if(f>0&&deform[i]<=0.03&&deform[i]>-0.2&&!underwater((cx+0.5)*CELL-WORLD/2,(cz+0.5)*CELL-WORLD/2)){sides.push(i,f);sideSum+=f;}
    }
  }
  if(removed>0&&sideSum>0){
    // soft wet soil flows aside; loose or firm soil mostly compacts in place
    const zn=zoneAt(x,z), t=TERRAINS[zn], sandy=zn==='sand';
    const flow=sandy?0.3:t.deform>=0.3?0.85:t.deform>=0.18?0.65:0.35, heapMax=sandy?-0.06:-0.2;
    for(let k=0;k<sides.length;k+=2){
      const i=sides[k];
      const nv=Math.max(heapMax,deform[i]-removed*flow*sides[k+1]/sideSum);
      if(deform[i]-nv>0.0005){deform[i]=nv;markHistory(0,i);dirtyCells.add(i);slumpSet.add(i);deformVersion++;}
    }
  }
}
// Convierte trabajo de contacto (J) en volumen plástico (m³ = J/Pa).
// Una cara expuesta puede perder parte de su relieve original hasta el pie
// del talud. En terreno plano sólo se excava el espesor de la capa superficial.
function breakSoil(x,z,floorY,work,nx,nz,area){
  if(!(work>0))return 0;
  const length=Math.hypot(nx,nz),dx=length?nx/length:0,dz=length?nz/length:0;
  const radius=Math.max(CELL*0.85,Math.sqrt(area/Math.PI)+CELL*0.5);
  const cells=[],gx=Math.floor((x+WORLD/2)/CELL),gz=Math.floor((z+WORLD/2)/CELL);
  const count=Math.ceil(radius/CELL);
  let weight=0,removed=0,loose=0;
  for(let j=-count;j<=count;j++)for(let k=-count;k<=count;k++){
    const cx=gx+k,cz=gz+j;
    if(cx<0||cz<0||cx>=GRID_N||cz>=GRID_N)continue;
    const i=gridIdx(cx,cz),wx=(cx+0.5)*CELL-WORLD/2,wz=(cz+0.5)*CELL-WORLD/2;
    const f=Math.max(0,1-Math.hypot(wx-x,wz-z)/radius);
    if(!f)continue;
    weight+=f; // El trabajo sobre una celda rígida no se regala a su vecina.
    const capacity=soilCapacity(i);
    if(!capacity)continue;
    const surface=baseHeight(wx,wz),reach=radius+CELL;
    const relief=length*Math.max(0,surface-baseHeight(wx+dx*reach,wz+dz*reach));
    const room=Math.min(capacity+relief,surface-floorY)-deform[i];
    if(room>0)cells.push({i,f,room});
  }
  for(const {i,f,room} of cells){
    const strength=cellYield[i]*(1+0.45*packed[i]-0.22*churn[i]);
    const cut=Math.min(room,work*f/(weight*strength*CELL*CELL));
    if(cut<=0)continue;
    deform[i]+=cut; removed+=cut;loose+=cut*cellHeave[i];
    groundChanged(i);slumpSet.add(i);
  }
  if(removed){
    // Convertir altura por celda en volumen es innecesario aquí: todas tienen igual área.
    const rim=[],distance=radius+CELL;
    for(let j=0;j<8;j++){
      const a=j*Math.PI/4,i=cellAt(x+distance*Math.cos(a),z+distance*Math.sin(a));
      if(soilCapacity(i)&&!rim.includes(i))rim.push(i);
    }
    for(const i of rim)depositSoil(i,loose/rim.length);
    deformVersion++;
  }
  return removed*CELL*CELL;
}
function depositSoil(i,height){
  const raised=Math.min(height,Math.max(0,deform[i]+soilCapacity(i)*0.6));
  if(raised<=0)return;
  deform[i]-=raised;groundChanged(i);slumpSet.add(i);
}
const _sn=V3(), _sv=V3(), _sf=V3(), _st=V3();
/* Contacto de un punto contra el suelo. r: desde el centro del coche (mundo). Devuelve la fuerza normal. */
function soilContact(r,pen,n,t,area,share,dt){
  const m=vehicleMass(),px=car.pos.x+r.x,py=car.pos.y+r.y,pz=car.pos.z+r.z;
  const cell=cellAt(px,pz),q=soilStrength(t)*(1+0.45*packed[cell]-0.22*churn[cell]);
  pointVelocity(_sv,r);
  const vn=_sv.dot(n), closing=Math.max(0,-vn);
  const hard=q===Infinity;
  const cap=hard?m*55*0.25:q*area*(1+1.5*Math.min(pen,0.6));
  const elastic=Math.min(hard?m*55*pen:q*area*pen/0.06,cap);
  const inertial=hard?0:(t.density??1600)*area*closing*closing;
  const damp=clamp(-vn*(hard?m*5:Math.min(q*area*0.04,m*3)),-elastic*0.9,m*closing/(dt*share));
  // el suelo es plástico: al retirarse casi no devuelve energía (no rebota como un resorte)
  const N=Math.max(0,elastic+inertial+damp)*(hard?1:clamp(1-vn/0.25,0.08,1));

  _sf.copy(n).multiplyScalar(N);
  _st.copy(_sv).addScaledVector(n,-vn); const vt=_st.length();
  if(vt>1e-4){
    const mu=hard?0.55:clamp(t.mu*0.7,0.18,0.55);
    _sf.addScaledVector(_st,-Math.min(mu*N,m*vt/(dt*share))/vt);
  }
  applyAt(_sf,r);
  // Sólo el esfuerzo por encima del límite plástico excava. Al cesar la
  // velocidad de entrada, la presión estática deja de alimentar el impacto.
  let excavated=0;
  if(!hard&&closing>0&&N>q*area){
    const work=Math.min((N-q*area)*closing*dt,0.5*(m/share)*closing*closing);
    excavated=breakSoil(px,pz,py-0.04,work,n.x,n.z,area);
    if(excavated>0&&closing>1.5&&Math.random()<0.15){
      emitSurfaceImpact(t,px,py+0.08,pz,n.x,n.z,closing);
    }
  }
  return {N,closing,excavated};
}
/* Puntos de colisión de la carrocería: se MIDEN sobre el casco real
   cargado (el mismo muestreo de triángulos que usan los pasarruedas y
   el piso visual en 05), así la superficie de colisión ES la superficie
   del modelo — para este vehículo, para los demás y para cualquier
   modelo futuro, sin constantes ajustadas a mano por modelo. (La
   versión anterior usaba una caja fija con la panza a −0,22 para TODOS:
   el piso real de los GLB queda 0,3–0,45 m más abajo — en el F1, a
   −0,66 — así que la chapa atravesaba el suelo mucho antes de que la
   física «viera» el contacto.) Por cada rebanada en Z se toma el punto
   más bajo del casco y el ancho que el casco tiene cerca de ese fondo:
   panza sobre el piso real, extremos sobre los paragolpes reales y
   techo sobre la cota real.
   Sin medición disponible (antes de que exista la malla), el piso se
   DERIVA de la geometría del spec: plano de contacto con la suspensión
   a compresión nominal + despeje declarado — la misma cuenta con la
   que 08 coloca el modelo en el mundo. */
let chassisSpec, chassisSamples, chassisModelKey, chassisFloor=-0.22;
function chassisFloorY(){ chassisPoints(); return chassisFloor; } // cota local del piso real (la usa el casco contra el agua en 11)
function chassisPoints(){
  const mk=(typeof vehMesh!=='undefined'&&vehMesh)?(vehMesh._realModel?'glb':'proc'):'none';
  if(chassisSamples&&chassisSpec===spec&&chassisModelKey===mk)return chassisSamples;
  chassisSpec=spec; chassisModelKey=mk;
  const o=[];
  let foot=spec.len*spec.wid, hgt=spec.bodyH+spec.clearance, widM=spec.wid, floorMin=Infinity;
  const bx=(mk!=='none'&&typeof hullBox==='function')?hullBox():null;
  if(bx&&isFinite(bx.min.x)&&bx.max.z-bx.min.z>0.5&&typeof sampleBody==='function'){
    /* --- medición del casco real --- */
    foot=(bx.max.x-bx.min.x)*(bx.max.z-bx.min.z); hgt=bx.max.y-bx.min.y; widM=bx.max.x-bx.min.x;
    const NS=18, z0=bx.min.z, dz=(bx.max.z-bx.min.z)/NS;
    const sMin=new Float32Array(NS).fill(1e9), cand=[];
    let gMin=Infinity;
    sampleBody(0.09,P=>{
      const b=clamp(Math.floor((P.z-z0)/dz),0,NS-1);
      if(P.y<sMin[b])sMin[b]=P.y;
      if(P.y<gMin)gMin=P.y;
      if(P.y<gMin+0.65)cand.push(P.x,P.y,P.z); // franja baja: el mínimo global solo baja, lo recolectado de más se filtra después
    });
    const sX0=new Float32Array(NS).fill(1e9), sX1=new Float32Array(NS).fill(-1e9);
    for(let i=0;i<cand.length;i+=3){
      const b=clamp(Math.floor((cand[i+2]-z0)/dz),0,NS-1);
      if(cand[i+1]<=sMin[b]+0.30){ if(cand[i]<sX0[b])sX0[b]=cand[i]; if(cand[i]>sX1[b])sX1[b]=cand[i]; }
    }
    let first=-1,last=-1;
    for(let b=0;b<NS;b++){
      if(sMin[b]>1e8||sX0[b]>1e8)continue;
      if(first<0)first=b; last=b;
      const z=z0+(b+0.5)*dz, y=sMin[b]+0.005, x0=sX0[b]+0.03, x1=sX1[b]-0.03;
      if(x1-x0>0.7)o.push({x:x0,y,z,low:true},{x:(x0+x1)/2,y,z,low:true},{x:x1,y,z,low:true});
      else if(x1-x0>0.1)o.push({x:x0,y,z,low:true},{x:x1,y,z,low:true});
      else o.push({x:(x0+x1)/2,y,z,low:true});
      if(y<floorMin)floorMin=y;
    }
    if(first>=0){
      // extremos (nariz/cola) a dos alturas sobre el fondo real de cada extremo
      for(const b of [first,last]){
        const z=z0+(b+0.5)*dz, yb=sMin[b];
        const xs=sX1[b]-sX0[b]>0.5?[sX0[b]+0.03,(sX0[b]+sX1[b])/2,sX1[b]-0.03]:[(sX0[b]+sX1[b])/2];
        for(const x of xs)for(const dy of [0.16,0.5]){ const y=yb+dy; if(y<bx.max.y-0.02)o.push({x,y,z,end:true}); }
      }
      // techo: la cota real del casco
      for(const x of [bx.min.x+0.06,bx.max.x-0.06])for(const z of [bx.min.z+0.12,(bx.min.z+bx.max.z)/2,bx.max.z-0.12])o.push({x,y:bx.max.y-0.01,z});
    }
  }
  if(!o.length){
    /* --- derivación desde el spec (todavía no hay malla medible) --- */
    const compNom=typeof compNominal==='function'?compNominal():clamp(spec.mass*9.81/4/spec.spring,0,spec.travel);
    const fy=-0.05-((spec.travel+0.18)-compNom)-spec.radius+spec.clearance; // plano de contacto nominal + despeje
    const hw=spec.wid/2, hl=spec.len/2;
    for(const x of [-hw,0,hw])for(const z of [-hl,-hl/2,0,hl/2,hl])o.push({x,y:fy,z,low:true});
    for(const x of [-hw,0,hw])for(const dy of [0.16,0.5])for(const z of [-hl,hl])o.push({x,y:fy+dy,z,end:true});
    for(const x of [-hw,hw])for(const z of [-hl,0,hl])o.push({x,y:fy+spec.clearance+spec.bodyH+0.3,z});
    floorMin=fy;
  }
  // Cada muestra representa una fracción de la superficie del chasis:
  // la panza reparte 1/6 de la huella total entre sus puntos; los
  // extremos, la cara frontal repartida en 12.
  const nLow=Math.max(1,o.reduce((a,c)=>a+(c.low?1:0),0));
  for(const c of o)c.area=c.end?widM*hgt/12:foot/6/nLow;
  if(floorMin<Infinity)chassisFloor=floorMin;
  chassisSamples=o;
  return o;
}
function soilBody(dt,supports){
  const acc=car._soil||(car._soil={});
  const hits={};
  chassisPoints().forEach((c,ci)=>{
    if(rearGone(c.z))return;
    warpFrame(_r.set(c.x,c.y,c.z)).applyQuaternion(car.quat);
    const px=car.pos.x+_r.x, py=car.pos.y+_r.y, pz=car.pos.z+_r.z;
    const gh=groundHeight(px,pz); if(gh-py<=0)return;
    const t=sampleTerrain(px,pz); faceNormal(px,pz,_sn);
    const yieldY=c.low&&t.deform>=0.15&&_sn.y>0.9?t.deform*0.15:0; // el suelo blando cede bajo la panza
    const pen=(gh-yieldY-py)*_sn.y; if(pen<=0)return;
    const n=_sn.clone(), r=_r.clone();
    const h=soilContact(r,Math.min(pen,0.6),n,t,c.area,8,dt);
    /* El apoyo rígido entra según lo que el material puede ceder — la
       misma ley para todo el chasis: en suelo duro (deform ≤ 0,01, la
       frontera con la que soilStrength lo trata como infinito) el
       suelo NO cede, así que el apoyo entra casi al contacto y el
       chasis nunca lo atraviesa; en suelo deformable la panza sí puede
       hundirse y labrar, y el apoyo sigue entrando a los 0,10 m. */
    const supPen=t.deform<=0.01?0.02:0.1;
    if(pen>supPen&&n.y>0.85)supports.push({p:r.clone().add(car.pos),n,depth:Math.min(pen-supPen,0.15),mu:t.deform>=0.15?0.3:0.55,key:'ch'+ci});
    // El respaldo firme limita el paso cuando la cara ya no admite más corte.
    if(n.y<Math.cos(CLIMB_MAX)&&pen>0.09&&h.excavated===0)
      supports.push({p:r.clone().add(car.pos),n,depth:Math.min(pen-0.09,0.12),mu:t.mu,key:'face'+ci});
    const local=V3(c.x,c.y,c.z), dir=n.clone().applyQuaternion(_qi.copy(car.quat).invert());
    const z=zoneOf(local,dir), g=hits[z]||(hits[z]={F:0,v:0,p:V3(),d:V3(),w:0,mat:null});
    g.F+=h.N; g.v=Math.max(g.v,h.closing); g.p.addScaledVector(local,h.N); g.d.addScaledVector(dir,h.N); g.w+=h.N;
    if(t.deform<=0.01)g.mat='cement';
    const abr=t.deform<=0.01?'cement':t.zone==='gravel'?'gravel':null;
    if(abr){ pointVelocity(_sv,r); _sv.addScaledVector(n,-_sv.dot(n));
      scrape('suelo'+ci,local,_sv.clone().applyQuaternion(_qi.copy(car.quat).invert()),_sv.length(),abr,abr==='gravel'?0.7:0.45,h.N); }
  });
  for(const z in hits){
    const g=hits[z]; if(!damageOn||g.w<=0||g.v<1.6)continue;
    g.p.divideScalar(g.w); g.d.normalize();
    const Fy=panelYield(z);
    if(g.F<=Fy)continue; // el suelo cede antes que la chapa
    acc[z]=(acc[z]||0)+g.v*dt*(1-Fy/g.F)*0.8; // la chapa absorbe la parte del recorrido que el suelo no cede
  }
  for(const z in acc){
    const g=hits[z]; if(!g){ delete acc[z]; continue; }
    if(acc[z]<0.04)continue;
    const depth=acc[z]; acc[z]=0;
    yieldPanel(z,g.p,g.d,depth);
    if(simTime-lastHit>0.18){ lastHit=simTime; playImpactSound(g.v); if(g.mat)addScratch(_wp.copy(g.p).applyQuaternion(car.quat).add(car.pos),car.vel,g.v,g.mat); }
    mechanicalHit(g.p,g.v);
  }
}
/* Neumático contra una cara demasiado empinada para montarla (el suelo suave lo resuelve la suspensión). */
const FACE_ANGLES=[55,75,92,-55,-75,-92].map(a=>[Math.sin(a*Math.PI/180),Math.cos(a*Math.PI/180)]);
function soilWheel(w,hx,hz,dt){
  if(w.lost)return;
  const R=spec.radius, cosMax=Math.cos(CLIMB_MAX);
  const hub=V3().copy(w.local); hub.y-=spec.travel+0.18-w.compression; hub.applyQuaternion(car.quat);
  let best=null;
  for(const [s,c] of FACE_ANGLES){
    const px=car.pos.x+hub.x+hx*s*R, pz=car.pos.z+hub.z+hz*s*R, py=car.pos.y+hub.y-c*R;
    const gap=groundHeight(px,pz)-py; if(gap<=0)continue;
    faceNormal(px,pz,_sn); if(_sn.y>=cosMax)continue;
    const l=Math.hypot(_sn.x,_sn.z)||1;
    // penetración medida en la dirección de la cara (en una pared vertical la altura no sirve)
    let pen=0; while(pen<0.4&&groundHeight(px+_sn.x/l*(pen+0.04),pz+_sn.z/l*(pen+0.04))>py)pen+=0.04;
    pen=Math.max(pen,Math.min(gap*_sn.y,0.04));
    if(!best||pen>best.pen)best={pen,n:_sn.clone(),r:V3(px-car.pos.x,py-car.pos.y,pz-car.pos.z)};
  }
  if(!best)return;
  const t=sampleTerrain(car.pos.x+best.r.x,car.pos.z+best.r.z);
  const h=soilContact(best.r,best.pen,best.n,t,tire.width*0.4,2,dt);
  /* el neumático que gira araña la cara: puede trepar si hay agarre y par */
  const fwdW=V3(hx,0,hz), tang=fwdW.addScaledVector(best.n,-fwdW.dot(best.n));
  if(tang.lengthSq()>1e-5){
    tang.normalize(); pointVelocity(_sv,best.r);
    const slip=w.omega*R-_sv.dot(tang);
    const F=clamp(slip*spec.mass*0.8,-1,1)*Math.min(Math.abs(slip)*spec.mass,t.mu*tire.muMul*h.N,Math.abs(car._torquePerWheel||0)/R);
    applyAt(tang.multiplyScalar(F),best.r);
    w.omega-=F*R*dt/(0.12*R*R*spec.mass*0.1+2);
    const shearWork=Math.abs(F)*Math.max(0,Math.abs(slip)-1.5)*dt;
    if(shearWork>0&&t.deform>0.01)breakSoil(car.pos.x+best.r.x,car.pos.z+best.r.z,car.pos.y+best.r.y-0.05,shearWork,best.n.x,best.n.z,tire.width*0.4);
  }
}
/* ---- taludes de prueba (al este del camino central): pendiente y material distintos ---- */
const BANKS=[
  {z0:-5.5,z1:-1.5,deg:25,mat:'dirt',name:'TIERRA 25°'},
  {z0:-0.5,z1:3.5, deg:40,mat:'dirt',name:'TIERRA 40°'},
  {z0:4.5, z1:8.5, deg:70,mat:'dirt',name:'PARED TIERRA'},
  {z0:9.0, z1:12.8,deg:70,mat:'mud', name:'PARED BARRO'}
];
const BANK_X=24, BANK_H=1.4;
function bankAt(x,z){
  if(x<BANK_X||x>BANK_X+12)return null;
  for(const b of BANKS)if(z>=b.z0&&z<=b.z1){
    const run=BANK_H/Math.tan(b.deg*Math.PI/180), u=x-BANK_X;
    const h=u<run?u/run*BANK_H:u<run+2.5?BANK_H:Math.max(0,BANK_H-(u-run-2.5)*0.5);
    return h>0.01?{h:h*clamp(Math.min(z-b.z0,b.z1-z)/0.25,0,1),mat:b.mat}:null;
  }
  return null;
}
function zoneAt(x,z){
  if(x>=LAG.minX-8){const d=lagDistance(x,z);return d<6?'asphalt':d<=7.25?'cement':d<16?'gravel':'grass';}
  if(x>=OVAL.minX-5){const edge=Math.abs(ovalOffset(x,z))-OVAL.half;return edge<=0?'cement':edge<OVAL.shoulder?'gravel':'grass';}
  // Pista de velocidad (east apron): the slab and its in-map blend
  // strip are cement wherever the blend is at least half set (the
  // strip crosses the river band as a causeway, like the ring);
  // the shoulders beyond the slab's long edges are gravel.
  if(x>APRON.x0-APRON.blend&&x<=APRON.x1&&Math.abs(z)<=APRON.halfW&&apronFactorAt(x,z)>=0.5) return 'cement';
  if(x>APRON.x0&&x<=APRON.x1&&Math.abs(z)>APRON.halfW&&Math.abs(z)<=APRON.halfW+APRON.edge) return 'gravel';
  // Cement track ring (perimeter) — outranks the river band it
  // crosses on its causeways and the asphalt pad it meets at south
  if(onCementTrack(x,z)) return 'cement';
  { const b=bankAt(x,z); if(b)return b.mat; }
  // River bed
  for(const R of RIVERS)if(z>R.z0&&z<R.z1) return 'riverbed';
  // Jump ramps are packed dirt, not wet mud bank
  if(onJumpRamp(x,z)) return 'dirt';
  // Wet mud banks near river
  for(const R of RIVERS)if(z>R.z0-4.5&&z<R.z1+4.5) return 'wetmud';
  // Asphalt strip (test pad, south)
  if(Math.abs(x)<5.5&&z>52) return 'asphalt';
  // Mud pit west — three depth/softness bands, south (easy) to north (deep)
  if(x>-42&&x<-11&&z>13&&z<45){
    if(z<23.5) return 'mudShallow';
    if(z<34) return 'mud';
    return 'mudDeep';
  }
  // Sand east
  if(x>11&&x<44&&z>13&&z<45) return 'sand';
  // Dirt roads (cross)
  if(Math.abs(x)<7||Math.abs(z-46)<6) return 'dirt';
  // Gravel north-west
  if(x>-44&&x<-12&&z>-46&&z<-26) return 'gravel';
  // Whoops / dirt test north-east
  if(x>10&&x<42&&z>-46&&z<-26) return 'dirt';
  return 'grass';
}
function baseHeight(x,z){
  if(x>=LAG.minX-8)return lagHill(x,z)+lagCurb(lagDistance(x,z));
  if(x>=OVAL.minX-5)return ovalHeight(x,z);
  let h=0;
  // River bed depression (smooth banks)
  for(const R of RIVERS){
    const rd = z<R.z0?R.z0-z : z>R.z1? z-R.z1 : 0;
    if(z>R.z0-3.2&&z<R.z1+3.2) h -= R.bedDepth*(1-sstep(0,3.2,rd));
  }
  // Jump ramps rise out of the bank slopes on both sides of the river
  h+=rampHeightAt(x,z);
  // Mud pit depressions by level: liviano barely dips, profundo is a real hollow
  if(x>-42&&x<-11&&z>13&&z<23.5) h-=0.06;
  else if(x>-42&&x<-11&&z>=23.5&&z<34) h-=0.12;
  else if(x>-42&&x<-11&&z>=34&&z<45) h-=0.20;
  if(x>11&&x<44&&z>13&&z<45) h-=0.05;
  // Whoops (suspension test) NE dirt zone
  if(x>10&&x<42&&z>-46&&z<-26) h+=Math.max(0,Math.sin((z+46)*0.85))*0.30*sstep(10,14,x)*(1-sstep(38,42,x));
  // Ramp on dirt road north
  if(Math.abs(x)<4.5&&z>-42&&z<-34){const t=(z+42)/8;h+=Math.sin(clamp(t,0,1)*Math.PI)*1.15;}
  // Gentle grass undulation far out
  const roadFactor=(Math.abs(x)<9||Math.abs(z-46)<8)?0:1;
  h+=roadFactor*(Math.sin(x*0.11)*Math.cos(z*0.09))*0.10;
  // sand puddle: level rim around a real hollow (mud-pit puddles are slurry, not drawn)
  for(const p of PUDDLES){ if(p.slurry)continue;
    const dx=x-p.x,dz=z-p.z;
    if(Math.abs(dx)>p.r+2.5||Math.abs(dz)>p.r+2.5)continue;
    const d=Math.hypot(dx,dz);
    if(d<p.r+2.5) h=lerp(-0.05,h,sstep(p.r,p.r+2.5,d))-p.depth*(1-sstep(p.r*0.3,p.r,d)); }
  // Cement track: the slab's own level REPLACES the natural ground
  // (river carve, undulation, everything) inside the paved band and
  // feathers back to it over 2.2 m outside, so the ring is flat
  // across its width, its corner ramps are the only slopes, and it
  // bridges the river band as a dry causeway at the local level.
  { const b=bankAt(x,z); if(b)h+=b.h; }
  const cf=cementFactorAt(x,z);
  if(cf>0) h=lerp(h,trackHeightAt(x,z),cf);
  // Pista de velocidad: the blend eases the natural ground (river
  // carve included) down to the slab's flat 0 inside the corridor,
  // so the car rolls from the map onto the slab with no step.
  const af=apronFactorAt(x,z);
  if(af>0) h=lerp(h,0,af);
  return h;
}

/* -------- Persistent deformation grid (ruts) -------- */
/* High-res deformation mesh: 380×380 cells (0.5 m) — twice the previous
   resolution per axis (4× the cells), so ruts follow the real tyre width
   with smooth edges instead of blocky 1 m steps. */
const GRID_N=380, CELL=WORLD/GRID_N;
const deform=new Float32Array(GRID_N*GRID_N); // extra sinkage (m, >=0)
// Bloques lineales de 64 celdas. El dibujo y la grabadora consumen invalidaciones independientes.
const historyBlocks=Array.from({length:6},()=>new Set());
function markHistory(layer,i){historyBlocks[layer].add(i>>>6);}
function markWholeLayer(layer){for(let i=0;i<deform.length;i+=64)markHistory(layer,i);}
let deformVersion=0; const dirtyCells=new Set();
// Static material capacity at each grid vertex. Surface height and water remain dynamic.
const cellCapacity=new Float32Array(deform.length).fill(-1);
// Sólo las celdas cuya altura cambia invalidan el fondo hidráulico local.
function groundChanged(i){
  markHistory(0,i);
  dirtyCells.add(i);markRiverTile(i);
  const gx=i%GRID_N,gz=Math.floor(i/GRID_N);
  for(const p of PONDS)if(gx>=p.gx0&&gx<p.gx0+p.N&&gz>=p.gz0&&gz<p.gz0+p.N)p.groundDirty=true;
  // Sólo una celda inundada o contigua al frente puede alterar su conectividad.
  if(!riverGroundDirty)for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
    const x=gx+dx,z=gz+dz;
    if(x>=0&&x<GRID_N&&z>=0&&z<GRID_N&&flood[z*GRID_N+x]>-1e8)riverGroundDirty=true;
  }

}
const cellYield=new Float32Array(deform.length),cellHeave=new Float32Array(deform.length),cellMark=new Float32Array(deform.length);
function soilCapacity(i){
  if(cellCapacity[i]<0){
    const x=((i%GRID_N)+0.5)*CELL-WORLD/2;
    const z=(Math.floor(i/GRID_N)+0.5)*CELL-WORLD/2;
    const t=soilMaterialAt(x,z),depth=t.deform;
    cellYield[i]=soilStrength(t);cellHeave[i]=t.heave??0.5;cellMark[i]=t.mark??0.4;
    cellCapacity[i]=depth>0.01?depth:0;
  }
  return cellCapacity[i];
}
function gridIdx(gx,gz){return gz*GRID_N+gx;}
function deformAt(x,z){
  /* Outside the grid there is no deformation layer at all (the
     pista de velocidad east of the map is non-deformable cement by
     definition): return 0 instead of sampling the clamped edge
     column, so no edge rut can ever leak onto the slab. */
  if(Math.abs(x)>=WORLD/2||Math.abs(z)>=WORLD/2)return 0;
  const fx=clamp((x+WORLD/2)/CELL-0.5,0,GRID_N-1.001), fz=clamp((z+WORLD/2)/CELL-0.5,0,GRID_N-1.001);
  const ix=Math.floor(fx),iz=Math.floor(fz),tx=fx-ix,tz=fz-iz;
  const a=deform[gridIdx(ix,iz)],b=deform[gridIdx(ix+1,iz)],c=deform[gridIdx(ix,iz+1)],d=deform[gridIdx(ix+1,iz+1)];
  return lerp(lerp(a,b,tx),lerp(c,d,tx),tz);
}
const churn=new Float32Array(GRID_N*GRID_N), packed=new Float32Array(GRID_N*GRID_N);
const cellAt=(x,z)=>gridIdx(clamp(Math.round((x+WORLD/2)/CELL-0.5),0,GRID_N-1),clamp(Math.round((z+WORLD/2)/CELL-0.5),0,GRID_N-1));
function workSoil(x,z,dChurn,dPack){
  if(dChurn<=0&&dPack<=0)return;
  for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
    const c=cellAt(x+k*CELL,z+j*CELL), f=(j||k)?0.45:1, before=churn[c];
    if(!soilCapacity(c))continue;
    markHistory(1,c);markHistory(2,c);
    churn[c]=Math.min(1,churn[c]+dChurn*f);
    // spinning tyres tear up whatever had been compacted
    packed[c]=clamp(packed[c]+dPack*f-dChurn*f,0,1);
    if(Math.floor(churn[c]*10)!==Math.floor(before*10))dirtyCells.add(c);
  }
}
/* -------- Marcas superficiales por abrasión --------
   A companion layer on the SAME grid as the ruts — not a parallel
   system: `skid` holds 0..1 of darkening per cell, stampSkid() writes
   it with an oriented tyre footprint, cells go into
   the same dirtyCells set, and refreshDeformedVertices() (04-scene)
   folds it into the vertex colours: grass reads flattened and torn
   (dark, brownish, soil showing through), dirt reads as a dark skid
   line. Purely visual — it never touches deform[] or the physics —
   and it persists exactly like the ruts until «Limpiar surcos». */
const skid=new Float32Array(GRID_N*GRID_N);
function stampSkid(x,z,amount,hx,hz,width){
  const halfW=Math.max(0.15,width*0.55), halfL=0.30, edge=0.14, reach=halfL+edge+0.1;
  const gx=Math.round((x+WORLD/2)/CELL-0.5), gz=Math.round((z+WORLD/2)/CELL-0.5);
  const n=Math.ceil(reach/CELL)+1;
  for(let dz=-n;dz<=n;dz++)for(let dx=-n;dx<=n;dx++){
    const cx=gx+dx,cz=gz+dz; if(cx<0||cz<0||cx>=GRID_N||cz>=GRID_N)continue;
    const ox=(cx+0.5)*CELL-WORLD/2-x, oz=(cz+0.5)*CELL-WORLD/2-z;
    const along=Math.abs(ox*hx+oz*hz), side=Math.abs(ox*hz-oz*hx);
    const d=Math.hypot(Math.max(0,along-halfL),Math.max(0,side-halfW));
    if(d>=edge)continue;
    const i=gridIdx(cx,cz), before=skid[i];
    soilCapacity(i); // Inicializa también la respuesta superficial de esta celda.
    markHistory(3,i);skid[i]=Math.min(1,before+amount*cellMark[i]*(1-sstep(0,edge,d)));
    if(skid[i]-before>0.0001)dirtyCells.add(i);
  }
}
// Un mismo sello redondeado para ruedas, bajos y cuerpos sueltos. El ancho,
// la longitud y la orientación son del contacto; el destino decide cómo cede.
function stampSoil(x,z,depth,hx,hz,halfWidth,halfLength,round){
  if(depth<=0)return;
  const norm=Math.hypot(hx,hz);
  if(norm){hx/=norm;hz/=norm;}else{hx=0;hz=1;}
  const shoulder=CELL*0.8,reach=Math.hypot(halfWidth,halfLength)+shoulder+CELL;
  const n=Math.ceil(reach/CELL),gx=Math.floor((x+WORLD/2)/CELL),gz=Math.floor((z+WORLD/2)/CELL);
  const rim=[];let loose=0,totalWeight=0,changed=false;
  for(let j=-n;j<=n;j++)for(let k=-n;k<=n;k++){
    const cx=gx+k,cz=gz+j;if(cx<0||cz<0||cx>=GRID_N||cz>=GRID_N)continue;
    const ox=(cx+0.5)*CELL-WORLD/2-x,oz=(cz+0.5)*CELL-WORLD/2-z;
    const along=Math.abs(ox*hx+oz*hz),side=Math.abs(ox*hz-oz*hx);
    const distance=round?Math.max(0,Math.hypot(ox,oz)-halfWidth):
      Math.hypot(Math.max(0,side-halfWidth),Math.max(0,along-halfLength));
    if(distance>=shoulder+CELL)continue;
    const i=gridIdx(cx,cz),cap=soilCapacity(i);
    if(cap<=0)continue;
    if(distance<shoulder){
      const target=Math.min(cap,depth)*(1-sstep(0,shoulder,distance));
      const cut=target-deform[i];if(cut<0.001)continue;
      deform[i]=target;loose+=cut*cellHeave[i];changed=true;
      groundChanged(i);slumpSet.add(i);
    }else if(deform[i]<=0.03&&(round||side>halfWidth)){
      const f=1-(distance-shoulder)/CELL;
      rim.push(i,f);totalWeight+=f;
    }
  }
  if(!changed)return;
  for(let k=0;k<rim.length;k+=2)depositSoil(rim[k],loose*rim[k+1]/totalWeight);
  deformVersion++;
}
function carveBowl(x,z,radius,depth){stampSoil(x,z,depth,0,1,radius,radius,true);}
/* ======== soil slumping: rut walls collapse until they reach the soil's angle of repose ======== */
/* [angle in degrees, fraction of the excess moved per 0.1 s]. Wet soil holds a lower slope; mud creeps slowly.
   Only the dug part (deform) relaxes, so natural banks never move. Soil volume is conserved. */
const slumpSet=new Set(); let _slumpAcc=0;
function stepSlump(dt){
  _slumpAcc+=dt; if(_slumpAcc<0.1)return; _slumpAcc=0;
  let n=0;
  for(const a of [...slumpSet]){
    if(++n>6000)break;
    slumpSet.delete(a);
    const ax=a%GRID_N, az=(a-ax)/GRID_N, x=(ax+0.5)*CELL-WORLD/2, z=(az+0.5)*CELL-WORLD/2;
    if(!soilCapacity(a))continue;
    const mat=TERRAINS[zoneAt(x,z)];
    const wet=waterSurfaceAt(x,z)>baseHeight(x,z)-deform[a];
    const limit=Math.tan((mat.repose??35)*(wet?0.6:1)*Math.PI/180)*CELL;
    for(const b of [ax>0?a-1:-1,ax<GRID_N-1?a+1:-1,a-GRID_N,a+GRID_N]){
      if(b<0||b>=GRID_N*GRID_N||soilCapacity(b)<=0)continue;
      const excess=Math.abs(deform[a]-deform[b])-limit; if(excess<0.004)continue;
      const sign=Math.sign(deform[a]-deform[b]), high=sign>0?b:a,low=sign>0?a:b;
      const drop=floodBase[high]-deform[high]-floodBase[low]+deform[low];
      const transfer=Math.min(excess,Math.max(0,drop-limit))*(mat.slump??0.12)*(wet?1.5:1)*0.5;
      const m=Math.min(transfer,Math.max(0,soilCapacity(high)-deform[high]));
      if(m<0.0001)continue;
      deform[high]+=m;deform[low]-=m;
      groundChanged(a); groundChanged(b); slumpSet.add(a); slumpSet.add(b); deformVersion++;
    }
  }
}
/* ======== finite ponds: water flows between terrain cells and keeps its volume ======== */
/* One instance per round puddle; window size follows the puddle radius, so any size works. */
/* Fields: p (puddle def), N (grid side), x0/z0 (world origin of the window), d[] water depth per cell,
   g[] ground height per cell (base minus ruts), cap[] max depth a cell may hold (stops water escaping the
   basin), version (bumps whenever water moved -> WaterBody.refresh), flowing (still settling).
   Methods: reset() refill to waterY inside radius; step(dt) flow; surface(x,z); depthAt(x,z); volume(). */
class Pond{
  constructor(p){
    const half=p.r+4.2, N=Math.max(12,Math.ceil(2*half/CELL));
    const gx0=clamp(Math.round((p.x-half+WORLD/2)/CELL),0,GRID_N-N), gz0=clamp(Math.round((p.z-half+WORLD/2)/CELL),0,GRID_N-N);
    Object.assign(this,{p,N,gx0,gz0,half,rad:Math.max(30,half*1.5),d:new Float32Array(N*N),g:new Float32Array(N*N),base:new Float32Array(N*N),cap:new Float32Array(N*N),
      x0:(gx0+0.5)*CELL-WORLD/2,z0:(gz0+0.5)*CELL-WORLD/2,seen:-1,flowing:0,version:0,acc:0});
    // Flujo firmado por cara, en m²/s por metro de ancho; se acumula durante un paso.
    this.fluxX=new Float32Array(N*N); this.fluxZ=new Float32Array(N*N);
    const inner=p.r*0.84;
    for(let j=0;j<N;j++)for(let i=0;i<N;i++){this.base[j*N+i]=baseHeight(this.x0+i*CELL,this.z0+j*CELL);
      const r=Math.hypot(this.x0+i*CELL-p.x,this.z0+j*CELL-p.z);
      this.cap[j*N+i]=r<=inner?10:0;} // outer cells: set from the real ground in ground()
  }
  ground(){const {N,gx0,gz0,g,base,cap,p}=this;for(let j=0;j<N;j++)for(let i=0;i<N;i++){const k=j*N+i;
      g[k]=base[k]-deform[(gz0+j)*GRID_N+gx0+i];
      if(Math.hypot(this.x0+i*CELL-p.x,this.z0+j*CELL-p.z)>p.r*0.84)cap[k]=Math.max(0,p.waterY-g[k]);}}
  reset(){
    this.ground(); const {N,p,d,g}=this;
    for(let j=0;j<N;j++)for(let i=0;i<N;i++){const k=j*N+i;
      d[k]=Math.hypot(this.x0+i*CELL-p.x,this.z0+j*CELL-p.z)<p.r?Math.max(0,p.waterY-g[k]):0;}
    this.fluxX.fill(0); this.fluxZ.fill(0); this.groundDirty=false;this.acc=0;
    this.seen=deformVersion; this.flowing=0; this.updateEdgeLevel(); this.version++;
  }
  /* move water downhill between two neighbours; what leaves one arrives in the other */
  pair(a,b){
    const d=this.d,g=this.g, diff=g[a]+d[a]-g[b]-d[b];
    if(diff===0)return 0;
    const cap=this.cap;
    // outward flow stops at the cell's capacity; flowing back is always allowed
    const q=clamp(diff*0.22,-Math.min(d[b]*0.25,Math.max(0,cap[a]-d[a])),Math.min(d[a]*0.25,Math.max(0,cap[b]-d[b])));
    d[a]-=q; d[b]+=q;
    const face=b===a+1?this.fluxX:this.fluxZ;
    face[a]+=q*CELL*60; return Math.abs(q);
  }
  step(dt){
    if(this.groundDirty){this.groundDirty=false;this.seen=deformVersion;this.ground();this.flowing=1;}
    if(!this.flowing)return;
    this.acc=Math.min(this.acc+dt,0.1);
    const N=this.N; let moved=0, ran=false;
    while(this.acc>=1/60){
      this.acc-=1/60; ran=true; moved=0; this.fluxX.fill(0); this.fluxZ.fill(0);
      for(let it=0;it<3;it++){
        const rev=it&1;
        for(let m=0;m<N*N;m++){const k=rev?N*N-1-m:m, i=k%N;
          if(i<N-1)moved=Math.max(moved,this.pair(k,k+1));
          if(k<N*(N-1))moved=Math.max(moved,this.pair(k,k+N));}
      }
    }
    if(ran){this.updateEdgeLevel();this.version++; if(moved<2e-5){this.flowing=0;this.fluxX.fill(0);this.fluxZ.fill(0);}}
  }
  updateEdgeLevel(){
    // Referencia conservadora sólo para los vértices secos del dibujo.
    let level=this.p.waterY;
    for(let k=0;k<this.d.length;k++)if(this.d[k]>0.004)level=Math.min(level,this.g[k]+this.d[k]);
    this.dryEdgeLevel=level;
  }
  volume(){return this.d.reduce((a,v)=>a+v,0)*CELL*CELL;}
  /* surface height of the pond at a point (-Infinity where it is dry) */
  surface(x,z){
    const {N,d,g}=this, fx=(x-this.x0)/CELL, fz=(z-this.z0)/CELL;
    if(fx<0||fz<0||fx>N-1||fz>N-1)return -Infinity;
    const i=Math.min(N-2,Math.floor(fx)), j=Math.min(N-2,Math.floor(fz)), tx=fx-i, tz=fz-j;
    let sum=0,w=0,dep=0;
    const base=j*N+i;
    // Misma interpolación en orden de filas, sin arreglos temporales por consulta.
    for(let corner=0;corner<4;corner++){
      const right=corner&1,bottom=corner>>1;
      const k=base+bottom*N+right,f=(right?tx:1-tx)*(bottom?tz:1-tz);
      dep+=d[k]*f;
      if(d[k]>0.004){sum+=(g[k]+d[k])*(f+1e-3);w+=f+1e-3;}
    }
    // no real water at this very point (only a wet neighbour nearby): no surface, so ruts beside the pond don't show a ghost film
    return w&&dep>0.006?sum/w:-Infinity;
  }
  /* real water depth at a point (bilinear), 0 outside the grid — continuous, so edges fade instead of popping */
  depthAt(x,z){
    const {N,d}=this, fx=(x-this.x0)/CELL, fz=(z-this.z0)/CELL;
    if(fx<0||fz<0||fx>N-1||fz>N-1)return 0;
    const i=Math.min(N-2,Math.floor(fx)), j=Math.min(N-2,Math.floor(fz)), tx=fx-i, tz=fz-j;
    return d[j*N+i]*(1-tx)*(1-tz)+d[j*N+i+1]*tx*(1-tz)+d[j*N+i+N]*(1-tx)*tz+d[j*N+i+N+1]*tx*tz;
  }
}
for(const p of PUDDLES)if(!p.slurry)PONDS.push(new Pond(p));
/* ======== river flooding: water follows ANY dug terrain connected to it ======== */
/* Works only with heights (base - deform), never with terrain type. A dry cell floods when it is lower than
   the water level and touches a wet cell; it dries if soil is heaped above the level. Rivers are an
   unlimited source (ponds keep their own finite volume). */
const flood=new Float32Array(GRID_N*GRID_N).fill(-1e9); // water level per cell, -1e9 = dry
const floodBase=new Float32Array(GRID_N*GRID_N), floodSeed=new Uint8Array(GRID_N*GRID_N);
for(let i=0;i<GRID_N*GRID_N;i++)floodBase[i]=baseHeight((i%GRID_N+0.5)*CELL-WORLD/2,(Math.floor(i/GRID_N)+0.5)*CELL-WORLD/2);
let riverGroundDirty=false;
let floodList=[], floodSeen=-1, floodPending=false, floodAcc=0, floodVersion=0;
/* advance the front; each new cell takes distance/speed seconds, speed ~ 0.35*sqrt(g*depth) (shallow water,
   with rough-bed losses). dt=Infinity fills instantly. Returns true while water can still move. */
const floodProg=new Float32Array(GRID_N*GRID_N);
// Corriente transitoria en la cara por la que entra el agua del río al surco.
const floodCurrent=new Map(), floodProgressCells=new Set();
const riverTiles=new Set(),riverTileSize=8;
function markRiverTile(k){
  const gx=k%GRID_N,gz=Math.floor(k/GRID_N);
  const z=(gz+0.5)*CELL-WORLD/2;
  if(RIVERS.some(r=>z>=r.z0-3.2-CELL&&z<=r.z1+3.2+CELL))
    riverTiles.add(Math.floor(gz/riverTileSize)*GRID_N+Math.floor(gx/riverTileSize));
}
const FLOW_FACES=[[-1,0],[1,0],[0,-1],[0,1]];
const suppliedCells=new Uint8Array(flood.length), supplyQueue=new Int32Array(flood.length);
function riverSupply(){
  suppliedCells.fill(0);
  let head=0,tail=0;
  for(const k of floodList)if(floodSeed[k]&&floodBase[k]-deform[k]<flood[k]){
    suppliedCells[k]=1;supplyQueue[tail++]=k;
  }
  while(head<tail){
    const c=supplyQueue[head++],gx=c%GRID_N,gz=Math.floor(c/GRID_N);
    for(const [dx,dz] of FLOW_FACES){
      const x=gx+dx,z=gz+dz,k=z*GRID_N+x;
      if(x<0||z<0||x>=GRID_N||z>=GRID_N||suppliedCells[k])continue;
      // No transmitir una carga mayor que la de la masa que alimenta la celda.
      if(flood[k]>-1e8&&flood[k]<=flood[c]+1e-6&&floodBase[k]-deform[k]<flood[k]){
        suppliedCells[k]=1;supplyQueue[tail++]=k;
      }
    }
  }
  return suppliedCells;
}
// Se reconstruye la conectividad al editar el relieve. Mientras sólo avanza
// el frente, cada celda nueva ya conoce su conexión a través de su donante.
function floodRing(dt=Infinity,recheck=true){
  const next=[], added=[], cand=new Map(); let dried=false;
  // Sólo una cara sumergida transmite agua. Dos celdas que se tocan
  // por una esquina no forman un paso hidráulico a través de un dique.
  const supplied=recheck?riverSupply():suppliedCells;
  for(const c of floodList){
    const level=flood[c];
    if(floodBase[c]-deform[c]>=level){
      if(floodSeed[c])next.push(c);
      else{markHistory(4,c);flood[c]=-1e9;markRiverTile(c);dried=true;}
      continue;
    }
    next.push(c);
    if(!supplied[c])continue; // Una poza aislada conserva el agua que ya tenía.
    const gx=c%GRID_N, gz=(c-gx)/GRID_N;
    for(const [dx,dz] of FLOW_FACES){
      const x=gx+dx, z=gz+dz; if(x<0||z<0||x>=GRID_N||z>=GRID_N)continue;
      const k=z*GRID_N+x;
      const h=level-(floodBase[k]-deform[k]);
      if(flood[k]<-1e8&&h>0.006){
        const rate=0.35*Math.sqrt(9.81*h)/(CELL*Math.hypot(dx,dz)), o=cand.get(k);
        if(!o||rate>o[0])cand.set(k,[rate,level,c,dx,dz]);
      }
    }
  }
  for(const k of floodProgressCells)if(!cand.has(k)){floodProg[k]=0;floodProgressCells.delete(k);}
  cand.forEach(([rate,level,from,dx,dz],k)=>{
    if(Number.isFinite(dt)){
      const v=rate*CELL, flow=[dx*v,dz*v];
      floodCurrent.set(from,flow); floodCurrent.set(k,flow.slice()); floodProgressCells.add(k);
    }
    floodProg[k]+=rate*dt; if(floodProg[k]>=1){floodProg[k]=0;floodProgressCells.delete(k);added.push(k,level);}});
  for(let n=0;n<added.length;n+=2){const k=added[n]; if(flood[k]<-1e8){markHistory(4,k);flood[k]=added[n+1];next.push(k);supplied[k]=1;markRiverTile(k);}}
  floodList=next;
  return dried||cand.size>0;
}
function floodReset(){
  riverGroundDirty=false;floodCurrent.clear();floodProgressCells.clear();
  markWholeLayer(4);markWholeLayer(5);flood.fill(-1e9); floodSeed.fill(0); floodProg.fill(0); floodList=[];
  for(const R of RIVERS)for(let i=0;i<GRID_N*GRID_N;i++){
    const z=(Math.floor(i/GRID_N)+0.5)*CELL-WORLD/2;
    if(z>R.z0&&z<R.z1&&floodBase[i]<R.waterY&&!floodSeed[i]){flood[i]=R.waterY;floodSeed[i]=1;floodList.push(i);}
  }
  riverSupply();while(floodRing(Infinity,false));riverTiles.clear(); // natural low ground next to the river starts already filled
  floodSeen=deformVersion; floodPending=false; floodVersion++;
}
function floodSurface(x,z){
  if(Math.abs(x)>=WORLD/2||Math.abs(z)>=WORLD/2)return -Infinity;
  const k=cellAt(x,z),level=flood[k];
  return level>floodBase[k]-deform[k]?level:-Infinity;
}
floodReset();
function groundHeight(x,z){return baseHeight(x,z)-deformAt(x,z);}
function groundNormal(x,z){
  const e=0.55;
  const hl=groundHeight(x-e,z),hr=groundHeight(x+e,z),hd=groundHeight(x,z-e),hu=groundHeight(x,z+e);
  const n=V3(hl-hr,2*e,hd-hu); n.normalize(); return n;
}
/* Full terrain sample for a wheel */
function soilMaterialAt(x,z){
  const zone=zoneAt(x,z);
  const t=Object.assign({},TERRAINS[zone]); t.zone=zone;
  // Wet-mud softening halo around any water (moisture wicks into mud/dirt/sand)
  if(!t.wicking)return t;
  const dw=distToWater(x,z,6);
  const moist=1-sstep(0.5,6.0,dw);
  if(moist>0&&!onJumpRamp(x,z)){
    t.mu=lerp(t.mu,t.mu*0.66,moist);
    t.bearing=lerp(t.bearing,t.bearing*0.55,moist);
    t.crr=lerp(t.crr,t.crr*1.35,moist);
    t.deform=lerp(t.deform,Math.max(t.deform,0.5),moist*0.7);
    t.moist=moist;
    if((zone==='mud'||zone==='mudShallow'||zone==='mudDeep')&&moist>0.45){t.spray=TERRAINS.wetmud.spray;t.name='BARRO HÚMEDO';t.sub='μ '+t.mu.toFixed(2)+' · saturado de agua, muy resbaloso';}
  }
  return t;
}
function sampleTerrain(x,z,height=groundHeight(x,z)){
  const t=soilMaterialAt(x,z);
  t.height=height;
  t.waterY=waterSurfaceAt(x,z,height);
  t.waterDepth=Math.max(0,t.waterY-t.height);
  return t;
}
/* Bekker sinkage: z = (p / k)^(1/n), p = ground pressure (kPa-ish scaled) */
function bekkerSink(pressureKpa,t,tireWidth){
  if(!Number.isFinite(soilStrength(t)))return 0;
  const k=t.bearing*(0.55+0.45*(tireWidth/0.30));
  return Math.pow(Math.max(0,pressureKpa)/k,1/t.n);
}

