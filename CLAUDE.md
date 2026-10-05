# chatBotAI — bot de WhatsApp personal

Bot que responde mensajes de WhatsApp con Gemini detrás. Uso personal, para jugar.
No es un producto ni atiende clientes.

El documento de arranque es `whatsapp-bot-brief.md` — objetivo, restricciones y las
mitigaciones obligatorias. **Leerlo antes de tocar el comportamiento del bot.**

---

## TLDR: cómo lanzarlo

```bash
npm start          # equivale a: node src/index.js
```

La primera vez imprime un QR en la terminal: se escanea desde
**WhatsApp → Dispositivos vinculados**. La sesión queda en `auth/` y no hay que
volver a escanear.

Al conectar tiene que verse algo así:

```
[ok] conectado como 5989xxxxxxx:58@s.whatsapp.net (Leandro)
[!!] ENVIO REAL ACTIVO — delay 3-9s, max 20 respuestas cada 1h por chat
[ok] historial: hasta 30 mensajes por chat (los dos lados)
[ok] modelo: gemini-3.1-flash-lite | prompt: 3301 caracteres
[ok] whitelist: 1 entrada(s) | grupos: no
[!!] CHAT ABIERTO — responde TODO mensaje entrante de la whitelist sin nombrarla (en grupos y en mis propios mensajes igual hace falta "ceci")
[ok] tambien responde: citas a sus mensajes si | mis propios mensajes si
[ok] ignora mensajes de mas de 120s (backlog al reconectar)
[ok] escuchando y RESPONDIENDO. Ctrl+C para cortar.
```

Si la primera línea de estado dice `modo sugerencia` en vez de `ENVIO REAL ACTIVO`,
el bot **no manda nada**: imprime la respuesta en consola para copiarla a mano.
Se cambia con `modoSugerencia` en `config.json`.

**Cómo se la invoca** (se llama **Ceci**), desde cualquier chat de la whitelist:

- **Sin nombrarla**, con `requiereNombre: false` (el modo de hoy): contesta todo
  mensaje entrante de un chat habilitado. Es un autoresponder *dentro* de la
  whitelist.
- **Nombrándola** en cualquier parte del mensaje: `ceci que hora es`,
  `che ceci, contame algo`. No distingue mayúsculas. Es lo único que vale con
  `requiereNombre: true`.
- **Citando** (respondiendo) un mensaje suyo: sirve para seguir un hilo sin
  repetir el nombre en cada vuelta.
- **Desde los mensajes propios de Leandro**, para poder probarla sin depender de
  que escriba el otro. **Estos siempre exigen la palabra clave**, aunque
  `requiereNombre` esté en `false` — ver más abajo, es la guarda anti-loop.

Se apagan por config: `requiereNombre`, `palabraClave`, `responderCitas`,
`responderMisMensajes`.

**Para iterar la personalidad no hace falta nada de esto:** `npm run prompt`
ejercita el prompt contra la API sin tocar WhatsApp. Ver más abajo.

**Requisitos:** Node 20+, y `GEMINI_API_KEY` en el entorno o en un `.env`
(ver `.env.example`). La key sale de AI Studio, free tier.

**Correr el bot vincula un número de WhatsApp.** Dos instancias a la vez se pisan la
sesión con un `connectionReplaced`. Arranca el bot el dueño del número, no un agente.

---

## Estado actual

Las cinco fases del brief están implementadas y el envío real está **activo**
(`modoSugerencia: false`).

**El proyecto se está mudando a un teléfono burner** (2026-09-22). Eso contesta la
última pregunta abierta del brief — *"¿vale la pena migrar a un chip prepago aparte y
sacarse el riesgo de encima?"* — y es lo que justifica todo lo demás de abajo: hasta
ahora cada decisión de comportamiento se defendía con *"corre sobre el número
personal"*, y eso dejó de ser cierto. **Un ban sigue siendo molesto, pero ya no cuesta
el número que Leandro usa para todo.** Hasta que el burner esté vinculado, el bot
sigue corriendo sobre el número personal y todo esto aplica igual.

### La personalidad (2026-09-22)

Ceci pasó por cuatro versiones: **Claudia** (bot rioplatense genérico), una
*"científica sexy"* condescendiente, una **chica de anime que explicaba** literatura,
historia, filosofía y ciencias — y la de hoy, que es esa misma **bajada un par de
cambios**. Bilingüe, contesta en el idioma en que le escriben con los tics japoneses
intactos.

