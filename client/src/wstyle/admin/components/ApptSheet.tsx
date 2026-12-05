import PriceBreakdown from '../../agenda/components/PriceBreakdown';
import { useEffect, useState } from 'react';
import { ApiError } from '../../agenda/api';
import { CollectFields } from '../../agenda/components/CollectFields';
import { useCollect } from '../../agenda/useCollect';
import { amountToCollect, depositTag, restLine } from '../../agenda/deposit';
import { Notice, StatusPill } from '../../agenda/components/ui';
import { ReferenceSummary } from '../../agenda/components/StylePhotos';
import { clp, dayMonthTime, localDate, localTime, prettyPhone } from '../../agenda/util';
import Sheet from '../../pro/components/Sheet';
import { admin, type AdminAppointment, type RefundBankAccount } from '../api';
import { needsRefundAccount, paymentLabel, refundAccountProblem } from '../util';
import { providerName, REFUND_IN_PROGRESS_TEXT } from '../../payments';
import { ReasonForm } from './common';
import { scheduleNoShow, usePendingNoShow } from '../../pro/undo';

type Mode = null | 'cancel' | 'reject' | 'propose' | 'reassign' | 'finish' | 'collect' | 'revert' | { refund: string | null };

const BY: Record<string, string> = { client: 'Cliente', barber: 'Barbero', admin: 'WS Style', system: 'Sistema' };
const LOCAL_LABEL: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' };

