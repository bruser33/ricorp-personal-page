import { useCallback, useEffect, useState } from 'react';
import { useLang } from '../i18n';
import { ApiError, bancoApi, type AdminSubscriber } from '../lib/bancoApi';
import { RUTAS, alNavegar } from '../lib/rutas';
import { Footline } from './Footline';
import './Banco.css';

/* Admin mínimo del Banco (SPEC-75 AC-08): suscriptores con correo, GitHub, estado y desde cuándo,
   con «Dar acceso» / «Quitar acceso». La autorización la hace el server (superadmin); acá solo se
   muestra el 401/403 con un mensaje. */
const fecha = (s: string | null) => (s ? new Date(s).toLocaleDateString('es-CL') : '—');

export function BancoAdmin() {
  const { lang } = useLang();
  const esp = lang === 'esp';
  const [subs, setSubs] = useState<AdminSubscriber[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  /* Lee la lista y deja el resultado en el estado (siempre de forma asíncrona, después del fetch). */
  const cargar = useCallback(
    () =>
      bancoApi.adminList().then(
        (r) => {
          setSubs(r.subscribers);
          setError(null);
        },
        (e: unknown) => {
          setSubs(null);
          if (e instanceof ApiError && e.status === 401) setError(esp ? 'Inicia sesión con la cuenta de administrador.' : 'Log in with the admin account.');
          else if (e instanceof ApiError && e.status === 403) setError(esp ? 'Esta cuenta no es de administrador.' : 'This account is not an admin.');
          else setError(esp ? 'No pude cargar los suscriptores.' : "Couldn't load subscribers.");
        }
      ),
    [esp]
  );

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const accion = async (id: string, dar: boolean) => {
    setOcupado(id);
    try {
      if (dar) await bancoApi.adminGrant(id);
      else await bancoApi.adminRevoke(id);
      await cargar();
    } finally {
      setOcupado(null);
    }
  };

  const ESTADO: Record<string, string> = esp
    ? { active: 'Activo', pending: 'Pendiente', inactive: 'Suspendido', none: '—' }
    : { active: 'Active', pending: 'Pending', inactive: 'Suspended', none: '—' };

  return (
    <section id="banco-admin" className="bk-page">
      <div className="container bk-page__inner">
        <header className="bk-hero">
          <p className="bk-kicker">ricorp.cl · admin</p>
          <h1 className="bk-hero__title">
            <span className="gradient-text">{esp ? 'Suscriptores del banco' : 'Bank subscribers'}</span>
          </h1>
        </header>
        {error && (
          <p className="bk-error" role="alert">
            {error}{' '}
            <a href={RUTAS.bancoIngresar} onClick={alNavegar('bancoIngresar')}>
              {esp ? 'Iniciar sesión' : 'Log in'}
            </a>
          </p>
        )}
        {subs && subs.length === 0 && <p className="bk-muted">{esp ? 'Aún no hay suscriptores.' : 'No subscribers yet.'}</p>}
        {subs && subs.length > 0 && (
          <div className="bk-table-wrap">
            <table className="bk-table">
              <thead>
                <tr>
                  <th>{esp ? 'Correo' : 'Email'}</th>
                  <th>GitHub</th>
                  <th>{esp ? 'Estado' : 'Status'}</th>
                  <th>{esp ? 'Desde' : 'Since'}</th>
                  <th>{esp ? 'Acceso a repos' : 'Repo access'}</th>
                  <th>
                    <span className="sr-only">{esp ? 'Acciones' : 'Actions'}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {subs.map((s) => (
                  <tr key={s.id}>
                    <td>{s.email ?? '—'}</td>
                    <td>{s.githubUsername ? `@${s.githubUsername}` : '—'}</td>
                    <td>
                      <span className={`bk-pill bk-pill--${s.status}`}>{ESTADO[s.status] ?? s.status}</span>
                      {s.source === 'admin' && <small className="bk-muted"> {esp ? '(a mano)' : '(manual)'}</small>}
                    </td>
                    <td>{fecha(s.status === 'active' ? s.activeSince : s.createdAt)}</td>
                    <td>
                      {s.github.state}
                      {s.github.error && <small className="bk-muted"> · {s.github.error}</small>}
                    </td>
                    <td className="bk-table__actions">
                      {s.status === 'active' ? (
                        <button type="button" className="bk-btn bk-btn--ghost" disabled={ocupado === s.id} onClick={() => accion(s.id, false)}>
                          {esp ? 'Quitar acceso' : 'Revoke access'}
                        </button>
                      ) : (
                        <button type="button" className="bk-btn bk-btn--primary" disabled={ocupado === s.id} onClick={() => accion(s.id, true)}>
                          {esp ? 'Dar acceso' : 'Grant access'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Footline />
    </section>
  );
}
