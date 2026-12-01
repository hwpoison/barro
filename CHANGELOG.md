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

## 2026-11-30

### Los dos acelerones V8 que faltaban, integrados con su archivo (v132; pedido de Guille «Sí, intégralos» sobre fs-369486 y fs-505321)
- Los dos sonidos que la v131 dejó anotados «sin archivo en el juego» en la base del mixer ya tienen su archivo, como las demás integraciones (v123/v125): vista previa `-lq` de Freesound recortada con ffmpeg EXACTAMENTE al segmento guardado en el banco — fs-369486: 25,94–29,59 s → 3,65 s medidos; fs-505321 «Acelerón V8»: 2,88–5,66 s → 2,78 s medidos — en `assets/audio/sfx/fs-<id>.mp3` (el total del directorio pasa de 48 a 50 archivos). La base `mixer-db.json` no se toca: ya los referenciaba, así que el panel «Mixer en vivo» deja de listarlos como «sin archivo» y la vista previa del mixer (`/sound-mixer`) ya los reproduce.
- Entradas nuevas en el catálogo (10-sfx): `v8Rev` (fs-505321, shot, evento «Acelerón V8» — el de su selección en el banco, ya presente en la lista de eventos del mixer; autor marcelweiss, CC0) y `v8Rev2` (fs-369486, shot, SIN evento asignado, tal como está su selección en el banco; autor jimmygu3, CC BY 4.0). Sin loop y volumen 100 en ambos, como manda su ficha del banco. El 369486 queda cargado y disponible para que el mixer lo mueva a cualquier evento (al reasignarlo suena por `_sfxPlayRaw` desde el evento destino); ninguno de los dos tiene disparador propio en el motor todavía — quedan cargados y listos, el mismo patrón que el motor eléctrico fs-824119.
- Créditos sumados en index.html (marcelweiss al listado CC0; enlace CC BY para jimmygu3) y en README.md (tercera ronda del banco).
- Sin tocar: vehicle-dynamics.js, la física, la matriz de impactos, el derrape, la base del mixer; BASE no regenerada (sigue en v114). Sin push (regla de Guille).
- Verificado sin captura automática (Guille la deshabilitó; él prueba manualmente): duraciones medidas con ffprobe = recorte elegido al centésimo en ambos; contenido real (volumen medio −22,8 dB / −15,1 dB, picos −3,7 / 0,0 dB — nada de silencio); `node --check` OK en 10-sfx; arnés Node con el catálogo y la base reales: 50 entradas, ids y fs únicos, 50/50 archivos presentes, y tras aplicar la base real el mixer ya no reporta ningún «sin archivo» (missing vacío) y el mapa de eventos suma «Acelerón V8» → v8Rev. Sin verificación sonora posible (el asistente no escucha): la confirmación de oído es de Guille — asignar cada uno a un evento desde el mixer y dispararlo, o escuchar la vista previa en /sound-mixer.

### La mezcla de Guille entra a la base, el derrape se gradúa y los eventos quedan conectados al mixer (v131; pedidos de Guille «chequea porque en el juego no escucho la mezcla que propongo en el mixer», «una leve frenada cae como derrape fuerte» y «conectá los eventos de sonido del juego al mixer, y del mixer poder manipularlos»)
- **La mezcla no se escuchaba porque la base era vieja.** `assets/mixer/mixer-db.json` se había generado en la v127, cuando la cola de mezclas del banco estaba vacía. Regenerada desde el estado actual del banco (getSelections = 47, getMixes = 1): entra «Mezcla 1» (id 1, primaria, kind frenada: capa de derrape con fs-71739 encendido y fs-76804 / fs-454687 apagados, skidVol 40, slipPct 68, velocidad 90, superficie asfalto; capa de rodadura con fs-591079, rollVol 100) como `mixes[0]` y `primaryMix`. Novedades de selecciones: altas fs-369486 (sin comportamiento, recorte 25,94–29,59 s) y fs-505321 «Acelerón V8» (2,88–5,66 s) — ninguno tiene archivo de audio en el juego, así que el panel los anota «sin archivo en el juego» y no suenan hasta que exista su mp3 —; fs-276271 y fs-424031 quedaron sin comportamiento asignado; el recorte del Arranque F1 (fs-44767) pasó de 0,61–4,06 a 2,22–4,06 s. Formato intacto (barro-mixer-db v1, compacto, claves ordenadas); el diff contra la base anterior es solo eso.
- **Graduación del derrape (10-sfx).** Diagnóstico: la ley leía el deslizamiento crudo del peor cuadro de las 4 ruedas (un pico de una rueda o un ciclo de ABS contaba como patinaje pleno), la ganancia nacía en 0,18 al cruzar el umbral (26 % del máximo, sin rampa) y la variante extrema fs-454687 tomaba el relevo a 0,82 crudo con cambio de timbre brusco. Además, sin la mezcla aplicada, el banco integrado dejaba activas TODAS las variantes, incluida la fuerte y la fs-481668 que Guille ya retiró del banco. Ahora: deslizamiento suavizado (ataque ~0,09 s, relajación ~0,22 s), ganancia que nace en cero en el umbral y crece con curva de potencia — medida: 0,45 → 0,00 · 0,65 → 0,13 · 0,88 → 0,57 · 1,00 → 0,68 — y la extrema exige deslizamiento suavizado ≥ 0,88 sostenido y cede bajo 0,80. Con «Mezcla 1» aplicada la extrema además está apagada en su capa: el derrape suena solo con fs-71739 × capa 0,40.
- **Sonidos intermitentes: las causas que quedan son de diseño, no fallas.** Cooldowns por entrada (bocina 0,35 s, clang ligero 0,5 s, raspado 0,4 s, suspensión 0,2 s) que descartan redisparos; compuerta global de impactos de 0,09 s que funde golpes simultáneos en uno; rotación de variantes por pool (el mismo evento no suena dos veces igual, y si la variante que toca está en cooldown se prueba la siguiente); pisos de la matriz de impactos (bajo 1,2 m/s y 400 J no hay golpe; capas bajo ganancia 0,02 no disparan); compuertas por superficie (derrape grabado solo sobre asfalto/cemento, rodaduras por participación de zona, salpicadura solo en agua); y la carga asíncrona de los mp3 al arrancar (un disparo anterior a la decodificación cae al respaldo procedural). Todo eso sigue igual a propósito; lo que sí era inconsistencia — variantes retiradas del banco sonando por el integrado — muere con la base nueva y el mapa por eventos.
- **Eventos conectados al mixer (10-mixer-live + 10-sfx + 10-engine-audio + página del mixer).** Hasta acá el juego leía de cada selección solo el volumen: el evento asignado en el mixer no tenía efecto. Ahora `mixerApply` construye el mapa evento → sonidos (`mixerBehaviorIds`, 25 eventos con la base actual) desde el `behavior` de cada selección, y respeta el nuevo campo `on` por selección («apagado en el mixer», con prioridad sobre las capas de la mezcla primaria). Resuelven por ese mapa: los disparos (`sfxPlay`, con `_sfxPlayRaw` para que el candidato asignado suene él y no se re-resuelva), los pools de variantes (impactos, carrocería, metal, vidrio, raspado, suspensión, salpicaduras), los loops y pools de rodadura y ambiente (`sfxLoopSet` / `sfxLoopPoolSet`, con apagado inmediato de la variante que sale del evento), la rotación del derrape (el papel de «muy fuerte» solo lo conserva fs-454687 mientras su evento siga siendo Derrape) y las capas de motor con archivo del banco (ralentí SUV/camión/buggy multiplican por la ganancia de su selección en `engineAudio.update`). La página `/sound-mixer` suma: interruptor «Suena / No suena» por sonido, interruptor por evento en la cabecera de cada grupo (apaga o enciende todas sus selecciones) y un selector de evento por fila con la lista completa de eventos del motor (28), para mover un sonido a cualquier evento aunque esté vacío; los sonidos sin evento se agrupan en «Sin evento asignado». Todo viaja por el BroadcastChannel de siempre o por la base al arrancar: sin recompilar ni recargar; sin datos del mixer, el mapa no existe y manda el catálogo integrado, como siempre.
- Sin tocar: vehicle-dynamics.js, la física, la matriz de impactos (solo se documentan sus compuertas); BASE no regenerada (sigue en v114). Sin push (regla de Guille).
- Verificado sin captura automática (Guille la deshabilitó; él prueba manualmente): `node --check` OK en 10-sfx, 10-mixer-live, 10-engine-audio y el script de la página del mixer; diff semántico de la base (solo las novedades listadas); arnés Node con los módulos reales (02-utils + 10-sfx + 10-mixer-live) y la base real servida por el `fetch` de arranque: modo EN VIVO, 47 selecciones, primaria «Mezcla 1» (slipPct 68), capas derrape ×0,40 / rodadura ×1,00, 25 eventos conectados, rotación efectiva del derrape = solo fs-71739 (76804 y 454687 en 0 por su capa; 481668, 438869 y 438866 en 0 por fuera del banco), rodadura en asfalto fs-591079 en 1; y con audio falso: la bocina suena con su sonido, tras mover fs-71739 al evento Bocina suena con ese sonido, y con el evento Bocina apagado (`on:false`) no suena nada. Sin verificación sonora posible (el asistente no escucha): la confirmación de oído — mezcla, frenada leve y manipulación en dos pestañas — es de Guille.

