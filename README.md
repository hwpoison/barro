# Barro — Simulador de conducción y colisiones en barro

Simulador de conducción con física real en barro, agua, arena, pasto, cemento y asfalto. El vehículo se hunde, derrapa, se abolla como en BeamNG, puede volcarse, perder ruedas, quedarse sin motor, y todo queda grabado: se puede rebobinar hasta 30 segundos y ver (o reescribir) el pasado.

## Cómo ejecutarlo

El juego carga sus modelos, texturas y sonidos con `fetch`, así que **no abre con `file://`**. La forma prevista es con npm:

```bash
npm install
npm run dev
```

y abrir http://localhost:5173 en el navegador. Alternativa sin npm: cualquier servidor estático, por ejemplo `python3 -m http.server 8000` y abrir http://localhost:8000. En el repo, también se puede activar **GitHub Pages** (Settings → Pages → Deploy from a branch, carpeta raíz) y jugar desde la web.

## Contenido

- 5 vehículos: buggy, SUV, pickup, Fórmula 1 y minivan, cada uno con su física, su caja de cambios y su sonido.
- 3 circuitos: mapa de origen (barro, río, rampas de salto, pista perimetral de cemento), recta de velocidad de 2 km con tope al final, óvalo peraltado y circuito estilo Laguna Seca (con la horquilla y el Corkscrew).
- Física general y emergente, nada hardcodeado por pares: dinámica vehicular Pacejka, terramecánica de Bekker (el suelo se hunde y se deforma con volumen conservado), un solo motor de cuerpos rígidos con impulso y fricción de Coulomb para rocas, conos, carteles y el coche, daños BeamNG (abolladuras dinámicas, chasis que se dobla y se rompe, piezas que se desprenden, motor que muere).
- Grabadora DVR: 90 segundos a 30 capturas por segundo, con interpolación. Rebobinar, avanzar, pausa, bifurcar el pasado y seguir jugando desde ahí; el sonido sigue a la grabadora (al revés al rebobinar, más rápido al avanzar).
- Panel de Situaciones: rocas que caen sobre el coche, lluvia de rocas, vuelco, motor muerto, perder una rueda, y más.
- Cámara lenta (0,05×–1,00×), cámara libre/noclip, cámara de conductor, minimapa.

## Estructura del proyecto

```
barro/
├── index.html                        # punto de entrada
├── README.md
├── TODO.md                           # historial de rondas y pendientes
├── CHANGELOG.md                      # registro de cambios por versión
└── assets/
    ├── mud-vehicle-physics-demo-BASE-un-solo-archivo.html  # copia de revisión en un solo HTML (ver abajo)
    ├── css/main.css
    ├── js/                           # scripts del juego agrupados por sistema
    ├── vendor/three.min.js           # three.js r186
    ├── wasm/physics-kernel.wasm
    ├── models/                       # 6 GLB: rally, suv, truck, f1, minivan, kerb_straight
    ├── textures/                     # 23 texturas (fotos reales, ver créditos)
    └── audio/                        # 17 audios (motores, barro, rocas, colisiones)
```

Los módulos se cargan en orden desde `index.html`; `01-assets.js` carga cada textura, modelo y audio una sola vez como archivo real. Las texturas se cargan vía `fetch` → blob (`texLoad`), nunca con `TextureLoader`/`<img>`.

- `04-scene.js` configura el renderer. Los scripts `04-*-render.js` dibujan terreno, pistas y agua. `03-terrain.js` define las superficies físicas y `04-tyre-marks.js` lleva las huellas.
- `06-rigid-bodies.js` resuelve contactos e impulsos. `06-damage.js` aplica los daños, `06-bodywork.js` construye la chapa deformada y `06-scenery.js` registra los objetos del mapa.
- `14-main.js` coordina cada fotograma y llama a `14-camera.js` para encuadrar el vehículo.
- `15-time.js` graba y restaura la simulación. `15-replay-effects.js` se ocupa de partículas, humo y olas, y `15-time-ui.js` maneja los controles y el reloj.

## Copia de revisión en un solo HTML

