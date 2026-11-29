# CHANGELOG — Mud Vehicle Physics Demo

Registro de cambios del proyecto, una entrada por ronda, en orden inverso
(lo más reciente primero). Cada entrada: fecha, qué cambió, números y
constantes clave, y estado de verificación. El detalle completo de cada
ronda vive en `TODO.md` (sección «Hecho»); aquí va el resumen legible.

Reglas vigentes del proyecto (no regresan):
- `vehicle-dynamics.js` byte-idéntico, no se toca. **Excepción única
  2026-11-28:** Guille decidió explícitamente portar TODO de la 9.5.11,
  incluido el VD; la regla se rompió por decisión suya (ver entrada
  «Fusión 9.5.11» de hoy). La regla sigue vigente para rondas futuras.
- Cero fetch externo: todo como archivos reales bajo `assets/` (texturas por
  `texLoad` vía fetch/blob, nunca `TextureLoader`/`<img>`).
- No intentar la captura automática (siempre agota el timeout de 15 s);
  verificar por probe en vivo + lectura de código; la prueba de Guille en
  su teléfono decide.
- La copia BASE descargable se regenera solo cuando Guille lo pide.
- Física general y emergente, nada hardcodeado por par; el sol y el suelo
  mandan; un solo pipeline de luz.

## 2026-11-29

### Copia BASE regenerada a v114 (~14:23–14:33; pedido de Guille «Genera el html»)
- Solo la copia descargable (`assets/mud-vehicle-physics-demo-BASE-un-solo-archivo.html`), desde los módulos vivos v114 (fusión 10.5.0 v112 + texturas F1 v113 + ley de carteles v114), con la copia v110 como plantilla. Segundo pedido: Guille había aprobado la regeneración a las 12:03 y la detuvo a las 12:04; la pidió de nuevo a las 14:23.
- Reemplazados inline por el código vivo los módulos que cambiaron desde la v110 (03, 04, 05, 06, 07, 08, 11, 14, 15 y la cabecera de 01); los 14 módulos sin recorte byte-idénticos al vivo. En 06 los recortes «VERSIÓN BASE» portados sobre el código nuevo (diff en 4 hunks con los 5 recortes); 04 difiere del vivo solo en sus 4 recortes. Entran: ley de carteles 110 (anchorImpulse:110, releaseImpactAnchors — presente, sin recortar), código v113 de Laguna (lagAsphMat/lagGrassMat, pianos 3D) con el GLB del piano no incrustado y su construcción omitida sin errores, y optimizaciones v112 (markBufferRange, waveSnapshot, dvrSnapBodies, floodVersion, DMG_MESHES_PER_FRAME=2).
- Cabecera actualizada con v112, v113 y v114; los 21 comentarios «VERSIÓN BASE» intactos. EMBED_B64 con solo los 5 GLB reales, sha256 verificados byte a byte. recordedSfx vacío, sin MODEL_GZIP, cero archivos externos.
- Tamaño nuevo: 3 265 405 bytes (antes 3 239 862) → la etiqueta del menú ☰ cambió de «3,2 MB» a «3,3 MB»: único cambio en el juego en vivo; ningún JS/CSS/asset vivo se tocó (md5 verificados antes y después).
- Verificado: node --check en los 19 bloques script reales, OK; marcadores completos (OVAL, LAG, lagLine, updateWorldChunks, buildLagChunk, buildOvalSector, 'laguna', 'recta', sitLaguna, sitOval, sitRunway, driverMap, BODY_LIM, DMG_MESHES_PER_FRAME, dvrSnapBodies, floodVersion, anchorImpulse:110, releaseImpactAnchors, lagAsphMat, lagGrassMat, markBufferRange; ausentes markRutRange, MODEL_GZIP, anchorImpulse:45). Sonda HTTP local 200 en index.html, copia y módulos. La auditoría automática quedó FAILED solo por el timeout crónico de captura (15 s, desktop y móvil), no una regresión: verificada por código, la prueba en su teléfono decide.

### Restauración de la ley de anclaje de carteles a la 10-restaurada (~10:31–11:00; v114)
- Decisión de Guille tras el análisis de la 10-integral: vuelve la ley 110 del archivo aportado. Portados verbatim desde su 06-damage.js solo los 5 hunks de la región de anclaje: `releaseImpactAnchors()` + `isAnchoredBody()`, cargas de flexión pura en `resolveAnchors`, desgaste por sobrecarga (`overload=clamp(m/(dt*yieldMoment*18)-1,0,3)`, `anchorWear=clamp(wear+dt*(overload||-2),0,1)`, arranque solo a wear=1, sin transferencia de impulso), llamada en solveWorld tras `tyreSideContacts()`, y `anchorImpulse:110` en carteles (12 en banderas).
- Cambio de comportamiento deliberado, no corrección: con la ley 110 el cartel resiste impactos a baja velocidad y empuje leve. Medido en arnés Node con módulos reales (rammer 1500 kg tipo coche, golpe al poste): ley 110 no arranca a 5 m/s (vn0 4,62) en 3 s, arranca al primer contacto a 7/9/15/25 m/s (umbral ~5–7 m/s, ~18–25 km/h); empuje sostenido a velocidad constante arranca por desgaste a los ~80 pasos (0,33 s, tasa máxima por clamp de overload=3); ley 45 de control arranca al primer contacto a 5/7/9/15/25 m/s y al primer contacto en empuje a 2 y 3,5 m/s. Un rammer alto (1,6 m) que pega en el tablero arranca con cualquier ley a 5 m/s: la geometría del golpe decide.
- Sin tocar: ningún otro módulo, VD byte-idéntico, #44771 fuera, BASE no regenerada (sigue en v110).
- Verificado: node --check OK, md5 del 06 instalado = 5d9cb1bea61377ec7e7b6c921351675a (idéntico al aportado), sonda en vivo nav 200 sin errores de consola, HUD tex 21/21; captura de escritorio FAILED por el timeout crónico. Confirmación en el teléfono de Guille: chocar un cartel a velocidad normal — debe resistir y necesitar golpe fuerte o empuje sostenido.

