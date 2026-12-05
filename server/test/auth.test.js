/* SPEC-32 AC-20…AC-22: cuentas con email y Facebook contra la BD de test real.
   Facebook es un servicio externo: se simula SU borde HTTP (Graph API) con un
   fetch inyectado; usuarios, sesiones y tokens van a la BD real. */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { AuthToken, User } from '../src/models/index.js';
import { api, connectDb, disconnectDb, HOUR, MIN, resetDb, sessionCookie, silent, start, stop } from './helpers.js';
import { createMailer } from '../src/lib/mailer.js';
import { createResendLimiter } from '../src/routes/auth.js';

const FB_ENV = { FB_APP_ID: 'app-123', FB_APP_SECRET: 'shh-super-secreto', FB_REDIRECT_URI: 'http://localhost:4000/api/auth/facebook/callback' };

/* Graph API simulado: `profile` = lo que devuelve /me. */
function fakeGraph(profile, calls = []) {
  return async (url) => {
    calls.push(String(url));
    const u = new URL(url);
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (u.pathname.endsWith('/oauth/access_token')) {
      if (u.searchParams.get('client_secret') !== FB_ENV.FB_APP_SECRET) return json({ error: { message: 'bad secret' } }, 400);
      return u.searchParams.get('code') === 'codigo-bueno' ? json({ access_token: 'tok-1' }) : json({ error: { message: 'Invalid code' } }, 400);
    }
    if (u.pathname.endsWith('/me')) {
      assert.ok(u.searchParams.get('appsecret_proof'), 'firma appsecret_proof');
      return json(profile);
    }
    return json({ error: { message: 'unexpected' } }, 404);
  };
}

