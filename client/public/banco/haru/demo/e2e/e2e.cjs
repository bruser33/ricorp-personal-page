// Gate e2e SPEC-81 (Haru). Uso: PW=<ruta playwright> node e2e.cjs [url base]
// Sirve client/public con:  python3 -m http.server 8776 --bind 127.0.0.1
const { chromium } = require(process.env.PW || '/Users/pedrorico/.npm/_npx/3d55143a3497ce4a/node_modules/playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8790/banco/haru/demo/';
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
const txt = (p, s) => p.textContent(s).then((t) => (t || '').replace(/\s+/g, ' ').trim());
const noScrollX = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function openService(p, id) { await p.click('[data-nav=home]'); await p.click('[data-tab=servicios]'); await p.click(`.svc[data-id=${id}]`); await p.waitForSelector('.profile-card'); }
async function pickFutureDate(p) { const dates = await p.$$('.date:not([disabled])'); await dates[dates.length > 1 ? 1 : 0].click(); }

(async () => {
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const errs = [];
  try {

  // ===================== 390 px: app móvil =====================
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-CL' });
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload();

  // AC-01 login
  await p.click('[data-go=login]'); await p.click('#login-form button[type=submit]');
  ok('AC-01 error con campos vacíos', /Ingresa tu correo/.test(await txt(p, '#auth-err')));
  await p.fill('#f-email', 'camila@haru'); await p.fill('#f-pass', 'x'); await p.click('#login-form button[type=submit]');
  ok('AC-01 formato de correo incorrecto', /Formato de correo incorrecto/.test(await txt(p, '#auth-err')));
  await p.fill('#f-email', 'nadie@haru.cl'); await p.fill('#f-pass', 'demo2026'); await p.click('#login-form button[type=submit]');
  ok('AC-01 correo sin cuenta', /No encontramos una cuenta/.test(await txt(p, '#auth-err')));
  await p.click('[data-act=demo]'); await p.waitForSelector('#svc-list');
  ok('AC-01 entra al demo', /Hey Camila/.test(await txt(p, '.home-head')));

  // AC-02 radio de atención + distancia
  const titles = await p.$$eval('.svc-title', (e) => e.map((x) => x.textContent));
  ok('AC-02 oculta servicios fuera del radio (Héctor, Maipú)', !titles.includes('Gasfitería y arreglos') && titles.includes('Paseo y cuidado de perros'), titles.join('|'));
  ok('AC-02 no muestra mis propios servicios ni los pendientes', !titles.includes('Inglés conversacional') && !titles.includes('Poda de árboles en altura'));
  const kms = await p.$$eval('.svc .km', (e) => e.map((x) => parseFloat(x.textContent.replace(',', '.'))));
  ok('AC-02 ordena por cercanía', kms.every((k, i) => i === 0 || k >= kms[i - 1]), kms.join(','));
  await p.click('[data-cat=salud]');
  const cats = await p.$$eval('.svc-cat', (e) => e.map((x) => x.textContent.trim()));
  ok('AC-03 filtra por categoría Salud', cats.length === 2 && cats.every((c) => c === 'Salud'), cats.join('|'));
  await p.click('[data-cat=todas]'); await p.fill('#q', 'barba');
  ok('AC-03 busca por texto', (await p.$$eval('.svc-title', (e) => e.map((x) => x.textContent))).join() === 'Barbería a domicilio');
  await p.fill('#q', 'zzzz'); ok('AC-03 estado vacío', await p.isVisible('.empty'));
  await p.fill('#q', ''); await p.selectOption('#sort', 'rating');
  ok('AC-03 orden por calificación', (await txt(p, '.svc-title')) === 'Acompañamiento a citas médicas');

  // AC-04 disponibilidad: Sergio atiende hasta las 20:00
  await openService(p, 's-sergio'); await p.click('[data-mode=hire]'); await pickFutureDate(p);
  await p.selectOption('#h-hour', '19'); await p.click('#hire-form button[type=submit]');
  ok('AC-04 rechaza fuera del horario del prestador', /no atiende en ese horario/.test(await txt(p, '#h-err')));
  await p.click('.sheet-head [data-act=close-sheet]'); await p.click('.gallery [data-act=back]');

  // AC-05 negociación: mínimo 50 %, acepta desde 80 %, contraoferta al medio
  await openService(p, 's-isabella'); await p.click('[data-mode=negotiate]'); await pickFutureDate(p); await p.selectOption('#h-hour', '10');
  await p.fill('#h-rate', '4000'); await p.click('#hire-form button[type=submit]');
  ok('AC-05 oferta bajo el 50 % rechazada', /mínimo que puedes ofrecer es \$4\.500/.test(await txt(p, '#h-err')), await txt(p, '#h-err'));
  await p.fill('#h-rate', '8000');
  ok('AC-05 recalcula el nuevo total', (await txt(p, '#h-total')) === '$16.000');
  await p.click('#hire-form button[type=submit]'); await p.waitForSelector('#b-status');
  await p.waitForFunction(() => document.querySelector('#b-status')?.textContent.includes('Confirmado'), null, { timeout: 5000 }).catch(() => {});
  ok('AC-05 oferta ≥ 80 % aceptada por el prestador', (await txt(p, '#b-status')) === 'Confirmado');
  await p.click('[data-act=back]');
  await p.click('[data-mode=negotiate]'); await pickFutureDate(p); await p.selectOption('#h-hour', '15'); await p.fill('#h-rate', '5000'); await p.click('#hire-form button[type=submit]');
  await p.waitForFunction(() => document.querySelector('#b-status')?.textContent.includes('Contraoferta'), null, { timeout: 5000 }).catch(() => {});
  ok('AC-05 contraoferta al punto medio ($7.000)', /contraoferta \$7\.000/.test(await txt(p, '#b-actions')), await txt(p, '#b-actions'));
  await p.click('[data-a=accept-counter]');
  ok('AC-05 aceptar contraoferta fija el valor', (await txt(p, '#b-status')) === 'Confirmado' && (await txt(p, '#b-total')) === '$14.000');

  // AC-06 chat
  await p.fill('#chat-in', 'Nos vemos en la entrada'); await p.press('#chat-in', 'Enter');
  await p.waitForFunction(() => document.querySelectorAll('#chat .msg').length >= 2, null, { timeout: 4000 }).catch(() => {});
  ok('AC-06 chat envía y recibe respuesta', (await p.$$eval('#chat .msg', (e) => e.map((x) => x.textContent))).join('|').includes('Nos vemos en la entrada|¡Perfecto!'));

  // AC-07/08 cronómetro, tiempo extra y comisión reducida por insignias
  await p.click('[data-act=back]'); await p.click('.gallery [data-act=back]'); await p.click('[data-nav=activity]'); await p.click('.bk[data-id=b-isabella]');
  await p.click('[data-act=start-open]'); await p.click('[data-a=start]'); await p.waitForSelector('#ring-time');
  ok('AC-07 cronómetro corre', /^\d{2}:\d{2}:\d{2}$/.test(await txt(p, '#ring-time')));
  await p.click('[data-min="60"]'); await p.click('[data-min="60"]'); await p.click('[data-min="15"]'); await p.waitForTimeout(1100);
  ok('AC-07 muestra tiempo extra', (await txt(p, '#extra-time')).startsWith('+00:15'), await txt(p, '#extra-time'));
  await p.click('[data-act=finish-open]'); await p.click('[data-a=finish]'); await p.waitForSelector('#sum-total');
  ok('AC-07 extra en bloques de 15 min ($2.250)', (await txt(p, '#sum-extra')) === '$2.250');
  ok('AC-07 total = horas + extra ($20.250)', (await txt(p, '#sum-total')) === '$20.250');
  ok('AC-08 comisión 15 % con 3 insignias ($3.038)', (await txt(p, '#sum-commission')) === '−$3.038' && (await txt(p, '#sum-net')) === '$17.212', await txt(p, '#sum-commission'));
  ok('AC-12 390 px sin scroll horizontal (resumen)', await noScrollX(p));

  // AC-09 calificación obligatoria + insignia + pago
  await p.click('#pay-btn');
  ok('AC-09 exige calificación', /1 a 5 estrellas/.test(await txt(p, '#sum-err')));
  await p.click('[data-n="4"]'); await p.click('[data-b=puntual]'); await p.click('[data-p=cash]'); await p.click('#pay-btn');
  ok('AC-09 pago registrado y finalizado', (await txt(p, '#b-status')) === 'Finalizado');
  const isa = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('haru-demo-v1')); const b = s.bookings.find((x) => x.id === 'b-isabella'); const sv = s.services.find((x) => x.id === 's-isabella'); return { pay: b.payment, stars: b.review.stars, count: sv.ratingCount }; });
  ok('AC-09 guarda medio de pago y suma la reseña', isa.pay === 'cash' && isa.stars === 4 && isa.count === 88, JSON.stringify(isa));

  // AC-10 Asistir: postularse una sola vez
  await p.click('[data-act=back]'); await p.click('[data-nav=home]'); await p.click('[data-tab=asistir]');
  const before = await txt(p, '[data-applicants=r-3]');
  await p.click('[data-act=apply][data-id=r-3]');
  ok('AC-10 postularse suma aspirante y bloquea el botón', before === '0 aspirantes' && (await txt(p, '[data-applicants=r-3]')) === '1 aspirante' && (await p.isDisabled('[data-act=apply][data-id=r-3]')));

  // AC-11 crear servicio: validación y moderación
  await p.click('[data-tab=crear]'); await p.click('[data-go=create]'); await p.click('#create-form button[type=submit]');
  ok('AC-11 valida el formulario', (await p.$$('.f-err')).length >= 3);
  await p.fill('#c-title', 'Acompañamiento a exámenes'); await p.selectOption('#c-cat', 'salud');
  await p.fill('#c-desc', 'Te acompaño a tomarte exámenes y te ayudo con la espera y el regreso.'); await p.fill('#c-rate', '9000');
  ok('AC-11 muestra lo que recibes tras la comisión', /Por 2 horas recibes \$14\.400/.test(await txt(p, '#c-net')), await txt(p, '#c-net'));
  await p.click('[data-act=ph-open]'); await p.click('[data-act=ph-pick][data-src="img/p12.webp"]');
  await p.click('#create-form button[type=submit]'); await p.waitForSelector('#my-services');
  ok('AC-11 queda «En revisión»', /Acompañamiento a exámenes[^]*?En revisión/.test(await txt(p, '#my-services')));

  // AC-13 panel admin: moderar
  await p.click('[data-tab=servicios]'); await p.fill('#q', 'altura');
  ok('AC-13 pendiente no aparece en la app', (await p.$$('.svc')).length === 0);
  await p.click('[data-nav=profile]'); await p.click('[data-act=to-admin]'); await p.click('[data-adm=demo]');
  const paidBefore = await txt(p, '#k-count');
  ok('AC-14 KPIs cuentan solo servicios pagados', paidBefore === '11', paidBefore);
  await p.click('[data-view=moderacion]');
  await p.click('.mod[data-svc=s-poda] [data-adm=approve]');
  await p.click('.mod[data-svc=s-unas] [data-adm=reject]'); await p.selectOption('#r-reason', 'Fotos poco claras'); await p.click('#reject-form .ghost-red');
  const myNew = await p.evaluate(() => JSON.parse(localStorage.getItem('haru-demo-v1')).services.find((s) => s.title === 'Acompañamiento a exámenes').id);
  await p.click(`.mod[data-svc=${myNew}] [data-adm=approve]`);
  ok('AC-13 moderación vacía tras aprobar/rechazar', await p.isVisible('.empty.wide'));
  await p.click('[data-view=servicios]');
  ok('AC-13 rechazo queda registrado', /Manicure y uñas acrílicas.*Rechazado/.test(await txt(p, '#svc-table')));

  // AC-15 comisiones configurables
  await p.click('[data-view=comisiones]'); await p.fill('#s-base', '25'); await p.fill('#s-red', '30'); await p.click('#settings-form button');
  ok('AC-15 reducida no puede superar la base', /no puede superar/.test(await txt(p, '#s-err')));
  await p.fill('#s-red', '15'); await p.click('#settings-form button');
  ok('AC-15 guarda la comisión', await p.isVisible('#s-ok'));
  await p.click('[data-adm=to-app]');
  await p.click('[data-nav=home]'); await p.click('[data-tab=servicios]'); await p.fill('#q', 'altura');
  ok('AC-13 aprobado aparece en la app', (await txt(p, '.svc-title')) === 'Poda de árboles en altura');
  await p.click('[data-tab=crear]');
  ok('AC-13 mi servicio aprobado figura «Publicado»', /Acompañamiento a exámenes[^]*?Publicado/.test(await txt(p, '#my-services')));

  // AC-16 como prestadora: contraoferta inválida, aceptar y cobrar con la comisión nueva
  await p.click('[data-nav=activity]'); await p.click('.bk[data-id=b-benjamin]');
  await p.click('[data-act=counter-open]'); await p.fill('#c-rate', '3000'); await p.click('#counter-form button');
  ok('AC-16 contraoferta bajo el mínimo rechazada', /mínimo/.test(await txt(p, '#c-err')));
  await p.click('[data-a=accept]'); await p.click('[data-act=start-open]'); await p.click('[data-a=start]');
  await p.click('[data-min="60"]'); await p.click('[data-min="60"]'); await p.click('[data-min="60"]'); await p.click('[data-act=finish-open]'); await p.click('[data-a=finish]');
  ok('AC-16 tolerancia: sin extra al terminar justo', (await txt(p, '#sum-extra')) === '$0');
  ok('AC-15 nueva comisión 25 % aplicada ($6.750)', (await txt(p, '#sum-commission')) === '−$6.750' && (await txt(p, '#sum-net')) === '$20.250', await txt(p, '#sum-commission'));
  await p.click('#pay-btn');
  ok('AC-16 prestadora confirma el pago', (await txt(p, '#b-status')) === 'Finalizado');

  // notificaciones
  await p.click('[data-act=back]'); await p.click('[data-nav=notifications]');
  ok('AC-17 notificaciones de moderación y reseñas', /ya está publicado/.test(await txt(p, '#notif-list')));
  ok('AC-12 390 px sin scroll horizontal (avisos)', await noScrollX(p));
  await p.click('[data-nav=profile]'); await p.click('[data-act=to-admin]'); await p.click('[data-view=resumen]');
  ok('AC-14 KPIs se actualizan (12 pagados)', (await txt(p, '#k-count')) === '12', await txt(p, '#k-count') + ' ' + await p.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('haru-demo-v1')).bookings.map((b) => b.id + ':' + b.status))));
  ok('AC-12 390 px sin scroll horizontal (admin)', await noScrollX(p));

  // ===================== 1280 px: marco de teléfono + panel =====================
  const d = await (await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'es-CL' })).newPage(); d.on('pageerror', (e) => errs.push(e.message));
  await d.goto(BASE); await d.evaluate(() => localStorage.clear()); await d.reload(); await d.click('[data-act=demo]');
  const lay = await d.evaluate(() => { const dev = document.querySelector('.device').getBoundingClientRect(); const st = document.querySelector('.story').getBoundingClientRect(); return { devW: Math.round(dev.width), story: st.width > 0 && st.right <= dev.left }; });
  ok('AC-12 1280 px: app dentro del marco de teléfono junto al relato', lay.story && lay.devW > 300 && lay.devW < 420, JSON.stringify(lay));
  await d.click('.ms[data-mode=admin]'); await d.click('[data-adm=demo]');
  const adm = await d.evaluate(() => { const s = document.querySelector('.adm-side').getBoundingClientRect(); const m = document.querySelector('.adm-main').getBoundingClientRect(); return s.right <= m.left + 1 && m.width > 800; });
  ok('AC-12 1280 px: panel con barra lateral', adm);
  ok('AC-12 1280 px sin scroll horizontal', await noScrollX(d));

  } catch (e) { ok('flujo completo sin interrupciones', false, e.message.split('\n')[0]); }
  ok('sin errores JS', errs.length === 0, errs.join(' | '));
  await b.close();
  let fail = 0; for (const [n, c, dd] of results) { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}${c ? '' : '  → ' + dd}`); if (!c) fail++; }
  console.log(`${results.length - fail}/${results.length}`); process.exit(fail ? 1 : 0);
})();
