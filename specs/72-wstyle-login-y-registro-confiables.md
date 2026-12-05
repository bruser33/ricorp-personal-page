# SPEC-72 — WS Style: login y registro confiables

> Pedido de Pedro (`bruser33`), 2026-12-05: "arregla el login". Crear una cuenta nueva y entrar como cliente de WS Style no le funcionó.
> Modo autónomo (no interactivo): las decisiones menores quedan en **Asunciones pendientes de validar**.
> Toca solo WS Style (agenda de clientes y server de cuentas). **No toca `render.yaml` ni `.github/`**: lo puede publicar Joe. Lo que es configuración externa queda en "Lo que debe hacer Pedro" (⛔).
> Se integra con **SPEC-32** (cuentas, flujos A/B/C, RN-17/21/22), **SPEC-36** (buzón local Mailpit), **SPEC-38** (Google) y CB-15 de SPEC-32 (API dormida).

## Diagnóstico hecho en prod (5-dic-2026)
El camino HTTP funciona: API `https://api.ricorp.cl` responde, CORS ok, la cookie de sesión viaja (same-site), Render despierta y el inicio con Google carga. Lo que falla está alrededor:

1. **Los correos de cuenta no llegan.** `server/src/lib/mailer.js:10` usa por defecto `WS Style <onboarding@resend.dev>`. Ese remitente de prueba de Resend **solo entrega al dueño de la cuenta de Resend**; a cualquier otro destinatario Resend responde error. `ricorp.cl` no tiene los registros DKIM/SPF de Resend y `MAIL_FROM` no está declarado en `render.yaml`. Resultado:
   - `POST /api/auth/register` crea la cuenta y la sesión igual (`server/src/routes/auth.js:100-109`) y devuelve `verificationSent: false`, pero la UI dice "Te enviamos un correo para confirmar tu email" sin mirar ese dato (`client/src/wstyle/agenda/pages/AccountPages.tsx:41`, `BookingPage.tsx:353`).
   - "Olvidé mi contraseña" (`/api/auth/forgot`) tampoco llega, y no lo registra en el log.
   - "Reenviar el link" en Mi cuenta (`AccountPages.tsx:106`) traga el error y dice "Te enviamos un link nuevo" siempre. `/api/auth/resend-verification` no tiene límite de frecuencia.
2. **Render free dormido.** Las llamadas de cuenta usan `api()` con 30 s y sin reintento (`client/src/wstyle/agenda/api.ts:26`). `wakeAndGet` (`api.ts:72`, ventana de 30 s) solo se usa para el catálogo. Un arranque en frío tarda hasta ~60 s: `useSession().refresh` cae en "offline", y "Continuar"/"Entrar"/"Crear cuenta" muestran "No pudimos conectar con la agenda".
3. **Cuentas sin contraseña (Google/Facebook).** `/api/auth/email-status` ya devuelve `hasPassword`, pero `AuthPanel.tsx:86-89` lo ignora: muestra "Entrar" con contraseña y la respuesta siempre es "Correo o contraseña incorrectos".
4. **Staff que entra como cliente.** En `/wstyle/cuenta/?acceso=1` (botón "Entrar" del header), un superadmin o barbero que inicia sesión es redirigido sin aviso a `/wstyle/admin/` o `/wstyle/pro/` (`AccountPages.tsx:26-29`). Si Pedro probó con su correo de administrador, "el login de clientes" parece roto.
5. **`www.ricorp.cl` no resuelve** (no hay registro DNS). Fuera de código.
6. **Google OAuth podría estar en modo "Testing"** en Google Cloud: solo entran los usuarios de prueba. Fuera de código.

## Historia
Como **cliente nuevo de WS Style** quiero **crear mi cuenta y entrar aunque el server esté despertando o mi cuenta sea de Google**, para **reservar sin quedarme pegado en un error que no entiendo**.
Como **Pedro (dueño técnico)** quiero **saber desde afuera si los correos de cuenta se están enviando de verdad**, para **no enterarme por un cliente**.

