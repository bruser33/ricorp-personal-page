# SPEC-75 · ricorp.cl: Banco de proyectos con login, suscripción y acceso a los repositorios

## Historia
Como Pedro quiero que mi portafolio tenga una sección «Banco de proyectos» (slider en el inicio + página propia),
con un login a la altura del diseño, para que quien se suscriba y pague vea mis proyectos en una vista parecida a
Trayectoria y reciba, para cada uno, la demo en vivo y el acceso a su repositorio de GitHub regularizado.

## Usuarios
- **Visitante**: ve el slider y la página pública del banco (proyectos con candado y su demo en vivo).
- **Suscriptor**: inicia sesión, paga y desbloquea el banco: post de cada proyecto, demo y repositorio.
- **Pedro (admin)**: ve suscriptores y su estado, y puede dar o quitar acceso a mano.

## Alcance
**Incluye**
- **Slider «Banco de proyectos»** en el inicio, con el estilo de los sliders actuales, con Hambai POS como primera
  tarjeta, y CTA «Suscríbete y forma parte de mi comunidad».
- **Página `/banco`**
  - Sin sesión o sin pago: grilla de proyectos con portada, para quién es, demo en vivo abierta y un candado en
    «Código y documentación»; CTA a suscribirse (planes de `/lab`).
  - Con sesión y suscripción activa: vista tipo Trayectoria solo con proyectos del banco; cada post muestra historia
    («lleva años en implementación y actualizaciones; así se ve hoy»), usuarios a los que sirve, capturas, link a la
    demo en vivo y botón «Abrir repositorio».
- **Login / registro** con el lenguaje visual de ricorp.cl (oscuro, tipografía y animaciones del sitio): correo +
  contraseña y Google; reutiliza el sistema de cuentas existente (`server/src/routes/auth.js`, SPEC-32/72) con una
  audiencia `ricorp` separada de WS Style.
- **Suscripción** con Mercado Pago Suscripciones (preapproval) por API, con webhook firmado (reutiliza
  `server/src/lib/mercadopago.js`): `authorized` → acceso activo; `paused`/`cancelled` → acceso suspendido.
- **Acceso a GitHub**: el suscriptor ingresa su usuario de GitHub; al activarse la suscripción el server invita a ese
  usuario como colaborador de **solo lectura** a los repos privados del banco (API de GitHub con un token de
  `bruser33` guardado como secreto en Render); al suspenderse, lo quita. Estado visible en su cuenta.
- **Catálogo del banco** en datos (`client/src/data/banco.ts`): slug, nombre, año de origen, personas, demo, repo,
  portada, capturas. Hambai POS es el primero.
- **Admin mínimo**: lista de suscriptores (correo, GitHub, estado, desde), con «Dar acceso» / «Quitar acceso».

**No incluye:** Whop (queda para cuando esté el riel internacional), facturación/boletas automáticas (depende del
inicio de actividades de Ricorp, ver informe «Cobro de suscripciones en Chile»), contenido de cursos.

## Reglas
- RN-01 Mientras Ricorp no tenga inicio de actividades, Mercado Pago corre en **modo prueba** (credenciales de test);
  el paso a producción es solo cambiar variables, sin tocar código.
- RN-02 El acceso se decide **solo en el server** a partir del estado de la suscripción; el front nunca muestra links
  de repos privados sin sesión válida.
- RN-03 Textos legales (Ley 19.496 / D.S. 6): precio con IVA por mes, renovación automática, cómo cancelar (tan fácil
  como suscribirse), aviso de derecho a retracto junto al precio, datos del vendedor.
- RN-04 Webhook idempotente y con firma verificada; nunca confiar en el redirect de vuelta.
- RN-05 El token de GitHub nunca llega al cliente ni a logs.
- RN-06 Logo de ricorp.cl en todas las pantallas; UI en español de Chile (con su versión en inglés del sitio).

## Criterios de aceptación
- AC-01 El inicio muestra el slider «Banco de proyectos» con Hambai POS y el CTA a suscribirse.
- AC-02 `/banco` sin sesión: proyectos visibles con demo abierta y candado en código; sin links a repos en el HTML.
- AC-03 Registro y login con correo y con Google funcionan con la audiencia `ricorp`; errores claros; diseño del sitio.
- AC-04 Con sesión pero sin pago: CTA de suscripción; el endpoint de repos responde 402/403.
- AC-05 Webhook `authorized` (firma válida) activa el acceso y dispara la invitación de GitHub; firma inválida → 401
  sin cambios; el mismo evento dos veces no duplica.
- AC-06 Con acceso activo, `/banco` se ve como Trayectoria solo con proyectos del banco, con demo y «Abrir repositorio».
- AC-07 Webhook `cancelled` quita el acceso y la colaboración en GitHub.
- AC-08 Admin lista suscriptores y puede dar/quitar acceso a mano.
- AC-09 Tests del server (webhook, permisos, GitHub mockeado en el borde HTTP) + e2e Playwright del recorrido
  visitante → login → (pago simulado vía webhook de prueba) → banco desbloqueado.
