import { readFileSync } from 'node:fs'

/**
 * Lee la key de Gemini del entorno o, si esta GEMINI_API_KEY_FILE, de ese archivo.
 * En el homeserver la deja ahi systemd, ya descifrada y solo mientras corre el servicio.
 */
export function readGeminiApiKey(env = process.env) {
  if (env.GEMINI_API_KEY) return env.GEMINI_API_KEY.trim()
  if (!env.GEMINI_API_KEY_FILE) return ''
  try {
    return readFileSync(env.GEMINI_API_KEY_FILE, 'utf8').trim()
  } catch (err) {
    console.error(`[config] no pude leer GEMINI_API_KEY_FILE: ${err.message}`)
    return ''
  }
}