## Alcance
**Incluye**
1. **Correos honestos** (registro, reenvío, recuperar):
   - Tras crear la cuenta, el mensaje depende de `verificationSent`:
     - `true` → "¡Listo, Camila! Te enviamos un correo para confirmar tu email." (como hoy).
     - `false` → "¡Listo, Camila! Tu cuenta quedó creada, pero no pudimos enviarte el correo de confirmación. Puedes reservar igual." + botón **[Reenviar el correo]**.
     - Desconocido (ver RN-06) → "¡Listo, Camila! Tu cuenta quedó creada." + botón [Reenviar el correo].
     - Aplica igual en `/wstyle/cuenta/` y en el paso de cuenta de la reserva (`BookingPage`).
   - **[Reenviar el correo]** (en el aviso de bienvenida y en "Aún no confirmas tu correo" de Mi cuenta) usa `/api/auth/resend-verification` y muestra el resultado real:
     - enviado → "Te enviamos un link nuevo a camila@correo.cl. Revisa también spam.";
     - falló el envío (`ok: false`) → "No pudimos enviar el correo ahora. Inténtalo más tarde o escríbenos por WhatsApp." (con link `wa.me` si el negocio tiene WhatsApp);
     - límite (429) → "Ya te enviamos uno hace poco. Espera un minuto para pedir otro.";
     - el botón se deshabilita mientras envía.
   - **Límite de reenvío** en el server: por usuario, como máximo 1 cada 60 s y 5 por hora → 429 `too_many_requests`.
   - **"Olvidé mi contraseña"** mantiene la misma respuesta exista o no la cuenta (RN-22 de SPEC-32). El texto de "revisa tu correo" agrega: "Si no llega en unos minutos, revisa spam o escríbenos por WhatsApp."
   - **Log claro en el server** cada vez que un correo de cuenta falla: tipo de correo (`verify_email`, `reset_password`), destinatario enmascarado (`ca***@correo.cl`), modo del mailer y motivo devuelto por el proveedor. Hoy `/forgot` no registra nada.
   - **Remitente de prueba detectable**:
     - al arrancar, si el modo es `resend` y el remitente es `@resend.dev`, el server escribe una advertencia: "[mail] MAIL_FROM usa el remitente de prueba de Resend: solo llega al dueño de la cuenta Resend. Configura MAIL_FROM con un dominio verificado.";
     - `GET /api/health` agrega `mailerSandbox: true|false` (true solo en ese caso). No expone la dirección.
   - `server/.env.example`: `MAIL_FROM` queda documentado con un comentario que explica lo anterior y un ejemplo con dominio propio (`WS Style <reservas@ricorp.cl>`, asunción 1). No se toca `render.yaml`.
2. **Esperar a que despierte la agenda** (cuentas):
   - Las llamadas `auth.me` y `auth.config` (en `useSession().refresh`), `emailStatus`, `login`, `register`, `forgot` y `resendVerification` reintentan mientras **no haya respuesta** del server, hasta **90 s** en total.
   - A los 2,5 s sin respuesta se muestra "Despertando la agenda… puede tardar hasta un minuto." (en el botón ocupado del formulario y en el spinner de "Cargando tu cuenta…"). El texto se quita al responder.
   - Solo después de 90 s sin respuesta se muestra el error actual ("No pudimos conectar con la agenda…" / pantalla `Unavailable` con [Reintentar]).
   - Al abrir el panel de cuenta (AuthPanel) se dispara un `GET /api/health` en segundo plano para ir despertando el server mientras la persona escribe.
   - El catálogo (`wakeAndGet`) pasa a usar la misma espera de 90 s.
3. **Cuentas que entran con Google/Facebook**:
   - Si `email-status` responde `exists: true` y `hasPassword: false`, en vez del paso "Entrar" con contraseña se muestra:
     > **Esta cuenta entra con Google o Facebook.**
     > [Continuar con Google] [Continuar con Facebook] (solo los que el server tenga activos)
     > ¿Prefieres usar contraseña? **Crear una contraseña** · Usar otro correo
   - "Crear una contraseña" lleva al paso de recuperar con el correo ya puesto. El link del correo deja crear la contraseña (`/api/auth/reset` ya agrega la identidad de correo si no existe).
   - Si no hay ningún proveedor social activo, se muestra solo "Crear una contraseña" con el texto "Tu cuenta no tiene contraseña todavía."
