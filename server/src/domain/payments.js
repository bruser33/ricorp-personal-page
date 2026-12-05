/* Pago en línea de la cita con Mercado Pago Checkout Pro (SPEC-35).

   - La preferencia se arma en el server con el total de la cita (RN-02); el client solo
     recibe el `init_point` y redirige.
   - El estado del pago SOLO cambia con lo que responde el API de Mercado Pago (RN-07): el
     webhook trae un id, no un estado; los `?pago=` de la vuelta no se creen.
   - Idempotencia: PaymentEvent con índice único (pago, estado) + transiciones monótonas
     (nunca se vuelve de "pagado" a uno de antes).
   - Tres caminos llegan a `applyPayment`: el webhook, la conciliación periódica y la
     página de la cita (si el webhook se perdió o Render estaba dormido). */
import mongoose from 'mongoose';
import { Appointment, FINAL, PaymentEvent, SlotLock } from '../models/index.js';
import { HttpError } from '../lib/errors.js';
import { isDuplicateKey, withTransaction } from '../lib/db.js';
import { createMercadoPagoClient, mpMode, verifySignature } from '../lib/mercadopago.js';
import { CL_INSTITUTIONS, verifyFintocSignature } from '../lib/fintoc.js';
import { buildSplit, fintocNet, splitMatches } from './split.js';
import { resolveProvider } from './onlineProvider.js';
import { SPLIT_BLOCKING_ERRORS } from './fintocStatus.js';
import { createTaxDocumentProvider } from '../lib/taxDocuments.js';
import { slotsFor } from './availability.js';
import { formatLong, wallClock } from './time.js';
import { PAY_OPEN, PAYMENT_HOLD_MIN } from './agenda.js';
import { REVERT_ON_PAYMENT } from './loyalty.js';
import { GC_PREFIX, payableCLP } from './giftcards.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const { ObjectId } = mongoose.Types;

export const WEBHOOK_PATH = '/api/payments/mp/webhook';
/* SPEC-70: webhook de Fintoc (firma Fintoc-Signature sobre el cuerpo crudo). */
export const FINTOC_WEBHOOK_PATH = '/api/payments/fintoc/webhook';
/* Fintoc exige expires_at ≥ ahora + 10 min (RN-05). */
export const FINTOC_MIN_EXPIRY_MIN = 10;
/* RN-06: si el pago queda "en proceso" la retención se extiende hasta 2 h desde que empezó. */
export const IN_PROCESS_HOLD_MIN = 120;
/* Medios diferidos (efectivo en puntos de pago, cajeros, transferencias offline). */
export const EXCLUDED_PAYMENT_TYPES = ['ticket', 'atm', 'bank_transfer'];
/* Estados del pago una vez aprobado (monótonos). */
const PAY_CLOSED = ['pagado', 'reembolso_pendiente', 'reembolso_en_curso', 'reembolsado', 'contracargo'];
/* SPEC-70: estado del Payment Intent de Fintoc → estado al estilo Mercado Pago (applyEvent es uno solo). */
export const FINTOC_STATUS_MAP = { succeeded: 'approved', created: 'in_process', in_progress: 'in_process', pending: 'in_process', requires_action: 'in_process', failed: 'rejected', rejected: 'rejected', expired: 'rejected' };
const sameSplit = splitMatches;
const VIEW_SYNC_MS = 5000;

const oid = (s) => (ObjectId.isValid(String(s)) && String(new ObjectId(String(s))) === String(s) ? new ObjectId(String(s)) : null);
const money = (n) => `$${Number(n || 0).toLocaleString('es-CL')}`;
const isHttps = (u) => /^https:\/\//i.test(String(u || ''));

/* SPEC-37: comisión y neto recibido según el API de Mercado Pago (`fee_details`,
   `transaction_details.net_received_amount`). Sin datos → comisión 0 y neto = monto. */
export function mpFees(p) {
  const amount = Math.round(Number(p?.transaction_amount) || 0);
  const fee = Array.isArray(p?.fee_details) ? Math.round(p.fee_details.reduce((acc, f) => acc + (f?.fee_payer && f.fee_payer !== 'collector' ? 0 : Number(f?.amount) || 0), 0)) : 0;
  const rawNet = p?.transaction_details?.net_received_amount;
  const net = rawNet === null || rawNet === undefined || !Number.isFinite(Number(rawNet)) ? amount - fee : Math.round(Number(rawNet));
  return { feeCLP: fee, netCLP: net };
}

