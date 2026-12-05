// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSession } from './session';
import { AccountPage } from './pages/AccountPages';
import BookingPage from './pages/BookingPage';
import { ResendVerification } from './components/AccountMail';
import AuthPanel from './components/AuthPanel';
import type { FacebookReturn } from './components/AuthPanel';
import type { User } from './api';
import { nav } from './nav';

// SPEC-72 · integración: se montan las páginas reales con el hook de sesión real; lo único simulado es la frontera
// HTTP (fetch). Cubre los handlers (email → paso, registro → aviso, login de staff → elección, reenviar → resultado).
type Reply = Response | Error | ((body: unknown) => Response | Error);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const WA = 'https://wa.me/56955550000';

let routes: Record<string, Reply[] | Reply>;
let calls: { key: string; body: unknown }[];
function mockApi(r: typeof routes) {
  routes = { 'GET /api/health': json({ ok: true }), 'GET /api/auth/config': json({ facebook: false, google: true }), 'GET /api/auth/me': json({ error: 'unauthorized', message: 'x' }, 401), ...r };
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${new URL(url).pathname}`;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ key, body });
    const entry = routes[key];
    let reply: Reply | undefined = Array.isArray(entry) ? (entry.length > 1 ? entry.shift() : entry[0]) : entry;
    if (typeof reply === 'function') reply = reply(body);
    if (!reply) return json({ error: 'not_found', message: 'no' }, 404);
    if (reply instanceof Error) throw reply;
    return reply.clone();
  }));
}
const called = (key: string) => calls.filter((c) => c.key === key);

const camila: User = { id: 'u1', name: 'Camila Soto', email: 'camila@correo.cl', emailVerified: false, phone: '+56912345678', roles: ['client'], providers: ['email'] };
const pedroAdmin: User = { ...camila, id: 'a1', name: 'Pedro Rico', email: 'pedro@ricorp.cl', roles: ['superadmin'] };

function Account({ fbReturn = null }: { fbReturn?: FacebookReturn | null }) {
  const session = useSession();
  return <AccountPage ctx={{ session, whatsapp: WA, fbReturn }} />;
}
function Booking() {
  const session = useSession();
  return <BookingPage ctx={{ session, whatsapp: WA, fbReturn: null }} />;
}

const replaceSpy = vi.fn();
beforeEach(() => {
  sessionStorage.clear();
  replaceSpy.mockClear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const at = (path: string) => window.history.replaceState({}, '', path);

async function toRegister(user: ReturnType<typeof userEvent.setup>, email = 'camila@correo.cl') {
  await user.type(await screen.findByLabelText('Email'), email);
  await user.click(screen.getByRole('button', { name: 'Continuar con email' }));
  await screen.findByRole('heading', { name: 'Crear cuenta' });
  await user.type(screen.getByLabelText('Nombre'), 'Camila Soto');
  await user.type(screen.getByLabelText('Celular'), '+56 9 1234 5678');
  await user.type(screen.getByLabelText('Contraseña'), 'clave1234');
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
}

describe('AuthPanel en /wstyle/cuenta/ (C12, C14, C15)', () => {
  it('C12: cuenta sin contraseña → "Esta cuenta entra con Google o Facebook", sin campo contraseña; "Crear una contraseña" lleva a recuperar con el correo', async () => {
    at('/wstyle/cuenta/');
    mockApi({ 'POST /api/auth/email-status': json({ exists: true, hasPassword: false }), 'POST /api/auth/forgot': json({ ok: true, message: 'x' }) });
    const user = userEvent.setup();
    const { container } = render(<Account />);
    await user.type(await screen.findByLabelText('Email'), 'diego@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Continuar con email' }));
    expect(await screen.findByText('Esta cuenta entra con Google o Facebook.')).toBeTruthy();
    expect(screen.getByText('Continuar con Google')).toBeTruthy();
    expect(container.querySelector('input[type="password"]')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Crear una contraseña' }));
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('diego@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Enviar link' }));
    expect(await screen.findByText(/revisa spam o escríbenos por/)).toBeTruthy();
    expect(called('POST /api/auth/forgot')[0].body).toEqual({ email: 'diego@gmail.com' });
  });

  it('C14: registro con verificationSent false → aviso honesto + [Reenviar el correo] en Mi cuenta', async () => {
    at('/wstyle/cuenta/');
    mockApi({ 'POST /api/auth/email-status': json({ exists: false, hasPassword: false }), 'POST /api/auth/register': json({ user: camila, verificationSent: false }, 201) });
    const user = userEvent.setup();
    render(<Account />);
    await toRegister(user);
    expect(await screen.findByRole('heading', { name: 'Mi cuenta' })).toBeTruthy();
    expect(screen.getByText(/no pudimos enviarte el correo de confirmación/)).toBeTruthy();
    expect(screen.queryByText(/Te enviamos un correo/)).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Reenviar el correo' })).toHaveLength(1);
  });

  it('C14 (control): con verificationSent true dice "Te enviamos un correo para confirmar tu email"', async () => {
    at('/wstyle/cuenta/');
    mockApi({ 'POST /api/auth/email-status': json({ exists: false, hasPassword: false }), 'POST /api/auth/register': json({ user: camila, verificationSent: true }, 201) });
    const user = userEvent.setup();
    render(<Account />);
    await toRegister(user);
    expect(await screen.findByText('¡Listo, Camila! Te enviamos un correo para confirmar tu email.')).toBeTruthy();
  });

  it('registro → cerrar sesión → login a la misma cuenta: no repite la bienvenida de cuenta nueva', async () => {
    at('/wstyle/cuenta/');
    mockApi({
      'POST /api/auth/email-status': [json({ exists: false, hasPassword: false }), json({ exists: true, hasPassword: true })],
      'POST /api/auth/register': json({ user: camila, verificationSent: true }, 201),
      'POST /api/auth/logout': json({ ok: true }),
      'POST /api/auth/login': json({ user: camila }),
    });
    const user = userEvent.setup();
    render(<Account />);
    await toRegister(user);
    expect(await screen.findByText('¡Listo, Camila! Te enviamos un correo para confirmar tu email.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await user.type(await screen.findByLabelText('Email'), 'camila@correo.cl');
    await user.click(screen.getByRole('button', { name: 'Continuar con email' }));
    await user.type(await screen.findByLabelText('Contraseña'), 'clave1234');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('heading', { name: 'Mi cuenta' })).toBeTruthy();
    expect(screen.queryByText(/¡Listo, Camila!/)).toBeNull();
  });

  it('C15 (RN-06): registro sin respuesta → reintento 409 → entra con login; un aviso que no afirma el envío', async () => {
    at('/wstyle/cuenta/');
    mockApi({
      'POST /api/auth/email-status': json({ exists: false, hasPassword: false }),
      'POST /api/auth/register': [new TypeError('fetch failed'), json({ error: 'email_taken', message: 'Ya tienes una cuenta con este correo' }, 409)],
      'POST /api/auth/login': json({ user: camila }),
    });
    const user = userEvent.setup();
    render(<Account />);
    await toRegister(user);
    expect(await screen.findByRole('heading', { name: 'Mi cuenta' }, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByText('¡Listo, Camila! Tu cuenta quedó creada.')).toBeTruthy();
    expect(screen.queryByText(/Te enviamos/)).toBeNull();
    expect(called('POST /api/auth/register')).toHaveLength(2);
    expect(called('POST /api/auth/login')[0].body).toEqual({ email: 'camila@correo.cl', password: 'clave1234' });
  }, 10_000);
});

describe('staff desde "Entrar" (?acceso=1) (C13, RN-09)', () => {
  it('C13: superadmin que inicia sesión aquí ve la elección (no redirige); "Seguir como cliente" agrega el rol y abre Mi cuenta', async () => {
    at('/wstyle/cuenta/?acceso=1');
    const replace = vi.spyOn(nav, 'replace').mockImplementation(replaceSpy);
    mockApi({
      'POST /api/auth/email-status': json({ exists: true, hasPassword: true }),
      'POST /api/auth/login': json({ user: pedroAdmin }),
      'POST /api/auth/me/client-role': json({ user: { ...pedroAdmin, roles: ['superadmin', 'client'] } }),
    });
    const user = userEvent.setup();
    render(<Account />);
    await user.type(await screen.findByLabelText('Email'), 'pedro@ricorp.cl');
    await user.click(screen.getByRole('button', { name: 'Continuar con email' }));
    await user.type(await screen.findByLabelText('Contraseña'), 'clave1234');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText('Entraste con una cuenta de administración')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir al panel de administración' }).getAttribute('href')).toBe('/wstyle/admin/');
    expect(replace).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Seguir como cliente' }));
    expect(await screen.findByRole('heading', { name: 'Mi cuenta' })).toBeTruthy();
    expect(called('POST /api/auth/me/client-role')).toHaveLength(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('con sesión previa de superadmin redirige al panel (como hoy)', async () => {
    at('/wstyle/cuenta/?acceso=1');
    const replace = vi.spyOn(nav, 'replace').mockImplementation(replaceSpy);
    mockApi({ 'GET /api/auth/me': json({ user: pedroAdmin }) });
    render(<Account />);
    expect(await screen.findByText('Abriendo tu panel…')).toBeTruthy();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/wstyle/admin/'));
  });

  it('RN-09: barbero que vuelve de Google (gg=ok, página recargada) ve la elección, no la redirección', async () => {
    at('/wstyle/cuenta/?acceso=1');
    const replace = vi.spyOn(nav, 'replace').mockImplementation(replaceSpy);
    mockApi({ 'GET /api/auth/me': json({ user: { ...camila, roles: ['barber'] } }) });
    render(<Account fbReturn={{ fb: 'ok', provider: 'google', t: null, email: null }} />);
    expect(await screen.findByText('Entraste con una cuenta de barbero')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir a mi panel de barbero' }).getAttribute('href')).toBe('/wstyle/pro/');
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('puerta de la reserva (C21)', () => {
  const catalog = {
    business: { name: 'WS Style', timezone: 'America/Santiago', whatsapp: null, policies: [], settings: { minLeadMinutes: 60, horizonDays: 30, cancelUntilMinutes: 180 } },
    services: [{ id: 'corte', name: 'Corte', description: '', priceCLP: 12000, durationMin: 40, homeServiceAllowed: false }],
    professionals: [{ id: 'b1', name: 'Barbero A', specialty: '', photo: null, homeService: null, serviceIds: ['corte'] }],
  };
  it('C21: crear cuenta en la puerta con verificationSent false → el paso 1 dice "no pudimos enviarte el correo"', async () => {
    at('/wstyle/reservar/');
    mockApi({
      'GET /api/wstyle/catalog': json(catalog),
      'POST /api/auth/email-status': json({ exists: false, hasPassword: false }),
      'POST /api/auth/register': json({ user: camila, verificationSent: false }, 201),
    });
    const user = userEvent.setup();
    render(<Booking />);
    await toRegister(user);
    expect(await screen.findByText(/no pudimos enviarte el correo de confirmación/)).toBeTruthy();
    expect(screen.queryByText(/Te enviamos un correo/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Reenviar el correo' })).toBeTruthy();
  });
});

describe('[Reenviar el correo] (C22)', () => {
  it.each([
    [json({ ok: false }), 'No pudimos enviar el correo ahora. Inténtalo más tarde o escríbenos por WhatsApp.'],
    [json({ error: 'too_many_requests', message: 'Ya te enviamos uno hace poco.' }, 429), 'Ya te enviamos uno hace poco. Espera un minuto para pedir otro.'],
    [json({ ok: true }), 'Te enviamos un link nuevo a camila@correo.cl. Revisa también spam.'],
  ])('muestra el resultado real (%#)', async (reply, text) => {
    mockApi({ 'POST /api/auth/resend-verification': reply });
    const user = userEvent.setup();
    render(<ResendVerification email="camila@correo.cl" whatsapp={WA} />);
    await user.click(screen.getByRole('button', { name: 'Reenviar el correo' }));
    expect(await screen.findByText(text, { exact: false })).toBeTruthy();
    if (!text.startsWith('Te enviamos')) expect(screen.queryByText(/Te enviamos un link nuevo/)).toBeNull();
  });

  it('en Mi cuenta: un error no dice "Te enviamos un link nuevo"; el botón se deshabilita mientras envía', async () => {
    at('/wstyle/cuenta/');
    let release: (r: Response) => void = () => {};
    mockApi({ 'GET /api/auth/me': json({ user: camila }), 'POST /api/auth/resend-verification': () => json({ ok: false }) });
    const fetchMock = vi.mocked(fetch);
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) => (String(url).endsWith('/resend-verification') ? new Promise<Response>((r) => { release = r; }) : base(url as string, init)));
    const user = userEvent.setup();
    render(<Account />);
    await user.click(await screen.findByRole('button', { name: 'Reenviar el correo' }));
    expect((screen.getByRole('button', { name: 'Enviando…' }) as HTMLButtonElement).disabled).toBe(true);
    release(json({ ok: false }));
    expect(await screen.findByText(/No pudimos enviar el correo ahora/)).toBeTruthy();
    expect(screen.queryByText(/Te enviamos un link nuevo/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Escribir por WhatsApp' }).getAttribute('href')).toBe(WA);
  });
});

// Revisión RN-02: el link para vincular Facebook/Google solo se afirma si salió.
describe('vincular con correo (linkSent)', () => {
  function AuthOnly({ fbReturn }: { fbReturn: FacebookReturn }) {
    return <AuthPanel facebook google returnTo="/wstyle/cuenta/" fbReturn={fbReturn} whatsapp={WA} onAuthed={() => {}} />;
  }
  async function complete(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Email'), 'dueno@correo.cl');
    await user.type(screen.getByLabelText('Celular'), '+56 9 8765 4321');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  }
  it('facebook/complete con linkSent false → no dice "Te enviamos un link"; ofrece reintentar y WhatsApp', async () => {
    mockApi({ 'POST /api/auth/facebook/complete': json({ pending: 'check_email', linkSent: false }, 202) });
    const user = userEvent.setup();
    render(<AuthOnly fbReturn={{ fb: 'email', provider: 'facebook', t: 'tok', email: null }} />);
    await complete(user);
    expect(await screen.findByText(/no pudimos enviarte el link para vincular Facebook/)).toBeTruthy();
    expect(screen.queryByText(/Te enviamos un link/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Escribir por WhatsApp' }).getAttribute('href')).toBe(WA);
    expect(screen.getByText('Continuar con Facebook')).toBeTruthy();
  });
  it('facebook/complete con linkSent true → "Te enviamos un link…"', async () => {
    mockApi({ 'POST /api/auth/facebook/complete': json({ pending: 'check_email', linkSent: true }, 202) });
    const user = userEvent.setup();
    render(<AuthOnly fbReturn={{ fb: 'email', provider: 'facebook', t: 'tok', email: null }} />);
    await complete(user);
    expect(await screen.findByText(/Te enviamos un link para confirmar que es tuyo/)).toBeTruthy();
  });
  it('Google vuelve con gg=correo_no_enviado → no dice "Te enviamos"; ofrece WhatsApp', async () => {
    mockApi({});
    render(<AuthOnly fbReturn={{ fb: 'correo_no_enviado', provider: 'google', t: null, email: null }} />);
    expect(screen.getByText(/no pudimos enviarte el link para vincular Google/)).toBeTruthy();
    expect(screen.queryByText(/Te enviamos/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Escribir por WhatsApp' }).getAttribute('href')).toBe(WA);
  });
});

// Revisión: [Reenviar el correo] sin conexión → respaldo por WhatsApp, nunca "Ya te enviamos uno hace poco".
describe('reenviar sin conexión', () => {
  it('POST perdido → "No pudimos enviar el correo ahora" + WhatsApp, una sola llamada', async () => {
    mockApi({ 'POST /api/auth/resend-verification': new TypeError('fetch failed') });
    const user = userEvent.setup();
    render(<ResendVerification email="camila@correo.cl" whatsapp={WA} />);
    await user.click(screen.getByRole('button', { name: 'Reenviar el correo' }));
    expect(await screen.findByText(/No pudimos enviar el correo ahora/)).toBeTruthy();
    expect(screen.queryByText(/hace poco/)).toBeNull();
    expect(called('POST /api/auth/resend-verification')).toHaveLength(1);
  });
});
