import { useCallback, useEffect, useState } from 'react';
import { ApiError, auth, type User } from './api';

export type SessionStatus = 'loading' | 'ready' | 'offline';

export interface SessionSnapshot { status: 'ready' | 'offline'; user: User | null; facebook: boolean; google: boolean }

/* SPEC-72 AC-11: lee la sesión esperando a que despierte la agenda (hasta 90 s). 401 = sin sesión, no es un error. */
export async function readSession(onWaking?: () => void): Promise<SessionSnapshot> {
  try {
    const [me, cfg] = await Promise.all([
      auth.me(onWaking).catch((e) => { if (e instanceof ApiError && e.status === 401) return null; throw e; }),
      auth.config(onWaking).catch(() => ({ facebook: false, google: false })),
    ]);
    return { status: 'ready', user: me, facebook: Boolean(cfg.facebook), google: Boolean(cfg.google) };
  } catch {
    return { status: 'offline', user: null, facebook: false, google: false };
  }
}

// Sesión del cliente (cookie httpOnly; el front solo pregunta /api/auth/me). `waking` = la agenda está despertando.
export function useSession() {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [facebook, setFacebook] = useState(false);
  const [google, setGoogle] = useState(false);
  const [waking, setWaking] = useState(false);
  const refresh = useCallback(async () => {
    // [Reintentar] tras "La agenda no responde": vuelve a "Cargando…" mientras espera (puede tardar).
    setStatus((s) => (s === 'offline' ? 'loading' : s));
    const snap = await readSession(() => setWaking(true));
    setWaking(false);
    if (snap.status === 'ready') {
      setUser(snap.user);
      setFacebook(snap.facebook);
      setGoogle(snap.google);
    }
    setStatus(snap.status);
    return snap.user;
  }, []);
  useEffect(() => {
    let alive = true;
    // La primera lectura va en un microtask para no hacer setState sincrónico dentro del efecto.
    Promise.resolve().then(() => { if (alive) refresh(); });
    return () => { alive = false; };
  }, [refresh]);
  const logout = useCallback(async () => {
    await auth.logout().catch(() => {});
    setUser(null);
  }, []);
  return { user, setUser, status, waking, facebook, google, refresh, logout };
}

/* Lee y limpia de la URL los parámetros con que vuelve el inicio con Facebook (?fb=…) o con Google (?gg=…, SPEC-38),
   junto con &t=…&email=…. `provider` dice de cuál volvió. */
export function takeFacebookParams(): { fb: string; provider: 'facebook' | 'google'; t: string | null; email: string | null; name?: string | null } | null {
  const url = new URL(location.href);
  const gg = url.searchParams.get('gg');
  const fb = url.searchParams.get('fb');
  if (!fb && !gg) return null;
  // name: lo manda el registro de barbero cuando Facebook no entregó el correo (SPEC-33 CB-13).
  const out = { fb: (gg ?? fb)!, provider: (gg ? 'google' : 'facebook') as 'facebook' | 'google', t: url.searchParams.get('t'), email: url.searchParams.get('email'), name: url.searchParams.get('name') };
  for (const k of ['fb', 'gg', 't', 'email', 'name']) url.searchParams.delete(k);
  history.replaceState(history.state, '', url.pathname + (url.search ? url.search : '') + url.hash);
  return out;
}