**Por qué se bajó** (2026-09-22, sobre la marcha y con el bot ya en vivo): la versión
que explicaba sonaba a tesis. Promediaba **385 caracteres**, le contestaba a un
`"jajaja"` con un párrafo sobre la segunda ley de la termodinámica, y metía
"epifenómeno" y "quintaesencia" en un chat de WhatsApp. Tres cambios al prompt —el
techo a 100/300 caracteres, "hablá fácil", y "nunca contestes una pavada con una
reflexión sobre la existencia"— la dejaron en **140 de promedio**, con la entropía
explicada como un castillo de naipes. Sigue siendo nerd; dejó de ser insufrible.

**La lección, para la próxima vez que se toque:** el problema no era el tema, era el
registro. No hubo que sacarle la filosofía, hubo que decirle que es una amiga en un
chat y no una profesora dando clase.

`palabraClave` y `gemini.systemPrompt` tienen que seguir siendo coherentes: el prompt
le dice cómo se llama, la palabra clave es cómo se la invoca.

Tres reglas del prompt que parecen de estilo y no lo son:

1. **Variar los tics.** Sin la regla explícita, "baka" salía en 4 de cada 5 respuestas
   en la versión vieja. El brief lista las **respuestas idénticas** entre lo que
   dispara flags de WhatsApp: repetirse es riesgo, no aburrimiento.
2. **El largo, medido en caracteres.** La primera versión de esta personalidad decía
   *"una o dos líneas para charlar, cinco o seis para explicar"*, y el modelo escribía
   párrafos corridos sin un solo salto de línea: **todo salía de 380 a 720 caracteres,
   incluso un "jajaja"**. Contar líneas no sirve para medirlo, porque siempre da 1. Con
   el tope dicho en caracteres (hoy ≈100 para charlar, 300 de techo para explicar), ese
   mismo "jajaja" bajó a 64.
5. **Hablá fácil, y nunca contestes una pavada con una reflexión sobre la existencia.**
   Las dos reglas que bajaron el registro de tesis a chat. Sin ellas el modelo escribe
   "epifenómeno" y le contesta a un "jajaja" con termodinámica.
3. **Nada de asteriscos, guiones bajos ni `~` alrededor de palabras.** Al revés de lo
   que parece: WhatsApp **sí** interpreta `*negrita*`, `_cursiva_` y `~tachado~`. No
   salen como símbolo crudo, salen formateados. Eso tiene dos consecuencias:
   - Una personalidad que explica escribe markdown sola. El modelo tiró
     `*epifenómeno*` dos veces en las pruebas, queriendo cursiva: en WhatsApp sale
     **en negrita**. Queda a mensaje redactado, no tipeado.
   - Peor: **`~` era uno de los tics**. Dos `~` en el mismo mensaje tachan todo lo que
     queda en el medio, así que un `"ne~ ... fufu~"` sale con la frase del medio
     tachada. Por eso los tics de la lista ya no llevan `~` pegado.
4. **Como mucho una de cada tres respuestas cierra con pregunta.** El método socrático
   degenera solo: en el hilo de 30 turnos, **12 de 14 respuestas terminaban en "?"**.
   Decirle "no dos seguidas" no alcanzó; hubo que ponerle la proporción y darle los
   cierres alternativos. Una estructura que se repite es de las cosas que el brief
   lista como riesgo.

### `npm run prompt` — probar sin exponerse

`scripts/probar-prompt.js` ejercita el prompt contra la API **sin tocar WhatsApp**:
`src/gemini.js` no importa Baileys ni nada, así que se usa suelto. Solo consume RPD.
**Encender el bot para iterar la personalidad es exponerse al pedo.**

```bash
npm run prompt              # guion corto: voz, largo variable, bilingue, falta de respeto
npm run prompt -- largo     # 30 turnos, para ver si el personaje se diluye
npm run prompt -- grupo     # varios interlocutores con prefijo "Nombre:"
npm run prompt -- "una consulta suelta"
```

No usa `cargarConfig()` a propósito: esa función también exige un `whitelist.json` no
vacío, y el harness no tiene nada que ver con la whitelist.

