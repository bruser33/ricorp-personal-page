/* Modelo de datos de la agenda (SPEC-32), pensado multi-negocio: WS Style es UN
   Business; todo lo del negocio lleva businessId y sus índices empiezan por él.
   User, Professional y SlotLock son globales a propósito (ver la tabla
   "Modelo de datos y consideraciones para escalar" de la spec). */
import mongoose from 'mongoose';
import { LOYALTY_MODELS } from './loyalty.js';

const { Schema } = mongoose;
const ObjectId = Schema.Types.ObjectId;

const PointSchema = new Schema(
  { type: { type: String, enum: ['Point'], default: 'Point' }, coordinates: { type: [Number], default: undefined } },
  { _id: false }
);

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

/* ─── Negocio */
const BusinessSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true },
    name: String,
    timezone: { type: String, default: 'America/Santiago' },
    currency: { type: String, default: 'CLP' },
    address: { street: String, city: String, region: String },
    location: PointSchema,
    /* weekday ISO 1..7; opens/closes null = cerrado. SPEC-34 RN-05: un día puede tener
       varios rangos (una entrada por rango, p.ej. 10–14 y 15–20). */
    publicDetailsVersion: String,
    hours: [{ _id: false, weekday: Number, opens: String, closes: String }],
    /* Feriados / cierres del local: fechas locales 'YYYY-MM-DD' (una entrada por día; un
       cierre de varios días comparte `groupId`). */
    closures: [{ date: String, reason: String, groupId: String }],
    contact: { whatsapp: String, phone: String },
    policies: [{ _id: false, title: String, text: String }],
    settings: {
      slotMinutes: { type: Number, default: 15 },
      minLeadMinutes: { type: Number, default: 120 },
      horizonDays: { type: Number, default: 30 },
      cancelUntilMinutes: { type: Number, default: 180 },
      confirmWithinMinutes: { type: Number, default: 12 * 60 },
      maxActivePerCustomer: { type: Number, default: 2 },
      /* SPEC-33 RN-12 / SPEC-34 RN-08: vigencia de una invitación del barbero. */
      inviteTtlHours: { type: Number, default: 24 },
      /* SPEC-54: lista de espera de días llenos (encendida por defecto; ausente = encendida). */
      waitlistEnabled: { type: Boolean, default: true },
    },
    /* SPEC-53: avisos por WhatsApp. `reminder`: 2h | 4h | 1d (el día anterior, 18:00) | 2d | off.
       Las credenciales de Meta NUNCA viven acá (server/.env). */
    whatsapp: {
      confirmEnabled: { type: Boolean, default: true },
      reminder: { type: String, enum: ['2h', '4h', '1d', '2d', 'off'], default: '1d' },
      /* CB-07: plantillas ya avisadas como no aprobadas (un solo aviso por plantilla). */
      templateAlerts: { type: [String], default: undefined },
      /* CB-08: Meta respondió 401 con el token actual (se limpia con el próximo envío exitoso). */
      authFailedAt: Date,
    },
    /* SPEC-34 RN-08: formas de pago habilitadas. Las credenciales NUNCA viven acá (server/.env). */
    payments: {
      onlineEnabled: { type: Boolean, default: false },
      localEnabled: { type: Boolean, default: true },
    },
    /* SPEC-56: seña por transferencia al reservar. Los datos bancarios NO son públicos (RN-08):
       nunca van al catálogo, al JSON-LD ni al HTML prerenderizado. */
    deposit: {
      enabled: { type: Boolean, default: false },
      kind: { type: String, enum: ['fixed', 'percent'], default: 'fixed' },
      fixedCLP: { type: Number, default: 5000 },
      percent: { type: Number, default: 30 },
      appliesTo: { type: String, enum: ['all', 'new', 'no_show'], default: 'new' },
      minutes: { type: Number, enum: [15, 30, 60], default: 30 },
      bank: {
        holder: String,
        rut: String,
        bank: String,
        accountType: { type: String, enum: ['corriente', 'vista', 'rut', 'ahorro'] },
        accountNumber: String,
        email: String,
      },
    },
    /* SPEC-60: venta de gift cards en línea (apagada por defecto) y vigencia por defecto en meses. */
    giftCards: {
      onlineEnabled: { type: Boolean, default: false },
      validityMonths: { type: Number, default: 12 },
    },
  },
  { timestamps: true }
);
BusinessSchema.index({ location: '2dsphere' }, { sparse: true });
export const Business = model('Business', BusinessSchema);

/* ─── Profesional: independiente del negocio (en Styluxe trabaja solo o en varios). */
const ProfessionalSchema = new Schema(
  {
    userId: { type: ObjectId, ref: 'User', index: true },
    displayName: { type: String, required: true },
    specialty: String,
    phone: String,
    email: String,
    photos: [String],
    bio: String,
    categories: { type: [String], default: ['barberia'] },
    homeService: {
      enabled: { type: Boolean, default: false },
      surchargeCLP: { type: Number, default: 0 },
      radiusKm: { type: Number, default: 0 },
      travelBufferMin: { type: Number, default: 30 },
    },
    baseLocation: PointSchema,
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    /* SPEC-33: registro del barbero. Sin términos aceptados el registro está incompleto
       (p.ej. recién llegado de Facebook, falta el celular). */
    termsAcceptedAt: Date,
    /* Llegó de Facebook sin email (CB-13): no puede enviar a revisión hasta verificar el correo. */
    emailCheckRequired: { type: Boolean, default: false },
  },
  { timestamps: true }
);
export const Professional = model('Professional', ProfessionalSchema);

