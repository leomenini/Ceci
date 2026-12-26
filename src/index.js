import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  isJidGroup,
  isJidBroadcast,
  isJidNewsletter,
} from 'baileys'
import qrcode from 'qrcode-terminal'
import pino from 'pino'
import { join } from 'node:path'
import 'dotenv/config'
import { cargarConfig, RAIZ } from './config.js'
import { evaluar } from './filtro.js'
import { preguntar, GeminiError } from './gemini.js'
import { crearCola } from './cola.js'
import { crearRateLimit } from './rateLimit.js'
import { crearHistorial } from './historial.js'
import { readGeminiApiKey } from './secrets.js'

// Bot completo: whitelist, palabra clave, delay aleatorio, cola por chat, rate limit
// e historial. Con modoSugerencia en true no manda nada: imprime por consola.

// Absoluta por lo mismo que las rutas de config: la sesion tiene que salir
// siempre de la misma carpeta, sin importar desde donde se lanzo el proceso.
// Si esto fuera relativo, arrancar desde otro cwd crearia un auth/ vacio y
// pediria escanear el QR de nuevo.
const AUTH_DIR = join(RAIZ, 'auth')
const MAX_IDS_VISTOS = 500

let config
try {
  config = cargarConfig()
} catch (err) {
  console.error(`[config] ${err.message}`)
  process.exit(1)
}

// Vinculacion por CODIGO en vez de QR. Hace falta cuando el bot corre en el
// MISMO telefono donde esta el WhatsApp: ahi el QR sale en la terminal de ese
// telefono y no hay con que escanearlo. Con el codigo se teclea en
// WhatsApp > Dispositivos vinculados > Vincular con numero de telefono.
//
// El numero va por entorno y nunca en un archivo versionado: es un dato
// personal, igual que los JIDs de la whitelist.
//   WA_PAIRING_NUMBER=59891234567 npm start
const NUMERO_VINCULACION = (process.env.WA_PAIRING_NUMBER ?? '').replace(/\D/g, '')

const API_KEY = readGeminiApiKey()
if (!API_KEY) {
  console.error('[config] falta GEMINI_API_KEY. Copia .env.example a .env y pega la key.')
  process.exit(1)
}

const encolar = crearCola()
const rateLimit = crearRateLimit(config.rateLimit)

// Baileys puede reentregar un mensaje tras un reintento o una reconexion.
// Sin esto, ese mensaje se responderia dos veces.
const idsVistos = new Set()

function yaVisto(id) {
  if (!id) return false
  if (idsVistos.has(id)) return true
  idsVistos.add(id)
  if (idsVistos.size > MAX_IDS_VISTOS) {
    // Los Set conservan orden de insercion: el primero es el mas viejo.
    idsVistos.delete(idsVistos.values().next().value)
  }
  return false
}

// Ids de las respuestas que mando el bot. Cumple dos funciones:
//  1. detectar cuando alguien cita una respuesta suya, para seguir el hilo;
//  2. GUARDA ANTI-LOOP: como los mensajes propios ahora pueden invocar al bot,
//     sin esto una respuesta que diga "ceci" se invocaria a si misma para
//     siempre. No es opcional ni configurable.
const idsEnviados = new Set()

function anotarEnviado(id) {
  if (!id) return
  idsEnviados.add(id)
  if (idsEnviados.size > MAX_IDS_VISTOS) {
    idsEnviados.delete(idsEnviados.values().next().value)
  }
}

const loEnvioElBot = (id) => Boolean(id) && idsEnviados.has(id)

// Una sola reconexion en vuelo: si el evento close llega dos veces, sin esta
// guarda quedan dos sockets vivos y cada mensaje se procesa por duplicado.
let reconexionAgendada = false
let failedReconnects = 0
let socketActual = null
const historial = crearHistorial({
  maxMensajes: config.historialMaxMensajes,
  maxCaracteres: config.maxCaracteresConsulta,
})

/** Saca el texto de un mensaje, sea del tipo que sea. Null si no tiene. */
function textoDe(msg) {
  const m = msg.message
  if (!m) return null
  return (
    m.conversation ??
    m.extendedTextMessage?.text ??
    m.imageMessage?.caption ??
    m.videoMessage?.caption ??
    m.documentMessage?.caption ??
    null
  )
}

