// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../agenda/api';
import { addDays, localDate, longDay } from '../agenda/util';
import { pro, proWaitlist, type AgendaRange, type ProAppointment } from './api';
import type { ProCtx } from './ctx';
import AgendaPage from './pages/AgendaPage';
import TodayPage from './pages/TodayPage';
import { useAgendaRange } from './useAgenda';

const now = '2026-12-07T13:00:00Z';
const today = '2026-12-07';
const professional = { id: 'pro-1', name: 'Barbero de prueba' };
const path = '/wstyle/pro/agenda/';

function appointment(startsAt: string): ProAppointment {
  return {
    id: 'reserva-web', startsAt, endsAt: new Date(Date.parse(startsAt) + 30 * 60_000).toISOString(),
    professional, service: { id: 'corte', name: 'Corte', durationMin: 30 }, customer: { name: 'Cliente de prueba', phone: null },
    status: 'pendiente', statusLabel: 'Esperando confirmación', role: 'barber', actions: ['confirm', 'reject'],
    source: 'web', location: { kind: 'shop' }, timezone: 'America/Santiago', when: '', note: '', proposal: null,
    pricing: { priceCLP: 10000, surchargeCLP: 0, totalCLP: 10000 }, payment: { method: 'local', status: 'pendiente' },
    mapsUrl: null, telUrl: null, whatsapp: null, shopWhatsapp: null, invite: null, expiresAt: null,
    startOpensAt: startsAt, noShowOpensAt: startsAt,
  };
}

function range(from: string, to: string, appt?: ProAppointment): AgendaRange {
  const days: AgendaRange['days'] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    days.push({
      date, shop: { opens: '10:00', closes: '22:00' }, windows: [],
      appointments: appt && localDate(appt.startsAt) === date ? [appt] : [],
    });
  }
  return {
    today, now, timezone: 'America/Santiago', days, timeOffs: [], services: [],
    professional: { ...professional, homeService: { enabled: false, surchargeCLP: 0, radiusKm: 0, travelBufferMin: 0 } },
  };
}

const ctx = { me: { professional: { id: professional.id, displayName: professional.name }, unread: 1 } } as ProCtx;

function openAgenda(search = '') {
  history.replaceState(null, '', path + search);
  render(<AgendaPage ctx={ctx} />);
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(now));
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  vi.spyOn(proWaitlist, 'list').mockResolvedValue({ enabled: false, days: [] });
  vi.spyOn(pro, 'agenda').mockImplementation(async (from, to) => range(from, to));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

describe('Abrir reservas desde avisos en la agenda del barbero', () => {
  it('abre ?cita= fuera de los tres días visibles y cambia la agenda al día de Santiago', async () => {
    const appt = appointment('2026-12-21T00:30:00Z'); // Domingo 20 a las 21:30 en Santiago.
    vi.spyOn(pro, 'get').mockResolvedValue(appt);
    vi.mocked(pro.agenda).mockImplementation(async (from, to) => range(from, to, appt));
    openAgenda('?cita=' + appt.id);
    const detail = await screen.findByRole('dialog', { name: 'Cita' });
    expect(pro.get).toHaveBeenCalledWith(appt.id);
    expect(detail.textContent).toContain(appt.customer.name);
    expect(detail.textContent).toContain(longDay('2026-12-20') + ', 21:30');
    expect(await screen.findByRole('group', { name: longDay('2026-12-20') })).toBeTruthy();
    expect(screen.queryByRole('group', { name: longDay(today) })).toBeNull();
  });

  it('«Ver cita» consulta la nueva reserva aunque todavía no esté en la grilla de hoy', async () => {
    const appt = appointment('2026-12-07T18:00:00Z');
    vi.spyOn(pro, 'get').mockResolvedValue(appt);
    vi.spyOn(pro, 'notifications').mockResolvedValue({
      unread: 1, items: [{ id: 'n1', appointmentId: appt.id, kind: 'new', title: 'Nueva reserva', body: '', createdAt: now, read: false }],
    });
    vi.spyOn(pro, 'markRead').mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    openAgenda();
    await screen.findByRole('group', { name: longDay(today) });
    expect(screen.queryByText(appt.customer.name)).toBeNull();
    await user.click(screen.getByRole('button', { name: /Notificaciones/ }));
    await user.click(await screen.findByRole('button', { name: 'Ver cita' }));
    const detail = await screen.findByRole('dialog', { name: 'Cita' });
    expect(pro.get).toHaveBeenCalledWith(appt.id);
    expect(detail.textContent).toContain(appt.customer.name);
    expect(detail.textContent).toContain('15:00');
  });

  it('si el servidor responde 404, muestra el error y mantiene la agenda disponible', async () => {
    vi.spyOn(pro, 'get').mockRejectedValue(new ApiError(404, 'not_found', 'No encontramos esta cita'));
    openAgenda('?cita=inexistente');
    expect((await screen.findByRole('alert')).textContent).toMatch(/cita/i);
    expect(pro.get).toHaveBeenCalledWith('inexistente');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByRole('group', { name: longDay(today) })).toBeTruthy();
  });
});

describe('Reservas web con el panel abierto', () => {
  it('Hoy recibe la cita y la campana sin recargar, se pausa al ocultarse y actualiza al volver', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const appt = appointment('2026-12-07T18:00:00Z');
    const agenda = vi.mocked(pro.agenda)
      .mockResolvedValueOnce({ ...range(today, today), unread: 0 })
      .mockResolvedValue({ ...range(today, today, appt), unread: 1 });
    const view = render(<TodayPage ctx={ctx} />);
    await act(async () => {});
    expect(screen.getByText(/aún no tienes citas/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Notificaciones' })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText(appt.customer.name)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Notificaciones, 1 sin leer' })).toBeTruthy();
    hidden.mockReturnValue(true);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(agenda).toHaveBeenCalledTimes(2);
    agenda.mockResolvedValue({ ...range(today, today, { ...appt, status: 'cancelada' }), unread: 2 });
    hidden.mockReturnValue(false);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(screen.queryByText(appt.customer.name)).toBeNull();
    expect(screen.getByRole('button', { name: 'Notificaciones, 2 sin leer' })).toBeTruthy();
    view.unmount();
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(agenda).toHaveBeenCalledTimes(3);
  });

  it('una consulta lenta no se duplica ni revierte la confirmación del barbero', async () => {
    const appt = appointment('2026-12-07T18:00:00Z');
    const old = range(today, today, appt);
    let finish!: (v: AgendaRange) => void;
    const slow = new Promise<AgendaRange>((resolve) => { finish = resolve; });
    const agenda = vi.mocked(pro.agenda).mockResolvedValueOnce(old).mockReturnValueOnce(slow);
    const { result } = renderHook(() => useAgendaRange(today, today, ctx.me));
    await act(async () => {});
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    expect(agenda).toHaveBeenCalledTimes(2);
    act(() => result.current.replace({ ...appt, status: 'confirmada' }));
    await act(async () => finish(old));
    expect(result.current.data?.days[0].appointments[0].status).toBe('confirmada');
  });

  it('si la cuenta cambió en otra pestaña no mezcla las agendas', async () => {
    const current = range(today, today);
    vi.mocked(pro.agenda).mockResolvedValueOnce(current)
      .mockResolvedValueOnce({ ...current, professional: { ...current.professional, id: 'otro' } });
    const { result } = renderHook(() => useAgendaRange(today, today, ctx.me));
    await act(async () => {});
    expect(result.current.data).toBe(current);
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(result.current.data).toBeNull();
    expect(result.current.error).toMatch(/cuenta/);
  });
});
