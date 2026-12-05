import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, auth, registerAccount, withWake, wakeApi } from './api';

const keyOf = (c: unknown[]) => `${(c[1] as RequestInit | undefined)?.method ?? 'GET'} ${new URL(String(c[0])).pathname}`;

// SPEC-72 AC-09/AC-10: Render free dormido. Se reintenta solo cuando NO hubo respuesta (red/timeout) o el proxy de
// Render responde 502/503/504 sin código de la API; hasta 90 s, avisando "despertando" a los 2,5 s.
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const netFail = () => Promise.reject(new TypeError('fetch failed'));

beforeEach(() => vi.useFakeTimers({ now: Date.parse('2026-12-05T09:00:00Z') }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('espera de despertar (wakeApi)', () => {
  it('falla por red 3 veces y luego responde: termina bien; a los 2,5 s avisa "despertando"', async () => {
    const fetchMock = vi.fn().mockImplementationOnce(netFail).mockImplementationOnce(netFail).mockImplementationOnce(netFail)
      .mockResolvedValue(json({ exists: false, hasPassword: false }));
    vi.stubGlobal('fetch', fetchMock);
    const onWaking = vi.fn();
    const p = auth.emailStatus('camila@correo.cl', onWaking);
    await vi.advanceTimersByTimeAsync(2400);
    expect(onWaking).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(onWaking).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(p).resolves.toEqual({ exists: false, hasPassword: false });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('sin respuesta durante 90 s → ApiError status 0 (y no antes)', async () => {
    const fetchMock = vi.fn().mockImplementation(netFail);
    vi.stubGlobal('fetch', fetchMock);
    let err: unknown = null;
    const p = wakeApi('/api/auth/me').catch((e) => { err = e; });
    await vi.advanceTimersByTimeAsync(80_000);
    expect(err).toBeNull();
    await vi.advanceTimersByTimeAsync(15_000);
    await p;
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(0);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(20);
  });

  it.each([
    ['401', json({ error: 'unauthorized', message: 'Inicia sesión' }, 401)],
    ['409', json({ error: 'email_taken', message: 'Ya tienes una cuenta' }, 409)],
    ['503 con error', json({ error: 'mail_unconfigured', message: 'Sin correo' }, 503)],
  ])('una respuesta de la API (%s) no se reintenta', async (_n, res) => {
    const fetchMock = vi.fn().mockResolvedValue(res);
    vi.stubGlobal('fetch', fetchMock);
    await expect(wakeApi('/api/auth/me')).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('un 502 HTML del proxy (sin JSON) sí se reintenta', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('<html>Bad Gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }))
      .mockResolvedValue(json({ user: { id: 'u1' } }));
    vi.stubGlobal('fetch', fetchMock);
    const p = auth.me();
    await vi.advanceTimersByTimeAsync(3000);
    await expect(p).resolves.toEqual({ id: 'u1' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('withWake respeta la ventana pedida (el catálogo usa 90 s)', async () => {
    const call = vi.fn().mockRejectedValue(new ApiError(0, 'network', 'x'));
    let done = false;
    const p = withWake(call, { windowMs: 90_000 }).catch(() => { done = true; });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(31_000);
    await p;
    expect(done).toBe(true);
  });
});

// Revisión: los POST que mandan un correo no se repiten (el server cuenta el reenvío antes de enviar y /forgot
// mandaría dos). Se despierta la API con GET /api/health y después va UN solo POST.
describe('POST de correo: despertar primero, un solo intento', () => {
  it.each([
    ['resendVerification', () => auth.resendVerification(), 'POST /api/auth/resend-verification'],
    ['forgot', () => auth.forgot('camila@correo.cl'), 'POST /api/auth/forgot'],
  ])('%s: espera a /api/health y manda un solo POST', async (_n, call, key) => {
    const fetchMock = vi.fn().mockImplementationOnce(netFail).mockImplementationOnce(netFail).mockImplementation(() => Promise.resolve(json({ ok: true })));
    vi.stubGlobal('fetch', fetchMock);
    const p = call();
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(p).resolves.toMatchObject({ ok: true });
    const keys = fetchMock.mock.calls.map(keyOf);
    expect(keys.filter((k) => k === 'GET /api/health').length).toBe(3);
    expect(keys.filter((k) => k === key)).toHaveLength(1);
    expect(keys.at(-1)).toBe(key);
  });

  it.each([
    ['resendVerification', () => auth.resendVerification(), 'POST /api/auth/resend-verification'],
    ['forgot', () => auth.forgot('camila@correo.cl'), 'POST /api/auth/forgot'],
  ])('%s: si el POST se pierde, NO se reintenta (status 0)', async (_n, call, key) => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init: RequestInit = {}) =>
      (init.method === 'POST' ? netFail() : Promise.resolve(json({ ok: true }))));
    vi.stubGlobal('fetch', fetchMock);
    const p = call().catch((e) => e);
    await vi.advanceTimersByTimeAsync(10_000);
    const err = await p;
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(0);
    expect(fetchMock.mock.calls.map(keyOf).filter((k) => k === key)).toHaveLength(1);
  });
});

describe('RN-06 registro sin duplicados (AC-10)', () => {
  const body = { email: 'camila@correo.cl', name: 'Camila Soto', phone: '+56912345678', password: 'clave1234' };
  const user = { id: 'u1', name: 'Camila Soto', email: 'camila@correo.cl', emailVerified: false, phone: '+56912345678', roles: ['client'], providers: ['email'] };

  it('register sin respuesta → reintento con 409 email_taken → login con el mismo correo y contraseña; envío desconocido', async () => {
    const fetchMock = vi.fn()
      .mockImplementationOnce(netFail)
      .mockResolvedValueOnce(json({ error: 'email_taken', message: 'Ya tienes una cuenta con este correo' }, 409))
      .mockResolvedValueOnce(json({ user }));
    vi.stubGlobal('fetch', fetchMock);
    const p = registerAccount(body);
    await vi.advanceTimersByTimeAsync(5000);
    await expect(p).resolves.toEqual({ user, verificationSent: null });
    const [url, init] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(url).toMatch(/\/api\/auth\/login$/);
    expect(JSON.parse(String(init.body))).toEqual({ email: 'camila@correo.cl', password: 'clave1234' });
  });

  it('409 sin un intento perdido antes → no hace login (es "Ya tienes una cuenta")', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ error: 'email_taken', message: 'Ya tienes una cuenta con este correo' }, 409));
    vi.stubGlobal('fetch', fetchMock);
    await expect(registerAccount(body)).rejects.toMatchObject({ code: 'email_taken' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('intento perdido + 409 + login que falla → vuelve el email_taken original', async () => {
    const fetchMock = vi.fn()
      .mockImplementationOnce(netFail)
      .mockResolvedValueOnce(json({ error: 'email_taken', message: 'Ya tienes una cuenta con este correo' }, 409))
      .mockResolvedValueOnce(json({ error: 'invalid_credentials', message: 'Correo o contraseña incorrectos' }, 401));
    vi.stubGlobal('fetch', fetchMock);
    const p = registerAccount(body).catch((e) => e);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await p).toMatchObject({ code: 'email_taken' });
  });

  it('un 502 del proxy NO cuenta como intento perdido: 502 → 409 no hace login', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('<html>Bad Gateway</html>', { status: 502 }))
      .mockResolvedValueOnce(json({ error: 'email_taken', message: 'Ya tienes una cuenta con este correo' }, 409));
    vi.stubGlobal('fetch', fetchMock);
    const p = registerAccount(body).catch((e) => e);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await p).toMatchObject({ code: 'email_taken' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('respuesta normal: devuelve verificationSent tal cual', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ user, verificationSent: false }, 201)));
    await expect(registerAccount(body)).resolves.toEqual({ user, verificationSent: false });
  });
});
