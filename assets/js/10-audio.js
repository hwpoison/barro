/* ======== 10 · AUDIO — SFX y loops CC0: motor, barro, agua, impactos y ambientes ======== */
'use strict';
/* AUDIO — real recorded sound, all CC0 (sources in the header of the
   original 06-audio.js and in the panel credits). The files live in
   assets/audio/ in the project and are fetched from the same origin
   and decoded with embedBytes (01-assets):
   - Engine: diesel truck idle loop (Freesound / ReadeOnly, 6.07 s).
     Waveform check (why it used to knock under acceleration): the
     raw file's wrap jump |x[0]-x[last]| is 0.105 against a median
     sample-to-sample delta of 0.016 — a real step, i.e. a click at
     every wrap; and the old rate range topped at 2.19x, which wraps
     the 6.07 s loop every ~2.8 s and spins the ~7 Hz combustion
     pulses up to ~15 Hz, so accelerating produced a rhythmic
     knocking/clatter. Fixes: the decoded buffer is crossfaded into
     a seamless loop offline (makeLoopSeamless), playbackRate is
     capped at ~1.5x (RPM is carried more by the lowpass and gain),
     and the lowpass opens less far. If that file ever failed to
     decode, the 38 s qubodup idle takes its place. A soft diesel
     rev one-shot (chlund, CC0 — see the rev-replacement note
     below; the old Dodge rev was removed at the user's request)
     plays on engine start and on hard launches.
   - Ambience: seamless forest + wind loops (SpritePilot, CC0) always
     on at low volume; the river loop is gained by distance to the
     river band.
   - Mud/water: the splash sample (adiantheman) has a huge onset
     transient (measured: max sample step 0.782 at 0.029 s, peak
     0.975, energy decaying 0.20 -> 0.03 RMS), so retriggering it
     every 0.55 s while churning mud — the old scheme — was a loud
     knock ~twice a second, only in mud (reported by the user as
     "golpeteo solo cuando piso el barro"). Now mud/water churn is a
     continuous loop: the attack is cropped off and the body is
     crossfaded seamless (makeLoopSeamless), played through a gain
     that follows slip smoothly, so it sloshes instead of knocking.
     The one-shot remains only for plunging into water, softened
     (starts past the transient, gain capped).
   - Churned mud: its own continuous loop (ahill86 «MudSquelch»,
     CC0), separate from the water splash loop: the gain follows
     mud slip, wheel sinkage and throttle, swelling when the
     vehicle is stuck and digging itself in.
   - Collisions: three tiers by normal impact speed, played from
     damageAt() (which already gates <2.2 m/s and 0.18 s between
     hits, so no per-substep retrigger): light tap = tm1000
     «Skillet Hit», medium = newagesoup «med-metal-hit-05», heavy =
     squareal «Car Crash»; a torn-off part or lost wheel adds
     moxobna «crash.wav». All CC0 (Freesound), embedded like the rest.
   - EQ + latency pass (measured with ffmpeg astats/silencedetect and
     sample-level onset analysis, files re-processed and re-embedded;
     engine idle ReadeOnly is the loudness reference, RMS -20.4 dB,
     left untouched): the detach crash was the worst on both counts —
     RMS -12.5 dB with peaks at +2.6 dB (clipping, ~12 dB hotter than
     the engine at full load through its playback gain) and its real
     transient only arrived 0.51 s into the file (first 0.5 s is a
     quiet scrape at RMS -44..-36 dB), which was the perceived delay.
     Now: head trimmed to the transient (onset 0.02 ms), peak capped
     at -1 dB, RMS -18.0. Also trimmed: hit-medium head 92 -> 3 ms,
     hit-light 50 -> 2 ms, fallback idle 98 -> 3 ms, crash-heavy tail
     0.87 s of silence, churn head 46 -> 5 ms. Peaks that clipped are
     now capped at -1 dB (rev +2.7 -> -1.1, churn +3.2 -> -1.0,
     crash-heavy +0.3 -> -1.0). Levels rebalanced against the engine:
     fallback idle matched to the reference RMS, splash -2.5 dB,
     wind -6 dB (it measured 10 dB hotter than the forest loop at a
     lower playback gain), river -3 dB, hit-light raised to RMS
     -28.4 with its peak at the ceiling. The playback path itself
     added no decode delay (all buffers decode once at init, one-shots
     start(0) from memory); the churn gain smoothing was tightened
     (0.16 -> 0.10 s water, 0.14 -> 0.08 s mud) so the loops answer
     faster without retriggering transients.
   - Surge pass (the "acelerones" at constant throttle, measured):
     the playback path had no discrete steps (rate/filter/gain
     already used setTargetAtTime) and car.rpm itself is smooth, but
     two measured defects made the engine note pulse. (1) The idle
     loop seam: the recording's combustion pulses run at 141 ms
     (7.1 Hz) and the old 5.667 s loop is 40.2 pulse periods, so the
     crossfade blended two uncorrelated pulse trains (correlation
     0.091) and the pulse intervals crossing the wrap measured
     [150, 240, 120] ms — one pulse dropped/merged every wrap, a
     stumble every 5.7 s at idle rate and every ~3.9 s at full-load
     rate. The engine loop now uses a phase-aligned length of
     5.389 s (correlation 0.286; seam-crossing intervals a regular
     [120, 120, 120] ms).
   - Loop-seam pass 2 (autocorrelation re-measurement): the ReadeOnly
     envelope's combustion cycle measures 140 ms (autocorrelation
     peaks at 70/140 ms, corr 0.54/0.52). A fine search over start
     offsets (1 ms steps) and cycle-multiple lengths found the best
     head/continuation seam correlation this recording offers at
     start 0.012 s, length 5.46 s = 39 cycles (corr 0.299, vs 0.286
     for the old 5.389 cut). The qubodup idle was measured as the
     alternative main loop and is LESS phase-coherent (best seam
     corr <= 0.15, plus a silent dropout near 23.4 s), so it stays
     as the fallback, unchanged. Just as important as the point:
     the seam crossfade shrank from 0.40 s (~3 pulses, which smeared
     into a thump under playbackRate) to 0.07 s (half a cycle) in
     makePhaseLoop. Rendered-loop check with the same envelope-peak
     measurement as before: seam-crossing pulse intervals are now
     [155, 145] ms against a 140 ms median (was [105, 105] ms with
     the 5.389 s / 0.40 s setup) — no dropped or doubled pulse at
     the wrap, at idle rate or at the ~1.5x full-load rate. The fallback idle's wrap is ~37 s away and
     its pulses don't correlate at any offset (best 0.06), so it
     keeps the plain crossfade. (2) rpm/load wobble: the rpm target
     follows driven-wheel speed and the audio `load` follows the raw
     maximum wheel slip; both oscillate with the slip/grip cycle in
     mud, and the old single 0.10 s smoothing passed that wobble
     into pitch, gain and filter. updateAudio now low-passes rpm
     (0.25 s) and load (0.35 s) on the audio side before driving the
     three parameters. (The physics limiter only bites within
     250 rpm of the redline and gear shifts dip torque for 0.15 s —
     discrete events, not this constant-throttle pulsing; physics
     untouched.)
   - Double-rev pass (the "2 acelerones", measured per file): the
     user's hypothesis was right about the rev one-shot. Envelope
     measurement (100 ms RMS) of engine-rev-dodge-hq.mp3 (7.62 s):
     quiet crank/idle head at ~-41 dB until 1.3 s, REV #1 peaking
     -15 dB at 2.0 s, a valley back to ~-30 dB at 3.3 s, then REV #2
     peaking -14 dB at 3.9 s — TWO full acceleration events inside
     one file, so every hard launch (and the engine-start flourish)
     played two revs back to back over the loop. Both idle loops
     measured clean (flat -20/-21 dB, no swells). Fix: the file was
     trimmed to REV #1 only (1.02-3.42 s of the original, 0.25 s
     fade-out, peak -2.1 dB, RMS -19.9 dB) and re-embedded; its
     envelope is now a single swell (-43 -> -14 dB at ~0.95 s ->
     decay). The launch call's 1.15 s offset (which skipped the old
     file's quiet head) went back to 0. Second, smaller contributor,
     measured by replaying the gearbox logic in Node: at full
     throttle the auto box upshifts at ~46 and ~71 km/h, and each
     upshift drops the audio rpmX from ~0.74 to ~0.51 (rate
     1.28x -> 1.13x) before it climbs again — two pitch restarts
     inside one run-up. updateAudio now bridges upshifts: for
     ~1.3 s after an upshift the rpm low-pass falls with a 1.5 s
     time constant instead of 0.25 s, so the note glides down into
     the next climb instead of restarting (verified by replaying
     the shift logic at real physics/audio rates: the post-shift
     sag shrinks from 0.11-0.20 to 0.04-0.11 of rpmX and its fall
     rate from ~0.5 to ~0.12 rpmX/s). Physics untouched.
   - Mud-traverse pass: the squelch loop's old law needed wheel
     slip > 0.22 under throttle, so rolling THROUGH mud with grip
     (the common case when just passing through) was silent. The
     gain is now a continuous sum with no gates: a rolling term
     (ground speed x sinkage — displaced mud squelches even with
     no wheelspin) plus the churn term (slip under throttle,
     swelling when stuck), smoothed at 0.22 s both ways so it
     swells and fades instead of switching.
   - Deformation pass (this review): the traverse law still keyed
     on the MAX sink and MAX slip across wheels, so it could not
     tell deforming mud from merely sitting in it, and one wheel
     on a muddy edge sounded like four hub-deep. The gain now
     follows the REAL deformation under EACH wheel, summed over
     the four (total displaced mud): per wheel, (a) the positive
     rate of change of w.sink — the max of the Bekker sinkage and
     the carved rut depth, i.e. how fast the ground under that
     tyre is actually giving way right now, audio-side
     differentiated and smoothed at 0.15 s; (b) fresh press:
     sinkS ahead of the existing rut while moving = the tyre
     ploughing virgin soil; (c) dig under slip (w.dig x slip):
     wheelspin excavating. Plus the rolling term (speed x sink)
     and the slip churn term, both now per-wheel too. No gates:
     the only zero is no mud contact. Law measured by replaying
     the exact formulas at 60 Hz: parked settled in deep mud 0;
     sinking in on entry peaks 0.17 with NO throttle or slip and
     fades to 0 once settled; traversing shallow mud with grip
     0.14 on fresh soil vs 0.05 in its own carved rut; deep mud
     fresh 0.24 vs own rut 0.16; one wheel on a muddy edge 0.04;
     wheelspin on the spot (shallow) 0.29; stuck digging at full
     slip hits the 0.50 cap. Playback rate also rises slightly
     with the deformation aggregate, so active digging sounds
     busier than steady rolling.
   - Tyre rolling pass (this review): until now the ONLY rolling
     sounds were the mud squelch and the water churn — tyres were
     silent on grass, sand, dirt, asphalt and gravel. No new audio
     files: Freesound downloads need an account login and the
     royalty-free packs found forbid redistributing the raw files,
     so the rolling bed is REAL noise synthesized in code (a 4 s
     pink-ish noise buffer generated once at init, crossfaded
     seamless — zero fetch, zero extra bytes) and
     shaped per surface by three voices:
       roll  = noise -> lowpass -> gain. Carries the body of the
               sound; the cutoff IS the surface character (asphalt
               980 Hz hum, dirt 640, grass 430 soft swish, sand
               500 muffled, mud family 270-330 dull undertone kept
               deliberately low so it never doubles the squelch
               loop, riverbed 580 wet gravel).
       grit  = detuned noise -> bandpass (1.5-3 kHz) -> gain with
               a 13+29 Hz LFO flutter on top, i.e. crackle. Gravel
               dominates (0.36), then riverbed (0.20), sand (0.15),
               dirt (0.09); grass/asphalt ~0.
       squeal= noise -> narrow bandpass (~1 kHz, Q 9) -> gain,
               driven by VD's rho + slip angle on hard surfaces
               only (asphalt/dirt share), so a slide sings there
               and stays silent on grass/gravel/mud.
     Mixing is PER WHEEL: each contacting wheel votes for its own
     zone (w.terrain.zone) with weight = load (w.load / static
     load, clamped 1.5) x (1 - 0.75 x submersion, wading is the
     churn loop's job). Profile params are the weight-averaged
     mix, and the zone weights themselves are low-passed in JS
     (tau 0.15 s) while every gain/filter uses setTargetAtTime
     (0.12 s), so crossing a surface boundary crossfades over
     ~0.3 s with no cut, click or switch — two wheels can be on
     asphalt and two on grass and the mix is literally halfway.
     Gain law (measured by replaying the exact formulas in Node,
     full load, avgW = 1): speed factor sg = sstep(0.35,1.6,hv) x
     (hv/13)^0.75 with hv = ground speed; roll gain = 0.9 x
     profile x sg x avgW; the grit NODE base is the mixed grit x
     sg x avgW x 0.8, with the LFO depth (x 0.45, pre-0.8) fluttering
     it up and down on top — the crackle. At 30 km/h (node bases):
     asphalt roll 0.110 / grit 0.009, dirt 0.135 / 0.051, grass
     0.077 / 0.002, gravel 0.116 / 0.206 (fluttering roughly
     0.09-0.32), sand 0.129 / 0.086, riverbed 0.103 / 0.114, mud
     undertone 0.042 (squelch loop separately reaches 0.50). At
     10 km/h roughly x0.44, at 60 km/h roll caps at profile x 0.9
     (asphalt 0.153, gravel grit base 0.288). Parked or airborne:
     exactly 0. One wheel alone on gravel at 30 km/h: grit base
     0.051 (avgW 0.25) — loudness follows how much tyre is
     actually on the surface. Filter
     frequency also rises with speed (x0.82 at rest to x1.27 at
     16 m/s) and sinks darken it (x(1-0.22 x sinkN)). All three
     voices route through masterGain, so the mute silences them.
   - Rev replacement (user asked the start rev OUT entirely): the
     Dodge one-shot (canucklovingbrit) is gone — file and embed
     removed. Its place: ONE soft blip from chlund's CC0 recording
     of a Citroën Jumpy 2.0 HDI diesel (Freesound #500193, a van/
     SUV-class diesel, much closer to this vehicle than a Dodge
     truck). The full recording measures: start at 1.0 s, idle
     ~-25 dB, TWO rev blips (peaks -18.5 dB at 11.0 s and -17.0 dB
     at 11.9 s), stop at 16.4 s — so only the FIRST blip was taken
     (10.45-11.60 s of the preview), mastered +4 dB with a -1 dB
     limiter. The embedded file's own envelope (50 ms RMS) is a
     single swell: -21.6 -> -11.6 dB at 0.60 s -> decay to -39 dB,
     peak -1.1 dB, 1.15 s, 19.7 KB. Playback gains lowered too
     (start flourish 0.30 -> 0.22, hard launch 0.42 -> 0.30): it
     reads as a gentle diesel blip under the idle loop, not a
     shout. Credited in the panel as «rev diésel — chlund».
   - Slip audibility pass (user: "the slipping-mud SFX are not
     there, I can't hear them"): the wiring was intact (embed
     byte-identical to disk, decode + loop + gain all live), the
     sound was simply BURIED, by measurement: (1) the squelch
     sample itself is sparse transients over a near-silent bed —
     peak -1.0 dB but RMS -32.7 dB, ~12 dB under the engine
     reference (-20.4 dB); (2) the old law squared the slip term
     and capped at 0.50, so a hard dig reached ~0.34; (3) through
     the 650 Hz lowpass the result sat ~16 dB below the engine at
     full throttle — masked exactly while wheelspinning. Fixes:
     the sample was re-mastered with an upward power-curve
     compression (|x|^0.55, peak -1 dB) that lifts the bed without
     touching its character: RMS -32.7 -> -22.2 dB (+10.5 dB),
     re-embedded; the lowpass opened 650 -> 800 Hz; the slip term
     is now LINEAR in slip (churnI = (s-0.06)/0.90) with stronger
     weights, and the law is mg = clamp(0.16*rollA + 0.20*defA +
     0.52*slipA*(0.65+0.35*stuck), 0, 0.60). Measured by replaying
     the exact formulas: parked 0; traversing shallow mud with
     grip ~0.15; two wheels slipping (rear axle, sinkN 0.6) 0.24;
     stuck, four wheels at full slip digging (slipA 0.9, defA
     0.5) 0.57. At 0.57 the remastered sample plays at ~-27 dBFS
     against the full-load engine bed at ~-31 dBFS — the squelch
     now sits ON TOP of the engine while digging instead of 16 dB
     under it. Rolling/deformation terms unchanged in spirit, so
     traversing still sounds softer than digging.
   - Time-scale pass (esta ronda): el sonido sigue la escala de
     tiempo del juego. updateAudio persigue timeScale() con un
     paso bajo de ~0,16 s en audioRateScale y TODOS los loops
     continuos multiplican su playbackRate por ese factor —
     motor (con su lowpass oscureciéndose un poco al bajar),
     churn de agua, squelch de barro, rodadura de rocas y las
     tres voces de neumático con sus LFO de crujido — y auOneShot
     lo aplica a cada disparo (impactos, rocas, rev, salpicadura,
     motor muriendo). En cámara lenta (0,50× / 0,25×) todo suena
     más lento y grave; al volver a 1× regresa suave a lo normal,
     sin cortes ni saltos de tono. El ambiente (bosque/viento/
     río) NO se escala: es el entorno, no el vehículo.
   - DVR pass (esta ronda, pedido del usuario): el sonido sigue
     también a la GRABADORA (15-time, timeAudioRate):
       · PAUSA = SILENCIO TOTAL: una compuerta (timeGate, en
         serie tras masterGain) se cierra a 0 y auOneShot se
         suprime — pausado todo, no se escucha nada, ni loops ni
         disparos ni ambiente; los loops siguen corriendo mudos
         debajo, así al reanudar el sonido vuelve al instante.
       · REBOBINAR = SONIDO A LA INVERSA: playbackRate negativo
         no es portable (Chrome/Safari no lo reproducen en
         fuentes de buffer), así que cada loop continuo principal
         (motor, churn de agua, squelch, rodadura de rocas) tiene
         una SEGUNDA fuente con el buffer INVERTIDO (reverseBuffer,
         copia canal a canal al inicializar) y updateAudio funde
         entre la voz normal y la invertida (revMix) según el
         signo de la tasa, con la magnitud = velocidad del
         recorrido (la misma rampa 0,30×→6× de scrubRate).
       · AVANZAR = MÁS VELOZ: la magnitud de la tasa multiplica
         los playbackRate como la cámara lenta pero hacia arriba
         (hasta 6×): avanzar rápido suena rápido.
       · El ambiente se funde a 0 durante el recorrido (es el
         entorno en vivo, no la grabación) y vuelve en vivo.
     Y el ARRANQUE del audio se corrigió en la raíz: initAudio se
     disparaba con un listener de pointerdown en fase de BURBUJA
     sobre window, pero TODOS los controles de manejo (pedales,
     direccionales, freno de mano — bindTouch — y los botones de
     acción — bindTapBtn/bindHoldBtn) hacen stopPropagation()
     sobre su pointerdown, así que el gesto de manejar nunca
     llegaba al listener: el juego arrancaba mudo y el sonido
     solo nacía con un toque que sí burbujeaba (un clic de panel
     o de los controles de tiempo, típicamente). Ahora el
     listener va en fase de CAPTURA: corre en window antes de
     bajar al objetivo, inmune a cualquier stopPropagation, y el
     primer gesto — pedal, botón o lo que sea — arranca el audio.
   - Pase de raíz DVR-2 (el usuario: «sigue sin funcionar» tras
     el pase anterior; las tres fallas se reproducen en el grafo
     real, no en la simulación de fórmulas):
       (1) ARRANQUE: el desbloqueo solo escuchaba pointerdown /
           touchstart / keydown. Pero bindTouch (pedales,
           direccionales, freno de mano, subir/bajar noclip) hace
           preventDefault() sobre su pointerdown, así que esos
           gestos NUNCA producen click ni touchend; el Menú
           (onclick, sin preventDefault) y el botón de pausa de la
           órbita (bindTapBtn, sin preventDefault) SÍ. En el
           WebView del teléfono el desbloqueo efectivo del
           AudioContext llega con click/touchend, no con el
           pointerdown en captura — por eso el sonido «recién se
           escucha cuando abro el menú»: era el único gesto cuyo
           click llegaba. Corrección: auGesture escucha TODOS los
           eventos de activación (pointerdown, pointerup,
           touchstart, touchend, click, keydown) en captura, y
           updateAudio reintenta resume() con la activación
           persistente (sticky) del documento: tras CUALQUIER
           interacción real, el sonido arranca a más tardar en el
           siguiente cuadro, venga el gesto de donde venga.
       (2) PAUSA: la lógica de silencio vivía DESPUÉS del
           «if(!audioReady||!engSrc)return» de updateAudio: con el
           motor aún sin decodificar (o fallado), la compuerta ni
           se aplicaba y el ambiente — que arranca por su cuenta —
           seguía sonando en pausa. Y la compuerta era solo una
           ganancia más. Corrección: el modo de tiempo, la
           compuerta y el nuevo enforcement se calculan ANTES de
           ese return, y en pausa updateAudio SUSPENDE el
           AudioContext entero (audioCtx.suspend()): el contexto
           deja de renderizar y NINGÚN nodo puede sonar, esté
           cableado como esté — verificado en el grafo: hay una
           sola conexión a destination (timeGate) y las 10
           conexiones de fuentes van a masterGain, así que la
           suspensión es una garantía estructural, no una cadena
           de ganancias bien portada. Al salir de la pausa se
           reanuda (resume) desde el mismo enforcement.
       (3) RECORRIDO INAUDIBLE: la tasa de audio heredaba la
           rampa VISUAL de precisión (arranca en 0,30×) y encima
           un paso bajo propio de 0,16 s: en los mantenimientos
           cortos reales (1–2 s) el sonido se ALENTABA en las dos
           direcciones — avanzar sonaba más lento, no más rápido —
           y las voces de NEUMÁTICO (ruido generado, no reversible
           y a menudo lo más fuerte del mix) seguían sonando hacia
           adelante a esa tasa, tapando a las voces invertidas.
           Corrección: en recorrido la magnitud de audio es
           max(1, |tasa|) aplicada SIN paso bajo extra (la rampa
           ya es continua) y capada a 3× (a 6× el loop de 5,46 s
           se vuelve un zumbido de 40 Hz, no un motor más veloz);
           la dirección se oye desde el primer cuadro (invertido
           a ≥1× al rebobinar, hacia adelante a ≥1× al avanzar) y
           las voces de neumático se callan durante el recorrido
           para no contradecirla — el sonido del viaje en el
           tiempo lo llevan las cuatro voces reversibles (motor,
           churn, squelch, rodadura de rocas).
   - Pase GENERAL DVR-3 (el usuario: «que el motor de sonido,
     durante el rebobinado o avance aplique a TODA la simulación;
     no escucho el reversing ni el forward de los choques y
     demás; que sea algo general»): el pase DVR anterior solo
     transformaba los LOOPS principales — los disparos (choques,
     impactos, rocas, salpicaduras, rev, motor muriendo) se
     SUPRIMÍAN fuera del vivo, y durante el recorrido la física
     no corre, así que ningún disparo nuevo nace: por eso no se
     oía ningún choque ni al revés ni acelerado. Ahora el
     mecanismo es UNO SOLO y general, en dos piezas:
       (1) EMISOR ÚNICO auEmit(buf, g, rate, off, signo, mag):
           TODO one-shot del juego sale por ahí. Hacia adelante
           multiplica la tasa por la magnitud vigente; a la
           inversa reproduce el buffer INVERTIDO (auRevBuf, caché
           por buffer: cualquier muestra presente o futura se
           puede dar vuelta sin código nuevo). En vivo, auOneShot
           lo llama con la escala de cámara lenta de siempre.
       (2) BITÁCORA DE EVENTOS: en vivo, cada disparo queda
           registrado con su instante de simulación (auLogEvent);
           la grabadora (15-time, dvrScrub) despacha los eventos
           que el cursor CRUZA en cada cuadro — auScrubEvents —
           por el mismo auEmit: rebobinando suenan a la inversa
           (en orden inverso: lo último que pasó, primero) y
           avanzando suenan más veloces, con la misma ley de
           magnitud que los loops (max(1,|tasa|), cap 3×). La
           bitácora se poda con la ventana de 90 s, se trunca en
           la bifurcación de play y se limpia con la historia.
           El «motor muriendo» (playEngineDying) se factorizó a
           auDyingSound(signo, mag, escalaDuración) y su evento
           viaja en la bitácora como los demás.
       (3) LOOPS: el fundido direccional (auApplyDirMix) ya no
           nombra cuatro loops: itera el REGISTRO auDirVoices,
           donde se anota todo loop continuo al nacer — motor,
           churn, squelch, rodadura de rocas y AHORA TAMBIÉN el
           ambiente (bosque/viento/río ganan voz invertida vía
           auLoop y dejan de fundirse a 0 en el recorrido: son
           audio de la simulación y siguen la ley normal, con la
           dirección fundida por revMix). Las voces de NEUMÁTICO
           dejan de callarse durante el recorrido: son ruido
           generado — estadísticamente idéntico al revés, sin
           dirección que invertir — y siguen la ley general de
           tasa y mezcla con el estado restaurado, como todo.
     Ningún efecto futuro queda fuera: un disparo nuevo pasa por
     auOneShot (emisor + bitácora) y un loop nuevo se registra en
     auDirVoices; el viaje en el tiempo los transforma a todos
     sin tocar su código.
   - Pase de COHERENCIA TEMPORAL (esta ronda; el usuario: «entre
     backward y forwards, luego algunos sonidos dejan de
     funcionar»): la causa no estaba en el grafo de audio sino en
     los ENFRIAMIENTOS de los disparos, que viven FUERA de este
     módulo y se miden en simTime — lastHit (06-damage, compartida
     con el raspado de pared de 03-terrain), car._lastSlam y
     car._lastLandSnd (11-physics), y por cuerpo o.lastThud,
     o.lastCar y rock._sndT (06-damage). NINGUNO forma parte de la
     foto de la grabadora (fr.car / fr.bodies no los capturan) ni
     se reinicia al bifurcar: al rebobinar N segundos y reanudar
     EN VIVO desde el pasado (play o pedales), simTime volvía a
     correr N segundos antes pero las marcas quedaban con sus
     valores de la línea descartada — EN EL FUTURO de la línea
     vigente — y cada compuerta calculaba un transcurrido
     NEGATIVO: cerrada hasta que el tiempo de simulación volvía a
     alcanzar la marca vieja. Resultado medido en el código: hasta
     ~30 s de manejo (la profundidad del retroceso) sin sonidos de
     choque, de roca ni de aterrizaje, mientras los loops por
     cuadro (motor, churn, barro, neumáticos) seguían sonando —
     «algunos sonidos dejan de funcionar», exactamente. La
     consolidación es UN invariante con UN solo punto de
     enforcement, auFixTimelineStamps al principio de updateAudio
     (antes del retorno de pausa y del corte por audioReady, junto
     al enforcement de modo del pase DVR-2): ninguna marca de
     enfriamiento puede vivir en el futuro de la línea temporal
     vigente — si simTime retrocedió desde el cuadro anterior
     (recorrido o primer cuadro tras bifurcar), toda marca que
     quede por delante de simTime vuelve a −9, el centinela de
     «nunca» que ya usan todas las compuertas. Los módulos de
     física y daño no se tocan: sus compuertas siguen igual en
     vivo continuo, y el invariante las sana en cualquier salto
     temporal, presente o futuro.
   - Pase SONIDO REAL F1 (esta ronda; el usuario: «busca sonidos
     reales en internet para el motor de la F1»): la voz del
     Fórmula 1 deja de ser la síntesis de makeF1EngineBuffer y
     pasa a ser una GRABACIÓN REAL de un motor de F1: «F1 BR 06
     Engine Starts» de rfhache (Freesound #44771, CC BY 4.0 —
     crédito en el panel Controles), un V8 2,4 de la parrilla de
     Brasil 2006. De esa grabación se tomó el tramo de régimen
     CONSTANTE (medido por FFT/autocorrelación: cigüeñal clavado
     en 123,67 Hz = 7 420 rpm reales, pulso de escape a
     494,7 Hz, RMS estable 0,078-0,098 durante ~3,5 s) y se
     construyó fuera de línea un bucle SIN COSTURA de 300 ciclos
     de cigüeñal (2,426 s): búsqueda de fase como la del diésel
     (mejor correlación de costura 0,777, contra 0,299 del
     ralentí diésel; el período del pulso cruzando la costura se
     mantiene en 1,88-2,04 ms sin pulso perdido ni duplicado),
     crossfade de 1 ciclo y masterización suave a RMS 0,097 (el
     nivel del ralentí diésel de referencia). El archivo vive en
     assets/audio/engine-f1-rfhache.ogg (56 KB, Vorbis: la
     decodificación conserva la longitud EXACTA de 106 979
     muestras, así que el bucle no gana el relleno que un MP3
     metería en la costura) y carga por auDecode/fetch como todo
     el audio: cero fetch externo en runtime. La ley de tasa
     mapea el régimen del juego al de la grabación: rate
     0,62 + rpmX·1,20 (+ carga) — en ralentí suena a ~4 600 rpm
     reales y en el corte (rpmX 1) a 1,82× = ~13 500 rpm, el
     corte exacto del spec; todo lo demás se conserva tal cual:
     la tasa sigue a la escala de tiempo (ts), la voz INVERTIDA
     registrada en auDirVoices suena al rebobinar, ahogado o
     muerto se desploma (engOff) y auDyingSound muere con ESTE
     buffer (1,15× → 0,22×, filtro desde 3,0 kHz), y el blip
     diésel de arranque/largada sigue sin sonar con el F1. Si el
     archivo fallara al decodificar, la síntesis anterior queda
     como respaldo automático (startF1Engine(null), con su ley
     de tasa propia 0,50 → 3,0 sobre su buffer a 4 500 rpm).
   Starts only after the first user gesture (mobile autoplay policy).
   The panel's mute button silences the master gain. */