### Fusión 10-integral: analizada, sin portar nada (~10:21–11:00)
- Guille subió `Mud_Vehicle_Physics_Demo__10__-_integral_0_s2nr.html` (6 543 455 bytes) y pidió analizarla e integrarla. Decodificados los 17 módulos base64 y comparados por md5 contra el vivo v113: 12 byte-idénticos (three r186, 02, 03, 05, 07, VD ea58c462, 09, 10-audio limpio 28f5c936, 11, 12, 13, 14, 15), CSS idéntico y la BASE embebida idéntica a la viva v110 (md5 d8bf7c54).
- Las únicas 4 diferencias no son mejoras: 01/04/08 del archivo son la versión previa a la v113 (sin texturas de Laguna, lagAsphMat/lagGrassMat, pianos 3D ni fix de accesores normalizados) y 06 es el vivo con SOLO la ley de anclaje revertida a la 8.6.0 (`releaseImpactAnchors` + `anchorImpulse:110` en carteles, 12 en banderas), la misma que Guille reportó rota el 28-11 (carteles que necesitan >50 km/h o ~4 s de empuje) y que se restauró (45, desgaste por momento flector con transferencia de impulso al arrancar, verificada en simulación a 5/9/15 m/s). El archivo trae su propio contrato («CONTRATO INTERNO DEL MOTOR | revision 10-restaurada»: «Fuente de comportamiento de anclajes: version 8 (2)») y dos suites QA que afirman la 110 como contrato P01 — pero la propia base del otro agente (la BASE v110 embebida) trae la ley restaurada (45, sin `releaseImpactAnchors`), así que el cambio fue activo, no heredado.
- Decisión: no se portó nada; el vivo v113 queda intacto (md5 verificados antes y después, sin cambios). Sin trampa #44771 en este archivo (10-audio byte-idéntico al limpio, `recordedSfx={}`). node --check OK en los 17 módulos del archivo. Si Guille quiere la ley 110 de vuelta, que lo diga él: es un cambio de comportamiento, no una optimización. BASE no regenerada (sigue en v110).

### Texturas F1 + pianos 3D en Laguna Seca (~08:03–08:46; v113)
- La combinación elegida por Guille: Asphalt Track + Grass Ground + pianos 3D. Solo Laguna Seca (x 5920–8480); óvalo y recta de velocidad quedan en cemento.
- Texturas Poly Haven CC0, 1k JPG difuso + normal, como archivos reales en `assets/textures/` vía texLoad: Asphalt Track (Dimitrios Savva; diff 858 925 B, normal 832 851 B) y Grass Ground (Charlotte Baglioni; diff 876 584 B, normal 1 310 516 B). +3,78 MB. Contador tex: 17/17 → 21/21 al arrancar (23 en total con las 2 fotos perezosas).
- Pianos 3D reales: «Straight red-white kerb» de 3DAssets.dev (CC0, 108 tris, 4 × 0,138 × 0,65 m), `assets/models/kerb_straight.glb` (4 956 B). Reemplazan las bandas pintadas (6–7,25 m). La pieza de curva del pack no se instaló (su radio ~3 m no encaja en ninguna curva de Laguna, radio mínimo 8,6 m).
- Presupuesto de samplers resuelto sin tocar terrMat (sigue 14/16): Laguna usa dos `MeshStandardMaterial` dedicados (`lagAsphMat`/`lagGrassMat`); nacen con el color plano de siempre y la foto se asigna al llegar. `buildLagChunk` devuelve 3 mallas: laderas (pasto, UV cada 2,5 m), pista (asfalto solo en la banda [-5,83, 5,83], tile 8 m), detalles (líneas, grava, cama oscura del piano, línea de salida).
- Pianos: 3 `InstancedMesh` globales, ~1 900 instancias, 3 draw calls. Longitud adaptada a la curvatura (R/12, 0,8–4 m) y a la cota (flecha vertical ≤8 mm; el Corkscrew cae ~1 m por segmento). Extremos compartidos exactos entre piezas vecinas: sin huecos ni en la horquilla. Alto del piano = bache lagCurb (0,065 m): la física no cambia.
- 08-vehicles.js: `_accessorArray` respeta el flag `normalized` de glTF (necesario: el GLB del piano usa SHORT normalizado). Ningún GLB de vehículo usa normalizados: comportamiento idéntico para los 5.
- Sin tocar: vehicle-dynamics.js byte-idéntico, #44771 fuera (`recordedSfx={}`), BASE no regenerada (vuelve a quedar desactualizada).
- Verificado: node --check en los 3 módulos; arnés Node con el 03-terrain.js real (1 903 instancias, error máximo de la parte superior del piano 0,008 m, hueco entre piezas 0,00000 m); md5 de los 5 binarios y 4 archivos verificados antes y después de instalar; auditoría con contenido y seguridad limpios y captura móvil corriendo (tex 21/21). Escritorio FAILED solo por el timeout crónico de captura (carga ~30,5 s vs 15 s). La confirmación visual queda en el teléfono de Guille: manejar Laguna con el F1.

