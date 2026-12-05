/* Doble del BORDE HTTP de Fintoc (SPEC-70): implementa `fetch` para las rutas que usa
   lib/fintoc.js (checkout_sessions con split, payment_intents, refunds, entities y onboardings) y
   registra cada llamada. La BD sigue siendo real; esto reemplaza solo al servicio externo.

   - La validación del split replica los códigos de error documentados por Fintoc
     (split_sum_mismatch, duplicate_entity_in_split, mixed_split_types, invalid_positive_integer,
     missing_charge_processing_fee, charge_processing_fee_not_allowed, entity_not_operational) y
     `state.splitNotAvailable` simula el 400 split_not_available de `live`.
   - Los eventos de webhook se firman con el mismo algoritmo de Fintoc-Signature (lib/fintoc.js). */
import { signFintocPayload } from '../src/lib/fintoc.js';

export const FINTOC_KEY = 'sk_test_fake_no_mostrar_0000000000';
export const FINTOC_WEBHOOK_SECRET = 'whsec_fake_no_mostrar_1111111111';
export const ROOT = 'ent_root_barberia_0001';
export const PLATFORM = 'ent_plat_pedro_0002';
export const PLATFORM_B = 'ent_plat_ricorp_0003';
export const PLATFORM_ACCOUNT = '00123456789';
export const FINTOC_ENV = {
  FINTOC_SECRET_KEY: FINTOC_KEY,
  FINTOC_WEBHOOK_SECRET,
  FINTOC_ROOT_ENTITY_ID: ROOT,
  FINTOC_PLATFORM_ENTITY_ID: PLATFORM,
  PLATFORM_RECEIVER: 'pedro_persona_natural',
  PLATFORM_SPLIT_PERCENT: '10',
  PLATFORM_ALERT_EMAIL: 'pedro@plataforma.test',
  PUBLIC_SITE_URL: 'https://ricorp.test',
  API_PUBLIC_URL: 'https://api.ricorp.test',
};

const MIN = 60 * 1000;

