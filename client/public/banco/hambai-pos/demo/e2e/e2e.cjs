// Gate e2e SPEC-73. Uso: PW=<ruta playwright> node e2e.cjs <url base>   (sirve client/public con cualquier server estático)
const { chromium } = require(process.env.PW);
const BASE = process.argv[2] || 'http://127.0.0.1:8765/banco/hambai-pos/demo/';
const results = []; const ok = (n, c, d = '') => { results.push([n, !!c, d]); };
(async () => {
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-CL' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload();
  // AC-01
  await p.click('#login-form button[type=submit]');
  ok('AC-01 error vacío', await p.isVisible('#login-err'));
  await p.click('#demo-fill'); await p.waitForSelector('#pos:not([hidden])');
  ok('AC-01 entra demo', await p.isVisible('#products'));
  // AC-02
  await p.fill('#q', 'leche');
  const names = await p.$$eval('.prod .nm', (e) => e.map((x) => x.textContent));
  ok('AC-02 filtro leche', names.length === 3 && names.every((n) => /leche/i.test(n)), names.join('|'));
  await p.fill('#q', '');
  // AC-03
  await p.fill('#code', '7801000999999'); await p.press('#code', 'Enter');
  ok('AC-03 no registrado', /no registrado/.test(await p.textContent('#toast')));
  await p.fill('#code', '7801000000097'); await p.press('#code', 'Enter');
  await p.waitForSelector('#detail[open]');
  // AC-04 descuento
  const normal = await p.textContent('#d-normal'), disc = await p.textContent('#d-disc'), fin = await p.textContent('#d-final');
  ok('AC-04 descuento', normal === '$990' && disc === '−20%' && fin === '$790', `${normal} ${disc} ${fin}`);
  // AC-05 agregar 2
  await p.click('#d-plus'); await p.click('#d-add');
  await p.click('#cart-fab');
  ok('AC-05 total 2u', (await p.textContent('#t-total')) === '$1.580', await p.textContent('#t-total'));
  await p.click('.line [data-act=plus]'); ok('AC-05 sube', (await p.textContent('#t-total')) === '$2.370');
  await p.click('.line [data-act=minus]'); ok('AC-05 baja', (await p.textContent('#t-total')) === '$1.580');
  await p.click('#cart-close');
  // agotado
  await p.fill('#code', '7801000000172'); await p.press('#code', 'Enter'); await p.waitForSelector('#detail[open]');
  ok('AC-04 agotado', (await p.isVisible('#d-out')) && (await p.isDisabled('#d-add')));
  await p.click('#detail .close');
  // no superar stock (chocolate stock 2)
  await p.fill('#code', '7801000000196'); await p.press('#code', 'Enter'); await p.waitForSelector('#detail[open]');
  await p.click('#d-plus'); ok('AC-05 tope stock', await p.isDisabled('#d-plus')); await p.click('#d-add');
  await p.click('#cart-fab');
  ok('AC-05 total con chocolate', (await p.textContent('#t-total')) === '$4.760', await p.textContent('#t-total'));
  // AC-06 extra
  await p.click('#add-extra'); await p.fill('#ex-amt', '1500'); await p.click('#extra-form button[value=ok]'); await p.waitForSelector('#extra-row:not([hidden])');
  ok('AC-06 extra', (await p.textContent('#t-total')) === '$6.260', await p.textContent('#t-total'));
  // AC-07 efectivo
  await p.fill('#cash', '5000'); ok('AC-07 bloquea', await p.isDisabled('#finish'));
  await p.fill('#cash', '10000'); ok('AC-07 vuelto', (await p.textContent('#change')) === 'Vuelto $3.740', await p.textContent('#change'));
  // AC-10 sin scroll horizontal
  ok('AC-10 390 sin scroll-x', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // AC-08
  await p.click('#finish'); await p.waitForSelector('#receipt-dlg[open]');
  const paper = await p.textContent('#paper');
  ok('AC-08 neto+iva', /Neto\$5\.261/.test(paper.replace(/\s/g, '')) && /IVA19%\$999/.test(paper.replace(/\s/g, '')) && /N° 000001/.test(paper), paper.replace(/\s+/g, ' ').slice(0, 200));
  await p.click('#r-new');
  const stock = await p.evaluate(() => JSON.parse(localStorage.getItem('hambai-pos-v1')).products.find((x) => x.code === '7801000000196').stock);
  ok('AC-08 descuenta stock', stock === 0, String(stock));
  // AC-09
  await p.click('.tab[data-view=ventas]');
  ok('AC-09 total día', (await p.textContent('#k-total')) === '$6.260');
  ok('AC-09 por pago', /Efectivo\s*\$6\.260/.test(await p.textContent('#bypay')));
  // AC-10 escritorio
  await p.setViewportSize({ width: 1280, height: 800 }); await p.click('.tab[data-view=caja]');
  const pos = await p.evaluate(() => { const c = document.querySelector('#cart').getBoundingClientRect(); const l = document.querySelector('#products').getBoundingClientRect(); return { cart: c.left, prod: l.right }; });
  ok('AC-10 carrito al costado', pos.cart > pos.prod - 1, JSON.stringify(pos));
  ok('sin errores JS', errs.length === 0, errs.join('|'));
  if (process.env.SHOTS) {
    const S = process.env.SHOTS;
    await p.screenshot({ path: `${S}/escritorio.png` });
  }
  await b.close();
  let fail = 0; for (const [n, c, d] of results) { console.log(`${c ? 'OK ' : 'FAIL'} ${n}${c ? '' : '  ' + d}`); if (!c) fail++; }
  console.log(`${results.length - fail}/${results.length}`); process.exit(fail ? 1 : 0);
})();
