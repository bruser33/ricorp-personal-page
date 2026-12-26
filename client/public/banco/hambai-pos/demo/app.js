(() => {
  'use strict';
  const KEY = 'hambai-pos-v1';
  const $ = (s) => document.querySelector(s);
  const clp = (n) => '$' + Math.round(n).toLocaleString('es-CL');
  const finalPrice = (p) => Math.round(p.price * (1 - p.disc / 100) / 10) * 10;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const today = () => new Date().toISOString().slice(0, 10);

  const fresh = () => ({ products: JSON.parse(JSON.stringify(window.HAMBAI_SEED)), sales: [], seq: 1, cart: [], extra: null, logged: false });
  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch { st = fresh(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* privado */ } };
  const byCode = (c) => st.products.find((p) => p.code === c);

  let cat = 'Todos';
  let current = null;
  let qty = 1;

  // ---------- login ----------
  function showPos() { $('#login').hidden = true; $('#pos').hidden = false; renderAll(); }
  $('#demo-fill').addEventListener('click', () => { $('#email').value = 'caja@minimarket.cl'; $('#pass').value = 'demo2026'; $('#login-form').requestSubmit(); });
  $('#login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const em = $('#email').value.trim(); const pw = $('#pass').value;
    const err = $('#login-err');
    if (!em || !pw) { err.textContent = 'Ingresa tu correo y contraseña.'; err.hidden = false; return; }
    if (!/^\S+@\S+\.\S+$/.test(em)) { err.textContent = 'El correo no es válido.'; err.hidden = false; return; }
    err.hidden = true; st.logged = true; save(); showPos();
  });
  $('#logout').addEventListener('click', () => { st.logged = false; save(); $('#pos').hidden = true; $('#login').hidden = false; });

  // ---------- catálogo ----------
  function renderCats() {
    const cats = ['Todos', ...new Set(st.products.map((p) => p.cat))];
    $('#cats').innerHTML = cats.map((c) => `<button class="chip${c === cat ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  }
  $('#cats').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; cat = b.dataset.cat; renderCats(); renderProducts(); });
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  function renderProducts() {
    const q = norm($('#q').value.trim());
    const list = st.products.filter((p) => (cat === 'Todos' || p.cat === cat) && (!q || norm(p.name).includes(q) || norm(p.cat).includes(q)));
    $('#products').innerHTML = list.map((p) => `
      <li><button class="prod${p.stock === 0 ? ' out' : ''}" data-code="${p.code}">
        ${p.stock === 0 ? '<span class="off">Agotado</span>' : p.disc ? `<span class="off">−${p.disc}%</span>` : ''}
        <span class="ph" aria-hidden="true"><img src="img/${p.code}.webp" alt="" loading="lazy" onerror="this.replaceWith(document.createTextNode('${p.emoji}'))"></span>
        <span class="nm">${esc(p.name)}</span><span class="ct">${esc(p.cat)} · stock ${p.stock}</span>
        <span class="pr">${p.disc ? `<s>${clp(p.price)}</s>` : ''}<span class="price-tag">${clp(finalPrice(p))}</span></span>
      </button></li>`).join('') || '<li class="empty">No hay productos que coincidan.</li>';
  }
  $('#q').addEventListener('input', renderProducts);
  $('#products').addEventListener('click', (e) => { const b = e.target.closest('[data-code]'); if (b) openDetail(byCode(b.dataset.code)); });

  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3500); }
  function findCode(code) {
    code = String(code).replace(/\D/g, '');
    if (!code) return;
    const p = byCode(code);
    if (!p) { toast(`Producto no registrado (${code}).`); return; }
    $('#code').value = '';
    openDetail(p);
  }
  $('#code-form').addEventListener('submit', (e) => { e.preventDefault(); findCode($('#code').value); });

  // ---------- ficha ----------
  function inCart(code) { const l = st.cart.find((x) => x.code === code); return l ? l.qty : 0; }
  function openDetail(p) {
    current = p; qty = 1;
    $('#d-img').innerHTML = `<img src="img/${p.code}.webp" alt="" onerror="this.replaceWith(document.createTextNode('${p.emoji}'))">`; $('#d-cat').textContent = p.cat; $('#d-name').textContent = p.name;
    $('#d-code').textContent = 'Código ' + p.code; $('#d-desc').textContent = p.desc;
    $('#d-normal').textContent = p.disc ? clp(p.price) : ''; $('#d-disc').textContent = p.disc ? `−${p.disc}%` : '';
    $('#d-final').textContent = clp(finalPrice(p));
    $('#d-out').hidden = p.stock > 0;
    $('#d-stock').textContent = p.stock > 0 ? `Stock disponible: ${p.stock - inCart(p.code)}` : 'Sin stock';
    syncQty();
    $('#detail').showModal();
  }
  function syncQty() {
    const free = current.stock - inCart(current.code);
    $('#d-qty').textContent = qty;
    $('#d-add').disabled = current.stock === 0 || free < 1;
    $('#d-add').textContent = current.stock === 0 ? 'Agotado' : free < 1 ? 'Sin más stock' : `Agregar · ${clp(finalPrice(current) * qty)}`;
    $('#d-plus').disabled = qty >= free; $('#d-minus').disabled = qty <= 1;
  }
  $('#d-plus').addEventListener('click', () => { qty++; syncQty(); });
  $('#d-minus').addEventListener('click', () => { qty = Math.max(1, qty - 1); syncQty(); });
  $('#d-add').addEventListener('click', () => {
    const l = st.cart.find((x) => x.code === current.code);
    if (l) l.qty += qty; else st.cart.push({ code: current.code, qty });
    save(); $('#detail').close(); renderCart();
  });

  // ---------- carrito ----------
  function totals() {
    const items = st.cart.reduce((s, l) => s + finalPrice(byCode(l.code)) * l.qty, 0);
    const total = items + (st.extra ? st.extra.amt : 0);
    const net = Math.round(total / 1.19);
    return { items, total, net, iva: total - net };
  }
  function renderCart() {
    $('#lines').innerHTML = st.cart.map((l) => {
      const p = byCode(l.code);
      return `<li class="line" data-code="${p.code}"><span class="ln">${esc(p.name)}</span><span class="lp">${clp(finalPrice(p) * l.qty)}</span>
        <span class="lq"><button data-act="minus" aria-label="Menos ${esc(p.name)}">−</button><b>${l.qty}</b><button data-act="plus" aria-label="Más ${esc(p.name)}" ${l.qty >= p.stock ? 'disabled' : ''}>+</button> × ${clp(finalPrice(p))}</span>
        <button class="rm" data-act="rm">Quitar</button></li>`;
    }).join('');
    $('#empty').hidden = st.cart.length > 0;
    $('#extra-row').hidden = !st.extra;
    if (st.extra) { $('#extra-name').textContent = st.extra.name; $('#extra-amt').textContent = clp(st.extra.amt); }
    const t = totals();
    $('#t-net').textContent = clp(t.net); $('#t-iva').textContent = clp(t.iva); $('#t-total').textContent = clp(t.total);
    $('#fab-total').textContent = clp(t.total); $('#fab-count').textContent = st.cart.reduce((s, l) => s + l.qty, 0);
    syncPay();
  }
  $('#lines').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const code = b.closest('[data-code]').dataset.code; const l = st.cart.find((x) => x.code === code); const p = byCode(code);
    if (b.dataset.act === 'plus' && l.qty < p.stock) l.qty++;
    if (b.dataset.act === 'minus') l.qty--;
    if (b.dataset.act === 'rm' || l.qty <= 0) st.cart = st.cart.filter((x) => x.code !== code);
    save(); renderCart();
  });
  $('#clear').addEventListener('click', () => { st.cart = []; st.extra = null; save(); renderCart(); });
  const setCart = (on) => { $('#cart').classList.toggle('open', on); $('#pos').classList.toggle('cart-on', on); };
  $('#cart-fab').addEventListener('click', () => setCart(true));
  $('#cart-close').addEventListener('click', () => setCart(false));

  $('#add-extra').addEventListener('click', () => $('#extra-dlg').showModal());
  $('#extra-dlg').addEventListener('close', () => {
    if ($('#extra-dlg').returnValue !== 'ok') return;
    const amt = parseInt($('#ex-amt').value.replace(/\D/g, ''), 10) || 0;
    const name = $('#ex-name').value.trim() || 'Servicio extra';
    if (amt > 0) { st.extra = { name, amt }; save(); renderCart(); }
  });
  $('#extra-del').addEventListener('click', () => { st.extra = null; save(); renderCart(); });

  // ---------- cobro ----------
  function syncPay() {
    const t = totals(); const cash = $('#pay').value === 'Efectivo';
    $('#cash-row').hidden = !cash;
    let ok = st.cart.length > 0;
    const ch = $('#change'); ch.textContent = ''; ch.className = '';
    if (cash && ok) {
      const got = parseInt($('#cash').value.replace(/\D/g, ''), 10) || 0;
      if (got < t.total) { ok = false; if (got) { ch.textContent = `Faltan ${clp(t.total - got)}`; ch.className = 'bad'; } }
      else ch.textContent = `Vuelto ${clp(got - t.total)}`;
    }
    $('#finish').disabled = !ok;
  }
  $('#pay').addEventListener('change', syncPay);
  $('#cash').addEventListener('input', syncPay);
  $('#finish').addEventListener('click', () => {
    const t = totals(); const pay = $('#pay').value;
    const got = pay === 'Efectivo' ? parseInt($('#cash').value.replace(/\D/g, ''), 10) : t.total;
    const sale = {
      n: st.seq++, at: new Date().toISOString(), day: today(), pay, total: t.total, net: t.net, iva: t.iva, got, change: got - t.total,
      lines: st.cart.map((l) => { const p = byCode(l.code); return { name: p.name, qty: l.qty, unit: finalPrice(p) }; }),
      extra: st.extra,
    };
    st.cart.forEach((l) => { byCode(l.code).stock -= l.qty; });
    st.sales.push(sale); st.cart = []; st.extra = null; $('#cash').value = '';
    save(); renderAll(); showReceipt(sale);
    setCart(false);
  });
  function showReceipt(s) {
    const time = new Date(s.at).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
    $('#paper').innerHTML = `
      <div class="c big">MINIMARKET DEMO</div><div class="c">Comprobante N° ${String(s.n).padStart(6, '0')}</div><div class="c">${time}</div><hr>
      ${s.lines.map((l) => `<div class="row"><span>${l.qty} × ${esc(l.name)}</span><span>${clp(l.qty * l.unit)}</span></div>`).join('')}
      ${s.extra ? `<div class="row"><span>${esc(s.extra.name)}</span><span>${clp(s.extra.amt)}</span></div>` : ''}<hr>
      <div class="row"><span>Neto</span><span>${clp(s.net)}</span></div><div class="row"><span>IVA 19 %</span><span>${clp(s.iva)}</span></div>
      <div class="row big"><span>TOTAL</span><span>${clp(s.total)}</span></div>
      <div class="row"><span>${esc(s.pay)}</span><span>${clp(s.got)}</span></div>${s.pay === 'Efectivo' ? `<div class="row"><span>Vuelto</span><span>${clp(s.change)}</span></div>` : ''}<hr>
      <div class="c">Comprobante de demostración:<br>no válido como documento tributario</div><hr><div class="c rc"><img src="../../ricorp-logo.svg" alt="">Hambai POS · desarrollada por ricorp.cl</div>`;
    $('#receipt-dlg').showModal();
  }

  // ---------- ventas del día ----------
  function renderSales() {
    const day = st.sales.filter((s) => s.day === today());
    const tot = day.reduce((a, s) => a + s.total, 0);
    $('#k-total').textContent = clp(tot); $('#k-count').textContent = day.length; $('#k-avg').textContent = clp(day.length ? tot / day.length : 0);
    const by = {}; day.forEach((s) => { by[s.pay] = (by[s.pay] || 0) + s.total; });
    $('#bypay').innerHTML = Object.entries(by).map(([k, v]) => `<li><span>${esc(k)}</span><b>${clp(v)}</b></li>`).join('') || '<li><span>Sin ventas todavía</span></li>';
    $('#sales').innerHTML = day.slice().reverse().map((s) => `<li><span>N° ${String(s.n).padStart(6, '0')} <small>${new Date(s.at).toLocaleTimeString('es-CL', { timeStyle: 'short' })} · ${esc(s.pay)}</small></span><b>${clp(s.total)}</b></li>`).join('') || '<li><span>Sin ventas todavía</span></li>';
    const low = st.products.filter((p) => p.stock <= 3).sort((a, b) => a.stock - b.stock);
    $('#low').innerHTML = low.map((p) => `<li><span class="lowi"><img src="img/${p.code}.webp" alt="" onerror="this.remove()">${esc(p.name)}</span><b>${p.stock === 0 ? 'Agotado' : p.stock + ' u.'}</b></li>`).join('');
  }
  document.querySelector('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]'); if (!b) return;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t === b));
    $('#view-caja').hidden = b.dataset.view !== 'caja'; $('#view-ventas').hidden = b.dataset.view !== 'ventas';
    renderSales();
  });
  $('#reset').addEventListener('click', () => { const logged = st.logged; st = fresh(); st.logged = logged; save(); cat = 'Todos'; renderAll(); });

  // ---------- escáner ----------
  let stream = null; let scanTimer = null;
  $('#sample-codes').innerHTML = ['7801000000011', '7801000000172', '7801000000141', '7801000999999']
    .map((c) => `<button type="button" class="chip" data-sample="${c}">${c}</button>`).join('');
  $('#sample-codes').addEventListener('click', (e) => { const b = e.target.closest('[data-sample]'); if (!b) return; $('#scan-dlg').close(); findCode(b.dataset.sample); });
  $('#scan').addEventListener('click', async () => {
    $('#scan-dlg').showModal();
    const msg = $('#scan-msg');
    if (!('BarcodeDetector' in window) || !navigator.mediaDevices) { msg.textContent = 'Este navegador no lee códigos con la cámara.'; return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const v = $('#cam'); v.srcObject = stream; await v.play();
      const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'code_128'] });
      scanTimer = setInterval(async () => {
        try { const r = await det.detect(v); if (r[0]) { const c = r[0].rawValue; $('#scan-dlg').close(); findCode(c); } } catch { /* frame */ }
      }, 300);
    } catch { msg.textContent = 'No se pudo abrir la cámara. Usa un código de ejemplo.'; }
  });
  $('#scan-dlg').addEventListener('close', () => { clearInterval(scanTimer); if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; });

  function renderAll() { renderCats(); renderProducts(); renderCart(); renderSales(); }
  if (st.logged) showPos();
})();
