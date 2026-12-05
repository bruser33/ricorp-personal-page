import { useEffect, useState, type FormEvent } from 'react';
import { agenda, ApiError, auth, WAKING_TEXT, type Appointment } from '../api';
import type { AgendaCtx } from '../ctx';
import AuthPanel from '../components/AuthPanel';
import { ResendVerification, WelcomeNotice } from '../components/AccountMail';
import { accountScreen, justSignedInSocially } from '../accountFlow';
import { nav } from '../nav';
import Shell from '../components/Shell';
import WaitlistMine from '../components/WaitlistMine';
import { Field, Notice, PasswordField, Spinner, StatusPill, Unavailable } from '../components/ui';
import { clMobile, clp, fieldMessage, prettyPhone, weakPassword } from '../util';
import { boletaLine, paidWith, receiptLabel } from '../pay';
import { starsLabel, starsText } from '../../reviews';
import { ACCOUNT_ENTRY_URL, staffPanel } from '../../links';

export function StaffChoice({ roles, busy, onClient }: { roles: readonly string[]; busy: boolean; onClient: () => void }) {
  const admin = roles.includes('superadmin');
  return (
    <div data-staff-choice={admin ? 'admin' : 'barber'}>
      <h2 className="ag-h3">{admin ? 'Entraste con una cuenta de administración' : 'Entraste con una cuenta de barbero'}</h2>
      <div className="ag-actions ag-actions--wrap">
        <a className="btn btn--primary" href={staffPanel(roles) ?? '/wstyle/'}>{admin ? 'Ir al panel de administración' : 'Ir a mi panel de barbero'}</a>
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={onClient}>Seguir como cliente</button>
      </div>
    </div>
  );
}