let audioCtx=null, masterGain=null, audioReady=false, audioMuted=false;
let engSrc=null, engGain=null, engFilter=null;
let engIdleBuf=null; // el buffer del ralentí, guardado para el sonido de motor muriendo (playEngineDying)
/* Rocas con sonido (esta ronda): dos one-shots CC0 de Freesound
   incrustados como todo el audio — golpe liviano «rock hit»
   (Link-Boy #414853) y golpe pesado de roca/ladrillo (InMotionAudio
   #702860) — y un loop de rodadura de piedras (iwanPlays #567249,
   «Bricks/Stones/Rocks/Gravel Falling», CC0) cosido sin costura
   con makeLoopSeamless tras un lowpass, cuya ganancia sigue en
   updateAudio a las rocas que ruedan en contacto con algo. Los
   disparos de impacto viven en 06-damage (bodyGroundImpact para el
   suelo, rockImpactSounds para el resto de pares del solver) y el
   volumen sigue la energía: velocidad de acercamiento × masa en
   escala logarítmica, atenuado por distancia al coche. Todo pasa
   por masterGain: el interruptor Sonido silencia también esto.
   - Pase «tubo de metal» (usuario: «tiene un sonido extraño en el
     medio, el anterior, como de un tubo de metal pegando»),
     medido con FFT por ventanas de 50 ms sobre los archivos:
     eran TRES cosas. (1) La muestra PESADA era casi toda una
     resonancia pura sostenida a ~2,73 kHz (tonalidad 0,69-0,83
     en el ataque, RMS 0,20) con otra a ~1,62 kHz — el anillo de
     un tubo metálico hueco, no un golpe de piedra. Corregida en
     el archivo: dos pares de notch en cascada (2760 Hz ancho
     460, 1620 Hz ancho 300) + lowpass 6,2 kHz, cola muerta
     recortada (0,92 -> 0,42 s) y nivel restaurado (+4,9 dB,
     pico -1,3 dB): el ataque ahora lo domina el cuerpo a
     ~1,3 kHz (tonalidad 0,45, RMS 0,136). (2) La muestra LIVIANA
     traía DOS golpes: el «clac» de piedra a 0,02 s y un segundo
     evento casi tan fuerte (RMS 0,123 contra 0,161) a ~0,35 s,
     dominado por 4-7,4 kHz — el tintineo extraño «en el medio»
     de cada golpe suave. Recortada al primer golpe (0,30 s,
     fade final 0,20-0,30). (3) En el código, damageAt disparaba
     TAMBIÉN el impacto genérico por niveles (sartén / golpe de
     metal) cuando una roca golpeaba el coche, y lo mismo el
     aplastamiento sostenido: el sonido ANTERIOR sonaba dentro
     del golpe de piedra. Ahora el sonido sigue al material:
     mat 'rock' no dispara el genérico ni en damageAt ni en el
     aplastamiento (06-damage); la piedra suena solo a piedra. */