Mide solo, sin que haya que leer a ojo: largo en caracteres, tics con límite de
palabra (sin eso, *"para"* cuenta como *"ara"*), markdown, emojis, si arranca igual
que la anterior, y cuántas respuestas terminan en pregunta — si son todas, la
personalidad se volvió fórmula.

### Próxima sesión

**Desde el 2026-09-24 corre en el propio burner, en Termux** (Huawei AMN-LX3,
Android 9, **32 bits y 1,8 GB de RAM**: Android lo va a matar más de lo normal). Se
vinculó por código; la sesión vieja de la PC quedó en `auth-burner-pc/` (desvincularla
en WhatsApp cuando el teléfono ande estable). Cómo está montado, cómo entrar por SSH
(`CECI_CEL_IP` en el `.env` de la PC) y cómo actualizar el código: sección *"Cómo quedó
montado en el burner"* del README. Queda:

1. **Ver el grupo en envío real.** Verificado en modo sugerencia el 2026-09-22: pasa
   el filtro por palabra clave, el prefijo `Leandro:` llega bien y Ceci no lo copia al
   responder. Falta verla mandando de verdad y en una charla de varios a la vez.
2. **Ver que sobreviva en el teléfono**: pantalla apagada un rato largo, y un reinicio
   del cel para confirmar que `~/.termux/boot/ceci.sh` lo levanta solo.
3. **Bajar el ratio de preguntas.** El método socrático degenera en fórmula: llegó a
   terminar en "?" 12 de 14 veces, y con la proporción explícita en el prompt bajó a
   5 de 7. El objetivo es 1 de 3. `npm run prompt` lo reporta en cada corrida.
4. **Verificar el descarte de backlog** — el único punto que quedó sin probar desde el
   principio: cortar con Ctrl+C, que el otro escriba, esperar 2 minutos y volver a
   arrancar → esos mensajes deben salir como `IGNORA — mensaje viejo`, sin ráfaga. En
   el teléfono se va a verificar solo, porque Android va a matar el proceso seguido.

### Ideas postergadas

- `ceci reset` para que el contacto corte el hilo del historial cuando cambia de tema.
- Expirar el historial tras X minutos de inactividad, para que una charla de ayer no
  se cuele en la de hoy.

Ambas quedaron para después de ver el comportamiento en vivo.

---

## Arquitectura

Node 20, ESM, sin framework. Un proceso, todo en memoria.

| Archivo | Responsabilidad |
|---|---|
| `src/index.js` | Conexión Baileys, handler de mensajes, orquestación del envío |
| `src/config.js` | Carga y valida `config.json` + `whitelist.json`, normaliza JIDs |
| `src/filtro.js` | Decide si un mensaje amerita respuesta. Solo clasifica, no manda |
| `src/gemini.js` | Cliente HTTP de la API de Gemini. `fetch` nativo, sin SDK |
| `src/cola.js` | Cola serial por chat: nunca dos respuestas en paralelo al mismo JID |
| `src/rateLimit.js` | Ventana deslizante de respuestas por chat |
| `src/historial.js` | Historial corto por chat, en memoria |
| `scripts/probar-prompt.js` | Banco de pruebas del prompt. No toca WhatsApp (`npm run prompt`) |

En grupos, `conAutor()` (en `index.js`) le pega el nombre del que habla adelante de la
consulta: `Luis: ceci que opinás`. **No es cosmético.** La API no tiene campo de autor
por turno — el rol es `user` o `model` y nada más — así que sin el prefijo tres
personas le llegan a Gemini como una sola voz anónima y Ceci le contesta a uno creyendo
que habla con otro. El prefijo entra en la consulta y en el historial, y el prompt le
dice que no lo copie al responder.

El nombre sale de `msg.pushName`, que **lo elige el participante**: es entrada ajena. Se
le sacan saltos de línea y `:` y se corta a 24 caracteres, porque si no, alguien puede
ponerse de nombre algo que fabrique un turno de otra persona y hacerle creer a Ceci que
lo dijo alguien más.

**Flujo:** `messages.upsert` → dedupe por `key.id` → `evaluar()` → si pasa, se encola
por JID → `responder()` → rate limit → recorte a 2000 chars → Gemini con historial →
guardar en historial → delay → `sendMessage`.