`assets/mud-vehicle-physics-demo-BASE-un-solo-archivo.html` es la versión recortada del juego en un solo archivo, pensada para revisión: los 16 módulos inline, three.js r186 inline, solo los 5 GLB de los vehículos en base64, sin texturas ni audios (render plano mínimo). Cada recorte está marcado con comentarios `VERSIÓN BASE` que explican cómo restaurarlo.

## Versión

Código vivo **v114** (artefacto v115; la única diferencia es la etiqueta del menú que muestra el tamaño de la copia: «3,3 MB»). Incluye la fusión de optimización 10.5.0 (v112), las texturas de Laguna Seca y los pianos 3D (v113) y la ley de anclaje de carteles 110 (v114).

## Circuitos y cámara

La recta, el óvalo y Laguna Seca cargan mallas alrededor de la cámara y adelantan la carga en la dirección de marcha. Las texturas de Laguna Seca se solicitan al llegar al sector. El mapa de la pista señala la salida y el Corkscrew, y Situaciones permite empezar en la recta de meta o en la aproximación al Corkscrew.

En el Fórmula 1, el alerón delantero, el trasero y el piso generan carga sobre ambos ejes según la velocidad, la altura de la carrocería y los daños. La vista de conductor y la de persecución adaptan su campo visual al formato de pantalla.

## Clima

El panel **Clima** permite elegir sol, nubes o lluvia, ajustar la hora solar y configurar el viento en km/h y su procedencia. La trayectoria del sol usa la latitud de Laguna Seca y la declinación aproximada de verano. Con el reloj activo, el sol avanza 24 veces más rápido que en tiempo real. La lluvia se acumula y se seca por material a un ritmo ajustado para las sesiones de juego. El viento modifica el aire que recibe el coche, incluidos el arrastre y la carga aerodinámica del Fórmula 1.

## Controles

- Conducir: `W`/`A`/`S`/`D` o flechas (en móvil: pedales en pantalla). `Espacio`: freno de mano.
- Cámara lenta: `T` (0,50× → 0,25× → 1×) o el control del panel.
- Tiempo: `J` rebobinar, `L` avanzar, `K` pausa/reanudar, `H` ciclo de cámara lenta. Botón de reloj de arena en móvil (órbita de controles alrededor).
- Cámara: arrastrar para orbitar; botón de cámara para noclip; botón de cámara de conductor.
- **Mandos del vehículo** (menú `☰`): encendido, luces y freno de estacionamiento donde estén instalados. El SUV tiene balizas y el Fórmula 1 tiene luz de lluvia y limitador de boxes.
- Menú `☰`: vehículo, neumáticos, tracción, diferenciales, caja de cambios, controles, rendimiento, situaciones, copia de revisión.
- `R` o botón ↺: reparar y volver a la salida del mapa o superficie seleccionada. La disposición de paneles, las opciones y la salida seleccionada se guardan localmente en el navegador. `🔧 Reparar`: repara daños y revive el motor.

## Créditos

