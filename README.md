# chatBotAI

Bot de WhatsApp personal con Gemini detrás. Responde en el chat de contactos puntuales.
Uso personal, para jugar. Corre en la PC, o en un teléfono Android con Termux.

```bash
npm start
```

Primera vez: escanear el QR desde **WhatsApp → Dispositivos vinculados**. La sesión
queda en `auth/` y no hay que repetirlo.

Si el bot corre **en el mismo teléfono** que tiene ese WhatsApp, el QR no sirve: sale
en la terminal de ese teléfono y no hay con qué escanearlo. Ahí se vincula por código:

```bash
WA_PAIRING_NUMBER=59891234567 npm start   # numero con codigo de pais, sin + ni espacios
```

Imprime un código de 8 caracteres que se teclea en **WhatsApp → Dispositivos
vinculados → Vincular con número de teléfono**. Se usa una sola vez: si ya hay una
sesión completa en `auth/`, la variable se ignora y no se toca nada. Si un intento quedó
a medias (código vencido, proceso muerto justo al vincular), el próximo arranque pide
un código nuevo en vez de quedarse trabado en "logging in".

Si se vincula desde el mismo cel, cerrar antes las demás apps: al pasar a WhatsApp para
tipear el código, Termux queda en segundo plano y con poca RAM Android lo mata justo
ahí. Más seguro: arrancarlo por SSH desde la PC y leer el código en la terminal de la PC.

**Requisitos:** Node 20+ y `GEMINI_API_KEY` en el entorno o en `.env`
(ver `.env.example`). Free tier de AI Studio, costo cero.

---

## Qué hace

| | |
|---|---|
| **Responde con Gemini** | Modelo `gemini-3.1-flash-lite`, llamado con `fetch` nativo. Sin SDK |
| **Whitelist** | Solo contesta a JIDs explícitos. Todo lo demás se ignora en silencio |
| **Invocación** | Por nombre, por cita, o sin nada en directos. Ver abajo |
| **Delay 3-9s** | Espera aleatoria antes de mandar. Nunca instantáneo |
| **Rate limit** | 30 respuestas/hora por chat, ventana deslizante |
| **Memoria por chat** | 30 mensajes, los dos lados. Ver abajo |
| **Grupos** | Con prefijo de autor, para que sepa quién le habla |
| **Bilingüe** | Contesta en el idioma en que le escriben |
| **Modo sugerencia** | Imprime la respuesta en vez de mandarla. Riesgo cero |
| **Nunca inicia** | El único `sendMessage` corre disparado por un mensaje entrante |
| **Un reintento** | Ante timeout o 5xx de Gemini. No reintenta cuota ni key rechazada |
| **Silencio ante fallo** | Si Gemini falla, no manda nada. Un error repetido delata al bot |
| **Anti-ráfaga** | Dedupe por id, cola serial por chat, guarda de reconexión única |
| **Descarta backlog** | Ignora mensajes de más de 120s, para no contestar de golpe al reconectar |
| **Vinculación** | Por QR, o por código de 8 caracteres si corre en el mismo teléfono |

### Qué NO hace

- **No responde a los mensajes que vos escribís desde el número del bot**, salvo que
  digas "ceci". Es la guarda anti-loop y **no se puede apagar**: las respuestas del bot
  también son `fromMe`, así que sin esa regla cada respuesta se invocaría a sí misma y
  el bot quedaría hablando solo para siempre.
- **No responde en grupos sin que la nombren**, aunque `requiereNombre` esté en `false`.
  Tampoco se configura: en un grupo cada mensaje de cada participante gastaría un
  request y se quemaría la cuota del día en una tarde.
- **No responde a audios, stickers, fotos sin texto ni ubicaciones.** Solo texto, o el
  epígrafe de una imagen o video.
- **No inicia conversaciones**, no manda broadcasts y no programa mensajes.
- **No avisa cuando falla.** Se queda callada, a propósito.

---

## La memoria

Historial corto **por chat**, en memoria del proceso.

- **30 mensajes por chat, contando los dos lados** — unas 15 idas y vueltas. Al pasarse
  se descarta lo más viejo.
- **Se pierde al reiniciar.** No hay base de datos ni archivo. Si cortás el bot, Ceci
  empieza de cero en todos los chats.
