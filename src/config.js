import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { jidNormalizedUser, jidDecode } from 'baileys'

/**
 * La raiz del proyecto, resuelta desde este archivo y no desde el cwd.
 * Con rutas relativas el bot solo arranca si lo lanzas parado en la raiz, y en
 * el telefono lo levantan tmux y Termux:Boot, que no garantizan desde donde.
 */
export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Lee un JSON y muere con un mensaje claro si no esta o esta roto. */
function leerJson(ruta, ayuda) {
  try {
    return JSON.parse(readFileSync(ruta, 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error(`falta ${ruta}. ${ayuda}`)
    throw new Error(`${ruta} tiene JSON invalido: ${err.message}`)
  }
}

/**
 * Normaliza una entrada de whitelist a la forma con la que vamos a comparar.
 * Acepta "5491122334455", "5491122334455@s.whatsapp.net", un @lid o un @g.us.
 * Devuelve { jid, usuario } — usuario es la parte antes del @, que es lo que
 * hace que un mismo contacto matchee venga como @s.whatsapp.net o como @lid.
 */
function normalizarEntrada(entrada) {
  const limpio = String(entrada).trim()
  if (!limpio || limpio.startsWith('PONE_ACA')) return null

  const conDominio = limpio.includes('@')
    ? limpio
    : `${limpio.replace(/\D/g, '')}@s.whatsapp.net`

  const jid = jidNormalizedUser(conDominio)
  return { jid, usuario: jidDecode(jid)?.user ?? null }
}

export function cargarConfig() {
  const config = leerJson(join(RAIZ, 'config.json'), 'es el archivo de parametros del bot.')
  const whitelist = leerJson(
    join(RAIZ, 'whitelist.json'),
    'copia whitelist.example.json a whitelist.json y pone los JIDs.'
  )

  const contactos = (whitelist.contactos ?? []).map(normalizarEntrada).filter(Boolean)
  const grupos = (whitelist.grupos ?? []).map(normalizarEntrada).filter(Boolean)

  if (contactos.length === 0 && grupos.length === 0) {
    throw new Error('whitelist.json esta vacia. Sin JIDs el bot ignora todo.')
  }

  return {
    ...config,
    whitelist: {
      jids: new Set([...contactos, ...grupos].map((e) => e.jid)),
      usuarios: new Set([...contactos, ...grupos].map((e) => e.usuario).filter(Boolean)),
      total: contactos.length + grupos.length,
    },
  }
}
