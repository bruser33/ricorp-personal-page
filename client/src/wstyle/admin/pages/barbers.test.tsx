// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BarberRow, MembershipStatus } from '../api';

// Bug prod: cada pestaña de Barberos volvía a pedir la lista a la API (lenta en Render free) sin indicador.
// Ahora se pide una sola vez y pestañas, conteos y búsqueda se filtran en el navegador.
const row = (id: string, name: string, status: MembershipStatus, extra: Partial<BarberRow> = {}): BarberRow => ({
  id, name, status, email: `${id}@correo.cl`, phone: null, photo: null, reason: null, submittedAt: null, createdAt: null, ...extra,
});
let items: BarberRow[];
const counts = () => ({ pending: 0, approved: 0, suspended: 0, rejected: 0 });
type BarbersReply = { items: BarberRow[]; counts: ReturnType<typeof counts> };
const barbers = vi.fn<(status: string, q?: string) => Promise<BarbersReply>>(async () => ({ items, counts: counts() }));
const detail = (status: MembershipStatus) => ({
  professional: { id: 'a', displayName: 'Ana Pendiente', phone: null, bio: '', email: null, termsAcceptedAt: null, photos: [], homeService: { enabled: false, surchargeCLP: 0, radiusKm: 0, travelBufferMin: 0 } },
  membership: { status, reason: null, submittedAt: null, decidedAt: null },
  services: [], rules: [], futureAppointments: [],
  metrics: { appointments: 0, finished: 0, cancelled: 0, noShows: 0, revenueCLP: 0, month: null }, self: false,
});
let resolveReload: (v: { items: BarberRow[]; counts: ReturnType<typeof counts> }) => void;
const barber = vi.fn<(id: string) => Promise<ReturnType<typeof detail>>>(async () => detail(decide.mock.calls.length ? 'approved' : 'pending'));
const decide = vi.fn<(id: string, a: string, r: string) => Promise<{ membership: { status: MembershipStatus; reason: null }; futureAppointments: never[] }>>(async () => {
  // La siguiente carga de la lista queda pendiente para observar la recarga en segundo plano.
  barbers.mockImplementationOnce(() => new Promise((r) => { resolveReload = r; }));
  return { membership: { status: 'approved' as MembershipStatus, reason: null }, futureAppointments: [] };
});
vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>();
  return { ...real, admin: { ...real.admin, barbers: (s: string, q?: string) => barbers(s, q), barber: (id: string) => barber(id), decide: (id: string, a: string, r = '') => decide(id, a, r) } };
});
const { default: BarbersPage } = await import('./BarbersPage');
const { matchesBarber } = await import('./barberFilter');

const names = () => within(document.querySelector<HTMLElement>('[data-list="barbers"]')!).queryAllByRole('button').map((b) => b.getAttribute('data-barber'));
const tab = (label: RegExp) => screen.getByRole('tab', { name: label });

beforeEach(() => {
  items = [
    row('a', 'Ana Pendiente', 'pending', { phone: '+56912345678' }),
    row('b', 'Beto Pendiente', 'pending'),
    row('c', 'Carla Aprobada', 'approved'),
    row('d', 'Diego Suspendido', 'suspended'),
  ];
  barbers.mockClear(); decide.mockClear(); barber.mockClear();
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  history.replaceState(null, '', '/wstyle/admin/barberos/');
});
afterEach(cleanup);

describe('Barberos · pestañas instantáneas', () => {
  it('pide la lista completa una vez y cambiar de pestaña no vuelve a llamar a la API', async () => {
    const user = userEvent.setup();
    render(<BarbersPage />);
    expect(screen.getByText('Cargando barberos…')).toBeTruthy();
    await waitFor(() => expect(names()).toEqual(['Ana Pendiente', 'Beto Pendiente']));
    expect(barbers).toHaveBeenCalledTimes(1);
    expect(barbers).toHaveBeenCalledWith('', '');
    expect(tab(/Por aprobar \(2\)/)).toBeTruthy();
    expect(tab(/Aprobados \(1\)/)).toBeTruthy();
    expect(tab(/Suspendidos \(1\)/)).toBeTruthy();
    expect(tab(/Rechazados \(0\)/)).toBeTruthy();

    await user.click(tab(/Aprobados/));
    expect(names()).toEqual(['Carla Aprobada']);
    await user.click(tab(/Suspendidos/));
    expect(names()).toEqual(['Diego Suspendido']);
    await user.click(tab(/Rechazados/));
    expect(screen.getByText('No hay barberos en esta lista.')).toBeTruthy();
    await user.click(tab(/Todos/));
    expect(names()).toHaveLength(4);

    await user.type(screen.getByPlaceholderText('Buscar por nombre, correo o celular'), 'carla');
    expect(names()).toEqual(['Carla Aprobada']);
    expect(barbers).toHaveBeenCalledTimes(1);
  });

  it('tras aprobar, recarga en segundo plano sin vaciar la lista ("Actualizando…") y actualiza conteos', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/wstyle/admin/barberos/?ficha=a');
    render(<BarbersPage />);
    await waitFor(() => expect(names()).toHaveLength(4));
    await user.click(await screen.findByRole('button', { name: 'Aprobar' }));
    expect(decide).toHaveBeenCalledWith('a', 'approve', '');
    // La recarga quedó pendiente: la lista sigue visible y aparece el aviso sutil.
    await waitFor(() => expect(barbers).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Actualizando…')).toBeTruthy();
    expect(names()).toHaveLength(4);
    expect(tab(/Por aprobar \(2\)/)).toBeTruthy();
    await act(async () => { resolveReload({ items: items.map((b) => (b.id === 'a' ? { ...b, status: 'approved' } : b)), counts: counts() }); });
    expect(screen.queryByText('Actualizando…')).toBeNull();
    expect(tab(/Por aprobar \(1\)/)).toBeTruthy();
    expect(tab(/Aprobados \(2\)/)).toBeTruthy();
  });

  it('el filtro local busca por nombre, correo y celular (también solo dígitos)', () => {
    const b = row('x', 'Joe Camacho', 'approved', { phone: '+56912345678', email: 'joe@ws.cl' });
    expect(matchesBarber(b, 'camacho')).toBe(true);
    expect(matchesBarber(b, 'JOE@WS')).toBe(true);
    expect(matchesBarber(b, '9 1234 5678')).toBe(true);
    expect(matchesBarber(b, 'pedro')).toBe(false);
    expect(matchesBarber(b, '')).toBe(true);
  });
});
