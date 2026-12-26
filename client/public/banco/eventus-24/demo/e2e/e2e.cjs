// Gate e2e SPEC-76 (Eventus 24). Uso: PW=<ruta playwright> node e2e.cjs <url base>
// Sirve client/public con cualquier server estático (p. ej. python3 -m http.server 8771 --bind 127.0.0.1).
const fs = require('fs');
const { chromium } = require(process.env.PW || '/Users/pedrorico/.npm/_npx/3d55143a3497ce4a/node_modules/playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8790/banco/eventus-24/demo/';
const results = []; const ok = (n, c, d = '') => { results.push([n, !!c, d]); };
const titles = (p, sel) => p.$$eval(`${sel} .card-t`, (e) => e.map((x) => x.textContent.trim()));
const txt = (p, s) => p.textContent(s).then((t) => t.replace(/\s+/g, ' ').trim());

(async () => {
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-CL', acceptDownloads: true });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => { window.__noNativeShare = true; });
  const nav = (v) => p.click(`#bottom [data-view=${v}]`);
  async function relogin(role) {
    await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('eventus24-v1')); s.login = false; localStorage.setItem('eventus24-v1', JSON.stringify(s)); });
    await p.reload(); await p.check(`input[name=demo-role][value=${role}]`); await p.click('#demo-fill'); await p.waitForSelector('#app:not([hidden])');
  }
  const closeDetail = async () => { await p.click('#d-close'); await p.waitForSelector('#detail:not([open])', { state: 'attached' }); };

  await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload();
  // AC-01
  await p.click('#login-form button[type=submit]');
  ok('AC-01 error con campos vacíos', await p.isVisible('#login-err'));
  await p.click('#demo-fill');
  ok('AC-01 demo asistente → elegir ciudad', await p.isVisible('#city'));
  // AC-02
  await p.selectOption('#country', 'CL'); await p.selectOption('#city-sel', 'Santiago'); await p.click('#city-go');
  await p.waitForSelector('#feed .card');
  const hoy = await titles(p, '#feed');
  const expHoy = ['Noche de rock en el Caupolicán', 'Muestra «Ciudad de color»', 'Feria Sabores del Barrio', 'Jazz a la luz de las velas'];
  ok('AC-02 Hoy = solo Santiago que ocurre hoy (más popular primero)', JSON.stringify(hoy) === JSON.stringify(expHoy), hoy.join('|'));
  // AC-03
  await p.click('.tab[data-win=week]');
  const sem = await titles(p, '#feed');
  const mustIn = ['Martes de micrófono abierto', 'Meetup JS Santiago', 'Cine bajo las estrellas', 'Temporada de ópera: La Traviata', 'Jazz a la luz de las velas'];
  const mustOut = ['Mercado de diseño independiente', 'Corrida nocturna 10K Providencia', 'Fiesta electrónica Sunset', 'Fiesta privada', 'Rock en Conce'];
  ok('AC-03 Semana = 8, incluye próximos 6 días', sem.length === 8 && mustIn.every((t) => sem.includes(t)), sem.join('|'));
  ok('AC-03 Semana excluye pendientes, pasados, +9 días y otras ciudades', mustOut.every((t) => !sem.includes(t)));
  // AC-04 me gusta
  await p.click('.tab[data-win=today]');
  await p.click('#feed [data-like=e01]');
  ok('AC-04 corazón suma 1', (await txt(p, '#feed [data-likes=e01]')) === '249', await txt(p, '#feed [data-likes=e01]'));
  await p.click('.tab[data-win=fav]');
  ok('AC-04 aparece en Destacados', JSON.stringify(await titles(p, '#feed')) === JSON.stringify(['Noche de rock en el Caupolicán']));
  await p.click('#feed [data-like=e01]');
  ok('AC-04 quitar: resta 1 y estado vacío', (await p.$$('#feed .card')).length === 0 && (await p.isVisible('#feed .empty')) && (await p.evaluate(() => JSON.parse(localStorage.getItem('eventus24-v1')).events.find((e) => e.id === 'e01').likes)) === 248);
  // AC-05 buscar
  await nav('search');
  await p.fill('#q', 'velas'); ok('AC-05 texto «velas»', JSON.stringify(await titles(p, '#results')) === JSON.stringify(['Jazz a la luz de las velas']));
  await p.fill('#q', ''); await p.click('#tags [data-tag=familia]');
  const fam = await titles(p, '#results');
  ok('AC-05 etiqueta #familia (exacta)', (await p.inputValue('#q')) === '#familia' && fam.length === 2 && fam.includes('Cine bajo las estrellas') && fam.includes('Feria Sabores del Barrio'), fam.join('|'));
  await p.fill('#q', ''); await p.click('#cats [data-cat=Teatro]');
  ok('AC-05 categoría Teatro', JSON.stringify(await titles(p, '#results')) === JSON.stringify(['Temporada de ópera: La Traviata']));
  await p.click('#cats [data-cat=Todas]'); await p.fill('#q', 'zzzz');
  ok('AC-05 sin resultados → estado vacío', await p.isVisible('#results .empty'));
  await p.fill('#q', '');
  // AC-06 detalle
  await p.click('#results [data-open=e01]'); await p.waitForSelector('#detail[open]');
  await p.click('[data-dtab=detalle]');
  const det = { addr: await txt(p, '#d-address'), time: await txt(p, '#d-time'), cost: await txt(p, '#d-cost'), tags: await txt(p, '#d-tags') };
  ok('AC-06 Detalle: dirección, hora, costo, etiquetas', det.addr === 'San Diego 850, Santiago' && det.time === '21:00' && det.cost === '$18.000' && det.tags.includes('#rock'), JSON.stringify(det));
  ok('AC-06 Llamar es tel: del evento', (await p.getAttribute('#a-call', 'href')) === 'tel:+56226991556');
  ok('AC-06 Localización con mapa y link a Maps', (await p.click('[data-dtab=mapa]').then(() => p.isVisible('#d-map svg'))) && /maps\/search/.test(await p.getAttribute('#d-gmaps', 'href')));
  // AC-07 asistiré
  await p.click('#a-go');
  ok('AC-07 Asistiré suma 1', (await txt(p, '#d-cap-txt')).startsWith('3.121 de 4.000'), await txt(p, '#d-cap-txt'));
  // compartir (sin hoja nativa)
  await p.click('#a-share'); await p.waitForSelector('#share-dlg[open]');
  ok('CU-09 compartir por WhatsApp con el título', decodeURIComponent(await p.getAttribute('#sh-wa', 'href')).includes('Noche de rock en el Caupolicán'));
  await p.click('#share-dlg .x');
  // AC-08 calendario + .ics
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#a-cal')]);
  const ics = fs.readFileSync(await dl.path(), 'utf8');
  ok('AC-08 .ics válido', /BEGIN:VCALENDAR/.test(ics) && /BEGIN:VEVENT/.test(ics) && /SUMMARY:Noche de rock en el Caupolicán/.test(ics) && /DTSTART:\d{8}T210000/.test(ics), ics.slice(0, 120));
  await closeDetail();
  // multi-día y aforo lleno
  await nav('explore'); await p.click('.tab[data-win=today]');
  await p.click('#feed [data-open=e02]'); await p.click('[data-dtab=detalle]');
  ok('AC-06 rango de fechas multi-día', /^\d{2}\/\d{2}\/\d{4} – \d{2}\/\d{2}\/\d{4}$/.test(await txt(p, '#d-range')), await txt(p, '#d-range'));
  await closeDetail();
  await p.click('#feed [data-open=e03]');
  ok('AC-07 cupos agotados no deja reservar', (await p.isDisabled('#a-go')) && (await txt(p, '#a-go')) === 'Cupos agotados');
  await closeDetail();
  await nav('calendar');
  const todayDay = await p.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  ok('AC-08 marca en el día y agenda', (await p.$(`.day.has[data-day="${todayDay}"]`)) !== null && /Noche de rock/.test(await txt(p, '#agenda')));
  ok('AC-11 390 sin scroll horizontal', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // AC-09 organizador
  await relogin('organizer');
  await p.click('#new-event'); await p.waitForSelector('#form-dlg[open]');
  const day = (n) => p.evaluate((k) => { const d = new Date(); d.setDate(d.getDate() + k); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, n);
  await p.fill('#f-title', 'Noche de cumbia en vivo'); await p.selectOption('#f-city', 'Santiago');
  await p.fill('#f-venue', 'Club Chocolate'); await p.fill('#f-address', 'Ernesto Pinto Lagarrigue 192');
  await p.fill('#f-start', await day(4)); await p.fill('#f-end', await day(2));
  await p.fill('#f-phone', '+56 9 1234 5678'); await p.fill('#f-tags', 'cumbia, en vivo');
  await p.click('#f-save');
  ok('AC-09 fin < inicio → error', (await p.isVisible('#form-err')) && /fin/.test(await txt(p, '#form-err')));
  await p.fill('#f-end', await day(4)); await p.click('#f-save');
  await p.waitForSelector('#form-dlg:not([open])', { state: 'attached' });
  const row = await txt(p, '#mine');
  ok('AC-09 evento válido queda «En revisión»', /Noche de cumbia en vivo.*En revisión/.test(row), row.slice(0, 160));
  await relogin('attendee'); await nav('search'); await p.fill('#q', 'cumbia');
  ok('AC-09 pendiente no se ve al público', (await titles(p, '#results')).length === 0);
  // AC-10 moderador
  await relogin('moderator');
  const qTitles = await p.$$eval('#queue h3', (e) => e.map((x) => x.textContent));
  ok('AC-10 cola con los 2 pendientes', qTitles.length === 2 && qTitles.includes('Noche de cumbia en vivo'), qTitles.join('|'));
  const cumbiaId = await p.evaluate(() => JSON.parse(localStorage.getItem('eventus24-v1')).events.find((e) => e.title === 'Noche de cumbia en vivo').id);
  await p.click(`[data-reject=e11]`); await p.fill('#rej-reason', 'corto'); await p.click('#reject-form button.danger');
  ok('AC-10 rechazar sin motivo suficiente no deja', (await p.isVisible('#rej-err')) && (await p.evaluate(() => JSON.parse(localStorage.getItem('eventus24-v1')).events.find((e) => e.id === 'e11').status)) === 'pending');
  await p.click('#rej-close');
  await p.click(`[data-approve=${cumbiaId}]`);
  await relogin('attendee'); await p.click('.tab[data-win=week]');
  const sem2 = await titles(p, '#feed');
  ok('AC-10 aprobado → visible en Semana para el asistente', sem2.includes('Noche de cumbia en vivo') && sem2.length === 9, sem2.join('|'));
  // RN-08 moneda por país
  await p.click('#city-pill'); await p.selectOption('#country', 'CO'); await p.selectOption('#city-sel', 'Bogotá'); await p.click('#city-go');
  await p.click('.tab[data-win=week]');
  const prices = await p.$$eval('#feed .price', (e) => e.map((x) => x.textContent));
  ok('RN-08 precios en COP en Bogotá', prices.includes('COP $85.000') && prices.includes('Gratis'), prices.join('|'));
  // AC-11 escritorio
  await p.setViewportSize({ width: 1280, height: 800 }); await p.click('#nav [data-view=explore]'); await p.click('.tab[data-win=week]');
  const lay = await p.evaluate(() => ({ side: getComputedStyle(document.querySelector('.side')).display, bottom: getComputedStyle(document.querySelector('.bottom')).display, cols: getComputedStyle(document.querySelector('#feed')).gridTemplateColumns.split(' ').length, sw: document.documentElement.scrollWidth }));
  ok('AC-11 1280: barra lateral + grilla de 3 columnas', lay.side === 'flex' && lay.bottom === 'none' && lay.cols === 3 && lay.sw <= 1280, JSON.stringify(lay));
  ok('sin errores JS', errs.length === 0, errs.join('|'));
  await b.close();
  let fail = 0; for (const [n, c, d] of results) { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}${c ? '' : '  ' + d}`); if (!c) fail++; }
  console.log(`${results.length - fail}/${results.length}`); process.exit(fail ? 1 : 0);
})();
