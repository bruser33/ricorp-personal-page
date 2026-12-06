// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdminNotification } from './api';
import { sectionFromPath, SECTIONS } from './util';

// Avisos del panel: Inicio muestra los 12 más recientes y "Ver más" lleva a /wstyle/admin/avisos/, que los
// muestra todos (de a 50, con "Cargar más" mientras queden).
const note = (i: number): AdminNotification => ({
  id: `n${i}`, kind: 'barber_new', title: `Aviso ${i}`, body: '', appointmentId: null, professionalId: null,
  createdAt: new Date(Date.parse('2026-12-01T12:00:00Z') - i * 60000).toISOString(), read: i > 2,
});
const ALL = Array.from({ length: 60 }, (_, i) => note(i));

const notifications = vi.fn(async ({ limit = 50, before }: { limit?: number; before?: string } = {}) => {
  const rest = before ? ALL.filter((n) => n.createdAt < before) : ALL;
  return { unread: 3, total: ALL.length, hasMore: rest.length > limit, items: rest.slice(0, limit) };
});
vi.mock('./api', () => ({
  admin: {
    notifications: (p?: { limit?: number; before?: string }) => notifications(p),
    markRead: vi.fn(async () => ({ ok: true })),
    overview: vi.fn(async () => ({ today: '2026-12-06', alerts: [], unread: 3, cards: { pendingBarbers: 0, today: 0, pendingConfirm: 0, refundsPending: 0, reviewsLast7d: 0, monthRevenueCLP: 0 } })),
  },
}));

afterEach(() => { cleanup(); notifications.mockClear(); });

describe('avisos del panel', () => {
  it('Inicio: 12 avisos y "Ver más" con el total, hacia /wstyle/admin/avisos/', async () => {
    const { default: HomePage } = await import('./pages/HomePage');
    render(<HomePage onUnread={() => {}} />);
    await screen.findByText('Aviso 0');
    expect(screen.getByText('Aviso 11')).toBeTruthy();
    expect(screen.queryByText('Aviso 12')).toBeNull();
    const more = screen.getByRole('link', { name: /Ver más/ });
    expect(more.getAttribute('href')).toBe('/wstyle/admin/avisos/');
    expect(more.textContent).toContain('60');
  });

  it('/wstyle/admin/avisos/: los muestra todos con "Cargar más"', async () => {
    const { default: NoticesPage } = await import('./pages/NoticesPage');
    render(<NoticesPage onUnread={() => {}} />);
    await screen.findByText('Aviso 49');
    expect(screen.queryByText('Aviso 50')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Cargar más/ }));
    await screen.findByText('Aviso 59');
    expect(notifications).toHaveBeenLastCalledWith({ limit: 50, before: note(49).createdAt });
    await waitFor(() => expect(screen.queryByRole('button', { name: /Cargar más/ })).toBeNull());
    expect(screen.getAllByRole('listitem').length).toBe(60);
  });

  it('la ruta existe pero no ocupa lugar en el menú', () => {
    expect(sectionFromPath('/wstyle/admin/avisos/')).toBe('avisos');
    expect(SECTIONS.find((s) => s.key === 'avisos')?.hidden).toBe(true);
  });
});