/* Aprobación por negocio. */
const MembershipSchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    professionalId: { type: ObjectId, required: true },
    role: { type: String, enum: ['owner', 'admin', 'member'], default: 'member' },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'suspended'], default: 'pending' },
    order: { type: Number, default: 0 },
    /* Motivo del rechazo/suspensión (lo ve el barbero) y cuándo envió su perfil a revisión. */
    reason: String,
    submittedAt: Date,
    decidedAt: Date,
  },
  { timestamps: true }
);
MembershipSchema.index({ businessId: 1, professionalId: 1 }, { unique: true });
export const Membership = model('Membership', MembershipSchema);

/* SPEC-51: categoría de la carta (Barbería, Decoloración capilar…). `note` = texto bajo el título del grupo
   (landing y reserva). `slug` = id de la categoría en services.json. */
const ServiceCategorySchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    slug: { type: String, required: true },
    name: { type: String, required: true },
    note: { type: String, default: '' },
    order: { type: Number, default: 0 },
  },
  { timestamps: true }
);
ServiceCategorySchema.index({ businessId: 1, slug: 1 }, { unique: true });
export const ServiceCategory = model('ServiceCategory', ServiceCategorySchema);
/* SPEC-51 RN-01: un servicio sin categoría se muestra en "Barbería". */
export const DEFAULT_CATEGORY = { slug: 'barberia', name: 'Barbería' };

/* professionalId null = carta del local. `slug` = id de services.json. */
const ServiceSchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    professionalId: { type: ObjectId, default: null },
    slug: { type: String, required: true },
    name: { type: String, required: true },
    description: String,
    priceCLP: { type: Number, required: true },
    durationMin: { type: Number, required: true },
    homeServiceAllowed: { type: Boolean, default: true },
    active: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    /* SPEC-51: categoría (null = "Barbería", RN-01). */
    categoryId: { type: ObjectId, default: null },
    /* SPEC-34 RN-04: un servicio con citas no se borra, se archiva (deja de ofrecerse). */
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
ServiceSchema.index({ businessId: 1, slug: 1 }, { unique: true });
export const Service = model('Service', ServiceSchema);

const ProfessionalServiceSchema = new Schema({
  businessId: { type: ObjectId, required: true },
  professionalId: { type: ObjectId, required: true },
  serviceId: { type: ObjectId, required: true },
  priceCLP: Number,
  durationMin: Number,
});
ProfessionalServiceSchema.index({ businessId: 1, professionalId: 1, serviceId: 1 }, { unique: true });
export const ProfessionalService = model('ProfessionalService', ProfessionalServiceSchema);

const AvailabilityRuleSchema = new Schema({
  businessId: { type: ObjectId, required: true },
  professionalId: { type: ObjectId, required: true },
  weekday: { type: Number, min: 1, max: 7, required: true },
  start: { type: String, required: true },
  end: { type: String, required: true },
});
AvailabilityRuleSchema.index({ businessId: 1, professionalId: 1, weekday: 1 });
export const AvailabilityRule = model('AvailabilityRule', AvailabilityRuleSchema);

const TimeOffSchema = new Schema({
  businessId: { type: ObjectId, required: true },
  professionalId: { type: ObjectId, required: true },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  reason: String,
});
TimeOffSchema.index({ businessId: 1, professionalId: 1, startsAt: 1 });
export const TimeOff = model('TimeOff', TimeOffSchema);