let rockHitLightBuf=null, rockHitHeavyBuf=null;
let rockRollGain=null, rockRollFilter=null, rockRollSrc=null;
let ambWindGain=null, ambRiverGain=null;
let splashBuf=null, revBuf=null;
let hitLightBuf=null, hitMedBuf=null, crashHeavyBuf=null, crashMetalBuf=null;
let churnGain=null, churnSrc=null;
let mudBuf=null, mudChurnGain=null, mudChurnSrc=null;
let splashCooldown=0, revCooldown=0, prevThrottle=0, prevAnyWater=false, audioT=0;
let engStarted=false, startRevPlayed=false;
let smRpmX=-1, smLoad=0; // audio-side low-passed rpm/load (surge fix, see header)
let audioRateScale=1; // factor de velocidad de reproducción suavizado que sigue a timeScale() (cámara lenta); lo aplica updateAudio a cada loop y auOneShot a cada disparo
let smGear=1, shiftBridge=0; // upshift bridge timer (double-rev pass, see header)
/* Tiempo DVR y audio (esta ronda, ver la nota «DVR pass» de la
   cabecera): compuerta de silencio total en pausa, voces
   INVERTIDAS para el rebobinado y tasa firmada del recorrido. */
let timeGate=null; // ganancia en serie tras masterGain: 1 en vivo/recorrido, 0 en pausa (silencio total sin tocar el mute)
let auUserGestured=false; // ya hubo UNA interacción real del usuario: habilita el reintento de resume() por activación persistente en updateAudio (pase DVR-2)
let auSuspendedByPause=false; // el contexto está suspendido POR la pausa de la grabadora: ni auGesture ni el reintento deben reanudarlo — solo salir de la pausa
let auTimeMode='live'; // modo de tiempo vigente para el audio: live | paused | rewind | forward (lo actualiza updateAudio; auOneShot lo respeta)
let auPrevSimTime=-1; // simTime del cuadro anterior: detecta los saltos hacia atrás para el enforcement de coherencia temporal (auFixTimelineStamps)
let revMix=0; // fundido direccional suavizado: 0 = voces normales, 1 = voces invertidas (rebobinado)
let engRevSrc=null, engFwdGain=null, engRevGain=null; // motor: fuente invertida y ganancias direccionales
/* Voz de motor del FÓRMULA 1: el F1 no suena con el ralentí
   diésel de los otros coches — tiene su PROPIA voz, una
   GRABACIÓN REAL de un V8 de F1 (rfhache, Freesound #44771,
   CC BY 4.0; ver la nota «SONIDO REAL F1» de la cabecera):
   engine-f1-rfhache.ogg, un bucle sin costura construido sobre
   el tramo de régimen constante de la grabación (7 420 rpm
   reales), cargado por auDecode como todo el audio. Cableada
   como todas: fuente normal + INVERTIDA registradas en
   auDirVoices (rebobinado la funde como a cualquier loop),
   filtro y ganancia propios, y de ahí a masterGain → timeGate,
   con la misma ley de tiempo (ts). La maneja updateAudio SOLO
   con el F1 elegido; con cualquier otro coche su ganancia queda
   en 0 y manda el diésel de siempre. El blip de arranque/
   largada diésel y el «motor muriendo» también son por
   vehículo: el F1 muere desplomando SU buffer. f1Real marca si
   manda la grabación (true) o la síntesis de respaldo
   (makeF1EngineBuffer, solo si el archivo no decodifica). */
let f1EngBuf=null, f1Src=null, f1RevSrc=null, f1Filter=null, f1Gain=null, f1FwdGain=null, f1RevGain=null, f1Real=false;
let churnRevSrc=null, churnFwdGain=null, churnRevGain=null; // churn de agua: idem
let mudRevSrc=null, mudFwdGain=null, mudRevGain=null; // squelch de barro: idem
let rockRevSrc=null, rockFwdGain=null, rockRevGain=null; // rodadura de rocas: idem
let ambForestGain=null; // ganancia del loop de bosque (para fundirlo durante el recorrido)
/* Pase GENERAL DVR-3 (ver cabecera): registro direccional de
   loops, caché de buffers invertidos y bitácora de eventos de
   disparo — el mecanismo ÚNICO del sonido en el viaje en el
   tiempo, para toda la simulación. */
const auDirVoices=[]; // pares {f, r} de ganancias direccionales de TODO loop continuo: auApplyDirMix funde entre la voz normal (f) y la INVERTIDA (r) según revMix
const auRevCache=new Map(); // buffer -> su copia invertida (auRevBuf): cualquier muestra se puede reproducir al revés sin código por sonido
const auEventLog=[]; // bitácora de disparos en vivo {t, buf, g, rate, off, dying}: la grabadora los reproduce al cruzarlos (auScrubEvents)
let mudPrevD=[-1,-1,-1,-1], mudDefSm=[0,0,0,0]; // per-wheel deformation tracking (deformation pass, see header): previous w.sink and smoothed positive sink rate
/* Tyre rolling voices (tyre pass, see header): one generated noise
   buffer feeding a lowpassed roll voice, a bandpassed grit/crackle
   voice (LFO flutter) and a narrow squeal voice. All start silent;
   updateAudio mixes them per wheel and per surface. */
let tyreRollGain=null, tyreRollFilter=null, tyreGritGain=null, tyreGritFilter=null, tyreGritLfoDepth=null, tyreSquealGain=null, tyreSquealFilter=null;
let tyreSrcRoll=null, tyreSrcGrit=null, tyreSrcSqueal=null; const tyreLfos=[]; // fuentes y LFO de neumático: su playbackRate sigue la escala de tiempo en updateAudio
const TYRE_PROFILES={
  asphalt:{roll:0.17,freq:980, grit:0.015,gfreq:3000},
  cement: {roll:0.16,freq:920, grit:0.012,gfreq:2800},
  dirt:   {roll:0.21,freq:640, grit:0.09, gfreq:1800},
  grass:  {roll:0.12,freq:430, grit:0.004,gfreq:1500},
  gravel: {roll:0.18,freq:780, grit:0.36, gfreq:2700},
  sand:   {roll:0.20,freq:500, grit:0.15, gfreq:1500},
  mudShallow:{roll:0.075,freq:330,grit:0.010,gfreq:1200},
  mud:    {roll:0.065,freq:300, grit:0.008,gfreq:1100},
  mudDeep:{roll:0.055,freq:270, grit:0.006,gfreq:1000},
  wetmud: {roll:0.055,freq:280, grit:0.006,gfreq:1000},
  riverbed:{roll:0.16,freq:580, grit:0.20, gfreq:2000}
};
const tyreZoneSm={}; for(const k in TYRE_PROFILES)tyreZoneSm[k]=0; // JS-side low-passed zone weights: the crossfade
let tyreSinkSm=0; // low-passed weighted sinkage (darkens the roll filter on soft ground)
// Banco de grabaciones: claves compartidas por la ficha, la caché y los eventos.
const recordedSfx={}; // Respaldo incrustado retirado en la fusión 9.5.11: contenía la grabación #44771 (Freesound, con voces, rechazada por Guille). auDecode cae a embedBytes (archivo real).
function recordedBytes(path){
  const encoded=recordedSfx[path];if(!encoded)return embedBytes(path);
  const binary=atob(encoded),bytes=new Uint8Array(binary.length);
  for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
  return bytes;
}
function auDecode(path){
  return Promise.resolve().then(()=>recordedBytes(path)).then(u8=>{
    if(!u8)throw new Error('audio no disponible: '+path);
    return audioCtx.decodeAudioData(u8.buffer.slice(0));
  });
}
/* Make a buffer loop seamlessly: drop the last `fade` seconds and
   blend them into the head, so the last sample of the loop flows
   into the first with an ordinary in-recording step instead of the
   raw file's level jump (the wrap click heard as knocking). */
