// Gate e2e SPEC-78 (Trackeo vehicular). Uso: PW=<ruta playwright> node e2e.cjs <url base>
// Sirve client/public con cualquier server estático. Las teselas de OSM se bloquean: el gate no depende de la red.
const { chromium } = require(process.env.PW || 'playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8790/banco/trackeo-vehicular/demo/';
const results = []; const ok = (n, c, d = '') => { results.push([n, !!c, d]); };
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

(async () => {
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-CL', timezoneId: 'America/Santiago', acceptDownloads: true });
  await ctx.route(/tile\.openstreetmap\.org/, (r) => r.fulfill({ status: 204, body: '' }));
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload();
  const txt = (s) => p.textContent(s);
  const plates = () => p.$$eval('#live-list [data-plate]', (e) => e.map((x) => x.dataset.plate));
  const login = async (role) => { await p.click(`[data-demo=${role}]`); await p.waitForSelector('#app:not([hidden])'); };
  const logout = async () => { await p.click('#logout'); await p.waitForSelector('#login:not([hidden])'); };
  const mirar = async (plate) => {
    for (const pg of ['0', '1']) { if (await p.$(`[data-mirar=${plate}]`)) break; await p.click(`#pager .pg button:not([aria-label])[data-pg="${pg}"]`); }
    await p.click(`[data-mirar=${plate}]`); await p.waitForSelector('#view-route:not([hidden])');
  };

  // AC-01 login
  await p.click('#login-form button[type=submit]');
  ok('AC-01 error con campos vacíos', await p.isVisible('#login-err'));
  await p.fill('#email', 'admin@panelmaps.cl'); await p.selectOption('#role', 'operario'); await p.fill('#pass', 'demo2026');
  await p.click('#login-form button[type=submit]');
  ok('AC-01 tipo que no corresponde', /no es de tipo Operario/.test(await txt('#login-err')), await txt('#login-err'));

  // AC-02 nuevo propietario
  await p.click('#open-register');
  await p.fill('#r-name', 'Transportes Quintero'); await p.fill('#r-email', 'propietario@panelmaps.cl'); await p.fill('#r-pass', 'clave-segura-1');
  await p.click('#reg-submit');
  ok('AC-02 correo repetido', /ya está registrado/.test(await txt('#reg-err')));
  await p.fill('#r-email', 'flota@quintero.cl'); await p.click('#reg-submit');
  await p.waitForSelector('#app:not([hidden])');
  ok('AC-02 entra sin vehículos con estado vacío', (await p.isVisible('#live-empty')) && (await plates()).length === 0);
  await logout();

  // AC-03 / AC-10 propietario
  await login('propietario');
  const own = (await plates()).sort().join(',');
  ok('AC-03 propietario ve solo sus 3', own === 'GHTR45,LKPS82,SCHV58', own);
  ok('AC-10 propietario sin Mantenimiento', !(await p.isVisible('#nav-admin')));
  await p.click('.nav-btn[data-view=report]'); await p.waitForSelector('#results .res');
  ok('AC-03 propietario: reportes solo de lo suyo', (await txt('#k-veh')) === '2', await txt('#k-veh'));
  await logout();
  await login('operario');
  ok('AC-10 operario sin Mantenimiento', !(await p.isVisible('#nav-admin')) && (await plates()).length === 8);
  await logout();

  // AC-03 administrador: 8 vehículos, 7 con posición, íconos por tipo
  await login('admin');
  ok('AC-03 admin ve 8 vehículos', (await plates()).length === 8);
  const types = await p.$$eval('#map .vm', (e) => e.map((x) => x.dataset.type));
  ok('AC-03 7 marcadores con ícono por tipo', types.length === 7 && new Set(types).size === 4, types.join(','));
  ok('AC-03 SCHV·58 sin señal', /Sin señal/.test(await txt('#live-list [data-plate=SCHV58]')));
  // Auto cargar mapa: el reloj simulado avanza
  const clock0 = await txt('#sim-clock');
  await p.click('.switch'); await p.waitForTimeout(4300);
  ok('Auto cargar mapa refresca posiciones', (await txt('#sim-clock')) !== clock0, `${clock0} → ${await txt('#sim-clock')}`);
  await p.click('.switch');

  // AC-04 búsqueda
  await p.click('.nav-btn[data-view=report]'); await p.waitForSelector('#results .res');
  const today = new Date(); const old = new Date(); old.setDate(today.getDate() - 40);
  await p.fill('#from', iso(old)); await p.click('#search-form button[type=submit]');
  ok('AC-04 rango > 31 días', /máximo es de 31/.test(await txt('#search-err')));
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1);
  await p.fill('#from', iso(tomorrow)); await p.click('#search-form button[type=submit]');
  ok('AC-04 inicio posterior al fin', /anterior a la final/.test(await txt('#search-err')));
  const week = new Date(); week.setDate(today.getDate() - 6);
  await p.fill('#from', iso(week)); await p.selectOption('#ftype', 't-camion'); await p.click('#search-form button[type=submit]');
  const trucks = (await p.$$eval('#results .res', (e) => e.map((x) => x.dataset.plate))).sort().join(',');
  ok('AC-04 tipo Camión lista solo los 2 camiones', trucks === 'HJWB17,JRZT63' && !(await p.isVisible('#search-err')), trucks);
  await p.selectOption('#ftype', 'all'); await p.click('#search-form button[type=submit]');
  const page1 = await p.$$eval('#results .res', (e) => e.length);
  await p.click('#pager .pg button:not([aria-label])[data-pg="1"]');
  const page2 = await p.$$eval('#results .res', (e) => e.length);
  ok('AC-04 Todos: 7 con actividad paginados de a 5', (await txt('#k-veh')) === '7' && page1 === 5 && page2 === 2, `${await txt('#k-veh')} ${page1}/${page2}`);
  await p.click('#pager .pg button:not([aria-label])[data-pg="0"]');

  // AC-05 Mirar recorrido
  await mirar('GHTR45');
  const times = await p.$$eval('#timeline .t', (e) => e.map((x) => x.textContent));
  ok('AC-05 posiciones en orden de hora', times.length === 20 && times.every((t, i) => i === 0 || t >= times[i - 1]), times.length);
  ok('AC-05 GHTR·45: 2 pasos por control y 0 paradas', (await txt('#s-passes')) === '2' && (await txt('#s-stops')) === '0', `${await txt('#s-passes')} ${await txt('#s-stops')}`);
  ok('AC-05 GHTR·45: distancia 7,1 km', (await txt('#s-km')) === '7,1 km', await txt('#s-km'));
  await p.fill('#scrub', '10'); await p.dispatchEvent('#scrub', 'input');
  ok('AC-05 reproducir mueve el vehículo', (await txt('#scrub-time')) === times[10] && (await p.$('#timeline li.cur[data-i="10"]')) !== null);
  await p.click('#route-back');
  await mirar('LKPS82');
  const lk = await txt('#route-alerts');
  ok('AC-07 LKPS·82 parada larga + fuera de horario', /Parada larga: 18 min/.test(lk) && /fuera de horario/.test(lk) && (await txt('#s-stops')) === '1' && (await txt('#s-passes')) === '1', lk);
  await p.click('#route-back');
  await mirar('HJWB17');
  ok('AC-07 HJWB·17 exceso de velocidad', /98 km\/h \(límite 90\)/.test(await txt('#route-alerts')), await txt('#route-alerts'));
  await p.click('#route-back');

  // AC-06 salto de GPS
  await mirar('PLDZ90');
  const tl = await txt('#timeline');
  ok('AC-06 salto de GPS descartado', /1 posición descartada/.test(await txt('#dropped-note')) && !/Señal GPS imprecisa/.test(tl) && (await txt('#s-km')) === '13,1 km', `${await txt('#dropped-note')} ${await txt('#s-km')}`);
  const dl = p.waitForEvent('download'); await p.click('#csv'); const file = await dl;
  ok('CSV del recorrido', /^recorrido-PLDZ90-\d{4}-\d{2}-\d{2}\.csv$/.test(file.suggestedFilename()), file.suggestedFilename());
  ok('AC-11 390 sin scroll horizontal', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // ---- escritorio ----
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.click('.nav-btn[data-view=admin]'); await p.waitForSelector('#view-admin:not([hidden])');
  const add = async (vals) => {
    await p.click('#admin-add'); await p.waitForSelector('#form-dlg[open]');
    for (const [k, v] of Object.entries(vals)) await p.fill(`#f-fields [name=${k}]`, v);
    await p.click('#f-save');
  };
  await add({ plate: 'XX', brand: 'Chevrolet', model: 'Sail', color: 'Blanco' });
  ok('AC-08 placa inválida', /Placa inválida/.test(await txt('#f-err')));
  await p.fill('#f-fields [name=plate]', 'ghtr-45'); await p.click('#f-save');
  ok('AC-08 placa repetida', /Ya existe/.test(await txt('#f-err')));
  await p.fill('#f-fields [name=plate]', 'bbcl·23'); await p.click('#f-save');
  await p.waitForSelector('#form-dlg:not([open])', { state: 'attached' });
  ok('AC-08 vehículo válido se guarda normalizado', (await p.$('#admin-list [data-row=BBCL23]')) !== null);
  await p.click('[data-tab=types]'); await p.click('[data-del=t-camion]');
  ok('AC-08 no elimina tipo en uso', /hay vehículos de este tipo/.test(await txt('#admin-err')));
  await p.click('[data-tab=drivers]'); await p.click('[data-del=d1]');
  ok('AC-08 no elimina chofer asignado', /asignado/.test(await txt('#admin-err')));

  // AC-09 punto de control tocando el mapa (Metro Escuela Militar, en la ruta de GHTR·45)
  await p.click('[data-tab=checkpoints]'); await p.click('#admin-add');
  ok('AC-09 modo elegir en el mapa', await p.isVisible('#pick-banner'));
  const target = [-33.4137, -70.5838];
  const px = await p.evaluate((t) => { const m = window.__pm.map; m.setView(t, 15, { animate: false }); const pt = m.latLngToContainerPoint(t); const r = m.getContainer().getBoundingClientRect(); return { x: r.left + pt.x, y: r.top + pt.y }; }, target);
  await p.mouse.click(px.x, px.y); await p.waitForSelector('#form-dlg[open]');
  const lat = Number(await p.inputValue('#f-fields [name=lat]'));
  ok('AC-09 coordenadas desde el clic', Math.abs(lat - target[0]) < 0.0005, String(lat));
  await p.fill('#f-fields [name=name]', 'Metro Escuela Militar'); await p.fill('#f-fields [name=radius]', '120'); await p.click('#f-save');
  await p.waitForSelector('#form-dlg:not([open])', { state: 'attached' });
  ok('AC-09 punto listado', (await p.$$eval('#admin-list .arow', (e) => e.length)) === 6 && /Metro Escuela Militar/.test(await txt('#admin-list')));
  await p.click('.nav-btn[data-view=report]'); await p.waitForSelector('#results .res');
  await mirar('GHTR45');
  ok('AC-09 el nuevo punto cuenta pasos', (await txt('#s-passes')) === '3' && /Metro Escuela Militar/.test(await txt('#route-passes')), await txt('#s-passes'));

  await p.click('.nav-btn[data-view=live]');
  ok('AC-08 vehículo nuevo en el mapa en vivo (sin señal)', /Sin señal/.test(await txt('#live-list [data-plate=BBCL23]')));
  const pos = await p.evaluate(() => ({ panel: document.querySelector('#panel').getBoundingClientRect().right, map: document.querySelector('#map').getBoundingClientRect().left }));
  ok('AC-11 1280: panel al costado del mapa', pos.panel <= pos.map + 1, JSON.stringify(pos));
  await p.click('#toggle-panel');
  ok('Ocultar panel da más mapa', !(await p.isVisible('#panel')) && (await p.evaluate(() => document.querySelector('#map').getBoundingClientRect().width)) > 1100);
  await p.click('#toggle-panel');
  ok('sin errores JS', errs.length === 0, errs.join('|'));
  await b.close();
  let fail = 0; for (const [n, c, d] of results) { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}${c ? '' : '  ' + d}`); if (!c) fail++; }
  console.log(`${results.length - fail}/${results.length}`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