/* ─── Personas: globales (la misma persona en WS Style y en un futuro Styluxe). */
const IdentitySchema = new Schema(
  {
    provider: { type: String, enum: ['email', 'facebook', 'google'], required: true },
    providerUserId: String,
    passwordHash: String,
    linkedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);
const UserSchema = new Schema(
  {
    email: { type: String, lowercase: true, trim: true },
    emailVerified: { type: Boolean, default: false },
    name: String,
    phoneE164: String,
    /* SPEC-53 RN-02: consentimiento para recibir avisos por WhatsApp (aceptado o rechazado, cuándo,
       a qué teléfono y desde dónde: reserva | cuenta | whatsapp). */
    whatsappOptIn: { accepted: Boolean, at: Date, phoneE164: String, source: String },
    roles: { type: [String], default: ['client'] },
    identities: [IdentitySchema],
    status: { type: String, enum: ['active', 'deleted'], default: 'active' },
    deletedAt: Date,
  },
  { timestamps: true }
);
UserSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
UserSchema.index(
  { 'identities.provider': 1, 'identities.providerUserId': 1 },
  { unique: true, partialFilterExpression: { 'identities.providerUserId': { $type: 'string' } } }
);
export const User = model('User', UserSchema);

/* Sesiones y tokens de un solo uso (verificar email, recuperar contraseña,
   vincular Facebook). Solo se guarda el hash del token. */
const AuthTokenSchema = new Schema(
  {
    type: { type: String, enum: ['session', 'verify_email', 'reset_password', 'fb_link', 'fb_email', 'gg_link'], required: true },
    tokenHash: { type: String, required: true, unique: true },
    userId: { type: ObjectId, default: null },
    expiresAt: { type: Date, required: true },
    usedAt: Date,
    data: Schema.Types.Mixed,
  },
  { timestamps: true }
);
AuthTokenSchema.index({ userId: 1, type: 1 });
export const AuthToken = model('AuthToken', AuthTokenSchema);

/* Datos del cliente POR negocio (separados del User global). */
const CustomerProfileSchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    userId: { type: ObjectId, required: true },
    notes: String,
    counters: { appointments: { type: Number, default: 0 }, noShows: { type: Number, default: 0 } },
  },
  { timestamps: true }
);
CustomerProfileSchema.index({ businessId: 1, userId: 1 }, { unique: true });
export const CustomerProfile = model('CustomerProfile', CustomerProfileSchema);

/* ─── Citas */
export const STATUSES = [
  'pendiente_pago',
  /* SPEC-56: esperando que el cliente suba el comprobante de la seña (ocupa la hora). */
  'pendiente_sena',
  'pendiente',
  'invitacion_enviada',
  'confirmada',
  'propuesta_cambio',
  'en_curso',
  'terminada',
  'cancelada',
  'expirada',
  'no_asistio',
];
/* Estados que ocupan agenda (RN-02). */
export const BLOCKING = ['pendiente', 'pendiente_pago', 'pendiente_sena', 'invitacion_enviada', 'confirmada', 'propuesta_cambio', 'en_curso'];
export const FINAL = ['terminada', 'cancelada', 'expirada', 'no_asistio'];

/* SPEC-56: estados de la seña. `anulada` = el cliente cambió a pagar en línea (CB-08). */
export const DEPOSIT_STATUSES = ['por_pagar', 'en_revision', 'confirmada', 'rechazada', 'vencida', 'por_devolver', 'devuelta', 'anulada'];
/* Señas que aún pueden cambiar: su referencia tiene que ser única entre ellas (RN-03). */
export const DEPOSIT_OPEN = ['por_pagar', 'en_revision'];

/* SPEC-70 RN-07: registro del reparto de un pago con Fintoc Split (se congela al aprobar). */
const SPLIT_SCHEMA = new Schema(
  {
    provider: String,
    mode: String,
    checkoutSessionId: String,
    paymentIntentId: String,
    paymentType: String,
    platformEntityId: String,
    platformReceiver: String,
    rootEntityId: String,
    percent: Number,
    platformCLP: Number,
    sellerCLP: Number,
    fintocFeeCLP: { type: Number, default: null },
    reversedAt: Date,
  },
  { _id: false }
);

const AppointmentSchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    professionalId: { type: ObjectId, required: true },
    customerUserId: { type: ObjectId, default: null },
    customerSnapshot: { name: String, phoneE164: String, email: String },
    serviceSnapshot: { serviceId: ObjectId, slug: String, name: String, priceCLP: Number, durationMin: Number },
    professionalSnapshot: { displayName: String, phone: String },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    location: {
      kind: { type: String, enum: ['shop', 'home'], default: 'shop' },
      address: { street: String, commune: String, details: String, formatted: String },
      point: PointSchema,
      distanceKm: Number,
      travelBufferMin: { type: Number, default: 0 },
    },
    pricing: {
      priceCLP: Number,
      surchargeCLP: { type: Number, default: 0 },
      totalCLP: Number,
      platformFeeRate: { type: Number, default: 0 },
      platformFeeCLP: { type: Number, default: 0 },
      /* SPEC-38: desglose congelado. `feesIncluded` = la administración y el procesamiento se SUMAN
         al total del cliente (sin él, cita antigua: total = servicio + domicilio y la comisión era
         interna). `barberCLP` = ganancia del barbero (servicio + domicilio). Tarifa de servicio que ve el
         cliente = platformFeeCLP + paymentFeeCLP (`serviceFeeCLP`), igual en el local o en línea. */
      barberCLP: Number,
      paymentMethod: String,
      paymentFeeRate: { type: Number, default: 0 },
      paymentFeeVat: Boolean,
      paymentFeeCLP: { type: Number, default: 0 },
      feesIncluded: Boolean,
      serviceFeeCLP: Number,
    },
    /* method: local | online (SPEC-35, Mercado Pago).
       status: pendiente | cobrado | pago_pendiente (terminó sin cobrar, SPEC-33 RN-10) — pago en el local;
       pendiente | en_proceso | rechazado | pagado | reembolso_pendiente | reembolsado | contracargo — en línea.
       Los ids de Mercado Pago no son secretos; el access token nunca se guarda en la BD. */
    payment: {
      method: { type: String, default: 'local' },
      status: { type: String, default: 'pendiente' },
      collectedAt: Date,
      /* SPEC-56: monto cobrado en el local (total − seña confirmada al momento de cobrar). */
      collectedCLP: Number,
      /* SPEC-35: inicio de la retención (RN-03) y datos del pago en línea. */
      holdStartedAt: Date,
      preferenceId: String,
      attempts: { type: Number, default: 0 },
      mpPaymentId: String,
      mpStatus: String,
      paidAt: Date,
      refundedAt: Date,
      refundError: String,
      refundInFlight: Boolean,
      lastError: String,
      /* CB-08: pagos aprobados de más (dos pestañas) → a reembolsar. */
      duplicates: {
        type: [{ _id: false, provider: String, mpPaymentId: String, amountCLP: Number, status: String, refundError: String, refundInFlight: Boolean, refundId: String, refundFailures: Number, paymentType: String, refundedAt: Date, paidAt: Date, mpFeeCLP: Number, mpNetCLP: Number, taxModel: String, taxDoc: { kind: String, number: String, provider: String, at: Date } }],
        default: undefined,
      },
      /* SPEC-37: comisión y neto recibido de Mercado Pago (del API, no del webhook), contracargo,
         forma de cobro en el local y respaldo tributario. `taxModel` = el TaxDocumentProvider
         vigente cuando se aprobó/cobró (la rendición separa los tramos si cambia a mitad de mes).
         `taxDoc`: UN solo respaldo por venta (voucher_mp | boleta_sii). */
      mpFeeCLP: Number,
      mpNetCLP: Number,
      mpPaymentType: String,
      chargebackAt: Date,
      localMethod: { type: String, enum: ['efectivo', 'transferencia', 'tarjeta'] },
      taxModel: String,
      taxDoc: { kind: { type: String, enum: ['voucher_mp', 'boleta_sii'] }, number: String, provider: String, at: Date, byUserId: ObjectId, taxRecordId: ObjectId },
      /* SPEC-70: proveedor del pago en línea ('fintoc' | 'mercadopago'; ausente = Mercado Pago, pagos
         de SPEC-35). Con Fintoc, `mpPaymentId` guarda el id del Payment Intent (pi_…) y `preferenceId`
         no se usa. Estado nuevo 'reembolso_en_curso' (reembolso pedido a Fintoc, sin confirmar). */
      provider: String,
      fintoc: { checkoutSessionId: String, sentSplit: Schema.Types.Mixed, refundId: String, refundStatus: String, refundAttempts: Number },
      /* RN-07: reparto real congelado al aprobar. Un cambio posterior de receptor o porcentaje no lo reescribe. */
      split: { type: SPLIT_SCHEMA, default: undefined },
      /* RN-09: disputa (contracargo de tarjeta) informada por Fintoc. */
      dispute: { status: String, deadline: Date, updatedAt: Date },
      /* RN-19: folio de la boleta manual emitida (desnormalizado desde TaxRecord para "Mis citas"). */
      receipt: { boletaFolio: String },
    },
    /* SPEC-56: seña por transferencia. Monto y plazo congelados al reservar. El comprobante vive
       en el almacenamiento de objetos (lib/receipts.js): acá solo sus metadatos. */
    deposit: {
      type: new Schema(
        {
          amountCLP: Number,
          reference: String,
          status: { type: String, enum: DEPOSIT_STATUSES },
          deadlineAt: Date,
          receipt: { key: String, contentType: String, size: Number, hash: String, kind: String, uploadedAt: Date, purgedAt: Date },
          reviewedAt: Date,
          reviewedByUserId: ObjectId,
          rejectReason: String,
          confirmedAt: Date,
          refundDueAt: Date,
          refundedAt: Date,
          refundedByUserId: ObjectId,
        },
        { _id: false }
      ),
      default: undefined,
    },
    /* Invitación del barbero (SPEC-33 RN-12): el token va en el link que se manda por WhatsApp. */
    invite: { token: String, sentAt: Date },
    /* SPEC-53: links "Ver o cancelar mi cita" de los WhatsApp. Solo el hash del token (cada
       mensaje lleva el suyo); permiten ver y cancelar sin sesión, nada más. */
    guestTokens: { type: [{ _id: false, hash: String, at: Date }], default: undefined },
    note: String,
    /* SPEC-59: referencia de estilo. Del catálogo se congela el nombre (RN-05); la foto propia
       del cliente es un id de GridFS (nunca el binario). `clientPhotoState` explica por qué ya
       no está: quitada por el local, expirada (90 días) o borrada con la cuenta. */
    reference: {
      styleId: ObjectId,
      styleName: String,
      stylePhotoId: String,
      clientPhotoId: String,
      clientPhotoState: { type: String, enum: ['removed', 'expired', 'deleted'] },
      clientPhotoChangedAt: Date,
    },
    status: { type: String, enum: STATUSES, required: true },
    /* Pendiente: hasta cuándo puede confirmar el barbero (RN-11). */
    expiresAt: Date,
    proposal: {
      startsAt: Date,
      endsAt: Date,
      by: String,
      fromStatus: String,
      expiresAt: Date,
      createdAt: Date,
    },
    history: [
      {
        _id: false,
        at: { type: Date, required: true },
        from: String,
        to: String,
        by: String,
        byUserId: ObjectId,
        reason: String,
      },
    ],
    source: { type: String, enum: ['web', 'pro_invite', 'pro_direct', 'admin'], default: 'web' },
    /* SPEC-58 RN-04: canal de la reserva web (utm_source normalizado, "directo" sin UTM). Se fija al crear la cita
       y no cambia. Las citas pro_invite/admin no lo llevan. Nunca se muestra al cliente. */
    origin: { type: String, maxlength: 40 },
    idempotencyKey: String,
    /* SPEC-60: gift card aplicada a la cita. `amountCLP` = descuento sobre el total (lo que no se
       cobra); `debitCLP` = lo que se descontó del saldo de la tarjeta (vuelve si la cita se cae).
       status: reservada (al crear) → confirmada (pagada en línea o terminada) | revertida. */
    giftCard: {
      giftCardId: ObjectId,
      code: String,
      from: String,
      kind: String,
      amountCLP: Number,
      debitCLP: Number,
      status: { type: String, enum: ['reservada', 'confirmada', 'revertida'] },
      appliedAt: Date,
      confirmedAt: Date,
      revertedAt: Date,
    },
  },
  /* optimisticConcurrency: dos pestañas (o cliente y barbero) que cambian la misma
     cita a la vez → la segunda falla con VersionError → 409 (CB-14). */
  { timestamps: true, optimisticConcurrency: true }
);
AppointmentSchema.index({ businessId: 1, professionalId: 1, startsAt: 1 });
AppointmentSchema.index({ businessId: 1, customerUserId: 1, startsAt: -1 });
AppointmentSchema.index({ businessId: 1, status: 1, expiresAt: 1 });
AppointmentSchema.index(
  { customerUserId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
AppointmentSchema.index({ 'location.point': '2dsphere' }, { sparse: true });
/* SPEC-56 RN-03: referencia única entre las señas no finalizadas. */
AppointmentSchema.index(
  { businessId: 1, 'deposit.reference': 1 },
  { unique: true, name: 'sena_referencia_abierta', partialFilterExpression: { 'deposit.status': { $in: ['por_pagar', 'en_revision'] } } }
);
AppointmentSchema.index({ businessId: 1, 'deposit.status': 1 }, { sparse: true });
/* SPEC-37: un folio de boleta SII respalda una sola venta. */
AppointmentSchema.index(
  { businessId: 1, 'payment.taxDoc.number': 1 },
  { unique: true, name: 'boleta_unica', partialFilterExpression: { 'payment.taxDoc.kind': 'boleta_sii' } }
);
export const Appointment = model('Appointment', AppointmentSchema);

/* Bloques de 15 min ocupados. El índice único es la garantía de "sin solapes"
   (RN-05): el profesional no puede estar en dos lugares aunque trabaje para dos negocios. */
const SlotLockSchema = new Schema({
  businessId: { type: ObjectId, required: true },
  professionalId: { type: ObjectId, required: true },
  slotStart: { type: Date, required: true },
  appointmentId: { type: ObjectId, required: true, index: true },
  kind: { type: String, enum: ['main', 'proposal'], default: 'main' },
});
SlotLockSchema.index({ professionalId: 1, slotStart: 1 }, { unique: true });
export const SlotLock = model('SlotLock', SlotLockSchema);

const NotificationSchema = new Schema(
  {
    businessId: ObjectId,
    appointmentId: ObjectId,
    to: String,
    channel: { type: String, default: 'email' },
    template: String,
    status: { type: String, enum: ['sent', 'dry-run', 'failed'] },
    error: String,
  },
  { timestamps: true }
);
export const Notification = model('Notification', NotificationSchema);

/* Bandeja del panel del barbero (SPEC-33 RN-16). Los correos quedan en Notification. */
const PanelNotificationSchema = new Schema(
  {
    userId: { type: ObjectId, required: true },
    professionalId: ObjectId,
    appointmentId: ObjectId,
    kind: { type: String, required: true },
    title: String,
    body: String,
    readAt: Date,
  },
  { timestamps: true }
);
PanelNotificationSchema.index({ userId: 1, createdAt: -1 });
export const PanelNotification = model('PanelNotification', PanelNotificationSchema);

const PlatformSettingsSchema = new Schema(
  {
    key: { type: String, default: 'default', unique: true },
    /* SPEC-38: administración de la plataforma, cobrada al cliente (fracción: 0.1 = 10 %). */
    defaultPlatformFeeRate: { type: Number, default: 0.1 },
    /* SPEC-38: comisión de Mercado Pago que se traslada al cliente en la tarifa de servicio (0.0319 = 3,19 %)
       y si se le suma el IVA de esa comisión. */
    paymentFeeRate: { type: Number, default: 0.0319 },
    paymentFeeVat: { type: Boolean, default: true },
    paymentProviders: [String],
    /* Migraciones de defaults ya aplicadas (RN-09 de SPEC-38): idempotencia. */
    appliedDefaults: [String],
    defaultsAppliedAt: Date,
    /* SPEC-70: estado del cobro con Fintoc (sin secretos ni datos bancarios: viven en Fintoc).
       `splitUnavailableAt`/`splitError` = latch de RN-03 (split_not_available y errores de split);
       `recipients` = caché del estado de los receptores; `alertedKeys` = alertas ya enviadas (una por evento). */
    fintoc: {
      splitUnavailableAt: Date,
      splitError: String,
      lastSplitCheckAt: Date,
      recipients: Schema.Types.Mixed,
      alertedKeys: [String],
    },
    /* SPEC-70 RN-18: último día (hora de Chile) en que salió el aviso agrupado de boletas atrasadas. */
    taxReminderDay: String,
  },
  { timestamps: true }
);
export const PlatformSettings = model('PlatformSettings', PlatformSettingsSchema);

/* Registro de auditoría del super admin (SPEC-34 RN-09). Solo se inserta: no hay
   endpoint para editarlo ni borrarlo. */
const AuditLogSchema = new Schema(
  {
    businessId: ObjectId,
    actorUserId: { type: ObjectId, required: true },
    actorEmail: String,
    action: { type: String, required: true },
    entity: String,
    entityId: String,
    summary: String,
    before: Schema.Types.Mixed,
    after: Schema.Types.Mixed,
    at: { type: Date, required: true },
  },
  { versionKey: false }
);
AuditLogSchema.index({ businessId: 1, at: -1 });
export const AuditLog = model('AuditLog', AuditLogSchema);

/* SPEC-35: cada notificación de Mercado Pago aplicada. El índice único (pago, estado) es la
   idempotencia: el mismo evento recibido N veces (webhook, conciliación o la página de la
   cita) produce un solo cambio y un solo correo. */
const PaymentEventSchema = new Schema(
  {
    businessId: ObjectId,
    appointmentId: ObjectId,
    provider: { type: String, default: 'mercadopago' },
    mpPaymentId: { type: String, required: true },
    status: { type: String, required: true },
    amount: Number,
    currency: String,
    /* SPEC-60: pago de la compra de una gift card (external_reference = gc:<id>). */
    giftCardId: ObjectId,
    via: { type: String, enum: ['webhook', 'reconcile', 'view'] },
    outcome: String,
  },
  { timestamps: true }
);
PaymentEventSchema.index({ mpPaymentId: 1, status: 1 }, { unique: true });
PaymentEventSchema.index({ appointmentId: 1, createdAt: 1 });
export const PaymentEvent = model('PaymentEvent', PaymentEventSchema);

/* SPEC-53: cola de WhatsApp (confirmación y recordatorio de cada cita). El índice único
   (cita, tipo, hora de la cita) es la garantía de "sin duplicados" (RN-06); un reintento reusa
   el mismo registro. Se borran solos a los 180 días (asunción 10). */
export const WA_STATUSES = ['por_salir', 'enviando', 'enviado', 'entregado', 'leido', 'fallido', 'frenado', 'no_aplica', 'simulado'];
const OutboundMessageSchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    appointmentId: { type: ObjectId, required: true },
    userId: ObjectId,
    kind: { type: String, enum: ['confirmation', 'reminder'], required: true },
    apptStartsAt: { type: Date, required: true },
    channel: { type: String, default: 'whatsapp' },
    template: String,
    /* Teléfono al programarlo; al enviar se usa el vigente del usuario (CB-12). */
    phoneE164: String,
    params: [String],
    renderedText: String,
    sendAt: { type: Date, required: true },
    status: { type: String, enum: WA_STATUSES, default: 'por_salir' },
    attempts: { type: Number, default: 0 },
    leaseUntil: Date,
    lastError: String,
    errorKind: String,
    errorCode: Number,
    reason: String,
    waMessageId: String,
    sentAt: Date,
    deliveredAt: Date,
    readAt: Date,
    failedAt: Date,
    stoppedBy: String,
  },
  { timestamps: true }
);
OutboundMessageSchema.index({ appointmentId: 1, kind: 1, apptStartsAt: 1 }, { unique: true });
OutboundMessageSchema.index({ status: 1, sendAt: 1 });
OutboundMessageSchema.index({ waMessageId: 1 }, { sparse: true });
OutboundMessageSchema.index({ businessId: 1, createdAt: -1 });
OutboundMessageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 });
export const OutboundMessage = model('OutboundMessage', OutboundMessageSchema);

