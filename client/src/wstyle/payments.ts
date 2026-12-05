// Pagos y respaldo tributario (SPEC-37), compartido por el panel del super admin y el del barbero.
// El server calcula todo (estados, respaldo, neto/IVA, cuadre); acá solo tipos, textos y validación local.
import { api, API_BASE, ApiError } from './agenda/api';
import { clp, localDate } from './agenda/util';

// SPEC-70: voucher_fintoc / por_emitir vienen del registro de boletas (cobros Fintoc, señas, local, gift cards).
export type Backing = 'voucher_mp' | 'voucher_fintoc' | 'boleta_sii' | 'por_emitir' | 'sin_respaldo';
// SPEC-70: 'reembolso_en_curso' = reembolso pedido a Fintoc, esperando refund.succeeded (cuenta como aprobado).
export type PayStatus = 'aprobado' | 'pendiente' | 'rechazado' | 'reembolso_pendiente' | 'reembolso_en_curso' | 'reembolsado' | 'contracargo' | 'por_cobrar';
export type LocalMethod = 'efectivo' | 'transferencia' | 'tarjeta';

export interface Emitter { configured: boolean; label: string; name: string | null; provider: string; providerLabel: string; declaredModel: string }

export interface PaymentRow {
  id: string;
  appointmentId: string;
  appointment: { startsAt: string; status: string };
  customer: { name: string; email?: string | null; phone?: string | null };
  professional: { id: string; name: string };
  service: { name: string };
  // SPEC-56: 'deposit' = seña por transferencia confirmada (fila "Seña · transferencia").
  kind: 'online' | 'local' | 'deposit';
  reference?: string | null;
  duplicate: boolean;
  date: string;
  localDate: string;
  method: string;
  methodLabel: string;
  amountCLP: number;
  lines: { kind: string; label: string; amountCLP: number }[];
  status: PayStatus;
  statusLabel: string;
  refundedAt: string | null;
  mp: { paymentId: string; status: string | null; paymentType: string | null; feeCLP?: number; netReceivedCLP?: number } | null;
  tax: { netCLP: number; ivaCLP: number; estimated: boolean };
  backing: Backing | null;
  backingLabel: string | null;
  // SPEC-70: pasarela del cobro en línea (null = local, seña o gift card en el local).
  gateway?: 'fintoc' | 'mercadopago' | null;
  boletaNumber: string | null;
  taxModel: string | null;
  canRegisterBoleta: boolean;
}

export interface PaymentTotals {
  count: number; approvedCount: number; approvedCLP: number; refundsCLP: number; netSalesCLP: number; mpFeesCLP: number; mpNetReceivedCLP: number;
  byBacking: Record<Backing, number>;
  unbacked: { count: number; totalCLP: number };
  porCobrar: { count: number; totalCLP: number };
}
export interface PaymentsList { from: string; to: string; timezone: string; items: PaymentRow[]; warning: string; emitter: Emitter; totals?: PaymentTotals }

export interface BackingBucket { count: number; issuedCLP: number; refundedCLP: number; netCLP: number }
export interface Difference { paymentId: string; appointmentId: string; date: string; amountCLP: number; reason: string; message: string }
export interface Rendicion {
  month: string; from: string; to: string; timezone: string;
  emitter: Emitter; estimated: boolean; warning: string;
  totals: { approvedCount: number; approvedCLP: number; refundsCount: number; refundsCLP: number; netSalesCLP: number; netCLP: number; ivaCLP: number; mpFeesCLP: number; mpNetReceivedCLP: number };
  byBacking: Record<Backing, BackingBucket>;
  cuadre: { approvedMinusRefundsCLP: number; backedCLP: number; ok: boolean; differences: Difference[] };
  unbacked: PaymentRow[];
  porCobrar: { count: number; totalCLP: number };
  tramos: { model: string; label: string; from: string; to: string; count: number; totalCLP: number }[];
  sales: PaymentRow[];
  refunds: PaymentRow[];
  // SPEC-70: boletas fase 1, 10 % de la plataforma por receptor, comisiones de Fintoc y ventas fuera de Fintoc.
  // Opcional: un server anterior a SPEC-70 no lo manda.
  fase1?: RendicionFase1;
}

