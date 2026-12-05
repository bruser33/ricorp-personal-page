/* SPEC-70 AC-13 / AC-14 / AC-15: boletas fase 1 (un respaldo por cobro, "Boletas por emitir", notas de
   crédito, aviso diario) y la rendición `fase1`, contra la BD de test REAL. Fintoc simulado en su borde HTTP. */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Appointment, AuditLog, Business, PanelNotification, Professional, TaxRecord } from '../src/models/index.js';
import { zonedToUtc } from '../src/domain/time.js';
import { api, connectDb, disconnectDb, HOUR, makeClient, MIN, PRO_A, PRO_B, resetDb, seed, start, stop } from './helpers.js';
import { fakeFintoc, fintocEvent, FINTOC_ENV, sendFintocWebhook } from './fintoc-fake.js';

const TZ = 'America/Santiago';
const DAY = 24 * HOUR;
const ADMIN_EMAIL = 'dueno@wstyle.test';
/* Domingo 10-01-2027 09:00 en Santiago: ya rige el modelo voucher (SII_VOUCHER_MODEL_FROM). */
const SUNDAY_2027 = Date.parse('2027-01-10T12:00:00Z');
const at = (time, date = '2027-01-11') => new Date(zonedToUtc(date, time, TZ)).toISOString();

function world() {
  const t = {};
  t.now = () => t.ctx?.clock.now ?? SUNDAY_2027;
  t.boot = async ({ envOver = {}, now = SUNDAY_2027 } = {}) => {
    if (t.ctx) await stop(t.ctx.server);
    t.ctx = null;
    await resetDb();
    t.seeded = await seed({ pros: [PRO_A, PRO_B] });
    await Business.updateOne({}, { $set: { 'payments.onlineEnabled': true, 'payments.localEnabled': true } });
    t.fx = fakeFintoc({ now: t.now });
    t.ctx = await start({ now, env: { SUPERADMIN_EMAIL: ADMIN_EMAIL, ...FINTOC_ENV, ...envOver }, fintocFetch: t.fx.fetch });
    t.admin = await makeClient({ name: 'Dueño', email: ADMIN_EMAIL, roles: ['superadmin'] });
  };
  t.stop = async () => t.ctx && stop(t.ctx.server);
  t.get = (path, cookie) => api(t.ctx.base, 'GET', path, { cookie });
  t.post = (path, body = {}, cookie) => api(t.ctx.base, 'POST', path, { body, cookie });
  t.pro = (i = 0) => t.seeded.pros[i];
  t.book = async ({ time = '12:00', service = 'corte-barba', method = 'online', date } = {}) => {
    const c = await makeClient({ name: 'Ana Pérez', email: `ana${Math.random().toString(36).slice(2, 7)}@clientes.test`, phone: `+5699${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}` });
    const r = await t.post('/api/wstyle/appointments', { serviceId: service, professionalId: String(t.pro(0)._id), startsAt: at(time, date), mode: 'shop', acceptPolicies: true, paymentMethod: method }, c.cookie);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return { id: r.json.id, client: c };
  };
  t.hook = (type, data) => sendFintocWebhook(t.ctx.base, fintocEvent(type, data), { tsMs: t.ctx.clock.now });
  t.payOnline = async ({ time = '12:00', paymentType = 'bank_transfer', fee = null } = {}) => {
    const b = await t.book({ time });
    const r = await t.post(`/api/wstyle/appointments/${b.id}/checkout`, {}, b.client.cookie);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const pi = t.fx.pay(t.fx.lastSession().id, { paymentType, fee });
    assert.equal((await t.hook('payment_intent.succeeded', { id: pi.id })).status, 200);
    return { ...b, pi };
  };
  t.collectLocal = async ({ time = '15:00', method = 'efectivo' } = {}) => {
    const b = await t.book({ time, method: 'local' });
    await Appointment.updateOne({ _id: b.id }, { $set: { status: 'confirmada' } });
    const r = await t.post(`/api/admin/appointments/${b.id}/collect`, { method }, t.admin.cookie);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return b;
  };
  t.confirmDeposit = async ({ time = '16:00', amount = 5000 } = {}) => {
    const b = await t.book({ time, method: 'local' });
    await Appointment.updateOne({ _id: b.id }, { $set: { status: 'pendiente', deposit: { amountCLP: amount, reference: `WS${Math.random().toString(36).slice(2, 6).toUpperCase()}`, status: 'en_revision', deadlineAt: new Date(t.now() + HOUR) } } });
    const r = await t.post(`/api/admin/deposits/${b.id}/confirm`, {}, t.admin.cookie);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return b;
  };
  t.barberCookie = async (p = t.pro(0)) => {
    const c = await makeClient({ name: p.displayName, email: `sesion.${Math.random().toString(36).slice(2, 7)}@barberos.test`, roles: ['barber'] });
    await Professional.updateOne({ _id: p._id }, { userId: c.user._id });
    return c.cookie;
  };
  return t;
}

