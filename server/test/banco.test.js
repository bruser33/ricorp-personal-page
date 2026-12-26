/* SPEC-75: Banco de proyectos de ricorp.cl. BD de test real; Mercado Pago y GitHub se simulan en
   su BORDE HTTP (test/banco-fakes.js). */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { BancoPost, BancoSubscription, User } from '../src/models/index.js';
import { BANCO_SEED, seedBancoPosts } from '../src/seed/bancoPosts.js';
import { excerptOf, readingMinutes, youtubeId } from '../src/domain/bancoPosts.js';
import { safeReturnTo } from '../src/routes/auth.js';
import { isGithubUsername } from '../src/lib/github.js';
import { api, connectDb, disconnectDb, makeClient, resetDb, sessionCookie, start, stop } from './helpers.js';
import { BANCO_ENV, BANCO_MP_TOKEN, GITHUB_TOKEN, fakeGithub, fakeMpSubscriptions, signedWebhook } from './banco-fakes.js';

const REPO = 'bruser33/hambai-pos';

describe('banco de proyectos', () => {
  const ORDEN_SEED = ['hambai-pos', 'styluxe', 'haru', 'smartcorp', 'eventus-24', 'vendifood', 'trackeo-vehicular', 'mrci-analisis-contable'];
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
    await seedBancoPosts();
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
    return { user, cookie, preId, checkoutUrl: r.json.checkoutUrl };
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
      assert.deepEqual(r.json.payments, { provider: 'mercadopago', configured: true, mode: 'sandbox' });
      assert.ok(!JSON.stringify(r.json).includes('hambai'));
    });
  });

  describe('suscripción con Mercado Pago', () => {
    test('subscribe crea el preapproval mensual en CLP y devuelve init_point', async () => {
      const { user, checkoutUrl, preId } = await subscriber();
      assert.match(checkoutUrl, /mercadopago\.cl\/subscriptions\/checkout/);
      const call = mp.calls.find((c) => c.method === 'POST' && c.path === '/preapproval');
      assert.equal(call.body.external_reference, String(user._id));
      assert.equal(call.body.payer_email, 'socio@ricorp.test');
      assert.deepEqual(call.body.auto_recurring, { frequency: 1, frequency_type: 'months', transaction_amount: 17990, currency_id: 'CLP' });
      assert.equal(call.body.back_url, 'https://ricorp.test/banco/?suscripcion=vuelta');
      assert.equal(call.headers.authorization, `Bearer ${BANCO_MP_TOKEN}`);
      const sub = await BancoSubscription.findOne({ userId: user._id });
      assert.equal(sub.status, 'pending');
      assert.equal(sub.billing.externalId, preId);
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
      const sub = await BancoSubscription.findOne({ 'billing.externalId': preId });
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
      const sub = await BancoSubscription.findOne({ 'billing.externalId': preId });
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
      const sub = await BancoSubscription.findOne({ 'billing.externalId': preId });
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
      await BancoSubscription.create({ userId: other.user._id, status: 'pending', billing: { externalId: id } });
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

  describe('posts (AC-02, AC-06, AC-10)', () => {
    const VIDEO = 'https://youtu.be/AbCdEf12345';

    test('overview público: resumen estilo Medium sin cuerpo, repo ni video completo', async () => {
      await BancoPost.updateOne({ slug: 'hambai-pos' }, { fullVideoUrl: VIDEO });
      await BancoPost.create({ slug: 'borrador', title: 'Borrador', body: 'x', published: false });
      const r = await api(ctx.base, 'GET', '/api/banco/posts');
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.posts.map((p) => p.slug), ORDEN_SEED);
      assert.deepEqual(BANCO_SEED().map((p) => p.slug), ORDEN_SEED, 'el seed está en el orden de `order`');
      const p = r.json.posts[0];
      assert.equal(p.author.name, 'Pedro Rico');
      assert.match(p.excerpt, /^Este proyecto nació en 2016 como una app móvil hecha con Ionic y PHP/);
      assert.ok(p.readingMinutes >= 5, String(p.readingMinutes));
      assert.ok(p.cover && p.title && p.subtitle && p.publishedAt);
      const raw = JSON.stringify(r.json);
      for (const secret of ['bruser33/hambai-pos', 'github.com', 'AbCdEf12345', 'fullVideoUrl', '"html"']) assert.ok(!raw.includes(secret), secret);
    });

    test('post público completo (sin muro) con demo y reel, sin repo ni video completo', async () => {
      await BancoPost.updateOne({ slug: 'hambai-pos' }, { fullVideoUrl: VIDEO });
      const r = await api(ctx.base, 'GET', '/api/banco/posts/hambai-pos');
      assert.equal(r.status, 200);
      const p = r.json.post;
      assert.match(p.html, /nació en 2016[\s\S]*Ionic y PHP[\s\S]*lleva años en implementación y actualizaciones; así se ve hoy/i);
      assert.match(p.html, /SOLID, letra por letra/);
      assert.match(p.html, /<svg class="bk-diagram"/);
      assert.match(p.html, /Inversión de dependencias/);
      assert.ok(!/lo rehice/i.test(p.html));
      assert.equal(p.demoUrl, '/banco/hambai-pos/demo/');
      assert.equal(p.reelUrl, '/banco/videos/hambai-pos-reel.mp4');
      assert.deepEqual(p.personas.map((x) => x.rol), ['Cajero/a', 'Jefe/a de tienda', 'Dueño/a']);
      assert.equal(p.hasRepo, true);
      assert.equal(p.hasFullVideo, true);
      const raw = JSON.stringify(r.json);
      for (const secret of ['bruser33/hambai-pos', 'github.com/bruser33', 'AbCdEf12345', 'fullVideoUrl', '"repo"']) assert.ok(!raw.includes(secret), secret);
      assert.equal((await api(ctx.base, 'GET', '/api/banco/posts/no-existe')).status, 404);
      await BancoPost.updateOne({ slug: 'hambai-pos' }, { published: false });
      assert.equal((await api(ctx.base, 'GET', '/api/banco/posts/hambai-pos')).status, 404);
    });

    test('lo exclusivo (repo + video completo): 401 sin sesión, 402 sin pago, 200 con suscripción activa', async () => {
      assert.equal((await api(ctx.base, 'GET', '/api/banco/posts/hambai-pos/private')).status, 401);
      const { cookie, preId } = await subscriber();
      const r402 = await api(ctx.base, 'GET', '/api/banco/posts/hambai-pos/private', { cookie });
      assert.equal(r402.status, 402);
      assert.ok(!JSON.stringify(r402.json).includes('github.com'));
      mp.setStatus(preId, 'authorized');
      await webhook(preId);
      const ok = await api(ctx.base, 'GET', '/api/banco/posts/hambai-pos/private', { cookie });
      assert.equal(ok.status, 200);
      assert.equal(ok.json.repoUrl, `https://github.com/${REPO}`);
      assert.equal(ok.json.fullVideo, null, 'sin video completo todavía → «próximamente»');
      assert.equal(ok.headers.get('cache-control'), 'no-store');
      await BancoPost.updateOne({ slug: 'hambai-pos' }, { fullVideoUrl: VIDEO });
      const withVideo = await api(ctx.base, 'GET', '/api/banco/posts/hambai-pos/private', { cookie });
      assert.equal(withVideo.json.fullVideo.embedUrl, 'https://www.youtube-nocookie.com/embed/AbCdEf12345?rel=0');
    });

    test('el superadmin ve lo exclusivo sin suscripción y /me lo marca como admin', async () => {
      const { cookie } = await makeClient({ email: 'admin-vista@ricorp.test', roles: ['superadmin'] });
      const me = await api(ctx.base, 'GET', '/api/banco/me', { cookie });
      assert.equal(me.json.isAdmin, true);
      assert.equal(me.json.subscription.status, 'none');
      const ok = await api(ctx.base, 'GET', '/api/banco/posts/hambai-pos/private', { cookie });
      assert.equal(ok.status, 200);
      assert.equal(ok.json.repoUrl, `https://github.com/${REPO}`);
      const cliente = await makeClient({ email: 'cliente-vista@ricorp.test' });
      assert.equal((await api(ctx.base, 'GET', '/api/banco/me', { cookie: cliente.cookie })).json.isAdmin, false);
      assert.equal((await api(ctx.base, 'GET', '/api/banco/posts/hambai-pos/private', { cookie: cliente.cookie })).status, 402);
    });

    test('el seed crea lo que falta y nunca pisa lo editado', async () => {
      await BancoPost.updateOne({ slug: 'hambai-pos' }, { title: 'Editado por Pedro' });
      const r = await seedBancoPosts();
      assert.equal(r.created, 0);
      assert.equal((await BancoPost.findOne({ slug: 'hambai-pos' })).title, 'Editado por Pedro');
    });

    test('utilidades: YouTube, extracto y lectura', () => {
      assert.equal(youtubeId('https://www.youtube.com/watch?v=AbCdEf12345'), 'AbCdEf12345');
      assert.equal(youtubeId('https://youtube.com/shorts/AbCdEf12345'), 'AbCdEf12345');
      assert.equal(youtubeId('https://vimeo.com/123'), null);
      assert.equal(youtubeId('javascript:alert(1)'), null);
      assert.equal(excerptOf('## Título\n\nHola **mundo** con `código`.'), 'Hola mundo con código.');
      assert.equal(readingMinutes('palabra '.repeat(660)), 3);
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

  describe('admin de posts (AC-11)', () => {
    let admin;
    beforeEach(async () => {
      admin = (await makeClient({ email: 'pedro@ricorp.test', roles: ['superadmin'] })).cookie;
    });

    test('solo superadmin: 401 / 403 en todo el CRUD', async () => {
      const { cookie } = await makeClient();
      for (const [m, path] of [['GET', '/api/banco/admin/posts'], ['POST', '/api/banco/admin/posts'], ['POST', '/api/banco/admin/preview'], ['POST', '/api/banco/admin/sync-access']]) {
        const body = m === 'GET' ? undefined : {};
        assert.equal((await api(ctx.base, m, path, { body })).status, 401, path);
        assert.equal((await api(ctx.base, m, path, { cookie, body })).status, 403, path);
      }
    });

    test('crear, validar, editar, publicar, ordenar y borrar', async () => {
      const bad = await api(ctx.base, 'POST', '/api/banco/admin/posts', { cookie: admin, body: { slug: 'Mal Slug', title: '', repo: 'no-es-repo', fullVideoUrl: 'https://vimeo.com/1', cover: 'javascript:alert(1)' } });
      assert.equal(bad.status, 400);
      assert.deepEqual(Object.keys(bad.json.fields).sort(), ['cover', 'fullVideoUrl', 'repo', 'slug', 'title']);
      const dup = await api(ctx.base, 'POST', '/api/banco/admin/posts', { cookie: admin, body: { slug: 'hambai-pos', title: 'X' } });
      assert.equal(dup.status, 409);
      const c = await api(ctx.base, 'POST', '/api/banco/admin/posts', {
        cookie: admin,
        body: { slug: 'medical-courrier', title: 'Medical Courrier', subtitle: 'Logística', body: 'Primer párrafo.\n\n## Más', repo: 'bruser33/medical-courrier', fullVideoUrl: 'https://youtu.be/ZzZzZz12345', personas: [{ rol: 'Repartidor', uso: 'Entrega' }], order: 0 },
      });
      assert.equal(c.status, 201, JSON.stringify(c.json));
      const id = c.json.post._id || c.json.post.id;
      assert.equal((await api(ctx.base, 'GET', '/api/banco/posts/medical-courrier')).status, 404, 'no publicado → no es público');
      const list = await api(ctx.base, 'GET', '/api/banco/admin/posts', { cookie: admin });
      assert.equal(list.json.posts.length, BANCO_SEED().length + 1);
      assert.equal(list.json.posts[0].slug, 'medical-courrier', 'ordenado por `order`');
      assert.equal(list.json.posts[0].fullVideoUrl, 'https://youtu.be/ZzZzZz12345', 'el admin sí ve el video completo');
      const u = await api(ctx.base, 'PUT', `/api/banco/admin/posts/${id}`, { cookie: admin, body: { published: true, order: 99 } });
      assert.equal(u.status, 200);
      const pub = await api(ctx.base, 'GET', '/api/banco/posts');
      assert.deepEqual(pub.json.posts.map((p) => p.slug), [...ORDEN_SEED, 'medical-courrier']);
      assert.ok(pub.json.posts.at(-1).publishedAt);
      const prev = await api(ctx.base, 'POST', '/api/banco/admin/preview', { cookie: admin, body: { body: '## Hola\n\n**negrita**' } });
      assert.match(prev.json.html, /<h2[^>]*>Hola<\/h2>/);
      assert.match(prev.json.html, /<strong>negrita<\/strong>/);
      assert.equal((await api(ctx.base, 'DELETE', `/api/banco/admin/posts/${id}`, { cookie: admin })).status, 200);
      assert.equal((await api(ctx.base, 'DELETE', `/api/banco/admin/posts/${id}`, { cookie: admin })).status, 404);
    });

    test('quitar acceso a un solo proyecto y sincronizar al publicar uno nuevo', async () => {
      const { preId } = await subscriber('dev-uno');
      mp.setStatus(preId, 'authorized');
      await webhook(preId);
      await BancoPost.create({ slug: 'otro', title: 'Otro', body: 'x', repo: 'bruser33/otro', published: true, order: 2 });
      const sync = await api(ctx.base, 'POST', '/api/banco/admin/sync-access', { cookie: admin });
      assert.equal(sync.json.synced, 1);
      assert.ok(gh.pendingFor('bruser33/otro', 'dev-uno'));
      const sub = await BancoSubscription.findOne({ 'billing.externalId': preId });
      const r = await api(ctx.base, 'POST', `/api/banco/admin/subscribers/${sub._id}/revoke`, { cookie: admin, body: { repo: 'bruser33/otro' } });
      assert.equal(r.status, 200);
      assert.equal(r.json.subscriber.status, 'active', 'la suscripción sigue activa');
      assert.ok(!gh.pendingFor('bruser33/otro', 'dev-uno'));
      assert.ok(gh.pendingFor(REPO, 'dev-uno'), 'el otro proyecto no se toca');
      const bad = await api(ctx.base, 'POST', `/api/banco/admin/subscribers/${sub._id}/revoke`, { cookie: admin, body: { repo: 'bruser33/ajeno' } });
      assert.equal(bad.status, 400);
    });
  });

  test('la cuenta de User conserva roles por defecto para WS Style', async () => {
    const u = await User.create({ email: 'x@ricorp.test', name: 'X' });
    assert.deepEqual([...u.roles], ['client']);
    assert.equal(u.audiences, undefined);
  });
});
