# SPEC-71 · Ricorp Lab: cobrar ya como persona natural, con dos rieles: Mercado Pago (Chile, CLP) y Whop (extranjero, USD)

> Pedido (05-dic-2026): "en ricorp ya creamos 3 modalidades de pagos, haz que eso esté funcionando, que me llegue el dinero a mí como persona natural". Corrección de Pedro el mismo día: **"que funcionen LAS DOS"**: una pasarela chilena como opción principal y visible para clientes de Chile (da credibilidad local) y Whop para el extranjero.
> Escrita en **modo no interactivo** (Pedro ausente). Las decisiones van justificadas y las dudas quedan en "Asunciones pendientes de validar". **Todo lo tributario: validar con contador.**
> **Ajusta y reemplaza en parte a SPEC-67.** La parte de SPEC-67 sobre Ricorp SpA (DTE por cobro, proveedor de facturación, webhooks y modelos `Lab*`) queda **congelada** hasta que la SpA tenga Inicio de Actividades. Esta spec es el camino corto para cobrar ahora.
> No es WS Style: PR propio que publica Pedro. No se mezcla con SPEC-70 (pagos de WS Style) ni con los cambios de SPEC-69 (portadas de trayectoria) que hoy conviven en el working tree.

## 0. Contexto

**Qué ya existe (working tree sin commitear, verificado con `git diff` el 05-dic-2026). Se mantiene tal cual:**
- `client/src/data/labPlans.ts`: 3 planes (Acceso US$19, Pro US$59, Implementación US$299). El checkout de Whop de cada uno llega por `VITE_WHOP_URL_ACCESO`, `VITE_WHOP_URL_PRO` y `VITE_WHOP_URL_IMPL`. Solo se acepta `https:`. Sin URL, el plan muestra «Próximamente» deshabilitado.
- `client/src/components/Lab.tsx`, `Lab.css` y `Lab.test.tsx`: página `/lab` en ES/EN con FAQ. El CTA abre el checkout en una pestaña nueva con `rel="noopener noreferrer"`.
- `App.tsx`, `Header.tsx` (nav «Lab»), `lib/rutas.ts` (`/lab`), `i18n.tsx` (`nav.lab`) y `scripts/paginas-spa.mjs` (copia `dist/lab/index.html`).
- Server: `server/src/lib/mercadopago.js` (SPEC-35: cliente HTTP con `fetchImpl` inyectable y verificación `x-signature`) y el patrón `PaymentEvent` idempotente. **No se usan en la fase 1**; quedan para la fase 2 (§2.6).

**Qué falta para que cobre:** (1) el riel chileno, (2) un selector Chile/extranjero en `/lab`, (3) que el build de Pages reciba las variables (hoy `.github/workflows/deploy-pages.yml` solo pasa `VITE_BASE` y `VITE_API_URL`), (4) textos que digan quién cobra y qué comprobante recibe el cliente, y (5) crear los planes en Mercado Pago y en Whop.

**Quién cobra:** **Pedro Luis Rico Barajas, persona natural**, con boletas de honorarios electrónicas (BHE) autorizadas (última Nº 14 del 29-12-2025). **No cobra Ricorp SpA**: sin Inicio de Actividades, código 68 pendiente, término de giro en Mi SII.

## 1. Historia
Como **Pedro (persona natural)** quiero **que los 3 planes de Ricorp Lab cobren de verdad desde ricorp.cl/lab, en pesos con un medio de pago chileno conocido para mis clientes de Chile y en dólares con Whop para los del extranjero, y que el dinero de los dos llegue a mí**, para **empezar a tener ingresos recurrentes ya, con credibilidad local, sin esperar a que Ricorp SpA esté habilitada**.
Como **cliente de Chile** quiero **pagar en pesos con Mercado Pago (tarjeta de crédito, Redcompra o saldo), recibir mi comprobante y cancelar cuando quiera**.
Como **cliente del extranjero** quiero **pagar en dólares con tarjeta internacional**.

## 2. Decisiones (con justificación)

