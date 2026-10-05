# Ceci de bajo consumo: notas para retomar

Estado al 2026-09-24. Resumen de lo discutido sobre Ceci, ClaudIA y cómo hacer un bot
que corra con el máximo de features en hardware tipo "papa" (Huawei Y5, Android 9,
32 bits, ~1,8 GB de RAM).

---

## Contexto

- **Ceci**: bot propio (Node + Baileys + Gemini). Empezó como un intento de recrear ClaudIA.
  Corre en el Huawei burner desde el 2026-09-24 por Termux. Ya está en un grupo de prueba
  con un amigo y distingue quién le habla.
- **ClaudIA**: bot original de un amigo, construido entre varios devs de la comunidad.
  Fork: `github.com/leomenini/ClaudIA` (upstream: `gauchitodev/ClaudIA`). Es un framework
  de bot de grupo (linaje GataBot → SawBot) con ~200 plugins, better-sqlite3 y yt-dlp.
  Ya perdió el número una vez por volumen.
- **Hermóðr** (`emiliano-go/hermodr`): cliente de escritorio de WhatsApp sobre
  `whatsapp-rust`. Lección clave: rechazar el history sync es la gran ganancia de memoria.
  Reporta ~35 MB para el núcleo del protocolo, storage incluido.

## Decisiones tomadas

- Partir de Ceci (que ya anda) e importar features de ClaudIA de a una, pasando por las
  mismas mitigaciones. Portar **ideas**, no código: la arquitectura de plugins de ClaudIA
  arrastra dependencias implícitas.
- Objetivo del proyecto: alternativa **de bajo consumo de memoria**, para que una papa
  corra el bot con el máximo de features.
- **Primero medir Ceci** (línea base, grupo de control), después comparar con ClaudIA.

---

## Paso 1: medir Ceci (lo primero al volver)

### Foto instantánea por ssh

```bash
grep -E 'VmRSS|VmHWM' /proc/$(pgrep -f "node.*src/index.js" | head -1)/status
grep MemAvailable /proc/meminfo
```

- `VmRSS`: memoria actual del proceso. `VmHWM`: **pico** desde que arrancó.
- Si falta `pgrep`: `pkg install procps`. Si el patrón no matchea: `pgrep -af node`.

### Log periódico dentro de Ceci (`src/index.js`)

```js
const mb = (n) => (n / 1048576).toFixed(1);
console.log(`[boot] ${new Date().toISOString()}`);
setInterval(() => {
  const m = process.memoryUsage();
  console.log(`[mem] rss=${mb(m.rss)} heap=${mb(m.heapUsed)} external=${mb(m.external)}`);
}, 15 * 60 * 1000).unref();
```

- `external` = Buffers (audios, imágenes). La línea `[boot]` delata reinicios no hechos a mano.

### ¿Android la está matando? (con cable)

```bash
adb logcat -b events | grep -i am_kill
```

### Escenarios

1. **Reposo**: pantalla apagada un rato largo (es también el pendiente 1 del README).
2. **Uso normal**: el grupo con el amigo.
3. **Ráfaga**: varios mensajes seguidos de los dos, con `modoSugerencia: true`
   (procesa y consulta a Gemini pero no manda nada: carga real, cero riesgo de ban,
   solo gasta RPD).

---

## Paso 2: datos de ClaudIA

- El amigo no necesita terminal: **`.estado`** (solo moderadores) ya muestra el RSS del
  proceso y la carga del sistema. Pedirle 2 o 3 capturas: recién reiniciada y después de
  una noche movida.
- Para cosas más técnicas, preguntarles a los devs de la comunidad que la armaron.
- Comparación controlada opcional en la PC, limitando la memoria:
  `systemd-run --user --scope -p MemoryMax=400M npm start`. Sirve para diferencias
  relativas entre Ceci y ClaudIA, y para medir ClaudIA con grupos de plugins apagados.

## Primeros PRs posibles para ClaudIA

- Agregar a `.estado` el **pico** (`VmHWM`) y `MemAvailable`. Un par de líneas.
- El watcher de recarga de plugins (`watchPlugins` en `load-functions.js`) está siempre
  activo. Cada recarga reimporta con `?update=...` y los módulos ESM no se descargan:
  la versión vieja queda en memoria. Propuesta: activarlo solo en desarrollo.
- Antes de invertir en PRs, hablar con el autor sobre qué le interesa recibir.

---

## Dónde se juega la memoria (capas)

| Capa | Qué es | Palancas |
|---|---|---|
| Piso | Runtime + protocolo + sesión | Baileys/Node → whatsmeow/Go → whatsapp-rust. Flags de Node: `--max-old-space-size`, `--optimize-for-size` |
| Carga de features | Qué código está en RAM | Carga perezosa con `import()` dinámico; perfiles en config ("papa", "normal", "completo") |
| Estado | Datos en RAM vs disco | En RAM solo lo caliente; SQLite consulta sin cargar; con JSON, no leer el archivo entero en cada operación |
| Picos | Features pesadas | Un trabajo pesado a la vez (cola), streaming a disco en vez de buffers, topes de tamaño y duración, subprocesos, no transcodificar si no hace falta |