### Fusión 10.5.0: optimizaciones portadas del archivo de Guille (~01:20–01:47)
- Guille subió `Mud_Vehicle_Physics_Demo__10___5__0_w8fx.html` (6,5 MB) y decidió portar todo lo distinto, sin omitir nada en conflicto — mismo nivel de autorización que el «Porta todo, incluido el VD» de la 9.5.11. Pase de optimización puro, sin cambio de comportamiento: 8 módulos portados verbatim por md5.
- 03-terrain: consultas de agua/terreno con early-outs y cachés (lagSegments, lagPatch, `sampleTerrain(x,z,height)` sin arreglos temporales).
- 04-scene: filas de carretera de Laguna cacheadas en Float64 (mismos vértices); `markRutRange` pasa a llamarse `markBufferRange` (mismo cuerpo, ahora compartido con 05/07); caché `waveSnapshot` y `shoreSettled` en el agua; `upload(force,onlyDirty)` con la misma matemática.
- 05-vehicle-visual: malla de inundación con sello Uint8Array en vez de `Set` por pasada y subida parcial de buffers.
- 06-damage: `damageNormals()` (normales planas con redondeo Float32, fallback a `computeVertexNormals`); planos del casco sin clones; `sampleBody` prealocado; dedup de rayones por rejilla; `subdivide()` reescrito sin asignaciones.
- 07-particles: partículas y humo con `drawRange` de ranuras activas y subidas parciales; los pasos iteran solo el rango activo.
- 11-physics: cada rueda recibe `base-rut` ya calculado en su muestra de terreno.
- 15-time: snapshots del DVR sobre `drawRange` (partículas/humo), caché de olas y flujos por `WeakMap`, `replayWaterDelta` (salta reconstruir río/charcos sin cambios), restauración de efectos en un solo paso.
- 14-main: `savePrev()`/`saveBodyPoses()` solo antes del último paso físico del cuadro (mismo estado previo final).
- Conflictos: ninguno. El archivo conserva todo lo vivo (carteles con `anchorImpulse` 45, `BODY_LIM`, `DMG_MESHES_PER_FRAME=2`, sharing del DVR, ley de neumáticos, óvalo/Laguna, hot-swap, pantalla completa). El VD aportado era byte-idéntico al vivo, no se tocó. El respaldo #44771 no venía en este archivo (`recordedSfx={}` intacto). La BASE no se regeneró y vuelve a quedar desactualizada.
- Verificado: node --check en los 8 módulos; md5 instalados idénticos a los decodificados; marcadores confirmados en el instalado. Carga en vivo no verificada: la auditoría quedó FAILED solo por el timeout crónico de captura (goto 15 s, carga medida ~32 s). La ganancia de FPS es inferencia por mecanismo hasta que Guille la pruebe en su teléfono.

### Copia BASE regenerada a v110 (~00:00; pedido de Guille 2026-11-28 23:57)
- Solo la copia descargable (`assets/mud-vehicle-physics-demo-BASE-un-solo-archivo.html`), desde los módulos vivos v110 (fusión 9.5.11 + ronda de 5 pedidos + ronda de rendimiento), con la copia anterior como plantilla. El vivo no se tocó: ni index.html, ni los 16 módulos, ni assets.
- Reemplazados inline por el código vivo actual: 06, 09, 11, 13, 15 (md5 verificados antes de instalar: 018cda56, 51dd568f, 8e2fa470, 28e26e32, 20229ee9). Todos los demás módulos, three.js r186, el CSS y el markup quedaron byte-idénticos a la copia anterior y al vivo (verificado bloque a bloque).
- Módulo 06: los 5 hunks de recorte «VERSIÓN BASE» (fotos de vano motor y bajos por materiales planos, patchBodyDirt no-op, piedra sin inyección de shader ni texturas) portados sobre el código vivo nuevo; el diff copia↔vivo son solo esos cortes. Entran con el vivo: clamp de cuerpos BODY_LIM_X=8680 / BODY_LIM_Z=820 (el clamp ±87 ya no existe en la copia), el tope de 16 bloques a x=2146 con bordillos, y DMG_MESHES_PER_FRAME=2. Módulo 04 recortado conservado tal cual (vivo sin cambios, md5 cfa42eba; difiere del vivo solo en sus 4 cortes).
- Cabecera de la copia actualizada: documenta la ronda de 5 pedidos (v109) y la de rendimiento (v110) además de la 9.5.11; los 21 comentarios «VERSIÓN BASE» se conservan.
- EMBED_B64 con solo los 5 GLB reales, sha256 verificados byte a byte (rally 25baa2ae, SUV 0a044b40, pickup 910ee4e5, F1 a2fa1d67, miniván 68a16799). recordedSfx vacío, sin MODEL_GZIP, sin payloads de texturas ni audios, cero archivos externos.
- Tamaño nuevo: 3 239 862 bytes (antes 3 225 866) → sigue siendo «3,2 MB» con un decimal: la etiqueta del menú ☰ no se tocó.
- Verificado: node --check en los 34 bloques script reales, OK; módulos sin recorte byte-idénticos al vivo; marcadores completos (OVAL, LAG, lagLine, updateWorldChunks, buildLagChunk, buildOvalSector, 'laguna', 'recta', sitLaguna, sitOval, sitRunway, driverMap, BODY_LIM, DMG_MESHES_PER_FRAME, dvrSnapBodies, floodVersion). Sonda en vivo de la copia no corrida: la sesión probe estaba cerrada y abrirla exige la captura automática prohibida por Guille (timeout crónico); verificada por código, la prueba en su teléfono decide.

## 2026-11-28

### Ronda de rendimiento: FPS en la recta y en el impacto contra el tope (~23:10–23:50)
- Guille: pierde FPS de a momentos al avanzar por la recta, y al impactar contra el tope. Medido con arnés Node sobre los módulos reales vivos y el bucle animate() real.
- Descartados: streaming (chunks 6→10→6, mallas ~300, tris 152k→126k; 21 builds, 2,02 ms c/u), física/DVR planos con la distancia (frame medio 89→74 ms en la VM), minimapa, ráfaga DVR (lastContactDetail queda en −Infinity en choques de muro: el muro va por la vía estática, no por la lista de contactos).
- Causa A (recta): el DVR retenía ~95 KB/captura (94 682 B medidos; 30/s ≈ 2,8 MB/s; ~255 MB en la ventana de 90 s). Heap 24,6→151 MB en una pasada; los picos (154–202 ms vs ~75 ms) coincidieron con caídas de heap de 50 MB (GC mayor). Control sin DVR: heap plano, sin picos.
- Causa B (tope): updateDamageMesh reconstruía todo el casco en un cuadro: 98,86 ms + 71,71 ms en dos rebuilds, cuadros de 452,7 ms y 400,3 ms.
- Arreglo 15-time.js: snapshots compartidos por referencia (dvrSnapBodies con WeakMap, dvrSnapWakes, floodList solo si cambia floodVersion). Retenido esperado ~35–40 KB/captura (~100 MB en la ventana).
- Arreglo 06-damage.js: rebuild de chapa limitado a 2 mallas por cuadro (DMG_MESHES_PER_FRAME=2, cola _dmgQueue, _drawnDents solo al vaciarse); displayCrush cubre la transición.
- Sin tocar: vehicle-dynamics.js (12 859 B), #44771 fuera (recordedSfx={}), BASE no regenerada (3 225 866 B).
- Verificado: node --check en los dos módulos; inspección independiente confirmó los cambios verbatim en fuente y VD/BASE intactos; auditoría console_errors=[], captura móvil corriendo (tex 17/17). Escritorio FAILED solo por el timeout crónico de captura. Sin medición antes/después de FPS en dispositivo real: la ganancia es inferencia por mecanismo; la confirmación queda en el teléfono de Guille. Guille pidió regenerar la BASE a las 23:33, pendiente hasta terminar esta ronda — ya puede hacerse cuando él confirme.