export interface RendicionFase1 {
  boletas: {
    voucherCount: number; voucherCLP: number; emitidas: number; emitidasCLP: number; pendientes: number; pendientesCLP: number;
    ncEmitidas: number; ncPendientes: number; cuadreOk: boolean; diferencias: (string | { message?: string; reason?: string; amountCLP?: number })[];
  };
  chargebacks?: { count: number; totalCLP: number };
  platform: { percent: number; byReceiver: { receiver: string; approvedCLP: number; refundedCLP: number; netCLP: number }[]; totalCLP: number };
  fintocFeesCLP: number | null;
  offlineSales: { depositsCLP: number; localCLP: number; platformFeePorLiquidarCLP: number | null };
  // channel: 'fintoc' | 'mercadopago' | 'deposit' | 'local' | 'giftcard'.
  byChannel: { channel: string; method: string; count: number; totalCLP: number }[];
  f29Note: string;
}

export interface PaymentFilters { from?: string; to?: string; professional?: string; method?: string; status?: string; backing?: string }

// Regla 5: la advertencia es fija (el server la manda; esta copia cubre una respuesta vieja).
export const TAX_WARNING = "El modelo voucher solo es válido si en el SII declaraste 'No emito boleta cuando recibo un pago electrónico'. Validar con contador.";

export const BACKING_LABEL: Record<Backing, string> = { voucher_mp: 'Voucher MP', voucher_fintoc: 'Voucher Fintoc', boleta_sii: 'Boleta SII', por_emitir: 'Por emitir', sin_respaldo: 'Sin respaldo' };
export const BACKING_TONE: Record<Backing, 'ok' | 'wait' | 'warn'> = { voucher_mp: 'ok', voucher_fintoc: 'ok', boleta_sii: 'ok', por_emitir: 'wait', sin_respaldo: 'warn' };
export const BACKING_ORDER: Backing[] = ['voucher_mp', 'voucher_fintoc', 'boleta_sii', 'por_emitir', 'sin_respaldo'];
export const STATUS_TONE: Record<PayStatus, 'ok' | 'wait' | 'warn' | 'off'> = {
  aprobado: 'ok', pendiente: 'wait', rechazado: 'off', reembolso_pendiente: 'wait', reembolso_en_curso: 'wait', reembolsado: 'off', contracargo: 'warn', por_cobrar: 'warn',
};
export const LOCAL_METHODS: [LocalMethod, string][] = [['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'], ['tarjeta', 'Tarjeta (POS del local)']];
// SPEC-70: "Fintoc" (cobros en línea nuevos); "Mercado Pago" se queda para los pagos anteriores.
export const METHOD_FILTERS: [string, string][] = [['', 'Todos'], ['fintoc', 'Fintoc'], ['online', 'Mercado Pago'], ['local', 'En el local (todos)'], ...LOCAL_METHODS, ['sena', 'Seña por transferencia']];
export const STATUS_FILTERS: [string, string][] = [
  ['', 'Todos'], ['aprobado', 'Aprobado'], ['pendiente', 'Pendiente'], ['rechazado', 'Rechazado'], ['reembolso_pendiente', 'Reembolso pendiente'],
  ['reembolso_en_curso', 'Reembolso en curso'], ['reembolsado', 'Reembolsado'], ['contracargo', 'Contracargo'], ['por_cobrar', 'Por cobrar'],
];

// Igual que el server (domain/tax.js): folio entero positivo; acepta "N° 1.234" o "#42". null = inválido.
export function parseBoleta(raw: string): string | null {
  const s = raw.trim().replace(/^(n\s*[°º.o]?|#)\s*/i, '').replace(/[.\s]/g, '');
  if (!/^\d{1,10}$/.test(s)) return null;
  const n = String(Number(s));
  return n === '0' ? null : n;
}
// Vacío = válido (la boleta es opcional al cobrar).
export const boletaProblem = (raw: string) => (!raw.trim() || parseBoleta(raw) ? null : 'Escribe solo el número de folio de la boleta (p.ej. 1234).');

const qs = (q: object) => new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '') as [string, string][]).toString();
const id = encodeURIComponent;
const post = <T,>(path: string, body: unknown) => api<T>(path, { method: 'POST', body });

