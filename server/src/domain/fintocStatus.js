/* Estado del cobro con Fintoc Split (SPEC-70 RN-03 / RN-10 / CB-04 / CB-05).

   ¿Se puede ofrecer el pago en línea? Solo si:
   - el split está bien configurado (splitConfig: llave, raíz, plataforma, porcentaje 1..30);
   - la raíz y el receptor de la plataforma están `operational` en Fintoc (se consulta al arrancar,
     cada 6 h y con los eventos entity.onboarding.*);
   - no hay un `split_not_available` (o error de split) registrado. Ese latch se guarda en
     PlatformSettings.fintoc, se reintenta una vez al día o cuando el admin pulsa [Volver a comprobar].

   `available()` es SÍNCRONO (lo usa agenda.paymentOptions vía onlinePayments.ready): lee la caché.
   Alertas una vez por evento (alertedKeys), al super admin (bandeja + correo) y a PLATFORM_ALERT_EMAIL.
   Nunca se guarda ni se expone la cuenta bancaria ni el RUT completo (RN-12). */
import { PlatformSettings } from '../models/index.js';
import { adminAlertMail } from '../lib/emails.js';
import { last4, maskEntityId, maskHolderId, receiverStatus } from '../lib/fintoc.js';
import { splitConfig } from './split.js';

export const STATUS_TTL_MS = 6 * 60 * 60 * 1000;
export const LATCH_RETRY_MS = 24 * 60 * 60 * 1000;
/* Error transitorio (5xx / red) al consultar los receptores: reintentos cortos en vez de esperar 6 h. */
export const UNKNOWN_BACKOFF_MS = [5, 15, 60].map((m) => m * 60 * 1000);
export const UNKNOWN_ALERT_AFTER_MS = 60 * 60 * 1000;
/* Errores de Fintoc que apagan el pago en línea (RN-03). */
export const SPLIT_BLOCKING_ERRORS = ['split_not_available', 'entity_not_operational', 'missing_charge_processing_fee', 'charge_processing_fee_not_allowed'];

const REASON_TEXT = {
  not_configured: 'Falta la llave secreta de Fintoc (FINTOC_SECRET_KEY).',
  missing_root_entity: 'Falta la Entity raíz de la barbería (FINTOC_ROOT_ENTITY_ID).',
  missing_platform_entity: 'Falta el receptor del 10 % (FINTOC_PLATFORM_ENTITY_ID).',
  invalid_split_percent: 'PLATFORM_SPLIT_PERCENT tiene que ser un entero entre 1 y 30.',
  root_not_operational: 'La cuenta de la barbería en Fintoc no está operativa.',
  platform_not_operational: 'El receptor del 10 % no está operativo en Fintoc.',
  split_not_available: 'Fintoc no tiene habilitado el split en producción para esta organización.',
  entity_not_operational: 'Fintoc dice que un receptor del split no está operativo.',
  missing_charge_processing_fee: 'Fintoc exige que una entrada pague la comisión (revisar FINTOC_AUTO_FEE_DEDUCTION).',
  charge_processing_fee_not_allowed: 'Fintoc no permite descontar la comisión en el split (revisar FINTOC_AUTO_FEE_DEDUCTION).',
  status_unknown: 'Todavía no se pudo consultar el estado de los receptores en Fintoc.',
};
export const reasonText = (r) => REASON_TEXT[r] || r;