export function createPayments({ agenda, env = {}, clock = Date.now, logger = console, adminInbox = null, frontUrl = 'http://localhost:5173', fetchImpl = fetch, taxProvider = null, loyalty = null, giftCards = null, provider = null, fintoc = null, fintocStatus = null, taxRecords = null }) {
  /* SPEC-70 RN-04: proveedor activo para COBROS NUEVOS. Mercado Pago sigue terminando sus pagos
     existentes (webhook, conciliación, reembolso) aunque el activo sea Fintoc (CB-16). */
  const active = provider || resolveProvider(env, logger).provider;
  const fintocSecret = String(env.FINTOC_WEBHOOK_SECRET || '');
  const fintocReady = Boolean(fintoc?.configured);
  /* SPEC-37: quién respalda la venta (voucher MP o boleta manual), según SII_TAX_PROVIDER. */
  const tax = taxProvider || createTaxDocumentProvider(env, logger);
  const token = String(env.MP_ACCESS_TOKEN || '');
  const secret = String(env.MP_WEBHOOK_SECRET || '');
  const mp = createMercadoPagoClient({ accessToken: token, fetchImpl, baseUrl: env.MP_API_BASE || undefined });
  /* `mpReady`: hay token de Mercado Pago (para terminar pagos de MP). `ready`: se pueden crear cobros nuevos. */
  const mpReady = Boolean(token);
  const ready = active === 'mercadopago' ? mpReady : active === 'fintoc' ? fintocReady : false;
  const site = String(env.PUBLIC_SITE_URL || frontUrl).replace(/\/$/, '');
  const apiPublic = String(env.API_PUBLIC_URL || '').replace(/\/$/, '');
  const notificationUrl = String(env.MP_NOTIFICATION_URL || (apiPublic ? apiPublic + WEBHOOK_PATH : ''));
  const lastViewSync = new Map();
  if (fintocReady && !fintocSecret) logger.warn?.('[fintoc] FINTOC_WEBHOOK_SECRET vacío: los webhooks se rechazan; la conciliación sigue cubriendo los pagos');
  if (mpReady && !secret) logger.warn?.('[mp] MP_WEBHOOK_SECRET vacío: los webhooks se rechazan (401); la conciliación sigue cubriendo los pagos');

  const info = () => ({ configured: mpReady, mode: mpMode(token), ready: active === 'mercadopago' && mpReady });
  const isFintoc = (pay) => pay?.provider === 'fintoc';
  const label = (pay) => (isFintoc(pay) ? 'Fintoc' : 'Mercado Pago');

  async function alert(kind, title, body, appt = null) {
    await adminInbox?.notify({ kind, title, body, appointmentId: appt?._id ?? null, professionalId: appt?.professionalId ?? null, path: 'citas/' });
  }

  /* ─── Crear la preferencia (POST /api/wstyle/appointments/:id/checkout) */
  async function checkout(id, user) {
    if (active === 'fintoc') return checkoutFintoc(id, user);
    if (active !== 'mercadopago' || !mpReady) throw new HttpError(503, 'payments_not_configured', 'El pago en línea no está disponible. Puedes pagar en el local.');
    const b = await agenda.business();
    const { appt, role } = await agenda.load(id, user);
    /* Solo el dueño de la cita paga; para cualquier otro la cita "no existe". */
    if (role !== 'client') throw new HttpError(404, 'not_found', 'No encontramos esta cita');
    const now = clock();
    if (appt.payment?.method === 'online' && PAY_CLOSED.includes(appt.payment?.status)) throw new HttpError(409, 'already_paid', 'Esta cita ya está pagada.');
    if (appt.status !== 'pendiente_pago') throw new HttpError(409, 'invalid_transition', 'Esta cita ya no espera un pago. Recarga para ver el estado actual.', { reason: 'bad_state' });
    if (appt.payment?.status === 'en_proceso') throw new HttpError(409, 'payment_in_process', 'Tu pago está en proceso. Espera la respuesta de Mercado Pago.');
    if (!(appt.expiresAt?.getTime() > now)) throw new HttpError(409, 'hold_expired', 'Se acabó el tiempo para pagar esta reserva. Reserva de nuevo.');
    if (!agenda.paymentOptions(b).online) throw new HttpError(409, 'payment_unavailable', 'El pago en línea no está disponible. Puedes pagar en el local.');

    const bumped = await Appointment.findOneAndUpdate({ _id: appt._id }, { $inc: { 'payment.attempts': 1 } }, { new: true, projection: { 'payment.attempts': 1 } });
    const attempt = bumped?.payment?.attempts ?? 1;
    const w = wallClock(appt.startsAt.getTime(), b.timezone);
    const back = (r) => `${site}/wstyle/cita/?id=${appt._id}&pago=${r}`;
    const preference = {
      items: [{
        id: appt.serviceSnapshot?.slug || 'servicio',
        title: `${appt.serviceSnapshot?.name || 'Servicio'} · WS Style · ${w.date.split('-').reverse().join('-')} ${w.time}`,
        quantity: 1,
        /* SPEC-60 RN-07: con gift card, solo el resto. */
        unit_price: payableCLP(appt),
        currency_id: 'CLP',
      }],
      payer: { email: appt.customerSnapshot?.email || user.email },
      external_reference: String(appt._id),
      back_urls: { success: back('approved'), failure: back('failure'), pending: back('pending') },
      expires: true,
      expiration_date_from: new Date(now).toISOString(),
      expiration_date_to: appt.expiresAt.toISOString(),
      payment_methods: { excluded_payment_types: EXCLUDED_PAYMENT_TYPES.map((x) => ({ id: x })), installments: 1 },
      statement_descriptor: 'WSSTYLE',
      metadata: { appointment_id: String(appt._id) },
    };
    /* Mercado Pago exige URLs públicas: con el front en http://localhost no acepta `auto_return`
       y no puede llamar a un webhook en localhost (en local se usa un túnel → MP_NOTIFICATION_URL;
       sin túnel, la conciliación y la página de la cita traen el resultado igual). */
    if (isHttps(site)) preference.auto_return = 'approved';
    if (isHttps(notificationUrl)) preference.notification_url = notificationUrl;

    try {
      const pref = await mp.createPreference(preference, { idempotencyKey: `wsstyle-${appt._id}-${attempt}` });
      await Appointment.updateOne({ _id: appt._id }, { $set: { 'payment.preferenceId': String(pref.id || '') }, $unset: { 'payment.lastError': 1 } });
      logger.log(`[mp] preferencia ${pref.id} · cita ${appt._id} · intento ${attempt}`);
      return { initPoint: pref.init_point, preferenceId: String(pref.id || ''), holdUntil: appt.expiresAt.toISOString() };
    } catch (err) {
      logger.error(`[mp] preferencia falló · cita ${appt._id}: ${err.status ?? ''} ${err.message}`);
      await Appointment.updateOne({ _id: appt._id }, { $set: { 'payment.lastError': String(err.message).slice(0, 200) } });
      throw new HttpError(502, 'payment_provider_error', 'No pudimos abrir Mercado Pago. Reintenta o elige pagar en el local.');
    }
  }

  /* ─── Transacción sobre la cita que puede no cambiar nada (null = no-op). */
  async function txn(apptId, fn) {
    for (let i = 0; ; i++) {
      try {
        return await withTransaction(async (session) => {
          const a = await Appointment.findById(apptId).session(session);
          if (!a) return null;
          const from = a.status;
          const payBefore = a.payment?.status;
          const r = await fn(a, session);
          if (!r) return null;
          /* SPEC-57 RN-06: pago reembolsado o contracargo → se revierten los puntos de la cita (una vez). */
          if (loyalty && payBefore !== a.payment?.status && REVERT_ON_PAYMENT.includes(a.payment?.status)) {
            await loyalty.revertForAppointment(a, { session, reason: a.payment.status === 'contracargo' ? 'Contracargo del pago en línea' : 'Pago reembolsado' });
          }
          a.history.push({ at: new Date(clock()), from, to: a.status, by: r.by || 'system', byUserId: r.byUserId, reason: r.reason });
          await a.save({ session });
          return { ...r, appt: a };
        }, logger).then(async (r) => {
          /* SPEC-60 RN-06: cita caída o pago reembolsado → la gift card recupera lo aplicado. */
          if (r && giftCards && (await giftCards.afterChange(r.appt))) r.appt.giftCard.status = 'revertida';
          return r;
        });
      } catch (err) {
        if (err?.name === 'VersionError' && i < 3) continue;
        throw err;
      }
    }
  }

  /* RN-08: solo se reactiva una cita que canceló el sistema por falta de pago y cuya hora sigue
     en el futuro. Si la canceló alguien (cliente, barbero, admin) el dinero se devuelve. */
  const cancelledForPayment = (a) => a.status === 'cancelada' && a.history.at(-1)?.by === 'system' && /pago no completado/i.test(a.history.at(-1)?.reason || '');

  /* ─── Aplica un pago obtenido del API de Mercado Pago (RN-07). */
  async function applyPayment(p, via) {
    const mpId = String(p?.id ?? '');
    const status = String(p?.status ?? '');
    if (!mpId || !status) return 'invalid';
    /* SPEC-60: la compra de una gift card lleva external_reference = gc:<id>. */
    if (String(p.external_reference || '').startsWith(GC_PREFIX)) {
      if (!giftCards) return 'orphan';
      return giftCards.applyPayment(p, via);
    }
    const b = await agenda.business();
    const _id = oid(p.external_reference);
    const appt = _id ? await Appointment.findOne({ _id, businessId: b._id }).lean() : null;
    /* SPEC-38: el monto es el total de la cita (incluye la tarifa de servicio).
       SPEC-60 RN-07: menos la parte cubierta por gift card. */
    const amountOk = appt && p.currency_id === 'CLP' && Math.round(Number(p.transaction_amount)) === payableCLP(appt);

    /* Idempotencia: el primero que inserta el evento lo procesa; los demás son repeticiones. */
    let event;
    try {
      event = await PaymentEvent.create({ businessId: b._id, appointmentId: appt?._id, mpPaymentId: mpId, status, amount: Number(p.transaction_amount) || 0, currency: p.currency_id, via });
    } catch (err) {
      if (isDuplicateKey(err)) return 'duplicate';
      throw err;
    }

    try {
      const outcome = await applyEvent({ b, appt, p, mpId, status, amountOk });
      await PaymentEvent.updateOne({ _id: event._id }, { outcome });
      return outcome;
    } catch (err) {
      /* Sin aplicar → se borra el evento para que el reintento (de Mercado Pago o la conciliación) lo procese. */
      await PaymentEvent.deleteOne({ _id: event._id }).catch(() => {});
      throw err;
    }
  }

  /* `fx` (SPEC-70): datos del pago de Fintoc ya verificados (split aplicado, medio, comisión). */
  async function applyEvent({ b, appt, p, mpId, status, amountOk, fx = null, mismatch = null }) {
    const now = clock();
    const lbl = fx ? 'Fintoc' : 'Mercado Pago';
    if (!appt) {
      if (status === 'approved') await alert('payment_orphan', `Pago sin cita en ${lbl} (${money(p.transaction_amount)})`, `El pago ${mpId} no corresponde a ninguna cita. Revísalo en ${lbl} y reembólsalo desde allá si corresponde.`);
      return 'orphan';
    }
    if (!amountOk) {
      /* CB-07: monto o moneda distintos → nunca se marca pagado. */
      if (status === 'approved') {
        if (mismatch) await alert('payment_mismatch', `Pago de Fintoc que no calza (${mismatch}): ${money(p.transaction_amount)} ${p.currency_id || ''}`, `${appt.customerSnapshot?.name || 'Cliente'} · ${formatLong(appt.startsAt.getTime(), b.timezone)} · pago ${mpId}. No se marcó como pagada: revisa el pago en el dashboard de Fintoc.`, appt);
        else await alert('payment_mismatch', `Pago con monto distinto: ${money(p.transaction_amount)} ${p.currency_id || ''} (cita ${money(payableCLP(appt))})`, `${appt.customerSnapshot?.name || 'Cliente'} · ${formatLong(appt.startsAt.getTime(), b.timezone)} · pago ${mpId}. No se marcó como pagada.`, appt);
      }
      return 'mismatch';
    }

    if (status === 'approved') return approve({ b, appt, mpId, now, p, fx });

    if (['pending', 'in_process', 'authorized'].includes(status)) {
      const r = await txn(appt._id, (a) => {
        const pay = a.payment;
        if (!PAY_OPEN.includes(pay.status) || a.status !== 'pendiente_pago') return null;
        if (pay.status === 'en_proceso' && pay.mpPaymentId === mpId) return null;
        pay.status = 'en_proceso';
        pay.mpPaymentId = mpId;
        pay.mpStatus = status;
        const start = (pay.holdStartedAt || a.createdAt || new Date(now)).getTime();
        a.expiresAt = new Date(Math.max(a.expiresAt?.getTime() || 0, start + IN_PROCESS_HOLD_MIN * MIN));
        return { reason: `Pago en proceso en ${lbl}` };
      });
      return r ? 'in_process' : 'ignored';
    }

    if (['rejected', 'cancelled'].includes(status)) {
      const r = await txn(appt._id, (a) => {
        const pay = a.payment;
        if (!PAY_OPEN.includes(pay.status) || a.status !== 'pendiente_pago') return null;
        /* Un rechazo atrasado de otro intento no pisa un pago que sigue en proceso. */
        if (pay.status === 'en_proceso' && pay.mpPaymentId && pay.mpPaymentId !== mpId) return null;
        if (pay.status === 'rechazado' && pay.mpPaymentId === mpId) return null;
        pay.status = 'rechazado';
        pay.mpPaymentId = mpId;
        pay.mpStatus = status;
        /* RN-05: reintentar usa el vencimiento original. */
        const start = (pay.holdStartedAt || a.createdAt || new Date(now)).getTime();
        a.expiresAt = new Date(start + PAYMENT_HOLD_MIN * MIN);
        return { reason: status === 'rejected' ? `Pago rechazado en ${lbl}` : `Pago cancelado en ${lbl}` };
      });
      return r ? 'rejected' : 'ignored';
    }

    if (status === 'refunded') {
      let inFlight = false;
      const r = await txn(appt._id, (a) => {
        const pay = a.payment;
        const dup = pay.duplicates?.find((d) => d.mpPaymentId === mpId);
        if (dup) {
          if (dup.status === 'reembolsado') return null;
          inFlight = Boolean(dup.refundInFlight);
          dup.status = 'reembolsado';
          dup.refundedAt = new Date(now);
          return { reason: `Pago duplicado ${mpId} reembolsado` };
        }
        if (pay.mpPaymentId !== mpId || pay.status === 'reembolsado') return null;
        inFlight = Boolean(pay.refundInFlight);
        pay.status = 'reembolsado';
        pay.mpStatus = status;
        pay.refundedAt = new Date(now);
        pay.refundError = undefined;
        return { reason: 'Reembolso total en Mercado Pago' };
      });
      /* Si el reembolso lo pidió el panel, el correo lo manda el panel (uno solo). */
      if (r && !inFlight) {
        await agenda.notify(b, r.appt, 'client', 'refunded');
        if (!FINAL.includes(r.appt.status)) await alert('payment_refunded_outside', 'Reembolso hecho desde Mercado Pago', `La cita de ${r.appt.customerSnapshot?.name || 'Cliente'} (${formatLong(r.appt.startsAt.getTime(), b.timezone)}) sigue activa pero su pago fue reembolsado.`, r.appt);
      }
      return r ? 'refunded' : 'ignored';
    }

    if (status === 'charged_back') {
      /* RN-10: alerta; la cita no cambia de estado. */
      const r = await txn(appt._id, (a) => {
        if (a.payment.mpPaymentId !== mpId || a.payment.status === 'contracargo') return null;
        a.payment.status = 'contracargo';
        a.payment.mpStatus = status;
        /* SPEC-37: la rendición lo descuenta en el mes del contracargo. */
        a.payment.chargebackAt = new Date(now);
        return { reason: 'Contracargo en Mercado Pago' };
      });
      await alert('payment_chargeback', `Contracargo de ${money(p.transaction_amount)}`, `${appt.customerSnapshot?.name || 'Cliente'} desconoció el pago ${mpId} (${formatLong(appt.startsAt.getTime(), b.timezone)}). Revísalo en Mercado Pago.`, appt);
      return r ? 'charged_back' : 'alerted';
    }

    if (status === 'in_mediation') {
      await alert('payment_dispute', 'Pago en disputa en Mercado Pago', `Pago ${mpId} · ${appt.customerSnapshot?.name || 'Cliente'}. Revisa el reclamo en Mercado Pago.`, appt);
      return 'alerted';
    }
    return 'ignored';
  }

  /* RN-04 / RN-08 / CB-08 */
  async function approve({ b, appt, mpId, now, p = {}, fx = null }) {
    /* SPEC-70: con Fintoc el neto es la parte de la barbería menos la comisión de Fintoc (no el bruto). */
    const fees = fx ? fintocNet({ amountCLP: p.transaction_amount, split: fx.split, feeCLP: fx.feeCLP }) : mpFees(p);
    const lbl = fx ? 'Fintoc' : 'Mercado Pago';
    /* SPEC-37: el respaldo se fija al aprobarse (voucher MP con el modelo voucher; con el
       manual queda "sin respaldo" hasta registrar la boleta). */
    /* SPEC-70: con Fintoc el respaldo vive en TaxRecord (voucher / boleta manual, RN-15): no se usa taxDoc. */
    const backing = () => (fx ? { taxModel: tax.id, taxDoc: null } : { taxModel: tax.id, taxDoc: tax.automaticFor({ channel: 'online', mpPaymentId: mpId, amountCLP: Math.round(Number(p.transaction_amount) || 0), at: new Date(now) }) });
    const paid = (a, reason) => {
      if (a.pricing) a.pricing.paymentMethod = 'online';
      a.payment.method = 'online';
      a.payment.status = 'pagado';
      a.payment.mpPaymentId = mpId;
      a.payment.mpStatus = 'approved';
      /* SPEC-70 CB-13: la fecha del pago aprobado (Fintoc), no la de proceso del webhook. */
      a.payment.paidAt = new Date(fx?.paidAt || now);
      a.payment.lastError = undefined;
      a.payment.mpFeeCLP = fees.feeCLP;
      a.payment.mpNetCLP = fees.netCLP;
      if (p.payment_type_id) a.payment.mpPaymentType = String(p.payment_type_id);
      /* SPEC-70 RN-07: el reparto real se congela al aprobar (no lo reescribe un cambio de receptor). */
      if (fx) {
        a.payment.provider = 'fintoc';
        a.payment.split = { ...fx.split, paymentIntentId: mpId, paymentType: fx.paymentType, fintocFeeCLP: fx.feeCLP };
      }
      /* SPEC-60 RN-05: pagada en línea → lo aplicado de la gift card queda confirmado. */
      if (a.giftCard?.status === 'reservada') {
        a.giftCard.status = 'confirmada';
        a.giftCard.confirmedAt = new Date(now);
      }
      const { taxModel, taxDoc } = backing();
      a.payment.taxModel = taxModel;
      /* Una venta, un respaldo: si la cita traía una boleta de un cobro en el local, el pago en
         línea no la pisa (el panel lo muestra como diferencia a revisar). */
      if (taxDoc && !a.payment.taxDoc?.kind) a.payment.taxDoc = taxDoc;
      return { reason };
    };
    let r;
    let giftShort = false;
    try {
      r = await txn(appt._id, async (a, session) => {
        const pay = a.payment;
        if (PAY_CLOSED.includes(pay.status) && pay.method === 'online') {
          if (pay.mpPaymentId === mpId || pay.duplicates?.some((d) => d.mpPaymentId === mpId)) return null;
          /* CB-08: la cita ya estaba pagada → este segundo pago se devuelve. */
          const { taxModel, taxDoc } = backing();
          pay.duplicates = [...(pay.duplicates || []), { ...(fx ? { provider: 'fintoc', ...(fx.paymentType ? { paymentType: fx.paymentType } : {}) } : {}), mpPaymentId: mpId, amountCLP: Math.round(Number(p.transaction_amount)) || a.pricing.totalCLP, status: 'reembolso_pendiente', paidAt: new Date(fx?.paidAt || now), mpFeeCLP: fees.feeCLP, mpNetCLP: fees.netCLP, taxModel, ...(taxDoc ? { taxDoc } : {}) }];
          return { reason: `Pago duplicado ${mpId}: queda para reembolso`, kind: 'duplicate' };
        }
        if (a.status === 'pendiente_pago') {
          a.status = 'pendiente';
          a.expiresAt = new Date(agenda.confirmDeadline(b, a.startsAt.getTime(), now));
          return { ...paid(a, `Pago aprobado en ${lbl}`), kind: 'paid' };
        }
        if (a.status === 'cancelada' || a.status === 'expirada') {
          if (cancelledForPayment(a) && a.startsAt.getTime() > now) {
            /* RN-08: pago tardío con la hora libre → la cita vuelve. Si la hora ya es de otro,
               el índice único de SlotLock lo detecta y se aborta la transacción. */
            await SlotLock.insertMany(
              slotsFor(a.startsAt.getTime(), a.serviceSnapshot.durationMin, a.location?.travelBufferMin || 0).map((t) => ({ businessId: b._id, professionalId: a.professionalId, slotStart: new Date(t), appointmentId: a._id, kind: 'main' })),
              { session, ordered: true }
            );
            /* SPEC-60: su gift card se devolvió al cancelarse; se vuelve a aplicar (si ya no alcanza, se avisa). */
            if (giftCards && a.giftCard?.status === 'revertida' && !(await giftCards.reapply(session, a, now))) giftShort = true;
            a.status = 'pendiente';
            a.expiresAt = new Date(agenda.confirmDeadline(b, a.startsAt.getTime(), now));
            return { ...paid(a, 'Pago aprobado después del plazo: la hora seguía libre'), kind: 'paid' };
          }
          paid(a);
          a.payment.status = 'reembolso_pendiente';
          return { reason: 'Pago aprobado con la cita ya cancelada: queda para reembolso', kind: 'late' };
        }
        /* Cita activa (p.ej. pasó a pagar en el local y llegó un pago de un intento anterior). */
        return { ...paid(a, 'Pago en línea aprobado'), kind: 'paid_active' };
      });
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
      r = await txn(appt._id, (a) => {
        if (PAY_CLOSED.includes(a.payment.status)) return null;
        paid(a);
        a.payment.status = 'reembolso_pendiente';
        return { reason: 'Pago aprobado tarde y la hora ya la tomó otro: queda para reembolso', kind: 'late' };
      });
    }
    if (!r) return 'ignored';
    const a = r.appt;
    /* SPEC-70 RN-14: un respaldo por cobro (fuera de la transacción: nunca bloquea la cita). */
    if (fx && taxRecords && ['paid', 'paid_active', 'late'].includes(r.kind)) await taxRecords.recordOnline({ appt: a, paymentId: mpId, paymentType: fx.paymentType, provider: 'fintoc', amountCLP: Math.round(Number(p.transaction_amount) || 0), at: fx.paidAt || now });
    const who = `${a.customerSnapshot?.name || 'Cliente'} · ${a.serviceSnapshot?.name || ''} · ${formatLong(a.startsAt.getTime(), b.timezone)}`;
    if (r.kind === 'paid') await Promise.all([agenda.notify(b, a, 'client', 'received'), agenda.notify(b, a, 'barber', 'new')]);
    if (giftShort) await alert('giftcard_reapply_failed', `Gift card sin saldo en una cita reactivada`, `${who}. El pago llegó tarde y la cita volvió, pero la gift card ${a.giftCard?.code || ''} ya no tiene saldo para cubrir ${money(a.giftCard?.amountCLP)}. Cobra la diferencia en el local.`, a);
    if (r.kind === 'late') await alert('payment_late', `Pago tardío por reembolsar: ${money(payableCLP(a))}`, `${who}. El pago llegó con la cita ya cancelada y la hora ocupada. Reembólsalo desde la ficha de la cita.`, a);
    if (r.kind === 'duplicate') await alert('payment_duplicate', `Pago duplicado por reembolsar: ${money(payableCLP(a))}`, `${who}. La cita se pagó dos veces (pago ${mpId}${fx ? ', Fintoc' : ''}). Reembolsa el segundo desde la ficha de la cita.`, a);
    return r.kind;
  }

  /* ─── SPEC-70: cobro con Fintoc Split ─────────────────────────────────────────────────────────
     Checkout Session con `split` (RN-01/02), nunca sin él (RN-03), con expires_at ≥ ahora + 10 min
     (RN-05). El pago se marca solo con lo que devuelve el API de Fintoc (RN-06) y entra por el
     mismo applyEvent de SPEC-35 (idempotencia, retención, pago tardío, duplicados). */
  async function splitUnavailable(reason) {
    await fintocStatus?.alertOnce(reason || 'not_configured');
    return new HttpError(503, 'split_unavailable', 'El pago en línea no está disponible. Puedes pagar en el local.', { reason: reason || 'not_configured' });
  }

  async function checkoutFintoc(id, user) {
    const avail = fintocReady && fintocStatus ? await fintocStatus.ensureFresh() : { ok: false, reason: 'not_configured' };
    if (!avail.ok) throw await splitUnavailable(avail.reason);
    const b = await agenda.business();
    let { appt, role } = await agenda.load(id, user);
    if (role !== 'client') throw new HttpError(404, 'not_found', 'No encontramos esta cita');
    const now = clock();
    const guard = (a) => {
      if (a.payment?.method === 'online' && PAY_CLOSED.includes(a.payment?.status)) throw new HttpError(409, 'already_paid', 'Esta cita ya está pagada.');
      if (a.status !== 'pendiente_pago') throw new HttpError(409, 'invalid_transition', 'Esta cita ya no espera un pago. Recarga para ver el estado actual.', { reason: 'bad_state' });
      if (a.payment?.status === 'en_proceso') throw new HttpError(409, 'payment_in_process', 'Tu pago está en proceso. Espera la respuesta de Fintoc.');
      if (!(a.expiresAt?.getTime() > now)) throw new HttpError(409, 'hold_expired', 'Se acabó el tiempo para pagar esta reserva. Reserva de nuevo.');
    };
    guard(appt);
    if (!agenda.paymentOptions(b).online) throw new HttpError(409, 'payment_unavailable', 'El pago en línea no está disponible. Puedes pagar en el local.');

    /* RN-05: nunca dos sesiones vivas para la misma cita → se expira la anterior. Si ya no se puede
       expirar (terminada), se concilia primero por si ese pago ya entró. */
    const prev = appt.payment?.fintoc?.checkoutSessionId;
    if (prev) {
      try {
        await fintoc.expireCheckoutSession(prev);
      } catch (err) {
        if (!(err.status >= 400 && err.status < 500)) {
          logger.error(`[fintoc] no se pudo expirar la sesión anterior · cita ${appt._id}: ${err.status ?? ''} ${err.message}`);
          throw new HttpError(502, 'payment_provider_error', 'No pudimos abrir Fintoc. Reintenta o elige pagar en el local.');
        }
        await reconcileFintocOne(appt._id, 'view').catch((e) => logger.error(`[fintoc] conciliación previa · cita ${appt._id}: ${e.message}`));
        ({ appt } = await agenda.load(id, user));
        guard(appt);
      }
    }

    const cfg = fintocStatus.config;
    const base = payableCLP(appt);
    const split = buildSplit({ base, percent: cfg.percent, rootId: cfg.rootId, platformId: cfg.platformId, autoFee: cfg.autoFee });
    const expiresAt = Math.max(appt.expiresAt.getTime(), now + FINTOC_MIN_EXPIRY_MIN * MIN);
    const bumped = await Appointment.findOneAndUpdate({ _id: appt._id }, { $inc: { 'payment.attempts': 1 } }, { new: true, projection: { 'payment.attempts': 1 } });
    const attempt = bumped?.payment?.attempts ?? 1;
    const back = (r) => `${site}/wstyle/cita/?id=${appt._id}&pago=${r}`;
    const session = {
      amount: base,
      currency: 'CLP',
      success_url: back('success'),
      cancel_url: back('cancel'),
      customer_email: appt.customerSnapshot?.email || user.email,
      metadata: { appointment_id: String(appt._id) },
      expires_at: new Date(expiresAt).toISOString(),
      split: split.entries,
    };
    try {
      const cs = await fintoc.createCheckoutSession(session, { idempotencyKey: `wsstyle-${appt._id}-${attempt}` });
      const sentSplit = { entries: split.entries, provider: 'fintoc', mode: fintoc.mode, checkoutSessionId: String(cs.id), platformEntityId: cfg.platformId, platformReceiver: cfg.receiver, rootEntityId: cfg.rootId, percent: split.percent, platformCLP: split.platformCLP, sellerCLP: split.sellerCLP };
      await Appointment.updateOne(
        { _id: appt._id },
        { $set: { 'payment.provider': 'fintoc', 'payment.fintoc.checkoutSessionId': String(cs.id), 'payment.fintoc.sentSplit': sentSplit, ...(expiresAt > appt.expiresAt.getTime() ? { expiresAt: new Date(expiresAt) } : {}) }, $unset: { 'payment.lastError': 1 } }
      );
      logger.log(`[fintoc] sesión ${cs.id} · cita ${appt._id} · intento ${attempt} · split ${split.sellerCLP}/${split.platformCLP}`);
      return { initPoint: cs.redirect_url, holdUntil: new Date(expiresAt).toISOString(), provider: 'fintoc' };
    } catch (err) {
      logger.error(`[fintoc] sesión falló · cita ${appt._id}: ${err.status ?? ''} ${err.code ?? ''}`);
      await Appointment.updateOne({ _id: appt._id }, { $set: { 'payment.lastError': String(err.code || err.message).slice(0, 200) } });
      if (SPLIT_BLOCKING_ERRORS.includes(err.code)) {
        await fintocStatus.latch(err.code);
        throw new HttpError(503, 'split_unavailable', 'El pago en línea no está disponible. Puedes pagar en el local.', { reason: err.code });
      }
      throw new HttpError(502, 'payment_provider_error', 'No pudimos abrir Fintoc. Reintenta o elige pagar en el local.');
    }
  }

  const fintocPaymentType = (pi) => {
    const t = String(pi?.payment_type || '').toLowerCase();
    if (t === 'card' && /apple/i.test(String(pi?.payment_type_options?.card?.wallet || pi?.payment_method?.card?.wallet || ''))) return 'apple_pay';
    return t || null;
  };

  /* RN-06: un Payment Intent leído del API de Fintoc → applyEvent. Estado, monto, moneda,
     split_applied (= el enviado) y metadata tienen que calzar; si no, no se marca pagado y se alerta. */
  async function applyFintoc(pi, via, { expectAppointmentId = null, expectGiftCardId = null } = {}) {
    const piId = String(pi?.id || '');
    const status = FINTOC_STATUS_MAP[String(pi?.status || '')];
    if (!piId || !status) return 'invalid';
    const meta = pi.metadata || {};
    /* Respaldo: si el Payment Intent no trae metadata, vale la de la sesión que lo originó. */
    const apptRef = meta.appointment_id || (!meta.gift_card_id ? expectAppointmentId : null);
    const giftRef = meta.gift_card_id || (!meta.appointment_id ? expectGiftCardId : null);
    if (giftRef && !apptRef) return giftCards?.applyFintoc ? giftCards.applyFintoc(pi, via, { expectGiftCardId }) : 'orphan';
    /* Sin metadata ni sesión conocida: no se consume el evento como huérfano (checkout_session.* o la
       conciliación lo resuelven con la cita de la sesión). */
    if (!apptRef) {
      logger.warn?.(`[fintoc] pago ${piId} sin metadata: se resolverá con la sesión`);
      return 'unresolved';
    }
    const b = await agenda.business();
    const _id = oid(apptRef);
    const appt = _id ? await Appointment.findOne({ _id, businessId: b._id }).lean() : null;
    let mismatch = null;
    const sent = appt?.payment?.fintoc?.sentSplit;
    if (appt) {
      if (expectAppointmentId && String(expectAppointmentId) !== String(appt._id)) mismatch = 'metadata';
      else if (pi.currency !== 'CLP') mismatch = 'moneda';
      else if (Math.round(Number(pi.amount)) !== payableCLP(appt)) mismatch = 'monto';
      else if (status === 'approved' && (!sent || !sameSplit(sent.entries, pi.split_applied))) mismatch = 'split';
    }
    const p = { id: piId, status, transaction_amount: Number(pi.amount) || 0, currency_id: pi.currency, external_reference: apptRef, payment_type_id: fintocPaymentType(pi) };
    let event;
    try {
      event = await PaymentEvent.create({ businessId: b._id, appointmentId: appt?._id, provider: 'fintoc', mpPaymentId: piId, status, amount: p.transaction_amount, currency: pi.currency, via });
    } catch (err) {
      if (isDuplicateKey(err)) return 'duplicate';
      throw err;
    }
    try {
      const paidAt = Date.parse(pi.transaction_date || pi.created_at || '') || null;
      const fx = sent
        ? {
            paidAt,
            paymentType: fintocPaymentType(pi),
            feeCLP: Number.isFinite(Number(pi.fee)) && pi.fee !== null ? Math.round(Number(pi.fee)) : null,
            split: { provider: 'fintoc', mode: sent.mode || fintoc?.mode || null, checkoutSessionId: sent.checkoutSessionId, platformEntityId: sent.platformEntityId, platformReceiver: sent.platformReceiver, rootEntityId: sent.rootEntityId, percent: sent.percent, platformCLP: sent.platformCLP, sellerCLP: sent.sellerCLP },
          }
        : { paidAt, paymentType: fintocPaymentType(pi), feeCLP: null, split: null };
      const outcome = await applyEvent({ b, appt, p, mpId: piId, status, amountOk: Boolean(appt) && !mismatch, fx, mismatch });
      await PaymentEvent.updateOne({ _id: event._id }, { outcome });
      return outcome;
    } catch (err) {
      await PaymentEvent.deleteOne({ _id: event._id }).catch(() => {});
      throw err;
    }
  }

  /* RN-08: estados del reembolso (refund.*), leídos del API de Fintoc. */
  async function applyFintocRefund(rf, via) {
    const rid = String(rf?.id || '');
    const st = String(rf?.status || '');
    const piId = String(rf?.resource_id || '');
    if (!rid || !st || !piId) return 'invalid';
    const b = await agenda.business();
    const appt = await Appointment.findOne({ businessId: b._id, $or: [{ 'payment.mpPaymentId': piId }, { 'payment.duplicates.mpPaymentId': piId }] }).lean();
    if (!appt) return giftCards?.applyFintocRefund ? giftCards.applyFintocRefund(rf, via) : 'orphan';
    let event;
    try {
      event = await PaymentEvent.create({ businessId: b._id, appointmentId: appt._id, provider: 'fintoc', mpPaymentId: rid, status: `refund_${st}`, amount: Number(rf.amount) || 0, currency: rf.currency, via });
    } catch (err) {
      if (isDuplicateKey(err)) return 'duplicate';
      throw err;
    }
    const now = clock();
    const failure = String(rf.failure_reason || rf.error_reason || 'Fintoc no pudo completar el reembolso').slice(0, 200);
    let outcome = 'ignored';
    let requestedByPanel = false;
    try {
      const r = await txn(appt._id, (a) => {
        const pay = a.payment;
        const dup = pay.duplicates?.find((d) => d.mpPaymentId === piId);
        if (dup) {
          if (st === 'succeeded') {
            if (dup.status === 'reembolsado') return null;
            dup.status = 'reembolsado';
            dup.refundedAt = new Date(now);
            dup.refundInFlight = false;
            dup.refundError = undefined;
            outcome = 'refunded';
            return { reason: `Pago duplicado ${piId} reembolsado en Fintoc` };
          }
          if (['failed', 'returned'].includes(st)) {
            dup.refundInFlight = false;
            dup.refundError = failure;
            /* El próximo intento usa otra clave de idempotencia (Fintoc repetiría este refund fallido). */
            dup.refundFailures = (dup.refundFailures || 0) + 1;
            outcome = 'refund_failed';
            return { reason: `Reembolso del pago duplicado ${piId} falló en Fintoc` };
          }
          return null;
        }
        if (pay.mpPaymentId !== piId) return null;
        requestedByPanel = Boolean(pay.fintoc?.refundId || pay.refundInFlight);
        if (st === 'succeeded') {
          if (pay.status === 'reembolsado') return null;
          /* Un contracargo ya devolvió la plata: un reembolso encima no cambia el estado; se avisa. */
          if (pay.status === 'contracargo') {
            outcome = 'refund_on_chargeback';
            return null;
          }
          pay.status = 'reembolsado';
          pay.mpStatus = 'refunded';
          pay.refundedAt = new Date(now);
          pay.refundError = undefined;
          pay.refundInFlight = false;
          if (pay.fintoc) pay.fintoc.refundStatus = st;
          /* RN-08: el 10 % queda revertido (la rendición lo resta en el mes del reembolso). */
          if (pay.split) pay.split.reversedAt = new Date(now);
          outcome = 'refunded';
          return { reason: 'Reembolso total en Fintoc' };
        }
        if (['failed', 'returned'].includes(st)) {
          /* Devuelto después de completado: la plata volvió a la cuenta. La spec no define el estado
             (queda "reembolsado"); se avisa para devolverla por otro medio. */
          if (st === 'returned' && pay.status === 'reembolsado') {
            outcome = 'refund_returned';
            return null;
          }
          if (!['reembolso_en_curso', 'reembolso_pendiente'].includes(pay.status)) return null;
          pay.status = 'reembolso_pendiente';
          pay.refundError = failure;
          pay.refundInFlight = false;
          if (pay.fintoc) {
            pay.fintoc.refundStatus = st;
            /* refundAttempts = reembolsos fallidos: el próximo intento lleva otra clave de idempotencia. */
            pay.fintoc.refundAttempts = (pay.fintoc.refundAttempts || 0) + 1;
          }
          outcome = 'refund_failed';
          return { reason: `Reembolso fallido en Fintoc: ${failure}` };
        }
        if (['pending', 'in_progress'].includes(st)) {
          if (!['reembolso_pendiente', 'pagado'].includes(pay.status)) return null;
          pay.status = 'reembolso_en_curso';
          pay.refundInFlight = false;
          pay.fintoc = { ...(pay.fintoc?.toObject?.() ?? pay.fintoc ?? {}), refundId: rid, refundStatus: st };
          outcome = 'refund_in_progress';
          return { reason: 'Reembolso en curso en Fintoc' };
        }
        return null;
      });
      if (r && outcome === 'refunded' && !r.appt.payment.duplicates?.some((d) => d.mpPaymentId === piId)) {
        await agenda.notify(b, r.appt, 'client', 'refunded');
        await taxRecords?.onRefund({ businessId: b._id, sourceKey: `online:${piId}`, at: now });
        if (!requestedByPanel && !FINAL.includes(r.appt.status)) await alert('payment_refunded_outside', 'Reembolso hecho desde Fintoc', `La cita de ${r.appt.customerSnapshot?.name || 'Cliente'} (${formatLong(r.appt.startsAt.getTime(), b.timezone)}) sigue activa pero su pago fue reembolsado.`, r.appt);
      }
      if (outcome === 'refund_returned') await alert('payment_refund_returned', 'Reembolso devuelto por el banco', `${appt.customerSnapshot?.name || 'Cliente'} · pago ${piId}: Fintoc informa que el reembolso ${rid} fue devuelto (la plata volvió a la cuenta de WS Style). El cliente no la recibió: devuélvesela por otro medio y revisa el dashboard de Fintoc.`, appt);
      if (outcome === 'refund_on_chargeback') await alert('payment_refund_on_chargeback', 'Reembolso sobre un contracargo', `${appt.customerSnapshot?.name || 'Cliente'} · pago ${piId}: Fintoc informó un reembolso de un pago que ya terminó en contracargo. Revísalo en el dashboard de Fintoc: el cliente podría haber recibido la plata dos veces.`, appt);
      if (r && outcome === 'refund_failed') await alert('payment_refund_failed', 'Reembolso fallido en Fintoc', `${r.appt.customerSnapshot?.name || 'Cliente'} · pago ${piId}: ${failure}. Puedes reintentarlo desde la ficha de la cita.`, r.appt);
      const final = r || ['refund_on_chargeback', 'refund_returned'].includes(outcome) ? outcome : 'ignored';
      await PaymentEvent.updateOne({ _id: event._id }, { outcome: final });
      return final;
    } catch (err) {
      await PaymentEvent.deleteOne({ _id: event._id }).catch(() => {});
      throw err;
    }
  }

  /* RN-09: disputas (contracargos de tarjeta). Alerta con el plazo; lost/expired → contracargo. La cita
     no cambia y el 10 % NO se revierte automáticamente (B-4). El cuerpo del evento ya viene firmado. */
  async function applyFintocDispute(d, st, via) {
    const piId = String(d?.payment_intent?.id ?? d?.payment_intent ?? d?.payment_intent_id ?? d?.resource_id ?? '');
    if (!piId || !st) return 'invalid';
    const b = await agenda.business();
    const appt = await Appointment.findOne({ businessId: b._id, $or: [{ 'payment.mpPaymentId': piId }, { 'payment.duplicates.mpPaymentId': piId }] }).lean();
    if (!appt) return giftCards?.applyFintocDispute ? giftCards.applyFintocDispute(d, st, via) : 'orphan';
    const onDuplicate = appt.payment?.mpPaymentId !== piId;
    /* Espíritu de RN-06: el cuerpo del evento viene firmado, pero no se le cree a ciegas. Fintoc no
       documenta un GET de disputas (revisado en docs.fintoc.com, dic-2026), así que se relee el Payment
       Intent: tiene que existir (404 → el webhook lo ignora), estar cobrado y calzar con el monto. */
    const livePi = await fintoc.getPaymentIntent(piId);
    const bodyAmount = d.amount === undefined || d.amount === null ? null : Math.round(Number(d.amount));
    const disputeMismatch = String(livePi?.id || '') !== piId || livePi.status !== 'succeeded' || (bodyAmount !== null && bodyAmount !== Math.round(Number(livePi.amount)));
    if (disputeMismatch) {
      await alert('payment_dispute_mismatch', 'Aviso de contracargo que no calza con el pago', `${appt.customerSnapshot?.name || 'Cliente'} · pago ${piId}: el aviso de disputa (${st}${bodyAmount !== null ? `, ${money(bodyAmount)}` : ''}) no calza con lo que informa Fintoc (${livePi?.status || '—'}, ${money(livePi?.amount)}). No se cambió nada; revísalo en el dashboard de Fintoc.`, appt);
      return 'mismatch';
    }
    try {
      await PaymentEvent.create({ businessId: b._id, appointmentId: appt._id, provider: 'fintoc', mpPaymentId: String(d.id || piId), status: `dispute_${st}`, amount: Number(d.amount ?? appt.payment?.split?.platformCLP + appt.payment?.split?.sellerCLP) || 0, currency: 'CLP', via });
    } catch (err) {
      if (isDuplicateKey(err)) return 'duplicate';
      throw err;
    }
    const now = clock();
    const rawDeadline = d.evidence_due_by ?? d.due_by ?? d.deadline ?? d.documentation_deadline ?? null;
    const deadline = rawDeadline && Number.isFinite(Date.parse(rawDeadline)) ? new Date(Date.parse(rawDeadline)) : null;
    const who = `${appt.customerSnapshot?.name || 'Cliente'} · ${formatLong(appt.startsAt.getTime(), b.timezone)} · pago ${piId}`;
    const notify = (title, body) => (fintocStatus ? fintocStatus.notifyAll({ kind: 'payment_dispute', title, body, path: 'citas/', appointmentId: appt._id }) : alert('payment_dispute', title, body, appt));
    /* Disputa sobre un pago duplicado: el pago vigente de la cita no cambia; solo se avisa. */
    if (onDuplicate) {
      const plazoD = deadline ? ` Plazo para enviar documentos: ${formatLong(deadline.getTime(), b.timezone)}.` : '';
      await notify(`Contracargo de un pago duplicado (${st})`, `${who}. Es el pago duplicado de la cita (el vigente es ${appt.payment?.mpPaymentId || '—'}).${plazoD} Responde la disputa en el dashboard de Fintoc (https://dashboard.fintoc.com).`);
      return 'alerted';
    }
    /* Un pago ya reembolsado no pasa a contracargo (la plata ya volvió): solo se avisa. */
    if (['lost', 'expired'].includes(st) && appt.payment?.status === 'reembolsado') {
      await notify(`Contracargo sobre un pago ya reembolsado (${st})`, `${who}. El pago ya estaba reembolsado; Fintoc informa la disputa como "${st}". Revisa en el dashboard de Fintoc que el cliente no reciba la plata dos veces.`);
      return 'alerted';
    }
    if (['lost', 'expired'].includes(st)) {
      await txn(appt._id, (a) => {
        if (a.payment.status === 'contracargo') return null;
        a.payment.status = 'contracargo';
        a.payment.mpStatus = 'charged_back';
        a.payment.chargebackAt = new Date(now);
        a.payment.dispute = { status: st, deadline: a.payment.dispute?.deadline || deadline, updatedAt: new Date(now) };
        return { reason: `Contracargo perdido en Fintoc (${st})` };
      });
      await notify(`Contracargo perdido: ${money(payableCLP(appt))}`, `${who}. La disputa terminó en "${st}". El 10 % de la plataforma no se revirtió automáticamente (pendiente de confirmar con Fintoc).`);
      return 'charged_back';
    }
    await Appointment.updateOne({ _id: appt._id }, { $set: { 'payment.dispute': { status: st, deadline: deadline || appt.payment?.dispute?.deadline || null, updatedAt: new Date(now) } } });
    const plazo = deadline ? ` Plazo para enviar documentos: ${formatLong(deadline.getTime(), b.timezone)}.` : '';
    await notify(`Contracargo: ${st === 'waiting_documentation' ? 'esperando documentos' : st === 'in_review' ? 'en revisión' : st === 'won' ? 'ganado' : st}`, `${who}.${plazo} Responde la disputa en el dashboard de Fintoc (https://dashboard.fintoc.com).`);
    return 'alerted';
  }

  /* ─── Webhook de Fintoc (POST /api/payments/fintoc/webhook). Devuelve [status, body]. La firma se
     valida sobre el cuerpo CRUDO (req.rawBody); el estado se lee del API, nunca del cuerpo (RN-06). */
  async function fintocWebhook(req) {
    const v = verifyFintocSignature({ secret: fintocSecret, header: req.get('fintoc-signature'), rawBody: req.rawBody, now: clock() });
    if (!v.ok) {
      logger.warn?.(`[fintoc] webhook rechazado: firma inválida (${v.reason})`);
      return [400, { ok: false, error: 'invalid_signature' }];
    }
    if (!fintocReady) return [200, { ok: true, ignored: true }];
    const type = String(req.body?.type || '');
    const data = req.body?.data || {};
    let out = 'ignored';
    try {
      if (type.startsWith('payment_intent.') && data.id) {
        out = await applyFintoc(await fintoc.getPaymentIntent(data.id), 'webhook');
      } else if (type.startsWith('checkout_session.') && data.id) {
        const cs = await fintoc.getCheckoutSession(data.id);
        const piId = cs.payment_resource?.payment_intent?.id;
        if (piId) out = await applyFintoc(await fintoc.getPaymentIntent(piId), 'webhook', { expectAppointmentId: cs.metadata?.appointment_id || null, expectGiftCardId: cs.metadata?.gift_card_id || null });
      } else if (type.startsWith('refund.') && data.id) {
        out = await applyFintocRefund(await fintoc.getRefund(data.id), 'webhook');
      } else if (type.startsWith('dispute.')) {
        out = await applyFintocDispute(data, type.slice('dispute.'.length), 'webhook');
      } else if (type.startsWith('entity.onboarding.')) {
        await fintocStatus?.refresh();
        out = 'recipients_refreshed';
      }
    } catch (err) {
      if (err?.status === 404) {
        logger.warn?.(`[fintoc] webhook ${type}: el recurso no existe en Fintoc`);
        return [200, { ok: true, ignored: true }];
      }
      if (err?.status !== undefined && err?.code) {
        logger.error(`[fintoc] webhook ${type}: no se pudo consultar Fintoc (${err.status} ${err.code})`);
        return [503, { ok: false, error: 'provider_unavailable' }];
      }
      throw err;
    }
    logger.log(`[fintoc] webhook ${type} → ${out}`);
    return [200, { ok: true }];
  }

  /* CB-10: conciliación de una cita con Fintoc (webhook perdido): su sesión vigente → Payment Intent;
     y si hay un reembolso en curso, su estado. */
  async function reconcileFintocOne(apptId, via) {
    const a = await Appointment.findById(apptId, { payment: 1 }).lean();
    const pay = a?.payment || {};
    let applied = 0;
    /* Reembolsos de pagos duplicados en curso (webhook perdido). */
    for (const d of pay.duplicates || []) {
      if (!d.refundInFlight || !d.refundId || d.provider !== 'fintoc') continue;
      const out = await applyFintocRefund(await fintoc.getRefund(d.refundId), via);
      if (!['duplicate', 'ignored', 'invalid'].includes(out)) applied++;
    }
    if (pay.status === 'reembolso_en_curso' && pay.fintoc?.refundId) {
      const out = await applyFintocRefund(await fintoc.getRefund(pay.fintoc.refundId), via);
      if (!['duplicate', 'ignored', 'invalid'].includes(out)) applied++;
      return applied;
    }
    const csId = pay.fintoc?.checkoutSessionId;
    if (!csId) return 0;
    const cs = await fintoc.getCheckoutSession(csId);
    const piId = cs.payment_resource?.payment_intent?.id;
    if (!piId) return 0;
    const out = await applyFintoc(await fintoc.getPaymentIntent(piId), via, { expectAppointmentId: cs.metadata?.appointment_id || String(apptId) });
    if (!['duplicate', 'ignored', 'invalid', 'unresolved'].includes(out)) applied++;
    return applied;
  }

  /* CB-06: cuenta del cliente para reembolsar un pago con Botón BancoEstado. Vive solo en memoria
     durante el pedido: no se guarda ni se loguea. */
  function parseBankAccount(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const holderId = String(raw.holderId || '').replace(/[^0-9kK]/g, '').toUpperCase();
    const number = String(raw.accountNumber || '').replace(/\D/g, '');
    const type = ['checking_account', 'sight_account'].includes(raw.accountType) ? raw.accountType : null;
    const institution = String(raw.institutionId || '').trim();
    const name = String(raw.holderName || '').trim().slice(0, 80);
    if (holderId.length < 7 || number.length < 4 || !type || !Object.hasOwn(CL_INSTITUTIONS, institution)) return null;
    return { holder_id: holderId, holder_name: name || 'Cliente', institution_id: institution, number, type };
  }

  /* RN-08: reembolso total con Fintoc. Doble clic: solo quien "toma" el reembolso llama a Fintoc. */
  async function refundFintoc(user, b, current, { paymentId, bankAccount } = {}) {
    const _id = current._id;
    const pid = paymentId ? String(paymentId) : current.payment?.mpPaymentId;
    const isDup = Boolean(paymentId) && String(paymentId) !== current.payment?.mpPaymentId;
    const nope = () => new HttpError(409, 'refund_unavailable', 'Este pago no tiene un reembolso pendiente (o ya se está procesando). Recarga para ver el estado actual.');
    if (!pid) throw nope();
    const claim = isDup
      ? await Appointment.updateOne({ _id, 'payment.duplicates': { $elemMatch: { mpPaymentId: pid, status: 'reembolso_pendiente', refundInFlight: { $ne: true } } } }, { $set: { 'payment.duplicates.$.refundInFlight': true } })
      : await Appointment.updateOne({ _id, 'payment.mpPaymentId': pid, 'payment.status': 'reembolso_pendiente', 'payment.refundInFlight': { $ne: true } }, { $set: { 'payment.refundInFlight': true } });
    if (!claim.modifiedCount) throw nope();
    const release = (extra = {}) =>
      isDup
        ? Appointment.updateOne({ _id, 'payment.duplicates.mpPaymentId': pid }, { $set: { 'payment.duplicates.$.refundInFlight': false, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [`payment.duplicates.$.${k}`, v])) } })
        : Appointment.updateOne({ _id }, { $set: { 'payment.refundInFlight': false, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [`payment.${k}`, v])) } });

    const paymentType = isDup ? current.payment?.duplicates?.find((x) => x.mpPaymentId === pid)?.paymentType || null : current.payment?.split?.paymentType || current.payment?.mpPaymentType || null;
    let recipientAccount;
    if (paymentType === 'banco_estado') {
      recipientAccount = parseBankAccount(bankAccount);
      if (!recipientAccount) {
        await release();
        throw new HttpError(400, 'bank_account_required', 'Este pago fue con Botón BancoEstado: indica RUT, banco, tipo y N° de cuenta del cliente para devolverle el dinero.', { fields: { bankAccount: 'required' } });
      }
    }
    /* Idempotencia por pago (principal o duplicado): la clave es ESTABLE mientras no haya un refund.failed
       (`wsstyle-refund-<pi>`; un timeout o un 5xx reintentan con la misma y Fintoc devuelve el mismo
       reembolso). Cada refund.failed/returned sube el contador y el siguiente intento usa `-r<n+1>`. */
    const fresh = await Appointment.findById(_id, { 'payment.fintoc.refundAttempts': 1, 'payment.duplicates': 1 }).lean();
    const failures = isDup ? fresh?.payment?.duplicates?.find((x) => x.mpPaymentId === pid)?.refundFailures || 0 : fresh?.payment?.fintoc?.refundAttempts || 0;
    const idempotencyKey = failures ? `wsstyle-refund-${pid}-r${failures + 1}` : `wsstyle-refund-${pid}`;
    let rf;
    try {
      rf = await fintoc.createRefund(pid, { idempotencyKey, recipientAccount });
    } catch (err) {
      const msg = String(err.message || 'error').slice(0, 200);
      await release({ refundError: msg });
      logger.error(`[fintoc] reembolso falló · pago ${pid}: ${err.status ?? ''} ${err.code ?? ''}`);
      throw new HttpError(502, 'refund_failed', `Fintoc no pudo hacer el reembolso: ${msg}`, { refundError: msg });
    }
    const st = String(rf.status || 'pending');
    const r = await txn(_id, (a) => {
      if (isDup) {
        const d = a.payment.duplicates?.find((x) => x.mpPaymentId === pid);
        if (!d) return null;
        d.refundError = undefined;
        d.refundId = String(rf.id);
        return { by: 'admin', byUserId: user._id, reason: `Reembolso del pago duplicado ${pid} pedido a Fintoc` };
      }
      /* El webhook del reembolso puede llegar ANTES que esta respuesta (y ya haberlo dejado reembolsado):
         solo se pasa a "en curso" si sigue tomado por este pedido; si no, solo se guarda el refundId. */
      const fintocInfo = { ...(a.payment.fintoc?.toObject?.() ?? a.payment.fintoc ?? {}), refundId: String(rf.id) };
      if (a.payment.status !== 'reembolso_pendiente' || !a.payment.refundInFlight) {
        a.payment.fintoc = fintocInfo;
        return { by: 'admin', byUserId: user._id, reason: `Reembolso ${rf.id} pedido a Fintoc (ya informado por el webhook)` };
      }
      a.payment.status = 'reembolso_en_curso';
      a.payment.refundInFlight = false;
      a.payment.refundError = undefined;
      a.payment.fintoc = { ...fintocInfo, refundStatus: st };
      return { by: 'admin', byUserId: user._id, reason: 'Reembolso total pedido a Fintoc (en curso)' };
    });
    logger.log(`[fintoc] reembolso ${rf.id} (${st}) · pago ${pid} · cita ${_id}`);
    /* Si Fintoc ya lo resolvió (raro), se aplica de inmediato. */
    if (['succeeded', 'failed', 'returned'].includes(st)) await applyFintocRefund(rf, 'reconcile');
    const appt = await Appointment.findById(_id);
    return { appt: appt || r?.appt, paymentId: pid, duplicate: isDup, inProgress: appt?.payment?.status === 'reembolso_en_curso' };
  }

  /* ─── Webhook (POST /api/payments/mp/webhook). Devuelve [status, body]. */
  async function webhook(req) {
    const dataId = req.query?.['data.id'] !== undefined ? String(req.query['data.id']) : '';
    const type = String(req.query?.type ?? req.body?.type ?? '');
    const v = verifySignature({ secret, header: req.get('x-signature'), requestId: req.get('x-request-id'), dataId, now: clock() });
    if (!v.ok) {
      /* CB-02: sin datos sensibles en el log (ni la firma ni la clave). */
      logger.warn?.(`[mp] webhook rechazado: firma inválida (${v.reason})`);
      return [401, { ok: false, error: 'invalid_signature' }];
    }
    if (type !== 'payment' || !dataId) return [200, { ok: true, ignored: true }];
    let p;
    try {
      p = await mp.getPayment(dataId);
    } catch (err) {
      if (err.status === 404) {
        logger.warn?.(`[mp] webhook: el pago ${dataId} no existe en Mercado Pago`);
        return [200, { ok: true, ignored: true }];
      }
      logger.error(`[mp] webhook: no se pudo consultar el pago ${dataId}: ${err.message}`);
      return [503, { ok: false, error: 'provider_unavailable' }];
    }
    const outcome = await applyPayment(p, 'webhook');
    logger.log(`[mp] webhook pago ${dataId} ${p.status} → ${outcome} (cita ${p.external_reference || '—'})`);
    return [200, { ok: true }];
  }

  /* ─── Conciliación (CB-03): pagos cuyo webhook no llegó. */
  async function reconcileOne(apptId, via) {
    const results = await mp.searchPayments(String(apptId));
    results.sort((x, y) => Date.parse(x.date_last_updated || x.date_created || 0) - Date.parse(y.date_last_updated || y.date_created || 0));
    let applied = 0;
    for (const p of results) {
      try {
        const out = await applyPayment(p, via);
        if (!['duplicate', 'ignored'].includes(out)) applied++;
      } catch (err) {
        logger.error(`[mp] conciliación: pago ${p?.id}: ${err.message}`);
      }
    }
    return applied;
  }

  async function reconcile() {
    if (!mpReady && !fintocReady) return { checked: 0, applied: 0 };
    const b = await agenda.business();
    const since = new Date(clock() - 48 * HOUR);
    /* SPEC-70: citas cobradas con Fintoc (sesión vigente o reembolso en curso). */
    let fApplied = 0;
    let fChecked = 0;
    if (fintocReady) {
      const fl = await Appointment.find(
        {
          businessId: b._id,
          'payment.method': 'online',
          'payment.provider': 'fintoc',
          $or: [
            { status: 'pendiente_pago' },
            { 'payment.status': { $in: ['en_proceso', 'reembolso_en_curso'] } },
            { status: 'cancelada', 'payment.status': { $in: PAY_OPEN }, 'payment.holdStartedAt': { $gte: since } },
            { 'payment.duplicates': { $elemMatch: { refundInFlight: true, refundId: { $exists: true } } } },
          ],
        },
        { _id: 1 }
      ).limit(200).lean();
      fChecked = fl.length;
      for (const a of fl) {
        try {
          fApplied += await reconcileFintocOne(a._id, 'reconcile');
        } catch (err) {
          logger.error(`[fintoc] conciliación: cita ${a._id}: ${err.message}`);
        }
      }
      if (fApplied) logger.log(`[fintoc] conciliación: ${fApplied} cambio(s) aplicados de ${fl.length} cita(s)`);
    }
    if (!mpReady) {
      const gc = giftCards ? await giftCards.reconcile().catch((err) => (logger.error(`[fintoc] conciliación gift cards: ${err.message}`), { checked: 0, applied: 0 })) : { checked: 0, applied: 0 };
      return { checked: fChecked + gc.checked, applied: fApplied + gc.applied };
    }
    const list = await Appointment.find(
      {
        businessId: b._id,
        'payment.method': 'online',
        'payment.provider': { $ne: 'fintoc' },
        $or: [
          { status: 'pendiente_pago' },
          { 'payment.status': 'en_proceso' },
          { status: 'cancelada', 'payment.status': { $in: PAY_OPEN }, 'payment.holdStartedAt': { $gte: since } },
        ],
      },
      { _id: 1 }
    ).limit(200).lean();
    let applied = 0;
    for (const a of list) {
      try {
        applied += await reconcileOne(a._id, 'reconcile');
      } catch (err) {
        logger.error(`[mp] conciliación: cita ${a._id}: ${err.message}`);
      }
    }
    if (applied) logger.log(`[mp] conciliación: ${applied} pago(s) aplicados de ${list.length} cita(s)`);
    /* SPEC-60: compras de gift cards por pagar. */
    const gc = giftCards ? await giftCards.reconcile().catch((err) => (logger.error(`[mp] conciliación gift cards: ${err.message}`), { checked: 0, applied: 0 })) : { checked: 0, applied: 0 };
    return { checked: list.length + gc.checked + fChecked, applied: applied + gc.applied + fApplied };
  }

  /* La página de la cita consulta al server, que consulta a Mercado Pago si el pago sigue abierto. */
  async function syncForView(id, user) {
    if (!user) return;
    const _id = oid(id);
    if (!_id) return;
    const a = await Appointment.findById(_id, { status: 1, payment: 1, customerUserId: 1 }).lean();
    if (!a || String(a.customerUserId) !== String(user._id) || a.payment?.method !== 'online') return;
    const fin = isFintoc(a.payment);
    if (fin ? !fintocReady : !mpReady) return;
    if (a.status !== 'pendiente_pago' && a.payment?.status !== 'en_proceso' && !(fin && a.payment?.status === 'reembolso_en_curso')) return;
    const now = clock();
    if (now - (lastViewSync.get(String(_id)) ?? -Infinity) < VIEW_SYNC_MS) return;
    lastViewSync.set(String(_id), now);
    if (lastViewSync.size > 1000) lastViewSync.delete(lastViewSync.keys().next().value);
    try {
      if (fin) await reconcileFintocOne(_id, 'view');
      else await reconcileOne(_id, 'view');
    } catch (err) {
      logger.error(`[${fin ? 'fintoc' : 'mp'}] consulta desde la cita ${_id}: ${err.message}`);
    }
  }

  /* ─── Retención (RN-03 / CB-04): sin pago aprobado al vencer, la cita se cancela y la hora se libera. */
  async function runHolds() {
    const b = await agenda.business();
    const now = clock();
    const due = await Appointment.find({ businessId: b._id, status: 'pendiente_pago', expiresAt: { $lte: new Date(now) } }, { _id: 1, 'payment.provider': 1, 'payment.fintoc.checkoutSessionId': 1 }).lean();
    let cancelled = 0;
    for (const { _id, payment: pay } of due) {
      try {
        /* Último intento de traer un pago antes de soltar la hora (cada pago con su proveedor: CB-16). */
        if (isFintoc(pay)) {
          if (fintocReady) await reconcileFintocOne(_id, 'reconcile').catch((err) => logger.error(`[fintoc] retención: ${err.message}`));
        } else if (mpReady) await reconcileOne(_id, 'reconcile').catch((err) => logger.error(`[mp] retención: ${err.message}`));
        const r = await txn(_id, async (a, session) => {
          if (a.status !== 'pendiente_pago' || !(a.expiresAt?.getTime() <= now)) return null;
          await SlotLock.deleteMany({ appointmentId: a._id }, { session });
          a.status = 'cancelada';
          a.expiresAt = undefined;
          return { by: 'system', reason: 'Pago no completado a tiempo' };
        });
        if (r) {
          cancelled++;
          /* SPEC-70: la sesión de Fintoc no debe seguir cobrando una cita cancelada. */
          if (isFintoc(pay) && fintocReady && pay.fintoc?.checkoutSessionId) await fintoc.expireCheckoutSession(pay.fintoc.checkoutSessionId).catch(() => {});
          await agenda.notify(b, r.appt, 'client', 'payment_incomplete');
          /* SPEC-54: la hora retenida se liberó → la lista de espera de ese día. */
          await agenda.emitRelease?.(b, { professionalId: r.appt.professionalId, startsAt: r.appt.startsAt, endsAt: r.appt.endsAt, appointmentId: r.appt._id }, 'payment_hold');
        }
      } catch (err) {
        logger.error(`[mp] retención: cita ${_id}: ${err.message}`);
      }
    }
    return { cancelled };
  }

  /* ─── Reembolso total desde el panel (RN-09, AC-10). `paymentId` = un duplicado (CB-08). */
  async function refund(user, id, { paymentId, bankAccount } = {}) {
    const b = await agenda.business();
    const _id = oid(id);
    const current = _id ? await Appointment.findOne({ _id, businessId: b._id }).lean() : null;
    if (!current) throw new HttpError(404, 'not_found', 'No encontramos esta cita');
    const dupFintoc = paymentId && current.payment?.duplicates?.some((d) => d.mpPaymentId === String(paymentId) && d.provider === 'fintoc');
    if (isFintoc(current.payment) || dupFintoc) {
      if (!fintocReady) throw new HttpError(503, 'payments_not_configured', 'Fintoc no está configurado');
      return refundFintoc(user, b, current, { paymentId, bankAccount });
    }
    if (!mpReady) throw new HttpError(503, 'payments_not_configured', 'Mercado Pago no está configurado');
    const pid = paymentId ? String(paymentId) : current.payment?.mpPaymentId;
    const isDup = Boolean(paymentId) && String(paymentId) !== current.payment?.mpPaymentId;
    const nope = () => new HttpError(409, 'refund_unavailable', 'Este pago no tiene un reembolso pendiente (o ya se está procesando). Recarga para ver el estado actual.');
    if (!pid) throw nope();
    /* Doble clic: solo quien "toma" el reembolso llama a Mercado Pago. */
    const claim = isDup
      ? await Appointment.updateOne({ _id, 'payment.duplicates': { $elemMatch: { mpPaymentId: pid, status: 'reembolso_pendiente', refundInFlight: { $ne: true } } } }, { $set: { 'payment.duplicates.$.refundInFlight': true } })
      : await Appointment.updateOne({ _id, 'payment.mpPaymentId': pid, 'payment.status': 'reembolso_pendiente', 'payment.refundInFlight': { $ne: true } }, { $set: { 'payment.refundInFlight': true } });
    if (!claim.modifiedCount) throw nope();

    const release = (extra = {}) =>
      isDup
        ? Appointment.updateOne({ _id, 'payment.duplicates.mpPaymentId': pid }, { $set: { 'payment.duplicates.$.refundInFlight': false, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [`payment.duplicates.$.${k}`, v])) } })
        : Appointment.updateOne({ _id }, { $set: { 'payment.refundInFlight': false, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [`payment.${k}`, v])) } });

    try {
      await mp.refund(pid, { idempotencyKey: `wsstyle-refund-${pid}` });
    } catch (err) {
      /* CB-11: queda pendiente con el error visible; se puede reintentar. */
      const msg = String(err.message || 'error').slice(0, 200);
      await release({ refundError: msg });
      logger.error(`[mp] reembolso falló · pago ${pid}: ${msg}`);
      throw new HttpError(502, 'refund_failed', `Mercado Pago no pudo hacer el reembolso: ${msg}`, { refundError: msg });
    }
    const r = await txn(_id, (a) => {
      if (isDup) {
        const d = a.payment.duplicates?.find((x) => x.mpPaymentId === pid);
        if (!d) return null;
        d.status = 'reembolsado';
        d.refundedAt = d.refundedAt || new Date(clock());
        d.refundInFlight = false;
        d.refundError = undefined;
        return { by: 'admin', byUserId: user._id, reason: `Reembolso total del pago duplicado ${pid}` };
      }
      a.payment.status = 'reembolsado';
      a.payment.refundedAt = a.payment.refundedAt || new Date(clock());
      a.payment.refundInFlight = false;
      a.payment.refundError = undefined;
      return { by: 'admin', byUserId: user._id, reason: 'Reembolso total en Mercado Pago' };
    });
    const appt = r?.appt || (await Appointment.findById(_id));
    logger.log(`[mp] reembolso total · pago ${pid} · cita ${_id}`);
    await agenda.notify(b, appt, 'client', 'refunded');
    return { appt, paymentId: pid, duplicate: isDup };
  }

  /* ¿Se puede reembolsar este pago desde el panel? (cada pago con su proveedor). */
  const canRefund = (pay) => (isFintoc(pay) ? fintocReady : mpReady);
  return { info, ready, provider: active, checkout, webhook, fintocWebhook, applyPayment, applyFintoc, applyFintocRefund, reconcile, syncForView, runHolds, refund, canRefund, label, taxProvider: tax };
}
