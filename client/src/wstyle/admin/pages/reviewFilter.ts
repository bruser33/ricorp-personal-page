import type { AdminReview } from '../api';

export interface ReviewFilters { status: '' | 'visible' | 'hidden'; rating: string; q: string }

// Sin tildes ni mayúsculas: "jose" encuentra "José".
const fold = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Filtro local de reseñas, con los mismos campos que buscaba el servidor: autor, texto, servicio, barbero y el
// nombre o correo de la cuenta del cliente.
export function matchesReview(r: AdminReview, f: ReviewFilters) {
  if (f.status && r.status !== f.status) return false;
  if (f.rating && r.rating !== Number(f.rating)) return false;
  const needle = fold(f.q.trim());
  if (!needle) return true;
  return [r.author, r.comment, r.service, r.professional, r.customer.name, r.customer.email].some((v) => fold(v).includes(needle));
}