/* SPEC-53: mensajes entrantes ya procesados (Meta reintenta el webhook: idempotencia por id). */
const WaInboundSchema = new Schema(
  { waMessageId: { type: String, required: true, unique: true }, from: String, kind: String },
  { timestamps: true }
);
WaInboundSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });
export const WaInbound = model('WaInbound', WaInboundSchema);
/* ─── SPEC-59: catálogo de estilos (fotos de trabajos) y fotos de referencia de clientes. */
const StyleSchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    photoId: { type: String, required: true },
    name: { type: String, required: true },
    /* Slug de la categoría de servicio (SPEC-51): barberia | decoloracion | ondulacion | tratamientos. */
    category: { type: String, required: true },
    /* Vacío = todos los servicios de su categoría (RN-06). */
    serviceIds: { type: [ObjectId], default: [] },
    uploadedByUserId: { type: ObjectId, required: true },
    /* null = lo subió el super admin; si no, el barbero dueño (RN-08). */
    professionalId: { type: ObjectId, default: null },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);
StyleSchema.index({ businessId: 1, active: 1, order: 1, createdAt: -1 });
StyleSchema.index({ photoId: 1 });
export const Style = model('Style', StyleSchema);

/* Foto propia del cliente. Sin `appointmentId` = provisional (RN-03: se borra a las 24 h). */
const ClientPhotoSchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    userId: { type: ObjectId, required: true },
    fileId: { type: String, required: true },
    appointmentId: { type: ObjectId, default: null },
    uploadedAt: { type: Date, required: true },
  },
  { versionKey: false }
);
ClientPhotoSchema.index({ userId: 1, appointmentId: 1 });
ClientPhotoSchema.index({ fileId: 1 }, { unique: true });
ClientPhotoSchema.index({ appointmentId: 1, uploadedAt: 1 });
export const ClientPhoto = model('ClientPhoto', ClientPhotoSchema);
/* SPEC-60: gift cards. `code` (WS-XXXX-XXXX) se canjea al reservar; `token` (distinto) abre la
   página pública de la tarjeta. El saldo solo cambia con updates atómicos condicionales. */
