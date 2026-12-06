import { useEffect, useRef, type ReactNode } from 'react';
import { SECTIONS, type AdminSection } from '../util';
import { UndoHost } from '../../pro/components/UndoHost';

// Marco del panel del super admin: marca, secciones (en escritorio/tablet en varias filas; en el teléfono una fila
// deslizable con la sección activa centrada) y salir.
// /wstyle/admin/ no se enlaza desde la landing y lleva noindex (AC-12).
export default function AdminShell({ section, children, nav = true, unread = 0, depositsDue = 0, userLabel, onLogout }: {
  section: AdminSection | 'entrar';
  children: ReactNode;
  nav?: boolean;
  unread?: number;
  // SPEC-56: señas por revisar (contador junto a "Pagos").
  depositsDue?: number;
  userLabel?: string;
  onLogout?: () => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  // En el teléfono la fila se desliza: centrar la sección activa para que no quede fuera de la vista. Solo mueve el
  // scroll horizontal de la lista (scrollIntoView también movería la página).
  useEffect(() => {
    const ul = listRef.current;
    const li = ul?.querySelector<HTMLElement>('a[aria-current="page"]')?.parentElement;
    if (!ul || !li || ul.scrollWidth <= ul.clientWidth) return;
    ul.scrollLeft = li.offsetLeft - (ul.clientWidth - li.offsetWidth) / 2;
  }, [section, nav]);
  return (
    <div className="ag adm">
      <a className="ag-skip" href="#ag-main">Saltar al contenido</a>
      <div className="adm-top">
      <header className="ag-header adm-header">
        <a className="ag-brand" href="/wstyle/admin/">WS STYLE <span className="pro-brand-tag">ADMIN</span></a>
        {onLogout && (
          <div className="adm-user">
            {userLabel && <span className="adm-user__name">{userLabel}</span>}
            <button type="button" className="ag-link" onClick={onLogout}>Salir</button>
          </div>
        )}
      </header>
      {nav && (
        <nav className="adm-nav" aria-label="Secciones del panel">
          <ul ref={listRef}>
            {SECTIONS.filter((s) => !s.hidden).map((s) => (
              <li key={s.key}>
                <a href={s.path} aria-current={section === s.key || (s.key === 'inicio' && section === 'avisos') ? 'page' : undefined}>
                  {s.label}
                  {s.key === 'pagos' && depositsDue > 0 && <span className="adm-nav__n" data-nav-deposits="" aria-label={`${depositsDue} señas por revisar`}>{depositsDue > 9 ? '9+' : depositsDue}</span>}
                  {s.key === 'inicio' && unread > 0 && <span className="adm-nav__n" aria-label={`${unread} avisos sin leer`}>{unread > 9 ? '9+' : unread}</span>}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      </div>
      <main id="ag-main" className="ag-main adm-main">{children}</main>
      <footer className="ag-footer"><a href="/wstyle/">← Ver la landing de WS Style</a></footer>
      <UndoHost />
    </div>
  );
}