export const payments = {
  adminList: (f: PaymentFilters) => api<PaymentsList>(`/api/admin/payments?${qs(f)}`),
  adminBoleta: (appointmentId: string, number: string) => post<{ payment: PaymentRow }>(`/api/admin/payments/${id(appointmentId)}/boleta`, { number }),
  rendicion: (month: string) => api<Rendicion>(`/api/admin/rendicion?${qs({ month })}`),
  proList: (f: PaymentFilters) => api<PaymentsList>(`/api/pro/payments?${qs(f)}`),
  proBoleta: (appointmentId: string, number: string) => post<{ payment: PaymentRow }>(`/api/pro/payments/${id(appointmentId)}/boleta`, { number }),
};

// CSV de la rendición: necesita la cookie de sesión → fetch con credenciales y un blob.
export async function downloadRendicionCsv(month: string) {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/admin/rendicion.csv?${qs({ month })}`, { credentials: 'include', signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new ApiError(0, 'network', 'No pudimos conectar con la agenda');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, String(data.error ?? 'error'), String(data.message ?? 'No pudimos exportar'), data);
  }
  return res.blob();
}

// ─── SPEC-70: Fintoc (split 90/10), boletas por emitir (fase 1) y textos por proveedor.
// Contrato: JSDoc de server/src/routes/admin.js. El client nunca ve llaves ni cuentas completas: solo el RUT
// enmascarado y los últimos 4 dígitos que devuelve el server.

export type OnlineProvider = 'fintoc' | 'mercadopago';
// status: 'operational' | 'pending' | 'rejected' | 'missing' | 'unknown' (contrato del server).
export interface FintocReceiver { entityId: string | null; status: string | null; holderIdMasked: string | null; accountLast4: string | null }
export interface OnlinePaymentsInfo {
  provider: OnlineProvider | 'none';
  mode: 'test' | 'live' | null;
  available: boolean;
  reason: string | null;
  splitPercent: number;
  receivers: { root: FintocReceiver | null; platform: (FintocReceiver & { receiver: string }) | null };
  splitUnavailableAt: string | null;
  lastSplitCheckAt: string | null;
}

export type TaxSourceKind = 'online' | 'deposit' | 'local' | 'giftcard';
export type TaxStatus = 'respaldado' | 'por_emitir' | 'emitida' | 'no_corresponde';
export interface TaxRecordRow {
  id: string;
  sourceKind: TaxSourceKind;
  docType: 39 | 61;
  kind: 'voucher' | 'boleta';
  status: TaxStatus;
  amountCLP: number;
  // Neto e IVA estimados que calcula el server (regla 2 de SPEC-37). Si faltan, se calculan acá igual.
  netCLP?: number;
  vatCLP?: number;
  // 'fintoc_transfer' | 'fintoc_card' | 'mercadopago' | 'deposit_transfer' | 'local_cash' | 'local_transfer' | 'local_card'
  // | 'giftcard_online' | 'giftcard_local'.
  method: string;
  chargedAt: string;
  issuedAt: string | null;
  folio: string | null;
  refFolio: string | null;
  customer: { name: string; rutMasked: string | null; email: string | null };
  detail: string;
  appointmentId: string | null;
  giftCardId: string | null;
}
export interface BoletaCounts { por_emitir: number; emitida: number; notasCreditoPorEmitir: number }
export interface BoletaList { items: TaxRecordRow[]; counts: BoletaCounts }
export type BoletaFilter = 'por_emitir' | 'emitida' | 'all';

// Nombre del proveedor de un pago. Sin proveedor guardado = pago anterior a SPEC-70 → Mercado Pago (CB-16).
export const providerName = (p?: string | null) => (p === 'fintoc' ? 'Fintoc' : 'Mercado Pago');
// Botón mientras se abre el checkout. Si todavía no se sabe el proveedor, un texto neutro (nunca uno equivocado).
export const openingLabel = (p?: string | null) => (p === 'fintoc' ? 'Abriendo Fintoc…' : p === 'mercadopago' ? 'Abriendo Mercado Pago…' : 'Abriendo el pago…');
// SPEC-70: textos del cliente antes de pagar, con el proveedor activo del catálogo (payments.provider). Sin proveedor
// conocido, un texto neutro (nunca uno equivocado).
export function onlineOptionMeta(p?: string | null) {
  const hold = 'Te guardamos la hora 15 minutos mientras pagas.';
  if (p === 'fintoc') return `Con Fintoc (transferencia bancaria o tarjeta). ${hold}`;
  if (p === 'mercadopago') return `Con Mercado Pago (tarjeta de crédito, débito o prepago). ${hold}`;
  return `Pago seguro en línea. ${hold}`;
}
// Nombre (con espacio) para "Costo de pagos (<nombre>X %)"; vacío si no se sabe.
export const payCostName = (p?: string | null) => (p === 'fintoc' ? 'Fintoc ' : p === 'mercadopago' ? 'Mercado Pago ' : '');
export const openTargetName = (p?: string | null) => (p === 'fintoc' ? 'Fintoc' : p === 'mercadopago' ? 'Mercado Pago' : 'el pago');
// Respaldo boleta SII en el panel: sin folio (marcada en "Boletas por emitir" sin N°) no se muestra un número.
export const boletaSiiLabel = (n?: string | null) => (n ? `Boleta SII N° ${n}` : 'Boleta SII emitida');
// [Boleta emitida]: hoy → sin issuedAt (el server usa "ahora"); otro día → solo 'YYYY-MM-DD' (el server lo lee como
// día de Chile). Nunca una hora con zona fija: '-03:00' es futuro antes del mediodía y falla en invierno (-04).
export function issueBody({ folio, date, today }: { folio: string; date: string; today: string }): { folio?: string; issuedAt?: string } {
  return { ...(folio ? { folio } : {}), ...(date && date !== today ? { issuedAt: date } : {}) };
}
// Configuración → tarifa de servicio: la comisión es la del proveedor del negocio.
export function feeLabels(p?: string | null) {
  const who = p === 'fintoc' ? 'Fintoc' : p === 'mercadopago' ? 'Mercado Pago' : 'la pasarela de pago';
  const hint = p === 'mercadopago'
    ? 'Tarifa de tu cuenta de Mercado Pago (Checkout, dinero al instante: 3,19 %).'
    : p === 'fintoc' ? 'Comisión que cobra Fintoc por cada pago (revísala en tu contrato con Fintoc).' : 'Comisión que cobra la pasarela por cada pago.';
  return { label: `Comisión de ${who} (costo de pagos)`, vat: `Cobrar también el IVA (19 %) de la comisión de ${who}`, hint };
}
export const gatewayLabel = (g?: string | null) => (g === 'fintoc' ? 'Fintoc' : g === 'mercadopago' ? 'Mercado Pago' : 'la pasarela');
export const F29_HINT = 'El SII arma el Registro de Compras y Ventas con los comprobantes de pago electrónico que valen como boleta y las boletas electrónicas; esta rendición sirve para revisar que calce antes de presentar el F29 en sii.cl (eso lo haces tú, con tu clave tributaria). Las boletas reembolsadas se anulan con una nota de crédito (tipo 61) en el SII.';
export const REFUND_IN_PROGRESS_TEXT = 'Reembolso en curso: Fintoc lo reintentará hasta 5 días hábiles';

// Regla 2 de SPEC-37 (igual que server/src/domain/tax.js): los precios incluyen IVA → neto = round(total / 1,19).
export function taxSplit(totalCLP: number) {
  const total = Math.round(Number(totalCLP) || 0);
  const netCLP = Math.round(total / 1.19);
  return { netCLP, ivaCLP: total - netCLP };
}

// 'DD-MM-YYYY' en hora de Chile (lo que pide la app del SII).
export function boletaDate(iso: string) {
  const d = localDate(iso);
  return `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;
}