export const GIFT_CARD_STATUSES = ['pendiente_pago', 'activa', 'usada', 'vencida', 'anulada'];
const GiftCardSchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    code: { type: String, required: true, unique: true },
    token: { type: String, required: true, unique: true },
    kind: { type: String, enum: ['monto', 'servicio'], required: true },
    service: { serviceId: ObjectId, slug: String, name: String, priceCLP: Number },
    amountCLP: { type: Number, required: true },
    balanceCLP: { type: Number, required: true, min: 0 },
    from: String,
    to: String,
    message: String,
    buyerEmail: String,
    buyerUserId: ObjectId,
    status: { type: String, enum: GIFT_CARD_STATUSES, required: true },
    origin: { type: String, enum: ['online', 'local'], required: true },
    validityMonths: Number,
    activatedAt: Date,
    expiresAt: Date,
    /* Compra en línea: desglose de SPEC-38 (valor + tarifa de servicio) congelado. */
    pricing: { priceCLP: Number, platformFeeCLP: Number, paymentFeeCLP: Number, serviceFeeCLP: Number, totalCLP: Number, platformFeeRate: Number, paymentFeeRate: Number, paymentFeeVat: Boolean },
    /* Cobro: en línea (Mercado Pago) o en el local (forma de cobro). */
    payment: {
      preferenceId: String,
      attempts: { type: Number, default: 0 },
      mpPaymentId: String,
      mpStatus: String,
      paidAt: Date,
      amountCLP: Number,
      mpFeeCLP: Number,
      mpNetCLP: Number,
      refundedAt: Date,
      chargebackAt: Date,
      localMethod: { type: String, enum: ['efectivo', 'transferencia', 'tarjeta'] },
      collectedAt: Date,
      taxModel: String,
      taxDoc: { kind: { type: String, enum: ['voucher_mp', 'boleta_sii'] }, number: String, provider: String, at: Date, taxRecordId: Schema.Types.ObjectId },
      /* SPEC-70: igual que en la cita (provider ausente = Mercado Pago; mpPaymentId = pi_… con Fintoc). */
      provider: String,
      fintoc: { checkoutSessionId: String, sentSplit: Schema.Types.Mixed, refundId: String, refundStatus: String, refundAttempts: Number },
      split: { type: SPLIT_SCHEMA, default: undefined },
    },
    /* RN-08: reembolsada después de usarse → bloqueada (no se canjea) y alerta al admin. */
    blocked: Boolean,
    discardedAt: Date,
    voidReason: String,
    mailedAt: Date,
    movements: [
      {
        _id: false,
        kind: { type: String, enum: ['emision', 'canje', 'reversion', 'anulacion', 'extension', 'activacion', 'reembolso'] },
        amountCLP: Number,
        balanceCLP: Number,
        appointmentId: ObjectId,
        byUserId: ObjectId,
        by: String,
        reason: String,
        at: { type: Date, required: true },
      },
    ],
    createdByUserId: ObjectId,
  },
  { timestamps: true }
);
GiftCardSchema.index({ businessId: 1, status: 1, createdAt: -1 });
export const GiftCard = model('GiftCard', GiftCardSchema);
/* SPEC-54: lista de espera de un día lleno. Una entrada por cliente y día (activa). `active`
   duplica "status ∈ {waiting, notified}" para el índice único parcial. El `token` va en el link
   del aviso ("Tomar esta hora"); sirve solo para ese cliente y ese día (RN-05). */
