/* Haru · demo de la app móvil (vanilla JS, estado en localStorage). Reglas de negocio en domain.js. */
(() => {
  'use strict';
  const D = window.HaruDomain;
  const KEY = 'haru-demo-v1';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clp = D.clp;
  const km = (n) => (n < 10 ? n.toFixed(1).replace('.', ',') : Math.round(n)) + ' km';
  const todayISO = () => new Date().toISOString().slice(0, 10);

  // ---------- store compartido con el panel admin ----------
  const fresh = () => { const s = window.HARU_SEED(Date.now()); s.settings = { ...D.DEFAULT_SETTINGS }; s.session = null; s.adminSession = false; return s; };
  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch { st = fresh(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* modo privado */ } };
  const uid = (p) => `${p}-${++st.seq}`;
  const user = (id) => st.users.find((u) => u.id === id);
  const service = (id) => st.services.find((s) => s.id === id);
  const booking = (id) => st.bookings.find((b) => b.id === id);
  const me = () => user(st.session);
  const notify = (userId, type, text, bookingId) => st.notifications.unshift({ id: uid('n'), userId, type, text, at: Date.now(), read: false, bookingId });
  const listeners = new Set();
  const emit = () => { save(); listeners.forEach((f) => f()); };

  // ---------- íconos (SVG inline, trazo 1.8) ----------
  const P = {
    home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
    activity: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
    bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10.3 21a1.94 1.94 0 0 0 3.4 0',
    user: 'M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10',
    search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16M21 21l-4.3-4.3',
    chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12',
    back: 'M15 18l-6-6 6-6', chev: 'M9 18l6-6-6-6', down: 'M6 9l6 6 6-6',
    star: 'M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.3l-5.6 2.9 1.1-6.3L2.9 9.5l6.3-.9z',
    pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 2',
    check: 'M20 6 9 17l-5-5', x: 'M18 6 6 18M6 6l12 12', plus: 'M12 5v14M5 12h14',
    verified: 'M12 2l2.4 1.8 3-.2.9 2.9 2.5 1.7-1 2.8 1 2.8-2.5 1.7-.9 2.9-3-.2L12 22l-2.4-1.8-3 .2-.9-2.9-2.5-1.7 1-2.8-1-2.8 2.5-1.7.9-2.9 3 .2zM8.5 12l2.3 2.3 4.7-4.6',
    medal: 'M7 3h10l-3 6h-4zM12 22a6 6 0 1 0 0-12 6 6 0 0 0 0 12M12 13.5l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z',
    cash: 'M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6.5 9.5v.01M17.5 14.5v.01',
    bank: 'M3 10h18L12 4zM5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18',
    camera: 'M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
    house: 'M4 11.5 12 5l8 6.5M6 10v10h12V10M10 20v-5h4v5',
    heart: 'M12 20s-8-4.6-8-10.4A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8 2.6C20 15.4 12 20 12 20M8.5 12h2l1-2 1.5 4 1-2h1.5',
    book: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5zM4 21.5A2.5 2.5 0 0 1 6.5 19H20',
    sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
    send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z', calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',
    logout: 'M9 21H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h4M16 17l5-5-5-5M21 12H9',
    panel: 'M3 4h18v16H3zM9 4v16M13 9h5M13 13h5',
    refresh: 'M3 12a9 9 0 0 1 15.5-6.3L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.3L3 16M3 21v-5h5',
    handshake: 'M11 17l2 2a1.4 1.4 0 0 0 2-2M14 14l2.5 2.5a1.4 1.4 0 0 0 2-2l-3.9-3.9a2 2 0 0 0-2.8 0l-.9.9a1.4 1.4 0 0 1-2-2l2.8-2.8a3 3 0 0 1 3.6-.5l.5.3a3 3 0 0 0 2 .4L21 6.5M3 6.5l4 0L13 12M3 14l4 4',
    timer: 'M10 2h4M12 14l3-3M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16',
    leaf: 'M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10M2 21c0-3 1.9-5.4 5.2-6',
  };
  const ic = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;
  const CAT_ICON = { hogar: 'house', salud: 'heart', educacion: 'book', belleza: 'sparkle' };
  const catLabel = (id) => (D.CATEGORIES.find((c) => c.id === id) || {}).label || id;
  const avatar = (u, size = 40) => u.avatar
    ? `<img class="av" src="${u.avatar}" alt="" width="${size}" height="${size}" style="--s:${size}px">`
    : `<span class="av av-txt" style="--s:${size}px" aria-hidden="true">${esc(u.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</span>`;
  const stars = (r) => `<span class="rating">${ic('star', 'fill')}<b>${String(r.toFixed ? r.toFixed(1) : r).replace('.', ',')}</b></span>`;
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); if (m < 1) return 'Ahora'; if (m < 60) return `Hace ${m} min`; const h = Math.round(m / 60); if (h < 24) return `Hace ${h} h`; return `Hace ${Math.round(h / 24)} d`; };
  const DAYS = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const DAY1 = ['', 'L', 'M', 'M', 'J', 'V', 'S', 'D'];
  const dateLabel = (iso) => { const t = todayISO(); const d = new Date(iso + 'T12:00:00'); const diff = Math.round((d - new Date(t + 'T12:00:00')) / 86400000); if (diff === 0) return 'Hoy'; if (diff === 1) return 'Mañana'; if (diff === -1) return 'Ayer'; return `${DAYS[d.getDay() || 7]} ${d.getDate()}`; };
  const hh = (h) => `${h}:00`;
  const dur = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;

  // ---------- navegación ----------
  let route = { name: st.session ? 'home' : 'welcome', p: {} };
  const stack = [];
  let tab = 'servicios';
  const ui = { cat: 'todas', q: '', sort: 'distance', sheet: null, photos: [], err: {}, login: '' };
  function go(name, p = {}, push = true) { if (push) stack.push(route); route = { name, p }; ui.sheet = null; ui.err = {}; render(); $('#app .scroll')?.scrollTo(0, 0); }
  function back() { route = stack.pop() || { name: 'home', p: {} }; ui.sheet = null; ui.err = {}; render(); }

  let toastT;
  function toast(msg) { let t = $('#app .toast'); if (!t) return; t.textContent = msg; t.hidden = false; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200); }

  // ---------- pantallas ----------
  const backbar = (title, extra = '') => `<header class="backbar"><button class="icon-btn" data-act="back" aria-label="Volver">${ic('back')}</button><h1>${esc(title)}</h1>${extra || '<span class="icon-btn ghost"></span>'}</header>`;

  function welcome() {
    return `<section class="scr auth leaves">
      <div class="auth-top"><img class="logo-xl" src="img/haru-logo.webp" alt="Haru" width="240" height="65"><p class="lema">Ayuda, Crea, Anuncia, Crece.</p></div>
      <div class="auth-card glass">
        <h2>Una mano, cuando la necesitas.</h2>
        <p>Acompañamiento a citas, trámites, clases, hogar y belleza: con personas reales, precio claro y pago registrado.</p>
        <button class="btn orange block" data-act="demo">Entrar al demo</button>
        <button class="btn glass-btn block" data-go="login">${ic('chat')}Continuar con correo</button>
        <p class="legal">Al continuar aceptas los Términos y Condiciones &amp; Política de Privacidad. Demo: datos inventados.</p>
      </div>
      <a class="sign light" href="https://ricorp.cl" target="_blank" rel="noopener"><span>desarrollada por</span><img src="/ricorp-logo.svg" alt="ricorp.cl" width="70" height="16"></a>
    </section>`;
  }

  function loginScreen(register = false) {
    return `<section class="scr auth leaves">
      <button class="icon-btn on-dark" data-act="back" aria-label="Volver">${ic('back')}</button>
      <div class="auth-top sm"><img class="logo-md" src="img/haru-logo.webp" alt="Haru" width="150" height="41"></div>
      <form class="auth-card glass" id="${register ? 'register' : 'login'}-form" novalidate>
        <h2>${register ? 'Crea tu cuenta' : 'Entrar'}</h2>
        ${register ? '<label class="fld dark">Nombre<input id="f-name" autocomplete="name" placeholder="Tu nombre y apellido"></label>' : ''}
        <label class="fld dark">Email<input id="f-email" type="email" autocomplete="username" placeholder="tu@correo.cl"></label>
        <label class="fld dark">Contraseña<input id="f-pass" type="password" autocomplete="${register ? 'new-password' : 'current-password'}" placeholder="${register ? 'Mínimo 8 caracteres' : '••••••••'}"></label>
        <p class="err" id="auth-err" role="alert" ${ui.login ? '' : 'hidden'}>${esc(ui.login)}</p>
        <button class="btn orange block" type="submit">${register ? 'Registrarse' : 'Entrar'}</button>
        ${register ? '' : '<button class="btn glass-btn block" type="button" data-act="demo">Usar cuenta demo</button>'}
        <p class="legal">${register ? '¿Ya tienes cuenta? <button type="button" class="link" data-go="login">Entrar</button>' : '¿No tienes cuenta? <button type="button" class="link" data-go="register">Registrarse</button>'}</p>
      </form>
    </section>`;
  }

  function homeHeader() {
    const u = me(); const unread = st.notifications.filter((n) => n.userId === u.id && !n.read).length;
    return `<header class="home-head">
      <div><p class="hey">Hey ${esc(u.name.split(' ')[0])},</p><h1>¿qué harás hoy?</h1></div>
      <div class="hh-act">
        <button class="icon-btn" data-go="activity" aria-label="Mensajes">${ic('chat')}</button>
        <button class="icon-btn" data-go="notifications" aria-label="Notificaciones${unread ? `, ${unread} sin leer` : ''}">${ic('bell')}${unread ? `<span class="dot" id="bell-count">${unread}</span>` : ''}</button>
      </div>
    </header>
    <nav class="seg" role="tablist" aria-label="Secciones">
      ${[['asistir', 'Asistir'], ['servicios', 'Servicios'], ['crear', 'Crear']].map(([k, l]) => `<button role="tab" class="seg-b${tab === k ? ' on' : ''}" data-tab="${k}" aria-selected="${tab === k}">${l}</button>`).join('')}
    </nav>`;
  }

  function emptyState(title, text, cta = '') {
    return `<div class="empty"><img src="img/empty.webp" alt="" width="150" height="150" loading="lazy"><h3>${esc(title)}</h3><p>${esc(text)}</p>${cta}</div>`;
  }

  function servicesTab() {
    const u = me();
    const list = D.browseServices(st.services, st.users, u, { category: ui.cat, query: ui.q, sort: ui.sort });
    const chips = [{ id: 'todas', label: 'Todas' }, ...D.CATEGORIES].map((c) => `<button class="chip${ui.cat === c.id ? ' on' : ''}" data-cat="${c.id}">${c.id === 'todas' ? ic('leaf') : ic(CAT_ICON[c.id])}${c.label}</button>`).join('');
    return `<div class="tools">
        <label class="search">${ic('search')}<input id="q" type="search" value="${esc(ui.q)}" placeholder="Buscar servicio o persona" aria-label="Buscar servicio"></label>
        <div class="chips" role="group" aria-label="Categorías">${chips}</div>
        <div class="row-between"><p class="muted" id="svc-count">${list.length} ${list.length === 1 ? 'servicio' : 'servicios'} cerca de ${esc(u.comuna)}</p>
        <label class="select sm">${'<span class="sr">Ordenar</span>'}<select id="sort" aria-label="Ordenar"><option value="distance"${ui.sort === 'distance' ? ' selected' : ''}>Más cerca</option><option value="rating"${ui.sort === 'rating' ? ' selected' : ''}>Mejor calificados</option></select>${ic('down')}</label></div>
      </div>
      <ul class="svc-list" id="svc-list">${list.map((s) => `<li><button class="svc" data-go="service" data-id="${s.id}">
          <img class="svc-ph" src="${s.photos[0] || s.provider.avatar}" alt="" loading="lazy" width="96" height="112">
          <span class="svc-body"><span class="svc-cat">${ic(CAT_ICON[s.category])}${catLabel(s.category)}</span>
          <b class="svc-title">${esc(s.title)}</b>
          <span class="svc-who">${esc(s.provider.name)}${s.provider.badges.length >= 3 ? ic('verified', 'ver') : ''}</span>
          <span class="svc-meta">${stars(s.rating)}<span class="muted">(${s.ratingCount})</span><span class="sep"></span>${ic('pin')}<span class="km">${km(s.distance)}</span></span></span>
          <span class="svc-price"><b>${clp(s.ratePerHour)}</b><small>/hora</small></span>
        </button></li>`).join('')}</ul>
      ${list.length ? '' : emptyState('Nada por aquí todavía', 'No encontramos servicios con ese filtro. Prueba otra categoría o borra la búsqueda.')}`;
  }

  function assistTab() {
    const u = me();
    const list = st.requests.filter((r) => r.clientId !== u.id).map((r) => ({ ...r, client: user(r.clientId), distance: D.distanceKm(u, user(r.clientId)) })).sort((a, b) => a.distance - b.distance);
    return `<div class="assist-hero"><img src="img/hero.webp" alt="" loading="lazy"><div><b>Asistir a</b><p>Personas cerca que necesitan una mano hoy. Postúlate y coordina por chat.</p></div></div>
      <ul class="req-list">${list.map((r) => { const applied = r.applicants.includes(u.id); return `<li class="req">
        <div class="req-top">${avatar(r.client, 32)}<div><b>${esc(r.client.name)}</b><span class="muted">${esc(r.client.comuna)} · ${km(r.distance)}</span></div><span class="req-when">${dateLabel(r.date)}</span></div>
        <img class="req-ph" src="${r.photo}" alt="" loading="lazy" width="340" height="190">
        <h3>${esc(r.title)}</h3><p>${esc(r.description)}</p>
        <div class="req-foot"><span class="pill">${ic(CAT_ICON[r.category])}${catLabel(r.category)}</span><span><b>${clp(r.budgetPerHour)}</b>/h · ${r.hours} h</span><span class="muted" data-applicants="${r.id}">${r.applicants.length} ${r.applicants.length === 1 ? 'aspirante' : 'aspirantes'}</span></div>
        <button class="btn ${applied ? 'done' : 'green'} block" data-act="apply" data-id="${r.id}" ${applied ? 'disabled' : ''}>${applied ? ic('check') + 'Postulado' : 'Postularme'}</button>
      </li>`; }).join('')}</ul>`;
  }

  const STATUS_SVC = { approved: ['Publicado', 'ok'], pending: ['En revisión', 'wait'], rejected: ['Rechazado', 'bad'], suspended: ['Suspendido', 'bad'] };
  function createTab() {
    const u = me(); const mine = st.services.filter((s) => s.providerId === u.id);
    const incoming = st.bookings.filter((b) => b.providerId === u.id && ['requested', 'countered', 'accepted', 'in_progress'].includes(b.status));
    const rate = Math.round(D.commissionRateFor(u, st.settings) * 100);
    return `<div class="create-cta"><div><b>Anuncia lo que sabes hacer</b><p>Publica tu servicio con tu precio por hora y tu disponibilidad. Haru retiene un ${rate} % del total.</p></div><button class="btn orange" data-go="create">${ic('plus')}Crear servicio</button></div>
      ${incoming.length ? `<button class="inbox" data-go="activity">${ic('handshake')}<span><b>${incoming.length} ${incoming.length === 1 ? 'solicitud activa' : 'solicitudes activas'}</b> de tus servicios</span>${ic('chev')}</button>` : ''}
      <h2 class="h2">Tus servicios</h2>
      <ul class="mine" id="my-services">${mine.map((s) => { const [l, c] = STATUS_SVC[s.status]; return `<li class="mine-it">
        <img src="${s.photos[0] || u.avatar}" alt="" width="56" height="56"><div><b>${esc(s.title)}</b><span class="muted">${clp(s.ratePerHour)}/hora · ${catLabel(s.category)}</span>
        ${s.status === 'rejected' && s.rejectReason ? `<span class="reason">Motivo: ${esc(s.rejectReason)}</span>` : ''}</div>
        <span class="status ${c}" data-status="${s.status}">${l}</span></li>`; }).join('')}</ul>
      ${mine.length ? '' : emptyState('Aún no publicas servicios', 'Cuando crees uno, lo revisamos y aparece en Servicios para las personas cerca de ti.')}`;
  }

  function home() {
    const body = tab === 'asistir' ? assistTab() : tab === 'crear' ? createTab() : servicesTab();
    return `<section class="scr paper">${homeHeader()}<div class="scroll" id="tab-body">${body}</div></section>`;
  }

  function serviceDetail() {
    const s = service(route.p.id); const p = user(s.providerId); const u = me();
    const dist = D.distanceKm(u, p);
    const photos = s.photos.length ? s.photos : [p.avatar];
    const pays = D.availablePayments(s).map((m) => `<span class="pill">${ic(m.id === 'cash' ? 'cash' : 'bank')}${m.label}</span>`).join('');
    return `<section class="scr paper">
      <div class="scroll">
        <div class="gallery" aria-label="Vitrina de fotos">${photos.map((ph) => `<img src="${ph}" alt="" width="390" height="300">`).join('')}
          <button class="icon-btn float" data-act="back" aria-label="Volver">${ic('back')}</button>${photos.length > 1 ? `<span class="g-count">${photos.length} fotos</span>` : ''}</div>
        <article class="profile-card">
          <div class="pc-head">${avatar(p, 56)}<div><h1 class="pc-name">${esc(p.name)}${p.badges.length >= 3 ? ic('verified', 'ver') : ''}</h1><p class="pc-title">${esc(s.title)}</p></div></div>
          <div class="pc-stats"><span>${stars(s.rating)}<small>${s.ratingCount} servicios</small></span><span><b>${s.experience.value} ${s.experience.unit}</b><small>de experiencia</small></span><span><b>${km(dist)}</b><small>de distancia</small></span></div>
          ${s.goesToClient ? `<p class="note">${ic('pin')}${esc(p.name.split(' ')[0])} puede ir a tu ubicación (radio ${s.radiusKm} km).</p>` : ''}
          <h2 class="h3">Sobre el servicio</h2><p class="desc">${esc(s.description)}</p>
          ${p.badges.length ? `<h2 class="h3">Insignias</h2><div class="badges">${p.badges.map((b) => `<span class="badge">${ic('medal')}${esc((D.BADGES.find((x) => x.id === b) || {}).label || b)}</span>`).join('')}</div>` : ''}
          <h2 class="h3">Disponibilidad</h2>
          <div class="days">${[1, 2, 3, 4, 5, 6, 7].map((d) => `<span class="day${s.availability.days.includes(d) ? ' on' : ''}" title="${DAYS[d]}">${DAY1[d]}</span>`).join('')}</div>
          <p class="muted">${ic('clock')} ${hh(s.availability.from)} a ${hh(s.availability.to)}</p>
          <h2 class="h3">Medios de pago</h2><div class="pills">${pays}</div>
        </article>
      </div>
      <footer class="cta-bar"><div><small>Precio por hora</small><b class="price" id="d-rate">${clp(s.ratePerHour)}</b></div>
        <button class="btn ghost-green" data-act="hire" data-mode="negotiate">Negociar</button><button class="btn orange" data-act="hire" data-mode="hire">Contratar</button></footer>
    </section>`;
  }

  function nextDays(n = 7) { const out = []; const base = new Date(todayISO() + 'T12:00:00'); for (let i = 0; i < n; i++) { const d = new Date(base); d.setDate(d.getDate() + i); out.push(d.toISOString().slice(0, 10)); } return out; }

  function hireSheet() {
    const sh = ui.sheet; const s = service(sh.serviceId); const p = user(s.providerId);
    const neg = sh.mode === 'negotiate';
    const days = nextDays(7).map((iso) => { const dw = new Date(iso + 'T12:00:00').getDay() || 7; const ok = s.availability.days.includes(dw); return `<button type="button" class="date${sh.date === iso ? ' on' : ''}" data-act="pick-date" data-date="${iso}" ${ok ? '' : 'disabled'}><small>${dateLabel(iso).split(' ')[0]}</small><b>${new Date(iso + 'T12:00:00').getDate()}</b></button>`; }).join('');
    const hours = []; for (let h = s.availability.from; h < s.availability.to; h++) hours.push(`<option value="${h}"${sh.hour === h ? ' selected' : ''}>${hh(h)}</option>`);
    return `<div class="sheet-wrap" data-act="close-sheet"><form class="sheet" id="hire-form" novalidate role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <span class="grab" aria-hidden="true"></span>
      <div class="sheet-head"><h2 id="sheet-title">${neg ? '¿Cómo quieres negociar?' : `Contratar a ${esc(p.name.split(' ')[0])}`}</h2><button type="button" class="icon-btn" data-act="close-sheet" aria-label="Cerrar">${ic('x')}</button></div>
      <p class="muted">Disponibilidad: ${s.availability.days.map((d) => DAYS[d]).join(', ')} · ${hh(s.availability.from)} a ${hh(s.availability.to)}</p>
      <div class="dates" role="group" aria-label="Día">${days}</div>
      <div class="two"><label class="fld">Hora de inicio<span class="select">${'<select id="h-hour">' + hours.join('') + '</select>'}${ic('down')}</span></label>
        <div class="fld">Horas<div class="stepper"><button type="button" data-act="hours" data-d="-1" aria-label="Menos horas">−</button><output id="h-hours">${sh.hours}</output><button type="button" data-act="hours" data-d="1" aria-label="Más horas">+</button></div></div></div>
      ${neg ? `<div class="price-box"><span>Precio original</span><span>${sh.hours} h × ${clp(s.ratePerHour)}</span><b>${clp(sh.hours * s.ratePerHour)}</b></div>
        <label class="fld">Tu oferta por hora<span class="money"><span>$</span><input id="h-rate" inputmode="numeric" value="${sh.rate.toLocaleString('es-CL')}" aria-label="Tu oferta por hora"></span></label>` : ''}
      <div class="total-box"><span>${neg ? 'Nuevo total' : 'Total estimado'}</span><b id="h-total">${clp(sh.hours * (neg ? sh.rate : s.ratePerHour))}</b></div>
      <p class="err" id="h-err" role="alert" ${sh.error ? '' : 'hidden'}>${esc(sh.error || '')}</p>
      <p class="fine">El tiempo extra se cobra en bloques de ${st.settings.extraBlockMinutes} min después de ${st.settings.graceMinutes} min de tolerancia.</p>
      <button class="btn orange block" type="submit">${neg ? 'Enviar oferta' : 'Enviar solicitud'}</button>
    </form></div>`;
  }

  function myBookings() {
    const u = me();
    return st.bookings.filter((b) => b.clientId === u.id || b.providerId === u.id).sort((a, b) => (a.status === 'paid') - (b.status === 'paid') || (b.date > a.date ? 1 : -1));
  }

  function activity() {
    const u = me(); const list = myBookings();
    return `<section class="scr paper"><header class="page-head"><h1>Actividad</h1><p class="muted">Tus contrataciones y las solicitudes de tus servicios.</p></header>
      <div class="scroll"><ul class="bk-list" id="bk-list">${list.map((b) => { const s = service(b.serviceId); const asProvider = b.providerId === u.id; const other = user(asProvider ? b.clientId : b.providerId); return `<li><button class="bk" data-go="booking" data-id="${b.id}">
        ${avatar(other, 44)}<span class="bk-body"><span class="bk-role">${asProvider ? 'Te contrata' : 'Contrataste'}</span><b>${esc(s.title)}</b><span class="muted">${esc(other.name)}</span><span class="muted">${dateLabel(b.date)} · ${hh(b.startHour)} · ${b.hours} h</span></span>
        <span class="bk-side"><span class="status st-${b.status}" data-bstatus="${b.id}">${D.STATUS_LABEL[b.status]}</span><b>${clp(b.totals ? b.totals.total : b.hours * b.ratePerHour)}</b></span></button></li>`; }).join('')}</ul>
      ${list.length ? '' : emptyState('Sin actividad', 'Cuando contrates o te contraten, lo verás aquí.')}</div></section>`;
  }

  function bookingDetail() {
    const b = booking(route.p.id); const s = service(b.serviceId); const u = me();
    const asProvider = b.providerId === u.id; const other = user(asProvider ? b.clientId : b.providerId);
    const negotiated = b.ratePerHour !== b.originalRate || b.offer;
    let actions = '';
    if (b.status === 'requested' && !asProvider) actions = `<p class="wait-msg">${ic('clock')}Esperando la respuesta de ${esc(other.name.split(' ')[0])}…</p><button class="btn ghost-green block" data-act="b" data-a="cancel">Cancelar solicitud</button>`;
    if (b.status === 'requested' && asProvider) actions = `<div class="offer-box"><b>${esc(other.name.split(' ')[0])} propone ${clp(b.ratePerHour)}/h</b><span>Tu precio publicado es ${clp(b.originalRate)}/h · total ${clp(b.hours * b.ratePerHour)}</span></div>
      <div class="three"><button class="btn green" data-act="b" data-a="accept">Aceptar</button><button class="btn ghost-green" data-act="counter-open">Contraofertar</button><button class="btn ghost-red" data-act="b" data-a="reject">Rechazar</button></div>
      ${ui.counter ? `<form class="counter" id="counter-form"><label class="fld">Tu contraoferta por hora<span class="money"><span>$</span><input id="c-rate" inputmode="numeric" value="${Math.round((b.originalRate + b.ratePerHour) / 2 / 500) * 500}"></span></label><p class="err" id="c-err" hidden></p><button class="btn orange block">Enviar contraoferta</button></form>` : ''}`;
    if (b.status === 'countered' && !asProvider) actions = `<div class="offer-box"><b>${esc(other.name.split(' ')[0])} contraoferta ${clp(b.offer.counterRate)}/h</b><span>Tu oferta fue ${clp(b.offer.proposedRate)}/h · nuevo total ${clp(b.hours * b.offer.counterRate)}</span></div>
      <div class="two"><button class="btn ghost-red" data-act="b" data-a="reject">Rechazar</button><button class="btn green" data-act="b" data-a="accept-counter">Aceptar ${clp(b.offer.counterRate)}/h</button></div>`;
    if (b.status === 'countered' && asProvider) actions = `<p class="wait-msg">${ic('clock')}Enviaste una contraoferta de ${clp(b.offer.counterRate)}/h. Esperando respuesta…</p>`;
    if (b.status === 'accepted') actions = `<button class="btn orange block" data-act="start-open">${ic('timer')}Iniciar servicio</button><button class="btn link-btn" data-act="b" data-a="cancel">Cancelar</button>`;
    if (b.status === 'in_progress') actions = `<button class="btn orange block" data-go="live" data-id="${b.id}">${ic('timer')}Ver cronómetro</button>`;
    if (b.status === 'finished') actions = `<button class="btn orange block" data-go="summary" data-id="${b.id}">${asProvider ? 'Ver resumen y confirmar pago' : 'Ver resumen y pagar'}</button>`;
    const t = b.totals;
    return `<section class="scr paper">${backbar(s.title)}
      <div class="scroll">
        <div class="bk-head">${avatar(other, 52)}<div><span class="bk-role">${asProvider ? 'Cliente' : 'Presta el servicio'}</span><b>${esc(other.name)}</b><span class="muted">${esc(other.comuna)}</span></div><span class="status big st-${b.status}" id="b-status">${D.STATUS_LABEL[b.status]}</span></div>
        <div class="facts">
          <div>${ic('calendar')}<span>Día</span><b>${dateLabel(b.date)}</b></div>
          <div>${ic('clock')}<span>Hora</span><b>${hh(b.startHour)}</b></div>
          <div>${ic('timer')}<span>Horas</span><b>${b.hours} h</b></div>
          <div>${ic('cash')}<span>Valor hora</span><b>${negotiated && b.ratePerHour !== b.originalRate ? `<s>${clp(b.originalRate)}</s> ` : ''}${clp(b.ratePerHour)}</b></div>
        </div>
        ${t ? `<div class="totals-card"><div><span>Total</span><b>${clp(t.total)}</b></div><div><span>Comisión Haru ${Math.round(t.commissionRate * 100)} %</span><span>${clp(t.commission)}</span></div><div><span>${asProvider ? 'Recibiste' : esc(other.name.split(' ')[0]) + ' recibió'}</span><span>${clp(t.providerNet)}</span></div>${b.review ? `<div><span>Calificación</span><span>${'★'.repeat(b.review.stars)}</span></div>` : ''}</div>`
          : `<div class="totals-card"><div><span>Total estimado</span><b id="b-total">${clp(b.hours * b.ratePerHour)}</b></div></div>`}
        <div class="actions" id="b-actions">${actions}</div>
        <h2 class="h3 pad">Chat</h2>
        <ul class="chat" id="chat">${(b.chat || []).map((m) => `<li class="msg${m.from === u.id ? ' mine' : ''}">${esc(m.text)}</li>`).join('') || '<li class="muted center">Escribe para coordinar los detalles.</li>'}</ul>
      </div>
      <form class="chat-bar" id="chat-form"><input id="chat-in" placeholder="Escribe un mensaje" aria-label="Mensaje" autocomplete="off"><button class="icon-btn send" aria-label="Enviar">${ic('send')}</button></form>
      ${ui.sheet && ui.sheet.type === 'start' ? `<div class="sheet-wrap" data-act="close-sheet"><div class="sheet confirm" role="dialog" aria-modal="true" aria-labelledby="st-t"><span class="grab"></span>${avatar(other, 64)}<h2 id="st-t">¿Iniciar servicio?</h2><p>${asProvider ? `Confirma que llegaste con ${esc(other.name.split(' ')[0])}.` : `${esc(other.name.split(' ')[0])} quiere iniciar el servicio. El cronómetro empieza ahora.`}</p><div class="two"><button class="btn ghost-green" data-act="close-sheet">Todavía no</button><button class="btn orange" data-act="b" data-a="start">Comenzar</button></div></div></div>` : ''}
    </section>`;
  }

  function elapsedMin(b) { return Math.floor((Date.now() - b.startedAt + (b.simOffset || 0)) / 60000); }
  function elapsedMs(b) { return Date.now() - b.startedAt + (b.simOffset || 0); }
  const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

  function live() {
    const b = booking(route.p.id); const s = service(b.serviceId);
    return `<section class="scr leaves live">${backbar('', '<span class="icon-btn ghost"></span>').replace('class="backbar"', 'class="backbar on-dark"')}
      <h1 class="live-title">Servicio en progreso</h1><p class="live-sub">${esc(s.title)} · ${b.hours} h</p>
      <div class="ring-card glass">
        <svg class="ring" viewBox="0 0 220 220" aria-hidden="true"><circle cx="110" cy="110" r="96" class="ring-bg"/><circle cx="110" cy="110" r="96" class="ring-fg" id="ring-fg" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/></svg>
        <div class="ring-center"><span id="ring-label">Tiempo restante</span><b id="ring-time">--:--:--</b><small id="ring-elapsed"></small></div>
      </div>
      <div class="extra-row glass"><span>${ic('clock')}Tiempo extra</span><b id="extra-time">+00:00:00</b></div>
      <div class="sim" role="group" aria-label="Simular el paso del tiempo (demo)"><span>Demo · simular tiempo</span><button class="chip dark" data-act="sim" data-min="15">+15 min</button><button class="chip dark" data-act="sim" data-min="60">+1 h</button></div>
      <button class="btn white block" data-act="finish-open">Terminar servicio</button>
      ${ui.sheet && ui.sheet.type === 'finish' ? `<div class="sheet-wrap" data-act="close-sheet"><div class="sheet confirm" role="dialog" aria-modal="true" aria-labelledby="fin-t"><span class="grab"></span><h2 id="fin-t">¿Terminar el servicio?</h2><p>Se registrará el tiempo real y el extra para calcular el total.</p><div class="two"><button class="btn ghost-green" data-act="close-sheet">Seguir</button><button class="btn orange" data-act="b" data-a="finish">Terminar</button></div></div></div>` : ''}
    </section>`;
  }
  let liveT;
  function tickLive() {
    clearInterval(liveT);
    if (route.name !== 'live') return;
    const upd = () => {
      const b = booking(route.p.id); if (!b || b.status !== 'in_progress') return;
      const planned = b.hours * 3600000; const el = elapsedMs(b);
      const fg = $('#ring-fg'); if (!fg) return;
      const over = el > planned;
      fg.style.strokeDashoffset = over ? 0 : 100 - (el / planned) * 100;
      fg.classList.toggle('over', over);
      $('#ring-label').textContent = over ? 'Tiempo extra' : 'Tiempo restante';
      $('#ring-time').textContent = over ? '+' + fmt(el - planned) : fmt(planned - el);
      $('#ring-time').classList.toggle('over', over);
      $('#ring-elapsed').textContent = `Transcurrido ${fmt(el)}`;
      $('#extra-time').textContent = '+' + fmt(over ? el - planned : 0);
    };
    upd(); liveT = setInterval(upd, 1000);
  }

  function summary() {
    const b = booking(route.p.id); const s = service(b.serviceId); const u = me();
    const asProvider = b.providerId === u.id; const prov = user(b.providerId); const t = b.totals;
    const pays = D.availablePayments(s); const sel = ui.pay || pays[0].id; const rv = ui.review || { stars: 0, badge: null };
    return `<section class="scr leaves summary">${backbar('').replace('class="backbar"', 'class="backbar on-dark"')}
      <h1 class="live-title">Resumen del servicio</h1>
      <div class="sum-card glass">
        <span class="muted-l">Tiempo</span><b class="sum-time" id="sum-time">${dur(b.realMinutes)}</b><span class="sum-extra">+${dur(t.extraMinutes).replace(/^0:/, '0:')}m</span>
        <dl class="lines">
          <div><dt>${b.hours} h × ${clp(b.ratePerHour)}</dt><dd>${clp(t.hoursValue)}</dd></div>
          <div><dt>Tiempo extra ${t.extraBillable ? `(${t.extraBillable} min)` : '(dentro de la tolerancia)'}</dt><dd id="sum-extra">${clp(t.extraValue)}</dd></div>
          <div class="tot"><dt>Total</dt><dd id="sum-total">${clp(t.total)}</dd></div>
          <div class="sub"><dt>Comisión Haru ${Math.round(t.commissionRate * 100)} %${t.commissionRate < st.settings.commissionRate ? ' (insignias)' : ''}</dt><dd id="sum-commission">−${clp(t.commission)}</dd></div>
          <div class="sub"><dt>${asProvider ? 'Recibirás' : `${esc(prov.name.split(' ')[0])} recibe`}</dt><dd id="sum-net">${clp(t.providerNet)}</dd></div>
        </dl>
        ${asProvider ? `<p class="sum-msg">Has finalizado el servicio, el total que recibirás es <b>${clp(t.providerNet)}</b>.</p>` : `
        <h2 class="h3 light">Califica el servicio</h2>
        <div class="stars" role="radiogroup" aria-label="Calificación">${[1, 2, 3, 4, 5].map((n) => `<button class="star${rv.stars >= n ? ' on' : ''}" data-act="stars" data-n="${n}" role="radio" aria-checked="${rv.stars === n}" aria-label="${n} ${n === 1 ? 'estrella' : 'estrellas'}">${ic('star', 'fill')}</button>`).join('')}</div>
        <h2 class="h3 light">Honrar con insignia <small>(opcional)</small></h2>
        <div class="badge-pick">${D.BADGES.map((x) => `<button class="badge-opt${rv.badge === x.id ? ' on' : ''}" data-act="badge" data-b="${x.id}" aria-pressed="${rv.badge === x.id}">${ic('medal')}${x.label}</button>`).join('')}</div>`}
        <h2 class="h3 light">${asProvider ? 'Pago recibido por' : 'Método de pago'}</h2>
        <div class="pay-pick">${pays.map((m) => `<button class="pay-opt${sel === m.id ? ' on' : ''}" data-act="pay" data-p="${m.id}" aria-pressed="${sel === m.id}">${ic(m.id === 'cash' ? 'cash' : 'bank')}${m.label}</button>`).join('')}</div>
        ${sel === 'transfer' ? `<p class="fine light">Transferir a ${esc(prov.name)} · ${esc(s.bank || prov.bank || '')}</p>` : ''}
        <p class="err" id="sum-err" role="alert" hidden></p>
      </div>
      <div class="two"><button class="btn ghost-light" data-act="back">Después</button><button class="btn white" data-act="b" data-a="pay" id="pay-btn">${asProvider ? 'Confirmar pago' : '¡Gracias! Pagar ' + clp(t.total)}</button></div>
    </section>`;
  }

  function notifications() {
    const u = me(); const list = st.notifications.filter((n) => n.userId === u.id);
    const icn = { offer: 'handshake', reminder: 'clock', review: 'star', applicant: 'user', moderation: 'verified', status: 'check', chat: 'chat' };
    return `<section class="scr paper"><header class="page-head row-between"><div><h1>Notificaciones</h1><p class="muted">Contrataciones, aspirantes y recordatorios.</p></div>${list.some((n) => !n.read) ? '<button class="link" data-act="read-all">Marcar todo como leído</button>' : ''}</header>
      <div class="scroll"><ul class="notif-list" id="notif-list">${list.map((n) => `<li><button class="notif${n.read ? '' : ' unread'}" data-act="open-notif" data-id="${n.id}"><span class="n-ic">${ic(icn[n.type] || 'bell')}</span><span><span class="n-text">${esc(n.text)}</span><small class="muted">${ago(n.at)}</small></span></button></li>`).join('')}</ul>
      ${list.length ? '' : emptyState('Todo tranquilo', 'Te avisaremos cuando alguien quiera contratarte o falte poco para un servicio.')}</div></section>`;
  }

  function profile() {
    const u = me(); const mine = st.bookings.filter((b) => b.providerId === u.id && b.status === 'paid');
    const earned = mine.reduce((a, b) => a + b.totals.providerNet, 0);
    const rate = Math.round(D.commissionRateFor(u, st.settings) * 100);
    return `<section class="scr paper"><div class="scroll">
      <div class="prof-hero leaves">${avatar(u, 88)}<h1>${esc(u.name)}</h1><p>${ic('pin')}${esc(u.comuna)} · ${stars(u.rating)} (${u.ratingCount})</p></div>
      <div class="prof-stats"><div><b>${mine.length}</b><span>${mine.length === 1 ? 'servicio realizado' : 'servicios realizados'}</span></div><div><b>${clp(earned)}</b><span>recibido neto</span></div><div><b>${rate} %</b><span>comisión Haru</span></div></div>
      <h2 class="h3 pad">Insignias</h2><div class="badges pad">${u.badges.length ? u.badges.map((b) => `<span class="badge">${ic('medal')}${esc(D.BADGES.find((x) => x.id === b).label)}</span>`).join('') : '<span class="muted">Aún no tienes insignias.</span>'}</div>
      <p class="fine pad">Con ${st.settings.badgesForReduced} insignias distintas la comisión baja a ${Math.round(st.settings.reducedCommissionRate * 100)} %.</p>
      <ul class="menu">
        <li><span>${ic('bank')}Datos de pago</span><span class="muted">${esc(u.bank || 'Sin cuenta registrada')}</span></li>
        <li><button data-act="to-admin">${ic('panel')}Abrir panel de administración <small>(demo)</small>${ic('chev')}</button></li>
        <li><button data-act="reset">${ic('refresh')}Reiniciar demo${ic('chev')}</button></li>
        <li><button data-act="logout">${ic('logout')}Cerrar sesión${ic('chev')}</button></li>
      </ul>
      <a class="sign dark" href="https://ricorp.cl" target="_blank" rel="noopener"><span>desarrollada por</span><img src="/ricorp-logo.svg" alt="ricorp.cl" width="70" height="16"></a>
    </div></section>`;
  }

  // ---------- crear servicio ----------
  const GALLERY = ['img/p12.webp', 'img/p01.webp', 'img/p02.webp', 'img/p03.webp', 'img/p04.webp', 'img/p05.webp', 'img/p06.webp', 'img/p07.webp', 'img/p08.webp', 'img/p09.webp', 'img/p10.webp', 'img/p11.webp', 'img/r1.webp', 'img/r2.webp', 'img/r5.webp', 'img/r6.webp'];
  function createForm() {
    const e = ui.err; const f = ui.form || (ui.form = { days: [1, 2, 3, 4, 5], unit: 'años', goes: true, cash: true, transfer: true });
    const errL = (k) => (e[k] ? `<span class="f-err" data-err="${k}">${esc(e[k])}</span>` : '');
    const u = me(); const rate = Math.round(D.commissionRateFor(u, st.settings) * 100);
    const hours = (sel) => Array.from({ length: 17 }, (_, i) => i + 6).map((h) => `<option value="${h}"${h === sel ? ' selected' : ''}>${hh(h)}</option>`).join('');
    return `<section class="scr paper">${backbar('Crear servicio')}
      <form class="scroll form" id="create-form" novalidate>
        <div class="fld">Vitrina de fotos <small class="muted">(hasta 4)</small>
          <div class="photos">${ui.photos.map((ph, i) => `<span class="ph-it"><img src="${ph}" alt="" width="72" height="72"><button type="button" class="ph-x" data-act="ph-del" data-i="${i}" aria-label="Quitar foto">${ic('x')}</button></span>`).join('')}
          ${ui.photos.length < 4 ? `<button type="button" class="ph-add" data-act="ph-open">${ic('camera')}<span>añadir</span></button>` : ''}</div>
          ${ui.picker ? `<div class="picker" role="group" aria-label="Elegir foto">${GALLERY.map((g) => `<button type="button" data-act="ph-pick" data-src="${g}"><img src="${g}" alt="" width="64" height="64" loading="lazy"></button>`).join('')}</div>` : ''}</div>
        <label class="fld">Nombre del servicio<input id="c-title" maxlength="60" value="${esc(f.title || '')}" placeholder="Ej.: Acompañamiento a exámenes">${errL('title')}</label>
        <label class="fld">Categoría<span class="select"><select id="c-cat"><option value="">Elige una categoría</option>${D.CATEGORIES.map((c) => `<option value="${c.id}"${f.category === c.id ? ' selected' : ''}>${c.label}</option>`).join('')}</select>${ic('down')}</span>${errL('category')}</label>
        <label class="fld">Describe el servicio<textarea id="c-desc" rows="4" maxlength="400" placeholder="Qué incluye, qué llevas y para quién es">${esc(f.description || '')}</textarea>${errL('description')}</label>
        <label class="fld">Precio por hora<span class="money"><span>$</span><input id="c-rate" inputmode="numeric" value="${esc(f.rate || '')}" placeholder="10.000"></span>${errL('ratePerHour')}
          <span class="hint">Haru retiene un ${rate} % del total del servicio. <b id="c-net"></b></span></label>
        <div class="fld">Experiencia<div class="two-auto"><span class="select sm"><select id="c-exp">${Array.from({ length: 30 }, (_, i) => `<option${(f.exp || 1) === i + 1 ? ' selected' : ''}>${i + 1}</option>`).join('')}</select>${ic('down')}</span>
          <div class="toggle-seg" role="group" aria-label="Unidad"><button type="button" class="${f.unit === 'meses' ? 'on' : ''}" data-act="unit" data-u="meses">Meses</button><button type="button" class="${f.unit === 'años' ? 'on' : ''}" data-act="unit" data-u="años">Años</button></div></div></div>
        <div class="fld row-between">¿Puedes ir hasta el cliente?<button type="button" class="switch${f.goes ? ' on' : ''}" data-act="sw" data-k="goes" role="switch" aria-checked="${!!f.goes}" aria-label="Ir hasta el cliente"><span></span></button></div>
        <label class="fld">Radio del servicio <b class="r-val" id="c-rad-v">${f.radius || 8} km</b><input id="c-rad" type="range" min="1" max="50" value="${f.radius || 8}">${errL('radiusKm')}</label>
        <div class="fld">Disponibilidad<div class="days pick">${[1, 2, 3, 4, 5, 6, 7].map((d) => `<button type="button" class="day${f.days.includes(d) ? ' on' : ''}" data-act="day" data-d="${d}" aria-pressed="${f.days.includes(d)}" aria-label="${DAYS[d]}">${DAY1[d]}</button>`).join('')}</div>${errL('days')}
          <div class="two-auto hours-row"><span class="select sm"><select id="c-from" aria-label="Desde">${hours(f.from || 9)}</select>${ic('down')}</span><span class="muted">a</span><span class="select sm"><select id="c-to" aria-label="Hasta">${hours(f.to || 19)}</select>${ic('down')}</span></div>${errL('hours')}</div>
        <div class="fld">Métodos de pago
          <div class="row-between sw-row"><span>${ic('cash')}¿Aceptas efectivo?</span><button type="button" class="switch${f.cash ? ' on' : ''}" data-act="sw" data-k="cash" role="switch" aria-checked="${!!f.cash}" aria-label="Acepta efectivo"><span></span></button></div>
          <div class="row-between sw-row"><span>${ic('bank')}Transferencia</span><button type="button" class="switch${f.transfer ? ' on' : ''}" data-act="sw" data-k="transfer" role="switch" aria-checked="${!!f.transfer}" aria-label="Acepta transferencia"><span></span></button></div>
          ${f.transfer ? `<input id="c-bank" value="${esc(f.bank ?? u.bank ?? '')}" placeholder="Banco y número de cuenta" aria-label="Banco y cuenta">` : ''}${errL('payment')}${errL('bank')}</div>
        <button class="btn orange block" type="submit">Publicar servicio</button>
        <p class="fine center">Lo revisa el equipo de Haru antes de mostrarlo (normalmente en menos de 24 h).</p>
      </form></section>`;
  }
  function readCreateForm() {
    const f = ui.form; const v = (id) => ($('#' + id) ? $('#' + id).value : undefined);
    if (!$('#c-title')) return f;
    Object.assign(f, { title: v('c-title'), category: v('c-cat'), description: v('c-desc'), rate: v('c-rate'), exp: +v('c-exp'), radius: +v('c-rad'), from: +v('c-from'), to: +v('c-to') });
    if ($('#c-bank')) f.bank = v('c-bank');
    return f;
  }

  // ---------- shell ----------
  const NAV = [['home', 'home', 'Inicio'], ['activity', 'activity', 'Actividad'], ['notifications', 'bell', 'Avisos'], ['profile', 'user', 'Perfil']];
  function bottomNav() {
    const u = me(); const unread = st.notifications.filter((n) => n.userId === u.id && !n.read).length;
    const pending = st.bookings.filter((b) => (b.providerId === u.id && b.status === 'requested') || (b.clientId === u.id && ['countered', 'finished'].includes(b.status))).length;
    return `<nav class="tabbar" aria-label="Navegación principal">${NAV.map(([r, i, l]) => `<button class="tb${route.name === r ? ' on' : ''}" data-nav="${r}" ${route.name === r ? 'aria-current="page"' : ''}>${ic(i)}<span>${l}</span>${r === 'notifications' && unread ? `<i class="tb-dot">${unread}</i>` : ''}${r === 'activity' && pending ? `<i class="tb-dot">${pending}</i>` : ''}</button>`).join('')}</nav>`;
  }

  const SCREENS = { welcome, login: () => loginScreen(false), register: () => loginScreen(true), home, service: serviceDetail, activity, booking: bookingDetail, live, summary, notifications, profile, create: createForm };
  function render() {
    const app = $('#app');
    if (route.name !== 'welcome' && route.name !== 'login' && route.name !== 'register' && !me()) route = { name: 'welcome', p: {} };
    const withNav = ['home', 'activity', 'notifications', 'profile'].includes(route.name);
    app.innerHTML = SCREENS[route.name]() + (withNav ? bottomNav() : '') + (ui.sheet && ui.sheet.type === 'hire' ? hireSheet() : '') + '<p class="toast" role="status" hidden></p>';
    app.dataset.route = route.name;
    tickLive();
    if (route.name === 'create') updateNet();
  }

  function updateNet() {
    const r = +String(($('#c-rate') || {}).value || '').replace(/\D/g, ''); const el = $('#c-net'); if (!el) return;
    if (!r) { el.textContent = ''; return; }
    const rate = D.commissionRateFor(me(), st.settings);
    el.textContent = `Por 2 horas recibes ${clp(2 * r - Math.round(2 * r * rate))}.`;
  }

  // ---------- acciones ----------
  function login(email) {
    const u = st.users.find((x) => x.email && x.email.toLowerCase() === email.toLowerCase());
    if (!u) { ui.login = 'No encontramos una cuenta con ese correo. Regístrate.'; render(); return; }
    st.session = u.id; ui.login = ''; stack.length = 0; tab = 'servicios'; save(); go('home', {}, false); processPending();
  }

  function transition(b, action, extra = {}) {
    b.status = D.nextStatus(b.status, action); Object.assign(b, extra); return b;
  }

  // Demo: el otro lado responde solo después de un momento
  const replyTimers = {};
  function scheduleReply(b) {
    if (replyTimers[b.id]) return;
    replyTimers[b.id] = setTimeout(() => { delete replyTimers[b.id]; simulateOtherSide(b.id); }, 1400);
  }
  function simulateOtherSide(id) {
    const b = booking(id); if (!b) return; const u = me(); if (!u) return;
    const s = service(b.serviceId);
    if (b.status === 'requested' && b.clientId === u.id) {
      const prov = user(b.providerId);
      if (b.offer) {
        const r = D.simulatedProviderReply(b.originalRate, b.offer.proposedRate);
        if (r.action === 'accept') { transition(b, 'accept'); notify(u.id, 'status', `${prov.name} aceptó tu oferta de ${clp(b.ratePerHour)}/h para «${s.title}».`, b.id); }
        else { b.offer.counterRate = r.rate; transition(b, 'counter'); notify(u.id, 'offer', `${prov.name} te hizo una contraoferta: ${clp(r.rate)}/h.`, b.id); }
      } else { transition(b, 'accept'); notify(u.id, 'status', `${prov.name} confirmó «${s.title}» para ${dateLabel(b.date).toLowerCase()} a las ${hh(b.startHour)}.`, b.id); }
      emit(); if (route.name === 'booking' || route.name === 'activity' || route.name === 'home') render(); toast('Tienes una respuesta nueva');
    } else if (b.status === 'countered' && b.providerId === u.id) {
      b.ratePerHour = b.offer.counterRate; transition(b, 'accept');
      notify(u.id, 'status', `${user(b.clientId).name} aceptó tu contraoferta de ${clp(b.ratePerHour)}/h.`, b.id);
      emit(); render(); toast('Aceptaron tu contraoferta');
    }
  }
  function processPending() { const u = me(); if (!u) return; st.bookings.filter((b) => (b.status === 'requested' && b.clientId === u.id) || (b.status === 'countered' && b.providerId === u.id)).forEach(scheduleReply); }

  function bookingAction(a) {
    const b = booking(route.p.id); const u = me(); const s = service(b.serviceId);
    const other = b.providerId === u.id ? b.clientId : b.providerId;
    try {
      if (a === 'accept') { transition(b, 'accept'); notify(other, 'status', `${u.name} aceptó tu solicitud.`, b.id); toast('Solicitud aceptada'); }
      if (a === 'reject') { transition(b, 'reject'); toast('Solicitud rechazada'); }
      if (a === 'cancel') { transition(b, 'cancel'); toast('Solicitud cancelada'); }
      if (a === 'accept-counter') { b.ratePerHour = b.offer.counterRate; transition(b, 'accept'); toast(`Confirmado a ${clp(b.ratePerHour)}/h`); }
      if (a === 'start') { transition(b, 'start', { startedAt: Date.now(), simOffset: 0 }); emit(); go('live', { id: b.id }); return; }
      if (a === 'finish') {
        const realMinutes = elapsedMin(b);
        const totals = D.settle({ hours: b.hours, ratePerHour: b.ratePerHour, realMinutes, provider: user(b.providerId), settings: st.settings });
        transition(b, 'finish', { realMinutes, totals, endedAt: Date.now() }); ui.review = { stars: 0, badge: null }; ui.pay = null;
        emit(); route = { name: 'summary', p: { id: b.id } }; ui.sheet = null; render(); return;
      }
      if (a === 'pay') {
        const asProvider = b.providerId === u.id; const method = ui.pay || D.availablePayments(s)[0].id;
        if (!asProvider) {
          const err = D.validateReview(ui.review || {});
          if (err) { const e = $('#sum-err'); e.textContent = err; e.hidden = false; return; }
          b.review = { ...ui.review };
          Object.assign(s, D.applyRating(s, b.review.stars));
          const prov = user(b.providerId); Object.assign(prov, D.applyRating(prov, b.review.stars));
          if (b.review.badge && !prov.badges.includes(b.review.badge)) prov.badges.push(b.review.badge);
          notify(b.providerId, 'review', `${u.name} calificó tu servicio con ${b.review.stars} estrellas.`, b.id);
        }
        transition(b, 'pay', { payment: method }); emit(); stack.length = 0; route = { name: 'booking', p: { id: b.id } }; stack.push({ name: 'activity', p: {} }); render(); toast(asProvider ? 'Pago registrado' : '¡Gracias! Pago registrado');
        return;
      }
    } catch (err) { toast(err.message); }
    emit(); render();
  }

  // ---------- eventos ----------
  function onClick(e) {
    const t = e.target.closest('[data-act],[data-go],[data-nav],[data-tab],[data-cat]');
    if (!t) return;
    if (t.matches('.sheet-wrap') && e.target !== t) return; // clic dentro de la hoja
    const d = t.dataset;
    if (d.tab) { tab = d.tab; render(); return; }
    if (d.cat) { ui.cat = d.cat; render(); return; }
    if (d.nav) { stack.length = 0; if (d.nav === 'home' && route.name === 'home') { $('#app .scroll')?.scrollTo({ top: 0, behavior: 'smooth' }); return; } go(d.nav, {}, false); return; }
    if (d.go) { if (d.go === 'create') { ui.form = null; ui.photos = []; ui.picker = false; } ui.login = ''; ui.counter = false; go(d.go, { id: d.id }); return; }
    const a = d.act;
    if (a === 'back') { ui.counter = false; back(); return; }
    if (a === 'demo') { login('camila@haru.cl'); return; }
    if (a === 'close-sheet') { ui.sheet = null; render(); return; }
    if (a === 'apply') {
      const r = st.requests.find((x) => x.id === d.id); const u = me();
      if (r.clientId === u.id || r.applicants.includes(u.id)) return;
      r.applicants.push(u.id); notify(r.clientId, 'applicant', `${u.name} se postuló a «${r.title}».`);
      notify(u.id, 'applicant', `Te postulaste a «${r.title}». ${user(r.clientId).name} verá tu perfil.`);
      emit(); render(); toast('¡Listo! Te postulaste'); return;
    }
    if (a === 'hire') {
      const s = service(route.p.id); const first = nextDays(7).find((iso) => s.availability.days.includes(new Date(iso + 'T12:00:00').getDay() || 7));
      ui.sheet = { type: 'hire', mode: d.mode, serviceId: s.id, date: first, hour: Math.max(s.availability.from, Math.min(10, s.availability.to - 2)), hours: 2, rate: Math.round(s.ratePerHour * 0.8 / 500) * 500 };
      render(); return;
    }
    if (a === 'pick-date') { ui.sheet.hour = +$('#h-hour').value; readRate(); ui.sheet.date = d.date; ui.sheet.error = null; render(); return; }
    if (a === 'hours') { ui.sheet.hour = +$('#h-hour').value; readRate(); ui.sheet.hours = Math.min(st.settings.maxHours, Math.max(1, ui.sheet.hours + +d.d)); ui.sheet.error = null; render(); return; }
    if (a === 'b') { bookingAction(d.a); return; }
    if (a === 'counter-open') { ui.counter = !ui.counter; render(); return; }
    if (a === 'start-open') { ui.sheet = { type: 'start' }; render(); return; }
    if (a === 'finish-open') { ui.sheet = { type: 'finish' }; render(); return; }
    if (a === 'sim') { const b = booking(route.p.id); b.simOffset = (b.simOffset || 0) + d.min * 60000; emit(); tickLive(); return; }
    if (a === 'stars') { ui.review = { ...(ui.review || {}), stars: +d.n }; render(); return; }
    if (a === 'badge') { ui.review = { ...(ui.review || { stars: 0 }), badge: ui.review && ui.review.badge === d.b ? null : d.b }; render(); return; }
    if (a === 'pay') { ui.pay = d.p; render(); return; }
    if (a === 'read-all') { st.notifications.forEach((n) => { if (n.userId === me().id) n.read = true; }); emit(); render(); return; }
    if (a === 'open-notif') { const n = st.notifications.find((x) => x.id === d.id); n.read = true; emit(); if (n.bookingId && booking(n.bookingId)) go('booking', { id: n.bookingId }); else render(); return; }
    if (a === 'to-admin') { window.HaruShell.setMode('admin'); return; }
    if (a === 'reset') { reset(); toast('Demo reiniciado'); return; }
    if (a === 'logout') { st.session = null; save(); stack.length = 0; go('welcome', {}, false); return; }
    // crear servicio
    if (a === 'ph-open') { readCreateForm(); ui.picker = !ui.picker; render(); return; }
    if (a === 'ph-pick') { readCreateForm(); if (ui.photos.length < 4 && !ui.photos.includes(d.src)) ui.photos.push(d.src); ui.picker = ui.photos.length < 4 && ui.picker; render(); return; }
    if (a === 'ph-del') { readCreateForm(); ui.photos.splice(+d.i, 1); render(); return; }
    if (a === 'unit') { readCreateForm(); ui.form.unit = d.u; render(); return; }
    if (a === 'sw') { readCreateForm(); ui.form[d.k] = !ui.form[d.k]; render(); return; }
    if (a === 'day') { readCreateForm(); const n = +d.d; const days = ui.form.days; ui.form.days = days.includes(n) ? days.filter((x) => x !== n) : [...days, n].sort(); render(); return; }
  }
  function readRate() { const r = $('#h-rate'); if (r) ui.sheet.rate = +r.value.replace(/\D/g, '') || 0; }

  function onSubmit(e) {
    const f = e.target; e.preventDefault();
    if (f.id === 'login-form' || f.id === 'register-form') {
      const email = $('#f-email').value.trim(); const pass = $('#f-pass').value;
      if (f.id === 'register-form') {
        const name = $('#f-name').value.trim();
        if (!name || !email || !pass) ui.login = 'Completa nombre, email y contraseña.';
        else if (!/^\S+@\S+\.\S+$/.test(email)) ui.login = 'Formato de correo incorrecto';
        else if (pass.length < 8) ui.login = 'La contraseña debe tener al menos 8 caracteres.';
        else if (st.users.some((u) => u.email === email.toLowerCase())) ui.login = 'Ese correo ya tiene una cuenta.';
        else { const u = { id: uid('u'), name, email: email.toLowerCase(), avatar: '', comuna: 'Ñuñoa', lat: -33.4569, lng: -70.5976, badges: [], rating: 0, ratingCount: 0 }; st.users.push(u); save(); login(u.email); return; }
        render(); return;
      }
      if (!email || !pass) ui.login = 'Ingresa tu correo y contraseña.';
      else if (!/^\S+@\S+\.\S+$/.test(email)) ui.login = 'Formato de correo incorrecto';
      else { login(email); return; }
      render(); return;
    }
    if (f.id === 'hire-form') {
      const sh = ui.sheet; sh.hour = +$('#h-hour').value; readRate();
      const s = service(sh.serviceId); const p = user(s.providerId); const u = me();
      let err = null;
      if (!D.isWithinAvailability(s, sh.date, sh.hour, sh.hours)) err = `${p.name.split(' ')[0]} no atiende en ese horario: termina a las ${hh(s.availability.to)}.`;
      else if (sh.date === todayISO() && sh.hour <= new Date().getHours()) err = 'Esa hora ya pasó. Elige una más tarde.';
      else if (sh.mode === 'negotiate') err = D.validateOffer({ originalRate: s.ratePerHour, proposedRate: sh.rate, hours: sh.hours }, st.settings);
      if (err) { sh.error = err; render(); return; }
      const neg = sh.mode === 'negotiate';
      const b = { id: uid('b'), serviceId: s.id, clientId: u.id, providerId: p.id, date: sh.date, startHour: sh.hour, hours: sh.hours, ratePerHour: neg ? sh.rate : s.ratePerHour, originalRate: s.ratePerHour, status: 'requested', offer: neg ? { proposedRate: sh.rate, by: u.id } : null, createdAt: todayISO(), chat: [] };
      st.bookings.push(b); notify(p.id, 'offer', `${u.name} quiere contratarte para «${s.title}».`, b.id);
      emit(); ui.sheet = null; go('booking', { id: b.id }); toast(neg ? 'Oferta enviada' : 'Solicitud enviada'); scheduleReply(b); return;
    }
    if (f.id === 'counter-form') {
      const b = booking(route.p.id); const rate = +$('#c-rate').value.replace(/\D/g, '');
      const err = D.validateOffer({ originalRate: b.originalRate, proposedRate: rate, hours: b.hours }, st.settings);
      if (err) { const el = $('#c-err'); el.textContent = err; el.hidden = false; return; }
      b.offer = { ...(b.offer || {}), counterRate: rate }; transition(b, 'counter'); ui.counter = false;
      notify(b.clientId, 'offer', `${me().name} te hizo una contraoferta: ${clp(rate)}/h.`, b.id);
      emit(); render(); toast('Contraoferta enviada'); scheduleReply(b); return;
    }
    if (f.id === 'chat-form') {
      const inp = $('#chat-in'); const text = inp.value.trim(); if (!text) return;
      const b = booking(route.p.id); const u = me(); b.chat = b.chat || []; b.chat.push({ from: u.id, text, at: Date.now() }); emit(); render();
      const other = b.providerId === u.id ? b.clientId : b.providerId; const bid = b.id;
      setTimeout(() => { const bb = booking(bid); if (!bb) return; bb.chat.push({ from: other, text: '¡Perfecto! Quedamos así. Cualquier cosa me escribes por aquí.', at: Date.now() }); emit(); if (route.name === 'booking' && route.p.id === bid) { render(); $('#app .scroll').scrollTo(0, 1e5); } }, 900);
      $('#app .scroll').scrollTo(0, 1e5); $('#chat-in').focus(); return;
    }
    if (f.id === 'create-form') {
      const form = readCreateForm(); const u = me();
      const s = { title: (form.title || '').trim(), category: form.category, description: (form.description || '').trim(), ratePerHour: +String(form.rate || '').replace(/\D/g, ''), radiusKm: form.radius || 8,
        availability: { days: form.days, from: form.from || 9, to: form.to || 19 }, acceptsCash: !!form.cash, acceptsTransfer: !!form.transfer, bank: form.transfer ? (form.bank || '').trim() : '', goesToClient: !!form.goes, experience: { value: form.exp || 1, unit: form.unit } };
      const errs = D.validateService(s);
      if (Object.keys(errs).length) { ui.err = errs; render(); const first = $('#app .f-err'); first && first.scrollIntoView({ block: 'center' }); return; }
      st.services.push({ ...s, id: uid('s'), providerId: u.id, status: 'pending', photos: ui.photos.length ? [...ui.photos] : [u.avatar || 'img/empty.webp'], rating: 0, ratingCount: 0, createdAt: todayISO() });
      notify(u.id, 'moderation', `«${s.title}» quedó en revisión. Te avisamos cuando esté publicado.`);
      emit(); ui.form = null; ui.photos = []; tab = 'crear'; stack.length = 0; go('home', {}, false); toast('Servicio enviado a revisión'); return;
    }
  }

  function onInput(e) {
    const t = e.target;
    if (t.id === 'q') { ui.q = t.value; const pos = t.selectionStart; render(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); return; }
    if (t.id === 'h-rate') { readRate(); const s = service(ui.sheet.serviceId); $('#h-total').textContent = clp(ui.sheet.hours * ui.sheet.rate); void s; return; }
    if (t.id === 'c-rad') { $('#c-rad-v').textContent = t.value + ' km'; return; }
    if (t.id === 'c-rate') { updateNet(); return; }
  }
  function onChange(e) { if (e.target.id === 'sort') { ui.sort = e.target.value; render(); } }

  function reset() { const keep = st.session; st = fresh(); st.session = keep && user(keep) ? keep : null; Object.assign(ui, { cat: 'todas', q: '', sort: 'distance', sheet: null }); tab = 'servicios'; stack.length = 0; save(); route = { name: st.session ? 'home' : 'welcome', p: {} }; emit(); render(); }

  // ---------- modo (app / admin) ----------
  const shell = {
    get state() { return st; }, save: emit, uid, notify, user, service, listeners, reset,
    setMode(mode) {
      document.body.classList.toggle('mode-admin', mode === 'admin'); document.body.classList.toggle('mode-app', mode !== 'admin');
      $('#admin').hidden = mode !== 'admin'; $('#stage').hidden = mode === 'admin';
      document.querySelectorAll('.ms').forEach((b) => { const on = b.dataset.mode === mode; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
      if (mode === 'admin') window.HaruAdmin && window.HaruAdmin.render(); else render();
      history.replaceState(null, '', mode === 'admin' ? '#admin' : '#app');
      window.scrollTo(0, 0);
    },
  };
  window.HaruShell = shell;
  listeners.add(() => { if (document.body.classList.contains('mode-app') && !document.activeElement?.matches('input,textarea,select')) { /* la app se re-renderiza en cada acción */ } });

  const app = $('#app');
  app.addEventListener('click', onClick);
  app.addEventListener('submit', onSubmit);
  app.addEventListener('input', onInput);
  app.addEventListener('change', onChange);
  document.querySelectorAll('.ms').forEach((b) => b.addEventListener('click', () => shell.setMode(b.dataset.mode)));
  const clock = () => { const d = new Date(); $('#sb-time').textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
  clock(); setInterval(clock, 30000);
  window.addEventListener('storage', (e) => { if (e.key === KEY) { try { st = JSON.parse(e.newValue) || st; render(); } catch { /* */ } } });
  // cuando vuelve desde el panel, la app toma el estado nuevo
  shell.refresh = () => render();
  render(); processPending();
  if (location.hash === '#admin') setTimeout(() => shell.setMode('admin'));
})();
