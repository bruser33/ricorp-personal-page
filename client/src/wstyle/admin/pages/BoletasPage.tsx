import { useId, useState, type FormEvent } from 'react';
import { ApiError } from '../../agenda/api';
import { Notice } from '../../agenda/components/ui';
import { dayMonthTime, localDate } from '../../agenda/util';
import {
  boletaCopyAll, boletaDate, boletaFields, boletas, boletasDue, docTitle, issueBody, parseBoleta, undoable, type BoletaCounts, type BoletaFilter, type TaxRecordRow,
} from '../../payments';
import { Loaded, Pill } from '../components/common';
import { useLoad } from '../hooks';

// SPEC-70 RN-16/RN-17: "Boletas por emitir" (pestaña de Pagos, /wstyle/admin/pagos/?vista=boletas). La super admin
// copia los datos a la app del SII, emite la boleta y marca [Boleta emitida] con el folio (opcional). Lo mismo para
// las notas de crédito de los reembolsos. El estado de la boleta nunca cambia la cita ni el pago (RN-18).
export default function BoletasPage({ onCounts }: { onCounts?: (c: BoletaCounts) => void } = {}) {
  const [filter, setFilter] = useState<BoletaFilter>('por_emitir');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  // "Ahora" para [Deshacer] (mismo día): se toma al abrir; el server revalida igual (409).
  const [now] = useState(() => Date.now());
  const list = useLoad(async () => {
    const r = await boletas.list({ status: filter });
    onCounts?.(r.counts);
    return r;
  }, filter);

  async function issued(row: TaxRecordRow, body: { folio?: string; issuedAt?: string }) {
    setMsg(null);
    try {
      const r = await boletas.markIssued(row.id, body);
      const what = row.docType === 61 ? 'Nota de crédito' : 'Boleta';
      setMsg({ tone: 'ok', text: `${what} marcada como emitida${r.item.folio ? ` (folio ${r.item.folio})` : ''}.${r.warning === 'folio_repetido' ? ' Ojo: ese folio ya está en otra boleta de este mes.' : ''}` });
    } catch (e) {
      // CB-14: doble clic u otra pestaña → 409; se recarga para ver el estado real.
      setMsg({ tone: 'error', text: e instanceof ApiError ? (e.status === 409 ? 'Esta boleta ya estaba marcada como emitida.' : e.message) : 'No pudimos guardar' });
    }
    await list.reload();
  }
  async function undo(row: TaxRecordRow) {
    setMsg(null);
    try {
      await boletas.undo(row.id);
      setMsg({ tone: 'ok', text: 'Listo: volvió a "por emitir".' });
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof ApiError ? (e.status === 409 ? 'Solo se puede deshacer el mismo día de la emisión.' : e.message) : 'No pudimos deshacer' });
    }
    await list.reload();
  }

  const c = list.data?.counts;
  return (
    <div className="bol" data-view="boletas">
      <p className="ag-muted bol-lead">Cobros que necesitan boleta manual en el SII (transferencias, seña, cobros en el local y gift cards). Copia los datos, emite la boleta en la app o el portal del SII y márcala aquí.</p>
      <div className="adm-tabs adm-tabs--sub" role="tablist" aria-label="Boletas">
        {([['por_emitir', `Por emitir${c ? ` (${boletasDue(c)})` : ''}`], ['emitida', `Emitidas${c ? ` (${c.emitida})` : ''}`], ['all', 'Todas']] as [BoletaFilter, string][]).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={filter === k} className={`ag-chip${filter === k ? ' is-selected' : ''}`} onClick={() => setFilter(k)} data-boletas-filter={k}>{l}</button>
        ))}
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Loaded state={list} label="Cargando boletas…">{(d) => <BoletasView items={d.items} now={now} onIssued={issued} onUndo={undo} />}</Loaded>
    </div>
  );
}

export function BoletasView({ items, now, onIssued, onUndo }: {
  items: TaxRecordRow[]; now: number;
  onIssued: (r: TaxRecordRow, body: { folio?: string; issuedAt?: string }) => Promise<void> | void;
  onUndo: (r: TaxRecordRow) => Promise<void> | void;
}) {
  if (items.length === 0) return <div className="pro-empty"><p>No hay boletas por emitir. Todo al día.</p></div>;
  return <ul className="bol-list">{items.map((r) => <BoletaCard key={r.id} r={r} now={now} onIssued={onIssued} onUndo={onUndo} />)}</ul>;
}

const STATUS: Record<TaxRecordRow['status'], [string, 'ok' | 'wait' | 'warn' | 'off']> = {
  por_emitir: ['Por emitir', 'warn'], emitida: ['Emitida', 'ok'], respaldado: ['Voucher (vale como boleta)', 'ok'], no_corresponde: ['No corresponde', 'off'],
};