/**
 * En un grupo hablan varios, y la API de Gemini no tiene campo de autor por
 * turno: el rol es 'user' o 'model' y nada mas. Sin el nombre adelante, tres
 * personas le llegan como UNA sola voz anonima y Ceci le contesta a uno
 * creyendo que sigue hablando con otro, o se contradice sola.
 *
 * El prefijo entra en la consulta Y en el historial, y el system prompt le dice
 * que no lo copie al responder.
 */
function conAutor(texto, msg, esGrupo) {
  if (!esGrupo) return texto
  const crudo = msg.key.fromMe ? 'yo' : msg.pushName
  // El nombre lo elige el participante, asi que es entrada ajena: con un salto
  // de linea y un ':' podria fabricar un turno de otro ("Ana: ...") y hacerle
  // creer a Ceci que lo dijo alguien mas. Se saca todo lo que arme estructura.
  const limpio = String(crudo ?? '').replace(/[\r\n:]+/g, ' ').trim().slice(0, 24)
  return `${limpio || 'alguien'}: ${texto}`
}

/** Etiqueta de origen, para ver desde ya que se va a filtrar en la fase 2. */
function origenDe(jid) {
  if (isJidGroup(jid)) return 'grupo'
  if (isJidBroadcast(jid)) return 'estado/difusion'
  if (isJidNewsletter(jid)) return 'canal'
  return 'directo'
}

