/* Vendifood 2026 · demo estático (SPEC-77). Estado en localStorage compartido por los tres roles. */
(() => {
  'use strict';
  const SEED = window.VF_SEED;
  const KEY = 'vendifood-v1';

  /* ───────────────────────── Dominio (funciones puras) ───────────────────────── */
  const FEE_BASE = 990;
  const FEE_PER_KM = 450;
  const MAX_KM = 7;
  const MIN_LEAD_MIN = 45;
  const MAX_DAYS_AHEAD = 6;
  const VAT = 0.19;

  const round1 = (n) => Math.round(n * 10) / 10;
  const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
  const distanceKm = (a, b) => round1(Math.hypot(a.x - b.x, a.y - b.y));
  /** RN-03: $990 base + $450 por km iniciado sobre el primero; > 7 km = fuera de cobertura (null). */
  const deliveryFee = (km) => {
    if (km > MAX_KM) return null;
    const extraKm = Math.ceil(Math.max(0, round1(km - 1)));
    return Math.round((FEE_BASE + FEE_PER_KM * extraKm) / 10) * 10;
  };
  /** RN-02: precios con IVA incluido. */
  const vatSplit = (total) => { const net = Math.round(total / (1 + VAT)); return { net, vat: total - net }; };
  /** RN-04: el mínimo solo aplica a despacho. */
  const missingForMin = (subtotal, minOrder, mode) => (mode === 'delivery' && minOrder > 0 && subtotal < minOrder ? minOrder - subtotal : 0);
  const isOpenAt = (r, minutes) => minutes >= toMin(r.open) && minutes <= toMin(r.close);
  const minutesOf = (d) => d.getHours() * 60 + d.getMinutes();
  /** RN-06: ahora (local abierto) o programado: ≤ 6 días, dentro del horario y ≥ 45 min desde ahora. */
  function validateSchedule(r, sched, now) {
    if (sched.kind === 'asap') {
      return isOpenAt(r, minutesOf(now)) ? { ok: true } : { ok: false, reason: `El local está cerrado ahora (abre a las ${r.open}). Programa tu pedido.` };
    }
    if (!(sched.day >= 0 && sched.day <= MAX_DAYS_AHEAD)) return { ok: false, reason: 'Elige un día dentro de la próxima semana.' };
    if (!/^\d{2}:\d{2}$/.test(sched.time || '')) return { ok: false, reason: 'Elige una hora.' };
    const t = toMin(sched.time);
    if (!isOpenAt(r, t)) return { ok: false, reason: `Fuera del horario del local (${r.open} a ${r.close}).` };
    const when = new Date(now); when.setHours(0, 0, 0, 0); when.setDate(when.getDate() + sched.day); when.setMinutes(t);
    if (when.getTime() - now.getTime() < MIN_LEAD_MIN * 60000) return { ok: false, reason: `Programa con al menos ${MIN_LEAD_MIN} minutos de anticipación.` };
    return { ok: true };
  }
  /** RN-07: máquina de estados del pedido. */
  const NEXT = {
    nuevo: ['preparando', 'rechazado'],
    preparando: ['listo'],
    listo: ['en_camino', 'retirado'],
    en_camino: ['entregado'],
  };
  const canTransition = (order, to) => {
    if (!(NEXT[order.status] || []).includes(to)) return false;
    if (to === 'en_camino') return order.mode === 'delivery';
    if (to === 'retirado') return order.mode === 'pickup';
    return true;
  };
  window.VF_DOMAIN = { distanceKm, deliveryFee, vatSplit, missingForMin, validateSchedule, canTransition };

  /* ───────────────────────── Utilidades ───────────────────────── */
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const clp = (n) => '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const km = (n) => String(n.toFixed(1)).replace('.', ',') + ' km';
  const icon = (id, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const now = () => (window.__VF_NOW ? new Date(window.__VF_NOW) : new Date());
  const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const dayLabel = (offset) => {
    if (offset === 0) return 'Hoy';
    if (offset === 1) return 'Mañana';
    const d = now(); d.setDate(d.getDate() + offset);
    return `${DAYS[d.getDay()]} ${d.getDate()}`;
  };

  const R = Object.fromEntries(SEED.restaurants.map((r) => [r.id, r]));
  const DISH = Object.fromEntries(SEED.dishes.map((d) => [d.id, d]));
  const ADDR = Object.fromEntries(SEED.addresses.map((a) => [a.id, a]));

  /* ───────────────────────── Estado ───────────────────────── */
  function fresh() {
    return {
      v: 1,
      session: null,
      addressId: 'casa',
      paused: {},
      soldOut: Object.fromEntries(SEED.dishes.filter((d) => d.soldOut).map((d) => [d.id, true])),
      orders: [],
      seq: 0,
      cart: null,
      mode: 'delivery',
      sched: { kind: 'asap', day: 0, time: '' },
      filter: 'todos',
      q: '',
      openSections: {},
    };
  }
  let S;
  try { S = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch { S = fresh(); }
  if (S.v !== 1) S = fresh();
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));

  const user = () => SEED.users.find((u) => u.id === S.session?.userId) || null;
  const addr = () => ADDR[S.addressId] || ADDR.casa;
  const restInfo = (r) => {
    const d = distanceKm(r, addr());
    const fee = deliveryFee(d);
    const nowMin = minutesOf(now());
    return { d, fee, open: isOpenAt(r, nowMin), paused: !!S.paused[r.id], eta: [r.prep + Math.round(d * 3), r.prep + Math.round(d * 3) + 10] };
  };
  const cartLines = () => (S.cart?.lines || []).map((l) => ({ ...l, dish: DISH[l.dishId] }));
  const cartSubtotal = () => cartLines().reduce((s, l) => s + l.dish.price * l.qty, 0);
  const cartCount = () => cartLines().reduce((s, l) => s + l.qty, 0);

  /* ───────────────────────── UI base ───────────────────────── */
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }
  const sheet = $('#sheet');
  function openSheet(html, cls = '') {
    $('#sheet-body').innerHTML = html;
    sheet.className = cls;
    if (!sheet.open) sheet.showModal();
  }
  const closeSheet = () => { if (sheet.open) sheet.close(); };
  sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });

  const RLOGO = '<img src="/ricorp-logo.svg" alt="ricorp.cl" class="rlogo">';

  /* Mapa ilustrado: plano en km → viewBox 160×90 */
  const BOUNDS = { x0: -3.5, x1: 10.5, y1: 3.875, h: 7.875 };
  const proj = (p) => ({ x: ((p.x - BOUNDS.x0) / (BOUNDS.x1 - BOUNDS.x0)) * 160, y: ((BOUNDS.y1 - p.y) / BOUNDS.h) * 90 });
  function mapView(from, to, opts = {}) {
    // Encuadre: centra los dos puntos con aire alrededor (mínimo 4 km de ancho) y recorta el mapa a esa ventana.
    const W = BOUNDS.x1 - BOUNDS.x0;
    const vw = Math.min(W, Math.max(4, Math.abs(from.x - to.x) + 2.6, (Math.abs(from.y - to.y) + 2) * 16 / 9));
    const vh = vw * 9 / 16;
    const cx = Math.min(BOUNDS.x1 - vw / 2, Math.max(BOUNDS.x0 + vw / 2, (from.x + to.x) / 2));
    const cy = Math.min(BOUNDS.y1 - vh / 2, Math.max(BOUNDS.y1 - BOUNDS.h + vh / 2, (from.y + to.y) / 2));
    const k = W / vw;
    const left = -((cx - vw / 2 - BOUNDS.x0) / W) * k * 100;
    const top = -((BOUNDS.y1 - (cy + vh / 2)) / BOUNDS.h) * k * 100;
    const a = proj(from); const b = proj(to);
    const mid = { x: b.x, y: a.y };
    const path = `M${a.x.toFixed(1)} ${a.y.toFixed(1)} L${mid.x.toFixed(1)} ${mid.y.toFixed(1)} L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    const pin = (p, cls, label, ic) => `<div class="pin ${cls}" style="left:${(p.x / 1.6).toFixed(2)}%;top:${(p.y / 0.9).toFixed(2)}%">${icon(ic)}<span>${esc(label)}</span></div>`;
    return `<div class="map ${opts.cls || ''}" role="img" aria-label="Mapa: ${esc(opts.aria || '')}">
      <div class="map-in" style="width:${(k * 100).toFixed(2)}%;height:${(k * 100).toFixed(2)}%;left:${left.toFixed(2)}%;top:${top.toFixed(2)}%">
        <img src="img/map.webp" alt="" loading="lazy">
        <svg viewBox="0 0 160 90" preserveAspectRatio="none" class="route"><path d="${path}" class="route-casing"/><path d="${path}" class="route-line"/></svg>
        ${pin(a, 'from', opts.fromLabel || '', opts.fromIcon || 'store')}${pin(b, 'to', opts.toLabel || '', opts.toIcon || 'home')}
      </div>
    </div>`;
  }

  /* ───────────────────────── Login ───────────────────────── */
  let demoRole = 'cliente';
  $('#demo-roles').addEventListener('click', (e) => {
    const b = e.target.closest('[data-role]'); if (!b) return;
    demoRole = b.dataset.role;
    document.querySelectorAll('#demo-roles [data-role]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
  });
  const home = (role) => ({ cliente: '#/restaurantes', restaurante: '#/panel', repartidor: '#/reparto' })[role];
  function signIn(u) {
    S.session = { userId: u.id }; save();
    location.hash = home(u.role);
    render();
  }
  $('#login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = $('#email').value.trim().toLowerCase(); const pass = $('#pass').value;
    const err = $('#login-err');
    if (!email || !pass) { err.textContent = 'Ingresa tu correo y tu contraseña.'; err.hidden = false; return; }
    const u = SEED.users.find((x) => x.email === email);
    if (!u || pass !== SEED.demoPassword) { err.textContent = 'Correo o contraseña incorrectos.'; err.hidden = false; return; }
    err.hidden = true; signIn(u);
  });
  $('#demo-enter').addEventListener('click', () => signIn(SEED.users.find((u) => u.role === demoRole)));

  /* ───────────────────────── Header por rol ───────────────────────── */
  function renderTop(u, route) {
    const top = $('#top');
    top.className = `top role-${u.role}`;
    const brand = `<a class="brand" href="${home(u.role)}" aria-label="Vendifood, inicio"><img src="icon.svg" alt="" width="36" height="36"><b>Vendifood</b>${u.role !== 'cliente' ? `<small>${u.role === 'restaurante' ? 'Locales' : 'Reparto'}</small>` : ''}</a>`;
    const by = `<a class="by" href="https://ricorp.cl" target="_blank" rel="noopener" title="desarrollada por ricorp.cl">${RLOGO}</a>`;
    const userBtn = `<button class="avatar" id="user-menu" aria-label="Menú de ${esc(u.name)}">${esc(u.name.split(' ').map((p) => p[0]).join(''))}</button>`;
    let nav = '';
    if (u.role === 'cliente') {
      const active = S.orders.filter((o) => o.customerId === u.id && !['entregado', 'retirado', 'rechazado'].includes(o.status)).length;
      const n = cartCount();
      nav = `<nav class="nav" aria-label="Secciones">
        <a href="#/restaurantes" class="${route.startsWith('restaurantes') || route.startsWith('r/') ? 'on' : ''}">${icon('store')}<span>Restaurantes</span></a>
        <a href="#/pedidos" id="nav-orders" class="${route === 'pedidos' ? 'on' : ''}">${icon('receipt')}<span>Mis pedidos</span>${active ? `<i class="dot">${active}</i>` : ''}</a>
      </nav>
      <a href="#/carrito" class="cart-btn" id="cart-btn" aria-label="Carrito: ${n} productos">${icon('cart')}<b id="cart-count">${n}</b><span>${n ? clp(cartSubtotal()) : 'Carrito'}</span></a>`;
    } else if (u.role === 'restaurante') {
      nav = `<nav class="nav" aria-label="Secciones">
        <a href="#/panel" class="${route === 'panel' ? 'on' : ''}">${icon('receipt')}<span>Pedidos</span></a>
        <a href="#/menu" class="${route === 'menu' ? 'on' : ''}">${icon('note')}<span>Menú</span></a>
      </nav>`;
    }
    top.innerHTML = `<div class="top-in">${brand}${nav}<span class="sp"></span>${by}${userBtn}</div>`;
  }

  function userMenu() {
    const u = user();
    const roleName = (x) => (x.role === 'cliente' ? 'Cliente' : x.role === 'restaurante' ? 'Restaurante' : 'Repartidor');
    const roleIcon = (x) => (x.role === 'cliente' ? 'phone' : x.role === 'restaurante' ? 'store' : 'bike');
    openSheet(`<header class="sh-head"><h2 id="sheet-title">${esc(u.name)}</h2><button class="x" data-close aria-label="Cerrar">${icon('x')}</button></header>
      <p class="muted">${esc(u.email)} · ${u.role === 'restaurante' ? 'Encargado de ' + esc(R[u.restaurantId].name) : roleName(u)}</p>
      <p class="label">Cambiar de rol en el demo</p>
      <div class="role-list">${SEED.users.map((x) => `<button class="role-opt ${x.id === u.id ? 'on' : ''}" data-switch="${x.id}">${icon(roleIcon(x))}<span><b>${roleName(x)}</b><small>${esc(x.name)}${x.restaurantId ? ' · ' + esc(R[x.restaurantId].name) : ''}</small></span></button>`).join('')}</div>
      <div class="row2"><button class="btn ghost" id="reset">${icon('reset')}Reiniciar demo</button><button class="btn ghost" id="logout">${icon('logout')}Salir</button></div>`, 'side');
  }

  /* ───────────────────────── Cliente: restaurantes ───────────────────────── */
  function viewRestaurants() {
    const a = addr();
    const q = S.q.trim().toLowerCase();
    const list = SEED.restaurants
      .map((r) => ({ r, i: restInfo(r) }))
      .filter(({ r }) => !q || (r.name + ' ' + r.cuisine + ' ' + r.comuna).toLowerCase().includes(q))
      .filter(({ i }) => S.filter !== 'despacho' || i.fee !== null)
      .filter(({ i }) => S.filter !== 'abiertos' || (i.open && !i.paused))
      .sort((x, y) => (x.i.paused || !x.i.open) - (y.i.paused || !y.i.open) || x.i.d - y.i.d);
    const card = ({ r, i }) => {
      const state = i.paused ? '<span class="state off">Pausado</span>' : !i.open ? `<span class="state off">Cerrado · abre ${r.open}</span>` : `<span class="state on">${icon('clock')}${i.eta[0]}–${i.eta[1]} min</span>`;
      return `<li class="rcard ${i.paused || !i.open ? 'dim' : ''}" data-rest="${r.id}" style="--acc:${r.accent}">
        <a class="rc-img" href="#/r/${r.id}" tabindex="-1" aria-hidden="true"><img src="${r.cover}" alt="" loading="lazy">${state}</a>
        <div class="rc-body">
          <p class="rc-cuisine">${esc(r.cuisine)} · ${esc(r.comuna)}</p>
          <h3 class="rc-name">${esc(r.name)}</h3>
          <ul class="facts">
            <li class="f-dist">${icon('route')}<span>${km(i.d)}</span></li>
            <li class="f-fee ${i.fee === null ? 'warn' : ''}">${icon('bike')}<span>${i.fee === null ? 'Fuera de cobertura' : 'Despacho ' + clp(i.fee)}</span></li>
            <li class="f-min">${icon('bag')}<span>${r.minOrder ? 'Mínimo ' + clp(r.minOrder) : 'Sin pedido mínimo'}</span></li>
          </ul>
          <div class="rc-actions"><a class="btn primary sm" href="#/r/${r.id}" data-act="menu">Ver menú</a><button class="btn ghost sm" data-map="${r.id}">${icon('map')}Ver en mapa</button></div>
        </div>
      </li>`;
    };
    return `<section class="hero-strip">
        <div class="hs-text"><p class="kicker">Hola, ${esc(user().name.split(' ')[0])}</p><h1>¿Qué se te antoja hoy?</h1></div>
        <div class="hs-addr">
          <button class="addr-pill" id="addr-btn" aria-label="Cambiar dirección de entrega">${icon('pin')}<span><small>${S.addressId === 'casa' ? 'Entregar en' : 'Dirección temporal'}</small><b id="addr-label">${esc(a.label)} · ${esc(a.line)}, ${esc(a.comuna)}</b></span>${icon('chev')}</button>
          ${S.addressId === 'casa' ? '<p class="hint">¿Estás en otro lado? Usa una dirección temporal.</p>' : '<button class="hint link" id="addr-reset">Volver a mi dirección guardada</button>'}
        </div>
      </section>
      <section class="toolbar">
        <label class="search">${icon('search')}<input id="q" type="search" placeholder="Busca un local o tipo de comida" value="${esc(S.q)}" aria-label="Buscar restaurante"></label>
        <div class="chips" role="group" aria-label="Filtros">${[['todos', 'Todos'], ['despacho', 'Despacho disponible'], ['abiertos', 'Abiertos ahora']].map(([k, l]) => `<button class="chip ${S.filter === k ? 'on' : ''}" data-filter="${k}" aria-pressed="${S.filter === k}">${l}</button>`).join('')}</div>
      </section>
      ${list.length ? `<ul class="rgrid" id="rlist">${list.map(card).join('')}</ul>` : `<div class="empty-state"><img src="img/empty-bag.webp" alt="" width="220" height="220"><h3>No encontramos locales</h3><p>Prueba con otra búsqueda o quita los filtros.</p></div>`}`;
  }

  function addressSheet() {
    openSheet(`<header class="sh-head"><h2 id="sheet-title">¿Dónde recibes tu pedido?</h2><button class="x" data-close aria-label="Cerrar">${icon('x')}</button></header>
      <p class="muted">La dirección guardada es la de tu perfil. Las otras se usan solo por ahora; las distancias y el despacho se recalculan.</p>
      <div class="addr-list">${SEED.addresses.map((a) => `<button class="addr-opt ${a.id === S.addressId ? 'on' : ''}" data-addr="${a.id}">${icon(a.id === 'casa' ? 'home' : 'pin')}<span><b>${esc(a.label)}${a.id === 'casa' ? ' <em>guardada</em>' : ''}</b><small>${esc(a.line)}, ${esc(a.comuna)}</small></span>${a.id === S.addressId ? icon('check') : ''}</button>`).join('')}</div>`);
  }

  function mapSheet(id) {
    const r = R[id]; const i = restInfo(r); const a = addr();
    openSheet(`<header class="sh-head"><h2 id="sheet-title">${esc(r.name)}</h2><button class="x" data-close aria-label="Cerrar">${icon('x')}</button></header>
      <p class="muted">${esc(r.address)}, ${esc(r.comuna)} · ${r.open} a ${r.close}</p>
      ${mapView(r, a, { fromLabel: r.name, toLabel: a.label, aria: `ruta de ${r.name} a ${a.label}` })}
      <div class="route-facts"><span>${icon('route')}<b id="map-dist">${km(i.d)}</b>&nbsp;en línea recta</span><span>${icon('bike')}${i.fee === null ? 'Fuera de cobertura (más de 7 km)' : `Despacho ${clp(i.fee)} · ${i.eta[0]}–${i.eta[1]} min`}</span></div>
      <a class="btn primary block" href="#/r/${r.id}" data-close>Ver menú</a>`, 'wide');
  }

  /* ───────────────────────── Cliente: menú del restaurante ───────────────────────── */
  const sectionsOf = (id) => [...new Set(SEED.dishes.filter((d) => d.r === id).map((d) => d.section))];
  function viewMenu(id) {
    const r = R[id]; if (!r) return viewRestaurants();
    const i = restInfo(r);
    const sections = sectionsOf(id);
    const open = S.openSections[id] || [sections[0]];
    const dishRow = (d) => {
      const out = !!S.soldOut[d.id];
      return `<li class="dish ${out ? 'out' : ''}" data-dish="${d.id}">
        <button class="dish-hit" data-open-dish="${d.id}" aria-label="Ver ${esc(d.name)}"></button>
        <div class="dish-txt"><h4>${esc(d.name)}</h4><p>${esc(d.desc)}</p><div class="dish-meta"><b class="price">${clp(d.price)}</b>${out ? '<span class="badge-out">Agotado hoy</span>' : ''}</div></div>
        <div class="dish-img"><img src="img/${d.id}.webp" alt="" loading="lazy" width="240" height="240">
        <button class="add" data-quick="${d.id}" aria-label="Agregar ${esc(d.name)}" ${out || i.paused ? 'disabled' : ''}>${icon('plus')}</button></div>
      </li>`;
    };
    const menu = sections.map((s) => {
      const items = SEED.dishes.filter((d) => d.r === id && d.section === s);
      const isOpen = open.includes(s);
      return `<section class="acc ${isOpen ? 'open' : ''}" data-section="${esc(s)}">
        <h3><button class="acc-h" aria-expanded="${isOpen}" data-acc="${esc(s)}"><span>${esc(s)}</span><small>${items.length}</small>${icon(isOpen ? 'minus' : 'plus')}</button></h3>
        <ul class="dishes" ${isOpen ? '' : 'hidden'}>${items.map(dishRow).join('')}</ul>
      </section>`;
    }).join('');
    return `<div class="menu-layout">
      <div class="menu-col">
        <a class="back" href="#/restaurantes">${icon('back')}Restaurantes</a>
        <header class="rhead" style="--acc:${r.accent}">
          <img src="${r.cover}" alt="" class="rhead-img">
          <div class="rhead-txt"><p class="rc-cuisine">${esc(r.cuisine)}</p><h1 id="menu-title">${esc(r.name)}</h1><p>${esc(r.address)}, ${esc(r.comuna)} · ${r.open}–${r.close}</p></div>
        </header>
        ${i.paused ? `<p class="banner warn">${icon('pause')}Este local pausó sus pedidos por un momento. Puedes mirar el menú.</p>` : ''}
        <ul class="facts big">
          <li>${icon('route')}<span>${km(i.d)}</span></li>
          <li class="${i.fee === null ? 'warn' : ''}">${icon('bike')}<span>${i.fee === null ? 'Fuera de cobertura' : 'Despacho ' + clp(i.fee)}</span></li>
          <li>${icon('bag')}<span>${r.minOrder ? 'Mínimo ' + clp(r.minOrder) + ' (despacho)' : 'Sin pedido mínimo'}</span></li>
          <li>${icon('clock')}<span>${i.open ? `${i.eta[0]}–${i.eta[1]} min` : 'Cerrado ahora'}</span></li>
          <li><button class="link" data-map="${r.id}">${icon('map')}Ver en mapa</button></li>
        </ul>
        <div class="menu" id="menu">${menu}</div>
      </div>
      <aside class="cart-col" id="cart-col" aria-label="Tu carrito">${cartPanel()}</aside>
      ${cartCount() ? `<a class="cart-bar" href="#/carrito" id="cart-bar"><b>${cartCount()}</b><span>Ver carrito</span><strong>${clp(cartSubtotal())}</strong></a>` : ''}
    </div>`;
  }

  function dishSheet(id) {
    const d = DISH[id]; const r = R[d.r]; const out = !!S.soldOut[id] || !!S.paused[d.r];
    openSheet(`<div class="dish-sheet">
      <button class="x float" data-close aria-label="Cerrar">${icon('x')}</button>
      <div class="ds-img ${out ? 'out' : ''}"><img src="img/${d.id}.webp" alt="${esc(d.name)}"></div>
      <div class="ds-body">
        <p class="rc-cuisine">${esc(r.name)} · ${esc(d.section)}</p>
        <h2 id="sheet-title">${esc(d.name)}</h2>
        <p class="muted">${esc(d.desc)}</p>
        <p class="ds-price" id="ds-price">${clp(d.price)}</p>
        ${out ? `<p class="badge-out big" id="ds-out">${S.paused[d.r] ? 'Local pausado' : 'Agotado hoy'}</p>` : ''}
        <label class="fld">Instrucciones especiales <small>(opcional)</small><textarea id="ds-note" maxlength="140" rows="2" placeholder="Ej.: sin cebollín, salsa aparte"></textarea><span class="count" id="ds-count">0/140</span></label>
        <div class="ds-foot">
          <div class="stepper" role="group" aria-label="Cantidad"><button id="ds-minus" aria-label="Menos" disabled>${icon('minus')}</button><output id="ds-qty">1</output><button id="ds-plus" aria-label="Más">${icon('plus')}</button></div>
          <button class="btn primary grow" id="ds-add" data-dish="${id}" ${out ? 'disabled' : ''}>Agregar · <span id="ds-total">${clp(d.price)}</span></button>
        </div>
      </div></div>`, 'dish');
  }

  function addToCart(dishId, qty, note, force = false) {
    const d = DISH[dishId];
    if (S.soldOut[dishId] || S.paused[d.r]) { toast('Este plato no está disponible ahora.'); return; }
    if (S.cart && S.cart.restId !== d.r && S.cart.lines.length && !force) {
      openSheet(`<header class="sh-head"><h2 id="sheet-title">¿Empezar un carrito nuevo?</h2><button class="x" data-close aria-label="Cerrar">${icon('x')}</button></header>
        <p>Tu carrito tiene platos de <b>${esc(R[S.cart.restId].name)}</b>. Cada pedido es de un solo local: si sigues, lo vaciamos y empezamos uno en <b>${esc(R[d.r].name)}</b>.</p>
        <div class="row2"><button class="btn ghost" data-close>Mantener carrito</button><button class="btn primary" id="replace-cart" data-dish="${dishId}" data-qty="${qty}" data-note="${esc(note)}">Vaciar y agregar</button></div>`);
      return;
    }
    if (!S.cart || S.cart.restId !== d.r) S.cart = { restId: d.r, lines: [] };
    const same = S.cart.lines.find((l) => l.dishId === dishId && l.note === note);
    if (same) same.qty = Math.min(20, same.qty + qty); else S.cart.lines.push({ dishId, qty, note });
    save(); closeSheet(); render();
    toast('¡Listo! Agregado a tu carrito');
  }

  /* Carrito = YOUR CART del original: líneas, retiro/despacho, cuándo y total */
  function cartState() {
    if (!S.cart || !S.cart.lines.length) return null;
    const r = R[S.cart.restId]; const i = restInfo(r);
    const subtotal = cartSubtotal();
    const mode = S.mode;
    const fee = mode === 'delivery' ? i.fee : 0;
    const missing = missingForMin(subtotal, r.minOrder, mode);
    const sched = validateSchedule(r, S.sched, now());
    const total = subtotal + (fee || 0);
    const blockers = [];
    if (i.paused) blockers.push('El local pausó sus pedidos.');
    if (cartLines().some((l) => S.soldOut[l.dishId])) blockers.push('Un plato de tu carrito se agotó. Quítalo para seguir.');
    if (mode === 'delivery' && fee === null) blockers.push('Tu dirección está fuera de la cobertura de despacho. Elige retiro.');
    if (missing) blockers.push(`Te faltan ${clp(missing)} para el pedido mínimo de despacho.`);
    if (!sched.ok) blockers.push(sched.reason);
    return { r, i, subtotal, mode, fee, missing, total, blockers };
  }

  function cartPanel() {
    const c = cartState();
    if (!c) return `<div class="cart-empty"><img src="img/empty-bag.webp" alt="" width="160" height="160"><h3>Tu carrito está vacío</h3><p>Elige platos del menú y aparecerán aquí.</p></div>`;
    const lines = cartLines().map((l, idx) => `<li class="line ${S.soldOut[l.dishId] ? 'out' : ''}" data-line="${idx}">
        <img src="img/${l.dish.id}.webp" alt="" width="56" height="56">
        <div class="ln-txt"><b>${esc(l.dish.name)}</b>${l.note ? `<small>${icon('note')}${esc(l.note)}</small>` : ''}<span class="ln-price">${clp(l.dish.price * l.qty)}</span></div>
        <div class="stepper sm" role="group" aria-label="Cantidad de ${esc(l.dish.name)}"><button data-act="minus" aria-label="${l.qty === 1 ? 'Quitar' : 'Menos'}">${icon(l.qty === 1 ? 'trash' : 'minus')}</button><output>${l.qty}</output><button data-act="plus" aria-label="Más" ${l.qty >= 20 ? 'disabled' : ''}>${icon('plus')}</button></div>
      </li>`).join('');
    const days = Array.from({ length: MAX_DAYS_AHEAD + 1 }, (_, k) => `<option value="${k}" ${S.sched.day === k ? 'selected' : ''}>${dayLabel(k)}</option>`).join('');
    const a = addr();
    return `<div class="cart-panel">
      <header class="cp-head"><div><p class="rc-cuisine">Tu pedido en</p><h2>${esc(c.r.name)}</h2></div><button class="icon-btn" id="clear-cart" aria-label="Vaciar carrito" title="Vaciar">${icon('trash')}</button></header>
      <ul class="lines" id="lines">${lines}</ul>
      <div class="seg mode" role="radiogroup" aria-label="Retiro o despacho">
        <button role="radio" aria-checked="${c.mode === 'pickup'}" data-mode="pickup">${icon('bag')}Retiro</button>
        <button role="radio" aria-checked="${c.mode === 'delivery'}" data-mode="delivery">${icon('bike')}Despacho</button>
      </div>
      <p class="cp-info">${c.mode === 'pickup' ? `${icon('store')}<span>Retiras en <b>${esc(c.r.address)}, ${esc(c.r.comuna)}</b></span>` : `${icon('pin')}<span>Llega a <b>${esc(a.line)}, ${esc(a.comuna)}</b> · ${km(c.i.d)}</span>`}</p>
      <div class="when">
        <p class="label">${c.mode === 'pickup' ? 'Hora de retiro' : 'Hora de entrega'}</p>
        <div class="seg" role="radiogroup" aria-label="Cuándo">
          <button role="radio" aria-checked="${S.sched.kind === 'asap'}" data-sched="asap">${icon('flame')}Lo antes posible</button>
          <button role="radio" aria-checked="${S.sched.kind === 'later'}" data-sched="later">${icon('cal')}Programar</button>
        </div>
        ${S.sched.kind === 'later' ? `<div class="when-pick"><label class="fld">Día<select id="sched-day">${days}</select></label><label class="fld">Hora<input id="sched-time" type="time" step="900" value="${esc(S.sched.time)}"></label></div>` : ''}
      </div>
      <dl class="totals">
        <div><dt>Subtotal</dt><dd id="t-sub">${clp(c.subtotal)}</dd></div>
        ${c.mode === 'delivery' ? `<div><dt>Despacho</dt><dd id="t-fee">${c.fee === null ? '—' : clp(c.fee)}</dd></div>` : ''}
        <div class="grand"><dt>Total</dt><dd id="t-total">${clp(c.total)}</dd></div>
      </dl>
      ${c.r.minOrder ? '' : '<p class="fine center">Este local no tiene pedido mínimo.</p>'}
      ${c.blockers.length ? `<ul class="blockers" id="blockers" role="alert">${c.blockers.map((b) => `<li>${icon('info')}<span>${esc(b)}</span></li>`).join('')}</ul>` : ''}
      <button class="btn primary block lg" id="checkout" ${c.blockers.length ? 'disabled' : ''}>Revisar y confirmar</button>
    </div>`;
  }

  function viewCart() {
    return `<div class="cart-page"><a class="back" href="${S.cart ? '#/r/' + S.cart.restId : '#/restaurantes'}">${icon('back')}Seguir pidiendo</a>${cartPanel()}</div>`;
  }

  /* Confirm Order Details */
  function confirmSheet() {
    const c = cartState(); if (!c || c.blockers.length) return;
    const { net, vat } = vatSplit(c.total);
    const a = addr();
    const when = S.sched.kind === 'asap' ? `Lo antes posible · ${c.i.eta[0]}–${c.i.eta[1]} min` : `${dayLabel(S.sched.day)} a las ${S.sched.time}`;
    openSheet(`<header class="sh-head"><h2 id="sheet-title">Confirma tu pedido</h2><button class="x" data-close aria-label="Cerrar">${icon('x')}</button></header>
      <div class="ticket">
        <p class="tk-rest">${esc(c.r.name)}</p>
        <ul class="tk-lines">${cartLines().map((l) => `<li><span>${l.qty} × ${esc(l.dish.name)}</span><b>${clp(l.dish.price * l.qty)}</b></li>`).join('')}</ul>
        <dl class="tk-meta">
          <div><dt>${c.mode === 'pickup' ? 'Retiro en' : 'Entrega en'}</dt><dd>${c.mode === 'pickup' ? esc(c.r.address + ', ' + c.r.comuna) : esc(a.line + ', ' + a.comuna)}</dd></div>
          <div><dt>Cuándo</dt><dd id="c-when">${when}</dd></div>
        </dl>
        <dl class="tk-tot">
          <div><dt>Subtotal</dt><dd>${clp(c.subtotal)}</dd></div>
          ${c.mode === 'delivery' ? `<div><dt>Despacho</dt><dd>${clp(c.fee)}</dd></div>` : ''}
          <div><dt>Neto</dt><dd id="c-net">${clp(net)}</dd></div>
          <div><dt>IVA 19 %</dt><dd id="c-vat">${clp(vat)}</dd></div>
          <div class="grand"><dt>Total</dt><dd id="c-total">${clp(c.total)}</dd></div>
        </dl>
        <p class="legal">Pedido de demostración: no se cobra ni se despacha.</p>
      </div>
      <div class="row2"><button class="btn ghost" data-close>Volver</button><button class="btn primary" id="place">¡A comer!</button></div>`);
  }

  function placeOrder() {
    const c = cartState(); const u = user(); if (!c || c.blockers.length) return;
    const { net, vat } = vatSplit(c.total);
    const a = addr();
    S.seq += 1;
    const id = 'VF-' + String(S.seq).padStart(4, '0');
    const at = now().toISOString();
    const order = {
      id, restId: c.r.id, customerId: u.id, customer: { name: u.name, line: a.line, comuna: a.comuna, x: a.x, y: a.y },
      lines: cartLines().map((l) => ({ dishId: l.dish.id, name: l.dish.name, price: l.dish.price, qty: l.qty, note: l.note })),
      mode: c.mode, distance: c.i.d, subtotal: c.subtotal, fee: c.mode === 'delivery' ? c.fee : 0, total: c.total, net, vat,
      schedule: S.sched.kind === 'asap' ? { kind: 'asap', label: 'Lo antes posible' } : { kind: 'later', label: `${dayLabel(S.sched.day)} ${S.sched.time}` },
      status: 'nuevo', history: [{ status: 'nuevo', at }], rider: null, rejectReason: null, createdAt: at,
    };
    S.orders.unshift(order);
    S.cart = null; S.sched = { kind: 'asap', day: 0, time: '' };
    save();
    location.hash = '#/pedidos';
    render();
    openSheet(`<div class="done">
      <div class="done-ic">${icon('check')}</div>
      <h2 id="sheet-title">Tu pedido fue enviado al restaurante</h2>
      <p class="muted">${esc(R[order.restId].name)} lo está revisando. Te avisamos cuando lo acepte.</p>
      <div class="ticket">
        <p class="tk-num">Pedido <b id="done-num">${id}</b></p>
        <dl class="tk-tot"><div><dt>Neto</dt><dd id="done-net">${clp(net)}</dd></div><div><dt>IVA 19 %</dt><dd id="done-vat">${clp(vat)}</dd></div><div class="grand"><dt>Total</dt><dd id="done-total">${clp(order.total)}</dd></div></dl>
        <p class="legal">Pedido de demostración: no se cobra ni se despacha.</p>
        <p class="tk-sign">${RLOGO}<span>desarrollada por ricorp.cl</span></p>
      </div>
      <button class="btn primary block" data-close id="go-orders">Seguir mi pedido</button>
    </div>`);
  }

  /* ───────────────────────── Cliente: mis pedidos ───────────────────────── */
  const STEPS = {
    delivery: [['nuevo', 'Enviado'], ['preparando', 'En preparación'], ['listo', 'Listo'], ['en_camino', 'En camino'], ['entregado', 'Entregado']],
    pickup: [['nuevo', 'Enviado'], ['preparando', 'En preparación'], ['listo', 'Listo para retirar'], ['retirado', 'Retirado']],
  };
  const STATUS_LABEL = { nuevo: 'Enviado al restaurante', preparando: 'En preparación', listo: 'Listo', en_camino: 'En camino', entregado: 'Entregado', retirado: 'Retirado', rechazado: 'Rechazado' };
  const statusLabel = (o) => (o.status === 'listo' ? (o.mode === 'pickup' ? 'Listo para retirar' : 'Listo, esperando repartidor') : STATUS_LABEL[o.status]);
  function timeline(o) {
    if (o.status === 'rechazado') return `<p class="banner warn">${icon('info')}El local rechazó el pedido: ${esc(o.rejectReason || 'sin motivo')}.</p>`;
    const steps = STEPS[o.mode]; const cur = steps.findIndex(([s]) => s === o.status);
    return `<ol class="tl">${steps.map(([s, l], k) => {
      const h = o.history.find((x) => x.status === s);
      return `<li class="${k < cur ? 'done' : k === cur ? 'cur' : ''}"><i>${k <= cur ? icon('check') : ''}</i><span>${l}</span>${h ? `<small>${hhmm(new Date(h.at))}</small>` : ''}</li>`;
    }).join('')}</ol>`;
  }
  function viewOrders() {
    const mine = S.orders.filter((o) => o.customerId === user().id);
    if (!mine.length) return `<div class="empty-state"><img src="img/empty-bag.webp" alt="" width="220" height="220"><h3>Aún no tienes pedidos</h3><p>Cuando pidas, aquí verás en qué va tu comida.</p><a class="btn primary" href="#/restaurantes">Ver restaurantes</a></div>`;
    return `<h1 class="page-title">Mis pedidos</h1><ul class="orders" id="orders">${mine.map((o) => {
      const r = R[o.restId];
      return `<li class="ocard" data-order="${o.id}">
        <div class="oc-head"><img src="${r.cover}" alt="" width="56" height="56"><div><b>${esc(r.name)}</b><small>${o.id} · ${o.mode === 'pickup' ? 'Retiro' : 'Despacho'} · ${esc(o.schedule.label)}</small></div><span class="pill st-${o.status}" data-status>${statusLabel(o)}</span></div>
        ${timeline(o)}
        ${o.rider && o.status === 'en_camino' ? `<p class="rider-note">${icon('bike')}${esc(o.rider.name)} va en camino con tu pedido.</p>` : ''}
        <p class="oc-lines">${o.lines.map((l) => `${l.qty} × ${esc(l.name)}`).join(' · ')}</p>
        <p class="oc-total">Total <b>${clp(o.total)}</b></p>
      </li>`;
    }).join('')}</ul>`;
  }

  /* ───────────────────────── Restaurante: panel ───────────────────────── */
  function setStatus(id, to, extra = {}) {
    const o = S.orders.find((x) => x.id === id);
    if (!o || !canTransition(o, to)) { toast('Ese cambio de estado no está permitido.'); return false; }
    Object.assign(o, extra, { status: to });
    o.history.push({ status: to, at: now().toISOString() });
    save(); render(); return true;
  }
  function viewPanel() {
    const u = user(); const r = R[u.restaurantId];
    const mine = S.orders.filter((o) => o.restId === r.id);
    const sold = mine.filter((o) => !['nuevo', 'rechazado'].includes(o.status));
    const total = sold.reduce((s, o) => s + o.total, 0);
    const cols = [
      ['nuevo', 'Nuevos', (o) => o.status === 'nuevo'],
      ['preparando', 'En preparación', (o) => o.status === 'preparando'],
      ['listo', 'Listos y en camino', (o) => o.status === 'listo' || o.status === 'en_camino'],
      ['cerrado', 'Completados', (o) => ['entregado', 'retirado', 'rechazado'].includes(o.status)],
    ];
    const card = (o) => {
      let act = '';
      if (o.status === 'nuevo') act = `<button class="btn ghost sm" data-reject="${o.id}">Rechazar</button><button class="btn primary sm" data-accept="${o.id}">Aceptar</button>`;
      else if (o.status === 'preparando') act = `<button class="btn primary sm" data-ready="${o.id}">Marcar listo</button>`;
      else if (o.status === 'listo' && o.mode === 'pickup') act = `<button class="btn primary sm" data-picked="${o.id}">Entregado al cliente</button>`;
      else if (o.status === 'listo') act = `<span class="wait">${icon('clock')}Esperando repartidor</span>`;
      else if (o.status === 'en_camino') act = `<span class="wait">${icon('bike')}En camino con ${esc(o.rider.name.split(' ')[0])}</span>`;
      else act = `<span class="wait">${statusLabel(o)}</span>`;
      return `<li class="kcard st-${o.status}" data-order="${o.id}">
        <div class="kc-head"><b>${o.id}</b><span class="tag ${o.mode}">${icon(o.mode === 'pickup' ? 'bag' : 'bike')}${o.mode === 'pickup' ? 'Retiro' : 'Despacho'}</span></div>
        <p class="kc-who">${esc(o.customer.name)} · <span>${esc(o.schedule.label)}</span></p>
        <ul class="kc-lines">${o.lines.map((l) => `<li><b>${l.qty}×</b> ${esc(l.name)}${l.note ? `<em>${esc(l.note)}</em>` : ''}</li>`).join('')}</ul>
        <div class="kc-foot"><strong>${clp(o.total)}</strong><div class="kc-act">${act}</div></div>
      </li>`;
    };
    return `<section class="panel-head">
        <div><p class="kicker">Panel del local</p><h1>${esc(r.name)}</h1><p class="muted">${esc(r.address)}, ${esc(r.comuna)} · ${r.open}–${r.close}</p></div>
        <button class="switch ${S.paused[r.id] ? '' : 'on'}" role="switch" aria-checked="${!S.paused[r.id]}" id="pause-rest"><i></i><span>${S.paused[r.id] ? 'Pedidos pausados' : 'Recibiendo pedidos'}</span></button>
      </section>
      <section class="kpis">
        <div class="kpi"><span>Pedidos hoy</span><b id="k-count">${mine.length}</b></div>
        <div class="kpi"><span>Ventas aceptadas</span><b id="k-total">${clp(total)}</b></div>
        <div class="kpi"><span>Ticket promedio</span><b id="k-avg">${clp(sold.length ? total / sold.length : 0)}</b></div>
        <div class="kpi"><span>En curso</span><b id="k-live">${mine.filter((o) => ['preparando', 'listo', 'en_camino'].includes(o.status)).length}</b></div>
      </section>
      <section class="kanban">${cols.map(([k, l, f]) => {
        const items = mine.filter(f);
        return `<div class="kcol" data-col="${k}"><h2>${l}<small class="${items.length ? 'hot' : ''}">${items.length}</small></h2><ul>${items.map(card).join('') || '<li class="kempty">Sin pedidos</li>'}</ul></div>`;
      }).join('')}</section>`;
  }
  function rejectSheet(id) {
    const reasons = ['Se nos acabó un plato del pedido', 'Mucha demanda en este momento', 'No alcanzamos antes del cierre'];
    openSheet(`<header class="sh-head"><h2 id="sheet-title">Rechazar ${id}</h2><button class="x" data-close aria-label="Cerrar">${icon('x')}</button></header>
      <p class="muted">El cliente verá el motivo en su pedido.</p>
      <div class="addr-list" role="radiogroup">${reasons.map((x, k) => `<label class="addr-opt radio"><input type="radio" name="reason" value="${esc(x)}" ${k === 0 ? 'checked' : ''}><span><b>${esc(x)}</b></span></label>`).join('')}</div>
      <div class="row2"><button class="btn ghost" data-close>Volver</button><button class="btn danger" id="confirm-reject" data-id="${id}">Rechazar pedido</button></div>`);
  }
  function viewRestMenu() {
    const r = R[user().restaurantId];
    return `<section class="panel-head"><div><p class="kicker">Menú de hoy</p><h1>${esc(r.name)}</h1><p class="muted">Pausa un plato cuando se acabe: el cliente lo verá como «Agotado hoy».</p></div></section>
      ${sectionsOf(r.id).map((s) => `<section class="mgroup"><h2>${esc(s)}</h2><ul>${SEED.dishes.filter((d) => d.r === r.id && d.section === s).map((d) => {
        const on = !S.soldOut[d.id];
        return `<li class="mrow" data-dish="${d.id}"><img src="img/${d.id}.webp" alt="" width="56" height="56"><div><b>${esc(d.name)}</b><small>${clp(d.price)}</small></div>
          <button class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${on}" data-toggle-dish="${d.id}" aria-label="${esc(d.name)} disponible"><i></i><span>${on ? 'Disponible' : 'Agotado hoy'}</span></button></li>`;
      }).join('')}</ul></section>`).join('')}`;
  }

  /* ───────────────────────── Repartidor ───────────────────────── */
  function viewRider() {
    const u = user();
    const active = S.orders.find((o) => o.rider?.id === u.id && o.status === 'en_camino');
    const available = S.orders.filter((o) => o.mode === 'delivery' && o.status === 'listo' && !o.rider);
    const done = S.orders.filter((o) => o.rider?.id === u.id && o.status === 'entregado');
    const earned = done.reduce((s, o) => s + o.fee, 0);
    const activeCard = active ? (() => {
      const r = R[active.restId];
      return `<section class="active-run" id="active-run">
        <p class="kicker">Despacho en curso · ${active.id}</p>
        ${mapView(r, active.customer, { fromLabel: r.name, toLabel: active.customer.name.split(' ')[0], aria: `ruta de ${r.name} a ${active.customer.line}`, cls: 'dark' })}
        <ol class="run-steps">
          <li class="done"><i>${icon('store')}</i><div><b>Retirado en ${esc(r.name)}</b><small>${esc(r.address)}, ${esc(r.comuna)}</small></div></li>
          <li><i>${icon('home')}</i><div><b>Entregar a ${esc(active.customer.name)}</b><small>${esc(active.customer.line)}, ${esc(active.customer.comuna)} · ${km(active.distance)}</small></div></li>
        </ol>
        <p class="run-lines">${active.lines.map((l) => `${l.qty} × ${esc(l.name)}`).join(' · ')}</p>
        <button class="btn yellow block lg" data-deliver="${active.id}">${icon('check')}Marcar entregado</button>
      </section>`;
    })() : '';
    return `<section class="rider-head"><div><p class="kicker">En turno</p><h1>Hola, ${esc(u.name.split(' ')[0])}</h1></div>
        <div class="kpis mini"><div class="kpi"><span>Entregas hoy</span><b id="r-done">${done.length}</b></div><div class="kpi"><span>Despachos ganados</span><b id="r-earned">${clp(earned)}</b></div></div></section>
      ${activeCard}
      <h2 class="h2">Listos para retirar <small>${available.length}</small></h2>
      ${available.length ? `<ul class="runs" id="runs">${available.map((o) => {
        const r = R[o.restId];
        return `<li class="run" data-order="${o.id}">
          <div class="run-route"><span>${icon('store')}<b>${esc(r.name)}</b><small>${esc(r.comuna)}</small></span><i class="run-line"></i><span>${icon('home')}<b>${esc(o.customer.comuna)}</b><small>${km(o.distance)}</small></span></div>
          <div class="run-foot"><span class="earn">Ganas <b>${clp(o.fee)}</b></span><button class="btn yellow sm" data-take="${o.id}" ${active ? 'disabled' : ''}>Tomar despacho</button></div>
          ${active ? '<p class="fine">Termina tu despacho en curso para tomar otro.</p>' : ''}
        </li>`;
      }).join('')}</ul>` : `<div class="empty-state dark"><img src="img/empty-rider.webp" alt="" width="220" height="220"><h3>Nada por ahora</h3><p>Cuando un local marque un despacho como listo, aparece aquí.</p></div>`}
      ${done.length ? `<h2 class="h2">Entregados hoy</h2><ul class="done-list">${done.map((o) => `<li><b>${o.id}</b><span>${esc(R[o.restId].name)} → ${esc(o.customer.comuna)}</span><em>${clp(o.fee)}</em></li>`).join('')}</ul>` : ''}`;
  }

  /* ───────────────────────── Router y render ───────────────────────── */
  function render() {
    const u = user();
    $('#login').hidden = !!u; $('#app').hidden = !u;
    if (!u) { document.body.dataset.role = ''; return; }
    let route = location.hash.replace(/^#\/?/, '');
    const allowed = { cliente: /^(restaurantes|r\/[\w-]+|carrito|pedidos)$/, restaurante: /^(panel|menu)$/, repartidor: /^(reparto)$/ }[u.role];
    if (!allowed.test(route)) { route = home(u.role).slice(2); history.replaceState(null, '', home(u.role)); }
    document.body.dataset.role = u.role;
    renderTop(u, route);
    const main = $('#main');
    main.className = `main role-${u.role} view-${route.split('/')[0]}`;
    if (route === 'restaurantes') main.innerHTML = viewRestaurants();
    else if (route.startsWith('r/')) main.innerHTML = viewMenu(route.slice(2));
    else if (route === 'carrito') main.innerHTML = viewCart();
    else if (route === 'pedidos') main.innerHTML = viewOrders();
    else if (route === 'panel') main.innerHTML = viewPanel();
    else if (route === 'menu') main.innerHTML = viewRestMenu();
    else if (route === 'reparto') main.innerHTML = viewRider();
  }
  let lastRoute = '';
  window.addEventListener('hashchange', () => {
    const r = location.hash;
    render();
    if (r !== lastRoute) { window.scrollTo({ top: 0 }); lastRoute = r; }
  });
  window.addEventListener('storage', (e) => { if (e.key === KEY) { try { S = JSON.parse(e.newValue) || fresh(); } catch { S = fresh(); } render(); } });

  /* ───────────────────────── Eventos (delegados) ───────────────────────── */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    const ds = t.dataset;
    if ('close' in ds) { closeSheet(); if (t.tagName !== 'A') return; }
    if (t.id === 'user-menu') return userMenu();
    if (ds.switch) { closeSheet(); return signIn(SEED.users.find((u) => u.id === ds.switch)); }
    if (t.id === 'logout') { S.session = null; save(); closeSheet(); history.replaceState(null, '', location.pathname); return render(); }
    if (t.id === 'reset') { const sess = S.session; S = fresh(); S.session = sess; save(); closeSheet(); toast('Demo reiniciado'); return render(); }
    if (t.id === 'addr-btn') return addressSheet();
    if (t.id === 'addr-reset') { S.addressId = 'casa'; save(); return render(); }
    if (ds.addr) { S.addressId = ds.addr; save(); closeSheet(); render(); return toast(ds.addr === 'casa' ? 'Usando tu dirección guardada' : 'Dirección temporal: ' + ADDR[ds.addr].label); }
    if (ds.filter) { S.filter = ds.filter; save(); return render(); }
    if (ds.map) return mapSheet(ds.map);
    if (ds.acc) {
      const id = location.hash.split('/')[2];
      const cur = S.openSections[id] || [sectionsOf(id)[0]];
      S.openSections[id] = cur.includes(ds.acc) ? cur.filter((x) => x !== ds.acc) : [...cur, ds.acc];
      save(); return render();
    }
    if (ds.openDish) return dishSheet(ds.openDish);
    if (ds.quick) return addToCart(ds.quick, 1, '');
    if (t.id === 'ds-minus' || t.id === 'ds-plus') {
      const out = $('#ds-qty'); const q = Math.max(1, Math.min(20, Number(out.textContent) + (t.id === 'ds-plus' ? 1 : -1)));
      out.textContent = q; $('#ds-minus').disabled = q <= 1; $('#ds-plus').disabled = q >= 20;
      $('#ds-total').textContent = clp(DISH[$('#ds-add').dataset.dish].price * q);
      return;
    }
    if (t.id === 'ds-add') return addToCart(ds.dish, Number($('#ds-qty').textContent), $('#ds-note').value.trim());
    if (t.id === 'replace-cart') { S.cart = null; return addToCart(ds.dish, Number(ds.qty), ds.note, true); }
    if (t.id === 'clear-cart') { S.cart = null; save(); return render(); }
    const line = t.closest('[data-line]');
    if (line && ds.act) {
      const idx = Number(line.dataset.line);
      const l = S.cart.lines[idx];
      l.qty = Math.min(20, l.qty + (ds.act === 'plus' ? 1 : -1));
      if (l.qty <= 0) S.cart.lines.splice(idx, 1);
      if (!S.cart.lines.length) S.cart = null;
      save(); return render();
    }
    if (ds.mode) { S.mode = ds.mode; save(); return render(); }
    if (ds.sched) {
      S.sched.kind = ds.sched;
      if (ds.sched === 'later' && !S.sched.time) {
        const n = now(); const d = new Date(n.getTime() + 60 * 60000);
        d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
        S.sched.time = hhmm(d); S.sched.day = d.getDate() !== n.getDate() ? 1 : 0;
      }
      save(); return render();
    }
    if (t.id === 'checkout') return confirmSheet();
    if (t.id === 'place') return placeOrder();
    // restaurante
    if (t.id === 'pause-rest') { const id = user().restaurantId; S.paused[id] = !S.paused[id]; save(); render(); return toast(S.paused[id] ? 'Pedidos pausados' : 'Volviste a recibir pedidos'); }
    if (ds.accept) { if (setStatus(ds.accept, 'preparando')) toast(`${ds.accept} aceptado`); return; }
    if (ds.reject) return rejectSheet(ds.reject);
    if (t.id === 'confirm-reject') { const reason = $('input[name=reason]:checked')?.value; closeSheet(); setStatus(ds.id, 'rechazado', { rejectReason: reason }); return; }
    if (ds.ready) { if (setStatus(ds.ready, 'listo')) toast(`${ds.ready} listo`); return; }
    if (ds.picked) { setStatus(ds.picked, 'retirado'); return; }
    if (ds.toggleDish) { if (S.soldOut[ds.toggleDish]) delete S.soldOut[ds.toggleDish]; else S.soldOut[ds.toggleDish] = true; save(); return render(); }
    // repartidor
    if (ds.take) {
      const u = user();
      if (S.orders.some((o) => o.rider?.id === u.id && o.status === 'en_camino')) return toast('Ya tienes un despacho en curso.');
      if (setStatus(ds.take, 'en_camino', { rider: { id: u.id, name: u.name } })) toast(`Tomaste ${ds.take}`);
      return;
    }
    if (ds.deliver) { if (setStatus(ds.deliver, 'entregado')) toast('¡Entregado! Buen trabajo'); return; }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'q') {
      S.q = e.target.value; save();
      const pos = e.target.selectionStart; render();
      const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos);
    }
    if (e.target.id === 'ds-note') $('#ds-count').textContent = `${e.target.value.length}/140`;
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'sched-day') { S.sched.day = Number(e.target.value); save(); render(); }
    if (e.target.id === 'sched-time') { S.sched.time = e.target.value; save(); render(); }
  });

  lastRoute = location.hash;
  render();
})();
