const BASE = 'https://generativelanguage.googleapis.com/v1beta/models'
const TIMEOUT_MS = 20_000
const ESPERA_REINTENTO_MS = 1500

// Fallos que valen un reintento: son tropiezos del momento, no problemas de la
// consulta. Cuota, key rechazada o prompt bloqueado dan igual las veces que se
// pidan, y reintentar solo gasta cuota.
const TRANSITORIOS = new Set(['red', 'api'])

// Parametros de generacion. Se pisan desde config.gemini.generacion, para poder
// iterar la personalidad sin tocar codigo.
//
// thinkingBudget en 0 no es un detalle de performance: el razonamiento del modelo
// se descuenta del MISMO maxOutputTokens que la respuesta. Con un personaje que
// explica, el thinking se come el presupuesto y la respuesta vuelve vacia con
// finishReason MAX_TOKENS — que cae en tipo 'vacio', no se reintenta, y el
// contacto ve que el bot ignoro justo la pregunta dificil.
const GENERACION_DEFAULT = {
  temperature: 0.9,
  maxOutputTokens: 1024,
  thinkingBudget: 0,
  umbralSeguridad: 'BLOCK_ONLY_HIGH',
}

// Sin safetySettings explicito manda el default de la API, que es mas estricto.
// Historia y filosofia tocan guerra y violencia de forma rutinaria: un bloqueo
// tambien termina en silencio, y sin esto no hay ninguna perilla para aflojarlo.
const CATEGORIAS_SEGURIDAD = [
  'HARM_CATEGORY_HARASSMENT',
  'HARM_CATEGORY_HATE_SPEECH',
  'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT',
]

/** Error con causa legible, para distinguir cuota de key mala de caida. */
export class GeminiError extends Error {
  constructor(mensaje, tipo) {
    super(mensaje)
    this.tipo = tipo
  }
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Manda una consulta a Gemini y devuelve el texto de la respuesta.
 * `historial` son los turnos previos de ese chat: [{ role, text }], con role
 * 'user' o 'model'. Reintenta una vez ante un fallo transitorio.
 * Sin dependencias: fetch nativo de Node 18+.
 */
export async function preguntar(consulta, config, apiKey, historial = [], avisar = () => {}) {
  try {
    return await intentar(consulta, config, apiKey, historial)
  } catch (err) {
    if (!(err instanceof GeminiError) || !TRANSITORIOS.has(err.tipo)) throw err
    avisar(err)
    await dormir(ESPERA_REINTENTO_MS)
    return intentar(consulta, config, apiKey, historial)
  }
}

async function intentar(consulta, config, apiKey, historial) {
  const { modelo, systemPrompt, generacion } = config.gemini
  const gen = { ...GENERACION_DEFAULT, ...generacion }

  const contents = [
    ...historial.map(({ role, text }) => ({ role, parts: [{ text }] })),
    { role: 'user', parts: [{ text: consulta }] },
  ]

  let res
  try {
    res = await fetch(`${BASE}/${modelo}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: gen.temperature,
          maxOutputTokens: gen.maxOutputTokens,
          thinkingConfig: { thinkingBudget: gen.thinkingBudget },
        },
        safetySettings: CATEGORIAS_SEGURIDAD.map((category) => ({
          category,
          threshold: gen.umbralSeguridad,
        })),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (err) {
    throw new GeminiError(`no se pudo llegar a la API: ${err.message}`, 'red')
  }

  if (!res.ok) {
    const detalle = await res.text().catch(() => '')
    const mensaje = detalle.slice(0, 300)
    if (res.status === 429) throw new GeminiError(`cuota agotada (429). ${mensaje}`, 'cuota')
    if (res.status === 400 || res.status === 403)
      throw new GeminiError(`key rechazada o request invalido (${res.status}). ${mensaje}`, 'key')
    throw new GeminiError(`la API devolvio ${res.status}. ${mensaje}`, 'api')
  }

  const data = await res.json()
  const candidato = data.candidates?.[0]

  if (!candidato) {
    const bloqueo = data.promptFeedback?.blockReason
    throw new GeminiError(bloqueo ? `prompt bloqueado (${bloqueo})` : 'respuesta sin candidatos', 'vacio')
  }

  const texto = candidato.content?.parts?.map((p) => p.text).filter(Boolean).join('') ?? ''

  if (!texto) {
    // Suele pasar si corta por MAX_TOKENS gastando todo en el paso de thinking.
    // Si aparece con thinkingBudget en 0, lo que falta es maxOutputTokens.
    const finish = candidato.finishReason ?? '?'
    throw new GeminiError(
      `respuesta vacia (finishReason: ${finish}, maxOutputTokens: ${gen.maxOutputTokens}, thinkingBudget: ${gen.thinkingBudget})`,
      'vacio'
    )
  }

  return texto.trim()
}