describe('SPEC-70 boletas fase 1', () => {
  const t = world();
  before(connectDb);
  after(disconnectDb);
  beforeEach(() => t.boot());
  after(() => t.stop());

  test('AC-13 clasificación de cada cobro: transferencia/tarjeta según fecha y bandera, seña, local y gift card', async () => {
    /* Transferencia por Fintoc → boleta manual por emitir. */
    const tr = await t.payOnline({ time: '12:00' });
    let r = await TaxRecord.findOne({ sourceKey: `online:${tr.pi.id}` }).lean();
    assert.deepEqual([r.kind, r.source, r.status, r.amountCLP, r.method], ['boleta', 'manual', 'por_emitir', 18000, 'fintoc_transfer']);
    /* Tarjeta desde 2027 con FINTOC_CARD_VOUCHER_IS_BOLETA=false (default) → por emitir. */
    const card = await t.payOnline({ time: '13:00', paymentType: 'card' });
    r = await TaxRecord.findOne({ sourceKey: `online:${card.pi.id}` }).lean();
    assert.deepEqual([r.kind, r.status, r.method], ['boleta', 'por_emitir', 'fintoc_card']);
    /* Seña confirmada → por emitir por el monto de la seña; el resto en el local → otra boleta por el resto (CB-15). */
    const dep = await t.confirmDeposit({ time: '16:00', amount: 5000 });
    r = await TaxRecord.findOne({ sourceKey: `deposit:${dep.id}` }).lean();
    assert.deepEqual([r.kind, r.status, r.amountCLP, r.method], ['boleta', 'por_emitir', 5000, 'deposit_transfer']);
    await Appointment.updateOne({ _id: dep.id }, { $set: { status: 'confirmada' } });
    assert.equal((await t.post(`/api/admin/appointments/${dep.id}/collect`, { method: 'tarjeta' }, t.admin.cookie)).status, 200);
    r = await TaxRecord.findOne({ sourceKey: `local:${dep.id}` }).lean();
    assert.deepEqual([r.kind, r.status, r.amountCLP, r.method], ['boleta', 'por_emitir', 13000, 'local_card']);
    /* Venta de gift card en el local → por emitir; la parte canjeada en una cita no genera otro respaldo. */
    const gc = await t.post('/api/admin/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Camila', to: 'Vale', localMethod: 'efectivo' }, t.admin.cookie);
    assert.equal(gc.status, 201, JSON.stringify(gc.json));
    r = await TaxRecord.findOne({ sourceKind: 'giftcard' }).lean();
    assert.deepEqual([r.kind, r.status, r.amountCLP, r.method], ['boleta', 'por_emitir', 20000, 'giftcard_local']);
    assert.equal(await TaxRecord.countDocuments({}), 5);
  });

  test('AC-13 tarjeta desde el 01-01-2027 con FINTOC_CARD_VOUCHER_IS_BOLETA=true → voucher; antes del corte → boleta manual', async () => {
    await t.boot({ envOver: { FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } });
    const card = await t.payOnline({ time: '12:00', paymentType: 'card' });
    const r = await TaxRecord.findOne({ sourceKey: `online:${card.pi.id}` }).lean();
    assert.deepEqual([r.kind, r.status], ['voucher', 'respaldado']);
    const list = await t.get('/api/admin/boletas', t.admin.cookie);
    assert.equal(list.json.items.length, 0);
    /* 2026 (antes del corte) con la bandera encendida → boleta manual. */
    await t.boot({ envOver: { FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' }, now: Date.parse('2026-12-27T12:00:00Z') });
    const b = await t.book({ date: '2026-12-28' });
    await t.post(`/api/wstyle/appointments/${b.id}/checkout`, {}, b.client.cookie);
    const pi = t.fx.pay(t.fx.lastSession().id, { paymentType: 'card' });
    await t.hook('payment_intent.succeeded', { id: pi.id });
    const r2 = await TaxRecord.findOne({ sourceKey: `online:${pi.id}` }).lean();
    assert.deepEqual([r2.kind, r2.status], ['boleta', 'por_emitir']);
  });

  test('AC-14 lista con neto/IVA y detalle; [Boleta emitida] con y sin folio + auditoría; doble envío 409; deshacer mismo día; barbero 403; la cita no cambia', async () => {
    const a = await t.payOnline({ time: '12:00' });
    await t.collectLocal({ time: '15:00' });
    const barber = await t.barberCookie();
    assert.equal((await t.get('/api/admin/boletas', barber)).status, 403);
    assert.equal((await t.get('/api/admin/boletas')).status, 403);

    const list = await t.get('/api/admin/boletas?status=por_emitir', t.admin.cookie);
    assert.equal(list.status, 200);
    assert.equal(list.json.items.length, 2);
    assert.equal(list.json.counts.por_emitir, 2);
    const row = list.json.items.find((x) => x.sourceKind === 'online');
    assert.equal(row.amountCLP, 18000);
    assert.ok(Math.abs(row.netCLP + row.vatCLP - 18000) <= 1);
    assert.equal(row.netCLP, 15126);
    assert.equal(row.vatCLP, 2874);
    assert.match(row.detail, /^Corte \+ barba · WS Style · 11-01-2027$/);
    assert.equal(row.method, 'fintoc_transfer');
    assert.equal(row.customer.name, 'Ana Pérez');
    assert.equal(row.docType, 39);
    const ov = await t.get('/api/admin/overview', t.admin.cookie);
    assert.equal(ov.json.cards.boletasPorEmitir, 2);

    const statusBefore = (await Appointment.findById(a.id).lean()).status;
    assert.equal((await t.post(`/api/admin/boletas/${row.id}/issued`, { folio: '1234' }, barber)).status, 403);
    const [x, y] = await Promise.all([t.post(`/api/admin/boletas/${row.id}/issued`, { folio: 'N° 1.234' }, t.admin.cookie), t.post(`/api/admin/boletas/${row.id}/issued`, { folio: '1234' }, t.admin.cookie)]);
    assert.deepEqual([x.status, y.status].sort(), [200, 409]);
    const okRes = x.status === 200 ? x : y;
    assert.equal(okRes.json.item.status, 'emitida');
    assert.equal(okRes.json.item.folio, '1234');
    assert.equal((x.status === 409 ? x : y).json.error, 'already_issued');
    assert.ok(await AuditLog.exists({ action: 'tax.boleta_issued', entityId: row.id }));
    const appt = await Appointment.findById(a.id).lean();
    assert.equal(appt.status, statusBefore, 'la boleta no cambia la cita');
    assert.equal(appt.payment.status, 'pagado');
    assert.equal(appt.payment.receipt.boletaFolio, '1234');
    const view = await t.get(`/api/wstyle/appointments/${a.id}`, a.client.cookie);
    assert.equal(view.json.payment.boletaFolio, '1234');
    /* Sale de la lista "por emitir". */
    const after1 = await t.get('/api/admin/boletas', t.admin.cookie);
    assert.equal(after1.json.items.length, 1);
    assert.equal(after1.json.counts.emitida, 1);

    /* Sin folio, y folio repetido en el mes → aviso sin bloquear. */
    const other = after1.json.items[0];
    const rep = await t.post(`/api/admin/boletas/${other.id}/issued`, { folio: '1234' }, t.admin.cookie);
    assert.equal(rep.status, 200);
    assert.equal(rep.json.warning, 'folio_repetido');
    const undo = await t.post(`/api/admin/boletas/${other.id}/undo`, {}, t.admin.cookie);
    assert.equal(undo.status, 200);
    assert.equal(undo.json.item.status, 'por_emitir');
    assert.equal(undo.json.item.folio, null);
    const noFolio = await t.post(`/api/admin/boletas/${other.id}/issued`, {}, t.admin.cookie);
    assert.equal(noFolio.status, 200);
    assert.equal(noFolio.json.item.folio, null);
    assert.ok(await AuditLog.exists({ action: 'tax.boleta_undo' }));
    /* Al día siguiente ya no se puede deshacer. */
    t.ctx.clock.now += DAY;
    const late = await t.post(`/api/admin/boletas/${other.id}/undo`, {}, t.admin.cookie);
    assert.equal(late.status, 409);
    assert.equal(late.json.error, 'undo_expired');
    const all = await t.get('/api/admin/boletas?status=all&month=2027-01', t.admin.cookie);
    assert.equal(all.json.items.length, 2);
  });

  test('AC-14 reembolso de boleta emitida → nota de crédito por emitir; de una por emitir → no_corresponde', async () => {
    const a = await t.payOnline({ time: '12:00' });
    const b = await t.payOnline({ time: '14:00' });
    const ra = await TaxRecord.findOne({ sourceKey: `online:${a.pi.id}` }).lean();
    assert.equal((await t.post(`/api/admin/boletas/${ra._id}/issued`, { folio: '77' }, t.admin.cookie)).status, 200);
    for (const x of [a, b]) {
      await Appointment.updateOne({ _id: x.id }, { $set: { 'payment.status': 'reembolso_pendiente' } });
      assert.equal((await t.post(`/api/admin/appointments/${x.id}/refund`, {}, t.admin.cookie)).status, 200);
      const refId = (await Appointment.findById(x.id).lean()).payment.fintoc.refundId;
      t.fx.setRefund(refId, { status: 'succeeded' });
      assert.equal((await t.hook('refund.succeeded', { id: refId })).status, 200);
    }
    const nc = await TaxRecord.findOne({ sourceKey: `online:${a.pi.id}`, docType: 61 }).lean();
    assert.equal(nc.status, 'por_emitir');
    assert.equal(nc.refFolio, '77');
    assert.equal((await TaxRecord.findOne({ sourceKey: `online:${b.pi.id}`, docType: 39 }).lean()).status, 'no_corresponde');
    assert.equal(await TaxRecord.countDocuments({ sourceKey: `online:${b.pi.id}`, docType: 61 }), 0);
    const list = await t.get('/api/admin/boletas', t.admin.cookie);
    assert.equal(list.json.counts.notasCreditoPorEmitir, 1);
    assert.ok(list.json.items.some((x) => x.docType === 61 && x.refFolio === '77'));
    const mark = await t.post(`/api/admin/boletas/${nc._id}/issued`, { folio: '9' }, t.admin.cookie);
    assert.equal(mark.status, 200);
    assert.ok(await AuditLog.exists({ action: 'tax.credit_note_issued' }));
  });

  test('AC-14 una boleta pendiente por más de 3 días genera un aviso diario agrupado (uno por día)', async () => {
    await t.payOnline({ time: '12:00' });
    await t.collectLocal({ time: '15:00' });
    const tr = t.ctx.app.locals.taxRecords;
    assert.equal((await tr.runReminders()).sent, false, 'todavía no tienen 3 días');
    t.ctx.clock.now += 3 * DAY + HOUR;
    assert.equal((await tr.runReminders()).sent, true);
    assert.equal((await tr.runReminders()).sent, false, 'una vez por día');
    const n = await PanelNotification.find({ kind: 'boletas_por_emitir' }).lean();
    assert.equal(n.length, 1);
    assert.match(n[0].title, /^2 boletas por emitir/);
    t.ctx.clock.now += DAY;
    assert.equal((await tr.runReminders()).sent, true);
    assert.equal(t.ctx.mailer.outbox.filter((m) => m.template === 'admin_boletas_por_emitir').length, 2);
  });

  test('VERIF-2 CB-13 pago a las 23:50 del 31-12 (Chile) procesado después de medianoche → boleta por emitir fechada el 31-12', async () => {
    await t.boot({ envOver: { FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' }, now: Date.parse('2027-01-01T02:40:00Z') });
    const b = await t.book({ date: '2027-01-04' });
    await t.post(`/api/wstyle/appointments/${b.id}/checkout`, {}, b.client.cookie);
    t.ctx.clock.now = Date.parse('2027-01-01T02:50:00Z'); // 23:50 del 31-12 en Santiago
    const pi = t.fx.pay(t.fx.lastSession().id, { paymentType: 'card' });
    t.ctx.clock.now = Date.parse('2027-01-01T03:20:00Z'); // 00:20 del 01-01: llega el webhook
    await t.hook('payment_intent.succeeded', { id: pi.id });
    const r = await TaxRecord.findOne({ sourceKey: `online:${pi.id}` }).lean();
    assert.deepEqual([r.kind, r.status], ['boleta', 'por_emitir']);
    assert.equal(r.chargedAt.toISOString(), '2027-01-01T02:50:00.000Z');
    /* R2-G: payment.paidAt también es la fecha del pago aprobado (cruza el cambio de mes). */
    assert.equal((await Appointment.findById(b.id).lean()).payment.paidAt.toISOString(), '2027-01-01T02:50:00.000Z');
  });

  test('VERIF-5/6/10/11 aviso a 2d23h no sale; voucher reembolsado sin NC; issuedAt futuro o anterior al cobro → 400; deshacer con NC → 409', async () => {
    await t.boot({ envOver: { FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } });
    const v = await t.payOnline({ time: '12:00', paymentType: 'card' });
    const m = await t.payOnline({ time: '13:00' });
    const tr = t.ctx.app.locals.taxRecords;
    t.ctx.clock.now += 3 * DAY - HOUR;
    assert.equal((await tr.runReminders()).sent, false, 'a 2d23h todavía no');
    /* Reembolso del voucher → ninguna NC. */
    await Appointment.updateOne({ _id: v.id }, { $set: { 'payment.status': 'reembolso_pendiente' } });
    await t.post(`/api/admin/appointments/${v.id}/refund`, {}, t.admin.cookie);
    const refV = (await Appointment.findById(v.id).lean()).payment.fintoc.refundId;
    t.fx.setRefund(refV, { status: 'succeeded' });
    await t.hook('refund.succeeded', { id: refV });
    assert.equal(await TaxRecord.countDocuments({ sourceKey: `online:${v.pi.id}`, docType: 61 }), 0);
    assert.equal((await TaxRecord.findOne({ sourceKey: `online:${v.pi.id}` }).lean()).status, 'respaldado');
    /* issuedAt inválido. */
    const rm = await TaxRecord.findOne({ sourceKey: `online:${m.pi.id}` }).lean();
    const fut = await t.post(`/api/admin/boletas/${rm._id}/issued`, { issuedAt: new Date(t.ctx.clock.now + 2 * DAY).toISOString() }, t.admin.cookie);
    assert.equal(fut.status, 400);
    const prev = await t.post(`/api/admin/boletas/${rm._id}/issued`, { issuedAt: new Date(rm.chargedAt.getTime() - 2 * DAY).toISOString() }, t.admin.cookie);
    assert.equal(prev.status, 400);
    /* Emitida + reembolso → NC; deshacer la boleta con la NC viva → 409. */
    assert.equal((await t.post(`/api/admin/boletas/${rm._id}/issued`, { folio: '5' }, t.admin.cookie)).status, 200);
    await Appointment.updateOne({ _id: m.id }, { $set: { 'payment.status': 'reembolso_pendiente' } });
    await t.post(`/api/admin/appointments/${m.id}/refund`, {}, t.admin.cookie);
    const refM = (await Appointment.findById(m.id).lean()).payment.fintoc.refundId;
    t.fx.setRefund(refM, { status: 'succeeded' });
    await t.hook('refund.succeeded', { id: refM });
    assert.equal(await TaxRecord.countDocuments({ sourceKey: `online:${m.pi.id}`, docType: 61 }), 1);
    const undo = await t.post(`/api/admin/boletas/${rm._id}/undo`, {}, t.admin.cookie);
    assert.equal(undo.status, 409);
    assert.equal(undo.json.error, 'credit_note_exists');
  });

  test('R2-A puente TaxRecord ↔ taxDoc: "Registrar boleta" emite el TaxRecord y marcar emitida fija el taxDoc; deshacer limpia ambos', async () => {
    await t.boot({ envOver: { SII_TAX_PROVIDER: 'manual' } });
    /* Sentido 1: PaymentSheet (registerBoleta) → TaxRecord emitida, fuera de la lista y del aviso. */
    const a = await t.payOnline({ time: '12:00' });
    const reg = await t.post(`/api/admin/payments/${a.id}/boleta`, { number: '777' }, t.admin.cookie);
    assert.equal(reg.status, 200, JSON.stringify(reg.json));
    const ra = await TaxRecord.findOne({ sourceKey: `online:${a.pi.id}`, docType: 39 }).lean();
    assert.deepEqual([ra.status, ra.folio], ['emitida', '777']);
    assert.equal((await t.post(`/api/admin/boletas/${ra._id}/issued`, { folio: '778' }, t.admin.cookie)).status, 409);
    const list = await t.get('/api/admin/boletas?status=por_emitir', t.admin.cookie);
    assert.equal(list.json.items.length, 0);
    /* Corregir el N° en el PaymentSheet actualiza el folio (idempotente). */
    assert.equal((await t.post(`/api/admin/payments/${a.id}/boleta`, { number: '779' }, t.admin.cookie)).status, 200);
    assert.equal((await TaxRecord.findById(ra._id).lean()).folio, '779');
    /* Sentido 2: Boletas por emitir → taxDoc en la cita (ya no ofrece "Registrar boleta"). */
    const b = await t.payOnline({ time: '13:00' });
    const rb = await TaxRecord.findOne({ sourceKey: `online:${b.pi.id}`, docType: 39 }).lean();
    assert.equal((await t.post(`/api/admin/boletas/${rb._id}/issued`, { folio: '880' }, t.admin.cookie)).status, 200);
    let apptB = await Appointment.findById(b.id).lean();
    assert.deepEqual([apptB.payment.taxDoc.kind, apptB.payment.taxDoc.number], ['boleta_sii', '880']);
    const pays = await t.get('/api/admin/payments?month=2027-01', t.admin.cookie);
    const rowB = pays.json.items.find((x) => x.appointmentId === b.id && x.kind === 'online');
    assert.equal(rowB.backing, 'boleta_sii');
    assert.equal(rowB.canRegisterBoleta, true);
    assert.equal(rowB.boletaNumber, '880');
    /* Sin folio: igual queda respaldada (sin número visible). */
    const c = await t.payOnline({ time: '14:00' });
    const rc = await TaxRecord.findOne({ sourceKey: `online:${c.pi.id}`, docType: 39 }).lean();
    assert.equal((await t.post(`/api/admin/boletas/${rc._id}/issued`, {}, t.admin.cookie)).status, 200);
    const pays2 = await t.get('/api/admin/payments?month=2027-01', t.admin.cookie);
    const rowC = pays2.json.items.find((x) => x.appointmentId === c.id && x.kind === 'online');
    assert.equal(rowC.backing, 'boleta_sii');
    assert.equal(rowC.boletaNumber, null);
    /* Deshacer → la cita vuelve a "sin respaldo". */
    assert.equal((await t.post(`/api/admin/boletas/${rb._id}/undo`, {}, t.admin.cookie)).status, 200);
    apptB = await Appointment.findById(b.id).lean();
    assert.equal(apptB.payment.taxDoc?.kind, undefined);
    /* Cobro en el local con boleta registrada al cobrar → nace emitida. */
    const l = await t.book({ time: '15:00', method: 'local' });
    await Appointment.updateOne({ _id: l.id }, { $set: { status: 'confirmada' } });
    assert.equal((await t.post(`/api/admin/appointments/${l.id}/collect`, { method: 'efectivo', boletaNumber: '990' }, t.admin.cookie)).status, 200);
    const rl = await TaxRecord.findOne({ sourceKey: `local:${l.id}`, docType: 39 }).lean();
    assert.deepEqual([rl.status, rl.folio], ['emitida', '990']);
  });

  test('R2-B rendición fase1: cobros anteriores a SPEC-70 (sin TaxRecord) no son "Cobro sin respaldo"', async () => {
    const old = await t.collectLocal({ time: '15:00' });
    /* Simula un cobro de antes del merge: sin su TaxRecord. */
    await TaxRecord.deleteMany({ appointmentId: old.id });
    let rend = await t.get('/api/admin/rendicion?month=2027-01', t.admin.cookie);
    assert.equal(rend.json.fase1.boletas.cuadreOk, true, JSON.stringify(rend.json.fase1.boletas.diferencias));
    /* Un cobro posterior al primer TaxRecord sin respaldo sí es diferencia. */
    t.ctx.clock.now += HOUR;
    await t.payOnline({ time: '12:00' });
    const lost = await t.collectLocal({ time: '16:00' });
    await TaxRecord.deleteMany({ appointmentId: lost.id });
    rend = await t.get('/api/admin/rendicion?month=2027-01', t.admin.cookie);
    assert.equal(rend.json.fase1.boletas.diferencias.length, 1, JSON.stringify(rend.json.fase1.boletas.diferencias));
  });

  test('K13 "deshacer el mismo día" se cuenta en hora de Chile (alrededor de la medianoche UTC)', async () => {
    const a = await t.payOnline({ time: '12:00' });
    const b = await t.payOnline({ time: '13:00' });
    const ra = await TaxRecord.findOne({ sourceKey: `online:${a.pi.id}` }).lean();
    const rb = await TaxRecord.findOne({ sourceKey: `online:${b.pi.id}` }).lean();
    /* Marcada 20:30 de Chile (23:30Z) y deshecha 21:30 de Chile (00:30Z del día UTC siguiente) → mismo día. */
    t.ctx.clock.now = Date.parse('2027-01-10T23:30:00Z');
    assert.equal((await t.post(`/api/admin/boletas/${ra._id}/issued`, {}, t.admin.cookie)).status, 200);
    t.ctx.clock.now = Date.parse('2027-01-11T00:30:00Z');
    assert.equal((await t.post(`/api/admin/boletas/${ra._id}/undo`, {}, t.admin.cookie)).status, 200);
    /* Marcada 23:50 de Chile (02:50Z) y deshecha 00:10 de Chile del día siguiente (03:10Z, mismo día UTC) → 409. */
    t.ctx.clock.now = Date.parse('2027-01-11T02:50:00Z');
    assert.equal((await t.post(`/api/admin/boletas/${rb._id}/issued`, {}, t.admin.cookie)).status, 200);
    t.ctx.clock.now = Date.parse('2027-01-11T03:10:00Z');
    const u = await t.post(`/api/admin/boletas/${rb._id}/undo`, {}, t.admin.cookie);
    assert.equal(u.status, 409);
    assert.equal(u.json.error, 'undo_expired');
  });

  test('R3-1/2/5 modo voucher (default): transferencia Fintoc acepta boleta manual; cuadre SPEC-37 sin "boleta sobre voucher" ni "reembolso con boleta"; folio en Mis citas', async () => {
    const a = await t.payOnline({ time: '12:00' });
    let pays = await t.get('/api/admin/payments?month=2027-01', t.admin.cookie);
    assert.equal(pays.json.items.find((x) => x.appointmentId === a.id && x.kind === 'online').canRegisterBoleta, true);
    const reg = await t.post(`/api/admin/payments/${a.id}/boleta`, { number: '901' }, t.admin.cookie);
    assert.equal(reg.status, 200, JSON.stringify(reg.json));
    assert.equal((await TaxRecord.findOne({ sourceKey: `online:${a.pi.id}`, docType: 39 }).lean()).folio, '901');
    /* RN-19: el cliente ve "Boleta N° 901" aunque el folio entró por la ficha. */
    assert.equal((await Appointment.findById(a.id).lean()).payment.receipt?.boletaFolio, '901');
    const mine = await t.get(`/api/wstyle/appointments/${a.id}`, a.client.cookie);
    assert.equal(mine.json.payment.boletaFolio, '901');
    /* La otra dirección del puente, también en modo voucher. */
    const b = await t.payOnline({ time: '13:00' });
    const rb = await TaxRecord.findOne({ sourceKey: `online:${b.pi.id}`, docType: 39 }).lean();
    assert.equal((await t.post(`/api/admin/boletas/${rb._id}/issued`, { folio: '902' }, t.admin.cookie)).status, 200);
    let rend = await t.get('/api/admin/rendicion?month=2027-01', t.admin.cookie);
    assert.equal(rend.json.cuadre.ok, true, JSON.stringify(rend.json.cuadre.differences));
    assert.equal(rend.json.fase1.boletas.cuadreOk, true);
    /* Reembolso de una transferencia con boleta emitida: lo cubre la NC de fase 1, no es diferencia SPEC-37. */
    await Appointment.updateOne({ _id: b.id }, { $set: { 'payment.status': 'reembolso_pendiente' } });
    await t.post(`/api/admin/appointments/${b.id}/refund`, {}, t.admin.cookie);
    const refB = (await Appointment.findById(b.id).lean()).payment.fintoc.refundId;
    t.fx.setRefund(refB, { status: 'succeeded' });
    await t.hook('refund.succeeded', { id: refB });
    rend = await t.get('/api/admin/rendicion?month=2027-01', t.admin.cookie);
    assert.ok(!rend.json.cuadre.differences.some((d) => ['boleta_sobre_voucher', 'reembolso_con_boleta'].includes(d.reason)), JSON.stringify(rend.json.cuadre.differences));
  });

  test('R3-2 tarjeta Fintoc con voucher: "Registrar boleta" → 409 already_backed nombrando a Fintoc', async () => {
    await t.boot({ envOver: { FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } });
    const c = await t.payOnline({ time: '12:00', paymentType: 'card' });
    const pays = await t.get('/api/admin/payments?month=2027-01', t.admin.cookie);
    assert.equal(pays.json.items.find((x) => x.appointmentId === c.id && x.kind === 'online').canRegisterBoleta, false);
    const r = await t.post(`/api/admin/payments/${c.id}/boleta`, { number: '903' }, t.admin.cookie);
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'already_backed');
    assert.match(r.json.message, /Fintoc/);
    assert.doesNotMatch(r.json.message, /Mercado Pago/);
  });

  test('R3-3 gift card emitida sin folio: el marcador interno no aparece en la lista ni en el CSV', async () => {
    const { GiftCard } = await import('../src/models/index.js');
    await Business.updateOne({}, { $set: { 'giftCards.onlineEnabled': true } });
    const c = await makeClient({ email: 'gcsf@clientes.test' });
    const g = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcsf@clientes.test' }, c.cookie);
    assert.equal(g.status, 201, JSON.stringify(g.json));
    const pi = t.fx.pay(t.fx.lastSession().id);
    await t.hook('payment_intent.succeeded', { id: pi.id });
    const r = await TaxRecord.findOne({ sourceKey: `giftcard:${g.json.id}`, docType: 39 }).lean();
    assert.equal((await t.post(`/api/admin/boletas/${r._id}/issued`, {}, t.admin.cookie)).status, 200);
    assert.match((await GiftCard.findById(g.json.id).lean()).payment.taxDoc.number, /^SF-/);
    const pays = await t.get('/api/admin/payments?month=2027-01', t.admin.cookie);
    const row = pays.json.items.find((x) => x.giftCardId === g.json.id);
    assert.equal(row.backing, 'boleta_sii');
    assert.equal(row.boletaNumber, null);
    assert.doesNotMatch(JSON.stringify(pays.json), /SF-/);
    const csv = await fetch(`${t.ctx.base}/api/admin/rendicion.csv?month=2027-01`, { headers: { cookie: t.admin.cookie } });
    assert.equal(csv.status, 200);
    assert.doesNotMatch(await csv.text(), /SF-/);
  });

  test('BR-1 fecha de emisión por día de Chile: 9:00 con la fecha de hoy → 200; mañana → 400; día anterior al cobro → 400; otra fecha = ese día', async () => {
    const a = await t.payOnline({ time: '12:00' });
    const b = await t.payOnline({ time: '13:00' });
    const c = await t.payOnline({ time: '14:00' });
    const [ra, rb, rc] = await Promise.all([a, b, c].map((x) => TaxRecord.findOne({ sourceKey: `online:${x.pi.id}` }).lean()));
    /* 09:00 del 12-01-2027 en Chile (verano, -03). */
    t.ctx.clock.now = Date.parse('2027-01-12T12:00:00Z');
    let r = await t.post(`/api/admin/boletas/${ra._id}/issued`, { issuedAt: '2027-01-12' }, t.admin.cookie);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.item.issuedAt, new Date(t.ctx.clock.now).toISOString());
    /* El formato viejo del panel (mediodía -03:00) a las 9:00 tampoco es "futuro": se valida por día. */
    r = await t.post(`/api/admin/boletas/${rb._id}/issued`, { issuedAt: '2027-01-12T12:00:00-03:00' }, t.admin.cookie);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((await t.post(`/api/admin/boletas/${rc._id}/issued`, { issuedAt: '2027-01-13' }, t.admin.cookie)).status, 400);
    assert.equal((await t.post(`/api/admin/boletas/${rc._id}/issued`, { issuedAt: '2027-01-09' }, t.admin.cookie)).status, 400);
    /* Otra fecha válida (el día del cobro, 10-01) → se guarda dentro de ese día de Chile. */
    r = await t.post(`/api/admin/boletas/${rc._id}/issued`, { issuedAt: '2027-01-10' }, t.admin.cookie);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const d = new Date(r.json.item.issuedAt).getTime();
    assert.ok(d >= Date.parse('2027-01-10T03:00:00Z') && d < Date.parse('2027-01-11T03:00:00Z'), r.json.item.issuedAt);
  });

  test('BR-2 respaldo de cobros Fintoc: "Por emitir" (no "Sin respaldo") en Movimientos y por respaldo; voucher de tarjeta como voucher Fintoc; CSV con pasarela y etiqueta del medio', async () => {
    await t.boot({ envOver: { FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } });
    const tr = await t.payOnline({ time: '12:00' });
    const card = await t.payOnline({ time: '13:00', paymentType: 'card' });
    const pays = await t.get('/api/admin/payments?month=2027-01', t.admin.cookie);
    const rowT = pays.json.items.find((x) => x.appointmentId === tr.id && x.kind === 'online');
    const rowC = pays.json.items.find((x) => x.appointmentId === card.id && x.kind === 'online');
    assert.equal(rowT.backing, 'por_emitir');
    assert.equal(rowT.backingLabel, 'Por emitir');
    assert.equal(rowT.gateway, 'fintoc');
    assert.equal(rowC.backing, 'voucher_fintoc');
    assert.equal(pays.json.totals.byBacking.sin_respaldo, 0);
    assert.equal(pays.json.totals.byBacking.por_emitir, rowT.amountCLP);
    assert.equal(pays.json.totals.unbacked.count, 0);
    const rend = await t.get('/api/admin/rendicion?month=2027-01', t.admin.cookie);
    assert.equal(rend.json.byBacking.sin_respaldo.count, 0);
    assert.equal(rend.json.byBacking.por_emitir.count, 1);
    assert.equal(rend.json.byBacking.voucher_fintoc.count, 1);
    assert.equal(rend.json.cuadre.ok, true, JSON.stringify(rend.json.cuadre));
    assert.equal(rend.json.unbacked.length, 0);
    const csv = await (await fetch(`${t.ctx.base}/api/admin/rendicion.csv?month=2027-01`, { headers: { cookie: t.admin.cookie } })).text();
    const header = csv.replace(/^﻿/, '').split(/\r\n/)[0].split(',');
    assert.ok(header.includes('ID pago') && header.includes('Comisión pasarela') && header.includes('Pasarela'), header.join('|'));
    assert.doesNotMatch(header.join(','), /MP/);
    const line = csv.split(/\r\n/).find((l) => l.includes(tr.pi.id));
    assert.equal(line.split(',')[header.indexOf('Pasarela')], 'Fintoc');
    assert.equal(line.split(',')[header.indexOf('Respaldo')], 'Por emitir');
  });

  test('AC-15 rendición del mes: respaldos, neto/IVA, NC, comisiones Fintoc, 10 % por receptor, contracargo aparte, cuadre y CSV', async () => {
    const tr = await t.payOnline({ time: '12:00', fee: 300 });
    const card = await t.payOnline({ time: '13:00', paymentType: 'card', fee: 500 });
    const refunded = await t.payOnline({ time: '14:00', fee: 300 });
    const disputed = await t.payOnline({ time: '17:00', fee: 300 });
    await t.confirmDeposit({ time: '16:00', amount: 5000 });
    await t.collectLocal({ time: '15:00', method: 'efectivo' });
    const gc = await t.post('/api/admin/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Camila', to: 'Vale', localMethod: 'efectivo' }, t.admin.cookie);
    assert.equal(gc.status, 201);
    /* Una boleta emitida (la de la transferencia). */
    const rtr = await TaxRecord.findOne({ sourceKey: `online:${tr.pi.id}` }).lean();
    await t.post(`/api/admin/boletas/${rtr._id}/issued`, { folio: '100' }, t.admin.cookie);
    /* Reembolso (por emitir → no_corresponde) y contracargo. */
    await Appointment.updateOne({ _id: refunded.id }, { $set: { 'payment.status': 'reembolso_pendiente' } });
    await t.post(`/api/admin/appointments/${refunded.id}/refund`, {}, t.admin.cookie);
    const refId = (await Appointment.findById(refunded.id).lean()).payment.fintoc.refundId;
    t.fx.setRefund(refId, { status: 'succeeded' });
    await t.hook('refund.succeeded', { id: refId });
    await t.hook('dispute.lost', { id: 'dsp_9', payment_intent: disputed.pi.id, status: 'lost' });

    const rend = await t.get('/api/admin/rendicion?month=2027-01', t.admin.cookie);
    assert.equal(rend.status, 200, JSON.stringify(rend.json));
    const f = rend.json.fase1;
    /* Asserts viejos de SPEC-37 siguen en su lugar. */
    assert.ok(rend.json.byBacking && rend.json.cuadre && rend.json.totals);
    assert.deepEqual(
      { e: f.boletas.emitidas, eCLP: f.boletas.emitidasCLP, p: f.boletas.pendientes, pCLP: f.boletas.pendientesCLP, v: f.boletas.voucherCount, ncE: f.boletas.ncEmitidas, ncP: f.boletas.ncPendientes },
      /* pendientes: tarjeta 18.000 + contracargo 18.000 + seña 5.000 + local 18.000 + gift card 20.000 */
      { e: 1, eCLP: 18000, p: 5, pCLP: 79000, v: 0, ncE: 0, ncP: 0 }
    );
    assert.equal(f.boletas.cuadreOk, true, JSON.stringify(f.boletas.diferencias));
    assert.equal(f.fintocFeesCLP, 1400);
    assert.deepEqual(f.platform.byReceiver, [{ receiver: 'pedro_persona_natural', approvedCLP: 7200, refundedCLP: 1800, netCLP: 5400 }]);
    assert.equal(f.platform.totalCLP, 5400);
    assert.equal(f.platform.percent, 10);
    assert.deepEqual(f.chargebacks, { count: 1, totalCLP: 18000 });
    assert.deepEqual(f.offlineSales, { depositsCLP: 5000, localCLP: 18000, platformFeePorLiquidarCLP: null });
    const ch = Object.fromEntries(f.byChannel.map((c) => [`${c.channel}|${c.method}`, c.totalCLP]));
    assert.equal(ch['fintoc|transferencia'], 54000);
    assert.equal(ch['fintoc|tarjeta'], 18000);
    assert.equal(ch['deposit|transferencia'], 5000);
    assert.equal(ch['local|efectivo'], 18000);
    assert.equal(ch['giftcard|efectivo'], 20000);
    assert.match(f.f29Note, /^El SII consolida tus boletas y vouchers/);
    void card;

    /* Diferencia: una boleta emitida reembolsada sin nota de crédito → se lista. */
    const rcard = await TaxRecord.findOne({ sourceKey: `online:${card.pi.id}` }).lean();
    await t.post(`/api/admin/boletas/${rcard._id}/issued`, { folio: '101' }, t.admin.cookie);
    await Appointment.updateOne({ _id: card.id }, { $set: { 'payment.status': 'reembolsado', 'payment.refundedAt': new Date(t.ctx.clock.now) } });
    const rend2 = await t.get('/api/admin/rendicion?month=2027-01', t.admin.cookie);
    assert.equal(rend2.json.fase1.boletas.cuadreOk, false);
    assert.ok(rend2.json.fase1.boletas.diferencias.some((d) => /sin nota de crédito/.test(d)));

    /* CSV con las mismas cifras. */
    const res = await fetch(`${t.ctx.base}/api/admin/rendicion.csv?month=2027-01`, { headers: { Cookie: t.admin.cookie } });
    const csv = await res.text();
    assert.match(csv, /10 % plataforma \(pedro_persona_natural\)[;,]"?7200"?[;,]"?-1800"?[;,]"?5400"?/);
    assert.match(csv, /Comisiones Fintoc[;,]"?1400"?/);
    assert.match(csv, /Boletas manuales emitidas[;,]"?2"?[;,]"?36000"?/);

    /* PLATFORM_FEE_APPLIES_OFFLINE=true → 10 % por liquidar de seña + local. */
    void MIN;
  });

  /* ─── Ronda de tests (mutaciones vivas del verifier de test-quality) ─── */
  test('F04 corte de la rendición = PRIMER TaxRecord: un cobro sin respaldo entre el primero y el último se lista', async () => {
    await t.payOnline({ time: '12:00' });
    t.ctx.clock.now += HOUR;
    const lost = await t.collectLocal({ time: '15:00' });
    await TaxRecord.deleteMany({ appointmentId: lost.id });
    t.ctx.clock.now += HOUR;
    await t.payOnline({ time: '13:00' });
    const rend = await t.get('/api/admin/rendicion?month=2027-01', t.admin.cookie);
    const diffs = rend.json.fase1.boletas.diferencias;
    assert.equal(diffs.length, 1, JSON.stringify(diffs));
    assert.match(diffs[0], /Cobro sin respaldo/);
  });

  test('X03 "Registrar boleta" en un cobro del local marca emitido su TaxRecord local:<id> (sin doble emisión)', async () => {
    await t.boot({ envOver: { SII_TAX_PROVIDER: 'manual' } });
    const l = await t.collectLocal({ time: '15:00' });
    let r = await TaxRecord.findOne({ sourceKey: `local:${l.id}`, docType: 39 }).lean();
    assert.equal(r.status, 'por_emitir');
    const reg = await t.post(`/api/admin/payments/${l.id}/boleta`, { number: '555' }, t.admin.cookie);
    assert.equal(reg.status, 200, JSON.stringify(reg.json));
    r = await TaxRecord.findById(r._id).lean();
    assert.deepEqual([r.status, r.folio], ['emitida', '555']);
    assert.equal(await TaxRecord.countDocuments({ appointmentId: l.id, docType: 39 }), 1);
    const list = await t.get('/api/admin/boletas?status=por_emitir', t.admin.cookie);
    assert.equal(list.json.items.length, 0);
  });

  test('X05b corregir el N° desde la ficha actualiza el folio que ve el cliente (receipt.boletaFolio)', async () => {
    await t.boot({ envOver: { SII_TAX_PROVIDER: 'manual' } });
    const a = await t.payOnline({ time: '12:00' });
    assert.equal((await t.post(`/api/admin/payments/${a.id}/boleta`, { number: '777' }, t.admin.cookie)).status, 200);
    assert.equal((await Appointment.findById(a.id).lean()).payment.receipt?.boletaFolio, '777');
    assert.equal((await t.post(`/api/admin/payments/${a.id}/boleta`, { number: '779' }, t.admin.cookie)).status, 200);
    assert.equal((await Appointment.findById(a.id).lean()).payment.receipt?.boletaFolio, '779');
    assert.equal((await TaxRecord.findOne({ sourceKey: `online:${a.pi.id}`, docType: 39 }).lean()).folio, '779');
  });

  test('X17 deshacer la boleta de una gift card limpia su taxDoc', async () => {
    const { GiftCard } = await import('../src/models/index.js');
    await Business.updateOne({}, { $set: { 'giftCards.onlineEnabled': true } });
    const c = await makeClient({ email: 'gcundo@clientes.test' });
    const g = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcundo@clientes.test' }, c.cookie);
    assert.equal(g.status, 201, JSON.stringify(g.json));
    const pi = t.fx.pay(t.fx.lastSession().id);
    await t.hook('payment_intent.succeeded', { id: pi.id });
    const r = await TaxRecord.findOne({ sourceKey: `giftcard:${g.json.id}`, docType: 39 }).lean();
    assert.equal((await t.post(`/api/admin/boletas/${r._id}/issued`, { folio: '450' }, t.admin.cookie)).status, 200);
    assert.equal((await GiftCard.findById(g.json.id).lean()).payment.taxDoc?.number, '450');
    assert.equal((await t.post(`/api/admin/boletas/${r._id}/undo`, {}, t.admin.cookie)).status, 200);
    assert.equal((await GiftCard.findById(g.json.id).lean()).payment.taxDoc, undefined);
  });

  test('X20 CB-15 marcar la boleta de la seña no escribe el taxDoc de la cita ni tapa la boleta del resto', async () => {
    const dep = await t.confirmDeposit({ time: '16:00', amount: 5000 });
    const rd = await TaxRecord.findOne({ sourceKey: `deposit:${dep.id}`, docType: 39 }).lean();
    assert.equal((await t.post(`/api/admin/boletas/${rd._id}/issued`, { folio: '600' }, t.admin.cookie)).status, 200);
    let appt = await Appointment.findById(dep.id).lean();
    assert.equal(appt.payment.taxDoc, undefined, 'la seña no respalda el pago de la cita');
    assert.equal(appt.payment.receipt?.boletaFolio, undefined);
    /* El resto se cobra en el local: su boleta queda por emitir (no hereda el folio de la seña). */
    await Appointment.updateOne({ _id: dep.id }, { $set: { status: 'confirmada' } });
    assert.equal((await t.post(`/api/admin/appointments/${dep.id}/collect`, { method: 'tarjeta' }, t.admin.cookie)).status, 200);
    const rl = await TaxRecord.findOne({ sourceKey: `local:${dep.id}`, docType: 39 }).lean();
    assert.deepEqual([rl.status, rl.folio ?? null, rl.amountCLP], ['por_emitir', null, 13000]);
    appt = await Appointment.findById(dep.id).lean();
    assert.equal(appt.payment.taxDoc, undefined);
    const list = await t.get('/api/admin/boletas?status=por_emitir', t.admin.cookie);
    assert.ok(list.json.items.some((x) => x.id === String(rl._id) || x._id === String(rl._id)), JSON.stringify(list.json.items.map((x) => x.id)));
  });
});