// Ficha de una cita para el super admin (RN-03): todo lo que hay que saber + las acciones que permite la máquina de
// estados de SPEC-32 (el server las revalida). Reasignar ofrece solo barberos aprobados, que hacen el servicio y están
// libres a esa hora (CB-04).
export default function ApptSheet({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: (a: AdminAppointment) => void }) {
  const [appt, setAppt] = useState<AdminAppointment | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [options, setOptions] = useState<{ id: string; name: string }[] | null>(null);
  const [target, setTarget] = useState('');
  const [when, setWhen] = useState('');
  const [collected, setCollected] = useState(true);
  // SPEC-70 CB-06: cuenta del cliente para reembolsar un pago con Botón BancoEstado (solo en memoria, no se guarda).
  const [account, setAccount] = useState<RefundBankAccount>({ holderId: '', institutionId: '', accountType: '', accountNumber: '' });
  const [accountErr, setAccountErr] = useState<string | null>(null);
  const [refundCode, setRefundCode] = useState<string | null>(null);
  const col = useCollect();
  const [minWhen] = useState(() => `${localDate(Date.now())}T${localTime(Date.now())}`);
  const pending = usePendingNoShow()?.id === id;

  useEffect(() => {
    let alive = true;
    admin.appointment(id).then((a) => { if (alive) setAppt(a); }, (e) => { if (alive) setErr(e instanceof ApiError ? e.message : 'No pudimos cargar la cita'); });
    return () => { alive = false; };
  }, [id]);

  // Devuelve si la acción salió bien (el error ya queda en pantalla).
  async function run(fn: () => Promise<AdminAppointment>): Promise<boolean> {
    setBusy(true);
    setErr(null);
    try {
      const a = await fn();
      setAppt(a);
      setMode(null);
      onChanged(a);
      return true;
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Algo salió mal');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function openReassign() {
    setMode('reassign');
    setOptions(null);
    setTarget('');
    try {
      const r = await admin.reassignOptions(id);
      setOptions(r.options);
      setTarget(r.options[0]?.id ?? '');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'No pudimos cargar los barberos libres');
      setOptions([]);
    }
  }

  if (!appt) return <Sheet title="Cita" onClose={onClose}>{err ? <Notice tone="error">{err}</Notice> : <p className="ag-loading" role="status"><span className="ag-spinner" aria-hidden="true" />Cargando…</p>}</Sheet>;
  const has = (a: string) => appt.actions.includes(a as never);
  const pay = appt.payment ?? { method: 'local', status: 'pendiente' };

  return (
    <Sheet title="Cita" onClose={onClose} wide>
      <div className="adm-appt" data-appt={appt.id}>
        <p className="adm-appt__status"><StatusPill status={appt.status} label={appt.statusLabel} /> <span className="ag-muted">{appt.source === 'admin' ? 'Agendada por WS Style' : appt.source === 'pro_invite' ? 'Invitación del barbero' : appt.source === 'pro_direct' ? 'Confirmada por el barbero' : 'Reserva web'}</span></p>
        {depositTag(appt.deposit, appt.status) && <p className="pro-card__deposit" data-deposit-tag="">{depositTag(appt.deposit, appt.status)} {appt.deposit?.status === 'en_revision' && <a href="/wstyle/admin/pagos/?vista=senas">Revisar</a>}</p>}
        <dl className="adm-dl">
          <dt>Cuándo</dt><dd>{appt.when}</dd>
          <dt>Servicio</dt><dd>{appt.service.name} · {appt.service.durationMin} min</dd>
          <dt>Barbero</dt><dd>{appt.professional.name}</dd>
          <dt>Cliente</dt>
          <dd>
            {appt.customer.name}
            {appt.customer.phone && <> · <a href={`tel:${appt.customer.phone}`}>{prettyPhone(appt.customer.phone)}</a></>}
            {appt.customer.email && <> · <a href={`mailto:${appt.customer.email}`}>{appt.customer.email}</a></>}
            {(appt.noShows ?? 0) > 0 && <span className="pro-card__noshows" data-noshows={appt.noShows}>Inasistencias anteriores: {appt.noShows}</span>}
          </dd>
          <dt>Lugar</dt><dd>{appt.location.kind === 'home' ? `A domicilio: ${appt.location.address ?? ''}${appt.location.distanceKm != null ? ` (${appt.location.distanceKm} km)` : ''}` : 'En el local'}</dd>
          {/* SPEC-38: el admin ve las dos partes de la tarifa de servicio por separado. */}
          <dt>Total</dt>
          <dd>
            <dl className="ag-breakdown adm-breakdown" data-breakdown="admin"><PriceBreakdown pricing={appt.pricing} serviceName={appt.service.name} split provider={pay.method === 'online' ? pay.provider ?? 'mercadopago' : null} /></dl>
            {appt.pricing.feesIncluded && <span className="ag-muted">Parte del barbero: {clp.format(appt.pricing.barberCLP ?? appt.pricing.priceCLP + appt.pricing.surchargeCLP)}</span>}
            {!!appt.pricing.internalFeeCLP && <span className="ag-muted">Comisión interna (no cobrada al cliente): {clp.format(appt.pricing.internalFeeCLP)}</span>}
          </dd>
          <dt>Pago</dt>
          <dd data-payment={pay.status}>
            {pay.method === 'local' ? 'En el local' : `En línea · ${providerName(pay.provider)}`} · {paymentLabel(pay)}
            {pay.localMethod && <span className="ag-muted"> · {LOCAL_LABEL[pay.localMethod] ?? pay.localMethod}</span>}
            {pay.provider === 'fintoc'
              ? (pay.operationId || pay.mpPaymentId) && <span className="ag-muted" data-operation-id=""> · operación {pay.operationId || pay.mpPaymentId}</span>
              : pay.mpPaymentId && <span className="ag-muted"> · pago {pay.mpPaymentId}</span>}
            {pay.boletaFolio && <span className="ag-muted" data-boleta-folio=""> · Boleta N° {pay.boletaFolio}</span>}
            {pay.status === 'reembolso_en_curso' && pay.provider === 'fintoc' && <span className="adm-refund-note" role="status" data-refund-progress=""> · {REFUND_IN_PROGRESS_TEXT}</span>}
            {pay.backing && <span className="ag-muted" data-backing={pay.backing.kind}> · {pay.backing.label}</span>}
            {pay.refundError && <span className="adm-refund-err" role="alert"> · Último intento de reembolso falló: {pay.refundError}</span>}
          </dd>
          {!!pay.duplicates?.length && <>
            <dt>Pagos duplicados</dt>
            <dd>
              <ul className="adm-dups">
                {pay.duplicates.map((d) => (
                  <li key={d.mpPaymentId}>
                    Pago {d.mpPaymentId} · {clp.format(d.amountCLP)} · {paymentLabel({ method: 'online', status: d.status })}
                    {d.refundError && <span className="adm-refund-err" role="alert"> · {d.refundError}</span>}
                    {d.status === 'reembolso_pendiente' && mode === null && <> <button type="button" className="ag-link" disabled={busy} onClick={() => setMode({ refund: d.mpPaymentId })}>Reembolsar</button></>}
                  </li>
                ))}
              </ul>
            </dd>
          </>}
          {appt.note && <><dt>Nota</dt><dd>{appt.note}</dd></>}
          {appt.proposal && <><dt>Propuesta</dt><dd>{appt.proposal.when}</dd></>}
        </dl>
        {/* SPEC-59: referencia del cliente y moderación (solo el super admin quita la foto del cliente). */}
        <ReferenceSummary reference={appt.reference} title="Referencia del cliente" staff />
        {appt.reference?.clientPhoto && mode === null && (
          confirmRemove ? (
            <div className="ag-confirm" role="group" aria-label="Quitar foto del cliente">
              <p>¿Quitar la foto que subió el cliente? Se borra y la cita mostrará "Foto quitada por el local".</p>
              <div className="ag-actions">
                <button type="button" className="btn btn--ghost" onClick={() => setConfirmRemove(false)}>Volver</button>
                <button type="button" className="btn btn--primary" disabled={busy} onClick={() => run(async () => { await admin.removeClientPhoto(id); setConfirmRemove(false); return admin.appointment(id); })}>Quitar foto</button>
              </div>
            </div>
          ) : <p><button type="button" className="ag-link" onClick={() => setConfirmRemove(true)} data-remove-photo="">Quitar foto del cliente</button></p>
        )}

        {err && <Notice tone="error">{err}</Notice>}

        {mode === null && pending && <p className="ag-muted" role="status">Marcando que {appt.customer.name} no vino… puedes deshacerlo en el aviso de abajo.</p>}
        {mode === null && !pending && (
          <div className="ag-actions ag-actions--wrap adm-appt__actions">
            {has('confirm') && <button type="button" className="btn btn--primary" disabled={busy} onClick={() => run(() => admin.act(id, 'confirm'))}>Confirmar</button>}
            {appt.canReassign && <button type="button" className="btn btn--ghost" disabled={busy} onClick={openReassign}>Reasignar barbero</button>}
            {has('propose') && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => { setMode('propose'); setWhen(''); }}>Proponer cambio</button>}
            {has('start') && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => run(() => admin.act(id, 'start'))}>Iniciar</button>}
            {has('finish') && <button type="button" className="btn btn--primary" disabled={busy} onClick={() => setMode('finish')}>Terminar</button>}
            {/* SPEC-55: un toque + [Deshacer] 8 s; la petición sale después. */}
            {has('no_show') && <button type="button" className="btn btn--ghost" disabled={busy || pending} data-noshow-btn="" onClick={() => {
              setErr(null);
              scheduleNoShow<AdminAppointment>({ id, name: appt.customer.name, path: `/api/admin/appointments/${encodeURIComponent(id)}/no-show`,
                onDone: (a) => { setAppt(a); onChanged(a); }, onError: (m) => setErr(m) });
            }}>{pending ? 'Marcando que no vino…' : 'El cliente no vino'}</button>}
            {appt.canRevertNoShow && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setMode('revert')}>Sí vino (corregir)</button>}
            {appt.canCollect && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setMode('collect')}>Marcar cobrado en el local</button>}
            {appt.canRefund && <button type="button" className="btn btn--primary" disabled={busy} onClick={() => setMode({ refund: null })}>{pay.refundError ? 'Reintentar reembolso' : 'Reembolsar'} {clp.format(appt.pricing.dueCLP ?? appt.pricing.totalCLP)}</button>}
            {has('reject') && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setMode('reject')}>Rechazar</button>}
            {has('cancel') && <button type="button" className="btn btn--danger" disabled={busy} onClick={() => setMode('cancel')}>Cancelar cita</button>}
          </div>
        )}

        {mode === 'revert' && (
          <ReasonForm label='Motivo de la corrección (queda en la auditoría)' cta='Sí vino: dejarla terminada' busy={busy} onCancel={() => setMode(null)}
            placeholder='Ej: llegó 20 minutos tarde y se atendió' onSubmit={(reason) => run(() => admin.revertNoShow(id, reason))} />
        )}

        {(mode === 'cancel' || mode === 'reject') && (
          <ReasonForm label={mode === 'cancel' ? 'Motivo de la cancelación (se le envía al cliente)' : 'Motivo del rechazo (se le envía al cliente)'} cta={mode === 'cancel' ? 'Cancelar la cita' : 'Rechazar la cita'}
            danger busy={busy} onCancel={() => setMode(null)}
            onSubmit={(reason) => run(() => admin.act(id, mode, { reason }))} />
        )}

        {typeof mode === 'object' && mode !== null && (
          <div className="adm-inline" role="group" aria-label="Confirmar reembolso">
            {pay.provider === 'fintoc' && !mode.refund
              ? <p>Se pedirá a Fintoc la devolución del total pagado ({clp.format(appt.pricing.dueCLP ?? appt.pricing.totalCLP)}). Queda "Reembolso en curso" hasta que Fintoc lo confirme (si un receptor no tiene saldo, Fintoc lo reintenta hasta 5 días hábiles). El cliente recibe un correo. No se puede deshacer.</p>
              : <p>Se devolverá el total pagado ({clp.format(appt.pricing.dueCLP ?? appt.pricing.totalCLP)}) en {providerName(pay.provider)}{mode.refund ? ` del pago ${mode.refund}` : ''}. El cliente recibe un correo. No se puede deshacer.</p>}
            {needsRefundAccount(pay, refundCode, mode.refund) && <RefundAccountFields value={account} error={accountErr} institutions={pay.bankInstitutions ?? []} onChange={(a) => { setAccount(a); setAccountErr(null); }} />}
            <div className="ag-actions ag-actions--wrap">
              <button type="button" className="btn btn--danger" disabled={busy} aria-busy={busy} onClick={async () => {
                const withAccount = needsRefundAccount(pay, refundCode, mode.refund);
                if (withAccount) {
                  const problem = refundAccountProblem(account);
                  if (problem) { setAccountErr(problem); return; }
                }
                // CB-11: si el proveedor falla, se recarga la ficha para ver el error guardado y poder reintentar.
                const ok = await run(async () => {
                  try {
                    return await admin.refund(id, mode.refund ?? undefined, withAccount ? account : undefined);
                  } catch (e) {
                    // CB-06: si Fintoc pide la cuenta de destino (Botón BancoEstado), aparece el formulario.
                    setRefundCode(e instanceof ApiError ? e.code : null);
                    throw e;
                  }
                });
                // Con éxito, los datos bancarios del cliente no se quedan en el navegador; si falló, se conservan para reintentar.
                if (ok) setAccount({ holderId: '', institutionId: '', accountType: '', accountNumber: '' });
                admin.appointment(id).then(setAppt, () => {});
              }}>{busy ? 'Reembolsando…' : 'Sí, reembolsar'}</button>
              <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setMode(null)}>Volver</button>
            </div>
          </div>
        )}

        {mode === 'propose' && (
          <form className="adm-inline" onSubmit={(e) => { e.preventDefault(); if (when) run(() => admin.act(id, 'propose', { startsAt: new Date(when).toISOString() })); }}>
            <div className="ag-field">
              <label htmlFor="adm-when">Nueva hora (se le propone al cliente)</label>
              <input id="adm-when" type="datetime-local" step={900} value={when} onChange={(e) => setWhen(e.target.value)} required
                min={minWhen} />
            </div>
            <div className="ag-actions ag-actions--wrap">
              <button type="submit" className="btn btn--primary" disabled={busy || !when}>Enviar propuesta</button>
              <button type="button" className="btn btn--ghost" onClick={() => setMode(null)}>Volver</button>
            </div>
          </form>
        )}

        {mode === 'collect' && (
          <form className="adm-inline" onSubmit={(e) => {
            e.preventDefault();
            const c = col.check();
            if (c) run(() => admin.collect(id, { method: c.localMethod, boletaNumber: c.boletaNumber ?? undefined }));
          }}>
            <CollectFields method={col.method} onMethod={col.setMethod} boleta={col.boleta} onBoleta={col.setBoleta} error={col.error} rest={restLine(appt.deposit)} />
            <div className="ag-actions ag-actions--wrap">
              <button type="submit" className="btn btn--primary" disabled={busy}>Marcar cobrado {clp.format(amountToCollect(appt.pricing, appt.deposit))}</button>
              <button type="button" className="btn btn--ghost" onClick={() => setMode(null)}>Volver</button>
            </div>
          </form>
        )}

        {mode === 'finish' && (
          <form className="adm-inline" onSubmit={(e) => {
            e.preventDefault();
            if (pay.method !== 'local') { run(() => admin.act(id, 'finish', {})); return; }
            if (!collected) { run(() => admin.act(id, 'finish', { collected: false })); return; }
            const c = col.check();
            if (c) run(() => admin.act(id, 'finish', { collected: true, ...c }));
          }}>
            {pay.method === 'local' && (
              <label className="pro-check"><input type="checkbox" checked={collected} onChange={(e) => setCollected(e.target.checked)} /> <span>Se cobró en el local</span></label>
            )}
            {pay.method === 'local' && collected && <CollectFields method={col.method} onMethod={col.setMethod} boleta={col.boleta} onBoleta={col.setBoleta} error={col.error} rest={restLine(appt.deposit)} />}
            <div className="ag-actions ag-actions--wrap">
              <button type="submit" className="btn btn--primary" disabled={busy}>Terminar la cita</button>
              <button type="button" className="btn btn--ghost" onClick={() => setMode(null)}>Volver</button>
            </div>
          </form>
        )}

        {mode === 'reassign' && (
          <form className="adm-inline" onSubmit={(e) => { e.preventDefault(); if (target) run(() => admin.reassign(id, target)); }}>
            {options === null ? <p className="ag-loading" role="status"><span className="ag-spinner" aria-hidden="true" />Buscando barberos libres…</p>
              : options.length === 0 ? <Notice>No hay otro barbero aprobado que haga {appt.service.name} y esté libre el {dayMonthTime(appt.startsAt)}. Puedes proponer otra hora o cancelar.</Notice>
              : (
                <div className="ag-field">
                  <label htmlFor="adm-target">Reasignar a (libres a esa hora y que hacen {appt.service.name})</label>
                  <select id="adm-target" value={target} onChange={(e) => setTarget(e.target.value)}>
                    {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                  <p className="ag-field__hint">Se le avisa al cliente; la hora y el precio no cambian.</p>
                </div>
              )}
            <div className="ag-actions ag-actions--wrap">
              {!!options?.length && <button type="submit" className="btn btn--primary" disabled={busy || !target}>Reasignar</button>}
              <button type="button" className="btn btn--ghost" onClick={() => setMode(null)}>Volver</button>
            </div>
          </form>
        )}

        <details className="adm-history">
          <summary>Historial ({appt.history.length})</summary>
          <ol>
            {appt.history.map((h, i) => (
              <li key={i}><span className="ag-muted">{dayMonthTime(h.at)}</span> · {BY[h.by] ?? h.by}: {h.from ? `${h.from} → ` : ''}{h.to}{h.reason ? ` — ${h.reason}` : ''}</li>
            ))}
          </ol>
        </details>
      </div>
    </Sheet>
  );
}