// /wstyle/cuenta/: entrar / crear cuenta (sin sesión) o "Mi cuenta" (con sesión).
export function AccountPage({ ctx }: { ctx: AgendaCtx }) {
  const { session, whatsapp, fbReturn } = ctx;
  const user = session.user;
  // SPEC-72: verificationSent null = no se sabe (RN-06).
  const [welcome, setWelcome] = useState<{ name: string; verificationSent?: boolean | null } | null>(null);
  const [authedHere, setAuthedHere] = useState(() => justSignedInSocially(fbReturn));
  const [asClient, setAsClient] = useState(false);
  const [clientBusy, setClientBusy] = useState(false);
  const [clientErr, setClientErr] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [phoneErr, setPhoneErr] = useState<string | undefined>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [waBusy, setWaBusy] = useState(false);
  const [waMsg, setWaMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const params = new URLSearchParams(location.search);
  const deleted = params.has('eliminada');
  const fromHeader = params.get('acceso') === '1';
  const screen = accountScreen({ user, fromHeader, authedHere, asClient });
  const panel = screen === 'redirect' && user ? staffPanel(user.roles) : null;
  useEffect(() => {
    if (panel) nav.replace(panel);
  }, [panel]);

  if (session.status === 'loading') return <Shell user={null} current="cuenta"><Spinner label={session.waking ? WAKING_TEXT : 'Cargando tu cuenta…'} /></Shell>;
  if (session.status === 'offline') return <Shell user={null} current="cuenta"><Unavailable whatsapp={whatsapp} onRetry={() => session.refresh()} /></Shell>;
  if (panel) return <Shell user={user} current="cuenta"><Spinner label="Abriendo tu panel…" /></Shell>;

  // "Seguir como cliente": si la cuenta no tiene el rol cliente, primero se agrega (CB-24 de SPEC-32).
  async function continueAsClient() {
    if (!user) return;
    setClientBusy(true);
    setClientErr(null);
    try {
      if (!user.roles.includes('client')) session.setUser(await auth.addClientRole());
      setAsClient(true);
      history.replaceState(history.state, '', '/wstyle/cuenta/');
    } catch (err) {
      setClientErr(err instanceof ApiError && err.status !== 0 ? err.message : 'No pudimos conectar con la agenda. Inténtalo de nuevo.');
    } finally {
      setClientBusy(false);
    }
  }

  if (screen === 'choice' && user) {
    return (
      <Shell user={user} current="cuenta">
        <h1 className="ag-h1">Tu cuenta</h1>
        <div className="ag-card ag-narrow">
          {clientErr && <Notice tone="error">{clientErr}</Notice>}
          <StaffChoice roles={user.roles} busy={clientBusy} onClient={continueAsClient} />
        </div>
      </Shell>
    );
  }

  if (!user) {
    return (
      <Shell user={null} current="cuenta">
        <h1 className="ag-h1">Tu cuenta</h1>
        <div className="ag-card ag-narrow">
          {deleted && <Notice tone="ok">Tu cuenta fue eliminada.</Notice>}
          <AuthPanel facebook={session.facebook} google={session.google} returnTo={fromHeader ? ACCOUNT_ENTRY_URL : '/wstyle/cuenta/'} fbReturn={fbReturn} whatsapp={whatsapp}
            onAuthed={(u, info) => {
              setAuthedHere(true);
              session.setUser(u);
              setWelcome(info.created ? { name: u.name.split(' ')[0], verificationSent: info.verificationSent } : null);
            }} />
          <p className="ag-fine"><a href="/wstyle/pro/registro/">¿Eres barbero? Trabaja con nosotros</a></p>
        </div>
      </Shell>
    );
  }

  async function savePhone(e: FormEvent) {
    e.preventDefault();
    if (!clMobile(phone)) return setPhoneErr(fieldMessage('invalid_phone'));
    try {
      session.setUser(await auth.update({ phone }));
      setPhoneErr(undefined);
    } catch (err) {
      setPhoneErr(err instanceof ApiError ? fieldMessage(err.fields.phone) ?? err.message : 'No pudimos guardar. Inténtalo de nuevo.');
    }
  }

  // SPEC-53 RN-02: activar o desactivar los avisos por WhatsApp (desactivar frena los que estaban por salir).
  async function setWhatsapp(on: boolean) {
    setWaBusy(true);
    setWaMsg(null);
    try {
      session.setUser(await auth.update({ whatsappOptIn: on }));
      setWaMsg({ tone: 'ok', text: on ? 'Listo: te avisaremos por WhatsApp cuando tu hora quede confirmada y antes de tu cita.' : 'Listo: ya no te enviaremos avisos por WhatsApp. Los correos siguen igual.' });
    } catch (err) {
      setWaMsg({ tone: 'error', text: err instanceof ApiError ? err.message : 'No pudimos guardar. Inténtalo de nuevo.' });
    } finally {
      setWaBusy(false);
    }
  }

  return (
    <Shell user={user} current="cuenta">
      <h1 className="ag-h1">Mi cuenta</h1>
      <div className="ag-card ag-narrow">
        {welcome && <WelcomeNotice name={welcome.name} verificationSent={welcome.verificationSent} email={user.email} whatsapp={whatsapp} />}
        {!user.phone && (
          <form onSubmit={savePhone} noValidate className="ag-lastdata">
            <h2 className="ag-h3">Un último dato</h2>
            <p className="ag-muted">Tu celular, para avisarte si cambia algo de tu cita.</p>
            <Field label="Celular" type="tel" autoComplete="tel" placeholder="+56 9 1234 5678" value={phone} onChange={setPhone} error={phoneErr} />
            <button className="btn btn--primary">Guardar</button>
          </form>
        )}
        <dl className="ag-breakdown">
          <div><dt>Nombre</dt><dd>{user.name}</dd></div>
          <div><dt>Email</dt><dd>{user.email}</dd></div>
          {user.phone && <div><dt>Celular</dt><dd>{prettyPhone(user.phone)}</dd></div>}
          {user.phone && <div data-wa-optin={user.whatsappOptIn ? 'on' : 'off'}><dt>Avisos por WhatsApp</dt><dd>{user.whatsappOptIn ? 'Activados' : 'Desactivados'}</dd></div>}
          <div><dt>Entras con</dt><dd>{user.providers.map((p) => (p === 'email' ? 'correo y contraseña' : p === 'google' ? 'Google' : 'Facebook')).join(' · ')}</dd></div>
        </dl>
        {user.phone && (
          <div className="ag-wa-pref">
            <p className="ag-muted">{user.whatsappOptIn ? `Te mandamos la confirmación y un recordatorio de tus horas al ${prettyPhone(user.phone)}. También puedes responder BAJA a cualquiera de esos mensajes.` : `Recibe la confirmación y un recordatorio de tus horas por WhatsApp al ${prettyPhone(user.phone)}.`}</p>
            <button type="button" className="btn btn--ghost" disabled={waBusy} onClick={() => setWhatsapp(!user.whatsappOptIn)}>
              {waBusy ? 'Guardando…' : user.whatsappOptIn ? 'Desactivar avisos por WhatsApp' : 'Activar avisos por WhatsApp'}
            </button>
            {waMsg && <Notice tone={waMsg.tone}>{waMsg.text}</Notice>}
          </div>
        )}
        {/* El aviso de bienvenida ya trae [Reenviar el correo] cuando no se confirmó el envío: no se repite. */}
        {!user.emailVerified && !(welcome && welcome.verificationSent !== true) && (
          <Notice>
            Aún no confirmas tu correo.{' '}
            <ResendVerification email={user.email} whatsapp={whatsapp} />
          </Notice>
        )}
        <div className="ag-actions ag-actions--wrap">
          <a className="btn btn--primary" href="/wstyle/reservar/">Reservar</a>
          <a className="btn btn--ghost" href="/wstyle/cuenta/mis-citas/">Mis citas</a>
          <a className="btn btn--ghost" href="/wstyle/cuenta/puntos/">Mis puntos</a>
          <button type="button" className="btn btn--ghost" onClick={() => session.logout()}>Cerrar sesión</button>
        </div>
        <p className="ag-fine">{user.roles.includes('barber') ? <a href="/wstyle/pro/">Ir a mi panel de barbero</a> : <a href="/wstyle/pro/registro/">¿Eres barbero? Trabaja con nosotros</a>}</p>
        <details className="ag-danger">
          <summary>Eliminar mi cuenta</summary>
          <p>Se borran tus datos personales, se cancelan tus citas futuras y las pasadas quedan como "Cliente eliminado". No se puede deshacer.</p>
          {!confirmDelete ? <button type="button" className="btn btn--ghost" onClick={() => setConfirmDelete(true)}>Quiero eliminarla</button>
            : <button type="button" className="btn btn--primary" onClick={async () => { await auth.remove(); location.assign('/wstyle/cuenta/?eliminada=1'); }}>Sí, eliminar mi cuenta</button>}
        </details>
      </div>
    </Shell>
  );
}

// /wstyle/cuenta/mis-citas/ (flujo D): próximas y pasadas, con estado en color y total.
export function MyAppointmentsPage({ ctx }: { ctx: AgendaCtx }) {
  const { session, whatsapp, fbReturn } = ctx;
  const user = session.user;
  const [data, setData] = useState<{ upcoming: Appointment[]; past: Appointment[] } | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    agenda.mine().then((d) => alive && setData(d), () => alive && setErr(true));
    return () => { alive = false; };
  }, [user]);

  if (session.status === 'loading') return <Shell user={null} current="mis-citas"><Spinner label="Cargando tus citas…" /></Shell>;
  if (session.status === 'offline' || err) return <Shell user={user} current="mis-citas"><Unavailable whatsapp={whatsapp} onRetry={() => location.reload()} /></Shell>;
  if (!user) {
    return (
      <Shell user={null} current="mis-citas">
        <h1 className="ag-h1">Mis citas</h1>
        <div className="ag-card ag-narrow"><AuthPanel facebook={session.facebook} returnTo="/wstyle/cuenta/mis-citas/" fbReturn={fbReturn} onAuthed={(u) => session.setUser(u)} /></div>
      </Shell>
    );
  }
  const list = (items: Appointment[], empty: string) =>
    items.length ? (
      <ul className="ag-list">
        {items.map((a) => (
          <li key={a.id}>
            <a className="ag-item" href={`/wstyle/cita/?id=${a.id}`}>
              <span className="ag-item__main"><strong>{a.service.name}</strong> con {a.professional.name}<span className="ag-item__when">{a.when}</span></span>
              <span className="ag-item__side"><StatusPill status={a.status} label={a.statusLabel} /><span>{clp.format(a.pricing.totalCLP)}{a.pricing.feesIncluded && (a.pricing.serviceFeeCLP ?? 0) > 0 && <small className="ag-muted"> · incl. tarifa de servicio {clp.format(a.pricing.serviceFeeCLP ?? 0)}</small>}</span>{a.payment.backing && <span className="ag-item__receipt" data-backing={a.payment.backing.kind}>{receiptLabel(a.payment.backing)}</span>}
                {/* SPEC-70 RN-19: "Pagado con Fintoc · N° de operación" y la boleta manual si ya tiene folio. */}
                {a.payment.provider === 'fintoc' && a.payment.status === 'pagado' && <span className="ag-item__receipt" data-paid-with="fintoc">{paidWith(a.payment)}</span>}
                {!a.payment.backing && boletaLine(a.payment) && <span className="ag-item__receipt" data-boleta-folio={a.payment.boletaFolio ?? ''}>{boletaLine(a.payment)}</span>}</span>
            </a>
            {/* SPEC-52: cita atendida → invitar a reseñar, o sus estrellas si ya lo hizo. */}
            {a.review ? (
              <p className="ag-item__review" aria-label={`Tu reseña: ${starsLabel(a.review.rating)}`}>Tu reseña: <span aria-hidden="true">{starsText(a.review.rating)}</span></p>
            ) : a.canReview ? (
              <a className="ag-item__review ag-link" data-cta="review" href={`/wstyle/cuenta/resena/?cita=${a.id}`}>Dejar reseña</a>
            ) : null}
          </li>
        ))}
      </ul>
    ) : <p className="ag-muted">{empty}</p>;
  return (
    <Shell user={user} current="mis-citas">
      <h1 className="ag-h1">Mis citas</h1>
      {!data ? <Spinner label="Cargando tus citas…" /> : (
        <div className="ag-card">
          <h2 className="ag-h3">Próximas</h2>
          {list(data.upcoming, 'No tienes citas próximas.')}
          <WaitlistMine />
          <h2 className="ag-h3">Pasadas</h2>
          {list(data.past, 'Aún no hay citas pasadas.')}
          <div className="ag-actions"><a className="btn btn--primary" href="/wstyle/reservar/">Reservar otra hora</a></div>
        </div>
      )}
    </Shell>
  );
}

