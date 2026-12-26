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
