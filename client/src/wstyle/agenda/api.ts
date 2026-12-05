import type { GiftCardInfo, PricingView, Rates } from './pricing';
import type { Reference } from './styles';
// Cliente HTTP de la agenda (SPEC-32). Misma base que Contacto (VITE_API_URL). La sesión viaja en una cookie
// httpOnly: front y API tienen que estar en el MISMO host (localhost ↔ localhost; 127.0.0.1 es otro sitio y la
// cookie no viaja). Todo error vuelve como ApiError con el código estable del server.

export const API_BASE = (import.meta.env.VITE_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;
  data: Record<string, unknown>;
  constructor(status: number, code: string, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = (data.fields as Record<string, string>) ?? {};
    this.data = data;
  }
}

/* status 0 = no hubo respuesta (red caída, API dormida o apagada). */
export const isNetwork = (e: unknown) => e instanceof ApiError && e.status === 0;

export async function api<T>(path: string, init: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const { method = 'GET', body, timeoutMs = 30_000 } = init;
  let res: Response;
  try {
    res = await fetch(API_BASE + path, {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new ApiError(0, 'network', 'No pudimos conectar con la agenda');
  }
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {
    /* sin JSON */
  }
  if (!res.ok) throw new ApiError(res.status, String(data.error ?? 'error'), String(data.message ?? 'Algo salió mal'), data);
  return data as T;
}

/* SPEC-56: subida de un archivo (multipart, campo `file`). Mismo manejo de errores que `api`. */
export async function upload<T>(path: string, file: File, { timeoutMs = 60_000 }: { timeoutMs?: number } = {}): Promise<T> {
  const fd = new FormData();
  fd.append('file', file, file.name || 'comprobante');
  let res: Response;
  try {
    res = await fetch(API_BASE + path, { method: 'POST', credentials: 'include', body: fd, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ApiError(0, 'network', 'No pudimos conectar con la agenda');
  }
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {
    /* sin JSON */
  }
  if (!res.ok) throw new ApiError(res.status, String(data.error ?? 'error'), String(data.message ?? 'Algo salió mal'), data);
  return data as T;
}

/* CB-15 + SPEC-72: Render free "duerme" la API y un arranque en frío tarda hasta ~60 s. Las llamadas de cuenta y el
   catálogo reintentan mientras NO haya respuesta, hasta 90 s por acción (RN-07), y avisan con onWaking a los 2,5 s para
   mostrar "Despertando la agenda…". RN-05: solo se reintenta sin respuesta (red/timeout, status 0) o con un 502/503/504
   sin código de la API (el proxy de Render mientras arranca). Una respuesta de la API nunca se reintenta. */
export const WAKE = { windowMs: 90_000, noticeMs: 2500, retryMs: 2500 };
export const WAKING_TEXT = 'Despertando la agenda… puede tardar hasta un minuto.';

export interface WakeOpts {
  windowMs?: number;
  onWaking?: () => void;
  onRetry?: (e: ApiError) => void;         // un intento falló (sin respuesta o proxy) y se va a repetir (RN-06)
}

export function isWakeRetryable(e: unknown) {
  if (!(e instanceof ApiError)) return false;
  if (e.status === 0) return true;
  return [502, 503, 504].includes(e.status) && e.data.error === undefined;
}

export async function withWake<T>(call: (timeoutMs: number) => Promise<T>, { windowMs = WAKE.windowMs, onWaking, onRetry }: WakeOpts = {}): Promise<T> {
  const started = Date.now();
  const slow = setTimeout(() => onWaking?.(), WAKE.noticeMs);
  try {
    for (;;) {
      try {
        return await call(Math.max(1000, windowMs - (Date.now() - started)));
      } catch (e) {
        if (!isWakeRetryable(e)) throw e;
        const left = windowMs - (Date.now() - started);
        // Se acabó la ventana: siempre como "sin conexión" (status 0), aunque lo último haya sido un 502 del proxy.
        if (left <= 1000) throw (e as ApiError).status === 0 ? e : new ApiError(0, 'network', 'No pudimos conectar con la agenda');
        onRetry?.(e as ApiError);
        await new Promise((r) => setTimeout(r, Math.min(WAKE.retryMs, left - 1000)));
      }
    }
  } finally {
    clearTimeout(slow);
  }
}

export const wakeApi = <T>(path: string, init: { method?: string; body?: unknown } = {}, opts: WakeOpts = {}) =>
  withWake((timeoutMs) => api<T>(path, { ...init, timeoutMs }), opts);

export const wakeAndGet = <T>(path: string, opts: WakeOpts = {}) => wakeApi<T>(path, {}, opts);

/* POST que manda un correo (reenviar confirmación, recuperar): NO se repite, porque un intento sin respuesta pudo
   haber llegado (el server cuenta el reenvío antes de enviar; /forgot mandaría dos correos). Primero se despierta la
   API con GET /api/health (idempotente, con la espera de 90 s) y después va un solo POST. */
export async function wakeThenPost<T>(path: string, body: unknown, onWaking?: () => void): Promise<T> {
  await wakeApi<unknown>('/api/health', {}, { onWaking }).catch((e) => {
    if (isNetwork(e)) throw e;
  });
  return api<T>(path, { method: 'POST', body });
}

// ─── Tipos de la API
// SPEC-53: whatsappOptIn = última elección sobre los avisos por WhatsApp (null = nunca eligió).
export interface User { id: string; name: string; email: string | null; emailVerified: boolean; phone: string | null; roles: string[]; providers: string[]; whatsappOptIn?: boolean | null }
export interface CatalogService { id: string; name: string; description: string; priceCLP: number; durationMin: number; homeServiceAllowed: boolean; category?: string }
// SPEC-51: categorías con servicios activos, en orden y con su nota (una API anterior no las trae).
export interface CatalogCategory { id: string; name: string; note: string }
export interface CatalogPro { id: string; name: string; specialty: string; photo: string | null; homeService: { surchargeCLP: number; radiusKm: number } | null; serviceIds: string[] }
export interface Catalog {
  business: {
    name: string; timezone: string; address?: { street?: string; city?: string }; whatsapp: string | null; policies: { title: string; text: string }[];
    settings: { minLeadMinutes: number; horizonDays: number; cancelUntilMinutes: number };
    // SPEC-34: horario en el formato de site.json, contacto y formas de pago habilitadas por el admin.
    hoursRows?: { days: string; dayCodes: string; opens: string | null; closes: string | null }[];
    contact?: { whatsapp: string | null; phone: string | null; address?: { street?: string; city?: string; region?: string } };
    payments?: { online: boolean; local: boolean; provider?: 'fintoc' | 'mercadopago' | 'none' };
    // SPEC-56: si el local pide seña (sin datos bancarios: esos solo van en la cita del cliente).
    deposit?: DepositConfig;
    // SPEC-38: tasas vigentes de la tarifa de servicio (el resumen usa la misma fórmula que el server).
    pricing?: Rates;
    // SPEC-60: venta de gift cards en línea (la landing y /wstyle/regalar/ la usan).
    giftCards?: GiftCardsPublic;
  };
  categories?: CatalogCategory[];
  services: CatalogService[];
  professionals: CatalogPro[];
}
export interface Slot { startsAt: string; label: string; professionalIds: string[] }
// SPEC-54: waitlist = lista de espera encendida; full = día con horario pero sin horas libres (lleno).
export interface Availability { timezone: string; waitlist?: boolean; days: { date: string; slots: Slot[]; full?: boolean }[] }
// SPEC-54: lista de espera. pref: todo el día / mañana (antes de 14:00) / tarde (desde 14:00).
export type WaitPref = 'all' | 'am' | 'pm';
export type WaitStatus = 'waiting' | 'notified' | 'booked' | 'ended' | 'removed';
export interface WaitlistEntry {
  id: string; date: string; service: { id: string; name: string }; professional: { id: string | null; name: string };
  pref: WaitPref; status: WaitStatus; statusLabel: string; createdAt: string; notifiedAt: string | null;
}
export interface WaitlistOffer {
  entry: WaitlistEntry; service: { id: string; name: string; durationMin: number; priceCLP: number };
  professional: { id: string; name: string }; slots: Slot[];
}
export interface Quote { distanceKm: number; formatted: string; priceCLP: number; professionals: { id: string; surchargeCLP: number; totalCLP: number }[] }
export type Action = 'cancel' | 'accept' | 'counter' | 'confirm' | 'propose' | 'start' | 'finish' | 'no_show' | 'pay' | 'pay_local' | 'deposit_upload' | 'deposit_pay_online';
// SPEC-35: pago de la cita. method 'local' | 'online'; holdUntil = hasta cuándo se retiene la hora mientras se paga.
// SPEC-37: forma de cobro en el local y respaldo tributario (voucher MP o boleta SII) cuando existe.
export interface Payment {
  method: string; status: string; holdUntil?: string; paidAt?: string; refundedAt?: string; collectedAt?: string;
  localMethod?: string; backing?: { kind: 'voucher_mp' | 'boleta_sii'; label: string; number: string | null };
  // SPEC-70: proveedor del pago en línea (ausente = Mercado Pago, pagos anteriores), N° de operación de Fintoc (pi_…)
  // y folio de la boleta manual si ya se emitió. status suma 'reembolso_en_curso'.
  provider?: 'fintoc' | 'mercadopago'; operationId?: string; boletaFolio?: string | null;
}
// SPEC-56: seña por transferencia. `bank` solo llega al dueño de la cita con la seña pendiente; el barbero no ve
// la referencia ni el comprobante.
export interface DepositBank { holder: string; rut: string; bank: string; accountType: string; accountTypeLabel: string; accountNumber: string; email: string }
export interface Deposit {
  amountCLP: number; status: 'por_pagar' | 'en_revision' | 'confirmada' | 'rechazada' | 'vencida' | 'por_devolver' | 'devuelta' | 'anulada';
  statusLabel: string; deadlineAt: string | null; deadlineLabel: string | null; restCLP: number; restIfPaidCLP: number; hasReceipt: boolean;
  reference?: string; uploadedAt?: string | null; receiptType?: string | null; rejectReason?: string | null; bank?: DepositBank;
}
export interface DepositConfig { enabled: boolean; kind: 'fixed' | 'percent'; fixedCLP: number; percent: number; minutes: number; appliesTo: 'all' | 'new' | 'no_show' }
export interface DepositPreview { required: boolean; amountCLP?: number; restCLP?: number; totalCLP?: number; minutes?: number; deadlineAt?: string; tooSoon?: boolean }
export interface Appointment {
  id: string; status: string; statusLabel: string;
  deposit?: Deposit | null; now?: string;
  service: { id: string; name: string; durationMin: number };
  professional: { id: string; name: string };
  startsAt: string; endsAt: string; when: string; timezone: string;
  location: { kind: 'shop' | 'home'; address?: string; distanceKm?: number };
  pricing: PricingView;
  payment: Payment;
  note: string;
  // SPEC-59: estilo del catálogo y/o foto propia del cliente (privada).
  reference?: Reference | null;
  canChangeReference?: boolean;
  proposal: { startsAt: string; when: string; expiresAt?: string } | null;
  actions: Action[];
  role: 'client' | 'barber' | 'admin';
  whatsapp: string | null; shopWhatsapp: string | null;
  // SPEC-53: abierta con el link del WhatsApp, sin sesión (solo se puede cancelar).
  guest?: boolean;
  // SPEC-60: gift card aplicada (código, de quién, monto cubierto).
  giftCard?: { code: string; from: string; amountCLP: number; status: string } | null;
  // SPEC-52 (solo en "Mis citas", citas terminadas): estrellas de su reseña o si todavía puede dejarla.
  review?: { rating: number } | null;
  canReview?: boolean;
}

// SPEC-52: formulario de reseña (/wstyle/cuenta/resena/?cita=…).
export type ReviewState = 'open' | 'reviewed' | 'expired' | 'not_attended';
export interface ReviewEligibility {
  state: ReviewState;
  appointment: { id: string; service: string; professional: string; startsAt: string; when: string; status: string };
  review: { rating: number; comment: string; createdAt: string } | null;
  deadline: string | null;
}

// ─── SPEC-60: gift cards
// SPEC-70: provider (opcional) = con qué se paga la venta en línea; si no viene, los textos quedan neutros.
export interface GiftCardsPublic { online: boolean; quickAmounts?: number[]; minCLP?: number; maxCLP?: number; maxMessage?: number; provider?: 'fintoc' | 'mercadopago' }
export interface GiftCardView {
  code: string; kind: 'monto' | 'servicio'; amountCLP: number; balanceCLP: number; service: { name: string } | null;
  from: string; to: string; message: string; expiresAt: string | null; status: string; statusLabel: string; url: string;
}
export interface GiftPurchaseInput { kind: 'monto' | 'servicio'; amountCLP?: number; serviceId?: string; from: string; to: string; message: string; email: string }
export const giftCards = {
  purchase: (body: GiftPurchaseInput) => api<{ id: string; initPoint: string; preferenceId?: string; provider?: 'fintoc' | 'mercadopago'; pricing: { totalCLP: number } }>('/api/wstyle/gift-cards', { method: 'POST', body }),
  status: (id: string) => api<{ id: string; status: string; statusLabel: string; url: string | null; token: string | null; discarded: boolean; provider?: 'fintoc' | 'mercadopago' }>(`/api/wstyle/gift-cards/${encodeURIComponent(id)}`),
  retry: (id: string) => api<{ initPoint: string; provider?: 'fintoc' | 'mercadopago' }>(`/api/wstyle/gift-cards/${encodeURIComponent(id)}/checkout`, { method: 'POST', body: {} }),
  card: (t: string) => api<GiftCardView>(`/api/wstyle/gift-cards/card?t=${encodeURIComponent(t)}`),
  check: (code: string) => api<GiftCardInfo>('/api/wstyle/gift-cards/check', { method: 'POST', body: { code } }),
};

export const auth = {
  // SPEC-72: las de cuenta esperan a que despierte la agenda (wakeApi); onWaking = mostrar "Despertando la agenda…".
  config: (onWaking?: () => void) => wakeApi<{ facebook: boolean; google?: boolean }>('/api/auth/config', {}, { onWaking }),
  me: (onWaking?: () => void) => wakeApi<{ user: User }>('/api/auth/me', {}, { onWaking }).then((r) => r.user),
  emailStatus: (email: string, onWaking?: () => void) => wakeApi<{ exists: boolean; hasPassword: boolean }>('/api/auth/email-status', { method: 'POST', body: { email } }, { onWaking }),
  register: (body: { email: string; name: string; phone: string; password: string }, opts: WakeOpts = {}) => wakeApi<{ user: User; verificationSent: boolean }>('/api/auth/register', { method: 'POST', body }, opts),
  login: (email: string, password: string, onWaking?: () => void) => wakeApi<{ user: User }>('/api/auth/login', { method: 'POST', body: { email, password } }, { onWaking }).then((r) => r.user),
  logout: () => api<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: {} }),
  update: (body: { name?: string; phone?: string; whatsappOptIn?: boolean }) => api<{ user: User }>('/api/auth/me', { method: 'PATCH', body }).then((r) => r.user),
  addClientRole: () => api<{ user: User }>('/api/auth/me/client-role', { method: 'POST', body: {} }).then((r) => r.user),
  resendVerification: (onWaking?: () => void) => wakeThenPost<{ ok: boolean; alreadyVerified?: boolean }>('/api/auth/resend-verification', {}, onWaking),
  verifyEmail: (token: string) => api<{ ok: boolean }>('/api/auth/verify-email', { method: 'POST', body: { token } }),
  forgot: (email: string, onWaking?: () => void) => wakeThenPost<{ message: string }>('/api/auth/forgot', { email }, onWaking),
  reset: (token: string, password: string) => api<{ ok: boolean }>('/api/auth/reset', { method: 'POST', body: { token, password } }),
  remove: () => api<{ ok: boolean }>('/api/auth/me', { method: 'DELETE' }),
  fbLink: (token: string, password: string) => api<{ user: User; returnTo?: string }>('/api/auth/facebook/link', { method: 'POST', body: { token, password } }),
  fbComplete: (token: string, email: string, phone: string) => api<{ user?: User; pending?: string; returnTo?: string; verificationSent?: boolean; linkSent?: boolean }>('/api/auth/facebook/complete', { method: 'POST', body: { token, email, phone } }),
  facebookStartUrl: (returnTo: string) => `${API_BASE}/api/auth/facebook/start?r=${encodeURIComponent(returnTo)}`,
  // SPEC-38: Google (OAuth en el server). Con contraseña existente se confirma con googleLink.
  googleStartUrl: (returnTo: string) => `${API_BASE}/api/auth/google/start?r=${encodeURIComponent(returnTo)}`,
  googleLink: (token: string, password: string) => api<{ user: User; returnTo?: string }>('/api/auth/google/link', { method: 'POST', body: { token, password } }),
};

/* SPEC-72 RN-06: si un intento de registro quedó sin respuesta y el reintento recibe 409 email_taken, el primero creó
   la cuenta: se entra con el mismo correo y contraseña. verificationSent null = no sabemos si salió el correo. */
export async function registerAccount(body: { email: string; name: string; phone: string; password: string }, onWaking?: () => void): Promise<{ user: User; verificationSent: boolean | null }> {
  let lost = false;
  try {
    // Solo "sin respuesta" (status 0) pudo haber creado la cuenta; un 502/503 del proxy no llegó a la API.
    return await auth.register(body, { onWaking, onRetry: (e) => { if (e.status === 0) lost = true; } });
  } catch (e) {
    if (!lost || !(e instanceof ApiError) || e.code !== 'email_taken') throw e;
    try {
      return { user: await auth.login(body.email, body.password, onWaking), verificationSent: null };
    } catch {
      throw e;
    }
  }
}

export const agenda = {
  catalog: (onWaking?: () => void) => wakeAndGet<Catalog>('/api/wstyle/catalog', { onWaking }),
  availability: (q: { service: string; professional: string; from: string; to: string; mode: string; appointment?: string }) =>
    api<Availability>('/api/wstyle/availability?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])),
  quote: (body: { serviceId: string; professionalId: string; address: { street: string; commune: string; details?: string } }) => api<Quote>('/api/wstyle/quote', { method: 'POST', body }),
  create: (body: Record<string, unknown>) => api<{ ok: boolean; id: string; mailOk?: boolean; appointment: Appointment }>('/api/wstyle/appointments', { method: 'POST', body }),
  mine: () => api<{ upcoming: Appointment[]; past: Appointment[] }>('/api/wstyle/appointments/mine'),
  // inv: token del link de una invitación del barbero (SPEC-33 RN-12); asocia la cita a quien la abre.
  // t: token del link "Ver o cancelar mi cita" del WhatsApp (SPEC-53): ver y cancelar sin sesión.
  get: (id: string, inv?: string | null, t?: string | null) => {
    const q = new URLSearchParams(Object.entries({ inv, t }).filter(([, v]) => v) as [string, string][]).toString();
    return api<Appointment>(`/api/wstyle/appointments/${encodeURIComponent(id)}${q ? `?${q}` : ''}`);
  },
  act: (id: string, action: Action, body: Record<string, unknown> = {}) =>
    api<Appointment>(`/api/wstyle/appointments/${encodeURIComponent(id)}/${action === 'no_show' ? 'no-show' : action === 'pay_local' ? 'pay-local' : action}`, { method: 'POST', body }),
  // SPEC-35: el server crea la preferencia de Checkout Pro y devuelve a dónde redirigir (el token nunca pasa por acá).
  // SPEC-56: ¿esta hora pide seña? (paso "Revisar"), subir el comprobante (multipart) y cambiar a pagar en línea.
  depositPreview: (body: { serviceId?: string; professionalId?: string; startsAt?: string; mode: string }) => api<DepositPreview>('/api/wstyle/deposit/preview', { method: 'POST', body }),
  uploadReceipt: (id: string, file: File) => upload<{ ok: boolean; replay: boolean; appointment: Appointment }>(`/api/wstyle/appointments/${encodeURIComponent(id)}/deposit/receipt`, file),
  depositPayOnline: (id: string) => api<Appointment>(`/api/wstyle/appointments/${encodeURIComponent(id)}/deposit/pay-online`, { method: 'POST', body: {} }),
  receiptUrl: (id: string) => `${API_BASE}/api/wstyle/appointments/${encodeURIComponent(id)}/deposit/receipt`,
  // SPEC-52: reseñas del cliente.
  reviewEligibility: (cita: string) => api<ReviewEligibility>(`/api/wstyle/reviews/eligibility?cita=${encodeURIComponent(cita)}`),
  createReview: (body: { appointmentId: string; rating: number; comment: string }) => api<{ ok: boolean; review: { id: string; rating: number } }>('/api/wstyle/reviews', { method: 'POST', body }),
  // SPEC-70: con Fintoc, initPoint = redirect_url de la Checkout Session y no hay preferenceId.
  checkout: (id: string) => api<{ initPoint: string; preferenceId?: string; holdUntil: string; provider?: 'fintoc' | 'mercadopago' }>(`/api/wstyle/appointments/${encodeURIComponent(id)}/checkout`, { method: 'POST', body: {} }),
  // SPEC-54: lista de espera del cliente.
  joinWaitlist: (body: { date: string; serviceId: string; professionalId: string; pref: WaitPref }) =>
    api<{ entry: WaitlistEntry }>('/api/wstyle/waitlist', { method: 'POST', body }),
  myWaitlist: () => api<{ entries: WaitlistEntry[] }>('/api/wstyle/waitlist/mine'),
  leaveWaitlist: (id: string) => api<{ ok: boolean }>(`/api/wstyle/waitlist/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  waitlistOffer: (token: string) => api<WaitlistOffer>(`/api/wstyle/waitlist/offer?t=${encodeURIComponent(token)}`),
};