### Re-diagnóstico «situaciones siguen sin funcionar en todos los mapas» (~21:00)
- Guille reportó que las situaciones siguen sin funcionar fuera del origen tras la ronda de 5 pedidos. Verificado primero: el vivo es v109 y la ronda SÍ está publicada (BODY_LIM_X/Z=LAG+200, barrera, límites por región, hot-swap, fsRelayout).
- Re-diagnóstico desde cero con arnés Node sobre los módulos reales vivos: matriz 5 mapas × 12 situaciones = 60/60 OK, 0 errores; teletransportes a Laguna/óvalo/recta correctos; rocas, lluvia, vuelco, caída, motor muerto, rueda, impacto lateral y cartel funcionan en los 5 mapas. Pruebas enfocadas: la caída daña los 4 amortiguadores 100→0 igual en origen y Laguna; el DVR no borra rocas spawneadas (720 capturas, sin error).
- No se encontró ningún mecanismo restante en el vivo que rompa las situaciones fuera del origen (clamp ±87 eliminado salvo un comentario; terreno, DVR, streaming y bucle principal revisados). No se tocó código: sin causa raíz verificada no hay parche que aplicar.
- Hallazgo: la copia BASE descargable conserva el clamp viejo (±87, sin BODY_LIM) — si la prueba fue ahí, el fallo es exactamente el reportado. La otra candidata es la caché del teléfono (v109 salió ~1 h antes de la prueba; ya ocurrió el 2026-11-26). BASE no regenerada (solo cuando Guille lo pida). Pendiente: que Guille confirme si probó el vivo desde la tarjeta o la copia descargada, y recarga dura en el teléfono.

### Ronda de 5 pedidos: barrera, bordes, hot-swap, pantalla completa, situaciones (~19:00–19:47)
- (1) Barrera visible al final de la recta: 16 bloques de hormigón a x=2146 (z −67..+67, 2 m de alto, foto de cemento) en el registro general `walls`; carteles «FIN DE PISTA» en (2100, ±58), banderines naranja en (2140, ±60) y bordillos bajos a ambos lados del corredor (x 90→2170, z=±66,5, hundidos 0,15 m).
- (2) Bordes sin teletransporte: causa raíz verificada en harness — maxZ escalón 88→57 (snap lateral 23 m en z=80), maxX solo por puerta (teletransporte x=1000→88 en el arcén z=60, frente destruido) y resetCar por x>2180/|z|>80. Límites por región (puerta o corredor hasta x=2171 detrás de la barrera; z=67 en corredor); resetCar solo envolvente del mundo entero. Óvalo/Laguna sin tocar.
- (3) Situaciones en todas partes: causa raíz — solveWorld clampaba todos los cuerpos a ±87 (roca en x=1000 estaba en x=87 a los 0,06 s). Clamp de cuerpos ahora a la envolvente del mundo (LAG+200: 8680/820).
- (4) Hot-swap: nueva swapVehicleState() (solo estado propio del vehículo nuevo, sin tocar pose/velocidad, sin resetCar/resetCones/clearDebris); handler selVehicle validado con rebuildVehicleMeshFor + bifurcación dvrPlayLive si no está en vivo; DVR guarda specKey por captura, descarta historia solo en cambio de neumático, y dvrApplyDiscrete reconstruye la malla del vehículo grabado.
- (5) Pantalla completa: applyOrientation(force) + fsRelayout en fullscreenchange (relayout forzado al entrar/salir, re-ejecuciones a 120/450 ms, unlock al salir) y lock a landscape best-effort al entrar.
- Verificado: node --check en los 5 módulos tocados; VD intacto (12 859 B); #44771 no reintroducido; contenido confirmó 1 y 2(a); inspección independiente confirmó 2(b), 3, 4 y 5 en fuente. Sin verificación runtime (auditoría falló por timeout crónico de 15 s; probe nav 200, cero errores, HUD vivo, tex 17/17). Queda por probar en el teléfono de Guille: choque contra la barrera, arcén sin teletransporte, hot-swap en marcha, situaciones fuera del origen, pantalla completa. BASE descargable desactualizada de nuevo. Nota menor: comentario de 03-terrain.js sobre el borde (x=848/|z|=57) quedó desactualizado (real: 2171/67 en corredor).

### Reporte «circuitos olvidados»: la BASE era la única sin la 9.5.11
- Guille (18:06): «Revisa bien has olvidado los circuitos y partes de mapas nuevas». Diagnóstico: el vivo v107 está completo — md5 de los 11 módulos, markup idéntico, terreno y streaming verificados en Node con los módulos reales (Laguna 43 chunks, óvalo 16 328 vértices, 0 NaN; teletransportes válidos), probe nav 200 sin errores. La copia BASE (3 195 964 bytes) tenía 0 marcadores de la 9.5.11.
- Arreglo: BASE regenerada desde los módulos vivos, 3 225 866 bytes; etiqueta «3,2 MB» ya correcta, vivo sin tocar. 35 bloques script node --check OK; 13 módulos byte a byte; 04/06 solo los cortes previstos; 5 GLB sha256-verificados; marcadores 9.5.11 presentes; recordedSfx vacío, sin MODEL_GZIP. Contenido y seguridad limpios.
- Verificación de carga FAILED solo por el timeout crónico de captura (15 s): el vivo está byte a byte igual a v107 y el asset descargable no se carga al arrancar. Queda por probar en el teléfono de Guille: la copia descargada con los circuitos y los botones de Situaciones en el vivo.
- Nota: los circuitos son islas solo por teletransporte (muro en x=2148; óvalo 3040–3880; Laguna 5920–8480). Diseño del archivo aportado; una conexión conducible sería trabajo nuevo.

