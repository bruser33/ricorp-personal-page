// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdminReview, AdminReviewList } from '../api';

// Bug prod: cada pestaña, estrella o búsqueda de Reseñas volvía a pedir la lista a la API (lenta en Render free)
// y vaciaba la pantalla. Ahora se pide una sola vez y todo se filtra en el navegador.
const review = (id: string, author: string, rating: number, status: AdminReview['status'], extra: Partial<AdminReview> = {}): AdminReview => ({
  id, rating, author, status, comment: `Comentario de ${author}`, service: 'Corte', professional: 'Joe', createdAt: '2026-11-20T15:00:00.000Z', appointmentId: `ap-${id}`,
  customer: { name: author, email: `${id}@correo.cl` },
  hidden: status === 'hidden' ? { at: '2026-11-21T15:00:00.000Z', by: 'admin', reason: 'Spam' } : null,
  ...extra,
});
let items: AdminReview[];
const reply = (list: AdminReview[]): AdminReviewList => ({
  page: 1, pages: 1, total: list.length, items: list,
  counts: { visible: list.filter((r) => r.status === 'visible').length, hidden: list.filter((r) => r.status === 'hidden').length },
});
let resolveReload: (v: AdminReviewList) => void;
const reviews = vi.fn<(q: object) => Promise<AdminReviewList>>(async () => reply(items));
const hideReview = vi.fn<(id: string, reason: string) => Promise<{ ok: boolean; status: string }>>(async () => {
  // La siguiente carga queda pendiente para observar la recarga en segundo plano.
  reviews.mockImplementationOnce(() => new Promise((r) => { resolveReload = r; }));
  return { ok: true, status: 'hidden' };
});
vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>();
  return { ...real, admin: { ...real.admin, reviews: (q: object) => reviews(q), hideReview: (id: string, reason = '') => hideReview(id, reason) } };
});
const { default: ReviewsPage } = await import('./ReviewsPage');
const { matchesReview } = await import('./reviewFilter');

const ids = () => [...document.querySelectorAll<HTMLElement>('[data-list="reviews"] [data-review]')].map((li) => li.dataset.review);
const tab = (label: RegExp) => screen.getByRole('tab', { name: label });

beforeEach(() => {
  items = [
    review('a', 'Ana Rojas', 5, 'visible', { comment: 'Excelente degradado' }),
    review('b', 'Beto Soto', 4, 'visible'),
    review('c', 'Carla Díaz', 1, 'hidden'),
    review('d', 'José Pérez', 5, 'visible', { professional: 'Mati' }),
  ];
  reviews.mockClear(); hideReview.mockClear();
  history.replaceState(null, '', '/wstyle/admin/resenas/');
});
afterEach(cleanup);

describe('Reseñas · filtros instantáneos', () => {
  it('pide la lista una vez y pestañas, estrellas y búsqueda no vuelven a llamar a la API', async () => {
    const user = userEvent.setup();
    render(<ReviewsPage />);
    expect(screen.getByText('Cargando reseñas…')).toBeTruthy();
    await waitFor(() => expect(ids()).toEqual(['a', 'b', 'c', 'd']));
    expect(reviews).toHaveBeenCalledTimes(1);
    expect(reviews).toHaveBeenCalledWith({ limit: 500 });
    expect(tab(/Visibles \(3\)/)).toBeTruthy();
    expect(tab(/Ocultas \(1\)/)).toBeTruthy();

    await user.click(tab(/Ocultas/));
    expect(ids()).toEqual(['c']);
    await user.click(tab(/Visibles/));
    expect(ids()).toEqual(['a', 'b', 'd']);
    await user.selectOptions(screen.getByLabelText('Estrellas'), '5');
    expect(ids()).toEqual(['a', 'd']);
    await user.type(screen.getByPlaceholderText('Buscar por cliente o texto'), 'jose');
    expect(ids()).toEqual(['d']);
    await user.clear(screen.getByPlaceholderText('Buscar por cliente o texto'));
    await user.type(screen.getByPlaceholderText('Buscar por cliente o texto'), 'nadie');
    expect(screen.getByText('No hay reseñas con esos filtros.')).toBeTruthy();
    await user.clear(screen.getByPlaceholderText('Buscar por cliente o texto'));
    await user.selectOptions(screen.getByLabelText('Estrellas'), '');
    await user.click(tab(/Todas/));
    expect(ids()).toEqual(['a', 'b', 'c', 'd']);
    expect(reviews).toHaveBeenCalledTimes(1);
  });

  it('pagina en el navegador de a 20 y abre en la página de la reseña del link (?id=)', async () => {
    const user = userEvent.setup();
    items = Array.from({ length: 25 }, (_, i) => review(`r${i}`, `Cliente ${i}`, 5, 'visible'));
    history.replaceState(null, '', '/wstyle/admin/resenas/?id=r22');
    render(<ReviewsPage />);
    await waitFor(() => expect(ids()).toHaveLength(5));
    expect(ids()).toContain('r22');
    expect(screen.getByText('Página 2 de 2')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(ids()).toHaveLength(20);
    expect(reviews).toHaveBeenCalledTimes(1);
  });

  it('tras ocultar, la fila cambia al tiro y recarga en segundo plano sin vaciar la lista ("Actualizando…")', async () => {
    const user = userEvent.setup();
    render(<ReviewsPage />);
    await waitFor(() => expect(ids()).toHaveLength(4));
    const row = document.querySelector<HTMLElement>('[data-review="a"]')!;
    await user.click(within(row).getByRole('button', { name: 'Ocultar' }));
    await user.type(screen.getByLabelText(/Motivo/), 'Ofensiva');
    await user.click(screen.getByRole('button', { name: 'Ocultar reseña' }));
    expect(hideReview).toHaveBeenCalledWith('a', 'Ofensiva');
    await waitFor(() => expect(reviews).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Actualizando…')).toBeTruthy();
    expect(ids()).toHaveLength(4);
    expect(within(document.querySelector<HTMLElement>('[data-review="a"]')!).getByText('Oculta')).toBeTruthy();
    expect(tab(/Ocultas \(2\)/)).toBeTruthy();
    await act(async () => { resolveReload(reply(items.map((r) => (r.id === 'a' ? { ...r, status: 'hidden' as const, hidden: { at: null, by: 'admin' as const, reason: 'Ofensiva' } } : r)))); });
    expect(screen.queryByText('Actualizando…')).toBeNull();
    expect(tab(/Visibles \(2\)/)).toBeTruthy();
    expect(screen.getByText(/Motivo: Ofensiva/)).toBeTruthy();
  });

  it('el filtro local busca en autor, texto, servicio, barbero y cuenta del cliente, sin tildes', () => {
    const r = review('x', 'José Pérez', 4, 'visible', { comment: 'Gran Degradado', professional: 'Mati', customer: { name: 'José P.', email: 'jose@ws.cl' } });
    const f = (q: string, extra = {}) => matchesReview(r, { status: '', rating: '', q, ...extra });
    expect(f('perez')).toBe(true);
    expect(f('DEGRADADO')).toBe(true);
    expect(f('mati')).toBe(true);
    expect(f('jose@ws')).toBe(true);
    expect(f('corte')).toBe(true);
    expect(f('pedro')).toBe(false);
    expect(f('', { rating: '5' })).toBe(false);
    expect(f('', { status: 'hidden' })).toBe(false);
  });
});
