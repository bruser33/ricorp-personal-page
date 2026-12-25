// e2e SPEC-75 (AC-09): visitante → registro/login → pago simulado vía webhook firmado → banco desbloqueado → cancelación.
// Requiere: API en :4000 con los dobles (ver fake-edges.mjs y BANCO_ENV de banco-fakes.js), front en :5173, edges en :4010.
// Uso: PW=<ruta a playwright-core> SHOTS=<carpeta> node test/e2e/banco.e2e.cjs
const crypto = require('node:crypto');
const { chromium } = require(process.env.PW);
const FRONT = process.env.FRONT || 'http://localhost:5173';
const API = process.env.API || 'http://localhost:4000';
const EDGES = process.env.EDGES || 'http://127.0.0.1:4010';
const SECRET = process.env.BANCO_MP_WEBHOOK_SECRET || 'whsec-banco-prueba-no-mostrar';
const SHOTS = process.env.SHOTS;
const results = [];
const ok = (n, c, d = '') => results.push([n, !!c, d]);

async function webhook(id) {
  const ts = Date.now();
  const requestId = crypto.randomUUID();
  const v1 = crypto.createHmac('sha256', SECRET).update(`id:${id};request-id:${requestId};ts:${ts};`).digest('hex');
  const r = await fetch(`${API}/api/banco/webhook?data.id=${id}&type=subscription_preapproval`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId },
    body: JSON.stringify({ type: 'subscription_preapproval', data: { id } }),
  });
  return { status: r.status, body: await r.json() };
}
const setStatus = (id, status) => fetch(`${EDGES}/control/status`, { method: 'POST', body: JSON.stringify({ id, status }) });
const state = () => fetch(`${EDGES}/control/state`).then((r) => r.json());
const shot = (p, name) => (SHOTS ? p.screenshot({ path: `${SHOTS}/${name}.png` }) : null);

