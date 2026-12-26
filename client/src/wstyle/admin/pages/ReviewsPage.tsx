import { useMemo, useState, type FormEvent } from 'react';
import { ApiError } from '../../agenda/api';
import { Notice } from '../../agenda/components/ui';
import { dayMonthTime } from '../../agenda/util';
import { reviewDate, starsLabel, starsText } from '../../reviews';
import { admin, type AdminReview, type AdminReviewList } from '../api';
import { Loaded, Pill } from '../components/common';
import { useLoad } from '../hooks';
import { matchesReview, type ReviewFilters } from './reviewFilter';

const TABS: [ReviewFilters['status'], string][] = [['', 'Todas'], ['visible', 'Visibles'], ['hidden', 'Ocultas']];
const RATINGS: [string, string][] = [['', 'Todas las estrellas'], ['5', '5 estrellas'], ['4', '4 estrellas'], ['3', '3 estrellas'], ['2', '2 estrellas'], ['1', '1 estrella']];
// Se piden todas de una vez (tope del servidor); la paginación de 20 es solo visual.
const REVIEWS_FETCH_LIMIT = 500;
const PAGE_SIZE = 20;

// Reseñas (SPEC-52 RN-09): se publican solas; acá el super admin las revisa y oculta las inapropiadas (motivo opcional,
// solo interno) o las vuelve a mostrar. Cada acción queda en la auditoría. No hay borrado definitivo.
// La lista se pide UNA vez sin filtros; pestañas, estrellas, búsqueda, conteos y páginas se resuelven en el navegador
// (la API en Render free tarda). Tras ocultar/mostrar se actualiza la fila al tiro y se recarga en segundo plano.
export default function ReviewsPage() {
  const params = new URLSearchParams(location.search);
  const [status, setStatus] = useState<ReviewFilters['status']>('');
  const [rating, setRating] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState<number | null>(null);
  const [hiding, setHiding] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const focus = params.get('id');
  const list = useLoad(() => admin.reviews({ limit: REVIEWS_FETCH_LIMIT }), 'all');
  const all = list.data?.items;
  // Si el servidor tiene más que el tope, los conteos locales no alcanzan: se usan los del servidor.
  const complete = !!list.data && list.data.total <= list.data.items.length;

  const counts = useMemo(() => {
    if (!list.data) return { visible: 0, hidden: 0 };
    if (!complete) return list.data.counts;
    const c = { visible: 0, hidden: 0 };
    for (const r of list.data.items) c[r.status] += 1;
    return c;
  }, [list.data, complete]);
  const filtered = useMemo(() => (all ?? []).filter((r) => matchesReview(r, { status, rating, q })), [all, status, rating, q]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  // Sin página elegida y con ?id= (link del correo), se abre en la página donde está esa reseña.
  const focusIdx = focus ? filtered.findIndex((r) => r.id === focus) : -1;
  const current = Math.min(pages, page ?? (focusIdx >= 0 ? Math.floor(focusIdx / PAGE_SIZE) + 1 : 1));
  const shown = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const refreshing = list.loading && !!list.data;
  const filtering = !!(q.trim() || rating || status);

  function patch(id: string, change: (r: AdminReview) => AdminReview) {
    list.setData((d: AdminReviewList | null) => (d ? { ...d, items: d.items.map((r) => (r.id === id ? change(r) : r)) } : d));
  }

  async function act(r: AdminReview, action: 'hide' | 'show', reason = '') {
    setBusy(r.id);
    setMsg(null);
    try {
      if (action === 'hide') await admin.hideReview(r.id, reason);
      else await admin.showReview(r.id);
      setHiding(null);
      patch(r.id, (x) => (action === 'hide'
        ? { ...x, status: 'hidden', hidden: { at: new Date().toISOString(), by: 'admin', reason } }
        : { ...x, status: 'visible', hidden: null }));
      setMsg({ tone: 'ok', text: action === 'hide' ? `Ocultaste la reseña de ${r.author}: ya no se ve en el inicio.` : `La reseña de ${r.author} vuelve a verse en el inicio.` });
      void list.reload();
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof ApiError ? e.message : 'No se pudo guardar. Inténtalo de nuevo.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <h1 className="ag-h1">Reseñas</h1>
      <p className="adm-lead">Se publican al instante en el inicio. Si una no corresponde, ocúltala: deja de verse y de contar en el promedio.</p>
      <div className="adm-toolbar">
        <div className="adm-tabs" role="tablist" aria-label="Estado">
          {TABS.map(([k, l]) => (
            <button key={k || 'all'} type="button" role="tab" aria-selected={status === k} className={`ag-chip${status === k ? ' is-selected' : ''}`} onClick={() => { setStatus(k); setPage(1); }}>
              {l}{k && list.data ? ` (${counts[k]})` : ''}
            </button>
          ))}
        </div>
        <div className="ag-field adm-search">
          <label htmlFor="adm-rv-stars" className="ag-sr">Estrellas</label>
          <select id="adm-rv-stars" value={rating} onChange={(e) => { setRating(e.target.value); setPage(1); }}>
            {RATINGS.map(([k, l]) => <option key={k || 'all'} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="ag-field adm-search">
          <label htmlFor="adm-rv-q" className="ag-sr">Buscar reseña</label>
          <input id="adm-rv-q" type="search" placeholder="Buscar por cliente o texto" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
      </div>
      {refreshing && <p className="ag-muted" role="status" aria-live="polite">Actualizando…</p>}
      {list.data && !complete && <p className="ag-muted">Se muestran las {list.data.items.length} reseñas más recientes de {list.data.total}.</p>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Loaded state={list} label="Cargando reseñas…">
        {() => shown.length === 0 ? (
          <div className="pro-empty"><p>{filtering ? 'No hay reseñas con esos filtros.' : 'Aún no hay reseñas. Llegan cuando un cliente atendido la deja desde su cuenta.'}</p></div>
        ) : (
          <>
            <ul className="adm-reviews" data-list="reviews">
              {shown.map((r) => (
                <li key={r.id} className={`adm-review${r.status === 'hidden' ? ' is-hidden' : ''}${focus === r.id ? ' is-focus' : ''}`} data-review={r.id}>
                  <div className="adm-review__head">
                    <span className="adm-review__stars" aria-label={starsLabel(r.rating)}><span aria-hidden="true">{starsText(r.rating)}</span></span>
                    {r.status === 'hidden' ? <Pill tone="off">Oculta</Pill> : <Pill tone="ok">Visible</Pill>}
                  </div>
                  <p className="adm-review__text">“{r.comment}”</p>
                  <p className="adm-review__meta">
                    <strong>{r.author}</strong>{r.customer.name && r.customer.name !== r.author ? ` (${r.customer.name}${r.customer.email ? ` · ${r.customer.email}` : ''})` : ''} · {r.service}{r.professional ? ` con ${r.professional}` : ''} · {reviewDate(r.createdAt)}
                  </p>
                  {r.hidden && (
                    <p className="adm-review__hidden">
                      {r.hidden.by === 'account_deleted' ? 'Oculta porque el cliente eliminó su cuenta' : `Oculta${r.hidden.at ? ` el ${dayMonthTime(r.hidden.at)}` : ''}${r.hidden.reason ? ` · Motivo: ${r.hidden.reason}` : ''}`}
                    </p>
                  )}
                  {hiding === r.id ? (
                    <HideForm busy={busy === r.id} onCancel={() => setHiding(null)} onSubmit={(reason) => act(r, 'hide', reason)} />
                  ) : (
                    <div className="ag-actions ag-actions--wrap">
                      {r.status === 'visible' && <button type="button" className="btn btn--ghost" disabled={busy === r.id} onClick={() => { setMsg(null); setHiding(r.id); }}>Ocultar</button>}
                      {r.status === 'hidden' && r.hidden?.by !== 'account_deleted' && <button type="button" className="btn btn--ghost" disabled={busy === r.id} onClick={() => act(r, 'show')}>Mostrar</button>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {pages > 1 && (
              <nav className="adm-pager" aria-label="Páginas">
                <button type="button" className="btn btn--ghost" disabled={current <= 1} onClick={() => setPage(current - 1)}>Anterior</button>
                <span>Página {current} de {pages}</span>
                <button type="button" className="btn btn--ghost" disabled={current >= pages} onClick={() => setPage(current + 1)}>Siguiente</button>
              </nav>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

// Ocultar: el motivo es opcional y solo lo ve el panel (nunca el cliente ni la landing).
function HideForm({ busy, onSubmit, onCancel }: { busy: boolean; onSubmit: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); onSubmit(reason.trim()); };
  return (
    <form className="adm-reason" onSubmit={submit}>
      <div className="ag-field">
        <label htmlFor="adm-rv-reason">Motivo (opcional, solo interno)</label>
        <textarea id="adm-rv-reason" rows={2} maxLength={200} value={reason} placeholder="Ej.: lenguaje ofensivo" onChange={(e) => setReason(e.target.value)} autoFocus />
      </div>
      <div className="ag-actions ag-actions--wrap">
        <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? 'Ocultando…' : 'Ocultar reseña'}</button>
        <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={busy}>Cancelar</button>
      </div>
    </form>
  );
}