// /wstyle/cuenta/recuperar/?t=…: contraseña nueva con el link del correo (un solo uso, 1 h). Sin t: pedir el link.
export function RecoverPage({ ctx }: { ctx: AgendaCtx }) {
  const token = new URLSearchParams(location.search).get('t');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | undefined>();
  const [state, setState] = useState<'form' | 'done' | 'expired'>('form');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (weakPassword(password)) return setErr(fieldMessage('weak_password'));
    try {
      await auth.reset(token!, password);
      setState('done');
    } catch (e2) {
      if (e2 instanceof ApiError && (e2.status === 410 || e2.status === 400) && !Object.keys(e2.fields).length) setState('expired');
      else setErr(e2 instanceof ApiError ? fieldMessage(e2.fields.password) ?? e2.message : 'No pudimos conectar. Inténtalo de nuevo.');
    }
  }
  return (
    <Shell user={ctx.session.user} current="cuenta">
      <h1 className="ag-h1">Recuperar contraseña</h1>
      <div className="ag-card ag-narrow">
        {!token ? <AuthPanel facebook={false} returnTo="/wstyle/cuenta/" onAuthed={(u) => { ctx.session.setUser(u); location.assign('/wstyle/cuenta/'); }} title="¿Cuál es tu correo?" />
          : state === 'done' ? <><Notice tone="ok">Listo: cambiaste tu contraseña.</Notice><a className="btn btn--primary" href="/wstyle/cuenta/">Entrar</a></>
          : state === 'expired' ? <><Notice tone="error">El link venció o ya se usó. Pide uno nuevo.</Notice><a className="btn btn--ghost" href="/wstyle/cuenta/recuperar/">Pedir otro link</a></>
          : (
            <form onSubmit={submit} noValidate>
              <PasswordField label="Contraseña nueva" autoComplete="new-password" value={password} onChange={setPassword} error={err} hint="Mínimo 8 caracteres, con al menos una letra y un número." />
              <button className="btn btn--primary ag-wide">Guardar contraseña</button>
            </form>
          )}
      </div>
    </Shell>
  );
}

