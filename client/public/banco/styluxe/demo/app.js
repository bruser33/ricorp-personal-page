/* Styluxe · demo estático (cliente, profesional y admin). Estado en localStorage. */
(() => {
  'use strict';
  const D = window.STX;
  const CATS = window.STYLUXE_CATS;
  const KEY = 'styluxe-v1';
  const $ = (s, r = document) => r.querySelector(s);
  const clp = (n) => '$' + Math.round(n).toLocaleString('es-CL');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (id, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const now = () => new Date();
  const STATUS = { pending: 'Pendiente', confirmed: 'Confirmada', done: 'Realizada', cancelled: 'Cancelada', rejected: 'Rechazada' };
  const PRO_STATUS = { approved: 'Aprobado', pending: 'En revisión', new: 'Sin certificar', rejected: 'Rechazado', suspended: 'Suspendido' };
  const RICORP = '<a class="ricorp-sign" href="https://ricorp.cl" target="_blank" rel="noopener"><img src="/ricorp-logo.svg" alt="ricorp.cl" width="70" height="16"><span>desarrollada por ricorp.cl</span></a>';

  // ---------- estado ----------
  function load() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 1) return s; } catch { /* modo privado */ }
    return fresh();
  }
  const fresh = () => ({ ...window.STYLUXE_SEED(new Date()), users: [] });
  let st = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* modo privado */ } };
  const proById = (id) => st.pros.find((p) => p.id === id);
  const clientById = (id) => st.clients.find((c) => c.id === id);
  const accounts = () => [...window.STYLUXE_ACCOUNTS.map((a) => ({ ...a, password: window.STYLUXE_PASSWORD })), ...(st.users || [])];
  const me = () => (st.session ? (st.session.role === 'pro' ? proById(st.session.uid) : clientById(st.session.uid)) : null);

  const ui = { view: 'splash', stack: [], authTab: 'in', email: '', mode: 'home', cat: null, q: '', sort: 'near', apptTab: 'next', agenda: 'all', book: null, proId: null, bookingId: null };
  let lastView = '';

  // ---------- formato ----------
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const fmtDay = (iso) => cap(D.parseDate(iso).toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, ''));
  const fmtLong = (iso) => cap(D.parseDate(iso).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }));
  const initials = (name) => name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const fullName = (p) => `${p.name} ${p.last}`;
  function avatar(p, cls = '') {
    if (p && p.img) return `<img class="av ${cls}" src="img/pro-${String(p.img).padStart(2, '0')}-a.webp" alt="" loading="lazy">`;
    const n = p ? (p.last !== undefined ? fullName(p) : p.name) : '?';
    return `<span class="av ini ${cls}" aria-hidden="true">${esc(initials(n))}</span>`;
  }
  function stars(r, cls = '') {
    const row = Array.from({ length: 5 }, () => ic('i-star')).join('');
    return `<span class="stars ${cls}" role="img" aria-label="${String(r).replace('.', ',')} de 5"><span class="s-base">${row}</span><span class="s-top" style="width:${(r / 5) * 100}%">${row}</span></span>`;
  }
  const chip = (status) => `<span class="chip st-${status}">${STATUS[status]}</span>`;
  const work = (n) => `img/work-${String(n).padStart(2, '0')}.webp`;
  const activeBookings = (pred) => st.bookings.filter((b) => D.isActive(b) && pred(b)).sort((a, b) => (a.date + D.hhmm(a.start)).localeCompare(b.date + D.hhmm(b.start)));
  const proEarnings = (pro) => {
    const done = st.bookings.filter((b) => b.proId === pro.id && b.status === 'done');
    const month = D.isoDate(now()).slice(0, 7);
    return { total: done.reduce((s, b) => s + b.proNet, 0), month: done.filter((b) => b.date.startsWith(month)).reduce((s, b) => s + b.proNet, 0), count: done.length };
  };

  // ---------- navegación ----------
  const HOME = { client: 'c-home', pro: 'p-home' };
  function go(view, push = true) { if (push) ui.stack.push(ui.view); ui.view = view; closeSheet(); render(); }
  function tab(view) { ui.stack = []; ui.view = view; closeSheet(); render(); }
  function back() { ui.view = ui.stack.pop() || (st.session ? HOME[st.session.role] : 'auth'); closeSheet(); render(); }
  function loginAs(acc) {
    st.session = { role: acc.role, uid: acc.uid }; save();
    ui.stack = []; ui.view = HOME[acc.role] || 'admin';
    toast(acc.role === 'admin' ? 'Sesión iniciada en el panel' : `Hola, ${(me() || {}).name || ''}`.trim());
    render();
  }
  function logout() { st.session = null; save(); ui.stack = []; ui.view = 'auth'; ui.authTab = 'in'; render(); }

  // ---------- vistas: acceso ----------
  const V = {};
  V.splash = () => `
    <div class="splash">
      <div class="splash-photo" style="background-image:url(img/hero.webp)" aria-hidden="true"></div>
      <div class="splash-in">
        <img src="icon.svg" alt="" width="64" height="64" class="splash-icon">
        <h1 class="wordmark xl">Styluxe</h1>
        <p class="splash-tag">Belleza de salón, <em>en tu casa.</em></p>
        <p class="splash-sub">Barberos, estilistas y manicuristas certificados, a domicilio o en su local.</p>
        <button class="btn primary block lg" data-act="start" id="btn-start">Comenzar</button>
        ${RICORP}
      </div>
    </div>`;

  function demoBox() {
    return `<div class="demo-box"><p class="demo-title">${ic('i-spark')} Entrar al demo</p>
      <div class="demo-grid">${window.STYLUXE_ACCOUNTS.map((a) => `<button class="demo-acc" data-act="demo" data-email="${a.email}"><b>${a.label}</b><small>${esc(a.who)}</small></button>`).join('')}</div>
      <p class="fine">Contraseña de todas las cuentas: <b>demo2026</b></p></div>`;
  }
  const socialBtns = () => `<div class="divider"><span>o continúa con</span></div>
    <div class="social"><button class="btn social-btn" data-act="social" data-p="Google">${ic('i-google')}Google</button><button class="btn social-btn" data-act="social" data-p="Facebook">${ic('i-facebook')}Facebook</button></div>`;

  V.auth = () => `
    <div class="auth">
      <div class="auth-head"><img src="icon.svg" alt="" width="40" height="40"><span class="wordmark">Styluxe</span></div>
      <h2 class="display">Tu próximo corte,<br><em>donde tú estés.</em></h2>
      <div class="seg" role="tablist" aria-label="Acceso">
        <button role="tab" class="seg-b${ui.authTab === 'in' ? ' on' : ''}" aria-selected="${ui.authTab === 'in'}" data-act="auth-tab" data-t="in" id="tab-in">Entrar</button>
        <button role="tab" class="seg-b${ui.authTab === 'up' ? ' on' : ''}" aria-selected="${ui.authTab === 'up'}" data-act="auth-tab" data-t="up" id="tab-up">Registrarse</button>
      </div>
      ${ui.authTab === 'in' ? `
        <button class="remembered" data-act="use-remembered" id="remembered">
          <span class="av ini">VS</span><span class="rem-t"><small>Continuar</small><span>Usando <b>hello@styluxe.cl</b></span></span>${ic('i-next')}
        </button>
        <button class="btn dark block" data-act="go" data-v="email" id="btn-email">${ic('i-mail')}Entrar con correo</button>
        ${socialBtns()}
        <button class="link rose" data-act="go" data-v="forgot" id="forgot">¿Olvidaste tu contraseña?</button>`
      : `
        <p class="auth-note">Usando <b>hello@styluxe.cl</b> u otro correo, crea tu cuenta en un minuto.</p>
        <form class="form" data-form="register" novalidate>
          <label>Nombre y apellido<input name="name" autocomplete="name" placeholder="Valentina Soto"></label>
          <label>Correo<input name="email" type="email" autocomplete="email" placeholder="tu@correo.cl"></label>
          <label>Contraseña<input name="password" type="password" autocomplete="new-password" placeholder="Mínimo 8 caracteres"></label>
          <fieldset class="role-pick"><legend>Quiero</legend>
            <label class="rp"><input type="radio" name="role" value="client" checked><span>${ic('i-search')}Reservar servicios</span></label>
            <label class="rp"><input type="radio" name="role" value="pro"><span>${ic('i-barber')}Ofrecer mis servicios</span></label>
          </fieldset>
          <label class="pro-only">Especialidad<select name="cat">${Object.entries(CATS).map(([k, c]) => `<option value="${k}">${c.label}</option>`).join('')}</select></label>
          <p class="err" id="reg-err" role="alert" hidden></p>
          <button class="btn primary block" id="btn-register">Crear cuenta</button>
        </form>
        ${socialBtns()}`}
      ${demoBox()}
      ${RICORP}
    </div>`;

  V.email = () => `
    <div class="auth step">
      <button class="icon-btn" data-act="back" aria-label="Volver">${ic('i-back')}</button>
      <h2 class="display">¿Cuál es tu correo electrónico?</h2>
      <p class="muted">Te pediremos la contraseña en el siguiente paso.</p>
      <form class="form" data-form="email" novalidate>
        <label class="sr-only" for="f-email">Correo</label>
        <input id="f-email" name="email" type="email" autocomplete="username" placeholder="tu@correo.cl" value="${esc(ui.email)}">
        <p class="err" id="email-err" role="alert" hidden></p>
        <button class="btn primary block" id="btn-email-next">Continuar</button>
      </form>
    </div>`;

  V.password = () => {
    const acc = accounts().find((a) => a.email === ui.email);
    return `
    <div class="auth step">
      <button class="icon-btn" data-act="back" aria-label="Volver">${ic('i-back')}</button>
      <h2 class="display">Hola${acc ? ', ' + esc((acc.who || acc.name || '').split(',')[0]) : ''}</h2>
      <p class="muted">Entrando como <b>${esc(ui.email)}</b></p>
      <form class="form" data-form="password" novalidate>
        <label>Contraseña<input id="f-pass" name="password" type="password" autocomplete="current-password" placeholder="••••••••"></label>
        <p class="err" id="pass-err" role="alert" hidden></p>
        <button class="btn primary block" id="btn-login">Entrar</button>
      </form>
      <button class="link rose" data-act="go" data-v="forgot">¿Olvidaste tu contraseña?</button>
    </div>`;
  };

  V.forgot = () => `
    <div class="auth step">
      <button class="icon-btn" data-act="back" aria-label="Volver">${ic('i-back')}</button>
      <h2 class="display">Recupera tu acceso</h2>
      <p class="muted">Escribe tu correo y te enviaremos un enlace para crear una contraseña nueva.</p>
      <form class="form" data-form="forgot" novalidate>
        <label>Correo<input name="email" type="email" placeholder="tu@correo.cl"></label>
        <p class="err" id="forgot-err" role="alert" hidden></p>
        <button class="btn primary block">Enviar enlace</button>
      </form>
    </div>`;

  // ---------- vistas: cliente ----------
  function nextFor(clientId) { return activeBookings((b) => b.clientId === clientId)[0]; }
  function apptCard(b, dark = true) {
    const pro = proById(b.proId);
    return `<button class="appt${dark ? ' dark' : ''}" data-act="open-receipt" data-id="${b.id}" id="next-appt">
      <span class="appt-time"><b>${D.hhmm(b.start)}</b><small>${fmtDay(b.date)}</small></span>
      <span class="appt-body"><span class="appt-svc">${esc(b.serviceName)}</span><span class="appt-pro">${avatar(pro, 'xs')}${esc(fullName(pro))}</span>
      <span class="appt-meta">${ic(b.mode === 'home' ? 'i-house' : 'i-store')}${b.mode === 'home' ? 'A domicilio' : 'En el local'} · ${chip(b.status)}</span></span>
    </button>`;
  }
  function emptyState(n, title, text, cta = '') {
    return `<div class="empty"><img src="img/empty-${n}.webp" alt="" width="132" height="132" loading="lazy"><b>${title}</b><p>${text}</p>${cta}</div>`;
  }

  V['c-home'] = () => {
    const c = me(); const nb = nextFor(c.id);
    const near = D.searchPros(st.pros, { sort: 'near' }).slice(0, 6);
    return `
    <header class="c-top">
      <div>${avatar({ name: c.name })}<span><small>Hola,</small><b>${esc(c.name.split(' ')[0])}</b></span></div>
      <button class="icon-btn" data-act="tab" data-v="c-search" aria-label="Buscar">${ic('i-search')}</button>
    </header>
    <div class="mode-toggle" role="radiogroup" aria-label="Modalidad">
      <button role="radio" aria-checked="${ui.mode === 'home'}" class="mt${ui.mode === 'home' ? ' on' : ''}" data-act="mode" data-m="home">${ic('i-house')}A domicilio</button>
      <button role="radio" aria-checked="${ui.mode === 'studio'}" class="mt${ui.mode === 'studio' ? ' on' : ''}" data-act="mode" data-m="studio">${ic('i-store')}En el local</button>
    </div>
    <section class="sec"><h3 class="h3">Tu próxima cita</h3>
      ${nb ? apptCard(nb) : emptyState(1, 'Aún no tienes citas', 'Elige un servicio y reserva en menos de un minuto.')}
    </section>
    <section class="promo" style="background-image:linear-gradient(90deg,rgba(23,17,15,.92) 0%,rgba(23,17,15,.55) 60%,rgba(23,17,15,.1)),url(img/hero.webp)">
      <p class="eyebrow light">Styluxe a domicilio</p><p class="promo-t">Traslado desde <em>${clp(2000)}</em></p><p class="promo-s">Profesionales certificados, con todo su equipo.</p>
    </section>
    <section class="sec"><h3 class="h3 serif">¿Qué necesitas?</h3>
      <div class="cats">${Object.entries(CATS).map(([k, cat], i) => `<button class="cat" data-act="pick-cat" data-cat="${k}" id="cat-${k}">
        <img src="${work([5, 10, 1][i])}" alt="" loading="lazy"><span class="cat-ic">${ic(cat.icon)}</span><b>${cat.label}</b></button>`).join('')}</div>
    </section>
    <section class="sec"><div class="sec-h"><h3 class="h3">Cerca de ti</h3><button class="link" data-act="tab" data-v="c-search">Ver mapa</button></div>
      <div class="hscroll">${near.map((p) => `<button class="mini-pro" data-act="open-pro" data-id="${p.id}">
        <img src="img/pro-${String(p.img).padStart(2, '0')}.webp" alt="" loading="lazy"><span class="mp-b"><b>${esc(p.name)}</b><small>${esc(p.role)}</small>
        <span class="mp-m">${ic('i-star', 'fill')} ${D.rating(p.reviews).toFixed(1).replace('.', ',')} · ${String(p.km).replace('.', ',')} km</span></span></button>`).join('')}</div>
    </section>`;
  };

  function mapSVG(points, { route = null, h = 230 } = {}) {
    const W = 390, H = h, cx = W / 2, cy = H / 2;
    const pos = (p) => { const a = (p.angle * Math.PI) / 180; return [Math.max(22, Math.min(W - 22, cx + Math.cos(a) * p.km * 17)), Math.max(22, Math.min(H - 22, cy + Math.sin(a) * p.km * 10))]; };
    let streets = '';
    for (let i = -4; i < 14; i++) streets += `<path d="M${i * 38 - 40} -10 L${i * 38 + 60} ${H + 10}" class="st-minor"/>`;
    for (let j = 0; j < 9; j++) streets += `<path d="M-10 ${j * 32 + 6} L${W + 10} ${j * 32 - 18}" class="st-minor"/>`;
    const pins = points.map((p) => { const [x, y] = pos(p); return `<g class="pin" data-act="open-pro" data-id="${p.id}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" role="button" aria-label="${esc(fullName(p))}">
      <circle r="17" class="pin-ring"/><clipPath id="cp-${p.id}"><circle r="14"/></clipPath>
      <image href="img/pro-${String(p.img).padStart(2, '0')}-a.webp" x="-14" y="-14" width="28" height="28" clip-path="url(#cp-${p.id})"/></g>`; }).join('');
    let routeSvg = '';
    if (route) { const [x, y] = pos(route); routeSvg = `<path d="M${cx} ${cy} C ${cx + 40} ${cy - 30}, ${x - 40} ${y + 30}, ${x} ${y}" class="route"/><g transform="translate(${x} ${y})"><circle r="11" class="dest"/><circle r="4" fill="#fff"/></g>`; }
    return `<svg class="map" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-label="Mapa de profesionales cercanos" role="img">
      <rect width="${W}" height="${H}" class="m-bg"/>
      <path d="M0 ${H * 0.72} C 90 ${H * 0.6}, 160 ${H * 0.82}, 250 ${H * 0.64} S 360 ${H * 0.5}, ${W} ${H * 0.56}" class="river"/>
      <path d="M40 30 l70 -12 l18 46 l-74 14z" class="park"/><path d="M280 150 l60 -8 l10 38 l-64 10z" class="park"/>
      ${streets}
      <path d="M-10 ${cy + 18} L${W + 10} ${cy - 40}" class="st-major"/><path d="M${cx - 60} -10 L${cx + 40} ${H + 10}" class="st-major"/>
      ${routeSvg}
      <g transform="translate(${cx} ${cy})"><circle r="22" class="me-pulse"/><circle r="8" class="me"/></g>
      ${pins}
    </svg>`;
  }

  function proCard(p) {
    const home = D.canHome(p), studio = D.canStudio(p);
    return `<li><button class="pro-card" data-act="open-pro" data-id="${p.id}">
      <img src="img/pro-${String(p.img).padStart(2, '0')}.webp" alt="" class="pc-img" loading="lazy">
      <span class="pc-b"><span class="pc-top"><b class="pc-name">${esc(fullName(p))}</b><small class="pc-km">${String(p.km).replace('.', ',')} km</small></span>
        <small class="pc-role">${esc(p.role)}</small>
        <span class="pc-rate">${stars(D.rating(p.reviews))}<small>${D.rating(p.reviews).toFixed(1).replace('.', ',')} (${p.reviews.length})</small></span>
        <span class="pc-tags">${home ? `<span class="tag">${ic('i-house')}Domicilio</span>` : ''}${studio ? `<span class="tag">${ic('i-store')}Local</span>` : ''}<span class="pc-from">desde <b>${clp(D.fromPrice(p, ui.cat))}</b></span></span>
      </span></button></li>`;
  }

  function searchResults() { return D.searchPros(st.pros, { cat: ui.cat, q: ui.q, sort: ui.sort }); }
  function renderResults() {
    const list = searchResults();
    const box = $('#results'); if (!box) return;
    $('#map-box').innerHTML = mapSVG(list);
    $('#count').textContent = `${list.length} ${list.length === 1 ? 'profesional' : 'profesionales'}`;
    box.innerHTML = list.length ? list.map(proCard).join('') : `<li>${emptyState(2, 'Sin resultados', 'Prueba con otra categoría o busca por nombre o ID (STX-0001).')}</li>`;
  }

  V['c-search'] = () => `
    <header class="bar"><h2 class="bar-t serif">${ui.cat ? CATS[ui.cat].label : 'Explorar'}</h2></header>
    <div class="search-wrap">
      <label class="search">${ic('i-search')}<input id="q" type="search" placeholder="Busca por nombre o ID" value="${esc(ui.q)}" aria-label="Buscar por nombre o ID" data-input="q"></label>
      <div class="chips-row" role="group" aria-label="Categoría">
        <button class="fchip${!ui.cat ? ' on' : ''}" data-act="set-cat" data-cat="">Todas</button>
        ${Object.entries(CATS).map(([k, c]) => `<button class="fchip${ui.cat === k ? ' on' : ''}" data-act="set-cat" data-cat="${k}">${ic(c.icon)}${c.short}</button>`).join('')}
      </div>
    </div>
    <div class="map-box" id="map-box"></div>
    <div class="list-h"><b id="count"></b>
      <label class="sort">Ordenar<select id="sort" data-input="sort"><option value="near"${ui.sort === 'near' ? ' selected' : ''}>Más cerca</option><option value="rating"${ui.sort === 'rating' ? ' selected' : ''}>Mejor valorados</option></select></label></div>
    <ul class="pro-list" id="results"></ul>`;

  V['c-pro'] = () => {
    const p = proById(ui.proId); const r = D.rating(p.reviews);
    const svcs = p.services.filter((s) => s.active);
    return `
    <div class="pro-hero" style="background-image:linear-gradient(180deg,rgba(23,17,15,.1) 30%,rgba(23,17,15,.95)),url(img/pro-${String(p.img).padStart(2, '0')}.webp)">
      <button class="icon-btn glass" data-act="back" aria-label="Volver">${ic('i-back')}</button>
      <div class="ph-b"><span class="verified">${ic('i-shield')}Certificado · ${p.id}</span><h2 class="ph-name">${esc(p.name)} <em>${esc(p.last)}</em></h2><p>${esc(p.role)}</p></div>
    </div>
    <div class="stats">
      <div><b id="pro-rating">${r.toFixed(1).replace('.', ',')}</b>${stars(r, 'sm')}</div>
      <div><b id="pro-satisfied">${D.satisfied(p.reviews)}</b><small>Clientes satisfechos</small></div>
      <button data-act="reviews" id="pro-comments"><b>${p.reviews.length}</b><small>Comentarios</small></button>
    </div>
    <p class="bio">${esc(p.bio)}</p>
    <section class="sec"><h3 class="h3">Galería</h3><div class="gallery hscroll">${p.gallery.map((g) => `<img src="${typeof g === 'number' ? work(g) : g}" alt="Trabajo de ${esc(p.name)}" loading="lazy">`).join('')}</div></section>
    <section class="sec"><h3 class="h3">Habilidades</h3><ul class="skills">${p.skills.map((s) => `<li><span class="sk-ic">${ic(CATS[s.cat].icon)}</span><span>${esc(s.label)}</span>${stars(s.stars, 'sm')}</li>`).join('')}</ul></section>
    <section class="sec"><h3 class="h3">Títulos</h3><ul class="titles">${p.titles.map((t, i) => `<li>${ic('i-cert')}<span><b>${esc(t.name)}</b><small>${esc(t.issuer)} · ${t.year}</small></span><button class="link" data-act="view-title" data-i="${i}" data-id="${p.id}">Ver</button></li>`).join('')}</ul></section>
    <section class="sec"><h3 class="h3">Servicios</h3><ul class="svc-list" id="pro-services">${svcs.map((s) => `<li><span><b>${esc(s.name)}</b><small>${CATS[s.cat].short} · ${s.duration} min</small></span><span class="price"><small>Tarifa fija</small>${clp(s.price)}</span></li>`).join('')}</ul></section>
    <section class="sec"><h3 class="h3">Dónde atiende</h3><ul class="where">
      <li class="${D.canHome(p) ? '' : 'off'}">${ic('i-house')}<span><b>A domicilio</b><small>${D.canHome(p) ? `Cubre ${p.radius} km · estás a ${String(p.km).replace('.', ',')} km` : `Fuera de su cobertura (${p.radius} km; estás a ${String(p.km).replace('.', ',')} km)`}</small></span></li>
      ${p.studio ? `<li>${ic('i-store')}<span><b>${esc(p.studio.name)}</b><small>${esc(p.studio.address)}</small></span></li>` : ''}
    </ul></section>
    <div class="sticky-cta"><button class="btn primary block lg" data-act="book" id="btn-book">Reservar cita</button></div>`;
  };

  V['c-reviews'] = () => {
    const p = proById(ui.proId);
    return `<header class="bar">${backBtn()}<h2 class="bar-t">Comentarios</h2></header>
      <div class="rev-head">${avatar(p, 'lg')}<b>${esc(fullName(p))}</b>${stars(D.rating(p.reviews))}</div>
      ${reviewsList(p.reviews)}`;
  };
  function reviewsList(reviews) {
    if (!reviews.length) return emptyState(4, 'Todavía no hay comentarios', 'Las reseñas aparecen cuando un cliente califica un servicio realizado.');
    return `<ul class="reviews">${[...reviews].sort((a, b) => b.date.localeCompare(a.date)).map((r) => `<li><span class="av ini sm">${esc(initials(r.by))}</span><span class="rv-b"><span class="rv-top"><b>${esc(r.by)}</b><small>${fmtDay(r.date)}</small></span>${stars(r.stars, 'sm')}<p>${esc(r.text)}</p></span><span class="rv-cat">${ic(CATS[r.cat] ? CATS[r.cat].icon : 'i-star')}</span></li>`).join('')}</ul>`;
  }
  const backBtn = () => `<button class="icon-btn" data-act="back" aria-label="Volver">${ic('i-back')}</button>`;

  // ---------- reserva ----------
  function startBooking() {
    const p = proById(ui.proId);
    const mode = ui.mode === 'home' && D.canHome(p) ? 'home' : D.canStudio(p) ? 'studio' : 'home';
    const t = now();
    ui.book = { proId: p.id, step: 1, serviceId: null, mode, address: me().address, date: null, start: null, payment: 'Tarjeta', month: `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}` };
    go('c-book');
  }
  const bookSvc = () => proById(ui.book.proId).services.find((s) => s.id === ui.book.serviceId);

  function calendar(p, svc) {
    const [y, m] = ui.book.month.split('-').map(Number);
    const first = new Date(y, m - 1, 1); const days = new Date(y, m, 0).getDate();
    const lead = (first.getDay() + 6) % 7; const today = D.isoDate(now());
    const t = now(); const curMonth = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span></span>';
    for (let d = 1; d <= days; d++) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const past = iso < today;
      const ok = !past && D.dayAvailable(p, iso, svc.duration, st.bookings, now());
      cells += `<button class="day${past ? ' past' : ok ? '' : ' off'}${ui.book.date === iso ? ' on' : ''}" data-act="pick-day" data-date="${iso}" ${ok ? '' : 'disabled'} aria-label="${fmtLong(iso)}${ok ? '' : ' (no disponible)'}">${d}</button>`;
    }
    const label = cap(first.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' }));
    return `<div class="cal"><div class="cal-h"><button class="icon-btn" data-act="month" data-d="-1" aria-label="Mes anterior" ${ui.book.month <= curMonth ? 'disabled' : ''}>${ic('i-back')}</button><b>${label}</b><button class="icon-btn" data-act="month" data-d="1" aria-label="Mes siguiente">${ic('i-next')}</button></div>
      <div class="cal-w">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((w) => `<span>${w}</span>`).join('')}</div><div class="cal-g" id="cal-grid">${cells}</div>
      <p class="legend"><i class="lg-off"></i>Los días en rojo no están disponibles</p></div>`;
  }

  V['c-book'] = () => {
    const b = ui.book; const p = proById(b.proId); const svc = bookSvc();
    const steps = ['Servicio', 'Lugar', 'Fecha', 'Confirmar'];
    const head = `<header class="bar">${b.step === 1 ? backBtn() : `<button class="icon-btn" data-act="book-step" data-d="-1" aria-label="Paso anterior">${ic('i-back')}</button>`}<h2 class="bar-t">Reservar con ${esc(p.name)}</h2></header>
      <ol class="steps" aria-label="Pasos">${steps.map((s, i) => `<li class="${i + 1 < b.step ? 'done' : i + 1 === b.step ? 'on' : ''}"><i>${i + 1 < b.step ? ic('i-check') : i + 1}</i>${s}</li>`).join('')}</ol>`;
    let body = '', next = '';
    if (b.step === 1) {
      body = `<h3 class="q serif">¿Qué servicio quieres?</h3><div class="opts" role="radiogroup">${p.services.filter((s) => s.active).map((s) => `
        <button role="radio" aria-checked="${b.serviceId === s.id}" class="opt${b.serviceId === s.id ? ' on' : ''}" data-act="pick-svc" data-id="${s.id}">
          <span class="opt-ic">${ic(CATS[s.cat].icon)}</span><span class="opt-b"><b>${esc(s.name)}</b><small>${s.duration} min · tarifa fija</small></span><span class="opt-p">${clp(s.price)}</span></button>`).join('')}</div>`;
      next = `<button class="btn primary block" data-act="book-step" data-d="1" id="book-next" ${b.serviceId ? '' : 'disabled'}>Continuar</button>`;
    } else if (b.step === 2) {
      const home = D.canHome(p), studio = D.canStudio(p);
      const fee = D.travelFee(p.km, 'home');
      body = `<h3 class="q serif">¿Dónde te atendemos?</h3><div class="opts" role="radiogroup">
        ${home ? `<button role="radio" aria-checked="${b.mode === 'home'}" class="opt${b.mode === 'home' ? ' on' : ''}" data-act="pick-mode" data-m="home" id="mode-home"><span class="opt-ic">${ic('i-house')}</span><span class="opt-b"><b>A domicilio</b><small>Estás a ${String(p.km).replace('.', ',')} km · traslado</small></span><span class="opt-p" id="travel-fee">${clp(fee)}</span></button>` : ''}
        ${studio ? `<button role="radio" aria-checked="${b.mode === 'studio'}" class="opt${b.mode === 'studio' ? ' on' : ''}" data-act="pick-mode" data-m="studio" id="mode-studio"><span class="opt-ic">${ic('i-store')}</span><span class="opt-b"><b>${esc(p.studio.name)}</b><small>${esc(p.studio.address)}</small></span><span class="opt-p">Sin traslado</span></button>` : ''}
      </div>
      ${!home ? `<p class="note" id="no-home">${ic('i-pin')}<span>${esc(p.name)} cubre ${p.radius} km y estás a ${String(p.km).replace('.', ',')} km: por ahora solo atiende en su local.</span></p>` : ''}
      ${b.mode === 'home' && home ? `<label class="field">Dirección<input id="addr" data-input="addr" value="${esc(b.address)}" placeholder="Calle, número, depto"></label>` : ''}`;
      next = `<button class="btn primary block" data-act="book-step" data-d="1" id="book-next" ${b.mode === 'home' && !home ? 'disabled' : ''}>Continuar</button>`;
    } else if (b.step === 3) {
      const slots = b.date ? D.freeSlots(p, b.date, svc.duration, st.bookings, now()) : [];
      body = `<h3 class="q serif">Elige día y hora</h3>${calendar(p, svc)}
        ${b.date ? `<h4 class="h4">${fmtLong(b.date)}</h4><div class="slots" id="slots">${slots.map((t) => `<button class="slot${b.start === t ? ' on' : ''}" data-act="pick-slot" data-t="${t}">${D.hhmm(t)}</button>`).join('')}</div>` : '<p class="muted center">Toca un día disponible para ver las horas.</p>'}`;
      next = `<button class="btn primary block" data-act="book-step" data-d="1" id="book-next" ${b.date && b.start !== null ? '' : 'disabled'}>Continuar</button>`;
    } else {
      const q = D.quote(svc.price, p.km, b.mode);
      body = `<h3 class="q serif">Revisa tu reserva</h3>
        <div class="summary">
          <div class="sum-pro">${avatar(p)}<span><b>${esc(fullName(p))}</b><small>${esc(svc.name)} · ${svc.duration} min</small></span></div>
          <dl>
            <div><dt>${ic('i-cal')}Fecha</dt><dd>${fmtLong(b.date)}</dd></div>
            <div><dt>${ic('i-clock')}Hora</dt><dd>${D.hhmm(b.start)}</dd></div>
            <div><dt>${ic(b.mode === 'home' ? 'i-house' : 'i-store')}Lugar</dt><dd>${esc(b.mode === 'home' ? b.address : p.studio.address)}</dd></div>
          </dl>
          <dl class="money">
            <div><dt>Servicio</dt><dd id="sum-price">${clp(q.price)}</dd></div>
            <div><dt>Traslado</dt><dd id="sum-travel">${clp(q.travel)}</dd></div>
            <div class="grand"><dt>Total</dt><dd id="sum-total">${clp(q.total)}</dd></div>
          </dl>
        </div>
        <fieldset class="pay"><legend>Medio de pago</legend>
          ${['Tarjeta', 'Efectivo'].map((m) => `<label class="rp"><input type="radio" name="pay" value="${m}" data-input="pay" ${b.payment === m ? 'checked' : ''}><span>${ic(m === 'Tarjeta' ? 'i-wallet' : 'i-cash')}${m === 'Tarjeta' ? 'Tarjeta •••• 4242' : 'Efectivo al profesional'}</span></label>`).join('')}
        </fieldset>
        <p class="fine center">Pago de demostración: no se realiza ningún cobro.</p>
        <p class="err" id="book-err" role="alert" hidden></p>`;
      next = `<button class="btn primary block lg" data-act="confirm-book" id="book-confirm">Confirmar · ${clp(q.total)}</button>`;
    }
    return `${head}<div class="book-body">${body}</div><div class="sticky-cta">${next}</div>`;
  };

  function confirmBooking() {
    const b = ui.book; const p = proById(b.proId); const svc = bookSvc(); const c = me();
    const err = $('#book-err');
    if (!D.isListed(p) || !svc.active) { err.textContent = 'Este profesional o servicio ya no está disponible.'; err.hidden = false; return; }
    if (!D.freeSlots(p, b.date, svc.duration, st.bookings, now()).includes(b.start)) { err.textContent = 'Esa hora se acaba de ocupar. Elige otra.'; err.hidden = false; return; }
    if (b.mode === 'home' && (!D.canHome(p) || !b.address.trim())) { err.textContent = 'Revisa la dirección del servicio.'; err.hidden = false; return; }
    const q = D.quote(svc.price, p.km, b.mode);
    const booking = { id: 'R-' + String(st.seq++).padStart(5, '0'), clientId: c.id, clientName: c.name, proId: p.id, serviceId: svc.id, serviceName: svc.name, cat: svc.cat,
      duration: svc.duration, mode: b.mode, address: b.mode === 'home' ? b.address.trim() : p.studio.address, date: b.date, start: b.start, status: 'pending', payment: b.payment, ...q, review: null, createdAt: new Date().toISOString() };
    st.bookings.push(booking); save();
    ui.lastBooking = booking.id;
    openSheet(`<div class="done-sheet"><span class="done-ic">${ic('i-check')}</span><h3 class="serif">Tu cita fue creada</h3>
      <p>${esc(svc.name)} con ${esc(p.name)} · ${fmtLong(b.date)}, ${D.hhmm(b.start)}.</p><p class="muted">Queda <b>pendiente</b> hasta que ${esc(p.name)} la acepte. Te avisaremos.</p>
      <button class="btn primary block" data-act="booked-ok" id="booked-ok">Aceptar</button></div>`, { dismiss: false });
  }

  V['c-appts'] = () => {
    const c = me();
    const mine = st.bookings.filter((b) => b.clientId === c.id);
    const upcoming = mine.filter(D.isActive).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    const history = mine.filter((b) => !D.isActive(b)).sort((a, b) => b.date.localeCompare(a.date));
    const list = ui.apptTab === 'next' ? upcoming : history;
    return `<header class="bar"><h2 class="bar-t serif">Mis citas</h2></header>
      <div class="seg in-bar" role="tablist"><button role="tab" class="seg-b${ui.apptTab === 'next' ? ' on' : ''}" data-act="appt-tab" data-t="next" id="appt-next">Próximas (${upcoming.length})</button><button role="tab" class="seg-b${ui.apptTab === 'hist' ? ' on' : ''}" data-act="appt-tab" data-t="hist" id="appt-hist">Historial</button></div>
      ${list.length ? `<ul class="bookings" id="bookings">${list.map((b) => clientBookingRow(b)).join('')}</ul>` : emptyState(1, ui.apptTab === 'next' ? 'No tienes citas próximas' : 'Sin historial todavía', 'Cuando reserves, tus citas aparecen aquí.', `<button class="btn dark" data-act="tab" data-v="c-search">Buscar profesional</button>`)}`;
  };
  function clientBookingRow(b) {
    const p = proById(b.proId);
    const cancel = D.canCancel(b, now());
    let actions = '';
    if (D.isActive(b)) actions = cancel ? `<button class="btn ghost sm" data-act="cancel" data-id="${b.id}">Cancelar</button>` : '<small class="muted">Ya no se puede cancelar (menos de 2 h)</small>';
    if (b.review) actions = `<span class="rated">Tu calificación ${stars(b.review.stars, 'sm')}</span>`;
    if (D.canRate(b)) actions = `<button class="btn primary sm" data-act="rate" data-id="${b.id}">Calificar</button>`;
    return `<li class="bk" data-id="${b.id}" data-status="${b.status}">
      <span class="bk-date"><b>${D.parseDate(b.date).getDate()}</b><small>${D.parseDate(b.date).toLocaleDateString('es-CL', { month: 'short' }).replace('.', '')}</small></span>
      <span class="bk-b"><span class="bk-top"><b>${esc(b.serviceName)}</b>${chip(b.status)}</span>
        <small>${esc(fullName(p))} · ${D.hhmm(b.start)} · ${b.mode === 'home' ? 'A domicilio' : 'En el local'}</small>
        <span class="bk-foot"><b>${clp(b.total)}</b><span class="bk-act">${actions}<button class="link" data-act="open-receipt" data-id="${b.id}">Comprobante</button></span></span></span></li>`;
  }

  V['c-profile'] = () => {
    const c = me();
    return `<header class="bar"><h2 class="bar-t serif">Perfil</h2></header>
      <div class="me-card">${avatar({ name: c.name }, 'lg')}<b>${esc(c.name)}</b><small>${esc(c.email)}</small></div>
      <ul class="menu">
        <li>${ic('i-pin')}<span><small>Dirección</small>${esc(c.address)}</span></li>
        <li>${ic('i-phone')}<span><small>Teléfono</small>+56 ${esc(c.phone || '')}</span></li>
        <li><button data-act="tab" data-v="c-appts">${ic('i-cal')}<span>Mis citas</span>${ic('i-next')}</button></li>
        <li><button data-act="reset">${ic('i-refresh')}<span>Reiniciar demo</span>${ic('i-next')}</button></li>
        <li><button data-act="logout" id="logout">${ic('i-out')}<span>Cerrar sesión</span>${ic('i-next')}</button></li>
      </ul>
      <div class="foot-sign">${RICORP}</div>`;
  };

  // ---------- vistas: profesional ----------
  function proHeader(p) {
    return `<header class="c-top"><div>${avatar(p)}<span><small>Hola,</small><b>${esc(p.name)}</b></span></div><span class="chip pst-${p.status}" id="pro-status">${PRO_STATUS[p.status]}</span></header>`;
  }
  function certCard(p) {
    if (p.status === 'pending') return `<section class="cert-card wait" id="cert-card"><img src="img/empty-3.webp" alt="" width="120" height="120"><b>En revisión</b><p>Recibimos tus títulos. El equipo de Styluxe los revisa en 24 a 48 horas; cuando te aprueben aparecerás en las búsquedas.</p><ul class="titles">${p.titles.map((t) => `<li>${ic('i-cert')}<span><b>${esc(t.name)}</b><small>${esc(t.issuer)} · ${t.year}</small></span></li>`).join('')}</ul></section>`;
    return `<section class="cert-card" id="cert-card"><img src="img/empty-3.webp" alt="" width="120" height="120">
      <b>Debes subir tus certificaciones y esperar a que sean aprobadas.</b>
      ${p.status === 'rejected' ? `<p class="err">Motivo del rechazo: ${esc(p.rejectReason || '')}</p>` : '<p>Mientras tanto puedes armar tu perfil, tus servicios y tu galería.</p>'}
      <button class="btn primary block" data-act="upload-title" id="btn-upload">${ic('i-upload')}Subir certificación</button></section>`;
  }
  function requestRow(b) {
    return `<li class="req" data-id="${b.id}"><div class="req-top">${avatar({ name: b.clientName }, 'sm')}<span><b>${esc(b.clientName)}</b><small>${esc(b.serviceName)}</small></span><span class="req-net"><small>Recibes</small>${clp(b.proNet)}</span></div>
      <p class="req-meta">${ic('i-cal')}${fmtDay(b.date)} · ${D.hhmm(b.start)}<span>${ic(b.mode === 'home' ? 'i-house' : 'i-store')}${b.mode === 'home' ? esc(b.address) : 'En tu local'}</span></p>
      <div class="req-act"><button class="btn ghost sm" data-act="reject" data-id="${b.id}">Rechazar</button><button class="btn primary sm" data-act="accept" data-id="${b.id}">Aceptar</button></div></li>`;
  }

  V['p-home'] = () => {
    const p = me();
    if (p.status !== 'approved') return `${proHeader(p)}${certCard(p)}
      <section class="sec"><h3 class="h3">Prepara tu perfil</h3><ul class="menu"><li><button data-act="tab" data-v="p-services">${ic('i-barber')}<span>Servicios y tarifas</span>${ic('i-next')}</button></li><li><button data-act="tab" data-v="p-profile">${ic('i-image')}<span>Galería y datos</span>${ic('i-next')}</button></li></ul></section>`;
    const e = proEarnings(p);
    const reqs = activeBookings((b) => b.proId === p.id && b.status === 'pending');
    const next = activeBookings((b) => b.proId === p.id && b.status === 'confirmed')[0];
    return `${proHeader(p)}
      <div class="kpis">
        <div class="kpi dark"><small>Ganancias del mes</small><b id="earn-month">${clp(e.month)}</b></div>
        <div class="kpi"><small>Total ganado</small><b id="earn-total" data-v="${e.total}">${clp(e.total)}</b></div>
        <div class="kpi"><small>Valoración</small><b>${D.rating(p.reviews).toFixed(1).replace('.', ',')}</b></div>
      </div>
      <section class="sec"><h3 class="h3">Próximo cliente</h3>${next ? `<button class="appt dark" data-act="open-booking" data-id="${next.id}"><span class="appt-time"><b>${D.hhmm(next.start)}</b><small>${fmtDay(next.date)}</small></span><span class="appt-body"><span class="appt-svc">${esc(next.serviceName)}</span><span class="appt-pro">${avatar({ name: next.clientName }, 'xs')}${esc(next.clientName)}</span><span class="appt-meta">${ic(next.mode === 'home' ? 'i-route' : 'i-store')}${next.mode === 'home' ? esc(next.address) : 'En tu local'}</span></span></button>` : emptyState(1, 'Sin clientes confirmados', 'Acepta solicitudes para llenar tu agenda.')}</section>
      <section class="sec"><div class="sec-h"><h3 class="h3">Solicitudes</h3><span class="count-pill" id="req-count">${reqs.length}</span></div>
        ${reqs.length ? `<ul class="reqs" id="requests">${reqs.map(requestRow).join('')}</ul>` : '<p class="muted">No tienes solicitudes pendientes.</p>'}</section>
      <p class="note">${ic('i-spark')}<span>Recuerda que de la tarifa que tú ofertes, el 10 % será para sostener Styluxe. El traslado es 100 % tuyo.</span></p>`;
  };

  V['p-agenda'] = () => {
    const p = me();
    const all = activeBookings((b) => b.proId === p.id);
    const days = [...new Set(all.map((b) => b.date))];
    const list = ui.agenda === 'all' ? all : all.filter((b) => b.date === ui.agenda);
    return `<header class="bar"><h2 class="bar-t serif">Próximos clientes</h2></header>
      <div class="chips-row pad" role="group" aria-label="Filtrar por fecha" id="date-filter"><button class="fchip${ui.agenda === 'all' ? ' on' : ''}" data-act="agenda" data-d="all">Todas</button>${days.map((d) => `<button class="fchip${ui.agenda === d ? ' on' : ''}" data-act="agenda" data-d="${d}">${fmtDay(d)}</button>`).join('')}</div>
      ${list.length ? `<ul class="agenda" id="agenda">${list.map((b) => `<li><button class="ag" data-act="open-booking" data-id="${b.id}">
        <span class="ag-t"><b>${D.hhmm(b.start)}</b><small>${fmtDay(b.date)}</small></span>${avatar({ name: b.clientName }, 'sm')}
        <span class="ag-b"><b>${esc(b.clientName)}</b><small>${esc(b.serviceName)} · ${b.mode === 'home' ? 'A domicilio' : 'En tu local'}</small></span>${chip(b.status)}</button></li>`).join('')}</ul>`
        : emptyState(1, p.status === 'approved' ? 'Agenda libre' : 'Tu agenda se activa al certificarte', p.status === 'approved' ? 'No hay clientes para esta fecha.' : 'Cuando el equipo apruebe tus títulos podrás recibir reservas.')}`;
  };

  V['p-booking'] = () => {
    const b = st.bookings.find((x) => x.id === ui.bookingId); const p = me();
    const c = clientById(b.clientId) || { name: b.clientName, phone: '' };
    const dest = { km: 6, angle: 28 };
    return `<header class="bar">${backBtn()}<h2 class="bar-t">Cliente</h2>${chip(b.status)}</header>
      <div class="client-card">${avatar({ name: c.name }, 'lg')}<b>${esc(c.name)}</b><small>+56 ${esc(c.phone || '')}</small></div>
      <div class="big-time"><b>${D.hhmm(b.start)}</b><span>${fmtLong(b.date)}</span><small>${esc(b.serviceName)} · ${b.duration} min</small></div>
      ${b.mode === 'home' ? `<div class="map-box route-box">${mapSVG([], { route: dest, h: 200 })}</div>
        <p class="addr">${ic('i-pin')}<span>${esc(b.address)}</span><a class="btn dark sm" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address)}" target="_blank" rel="noopener">${ic('i-route')}Cómo llegar</a></p>`
        : `<p class="addr">${ic('i-store')}<span>En tu local: ${esc(b.address || '')}</span></p>`}
      <dl class="money pad"><div><dt>Tarifa</dt><dd>${clp(b.price)}</dd></div><div><dt>Comisión Styluxe (10 %)</dt><dd>−${clp(b.commission)}</dd></div><div><dt>Traslado</dt><dd>${clp(b.travel)}</dd></div><div class="grand"><dt>Recibes</dt><dd id="bk-net">${clp(b.proNet)}</dd></div></dl>
      <div class="sticky-cta">${b.status === 'pending' ? `<div class="row2"><button class="btn ghost" data-act="reject" data-id="${b.id}">Rechazar</button><button class="btn primary" data-act="accept" data-id="${b.id}">Aceptar</button></div>`
        : b.status === 'confirmed' ? `<button class="btn primary block lg" data-act="complete" data-id="${b.id}" id="btn-complete">${ic('i-check')}Marcar como realizado</button>` : ''}</div>`;
  };

  V['p-services'] = () => {
    const p = me();
    const act = p.services.filter((s) => s.active), off = p.services.filter((s) => !s.active);
    const row = (s) => `<li class="ps" data-id="${s.id}"><span class="opt-ic">${ic(CATS[s.cat].icon)}</span><span class="ps-b"><b>${esc(s.name)}</b><small>${CATS[s.cat].short} · ${s.duration} min</small><small class="net">Recibes ${clp(s.price - D.commission(s.price))}</small></span>
      <span class="ps-p">${clp(s.price)}</span><span class="ps-a"><button class="icon-btn sm" data-act="edit-svc" data-id="${s.id}" aria-label="Editar ${esc(s.name)}">${ic('i-edit')}</button>
      <button class="toggle${s.active ? ' on' : ''}" role="switch" aria-checked="${s.active}" data-act="toggle-svc" data-id="${s.id}" aria-label="${s.active ? 'Desactivar' : 'Activar'} ${esc(s.name)}"><i></i></button></span></li>`;
    return `<header class="bar"><h2 class="bar-t serif">Tus servicios</h2><button class="icon-btn" data-act="add-svc" aria-label="Agregar servicio" id="btn-add-svc">${ic('i-plus')}</button></header>
      <p class="note">${ic('i-wallet')}<span>Recuerda que de la tarifa que tú ofertes, el 10 % será para sostener Styluxe.</span></p>
      <section class="sec"><h3 class="h3">Activos</h3>${act.length ? `<ul class="ps-list" id="svc-active">${act.map(row).join('')}</ul>` : '<p class="muted">No tienes servicios activos.</p>'}</section>
      <section class="sec"><h3 class="h3">Inactivos</h3>${off.length ? `<ul class="ps-list" id="svc-inactive">${off.map(row).join('')}</ul>` : '<p class="muted" id="svc-inactive">Ninguno.</p>'}</section>
      <div class="pad"><button class="btn dark block" data-act="add-svc">${ic('i-plus')}Agregar servicio</button></div>`;
  };

  V['p-profile'] = () => {
    const p = me();
    const WD = ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá'];
    return `<header class="bar"><h2 class="bar-t serif">Mi perfil</h2></header>
      <div class="me-card">${avatar(p, 'lg')}<b>${esc(fullName(p))}</b><small>${esc(p.id)} · ${esc(p.role)}</small><span class="chip pst-${p.status}">${PRO_STATUS[p.status]}</span></div>
      <section class="sec"><div class="sec-h"><h3 class="h3">Galería</h3><button class="link" data-act="add-img" id="btn-add-img">${ic('i-plus')}Agregar imagen</button></div>
        <div class="grid3" id="gallery">${p.gallery.map((g) => `<img src="${typeof g === 'number' ? work(g) : g}" alt="" loading="lazy">`).join('') || '<p class="muted">Sube fotos de tus trabajos.</p>'}</div></section>
      <section class="sec"><div class="sec-h"><h3 class="h3">Mis títulos</h3><button class="link" data-act="upload-title">${ic('i-upload')}Agregar</button></div>
        <ul class="titles">${p.titles.map((t, i) => `<li>${ic('i-cert')}<span><b>${esc(t.name)}</b><small>${esc(t.issuer)} · ${t.year}</small></span><button class="link" data-act="view-title" data-i="${i}" data-id="${p.id}">Ver</button></li>`).join('') || '<li class="muted">Aún no subes títulos.</li>'}</ul></section>
      <section class="sec"><h3 class="h3">Días y cobertura</h3>
        <div class="wd" role="group" aria-label="Días de atención">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button class="wd-b${p.workdays.includes(d) ? ' on' : ''}" aria-pressed="${p.workdays.includes(d)}" data-act="toggle-day" data-d="${d}">${WD[d]}</button>`).join('')}</div>
        <label class="range">Radio a domicilio <b id="radius-v">${p.radius} km</b><input type="range" min="2" max="15" step="1" value="${p.radius}" data-input="radius" aria-label="Radio de cobertura en km"></label></section>
      <section class="sec"><h3 class="h3">Datos personales</h3>
        <form class="form" data-form="pro-data" novalidate>
          <div class="row2"><label>Nombre<input name="name" value="${esc(p.name)}"></label><label>Apellido<input name="last" value="${esc(p.last)}"></label></div>
          <label>Dirección<input name="address" value="${esc(p.address)}"></label>
          <label>Correo<input name="email" type="email" value="${esc(p.email)}"></label>
          <label>Teléfono<span class="phone"><span>+56</span><input name="phone" inputmode="tel" value="${esc(p.phone)}"></span></label>
          <p class="err" id="data-err" role="alert" hidden></p>
          <button class="btn dark block">Guardar cambios</button>
        </form></section>
      <section class="sec"><div class="sec-h"><h3 class="h3">Comentarios</h3><small class="muted">${p.reviews.length}</small></div>${reviewsList(p.reviews.slice(-3))}</section>
      <ul class="menu pad"><li><button data-act="logout" id="logout">${ic('i-out')}<span>Cerrar sesión</span>${ic('i-next')}</button></li></ul>
      <div class="foot-sign">${RICORP}</div>`;
  };

  // ---------- admin ----------
  function adminView() {
    const done = st.bookings.filter((b) => b.status === 'done');
    const gmv = done.reduce((s, b) => s + b.total, 0);
    const fee = done.reduce((s, b) => s + b.commission, 0);
    const allRev = st.pros.flatMap((p) => p.reviews);
    const pending = st.pros.filter((p) => p.status === 'pending');
    const byCat = Object.keys(CATS).map((k) => ({ k, v: done.filter((b) => b.cat === k).reduce((s, b) => s + b.commission, 0) }));
    const maxCat = Math.max(1, ...byCat.map((c) => c.v));
    const filter = ui.adminFilter || 'all';
    const rows = st.bookings.filter((b) => filter === 'all' || b.status === filter).sort((a, b) => b.date.localeCompare(a.date));
    return `
    <header class="a-top"><div class="a-brand"><img src="icon.svg" alt="" width="34" height="34"><span class="wordmark">Styluxe</span><span class="a-tag">Panel</span></div>
      <div class="a-right"><a class="a-ricorp" href="https://ricorp.cl" target="_blank" rel="noopener" aria-label="desarrollada por ricorp.cl"><img src="/ricorp-logo.svg" alt="ricorp.cl" width="70" height="16"></a><button class="btn ghost sm" data-act="logout" id="logout">${ic('i-out')}Salir</button></div></header>
    <div class="a-body">
      <h1 class="a-h1">Buen día, <em>equipo.</em></h1>
      <div class="a-kpis">
        <div class="a-kpi"><small>Reservas</small><b id="k-bookings">${st.bookings.filter((b) => b.status !== 'cancelled' && b.status !== 'rejected').length}</b></div>
        <div class="a-kpi"><small>Ventas realizadas</small><b id="k-gmv">${clp(gmv)}</b></div>
        <div class="a-kpi accent"><small>Comisión Styluxe (10 %)</small><b id="k-fee">${clp(fee)}</b></div>
        <div class="a-kpi"><small>Profesionales activos</small><b id="k-pros">${st.pros.filter((p) => p.status === 'approved').length}</b></div>
        <div class="a-kpi"><small>Valoración media</small><b>${D.rating(allRev).toFixed(1).replace('.', ',')}</b></div>
      </div>
      <div class="a-grid">
        <section class="a-card"><div class="a-ch"><h2>Certificaciones pendientes</h2><span class="count-pill" id="cert-count">${pending.length}</span></div>
          ${pending.length ? `<ul class="certs" id="certs">${pending.map((p) => `<li class="cert" data-id="${p.id}">
            <div class="cert-top">${avatar(p)}<span><b>${esc(fullName(p))}</b><small>${p.id} · ${CATS[p.cat].label} · enviado ${p.submittedAt ? fmtDay(p.submittedAt) : 'hoy'}</small></span></div>
            <ul class="titles">${p.titles.map((t, i) => `<li>${ic('i-cert')}<span><b>${esc(t.name)}</b><small>${esc(t.issuer)} · ${t.year}</small></span><button class="link" data-act="view-title" data-i="${i}" data-id="${p.id}">Ver</button></li>`).join('')}</ul>
            <label class="sr-only" for="why-${p.id}">Motivo del rechazo</label><input class="why" id="why-${p.id}" placeholder="Motivo (obligatorio para rechazar)">
            <p class="err" role="alert" hidden></p>
            <div class="row2"><button class="btn ghost sm" data-act="a-reject" data-id="${p.id}">Rechazar</button><button class="btn primary sm" data-act="a-approve" data-id="${p.id}">${ic('i-check')}Aprobar</button></div></li>`).join('')}</ul>`
            : emptyState(3, 'Cola al día', 'No hay certificaciones esperando revisión.')}
        </section>
        <section class="a-card"><div class="a-ch"><h2>Comisión por categoría</h2></div>
          <ul class="bars">${byCat.map((c) => `<li><span>${ic(CATS[c.k].icon)}${CATS[c.k].label}</span><span class="cbar"><i style="width:${(c.v / maxCat) * 100}%"></i></span><b>${clp(c.v)}</b></li>`).join('')}</ul>
          <p class="fine">10 % de la tarifa de cada servicio realizado. El traslado es del profesional.</p>
        </section>
      </div>
      <section class="a-card"><div class="a-ch"><h2>Profesionales</h2></div><div class="tbl-wrap"><table class="tbl" id="pros-tbl"><thead><tr><th>Profesional</th><th>ID</th><th>Categoría</th><th>Estado</th><th>Valoración</th><th>Servicios</th><th></th></tr></thead><tbody>
        ${st.pros.map((p) => `<tr data-id="${p.id}"><td><span class="t-pro">${avatar(p, 'xs')}${esc(fullName(p))}</span></td><td>${p.id}</td><td>${CATS[p.cat].short}</td><td><span class="chip pst-${p.status}">${PRO_STATUS[p.status]}</span></td><td>${p.reviews.length ? D.rating(p.reviews).toFixed(1).replace('.', ',') : '—'}</td><td>${st.bookings.filter((b) => b.proId === p.id && b.status === 'done').length}</td>
          <td>${p.status === 'approved' ? `<button class="link" data-act="a-suspend" data-id="${p.id}">Suspender</button>` : p.status === 'suspended' ? `<button class="link" data-act="a-restore" data-id="${p.id}">Reactivar</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div></section>
      <section class="a-card"><div class="a-ch"><h2>Reservas</h2><label class="sort">Estado<select data-input="admin-filter" id="a-filter">${['all', 'pending', 'confirmed', 'done', 'cancelled', 'rejected'].map((s) => `<option value="${s}"${filter === s ? ' selected' : ''}>${s === 'all' ? 'Todas' : STATUS[s]}</option>`).join('')}</select></label></div>
        <div class="tbl-wrap"><table class="tbl" id="bk-tbl"><thead><tr><th>Código</th><th>Fecha</th><th>Cliente</th><th>Profesional</th><th>Servicio</th><th>Total</th><th>Comisión</th><th>Estado</th></tr></thead><tbody>
        ${rows.map((b) => `<tr><td>${b.id}</td><td>${fmtDay(b.date)} ${D.hhmm(b.start)}</td><td>${esc(b.clientName)}</td><td>${esc(fullName(proById(b.proId)))}</td><td>${esc(b.serviceName)}</td><td>${clp(b.total)}</td><td>${clp(b.commission)}</td><td>${chip(b.status)}</td></tr>`).join('')}
        </tbody></table></div></section>
      <footer class="a-foot"><button class="link" data-act="reset">Reiniciar demo</button>${RICORP}</footer>
    </div>
    <div class="overlay" id="aoverlay" hidden></div><p class="toast" id="atoast" role="status" hidden></p>`;
  }

  // ---------- hojas (overlays) ----------
  const isAdmin = () => st.session && st.session.role === 'admin';
  let sheetDismiss = true;
  function openSheet(html, { dismiss = true } = {}) {
    const o = $(isAdmin() ? '#aoverlay' : '#overlay'); sheetDismiss = dismiss;
    o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${dismiss ? `<button class="icon-btn sheet-x" data-act="close-sheet" aria-label="Cerrar">${ic('i-x')}</button>` : ''}${html}</div>`;
    o.hidden = false; requestAnimationFrame(() => o.classList.add('in'));
    const f = o.querySelector('input,textarea,select,button:not(.sheet-x)'); if (f) f.focus({ preventScroll: true });
  }
  function closeSheet() { ['#overlay', '#aoverlay'].forEach((s) => { const o = $(s); if (o) { o.hidden = true; o.classList.remove('in'); o.innerHTML = ''; } }); }
  let toastT;
  function toast(msg) {
    const t = $(isAdmin() && $('#atoast') ? '#atoast' : '#toast'); if (!t) return;
    t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600);
  }

  function titleSheet(p, i) {
    const t = p.titles[i];
    openSheet(`<div class="cert-doc"><div class="cd-in"><span class="cd-seal">${ic('i-cert')}</span><p class="eyebrow">Certificado</p><h3 class="serif">${esc(t.name)}</h3>
      <p>Otorgado a <b>${esc(fullName(p))}</b></p><p class="muted">${esc(t.issuer)} · ${t.year}</p><p class="fine">Copia de muestra del documento cargado. Datos inventados.</p></div></div>`);
  }
  function receiptSheet(b) {
    const p = proById(b.proId);
    openSheet(`<div class="receipt" id="receipt"><div class="rc-h"><span class="wordmark">Styluxe</span><small>N° ${b.id}</small></div>
      <p class="rc-t">${esc(b.serviceName)}</p><p class="muted">${esc(fullName(p))} · ${fmtLong(b.date)}, ${D.hhmm(b.start)}</p>
      <dl class="money"><div><dt>Servicio</dt><dd>${clp(b.price)}</dd></div><div><dt>Traslado</dt><dd>${clp(b.travel)}</dd></div><div class="grand"><dt>Total</dt><dd>${clp(b.total)}</dd></div></dl>
      <p class="muted">${b.payment === 'Tarjeta' ? 'Tarjeta •••• 4242' : 'Efectivo al profesional'} · ${STATUS[b.status]}</p>
      <p class="fine">Comprobante de demostración, no válido como boleta.</p>
      <div class="rc-foot">${RICORP}</div></div>`);
  }

  // ---------- render ----------
  const TABS = {
    client: [['c-home', 'i-home', 'Inicio'], ['c-search', 'i-search', 'Explorar'], ['c-appts', 'i-cal', 'Citas'], ['c-profile', 'i-user', 'Perfil']],
    pro: [['p-home', 'i-home', 'Inicio'], ['p-agenda', 'i-cal', 'Agenda'], ['p-services', 'i-barber', 'Servicios'], ['p-profile', 'i-user', 'Perfil']],
  };
  const ROOT_OF = { 'c-pro': 'c-search', 'c-book': 'c-search', 'c-reviews': 'c-search', 'p-booking': 'p-agenda' };

  function render() {
    const admin = isAdmin();
    $('#stage').classList.toggle('is-admin', !!admin);
    $('#admin').hidden = !admin; $('#device-wrap').hidden = !!admin;
    document.querySelectorAll('[data-switch]').forEach((b) => { const on = !!st.session && b.dataset.switch === st.session.role; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    if (admin) { $('#admin').innerHTML = adminView(); return; }
    $('#admin').innerHTML = '';
    if (st.session && !me()) { st.session = null; ui.view = 'auth'; }
    if (!V[ui.view]) ui.view = st.session ? HOME[st.session.role] : 'splash';
    const scr = $('#screen');
    scr.innerHTML = V[ui.view]();
    scr.dataset.view = ui.view;
    if (ui.view !== lastView) { scr.scrollTop = 0; lastView = ui.view; }
    const tabs = st.session && TABS[st.session.role];
    const tb = $('#tabbar');
    const showTabs = tabs && ui.view !== 'c-book';
    tb.hidden = !showTabs; scr.classList.toggle('with-tabs', !!showTabs);
    if (showTabs) {
      const cur = ROOT_OF[ui.view] || ui.view;
      tb.innerHTML = tabs.map(([v, i, l]) => `<button class="tb${cur === v ? ' on' : ''}" data-act="tab" data-v="${v}" ${cur === v ? 'aria-current="page"' : ''}>${ic(i)}<span>${l}</span></button>`).join('');
    }
    if (ui.view === 'c-search') renderResults();
  }

  // ---------- acciones ----------
  const A = {
    start: () => go('auth', false),
    back,
    go: (el) => go(el.dataset.v),
    tab: (el) => tab(el.dataset.v),
    'auth-tab': (el) => { ui.authTab = el.dataset.t; render(); },
    'use-remembered': () => { ui.email = 'hello@styluxe.cl'; go('password'); },
    demo: (el) => loginAs(accounts().find((a) => a.email === el.dataset.email)),
    social: (el) => { toast(`Inicio con ${el.dataset.p} simulado en el demo`); loginAs(accounts().find((a) => a.email === 'hello@styluxe.cl')); },
    logout,
    reset: () => { st = fresh(); save(); ui.stack = []; ui.view = 'splash'; ui.book = null; closeSheet(); render(); toast('Demo reiniciado'); },
    mode: (el) => { ui.mode = el.dataset.m; render(); },
    'pick-cat': (el) => { ui.cat = el.dataset.cat; ui.q = ''; tab('c-search'); },
    'set-cat': (el) => { ui.cat = el.dataset.cat || null; render(); },
    'open-pro': (el) => { ui.proId = el.dataset.id; go('c-pro'); },
    reviews: () => go('c-reviews'),
    'view-title': (el) => titleSheet(proById(el.dataset.id), Number(el.dataset.i)),
    book: startBooking,
    'pick-svc': (el) => { ui.book.serviceId = el.dataset.id; ui.book.date = null; ui.book.start = null; render(); },
    'pick-mode': (el) => { ui.book.mode = el.dataset.m; render(); },
    'pick-day': (el) => { ui.book.date = el.dataset.date; ui.book.start = null; render(); const s = $('#slots'); if (s) s.scrollIntoView({ block: 'nearest' }); },
    'pick-slot': (el) => { ui.book.start = Number(el.dataset.t); render(); },
    month: (el) => { const [y, m] = ui.book.month.split('-').map(Number); const d = new Date(y, m - 1 + Number(el.dataset.d), 1); ui.book.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; render(); },
    'book-step': (el) => { ui.book.step = Math.max(1, Math.min(4, ui.book.step + Number(el.dataset.d))); lastView = ''; render(); },
    'confirm-book': confirmBooking,
    'booked-ok': () => { closeSheet(); ui.apptTab = 'next'; ui.book = null; tab('c-appts'); },
    'appt-tab': (el) => { ui.apptTab = el.dataset.t; render(); },
    'open-receipt': (el) => receiptSheet(st.bookings.find((b) => b.id === el.dataset.id)),
    cancel: (el) => {
      const b = st.bookings.find((x) => x.id === el.dataset.id);
      openSheet(`<h3 class="serif">¿Cancelar la cita?</h3><p>${esc(b.serviceName)} · ${fmtLong(b.date)}, ${D.hhmm(b.start)}. El bloque quedará libre para otra persona.</p>
        <div class="row2"><button class="btn ghost" data-act="close-sheet">Volver</button><button class="btn primary" data-act="cancel-ok" data-id="${b.id}" id="cancel-ok">Sí, cancelar</button></div>`);
    },
    'cancel-ok': (el) => { const b = st.bookings.find((x) => x.id === el.dataset.id); if (D.canCancel(b, now()) && D.canTransition(b.status, 'cancelled')) { b.status = 'cancelled'; save(); toast('Cita cancelada'); } closeSheet(); render(); },
    rate: (el) => {
      const b = st.bookings.find((x) => x.id === el.dataset.id); const p = proById(b.proId);
      openSheet(`<h3 class="serif">¿Cómo te fue con ${esc(p.name)}?</h3><p class="muted">${esc(b.serviceName)} · ${fmtDay(b.date)}</p>
        <form class="form" data-form="rate" data-id="${b.id}" novalidate><div class="rate-stars" role="radiogroup" aria-label="Calificación">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="stars" value="${n}"><span aria-label="${n} estrellas">${ic('i-star')}</span></label>`).join('')}</div>
        <label>Comentario<textarea name="text" rows="3" placeholder="Cuéntale a otros clientes cómo fue"></textarea></label><p class="err" id="rate-err" role="alert" hidden></p>
        <button class="btn primary block" id="rate-send">Enviar calificación</button></form>`);
    },
    'close-sheet': closeSheet,
    // profesional
    accept: (el) => transition(el.dataset.id, 'confirmed', 'Reserva aceptada'),
    reject: (el) => transition(el.dataset.id, 'rejected', 'Reserva rechazada'),
    complete: (el) => transition(el.dataset.id, 'done', 'Servicio realizado: ganancias actualizadas'),
    'open-booking': (el) => { ui.bookingId = el.dataset.id; go('p-booking'); },
    agenda: (el) => { ui.agenda = el.dataset.d; render(); },
    'upload-title': () => openSheet(`<h3 class="serif">Subir certificación</h3><p class="muted">Título, diploma o curso. El equipo de Styluxe lo revisa en 24–48 h.</p>
      <form class="form" data-form="title" novalidate><label>Nombre del título<input name="name" placeholder="Ej.: Barbero profesional"></label><label>Institución<input name="issuer" placeholder="Ej.: Escuela de Barbería Santiago"></label>
      <label>Año<input name="year" inputmode="numeric" placeholder="2024"></label><label class="file">${ic('i-upload')}<span>Adjuntar archivo (PDF o foto)</span><input type="file" name="file" accept="image/*,.pdf"></label>
      <p class="err" id="title-err" role="alert" hidden></p><button class="btn primary block" id="title-send">Enviar a revisión</button></form>`),
    'toggle-svc': (el) => { const s = me().services.find((x) => x.id === el.dataset.id); s.active = !s.active; save(); render(); toast(s.active ? 'Servicio activado' : 'Servicio desactivado'); },
    'edit-svc': (el) => svcSheet(me().services.find((x) => x.id === el.dataset.id)),
    'add-svc': () => svcSheet(null),
    'toggle-day': (el) => { const p = me(); const d = Number(el.dataset.d); p.workdays = p.workdays.includes(d) ? p.workdays.filter((x) => x !== d) : [...p.workdays, d]; save(); render(); },
    'add-img': () => {
      const p = me(); const options = Array.from({ length: 12 }, (_, i) => i + 1).filter((n) => !p.gallery.includes(n));
      openSheet(`<h3 class="serif">Agregar imagen</h3><p class="muted">Elige una foto de muestra o sube una tuya.</p><div class="grid3 pick">${options.map((n) => `<button data-act="pick-img" data-n="${n}" aria-label="Agregar foto ${n}"><img src="${work(n)}" alt=""></button>`).join('')}</div>
        <label class="file">${ic('i-upload')}<span>Subir desde el teléfono</span><input type="file" accept="image/*" data-input="gallery-file"></label>`);
    },
    'pick-img': (el) => { me().gallery.push(Number(el.dataset.n)); save(); closeSheet(); render(); toast('Imagen agregada a tu galería'); },
    // admin
    'a-approve': (el) => { const p = proById(el.dataset.id); p.status = 'approved'; p.rejectReason = null; save(); render(); toast(`${p.name} aprobado: ya aparece en las búsquedas`); },
    'a-reject': (el) => {
      const li = el.closest('.cert'); const why = li.querySelector('.why').value.trim(); const err = li.querySelector('.err');
      if (!why) { err.textContent = 'Escribe el motivo del rechazo.'; err.hidden = false; return; }
      const p = proById(el.dataset.id); p.status = 'rejected'; p.rejectReason = why; save(); render(); toast('Certificación rechazada');
    },
    'a-suspend': (el) => { proById(el.dataset.id).status = 'suspended'; save(); render(); },
    'a-restore': (el) => { proById(el.dataset.id).status = 'approved'; save(); render(); },
  };

  function transition(id, to, msg) {
    const b = st.bookings.find((x) => x.id === id);
    if (!D.canTransition(b.status, to)) { toast('Esa acción ya no está disponible'); return; }
    b.status = to; save(); toast(msg);
    if (ui.view === 'p-booking' && to !== 'confirmed') back(); else render();
  }

  function svcSheet(s) {
    const p = me(); const cats = [...new Set([p.cat, ...p.services.map((x) => x.cat)])];
    openSheet(`<h3 class="serif">${s ? 'Editar servicio' : 'Nuevo servicio'}</h3>
      <form class="form" data-form="svc" data-id="${s ? s.id : ''}" novalidate>
        <label>Nombre<input name="name" value="${esc(s ? s.name : '')}" placeholder="Ej.: Corte + barba"></label>
        <div class="row2"><label>Categoría<select name="cat">${cats.map((c) => `<option value="${c}"${s && s.cat === c ? ' selected' : ''}>${CATS[c].short}</option>`).join('')}</select></label>
        <label>Duración<select name="duration">${[30, 45, 60, 75, 90, 120, 150, 180].map((d) => `<option value="${d}"${(s ? s.duration : 60) === d ? ' selected' : ''}>${d} min</option>`).join('')}</select></label></div>
        <label>Tarifa fija (CLP)<input name="price" id="svc-price" inputmode="numeric" value="${s ? s.price : ''}" placeholder="20000" data-input="price-preview"></label>
        <p class="net-preview" id="net-preview">${s ? `Recibes ${clp(s.price - D.commission(s.price))} · Styluxe ${clp(D.commission(s.price))}` : 'Escribe la tarifa para ver cuánto recibes.'}</p>
        <p class="fine">Recuerda que de la tarifa que tú ofertes, el 10 % será para sostener Styluxe.</p>
        <p class="err" id="svc-err" role="alert" hidden></p>
        <button class="btn primary block" id="svc-save">Guardar</button></form>`);
  }

  const parseMoney = (v) => Number(String(v).replace(/[^\d]/g, '') || NaN);
  const showErr = (id, msg) => { const e = $(id); e.textContent = msg; e.hidden = false; };

  const FORMS = {
    email: (f) => {
      const em = f.email.value.trim().toLowerCase();
      if (!em) return showErr('#email-err', 'Escribe tu correo.');
      if (!/^\S+@\S+\.\S+$/.test(em)) return showErr('#email-err', 'Ese correo no parece válido.');
      if (!accounts().some((a) => a.email === em)) return showErr('#email-err', 'No encontramos una cuenta con ese correo. Puedes registrarte.');
      ui.email = em; go('password');
    },
    password: (f) => {
      const pw = f.password.value; const acc = accounts().find((a) => a.email === ui.email);
      if (!pw) return showErr('#pass-err', 'Escribe tu contraseña.');
      if (!acc || acc.password !== pw) return showErr('#pass-err', 'Contraseña incorrecta.');
      loginAs(acc);
    },
    forgot: (f) => {
      if (!/^\S+@\S+\.\S+$/.test(f.email.value.trim())) return showErr('#forgot-err', 'Escribe un correo válido.');
      toast('Te enviamos un enlace (simulado en el demo)'); back();
    },
    register: (f) => {
      const name = f.name.value.trim(), em = f.email.value.trim().toLowerCase(), pw = f.password.value, role = f.role.value;
      if (name.split(/\s+/).length < 2) return showErr('#reg-err', 'Escribe tu nombre y apellido.');
      if (!/^\S+@\S+\.\S+$/.test(em)) return showErr('#reg-err', 'Ese correo no parece válido.');
      if (pw.length < 8) return showErr('#reg-err', 'La contraseña debe tener al menos 8 caracteres.');
      if (accounts().some((a) => a.email === em)) return showErr('#reg-err', 'Ya existe una cuenta con ese correo.');
      let uid;
      if (role === 'client') { uid = 'C-' + String(st.clients.length + 1).padStart(2, '0'); st.clients.push({ id: uid, name, email: em, address: '', phone: '' }); }
      else {
        uid = 'STX-' + String(st.pros.length + 1).padStart(4, '0'); const [first, ...rest] = name.split(/\s+/);
        st.pros.push({ id: uid, name: first, last: rest.join(' '), img: null, role: CATS[f.cat.value].label, cat: f.cat.value, km: 3, angle: 0, radius: 6, homeService: true, studio: null, workdays: [1, 2, 3, 4, 5], status: 'new', email: em, phone: '', address: '', bio: '', skills: [], titles: [], gallery: [], services: [], reviews: [] });
      }
      st.users = st.users || []; st.users.push({ email: em, password: pw, role, uid, who: name });
      save(); loginAs({ role, uid });
    },
    rate: (f) => {
      const b = st.bookings.find((x) => x.id === f.dataset.id); const n = Number((f.querySelector('input[name=stars]:checked') || {}).value);
      if (!n) return showErr('#rate-err', 'Elige de 1 a 5 estrellas.');
      if (!D.canRate(b)) return showErr('#rate-err', 'Esta cita ya fue calificada.');
      const text = f.text.value.trim() || 'Sin comentario.';
      b.review = { stars: n, text };
      const c = clientById(b.clientId); const parts = c.name.split(' ');
      proById(b.proId).reviews.push({ by: `${parts[0]} ${(parts[1] || '')[0] || ''}.`.trim(), date: D.isoDate(now()), stars: n, text, cat: b.cat });
      save(); closeSheet(); render(); toast('¡Gracias por tu calificación!');
    },
    title: (f) => {
      const name = f.name.value.trim(), issuer = f.issuer.value.trim(), year = Number(f.year.value);
      if (!name || !issuer) return showErr('#title-err', 'Completa el nombre del título y la institución.');
      if (!Number.isInteger(year) || year < 1970 || year > now().getFullYear()) return showErr('#title-err', 'Revisa el año.');
      const p = me(); p.titles.push({ name, issuer, year });
      if (p.status !== 'approved') { p.status = 'pending'; p.submittedAt = D.isoDate(now()); }
      save(); closeSheet(); render(); toast('Certificación enviada a revisión');
    },
    svc: (f) => {
      const price = parseMoney(f.price.value); const e = D.validatePrice(price);
      if (!f.name.value.trim()) return showErr('#svc-err', 'Ponle nombre al servicio.');
      if (e) return showErr('#svc-err', e);
      const p = me();
      if (f.dataset.id) { const s = p.services.find((x) => x.id === f.dataset.id); Object.assign(s, { name: f.name.value.trim(), cat: f.cat.value, duration: Number(f.duration.value), price }); }
      else p.services.push({ id: `${p.id}-s${Date.now().toString(36)}`, name: f.name.value.trim(), cat: f.cat.value, duration: Number(f.duration.value), price, active: true });
      save(); closeSheet(); render(); toast('Servicio guardado');
    },
    'pro-data': (f) => {
      if (!f.name.value.trim() || !f.last.value.trim()) return showErr('#data-err', 'Nombre y apellido son obligatorios.');
      if (!/^\S+@\S+\.\S+$/.test(f.email.value.trim())) return showErr('#data-err', 'Revisa el correo.');
      if (f.phone.value.replace(/\D/g, '').length !== 9) return showErr('#data-err', 'El teléfono debe tener 9 dígitos.');
      Object.assign(me(), { name: f.name.value.trim(), last: f.last.value.trim(), address: f.address.value.trim(), email: f.email.value.trim(), phone: f.phone.value.trim() });
      save(); render(); toast('Datos guardados');
    },
  };

  const INPUTS = {
    q: (el) => { ui.q = el.value; renderResults(); },
    sort: (el) => { ui.sort = el.value; renderResults(); },
    addr: (el) => { ui.book.address = el.value; },
    pay: (el) => { ui.book.payment = el.value; },
    radius: (el) => { me().radius = Number(el.value); $('#radius-v').textContent = `${el.value} km`; save(); },
    'admin-filter': (el) => { ui.adminFilter = el.value; render(); },
    'price-preview': (el) => { const v = parseMoney(el.value); const e = D.validatePrice(v); $('#net-preview').textContent = e ? e : `Recibes ${clp(v - D.commission(v))} · Styluxe ${clp(D.commission(v))}`; $('#net-preview').classList.toggle('bad', !!e); },
    'gallery-file': (el) => {
      const file = el.files && el.files[0]; if (!file) return;
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => { const c = document.createElement('canvas'); const s = 360 / Math.max(img.width, img.height); c.width = img.width * s; c.height = img.height * s; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); me().gallery.push(c.toDataURL('image/webp', 0.7)); URL.revokeObjectURL(url); save(); closeSheet(); render(); toast('Imagen agregada a tu galería'); };
      img.src = url;
    },
  };

  document.addEventListener('click', (e) => {
    const ov = e.target.closest('.overlay');
    if (ov && e.target === ov && sheetDismiss) { closeSheet(); return; }
    const sw = e.target.closest('[data-switch]');
    if (sw) {
      const role = sw.dataset.switch;
      if (!st.session || st.session.role !== role) loginAs(accounts().find((a) => a.role === role));
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    if (el.tagName === 'A') return;
    const fn = A[el.dataset.act]; if (fn) { e.preventDefault(); fn(el, e); }
  });
  document.addEventListener('input', (e) => { const el = e.target.closest('[data-input]'); if (el && INPUTS[el.dataset.input] && el.type !== 'file' && el.tagName !== 'SELECT' && el.type !== 'radio') INPUTS[el.dataset.input](el); });
  document.addEventListener('change', (e) => { const el = e.target.closest('[data-input]'); if (el && INPUTS[el.dataset.input] && (el.type === 'file' || el.tagName === 'SELECT' || el.type === 'radio')) INPUTS[el.dataset.input](el); });
  document.addEventListener('submit', (e) => { const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault(); FORMS[f.dataset.form](f); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetDismiss) closeSheet(); });
  $('#reset-all').addEventListener('click', () => A.reset());

  const tick = () => { const t = now(); $('#sb-time').textContent = `${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`; };
  tick(); setInterval(tick, 30000);

  if (st.session && (st.session.role === 'admin' || me())) ui.view = st.session.role === 'admin' ? 'admin' : HOME[st.session.role];
  render();
})();
