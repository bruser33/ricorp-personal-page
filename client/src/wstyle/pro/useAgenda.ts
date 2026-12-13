import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../agenda/api';
import { pro, type AgendaRange, type ProAppointment, type ProMe } from './api';

const REFRESH_MS = 30_000;

// Hoy y Agenda reciben también las citas creadas en otro dispositivo. Una lectura antigua
// no debe deshacer una acción del barbero ni mostrar la semana anterior bajo una fecha nueva.
export function useAgendaRange(from: string | null, to: string | null, me: ProMe | null) {
  const professionalId = me?.professional.id;
  const [range, setRange] = useState<AgendaRange | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unread, setUnread] = useState(me?.unread ?? 0);
  const [tick, setTick] = useState(0);
  const revision = useRef(0);

  useEffect(() => {
    let alive = true;
    let loading = false;
    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      const version = revision.current;
      try {
        const r = await pro.agenda(from ?? '', to ?? from ?? '');
        if (!alive || version !== revision.current) return;
        if (professionalId && r.professional.id !== professionalId) {
          throw new ApiError(403, 'session_changed', 'Cambió tu cuenta. Vuelve a abrir el panel.');
        }
        setRange(r);
        if (r.unread !== undefined) setUnread(r.unread);
        setError(null);
      } catch (e) {
        if (!alive || version !== revision.current) return;
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          setRange(null);
          setUnread(0);
        }
        setError(e instanceof ApiError && e.status ? e.message : 'No pudimos cargar tu agenda.');
      } finally {
        loading = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [from, to, professionalId, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const onUnreadChange = useCallback((n: number) => {
    setUnread(n);
    reload();
  }, [reload]);
  const replace = useCallback((a: ProAppointment) => {
    revision.current++;
    setRange((d) => {
      if (!d) return d;
      const days = d.days.map((day) => ({ ...day, appointments: day.appointments.map((x) => (x.id === a.id ? a : x)) }));
      return { ...d, days };
    });
  }, []);
  const data = from && (range?.days[0]?.date !== from || range?.days.at(-1)?.date !== to) ? null : range;
  return { data, error, reload, replace, unread, onUnreadChange };
}