4. **Staff que entra desde "Entrar"** (`/wstyle/cuenta/?acceso=1`):
   - Si la persona **ya tenía sesión** al abrir la página, se mantiene la redirección automática a su panel (como hoy).
   - Si **acaba de iniciar sesión** en ese mismo panel y su cuenta es de superadmin o barbero, no se redirige en silencio. Se muestra:
     > **Entraste con una cuenta de administración** (o "de barbero").
     > [Ir al panel de administración] (o "Ir a mi panel de barbero") · [Seguir como cliente]
   - "Seguir como cliente" lleva a "Mi cuenta" de cliente; si la cuenta no tiene el rol cliente, primero lo agrega con la acción que ya existe ("Agendar como cliente", `auth.addClientRole`).
5. **Pruebas** que cubran todo lo anterior (ver Criterios de aceptación).

**Fuera**
- Verificar el dominio en Resend, crear registros DNS (DKIM, SPF, `www`) y setear variables en Render: lo hace Pedro (⛔ abajo).
- Publicar la app de Google OAuth (salir de "Testing"): Pedro (⛔).
- Exigir el correo confirmado para reservar: hoy no se exige y sigue así.
- Cambiar el proveedor de correo, las plantillas de los correos o el flujo de Facebook/Google en sí.
- Mantener el server despierto con pings periódicos (cron externo) o pasar Render a plan pago.
- Cambios en `render.yaml`, `.github/` o `CLAUDE.md`.
- Cambios en el panel de admin o de barbero.

## Reglas de negocio
- **RN-01 La cuenta vale aunque falle el correo.** Crear la cuenta y la sesión no depende del envío: la persona puede reservar sin haber confirmado el correo (como hoy).
- **RN-02 La UI nunca afirma un envío que no ocurrió.** Ningún texto dice "te enviamos" si el server respondió `verificationSent: false` u `ok: false`. En modo dry-run (desarrollo/tests) el server responde `true` como hoy.
- **RN-03 Recuperar no revela cuentas.** `/api/auth/forgot` responde igual exista o no el correo y aunque el envío falle; el fallo solo queda en el log.
- **RN-04 Límite de reenvío.** `resend-verification`: 1 cada 60 s y 5 por hora por usuario. Pasado el límite → 429 con mensaje en español. Un usuario ya verificado recibe `{ ok: true, alreadyVerified: true }` sin enviar nada.
- **RN-05 Qué se reintenta.** Solo se reintenta cuando no hubo respuesta del server (error de red o timeout, `status 0`) o cuando responde 502/503/504 **sin** código de error propio de la API (respuesta del proxy de Render mientras arranca). Una respuesta de la API (401, 409, 422, 429, 503 con `error`) nunca se reintenta.
- **RN-06 Registro sin duplicados.** Si un reintento de `register` recibe 409 `email_taken` después de un intento sin respuesta en la misma acción, se asume que el primer intento creó la cuenta: se hace `login` con el mismo correo y contraseña. Si entra, se trata como cuenta recién creada con envío de correo **desconocido**. Si no entra, se muestra el paso "Entrar" con "Ya tienes una cuenta con este correo." (como hoy).
- **RN-07 Ventana de espera.** 90 s en total por acción. El aviso "Despertando la agenda…" aparece a los 2,5 s. Entre reintentos se espera 2,5 s.
- **RN-08 Cuentas sin contraseña.** La cuenta existe y no tiene contraseña → nunca se muestra el campo contraseña ni "Correo o contraseña incorrectos" para esa cuenta desde el paso de correo.
- **RN-09 Staff.** La redirección automática al panel solo ocurre con una sesión previa. Si inicia sesión en ese momento, la persona elige entre panel y cliente.
- **RN-10 Health sin secretos.** `/api/health` solo agrega el booleano `mailerSandbox`; nunca muestra la dirección, el dominio ni las llaves.