describe('cuentas', () => {
  let ctx;
  const logs = [];
  before(connectDb);
  after(disconnectDb);
  beforeEach(async () => {
    if (ctx) await stop(ctx.server);
    await resetDb();
    logs.length = 0;
    ctx = await start({ now: Date.parse('2026-11-01T12:00:00Z') });
  });
  after(async () => ctx && stop(ctx.server));

  const post = (path, body, cookie) => api(ctx.base, 'POST', path, { body, cookie });
  const register = (over = {}) => post('/api/auth/register', { email: 'Pedro@Ejemplo.cl', name: '  Pedro  ', phone: '+56 9 1234 5678', password: 'clave1234', ...over });

  test('AC-20 registro con email: 201, rol client, hash (no el texto), correo de confirmación y cookie httpOnly', async () => {
    const r = await register();
    assert.equal(r.status, 201);
    assert.deepEqual(r.json.user.roles, ['client']);
    assert.equal(r.json.user.email, 'pedro@ejemplo.cl');
    assert.equal(r.json.user.name, 'Pedro');
    assert.equal(r.json.user.phone, '+56912345678');
    assert.ok(!JSON.stringify(r.json).includes('clave1234'));
    assert.ok(!JSON.stringify(r.json).includes('passwordHash'));
    const raw = r.headers.getSetCookie().find((c) => c.startsWith('ws_session='));
    assert.match(raw, /HttpOnly/);
    assert.match(raw, /SameSite=Lax/);
    const u = await User.findOne({ email: 'pedro@ejemplo.cl' });
    const id = u.identities.find((i) => i.provider === 'email');
    assert.ok(id.passwordHash && id.passwordHash !== 'clave1234' && id.passwordHash.startsWith('$2'));
    assert.equal(u.emailVerified, false);
    const mail = ctx.mailer.outbox.find((m) => m.to === 'pedro@ejemplo.cl');
    assert.equal(mail.subject, 'Confirma tu correo · WS Style');
    assert.ok(!mail.text.includes('clave1234'));
    /* Sesión válida. */
    const me = await api(ctx.base, 'GET', '/api/auth/me', { cookie: sessionCookie(r.headers) });
    assert.equal(me.json.user.email, 'pedro@ejemplo.cl');
  });

  test('AC-20 email repetido (mayúsculas) → 409 email_taken; contraseña débil → 400 weak_password', async () => {
    await register();
    const again = await register({ email: 'PEDRO@ejemplo.CL' });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'email_taken');
    for (const password of ['corta1', 'solo-letras', '12345678', 'sinnumeros']) {
      const r = await register({ email: 'otro@correo.cl', password });
      assert.equal(r.status, 400, password);
      assert.equal(r.json.error, 'weak_password');
    }
    const same = await register({ email: 'a1b2c3d4@x.cl', password: 'a1b2c3d4@x.cl' });
    assert.equal(same.json.error, 'weak_password');
    const bad = await register({ email: 'no-es-email', name: '   ', phone: '123', password: 'clave1234' });
    assert.deepEqual(bad.json.fields, { email: 'invalid_email', name: 'required', phone: 'invalid_phone' });
  });

  test('AC-20 link de confirmación marca emailVerified; vencido → 410', async () => {
    await register();
    const token = new URL(ctx.mailer.outbox.at(-1).text.match(/https?:\/\/\S+/)[0]).searchParams.get('t');
    const ok = await post('/api/auth/verify-email', { token });
    assert.equal(ok.status, 200);
    assert.equal((await User.findOne({ email: 'pedro@ejemplo.cl' })).emailVerified, true);
    assert.equal((await post('/api/auth/verify-email', { token })).status, 410, 'un solo uso');
    /* Otro link, vencido (24 h). */
    await register({ email: 'b@ejemplo.cl' });
    const t2 = new URL(ctx.mailer.outbox.at(-1).text.match(/https?:\/\/\S+/)[0]).searchParams.get('t');
    ctx.clock.now += 24 * HOUR + MIN;
    assert.equal((await post('/api/auth/verify-email', { token: t2 })).status, 410);
    assert.equal((await post('/api/auth/verify-email', { token: 'inventado' })).status, 400);
  });

  test('AC-21 login: correcta → sesión; incorrecta → 401 genérico; 6.º intento fallido → 429', async () => {
    await register();
    const ok = await post('/api/auth/login', { email: 'pedro@ejemplo.cl', password: 'clave1234' });
    assert.equal(ok.status, 200);
    assert.ok(sessionCookie(ok.headers));
    const ghost = await post('/api/auth/login', { email: 'nadie@ejemplo.cl', password: 'clave1234' });
    assert.equal(ghost.status, 401);
    assert.equal(ghost.json.message, 'Correo o contraseña incorrectos');
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await post('/api/auth/login', { email: 'pedro@ejemplo.cl', password: 'mala1234' })).status);
    assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429]);
    const blocked = await post('/api/auth/login', { email: 'pedro@ejemplo.cl', password: 'clave1234' });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json.message, 'Demasiados intentos. Prueba de nuevo en 15 minutos.');
    ctx.clock.now += 15 * MIN + 1000;
    assert.equal((await post('/api/auth/login', { email: 'pedro@ejemplo.cl', password: 'clave1234' })).status, 200);
  });

  test('AC-21 recuperar: misma respuesta exista o no; link de un solo uso; cambia la contraseña', async () => {
    await register();
    ctx.mailer.outbox.length = 0;
    const a = await post('/api/auth/forgot', { email: 'pedro@ejemplo.cl' });
    const b = await post('/api/auth/forgot', { email: 'nadie@ejemplo.cl' });
    assert.deepEqual(a.json, b.json);
    assert.equal(a.status, b.status);
    assert.equal(ctx.mailer.outbox.length, 1);
    const token = new URL(ctx.mailer.outbox[0].text.match(/https?:\/\/\S+/)[0]).searchParams.get('t');
    assert.equal((await post('/api/auth/reset', { token, password: 'nueva5678' })).status, 200);
    assert.equal((await post('/api/auth/reset', { token, password: 'otra56789' })).status, 410);
    assert.equal((await post('/api/auth/login', { email: 'pedro@ejemplo.cl', password: 'clave1234' })).status, 401);
    assert.equal((await post('/api/auth/login', { email: 'pedro@ejemplo.cl', password: 'nueva5678' })).status, 200);
  });

  test('AC-21 cerrar sesión invalida la sesión en el server', async () => {
    const r = await register();
    const cookie = sessionCookie(r.headers);
    assert.equal((await api(ctx.base, 'GET', '/api/auth/me', { cookie })).status, 200);
    await post('/api/auth/logout', {}, cookie);
    assert.equal((await api(ctx.base, 'GET', '/api/auth/me', { cookie })).status, 401);
    assert.equal(await AuthToken.countDocuments({ type: 'session' }), 0);
  });

  test('RN-26 eliminar la cuenta la anonimiza', async () => {
    const r = await register();
    const cookie = sessionCookie(r.headers);
    assert.equal((await api(ctx.base, 'DELETE', '/api/auth/me', { cookie })).status, 200);
    const u = await User.findById(r.json.user.id);
    assert.equal(u.name, 'Cliente eliminado');
    assert.equal(u.email, undefined);
    assert.equal(u.status, 'deleted');
    assert.equal((await api(ctx.base, 'GET', '/api/auth/me', { cookie })).status, 401);
  });
});

