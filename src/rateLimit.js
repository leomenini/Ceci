/**
 * Rate limit por chat con ventana deslizante. Evita que un loop o un amigo
 * insistente disparen una rafaga de respuestas.
 */
export function crearRateLimit({ respuestas, porHoras }) {
  const ventanaMs = porHoras * 60 * 60 * 1000
  const registro = new Map()

  return {
    /** true si el chat todavia tiene cupo. No consume nada. */
    hayCupo(jid) {
      const previas = (registro.get(jid) ?? []).filter((t) => Date.now() - t < ventanaMs)
      registro.set(jid, previas)
      return previas.length < respuestas
    },

    /** Anota una respuesta enviada. */
    consumir(jid) {
      const previas = registro.get(jid) ?? []
      previas.push(Date.now())
      registro.set(jid, previas)
    },

    /** Minutos hasta que se libere un cupo, para loguear algo util. */
    minutosParaCupo(jid) {
      const previas = registro.get(jid) ?? []
      if (previas.length === 0) return 0
      const masVieja = Math.min(...previas)
      return Math.max(0, Math.ceil((ventanaMs - (Date.now() - masVieja)) / 60000))
    },
  }
}
