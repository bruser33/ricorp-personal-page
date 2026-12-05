/* Adaptador HTTP de Fintoc (SPEC-70). Solo HTTP: qué hacer con un pago vive en domain/payments.js.

   - Sin el SDK `fintoc`: HMAC y HTTP propios, con `fetchImpl` inyectable (los tests simulan el
     BORDE HTTP con test/fintoc-fake.js; la BD siempre es real).
   - La llave secreta viaja SOLO en el header Authorization (Fintoc la recibe sin "Bearer"): nunca
     se loguea ni entra en los mensajes de error (RN-12). La llave pública no se usa: se redirige
     al `redirect_url` de la Checkout Session.
   - `baseUrl` (env FINTOC_API_BASE) existe solo para apuntar a un doble local en pruebas manuales
     (scripts/fintoc-fake-server.js); en test y live es https://api.fintoc.com.
   - Modo por prefijo de la llave: sk_test_ = test, sk_live_ = live. */
import crypto from 'node:crypto';

export const FINTOC_API = 'https://api.fintoc.com';

/* Códigos de institución de Chile (doc oficial "Chile institution codes", verificado 05-12-2026:
   https://docs.fintoc.com/api/fintoc-api/chile-institution-codes). Se usan en `recipient_account` del
   reembolso con Botón BancoEstado (CB-06) y en la cuenta de abono del script de alta. */
export const CL_INSTITUTIONS = {
  cl_banco_bci: 'Banco BCI',
  cl_banco_bice: 'Banco BICE',
  cl_banco_btg_pactual: 'Banco BTG Pactual',
  cl_banco_consorcio: 'Banco Consorcio',
  cl_banco_de_chile: 'Banco de Chile - Edwards - Citi',
  cl_banco_estado: 'Banco Estado',
  cl_banco_falabella: 'Banco Falabella',
  cl_banco_internacional: 'Banco Internacional',
  cl_banco_itau: 'Banco Itaú',
  cl_banco_ripley: 'Banco Ripley',
  cl_banco_santander: 'Banco Santander',
  cl_banco_security: 'Banco Security',
  cl_banco_bbva: 'BBVA',
  cl_banco_coopeuch: 'Coopeuch - Dale',
  cl_copec_pay: 'Copec Pay',
  cl_fintoc: 'Fintoc',
  cl_banco_hsbc: 'HSBC',
  cl_mach: 'Mach',
  cl_mercado_pago: 'Mercado Pago',
  cl_prepago_los_heroes: 'Prepago Los Heroes',
  cl_banco_scotiabank: 'Scotiabank',
  cl_tapp_caja_los_andes: 'Tapp',
  cl_tenpo_bank: 'Tenpo Bank',
  cl_tenpo: 'Tenpo Prepago',
};