## Flujo principal
1. Camila abre `ricorp.cl/wstyle/cuenta/` a las 9:00; la API está dormida. Ve "Cargando tu cuenta…" y a los 2,5 s "Despertando la agenda… puede tardar hasta un minuto." A los 45 s aparece el formulario "¿Cuál es tu correo?".
2. Escribe un correo nuevo → "Crear cuenta" → nombre, celular y contraseña → [Crear cuenta].
3. Si el remitente aún es el de prueba, el server crea la cuenta, la sesión y responde `verificationSent: false`. Camila ve "Tu cuenta quedó creada, pero no pudimos enviarte el correo de confirmación. Puedes reservar igual." y [Reenviar el correo]. El server registra `[mail] error verify_email → ca***@correo.cl (resend): …`.
4. Pedro abre `api.ricorp.cl/api/health` y ve `mailerSandbox: true`. Verifica el dominio en Resend y pone `MAIL_FROM` en Render (⛔). Desde ahí el mismo flujo responde `verificationSent: true` y el correo llega.
5. Diego, que se registró con Google, escribe su correo en "Entrar": ve "Esta cuenta entra con Google o Facebook" y entra con [Continuar con Google].
6. Pedro, con su correo de superadmin, presiona "Entrar" en el header e inicia sesión: ve "Entraste con una cuenta de administración" y elige [Ir al panel de administración].

## Casos borde
- **CB-01** El server responde al `register` justo antes de que corte la conexión del teléfono: el reintento recibe 409 y aplica RN-06 (entra con la misma contraseña; una sola cuenta en la BD).
- **CB-02** Contraseña mal escrita en una cuenta con contraseña: se mantiene "Correo o contraseña incorrectos" y el límite de 15 min de `loginLimiter`. Los reintentos por red no cuentan como intentos fallidos porque no llegaron al server.
- **CB-03** La persona cierra la pestaña durante "Despertando la agenda…": no queda nada a medias en el client; si `register` llegó al server, la cuenta existe y la próxima vez entra con "Entrar".
- **CB-04** Pasan los 90 s sin respuesta: aparece el error de conexión de hoy con [Reintentar]; el formulario conserva lo escrito (salvo la contraseña, como hoy al cambiar de paso).
- **CB-05** El proxy de Render responde 502 HTML durante el arranque: se reintenta (RN-05). La API responde 503 `mail_unconfigured` u otro 503 con `error`: no se reintenta.
- **CB-06** Doble clic en [Reenviar el correo]: el botón queda deshabilitado mientras envía; un segundo pedido dentro de 60 s recibe 429 y se muestra el mensaje de espera.
- **CB-07** Cuenta con Google **y** contraseña: `hasPassword: true` → paso "Entrar" normal (como hoy).
- **CB-08** Cuenta sin contraseña y sin proveedores sociales activos en el server: solo "Crear una contraseña" (Alcance 3).
- **CB-09** Barbero pendiente de aprobación que entra desde "Entrar": recibe la misma elección (su panel ya maneja el estado pendiente).
- **CB-10** Superadmin que entra desde el paso de cuenta de la **reserva** (no `?acceso=1`): sin cambios; ya existe "Agendar como cliente".
- **CB-11** `mailer` en `smtp-local` (Mailpit) o `dry-run`: `mailerSandbox: false` y sin advertencia al arrancar.
- **CB-12** `resend-verification` sin sesión: 401 como hoy; la UI solo muestra el botón con sesión.

## Criterios de aceptación
**Server (`node --test`, contra Mongo real, mailer inyectado; extender `server/test/auth.test.js`)**
- **AC-01** Con un mailer cuyo `send` devuelve `{ ok: false }`, `POST /api/auth/register` responde 201 con `verificationSent: false`, deja la cookie de sesión, crea **un** usuario, y el logger recibe una línea de error que incluye `verify_email`, el correo enmascarado (no el completo) y el motivo.
- **AC-02** `POST /api/auth/forgot` con un correo existente y el mailer fallando responde 200 con el mismo cuerpo que para un correo inexistente, y el logger registra el fallo con `reset_password`.
- **AC-03** `POST /api/auth/resend-verification`: el primero responde `ok: true`; un segundo antes de 60 s responde 429; avanzando el reloj inyectado 61 s vuelve a responder 200; el sexto dentro de la misma hora responde 429. Un usuario verificado recibe `alreadyVerified: true` y el mailer no se llama. Si el mailer falla, responde `ok: false`.
- **AC-04** `GET /api/health` devuelve `mailerSandbox: true` cuando el mailer está en modo `resend` con `MAIL_FROM` vacío o `@resend.dev`, y `false` con `MAIL_FROM=WS Style <reservas@ricorp.cl>`, en `smtp-local` y en `dry-run`. La respuesta no contiene la dirección del remitente.
- **AC-05** `createMailer` en modo `resend` con remitente `@resend.dev` escribe la advertencia de arranque una vez; con otro dominio no la escribe.
- **AC-06** `POST /api/auth/email-status` de un usuario con solo identidad `google` responde `{ exists: true, hasPassword: false }` (prueba de regresión del contrato que usa el client).