### El label de eventos de sonido ahora es una lista apilada que se refresca (v130; pedido de Guille «que se vean apilados, como en una especie de lista que se va refrescando y desplazando al más viejo haciéndolo desaparecer»)
- Solo presentación del mini label (10-sound-now + CSS + el markup de #soundNow en index.html): ninguna ley de sonido cambia. Los disparos ya no pisan una única línea: se apilan en `#soundNowFeed`, debajo de la cabecera. Cada disparo nuevo entra ARRIBA (animación de entrada de 0,22 s), empuja a los anteriores hacia abajo y cada escalón se atenúa (opacidad 1 → 0,83 → 0,66 → 0,49 → 0,32).
- La pila guarda como máximo 5 eventos y cada uno vive 6 s: al vencer su tiempo, o al quedar fuera por la llegada de otros, el más viejo se desvanece (fundido de 450 ms, clase `.leaving`) y su nodo desaparece. Un mismo disparo repetido en menos de 1,2 s no se apila dos veces: renueva la vida del que ya está arriba (los impactos ya venían resumidos como un solo evento).
- La cabecera (`#soundNowText`) queda para las voces continuas (derrape, rodaduras, lluvia, viento, pájaros…) y el motor con sus rpm, más la mezcla del mixer como antes; el punto ámbar también queda encendido mientras la pila tenga eventos vivos, y el `title` del label lista la pila completa. La × y el interruptor del menú ☰ («Evento de sonido») funcionan igual, con la preferencia guardada de siempre.
- Sin tocar: vehicle-dynamics.js, la física, el motor de audio, la matriz de impactos, el mixer; BASE no regenerada (sigue en v114). Sin push (regla de Guille).
- Verificado: `node --check` OK en todos los módulos JS; arnés Node con DOM falso y el módulo real (15/15): orden nuevo-arriba, atenuación por posición, dedupe dentro de 1,2 s y reingreso tras el margen, tope de 5 con el más viejo desplazado y marcado `.leaving`, vencimiento a los 6 s con salida desvanecida y nodos retirados del DOM tras el fundido, cabecera sana sin pila. Sin verificación sonora posible (el asistente no escucha): la confirmación visual es de Guille en su teléfono — disparar varios sonidos seguidos y ver la lista bajar y desvanecer al más viejo.

### El mixer vive en la ruta /sound-mixer del propio juego (v128; pedido de Guille «quisiera que estuviera disponible, el mixer, en una ruta especial del juego /sound-mixer para que si lo corro localmente, puedo acceder a la interfaz y poder ir editando en tiempo real a medida que juego por otra pestaña»)
- Página nueva `assets/mixer/sound-mixer.html`: el mixer como utilidad INTEGRADA del proyecto (ya no solo el banco aparte), con la estética Windows XP Luna del banco. La ruta literal `/sound-mixer` existe en la raíz del proyecto: la carpeta `sound-mixer/` trae su `index.html`, que redirige a la página del mixer (al servir la carpeta localmente, `/sound-mixer` abre el mixer sin más). Se llega también por el botón «Abrir el mixer en otra pestaña» del panel «Mixer en vivo» y abriendo el juego como `index.html#/sound-mixer` (script de ruta en el `<head>` de index.html que redirige a la página).
- Edición en tiempo real entre pestañas: mixer y juego se hablan por BroadcastChannel `barro-mixer-live` (mismo origen). Con «En vivo» activado, cada cambio en el mixer (volumen, recorte, loop, altas/bajas de selecciones; capas, maestros y primaria de las mezclas) se aplica en el juego AL MOMENTO vía el mismo `mixerApply` de la base en archivo (10-mixer-live.js suma el receptor del canal, el `pong` de presencia y la confirmación `applied`). El mixer muestra si hay un juego conectado y cuándo aplicó.
- La página edita la MISMA base que el juego consulta (`mixer-db.json`, mismo directorio): sección «Sonidos por evento» con las 45 selecciones agrupadas por sus 25 comportamientos — vista previa con el audio real del juego (`assets/audio/sfx/fs-<id>.mp3`) sonando solo el recorte elegido, volumen 0–150 %, recorte en segundos, loop, nota, quitar y agregar por ID de Freesound (un ID sin archivo queda marcado «sin archivo en el juego» y no suena, como manda la regla de la base) — y sección «Mezclas» con la cola completa: crear (capas sembradas desde las selecciones de Derrape/Rodadura), editar (nombre, superficie, deslizamiento, velocidad, volúmenes maestros y cada sonido de cada capa con su suena/no suena y su volumen), hacer primaria y borrar (si se borra la primaria, pasa a serlo la más reciente, como en el banco).
- Persistencia honesta: nada se guarda solo ni en el dispositivo. Los cambios viven en la pestaña del mixer y en la sesión del juego; para que queden en el proyecto, «Descargar mixer-db.json» y dejar el archivo en `assets/mixer/` (el juego lo lee en cada arranque, v127). Si la página se abre suelta con file:// (sin servidor), la lectura de la base falla y la página lo dice, con carga manual del JSON como respaldo; el canal entre pestañas exige el mismo origen, o sea servir la carpeta localmente (p. ej. `python -m http.server`).
- Sin tocar: vehicle-dynamics.js, la física, la matriz de impactos, el motor de efectos (solo se suma el receptor del canal en 10-mixer-live.js); BASE no regenerada (sigue en v114). Sin push (regla de Guille).
- Verificado: `node --check` OK en 10-mixer-live.js, en el script de ruta y en el script de la página del mixer; arnés Node del canal con el módulo real y la base real (9/9): ping→pong, una base editada «desde la otra pestaña» se aplica (volumen 40 → ganancia ×0,40; sonido apagado en su capa → desactivado; maestros derrape ×0,80 / rodadura ×0,50; fs-481668 retirado sigue apagado) y el juego confirma con `applied` (45 selecciones); arnés de la página (9/9): adopta la base real, exporta el formato `barro-mixer-db` v1 con las 45 selecciones, deriva los 25 comportamientos, siembra las capas (3 de derrape, 8 de rodadura) y sincroniza la primaria. Sin verificación sonora posible (el asistente no escucha): la confirmación real es de Guille corriéndolo localmente con las dos pestañas.

### El juego consulta la base del mixer (v127; pedido de Guille «hay una especie de base de datos que consulta el juego… probá que el juego lea el mixer en vivo»)
- Módulo nuevo `10-mixer-live.js`: al arrancar, el juego lee por fetch (mismo origen) `assets/mixer/mixer-db.json` — la base generada desde el servidor del Banco (acciones `getSelections` + `getMixes`) — y aplica los datos sobre el motor de efectos SIN tocar código: el volumen guardado de cada selección multiplica la ganancia de su entrada (ganchos en `sfxPlay`, `sfxLoopSet` y la voz de derrape de 10-sfx, que consultan `mixerEntryGain`/`mixerLayerGain` en cada uso), y la mezcla primaria del compositor, si existe, manda sobre las capas de derrape y rodadura (qué sonidos suenan, volumen de cada uno y maestros por capa).
- Base instalada en esta ronda, leída de la base real del Banco: 45 selecciones, cola de mezclas VACÍA (verificado vía `getMixes`: sin filas — todavía no hay mezcla primaria guardada, así que mandan las selecciones). Efecto inmediato y comprobable: el juego pasa a sonar según el banco actual y quedan DESACTIVADOS los tres sonidos que Guille ya había retirado del banco y el juego todavía reproducía — derrape fs-481668 y vientos fs-438869 / fs-438866 (las llamadas caen a sus respaldos de siempre). Las 45 selecciones tienen su archivo en el juego (cruce por script: 0 sin archivo).
- Panel nuevo «Mixer en vivo» (menú ☰): estado (EN VIVO / integrado), fuente, sellos de exportación y aplicación, selecciones leídas, desactivados con nombre, mezcla primaria o su ausencia, y bitácora de lecturas. Pruebas sin recompilar: «Releer la base», «Banco integrado» (restaurar), cargar el JSON exportado desde el banco y aplicarlo en la sesión, y «Probar endpoint…» (POST `{action:'getSelections'}` + GET de respaldo, con el resultado — éxito o motivo — en el panel).
- Límite honesto, probado y no prometido: la lectura DIRECTA navegador→servidor del banco no es posible hoy — el banco no está compartido (sin URL pública) y sus acciones exigen la sesión de la plataforma; por eso la base viaja como archivo del propio juego y la prueba de endpoint lo demuestra en pantalla. Integrar una mezcla nueva de aquí en más = regenerar SOLO `mixer-db.json` desde el servidor del banco y reemplazar ese archivo: ningún JS se interviene, que era el pedido. El audio de un sonido nuevo sigue sin viajar en la base (hace falta su archivo, como siempre).
- Seguridad de la lectura: base vacía, corrupta o inalcanzable nunca deja al juego sin sonidos — se conserva el banco integrado y el panel dice por qué. Sin tocar: vehicle-dynamics.js, la física, la matriz de impactos, el DVR; BASE no regenerada (sigue en v114). Sin push (regla de Guille).
- Verificado: node --check OK en todos los módulos JS; arnés Node con el módulo real y la base real (23/23): arranque en vivo con 45 selecciones, los 3 fs retirados en ganancia 0, volumen del mixer aplicado (40 → ×0,40), mezcla primaria sintética (apagado en capa → 0, volumen propio ×0,5, maestros derrape ×0,80 / rodadura ×0,50), aceptación del JSON de exportación del banco (arreglo pelado), rechazo de base vacía/basura sin perder el estado, y restauración al integrado. Sin verificación sonora posible (el asistente no escucha): que el derrape ya no rote la variante retirada y que falten los vientos retirados lo confirma Guille de oído en su teléfono.

### Derrape continuo gobernado por el deslizamiento (v126; reporte de Guille «recién frené y se reprodujo el sonido entero de la frenada, como que le da play al sonido entero»)
- Causa: el derrape de la v125 era un DISPARO — al abrirse un episodio de deslizamiento sonaba la grabación elegida ENTERA (2–7 s) y se redisparaba cada 2,2 s si el derrape seguía. El clip mandaba sobre la física: una frenada breve se oía completa.
- Arreglo (solo 10-sfx): el derrape pasa a ser una VOZ CONTINUA por variante, con el patrón churn de 10-audio — buffer cosido sin costura (makeLoopSeamless), voz invertida registrada en auDirVoices (hereda pausa con silencio total, rebobinado al revés, cámara lenta vía audioRateScale y mute) — gobernada en cada cuadro por el deslizamiento real: la peor rueda sobre asfalto/cemento (w.tyreSlide, el mismo que deja las marcas) con el descuento por agua de la voz procedural de neumático (rueda sumergida no chilla).
- Ley: abre con deslizamiento >0,45 y velocidad >3 m/s; histéresis de cierre a <0,32 o <2,2 m/s, sin parpadeo en el borde; al dejar de patinar la ganancia se funde a 0 con τ≈0,06–0,07 s — nunca suena el clip entero por inercia. Volumen 0,18→0,68 y tono 0,82→~1,26 suben con el deslizamiento (y un toque con la velocidad). Cada episodio nuevo rota a la siguiente variante (skid1→2→3); el fs-454687 («derrape muy fuerte») es una voz aparte que toma el relevo a ≥0,82 y lo devuelve a <0,76. Los pools de disparo 'skid'/'skidStrong' se retiraron de SFX_POOLS; las entradas del catálogo quedan como 'shot' porque así sfxInit carga los buffers de los que la voz construye sus loops.
- La MATRIZ de impactos (10-impact) queda intacta, por decisión de Guille («mejor conservemoslo»): ejes, umbrales y normalización idénticos a la v124.
- Sin tocar: vehicle-dynamics.js, la física, el DVR, BASE no regenerada (sigue en v114). Sin push (regla de Guille).
- Verificado: node --check OK en todos los módulos JS; arnés Node con el 10-sfx real y stubs de WebAudio (13/13): sin deslizamiento no suena; el episodio abre con la variante que toca y el tono sigue la fórmula; LA regresión de Guille — al dejar de patinar la ganancia va a 0 en el cuadro siguiente; histéresis (0,40 no abre, 0,38 mantiene, 0,30 cierra); extremo ≥0,82 releva a skidStrong y <0,76 devuelve la variante; sobre tierra no suena; sin velocidad no abre; rueda sumergida no chilla. Sin verificación sonora posible (el asistente no escucha): que la frenada se corte al soltar el freno y que el nivel acompañe sin tapar la voz procedural lo decide Guille de oído en su teléfono.

### Segunda elección del banco integrada: variantes que alternan + derrape, asfalto y arena (v125; pedido de Guille «Listo, hice mi eleccion, integra sonidos»)
- Guille guardó 22 selecciones nuevas en el Banco (leídas de su `get_selections`): el total integrado pasa de 26 a 48 sonidos. Los archivos son las vistas previas `-lq` de Freesound recortadas con ffmpeg EXACTAMENTE al tramo elegido (duraciones verificadas por ffprobe contra cada recorte), en `assets/audio/sfx/fs-<id>.mp3` (48 archivos, 5,3 MB). Los 26 archivos de la v123 se verificaron contra las selecciones actuales: coinciden al centésimo, sin re-recortes.
- **Variantes que alternan** (el pedido «¿Puedo elegir varios sonidos para un mismo efecto? … para ir alternando»): `SFX_POOLS` + `sfxPlayPool` en 10-sfx — cada disparo rota entre TODAS las elecciones del comportamiento (si una está en enfriamiento o no cargó, prueba la siguiente). Pools: carrocería ×3 (35111 + 276271 + 424031), suspensión ×3 (203039 + 389630 + 504626), metal fuerte ×2 (103632 + 121658), clang ligero ×2 (842171 + 125404, con la regla de Guille intacta: solo crash duro con severidad <0,12 y ganancia ≤0,14), choque fuerte ×2 (237375 + 420356), vidrio ×2 (330800 + 221528), raspado ×3 (714397 + 697758 + 78488, vía `sfxScrape`), salpicadura ×3 (563021 + 207139 + 381698, en el llamador de 10-audio). La matriz (10-impact) despacha todas sus capas por pool; el tap/choque grabado de siempre sigue entrando cada tercer golpe como textura extra. El respaldo por escalones de `playImpactSound` (10-audio) también usa los pools.
- **Loops con variantes**: grava ×4 (251661 + 251662 + 577504 + 336847) y barro ×2 (637197 + 637196) con `sfxLoopPoolSet`: suena UNA variante por vez y la activa rota cada ~6 s con fundido (todas a la vez duplicarían volumen y chocarían fases). Tres elecciones marcadas como tramo suelto en el Banco (336847, 637196, 750595) entran como variantes de loop porque su comportamiento ES rodadura continua; queda anotado en el catálogo.
- **Comportamientos nuevos**: derrape — los tres elegidos (481668, 71739, 76804) suenan como disparo al abrirse un episodio de deslizamiento real sobre pavimento (`w.tyreSlide` > 0,5 y velocidad > 3 m/s, el mismo dato que deja las marcas), rotando, con retrigger a los 2,2 s si el derrape sigue; el fs-454687, que Guille anotó «es un derrape muy fuerte», suena solo en episodios extremos (≥0,82). Rodadura en asfalto (591079, loop por participación asfalto+cemento de `tyreZoneSm`) y rodadura en arena (750595, loop por participación de arena, que `sfxUpdate` ya calculaba para el viento de desierto).
- Créditos: línea del Banco en el panel de Controles y sección nueva en README.md (CC BY con enlace: Halleck, theshaggyfreak, omnisounddesign, YleArkisto; Benboncan suma el 78488).
- Sin tocar: vehicle-dynamics.js, la física, la matriz (ejes, umbrales y normalización idénticos a la v124), el DVR (los disparos nuevos salen de `auOneShot` y heredan su bitácora), BASE no regenerada (sigue en v114). Sin push (regla de Guille).
- Verificado: node --check OK en 10-sfx/10-impact/10-audio; arnés Node con el catálogo real (48 entradas, ids y fs únicos, 48/48 archivos presentes, pools sin huérfanos) y con los pools reales (rotación completa de carrocería/suspensión/derrape/clang; loop de grava rotando la variante activa a los ~6 s con las demás en 0); arnés Node con la matriz real en 9 escenarios (las caídas siguen sin metal ni choque, la de 5 m suma chapa; el choque a 60 km/h rota crashHeavy↔crashHeavy2↔grabado y glassBreak↔glassBreak2; el toque ligero alterna los dos clangs capados a 0,07). Sin verificación sonora posible (el asistente no escucha): niveles, empalmes y si el derrape se siente en su sitio los decide Guille de oído en su teléfono.

### Matriz de impactos + modo de prueba (v124; pedido de Guille «Sí, armá la matriz con el modo de prueba»)
- Problema: al soltar el auto desde arriba, la velocidad de caída es alta y el sonido caía en el nivel «choque fuerte» — sonaba a estrellarse contra un muro cuando lo que pasó fue un aterrizaje. La fuerza era real; el tipo de impacto no.
- Módulo nuevo `10-impact.js` con la matriz: (1) **Intensidad continua** — severidad como curvas de potencia de la velocidad normal y la energía (caída 0,5 m → 0,28 · 2 m → 0,76 · 5 m → 1,00; choque 20 km/h → ~0,55 · 60 km/h → 1,00), que regula volumen maestro y tono de todas las capas sin saltos de nivel. (2) **Tipo y material** — cada llamador declara tipo ('landing'/'crash'/'body') y material ('ground'/'cement'/'rock'/'wall'/'metal'): el aterrizaje suena a suspensión + thud, SIN metal ni choque grande; la chapa (doblado) solo entra si la caída es extrema (severidad ≥ 0,82); el choque grande + vidrio queda reservado al crash contra material duro. (3) **Mezcla por capas** — grave, suspensión, metal, chapa, choque y vidrio con ganancia propia, variantes rotativas (bodyThud ↔ tap grabado, crashHeavy ↔ choque grabado, bendShort ↔ bendLong) y jitter de tono ±0,03; normalización de la pila a suma ≤ 2,0 para no saturar. La nota del clang ligero se mantiene (solo crash duro con severidad < 0,12, ganancia ≤ 0,14).
- Cableado: `playImpactSound` (10-audio) delega en la matriz y conserva el código por escalones solo como respaldo si la matriz no cargó; `damageAt` (06-damage) pasa su material real; el golpe de carrocería contra el suelo (03-terrain) pasa 'cement'/'ground'; los cuerpos sueltos (06-rigid-bodies) declaran tipo 'body'; el aterrizaje de 11-physics llama a `impactLanding(s, terr)` en vez del thud genérico + suspensión suelta. Las rocas conservan su sonido propio (playRockImpact) sin cambios.
- **Modo de prueba**: panel nuevo «Prueba de impactos» (menú ☰) con ensayos reproducibles — soltar desde 0,5 / 2 / 5 m (resetCar a la altura exacta sobre el patio) y chocar contra una roca enorme plantada a 20 / 60 / 120 km/h (recta de cemento) —, medición en pantalla del último impacto (tipo, material, velocidad m/s y km/h, energía kJ, severidad % y barra de ganancia por capa, con historial de 5) y tres deslizadores de ajuste en vivo (`IMPACT_TUNE`: volumen general, severidad desde la que entra el metal, severidad desde la que un aterrizaje suma chapa). Cada ensayo repone el coche reparado y la física real decide el golpe.
- Sin tocar: vehicle-dynamics.js, la física, el DVR (los disparos de la matriz salen por auOneShot/sfxPlay y heredan su bitácora), BASE no regenerada. Sin push (regla de Guille).
- Verificado: node --check OK en los 39 módulos; arnés Node con la matriz real en 9 escenarios (las tres caídas sin metal ni choque, la de 5 m suma chapa; roca a 20 km/h = thud + metal moderado sin choque grande; 60/120 = pila completa con normalización; toque ligero 1,8 m/s dispara el clang ligero capado; cuerpo suelto y choque en suelo blando coherentes). Sin verificación sonora posible (el asistente no escucha): los niveles finales los decide Guille de oído con el modo de prueba en su teléfono.

### Banco de sonidos elegido integrado + motor de efectos extensible (v123; pedido de Guille «SI, integralos. Posteriormente preparar al motor para poder admitir más sonidos por diversas acciones y efectos»)
- Las 26 selecciones guardadas por Guille en el Banco de sonidos (leídas de su `get_selections`: comportamiento, recorte, loop y volumen de cada una) quedan integradas. Los archivos son las vistas previas `-lq` de Freesound bajadas al integrar y recortadas con ffmpeg EXACTAMENTE al tramo elegido (duraciones verificadas por ffprobe contra cada recorte), en `assets/audio/sfx/fs-<id>.mp3` (26 archivos, 4,1 MB): el juego sigue sin fetch externo.
- Módulo nuevo `10-sfx.js`: catálogo declarativo `SFX_CATALOG` (26 entradas: 4 capas de motor, 13 disparos, 9 loops) + API mínima (`sfxPlay`, `sfxLoopSet`, `sfxScrape`, `sfxHorn`, `sfxInit`, `sfxUpdate`). Agregar un sonido nuevo = un archivo + una entrada: la carga, el loop con voz invertida (rebobinado), la pausa, la cámara lenta y el mute salen de los mecanismos generales (`auOneShot`/`auLoop`/`auDirVoices`). Ganchos en 10-audio: `sfxInit` al nacer el contexto y `sfxUpdate` por cuadro.
- Motores (08-vehicles): el ralentí del SUV pasa a ser el Peugeot 308 elegido (fs-522225, capa a 820 rpm); el camión gana las dos diésel elegidas para el mismo comportamiento (fs-128160 ralentí + fs-637514 régimen estable como capa intermedia); el buggy usa el go-kart elegido con su recorte 5,06–34,97 (fs-178666). Arranque F1 (fs-44767, 0,61–4,06) al encender el F1 desde Mandos del vehículo. Bocina (fs-349922, 0–0,31) nueva: tecla B y botón en Controles. Motor eléctrico (fs-824119, 23,81–25,4, loop): voz cargada y lista vía `sfxLoopSet`, sin vehículo eléctrico que la use todavía.
- Choques por capas en `playImpactSound` según la severidad ya calculada: ≥0,88 choque en capas (fs-237375) + choque con vidrio (fs-99960) + rotura de vidrio (fs-330800); ≥0,72 choque; ≥0,45 clang fuerte (fs-103632); ≥0,16 golpe de carrocería (fs-35111); y el clang ligero (fs-842171) SOLO con severidad <0,10 y ganancia capada a 0,14, como dice la nota de Guille («solo golpes muy pero muy ligeros de metal con metal»). `playMetalCrash` suma el doblado de chapa: doblez corto (fs-395445) siempre y el largo recortado 7,05–8 (fs-557159) en desprendimientos serios. Raspado de metal (fs-714397) desde `scrape()` con enfriamiento de 0,4 s. Golpe de suspensión (fs-203039) en el aterrizaje dañino de 11-physics, junto al thud de siempre.
- Neumáticos/agua/ambiente (ley en `sfxUpdate`): rodadura en grava (fs-251661, loop) y en barro (fs-637197, loop con su recorte 4,99–15,47) con la participación por zona de las voces de neumático (`tyreZoneSm`) y la velocidad; salpicadura de agua elegida (fs-563021) al entrar al agua, con la vieja de respaldo si el archivo no carga; lluvia ligera (fs-501243) y fuerte (fs-136971) según `weather.rain`; viento suave (fs-181252), fuerte (fs-438869, con su recorte desde 7,24) y de desierto (fs-438866, 4,58–33,57) según el viento efectivo y la arena; trueno lejano (fs-501242, loop) como cama baja con retumbos cada 7–18 s solo con lluvia.
- Créditos: línea del Banco en el panel de Controles y sección completa en README.md (CC BY con enlace: rfhache, CGEffex, Benboncan, DWOBoyle y demás).
- Sin tocar: vehicle-dynamics.js, la física, el DVR (los disparos nuevos heredan su bitácora por salir de `auOneShot`), BASE no regenerada (sigue en v114). Sin push (regla de Guille).
- Verificado: node --check OK en los 38 módulos; catálogo ejecutado en Node (26 entradas, 26 IDs únicos, 4 engine + 13 shot + 9 loop); los 26 archivos existen y su duración medida = el recorte elegido; ganchos confirmados por grep en 06/10/11/12/13. Sin verificación sonora posible (el asistente no escucha): la prueba en el teléfono de Guille decide niveles y empalmes.
- Fuera de esta artifact (es el Banco, otro espacio): buscar más alternativas por fenómeno — con prioridad el reemplazo del viento fuerte fs-438869 que Guille pidió — y el cursor de reproducción arrastrable en la vista previa del selector; este build es solo el juego.

### Ángulo de altura de la cámara también se reposiciona al salir de la órbita (v122; 2026-11-30 ~14:45–15:00; pedido de Guille «Quisiera que la altura de la camara también se reposicione. Es decir si el usuario cambió el angulo de la misma, al reubicarse se considere el angulo de altura.»)
- Causa raíz: la entrega automática órbita→persecución (v119) sí sembraba chaseDist/chaseHeight desde el pitch de la órbita, pero cualquier otra salida de la órbita — tecla O, botón de órbita, botón de cámara — no sembraba nada: la persecución caía a los valores por defecto del modo (3,4 m de altura en camMode 0). Además la entrega tenía un salto de posición de hasta 0,13 m a distancia larga: el primer cuadro de persecución aplicaba el suavizado de yaw sobre el yaw sembrado antes de usarlo. El arnés de la v121 no lo cazó porque nunca probaba una salida manual ni el deslizamiento de entrada.
- Arreglo (12-input.js, setOrbit): al salir de la órbita (camMode 0/1, sin noclip) se siembra siempre la posición exacta de la órbita — chaseDist=cos(pitch)*dist, chaseHeight=sin(pitch)*dist+.4, y chaseYaw=orbit.yaw solo si no hay una entrega con yaw suavizado en curso (para no pisar el yaw que el auto-orientado está entregando; la re-siembra de dist/altura en la entrega es idempotente). Así salir con O o con los botones deja la cámara exactamente donde estaba la órbita, y el suavizador de yaw la lleva detrás del coche en ~0,6 s.
- Arreglo (14-camera.js): bandera nueva chaseFresh — se pone en la entrega del auto-orientado y se consume en el primer cuadro de updateChaseCamera, que usa el yaw sembrado tal cual, sin paso de suavizado: la entrega queda exacta a cualquier distancia (salto 0,13→0,01–0,03 m). Se limpia al cambiar de camMode y en resetCameraMotion.
- Sin tocar: la gracia de 2 s y la cancelación instantánea de la v121; cambiar de camMode sigue reseteando a los valores por defecto de ese modo (comportamiento existente, sin cambios); el pitch no se toca durante el ajuste (el ajuste mueve solo el yaw).
- Verificado: node --check OK en los 37 módulos; arnés Node con los módulos reales (61/61): altura exacta en la entrega y estable 5 s después para pitch 0,15/0,42/0,6/1,0 con dist 11/20 (2,044 / 4,885 / 9,656 / 11,693 / 17,229 m), salto de salida 0,010–0,028 m, salida manual con O y con botón a la altura exacta de la órbita (9,656 / 10,443 m), arrastre en pleno ajuste cancela al instante, cambio de camMode resetea al valor del modo, quieta parado/pausado/rebobinado, deslizamiento de entrada aterriza en el pitch guardado, pitch intacto durante el ajuste. Sonda en vivo (file:// + flags): nav 200, cero errores de consola, cero peticiones fallidas, HUD vivo, Bajo con mapa (56 Lambert, 0 fallback); ciclo completo en la página real: sin movimiento de yaw con gracia <2,0 s, ajuste a gracia 2,05, entrega a gracia 4,45, chaseDist 10,044 / chaseHeight 4,885 exactos, yaw preferido 1,57 restaurado, offset cámara-coche continuo (máx Δ 0,07 m), y salida manual a pitch 1,0/dist 11 con la altura exacta 9,66 m antes y después. Caveat: en la sonda la gracia corre a ~0,21× el tiempo de pared (~5 FPS, dt limitado a 0,05 s); en el teléfono corre en tiempo real. Sin verificación jugable: la prueba en el teléfono de Guille decide.
- Sin tocar: ningún otro módulo, BASE no regenerada (sigue en v114). Sin push (regla de Guille).
- Nota: cambiar de modo de cámara (tecla C / botón) NO reinicia la gracia — sigue como decisión abierta.

### Ajuste automático de cámara a 2 s, con cancelación instantánea y zoom conservado (v121; 2026-11-30 ~14:25–14:45; pedido de Guille «cuando el usuario esté conduciendo y no esté moviendo la camara, luego de 2 segundos, esta se acomode automaticamente en la vista de persecución, con una transición suave» + «Pero que preserve el zoom del usuario.»)
- Gracia 1,5→2,0 s (14-camera.js: CAM_ORBIT_GRACE=2): el auto-orientado solo empieza tras 2,0 s seguidos en marcha (>1 m/s), en vivo, camMode 0/1 y sin tocar la cámara. La gracia no corre durante el deslizamiento de entrada: los 2 s cuentan una vez llegada a la preferida. Suavidad intacta: velocidad angular capada 0,8 rad/s + acercamiento 0,5 s, salida a <0,05 rad; la entrega toma la posición exacta de la órbita (sin salto, 0,08 m medido).
- Cancelación instantánea de cualquier entrada de cámara (12-input.js): la rueda ahora reinicia la gracia y descarta la preferida guardada (antes el ajuste seguía mientras el usuario hacía zoom — hueco encontrado por lectura de código); apoyar el dedo en el lienzo reinicia la gracia al instante aunque el toque dure menos de un cuadro (la puerta por _pointers solo lo veía si corría un cuadro con el dedo puesto); el arrastre/pellizco cancela al instante el deslizamiento de entrada y la preferida guardada, sin esperar al próximo cuadro (antes un arrastre más corto que un cuadro se perdía: el deslizamiento lo pisaba y la preferida se perdía en la entrega); entrar/salir del noclip reinicia la gracia. KeyO/botón órbita y arrastre/pellizco por _pointers ya cancelaban (verificado, sin cambios).
- Zoom conservado — verificado, sin cambios: grep en todo el código muestra que chaseDist/chaseHeight solo se escriben al sembrarlos en la entrega (cos(pitch)*dist, sin(pitch)*dist+.4), al resetearlos por cambio de camMode, y al inicializarlos; updateChaseCamera solo los lee — ningún resorte, decaimiento ni interpolación los tira hacia el valor del modo. El arnés lo prueba: exactos en la entrega e idénticos tras 5 s más de marcha (10,044 m / 4,885 m con pitch 0,42/dist 11; 10,806 m / 17,229 m con pitch 1,0/dist 20).
- Sin tocar: ningún otro módulo, BASE no regenerada (sigue en v114). Sin push (regla de Guille).
- Verificado: node --check OK en los 37 módulos; arnés Node con los módulos reales (54/54): sin ajuste antes de 2,0 s, arranque a 2,017 s, entrega a 4,50 s (90°), pico 0,800 rad/s, salto de salida 0,080 m, zoom exacto y estable 5 s, cancelación por arrastre (a 1 s y en pleno ajuste), rueda (en ajuste y en reposo), pellizco, KeyO, noclip y arrastre durante el deslizamiento, cámara quieta parado/pausado/rebobinado/cenital/conductor, gracia en 0 durante el deslizamiento. Sonda en vivo (file:// + flags): nav 200, cero errores de consola, cero peticiones fallidas, HUD vivo, Bajo con mapa (56 Lambert, 0 fallback); ciclo completo en la página real conduciendo: sin movimiento de yaw con gracia <2,0 s, ajuste a gracia 2,1, entrega a gracia 4,45, chaseDist 10,044 / chaseHeight 4,885 exactos, yaw preferido 1,57 restaurado, offset cámara-coche continuo (máx Δ 0,08 m), captura con la cámara detrás del coche a 65 km/h. Caveat: la sonda corre a ~5 FPS en SwiftShader y updateGameCamera limita dt a 0,05 s, así la gracia corre a ~0,21× el tiempo de pared en la sonda — el 2 s es tiempo de juego, no de pared; en el teléfono a 30–60 FPS la gracia corre en tiempo real. Sin verificación jugable: la prueba en el teléfono de Guille decide.
- Nota: cambiar de modo de cámara (tecla C / botón) NO reinicia la gracia — no estaba en el pedido y el auto-ajuste es justamente el regreso a ese modo; queda como decisión abierta si Guille lo pide.

### Presupuesto de física en compactRender 8→12 ms: el sim ya no pierde tiempo a alta velocidad (v120; 2026-11-30 ~00:55–01:05; reporte de Guille «al acelerar y avanzar a alta velocidad el coche va bien lento como si hubiera alguna resistencia» + screenshot 00:55)
- Causa confirmada por la captura: 38 FPS, física 9,4 ms/cuadro, P99 46,9 ms, alto 80%, CPU 20,3 ms. El bucle de física a 240 Hz (14-main.js) cortaba el lote al superar (compactRender?8:12) ms — 8 ms en el teléfono — y truncaba physAcc a 6*PHYS_DT; el tiempo de sim perdido no vuelve, así el sim corría al ~63% del tiempo real a alta velocidad (más streaming de chunks / DVR / partículas → más coste por paso + menos FPS). El velocímetro marca velocidad de sim mientras el mundo va lento: eso es la «resistencia» que siente. «rec 0.5» es el coste del grabador (0,5 ms/cuadro), no la cámara lenta. Viento a 0% ya exonerado en código.
- Arreglo (14-main.js, una línea): presupuesto compactRender 8→12 ms (el ternario colapsa a 12 ms para ambos; escritorio ya era 12). El tope de atraso 6*PHYS_DT se evaluó y se deja: el arnés muestra que no aporta nada medible en ningún régimen (a 38 FPS idéntico; a 44 FPS ahorra 0,3 ms por tirón), porque el cuello es pasos/cuadro (presupuesto), no el tope. Presupuesto 16 evaluado y descartado: mismo resultado que 12 al coste medido (2,35 ms/paso) y solo +7 puntos a 3,0 ms/paso a cambio de ~4 FPS.
- Números del arnés (bucle real, 38 FPS, 2,35 ms/paso): tasa de sim 63%→95% (a 44 FPS 73%→100%; a 30 FPS 50%→75%); tiempo perdido 366→49 ms/s. Sin espiral: modelo con realimentación (cuadro = física + 10,9 ms resto) se estabiliza en 40 FPS / 100% tasa de sim a 2,35 ms/paso, igual con tope 6 o 10; la protección anti-espiral sigue (el chequeo de presupuesto limita el muro por cuadro y el atraso sigue truncado). Clamp rawDt 0,05 s no interviene a 38 FPS (cuadro 26,3 ms < 50 ms); solo limita por debajo de 20 FPS.
- Sin tocar: ningún otro módulo, BASE no regenerada (sigue en v114). Sin push (regla de Guille).
- Verificado: node --check OK en 14-main.js; arnés Node con la lógica real del bucle (tablas 38/44/30 FPS, costes 1–4 ms, tirones P99 46,9 ms + 60 ms, modelo con realimentación 60 s); sonda en vivo (file:// + flags): nav 200, cero errores de consola, cero peticiones fallidas, HUD vivo; Bajo muestra el mapa. Sin verificación jugable: la prueba en el teléfono de Guille decide (a alta velocidad el mundo ya no debe ir lento; FPS y «física» ms en el panel de Rendimiento).

### Cámara: retorno espontáneo a órbita, altura del usuario y red de seguridad Lambert (v119; 2026-11-30 ~00:15–00:35; reportes de Guille «Vuelve sola sin tocar nada» y «cámara que se acomode automáticamente pero conserve la altura que le dió el usuario como acordamos. Y tal como estuvo en las primeras versiones.»)
- Disparador del retorno espontáneo: la órbita solo se podía encender por arrastre en el canvas (12-input.js:261), y el umbral era de 2 px de un solo evento — un pulgar apoyado sobre el lienzo (o un roce al pulsar un pedal, que cae fuera del botón de 64 px: el contenedor #touch tiene pointer-events:none salvo los grupos) temblaba más de 2 px y encendía la órbita "sola". Descartados por lectura de código: pedales (bindTouch con stopPropagation + captura por elemento), DVR (no toca orbit), resize/orientación/pantalla completa/visibilitychange (no tocan orbit), load (solo al arrancar), rueda/tecla O (no existen en el teléfono), botón órbita (Guille no lo toca).
- Arreglo (12-input.js): la órbita solo se enciende con un arrastre deliberado — desplazamiento neto desde el apoyo mayor que ORBIT_DRAG_SLOP=12 px (_downPos, registrado en pointerdown y limpiado en _endPointer). Un temblor o un roce de <12 px ya no enciende nada; un arrastre deliberado sigue encendiendo y la cámara lo sigue desde el primer cuadro.
- Altura y zoom conservados en la entrega (14-camera.js): al salir del auto-orientado la persecución toma la posición exacta de la órbita — rumbo (chaseYaw), distancia horizontal cos(pitch)*dist y altura sin(pitch)*dist+.4 (cameraMotion.chaseHeight, nuevo; se resetea al cambiar de camMode como chaseDist) — así no hay salto y la persecución conserva la altura y el zoom del usuario, como en las primeras versiones. El chaseDist sembrado pasa a ser la distancia horizontal (antes orbit.dist, la distancia 3D), así la posición es exactamente continua; la distancia 3D al coche se conserva a menos de 0,4 m. Se eliminó el deslizamiento de salida chaseBlend (ya no hace falta: la entrega es continua por construcción).
- La posición preferida sobrevive (14-camera.js): el auto-orientado guarda orbit.yaw en cameraMotion.orbitYawPref al empezar y lo restituye al entregar (antes lo pisaba y lo guardaba, destruyendo la preferencia). Al volver a la órbita, beginOrbitEntryGlide desliza desde la posición actual hasta la preferida (suavizado de entrada/salida, 0,6–1,4 s según la distancia; 90° ≈ 1,2 s); el arrastre/pellizco/rueda cancela el deslizamiento al instante y la gracia (1,5 s) se mantiene durante el deslizamiento.
- Red de seguridad Lambert (04-terrain-render.js): checkTerrainProgram() verifica también el programa Lambert (cacheKey que empieza por 'lambert') y, si falla, cae a terrFallbackMat en Bajo (lowTerrainFailed). Antes Bajo no tenía respaldo: un fallo del programa Lambert dejaba el terreno invisible (hipótesis del mapa ausente del 2026-11-29, no reproducido). La red del texturizado (terrain-gnd) no cambia.
- Puertas y números de la v118 intactos: gracia 1,5 s, velocidad angular capada 0,8 rad/s, acercamiento 0,5 s, salida a <0,05 rad.
- Sin tocar: ningún otro módulo, BASE no regenerada (sigue en v114, etiqueta «3,3 MB»). Sin push (regla de Guille).
- Verificado: node --check OK en los 37 módulos; arnés Node con los módulos reales — salida con salto 0,08 m (antes 1,3 m / 16 m en la reentrada), altura de persecución = altura de órbita (4,885 m con pitch 0,42/dist 11; 17,229 m con pitch 1,0/dist 20), yaw preferido 1,57 intacto tras la salida y guardado, reentrada con salto máximo 0,33 m y asentamiento en ~64 cuadros (~1,1 s), arrastre cancela el deslizamiento, sin reentrada espontánea en 120 cuadros sin entrada; arnés del umbral (handler real): temblor y roce de pedal no encienden la órbita, arrastre deliberado de 20–30 px sí, pellizco no; arnés Lambert: programa Lambert fallido → fallback en Bajo (bloques y apron reasignados), programa correcto → Lambert intacto, red terrain-gnd sin cambios. Sonda en vivo (file:// + flags): nav 200, cero errores de consola, cero peticiones fallidas, HUD vivo (tex 17/17); Bajo muestra el mapa (65 mallas Lambert, 0 fallback) y la cámara recorre el ciclo completo en la página real (salida 0,08 m, altura 4,885 m, reentrada 0,32 m). Sin verificación jugable: el comportamiento real en el teléfono de Guille decide (que la órbita ya no vuelva sola, que la altura se conserve y que el mapa no desaparezca).

## 2026-11-29

### Retorno automático de la cámara, más suave, con gracia y zoom conservado (v118; 2026-11-29 ~22:53; pedido de Guille «No me convence, tiene que ser suave y luego de un momento de haberse despertado. Tampoco debe anular el zoom de cámara que haga el usuario.»)
- En 14-camera.js: el retorno de la v117 (constante 0,12 s, ~0,42 s para 90°) era un tirón. Ahora la órbita se acerca al rumbo trasero con velocidad angular capada a 0,8 rad/s y acercamiento exponencial de constante 0,5 s: 90° tardan ~2,5 s, 180° ~4,4 s, velocidad máxima 45,8°/s (la v117 llegaba a 700°/s), primer paso 0,76°.
- Gracia de 1,5 s: el retorno no empieza hasta que el coche lleve 1,5 s seguidos por encima de 1 m/s Y la cámara lleve 1,5 s sin que el usuario la toque (un solo temporizador cameraMotion.orbitGrace, que se reinicia si el coche se para o el usuario vuelve a arrastrar; también se reinicia al salir de órbita). Mientras corre, la cámara libre se queda exactamente donde está.
- Zoom conservado: al entregar órbita→persecución se siembra cameraMotion.chaseDist = orbit.dist y updateChaseCamera usa esa distancia en vez de 9,5/17 m; no se toca orbit.dist durante el retorno ni se vuelve al valor del modo después. Solo se resetea al cambiar de camMode (0↔1, o a conductor/cenital). La altura de persecución no cambia.
- Puertas de la v117 intactas: camMode 0/1, tiempo en vivo, |car._speedFwd| > 1 m/s, sin puntero activo, yaw finito, noclip fuera. Salida a menos de 0,05 rad con siembra de chaseYaw (sin salto de rumbo).
- Sin tocar: ningún otro módulo, BASE no regenerada (sigue en v114, etiqueta «3,3 MB»).
- Verificado: node --check OK en 14-camera.js; sonda en vivo nav 200, cero errores, HUD vivo; arnés Node con los números (90° 2,48 s de giro, 180° 4,43 s, gracia: con arranque a 0,5 s el giro empieza a ~2,0 s, pausa y reinicio al parar/arrastrar, zoom 25 m conservado, chaseYaw sembrado = yaw de órbita). Auditoría automática FAILED solo por el timeout crónico de captura (15 s; carga ~32 s). Sin verificación jugable: la suavidad real y el comportamiento en el teléfono los decide la prueba de Guille.

### Retorno automático de la cámara en marcha (v117; ~22:22–22:42; pedido de Guille «Necesito que la cámara se auto oriente cuando el usuario esté manejando, se ajuste desde atrás. Pero solo si está en marcha.»)
- En 14-camera.js, rama de órbita de updateGameCamera: con la cámara libre y el coche en marcha, orbit.yaw se desliza solo hasta el rumbo trasero del coche y ahí sale de la órbita y cae en la persecución en el mismo cuadro, sin corte.
- Puertas (todas AND): camMode 0 o 1 (persecución; no conductor ni cenital), tiempo en vivo (tmMode==='live'; no pausado, rebobinado ni avance), velocidad |car._speedFwd| > 1 m/s (≈3,6 km/h), ningún puntero activo en el canvas (_pointers.size===0; los pedales son elementos aparte y no cuentan), orbit.yaw finito. Noclip queda fuera porque su rama retorna antes.
- Suavizado: el mismo de la persecución, exponencial con constante 0,12 s (orbit.yaw += delta·(-expm1(-dt/.12)), dt clampado a 0,05); rumbo trasero desde view.quat igual que updateChaseCamera. Salida a menos de 0,05 rad (≈3°): siembra cameraMotion.chaseYaw = orbit.yaw y setOrbit(false), sin return — la persecución continúa desde el rumbo sembrado (el chaseYaw se anula cada cuadro en órbita porque mode!=='chase', así que la siembra es lo que retoma).
- Si alguna puerta falla, la cámara libre se queda exactamente donde está; el arrastre del usuario nunca pelea con el retorno.
- Sin tocar: ningún otro módulo (VD, física, audio, DVR intactos), BASE no regenerada (sigue en v114, etiqueta «3,3 MB»).
- Verificado: node --check OK en 14-camera.js; sonda en vivo nav 200, cero errores de consola, cero excepciones, HUD vivo, captura con la persecución detrás del SUV; inspección independiente en fuente confirmó las 5 puertas, el suavizado, la siembra y el fall-through verbatim, sin desviaciones; arnés Node del suavizado: desde 90° de desvío sale de órbita en 25 cuadros (~0,42 s) y la persecución asienta el resto en ~28 cuadros. Auditoría automática FAILED solo por el timeout crónico de captura (15 s; carga ~32 s), contenido y seguridad limpios. Sin verificación jugable: la suavidad, las puertas en pausa/conductor/cenital/noclip y la ausencia de salto las decide la prueba en el teléfono de Guille.

### Reemplazo total con el repo (v116; ~20:39–20:58; pedido de Guille «Haz un pull de los nuevos commits» + «Puedes reemplazar todo lo local con todo el repositorio actualizado en github», sin análisis)
- El vivo pasa a ser el repo entero, head 767686c9 «so many improvements» (7.069 agregadas / 5.645 borradas): 111 archivos instalados byte a byte (SHA 111/111 contra el árbol de GitHub, cero diferencias), 37 módulos JS (16 originales + vehicle-dynamics + 21 nuevos: splits de 04/06/10/13/14/15 y nuevos 03-weather, 07-wind-dust, 08-vehicle-lamps, 09-tyre-heat, 10-engine-audio, 14-camera, 15-replay-effects, 15-time-ui), 6 GLB, 24 texturas, 33 audios (17 + 16 WAV grabados nuevos), three r186, WASM, CSS, index.html, package.json + lock, README.
- Incluye las optimizaciones 62a3eb2 (resolución adaptativa renderScale, baja hasta 70% y sube sola; optimización del pipeline de daños; caché del tinte de barro en ruedas) y lo nuevo de 767686c9 (clima, luces, calor de neumáticos, sonidos de motor grabados por vehículo).
- La copia BASE descargable NO se tocó (sigue en v114, etiqueta «3,3 MB»).
- Verificado: node --check OK en los 37 módulos; probe en vivo nav 200, cero errores de consola, cero excepciones, arranque completo («Listo»), HUD vivo (0 km/h, 850 rpm). Auditoría automática FAILED solo por el timeout crónico de captura (15 s; la página tarda ~31 s), contenido y seguridad limpios.
- Sin verificar: rendimiento y juego real en el teléfono de Guille (decide); el probe mostró tex 17/17 frente a 21/21 del build anterior — puede ser el nuevo conteo de 01-assets.js; confirmar en el teléfono que las texturas cargan completas. La ley de carteles y el VD no se revisaron en esta ronda por orden de Guille (sin análisis).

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