**Configuración:** `config.json` (parámetros, versionado) y `whitelist.json` (JIDs,
**gitignored** porque tiene datos personales; el formato está en el README).
Gitignored también: `auth/`, `.env`, `node_modules/`.

---

## Restricciones no negociables

Un ban no es "se cayó el bot", es perder el número. Lo que dispara flags no es la
librería, es el **comportamiento**. Con el burner la *consecuencia* de un ban bajó
mucho; la *probabilidad* no cambió nada, así que las mitigaciones siguen:

1. **Whitelist.** Solo responde a JIDs explícitos. Todo lo demás se ignora en silencio.
   Es la que más reduce la superficie. **Ojo con los grupos**: la whitelist se valida
   contra el JID del grupo, no contra el del autor (`filtro.js`), así que habilitar un
   `@g.us` le da acceso al bot a **todos** sus participantes, estén o no en la lista, y
   a cualquiera que entre después. Agregar un grupo no es como agregar un contacto.
2. **Invocación.** Pasó por tres niveles, cada vez más relajada a propósito: prefijo
   `!bot` al principio → palabra clave en cualquier parte + citas + mensajes propios
   (2026-08-22) → **`requiereNombre: false`** (2026-09-22), que contesta todo mensaje
   entrante de un chat habilitado sin nombrarla. Dentro de la whitelist es un
   autoresponder. Eso se pagó con el burner; sobre el número personal no se hacía.

   **Dos excepciones que no son configurables** y viven en `filtro.js`:

   - **Los mensajes propios siempre exigen la palabra clave.** Son `fromMe`, igual que
     las respuestas del bot. Sin esa exigencia, *cualquier* respuesta suya se invocaría
     a sí misma y el bot quedaría hablando solo para siempre. Ver `idsEnviados` abajo.
   - **En grupos siempre hace falta nombrarla o citarla.** Sin eso, cada mensaje de
     cada participante gasta un request: un grupo activo quema los 500 RPD del día en
     una tarde y manda la ráfaga que el brief lista como disparador de flags.

   Si `requiereNombre` falta en `config.json`, se exige el nombre. El default es el
   estricto, no el permisivo.

   El costo aceptado del modo abierto: se dispara siempre, incluso sin intención. Con
   `requiereNombre: true` vuelve el costo viejo, más chico pero no nulo — si alguien
   menciona a una Ceci de carne y hueso, el bot contesta. El límite de palabra del
   regex sí evita el caso vecino: "cecilia" no dispara.
3. **Delay aleatorio** de 3-9s antes de mandar. Nunca instantáneo.
4. **Nunca iniciar.** El único `sendMessage` vive dentro de `responder()`, que solo
   corre disparado por un mensaje entrante. Sin broadcasts ni mensajes programados.
5. **Modo sugerencia** como toggle de riesgo cero.
6. **Rate limit** propio por chat, contra ráfagas. Con `requiereNombre: false` el tope
   se toca de verdad, no en teoría: hay que mirarlo. La fórmula está más abajo.

Además, todo lo que produzca **duplicados o ráfagas** es un riesgo directo, no un bug
cosmético. Por eso existen el dedupe por id, la guarda de reconexión única y el
descarte de mensajes viejos.

### `idsEnviados` no es opcional

`src/index.js` registra el id de cada respuesta que manda el bot. Además de detectar
las citas, es la **guarda anti-loop**: como los mensajes propios ahora invocan al bot
y las respuestas del bot también son `fromMe`, una respuesta que diga "ceci"
—`"Sí, soy Ceci"` alcanza— se invocaría a sí misma para siempre, mandando
mensajes sin parar sobre el número personal.

Hoy Baileys inserta lo que envía el bot como tipo `'append'`
(`Socket/messages-send.js:1137`) y el handler solo procesa `'notify'`, así que el
loop ya estaría cortado — pero eso es un detalle interno que puede cambiar en
cualquier release. El chequeo `loEnvioElBot()` va **primero en el handler** y no
depende de ninguna opción de config. No quitarlo.

---

## Decisiones tomadas (y por qué)

- **Baileys, no whatsapp-web.js.** Habla el protocolo por WebSocket: sin Chromium,
  menos RAM, menos frágil ante cambios de WhatsApp Web.