async function conectar() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR)
  const { version } = await fetchLatestBaileysVersion()

  // Vinculado de verdad = hay creds.account, que Baileys solo escribe en
  // pair-success (por QR o por codigo). NO alcanza con creds.me: Baileys lo
  // escribe apenas se PIDE el codigo (Socket/socket.js, requestPairingCode), asi
  // que un intento que no termino (codigo vencido, Android matando Termux justo
  // al vincular) deja un me que parece sesion. Con ese me, Baileys manda login
  // en vez de registro y el bot queda trabado sin pedir codigo nuevo.
  const yaVinculado = Boolean(state.creds.account)
  if (!yaVinculado) delete state.creds.me

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    // Mitigacion: no marcar el numero online al conectar, no traer historial.
    markOnlineOnConnect: false,
    syncFullHistory: false,
  })

  socketActual = sock

  sock.ev.on('creds.update', saveCreds)

  // Solo si NO hay sesion: con una sesion viva pedir un codigo la rompe. No se
  // mira creds.registered, porque al vincular por QR queda en false aunque la
  // sesion este perfectamente linkeada. yaVinculado se calcula arriba.
  if (NUMERO_VINCULACION && !yaVinculado) {
    // Hay que darle tiempo a que levante el websocket antes de pedirlo.
    setTimeout(async () => {
      try {
        const codigo = await sock.requestPairingCode(NUMERO_VINCULACION)
        const legible = codigo.match(/.{1,4}/g)?.join('-') ?? codigo
        console.log(`\n[vincular] codigo para ${NUMERO_VINCULACION}:  ${legible}`)
        console.log('[vincular] WhatsApp > Dispositivos vinculados > Vincular con numero de telefono')
        console.log('[vincular] dura unos minutos; si vence, cortá y volvé a arrancar.\n')
      } catch (err) {
        console.error(`[vincular] no se pudo pedir el codigo: ${err.message}`)
        console.error('[vincular] revisa que el numero lleve codigo de pais y sin signos.')
      }
    }, 3000)
  }

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    // Con vinculacion por codigo el QR sobra y confunde: se muestra uno u otro.
    if (qr && !NUMERO_VINCULACION) {
      console.log('\nEscanea este QR desde WhatsApp > Dispositivos vinculados:\n')
      qrcode.generate(qr, { small: true })
    }

    if (connection === 'open') {
      reconexionAgendada = false
      failedReconnects = 0
      console.log(`\n[ok] conectado como ${sock.user?.id} (${sock.user?.name ?? 's/n'})`)
      console.log(`[ok] sesion: ${AUTH_DIR}`)
      console.log(
        config.modoSugerencia
          ? '[ok] modo sugerencia: NO manda nada, imprime la respuesta acá'
          : `[!!] ENVIO REAL ACTIVO — delay ${config.delaySegundos.min}-${config.delaySegundos.max}s, ` +
            `max ${config.rateLimit.respuestas} respuestas cada ${config.rateLimit.porHoras}h por chat`
      )
      console.log(`[ok] historial: hasta ${config.historialMaxMensajes} mensajes por chat (los dos lados)`)
      console.log(`[ok] modelo: ${config.gemini.modelo} | prompt: ${config.gemini.systemPrompt.length} caracteres`)
      console.log(`[ok] whitelist: ${config.whitelist.total} entrada(s) | grupos: ${config.responderEnGrupos ? 'si' : 'no'}`)
      // El modo de invocacion es lo que mas cambia el volumen de respuestas:
      // tiene que verse al arrancar, no descubrirse en el log.
      console.log(
        config.requiereNombre === false
          ? `[!!] CHAT ABIERTO — responde TODO mensaje entrante de la whitelist sin nombrarla` +
            ` (en grupos y en mis propios mensajes igual hace falta "${config.palabraClave}")`
          : `[ok] se invoca diciendo "${config.palabraClave}"`
      )
      console.log(`[ok] tambien responde: citas a sus mensajes ${config.responderCitas ? 'si' : 'no'} | mis propios mensajes ${config.responderMisMensajes ? 'si' : 'no'}`)
      console.log(`[ok] ignora mensajes de mas de ${config.maxAntiguedadSegundos}s (backlog al reconectar)`)
      console.log(
        config.modoSugerencia
          ? '[ok] escuchando. No responde nada. Ctrl+C para cortar.\n'
          : '[ok] escuchando y RESPONDIENDO. Ctrl+C para cortar.\n'
      )
    }

    if (connection === 'close') {
      const codigo = lastDisconnect?.error?.output?.statusCode
      const deslogueado = codigo === DisconnectReason.loggedOut

      if (deslogueado) {
        console.log('\n[fin] sesion cerrada desde el telefono.')
        console.log('[fin] borra la carpeta auth/ y volve a escanear el QR.')
        return
      }

      if (reconexionAgendada) return
      reconexionAgendada = true

      // Soltar los handlers del socket muerto antes de crear el nuevo.
      sock.ev.removeAllListeners('messages.upsert')
      sock.ev.removeAllListeners('connection.update')
      sock.ev.removeAllListeners('creds.update')

      console.log(`[reconectando] conexion cerrada (codigo ${codigo ?? '?'})`)
      // La guarda se suelta aca y no solo al conectar: si no, con dos cierres
      // seguidos (corte de internet) se dejaba de reintentar y el proceso moria.
      const retryMs = Math.min(3000 * 2 ** failedReconnects, 60_000)
      failedReconnects++
      setTimeout(() => {
        reconexionAgendada = false
        conectar()
      }, retryMs)
    }
  })

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return

    for (const msg of messages) {
      // GUARDA ANTI-LOOP: lo que mando el bot nunca se procesa. Va primero y no
      // depende de ninguna opcion de config: es lo que evita que una respuesta
      // que diga "ceci" se invoque a si misma.
      if (loEnvioElBot(msg.key.id)) continue

      // Los mensajes propios (Leandro escribiendo) pueden invocar al bot, para
      // poder probarlo sin depender de que escriba el otro.
      if (msg.key.fromMe && !config.responderMisMensajes) continue

      if (yaVisto(msg.key.id)) continue

      const jid = msg.key.remoteJid
      if (!jid) continue

      const texto = textoDe(msg)
      const hora = new Date().toLocaleTimeString('es-AR', { hourCycle: 'h23' })
      const quien = msg.key.fromMe ? 'yo' : (msg.pushName ?? 'desconocido')
      const origen = origenDe(jid)
      const veredicto = evaluar(msg, texto, config, loEnvioElBot)

      if (!veredicto.pasa) {
        console.log(`${hora}  IGNORA  [${origen}] ${quien} <${jid}> — ${veredicto.motivo}`)
        continue
      }

      const consulta = conAutor(veredicto.texto, msg, origen === 'grupo')
      console.log(`${hora}  PASA    [${origen}] ${quien} <${jid}> — ${veredicto.motivo}`)
      console.log(`          consulta: ${consulta}`)
      encolar(jid, () => responder(sock, jid, msg, consulta))
    }
  })
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
const azar = (min, max) => min + Math.random() * (max - min)

