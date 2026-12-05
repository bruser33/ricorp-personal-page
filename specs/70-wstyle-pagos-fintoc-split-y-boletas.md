# SPEC-70 — WS Style: pagos en línea con Fintoc Split (90 % barbería · 10 % plataforma) y boletas por fases

> Pedido de Pedro (05-12-2026). WS Style cobra en la web y **cada pago se reparte solo**:
> - **90 %** a la empresa de la barbería;
> - **10 %** a la plataforma, que hoy es Pedro como persona natural y mañana podría ser Ricorp SpA.
>
> **Pasarela: Fintoc Split Payments.** Reemplaza al marketplace de Mercado Pago que se había evaluado.
> **Boletas por fases:**
> - **Fase 1** (se implementa ahora) = camino A: no se emite ninguna boleta por API. El panel arma la lista **"Boletas por emitir"**.
> - **Fase 2** (solo diseño) = camino B: emisión automática por API con un proveedor DTE.
>
> Reutiliza el dominio de **SPEC-35** (pago separado de la cita: retención, webhook, conciliación, reembolso) y de **SPEC-37** (Pagos, Rendición, `TaxDocumentProvider`). Convive con **SPEC-56** (seña por transferencia), **SPEC-60** (gift cards) y **SPEC-38** (tarifa de servicio).
> Modo no interactivo: lo que no está confirmado está en "Asunciones pendientes de validar" y lo que depende de terceros está en "Bloqueos".

