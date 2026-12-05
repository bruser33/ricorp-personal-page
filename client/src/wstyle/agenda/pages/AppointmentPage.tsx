import PriceBreakdown from '../components/PriceBreakdown';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { agenda, ApiError, type Action, type Appointment, type Slot } from '../api';
import type { AgendaCtx } from '../ctx';
import AuthPanel from '../components/AuthPanel';
import Calendar, { TimeChips } from '../components/Calendar';
import Shell from '../components/Shell';
import { Notice, Spinner, StatusPill, Unavailable } from '../components/ui';
import { ReferenceEditor, ReferenceSummary } from '../components/StylePhotos';
import { addDays, clp, localDate, localTime, longDay } from '../util';
import { boletaLine, paidWith, payTotalLabel, payView } from '../pay';
import { openingLabel, providerName } from '../../payments';
import { DepositBox } from '../components/DepositBox';
import { depositTag } from '../deposit';

const FINAL = ['terminada', 'cancelada', 'expirada', 'no_asistio'];

// /wstyle/cita/?id=<id>: estado de la cita y sus acciones válidas (RN-12, RN-13, RN-16). Requiere sesión del dueño
// (o del barbero asignado / super admin). Otro cliente o id inexistente: "No encontramos esta cita" (CB-12).
// SPEC-53: con ?t=<token> (link "Ver o cancelar mi cita" del WhatsApp) se ve y se cancela sin sesión; un token
// inválido o vencido lleva al login normal.
export default function AppointmentPage({ ctx }: { ctx: AgendaCtx }) {
  const { session, whatsapp, fbReturn } = ctx;
  const id = new URLSearchParams(location.search).get('id') ?? '';
  const inv = new URLSearchParams(location.search).get('inv');
  const token = new URLSearchParams(location.search).get('t');
  // SPEC-35: vuelta del checkout de Mercado Pago (?pago=approved|pending|failure) o checkout que no abrió (?pago=error).
  // SPEC-70: Fintoc vuelve a la misma página; el estado igual lo decide el server.
  const returning = new URLSearchParams(location.search).get('pago');
  const [appt, setAppt] = useState<Appointment | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'notfound' | 'error'>('loading');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [reason, setReason] = useState('');
  const [counter, setCounter] = useState(false);
  const [waited, setWaited] = useState(false);
  const [paying, setPaying] = useState(false);
  const [tick, setTick] = useState(0);

  const fetchAppt = useCallback(async () => {
    try {
      setAppt(await agenda.get(id, inv, token));
      setState('ready');
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) setState('notfound');
      else if (e instanceof ApiError && e.status === 401) session.setUser(null);
      else setState('error');
    }
  }, [id, inv, token, session]);

  const user = session.user;
  const asGuest = !user && Boolean(token);
  useEffect(() => {
    if (!user && !token) return;
    if (session.status === 'loading') return;
    const t = setTimeout(fetchAppt);
    return () => clearTimeout(t);
  }, [user, token, session.status, fetchAppt, tick]);

  // "Estamos confirmando tu pago…": se le pregunta al server (que consulta a Mercado Pago) cada 4 s. Tras 60 s sin
  // novedades se deja de esperar (un "en proceso" sigue mostrando su aviso: se resuelve por correo).
  const view = useMemo(() => (appt ? payView(appt, returning, waited) : 'none'), [appt, returning, waited]);
  useEffect(() => {
    if (view !== 'confirming') return;
    const poll = setInterval(() => setTick((n) => n + 1), 4000);
    const stop = setTimeout(() => setWaited(true), 60_000);
    return () => { clearInterval(poll); clearTimeout(stop); };
  }, [view]);

  async function payOnline() {
    setPaying(true);
    setMsg(null);
    try {
      const co = await agenda.checkout(id);
      location.assign(co.initPoint);
    } catch (e) {
      setPaying(false);
      setMsg({ tone: 'error', text: e instanceof ApiError && e.status ? e.message : `No pudimos abrir ${openTarget(appt?.payment.provider)}. Inténtalo de nuevo.` });
      if (e instanceof ApiError && e.status === 409) setTick((n) => n + 1);
    }
  }

  async function act(action: Action, body: Record<string, unknown> = {}, okText?: string | ((next: Appointment) => string | undefined)) {
    setBusy(true);
    setMsg(null);
    try {
      const next = await agenda.act(id, action, asGuest || appt?.guest ? { ...body, t: token } : body);
      setAppt(next);   // el estado cambia sin recargar (AC-16)
      setCounter(false);
      setConfirmCancel(false);
      const text = typeof okText === 'function' ? okText(next) : okText;
      if (text) setMsg({ tone: 'ok', text });
    } catch (e) {
      // CB-14: otra pestaña cambió la cita o la propuesta caducó → estado real + aviso.
      const text = e instanceof ApiError && e.status ? e.message : 'No pudimos conectar con la agenda. Inténtalo de nuevo.';
      setMsg({ tone: 'error', text });
      if (e instanceof ApiError && e.status === 409) await fetchAppt();
    } finally {
      setBusy(false);
    }
  }

  const here = `/wstyle/cita/?id=${encodeURIComponent(id)}${inv ? `&inv=${encodeURIComponent(inv)}` : ''}`;
  if (session.status === 'loading') return <Shell user={null} current="cita"><Spinner label="Cargando tu cita…" /></Shell>;
  if (session.status === 'offline') return <Shell user={null} current="cita"><Unavailable whatsapp={whatsapp} onRetry={() => session.refresh()} /></Shell>;
  if (!user && (!token || state === 'notfound')) {
    return (
      <Shell user={null} current="cita">
        <h1 className="ag-h1">Tu cita</h1>
        <div className="ag-card ag-narrow">
          <Notice>{token ? 'Este link ya no sirve (venció o está incompleto). Inicia sesión para ver tu cita.' : 'Inicia sesión para ver tu cita.'}</Notice>
          <AuthPanel facebook={session.facebook} returnTo={here} fbReturn={fbReturn} onAuthed={(u) => session.setUser(u)} />
        </div>
      </Shell>
    );
  }
  if (state === 'notfound' && user) {
    return (
      <Shell user={user} current="cita">
        <div className="ag-card ag-narrow" data-state="notfound">
          <h1 className="ag-h2">No encontramos esta cita</h1>
          <p>Puede que el link esté incompleto o que la cita sea de otra cuenta.</p>
          <div className="ag-actions ag-actions--wrap">
            <a className="btn btn--primary" href="/wstyle/cuenta/mis-citas/">Mis citas</a>
            {whatsapp && <a className="btn btn--ghost" href={whatsapp} target="_blank" rel="noopener">Escribir al local por WhatsApp</a>}
          </div>
        </div>
      </Shell>
    );
  }
  if (state === 'error') return <Shell user={user} current="cita"><Unavailable whatsapp={whatsapp} onRetry={fetchAppt} /></Shell>;
  if (!appt) return <Shell user={user} current="cita"><Spinner label="Cargando tu cita…" /></Shell>;

  const can = (a: Action) => appt.actions.includes(a);
  const isClient = appt.role === 'client';
  const open = !FINAL.includes(appt.status);
  return (
    <Shell user={user} current="cita">
      <article className="ag-card ag-appt" aria-labelledby="ag-appt-title">
        <p className="ag-appt__status"><StatusPill status={appt.status} label={appt.status === 'pendiente' ? `Esperando confirmación de ${appt.professional.name}` : appt.statusLabel} /></p>
        <h1 className="ag-h2" id="ag-appt-title">{appt.service.name} con {appt.professional.name}</h1>
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        {appt.guest && <p className="ag-muted" data-guest="">Abriste tu cita desde el link de WhatsApp: puedes verla y cancelarla. Para otras acciones, <a href={here}>inicia sesión</a>.</p>}
        {isClient && returning === 'error' && view === 'due' && !msg && <Notice tone="error">No pudimos abrir {openTarget(appt.payment.provider)}. Reintenta o elige pagar en el local.</Notice>}

        {isClient && view !== 'none' && (
          <PayBox appt={appt} view={view} busy={busy || paying} canPay={can('pay')} canLocal={can('pay_local')}
            onPay={payOnline} onLocal={() => act('pay_local', {}, (next) => (next.status === 'pendiente_sena' ? undefined : `Listo: pagas en el local. ${appt.professional.name} tiene que confirmar tu cita.`))} />
        )}

        {/* SPEC-56: "Deja tu seña" (cuenta regresiva, referencia, datos bancarios y comprobante). */}
        {isClient && appt.deposit && appt.deposit.status !== 'anulada' && (
          <DepositBox appt={appt} busy={busy} onChange={(a) => { setAppt(a); setMsg(null); }} onCancel={() => setConfirmCancel(true)} />
        )}
        {!isClient && depositTag(appt.deposit, appt.status) && <p className="ag-muted" data-deposit-tag="">{depositTag(appt.deposit, appt.status)}</p>}

        {appt.proposal && appt.status === 'propuesta_cambio' ? (
          <div className="ag-proposal" data-proposal="">
            <p>{appt.professional.name} quiere mover tu cita:</p>
            <p className="ag-proposal__swap"><span className="ag-proposal__before"><small>Antes</small><s>{appt.when}</s></span><span aria-hidden="true">»</span><span className="ag-sr">ahora</span><span className="ag-proposal__after"><small>Ahora</small>{appt.proposal.when}</span></p>
          </div>
        ) : (
          <p className="ag-appt__when">{appt.when}</p>
        )}

        <dl className="ag-breakdown">
          <div><dt>Dónde</dt><dd>{appt.location.kind === 'home' ? `A domicilio · ${appt.location.address}` : `En el local · ${appt.location.address}`}</dd></div>
          <PriceBreakdown pricing={appt.pricing} serviceName={appt.service.name} totalLabel={payTotalLabel(appt)} />
          {/* SPEC-37: el comprobante del pago (desde 2025 es obligatorio entregarlo al cliente). */}
          {appt.payment.backing && <div data-backing={appt.payment.backing.kind}><dt>Comprobante</dt><dd>{appt.payment.backing.label}</dd></div>}
          {/* SPEC-70 RN-19: N° de operación de Fintoc y, si ya se emitió, el folio de la boleta manual. */}
          {!appt.payment.backing && boletaLine(appt.payment) && <div data-boleta-folio={appt.payment.boletaFolio ?? ''}><dt>Comprobante</dt><dd>{boletaLine(appt.payment)}</dd></div>}
        </dl>
        {appt.note && <p className="ag-muted">Nota: {appt.note}</p>}
        {/* SPEC-59: estilo elegido y foto propia; el cliente la cambia o quita mientras la cita no termina (RN-09). */}
        <ReferenceSummary reference={appt.reference} />
        {isClient && appt.canChangeReference && (
          <ReferenceEditor apptId={appt.id} serviceId={appt.service.id} serviceName={appt.service.name} reference={appt.reference ?? null}
            onSaved={(reference) => setAppt({ ...appt, reference })} />
        )}

        {isClient && (
          <div className="ag-actions ag-actions--wrap">
            {can('accept') && <button type="button" className="btn btn--primary" disabled={busy} onClick={() => act('accept', {}, 'Listo: tu cita quedó en la nueva hora.')}>Aceptar</button>}
            {can('counter') && <button type="button" className="btn btn--ghost" disabled={busy} aria-expanded={counter} onClick={() => setCounter(!counter)}>Proponer otra hora</button>}
            {can('confirm') && <button type="button" className="btn btn--primary" disabled={busy} onClick={() => act('confirm', {}, 'Cita confirmada.')}>Confirmar</button>}
            {can('cancel') && !confirmCancel && appt.status !== 'pendiente_sena' && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setConfirmCancel(true)}>Cancelar cita</button>}
            {!can('cancel') && open && appt.status !== 'en_curso' && appt.whatsapp && (
              <a className="btn btn--ghost" href={appt.whatsapp} target="_blank" rel="noopener">Escríbenos por WhatsApp</a>
            )}
            {can('cancel') && appt.whatsapp && <a className="btn btn--ghost" href={appt.whatsapp} target="_blank" rel="noopener">Escribir al barbero</a>}
          </div>
        )}

        {confirmCancel && (
          <div className="ag-confirm" role="group" aria-label="Confirmar cancelación">
            <label htmlFor="ag-reason">Motivo (opcional)</label>
            <input id="ag-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
            <div className="ag-actions">
              <button type="button" className="btn btn--ghost" onClick={() => setConfirmCancel(false)}>No, volver</button>
              <button type="button" className="btn btn--primary" disabled={busy} onClick={() => act('cancel', { reason }, 'Cancelaste la cita. La hora quedó libre.')}>Sí, cancelar</button>
            </div>
          </div>
        )}

        {counter && <CounterPicker appt={appt} busy={busy} onPick={(s) => act('counter', { startsAt: s.startsAt }, `Propusiste ${longDay(localDate(s.startsAt))} a las ${s.label}. ${appt.professional.name} tiene que confirmarla.`)} />}

        <p className="ag-fine"><a href="/wstyle/cuenta/mis-citas/">← Mis citas</a></p>
      </article>
    </Shell>
  );
}

