/* Styluxe · datos de ejemplo (inventados). Las fechas se calculan relativas a hoy. */
(function () {
  'use strict';
  const D = window.STX;

  const CATS = {
    beauty: { label: 'Cabello & belleza', short: 'Belleza', icon: 'i-beauty' },
    nails: { label: 'Uñas', short: 'Uñas', icon: 'i-nails' },
    barber: { label: 'Barbería & rostro', short: 'Barbería', icon: 'i-barber' },
  };

  const MON_SAT = [1, 2, 3, 4, 5, 6];
  const svc = (id, name, cat, price, duration, active = true) => ({ id, name, cat, price, duration, active });
  const rev = (by, daysAgo, stars, text, cat) => ({ by, daysAgo, stars, text, cat });

  const PROS = [
    { id: 'STX-0001', name: 'Matías', last: 'Rojas', img: 1, role: 'Barbero a domicilio', cat: 'barber', km: 1.2, angle: -40, radius: 8, homeService: true, studio: null, workdays: MON_SAT, status: 'approved',
      email: 'pro@styluxe.cl', phone: '9 8123 4567', address: 'José Victorino Lastarria 70, Santiago',
      bio: 'Degradados limpios y barba con toalla caliente. Llego con todo: capa, toallas y aspiradora de mano.',
      skills: [{ label: 'Fade y degradados', cat: 'barber', stars: 5 }, { label: 'Barba y afeitado', cat: 'barber', stars: 4.5 }, { label: 'Cuidado facial', cat: 'barber', stars: 4 }],
      titles: [{ name: 'Barbero profesional', issuer: 'Escuela de Barbería Santiago', year: 2019 }, { name: 'Visagismo masculino', issuer: 'Instituto de Estética Aplicada', year: 2021 }],
      gallery: [1, 2, 3, 4],
      services: [svc('s1', 'Corte + perfilado', 'barber', 15000, 60), svc('s2', 'Barba con toalla caliente', 'barber', 10000, 30), svc('s3', 'Corte + barba', 'barber', 22000, 90), svc('s4', 'Limpieza facial express', 'barber', 18000, 45, false)],
      reviews: [rev('Benjamín A.', 6, 5, 'Puntual y muy prolijo. El degradado quedó perfecto.', 'barber'), rev('Diego R.', 13, 5, 'Llegó con todo, dejó el living impecable.', 'barber'), rev('Tomás V.', 21, 4, 'Muy buen corte, la barba podría ir un poco más corta.', 'barber'), rev('Andrés M.', 34, 5, 'El mejor fade que me han hecho.', 'barber'), rev('Felipe C.', 48, 3, 'Bien, pero llegó 15 minutos tarde.', 'barber'), rev('Sebastián L.', 60, 5, 'Excelente servicio, lo recomiendo.', 'barber')] },
    { id: 'STX-0002', name: 'Fernanda', last: 'Lagos', img: 2, role: 'Barbera · estudio y domicilio', cat: 'barber', km: 5, angle: 25, radius: 8, homeService: true, studio: { name: 'Estudio Lagos', address: 'Av. Italia 1180, Providencia' }, workdays: [2, 3, 4, 5, 6], status: 'approved',
      email: 'fernanda@styluxe.cl', phone: '9 7345 1122', address: 'Av. Italia 1180, Providencia',
      bio: 'Cortes cortos para todos, cejas y diseños. Estudio en Barrio Italia o en tu casa.',
      skills: [{ label: 'Cortes cortos', cat: 'barber', stars: 5 }, { label: 'Diseño de cejas', cat: 'barber', stars: 4.5 }],
      titles: [{ name: 'Barbería unisex', issuer: 'Academia Corte Fino', year: 2020 }],
      gallery: [2, 1, 6],
      services: [svc('s1', 'Corte corto unisex', 'barber', 16000, 60), svc('s2', 'Fade', 'barber', 14000, 45), svc('s3', 'Diseño de cejas', 'barber', 8000, 30)],
      reviews: [rev('Josefa T.', 4, 5, 'Me encantó el pixie, súper detallista.', 'barber'), rev('Nicolás P.', 18, 5, 'Gran conversa y mejor corte.', 'barber'), rev('Rocío G.', 40, 4, 'Muy linda la experiencia en el estudio.', 'barber')] },
    { id: 'STX-0003', name: 'Hernán', last: 'Vidal', img: 3, role: 'Maestro barbero · en su local', cat: 'barber', km: 10.4, angle: 140, radius: 6, homeService: true, studio: { name: 'Barbería Vidal', address: 'Irarrázaval 3400, Ñuñoa' }, workdays: MON_SAT, status: 'approved',
      email: 'hernan@styluxe.cl', phone: '9 6222 9081', address: 'Irarrázaval 3400, Ñuñoa',
      bio: 'Treinta años de oficio. Afeitado clásico con navaja y cortes de siempre.',
      skills: [{ label: 'Afeitado con navaja', cat: 'barber', stars: 5 }, { label: 'Corte clásico', cat: 'barber', stars: 5 }],
      titles: [{ name: 'Maestro barbero', issuer: 'Gremio de Peluqueros de Chile', year: 1996 }],
      gallery: [4, 3, 1],
      services: [svc('s1', 'Corte clásico', 'barber', 13000, 45), svc('s2', 'Afeitado con navaja', 'barber', 12000, 45), svc('s3', 'Corte + barba', 'barber', 20000, 75)],
      reviews: [rev('Raúl S.', 9, 5, 'Un clásico. El afeitado es otra cosa.', 'barber'), rev('Mauricio F.', 30, 5, 'Atención de las de antes.', 'barber'), rev('Pablo E.', 55, 4, 'Muy bueno, hay que reservar con tiempo.', 'barber')] },
    { id: 'STX-0004', name: 'Ignacio', last: 'Mora', img: 4, role: 'Barbero', cat: 'barber', km: 2.8, angle: 200, radius: 6, homeService: true, studio: null, workdays: MON_SAT, status: 'pending',
      email: 'ignacio@styluxe.cl', phone: '9 5512 3344', address: 'Bellavista 0120, Recoleta', bio: 'Fades y diseños urbanos.',
      skills: [{ label: 'Fade y degradados', cat: 'barber', stars: 4 }],
      titles: [{ name: 'Curso de barbería básica', issuer: 'Taller Barrio Bellavista', year: 2025 }],
      gallery: [1], services: [svc('s1', 'Fade', 'barber', 12000, 45)], reviews: [], submittedDaysAgo: 2 },
    { id: 'STX-0005', name: 'Antonia', last: 'Herrera', img: 5, role: 'Colorista y rizos', cat: 'beauty', km: 2.1, angle: 80, radius: 10, homeService: true, studio: null, workdays: [1, 2, 3, 4, 5], status: 'approved',
      email: 'antonia@styluxe.cl', phone: '9 9011 2233', address: 'Av. Providencia 2133, Providencia',
      bio: 'Balayage a mano alzada y método curly. Uso productos veganos.',
      skills: [{ label: 'Balayage y color', cat: 'beauty', stars: 5 }, { label: 'Rizos definidos', cat: 'beauty', stars: 5 }],
      titles: [{ name: 'Colorimetría avanzada', issuer: 'Instituto Profesional AIEP', year: 2018 }, { name: 'Método curly', issuer: 'Curly Lab Buenos Aires', year: 2022 }],
      gallery: [5, 7, 6],
      services: [svc('s1', 'Balayage', 'beauty', 85000, 180), svc('s2', 'Corte y brushing', 'beauty', 25000, 60), svc('s3', 'Rizos definidos', 'beauty', 30000, 90)],
      reviews: [rev('Valentina S.', 25, 5, 'Mi balayage quedó soñado.', 'beauty'), rev('Paula R.', 37, 5, 'Por fin alguien que entiende el pelo rizado.', 'beauty'), rev('Trinidad A.', 50, 4, 'Muy buena, el proceso es largo pero vale la pena.', 'beauty')] },
    { id: 'STX-0006', name: 'Sofía', last: 'Carrasco', img: 6, role: 'Color fantasía y cortes', cat: 'beauty', km: 3.6, angle: -120, radius: 6, homeService: true, studio: null, workdays: [2, 3, 4, 5, 6], status: 'approved',
      email: 'sofia@styluxe.cl', phone: '9 8877 6655', address: 'Av. Matta 520, Santiago', bio: 'Colores pastel, bob y peinados para eventos.',
      skills: [{ label: 'Color fantasía', cat: 'beauty', stars: 5 }, { label: 'Peinados', cat: 'beauty', stars: 4 }],
      titles: [{ name: 'Peluquería integral', issuer: 'Duoc UC', year: 2020 }], gallery: [6, 8, 5],
      services: [svc('s1', 'Color fantasía', 'beauty', 70000, 150), svc('s2', 'Corte bob', 'beauty', 22000, 60), svc('s3', 'Peinado para evento', 'beauty', 35000, 90)],
      reviews: [rev('Ignacia M.', 11, 5, 'El rosado quedó exacto a la foto.', 'beauty'), rev('Florencia D.', 44, 4, 'Muy linda, buena mano.', 'beauty')] },
    { id: 'STX-0007', name: 'Javiera', last: 'Muñoz', img: 7, role: 'Peinados y manicure', cat: 'beauty', km: 4.4, angle: 160, radius: 8, homeService: true, studio: null, workdays: MON_SAT, status: 'approved',
      email: 'javiera@styluxe.cl', phone: '9 7766 5544', address: 'Av. Grecia 900, Ñuñoa', bio: 'Trenzas, brushing y manicure express en una sola visita.',
      skills: [{ label: 'Trenzas y recogidos', cat: 'beauty', stars: 4.5 }, { label: 'Manicure', cat: 'nails', stars: 4 }],
      titles: [{ name: 'Estilismo y peinado', issuer: 'Escuela Moderna de Peinado', year: 2021 }], gallery: [8, 9, 5],
      services: [svc('s1', 'Peinado trenzado', 'beauty', 28000, 75), svc('s2', 'Brushing', 'beauty', 18000, 45), svc('s3', 'Manicure express', 'nails', 12000, 45)],
      reviews: [rev('Antonella B.', 7, 4, 'Las trenzas duraron toda la semana.', 'beauty'), rev('Camila O.', 27, 5, 'Súper amable y rápida.', 'nails')] },
    { id: 'STX-0008', name: 'Joaquín', last: 'Pérez', img: 8, role: 'Estilista unisex', cat: 'beauty', km: 7.5, angle: 60, radius: 12, homeService: true, studio: { name: 'Salón Pérez', address: 'Av. Apoquindo 4500, Las Condes' }, workdays: MON_SAT, status: 'approved',
      email: 'joaquin@styluxe.cl', phone: '9 6655 4433', address: 'Av. Apoquindo 4500, Las Condes', bio: 'Cortes con tijera y alisados de keratina.',
      skills: [{ label: 'Corte con tijera', cat: 'beauty', stars: 4.5 }, { label: 'Alisado', cat: 'beauty', stars: 4 }],
      titles: [{ name: 'Estilismo profesional', issuer: 'Vidal Academy', year: 2017 }], gallery: [6, 2, 5],
      services: [svc('s1', 'Corte unisex', 'beauty', 17000, 60), svc('s2', 'Alisado de keratina', 'beauty', 60000, 150)],
      reviews: [rev('Martín G.', 16, 4, 'Buen corte con tijera.', 'beauty'), rev('Constanza P.', 39, 4, 'El alisado quedó brillante.', 'beauty')] },
    { id: 'STX-0009', name: 'Daniela', last: 'Paz', img: 9, role: 'Manicurista', cat: 'nails', km: 3.1, angle: -10, radius: 6, homeService: true, studio: null, workdays: MON_SAT, status: 'pending',
      email: 'daniela@styluxe.cl', phone: '9 5544 3322', address: 'Santa Isabel 410, Santiago', bio: 'Gel y nail art a domicilio.',
      skills: [{ label: 'Esmaltado gel', cat: 'nails', stars: 4.5 }],
      titles: [{ name: 'Técnica en uñas esculpidas', issuer: 'Nail Academy Chile', year: 2024 }, { name: 'Bioseguridad en estética', issuer: 'OTEC Salud y Belleza', year: 2025 }],
      gallery: [10, 9], services: [svc('s1', 'Esmaltado gel', 'nails', 18000, 60), svc('s2', 'Nail art', 'nails', 25000, 90)], reviews: [], submittedDaysAgo: 1 },
    { id: 'STX-0010', name: 'Catalina', last: 'Reyes', img: 10, role: 'Nail artist', cat: 'nails', km: 1.9, angle: 110, radius: 6, homeService: true, studio: null, workdays: MON_SAT, status: 'approved',
      email: 'catalina@styluxe.cl', phone: '9 4433 2211', address: 'Marchant Pereira 150, Providencia', bio: 'Uñas minimalistas, gel y pedicure spa.',
      skills: [{ label: 'Nail art minimal', cat: 'nails', stars: 5 }, { label: 'Pedicure spa', cat: 'nails', stars: 4.5 }],
      titles: [{ name: 'Manicure y pedicure profesional', issuer: 'Instituto de Belleza Integral', year: 2020 }], gallery: [10, 9],
      services: [svc('s1', 'Esmaltado gel', 'nails', 16000, 60), svc('s2', 'Nail art minimal', 'nails', 22000, 75), svc('s3', 'Pedicure spa', 'nails', 20000, 60), svc('s4', 'Polygel', 'nails', 30000, 120, false)],
      reviews: [rev('Valentina S.', 40, 5, 'Mis uñas rojas duraron tres semanas.', 'nails'), rev('Fernanda Q.', 15, 5, 'Detallista y súper limpia.', 'nails'), rev('Laura N.', 28, 4, 'Muy bonito el diseño.', 'nails')] },
    { id: 'STX-0011', name: 'Camila', last: 'Fuentes', img: 11, role: 'Maquilladora', cat: 'beauty', km: 2.4, angle: 230, radius: 8, homeService: true, studio: null, workdays: [3, 4, 5, 6, 0], status: 'new',
      email: 'nueva@styluxe.cl', phone: '9 3322 1100', address: 'Av. Brasil 75, Santiago', bio: 'Maquillaje social y lifting de pestañas.',
      skills: [{ label: 'Maquillaje social', cat: 'beauty', stars: 4 }], titles: [], gallery: [11, 12],
      services: [svc('s1', 'Maquillaje social', 'beauty', 30000, 60), svc('s2', 'Lifting de pestañas', 'beauty', 25000, 60)], reviews: [] },
    { id: 'STX-0012', name: 'Tomás', last: 'Silva', img: 12, role: 'Maquillador', cat: 'beauty', km: 6.2, angle: -75, radius: 10, homeService: true, studio: null, workdays: [3, 4, 5, 6, 0], status: 'approved',
      email: 'tomas@styluxe.cl', phone: '9 2211 0099', address: 'Av. Vitacura 3100, Vitacura', bio: 'Maquillaje de novias, editorial y pestañas.',
      skills: [{ label: 'Maquillaje de novias', cat: 'beauty', stars: 5 }, { label: 'Pestañas', cat: 'beauty', stars: 4.5 }],
      titles: [{ name: 'Maquillaje profesional', issuer: 'Make Up Forever Academy', year: 2019 }], gallery: [11, 12, 8],
      services: [svc('s1', 'Maquillaje social', 'beauty', 32000, 60), svc('s2', 'Maquillaje de novia', 'beauty', 90000, 120), svc('s3', 'Lifting de pestañas', 'beauty', 24000, 60)],
      reviews: [rev('Isidora C.', 20, 5, 'Me sentí una estrella el día de mi matrimonio.', 'beauty'), rev('Macarena H.', 52, 5, 'Liviano y duró toda la noche.', 'beauty')] },
  ];

  const CLIENTS = [
    { id: 'C-01', name: 'Valentina Soto', email: 'hello@styluxe.cl', address: 'Av. Providencia 1650, depto 1204, Providencia', phone: '9 9988 7766' },
    { id: 'C-02', name: 'Benjamín Araya', email: 'benjamin@correo.cl', address: 'Merced 540, Santiago Centro', phone: '9 1111 2222' },
    { id: 'C-03', name: 'Martina Ossa', email: 'martina@correo.cl', address: 'Los Leones 1300, Providencia', phone: '9 3333 4444' },
    { id: 'C-04', name: 'Diego Ríos', email: 'diego@correo.cl', address: 'Monjitas 744, Santiago Centro', phone: '9 5555 6666' },
  ];

  function addDays(base, n) { const d = new Date(base); d.setDate(d.getDate() + n); return d; }
  function nthWorkday(pro, from, n) { let d = new Date(from); let k = 0; for (let i = 1; i < 30; i++) { d = addDays(from, i); if (pro.workdays.includes(d.getDay()) && ++k === n) return D.isoDate(d); } return D.isoDate(d); }

  window.STYLUXE_SEED = function seed(now = new Date()) {
    const pros = JSON.parse(JSON.stringify(PROS)).map((p) => ({
      ...p,
      services: p.services.map((s) => ({ ...s, id: `${p.id}-${s.id}` })),
      reviews: p.reviews.map((r) => ({ by: r.by, stars: r.stars, text: r.text, cat: r.cat, date: D.isoDate(addDays(now, -r.daysAgo)) })),
      submittedAt: p.submittedDaysAgo ? D.isoDate(addDays(now, -p.submittedDaysAgo)) : null,
    }));
    const byId = (id) => pros.find((p) => p.id === id);
    let seq = 1;
    const mk = (clientId, proId, sIdx, mode, date, start, status, extra = {}) => {
      const pro = byId(proId); const s = pro.services[sIdx]; const c = CLIENTS.find((x) => x.id === clientId);
      const q = D.quote(s.price, pro.km, mode);
      return { id: 'R-' + String(seq++).padStart(5, '0'), clientId, clientName: c.name, proId, serviceId: s.id, serviceName: s.name, cat: s.cat,
        duration: s.duration, mode, address: mode === 'home' ? c.address : pro.studio && pro.studio.address, date, start, status, payment: 'Tarjeta',
        ...q, review: null, ...extra };
    };
    const m = byId('STX-0001');
    const past = (n) => D.isoDate(addDays(now, -n));
    const bookings = [
      mk('C-01', 'STX-0001', 2, 'home', nthWorkday(m, now, 1), 17 * 60, 'confirmed'),
      mk('C-04', 'STX-0001', 0, 'home', nthWorkday(m, now, 1), 10 * 60, 'confirmed'),
      mk('C-02', 'STX-0001', 1, 'home', nthWorkday(m, now, 2), 11 * 60, 'pending'),
      mk('C-03', 'STX-0001', 0, 'home', nthWorkday(m, now, 3), 12 * 60 + 30, 'pending'),
      mk('C-01', 'STX-0010', 0, 'home', past(9), 16 * 60, 'done'),
      mk('C-01', 'STX-0001', 0, 'home', past(30), 18 * 60, 'done', { review: { stars: 5, text: 'Excelente como siempre.' } }),
      mk('C-02', 'STX-0001', 2, 'home', past(6), 12 * 60, 'done', { review: { stars: 5, text: 'Puntual y muy prolijo.' } }),
      mk('C-04', 'STX-0001', 0, 'home', past(13), 15 * 60, 'done', { review: { stars: 5, text: 'Dejó el living impecable.' } }),
      mk('C-03', 'STX-0005', 1, 'home', past(4), 11 * 60, 'done'),
      mk('C-02', 'STX-0003', 2, 'studio', past(3), 13 * 60, 'done'),
      mk('C-03', 'STX-0002', 0, 'studio', past(2), 17 * 60, 'cancelled'),
    ];
    return { v: 1, pros, clients: JSON.parse(JSON.stringify(CLIENTS)), bookings, seq, session: null };
  };

  window.STYLUXE_CATS = CATS;
  window.STYLUXE_ACCOUNTS = [
    { email: 'hello@styluxe.cl', role: 'client', uid: 'C-01', label: 'Cliente', who: 'Valentina' },
    { email: 'pro@styluxe.cl', role: 'pro', uid: 'STX-0001', label: 'Profesional', who: 'Matías, barbero' },
    { email: 'nueva@styluxe.cl', role: 'pro', uid: 'STX-0011', label: 'Profesional nueva', who: 'Camila, sin certificar' },
    { email: 'admin@styluxe.cl', role: 'admin', uid: 'A-01', label: 'Admin', who: 'Equipo Styluxe' },
  ];
  window.STYLUXE_PASSWORD = 'demo2026';
})();