const METHOD: Record<string, string> = {
  fintoc_transfer: 'Fintoc · transferencia', fintoc_card: 'Fintoc · tarjeta', fintoc_apple_pay: 'Fintoc · Apple Pay', mercadopago: 'Mercado Pago',
  deposit_transfer: 'Seña por transferencia', local_cash: 'En el local · Efectivo', local_transfer: 'En el local · Transferencia', local_card: 'En el local · Tarjeta',
  giftcard_online: 'Gift card · en línea', giftcard_local: 'Gift card · en el local',
};
const PAY_TYPE: Record<string, string> = { bank_transfer: 'transferencia', transfer: 'transferencia', card: 'tarjeta', apple_pay: 'Apple Pay' };
const GATEWAY_METHOD: Record<string, string> = { fintoc: 'Fintoc', mercadopago: 'Mercado Pago', banco_estado: 'Botón BancoEstado' };
const LOCAL_NAME: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' };
export function taxMethodLabel(r: Pick<TaxRecordRow, 'sourceKind' | 'method'>) {
  const m = r.method ?? '';
  if (METHOD[m]) return METHOD[m];
  if (r.sourceKind === 'deposit') return 'Seña por transferencia';
  if (r.sourceKind === 'local') return `En el local · ${LOCAL_NAME[m] ?? m}`;
  if (r.sourceKind === 'giftcard') return `Gift card · ${PAY_TYPE[m] ? `Fintoc · ${PAY_TYPE[m]}` : LOCAL_NAME[m] ?? m}`;
  if (PAY_TYPE[m]) return `Fintoc · ${PAY_TYPE[m]}`;
  if (m === 'fintoc') return 'Fintoc';
  if (m === 'mercadopago' || m === 'online') return 'Mercado Pago';
  return `En línea · ${m}`;
}