function makeLoopSeamless(buf,loopSec){
  const fade=Math.min(Math.floor(buf.sampleRate*0.4),Math.floor(buf.length/4));
  if(fade<1024)return buf;
  /* Optional explicit loop length (seconds): the engine idle uses a
     phase-aligned length measured from the recording itself (see
     the surge note in the header): at the default length the wrap
     fell between combustion pulses and ate one every loop. */
  const len=loopSec>0?Math.min(Math.floor(buf.sampleRate*loopSec),buf.length-fade):buf.length-fade;
  const out=audioCtx.createBuffer(buf.numberOfChannels,len,buf.sampleRate);
  for(let ch=0;ch<buf.numberOfChannels;ch++){
    const d=buf.getChannelData(ch), o=out.getChannelData(ch);
    o.set(d.subarray(0,len));
    for(let i=0;i<fade;i++){ const t=i/fade; o[i]=d[i]*t+d[len+i]*(1-t); }
  }
  return out;
}
/* Phase-aligned engine loop: take the segment [startSec, +loopSec)
   (loopSec = an integer number of combustion cycles, startSec = the
   offset whose continuation best matches the head — both measured by
   autocorrelation / seam correlation, see the header note) and blend
   ONLY the first fadeSec with the recording's own continuation past
   the loop end. A half-cycle fade keeps the blend from smearing
   several pulses into the periodic thump the old 0.40 s crossfade
   produced when playbackRate rose under acceleration. */
function makePhaseLoop(buf,startSec,loopSec,fadeSec){
  const sr=buf.sampleRate;
  const start=Math.floor(sr*startSec), len=Math.floor(sr*loopSec), fade=Math.min(Math.floor(sr*fadeSec),Math.floor(len/4));
  if(start<0||start+len+fade>buf.length||fade<256)return makeLoopSeamless(buf,loopSec);
  const out=audioCtx.createBuffer(buf.numberOfChannels,len,sr);
  for(let ch=0;ch<buf.numberOfChannels;ch++){
    const d=buf.getChannelData(ch), o=out.getChannelData(ch);
    o.set(d.subarray(start,start+len));
    for(let i=0;i<fade;i++){ const t=i/fade; o[i]=d[start+i]*t+d[start+len+i]*(1-t); }
  }
  return out;
}
/* Copia INVERTIDA de un buffer (canal a canal, muestra a
   muestra): la voz «hacia atrás» de los loops continuos para el
   rebobinado de la grabadora. playbackRate negativo no es
   portable entre navegadores, así que la inversa se logra con
   el buffer dado vuelta reproducido a tasa positiva — suena
   exactamente a la grabación sonando al revés. Se crea una sola
   vez al arrancar cada loop (buffers de segundos, coste menor). */
function reverseBuffer(buf){
  const out=audioCtx.createBuffer(buf.numberOfChannels,buf.length,buf.sampleRate);
  for(let ch=0;ch<buf.numberOfChannels;ch++){
    const d=buf.getChannelData(ch), o=out.getChannelData(ch);
    for(let i=0;i<buf.length;i++)o[i]=d[buf.length-1-i];
  }
  return out;
}
/* Copia invertida de CUALQUIER buffer, con caché: la pieza que
   hace el reversing GENERAL — no hace falta una muestra «al
   revés» por sonido; toda muestra presente o futura se da
   vuelta acá, una sola vez, y queda guardada. */
function auRevBuf(buf){
  let r=auRevCache.get(buf);
  if(!r){ r=reverseBuffer(buf); auRevCache.set(buf,r); }
  return r;
}
/* EMISOR GENERAL de one-shots: el ÚNICO punto por el que sale
   cualquier disparo del juego (pase DVR-3). Aplica la tasa
   FIRMADA del tiempo: signo +1 reproduce el buffer con la tasa
   multiplicada por `mag`; signo −1 reproduce el buffer
   INVERTIDO a esa misma magnitud — el MISMO sonido dado vuelta,
   con su ataque al final, como suena una grabación al revés.
   En vivo lo llama auOneShot con la escala de cámara lenta; en
   el recorrido lo llama auScrubEvents con la magnitud del viaje.
   El offset (saltar el ataque de la muestra) solo tiene sentido
   hacia adelante: al revés el ataque ES el final del sonido. */
function auEmit(buf,g,rate,off,sign,mag){
  if(!buf||!audioCtx)return;
  const src=audioCtx.createBufferSource();
  src.buffer=sign<0?auRevBuf(buf):buf;
  src.playbackRate.value=Math.max(0.05,(rate||1)*(mag||1));
  const gn=audioCtx.createGain(); gn.gain.value=g;
  src.connect(gn); gn.connect(masterGain);
  src.start(0,sign<0?0:(off||0));
}
/* BITÁCORA DE EVENTOS (pase DVR-3): en vivo, cada disparo se
   anota con su instante de simulación. La grabadora poda la
   bitácora con su ventana de 90 s (auEventsPrune desde
   dvrCapture), la trunca al bifurcar con play (auEventsTruncate
   desde dvrPlayLive: el futuro sobrescrito deja de existir
   también como sonido) y la limpia al reiniciar la historia
   (auEventsClear desde dvrResetHistory). */
function auLogEvent(buf,g,rate,off,dying){
  if(typeof simTime!=='number')return;
  auEventLog.push({t:simTime,buf:buf||null,g:g||0,rate:rate||1,off:off||0,dying:!!dying});
  if(auEventLog.length>800)auEventLog.splice(0,auEventLog.length-800); // cota dura además de la poda por ventana
}
function auEventsPrune(tMin){ while(auEventLog.length&&auEventLog[0].t<tMin-0.001)auEventLog.shift(); }
function auEventsTruncate(tMax){ while(auEventLog.length&&auEventLog[auEventLog.length-1].t>tMax+1e-6)auEventLog.pop(); }
function auEventsClear(){ auEventLog.length=0; }
/* DESPACHO DEL RECORRIDO: lo llama dvrScrub (15-time) con los
   instantes de simulación entre los que el cursor se movió en
   este cuadro. Todo evento cruzado se reproduce por el emisor
   general con la dirección del movimiento: hacia adelante, más
   veloz (magnitud del recorrido, misma ley que los loops:
   max(1,|tasa|) capada a 3×); hacia atrás, A LA INVERSA y en
   orden inverso — lo último que pasó suena primero, como en
   una cinta rebobinada de verdad. Convención de bordes sin
   solape entre cuadros consecutivos: adelante (tA, tB],
   atrás [tA, tB). */
function auScrubEvents(tA,tB){
  if(!audioCtx||!auEventLog.length||tA===tB)return;
  const tr=(typeof timeAudioRate==='function')?timeAudioRate():null;
  const mag=clamp(Math.max(1,Math.abs(tr||1)),1,3);
  const fwd=tB>tA, lo=Math.min(tA,tB), hi=Math.max(tA,tB), hits=[];
  for(const ev of auEventLog)if(fwd?(ev.t>lo&&ev.t<=hi):(ev.t>=lo&&ev.t<hi))hits.push(ev);
  hits.sort((a,b)=>fwd?a.t-b.t:b.t-a.t);
  for(const ev of hits){
    if(ev.dying)auDyingSound(fwd?1:-1,mag,1/mag);
    else if(ev.buf)auEmit(ev.buf,ev.g,ev.rate,ev.off,fwd?1:-1,mag);
  }
}
/* Loop continuo CON voz invertida registrada (pase DVR-3): la
   voz normal y la invertida (auRevBuf) se anotan en auDirVoices
   y auApplyDirMix las funde según revMix — así TODO loop que
   nace por acá (ambiente: bosque, viento, río) suena al revés
   al rebobinar y más veloz al avanzar, sin código por loop.
   Devuelve la ganancia de salida, que la ley de cada ambiente
   sigue manejando como antes. */
function auLoop(buf,gainVal){
  const g=audioCtx.createGain(); g.gain.value=gainVal; g.connect(masterGain);
  const f=audioCtx.createGain(); f.gain.value=1; f.connect(g);
  const r=audioCtx.createGain(); r.gain.value=0; r.connect(g);
  const s1=audioCtx.createBufferSource(); s1.buffer=buf; s1.loop=true; s1.connect(f); s1.start();
  const s2=audioCtx.createBufferSource(); s2.buffer=auRevBuf(buf); s2.loop=true; s2.connect(r); s2.start();
  auDirVoices.push({f,r});
  return g;
}
function auOneShot(buf,gainVal,rate,offset){
  if(!buf||!audioCtx)return;
  /* En VIVO: sale por el emisor general con la escala de tiempo
     vigente (cámara lenta) y queda REGISTRADO en la bitácora —
     así la grabadora lo puede sonar a la inversa o acelerado al
     cruzar su instante durante el recorrido. Fuera del vivo los
     llamadores directos se suprimen: en pausa manda el silencio
     total, y durante el recorrido los disparos llegan SOLO
     desde la bitácora (auScrubEvents) — un borde de updateAudio
     (chapoteo, rev de largada) no debe duplicar el que la
     grabación ya trae. Los llamadores de física solo existen en
     vivo de todos modos. */
  if(auTimeMode!=='live')return;
  auEmit(buf,gainVal,rate||1,offset||0,1,audioRateScale);
  auLogEvent(buf,gainVal,rate||1,offset||0,false);
}
/* Copy of a buffer starting `startSec` in (drops the splash attack). */
function cropBuffer(buf,startSec){
  const off=Math.min(Math.floor(buf.sampleRate*startSec),buf.length-1024);
  if(off<=0)return buf;
  const out=audioCtx.createBuffer(buf.numberOfChannels,buf.length-off,buf.sampleRate);
  for(let ch=0;ch<buf.numberOfChannels;ch++)out.getChannelData(ch).set(buf.getChannelData(ch).subarray(off));
  return out;
}
/* Continuous mud/water churn: splash body (attack cropped) looped
   seamlessly behind a lowpass; its gain is driven per-frame by slip,
   so churning swells and fades instead of knocking per retrigger. */
function startChurn(buf){
  if(churnSrc||!buf)return;
  const loopBuf=makeLoopSeamless(cropBuffer(buf,0.11));
  const f=audioCtx.createBiquadFilter(); f.type='lowpass'; f.frequency.value=900; f.Q.value=0.4;
  churnGain=audioCtx.createGain(); churnGain.gain.value=0;
  f.connect(churnGain); churnGain.connect(masterGain);
  /* Voz normal + voz INVERTIDA (rebobinado), fundidas por
     churnFwdGain/churnRevGain según revMix en updateAudio. */
  churnFwdGain=audioCtx.createGain(); churnFwdGain.gain.value=1; churnFwdGain.connect(f);
  churnRevGain=audioCtx.createGain(); churnRevGain.gain.value=0; churnRevGain.connect(f);
  auDirVoices.push({f:churnFwdGain,r:churnRevGain}); // registro direccional general (pase DVR-3)
  churnSrc=audioCtx.createBufferSource();
  churnSrc.buffer=loopBuf; churnSrc.loop=true;
  churnSrc.connect(churnFwdGain); churnSrc.start();
  churnRevSrc=audioCtx.createBufferSource();
  churnRevSrc.buffer=reverseBuffer(loopBuf); churnRevSrc.loop=true;
  churnRevSrc.connect(churnRevGain); churnRevSrc.start();
}
/* Collision one-shots (all CC0, Freesound — credits in the panel),
   tiered by the normal impact speed damageAt() already gated: it
   refuses hits under 2.2 m/s and re-fires at most every 0.18 s, so
   one crash cannot retrigger per physics substep. Volume follows
   the impact speed inside each tier; the rate jitters slightly so
   repeated hits don't sound stamped from the same mould. */
// Golpe seco de madera: una muestra corta reutilizable, también en el DVR.
let woodTap=null;
function playWoodContact(speed,mass){
  if(!audioCtx||auTimeMode!=='live')return;
  if(!woodTap){
    const rate=audioCtx.sampleRate;
    woodTap=audioCtx.createBuffer(1,Math.ceil(rate*.13),rate);
    const a=woodTap.getChannelData(0);
    for(let i=0;i<a.length;i++){
      const t=i/rate;
      a[i]=Math.min(1,t*1600)*Math.exp(-46*t)*(.60*Math.sin(2*Math.PI*184*t)+.25*Math.sin(2*Math.PI*471*t)+.15*(Math.random()*2-1));
    }
  }
  auOneShot(woodTap,clamp(speed*.045,.025,.45),clamp(1.05-Math.log1p(mass)*.045,.65,1));
}
// Resonancia de chapa cuando el paquete local carece de grabaciones.
const impactFallbacks=new Map();
function impactFallback(tier){
  if(impactFallbacks.has(tier))return impactFallbacks.get(tier);
  const sr=audioCtx.sampleRate,b=audioCtx.createBuffer(1,Math.ceil(sr*(.13+.09*tier)),sr),a=b.getChannelData(0);
  for(let i=0;i<a.length;i++){const t=i/sr;a[i]=Math.min(1,t*1000)*Math.exp(-t*(32-7*tier))*(.52*Math.sin((900-220*tier)*t)+.3*(Math.random()*2-1));}
  impactFallbacks.set(tier,b);return b;
}
// spec.audio.assets admite rutas a muestras cortas para impactLight,
 // impactHeavy, chassisBreak, gearUp y gearDown. auOneShot registra cada
 // emisión en el DVR. Una ruta fallida conserva el sonido de respaldo.