### 2.1 Riel chileno → **Mercado Pago, Planes de suscripción, en la cuenta personal de Pedro**
| Criterio | **Mercado Pago Suscripciones** | Flow (suscripciones) | Fintoc (pagos recurrentes) | Reveniu |
|---|---|---|---|---|
| (1) ¿Acepta **persona natural** como comercio? | Sí: la cuenta MP personal se habilita como **cuenta de vendedor** desde el panel. Es el requisito que pide MP para los planes ([MP Chile · Planes de suscripción](https://www.mercadopago.cl/developers/es/docs/subscription-plans/overview)) | **No confirmado** en fuentes oficiales; la incorporación está pensada para empresas. Consultar a soporte@flow.cl | Orientado a empresas (cobro por PAC o débito); ya se evalúa para WS Style en SPEC-70 | Orientado a empresas, instituciones y medios ([Chócale 2022](https://chocale.cl/2022/08/reveniu-fintech-cobros-recurrentes-membresias-suscripciones/)); persona natural sin confirmar |
| (2) Cobro **recurrente mensual** | Sí: frecuencia mensual, día de cobro y duración ilimitada | Sí: planes en el dashboard y API REST ([Flow · manual de suscripciones](https://web.flow.cl/manual-suscripciones-flowpagos.pdf)) | Sí (débito o PAC) | Sí (links de cobro recurrente) |
| (3) **Tarjetas extranjeras** | **No confirmado.** La regla del Banco Central apunta a que los adquirentes locales procesen tarjetas emitidas en Chile → se asume que **no** (asunción 5) | No confirmado | No (cuentas bancarias chilenas) | Fuente 2022: "todas las tarjetas bancarias de Chile" |
| (4) **Medios chilenos** | Visa, Mastercard, Amex, Diners, **Redcompra** y saldo MP ([MP Chile · suscripciones](https://www.mercadopago.cl/herramientas-para-vender/suscripciones)). **Sin Webpay** | **Webpay** y otros | Transferencia o débito bancario | Webpay (Transbank) |
| (5) **API y sandbox** | Sí: `/preapproval_plan` y `/preapproval`, credenciales `TEST-`. **Ya integrado en el repo** (SPEC-35) | Sí (sandbox y producción) | Sí | Sin confirmar |
| Comisión Chile | **3,19 % + IVA** (dinero al instante) o **2,89 % + IVA** (a 10 días), todos los medios ([MP Chile](https://www.mercadopago.cl/herramientas-para-vender/suscripciones)) | Tarjetas: no publicada en fuente oficial | Por contrato | 2022: 3 % + procesador (Starter) |
| ¿Cobra **sin código**? | **Sí**: cada plan tiene un **link para compartir** | Sí (links de pago) | No | Sí |

**Decisión: Mercado Pago Planes de suscripción (riel "Chile · CLP").** Es la única opción que cumple **a la vez** con persona natural confirmada, recurrencia mensual, link sin código, API con sandbox y una integración ya probada en el repo. Además es la marca de pagos más reconocida por el comprador chileno, que es justo la credibilidad que pide Pedro. **Contra:** no ofrece Webpay; lo compensan Redcompra (débito) y saldo MP. **Flow** queda como plan B si Pedro exige Webpay y Flow confirma que acepta persona natural (asunción 6).

### 2.2 Riel extranjero → **Whop (USD), como ya está en el código**
Whop es Merchant of Record: cobra con tarjeta internacional, se encarga de los impuestos del país del comprador y paga a Pedro. Comisiones: tarjeta 2,9 % + US$0,30 y conversión 0,5 % ([Whop · fees](https://docs.whop.com/payments-and-billing/fees/fees.md), [regional fees](https://docs.whop.com/payments-and-billing/fees/regional-fees)). Payout a cuenta bancaria, billetera o cripto en más de 170 países, **a nombre del titular verificado** y en hasta 5 días hábiles ([Whop · payout methods](https://docs.whop.com/manage-your-business/manage-payouts/payout-methods.md)). **La documentación no confirma el retiro a un banco chileno**; Pedro lo confirma en el modal *Withdraw* (B-04).

### 2.3 Cómo elige el cliente → **selector de origen sobre la grilla**
- Un control segmentado arriba de las 3 tarjetas: **«Pago desde Chile (CLP)» · «Desde el extranjero (USD)»** (EN: «Paying from Chile (CLP)» · «Paying from abroad (USD)»).
- **Valor inicial:** Chile si la zona horaria del navegador es `America/Santiago` o `America/Punta_Arenas` o el idioma es `es-CL`; si no, extranjero. Si falla la detección: **Chile** (opción principal).
- Según el origen, cada tarjeta muestra **precio y moneda** de ese riel y su CTA abre **su** checkout:
  - Chile → precio en CLP (p. ej. «$17.990 /mes») y debajo «≈ US$19» como referencia; CTA «Suscribirme con Mercado Pago» → link del plan de MP.
  - Extranjero → «US$19 /mo»; CTA «Subscribe with Whop» (ES: «Suscribirme con Whop») → link de Whop.
- La elección no se guarda entre visitas (asunción 9).
- Cada riel es independiente: si falta la URL de un plan en un riel, **solo ese botón** queda en «Próximamente».
- Bajo el selector, una línea que dice qué tarjetas acepta cada riel: «¿Tienes tarjeta extranjera? Elige "Desde el extranjero"».

### 2.4 Precios CLP → **fijos y redondeados, no una conversión en vivo**
MP Planes de suscripción cobra en CLP un monto fijo. El USD de la tarjeta chilena es **solo referencia**. Precios propuestos (≈ $950 por dólar, terminados en 990): **Acceso $17.990**, **Pro $55.990**, **Implementación $284.990** al mes (asunción 3, **B-01**). Viven en `labPlans.ts` como `priceCLP` y **deben coincidir** con el monto del plan en MP (RN-03). Si el dólar se mueve mucho, Pedro reajusta los dos lugares.

### 2.5 Respaldo tributario de Pedro (persona natural) — **validar todo con contador**
| Riel | Quién le compra a Pedro | Documento propuesto | Retención |
|---|---|---|---|
| **MP (Chile)** | **Cada cliente chileno** (Pedro es el vendedor; MP solo procesa el pago) | **1 BHE por cada cobro mensual aprobado**, emitida en sii.cl dentro del mes (plazo legal: al pagarse y hasta 90 días después). Con RUT si el cliente lo da; si no, en modalidad **"sin datos del receptor"** ([SII · guía BHE sin datos del receptor](https://www.sii.cl/servicios_online/guia_bhe_sin_datos_del_receptor.pdf)). El SII la envía por correo si se informa el email | Si el receptor es empresa (agente retenedor), **retiene ella**. Si es persona, **"retención por el contribuyente"**: Pedro paga la tasa del año (**15,25 % en 2026; 16 % en 2027**) como PPM en su F29 |
| **Whop (extranjero)** | **Whop** (MoR). Pedro no le vende al cliente final | **1 BHE por cada retiro**, a "Whop, Inc." con el RUT genérico de extranjero **44.444.446-0** ([SII · BHE a extranjeros](https://www.sii.cl/preguntas_frecuentes/boleta_honorario_electr/001_120_3748.htm)). Monto en CLP al dólar observado del día del retiro (asunción 13) | Por el contribuyente (Whop no retiene en Chile), PPM en el F29 |

- **IVA:** se asume que los ingresos de Pedro por honorarios (segunda categoría) siguen exentos de IVA tras la Ley 21.420 (asunción 14).
- **Riesgo principal (B-07):** si el contador concluye que el acceso por suscripción a un banco de código (Acceso y Pro) **no es un servicio profesional** sino una venta o licencia comercial (primera categoría con IVA), la BHE no ampara esos planes y habría que dar Inicio de Actividades en primera categoría. Implementación (horas de ayuda) sí calza como honorarios.
- **Volumen manual:** el riel MP genera 1 BHE por cobro y por cliente. Con hasta ~20 suscriptores chilenos al mes es manejable a mano. Sobre eso se justifica la fase 2 (§2.6) o la SpA (SPEC-67).
- Pedro guarda, por mes, los reportes de MP y Whop, los comprobantes bancarios y los folios de BHE (fuera del repo).

### 2.6 Backend → **fase 1 sin backend. Fase 2 (otra spec) con webhooks sobre Express**
- **Fase 1 (esta spec):** solo links. El plan de MP genera su link para compartir (`https://www.mercadopago.cl/subscriptions/checkout?preapproval_plan_id=…`) y Whop genera el suyo. Las 6 URLs llegan por variables `VITE_*`. Es lo más rápido y con menos riesgo: no hay secretos, ni webhooks, ni base de datos nueva.
- **Cómo se entrega el acceso en fase 1:** en Whop, automático (apps de la whop). En MP, **a mano**: MP avisa a Pedro por correo de cada suscripción nueva y de cada cobro, y Pedro envía la invitación al banco de proyectos o a la comunidad en menos de 24 h hábiles (asunción 10). El checkout de MP pide el correo del pagador.
- **Fase 2 (se abre si hay más de ~20 suscriptores MP o se quiere el acceso automático):** `POST /api/lab/webhooks/mp` en el Express existente, reutilizando `createMercadoPagoClient` y `verifySignature` de `server/src/lib/mercadopago.js` y el patrón `PaymentEvent` (índice único, idempotencia). Tópicos `subscription_preapproval` y `subscription_authorized_payment`. Fuente de verdad: `GET /preapproval/{id}` y `GET /authorized_payments/{id}`, nunca el cuerpo del webhook (SPEC-35 RN-07). Al aprobarse un cobro: correo de bienvenida con el acceso y un recordatorio a Pedro "emitir BHE". Variables solo del server: `LAB_MP_ACCESS_TOKEN` y `LAB_MP_WEBHOOK_SECRET` (`sync:false` en `render.yaml`). **No se implementa aquí.**

### 2.7 Cómo llegan las URLs al build
- **Variables (6):** `VITE_MP_URL_ACCESO`, `VITE_MP_URL_PRO`, `VITE_MP_URL_IMPL` (nuevas) y `VITE_WHOP_URL_ACCESO`, `VITE_WHOP_URL_PRO`, `VITE_WHOP_URL_IMPL` (ya existen en el código). Son **links públicos por diseño**: van como **variables** de repositorio, no como secretos.
- **Local:** en `client/.env.local` (ya existe y no se versiona) van las 6 líneas, y luego `npm run dev` en :5173. Para probar sin links reales sirven URLs `https://` de prueba.
- **GitHub Pages:** (1) **cambio de código**: `deploy-pages.yml` agrega las 6 entradas `VITE_…: ${{ vars.VITE_… }}` en el `env:` del build, junto a `VITE_API_URL`. Toca `.github/` (CODEOWNERS), así que lo mergea Pedro. (2) **prerrequisito de Pedro**: crear las 6 variables en *Settings → Secrets and variables → Actions → Variables* o con `gh variable set VITE_MP_URL_PRO -R bruser33/ricorp-personal-page --body "https://…"`. **`gh variable set` está bloqueado por `safety-guard.sh`:** lo hace Pedro, o Claude solo si Pedro crea `touch .claude/queue/.prod-ok` (y `rm` al terminar).
- Una variable ausente o inválida deja ese botón en «Próximamente». El sitio nunca se rompe.

## 3. Alcance
**Incluye**
1. `labPlans.ts`: agregar `priceCLP` y `mpCheckoutUrl` (desde `VITE_MP_URL_*`, misma validación `https:`), **sin quitar** nada de Whop.
2. `Lab.tsx` y `Lab.css`: selector de origen (§2.3), precio y CTA según el riel, y textos ES/EN nuevos (nota, FAQ).
3. `deploy-pages.yml`: las 6 variables.
4. Tests vitest (planes, selector y textos) y verificación con Playwright en :5173.
5. En `specs/67-…`, solo una línea arriba: "Partes de Ricorp SpA congeladas; el cobro actual está en SPEC-71".

**No incluye**
- Backend, webhooks, modelos o API (fase 2, §2.6). No se usan secretos.
- Flow, Fintoc ni Reveniu (Flow es el plan B, asunción 6).
- Gating de contenido en ricorp.cl. DTE de Ricorp SpA (SPEC-67).
- Emitir BHE, declarar el F29 o crear cuentas o planes en MP y Whop (lo hace Pedro, §7).
- WS Style y SPEC-70.

## 4. Reglas de negocio
- **RN-01** El dinero de ambos rieles llega a **Pedro Luis Rico Barajas, persona natural**: cuenta MP personal (vendedor) y cuenta Whop personal verificada. Nunca a Ricorp SpA mientras no tenga Inicio de Actividades.
- **RN-02** Cada plan es una **suscripción mensual** con renovación automática, sin permanencia y sin prueba gratis. Se cancela en cualquier momento y el acceso sigue hasta el fin del período pagado (MP: desde "Suscripciones" en la cuenta o app de MP del pagador; Whop: desde su cuenta de Whop).
- **RN-03** Los precios que muestra `/lab` (CLP y USD) deben ser **iguales** a los de los planes en MP y en Whop. Si cambia uno, cambia el otro el mismo día.
- **RN-04** Sin URL `https:` válida → «Próximamente» deshabilitado, por riel y por plan. Nunca un link roto.
- **RN-05** Chile es la **opción principal**: va primero en el selector, es el valor por defecto ante la duda y su CTA nombra a Mercado Pago.
- **RN-06** Los textos dicen quién cobra: en Chile, **"Pedro Rico (ricorp.cl)" mediante Mercado Pago**, con boleta de honorarios electrónica; en el extranjero, **Whop** como procesador y vendedor registrado, con su recibo. Nunca "Ricorp SpA" ni "factura".
- **RN-07** El bundle no contiene secretos. Las únicas URLs de pago son las 6 de checkout.
- **RN-08** Reembolsos: los decide Pedro y los ejecuta desde el panel de MP o de Whop. Política publicada: sin reembolso del mes en curso, salvo error de cobro (asunción 11). Si reembolsa un cobro de MP ya documentado, anula o ajusta la BHE según le indique el contador.

## 5. Flujo principal
**Chile (CLP, Mercado Pago)**
1. El visitante entra a `/lab` y el selector aparece en «Pago desde Chile (CLP)». Ve 3 tarjetas con precio en CLP y «≈ US$» de referencia.
2. Pulsa «Suscribirme con Mercado Pago» y se abre en una pestaña nueva el checkout del plan de MP. Inicia sesión en MP (o paga como invitado si MP lo permite) y autoriza el cargo mensual.
3. MP cobra y envía su comprobante al cliente y el aviso a Pedro. Pedro **entrega el acceso** (invitación) y **emite la BHE** del cobro.
4. Cada mes MP cobra solo. Pedro emite una BHE por cada cobro aprobado. Si un cobro falla, MP reintenta según su política y Pedro retira el acceso si la suscripción queda cancelada.

**Extranjero (USD, Whop)**
1. Cambia el selector a «Desde el extranjero (USD)» (o ya viene así por su zona horaria) y ve los precios en USD.
2. Pulsa «Subscribe with Whop» → checkout de Whop → acceso automático y recibo de Whop.
3. Pedro retira el saldo de Whop a su cuenta y emite **1 BHE por retiro**.

## 6. Casos borde
- **Chileno con tarjeta extranjera** (o extranjero en Chile) → la línea bajo el selector lo manda a «Desde el extranjero».
- **Extranjero que elige Chile** → MP probablemente rechaza la tarjeta; ve el error de MP y puede volver y elegir USD.
- **Solo un riel configurado** → el otro riel muestra «Próximamente» en sus 3 botones; el selector sigue visible.
- **Variable vacía, con espacios o con otro esquema** → «Próximamente» (validación ya existente, extendida a MP).
- **El cliente chileno pide factura** (empresa) → la FAQ dice que el comprobante es una boleta de honorarios electrónica (la empresa le retiene) y que para otra cosa escriba a `/contacto`.
- **Pedro no alcanza a dar acceso a tiempo** → la FAQ promete acceso en hasta 1 día hábil para pagos con MP (asunción 10).
- **Sin JavaScript o con bloqueador de pop-ups** → los CTA son `<a target="_blank">` normales; si el navegador los abre en la misma pestaña, también funcionan.

## 7. Lo que debe hacer Pedro (paso a paso)
**Mercado Pago (cuenta personal)**
1. En mercadopago.cl, con su cuenta personal: dejar la **identidad validada** y activar la **cuenta de vendedor** si MP lo pide para "Planes de suscripción".
2. En el menú *Tu negocio → Planes de suscripción → Crear plan*, crear **3 planes**: «Ricorp Lab · Acceso» $17.990/mes, «Ricorp Lab · Pro» $55.990/mes y «Ricorp Lab · Implementación» $284.990/mes (o los precios que decida, B-01). Frecuencia **mensual**, duración **ilimitada**, **sin prueba gratis** ([MP · crear plan](https://www.mercadopago.cl/developers/es/docs/subscription-plans/create-subscription-plan)). Ojo: el nombre del plan, el nombre de la tienda y el correo se muestran al suscriptor; usar "Ricorp Lab" como nombre de tienda (asunción 8).
3. Elegir el plazo del dinero (al instante 3,19 % + IVA, o a 10 días 2,89 % + IVA) y dejar configurado el retiro a su cuenta bancaria personal.
4. En cada plan, **Compartir → copiar link**. Son las 3 URLs `VITE_MP_URL_*`.

**Whop (cuenta personal)**
5. Verificar la identidad (KYC) a nombre de **Pedro persona natural** (no Ricorp SpA). En *Balances → Withdraw*, confirmar que se puede retirar a una **cuenta bancaria chilena a su nombre** y agregarla (B-04).
6. Crear **3 planes de pago recurrente mensual**: US$19, US$59 y US$299, sin prueba gratis ([Whop · create checkout link](https://docs.whop.com/manage-your-business/payment-processing/create-checkout-link)). Asignarles el contenido o la comunidad que entrega cada uno y copiar las 3 URLs `VITE_WHOP_URL_*`.

**GitHub y prueba**
7. Crear las 6 variables de repositorio (web o `gh variable set`). Si quiere que lo haga Claude: `touch .claude/queue/.prod-ok`, y borrarlo después.
8. Pegar las mismas 6 líneas en `client/.env.local` (o pasárselas a Claude).
9. Revisar y **mergear el PR de SPEC-71** (toca `.github/`, así que el merge es de Pedro). Comprobar que Pages quede verde y que `ricorp.cl/lab` muestre los dos rieles.
10. **Prueba real:** suscribirse a Acceso con su propia tarjeta chilena por MP y por Whop, comprobar el cobro, el comprobante y el aviso, y cancelar o reembolsar.

**Tributario (con contador)**
11. Validar las asunciones 12 a 16 (B-07).
12. Cada mes: una BHE por cada cobro de MP y una por cada retiro de Whop, y pagar la retención en el F29.

**Lo que puede hacer Claude:** el código (selector, precios, CTA y textos), el cambio en `deploy-pages.yml`, los tests, la verificación en :5173 con URLs de prueba o reales, la rama y el PR (sin merge), las variables solo con `.prod-ok`, y revisar con Playwright que los checkouts reales abran con el precio correcto (solo mirar, sin pagar). **No puede:** hacer el KYC, ingresar datos bancarios, crear planes en MP o Whop con la sesión de Pedro sin su permiso explícito, emitir BHE ni mergear.

## 8. Criterios de aceptación
> Gate: `cd client && npx tsc -b --noEmit && npx vitest run && npm run lint && npm run build`, y `cd server && npm test` sin cambios en el server.

- **AC-01** Con las 6 variables puestas (URLs `https://` distintas) y el origen en **Chile**, los 3 CTA son `<a>` con el `href` exacto de `VITE_MP_URL_<PLAN>`, `target="_blank"` y `rel` con `noopener`, y dicen «Suscribirme con Mercado Pago». Con el origen en **extranjero**, apuntan a `VITE_WHOP_URL_<PLAN>` (vitest). En Playwright en :5173 `/lab`, el clic en cada uno de los 6 CTA abre **una pestaña nueva** con la URL del plan y riel correctos.
- **AC-02** Las variables de un riel faltan, están vacías o no son `https:` → los 3 botones de ese riel son `<button disabled>` «Próximamente» / «Coming soon» sin `href`, y el otro riel sigue activo (vitest para ambos casos).
- **AC-03** En **Chile** cada tarjeta muestra el precio CLP de `labPlans.ts` con formato chileno (`$17.990`, `$55.990`, `$284.990`) y «/mes», más «≈ US$19/59/299» como referencia. En **extranjero** muestra `US$19`, `US$59` y `US$299` (vitest; Playwright cambiando el selector).
- **AC-04** **Selector:** el valor inicial es Chile con zona horaria `America/Santiago` y extranjero con `Europe/Madrid` (vitest con `Intl` simulado). Chile aparece primero. Es accesible: un `radiogroup` o dos botones con `aria-pressed`, operable con teclado y con etiqueta en ES y EN.
- **AC-05** **Textos ES/EN.** Chile: la nota dice que cobra Pedro Rico (ricorp.cl) mediante Mercado Pago, que se acepta tarjeta de crédito, Redcompra o saldo MP, que se recibe boleta de honorarios electrónica y que el acceso llega en hasta 1 día hábil. Extranjero: dice que paga con tarjeta internacional en Whop, en USD, y que el recibo lo envía Whop. La FAQ explica cómo cancelar en cada riel. Ningún texto contiene "Ricorp SpA" ni "factura" salvo para decir que no se emite (vitest con regex sobre el HTML renderizado en los dos idiomas y los dos orígenes).
- **AC-06** `deploy-pages.yml` pasa las 6 variables desde `vars.*` al build (revisión del diff). Un build local con las variables exportadas deja las 6 URLs en `client/dist/assets/*.js`.
- **AC-07** Sin secretos en el bundle: `grep -rEi "apik_|whop_api|webhook_secret|APP_USR-|TEST-[0-9]|access_token" client/dist` no encuentra nada, y las únicas URLs de `mercadopago.cl` y `whop.com` en `dist` son las 6 configuradas.
- **AC-08** `/lab` a 390 px y 1440 px, en los dos orígenes: selector y 3 tarjetas sin scroll horizontal y CTA visibles, aunque el precio CLP más largo (`$284.990`) quepa (capturas de Playwright). El nav «Lab» lleva a `/lab` y una recarga directa en `/lab` (`vite preview`) sirve la página.
- **AC-09** El código de Whop existente sigue igual: los 4 tests actuales de `Lab.test.tsx` pasan con solo los ajustes que exija el selector (el origen extranjero reproduce el comportamiento previo).
- **AC-10** El PR contiene solo archivos de Lab y SPEC-71 (`Lab.*`, `labPlans.ts`, `App.tsx`, `Header.tsx`, `rutas.ts`, `i18n.tsx`, `paginas-spa.mjs`, `deploy-pages.yml`, `specs/71-*` y la línea en `specs/67-*`). **No** incluye cambios de SPEC-69 (trayectoria, figma-frames, News, assets.test) ni de SPEC-70.
- **AC-11 ⛔ BLOQUEADO (B-02, B-05)** En producción, `ricorp.cl/lab` muestra los 6 CTA activos y cada uno abre el checkout real con el monto correcto (MP en CLP, Whop en USD). Playwright solo mira, sin pagar.
- **AC-12 ⛔ BLOQUEADO (B-02, B-03)** Suscripción real de Pedro por MP: el cobro aprobado aparece en su cuenta MP personal, llega el aviso por correo y la suscripción se cancela desde MP.
- **AC-13 ⛔ BLOQUEADO (B-04)** Suscripción real por Whop y un retiro de prueba que llega a la cuenta bancaria personal de Pedro.
- **AC-14 ⛔ BLOQUEADO (B-07)** El contador confirma el respaldo tributario (§2.5) y Pedro emite la primera BHE de cada riel.

## 9. Bloqueos (insumos de Pedro)
| # | Insumo | Bloquea |
|---|---|---|
| **B-01** | **Precios CLP finales** de los 3 planes (propuesta: $17.990, $55.990 y $284.990) | `labPlans.ts`, planes MP |
| **B-02** | **3 Planes de suscripción en MP** (cuenta personal de vendedor) y sus links | AC-11, AC-12 |
| B-03 | Retiro configurado de MP a la cuenta bancaria personal | AC-12 |
| **B-04** | **Whop** con KYC de persona natural, los 3 planes y el retiro a un banco chileno confirmado en *Withdraw* | AC-11, AC-13 |
| **B-05** | Las 6 **variables de repo** `VITE_*` creadas (Pedro, o Claude con `.prod-ok`) y el PR mergeado por Pedro | AC-11 |
| B-06 | Qué recibe cada plan y cómo se entrega a los clientes de MP (repo privado, Discord, carpeta) | Entrega de acceso |
| **B-07** | **Contador:** si Acceso y Pro califican como honorarios, BHE por cobro (MP) y por retiro (Whop), retención, tipo de cambio e IVA | AC-14 |
| B-08 | Visto bueno de los textos mínimos: renovación automática, cancelación y reembolsos (Ley del Consumidor) | Publicar |

## 10. Riesgos
1. **Calificación del ingreso (el mayor):** la suscripción a un banco de código podría no ser renta de segunda categoría (B-07).
2. **Carga manual en MP:** una BHE y una entrega de acceso por cada cobro. Si crece, fase 2 (webhooks y recordatorios) o la SpA (SPEC-67).
3. **Sin Webpay:** algunos compradores chilenos prefieren Webpay. Mitigan Redcompra y saldo MP; Flow es el plan B.
4. **Marca "Ricorp" con cobro personal:** los textos aclaran que cobra Pedro Rico (RN-06) para no inducir a error al consumidor.
5. **Tipo de cambio:** precios CLP fijos contra USD de referencia; ingresos de Whop en USD con BHE en CLP.
6. **Dependencia de proveedores:** MP o Whop pueden cambiar comisiones o políticas.

## 11. Asunciones pendientes de validar
1. El cobrador de ambos rieles es Pedro Luis Rico Barajas, persona natural, con BHE vigentes. Ricorp SpA no cobra hasta su Inicio de Actividades.
2. Hay dos rieles: **MP (Chile, CLP) como principal y visible** y **Whop (extranjero, USD)**. Cliente elige con un selector de origen, cuyo valor inicial sale de la zona horaria o el idioma y, ante la duda, es Chile.
3. Precios CLP fijos: $17.990, $55.990 y $284.990 al mes, con el USD solo como referencia.
4. Los planes son mensuales, sin prueba gratis, sin permanencia y con renovación automática.
5. MP Suscripciones no acepta tarjetas emitidas fuera de Chile; los extranjeros van por Whop.
6. Flow solo se usa si Pedro exige Webpay y Flow confirma que acepta persona natural (plan B, no en esta spec).
7. Fase 1 sin backend: solo links. Los webhooks de MP sobre Express quedan para la fase 2.
8. En MP el nombre de tienda visible es "Ricorp Lab" y el correo de contacto es el personal de Pedro.
9. La elección de origen no se recuerda entre visitas.
10. El acceso de los clientes de MP lo entrega Pedro a mano, en hasta 1 día hábil. Los de Whop lo reciben automático.
11. Política de reembolso: sin reembolso del mes en curso salvo error de cobro. Pedro reembolsa desde el panel de cada riel.
12. MP: **1 BHE por cada cobro mensual aprobado**, con RUT del cliente si lo da o "sin datos del receptor"; si el cliente es empresa, ella retiene.
13. Whop: **1 BHE por cada retiro**, a Whop con RUT 44.444.446-0, en CLP al dólar observado del día del retiro.
14. Los ingresos por honorarios de Pedro están exentos de IVA.
15. Los 3 planes (incluidos Acceso y Pro) califican como renta de segunda categoría.
16. Retención 15,25 % (2026): la paga Pedro como PPM en el F29 cuando el pagador no retiene.
17. Los textos públicos nombran a "Pedro Rico (ricorp.cl)". El RUT de Pedro no se publica en el sitio.
18. Las 6 URLs de checkout son públicas y van como **variables** de repo, no como secretos.

## Decisiones confirmadas
Ninguna confirmada por Pedro todavía (modo no interactivo), salvo lo que pidió explícitamente: **cobrar como persona natural** y **que funcionen los dos rieles** (pasarela chilena como principal y Whop para el extranjero, sin quitar el código de Whop). El resto queda en "Asunciones pendientes de validar".

## Fuentes
- Mercado Pago Chile: [Suscripciones (comisiones y medios)](https://www.mercadopago.cl/herramientas-para-vender/suscripciones) · [Planes de suscripción (sin código, cuenta de vendedor)](https://www.mercadopago.cl/developers/es/docs/subscription-plans/overview) · [Crear plan](https://www.mercadopago.cl/developers/es/docs/subscription-plans/create-subscription-plan) · [Preapproval (API)](https://www.mercadopago.cl/developers/es/docs/subscriptions/integration-configuration/subscription-no-associated-plan/authorized-payments)
- Flow: [Manual de suscripciones](https://web.flow.cl/manual-suscripciones-flowpagos.pdf) · [Cargo automático (FAQ)](https://web.flow.cl/en-cl/preguntas-frecuentes/cargo-automatico/)
- Reveniu: [Chócale 2022](https://chocale.cl/2022/08/reveniu-fintech-cobros-recurrentes-membresias-suscripciones/) (fuente secundaria, posiblemente desactualizada)
- Tarjetas extranjeras: [Carey · restricción del Banco Central al procesamiento](https://carey.cl/wp-content/themes/careybones/inc/dompdf/news-alert-generador.php?id=37409) · [Transbank · tarifas tarjetas extranjeras](https://publico.transbank.cl/documents/20129/36709/Tarifas+Compras+con+Tarjetas+Emitidas+en+el+Extranjero.pdf/d2896623-fdd7-1b4b-cb35-c136721d7a81)
- Whop: [Payout methods](https://docs.whop.com/manage-your-business/manage-payouts/payout-methods.md) · [Fees](https://docs.whop.com/payments-and-billing/fees/fees.md) · [Regional fees](https://docs.whop.com/payments-and-billing/fees/regional-fees) · [Create checkout link](https://docs.whop.com/manage-your-business/payment-processing/create-checkout-link)
- SII: [BHE a clientes extranjeros (RUT 44.444.446-0)](https://www.sii.cl/preguntas_frecuentes/boleta_honorario_electr/001_120_3748.htm) · [Guía BHE sin datos del receptor](https://www.sii.cl/servicios_online/guia_bhe_sin_datos_del_receptor.pdf) · [Guía BHE con datos del receptor](https://www.sii.cl/servicios_online/guia_bhe_con_datos_del_receptor.pdf)
- Repo: SPEC-67 (partes congeladas), SPEC-35 (`server/src/lib/mercadopago.js`, `PaymentEvent`), `client/src/data/labPlans.ts`, `client/src/components/Lab.tsx`, `.github/workflows/deploy-pages.yml`.