export const docTitle = (r: Pick<TaxRecordRow, 'docType'>) => (r.docType === 61 ? 'Nota de crédito electrónica (tipo 61)' : 'Boleta electrónica (tipo 39)');
export const customerLine = (c: TaxRecordRow['customer']) => [c.name || 'Cliente', c.rutMasked ? `RUT ${c.rutMasked}` : null, c.email].filter(Boolean).join(' · ');

// Campos de una fila, en el orden en que se copian a la app del SII ([Copiar] por campo y [Copiar todo]).
export function boletaFields(r: TaxRecordRow): { key: string; label: string; value: string }[] {
  const t = typeof r.netCLP === 'number' && typeof r.vatCLP === 'number' ? { netCLP: r.netCLP, ivaCLP: r.vatCLP } : taxSplit(r.amountCLP);
  return [
    { key: 'date', label: 'Fecha', value: boletaDate(r.chargedAt) },
    { key: 'total', label: 'Monto total', value: clp.format(r.amountCLP) },
    { key: 'net', label: 'Neto estimado', value: clp.format(t.netCLP) },
    { key: 'iva', label: 'IVA estimado', value: clp.format(t.ivaCLP) },
    { key: 'detail', label: 'Detalle', value: r.detail },
    ...(r.docType === 61 && r.refFolio ? [{ key: 'ref', label: 'Referencia', value: `boleta N° ${r.refFolio}` }] : []),
    { key: 'method', label: 'Medio', value: taxMethodLabel(r) },
    { key: 'customer', label: 'Cliente', value: customerLine(r.customer) },
  ];
}
export const boletaCopyAll = (r: TaxRecordRow) => [docTitle(r), ...boletaFields(r).map((f) => `${f.label}: ${f.value}`)].join('\n');

// [Deshacer] solo el mismo día de la emisión (hora de Chile). El server lo revalida (409).
export const undoable = (r: Pick<TaxRecordRow, 'status' | 'issuedAt'>, now = Date.now()) =>
  r.status === 'emitida' && Boolean(r.issuedAt) && localDate(r.issuedAt as string) === localDate(now);

// Contador del menú y de la tarjeta de Inicio: boletas + notas de crédito por emitir.
export const boletasDue = (c?: Partial<BoletaCounts> | null) => (c?.por_emitir ?? 0) + (c?.notasCreditoPorEmitir ?? 0);

// Estado de una Entity de Fintoc en palabras: operativo, en revisión o rechazado.
export function entityStatusLabel(s?: string | null) {
  if (!s || s === 'missing') return 'sin configurar';
  if (s === 'operational') return 'operativo';
  if (s === 'unknown') return 'sin respuesta de Fintoc';
  if (/reject|suspend|disabled|blocked|denied/.test(s)) return 'rechazado';
  return 'en revisión';
}
export const entityTone = (s?: string | null): 'ok' | 'wait' | 'warn' => (s === 'operational' ? 'ok' : ['rechazado', 'sin configurar'].includes(entityStatusLabel(s)) ? 'warn' : 'wait');

