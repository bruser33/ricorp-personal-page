/* SmartCorp 2026 · datos de ejemplo (inventados). Las fechas se calculan relativas a "hoy" al sembrar,
   para que cumpleaños, noticias programadas y eventos siempre tengan sentido en el demo. */
(() => {
  'use strict';
  const dv = (body) => {
    let s = 0, m = 2;
    for (const d of String(body).split('').reverse()) { s += Number(d) * m; m = m === 7 ? 2 : m + 1; }
    const r = 11 - (s % 11);
    return r === 11 ? '0' : r === 10 ? 'K' : String(r);
  };
  const fmt = (body) => String(body).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv(body);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const shift = (days) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + days); return d; };
  const birth = (year, offsetDays) => { const d = shift(offsetDays); return `${year}-${iso(d).slice(5)}`; };

  const C = 'andesur';
  const people = [
    // [body, name, role, area, title, avatar, birth, phone]
    [12345678, 'Camila Rojas', 'employee', 'Operaciones', 'Analista de operaciones', 'a01', birth(1996, 0), '+56 9 6123 4501'],
    [9876543, 'Patricio Fuentes', 'manager', 'Gerencia', 'Gerente general', 'a12', '1969-03-14', '+56 9 8812 0034'],
    [10456789, 'Rodrigo Muñoz', 'employee', 'Operaciones', 'Jefe de bodega', 'a02', birth(1978, 12), '+56 9 7720 1188'],
    [17654321, 'Valentina Soto', 'employee', 'Comercial', 'Ejecutiva comercial', 'a03', '1993-08-02', '+56 9 5541 2290'],
    [19234567, 'Matías Contreras', 'employee', 'Tecnología', 'Desarrollador full stack', 'a04', birth(1997, 3), '+56 9 4410 7781'],
    [15987654, 'Javier Pizarro', 'employee', 'Operaciones', 'Conductor líder', 'a05', '1988-11-21', '+56 9 9033 5512'],
    [11223344, 'Carolina Vergara', 'employee', 'Personas', 'Jefa de personas', 'a06', birth(1975, 45), '+56 9 6650 3321'],
    [16789012, 'Diego Araya', 'employee', 'Tecnología', 'Analista de datos', 'a07', '1991-05-09', '+56 9 7302 6648'],
    [18345678, 'Fernanda Lagos', 'employee', 'Finanzas', 'Analista contable', 'a08', '1994-01-27', '+56 9 8124 9070'],
    [20123456, 'Antonia Reyes', 'employee', 'Comercial', 'Analista comercial', 'a09', '1999-10-15', '+56 9 5277 4019'],
    [14567890, 'Tomás Herrera', 'employee', 'Operaciones', 'Coordinador de despacho', 'a10', '1986-06-30', '+56 9 9561 2203'],
    [8765432, 'Mónica Salinas', 'employee', 'Finanzas', 'Contadora general', 'a11', '1966-12-03', '+56 9 6408 1157'],
  ];
  const users = people.map(([body, name, role, area, title, avatar, birthDate, phone]) => ({
    rut: fmt(body), pass: 'demo2026', name, role, area, title, avatar, birth: birthDate, phone,
    email: name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ /g, '.') + '@andesur.cl',
    companyId: C,
  }));
  const R = Object.fromEntries(users.map((u) => [u.name.split(' ')[0], u.rut]));

  const company = {
    id: C, name: 'Andesur Logística', rut: fmt(76543210), code: 'AND-4821',
    slogan: 'Moverse bien, juntos.',
    mission: 'Conectar a las pymes de Chile con sus clientes, con despachos puntuales, trato cercano y un equipo que se cuida.',
    vision: 'Ser en 2030 la red logística más confiable entre Arica y Punta Arenas para empresas que recién empiezan.',
    values: ['Puntualidad', 'Trato cercano', 'Cuidado mutuo', 'Mejora continua'],
    video: { poster: 'img/building.webp', title: 'Así trabajamos en Andesur', length: '2:14' },
    office: { name: 'Oficina central · Av. Providencia 2133', lat: -33.4263, lng: -70.611 },
    founded: 2014,
  };

  const news = [
    { id: 'n1', title: 'Nuevo protocolo de turnos para fin de año', body: 'Desde el lunes los turnos de bodega se organizan por bloques de 4 horas. Revisa tu bloque con tu jefatura y confirma antes del viernes.', img: 'img/n1.webp', date: iso(shift(-1)), publishAt: iso(shift(-1)), pinned: true },
    { id: 'n2', title: 'Inauguramos el segundo piso de la oficina', body: 'Ya están disponibles 18 puestos nuevos, una sala de reuniones y la cocina renovada. Las reservas de sala se hacen en recepción.', img: 'img/n2.webp', date: iso(shift(-2)), publishAt: iso(shift(-2)), pinned: false },
    { id: 'n3', title: 'Paneles solares: 30 % menos de consumo eléctrico', body: 'La instalación en la azotea ya genera casi un tercio de la energía de la oficina. Gracias al equipo de mantención por el apoyo.', img: 'img/n3.webp', date: iso(shift(-5)), publishAt: iso(shift(-5)), pinned: false },
    { id: 'n4', title: 'Corrida solidaria Andesur 5K', body: 'Inscríbete en Eventos. Lo recaudado va a la fundación que apoya a familias de conductores de la red.', img: 'img/n4.webp', date: iso(shift(-8)), publishAt: iso(shift(-8)), pinned: false },
    { id: 'n5', title: 'Capacitación en la nueva plataforma de despacho', body: 'La próxima semana partimos con la capacitación por áreas. Operaciones va primero.', img: 'img/n6.webp', date: iso(shift(5)), publishAt: iso(shift(5)), pinned: false },
  ];

  const events = [
    { id: 'e1', title: 'Desayuno de bienvenida al equipo nuevo', date: iso(shift(2)), time: '09:00', place: 'Cocina 2.º piso', capacity: 20, rsvps: [R.Rodrigo, R.Valentina, R.Diego] },
    { id: 'e2', title: 'Taller de pausas activas', date: iso(shift(4)), time: '16:30', place: 'Sala Aconcagua', capacity: 2, rsvps: [R.Javier, R.Tomás] },
    { id: 'e3', title: 'Corrida solidaria Andesur 5K', date: iso(shift(9)), time: '08:00', place: 'Parque Inés de Suárez', capacity: 40, rsvps: [R.Matías, R.Antonia, R.Fernanda, R.Patricio] },
    { id: 'e4', title: 'Cierre de trimestre', date: iso(shift(-3)), time: '18:00', place: 'Terraza', capacity: 50, rsvps: [R.Mónica, R.Carolina] },
  ];

  const places = [
    { id: 'p1', name: 'Café Tostado', type: 'Café', img: 'img/p1.webp', lat: -33.4251, lng: -70.6126, note: 'Café de especialidad y queques' },
    { id: 'p2', name: 'Sushi Kintsugi', type: 'Comida', img: 'img/p2.webp', lat: -33.4293, lng: -70.6069, note: 'Menú ejecutivo $7.900' },
    { id: 'p3', name: 'Picada Doña Rosa', type: 'Comida', img: 'img/p3.webp', lat: -33.4217, lng: -70.6088, note: 'Empanadas y menú del día' },
    { id: 'p4', name: 'Verde Salad Bar', type: 'Comida', img: 'img/p4.webp', lat: -33.4274, lng: -70.6162, note: 'Ensaladas armadas a tu gusto' },
    { id: 'p5', name: 'El Carro Sanguchero', type: 'Comida', img: 'img/p5.webp', lat: -33.4205, lng: -70.6159, note: 'Food truck junto a la plaza' },
    { id: 'p6', name: 'Cevichería Lima 1', type: 'Comida', img: 'img/p6.webp', lat: -33.4318, lng: -70.614, note: 'Cocina peruana' },
    { id: 'p7', name: 'Farmacia del Barrio', type: 'Farmacia', img: '', lat: -33.4255, lng: -70.608, note: 'Abierta hasta las 22:00' },
    { id: 'p8', name: 'Cajero automático', type: 'Banco', img: '', lat: -33.4283, lng: -70.61, note: 'Dentro del supermercado' },
  ];

  const messages = [
    { id: 'm1', to: R.Camila, from: R.Patricio, subject: 'Tu bloque de turno de diciembre', body: 'Hola Camila, quedaste en el bloque de 08:00 a 12:00 la semana del 28. Si necesitas cambiarlo, avísame antes del viernes.', date: iso(shift(0)), read: false },
    { id: 'm2', to: R.Camila, from: R.Patricio, subject: 'Felicitaciones por el cierre de inventario', body: 'El inventario cuadró al 100 %. Gracias por el orden y la paciencia con el equipo de bodega.', date: iso(shift(-4)), read: true },
    { id: 'm3', to: R.Camila, from: R.Patricio, subject: 'Documentos de vacaciones', body: 'Tus vacaciones de febrero quedaron aprobadas. El comprobante está en Personas.', date: iso(shift(-11)), read: true },
    { id: 'm4', to: R.Diego, from: R.Patricio, subject: 'Reporte semanal', body: 'Diego, ¿puedes sumar al reporte el indicador de despachos a tiempo por comuna?', date: iso(shift(-2)), read: true },
  ];

  const posts = [
    { id: 'w1', author: R.Carolina, text: 'Recordatorio: este viernes cerramos la encuesta de clima. ¡Son 5 minutos y nos ayudan mucho!', date: new Date(Date.now() - 36e5 * 2).toISOString() },
    { id: 'w2', author: R.Matías, text: 'Dejé en la cocina un queque de plátano por mi cumpleaños adelantado. Sírvanse, que alcanza para todos.', date: new Date(Date.now() - 36e5 * 5).toISOString() },
    { id: 'w3', author: R.Camila, text: '¿Alguien tiene el cargador USB-C que quedó en la sala Aconcagua? Es de recepción.', date: new Date(Date.now() - 36e5 * 26).toISOString() },
    { id: 'w4', author: R.Tomás, text: 'Hoy salieron 214 despachos y todos a tiempo. Gracias, equipo de ruta.', date: new Date(Date.now() - 36e5 * 30).toISOString() },
  ];

  window.SMARTCORP_SEED = () => JSON.parse(JSON.stringify({ companies: [company], users, news, events, places, messages, posts }));
  window.SMARTCORP_RUT = { dv, fmt };
})();
