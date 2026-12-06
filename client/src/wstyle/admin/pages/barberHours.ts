import type { TimeOff } from '../../pro/api';
import { localDate, localTime, longDay } from '../../agenda/util';
import type { BarberRule, Range } from '../api';

// Ayudas puras de la sección "Horario de los barberos" (página Horario).
const toMin = (t: string) => (t === '24:00' ? 1440 : Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)));

// ¿Alguna franja del barbero queda (en parte) fuera del horario del local ese día?
export function outsideShop(rules: BarberRule[], shop: Range[]): boolean {
  const merged: [number, number][] = [];
  for (const [o, c] of shop.map((r) => [toMin(r.opens), toMin(r.closes)] as [number, number]).sort((x, y) => x[0] - y[0])) {
    const last = merged.at(-1);
    if (last && o <= last[1]) last[1] = Math.max(last[1], c);
    else merged.push([o, c]);
  }
  return rules.some((r) => {
    const s = toMin(r.start);
    const e = toMin(r.end);
    return !merged.some(([o, c]) => o <= s && e <= c);
  });
}

export const rangesLabel = (rules: BarberRule[]) => rules.map((r) => `${r.start}–${r.end}`).join(', ');

// "lunes 2 de noviembre, todo el día" · "lunes 2 de noviembre, 10:00–12:00" · "lunes 2 … 18:00 → martes 3 … 10:00".
export function timeOffLabel(off: TimeOff): string {
  const s = localTime(off.startsAt);
  const e = localTime(off.endsAt);
  const from = localDate(off.startsAt);
  if (s === '00:00' && e === '00:00') {
    const to = localDate(Date.parse(off.endsAt) - 60_000);
    return to === from ? `${longDay(from)}, todo el día` : `${longDay(from)} al ${longDay(to)}`;
  }
  const to = localDate(off.endsAt);
  if (to === from) return `${longDay(from)}, ${s}–${e}`;
  return `${longDay(from)} ${s} → ${longDay(to)} ${e}`;
}
