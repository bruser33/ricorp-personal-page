/* SPEC-75: Banco de proyectos de ricorp.cl. BD de test real; Mercado Pago y GitHub se simulan en
   su BORDE HTTP (test/banco-fakes.js). */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { BancoSubscription, User } from '../src/models/index.js';
import { safeReturnTo } from '../src/routes/auth.js';
import { isGithubUsername } from '../src/lib/github.js';
import { api, connectDb, disconnectDb, makeClient, resetDb, sessionCookie, start, stop } from './helpers.js';
import { BANCO_ENV, BANCO_MP_TOKEN, GITHUB_TOKEN, fakeGithub, fakeMpSubscriptions, signedWebhook } from './banco-fakes.js';

const REPO = 'bruser33/hambai-pos';

describe('banco de proyectos', () => {
  let ctx;
  let mp;
  let gh;
  const logs = [];
  const logger = { log: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')) };

  before(connectDb);
  after(async () => {
    if (ctx) await stop(ctx.server);
    await disconnectDb();
  });
  beforeEach(async () => {
    if (ctx) await stop(ctx.server);
    await resetDb();
    logs.length = 0;
    mp = fakeMpSubscriptions();
    gh = fakeGithub();
    ctx = await start({ env: BANCO_ENV, logger, bancoMercadoPagoFetch: mp.fetchImpl, githubFetch: gh.fetchImpl });
  });

  const webhook = (dataId, opts = {}) => {
    const w = signedWebhook({ dataId, ts: ctx.clock.now, ...opts });
    return api(ctx.base, 'POST', w.path, { body: w.body, headers: w.headers });
  };

  /* Suscriptor con sesión, usuario de GitHub y preapproval creado por /subscribe. */
  async function subscriber(github = 'octo-dev') {
    const { user, cookie } = await makeClient({ email: 'socio@ricorp.test' });
    const r = await api(ctx.base, 'POST', '/api/banco/subscribe', { cookie, body: { githubUsername: github } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const preId = [...mp.preapprovals.keys()].at(-1);
    return { user, cookie, preId, initPoint: r.json.initPoint };
  }

  describe('cuentas con audiencia ricorp', () => {
    test('registro del banco: sin celular, audiencia ricorp, sin rol de cliente de WS Style', async () => {
      const r = await api(ctx.base, 'POST', '/api/auth/register', { body: { email: 'Nueva@Ricorp.test', name: 'Nueva', password: 'Clave-segura-123', audience: 'ricorp' } });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      assert.deepEqual(r.json.user.audiences, ['ricorp']);
      assert.deepEqual(r.json.user.roles, []);
      assert.equal(r.json.verificationSent, false);
      assert.ok(sessionCookie(r.headers));
    });

    test('registro de WS Style sigue exigiendo celular', async () => {
      const r = await api(ctx.base, 'POST', '/api/auth/register', { body: { email: 'ws@ricorp.test', name: 'WS', password: 'Clave-segura-123' } });
      assert.equal(r.status, 400);
      assert.equal(r.json.fields.phone, 'invalid_phone');
    });

    test('login con audiencia ricorp suma la audiencia a una cuenta de WS Style y conserva wstyle', async () => {
      await api(ctx.base, 'POST', '/api/auth/register', { body: { email: 'ws@ricorp.test', name: 'WS', phone: '+56987654321', password: 'Clave-segura-123' } });
      const r = await api(ctx.base, 'POST', '/api/auth/login', { body: { email: 'ws@ricorp.test', password: 'Clave-segura-123', audience: 'ricorp' } });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.user.audiences, ['wstyle', 'ricorp']);
      const bad = await api(ctx.base, 'POST', '/api/auth/login', { body: { email: 'ws@ricorp.test', password: 'mala', audience: 'ricorp' } });
      assert.equal(bad.status, 401);
      assert.equal(bad.json.error, 'invalid_credentials');
    });

    test('safeReturnTo acepta /banco y rechaza destinos ajenos', () => {
      assert.equal(safeReturnTo('/banco/'), '/banco/');
      assert.equal(safeReturnTo('/banco'), '/banco');
      assert.equal(safeReturnTo('/banco/?suscripcion=vuelta'), '/banco/?suscripcion=vuelta');
      assert.equal(safeReturnTo('/wstyle/cuenta/'), '/wstyle/cuenta/');
      for (const bad of ['//evil.com', '/bancox', '/banco/../admin', 'https://evil.com/banco', '/banco\\evil', '/']) {
        assert.equal(safeReturnTo(bad), '/wstyle/cuenta/', bad);
      }
    });

    test('usuario de GitHub: validación', () => {
      assert.ok(isGithubUsername('octo-dev'));
      assert.ok(!isGithubUsername('-octo'));
      assert.ok(!isGithubUsername('octo--dev'));
      assert.ok(!isGithubUsername('a'.repeat(40)));
      assert.ok(!isGithubUsername('octo/dev'));
    });
  });

  describe('permisos (AC-04)', () => {
    test('sin sesión: 401 en repos, me y subscribe', async () => {
      assert.equal((await api(ctx.base, 'GET', '/api/banco/projects')).status, 401);
      assert.equal((await api(ctx.base, 'GET', '/api/banco/me')).status, 401);
      assert.equal((await api(ctx.base, 'POST', '/api/banco/subscribe', { body: {} })).status, 401);
    });

    test('con sesión sin pago: 402 y ningún repo en la respuesta', async () => {
      const { cookie } = await makeClient();
      const r = await api(ctx.base, 'GET', '/api/banco/projects', { cookie });
      assert.equal(r.status, 402);
      assert.equal(r.json.error, 'subscription_required');
      assert.ok(!JSON.stringify(r.json).includes('github.com'));
      const pend = await subscriber();
      const r2 = await api(ctx.base, 'GET', '/api/banco/projects', { cookie: pend.cookie });
      assert.equal(r2.status, 402);
    });

    test('config pública: precio y pagos disponibles, sin repos', async () => {
      const r = await api(ctx.base, 'GET', '/api/banco/config');
      assert.equal(r.status, 200);
      assert.equal(r.json.price, 17990);
      assert.equal(r.json.mpConfigured, true);
      assert.equal(r.json.mpMode, 'sandbox');
      assert.ok(!JSON.stringify(r.json).includes('hambai'));
    });
  });

  describe('suscripción con Mercado Pago', () => {
    test('subscribe crea el preapproval mensual en CLP y devuelve init_point', async () => {
      const { user, initPoint, preId } = await subscriber();
      assert.match(initPoint, /mercadopago\.cl\/subscriptions\/checkout/);
      const call = mp.calls.find((c) => c.method === 'POST' && c.path === '/preapproval');
      assert.equal(call.body.external_reference, String(user._id));
      assert.equal(call.body.payer_email, 'socio@ricorp.test');
      assert.deepEqual(call.body.auto_recurring, { frequency: 1, frequency_type: 'months', transaction_amount: 17990, currency_id: 'CLP' });
      assert.equal(call.body.back_url, 'https://ricorp.test/banco/?suscripcion=vuelta');
      assert.equal(call.headers.authorization, `Bearer ${BANCO_MP_TOKEN}`);
      const sub = await BancoSubscription.findOne({ userId: user._id });
      assert.equal(sub.status, 'pending');
      assert.equal(sub.mp.preapprovalId, preId);
      assert.equal(sub.githubUsername, 'octo-dev');
    });

    test('subscribe con usuario de GitHub inválido: 400 sin llamar a Mercado Pago', async () => {
      const { cookie } = await makeClient();
      const r = await api(ctx.base, 'POST', '/api/banco/subscribe', { cookie, body: { githubUsername: 'no válido' } });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, 'invalid_github');
      assert.equal(mp.calls.length, 0);
    });

    test('sin credenciales de Mercado Pago: 503 payments_not_configured', async () => {
      await stop(ctx.server);
      ctx = await start({ env: { ...BANCO_ENV, BANCO_MP_ACCESS_TOKEN: '' }, logger, bancoMercadoPagoFetch: mp.fetchImpl, githubFetch: gh.fetchImpl });
      const { cookie } = await makeClient();
      const r = await api(ctx.base, 'POST', '/api/banco/subscribe', { cookie, body: {} });
      assert.equal(r.status, 503);
      assert.equal(r.json.error, 'payments_not_configured');
    });
  });

  describe('webhook (AC-05, AC-07)', () => {
    test('authorized con firma válida: activa, invita en GitHub como solo lectura y libera los repos', async () => {
      const { cookie, preId } = await subscriber();
      mp.setStatus(preId, 'authorized');
      const r = await webhook(preId);
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.equal(r.json.status, 'active');
      const put = gh.calls.find((c) => c.method === 'PUT');
      assert.equal(put.path, `/repos/${REPO}/collaborators/octo-dev`);
      assert.deepEqual(put.body, { permission: 'pull' });
      assert.equal(put.headers.authorization, `Bearer ${GITHUB_TOKEN}`);
      assert.ok(gh.pendingFor(REPO, 'octo-dev'));
      const p = await api(ctx.base, 'GET', '/api/banco/projects', { cookie });
      assert.equal(p.status, 200);
      assert.equal(p.json.projects[0].repoUrl, `https://github.com/${REPO}`);
      assert.equal(p.json.github.state, 'invited');
      const me = await api(ctx.base, 'GET', '/api/banco/me', { cookie });
      assert.equal(me.json.subscription.status, 'active');
    });

    test('no confía en el cuerpo: si Mercado Pago dice pending, no activa', async () => {
      const { preId } = await subscriber();
      const w = signedWebhook({ dataId: preId, ts: ctx.clock.now });
      const r = await api(ctx.base, 'POST', w.path, { body: { ...w.body, status: 'authorized' }, headers: w.headers });
      assert.equal(r.status, 200);
      const sub = await BancoSubscription.findOne({ 'mp.preapprovalId': preId });
      assert.equal(sub.status, 'pending');
      assert.equal(gh.calls.length, 0);
    });

    test('firma inválida o ausente → 401 sin cambios', async () => {
      const { preId } = await subscriber();
      mp.setStatus(preId, 'authorized');
      const bad = await webhook(preId, { secret: 'otra-clave' });
      assert.equal(bad.status, 401);
      const w = signedWebhook({ dataId: preId, ts: ctx.clock.now });
      const none = await api(ctx.base, 'POST', w.path, { body: w.body });
      assert.equal(none.status, 401);
      /* Firma de otro preapproval reutilizada con este id. */
      const other = signedWebhook({ dataId: 'otro-id', ts: ctx.clock.now });
      const swapped = await api(ctx.base, 'POST', w.path, { body: w.body, headers: other.headers });
      assert.equal(swapped.status, 401);
      /* Firma vieja (más de 10 minutos). */
      const stale = await webhook(preId, { ts: ctx.clock.now - 11 * 60 * 1000 });
      assert.equal(stale.status, 401);
      const sub = await BancoSubscription.findOne({ 'mp.preapprovalId': preId });
      assert.equal(sub.status, 'pending');
      assert.equal(gh.calls.length, 0);
      assert.ok(!mp.calls.some((c) => c.method === 'GET'), 'no lee Mercado Pago con firma inválida');
    });

    test('el mismo evento dos veces no duplica (ni en paralelo)', async () => {
      const { preId } = await subscriber();
      mp.setStatus(preId, 'authorized');
      const w = signedWebhook({ dataId: preId, ts: ctx.clock.now, requestId: 'req-unico' });
      const [a, b] = await Promise.all([
        api(ctx.base, 'POST', w.path, { body: w.body, headers: w.headers }),
        api(ctx.base, 'POST', w.path, { body: w.body, headers: w.headers }),
      ]);
      assert.deepEqual([a.status, b.status], [200, 200]);
      const c = await api(ctx.base, 'POST', w.path, { body: w.body, headers: w.headers });
      assert.equal(c.json.duplicate, true);
      /* Otra notificación (otro request-id) con el mismo estado tampoco re-invita. */
      const d = await webhook(preId);
      assert.equal(d.json.changed, false);
      assert.equal(gh.calls.filter((x) => x.method === 'PUT').length, 1);
      assert.equal(await BancoSubscription.countDocuments({}), 1);
    });

    test('cancelled quita el acceso y la colaboración (y la invitación pendiente)', async () => {
      const { cookie, preId } = await subscriber();
      mp.setStatus(preId, 'authorized');
      await webhook(preId);
      assert.ok(gh.pendingFor(REPO, 'octo-dev'));
      mp.setStatus(preId, 'cancelled');
      const r = await webhook(preId);
      assert.equal(r.json.status, 'inactive');
      assert.ok(gh.calls.some((c) => c.method === 'DELETE' && c.path === `/repos/${REPO}/collaborators/octo-dev`));
      assert.ok(!gh.pendingFor(REPO, 'octo-dev'), 'anula la invitación pendiente');
      const p = await api(ctx.base, 'GET', '/api/banco/projects', { cookie });
      assert.equal(p.status, 402);
      const sub = await BancoSubscription.findOne({ 'mp.preapprovalId': preId });
      assert.equal(sub.github.state, 'removed');
    });

    test('paused también suspende el acceso', async () => {
      const { preId } = await subscriber();
      mp.setStatus(preId, 'authorized');
      await webhook(preId);
      mp.setStatus(preId, 'paused');
      const r = await webhook(preId);
      assert.equal(r.json.status, 'inactive');
    });

    test('preapproval desconocido se asocia por external_reference', async () => {
      const { user, cookie } = await makeClient();
      const id = mp.seedPreapproval({ userId: user._id, status: 'authorized' });
      const r = await webhook(id);
      assert.equal(r.json.status, 'active');
      assert.equal((await api(ctx.base, 'GET', '/api/banco/projects', { cookie })).status, 200);
    });

    test('external_reference manda sobre un id de preapproval repetido en otra suscripción', async () => {
      const { user, cookie } = await makeClient();
      const other = await makeClient();
      const id = mp.seedPreapproval({ userId: user._id, status: 'authorized' });
      await BancoSubscription.create({ userId: other.user._id, status: 'pending', mp: { preapprovalId: id } });
      const r = await webhook(id);
      assert.equal(r.json.status, 'active');
      assert.equal((await api(ctx.base, 'GET', '/api/banco/projects', { cookie })).status, 200);
      assert.equal((await api(ctx.base, 'GET', '/api/banco/projects', { cookie: other.cookie })).status, 402);
    });

    test('otro tipo de notificación se ignora', async () => {
      const w = signedWebhook({ dataId: '123', ts: ctx.clock.now });
      const r = await api(ctx.base, 'POST', '/api/banco/webhook?data.id=123&type=payment', { body: { type: 'payment', data: { id: '123' } }, headers: w.headers });
      assert.equal(r.status, 200);
      assert.equal(r.json.ignored, 'type');
    });

    test('GitHub caído: el acceso queda activo con el error visible, sin filtrar el token', async () => {
      const { cookie, preId } = await subscriber();
      gh.state.fail = 500;
      mp.setStatus(preId, 'authorized');
      await webhook(preId);
      const me = await api(ctx.base, 'GET', '/api/banco/me', { cookie });
      assert.equal(me.json.subscription.status, 'active');
      assert.equal(me.json.subscription.github.state, 'error');
      assert.ok(!JSON.stringify(me.json).includes(GITHUB_TOKEN));
      assert.ok(logs.length > 0);
      assert.ok(logs.every((l) => !l.includes(GITHUB_TOKEN) && !l.includes(BANCO_MP_TOKEN)), 'RN-05: sin tokens en los logs');
    });

    test('cambiar el usuario de GitHub con acceso activo mueve la invitación', async () => {
      const { cookie, preId } = await subscriber('viejo-user');
      mp.setStatus(preId, 'authorized');
      await webhook(preId);
      const r = await api(ctx.base, 'PUT', '/api/banco/me/github', { cookie, body: { githubUsername: 'nuevo-user' } });
      assert.equal(r.status, 200);
      assert.ok(!gh.pendingFor(REPO, 'viejo-user'));
      assert.ok(gh.pendingFor(REPO, 'nuevo-user'));
    });
  });

  describe('admin (AC-08)', () => {
    test('solo superadmin: 401 sin sesión, 403 cliente', async () => {
      assert.equal((await api(ctx.base, 'GET', '/api/banco/admin/subscribers')).status, 401);
      const { cookie } = await makeClient();
      assert.equal((await api(ctx.base, 'GET', '/api/banco/admin/subscribers', { cookie })).status, 403);
    });

    test('lista suscriptores y da / quita acceso a mano', async () => {
      const { cookie: subCookie } = await subscriber('manual-user');
      const { cookie } = await makeClient({ email: 'pedro@ricorp.test', roles: ['superadmin'] });
      const list = await api(ctx.base, 'GET', '/api/banco/admin/subscribers', { cookie });
      assert.equal(list.status, 200);
      assert.equal(list.json.subscribers.length, 1);
      const s = list.json.subscribers[0];
      assert.equal(s.email, 'socio@ricorp.test');
      assert.equal(s.githubUsername, 'manual-user');
      assert.equal(s.status, 'pending');
      const g = await api(ctx.base, 'POST', `/api/banco/admin/subscribers/${s.id}/grant`, { cookie });
      assert.equal(g.status, 200);
      assert.equal(g.json.subscriber.status, 'active');
      assert.equal(g.json.subscriber.source, 'admin');
      assert.ok(gh.pendingFor(REPO, 'manual-user'));
      assert.equal((await api(ctx.base, 'GET', '/api/banco/projects', { cookie: subCookie })).status, 200);
      const v = await api(ctx.base, 'POST', `/api/banco/admin/subscribers/${s.id}/revoke`, { cookie });
      assert.equal(v.json.subscriber.status, 'inactive');
      assert.ok(!gh.pendingFor(REPO, 'manual-user'));
      assert.equal((await api(ctx.base, 'GET', '/api/banco/projects', { cookie: subCookie })).status, 402);
      assert.equal((await api(ctx.base, 'POST', '/api/banco/admin/subscribers/nope/grant', { cookie })).status, 404);
    });
  });

  test('la cuenta de User conserva roles por defecto para WS Style', async () => {
    const u = await User.create({ email: 'x@ricorp.test', name: 'X' });
    assert.deepEqual([...u.roles], ['client']);
    assert.equal(u.audiences, undefined);
  });
});
