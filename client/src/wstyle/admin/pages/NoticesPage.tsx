import { useState } from 'react';
import { admin, type AdminNotification } from '../api';
import { Loaded, NoteList } from '../components/common';
import { useLoad } from '../hooks';

const PAGE = 50;

// Todos los avisos del super admin ("Ver más" desde Inicio). Carga de a 50, del más nuevo al más antiguo.
export default function NoticesPage({ onUnread }: { onUnread: (n: number) => void }) {
  const first = useLoad(() => admin.notifications({ limit: PAGE }), 'notices');
  const [older, setOlder] = useState<AdminNotification[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadMore(items: AdminNotification[]) {
    setBusy(true);
    setError(null);
    try {
      const page = await admin.notifications({ limit: PAGE, before: items[items.length - 1].createdAt });
      setOlder((o) => [...o, ...page.items]);
      setHasMoreOlder(page.hasMore);
    } catch {
      setError('No pudimos cargar más avisos. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function markAll() {
    setBusy(true);
    try {
      await admin.markRead();
      setOlder((o) => o.map((x) => ({ ...x, read: true })));
      await first.reload();
      onUnread(0);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="adm-back"><a className="ag-link" href="/wstyle/admin/">← Volver al inicio</a></p>
      <h1 className="ag-h1">Avisos</h1>
      <Loaded state={first} label="Cargando avisos…">
        {(n) => {
          const items = [...n.items, ...older];
          const more = hasMoreOlder ?? n.hasMore;
          return (
            <section className="adm-section" aria-label="Todos los avisos">
              <div className="adm-section__head">
                <p className="ag-muted">{n.total === 1 ? '1 aviso' : `${n.total} avisos`}{n.unread ? ` · ${n.unread} sin leer` : ''}</p>
                {!!n.unread && <button type="button" className="ag-link" disabled={busy} onClick={markAll}>Marcar todo como leído</button>}
              </div>
              {items.length === 0 ? <p className="ag-muted">Sin avisos por ahora.</p> : <NoteList items={items} />}
              {error && <p className="ag-notice ag-notice--error" role="alert">{error}</p>}
              {more && items.length > 0 && (
                <p className="adm-notes__more">
                  <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => loadMore(items)}>{busy ? 'Cargando…' : 'Cargar más'}</button>
                </p>
              )}
            </section>
          );
        }}
      </Loaded>
    </>
  );
}