**Client (`vitest`)**
- **AC-07** AuthPanel/AccountPage: con `register` respondiendo `verificationSent: false`, el aviso dice "no pudimos enviarte el correo de confirmación" y muestra [Reenviar el correo]; el texto "Te enviamos un correo" **no** aparece. Con `true`, aparece "Te enviamos un correo para confirmar tu email". Lo mismo en el gate de `BookingPage` (extender `gate.test.tsx`).
- **AC-08** [Reenviar el correo] muestra los tres resultados según la respuesta: `ok: true` → "Te enviamos un link nuevo"; `ok: false` → "No pudimos enviar el correo ahora"; 429 → "Espera un minuto". El de Mi cuenta ya no dice "Te enviamos un link nuevo" ante un error.
- **AC-09** Espera de despertar (con timers falsos y `fetch` simulado): una llamada que falla por red 3 veces y luego responde termina bien; a los 2,5 s se notifica "despertando"; si falla por red durante 90 s, lanza `ApiError` status 0. Un 401, 409 o 503 con `error` no se reintenta (una sola llamada a `fetch`). Un 502 sin JSON sí se reintenta.
- **AC-10** RN-06: `register` sin respuesta → reintento con 409 `email_taken` → se llama `login` con el mismo correo y contraseña; si responde 200, `onAuthed` recibe `created: true` y el aviso no afirma el envío del correo.
- **AC-11** `useSession().refresh` con la API sin responder por 40 s y luego respondiendo termina en `status: 'ready'` (no `offline`); sin respuesta por 90 s termina en `offline` (extender `session.test.ts`).
- **AC-12** AuthPanel con `emailStatus` → `{ exists: true, hasPassword: false }` muestra "Esta cuenta entra con Google o Facebook", los botones de los proveedores activos (según props `google`/`facebook`) y "Crear una contraseña"; **no** muestra campo de contraseña. "Crear una contraseña" abre el paso de recuperar con el correo ya escrito.
- **AC-13** AccountPage con `?acceso=1`: con sesión previa de superadmin redirige a `/wstyle/admin/` (como hoy). Sin sesión, tras `onAuthed` con un usuario superadmin, muestra "Entraste con una cuenta de administración" con [Ir al panel de administración] y [Seguir como cliente], y **no** redirige. Con barbero, "Ir a mi panel de barbero". Con cliente, va a Mi cuenta sin elección.

**Navegador (Playwright en `http://localhost:5173` con server local en :4000 y Mongo local)**
- **AC-14** Registro nuevo con mailer en dry-run o Mailpit: correo nuevo → crear cuenta → aviso "Te enviamos un correo…" → "Mi cuenta" visible; recargar mantiene la sesión. Con el server arrancado con `RESEND_API_KEY` falsa (o un mailer que falle), el mismo flujo muestra "no pudimos enviarte el correo" y [Reenviar el correo]. Captura de ambos.
- **AC-15** Login: cerrar sesión → "Entrar" con la cuenta creada en AC-14 → entra; contraseña errónea → "Correo o contraseña incorrectos".
- **AC-16** Cuenta Google simulada: un usuario insertado en Mongo con solo identidad `google` → al escribir su correo aparece "Esta cuenta entra con Google o Facebook" y "Crear una contraseña"; nunca el campo contraseña. Captura.
- **AC-17** Server lento simulado: con `page.route` que aborta (o retiene) las llamadas a `:4000/api/**` durante 20 s, abrir `/wstyle/cuenta/` muestra "Despertando la agenda…" y luego el formulario, sin la pantalla de "no disponible". Lo mismo al presionar [Crear cuenta] con las llamadas retenidas 20 s: termina con la cuenta creada y **un solo** usuario en la BD.
- **AC-18** Superadmin local (`seed-admin`) entra por `/wstyle/cuenta/?acceso=1` → ve la elección y ambos botones llevan a donde dicen.

**Gate**
- **AC-19** Pasa el gate del proyecto: `cd client && npx tsc -b --noEmit && npx vitest run && npm run lint && npm run build` y `cd server && npm test`. El diff no toca `render.yaml`, `.github/` ni `CLAUDE.md`.