export class FintocError extends Error {
  constructor(status, message, code = 'fintoc_error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const fintocMode = (key) => {
  const k = String(key || '');
  if (!k) return null;
  if (k.startsWith('sk_live_')) return 'live';
  if (k.startsWith('sk_test_')) return 'test';
  return 'test';
};

export function createFintocClient({ secretKey, fetchImpl = fetch, baseUrl = FINTOC_API, timeoutMs = 10_000 }) {
  const base = String(baseUrl || FINTOC_API).replace(/\/$/, '');
  const key = String(secretKey || '');

  async function call(method, path, { body, idempotencyKey } = {}) {
    if (!key) throw new FintocError(503, 'Fintoc no está configurado', 'payments_not_configured');
    const headers = { Authorization: key, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    let res;
    try {
      res = await fetchImpl(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new FintocError(0, `Fintoc no respondió (${err?.name === 'TimeoutError' ? 'timeout' : 'red'})`, 'fintoc_unreachable');
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      /* Solo el código y el mensaje público de Fintoc ({ error: { code, message } }), nunca los headers. */
      const e = data?.error || {};
      const code = String(e.code || e.type || 'fintoc_error');
      throw new FintocError(res.status, String(e.message || `HTTP ${res.status}`).slice(0, 200), code);
    }
    return data ?? {};
  }

  const enc = (s) => encodeURIComponent(String(s));
  return {
    configured: Boolean(key),
    mode: fintocMode(key),
    createCheckoutSession: (session, { idempotencyKey } = {}) => call('POST', '/v2/checkout_sessions', { body: session, idempotencyKey }),
    expireCheckoutSession: (id) => call('POST', `/v2/checkout_sessions/${enc(id)}/expire`, { body: {} }),
    getCheckoutSession: (id) => call('GET', `/v2/checkout_sessions/${enc(id)}`),
    getPaymentIntent: (id) => call('GET', `/v2/payment_intents/${enc(id)}`),
    /* Reembolso TOTAL (los pagos con split no admiten parciales): sin `amount`. La clave de
       idempotencia es estable por pago (wsstyle-refund-<pi>): un doble clic o un reintento tras un
       timeout no devuelve dos veces. `recipientAccount` solo para Botón BancoEstado (CB-06). */
    createRefund: (paymentIntentId, { idempotencyKey, recipientAccount, metadata } = {}) =>
      call('POST', '/v1/refunds', { body: { resource_type: 'payment_intent', resource_id: String(paymentIntentId), ...(recipientAccount ? { recipient_account: recipientAccount } : {}), ...(metadata ? { metadata } : {}) }, idempotencyKey }),
    getRefund: (id) => call('GET', `/v1/refunds/${enc(id)}`),
    getEntity: (id) => call('GET', `/v2/entities/${enc(id)}`),
    listEntities: async (query = {}) => {
      const r = await call('GET', `/v2/entities?${new URLSearchParams(query)}`);
      return Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : [];
    },
    listOnboardings: async (entityId) => {
      const r = await call('GET', `/v2/entities/${enc(entityId)}/onboardings`);
      return Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : [];
    },
    createEntity: (body) => call('POST', '/v2/entities', { body }),
    createOnboarding: (entityId, body) => call('POST', `/v2/entities/${enc(entityId)}/onboardings`, { body }),
  };
}

/* ─── Firma del webhook (Fintoc-Signature). Formato CONFIRMADO en la doc oficial (05-12-2026,
   https://docs.fintoc.com/guides/resources/webhooks-walkthrough/webhooks-validating.md):
   header `t=<unix seg>,v1=<hex>`; mensaje firmado = `<t>.<cuerpo crudo>`; HMAC-SHA256 hex con el
   secreto del webhook endpoint. La doc sugiere 5 min de tolerancia; la spec (CB-09) fija 10 min. */
export const FINTOC_SIGNATURE_MAX_AGE_MS = 10 * 60 * 1000;

export function parseFintocSignature(header) {
  const out = {};
  for (const part of String(header || '').split(',')) {
    const [k, ...rest] = part.split('=');
    if (!k || !rest.length) continue;
    out[k.trim()] = rest.join('=').trim();
  }
  return { t: out.t || null, v1: out.v1 || null };
}

export function signFintocPayload(secret, t, rawBody) {
  return crypto.createHmac('sha256', String(secret)).update(`${t}.`).update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ''))).digest('hex');
}

export function verifyFintocSignature({ secret, header, rawBody, now = Date.now(), maxAgeMs = FINTOC_SIGNATURE_MAX_AGE_MS }) {
  if (!secret) return { ok: false, reason: 'no_secret' };
  const { t, v1 } = parseFintocSignature(header);
  if (!t || !v1) return { ok: false, reason: 'missing' };
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return { ok: false, reason: 'stale' };
  const tsMs = n < 1e12 ? n * 1000 : n;
  if (Math.abs(now - tsMs) > maxAgeMs) return { ok: false, reason: 'stale' };
  if (rawBody === undefined || rawBody === null) return { ok: false, reason: 'no_body' };
  const expected = Buffer.from(signFintocPayload(secret, t, rawBody), 'hex');
  const given = /^[a-f0-9]+$/i.test(v1) ? Buffer.from(v1, 'hex') : Buffer.alloc(0);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return { ok: false, reason: 'mismatch' };
  return { ok: true };
}

/* ─── Enmascarado para el panel (RN-12): nunca el RUT completo ni la cuenta. */
export function maskHolderId(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).replace(/[^0-9kK]/g, '').toUpperCase();
  if (s.length < 2) return null;
  const dv = s.slice(-1);
  const body = s.slice(0, -1);
  return `**.***.${body.slice(-3)}-${dv}`;
}

export function maskEntityId(id) {
  if (!id) return null;
  const s = String(id);
  const prefix = s.includes('_') ? s.slice(0, s.indexOf('_') + 1) : '';
  return `${prefix}…${s.slice(-4)}`;
}

export const last4 = (n) => {
  const d = String(n ?? '').replace(/\D/g, '');
  return d.length >= 4 ? d.slice(-4) : null;
};

/* Estado de un receptor según la Entity: la capacidad settlement_recipient manda; la raíz (que no
   siempre la tiene) usa el estado general. → operational | pending | rejected */
export function receiverStatus(entity, { root = false } = {}) {
  const raw = String((root ? entity?.status : entity?.capabilities?.settlement_recipient?.status) || entity?.status || '').toLowerCase();
  if (raw === 'operational') return 'operational';
  if (['rejected', 'canceled', 'cancelled', 'paused', 'suspended'].includes(raw)) return 'rejected';
  if (!raw) return 'unknown';
  return 'pending';
}
