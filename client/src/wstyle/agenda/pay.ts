// Pago en línea de la cita (SPEC-35): qué mostrar en /wstyle/cita/ según lo que dice el SERVER. El `?pago=` con que
// vuelve el checkout de Mercado Pago solo decide si esperar unos segundos ("Estamos confirmando tu pago…"); nunca
// marca nada como pagado (RN-07 / CB-05).

export type PayView = 'none' | 'due' | 'confirming' | 'confirming_slow' | 'failed' | 'paid' | 'refund_pending' | 'refund_in_progress' | 'refunded' | 'chargeback' | 'expired';
type PayLike = { status: string; payment: { method: string; status: string } };

// `returning`: valor de ?pago= ('approved' | 'pending' | 'failure' | 'error' de Mercado Pago; 'success' | 'cancel' de
// Fintoc; o null). `waited`: ya se esperó la
// respuesta del server el tiempo razonable sin novedades.
export function payView(appt: PayLike, returning: string | null, waited: boolean): PayView {
  const { method, status } = appt.payment;
  if (method !== 'online') return 'none';
  if (status === 'pagado') return 'paid';
  if (status === 'reembolso_pendiente') return 'refund_pending';
  // SPEC-70: Fintoc ya recibió el reembolso y lo está procesando.
  if (status === 'reembolso_en_curso') return 'refund_in_progress';
  if (status === 'reembolsado') return 'refunded';
  if (status === 'contracargo') return 'chargeback';
  if (appt.status !== 'pendiente_pago') return appt.status === 'cancelada' || appt.status === 'expirada' ? 'expired' : 'none';
  if (status === 'en_proceso') return 'confirming';
  if (status === 'rechazado') return 'failed';
  // SPEC-70: Fintoc solo manda a success_url cuando el cliente pagó; igual se espera al server (nunca "aprobado"
  // ni "Ir a pagar" por la URL). cancel_url = el cliente abandonó: no hay nada que esperar.
  if (returning === 'cancel') return 'failed';
  if (returning === 'success') return waited ? 'confirming_slow' : 'confirming';
  const back = returning === 'approved' || returning === 'pending' || returning === 'failure';
  if (back && !waited) return 'confirming';
  if (back && returning === 'failure') return 'failed';
  return 'due';
}

export function payTotalLabel(appt: PayLike): string {
  const { method, status } = appt.payment;
  if (method !== 'online') return 'Total · pago en el local';
  if (status === 'pagado' || status === 'contracargo') return 'Total · pagado en línea';
  if (status === 'reembolsado') return 'Total · reembolsado';
  if (status === 'reembolso_pendiente') return 'Total · por reembolsar';
  if (status === 'reembolso_en_curso') return 'Total · reembolso en curso';
  return 'Total · a pagar en línea';
}

// SPEC-70 RN-19: comprobante que ve el cliente. Sin proveedor = pago anterior (Mercado Pago).
type PayInfo = { provider?: string | null; operationId?: string | null; boletaFolio?: string | null };
export function paidWith(p: PayInfo): string {
  if (p.provider === 'fintoc') return `Pagado con Fintoc${p.operationId ? ` · N° de operación ${p.operationId}` : ''}`;
  return 'Pagado con Mercado Pago';
}
export const boletaLine = (p: PayInfo) => (p.boletaFolio ? `Boleta N° ${p.boletaFolio}` : null);
// Respaldo del pago en "Mis citas": una boleta marcada emitida sin folio no muestra "N° null".
export const receiptLabel = (b: { kind: string; label?: string; number: string | null }) =>
  b.kind === 'voucher_mp' ? 'Voucher MP' : b.number ? `Boleta N° ${b.number}` : 'Boleta emitida';

// SPEC-70: vuelta de la compra de una gift card. cancel/failure → falló sin consultar al server; el resto espera la
// confirmación (hasta 20 consultas) y después "sigue en proceso".
export const GIFT_RETURN_MAX_TRIES = 20;
export const giftReturnPolls = (result: string | null) => result !== 'cancel' && result !== 'failure';
export function giftReturnMode(result: string | null, tries: number): 'failed' | 'waiting' | 'slow' {
  if (!giftReturnPolls(result)) return 'failed';
  return tries >= GIFT_RETURN_MAX_TRIES ? 'slow' : 'waiting';
}
