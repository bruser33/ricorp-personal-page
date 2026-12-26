/* SmartCorp 2026 · demo estático (vanilla JS, estado en localStorage). */
(() => {
  'use strict';
  const KEY = 'smartcorp-v1';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => iso(new Date());
  const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const fdate = (s) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
  const fday = (s) => { const [, m, d] = s.split('-').map(Number); return { d, m: MONTHS[m - 1] }; };
  const ago = (isoStr) => {
    const min = Math.max(0, Math.round((Date.now() - new Date(isoStr).getTime()) / 6e4));
    if (min < 1) return 'ahora'; if (min < 60) return `hace ${min} min`;
    const h = Math.round(min / 60); if (h < 24) return `hace ${h} h`;
    return `hace ${Math.round(h / 24)} d`;
  };

  /* ---------------- reglas de negocio (dominio) ---------------- */
  const Rut = {
    clean: (s) => String(s || '').replace(/[^0-9kK]/g, '').toUpperCase(),
    isValid(s) {
      const c = Rut.clean(s); if (c.length < 8 || c.length > 9) return false;
      const body = c.slice(0, -1), d = c.slice(-1);
      return /^\d+$/.test(body) && window.SMARTCORP_RUT.dv(body) === d;
    },
    format(s) { const c = Rut.clean(s); return window.SMARTCORP_RUT.fmt(c.slice(0, -1)); },
  };
  const WALK_M_PER_MIN = 80;
  const haversine = (a, b) => {
    const R = 6371000, rad = (x) => (x * Math.PI) / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const walkMinutes = (m) => Math.ceil(m / WALK_M_PER_MIN);
  const BIRTHDAY_WINDOW = 30;
  const daysUntilBirthday = (birth, from = new Date()) => {
    const [, m, d] = birth.split('-').map(Number);
    const base = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    let next = new Date(base.getFullYear(), m - 1, d);
    if (next < base) next = new Date(base.getFullYear() + 1, m - 1, d);
    return Math.round((next - base) / 864e5);
  };
  const upcomingBirthdays = (users) => users
    .map((u) => ({ u, days: daysUntilBirthday(u.birth) }))
    .filter((x) => x.days <= BIRTHDAY_WINDOW)
    .sort((a, b) => a.days - b.days);
  const visibleNews = (news, day = today()) => news
    .filter((n) => n.publishAt <= day)
    .sort((a, b) => (b.pinned - a.pinned) || b.publishAt.localeCompare(a.publishAt));
  const canRsvp = (ev, rut, day = today()) => {
    if (ev.date < day) return { ok: false, why: 'Evento finalizado' };
    if (ev.rsvps.includes(rut)) return { ok: false, why: 'Ya confirmaste' };
    if (ev.rsvps.length >= ev.capacity) return { ok: false, why: 'Cupo completo' };
    return { ok: true };
  };
  const POST_MAX = 280;
  const validPost = (t) => { const s = t.trim(); return s.length >= 1 && s.length <= POST_MAX; };
  const canDeletePost = (post, user) => post.author === user.rut || user.role === 'manager';
  const genCode = (name, taken) => {
    const pre = (norm(name).replace(/[^a-z]/g, '').slice(0, 3) || 'emp').toUpperCase().padEnd(3, 'X');
    let c; do { c = `${pre}-${String(Math.floor(1000 + Math.random() * 9000))}`; } while (taken.includes(c));
    return c;
  };
  const genPass = () => String(Math.floor(100000 + Math.random() * 900000));
  /* Audiencias de mensaje (Strategy): cada una resuelve sus destinatarios. */
  const Audiences = {
    one: { label: 'Una persona', resolve: (members, v) => members.filter((m) => m.rut === v) },
    area: { label: 'Un área', resolve: (members, v) => members.filter((m) => m.area === v && m.role !== 'manager') },
    all: { label: 'Todo el equipo', resolve: (members) => members.filter((m) => m.role !== 'manager') },
  };

  /* ---------------- estado ---------------- */
  const fresh = () => ({ ...window.SMARTCORP_SEED(), session: null, seq: 100 });
  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch { st = fresh(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* modo privado */ } };
  const nid = (p) => `${p}${++st.seq}`;
  const me = () => st.users.find((u) => u.rut === st.session);
  const co = () => st.companies.find((c) => c.id === me()?.companyId);
  const members = () => st.users.filter((u) => u.companyId === co().id);
  const byRut = (r) => st.users.find((u) => u.rut === r);
  const of = (arr) => arr.filter((x) => (x.companyId || 'andesur') === co().id);
  const avatar = (u, cls = 'av') => u.avatar
    ? `<img class="${cls}" src="img/${u.avatar}.webp" alt="" loading="lazy">`
    : `<span class="${cls} av-ini" aria-hidden="true">${esc(u.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</span>`;

  /* ---------------- acceso ---------------- */
  const showErr = (id, msg) => { const e = $(id); e.textContent = msg; e.hidden = !msg; };
  $$('[data-auth]').forEach((b) => b.addEventListener('click', () => {
    $$('[data-auth]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
    $$('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.auth; });
  }));
  function login(rut, pass) {
    if (!rut || !pass) return 'Ingresa tu RUT y tu clave.';
    if (!Rut.isValid(rut)) return 'RUT no válido. Revisa el dígito verificador.';
    const u = byRut(Rut.format(rut));
    if (!u || u.pass !== pass) return 'RUT o clave incorrectos.';
    st.session = u.rut; save();
    location.hash = u.role === 'manager' ? '#/admin/resumen' : '#/app/inicio';
    route();
    return '';
  }
  $('#login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    showErr('#login-err', login($('#l-rut').value.trim(), $('#l-pass').value));
  });
  const demo = (who) => { $('#l-rut').value = who === 'mgr' ? '9.876.543-3' : '12.345.678-5'; $('#l-pass').value = 'demo2026'; $('#login-form').requestSubmit(); };
  $('#demo-emp').addEventListener('click', () => demo('emp'));
  $('#demo-mgr').addEventListener('click', () => demo('mgr'));

  $('#company-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = (id) => $(id).value.trim();
    const name = v('#c-name'), crut = v('#c-rut'), admin = v('#c-admin'), arut = v('#c-arut'), mail = v('#c-mail'), pass = $('#c-pass').value;
    if (!name || !crut || !admin || !arut || !mail || !pass) return showErr('#company-err', 'Completa todos los campos obligatorios.');
    if (!Rut.isValid(crut)) return showErr('#company-err', 'RUT de la empresa no válido.');
    if (!Rut.isValid(arut)) return showErr('#company-err', 'RUT del administrador no válido.');
    if (byRut(Rut.format(arut))) return showErr('#company-err', 'Ese RUT ya está registrado.');
    if (!/^\S+@\S+\.\S+$/.test(mail)) return showErr('#company-err', 'El correo no es válido.');
    if (pass.length < 6) return showErr('#company-err', 'La clave debe tener al menos 6 caracteres.');
    showErr('#company-err', '');
    const id = nid('c');
    const code = genCode(name, st.companies.map((c) => c.code));
    st.companies.push({
      id, name, rut: Rut.format(crut), code, slogan: v('#c-slogan') || 'Juntos llegamos más lejos.',
      mission: 'Escribe aquí la misión de tu empresa desde el panel.', vision: 'Escribe aquí la visión de tu empresa.',
      values: ['Compromiso', 'Respeto'], video: { poster: 'img/building.webp', title: `Bienvenidos a ${name}`, length: '1:00' },
      office: st.companies[0].office, founded: new Date().getFullYear(),
    });
    st.users.push({ rut: Rut.format(arut), pass, name: admin, role: 'manager', area: 'Gerencia', title: 'Administrador/a', avatar: '', birth: '1990-01-01', phone: '', email: mail, companyId: id });
    save();
    openDialog(`
      <div class="done-ic">${ic('check')}</div>
      <h3 id="dlg-title">¡${esc(name)} ya está en SmartCorp!</h3>
      <p class="muted">Comparte este código con tu equipo para que se unan desde la app.</p>
      <p class="code-big" id="new-code">${code}</p>
      <button class="btn primary block" id="go-panel">Entrar al panel</button>`);
    $('#go-panel').onclick = () => { closeDialog(); $('#company-form').reset(); login(arut, pass); };
  });

  $('#join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = (id) => $(id).value.trim();
    const code = v('#j-code').toUpperCase(), name = v('#j-name'), rut = v('#j-rut');
    const c = st.companies.find((x) => x.code === code);
    if (!code || !c) return showErr('#join-err', 'Código de empresa no válido.');
    if (!name || !rut || !v('#j-title') || !v('#j-birth')) return showErr('#join-err', 'Completa tus datos.');
    if (!Rut.isValid(rut)) return showErr('#join-err', 'RUT no válido. Revisa el dígito verificador.');
    if (byRut(Rut.format(rut))) return showErr('#join-err', 'Ese RUT ya está registrado.');
    showErr('#join-err', '');
    const pass = genPass();
    st.users.push({ rut: Rut.format(rut), pass, name, role: 'employee', area: $('#j-area').value, title: v('#j-title'), avatar: '', birth: v('#j-birth'), phone: '', email: '', companyId: c.id });
    save();
    openDialog(`
      <div class="done-ic">${ic('key')}</div>
      <h3 id="dlg-title">Te uniste a ${esc(c.name)}</h3>
      <p class="muted">Esta es tu clave. Guárdala: no la volveremos a mostrar.</p>
      <p class="code-big" id="new-pass">${pass}</p>
      <button class="btn primary block" id="go-login">Ir a ingresar</button>`);
    $('#go-login').onclick = () => {
      closeDialog(); $('#join-form').reset();
      $('[data-auth=login]').click(); $('#l-rut').value = Rut.format(rut); $('#l-pass').value = ''; $('#l-pass').focus();
    };
  });

  /* ---------------- diálogo y toast ---------------- */
  const dlg = $('#dlg');
  function openDialog(html) { $('#dlg-body').innerHTML = `<button class="icon-btn dlg-x" aria-label="Cerrar">${ic('x')}</button>${html}`; $('.dlg-x', dlg).onclick = closeDialog; dlg.showModal(); }
  function closeDialog() { if (dlg.open) dlg.close(); }
  dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDialog(); });
  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }

  /* ---------------- navegación ---------------- */
  const APP_NAV = [
    ['inicio', 'Inicio', 'home'], ['noticias', 'Noticias', 'news'], ['muro', 'Muro', 'wall'], ['mensajes', 'Mensajes', 'mail'],
    ['eventos', 'Eventos', 'cal'], ['companeros', 'Compañeros', 'users'], ['lugares', 'Lugares', 'pin'], ['empresa', 'Empresa', 'building'], ['perfil', 'Mi perfil', 'user'],
  ];
  const TABBAR = ['inicio', 'noticias', 'muro', 'mensajes', 'perfil'];
  const ADMIN_NAV = [
    ['resumen', 'Resumen', 'chart'], ['noticias', 'Noticias', 'news'], ['eventos', 'Eventos', 'cal'], ['mensajes', 'Mensajes', 'mail'],
    ['lugares', 'Lugares', 'pin'], ['miembros', 'Miembros', 'users'], ['empresa', 'Empresa', 'building'], ['muro', 'Moderar muro', 'wall'],
  ];
  const unread = () => st.messages.filter((m) => m.to === me().rut && !m.read).length;

  function route() {
    const u = me();
    if (!u) { $('#auth').hidden = false; $('#shell').hidden = true; return; }
    let [, mode, view, id] = (location.hash || '').split('/');
    mode = (mode || '').replace('#', '');
    if (mode !== 'admin' && mode !== 'app') mode = u.role === 'manager' ? 'admin' : 'app';
    if (mode === 'admin' && u.role !== 'manager') { mode = 'app'; view = 'inicio'; history.replaceState(null, '', '#/app/inicio'); toast('El panel es solo para gerencia.'); }
    const nav = mode === 'admin' ? ADMIN_NAV : APP_NAV;
    if (!nav.some((n) => n[0] === view)) view = nav[0][0];
    $('#auth').hidden = true; $('#shell').hidden = false;
    document.body.dataset.mode = mode;
    $('#side-company').textContent = co().name;
    $('#side-nav').innerHTML = (mode === 'admin' ? '<p class="side-lbl">Panel del gerente</p>' : '') + nav.map(([k, l, i]) =>
      `<a href="#/${mode}/${k}" class="${k === view ? 'on' : ''}" data-nav="${k}">${ic(i)}<span>${l}</span>${mode === 'app' && k === 'mensajes' && unread() ? `<em class="pill">${unread()}</em>` : ''}</a>`).join('');
    $('#tabbar').innerHTML = mode === 'app' ? TABBAR.map((k) => { const [, l, i] = APP_NAV.find((n) => n[0] === k); return `<a href="#/app/${k}" class="${k === view ? 'on' : ''}" data-tab="${k}">${ic(i)}<span>${l === 'Mi perfil' ? 'Perfil' : l}</span>${k === 'mensajes' && unread() ? `<em class="pill" id="tab-unread">${unread()}</em>` : ''}</a>`; }).join('')
      : ADMIN_NAV.map(([k, l, i]) => `<a href="#/admin/${k}" class="${k === view ? 'on' : ''}" data-tab="${k}">${ic(i)}<span>${l}</span></a>`).join('');
    const sw = $('#switch-mode');
    sw.hidden = u.role !== 'manager';
    sw.innerHTML = mode === 'admin' ? `${ic('grid')}Ver como colaborador` : `${ic('shield')}Panel del gerente`;
    sw.onclick = () => { location.hash = mode === 'admin' ? '#/app/inicio' : '#/admin/resumen'; };
    $('#to-admin').hidden = !(u.role === 'manager' && mode === 'app');
    $('#to-app').hidden = !(u.role === 'manager' && mode === 'admin');
    $('#me-img').src = u.avatar ? `img/${u.avatar}.webp` : 'icon.svg';
    $('#me-name').innerHTML = `<b>${esc(u.name)}</b><small>${esc(u.title)} · ${esc(co().name)}</small>`;
    const title = nav.find((n) => n[0] === view)[1];
    $('#top-kicker').textContent = mode === 'admin' ? 'Panel del gerente' : co().name;
    $('#top-h').textContent = view === 'inicio' ? `Hola, ${u.name.split(' ')[0]}` : title;
    $('#back').hidden = !(mode === 'app' && view !== 'inicio' && !TABBAR.includes(view));
    $('#me-menu').hidden = true;
    const v = $('#view');
    v.dataset.view = `${mode}-${view}`;
    v.innerHTML = (mode === 'admin' ? ADMIN : APP)[view](id) || '';
    v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter');
    (mode === 'admin' ? ADMIN_BIND : APP_BIND)[view]?.(id);
  }
  window.addEventListener('hashchange', route);
  $('#back').onclick = () => { location.hash = '#/app/inicio'; };
  $('#me-btn').onclick = (e) => { e.stopPropagation(); $('#me-menu').hidden = !$('#me-menu').hidden; };
  document.addEventListener('click', (e) => { if (!e.target.closest('#me-menu')) $('#me-menu').hidden = true; });
  $('#to-admin').onclick = () => { location.hash = '#/admin/resumen'; };
  $('#to-app').onclick = () => { location.hash = '#/app/inicio'; };
  $('#logout').onclick = () => { st.session = null; save(); history.replaceState(null, '', location.pathname); $('#l-pass').value = ''; route(); };
  $('#reset').onclick = () => { st = fresh(); save(); history.replaceState(null, '', location.pathname); route(); toast('Demo reiniciado.'); };

  /* ---------------- vistas del colaborador ---------------- */
  const empty = (img, title, text) => `<div class="empty">${img ? `<img src="img/${img}.webp" alt="" width="160" height="160">` : ''}<h3>${title}</h3><p>${text}</p></div>`;
  const eventCard = (ev) => {
    const { d, m } = fday(ev.date), r = canRsvp(ev, me().rut), mine = ev.rsvps.includes(me().rut), past = ev.date < today();
    const pct = Math.min(100, Math.round((ev.rsvps.length / ev.capacity) * 100));
    return `<li class="ev${past ? ' past' : ''}" data-ev="${ev.id}">
      <div class="ev-date"><b>${d}</b><span>${m}</span></div>
      <div class="ev-body"><h3>${esc(ev.title)}</h3>
        <p class="meta">${ic('clock', 'ic sm')}${esc(ev.time)} · ${ic('pin', 'ic sm')}${esc(ev.place)}</p>
        <div class="cap"><span class="bar"><i style="width:${pct}%"></i></span><span class="cap-n">${ev.rsvps.length}/${ev.capacity}</span></div>
      </div>
      <div class="ev-act">${mine && !past ? `<button class="btn chip-btn on" data-cancel="${ev.id}">${ic('check', 'ic sm')}Voy · Cancelar</button>`
        : `<button class="btn chip-btn" data-rsvp="${ev.id}" ${r.ok ? '' : 'disabled'}>${r.ok ? 'Confirmar' : esc(r.why)}</button>`}</div>
    </li>`;
  };
  const birthdayList = () => {
    const list = upcomingBirthdays(members());
    if (!list.length) return empty('empty-events', 'Sin cumpleaños cercanos', 'No hay cumpleaños en los próximos 30 días.');
    return `<ul class="bdays" id="bdays">${list.map(({ u, days }) => {
      const [, mm, dd] = u.birth.split('-').map(Number);
      return `<li data-bday="${esc(u.rut)}">${avatar(u)}<div><b>${esc(u.name)}</b><small>${esc(u.area)} · ${dd} ${MONTHS[mm - 1]}</small></div>${days === 0 ? '<span class="tag hot">Hoy</span>' : `<span class="tag">en ${days} d</span>`}</li>`;
    }).join('')}</ul>`;
  };
  const APP = {
    inicio() {
      const c = co(), u = me(), n = unread();
      const evs = of(st.events).filter((e) => e.date >= today()).sort((a, b) => a.date.localeCompare(b.date));
      const news = visibleNews(of(st.news));
      const b = upcomingBirthdays(members())[0];
      return `
      <section class="hello">
        <div><p class="eyebrow">${esc(c.slogan)}</p><p class="hello-sub">${evs.length ? `Próximo: <b>${esc(evs[0].title)}</b>, ${fdate(evs[0].date)}` : 'Sin eventos próximos'}</p></div>
      </section>
      <section class="tiles" aria-label="Accesos">
        <a class="tile coral big" href="#/app/perfil" data-tile="perfil">${avatar(u, 'tile-av')}<span class="t-lbl">Mi perfil</span><span class="t-sub">${esc(u.title)}</span></a>
        <a class="tile coral" href="#/app/mensajes" data-tile="mensajes">${ic('mail', 'ic t-ic')}<span class="t-lbl">Mensajes</span>${n ? `<span class="t-badge" id="home-unread">${n} sin leer</span>` : '<span class="t-sub">Al día</span>'}</a>
        <a class="tile sky" href="#/app/companeros" data-tile="companeros">${ic('users', 'ic t-ic')}<span class="t-lbl">Compañeros</span><span class="t-num">${members().length}</span></a>
        <a class="tile paper" href="#/app/noticias" data-tile="noticias">${ic('news', 'ic t-ic')}<span class="t-lbl">Noticias</span><span class="t-sub">${news.length} vigentes</span></a>
        <a class="tile sky" href="#/app/eventos" data-tile="eventos">${ic('cal', 'ic t-ic')}<span class="t-lbl">Eventos</span><span class="t-num">${evs.length}</span></a>
        <a class="tile paper wide" href="#/app/muro" data-tile="muro">${ic('wall', 'ic t-ic')}<span class="t-lbl">Muro</span><span class="t-sub">${of(st.posts).length} publicaciones del equipo</span></a>
        <a class="tile ink wide" href="#/app/lugares" data-tile="lugares">${ic('fork', 'ic t-ic')}<span class="t-lbl">Lugares cercanos</span><span class="t-sub">Dónde almorzar hoy</span></a>
        <a class="tile paper wide" href="#/app/empresa" data-tile="empresa">${ic('building', 'ic t-ic')}<span class="t-lbl">${esc(c.name)}</span><span class="t-sub">Misión, visión y video</span></a>
      </section>
      ${b ? `<section class="card bday-card">${ic('cake', 'ic big-ic')}<div><small>${b.u.rut === u.rut && b.days === 0 ? '¡Feliz cumpleaños!' : b.days === 0 ? 'Hoy está de cumpleaños' : `Cumpleaños en ${b.days} días`}</small><b>${b.u.rut === u.rut && b.days === 0 ? `Que tengas un gran día, ${esc(u.name.split(' ')[0])}` : esc(b.u.name)}</b></div>${avatar(b.u)}</section>` : ''}
      ${news[0] ? `<a class="card news-hl" href="#/app/noticias"><img src="${news[0].img}" alt=""><div><small>${news[0].pinned ? `${ic('tack', 'ic sm')}Fijada` : 'Última noticia'}</small><b>${esc(news[0].title)}</b></div></a>` : ''}
      <section class="wall-peek"><h2 class="h2">Del muro <a class="link" href="#/app/muro">Ver todo${ic('chev', 'ic sm')}</a></h2><ul class="posts">${of(st.posts).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2).map((p) => { const a = byRut(p.author) || { name: 'Ex colaborador', title: '' }; return `<li class="post">${avatar(a)}<div class="post-b"><div class="post-h"><b>${esc(a.name)}</b><small>${ago(p.date)}</small></div><p>${esc(p.text)}</p></div></li>`; }).join('')}</ul></section>`;
    },
    perfil() {
      const u = me();
      return `<section class="profile">
        <div class="pf-head">${avatar(u, 'av xl')}<div><h2>${esc(u.name)}</h2><p>${esc(u.title)}</p><span class="tag">${esc(u.area)}</span></div></div>
        <dl class="dl">
          <div><dt>RUT</dt><dd>${esc(u.rut)}</dd></div>
          <div><dt>Correo</dt><dd>${esc(u.email || '—')}</dd></div>
          <div><dt>Cumpleaños</dt><dd>${fday(u.birth).d} ${fday(u.birth).m}</dd></div>
          <div><dt>Empresa</dt><dd>${esc(co().name)}</dd></div>
        </dl>
        <form class="card form" id="phone-form" novalidate>
          <label>Teléfono<input id="pf-phone" value="${esc(u.phone)}" placeholder="+56 9 1234 5678" inputmode="tel"></label>
          <p class="err" id="pf-err" role="alert" hidden></p>
          <button class="btn primary">Guardar teléfono</button>
        </form>
      </section>`;
    },
    companeros() {
      return `<div class="search">${ic('search')}<input id="mates-q" type="search" placeholder="Buscar por nombre o cargo" aria-label="Buscar compañeros"></div><div id="mates"></div>`;
    },
    muro() {
      return `<form class="card composer" id="post-form">
        ${avatar(me())}<div class="cmp-body"><textarea id="post-text" rows="3" maxlength="400" placeholder="Comparte algo con todo el equipo…" aria-label="Escribe una publicación"></textarea>
        <div class="cmp-foot"><span class="counter" id="post-count">0/${POST_MAX}</span><button class="btn primary sm" id="post-btn" disabled>${ic('send', 'ic sm')}Publicar</button></div></div>
      </form><ul class="posts" id="posts"></ul>`;
    },
    noticias() {
      const list = visibleNews(of(st.news));
      if (!list.length) return empty('empty-inbox', 'Aún no hay noticias', 'Cuando gerencia publique algo, lo verás aquí.');
      return `<ul class="news" id="news">${list.map((n, i) => `<li class="nw${i === 0 ? ' lead' : ''}" data-news="${n.id}">
        <img src="${n.img}" alt="" loading="lazy"><div class="nw-b">${n.pinned ? `<span class="tag hot">${ic('tack', 'ic sm')}Fijada</span>` : ''}
        <h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><small>${fdate(n.publishAt)}</small></div></li>`).join('')}</ul>`;
    },
    eventos() {
      const evs = of(st.events).slice().sort((a, b) => a.date.localeCompare(b.date));
      const up = evs.filter((e) => e.date >= today()), past = evs.filter((e) => e.date < today());
      return `<div id="ev-root"><h2 class="h2">Próximos eventos</h2>${up.length ? `<ul class="evs" id="evs">${up.map(eventCard).join('')}</ul>` : empty('empty-events', 'Sin eventos', 'No hay eventos próximos.')}
        <h2 class="h2">${ic('cake', 'ic')}Cumpleaños · próximos 30 días</h2>${birthdayList()}
        ${past.length ? `<h2 class="h2 muted">Pasados</h2><ul class="evs">${past.map(eventCard).join('')}</ul>` : ''}</div>`;
    },
    mensajes(id) {
      const mine = st.messages.filter((m) => m.to === me().rut).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
      if (id) {
        const m = mine.find((x) => x.id === id);
        if (!m) return empty('empty-inbox', 'Mensaje no encontrado', 'Puede que ya no exista.');
        const f = byRut(m.from);
        return `<article class="card msg-open" id="msg-open"><a class="link" href="#/app/mensajes">${ic('back', 'ic sm')}Bandeja</a>
          <h2>${esc(m.subject)}</h2><div class="from">${avatar(f)}<div><b>${esc(f.name)}</b><small>${esc(f.title)} · ${fdate(m.date)}</small></div></div>
          <p class="msg-text">${esc(m.body)}</p><p class="fine">Mensaje privado: solo tú y gerencia lo ven.</p></article>`;
      }
      if (!mine.length) return empty('empty-inbox', 'Bandeja vacía', 'Aquí llegan los mensajes privados de gerencia.');
      return `<p class="lead-p"><b id="unread-n">${unread()}</b> sin leer</p><ul class="inbox" id="inbox">${mine.map((m) => `<li><a href="#/app/mensajes/${m.id}" class="msg${m.read ? '' : ' unread'}" data-msg="${m.id}">
        <span class="env">${ic('mail')}</span><div><b>${esc(m.subject)}</b><small>${esc(m.body.slice(0, 64))}…</small></div><time>${fday(m.date).d} ${fday(m.date).m}</time></a></li>`).join('')}</ul>`;
    },
    lugares() {
      const types = ['Todos', ...new Set(of(st.places).map((p) => p.type))];
      return `<div class="places-wrap"><div class="map" id="map"><img src="img/map.webp" alt="Mapa ilustrado del barrio de la oficina">
        <span class="pin office" style="${pinPos(co().office)}" title="Oficina">${ic('building', 'ic sm')}</span><div id="pins"></div></div>
        <div class="places-side"><div class="chips" id="ptypes">${types.map((t, i) => `<button class="chip${i ? '' : ' on'}" data-type="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <p class="fine">${ic('building', 'ic sm')}Distancias desde ${esc(co().office.name)}</p><ul class="places" id="places"></ul></div></div>`;
    },
    empresa() {
      const c = co();
      return `<section class="corp">
        <div class="corp-hero"><img src="icon.svg" alt="" width="64" height="64"><div><p class="eyebrow">Desde ${c.founded}</p><h2>${esc(c.name)}</h2><p class="slogan" id="corp-slogan">“${esc(c.slogan)}”</p></div></div>
        <div class="corp-grid">
          <article class="card"><h3>${ic('shield')}Misión</h3><p id="corp-mission">${esc(c.mission)}</p></article>
          <article class="card"><h3>${ic('chart')}Visión</h3><p id="corp-vision">${esc(c.vision)}</p></article>
        </div>
        <div class="values">${c.values.map((v) => `<span>${esc(v)}</span>`).join('')}</div>
        <button class="video" id="corp-video"><img src="${c.video.poster}" alt=""><span class="play">${ic('play')}</span><span class="v-cap"><b>${esc(c.video.title)}</b><small>Video institucional · ${esc(c.video.length)}</small></span></button>
      </section>`;
    },
  };
  const BBOX = { lat: 0.0075, lng: 0.009 };
  const pinPos = (p) => { const o = co().office; const x = ((p.lng - (o.lng - BBOX.lng)) / (2 * BBOX.lng)) * 100; const y = (((o.lat + BBOX.lat) - p.lat) / (2 * BBOX.lat)) * 100; return `left:${x.toFixed(2)}%;top:${y.toFixed(2)}%`; };
  const typeIcon = { Café: 'coffee', Comida: 'fork', Farmacia: 'pill', Banco: 'bank' };

  const APP_BIND = {
    perfil() {
      $('#phone-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = $('#pf-phone').value.replace(/\s+/g, ' ').trim();
        if (!/^\+56 ?9 ?\d{4} ?\d{4}$/.test(v)) { $('#pf-err').textContent = 'Usa el formato +56 9 1234 5678.'; $('#pf-err').hidden = false; return; }
        const d = v.replace(/\D/g, '');
        me().phone = `+56 9 ${d.slice(3, 7)} ${d.slice(7)}`; save(); $('#pf-err').hidden = true; toast('Teléfono actualizado.'); route();
      });
    },
    companeros() {
      const render = () => {
        const q = norm($('#mates-q').value.trim());
        const list = members().filter((u) => !q || norm(u.name).includes(q) || norm(u.title).includes(q));
        const areas = [...new Set(list.map((u) => u.area))].sort((a, b) => (a === 'Gerencia' ? -1 : b === 'Gerencia' ? 1 : a.localeCompare(b)));
        $('#mates').innerHTML = list.length ? areas.map((a) => `<section class="area" data-area="${esc(a)}"><h2 class="h2">${esc(a)} <span>${list.filter((u) => u.area === a).length}</span></h2>
          <ul class="mates">${list.filter((u) => u.area === a).map((u) => `<li><button class="mate" data-mate="${esc(u.rut)}">${avatar(u)}<div><b>${esc(u.name)}</b><small>${esc(u.title)}</small></div>${ic('chev', 'ic sm')}</button></li>`).join('')}</ul></section>`).join('')
          : empty('', 'Sin resultados', 'Prueba con otro nombre o cargo.');
      };
      $('#mates-q').addEventListener('input', render);
      $('#mates').addEventListener('click', (e) => {
        const b = e.target.closest('[data-mate]'); if (!b) return; const u = byRut(b.dataset.mate);
        openDialog(`<div class="mate-card">${avatar(u, 'av xl')}<h3 id="dlg-title">${esc(u.name)}</h3><p class="muted">${esc(u.title)} · ${esc(u.area)}</p>
          <div class="mate-acts">${u.phone ? `<a class="btn soft" href="tel:${esc(u.phone.replace(/\s/g, ''))}">${ic('phone', 'ic sm')}${esc(u.phone)}</a>` : ''}${u.email ? `<a class="btn soft sky" href="mailto:${esc(u.email)}">${ic('mail', 'ic sm')}Correo</a>` : ''}</div></div>`);
      });
      render();
    },
    muro() { bindWall(); },
    eventos() {
      $('#ev-root').addEventListener('click', (e) => {
        const r = e.target.closest('[data-rsvp]'), c = e.target.closest('[data-cancel]');
        if (r) { const ev = st.events.find((x) => x.id === r.dataset.rsvp); if (canRsvp(ev, me().rut).ok) { ev.rsvps.push(me().rut); save(); toast('¡Asistencia confirmada!'); route(); } }
        if (c) { const ev = st.events.find((x) => x.id === c.dataset.cancel); ev.rsvps = ev.rsvps.filter((x) => x !== me().rut); save(); toast('Asistencia cancelada.'); route(); }
      });
    },
    mensajes(id) {
      if (!id) return;
      const m = st.messages.find((x) => x.id === id && x.to === me().rut);
      if (m && !m.read) { m.read = true; save(); const pill = $('[data-nav=mensajes] .pill'); if (pill) pill.remove(); const tp = $('#tab-unread'); if (tp) tp.remove(); }
    },
    lugares() {
      let type = 'Todos';
      const render = () => {
        const o = co().office;
        const list = of(st.places).filter((p) => type === 'Todos' || p.type === type)
          .map((p) => ({ ...p, m: Math.round(haversine(o, p)) })).sort((a, b) => a.m - b.m);
        $('#pins').innerHTML = list.map((p, i) => `<button class="pin" style="${pinPos(p)}" data-place="${p.id}" aria-label="${esc(p.name)}"><span>${i + 1}</span></button>`).join('');
        $('#places').innerHTML = list.map((p, i) => `<li data-place-row="${p.id}"><span class="p-n">${i + 1}</span>${p.img ? `<img src="${p.img}" alt="" loading="lazy">` : `<span class="p-ph">${ic(typeIcon[p.type] || 'pin')}</span>`}
          <div><b>${esc(p.name)}</b><small>${esc(p.type)} · ${esc(p.note)}</small></div><span class="dist" data-m="${p.m}"><b>${p.m} m</b><small>${ic('walk', 'ic sm')}${walkMinutes(p.m)} min</small></span></li>`).join('');
      };
      $('#ptypes').addEventListener('click', (e) => { const b = e.target.closest('[data-type]'); if (!b) return; type = b.dataset.type; $$('#ptypes .chip').forEach((x) => x.classList.toggle('on', x === b)); render(); });
      const focus = (id) => { $$('[data-place-row]').forEach((r) => r.classList.toggle('hl', r.dataset.placeRow === id)); $$('#pins .pin').forEach((r) => r.classList.toggle('hl', r.dataset.place === id)); };
      $('#pins').addEventListener('click', (e) => { const b = e.target.closest('[data-place]'); if (b) { focus(b.dataset.place); $(`[data-place-row="${b.dataset.place}"]`).scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } });
      $('#places').addEventListener('click', (e) => { const r = e.target.closest('[data-place-row]'); if (r) focus(r.dataset.placeRow); });
      render();
    },
    empresa() {
      $('#corp-video').onclick = () => openDialog(`<div class="video-dlg"><img src="${co().video.poster}" alt=""><h3 id="dlg-title">${esc(co().video.title)}</h3><p class="muted">En el demo el video institucional se muestra como póster. En la app real el gerente sube el archivo o un enlace.</p></div>`);
    },
  };

  function bindWall() {
    const ta = $('#post-text'), btn = $('#post-btn'), cnt = $('#post-count');
    const sync = () => { const n = ta.value.trim().length; cnt.textContent = `${n}/${POST_MAX}`; cnt.classList.toggle('over', n > POST_MAX); btn.disabled = !validPost(ta.value); };
    const render = () => {
      const list = of(st.posts).slice().sort((a, b) => b.date.localeCompare(a.date));
      $('#posts').innerHTML = list.length ? list.map((p) => { const a = byRut(p.author) || { name: 'Ex colaborador', title: '', avatar: '' }; return `<li class="post" data-post="${p.id}">${avatar(a)}<div class="post-b"><div class="post-h"><b>${esc(a.name)}</b><small>${esc(a.title)} · ${ago(p.date)}</small>
        ${canDeletePost(p, me()) ? `<button class="icon-btn del" data-del="${p.id}" aria-label="Borrar publicación">${ic('trash', 'ic sm')}</button>` : ''}</div><p>${esc(p.text)}</p></div></li>`; }).join('')
        : empty('', 'El muro está tranquilo', 'Sé la primera persona en publicar.');
    };
    if (ta) {
      ta.addEventListener('input', sync);
      $('#post-form').addEventListener('submit', (e) => {
        e.preventDefault(); if (!validPost(ta.value)) return;
        st.posts.push({ id: nid('w'), author: me().rut, text: ta.value.trim(), date: new Date().toISOString(), companyId: co().id });
        save(); ta.value = ''; sync(); render(); toast('Publicado en el muro.');
      });
    }
    $('#posts').addEventListener('click', (e) => {
      const b = e.target.closest('[data-del]'); if (!b) return;
      const p = st.posts.find((x) => x.id === b.dataset.del);
      if (!p || !canDeletePost(p, me())) return;
      st.posts = st.posts.filter((x) => x !== p); save(); render(); toast('Publicación borrada.');
    });
    render();
  }

  /* ---------------- panel del gerente ---------------- */
  const statusOf = (n) => (n.publishAt > today() ? ['Programada', 'sched'] : n.pinned ? ['Fijada', 'hot'] : ['Publicada', 'ok']);
  const ADMIN = {
    resumen() {
      const c = co(), ms = members(), team = ms.filter((m) => m.role !== 'manager');
      const sent = st.messages.filter((m) => ms.some((x) => x.rut === m.to));
      const readPct = sent.length ? Math.round((sent.filter((m) => m.read).length / sent.length) * 100) : 0;
      const evs = of(st.events).filter((e) => e.date >= today());
      const rsvps = evs.reduce((s, e) => s + e.rsvps.length, 0);
      return `<section class="kpis">
        <div class="kpi"><span>Miembros</span><b id="k-members">${ms.length}</b><small>${team.length} colaboradores</small></div>
        <div class="kpi"><span>Mensajes leídos</span><b id="k-read">${readPct}%</b><small>${sent.length} enviados</small></div>
        <div class="kpi"><span>Confirmaciones</span><b id="k-rsvp">${rsvps}</b><small>${evs.length} eventos próximos</small></div>
        <div class="kpi"><span>Noticias</span><b>${visibleNews(of(st.news)).length}</b><small>${of(st.news).filter((n) => n.publishAt > today()).length} programadas</small></div>
      </section>
      <section class="admin-grid">
        <article class="card invite"><p class="eyebrow">Código de invitación</p><p class="code-big" id="invite-code">${c.code}</p>
          <p class="muted">Tu equipo lo ingresa en «Unirme» y queda asignado a ${esc(c.name)} con una clave generada.</p>
          <div class="row"><button class="btn soft" id="copy-code">${ic('copy', 'ic sm')}Copiar</button><button class="btn soft sky" id="regen-code">${ic('refresh', 'ic sm')}Regenerar</button></div></article>
        <article class="card"><h3>Próximos cumpleaños</h3>${birthdayList()}</article>
      </section>`;
    },
    noticias() {
      const list = of(st.news).slice().sort((a, b) => b.publishAt.localeCompare(a.publishAt));
      return `<div class="admin-cols"><form class="card form" id="news-form" novalidate><h3>${ic('plus')}Nueva noticia</h3>
        <label>Título<input id="nf-title" maxlength="90"></label><label>Texto<textarea id="nf-body" rows="4" maxlength="600"></textarea></label>
        <div class="two"><label>Publicar el<input id="nf-date" type="date" value="${today()}"></label><label>Imagen<select id="nf-img">${[1, 2, 3, 4, 5, 6].map((i) => `<option value="img/n${i}.webp">Foto ${i}</option>`).join('')}</select></label></div>
        <label class="check"><input type="checkbox" id="nf-pin">Fijar arriba</label><p class="err" id="nf-err" hidden></p>
        <button class="btn primary">Publicar</button></form>
        <div><ul class="rows" id="admin-news">${list.length ? list.map((n) => { const [s, k] = statusOf(n); return `<li data-anews="${n.id}"><img src="${n.img}" alt=""><div><b>${esc(n.title)}</b><small>${fdate(n.publishAt)}</small></div><span class="tag ${k}">${s}</span><button class="icon-btn" data-pin="${n.id}" aria-label="${n.pinned ? 'Desfijar' : 'Fijar'}">${ic('tack', 'ic sm')}</button><button class="icon-btn" data-delnews="${n.id}" aria-label="Borrar noticia">${ic('trash', 'ic sm')}</button></li>`; }).join('') : `<li class="row-empty">Aún no publicas noticias.</li>`}</ul></div></div>`;
    },
    eventos() {
      const list = of(st.events).slice().sort((a, b) => a.date.localeCompare(b.date));
      return `<div class="admin-cols"><form class="card form" id="ev-form" novalidate><h3>${ic('plus')}Nuevo evento</h3>
        <label>Título<input id="ef-title"></label><div class="two"><label>Fecha<input id="ef-date" type="date"></label><label>Hora<input id="ef-time" type="time" value="09:00"></label></div>
        <div class="two"><label>Lugar<input id="ef-place"></label><label>Cupo<input id="ef-cap" type="number" min="1" value="20"></label></div><p class="err" id="ef-err" hidden></p>
        <button class="btn primary">Agregar evento</button></form>
        <ul class="rows" id="admin-evs">${list.length ? list.map((e) => `<li data-aev="${e.id}"><span class="ev-date sm"><b>${fday(e.date).d}</b><span>${fday(e.date).m}</span></span><div><b>${esc(e.title)}</b><small>${esc(e.time)} · ${esc(e.place)}</small></div><span class="tag ${e.rsvps.length >= e.capacity ? 'hot' : ''}">${e.rsvps.length}/${e.capacity}</span><button class="icon-btn" data-delev="${e.id}" aria-label="Borrar evento">${ic('trash', 'ic sm')}</button></li>`).join('') : '<li class="row-empty">Sin eventos.</li>'}</ul></div>`;
    },
    mensajes() {
      const ms = members().filter((m) => m.role !== 'manager');
      const sent = st.messages.filter((m) => m.from === me().rut).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
      const areas = [...new Set(ms.map((m) => m.area))];
      return `<div class="admin-cols"><form class="card form" id="msg-form" novalidate><h3>${ic('send')}Enviar mensaje privado</h3>
        <div class="seg sm" id="aud">${Object.entries(Audiences).map(([k, a], i) => `<button type="button" class="seg-b${i ? '' : ' on'}" data-aud="${k}">${a.label}</button>`).join('')}</div>
        <label id="mf-one-l">Para<select id="mf-one">${ms.map((m) => `<option value="${esc(m.rut)}">${esc(m.name)} · ${esc(m.area)}</option>`).join('')}</select></label>
        <label id="mf-area-l" hidden>Área<select id="mf-area">${areas.map((a) => `<option>${esc(a)}</option>`).join('')}</select></label>
        <label>Asunto<input id="mf-subject" maxlength="80"></label><label>Mensaje<textarea id="mf-body" rows="4" maxlength="800"></textarea></label><p class="err" id="mf-err" hidden></p>
        <button class="btn primary">${ic('send', 'ic sm')}Enviar</button></form>
        <ul class="rows" id="admin-msgs">${sent.length ? sent.map((m) => { const t = byRut(m.to); return `<li data-amsg="${m.id}">${avatar(t)}<div><b>${esc(m.subject)}</b><small>Para ${esc(t?.name)} · ${fdate(m.date)}</small></div><span class="tag ${m.read ? 'ok' : 'sched'}">${m.read ? 'Leído' : 'No leído'}</span></li>`; }).join('') : '<li class="row-empty">Aún no envías mensajes.</li>'}</ul></div>`;
    },
    lugares() {
      return `<div class="admin-cols"><form class="card form" id="pl-form" novalidate><h3>${ic('plus')}Agregar lugar</h3>
        <p class="muted">Toca el mapa para ubicarlo.</p>
        <div class="map sm" id="pl-map"><img src="img/map.webp" alt="Mapa para ubicar el lugar"><span class="pin office" style="${pinPos(co().office)}">${ic('building', 'ic sm')}</span><span class="pin new" id="pl-pin" hidden></span></div>
        <div class="two"><label>Nombre<input id="pf-name"></label><label>Tipo<select id="pf-type"><option>Comida</option><option>Café</option><option>Farmacia</option><option>Banco</option></select></label></div>
        <label>Nota<input id="pf-note" placeholder="Ej.: menú del día $6.500"></label><p class="err" id="pl-err" hidden></p>
        <button class="btn primary">Agregar lugar</button></form>
        <ul class="rows" id="admin-places">${of(st.places).map((p) => `<li data-aplace="${p.id}">${p.img ? `<img src="${p.img}" alt="">` : `<span class="p-ph">${ic(typeIcon[p.type] || 'pin')}</span>`}<div><b>${esc(p.name)}</b><small>${esc(p.type)} · ${Math.round(haversine(co().office, p))} m</small></div><button class="icon-btn" data-delplace="${p.id}" aria-label="Borrar lugar">${ic('trash', 'ic sm')}</button></li>`).join('') || '<li class="row-empty">Sin lugares.</li>'}</ul></div>`;
    },
    miembros() {
      const ms = members().slice().sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
      return `<div class="card table-card"><table class="table" id="members"><thead><tr><th>Persona</th><th>Área</th><th>RUT</th><th>Rol</th></tr></thead><tbody>
        ${ms.map((u) => `<tr><td><span class="who">${avatar(u)}<span><b>${esc(u.name)}</b><small>${esc(u.title)}</small></span></span></td><td>${esc(u.area)}</td><td class="num">${esc(u.rut)}</td><td><span class="tag ${u.role === 'manager' ? 'hot' : ''}">${u.role === 'manager' ? 'Gerente' : 'Colaborador'}</span></td></tr>`).join('')}
        </tbody></table></div><p class="fine">Para sumar personas, comparte el código <b>${co().code}</b>.</p>`;
    },
    empresa() {
      const c = co();
      return `<form class="card form corp-form" id="corp-form" novalidate><h3>${ic('building')}Elementos corporativos</h3>
        <label>Eslogan<input id="cf-slogan" value="${esc(c.slogan)}" maxlength="60"></label>
        <label>Misión<textarea id="cf-mission" rows="3">${esc(c.mission)}</textarea></label>
        <label>Visión<textarea id="cf-vision" rows="3">${esc(c.vision)}</textarea></label>
        <label>Valores (separados por coma)<input id="cf-values" value="${esc(c.values.join(', '))}"></label>
        <p class="err" id="cf-err" hidden></p><button class="btn primary">Guardar cambios</button></form>`;
    },
    muro() { return `<p class="muted">Como gerente puedes borrar cualquier publicación que no respete las normas de convivencia.</p><ul class="posts" id="posts"></ul>`; },
  };
  const req = (id, errId, msg) => { const ok = !!$(id).value.trim(); if (!ok) { $(errId).textContent = msg; $(errId).hidden = false; } return ok; };
  const ADMIN_BIND = {
    resumen() {
      $('#copy-code').onclick = () => { navigator.clipboard?.writeText(co().code).catch(() => {}); toast('Código copiado.'); };
      $('#regen-code').onclick = () => { const c = co(); c.code = genCode(c.name, st.companies.map((x) => x.code)); save(); toast('Nuevo código generado. El anterior dejó de funcionar.'); route(); };
    },
    noticias() {
      $('#news-form').addEventListener('submit', (e) => {
        e.preventDefault(); if (!req('#nf-title', '#nf-err', 'Escribe un título.') || !req('#nf-body', '#nf-err', 'Escribe el texto.')) return;
        const d = $('#nf-date').value || today();
        st.news.push({ id: nid('n'), title: $('#nf-title').value.trim(), body: $('#nf-body').value.trim(), img: $('#nf-img').value, date: d, publishAt: d, pinned: $('#nf-pin').checked, companyId: co().id });
        save(); toast(d > today() ? 'Noticia programada.' : 'Noticia publicada.'); route();
      });
      $('#admin-news').addEventListener('click', (e) => {
        const p = e.target.closest('[data-pin]'), d = e.target.closest('[data-delnews]');
        if (p) { const n = st.news.find((x) => x.id === p.dataset.pin); n.pinned = !n.pinned; save(); route(); }
        if (d) { st.news = st.news.filter((x) => x.id !== d.dataset.delnews); save(); toast('Noticia borrada.'); route(); }
      });
    },
    eventos() {
      $('#ev-form').addEventListener('submit', (e) => {
        e.preventDefault(); if (!req('#ef-title', '#ef-err', 'Escribe un título.') || !req('#ef-date', '#ef-err', 'Elige la fecha.') || !req('#ef-place', '#ef-err', 'Indica el lugar.')) return;
        const cap = parseInt($('#ef-cap').value, 10); if (!(cap >= 1)) { $('#ef-err').textContent = 'El cupo debe ser 1 o más.'; $('#ef-err').hidden = false; return; }
        st.events.push({ id: nid('e'), title: $('#ef-title').value.trim(), date: $('#ef-date').value, time: $('#ef-time').value || '09:00', place: $('#ef-place').value.trim(), capacity: cap, rsvps: [], companyId: co().id });
        save(); toast('Evento agregado.'); route();
      });
      $('#admin-evs').addEventListener('click', (e) => { const d = e.target.closest('[data-delev]'); if (d) { st.events = st.events.filter((x) => x.id !== d.dataset.delev); save(); route(); } });
    },
    mensajes() {
      let aud = 'one';
      $('#aud').addEventListener('click', (e) => { const b = e.target.closest('[data-aud]'); if (!b) return; aud = b.dataset.aud; $$('#aud .seg-b').forEach((x) => x.classList.toggle('on', x === b)); $('#mf-one-l').hidden = aud !== 'one'; $('#mf-area-l').hidden = aud !== 'area'; });
      $('#msg-form').addEventListener('submit', (e) => {
        e.preventDefault(); if (!req('#mf-subject', '#mf-err', 'Escribe el asunto.') || !req('#mf-body', '#mf-err', 'Escribe el mensaje.')) return;
        const value = aud === 'one' ? $('#mf-one').value : aud === 'area' ? $('#mf-area').value : null;
        const to = Audiences[aud].resolve(members(), value);
        if (!to.length) { $('#mf-err').textContent = 'No hay destinatarios.'; $('#mf-err').hidden = false; return; }
        for (const t of to) st.messages.push({ id: nid('m'), to: t.rut, from: me().rut, subject: $('#mf-subject').value.trim(), body: $('#mf-body').value.trim(), date: today(), read: false });
        save(); toast(to.length === 1 ? `Mensaje enviado a ${to[0].name}.` : `Mensaje enviado a ${to.length} personas.`); route();
      });
    },
    lugares() {
      let pos = null;
      $('#pl-map').addEventListener('click', (e) => {
        const r = $('#pl-map').getBoundingClientRect(); const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; const o = co().office;
        pos = { lat: o.lat + BBOX.lat - y * 2 * BBOX.lat, lng: o.lng - BBOX.lng + x * 2 * BBOX.lng };
        const pin = $('#pl-pin'); pin.hidden = false; pin.style.cssText = pinPos(pos);
      });
      $('#pl-form').addEventListener('submit', (e) => {
        e.preventDefault(); if (!req('#pf-name', '#pl-err', 'Escribe el nombre.')) return;
        if (!pos) { $('#pl-err').textContent = 'Toca el mapa para ubicar el lugar.'; $('#pl-err').hidden = false; return; }
        st.places.push({ id: nid('p'), name: $('#pf-name').value.trim(), type: $('#pf-type').value, img: '', note: $('#pf-note').value.trim() || 'Sugerido por gerencia', ...pos, companyId: co().id });
        save(); toast('Lugar agregado.'); route();
      });
      $('#admin-places').addEventListener('click', (e) => { const d = e.target.closest('[data-delplace]'); if (d) { st.places = st.places.filter((x) => x.id !== d.dataset.delplace); save(); route(); } });
    },
    empresa() {
      $('#corp-form').addEventListener('submit', (e) => {
        e.preventDefault(); if (!req('#cf-slogan', '#cf-err', 'El eslogan no puede quedar vacío.') || !req('#cf-mission', '#cf-err', 'Escribe la misión.')) return;
        const c = co(); c.slogan = $('#cf-slogan').value.trim(); c.mission = $('#cf-mission').value.trim(); c.vision = $('#cf-vision').value.trim();
        c.values = $('#cf-values').value.split(',').map((s) => s.trim()).filter(Boolean); save(); toast('Identidad de la empresa actualizada.');
      });
    },
    muro() { bindWall(); },
  };

  route();
})();
