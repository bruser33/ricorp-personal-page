/* PanelMaps · datos sintéticos de Santiago de Chile (RN-10). Personas, placas y empresas inventadas. */
(function (root) {
  'use strict';

  const types = [
    { id: 't-auto', name: 'Auto', icon: 'car', color: '#1d6fe0', speedLimit: 100 },
    { id: 't-camioneta', name: 'Camioneta', icon: 'pickup', color: '#7c3aed', speedLimit: 100 },
    { id: 't-camion', name: 'Camión', icon: 'truck', color: '#ea580c', speedLimit: 90 },
    { id: 't-moto', name: 'Moto', icon: 'moto', color: '#0d9488', speedLimit: 100 },
  ];

  // Cuentas demo. La contraseña de todas es demo2026.
  const users = [
    { id: 'u-admin', name: 'Andrea Lagos', email: 'admin@panelmaps.cl', role: 'admin', phone: '+56 9 6123 4410', photo: 'p10' },
    { id: 'u-oper', name: 'Matías Ortega', email: 'operario@panelmaps.cl', role: 'operario', phone: '+56 9 7712 0938', photo: 'p9' },
    { id: 'u-rodrigo', name: 'Rodrigo Fuentes', email: 'propietario@panelmaps.cl', role: 'propietario', phone: '+56 9 8455 2210', photo: 'p11' },
    { id: 'u-maipo', name: 'Logística Maipo SpA', email: 'flota@logisticamaipo.cl', role: 'propietario', phone: '+56 2 2940 1180', photo: '' },
    { id: 'u-sofia', name: 'Sofía Herrera', email: 'sofia.herrera@correo.cl', role: 'propietario', phone: '+56 9 9031 5521', photo: 'p12' },
  ];

  const drivers = [
    { id: 'd1', name: 'Jorge Contreras', rut: '16.482.913-4', license: 'A2', phone: '+56 9 5521 0433', email: 'jorge.contreras@correo.cl', photo: 'p1' },
    { id: 'd2', name: 'Marcela Rojas', rut: '15.209.774-1', license: 'B', phone: '+56 9 6610 2291', email: 'marcela.rojas@correo.cl', photo: 'p2' },
    { id: 'd3', name: 'Luis Paredes', rut: '9.874.112-6', license: 'A4', phone: '+56 9 7342 1180', email: 'luis.paredes@correo.cl', photo: 'p3' },
    { id: 'd4', name: 'Valentina Soto', rut: '19.660.205-3', license: 'C', phone: '+56 9 8823 4409', email: 'valentina.soto@correo.cl', photo: 'p4' },
    { id: 'd5', name: 'Patricia Muñoz', rut: '13.552.890-K', license: 'B', phone: '+56 9 5190 7762', email: 'patricia.munoz@correo.cl', photo: 'p5' },
    { id: 'd6', name: 'Cristián Vega', rut: '17.301.448-2', license: 'A2', phone: '+56 9 6034 8811', email: 'cristian.vega@correo.cl', photo: 'p6' },
    { id: 'd7', name: 'Daniela Pizarro', rut: '18.027.661-5', license: 'B', phone: '+56 9 7455 3026', email: 'daniela.pizarro@correo.cl', photo: 'p7' },
    { id: 'd8', name: 'Patricio Araya', rut: '11.938.204-7', license: 'A5', phone: '+56 9 8102 6655', email: 'patricio.araya@correo.cl', photo: 'p8' },
  ];

  const vehicles = [
    { plate: 'GHTR45', brand: 'Toyota', model: 'Corolla', color: 'Gris', typeId: 't-auto', ownerId: 'u-rodrigo', driverId: 'd2' },
    { plate: 'LKPS82', brand: 'Nissan', model: 'Navara', color: 'Blanco', typeId: 't-camioneta', ownerId: 'u-rodrigo', driverId: 'd1' },
    { plate: 'HJWB17', brand: 'Mercedes-Benz', model: 'Atego 1726', color: 'Rojo', typeId: 't-camion', ownerId: 'u-maipo', driverId: 'd3' },
    { plate: 'JRZT63', brand: 'Volvo', model: 'FH 460', color: 'Azul', typeId: 't-camion', ownerId: 'u-maipo', driverId: 'd8' },
    { plate: 'FWK32', brand: 'Honda', model: 'XR150L', color: 'Negro', typeId: 't-moto', ownerId: 'u-maipo', driverId: 'd4' },
    { plate: 'PLDZ90', brand: 'Hyundai', model: 'Accent', color: 'Rojo', typeId: 't-auto', ownerId: 'u-sofia', driverId: 'd6' },
    { plate: 'RTBK26', brand: 'Ford', model: 'Ranger', color: 'Negro', typeId: 't-camioneta', ownerId: 'u-sofia', driverId: 'd7' },
    { plate: 'SCHV58', brand: 'Kia', model: 'Rio 5', color: 'Azul', typeId: 't-auto', ownerId: 'u-rodrigo', driverId: 'd5' },
  ];

  const checkpoints = [
    { id: 'cp1', name: 'Plaza Baquedano', lat: -33.4372, lng: -70.6345, radius: 150 },
    { id: 'cp2', name: 'Costanera Center', lat: -33.4185, lng: -70.606, radius: 150 },
    { id: 'cp3', name: 'Mercado Lo Valledor', lat: -33.479, lng: -70.683, radius: 200 },
    { id: 'cp4', name: 'Aeropuerto AMB · acceso', lat: -33.393, lng: -70.7858, radius: 250 },
    { id: 'cp5', name: 'Plaza de Maipú', lat: -33.5107, lng: -70.7572, radius: 150 },
  ];

  // Rutas: [lat, lng, lugar, km/h del tramo que empieza aquí, minutos detenido al llegar]
  const routes = {
    GHTR45: { start: '07:40', days: [1, 2, 3, 4, 5, 6], wps: [
      [-33.4372, -70.6345, 'Plaza Baquedano', 28], [-33.4325, -70.625, 'Av. Providencia 1100', 30],
      [-33.428, -70.617, 'Av. Providencia · Manuel Montt', 30], [-33.4256, -70.611, 'Av. Providencia · Pedro de Valdivia', 32],
      [-33.4205, -70.604, 'Av. Providencia · Los Leones', 26], [-33.4185, -70.606, 'Costanera Center · Andrés Bello', 24],
      [-33.4155, -70.593, 'Av. Apoquindo · El Golf', 34], [-33.4137, -70.5838, 'Av. Apoquindo · Escuela Militar', 36],
      [-33.411, -70.57, 'Av. Apoquindo · Manquehue', 0]] },
    LKPS82: { start: '04:40', days: [1, 2, 3, 4, 5, 6], wps: [
      [-33.4296, -70.6487, 'Antonia López de Bello · La Vega', 26], [-33.434, -70.656, 'Av. Presidente Balmaceda', 34],
      [-33.44, -70.661, 'Av. Brasil · Huérfanos', 30], [-33.446, -70.666, 'Av. Ricardo Cumming · Alameda', 32],
      [-33.4517, -70.6797, 'Alameda · Estación Central', 38], [-33.462, -70.682, 'Av. General Velásquez', 44],
      [-33.472, -70.6835, 'Av. General Velásquez · Lo Valledor', 22], [-33.479, -70.683, 'Mercado Lo Valledor', 0, 16]] },
    HJWB17: { start: '06:10', days: [1, 2, 3, 4, 5, 6], wps: [
      [-33.355, -70.729, 'Av. Lo Echevers · Quilicura', 40], [-33.37, -70.742, 'Américo Vespucio Norte', 98],
      [-33.385, -70.765, 'Américo Vespucio · Ruta 68', 60], [-33.393, -70.7858, 'Aeropuerto AMB · acceso', 50, 6],
      [-33.41, -70.76, 'Costanera Norte · Pudahuel', 72], [-33.445, -70.75, 'Américo Vespucio · Pajaritos', 70],
      [-33.48, -70.752, 'Américo Vespucio Poniente', 46], [-33.5107, -70.7572, 'Plaza de Maipú', 0]] },
    JRZT63: { start: '13:05', days: [1, 2, 3, 4, 5, 6], wps: [
      [-33.479, -70.683, 'Mercado Lo Valledor', 36], [-33.51, -70.695, 'Autopista Central · Lo Ovalle', 74],
      [-33.55, -70.7, 'Autopista Central · El Bosque', 76], [-33.5928, -70.6996, 'Plaza de San Bernardo', 40],
      [-33.595, -70.65, 'Av. Padre Hurtado · El Bosque', 48], [-33.6, -70.61, 'Av. Eyzaguirre', 42],
      [-33.6117, -70.5758, 'Plaza de Puente Alto', 0]] },
    FWK32: { start: '11:15', days: [1, 2, 3, 4, 5, 6], wps: [
      [-33.4565, -70.5978, 'Plaza Ñuñoa', 30], [-33.448, -70.602, 'Av. Irarrázaval · Pedro de Valdivia', 34],
      [-33.44, -70.607, 'Av. Pedro de Valdivia · Rancagua', 32], [-33.43, -70.61, 'Pedro de Valdivia · Providencia', 26],
      [-33.4256, -70.611, 'Av. Providencia · Pedro de Valdivia', 28, 7], [-33.432, -70.62, 'Av. Salvador · Providencia', 34],
      [-33.445, -70.62, 'Av. Salvador · Irarrázaval', 32], [-33.4545, -70.605, 'Av. Irarrázaval · Suecia', 30],
      [-33.4565, -70.5978, 'Plaza Ñuñoa', 0]] },
    PLDZ90: { start: '08:05', days: [1, 2, 3, 4, 5, 6], glitch: true, wps: [
      [-33.5107, -70.7572, 'Plaza de Maipú', 34], [-33.495, -70.74, 'Av. Pajaritos', 46],
      [-33.475, -70.715, 'Av. Pajaritos · Las Rejas', 40], [-33.46, -70.7, 'Alameda · Las Rejas', 36],
      [-33.4517, -70.6797, 'Alameda · Estación Central', 30], [-33.446, -70.665, 'Alameda · República', 26],
      [-33.4429, -70.6539, 'Alameda · La Moneda', 18], [-33.4378, -70.6505, 'Plaza de Armas', 0]] },
    RTBK26: { start: '17:30', days: [1, 3, 5], wps: [
      [-33.392, -70.623, 'Ciudad Empresarial · Huechuraba', 38], [-33.395, -70.605, 'Américo Vespucio Norte · El Salto', 62],
      [-33.397, -70.596, 'Av. Kennedy · Alonso de Córdova', 44], [-33.401, -70.58, 'Av. Kennedy · Parque Arauco', 40],
      [-33.405, -70.565, 'Av. Kennedy · Manquehue', 0]] },
  };

  // Ruido determinista para que los datos no se vean "perfectos" y sean iguales en cada carga.
  function seeded(str) {
    let h = 2166136261;
    for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  }

  const km = (a, b) => root.PM_DOMAIN.haversineKm({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] });

  /** Genera las posiciones de un viaje (una cada ~1 min) para la fecha dada. */
  function tripPoints(plate, route, dayDate) {
    const rnd = seeded(plate + dayDate.toDateString());
    const [hh, mm] = route.start.split(':').map(Number);
    let t = new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), hh, mm, 0).getTime() + Math.floor(rnd() * 4) * 60000;
    const pts = [];
    const push = (lat, lng, speed, place) => pts.push({ plate, ts: t, lat: +lat.toFixed(6), lng: +lng.toFixed(6), speed: Math.max(0, Math.round(speed)), place });
    const w = route.wps;
    for (let i = 0; i < w.length; i++) {
      const [lat, lng, place, kmh, dwell] = w[i];
      const next = w[i + 1];
      if (dwell) { for (let m = 0; m <= dwell; m += 2) { push(lat, lng, 0, place); t += 120000; } }
      if (!next) { push(lat, lng, 0, place); break; }
      const segKm = km(w[i], next);
      const segMin = (segKm / kmh) * 60;
      const steps = Math.max(1, Math.ceil(segMin));
      for (let k = 0; k < steps; k++) {
        const f = k / steps;
        const jitter = kmh >= 90 ? 0 : (rnd() - 0.5) * 6;
        push(lat + (next[0] - lat) * f, lng + (next[1] - lng) * f, kmh + jitter, place);
        t += (segMin / steps) * 60000;
      }
    }
    if (route.glitch && pts.length > 4) {
      // Salto de GPS: un punto a 25 km medio minuto después del tercero (RN-04 lo descarta).
      pts.splice(3, 0, { plate, ts: pts[2].ts + 30000, lat: -33.3, lng: -70.9, speed: 41, place: 'Señal GPS imprecisa' });
    }
    return pts;
  }

  /** Historial de los últimos 6 días (ayer hacia atrás), relativo a "hoy". */
  function buildHistory(now = new Date()) {
    const out = [];
    for (const [plate, route] of Object.entries(routes)) {
      for (const d of route.days) {
        const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - d);
        out.push(...tripPoints(plate, route, day));
      }
    }
    return out;
  }

  root.PM_SEED = { types, users, drivers, vehicles, checkpoints, routes, buildHistory, tripPoints, PASSWORD: 'demo2026' };
})(typeof window !== 'undefined' ? window : globalThis);