// engineLaunch y engineOverrun son tomas breves de aceleración y retención.
// Ejemplo: audio:{assets:{engineLaunch:"assets/audio/rally-launch.ogg"}}.
const eventBuffers=new Map();
let loadedAudioProfile=null;
function eventSample(key){
  const path=spec.audio?.assets?.[key];if(!path||!audioCtx)return null;
  if(!eventBuffers.has(path)){eventBuffers.set(path,null);auDecode(path).then(b=>eventBuffers.set(path,b)).catch(()=>{});}
  return eventBuffers.get(path);
}
function playImpactSound(speed){
  if(!audioCtx)return;
  let buf, g;
  if(speed<4.5){ buf=hitLightBuf; g=0.10+speed*0.05; }              // light tap: skillet hit (tm1000)
  else if(speed<8){ buf=hitMedBuf; g=0.24+(speed-4.5)*0.07; }       // medium body hit: metal hit (newagesoup)
  else { buf=crashHeavyBuf; g=0.40+Math.min(0.32,(speed-8)*0.04); } // heavy crash: layered car crash (squareal)
  auOneShot(eventSample(speed<8?"impactLight":"impactHeavy")||buf||impactFallback(speed<4.5?0:speed<8?1:2),clamp(g*(spec.audio?.impact??1),0,0.78),0.94+Math.random()*0.12);
}
/* A part torn off or a wheel lost gets the loud metal crash
   (moxobna) on top of the impact tier that caused it. */
function playMetalCrash(g){
  const buf=eventSample("chassisBreak")||crashMetalBuf;if(buf&&audioCtx)auOneShot(buf,g||0.5,0.92+Math.random()*0.1);
}
/* Golpe de ROCA (one-shot CC0): lo llaman 06-damage con la
   velocidad de acercamiento real del contacto, la masa real de la
   piedra y la distancia al coche (el oyente). Nivel por energía:
   la velocidad manda y la masa entra en logaritmo (una roca de
   50 t no suena 50 veces más que una de 1 t, pero sí más grave:
   el rate baja con la masa). Golpe fuerte o piedra enorme →
   muestra pesada; el resto, el «clac» liviano. */
function playRockImpact(speed,mass,dist){
  if(!audioCtx||speed<1.1)return;
  const att=clamp(1-dist/55,0,1); if(att<=0.02)return;
  const mF=clamp(Math.log10((mass||10)+10)/3.2,0.25,1.15);
  const heavy=speed>4.2||mass>2500;
  const buf=heavy?rockHitHeavyBuf:rockHitLightBuf; if(!buf)return;
  const g=clamp((0.10+speed*0.055)*mF,0.03,0.60)*att;
  const rate=clamp((heavy?0.85:1.06)+(1-mF)*0.30+(Math.random()-0.5)*0.09,0.6,1.3);
  auOneShot(buf,g,rate);
}
/* Loop de rodadura de piedras: la grabación CC0 cosida sin costura
   tras un lowpass grave; arranca muda y updateAudio le da la
   ganancia según las rocas que estén rodando en contacto. */
function startRockRoll(buf){
  if(rockRollSrc||!buf)return;
  const loopBuf=makeLoopSeamless(buf);
  rockRollFilter=audioCtx.createBiquadFilter(); rockRollFilter.type='lowpass'; rockRollFilter.frequency.value=520; rockRollFilter.Q.value=0.4;
  rockRollGain=audioCtx.createGain(); rockRollGain.gain.value=0;
  rockRollFilter.connect(rockRollGain); rockRollGain.connect(masterGain);
  /* Voz normal + voz INVERTIDA (rebobinado), como el churn. */
  rockFwdGain=audioCtx.createGain(); rockFwdGain.gain.value=1; rockFwdGain.connect(rockRollFilter);
  rockRevGain=audioCtx.createGain(); rockRevGain.gain.value=0; rockRevGain.connect(rockRollFilter);
  auDirVoices.push({f:rockFwdGain,r:rockRevGain}); // registro direccional general (pase DVR-3)
  rockRollSrc=audioCtx.createBufferSource();
  rockRollSrc.buffer=loopBuf; rockRollSrc.loop=true;
  rockRollSrc.connect(rockFwdGain); rockRollSrc.start();
  rockRevSrc=audioCtx.createBufferSource();
  rockRevSrc.buffer=reverseBuffer(loopBuf); rockRevSrc.loop=true;
  rockRevSrc.connect(rockRevGain); rockRevSrc.start();
}
/* El motor MUERE por daño (06-damage lo llama una sola vez, al
   cruzar el umbral): el propio buffer del ralentí en un one-shot
   que tose dos veces y se desploma — rate de 0,95 a 0,32 y
   lowpass cerrándose en ~1,4 s — mientras el loop principal se
   apaga por la rama engOff de updateAudio. Sin archivo nuevo:
   es la misma grabación CC0 del motor, muriendo. */
function playEngineDying(){
  if(!audioCtx||(!engIdleBuf&&!f1EngBuf)||!masterGain)return;
  auDyingSound(1,audioRateScale,1); // en vivo: tasas por la escala vigente, duraciones reales — idéntico a como sonaba
  auLogEvent(null,0,0,0,true); // y el evento queda en la bitácora: al cruzarlo en el recorrido suena transformado, como todo disparo (pase DVR-3)
}
/* El sonido de morir, parametrizado por el mecanismo general
   (pase DVR-3): signo −1 usa el buffer del ralentí INVERTIDO;
   `mag` multiplica las tasas y `durK` escala las duraciones de
   las rampas (en el recorrido: mag = magnitud del viaje y
   durK = 1/mag, así acelerado dura menos y rebobinado se
   desploma hacia atrás en el mismo tiempo de cinta). */
function auDyingSound(sign,mag,durK){
  if(!audioCtx||(!engIdleBuf&&!f1EngBuf)||!masterGain)return;
  /* Cada coche muere con SU motor: el F1 desploma SU grabación
     real (arranca a 1,15× su régimen grabado y cae a 0,22× con
     el filtro abierto a 3,0 kHz; con el respaldo sintetizado,
     2,3× → 0,4× y 2,6 kHz como antes); los demás, el ralentí
     diésel de siempre. */
  const f1=(!!f1Gain&&f1EngBuf)?f1EngBuf:null;
  const buf=!!f1Gain?f1:engIdleBuf; if(!buf)return;
  const f1Hi=f1Real?1.15:2.3, f1Lo=f1Real?0.22:0.4, f1Fc=f1Real?3000:2600;
  const t=audioCtx.currentTime, dk=durK||1;
  const src=audioCtx.createBufferSource(); src.buffer=sign<0?auRevBuf(buf):buf; src.loop=true;
  const f=audioCtx.createBiquadFilter(); f.type='lowpass'; f.Q.value=0.5;
  f.frequency.setValueAtTime(f1?f1Fc:520,t); f.frequency.exponentialRampToValueAtTime(90,t+1.4*dk);
  const g=audioCtx.createGain();
  g.gain.setValueAtTime(0.20,t);
  g.gain.linearRampToValueAtTime(0.04,t+0.18*dk); g.gain.linearRampToValueAtTime(0.18,t+0.30*dk);
  g.gain.linearRampToValueAtTime(0.03,t+0.48*dk); g.gain.linearRampToValueAtTime(0.13,t+0.58*dk);
  g.gain.exponentialRampToValueAtTime(0.001,t+1.5*dk);
  src.playbackRate.setValueAtTime((f1?f1Hi:0.95)*mag,t); src.playbackRate.exponentialRampToValueAtTime(Math.max(0.05,(f1?f1Lo:0.32)*mag),t+1.4*dk);
  src.connect(f); f.connect(g); g.connect(masterGain);
  src.start(t); src.stop(t+1.6*dk);
}
/* Churned-mud loop: a real mud-squelch recording (ahill86, CC0),
   a dense 5 s stretch looped seamlessly behind a lower lowpass
   than the water splash, so dug-up mud sounds thick and sucking
   instead of splashy. Its gain is driven in updateAudio by mud
   slip, sinkage and throttle. */
function startMudChurn(buf){
  if(mudChurnSrc||!buf)return;
  const loopBuf=makeLoopSeamless(buf);
  const f=audioCtx.createBiquadFilter(); f.type='lowpass'; f.frequency.value=800; f.Q.value=0.4;
  mudChurnGain=audioCtx.createGain(); mudChurnGain.gain.value=0;
  f.connect(mudChurnGain); mudChurnGain.connect(masterGain);
  /* Voz normal + voz INVERTIDA (rebobinado), como el churn. */
  mudFwdGain=audioCtx.createGain(); mudFwdGain.gain.value=1; mudFwdGain.connect(f);
  mudRevGain=audioCtx.createGain(); mudRevGain.gain.value=0; mudRevGain.connect(f);
  auDirVoices.push({f:mudFwdGain,r:mudRevGain}); // registro direccional general (pase DVR-3)
  mudChurnSrc=audioCtx.createBufferSource();
  mudChurnSrc.buffer=loopBuf; mudChurnSrc.loop=true;
  mudChurnSrc.connect(mudFwdGain); mudChurnSrc.start();
  mudRevSrc=audioCtx.createBufferSource();
  mudRevSrc.buffer=reverseBuffer(loopBuf); mudRevSrc.loop=true;
  mudRevSrc.connect(mudRevGain); mudRevSrc.start();
}
/* Seamless generated rolling-noise buffer: white noise through a
   one-pole lowpass cascade (pink-ish, most energy where tyre roar
   lives), with the tail crossfaded into the head exactly like
   makeLoopSeamless does for recordings, then peak-normalised.
   Generated once at init — no file, no fetch, nothing to embed. */
function makeRollNoiseBuffer(){
  const sr=audioCtx.sampleRate, len=Math.floor(sr*4), fade=Math.floor(sr*0.35);
  const buf=audioCtx.createBuffer(1,len,sr), o=buf.getChannelData(0);
  const raw=new Float32Array(len+fade);
  let b0=0,b1=0,b2=0;
  for(let i=0;i<raw.length;i++){
    const w=Math.random()*2-1;
    b0=0.997*b0+0.029*w; b1=0.985*b1+0.032*w; b2=0.95*b2+0.048*w; // pink-ish tilt
    raw[i]=(b0+b1+b2+w*0.05)*3.2;
  }
  let peak=0;
  for(let i=0;i<len;i++){ o[i]=raw[i]; if(Math.abs(o[i])>peak)peak=Math.abs(o[i]); }
  for(let i=0;i<fade;i++){ const t=i/fade; o[i]=raw[i]*t+raw[len+i]*(1-t); }
  const g=peak>0.01?0.85/peak:1;
  for(let i=0;i<len;i++)o[i]*=g;
  return buf;
}
/* Start the three tyre voices (silent) off the one noise buffer.
   The grit source runs detuned (1.37x) so its crackle does not
   correlate with the roll bed; the squeal source at 0.83x into a
   narrow bandpass. LFOs flutter the grit gain continuously —
   stones crunching is amplitude chaos, not a steady tone — with
   the flutter DEPTH itself driven per frame, so smooth surfaces
   get a steady bed and gravel gets the flutter. */
function startTyreLoops(){
  if(tyreRollGain||!audioCtx)return;
  const buf=makeRollNoiseBuffer();
  const mk=(rate)=>{ const s=audioCtx.createBufferSource(); s.buffer=buf; s.loop=true; s.playbackRate.value=rate; return s; };
  tyreRollFilter=audioCtx.createBiquadFilter(); tyreRollFilter.type='lowpass'; tyreRollFilter.frequency.value=600; tyreRollFilter.Q.value=0.3;
  tyreRollGain=audioCtx.createGain(); tyreRollGain.gain.value=0;
  const rs=mk(1.0); tyreSrcRoll=rs; rs.connect(tyreRollFilter); tyreRollFilter.connect(tyreRollGain); tyreRollGain.connect(masterGain); rs.start();
  tyreGritFilter=audioCtx.createBiquadFilter(); tyreGritFilter.type='bandpass'; tyreGritFilter.frequency.value=2400; tyreGritFilter.Q.value=0.6;
  tyreGritGain=audioCtx.createGain(); tyreGritGain.gain.value=0;
  tyreGritLfoDepth=audioCtx.createGain(); tyreGritLfoDepth.gain.value=0;
  for(const f of [13.7,29.3]){
    const lfo=audioCtx.createOscillator(); lfo.frequency.value=f;
    lfo.connect(tyreGritLfoDepth); lfo.start(); tyreLfos.push({osc:lfo,base:f});
  }
  tyreGritLfoDepth.connect(tyreGritGain.gain);
  const gs=mk(1.37); tyreSrcGrit=gs; gs.connect(tyreGritFilter); tyreGritFilter.connect(tyreGritGain); tyreGritGain.connect(masterGain); gs.start();
  tyreSquealFilter=audioCtx.createBiquadFilter(); tyreSquealFilter.type='bandpass'; tyreSquealFilter.frequency.value=1050; tyreSquealFilter.Q.value=9;
  tyreSquealGain=audioCtx.createGain(); tyreSquealGain.gain.value=0;
  const qs=mk(0.83); tyreSrcSqueal=qs; qs.connect(tyreSquealFilter); tyreSquealFilter.connect(tyreSquealGain); tyreSquealGain.connect(masterGain); qs.start();
}
/* RESPALDO sintetizado del motor F1 (solo suena si la grabación
   real engine-f1-rfhache.ogg no se puede decodificar): un V6
   turbo de altas rpm sin ninguna grabación. Está «grabado» a
   4 500 rpm — cigüeñal a
   75 Hz y 3 encendidos por vuelta (pulso de escape a 225 Hz) — y
   dura 2 s EXACTOS = 150 vueltas de cigüeñal, así que cada
   componente es un armónico entero del cigüeñal y el loop no
   tiene costura (misma idea que makePhaseLoop con las muestras,
   pero por construcción). Timbre: pila de armónicos con la
   familia del pulso (múltiplos de 3) reforzada — el zumbido
   «sierra» de un F1 —, modulación de amplitud al ritmo del pulso
   y una capa fina de ruido de escape cosida con el mismo
   crossfade de makeRollNoiseBuffer. updateAudio lo acelera con
   playbackRate según las rpm reales (corte a 13 500): a rate 3
   el pulso llega a 675 Hz, el encendido real de un V6 a ese
   régimen. Normalizado a pico 0,85 como el ruido de rodadura. */
