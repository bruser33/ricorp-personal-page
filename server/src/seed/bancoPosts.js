/* Seed del Banco de proyectos (SPEC-75): crea los posts que falten, por slug. NUNCA pisa un post que ya
   existe (lo que Pedro edite en /banco/admin manda). Lo llama index.js al arrancar y `npm run seed:banco`. */
import { readFileSync } from 'node:fs';
import { BancoPost } from '../models/index.js';

const md = (name) => readFileSync(new URL(`./banco/${name}`, import.meta.url), 'utf8');

export const BANCO_SEED = () => [
  {
    slug: 'hambai-pos',
    title: 'Hambai POS: un punto de venta en el celular, por dentro',
    subtitle: 'Nació en 2016 con Ionic + PHP; hoy es MERN con capas, Atomic Design y SOLID. Así está construido.',
    cover: '/banco/capturas/hambai-pos/portada-post.webp',
    body: md('hambai-pos.md'),
    personas: [
      { rol: 'Cajero/a', uso: 'Vende en el mesón desde el celular o una tablet.' },
      { rol: 'Jefe/a de tienda', uso: 'Controla precios, descuentos y el stock bajo.' },
      { rol: 'Dueño/a', uso: 'Revisa las ventas del día y gestiona a su equipo.' },
    ],
    demoUrl: '/banco/hambai-pos/demo/',
    repo: 'bruser33/hambai-pos',
    reelUrl: '/banco/videos/hambai-pos-reel.mp4',
    reelPoster: '/banco/videos/hambai-pos-reel-poster.webp',
    fullVideoUrl: '',
    published: true,
    order: 1,
    publishedAt: new Date('2026-12-25T12:00:00-03:00'),
  },
  {
    slug: 'styluxe',
    title: 'Styluxe: belleza a domicilio en web, móvil y API, por dentro',
    subtitle: 'Nació en 2021 como «BarberApp», en bocetos; hoy es un monorepo MERN con React, React Native y un dominio compartido.',
    cover: '/banco/capturas/styluxe/portada-post.webp',
    body: md('styluxe.md'),
    personas: [
      { rol: 'Clienta/e', uso: 'Busca profesionales certificados, reserva servicio, día y hora, y califica.' },
      { rol: 'Profesional', uso: 'Sube sus títulos, fija tarifas, acepta solicitudes y ve sus ganancias (90 %).' },
      { rol: 'Equipo Styluxe', uso: 'Aprueba certificaciones y ve reservas y la comisión del 10 %.' },
    ],
    demoUrl: '/banco/styluxe/demo/',
    // Vacío hasta subir bruser33/styluxe a GitHub: con repo, cada suscriptor recibiría una invitación a un repo que aún no existe.
    repo: '',
    reelUrl: '',
    reelPoster: '',
    fullVideoUrl: '',
    published: true,
    order: 2,
    publishedAt: new Date('2026-12-26T12:00:00-03:00'),
  },
  // Proyectos sin reel ni video completo aún. `repo` vacío por lo mismo que Styluxe: hasta subir cada repo a
  // GitHub, con repo cada suscriptor recibiría una invitación a un repo que todavía no existe.
  ...[
    {
      slug: 'haru',
      title: 'Haru: trabajos por hora con negociación, cronómetro y comisión, por dentro',
      subtitle: 'Fue mi empresa en 2021 con React Native y Firebase; hoy es un monorepo MERN con app, panel y un dominio compartido.',
      personas: [
        { rol: 'Quien contrata', uso: 'Busca servicios cerca, contrata o negocia, sigue el cronómetro, paga y califica.' },
        { rol: 'Quien ofrece', uso: 'Publica servicios, responde solicitudes, inicia y termina el servicio y cobra.' },
        { rol: 'Equipo Haru', uso: 'Modera servicios, define comisiones y tolerancia y revisa reportes.' },
      ],
    },
    {
      slug: 'smartcorp',
      title: 'SmartCorp: la intranet que cabe en el bolsillo',
      subtitle: 'De una app Android finalista de TuApp 2014 a un monorepo con React Native, React y Node que comparte sus reglas en un solo paquete',
      personas: [
        { rol: 'Colaborador/a', uso: 'Lee noticias, publica en el muro, confirma eventos, recibe mensajes de gerencia y ve dónde almorzar.' },
        { rol: 'Gerente', uso: 'Registra la empresa, invita al equipo, publica, envía mensajes por persona o área y modera.' },
      ],
    },
    {
      slug: 'eventus-24',
      title: 'Eventus 24: qué hacer hoy en tu ciudad',
      subtitle: 'Una cartelera de eventos con asistentes, organizadores y moderación, en web y en el teléfono',
      personas: [
        { rol: 'Asistente', uso: 'Ve qué hay hoy y esta semana en su ciudad, da me gusta, marca «Asistiré» y lo agrega a su calendario.' },
        { rol: 'Organizador/a', uso: 'Publica eventos con fecha, lugar, precio y aforo, y ve sus me gusta y asistentes.' },
        { rol: 'Moderador/a', uso: 'Aprueba o rechaza con motivo cada evento nuevo antes de que llegue a la cartelera.' },
      ],
    },
    {
      slug: 'vendifood',
      title: 'Vendifood: los restaurantes de tu barrio, sin intermediarios',
      subtitle: 'Pedidos con retiro o despacho, panel para el local y app para el repartidor, en web y en el teléfono',
      personas: [
        { rol: 'Cliente', uso: 'Ve los locales cercanos, arma su pedido, elige retiro o despacho y sigue su estado.' },
        { rol: 'Local', uso: 'Acepta o rechaza pedidos, los marca listos, ve las ventas del día y pausa platos agotados.' },
        { rol: 'Repartidor', uso: 'Toma un despacho listo, ve el trayecto y lo marca entregado.' },
      ],
    },
    {
      slug: 'trackeo-vehicular',
      title: 'PanelMaps: dónde está cada vehículo y por dónde anduvo',
      subtitle: 'Trackeo de flota en vivo, recorridos por día, puntos de control y alertas, en la web y en el teléfono del conductor',
      personas: [
        { rol: 'Administrador/a de flota', uso: 'Ve todo y mantiene vehículos, choferes, usuarios y puntos de control; genera la llave del GPS.' },
        { rol: 'Operario/a de monitoreo', uso: 'Sigue la flota «En vivo», busca por fechas, reproduce recorridos y los exporta a CSV.' },
        { rol: 'Propietario/a', uso: 'Ve solo sus vehículos y sus recorridos.' },
        { rol: 'Conductor/a', uso: 'Toca «Iniciar viaje» en su teléfono y su GPS llega al panel, aunque se quede sin datos un rato.' },
      ],
    },
    {
      slug: 'mrci-analisis-contable',
      title: 'MRCI Análisis: el comparativo de nómina que se cierra en la reunión',
      subtitle: 'Una app para vendedores en terreno que muestra, con números que cuadran, cuánto ahorra una empresa si le administran las remuneraciones',
      personas: [
        { rol: 'Vendedor/a en terreno', uso: 'Elige el contacto, ingresa la nómina y genera el comparativo con el ahorro y su comisión.' },
        { rol: 'Gerencia comercial', uso: 'Ve el ahorro propuesto, el ranking y el embudo, y mantiene las constantes legales y el equipo.' },
        { rol: 'Prospecto', uso: 'Recibe un informe que muestra en un minuto cuánto ahorra su empresa.' },
      ],
    },
  ].map((p, i) => ({
    ...p,
    cover: `/banco/capturas/${p.slug}/portada-post.webp`,
    body: md(`${p.slug}.md`),
    demoUrl: `/banco/${p.slug}/demo/`,
    repo: '',
    reelUrl: '',
    reelPoster: '',
    fullVideoUrl: '',
    published: true,
    order: 3 + i,
    publishedAt: new Date('2026-12-26T12:00:00-03:00'),
  })),
];

export async function seedBancoPosts(posts = BANCO_SEED()) {
  let created = 0;
  for (const p of posts) {
    const r = await BancoPost.updateOne({ slug: p.slug }, { $setOnInsert: p }, { upsert: true });
    created += r.upsertedCount || 0;
  }
  return { created };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { default: mongoose } = await import('mongoose');
  await import('dotenv/config');
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/pagina_personal');
  console.log('[seed:banco]', await seedBancoPosts());
  await mongoose.disconnect();
}
