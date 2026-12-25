// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LanguageProvider } from '../i18n';
import { BancoSlider } from './BancoSlider';
import { Banco } from './Banco';
import { BancoIngresar } from './BancoIngresar';
import { BancoAdmin } from './BancoAdmin';
import { BANCO } from '../data/banco';

/* SPEC-75: Banco de proyectos. El server se simula en el borde (fetch); las rutas y respuestas son las
   de server/src/routes/banco.js y /api/auth. */
type Route = (init: RequestInit | undefined) => { status: number; body: unknown };
let routes: Record<string, Route> = {};
const calls: { method: string; path: string; body: unknown }[] = [];

function mockServer(r: Record<string, Route>) {
  routes = r;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const method = (init?.method || 'GET').toUpperCase();
      const key = `${method} ${u.pathname}`;
      calls.push({ method, path: u.pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const h = routes[key];
      const { status, body } = h ? h(init) : { status: 404, body: { error: 'not_found' } };
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    })
  );
}

const ok = (body: unknown): Route => () => ({ status: 200, body });
const fail = (status: number, error: string, extra: Record<string, unknown> = {}): Route => () => ({ status, body: { ok: false, error, message: error, ...extra } });
const sub = (status: string, extra = {}) => ({
  subscription: { status, githubUsername: 'octo-dev', github: { state: status === 'active' ? 'invited' : 'none', repos: [] }, activeSince: null, ...extra },
  price: 17990,
  mpConfigured: true,
  mpMode: 'sandbox',
});

const wrap = (ui: React.ReactNode) => render(<LanguageProvider>{ui}</LanguageProvider>);

