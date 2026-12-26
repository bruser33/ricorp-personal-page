/* Proveedor de pagos del Banco de proyectos (SPEC-75). domain/banco.js depende SOLO de este contrato:
   cambiar Mercado Pago por Whop (planificado) es escribir otro `create…Provider` con la misma forma y
   elegirlo en app.js. Nada más del dominio cambia.

   @typedef {Object} CheckoutRequest
   @property {string} userId     Va como referencia externa: así el webhook sabe de quién es el pago.
   @property {string} email
   @property {number} priceCLP
   @property {string} backUrl    A dónde vuelve la persona después de pagar (nunca decide el acceso, RN-04).

   @typedef {Object} BillingEvent
   @property {string} key            Clave de idempotencia de ESTA notificación.
   @property {string} externalId     Id de la suscripción en el proveedor.
   @property {string|null} userRef   userId que mandamos en el checkout, leído desde el proveedor.
   @property {string} providerStatus Estado crudo en el proveedor (para auditoría).
   @property {'active'|'inactive'|null} access  Lo que significa para el acceso (null = sin cambio).

   @typedef {Object} PaymentProvider
   @property {string} id
   @property {boolean} configured
   @property {string|null} mode   'sandbox' | 'production' | null
   @property {(req: CheckoutRequest) => Promise<{checkoutUrl: string, externalId: string, status: string}>} createCheckout
   @property {(req: import('express').Request, now: number) => Promise<
     {reply: [number, object]} | {event: BillingEvent}>} parseWebhook
     Verifica la firma y devuelve el evento leído DESDE EL PROVEEDOR, o la respuesta HTTP a dar. */
import { createMercadoPagoClient, verifySignature } from './mercadopago.js';

/* Estado del preapproval en Mercado Pago → acceso. `pending` no cambia nada. */
export const MP_TO_ACCESS = { authorized: 'active', paused: 'inactive', cancelled: 'inactive' };

/** @returns {PaymentProvider} */
export function createMercadoPagoProvider({ env, fetchImpl = fetch, logger = console }) {
  const mp = createMercadoPagoClient({ accessToken: env.BANCO_MP_ACCESS_TOKEN, fetchImpl, baseUrl: env.MP_API_BASE });
  return {
    id: 'mercadopago',
    configured: mp.configured,
    mode: mp.mode,

    async createCheckout({ userId, email, priceCLP, backUrl, idempotencyKey }) {
      const pre = await mp.createPreapproval(
        {
          reason: 'Banco de proyectos ricorp.cl — Acceso mensual',
          external_reference: String(userId),
          payer_email: email,
          back_url: backUrl,
          auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: priceCLP, currency_id: 'CLP' },
          status: 'pending',
        },
        { idempotencyKey }
      );
      return { checkoutUrl: pre?.init_point || '', externalId: String(pre?.id ?? ''), status: pre?.status || 'pending' };
    },

    async parseWebhook(req, now) {
      const dataId = req.query?.['data.id'] ?? req.body?.data?.id ?? req.query?.id;
      const requestId = req.get('x-request-id') || '';
      const sig = verifySignature({ secret: env.BANCO_MP_WEBHOOK_SECRET, header: req.get('x-signature'), requestId, dataId: dataId ? String(dataId) : '', now });
      if (!sig.ok) {
        logger.warn?.(`[banco] webhook con firma inválida (${sig.reason})`);
        return { reply: [401, { ok: false, error: 'invalid_signature' }] };
      }
      const type = String(req.query?.type || req.body?.type || req.query?.topic || '');
      if (!/preapproval/.test(type) || !dataId) return { reply: [200, { ok: true, ignored: 'type' }] };
      if (!mp.configured) return { reply: [503, { ok: false, error: 'payments_not_configured' }] };
      let pre;
      try {
        pre = await mp.getPreapproval(dataId);
      } catch (err) {
        logger.error(`[banco] mp leer preapproval: ${err.message}`);
        /* 5xx: Mercado Pago reintenta la notificación más tarde. */
        return { reply: [502, { ok: false, error: 'mp_error' }] };
      }
      const externalId = String(pre.id ?? dataId);
      return {
        event: {
          key: requestId || `${externalId}:${pre.status}:${pre.last_modified || ''}`,
          externalId,
          userRef: pre.external_reference ? String(pre.external_reference) : null,
          providerStatus: String(pre.status || ''),
          access: MP_TO_ACCESS[pre.status] ?? null,
        },
      };
    },
  };
}