describe('Facebook (AC-22)', () => {
  let ctx;
  before(connectDb);
  after(disconnectDb);
  after(async () => ctx && stop(ctx.server));

  async function boot(profile, env = FB_ENV) {
    if (ctx) await stop(ctx.server);
    await resetDb();
    ctx = await start({ now: Date.parse('2026-11-01T12:00:00Z'), env, facebookFetch: fakeGraph(profile) });
  }

  /* Sigue el /start: devuelve state y la cookie del nonce. */
  async function begin(returnTo = '/wstyle/reservar/?servicio=corte') {
    const r = await api(ctx.base, 'GET', `/api/auth/facebook/start?r=${encodeURIComponent(returnTo)}`);
    assert.equal(r.status, 302);
    const loc = new URL(r.headers.get('location'));
    assert.equal(loc.host, 'www.facebook.com');
    assert.equal(loc.searchParams.get('client_id'), 'app-123');
    assert.ok(!loc.toString().includes(FB_ENV.FB_APP_SECRET), 'el secreto no sale al navegador');
    const nonce = r.headers.getSetCookie().find((c) => c.startsWith('ws_fb_nonce=')).split(';')[0];
    return { state: loc.searchParams.get('state'), nonce };
  }
  const callback = (q, cookie) => api(ctx.base, 'GET', `/api/auth/facebook/callback?${new URLSearchParams(q)}`, { cookie });

  test('code y state válidos → User con identidad facebook y email verificado; segundo login entra a la misma cuenta', async () => {
    await boot({ id: 'fb-1', name: 'Ana Pérez', email: 'ana@fb.cl' });
    const { state, nonce } = await begin();
    const r = await callback({ code: 'codigo-bueno', state }, nonce);
    assert.equal(r.status, 302);
    const loc = new URL(r.headers.get('location'));
    assert.equal(loc.pathname, '/wstyle/reservar/');
    assert.equal(loc.searchParams.get('servicio'), 'corte');
    assert.equal(loc.searchParams.get('fb'), 'nuevo');
    assert.ok(sessionCookie(r.headers));
    const users = await User.find();
    assert.equal(users.length, 1);
    assert.equal(users[0].emailVerified, true);
    assert.deepEqual(users[0].identities.map((i) => [i.provider, i.providerUserId]), [['facebook', 'fb-1']]);
    for (const h of [JSON.stringify(Object.fromEntries(r.headers)), r.headers.get('location')]) assert.ok(!h.includes(FB_ENV.FB_APP_SECRET));

    const again = await begin();
    const r2 = await callback({ code: 'codigo-bueno', state: again.state }, again.nonce);
    assert.equal(new URL(r2.headers.get('location')).searchParams.get('fb'), 'ok');
    assert.equal(await User.countDocuments(), 1);
  });

  test('email ya registrado con contraseña → no vincula hasta confirmar la contraseña', async () => {
    await boot({ id: 'fb-2', name: 'Pedro', email: 'pedro@ejemplo.cl' });
    await api(ctx.base, 'POST', '/api/auth/register', { body: { email: 'pedro@ejemplo.cl', name: 'Pedro', phone: '+56912345678', password: 'clave1234' } });
    const { state, nonce } = await begin();
    const r = await callback({ code: 'codigo-bueno', state }, nonce);
    const loc = new URL(r.headers.get('location'));
    assert.equal(loc.searchParams.get('fb'), 'vincular');
    assert.equal(sessionCookie(r.headers), null, 'sin sesión todavía');
    assert.ok(!(await User.findOne({ email: 'pedro@ejemplo.cl' })).identities.some((i) => i.provider === 'facebook'));
    const t = loc.searchParams.get('t');
    const bad = await api(ctx.base, 'POST', '/api/auth/facebook/link', { body: { token: t, password: 'mala1234' } });
    assert.equal(bad.status, 401);
    const ok = await api(ctx.base, 'POST', '/api/auth/facebook/link', { body: { token: t, password: 'clave1234' } });
    assert.equal(ok.status, 200);
    assert.ok(sessionCookie(ok.headers));
    assert.equal(ok.json.returnTo, '/wstyle/reservar/?servicio=corte');
    assert.deepEqual(ok.json.user.providers.sort(), ['email', 'facebook']);
  });

  test('state inválido o error=access_denied → sin sesión y vuelve con fb=error', async () => {
    await boot({ id: 'fb-3', name: 'X', email: 'x@fb.cl' });
    const { state, nonce } = await begin();
    for (const q of [{ code: 'codigo-bueno', state: state.slice(0, -2) + 'xx' }, { error: 'access_denied', state }, { code: 'codigo-bueno', state: 'basura' }]) {
      const r = await callback(q, nonce);
      assert.equal(r.status, 302);
      assert.equal(new URL(r.headers.get('location')).searchParams.get('fb'), 'error');
      assert.equal(sessionCookie(r.headers), null);
    }
    /* Sin la cookie del nonce (CSRF) tampoco. */
    const r = await callback({ code: 'codigo-bueno', state });
    assert.equal(new URL(r.headers.get('location')).searchParams.get('fb'), 'error');
    /* State vencido (10 min). */
    const fresh = await begin();
    ctx.clock.now += 11 * MIN;
    const late = await callback({ code: 'codigo-bueno', state: fresh.state }, fresh.nonce);
    assert.equal(new URL(late.headers.get('location')).searchParams.get('fb'), 'error');
    assert.equal(await User.countDocuments(), 0);
  });

  test('Facebook sin email → pide email (y celular) y crea la cuenta; con email existente se verifica por correo antes de vincular', async () => {
    await boot({ id: 'fb-4', name: 'Sin Correo' });
    let { state, nonce } = await begin('/wstyle/cuenta/');
    let r = await callback({ code: 'codigo-bueno', state }, nonce);
    let loc = new URL(r.headers.get('location'));
    assert.equal(loc.searchParams.get('fb'), 'email');
    assert.equal(sessionCookie(r.headers), null);
    const done = await api(ctx.base, 'POST', '/api/auth/facebook/complete', { body: { token: loc.searchParams.get('t'), email: 'nuevo@correo.cl', phone: '987654321' } });
    assert.equal(done.status, 201);
    assert.equal(done.json.user.emailVerified, false);
    assert.ok(ctx.mailer.outbox.some((m) => m.to === 'nuevo@correo.cl' && /Confirma tu correo/.test(m.subject)));

    /* Otro Facebook sin email que dice ser de una cuenta existente (creada con contraseña). */
    await stop(ctx.server);
    ctx = await start({ now: Date.parse('2026-11-01T12:00:00Z'), env: FB_ENV, facebookFetch: fakeGraph({ id: 'fb-5', name: 'Dueño' }) });
    await api(ctx.base, 'POST', '/api/auth/register', { body: { email: 'dueno@correo.cl', name: 'Dueño', phone: '+56912345678', password: 'clave1234' } });
    ({ state, nonce } = await begin('/wstyle/cuenta/'));
    r = await callback({ code: 'codigo-bueno', state }, nonce);
    loc = new URL(r.headers.get('location'));
    const pending = await api(ctx.base, 'POST', '/api/auth/facebook/complete', { body: { token: loc.searchParams.get('t'), email: 'dueno@correo.cl', phone: '987654321' } });
    assert.equal(pending.status, 202);
    assert.equal(sessionCookie(pending.headers), null);
    const owner = await User.findOne({ email: 'dueno@correo.cl' });
    assert.ok(!owner.identities.some((i) => i.providerUserId === 'fb-5'), 'no se vincula sin verificar');
    const mail = ctx.mailer.outbox.find((m) => m.to === 'dueno@correo.cl' && /vincular Facebook/.test(m.subject));
    const token = new URL(mail.text.match(/https?:\/\/\S+/)[0]).searchParams.get('t');
    assert.equal((await api(ctx.base, 'POST', '/api/auth/verify-email', { body: { token } })).status, 200);
    assert.ok((await User.findById(owner._id)).identities.some((i) => i.providerUserId === 'fb-5'));
  });

  test('SPEC-72 RN-02: facebook/complete con cuenta existente dice si el link salió (linkSent)', async () => {
    await boot({ id: 'fb-6', name: 'Dueño' });
    await api(ctx.base, 'POST', '/api/auth/register', { body: { email: 'dueno@correo.cl', name: 'Dueño', phone: '+56912345678', password: 'clave1234' } });
    let { state, nonce } = await begin('/wstyle/cuenta/');
    let loc = new URL((await callback({ code: 'codigo-bueno', state }, nonce)).headers.get('location'));
    const ok = await api(ctx.base, 'POST', '/api/auth/facebook/complete', { body: { token: loc.searchParams.get('t'), email: 'dueno@correo.cl', phone: '987654321' } });
    assert.equal(ok.status, 202);
    assert.deepEqual(ok.json, { pending: 'check_email', linkSent: true });

    await stop(ctx.server);
    const failing = { mode: 'resend', outbox: [], async send() { return { ok: false, status: 'failed', error: 'only testing emails' }; } };
    ctx = await start({ now: Date.parse('2026-11-01T12:00:00Z'), env: FB_ENV, facebookFetch: fakeGraph({ id: 'fb-7', name: 'Dueño' }), mailer: failing });
    ({ state, nonce } = await begin('/wstyle/cuenta/'));
    loc = new URL((await callback({ code: 'codigo-bueno', state }, nonce)).headers.get('location'));
    const bad = await api(ctx.base, 'POST', '/api/auth/facebook/complete', { body: { token: loc.searchParams.get('t'), email: 'dueno@correo.cl', phone: '987654321' } });
    assert.equal(bad.status, 202);
    assert.deepEqual(bad.json, { pending: 'check_email', linkSent: false });
  });

  test('sin credenciales de Facebook el botón se apaga (config) y /start vuelve con fb=no_disponible', async () => {
    await boot({}, {});
    assert.deepEqual((await api(ctx.base, 'GET', '/api/auth/config')).json, { facebook: false, google: false });
    const r = await api(ctx.base, 'GET', '/api/auth/facebook/start?r=/wstyle/cuenta/');
    assert.equal(new URL(r.headers.get('location')).searchParams.get('fb'), 'no_disponible');
    /* returnTo externo → se ignora (sin open redirect). */
    const evil = await api(ctx.base, 'GET', '/api/auth/facebook/start?r=https://evil.example/');
    assert.equal(new URL(evil.headers.get('location')).pathname, '/wstyle/cuenta/');
  });
});

