/* Proveedor del cobro en línea (SPEC-70 RN-04): fintoc | mercadopago | none.

   - Por defecto `fintoc` si hay FINTOC_SECRET_KEY; si no, `mercadopago` solo fuera de producción
     (Checkout Pro single-seller cobra el 100 % a una sola cuenta: prohibido en producción).
   - ONLINE_PAYMENTS_PROVIDER explícito manda, salvo `mercadopago` en producción → `none` + log.
   - Producción = NODE_ENV=production o Render (RENDER=true), igual que lib/receipts.js.
   El código de Mercado Pago (SPEC-35) sigue vivo para TERMINAR pagos existentes (webhook,
   conciliación y reembolso) aunque el proveedor activo sea otro (CB-16). */

export const PROVIDERS = ['fintoc', 'mercadopago', 'none'];

export const isProduction = (env = {}) => env.NODE_ENV === 'production' || Boolean(env.RENDER);

export function resolveProvider(env = {}, logger = console) {
  const production = isProduction(env);
  const hasFintoc = Boolean(String(env.FINTOC_SECRET_KEY || '').trim());
  const hasMp = Boolean(String(env.MP_ACCESS_TOKEN || '').trim());
  const wanted = String(env.ONLINE_PAYMENTS_PROVIDER || '').trim().toLowerCase();
  if (wanted && !PROVIDERS.includes(wanted)) logger.warn?.(`[pagos] ONLINE_PAYMENTS_PROVIDER "${wanted}" no existe (fintoc | mercadopago | none): se usa el default`);
  const explicit = PROVIDERS.includes(wanted) ? wanted : '';

  if (explicit === 'none') return { provider: 'none', production, reason: 'provider_none' };
  if (explicit === 'fintoc') return { provider: 'fintoc', production, reason: hasFintoc ? null : 'not_configured' };
  if (explicit === 'mercadopago') {
    if (production) {
      logger.warn?.('[pagos] ONLINE_PAYMENTS_PROVIDER=mercadopago se ignora en producción (cobra el 100 % a una sola cuenta): pago en línea apagado');
      return { provider: 'none', production, reason: 'mercadopago_blocked_in_production' };
    }
    return { provider: 'mercadopago', production, reason: hasMp ? null : 'not_configured' };
  }
  if (hasFintoc) return { provider: 'fintoc', production, reason: null };
  if (hasMp && !production) return { provider: 'mercadopago', production, reason: null };
  if (hasMp && production) logger.warn?.('[pagos] MP_ACCESS_TOKEN presente en producción sin Fintoc: el pago en línea queda apagado (RN-04)');
  return { provider: 'none', production, reason: hasMp ? 'mercadopago_blocked_in_production' : 'not_configured' };
}
