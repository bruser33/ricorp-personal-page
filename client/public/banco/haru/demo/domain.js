/* Haru · reglas de negocio puras del demo (espejo de packages/domain del repo MERN).
   Sin DOM ni localStorage: todo entra por parámetro y sale como valor. */
(function (root) {
  'use strict';

  const DEFAULT_SETTINGS = {
    commissionRate: 0.2, // RN-07: Haru retiene el 20 % del total
    reducedCommissionRate: 0.15, // RN-08: 15 % para quien tiene 3+ insignias
    badgesForReduced: 3,
    graceMinutes: 5, // RN-06: tolerancia antes de cobrar tiempo extra
    extraBlockMinutes: 15, // RN-06: el extra se cobra en bloques de 15 min
    minNegotiationRatio: 0.5, // RN-04: no se puede ofrecer menos de la mitad
    maxHours: 12,
  };

  const CATEGORIES = [
    { id: 'hogar', label: 'Hogar' },
    { id: 'salud', label: 'Salud' },
    { id: 'educacion', label: 'Educación' },
    { id: 'belleza', label: 'Belleza' },
  ];

  const BADGES = [
    { id: 'puntual', label: 'Puntual' },
    { id: 'amable', label: 'Amable' },
    { id: 'experto', label: 'Experto' },
  ];

  const round = (n) => Math.round(n);
  const clp = (n) => '$' + round(n).toLocaleString('es-CL');

  // RN-02: distancia real entre dos puntos (Haversine, km)
  function distanceKm(a, b) {
    const R = 6371;
    const rad = (d) => (d * Math.PI) / 180;
    const dLat = rad(b.lat - a.lat);
    const dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  /** RN-01 + RN-02: solo servicios aprobados, de otra persona y dentro del radio de atención del prestador. */
  function browseServices(services, users, me, opts = {}) {
    const { category = 'todas', query = '', sort = 'distance' } = opts;
    const q = norm(query);
    const list = services
      .filter((s) => s.status === 'approved' && s.providerId !== me.id)
      .map((s) => {
        const p = users.find((u) => u.id === s.providerId);
        return { ...s, provider: p, distance: distanceKm(me, p) };
      })
      .filter((s) => s.distance <= s.radiusKm)
      .filter((s) => category === 'todas' || s.category === category)
      .filter((s) => !q || norm(s.title).includes(q) || norm(s.provider.name).includes(q) || norm(s.description).includes(q));
    const by = sort === 'rating' ? (a, b) => b.rating - a.rating || a.distance - b.distance : (a, b) => a.distance - b.distance;
    return list.sort(by);
  }

  /** RN-03: la reserva cae dentro de los días y horas que publicó el prestador. */
  function isWithinAvailability(service, dateISO, startHour, hours) {
    const day = new Date(dateISO + 'T12:00:00').getDay() || 7; // 1 = lunes … 7 = domingo
    const a = service.availability;
    return a.days.includes(day) && startHour >= a.from && startHour + hours <= a.to;
  }

  /** RN-04: valida una propuesta de negociación. Devuelve un mensaje de error o null. */
  function validateOffer({ originalRate, proposedRate, hours }, settings = DEFAULT_SETTINGS) {
    if (!Number.isInteger(hours) || hours < 1 || hours > settings.maxHours) return `Las horas deben estar entre 1 y ${settings.maxHours}.`;
    const min = Math.ceil((originalRate * settings.minNegotiationRatio) / 100) * 100;
    if (!(proposedRate >= min)) return `El valor mínimo que puedes ofrecer es ${clp(min)} por hora.`;
    return null;
  }

  /** Respuesta simulada del prestador en el demo: acepta desde el 80 %, si no, contraoferta al punto medio. */
  function simulatedProviderReply(originalRate, proposedRate) {
    if (proposedRate >= originalRate * 0.8) return { action: 'accept', rate: proposedRate };
    return { action: 'counter', rate: Math.round((originalRate + proposedRate) / 2 / 500) * 500 };
  }

  /** RN-06: tiempo extra con tolerancia y bloques. */
  function extraCharge(plannedMinutes, realMinutes, ratePerHour, settings = DEFAULT_SETTINGS) {
    const extraMinutes = Math.max(0, realMinutes - plannedMinutes);
    if (extraMinutes <= settings.graceMinutes) return { extraMinutes, billableMinutes: 0, value: 0 };
    const billableMinutes = Math.ceil(extraMinutes / settings.extraBlockMinutes) * settings.extraBlockMinutes;
    return { extraMinutes, billableMinutes, value: round((ratePerHour * billableMinutes) / 60) };
  }

  /** RN-07 / RN-08: comisión de la plataforma según insignias del prestador. */
  function commissionRateFor(provider, settings = DEFAULT_SETTINGS) {
    return (provider.badges || []).length >= settings.badgesForReduced ? settings.reducedCommissionRate : settings.commissionRate;
  }

  /** Liquidación al terminar: total que paga el cliente, comisión y neto del prestador. */
  function settle({ hours, ratePerHour, realMinutes, provider, settings = DEFAULT_SETTINGS }) {
    const hoursValue = hours * ratePerHour;
    const extra = extraCharge(hours * 60, realMinutes, ratePerHour, settings);
    const total = hoursValue + extra.value;
    const commissionRate = commissionRateFor(provider, settings);
    const commission = round(total * commissionRate);
    return { hoursValue, extraMinutes: extra.extraMinutes, extraBillable: extra.billableMinutes, extraValue: extra.value, total, commissionRate, commission, providerNet: total - commission };
  }

  // RN-05: máquina de estados de una contratación
  const TRANSITIONS = {
    requested: { accept: 'accepted', counter: 'countered', reject: 'rejected', cancel: 'cancelled' },
    countered: { accept: 'accepted', reject: 'rejected', cancel: 'cancelled' },
    accepted: { start: 'in_progress', cancel: 'cancelled' },
    in_progress: { finish: 'finished' },
    finished: { pay: 'paid' },
  };
  const STATUS_LABEL = {
    requested: 'Esperando respuesta', countered: 'Contraoferta', accepted: 'Confirmado', in_progress: 'En curso',
    finished: 'Por pagar', paid: 'Finalizado', rejected: 'Rechazado', cancelled: 'Cancelado',
  };
  function nextStatus(status, action) {
    const to = (TRANSITIONS[status] || {})[action];
    if (!to) throw new Error(`No se puede "${action}" un servicio en estado ${STATUS_LABEL[status] || status}.`);
    return to;
  }

  // RN-09: medios de pago como estrategias (mismo contrato: available + label)
  const PAYMENT_METHODS = {
    transfer: { id: 'transfer', label: 'Transferencia', available: (s) => !!s.acceptsTransfer },
    cash: { id: 'cash', label: 'Efectivo', available: (s) => !!s.acceptsCash },
  };
  function availablePayments(service) {
    return Object.values(PAYMENT_METHODS).filter((m) => m.available(service));
  }

  /** RN-10: calificación obligatoria 1–5; la insignia es opcional y de la lista. */
  function validateReview({ stars, badge }) {
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) return 'Califica el servicio con 1 a 5 estrellas.';
    if (badge && !BADGES.some((b) => b.id === badge)) return 'Insignia no válida.';
    return null;
  }
  function applyRating(entity, stars) {
    const count = (entity.ratingCount || 0) + 1;
    return { rating: Math.round((((entity.rating || 0) * (count - 1) + stars) / count) * 10) / 10, ratingCount: count };
  }

  /** RN-11: validación del formulario «Crear servicio». */
  function validateService(s) {
    const e = {};
    if (!s.title || s.title.trim().length < 4) e.title = 'Ponle un nombre de al menos 4 letras.';
    if (!CATEGORIES.some((c) => c.id === s.category)) e.category = 'Elige una categoría.';
    if (!s.description || s.description.trim().length < 20) e.description = 'Cuéntalo en al menos 20 caracteres.';
    if (!(s.ratePerHour >= 2000 && s.ratePerHour <= 200000)) e.ratePerHour = 'El precio por hora va de $2.000 a $200.000.';
    if (!(s.radiusKm >= 1 && s.radiusKm <= 50)) e.radiusKm = 'El radio va de 1 a 50 km.';
    if (!s.availability || !s.availability.days.length) e.days = 'Elige al menos un día.';
    else if (!(s.availability.to > s.availability.from)) e.hours = 'La hora de término debe ser posterior al inicio.';
    if (!s.acceptsCash && !s.acceptsTransfer) e.payment = 'Acepta al menos un medio de pago.';
    if (s.acceptsTransfer && !(s.bank && s.bank.trim())) e.bank = 'Indica tu banco y cuenta para recibir transferencias.';
    return e;
  }

  /** Reporte del panel: solo cuenta contrataciones pagadas. */
  function report(bookings, services) {
    const paid = bookings.filter((b) => b.status === 'paid');
    const gmv = paid.reduce((a, b) => a + b.totals.total, 0);
    const commission = paid.reduce((a, b) => a + b.totals.commission, 0);
    const byCategory = CATEGORIES.map((c) => {
      const items = paid.filter((b) => (services.find((s) => s.id === b.serviceId) || {}).category === c.id);
      return { ...c, count: items.length, total: items.reduce((a, b) => a + b.totals.total, 0) };
    });
    return { count: paid.length, gmv, commission, avg: paid.length ? round(gmv / paid.length) : 0, byCategory };
  }

  root.HaruDomain = {
    DEFAULT_SETTINGS, CATEGORIES, BADGES, STATUS_LABEL, PAYMENT_METHODS, clp, distanceKm, browseServices, isWithinAvailability,
    validateOffer, simulatedProviderReply, extraCharge, commissionRateFor, settle, nextStatus, availablePayments,
    validateReview, applyRating, validateService, report,
  };
})(typeof window !== 'undefined' ? window : globalThis);
