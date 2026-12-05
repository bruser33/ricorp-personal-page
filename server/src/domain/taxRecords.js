/* Boletas fase 1 (SPEC-70 RN-14..RN-18, camino A): un respaldo por cobro y la lista
   "Boletas por emitir". No se emite nada por API: la super admin emite en el SII y marca
   [Boleta emitida] (folio opcional). Fase 2 usará el mismo registro con `source: 'api'`.

   - classify(): voucher solo si (a) fecha ≥ SII_VOUCHER_MODEL_FROM en hora de Chile, (b) tarjeta o
     Apple Pay por Fintoc y (c) FINTOC_CARD_VOUCHER_IS_BOLETA=true. Todo lo demás, boleta manual.
   - record*(): idempotentes (upsert con $setOnInsert sobre el índice único por cobro y tipo).
     Se llaman FUERA de las transacciones de la cita: el estado de la boleta nunca bloquea ni
     cambia la cita (RN-18); si el registro falla, se loguea y la venta sigue.
   - markIssued(): update condicional sobre status 'por_emitir' → el primero gana, el segundo 409.
   - onRefund(): emitida → nota de crédito 61 por emitir; por_emitir → no_corresponde; voucher → nada. */
import mongoose from 'mongoose';
import { Appointment, AuditLog, GiftCard, PlatformSettings, TaxRecord } from '../models/index.js';
import { HttpError } from '../lib/errors.js';
import { isDuplicateKey } from '../lib/db.js';
import { taxBreakdown } from './tax.js';
import { addDays, wallClock, zonedToUtc } from './time.js';

const { ObjectId } = mongoose.Types;
const TZ = 'America/Santiago';
const DAY = 24 * 60 * 60 * 1000;
export const DEFAULT_VOUCHER_FROM = '2027-01-01';
export const REMINDER_AFTER_DAYS = 3;
/* Puente con payment.taxDoc (SPEC-37): una boleta marcada sin folio igual respalda la venta en la cita;
   como el folio es único por negocio, se guarda un marcador interno que nunca se muestra. */
export const NO_FOLIO_PREFIX = 'SF-';
export const realFolio = (n) => (n && !String(n).startsWith(NO_FOLIO_PREFIX) ? String(n) : null);
const oid = (s) => (ObjectId.isValid(String(s)) && String(new ObjectId(String(s))) === String(s) ? new ObjectId(String(s)) : null);
const money = (n) => `$${Number(n || 0).toLocaleString('es-CL')}`;
const truthy = (v) => /^(1|true|yes|si|sí)$/i.test(String(v ?? '').trim());
const CARD_TYPES = new Set(['card', 'apple_pay', 'credit_card', 'debit_card', 'prepaid_card']);

/* RN-15: se decide al aprobar el cobro, con la fecha del pago aprobado en hora de Chile (CB-13). */
export function classify({ at, paymentType, env = {} }) {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(env.SII_VOUCHER_MODEL_FROM || '')) ? String(env.SII_VOUCHER_MODEL_FROM) : DEFAULT_VOUCHER_FROM;
  const localDate = wallClock(new Date(at).getTime(), TZ).date;
  const card = CARD_TYPES.has(String(paymentType || '').toLowerCase());
  if (localDate >= from && card && truthy(env.FINTOC_CARD_VOUCHER_IS_BOLETA)) return { kind: 'voucher', status: 'respaldado' };
  return { kind: 'boleta', status: 'por_emitir' };
}

const dmy = (ms) => wallClock(ms, TZ).date.split('-').reverse().join('-');

export function rowView(r) {
  const tb = taxBreakdown(r.amountCLP);
  return {
    id: String(r._id),
    sourceKind: r.sourceKind,
    docType: r.docType,
    kind: r.kind,
    status: r.status,
    amountCLP: r.amountCLP,
    netCLP: tb.netCLP,
    vatCLP: tb.ivaCLP,
    method: r.method || null,
    chargedAt: new Date(r.chargedAt).toISOString(),
    issuedAt: r.issuedAt ? new Date(r.issuedAt).toISOString() : null,
    folio: r.folio || null,
    refFolio: r.refFolio || null,
    customer: { name: r.customer?.name || '', rutMasked: r.customer?.rutMasked || null, email: r.customer?.email || null },
    detail: r.detail || '',
    appointmentId: r.appointmentId ? String(r.appointmentId) : null,
    giftCardId: r.giftCardId ? String(r.giftCardId) : null,
  };
}

