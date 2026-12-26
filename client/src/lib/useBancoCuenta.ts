import { useCallback, useEffect, useState } from 'react';
import { bancoApi, type BancoMe } from './bancoApi';

/* Estado de la cuenta del Banco (SPEC-75), compartido por el overview y el post. El acceso lo decide el
   server (RN-02): acá solo se guarda lo que respondió /api/banco/me. */
export type Cuenta =
  | { fase: 'cargando' }
  | { fase: 'visitante'; price: number }
  | { fase: 'cuenta'; me: BancoMe; email: string | null };

export const PRECIO_DEFAULT = 17_990;
const VUELTA_INTENTOS = 10;

export const esAdmin = (c: Cuenta) => c.fase === 'cuenta' && c.me.isAdmin === true;
/* El admin cuenta como acceso completo (el server también lo deja pasar en /private). */
export const esActiva = (c: Cuenta) => c.fase === 'cuenta' && (c.me.subscription.status === 'active' || c.me.isAdmin === true);

/** Estado de la cuenta del banco. Al volver del pago (?suscripcion=vuelta) consulta de nuevo cada 3 s:
    el webhook puede tardar y nunca se confía en el redirect (RN-04). */
export function useBancoCuenta() {
  const [cuenta, setCuenta] = useState<Cuenta>({ fase: 'cargando' });
  const vuelta = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('suscripcion') === 'vuelta';

  const leer = useCallback(async (): Promise<Cuenta> => {
    try {
      const me = await bancoApi.me();
      const email = await bancoApi.user().then((r) => r.user.email).catch(() => null);
      return { fase: 'cuenta', me, email };
    } catch {
      const price = await bancoApi.config().then((c) => c.price).catch(() => PRECIO_DEFAULT);
      return { fase: 'visitante', price };
    }
  }, []);

  useEffect(() => {
    let vivo = true;
    let intentos = 0;
    let timer = 0;
    const tick = async () => {
      const c = await leer();
      if (!vivo) return;
      setCuenta(c);
      if (vuelta && c.fase === 'cuenta' && !esActiva(c) && ++intentos < VUELTA_INTENTOS) timer = window.setTimeout(tick, 3000);
    };
    void tick();
    return () => {
      vivo = false;
      window.clearTimeout(timer);
    };
  }, [leer, vuelta]);

  const recargar = useCallback(async () => setCuenta(await leer()), [leer]);
  const salir = useCallback(async () => {
    await bancoApi.logout().catch(() => {});
    setCuenta(await leer());
  }, [leer]);

  return { cuenta, vuelta, recargar, salir };
}