- **`baileys@7.0.0-rc14`.** Es lo que los mantenedores publican como `latest`; la
  línea 6.x quedó como `legacy`. Si algo se rompe raro, la versión es el primer
  sospechoso.
- **Modelo `gemini-3.1-flash-lite`, pineado.** `gemini-2.5-flash` devuelve 404
  (*no longer available to new users*). Se midieron seis modelos con la key real:
  este responde en ~1s con buena voz rioplatense. Los grandes tardaban hasta 30s y
  sonaban a asistente corporativo. **Importante:** un modelo lento rompe el diseño
  del delay — la idea es que el timing lo controle el delay aleatorio, no la latencia
  de Google. Los nombres y las cuotas cambian seguido: verificar en AI Studio.
- **`thinkingBudget: 0`, y no es una decisión de performance.** El razonamiento del
  modelo se descuenta del **mismo** `maxOutputTokens` que la respuesta. Con la
  personalidad vieja, de una o dos líneas, los 512 tokens alcanzaban. Con una que
  explica, el thinking se come el presupuesto y la respuesta vuelve **vacía** con
  `finishReason: MAX_TOKENS` — que cae en `tipo: 'vacio'`, **no se reintenta**, y
  termina en silencio. El síntoma no es un error: es que el bot ignora justo las
  preguntas difíciles. Además mantiene la latencia baja, que es requisito del diseño
  del delay. `maxOutputTokens` subió a 1024: es gratis, porque el techo real es el RPD
  y no se mueve con el tamaño de la respuesta.
- **`safetySettings` explícito en `BLOCK_ONLY_HIGH`.** Sin el campo manda el default de
  la API, que es más estricto. Historia y filosofía tocan guerra, violencia y religión
  de forma rutinaria, y un bloqueo también cae en `'vacio'` → silencio sin reintento.
  Antes no había ninguna perilla para aflojarlo.
- **Los tres parámetros salen de `config.json`** (`gemini.generacion`), con los valores
  de hoy como default en el código. La personalidad se itera sin tocar `gemini.js`.
- **Rutas absolutas para `config.json`, `whitelist.json` y `auth/`.** Se resuelven desde
  `import.meta.url` (`RAIZ` en `src/config.js`), no desde el `cwd`. Antes el bot solo
  arrancaba parado en la raíz; en el teléfono lo levantan `tmux` y `Termux:Boot`, que no
  garantizan desde dónde. Con `auth/` relativo, arrancar desde otro directorio creaba
  una carpeta vacía y **pedía escanear el QR de nuevo**.
- **Silencio ante fallo de Gemini.** Cuota agotada, key rechazada o API caída no
  mandan nada. Un mensaje de error automático y repetido delata que hay un bot; no
  contestar parece que no viste el mensaje.
- **Un reintento ante fallo transitorio** (timeout de red o 5xx), con 1.5s de espera.
  La API tropieza seguido: en pruebas aparecieron un pico de 19s, un 503 y un timeout
  en vivo, todos con consultas que después respondieron en 1-2s. Como el fallo es
  silencio, sin reintento cada hipo le cuesta una respuesta al contacto. **No** se
  reintenta ante cuota, key rechazada ni prompt bloqueado: dan igual las veces que se
  pidan y solo gastan cuota. Timeout de 20s por intento.
- **`auth/` queda en archivos sueltos, no en una base.** Son ~7400 archivos y 30 MB
  en disco, pero **444 KB de datos reales**: `useMultiFileAuthState` guarda una clave
  por archivo y casi todos pesan ~15 bytes en un bloque de 4 KB. El 87% son
  `lid-mapping-*` (3223 mapeos número↔`@lid`, guardados por duplicado con su
  `_reverse`), que llegan de una sola vez al vincular el dispositivo. **El conteo es
  feo, el costo no.** Se evaluó Postgres: la interfaz de Baileys son tres funciones
  (`Types/Auth.d.ts`) y serían ~60 líneas, pero mete una dependencia nueva y un
  servidor que tiene que estar arriba para que el bot arranque. Lo que Postgres
  aporta de verdad es estado compartido por red, y eso es justo lo que el proyecto
  prohíbe: una sola instancia, atada a esta PC. Si algún día molesta el conteo, la
  opción correcta es SQLite (`node:sqlite`, gratis en dependencias a partir de Node
  22.5; hoy hay 20.20.2). Quien escriba un store propio: **`BufferJSON.replacer` /
  `.reviver` y revivir `app-state-sync-key` con
  `proto.Message.AppStateSyncKeyData.fromObject` no son opcionales** — sin eso las
  claves vuelven como objetos y el síntoma no es un crash, es un contacto suelto que
  deja de descifrar.
