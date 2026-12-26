# SPEC-75 · ricorp.cl: Banco de proyectos con login, suscripción y acceso a los repositorios

## Historia
Como Pedro quiero que mi portafolio tenga una sección «Banco de proyectos» (link «Banco» del menú + página propia),
con un login a la altura del diseño, para que cualquiera lea el post de cada proyecto, vea su reel y pruebe la demo, y
quien se suscriba y pague reciba además el código en GitHub y el video completo explicando cada funcionalidad.

> **Cambio 25-dic (dueño):** sin slider en el inicio; `/banco` es un overview estilo Medium; el post se abre entero
> para todos; lo exclusivo es el **repo** y el **video completo**; el catálogo vive en Mongo con un admin de posts.

## Usuarios
- **Visitante**: ve el overview, lee los posts completos, mira el reel y abre la demo en vivo.
- **Suscriptor**: inicia sesión, paga y recibe acceso de solo lectura a cada repo y el video completo de cada post.
- **Pedro (superadmin)**: crea/edita/publica/ordena posts y ve suscriptores; da o quita acceso (completo o por proyecto).

## Alcance
**Incluye**
- **Sin slider en el inicio**: se llega por el link «Banco» del menú. (Justificación: la coreografía del inicio —snap
  y blob— está pensada para hero + proyectos; una parada extra sin contenido propio se veía forzada.)
- **Overview `/banco` estilo Medium**: hero con imagen; por post: autor (Pedro Rico + logo ricorp), fecha, minutos de
  lectura, título, subtítulo, extracto de 2–3 líneas con fade y portada. Debajo, la cuenta o el CTA para unirse.
- **Post `/banco/<slug>`**, público y completo: cuerpo (markdown → HTML en el server), personas, **reel** 9:16 y
  **demo en vivo**. En el lugar del repo y del video completo, sin acceso: bloque «Suscríbete y forma parte de mi
  comunidad para ver el código en GitHub y el video completo explicando cada funcionalidad». Con acceso: botón
  «Abrir repositorio» + estado de la invitación + video completo (o «Video completo próximamente»).
- **Post de Hambai POS** sobre arquitectura (seed `server/src/seed/banco/hambai-pos.md`): nació en 2016 con Ionic +
  PHP y lleva años en implementación y actualizaciones; personas (cajero, jefe de tienda, dueño); diagrama SVG de
  capas; Atomic Design; Clean Code; SOLID letra por letra con fragmentos reales del repo; ADR; tests.
- **Catálogo en Mongo** (`BancoPost`): slug, título, subtítulo, portada, cuerpo (markdown), personas, demoUrl,
  repo (owner/name), reelUrl, reelPoster, fullVideoUrl, publicado, orden. Seed idempotente al arrancar
  (`npm run seed:banco`), nunca pisa lo editado.
- **Video completo**: YouTube **no listado**; el id solo lo entrega `GET /api/banco/posts/:slug/private` (suscripción
  activa) y se muestra con `youtube-nocookie`. Elegido para el MVP por ser streaming sin costo de bucket; si hace
  falta más control, se cambia a B2 con URL firmada corta (la firma S3 ya existe en `lib/receipts.js`) sin cambiar la API.
- **Login / registro** con el lenguaje visual de ricorp.cl, correo + contraseña y Google, audiencia `ricorp`.
- **Suscripción** detrás de un `PaymentProvider` (`server/src/lib/bancoPaymentProvider.js`): hoy Mercado Pago
  Suscripciones (preapproval + webhook firmado); cambiar a Whop = otra implementación del mismo contrato.
- **Acceso a GitHub**: colaborador de solo lectura en los repos de los posts publicados; se quita al suspender.
- **Admin `/banco/admin`** (superadmin): pestaña Posts (crear, editar markdown con vista previa, publicar, ordenar,
  borrar, URLs de portada/reel/video/demo, repo) y pestaña Suscriptores (dar/quitar acceso completo o por proyecto,
  sincronizar accesos tras publicar un proyecto nuevo).
- **Imágenes**: hero, portada, bloque bloqueado y estado vacío generados con el modelo de imágenes de Codex (fuentes en
  `client/assets-src/banco/`), logo ricorp real superpuesto; las capturas del demo siguen siendo reales.

**No incluye:** implementar Whop, facturación/boletas automáticas, subir archivos de video al server.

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
- AC-01 El inicio ya no tiene slider del banco; el menú tiene «Banco».
- AC-02 `/banco` sin sesión: overview estilo Medium (portada, título, subtítulo, extracto con fade, autor + logo,
  fecha, min de lectura); sin repo ni video completo en el HTML ni en `GET /api/banco/posts`.
- AC-03 Registro y login con correo y con Google funcionan con la audiencia `ricorp`; errores claros; diseño del sitio.
- AC-04 Con sesión pero sin pago: CTA de suscripción; lo exclusivo responde 402.
- AC-05 Webhook `authorized` (firma válida) activa el acceso y dispara la invitación de GitHub; firma inválida → 401;
  repetido no duplica.
- AC-06 Con acceso activo, el post muestra «Abrir repositorio» y el video completo (o «próximamente»); el video
  completo nunca sale en respuestas públicas ni en el bundle.
- AC-07 Webhook `cancelled` quita el acceso y la colaboración en GitHub; vuelve el bloque bloqueado.
- AC-08 Admin lista suscriptores y puede dar/quitar acceso a mano, también por proyecto.
- AC-09 Tests del server (webhook, permisos, posts, admin, GitHub mockeado en el borde HTTP) + tests del client +
  e2e Playwright del recorrido con capturas.
- AC-10 `/banco/<slug>` es público y completo (post, personas, reel, demo) con el bloque bloqueado donde va lo exclusivo.
- AC-11 Admin de posts (solo superadmin): crear, validar, editar con vista previa, publicar/despublicar, ordenar,
  borrar; un borrador no es público.
- AC-12 El dominio de suscripción solo conoce el contrato `PaymentProvider`.
