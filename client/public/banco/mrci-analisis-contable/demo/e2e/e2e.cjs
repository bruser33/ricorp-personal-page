// Gate e2e SPEC-79 (MRCI Análisis). Uso: PW=<ruta playwright> node e2e.cjs <url base>
// Sirve client/public con cualquier server estático. Comprueba comportamiento real (cálculos, estado, layout).
const { chromium } = require(process.env.PW || '/Users/pedrorico/.npm/_npx/3d55143a3497ce4a/node_modules/playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8790/banco/mrci-analisis-contable/demo/';
const results = []; const ok = (n, c, d = '') => { results.push([n, !!c, d]); };
const money = (s) => { const t = String(s).trim(); if (t === '—') return 0; const neg = /^[−-]/.test(t); const n = Number(t.replace(/[^\d]/g, '')); return neg ? -n : n; };

(async () => {
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-CL' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const noScrollX = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const loginSeller = async () => { await p.click('#demo-seller'); await p.waitForSelector('#seller:not([hidden])'); };
  const loginAdmin = async () => { await p.click('#demo-admin'); await p.waitForSelector('#admin:not([hidden])'); };
  const logoutSeller = async () => { await p.click('#s-logout'); await p.waitForSelector('#login:not([hidden])'); };
  const logoutAdmin = async () => { await p.click('#a-logout'); await p.waitForSelector('#login:not([hidden])'); };
  const nav = async (sec) => { await p.click(`.nav[data-sec=${sec}] >> visible=true`); await p.waitForSelector(`#sec-${sec}:not([hidden])`); };
  const pick = async (id) => { await p.click('#pick-contact'); await p.waitForSelector('#contact-dlg[open]'); await p.click(`.ct[data-id=${id}]`); };
  const fillForm = async (emp, sal, level) => { await p.fill('#f-emp', emp); await p.fill('#f-sal', sal); await p.click(`#f-risk [data-level="${level}"]`); };
  const generate = async () => { await p.click('#generate'); await p.waitForSelector('#confirm-dlg[open]'); };
  const rows = () => p.$$eval('#cmp-table tbody tr', (trs) => trs.map((tr) => ({ key: tr.dataset.key, v: [...tr.querySelectorAll('td')].map((td) => Number(td.dataset.v)) })));

  await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload();

  // AC-01
  await p.click('#login-form button[type=submit]');
  ok('AC-01 error con campos vacíos', await p.isVisible('#login-err'));
  await loginSeller();
  ok('AC-01 vendedor entra a la app', await p.isVisible('#an-form'));

  // AC-02 sin contacto
  await p.click('#generate');
  ok('AC-02 sin contacto', /Debe seleccionar un contacto/.test(await p.textContent('#form-err')) && !(await p.isVisible('#confirm-dlg')));

  // AC-03 buscar y contacto inválido
  await p.click('#pick-contact'); await p.waitForSelector('#contact-dlg[open]');
  await p.fill('#ct-q', 'andes');
  const comp = await p.$$eval('.ct small', (e) => e.map((x) => x.textContent));
  ok('AC-03 filtro "andes"', comp.length === 2 && comp.every((c) => /andes/i.test(c)), comp.join('|'));
  await p.fill('#ct-q', '');
  const before = await p.$$eval('.ct', (e) => e.length);
  await p.click('#ct-new summary'); await p.fill('#ct-name', 'Prueba'); await p.fill('#ct-company', 'Empresa X'); await p.fill('#ct-email', 'no-es-correo');
  await p.click('#ct-form button');
  ok('AC-03 correo inválido no crea contacto', (await p.isVisible('#ct-err')) && (await p.$$eval('.ct', (e) => e.length)) === before);
  await p.click('#ct-list .ct[data-id=c1]');

  // AC-02 remuneración bajo el mínimo
  await fillForm('25', '400000', 3); await p.click('#generate');
  ok('AC-02 bajo el ingreso mínimo', (await p.isVisible('#e-sal')) && !(await p.isVisible('#confirm-dlg')));

  // AC-04/06/07 análisis completo
  await fillForm('25', '850000', 3);
  await p.check('#f-results', { force: true }); await p.fill('#f-sales', '1800000000'); await p.fill('#f-margin', '9');
  ok('AC-04 estimación en vivo', (await p.textContent('#live-saving')) === '$594.500', await p.textContent('#live-saving'));
  await generate();
  ok('AC-06 comisión = 12 % del honorario', (await p.textContent('#cf-amount')) === '$37.500' && /312\.500/.test(await p.textContent('#cf-detail')), await p.textContent('#cf-amount'));
  await p.click('#cf-ok'); await p.waitForSelector('#report:not([hidden])');
  const r = await rows();
  const sum = (i) => r.reduce((s, x) => s + x.v[i], 0);
  const tNow = money(await p.textContent('#t-now')), tM = money(await p.textContent('#t-mrci')), tS = money(await p.textContent('#t-save')), tA = money(await p.textContent('#t-annual'));
  ok('AC-04 totales = suma de filas', sum(0) === tNow && sum(1) === tM && r.every((x) => x.v[2] === x.v[0] - x.v[1]), `${sum(0)} ${tNow} ${sum(1)} ${tM}`);
  ok('AC-04 ahorro mensual y anual', tS === tNow - tM && tA === tS * 12 && tNow === 23336375, `${tNow} ${tM} ${tS} ${tA}`);
  ok('AC-04 mutual baja un nivel de riesgo', (() => { const m = r.find((x) => x.key === 'mutual'); return m.v[0] === 486625 && m.v[1] === 342125; })(), JSON.stringify(r.find((x) => x.key === 'mutual')));
  const netNow = await p.textContent('#net-now'), netM = await p.textContent('#net-mrci');
  ok('AC-05 líquido igual y correcto', netNow === netM && netNow === '$688.160', `${netNow} ${netM}`);
  const eb = await p.$$eval('#res-table .tot td', (t) => t.map((x) => Number(x.dataset.v)));
  ok('AC-07 EBITDA con MRCI = EBITDA + ahorro anual', eb[0] === 162000000 && eb[1] - eb[0] === tA, eb.join(' '));
  ok('AC-12 informe sin scroll-x a 390', await noScrollX());
  ok('AC-06 aviso de envío', /AN-0013.*ana\.quispe@losandes\.cl/.test(await p.textContent('#r-sent')));
  await p.click('#r-back'); await p.waitForSelector('#v-list:not([hidden])');
  ok('AC-06 en Mis análisis', /AN-0013/.test(await p.textContent('#my-list li:first-child')));
  await p.click('.s-tab[data-view=outbox]');
  ok('AC-06 en bandeja de salida', (await p.textContent('#mail-list .m-to')) === 'ana.quispe@losandes.cl');

  // AC-08 tope imponible
  await p.click('.s-tab[data-view=new]'); await pick('c6'); await p.uncheck('#f-results', { force: true });
  await fillForm('3', '4000000', 2); await generate(); await p.click('#cf-ok'); await p.waitForSelector('#report:not([hidden])');
  const r8 = await rows();
  ok('AC-08 usa el tope imponible', (await p.textContent('#net-now')) === '$3.174.176' && r8.find((x) => x.key === 'sis').v[0] === Math.round(Math.round(89.9 * 39800) * 3 * 0.0154), await p.textContent('#net-now'));
  await p.click('#r-back');
  ok('AC-12 app vendedor sin scroll-x a 390', await noScrollX());
  await logoutSeller();

  // AC-11 / AC-09 admin
  await loginAdmin();
  ok('AC-12 panel sin scroll-x a 390', await noScrollX());
  const comm0 = money(await p.textContent('#k-comm'));
  await nav('analyses');
  ok('AC-08 tablero/listado con todos los análisis', (await p.$$eval('#an-table tbody tr', (t) => t.length)) === 14);
  await p.selectOption('.st-sel[data-id="AN-0013"]', 'won');
  await nav('dash');
  ok('AC-11 ganado suma comisión por pagar', money(await p.textContent('#k-comm')) - comm0 === 37500, `${comm0} → ${await p.textContent('#k-comm')}`);
  await nav('constants'); await p.fill('#k-honorarioMrci', '20.000'); await p.click('#const-save');
  ok('AC-09 constantes guardadas', /Constantes guardadas/.test(await p.textContent('#toast')));
  await nav('constants'); await p.fill('#k-uf', '10'); await p.click('#const-save');
  ok('AC-09 valida rangos', /Revisa/.test(await p.textContent('#toast')));
  await logoutAdmin();

  await loginSeller(); await pick('c2'); await fillForm('25', '850000', 3); await generate(); await p.click('#cf-ok'); await p.waitForSelector('#report:not([hidden])');
  const feeNew = (await rows()).find((x) => x.key === 'fee').v[1];
  await p.click('#r-back'); await p.click('#my-list [data-open="AN-0013"]'); await p.waitForSelector('#report:not([hidden])');
  const feeOld = (await rows()).find((x) => x.key === 'fee').v[1];
  ok('AC-09 nuevo usa la constante nueva, el guardado no cambia', feeNew === 500000 && feeOld === 312500, `${feeNew} ${feeOld}`);
  await p.click('#r-back'); await logoutSeller();

  // AC-10 desactivar vendedor
  await loginAdmin(); await nav('sellers'); await p.uncheck('[data-active=s1]', { force: true }); await logoutAdmin();
  await p.click('#demo-seller');
  ok('AC-10 vendedor inactivo no entra', (await p.isVisible('#login-err')) && /desactivada/.test(await p.textContent('#login-err')) && !(await p.isVisible('#seller')));

  // AC-12 escritorio
  await p.setViewportSize({ width: 1280, height: 800 });
  await loginAdmin();
  const side = await p.evaluate(() => { const s = document.querySelector('.side').getBoundingClientRect(); const m = document.querySelector('.a-main').getBoundingClientRect(); return { sw: s.width, sh: s.height, ml: m.left }; });
  ok('AC-12 menú lateral a 1280', side.sw >= 200 && side.sh >= 700 && side.ml >= side.sw - 1 && await p.isVisible('.side-nav'), JSON.stringify(side));
  ok('sin errores JS', errs.length === 0, errs.join('|'));

  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/e2e-admin.png` });
  await b.close();
  let fail = 0; for (const [n, c, d] of results) { console.log(`${c ? 'OK ' : 'FAIL'} ${n}${c ? '' : '  ' + d}`); if (!c) fail++; }
  console.log(`${results.length - fail}/${results.length}`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
