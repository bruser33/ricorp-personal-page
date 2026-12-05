> **Partes de Ricorp SpA congeladas; el cobro actual está en SPEC-71** (`specs/71-ricorp-lab-cobros-persona-natural.md`).

# SPEC-67 · Ricorp Lab: membresía mensual con cobro recurrente y boleta/factura electrónica a nombre de Ricorp SpA

> Pedido (2026-11-27): vender desde ricorp.cl una membresía mensual **"Ricorp Lab"** con 3 niveles, a clientes de Chile y del extranjero.
> **Prioridad 1:** que la página reciba **pagos recurrentes** y que cada cobro quede respaldado con un **documento tributario electrónico (DTE) válido ante el SII a nombre de Ricorp SpA**.
> Esta spec **no se implementa todavía**: casi todo depende del **Paso 0** (Inicio de Actividades), que hoy no existe. Lo que no se pudo confirmar en fuentes está marcado como asunción. **Validar con un contador antes de pasar a producción.**
> No es WS Style: va en PRs propios (regla de CLAUDE.md "Claude no mezcla otros proyectos en PRs de WS Style") y lo publica Pedro.

## 0. Situación tributaria actual (verificada en el SII el 27-11-2026 17:50)
Consulta "Situación Tributaria de Terceros" del RUT **77.724.387-K**:

| Dato | Valor |
|---|---|
| Razón social | RICORP SPA |
| Constitución | 7-mar-2023, Registro de Empresas y Sociedades ("Tu Empresa en un Día") |
| Libro de accionistas | abierto el 31-ene-2024 |
| Único socio | Pedro Luis Rico Barajas |
| **Inicio de Actividades** | **NO** |
| Empresa de Menor Tamaño | No |
| Autorizado a moneda extranjera | No |
| Observación | "no posee documentos tributarios autorizados" |

