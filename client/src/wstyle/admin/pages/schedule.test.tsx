// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import type { BarberSchedule, Schedule } from '../api';

// La página Horario separa el horario del local del de cada barbero y muestra el de todos en una sola llamada.
const week = (ranges: Record<number, [string, string][]>) => [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, ranges: (ranges[weekday] ?? []).map(([opens, closes]) => ({ opens, closes })) }));
const shop: Schedule = { timezone: 'America/Santiago', week: week({ 1: [['10:00', '20:00']], 2: [['10:00', '20:00']], 3: [['10:00', '14:00'], ['15:00', '20:00']] }), closures: [] };
const team: BarberSchedule[] = [
  {
    id: 'p1', name: 'Ana Tijeras', photo: null,
    rules: [
      { weekday: 1, start: '09:00', end: '13:00' }, // antes de que abra el local
      { weekday: 3, start: '10:00', end: '14:00' },
      { weekday: 3, start: '15:00', end: '19:00' },
      { weekday: 7, start: '11:00', end: '15:00' }, // el local cierra el domingo
    ],
    // Martes 3 de noviembre de 2026, todo el día (hora de Chile, UTC−3).
    timeOffs: [{ id: 'o1', startsAt: '2026-11-03T03:00:00.000Z', endsAt: '2026-11-04T03:00:00.000Z', reason: 'Médico' }],
  },
  { id: 'p2', name: 'Beto Navaja', photo: null, rules: [], timeOffs: [] },
];
const schedule = vi.fn(async () => shop);
const barberSchedules = vi.fn(async () => ({ timezone: 'America/Santiago', barbers: team }));
vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>();
  return { ...real, admin: { ...real.admin, schedule: () => schedule(), barberSchedules: () => barberSchedules() } };
});
const { default: SchedulePage } = await import('./SchedulePage');

const card = (id: string) => document.querySelector<HTMLElement>(`[data-list="barber-schedules"] [data-barber="${id}"]`)!;
const day = (id: string, wd: number) => card(id).querySelector<HTMLElement>(`[data-weekday="${wd}"]`)!;

beforeEach(() => { schedule.mockClear(); barberSchedules.mockClear(); });
afterEach(cleanup);

describe('Horario · local y barberos', () => {
  it('separa "Horario del local" de "Horario de los barberos" y lo explica', async () => {
    render(<SchedulePage />);
    expect(screen.getByRole('heading', { level: 2, name: 'Horario del local' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Horario de los barberos' })).toBeTruthy();
    expect(screen.getByText(/solo puede reservar con un barbero cuando el local está abierto y el barbero atiende/)).toBeTruthy();
    expect(screen.getByText('Cargando el horario de los barberos…')).toBeTruthy();
    await waitFor(() => expect(card('p1')).toBeTruthy());
  });

  it('muestra la semana de cada barbero aprobado, sus ausencias y avisa lo que queda fuera del horario del local', async () => {
    render(<SchedulePage />);
    await waitFor(() => expect(card('p1')).toBeTruthy());
    expect(barberSchedules).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenCalledTimes(1);

    expect(day('p1', 1).textContent).toContain('09:00–13:00');
    expect(within(day('p1', 1)).getByText('fuera del horario del local')).toBeTruthy();
    expect(day('p1', 2).textContent).toContain('No atiende');
    expect(day('p1', 3).textContent).toContain('10:00–14:00, 15:00–19:00');
    expect(day('p1', 3).textContent).not.toContain('fuera del horario');
    expect(within(day('p1', 7)).getByText('el local está cerrado ese día')).toBeTruthy();
    expect(card('p1').textContent).toContain('martes, 3 de noviembre, todo el día · Médico');

    expect(within(card('p1')).getByRole('link', { name: 'Editar el horario de Ana Tijeras' }).getAttribute('href')).toBe('/wstyle/admin/barberos/?ficha=p1');
    expect(card('p2').textContent).toContain('Todavía no marcó sus horas');
    expect(card('p2').textContent).toContain('Sin ausencias.');
  });
});