- **Cada chat es un hilo aparte.** Lo que se habló en el grupo no se cuela en el privado.
- **Cada mensaje se recorta a 2000 caracteres** antes de entrar, para que uno enorme no
  infle todos los requests siguientes.
- **Solo se guarda si Gemini contestó.** Si falla, la consulta no queda registrada — si
  no, el hilo quedaría con una pregunta sin respuesta que descoloca el turno siguiente.
- En grupos, cada mensaje entra con el nombre de quien habló adelante (`Luis: ...`),
  porque la API no tiene campo de autor por turno.

No es un problema de cuota: 30 mensajes miden ~774 tokens por request, y el límite que
frena es *requests por día*, que no cambia con el tamaño del contexto.

Se cambia con `historialMaxMensajes`. Subirlo es barato.

---

## La personalidad

Ceci es una **chica de anime nerd**: le gustan la literatura, la historia, los mitos, el
anime, la filosofía y las ciencias, y le divierte cruzarlas. Explica lo justo y devuelve
la pelota para que el otro llegue solo, pero es una amiga en un chat, **no una profesora
dando clase**. Tics japoneses rotando (`mou`, `hmph`, `fufu`, `ara`, `eeeh`), gustos
propios que defiende, y se ofende con estilo si le faltan el respeto.

Vive entera en `gemini.systemPrompt`. **Nada más en el código codifica personalidad.**

Seis reglas del prompt que parecen de estilo y no lo son:

1. **El largo, medido en caracteres** — ~100 por defecto, 300 de techo al explicar.
   Decírselo en "líneas" no funciona: el modelo escribe párrafos corridos sin un solo
   salto, así que contar líneas da siempre 1. Con la regla en líneas, un `"jajaja"`
   recibía 500 caracteres; con la regla en caracteres, 64.
2. **Hablar fácil.** Sin esta regla salían "epifenómeno", "quintaesencia" y "la condición
   humana" en un chat de WhatsApp.
3. **No contestar una pavada con una reflexión sobre la existencia.** La versión anterior
   respondía a `"jajaja"` con un párrafo sobre la segunda ley de la termodinámica.
4. **Variar los tics.** Sin la regla explícita, uno solo aparecía en 4 de cada 5
   respuestas. Repetirse no es solo aburrido: el brief lista las **respuestas idénticas**
   entre lo que dispara flags de WhatsApp.
5. **Como mucho una de cada tres respuestas cierra preguntando.** El método socrático
   degenera solo: llegó a terminar en "?" 12 de 14 veces.
6. **Nunca asteriscos, guiones bajos ni `~` alrededor de palabras.** WhatsApp **sí**
   interpreta `*negrita*`, `_cursiva_` y `~tachado~`: no salen como símbolo, salen
   formateados. Y dos `~` en un mismo mensaje tachan todo lo que queda en el medio.

Para cambiarla se toca **solo** `gemini.systemPrompt`, y se prueba con `npm run prompt`
sin levantar el bot. `palabraClave` y el prompt tienen que seguir siendo coherentes: el
prompt le dice cómo se llama, la palabra clave es cómo se la invoca.

---

## Cómo se la invoca

Se llama **Ceci**. Desde un chat que esté en `whitelist.json`:

- **Sin nombrarla**, si `requiereNombre` está en `false` (el modo de hoy): contesta
  todo mensaje entrante de un chat habilitado.
- **Nombrándola** en cualquier parte del mensaje — `ceci que hora es`,
  `che ceci, contame algo`. No distingue mayúsculas.
- **Citando** un mensaje suyo — así no hace falta repetir el nombre en cada vuelta.
- **Desde los mensajes propios de Leandro**, para probarla sin depender del otro.

Todo lo demás se ignora en silencio.

Dos casos exigen la palabra clave **siempre**, aunque `requiereNombre` esté en `false`:
los **mensajes propios** (si no, cada respuesta del bot se invocaría a sí misma) y los
**grupos** (si no, cada mensaje de cada participante gasta un request). No se configuran.

## Probar la personalidad sin tocar WhatsApp

```bash
npm run prompt              # guion corto: voz, largo, bilingue, falta de respeto
npm run prompt -- largo     # 30 turnos, para ver si el personaje se diluye
npm run prompt -- grupo     # varios interlocutores
npm run prompt -- "una consulta suelta"
```