## Lo verificado en la documentación de Fintoc (05-12-2026)
Fuentes:
- [Accept split payments](https://docs.fintoc.com/guides/payments/accept-a-payment/accept-split-payments.md)
- [Accept a payment](https://docs.fintoc.com/guides/payments/accept-a-payment.md)
- [Fintoc fees](https://docs.fintoc.com/guides/payments/fintoc-fees.md)
- [Validar firmas de webhooks](https://docs.fintoc.com/guides/resources/webhooks-walkthrough/webhooks-validating.md)
- [Crear reembolso](https://docs.fintoc.com/api/payments-api/refunds/refunds-create.md)
- [Disputas](https://docs.fintoc.com/guides/home/dashboard/disputes.md)
- [Crear Checkout Session](https://docs.fintoc.com/api/payments-api/checkout-sessions/checkout-sessions-create.md)

**Checkout Session con split**
- Se crea con `POST /v2/checkout_sessions`. Campos: `amount` (CLP entero), `currency: 'CLP'`, `success_url`, `cancel_url`, `customer_email`, `metadata`, `expires_at` y `split`.
- `expires_at` debe quedar **al menos 10 minutos en el futuro**. Si se omite, la sesión dura 24 h.
- Se redirige al `redirect_url` con la página completa. El checkout de Fintoc **no se puede cargar en un iframe**.

**Reglas del `split`**
- Lleva de 1 a 10 entradas `{ entity_id, type: 'flat'|'percentage', amount, charge_processing_fee?, metadata? }`, todas del mismo tipo y sin `entity_id` repetido.
- Las entradas deben **sumar exactamente** el `amount`. Si la organización se queda con una parte, su **Entity raíz** (`GET /v2/entities?is_root=true`) va como una entrada más.
- Con `percentage`, Fintoc calcula `floor(total × bps / 10000)` y el resto del redondeo va a la primera entrada que paga la comisión.
- Cada `amount` debe ser mayor que 0.

**Errores de validación:** `entity_not_operational`, `split_sum_mismatch`, `duplicate_entity_in_split`, `mixed_split_types`, `invalid_positive_integer`, `missing_charge_processing_fee` y `charge_processing_fee_not_allowed`.

**Producción:** en `live`, la organización debe tener **split habilitado por Fintoc**. Si no lo tiene, responde `400 split_not_available`. En `test` ese chequeo se omite.

**Receptores**
- Cada receptor es una **Entity** (`POST /v2/entities` con `country_code: 'CL'`, `holder_name` y `holder_id` = RUT sin formato).
- La Entity pasa por un **onboarding** `type: 'settlement_recipient'`, que declara la `settlement_account` (`institution_id`, `account_number`, `account_type`: `checking_account` o `sight_account`).
  - **Persona natural:** basta la cuenta.
  - **Empresa:** además, `activities_start_date` y un representante legal.
- Al enviar el onboarding en `live`, Fintoc valida la cuenta con un **micro-depósito de $1** (la cuenta debe estar activa y ser del mismo RUT). La revisión toma **1 a 2 días hábiles**.
- Solo cuando `capabilities.settlement_recipient.status = operational` la Entity puede recibir splits.
- Eventos del onboarding: `entity.onboarding.approved` y `entity.onboarding.rejected`.
- Cada Entity tiene **una sola** cuenta de abono. Para cambiarla se hace un onboarding nuevo, y mientras se revisa sigue vigente la anterior.

**Abonos**
- Cada parte se abona **en la cuenta bancaria del receptor según el ciclo de liquidación de la organización**. Fintoc agrupa todo lo del ciclo en **una transferencia por receptor**.
- Los eventos `payout.*` existen solo en `live`.

**Comisión de Fintoc**
- Se calcula por recurso (pago o reembolso) y se le suma el IVA del 19 %.
- **Con descuento automático:** al menos una entrada debe llevar `charge_processing_fee: true`, y la comisión sale de esa parte.
- **Sin descuento automático:** ninguna entrada puede llevarlo, y Fintoc factura la comisión a la organización a fin de mes.
- La configuración la define Fintoc para toda la organización, igual en `test` y en `live`.
- Las tarifas dependen del plan y no son públicas.

**Webhooks y confirmación del pago**
- Eventos: `checkout_session.finished`, `checkout_session.expired`, `payment_intent.succeeded` y `payment_intent.failed`. Traen `split_applied` con el `calculated_amount` de cada receptor.
- **Se marca pagado solo si** `payment_intent.status = succeeded`. Un `finished` puede llegar con el pago en `requires_action`, por ejemplo cuando una transferencia de empresa requiere dos firmas.
- Firma: header `Fintoc-Signature: t=<ts>,v1=<hmac>`, HMAC-SHA256 del cuerpo crudo y del timestamp con el secreto del endpoint. El SDK de Node `fintoc` trae `WebhookSignature.verifyHeader`.

**Reembolsos (`POST /v1/refunds`)**
- Con `resource_type: 'payment_intent'`. Los pagos con split admiten **solo reembolso total**, y cada receptor devuelve su parte original.
- Quienes pagan la comisión de procesamiento pagan también la del reembolso.
- Si un receptor no tiene saldo, el reembolso queda `pending` y Fintoc lo reintenta hasta 5 días hábiles.
- Eventos: `refund.succeeded`, `refund.failed`, `refund.in_progress` y `refund.returned`.
- Para Botón BancoEstado (sin cuenta del pagador) hay que indicar la cuenta de destino.

**Contracargos:** son **disputas de pagos con tarjeta**. El monto queda retenido hasta que el emisor resuelve. Eventos: `dispute.waiting_documentation`, `dispute.in_review`, `dispute.won`, `dispute.lost` y `dispute.expired`.

**Medios de pago:** `payment_method_types` acepta `bank_transfer` y `card` (con `card`, Apple Pay aparece en los dispositivos compatibles). No es Webpay.

**Lo que no está en la documentación** va a "Preguntas a Fintoc" (bloqueos B-1 a B-6):
- cómo se reparte un contracargo;
- cómo devuelve su parte un receptor `settlement_recipient`, que no tiene saldo en Fintoc;
- si el pago con tarjeta genera un voucher válido como boleta.

## Estado actual (código real)
- `server/src/lib/mercadopago.js` y `server/src/domain/payments.js` (SPEC-35):
  - Checkout Pro single-seller con `env.MP_ACCESS_TOKEN`.
  - Funciones `checkout`, `webhook` (firma `x-signature`), `reconcile`, `runHolds` (retención de 15 min, 2 h si está en proceso) y `refund` total.
  - `PaymentEvent` idempotente.
- `server/src/domain/giftcards.js` (SPEC-60) crea su propio cliente de Mercado Pago para vender gift cards en línea.
- `server/src/domain/pricing.js` (SPEC-38): total del cliente = servicio + domicilio + tarifa de servicio. La tarifa incluye `platformFeeCLP` = 10 % de (servicio + domicilio), hoy solo contable.
- `server/src/lib/taxDocuments.js` (SPEC-37) tiene `TaxDocumentProvider` con dos modos:
  - `voucher`: el voucher de MP vale como boleta y el local se emite a mano;
  - `manual`: todo se emite a mano.

  El pago guarda `taxModel` y `taxDoc { kind: voucher_mp | boleta_sii, number, provider, at }`. `domain/billing.js` arma Pagos y la Rendición con el cuadre por respaldo.
- SPEC-56: la seña por transferencia confirmada es un movimiento "Seña · transferencia" en `billing.list`. La asunción 7 de SPEC-56 decía "una boleta por la venta completa"; esta spec la reemplaza por **una boleta por cobro** (RN-14).
- Tests: `server/test/mp-fake.js` es el patrón de doble del **borde HTTP**, con BD real `pagina_personal_test`.

## Historia
Como **dueña de la empresa de WS Style (super admin)** quiero **que cada pago en línea se reparta solo y me llegue el 90 % a la cuenta bancaria de la empresa**, para **no hacer transferencias a mano ni llevar cuentas por cobrar con la plataforma**.
Como **plataforma (Pedro hoy, Ricorp SpA mañana)** quiero **recibir el 10 % de cada pago en mi cuenta bancaria, con un registro por pago y un total mensual**, para **respaldarlo con mi documento tributario**.
Como **super admin** quiero **una lista de las boletas que me toca emitir a mano, con los datos listos para copiar**, para **cumplir con el SII sin revisar pago por pago**.

## Alcance
**Incluye (fase 1)**
1. **Proveedor de cobro Fintoc** para todos los cobros en línea de WS Style: citas, reintento de pago y gift cards. Cada Checkout Session lleva `split` y no se crea ninguna sin él (RN-03).
2. **Receptores configurados por entorno:**
   - Entity raíz de la organización = la empresa de la barbería (90 %);
   - `FINTOC_PLATFORM_ENTITY_ID` = el receptor del 10 % (Pedro persona natural);
   - un **script de alta** (`npm run fintoc:recipient`) que crea la Entity y su onboarding desde un archivo local que no se commitea.
3. **Panel "Cobros en línea (Fintoc)"**, solo lectura:
   - modo prueba o producción;
   - estado de cada receptor (operativo, en revisión o rechazado), con el RUT enmascarado y los últimos 4 dígitos de la cuenta;
   - porcentaje del split y etiqueta del receptor del 10 %;
   - split en producción: habilitado o no disponible;
   - si el pago en línea está disponible y, si no, por qué.
4. **Webhook Fintoc** con verificación de firma, consulta del Payment Intent como fuente de verdad, idempotencia, **conciliación** de respaldo y **reembolso total** desde el panel. Es la lógica de SPEC-35 con otro proveedor.
5. **Registro `payment.split` por pago** con el reparto real (`split_applied`), el receptor y la comisión de Fintoc.
6. **Boletas fase 1 (camino A):**
   - cada cobro queda marcado como "voucher (vale como boleta)" o "**boleta manual por emitir**";
   - lista **"Boletas por emitir"** en Pagos, con los datos para copiar al portal o la app del SII y el botón [Boleta emitida] con N° de folio opcional;
   - lo mismo para las **notas de crédito** de los reembolsos de cobros con boleta manual.
7. **Resumen mensual conciliado** (Rendición) exportable a CSV: ventas, neto e IVA estimados, vouchers frente a boletas manuales (emitidas y pendientes), notas de crédito, comisiones de Fintoc y **10 % de la plataforma por receptor**. Es el insumo para el F29 y para la boleta de honorarios mensual de Pedro.
8. **Mercado Pago single-seller deshabilitado** detrás de una bandera (RN-04).
9. Dobles HTTP de Fintoc (`test/fintoc-fake.js`) para los tests.

**Fuera**
- **Fase 2 (camino B)**: emisión automática de DTE por API, notas de crédito automáticas, certificado y CAF. Solo se diseña, más abajo.
- Cambiar el 10 % por cita, por servicio o por barbero; varios barberos cobrando a su nombre (Styluxe).
- Repartir automáticamente la seña por transferencia (SPEC-56) o los pagos en el local, porque no pasan por Fintoc (RN-13).
- Reembolsos parciales (Fintoc no los permite con split).
- Responder disputas desde el panel: se responden en el dashboard de Fintoc.
- Presentar o pagar el F29 y emitir la boleta de honorarios de Pedro: el SII no tiene API para eso y lo hacen personas.
- Desplegar a producción, cargar secretos en Render, crear cuentas en Fintoc o en bancos, o hacer trámites en el SII.

## Prerrequisitos fuera del código
| # | Prerrequisito | Responsable | Estado |
|---|---|---|---|
| P-1 | Empresa **Peluquería María Dominanda Medina González E.I.R.L.**, RUT 78.564.523-5. Inicio de actividades 04-12-2026, boleta electrónica autorizada. | Titular | Hecho |
| P-2 | **Cuenta bancaria a nombre de la EIRL** (corriente o vista): es la cuenta de abono del 90 % | Titular | **Pendiente → B-7** |
| P-3 | **Cuenta (organización) de Fintoc a nombre de la EIRL** con Collects activo, llaves de prueba y de producción, y Entity raíz = EIRL | Titular + Pedro | **Pendiente → B-8** |
| P-4 | **Cuenta bancaria de Pedro en Banco de Chile** (persona natural, a su RUT; `cl_banco_de_chile`) para el 10 % y alta de su Entity con el script. **Nunca BancoEstado**: esa cuenta es solo para su sueldo (el script `fintoc:recipient` la bloquea) | Pedro | Pendiente |
| P-5 | **Acuerdo escrito de comisión del 10 %** entre la EIRL y Pedro: base = total cobrado en línea; la comisión de Fintoc la paga la EIRL; reembolsos proporcionales; respaldo con boleta de honorarios mensual | Pedro + titular | Pendiente |
| P-6 | **Modelo SII vigente** «No emito boleta cuando recibo un pago electrónico» desde el 01-01-2027. Se mantiene en la fase 1. | Titular | Declarado |
| P-7 | Respuestas escritas de Fintoc a las preguntas B-1 a B-6 | Pedro | Pendiente |
| P-8 | Preguntas al contador (ver "Preguntas al contador") | Pedro + titular | Pendiente |
| P-9 | Secretos `FINTOC_SECRET_KEY`, `FINTOC_WEBHOOK_SECRET` y los IDs de las Entities **solo** en `server/.env` (local) y en Render con `sync: false`. **Claude no los toca, no los pide por el chat y no despliega.** El archivo con datos bancarios del script queda fuera del repo (`.gitignore`). | Pedro | Pendiente |

## Reglas de negocio
- **RN-01 Reparto.** Cada cobro en línea se divide **en el momento de crearlo**, con `type: 'flat'`:
  - la **plataforma** recibe `platformCLP`;
  - la **barbería** (Entity raíz) recibe `amount − platformCLP` y es la **única** entrada con `charge_processing_fee: true` (si la organización tiene descuento automático). La comisión de Fintoc y la de los reembolsos salen de su parte.
  - Si la organización no tiene descuento automático, ninguna entrada lleva la bandera y Fintoc le factura la comisión a la EIRL. El resultado económico es el mismo: la comisión la paga la barbería.

  La bandera `FINTOC_AUTO_FEE_DEDUCTION=true|false` refleja la configuración que confirme Fintoc.
- **RN-02 Base y redondeo.**
  - **Base:** el `amount` de la Checkout Session, es decir, lo que paga el cliente. Es el total de la cita, o el resto si una gift card cubre una parte (SPEC-60 RN-07), o el valor de la gift card vendida.
  - **Fórmula:** `platformCLP = floor((base × P + 50) / 100)`, con `P = PLATFORM_SPLIT_PERCENT` (entero, por defecto **10**, de 1 a 30, solo por entorno y **no editable** desde el panel de la barbería). Es el 10 % al peso más cercano, y .5 sube. Ejemplos: $18.000 → $1.800 · $12.345 → $1.235 · $12.344 → $1.234.
  - Se usan montos `flat` calculados por el server, no `percentage`, para que el redondeo sea el nuestro y el registro calce al peso.
  - Si `platformCLP = 0` (base < $5), el split lleva una sola entrada: la barbería con el 100 %. Fintoc no acepta entradas en 0.
- **RN-03 Nunca cobrar sin split.** No se crea ninguna Checkout Session sin un `split` válido de dos entradas (salvo el caso $0 de RN-02). El pago en línea **no se ofrece** y el checkout responde **503 `split_unavailable`**, sin llamar a Fintoc, si pasa cualquiera de estas cosas:
  - falta `FINTOC_SECRET_KEY`, `FINTOC_ROOT_ENTITY_ID` o `FINTOC_PLATFORM_ENTITY_ID`;
  - el receptor de la plataforma o la raíz no está `operational` (el estado se consulta al arrancar, cada 6 h y con los eventos `entity.onboarding.*`);
  - Fintoc respondió `split_not_available` (queda registrado; se reintenta una vez al día o cuando el admin pulsa [Volver a comprobar]);
  - Fintoc respondió `entity_not_operational`, `missing_charge_processing_fee` o `charge_processing_fee_not_allowed`.

  En cada caso se alerta al super admin y a Pedro (`PLATFORM_ALERT_EMAIL`) una vez por evento.
- **RN-04 Mercado Pago single-seller deshabilitado.** El proveedor de cobro se elige con `ONLINE_PAYMENTS_PROVIDER=fintoc|mercadopago|none`, y por defecto es `fintoc` cuando está configurado.
  - En `NODE_ENV=production` solo se acepta `fintoc` o `none`. Si la variable dice `mercadopago`, el server lo ignora, lo loguea y deja el pago en línea apagado, porque ese camino cobra el 100 % a una sola cuenta.
  - El código de SPEC-35 se conserva para el desarrollo y la sandbox, y para **terminar los pagos de Mercado Pago que ya existan** (webhook, conciliación y reembolso).
  - La venta de gift cards sigue la misma bandera.
- **RN-05 Retención y vencimiento.** Se mantiene SPEC-35 RN-03 a RN-06 (15 min, y 2 h si queda `requires_action` o pendiente). Como Fintoc exige `expires_at` ≥ ahora + 10 min:
  - la sesión se crea con `expires_at = max(fin de la retención, ahora + 10 min)`, y la retención se extiende a ese valor;
  - un reintento con menos de 10 min de retención la extiende igual;
  - nunca hay dos sesiones vivas para la misma cita: antes de crear otra, se expira la anterior (`checkout-sessions-expire`).
- **RN-06 Fuente de verdad.** Una cita (o gift card) se marca pagada solo con datos obtenidos **de la API de Fintoc** con la llave secreta (`GET /v2/payment_intents/{id}`, o la sesión con su `payment_resource`) y con todo esto:
  - `status = succeeded`;
  - monto y moneda iguales;
  - `split_applied` igual al split enviado (mismos receptores y montos);
  - `metadata.appointment_id` (o `gift_card_id`) correspondiente.

  Ni la URL de regreso ni el cuerpo del webhook se creen tal cual. Si algo no calza, no se marca como pagado y se alerta (como SPEC-35 CB-07).
- **RN-07 Registro del reparto (`payment.split`).** Al aprobar se congela:
  - `provider: 'fintoc'`, `mode` (test/live);
  - `checkoutSessionId`, `paymentIntentId`, `paymentType` (`bank_transfer` | `card` | `apple_pay`, si se puede distinguir);
  - `platformEntityId`, `platformReceiver` (etiqueta de `PLATFORM_RECEIVER`, p. ej. `pedro_persona_natural`), `rootEntityId`;
  - `percent`, `platformCLP`, `sellerCLP`;
  - `fintocFeeCLP` (si viene; si no, `null` hasta conciliar con el reporte de liquidación).

  Un cambio posterior de receptor o de porcentaje **no reescribe** los pagos anteriores.
- **RN-08 Reembolsos.** Se mantiene SPEC-35 RN-09 (cuándo corresponde y quién lo pulsa: solo el super admin).
  - Se pide `POST /v1/refunds` total, con idempotencia por pago. El pago pasa a `reembolso_en_curso` y luego, con `refund.succeeded`, a `reembolsado`.
  - En el registro, `platformCLP` y `sellerCLP` quedan revertidos (comisión neta de la plataforma = 0) y la rendición resta el 10 % en el **mes del reembolso**.
  - Si queda `pending` por falta de saldo de un receptor, se muestra "Reembolso en curso: Fintoc lo reintentará hasta 5 días hábiles".
  - Si termina en `refund.failed`, el pago vuelve a `reembolso_pendiente` con el motivo y se puede reintentar.
  - En los pagos con Botón BancoEstado, el panel pide la cuenta del cliente para el reembolso (CB-06).
- **RN-09 Contracargos (disputas de tarjeta).** Los eventos `dispute.*` generan una alerta al super admin y a Pedro, con el plazo de documentación, y la etiqueta "Contracargo: <estado>" en el pago.
  - `dispute.lost` o `dispute.expired` → el pago se marca "contracargo perdido" y la rendición lo muestra aparte. El 10 % **no** se revierte automáticamente hasta confirmar con Fintoc cómo se reparte (B-4).
  - La cita no cambia sola.
- **RN-10 Receptor intercambiable.** El receptor del 10 % se define **solo por entorno** (`FINTOC_PLATFORM_ENTITY_ID` + `PLATFORM_RECEIVER`).
  - Al cambiarlo, los cobros nuevos usan el receptor nuevo **solo si está `operational`**. Si no lo está, el pago en línea queda apagado (RN-03) y nunca se cobra sin split ni con el 100 % para la barbería.
  - Los pagos anteriores conservan su `platformEntityId` y su `platformReceiver`. Sus reembolsos los reparte Fintoc según el split original, así que el receptor anterior **no se da de baja** en Fintoc mientras queden pagos reembolsables.
  - La rendición separa los totales por receptor.
- **RN-11 Permisos.** Ver el estado de cobros, reembolsar, ver y marcar "Boletas por emitir" y exportar la rendición: solo el **super admin**. El barbero ve el estado de pago de sus citas, sin el split. El cliente ve su pago y su comprobante en "Mis citas".
- **RN-12 Secretos y datos bancarios.**
  - `FINTOC_SECRET_KEY` y `FINTOC_WEBHOOK_SECRET` no salen por la API, ni a los logs, ni a la auditoría, ni al bundle.
  - Los datos bancarios de los receptores **no se guardan en la BD**: viven en Fintoc. El panel solo muestra el RUT enmascarado y los últimos 4 dígitos que devuelve la API.
  - La llave pública de Fintoc no se necesita, porque se redirige al `redirect_url`.
- **RN-13 Cobros fuera de Fintoc.** La seña por transferencia (SPEC-56) y los cobros en el local **no se reparten** y su 10 % no se retiene. El resumen los muestra como "ventas fuera de Fintoc". Si el acuerdo P-5 los incluye, el 10 % "por liquidar fuera del sistema" se calcula con `PLATFORM_FEE_APPLIES_OFFLINE=true` (por defecto `false`). Pagar en línea sigue sin pedir seña (SPEC-56 RN-01).

### Boletas — fase 1 (camino A, se implementa)
- **RN-14 Un respaldo por cobro.** Cada cobro que suma ventas lleva **un** registro `taxDoc`:
  - el cobro en línea aprobado;
  - la seña por transferencia confirmada;
  - el cobro en el local por el resto;
  - la venta de una gift card.

  El registro es `taxDoc = { kind: 'voucher' | 'boleta', status, source, folio, amountCLP, issuedAt, provider }`. La parte de una cita pagada con gift card no lleva otro respaldo: ya lo tuvo la venta de la gift card (asunción 9).
- **RN-15 ¿Voucher o boleta manual?** Se decide **al aprobar el cobro** y queda congelado:
  - **voucher** (`kind: 'voucher'`, `status: 'respaldado'`): solo si se cumplen las tres condiciones:
    - (a) la fecha es ≥ `SII_VOUCHER_MODEL_FROM` (01-01-2027);
    - (b) el pago es con **tarjeta o Apple Pay** por Fintoc;
    - (c) `FINTOC_CARD_VOUCHER_IS_BOLETA=true`. Queda en `false` hasta que Fintoc confirme por escrito que su voucher se informa al SII bajo la Res. 176/2020 (B-6).
  - **boleta manual por emitir** (`kind: 'boleta'`, `source: 'manual'`, `status: 'por_emitir'`): todo lo demás. Eso incluye las transferencias por Fintoc, la seña por transferencia, los cobros en el local, **todo cobro antes del 01-01-2027** y todo pago con tarjeta mientras (c) sea `false`.
- **RN-16 "Boletas por emitir".** Es una pestaña en Pagos, con un contador en el menú y una tarjeta en Inicio. Cada fila muestra:
  - fecha del cobro;
  - monto total;
  - neto e IVA estimados (regla 2 de SPEC-37);
  - detalle sugerido ("Corte + barba · WS Style · 12-01-2027"), con [Copiar] por campo y [Copiar todo];
  - medio y cliente.

  [Boleta emitida] pide el **N° de folio (opcional)** y la fecha de emisión, que por defecto es hoy. El registro pasa a `status: 'emitida'` y queda en la auditoría. [Deshacer] solo funciona el mismo día.
- **RN-17 Notas de crédito manuales.** Si se reembolsa un cobro con boleta manual **emitida**, aparece "Nota de crédito por emitir" (tipo 61, referencia al folio si lo hay) con [Nota de crédito emitida]. Si la boleta todavía estaba `por_emitir`, pasa a `no_corresponde` y no se pide nota de crédito. Los reembolsos de cobros con voucher no piden nada, porque los maneja el emisor del voucher (asunción 12).
- **RN-18 Nunca bloquear la cita.** El estado de la boleta no afecta a la cita ni al pago. Una boleta `por_emitir` con más de 3 días genera un aviso diario agrupado al super admin.
- **RN-19 Comprobante al cliente.** En "Mis citas" y en el correo de pago aprobado, el cliente ve "Pagado con Fintoc · N° de operación". Si la boleta manual ya está emitida y tiene folio, ve "Boleta N° <folio>" (asunción 13).

### Boletas — fase 2 (camino B, solo diseño; no se implementa)
- Cuando la fase 1 funcione, la titular cambia en el SII el modelo a «**Siempre emito boleta**». Se configura `SII_TAX_PROVIDER=api` con el proveedor elegido (ver comparación).
- **Mismo registro, distinto emisor.** `taxDoc.kind = 'boleta'` con `source: 'api'` en vez de `'manual'`.
  - El emisor automático toma los `por_emitir` y emite el DTE 39 (o 41 si es exento) por API. Guarda `folio`, `trackId` y el PDF (en el almacenamiento de comprobantes de SPEC-56) y lo envía al cliente por correo.
  - Un reembolso emite la nota de crédito 61 automática.
  - Idempotencia: una boleta por cobro (índice único por cobro y tipo de documento). Si el proveedor falla, hay cola con reintentos y backoff, y el registro queda "boleta pendiente" con alerta. Nunca se bloquea la cita.
- **Prerrequisitos de la fase 2:**
  - certificado digital (firma electrónica simple) de la titular, del orden de $14.990 + IVA al año en firma.cl;
  - folios **CAF** del SII cargados en el proveedor;
  - proveedor contratado y autorizado en el SII;
  - cambio de modelo en el SII.

  El certificado y los CAF viven en el proveedor, **nunca** en este repo ni en este server.
- **Comparación de proveedores con API** (precios **no verificados**; cotizar):

| Proveedor | Costo | API | Comentario |
|---|---|---|---|
| **LibreDTE** | Edición Comunidad gratis (open source, hay que alojarla y certificarse); edición alojada con suscripción y prueba gratis | REST documentada | La edición gratuita implica operar y certificar el software propio. La alojada evita eso. |
| **OpenFactura (Haulmer)** | Suscripción mensual | REST | Lista para boletas. Pide certificado y habilitación. |
| **SimpleFactura** | Suscripción mensual | REST | Alternativa equivalente. |
| **Bsale** | Suscripción, más cara | REST | Orientado a POS y tiendas. Trae más de lo necesario. |

  **Recomendación (asunción 15):** LibreDTE en su edición alojada con API. Tiene la salida open source si el costo sube, y ya era la primera opción en SPEC-37. La alternativa es OpenFactura.

## Resumen mensual ("Rendición", amplía SPEC-37)
- **Ventas del mes** por respaldo: voucher, boleta manual emitida y boleta manual pendiente. Muestra total, neto e IVA débito estimados, notas de crédito (manuales emitidas y pendientes) y ventas netas de reembolsos.
- **Por canal y medio:** Fintoc transferencia, Fintoc tarjeta, seña por transferencia, local (efectivo, transferencia o tarjeta) y gift cards vendidas.
- **Comisiones de Fintoc** (cuando estén disponibles) y **10 % de la plataforma** por receptor: suma de `platformCLP` de los cobros aprobados del mes menos los reembolsados en el mes. Esa es la **base de la boleta de honorarios mensual de Pedro a la EIRL**.
- **Cuadre:** cobros aprobados − reembolsos = vouchers + boletas manuales (emitidas + pendientes). Se listan las diferencias: cobro sin respaldo, boleta marcada sobre un voucher o reembolso con boleta sin nota de crédito.
- Exporta a CSV. El panel deja fijo este texto: "El SII consolida tus boletas y vouchers y te propone el F29. Presentarlo y pagarlo lo haces tú o tu contador en sii.cl".
- El F29 y la boleta de honorarios **no se automatizan**.

## Flujo principal
1. **Alta (una vez, fuera de la web).**
   - La EIRL abre su cuenta bancaria y su organización en Fintoc (raíz = EIRL).
   - Pedro corre `npm run fintoc:recipient` con su RUT y su cuenta, en un archivo local.
   - Fintoc valida con el micro-depósito y aprueba en 1 a 2 días hábiles.
   - Pedro carga `FINTOC_ROOT_ENTITY_ID` y `FINTOC_PLATFORM_ENTITY_ID` en el entorno.
   - El panel muestra "Cobros en línea: disponibles · Barbería 90 % (operativo) · Plataforma 10 %: pedro_persona_natural (operativo)".
2. **Cobro.** Un cliente reserva un "Corte + barba" de $18.000 con pago en línea.
   - El server crea la Checkout Session con `split = [raíz $16.200 (paga la comisión), plataforma $1.800]` y redirige a Fintoc.
   - El cliente paga con transferencia o con tarjeta.
3. **Confirmación.**
   - Llega el webhook `payment_intent.succeeded`. El server consulta el Payment Intent, verifica el estado, el monto y el `split_applied`, y marca la cita "Pagado en línea".
   - Se guarda `payment.split` y el `taxDoc`: si fue por transferencia, "boleta manual por emitir".
4. **Boleta.** La super admin abre "Boletas por emitir (1)", copia los datos a la app del SII, emite la boleta y pulsa [Boleta emitida] con el folio.
5. **Plata.** En el ciclo de liquidación, Fintoc transfiere $16.200 menos su comisión a la cuenta de la EIRL y $1.800 a la de Pedro.
6. **Fin de mes.** La Rendición muestra "10 % plataforma (pedro_persona_natural): $X". Pedro emite su boleta de honorarios a la EIRL por $X y la titular (o el contador) revisa y presenta el F29.

## Casos borde
- **CB-01 Reembolso total.** El barbero rechaza una cita pagada → `reembolso_pendiente` → la super admin pulsa Reembolsar → `POST /v1/refunds` → `refund.succeeded`.
  - Fintoc descuenta $1.800 a la plataforma y $16.200 más la comisión del reembolso a la barbería.
  - Registro: la comisión neta queda en 0 y la rendición del mes resta $1.800.
  - Si la boleta manual estaba emitida → "Nota de crédito por emitir".
- **CB-02 Reembolso con un receptor sin saldo.** El reembolso queda `pending` y Fintoc lo reintenta 5 días hábiles. El panel lo muestra "en curso". Si termina en `refund.failed`, vuelve a `reembolso_pendiente` y se puede reintentar.
- **CB-03 Contracargo.** `dispute.waiting_documentation` → alerta con el plazo y el enlace al dashboard de Fintoc. `lost` o `expired` → "contracargo perdido", aparte en la rendición y sin revertir el 10 % automáticamente (B-4).
- **CB-04 El receptor del 10 % deja de estar operativo** (onboarding rechazado, cuenta cambiada en revisión rechazada o Entity suspendida). Con el evento o el chequeo de 6 h, el pago en línea se apaga (RN-03) y se alerta.
  - Las citas en `pendiente_pago` con su sesión ya creada pueden terminar de pagarse, porque el split ya quedó fijado.
  - Las nuevas solo ofrecen "Pagar en el local".
- **CB-05 `split_not_available` en producción.** La primera sesión en `live` lo devuelve: la cita sigue en `pendiente_pago` con "El pago en línea no está disponible. Puedes pagar en el local", el pago en línea se apaga y se alerta a Pedro. No se reintenta sin split.
- **CB-06 Reembolso de un pago con Botón BancoEstado.** Fintoc pide la cuenta de destino. El panel pide al admin RUT, banco, tipo y N° de cuenta del cliente para ese reembolso. Esos datos no se guardan después del envío.
- **CB-07 Monto chico.** Base $4 → split de una entrada (100 % barbería) y `platformCLP = 0`. Base $5 → $1. Base $990 (resto después de una gift card) → $99. Siempre `platformCLP < base` y la suma cuadra exacta.
- **CB-08 `checkout_session.finished` con `requires_action`.** Es una transferencia que espera otra firma. La cita queda "Estamos confirmando tu pago…" y la retención se extiende a 2 h. Se resuelve con `payment_intent.succeeded` o `failed`, o con la conciliación.
- **CB-09 Webhook duplicado, fuera de orden o con firma inválida.** Hay un solo cambio de estado, y nunca se retrocede desde `pagado`. Con firma inválida o un `t` de más de 10 min → 400/401, sin cambios.
- **CB-10 Webhook perdido** (Render dormido). La conciliación (al arrancar y cada 5 min) consulta las sesiones de las citas `pendiente_pago` o en proceso y aplica lo mismo, de forma idempotente.
- **CB-11 Pago aprobado después de vencer la retención.** Aplica SPEC-35 RN-08: si la hora está libre se reactiva la cita; si está ocupada, queda `reembolso_pendiente` con alerta.
- **CB-12 Cambio de receptor con reembolsos pendientes de pagos viejos.** Fintoc usa el split original y el receptor anterior devuelve su parte. El registro descuenta el 10 % del **receptor original** en la rendición (RN-10).
- **CB-13 Cobro el 31-12-2026 a las 23:50 con tarjeta.** Es anterior a `SII_VOUCHER_MODEL_FROM`, así que va a boleta manual. La fecha que cuenta es la del pago aprobado, en hora de Chile.
- **CB-14 Doble clic en [Boleta emitida] o dos pestañas.** El primero gana y el segundo recibe 409. Un folio repetido en otra boleta del mismo mes muestra un aviso, pero no bloquea.
- **CB-15 Seña por transferencia confirmada y resto cobrado en el local.** Son dos boletas manuales: una por la seña y otra por el resto (RN-14). La venta total cuadra.
- **CB-16 Pago de Mercado Pago anterior al cambio** (sandbox o legado). Su webhook, conciliación y reembolso siguen por SPEC-35 aunque el proveedor activo sea Fintoc.

## Criterios de aceptación
Tests de server con `node --test` contra la BD de test real (`pagina_personal_test`, replica set de un nodo). Fintoc se simula **solo en la frontera HTTP** con `test/fintoc-fake.js`, que cubre:
- `checkout_sessions` con validación del split que replica los códigos de error de Fintoc;
- `payment_intents`, `refunds` y `entities`;
- `split_not_available`;
- eventos firmados con el algoritmo de `Fintoc-Signature`.

Nunca se mockea la BD. El reloj se inyecta. El adaptador `lib/fintoc.js` recibe `fetchImpl` igual que `lib/mercadopago.js`.

**Cobro y split (fase 1)**
- **AC-01 Cálculo del split.** `platformShare(base, 10)` da 0 para 0 y 4; 1 para 5 y 14; 99 para 990; 1.234 para 12.344; 1.235 para 12.345; y 1.800 para 18.000. Siempre `platform + seller = base`. Con `PLATFORM_SPLIT_PERCENT` fuera de 1–30, el pago en línea queda apagado con el motivo. Test unitario.
- **AC-02 Checkout Session con split.**
  - El checkout de una cita propia de $18.000 envía `POST /v2/checkout_sessions` con:
    - `amount: 18000` y `currency: 'CLP'`;
    - `split: [{ entity_id: ROOT, type: 'flat', amount: 16200, charge_processing_fee: true }, { entity_id: PLATFORM, type: 'flat', amount: 1800 }]`;
    - `metadata.appointment_id`;
    - `success_url` y `cancel_url` hacia `/wstyle/cita/?id=…`;
    - `expires_at` ≥ ahora + 10 min, y la llave secreta solo en el header.
  - Responde el `redirect_url`.
  - Con `FINTOC_AUTO_FEE_DEDUCTION=false`, ninguna entrada lleva `charge_processing_fee`.
  - Con gift card, la base es el resto. La venta de gift cards en línea también lleva split.
  - Cita ajena → 404; ya pagada → 409.

  Test de server.
- **AC-03 Nunca sin split.** En cada uno de estos casos el checkout de una cita y el de una gift card responden 503 `split_unavailable`, `fintoc-fake` registra **cero** `POST /v2/checkout_sessions` y se emite una alerta:
  - sin `FINTOC_PLATFORM_ENTITY_ID`;
  - con el receptor en `waiting_initialization` o rechazado;
  - con la raíz no operativa;
  - después de un `split_not_available`.

  Test de server.
- **AC-04 Mercado Pago deshabilitado.** Con `NODE_ENV=production` y `ONLINE_PAYMENTS_PROVIDER=mercadopago` (y `MP_ACCESS_TOKEN` presente), el pago en línea no se ofrece y no se llama a `/checkout/preferences`. Un pago de Mercado Pago ya existente sigue procesando su webhook y su reembolso. Fuera de producción, la bandera `mercadopago` mantiene verdes los tests de SPEC-35 sin cambios. Test de server.
- **AC-05 Firma del webhook.** Con firma válida se procesa. Firma alterada, ausente, sobre otro cuerpo o con `t` de más de 10 min → rechazo, sin cambios. Se valida sobre el **cuerpo crudo**. Test de server.
- **AC-06 Fuente de verdad y verificación.**
  - `payment_intent.succeeded` con `GET /v2/payment_intents/{id}` = `succeeded`, monto correcto y `split_applied` igual → cita pagada y `payment.split = { provider: 'fintoc', platformEntityId, platformReceiver, rootEntityId, percent: 10, platformCLP: 1800, sellerCLP: 16200, … }`.
  - `checkout_session.finished` con `requires_action` → "confirmando" y retención de 2 h.
  - Monto distinto, `split_applied` distinto o metadata ajena → no se marca pagado y hay alerta.
  - `?pago=success` en la URL sin pago real → nada cambia.

  Test de server.
- **AC-07 Idempotencia y conciliación.** El mismo evento 5 veces, también en paralelo, produce un cambio de estado, un `PaymentEvent` por estado y un correo. Con el webhook "perdido", la conciliación aplica el estado correcto, también de forma idempotente. Test de server.
- **AC-08 Retención con el mínimo de Fintoc.** Con 4 min de retención restantes, un reintento crea la sesión con `expires_at = ahora + 10 min`, extiende la retención y expira la sesión anterior. Sin pago al vencer → `cancelada` y la hora se libera (SPEC-35 AC-06). Test de server.
- **AC-09 Reembolsos.**
  - Reembolso → un solo `POST /v1/refunds` (doble clic no duplica), con `resource_type: 'payment_intent'` y sin `amount` parcial.
  - Con `refund.succeeded` → `reembolsado` y 10 % neto en 0 en la rendición del mes.
  - `pending` → "en curso"; `refund.failed` → `reembolso_pendiente` con el motivo.
  - Barbero → 403.

  Test de server.
- **AC-10 Contracargos.** `dispute.waiting_documentation` → alerta con el plazo. `dispute.lost` → "contracargo perdido", la cita sin cambios y el 10 % sin revertir. Test de server.
- **AC-11 Receptor intercambiable.**
  - Con pagos aprobados del receptor A, se cambia `FINTOC_PLATFORM_ENTITY_ID` a B:
    - si B no está `operational` → 503 y cero sesiones;
    - con B operativo → las sesiones nuevas llevan B y `platformReceiver` nuevo.
  - Los pagos viejos conservan A. Un reembolso de un pago de A descuenta el 10 % de A en la rendición.
  - La rendición separa los totales por receptor.

  Test de server.
- **AC-12 Secretos y datos bancarios.**
  - `FINTOC_SECRET_KEY`, `FINTOC_WEBHOOK_SECRET` y los números de cuenta completos no aparecen en ninguna respuesta de la API, en los logs de los tests, en la auditoría ni en `client/dist` (`grep`).
  - El panel recibe solo el RUT enmascarado y los últimos 4 dígitos.
  - El archivo de entrada del script está en `.gitignore`.

  Test de server + verificación del build.

**Boletas fase 1**
- **AC-13 Clasificación voucher / boleta manual.** Con el reloj y la configuración inyectados:
  - transferencia por Fintoc → `boleta/manual/por_emitir`;
  - tarjeta antes del 01-01-2027 → `por_emitir`;
  - tarjeta desde el 01-01-2027 con `FINTOC_CARD_VOUCHER_IS_BOLETA=false` → `por_emitir`;
  - tarjeta desde el 01-01-2027 con `true` → `voucher/respaldado`;
  - seña por transferencia confirmada → `por_emitir` por el monto de la seña;
  - cobro en el local por el resto → `por_emitir` por el resto;
  - venta de gift card → `por_emitir`, y la parte canjeada en la cita no genera otro respaldo.

  Test de server.
- **AC-14 "Boletas por emitir".**
  - La lista trae fecha, monto, neto e IVA estimados (diferencia ≤ $1), detalle y medio.
  - [Boleta emitida] con o sin folio → `emitida` + auditoría. Doble envío → 409.
  - Barbero → 403.
  - Un reembolso de una boleta emitida crea "Nota de crédito por emitir"; uno de una boleta `por_emitir` la deja en `no_corresponde`.
  - Una boleta pendiente por más de 3 días genera un aviso diario agrupado.
  - El estado de la boleta nunca cambia el estado de la cita.

  Test de server.
- **AC-15 Resumen mensual.**
  - Un mes sembrado con cobros por transferencia y tarjeta (antes y después del 01-01-2027), una seña, un cobro en el local, una gift card, un reembolso y un contracargo muestra:
    - totales por respaldo (voucher, boleta emitida y boleta pendiente);
    - neto, IVA y notas de crédito;
    - comisiones de Fintoc;
    - **10 % por receptor** (aprobados − reembolsados del mes).
  - El cuadre lista las diferencias.
  - El CSV trae las mismas cifras.

  Test de server (`billing.test.js`).

**Navegador y gates**
- **AC-16 Panel en el navegador (:5173).** Con el server apuntando a `fintoc-fake` levantado como doble local (`FINTOC_API_BASE`) o a modo `test` real, se verifica:
  - "Cobros en línea (Fintoc)" muestra modo, receptores con su estado (operativo, en revisión o rechazado), RUT enmascarado, "Plataforma 10 %: pedro_persona_natural" y el motivo cuando el pago en línea está apagado;
  - "Boletas por emitir" muestra el contador, [Copiar todo] y [Boleta emitida] con folio (la fila sale de la lista);
  - la Rendición muestra la línea "10 % plataforma" y [Exportar CSV];
  - en "Mis citas", una cita pagada muestra "Pagado con Fintoc · N° de operación".

  Capturas a 1440 y 390 px, sin scroll horizontal ni errores de consola. Verificado con `playwright-verifier`.
- **AC-17 Punta a punta en modo test de Fintoc (manual, documentado) — ⛔ BLOQUEADO por B-8 (organización de Fintoc).**
  - Se crean dos Entities de prueba (raíz y plataforma, `holder_id` de prueba de la documentación) y se aprueba el onboarding con `business_activity` válido.
  - Reservar en :5173 y pagar con transferencia y con tarjeta de prueba → `split_applied` = 16.200 / 1.800.
  - Pago fallido → "El pago no se completó".
  - Sesión expirada → la cita se cancela.
  - Reembolso → `refund.succeeded`.

  Capturas y log del webhook en el informe. Los `payout.*` no existen en test.
- **AC-18 SPEC-35, SPEC-56 y SPEC-60 intactas.** `payments.test.js`, `deposits.test.js` y `giftcards.test.js` pasan en verde, con `ONLINE_PAYMENTS_PROVIDER=mercadopago` para los de Mercado Pago. La seña por transferencia no se reparte.
- **AC-19 Gates.** `cd client && npx tsc -b --noEmit && npx vitest run && npm run lint && npm run build` y `cd server && npm test` en verde. `.env.example` documenta las variables nuevas sin valores y `render.yaml` las declara con `sync: false`. No hay secretos commiteados.

**Fase 2 (fuera de alcance; solo diseño, no se prueba en esta spec)**
- AC-F2-01: un cobro `por_emitir` con `SII_TAX_PROVIDER=api` emite **una** boleta 39 por API (idempotente por cobro), guarda folio, track id y PDF, y la envía al cliente por correo y a "Mis citas".
- AC-F2-02: si el proveedor falla, el cobro queda "boleta pendiente", entra a la cola con backoff, se alerta y la cita no se bloquea.
- AC-F2-03: un reembolso emite la nota de crédito 61 automática con referencia al folio.
- AC-F2-04: el cambio de `manual` a `api` no migra registros: las boletas manuales emitidas quedan como están y solo los `por_emitir` posteriores a la fecha de corte pasan al emisor automático.

## Migración del 10 % a Ricorp SpA (diseño; se ejecuta cuando se cumplan los prerrequisitos)
**Prerrequisitos**
1. **Código 68 resuelto** y situación tributaria de Ricorp SpA regularizada (SPEC-67 §0).
2. **Inicio de actividades** de Ricorp SpA, con un giro que cubra servicios de plataforma o intermediación.
3. **Poder emitir factura electrónica** a la EIRL por la comisión mensual. Revisar con el contador si aplica la Res. SII 51/2024 (plataformas que cobran comisión).
4. **Cuenta bancaria de Ricorp SpA** y su **Entity** en Fintoc: onboarding de empresa con `activities_start_date` y representante legal, aprobado y `operational`.
5. **Adenda al acuerdo P-5**: desde la fecha X el receptor es Ricorp SpA.

**Pasos (los hace Pedro; Claude no toca secretos ni despliega)**
1. Correr `npm run fintoc:recipient` con los datos de Ricorp SpA y esperar la aprobación (1 a 2 días hábiles). La Entity de Pedro sigue activa.
2. En el entorno, cambiar `FINTOC_PLATFORM_ENTITY_ID` a la Entity de Ricorp y `PLATFORM_RECEIVER=ricorp_spa`, y reiniciar.
3. Desde ese momento los cobros nuevos van con split a Ricorp. Si la Entity no estuviera operativa, el pago en línea se apaga solo y **no hay cobros sin split** (RN-03 y RN-10).
4. Los pagos anteriores conservan `platformReceiver: pedro_persona_natural`. Sus reembolsos los devuelve la Entity de Pedro, porque Fintoc usa el split original.
5. La rendición del mes del cambio muestra dos totales: Pedro (boleta de honorarios) y Ricorp SpA (factura).
6. La Entity de Pedro se deja sin uso, sin borrarla, mientras existan pagos reembolsables suyos.

## Bloqueos (⛔ BLOQUEADO)
**Preguntas a Fintoc** (respuesta escrita, P-7):
- **B-1** ¿Activan **Split Payments en producción** para la organización de la EIRL? ¿Qué requisitos y plazo tiene? Sin esto, toda sesión en `live` da `split_not_available`.
- **B-2** **Tarifa** por pago con transferencia, tarjeta de crédito, débito y prepago, y por reembolso. ¿La organización tendrá **descuento automático de comisión**? Eso define `FINTOC_AUTO_FEE_DEDUCTION`.
- **B-3** ¿El **split funciona con tarjeta** (y Apple Pay) en Checkout Session, o solo con transferencia?
- **B-4** **Débito:** ¿se acepta solo Redcompra o también débito internacional? ¿Cómo se reparte un **contracargo** entre la raíz y la plataforma?
- **B-5** ¿Cómo devuelve su parte en un **reembolso** un receptor `settlement_recipient`, que no tiene saldo en Fintoc: se descuenta de su próxima liquidación? ¿Cuál es el **ciclo de liquidación** (diario, semanal) de cada receptor?
- **B-6** ¿Los **pagos con tarjeta por Fintoc generan un voucher que el SII acepte como boleta** (es decir, Fintoc o su adquirente lo informa bajo la Res. 176/2020)? **Crítica para la fase 1:** mientras no se confirme, `FINTOC_CARD_VOUCHER_IS_BOLETA=false` y todos los cobros por Fintoc van a "Boletas por emitir".

**Cuentas:**
- **B-7** Cuenta bancaria a nombre de la EIRL (P-2).
- **B-8** Organización de Fintoc a nombre de la EIRL con llaves y Entity raíz (P-3). Bloquea AC-17 y cualquier cobro real.

**Fase 2 (no bloquea la fase 1):**
- **B-9** Certificado digital de la titular.
- **B-10** CAF del SII.
- **B-11** Cotización y contratación del proveedor DTE.
- **B-12** Cambio de modelo en el SII a «Siempre emito boleta».

Todo lo demás (AC-01 a AC-16, AC-18 y AC-19) se implementa y verifica con los dobles HTTP, sin esperar.

## Preguntas al contador (P-8; no bloquean el código, sí la producción)
1. ¿El modelo «no emito boleta cuando recibo un pago electrónico» cubre los pagos con tarjeta por Fintoc (depende de B-6)? ¿Las transferencias por Fintoc requieren boleta manual?
2. ¿Corresponde una boleta por cada cobro (seña y resto por separado) o una por la venta completa? Esta spec asume una por cobro.
3. Gift cards: ¿la boleta va en la venta o en el canje? Esta spec asume que va en la venta.
4. El 10 % de Pedro: ¿es boleta de honorarios (2ª categoría) por un servicio de intermediación? Si la EIRL, como receptora, debe **retener** (≈ 15,25 % en 2026), ¿cómo se compensa, considerando que Fintoc abona el 10 % íntegro a Pedro?
5. ¿La venta de la EIRL es por el total cobrado al cliente, y la comisión de Pedro y la de Fintoc (con factura de Fintoc) son gastos de la EIRL?

## Decisiones confirmadas (Pedro, 05-12-2026)
- ✎ **Pasarela: Fintoc Split Payments** (reemplaza al marketplace de Mercado Pago).
- **90 % a la EIRL de la barbería y 10 % a Pedro persona natural** (su cuenta bancaria). Ricorp SpA no, por ahora (código 68). El receptor del 10 % es **intercambiable** por entorno y los pagos viejos conservan su receptor.
- **Base del 10 %: total cobrado al cliente.** La comisión de Fintoc sale de la parte de la barbería.
- Nunca cobrar sin split. Registro `payment.split` por pago, reporte mensual del 10 %, reembolso proporcional y contracargos solo con alerta.
- Se reutiliza el dominio de SPEC-35 (pago separado de la cita).
- ✎ **Boletas por fases.**
  - **Fase 1 = camino A:** sin proveedor DTE, se mantiene el modelo voucher del SII y la web marca y lista las boletas manuales.
  - **Fase 2 = camino B:** emisión por API y nota de crédito automática, solo diseño, con el mismo registro por cobro.
- La boleta de honorarios de Pedro es manual y mensual, con el monto del resumen. La retención es una pregunta al contador.
- El F29 no se automatiza.
- Fuera: el % por cita o servicio, varios barberos, desplegar y tocar secretos.

## Asunciones pendientes de validar
1. **La organización de Fintoc es de la EIRL** y su Entity raíz recibe el 90 %. Pedro es un receptor (`settlement_recipient`, persona natural) creado por esa organización.
2. **Mercado Pago single-seller queda detrás de `ONLINE_PAYMENTS_PROVIDER`**: prohibido en producción y vigente solo en desarrollo, sandbox y para terminar pagos existentes. No se borra el código de SPEC-35.
3. **Redondeo del 10 %** al peso más cercano y .5 sube, con montos `flat` calculados por el server. Bajo $5 la plataforma recibe $0 y el split lleva una sola entrada.
4. **La base es el `amount` de la sesión.** Con gift card, solo el resto. La venta de la gift card ya llevó su 10 %.
5. **Las gift cards vendidas en línea también se reparten 90/10.**
6. **La seña por transferencia y los cobros en el local no se reparten.** Su 10 % solo se calcula "por liquidar" si el acuerdo lo incluye (`PLATFORM_FEE_APPLIES_OFFLINE`, apagado por defecto).
7. **Los receptores se dan de alta con un script del server** (`npm run fintoc:recipient`) a partir de un archivo local fuera del repo. El panel solo muestra el estado y no hay un formulario de datos bancarios en la web.
8. Si la retención restante es menor que el mínimo de 10 min de Fintoc, **la retención se extiende** hasta el vencimiento de la sesión.
9. **Una boleta por cobro** (seña, resto y venta de gift card por separado). La parte de una cita pagada con gift card no lleva otra boleta.
10. **El voucher vale como boleta solo con tarjeta o Apple Pay, desde el 01-01-2027 y solo si Fintoc lo confirma** (B-6). Las transferencias por Fintoc siempre van a boleta manual.
11. Una boleta manual se marca emitida con el folio **opcional**. [Deshacer] solo funciona el mismo día. Se avisa a diario si hay boletas pendientes por más de 3 días.
12. Los reembolsos de cobros con voucher no piden nota de crédito manual: los maneja el emisor del voucher.
13. En la fase 1 el cliente ve "Pagado con Fintoc · N° de operación" y, si la boleta manual tiene folio, "Boleta N° <folio>". No se le envía un PDF de boleta.
14. Contracargos: solo alerta y marca. El 10 % no se revierte automáticamente hasta confirmarlo (B-4).
15. **Proveedor DTE recomendado para la fase 2: LibreDTE (edición alojada con API)**; la alternativa es OpenFactura. Precios por cotizar.
16. Las alertas de cobros (receptor no operativo, `split_not_available`, contracargos) van al super admin y a Pedro (`PLATFORM_ALERT_EMAIL`).
17. El adaptador de Fintoc es HTTP propio, con `fetchImpl` inyectable para los tests. El SDK `fintoc` se usa, como mucho, para verificar la firma de los webhooks.

## Dependencias
- **SPEC-35** (obligatoria): retención, estados de pago, webhook, conciliación y reembolso. Esta spec cambia el proveedor.
- **SPEC-37**: Pagos, Rendición y `TaxDocumentProvider` (se agrega la clasificación voucher / boleta manual y el registro `taxDoc` con `source`).
- **SPEC-56**: la seña por transferencia confirmada genera una boleta manual por emitir.
- **SPEC-60**: gift cards en línea con split y boleta en la venta.
- **SPEC-38**: tarifa de servicio (no cambia).
- **SPEC-34**: permisos, bandeja de alertas y auditoría.
- **SPEC-67**: situación de Ricorp SpA (migración del receptor).