function makeF1EngineBuffer(){
  const sr=audioCtx.sampleRate, len=Math.floor(sr*2), fade=Math.floor(sr*0.3);
  const buf=audioCtx.createBuffer(1,len,sr), o=buf.getChannelData(0);
  const FC=75; // cigüeñal a 4 500 rpm
  const HARM=[[0.5,0.16],[1,0.30],[2,0.26],[3,0.52],[4,0.24],[5,0.20],[6,0.46],[7,0.16],[8,0.14],[9,0.40],[10,0.12],[11,0.10],[12,0.34],[13,0.09],[14,0.08],[15,0.27],[16,0.07],[18,0.21],[21,0.15],[24,0.11],[27,0.08],[30,0.05]];
  const raw=new Float32Array(len+fade);
  let b0=0;
  for(let i=0;i<raw.length;i++){
    const t=i/sr, ph=2*Math.PI*FC*t;
    let v=0;
    for(const [k,a] of HARM)v+=a*Math.sin(ph*k+k*0.35);
    v*=0.85+0.15*Math.sin(ph*3); // respiración al ritmo del pulso de escape (225 Hz)
    const w=Math.random()*2-1;
    b0=0.86*b0+0.14*w; // ruido de escape, pasa-bajos de un polo
    raw[i]=v+b0*0.55*(0.6+0.4*Math.sin(ph*3));
  }
  let peak=0;
  for(let i=0;i<len;i++){ o[i]=raw[i]; if(Math.abs(o[i])>peak)peak=Math.abs(o[i]); }
  for(let i=0;i<fade;i++){ const t=i/fade; o[i]=raw[i]*t+raw[len+i]*(1-t); } // costura del ruido (lo periódico ya empalma solo)
  const g=peak>0.01?0.85/peak:1;
  for(let i=0;i<len;i++)o[i]*=g;
  return buf;
}
/* Arranca la voz F1 (muda): fuente normal + invertida por las
   ganancias direccionales de siempre, filtro y ganancia propios
   hacia masterGain. Se crea una sola vez, en initAudio, cuando
   llega el decode de la grabación real (engine-f1-rfhache.ogg:
   el buffer YA es el bucle sin costura de 300 ciclos, así que
   las fuentes lo reproducen tal cual, sin makeLoopSeamless ni
   makePhaseLoop en runtime). Con buf null (el archivo falló)
   cae al respaldo sintetizado de siempre. f1EngBuf guarda el
   buffer en curso: es el que auDyingSound desploma al morir. */
let selectedEnginePath=null;
const engineRecordings=new Map();
function selectRecordedEngine(){
  const path=spec.audio?.assets?.engineLoop||null;
  if(path===selectedEnginePath)return;
  selectedEnginePath=path;
  if(f1Gain){
    for(const src of [f1Src,f1RevSrc]){src.stop();src.disconnect();}
    const i=auDirVoices.findIndex(v=>v.f===f1FwdGain);if(i>=0)auDirVoices.splice(i,1);
    for(const n of [f1FwdGain,f1RevGain,f1Filter,f1Gain])n.disconnect();
    f1Gain=f1EngBuf=null;
  }
  if(!path)return;
  if(!engineRecordings.has(path))engineRecordings.set(path,auDecode(path).catch(()=>null));
  engineRecordings.get(path).then(buf=>{if(selectedEnginePath!==path)return;if(buf)startF1Engine(buf);else startF1Engine(null);}); // si el archivo falla, voz sintetizada como en el vivo
}
function startF1Engine(buf){
  if(f1Gain||!audioCtx)return;
  f1Real=!!buf;
  f1EngBuf=buf||makeF1EngineBuffer();
  f1Filter=audioCtx.createBiquadFilter(); f1Filter.type='lowpass'; f1Filter.frequency.value=900; f1Filter.Q.value=0.7;
  f1Gain=audioCtx.createGain(); f1Gain.gain.value=0;
  f1Filter.connect(f1Gain); f1Gain.connect(masterGain);
  f1FwdGain=audioCtx.createGain(); f1FwdGain.gain.value=1; f1FwdGain.connect(f1Filter);
  f1RevGain=audioCtx.createGain(); f1RevGain.gain.value=0; f1RevGain.connect(f1Filter);
  auDirVoices.push({f:f1FwdGain,r:f1RevGain}); // registro direccional general: al rebobinar suena al revés, como todo loop
  f1Src=audioCtx.createBufferSource(); f1Src.buffer=f1EngBuf; f1Src.loop=true; f1Src.connect(f1FwdGain); f1Src.start();
  f1RevSrc=audioCtx.createBufferSource(); f1RevSrc.buffer=reverseBuffer(f1EngBuf); f1RevSrc.loop=true; f1RevSrc.connect(f1RevGain); f1RevSrc.start();
}
function maybeStartRev(){
  if(!!f1Gain){ startRevPlayed=true; return; } // el F1 no arranca con el blip diésel: su arranque es su propia voz subiendo
  if(engStarted&&revBuf&&!startRevPlayed){ startRevPlayed=true; auOneShot(revBuf,0.22,1); }
}
// Respaldo periódico cuando la copia local carece de las grabaciones:
 // permite arrancar el mezclador y sus demás voces también sin red.
function makeIdleFallback(){
  const rate=audioCtx.sampleRate,buf=audioCtx.createBuffer(1,rate,rate);
  const a=buf.getChannelData(0);
  for(let i=0;i<a.length;i++){
    const phase=2*Math.PI*i/rate*32;
    a[i]=(.44*Math.sin(phase)+.22*Math.sin(2*phase)+.12*Math.sin(3*phase))*(.78+.22*Math.cos(phase/4));
  }
  return buf;
}
function initAudio(){
  if(audioCtx)return;
  try{
    audioCtx=new (window.AudioContext||window.webkitAudioContext)();
    masterGain=audioCtx.createGain(); masterGain.gain.value=audioMuted?0:0.9;
    /* Compuerta de TIEMPO en serie tras el master: la maneja
       updateAudio según la grabadora — 1 en vivo y durante el
       recorrido, 0 en PAUSA (silencio total: ni loops, ni
       disparos, ni ambiente). Es independiente del mute (que
       vive en masterGain): ambos se multiplican. */
    timeGate=audioCtx.createGain(); timeGate.gain.value=1;
    masterGain.connect(timeGate); timeGate.connect(audioCtx.destination);
    engFilter=audioCtx.createBiquadFilter(); engFilter.type='lowpass'; engFilter.frequency.value=480; engFilter.Q.value=0.5;
    engGain=audioCtx.createGain(); engGain.gain.value=0.0;
    engFilter.connect(engGain); engGain.connect(masterGain);
    const startEngine=(buf,phase)=>{
      engIdleBuf=buf;
      const loopBuf=phase?makePhaseLoop(buf,phase.start,phase.loop,phase.fade):makeLoopSeamless(buf,0);
      /* Voz normal + voz INVERTIDA del MISMO loop cosido: el
         rebobinado de la grabadora funde entre ambas (revMix en
         updateAudio) y el motor suena literalmente al revés. */
      engFwdGain=audioCtx.createGain(); engFwdGain.gain.value=1; engFwdGain.connect(engFilter);
      engRevGain=audioCtx.createGain(); engRevGain.gain.value=0; engRevGain.connect(engFilter);
      auDirVoices.push({f:engFwdGain,r:engRevGain}); // registro direccional general (pase DVR-3)
      engSrc=audioCtx.createBufferSource();
      engSrc.buffer=loopBuf;
      engSrc.loop=true;
      engSrc.connect(engFwdGain); engSrc.start();
      engRevSrc=audioCtx.createBufferSource();
      engRevSrc.buffer=reverseBuffer(loopBuf); engRevSrc.loop=true;
      engRevSrc.connect(engRevGain); engRevSrc.start();
      engStarted=true; audioReady=true; maybeStartRev();
    };
    auDecode('assets/audio/engine-idle-readeonly-hq.mp3').then(b=>startEngine(b,{start:0.012,loop:5.46,fade:0.07}))
      .catch(()=>auDecode('assets/audio/engine-idle-qubodup-hq.mp3').then(b=>startEngine(b,null)).catch(()=>startEngine(makeIdleFallback(),null)));
    auDecode('assets/audio/engine-rev-diesel-soft.mp3').then(b=>{ revBuf=b; maybeStartRev(); }).catch(()=>{});
    auDecode('assets/audio/mud-splash-hq.mp3').then(b=>{ splashBuf=b; startChurn(b); })
      .catch(()=>auDecode('assets/audio/mud-splash-lq.mp3').then(b=>{ splashBuf=b; startChurn(b); }).catch(()=>{}));
    auDecode('assets/audio/ambient-forest.ogg').then(b=>{ ambForestGain=auLoop(b,0.05); }).catch(()=>{});
    auDecode('assets/audio/ambient-wind.ogg').then(b=>{ ambWindGain=auLoop(b,0.03); }).catch(()=>{});
    auDecode('assets/audio/ambient-river.ogg').then(b=>{ ambRiverGain=auLoop(b,0.0); }).catch(()=>{});
    auDecode('assets/audio/hit-light-skillet.mp3').then(b=>{ hitLightBuf=b; }).catch(()=>{});
    auDecode('assets/audio/hit-medium-metal.mp3').then(b=>{ hitMedBuf=b; }).catch(()=>{});
    auDecode('assets/audio/crash-heavy-car.mp3').then(b=>{ crashHeavyBuf=b; }).catch(()=>{});
    auDecode('assets/audio/crash-metal-detach.mp3').then(b=>{ crashMetalBuf=b; }).catch(()=>{});
    auDecode('assets/audio/mud-churn-squelch.mp3').then(b=>{ mudBuf=b; startMudChurn(b); }).catch(()=>{});
    auDecode('assets/audio/rock-hit-light.mp3').then(b=>{ rockHitLightBuf=b; }).catch(()=>{});
    auDecode('assets/audio/rock-hit-heavy.mp3').then(b=>{ rockHitHeavyBuf=b; }).catch(()=>{});
    auDecode('assets/audio/rock-roll-loop.mp3').then(b=>{ startRockRoll(b); }).catch(()=>{});
    startTyreLoops(); // generated in code (see makeRollNoiseBuffer): no decode, no file
    selectRecordedEngine();
  }catch(e){}
}
/* Arranque del audio con el primer gesto — EN FASE DE CAPTURA
   y sobre TODOS los eventos de activación (pase DVR-2, ver la
   nota de cabecera): la versión anterior solo escuchaba
   pointerdown/touchstart/keydown, pero los pedales hacen
   preventDefault() sobre su pointerdown y nunca generan click
   ni touchend, mientras el Menú y el botón de pausa sí — y en
   el WebView del teléfono el desbloqueo efectivo llega con
   click/touchend. Resultado: el sonido «recién se escuchaba al
   abrir el menú». Ahora cualquier evento de activación, en
   captura (antes de bajar al objetivo, inmune a todo
   stopPropagation), crea y reanuda el contexto; y si aun así el
   contexto quedara suspendido, updateAudio reintenta el
   resume() amparado en la activación persistente del documento
   (auUserGestured): tras la primera interacción real el sonido
   arranca a más tardar en el cuadro siguiente. La ÚNICA
   excepción: un contexto suspendido POR LA PAUSA de la
   grabadora no lo reanuda ningún gesto — tocar play/pedales
   cambia el MODO, y es el enforcement de updateAudio el que
   reanuda al ver el modo fuera de pausa. */
function auGesture(){
  auUserGestured=true;
  initAudio();
  if(audioCtx&&audioCtx.state!=='running'&&!auSuspendedByPause)audioCtx.resume();
}
addEventListener('pointerdown',auGesture,{capture:true,passive:true});
addEventListener('pointerup',auGesture,{capture:true,passive:true});
addEventListener('touchstart',auGesture,{capture:true,passive:true});
addEventListener('touchend',auGesture,{capture:true,passive:true});
addEventListener('click',auGesture,{capture:true,passive:true});
addEventListener('keydown',auGesture,{capture:true});
/* Master mute (panel button AND the ☰ menu's Sonido switch).
   EVERY source — engine loop, impacts, splash, churned mud, rev,
   ambience — routes through masterGain, so zeroing it silences the
   whole game while all loops keep running underneath; unmuting
   ramps the gain back and the sound resumes exactly where it
   should be. The state lives in `audioMuted` for the whole session
   (and initAudio honours it if audio starts after muting). */
const btnMuteEl=document.getElementById('btnMute');
function syncMuteBtn(){
  if(btnMuteEl){ btnMuteEl.classList.toggle('muted',!!audioMuted); const lb=btnMuteEl.querySelector('.lbl'); if(lb)lb.textContent=audioMuted?'Sonido: silenciado':'Sonido: activado'; }
  const mm=document.getElementById('menuMuteSt');
  if(mm)mm.textContent=audioMuted?'○ silenciado':'● activado';
}
function setAudioMuted(m){
  audioMuted=!!m;
  if(masterGain&&audioCtx)masterGain.gain.setTargetAtTime(audioMuted?0:0.9,audioCtx.currentTime,0.03);
  syncMuteBtn();
}
function toggleAudioMute(){ setAudioMuted(!audioMuted); }
if(btnMuteEl)btnMuteEl.onclick=()=>toggleAudioMute();
syncMuteBtn();
/* Fundido direccional GENERAL (pase DVR-3): reparte revMix
   entre la voz normal y la INVERTIDA de TODO loop continuo
   registrado en auDirVoices — motor, churn, squelch, rodadura
   de rocas y el ambiente entero (bosque, viento, río). revMix
   0 = todo normal; 1 = todo al revés (rebobinado). Ningún loop
   se nombra acá: el que se registra al nacer queda cubierto,
   hoy y en el futuro. Las voces de neumático son ruido
   generado — estadísticamente idéntico al revés, sin dirección
   que invertir — y siguen la ley de tasa como todo lo demás. */
