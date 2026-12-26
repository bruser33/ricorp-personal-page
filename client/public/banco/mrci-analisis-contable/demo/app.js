(() => {
  'use strict';
  const KEY = 'mrci-analisis-v1';
  const CALC = window.MRCI_CALC, CH = window.MRCI_CHARTS, SEED = window.MRCI_SEED;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clp = CH.clp;
  const num = (s) => { const n = Number(String(s).replace(/\./g, '').replace(/\s|\$/g, '').replace(',', '.')); return String(s).trim() !== '' && Number.isFinite(n) ? n : NaN; };
  const fmtInt = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('es-CL') : '');
  const pct = (n, d = 1) => n.toLocaleString('es-CL', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' %';
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const neg = (n) => (n ? '−' + clp(n).replace('−', '') : '$0');
  const STATUS = { sent: 'Enviado', negotiation: 'En negociación', won: 'Ganado', lost: 'Perdido' };
  const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const dateCl = (iso) => new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' });
  const numStr = (n) => 'AN-' + String(n).padStart(4, '0');
  const photo = (p) => (p ? `img/${p}.webp` : 'icon.svg');

  // ---------- estado ----------
  function buildAnalysis(st, { sellerId, contactId, input, createdAt, status, num: n }) {
    const seller = st.sellers.find((s) => s.id === sellerId);
    const res = CALC.analyze({ ...input, contactId }, st.constants, st.risks, seller.rate);
    if (!res.ok) throw new Error('Análisis inválido');
    // RN-11: el análisis congela constantes, riesgo y % de comisión.
    return { id: numStr(n), num: n, sellerId, contactId, input, rate: seller.rate, constants: clone(st.constants), risks: clone(st.risks), result: res, status, createdAt };
  }
  function fresh() {
    const st = { constants: clone(SEED.constants), risks: clone(SEED.risks), businessTypes: clone(SEED.businessTypes), sellers: clone(SEED.sellers), contacts: clone(SEED.contacts), analyses: [], outbox: [], seq: 1, session: null };
    const now = new Date();
    SEED.history.forEach(([sellerId, contactId, employees, salary, riskLevel, biz, region, back, status], i) => {
      const day = back === 0 ? Math.max(1, Math.min(now.getDate() - 1, 3)) : Math.min(26, 4 + i * 2);
      const d = new Date(now.getFullYear(), now.getMonth() - back, day, 11, 30);
      st.analyses.push(buildAnalysis(st, { sellerId, contactId, input: { employees, salary, riskLevel, biz, region, sales: null, margin: null }, createdAt: d.toISOString(), status, num: st.seq++ }));
    });
    return st;
  }
  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch { st = fresh(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* modo privado */ } };
  const sellerById = (id) => st.sellers.find((s) => s.id === id);
  const contactById = (id) => st.contacts.find((c) => c.id === id);
  const me = () => (st.session && st.session.role === 'seller' ? sellerById(st.session.id) : null);

  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2800); }

  // ---------- pantallas ----------
  let reportBack = null;
  function show(id) { ['login', 'seller', 'admin', 'report'].forEach((s) => { $('#' + s).hidden = s !== id; }); window.scrollTo(0, 0); }
  function route() {
    if (!st.session) return show('login');
    if (st.session.role === 'admin') { show('admin'); renderAdmin(); } else { show('seller'); renderSeller(); }
  }

  // ---------- login ----------
  function login(email, pass) {
    const err = $('#login-err');
    const fail = (m) => { err.textContent = m; err.hidden = false; };
    if (!email || !pass) return fail('Ingresa tu correo y contraseña.');
    if (!/^\S+@\S+\.\S+$/.test(email)) return fail('El correo no es válido.');
    const em = email.toLowerCase();
    if (em === SEED.admin.email) { st.session = { role: 'admin' }; aSec = 'dash'; }
    else {
      const s = st.sellers.find((x) => x.email === em);
      if (!s) return fail('No encontramos una cuenta con ese correo.');
      if (!s.active) return fail('Tu cuenta de vendedor está desactivada. Habla con tu gerencia.');
      st.session = { role: 'seller', id: s.id }; sView = 'new'; picked = null;
    }
    err.hidden = true; save(); route();
  }
  $('#login-form').addEventListener('submit', (e) => { e.preventDefault(); login($('#email').value.trim(), $('#pass').value); });
  $('#demo-seller').addEventListener('click', () => { $('#email').value = SEED.sellers[0].email; $('#pass').value = 'demo2026'; $('#login-form').requestSubmit(); });
  $('#demo-admin').addEventListener('click', () => { $('#email').value = SEED.admin.email; $('#pass').value = 'demo2026'; $('#login-form').requestSubmit(); });
  const logout = () => { st.session = null; save(); $('#pass').value = ''; route(); };
  $('#s-logout').addEventListener('click', logout);
  $('#a-logout').addEventListener('click', logout);

  // ---------- vendedor ----------
  let sView = 'new';
  let picked = null;
  let risk = 3;
  function renderSeller() {
    const s = me();
    $('#s-avatar').src = photo(s.photo); $('#s-avatar').alt = s.name;
    const h = new Date().getHours();
    $('#s-hello-day').textContent = `${h < 12 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches'}, ${s.name.split(' ')[0]}`;
    if (!$('#f-biz').options.length) {
      $('#f-biz').innerHTML = st.businessTypes.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
      $('#f-region').innerHTML = SEED.regions.map((r) => `<option${r === 'Metropolitana' ? ' selected' : ''}>${esc(r)}</option>`).join('');
      $('#f-biz').value = 'alim'; risk = st.businessTypes.find((b) => b.id === 'alim').level;
    }
    renderRisk(); renderPicked(); renderLive();
    $$('.s-tab').forEach((t) => t.classList.toggle('on', t.dataset.view === sView));
    ['new', 'list', 'outbox'].forEach((v) => { $('#v-' + v).hidden = v !== sView; });
    if (sView === 'list') renderMyList();
    if (sView === 'outbox') renderOutbox();
    const n = st.outbox.filter((m) => m.sellerId === s.id).length;
    $('#outbox-count').hidden = !n; $('#outbox-count').textContent = n;
  }
  $$('.s-tab').forEach((t) => t.addEventListener('click', () => { sView = t.dataset.view; renderSeller(); window.scrollTo(0, 0); }));

  function renderRisk() {
    const sug = st.businessTypes.find((b) => b.id === $('#f-biz').value);
    $('#risk-hint').textContent = sug ? `· sugerido: nivel ${sug.level}` : '';
    $('#f-risk').innerHTML = st.risks.map((k) => `<button type="button" role="radio" aria-checked="${k.level === risk}" class="${k.level === risk ? 'on' : ''}" data-level="${k.level}"><b>${k.level}</b><small>${esc(k.name)}</small></button>`).join('');
  }
  $('#f-risk').addEventListener('click', (e) => { const b = e.target.closest('[data-level]'); if (!b) return; risk = Number(b.dataset.level); renderRisk(); renderLive(); });
  $('#f-biz').addEventListener('change', () => { const b = st.businessTypes.find((x) => x.id === $('#f-biz').value); risk = b.level; renderRisk(); renderLive(); });
  $('#f-results').addEventListener('change', () => { $('#results-fields').hidden = !$('#f-results').checked; renderLive(); });
  // Formato chileno mientras escribe (separador de miles).
  ['#f-sal', '#f-sales', '#f-emp'].forEach((sel) => $(sel).addEventListener('input', (e) => {
    const el = e.target; const n = num(el.value);
    if (Number.isFinite(n)) {
      const end = el.value.length - (el.selectionStart ?? el.value.length);
      el.value = fmtInt(n); const p = Math.max(0, el.value.length - end);
      try { el.setSelectionRange(p, p); } catch { /* inputmode */ }
    }
    renderLive();
  }));
  $('#f-margin').addEventListener('input', renderLive);

  function readInput() {
    const withRes = $('#f-results').checked;
    return {
      contactId: picked, employees: num($('#f-emp').value), salary: num($('#f-sal').value), riskLevel: risk,
      biz: $('#f-biz').value, region: $('#f-region').value,
      sales: withRes ? num($('#f-sales').value) : null, margin: withRes ? Number($('#f-margin').value.replace(',', '.')) : null,
    };
  }

  function renderLive() {
    const s = me(); if (!s) return;
    const res = CALC.analyze({ ...readInput(), contactId: 'preview' }, st.constants, st.risks, s.rate);
    if (!res.ok) {
      $('#live-saving').textContent = '—'; $('#live-annual').textContent = 'Completa los datos para estimar';
      $('#live-bars').innerHTML = ''; $('#live-facts').innerHTML = ''; return;
    }
    const c = res.comparison;
    $('#live-saving').textContent = clp(c.monthlySaving);
    $('#live').classList.toggle('neg', c.monthlySaving <= 0);
    $('#live-annual').textContent = `${clp(c.annualSaving)} al año`;
    CH.liveBars($('#live-bars'), c.totalNow - c.rows[0].now, c.totalMrci - c.rows[0].now);
    $('#live-facts').innerHTML = `
      <li><span>Costo empresa hoy</span><b>${clp(c.totalNow)}</b></li>
      <li><span>Riesgo de trabajo</span><b>nivel ${c.levelNow} → ${c.levelMrci}</b></li>
      <li><span>Líquido del trabajador</span><b>${clp(res.worker.net)} <em>sin cambios</em></b></li>
      <li class="gold"><span>Tu comisión (${pct(s.rate, 0)})</span><b>${clp(res.commission)}</b></li>`;
  }

  // Contactos
  function renderPicked() {
    const c = picked && contactById(picked);
    $('#cp-empty').hidden = !!c; $('#cp-full').hidden = !c;
    $('#pick-contact').classList.toggle('has', !!c);
    if (c) $('#cp-full').innerHTML = `<img src="${photo(c.photo)}" alt="" width="40" height="40"><span><b>${esc(c.name)}</b><small>${esc(c.role)} · ${esc(c.company)}</small></span>`;
  }
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  function renderContacts() {
    const q = norm($('#ct-q').value.trim());
    const list = st.contacts.filter((c) => !q || norm(c.name).includes(q) || norm(c.company).includes(q)).sort((a, b) => a.name.localeCompare(b.name));
    let last = '';
    $('#ct-list').innerHTML = list.length ? list.map((c) => {
      const L = c.name[0].toUpperCase(); const head = L !== last ? `<li class="ct-letter" aria-hidden="true">${L}</li>` : ''; last = L;
      return `${head}<li><button type="button" class="ct" data-id="${c.id}"><img src="${photo(c.photo)}" alt="" width="42" height="42"><span><b class="ct-name">${esc(c.name)}</b><small>${esc(c.role)} · ${esc(c.company)}</small></span><svg class="ic"><use href="#i-chev"/></svg></button></li>`;
    }).join('') : '<li class="ct-none">Sin resultados. Crea el contacto abajo.</li>';
  }
  $('#pick-contact').addEventListener('click', () => { $('#ct-q').value = ''; renderContacts(); $('#contact-dlg').showModal(); });
  $('#ct-q').addEventListener('input', renderContacts);
  $('#ct-list').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (!b) return; picked = b.dataset.id; $('#e-contact').hidden = true; $('#form-err').hidden = true; renderPicked(); $('#contact-dlg').close(); });
  $('#ct-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#ct-name').value.trim(), role = $('#ct-role').value.trim(), company = $('#ct-company').value.trim(), email = $('#ct-email').value.trim();
    const err = $('#ct-err');
    if (!name || !company) { err.textContent = 'Nombre y empresa son obligatorios.'; err.hidden = false; return; }
    if (!/^\S+@\S+\.\S+$/.test(email)) { err.textContent = 'Ingresa un correo válido: ahí llegará el informe.'; err.hidden = false; return; }
    const c = { id: 'c' + Date.now().toString(36), name, role: role || 'Contacto', company, email, photo: null };
    st.contacts.push(c); save(); picked = c.id; err.hidden = true; $('#ct-form').reset(); $('#ct-new').open = false;
    renderPicked(); $('#contact-dlg').close(); toast('Contacto guardado');
  });
  $$('dialog [data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  // Generar análisis
  let pending = null;
  $('#an-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const s = me(); const input = readInput();
    const res = CALC.analyze(input, st.constants, st.risks, s.rate);
    ['contact', 'emp', 'sal', 'sales'].forEach((k) => { $('#e-' + k).hidden = true; });
    $('#form-err').hidden = true;
    if (!res.ok) {
      const er = res.errors;
      if (er.contact) { $('#e-contact').textContent = er.contact; $('#e-contact').hidden = false; $('#form-err').textContent = er.contact; $('#form-err').hidden = false; }
      if (er.employees) { $('#e-emp').textContent = er.employees; $('#e-emp').hidden = false; }
      if (er.salary) { $('#e-sal').textContent = `${er.salary} (${clp(st.constants.ingresoMinimo)}).`; $('#e-sal').hidden = false; }
      if (er.sales || er.margin) { $('#e-sales').textContent = er.sales || er.margin; $('#e-sales').hidden = false; }
      return;
    }
    pending = input;
    const c = contactById(input.contactId);
    $('#cf-amount').textContent = clp(res.commission);
    $('#cf-detail').textContent = res.commission > 0
      ? `${pct(s.rate, 0)} del honorario mensual MRCI (${clp(res.comparison.mrciFee)})`
      : 'Con estos datos MRCI no genera ahorro: el informe lo dirá y no hay comisión.';
    $('#cf-sum').innerHTML = `<div><span>Ahorro mensual</span><b>${clp(res.comparison.monthlySaving)}</b></div><div><span>Ahorro anual</span><b>${clp(res.comparison.annualSaving)}</b></div>`;
    $('#cf-to').textContent = c.email;
    $('#confirm-dlg').showModal();
  });
  $('#cf-ok').addEventListener('click', () => {
    const s = me();
    const a = buildAnalysis(st, { sellerId: s.id, contactId: pending.contactId, input: pending, createdAt: new Date().toISOString(), status: 'sent', num: st.seq++ });
    st.analyses.push(a);
    const c = contactById(a.contactId);
    st.outbox.unshift({ analysisId: a.id, sellerId: s.id, to: c.email, toName: c.name, subject: `Comparativo exploratorio de nómina · ${c.company}`, at: a.createdAt });
    save(); $('#confirm-dlg').close();
    picked = null;
    openReport(a.id, () => { sView = 'list'; show('seller'); renderSeller(); }, `Informe ${a.id} enviado a ${c.email}`);
  });

  const statusPill = (s) => `<span class="pill ${s}">${STATUS[s]}</span>`;
  function renderMyList() {
    const s = me();
    const mine = st.analyses.filter((a) => a.sellerId === s.id).sort((a, b) => b.num - a.num);
    const alive = mine.filter((a) => a.status !== 'lost');
    $('#my-empty').hidden = !!mine.length;
    $('#my-count').textContent = mine.length;
    $('#my-saving').textContent = CH.short(alive.reduce((x, a) => x + a.result.comparison.annualSaving, 0));
    $('#my-comm').textContent = clp(alive.reduce((x, a) => x + a.result.commission, 0));
    $('#my-list').innerHTML = mine.map((a) => { const c = contactById(a.contactId); return `
      <li><button class="an" data-open="${a.id}">
        <img src="${photo(c.photo)}" alt="" width="44" height="44">
        <span class="an-main"><b>${esc(c.company)}</b><small><span class="mono">${a.id}</span> · ${new Date(a.createdAt).toLocaleDateString('es-CL')} · ${a.input.employees} emp.</small></span>
        <span class="an-side"><b>${CH.short(a.result.comparison.annualSaving)}<small>/año</small></b>${statusPill(a.status)}</span>
      </button></li>`; }).join('');
  }
  $('#my-list').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openReport(b.dataset.open, () => { show('seller'); renderSeller(); }); });
  function renderOutbox() {
    const s = me(); const mails = st.outbox.filter((m) => m.sellerId === s.id);
    $('#mail-empty').hidden = !!mails.length;
    $('#mail-list').innerHTML = mails.map((m) => `<li><button class="mail" data-open="${m.analysisId}"><span class="m-ic"><svg class="ic"><use href="#i-mail"/></svg></span><span class="m-main"><b>${esc(m.toName)}</b><span class="m-to">${esc(m.to)}</span><small>${esc(m.subject)}</small><em><svg class="ic"><use href="#i-doc"/></svg>${m.analysisId}.pdf</em></span><time>${new Date(m.at).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}</time></button></li>`).join('');
  }
  $('#mail-list').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openReport(b.dataset.open, () => { show('seller'); renderSeller(); }); });

  // ---------- informe ----------
  const TRI = `<svg class="tri" viewBox="0 0 800 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path d="M0 0h800v220H0z" fill="#0b1d22"/><path d="M380 0 560 200 720 0z" fill="#0f5e6b"/><path d="M560 200 720 0l80 120v100z" fill="#19a3b5" opacity=".85"/>
    <path d="M470 40 560 200 600 90z" fill="#19a3b5" opacity=".45"/><path d="M720 0h80v120z" fill="#123a41"/><path d="M640 220 800 140v80z" fill="#bfe8e0" opacity=".25"/>
    <path d="M0 196h800" stroke="#e9a23b" stroke-width="3"/></svg>`;
  function openReport(id, back, sentMsg) {
    const a = st.analyses.find((x) => x.id === id); if (!a) return;
    reportBack = back;
    show('report');
    renderReport(a);
    $('#r-sent').hidden = !sentMsg; if (sentMsg) $('#r-sent span').textContent = sentMsg;
  }
  function renderReport(a) {
    const c = contactById(a.contactId), s = sellerById(a.sellerId), r = a.result, cmp = r.comparison, k = a.constants;
    const biz = st.businessTypes.find((b) => b.id === a.input.biz);
    const cell = (v) => (v ? clp(v) : '—');
    const rowsHtml = cmp.rows.map((x) => `<tr data-key="${x.key}"><th>${esc(x.label)}</th><td data-v="${x.now}">${cell(x.now)}</td><td data-v="${x.mrci}">${cell(x.mrci)}</td><td data-v="${x.saving}" class="${x.saving > 0 ? 'pos' : x.saving < 0 ? 'neg' : ''}">${cell(x.saving)}</td></tr>`).join('');
    const noSaving = cmp.monthlySaving <= 0;
    const res = r.results;
    const resHtml = res ? `
      <section class="d-sec"><h4>Impacto en el estado de resultados <small>anual</small></h4>
      <div class="d-scroll"><table class="d-tbl res" id="res-table"><thead><tr><th>Concepto</th><th>Hoy</th><th>Con MRCI</th></tr></thead><tbody>
        <tr><th>Ventas</th><td>${clp(res.sales)}</td><td>${clp(res.sales)}</td></tr>
        <tr><th>Costo laboral</th><td>${neg(res.laborNow)}</td><td>${neg(res.laborMrci)}</td></tr>
        <tr><th>Otros costos y gastos</th><td>${neg(res.otherCosts)}</td><td>${neg(res.otherCosts)}</td></tr>
        <tr class="tot"><th>EBITDA</th><td data-v="${res.ebitda}">${clp(res.ebitda)}</td><td data-v="${res.ebitdaMrci}">${clp(res.ebitdaMrci)}</td></tr>
        <tr><th>Margen EBITDA</th><td>${pct(res.marginNow)}</td><td>${pct(res.marginMrci)}</td></tr>
        <tr><th>Costo laboral / ventas</th><td>${pct(res.laborShareNow)}</td><td>${pct(res.laborShareMrci)}</td></tr>
      </tbody></table></div></section>` : '';
    const seg = (key) => cmp.rows.find((x) => x.key === key);
    const legal = (col) => seg('sis')[col] + seg('unemp')[col] + seg('employer')[col];
    const f3 = (n) => n.toLocaleString('es-CL', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    $('#report-doc').innerHTML = `
      <header class="d-head">${TRI}
        <div class="d-brand"><svg class="logo" viewBox="0 0 96 96" aria-hidden="true"><path d="M14 70 34 26l14 30z" fill="#19a3b5"/><path d="M48 56 62 26l20 44z" fill="#0f8a9b"/><path d="M34 26h28L48 56z" fill="#bfe8e0"/></svg><span><b>MRCI</b><small>Administración de remuneraciones</small></span></div>
        <div class="d-title"><p>Comparativo exploratorio de nómina</p><h3>${esc(c.company)}</h3><span id="d-num">N.º ${a.id} · ${dateCl(a.createdAt)}</span></div>
      </header>
      <div class="d-body">
        <p class="d-to"><b>${esc(c.name)}</b><br>${esc(c.role)} · ${esc(c.company)}<br><span>Presente</span></p>
        <p class="d-letter">Reciba un cordial saludo. Por medio de la presente le hago llegar un modelo exploratorio y comparativo sobre el costo y la administración de la nómina de su empresa, con los beneficios que MRCI puede generar en ahorro. <b>El sueldo líquido de sus trabajadores no cambia:</b> el ahorro viene de la gestión.</p>
        <div class="d-hero ${noSaving ? 'none' : ''}">
          <div><span>Ahorro mensual</span><b id="d-monthly">${clp(cmp.monthlySaving)}</b></div>
          <div class="big"><span>Ahorro anual</span><b id="d-annual">${clp(cmp.annualSaving)}</b></div>
          <div><span>Factor de carga</span><b>${f3(r.load.now)} → ${f3(r.load.mrci)}</b></div>
        </div>
        ${noSaving ? '<p class="d-warn" id="d-nosaving">Con estos datos MRCI no genera ahorro para su empresa. Preferimos decírselo con claridad.</p>' : ''}
        <section class="d-sec"><h4>Comparativo de nómina mensual <small>${a.input.employees} empleados · remuneración promedio ${clp(a.input.salary)}</small></h4>
        <div class="d-scroll"><table class="d-tbl" id="cmp-table"><thead><tr><th>Concepto</th><th>Hoy</th><th>Con MRCI</th><th>Ahorro mensual</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot><tr class="tot"><th>Costo total mensual</th><td id="t-now">${clp(cmp.totalNow)}</td><td id="t-mrci">${clp(cmp.totalMrci)}</td><td id="t-save">${clp(cmp.monthlySaving)}</td></tr>
          <tr class="annual"><th>Ahorro anual</th><td></td><td></td><td id="t-annual">${clp(cmp.annualSaving)}</td></tr></tfoot></table></div></section>
        <section class="d-sec"><h4>Costo por sobre las remuneraciones <small>mensual</small></h4><div id="d-chart"></div></section>
        <section class="d-sec two-col">
          <div class="d-worker"><h4>Trabajador promedio</h4><ul id="worker">
            <li><span>Remuneración bruta</span><b>${clp(r.worker.salary)}</b></li>
            <li><span>AFP (${pct(k.afp, 2)})</span><b>${neg(r.worker.afp)}</b></li>
            <li><span>Salud (${pct(k.salud, 0)})</span><b>${neg(r.worker.health)}</b></li>
            <li><span>Seguro de cesantía (${pct(k.cesantiaTrabajador, 1)})</span><b>${neg(r.worker.unemployment)}</b></li>
            <li><span>Impuesto único</span><b>${neg(r.worker.tax)}</b></li>
            <li class="net"><span>Líquido hoy</span><b id="net-now">${clp(r.worker.net)}</b></li>
            <li class="net m"><span>Líquido con MRCI</span><b id="net-mrci">${clp(r.worker.net)}</b></li></ul></div>
          <div class="d-assume"><h4>Supuestos</h4><ul>
            <li>${esc(biz ? biz.name : '—')} · región ${esc(a.input.region || '—')}</li>
            <li>Riesgo Ley 16.744: nivel ${cmp.levelNow} → ${cmp.levelMrci} con plan de prevención</li>
            <li>UF ${clp(k.uf)} · UTM ${clp(k.utm)} · tope imponible ${k.topeUf.toLocaleString('es-CL')} UF</li>
            <li>Honorario MRCI ${clp(k.honorarioMrci)} por trabajador (mínimo ${clp(k.honorarioMinimo)})</li>
            <li>Franquicia SENCE: 1 % de la planilla imponible (mínimo 9 UTM al año)</li></ul></div>
        </section>
        ${resHtml}
        <p class="d-close">Para un estudio real necesitamos el desglose de empleados, sueldos, puestos y antigüedad; con eso MRCI le entregará una propuesta formal. Esperamos que esta presentación sea de su interés.</p>
        <div class="d-sign"><img src="${photo(s.photo)}" alt="" width="48" height="48"><p><b>${esc(s.name)}</b><br>Ejecutivo/a comercial MRCI · ${esc(s.branch)}<br>${esc(s.email)}</p></div>
      </div>
      <footer class="d-foot"><p>Informe de demostración: cifras referenciales, no constituye asesoría contable ni tributaria.</p><a href="https://ricorp.cl" target="_blank" rel="noopener"><img src="/ricorp-logo.svg" alt="ricorp.cl">desarrollada por ricorp.cl</a></footer>`;
    const col = CH.colors;
    CH.compareStack($('#d-chart'),
      [{ label: 'Aportes legales', value: legal('now'), color: col.teal }, { label: 'Mutual', value: seg('mutual').now, color: col.amber }, { label: 'Administración', value: seg('admin').now, color: col.violet }],
      [{ label: 'Aportes legales', value: legal('mrci'), color: col.teal }, { label: 'Mutual', value: seg('mutual').mrci, color: col.amber }, { label: 'Administración', value: seg('fee').mrci + seg('sence').mrci, color: col.violet }]);
  }
  $('#r-back').addEventListener('click', () => { if (reportBack) reportBack(); else route(); });
  $('#r-print').addEventListener('click', () => window.print());

  // ---------- admin ----------
  let aSec = 'dash';
  function renderAdmin() {
    $$('.nav').forEach((n) => n.classList.toggle('on', n.dataset.sec === aSec));
    ['dash', 'analyses', 'constants', 'risks', 'sellers'].forEach((s) => { $('#sec-' + s).hidden = s !== aSec; });
    $('#a-date').textContent = new Date().toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });
    ({ dash: renderDash, analyses: renderAnalyses, constants: renderConstants, risks: renderRisks, sellers: renderSellers })[aSec]();
  }
  $$('.nav').forEach((n) => n.addEventListener('click', () => { aSec = n.dataset.sec; renderAdmin(); window.scrollTo(0, 0); }));
  $('#a-reset').addEventListener('click', () => { st = fresh(); st.session = { role: 'admin' }; save(); aSec = 'dash'; renderAdmin(); toast('Demo reiniciado con los datos de ejemplo'); });

  const sameMonth = (iso, y, m) => { const d = new Date(iso); return d.getFullYear() === y && d.getMonth() === m; };
  function renderDash() {
    const all = st.analyses;
    const alive = all.filter((a) => a.status !== 'lost');
    const won = all.filter((a) => a.status === 'won'), lost = all.filter((a) => a.status === 'lost');
    const now = new Date();
    $('#k-count').textContent = all.length;
    $('#k-count-sub').textContent = `${all.filter((a) => sameMonth(a.createdAt, now.getFullYear(), now.getMonth())).length} este mes`;
    $('#k-saving').textContent = CH.short(alive.reduce((x, a) => x + a.result.comparison.annualSaving, 0));
    $('#k-close').textContent = won.length + lost.length ? pct((won.length / (won.length + lost.length)) * 100, 0) : '—';
    $('#k-close-sub').textContent = `${won.length} ganados · ${lost.length} perdidos`;
    $('#k-comm').textContent = clp(won.reduce((x, a) => x + a.result.commission, 0));
    const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
    CH.monthBars($('#ch-month'), months.map((mm, i) => ({
      label: MONTHS[mm.m], current: i === 5,
      value: alive.filter((a) => sameMonth(a.createdAt, mm.y, mm.m)).reduce((x, a) => x + a.result.comparison.annualSaving, 0),
      count: all.filter((a) => sameMonth(a.createdAt, mm.y, mm.m)).length,
    })));
    CH.hbars($('#ch-rank'), st.sellers.map((s) => {
      const w = won.filter((a) => a.sellerId === s.id);
      return { label: s.name, img: photo(s.photo), value: w.reduce((x, a) => x + a.result.comparison.annualSaving, 0), sub: `${w.length} ganado${w.length === 1 ? '' : 's'}` };
    }).sort((a, b) => b.value - a.value).slice(0, 5));
    const cnt = (k) => all.filter((a) => a.status === k).length;
    CH.funnel($('#ch-funnel'), [
      { label: 'Enviados', value: all.length, color: '#8fd0dc' },
      { label: 'En negociación', value: cnt('negotiation') + cnt('won'), color: '#2a9fb8' },
      { label: 'Ganados', value: cnt('won'), color: '#00657d' },
      { label: 'Perdidos', value: cnt('lost'), color: '#c4bfb3' },
    ]);
  }

  function renderAnalyses() {
    const q = norm($('#an-q').value.trim());
    const rows = st.analyses.slice().sort((a, b) => b.num - a.num).filter((a) => {
      if (!q) return true; const c = contactById(a.contactId), s = sellerById(a.sellerId);
      return norm(c.company).includes(q) || norm(s.name).includes(q);
    });
    $('#an-table tbody').innerHTML = rows.map((a) => { const c = contactById(a.contactId), s = sellerById(a.sellerId); return `
      <tr><td class="mono">${a.id}</td><td class="dt">${new Date(a.createdAt).toLocaleDateString('es-CL', { day: '2-digit', month: 'short' })}</td><td><b>${esc(c.company)}</b><small>${esc(c.name)}</small></td>
      <td><span class="who-cell"><img src="${photo(s.photo)}" alt="" width="24" height="24">${esc(s.name)}</span></td><td class="num">${a.input.employees}</td>
      <td class="num">${clp(a.result.comparison.annualSaving)}</td><td class="num">${clp(a.result.commission)}</td>
      <td><select class="st-sel ${a.status}" data-id="${a.id}" aria-label="Estado de ${a.id}">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${k === a.status ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
      <td><button class="btn ghost sm" data-open="${a.id}">Ver informe</button></td></tr>`; }).join('');
  }
  $('#an-q').addEventListener('input', renderAnalyses);
  $('#an-table').addEventListener('change', (e) => {
    const sel = e.target.closest('.st-sel'); if (!sel) return;
    const a = st.analyses.find((x) => x.id === sel.dataset.id); a.status = sel.value; save();
    sel.className = 'st-sel ' + a.status;
    toast(a.status === 'won' ? `${a.id} ganado: comisión de ${clp(a.result.commission)} por pagar` : `${a.id}: ${STATUS[a.status]}`);
  });
  $('#an-table').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openReport(b.dataset.open, () => { show('admin'); renderAdmin(); }); });

  // Constantes: [clave, etiqueta, unidad, min, max, grupo]
  const CONST_FIELDS = [
    ['uf', 'Unidad de fomento (UF)', '$', 30000, 60000, 'Indicadores'], ['utm', 'Unidad tributaria mensual (UTM)', '$', 50000, 100000, 'Indicadores'],
    ['ingresoMinimo', 'Ingreso mínimo mensual', '$', 400000, 800000, 'Indicadores'], ['topeUf', 'Tope imponible', 'UF', 60, 120, 'Indicadores'],
    ['sis', 'SIS (empleador)', '%', 0, 5, 'Aportes del empleador'], ['cesantiaEmpleador', 'Seguro de cesantía empleador', '%', 0, 5, 'Aportes del empleador'],
    ['mutualBasica', 'Mutual: cotización básica', '%', 0, 3, 'Aportes del empleador'], ['cotizacionEmpleador', 'Cotización empleador (reforma)', '%', 0, 10, 'Aportes del empleador'],
    ['afp', 'AFP promedio (10 % + comisión)', '%', 10, 13, 'Descuentos del trabajador'], ['salud', 'Salud', '%', 7, 12, 'Descuentos del trabajador'],
    ['cesantiaTrabajador', 'Seguro de cesantía trabajador', '%', 0, 3, 'Descuentos del trabajador'],
    ['costoInterno', 'Costo interno por trabajador', '$', 0, 200000, 'Modelo comercial'], ['honorarioMrci', 'Honorario MRCI por trabajador', '$', 1000, 200000, 'Modelo comercial'],
    ['honorarioMinimo', 'Honorario mínimo mensual', '$', 0, 2000000, 'Modelo comercial'],
  ];
  function renderConstants() {
    const groups = [...new Set(CONST_FIELDS.map((f) => f[5]))];
    $('#const-form').innerHTML = groups.map((g) => `<fieldset class="card pad cgrp"><legend>${g}</legend>${CONST_FIELDS.filter((f) => f[5] === g).map(([k, l, u]) => `
      <label class="fld"><span>${l}</span><span class="money-in ${u === '$' ? '' : 'suf'}">${u === '$' ? '<i>$</i>' : ''}<input id="k-${k}" data-k="${k}" inputmode="decimal" value="${u === '$' ? fmtInt(st.constants[k]) : String(st.constants[k]).replace('.', ',')}">${u !== '$' ? `<i>${u}</i>` : ''}</span><small class="field-err" hidden></small></label>`).join('')}</fieldset>`).join('')
      + '<div class="const-actions"><button class="btn primary" id="const-save">Guardar constantes</button></div>';
  }
  $('#const-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const next = { ...st.constants }; let bad = 0;
    CONST_FIELDS.forEach(([k, , u, min, max]) => {
      const el = $('#k-' + k); const v = u === '$' ? num(el.value) : Number(el.value.replace(/\./g, '').replace(',', '.'));
      const er = el.closest('.fld').querySelector('.field-err');
      if (!Number.isFinite(v) || v < min || v > max) { er.textContent = `Entre ${fmtInt(min)} y ${fmtInt(max)}`; er.hidden = false; bad++; }
      else { er.hidden = true; next[k] = v; }
    });
    if (bad) return toast('Revisa los valores marcados');
    st.constants = next; save(); toast('Constantes guardadas. Aplican a los análisis nuevos.');
  });

  function renderRisks() {
    $('#risk-rows').innerHTML = st.risks.map((k) => `<label class="rk"><b>${k.level}</b><span>${esc(k.name)}</span><span class="money-in suf"><input id="rk-${k.level}" inputmode="decimal" value="${String(k.rate).replace('.', ',')}" aria-label="Cotización adicional nivel ${k.level}"><i>%</i></span></label>`).join('');
    $('#biz-rows').innerHTML = st.businessTypes.map((b) => `<label class="rk"><span>${esc(b.name)}</span><select id="bz-${b.id}">${st.risks.map((k) => `<option value="${k.level}"${k.level === b.level ? ' selected' : ''}>Nivel ${k.level} · ${esc(k.name)}</option>`).join('')}</select></label>`).join('');
  }
  $('#risk-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const rates = st.risks.map((k) => Number($('#rk-' + k.level).value.replace(',', '.')));
    if (rates.some((r) => !Number.isFinite(r) || r < 0 || r > 6.8)) return toast('La cotización adicional va de 0 % a 6,8 %');
    if (rates.some((r, i) => i && r < rates[i - 1])) return toast('Cada nivel debe cotizar igual o más que el anterior');
    st.risks.forEach((k, i) => { k.rate = rates[i]; }); save(); toast('Niveles de riesgo guardados');
  });
  $('#biz-form').addEventListener('submit', (e) => {
    e.preventDefault(); st.businessTypes.forEach((b) => { b.level = Number($('#bz-' + b.id).value); }); save(); toast('Tipos de negocio guardados');
  });

  function renderSellers() {
    $('#sellers').innerHTML = st.sellers.map((s) => {
      const mine = st.analyses.filter((a) => a.sellerId === s.id);
      const due = mine.filter((a) => a.status === 'won').reduce((x, a) => x + a.result.commission, 0);
      return `<li class="card seller-card ${s.active ? '' : 'off'}" data-id="${s.id}">
        <img src="${photo(s.photo)}" alt="" width="56" height="56">
        <div class="sc-main"><b>${esc(s.name)}</b><small>${esc(s.email)}</small><small>${esc(s.branch)}${s.phone ? ' · ' + esc(s.phone) : ''}</small></div>
        <div class="sc-stats"><span><b>${mine.length}</b>análisis</span><span><b>${clp(due)}</b>por pagar</span></div>
        <div class="sc-ctl"><label class="sc-rate"><span>Comisión</span><span class="money-in suf"><input data-rate="${s.id}" inputmode="decimal" value="${String(s.rate).replace('.', ',')}" aria-label="Comisión de ${esc(s.name)}"><i>%</i></span></label>
        <label class="switch"><input type="checkbox" data-active="${s.id}" ${s.active ? 'checked' : ''} aria-label="Activo ${esc(s.name)}"><span></span>${s.active ? 'Activo' : 'Inactivo'}</label></div>
      </li>`;
    }).join('');
  }
  $('#sellers').addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.active) { const s = sellerById(t.dataset.active); s.active = t.checked; save(); renderSellers(); toast(`${s.name} ${s.active ? 'activado' : 'desactivado'}`); }
    if (t.dataset.rate) {
      const s = sellerById(t.dataset.rate); const v = Number(t.value.replace(',', '.'));
      if (!Number.isFinite(v) || v < 0 || v > 50) { t.value = String(s.rate).replace('.', ','); return toast('La comisión va de 0 % a 50 %'); }
      s.rate = v; save(); toast(`Comisión de ${s.name}: ${pct(v, 0)} para análisis nuevos`);
    }
  });
  $('#new-seller').addEventListener('click', () => { $('#seller-form').reset(); $('#sd-err').hidden = true; $('#seller-dlg').showModal(); });
  $('#seller-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#sd-name').value.trim(), email = $('#sd-email').value.trim().toLowerCase(), branch = $('#sd-branch').value.trim(), rate = Number($('#sd-rate').value.replace(',', '.'));
    const err = $('#sd-err'); const fail = (m) => { err.textContent = m; err.hidden = false; };
    if (!name) return fail('Ingresa el nombre.');
    if (!/^\S+@\S+\.\S+$/.test(email)) return fail('Correo no válido.');
    if (st.sellers.some((s) => s.email === email) || email === SEED.admin.email) return fail('Ya existe una cuenta con ese correo.');
    if (!Number.isFinite(rate) || rate < 0 || rate > 50) return fail('La comisión va de 0 % a 50 %.');
    st.sellers.push({ id: 's' + Date.now().toString(36), name, email, phone: '', branch: branch || 'Santiago Centro', rate, active: true, photo: null });
    save(); $('#seller-dlg').close(); renderSellers(); toast('Vendedor creado');
  });

  route();
})();
