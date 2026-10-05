/**
 * Historial corto por chat, en memoria. Se pierde al reiniciar, que para un
 * bot que corre con la PC prendida es lo esperable.
 *
 * El tope cuenta mensajes de los dos lados: con maxMensajes en 12 son 6
 * consultas y 6 respuestas. Al pasarse, se descarta lo mas viejo.
 */
export function crearHistorial({ maxMensajes, maxCaracteres }) {
  const porChat = new Map()

  function recortar(jid) {
    const turnos = porChat.get(jid)
    if (!turnos) return
    // El historial siempre tiene que arrancar con un turno del usuario:
    // Gemini rechaza un contents que empiece con role model.
    while (turnos.length > maxMensajes || (turnos.length > 0 && turnos[0].role !== 'user')) {
      turnos.shift()
    }
  }

  return {
    /**
     * Los turnos previos de ese chat, listos para mandar. Devuelve una copia:
     * si saliera el array interno, el que lo guarde en una variable lo ve
     * mutar por debajo en cuanto se agrega un turno nuevo.
     */
    obtener(jid) {
      return [...(porChat.get(jid) ?? [])]
    },

    /** Suma un turno. El texto entra ya recortado, para que no infle el request. */
    agregar(jid, role, texto) {
      const turnos = porChat.get(jid) ?? []
      turnos.push({ role, text: String(texto).slice(0, maxCaracteres) })
      porChat.set(jid, turnos)
      recortar(jid)
    },

    /** Borra el hilo de un chat. */
    olvidar(jid) {
      porChat.delete(jid)
    },

    /** Cuantos turnos tiene guardados ese chat. */
    largo(jid) {
      return (porChat.get(jid) ?? []).length
    },
  }
}
