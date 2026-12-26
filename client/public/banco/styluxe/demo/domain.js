/* Styluxe · reglas de negocio puras (espejo de packages/domain del repo MERN). Sin DOM. */
(function (root) {
  'use strict';

  const COMMISSION_RATE = 0.10;          // RN-02
  const TRAVEL_BASE = 2000;              // RN-03: hasta 3 km
  const TRAVEL_BASE_KM = 3;
  const TRAVEL_PER_KM = 500;
  const TRAVEL_CAP = 6000;
  const OPEN = 10 * 60;                  // RN-06: 10:00
  const CLOSE = 20 * 60;                 //        20:00
  const STEP = 30;
  const MIN_NOTICE = 120;                // 2 h de anticipación el mismo día
  const CANCEL_LIMIT = 120;              // RN-07: cancelar hasta 2 h antes
  const PRICE_MIN = 5000, PRICE_MAX = 300000, PRICE_STEP = 500; // RN-09
  const ACTIVE = ['pending', 'confirmed'];

  const TRANSITIONS = {
    pending: ['confirmed', 'rejected', 'cancelled'],
    confirmed: ['done', 'cancelled'],
    done: [], rejected: [], cancelled: [],
  };

  const commission = (price) => Math.round(price * COMMISSION_RATE);

  function travelFee(km, mode) {
    if (mode !== 'home') return 0;
    const extra = Math.max(0, Math.ceil(km - TRAVEL_BASE_KM));
    return Math.min(TRAVEL_CAP, TRAVEL_BASE + extra * TRAVEL_PER_KM);
  }

  function quote(price, km, mode) {
    const travel = travelFee(km, mode);
    const fee = commission(price);
    return { price, travel, total: price + travel, commission: fee, proNet: price - fee + travel };
  }

  function validatePrice(price) {
    if (!Number.isInteger(price)) return 'La tarifa debe ser un número entero.';
    if (price < PRICE_MIN || price > PRICE_MAX) return 'La tarifa debe estar entre $5.000 y $300.000.';
    if (price % PRICE_STEP !== 0) return 'La tarifa debe ser múltiplo de $500.';
    return null;
  }

  const canHome = (pro) => !!pro.homeService && pro.km <= pro.radius;   // RN-04
  const canStudio = (pro) => !!pro.studio;
  const isListed = (pro) => pro.status === 'approved';                  // RN-05

  // ---------- fechas (YYYY-MM-DD en hora local) ----------
  const pad = (n) => String(n).padStart(2, '0');
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const weekday = (s) => parseDate(s).getDay();
  const minutesOf = (d) => d.getHours() * 60 + d.getMinutes();
  const hhmm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const startOf = (b) => { const d = parseDate(b.date); d.setMinutes(b.start); return d; };

  const overlaps = (aStart, aDur, bStart, bDur) => aStart < bStart + bDur && bStart < aStart + aDur;
  const isActive = (b) => ACTIVE.includes(b.status);

  /** Bloques libres de un profesional para un día y una duración (RN-06). */
  function freeSlots(pro, date, duration, bookings, now) {
    const today = isoDate(now);
    if (date < today) return [];
    if (!pro.workdays.includes(weekday(date))) return [];
    const taken = bookings.filter((b) => b.proId === pro.id && b.date === date && isActive(b));
    const out = [];
    for (let t = OPEN; t + duration <= CLOSE; t += STEP) {
      if (date === today && t < minutesOf(now) + MIN_NOTICE) continue;
      if (taken.some((b) => overlaps(t, duration, b.start, b.duration))) continue;
      out.push(t);
    }
    return out;
  }

  const dayAvailable = (pro, date, duration, bookings, now) => freeSlots(pro, date, duration, bookings, now).length > 0;

  const canTransition = (from, to) => (TRANSITIONS[from] || []).includes(to);

  function canCancel(b, now) {
    if (!isActive(b)) return false;
    return (startOf(b) - now) / 60000 > CANCEL_LIMIT;
  }

  const canRate = (b) => b.status === 'done' && !b.review;

  function rating(reviews) {
    if (!reviews.length) return 0;
    return Math.round((reviews.reduce((s, r) => s + r.stars, 0) / reviews.length) * 10) / 10;
  }
  const satisfied = (reviews) => reviews.filter((r) => r.stars >= 4).length;

  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  /** Búsqueda del cliente (CU-04): solo aprobados con servicio activo en la categoría. */
  function searchPros(pros, { cat = null, q = '', sort = 'near' } = {}) {
    const nq = norm(q.trim());
    const list = pros.filter((p) => isListed(p)
      && p.services.some((s) => s.active && (!cat || s.cat === cat))
      && (!nq || norm(`${p.name} ${p.last}`).includes(nq) || norm(p.id).includes(nq)));
    const by = sort === 'rating'
      ? (a, b) => rating(b.reviews) - rating(a.reviews) || a.km - b.km
      : (a, b) => a.km - b.km;
    return list.sort(by);
  }

  const fromPrice = (pro, cat) => {
    const prices = pro.services.filter((s) => s.active && (!cat || s.cat === cat)).map((s) => s.price);
    return prices.length ? Math.min(...prices) : 0;
  };

  root.STX = {
    COMMISSION_RATE, OPEN, CLOSE, STEP, ACTIVE,
    commission, travelFee, quote, validatePrice, canHome, canStudio, isListed,
    isoDate, parseDate, weekday, hhmm, startOf, overlaps, isActive,
    freeSlots, dayAvailable, canTransition, canCancel, canRate, rating, satisfied, searchPros, fromPrice, norm,
  };
})(typeof window !== 'undefined' ? window : globalThis);
