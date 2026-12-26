(() => {
  'use strict';
  const KEY = 'eventus24-v1';
  const SEED = window.EVENTUS_SEED;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const icon = (id, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;

  // ---------- fechas (locales, YYYY-MM-DD) ----------
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => iso(new Date());
  const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
  const MONTHS_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const short = (s) => { const d = parse(s); return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
  const whenText = (e) => (e.start === e.end ? `${short(e.start)} · ${e.time}` : `${short(e.start)} – ${short(e.end)} · ${e.time}`);
  const dmy = (s) => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };

  // ---------- reglas de negocio ----------
  const countryOf = (city) => SEED.countries.find((c) => c.cities.includes(city));
  function formatPrice(price, city) {
    if (!price) return 'Gratis';
    const cur = countryOf(city)?.currency || 'CLP';
    const n = Math.round(price).toLocaleString('es-CL');
    return cur === 'CLP' ? `$${n}` : cur === 'COP' ? `COP $${n}` : `MX$${n}`;
  }
  const isVisible = (e) => e.status === 'approved' && e.end >= today();
  const inToday = (e) => e.start <= today() && today() <= e.end;
  const inWeek = (e) => e.start <= addDays(today(), 6) && e.end >= today();
  const hasRoom = (e) => e.capacity === 0 || e.attendees < e.capacity;
  const WINDOWS = {
    today: (e) => inToday(e),
    week: (e) => inWeek(e),
    fav: (e) => e.liked.includes(st.user.id),
  };
  function validateEvent(f) {
    if (f.title.trim().length < 5) return 'El título debe tener al menos 5 caracteres.';
    if (!f.venue.trim() || !f.address.trim()) return 'Indica el lugar y la dirección.';
    if (!f.start || !f.end) return 'Indica las fechas de inicio y fin.';
    if (f.start < today()) return 'La fecha de inicio no puede ser anterior a hoy.';
    if (f.end < f.start) return 'La fecha de fin no puede ser anterior al inicio.';
    if (!(f.price >= 0) || !(f.capacity >= 0)) return 'Precio y aforo deben ser números mayores o iguales a 0.';
    const digits = f.phone.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) return 'El teléfono debe tener entre 8 y 15 dígitos.';
    if (f.tags.length < 1 || f.tags.length > 5) return 'Agrega entre 1 y 5 etiquetas.';
    return '';
  }
  const TRANSITIONS = { pending: { approve: 'approved', reject: 'rejected' }, approved: { edit: 'pending' }, rejected: { edit: 'pending' } };
  function transition(status, action) {
    const next = TRANSITIONS[status]?.[action];
    if (!next) throw new Error(`Transición inválida: ${status} → ${action}`);
    return next;
  }
  function buildIcs(events) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const line = (s) => s.replace(/([,;\\])/g, '\\$1');
    const body = events.map((e) => {
      const t = e.time.replace(':', '') + '00';
      return ['BEGIN:VEVENT', `UID:${e.id}@eventus24.demo`, `DTSTAMP:${stamp}`, `DTSTART:${e.start.replace(/-/g, '')}T${t}`,
        `DTEND:${e.end.replace(/-/g, '')}T235900`, `SUMMARY:${line(e.title)}`, `LOCATION:${line(`${e.venue}, ${e.address}`)}`,
        `DESCRIPTION:${line(e.desc.slice(0, 200))}`, 'END:VEVENT'].join('\r\n');
    });
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Eventus 24//demo ricorp.cl//ES', ...body, 'END:VCALENDAR'].join('\r\n');
  }

  // ---------- estado ----------
  function fresh() {
    const t = today();
    const events = SEED.events.map((e, i) => ({
      ...e, start: addDays(t, e.start), end: addDays(t, e.end), going: [],
      liked: SEED.fans.slice(0, Math.min(5, 2 + (i % 4))).map((n) => 'fan:' + n),
    }));
    return { events, cal: {}, seq: 100, user: null, city: null, login: false };
  }
  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch { st = fresh(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* modo privado */ } };
  const byId = (id) => st.events.find((e) => e.id === id);
  const myCal = () => (st.cal[st.user.id] ||= []);
  const role = () => st.user?.role;

  let win = 'today'; let cat = 'Todas'; let current = null; let calMonth = null; let editing = null; let rejecting = null; let cover = 'rock';

  // ---------- toast ----------
  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; t.classList.remove('in'); void t.offsetWidth; t.classList.add('in'); clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }

  // ---------- login ----------
  const DEMO = { attendee: 'camila@eventus24.cl', organizer: 'organiza@eventus24.cl', moderator: 'modera@eventus24.cl' };
  $('#demo-fill').addEventListener('click', () => {
    const r = $('input[name=demo-role]:checked').value;
    $('#email').value = DEMO[r]; $('#pass').value = 'demo2026'; $('#login-form').requestSubmit();
  });
  $('#fb-login').addEventListener('click', () => toast('En el demo el ingreso con Facebook está simulado: usa «Entrar al demo».'));
  $('#login-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const em = $('#email').value.trim().toLowerCase(); const pw = $('#pass').value; const err = $('#login-err');
    if (!em || !pw) { err.textContent = 'Ingresa tu correo y contraseña.'; err.hidden = false; return; }
    if (!/^\S+@\S+\.\S+$/.test(em)) { err.textContent = 'El correo no es válido.'; err.hidden = false; return; }
    const u = SEED.users.find((x) => x.email === em) || { id: 'u-' + norm(em).replace(/\W/g, ''), role: 'attendee', name: em.split('@')[0], email: em };
    err.hidden = true; st.user = u; st.login = true; save();
    toast(`Bienvenido/a, ${u.name.split(' ')[0]}`);
    st.city ? showApp() : showCity();
  });
  function logout() { st.login = false; save(); $('#app').hidden = true; $('#city').hidden = true; $('#login').hidden = false; }
  $('#logout').addEventListener('click', logout);

  // ---------- ciudad ----------
  function fillCities() {
    const c = SEED.countries.find((x) => x.id === $('#country').value);
    $('#city-sel').innerHTML = c.cities.map((n) => `<option>${esc(n)}</option>`).join('');
  }
  $('#country').innerHTML = SEED.countries.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  $('#country').addEventListener('change', fillCities);
  function showCity() {
    $('#login').hidden = true; $('#app').hidden = true; $('#city').hidden = false;
    if (st.city) { $('#country').value = countryOf(st.city).id; fillCities(); $('#city-sel').value = st.city; } else fillCities();
  }
  $('#city-go').addEventListener('click', () => { st.city = $('#city-sel').value; save(); showApp(); });
  $('#city-pill').addEventListener('click', showCity);
  $('#go-city').addEventListener('click', showCity);

  // ---------- shell ----------
  function showApp() {
    $('#login').hidden = true; $('#city').hidden = true; $('#app').hidden = false;
    document.body.dataset.role = role();
    $$('#nav .nav-btn').forEach((b) => { b.hidden = !!b.dataset.roles && !b.dataset.roles.split(' ').includes(role()); });
    $('#bottom').innerHTML = $$('#nav .nav-btn').filter((b) => !b.hidden).map((b) => b.outerHTML).join('');
    $('#city-name').textContent = st.city;
    go(role() === 'organizer' ? 'mine' : role() === 'moderator' ? 'mod' : 'explore');
  }
  function go(view) {
    $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + view; });
    $$('.nav-btn').forEach((b) => { b.classList.toggle('on', b.dataset.view === view); b.toggleAttribute('aria-current', b.dataset.view === view); });
    ({ explore: renderFeed, search: renderSearch, calendar: renderCalendar, mine: renderMine, mod: renderMod, profile: renderProfile }[view])();
    renderModBadge();
    window.scrollTo({ top: 0 });
  }
  document.addEventListener('click', (ev) => { const b = ev.target.closest('.nav-btn'); if (b) go(b.dataset.view); });

  function moveInk(tabs) { const on = $('.tab.on', tabs); const ink = $('.tab-ink', tabs); if (on && ink) { ink.style.width = on.offsetWidth + 'px'; ink.style.transform = `translateX(${on.offsetLeft}px)`; } }
  window.addEventListener('resize', () => $$('.tabs').forEach(moveInk));

  // ---------- tarjetas ----------
  const initials = (n) => n.replace('fan:', '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const HUES = [350, 330, 12, 280, 200, 30, 160, 300];
  const hue = (s) => HUES[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
  const avatar = (n, cls = '') => `<span class="avatar ${cls}" style="--h:${hue(n)}">${esc(initials(n))}</span>`;
  function fanStack(e, max = 4) {
    const list = e.liked.slice(-max).reverse().map((id) => (id === st.user.id ? st.user.name : id));
    return `<span class="stack">${list.map((n) => avatar(n)).join('')}</span>`;
  }
  function card(e, i) {
    const liked = e.liked.includes(st.user.id);
    const d = parse(e.start);
    const full = !hasRoom(e);
    return `<li class="card${i === 0 ? ' lead' : ''}" style="--i:${i}">
      <article>
        <button class="card-hit" data-open="${e.id}" aria-label="Ver ${esc(e.title)}"></button>
        <div class="card-img"><img src="img/${e.img}.webp" alt="" loading="lazy"></div>
        <div class="stub" aria-hidden="true"><b>${d.getDate()}</b><span>${MONTHS[d.getMonth()]}</span></div>
        <button class="heart${liked ? ' on' : ''}" data-like="${e.id}" aria-pressed="${liked}" aria-label="${liked ? 'Quitar de destacados' : 'Agregar a destacados'}">${icon(liked ? 'i-heart' : 'i-heart-o')}</button>
        <div class="card-body">
          <div class="card-meta"><span class="chip">${esc(e.cat)}</span>${full ? '<span class="chip warn">Cupos agotados</span>' : ''}${e.start < today() ? '<span class="chip live">En curso</span>' : ''}</div>
          <h3 class="card-t">${esc(e.title)}</h3>
          <p class="card-p">${icon('i-pin')}${esc(e.venue)} <span class="dot">·</span> ${esc(e.time)}</p>
          <div class="card-foot">${fanStack(e)}<span class="likes" data-likes="${e.id}">${e.likes}</span><span class="price">${esc(formatPrice(e.price, e.city))}</span></div>
        </div>
      </article></li>`;
  }
  function empty(title, sub) {
    return `<li class="empty"><img src="img/empty.webp" alt="" width="240" height="177"><b>${esc(title)}</b><span>${esc(sub)}</span></li>`;
  }
  const cityEvents = () => st.events.filter((e) => e.city === st.city && isVisible(e)).sort((a, b) => (a.start + a.time).localeCompare(b.start + b.time));

  // ---------- explorar ----------
  $$('#view-explore .tab').forEach((t) => t.addEventListener('click', () => {
    win = t.dataset.win; $$('#view-explore .tab').forEach((x) => { x.classList.toggle('on', x === t); x.setAttribute('aria-selected', x === t); }); renderFeed();
  }));
  function renderFeed() {
    const d = new Date();
    $('#today-label').textContent = `${DAYS[d.getDay()]} ${d.getDate()} de ${MONTHS_L[d.getMonth()]} · ${st.city}`;
    $('#hello-title').textContent = { today: 'Qué hacer hoy', week: 'Esta semana', fav: 'Tus destacados' }[win];
    const list = cityEvents().filter(WINDOWS[win]);
    if (win === 'today') list.sort((a, b) => b.likes - a.likes); // hoy: lo más popular primero
    $('#feed-count').textContent = `${list.length} ${list.length === 1 ? 'evento' : 'eventos'}`;
    $('#feed').innerHTML = list.length ? list.map(card).join('') : win === 'fav'
      ? empty('Aún no tienes destacados', 'Toca el corazón de un evento para tenerlo a mano aquí.')
      : empty('No hay eventos en esta ventana', 'Prueba con «Semana» o cambia de ciudad.');
    moveInk($('#view-explore .tabs'));
  }

  // ---------- buscar ----------
  function renderSearch() {
    const evs = cityEvents();
    const cats = ['Todas', ...SEED.cats.filter((c) => evs.some((e) => e.cat === c))];
    $('#cats').innerHTML = cats.map((c) => `<button class="chip${c === cat ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
    const tagCount = {};
    evs.forEach((e) => e.tags.forEach((t) => { tagCount[t] = (tagCount[t] || 0) + 1; }));
    $('#tags').innerHTML = Object.entries(tagCount).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([t]) => `<button class="tag" data-tag="${esc(t)}">#${esc(t)}</button>`).join('');
    const raw = $('#q').value.trim();
    const isTag = raw.startsWith('#');
    const q = norm(raw.replace(/^#/, ''));
    const list = evs.filter((e) => (cat === 'Todas' || e.cat === cat) && (!q || (isTag
      ? e.tags.some((t) => norm(t) === q)
      : [e.title, e.venue, e.desc, ...e.tags].some((s) => norm(s).includes(q)))));
    $('#search-count').textContent = `${list.length} ${list.length === 1 ? 'resultado' : 'resultados'} en ${st.city}`;
    $('#results').innerHTML = list.length ? list.map(card).join('') : empty('Sin resultados', 'Prueba con otra palabra, etiqueta o categoría.');
  }
  $('#q').addEventListener('input', renderSearch);
  $('#cats').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) { cat = b.dataset.cat; renderSearch(); } });
  $('#tags').addEventListener('click', (e) => { const b = e.target.closest('[data-tag]'); if (b) { $('#q').value = '#' + b.dataset.tag; renderSearch(); } });

  // ---------- me gusta ----------
  function toggleLike(id) {
    const e = byId(id); const i = e.liked.indexOf(st.user.id);
    if (i >= 0) { e.liked.splice(i, 1); e.likes -= 1; } else { e.liked.push(st.user.id); e.likes += 1; }
    save(); return i < 0;
  }
  document.addEventListener('click', (ev) => {
    const h = ev.target.closest('[data-like]');
    if (h) { ev.stopPropagation(); const on = toggleLike(h.dataset.like); toast(on ? 'Agregado a Destacados' : 'Quitado de Destacados'); rerender(); return; }
    const o = ev.target.closest('[data-open]');
    if (o) openDetail(o.dataset.open);
  });
  function rerender() {
    const v = $$('.view').find((x) => !x.hidden)?.id.replace('view-', '');
    if (v) ({ explore: renderFeed, search: renderSearch, calendar: renderCalendar, mine: renderMine, mod: renderMod, profile: renderProfile }[v])();
    if ($('#detail').open && current) fillDetail();
  }

  // ---------- detalle ----------
  function openDetail(id) {
    current = id; setDtab('evento'); fillDetail();
    const d = $('#detail'); if (!d.open) d.showModal();
    $('.d-body', d).scrollTop = 0; requestAnimationFrame(() => moveInk($('#detail .tabs')));
  }
  function fact(ic, k, v) { return `<div><dt>${icon(ic)}${esc(k)}</dt><dd>${v}</dd></div>`; }
  function fillDetail() {
    const e = byId(current); if (!e) return;
    const liked = e.liked.includes(st.user.id); const inCal = myCal().includes(e.id); const going = e.going.includes(st.user.id);
    $('#d-img').src = `img/${e.img}.webp`;
    $('#d-cat').textContent = e.cat; $('#d-title').textContent = e.title; $('#d-when').textContent = `${whenText(e)} · ${e.venue}`;
    $('#d-likes').textContent = e.likes;
    $('#a-like').setAttribute('aria-pressed', liked); $('#a-like').classList.toggle('on', liked);
    $('#a-like use').setAttribute('href', liked ? '#i-heart' : '#i-heart-o');
    $('#a-like').setAttribute('aria-label', `${liked ? 'Quitar me gusta' : 'Me gusta'} (${e.likes})`);
    $('#a-cal').setAttribute('aria-pressed', inCal); $('#a-cal').classList.toggle('on', inCal); $('#a-cal-l').textContent = inCal ? 'En agenda' : 'Calendario';
    $('#a-call').href = 'tel:' + e.phone.replace(/[^\d+]/g, '');
    $('#a-call').setAttribute('aria-label', `Llamar al ${e.phone}`);
    const names = e.liked.map((x) => (x === st.user.id ? 'Tú' : x.replace('fan:', '')));
    $('#d-fans').innerHTML = `${fanStack(e, 5)}<span>${names.length ? `A <b>${esc(names.slice(-2).reverse().join(' y '))}</b>${e.likes > 2 ? ` y ${e.likes - Math.min(2, names.length)} más` : ''} les gusta` : 'Sé la primera persona en darle me gusta'}</span>`;
    $('#d-desc').textContent = e.desc;
    $('#d-facts-mini').innerHTML = fact('i-cal', 'Cuándo', esc(whenText(e))) + fact('i-ticket', 'Costo', `<span id="d-price">${esc(formatPrice(e.price, e.city))}</span>`);
    const range = e.start === e.end ? dmy(e.start) : `${dmy(e.start)} – ${dmy(e.end)}`;
    const links = [e.links.ig && `<a href="${esc(e.links.ig)}" target="_blank" rel="noopener">${icon('i-ig')}Instagram</a>`,
      e.links.fb && `<a href="${esc(e.links.fb)}" target="_blank" rel="noopener">${icon('i-fb')}Facebook</a>`,
      e.links.web && `<a href="${esc(e.links.web)}" target="_blank" rel="noopener">${icon('i-globe')}Sitio web</a>`].filter(Boolean).join('');
    $('#d-facts').innerHTML = fact('i-pin', 'Dirección', `<span id="d-address">${esc(e.address)}</span>`) + fact('i-compass', 'Ciudad', esc(`${e.city}, ${countryOf(e.city).name}`))
      + fact('i-cal', 'Fechas', `<span id="d-range">${range}</span>`) + fact('i-clock', 'Hora', `<span id="d-time">${esc(e.time)}</span>`)
      + fact('i-ticket', 'Costo', `<span id="d-cost">${esc(formatPrice(e.price, e.city))}</span>`) + fact('i-phone', 'Teléfono', esc(e.phone))
      + (links ? fact('i-link', 'Redes y links', `<span class="links">${links}</span>`) : '');
    $('#d-tags').innerHTML = e.tags.map((t) => `<span class="tag">#${esc(t)}</span>`).join('');
    $('#d-videos').innerHTML = e.videos.length ? e.videos.map((v, i) => `<li><a href="${esc(v.u)}" target="_blank" rel="noopener">${icon('i-play')}<span><b>Ver video ${i + 1}</b><small>${esc(v.t)}</small></span>${icon('i-chev', 'c')}</a></li>`).join('') : '<li class="muted">Este evento aún no tiene videos.</li>';
    $('#d-map').innerHTML = mapSvg(e.id);
    $('#d-addr').innerHTML = `${icon('i-pin')}<span><b>${esc(e.venue)}</b><br>${esc(e.address)}</span>`;
    $('#d-gmaps').href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${e.address}, ${e.city}`);
    const capTxt = e.capacity ? `${e.attendees.toLocaleString('es-CL')} de ${e.capacity.toLocaleString('es-CL')} cupos` : `${e.attendees.toLocaleString('es-CL')} asistirán · sin límite`;
    $('#d-cap-txt').textContent = capTxt;
    $('#d-cap-bar').style.width = e.capacity ? Math.min(100, (e.attendees / e.capacity) * 100) + '%' : '18%';
    const btn = $('#a-go');
    if (going) { btn.textContent = 'Asistirás · Cancelar'; btn.disabled = false; btn.classList.add('going'); } else if (!hasRoom(e)) { btn.textContent = 'Cupos agotados'; btn.disabled = true; btn.classList.remove('going'); } else { btn.textContent = 'Asistiré'; btn.disabled = false; btn.classList.remove('going'); }
    const pub = isVisible(e);
    $('.d-actions').hidden = !pub; $('.d-cta').hidden = !pub;
  }
  function setDtab(t) {
    $$('#detail .tab').forEach((x) => { x.classList.toggle('on', x.dataset.dtab === t); x.setAttribute('aria-selected', x.dataset.dtab === t); });
    $$('.dpane').forEach((p) => { p.hidden = p.id !== 'p-' + t; });
    moveInk($('#detail .tabs'));
  }
  $$('#detail .tab').forEach((t) => t.addEventListener('click', () => setDtab(t.dataset.dtab)));
  $('#d-close').addEventListener('click', () => $('#detail').close());
  $('#detail').addEventListener('click', (e) => { if (e.target.id === 'detail') $('#detail').close(); });
  $('#detail').addEventListener('close', () => { current = null; rerender(); });
  $('#a-like').addEventListener('click', () => { const on = toggleLike(current); toast(on ? 'Agregado a Destacados' : 'Quitado de Destacados'); fillDetail(); });
  $('#a-videos').addEventListener('click', () => { setDtab('detalle'); $('#videos-h').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('#a-go').addEventListener('click', () => {
    const e = byId(current); const i = e.going.indexOf(st.user.id);
    if (i >= 0) { e.going.splice(i, 1); e.attendees -= 1; toast('Cancelaste tu asistencia'); } else {
      if (!hasRoom(e)) { toast('Cupos agotados'); return; }
      e.going.push(st.user.id); e.attendees += 1; toast('¡Listo! Te esperamos');
    }
    save(); fillDetail();
  });
  function download(name, text) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' })); a.download = name;
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  $('#a-cal').addEventListener('click', () => {
    const e = byId(current); const cal = myCal(); const i = cal.indexOf(e.id);
    if (i >= 0) { cal.splice(i, 1); toast('Quitado de tu calendario'); } else { cal.push(e.id); download(`eventus24-${e.id}.ics`, buildIcs([e])); toast('Agregado a tu calendario'); }
    save(); fillDetail();
  });
  // compartir
  $('#a-share').addEventListener('click', async () => {
    const e = byId(current); const url = `${location.origin}${location.pathname}#evento=${e.id}`;
    const text = `${e.title} · ${whenText(e)} · ${e.venue}`;
    if (navigator.share && !window.__noNativeShare) { try { await navigator.share({ title: e.title, text, url }); return; } catch { /* cancelado */ } }
    $('#share-name').textContent = text;
    $('#sh-wa').href = 'https://wa.me/?text=' + encodeURIComponent(`${text} ${url}`);
    $('#sh-fb').href = 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url);
    $('#sh-copy').dataset.url = url; $('#share-dlg').showModal();
  });
  $('#sh-copy').addEventListener('click', async (ev) => { try { await navigator.clipboard.writeText(ev.currentTarget.dataset.url); } catch { /* sin permiso */ } toast('Enlace copiado'); $('#share-dlg').close(); });

  // mapa ilustrado determinista (sin red)
  function mapSvg(id) {
    let s = [...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const ang = Math.round(rnd() * 30 - 15);
    let streets = '';
    for (let i = 0; i < 7; i++) { const y = 20 + i * 42 + rnd() * 10; streets += `<path d="M-60 ${y}H460" class="${i === 3 ? 'av' : 'st'}"/>`; }
    for (let i = 0; i < 9; i++) { const x = 10 + i * 48 + rnd() * 10; streets += `<path d="M${x} -60V360" class="${i === 4 ? 'av' : 'st'}"/>`; }
    const px = 60 + rnd() * 120; const py = 30 + rnd() * 60;
    return `<svg viewBox="0 0 400 300" role="img" aria-label="Mapa ilustrativo de la ubicación">
      <rect width="400" height="300" class="land"/>
      <g transform="rotate(${ang} 200 150)"><rect x="${px}" y="${py}" width="80" height="52" rx="6" class="park"/>${streets}
      <path d="M-40 ${250 + rnd() * 20} C 80 ${210 + rnd() * 30}, 220 ${290}, 460 ${230 + rnd() * 30}" class="river"/></g>
      <g class="pin" transform="translate(200 150)"><circle r="26" class="pulse"/><path d="M0 4s-13-11-13-21a13 13 0 0 1 26 0C13-7 0 4 0 4z"/><circle cy="-17" r="4.5" fill="#0c0a0d"/></g></svg>`;
  }

  // ---------- calendario ----------
  function renderCalendar() {
    const t = parse(today());
    if (!calMonth) calMonth = new Date(t.getFullYear(), t.getMonth(), 1);
    const y = calMonth.getFullYear(); const m = calMonth.getMonth();
    $('#cal-month').textContent = `${MONTHS_L[m][0].toUpperCase() + MONTHS_L[m].slice(1)} ${y}`;
    const mine = myCal().map(byId).filter(Boolean).sort((a, b) => a.start.localeCompare(b.start));
    $('#cal-title').textContent = mine.length ? `${mine.length} ${mine.length === 1 ? 'plan agendado' : 'planes agendados'}` : 'Sin planes aún';
    const first = (new Date(y, m, 1).getDay() + 6) % 7; const days = new Date(y, m + 1, 0).getDate();
    let html = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => `<span class="wd">${d}</span>`).join('');
    for (let i = 0; i < first; i++) html += '<span></span>';
    for (let d = 1; d <= days; d++) {
      const ds = iso(new Date(y, m, d)); const has = mine.filter((e) => e.start <= ds && ds <= e.end);
      html += `<span class="day${ds === today() ? ' today' : ''}${has.length ? ' has' : ''}" data-day="${ds}" ${has.length ? `title="${esc(has.map((e) => e.title).join(', '))}"` : ''}>${d}${has.length ? '<i></i>' : ''}</span>`;
    }
    $('#cal-grid').innerHTML = html;
    $('#agenda').innerHTML = mine.length ? mine.map((e) => {
      const d = parse(e.start);
      return `<li><button class="row" data-open="${e.id}"><span class="row-date"><b>${d.getDate()}</b>${MONTHS[d.getMonth()]}</span><img src="img/${e.img}.webp" alt=""><span class="row-txt"><b>${esc(e.title)}</b><small>${esc(e.time)} · ${esc(e.venue)}</small></span>${icon('i-chev', 'c')}</button></li>`;
    }).join('') : `<li class="empty sm"><img src="img/empty.webp" alt="" width="200" height="148"><b>Tu agenda está vacía</b><span>En el detalle de un evento toca «Calendario».</span></li>`;
    $('#ics-all').disabled = !mine.length;
  }
  $('#cal-prev').addEventListener('click', () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); renderCalendar(); });
  $('#cal-next').addEventListener('click', () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); renderCalendar(); });
  $('#ics-all').addEventListener('click', () => download('eventus24-mi-agenda.ics', buildIcs(myCal().map(byId).filter(Boolean))));

  // ---------- organizador ----------
  const STATUS = { pending: ['En revisión', 'pend'], approved: ['Publicado', 'ok'], rejected: ['Rechazado', 'bad'] };
  function kpi(label, value, ic) { return `<div class="kpi">${icon(ic)}<span>${esc(label)}</span><b>${value}</b></div>`; }
  function renderMine() {
    $('#org-name').textContent = st.user.org || st.user.name;
    const mine = st.events.filter((e) => e.owner === st.user.id).sort((a, b) => b.start.localeCompare(a.start));
    const pub = mine.filter((e) => e.status === 'approved');
    $('#org-kpis').innerHTML = kpi('Publicados', pub.length, 'i-check') + kpi('En revisión', mine.filter((e) => e.status === 'pending').length, 'i-clock')
      + kpi('Me gusta', pub.reduce((a, e) => a + e.likes, 0).toLocaleString('es-CL'), 'i-heart-o') + kpi('Asistentes', pub.reduce((a, e) => a + e.attendees, 0).toLocaleString('es-CL'), 'i-users');
    $('#mine').innerHTML = mine.length ? mine.map((e) => {
      const [label, cls] = STATUS[e.status];
      return `<li class="mine-row" data-id="${e.id}"><img src="img/${e.img}.webp" alt=""><div class="row-txt"><b>${esc(e.title)}</b><small>${esc(whenText(e))} · ${esc(e.city)}</small>
        ${e.status === 'rejected' ? `<small class="reason">Motivo: ${esc(e.reason)}</small>` : ''}</div>
        <span class="status ${cls}">${label}</span>
        <span class="mini-stats">${icon('i-heart-o')}${e.likes}<span class="dot">·</span>${icon('i-users')}${e.attendees}</span>
        <button class="icon-btn" data-edit="${e.id}" aria-label="Editar ${esc(e.title)}">${icon('i-edit')}</button></li>`;
    }).join('') : empty('Aún no publicas eventos', 'Crea el primero con «Nuevo evento».');
  }
  $('#mine').addEventListener('click', (ev) => { const b = ev.target.closest('[data-edit]'); if (b) openForm(b.dataset.edit); });
  $('#new-event').addEventListener('click', () => openForm(null));
  $('#f-cat').innerHTML = SEED.cats.map((c) => `<option>${esc(c)}</option>`).join('');
  $('#f-city').innerHTML = SEED.countries.map((c) => `<optgroup label="${esc(c.name)}">${c.cities.map((n) => `<option>${esc(n)}</option>`).join('')}</optgroup>`).join('');
  function renderCovers() { $('#f-covers').innerHTML = SEED.covers.map((c) => `<button type="button" class="cov${c === cover ? ' on' : ''}" data-cover="${c}" aria-label="Portada ${c}" aria-pressed="${c === cover}"><img src="img/${c}.webp" alt=""></button>`).join(''); }
  $('#f-covers').addEventListener('click', (e) => { const b = e.target.closest('[data-cover]'); if (b) { cover = b.dataset.cover; renderCovers(); } });
  function openForm(id) {
    editing = id; const e = id ? byId(id) : null;
    $('#form-t').textContent = e ? 'Editar evento' : 'Nuevo evento';
    $('#f-save').textContent = e ? 'Guardar y enviar a revisión' : 'Enviar a revisión';
    $('#f-title').value = e?.title || ''; $('#f-cat').value = e?.cat || 'Música'; $('#f-city').value = e?.city || st.city || 'Santiago';
    $('#f-venue').value = e?.venue || ''; $('#f-address').value = e?.address || '';
    $('#f-start').value = e?.start || addDays(today(), 7); $('#f-end').value = e?.end || addDays(today(), 7);
    $('#f-time').value = e?.time || '20:00'; $('#f-price').value = e?.price ?? 0; $('#f-cap').value = e?.capacity ?? 0;
    $('#f-phone').value = e?.phone || ''; $('#f-tags').value = e ? e.tags.join(', ') : ''; $('#f-video').value = e?.videos?.[0]?.u || ''; $('#f-desc').value = e?.desc || '';
    cover = e?.img || 'rock'; renderCovers(); $('#form-err').hidden = true; $('#form-dlg').showModal();
  }
  $('#form-close').addEventListener('click', () => $('#form-dlg').close());
  $('#ev-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = {
      title: $('#f-title').value, cat: $('#f-cat').value, city: $('#f-city').value, venue: $('#f-venue').value, address: $('#f-address').value,
      start: $('#f-start').value, end: $('#f-end').value, time: $('#f-time').value || '20:00',
      price: Number(String($('#f-price').value).replace(/\D/g, '') || 0), capacity: Number(String($('#f-cap').value).replace(/\D/g, '') || 0),
      phone: $('#f-phone').value, tags: $('#f-tags').value.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean), desc: $('#f-desc').value.trim(),
    };
    if (!/^\d*$/.test(String($('#f-price').value).replace(/[.\s$]/g, ''))) f.price = -1;
    const msg = validateEvent(f); const err = $('#form-err');
    if (msg) { err.textContent = msg; err.hidden = false; return; }
    const video = $('#f-video').value.trim();
    const data = { ...f, title: f.title.trim(), venue: f.venue.trim(), address: f.address.trim(), img: cover, desc: f.desc || 'Sin descripción.', videos: video ? [{ t: 'Video del organizador', u: video }] : [] };
    if (editing) {
      const e = byId(editing); Object.assign(e, data, { status: transition(e.status, 'edit'), reason: '' });
    } else {
      st.events.push({ id: 'e' + (st.seq++), ...data, status: 'pending', owner: st.user.id, likes: 0, liked: [], attendees: 0, going: [], links: {}, reason: '' });
    }
    save(); $('#form-dlg').close(); toast('Enviado a revisión: te avisaremos cuando se publique'); renderMine();
  });

  // ---------- moderación ----------
  function renderModBadge() { const n = st.events.filter((e) => e.status === 'pending').length; const b = $('#mod-n'); b.textContent = n; b.hidden = !n || role() !== 'moderator'; $$('#bottom [data-view=mod] .pill-n').forEach((x) => { x.textContent = n; x.hidden = !n; }); }
  function renderMod() {
    const pend = st.events.filter((e) => e.status === 'pending').sort((a, b) => a.start.localeCompare(b.start));
    $('#mod-kpis').innerHTML = kpi('Pendientes', pend.length, 'i-clock') + kpi('Publicados', st.events.filter(isVisible).length, 'i-check')
      + kpi('Rechazados', st.events.filter((e) => e.status === 'rejected').length, 'i-x');
    $('#queue').innerHTML = pend.length ? pend.map((e) => {
      const owner = SEED.users.find((u) => u.id === e.owner);
      return `<li class="q-item" data-id="${e.id}"><img src="img/${e.img}.webp" alt=""><div class="q-body">
        <div class="card-meta"><span class="chip">${esc(e.cat)}</span><span class="chip">${esc(e.city)}</span></div>
        <h3>${esc(e.title)}</h3><p class="muted">${esc(whenText(e))} · ${esc(e.venue)} · ${esc(formatPrice(e.price, e.city))}</p>
        <p class="q-desc">${esc(e.desc)}</p><p class="muted sm">Enviado por ${esc(owner?.org || owner?.name || 'organizador')} · ${esc(e.phone)} · ${e.tags.map((t) => '#' + esc(t)).join(' ')}</p>
        <div class="q-act"><button class="btn ghost" data-open="${e.id}">Vista previa</button><button class="btn danger-o" data-reject="${e.id}">${icon('i-x')}Rechazar</button><button class="btn primary" data-approve="${e.id}">${icon('i-check')}Aprobar</button></div></div></li>`;
    }).join('') : empty('Todo al día', 'No hay eventos esperando revisión.');
  }
  $('#queue').addEventListener('click', (ev) => {
    const a = ev.target.closest('[data-approve]'); const r = ev.target.closest('[data-reject]');
    if (a) { const e = byId(a.dataset.approve); e.status = transition(e.status, 'approve'); save(); toast(`Publicado: ${e.title}`); renderMod(); renderModBadge(); }
    if (r) { rejecting = r.dataset.reject; $('#rej-name').textContent = byId(rejecting).title; $('#rej-reason').value = ''; $('#rej-err').hidden = true; $('#reject-dlg').showModal(); }
  });
  $('#rej-close').addEventListener('click', () => $('#reject-dlg').close());
  $('#reject-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const reason = $('#rej-reason').value.trim();
    if (reason.length < 10) { $('#rej-err').textContent = 'Escribe un motivo de al menos 10 caracteres.'; $('#rej-err').hidden = false; return; }
    const e = byId(rejecting); e.status = transition(e.status, 'reject'); e.reason = reason; save();
    $('#reject-dlg').close(); toast('Evento rechazado'); renderMod(); renderModBadge();
  });

  // ---------- perfil ----------
  const ROLE_L = { attendee: 'Asistente', organizer: 'Organizador/a', moderator: 'Moderador/a' };
  function renderProfile() {
    $('#me-avatar').innerHTML = esc(initials(st.user.name)); $('#me-avatar').style.setProperty('--h', hue(st.user.name));
    $('#me-name').textContent = st.user.name; $('#me-role').textContent = `${ROLE_L[role()]}${st.user.org ? ' · ' + st.user.org : ''} · ${st.city}`;
  }
  $('#switch-role').addEventListener('click', logout);
  $('#reset').addEventListener('click', () => { const u = st.user; const c = st.city; st = fresh(); st.user = u; st.city = c; st.login = true; save(); calMonth = null; toast('Demo reiniciado'); showApp(); });

  // ---------- arranque ----------
  if (st.login && st.user) { st.city ? showApp() : showCity(); }
  window.__eventus = { buildIcs, validateEvent, transition };
})();