// SPEC-70 CB-06: Fintoc pide la cuenta de destino para reembolsar un pago con Botón BancoEstado. Viaja solo en la
// petición del reembolso; ni el panel ni el server la guardan.
const ACCOUNT_TYPES: [RefundBankAccount['accountType'], string][] = [['checking_account', 'Cuenta corriente'], ['sight_account', 'Cuenta vista / CuentaRUT']];
// Los bancos (institution_id de Fintoc) los manda el server (payment.bankInstitutions), la misma lista con que valida.
export function RefundAccountFields({ value, error, institutions, onChange }: { value: RefundBankAccount; error: string | null; institutions: { id: string; name: string }[]; onChange: (a: RefundBankAccount) => void }) {
  const set = (k: keyof RefundBankAccount) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value } as RefundBankAccount);
  return (
    <fieldset className="adm-fieldset adm-refund-account" data-refund-account="">
      <legend>Cuenta del cliente para el reembolso (pago con Botón BancoEstado)</legend>
      <div className="adm-form__grid">
        <div className="ag-field"><label htmlFor="rf-rut">RUT del cliente</label><input id="rf-rut" autoComplete="off" value={value.holderId} onChange={set('holderId')} /></div>
        <div className="ag-field"><label htmlFor="rf-bank">Banco</label>
          <select id="rf-bank" value={value.institutionId} onChange={set('institutionId')}>
            <option value="">Elige…</option>
            {institutions.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <div className="ag-field"><label htmlFor="rf-type">Tipo de cuenta</label>
          <select id="rf-type" value={value.accountType} onChange={set('accountType')}>
            <option value="">Elige…</option>
            {ACCOUNT_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="ag-field"><label htmlFor="rf-number">N° de cuenta</label><input id="rf-number" inputMode="numeric" autoComplete="off" value={value.accountNumber} onChange={set('accountNumber')} /></div>
      </div>
      <p className="ag-field__hint">Estos datos se envían a Fintoc para este reembolso y no se guardan.</p>
      {error && <p className="ag-field__error" role="alert">{error}</p>}
    </fieldset>
  );
}
