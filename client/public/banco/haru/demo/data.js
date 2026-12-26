/* Haru · datos de ejemplo del demo (inventados). Santiago de Chile, precios en CLP. */
window.HARU_SEED = function seed(now) {
  'use strict';
  const day = (offset) => { const d = new Date(now); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
  const wk = [1, 2, 3, 4, 5]; const all = [1, 2, 3, 4, 5, 6, 7];
  const nextHour = Math.min(Math.max(new Date(now).getHours() + 1, 8), 20);

  const users = [
    { id: 'u-camila', name: 'Camila Rojas', avatar: 'img/p12.webp', comuna: 'Ñuñoa', lat: -33.4569, lng: -70.5976, badges: ['amable'], rating: 4.8, ratingCount: 21, email: 'camila@haru.cl', bank: 'BancoEstado ****4821' },
    { id: 'u-isabella', name: 'Isabella Muñoz', avatar: 'img/p01.webp', comuna: 'Providencia', lat: -33.4314, lng: -70.6093, badges: ['puntual', 'amable', 'experto'], rating: 4.9, ratingCount: 87 },
    { id: 'u-matias', name: 'Matías Fuentes', avatar: 'img/p02.webp', comuna: 'Santiago Centro', lat: -33.4378, lng: -70.6505, badges: ['experto'], rating: 4.7, ratingCount: 34 },
    { id: 'u-rosa', name: 'Rosa Huenchumilla', avatar: 'img/p03.webp', comuna: 'Macul', lat: -33.49, lng: -70.599, badges: ['puntual', 'amable'], rating: 4.9, ratingCount: 112 },
    { id: 'u-antonia', name: 'Antonia Pérez', avatar: 'img/p04.webp', comuna: 'Las Condes', lat: -33.411, lng: -70.5698, badges: [], rating: 4.6, ratingCount: 19 },
    { id: 'u-sergio', name: 'Sergio Marquina', avatar: 'img/p05.webp', comuna: 'La Reina', lat: -33.45, lng: -70.542, badges: ['puntual'], rating: 4.8, ratingCount: 98 },
    { id: 'u-gladys', name: 'Gladys Soto', avatar: 'img/p06.webp', comuna: 'San Miguel', lat: -33.496, lng: -70.651, badges: ['experto', 'amable'], rating: 4.9, ratingCount: 56 },
    { id: 'u-javiera', name: 'Javiera Lagos', avatar: 'img/p07.webp', comuna: 'Peñalolén', lat: -33.485, lng: -70.54, badges: ['amable'], rating: 4.7, ratingCount: 41 },
    { id: 'u-raul', name: 'Raúl Contreras', avatar: 'img/p08.webp', comuna: 'La Florida', lat: -33.522, lng: -70.598, badges: [], rating: 4.5, ratingCount: 12 },
    { id: 'u-carolina', name: 'Carolina Vidal', avatar: 'img/p09.webp', comuna: 'Providencia', lat: -33.426, lng: -70.617, badges: ['puntual', 'experto'], rating: 4.8, ratingCount: 63 },
    { id: 'u-tomas', name: 'Tomás Reyes', avatar: 'img/p10.webp', comuna: 'Ñuñoa', lat: -33.461, lng: -70.588, badges: [], rating: 4.6, ratingCount: 27 },
    { id: 'u-hector', name: 'Héctor Valenzuela', avatar: 'img/p11.webp', comuna: 'Maipú', lat: -33.51, lng: -70.757, badges: ['experto'], rating: 4.7, ratingCount: 45 },
    { id: 'u-benjamin', name: 'Benjamín Torres', avatar: '', comuna: 'Ñuñoa', lat: -33.459, lng: -70.603, badges: [], rating: 4.5, ratingCount: 6 },
    { id: 'u-florencia', name: 'Florencia Díaz', avatar: '', comuna: 'Providencia', lat: -33.433, lng: -70.611, badges: [], rating: 4.9, ratingCount: 9 },
    { id: 'u-ignacio', name: 'Ignacio Castro', avatar: '', comuna: 'Ñuñoa', lat: -33.452, lng: -70.59, badges: [], rating: 4.4, ratingCount: 3 },
    { id: 'u-marta', name: 'Marta Riquelme', avatar: '', comuna: 'Macul', lat: -33.487, lng: -70.603, badges: [], rating: 5, ratingCount: 2 },
  ];

  const svc = (id, providerId, title, category, ratePerHour, extra) => ({
    id, providerId, title, category, ratePerHour, status: 'approved', photos: [], experience: { value: 2, unit: 'años' },
    goesToClient: true, radiusKm: 12, availability: { days: wk, from: 8, to: 19 }, acceptsCash: true, acceptsTransfer: true,
    bank: 'Cuenta vista ****1020', rating: 4.8, ratingCount: 20, createdAt: day(-40), ...extra,
  });

  const services = [
    svc('s-isabella', 'u-isabella', 'Acompañamiento a citas médicas', 'salud', 9000, { description: 'Te acompaño a tu control, examen o trámite en la clínica: retiro de hora, espera, toma de notas y regreso a casa. Paciencia y puntualidad, siempre.', experience: { value: 3, unit: 'años' }, rating: 4.9, ratingCount: 87, availability: { days: all, from: 7, to: 21 }, photos: ['img/p01.webp', 'img/r3.webp'] }),
    svc('s-matias', 'u-matias', 'Clases de matemáticas', 'educacion', 12000, { description: 'Clases particulares de matemáticas para básica y media, con guías propias y ejercicios tipo PAES. Online o a domicilio.', rating: 4.7, ratingCount: 34, availability: { days: [1, 2, 3, 4, 5, 6], from: 9, to: 21 }, photos: ['img/p02.webp', 'img/r6.webp'] }),
    svc('s-rosa', 'u-rosa', 'Limpieza profunda del hogar', 'hogar', 8000, { description: 'Limpieza a fondo de cocina, baños y dormitorios. Llevo mis productos ecológicos si lo necesitas. Media jornada o jornada completa.', experience: { value: 8, unit: 'años' }, rating: 4.9, ratingCount: 112, photos: ['img/p03.webp'] }),
    svc('s-antonia', 'u-antonia', 'Maquillaje de moda', 'belleza', 15000, { description: '¿Tienes una sesión de fotos o un evento y aún no tienes maquilladora? Soy tu solución práctica y de calidad, con productos profesionales.', experience: { value: 18, unit: 'meses' }, rating: 4.6, ratingCount: 19, availability: { days: all, from: 8, to: 22 }, radiusKm: 15, photos: ['img/p04.webp'] }),
    svc('s-sergio', 'u-sergio', 'Barbería a domicilio', 'belleza', 14000, { description: 'Corte, perfilado de barba y toalla caliente en tu casa. Llevo silla plegable y todo lo necesario. Sergio va a tu ubicación.', experience: { value: 5, unit: 'años' }, rating: 4.8, ratingCount: 98, availability: { days: [2, 3, 4, 5, 6], from: 10, to: 20 }, photos: ['img/p05.webp'] }),
    svc('s-gladys', 'u-gladys', 'Cocina para eventos', 'hogar', 10000, { description: 'Cocino para cumpleaños, bautizos y matrimonios: menú casero chileno, empanadas, pastel de choclo y mesas de picoteo. Hasta 200 personas con mi equipo.', experience: { value: 12, unit: 'años' }, rating: 4.9, ratingCount: 56, radiusKm: 20, availability: { days: all, from: 8, to: 23 }, photos: ['img/p06.webp', 'img/r5.webp'] }),
    svc('s-javiera', 'u-javiera', 'Niñera por horas', 'hogar', 7500, { description: 'Cuido a tus hijos con juegos, tareas y comidas. Técnico en párvulos, con referencias y primeros auxilios al día.', rating: 4.7, ratingCount: 41, availability: { days: all, from: 7, to: 23 }, photos: ['img/p07.webp', 'img/r2.webp'] }),
    svc('s-raul', 'u-raul', 'Jardinería y mantención', 'hogar', 9000, { description: 'Corte de pasto, poda de arbustos, riego y cambio de tierra. Dejo tu jardín limpio y ordenado.', experience: { value: 6, unit: 'años' }, rating: 4.5, ratingCount: 12, photos: ['img/p08.webp'] }),
    svc('s-carolina', 'u-carolina', 'Cuidados de enfermería', 'salud', 11000, { description: 'TENS con experiencia en adulto mayor: control de signos vitales, administración de medicamentos y curaciones simples en casa.', experience: { value: 7, unit: 'años' }, rating: 4.8, ratingCount: 63, availability: { days: all, from: 8, to: 20 }, photos: ['img/p09.webp'] }),
    svc('s-tomas', 'u-tomas', 'Paseo y cuidado de perros', 'hogar', 5000, { description: 'Paseos de una hora por el barrio, juego y agua fresca. Te mando fotos del paseo y llego puntual.', experience: { value: 10, unit: 'meses' }, rating: 4.6, ratingCount: 27, radiusKm: 4, availability: { days: all, from: 7, to: 20 }, photos: ['img/p10.webp', 'img/r1.webp'] }),
    svc('s-hector', 'u-hector', 'Gasfitería y arreglos', 'hogar', 13000, { description: 'Arreglo filtraciones, cambio llaves y flexibles, instalo calefont y hago arreglos menores.', experience: { value: 15, unit: 'años' }, radiusKm: 6, rating: 4.7, ratingCount: 45, photos: ['img/p11.webp'] }),
    svc('s-camila', 'u-camila', 'Inglés conversacional', 'educacion', 12000, { description: 'Clases de inglés para conversar con confianza: entrevistas de trabajo, viajes y presentaciones. Material incluido.', experience: { value: 4, unit: 'años' }, rating: 4.8, ratingCount: 21, availability: { days: [1, 2, 3, 4, 5, 6], from: 9, to: 21 }, bank: 'BancoEstado ****4821', photos: ['img/p12.webp'] }),
    // RN-01: recién creados, esperan moderación
    svc('s-poda', 'u-raul', 'Poda de árboles en altura', 'hogar', 15000, { status: 'pending', description: 'Poda segura de árboles de hasta 8 metros con arnés y escalera telescópica. Retiro las ramas.', rating: 0, ratingCount: 0, createdAt: day(-1), photos: ['img/p08.webp'] }),
    svc('s-unas', 'u-antonia', 'Manicure y uñas acrílicas', 'belleza', 12000, { status: 'pending', description: 'Manicure tradicional, esmaltado permanente y uñas acrílicas con diseños. Atiendo en tu casa.', rating: 0, ratingCount: 0, createdAt: day(0), photos: ['img/p04.webp'] }),
  ];

  const requests = [
    { id: 'r-1', clientId: 'u-florencia', title: 'Cuida a Tony por mí', category: 'hogar', photo: 'img/r1.webp', description: 'Necesito que alguien pasee a Tony (jack russell, muy simpático) mientras estoy en la oficina.', hours: 2, budgetPerHour: 6000, date: day(1), applicants: ['u-tomas'] },
    { id: 'r-2', clientId: 'u-ignacio', title: 'Requiero niñera urgente el viernes', category: 'hogar', photo: 'img/r2.webp', description: 'Para mi hija de un año, de 18:00 a 23:00. Tenemos todo en casa: comida, pañales y juegos.', hours: 5, budgetPerHour: 8000, date: day(2), applicants: ['u-javiera'] },
    { id: 'r-3', clientId: 'u-marta', title: 'Acompañar a mi mamá al CESFAM', category: 'salud', photo: 'img/r3.webp', description: 'Mi mamá tiene 78 años y control a las 10:00. Necesito que la acompañen y me cuenten lo que dijo el doctor.', hours: 3, budgetPerHour: 9000, date: day(3), applicants: [] },
    { id: 'r-4', clientId: 'u-benjamin', title: 'Trámite en el Registro Civil', category: 'hogar', photo: 'img/r4.webp', description: 'Retirar un certificado con poder simple y dejarlo en mi casa. Te paso el poder firmado.', hours: 2, budgetPerHour: 7000, date: day(4), applicants: [] },
    { id: 'r-5', clientId: 'u-florencia', title: 'Ayudante de cocina para matrimonio', category: 'hogar', photo: 'img/r5.webp', description: 'Se necesita persona con experiencia para apoyar en la cocina de un matrimonio de 200 personas. Se facilitan todos los implementos.', hours: 8, budgetPerHour: 8500, date: day(9), applicants: ['u-gladys'] },
    { id: 'r-6', clientId: 'u-ignacio', title: 'Clases de matemáticas para 4° básico', category: 'educacion', photo: 'img/r6.webp', description: 'Dos clases a la semana para reforzar fracciones y problemas. Mi hijo se frustra fácil, se necesita paciencia.', hours: 2, budgetPerHour: 10000, date: day(5), applicants: ['u-matias'] },
  ];

  const pastPaid = (id, serviceId, clientId, providerId, hours, rate, offset, extraMin, rate2, badge) => {
    const hv = hours * rate; const ev = extraMin > 5 ? Math.round(rate * Math.ceil(extraMin / 15) * 15 / 60) : 0;
    const total = hv + ev; const cr = rate2; const commission = Math.round(total * cr);
    return { id, serviceId, clientId, providerId, date: day(offset), startHour: 10, hours, ratePerHour: rate, originalRate: rate, status: 'paid',
      realMinutes: hours * 60 + extraMin, totals: { hoursValue: hv, extraMinutes: extraMin, extraValue: ev, total, commissionRate: cr, commission, providerNet: total - commission },
      payment: offset % 2 ? 'cash' : 'transfer', review: { stars: 5, badge: badge || null }, chat: [], createdAt: day(offset - 2) };
  };

  const bookings = [
    { id: 'b-isabella', serviceId: 's-isabella', clientId: 'u-camila', providerId: 'u-isabella', date: day(0), startHour: nextHour, hours: 2, ratePerHour: 9000, originalRate: 9000, status: 'accepted', createdAt: day(-2),
      chat: [{ from: 'u-camila', text: 'Hola Isabella, el control de mi papá es en la Clínica Santa María.', at: day(-2) }, { from: 'u-isabella', text: '¡Perfecto! Llego 15 minutos antes a buscarlo.', at: day(-2) }] },
    { id: 'b-benjamin', serviceId: 's-camila', clientId: 'u-benjamin', providerId: 'u-camila', date: day(2), startHour: 18, hours: 3, ratePerHour: 9000, originalRate: 12000, status: 'requested', offer: { proposedRate: 9000, by: 'u-benjamin' }, createdAt: day(0),
      chat: [{ from: 'u-benjamin', text: 'Hola Camila, tengo una entrevista en inglés el lunes. ¿Podemos ver 3 horas?', at: day(0) }] },
    pastPaid('b-p1', 's-rosa', 'u-camila', 'u-rosa', 3, 8000, -6, 0, 0.2, 'puntual'),
    pastPaid('b-p2', 's-isabella', 'u-marta', 'u-isabella', 2, 9000, -3, 12, 0.15, 'amable'),
    pastPaid('b-p3', 's-matias', 'u-ignacio', 'u-matias', 2, 12000, -4, 0, 0.2),
    pastPaid('b-p4', 's-sergio', 'u-benjamin', 'u-sergio', 1, 14000, -8, 0, 0.2),
    pastPaid('b-p5', 's-gladys', 'u-florencia', 'u-gladys', 6, 10000, -12, 30, 0.2, 'experto'),
    pastPaid('b-p6', 's-javiera', 'u-ignacio', 'u-javiera', 5, 7500, -9, 20, 0.2),
    pastPaid('b-p7', 's-carolina', 'u-marta', 'u-carolina', 4, 11000, -15, 0, 0.2),
    pastPaid('b-p8', 's-antonia', 'u-florencia', 'u-antonia', 2, 15000, -5, 0, 0.2),
    pastPaid('b-p9', 's-camila', 'u-ignacio', 'u-camila', 2, 12000, -10, 0, 0.2, 'amable'),
    pastPaid('b-p10', 's-tomas', 'u-florencia', 'u-tomas', 1, 5000, -2, 0, 0.2),
  ];

  const notifications = [
    { id: 'n-1', userId: 'u-camila', type: 'offer', text: 'Benjamín Torres quiere contratarte para «Inglés conversacional» y propone $9.000 por hora.', at: Date.now() - 36 * 60000, read: false, bookingId: 'b-benjamin' },
    { id: 'n-2', userId: 'u-camila', type: 'reminder', text: 'Prepárate: hoy a las ' + nextHour + ':00 comienza «Acompañamiento a citas médicas» con Isabella.', at: Date.now() - 3 * 3600000, read: false, bookingId: 'b-isabella' },
    { id: 'n-3', userId: 'u-camila', type: 'review', text: 'Rosa Huenchumilla te agradeció por calificar su servicio.', at: Date.now() - 2 * 86400000, read: true },
  ];

  return { users, services, requests, bookings, notifications, settings: null, seq: 100 };
};
