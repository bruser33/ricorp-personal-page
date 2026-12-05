/* SPEC-70 AC-02…AC-12: cobro en línea con Fintoc Split contra la BD de test REAL. Fintoc es un servicio
   externo: se simula su borde HTTP (test/fintoc-fake.js) y los webhooks se firman con Fintoc-Signature.
   Los envs son explícitos (nunca server/.env). */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Appointment, AuditLog, Business, PanelNotification, PaymentEvent, Professional } from '../src/models/index.js';
import { zonedToUtc } from '../src/domain/time.js';
import { api, connectDb, disconnectDb, HOUR, makeClient, MIN, PRO_A, PRO_B, resetDb, seed, start, stop } from './helpers.js';
import { fakeFintoc, fintocEvent, FINTOC_ENV, FINTOC_KEY, FINTOC_WEBHOOK_SECRET, PLATFORM, PLATFORM_ACCOUNT, PLATFORM_B, ROOT, sendFintocWebhook, signFintoc } from './fintoc-fake.js';

const TZ = 'America/Santiago';
const MONDAY = '2026-11-02';
const SUNDAY_9AM = Date.parse('2026-11-01T12:00:00Z');
const at = (time, date = MONDAY) => new Date(zonedToUtc(date, time, TZ)).toISOString();
const ADMIN_EMAIL = 'dueno@wstyle.test';
const SESSIONS = /^\/v2\/checkout_sessions$/;

function world({ env = FINTOC_ENV } = {}) {
  const t = { ctx: null, fx: null, seeded: null, admin: null, logs: [] };
  const logger = { log: (...a) => t.logs.push(a.join(' ')), warn: (...a) => t.logs.push(a.join(' ')), error: (...a) => t.logs.push(a.join(' ')) };
  t.logger = logger;
  t.now = () => t.ctx?.clock.now ?? SUNDAY_9AM;
  t.boot = async ({ envOver = {}, fresh = true, fake } = {}) => {
    if (t.ctx) await stop(t.ctx.server);
    if (fresh) {
      await resetDb();
      t.logs.length = 0;
      t.seeded = await seed({ pros: [PRO_A, PRO_B] });
      await Business.updateOne({}, { $set: { 'payments.onlineEnabled': true, 'payments.localEnabled': true, 'giftCards.onlineEnabled': true } });
    }
    const now = fresh ? SUNDAY_9AM : t.ctx?.clock.now ?? SUNDAY_9AM;
    /* El doble lee el reloj inyectado del server (expires_at ≥ ahora + 10 min). */
    t.fx = fake || (fresh || !t.fx ? fakeFintoc({ now: t.now }) : t.fx);
    t.ctx = null;
    t.ctx = await start({ now, env: { SUPERADMIN_EMAIL: ADMIN_EMAIL, ...env, ...envOver }, fintocFetch: t.fx.fetch, logger });
    if (fresh || !t.admin) t.admin = await makeClient({ name: 'Dueño', email: ADMIN_EMAIL, roles: ['superadmin'] });
  };
  t.stop = async () => t.ctx && stop(t.ctx.server);
  t.get = (path, cookie) => api(t.ctx.base, 'GET', path, { cookie });
  t.post = (path, body = {}, cookie) => api(t.ctx.base, 'POST', path, { body, cookie });
  t.put = (path, body = {}, cookie) => api(t.ctx.base, 'PUT', path, { body, cookie });
  t.pro = (i = 0) => t.seeded.pros[i];
  t.book = async ({ time = '12:00', service = 'corte-barba', pro = t.pro(0), method = 'online', client } = {}) => {
    const c = client || (await makeClient({ name: 'Ana Pérez', email: `ana${Math.random().toString(36).slice(2, 7)}@clientes.test`, phone: `+5699${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}` }));
    const r = await t.post('/api/wstyle/appointments', { serviceId: service, professionalId: String(pro._id), startsAt: at(time), mode: 'shop', acceptPolicies: true, paymentMethod: method }, c.cookie);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return { id: r.json.id, client: c };
  };
  t.checkout = (id, client) => t.post(`/api/wstyle/appointments/${id}/checkout`, {}, client.cookie);
  t.hook = (type, data, opts = {}) => sendFintocWebhook(t.ctx.base, fintocEvent(type, data), { tsMs: t.ctx.clock.now, ...opts });
  t.appt = (id) => Appointment.findById(id).lean();
  t.mails = (re) => t.ctx.mailer.outbox.filter((m) => re.test(m.template || ''));
  t.barberCookie = async (p = t.pro(0)) => {
    const c = await makeClient({ name: p.displayName, email: `sesion.${Math.random().toString(36).slice(2, 7)}@barberos.test`, roles: ['barber'] });
    await Professional.updateOne({ _id: p._id }, { userId: c.user._id });
    return c.cookie;
  };
  /* Reserva + checkout + pago aprobado + webhook. */
  t.paid = async (opts = {}) => {
    const b = await t.book(opts);
    const r = await t.checkout(b.id, b.client);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const pi = t.fx.pay(t.fx.lastSession().id, { paymentType: opts.paymentType || 'bank_transfer', fee: opts.fee ?? null });
    assert.equal((await t.hook('payment_intent.succeeded', { id: pi.id })).status, 200);
    return { ...b, pi };
  };
  return t;
}