/* SPEC-72: correos de cuenta honestos (registro, recuperar, reenvío), límite de reenvío y remitente
   de prueba detectable. El mailer es inyectado (servicio externo); usuarios y tokens van a la BD real. */
describe('SPEC-72 · correos de cuenta', () => {
  let ctx;
  const lines = [];
  const logger = { log() {}, warn: (...a) => lines.push(['warn', a.join(' ')]), error: (...a) => lines.push(['error', a.join(' ')]) };
  /* Mailer que falla como Resend con el remitente de prueba. */
  function failingMailer() {
    const calls = [];
    return {
      mode: 'resend',
      outbox: [],
      calls,
      async send(m) {
        calls.push(m);
        return { ok: false, status: 'failed', error: 'You can only send testing emails to your own email address' };
      },
    };
  }
  async function boot(opts = {}) {
    if (ctx) await stop(ctx.server);
    await resetDb();
    lines.length = 0;
    ctx = await start({ now: Date.parse('2026-11-01T12:00:00Z'), logger, ...opts });
  }
  before(connectDb);
  after(async () => {
    if (ctx) await stop(ctx.server);
    await disconnectDb();
  });
  const post = (path, body, cookie) => api(ctx.base, 'POST', path, { body, cookie });
  const register = (over = {}) => post('/api/auth/register', { email: 'camila@correo.cl', name: 'Camila Soto', phone: '+56 9 1234 5678', password: 'clave1234', ...over });
  const errors = () => lines.filter(([lvl]) => lvl === 'error').map(([, l]) => l);

  test('AC-01 registro con el correo fallando: 201, verificationSent false, sesión, un usuario y log enmascarado', async () => {
    await boot({ mailer: failingMailer() });
    const r = await register();
    assert.equal(r.status, 201);
    assert.equal(r.json.verificationSent, false);
    assert.ok(sessionCookie(r.headers), 'deja la cookie de sesión');
    assert.equal(await User.countDocuments({ email: 'camila@correo.cl' }), 1);
    const line = errors().find((l) => l.includes('verify_email'));
    assert.ok(line, `línea de error con verify_email: ${JSON.stringify(lines)}`);
    assert.match(line, /ca\*\*\*@correo\.cl/);
    assert.match(line, /resend/);
    assert.match(line, /only send testing emails/);
    assert.ok(!lines.some(([, l]) => l.includes('camila@correo.cl')), 'nunca el correo completo en el log');
  });

  test('AC-02 recuperar con el correo fallando: misma respuesta que un correo inexistente y log reset_password', async () => {
    await boot({ mailer: failingMailer() });
    await register();
    lines.length = 0;
    const a = await post('/api/auth/forgot', { email: 'camila@correo.cl' });
    const b = await post('/api/auth/forgot', { email: 'nadie@correo.cl' });
    assert.equal(a.status, 200);
    assert.equal(a.status, b.status);
    assert.deepEqual(a.json, b.json);
    const line = errors().find((l) => l.includes('reset_password'));
    assert.ok(line, 'registra el fallo');
    assert.match(line, /ca\*\*\*@correo\.cl/);
    assert.ok(!line.includes('camila@correo.cl'));
  });

  test('AC-03 reenviar: 1 cada 60 s y 5 por hora; verificado no envía; mailer fallando → ok false', async () => {
    await boot();
    const cookie = sessionCookie((await register()).headers);
    ctx.mailer.outbox.length = 0;
    const resend = () => post('/api/auth/resend-verification', {}, cookie);
    const first = await resend();
    assert.equal(first.status, 200);
    assert.equal(first.json.ok, true);
    const second = await resend();
    assert.equal(second.status, 429);
    assert.equal(second.json.error, 'too_many_requests');
    assert.match(second.json.message, /Espera/);
    const statuses = [];
    for (let i = 0; i < 4; i++) {
      ctx.clock.now += 61 * 1000;
      statuses.push((await resend()).status);
    }
    assert.deepEqual(statuses, [200, 200, 200, 200], 'del 2.º al 5.º con 61 s entre medio');
    ctx.clock.now += 61 * 1000;
    assert.equal((await resend()).status, 429, 'el 6.º dentro de la hora');
    assert.equal(ctx.mailer.outbox.length, 5);
    ctx.clock.now += HOUR;
    assert.equal((await resend()).status, 200, 'pasada la hora vuelve a poder');

    /* Verificado: no envía nada. */
    await User.updateOne({ email: 'camila@correo.cl' }, { emailVerified: true });
    ctx.mailer.outbox.length = 0;
    ctx.clock.now += HOUR;
    const done = await resend();
    assert.equal(done.status, 200);
    assert.deepEqual(done.json, { ok: true, alreadyVerified: true });
    assert.equal(ctx.mailer.outbox.length, 0);

    /* Mailer fallando → ok: false (y no se afirma un envío). */
    const failing = failingMailer();
    await boot({ mailer: failing });
    const c2 = sessionCookie((await register()).headers);
    failing.calls.length = 0;
    const bad = await post('/api/auth/resend-verification', {}, c2);
    assert.equal(bad.status, 200);
    assert.equal(bad.json.ok, false);
    assert.equal(failing.calls.length, 1);
    /* Sin sesión: 401 como hoy (CB-12). */
    assert.equal((await post('/api/auth/resend-verification', {})).status, 401);
  });

  test('AC-03 borde: el límite es por usuario (A agotado no bloquea a B)', async () => {
    await boot();
    const a = sessionCookie((await register()).headers);
    const b = sessionCookie((await register({ email: 'bruno@correo.cl', name: 'Bruno' })).headers);
    assert.equal((await post('/api/auth/resend-verification', {}, a)).status, 200);
    assert.equal((await post('/api/auth/resend-verification', {}, a)).status, 429, 'A agotado');
    const rb = await post('/api/auth/resend-verification', {}, b);
    assert.equal(rb.status, 200, 'B no queda bloqueado por A');
    assert.equal(rb.json.ok, true);
  });

  test('S10 el mailer real (Resend fallando) nunca escribe el correo completo en el log', async () => {
    const out = [];
    const log = { log: (...x) => out.push(x.join(' ')), warn: (...x) => out.push(x.join(' ')), error: (...x) => out.push(x.join(' ')) };
    const resendClient = { emails: { send: async () => ({ data: null, error: { message: 'You can only send testing emails to your own email address' } }) } };
    const m = createMailer({ env: { RESEND_API_KEY: 're_fake_123', MAIL_FROM: 'WS Style <reservas@ricorp.cl>' }, logger: log, resendClient });
    assert.equal(m.mode, 'resend');
    const r = await m.send({ to: 'camila@correo.cl', subject: 'Confirma tu correo · WS Style', text: 'x', html: '<p>x</p>' });
    assert.equal(r.ok, false);
    assert.match(r.error, /only send testing emails/);
    const line = out.find((l) => l.includes('[mail] error'));
    assert.ok(line, 'registra el fallo');
    assert.match(line, /ca\*\*\*@correo\.cl/);
    assert.ok(!out.some((l) => l.includes('camila@correo.cl')), 'sin el correo completo');
    /* Mismo contrato si el SDK lanza (red caída). */
    out.length = 0;
    const thrower = createMailer({ env: { RESEND_API_KEY: 're_fake_123', MAIL_FROM: 'WS Style <reservas@ricorp.cl>' }, logger: log, resendClient: { emails: { send: async () => { throw new Error('ECONNRESET'); } } } });
    assert.equal((await thrower.send({ to: 'camila@correo.cl', subject: 's', text: 'x' })).ok, false);
    assert.ok(out.length > 0 && !out.some((l) => l.includes('camila@correo.cl')));
  });

  test('SPEC-72: un correo de cuenta que falla en el mailer real deja UNA sola línea de error (con tipo y modo)', async () => {
    const resendClient = { emails: { send: async () => ({ data: null, error: { message: 'You can only send testing emails to your own email address' } }) } };
    await boot({ mailer: createMailer({ env: { RESEND_API_KEY: 're_fake_123', MAIL_FROM: 'WS Style <reservas@ricorp.cl>' }, logger, resendClient }) });
    const r = await register();
    assert.equal(r.json.verificationSent, false);
    const mailErrors = errors().filter((l) => l.includes('[mail]'));
    assert.equal(mailErrors.length, 1, JSON.stringify(mailErrors));
    assert.match(mailErrors[0], /verify_email/);
    assert.match(mailErrors[0], /\(resend\)/);
    assert.match(mailErrors[0], /ca\*\*\*@correo\.cl/);
  });

  test('SPEC-72: el log de dry-run enmascara el destinatario', async () => {
    const out = [];
    const m = createMailer({ env: { MAIL_DRY_RUN: '1' }, logger: { log: (x) => out.push(x), error: (x) => out.push(x), warn: (x) => out.push(x) } });
    await m.send({ to: 'camila@correo.cl', subject: 'Confirma tu correo · WS Style', text: 'x' });
    assert.equal(m.outbox[0].to, 'camila@correo.cl', 'el outbox de pruebas sí guarda el destinatario');
    assert.ok(out.some((l) => l.includes('ca***@correo.cl')));
    assert.ok(!out.some((l) => l.includes('camila@correo.cl')));
  });

  test('SPEC-72: el limitador de reenvío suelta la memoria del usuario cuando vence su ventana', () => {
    const clock = { now: 0 };
    const lim = createResendLimiter({ gapMs: MIN, max: 5, windowMs: HOUR }, () => clock.now);
    lim.hit('a');
    assert.equal(lim.blocked('a'), true);
    assert.equal(lim.size(), 1);
    clock.now += HOUR + 1;
    assert.equal(lim.blocked('a'), false);
    assert.equal(lim.size(), 0);
  });

  test('AC-04 /api/health dice mailerSandbox sin exponer el remitente', async () => {
    const cases = [
      [{ RESEND_API_KEY: 're_fake_123' }, true],
      [{ RESEND_API_KEY: 're_fake_123', MAIL_FROM: 'WS Style <onboarding@resend.dev>' }, true],
      [{ RESEND_API_KEY: 're_fake_123', MAIL_FROM: 'WS Style <reservas@ricorp.cl>' }, false],
      [{ SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025', MAIL_FROM: 'WS Style <onboarding@resend.dev>' }, false],
      [{ MAIL_DRY_RUN: '1', RESEND_API_KEY: 're_fake_123' }, false],
    ];
    for (const [env, expected] of cases) {
      await boot({ mailer: createMailer({ env, logger: silent }) });
      const r = await api(ctx.base, 'GET', '/api/health');
      assert.equal(r.status, 200);
      assert.equal(r.json.mailerSandbox, expected, JSON.stringify(env));
      const body = JSON.stringify(r.json);
      for (const secret of ['resend.dev', 'ricorp.cl', 'onboarding', 'reservas', 're_fake_123']) assert.ok(!body.includes(secret), `${secret} no sale en /api/health`);
    }
  });

  test('AC-05 createMailer avisa al arrancar con el remitente de prueba de Resend (una vez)', () => {
    const warns = [];
    const log = { log() {}, error() {}, warn: (m) => warns.push(m) };
    const m = createMailer({ env: { RESEND_API_KEY: 're_fake_123', MAIL_FROM: 'WS Style <onboarding@resend.dev>' }, logger: log });
    assert.equal(m.sandbox, true);
    assert.equal(warns.length, 1);
    assert.match(warns[0], /MAIL_FROM usa el remitente de prueba de Resend/);
    assert.ok(!warns[0].includes('re_fake_123'));
    warns.length = 0;
    const ok = createMailer({ env: { RESEND_API_KEY: 're_fake_123', MAIL_FROM: 'WS Style <reservas@ricorp.cl>' }, logger: log });
    assert.equal(ok.sandbox, false);
    assert.equal(warns.length, 0);
    createMailer({ env: { MAIL_DRY_RUN: '1' }, logger: log });
    createMailer({ env: { SMTP_HOST: '127.0.0.1' }, logger: log });
    assert.equal(warns.length, 0, 'dry-run y smtp-local no avisan (CB-11)');
  });

  test('AC-06 email-status de una cuenta solo con Google → exists sin contraseña', async () => {
    await boot();
    await User.create({ email: 'diego@gmail.com', name: 'Diego', roles: ['client'], emailVerified: true, identities: [{ provider: 'google', providerUserId: 'g-123' }] });
    const r = await post('/api/auth/email-status', { email: 'Diego@Gmail.com' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { exists: true, hasPassword: false });
  });
});