beforeEach(() => {
  localStorage.setItem('ricorp-lang', 'esp');
  calls.length = 0;
  window.history.replaceState(null, '', '/banco');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('catálogo del banco (front)', () => {
  it('Hambai POS es el primero y ningún dato del front trae el repo (AC-02)', () => {
    expect(BANCO[0].slug).toBe('hambai-pos');
    expect(BANCO[0].origen).toEqual({ anio: 2016, stack: 'Ionic + PHP' });
    expect(BANCO[0].historia[0].esp).toContain('lleva años en implementación y actualizaciones; así se ve hoy');
    expect(BANCO[0].personas.map((p) => p.rol.esp)).toEqual(['Cajero/a', 'Jefe/a de tienda', 'Dueño/a']);
    expect(JSON.stringify(BANCO)).not.toMatch(/github\.com|bruser33\//);
  });
});

describe('slider del inicio (AC-01)', () => {
  it('muestra Hambai POS con demo abierta, candado y el CTA de suscripción', () => {
    wrap(<BancoSlider />);
    expect(screen.getByRole('heading', { name: 'Hambai POS' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Ver demo en vivo/ }).getAttribute('href')).toBe('/banco/hambai-pos/');
    expect(screen.getByRole('link', { name: 'Suscríbete y forma parte de mi comunidad' }).getAttribute('href')).toBe('/banco');
    expect(document.body.innerHTML).not.toMatch(/github\.com/);
  });
});

describe('página /banco', () => {
  it('visitante: demo abierta, código con candado, sin repos y CTA a crear cuenta (AC-02)', async () => {
    mockServer({ 'GET /api/banco/me': fail(401, 'unauthorized'), 'GET /api/banco/config': ok({ price: 17990, currency: 'CLP', mpConfigured: true, mpMode: 'sandbox' }) });
    wrap(<Banco />);
    expect(await screen.findByRole('link', { name: 'Crear cuenta o iniciar sesión' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Código y documentación/ }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('link', { name: /Ver demo en vivo/ }).getAttribute('href')).toBe('/banco/hambai-pos/');
    expect(screen.getByText(/Derecho a retracto/)).toBeTruthy();
    expect(screen.getByText(/Renovación automática/)).toBeTruthy();
    expect(screen.getAllByText('$17.990').length).toBeGreaterThan(0);
    expect(document.body.innerHTML).not.toMatch(/github\.com/);
    expect(calls.some((c) => c.path === '/api/banco/projects')).toBe(false);
  });

  it('con sesión sin pago: pide GitHub y abre Mercado Pago (AC-04)', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, search: '' });
    mockServer({
      'GET /api/banco/me': ok(sub('none', { githubUsername: null })),
      'GET /api/auth/me': ok({ user: { email: 'socio@ricorp.test' } }),
      'POST /api/banco/subscribe': ok({ initPoint: 'https://www.mercadopago.cl/subscriptions/checkout?preapproval_id=1', mode: 'sandbox' }),
    });
    wrap(<Banco />);
    const btn = await screen.findByRole('button', { name: 'Suscribirme con Mercado Pago' });
    await userEvent.click(btn);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(calls.some((c) => c.path === '/api/banco/subscribe')).toBe(false);
    await userEvent.type(screen.getByLabelText(/Tu usuario de GitHub/), 'octo-dev');
    await userEvent.click(btn);
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://www.mercadopago.cl/subscriptions/checkout?preapproval_id=1'));
    expect(calls.find((c) => c.path === '/api/banco/subscribe')?.body).toEqual({ githubUsername: 'octo-dev' });
  });

  it('pagos no configurados: mensaje claro con salida a Lab', async () => {
    mockServer({
      'GET /api/banco/me': ok(sub('pending')),
      'GET /api/auth/me': ok({ user: { email: 'socio@ricorp.test' } }),
      'POST /api/banco/subscribe': fail(503, 'payments_not_configured'),
    });
    wrap(<Banco />);
    await userEvent.click(await screen.findByRole('button', { name: 'Suscribirme con Mercado Pago' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Los pagos aún no están disponibles/);
    expect(screen.getByText(/pendiente de pago/)).toBeTruthy();
  });

  it('suscripción activa: vista tipo Trayectoria con demo y «Abrir repositorio» (AC-06)', async () => {
    mockServer({
      'GET /api/banco/me': ok(sub('active')),
      'GET /api/auth/me': ok({ user: { email: 'socio@ricorp.test' } }),
      'GET /api/banco/projects': ok({
        projects: [{ slug: 'hambai-pos', name: 'Hambai POS', repo: 'bruser33/hambai-pos', repoUrl: 'https://github.com/bruser33/hambai-pos' }],
        github: { state: 'invited', repos: [] },
        githubUsername: 'octo-dev',
      }),
    });
    const { container } = wrap(<Banco />);
    expect(await screen.findByRole('heading', { name: 'Tu banco de proyectos' })).toBeTruthy();
    expect(container.querySelector('.news-featured')).toBeTruthy();
    const repo = screen.getAllByRole('link', { name: /Abrir repositorio/ })[0];
    expect(repo.getAttribute('href')).toBe('https://github.com/bruser33/hambai-pos');
    expect(screen.getByText(/invitación enviada/)).toBeTruthy();
  });
});

describe('login del banco (AC-03)', () => {
  it('valida antes de enviar y entra con la audiencia ricorp', async () => {
    mockServer({ 'GET /api/auth/config': ok({ google: false, facebook: false }), 'POST /api/auth/login': ok({ user: { id: '1' } }) });
    wrap(<BancoIngresar />);
    expect(screen.getByAltText('RICORP')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(screen.getByText('Ese correo no parece válido.')).toBeTruthy();
    await userEvent.type(screen.getByLabelText(/^Correo/), 'socio@ricorp.test');
    await userEvent.type(screen.getByLabelText(/^Contraseña/), 'Clave-123');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(window.location.pathname).toBe('/banco'));
    expect(calls.find((c) => c.path === '/api/auth/login')?.body).toEqual({ email: 'socio@ricorp.test', password: 'Clave-123', audience: 'ricorp' });
  });

  it('errores claros del server y Google solo si está configurado', async () => {
    mockServer({ 'GET /api/auth/config': ok({ google: true, facebook: false }), 'POST /api/auth/register': fail(409, 'email_taken') });
    wrap(<BancoIngresar />);
    const g = await screen.findByRole('link', { name: /Continuar con Google/ });
    expect(g.getAttribute('href')).toContain('/api/auth/google/start?r=%2Fbanco%2F');
    await userEvent.click(screen.getByRole('tab', { name: 'Crear cuenta' }));
    await userEvent.type(screen.getByLabelText('Nombre'), 'Socio');
    await userEvent.type(screen.getByLabelText(/^Correo/), 'socio@ricorp.test');
    await userEvent.type(screen.getByLabelText(/^Contraseña/), 'Clave-123');
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Ya tienes una cuenta/);
    expect(calls.find((c) => c.path === '/api/auth/register')?.body).toMatchObject({ audience: 'ricorp' });
  });
});

describe('admin del banco (AC-08)', () => {
  it('lista suscriptores y da acceso', async () => {
    let status = 'pending';
    mockServer({
      'GET /api/banco/admin/subscribers': () => ({
        status: 200,
        body: { subscribers: [{ id: 'a'.repeat(24), email: 'socio@ricorp.test', name: 'S', status, source: 'mp', githubUsername: 'octo-dev', github: { state: 'none', repos: [] }, activeSince: null, createdAt: '2026-12-01T00:00:00Z' }] },
      }),
      [`POST /api/banco/admin/subscribers/${'a'.repeat(24)}/grant`]: () => {
        status = 'active';
        return { status: 200, body: { subscriber: {} } };
      },
    });
    wrap(<BancoAdmin />);
    expect(await screen.findByText('socio@ricorp.test')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Dar acceso' }));
    expect(await screen.findByRole('button', { name: 'Quitar acceso' })).toBeTruthy();
    expect(screen.getByText('Activo')).toBeTruthy();
  });

  it('sin permisos: mensaje y link a iniciar sesión', async () => {
    mockServer({ 'GET /api/banco/admin/subscribers': fail(403, 'forbidden') });
    wrap(<BancoAdmin />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/no es de administrador/);
  });
});
