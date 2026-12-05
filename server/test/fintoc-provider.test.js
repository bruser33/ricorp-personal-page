/* SPEC-70 AC-04: Mercado Pago single-seller deshabilitado en producción (RN-04) y CB-16 (un pago de
   Mercado Pago existente sigue con su webhook y su reembolso). BD de test real; MP simulado en su borde HTTP. */
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Appointment, Business } from '../src/models/index.js';
import { zonedToUtc } from '../src/domain/time.js';
import { api, connectDb, disconnectDb, makeClient, MIN, PRO_A, resetDb, seed, start, stop } from './helpers.js';
import { fakeMercadoPago, MP_ENV, sendWebhook, signedHeaders } from './mp-fake.js';

const TZ = 'America/Santiago';
const SUNDAY_9AM = Date.parse('2026-11-01T12:00:00Z');
const at = (time, date = '2026-11-02') => new Date(zonedToUtc(date, time, TZ)).toISOString();
const ADMIN_EMAIL = 'dueno@wstyle.test';

describe('SPEC-70 AC-04 Mercado Pago deshabilitado en producción', () => {
  before(connectDb);
  after(disconnectDb);
  let ctx = null;
  after(async () => ctx && stop(ctx.server));

  test('NODE_ENV=production + ONLINE_PAYMENTS_PROVIDER=mercadopago → no se ofrece y no se llama a /checkout/preferences; un pago MP existente sigue con su webhook y su reembolso', async () => {
    await resetDb();
    const seeded = await seed({ pros: [PRO_A] });
    await Business.updateOne({}, { $set: { 'payments.onlineEnabled': true, 'payments.localEnabled': true } });
    const mp = fakeMercadoPago();
    const logs = [];
    const logger = { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')) };
    ctx = await start({ now: SUNDAY_9AM, env: { ...MP_ENV, NODE_ENV: 'production', ONLINE_PAYMENTS_PROVIDER: 'mercadopago', SUPERADMIN_EMAIL: ADMIN_EMAIL, RECEIPTS_STORAGE: 'fs' }, mercadoPagoFetch: mp.fetch, logger });
    assert.ok(logs.some((l) => /mercadopago/i.test(l) && /producción/.test(l)));
    const admin = await makeClient({ name: 'Dueño', email: ADMIN_EMAIL, roles: ['superadmin'] });
    const cat = await api(ctx.base, 'GET', '/api/wstyle/catalog');
    assert.equal(cat.json.business.payments.online, false);
    assert.equal(cat.json.business.payments.provider, 'none');
    const c = await makeClient({});
    const book = await api(ctx.base, 'POST', '/api/wstyle/appointments', { cookie: c.cookie, body: { serviceId: 'corte', professionalId: String(seeded.pros[0]._id), startsAt: at('12:00'), mode: 'shop', acceptPolicies: true, paymentMethod: 'local' } });
    assert.equal(book.status, 201, JSON.stringify(book.json));
    const co = await api(ctx.base, 'POST', `/api/wstyle/appointments/${book.json.id}/checkout`, { cookie: c.cookie, body: {} });
    assert.equal(co.status, 503);
    assert.equal(mp.callsTo('POST', /^\/checkout\/preferences$/).length, 0);
    const info = await api(ctx.base, 'GET', '/api/admin/online-payments', { cookie: admin.cookie });
    assert.equal(info.json.provider, 'none');
    assert.equal(info.json.reason, 'mercadopago_blocked_in_production');

    /* CB-16: un pago de Mercado Pago anterior sigue procesando su webhook y su reembolso. */
    await Appointment.updateOne({ _id: book.json.id }, { $set: { status: 'pendiente_pago', 'payment.method': 'online', 'payment.status': 'pendiente', expiresAt: new Date(SUNDAY_9AM + 15 * MIN), 'payment.holdStartedAt': new Date(SUNDAY_9AM) } });
    mp.pay(book.json.id, { id: '5551', amount: 12000 });
    const wh = await sendWebhook(ctx.base, { dataId: '5551', headers: signedHeaders({ dataId: '5551', ts: String(ctx.clock.now) }) });
    assert.equal(wh.status, 200);
    assert.equal((await Appointment.findById(book.json.id).lean()).payment.status, 'pagado');
    await Appointment.updateOne({ _id: book.json.id }, { $set: { 'payment.status': 'reembolso_pendiente' } });
    const rf = await api(ctx.base, 'POST', `/api/admin/appointments/${book.json.id}/refund`, { cookie: admin.cookie, body: {} });
    assert.equal(rf.status, 200, JSON.stringify(rf.json));
    assert.equal(mp.callsTo('POST', /\/refunds$/).length, 1);
    assert.equal((await Appointment.findById(book.json.id).lean()).payment.status, 'reembolsado');
  });
});