function auApplyDirMix(t){
  const f=1-revMix, r=revMix;
  for(const v of auDirVoices){
    v.f.gain.setTargetAtTime(f,t,0.05);
    v.r.gain.setTargetAtTime(r,t,0.05);
  }
}
/* COHERENCIA TEMPORAL DE LOS ENFRIAMIENTOS (ver la nota de
   cabecera): las compuertas que espacian los disparos viven en
   los módulos de física y daño y se miden en simTime — lastHit
   (06-damage; también compuerta del raspado de pared en
   03-terrain), car._lastSlam / car._lastLandSnd (11-physics) y,
   por cuerpo, o.lastThud / o.lastCar / o._sndT (06-damage). La
   grabadora NO las captura en sus fotos ni las reinicia al
   bifurcar, así que tras rebobinar y reanudar en vivo desde el
   pasado quedaban en el FUTURO de la línea vigente y cada
   compuerta leía un transcurrido negativo: choques, rocas y
   aterrizajes mudos hasta que simTime volvía a alcanzar la
   marca vieja (hasta ~30 s). Enforcement único, acá: si simTime
   retrocedió desde el cuadro anterior — cada cuadro del
   rebobinado y el primer cuadro tras una bifurcación — toda
   marca por delante de simTime vuelve a −9 («nunca», el
   centinela que ya usan las compuertas). En vivo continuo
   simTime nunca retrocede y esta función no toca nada. */
