/* Haru · panel de administración del demo: moderación, comisiones y reportes. Comparte el estado con la app. */
(() => {
  'use strict';
  const D = window.HaruDomain; const S = window.HaruShell;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clp = D.clp;
  const pct = (r) => `${Math.round(r * 1000) / 10} %`.replace('.', ',');
  const cat = (id) => (D.CATEGORIES.find((c) => c.id === id) || {}).label || id;
  const P = {
    grid: 'M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5',
    list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01', handshake: 'M3 7h4l5 5M21 7h-4l-6 6a1.5 1.5 0 0 0 2 2l1-1 2 2a1.5 1.5 0 0 0 2-2M7 17l2 2',
    percent: 'M19 5 5 19M6.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M17.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5', phone: 'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1M11 18h2',
    check: 'M20 6 9 17l-5-5', x: 'M18 6 6 18M6 6l12 12', refresh: 'M3 12a9 9 0 0 1 15.5-6.3L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.3L3 16M3 21v-5h5', alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0',
  };
  const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;
  const REASONS = ['Fotos poco claras', 'Información incompleta', 'Precio fuera de mercado', 'Servicio no permitido en Haru'];
  let view = 'resumen'; let rejecting = null; let flash = '';

  function gate() {
    return `<div class="adm-gate leaves"><div class="gate-card glass"><img src="img/haru-logo.webp" alt="Haru" width="170" height="46"><h1>Panel de administración</h1><p>Modera los servicios publicados, define la comisión de la plataforma y revisa los reportes.</p>
      <form id="adm-login" novalidate><label class="fld dark">Email<input id="a-email" type="email" value="" placeholder="equipo@haru.cl" autocomplete="username"></label><label class="fld dark">Contraseña<input id="a-pass" type="password" placeholder="••••••••" autocomplete="current-password"></label>
      <p class="err" id="a-err" hidden></p><button class="btn orange block" type="submit">Entrar</button><button class="btn glass-btn block" type="button" data-adm="demo">Entrar al demo</button></form>
      <a class="sign light" href="https://ricorp.cl" target="_blank" rel="noopener"><span>desarrollada por</span><img src="/ricorp-logo.svg" alt="ricorp.cl" width="70" height="16"></a></div></div>`;
  }

  function kpi(label, value, sub, id) { return `<div class="kpi"><span>${label}</span><b id="${id}">${value}</b><small>${sub}</small></div>`; }

  function resumen(st) {
    const r = D.report(st.bookings, st.services); const max = Math.max(1, ...r.byCategory.map((c) => c.total));
    const pending = st.services.filter((s) => s.status === 'pending').length;
    const recent = st.bookings.filter((b) => b.status === 'paid').slice(-6).reverse();
    return `<header class="adm-head"><div><h1>Resumen</h1><p class="muted">Contrataciones pagadas en Haru (datos del demo).</p></div></header>
      ${pending ? `<button class="callout" data-view="moderacion">${ic('alert')}<span><b>${pending} ${pending === 1 ? 'servicio espera' : 'servicios esperan'} moderación</b> · revisa antes de que aparezcan en la app</span></button>` : ''}
      <div class="kpis">${kpi('Monto transado', clp(r.gmv), 'total pagado por clientes', 'k-gmv')}${kpi('Comisión Haru', clp(r.commission), 'ingresos de la plataforma', 'k-commission')}${kpi('Servicios pagados', r.count, 'finalizados y calificados', 'k-count')}${kpi('Ticket promedio', clp(r.avg), 'por contratación', 'k-avg')}</div>
      <div class="adm-grid">
        <section class="panel"><h2>Por categoría</h2><ul class="bars">${r.byCategory.map((c) => `<li><span>${c.label}</span><span class="bar"><i style="width:${(c.total / max) * 100}%"></i></span><b>${clp(c.total)}</b><small>${c.count}</small></li>`).join('')}</ul></section>
        <section class="panel"><h2>Últimos pagos</h2><table class="tbl"><thead><tr><th>Servicio</th><th>Pago</th><th class="num">Total</th><th class="num">Comisión</th></tr></thead><tbody>${recent.map((b) => { const s = S.service(b.serviceId); return `<tr><td><b>${esc(s.title)}</b><small>${esc(S.user(b.providerId).name)}</small></td><td>${b.payment === 'cash' ? 'Efectivo' : 'Transferencia'}</td><td class="num">${clp(b.totals.total)}</td><td class="num">${clp(b.totals.commission)}</td></tr>`; }).join('')}</tbody></table></section>
      </div>`;
  }

  function checks(s) {
    const e = D.validateService(s); const near = s.ratePerHour >= 4000 && s.ratePerHour <= 40000;
    return [[!e.description, 'Descripción suficiente'], [near, 'Precio dentro del rango habitual'], [s.photos.length > 0, 'Tiene fotos'], [!e.payment && !e.bank, 'Medio de pago válido']]
      .map(([ok, l]) => `<li class="${ok ? 'ok' : 'bad'}">${ic(ok ? 'check' : 'x')}${l}</li>`).join('');
  }

  function moderacion(st) {
    const list = st.services.filter((s) => s.status === 'pending');
    return `<header class="adm-head"><div><h1>Moderación</h1><p class="muted">Ningún servicio aparece en la app hasta que lo apruebas.</p></div></header>
      <div class="mod-list" id="mod-list">${list.map((s) => { const p = S.user(s.providerId); return `<article class="mod" data-svc="${s.id}">
        <img src="${s.photos[0]}" alt="" width="120" height="140">
        <div class="mod-body"><span class="pill">${cat(s.category)}</span><h3>${esc(s.title)}</h3><p class="muted">${esc(p.name)} · ${esc(p.comuna)} · ${clp(s.ratePerHour)}/hora · radio ${s.radiusKm} km</p><p>${esc(s.description)}</p><ul class="checks">${checks(s)}</ul>
        ${rejecting === s.id ? `<form class="reject-form" id="reject-form"><label class="fld">Motivo del rechazo<span class="select"><select id="r-reason">${REASONS.map((r) => `<option>${r}</option>`).join('')}</select><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></span></label><div class="row"><button type="button" class="btn ghost-green" data-adm="cancel-reject">Cancelar</button><button class="btn ghost-red">Confirmar rechazo</button></div></form>` : ''}
        </div>
        <div class="mod-act">${rejecting === s.id ? '' : `<button class="btn green" data-adm="approve" data-id="${s.id}">${ic('check')}Aprobar</button><button class="btn ghost-red" data-adm="reject" data-id="${s.id}">${ic('x')}Rechazar</button>`}</div>
      </article>`; }).join('') || `<div class="empty wide"><img src="img/empty.webp" alt="" width="160" height="160"><h3>Todo al día</h3><p>No hay servicios esperando revisión.</p></div>`}</div>`;
  }

  const SV = { approved: ['Publicado', 'ok'], pending: ['En revisión', 'wait'], rejected: ['Rechazado', 'bad'], suspended: ['Suspendido', 'bad'] };
  function servicios(st) {
    return `<header class="adm-head"><div><h1>Servicios</h1><p class="muted">${st.services.length} servicios publicados por la comunidad.</p></div></header>
      <section class="panel"><div class="tbl-wrap"><table class="tbl" id="svc-table"><thead><tr><th>Servicio</th><th>Categoría</th><th class="num">Valor hora</th><th class="num">Calificación</th><th>Estado</th><th></th></tr></thead><tbody>
      ${st.services.map((s) => { const [l, c] = SV[s.status]; return `<tr data-svc="${s.id}"><td><b>${esc(s.title)}</b><small>${esc(S.user(s.providerId).name)}</small></td><td>${cat(s.category)}</td><td class="num">${clp(s.ratePerHour)}</td><td class="num">${s.ratingCount ? String(s.rating).replace('.', ',') + ' ★' : '—'}</td><td><span class="status ${c}">${l}</span></td>
        <td class="num">${s.status === 'approved' ? `<button class="btn sm ghost-red" data-adm="suspend" data-id="${s.id}">Suspender</button>` : s.status === 'suspended' ? `<button class="btn sm ghost-green" data-adm="restore" data-id="${s.id}">Reactivar</button>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div></section>`;
  }

  function contrataciones(st) {
    const list = [...st.bookings].sort((a, b) => (a.date < b.date ? 1 : -1));
    return `<header class="adm-head"><div><h1>Contrataciones</h1><p class="muted">Estado, total y comisión de cada contratación.</p></div></header>
      <section class="panel"><div class="tbl-wrap"><table class="tbl" id="bk-table"><thead><tr><th>Servicio</th><th>Cliente</th><th>Fecha</th><th>Estado</th><th class="num">Total</th><th class="num">Comisión</th></tr></thead><tbody>
      ${list.map((b) => `<tr><td><b>${esc(S.service(b.serviceId).title)}</b><small>${esc(S.user(b.providerId).name)}</small></td><td>${esc(S.user(b.clientId).name)}</td><td>${b.date.split('-').reverse().slice(0, 2).join('/')}</td><td><span class="status st-${b.status}">${D.STATUS_LABEL[b.status]}</span></td><td class="num">${clp(b.totals ? b.totals.total : b.hours * b.ratePerHour)}</td><td class="num">${b.totals ? clp(b.totals.commission) : '—'}</td></tr>`).join('')}
      </tbody></table></div></section>`;
  }

  function comisiones(st) {
    const s = st.settings;
    const ex = (rate) => { const t = D.settle({ hours: 2, ratePerHour: 10000, realMinutes: 132, provider: { badges: rate === 'reduced' ? ['a', 'b', 'c'] : [] }, settings: s }); return t; };
    const n = ex('base'); const r = ex('reduced');
    return `<header class="adm-head"><div><h1>Comisiones</h1><p class="muted">Reglas que se aplican a las contrataciones que terminen desde ahora. Las ya pagadas no cambian.</p></div></header>
      <div class="adm-grid">
      <form class="panel form" id="settings-form" novalidate><h2>Tarifas de la plataforma</h2>
        <label class="fld">Comisión base (%)<input id="s-base" inputmode="decimal" value="${s.commissionRate * 100}"></label>
        <label class="fld">Comisión reducida (%)<input id="s-red" inputmode="decimal" value="${s.reducedCommissionRate * 100}"><span class="hint">Para quienes tienen las insignias requeridas.</span></label>
        <label class="fld">Insignias para la tarifa reducida<input id="s-badges" inputmode="numeric" value="${s.badgesForReduced}"></label>
        <label class="fld">Tolerancia de tiempo extra (min)<input id="s-grace" inputmode="numeric" value="${s.graceMinutes}"></label>
        <p class="err" id="s-err" hidden></p>${flash ? `<p class="ok-msg" id="s-ok">${esc(flash)}</p>` : ''}
        <button class="btn green">Guardar cambios</button></form>
      <section class="panel"><h2>Así se cobra</h2><p class="muted">Ejemplo: 2 horas a $10.000 que terminan con 12 minutos extra.</p>
        <dl class="calc"><div><dt>Horas</dt><dd>${clp(n.hoursValue)}</dd></div><div><dt>Extra (${n.extraBillable} min cobrables)</dt><dd>${clp(n.extraValue)}</dd></div><div class="tot"><dt>Total cliente</dt><dd>${clp(n.total)}</dd></div>
        <div><dt>Comisión base ${pct(n.commissionRate)}</dt><dd id="ex-base">${clp(n.commission)}</dd></div><div><dt>Comisión reducida ${pct(r.commissionRate)}</dt><dd id="ex-red">${clp(r.commission)}</dd></div></dl></section>
      </div>`;
  }

  const VIEWS = { resumen, moderacion, servicios, contrataciones, comisiones };
  const NAV = [['resumen', 'grid', 'Resumen'], ['moderacion', 'shield', 'Moderación'], ['servicios', 'list', 'Servicios'], ['contrataciones', 'handshake', 'Contrataciones'], ['comisiones', 'percent', 'Comisiones']];

  function render() {
    const st = S.state; const root = $('#admin');
    if (!st.adminSession) { root.innerHTML = gate(); return; }
    const pending = st.services.filter((s) => s.status === 'pending').length;
    root.innerHTML = `<div class="adm">
      <aside class="adm-side"><div class="adm-brand"><img src="img/haru-logo.webp" alt="Haru" width="96" height="26"><span>Admin</span></div>
        <nav class="adm-nav" aria-label="Secciones del panel">${NAV.map(([k, i, l]) => `<button class="${view === k ? 'on' : ''}" data-view="${k}" ${view === k ? 'aria-current="page"' : ''}>${ic(i)}<span>${l}</span>${k === 'moderacion' && pending ? `<i class="cnt" id="mod-count">${pending}</i>` : ''}</button>`).join('')}</nav>
        <div class="adm-foot"><button class="btn glass-btn sm block" data-adm="to-app">${ic('phone')}Ver la app</button><button class="btn link-btn sm" data-adm="reset">${ic('refresh')}Reiniciar demo</button><button class="btn link-btn sm" data-adm="logout">Salir del panel</button>
        <a class="sign light" href="https://ricorp.cl" target="_blank" rel="noopener"><span>desarrollada por</span><img src="/ricorp-logo.svg" alt="ricorp.cl" width="70" height="16"></a></div></aside>
      <main class="adm-main" id="adm-main">${VIEWS[view](st)}<p class="toast adm-toast" role="status" hidden></p></main></div>`;
  }

  let tT;
  function toast(m) { const t = $('#admin .toast'); if (!t) return; t.textContent = m; t.hidden = false; clearTimeout(tT); tT = setTimeout(() => { t.hidden = true; }, 3000); }

  const root = $('#admin');
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-view],[data-adm]'); if (!t) return; const st = S.state; const d = t.dataset;
    if (d.view) { view = d.view; rejecting = null; flash = ''; render(); return; }
    const a = d.adm;
    if (a === 'demo') { st.adminSession = true; S.save(); render(); return; }
    if (a === 'to-app') { S.setMode('app'); return; }
    if (a === 'logout') { st.adminSession = false; S.save(); render(); return; }
    if (a === 'reset') { S.reset(); S.state.adminSession = true; S.save(); view = 'resumen'; render(); toast('Demo reiniciado'); return; }
    const svc = d.id && S.service(d.id);
    if (a === 'approve') { svc.status = 'approved'; S.notify(svc.providerId, 'moderation', `¡Listo! «${svc.title}» ya está publicado en Haru.`); S.save(); render(); toast('Servicio aprobado y publicado'); return; }
    if (a === 'reject') { rejecting = d.id; render(); return; }
    if (a === 'cancel-reject') { rejecting = null; render(); return; }
    if (a === 'suspend') { svc.status = 'suspended'; S.save(); render(); toast('Servicio suspendido'); return; }
    if (a === 'restore') { svc.status = 'approved'; S.save(); render(); toast('Servicio reactivado'); return; }
  });
  root.addEventListener('submit', (e) => {
    e.preventDefault(); const st = S.state; const f = e.target;
    if (f.id === 'adm-login') {
      const em = $('#a-email').value.trim(); const pw = $('#a-pass').value; const err = $('#a-err');
      if (!em || !pw) { err.textContent = 'Ingresa tu correo y contraseña.'; err.hidden = false; return; }
      if (!/@haru\.cl$/i.test(em)) { err.textContent = 'Solo el equipo de Haru (@haru.cl) entra al panel.'; err.hidden = false; return; }
      st.adminSession = true; S.save(); render(); return;
    }
    if (f.id === 'reject-form') {
      const svc = S.service(rejecting); svc.status = 'rejected'; svc.rejectReason = $('#r-reason').value;
      S.notify(svc.providerId, 'moderation', `«${svc.title}» no fue aprobado: ${svc.rejectReason}. Puedes corregirlo y volver a publicarlo.`);
      rejecting = null; S.save(); render(); toast('Servicio rechazado'); return;
    }
    if (f.id === 'settings-form') {
      const num = (id) => Number(String($(id).value).replace(',', '.'));
      const base = num('#s-base'); const red = num('#s-red'); const badges = num('#s-badges'); const grace = num('#s-grace'); const err = $('#s-err');
      let msg = null;
      if (!(base >= 0 && base <= 40)) msg = 'La comisión base va de 0 % a 40 %.';
      else if (!(red >= 0 && red <= base)) msg = 'La comisión reducida no puede superar la base.';
      else if (!(Number.isInteger(badges) && badges >= 1 && badges <= 3)) msg = 'Las insignias requeridas van de 1 a 3.';
      else if (!(Number.isInteger(grace) && grace >= 0 && grace <= 30)) msg = 'La tolerancia va de 0 a 30 minutos.';
      if (msg) { err.textContent = msg; err.hidden = false; return; }
      Object.assign(st.settings, { commissionRate: base / 100, reducedCommissionRate: red / 100, badgesForReduced: badges, graceMinutes: grace });
      flash = 'Cambios guardados. Se aplican a los próximos servicios.'; S.save(); render(); return;
    }
  });

  window.HaruAdmin = { render };
})();
