import type { BarberRow } from '../api';

// Filtro local por nombre, correo o celular (mismo criterio que el servidor; el celular también se compara solo por dígitos,
// así "9 1234 5678" encuentra "+56912345678").
export function matchesBarber(b: BarberRow, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  if ([b.name, b.email, b.phone].some((v) => String(v || '').toLowerCase().includes(needle))) return true;
  const digits = needle.replace(/\D/g, '');
  return digits.length >= 3 && String(b.phone || '').replace(/\D/g, '').includes(digits);
}