## Lo que debe hacer Pedro (⛔ fuera del código)
1. ⛔ **Verificar `ricorp.cl` en Resend** (Resend → Domains → Add domain): copiar a la zona DNS de `ricorp.cl` los registros que entrega Resend (DKIM `resend._domainkey`, el MX y TXT/SPF del subdominio `send`, y opcionalmente DMARC `_dmarc`). Esperar "Verified".
2. ⛔ **Setear `MAIL_FROM` en Render** (servicio de la API → Environment): p. ej. `WS Style <reservas@ricorp.cl>` (el dominio debe ser el verificado). Redeploy. Comprobar `https://api.ricorp.cl/api/health` → `mailerSandbox: false`.
3. ⛔ **DNS de `www.ricorp.cl`**: CNAME `www` → `bruser33.github.io`. En el repo, Settings → Pages, dejar el dominio `ricorp.cl` (GitHub redirige `www`).
4. ⛔ **Google Cloud → OAuth consent screen**: si está en "Testing", pasarlo a "In production" (con los scopes básicos de correo y perfil no suele pedir revisión) o agregar los correos de prueba. Confirmar que el redirect URI de prod está en las credenciales.
5. ⛔ Probar en prod con un correo que **no** sea el dueño de Resend: registro → llega "Confirma tu correo"; "Olvidé mi contraseña" → llega el link.

## Decisiones confirmadas
Modo autónomo: no hubo preguntas. Las decisiones vienen del pedido y del diagnóstico de Pedro (orquestador):
- UI honesta según `verificationSent` + botón reenviar con límite + log claro + `MAIL_FROM` documentado solo en `.env.example`.
- `mailerSandbox` en `/api/health` (se adopta la evaluación propuesta).
- Espera de despertar para sesión, emailStatus, login y register, reintentando solo sin respuesta y sin duplicar registros.
- Cuentas sin contraseña: aviso + botones sociales + "Crear contraseña" por el flujo de recuperar.
- ✎ Staff (el pedido dejaba decidir): elección "panel o cliente" **solo** cuando inicia sesión en ese momento; con sesión previa se mantiene la redirección rápida.
- DNS `www` y Google OAuth: prerrequisitos de Pedro, fuera del código.

## Asunciones pendientes de validar
1. El remitente sugerido es `WS Style <reservas@ricorp.cl>`; Pedro puede elegir otro buzón del dominio verificado.
2. La espera máxima para despertar la agenda es de 90 s y el aviso aparece a los 2,5 s.
3. El texto del aviso es "Despertando la agenda… puede tardar hasta un minuto."
4. Si el correo de confirmación no salió, la persona igual puede reservar (no se bloquea nada por correo sin confirmar).
5. El límite de reenvío es 1 cada 60 s y 5 por hora por usuario.
6. "Olvidé mi contraseña" no avisa si el envío falló (para no revelar qué correos tienen cuenta); solo sugiere revisar spam o escribir por WhatsApp.
7. En una cuenta sin contraseña se ofrecen todos los proveedores sociales activos en el server, no solo el que usó esa cuenta (no revelamos con qué se registró).
8. Si un reintento de registro choca con "ya existe", se entra automáticamente con la misma contraseña en vez de mandar a "Entrar".
9. El staff con sesión previa sigue yendo directo a su panel desde "Entrar"; solo quien inicia sesión en ese momento ve la elección.
10. "Seguir como cliente" agrega el perfil de cliente a una cuenta de staff que no lo tenga, sin preguntar de nuevo.
11. Los mensajes de error de correo ofrecen WhatsApp del local como salida cuando el negocio lo tiene configurado.

## Archivos probables (orientativo, no vinculante)
- Server: `server/src/lib/mailer.js` (advertencia y flag sandbox), `server/src/app.js` (`/api/health`), `server/src/routes/auth.js` (log en `/forgot` y `sendVerification`, límite de `resend-verification`), `server/.env.example`, `server/test/auth.test.js`.
- Client: `client/src/wstyle/agenda/api.ts` (espera de despertar generalizada), `session.ts`, `components/AuthPanel.tsx`, `pages/AccountPages.tsx`, `pages/BookingPage.tsx`, y sus tests (`session.test.ts`, `gate.test.tsx`, nuevos tests de AuthPanel).
