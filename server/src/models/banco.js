/* Banco de proyectos de ricorp.cl (SPEC-75): una suscripción por usuario. El acceso a los repos se
   decide SOLO acá, en el server (RN-02), a partir de `status`. */
import mongoose from 'mongoose';

const { Schema } = mongoose;
const ObjectId = Schema.Types.ObjectId;
const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

/* pending = pidió suscribirse y aún no paga; active = acceso; inactive = pausada/cancelada/quitada. */
export const BANCO_STATUSES = ['pending', 'active', 'inactive'];
export const GITHUB_STATES = ['none', 'invited', 'removed', 'error'];

const BancoSubscriptionSchema = new Schema(
  {
    userId: { type: ObjectId, required: true, unique: true },
    status: { type: String, enum: BANCO_STATUSES, default: 'pending' },
    /* Quién decidió el estado vigente: Mercado Pago (webhook) o Pedro a mano (admin). */
    source: { type: String, enum: ['mp', 'admin'], default: 'mp' },
    githubUsername: String,
    /* Cobro en el proveedor de pagos (hoy Mercado Pago Suscripciones; mañana Whop): id externo de la
       suscripción, su último estado en el proveedor y el link de pago. Ver lib/bancoPaymentProvider.js. */
    billing: { provider: String, externalId: String, status: String, checkoutUrl: String, updatedAt: Date },
    activeSince: Date,
    inactiveSince: Date,
    /* Notificaciones ya procesadas (x-request-id o id del evento): RN-04, idempotencia. Se guardan
       las últimas 50. */
    processedEvents: { type: [String], default: [] },
    github: {
      state: { type: String, enum: GITHUB_STATES, default: 'none' },
      /* Usuario al que se dio acceso (para quitarlo aunque después cambie su usuario). */
      grantedTo: String,
      repos: [{ _id: false, repo: String, result: String }],
      error: String,
      at: Date,
    },
  },
  { timestamps: true }
);
BancoSubscriptionSchema.index({ 'billing.externalId': 1 }, { sparse: true });
export const BancoSubscription = model('BancoSubscription', BancoSubscriptionSchema);

/* Posts del Banco (catálogo en Mongo, editable desde /banco/admin). Público: todo menos `repo` y
   `fullVideoUrl`, que solo salen por el endpoint de suscriptores (RN-02). `body` es markdown escrito por
   el superadmin (contenido de confianza: admite HTML, p.ej. el diagrama SVG). */
const PersonaSchema = new Schema({ rol: String, uso: String }, { _id: false });
const BancoPostSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    subtitle: String,
    cover: String,
    body: { type: String, default: '' },
    personas: { type: [PersonaSchema], default: [] },
    demoUrl: String,
    /* 'owner/nombre' en GitHub: al suscriptor activo se le invita como colaborador de solo lectura. */
    repo: String,
    /* Reel vertical 9:16, público (archivo en client/public/banco/videos/ o YouTube Shorts). */
    reelUrl: String,
    reelPoster: String,
    /* Video completo 16:9: SOLO suscriptores. URL de YouTube «no listado». */
    fullVideoUrl: String,
    published: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
    publishedAt: Date,
  },
  { timestamps: true }
);
BancoPostSchema.index({ published: 1, order: 1 });
export const BancoPost = model('BancoPost', BancoPostSchema);

export const BANCO_MODELS = [BancoSubscription, BancoPost];
