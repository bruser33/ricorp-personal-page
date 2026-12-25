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
    /* Último estado del preapproval en Mercado Pago (pending | authorized | paused | cancelled). */
    mp: { preapprovalId: String, status: String, initPoint: String, updatedAt: Date },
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
BancoSubscriptionSchema.index({ 'mp.preapprovalId': 1 }, { sparse: true });
export const BancoSubscription = model('BancoSubscription', BancoSubscriptionSchema);

export const BANCO_MODELS = [BancoSubscription];