Habla con Gemini directo, sin Baileys y sin vincular ningún número. Solo consume RPD.
**Es la forma de iterar `gemini.systemPrompt`** — levantar el bot para eso es exponer
el número al pedo.

## Config

`config.json` — parámetros, versionado:

| Clave | Qué hace |
|---|---|
| `palabraClave` | cómo se la invoca (`"ceci"`) |
| `requiereNombre` | `false` = contesta sin que la nombren. Nunca aplica en grupos ni a mensajes propios. Si falta la clave, se exige el nombre |
| `modoSugerencia` | `true` = no manda nada, imprime en consola. El modo seguro |
| `responderCitas` | citar un mensaje suyo la invoca sin nombrarla |
| `responderMisMensajes` | los mensajes propios también la invocan |
| `responderEnGrupos` | hoy `true`. En grupos **siempre** hay que nombrarla o citarla, aunque `requiereNombre` esté en `false` |
| `delaySegundos` | espera aleatoria antes de responder (3-9s) |
| `rateLimit` | respuestas por hora por chat (hoy **30**, por encima de la fórmula a propósito). La regla conservadora es `respuestas × 24 × chats ≤ 500` (el RPD del free tier); con 30 el techo real pasa a ser el RPD, y al agotarse Ceci se calla hasta que se renueve. Un grupo cuenta como **un** chat |
| `historialMaxMensajes` | memoria por chat, contando los dos lados (30) |
| `maxCaracteresConsulta` | tope por mensaje (2000) |
| `maxAntiguedadSegundos` | descarta mensajes más viejos que esto (120) |
| `gemini.modelo` | `gemini-3.1-flash-lite` |
| `gemini.systemPrompt` | la personalidad. Define casi toda la gracia. Ojo: WhatsApp interpreta `*negrita*`, `_cursiva_` y `~tachado~`, así que el prompt le prohíbe esos símbolos — dos `~` sueltas tachan medio mensaje |
| `gemini.generacion` | `temperature`, `maxOutputTokens`, `thinkingBudget`, `umbralSeguridad`. `thinkingBudget: 0` no es opcional: el razonamiento se descuenta del mismo presupuesto que la respuesta, y si se lo come, la respuesta vuelve vacía y el bot se queda callado |

`whitelist.json` — los JIDs habilitados. **Gitignored**, tiene datos personales:

```json
{
  "contactos": ["5491122334455", "5491199887766@s.whatsapp.net", "25976163594313@lid"],
  "grupos": []
}
```

Acepta el número pelado, el JID completo o un `@lid` — las tres formas se normalizan
igual. Los grupos van con `@g.us`, **completos**: a un número pelado se le agrega
`@s.whatsapp.net`, así que un id de grupo sin dominio queda roto en silencio. El JID lo
escupe el log cuando esa persona escribe.

**Habilitar un grupo habilita a todos sus participantes.** La whitelist se valida
contra el JID del grupo, no contra el del autor, así que cualquiera que esté adentro
—o que entre después— puede invocar al bot. No es lo mismo que agregar un contacto.

## Estructura

```
src/index.js       conexion Baileys, handler de mensajes, orquestacion
src/config.js      carga y valida config + whitelist, normaliza JIDs
src/filtro.js      decide si un mensaje amerita respuesta
src/gemini.js      cliente HTTP de Gemini, fetch nativo
src/cola.js        cola serial por chat, contra rafagas
src/rateLimit.js   ventana deslizante por chat
src/historial.js   memoria corta por chat

scripts/probar-prompt.js   banco de pruebas del prompt, sin WhatsApp
```

## Antes de tocar nada

El riesgo del proyecto no es que se caiga el bot, es perder el número. Se está mudando
a un teléfono burner, lo que baja la **consecuencia** de un ban pero no su
**probabilidad**: las mitigaciones de comportamiento (whitelist, invocación, delay,
nunca iniciar, rate limit, guarda anti-loop) **no son opcionales**, y todo lo que
produzca mensajes duplicados o en ráfaga es un riesgo directo, no un bug cosmético.

- `whatsapp-bot-brief.md` — el documento de arranque: objetivo, riesgo y mitigaciones.
- `CLAUDE.md` — estado actual, decisiones tomadas y por qué, próximos pasos.

**Lo levanta Leandro, no un agente**: arrancar el bot vincula el número, y dos
instancias a la vez se pisan la sesión.

## Correrlo en Android

