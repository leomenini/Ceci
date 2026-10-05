import { jidNormalizedUser, jidDecode, isJidGroup, isJidBroadcast, isJidNewsletter } from 'baileys'

/** Escapa lo que vaya a entrar en un regex, por si la palabra clave trae simbolos. */
function escaparRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * true si el texto nombra a la palabra clave en cualquier parte. Con limite de
 * palabra, para que "cecilia" no cuente como "ceci".
 */
function nombra(texto, palabraClave) {
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escaparRegex(palabraClave)}([^\\p{L}\\p{N}]|$)`, 'iu')
  return re.test(texto)
}

/** El id del mensaje citado, si el mensaje es una respuesta a otro. */
function idCitado(msg) {
  const m = msg.message ?? {}
  const ctx =
    m.extendedTextMessage?.contextInfo ??
    m.imageMessage?.contextInfo ??
    m.videoMessage?.contextInfo ??
    m.documentMessage?.contextInfo ??
    null
  return ctx?.stanzaId ?? null
}

/**
 * Decide si un mensaje entrante amerita respuesta.
 * Devuelve { pasa, motivo, texto } — motivo explica el descarte, para el log.
 * `esMioEnviado` responde si un id de mensaje lo mando el bot: sirve para
 * detectar cuando alguien cita una respuesta suya.
 * Ningun caso manda nada: esto solo clasifica.
 */
export function evaluar(msg, texto, config, esMioEnviado = () => false) {
  const jidCrudo = msg.key.remoteJid
  if (!jidCrudo) return { pasa: false, motivo: 'sin remoteJid' }

  // Al reconectar llega todo lo que se acumulo mientras el proceso estuvo
  // caido. Sin este corte, el bot contesta de golpe varios mensajes viejos:
  // una rafaga, que es justo lo que dispara flags.
  // Sin timestamp no hay forma de saber si es reciente: se descarta. Preferimos
  // que el bot se quede callado antes que contestar algo de vaya a saber cuando.
  const marca = Number(msg.messageTimestamp ?? 0)
  if (!marca) return { pasa: false, motivo: 'sin timestamp' }

  const edad = Date.now() / 1000 - marca
  if (edad > config.maxAntiguedadSegundos) {
    return { pasa: false, motivo: `mensaje viejo (${Math.round(edad)}s)` }
  }

  const jid = jidNormalizedUser(jidCrudo)
  const esGrupo = isJidGroup(jidCrudo)

  if (isJidBroadcast(jidCrudo)) return { pasa: false, motivo: 'estado/difusion' }
  if (isJidNewsletter(jidCrudo)) return { pasa: false, motivo: 'canal' }
  if (esGrupo && !config.responderEnGrupos) return { pasa: false, motivo: 'grupo (desactivado en config)' }

  // En grupo el autor es participant; en directo, el chat mismo. Si el mensaje
  // es propio (Leandro escribiendo), el autor es el, que no esta en la lista:
  // ahi lo que vale es que el chat lo este.
  const autor = esGrupo ? jidNormalizedUser(msg.key.participant ?? '') : jid
  const aComparar = msg.key.fromMe || esGrupo ? jid : autor
  const usuario = jidDecode(aComparar)?.user ?? null

  const enLista =
    config.whitelist.jids.has(aComparar) ||
    (usuario && config.whitelist.usuarios.has(usuario))

  if (!enLista) {
    const pista = aComparar.endsWith('@lid')
      ? ` (llego como @lid — si es un contacto tuyo, agrega ${aComparar} a whitelist.json)`
      : ''
    return { pasa: false, motivo: `fuera de whitelist${pista}` }
  }

  if (!texto) return { pasa: false, motivo: 'sin texto (media, sticker o audio)' }

  const consulta = texto.trim()
  if (!consulta) return { pasa: false, motivo: 'mensaje vacio' }

  // Dos formas de invocarla: nombrarla, o responder a un mensaje suyo. La cita
  // evita tener que repetir el nombre en cada vuelta de una misma charla.
  const palabraClave = config.palabraClave
  const citaAlBot = config.responderCitas && esMioEnviado(idCitado(msg))

  // Con requiereNombre en false contesta todo lo que le escriban en un chat
  // habilitado, sin tener que nombrarla. Dos excepciones que NO se configuran:
  //
  //  - Mensajes propios: son fromMe igual que las respuestas del bot. Si no
  //    pidieran la palabra clave, CUALQUIER respuesta suya se invocaria a si
  //    misma y el bot quedaria hablando solo para siempre, mandando mensajes
  //    sin parar. Hoy loEnvioElBot() corta eso en index.js, pero esa guarda no
  //    puede ser la unica: aca el loop queda cerrado por diseno.
  //  - Grupos: sin palabra clave, cada mensaje de cada participante gasta un
  //    request. Un grupo activo quema los 500 RPD del dia en una tarde y manda
  //    la rafaga de respuestas que el brief lista como disparador de flags.
  //
  // Ausente o distinto de false, se exige el nombre: el default es el estricto.
  const exigeNombre = config.requiereNombre !== false || esGrupo || Boolean(msg.key.fromMe)

  if (!citaAlBot && exigeNombre && !nombra(consulta, palabraClave)) {
    const porque = esGrupo ? ' (en grupo siempre hace falta)' : ''
    return { pasa: false, motivo: `no nombra a "${palabraClave}"${porque}` }
  }

  // Se manda el mensaje completo, con el nombre incluido: como puede aparecer
  // en el medio de la frase, sacarlo dejaria el texto mutilado.
  const motivo = citaAlBot ? 'cita al bot' : exigeNombre ? 'nombrada' : 'chat abierto'
  return { pasa: true, motivo, texto: consulta }
}
