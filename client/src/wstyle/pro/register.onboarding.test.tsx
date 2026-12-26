// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RegisterPage from './pages/RegisterPage';
import type { ProCtx } from './ctx';
import type { ProMe } from './api';

// Bug de prod: en el 3/3 "Enviar a revisión" no hacía nada. El cliente mandaba el domicilio apagado completo
// (radiusKm 0) y el server lo rechaza con un error de campo que quedaba en un input oculto. Se monta la página real y
// solo se simula fetch; el stub de /home-service valida igual que el server (todo valor enviado debe estar en rango).
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const HOURS = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opens: '10:00', closes: weekday === 7 ? '18:00' : '20:00' }));
const baseMe: ProMe = {
  user: { id: 'u1', name: 'Diego Medina', email: 'diego@correo.cl', emailVerified: false, phone: '+56912345678', roles: ['client'], providers: ['email'] },
  needsCompletion: false,
  emailCheckPending: false,
  professional: { id: 'p1', displayName: 'Diego Medina', phone: '+56912345678', bio: '', photos: [], homeService: { enabled: false, surchargeCLP: 0, radiusKm: 0, travelBufferMin: 30 } },
  membership: { status: 'pending', reason: null, submittedAt: null },
  business: { name: 'WS Style', timezone: 'America/Santiago', hours: HOURS },
  services: [
    { id: 'corte', name: 'Corte', priceCLP: 10000, durationMin: 45, homeServiceAllowed: true },
    { id: 'corte-barba', name: 'Corte y barba', priceCLP: 15000, durationMin: 60, homeServiceAllowed: true },
  ],
  rules: [],
  timeOffs: [],
  platformFeeRate: 0,
  unread: 0,
};

type Handler = (body: Record<string, unknown>) => Response;
let calls: { key: string; body: Record<string, unknown> }[] = [];
function mockApi(routes: Record<string, Handler>) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${new URL(url).pathname}`;
    const body = init.body ? JSON.parse(String(init.body)) : {};
    calls.push({ key, body });
    return routes[key]?.(body) ?? json({ error: 'not_found', message: 'no' }, 404);
  }));
}
const called = (key: string) => calls.filter((c) => c.key === key);

const homeLikeServer: Handler = (body) => {
  const limits: Record<string, [number, number]> = { surchargeCLP: [0, 50000], radiusKm: [1, 30], travelBufferMin: [0, 90] };
  const fields: Record<string, string> = {};
  for (const [k, [lo, hi]] of Object.entries(limits)) {
    if ((body.enabled || body[k] !== undefined) && body[k] !== undefined && (Number(body[k]) < lo || Number(body[k]) > hi)) fields[k] = 'out_of_range';
  }
  if (Object.keys(fields).length) return json({ error: 'invalid_fields', message: 'Revisa los campos', fields }, 400);
  return json({ homeService: { enabled: Boolean(body.enabled), surchargeCLP: 0, radiusKm: 0, travelBufferMin: 30 } });
};
const okRoutes = (overrides: Record<string, Handler> = {}): Record<string, Handler> => ({
  'PUT /api/pro/services': (b) => json({ serviceIds: b.serviceIds }),
  'PUT /api/pro/availability': (b) => json({ rules: b.rules, adjustments: [] }),
  'PUT /api/pro/home-service': homeLikeServer,
  'POST /api/pro/submit': () => json({ ...baseMe, membership: { status: 'pending', reason: null, submittedAt: '2026-12-06T12:00:00.000Z' } }),
  ...overrides,
});

function Harness({ initial }: { initial: ProMe }) {
  const [me, setMe] = useState<ProMe>(initial);
  const ctx = {
    session: { status: 'ready', user: initial.user, facebook: false, setUser: () => {}, refresh: async () => {}, logout: async () => {} } as unknown as ProCtx['session'],
    me, meState: 'ready', setMe, reloadMe: async () => me, fbReturn: null, whatsapp: null,
  } satisfies ProCtx;
  return <RegisterPage ctx={ctx} />;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Onboarding del barbero 2/3 → 3/3 → revisión', () => {
  it('guarda servicios, horario (prellenado lun–vie) y envía a revisión', async () => {
    mockApi(okRoutes());
    const user = userEvent.setup();
    render(<Harness initial={baseMe} />);
    await user.click(screen.getByRole('button', { name: 'Saltar por ahora' }));
    await user.click(screen.getByRole('checkbox', { name: /^Corte\s*45 min/ }));
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));

    expect(await screen.findByRole('heading', { name: '¿Cuándo trabajas?' })).toBeTruthy();
    expect(called('PUT /api/pro/services')[0].body).toEqual({ serviceIds: ['corte'] });
    expect((screen.getByLabelText('lunes: desde') as HTMLInputElement).value).toBe('10:00');
    expect((screen.getByLabelText('viernes: hasta') as HTMLInputElement).value).toBe('20:00');

    await user.click(screen.getByRole('button', { name: 'Enviar a revisión' }));
    expect(await screen.findByRole('heading', { name: 'Tu perfil está en revisión' })).toBeTruthy();
    expect((called('PUT /api/pro/availability')[0].body.rules as unknown[]).length).toBe(5);
    expect(called('PUT /api/pro/home-service')[0].body).toEqual({ enabled: false });
    expect(called('POST /api/pro/submit')).toHaveLength(1);
  });

  it('muestra el error del server junto al botón y no se queda quieto', async () => {
    mockApi(okRoutes({ 'POST /api/pro/submit': () => json({ error: 'needs_availability', message: 'Indica cuándo trabajas' }, 409) }));
    const user = userEvent.setup();
    // Con servicios ya guardados retoma en el 3/3.
    render(<Harness initial={{ ...baseMe, services: baseMe.services.map((s) => ({ ...s, selected: s.id === 'corte' })) }} />);
    expect(screen.getByRole('heading', { name: '¿Cuándo trabajas?' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Enviar a revisión' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Indica cuándo trabajas');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Enviar a revisión' }).hasAttribute('disabled')).toBe(false));
  });

  it('un error de domicilio también se anuncia (no queda en un campo oculto)', async () => {
    mockApi(okRoutes({ 'PUT /api/pro/home-service': () => json({ error: 'invalid_fields', message: 'x', fields: { radiusKm: 'out_of_range' } }, 400) }));
    const user = userEvent.setup();
    render(<Harness initial={{ ...baseMe, services: baseMe.services.map((s) => ({ ...s, selected: true })) }} />);
    await user.click(screen.getByRole('button', { name: 'Enviar a revisión' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Revisa los datos del domicilio.');
    expect(called('POST /api/pro/submit')).toHaveLength(0);
  });
});