export function fakeFintoc({ now = () => Date.now(), autoFee = true } = {}) {
  const calls = [];
  const sessions = new Map();
  const intents = new Map();
  const refunds = new Map();
  const idem = new Map();
  const entities = new Map();
  const onboardings = new Map();
  const state = { splitNotAvailable: false, autoFee, failSession: null, failRefund: null, failExpire: null, failEntities: null, failSessionCode: null, onRefundCreated: null, refundStatus: 'pending', seq: 0 };
  const id = (p) => `${p}_${String(++state.seq).padStart(6, '0')}${Math.random().toString(36).slice(2, 8)}`;

  function setEntity(entityId, status = 'operational', { holderId = '785645235', root = false, accountNumber = PLATFORM_ACCOUNT } = {}) {
    entities.set(entityId, { id: entityId, object: 'entity', country_code: 'cl', holder_id: holderId, holder_name: root ? 'Peluquería Test EIRL' : 'Pedro Test', is_root: root, mode: 'test', status, capabilities: { account_holder: { status: 'operational' }, settlement_recipient: { status } } });
    onboardings.set(entityId, [{ id: id('onb'), object: 'onboarding', type: 'settlement_recipient', status: status === 'operational' ? 'approved' : 'in_review', settlement_account: { institution_id: 'cl_banco_de_chile', account_number: accountNumber, account_type: 'sight_account' } }]);
  }
  setEntity(ROOT, 'operational', { root: true, holderId: '785645235' });
  setEntity(PLATFORM, 'operational', { holderId: '123456785' });

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const err = (status, code, message, param = null) => json(status, { error: { type: 'invalid_request_error', code, param, message, doc_url: 'https://docs.fintoc.com/reference/errors' } });

  function validateSplit(amount, split) {
    if (!Array.isArray(split) || split.length < 1 || split.length > 10) return ['invalid_split', 'split must have 1 to 10 entries'];
    if (new Set(split.map((e) => e.type)).size > 1) return ['mixed_split_types', 'all split entries must have the same type'];
    if (new Set(split.map((e) => e.entity_id)).size !== split.length) return ['duplicate_entity_in_split', 'duplicate entity in split'];
    for (const e of split) if (!Number.isInteger(e.amount) || e.amount <= 0) return ['invalid_positive_integer', 'amount must be a positive integer'];
    const total = split[0].type === 'percentage' ? null : split.reduce((a, e) => a + e.amount, 0);
    if (total !== null && total !== amount) return ['split_sum_mismatch', `the sum of the split amounts (${total}) must be equal to the checkout session amount (${amount})`];
    for (const e of split) {
      const ent = entities.get(e.entity_id);
      const st = ent?.is_root ? ent?.status : ent?.capabilities?.settlement_recipient?.status;
      if (st !== 'operational') return ['entity_not_operational', `entity ${e.entity_id} is not operational`];
    }
    const withFee = split.some((e) => e.charge_processing_fee === true);
    if (state.autoFee && !withFee) return ['missing_charge_processing_fee', 'at least one split entry must set charge_processing_fee'];
    if (!state.autoFee && withFee) return ['charge_processing_fee_not_allowed', 'charge_processing_fee is not allowed for this organization'];
    if (state.splitNotAvailable) return ['split_not_available', 'split payments are not available for this organization in live mode'];
    return null;
  }

  async function fetchImpl(url, init = {}) {
    const u = new URL(url);
    const method = (init.method || 'GET').toUpperCase();
    const headers = Object.fromEntries(new Headers(init.headers || {}).entries());
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path: u.pathname, query: Object.fromEntries(u.searchParams), headers, body });
    if (headers.authorization !== FINTOC_KEY) return json(401, { error: { type: 'authentication_error', code: 'invalid_api_key', message: 'Invalid API Key' } });
    const key = headers['idempotency-key'];
    if (key && method === 'POST' && idem.has(`${u.pathname}|${key}`)) return idem.get(`${u.pathname}|${key}`)();

    if (method === 'POST' && u.pathname === '/v2/checkout_sessions') {
      if (state.failSession) return err(state.failSession, 'internal_error', 'internal error');
      if (state.failSessionCode) return err(400, state.failSessionCode, `split rejected: ${state.failSessionCode}`);
      if (!Number.isInteger(body?.amount) || body.amount <= 0) return err(400, 'missing_parameter', 'Missing required param: amount', 'amount');
      if (body.currency !== 'CLP') return err(400, 'invalid_currency', 'invalid currency', 'currency');
      if (body.expires_at && Date.parse(body.expires_at) < now() + 10 * MIN - 1000) return err(400, 'invalid_expires_at', 'expires_at must be at least 10 minutes in the future', 'expires_at');
      if (body.split !== undefined) {
        const bad = validateSplit(body.amount, body.split);
        if (bad) return err(400, bad[0], bad[1], 'split');
      }
      const s = { id: id('cs'), object: 'checkout_session', amount: body.amount, currency: 'CLP', customer_email: body.customer_email || null, metadata: body.metadata || {}, mode: 'test', status: 'created', success_url: body.success_url, cancel_url: body.cancel_url, expires_at: body.expires_at || new Date(now() + 24 * 60 * MIN).toISOString(), split: body.split || null, split_applied: null, payment_resource: null, redirect_url: '', created_at: new Date(now()).toISOString() };
      s.redirect_url = `https://pay.fintoc.com/${s.id}`;
      sessions.set(s.id, s);
      const res = () => json(201, s);
      if (key) idem.set(`${u.pathname}|${key}`, res);
      return res();
    }
    let m = u.pathname.match(/^\/v2\/checkout_sessions\/([^/]+)\/expire$/);
    if (method === 'POST' && m) {
      if (state.failExpire) return err(state.failExpire, 'internal_server_error', 'expire failed');
      const s = sessions.get(decodeURIComponent(m[1]));
      if (!s) return err(404, 'missing_resource', 'Checkout session not found', 'id');
      if (s.status !== 'created') return err(400, 'invalid_status', `checkout session is ${s.status}`);
      s.status = 'expired';
      return json(200, s);
    }
    m = u.pathname.match(/^\/v2\/checkout_sessions\/([^/]+)$/);
    if (method === 'GET' && m) {
      const s = sessions.get(decodeURIComponent(m[1]));
      return s ? json(200, s) : err(404, 'missing_resource', 'Checkout session not found', 'id');
    }
    m = u.pathname.match(/^\/v2\/payment_intents\/([^/]+)$/);
    if (method === 'GET' && m) {
      const p = intents.get(decodeURIComponent(m[1]));
      return p ? json(200, p) : err(404, 'missing_resource', 'Payment intent not found', 'id');
    }
    if (method === 'POST' && u.pathname === '/v1/refunds') {
      if (state.failRefund) return err(400, 'refund_failed', state.failRefund);
      if (body?.resource_type !== 'payment_intent') return err(400, 'not_supported_refundable_resource_type', 'not supported', 'resource_type');
      const p = intents.get(String(body.resource_id));
      if (!p || p.status !== 'succeeded') return err(400, 'invalid_resource', 'resource has not succeeded', 'resource_id');
      if (body.amount !== undefined && p.split && body.amount !== p.amount) return err(400, 'partial_refund_not_allowed', 'payments with a split support only full refunds', 'amount');
      if (p.payment_type === 'banco_estado' && !body.recipient_account) return err(400, 'missing_parameter', 'recipient_account is required', 'recipient_account');
      const r = { id: id('ref'), object: 'refund', amount: p.amount, currency: 'CLP', resource_id: p.id, resource_type: 'payment_intent', status: state.refundStatus, mode: 'test', created_at: new Date(now()).toISOString() };
      refunds.set(r.id, r);
      /* Permite simular que el webhook del reembolso llega ANTES que esta respuesta HTTP. */
      if (state.onRefundCreated) await state.onRefundCreated(r);
      const res = () => json(201, r);
      if (key) idem.set(`${u.pathname}|${key}`, res);
      return res();
    }
    m = u.pathname.match(/^\/v1\/refunds\/([^/]+)$/);
    if (method === 'GET' && m) {
      const r = refunds.get(decodeURIComponent(m[1]));
      return r ? json(200, r) : err(404, 'missing_resource', 'Refund not found', 'id');
    }
    if (method === 'GET' && u.pathname === '/v2/entities') {
      let list = [...entities.values()];
      if (u.searchParams.get('is_root') === 'true') list = list.filter((e) => e.is_root);
      return json(200, list);
    }
    m = u.pathname.match(/^\/v2\/entities\/([^/]+)\/onboardings$/);
    if (m && method === 'GET') return json(200, onboardings.get(decodeURIComponent(m[1])) || []);
    if (m && method === 'POST') {
      const entityId = decodeURIComponent(m[1]);
      if (!entities.has(entityId)) return err(404, 'missing_resource', 'Entity not found', 'entity_id');
      const o = { id: id('onb'), object: 'onboarding', type: body?.type || 'settlement_recipient', status: 'in_review', data: body?.data || null };
      onboardings.set(entityId, [...(onboardings.get(entityId) || []), o]);
      return json(201, o);
    }
    m = u.pathname.match(/^\/v2\/entities\/([^/]+)$/);
    if (method === 'GET' && m) {
      if (state.failEntities) return err(state.failEntities, 'internal_server_error', 'temporarily unavailable');
      const e = entities.get(decodeURIComponent(m[1]));
      return e ? json(200, e) : err(404, 'missing_resource', 'Entity not found', 'id');
    }
    if (method === 'POST' && u.pathname === '/v2/entities') {
      const e = { id: id('ent'), object: 'entity', country_code: body?.country_code || 'cl', holder_id: body?.holder_id, holder_name: body?.holder_name, is_root: false, mode: 'test', status: 'waiting_initialization', capabilities: { settlement_recipient: { status: 'waiting_initialization' } } };
      entities.set(e.id, e);
      return json(201, e);
    }
    return err(404, 'not_found', 'not found');
  }

  /* Simula que el cliente pagó la sesión: crea el Payment Intent (con split_applied = split enviado,
     salvo que se fuerce otro) y deja la sesión `finished` si corresponde. */
  function pay(sessionId, { status = 'succeeded', paymentType = 'bank_transfer', amount, currency = 'CLP', splitApplied, metadata, fee = null, intentId } = {}) {
    const s = sessions.get(sessionId);
    if (!s) throw new Error(`sesión ${sessionId} no existe en el doble`);
    const pi = {
      id: intentId || id('pi'),
      object: 'payment_intent',
      amount: amount ?? s.amount,
      currency,
      status,
      payment_type: paymentType,
      metadata: metadata ?? s.metadata,
      fee,
      split: s.split,
      split_applied: splitApplied !== undefined ? splitApplied : s.split ? s.split.map((e) => ({ entity_id: e.entity_id, calculated_amount: e.amount, charge_processing_fee: Boolean(e.charge_processing_fee) })) : null,
      created_at: new Date(now()).toISOString(),
      transaction_date: status === 'succeeded' ? new Date(now()).toISOString() : null,
    };
    intents.set(pi.id, pi);
    s.payment_resource = { payment_intent: { id: pi.id, object: 'payment_intent', amount: pi.amount, status: pi.status, split_applied: pi.split_applied } };
    if (['succeeded', 'requires_action', 'pending', 'in_progress'].includes(status)) s.status = 'finished';
    s.split_applied = pi.split_applied;
    return pi;
  }
  const setIntent = (piId, patch) => Object.assign(intents.get(piId), patch);
  const setRefund = (refId, patch) => Object.assign(refunds.get(refId), patch);

  return {
    fetch: fetchImpl,
    calls,
    sessions,
    intents,
    refunds,
    entities,
    state,
    setEntity,
    pay,
    setIntent,
    setRefund,
    callsTo: (method, re) => calls.filter((c) => c.method === method && re.test(c.path)),
    lastSession: () => [...sessions.values()].at(-1),
  };
}

/* Header Fintoc-Signature para un cuerpo crudo y un instante (ms). */
export function signFintoc(rawBody, { tsMs = Date.now(), secret = FINTOC_WEBHOOK_SECRET } = {}) {
  const t = Math.floor(tsMs / 1000);
  return `t=${t},v1=${signFintocPayload(secret, t, rawBody)}`;
}

export const fintocEvent = (type, data) => ({ id: `evt_${Math.random().toString(36).slice(2, 12)}`, object: 'event', type, mode: 'test', created_at: new Date().toISOString(), data });

/* POST al webhook con el cuerpo EXACTO firmado. `headers` reemplaza la firma (casos borde). */
export async function sendFintocWebhook(base, event, { tsMs = Date.now(), secret, headers, rawBody } = {}) {
  const body = rawBody ?? JSON.stringify(event);
  const res = await fetch(`${base}/api/payments/fintoc/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(headers ?? { 'Fintoc-Signature': signFintoc(body, { tsMs, secret }) }) },
    body,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* sin JSON */
  }
  return { status: res.status, json };
}
