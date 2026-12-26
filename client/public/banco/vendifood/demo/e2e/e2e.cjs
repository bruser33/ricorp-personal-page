// Gate e2e SPEC-77 (Vendifood). Uso: PW=<ruta playwright> node e2e.cjs <url base>
// Sirve client/public con cualquier server estático. Reloj fijo: sábado 26-12-2026 13:00 (window.__VF_NOW).
const { chromium } = require(process.env.PW || 'playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8790/banco/vendifood/demo/';
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
const txt = (p, s) => p.textContent(s).then((t) => (t || '').replace(/\s+/g, ' ').trim());

(async () => {
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-CL', timezoneId: 'America/Santiago' });
  await ctx.addInitScript(() => { window.__VF_NOW = '2026-12-26T13:00:00'; });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const noScrollX = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const switchTo = async (userId) => { await p.click('#user-menu'); await p.click(`[data-switch=${userId}]`); await p.waitForSelector('#sheet', { state: 'hidden' }); };
  const goCart = async () => { await p.goto(BASE + '#/carrito'); await p.waitForSelector('.cart-panel'); };

  await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload();

  // AC-01 login
  await p.click('#login-form button[type=submit]');
  ok('AC-01 error con campos vacíos', await p.isVisible('#login-err'));
  await p.fill('#email', 'camila@vendifood.cl'); await p.fill('#pass', 'otra');
  await p.click('#login-form button[type=submit]');
  ok('AC-01 contraseña incorrecta', /incorrectos/.test(await txt(p, '#login-err')));
  await p.click('#demo-enter'); await p.waitForSelector('#rlist');
  ok('AC-01 entra al demo como cliente', (await p.$$('.rcard')).length === 6);

  // AC-02 lista con distancia, despacho y cobertura
  ok('AC-02 Pizzarium fuera de cobertura', /Fuera de cobertura/.test(await txt(p, '[data-rest=pizzarium] .f-fee')));
  const conf = await txt(p, '[data-rest=confucio] .facts');
  ok('AC-02 Confucio 1,5 km y despacho $1.440', /1,5 km/.test(conf) && /Despacho \$1\.440/.test(conf) && /Sin pedido mínimo/.test(conf), conf);
  ok('AC-02 La Moon muestra mínimo', /Mínimo \$12\.000/.test(await txt(p, '[data-rest=lamoon] .f-min')));
  await p.fill('#q', 'pizza');
  const names = await p.$$eval('.rc-name', (e) => e.map((x) => x.textContent));
  ok('AC-02 buscar «pizza» filtra a Pizzarium', names.length === 1 && names[0] === 'Pizzarium', names.join('|'));
  await p.fill('#q', '');
  ok('AC-12 390 sin scroll horizontal (lista)', await noScrollX());

  // AC-03 dirección temporal
  await p.click('#addr-btn'); await p.click('[data-addr=oficina]'); await p.waitForSelector('#sheet', { state: 'hidden' });
  const piz = await txt(p, '[data-rest=pizzarium] .facts');
  ok('AC-03 dirección temporal recalcula (3,7 km, $2.340)', /3,7 km/.test(piz) && /Despacho \$2\.340/.test(piz), piz);
  await p.click('#addr-reset');
  ok('AC-03 vuelve a la guardada', /Fuera de cobertura/.test(await txt(p, '[data-rest=pizzarium] .f-fee')));

  // AC-04 menú en acordeón + agotado
  await p.click('[data-rest=orchid] [data-act=menu]'); await p.waitForSelector('#menu');
  ok('AC-04 acordeón: sección cerrada oculta', !(await p.isVisible('[data-dish=d22]')));
  await p.click('[data-acc="Postres y bebidas"]');
  ok('AC-04 plato agotado: «Agotado hoy» y sin agregar', (await p.isVisible('[data-dish=d22] .badge-out')) && (await p.isDisabled('[data-quick=d22]')));
  await p.click('[data-open-dish=d22]');
  ok('AC-04 ficha agotada: botón deshabilitado', await p.isDisabled('#ds-add'));
  await p.click('#sheet [data-close]');

  // AC-05 agregar 2 y ajustar
  await p.goto(BASE + '#/r/confucio'); await p.waitForSelector('#menu');
  await p.click('[data-open-dish=d01]'); await p.click('#ds-plus'); await p.fill('#ds-note', 'sin cebollín');
  ok('AC-05 ficha suma 2 × $8.900', (await txt(p, '#ds-total')) === '$17.800');
  await p.click('#ds-add'); await p.waitForSelector('#cart-bar');
  ok('AC-05 aviso «Agregado a tu carrito»', /Agregado a tu carrito/.test(await txt(p, '#toast')));
  ok('AC-12 390 sin scroll horizontal (menú)', await noScrollX());
  await goCart();
  ok('AC-05 subtotal $17.800', (await txt(p, '#t-sub')) === '$17.800', await txt(p, '#t-sub'));
  await p.click('.line [data-act=plus]'); ok('AC-05 sube a $26.700', (await txt(p, '#t-sub')) === '$26.700');
  await p.click('.line [data-act=minus]'); ok('AC-05 baja a $17.800', (await txt(p, '#t-sub')) === '$17.800');

  // AC-06 un restaurante por carrito
  await p.goto(BASE + '#/r/lamoon'); await p.waitForSelector('#menu');
  await p.click('[data-acc="Para picar"]'); await p.click('[data-quick=d09]');
  ok('AC-06 pide confirmar el cambio de local', await p.isVisible('#replace-cart'));
  await p.click('#replace-cart'); await goCart();
  ok('AC-06 carrito solo con el plato nuevo', (await p.$$('.line')).length === 1 && (await txt(p, '#t-sub')) === '$5.500');

  // AC-07 despacho, mínimo y retiro
  ok('AC-07 bajo el mínimo: avisa cuánto falta', /Te faltan \$6\.500/.test(await txt(p, '#blockers')) && (await p.isDisabled('#checkout')));
  await p.click('[data-mode=pickup]');
  ok('AC-07 el mínimo no aplica a retiro', !(await p.$('#blockers')) && !(await p.isDisabled('#checkout')) && (await txt(p, '#t-total')) === '$5.500');
  await p.click('[data-mode=delivery]');
  await p.click('.line [data-act=plus]'); await p.click('.line [data-act=plus]');
  ok('AC-07 despacho suma $1.440', (await txt(p, '#t-fee')) === '$1.440' && (await txt(p, '#t-total')) === '$17.940' && !(await p.isDisabled('#checkout')), await txt(p, '#t-total'));
  await p.click('[data-mode=pickup]');
  ok('AC-07 retiro no suma despacho', (await txt(p, '#t-total')) === '$16.500' && !(await p.$('#t-fee')));
  await p.click('[data-mode=delivery]');

  // AC-08 programación
  await p.click('[data-sched=later]'); await p.waitForSelector('#sched-time');
  await p.fill('#sched-time', '13:20');
  ok('AC-08 menos de 45 min bloquea', /45 minutos/.test(await txt(p, '#blockers')) && (await p.isDisabled('#checkout')));
  await p.fill('#sched-time', '23:30');
  ok('AC-08 fuera de horario bloquea', /Fuera del horario/.test(await txt(p, '#blockers')) && (await p.isDisabled('#checkout')));
  await p.fill('#sched-time', '15:00');
  ok('AC-08 hora válida permite confirmar', !(await p.$('#blockers')) && !(await p.isDisabled('#checkout')));
  ok('AC-12 390 sin scroll horizontal (carrito)', await noScrollX());

  // AC-09 confirmar
  await p.click('#checkout'); await p.waitForSelector('#place');
  ok('AC-09 resumen con hora programada', /Hoy a las 15:00/.test(await txt(p, '#c-when')));
  await p.click('#place'); await p.waitForSelector('#done-num');
  const net = await txt(p, '#done-net'), vat = await txt(p, '#done-vat'), tot = await txt(p, '#done-total');
  const n = (s) => Number(s.replace(/\D/g, ''));
  ok('AC-09 VF-0001 y neto + IVA = total', (await txt(p, '#done-num')) === 'VF-0001' && net === '$15.076' && vat === '$2.864' && n(net) + n(vat) === n(tot) && tot === '$17.940', `${net} ${vat} ${tot}`);
  ok('AC-09 leyenda de demostración y firma ricorp', /no se cobra ni se despacha/.test(await txt(p, '#sheet')) && !!(await p.$('#sheet .tk-sign img[src*=ricorp]')));
  await p.click('#go-orders');
  ok('AC-09 «Mis pedidos» muestra el estado', /Enviado al restaurante/.test(await txt(p, '[data-order=VF-0001] [data-status]')));

  const sm = await p.evaluate(() => { const c = window.VF_DOMAIN.canTransition; return [c({ status: 'nuevo', mode: 'delivery' }, 'listo'), c({ status: 'listo', mode: 'pickup' }, 'en_camino'), c({ status: 'entregado', mode: 'delivery' }, 'preparando'), c({ status: 'nuevo', mode: 'delivery' }, 'preparando')]; });
  ok('RN-07 estados: no se saltan ni retroceden', sm.join() === 'false,false,false,true', sm.join());
  // AC-10 restaurante
  await switchTo('u-rest'); await p.waitForSelector('.kanban');
  ok('AC-10 el pedido llega a «Nuevos»', !!(await p.$('[data-col=nuevo] [data-order=VF-0001]')));
  ok('AC-10 tarjeta con el detalle del pedido', /3× Gyozas de cerdo/.test(await txt(p, '[data-col=nuevo]')) && /Hoy 15:00/.test(await txt(p, '[data-col=nuevo]')));
  await p.click('[data-accept=VF-0001]');
  ok('AC-10 aceptar → «En preparación»', !!(await p.$('[data-col=preparando] [data-order=VF-0001]')));
  await p.click('[data-ready=VF-0001]');
  ok('AC-10 marcar listo → «Listos»', !!(await p.$('[data-col=listo] [data-order=VF-0001]')) && (await txt(p, '#k-total')) === '$17.940', await txt(p, '#k-total'));
  ok('AC-12 390 sin scroll horizontal (panel)', await noScrollX());
  await p.goto(BASE + '#/menu'); await p.waitForSelector('[data-toggle-dish=d08]');
  await p.click('[data-toggle-dish=d08]');
  ok('AC-10 pausar plato', (await p.getAttribute('[data-toggle-dish=d08]', 'aria-checked')) === 'false');

  // AC-11 repartidor
  await switchTo('u-rider'); await p.waitForSelector('#runs');
  ok('AC-11 ve el despacho listo y lo que gana', /Ganas \$1\.440/.test(await txt(p, '[data-order=VF-0001]')));
  await p.click('[data-take=VF-0001]'); await p.waitForSelector('#active-run');
  ok('AC-11 tomar → despacho en curso con ruta', !!(await p.$('#active-run .map .route-line')));
  await p.click('[data-deliver=VF-0001]');
  ok('AC-11 entregado suma al repartidor', (await txt(p, '#r-done')) === '1' && (await txt(p, '#r-earned')) === '$1.440');
  ok('AC-12 390 sin scroll horizontal (reparto)', await noScrollX());

  // Cliente ve el estado final y el plato pausado
  await switchTo('u-cliente'); await p.goto(BASE + '#/pedidos'); await p.waitForSelector('#orders');
  ok('AC-11 el cliente ve «Entregado»', (await txt(p, '[data-order=VF-0001] [data-status]')) === 'Entregado');
  await p.goto(BASE + '#/r/lamoon'); await p.waitForSelector('#menu');
  await p.click('[data-acc="Gohan y bowls"]');
  ok('AC-10 plato pausado se ve «Agotado hoy» al cliente', (await p.isVisible('[data-dish=d08] .badge-out')) && (await p.isDisabled('[data-quick=d08]')));

  // AC-12 escritorio: menú y carrito lado a lado
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.click('[data-quick=d29]');
  const pos = await p.evaluate(() => { const c = document.querySelector('#cart-col').getBoundingClientRect(); const m = document.querySelector('#menu').getBoundingClientRect(); return { cart: c.left, menu: m.right, w: c.width, top: c.top }; });
  ok('AC-12 1280: carrito al costado del menú', pos.w > 300 && pos.cart >= pos.menu, JSON.stringify(pos));
  ok('AC-12 1280 sin scroll horizontal', await noScrollX());
  ok('sin errores JS', errs.length === 0, errs.join('|'));

  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/e2e-escritorio.png` });
  await b.close();
  let fail = 0; for (const [name, c, d] of results) { console.log(`${c ? 'OK  ' : 'FAIL'} ${name}${c ? '' : '  → ' + d}`); if (!c) fail++; }
  console.log(`${results.length - fail}/${results.length}`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
