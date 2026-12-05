/* Reparto de cada cobro en línea con Fintoc Split (SPEC-70 RN-01 / RN-02 / RN-03).

   - Montos `flat` calculados acá (no `percentage`): el redondeo es el nuestro y el registro
     `payment.split` calza al peso con lo que Fintoc abona.
   - La barbería (Entity raíz) es la ÚNICA entrada con `charge_processing_fee` (y solo si la
     organización tiene descuento automático de comisión, FINTOC_AUTO_FEE_DEDUCTION).
   - El porcentaje vive solo en el entorno (PLATFORM_SPLIT_PERCENT, 1..30): no se edita en el panel. */

export const DEFAULT_SPLIT_PERCENT = 10;
export const DEFAULT_PLATFORM_RECEIVER = 'pedro_persona_natural';

/* RN-02: platformCLP = floor((base × P + 50) / 100) → al peso más cercano, .5 sube. */
export function platformShare(base, percent) {
  const b = Math.max(0, Math.round(Number(base) || 0));
  const p = Math.round(Number(percent) || 0);
  return Math.floor((b * p + 50) / 100);
}

/* Entradas del `split` para POST /v2/checkout_sessions. Con platformCLP = 0 (base < $5) va una sola
   entrada (la barbería con el 100 %): Fintoc no acepta montos en 0. */
export function buildSplit({ base, percent, rootId, platformId, autoFee }) {
  const amount = Math.round(Number(base) || 0);
  const platformCLP = platformShare(amount, percent);
  const sellerCLP = amount - platformCLP;
  const root = { entity_id: String(rootId), type: 'flat', amount: sellerCLP };
  if (autoFee) root.charge_processing_fee = true;
  const entries = platformCLP > 0 ? [root, { entity_id: String(platformId), type: 'flat', amount: platformCLP }] : [root];
  return { entries, platformCLP, sellerCLP, percent: Math.round(Number(percent)) };
}

const flag = (v, dflt) => {
  if (v === undefined || v === null || String(v).trim() === '') return dflt;
  return /^(1|true|yes|si|sí)$/i.test(String(v).trim());
};

/* Configuración del split desde el entorno → { ok, reason, percent, rootId, platformId, receiver, autoFee }.
   `reason` es un código estable (lo muestra el panel "Cobros en línea"). */
export function splitConfig(env = {}) {
  const rawPercent = env.PLATFORM_SPLIT_PERCENT;
  const percentStr = rawPercent === undefined || String(rawPercent).trim() === '' ? String(DEFAULT_SPLIT_PERCENT) : String(rawPercent).trim();
  const percent = /^\d+$/.test(percentStr) ? Number(percentStr) : NaN;
  const out = {
    percent: Number.isFinite(percent) ? percent : null,
    rootId: String(env.FINTOC_ROOT_ENTITY_ID || '').trim() || null,
    platformId: String(env.FINTOC_PLATFORM_ENTITY_ID || '').trim() || null,
    receiver: String(env.PLATFORM_RECEIVER || '').trim() || DEFAULT_PLATFORM_RECEIVER,
    autoFee: flag(env.FINTOC_AUTO_FEE_DEDUCTION, true),
  };
  let reason = null;
  if (!String(env.FINTOC_SECRET_KEY || '').trim()) reason = 'not_configured';
  else if (!out.rootId) reason = 'missing_root_entity';
  else if (!out.platformId) reason = 'missing_platform_entity';
  else if (!Number.isInteger(percent) || percent < 1 || percent > 30) reason = 'invalid_split_percent';
  return { ok: !reason, reason, ...out };
}

/* RN-06: ¿el split_applied del Payment Intent es el que enviamos? Según la guía de Fintoc "Accept split
   payments" (docs.fintoc.com, v2026-02-01): con descuento automático la comisión se descuenta del ABONO
   de quien tiene charge_processing_fee y "the split amounts don't change" → calculated_amount = amount
   enviado, exacto, en todas las entradas. Una entrada redirigida (redirected: true) a otra Entity no calza. */
export function splitMatches(sent = [], applied = []) {
  if (!Array.isArray(sent) || !Array.isArray(applied) || sent.length !== applied.length || !sent.length) return false;
  if (applied.some((e) => e?.redirected === true)) return false;
  const key = (e) => `${e.entity_id}:${Math.round(Number(e.calculated_amount ?? e.amount))}`;
  const a = sent.map((e) => `${e.entity_id}:${Math.round(Number(e.amount))}`).sort();
  const b = applied.map(key).sort();
  return a.every((x, i) => x === b[i]);
}

/* Lo que de verdad recibe la barbería por un cobro Fintoc: su parte del split menos la comisión de Fintoc
   (si se conoce y la paga ella: descuento automático). Sin split, el bruto menos la comisión. */
export function fintocNet({ amountCLP, split, feeCLP }) {
  const fee = Number.isFinite(Number(feeCLP)) && feeCLP !== null ? Math.round(Number(feeCLP)) : 0;
  const base = split && Number.isFinite(Number(split.sellerCLP)) ? Math.round(Number(split.sellerCLP)) : Math.round(Number(amountCLP) || 0);
  return { feeCLP: fee, netCLP: base - fee };
}