**Consecuencia:** hoy Ricorp SpA **no puede emitir boletas, facturas, notas de crédito ni facturas de exportación**, ni habilitarse como emisor electrónico. Para postular al Sistema de Facturación del SII, el primer requisito es "haber realizado y mantener vigente el trámite de inicio de actividades" ([SII · ¿Quiénes pueden usar el sistema gratuito?](https://www.sii.cl/preguntas_frecuentes/factura_electronica/001_003_3588.htm)). Además, cobrar sin documento tributario expone a Ricorp a sanciones. **Por eso no se debe cobrar en producción (ni por Mercado Pago ni por Whop) hasta terminar el Paso 0.** Todo lo que sigue se construye y se prueba en sandbox.

## 1. Paso 0 obligatorio: dejar a Ricorp SpA lista para emitir (lo hace Pedro; Claude no puede)
1. **Inicio de Actividades de Ricorp SpA en sii.cl.** Si la sociedad se constituyó por el Registro de Empresas y Sociedades, el inicio se hace en sii.cl una vez constituida y con RUT ([SII · Inicio de actividades persona jurídica](https://www.sii.cl/material_inf/inicio_actividad_juridica.pdf), [ChileAtiende · Inicio de actividades e inscripción de RUT](https://www.chileatiende.gob.cl/fichas/3208)). Ruta: sii.cl → Servicios online → RUT e Inicio de Actividades → Inicio de actividades, entrando con la clave del representante (Pedro). Se declara:
   - **Giro / códigos de actividad** (asunción, validar con contador): **620100** "Actividades de programación informática", **620200** "Actividades de consultoría de informática y de gestión de instalaciones informáticas" y, para el banco de proyectos por suscripción, **631100** "Procesamiento de datos, hospedaje y actividades conexas" o el que el contador sugiera. Catálogo vigente: [SII · Códigos de actividad económica](https://www.sii.cl/ayudas/ayudas_por_servicios/1956-codigos-1959.html).
     - Ojo: una tabla de terceros marca 620100 como "exento de IVA" ([contable.app](https://contable.app/actividades-economicas/actividades-de-programacion-informatica-consultoria-informatica-y)), pero desde el 1-ene-2023 **todos los servicios** quedaron afectos a IVA por la Ley 21.420 ([SII · noticia 21-12-2022](https://www.sii.cl/noticias/2022/211222noti01aav.htm), [SII · FAQ servicios gravados desde 2023](https://www.sii.cl/preguntas_frecuentes/iva_serv_profesionales/001_400_8295.htm)). Esta spec **asume que las ventas a Chile están afectas a IVA 19 %** (asunción 3).
   - **Domicilio** (comercial o virtual) y **capital** de la sociedad.
   - **Régimen tributario.** Se informa dentro de los 2 meses siguientes al inicio. Opciones típicas para una SpA chica: **Pro Pyme Transparente (art. 14 D N°8 LIR)**, que es opcional y en el que la empresa no paga impuesto de primera categoría y el socio tributa en su global complementario, o **Pro Pyme General (art. 14 D N°3)**. Fuentes: [SII · Circular 62/2020 (Régimen Pro Pyme)](https://www.sii.cl/normativa_legislacion/circulares/2020/circu62.pdf), [SII · Paso a paso Pro Pyme Transparente 2025](https://www.sii.cl/destacados/renta/2025/PaP_PP_Transparente_2025.pdf). **Decisión del contador** (BLOQUEO B-02).
2. **Clave tributaria de la empresa** (RUT 77.724.387-K) y verificación en "Mi SII → Mi Situación Tributaria" de que ni la empresa ni su representante tengan observaciones pendientes. Es requisito para postular a facturación electrónica ([SII · FAQ requisitos](https://www.sii.cl/preguntas_frecuentes/factura_electronica/001_003_3588.htm)).
3. **Certificado digital (firma electrónica simple) del representante**, comprado a un prestador acreditado (E-Cert, Acepta u otro de la lista del Ministerio de Economía), en formato .pfx/.p12 para el proveedor de facturación. Con el sistema gratuito del SII se puede subir al sitio del SII o instalarlo en cada equipo ([SII · Factibilidad e inscripción](https://www.sii.cl/factura_electronica/factura_sii/inscp_factura_sii.htm)).
4. **Habilitarse como emisor electrónico:**
   - **Con proveedor (software de mercado), lo recomendado:** el proveedor gestiona la postulación, la certificación (set de pruebas) y la solicitud de folios (**CAF**) por tipo de documento: 39 boleta, 33 factura, 61 nota de crédito, 110 factura de exportación. Requisitos de postulación: [SII · Requisitos de postulación](https://www.sii.cl/factura_electronica/factura_mercado/requisitos.htm).
   - **Con el sistema gratuito del SII:** "Inscríbase aquí" en el menú Factura Electrónica, chequeo de factibilidad con RUT y clave, y luego un proceso de certificación. No tiene costo ([SII · Inscripción](https://www.sii.cl/factura_electronica/factura_sii/inscp_factura_sii.htm), [SII · Guía de inscripción](https://www.sii.cl/destacados/factura_electronica/guias_ayuda/guia_inscripcion_fe.pdf)).
   - **Boleta electrónica:** declarar el **modelo de emisión** ante el SII, "Siempre emito boleta" o "No emito boleta cuando recibo un pago electrónico" ([SII · voucher como boleta](https://www.sii.cl/destacados/boleta_electronica_voucher/index.html), [Res. SII 176/2020](https://www.sii.cl/normativa_legislacion/resoluciones/2020/reso176.pdf)). Recomendado: **"Siempre emito"** (ver §4.3).
5. **Ventas al extranjero:** calificación del servicio como **exportación** ante el Servicio Nacional de Aduanas, salvo que esté en la lista de la Res. Exenta 2.511/2007 (si no está, se resuelve en hasta 35 días hábiles). También ver con el contador la autorización para llevar contabilidad o documentos en moneda extranjera, que hoy figura "No" ([SII · Exportadores de servicios](https://www.sii.cl/destacados/exportador_servicios/), [ChileAtiende · Calificación de servicios como exportación](https://www.chileatiende.gob.cl/fichas/49)).
6. **Cuentas de cobro a nombre de Ricorp SpA** (no de la persona natural): cuenta bancaria de la empresa, cuenta Mercado Pago de **empresa** con el RUT 77.724.387-K, y la cuenta Whop verificada como negocio (KYB) con payout a la cuenta de Ricorp SpA.

## 2. Historia
Como **Pedro (Ricorp SpA)** quiero **vender la membresía mensual Ricorp Lab desde ricorp.cl a clientes de Chile y del extranjero, con cobro automático cada mes y el documento tributario correcto emitido y enviado solo**, para **tener ingresos recurrentes en regla ante el SII sin hacer trámites a mano por cada cobro**.
Como **cliente** quiero **suscribirme en pocos pasos, recibir mi boleta o factura por correo, ver mis documentos y cancelar cuando quiera**.

## 3. Alcance
**Incluye**
1. Página de planes `/lab` con los 3 niveles y el precio en CLP (Chile) o USD (extranjero).
2. Checkout de suscripción por **dos rieles** (§4.1): Mercado Pago Suscripciones para Chile y Whop para el extranjero.
3. Webhooks de ambos rieles, con verificación de firma, idempotencia y conciliación periódica.
4. Emisión automática del DTE por cada cobro aprobado del riel Chile, vía API de un proveedor de facturación: boleta 39 para personas y factura 33 para empresas que den RUT y giro. PDF y XML al cliente por correo y guardados en almacenamiento privado (B2/S3, reutilizando el driver de `server/src/lib/receipts.js`).
5. Riel extranjero: registro de cada cobro y payout de Whop y soporte para el documento que defina el contador (§4.3.c).
6. Ciclo de vida: alta, renovación, cobro fallido con período de gracia, cancelación al final del período, reembolso con **nota de crédito 61**, cambio de plan.
7. Acceso a la membresía según el estado (gating de contenido del banco de proyectos y de la comunidad).
8. Panel de administración de Ricorp Lab: suscriptores, cobros, documentos, reintentos de emisión, reembolsos y reporte mensual para el F29 (CSV).
9. Interfaz `TaxDocumentProvider` extendida (ya existe en `server/src/lib/taxDocuments.js` para WS Style) con una implementación por API para Ricorp Lab, sin tocar el comportamiento de WS Style.

**No incluye**
- Hacer el Paso 0 (trámites ante SII, Aduanas, bancos o proveedores). Solo los hace Pedro.
- Presentar el F29 o la renta. El sistema entrega el resumen; la declaración la hace el contador o Pedro.
- La comunidad privada en sí (Discord/Circle/otra) y el contenido del banco de proyectos. Aquí solo se controla el **acceso**.
- Agendar las horas del nivel Implementación (se coordinan a mano en esta fase).
- Desplegar o activar producción. Todo queda en sandbox y local.
- Facturación de WS Style (SPEC-37 sigue igual).

## 4. Decisiones recomendadas (con justificación)

### 4.1 Pasarela de suscripciones → **dos rieles**
| Opción | ¿Sirve a una SpA chilena? | Monedas | Comisión (fuente) | Payout | ¿Quién factura al cliente? |
|---|---|---|---|---|---|
| **Mercado Pago Suscripciones** (`/preapproval`) | Sí; ya integrado en el repo (SPEC-35, `server/src/lib/mercadopago.js`) | CLP | No publicada para suscripciones en lo revisado; se ve en la cuenta. **Asunción**: igual a la de Checkout | Cuenta MP / banco chileno | **Ricorp** (boleta/factura) |
| Flow (suscripciones + API REST) | Sí | CLP (no se confirmó USD ni tarjetas extranjeras) | Transferencias 3,19 % + IVA (día hábil siguiente); tarjetas no publicadas en fuente oficial | Banco chileno | Ricorp |
| Stripe | **No**: Chile no está en la lista de países ([stripe.com/global](https://stripe.com/global)). Solo con una entidad en EE. UU. (Atlas) | — | — | — | — |
| **Whop** (Merchant of Record) | Sí: la cuenta ya existe; payouts en 170+ países, Chile según lo que muestre el modal de retiro | USD (y otras) | Chile: 2,9 % + US$0,30 por tarjeta; Mercado Pago/Webpay vía Whop 4,9 % + US$0,30; billing 0,5 %; conversión 0,5–1 %; wire US$23 ([Whop · fees](https://docs.whop.com/payments-and-billing/fees/fees.md), [Whop · regional fees](https://docs.whop.com/payments-and-billing/fees/regional-fees)) | Banco / wire / cripto ([Whop · payout methods](https://docs.whop.com/manage-your-business/manage-payouts/payout-methods.md)) | **Whop** ("On Whop Payments, Whop is the Merchant of Record") |
| Lemon Squeezy (MoR) | Payout bancario a Chile sí, pero **no acepta nuevas cuentas y cierra el 31-mar-2027** ([LS · supported countries](https://docs.lemonsqueezy.com/help/getting-started/supported-countries)) | USD | — | — | LS |
| Paddle (MoR) | Vende a Chile y cobra en CLP desde 2026 ([changelog](https://developer.paddle.com/changelog/2026/clp-pen-currencies)); **no se confirmó** que acepte vendedores de Chile ni payout a banco chileno | USD/CLP… | 5 % + US$0,50 ([Paddle pricing](https://www.paddle.com/pricing)) | Mensual | Paddle |

**Decisión:**
- **Clientes de Chile → Mercado Pago Suscripciones en CLP.** Ricorp es el vendedor y emite su DTE. MP ya está integrado y probado en el repo (firma `x-signature`, `PaymentEvent` idempotente, sandbox), MP es el medio de pago más conocido en Chile y el dinero cae en CLP a Ricorp sin conversión.
- **Clientes del extranjero → Whop en USD.** Es Merchant of Record: Whop es el vendedor legal frente al comprador, cobra con tarjetas internacionales y se encarga de los impuestos del país del comprador (con la tarifa "Tax and remittance" si se activa). **Ricorp no emite un documento por cada cliente extranjero.** Ricorp le vende a Whop, y el documento por esa venta lo define el contador (§4.3.c). La cuenta ya existe y no hay alternativa viable: Stripe no está en Chile, Lemon Squeezy cierra y Paddle no está confirmado.
- **Por qué no Whop para todos:** si Whop le vende al cliente chileno, el cliente no recibe boleta ni factura de **Ricorp SpA**, y una empresa chilena que necesita factura con IVA crédito fiscal no la obtiene. Eso choca con la prioridad 1. No se pudo confirmar si Whop recarga IVA chileno a consumidores en Chile bajo la Ley 21.713 (asunción 7).
- **Ruteo:** el país lo **declara el cliente** en el checkout ("¿Dónde está tu negocio?") y se contrasta con el país de la tarjeta o IP solo como alerta, no como bloqueo. Si declara Chile, pasa por MP y se le pide RUT (y giro si quiere factura). Si declara otro país, pasa por Whop.
- **Flow** queda como plan B del riel Chile si MP Suscripciones no sirve (p.ej. por comisiones). La interfaz `SubscriptionGateway` (§7) lo permite sin rehacer nada.

### 4.2 Facturación electrónica → **proveedor con API REST** (no el sistema gratuito del SII)
| Opción | Costo | API | Encaje |
|---|---|---|---|
| Sistema de Facturación Gratuito del SII | $0 ([SII](https://www.sii.cl/factura_electronica/factura_sii/inscp_factura_sii.htm)) | **No tiene API pública** (asunción 9): se emite a mano en el portal, con el certificado en el sitio o un plug-in | Sirve como respaldo manual (emitir una NC a mano), no para automatizar cada cobro mensual |
| **OpenFactura (Haulmer)** | Plan mensual, precio no publicado en lo revisado | REST documentada; la API Key requiere un plan contratado ([comparasoftware](https://www.comparasoftware.com/openfactura), [Haulmer en Shopify](https://apps.shopify.com/haulmer-boleta-y-factura)) | **Primera opción a cotizar** |
| LibreDTE (Plus/Comunidad) | Plus por suscripción (10 días de prueba); Comunidad gratis pero autoalojada ([LibreDTE · precios](https://www.libredte.cl/faq/activacion-precios-y-terminos.pdf?full=1)) | Sí | Alternativa; ya se evaluó en SPEC-37 |
| Bsale / SimpleFactura / Facturador.cl | Planes mensuales, sin precio confirmado | Sí (verificar) | Alternativas |

**Decisión:** contratar **un proveedor con API REST** que emita **39, 33, 61 y 110**, que se encargue de la certificación y los CAF, que entregue PDF y XML y que tenga ambiente de pruebas. Primera opción a cotizar: **OpenFactura**. Segunda: **LibreDTE Plus**. Se elige por precio para ~50–200 documentos al mes y por soporte de **boleta 39 vía API** (la boleta usa servicios REST distintos a los de la factura en el SII: [Instructivo boleta electrónica](https://www.sii.cl/factura_electronica/factura_mercado/Instructivo_Emision_Boleta_Elect.pdf)). El código queda detrás de `TaxDocumentProvider`, así que cambiar de proveedor implica cambiar el adaptador y las variables de entorno, sin tocar el dominio. **BLOQUEO B-05.**

### 4.3 Qué documento corresponde a cada venta (validar con contador)
| Caso | Documento | IVA |
|---|---|---|
| a) Cliente en Chile, **persona** (o empresa que no pide factura) | **Boleta electrónica afecta, DTE 39** | 19 % incluido en el precio CLP |
| b) Cliente en Chile, **empresa** que da RUT, razón social y giro y pide factura | **Factura electrónica, DTE 33** | 19 % desglosado (crédito fiscal para el cliente) |
| c) Cliente en el extranjero vía **Whop (MoR)** | Ricorp **no** emite al cliente final. Ricorp documenta su venta **a Whop** (empresa extranjera) por el monto liquidado. **Asunción a validar:** **factura de exportación electrónica (DTE 110)** exenta, si Aduanas califica el servicio como exportación. Si no lo califica, el servicio queda gravado con IVA ([SII · dictamen 1575/2017](https://www.sii.cl/normativa_legislacion/jurisprudencia_administrativa/ley_impuesto_ventas/2017/ja1575.htm), [SII · FAQ factura de exportación](https://www.sii.cl/preguntas_frecuentes/factura_electronica/001_003_6293.htm)) | Exento si se califica como exportación. Si no, contador |
| d) Reembolso total o parcial de un cobro ya documentado (a o b) | **Nota de crédito electrónica, DTE 61**, que referencia el 39 o 33 original | Revierte el IVA del período |
| e) Nivel Implementación (horas de ayuda) a cliente en Chile | Igual que a/b. Si la ayuda se presta en el extranjero para un cliente extranjero, aplica c | — |

**Modelo de emisión de boletas: "Siempre emito boleta".** El modelo voucher (el comprobante de MP vale como boleta) es gratis, pero (1) la propia Mercado Pago recomienda "Siempre emito" para no duplicar IVA ([MP · boletas](https://www.mercadopago.cl/mp/boletas-electronicas)), (2) no resuelve la factura 33 a empresas y (3) Pedro pidió explícitamente "emitir boleta/factura a nombre de Ricorp SpA". Queda como **fallback documentado** (asunción 8) si el proveedor se atrasa. Desde 2025 es obligatorio entregar al cliente la boleta o el voucher, impreso o virtual ([Res. SII 53/2025](https://www.sii.cl/normativa_legislacion/resoluciones/2025/reso53.pdf)), lo que aquí se cumple con el correo y la sección "Mis documentos".

## 5. Planes (valores a confirmar por Pedro, B-07)
| Nivel | Incluye | Rango indicado | Precio CLP (Chile, IVA incl.) | Precio USD (Whop) |
|---|---|---|---|---|
| **Acceso** | Banco de proyectos y código + 1 proyecto nuevo por semana | US$15–29 | `LAB_PRICE_ACCESO_CLP` | `LAB_PRICE_ACCESO_USD` |
| **Pro** | Acceso + votar y proponer ideas + comunidad privada | US$49–79 | `LAB_PRICE_PRO_CLP` | `LAB_PRICE_PRO_USD` |
| **Implementación** | Pro + N horas al mes de ayuda para montar el sistema en el negocio del cliente | US$200–500 | `LAB_PRICE_IMPL_CLP` | `LAB_PRICE_IMPL_USD` |

Los precios viven en la colección `LabPlan` (editable desde el panel) y en Whop (producto/plan creado en el dashboard). El server **nunca** toma el monto desde el client. Las horas del nivel Implementación por mes y si se acumulan quedan en B-07.

## 6. Flujo

### 6.1 Alta, cliente de Chile (Mercado Pago)
1. `/lab` → elige plan → "Suscribirme" → pantalla de datos: correo, nombre, país = Chile, **tipo de documento** (Boleta / Factura). Si elige Factura: RUT, razón social, giro y dirección. El RUT se valida con dígito verificador.
2. El server crea `LabSubscription{status:'pending', rail:'mp'}` y un **preapproval** en MP (`POST /preapproval`, `auto_recurring: {frequency:1, frequency_type:'months', transaction_amount:<CLP>, currency_id:'CLP'}`, `external_reference = lab:<subscriptionId>`, `back_url`, `payer_email`). Responde con el `init_point` y el cliente autoriza el cargo en MP.
3. MP notifica por webhook (`subscription_preapproval` → autorizada; `subscription_authorized_payment` → cada cobro; `payment` → detalle del pago. Los nombres de los tópicos salen de la doc de MP y se verifican en sandbox). **Fuente de verdad:** el server consulta la API de MP (`GET /preapproval/{id}`, `GET /authorized_payments/{id}` o `GET /v1/payments/{id}`) y nunca confía en el cuerpo del webhook (mismo principio que SPEC-35 RN-07).
4. Cobro `approved` → se crea `LabCharge{status:'paid'}` (idempotente por `providerChargeId`) → `LabSubscription.status='active'`, `currentPeriodEnd = fecha del cobro + 1 mes` → **se encola la emisión del DTE** (`TaxDocument{status:'queued', type:39|33}`).
5. Worker de emisión: llama a `TaxDocumentProvider.issue()` con emisor = Ricorp SpA (desde env), receptor (RUT del cliente, o el genérico 66.666.666-6 en boletas a personas sin RUT, según la práctica del SII; asunción 10), un ítem `"Ricorp Lab · <Nivel> · <mes>"`, el monto y la referencia al cobro. Guarda folio, track id, PDF y XML en B2 (privado) → `status:'issued'`.
6. Correo al cliente con el PDF adjunto y el link al XML. En "Mi cuenta → Ricorp Lab" ve el plan, el próximo cobro y sus documentos.
7. Acceso: `GET /api/lab/me` devuelve `entitlements` según el plan. El front muestra el banco de proyectos y el link a la comunidad (Pro+).

### 6.2 Alta, cliente del extranjero (Whop)
1. `/lab` → país ≠ Chile → el botón lleva al checkout de Whop del plan, con metadata `lab_user=<userId>` (si Whop la soporta; si no, se cruza por correo, asunción 11).
2. Webhook de Whop (`membership`/`payment` válidos o cancelados; nombres a verificar) firmado → el server consulta la API de Whop → `LabSubscription{rail:'whop', status:'active'}` y `LabCharge{rail:'whop', status:'paid', amountUSD, fees}`. **No** se emite DTE al cliente (Whop es el MoR).
3. Cada **payout** de Whop a la cuenta de Ricorp se registra (`LabPayout`) con el monto en USD, el tipo de cambio y el monto en CLP recibido. El panel muestra "payout sin documento" hasta que se emita el documento que defina el contador (DTE 110 a Whop, asunción 6). Ese documento se emite por API como en 6.1 si el proveedor soporta el 110; si no, se registra a mano el folio.

### 6.3 Renovación
- MP cobra solo cada mes. Cada `approved` repite los pasos 4 a 6 de 6.1: **un DTE por cobro mensual**.
- Whop renueva solo. Se registra el `LabCharge` y se extiende `currentPeriodEnd`.

### 6.4 Cobro fallido
- MP rechaza → `LabCharge{status:'failed'}` → `LabSubscription.status='past_due'` → correo "No pudimos cobrar tu tarjeta" con link para actualizar el medio de pago. MP reintenta según su propia política (asunción 12).
- **Gracia de 7 días** (asunción 13): el acceso sigue. Si al día 7 no hay cobro aprobado → `status='suspended'`, sin acceso. Si después paga → `active`.
- Tras 3 fallos o si MP cancela el preapproval → `status='canceled'`.
- **Nunca se emite DTE por un cobro fallido.**

### 6.5 Cancelación
- El cliente pulsa "Cancelar" → el server cancela el preapproval en MP (`PUT /preapproval/{id}` con `status:'cancelled'`) o lo deriva a Whop (link a su portal) → `cancelAtPeriodEnd=true`. **El acceso sigue hasta `currentPeriodEnd`** y no hay reembolso prorrateado (asunción 14) → luego `status='canceled'`.
- Los documentos ya emitidos no se tocan.

### 6.6 Reembolso → nota de crédito
1. El admin pulsa "Reembolsar" sobre un `LabCharge` pagado (total, o parcial si MP lo permite).
2. Server → `POST /v1/payments/{id}/refunds` en MP → al confirmarse el reembolso (por webhook o consulta) → `LabCharge.status='refunded'` → **se encola una NC 61** que referencia el DTE original (folio, tipo, fecha, código de referencia 1 = anula) por el monto reembolsado.
3. Correo al cliente con el PDF de la NC.
4. Contracargo (`charged_back`) → alerta al admin y NC solo cuando el admin la confirme.
5. Whop: los reembolsos los procesa Whop (MoR) y solo se registran, sin NC de Ricorp al cliente final. El ajuste con Whop lo define el contador.

### 6.7 Fallos de emisión
- Error del proveedor o del SII → reintento con backoff (1 min, 5 min, 30 min, 2 h, 12 h). Después del 5.º intento → `status='failed'` + alerta al admin + botón "Reintentar".
- Un `TaxDocument` por `LabCharge` y tipo, con **índice único**: un reintento nunca emite dos boletas por el mismo cobro.
- DTE **rechazado por el SII** (por consulta del track id) → alerta. No se reemite solo, porque puede requerir corregir datos.
- Si el server duerme (Render free), la cola se procesa al despertar, más un barrido periódico de la conciliación.

## 7. Diseño técnico

### 7.1 Interfaces (server)
- `SubscriptionGateway` (`server/src/lib/lab/gateways/{mercadopago,whop}.js`): `createCheckout(plan, customer)`, `getSubscription(id)`, `getCharge(id)`, `cancel(id)`, `refund(chargeId, amount)`, `verifyWebhook(req)`. Solo HTTP con `fetchImpl` inyectable; reutiliza el cliente y la verificación `x-signature` de `server/src/lib/mercadopago.js`.
- `TaxDocumentProvider` (extender `server/src/lib/taxDocuments.js`): se agrega la implementación `api` (adaptador del proveedor elegido) con `issue({type, receiver, items, references})`, `status(trackId)`, `getPdf()` y `getXml()`, más una implementación `fake` **solo para tests y sandbox**, que devuelve folios de prueba y nunca llama al SII. Las implementaciones `voucher` y `manual` de WS Style no cambian.
- `server/src/domain/lab.js`: máquina de estados de la suscripción, ruteo por país, cola de emisión y reglas de reembolso. Sin HTTP.
- Almacenamiento de PDF y XML: driver S3 de `server/src/lib/receipts.js` (B2 en producción, fs en local), prefijo `lab-dte/<año>/<mes>/`. **Retención mínima 6 años** (asunción 15).

### 7.2 Modelo de datos (Mongoose, colecciones nuevas; no se reutiliza `Membership`, que es de WS Style)
- **LabPlan** `{ slug:'acceso'|'pro'|'implementacion', name, perks[], priceCLP, priceUSD, mpPlanId?, whopPlanId?, implHoursPerMonth?, active }`
- **LabCustomer** `{ userId, email, name, country, docPreference:'boleta'|'factura', taxId?, legalName?, giro?, address?, commune? }`. Valida el RUT con dígito verificador. Los datos tributarios solo los ven el dueño y el admin.
- **LabSubscription** `{ customerId, planSlug, rail:'mp'|'whop', providerSubscriptionId (único por rail), status:'pending'|'active'|'past_due'|'suspended'|'canceled', currentPeriodStart, currentPeriodEnd, cancelAtPeriodEnd, graceUntil?, canceledAt?, history[] }`
- **LabCharge** `{ subscriptionId, rail, providerChargeId (único por rail), status:'paid'|'failed'|'refunded'|'partially_refunded'|'charged_back', amount, currency:'CLP'|'USD', providerFee?, netAmount?, paidAt, refundedAmount? }`
- **TaxDocument** `{ chargeId?, payoutId?, kind:'39'|'33'|'61'|'110', status:'queued'|'issuing'|'issued'|'accepted'|'rejected'|'failed', folio?, trackId?, provider, net, iva, exempt, total, currency, receiver{taxId,name,giro,address}, references[{kind,folio,date,code}], pdfKey?, xmlKey?, attempts, lastError?, issuedAt? }` con índice único `(chargeId, kind)` y `(provider, kind, folio)`.
- **LabEvent** `{ rail, eventId|resourceId, type, status, outcome }` con índice único (idempotencia de webhooks, como `PaymentEvent`).
- **LabPayout** `{ rail:'whop', providerPayoutId (único), amountUSD, fxRate?, amountCLP?, receivedAt, taxDocumentId? }`

### 7.3 Endpoints
| Método y ruta | Quién | Qué hace |
|---|---|---|
| `GET /api/lab/plans` | público | Planes activos con precio CLP y USD |
| `POST /api/lab/checkout` | sesión | `{planSlug, country, docPreference, taxId?, legalName?, giro?, address?}` → valida → `{rail, redirectUrl}` (init_point de MP o URL de Whop) |
| `GET /api/lab/me` | sesión | Suscripción, `entitlements`, próximo cobro, cobros y documentos |
| `POST /api/lab/me/cancel` | sesión | Cancela al final del período (MP) o devuelve el link del portal de Whop |
| `GET /api/lab/me/documents/:id/{pdf,xml}` | sesión (dueño) | Descarga por URL firmada de corta duración |
| `POST /api/lab/webhooks/mp` | público + firma | Eventos de MP del Lab (separado del webhook de WS Style) |
| `POST /api/lab/webhooks/whop` | público + firma | Eventos de Whop |
| `GET /api/admin/lab/subscriptions` · `/charges` · `/documents` · `/payouts` | superadmin | Listas con filtros |
| `POST /api/admin/lab/documents/:id/retry` | superadmin | Reintenta una emisión `failed` |
| `POST /api/admin/lab/charges/:id/refund` | superadmin | Reembolsa en MP y encola la NC 61 |
| `POST /api/admin/lab/payouts/:id/document` | superadmin | Emite (API) o registra (folio manual) el documento del payout de Whop |
| `GET /api/admin/lab/report?month=YYYY-MM` | superadmin | Resumen para el F29: boletas, facturas, NC, exportaciones, neto, IVA, cuadre. JSON y CSV |

### 7.4 Variables de entorno (solo server, `sync:false` en `render.yaml`)
`LAB_MP_ACCESS_TOKEN`, `LAB_MP_WEBHOOK_SECRET`, `WHOP_API_KEY`, `WHOP_WEBHOOK_SECRET`, `DTE_PROVIDER` (`fake`|`openfactura`|`libredte`…), `DTE_API_KEY`, `DTE_API_BASE`, `DTE_ENV` (`certificacion`|`produccion`), `ISSUER_RUT=77724387-K`, `ISSUER_NAME="RICORP SPA"`, `ISSUER_GIRO`, `ISSUER_ACTECO`, `ISSUER_ADDRESS`, `ISSUER_COMMUNE`, `LAB_EMISSION_ENABLED` (por defecto `false`; true solo cuando el Paso 0 esté listo), `LAB_GRACE_DAYS=7`. El certificado .pfx **no** pasa por el repo ni por Render si el proveedor lo custodia (asunción 16).

### 7.5 Reglas
- **RN-01** Sin `LAB_EMISSION_ENABLED=true` y sin el emisor completo, el checkout de producción queda **desactivado** y la página muestra "Próximamente". Sandbox y `fake` funcionan siempre en local.
- **RN-02** El monto lo calcula el server desde `LabPlan`. El precio CLP incluye IVA: `neto = round(total/1,19)`, `iva = total − neto`. La factura 33 muestra neto e IVA desglosados.
- **RN-03** Un DTE por cobro aprobado, nunca por uno fallido ni pendiente. Índice único `(chargeId, kind)`.
- **RN-04** Factura 33 solo con RUT válido, razón social y giro. Sin esos datos, boleta 39.
- **RN-05** Reembolso → NC 61 que referencia el documento original, por el monto reembolsado. No se reembolsa un cobro cuyo DTE no esté emitido sin antes resolverlo (se emite y luego se anula, o se marca "no emitido" con aprobación del admin).
- **RN-06** El estado del pago solo cambia con datos leídos desde la API del proveedor (no desde el cuerpo del webhook ni desde los parámetros de retorno).
- **RN-07** Riel Whop: Ricorp no emite DTE al comprador final. Solo registra el cobro y documenta el payout según el contador.
- **RN-08** Secretos solo en el server. El panel muestra "Configurado sí/no · modo prueba/producción". Ni el RUT de clientes ni los tokens van a logs.
- **RN-09** Un usuario tiene como máximo una suscripción `active|past_due` a la vez. El cambio de plan se aplica en el próximo ciclo (asunción 17).

## 8. Criterios de aceptación
> Tests con `node --test` contra **Mongo real local** (sin mocks de BD). Solo se simula el **borde HTTP** de MP, Whop y el proveedor DTE con `fetchImpl` inyectado y con `DTE_PROVIDER=fake`. Todo funciona sin el Paso 0.

- **AC-01** `GET /api/lab/plans` devuelve los 3 niveles con precio CLP y USD tomados de `LabPlan`. `/lab` los muestra a 390 px sin scroll horizontal (verificación en navegador local).
- **AC-02** `POST /api/lab/checkout` con país Chile crea `LabSubscription{rail:'mp',status:'pending'}` y llama a `POST /preapproval` con `currency_id:'CLP'`, el monto del plan del server (un monto enviado por el client se ignora), `frequency:1/months` y `external_reference=lab:<id>`. Con otro país devuelve la URL de Whop y no crea un preapproval (tests).
- **AC-03** Factura sin RUT válido, razón social o giro → 400 con el campo culpable. RUT con dígito verificador malo → 400 (tests con 3 RUT válidos y 3 inválidos).
- **AC-04** Un webhook de MP con firma inválida → 401 y nada cambia. Con `ts` de más de 10 min → 401 (tests).
- **AC-05** Un cobro aprobado (simulado en el borde HTTP) → `LabCharge{paid}`, suscripción `active`, `currentPeriodEnd` a +1 mes y **un** `TaxDocument{kind:'39'}` encolado. Entregar el mismo webhook 3 veces deja 1 cobro y 1 documento (test de idempotencia).
- **AC-06** Con `docPreference:'factura'` y RUT válido, el documento encolado es `33` con neto e IVA desglosados según RN-02 (diferencia ≤ $1) (test).
- **AC-07** El worker emite con `DTE_PROVIDER=fake`: guarda folio, PDF y XML en el almacenamiento (fs en test), marca `issued` y envía un correo al cliente con el PDF adjunto (mailer de prueba) (test).
- **AC-08** El proveedor falla 2 veces y luego responde bien → un solo DTE emitido, `attempts=3`. Si falla 5 veces → `failed` + alerta al admin. `POST /api/admin/lab/documents/:id/retry` lo emite (tests).
- **AC-09** Un cobro rechazado → `past_due`, sin DTE y con correo de aviso. A los `LAB_GRACE_DAYS` sin pago → `suspended` y `GET /api/lab/me` sin `entitlements`. Un pago posterior → `active` (tests con reloj inyectado).
- **AC-10** Cancelar → llama `PUT /preapproval/{id}` con `cancelled`, `cancelAtPeriodEnd=true`, y el acceso se mantiene hasta `currentPeriodEnd`. Después → `canceled` y sin acceso (tests).
- **AC-11** Reembolso desde el admin → `POST /v1/payments/{id}/refunds` → `refunded` → `TaxDocument{kind:'61'}` con la referencia al folio y tipo originales y el monto reembolsado. Un segundo intento de reembolso → 409 (tests).
- **AC-12** Webhook de Whop firmado → `LabSubscription{rail:'whop',active}` y `LabCharge` en USD, **sin** `TaxDocument` al cliente. Firma inválida → 401 (tests).
- **AC-13** `GET /api/lab/me` y las descargas de documentos: el dueño ve solo los suyos, otro usuario recibe 404 y un visitante 401. Las rutas `/api/admin/lab/*` responden 403 a quien no es superadmin (tests).
- **AC-14** `GET /api/admin/lab/report?month=` sobre un mes sembrado entrega el conteo y el total por tipo (39/33/61/110), neto, IVA, exentos y el cuadre "cobros pagados − reembolsos = Σ documentos", lista las diferencias y exporta CSV (test).
- **AC-15** Con `LAB_EMISSION_ENABLED` ausente o en `false` en modo producción (token `APP_USR-`), `POST /api/lab/checkout` → 503 "Próximamente" y `/lab` muestra "Próximamente" (test + navegador local).
- **AC-16** Ningún secreto (`LAB_MP_ACCESS_TOKEN`, `WHOP_*`, `DTE_API_KEY`) ni ningún RUT de cliente aparece en `client/dist`, en el repo ni en los logs de test (grep).
- **AC-17** El comportamiento de WS Style no cambia: la suite existente de `server` pasa sin modificar sus tests, y `TaxDocumentProvider` `voucher` y `manual` siguen iguales.
- **AC-18** Gate: `cd client && npx tsc -b --noEmit && npx vitest run && npm run lint && npm run build` y `cd server && npm test` en verde.
- **AC-19 (BLOQUEADO, Paso 0)** Emisión real en el **ambiente de certificación** del proveedor: una boleta 39, una factura 33 y una NC 61 aceptadas por el SII (track id en estado aceptado), con el PDF revisado por Pedro o el contador.
- **AC-20 (BLOQUEADO, Paso 0)** Un cobro real de bajo monto en MP de producción, con su boleta emitida y recibida por correo, y luego reembolsado con su NC.
- **AC-21 (BLOQUEADO, contador y Aduanas)** El documento del payout de Whop (DTE 110 u otro) se emite o registra según lo que defina el contador.

## 9. BLOQUEADO: insumos que debe dar Pedro
| # | Insumo | Bloquea |
|---|---|---|
| **B-01** | **Inicio de Actividades de Ricorp SpA** en el SII (hoy "NO"), con giro y códigos de actividad de servicios informáticos | Todo lo de producción, AC-19 a AC-21 |
| **B-02** | **Régimen tributario** (Pro Pyme Transparente 14 D N°8 vs Pro Pyme General 14 D N°3) decidido con el **contador**, y nombre y contacto del contador | B-01, reporte F29 |
| B-03 | **Clave tributaria de la empresa** y "Mi Situación Tributaria" sin observaciones | B-04, B-05 |
| B-04 | **Certificado digital** (.pfx) del representante, comprado a un prestador acreditado | Habilitación como emisor |
| **B-05** | Elección y contrato del **proveedor DTE** (cotizar OpenFactura y LibreDTE Plus como mínimo), con **API key de certificación**, y luego habilitación del emisor y CAF para 39, 33, 61 y 110 | AC-19 y emisión real |
| B-06 | **Modelo de emisión de boletas** declarado en el SII ("Siempre emito", recomendado) | AC-20 |
| B-07 | **Precios finales** de los 3 niveles en CLP y USD y **horas al mes** del nivel Implementación (si se acumulan o no) | `LabPlan`, Whop |
| B-08 | **Cuenta Mercado Pago de empresa** (RUT 77.724.387-K), credenciales de prueba y producción para el Lab y la clave del webhook | Riel Chile |
| B-09 | **Whop** verificado como negocio a nombre de Ricorp SpA, productos y planes creados, payout a la cuenta de la empresa (confirmar en el modal de retiro qué métodos ofrece Chile), API key y secreto del webhook | Riel extranjero |
| B-10 | **Calificación del servicio como exportación** ante Aduanas (o confirmar que está en la Res. 2.511/2007) y criterio del contador sobre el documento del payout de Whop y la moneda extranjera ("no autorizado a moneda extranjera" hoy) | AC-21 |
| B-11 | **Cuenta bancaria en Banco de Chile** (decisión de Pedro, 27-nov-2026): todos los payouts (Mercado Pago y Whop) van a Banco de Chile. Debe ser una cuenta **a nombre de Ricorp SpA (RUT 77.724.387-K)**; si hoy solo existe su cuenta personal, abrir la cuenta empresa en Banco de Chile antes de producción (mezclar ingresos de la SpA en cuenta personal genera problemas tributarios; validar con contador). Datos: banco, tipo y N.º de cuenta los ingresa Pedro directo en MP/Whop, nunca en el repo. | Payouts MP y Whop |
| B-12 | Textos legales: **Términos de la suscripción** (renovación automática, cancelación, sin prorrateo, reembolsos) y política de privacidad (datos tributarios). Ley del Consumidor: validar con un abogado o el contador | Publicar `/lab` |
| B-13 | Dónde vive la **comunidad privada** (Discord, Circle, Whop…) y el banco de proyectos (repo privado, zona del sitio) | Entitlements reales |

## 10. Riesgos legales y tributarios (**validar todo con contador**)
1. **Cobrar sin Inicio de Actividades** (hoy) = ventas sin documento: multas e IVA no declarado. **No activar producción antes de B-01 a B-06.**
2. **Doble documento:** si se declara "No emito boleta cuando recibo un pago electrónico" y además el sistema emite boleta, se duplica el IVA ([MP · boletas](https://www.mercadopago.cl/mp/boletas-electronicas), [Res. SII 76/2021](https://www.sii.cl/normativa_legislacion/resoluciones/2021/reso76.pdf)). Mitigación: declarar "Siempre emito".
3. **IVA del software:** hay fuentes que listan el 620100 como exento, pero la Ley 21.420 gravó todos los servicios desde 2023. Si el contador concluye otra cosa (p.ej. que parte del banco de código es una licencia o cesión de derechos con otro tratamiento), cambian RN-02 y el tipo de DTE (41 exenta / 34 exenta).
4. **Exportación de servicios:** la exención solo aplica si Aduanas califica el servicio como exportación y si se usa exclusivamente en el extranjero. Si no, queda gravado con IVA ([SII · exportadores de servicios](https://www.sii.cl/destacados/exportador_servicios/)). Con Whop como MoR, el "cliente" de Ricorp es Whop: confirmar si esto es exportación a Whop y cómo se documentan las comisiones de Whop (gasto o crédito).
5. **IVA de Whop a consumidores chilenos:** si un chileno compra por Whop, el IVA de servicios remotos de la Ley 21.713 lo debería recargar Whop como proveedor extranjero ([SII · IVA servicios digitales](https://www.sii.cl/destacados/iva_digital/)). Para evitar ambigüedad, los chilenos van por MP (§4.1).
6. **Tipo de cambio:** los payouts en USD requieren registrar el tipo de cambio para la contabilidad en CLP; la empresa no está autorizada a llevar contabilidad en moneda extranjera.
7. **Protección al consumidor y retracto:** la renovación automática y la cancelación deben estar claras antes del pago (B-12).
8. **Datos personales:** RUT, giro y correo de los clientes son datos personales. Se guardan en el server con acceso restringido y no van a logs (RN-08).
9. **Régimen y PPM:** según el régimen elegido, Ricorp debe pagar PPM mensuales en el F29 ([Res. SII 157/2020](https://www.sii.cl/normativa_legislacion/resoluciones/2020/reso157.pdf)). El reporte AC-14 ayuda, pero la declaración es responsabilidad de Pedro o el contador.
10. **Dependencia de proveedores:** Whop puede cambiar sus tarifas o sus países de payout. El proveedor DTE puede caerse (la cola de reintentos lo mitiga). Lemon Squeezy queda descartado porque cierra el 31-mar-2027.

## 11. Asunciones (pendientes de validar)
1. Ricorp SpA tributará en Chile como empresa de primera categoría con ventas afectas a IVA; el régimen exacto lo define el contador (B-02).
2. Los códigos de actividad sugeridos (620100, 620200, 631100) son adecuados. Los confirma el contador o el catálogo del SII.
3. Las ventas a clientes en Chile están **afectas a IVA 19 %** (Ley 21.420) y el precio en CLP lo incluye.
4. MP Suscripciones en Chile opera solo en **CLP**; no se confirmó USD ni la aceptación de tarjetas extranjeras, por eso los extranjeros van por Whop.
5. La comisión de MP Suscripciones es similar a la de Checkout Pro; no se encontró una tarifa pública para suscripciones en Chile.
6. Para los payouts de Whop, el documento de Ricorp es una **factura de exportación electrónica (DTE 110)** a Whop, exenta si Aduanas califica el servicio. **Lo decide el contador.**
7. No se confirmó si Whop recarga IVA chileno a consumidores en Chile (por eso los chilenos van por MP).
8. Fallback si el proveedor DTE se atrasa: modelo voucher de MP solo para boletas a personas (sin factura 33). Requiere cambiar el modelo declarado en el SII.
9. El sistema gratuito del SII no ofrece una API pública para emitir automáticamente; no se encontró documentación de una.
10. Boleta a persona sin RUT: receptor genérico 66.666.666-6. Validar con el proveedor.
11. Whop permite asociar el checkout a un usuario de ricorp.cl (metadata o correo) y firma sus webhooks. Verificar en sus docs al implementar.
12. MP reintenta los cobros fallidos de una suscripción por su cuenta; el número de reintentos se verifica en sandbox.
13. Gracia de 7 días tras un cobro fallido (configurable).
14. La cancelación aplica al final del período pagado, sin reembolso prorrateado (salvo reembolso manual del admin, con NC).
15. Los documentos (PDF y XML) se conservan al menos 6 años.
16. El proveedor DTE custodia el certificado digital y los CAF; el certificado no pasa por Render ni por el repo.
17. El cambio de plan rige desde el siguiente ciclo (sin prorrateo en esta fase).
18. El nivel Implementación se vende como suscripción mensual igual que los otros. Si conviene venderlo como servicio puntual, se hace en otra spec.
19. Los precios en USD de Whop se fijan a mano en Whop y se reflejan en `LabPlan.priceUSD` (sin sincronización automática).

## Fuentes
- SII: [Requisitos sistema gratuito (FAQ)](https://www.sii.cl/preguntas_frecuentes/factura_electronica/001_003_3588.htm) · [Inscripción sistema de facturación](https://www.sii.cl/factura_electronica/factura_sii/inscp_factura_sii.htm) · [Guía de inscripción FE](https://www.sii.cl/destacados/factura_electronica/guias_ayuda/guia_inscripcion_fe.pdf) · [Requisitos de postulación (mercado)](https://www.sii.cl/factura_electronica/factura_mercado/requisitos.htm) · [Instructivo boleta electrónica](https://www.sii.cl/factura_electronica/factura_mercado/Instructivo_Emision_Boleta_Elect.pdf) · [Voucher como boleta](https://www.sii.cl/destacados/boleta_electronica_voucher/index.html) · [Res. 176/2020](https://www.sii.cl/normativa_legislacion/resoluciones/2020/reso176.pdf) · [Res. 76/2021](https://www.sii.cl/normativa_legislacion/resoluciones/2021/reso76.pdf) · [Res. 53/2025](https://www.sii.cl/normativa_legislacion/resoluciones/2025/reso53.pdf) · [Exportadores de servicios](https://www.sii.cl/destacados/exportador_servicios/) · [FAQ factura de exportación](https://www.sii.cl/preguntas_frecuentes/factura_electronica/001_003_6293.htm) · [Dictamen 1575/2017](https://www.sii.cl/normativa_legislacion/jurisprudencia_administrativa/ley_impuesto_ventas/2017/ja1575.htm) · [IVA a servicios desde 2023](https://www.sii.cl/noticias/2022/211222noti01aav.htm) · [IVA servicios digitales](https://www.sii.cl/destacados/iva_digital/) · [Circular 62/2020 Pro Pyme](https://www.sii.cl/normativa_legislacion/circulares/2020/circu62.pdf) · [Pro Pyme Transparente 2025](https://www.sii.cl/destacados/renta/2025/PaP_PP_Transparente_2025.pdf) · [Res. 157/2020](https://www.sii.cl/normativa_legislacion/resoluciones/2020/reso157.pdf) · [Inicio de actividades persona jurídica](https://www.sii.cl/material_inf/inicio_actividad_juridica.pdf) · [Códigos de actividad](https://www.sii.cl/ayudas/ayudas_por_servicios/1956-codigos-1959.html)
- ChileAtiende: [Inicio de actividades e inscripción de RUT](https://www.chileatiende.gob.cl/fichas/3208) · [Calificación de servicios como exportación](https://www.chileatiende.gob.cl/fichas/49)
- Pasarelas: [Stripe · países](https://stripe.com/global) · [MP · Suscripciones Chile](https://www.mercadopago.cl/herramientas-para-vender/suscripciones) · [MP · preapproval (docs)](https://www.mercadopago.cl/developers/es/docs/subscriptions/integration-configuration/subscription-no-associated-plan/authorized-payments) · [MP · boletas](https://www.mercadopago.cl/mp/boletas-electronicas) · [Flow · manual suscripciones](https://web.flow.cl/manual-suscripciones-flowpagos.pdf) · [Flow · transferencias](https://web.flow.cl/Guía%20de%20transferencias%20bancarias%20con%20Flow.pdf) · [Whop · fees](https://docs.whop.com/payments-and-billing/fees/fees.md) · [Whop · regional fees](https://docs.whop.com/payments-and-billing/fees/regional-fees) · [Whop · payout methods](https://docs.whop.com/manage-your-business/manage-payouts/payout-methods.md) · [Lemon Squeezy · países](https://docs.lemonsqueezy.com/help/getting-started/supported-countries) · [Paddle · pricing](https://www.paddle.com/pricing) · [Paddle · CLP](https://developer.paddle.com/changelog/2026/clp-pen-currencies)
- DTE: [OpenFactura (comparasoftware)](https://www.comparasoftware.com/openfactura) · [LibreDTE · precios](https://www.libredte.cl/faq/activacion-precios-y-terminos.pdf?full=1)
- Repo: SPEC-35 (Mercado Pago), SPEC-37 (pagos y boletas SII de WS Style), `server/src/lib/mercadopago.js`, `server/src/lib/taxDocuments.js`, `server/src/lib/receipts.js`.