export function createFintocStatus({ env = {}, fintoc, clock = Date.now, logger = console, adminInbox = null, mailer = null, frontUrl = 'http://localhost:5173' }) {
  const cfg = splitConfig(env);
  const alertEmails = String(env.PLATFORM_ALERT_EMAIL || '').split(',').map((s) => s.trim()).filter(Boolean);
  const state = {
    loaded: false,
    checkedAt: null,
    recipients: { root: null, platform: null },
    splitUnavailableAt: null,
    splitError: null,
    alertedKeys: new Set(),
    unknownSince: null,
    unknownStreak: 0,
    nextRetryAt: null,
    refreshing: null,
  };

  async function loadPersisted() {
    const s = await PlatformSettings.findOne({ key: 'default' }, { fintoc: 1 }).lean();
    const f = s?.fintoc || {};
    state.splitUnavailableAt = f.splitUnavailableAt ? new Date(f.splitUnavailableAt) : null;
    state.splitError = f.splitError || null;
    state.alertedKeys = new Set(f.alertedKeys || []);
    state.loaded = true;
  }

  const persist = (set) => PlatformSettings.updateOne({ key: 'default' }, { $set: Object.fromEntries(Object.entries(set).map(([k, v]) => [`fintoc.${k}`, v])) }, { upsert: true }).catch((err) => logger.error(`[fintoc] guardar estado: ${err.message}`));

  /* status_unknown con el reintento vencido: se pide un refresh en segundo plano (available() es síncrono). */
  function unknown() {
    if (retryDue() && !state.refreshing) refreshOnce().catch((err) => logger.error(`[fintoc] reintento de receptores: ${err.message}`));
    return { ok: false, reason: 'status_unknown' };
  }

  function available() {
    if (!cfg.ok) return { ok: false, reason: cfg.reason };
    if (state.splitUnavailableAt) return { ok: false, reason: state.splitError || 'split_not_available' };
    const { root, platform } = state.recipients;
    if (!root || !platform || root.entityId !== cfg.rootId || platform.entityId !== cfg.platformId) return unknown();
    if (root.status !== 'operational') return root.status === 'unknown' ? unknown() : { ok: false, reason: 'root_not_operational' };
    if (platform.status !== 'operational') return platform.status === 'unknown' ? unknown() : { ok: false, reason: 'platform_not_operational' };
    return { ok: true, reason: null };
  }

  /* Una alerta por evento: la clave incluye el motivo y el receptor vigente. Cuando todo vuelve a
     estar disponible se limpian, para avisar de nuevo si se cae otra vez. */
  async function alertOnce(reason, extra = '') {
    const key = `${reason}:${cfg.platformId || '-'}`;
    if (state.alertedKeys.has(key)) return false;
    state.alertedKeys.add(key);
    await persist({ alertedKeys: [...state.alertedKeys] });
    const title = 'Pago en línea apagado: no se puede cobrar con split';
    const body = `${reasonText(reason)}${extra ? ` ${extra}` : ''} Mientras tanto la reserva solo ofrece "Pagar en el local". Revisa Configuración → Cobros en línea (Fintoc).`;
    await notifyAll({ kind: 'fintoc_split_unavailable', title, body, path: 'configuracion/' });
    return true;
  }

  async function notifyAll({ kind, title, body, path = '', appointmentId = null }) {
    await adminInbox?.notify({ kind, title, body, path, appointmentId });
    if (mailer) {
      for (const to of alertEmails) {
        try {
          await mailer.send({ to, ...adminAlertMail({ title, body, url: `${frontUrl}/wstyle/admin/${path}`, kind }) });
        } catch (err) {
          logger.error(`[fintoc] aviso a la plataforma falló: ${err.message}`);
        }
      }
    }
  }

  async function clearAlertsIfHealthy() {
    if (available().ok && state.alertedKeys.size) {
      state.alertedKeys.clear();
      await persist({ alertedKeys: [] });
    }
  }

  async function fetchRecipient(entityId, { root }) {
    try {
      const e = await fintoc.getEntity(entityId);
      let accountLast4 = null;
      try {
        const obs = await fintoc.listOnboardings(entityId);
        /* La cuenta de abono viene en data.company_information.settlement_account (doc de onboardings). */
        const accOf = (o) => o?.data?.company_information?.settlement_account || o?.settlement_account || o?.answers?.settlement_account || null;
        const latest = [...obs].reverse().find((o) => accOf(o)) || null;
        const acc = accOf(latest);
        accountLast4 = last4(typeof acc === 'string' ? acc : acc?.account_number);
      } catch {
        accountLast4 = null;
      }
      return { entityId, status: receiverStatus(e, { root }), holderIdMasked: maskHolderId(e?.holder_id), accountLast4 };
    } catch (err) {
      if (err?.status === 404) return { entityId, status: 'rejected', holderIdMasked: null, accountLast4: null, error: 'not_found' };
      logger.error(`[fintoc] estado del receptor ${maskEntityId(entityId)}: ${err.status ?? ''} ${err.message}`);
      return { entityId, status: 'unknown', holderIdMasked: null, accountLast4: null };
    }
  }

  /* Consulta a Fintoc el estado de los receptores (al arrancar, cada 6 h, entity.onboarding.* y
     [Volver a comprobar]). `force` = recheck manual: limpia el latch de split. */
  async function refresh({ force = false } = {}) {
    if (!state.loaded) await loadPersisted();
    const now = clock();
    state.nextRetryAt = null;
    if (state.splitUnavailableAt && (force || now - state.splitUnavailableAt.getTime() >= LATCH_RETRY_MS)) {
      logger.log?.(`[fintoc] se reintenta el split (${state.splitError || 'split_not_available'}) ${force ? 'a pedido del admin' : 'tras 24 h'}`);
      state.splitUnavailableAt = null;
      state.splitError = null;
      await persist({ splitUnavailableAt: null, splitError: null });
    }
    if (cfg.ok && fintoc?.configured) {
      const [root, platform] = await Promise.all([fetchRecipient(cfg.rootId, { root: true }), fetchRecipient(cfg.platformId, { root: false })]);
      state.recipients = { root, platform };
    } else {
      state.recipients = {
        root: cfg.rootId ? { entityId: cfg.rootId, status: 'unknown', holderIdMasked: null, accountLast4: null } : null,
        platform: cfg.platformId ? { entityId: cfg.platformId, status: 'unknown', holderIdMasked: null, accountLast4: null } : null,
      };
    }
    state.checkedAt = new Date(now);
    await persist({ lastSplitCheckAt: state.checkedAt, recipients: publicRecipients() });
    const a = available();
    if (a.reason === 'status_unknown' && cfg.ok && fintoc?.configured) {
      state.unknownSince ??= new Date(now);
      state.nextRetryAt = new Date(now + UNKNOWN_BACKOFF_MS[Math.min(state.unknownStreak, UNKNOWN_BACKOFF_MS.length - 1)]);
      state.unknownStreak += 1;
      if (now - state.unknownSince.getTime() >= UNKNOWN_ALERT_AFTER_MS) await alertOnce('status_unknown', 'Fintoc no responde hace más de 1 hora.');
    } else {
      state.unknownSince = null;
      state.unknownStreak = 0;
      state.nextRetryAt = null;
    }
    if (!a.ok && a.reason !== 'status_unknown' && cfg.ok) await alertOnce(a.reason);
    else if (a.ok) await clearAlertsIfHealthy();
    return a;
  }

  /* Un solo refresh a la vez (available() puede pedir uno en segundo plano). */
  function refreshOnce(opts) {
    if (!state.refreshing) state.refreshing = refresh(opts).finally(() => { state.refreshing = null; });
    return state.refreshing;
  }
  const retryDue = () => Boolean(state.nextRetryAt) && clock() >= state.nextRetryAt.getTime();

  async function ensureFresh() {
    if (!state.checkedAt || clock() - state.checkedAt.getTime() >= STATUS_TTL_MS || retryDue()) await refreshOnce();
    else if (state.splitUnavailableAt && clock() - state.splitUnavailableAt.getTime() >= LATCH_RETRY_MS) await refresh();
    return available();
  }

  /* Fintoc respondió un error de split al crear la sesión: se apaga el pago en línea y se avisa. */
  async function latch(code) {
    if (!state.loaded) await loadPersisted();
    state.splitUnavailableAt = new Date(clock());
    state.splitError = code;
    await persist({ splitUnavailableAt: state.splitUnavailableAt, splitError: code });
    await alertOnce(code);
  }

  function publicRecipients() {
    const one = (r, id) => ({
      entityId: maskEntityId(r?.entityId || id),
      status: !id ? 'missing' : r && r.entityId === id ? r.status : 'unknown',
      holderIdMasked: r && r.entityId === id ? r.holderIdMasked : null,
      accountLast4: r && r.entityId === id ? r.accountLast4 : null,
    });
    return { root: one(state.recipients.root, cfg.rootId), platform: { ...one(state.recipients.platform, cfg.platformId), receiver: cfg.receiver } };
  }

  return {
    config: cfg,
    available,
    alertOnce,
    notifyAll,
    refresh,
    ensureFresh,
    latch,
    publicRecipients,
    state,
    get splitUnavailableAt() {
      return state.splitUnavailableAt;
    },
    get lastSplitCheckAt() {
      return state.checkedAt;
    },
  };
}