- Lo que mata a la papa son los **picos**, no el promedio. El objetivo es un
  **presupuesto de memoria**: cualquier combinación de pedidos tiene que caber, en el
  peor caso, debajo de un techo definido.
- El lenguaje (Rust/Go) baja el piso, pero no los picos: ffmpeg ya es C.
- Orden por retorno: medir → cortar history sync → serializar y hacer streaming de lo
  pesado → carga perezosa → cambiar de runtime (último por costo, no porque no sirva).

### Cosas baratas para chequear en Ceci

- ¿Tiene `syncFullHistory: false` y `shouldSyncHistoryMessage: () => false`?
  ClaudIA ya los usa (`main.js`).
- Las notas de voz son Opus y Gemini las acepta directo: se pueden "escuchar" sin ffmpeg.

---

## Features a importar de ClaudIA

### Pieza central: llamada con salida JSON

ClaudIA hace **una** llamada con esquema JSON que devuelve `respuesta`, `buscar`,
`recordar`, `fuentes` y el comando detectado. Así la memoria automática sale sin requests
extra. Si Ceci pasa a JSON, repasar la personalidad con `npm run prompt`: el formato
puede cambiar cómo suena. (Ya lo hice en el bot de Telegram.)

### Cascada de proveedores (`lib/respaldo-ia.js`)

- Un solo cliente compatible con OpenAI, con una lista de URL + key + modelos.
  Cada proveedor se usa solo si tiene key.
- Notas de los comentarios de ClaudIA (a 2026-09-23): Llama en Groq retirado
  (2026-08-16); Cerebras cerró el free tier (2026-08-17, da 402); OpenRouter `:free`
  ~20 req/min y ~200/día. Los free tiers rotan seguido.
- Qwen en Groq devuelve el razonamiento entre `<think>...</think>`: limpiarlo antes de
  mandar (`sinRazonamiento`).
- La personalidad calibrada para flash-lite no suena igual en otro modelo: probar el
  respaldo con `npm run prompt`.

### Memoria persistente

Opciones para el Huawei (32 bits, sin compilar si se puede):

- **JSON por chat**, escrito cada tanto. Sin nada nativo.
- **`node:sqlite`**, el SQLite de Node. Sin compilar, pero experimental y dependiente de
  la versión de Node en Termux.
- **better-sqlite3**, como ClaudIA. Hay que compilarlo en el cel
  (`pkg install python build-essential`, `export GYP_DEFINES="android_ndk_path=''"`).
  Lo más frágil en 32 bits con poca RAM.

### "¿Es verdad?" con búsqueda

- Son **dos** llamadas: Gemini descarta en silencio `google_search` si se pide salida
  JSON. La primera decide `buscar` y la segunda busca. Cada pregunta verificable gasta
  2 del RPD (500/día en el free tier).
- Solo funciona con Gemini: si cae la cascada, decir que no pudo buscar en vez de inventar.
- Las fuentes se guardan en memoria (`lib/fuentes.js`) y se mandan solo si las piden.

### Comandos

- **`.recordá`** (`lib/memoria-grupo.js`): solo grupos, tope de 40 por grupo, 5 a 200
  caracteres, rechaza contraseñas, plata, direcciones y salud. Decidir si en Ceci
  también va en chats privados.
- **`.apuestas`**: no existe como comando. Las apuestas están repartidas en casino,
  `.mercados`/`.jugar` y `.timba`, y **todo depende de UruCoins**: traerlo es traer la
  economía entera.
- **`.top`** es ambiguo: `.baltop` (monedas, depende de UruCoins), `.ranking` (mensual,
  por reacciones) o los tops de `fun-tops.js`. Los de `fun-tops.js` **no**: mencionan a
  todo el grupo de un saque (riesgo de ban) y requieren bot admin.
- Los comandos con punto se resuelven en código, sin gastar RPD. El filtro de Ceci
  necesita una vía aparte para ellos.

### Mitigación que va antes que cualquier feature

Espaciado **global** entre chats (ClaudIA: al menos 1,5 s entre mensajes, máximo una
respuesta cada 20 s por grupo) + indicador "escribiendo…". Ceci tiene cola por chat
pero no un espaciado entre chats distintos.

### No traer

- **Iniciativa**: choca con "nunca inicia", una de las mitigaciones centrales.

---

## Preguntas abiertas

- ¿La papa tiene que poder **todo sola**, o vale apoyarse en otra máquina (PC, mini PC)
  para lo pesado (worker remoto)? Decide si el techo lo pone el hardware o la arquitectura.
- ¿Qué se busca con `.apuestas` y `.top`: la economía completa o algo liviano sin monedas?
- ¿Cambiar de runtime (Go/Rust) por rendimiento, o como proyecto de aprendizaje?
  Está bien cualquiera de las dos, pero conviene saber cuál es.
