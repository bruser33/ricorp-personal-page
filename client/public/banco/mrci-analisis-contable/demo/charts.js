// Gráficos SVG propios (sin librerías ni CDN). Paleta validada con validate_palette.js:
// #008ba8 (teal), #e8901a (ámbar), #6b5bd2 (violeta) — con etiquetas directas por el contraste del ámbar.
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clp = (n) => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('es-CL');
  const short = (n) => {
    const a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' MM';
    if (a >= 1e6) return '$' + (n / 1e6).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3).toLocaleString('es-CL') + ' mil';
    return clp(n);
  };
  const C = { teal: '#008ba8', amber: '#e8901a', violet: '#6b5bd2', grid: '#e6e2d9', ink: '#3d4b4f', soft: '#7c8a8d' };

  // Barra vertical con extremo superior redondeado (4px) anclada a la base.
  function bar(x, y, w, h, r, fill, title) {
    if (h <= 0) return '';
    const rr = Math.min(r, h, w / 2);
    return `<path d="M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z" fill="${fill}"><title>${esc(title)}</title></path>`;
  }

  // Ahorro por mes: una serie, sin leyenda; etiqueta de valor arriba y conteo bajo el mes.
  function monthBars(el, data) {
    const W = Math.max(320, Math.round(el.clientWidth || 640)), H = 240, L = 8, B = 46, T = 26;
    const max = Math.max(1, ...data.map((d) => d.value));
    const slot = (W - L * 2) / data.length, bw = Math.min(54, slot * 0.56);
    let s = '';
    [0.5, 1].forEach((f) => { const y = T + (H - T - B) * (1 - f); s += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="${C.grid}" stroke-dasharray="3 4"/>`; });
    s += `<line x1="0" x2="${W}" y1="${H - B}" y2="${H - B}" stroke="#cfcabe"/>`;
    data.forEach((d, i) => {
      const h = (H - T - B) * (d.value / max), x = L + slot * i + (slot - bw) / 2, y = H - B - h;
      s += bar(x, y, bw, h, 4, d.current ? C.amber : C.teal, `${d.label}: ${clp(d.value)} (${d.count} análisis)`);
      if (d.value) s += `<text x="${x + bw / 2}" y="${y - 8}" text-anchor="middle" class="v">${short(d.value)}</text>`;
      s += `<text x="${x + bw / 2}" y="${H - B + 18}" text-anchor="middle" class="t">${esc(d.label)}</text>`;
      s += `<text x="${x + bw / 2}" y="${H - B + 34}" text-anchor="middle" class="c">${d.count} ${d.count === 1 ? 'análisis' : 'análisis'}</text>`;
    });
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="svgc" role="img" aria-label="Ahorro anual propuesto por mes">${s}</svg>`;
  }

  // Barras horizontales (ranking). Etiqueta con nombre y valor en tinta de texto.
  function hbars(el, data, color) {
    const max = Math.max(1, ...data.map((d) => d.value));
    el.innerHTML = `<ul class="hb">${data.map((d) => `
      <li title="${esc(d.label)}: ${clp(d.value)}"><span class="hb-l">${d.img ? `<img src="${d.img}" alt="" width="26" height="26">` : ''}${esc(d.label)}</span>
        <span class="hb-track"><i style="width:${Math.max(1.5, (d.value / max) * 100)}%;background:${color || C.teal}"></i></span>
        <b>${short(d.value)}</b><small>${esc(d.sub || '')}</small></li>`).join('')}</ul>`;
  }

  // Embudo: barras de ancho proporcional por etapa ordinal (rampa teal) + perdidos en gris.
  function funnel(el, stages) {
    const max = Math.max(1, ...stages.map((s) => s.value));
    el.innerHTML = `<ol class="fn">${stages.map((s) => `
      <li title="${esc(s.label)}: ${s.value}"><span class="fn-l">${esc(s.label)}</span><span class="fn-track"><i style="width:${Math.max(4, (s.value / max) * 100)}%;background:${s.color}"></i></span><b>${s.value}</b></li>`).join('')}</ol>`;
  }

  // Composición del costo sobre la remuneración: HOY vs CON MRCI, barras apiladas horizontales con hueco de 2px.
  function compareStack(el, segsNow, segsMrci) {
    const W = Math.max(320, Math.round(el.clientWidth || 640)), rowH = 34, gap = 2, L = W < 500 ? 72 : 92, R = 4;
    const totalNow = segsNow.reduce((a, s) => a + Math.max(0, s.value), 0);
    const totalMrci = segsMrci.reduce((a, s) => a + Math.max(0, s.value), 0);
    const max = Math.max(totalNow, totalMrci);
    const scale = (W - L - R) / max;
    const row = (segs, y, label, total) => {
      let x = L, s = `<text x="0" y="${y + rowH / 2 + 5}" class="t b">${label}</text>`;
      segs.forEach((g) => {
        if (g.value <= 0) return;
        const w = Math.max(0, g.value * scale - gap);
        s += `<rect x="${x}" y="${y}" width="${w}" height="${rowH}" rx="4" fill="${g.color}"><title>${esc(g.label)}: ${clp(g.value)}</title></rect>`;
        if (w > 70) s += `<text x="${x + w / 2}" y="${y + rowH / 2 + 4}" text-anchor="middle" class="in">${short(g.value)}</text>`;
        x += g.value * scale;
      });
      s += `<text x="${x + 6}" y="${y + rowH / 2 + 5}" class="v" text-anchor="start">${''}</text>`;
      return s + `<text x="${W - R}" y="${y - 6}" text-anchor="end" class="c">Total ${clp(total)}</text>`;
    };
    const legend = segsNow.map((g) => `<span><i style="background:${g.color}"></i>${esc(g.label)}</span>`).join('');
    el.innerHTML = `<svg viewBox="0 0 ${W} 120" class="svgc" role="img" aria-label="Composición del costo sobre la remuneración">${row(segsNow, 18, 'Hoy', totalNow)}${row(segsMrci, 78, 'Con MRCI', totalMrci)}</svg><p class="legend">${legend}</p>`;
  }

  // Barras mini de la estimación en vivo (dos barras: hoy / con MRCI, costo sobre remuneración).
  function liveBars(el, now, mrci) {
    const max = Math.max(now, mrci, 1);
    el.innerHTML = `
      <div class="lb"><span>Hoy</span><span class="lb-t"><i style="width:${(now / max) * 100}%"></i></span><b>${short(now)}</b></div>
      <div class="lb m"><span>Con MRCI</span><span class="lb-t"><i style="width:${(mrci / max) * 100}%"></i></span><b>${short(mrci)}</b></div>`;
  }

  window.MRCI_CHARTS = { monthBars, hbars, funnel, compareStack, liveBars, colors: C, clp, short };
  void NS;
})();
