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
    ├── js/                           # 16 módulos (01-assets … 15-time + vehicle-dynamics)
    ├── vendor/three.min.js           # three.js r186
    ├── wasm/physics-kernel.wasm
    ├── models/                       # 6 GLB: rally, suv, truck, f1, minivan, kerb_straight
    ├── textures/                     # 23 texturas (fotos reales, ver créditos)
    └── audio/                        # 17 audios (motores, barro, rocas, colisiones)
```

Los módulos se cargan en orden desde `index.html`; `01-assets.js` carga cada textura, modelo y audio una sola vez como archivo real. Las texturas se cargan vía `fetch` → blob (`texLoad`), nunca con `TextureLoader`/`<img>`.

## Copia de revisión en un solo HTML

`assets/mud-vehicle-physics-demo-BASE-un-solo-archivo.html` es la versión recortada del juego en un solo archivo, pensada para revisión: los 16 módulos inline, three.js r186 inline, solo los 5 GLB de los vehículos en base64, sin texturas ni audios (render plano mínimo). Cada recorte está marcado con comentarios `VERSIÓN BASE` que explican cómo restaurarlo.

## Versión

Código vivo **v114** (artefacto v115; la única diferencia es la etiqueta del menú que muestra el tamaño de la copia: «3,3 MB»). Incluye la fusión de optimización 10.5.0 (v112), las texturas de Laguna Seca y los pianos 3D (v113) y la ley de anclaje de carteles 110 (v114).

## Controles

- Conducir: `W`/`A`/`S`/`D` o flechas (en móvil: pedales en pantalla). `Espacio`: freno de mano.
- Cámara lenta: `T` (0,50× → 0,25× → 1×) o el control del panel.
- Tiempo: `J` rebobinar, `L` avanzar, `K` pausa/reanudar, `H` ciclo de cámara lenta. Botón de reloj de arena en móvil (órbita de controles alrededor).
- Cámara: arrastrar para orbitar; botón de cámara para noclip; botón de cámara de conductor.
- Menú `☰`: vehículo, neumáticos, tracción, diferenciales, caja de cambios, controles, rendimiento, situaciones, copia de revisión.
- `R` o botón ↺: restablecer el vehículo. `🔧 Reparar`: repara daños y revive el motor.

## Créditos

- Texturas: Poly Haven, CC0 (Brown Mud 02, arena, pasto, asfalto, cemento, tierra, Asphalt Track, Grass Ground y demás).
- Pianos 3D del circuito: 3DAssets.dev, CC0 (pack «Formula Race Cars and Grand Prix Circuit»).
- Modelos de vehículos: «Formula Racer» de vinish.dev, CC BY 4.0; minivan de Neill Bogie, CC BY 4.0.
- Sonidos: Freesound, CC0, salvo la grabación del motor F1 de rfhache, CC BY 4.0.
- Contorno de Laguna Seca: Will Pittenger, CC BY-SA 3.0.
- Foto del vano motor: Wikimedia Commons, CC0. Foto de los bajos del vehículo: Agravain, CC BY-SA 3.0.
