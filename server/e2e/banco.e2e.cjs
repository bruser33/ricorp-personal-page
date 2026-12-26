// e2e SPEC-75 (AC-09): overview público → post completo con bloque bloqueado → registro → pago simulado vía webhook
// firmado → post de suscriptor (repo + video) → admin CRUD de posts → cancelación.
// Requiere: API en :4000 con los dobles (ver fake-edges.mjs y BANCO_ENV de banco-fakes.js) y SUPERADMIN_EMAIL/PASSWORD
// = ADMIN_EMAIL/ADMIN_PASS de abajo, front en :5173, edges en :4010.
// Uso: PW=<ruta a playwright-core> SHOTS=<carpeta> node e2e/banco.e2e.cjs
const crypto = require('node:crypto');
const { chromium } = require(process.env.PW);
const FRONT = process.env.FRONT || 'http://localhost:5173';
const API = process.env.API || 'http://localhost:4000';
const EDGES = process.env.EDGES || 'http://127.0.0.1:4010';
const SECRET = process.env.BANCO_MP_WEBHOOK_SECRET || 'whsec-banco-prueba-no-mostrar';
const SHOTS = process.env.SHOTS;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin-e2e@ricorp.test';
const ADMIN_PASS = process.env.ADMIN_PASS || 'Admin-e2e-123';
const FULL_VIDEO = 'https://youtu.be/AbCdEf12345';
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
/* Scroll instantáneo por offsetTop (los rects mienten mientras corren los reveals) y espera a que se asiente. */
async function scrollTo(page, sel) {
  await page.evaluate((s) => {
    let n = document.querySelector(s), y = 0;
    while (n) { y += n.offsetTop; n = n.offsetParent; }
    window.scrollTo({ top: Math.max(0, y - 110), behavior: 'instant' });
  }, sel);
  await page.waitForTimeout(2200);
}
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

  // AC-01: sin slider en el inicio; el banco se llega por el menú
  await p.goto(`${FRONT}/`);
  await p.waitForSelector('.site-ready', { state: 'attached', timeout: 30000 });
  ok('AC-01 sin slider del banco en el inicio', (await p.$('#banco-slider')) === null && !(await p.content()).includes('Hambai POS'));
  ok('AC-01 link Banco en el menú', (await p.getAttribute('header a[href="/banco"]', 'href')) === '/banco');

  // AC-02: overview estilo Medium, público
  await p.goto(`${FRONT}/banco`);
  await p.waitForSelector('.bk-feed__item', { timeout: 20000 });
  await p.waitForSelector('text=Crear cuenta o iniciar sesión', { timeout: 20000 });
  const item = await p.textContent('.bk-feed__item');
  ok('AC-02 overview: título, subtítulo, autor, lectura', /Hambai POS/.test(item) && /Pedro Rico/.test(item) && /min de lectura/.test(item) && /Ionic \+ PHP/.test(item), item.slice(0, 200));
  ok('AC-02 extracto con fade', (await p.$eval('.bk-feed__excerpt', (e) => getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage)).includes('gradient'));
  ok('AC-02 sin repo ni video completo en el HTML', !/github\.com|bruser33\/hambai|AbCdEf12345/.test(await p.content()));
  await p.waitForTimeout(900);
  await shot(p, '01-overview-publico');

  // AC-10: post completo público + bloque bloqueado
  await p.click('.bk-feed__link');
  await p.waitForURL(`${FRONT}/banco/hambai-pos`);
  await p.waitForSelector('.bk-prose h2', { timeout: 15000 });
  const prose = await p.textContent('.bk-prose');
  ok('AC-10 post completo para todos', prose.includes('así se ve hoy') && prose.includes('Inversión de dependencias') && prose.includes('Decisiones (ADR)'));
  ok('AC-10 diagrama de capas', (await p.$('.bk-prose svg.bk-diagram')) !== null);
  ok('AC-10 reel público', (await p.getAttribute('video.bk-reel', 'src')) === '/banco/videos/hambai-pos-reel.mp4');
  ok('AC-10 demo pública', (await p.getAttribute('a:has-text("Abrir demo en vivo")', 'href')) === '/banco/hambai-pos/demo/');
  ok('AC-10 bloque bloqueado', await p.isVisible('text=Suscríbete y forma parte de mi comunidad para ver el código en GitHub y el video completo explicando cada funcionalidad'));
  ok('AC-10 sin repo/video en el HTML público', !/github\.com\/bruser33|youtube/.test(await p.content()));
  const reelOk = await fetch(`${FRONT}/banco/videos/hambai-pos-reel.mp4`, { method: 'HEAD' }).then((r) => r.ok);
  ok('AC-10 el reel existe', reelOk);
  await p.waitForTimeout(1200);
  await shot(p, '02-post-publico-arriba');
  await scrollTo(p, '.bk-showcase');
  await shot(p, '02b-post-reel-demo');
  await scrollTo(p, '.bk-prose figure:has(svg)');
  await shot(p, '02c-post-arquitectura');
  await scrollTo(p, '.bk-locked');
  await shot(p, '03-post-bloque-bloqueado');

  // AC-03: registro con la audiencia ricorp
  await p.goto(`${FRONT}/banco`);
  await p.click('text=Crear cuenta o iniciar sesión');
  await p.waitForSelector('.bk-auth__card');
  await shot(p, '04-login');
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
  await shot(p, '05-sin-pago');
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

  // AC-06: post de suscriptor (vuelta desde el pago): repo + video completo «próximamente»
  await p.goto(`${FRONT}/banco/?suscripcion=vuelta`);
  await p.waitForSelector('text=Suscripción activa', { timeout: 20000 });
  await shot(p, '06-overview-suscriptor');
  await p.goto(`${FRONT}/banco/hambai-pos`);
  await p.waitForSelector('a:has-text("Abrir repositorio")', { timeout: 20000 });
  ok('AC-06 abrir repositorio', (await p.getAttribute('a:has-text("Abrir repositorio")', 'href')) === 'https://github.com/bruser33/hambai-pos');
  ok('AC-06 video completo próximamente', await p.isVisible('text=Video completo próximamente'));
  ok('AC-06 sin bloque bloqueado', !(await p.isVisible('.bk-locked')));

  // AC-11: admin (superadmin) edita el post: pega el video completo y crea un borrador
  const actx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'es-CL' });
  await actx.addInitScript(() => localStorage.setItem('ricorp-lang', 'esp'));
  const a = await actx.newPage();
  a.on('pageerror', (e) => errs.push('admin: ' + e.message));
  await a.goto(`${FRONT}/banco/ingresar`);
  await a.waitForSelector('.bk-auth__card');
  await a.fill('input[type=email]', ADMIN_EMAIL);
  await a.fill('input[type=password]', ADMIN_PASS);
  await a.click('.bk-form button[type=submit]');
  await a.waitForURL(`${FRONT}/banco`);
  await a.goto(`${FRONT}/banco/admin`);
  await a.waitForSelector('.bk-admin__post', { timeout: 20000 });
  ok('AC-11 admin lista posts', (await a.textContent('.bk-admin__list')).includes('Hambai POS'));
  await shot(a, '08-admin-posts');
  await a.click('.bk-admin__post:has-text("Hambai POS") >> text=Editar');
  await a.waitForSelector('.bk-postform');
  await a.fill('input[placeholder="https://youtu.be/…"]', FULL_VIDEO);
  await a.click('button:has-text("Vista previa")');
  await a.waitForSelector('.bk-prose--preview h2', { timeout: 10000 });
  await a.evaluate(() => window.scrollTo({ top: 0 }));
  await shot(a, '09-admin-editar');
  await a.click('.bk-postform button[type=submit]');
  await a.waitForSelector('.bk-admin__post', { timeout: 10000 });
  ok('AC-11 video completo guardado', (await a.textContent('.bk-admin__list')).includes('video completo ✓'));
  await a.click('button:has-text("Nuevo post")');
  await a.fill('.bk-postform input >> nth=0', 'Medical Courrier');
  await a.fill('input[placeholder="hambai-pos"]', `medical-courrier-${Date.now()}`);
  await a.fill('textarea.bk-mono', 'Logística para clínicas.\n\n## Para quién es');
  await a.click('.bk-postform button[type=submit]');
  await a.waitForSelector('.bk-admin__post:has-text("Medical Courrier")', { timeout: 10000 });
  ok('AC-11 crea borrador', (await a.textContent('.bk-admin__post:has-text("Medical Courrier")')).includes('Borrador'));
  const pub = await fetch(`${API}/api/banco/posts`).then((r) => r.json());
  ok('AC-11 el borrador no es público', !pub.posts.some((x) => x.title === 'Medical Courrier'));
  const borrar = a.locator('.bk-admin__post:has-text("Medical Courrier") >> text=Borrar');
  a.once('dialog', (d) => d.accept());
  await borrar.click();
  await a.waitForTimeout(800);
  ok('AC-11 borra', !(await a.textContent('.bk-admin__list')).includes('Medical Courrier'));

  // El suscriptor ve el video ya pegado (embed de YouTube); el público sigue sin verlo
  await p.reload();
  await p.waitForSelector('iframe[title="Video completo del proyecto"]', { timeout: 15000 });
  ok('AC-06 embed del video completo', (await p.getAttribute('iframe[title="Video completo del proyecto"]', 'src')).includes('youtube-nocookie.com/embed/AbCdEf12345'));
  await scrollTo(p, '.bk-exclusive');
  await shot(p, '07-post-suscriptor-repo-video');
  const publico = await fetch(`${API}/api/banco/posts/hambai-pos`).then((r) => r.text());
  ok('AC-06 el video completo nunca en la respuesta pública', !publico.includes('AbCdEf12345') && !publico.includes('bruser33/hambai-pos'));
  // limpieza: deja el post sin video (el seed real no lo trae)
  await a.goto(`${FRONT}/banco/admin`);
  await a.waitForSelector('.bk-admin__post');
  await a.click('.bk-admin__post:has-text("Hambai POS") >> text=Editar');
  await a.fill('input[placeholder="https://youtu.be/…"]', '');
  await a.click('.bk-postform button[type=submit]');
  await a.waitForSelector('.bk-admin__post');
  await actx.close();

  // AC-07: cancelled → sin acceso y sin colaboración
  await setStatus(pre.id, 'cancelled');
  const w3 = await webhook(pre.id);
  ok('AC-07 cancelled → inactive', w3.body.status === 'inactive', JSON.stringify(w3));
  const s2 = await state();
  ok('AC-07 invitación anulada', !(s2.invitations['bruser33/hambai-pos'] || []).some((i) => i.invitee.login === 'socia-demo'));
  await p.goto(`${FRONT}/banco/hambai-pos`);
  await p.waitForSelector('text=pausada o cancelada', { timeout: 15000 });
  ok('AC-07 vuelve el bloque bloqueado', (await p.isVisible('.bk-locked')) && !(await p.content()).includes('github.com/bruser33'));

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