- **Para cambiar de número se MUEVE `auth/`, no se borra.** `mv auth auth-personal`
  deja la sesión vieja intacta y recuperable con otro `mv`. Borrarla es desvincular el
  dispositivo para siempre. Ver el punto de abajo.
- **No borrar `auth/` para "limpiar".** Borrarlo es desvincular el dispositivo y hay
  que re-escanear el QR; borrar archivos sueltos adentro rompe sesiones de Signal
  individuales. Además `creds.json` tiene `noiseKey`, `signedIdentityKey` y
  `advSecretKey`: con eso alguien *es* el dispositivo vinculado. Por algo está
  gitignored.
- **`markOnlineOnConnect: false` y `syncFullHistory: false`.** Que arrancar el bot no
  marque el número "en línea" ni baje todo el historial.
- **El historial no es un problema de cuota.** Medido con `countTokens`: 12 mensajes
  pesan ~326 tokens por request. El límite que frena es *requests por día*, y eso no
  cambia con el historial. El riesgo real era un mensaje enorme, cubierto por el tope
  de 2000 caracteres.
- **Cuota medida en uso real** (free tier): TPM 1.28K/250K, RPD 34/500, RPM 6/15, y
  una sesión intensa de 14 respuestas gastó 11K tokens de entrada y 2.8K de salida.
  Los tokens sobran por órdenes de magnitud; **el único techo real es el RPD (500)**.
  **El free tier no tiene cuota mensual**: los límites se resetean por minuto y por
  día, no se acumula nada de un mes a otro.
- **`rateLimit` en 30/hora: a propósito por encima de la fórmula.** La regla conservadora
  es `respuestas × 24 × chats ≤ 500` (el RPD del free tier), que con 3 chats daría 6/hora.
  Se subió el 2026-09-22 por decisión explícita: **6/hora cortaba las conversaciones
  reales a la mitad**, y un tope horario bajo no sirve de nada si lo que se quiere
  limitar es el total del día. Con 30/hora el techo que frena pasa a ser el RPD mismo:
  Ceci contesta normal hasta que Gemini devuelve 429 y ahí se calla hasta que la cuota
  se renueve. **El costo aceptado es ese silencio**, no un riesgo nuevo de ráfaga: contra
  eso están la cola serial por chat, el delay de 3-9s y el dedupe, que no se tocaron.
  Lo que sí sube es el volumen sostenido sobre WhatsApp, que es el riesgo que se acumula
  — asumible sobre el burner, no lo hubiera sido sobre el número personal.
- **Un grupo cuenta como UN chat** para el rate limit, por activo que sea: la ventana es
  por JID y el grupo es un solo JID. Las respuestas se reparten entre todos los
  participantes.
- **Historial en 30 mensajes.** Medido con `countTokens` sobre mensajes reales:
  0 msj = 51 tokens, 12 = 319, 20 = 621, 30 = 774. Subirlo es barato y no toca el
  límite que importa, porque el RPD no depende del tamaño del contexto.
- **Lo que sí se acumula en el tiempo es el riesgo de WhatsApp**, no la cuota de
  Google. Ese no tiene contador visible ni se reinicia a medianoche, y es el que
  puede costar el número. Al decidir cuánto volumen permitir, ese es el límite a
  mirar, no el de Gemini.
- **JIDs `@lid`.** WhatsApp puede direccionar contactos con un ID de privacidad en vez
  del número. La whitelist acepta número pelado, JID completo o `@lid` y los normaliza.
  **El `@lid` no matchea contra el número pelado**: son dos formas de direccionar al
  mismo contacto y hay que tener las dos en la lista, porque WhatsApp elige cuál usar
  sin avisar. Y **el `@lid` es estable por contacto, no por cuenta**: el mismo contacto
  conservó su `@lid` al pasar del número personal al burner. Verificado el 2026-09-22
  al migrar — no tires una entrada `@lid` vieja suponiendo que no sirve en otra cuenta.
- **Mensaje sin `messageTimestamp` → se descarta.** No hay forma de saber si es
  reciente. Ante la duda, callado.