### Fusión 9.5.11 — TODO portado, incluido el VD (decisión de Guille)
- Guille decidió «Porta todo, incluido el VD»: se rompe la regla de no
  tocar `vehicle-dynamics.js` por decisión explícita suya del
  2026-11-28. 11 módulos instalados desde los decodificados del archivo
  aportado, cada uno verificado por md5 antes y después de instalar:
  03-terrain `20e0905f`, 04-scene `cfa42eba`, 06-damage `2e2271e2`,
  vehicle-dynamics `ea58c462`, 08-vehicles `6a4d740a`,
  09-physics-state `8d900063`, 11-physics `0d6c5dbb`, 12-input
  `e027466e`, 13-ui `33b87d53` (+ parche de integración, ver abajo),
  14-main `07985673`.
- VD: nueva ley de neumáticos — Magic Formula por dirección
  (longitudinal = sign(nx)·mf(|nx|), lateral = sign(ny)·mf(|ny|)),
  resultante capada con scale = mu·Fz / max(1, demand). Un solo hunk.
- Terreno/escena: óvalo peraltado (x 3040–3880, peralte 6°), circuito
  estilo Laguna Seca (x 5920–8480, contorno de Will Pittenger CC BY-SA
  3.0), recta extendida (APRON.x1 850→2150); streaming de sectores
  (`updateWorldChunks`, máx. 3 builds/cuadro, sectores «laguna» 96 m y
  «recta» 192 m), bloques de terreno perezosos.
- Física/vehículos: caja de cambios declarativa (F1: 8 marchas, ratios
  [0,5.8,4.3,3.45,2.88,2.48,2.18,1.96,1.80], final 3.35, shift 0,11 s,
  sin lowRange), downforce por `liftArea` (F1: 1,7), treadGrip por
  deformabilidad del suelo, límites del mundo extendidos a óvalo y
  Laguna Seca; helpers `ratios()`/`topGear()`/`shiftTime()`.
- UI: cámara en primera persona (camMode 3) con minimapa del conductor
  (`updateDriverMap`, caché por zona), botones de Situaciones para
  Laguna Seca, óvalo y recta de 2 km. Parche de integración propio (no
  viene en el aportado): en `updateCamBtn` el texto es
  `'Cámara: '+(CAMNAMES[camMode]||'conductor')+' (C)'` — CAMNAMES tiene
  solo 3 entradas y el modo conductor es el 3; sin esto el botón diría
  «undefined». Es la única línea en que el 13-ui instalado difiere del
  aportado.
- Audio: se instaló la versión LIMPIA de 10-audio (`28f5c936`), no la
  aportada: el respaldo incrustado `recordedSfx` con la grabación
  #44771 (con voces, ya rechazada por Guille) queda AFUERA
  (`recordedSfx={}`, verificado: sin resto base64 del Ogg). Se conserva
  el resto: `selectRecordedEngine`, sonidos de cambio de marcha,
  `engineLaunch`/`engineOverrun` y respaldo sintetizado si el archivo
  falla.