function auFixTimelineStamps(){
  if(typeof simTime!=='number')return;
  const jumped=auPrevSimTime<0||simTime<auPrevSimTime-1e-6;
  auPrevSimTime=simTime;
  if(!jumped)return;
  if(typeof lastHit!=='undefined'&&lastHit>simTime)lastHit=-9;
  if(typeof car!=='undefined'&&car){
    if(car._lastSlam!==undefined&&car._lastSlam>simTime)car._lastSlam=-9;
    if(car._lastLandSnd!==undefined&&car._lastLandSnd>simTime)car._lastLandSnd=-9;
  }
  if(typeof BODIES!=='undefined'){
    for(const o of BODIES){
      if(o.lastThud!==undefined&&o.lastThud>simTime)o.lastThud=-9;
      if(o.lastCar!==undefined&&o.lastCar>simTime)o.lastCar=-9;
      if(o._sndT!==undefined&&o._sndT>simTime)o._sndT=-9;
    }
  }
}
/* Per-frame audio update, called from the main loop (09-main). */
function updateAudio(dt){
  if(!audioCtx)return;
  selectRecordedEngine();
  const t=audioCtx.currentTime;
  /* MODO DE TIEMPO (grabadora, 15-time): la tasa firmada manda
     sobre todo lo demás —
       live    → camino de siempre (timeScale, cámara lenta);
       paused  → SILENCIO TOTAL: la compuerta timeGate va a 0 y
                 se vuelve enseguida; los loops quedan corriendo
                 mudos debajo y al despausar el sonido regresa al
                 instante, sin rearme;
       rewind  → las voces suenan A LA INVERSA (fundido a las
                 fuentes de buffer invertido) a la velocidad del
                 recorrido;
       forward → las voces suenan MÁS VELOCES, a la velocidad
                 del avance mantenido.
     Este enforcement va ANTES del corte por audioReady (pase
     DVR-2): antes vivía después y, con el motor aún sin
     decodificar, la pausa no cerraba ni la compuerta — el
     ambiente, que arranca por su cuenta, seguía sonando. Y en
     pausa ya no basta la compuerta: se SUSPENDE el contexto
     entero, que deja de renderizar — ningún loop (motor, agua,
     barro, rocas, neumáticos, ambiente) puede sonar, esté
     cableado como esté. Al salir de la pausa, el mismo
     enforcement reanuda el contexto; y en vivo reintenta el
     resume() si el gesto de arranque no lo desbloqueó (con la
     activación persistente basta un intento por cuadro). */
  const tRate=(typeof timeAudioRate==='function')?timeAudioRate():null;
  auTimeMode=tRate===null?'live':tRate===0?'paused':tRate<0?'rewind':'forward';
  auFixTimelineStamps(); // coherencia temporal: ninguna marca de enfriamiento de disparo puede quedar en el futuro de la línea vigente (ver auFixTimelineStamps)
  if(timeGate)timeGate.gain.setTargetAtTime(auTimeMode==='paused'?0:1,t,0.03);
  if(auTimeMode==='paused'){
    if(audioCtx.state==='running'){ audioCtx.suspend(); auSuspendedByPause=true; } // silencio estructural: el contexto no renderiza, nada suena
    revMix+=(0-revMix)*(1-Math.exp(-Math.max(dt,0.001)/0.08)); // al reanudar, nada de parpadeo de la voz invertida
    auApplyDirMix(t);
    prevAnyWater=!!car._anyWater; prevThrottle=input.throttle; // bordes sincronizados con el fotograma congelado: sin chapoteo ni rev fantasma al despausar
    return;
  }
  if(audioCtx.state!=='running'&&(auSuspendedByPause||auUserGestured)){ audioCtx.resume(); auSuspendedByPause=false; }
  if(!audioReady||!engSrc)return;
  const scrubbing=auTimeMode==='rewind'||auTimeMode==='forward';
  audioT+=dt;
  /* El SONIDO sigue la escala de tiempo: en vivo el factor
     objetivo es timeScale() (0,50× / 0,25× de cámara lenta) y
     audioRateScale lo persigue con un paso bajo de ~0,16 s, asi
     motor y efectos se ralentizan - velocidad de reproduccion y
     tono - sin cortes ni saltos, y al volver a 1x todo regresa
     suave a lo normal. En recorrido manda la MAGNITUD de la
     tasa firmada con el piso y el cap del bloque siguiente.
     Cada loop de abajo multiplica su playbackRate por ts. */
  /* En RECORRIDO la magnitud NO hereda la rampa visual desde
     0,30× ni el paso bajo de 0,16 s (pase DVR-2): con ambos, un
     mantenimiento corto sonaba MÁS LENTO en las dos direcciones
     y la dirección era inaudible. La magnitud de audio es
     max(1,|tasa|) aplicada al instante — la rampa de scrubRate
     ya es continua — y capada a 3×: avanzar se oye más veloz
     desde el primer cuadro y rebobinar suena al revés a ≥1×,
     acelerando con el mantenimiento. En vivo manda la cámara
     lenta, con su persecución suave de siempre. */
  let ts;
  if(scrubbing){ audioRateScale=clamp(Math.max(1,Math.abs(tRate)),1,3); ts=audioRateScale; }
  else{
    const tsTarget=(typeof timeScale==='function')?clamp(timeScale(),0.1,1):1;
    audioRateScale+=(tsTarget-audioRateScale)*(1-Math.exp(-Math.max(dt,0.001)/0.16));
    if(Math.abs(tsTarget-audioRateScale)<0.002)audioRateScale=tsTarget;
    ts=audioRateScale;
  }
  /* Fundido direccional: rebobinar lleva revMix a 1 (voces
     invertidas); vivo y avanzar lo devuelven a 0. */
  revMix+=((auTimeMode==='rewind'?1:0)-revMix)*(1-Math.exp(-Math.max(dt,0.001)/0.05)); // fundido rápido (0,05 s): la dirección se oye desde el primer cuadro del recorrido, no medio segundo después
  auApplyDirMix(t);
  splashCooldown=Math.max(0,splashCooldown-dt);
  revCooldown=Math.max(0,revCooldown-dt);
  const rpmX=clamp((car.rpm-750)/Math.max(1,spec.redline-750),0,1);
  let slipMax=0, mudWheels=0;
  /* Per-wheel mud aggregates for the squelch law (deformation pass):
     each mud wheel contributes its own rolling displacement, its
     own REAL deformation (sink rate + fresh press + dig) and its
     own slip churn; the sums are normalised by 4 wheels, so the
     loudness follows the total mud being worked, not the single
     worst wheel. */
  let mudRollS=0, mudDefS=0, mudChurnS=0;
  const hv=Math.hypot(car.vel.x,car.vel.z); // ground speed over the soil (rolling or sliding, any direction)
  for(let i=0;i<4;i++){
    const w=car.wheels[i], s=Math.abs(w.slip||0);
    if(s>slipMax)slipMax=s;
    if(!(w.contact&&w.terrain&&isMudZone(w.terrain.zone))){ mudPrevD[i]=-1; mudDefSm[i]*=0.8; continue; }
    mudWheels++;
    const sinkN=clamp((w.sink||0)/0.30,0,1); // 0 on the crust, 1 hub-deep
    /* Deformation rate: w.sink is the max of the Bekker sinkage and
       the carved rut depth, so its positive derivative is exactly
       "the ground under this tyre is giving way right now" — it
       fires when the vehicle sinks in on entry, ploughs deeper
       under load transfer, or digs with wheelspin, and it is zero
       for a wheel settled in its own rut, however deep. */
    const D=w.sink||0;
    let rate=0;
    if(mudPrevD[i]>=0&&dt>0.001&&dt<0.1)rate=clamp(Math.max(0,(D-mudPrevD[i])/dt)/0.30,0,1);
    mudPrevD[i]=D;
    mudDefSm[i]+=(rate-mudDefSm[i])*(1-Math.exp(-dt/0.15));
    /* Fresh press: sinkage ahead of the rut already carved here =
       virgin soil being deformed; only while actually moving over
       it (parked, the un-stamped gap under the tyre is not work). */
    const fresh=clamp(Math.max(0,(w.sinkS||0)-(w.rut||0))/0.18,0,1);
    const digN=clamp((w.dig||0)/0.15,0,1); // extra depth wheelspin is excavating
    const defI=clamp(Math.max(mudDefSm[i],fresh*clamp(hv/2.5,0,1),digN*clamp(s,0,1)),0,1);
    const rollI=clamp(hv/5,0,1)*(0.20+0.80*sinkN);
    const churnI=clamp((s-0.06)/0.90,0,1); // linear in slip (was squared: mid-slip was inaudible, see slip-audibility note)
    mudRollS+=rollI; mudDefS+=defI;
    mudChurnS+=churnI*(0.35+0.65*input.throttle)*(0.50+0.50*sinkN);
  }
  // El esfuerzo audible cae al levantar el pedal; el derrape por frenado
  // se oye en las cubiertas y el cambio descarga momentáneamente el motor.
  const load=clamp(input.throttle*(.70+.30*slipMax)*(car.shiftT>shiftTime()*.78?.35:1),0,1);
  /* Rate capped at ~1.5x (was 2.19x): past that the idle's pulse
     train turns into a knock. RPM still reads clearly because the
     lowpass and the gain open up with it. Slower smoothing (0.10 s)
     keeps rate steps from zipping. */
  /* A drowned engine (this build's engine-dead state: the intake
     flooded) makes no sound: the loop winds down and the gain
     closes, whatever the throttle. A damage-killed engine
     (car.engineDead, 06-damage) is just as silent — its dying
     cough is the one-shot playEngineDying, fired at the kill. */
  const engOff=!!car.drowned||!!car.engineDead;
  /* Audio-side smoothing: car.rpm is itself smooth (physics lerps it
     at 14/s), but its target tracks driven-wheel speed and `load`
     tracks the raw max wheel slip — both oscillate with the slip/grip
     cycle in mud, and with only the 0.10 s setTargetAtTime smoothing
     that wobble reached the pitch/gain/filter as audible surging
     under constant throttle. A second, slower low-pass here (rpm
     0.25 s, load 0.35 s) keeps the sound steady; real acceleration
     still reads, and the drowned-engine branch bypasses it so the
     wind-down stays immediate. */
  if(smRpmX<0){ smRpmX=rpmX; smLoad=load; }
  /* Upshift bridge: an upshift drops the rpm target ~35% at once
     (measured rpmX 0.74 -> 0.51), which read as the engine starting
     its run-up over again — twice per acceleration (shifts at ~46
     and ~71 km/h). For ~1.1 s after an upshift the audio rpm falls
     with a slow 1.25 s constant, gliding into the next climb. */
  if(loadedAudioProfile!==spec){loadedAudioProfile=spec;for(const key in spec.audio?.assets)if(key!=="engineLoop")eventSample(key);}
  if(car.gear!==smGear&&car.gear>0&&smGear>0&&auTimeMode==='live'){
    const sound=eventSample(car.gear>smGear?'gearUp':'gearDown');if(sound)auOneShot(sound,.32,1);
  }
  if(car.gear>smGear)shiftBridge=1.3;
  smGear=car.gear;
  if(shiftBridge>0)shiftBridge-=dt;
  const rpmTau=(rpmX<smRpmX&&shiftBridge>0)?1.5:0.25;
  smRpmX+=(rpmX-smRpmX)*(1-Math.exp(-dt/rpmTau));
  smLoad+=(load-smLoad)*(1-Math.exp(-dt/0.35));
  const engRate=(spec.audio?.pitch??1)*(engOff?0.45:0.82+smRpmX*0.62+smLoad*0.06)*ts;
  engSrc.playbackRate.setTargetAtTime(engRate,t,0.10);
  if(engRevSrc)engRevSrc.playbackRate.setTargetAtTime(engRate,t,0.10); // la voz invertida corre a la misma tasa: al fundir a ella, el motor suena al revés a la velocidad del recorrido
  engFilter.frequency.setTargetAtTime(engOff?120:(340+smRpmX*600+smLoad*240)*(0.55+0.45*ts),t,0.10); // el tono tambien baja con la escala: el lowpass se cierra al ralentizar
  engGain.gain.setTargetAtTime(!!f1Gain?0:engOff?0.004:0.10+smLoad*0.16+smRpmX*0.05,t,engOff?0.05:0.09);
  /* VOZ DEL FÓRMULA 1: con el F1 elegido, el loop diésel se calla
     (su ganancia va a 0 por encima de la ley de arriba, y se
     calla aunque la voz F1 aún esté decodificando) y manda la
     grabación real, con su propia ley sobre las MISMAS señales
     suavizadas (smRpmX/smLoad) y la misma escala de tiempo (ts):
     la grabación está a 7 420 rpm reales y la tasa la mapea al
     régimen del juego — 0,62 en ralentí (≈4 600 rpm) → 1,82 en
     el corte (≈13 500 rpm, el corte exacto del spec: el pulso
     de escape pasa de ~307 Hz a los ~900 Hz de un V8 a ese
     régimen) —, filtro que se abre hasta ~5,4 kHz y más nivel
     que el diésel: un F1 se oye. Ahogado o muerto (engOff) se
     desploma igual que el diésel. Con cualquier otro coche, la
     voz F1 queda en 0. (Con el respaldo sintetizado, f1Real
     false, rige su ley histórica: buffer a 4 500 rpm, rate
     0,50 → 3,0.) */

  if(f1Gain){
    if(!!f1Gain){
      const f1Rate=(engOff?(f1Real?0.28:0.30):f1Real?0.62+smRpmX*1.20+smLoad*0.06:0.50+smRpmX*2.50+smLoad*0.10)*ts;
      f1Src.playbackRate.setTargetAtTime(f1Rate,t,0.06);
      if(f1RevSrc)f1RevSrc.playbackRate.setTargetAtTime(f1Rate,t,0.06); // la invertida a la misma tasa: al rebobinar, el F1 suena al revés
      f1Filter.frequency.setTargetAtTime(engOff?200:(800+smRpmX*4600+smLoad*500)*(0.55+0.45*ts),t,0.08);
      f1Gain.gain.setTargetAtTime(engOff?0.003:0.085+smLoad*0.075+smRpmX*0.085,t,engOff?0.05:0.07);
    } else {
      f1Gain.gain.setTargetAtTime(0.0,t,0.05);
    }
  }
  /* Hard launch: throttle slammed from low at near-standstill -> rev */
  if((!f1Gain||eventSample('engineLaunch'))&&!engOff&&revCooldown<=0&&prevThrottle<0.55&&input.throttle>0.9&&Math.abs(car._speedFwd||0)<3){
    auOneShot(eventSample("engineLaunch")||revBuf,0.30,0.97+Math.random()*0.06,0); revCooldown=7; // the sample is a single soft diesel blip (see the rev-replacement note in the header)
  }
  if(!engOff&&prevThrottle>.55&&input.throttle<.12&&rpmX>.45&&auTimeMode==="live"){
    const sound=eventSample("engineOverrun");if(sound)auOneShot(sound,.24,1);
  }
  prevThrottle=input.throttle;
  /* Wind breathes slowly; river swells as the vehicle nears the band.
     Durante el RECORRIDO el ambiente sigue esta MISMA ley (pase
     DVR-3: ya no se funde a 0 — es audio de la simulación, con
     voz invertida registrada, y su dirección la funde revMix
     como la de todo loop; el río sigue la posición restaurada
     del coche, así que en la grabación suena donde sonaba). */
  if(ambForestGain)ambForestGain.gain.setTargetAtTime(0.05,t,0.4);
  if(ambWindGain)ambWindGain.gain.setTargetAtTime(0.027+0.011*Math.sin(audioT*0.23)+0.007*Math.sin(audioT*0.071+1.7),t,0.4);
  if(ambRiverGain){
    const z=car.pos.z, dz=z<RIVER.z0?RIVER.z0-z:z>RIVER.z1?z-RIVER.z1:0;
    ambRiverGain.gain.setTargetAtTime(0.24*Math.pow(clamp(1-dz/42,0,1),1.6),t,0.25);
  }
  /* Churn (continuous, no retriggered transient = no knocking):
     gain follows mud slip under throttle, or water displacement at
     speed; smoothed both ways so it swells and fades like sloshing. */
  const inWater=!!car._anyWater, spd=Math.abs(car._speedFwd||0);
  if(churnGain){
    // water splash loop: water displacement only (mud has its own loop below)
    let churn=0;
    if(inWater)churn=clamp((spd-1.2)*0.10+(slipMax>0.3?0.10:0),0,0.30);
    churnGain.gain.setTargetAtTime(churn,t,0.10);
    const churnRate=(0.92+clamp(spd/30,0,0.16))*ts;
    if(churnSrc)churnSrc.playbackRate.setTargetAtTime(churnRate,t,0.2);
    if(churnRevSrc)churnRevSrc.playbackRate.setTargetAtTime(churnRate,t,0.2);
  }
  /* Churned mud (its own squelch loop, distinct from the water
     splash). Continuous law, no on/off gates, built from the
     per-wheel aggregates above (deformation pass): rolling
     displacement + REAL deformation (sink rate / fresh press /
     dig) + slip churn, the churn swelling a little more when the
     vehicle is barely moving (stuck and digging). Because the
     deformation term is the biggest of the three, the sound now
     answers to the mud actually being worked: loudest on a first
     pass through virgin soil and while sinking or digging in,
     quieter rolling in a rut already carved, silent parked.
     Smoothed at 0.16 s so it tracks the deformation without
     switching (the sink-rate term is already smoothed at 0.15 s
     per wheel, so the two together don't lag audibly). */
  if(mudChurnGain){
    let mg=0, mudRate=0.85;
    if(mudWheels>0){
      const rollA=mudRollS/4, defA=mudDefS/4, churnA=mudChurnS/4;
      const stuck=clamp(1-hv/6,0,1);                 // 1 when barely moving
      mg=clamp(0.16*rollA+0.20*defA+0.52*churnA*(0.65+0.35*stuck),0,0.60);
      mudRate=0.85+0.25*defA+0.20*churnA+clamp(hv/40,0,0.08);
    }
    mudChurnGain.gain.setTargetAtTime(mg,t,0.16);
    if(mudChurnSrc)mudChurnSrc.playbackRate.setTargetAtTime(mudRate*ts,t,0.25);
    if(mudRevSrc)mudRevSrc.playbackRate.setTargetAtTime(mudRate*ts,t,0.25);
  }
  /* One-shot only for the plunge into water, softened: starts past
     the sample's onset transient and the gain is capped. */
  if(splashCooldown<=0&&inWater&&!prevAnyWater){
    auOneShot(splashBuf,clamp(0.18+spd*0.06,0.18,0.45),0.95+Math.random()*0.1,0.07);
    splashCooldown=0.5;
  }
  prevAnyWater=inWater;
  /* Tyre rolling per surface (tyre pass, see header). Per wheel:
     vote for its zone weighted by real load and reduced when
     submerged; zone weights low-passed in JS (tau 0.15 s) and all
     params via setTargetAtTime (0.12 s), so surface changes
     crossfade instead of cutting. Speed law measured in header. */
  if(tyreRollGain){
    /* RECORRIDO (pase DVR-3): las voces de neumático YA NO se
       callan — el viaje en el tiempo aplica a toda la
       simulación. Son ruido generado: estadísticamente idéntico
       al revés (no hay dirección que invertir en ruido), así que
       siguen esta misma mezcla — calculada sobre el estado
       RESTAURADO de la grabación — con la tasa general `ts`
       (magnitud del recorrido): avanzando suenan más veloces y
       rebobinando corren a la velocidad del viaje, como todo. */
    const staticLoad=Math.max(1,spec.mass*9.81/4);
    const raw={}; for(const k in TYRE_PROFILES)raw[k]=0;
    let wSum=0, sinkW=0, slideHard=0;
    for(let i=0;i<4;i++){
      const w=car.wheels[i];
      if(!w.contact||w.lost||!w.terrain)continue;
      const z=TYRE_PROFILES[w.terrain.zone]?w.terrain.zone:'dirt';
      const wet=clamp((w.waterDepth||0)/0.22,0,1);
      const wgt=clamp((w.load||0)/staticLoad,0,1.5)*(1-0.75*wet);
      if(wgt<=0.001)continue;
      raw[z]+=wgt; wSum+=wgt; sinkW+=wgt*clamp((w.sink||0)/0.30,0,1);
      if(z==='asphalt'||z==='dirt'||z==='cement'){
        const sl=clamp(((w.rho||0)-0.9)/0.5,0,1)*clamp(Math.abs(w.slipAngle||0)/0.18,0,1);
        if(sl>slideHard)slideHard=sl;
      }
    }
    const kSm=1-Math.exp(-dt/0.15);
    let smSum=0;
    for(const k in TYRE_PROFILES){ tyreZoneSm[k]+=(raw[k]-tyreZoneSm[k])*kSm; smSum+=tyreZoneSm[k]; }
    tyreSinkSm+=(((wSum>0.01?sinkW/wSum:0))-tyreSinkSm)*kSm;
    const avgW=clamp(smSum/4,0,1.25);
    let rollT=0, gritT=0;
    if(smSum>0.01){
      let mRoll=0,mFreq=0,mGrit=0,mGfreq=0;
      for(const k in TYRE_PROFILES){
        const p=TYRE_PROFILES[k], f=tyreZoneSm[k]/smSum;
        mRoll+=p.roll*f; mFreq+=p.freq*f; mGrit+=p.grit*f; mGfreq+=p.gfreq*f;
      }
      const sg=sstep(0.35,1.6,hv)*Math.pow(clamp(hv/13,0,1),0.75);
      rollT=0.9*mRoll*sg*avgW;
      gritT=mGrit*sg*avgW;
      const fSpd=0.82+0.45*clamp(hv/16,0,1);
      tyreRollFilter.frequency.setTargetAtTime(Math.max(120,mFreq*fSpd*(1-0.22*tyreSinkSm)),t,0.12);
      tyreGritFilter.frequency.setTargetAtTime(mGfreq*(0.9+0.3*clamp(hv/16,0,1)),t,0.12);
      /* Squeal: only the hard-surface share of the mix can sing,
         and only while VD says the tyre is past its peak (rho)
         AND sliding sideways (slip angle) at real speed. */
      const hardShare=(tyreZoneSm.asphalt+tyreZoneSm.dirt+(tyreZoneSm.cement||0))/smSum;
      const sqT=0.085*slideHard*hardShare*sstep(2.5,6,hv)*clamp(avgW,0,1);
      tyreSquealGain.gain.setTargetAtTime(sqT*(spec.audio?.squeal??1),t,0.08);
      tyreSquealFilter.frequency.setTargetAtTime(clamp(950+38*hv,950,1650),t,0.1);
    } else {
      tyreSquealGain.gain.setTargetAtTime(0,t,0.08);
    }
    tyreRollGain.gain.setTargetAtTime(rollT*(spec.audio?.roll??1),t,0.12);
    tyreGritGain.gain.setTargetAtTime(gritT*0.8,t,0.12);
    if(tyreGritLfoDepth)tyreGritLfoDepth.gain.setTargetAtTime(gritT*0.45,t,0.12);
    /* Las voces de neumatico tambien siguen la escala: fuentes y
       LFO de crujido multiplican su velocidad por ts. */
    if(tyreSrcRoll)tyreSrcRoll.playbackRate.setTargetAtTime(ts,t,0.12);
    if(tyreSrcGrit)tyreSrcGrit.playbackRate.setTargetAtTime(1.37*ts,t,0.12);
    if(tyreSrcSqueal)tyreSrcSqueal.playbackRate.setTargetAtTime(0.83*ts,t,0.12);
    for(const lf of tyreLfos)lf.osc.frequency.setTargetAtTime(lf.base*ts,t,0.12);
  }
  /* Rodadura de ROCAS (loop CC0, ver startRockRoll): una sola voz
     agregada, como las de neumático. Cada roca despierta y en
     contacto (suelo o sobre el coche) vota con su velocidad de
     superficie — traslación horizontal o giro × radio, lo que
     ruede más — pesada por su masa en logaritmo y atenuada por la
     distancia al coche; la suma se capa y se suaviza a 0,14 s, así
     una piedra que rueda suena continuo, crece al acercarse o al
     rodar más rápido, y calla al detenerse o al quedarse dormida.
     Una roca apoyada quieta sobre el techo no aporta: sin
     velocidad de superficie no hay rodadura. */
  if(rockRollGain){
    let roll=0, wSurf=0;
    if(typeof BODIES!=='undefined'){
      for(const o of BODIES){
        if(o.kind!=='rock'||o.dead||o.rest||!(o.ground||o.onCar)||!o.vel)continue;
        const surf=Math.max(Math.hypot(o.vel.x,o.vel.z),(o.ang?o.ang.length():0)*(o.R||0.5)*0.8);
        if(surf<0.35)continue;
        const d=car.pos.distanceTo(o.mesh.position); if(d>48)continue;
        const mF=clamp(Math.log10(o.mass+10)/3.2,0.25,1.15);
        const w=clamp((surf-0.3)/3.2,0,1)*mF*(1-d/48);
        roll+=w; wSurf+=w*surf;
      }
    }
    roll=clamp(roll*0.55,0,0.5);
    rockRollGain.gain.setTargetAtTime(roll,t,0.14);
    const rockRate=(roll>0.004?clamp(0.8+(wSurf/Math.max(roll,1e-4))*0.05,0.8,1.3):0.9)*ts;
    if(rockRollSrc)rockRollSrc.playbackRate.setTargetAtTime(rockRate,t,0.25);
    if(rockRevSrc)rockRevSrc.playbackRate.setTargetAtTime(rockRate,t,0.25);
    if(rockRollFilter)rockRollFilter.frequency.setTargetAtTime(430+roll*620,t,0.2);
  }
}

