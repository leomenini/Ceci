/**
 * Cola serial por chat: encadena las tareas de un mismo JID para que nunca
 * corran dos en paralelo. Sin esto, dos mensajes seguidos de un contacto
 * generan dos respuestas casi simultaneas — una rafaga, justo lo que hay
 * que evitar.
 *
 * La cadena nunca rechaza: si una tarea explota se loguea y se sigue. Una
 * promesa sin manejar aca voltea el proceso entero, y con el la conexion.
 */
export function crearCola(alFallar = (err) => console.log(`          [cola] tarea fallida: ${err?.message ?? err}`)) {
  const cadenas = new Map()

  return function encolar(jid, tarea) {
    const previa = cadenas.get(jid) ?? Promise.resolve()

    const actual = previa.then(() => tarea()).catch(alFallar)

    cadenas.set(jid, actual)

    // Limpieza: si nadie encolo nada mas detras, sacamos la entrada del Map.
    actual.then(() => {
      if (cadenas.get(jid) === actual) cadenas.delete(jid)
    })

    return actual
  }
}