(async () => {
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'es-CL' });
  await ctx.addInitScript(() => localStorage.setItem('ricorp-lang', 'esp'));
  /* El checkout de Mercado Pago se simula: solo importa que el front redirija ahí. */
  await ctx.route('https://www.mercadopago.cl/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Checkout simulado de Mercado Pago</h1>' }));
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));

  // AC-01: slider en el inicio
  await p.goto(`${FRONT}/`);
  await p.waitForSelector('.site-ready #banco-slider', { state: 'attached', timeout: 30000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => window.scrollTo({ top: document.getElementById('banco-slider').offsetTop - 80, behavior: 'instant' }));
  await p.waitForTimeout(1500);
  ok('AC-01 slider con Hambai POS', (await p.textContent('#banco-slider')).includes('Hambai POS'));
  await p.waitForSelector('.bk-slider__cta.visible', { timeout: 10000 }).catch(() => {});
  ok('AC-01 CTA', await p.isVisible('text=Suscríbete y forma parte de mi comunidad'));
  await shot(p, '01-inicio-slider');

  // AC-02: /banco sin sesión
  await p.goto(`${FRONT}/banco`);
  await p.waitForSelector('text=Crear cuenta o iniciar sesión', { timeout: 20000 });
  const html = await p.content();
  ok('AC-02 demo abierta', (await p.getAttribute('.bk-card a.bk-btn--ghost', 'href')) === '/banco/hambai-pos/');
  ok('AC-02 candado', await p.isDisabled('.bk-btn--locked'));
  ok('AC-02 sin repos en el HTML', !/github\.com|bruser33\/hambai/.test(html));
  await shot(p, '02-banco-publico');

  // AC-03: registro con la audiencia ricorp
  await p.click('text=Crear cuenta o iniciar sesión');
  await p.waitForSelector('.bk-auth__card');
  await shot(p, '03-login');
  await p.click('role=tab[name="Crear cuenta"]');
  await p.click('.bk-form button[type=submit]');
  ok('AC-03 error claro', await p.isVisible('text=Escribe tu nombre.'));
  const email = `socio${Date.now()}@ricorp.test`;
  await p.fill('input[autocomplete=name]', 'Socia Demo');
  await p.fill('input[type=email]', email);
  await p.fill('input[type=password]', 'Clave-segura-123');
  await p.click('.bk-form button[type=submit]');
  await p.waitForURL(`${FRONT}/banco`);
  await p.waitForSelector('text=Suscribirme con Mercado Pago', { timeout: 15000 });
  const me = await p.evaluate((api) => fetch(api + '/api/auth/me', { credentials: 'include' }).then((r) => r.json()), API);
  ok('AC-03 audiencia ricorp', JSON.stringify(me.user.audiences) === '["ricorp"]', JSON.stringify(me.user));

  // AC-04: con sesión sin pago
  const st402 = await p.evaluate((api) => fetch(api + '/api/banco/projects', { credentials: 'include' }).then((r) => r.status), API);
  ok('AC-04 repos 402', st402 === 402, String(st402));
  await shot(p, '04-sin-pago');
  await p.fill('input[placeholder=octocat]', 'socia-demo');
  await p.click('text=Suscribirme con Mercado Pago');
  await p.waitForURL(/mercadopago\.cl\/subscriptions\/checkout/);
  ok('AC-04 redirige a Mercado Pago', true);

  // AC-05: webhook authorized (firma válida) → activo + invitación GitHub; firma inválida → 401
  const s0 = await state();
  const pre = s0.preapprovals.at(-1);
  const puts = (st) => st.githubCalls.filter((c) => c === 'PUT /repos/bruser33/hambai-pos/collaborators/socia-demo').length;
  await setStatus(pre.id, 'authorized');
  const bad = await fetch(`${API}/api/banco/webhook?data.id=${pre.id}&type=subscription_preapproval`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-signature': `ts=${Date.now()},v1=${'0'.repeat(64)}`, 'x-request-id': 'x' }, body: '{}' });
  ok('AC-05 firma inválida 401', bad.status === 401, String(bad.status));
  const w = await webhook(pre.id);
  ok('AC-05 authorized → active', w.status === 200 && w.body.status === 'active', JSON.stringify(w));
  const w2 = await webhook(pre.id);
  ok('AC-05 repetido no duplica', w2.body.changed === false, JSON.stringify(w2));
  const s1 = await state();
  ok('AC-05 invitación GitHub (pull)', (s1.invitations['bruser33/hambai-pos'] || []).some((i) => i.invitee.login === 'socia-demo' && i.permissions === 'pull'), JSON.stringify(s1.invitations));
  ok('AC-05 una sola invitación', puts(s1) - puts(s0) === 1, s1.githubCalls.join('|'));

  // AC-06: banco desbloqueado (vuelta desde Mercado Pago)
  await p.goto(`${FRONT}/banco/?suscripcion=vuelta`);
  await p.waitForSelector('text=Tu banco de proyectos', { timeout: 20000 });
  ok('AC-06 abrir repositorio', (await p.getAttribute('a:has-text("Abrir repositorio")', 'href')) === 'https://github.com/bruser33/hambai-pos');
  ok('AC-06 demo', (await p.getAttribute('.bk-unlocked a:has-text("Demo en vivo")', 'href')) === '/banco/hambai-pos/');
  ok('AC-06 vista tipo trayectoria', await p.isVisible('.news-featured'));
  await p.waitForTimeout(800);
  await shot(p, '05-banco-desbloqueado');
  await p.click('.news-featured');
  await p.waitForSelector('text=¿Para quién es?', { timeout: 10000 });
  await p.waitForTimeout(1200);
  ok('AC-06 post con historia y personas', (await p.textContent('body')).includes('así se ve hoy') && (await p.textContent('body')).includes('Jefe/a de tienda'));
  await shot(p, '06-post-hambai');
  await p.keyboard.press('Escape');

  // AC-07: cancelled → sin acceso y sin colaboración
  await setStatus(pre.id, 'cancelled');
  const w3 = await webhook(pre.id);
  ok('AC-07 cancelled → inactive', w3.body.status === 'inactive', JSON.stringify(w3));
  const s2 = await state();
  ok('AC-07 invitación anulada', !(s2.invitations['bruser33/hambai-pos'] || []).some((i) => i.invitee.login === 'socia-demo'));
  await p.goto(`${FRONT}/banco`);
  await p.waitForSelector('text=pausada o cancelada', { timeout: 15000 });
  ok('AC-07 vuelve el candado', !(await p.content()).includes('github.com/bruser33'));

  ok('sin errores JS', errs.length === 0, errs.join('|'));
  await b.close();
  let fail = 0;
  for (const [n, c, d] of results) {
    console.log(`${c ? 'OK  ' : 'FAIL'} ${n}${c ? '' : '  ' + d}`);
    if (!c) fail++;
  }
  console.log(`${results.length - fail}/${results.length}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