// SPEC-35: estado del pago en línea. Todo lo que dice sale del server (nunca del ?pago= de la URL).
function PayBox({ appt, view, busy, canPay, canLocal, onPay, onLocal }: {
  appt: Appointment; view: ReturnType<typeof payView>; busy: boolean; canPay: boolean; canLocal: boolean; onPay: () => void; onLocal: () => void;
}) {
  // SPEC-60: con gift card se paga solo el resto.
  const total = clp.format(appt.pricing.dueCLP ?? appt.pricing.totalCLP);
  const until = appt.payment.holdUntil ? localTime(appt.payment.holdUntil) : null;
  // SPEC-70: textos según el proveedor del pago (sin proveedor guardado = Mercado Pago, pagos anteriores).
  const provider = appt.payment.provider;
  const name = providerName(provider);
  const actions = (retry: boolean) => (canPay || canLocal) && (
    <div className="ag-actions ag-actions--wrap">
      {canPay && <button type="button" className="btn btn--primary" disabled={busy} onClick={onPay} data-pay-action="pay">{busy ? openingLabel(provider) : retry ? 'Reintentar pago' : `Ir a pagar ${total}`}</button>}
      {canLocal && <button type="button" className="btn btn--ghost" disabled={busy} onClick={onLocal} data-pay-action="local">{retry ? 'Pagar en el local' : 'Cambiar a pagar en el local'}</button>}
    </div>
  );
  if (view === 'confirming') {
    const inProcess = appt.payment.status === 'en_proceso';
    return (
      <section className="ag-pay-box" data-pay-view="confirming" aria-live="polite">
        <p className="ag-loading" role="status"><span className="ag-spinner" aria-hidden="true" />Estamos confirmando tu pago…</p>
        <p className="ag-muted">{inProcess
          ? `${name} está revisando tu pago. Te avisaremos por correo apenas se resuelva; la hora queda reservada${until ? ` hasta las ${until}` : ''}.`
          : 'Puede tardar unos segundos. No hace falta que pagues de nuevo.'}</p>
      </section>
    );
  }
  // SPEC-70: volvió de Fintoc por success_url y el server aún no confirma tras 60 s: no se ofrece pagar de nuevo.
  if (view === 'confirming_slow') {
    return (
      <section className="ag-pay-box" data-pay-view="confirming_slow" aria-live="polite">
        <p className="ag-loading" role="status">Estamos confirmando tu pago…</p>
        <p className="ag-muted">{name} está tardando más de lo normal en confirmarlo. No pagues de nuevo: te avisaremos por correo apenas se confirme{until ? `; la hora queda reservada hasta las ${until}` : ''}.</p>
      </section>
    );
  }
  if (view === 'due') {
    return (
      <section className="ag-pay-box" data-pay-view="due">
        <h2 className="ag-h3">Falta el pago</h2>
        <p>{until ? `Te guardamos la hora hasta las ${until}. Si no se completa el pago, la hora se libera.` : 'Completa el pago para reservar la hora.'}</p>
        {actions(false)}
      </section>
    );
  }
  if (view === 'failed') {
    return (
      <section className="ag-pay-box ag-pay-box--error" data-pay-view="failed" role="alert">
        <h2 className="ag-h3">El pago no se completó</h2>
        <p>No se hizo ningún cobro.{until ? ` Puedes reintentar o pagar en el local hasta las ${until}; después la hora se libera.` : ''}</p>
        {actions(true)}
      </section>
    );
  }
  if (view === 'paid') {
    return (
      <section className="ag-pay-box ag-pay-box--ok" data-pay-view="paid">
        <h2 className="ag-h3">Pago aprobado · Pagado en línea</h2>
        <p>{appt.status === 'pendiente' ? `Pagaste ${total}. Ahora falta que ${appt.professional.name} confirme tu cita; te avisamos por correo.` : `Pagaste ${total} con ${name}.`}</p>
        {provider === 'fintoc' && <p className="ag-muted" data-paid-with="fintoc">{paidWith(appt.payment)}{boletaLine(appt.payment) ? ` · ${boletaLine(appt.payment)}` : ''}</p>}
      </section>
    );
  }
  if (view === 'refund_pending') return <section className="ag-pay-box" data-pay-view="refund_pending"><h2 className="ag-h3">Te devolveremos {total}</h2><p>Como la cita no se hará, WS Style va a reembolsar tu pago completo en {name}. Te avisamos por correo.</p></section>;
  if (view === 'refund_in_progress') {
    return (
      <section className="ag-pay-box" data-pay-view="refund_in_progress">
        <h2 className="ag-h3">Reembolso en curso…</h2>
        <p>Pedimos la devolución de {total} a {name}. {provider === 'fintoc' ? 'Fintoc puede reintentarla hasta por 5 días hábiles. ' : ''}Te avisamos por correo apenas se complete.</p>
      </section>
    );
  }
  if (view === 'refunded') return <section className="ag-pay-box ag-pay-box--ok" data-pay-view="refunded"><h2 className="ag-h3">Te devolvimos {total}</h2><p>El reembolso se hizo en el mismo medio de pago. Según tu banco, puede tardar unos días en verse.</p></section>;
  if (view === 'chargeback') return <section className="ag-pay-box" data-pay-view="chargeback"><p>Este pago tiene un reclamo en curso en {name}. Escríbenos por WhatsApp si necesitas ayuda.</p></section>;
  if (view === 'expired') {
    return (
      <section className="ag-pay-box" data-pay-view="expired">
        <h2 className="ag-h3">Tu reserva no se completó</h2>
        <p>No recibimos el pago a tiempo y la hora se liberó. No se hizo ningún cobro.</p>
        <div className="ag-actions"><a className="btn btn--primary" href="/wstyle/reservar/">Reservar otra hora</a></div>
      </section>
    );
  }
  return null;
}