Termux (**de F-Droid o GitHub, nunca de Play Store** — esa versión está congelada y
`pkg install nodejs` falla), `pkg install nodejs-lts git tmux rsync`, `npm ci`, y vincular
por código (el QR no se puede escanear desde el mismo cel).
Para que Android no lo mate: `termux-wake-lock`, sacarlo de la optimización de batería
(`adb shell dumpsys deviceidle whitelist +com.termux`), correrlo dentro de `tmux`, y
`Termux:Boot` para que arranque tras un reinicio. No hace falta root ni desbloquear el
bootloader. Detalles y caveats en `CLAUDE.md`.

### Cómo quedó montado en el burner (Huawei, Android 9)

Corre ahí desde el **2026-09-24**, vinculado y contestando en un chat real. El cel es
de 32 bits con 1,8 GB de RAM: anda, pero Android lo mata con más facilidad que a uno
más nuevo.

- Termux y Termux:Boot instalados **desde GitHub** por adb. Tienen que venir los dos
  del mismo lado (GitHub o F-Droid): si no, las firmas no coinciden y Termux:Boot no
  arranca nada.
- El proyecto vive en `~/Ceci`, con su propio `.env` (permisos 600) y **su propio
  `auth/`**: no es copia del de la PC, se vinculó de cero por código.
- `~/.termux/boot/ceci.sh` corre al prender el cel: `termux-wake-lock`, `sshd` y el bot
  en `tmux -s ceci`, con la salida en `~/Ceci/ceci.log`.
- La sesión vieja de la PC quedó en `auth-burner-pc/` (movida, no borrada). Así un
  `npm start` por error en la PC pide QR en vez de levantar un segundo bot que conteste
  lo mismo.

**Sin cable.** El cable solo hace falta para instalar. El bot usa el internet del
propio cel (Wi-Fi o datos del chip). Para que siga vivo:

- Enchufado a un cargador común: con el wake-lock activo, la batería no dura el día.
- En Huawei, además de Doze: Ajustes → Batería → Inicio de aplicaciones → Termux y
  Termux:Boot en **gestión manual**, con las tres opciones activas. Si no, PowerGenie
  lo mata con la pantalla apagada.
- No cerrar Termux con "Exit" desde la notificación: corta el bot.

**Manejarlo desde la PC por Wi-Fi.** La IP del cel está en `.env` como `CECI_CEL_IP`
(sale de `ifconfig` en Termux). `sshd` escucha en el 8022 y solo acepta la clave de la
PC: Termux no tiene contraseña configurada.

```bash
source .env
ssh -p 8022 $CECI_CEL_IP                        # entrar a Termux
ssh -t -p 8022 $CECI_CEL_IP tmux attach -t ceci # ver el bot en vivo (Ctrl+B D para salir)
ssh -p 8022 $CECI_CEL_IP tail -f Ceci/ceci.log  # solo el log
```

La IP la da el router por DHCP y **puede cambiar**. Si el ssh deja de conectar,
mirarla de nuevo con `ifconfig` en Termux, o reservarla en el router para que sea fija.

Con cable, sin depender del Wi-Fi: `adb forward tcp:8022 tcp:8022` y `ssh -p 8022 localhost`.

**Actualizar el código en el cel** desde la PC (nunca `auth/` ni `node_modules/`):

```bash
rsync -av -e "ssh -p 8022" --exclude 'auth/' --exclude 'auth-*/' --exclude 'node_modules/' \
  --exclude '.env' src scripts package.json package-lock.json config.json whitelist.json \
  $CECI_CEL_IP:Ceci/
ssh -p 8022 $CECI_CEL_IP 'tmux kill-session -t ceci; sh ~/.termux/boot/ceci.sh'
```

`.env` va excluido porque el del cel tiene la key y el de la PC tiene la IP.

## Pendiente

1. Probarla sin el cable: con la pantalla apagada un rato largo, y reiniciando el cel
   para ver que `Termux:Boot` la levante sola.
2. Verla contestar en un grupo en envío real, con varios hablando a la vez (el prefijo
   con el nombre de quien habla ya está y se verificó en modo sugerencia).
3. Verificar en vivo el descarte de backlog al reconectar.
4. Desvincular en WhatsApp la sesión vieja de la PC (`auth-burner-pc/`) cuando el cel
   ande estable.