function BoletaCard({ r, now, onIssued, onUndo }: { r: TaxRecordRow; now: number; onIssued: (r: TaxRecordRow, body: { folio?: string; issuedAt?: string }) => Promise<void> | void; onUndo: (r: TaxRecordRow) => Promise<void> | void }) {
  const [form, setForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const nc = r.docType === 61;
  const [label, tone] = STATUS[r.status];
  async function run(fn: () => Promise<void> | void) {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  }
  return (
    <li className="bol-card" data-boleta={r.id} data-doc={r.docType} data-status={r.status}>
      <div className="bol-card__head">
        <p className="bol-card__t"><strong>{nc && r.status === 'por_emitir' ? 'Nota de crédito por emitir' : docTitle(r)}</strong> <span className="ag-muted">· {boletaDate(r.chargedAt)}</span></p>
        <Pill tone={tone}>{label}{r.folio ? ` · Folio ${r.folio}` : ''}</Pill>
      </div>
      <dl className="bol-fields">
        {boletaFields(r).map((f) => (
          <div key={f.key} className="bol-field" data-field={f.key}>
            <dt>{f.label}</dt>
            <dd><span className={f.key === 'total' || f.key === 'net' || f.key === 'iva' ? 'pay-num' : undefined}>{f.value}</span> <CopyBtn text={f.value} label={`Copiar ${f.label.toLowerCase()}`} id={f.key} /></dd>
          </div>
        ))}
      </dl>
      {r.status === 'emitida' && r.issuedAt && <p className="ag-muted bol-card__issued">Emitida el {dayMonthTime(r.issuedAt)}{r.folio ? ` · Folio ${r.folio}` : ' · sin folio registrado'}</p>}
      {form ? (
        <IssueForm nc={nc} busy={busy} onCancel={() => setForm(false)} onSubmit={(body) => run(async () => { await onIssued(r, body); setForm(false); })} />
      ) : (
        <div className="ag-actions ag-actions--wrap bol-card__actions">
          <CopyBtn text={boletaCopyAll(r)} label="Copiar todo" id="all" primary />
          {r.status === 'por_emitir' && <button type="button" className="btn btn--primary" disabled={busy} onClick={() => setForm(true)} data-issue="">{nc ? 'Nota de crédito emitida' : 'Boleta emitida'}</button>}
          {undoable(r, now) && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => run(() => onUndo(r))} data-undo="">Deshacer</button>}
        </div>
      )}
    </li>
  );
}

// [Boleta emitida]: N° de folio (opcional) y fecha de emisión (hoy por defecto).
function IssueForm({ nc, busy, onSubmit, onCancel }: { nc: boolean; busy: boolean; onSubmit: (b: { folio?: string; issuedAt?: string }) => void; onCancel: () => void }) {
  const [today] = useState(() => localDate(Date.now()));
  const [folio, setFolio] = useState('');
  const [date, setDate] = useState(today);
  const [err, setErr] = useState<string | null>(null);
  const uid = useId();
  function submit(e: FormEvent) {
    e.preventDefault();
    const f = folio.trim() ? parseBoleta(folio) : '';
    if (f === null) { setErr('Escribe solo el número de folio (p.ej. 1234) o déjalo vacío.'); return; }
    if (!date || date > today) { setErr('La fecha de emisión no puede ser futura.'); return; }
    onSubmit(issueBody({ folio: f || '', date, today }));
  }
  return (
    <form className="adm-inline bol-form" onSubmit={submit} noValidate>
      <div className="bol-form__grid">
        <div className={`ag-field${err && folio ? ' has-error' : ''}`}>
          <label htmlFor={`${uid}-folio`}>N° de folio (opcional)</label>
          <input id={`${uid}-folio`} inputMode="numeric" autoComplete="off" value={folio} onChange={(e) => { setFolio(e.target.value); setErr(null); }} autoFocus />
        </div>
        <div className="ag-field">
          <label htmlFor={`${uid}-date`}>Fecha de emisión</label>
          <input id={`${uid}-date`} type="date" max={today} value={date} onChange={(e) => { setDate(e.target.value); setErr(null); }} />
        </div>
      </div>
      {err && <p className="ag-field__error" role="alert">{err}</p>}
      <div className="ag-actions ag-actions--wrap">
        <button type="submit" className="btn btn--primary" disabled={busy} aria-busy={busy}>{busy ? 'Guardando…' : nc ? 'Marcar nota de crédito emitida' : 'Marcar boleta emitida'}</button>
        <button type="button" className="btn btn--ghost" onClick={onCancel}>Volver</button>
      </div>
    </form>
  );
}

function CopyBtn({ text, label, id, primary = false }: { text: string; label: string; id: string; primary?: boolean }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  }
  return (
    <button type="button" className={primary ? 'btn btn--ghost' : 'ag-link bol-copy'} onClick={copy} data-copy={id} aria-label={primary ? undefined : label}>
      {done ? 'Copiado' : primary ? label : 'Copiar'}
      <span className="ag-sr" role="status">{done ? 'Copiado' : ''}</span>
    </button>
  );
}