// A quién se intentó abrir (para el error): el proveedor si ya se conoce, si no un texto neutro.
const openTarget = (p?: string | null) => (p ? providerName(p) : 'el pago');

// "Proponer otra hora": el mismo calendario del paso 2, con días sin cupo deshabilitados (los bloques de esta misma
// cita no cuentan como ocupados).
function CounterPicker({ appt, busy, onPick }: { appt: Appointment; busy: boolean; onPick: (s: Slot) => void }) {
  const [today] = useState(() => localDate(Date.now()));
  const lastDay = addDays(today, 30);
  const [month, setMonth] = useState({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) });
  const [avail, setAvail] = useState<Map<string, Slot[]> | null>(null);
  const [day, setDay] = useState<string | undefined>();
  const [slot, setSlot] = useState<Slot | null>(null);
  useEffect(() => {
    let alive = true;
    const first = `${month.y}-${String(month.m).padStart(2, '0')}-01`;
    const last = addDays(`${month.m === 12 ? month.y + 1 : month.y}-${String((month.m % 12) + 1).padStart(2, '0')}-01`, -1);
    Promise.resolve().then(() => alive && setAvail(null));
    agenda.availability({ service: appt.service.id, professional: appt.professional.id, from: first < today ? today : first, to: last > lastDay ? lastDay : last, mode: appt.location.kind, appointment: appt.id })
      .then((r) => alive && setAvail(new Map(r.days.map((d) => [d.date, d.slots]))))
      .catch(() => alive && setAvail(new Map()));
    return () => { alive = false; };
  }, [appt, month, today, lastDay]);
  return (
    <div className="ag-counter">
      <h2 className="ag-h3">Elige otra hora</h2>
      <Calendar year={month.y} month={month.m} today={today} lastDay={lastDay} slotsByDay={avail} selected={day} onSelect={(d) => { setDay(d); setSlot(null); }} onMonth={(y, m) => setMonth({ y, m })} />
      {day && avail && <TimeChips slots={avail.get(day) ?? []} selected={slot?.startsAt} onSelect={setSlot} label={`Horas libres del ${longDay(day)}`} />}
      <div className="ag-actions"><button type="button" className="btn btn--primary" disabled={!slot || busy} onClick={() => slot && onPick(slot)}>Proponer esta hora</button></div>
    </div>
  );
}
