import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSession, takeFacebookParams } from './session';

// Vuelta del inicio social (SPEC-32 Facebook, SPEC-38 Google): lee ?fb= / ?gg= y los limpia de la URL sin tocar la
// selección de la reserva (?servicio=…).
function at(href: string) {
  const replaced: string[] = [];
  vi.stubGlobal('location', new URL(href));
  vi.stubGlobal('history', { state: null, replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url) });
  return replaced;
}

afterEach(() => vi.unstubAllGlobals());

describe('takeFacebookParams', () => {
  it('Google: provider google, conserva la selección y limpia gg/t/email', () => {
    const replaced = at('http://localhost:5173/wstyle/reservar/?servicio=corte&gg=vincular&t=tok&email=ana%40gmail.com');
    expect(takeFacebookParams()).toEqual({ fb: 'vincular', provider: 'google', t: 'tok', email: 'ana@gmail.com', name: null });
    expect(replaced).toEqual(['/wstyle/reservar/?servicio=corte']);
  });

  it('Facebook sigue igual (provider facebook)', () => {
    at('http://localhost:5173/wstyle/cuenta/?fb=error');
    expect(takeFacebookParams()).toMatchObject({ fb: 'error', provider: 'facebook' });
  });

  it('sin parámetros → null', () => {
    at('http://localhost:5173/wstyle/reservar/?servicio=corte');
    expect(takeFacebookParams()).toBeNull();
  });
});

// SPEC-72 AC-11: la sesión espera a que despierte la agenda (hasta 90 s) antes de caer en "offline".
describe('readSession (espera de despertar)', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  afterEach(() => vi.useRealTimers());

  it('API sin responder 40 s y luego respondiendo → ready (no offline), y avisa "despertando"', async () => {
    vi.useFakeTimers({ now: 0 });
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (Date.now() < 40_000) return Promise.reject(new TypeError('fetch failed'));
      return Promise.resolve(String(url).endsWith('/api/auth/me') ? json({ error: 'unauthorized', message: 'x' }, 401) : json({ facebook: false, google: true }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const onWaking = vi.fn();
    const p = readSession(onWaking);
    await vi.advanceTimersByTimeAsync(45_000);
    await expect(p).resolves.toEqual({ status: 'ready', user: null, facebook: false, google: true });
    expect(onWaking).toHaveBeenCalled();
  });

  it('sin respuesta por 90 s → offline', async () => {
    vi.useFakeTimers({ now: 0 });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    let out: unknown = null;
    const p = readSession().then((r) => { out = r; });
    await vi.advanceTimersByTimeAsync(85_000);
    expect(out).toBeNull();
    await vi.advanceTimersByTimeAsync(10_000);
    await p;
    expect(out).toMatchObject({ status: 'offline', user: null });
  });
});
