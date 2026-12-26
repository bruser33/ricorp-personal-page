// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LanguageProvider } from '../i18n';
import { Banco } from './Banco';
import { BancoIngresar } from './BancoIngresar';
import { BancoAdmin } from './BancoAdmin';
import { BancoPost } from './BancoPost';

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
  payments: { provider: 'mercadopago', configured: true, mode: 'sandbox' },
});
const CONFIG = { price: 17990, currency: 'CLP', payments: { provider: 'mercadopago', configured: true, mode: 'sandbox' } };
const RESUMEN = {
  id: '1',
  slug: 'hambai-pos',
  title: 'Hambai POS: un punto de venta en el celular, por dentro',
  subtitle: 'Nació en 2016 con Ionic + PHP; hoy es MERN.',
  cover: '/banco/capturas/hambai-pos/portada-post.webp',
  publishedAt: '2026-12-25T15:00:00Z',
  author: { name: 'Pedro Rico', site: 'ricorp.cl' },
  excerpt: 'Este proyecto nació en 2016 como una app móvil hecha con Ionic y PHP…',
  readingMinutes: 9,
};
const POST = {
  ...RESUMEN,
  html: '<p>Este proyecto nació en 2016… lleva años en implementación y actualizaciones; así se ve hoy.</p><h2>SOLID, letra por letra</h2>',
  personas: [{ rol: 'Cajero/a', uso: 'Vende en el mesón.' }],
  demoUrl: '/banco/hambai-pos/demo/',
  reelUrl: '/banco/videos/hambai-pos-reel.mp4',
  reelPoster: '/banco/videos/hambai-pos-reel-poster.webp',
  hasRepo: true,
  hasFullVideo: false,
};
const PRIVADO = (fullVideo: unknown = null) => ({
  slug: 'hambai-pos',
  repo: 'bruser33/hambai-pos',
  repoUrl: 'https://github.com/bruser33/hambai-pos',
  fullVideo,
  github: { state: 'invited', repos: [] },
  githubUsername: 'octo-dev',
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

describe('overview /banco (estilo Medium)', () => {
  it('visitante: título, subtítulo, extracto, autor con logo, fecha, lectura, portada y CTA (sin repo)', async () => {
    mockServer({ 'GET /api/banco/me': fail(401, 'unauthorized'), 'GET /api/banco/config': ok(CONFIG), 'GET /api/banco/posts': ok({ posts: [RESUMEN] }) });
    const { container } = wrap(<Banco />);
    const titulo = await screen.findByRole('heading', { name: RESUMEN.title });
    const link = titulo.closest('a')!;
    expect(link.getAttribute('href')).toBe('/banco/hambai-pos');
    expect(link.textContent).toContain(RESUMEN.subtitle);
    expect(link.textContent).toContain('Pedro Rico');
    expect(link.textContent).toMatch(/9 min de lectura/);
    expect(link.querySelector('.bk-feed__excerpt')?.textContent).toBe(RESUMEN.excerpt);
    expect(link.querySelector('.bk-author__logo img')?.getAttribute('src')).toBe('/ricorp-logo.svg');
    expect(link.querySelector('.bk-feed__cover img')?.getAttribute('src')).toBe(RESUMEN.cover);
    expect(await screen.findByRole('link', { name: 'Crear cuenta o iniciar sesión' })).toBeTruthy();
    expect(screen.getByText(/Derecho a retracto/)).toBeTruthy();
    expect(container.innerHTML).not.toMatch(/github\.com|bruser33/);
    expect(container.querySelector('#banco-slider')).toBeNull();
  });

  it('abrir un post navega a /banco/<slug> sin recargar', async () => {
    mockServer({ 'GET /api/banco/me': fail(401, 'unauthorized'), 'GET /api/banco/config': ok(CONFIG), 'GET /api/banco/posts': ok({ posts: [RESUMEN] }) });
    wrap(<Banco />);
    await userEvent.click(await screen.findByRole('heading', { name: RESUMEN.title }));
    expect(window.location.pathname).toBe('/banco/hambai-pos');
  });

  it('con sesión sin pago: pide GitHub y abre el pago (AC-04)', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, search: '' });
    mockServer({
      'GET /api/banco/me': ok(sub('none', { githubUsername: null })),
      'GET /api/auth/me': ok({ user: { email: 'socio@ricorp.test' } }),
      'GET /api/banco/posts': ok({ posts: [RESUMEN] }),
      'POST /api/banco/subscribe': ok({ checkoutUrl: 'https://www.mercadopago.cl/subscriptions/checkout?preapproval_id=1', mode: 'sandbox' }),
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
      'GET /api/banco/posts': ok({ posts: [] }),
      'POST /api/banco/subscribe': fail(503, 'payments_not_configured'),
    });
    wrap(<Banco />);
    await userEvent.click(await screen.findByRole('button', { name: 'Suscribirme con Mercado Pago' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Los pagos aún no están disponibles/);
    expect(screen.getByText(/pendiente de pago/)).toBeTruthy();
  });

  it('suscripción activa: estado de la cuenta y sin CTA de pago', async () => {
    mockServer({
      'GET /api/banco/me': ok(sub('active')),
      'GET /api/auth/me': ok({ user: { email: 'socio@ricorp.test' } }),
      'GET /api/banco/posts': ok({ posts: [RESUMEN] }),
    });
    wrap(<Banco />);
    expect(await screen.findByText('Suscripción activa')).toBeTruthy();
    expect(screen.getByText(/invitación enviada/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Suscribirme con Mercado Pago' })).toBeNull();
  });
});

describe('post /banco/<slug>', () => {
  beforeEach(() => window.history.replaceState(null, '', '/banco/hambai-pos'));

  it('público: post completo, reel y demo; repo y video completo en un bloque bloqueado', async () => {
    mockServer({ 'GET /api/banco/me': fail(401, 'unauthorized'), 'GET /api/banco/config': ok(CONFIG), 'GET /api/banco/posts/hambai-pos': ok({ post: POST }) });
    const { container } = wrap(<BancoPost />);
    expect(await screen.findByRole('heading', { level: 1, name: POST.title })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'SOLID, letra por letra' })).toBeTruthy();
    expect(container.querySelector('.bk-prose')?.textContent).toMatch(/lleva años en implementación y actualizaciones; así se ve hoy/);
    expect(container.querySelector('video.bk-reel')?.getAttribute('src')).toBe(POST.reelUrl);
    expect(screen.getByRole('link', { name: /Abrir demo en vivo/ }).getAttribute('href')).toBe('/banco/hambai-pos/demo/');
    expect(
      screen.getByRole('heading', { name: 'Suscríbete y forma parte de mi comunidad para ver el código en GitHub y el video completo explicando cada funcionalidad' })
    ).toBeTruthy();
    expect(await screen.findByRole('link', { name: 'Crear cuenta o iniciar sesión' })).toBeTruthy();
    expect(container.innerHTML).not.toMatch(/github\.com|youtube/);
    expect(calls.some((c) => c.path.endsWith('/private'))).toBe(false);
  });

  it('sin reel (Styluxe): solo «Demo en vivo», sin video y a una columna', async () => {
    mockServer({ 'GET /api/banco/me': fail(401, 'unauthorized'), 'GET /api/banco/config': ok(CONFIG), 'GET /api/banco/posts/hambai-pos': ok({ post: { ...POST, reelUrl: '', reelPoster: '' } }) });
    const { container } = wrap(<BancoPost />);
    expect(await screen.findByRole('heading', { name: 'Demo en vivo' })).toBeTruthy();
    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('.bk-showcase--solo')).toBeTruthy();
    expect(container.querySelector('.bk-showcase')?.textContent).not.toMatch(/reel|vender/i);
  });

  it('suscriptor: repositorio y «Video completo próximamente» si aún no hay video', async () => {
    mockServer({
      'GET /api/banco/me': ok(sub('active')),
      'GET /api/auth/me': ok({ user: { email: 'socio@ricorp.test' } }),
      'GET /api/banco/posts/hambai-pos': ok({ post: POST }),
      'GET /api/banco/posts/hambai-pos/private': ok(PRIVADO()),
    });
    wrap(<BancoPost />);
    const repo = await screen.findByRole('link', { name: /Abrir repositorio/ });
    expect(repo.getAttribute('href')).toBe('https://github.com/bruser33/hambai-pos');
    expect(screen.getByText('Video completo próximamente')).toBeTruthy();
    expect(screen.queryByText(/para ver el código en GitHub/)).toBeNull();
  });

  it('admin sin suscripción: ve todo y puede alternar a la vista de visitante', async () => {
    mockServer({
      'GET /api/banco/me': ok({ ...sub('none'), isAdmin: true }),
      'GET /api/auth/me': ok({ user: { email: 'pedro@ricorp.test' } }),
      'GET /api/banco/posts/hambai-pos': ok({ post: POST }),
      'GET /api/banco/posts/hambai-pos/private': ok(PRIVADO()),
    });
    wrap(<BancoPost />);
    expect(await screen.findByRole('link', { name: /Abrir repositorio/ })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Ver como visitante' }));
    expect(screen.queryByRole('link', { name: /Abrir repositorio/ })).toBeNull();
    expect(screen.getByText(/para ver el código en GitHub/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Volver a vista admin' }));
    expect(await screen.findByRole('link', { name: /Abrir repositorio/ })).toBeTruthy();
  });

  it('cliente normal: no ve la barra de admin', async () => {
    mockServer({
      'GET /api/banco/me': ok(sub('active')),
      'GET /api/auth/me': ok({ user: { email: 'socio@ricorp.test' } }),
      'GET /api/banco/posts/hambai-pos': ok({ post: POST }),
      'GET /api/banco/posts/hambai-pos/private': ok(PRIVADO()),
    });
    wrap(<BancoPost />);
    await screen.findByRole('link', { name: /Abrir repositorio/ });
    expect(screen.queryByRole('button', { name: 'Ver como visitante' })).toBeNull();
  });

  it('suscriptor con video completo: embed de YouTube', async () => {
    mockServer({
      'GET /api/banco/me': ok(sub('active')),
      'GET /api/auth/me': ok({ user: { email: 'socio@ricorp.test' } }),
      'GET /api/banco/posts/hambai-pos': ok({ post: POST }),
      'GET /api/banco/posts/hambai-pos/private': ok(PRIVADO({ provider: 'youtube', embedUrl: 'https://www.youtube-nocookie.com/embed/AbCdEf12345?rel=0' })),
    });
    wrap(<BancoPost />);
    const iframe = await screen.findByTitle('Video completo del proyecto');
    expect(iframe.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/AbCdEf12345?rel=0');
  });

  it('slug inexistente: «Ese proyecto no existe»', async () => {
    window.history.replaceState(null, '', '/banco/no-existe');
    mockServer({ 'GET /api/banco/me': fail(401, 'unauthorized'), 'GET /api/banco/config': ok(CONFIG), 'GET /api/banco/posts/no-existe': fail(404, 'not_found') });
    wrap(<BancoPost />);
    expect(await screen.findByRole('heading', { name: 'Ese proyecto no existe' })).toBeTruthy();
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

describe('admin del banco (AC-08, AC-11)', () => {
  const ID = 'a'.repeat(24);
  const PID = 'b'.repeat(24);

  it('posts: lista, crea con errores de validación del server y publica', async () => {
    let posts = [{ id: PID, slug: 'hambai-pos', title: 'Hambai POS', published: true, order: 1, repo: 'bruser33/hambai-pos', fullVideoUrl: '' }];
    mockServer({
      'GET /api/banco/admin/posts': () => ({ status: 200, body: { posts } }),
      'POST /api/banco/admin/posts': (init) => {
        const b = JSON.parse(String(init?.body));
        if (!b.slug) return { status: 400, body: { ok: false, error: 'invalid_slug', message: 'Revisa los datos', fields: { slug: 'invalid_slug' } } };
        posts = [...posts, { id: 'c'.repeat(24), ...b }];
        return { status: 201, body: { post: b } };
      },
      'POST /api/banco/admin/preview': ok({ html: '<h2>Hola</h2>' }),
      [`PUT /api/banco/admin/posts/${PID}`]: (init) => {
        posts = posts.map((p) => (p.id === PID ? { ...p, ...JSON.parse(String(init?.body)) } : p));
        return { status: 200, body: { post: {} } };
      },
    });
    wrap(<BancoAdmin />);
    expect(await screen.findByText('Hambai POS')).toBeTruthy();
    expect(screen.getByText('Publicado')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Despublicar' }));
    expect(await screen.findByText('Borrador')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: '+ Nuevo post' }));
    await userEvent.type(screen.getByLabelText('Título'), 'Medical Courrier');
    await userEvent.type(screen.getByLabelText(/^Cuerpo/), '## Hola');
    await userEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByRole('heading', { name: 'Hola' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/Solo minúsculas, números y guiones/)).toBeTruthy();
    await userEvent.type(screen.getByLabelText(/^Slug/), 'medical-courrier');
    await userEvent.type(screen.getByLabelText(/^Video completo/), 'https://youtu.be/ZzZzZz12345');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Medical Courrier')).toBeTruthy();
    expect(calls.filter((c) => c.path === '/api/banco/admin/posts' && c.method === 'POST').at(-1)?.body).toMatchObject({
      slug: 'medical-courrier',
      title: 'Medical Courrier',
      body: '## Hola',
      fullVideoUrl: 'https://youtu.be/ZzZzZz12345',
    });
  });

  it('suscriptores: da acceso y quita un solo proyecto', async () => {
    let status = 'pending';
    let repos: { repo: string; result: string }[] = [];
    mockServer({
      'GET /api/banco/admin/posts': ok({ posts: [] }),
      'GET /api/banco/admin/subscribers': () => ({
        status: 200,
        body: { subscribers: [{ id: ID, email: 'socio@ricorp.test', name: 'S', status, source: 'mp', githubUsername: 'octo-dev', github: { state: 'invited', repos }, activeSince: null, createdAt: '2026-12-01T00:00:00Z' }] },
      }),
      [`POST /api/banco/admin/subscribers/${ID}/grant`]: () => {
        status = 'active';
        repos = [{ repo: 'bruser33/hambai-pos', result: 'invited' }];
        return { status: 200, body: { subscriber: {} } };
      },
      [`POST /api/banco/admin/subscribers/${ID}/revoke`]: (init) => {
        const b = JSON.parse(String(init?.body));
        repos = repos.map((r) => (r.repo === b.repo ? { ...r, result: 'removed' } : r));
        return { status: 200, body: { subscriber: {} } };
      },
    });
    wrap(<BancoAdmin />);
    expect(await screen.findByText('Todavía no hay posts. Crea el primero.')).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: 'Suscriptores' }));
    expect(await screen.findByText('socio@ricorp.test')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Dar acceso' }));
    expect(await screen.findByRole('button', { name: 'Quitar todo el acceso' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'quitar' }));
    expect(await screen.findByText('quitado')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/revoke'))?.body).toEqual({ repo: 'bruser33/hambai-pos' });
  });

  it('sin permisos: mensaje y link a iniciar sesión', async () => {
    mockServer({ 'GET /api/banco/admin/posts': fail(403, 'forbidden') });
    wrap(<BancoAdmin />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/no es de administrador/);
  });
});
