/* PanelMaps · dominio puro (sin DOM). Mismas reglas que server/src/domain del repo MERN. */
(function (root) {
  'use strict';
  const EARTH_KM = 6371;
  const MAX_KMH = 200; // RN-04: un salto que implica más de 200 km/h es ruido de GPS
  const STOP_KMH = 3; // RN-06
  const STOP_MIN = 5;
  const LONG_STOP_MIN = 10; // RN-07
  const MAX_RANGE_DAYS = 31; // RN-03

  const rad = (d) => (d * Math.PI) / 180;

  /** Distancia en km entre dos puntos {lat,lng} (Haversine). */
  function haversineKm(a, b) {
    const dLat = rad(b.lat - a.lat);
    const dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
  }

  /** RN-04: ordena por hora y descarta saltos imposibles respecto al último punto válido. */
  function cleanTrack(points, maxKmh = MAX_KMH) {
    const sorted = [...points].sort((a, b) => a.ts - b.ts);
    const valid = [];
    const dropped = [];
    for (const p of sorted) {
      const prev = valid[valid.length - 1];
      if (prev) {
        const hours = (p.ts - prev.ts) / 3600000;
        const km = haversineKm(prev, p);
        if (hours <= 0 ? km > 0.05 : km / hours > maxKmh) { dropped.push(p); continue; }
      }
      valid.push(p);
    }
    return { valid, dropped };
  }

  function distanceKm(points) {
    let km = 0;
    for (let i = 1; i < points.length; i++) km += haversineKm(points[i - 1], points[i]);
    return km;
  }

  /** RN-06: tramos seguidos bajo 3 km/h que duran 5 minutos o más. */
  function detectStops(points, minMinutes = STOP_MIN) {
    const stops = [];
    let start = null;
    const close = (end) => {
      if (start === null) return;
      const minutes = (points[end].ts - points[start].ts) / 60000;
      if (minutes >= minMinutes) stops.push({ from: points[start].ts, to: points[end].ts, minutes: Math.round(minutes), place: points[start].place, lat: points[start].lat, lng: points[start].lng });
      start = null;
    };
    points.forEach((p, i) => {
      if (p.speed < STOP_KMH) { if (start === null) start = i; }
      else close(i - 1 >= 0 ? i - 1 : 0);
    });
    close(points.length - 1);
    return stops;
  }

  /** RN-05: posiciones consecutivas dentro del mismo radio cuentan un solo paso. */
  function checkpointPasses(points, checkpoints) {
    const passes = [];
    for (const cp of checkpoints) {
      let inside = false;
      for (const p of points) {
        const isIn = haversineKm(p, cp) * 1000 <= cp.radius;
        if (isIn && !inside) passes.push({ checkpointId: cp.id, name: cp.name, ts: p.ts });
        inside = isIn;
      }
    }
    return passes.sort((a, b) => a.ts - b.ts);
  }

  const hourOf = (ts) => new Date(ts).getHours();

  /** RN-07: reglas de alerta intercambiables (Strategy). Todas cumplen evaluate(ctx) → Alert[]. */
  const alertRules = [
    {
      id: 'speeding',
      label: 'Exceso de velocidad',
      evaluate({ points, type }) {
        const over = points.filter((p) => p.speed > type.speedLimit);
        if (!over.length) return [];
        const top = over.reduce((a, b) => (b.speed > a.speed ? b : a));
        return [{ rule: 'speeding', level: 'alta', ts: top.ts, text: `Exceso de velocidad: ${Math.round(top.speed)} km/h (límite ${type.speedLimit})`, place: top.place }];
      },
    },
    {
      id: 'long-stop',
      label: 'Parada larga',
      evaluate({ stops }) {
        return stops.filter((s) => s.minutes >= LONG_STOP_MIN)
          .map((s) => ({ rule: 'long-stop', level: 'media', ts: s.from, text: `Parada larga: ${s.minutes} min`, place: s.place }));
      },
    },
    {
      id: 'off-hours',
      label: 'Fuera de horario',
      evaluate({ points }) {
        const first = points.find((p) => p.speed >= STOP_KMH && (hourOf(p.ts) >= 23 || hourOf(p.ts) < 5));
        return first ? [{ rule: 'off-hours', level: 'media', ts: first.ts, text: 'Circulación fuera de horario (23:00–05:00)', place: first.place }] : [];
      },
    },
  ];

  function summarizeRoute(points, { checkpoints = [], type = { speedLimit: 100 }, rules = alertRules } = {}) {
    const { valid, dropped } = cleanTrack(points);
    const stops = detectStops(valid);
    const passes = checkpointPasses(valid, checkpoints);
    const ctx = { points: valid, stops, type };
    const alerts = rules.flatMap((r) => r.evaluate(ctx)).sort((a, b) => a.ts - b.ts);
    const durationMin = valid.length > 1 ? Math.round((valid[valid.length - 1].ts - valid[0].ts) / 60000) : 0;
    const maxSpeed = valid.reduce((m, p) => Math.max(m, p.speed), 0);
    return { points: valid, dropped, km: distanceKm(valid), durationMin, maxSpeed: Math.round(maxSpeed), stops, passes, alerts };
  }

  // ---------- placas (RN-02) ----------
  const PLATE_RE = /^([A-Z]{4})(\d{2})$|^([A-Z]{2})(\d{4})$|^([A-Z]{3})(\d{2})$/;
  const normalizePlate = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const isValidPlate = (s) => PLATE_RE.test(normalizePlate(s));
  function formatPlate(s) {
    const m = normalizePlate(s).match(PLATE_RE);
    if (!m) return normalizePlate(s);
    const [l, n] = m[1] ? [m[1], m[2]] : m[3] ? [m[3], m[4]] : [m[5], m[6]];
    return `${l}·${n}`;
  }

  // ---------- rango de fechas (RN-03) ----------
  /** from/to en 'YYYY-MM-DD'. Devuelve un mensaje de error o null. */
  function validateRange(from, to) {
    if (!from || !to) return 'Elige fecha inicial y fecha final.';
    const a = new Date(from + 'T00:00:00');
    const b = new Date(to + 'T00:00:00');
    if (b < a) return 'La fecha inicial debe ser anterior a la final.';
    const days = Math.round((b - a) / 86400000) + 1;
    if (days > MAX_RANGE_DAYS) return `El rango máximo es de ${MAX_RANGE_DAYS} días.`;
    return null;
  }

  // ---------- visibilidad por rol (RN-08) ----------
  function visibleVehicles(user, vehicles) {
    if (!user) return [];
    if (user.role === 'propietario') return vehicles.filter((v) => v.ownerId === user.id);
    return vehicles;
  }
  const canManage = (user) => !!user && user.role === 'admin';

  root.PM_DOMAIN = {
    haversineKm, cleanTrack, distanceKm, detectStops, checkpointPasses, alertRules, summarizeRoute,
    normalizePlate, isValidPlate, formatPlate, validateRange, visibleVehicles, canManage,
    LIMITS: { MAX_KMH, STOP_KMH, STOP_MIN, LONG_STOP_MIN, MAX_RANGE_DAYS },
  };
})(typeof window !== 'undefined' ? window : globalThis);
