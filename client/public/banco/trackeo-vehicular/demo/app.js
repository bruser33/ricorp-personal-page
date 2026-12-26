(() => {
  'use strict';
  const KEY = 'panelmaps-v1';
  const D = window.PM_DOMAIN;
  const SEED = window.PM_SEED;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dmy = (ts) => { const d = new Date(ts); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
  const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const kmTxt = (km) => km.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' km';
  const durTxt = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
  const ROLE = { admin: 'Administrador', operario: 'Operario', propietario: 'Propietario' };
  const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const plateHtml = (p) => `<span class="plate">${esc(D.formatPlate(p))}</span>`;
  const photo = (id) => (id ? `img/people/${id}.webp` : '');

  // ---------- estado ----------
  const fresh = () => ({
    types: structuredClone(SEED.types), users: structuredClone(SEED.users), drivers: structuredClone(SEED.drivers),
    vehicles: structuredClone(SEED.vehicles), checkpoints: structuredClone(SEED.checkpoints), passwords: {}, session: null, seq: 1,
  });
  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch { st = fresh(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* modo privado */ } };
  const history = SEED.buildHistory(new Date());
  const me = () => st.users.find((u) => u.id === st.session) || null;
  const typeOf = (v) => st.types.find((t) => t.id === v.typeId) || { name: '—', icon: 'car', color: '#64748b', speedLimit: 100 };
  const driverOf = (v) => st.drivers.find((d) => d.id === v.driverId) || null;
  const ownerOf = (v) => st.users.find((u) => u.id === v.ownerId) || null;
  const myVehicles = () => D.visibleVehicles(me(), st.vehicles);

  // ---------- toast ----------
  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }

  // ---------- mapa ----------
  let map, layers;
  function initMap() {
    if (map) return;
    map = L.map('map', { zoomControl: false, attributionControl: true }).setView([-33.45, -70.66], 11);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(map);
    layers = { live: L.layerGroup().addTo(map), report: L.layerGroup(), route: L.layerGroup(), cps: L.layerGroup() };
    map.on('click', onMapClick);
    window.__pm = { map, get state() { return st; } };
  }
  const showLayers = (...names) => { for (const [n, g] of Object.entries(layers)) { if (names.includes(n)) g.addTo(map); else g.remove(); } };
  function vehicleIcon(v, opts = {}) {
    const t = typeOf(v);
    const cls = ['vm', opts.moving ? 'moving' : '', opts.off ? 'off' : '', opts.sel ? 'sel' : ''].join(' ');
    return L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 17], html: `<div class="${cls}" style="--c:${t.color}" data-plate="${v.plate}" data-type="${t.icon}"><span class="core">${icon(t.icon)}</span>${opts.label ? `<span class="lab">${esc(D.formatPlate(v.plate))}</span>` : ''}</div>` });
  }
  function drawCheckpoints(group) {
    for (const cp of st.checkpoints) {
      L.circle([cp.lat, cp.lng], { radius: cp.radius, color: '#1d6fe0', weight: 1.5, dashArray: '4 4', fillColor: '#1d6fe0', fillOpacity: 0.08 })
        .bindTooltip(cp.name, { permanent: map.getZoom() >= 14, direction: 'top', className: 'cp-label' }).addTo(group);
    }
  }
  function renderLegend() {
    $('#legend').innerHTML = st.types.map((t) => `<span><i style="background:${t.color}">${icon(t.icon)}</i>${esc(t.name)}</span>`).join('');
  }

  // ---------- EN VIVO (simulación de GPS) ----------
  // Cada vehículo con ruta recorre en bucle su viaje de ayer; el reloj simulado avanza ×20 con "Auto cargar mapa".
  const SIM_SPEED = 20;
  let simTime = Date.now();
  let liveTimer = null;
  let selectedPlate = null;
  const templates = {};
  function templateFor(plate) {
    if (templates[plate] !== undefined) return templates[plate];
    const r = SEED.routes[plate];
    if (!r) return (templates[plate] = null);
    const y = new Date(); y.setDate(y.getDate() - 1);
    const pts = D.cleanTrack(SEED.tripPoints(plate, r, y)).valid;
    const t0 = pts[0].ts;
    return (templates[plate] = { pts: pts.map((p) => ({ ...p, rel: p.ts - t0 })), dur: pts[pts.length - 1].ts - t0 });
  }
  function livePosition(v) {
    const tpl = templateFor(v.plate);
    if (!tpl) return null;
    const loop = tpl.dur + 8 * 60000;
    const offset = [...v.plate].reduce((a, c) => a + c.charCodeAt(0), 0) * 37000;
    const rel = (simTime + offset) % loop;
    const pts = tpl.pts;
    if (rel >= tpl.dur) { const last = pts[pts.length - 1]; return { ...last, speed: 0, at: simTime }; }
    let i = pts.findIndex((p) => p.rel > rel) - 1;
    if (i < 0) i = 0;
    const a = pts[i]; const b = pts[i + 1] || a;
    const f = b.rel === a.rel ? 0 : (rel - a.rel) / (b.rel - a.rel);
    return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f, speed: a.speed, place: a.place, at: simTime };
  }
  const statusOf = (pos) => (!pos ? ['off', 'Sin señal'] : pos.speed >= D.LIMITS.STOP_KMH ? ['move', 'En ruta'] : ['stop', 'Detenido']);

  function renderLive(fit = false) {
    const list = myVehicles();
    const rows = list.map((v) => ({ v, pos: livePosition(v) }));
    const count = (k) => rows.filter((r) => statusOf(r.pos)[0] === k).length;
    $('#live-stats').innerHTML = rows.length ? [['move', 'En ruta', '#16a34a'], ['stop', 'Detenidos', '#f59e0b'], ['off', 'Sin señal', '#94a3b8']]
      .map(([k, l, c]) => `<div class="pill" style="--c:${c}"><b>${count(k)}</b><span>${l}</span></div>`).join('') : '';
    $('#live-empty').hidden = rows.length > 0;
    $('#live-list').innerHTML = rows.map(({ v, pos }) => {
      const t = typeOf(v); const d = driverOf(v); const [sk, sl] = statusOf(pos);
      return `<li><button class="vcard${v.plate === selectedPlate ? ' sel' : ''}" data-plate="${v.plate}">
        <span class="vtype" style="--c:${t.color}">${icon(t.icon)}${d ? `<img src="${photo(d.photo)}" alt="">` : ''}</span>
        <span class="vmain"><span class="vrow">${plateHtml(v.plate)}<span class="vname">${esc(v.brand)} ${esc(v.model)}</span></span>
          <span class="vsub">${d ? esc(d.name) + ' · ' : ''}${pos ? esc(pos.place) : 'Sin posiciones registradas'}</span></span>
        <span class="vside"><span class="speed">${pos ? pos.speed : '—'}<small> km/h</small></span><br><span class="status st-${sk}">${sl}</span></span>
      </button></li>`;
    }).join('');
    $('#sim-clock').textContent = hhmm(simTime);
    $('#sim-clock').classList.toggle('on', !!liveTimer);
    layers.live.clearLayers();
    const pts = [];
    for (const { v, pos } of rows) {
      if (!pos) continue;
      const [sk] = statusOf(pos);
      L.marker([pos.lat, pos.lng], { icon: vehicleIcon(v, { moving: sk === 'move', sel: v.plate === selectedPlate, label: true }), keyboard: false })
        .on('click', () => selectVehicle(v.plate)).addTo(layers.live);
      pts.push([pos.lat, pos.lng]);
    }
    if (fit && pts.length) map.fitBounds(pts, { padding: [60, 60], maxZoom: 14 });
  }
  function selectVehicle(plate) {
    selectedPlate = plate;
    const v = st.vehicles.find((x) => x.plate === plate);
    const pos = v && livePosition(v);
    if (pos) map.flyTo([pos.lat, pos.lng], 15, { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 0.8 });
    else toast(`${D.formatPlate(plate)} no tiene señal de GPS`);
    renderLive();
  }
  $('#live-list').addEventListener('click', (e) => { const b = e.target.closest('[data-plate]'); if (b) selectVehicle(b.dataset.plate); });
  function setAutoload(on) {
    clearInterval(liveTimer); liveTimer = null;
    if (on) liveTimer = setInterval(() => { simTime += 2000 * SIM_SPEED; if (view === 'live') renderLive(); }, 2000);
    $('#sim-clock').classList.toggle('on', on);
  }
  $('#autoload').addEventListener('change', (e) => { setAutoload(e.target.checked); toast(e.target.checked ? 'Auto cargar mapa activado (simulación ×20)' : 'Auto cargar mapa desactivado'); });

  // ---------- REPORTES ----------
  let report = { rows: [], page: 0, from: '', to: '' };
  const PAGE = 5;
  function initSearch() {
    const t = new Date(); const f = new Date(); f.setDate(t.getDate() - 6);
    $('#from').value = isoDay(f); $('#to').value = isoDay(t);
    $('#ftype').innerHTML = '<option value="all">Todos</option>' + st.types.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
  }
  const rangeMs = (from, to) => [new Date(from + 'T00:00:00').getTime(), new Date(to + 'T23:59:59.999').getTime()];
  const dayKey = (ts) => isoDay(new Date(ts));
  function pointsIn(plate, a, b) { return history.filter((p) => p.plate === plate && p.ts >= a && p.ts <= b); }
  function summarizeDay(v, pts) { return D.summarizeRoute(pts, { checkpoints: st.checkpoints, type: typeOf(v) }); }

  function runSearch() {
    const from = $('#from').value; const to = $('#to').value; const ft = $('#ftype').value;
    const err = D.validateRange(from, to);
    $('#search-err').hidden = !err; $('#search-err').textContent = err || '';
    if (err) return false;
    const [a, b] = rangeMs(from, to);
    const rows = [];
    for (const v of myVehicles()) {
      if (ft !== 'all' && v.typeId !== ft) continue;
      const pts = pointsIn(v.plate, a, b);
      if (!pts.length) continue;
      const byDay = {};
      for (const p of pts) (byDay[dayKey(p.ts)] ||= []).push(p);
      let km = 0; let alerts = 0;
      for (const dayPts of Object.values(byDay)) { const s = summarizeDay(v, dayPts); km += s.km; alerts += s.alerts.length; }
      const valid = D.cleanTrack(pts).valid;
      const last = valid[valid.length - 1];
      rows.push({ v, last, km, alerts, days: Object.keys(byDay).length });
    }
    rows.sort((x, y) => y.last.ts - x.last.ts);
    report = { rows, page: 0, from, to };
    renderReport(true);
    return true;
  }
  function renderReport(fit = false) {
    const { rows, page } = report;
    const km = rows.reduce((s, r) => s + r.km, 0); const al = rows.reduce((s, r) => s + r.alerts, 0);
    $('#kpis').innerHTML = `<div class="kpi"><b id="k-veh">${rows.length}</b><span>con actividad</span></div><div class="kpi"><b id="k-km">${kmTxt(km)}</b><span>recorridos</span></div><div class="kpi warn"><b id="k-alerts">${al}</b><span>alertas</span></div>`;
    const slice = rows.slice(page * PAGE, page * PAGE + PAGE);
    $('#results').innerHTML = slice.length ? slice.map(({ v, last, km: k, alerts, days }) => {
      const t = typeOf(v);
      return `<li class="res" data-plate="${v.plate}"><span class="vtype" style="--c:${t.color}">${icon(t.icon)}</span>
        <div style="min-width:0"><div class="vrow">${plateHtml(v.plate)}<span class="vname">${esc(v.brand)}</span><span class="badge">${esc(t.name)}</span></div>
          <div class="meta"><span class="mono">${dmy(last.ts)} ${hhmm(last.ts)}</span> · ${esc(v.color)}</div>
          <div class="place">${esc(last.place)}</div>
          <div class="tags"><span class="tag">${kmTxt(k)}</span><span class="tag">${days} ${days === 1 ? 'día' : 'días'}</span>${alerts ? `<span class="tag warn">${alerts} ${alerts === 1 ? 'alerta' : 'alertas'}</span>` : ''}</div></div>
        <button class="mirar" data-mirar="${v.plate}">${icon('eye')}Mirar</button></li>`;
    }).join('') : '<li class="noresults">No hay vehículos con actividad en ese rango.</li>';
    const pages = Math.ceil(rows.length / PAGE);
    $('#pager').innerHTML = rows.length ? `<span>Mostrando ${page * PAGE + 1}–${Math.min(rows.length, page * PAGE + PAGE)} de ${rows.length}</span>
      <span class="pg"><button data-pg="${page - 1}" ${page === 0 ? 'disabled' : ''} aria-label="Anterior">‹</button>${Array.from({ length: pages }, (_, i) => `<button data-pg="${i}" class="${i === page ? 'on' : ''}">${i + 1}</button>`).join('')}<button data-pg="${page + 1}" ${page >= pages - 1 ? 'disabled' : ''} aria-label="Siguiente">›</button></span>` : '';
    layers.report.clearLayers();
    const pts = [];
    for (const { v, last } of rows) {
      L.marker([last.lat, last.lng], { icon: vehicleIcon(v, { label: true }) }).on('click', () => openRoute(v.plate)).addTo(layers.report);
      pts.push([last.lat, last.lng]);
    }
    if (fit && pts.length) map.fitBounds(pts, { padding: [60, 60], maxZoom: 14 });
  }
  $('#search-form').addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });
  $('#pager').addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (!b || b.disabled) return; report.page = +b.dataset.pg; renderReport(); });
  $('#results').addEventListener('click', (e) => { const b = e.target.closest('[data-mirar]'); if (b) openRoute(b.dataset.mirar); });

  // ---------- RECORRIDO (Mirar) ----------
  let route = null; let playT = null; let replayMarker = null;
  function openRoute(plate) {
    const v = st.vehicles.find((x) => x.plate === plate);
    let [a, b] = report.from ? rangeMs(report.from, report.to) : [0, Infinity];
    let pts = pointsIn(plate, a, b);
    if (!pts.length) { pts = history.filter((p) => p.plate === plate); }
    const days = [...new Set(pts.map((p) => dayKey(p.ts)))].sort().reverse();
    route = { v, pts, days, day: days[0] };
    setView('route');
    renderRoute();
  }
  function renderRoute() {
    stopPlay();
    const { v, pts, days, day } = route;
    const t = typeOf(v); const d = driverOf(v);
    $('#route-title').innerHTML = `<div class="vrow">${plateHtml(v.plate)}<span class="vname">${esc(v.brand)} ${esc(v.model)}</span></div><div class="vsub">${esc(t.name)} · ${esc(v.color)}${d ? ' · ' + esc(d.name) : ''}</div>`;
    $('#route-days').innerHTML = days.map((k) => { const dt = new Date(k + 'T12:00:00'); return `<button class="day${k === day ? ' on' : ''}" data-day="${k}">${DOW[dt.getDay()]} ${dt.getDate()}<small>${k.slice(5).split('-').reverse().join('/')}</small></button>`; }).join('');
    const s = summarizeDay(v, pts.filter((p) => dayKey(p.ts) === day));
    route.sum = s;
    const stat = (id, l, val) => `<div class="stat"><span>${l}</span><b id="${id}">${val}</b></div>`;
    $('#route-stats').innerHTML = stat('s-km', 'Distancia', kmTxt(s.km)) + stat('s-dur', 'Duración', durTxt(s.durationMin)) + stat('s-max', 'Vel. máx.', `${s.maxSpeed} km/h`)
      + stat('s-stops', 'Paradas', s.stops.length) + stat('s-passes', 'Puntos de control', s.passes.length) + stat('s-pts', 'Posiciones', s.points.length);
    $('#route-alerts').innerHTML = `<div class="box"><h4>Alertas</h4>${s.alerts.length ? s.alerts.map((al) => `<div class="alert-row ${al.level}">${icon('alert')}<div>${esc(al.text)}<small>${hhmm(al.ts)} · ${esc(al.place)}</small></div></div>`).join('') : '<p class="ok-row">Sin alertas este día.</p>'}</div>`;
    $('#route-passes').innerHTML = s.passes.length ? `<div class="box"><h4>Pasos por puntos de control</h4>${s.passes.map((p) => `<div class="pass-row">${icon('target')}<div>${esc(p.name)}<small>${hhmm(p.ts)}</small></div></div>`).join('')}</div>` : '';
    $('#dropped-note').textContent = s.dropped.length ? `${s.dropped.length} ${s.dropped.length === 1 ? 'posición descartada' : 'posiciones descartadas'} por salto de GPS` : '';
    const stopTs = new Set(s.points.filter((p) => p.speed < D.LIMITS.STOP_KMH).map((p) => p.ts));
    $('#timeline').innerHTML = s.points.map((p, i) => `<li data-i="${i}" class="${stopTs.has(p.ts) ? 'stopd' : ''}"><span class="t">${hhmm(p.ts)}</span><span class="b"></span><span class="l">${esc(p.place)}</span><span class="k">${p.speed} km/h</span></li>`).join('');
    $('#scrub').max = Math.max(0, s.points.length - 1); $('#scrub').value = 0;
    drawRoute(s);
    scrubTo(0, false);
  }
  function drawRoute(s) {
    layers.route.clearLayers();
    drawCheckpoints(layers.route);
    const ll = s.points.map((p) => [p.lat, p.lng]);
    if (!ll.length) return;
    L.polyline(ll, { color: '#0b1424', weight: 8, opacity: 0.18, lineCap: 'round', lineJoin: 'round' }).addTo(layers.route);
    L.polyline(ll, { color: '#1d6fe0', weight: 4.5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(layers.route);
    s.points.forEach((p, i) => { if (i % 2 === 0) L.circleMarker([p.lat, p.lng], { radius: 3, color: '#fff', weight: 1.5, fillColor: '#1d6fe0', fillOpacity: 1 }).bindTooltip(`${hhmm(p.ts)} · ${p.speed} km/h`).addTo(layers.route); });
    for (const stp of s.stops) L.circleMarker([stp.lat, stp.lng], { radius: 9, color: '#fff', weight: 2.5, fillColor: '#f59e0b', fillOpacity: 1 }).bindTooltip(`Parada ${stp.minutes} min`).addTo(layers.route);
    const ep = (cls, ic) => L.divIcon({ className: '', iconSize: [28, 28], iconAnchor: [14, 14], html: `<div class="endpoint ${cls}">${icon(ic)}</div>` });
    L.marker(ll[0], { icon: ep('start', 'play'), title: 'Inicio' }).addTo(layers.route);
    L.marker(ll[ll.length - 1], { icon: ep('end', 'flag'), title: 'Fin' }).addTo(layers.route);
    replayMarker = L.marker(ll[0], { icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="replay-dot"></div>' }), zIndexOffset: 1000 }).addTo(layers.route);
    map.fitBounds(ll, { padding: [50, 50], maxZoom: 15 });
  }
  function scrubTo(i, pan = true) {
    const p = route?.sum?.points[i]; if (!p) return;
    $('#scrub').value = i; $('#scrub-time').textContent = hhmm(p.ts);
    replayMarker?.setLatLng([p.lat, p.lng]);
    document.querySelectorAll('#timeline li.cur').forEach((x) => x.classList.remove('cur'));
    const li = document.querySelector(`#timeline li[data-i="${i}"]`); li?.classList.add('cur');
    if (pan && !map.getBounds().pad(-0.1).contains([p.lat, p.lng])) map.panTo([p.lat, p.lng]);
  }
  function stopPlay() { clearInterval(playT); playT = null; $('#play').innerHTML = icon('play'); $('#play').setAttribute('aria-label', 'Reproducir recorrido'); }
  $('#play').addEventListener('click', () => {
    if (playT) return stopPlay();
    const max = +$('#scrub').max; if (+$('#scrub').value >= max) scrubTo(0);
    $('#play').innerHTML = icon('pause'); $('#play').setAttribute('aria-label', 'Pausar');
    playT = setInterval(() => { const n = +$('#scrub').value + 1; if (n > max) return stopPlay(); scrubTo(n); }, 280);
  });
  $('#scrub').addEventListener('input', (e) => scrubTo(+e.target.value));
  $('#timeline').addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) scrubTo(+li.dataset.i); });
  $('#route-days').addEventListener('click', (e) => { const b = e.target.closest('[data-day]'); if (!b) return; route.day = b.dataset.day; renderRoute(); });
  $('#route-back').addEventListener('click', () => setView('report'));
  $('#csv').addEventListener('click', () => {
    const s = route.sum; const rows = [['placa', 'fecha', 'hora', 'lat', 'lng', 'km_h', 'lugar'], ...s.points.map((p) => [route.v.plate, dmy(p.ts), hhmm(p.ts), p.lat, p.lng, p.speed, `"${p.place.replace(/"/g, '""')}"`])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.join(';')).join('\n')], { type: 'text/csv' }));
    a.download = `recorrido-${route.v.plate}-${route.day}.csv`; a.click(); URL.revokeObjectURL(a.href);
  });

  // ---------- MANTENIMIENTO ----------
  let tab = 'vehicles';
  let picking = false;
  const ADMIN_TABS = { vehicles: 'Vehículos', types: 'Tipos de vehículo', drivers: 'Choferes', users: 'Usuarios', checkpoints: 'Puntos de control' };
  const ADD_LABEL = { vehicles: 'Agregar vehículo', types: 'Agregar tipo', drivers: 'Agregar chofer', users: 'Agregar usuario', checkpoints: 'Agregar punto de control' };
  function adminErr(msg) { $('#admin-err').hidden = !msg; $('#admin-err').textContent = msg || ''; }
  function renderAdmin() {
    $('#admin-tabs').innerHTML = Object.entries(ADMIN_TABS).map(([k, l]) => `<button class="tab${k === tab ? ' on' : ''}" role="tab" aria-selected="${k === tab}" data-tab="${k}">${l}</button>`).join('');
    $('#admin-add-label').textContent = ADD_LABEL[tab];
    const list = st[tab];
    $('#admin-count').textContent = `${list.length} registrados`;
    const act = (id) => `<span class="acts"><button class="icon-btn" data-edit="${esc(id)}" aria-label="Editar">${icon('edit')}</button><button class="icon-btn" data-del="${esc(id)}" aria-label="Eliminar">${icon('trash')}</button></span>`;
    const R = {
      vehicles: (v) => { const t = typeOf(v); const d = driverOf(v); const o = ownerOf(v); return `<li class="arow" data-row="${v.plate}"><span class="vtype" style="--c:${t.color}">${icon(t.icon)}</span><div style="min-width:0"><div class="t1">${plateHtml(v.plate)}${esc(v.brand)} ${esc(v.model)}</div><div class="t2">${esc(t.name)} · ${esc(v.color)} · ${o ? esc(o.name) : 'Sin propietario'}${d ? ' · ' + esc(d.name) : ''}</div></div>${act(v.plate)}</li>`; },
      types: (t) => `<li class="arow" data-row="${t.id}"><span class="vtype" style="--c:${t.color}">${icon(t.icon)}</span><div><div class="t1">${esc(t.name)}</div><div class="t2">Límite ${t.speedLimit} km/h · ${st.vehicles.filter((v) => v.typeId === t.id).length} vehículos</div></div>${act(t.id)}</li>`,
      drivers: (d) => `<li class="arow" data-row="${d.id}">${d.photo ? `<img class="av" src="${photo(d.photo)}" alt="">` : `<span class="av">${icon('steer')}</span>`}<div style="min-width:0"><div class="t1">${esc(d.name)}<span class="badge">Lic. ${esc(d.license)}</span></div><div class="t2">${esc(d.rut)} · ${esc(d.phone)}</div></div>${act(d.id)}</li>`,
      users: (u) => `<li class="arow" data-row="${u.id}">${u.photo ? `<img class="av" src="${photo(u.photo)}" alt="">` : `<span class="av">${esc(u.name.slice(0, 1))}</span>`}<div style="min-width:0"><div class="t1">${esc(u.name)}<span class="badge">${ROLE[u.role]}</span></div><div class="t2">${esc(u.email)}</div></div>${act(u.id)}</li>`,
      checkpoints: (c) => `<li class="arow" data-row="${c.id}"><span class="av">${icon('target')}</span><div><div class="t1">${esc(c.name)}</div><div class="t2 mono">${c.lat.toFixed(5)}, ${c.lng.toFixed(5)} · radio ${c.radius} m</div></div>${act(c.id)}</li>`,
    };
    $('#admin-list').innerHTML = list.map(R[tab]).join('');
    $('#pick-banner').hidden = !picking;
    $('.stage').classList.toggle('picking', picking);
    if (tab === 'checkpoints') { layers.cps.clearLayers(); drawCheckpoints(layers.cps); showLayers('cps'); if (st.checkpoints.length) map.fitBounds(st.checkpoints.map((c) => [c.lat, c.lng]), { padding: [40, 40] }); }
    else { showLayers('live'); renderLive(true); }
  }
  $('#admin-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; tab = b.dataset.tab; picking = false; adminErr(''); renderAdmin(); });

  const idKey = { vehicles: 'plate', types: 'id', drivers: 'id', users: 'id', checkpoints: 'id' };
  const findRow = (id) => st[tab].find((x) => x[idKey[tab]] === id);
  $('#admin-list').addEventListener('click', (e) => {
    const ed = e.target.closest('[data-edit]'); const del = e.target.closest('[data-del]');
    if (ed) openForm(tab, findRow(ed.dataset.edit));
    if (del) removeRow(del.dataset.del);
  });
  function removeRow(id) {
    adminErr('');
    if (tab === 'types' && st.vehicles.some((v) => v.typeId === id)) return adminErr('No se puede eliminar: hay vehículos de este tipo.');
    if (tab === 'drivers' && st.vehicles.some((v) => v.driverId === id)) return adminErr('No se puede eliminar: el chofer está asignado a un vehículo.');
    if (tab === 'users' && id === st.session) return adminErr('No puedes eliminar tu propia cuenta.');
    if (tab === 'users' && st.vehicles.some((v) => v.ownerId === id)) return adminErr('No se puede eliminar: el usuario es propietario de vehículos.');
    st[tab] = st[tab].filter((x) => x[idKey[tab]] !== id); save(); renderAdmin(); toast('Registro eliminado');
  }
  $('#admin-add').addEventListener('click', () => {
    adminErr('');
    if (tab === 'checkpoints') { picking = true; renderAdmin(); if (matchMedia('(max-width: 899px)').matches) $('.stage').scrollIntoView({ behavior: 'smooth' }); return; }
    openForm(tab, null);
  });
  $('#pick-cancel').addEventListener('click', () => { picking = false; renderAdmin(); });
  $('#pick-manual').addEventListener('click', () => { picking = false; renderAdmin(); openForm('checkpoints', null); });
  function onMapClick(e) {
    if (!picking) return;
    picking = false; renderAdmin();
    openForm('checkpoints', null, { lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) });
  }

  // Formulario genérico: cada mantenimiento declara sus campos y su validación.
  const opts = (arr, v, l, cur, empty) => (empty ? `<option value="">${empty}</option>` : '') + arr.map((x) => `<option value="${esc(x[v])}" ${x[v] === cur ? 'selected' : ''}>${esc(x[l])}</option>`).join('');
  const SCHEMAS = {
    vehicles: {
      title: 'Vehículo',
      fields: (r) => `<label class="fld">Placa<input name="plate" value="${esc(r ? D.formatPlate(r.plate) : '')}" placeholder="GHTR·45" autocapitalize="characters" ${r ? 'readonly' : ''}></label>
        <div class="row2"><label class="fld">Marca<input name="brand" value="${esc(r?.brand)}"></label><label class="fld">Modelo<input name="model" value="${esc(r?.model)}"></label></div>
        <div class="row2"><label class="fld">Color<input name="color" value="${esc(r?.color)}"></label><label class="fld">Tipo<select name="typeId">${opts(st.types, 'id', 'name', r?.typeId)}</select></label></div>
        <label class="fld">Propietario<select name="ownerId">${opts(st.users.filter((u) => u.role === 'propietario'), 'id', 'name', r?.ownerId)}</select></label>
        <label class="fld">Chofer<select name="driverId">${opts(st.drivers, 'id', 'name', r?.driverId, 'Sin chofer')}</select></label>`,
      save(f, r) {
        const plate = D.normalizePlate(f.plate);
        if (!D.isValidPlate(plate)) return 'Placa inválida. Usa AAAA·11, AA·1111 o AAA·11 (moto).';
        if (!r && st.vehicles.some((v) => v.plate === plate)) return 'Ya existe un vehículo con esa placa.';
        if (!f.brand.trim() || !f.model.trim() || !f.color.trim()) return 'Completa marca, modelo y color.';
        const row = { plate, brand: f.brand.trim(), model: f.model.trim(), color: f.color.trim(), typeId: f.typeId, ownerId: f.ownerId, driverId: f.driverId || null };
        if (r) Object.assign(r, row); else st.vehicles.push(row);
        return null;
      },
    },
    types: {
      title: 'Tipo de vehículo',
      fields: (r) => `<label class="fld">Nombre<input name="name" value="${esc(r?.name)}"></label>
        <div class="row2"><label class="fld">Ícono<select name="icon">${[['car', 'Auto'], ['pickup', 'Camioneta'], ['truck', 'Camión'], ['moto', 'Moto']].map(([v, l]) => `<option value="${v}" ${r?.icon === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="fld">Color<input name="color" type="color" value="${esc(r?.color || '#1d6fe0')}" style="padding:4px"></label></div>
        <label class="fld">Límite de velocidad para alertas (km/h)<input name="speedLimit" inputmode="numeric" value="${esc(r?.speedLimit ?? 100)}"></label>`,
      save(f, r) {
        const lim = Number(f.speedLimit);
        if (f.name.trim().length < 2) return 'Escribe el nombre del tipo.';
        if (!Number.isInteger(lim) || lim < 20 || lim > 160) return 'El límite debe estar entre 20 y 160 km/h.';
        const row = { name: f.name.trim(), icon: f.icon, color: f.color, speedLimit: lim };
        if (r) Object.assign(r, row); else st.types.push({ id: 't-' + Date.now().toString(36), ...row });
        return null;
      },
    },
    drivers: {
      title: 'Chofer',
      fields: (r) => `<label class="fld">Nombre<input name="name" value="${esc(r?.name)}"></label>
        <div class="row2"><label class="fld">RUT<input name="rut" value="${esc(r?.rut)}" placeholder="12.345.678-9"></label><label class="fld">Licencia<select name="license">${['A1', 'A2', 'A3', 'A4', 'A5', 'B', 'C'].map((x) => `<option ${r?.license === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
        <div class="row2"><label class="fld">Celular<input name="phone" value="${esc(r?.phone)}"></label><label class="fld">Correo<input name="email" value="${esc(r?.email)}"></label></div>
        <div class="fld">Foto<div class="photo-pick">${['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'].map((p) => `<label><input type="radio" name="photo" value="${p}" ${(r?.photo || 'p1') === p ? 'checked' : ''}><img src="${photo(p)}" alt="Foto ${p.slice(1)}"></label>`).join('')}</div></div>`,
      save(f, r) {
        if (f.name.trim().length < 3) return 'Escribe el nombre del chofer.';
        if (!/^\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]$/.test(f.rut.trim())) return 'RUT inválido (ej: 12.345.678-9).';
        const row = { name: f.name.trim(), rut: f.rut.trim(), license: f.license, phone: f.phone.trim(), email: f.email.trim(), photo: f.photo };
        if (r) Object.assign(r, row); else st.drivers.push({ id: 'd' + Date.now().toString(36), ...row });
        return null;
      },
    },
    users: {
      title: 'Usuario',
      fields: (r) => `<label class="fld">Nombre<input name="name" value="${esc(r?.name)}"></label>
        <label class="fld">Correo<input name="email" value="${esc(r?.email)}"></label>
        <label class="fld">Tipo de usuario<select name="role">${Object.entries(ROLE).map(([k, l]) => `<option value="${k}" ${r?.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`,
      save(f, r) {
        const email = f.email.trim().toLowerCase();
        if (f.name.trim().length < 2) return 'Escribe el nombre.';
        if (!/^\S+@\S+\.\S+$/.test(email)) return 'El correo no es válido.';
        if (st.users.some((u) => u.email === email && u !== r)) return 'Ya existe un usuario con ese correo.';
        const row = { name: f.name.trim(), email, role: f.role };
        if (r) Object.assign(r, row); else st.users.push({ id: 'u' + Date.now().toString(36), phone: '', photo: '', ...row });
        return null;
      },
    },
    checkpoints: {
      title: 'Punto de control',
      fields: (r, pre) => `<label class="fld">Nombre del lugar<input name="name" value="${esc(r?.name)}" placeholder="Ej: Bodega Quilicura"></label>
        <div class="row2"><label class="fld">Latitud<input name="lat" inputmode="decimal" value="${esc(r?.lat ?? pre?.lat ?? '')}"></label><label class="fld">Longitud<input name="lng" inputmode="decimal" value="${esc(r?.lng ?? pre?.lng ?? '')}"></label></div>
        <label class="fld">Radio (m)<input name="radius" inputmode="numeric" value="${esc(r?.radius ?? 150)}"></label>`,
      save(f, r) {
        const lat = Number(f.lat); const lng = Number(f.lng); const radius = Number(f.radius);
        if (f.name.trim().length < 3) return 'Escribe el nombre del lugar.';
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -56 || lat > -17 || lng < -76 || lng > -66) return 'Coordenadas fuera de Chile.';
        if (!Number.isInteger(radius) || radius < 50 || radius > 500) return 'El radio debe estar entre 50 y 500 m.';
        const row = { name: f.name.trim(), lat, lng, radius };
        if (r) Object.assign(r, row); else st.checkpoints.push({ id: 'cp' + Date.now().toString(36), ...row });
        return null;
      },
    },
  };
  let formCtx = null;
  function openForm(kind, row, pre) {
    formCtx = { kind, row };
    const s = SCHEMAS[kind];
    $('#f-kicker').textContent = row ? 'Editar' : 'Nuevo';
    $('#f-title').textContent = s.title;
    $('#f-fields').innerHTML = s.fields(row, pre);
    $('#f-err').hidden = true;
    $('#form-dlg').showModal();
    $('#f-fields input:not([readonly]), #f-fields select')?.focus();
  }
  $('#entity-form').addEventListener('submit', (e) => {
    if (e.submitter?.value === 'cancel') return;
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const msg = SCHEMAS[formCtx.kind].save(f, formCtx.row);
    if (msg) { $('#f-err').textContent = msg; $('#f-err').hidden = false; return; }
    save(); $('#form-dlg').close(); renderAdmin(); renderLegend(); toast('Guardado');
  });
  $('#reset').addEventListener('click', () => { const sess = st.session; st = fresh(); st.session = sess; save(); initSearch(); renderLegend(); renderAdmin(); toast('Demo reiniciado con los datos de ejemplo'); });

  // ---------- vistas ----------
  let view = 'live';
  function setView(v) {
    if (v === 'admin' && !D.canManage(me())) v = 'live';
    view = v;
    stopPlay();
    for (const id of ['live', 'report', 'route', 'admin']) $('#view-' + id).hidden = id !== v;
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('on', b.dataset.view === v || (v === 'route' && b.dataset.view === 'report')));
    $('#app').classList.toggle('wide', v === 'admin');
    if (v !== 'admin') { picking = false; $('.stage').classList.remove('picking'); }
    setTimeout(() => map.invalidateSize(), 0);
    if (v === 'live') { showLayers('live'); renderLive(true); }
    if (v === 'report') { showLayers('report'); if (!report.from) runSearch(); else renderReport(true); }
    if (v === 'route') showLayers('route');
    if (v === 'admin') renderAdmin();
    $('#panel').scrollTop = 0;
  }
  document.querySelector('.nav').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view); });
  $('#toggle-panel').addEventListener('click', () => {
    const off = $('#app').classList.toggle('panel-off');
    $('#toggle-panel').setAttribute('aria-pressed', off);
    $('#toggle-panel span').textContent = off ? 'Mostrar panel' : 'Ocultar panel';
    setTimeout(() => map.invalidateSize(), 0);
  });

  // ---------- sesión ----------
  function enter() {
    const u = me();
    $('#login').hidden = true; $('#app').hidden = false;
    initMap(); renderLegend(); initSearch();
    report = { rows: [], page: 0, from: '', to: '' };
    $('#nav-admin').hidden = !D.canManage(u);
    $('#me').innerHTML = `${u.photo ? `<img src="${photo(u.photo)}" alt="">` : `<span class="ini">${esc(u.name.slice(0, 1))}</span>`}<span><span class="who">${esc(u.name)}</span><span class="role">${ROLE[u.role]}</span></span>`;
    $('#me').title = `${u.name} · ${ROLE[u.role]}`;
    selectedPlate = null;
    setView('live');
  }
  const DEMO = { admin: 'admin@panelmaps.cl', operario: 'operario@panelmaps.cl', propietario: 'propietario@panelmaps.cl' };
  document.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', () => {
    $('#email').value = DEMO[b.dataset.demo]; $('#role').value = b.dataset.demo; $('#pass').value = SEED.PASSWORD; $('#login-form').requestSubmit();
  }));
  $('#login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = $('#email').value.trim().toLowerCase(); const pw = $('#pass').value; const role = $('#role').value;
    const err = (m) => { $('#login-err').textContent = m; $('#login-err').hidden = false; };
    if (!email || !pw) return err('Ingresa tu correo y contraseña.');
    const u = st.users.find((x) => x.email === email);
    const okPw = u && (st.passwords[u.id] ? st.passwords[u.id] === pw : pw === SEED.PASSWORD);
    if (!u || !okPw) return err('Correo o contraseña incorrectos.');
    if (u.role !== role) return err(`Esta cuenta no es de tipo ${ROLE[role]}.`);
    $('#login-err').hidden = true; st.session = u.id; save(); enter();
  });
  $('#logout').addEventListener('click', () => { setAutoload(false); $('#autoload').checked = false; st.session = null; save(); $('#app').hidden = true; $('#login').hidden = false; });

  $('#open-register').addEventListener('click', () => { $('#reg-err').hidden = true; $('#register-dlg').showModal(); });
  $('#register-form').addEventListener('submit', (e) => {
    if (e.submitter?.value === 'cancel') return;
    e.preventDefault();
    const name = $('#r-name').value.trim(); const email = $('#r-email').value.trim().toLowerCase(); const phone = $('#r-phone').value.trim(); const pw = $('#r-pass').value;
    const err = (m) => { $('#reg-err').textContent = m; $('#reg-err').hidden = false; };
    if (name.length < 3) return err('Escribe tu nombre o razón social.');
    if (!/^\S+@\S+\.\S+$/.test(email)) return err('El correo no es válido.');
    if (st.users.some((u) => u.email === email)) return err('Ese correo ya está registrado. Inicia sesión.');
    if (pw.length < 8) return err('La contraseña debe tener al menos 8 caracteres.');
    const u = { id: 'u' + Date.now().toString(36), name, email, role: 'propietario', phone, photo: '' };
    st.users.push(u); st.passwords[u.id] = pw; st.session = u.id; save();
    $('#register-dlg').close(); e.target.reset(); enter(); toast(`Bienvenido/a, ${name.split(' ')[0]}`);
  });

  if (me()) enter();
})();
