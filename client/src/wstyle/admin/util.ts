// Funciones puras del panel del super admin (probadas en util.test.ts).
import type { AdminService, ExportContent, MembershipStatus, WeekDay } from './api';

export type AdminSection = 'inicio' | 'barberos' | 'citas' | 'pagos' | 'rendicion' | 'mensajes' | 'gift-cards' | 'carta' | 'estilos' | 'resenas' | 'horario' | 'estadisticas' | 'puntos' | 'difusion' | 'configuracion' | 'auditoria';
export const SECTIONS: { key: AdminSection; label: string; path: string }[] = [
  { key: 'inicio', label: 'Inicio', path: '/wstyle/admin/' },
  { key: 'barberos', label: 'Barberos', path: '/wstyle/admin/barberos/' },
  { key: 'citas', label: 'Citas', path: '/wstyle/admin/citas/' },
  // SPEC-37: pagos con su respaldo tributario y la rendición mensual.
  { key: 'pagos', label: 'Pagos', path: '/wstyle/admin/pagos/' },
  { key: 'rendicion', label: 'Rendición', path: '/wstyle/admin/rendicion/' },
  // SPEC-53: WhatsApp a los clientes (por salir, enviados y fallidos).
  { key: 'mensajes', label: 'Mensajes', path: '/wstyle/admin/mensajes/' },
  // SPEC-60: gift cards (emitir, saldo, anular).
  { key: 'gift-cards', label: 'Gift cards', path: '/wstyle/admin/gift-cards/' },
  { key: 'carta', label: 'Carta', path: '/wstyle/admin/carta/' },
  // SPEC-59: catálogo de fotos de estilos que el cliente ve al reservar.
  { key: 'estilos', label: 'Estilos', path: '/wstyle/admin/estilos/' },
  // SPEC-52: reseñas de clientes (ocultar / mostrar).
  { key: 'resenas', label: 'Reseñas', path: '/wstyle/admin/resenas/' },
  { key: 'horario', label: 'Horario', path: '/wstyle/admin/horario/' },
  { key: 'estadisticas', label: 'Estadísticas', path: '/wstyle/admin/estadisticas/' },
  // SPEC-57: productos canjeables, canjes por entregar y saldos de clientes.
  { key: 'puntos', label: 'Puntos', path: '/wstyle/admin/puntos/' },
  // SPEC-58: kit para compartir el link de reservas (QR, cartel, placa de Instagram y textos).
  { key: 'difusion', label: 'Difusión', path: '/wstyle/admin/difusion/' },
  { key: 'configuracion', label: 'Configuración', path: '/wstyle/admin/configuracion/' },
  { key: 'auditoria', label: 'Auditoría', path: '/wstyle/admin/auditoria/' },
];

/* /wstyle/admin/carta/ → 'carta'. Cualquier otra cosa bajo /wstyle/admin/ → 'inicio'. */
export function sectionFromPath(pathname: string): AdminSection {
  const m = (pathname.replace(/\/+$/, '') + '/').match(/\/wstyle\/admin\/([a-z-]+)\/$/);
  const key = m?.[1] as AdminSection | undefined;
  return key && SECTIONS.some((s) => s.key === key) ? key : 'inicio';
}

export const MEMBERSHIP_LABEL: Record<MembershipStatus, string> = { pending: 'Por aprobar', approved: 'Aprobado', rejected: 'Rechazado', suspended: 'Suspendido' };
export const MEMBERSHIP_TONE: Record<MembershipStatus, 'wait' | 'ok' | 'off' | 'warn'> = { pending: 'wait', approved: 'ok', rejected: 'off', suspended: 'warn' };

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  pendiente: 'Por cobrar', cobrado: 'Cobrado', pago_pendiente: 'Terminó sin cobrar', pagado: 'Pagado en línea', reembolso_pendiente: 'Reembolso pendiente',
  // SPEC-35 (en línea)
  en_proceso: 'Pago en proceso', rechazado: 'Pago rechazado', reembolsado: 'Reembolsado', contracargo: 'Contracargo',
  // SPEC-70 (Fintoc): reembolso pedido, esperando refund.succeeded.
  reembolso_en_curso: 'Reembolso en curso',
};
// SPEC-70 CB-06: un pago de Fintoc con Botón BancoEstado necesita la cuenta del cliente para el reembolso.
// Se pide si el server lo marca (refundNeedsAccount) o si el reembolso respondió que falta la cuenta.
export const REFUND_ACCOUNT_CODES = ['bank_account_required', 'recipient_account_required', 'missing_recipient_account'];
type RefundTarget = { provider?: string; refundNeedsAccount?: boolean };
// Sin duplicateId se evalúa el pago principal; con duplicateId, la bandera del duplicado (cada pago tiene su medio).
export const needsRefundAccount = (p: RefundTarget & { duplicates?: (RefundTarget & { mpPaymentId: string })[] }, lastErrorCode?: string | null, duplicateId?: string | null) => {
  const target: RefundTarget | undefined = duplicateId ? p.duplicates?.find((d) => d.mpPaymentId === duplicateId) : p;
  return target?.provider === 'fintoc' && (target.refundNeedsAccount === true || REFUND_ACCOUNT_CODES.includes(lastErrorCode ?? ''));
};
export function refundAccountProblem(a: { holderId: string; institutionId: string; accountType: string; accountNumber: string }): string | null {
  if (!/^\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK]$/.test(a.holderId.trim())) return 'Escribe el RUT del cliente (p.ej. 12.345.678-5).';
  if (!a.institutionId.trim()) return 'Elige el banco del cliente.';
  if (!a.accountType) return 'Elige el tipo de cuenta.';
  if (!/^\d{4,20}$/.test(a.accountNumber.replace(/[\s-]/g, ''))) return 'Escribe el N° de cuenta (solo números).';
  return null;
}
// "pendiente" significa "por cobrar en el local" o "esperando el pago en línea" según el método.
export const paymentLabel = (p: { method: string; status: string }) =>
  p.method === 'online' && p.status === 'pendiente' ? 'Esperando el pago' : PAYMENT_STATUS_LABEL[p.status] ?? p.status;
