import { useState } from 'react';
import { clp, longDay } from '../../agenda/util';
import { admin } from '../api';
import { Loaded, NoteList } from '../components/common';
import { useLoad } from '../hooks';

const HOME_NOTES = 12;

// Inicio del panel (flujo principal, paso 2): tarjetas con lo urgente, alertas fijas (CB-03) y avisos (RN-10).
export default function HomePage({ onUnread }: { onUnread: (n: number) => void }) {
  const ov = useLoad(() => admin.overview(), 'overview');
  const notes = useLoad(() => admin.notifications({ limit: HOME_NOTES }), 'notes');
  const [marking, setMarking] = useState(false);

  async function markAll() {
    setMarking(true);
    try {
      await admin.markRead();
      await notes.reload();
      onUnread(0);
    } finally {
      setMarking(false);
    }
  }

  return (
    <>
      <h1 className="ag-h1">Panel</h1>
      <Loaded state={ov} label="Cargando el panel…">
        {(o) => (
          <>
            <p className="adm-lead">Hoy es {longDay(o.today)}.</p>
            {o.alerts.map((a) => (
              <div key={a.professionalId} className="ag-notice ag-notice--error adm-alert" role="alert">
                <strong>{a.message}.</strong> <a href={`/wstyle/admin/barberos/?ficha=${a.professionalId}`}>Resolver citas</a>
              </div>
            ))}
            <ul className="adm-cards" aria-label="Resumen">
              <li><a className="adm-card" href="/wstyle/admin/barberos/" data-card="pending-barbers"><span className="adm-card__n">{o.cards.pendingBarbers}</span><span className="adm-card__l">Barberos por aprobar</span></a></li>
              <li><a className="adm-card" href="/wstyle/admin/citas/?rango=hoy" data-card="today"><span className="adm-card__n">{o.cards.today}</span><span className="adm-card__l">Citas de hoy</span></a></li>
              <li><a className="adm-card" href="/wstyle/admin/citas/?estado=pendiente" data-card="pending-confirm"><span className="adm-card__n">{o.cards.pendingConfirm}</span><span className="adm-card__l">Pendientes de confirmar</span></a></li>
              {/* SPEC-56: "3 señas por revisar". */}
              {(o.cards.depositsToReview ?? 0) > 0 && <li><a className="adm-card pay-card--warn" href="/wstyle/admin/pagos/?vista=senas" data-card="deposits"><span className="adm-card__n">{o.cards.depositsToReview}</span><span className="adm-card__l">{o.cards.depositsToReview === 1 ? 'Seña por revisar' : 'Señas por revisar'}</span></a></li>}
              {(o.cards.depositsToRefund ?? 0) > 0 && <li><a className="adm-card" href="/wstyle/admin/pagos/?vista=senas" data-card="deposits-refund"><span className="adm-card__n">{o.cards.depositsToRefund}</span><span className="adm-card__l">Señas por devolver</span></a></li>}
              <li><a className="adm-card" href="/wstyle/admin/citas/?pago=reembolso_pendiente" data-card="refunds"><span className="adm-card__n">{o.cards.refundsPending}</span><span className="adm-card__l">Reembolsos pendientes</span></a></li>
              <li><a className="adm-card" href="/wstyle/admin/resenas/" data-card="reviews"><span className="adm-card__n">{o.cards.reviewsLast7d ?? 0}</span><span className="adm-card__l">Reseñas nuevas (7 días)</span></a></li>
              <li><a className="adm-card adm-card--wide" href="/wstyle/admin/estadisticas/" data-card="revenue"><span className="adm-card__n">{clp.format(o.cards.monthRevenueCLP)}</span><span className="adm-card__l">Ingresos del mes</span></a></li>
            </ul>
          </>
        )}
      </Loaded>
      <section className="adm-section" aria-labelledby="adm-notes">
        <div className="adm-section__head">
          <h2 className="ag-h3" id="adm-notes">Avisos</h2>
          {!!notes.data?.unread && <button type="button" className="ag-link" disabled={marking} onClick={markAll}>Marcar todo como leído</button>}
        </div>
        <Loaded state={notes} label="Cargando avisos…">
          {(n) => n.items.length === 0 ? <p className="ag-muted">Sin avisos por ahora.</p> : (
            <>
              <NoteList items={n.items.slice(0, HOME_NOTES)} />
              {(n.hasMore || n.total > HOME_NOTES) && <p className="adm-notes__more"><a className="btn btn--ghost" href="/wstyle/admin/avisos/">Ver más ({n.total})</a></p>}
            </>
          )}
        </Loaded>
      </section>
    </>
  );
}
