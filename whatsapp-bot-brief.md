# Bot de WhatsApp personal — brief de arranque

Documento de contexto para desarrollar con Claude Code. No es un plan cerrado:
las decisiones marcadas como **abiertas** hay que discutirlas antes de codear.

---

## 1. Objetivo

Bot que responde mensajes de WhatsApp automáticamente, con un LLM detrás.
Uso personal, para jugar. No es un producto ni atiende clientes.

## 2. Restricciones duras

| Restricción | Detalle |
|---|---|
| Disponibilidad | Corre solo con la PC prendida. No hace falta 24/7, ni VPS, ni systemd. |
| Número | **Número personal.** Esto manda sobre todo el diseño de comportamiento. |
| LLM | Gemini vía API key (ya la tengo). Free tier de AI Studio. |
| Costo | Cero. Si algo requiere plata, se descarta o se busca alternativa. |

**Nota sobre Gemini:** la suscripción Gemini Pro y la API key son productos
separados con cuotas separadas. Tener Pro no afecta los límites de la API.
Los límites del free tier (requests por minuto y por día) varían según el
modelo y cambian seguido — verificar los vigentes en AI Studio antes de
elegir modelo.

**Plan B de LLM:** Groq (inferencia de modelos abiertos, free tier propio).
Ojo con el nombre: Groq ≠ Grok (xAI, de pago).

## 3. Riesgo principal

Conectarse con librerías no oficiales va contra los ToS de WhatsApp. Con
número personal, un ban no es "se cayó el bot" — es perder el número que uso
para todo.

Lo que dispara flags no es usar la librería, es el **comportamiento**:
responder instantáneo siempre, contestarle a desconocidos, ráfagas de
mensajes, respuestas idénticas, iniciar conversaciones.

Todas las mitigaciones de la sección 5 son obligatorias, no opcionales.

## 4. Stack — decisión abierta

### Capa WhatsApp

| Opción | A favor | En contra |
|---|---|---|
| **Baileys** (Node) | Habla el protocolo por WebSocket, liviano, sin browser, menos RAM | API más cruda, hay que manejar más eventos a mano |
| **whatsapp-web.js** (Node) | Más fácil de arrancar, API más amigable | Levanta un Chrome headless con Puppeteer, pesado, más frágil ante cambios de WhatsApp Web |

Inclinación: **Baileys**, por liviano y porque no depende de que Puppeteer
sobreviva a cada update de WhatsApp Web. Pero si la prioridad es tener algo
andando rápido, whatsapp-web.js tiene menos fricción inicial.

Ambas se autentican escaneando un QR con la cuenta real. La sesión se
persiste en disco para no re-escanear en cada arranque (en Baileys, el
multi-file auth state).

### Capa LLM

Llamada HTTP directa a la API de Gemini. No hace falta framework.
Mantener un historial corto por chat en memoria, con tope de mensajes o de
tokens, para que las respuestas tengan contexto sin inflar cada request.

## 5. Comportamiento — todas las mitigaciones activas

1. **Whitelist.** Solo responde a una lista explícita de JIDs (contactos o un
   grupo puntual). Cualquier otro chat se ignora en silencio. Esta es la que
   más reduce la superficie de riesgo.
2. **Prefijo de invocación.** Solo actúa si el mensaje arranca con un
   trigger (`!bot`, `.ia`, configurable). Deja de ser un autoresponder y pasa
   a ser un juguete que se invoca a propósito.
3. **Delay aleatorio.** Esperar unos segundos variables antes de mandar.
   Nada de responder en 200ms.
4. **Nunca iniciar.** El bot no manda un mensaje si no hubo uno entrante que
   lo dispare. Sin broadcasts, sin mensajes programados.
5. **Modo sugerencia (toggle).** Con el flag prendido, el bot no manda nada:
   imprime la respuesta por consola y la copio a mano. Riesgo cero. Sirve
   para probar prompts sin exponerse.

Extra recomendado: rate limit propio (X respuestas por hora por chat) para
que un loop o un amigo insistente no genere una ráfaga.

## 6. Config sugerida

Un solo archivo de config (JSON o `.env` + JSON) con:

- lista de JIDs habilitados
- prefijo de invocación
- rango del delay aleatorio (min/max en segundos)
- modo sugerencia on/off
- modelo de Gemini y system prompt
- largo máximo del historial por chat
- rate limit por chat

La API key va en `.env`, nunca en el repo.

## 7. Fases

1. **Conexión.** Levantar la librería, escanear QR, persistir sesión,
   loguear por consola los mensajes entrantes. Sin responder nada todavía.
2. **Filtro.** Aplicar whitelist + prefijo. Loguear qué pasa el filtro y qué
   no. Sigue sin responder.
3. **LLM en modo sugerencia.** Llamar a Gemini, imprimir la respuesta por
   consola. Acá se itera el system prompt hasta que las respuestas gusten.
4. **Envío real.** Prender el envío con delay aleatorio y rate limit.
   Empezar con un solo contacto de la whitelist.
5. **Historial por chat.** Recién cuando lo anterior es estable.

## 8. Preguntas abiertas

- ¿Baileys o whatsapp-web.js?
- ¿Qué personalidad tiene el bot? El system prompt define casi toda la gracia.
- ¿Responde en chats de grupo o solo directos? Los grupos multiplican el
  volumen y el ruido.
- ¿Qué pasa si Gemini falla o corta por cuota — silencio, o un mensaje fijo?
- ¿Vale la pena, más adelante, migrar a un chip prepago aparte y sacarse el
  riesgo de encima?