export const STATUS_OPTIONS: [string, string][] = [
  ['pendiente', 'Esperando confirmación'], ['confirmada', 'Confirmada'], ['propuesta_cambio', 'Propuesta de cambio'], ['invitacion_enviada', 'Invitación enviada'],
  ['en_curso', 'En curso'], ['terminada', 'Terminada'], ['cancelada', 'Cancelada'], ['expirada', 'Expirada'], ['no_asistio', 'No asistió'], ['pendiente_pago', 'Esperando el pago'], ['pendiente_sena', 'Pendiente de seña'],
];

export const WEEKDAY_NAMES = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

/* CB-08: el HTML publicado (services.json) tiene precios/servicios distintos a los de la BD. */
export interface PriceDiff { id: string; name: string; published: number | null; current: number | null }
export function publishedDiff(published: { id?: string; name?: string; priceCLP?: unknown }[], current: Pick<AdminService, 'id' | 'name' | 'priceCLP' | 'active' | 'archived'>[]): PriceDiff[] {
  const live = current.filter((s) => s.active && !s.archived);
  const out: PriceDiff[] = [];
  for (const s of live) {
    const p = published.find((x) => x.id === s.id);
    const price = typeof p?.priceCLP === 'number' ? p.priceCLP : p ? Number(p.priceCLP) : null;
    if (!p || price !== s.priceCLP) out.push({ id: s.id, name: s.name, published: p ? price : null, current: s.priceCLP });
  }
  for (const p of published) if (p.id && !live.some((s) => s.id === p.id)) out.push({ id: p.id, name: String(p.name ?? p.id), published: typeof p.priceCLP === 'number' ? p.priceCLP : null, current: null });
  return out;
}

/* "Exportar a JSON": services.json con el mismo formato que el archivo del repo (SPEC-51: { categories, services },
   una línea por categoría y por servicio). */
export function servicesJsonText(content: Pick<ExportContent, 'categories' | 'services'>): string {
  const line = (o: object) => '    { ' + Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ') + ' }';
  const cats = (content.categories ?? []).map((c) => line({ id: c.id, name: c.name, note: c.note }));
  const svcs = content.services.map((s) => line({ id: s.id, name: s.name, description: s.description, priceCLP: s.priceCLP, durationMin: s.durationMin, category: s.category, homeServiceAllowed: s.homeServiceAllowed }));
  return '{\n  "categories": [\n' + cats.join(',\n') + (cats.length ? '\n' : '') + '  ],\n  "services": [\n' + svcs.join(',\n') + (svcs.length ? '\n' : '') + '  ]\n}\n';
}
export const hoursJsonText = (hours: ExportContent['hours']) => JSON.stringify(hours, null, 2) + '\n';