- Texturas: Poly Haven, CC0 (Brown Mud 02, arena, pasto, asfalto, cemento, tierra, Asphalt Track, Grass Ground y demás).
- Pianos 3D del circuito: 3DAssets.dev, CC0 (pack «Formula Race Cars and Grand Prix Circuit»).
- Modelos de vehículos: «Formula Racer» de vinish.dev, CC BY 4.0; minivan de Neill Bogie, CC BY 4.0.
- Motores (Freesound, CC0, fragmentos editados)
  - Miniván: [Ford Transit al ralentí, joeffl](https://freesound.org/people/joeffl/sounds/842194/) y [Ford Transit en marcha, Mullumbimby](https://freesound.org/people/Mullumbimby/sounds/622829/).
  - SUV: Honda CR-V, AndrewAlexander ([ralentí](https://freesound.org/people/AndrewAlexander/sounds/369054/), [aceleración](https://freesound.org/people/AndrewAlexander/sounds/369048/)).
  - Camioneta: [Ford F350 diésel, DAVESTALKER](https://freesound.org/people/DAVESTALKER/sounds/443319/).
  - Buggy: [Car Go Fast!, Beetlemuse](https://freesound.org/people/Beetlemuse/sounds/678961/), adaptado al vehículo ficticio.
  - Fórmula 1: Ears68 ([Red Bull Renault V8](https://freesound.org/people/Ears68/sounds/181187/), [Gran Premio de Australia 2012](https://freesound.org/people/Ears68/sounds/150337/)).
- Impactos (Freesound, CC0, fragmentos editados): colisión Peugeot 406/Ford Ka de PauliusI ([exterior](https://freesound.org/people/PauliusI/sounds/346299/), [interior](https://freesound.org/people/PauliusI/sounds/346300/)), [puerta de coche de Sadiquecat](https://freesound.org/people/Sadiquecat/sounds/832395/), [chatarra cayendo de SamsterBirdies](https://freesound.org/people/SamsterBirdies/sounds/587443/) e [impacto de madera de Anthousai](https://freesound.org/people/Anthousai/sounds/406271/).
- Banco de sonidos elegido por el jugador (2026-11-30, módulo `10-sfx.js`, archivos en `assets/audio/sfx/` con el recorte elegido ya aplicado): CC0 — Nox_Sound (522225, ralentí SUV), ibirdfilm (128160) y kyles (637514, diésel del camión; 637197, rodadura en barro), Hanbaal (178666, buggy), DeVern (349922, bocina), derjuli (824119, motor eléctrico), squareal (237375, choque fuerte), AardsReal (842171, clang ligero), OBXJohn (251661, grava), cookies+policy (563021, salpicadura), shelbyshark (501243, lluvia ligera; 501242, trueno), mario1298 (181252, viento suave) y craigsmith (438869, viento fuerte; 438866, viento de desierto), todos de Freesound. Con atribución — rfhache (44767, arranque F1, CC BY 4.0), CGEffex (99960, choque con vidrio, CC BY 4.0), Benboncan (103632, clang fuerte, CC BY 4.0), murkertrer (395445, doblez corto, CC BY 4.0), ItzelCruz (557159, doblado de chapa, CC BY 3.0), Czarcazas (330800, rotura de vidrio, CC BY 3.0), LoafDV (714397, raspado, CC BY 4.0), digifishmusic (35111, golpe de carrocería, CC BY 4.0), jjhouse4 (203039, suspensión, CC BY 4.0) y DWOBoyle (136971, lluvia fuerte, CC BY 4.0), todos de Freesound.
- Segunda ronda del banco (2026-11-30, variantes que alternan por comportamiento + derrape, asfalto y arena): CC0 — CogFireStudios (420356, choque fuerte), jasonLON (125404, clang ligero), unfa (221528, rotura de vidrio), SoundDesignForYou (697758, raspado), mandymatz (424031, golpe de carrocería), _stubb (389630) y leonelmail (504626, suspensión), ahill86 (207139) y bengomori (381698, salpicadura), OBXJohn (251662) y TRP (577504, grava), kyles (637196, barro), orlandorizo (591079, asfalto), Irmsch (750595, arena), craigsmith (481668) y audible-edge (71739, 76804, derrape), todos de Freesound. Con atribución — Halleck (121658, golpe metálico fuerte, CC BY 4.0), Benboncan (78488, raspado, CC BY 4.0), theshaggyfreak (276271, golpe de carrocería, CC BY 4.0), omnisounddesign (336847, rodadura en grava, CC BY 4.0) e YleArkisto (454687, derrape fuerte, CC BY 4.0), todos de Freesound.
- Tercera ronda del banco (2026-11-30, los acelerones V8 que faltaban): marcelweiss (505321, acelerón V8 S63 AMG, CC0) y jimmygu3 (369486, acelerón V8 Lotus, CC BY 4.0), todos de Freesound.
- Contorno de Laguna Seca: Will Pittenger, CC BY-SA 3.0.
- Foto del vano motor: Wikimedia Commons, CC0. Foto de los bajos del vehículo: Agravain, CC BY-SA 3.0.