function enmarcar(texto, pie) {
  const linea = '─'.repeat(54)
  console.log(`          ${linea}`)
  for (const l of texto.split('\n')) console.log(`          │ ${l}`)
  console.log(`          ${linea} (${pie})\n`)
}

/**
 * Pide la respuesta a Gemini y, si el envio real esta activo, la manda.
 * Corre encolada por chat, asi que nunca hay dos de estas en paralelo.
 */
async function responder(sock, jid, msg, consulta) {
  if (!rateLimit.hayCupo(jid)) {
    console.log(`          [rate limit] chat al tope, se libera en ~${rateLimit.minutosParaCupo(jid)} min\n`)
    return
  }

  // Tope duro de largo: un mensaje enorme infla el request y quema cuota.
  // Se corta y se manda el recorte, no el original.
  const tope = config.maxCaracteresConsulta
  if (consulta.length > tope) {
    console.log(`          [recorte] consulta de ${consulta.length} caracteres, se mandan los primeros ${tope}`)
    consulta = consulta.slice(0, tope)
  }

  const arranque = Date.now()
  let respuesta
  try {
    respuesta = await preguntar(consulta, config, API_KEY, historial.obtener(jid), (err) =>
      console.log(`          [gemini/${err.tipo}] ${err.message} — reintentando una vez`)
    )
  } catch (err) {
    // Decision del brief: ante fallo o cuota, silencio. Un error automatico
    // repetido delata que hay un bot; no contestar parece que no lo viste.
    const detalle = err instanceof GeminiError ? `${err.tipo}] ${err.message}` : `] ${err.message}`
    console.log(`          [gemini/${detalle}\n          (silencio: no se manda nada)\n`)
    return
  }

  // Recien ahora se guarda: si Gemini fallo, el hilo no queda con una
  // consulta sin respuesta que descoloque el turno siguiente.
  historial.agregar(jid, 'user', consulta)
  historial.agregar(jid, 'model', respuesta)

  const tardoMs = Date.now() - arranque
  const objetivoMs = azar(config.delaySegundos.min, config.delaySegundos.max) * 1000
  // El delay cuenta desde que entro el mensaje, no desde que contesto Gemini:
  // si el LLM ya tardo mas que el objetivo, no hace falta esperar nada mas.
  const esperaMs = Math.max(0, objetivoMs - tardoMs)

  if (config.modoSugerencia) {
    enmarcar(respuesta, `${(tardoMs / 1000).toFixed(1)}s — copiala a mano | hilo: ${historial.largo(jid)} msj`)
    return
  }

  try {
    await sock.sendPresenceUpdate('composing', jid)
    await dormir(esperaMs)
    const enviado = await sock.sendMessage(jid, { text: respuesta }, { quoted: msg })
    // Anotarlo antes de cualquier otra cosa: de este id dependen la guarda
    // anti-loop y la deteccion de citas.
    anotarEnviado(enviado?.key?.id)
    await sock.sendPresenceUpdate('paused', jid)
  } catch (err) {
    console.log(`          [envio] fallo al mandar: ${err.message}\n`)
    return
  }

  rateLimit.consumir(jid)
  const total = ((tardoMs + esperaMs) / 1000).toFixed(1)
  enmarcar(
    respuesta,
    `ENVIADO — ${(tardoMs / 1000).toFixed(1)}s de LLM + ${(esperaMs / 1000).toFixed(1)}s de delay = ${total}s | hilo: ${historial.largo(jid)} msj`
  )
}

// Apagado limpio: cerrar el socket antes de salir, en vez de cortar el proceso
// a la mitad de un envio.
// SIGINT es Ctrl+C; SIGTERM es lo que manda systemd/Podman al parar el servicio.
let cerrando = false
function shutdown() {
  if (cerrando) process.exit(1)
  cerrando = true
  console.log('\n[fin] cerrando la conexion...')
  try {
    socketActual?.end(undefined)
  } catch {
    // el socket ya estaba muerto: no hay nada que cerrar
  }
  setTimeout(() => process.exit(0), 500)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

conectar().catch((err) => {
  console.error('[error] no se pudo arrancar:', err)
  process.exit(1)
})
