// Gate e2e SPEC-82 (Styluxe). Uso:
//   PW=<ruta a playwright> node e2e.cjs [url base]
// Sirve client/public con cualquier server estático (p. ej. python3 -m http.server 8777 --bind 127.0.0.1).
const { chromium } = require(process.env.PW || 'playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8777/banco/styluxe/demo/';
const KEY = 'styluxe-v1';
const results = [];
const ok = (n, c, d = '') => results.push([n, !!c, d]);
const clp = (n) => '$' + Math.round(n).toLocaleString('es-CL');

(async () => {
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-CL', reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const st = () => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  const view = () => p.getAttribute('#screen', 'data-view');
  const noScrollX = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const names = () => p.$$eval('#results .pc-name', (e) => e.map((x) => x.textContent.trim()));
  async function login(email) {
    const s = await st();
    if (s && s.session) {
      if (s.session.role === 'admin') await p.click('#logout');
      else { await p.click('.tb >> nth=3'); await p.click('#logout'); }
    }
    await p.click(`[data-email="${email}"]`);
    await p.waitForTimeout(100);
  }
  async function bookUntilSlots(proId, svcName) {
    await p.click('.tb >> nth=1'); await p.click('[data-act=set-cat][data-cat=""]'); await p.fill('#q', proId);
    await p.click(`.pro-card[data-id="${proId}"]`); await p.click('#btn-book');
    await p.click(`.opt:has-text("${svcName}")`); await p.click('#book-next');
  }
  async function pickFirstDay() {
    for (let i = 0; i < 3; i++) {
      const d = await p.$('.day:not([disabled])');
      if (d) { const date = await d.getAttribute('data-date'); await d.click(); return date; }
      await p.click('[data-act=month][data-d="1"]');
    }
    return null;
  }

  await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload();

  // AC-01 splash y acceso
  ok('AC-01 splash con «Comenzar»', (await p.textContent('#btn-start')).trim() === 'Comenzar' && await p.isVisible('.splash-icon'));
  await p.click('#btn-start');
  const auth = await p.evaluate(() => ({
    entrar: document.querySelector('#tab-in').textContent.trim(), reg: document.querySelector('#tab-up').textContent.trim(),
    bold: (document.querySelector('#remembered b') || {}).textContent, using: document.querySelector('#remembered').textContent,
    social: [...document.querySelectorAll('[data-act=social]')].map((x) => x.textContent.trim()),
    forgot: getComputedStyle(document.querySelector('#forgot')).color,
  }));
  ok('AC-01 Entrar/Registrarse, «Usando hello@styluxe.cl» en negrilla, Google y Facebook',
    auth.entrar === 'Entrar' && auth.reg === 'Registrarse' && auth.bold === 'hello@styluxe.cl' && /Usando/.test(auth.using) && auth.social.join() === 'Google,Facebook', JSON.stringify(auth));
  ok('AC-01 «¿Olvidaste tu contraseña?» en rojo claro', auth.forgot === 'rgb(232, 99, 107)', auth.forgot);

  // AC-02 correo → contraseña
  await p.click('#btn-email');
  ok('AC-02 vista «¿Cuál es tu correo electrónico?»', /¿Cuál es tu correo electrónico\?/.test(await p.textContent('.display')));
  await p.click('#btn-email-next'); const e1 = await p.isVisible('#email-err');
  await p.fill('#f-email', 'no-es-correo'); await p.click('#btn-email-next'); const e2 = /válido/.test(await p.textContent('#email-err'));
  await p.fill('#f-email', 'hello@styluxe.cl'); await p.click('#btn-email-next');
  await p.fill('#f-pass', 'otra'); await p.click('#btn-login'); const e3 = /incorrecta/.test(await p.textContent('#pass-err'));
  await p.fill('#f-pass', 'demo2026'); await p.click('#btn-login');
  ok('AC-02 valida correo y contraseña y entra', e1 && e2 && e3 && (await view()) === 'c-home', `${e1} ${e2} ${e3} ${await view()}`);

  // AC-03 inicio + categoría Uñas
  const cats = await p.$$eval('.cat b', (e) => e.map((x) => x.textContent));
  ok('AC-03 próxima cita y 3 categorías', await p.isVisible('#next-appt') && cats.length === 3, cats.join('|'));
  await p.click('#cat-nails');
  let s = await st();
  const expNails = s.pros.filter((x) => x.status === 'approved' && x.services.some((v) => v.active && v.cat === 'nails')).map((x) => `${x.name} ${x.last}`).sort();
  const gotNails = (await names()).sort();
  ok('AC-03 «Uñas» lista solo profesionales de uñas', gotNails.length > 0 && gotNails.join() === expNails.join(), gotNails.join('|'));
  // AC-05 (1/2) sin certificar no aparece
  ok('AC-05 Daniela (en revisión) no aparece', !gotNails.includes('Daniela Paz'));

  // AC-04 búsqueda por ID y nombre, pines = resultados
  await p.click('[data-act=set-cat][data-cat=""]');
  await p.fill('#q', 'STX-0010'); const byId = await names();
  const pinsId = await p.$$eval('#map-box .pin', (e) => e.length);
  await p.fill('#q', 'fernanda'); const byName = await names();
  ok('AC-04 busca por ID y por nombre; un pin por resultado', byId.join() === 'Catalina Reyes' && pinsId === 1 && byName.join() === 'Fernanda Lagos', `${byId}|${pinsId}|${byName}`);

  // AC-06 perfil
  await p.fill('#q', 'STX-0001'); await p.click('.pro-card[data-id="STX-0001"]');
  s = await st(); const mat = s.pros.find((x) => x.id === 'STX-0001');
  const sat = mat.reviews.filter((r) => r.stars >= 4).length;
  const svcTxt = await p.textContent('#pro-services');
  await p.click('[data-act=view-title][data-i="0"]'); const certTxt = await p.textContent('.cert-doc');
  ok('AC-06 satisfechos = reseñas ≥ 4★, «Ver» abre el título, sin servicios inactivos',
    (await p.textContent('#pro-satisfied')) === String(sat) && /Barbero profesional/.test(certTxt) && !/Limpieza facial/.test(svcTxt), `${await p.textContent('#pro-satisfied')} vs ${sat}`);
  await p.click('[data-act=close-sheet]');

  // AC-07 domicilio a 5 km (Fernanda) → traslado $3.000; días no hábiles en rojo
  await bookUntilSlots('STX-0002', 'Corte corto unisex');
  const fee = await p.textContent('#travel-fee');
  await p.click('#book-next');
  const redOk = await p.evaluate(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const cells = [...document.querySelectorAll('.day[data-date]')].filter((d) => { const [y, m, dd] = d.dataset.date.split('-').map(Number); return new Date(y, m - 1, dd) > today; });
    const offDays = cells.filter((d) => { const [y, m, dd] = d.dataset.date.split('-').map(Number); const w = new Date(y, m - 1, dd).getDay(); return w === 0 || w === 1; });
    return offDays.length > 0 && offDays.every((d) => d.classList.contains('off') && d.disabled);
  });
  const fDate = await pickFirstDay();
  const fSlot = (await p.textContent('.slot >> nth=0')).trim();
  await p.click('.slot >> nth=0'); await p.click('#book-next');
  const total = await p.textContent('#sum-total');
  ok('AC-07 traslado 5 km = $3.000 y total = tarifa + traslado', fee === '$3.000' && total === '$19.000', `${fee} ${total}`);
  ok('AC-07 domingos y lunes de Fernanda en rojo y deshabilitados', redOk);
  await p.click('#book-confirm'); await p.click('#booked-ok');

  // AC-08 bloque tomado desaparece; fuera de cobertura sin domicilio
  await bookUntilSlots('STX-0002', 'Corte corto unisex'); await p.click('#book-next');
  while (!(await p.$(`.day[data-date="${fDate}"]`))) await p.click('[data-act=month][data-d="1"]');
  await p.click(`.day[data-date="${fDate}"]`);
  const slots2 = await p.$$eval('.slot', (e) => e.map((x) => x.textContent.trim()));
  ok('AC-08 la hora reservada ya no se ofrece (sin choques)', !slots2.includes(fSlot), `${fSlot} en ${slots2.join(',')}`);
  await p.click('[data-act=book-step][data-d="-1"]'); await p.click('[data-act=book-step][data-d="-1"]'); await p.click('[data-act=back]');
  await bookUntilSlots('STX-0003', 'Corte clásico'); // book-next ya pasó a paso 2? no: bookUntilSlots avanza al paso 2
  ok('AC-08 fuera de cobertura (10,4 km > 6 km) solo en el local', await p.isVisible('#no-home') && !(await p.$('#mode-home')) && await p.isVisible('#mode-studio'));
  await p.click('[data-act=book-step][data-d="-1"]'); await p.click('[data-act=back]');

  // Reserva con Matías (cuenta demo profesional) para el flujo completo
  await bookUntilSlots('STX-0001', 'Barba con toalla caliente');
  await p.click('#book-next'); await pickFirstDay(); await p.click('.slot >> nth=0'); await p.click('#book-next'); await p.click('#book-confirm'); await p.click('#booked-ok');
  s = await st(); const mine = s.bookings[s.bookings.length - 1];
  ok('AC-09 la reserva queda pendiente para el cliente', mine.status === 'pending' && /Pendiente/.test(await p.textContent(`.bk[data-id="${mine.id}"]`)));

  // AC-09 profesional acepta
  await login('pro@styluxe.cl');
  const earnBefore = Number(await p.getAttribute('#earn-total', 'data-v'));
  await p.click(`.req[data-id="${mine.id}"] [data-act=accept]`);
  s = await st();
  ok('AC-09 el profesional ve la solicitud y la acepta → confirmada', s.bookings.find((x) => x.id === mine.id).status === 'confirmed');

  // AC-10 realizado → ganancias
  await p.click('.tb >> nth=1'); await p.click(`[data-act=open-booking][data-id="${mine.id}"]`); await p.click('#btn-complete');
  await p.click('.tb >> nth=0');
  const earnAfter = Number(await p.getAttribute('#earn-total', 'data-v'));
  ok('AC-10 ganancias suben tarifa − 10 % + traslado', earnAfter - earnBefore === 10000 - 1000 + 2000, `${earnBefore} → ${earnAfter}`);

  // AC-12 tarifas
  await p.click('.tb >> nth=2');
  await p.click('[data-act=edit-svc] >> nth=0');
  await p.fill('#svc-price', '12345'); await p.click('#svc-save'); const m500 = /múltiplo de \$500/.test(await p.textContent('#svc-err'));
  await p.fill('#svc-price', '4000'); await p.click('#svc-save'); const range = /entre \$5\.000/.test(await p.textContent('#svc-err'));
  await p.fill('#svc-price', '16000'); const prev = await p.textContent('#net-preview'); await p.click('#svc-save');
  const saved = (await st()).pros.find((x) => x.id === 'STX-0001').services[0].price;
  ok('AC-12 tarifa valida rango y múltiplo de $500; muestra el neto 90 %', m500 && range && /Recibes \$14\.400/.test(prev) && saved === 16000, `${m500} ${range} ${prev} ${saved}`);
  const svcId = (await st()).pros.find((x) => x.id === 'STX-0001').services[0].id;
  await p.click(`[data-act=toggle-svc][data-id="${svcId}"]`);
  ok('AC-12 desactivar mueve el servicio a inactivos', !!(await p.$(`#svc-inactive .ps[data-id="${svcId}"]`)));
  await p.click(`[data-act=toggle-svc][data-id="${svcId}"]`);

  // AC-10 cliente califica una sola vez
  await login('hello@styluxe.cl');
  await p.click('.tb >> nth=2'); await p.click('#appt-hist');
  await p.click(`.bk[data-id="${mine.id}"] [data-act=rate]`);
  await p.click('#rate-send'); const needStars = await p.isVisible('#rate-err');
  await p.click('.rate-stars label >> nth=3'); await p.fill('textarea[name=text]', 'Muy buena barba, puntual.'); await p.click('#rate-send');
  s = await st(); const m2 = s.pros.find((x) => x.id === 'STX-0001');
  const avg = Math.round((m2.reviews.reduce((a, r) => a + r.stars, 0) / m2.reviews.length) * 10) / 10;
  const canRateAgain = !!(await p.$(`.bk[data-id="${mine.id}"] [data-act=rate]`));
  await p.click('.tb >> nth=1'); await p.fill('#q', 'STX-0001'); await p.click('.pro-card[data-id="STX-0001"]');
  const shown = await p.textContent('#pro-rating');
  ok('AC-10 califica una vez y la valoración se recalcula', needStars && !canRateAgain && s.bookings.find((x) => x.id === mine.id).review.stars === 4 && shown === avg.toFixed(1).replace('.', ','), `${needStars} ${canRateAgain} ${shown} vs ${avg}`);
  await p.click('[data-act=back]');

  // AC-11 cancelar libera el bloque
  s = await st(); const seedB = s.bookings.find((x) => x.clientId === 'C-01' && x.proId === 'STX-0001' && x.status === 'confirmed' && x.start === 17 * 60);
  const slotAt = async () => {
    await bookUntilSlots('STX-0001', 'Corte + barba'); await p.click('#book-next');
    while (!(await p.$(`.day[data-date="${seedB.date}"]`))) await p.click('[data-act=month][data-d="1"]');
    await p.click(`.day[data-date="${seedB.date}"]`);
    const sl = await p.$$eval('.slot', (e) => e.map((x) => x.textContent.trim()));
    await p.click('[data-act=book-step][data-d="-1"]'); await p.click('[data-act=book-step][data-d="-1"]'); await p.click('[data-act=back]');
    return sl.includes('17:00');
  };
  const before = await slotAt();
  await p.click('.tb >> nth=2'); await p.click('#appt-next');
  await p.click(`.bk[data-id="${seedB.id}"] [data-act=cancel]`); await p.click('#cancel-ok');
  const after = await slotAt();
  ok('AC-11 cancelar (con más de 2 h) deja la cita cancelada y libera las 17:00', !before && after && (await st()).bookings.find((x) => x.id === seedB.id).status === 'cancelled', `${before} ${after}`);

  // AC-13 profesional nueva
  await login('nueva@styluxe.cl');
  const certMsg = await p.textContent('#cert-card');
  await p.click('#btn-upload');
  await p.fill('[data-form=title] input[name=name]', 'Maquillaje profesional'); await p.fill('[data-form=title] input[name=issuer]', 'Academia de Maquillaje');
  await p.fill('[data-form=title] input[name=year]', '2023'); await p.click('#title-send');
  ok('AC-13 «Debes subir tus certificaciones…» y al subir queda «En revisión»', /Debes subir tus certificaciones y esperar a que sean aprobadas/.test(certMsg) && (await p.textContent('#pro-status')) === 'En revisión' && /En revisión/.test(await p.textContent('#cert-card')));

  // AC-14 admin
  await login('admin@styluxe.cl');
  s = await st();
  const feeExp = s.bookings.filter((x) => x.status === 'done').reduce((a, x) => a + Math.round(x.price * 0.1), 0);
  ok('AC-14 KPI comisión = 10 % de las tarifas realizadas', (await p.textContent('#k-fee')) === clp(feeExp), `${await p.textContent('#k-fee')} vs ${clp(feeExp)}`);
  await p.click('.cert[data-id="STX-0004"] [data-act=a-reject]');
  const needWhy = await p.isVisible('.cert[data-id="STX-0004"] .err');
  await p.fill('#why-STX-0004', 'El curso no acredita horas prácticas.'); await p.click('.cert[data-id="STX-0004"] [data-act=a-reject]');
  ok('AC-14 rechazar exige motivo', needWhy && (await st()).pros.find((x) => x.id === 'STX-0004').status === 'rejected');
  await p.click('.cert[data-id="STX-0009"] [data-act=a-approve]');
  ok('AC-15 sin scroll horizontal a 390 (admin)', await noScrollX());

  // AC-05 (2/2) aprobada aparece
  await login('hello@styluxe.cl');
  await p.click('.tb >> nth=1'); await p.fill('#q', ''); await p.click('[data-act=set-cat][data-cat=nails]');
  ok('AC-05 al aprobarla en el admin, Daniela aparece en «Uñas»', (await names()).includes('Daniela Paz'));
  const full = await p.evaluate(() => { const d = document.querySelector('#device').getBoundingClientRect(); return d.width === innerWidth && getComputedStyle(document.querySelector('.statusbar')).display === 'none'; });
  ok('AC-15 a 390 la app ocupa la pantalla y no hay scroll horizontal', full && await noScrollX());

  // AC-15 escritorio
  await p.setViewportSize({ width: 1280, height: 860 });
  const desk = await p.evaluate(() => ({ dev: document.querySelector('#device').getBoundingClientRect().width, intro: getComputedStyle(document.querySelector('.intro')).display !== 'none' }));
  await p.click('[data-switch=admin]');
  const aw = await p.evaluate(() => document.querySelector('#admin').getBoundingClientRect().width);
  ok('AC-15 a 1280 marco de teléfono de 390 px y panel admin a ancho completo', desk.dev === 390 && desk.intro && aw >= 1270, `${JSON.stringify(desk)} admin=${aw}`);
  ok('sin errores de JavaScript', errs.length === 0, errs.join(' | '));

  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/e2e-admin.png` });
  await b.close();
  let fail = 0;
  for (const [n, c, d] of results) { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}${c ? '' : '  → ' + d}`); if (!c) fail++; }
  console.log(`${results.length - fail}/${results.length}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