describe('SPEC-70 Fintoc Split', () => {
  const t = world();
  before(connectDb);
  after(disconnectDb);
  beforeEach(() => t.boot());
  after(() => t.stop());

  test('AC-02 la Checkout Session lleva el split 90/10, metadata, URLs, expires_at ≥ ahora+10 min y la llave solo en el header', async () => {
    const cat = await t.get('/api/wstyle/catalog');
    assert.deepEqual(cat.json.business.payments, { online: true, local: true, provider: 'fintoc' });
    const { id, client } = await t.book();
    const r = await t.checkout(id, client);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.provider, 'fintoc');
    assert.match(r.json.initPoint, /^https:\/\/pay\.fintoc\.com\/cs_/);
    const [call] = t.fx.callsTo('POST', SESSIONS);
    const body = call.body;
    assert.equal(body.amount, 18000);
    assert.equal(body.currency, 'CLP');
    assert.deepEqual(body.split, [
      { entity_id: ROOT, type: 'flat', amount: 16200, charge_processing_fee: true },
      { entity_id: PLATFORM, type: 'flat', amount: 1800 },
    ]);
    assert.equal(body.metadata.appointment_id, id);
    for (const k of ['success_url', 'cancel_url']) assert.ok(body[k].startsWith(`https://ricorp.test/wstyle/cita/?id=${id}`), body[k]);
    assert.ok(Date.parse(body.expires_at) >= t.ctx.clock.now + 10 * MIN);
    assert.equal(call.headers.authorization, FINTOC_KEY);
    assert.ok(!JSON.stringify(body).includes(FINTOC_KEY));
    assert.ok(call.headers['idempotency-key']);
    const a = await t.appt(id);
    assert.equal(a.payment.provider, 'fintoc');
    assert.equal(a.payment.fintoc.checkoutSessionId, t.fx.lastSession().id);

    /* Cita ajena → 404; ya pagada → 409. */
    const other = await makeClient({});
    assert.equal((await t.checkout(id, other)).status, 404);
    const pi = t.fx.pay(t.fx.lastSession().id);
    await t.hook('payment_intent.succeeded', { id: pi.id });
    const again = await t.checkout(id, client);
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'already_paid');
  });

  test('AC-02 sin descuento automático ninguna entrada lleva charge_processing_fee', async () => {
    const fx = fakeFintoc({ autoFee: false, now: t.now });
    await t.boot({ envOver: { FINTOC_AUTO_FEE_DEDUCTION: 'false' }, fake: fx });
    const { id, client } = await t.book();
    const r = await t.checkout(id, client);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const [call] = fx.callsTo('POST', SESSIONS);
    assert.ok(call.body.split.every((e) => !('charge_processing_fee' in e)));
  });

  test('AC-02 la venta de gift cards en línea también lleva split (base = total de la compra)', async () => {
    const c = await makeClient({ email: 'comprador@clientes.test' });
    const cat = await t.get('/api/wstyle/catalog');
    assert.equal(cat.json.business.giftCards.provider, 'fintoc');
    const r = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'comprador@clientes.test' }, c.cookie);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const [call] = t.fx.callsTo('POST', SESSIONS);
    assert.equal(call.body.amount, 20000);
    assert.deepEqual(call.body.split, [
      { entity_id: ROOT, type: 'flat', amount: 18000, charge_processing_fee: true },
      { entity_id: PLATFORM, type: 'flat', amount: 2000 },
    ]);
    assert.equal(call.body.metadata.gift_card_id, r.json.id);
    /* Pagada → activa con su split congelado. */
    const pi = t.fx.pay(t.fx.lastSession().id, { paymentType: 'card' });
    assert.equal((await t.hook('payment_intent.succeeded', { id: pi.id })).status, 200);
    const { GiftCard } = await import('../src/models/index.js');
    const card = await GiftCard.findById(r.json.id).lean();
    assert.equal(card.status, 'activa');
    assert.equal(card.payment.split.platformCLP, 2000);
    assert.equal(card.payment.split.platformReceiver, 'pedro_persona_natural');
  });

  test('AC-03 nunca sin split: receptor no operativo, raíz no operativa, split_not_available → 503 y cero sesiones (cita y gift card) con alerta', async () => {
    const c = await makeClient({ email: 'gc@clientes.test' });
    const giftTry = () => t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gc@clientes.test' }, c.cookie);

    /* Receptor en waiting_initialization (detectado por el chequeo / entity.onboarding.*). */
    const { id, client } = await t.book();
    t.fx.setEntity(PLATFORM, 'waiting_initialization');
    assert.equal((await t.hook('entity.onboarding.rejected', { id: PLATFORM })).status, 200);
    let r = await t.checkout(id, client);
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'split_unavailable');
    assert.equal(r.json.reason, 'platform_not_operational');
    r = await giftTry();
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'split_unavailable');
    assert.equal(t.fx.callsTo('POST', SESSIONS).length, 0);
    assert.ok(await PanelNotification.exists({ kind: 'fintoc_split_unavailable' }));
    assert.ok(t.ctx.mailer.outbox.some((m) => m.to === 'pedro@plataforma.test' && /split/i.test(m.subject)));
    const cat = await t.get('/api/wstyle/catalog');
    assert.equal(cat.json.business.payments.online, false);

    /* Rechazado. */
    t.fx.setEntity(PLATFORM, 'rejected');
    await t.ctx.app.locals.fintocStatus.refresh();
    assert.equal((await t.checkout(id, client)).status, 503);

    /* Raíz no operativa. */
    t.fx.setEntity(PLATFORM, 'operational');
    t.fx.setEntity(ROOT, 'paused', { root: true });
    await t.ctx.app.locals.fintocStatus.refresh();
    r = await t.checkout(id, client);
    assert.equal(r.status, 503);
    assert.equal(r.json.reason, 'root_not_operational');
    assert.equal((await giftTry()).status, 503);
    assert.equal(t.fx.callsTo('POST', SESSIONS).length, 0);

    /* split_not_available (live): la primera sesión lo devuelve → latch, alerta y 503 desde ahí sin llamar. */
    t.fx.setEntity(ROOT, 'operational', { root: true });
    await t.ctx.app.locals.fintocStatus.refresh();
    t.fx.state.splitNotAvailable = true;
    r = await t.checkout(id, client);
    assert.equal(r.status, 503);
    assert.equal(r.json.reason, 'split_not_available');
    const n = t.fx.callsTo('POST', SESSIONS).length;
    assert.equal(n, 1);
    assert.equal((await t.checkout(id, client)).status, 503);
    assert.equal((await giftTry()).status, 503);
    assert.equal(t.fx.callsTo('POST', SESSIONS).length, n, 'después del latch no se llama a Fintoc');
    assert.ok(await PanelNotification.exists({ kind: 'fintoc_split_unavailable', body: /split en producción/ }));
    /* [Volver a comprobar] limpia el latch. */
    t.fx.state.splitNotAvailable = false;
    const rc = await t.post('/api/admin/online-payments/recheck', {}, t.admin.cookie);
    assert.equal(rc.status, 200);
    assert.equal(rc.json.available, true);
    assert.equal((await t.checkout(id, client)).status, 200);
  });

  test('AC-03 sin FINTOC_PLATFORM_ENTITY_ID → 503 split_unavailable sin llamar a Fintoc', async () => {
    const { id, client } = await t.book();
    await t.boot({ fresh: false, envOver: { FINTOC_PLATFORM_ENTITY_ID: '' } });
    const r = await t.checkout(id, client);
    assert.equal(r.status, 503);
    assert.equal(r.json.reason, 'missing_platform_entity');
    assert.equal(t.fx.callsTo('POST', SESSIONS).length, 0);
    assert.ok(await PanelNotification.exists({ kind: 'fintoc_split_unavailable' }));
    const info = await t.get('/api/admin/online-payments', t.admin.cookie);
    assert.equal(info.json.available, false);
    assert.equal(info.json.reason, 'missing_platform_entity');
    assert.equal(info.json.receivers.platform.status, 'missing');
  });

  test('AC-05 firma: válida procesa; alterada, ausente, sobre otro cuerpo, otro secreto o t vieja → 400 sin cambios', async () => {
    const { id, client } = await t.book();
    await t.checkout(id, client);
    const pi = t.fx.pay(t.fx.lastSession().id);
    const ev = fintocEvent('payment_intent.succeeded', { id: pi.id });
    const body = JSON.stringify(ev);
    const now = t.ctx.clock.now;
    const good = signFintoc(body, { tsMs: now });
    const bad = [
      { headers: { 'Fintoc-Signature': good.replace(/v1=(.)/, (_, c) => `v1=${c === '0' ? '1' : '0'}`) } },
      { headers: {} },
      { headers: { 'Fintoc-Signature': signFintoc(body.replace(pi.id, 'pi_otro'), { tsMs: now }) } },
      { headers: { 'Fintoc-Signature': signFintoc(body, { tsMs: now, secret: 'otro' }) } },
      { headers: { 'Fintoc-Signature': signFintoc(body, { tsMs: now - 11 * MIN }) } },
      /* Mismo JSON re-serializado con otro espaciado: la firma es sobre el cuerpo crudo. */
      { headers: { 'Fintoc-Signature': good }, rawBody: JSON.stringify(ev, null, 2) },
    ];
    for (const o of bad) {
      const r = await sendFintocWebhook(t.ctx.base, ev, { rawBody: o.rawBody ?? body, headers: o.headers });
      assert.equal(r.status, 400, JSON.stringify(o.headers));
    }
    assert.equal((await t.appt(id)).status, 'pendiente_pago');
    assert.equal(await PaymentEvent.countDocuments({}), 0);
    assert.equal(t.fx.callsTo('GET', /^\/v2\/payment_intents\//).length, 0);
    const ok = await sendFintocWebhook(t.ctx.base, ev, { rawBody: body, headers: { 'Fintoc-Signature': good } });
    assert.equal(ok.status, 200);
    assert.equal((await t.appt(id)).payment.status, 'pagado');
  });

  test('AC-06 fuente de verdad: succeeded con split igual → pagada y payment.split; requires_action → confirmando 2 h; distinto → alerta', async () => {
    const { id, client } = await t.book();
    await t.checkout(id, client);
    /* ?pago=success sin pago real → nada cambia. */
    const view0 = await t.get(`/api/wstyle/appointments/${id}?pago=success`, client.cookie);
    assert.equal(view0.json.status, 'pendiente_pago');

    /* CB-08: checkout_session.finished con el pago en requires_action. */
    const cs = t.fx.lastSession();
    const pi = t.fx.pay(cs.id, { status: 'requires_action', fee: 214 });
    assert.equal((await t.hook('checkout_session.finished', { id: cs.id })).status, 200);
    let a = await t.appt(id);
    assert.equal(a.status, 'pendiente_pago');
    assert.equal(a.payment.status, 'en_proceso');
    assert.equal(a.expiresAt.getTime(), a.payment.holdStartedAt.getTime() + 2 * HOUR);

    t.fx.setIntent(pi.id, { status: 'succeeded' });
    assert.equal((await t.hook('payment_intent.succeeded', { id: pi.id })).status, 200);
    a = await t.appt(id);
    assert.equal(a.status, 'pendiente');
    assert.equal(a.payment.status, 'pagado');
    assert.equal(a.payment.mpPaymentId, pi.id);
    const s = a.payment.split;
    assert.equal(s.provider, 'fintoc');
    assert.equal(s.platformEntityId, PLATFORM);
    assert.equal(s.platformReceiver, 'pedro_persona_natural');
    assert.equal(s.rootEntityId, ROOT);
    assert.equal(s.percent, 10);
    assert.equal(s.platformCLP, 1800);
    assert.equal(s.sellerCLP, 16200);
    assert.equal(s.paymentIntentId, pi.id);
    assert.equal(s.checkoutSessionId, cs.id);
    assert.equal(s.paymentType, 'bank_transfer');
    assert.equal(s.fintocFeeCLP, 214);
    assert.equal(s.mode, 'test');
    const view = await t.get(`/api/wstyle/appointments/${id}`, client.cookie);
    assert.equal(view.json.payment.provider, 'fintoc');
    assert.equal(view.json.payment.operationId, pi.id);
    assert.equal(view.json.payment.boletaFolio, null);
    assert.equal(view.json.payment.split, undefined);
  });

  test('AC-06 monto distinto, split_applied distinto o metadata ajena → no se marca pagado y hay alerta', async () => {
    for (const variant of ['amount', 'split', 'metadata']) {
      const { id, client } = await t.book({ time: { amount: '12:00', split: '13:00', metadata: '14:00' }[variant] });
      await t.checkout(id, client);
      const cs = t.fx.lastSession();
      const over = {
        amount: { amount: 17000 },
        split: { splitApplied: [{ entity_id: ROOT, calculated_amount: 18000, charge_processing_fee: true }] },
        metadata: { metadata: { appointment_id: '000000000000000000000000' } },
      }[variant];
      const pi = t.fx.pay(cs.id, over);
      const r = await t.hook('payment_intent.succeeded', { id: pi.id });
      assert.equal(r.status, 200);
      const a = await t.appt(id);
      assert.equal(a.status, 'pendiente_pago', variant);
      assert.notEqual(a.payment.status, 'pagado', variant);
    }
    assert.equal(await PanelNotification.countDocuments({ kind: 'payment_mismatch' }), 2);
    assert.ok(await PanelNotification.exists({ kind: 'payment_orphan' }));
    /* Por checkout_session.finished: la metadata del PI tiene que ser la de la sesión. */
    const { id, client } = await t.book({ time: '15:00' });
    await t.checkout(id, client);
    const cs = t.fx.lastSession();
    const { id: other } = await t.book({ time: '16:00' });
    const pi = t.fx.pay(cs.id, { metadata: { appointment_id: other } });
    await t.hook('checkout_session.finished', { id: cs.id });
    assert.notEqual((await t.appt(other)).payment.status, 'pagado');
  });

  test('AC-07 el mismo evento 5 veces (en paralelo) → un cambio, un PaymentEvent por estado y un correo; conciliación idempotente', async () => {
    const { id, client } = await t.book();
    await t.checkout(id, client);
    const pi = t.fx.pay(t.fx.lastSession().id);
    const rs = await Promise.all(Array.from({ length: 5 }, () => t.hook('payment_intent.succeeded', { id: pi.id })));
    assert.ok(rs.every((r) => r.status === 200));
    assert.equal(await PaymentEvent.countDocuments({ mpPaymentId: pi.id, status: 'approved' }), 1);
    assert.equal(t.mails(/^client_received/).length, 1);
    const a = await t.appt(id);
    assert.equal(a.history.filter((h) => /Pago aprobado en Fintoc/.test(h.reason || '')).length, 1);

    /* Webhook perdido: la conciliación lo aplica, una sola vez. */
    const b2 = await t.book({ time: '13:00' });
    await t.checkout(b2.id, b2.client);
    t.fx.pay(t.fx.lastSession().id);
    const r1 = await t.ctx.app.locals.payments.reconcile();
    const r2 = await t.ctx.app.locals.payments.reconcile();
    assert.ok(r1.applied >= 1);
    assert.equal(r2.applied, 0);
    assert.equal((await t.appt(b2.id)).payment.status, 'pagado');
    assert.equal(t.mails(/^client_received/).length, 2);
  });

  test('AC-08 con 4 min de retención un reintento crea la sesión con expires_at = ahora+10 min, extiende la retención y expira la anterior; sin pago → cancelada', async () => {
    const { id, client } = await t.book();
    let r = await t.checkout(id, client);
    assert.equal(r.status, 200);
    const first = t.fx.lastSession();
    /* Primer intento: retención de 15 min > 10 min → expires_at = fin de la retención. */
    assert.equal(Date.parse(first.expires_at), SUNDAY_9AM + 15 * MIN);
    t.ctx.clock.now += 11 * MIN;
    r = await t.checkout(id, client);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const second = t.fx.lastSession();
    assert.notEqual(second.id, first.id);
    assert.equal(Date.parse(second.expires_at), t.ctx.clock.now + 10 * MIN);
    assert.equal(first.status, 'expired');
    assert.equal(t.fx.callsTo('POST', /\/expire$/).length, 1);
    const a = await t.appt(id);
    assert.equal(a.expiresAt.getTime(), t.ctx.clock.now + 10 * MIN);
    assert.equal(r.json.holdUntil, new Date(t.ctx.clock.now + 10 * MIN).toISOString());

    /* Sin pago al vencer → cancelada y la hora se libera; la sesión se expira. */
    t.ctx.clock.now += 10 * MIN + 1;
    await t.ctx.app.locals.payments.runHolds();
    const c = await t.appt(id);
    assert.equal(c.status, 'cancelada');
    assert.equal(second.status, 'expired');
    const { SlotLock } = await import('../src/models/index.js');
    assert.equal(await SlotLock.countDocuments({ appointmentId: c._id }), 0);
  });

  test('AC-09 reembolso: un solo POST /v1/refunds (doble clic), en curso → reembolsado; failed → reembolso_pendiente; barbero 403', async () => {
    const { id, pi } = await t.paid();
    await Appointment.updateOne({ _id: id }, { $set: { 'payment.status': 'reembolso_pendiente' } });
    const barber = await t.barberCookie();
    assert.equal((await t.post(`/api/admin/appointments/${id}/refund`, {}, barber)).status, 403);
    const view0 = await t.get(`/api/admin/appointments/${id}`, t.admin.cookie);
    assert.equal(view0.json.canRefund, true);
    assert.equal(view0.json.payment.refundNeedsAccount, false);
    // El formulario también puede aparecer por un código de error de Fintoc: la lista de bancos viaja en todo pago Fintoc.
    assert.ok(view0.json.payment.bankInstitutions.some((x) => x.id === 'cl_banco_coopeuch'));

    const [a, b] = await Promise.all([t.post(`/api/admin/appointments/${id}/refund`, {}, t.admin.cookie), t.post(`/api/admin/appointments/${id}/refund`, {}, t.admin.cookie)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    const calls = t.fx.callsTo('POST', /^\/v1\/refunds$/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.resource_type, 'payment_intent');
    assert.equal(calls[0].body.resource_id, pi.id);
    assert.equal(calls[0].body.amount, undefined);
    assert.equal(calls[0].headers['idempotency-key'], `wsstyle-refund-${pi.id}`);
    let appt = await t.appt(id);
    assert.equal(appt.payment.status, 'reembolso_en_curso');

    /* refund.failed → vuelve a reembolso_pendiente con el motivo y se puede reintentar (otra clave). */
    const refId = appt.payment.fintoc.refundId;
    t.fx.setRefund(refId, { status: 'failed', failure_reason: 'insufficient_balance' });
    assert.equal((await t.hook('refund.failed', { id: refId })).status, 200);
    appt = await t.appt(id);
    assert.equal(appt.payment.status, 'reembolso_pendiente');
    assert.match(appt.payment.refundError, /insufficient_balance/);
    const retry = await t.post(`/api/admin/appointments/${id}/refund`, {}, t.admin.cookie);
    assert.equal(retry.status, 200, JSON.stringify(retry.json));
    const calls2 = t.fx.callsTo('POST', /^\/v1\/refunds$/);
    assert.equal(calls2.length, 2);
    assert.notEqual(calls2[1].headers['idempotency-key'], calls2[0].headers['idempotency-key']);

    /* refund.succeeded → reembolsado, el 10 % revertido, un correo al cliente. */
    appt = await t.appt(id);
    const ref2 = appt.payment.fintoc.refundId;
    t.fx.setRefund(ref2, { status: 'succeeded' });
    for (let i = 0; i < 3; i++) assert.equal((await t.hook('refund.succeeded', { id: ref2 })).status, 200);
    appt = await t.appt(id);
    assert.equal(appt.payment.status, 'reembolsado');
    assert.ok(appt.payment.split.reversedAt);
    assert.equal(t.mails(/^client_refunded/).length, 1);
    /* El 10 % neto del mes queda en 0. */
    const rend = await t.get('/api/admin/rendicion?month=2026-11', t.admin.cookie);
    assert.equal(rend.status, 200);
    const pedro = rend.json.fase1.platform.byReceiver.find((x) => x.receiver === 'pedro_persona_natural');
    assert.deepEqual(pedro, { receiver: 'pedro_persona_natural', approvedCLP: 1800, refundedCLP: 1800, netCLP: 0 });
  });

  test('AC-09 / CB-06 Botón BancoEstado: el reembolso pide la cuenta del cliente (no se guarda)', async () => {
    const { id, pi } = await t.paid({ paymentType: 'banco_estado' });
    await Appointment.updateOne({ _id: id }, { $set: { 'payment.status': 'reembolso_pendiente' } });
    const v = await t.get(`/api/admin/appointments/${id}`, t.admin.cookie);
    assert.equal(v.json.payment.refundNeedsAccount, true);
    assert.ok(v.json.payment.bankInstitutions.some((x) => x.id === 'cl_banco_coopeuch'));
    const no = await t.post(`/api/admin/appointments/${id}/refund`, {}, t.admin.cookie);
    assert.equal(no.status, 400);
    assert.equal(no.json.error, 'bank_account_required');
    assert.equal(t.fx.callsTo('POST', /^\/v1\/refunds$/).length, 0);
    const account = { holderId: '11.111.111-1', institutionId: 'cl_banco_estado', accountType: 'sight_account', accountNumber: '98765432' };
    const ok = await t.post(`/api/admin/appointments/${id}/refund`, { bankAccount: account }, t.admin.cookie);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const [call] = t.fx.callsTo('POST', /^\/v1\/refunds$/);
    assert.deepEqual({ ...call.body.recipient_account, holder_name: undefined }, { holder_id: '111111111', holder_name: undefined, institution_id: 'cl_banco_estado', number: '98765432', type: 'sight_account' });
    assert.equal(call.body.resource_id, pi.id);
    const raw = JSON.stringify(await Appointment.findById(id).lean()) + JSON.stringify(await AuditLog.find({}).lean()) + t.logs.join('\n');
    assert.ok(!raw.includes('98765432'), 'la cuenta del cliente no se guarda ni se loguea');
  });

  test('AC-10 contracargo: waiting_documentation → alerta con plazo; lost → contracargo, la cita sin cambios y el 10 % sin revertir', async () => {
    const { id, pi } = await t.paid();
    const deadline = '2026-11-10T23:59:00Z';
    assert.equal((await t.hook('dispute.waiting_documentation', { id: 'dsp_1', object: 'dispute', payment_intent: pi.id, status: 'waiting_documentation', evidence_due_by: deadline })).status, 200);
    let a = await t.appt(id);
    assert.equal(a.payment.dispute.status, 'waiting_documentation');
    assert.equal(a.payment.dispute.deadline.toISOString(), new Date(deadline).toISOString());
    const n = await PanelNotification.findOne({ kind: 'payment_dispute' }).lean();
    assert.match(n.body, /Plazo/);
    assert.ok(t.ctx.mailer.outbox.some((m) => m.to === 'pedro@plataforma.test' && /Contracargo/.test(m.subject)));
    const statusBefore = a.status;
    assert.equal((await t.hook('dispute.lost', { id: 'dsp_1', object: 'dispute', payment_intent: pi.id, status: 'lost' })).status, 200);
    a = await t.appt(id);
    assert.equal(a.payment.status, 'contracargo');
    assert.equal(a.status, statusBefore);
    assert.equal(a.payment.split.reversedAt, undefined);
    assert.equal(a.payment.split.platformCLP, 1800);
    const v = await t.get(`/api/admin/appointments/${id}`, t.admin.cookie);
    assert.equal(v.json.payment.dispute.status, 'lost');
  });

  test('AC-11 receptor intercambiable: B no operativo → 503; B operativo → sesiones con B; los pagos viejos conservan A y la rendición separa', async () => {
    const old = await t.paid({ time: '12:00' });
    const fx = t.fx;
    fx.setEntity(PLATFORM_B, 'waiting_initialization', { holderId: '765432109' });
    const pending = await t.book({ time: '13:00' });
    await t.boot({ fresh: false, fake: fx, envOver: { FINTOC_PLATFORM_ENTITY_ID: PLATFORM_B, PLATFORM_RECEIVER: 'ricorp_spa' } });
    const before = fx.callsTo('POST', SESSIONS).length;
    const r = await t.checkout(pending.id, pending.client);
    assert.equal(r.status, 503);
    assert.equal(fx.callsTo('POST', SESSIONS).length, before);

    fx.setEntity(PLATFORM_B, 'operational', { holderId: '765432109' });
    await t.ctx.app.locals.fintocStatus.refresh();
    const ok = await t.checkout(pending.id, pending.client);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const body = fx.callsTo('POST', SESSIONS).at(-1).body;
    assert.equal(body.split[1].entity_id, PLATFORM_B);
    const pi = fx.pay(fx.lastSession().id);
    await t.hook('payment_intent.succeeded', { id: pi.id });
    assert.equal((await t.appt(pending.id)).payment.split.platformReceiver, 'ricorp_spa');
    const a = await t.appt(old.id);
    assert.equal(a.payment.split.platformEntityId, PLATFORM);
    assert.equal(a.payment.split.platformReceiver, 'pedro_persona_natural');

    /* Reembolso de un pago de A → descuenta el 10 % de A. */
    await Appointment.updateOne({ _id: old.id }, { $set: { 'payment.status': 'reembolso_pendiente' } });
    assert.equal((await t.post(`/api/admin/appointments/${old.id}/refund`, {}, t.admin.cookie)).status, 200);
    const refId = (await t.appt(old.id)).payment.fintoc.refundId;
    fx.setRefund(refId, { status: 'succeeded' });
    await t.hook('refund.succeeded', { id: refId });
    const rend = await t.get('/api/admin/rendicion?month=2026-11', t.admin.cookie);
    const by = Object.fromEntries(rend.json.fase1.platform.byReceiver.map((x) => [x.receiver, x]));
    assert.deepEqual(by.pedro_persona_natural, { receiver: 'pedro_persona_natural', approvedCLP: 1800, refundedCLP: 1800, netCLP: 0 });
    assert.deepEqual(by.ricorp_spa, { receiver: 'ricorp_spa', approvedCLP: 1800, refundedCLP: 0, netCLP: 1800 });
    assert.equal(rend.json.fase1.platform.totalCLP, 1800);
  });

  test('VERIF-1 reembolso de una gift card pagada con Fintoc → split.reversedAt y la rendición resta el 10 %', async () => {
    const c = await makeClient({ email: 'gcref@clientes.test' });
    const r = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcref@clientes.test' }, c.cookie);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const pi = t.fx.pay(t.fx.lastSession().id, { paymentType: 'card' });
    await t.hook('payment_intent.succeeded', { id: pi.id });
    /* Reembolso hecho en el dashboard de Fintoc (no hay botón en el panel para gift cards). */
    const res = await t.fx.fetch('https://api.fintoc.com/v1/refunds', { method: 'POST', headers: { Authorization: FINTOC_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ resource_type: 'payment_intent', resource_id: pi.id }) });
    const rf = await res.json();
    t.fx.setRefund(rf.id, { status: 'succeeded' });
    assert.equal((await t.hook('refund.succeeded', { id: rf.id })).status, 200);
    const { GiftCard } = await import('../src/models/index.js');
    const card = await GiftCard.findById(r.json.id).lean();
    assert.ok(card.payment.split.reversedAt, 'el 10 % de la gift card queda revertido');
    const rend = await t.get('/api/admin/rendicion?month=2026-11', t.admin.cookie);
    assert.deepEqual(rend.json.fase1.platform.byReceiver, [{ receiver: 'pedro_persona_natural', approvedCLP: 2000, refundedCLP: 2000, netCLP: 0 }]);
  });

  test('VERIF-3 Payment Intent sin metadata: no se consume como huérfano; checkout_session.finished y la conciliación lo aplican con la cita de la sesión', async () => {
    const { id, client } = await t.book();
    await t.checkout(id, client);
    const cs = t.fx.lastSession();
    const pi = t.fx.pay(cs.id, { metadata: {} });
    assert.equal((await t.hook('payment_intent.succeeded', { id: pi.id })).status, 200);
    assert.equal((await t.appt(id)).payment.status, 'pendiente');
    assert.equal(await PaymentEvent.countDocuments({ mpPaymentId: pi.id }), 0);
    assert.equal((await t.hook('checkout_session.finished', { id: cs.id })).status, 200);
    assert.equal((await t.appt(id)).payment.status, 'pagado');
    /* Por conciliación (webhook de la sesión perdido). */
    const b = await t.book({ time: '13:00' });
    await t.checkout(b.id, b.client);
    t.fx.pay(t.fx.lastSession().id, { metadata: {} });
    await t.ctx.app.locals.payments.reconcile();
    assert.equal((await t.appt(b.id)).payment.status, 'pagado');
    /* Gift card sin metadata: igual, con la tarjeta de la sesión. */
    const c = await makeClient({ email: 'gcmeta@clientes.test' });
    const g = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcmeta@clientes.test' }, c.cookie);
    const gcs = t.fx.lastSession();
    const gpi = t.fx.pay(gcs.id, { metadata: {} });
    await t.hook('payment_intent.succeeded', { id: gpi.id });
    await t.hook('checkout_session.finished', { id: gcs.id });
    const { GiftCard } = await import('../src/models/index.js');
    assert.equal((await GiftCard.findById(g.json.id).lean()).status, 'activa');
  });

  test('VERIF-4 split_applied con montos o receptor cambiados (2 entradas) → no se marca pagada; gift card no se activa; alerta', async () => {
    const variants = [
      [{ entity_id: ROOT, calculated_amount: 17000, charge_processing_fee: true }, { entity_id: PLATFORM, calculated_amount: 1000, charge_processing_fee: false }],
      [{ entity_id: ROOT, calculated_amount: 16200, charge_processing_fee: true }, { entity_id: PLATFORM_B, calculated_amount: 1800, charge_processing_fee: false }],
    ];
    for (const [i, splitApplied] of variants.entries()) {
      const { id, client } = await t.book({ time: ['12:00', '13:00'][i] });
      await t.checkout(id, client);
      const pi = t.fx.pay(t.fx.lastSession().id, { splitApplied });
      await t.hook('payment_intent.succeeded', { id: pi.id });
      assert.notEqual((await t.appt(id)).payment.status, 'pagado', JSON.stringify(splitApplied));
    }
    assert.equal(await PanelNotification.countDocuments({ kind: 'payment_mismatch' }), 2);
    const c = await makeClient({ email: 'gcsplit@clientes.test' });
    const g = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcsplit@clientes.test' }, c.cookie);
    const gpi = t.fx.pay(t.fx.lastSession().id, { splitApplied: [{ entity_id: ROOT, calculated_amount: 18000 }, { entity_id: PLATFORM_B, calculated_amount: 2000 }] });
    await t.hook('payment_intent.succeeded', { id: gpi.id });
    const { GiftCard } = await import('../src/models/index.js');
    assert.equal((await GiftCard.findById(g.json.id).lean()).status, 'pendiente_pago');
    assert.equal(await PanelNotification.countDocuments({ kind: 'payment_mismatch' }), 3);
  });

  test('VERIF-7 textos de gift card con Fintoc no dicen "Mercado Pago"', async () => {
    const c = await makeClient({ email: 'gctxt@clientes.test' });
    const g = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gctxt@clientes.test' }, c.cookie);
    const cs = t.fx.lastSession();
    const p1 = t.fx.pay(cs.id);
    await t.hook('payment_intent.succeeded', { id: p1.id });
    const p2 = t.fx.pay(cs.id);
    await t.hook('payment_intent.succeeded', { id: p2.id });
    const orphan = t.fx.pay(cs.id, { metadata: { gift_card_id: '000000000000000000000000' } });
    await t.hook('payment_intent.succeeded', { id: orphan.id });
    const res = await t.fx.fetch('https://api.fintoc.com/v1/refunds', { method: 'POST', headers: { Authorization: FINTOC_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ resource_type: 'payment_intent', resource_id: p1.id }) });
    const rf = await res.json();
    t.fx.setRefund(rf.id, { status: 'succeeded' });
    await t.hook('refund.succeeded', { id: rf.id });
    const { GiftCard } = await import('../src/models/index.js');
    const card = await GiftCard.findById(g.json.id).lean();
    const notes = await PanelNotification.find({ kind: { $in: ['payment_duplicate', 'payment_orphan'] } }).lean();
    assert.equal(notes.length, 2);
    const text = JSON.stringify(card.movements) + (card.voidReason || '') + JSON.stringify(notes);
    assert.ok(!/Mercado Pago/.test(text), text);
    assert.match(text, /Fintoc/);
  });

  test('VERIF-8 refund.succeeded sobre un pago en contracargo no lo pasa a reembolsado', async () => {
    const { id, pi } = await t.paid();
    await t.hook('dispute.lost', { id: 'dsp_x', payment_intent: pi.id, status: 'lost' });
    const res = await t.fx.fetch('https://api.fintoc.com/v1/refunds', { method: 'POST', headers: { Authorization: FINTOC_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ resource_type: 'payment_intent', resource_id: pi.id }) });
    const rf = await res.json();
    t.fx.setRefund(rf.id, { status: 'succeeded' });
    await t.hook('refund.succeeded', { id: rf.id });
    const a = await t.appt(id);
    assert.equal(a.payment.status, 'contracargo');
    assert.equal(a.payment.split.reversedAt, undefined);
    assert.ok(await PanelNotification.exists({ kind: 'payment_refund_on_chargeback' }));
  });

  test('VERIF-9 disputa sobre un pago duplicado → alerta (no se pierde)', async () => {
    const { id, pi } = await t.paid();
    const cs = (await t.appt(id)).payment.fintoc.checkoutSessionId;
    const dup = t.fx.pay(cs);
    await t.hook('payment_intent.succeeded', { id: dup.id });
    assert.equal((await t.appt(id)).payment.duplicates.length, 1);
    assert.equal((await t.hook('dispute.waiting_documentation', { id: 'dsp_dup', payment_intent: dup.id, status: 'waiting_documentation' })).status, 200);
    const n = await PanelNotification.findOne({ kind: 'payment_dispute' }).lean();
    assert.ok(n && n.body.includes(dup.id));
    assert.equal((await t.appt(id)).payment.mpPaymentId, pi.id);
  });

  test('VERIF-13 reembolso de gift card repetido (otro refund del mismo pago) → onRefund solo con transición', async () => {
    const c = await makeClient({ email: 'gcrep@clientes.test' });
    await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcrep@clientes.test' }, c.cookie);
    const pi = t.fx.pay(t.fx.lastSession().id);
    await t.hook('payment_intent.succeeded', { id: pi.id });
    const tr = t.ctx.app.locals.taxRecords;
    const orig = tr.onRefund;
    let calls = 0;
    tr.onRefund = (...a) => { calls++; return orig(...a); };
    try {
      for (let i = 0; i < 2; i++) {
        const res = await t.fx.fetch('https://api.fintoc.com/v1/refunds', { method: 'POST', headers: { Authorization: FINTOC_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ resource_type: 'payment_intent', resource_id: pi.id }) });
        const rf = await res.json();
        t.fx.setRefund(rf.id, { status: 'succeeded' });
        await t.hook('refund.succeeded', { id: rf.id });
      }
    } finally {
      tr.onRefund = orig;
    }
    assert.equal(calls, 1);
  });

  test('VERIF-14 disputa: se relee el Payment Intent; cuerpo que no calza (monto distinto) → alerta, sin cambio', async () => {
    const { id, pi } = await t.paid();
    assert.equal((await t.hook('dispute.lost', { id: 'dsp_m', payment_intent: pi.id, status: 'lost', amount: 999999 })).status, 200);
    const a = await t.appt(id);
    assert.equal(a.payment.status, 'pagado');
    assert.equal(a.payment.dispute, undefined);
    assert.ok(await PanelNotification.exists({ kind: 'payment_dispute_mismatch' }));
    /* PI que Fintoc no conoce → se ignora sin tocar nada. */
    assert.equal((await t.hook('dispute.lost', { id: 'dsp_n', payment_intent: 'pi_inexistente', status: 'lost' })).status, 200);
    assert.ok(t.fx.calls.some((c) => c.method === 'GET' && c.path === `/v2/payment_intents/${pi.id}`));
  });

  test('VERIF-15 reembolso_en_curso NO revierte puntos; reembolsado sí (SPEC-57)', async () => {
    const { PointsWallet } = await import('../src/models/index.js');
    assert.equal((await t.put('/api/wstyle/points/admin/config', { enabled: true }, t.admin.cookie)).status, 200);
    const { id, pi, client } = await t.paid();
    for (const step of ['confirm', 'start', 'finish']) {
      if (step === 'start') t.ctx.clock.now = (await t.appt(id)).startsAt.getTime();
      const r = await t.post(`/api/admin/appointments/${id}/${step}`, {}, t.admin.cookie);
      assert.equal(r.status, 200, JSON.stringify(r.json));
    }
    const earned = (await PointsWallet.findOne({ userId: client.user._id }).lean()).balance;
    assert.ok(earned > 0);
    const res = await t.fx.fetch('https://api.fintoc.com/v1/refunds', { method: 'POST', headers: { Authorization: FINTOC_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ resource_type: 'payment_intent', resource_id: pi.id }) });
    const rf = await res.json();
    t.fx.setRefund(rf.id, { status: 'in_progress' });
    await t.hook('refund.in_progress', { id: rf.id });
    assert.equal((await t.appt(id)).payment.status, 'reembolso_en_curso');
    assert.equal((await PointsWallet.findOne({ userId: client.user._id }).lean()).balance, earned);
    t.fx.setRefund(rf.id, { status: 'succeeded' });
    await t.hook('refund.succeeded', { id: rf.id });
    assert.equal((await PointsWallet.findOne({ userId: client.user._id }).lean()).balance, 0);
  });

  test('VERIF-16 con Fintoc activo, settings.mercadoPago.ready es false (no informa Fintoc)', async () => {
    const s = await t.get('/api/admin/settings', t.admin.cookie);
    assert.equal(s.status, 200);
    assert.equal(s.json.mercadoPago.ready, false);
    assert.equal((await t.get('/api/admin/online-payments', t.admin.cookie)).json.available, true);
  });

  /* ─── 2.ª ronda de verifiers ─── */
  const refundNow = async (piId, status) => {
    const res = await t.fx.fetch('https://api.fintoc.com/v1/refunds', { method: 'POST', headers: { Authorization: FINTOC_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ resource_type: 'payment_intent', resource_id: piId }) });
    const rf = await res.json();
    if (status) t.fx.setRefund(rf.id, { status });
    return rf;
  };

  test('R2-C proveedor none: no se puede guardar online sin local (la reserva quedaría imposible)', async () => {
    await t.boot({ envOver: { ONLINE_PAYMENTS_PROVIDER: 'none' } });
    const r = await t.put('/api/admin/settings', { payments: { online: true, local: false } }, t.admin.cookie);
    assert.equal(r.status, 400, JSON.stringify(r.json));
    assert.equal(r.json.fields['payments.local'], 'online_unavailable');
    assert.equal((await t.put('/api/admin/settings', { payments: { online: true, local: true } }, t.admin.cookie)).status, 200);
  });

  test('R2-E reembolso de duplicado: refundId guardado, clave por intento, refund.failed + reintento → refund nuevo; conciliación del duplicado', async () => {
    const { id } = await t.paid();
    const cs = (await t.appt(id)).payment.fintoc.checkoutSessionId;
    const dup = t.fx.pay(cs);
    await t.hook('payment_intent.succeeded', { id: dup.id });
    const r1 = await t.post(`/api/admin/appointments/${id}/refund`, { paymentId: dup.id }, t.admin.cookie);
    assert.equal(r1.status, 200, JSON.stringify(r1.json));
    let d = (await t.appt(id)).payment.duplicates[0];
    assert.ok(d.refundId);
    assert.equal(d.refundInFlight, true);
    t.fx.setRefund(d.refundId, { status: 'failed', failure_reason: 'x' });
    await t.hook('refund.failed', { id: d.refundId });
    d = (await t.appt(id)).payment.duplicates[0];
    assert.equal(d.refundInFlight, false);
    const firstRefund = d.refundId;
    const r2 = await t.post(`/api/admin/appointments/${id}/refund`, { paymentId: dup.id }, t.admin.cookie);
    assert.equal(r2.status, 200, JSON.stringify(r2.json));
    const calls = t.fx.callsTo('POST', /^\/v1\/refunds$/);
    assert.equal(calls.length, 2);
    assert.notEqual(calls[0].headers['idempotency-key'], calls[1].headers['idempotency-key']);
    d = (await t.appt(id)).payment.duplicates[0];
    assert.notEqual(d.refundId, firstRefund);
    /* Webhook perdido: la conciliación consulta el reembolso del duplicado. */
    t.fx.setRefund(d.refundId, { status: 'succeeded' });
    await t.ctx.app.locals.payments.reconcile();
    assert.equal((await t.appt(id)).payment.duplicates[0].status, 'reembolsado');
  });

  test('R2-E clave del reembolso principal estable tras un timeout; nueva solo tras refund.failed', async () => {
    const { id, pi } = await t.paid();
    await Appointment.updateOne({ _id: id }, { $set: { 'payment.status': 'reembolso_pendiente' } });
    t.fx.state.failRefund = 'timeout simulado';
    assert.equal((await t.post(`/api/admin/appointments/${id}/refund`, {}, t.admin.cookie)).status, 502);
    t.fx.state.failRefund = null;
    assert.equal((await t.post(`/api/admin/appointments/${id}/refund`, {}, t.admin.cookie)).status, 200);
    const keys = t.fx.callsTo('POST', /^\/v1\/refunds$/).map((c) => c.headers['idempotency-key']);
    assert.deepEqual(keys, [`wsstyle-refund-${pi.id}`, `wsstyle-refund-${pi.id}`]);
    const refId = (await t.appt(id)).payment.fintoc.refundId;
    t.fx.setRefund(refId, { status: 'failed' });
    await t.hook('refund.failed', { id: refId });
    assert.equal((await t.post(`/api/admin/appointments/${id}/refund`, {}, t.admin.cookie)).status, 200);
    assert.equal(t.fx.callsTo('POST', /^\/v1\/refunds$/).at(-1).headers['idempotency-key'], `wsstyle-refund-${pi.id}-r2`);
  });

  test('R2-F disputa sobre una gift card: alerta; dispute.lost la bloquea como contracargo', async () => {
    const c = await makeClient({ email: 'gcdsp@clientes.test' });
    const g = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcdsp@clientes.test' }, c.cookie);
    const pi = t.fx.pay(t.fx.lastSession().id);
    await t.hook('payment_intent.succeeded', { id: pi.id });
    assert.equal((await t.hook('dispute.waiting_documentation', { id: 'dsp_g', payment_intent: pi.id, status: 'waiting_documentation' })).status, 200);
    assert.ok(await PanelNotification.exists({ kind: 'payment_dispute', body: { $regex: pi.id } }));
    await t.hook('dispute.lost', { id: 'dsp_g', payment_intent: pi.id, status: 'lost' });
    const { GiftCard } = await import('../src/models/index.js');
    const card = await GiftCard.findById(g.json.id).lean();
    assert.equal(card.blocked, true);
    assert.ok(card.payment.chargebackAt);
    assert.equal(card.payment.mpStatus, 'charged_back');
  });

  test('R2-H dispute.lost sobre un pago ya reembolsado → solo alerta, sigue reembolsado', async () => {
    const { id, pi } = await t.paid();
    const rf = await refundNow(pi.id, 'succeeded');
    await t.hook('refund.succeeded', { id: rf.id });
    assert.equal((await t.appt(id)).payment.status, 'reembolsado');
    await t.hook('dispute.lost', { id: 'dsp_r', payment_intent: pi.id, status: 'lost' });
    assert.equal((await t.appt(id)).payment.status, 'reembolsado');
    assert.ok(await PanelNotification.exists({ kind: 'payment_dispute', body: { $regex: 'reembolsado' } }));
  });

  test('R2-I receptores: un 500 transitorio agenda reintento corto (5 → 15 → 60 min); status_unknown > 1 h alerta', async () => {
    const st = t.ctx.app.locals.fintocStatus;
    t.fx.state.failEntities = 500;
    await st.refresh();
    assert.equal(st.available().reason, 'status_unknown');
    const gets = () => t.fx.callsTo('GET', /^\/v2\/entities\//).length;
    const n0 = gets();
    t.ctx.clock.now += 4 * MIN;
    await st.ensureFresh();
    assert.equal(gets(), n0, 'antes de 5 min no reintenta');
    t.ctx.clock.now += 1 * MIN;
    await st.ensureFresh();
    assert.ok(gets() > n0, 'a los 5 min reintenta');
    const n1 = gets();
    t.ctx.clock.now += 10 * MIN;
    await st.ensureFresh();
    assert.equal(gets(), n1, 'el segundo reintento espera 15 min');
    t.ctx.clock.now += 5 * MIN;
    await st.ensureFresh();
    assert.ok(gets() > n1);
    assert.equal(await PanelNotification.countDocuments({ kind: 'fintoc_split_unavailable' }), 0);
    t.ctx.clock.now += 60 * MIN;
    await st.ensureFresh();
    assert.ok(await PanelNotification.exists({ kind: 'fintoc_split_unavailable', body: { $regex: 'consultar' } }));
    /* Se recupera. */
    t.fx.state.failEntities = null;
    t.ctx.clock.now += 60 * MIN;
    await st.ensureFresh();
    assert.equal(st.available().ok, true);
  });

  test('R2-J gift card: si falla expirar la sesión anterior → 502 y no se crea otra sesión', async () => {
    const c = await makeClient({ email: 'gcexp@clientes.test' });
    const g = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcexp@clientes.test' }, c.cookie);
    const n = t.fx.callsTo('POST', SESSIONS).length;
    t.fx.state.failExpire = 500;
    const r = await t.post(`/api/wstyle/gift-cards/${g.json.id}/checkout`, {}, c.cookie);
    assert.equal(r.status, 502, JSON.stringify(r.json));
    assert.equal(t.fx.callsTo('POST', SESSIONS).length, n);
  });

  /* ─── Mutaciones del verifier de test-quality ─── */
  test('V03 webhook: replay con la firma original y solo `t=` reescrito → 400 sin cambios', async () => {
    const { id, client } = await t.book();
    await t.checkout(id, client);
    const pi = t.fx.pay(t.fx.lastSession().id);
    const ev = fintocEvent('payment_intent.succeeded', { id: pi.id });
    const body = JSON.stringify(ev);
    const old = signFintoc(body, { tsMs: t.ctx.clock.now - 20 * MIN });
    const v1 = old.split('v1=')[1];
    const forged = `t=${Math.floor(t.ctx.clock.now / 1000)},v1=${v1}`;
    const r = await sendFintocWebhook(t.ctx.base, ev, { rawBody: body, headers: { 'Fintoc-Signature': forged } });
    assert.equal(r.status, 400);
    assert.equal((await t.appt(id)).payment.status, 'pendiente');
  });

  for (const code of ['entity_not_operational', 'missing_charge_processing_fee', 'charge_processing_fee_not_allowed', 'split_not_available']) {
    test(`G13 error ${code} al crear la sesión → latch + alerta + 503 (no 502)`, async () => {
      const { id, client } = await t.book();
      t.fx.state.failSessionCode = code;
      const r = await t.checkout(id, client);
      assert.equal(r.status, 503, JSON.stringify(r.json));
      assert.equal(r.json.reason, code);
      const st = t.ctx.app.locals.fintocStatus;
      assert.ok(st.splitUnavailableAt);
      assert.equal(st.available().reason, code);
      assert.ok(await PanelNotification.exists({ kind: 'fintoc_split_unavailable' }));
      t.fx.state.failSessionCode = null;
    });
  }

  test('R03/R07 CB-09: refund.failed / pending / in_progress tardíos no retroceden un pago reembolsado ni uno en contracargo', async () => {
    const a = await t.paid();
    const rfA = await refundNow(a.pi.id, 'succeeded');
    await t.hook('refund.succeeded', { id: rfA.id });
    assert.equal((await t.appt(a.id)).payment.status, 'reembolsado');
    for (const status of ['failed', 'pending', 'in_progress']) {
      const late = await refundNow(a.pi.id, status);
      await t.hook(`refund.${status}`, { id: late.id });
      assert.equal((await t.appt(a.id)).payment.status, 'reembolsado', status);
    }
    const b = await t.paid({ time: '13:00' });
    await t.hook('dispute.lost', { id: 'dsp_cb', payment_intent: b.pi.id, status: 'lost' });
    assert.equal((await t.appt(b.id)).payment.status, 'contracargo');
    for (const status of ['failed', 'pending', 'in_progress']) {
      const late = await refundNow(b.pi.id, status);
      await t.hook(`refund.${status}`, { id: late.id });
      assert.equal((await t.appt(b.id)).payment.status, 'contracargo', status);
    }
  });

  test('I05 metadata del PI (otra cita con sesión, mismo monto y split) ≠ la de la sesión → no se aplica y alerta', async () => {
    const A = await t.book({ time: '12:00' });
    await t.checkout(A.id, A.client);
    const csA = t.fx.lastSession();
    const B = await t.book({ time: '13:00' });
    await t.checkout(B.id, B.client);
    /* El PI de la sesión de A dice ser de B (B tiene su propia sesión con el mismo monto y split). */
    t.fx.pay(csA.id, { metadata: { appointment_id: B.id } });
    await t.hook('checkout_session.finished', { id: csA.id });
    assert.notEqual((await t.appt(A.id)).payment.status, 'pagado');
    assert.notEqual((await t.appt(B.id)).payment.status, 'pagado');
    const n = await PanelNotification.findOne({ kind: 'payment_mismatch' }).lean();
    assert.ok(n, 'alerta de pago que no calza');
  });

  test('I10 moneda distinta de CLP → no se marca pagada y alerta', async () => {
    const { id, client } = await t.book();
    await t.checkout(id, client);
    const pi = t.fx.pay(t.fx.lastSession().id, { currency: 'USD' });
    await t.hook('payment_intent.succeeded', { id: pi.id });
    assert.notEqual((await t.appt(id)).payment.status, 'pagado');
    assert.ok(await PanelNotification.exists({ kind: 'payment_mismatch' }));
  });

  test('G10 alertOnce deduplica (misma causa y receptor → una sola alerta)', async () => {
    const st = t.ctx.app.locals.fintocStatus;
    assert.equal(await st.alertOnce('platform_not_operational'), true);
    assert.equal(await st.alertOnce('platform_not_operational'), false);
    assert.equal(await PanelNotification.countDocuments({ kind: 'fintoc_split_unavailable' }), 1);
  });

  test('G11 CB-04 refresh() alerta cuando cae el receptor del 10 %', async () => {
    t.fx.setEntity(PLATFORM, 'rejected');
    const a = await t.ctx.app.locals.fintocStatus.refresh();
    assert.equal(a.reason, 'platform_not_operational');
    const n = await PanelNotification.findOne({ kind: 'fintoc_split_unavailable' }).lean();
    assert.ok(n);
    assert.match(n.body, /receptor del 10 %/);
  });

  test('G07 el latch de split dura 24 h: un refresh antes no lo borra; después sí', async () => {
    const st = t.ctx.app.locals.fintocStatus;
    await st.latch('split_not_available');
    t.ctx.clock.now += 23 * HOUR;
    await st.refresh();
    assert.equal(st.available().reason, 'split_not_available');
    t.ctx.clock.now += 1 * HOUR;
    await st.refresh();
    assert.equal(st.available().ok, true);
  });

  test('G09 ensureFresh vuelve a consultar los receptores pasadas 6 h (no antes)', async () => {
    const st = t.ctx.app.locals.fintocStatus;
    await st.refresh();
    const gets = () => t.fx.callsTo('GET', /^\/v2\/entities\//).length;
    const n0 = gets();
    t.ctx.clock.now += 6 * HOUR - MIN;
    await st.ensureFresh();
    assert.equal(gets(), n0);
    t.ctx.clock.now += MIN;
    await st.ensureFresh();
    assert.ok(gets() > n0);
  });

  test('R3-6 refund.returned después de succeeded → alerta (la plata volvió), el estado no cambia', async () => {
    const { id, pi } = await t.paid();
    const rf = await refundNow(pi.id, 'succeeded');
    await t.hook('refund.succeeded', { id: rf.id });
    t.fx.setRefund(rf.id, { status: 'returned' });
    assert.equal((await t.hook('refund.returned', { id: rf.id })).status, 200);
    assert.equal((await t.appt(id)).payment.status, 'reembolsado');
    const n = await PanelNotification.findOne({ kind: 'payment_refund_returned' }).lean();
    assert.ok(n);
    assert.match(n.body, new RegExp(pi.id));
  });

  /* ─── Última ronda (revisión final) ─── */
  test('FR-2 el webhook refund.succeeded llega antes que la respuesta HTTP → queda reembolsado (no se pisa con "en curso")', async () => {
    const { id } = await t.paid();
    await Appointment.updateOne({ _id: id }, { $set: { 'payment.status': 'reembolso_pendiente' } });
    t.fx.state.onRefundCreated = async (rf) => {
      t.fx.state.onRefundCreated = null;
      rf.status = 'succeeded';
      assert.equal((await t.hook('refund.succeeded', { id: rf.id })).status, 200);
      rf.status = 'pending';
    };
    const r = await t.post(`/api/admin/appointments/${id}/refund`, {}, t.admin.cookie);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const a = await t.appt(id);
    assert.equal(a.payment.status, 'reembolsado');
    assert.ok(a.payment.fintoc.refundId);
  });

  test('FR-5 neto recibido con Fintoc = parte de la barbería − comisión de Fintoc (no el bruto)', async () => {
    const { id } = await t.paid({ fee: 300 });
    const a = await t.appt(id);
    assert.equal(a.payment.mpFeeCLP, 300);
    assert.equal(a.payment.mpNetCLP, a.payment.split.sellerCLP - 300);
    const pays = await t.get('/api/admin/payments?month=2026-11', t.admin.cookie);
    assert.equal(pays.json.totals.mpNetReceivedCLP, a.payment.split.sellerCLP - 300);
    assert.equal(pays.json.totals.mpFeesCLP, 300);
    const csv = await (await fetch(`${t.ctx.base}/api/admin/rendicion.csv?month=2026-11`, { headers: { cookie: t.admin.cookie } })).text();
    const header = csv.replace(/^﻿/, '').split(/\r\n/)[0].split(',');
    const line = csv.split(/\r\n/).find((l) => l.includes(a.payment.mpPaymentId) && l.includes('Venta'));
    assert.equal(Number(line.split(',')[header.indexOf('Neto recibido')]), a.payment.split.sellerCLP - 300);
    /* Gift card: lo mismo. */
    const { GiftCard } = await import('../src/models/index.js');
    const c = await makeClient({ email: 'gcnet@clientes.test' });
    const g = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcnet@clientes.test' }, c.cookie);
    const gpi = t.fx.pay(t.fx.lastSession().id, { fee: 250 });
    await t.hook('payment_intent.succeeded', { id: gpi.id });
    const card = await GiftCard.findById(g.json.id).lean();
    assert.equal(card.payment.mpFeeCLP, 250);
    assert.equal(card.payment.mpNetCLP, card.payment.split.sellerCLP - 250);
  });

  test('FR-6 split_applied: según la doc de Fintoc el monto aplicado NO cambia con la comisión (se descuenta del abono) → igual al enviado y con fee se acepta; plataforma alterada o redirigida → mismatch', async () => {
    const ok = await t.book({ time: '12:00' });
    await t.checkout(ok.id, ok.client);
    const pi = t.fx.pay(t.fx.lastSession().id, { fee: 300 });
    await t.hook('payment_intent.succeeded', { id: pi.id });
    assert.equal((await t.appt(ok.id)).payment.status, 'pagado');
    const bad = await t.book({ time: '13:00' });
    await t.checkout(bad.id, bad.client);
    const cs = t.fx.lastSession();
    const sent = cs.split;
    const root = sent.find((e) => e.entity_id === ROOT);
    const plat = sent.find((e) => e.entity_id === PLATFORM);
    const piBad = t.fx.pay(cs.id, { fee: 300, splitApplied: [{ entity_id: ROOT, calculated_amount: root.amount, charge_processing_fee: true }, { entity_id: PLATFORM, calculated_amount: plat.amount - 1, charge_processing_fee: false }] });
    await t.hook('payment_intent.succeeded', { id: piBad.id });
    assert.notEqual((await t.appt(bad.id)).payment.status, 'pagado');
    const red = await t.book({ time: '14:00' });
    await t.checkout(red.id, red.client);
    const cs2 = t.fx.lastSession();
    const piRed = t.fx.pay(cs2.id, { splitApplied: cs2.split.map((e) => ({ entity_id: e.entity_id, calculated_amount: e.amount, charge_processing_fee: Boolean(e.charge_processing_fee), redirected: e.entity_id === PLATFORM, redirected_to_entity_id: e.entity_id === PLATFORM ? PLATFORM_B : null })) });
    await t.hook('payment_intent.succeeded', { id: piRed.id });
    assert.notEqual((await t.appt(red.id)).payment.status, 'pagado');
    assert.equal(await PanelNotification.countDocuments({ kind: 'payment_mismatch' }), 2);
  });

  test('FR-7 duplicado pagado con Botón BancoEstado: guarda el tipo de pago y su reembolso pide la cuenta', async () => {
    const { id } = await t.paid();
    const cs = (await t.appt(id)).payment.fintoc.checkoutSessionId;
    const dup = t.fx.pay(cs, { paymentType: 'banco_estado' });
    await t.hook('payment_intent.succeeded', { id: dup.id });
    const d = (await t.appt(id)).payment.duplicates[0];
    assert.equal(d.paymentType, 'banco_estado');
    const v = await t.get(`/api/admin/appointments/${id}`, t.admin.cookie);
    assert.equal(v.json.payment.duplicates[0].refundNeedsAccount, true);
    const no = await t.post(`/api/admin/appointments/${id}/refund`, { paymentId: dup.id }, t.admin.cookie);
    assert.equal(no.status, 400);
    assert.equal(no.json.error, 'bank_account_required');
    const account = { holderId: '11.111.111-1', institutionId: 'cl_banco_coopeuch', accountType: 'sight_account', accountNumber: '98765432' };
    const ok = await t.post(`/api/admin/appointments/${id}/refund`, { paymentId: dup.id, bankAccount: account }, t.admin.cookie);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(t.fx.callsTo('POST', /^\/v1\/refunds$/).at(-1).body.recipient_account.institution_id, 'cl_banco_coopeuch');
  });

  test('FR-9 gift card: metadata del PI ≠ gift card de la sesión → mismatch (no se activa)', async () => {
    const { GiftCard } = await import('../src/models/index.js');
    const c = await makeClient({ email: 'gcmm@clientes.test' });
    const g1 = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcmm@clientes.test' }, c.cookie);
    const cs1 = t.fx.lastSession();
    const g2 = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcmm@clientes.test' }, c.cookie);
    /* El PI de la sesión de g1 dice ser de g2. */
    t.fx.pay(cs1.id, { metadata: { gift_card_id: g2.json.id } });
    await t.hook('checkout_session.finished', { id: cs1.id });
    assert.equal((await GiftCard.findById(g1.json.id).lean()).status, 'pendiente_pago');
    assert.equal((await GiftCard.findById(g2.json.id).lean()).status, 'pendiente_pago');
    assert.ok(await PanelNotification.exists({ kind: 'payment_mismatch' }));
  });

  test('FR-10 reembolso de una cita inexistente → 404 (antes que "no configurado")', async () => {
    const r = await t.post('/api/admin/appointments/000000000000000000000000/refund', {}, t.admin.cookie);
    assert.equal(r.status, 404);
  });

  test('AC-12 secretos y datos bancarios: nunca en respuestas, logs ni auditoría; el panel ve RUT enmascarado y 4 dígitos', async () => {
    const { id, client } = await t.paid();
    const info = await t.get('/api/admin/online-payments', t.admin.cookie);
    assert.equal(info.status, 200);
    assert.equal(info.json.provider, 'fintoc');
    assert.equal(info.json.mode, 'test');
    assert.equal(info.json.available, true);
    assert.equal(info.json.splitPercent, 10);
    assert.equal(info.json.receivers.platform.receiver, 'pedro_persona_natural');
    assert.equal(info.json.receivers.platform.status, 'operational');
    assert.equal(info.json.receivers.platform.holderIdMasked, '**.***.678-5');
    assert.equal(info.json.receivers.platform.accountLast4, PLATFORM_ACCOUNT.slice(-4));
    assert.ok(!info.json.receivers.platform.entityId.includes(PLATFORM));
    await t.post('/api/admin/online-payments/recheck', {}, t.admin.cookie);
    const barber = await t.barberCookie();
    assert.equal((await t.get('/api/admin/online-payments', barber)).status, 403);
    const responses = [
      info,
      await t.get('/api/admin/settings', t.admin.cookie),
      await t.get(`/api/admin/appointments/${id}`, t.admin.cookie),
      await t.get(`/api/wstyle/appointments/${id}`, client.cookie),
      await t.get('/api/admin/payments', t.admin.cookie),
      await t.get('/api/admin/boletas?status=all', t.admin.cookie),
      await t.get('/api/admin/rendicion?month=2026-11', t.admin.cookie),
      await t.get('/api/wstyle/catalog'),
    ];
    const blob = responses.map((r) => JSON.stringify(r.json)).join('\n') + t.logs.join('\n') + JSON.stringify(await AuditLog.find({}).lean()) + t.ctx.mailer.outbox.map((m) => m.text + m.html).join('\n');
    for (const secret of [FINTOC_KEY, FINTOC_WEBHOOK_SECRET, PLATFORM_ACCOUNT, '123456785', 'sk_test_', 'whsec_']) assert.ok(!blob.includes(secret), `filtró ${secret}`);
    const { execFileSync } = await import('node:child_process');
    const out = execFileSync('git', ['check-ignore', 'server/fintoc-recipient.local.json'], { cwd: new URL('../..', import.meta.url).pathname }).toString().trim();
    assert.equal(out, 'server/fintoc-recipient.local.json');
  });

  /* ─── Ronda de tests (mutaciones vivas del verifier de test-quality) ─── */
  const paidGiftCard = async (email = `gc${Math.random().toString(36).slice(2, 7)}@clientes.test`) => {
    const { GiftCard } = await import('../src/models/index.js');
    const c = await makeClient({ email });
    const g = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email }, c.cookie);
    assert.equal(g.status, 201, JSON.stringify(g.json));
    const pi = t.fx.pay(t.fx.lastSession().id);
    assert.equal((await t.hook('payment_intent.succeeded', { id: pi.id })).status, 200);
    const card = () => GiftCard.findById(g.json.id).lean();
    assert.equal((await card()).status, 'activa');
    return { id: g.json.id, pi, card };
  };

  test('C20 gift card: refund.pending y refund.failed no la anulan; solo refund.succeeded', async () => {
    const g = await paidGiftCard();
    for (const status of ['pending', 'failed']) {
      const rf = await refundNow(g.pi.id, status);
      assert.equal((await t.hook(`refund.${status}`, { id: rf.id })).status, 200);
      const c = await g.card();
      assert.equal(c.status, 'activa', `refund.${status} no anula la gift card`);
      assert.equal(c.payment.refundedAt, undefined);
      assert.equal(c.payment.split.reversedAt, undefined);
    }
    const rf = await refundNow(g.pi.id, 'succeeded');
    await t.hook('refund.succeeded', { id: rf.id });
    assert.equal((await g.card()).status, 'anulada');
  });

  test('C10–C13 disputa de gift card que no calza con el Payment Intent (id, estado o monto distinto) → alerta, sin bloquear', async () => {
    const cases = [
      ['id distinto', (pi) => t.fx.setIntent(pi.id, { id: 'pi_otro_000' }), {}],
      ['PI no cobrado', (pi) => t.fx.setIntent(pi.id, { status: 'failed' }), {}],
      ['monto distinto', () => {}, { amount: 999 }],
    ];
    for (const [label, tamper, extra] of cases) {
      const g = await paidGiftCard();
      const piId = g.pi.id; // setIntent muta el mismo objeto que devolvió pay()
      tamper(g.pi);
      const n0 = await PanelNotification.countDocuments({ kind: 'payment_dispute_mismatch' });
      assert.equal((await t.hook('dispute.lost', { id: `dsp_${label.replace(/\W/g, '')}`, payment_intent: piId, status: 'lost', ...extra })).status, 200);
      const c = await g.card();
      assert.notEqual(c.blocked, true, `${label}: no se bloquea`);
      assert.equal(c.payment.chargebackAt, undefined, label);
      assert.equal(await PanelNotification.countDocuments({ kind: 'payment_dispute_mismatch' }), n0 + 1, `${label}: alerta de disputa que no calza`);
    }
    /* Control positivo: el monto del aviso calza → contracargo. */
    const g = await paidGiftCard();
    await t.hook('dispute.lost', { id: 'dsp_ok', payment_intent: g.pi.id, status: 'lost', amount: 20000 });
    assert.equal((await g.card()).blocked, true);
  });

  test('C14 dispute.expired sobre una gift card → contracargo (bloqueada)', async () => {
    const g = await paidGiftCard();
    assert.equal((await t.hook('dispute.expired', { id: 'dsp_exp', payment_intent: g.pi.id, status: 'expired' })).status, 200);
    const c = await g.card();
    assert.equal(c.blocked, true);
    assert.ok(c.payment.chargebackAt);
    assert.equal(c.payment.mpStatus, 'charged_back');
  });

  test('C19 gift card con webhook tardío que cruza la medianoche: paidAt y la boleta quedan con la fecha del pago aprobado', async () => {
    const { TaxRecord } = await import('../src/models/index.js');
    const { GiftCard } = await import('../src/models/index.js');
    /* Pago aprobado a las 23:50 del 01-11 (Chile, UTC−3); el webhook llega a las 00:20 del 02-11. */
    t.ctx.clock.now = Date.parse('2026-11-02T02:50:00Z');
    const c = await makeClient({ email: 'gcmid@clientes.test' });
    const g = await t.post('/api/wstyle/gift-cards', { kind: 'monto', amountCLP: 20000, from: 'Ana', to: 'Luis', email: 'gcmid@clientes.test' }, c.cookie);
    const pi = t.fx.pay(t.fx.lastSession().id);
    t.ctx.clock.now = Date.parse('2026-11-02T03:20:00Z');
    await t.hook('payment_intent.succeeded', { id: pi.id });
    const card = await GiftCard.findById(g.json.id).lean();
    assert.equal(card.status, 'activa');
    assert.equal(card.payment.paidAt.toISOString(), pi.transaction_date);
    const r = await TaxRecord.findOne({ sourceKey: `giftcard:${g.json.id}`, docType: 39 }).lean();
    assert.equal(r.chargedAt.toISOString(), pi.transaction_date);
  });

  test('P14 dispute.lost sobre un pago duplicado no pisa payment.dispute ni pasa el pago vigente a contracargo', async () => {
    const { id, pi } = await t.paid();
    const cs = (await t.appt(id)).payment.fintoc.checkoutSessionId;
    const dup = t.fx.pay(cs);
    await t.hook('payment_intent.succeeded', { id: dup.id });
    assert.equal((await t.hook('dispute.lost', { id: 'dsp_duplost', payment_intent: dup.id, status: 'lost' })).status, 200);
    const a = await t.appt(id);
    assert.equal(a.payment.status, 'pagado');
    assert.equal(a.payment.mpPaymentId, pi.id);
    assert.equal(a.payment.dispute, undefined);
    assert.equal(a.payment.chargebackAt, undefined);
    assert.ok(await PanelNotification.exists({ kind: 'payment_dispute', body: { $regex: dup.id } }));
  });

  test('P07 el reembolso de un pago duplicado no le manda al cliente el aviso de "cita reembolsada"', async () => {
    const { id } = await t.paid();
    const cs = (await t.appt(id)).payment.fintoc.checkoutSessionId;
    const dup = t.fx.pay(cs);
    await t.hook('payment_intent.succeeded', { id: dup.id });
    assert.equal((await t.post(`/api/admin/appointments/${id}/refund`, { paymentId: dup.id }, t.admin.cookie)).status, 200);
    const d = (await t.appt(id)).payment.duplicates[0];
    t.fx.setRefund(d.refundId, { status: 'succeeded' });
    assert.equal((await t.hook('refund.succeeded', { id: d.refundId })).status, 200);
    const a = await t.appt(id);
    assert.equal(a.payment.duplicates[0].status, 'reembolsado');
    assert.equal(a.payment.status, 'pagado');
    assert.equal(t.mails(/^client_refunded/).length, 0);
  });

  test('B08 available() con el reintento vencido dispara el refresh en segundo plano', async () => {
    const st = t.ctx.app.locals.fintocStatus;
    t.fx.state.failEntities = 500;
    await st.refresh();
    assert.equal(st.available().reason, 'status_unknown');
    const gets = () => t.fx.callsTo('GET', /^\/v2\/entities\//).length;
    const n0 = gets();
    t.fx.state.failEntities = null;
    /* Antes del reintento (5 min) available() no consulta a Fintoc. */
    t.ctx.clock.now += 4 * MIN;
    assert.equal(st.available().reason, 'status_unknown');
    assert.equal(st.state.refreshing, null);
    assert.equal(gets(), n0);
    t.ctx.clock.now += 1 * MIN;
    assert.equal(st.available().reason, 'status_unknown', 'available() es síncrono: responde con el estado actual');
    assert.ok(st.state.refreshing, 'quedó un refresh en curso');
    await st.state.refreshing;
    assert.ok(gets() > n0);
    assert.equal(st.available().ok, true);
  });

  test('B12/B06 tras recuperarse, una segunda caída reinicia unknownSince y vuelve a alertar', async () => {
    const st = t.ctx.app.locals.fintocStatus;
    const alerts = () => PanelNotification.countDocuments({ kind: 'fintoc_split_unavailable' });
    const t0 = t.ctx.clock.now;
    t.fx.state.failEntities = 500;
    await st.refresh();
    t.ctx.clock.now = t0 + 61 * MIN;
    await st.refresh();
    assert.equal(await alerts(), 1);
    /* Se recupera. */
    t.fx.state.failEntities = null;
    t.ctx.clock.now = t0 + 62 * MIN;
    await st.refresh();
    assert.equal(st.available().ok, true);
    assert.equal(st.state.unknownSince, null);
    /* Segunda caída: el reloj de "más de 1 h" parte de nuevo. */
    t.fx.state.failEntities = 500;
    t.ctx.clock.now = t0 + 63 * MIN;
    await st.refresh();
    assert.equal(st.state.unknownSince.getTime(), t0 + 63 * MIN);
    t.ctx.clock.now = t0 + 70 * MIN;
    await st.refresh();
    assert.equal(await alerts(), 1, 'a los 7 min de la segunda caída todavía no alerta');
    t.ctx.clock.now = t0 + 124 * MIN;
    await st.refresh();
    assert.equal(await alerts(), 2, 'pasada 1 h de la segunda caída vuelve a alertar');
  });
});