/* Mes en curso (o el de una fecha) como rango de fechas locales. */
export function monthOf(date: string) {
  const [y, m] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${date.slice(0, 7)}-01`, to: `${date.slice(0, 7)}-${String(last).padStart(2, '0')}` };
}
export function shiftMonth(date: string, n: number) {
  const [y, m] = date.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}
export const monthLabel = (date: string) => new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(date.slice(0, 7) + '-15T12:00:00Z'));

/* Validación local del horario (el server revalida): HH:mm, apertura < cierre, sin superposición. */
const toMin = (t: string) => (t === '24:00' ? 1440 : Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)));
export function weekProblems(week: WeekDay[]): Record<number, string> {
  const out: Record<number, string> = {};
  for (const d of week) {
    const rs = [...d.ranges].sort((a, b) => toMin(a.opens) - toMin(b.opens));
    for (const [i, r] of rs.entries()) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.opens) || !/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(r.closes)) { out[d.weekday] = 'Revisa las horas.'; break; }
      if (toMin(r.opens) >= toMin(r.closes)) { out[d.weekday] = 'El cierre tiene que ser después de la apertura.'; break; }
      if (i > 0 && toMin(r.opens) < toMin(rs[i - 1].closes)) { out[d.weekday] = 'Los rangos se superponen.'; break; }
    }
  }
  return out;
}

/* Precio y duración como los valida el server (CB-06). null = válido. */
export function priceProblem(v: string): string | null {
  if (!/^\d+$/.test(v.trim())) return 'Ingresa un precio entero en pesos, sin puntos ni decimales.';
  const n = Number(v);
  return n > 0 && n <= 10_000_000 ? null : 'El precio tiene que ser mayor que 0.';
}
export function durationProblem(v: string): string | null {
  if (!/^\d+$/.test(v.trim())) return 'Ingresa los minutos.';
  const n = Number(v);
  return n >= 5 && n <= 240 && n % 5 === 0 ? null : 'Entre 5 y 240 minutos, en múltiplos de 5.';
}

/* Nombre legible de una acción de auditoría. */
export const AUDIT_LABEL: Record<string, string> = {
  'giftcard.issue': 'Emitió gift card', 'giftcard.void': 'Anuló gift card', 'giftcard.extend': 'Extendió gift card', 'giftcard.resend': 'Reenvió gift card',
  'barber.approve': 'Aprobó barbero', 'barber.reject': 'Rechazó barbero', 'barber.suspend': 'Suspendió barbero', 'barber.reactivate': 'Reactivó barbero', 'barber.reopen': 'Reabrió postulación',
  'barber.profile': 'Editó perfil de barbero', 'barber.services': 'Editó servicios de barbero', 'barber.availability': 'Editó disponibilidad de barbero', 'barber.home-service': 'Editó domicilio de barbero',
  'appointment.confirm': 'Confirmó cita', 'appointment.reject': 'Rechazó cita', 'appointment.cancel': 'Canceló cita', 'appointment.propose': 'Propuso cambio', 'appointment.start': 'Inició cita',
  'appointment.finish': 'Terminó cita', 'appointment.no_show': 'Marcó inasistencia', 'appointment.collect': 'Marcó cobrado', 'appointment.reassign': 'Reasignó cita', 'appointment.create': 'Agendó cita',
  'appointments.export': 'Exportó CSV', 'service.create': 'Creó servicio', 'service.update': 'Editó servicio', 'service.price': 'Cambió precio', 'service.archive': 'Archivó servicio', 'service.delete': 'Borró servicio',
  'service.category': 'Cambió categoría de servicio', 'service.category.create': 'Creó categoría', 'service.category.update': 'Editó categoría', 'service.category.reorder': 'Reordenó categorías', 'service.category.delete': 'Borró categoría',
  'content.export': 'Exportó JSON', 'schedule.hours': 'Cambió horario', 'schedule.closure_add': 'Agregó cierre', 'schedule.closure_remove': 'Quitó cierre', 'settings.update': 'Cambió configuración', 'account.password': 'Cambió su contraseña',
  'whatsapp.stop': 'Frenó un WhatsApp', 'whatsapp.retry': 'Reintentó un WhatsApp', 'settings.whatsapp': 'Cambió avisos por WhatsApp',
  // SPEC-57
  'points.config': 'Cambió el programa de puntos', 'points.product_create': 'Creó producto canjeable', 'points.product_update': 'Editó producto canjeable',
  'points.product_activate': 'Activó producto canjeable', 'points.product_deactivate': 'Desactivó producto canjeable', 'points.product_delete': 'Borró producto canjeable',
  'points.product_reorder': 'Reordenó productos canjeables', 'points.redemption_deliver': 'Entregó canje', 'points.redemption_cancel': 'Anuló canje',
  'points.adjust': 'Ajustó puntos', 'points.revert': 'Revirtió puntos',
  'review.hide': 'Ocultó reseña', 'review.show': 'Mostró reseña',
  'payment.boleta': 'Registró N° de boleta', 'rendicion.export': 'Exportó rendición', 'appointment.refund': 'Reembolsó pago', 'appointment.refund_failed': 'Reembolso fallido',
};

/* Nombre legible de un origen en Estadísticas. Los desconocidos (p. ej. "tiktok") se muestran tal cual (texto). */
export const ORIGIN_LABEL: Record<string, string> = {
  cartel: 'Cartel y QR', instagram_historia: 'Instagram (historia)', instagram_bio: 'Instagram (bio)', whatsapp: 'WhatsApp', directo: 'Directo (sin link del kit)', sin_dato: 'Sin dato (reservas anteriores al kit)',
};
export const originLabel = (o: string) => ORIGIN_LABEL[o] ?? o;
