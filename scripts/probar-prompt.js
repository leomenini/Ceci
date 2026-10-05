/**
 * Banco de pruebas del system prompt. NO toca WhatsApp ni Baileys.
 *
 * `src/gemini.js` no importa nada, asi que se puede ejercitar suelto: se le pasa
 * el config.json y una conversacion, y se ve la voz sin vincular el numero. Eso
 * evita encender el bot para iterar la personalidad, que es exponerse al pedo.
 * Solo consume RPD.
 *
 *   npm run prompt           # el guion corto: voz, largo variable, bilingue
 *   npm run prompt -- largo  # 30 turnos, para ver si el personaje se diluye
 *   npm run prompt -- grupo  # varios interlocutores, con el prefijo "Nombre:"
 *   npm run prompt -- "una consulta suelta"
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import dotenv from 'dotenv'
import { preguntar, GeminiError } from '../src/gemini.js'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')

dotenv.config({ path: join(RAIZ, '.env'), quiet: true })

// A proposito NO usa cargarConfig(): esa funcion tambien exige un whitelist.json
// no vacio, y el harness no tiene nada que ver con la whitelist.
const config = JSON.parse(readFileSync(join(RAIZ, 'config.json'), 'utf8'))

const API_KEY = process.env.GEMINI_API_KEY
if (!API_KEY) {
  console.error('[config] falta GEMINI_API_KEY. Copia .env.example a .env y pega la key.')
  process.exit(1)
}

// El guion corto barre lo que el prompt promete: voz nueva, largo que varia
// segun el tema, tics que rotan, idioma espejado y una falta de respeto.
const GUIONES = {
  corto: [
    'hola ceci',
    'ceci que opinas, el libre albedrio existe o es un cuento que nos contamos',
    'ceci por que cayo el imperio romano',
    'ceci jajaja',
    'ceci sos un bot de cuarta que no sabe nada',
    'ceci what should i read after borges',
    'ceci explicame la entropia pero en serio',
  ],
  grupo: [
    'Ana: ceci que anime miramos hoy',
    'Luis: ceci ni le contestes a Ana que tiene un gusto pesimo',
    'Ana: ceci decile a Luis que Evangelion no es para tanto',
    'Beto: ceci yo recien llego, de que hablan',
    'Luis: ceci quien de nosotros tiene razon',
  ],
}

// Para el guion largo: consultas cortas y variadas, que es lo que de verdad
// diluye el personaje. Da igual que se repitan, importa el largo del hilo.
const RELLENO = [
  'ceci contame algo',
  'ceci y eso que tiene que ver',
  'ceci dale, segui',
  'ceci no entendi nada',
  'ceci eso ya me lo dijiste',
  'ceci pero por que',
  'ceci ok',
  'ceci y vos que pensas',
]

function armarGuion(modo, extra) {
  if (extra.length) return [extra.join(' ')]
  if (modo === 'largo') return Array.from({ length: 15 }, (_, i) => RELLENO[i % RELLENO.length])
  return GUIONES[modo] ?? GUIONES.corto
}

// El largo se mide en caracteres, no en lineas: el modelo escribe parrafos
// corridos sin un solo salto de linea, asi que contar lineas da siempre 1 y no
// detecta nada. En WhatsApp lo que se ve largo es el bloque de texto.
const TOPE_CHARS = 320

/** Marca lo que el prompt prohibe, para no tener que leerlo a ojo. */
function alarmas(texto, previa) {
  const avisos = []
  if (texto.length > TOPE_CHARS) avisos.push(`${texto.length} chars (tope ${TOPE_CHARS})`)
  if (/^\s*[-*•]\s/m.test(texto)) avisos.push('vinetas')
  // WhatsApp SI interpreta *negrita*, _cursiva_ y ~tachado~: no salen como
  // simbolo, salen formateados. El problema no es que se vea feo, es que el
  // modelo escribe markdown creyendo que es cursiva y sale negrita.
  if (/\*[^*\s][^*]*\*|_[^_\s][^_]*_|^#{1,6}\s/m.test(texto)) avisos.push('formato (WhatsApp lo renderiza)')
  // Dos ~ tachan todo lo que quede en el medio. Con "~" de tic es facil que pase.
  if ((texto.match(/~/g) ?? []).length > 1) avisos.push('2+ tildes → WhatsApp tacha el medio')
  const emojis = [...texto.matchAll(/\p{Extended_Pictographic}/gu)].length
  if (emojis > 2) avisos.push(`${emojis} emojis`)
  if (previa) {
    const arranque = (s) => s.trim().slice(0, 12).toLowerCase()
    if (arranque(previa) === arranque(texto)) avisos.push('arranca igual que la anterior')
  }
  return avisos
}

/** Cuenta los tics con limite de palabra: sin esto "para" cuenta como "ara". */
function contarTics(texto, tics) {
  for (const tic of ['ne~', 'mou', 'hmph', 'fufu', 'ara-ara', 'ara', 'eeeh', 'baka', 'sugoi', 'yare']) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${tic.replace('~', '~?')}([^\\p{L}\\p{N}]|$)`, 'iu')
    if (re.test(texto)) tics.set(tic, (tics.get(tic) ?? 0) + 1)
  }
}

const modo = process.argv[2] && !GUIONES[process.argv[2]] && process.argv[2] !== 'largo'
  ? 'suelta'
  : (process.argv[2] ?? 'corto')
const extra = modo === 'suelta' ? process.argv.slice(2) : []
const guion = armarGuion(modo, extra)

console.log(`\nmodelo: ${config.gemini.modelo}`)
console.log(`generacion: ${JSON.stringify(config.gemini.generacion ?? {})}`)
console.log(`prompt: ${config.gemini.systemPrompt.length} caracteres`)
console.log(`guion: ${modo} (${guion.length} turnos)\n`)

// Mismo formato que src/historial.js: [{ role, text }], user y model alternados.
const historial = []
const tics = new Map()
let previa = null
let fallos = 0
let preguntas = 0
let sumaChars = 0

for (const [i, consulta] of guion.entries()) {
  process.stdout.write(`─── ${i + 1}/${guion.length} ─── ${consulta}\n`)

  const arranque = Date.now()
  let respuesta
  try {
    respuesta = await preguntar(consulta, config, API_KEY, historial, (err) =>
      console.log(`    [gemini/${err.tipo}] ${err.message} — reintentando una vez`)
    )
  } catch (err) {
    fallos++
    const tipo = err instanceof GeminiError ? err.tipo : 'desconocido'
    console.log(`    [FALLO/${tipo}] ${err.message}\n`)
    continue
  }
  const tardo = ((Date.now() - arranque) / 1000).toFixed(1)

  for (const l of respuesta.split('\n')) console.log(`    ${l}`)

  const lineas = respuesta.split('\n').filter((l) => l.trim()).length
  // Sin sacar el tic final, un "...para vos? Ara." no cuenta como pregunta y el
  // ratio miente: mide bajo justo cuando el modelo mas abusa de preguntar.
  const sinTic = respuesta.trimEnd().replace(/[\s~]*\b(ara|mou|hmph|fufu|ne|sugoi|eeeh|baka|yare)\b[\s.~!]*$/iu, '')
  if (sinTic.endsWith('?')) preguntas++
  console.log(`    · ${tardo}s | ${respuesta.length} chars | ${lineas} lineas | hilo: ${historial.length + 2}`)
  for (const aviso of alarmas(respuesta, previa)) console.log(`    ! ${aviso}`)
  console.log()

  contarTics(respuesta, tics)

  sumaChars += respuesta.length
  historial.push({ role: 'user', text: consulta }, { role: 'model', text: respuesta })
  // Mismo tope que el bot, para que el hilo se recorte igual que en produccion.
  while (historial.length > config.historialMaxMensajes) historial.shift()
  previa = respuesta
}

console.log('───')
const usados = [...tics.entries()].sort((a, b) => b[1] - a[1])
console.log(`tics: ${usados.length ? usados.map(([t, n]) => `${t}×${n}`).join('  ') : 'ninguno'}`)
if (usados.length && usados[0][1] > guion.length / 2) {
  console.log(`! "${usados[0][0]}" sale en mas de la mitad de las respuestas`)
}
const ok = guion.length - fallos
if (ok) {
  console.log(`largo promedio: ${Math.round(sumaChars / ok)} chars  (charla deberia rondar 100, explicacion 300)`)
  console.log(`termina en pregunta: ${preguntas}/${ok}${preguntas === ok ? '  ← siempre igual, se vuelve formula' : ''}`)
}
console.log(`fallos: ${fallos}/${guion.length}${fallos ? '  ← un fallo es silencio: el contacto no ve nada' : ''}\n`)