export function receiverLine(which: 'root' | 'platform', i: Pick<OnlinePaymentsInfo, 'splitPercent' | 'receivers'>) {
  const p = i.splitPercent;
  if (which === 'root') return `Barbería ${100 - p} % (${entityStatusLabel(i.receivers.root?.status)})`;
  const r = i.receivers.platform;
  return `Plataforma ${p} %: ${r?.receiver || 'sin receptor'} (${entityStatusLabel(r?.status)})`;
}

// Motivos conocidos del server (RN-03 / RN-04). Uno nuevo se muestra tal cual.
const REASONS: Record<string, string> = {
  split_not_available: 'Fintoc todavía no habilita el split en producción para esta organización (se reintenta una vez al día o con "Volver a comprobar")',
  split_unavailable: 'El reparto 90/10 no está disponible',
  missing_secret_key: 'Falta la llave secreta de Fintoc en el servidor',
  missing_root_entity: 'Falta el receptor de la barbería (FINTOC_ROOT_ENTITY_ID) en el servidor',
  missing_platform_entity: 'Falta el receptor del 10 % (FINTOC_PLATFORM_ENTITY_ID) en el servidor',
  missing_config: 'Falta configuración de Fintoc en el servidor',
  not_configured: 'Fintoc no está configurado en el servidor (falta la llave secreta)',
  invalid_percent: 'El porcentaje de la plataforma está fuera de 1 a 30 %',
  invalid_split_percent: 'El porcentaje de la plataforma (PLATFORM_SPLIT_PERCENT) está fuera de 1 a 30 %',
  status_unknown: 'Todavía no sabemos el estado de los receptores en Fintoc (prueba "Volver a comprobar")',
  mercadopago_blocked_in_production: 'Mercado Pago está deshabilitado en producción (cobra el 100 % a una sola cuenta)',
  root_not_operational: 'La cuenta de la barbería en Fintoc no está operativa',
  platform_not_operational: 'El receptor del 10 % no está operativo en Fintoc',
  entity_not_operational: 'Un receptor no está operativo en Fintoc',
  missing_charge_processing_fee: 'Fintoc pide indicar quién paga la comisión (revisar FINTOC_AUTO_FEE_DEDUCTION)',
  charge_processing_fee_not_allowed: 'Fintoc no permite descontar la comisión del receptor (revisar FINTOC_AUTO_FEE_DEDUCTION)',
  mercadopago_disabled_in_production: 'Mercado Pago está deshabilitado en producción (cobra el 100 % a una sola cuenta)',
  provider_none: 'El pago en línea está apagado en el servidor',
};
export const reasonText = (r?: string | null) => (r ? REASONS[r] ?? r : 'Motivo no informado');

export function onlineSummary(i: OnlinePaymentsInfo) {
  if (!i.available) return `Cobros en línea: no disponibles · ${reasonText(i.reason)}`;
  return `Cobros en línea: disponibles · ${receiverLine('root', i)} · ${receiverLine('platform', i)}`;
}

export const platformLine = (percent: number, receiver: string) => `${percent} % plataforma (${receiver})`;

export const onlinePayments = {
  info: () => api<OnlinePaymentsInfo>('/api/admin/online-payments'),
  recheck: () => post<OnlinePaymentsInfo>('/api/admin/online-payments/recheck', {}),
};
export const boletas = {
  list: (q: { status?: BoletaFilter; month?: string } = {}) => api<BoletaList>(`/api/admin/boletas?${qs(q)}`),
  markIssued: (rid: string, body: { folio?: string; issuedAt?: string }) => post<{ item: TaxRecordRow; warning?: 'folio_repetido' }>(`/api/admin/boletas/${id(rid)}/issued`, body),
  undo: (rid: string) => post<{ item: TaxRecordRow }>(`/api/admin/boletas/${id(rid)}/undo`, {}),
};

export const CHANNEL_LABEL: Record<string, string> = { fintoc: 'Fintoc', mercadopago: 'Mercado Pago', deposit: 'Seña por transferencia', local: 'En el local', giftcard: 'Gift cards' };
// Medio de una fila "por canal": los códigos del server en palabras (uno nuevo se muestra tal cual).
export const channelMethodLabel = (m: string) => METHOD[m] ?? GATEWAY_METHOD[m] ?? PAY_TYPE[m] ?? LOCAL_NAME[m] ?? m;