export const WAIT_ACTIVE = ['waiting', 'notified'];
const WaitlistEntrySchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    customerUserId: { type: ObjectId, required: true },
    customerSnapshot: { name: String, phoneE164: String, email: String },
    date: { type: String, required: true },
    serviceId: { type: ObjectId, required: true },
    /* null = "Cualquiera". */
    professionalId: { type: ObjectId, default: null },
    pref: { type: String, enum: ['all', 'am', 'pm'], default: 'all' },
    status: { type: String, enum: ['waiting', 'notified', 'booked', 'ended', 'removed'], default: 'waiting' },
    active: { type: Boolean, default: true },
    token: { type: String, required: true },
    lastNotifiedAt: Date,
    autoNotices: { type: Number, default: 0 },
    notices: [{ _id: false, at: Date, kind: { type: String, enum: ['auto', 'manual'] }, startsAt: Date, byUserId: ObjectId }],
    appointmentId: ObjectId,
    endedReason: String,
    endedAt: Date,
  },
  { timestamps: true }
);
WaitlistEntrySchema.index({ businessId: 1, customerUserId: 1, date: 1 }, { unique: true, name: 'una_por_dia', partialFilterExpression: { active: true } });
WaitlistEntrySchema.index({ businessId: 1, date: 1, active: 1, createdAt: 1 });
WaitlistEntrySchema.index({ token: 1 }, { unique: true });
export const WaitlistEntry = model('WaitlistEntry', WaitlistEntrySchema);