export function createTaxRecords({ env = {}, clock = Date.now, logger = console, adminInbox = null, business = null }) {
  async function upsert(doc) {
    try {
      const r = await TaxRecord.findOneAndUpdate(
        { businessId: doc.businessId, sourceKey: doc.sourceKey, docType: doc.docType ?? 39 },
        { $setOnInsert: { docType: 39, source: 'manual', ...doc } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      ).lean();
      return r;
    } catch (err) {
      /* Dos upserts a la vez sobre el mismo cobro: el índice único deja uno; se devuelve ese. */
      if (isDuplicateKey(err)) return TaxRecord.findOne({ businessId: doc.businessId, sourceKey: doc.sourceKey, docType: doc.docType ?? 39 }).lean();
      throw err;
    }
  }
  const safe = (label, fn) => async (...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      logger.error(`[boletas] ${label}: ${err.message}`);
      return null;
    }
  };

  const customerOf = (a) => ({ name: a.customerSnapshot?.name || '', rutMasked: null, email: a.customerSnapshot?.email || null });

  /* Cobro en línea aprobado (RN-14). `method`: fintoc_transfer | fintoc_card | mercadopago. */
  const recordOnline = safe('cobro en línea', async ({ appt, paymentId, paymentType, provider = 'fintoc', amountCLP, at }) => {
    const c = classify({ at, paymentType, env });
    const card = CARD_TYPES.has(String(paymentType || '').toLowerCase());
    return upsert({
      businessId: appt.businessId,
      sourceKind: 'online',
      sourceKey: `online:${paymentId}`,
      appointmentId: appt._id,
      ...c,
      provider,
      amountCLP: Math.round(Number(amountCLP) || 0),
      method: provider === 'fintoc' ? (card ? 'fintoc_card' : 'fintoc_transfer') : 'mercadopago',
      paymentId: String(paymentId),
      customer: customerOf(appt),
      detail: `${appt.serviceSnapshot?.name || 'Servicio'} · WS Style · ${dmy(new Date(appt.startsAt).getTime())}`,
      chargedAt: new Date(at),
    });
  });

  /* Seña por transferencia confirmada (SPEC-56): boleta manual por el monto de la seña (CB-15). */
  const recordDeposit = safe('seña', async (appt) => {
    const d = appt.deposit;
    if (!d || d.status !== 'confirmada' || !(Number(d.amountCLP) > 0)) return null;
    return upsert({
      businessId: appt.businessId,
      sourceKind: 'deposit',
      sourceKey: `deposit:${appt._id}`,
      appointmentId: appt._id,
      kind: 'boleta',
      status: 'por_emitir',
      provider: 'transferencia',
      amountCLP: Math.round(Number(d.amountCLP)),
      method: 'deposit_transfer',
      customer: customerOf(appt),
      detail: `Seña ${appt.serviceSnapshot?.name || 'Servicio'} · WS Style · ${dmy(new Date(appt.startsAt).getTime())}`,
      chargedAt: new Date(d.confirmedAt || d.reviewedAt || clock()),
    });
  });

  /* Cobro en el local por el resto (seña y gift card ya descontadas). Si se registró el N° de boleta al
     cobrar (SPEC-37), queda emitida con ese folio. */
  const recordLocal = safe('cobro en el local', async (appt) => {
    const p = appt.payment || {};
    const amount = Math.round(Number(p.collectedCLP) || 0);
    if (p.status !== 'cobrado' || amount <= 0) return null;
    const folio = p.taxDoc?.kind === 'boleta_sii' ? realFolio(p.taxDoc.number) : null;
    return upsert({
      businessId: appt.businessId,
      sourceKind: 'local',
      sourceKey: `local:${appt._id}`,
      appointmentId: appt._id,
      kind: 'boleta',
      status: folio ? 'emitida' : 'por_emitir',
      ...(folio ? { folio, issuedAt: new Date(p.collectedAt || clock()), markedAt: new Date(p.collectedAt || clock()) } : {}),
      provider: 'local',
      amountCLP: amount,
      method: `local_${{ efectivo: 'cash', transferencia: 'transfer', tarjeta: 'card' }[p.localMethod] || 'cash'}`,
      customer: customerOf(appt),
      detail: `${appt.serviceSnapshot?.name || 'Servicio'} · WS Style · ${dmy(new Date(appt.startsAt).getTime())}`,
      chargedAt: new Date(p.collectedAt || clock()),
    });
  });

  /* Puente taxDoc → TaxRecord: se registró el N° de boleta desde la ficha del pago (SPEC-37
     registerBoleta) → la boleta del cobro queda emitida con ese folio (sale de "por emitir", de los
     contadores y del aviso). Idempotente: una corrección del N° solo cambia el folio. */
  const syncFromTaxDoc = safe('puente ficha → boletas', async (appt, { user = null } = {}) => {
    const p = appt.payment || {};
    if (p.taxDoc?.kind !== 'boleta_sii') return null;
    const keys = [p.mpPaymentId ? `online:${p.mpPaymentId}` : null, `local:${appt._id}`].filter(Boolean);
    const r = await TaxRecord.findOne({ businessId: appt.businessId, sourceKey: { $in: keys }, docType: 39, kind: 'boleta', status: { $in: ['por_emitir', 'emitida'] } }).lean();
    if (!r) return null;
    const folio = realFolio(p.taxDoc.number);
    if (r.status === 'emitida') {
      if (folio && r.folio !== folio) {
        await TaxRecord.updateOne({ _id: r._id, status: 'emitida' }, { $set: { folio } });
        await syncAppointmentFolio(r, folio);
      }
      return 'emitida';
    }
    const now = new Date(clock());
    const res = await TaxRecord.updateOne({ _id: r._id, status: 'por_emitir' }, { $set: { status: 'emitida', issuedAt: p.taxDoc.at ? new Date(p.taxDoc.at) : now, markedAt: now, ...(user?._id ? { issuedByUserId: user._id } : {}), ...(folio ? { folio } : {}) } });
    /* RN-19: igual que markIssued, el cliente ve "Boleta N° …" en Mis citas. */
    if (res.modifiedCount && folio) await syncAppointmentFolio(r, folio);
    return 'emitida';
  });

  /* Puente TaxRecord → taxDoc: marcar emitida en "Boletas por emitir" respalda la venta en la cita / gift
     card (byBacking deja de contarla "sin respaldo" y la ficha ya no ofrece registrarla). */
  async function syncToTaxDoc(r, folio, user) {
    if (r.docType !== 39 || r.kind !== 'boleta') return;
    const doc = (number) => ({ kind: 'boleta_sii', number, provider: 'manual', at: r.issuedAt || new Date(clock()), taxRecordId: r._id });
    const free = { $or: [{ 'payment.taxDoc.kind': { $exists: false } }, { 'payment.taxDoc.taxRecordId': r._id }] };
    const placeholder = `${NO_FOLIO_PREFIX}${r._id}`;
    if (r.appointmentId && ['online', 'local'].includes(r.sourceKind)) {
      const set = (number) => Appointment.updateOne({ _id: r.appointmentId, ...free }, { $set: { 'payment.taxDoc': { ...doc(number), ...(user?._id ? { byUserId: user._id } : {}) } } });
      try {
        await set(folio || placeholder);
      } catch (err) {
        /* Folio ya usado en otra cita (CB-14 avisa, no bloquea): respaldo sin número visible. */
        if (!isDuplicateKey(err)) throw err;
        await set(placeholder);
      }
    }
    if (r.giftCardId) await GiftCard.updateOne({ _id: r.giftCardId, ...free }, { $set: { 'payment.taxDoc': doc(folio || placeholder) } });
  }

  async function unsyncTaxDoc(cur) {
    if (cur.docType !== 39) return;
    const mine = { $or: [{ 'payment.taxDoc.taxRecordId': cur._id }, ...(cur.folio ? [{ 'payment.taxDoc.kind': 'boleta_sii', 'payment.taxDoc.number': cur.folio }] : [])] };
    if (cur.appointmentId) await Appointment.updateOne({ _id: cur.appointmentId, ...mine }, { $unset: { 'payment.taxDoc': 1 } });
    if (cur.giftCardId) await GiftCard.updateOne({ _id: cur.giftCardId, ...mine }, { $unset: { 'payment.taxDoc': 1 } });
  }

  /* Venta de gift card (asunción 9: la boleta va en la venta; el canje no genera otra). */
  const recordGiftSale = safe('venta de gift card', async (card, { paymentType = null, provider = null } = {}) => {
    const online = card.origin === 'online';
    const amount = Math.round(Number(card.payment?.amountCLP ?? card.pricing?.totalCLP ?? card.amountCLP) || 0);
    if (amount <= 0) return null;
    const at = card.payment?.paidAt || card.payment?.collectedAt || card.activatedAt || new Date(clock());
    const c = online && provider === 'fintoc' ? classify({ at, paymentType, env }) : { kind: 'boleta', status: 'por_emitir' };
    return upsert({
      businessId: card.businessId,
      sourceKind: 'giftcard',
      sourceKey: `giftcard:${card._id}`,
      giftCardId: card._id,
      ...c,
      provider: online ? provider || 'mercadopago' : 'local',
      amountCLP: amount,
      method: online ? 'giftcard_online' : 'giftcard_local',
      paymentId: card.payment?.mpPaymentId || null,
      customer: { name: card.from || '', rutMasked: null, email: card.buyerEmail || null },
      detail: `Gift card WS Style ${money(card.amountCLP)} · ${dmy(new Date(at).getTime())}`,
      chargedAt: new Date(at),
    });
  });

  /* RN-17: reembolso de un cobro. emitida → NC 61 por emitir (referencia al folio); por_emitir →
     no_corresponde; voucher → nada (lo maneja el emisor del voucher). */
  const onRefund = safe('reembolso', async ({ businessId, sourceKey, at = clock() }) => {
    const r = await TaxRecord.findOne({ businessId, sourceKey, docType: 39 }).lean();
    if (!r || r.kind === 'voucher') return null;
    if (r.status === 'por_emitir') {
      await TaxRecord.updateOne({ _id: r._id, status: 'por_emitir' }, { $set: { status: 'no_corresponde' } });
      return 'no_corresponde';
    }
    if (r.status === 'emitida') {
      await upsert({
        businessId: r.businessId,
        sourceKind: r.sourceKind,
        sourceKey: r.sourceKey,
        docType: 61,
        appointmentId: r.appointmentId,
        giftCardId: r.giftCardId,
        kind: 'boleta',
        status: 'por_emitir',
        provider: r.provider,
        amountCLP: r.amountCLP,
        method: r.method,
        paymentId: r.paymentId,
        refFolio: r.folio || null,
        customer: r.customer,
        detail: `Nota de crédito${r.folio ? ` de la boleta N° ${r.folio}` : ''} · ${r.detail}`,
        chargedAt: new Date(at),
      });
      return 'nota_credito';
    }
    return null;
  });

  function monthBounds(month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''))) return null;
    const [y, m] = month.split('-').map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    return { start: new Date(zonedToUtc(`${month}-01`, '00:00', TZ)), end: new Date(zonedToUtc(`${next}-01`, '00:00', TZ)) };
  }

  async function counts(businessId) {
    const [por_emitir, emitida, notasCreditoPorEmitir] = await Promise.all([
      TaxRecord.countDocuments({ businessId, docType: 39, status: 'por_emitir' }),
      TaxRecord.countDocuments({ businessId, status: 'emitida' }),
      TaxRecord.countDocuments({ businessId, docType: 61, status: 'por_emitir' }),
    ]);
    return { por_emitir, emitida, notasCreditoPorEmitir };
  }

  async function list(businessId, q = {}) {
    const status = ['por_emitir', 'emitida', 'all'].includes(String(q.status)) ? String(q.status) : 'por_emitir';
    const filter = { businessId };
    if (status === 'all') filter.status = { $in: ['por_emitir', 'emitida'] };
    else filter.status = status;
    const mb = monthBounds(q.month);
    if (mb) filter.chargedAt = { $gte: mb.start, $lt: mb.end };
    const items = await TaxRecord.find(filter).sort({ chargedAt: 1, _id: 1 }).limit(500).lean();
    return { items: items.map(rowView), counts: await counts(businessId) };
  }

  async function audit(user, businessId, action, r, summary, before, after) {
    await AuditLog.create({ businessId, actorUserId: user._id, actorEmail: user.email, action, entity: 'tax_record', entityId: String(r._id), summary, before, after, at: new Date(clock()) });
  }

  async function syncAppointmentFolio(r, folio) {
    if (r.sourceKind !== 'online' || !r.appointmentId || r.docType !== 39) return;
    await Appointment.updateOne({ _id: r.appointmentId }, folio ? { $set: { 'payment.receipt.boletaFolio': folio } } : { $unset: { 'payment.receipt.boletaFolio': 1 } });
  }

  async function markIssued(user, businessId, id, body = {}) {
    const _id = oid(id);
    if (!_id) throw new HttpError(404, 'not_found', 'No encontramos esa boleta');
    const folioRaw = body.folio === undefined || body.folio === null ? '' : String(body.folio).trim();
    if (folioRaw && !/^[0-9A-Za-z.\-#° ]{1,20}$/.test(folioRaw)) throw new HttpError(400, 'invalid_folio', 'El folio tiene que ser el número que te dio el SII.', { fields: { folio: 'invalid_folio' } });
    const folio = folioRaw ? folioRaw.replace(/^(n\s*[°º.o]?|#)\s*/i, '').replace(/[.\s]/g, '') : null;
    const now = new Date(clock());
    const today = wallClock(now.getTime(), TZ).date;
    /* Fecha de emisión (SPEC-70): se valida por DÍA de Chile, no por instante (el SII emite por día).
       - 'YYYY-MM-DD' = ese día en Chile: hoy → ahora; otro día → fin de ese día (acotado a ahora).
       - ISO con hora (formato anterior del panel): se toma su día en Chile, igual acotado a ahora. */
    let issuedAt = now;
    if (body.issuedAt) {
      const raw = String(body.issuedAt).trim();
      let day;
      if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) day = raw;
      else {
        const t = Date.parse(raw);
        if (!Number.isFinite(t)) throw new HttpError(400, 'invalid_date', 'Fecha de emisión inválida', { fields: { issuedAt: 'invalid_date' } });
        day = wallClock(t, TZ).date;
      }
      const endOfDay = zonedToUtc(addDays(day, 1), '00:00', TZ) - 1;
      if (!Number.isFinite(endOfDay)) throw new HttpError(400, 'invalid_date', 'Fecha de emisión inválida', { fields: { issuedAt: 'invalid_date' } });
      if (day > today) throw new HttpError(400, 'invalid_date', 'La fecha de emisión no puede ser futura.', { fields: { issuedAt: 'future' } });
      const cur0 = await TaxRecord.findOne({ _id, businessId }, { chargedAt: 1 }).lean();
      if (!cur0) throw new HttpError(404, 'not_found', 'No encontramos esa boleta');
      if (day < wallClock(new Date(cur0.chargedAt).getTime(), TZ).date) throw new HttpError(400, 'invalid_date', 'La fecha de emisión no puede ser anterior al cobro.', { fields: { issuedAt: 'before_charge' } });
      issuedAt = day === today ? now : new Date(Math.min(endOfDay, now.getTime()));
    }
    const r = await TaxRecord.findOneAndUpdate(
      { _id, businessId, status: 'por_emitir' },
      { $set: { status: 'emitida', issuedAt, markedAt: now, issuedByUserId: user._id, ...(folio ? { folio } : {}) } },
      { new: true }
    ).lean();
    if (!r) {
      const cur = await TaxRecord.findOne({ _id, businessId }).lean();
      if (!cur) throw new HttpError(404, 'not_found', 'No encontramos esa boleta');
      throw new HttpError(409, 'already_issued', cur.status === 'emitida' ? 'Esta boleta ya estaba marcada como emitida.' : 'Esta boleta ya no está por emitir.');
    }
    await audit(user, businessId, r.docType === 61 ? 'tax.credit_note_issued' : 'tax.boleta_issued', r, `${r.docType === 61 ? 'Nota de crédito' : 'Boleta'} emitida${folio ? ` N° ${folio}` : ' (sin folio)'} · ${money(r.amountCLP)}`, { status: 'por_emitir' }, { status: 'emitida', folio: folio || null, issuedAt: issuedAt.toISOString() });
    await syncAppointmentFolio(r, folio);
    await syncToTaxDoc(r, folio, user);
    /* CB-14: folio repetido en otra boleta del mismo mes → aviso, sin bloquear. */
    let warning;
    if (folio) {
      const ym = wallClock(issuedAt.getTime(), TZ).date.slice(0, 7);
      const mb = monthBounds(ym);
      const clash = await TaxRecord.countDocuments({ businessId, _id: { $ne: r._id }, docType: r.docType, folio, issuedAt: { $gte: mb.start, $lt: mb.end } });
      if (clash) warning = 'folio_repetido';
    }
    return { item: rowView(r), ...(warning ? { warning } : {}) };
  }

  async function undo(user, businessId, id) {
    const _id = oid(id);
    const cur = _id ? await TaxRecord.findOne({ _id, businessId }).lean() : null;
    if (!cur) throw new HttpError(404, 'not_found', 'No encontramos esa boleta');
    if (cur.status !== 'emitida') throw new HttpError(409, 'not_issued', 'Esta boleta no está marcada como emitida.');
    /* RN-17: si ya nació la nota de crédito 61 que referencia esta boleta, deshacer la dejaría colgando. */
    if (cur.docType === 39 && (await TaxRecord.exists({ businessId, sourceKey: cur.sourceKey, docType: 61 }))) throw new HttpError(409, 'credit_note_exists', 'Esta boleta ya tiene una nota de crédito por el reembolso; no se puede deshacer.');
    const today = wallClock(clock(), TZ).date;
    if (!cur.markedAt || wallClock(new Date(cur.markedAt).getTime(), TZ).date !== today) throw new HttpError(409, 'undo_expired', 'Solo se puede deshacer el mismo día en que la marcaste.');
    const r = await TaxRecord.findOneAndUpdate({ _id, businessId, status: 'emitida', markedAt: cur.markedAt }, { $set: { status: 'por_emitir' }, $unset: { folio: 1, issuedAt: 1, markedAt: 1, issuedByUserId: 1 } }, { new: true }).lean();
    if (!r) throw new HttpError(409, 'not_issued', 'Esta boleta cambió. Recarga para ver el estado actual.');
    await audit(user, businessId, 'tax.boleta_undo', r, `Deshecha la marca de ${r.docType === 61 ? 'nota de crédito' : 'boleta'} emitida${cur.folio ? ` N° ${cur.folio}` : ''}`, { status: 'emitida', folio: cur.folio || null }, { status: 'por_emitir' });
    await syncAppointmentFolio(r, null);
    await unsyncTaxDoc(cur);
    return { item: rowView(r) };
  }

  /* RN-18: aviso diario agrupado si hay boletas por emitir con más de 3 días. Una vez por día (hora
     de Chile), registrado en PlatformSettings para sobrevivir a reinicios. */
  async function runReminders() {
    const b = business ? await business() : null;
    if (!b) return { sent: false };
    const now = clock();
    const today = wallClock(now, TZ).date;
    const late = await TaxRecord.find({ businessId: b._id, status: 'por_emitir', chargedAt: { $lte: new Date(now - REMINDER_AFTER_DAYS * DAY) } }, { amountCLP: 1, docType: 1 }).lean();
    if (!late.length) return { sent: false, count: 0 };
    const claim = await PlatformSettings.updateOne({ key: 'default', taxReminderDay: { $ne: today } }, { $set: { taxReminderDay: today } }, { upsert: false });
    if (!claim.modifiedCount) {
      const exists = await PlatformSettings.exists({ key: 'default' });
      if (exists) return { sent: false, count: late.length };
      try {
        await PlatformSettings.create({ key: 'default', taxReminderDay: today });
      } catch (err) {
        if (isDuplicateKey(err)) return { sent: false, count: late.length };
        throw err;
      }
    }
    const total = late.reduce((acc, x) => acc + (x.amountCLP || 0), 0);
    const nc = late.filter((x) => x.docType === 61).length;
    await adminInbox?.notify({
      kind: 'boletas_por_emitir',
      title: `${late.length} ${late.length === 1 ? 'boleta' : 'boletas'} por emitir con más de ${REMINDER_AFTER_DAYS} días`,
      body: `Suman ${money(total)}${nc ? ` (incluye ${nc} nota${nc === 1 ? '' : 's'} de crédito)` : ''}. Emítelas en el SII y márcalas en Pagos → Boletas por emitir.`,
      path: 'pagos/?vista=boletas',
    });
    return { sent: true, count: late.length };
  }

  /* Alias para el panel y la rendición. */
  const pendingCount = (businessId) => TaxRecord.countDocuments({ businessId, status: 'por_emitir' });

  return { classify: (x) => classify({ ...x, env }), syncFromTaxDoc, recordOnline, recordDeposit, recordLocal, recordGiftSale, onRefund, list, counts, markIssued, undo, runReminders, pendingCount, monthBounds };
}