- index.html: solo los 6 elementos nuevos (canvas `#driverMap`, botones
  de menú `menuDriver` y Minimapa, botones `sitLaguna`/`sitOval`/
  `sitRunway`) y los créditos nuevos (plano de Will Pittenger, CC BY-SA
  3.0; sonido F1 de rfhache, Freesound #44771, CC BY 4.0). Sin tocar el
  enlace CSS ni la etiqueta de la BASE («3,2 MB»): la copia BASE NO se
  regenera en esta ronda y queda desactualizada hasta que Guille lo
  pida. Sin tocar: 01, 02, 05, 07, 15, three.min.js, main.css, WASM,
  texturas, audios ni GLBs.
- Verificado: node --check OK en los 11 módulos; md5 instalados
  idénticos a los indicados (13-ui difiere solo por el parche de una
  línea); todas las rutas `assets/` referenciadas existen (la única
  «ausente», `rally-launch.ogg`, es un ejemplo dentro de un comentario
  de 10-audio, no una carga real); probe en vivo tras el build. La
  confirmación jugable final queda en el teléfono de Guille.

### 9.5.11 recibida — decisión tomada: fusión completa (ver entrada anterior)
- Archivo aportado: `Mud_Vehicle_Physics_Demo__9___5__11_1apj.html`
  (5 334 418 bytes). Inventario vivo hecho por tamaño (la inspección no
  pudo dar hashes MD5): 16 módulos 678 308 bytes, 5 GLB, 20 texturas,
  17 audios, BASE 3 195 964 bytes.
- La versión aportada difiere del vivo en 10 módulos por tamaño:
  03-terrain +8 677, 04-scene +7 838, 06-damage +540,
  vehicle-dynamics +320, 08-vehicles +295, 09-physics-state +200,
  10-audio +41 513, 11-physics +942, 12-input +388, 13-ui +1 017,
  14-main +2 462. Sin cambios por tamaño: 02, 05, 07, 15, three.js, CSS.
- Hallazgo principal: el `vehicle-dynamics.js` aportado reescribe la ley
  de fuerza del neumático (de una sola evaluación de Magic Formula sobre
  el deslizamiento combinado a una evaluación por dirección con escalado
  por demanda). El vivo conserva la ley original (núcleo del BASE del
  26-11, 12 539 bytes). Tocar VD rompe la regla del proyecto.
- 10-audio trae un Ogg incrustado en base64 (29 539 bytes, banco
  `recordedSfx`) como respaldo de la grabación del F1, y 01-assets trae
  descompresor gzip + `MODEL_GZIP` (solo empaquetado de la copia BASE).
- La versión aportada es idéntica a su propia BASE interna (2 294 544
  bytes) salvo líneas en blanco y la estructura de 01: los cambios son
  divergencia acumulada del proyecto del otro agente, no un solo
  subsistema nombrable. Decisión pendiente de Guille: qué subsistemas
  portar (en especial si quiere el cambio de VD o no).
- Sin verificar: diff exacto contra el vivo (faltan hashes MD5 del vivo),
  y todo lo jugable queda para el teléfono de Guille.

### Copia BASE recortada regenerada (~11:37)
- `assets/mud-vehicle-physics-demo-BASE-un-solo-archivo.html`,
  3 195 964 bytes («3,2 MB» en la etiqueta del menú, única edición al
  vivo). 5 GLB reales en EMBED_B64 verificados byte a byte por sha256
  (rally 117 964, SUV 108 564, pickup 96 908, F1 702 260, miniván
  103 740). Refleja el vivo: miniván, carteles restaurados, Ayuda de
  cámara lenta 0,05×–1,00×, retroceso de 30 s, agua sin máscara.
- Verificado: 35 bloques script con node --check OK; 13 módulos sin
  corte byte a byte idénticos a los vivos; probe en vivo nav 200, cero
  errores, juego corriendo (tex 17/17). Captura automática falló por el
  timeout crónico; revisión de contenido COMPLETA, seguridad limpia.

### Doble check de la fusión 8.6.0 (~00:47)
- Nada escapado en el build vivo: 14/16 módulos byte-idénticos al
  archivo aportado, CSS y three.js r186 byte-idénticos; 01 difiere solo
  en un comentario; 06 solo en la ley de anclaje restaurada; 5 GLB del
  EMBED coinciden byte a byte con `assets/models/`; 24/24 rutas de
  assets existen. Corrección menor: Ayuda de cámara lenta
  «0,10× a 1,00×» → «0,05× a 1,00×».

### Miniván verificada en el juego (~00:38)
- Menú → Vehículo lista «Miniván · 1650 kg» primera; el modelo real de
  Neill Bogie (CC BY 4.0) carga y se renderiza (carrocería crema, luces
  de freno), sin errores de consola. Ficha byte-idéntica a la 8.6.0
  (FWD, 1650 kg); GLB verificado (batalla 2,655 m, radio 0,462 m).
  Corregidas las etiquetas estáticas del selector a «nombre · masa».

### Física de los carteles restaurada (~00:23)
- La 8.6.0 había reemplazado la ley de anclaje (umbral 45→110, desgaste
  casi inalcanzable, sin impulso al soltar). Restaurada la ley original
  en 06-damage: umbral 45, desgaste `anchorWear += m/yieldMoment − dt·4`,
  suelta inmediata e impulso al desarraigar (`anchorImpulse` 110→45 en
  `makeSign`). Verificado en arnés Node: desarraiga en fotogramas
  31/21/11 a 5/9/15 m/s vs 32/27/17 del original.

### Fusión Demo_8 v6.0 (~00:07)
- Desde `Mud_Vehicle_Physics_Demo__8___6__0_dst9.html`. Quinto vehículo:
  Miniván (FWD, 1650 kg, Neill Bogie CC BY 4.0, GLB 103 740 bytes,
  sha 68a167999ee1). Configuración declarativa por vehículo
  (`hardware()`/`engineZ()`/`driven()`); agua sin máscara visual
  (profundidad de opacos antes del pase transparente); daño por
  materiales físicos; respaldos de audio y pitch por vehículo; sombras
  con snap a texels; captura DVR del instante de contacto.
- Portados 10 módulos con hashes idénticos a los payloads decodificados;
  intactos 02/03/07/09/12/vehicle-dynamics, CSS, three.js, WASM,
  20 texturas, 17 audios, 4 GLB previos. Caveat: el agua nueva se
  verificó solo por lectura de código; la confirmación queda en el
  teléfono de Guille.

## 2026-11-27

### Copia BASE recortada regenerada (~20:26)
- 3 033 992 bytes («3,0 MB» en la etiqueta; cierra el pendiente de la
  etiqueta «1,9 MB»). 4 GLB en EMBED_B64, F1 con piezas y sonido
  propios, pista de velocidad de 760 m, arreglo del error 'len'.
  19 bloques script con node --check OK; 13 módulos sin cortes byte a
  byte con el vivo.

### Error «reading 'len'» que congelaba el juego (~18:07)
- El selector de vehículo asignaba el spec sin validar; un valor inválido
  dejaba el spec indefinido y cada cuadro moría leyendo `spec.len`
  (06-damage.js:976). Corrección: validación antes de tocar el estado
  (inválido → no cambia nada, el selector revierte) + red `ensureSpec`
  en la física que recompone el spec si se desincroniza. Verificado con
  batería de errores y arnés de ataque; 0 pageerrors.

### Pista de velocidad (~18:22)
- Recta de cemento pegada al este: losa plana a cota 0, x 90→850
  (760 m) × 110 m, franja de empalme x 76–90 que cruza el río en seco,
  hombros de grava, puerta «VELOCIDAD» (hueco z ±55) con 2 conos.
  Mismo cemento (μ 0,92, sin deformación). Sin tocar malla de
  deformación, agua ni grabadora. Arnés Node 23/23 PASS.

### Suspensión del F1 + rectángulos de agua por rueda (~18:12)
- La espiral roja del F1 ya no entra al grupo del chasis (se crea fuera
  de la escena): ningún daño, bastidor doblado o rebobinado puede
  volver a mostrarla. El rectángulo seco por rueda sigue la huella real
  (ancho del eje correcto, cuerda de vadeo): caja delantera −42%
  (0,545×0,698 → 0,345×0,634 m); trasera 0,445 m en x (cubre 405 mm).

### Sonido real de motor F1 (17:51) y reemplazo limpio (18:09)
- «F1 BR 06 Engine Starts» de rfhache (Freesound #44771, CC BY 4.0):
  bucle sin costura de 2,43 s desde el tramo estable (123,67 Hz =
  7 420 rpm), `assets/audio/engine-f1-rfhache.ogg` (56 037 bytes);
  ~4 600 rpm en ralentí, 13 500 rpm exactos en el corte; síntesis
  anterior como respaldo automático.
- Guille reportó voces en el #44771. Reemplazo limpio encontrado, NO
  cableado aún: «F1 BR 06 Engine Starts 8.wav» (#44769, misma sesión),
  tramo estable 2,37–5,00 s (2,62 s) a ~7 900 rpm, 8 picos armónicos
  exactos de 132 Hz sin picos fuera de serie. Preparado en
  `~/workspace/user/files/f1-engine-clean.mp3`. Pendiente de que Guille
  lo escuche y dé el sí.

### F1 dedicado: ruedas, sonido y piezas propias (~17:17)
- Monocasco de carbono propio en vez de la foto del vano Toyota
  (06-damage.js:1783, rama `specKey==='f1'`); piso plano de carbono +
  difusor, sin bajos genéricos; slicks propios 305 mm delante /
  405 mm detrás medidos del modelo (`tyreW:[0.305,0.405]`,
  helper `tyreWidth` usado 6× en 11 y 6× en 06); cárter atrás; voz
  sintetizada V6 (luego reemplazada por la grabación real).
  `vehicle-dynamics.js` byte-idéntico (md5 8487d764).

### Fusión Demo_8 (~17:01)
- Subsistema de coherencia de daño desde `Mud_Vehicle_Physics_Demo_8.html`:
  bastidor que se dobla y se parte (masa/inercia dinámicas),
  aplastamiento animado, pernos de paneles, daño y pinchaduras por
  esquina de rueda, cárter con pérdida de aceite que baja el agarre,
  rocas de granito/caliza/arenisca que se fisuran y se parten, ruedas
  que ruedan sobre cuerpos sólidos, DVR extendido con deltas por bloques
  y detalle a 120 Hz en cámara lenta. Situaciones suma selector de
  material de roca, impactos laterales y al cartel, repetir cruce.
  Cámara lenta baja hasta 0,05×. 8 módulos sin cambios byte-idénticos.

### Copia BASE recortada regenerada (~15:03)
- 2,9 MB, 4 GLB en EMBED_B64, F1, Situaciones con 11 botones, máscara
  de agua por segmentos, colisiones de chasis medidas del casco real,
  retroceso de 30 s, atajos J/L/K/H, corrección de enfriamientos.

### Backward coherente con lo spawneado + roca desde arriba (~14:54)
- La restauración discreta del DVR aplica membresía por captura a los
  cuerpos de situación (`o.sit`): rebobinar antes de su spawn los retira
  del mundo; avanzar los repone; bifurcar no los resucita. `sitTopY`:
  la roca que cae mide su altura desde el punto más alto del vehículo
  en el mundo (con el vehículo volcado cae sobre el piso dado vuelta).

### Botón «Limpiar restos» (~14:31)
- En Situaciones: limpia solo lo que el panel spawneó (rocas marcadas
  `o.sit=true`; piezas marcadas solo si las desprendió un cuerpo sit o
  el panel). Purga los cuadros del DVR para que el rebobinado no
  resucite restos. El resto del mundo y el daño del vehículo intactos.

### Panel Situaciones (~14:15)
- Título + 10 botones, sin descripciones: roca enorme alta/media/baja
  (~25 t desde 18/7/1,5 m sobre el techo), roca disparada, lluvia de
  rocas, roca sobre el techo, caída del vehículo (11 m), vuelco,
  motor muerto, perder una rueda. Todo sobre sistemas generales
  preexistentes, sin casos especiales por botón ni vehículo.

### Colisiones del chasis contra el suelo, ley general (~14:01)
- Los puntos de contacto se miden del casco real cargado (piso por
  rebanadas en Z, extremos y techo reales); si no hay malla, se derivan
  del spec. Apoyo rígido según material: 0,02 m en suelo duro (el
  chasis nunca lo atraviesa), 0,10 m en suelo blando. El plano de agua
  y labrado contra el casco también es el piso medido.

### Rectángulo del agua bajo el F1 (~13:49)
- La máscara sigue la silueta real del casco (`hullSegments`, hasta
  12 cajas + caja por rueda): agua que desaparece de 11,37 m² a
  6,18 m². SUV y pickup sin cambios.

### Sombra que tiembla en gráficos Medios (~13:38)
- Medio hornea el mapa de sombras en cada cuadro desde la misma pose
  interpolada que la malla (antes a 15 Hz, con escalones de ~66 ms).
  Medio conserva sus demás ahorros.

### F1 añadido (~13:32)
- «Formula Racer» de vinish.dev (CC BY 4.0), `assets/models/f1.glb`
  (702 260 B). 800 kg, corte 13 500 rpm, batalla 3,60 m, despeje
  10 cm, suspensión rígida y corta, tracción trasera (desconecta el
  4×4 solo). El más rápido en cemento/asfalto; se atasca en barro.

### Revisión general del motor de sonido (~13:20)
- Causa de los sonidos mudos tras backward/forward: los enfriamientos
  viven en tiempo de simulación y el DVR no los capturaba ni reiniciaba.
  Invariante en `updateAudio` (`auFixTimelineStamps()`): ninguna marca
  de enfriamiento puede vivir en el futuro de la línea vigente.

### Hueco en el agua al rebobinar (~13:10)
- La máscara del agua solo se actualizaba en vivo; la rama no-viva
  dibujaba la pose restaurada sin actualizarla. Corrección: llamada a
  `hullBlocks()` en la rama no-viva de 14-main.js. **Guille confirmó:
  «funciona perfecto».**

### Límite de retroceso 10 s → 30 s (~13:03)
- `DVR_REWIND_SEC` 10→30 en 15-time.js (línea 140); arena del reloj,
  piso de retroceso y tooltip derivan de esa constante. Ventana de
  grabación intacta (90 s).

### Error wheelRut (~09:10)
- La fusión v6 renombró la API de surcos; una caché mezclada dejaba el
  bucle llamando a una función inexistente. El terreno vuelve a incluir
  `wheelRut`, `carveRut` y `underwater` originales junto a la API nueva.

### Texturas invisibles (~11:51)
- Causa raíz: `TextureLoader` crea un `<img>` por cada .jpg y ese canal
  nunca entregó una textura con la VPN de Guille (tenía razón). Ahora
  `texLoad`: fetch → blob local → decodificación desde el blob, con
  reintento directo. Panel de Rendimiento muestra «tex ok/total»
  (17/17 al arrancar; 19 con las fotos perezosas).

### Texturas oscuras + atajos de escritorio (~11:35)
- El shader fijaba la luminancia de cada foto al color plano de la zona
  (pasto ×0,53, barro húmedo ×0,46). Fijación suavizada al 50% hacia el
  nivel natural (pasto ×0,53→×0,77). Atajos: J rebobinar, L avanzar
  (en vivo alterna el bloqueo de diferencial), K pausa/play, H cicla
  cámara lenta 0,50×→0,25×→1×; pedales y teclas W/S despausan con
  bifurcación. Panel TIEMPO · GRABADORA limpio.

### Fusión v6 (~10:47)
- Desde `Mud_Vehicle_Physics_Demo__6___1.html`: 10 módulos con diff
  (03, 04, 05, 06, 07, 11, 12, 13, 14, 15) + main.css + línea del
  panel de Rendimiento. Rendimiento y gráficos redefinidos (presets con
  resolución adaptativa, terreno lejano simplificado en Bajo, tiles de
  surcos por preset); hidrología unificada con reloj de agua y DVR que
  guarda el estado hidrológico completo; deltas de grilla en palabras
  de 32 bits, snapshots de ponds compartidos por versión.

## 2026-11-26

### Base completa y base recortada; corrección de peso
- Single HTML COMPLETA 14 408 394 bytes (19:23): 38 payloads reales en
  base64 (3 GLB, 19 texturas, 16 audios), shaders realistas, 35 bloques
  script con node --check OK.
- Copia de revisión recortada 1 869 752 bytes (23:08): 16 módulos inline
  + three.js r186, solo los 3 GLB en base64, sin texturas ni audios,
  render plano mínimo, cortes marcados «VERSIÓN BASE».
- Corrección de peso (23:22): el juego cargaba cada asset dos veces
  (archivo + base64 en 01-assets.js, 13 019 412 bytes). Ahora todo se
  carga una sola vez como archivo real: 01-assets.js 1 652 bytes,
  artefacto ~26 MB → 13 062 956 bytes; 7 archivos muertos borrados.

### Sonido del viaje en el tiempo (serie de rondas)
- Sonido general (21:19): bitácora de eventos — todos los one-shots se
  registran en vivo y la grabadora los reproduce al cruzarlos (al revés
  al rebobinar, más veloces al avanzar, hasta 3×); loops unificados en
  un registro direccional (el ambiente ya no se apaga en el recorrido).
  Harness 21/21.
- Sonido corregido en la raíz (21:07): desbloqueo por cualquier gesto en
  fase de captura; pausa suspende el `AudioContext` entero; tasa de
  audio con dirección desde el primer cuadro. Harness 31/31.
- Sonido sigue a la grabadora (20:45) y sonido con el tiempo + límite
  de retroceso de 10 s con reloj de arena animado (20:20).
- Auditoría de memoria del DVR (22:59): el array completo se estima en
  150–300 MB; el mayor coste es `floodList.slice()` por captura.
  Sin medición en vivo aún.

### Grabadora DVR con rebobinado real (serie de rondas)
- Graba los últimos 90 s a 30 capturas/s (coche, ruedas, daños,
  abolladuras, rayones, cuerpos, surcos por deltas, ponds, partículas).
  Reproducción con interpolación entre capturas (lerp/slerp); play con
  bifurcación (el futuro grabado se descarta y se sobrescribe);
  rebobinar/avanzar por mantener con rampa hasta 6×; órbita de
  controles alrededor del reloj de arena (radio 96 px); pedales y freno
  de mano como play; doble toque en el reloj = pausa + órbita.
  Cámara lenta 0,50×/0,25×/1× (panel, tecla T).

### Fusiones v2 taludes (18:22) y v4 chasis-rayones (18:50)
- v2: suelo↔vehículo con normales reales de cara (soilContact/soilBody/
  soilWheel, breakSoil), taludes de prueba al este (tierra 25°/40°,
  paredes de 70°), motor de cuerpo rígido unificado (BODIES, impulso +
  fricción de Coulomb μ=0,6, Bekker: roca 0,94 t ≈ 0,11 m en barro,
  51,6 t ≈ 0,39 m en barro húmedo, 0 en cemento).
- v4: muestreo del casco real (`sampleBody`), tope pasarruedas↔rueda,
  sistema de rayones (192 trazos en DataTexture, `nearestPanel`/
  `toUndented` sobre la chapa real) fusionado con el shader de suciedad.

### Modularización y base del juego (mañana y tarde)
- Modularización (12:55): `index.html` ligero + `assets/` (16 módulos
  JS, three.js r186, CSS, WASM, modelos/texturas/audios reales).
  `vehicle-dynamics.js` byte-idéntico, no se toca.
- Terreno con 6 capas (barro, arena, pasto, cemento, asfalto, tierra),
  shader con 13 samplers + shadow map = 14 unidades (bajo el mínimo
  WebGL2 de 16; las rugosidades van en `rough_pack.jpg` o constantes).
  Pista perimetral de cemento (radio 68 m, 10 m de ancho, niveles
  0/0,9/1,8/2,7 m); rampas de salto y charco de prueba; Pond de
  volumen conservado (11,75 m³).
- Vehículos: buggy, SUV, pickup (GLB reales). Daños BeamNG (abolladuras
  dinámicas, piezas que se desprenden, motor que muere con rueda
  perdida); daño de suspensión por caídas (sin daño hasta ~0,6 m, ~41%
  a 3,7 m, ~83% a 7,3 m, golpe global sobre 8,5 m/s); motor muerto
  (media ≤40% o frente ≤8%); sonidos reales CC0 (motor, barro, rocas,
  colisiones); agarre con el mouse; cámara lenta; cámara noclip con
  joystick analógico; modo horizontal; presets Bajo/Medio/Alto/Ultra.