/* SPEC-52: reseña de un cliente sobre una cita `terminada`. El índice único por cita es la garantía de "una por
   cita" (RN-02, también con dos pestañas a la vez). Nombre, servicio y barbero se copian al crearla (RN-06, CB-12). */
const ReviewSchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    appointmentId: { type: ObjectId, required: true },
    userId: { type: ObjectId, required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true },
    authorName: String,
    serviceName: String,
    professionalName: String,
    status: { type: String, enum: ['visible', 'hidden'], default: 'visible' },
    /* by: 'admin' (lo ocultó el super admin, con motivo interno opcional) | 'account_deleted' (RN-12). */
    hidden: { at: Date, byUserId: ObjectId, by: { type: String, enum: ['admin', 'account_deleted'] }, reason: String },
  },
  { timestamps: true }
);
ReviewSchema.index({ appointmentId: 1 }, { unique: true });
ReviewSchema.index({ businessId: 1, status: 1, createdAt: -1 });
ReviewSchema.index({ userId: 1 });
export const Review = model('Review', ReviewSchema);

/* SPEC-70 RN-14..RN-18: UN respaldo tributario por cobro (cobro en línea aprobado, seña confirmada,
   cobro en el local, venta de gift card) y sus notas de crédito (docType 61). Fase 1: `source: 'manual'`
   (la super admin emite en el SII y marca [Boleta emitida]); fase 2 usará `source: 'api'` con el mismo
   registro. El índice único (negocio, cobro, tipo de documento) es la idempotencia. */
export const TAX_RECORD_STATUSES = ['respaldado', 'por_emitir', 'emitida', 'no_corresponde'];
const TaxRecordSchema = new Schema(
  {
    businessId: { type: ObjectId, required: true },
    sourceKind: { type: String, enum: ['online', 'deposit', 'local', 'giftcard'], required: true },
    sourceKey: { type: String, required: true },
    appointmentId: ObjectId,
    giftCardId: ObjectId,
    docType: { type: Number, enum: [39, 61], default: 39 },
    kind: { type: String, enum: ['voucher', 'boleta'], required: true },
    source: { type: String, default: 'manual' },
    provider: String,
    status: { type: String, enum: TAX_RECORD_STATUSES, required: true },
    folio: String,
    refFolio: String,
    amountCLP: { type: Number, required: true },
    method: String,
    paymentId: String,
    customer: { name: String, rutMasked: String, email: String },
    detail: String,
    chargedAt: { type: Date, required: true },
    issuedAt: Date,
    markedAt: Date,
    issuedByUserId: ObjectId,
  },
  { timestamps: true }
);
TaxRecordSchema.index({ businessId: 1, sourceKey: 1, docType: 1 }, { unique: true, name: 'un_respaldo_por_cobro' });
TaxRecordSchema.index({ businessId: 1, status: 1, chargedAt: 1 });
export const TaxRecord = model('TaxRecord', TaxRecordSchema);

export const ALL_MODELS = [
  Business,
  Professional,
  Membership,
  ServiceCategory,
  Service,
  ProfessionalService,
  AvailabilityRule,
  TimeOff,
  User,
  AuthToken,
  CustomerProfile,
  Appointment,
  SlotLock,
  Notification,
  PanelNotification,
  PlatformSettings,
  AuditLog,
  PaymentEvent,
  OutboundMessage,
  WaInbound,
  Style,
  ClientPhoto,
  GiftCard,
  WaitlistEntry,
  Review,
  TaxRecord,
  /* SPEC-57: puntos y canjes (models/loyalty.js). */
  ...LOYALTY_MODELS,
];

export * from './loyalty.js';