---

## Correrlo en el teléfono (Termux)

Se puede, **sin root y sin bootloader desbloqueado**. Termux es una app normal, y
Baileys es un cliente WebSocket puro sin Chromium — que es justo por lo que se eligió.
Las cuatro dependencias son JS puro.

1. **Termux desde F-Droid o GitHub, nunca de Play Store.** Esa versión está congelada
   en un API level viejo y abandonada por el proyecto: `pkg install nodejs` falla ahí.
   Es el error número uno de esta instalación.
2. `pkg update && pkg install nodejs git tmux`. Termux trae Node ≥22 y el proyecto pide
   20+ (`engines` en `package.json` lo verifica).
3. Copiar el proyecto **sin `auth/` ni `node_modules/`**, `npm install`, y el `.env`.
4. **Sesión nueva, obligatoria.** `auth/` está atado a *este* dispositivo y a *este*
   número: tiene `noiseKey`, `signedIdentityKey` y `advSecretKey`. Copiarlo al burner no
   sirve y es filtrar credenciales. El `auth/` nuevo va a ser mucho más chico, porque el
   87% de los archivos de hoy son `lid-mapping-*` de la agenda personal y un burner casi
   no tiene.

   **Y no se vincula con QR**, porque el QR saldría en la terminal del mismo teléfono
   que tendría que escanearlo. Se usa el código de vinculación:

   ```bash
   WA_PAIRING_NUMBER=<numero del burner> npm start
   ```

   Imprime 8 caracteres que se tipean en **WhatsApp → Dispositivos vinculados →
   Vincular con número de teléfono**. La variable solo actúa si no hay sesión
   **completa**, y eso se mira con `creds.account`: Baileys lo escribe recién en
   `pair-success`, por QR o por código. **No sirve `creds.me`**: Baileys lo escribe
   apenas se *pide* el código (`requestPairingCode`), así que un intento que no terminó
   dejaba un `me` con cara de sesión, el bot no pedía código nuevo y WhatsApp quedaba
   en "logging in". Pasó el 2026-09-24: Android mató Termux mientras se tipeaba el
   código en WhatsApp. Tampoco sirve `creds.registered`, que con QR queda en `false`
   aunque la sesión ande. Con una sesión viva la variable se ignora.

   **Ojo al vincular desde el mismo cel:** pasar a WhatsApp deja Termux en segundo
   plano y, con poca RAM, Android lo mata justo en el momento de vincular. Cerrar las
   demás apps antes, o arrancarlo por SSH desde la PC para leer el código ahí.
5. **Que Android no lo mate**, que es el trabajo real:
   - `termux-wake-lock` antes de arrancar.
   - Sacar Termux de la optimización de batería. ADB evita pelear con la UI del
     fabricante: `adb shell dumpsys deviceidle whitelist +com.termux`.
   - Dentro de `tmux`, para que sobreviva a cerrar la terminal.
   - Arranque tras reboot: addon `Termux:Boot`, también de F-Droid.

**No es 24/7 garantizado.** Doze, el administrador de batería del fabricante y el
thermal throttling matan el proceso igual. Dos consecuencias que importan:

- **El descarte de backlog pasa a ser la guarda que más trabaja.** Cada reconexión es
  una oportunidad de ráfaga, y es el único punto que nunca se verificó.
- **El historial es en memoria y se pierde en cada reinicio.** En la PC eso era "corre
  con la PC prendida"; en un teléfono que se reinicia solo, Ceci pierde el hilo seguido.

**Y cambia el perfil de riesgo temporal.** El brief asumía *"corre solo con la PC
prendida, no hace falta 24/7"*. En el teléfono está siempre arriba, y el riesgo de
WhatsApp es el que **se acumula** y no tiene contador. Sobre el número personal eso
hubiera sido inaceptable; sobre el burner es el trade que se compró con el chip.

---

## Convenciones

- Código y comentarios en español, sin tildes en los comentarios.
- Los comentarios explican **por qué**, no qué hace la línea. Varios documentan un
  riesgo concreto: borrarlos hace fácil reintroducir el bug.
- Sin dependencias de más: Gemini se llama con `fetch` nativo.
- **No poner JIDs ni números en archivos versionados.** Van en `whitelist.json`.