// /wstyle/cuenta/confirmar/?t=…: "Correo confirmado" (RN-21). También confirma vincular Facebook (CB-20).
export function ConfirmPage({ ctx }: { ctx: AgendaCtx }) {
  const token = new URLSearchParams(location.search).get('t') ?? '';
  const [state, setState] = useState<'loading' | 'ok' | 'expired' | 'invalid' | 'error'>('loading');
  useEffect(() => {
    let alive = true;
    auth.verifyEmail(token).then(() => alive && setState('ok'), (e) => {
      if (!alive) return;
      setState(e instanceof ApiError ? (e.status === 410 ? 'expired' : e.status === 400 ? 'invalid' : 'error') : 'error');
    });
    return () => { alive = false; };
  }, [token]);
  return (
    <Shell user={ctx.session.user} current="cuenta">
      <h1 className="ag-h1">Confirmar correo</h1>
      <div className="ag-card ag-narrow">
        {state === 'loading' && <Spinner label="Confirmando…" />}
        {state === 'ok' && <Notice tone="ok">Correo confirmado.</Notice>}
        {state === 'expired' && <Notice tone="error">El link venció (dura 24 horas). Entra a tu cuenta y pide uno nuevo.</Notice>}
        {state === 'invalid' && <Notice tone="error">Este link no es válido.</Notice>}
        {state === 'error' && <Notice tone="error">No pudimos conectar con la agenda. Recarga la página para intentarlo de nuevo.</Notice>}
        <div className="ag-actions"><a className="btn btn--primary" href="/wstyle/cuenta/">Ir a mi cuenta</a></div>
      </div>
    </Shell>
  );
}
