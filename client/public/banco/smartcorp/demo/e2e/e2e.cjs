// Gate e2e SPEC-80 (SmartCorp). Uso: PW=<ruta playwright> node e2e.cjs <url base>
// Sirve client/public con cualquier server estático (p. ej. python3 -m http.server 8775 --bind 127.0.0.1).
const { chromium } = require(process.env.PW || 'playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8790/banco/smartcorp/demo/';
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
const report = (extra) => { let fail = 0; for (const [n, c, d] of results) { console.log(`${c ? 'OK ' : 'FAIL'} ${n}${c ? '' : '  ' + d}`); if (!c) fail++; } if (extra) { console.log(`FAIL abortado: ${extra}`); fail++; } console.log(`${results.length - fail + (extra ? 1 : 0)}/${results.length + (extra ? 1 : 0)}`); return fail; };
const txt = (p, s) => p.textContent(s).then((t) => (t || '').replace(/\s+/g, ' ').trim());
const noScrollX = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

(async () => {
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-CL' });
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const go = async (h) => { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(120); };
  const logout = async () => { await p.click('#me-btn'); await p.click('#logout'); await p.waitForSelector('#auth:not([hidden])'); };
  const loginAs = async (rut, pass) => { await p.fill('#l-rut', rut); await p.fill('#l-pass', pass); await p.click('#login-form button[type=submit]'); await p.waitForSelector('#shell:not([hidden])'); };

  await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload();

  // AC-01 login
  await p.click('#login-form button[type=submit]');
  ok('AC-01 error con campos vacíos', await p.isVisible('#login-err'));
  await p.fill('#l-rut', '12.345.678-9'); await p.fill('#l-pass', 'demo2026'); await p.click('#login-form button[type=submit]');
  ok('AC-01 RUT con DV malo', /RUT no válido/.test(await txt(p, '#login-err')), await txt(p, '#login-err'));
  await p.fill('#l-rut', '12.345.678-5'); await p.fill('#l-pass', 'mala'); await p.click('#login-form button[type=submit]');
  ok('AC-01 clave incorrecta', /incorrectos/.test(await txt(p, '#login-err')));
  ok('AC-11 login 390 sin scroll-x', await noScrollX(p));
  await p.click('#demo-emp'); await p.waitForSelector('#shell:not([hidden])');
  ok('AC-01 demo colaborador entra al inicio', (await p.$$('.tile')).length === 8 && /Hola, Camila/.test(await txt(p, '#top-h')));
  ok('AC-01 colaborador sin acceso visible al panel', (await p.isHidden('#to-admin')) && (await p.isHidden('#switch-mode')));
  await go('#/admin/resumen');
  ok('AC-01 colaborador no puede abrir el panel por URL', (await p.evaluate(() => location.hash)) === '#/app/inicio' && !(await p.$('#invite-code')));
  ok('AC-11 inicio 390 sin scroll-x', await noScrollX(p));

  // AC-03 compañeros
  await go('#/app/companeros');
  const areas = await p.$$eval('.area', (e) => e.map((x) => x.dataset.area));
  ok('AC-03 agrupados por área', areas.length === 6 && areas[0] === 'Gerencia', areas.join('|'));
  await p.fill('#mates-q', 'analista');
  const mates = await p.$$eval('.mate b', (e) => e.map((x) => x.textContent));
  ok('AC-03 buscar "analista" filtra por cargo', mates.length === 4 && mates.includes('Diego Araya'), mates.join('|'));

  // AC-04 muro
  await go('#/app/muro');
  ok('AC-04 publicar vacío bloqueado', await p.isDisabled('#post-btn'));
  await p.fill('#post-text', 'x'.repeat(281));
  ok('AC-04 más de 280 bloqueado', await p.isDisabled('#post-btn'));
  await p.fill('#post-text', 'Hola equipo, prueba e2e del muro');
  await p.click('#post-btn');
  ok('AC-04 la publicación queda arriba', /prueba e2e del muro/.test(await txt(p, '.post:first-child p')));
  const dels = await p.$$eval('.post', (e) => e.map((x) => [x.querySelector('.post-h b').textContent, !!x.querySelector('[data-del]')]));
  ok('AC-04 solo borra lo propio', dels.every(([n, d]) => (n === 'Camila Rojas') === d) && dels.filter((x) => x[1]).length === 2, JSON.stringify(dels));
  await p.click('.post:first-child [data-del]');
  ok('AC-04 borrar propio', !/prueba e2e del muro/.test(await txt(p, '#posts')));

  // AC-05 noticias
  await go('#/app/noticias');
  const news = await p.$$eval('.nw h3', (e) => e.map((x) => x.textContent));
  ok('AC-05 fijada primero', news[0] === 'Nuevo protocolo de turnos para fin de año', news[0]);
  ok('AC-05 programada no visible al colaborador', news.length === 4 && !news.some((n) => /Capacitación/.test(n)), news.join('|'));

  // AC-06 eventos
  await go('#/app/eventos');
  const capOf = (id) => txt(p, `[data-ev=${id}] .cap-n`);
  await p.click('[data-rsvp=e1]'); await p.waitForTimeout(100);
  ok('AC-06 confirmar suma al cupo', (await capOf('e1')) === '4/20' && (await p.isVisible('[data-cancel=e1]')), await capOf('e1'));
  ok('AC-06 evento lleno muestra Cupo completo deshabilitado', (await txt(p, '[data-ev=e2] [data-rsvp]')) === 'Cupo completo' && (await p.isDisabled('[data-ev=e2] [data-rsvp]')));
  ok('AC-06 evento pasado no confirmable', await p.isDisabled('[data-ev=e4] [data-rsvp]'));
  await p.click('[data-cancel=e1]'); await p.waitForTimeout(100);
  ok('AC-06 cancelar libera el cupo', (await capOf('e1')) === '3/20');
  // AC-07 cumpleaños
  const bd = await p.$$eval('#bdays li', (e) => e.map((x) => [x.querySelector('b').textContent, x.querySelector('.tag').textContent]));
  ok('AC-07 cumpleaños de hoy con "Hoy"', bd[0] && bd[0][0] === 'Camila Rojas' && bd[0][1] === 'Hoy', JSON.stringify(bd));
  ok('AC-07 no aparece uno a 45 días', !bd.some(([n]) => n === 'Carolina Vergara') && bd.some(([n]) => n === 'Rodrigo Muñoz'), JSON.stringify(bd));
  ok('AC-11 eventos 390 sin scroll-x', await noScrollX(p));

  // AC-08 mensajes (colaborador)
  await go('#/app/mensajes');
  ok('AC-08 contador de no leídos', (await txt(p, '#unread-n')) === '1' && (await txt(p, '#tab-unread')) === '1');
  await p.click('.msg.unread'); await p.waitForSelector('#msg-open');
  await go('#/app/mensajes');
  ok('AC-08 abrir marca leído', (await txt(p, '#unread-n')) === '0' && !(await p.$('#tab-unread')));

  // AC-09 lugares
  await go('#/app/lugares');
  const ds = await p.$$eval('#places .dist', (e) => e.map((x) => [Number(x.dataset.m), x.querySelector('small').textContent.trim()]));
  ok('AC-09 orden ascendente por distancia', ds.length === 8 && ds.every((d, i) => !i || ds[i - 1][0] <= d[0]), JSON.stringify(ds));
  ok('AC-09 minutos = ceil(m/80)', ds.every(([m, s]) => s === `${Math.ceil(m / 80)} min`), JSON.stringify(ds));
  ok('AC-09 pines en el mapa', (await p.$$('#pins .pin')).length === 8);
  await p.click('[data-type="Café"]');
  ok('AC-09 filtro por tipo', (await p.$$eval('#places li > div > b', (e) => e.map((x) => x.textContent))).join() === 'Café Tostado');
  ok('AC-11 lugares 390 sin scroll-x', await noScrollX(p));

  // gerente: noticias programadas, mensaje y empresa
  await logout();
  await p.click('#demo-mgr'); await p.waitForSelector('#invite-code');
  ok('AC-01 demo gerente entra al panel', /^[A-Z]{3}-\d{4}$/.test(await txt(p, '#invite-code')));
  await go('#/admin/noticias');
  ok('AC-05 programada visible en el panel', /Programada/.test(await txt(p, '[data-anews=n5] .tag')));
  await go('#/admin/mensajes');
  await p.selectOption('#mf-one', { label: 'Diego Araya · Tecnología' });
  await p.fill('#mf-subject', 'Prueba e2e privada'); await p.fill('#mf-body', 'Solo para Diego.');
  await p.click('#msg-form button.primary');
  await go('#/admin/empresa');
  await p.fill('#cf-slogan', 'Eslogan e2e'); await p.fill('#cf-mission', 'Misión e2e de la empresa.');
  await p.click('#corp-form button.primary');
  await logout();

  // Diego ve su mensaje, Camila no
  await loginAs(await p.evaluate(() => window.SMARTCORP_RUT.fmt(16789012)), 'demo2026');
  await go('#/app/mensajes');
  const dMsgs = await p.$$eval('.msg b', (e) => e.map((x) => x.textContent));
  ok('AC-08 Diego recibe el mensaje no leído', dMsgs.includes('Prueba e2e privada') && (await txt(p, '#unread-n')) === '1', dMsgs.join('|'));
  ok('AC-08 Diego no ve los de Camila', !dMsgs.some((m) => /bloque de turno/.test(m)));
  await p.click('.msg.unread');
  await go('#/app/empresa');
  ok('AC-10 empresa refleja misión y eslogan', /Eslogan e2e/.test(await txt(p, '#corp-slogan')) && /Misión e2e/.test(await txt(p, '#corp-mission')));
  await logout();
  await p.click('#demo-emp'); await p.waitForSelector('#shell:not([hidden])');
  await go('#/app/mensajes');
  ok('AC-08 Camila no ve el mensaje de Diego', !/Prueba e2e privada/.test(await txt(p, '#inbox')));
  await logout();
  await p.click('#demo-mgr'); await p.waitForSelector('#invite-code');
  await go('#/admin/mensajes');
  const row = await p.$$eval('#admin-msgs li', (e) => e.map((x) => x.textContent.replace(/\s+/g, ' ')).find((t) => /Prueba e2e privada/.test(t)));
  ok('AC-08 panel lo muestra Leído', /Leído/.test(row || '') && !/No leído/.test(row || ''), row);
  await logout();

  // AC-02 registrar empresa + unirse
  await p.click('[data-auth=company]');
  await p.fill('#c-name', 'Ferretería Los Andes'); await p.fill('#c-rut', '76.543.210-3'); await p.fill('#c-admin', 'Lucía Tapia');
  await p.fill('#c-arut', await p.evaluate(() => window.SMARTCORP_RUT.fmt(13579246))); await p.fill('#c-mail', 'lucia@ferreteria.cl'); await p.fill('#c-pass', 'clave123');
  await p.click('#company-form button[type=submit]');
  await p.waitForSelector('#new-code');
  const code = await txt(p, '#new-code');
  ok('AC-02 código de invitación XXX-0000', /^FER-\d{4}$/.test(code), code);
  await p.click('.dlg-x');
  await p.click('[data-auth=join]');
  await p.fill('#j-code', 'ZZZ-0000'); await p.fill('#j-name', 'Pablo Ríos'); await p.fill('#j-rut', '21.000.000-0');
  await p.fill('#j-title', 'Vendedor'); await p.fill('#j-birth', '1998-04-10');
  await p.click('#join-form button[type=submit]');
  ok('AC-02 código inválido rechazado', /Código de empresa no válido/.test(await txt(p, '#join-err')));
  const prut = await p.evaluate(() => window.SMARTCORP_RUT.fmt(21000000));
  await p.fill('#j-code', code.toLowerCase()); await p.fill('#j-rut', prut);
  await p.click('#join-form button[type=submit]'); await p.waitForSelector('#new-pass');
  const pass = await txt(p, '#new-pass');
  ok('AC-02 clave generada de 6 dígitos', /^\d{6}$/.test(pass), pass);
  await p.click('#go-login');
  await p.fill('#l-pass', pass); await p.click('#login-form button[type=submit]'); await p.waitForSelector('#shell:not([hidden])');
  ok('AC-02 entra con la clave generada a su empresa', (await txt(p, '#side-company')) === 'Ferretería Los Andes');
  await go('#/app/companeros');
  ok('AC-02 su empresa solo tiene sus miembros', (await p.$$('.mate')).length === 2);

  // AC-11 escritorio
  await p.setViewportSize({ width: 1280, height: 800 }); await go('#/app/inicio');
  const lay = await p.evaluate(() => { const s = document.querySelector('.side').getBoundingClientRect(); const m = document.querySelector('#view').getBoundingClientRect(); return { side: s.right, main: m.left, sideVis: s.width > 0, tab: getComputedStyle(document.querySelector('#tabbar')).display }; });
  ok('AC-11 1280 navegación lateral', lay.sideVis && lay.main >= lay.side - 1 && lay.tab === 'none', JSON.stringify(lay));
  ok('AC-11 1280 sin scroll-x', await noScrollX(p));
  ok('sin errores JS', errs.length === 0, errs.join('|'));
  await b.close();
  process.exit(report() ? 1 : 0);
})().catch((e) => { report(String(e.message).split('\n')[0]); process.exit(1); });
