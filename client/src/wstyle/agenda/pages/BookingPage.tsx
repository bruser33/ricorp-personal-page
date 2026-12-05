import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { onlineOptionMeta, openingLabel } from '../../payments';
import { groupByCategory } from '../../content';
import { agenda, API_BASE, ApiError, auth, giftCards, WAKING_TEXT, type Appointment, type Catalog, type DepositPreview, type Quote, type Slot, type User } from '../api';
import { DepositNotice } from '../components/DepositBox';
import type { AgendaCtx } from '../ctx';
import AuthPanel from '../components/AuthPanel';
import { ResendVerification, WelcomeNotice } from '../components/AccountMail';
import PriceBreakdown from '../components/PriceBreakdown';
import { giftCoverage, NO_FEES, pct, quote as priceQuote, withGiftCard, type GiftCardInfo } from '../pricing';
import Calendar, { TimeChips } from '../components/Calendar';
import Shell from '../components/Shell';
import { Field, MotoIcon, Notice, Spinner, Unavailable } from '../components/ui';
import { ReferenceSummary, StylePicker, Thumb } from '../components/StylePhotos';
import { NO_CHOICE, type StyleChoice } from '../styles';
import WaitlistCard from '../components/WaitlistCard';
import WaitlistTake from './WaitlistTake';
import {
  addDays, buildIcs, clMobile, clp, dayMonthTime, fieldMessage, loadSelection, localDate, longDay, MAX_NOTE, prettyPhone,
  mergeSelection, saveSelection, selectionFromQuery, selectionToQuery, type Selection,
} from '../util';

type Step = 1 | 2 | 3 | 4 | 5;
const STEPS = ['Servicio', 'Día y hora', 'Dónde', 'Confirmar y pagar'];
const newKey = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);

/* SPEC-72: aviso al entrar desde la puerta de la reserva. Cuenta nueva → mismo aviso honesto que /wstyle/cuenta/. */
export type BookingWelcomeState = { name: string; created: boolean; verificationSent?: boolean | null };
export function BookingWelcome({ welcome, email, whatsapp }: { welcome: BookingWelcomeState; email: string | null; whatsapp: string | null }) {
  if (!welcome.created) return <Notice tone="ok">{`Hola de nuevo, ${welcome.name}.`}</Notice>;
  return <WelcomeNotice name={welcome.name} verificationSent={welcome.verificationSent} email={email} whatsapp={whatsapp} />;
}

/* "Aún no confirmas tu correo" en el paso 4. Se oculta solo si la bienvenida es de cuenta nueva (esa ya trae el aviso y
   su [Reenviar el correo]); con "Hola de nuevo" se muestra igual. */
export function EmailPendingNotice({ user, welcome, whatsapp }: { user: User; welcome: BookingWelcomeState | null; whatsapp: string | null }) {
  if (user.emailVerified || welcome?.created) return null;
  return <Notice>Aún no confirmas tu correo. Puedes agendar igual. <ResendVerification email={user.email} whatsapp={whatsapp} /></Notice>;
}

function initialSelection(): Selection {
  // La URL manda (vuelta de Facebook, link desde la landing ?servicio= / ?barbero=); lo demás sale del sessionStorage.
  return mergeSelection(selectionFromQuery(location.search), loadSelection());
}

// /wstyle/reservar/: el flujo de reserva (SPEC-32, 4 pasos + confirmación). SPEC-38: la sesión se pide ANTES del
// paso 1 (puerta de sesión); la selección de la URL (?servicio=…&barbero=…) y la guardada sobreviven al login,
// también al ida y vuelta de Facebook/Google (viaja en el `state` firmado y en sessionStorage).
export default function BookingPage({ ctx }: { ctx: AgendaCtx }) {
  const { session, whatsapp, fbReturn } = ctx;
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [load, setLoad] = useState<'loading' | 'waking' | 'error' | 'ready'>('loading');
  const [sel, setSel] = useState<Selection>(initialSelection);
  const [step, setStep] = useState<Step>(1);
  const [today, setToday] = useState(() => localDate(Date.now()));
  const [month, setMonth] = useState(() => {
    const d = sel.date ?? localDate(Date.now());
    return { y: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)) };
  });
  const [avail, setAvail] = useState<Map<string, Slot[]> | null>(null);
  // SPEC-54: días llenos (solo si la lista de espera está encendida) y el link "Tomar esta hora" (?espera=<token>).
  const [fullDays, setFullDays] = useState<Set<string>>(() => new Set());
  const [espera] = useState(() => new URLSearchParams(location.search).get('espera'));
  const [slotPros, setSlotPros] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [addrErr, setAddrErr] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState('');
  const [accept, setAccept] = useState(false);
  // SPEC-53: casilla de WhatsApp. La primera vez viene desmarcada; después recuerda la última elección (asunción 7).
  const [waOptIn, setWaOptIn] = useState<boolean | null>(null);
  // SPEC-56: seña por transferencia (solo si el local la pide a este cliente y paga en el local).
  const [depositInfo, setDepositInfo] = useState<DepositPreview | null>(null);
  const [acceptDeposit, setAcceptDeposit] = useState(false);
  const [website, setWebsite] = useState('');
  // SPEC-34 RN-08: formas de pago que habilitó el admin (sin datos del catálogo: solo en el local).
  const [payPick, setPayPick] = useState<'local' | 'online' | null>(null);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [welcome, setWelcome] = useState<BookingWelcomeState | null>(null);
  const [gateNotice, setGateNotice] = useState<string | null>(null);
  const [done, setDone] = useState<{ appt: Appointment; mailOk?: boolean } | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  // SPEC-59: "Tu estilo" (opcional). La foto propia ya está subida (provisional) cuando se elige.
  const [styleChoice, setStyleChoice] = useState<StyleChoice>(NO_CHOICE);
  // SPEC-60: gift card aplicada en "Confirmar" (el server vuelve a validar y descuenta el saldo al crear la cita).
  const [gift, setGift] = useState<GiftCardInfo | null>(null);
  // El QR de la tarjeta trae ?giftcard=WS-… para dejar el código listo.
  const [giftCode, setGiftCode] = useState(() => new URLSearchParams(location.search).get('giftcard')?.slice(0, 20) ?? '');
  const [giftErr, setGiftErr] = useState<string | null>(null);
  const [giftBusy, setGiftBusy] = useState(false);
  const idem = useRef(newKey());
  const authedInFlow = useRef(false);
  const restored = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const service = catalog?.services.find((s) => s.id === sel.serviceId) ?? null;
  const payments = catalog?.business.payments ?? { online: false, local: true };
  const pay: 'local' | 'online' = payPick && payments[payPick] ? payPick : payments.local ? 'local' : 'online';
  const pros = useMemo(() => (catalog && service ? catalog.professionals.filter((p) => p.serviceIds.includes(sel.serviceId!)) : []), [catalog, service, sel.serviceId]);
  const pro = sel.professionalId && sel.professionalId !== 'any' ? pros.find((p) => p.id === sel.professionalId) ?? null : null;
  const homePros = (sel.professionalId === 'any' ? pros : pro ? [pro] : []).filter((p) => p.homeService && service?.homeServiceAllowed !== false);
  const mode = sel.mode ?? 'shop';
  const lastDay = catalog ? addDays(today, catalog.business.settings.horizonDays) : addDays(today, 30);
  const user = session.user;
  // SPEC-53: el WhatsApp va al celular de la cuenta o al que se escribe en este paso.
  const waPhone = user?.phone ?? clMobile(phone);
  const waChecked = waOptIn ?? user?.whatsappOptIn === true;

  const update = useCallback((patch: Partial<Selection>) => setSel((s) => ({ ...s, ...patch })), []);
  useEffect(() => { saveSelection(sel); }, [sel]);

  // Catálogo con "Despertando la agenda…" (CB-15).
  const selRef = useRef(sel);
  useEffect(() => { selRef.current = sel; }, [sel]);
  const fetchCatalog = useCallback(() => {
    setLoad('loading');
    agenda.catalog(() => setLoad('waking')).then((c) => {
      setCatalog(c);
      setLoad('ready');
      // Paso inicial según lo que ya venía elegido (vuelta de Facebook / recarga), una sola vez.
      if (restored.current) return;
      restored.current = true;
      const cur = selRef.current;
      const svc = c.services.find((x) => x.id === cur.serviceId);
      const okPro = cur.professionalId === 'any' || c.professionals.some((p) => p.id === cur.professionalId);
      if (!svc) { setSel((x) => ({ ...x, serviceId: undefined, startsAt: undefined })); return; }
      if (cur.professionalId && okPro) setStep(cur.startsAt ? (cur.mode === 'home' && !cur.address ? 3 : 4) : 2);
    }, () => setLoad('error'));
  }, []);
  useEffect(() => {
    const t = setTimeout(fetchCatalog);
    return () => clearTimeout(t);
  }, [fetchCatalog]);

  // Horas libres del mes visible (recalcula al cambiar servicio, barbero o modo).
  useEffect(() => {
    if (!catalog || !sel.serviceId || !sel.professionalId || step < 2) return;
    let alive = true;
    const first = `${month.y}-${String(month.m).padStart(2, '0')}-01`;
    const last = addDays(`${month.m === 12 ? month.y + 1 : month.y}-${String((month.m % 12) + 1).padStart(2, '0')}-01`, -1);
    const from = first < today ? today : first;
    const to = last > lastDay ? lastDay : last;
    Promise.resolve().then(() => alive && setAvail(null));
    if (from > to) { Promise.resolve().then(() => alive && setAvail(new Map())); return () => { alive = false; }; }
    agenda.availability({ service: sel.serviceId, professional: sel.professionalId, from, to, mode })
      .then((r) => {
        if (!alive) return;
        setAvail(new Map(r.days.map((d) => [d.date, d.slots])));
        setFullDays(new Set(r.waitlist ? r.days.filter((d) => d.full).map((d) => d.date) : []));
      })
      .catch(() => { if (alive) { setAvail(new Map()); setFullDays(new Set()); setNotice('No pudimos cargar las horas. Revisa tu conexión y vuelve a intentarlo.'); } });
    return () => { alive = false; };
  }, [catalog, sel.serviceId, sel.professionalId, mode, month, today, lastDay, step]);

  // Si al volver (Facebook / recarga) la hora ya no está libre: paso 2 con el resto intacto.
  useEffect(() => {
    if (step !== 4 || !avail || !sel.startsAt || !sel.date) return;
    const day = avail.get(sel.date);
    if (!day) return;
    const slot = day.find((s) => s.startsAt === sel.startsAt);
    if (slot) { Promise.resolve().then(() => setSlotPros(slot.professionalIds)); return; }
    Promise.resolve().then(() => {
      setNotice(authedInFlow.current || fbReturn ? 'Esa hora se ocupó mientras creabas tu cuenta. Elige otra.' : 'Esa hora ya no está disponible. Elige otra.');
      setSel((s) => ({ ...s, startsAt: undefined }));
      setStep(2);
    });
  }, [avail, step, sel.startsAt, sel.date, fbReturn]);

  useEffect(() => { heading.current?.focus(); }, [step]);

  // ─── Acciones de cada paso
  const pickService = (id: string) => { if (id !== sel.serviceId) setStyleChoice((c) => ({ ...c, style: null })); update({ serviceId: id, startsAt: undefined }); setQuote(null); };
  const pickPro = (id: string) => { update({ professionalId: id, startsAt: undefined }); setQuote(null); };
  const pickDay = (date: string) => update({ date, startsAt: undefined });
  const pickSlot = (s: Slot) => { update({ startsAt: s.startsAt }); setSlotPros(s.professionalIds); setNotice(null); };

  async function continueFromWhere() {
    if (mode === 'shop') return setStep(4);
    if (!quote) return setQuoteErr('Calcula el domicilio para ver el total.');
    // A domicilio la hora ocupa además el traslado: se revisa que siga libre con ese margen.
    setBusy(true);
    try {
      const r = await agenda.availability({ service: sel.serviceId!, professional: sel.professionalId!, from: sel.date!, to: sel.date!, mode: 'home' });
      const slot = r.days[0]?.slots.find((s) => s.startsAt === sel.startsAt);
      if (!slot) {
        setNotice('A domicilio esa hora no alcanza (se suma el traslado). Elige otra hora.');
        update({ startsAt: undefined });
        setStep(2);
        return;
      }
      setSlotPros(slot.professionalIds);
      setStep(4);
    } catch {
      setQuoteErr('No pudimos revisar la hora. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function calcQuote(e: FormEvent) {
    e.preventDefault();
    const a = sel.address ?? { street: '', commune: '', details: '' };
    const errs = { street: a.street.trim() ? undefined : fieldMessage('required'), commune: a.commune.trim() ? undefined : fieldMessage('required') };
    setAddrErr(errs);
    setQuote(null);
    setQuoteErr(null);
    if (errs.street || errs.commune) return;
    setBusy(true);
    try {
      setQuote(await agenda.quote({ serviceId: sel.serviceId!, professionalId: sel.professionalId!, address: a }));
    } catch (err) {
      setQuoteErr(err instanceof ApiError && err.status ? err.message : 'No pudimos calcular el domicilio. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  const homeQuote = quote ? quote.professionals.find((p) => slotPros.length === 0 || slotPros.includes(p.id)) ?? quote.professionals[0] : null;
  const surcharge = mode === 'home' && homeQuote ? homeQuote.surchargeCLP : 0;
  // SPEC-38: Servicio + Domicilio + Tarifa de servicio (administración + costo de pagos) = Total, igual pagando en el
  // local o en línea. Misma fórmula que el server (que recalcula y manda).
  const rates = catalog?.business.pricing ?? NO_FEES;
  const basePrice = priceQuote(service?.priceCLP ?? 0, surcharge, rates);
  // SPEC-60: con gift card, "Gift card −$X" y "Total a pagar". Si cubre todo, no se pide forma de pago (RN-07).
  const giftCLP = gift ? giftCoverage(gift, basePrice, sel.serviceId, rates) : 0;
  const price = withGiftCard(basePrice, giftCLP);
  const due = price.dueCLP ?? price.totalCLP;
  const covered = Boolean(gift) && due === 0;

  async function applyGift() {
    const code = giftCode.trim();
    if (!code || giftBusy) return;
    setGiftBusy(true);
    setGiftErr(null);
    try {
      setGift(await giftCards.check(code));
      setGiftCode('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) { setGiftErr('Tu sesión venció. Entra de nuevo para usar tu gift card.'); return; }
      setGiftErr(err instanceof ApiError && err.status !== 0 ? err.message : 'No pudimos revisar el código. Inténtalo de nuevo.');
    } finally {
      setGiftBusy(false);
    }
  }

  // SPEC-56: en el paso 4, ¿esta hora pide seña? (el server decide según la regla del local y el historial del cliente).
  const depositOn = Boolean(catalog?.business.deposit?.enabled);
  useEffect(() => {
    if (step !== 4 || !depositOn || pay !== 'local' || !user || !sel.startsAt) return;
    let alive = true;
    // Otra hora / servicio / barbero → otra seña: la casilla se vuelve a marcar.
    Promise.resolve().then(() => { if (alive) { setDepositInfo(null); setAcceptDeposit(false); } });
    agenda.depositPreview({ serviceId: sel.serviceId, professionalId: sel.professionalId, startsAt: sel.startsAt, mode })
      .then((r) => alive && setDepositInfo(r))
      .catch(() => alive && setDepositInfo(null));
    return () => { alive = false; };
  }, [step, depositOn, pay, user, sel.serviceId, sel.professionalId, sel.startsAt, mode]);
  // SPEC-60: con gift card no se pide seña (el server tampoco la exige).
  const needsDeposit = pay === 'local' && depositOn && !gift && Boolean(depositInfo?.required);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user || busy) return;
    const errs: Record<string, string | undefined> = {};
    const needPhone = !user.phone;
    if (needPhone && !clMobile(phone)) errs.phone = fieldMessage('invalid_phone');
    if ((sel.note ?? '').length > MAX_NOTE) errs.note = fieldMessage('too_long');
    if (!accept) errs.acceptPolicies = 'Debes aceptar las políticas para agendar.';
    if (needsDeposit && !acceptDeposit) errs.acceptDeposit = 'Marca que entiendes las condiciones de la seña.';
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) return;
    setBusy(true);
    setSubmitError(null);
    try {
      const r = await agenda.create({
        serviceId: sel.serviceId, professionalId: sel.professionalId, startsAt: sel.startsAt, mode,
        address: mode === 'home' ? sel.address : undefined, phone: needPhone ? phone : undefined, note: sel.note ?? '',
        acceptPolicies: accept, paymentMethod: covered ? (payments.local ? 'local' : 'online') : pay, idempotencyKey: idem.current, website,
        giftCardCode: gift?.code,
        whatsappOptIn: waPhone ? waChecked : undefined,
        ...(needsDeposit ? { acceptDeposit } : {}),
        styleId: styleChoice.style?.id, clientPhotoId: styleChoice.photo?.id,
        // SPEC-58: canal del link (sin UTM → el server guarda "directo").
        origin: sel.origin,
      });
      if (!r.appointment) { setSubmitError('No pudimos agendar. Inténtalo de nuevo.'); return; }
      // SPEC-35: "Pagar en línea" → la cita queda esperando el pago (15 min) y se va a Mercado Pago. Si no se puede
      // abrir el checkout (CB-10), la página de la cita ofrece reintentar o pagar en el local.
      if (r.appointment.status === 'pendiente_pago') {
        setRedirecting(true);
        saveSelection({});
        try {
          const co = await agenda.checkout(r.id);
          location.assign(co.initPoint);
        } catch {
          location.assign(`/wstyle/cita/?id=${encodeURIComponent(r.id)}&pago=error`);
        }
        return;
      }
      // SPEC-56: con seña, directo a la página de la cita ("Deja tu seña", con la cuenta regresiva).
      if (r.appointment.status === 'pendiente_sena') {
        setRedirecting(true);
        saveSelection({});
        location.assign(`/wstyle/cita/?id=${encodeURIComponent(r.id)}`);
        return;
      }
      setDone({ appt: r.appointment, mailOk: r.mailOk });
      setStyleChoice(NO_CHOICE);
      setSel({});
      setStep(5);
    } catch (err) {
      idem.current = newKey();
      if (!(err instanceof ApiError) || err.status === 0) { setSubmitError('No pudimos conectar con la agenda. Tus datos siguen aquí: inténtalo de nuevo.'); return; }
      if (err.status === 429) { setSubmitError('Demasiados intentos de reserva desde esta conexión. Espera unos minutos e inténtalo de nuevo.'); return; }
      // RN-04 (SPEC-38): vuelve a la puerta de sesión conservando paso y selección.
      if (err.status === 401) { saveSelection(sel); session.setUser(null); setWelcome(null); setGateNotice('Tu sesión venció. Entra de nuevo para agendar; tu selección sigue aquí.'); return; }
      if (err.code === 'slot_taken' || err.code === 'slot_unavailable') {
        setNotice(authedInFlow.current ? 'Esa hora se ocupó mientras creabas tu cuenta. Elige otra.' : err.code === 'slot_taken' ? 'Esa hora se acaba de ocupar. Elige otra.' : err.message);
        update({ startsAt: undefined });
        setMonth((m) => ({ ...m }));
        setStep(2);
        return;
      }
      // SPEC-60 RN-05: otra reserva usó el saldo (o la tarjeta ya no vale): se quita y se avisa.
      if (err.code === 'giftcard_invalid' || err.code === 'giftcard_insufficient') { setGift(null); setGiftErr(err.message); return; }
      if (err.code === 'out_of_range' || err.code === 'address_not_found') { setQuote(null); setQuoteErr(err.message); setStep(3); return; }
      // SPEC-59 CB-08: el estilo o la foto ya no están → se quita la referencia y se puede confirmar sin ella.
      if (err.fields.styleId || err.fields.clientPhotoId) {
        setStyleChoice((c) => ({ style: err.fields.styleId ? null : c.style, photo: err.fields.clientPhotoId ? null : c.photo }));
        setSubmitError(err.message);
        return;
      }
      // La seña se pide pero el aviso no está en pantalla (falló la vista previa): se muestra el motivo y se reintenta.
      if (err.fields.acceptDeposit && !needsDeposit) {
        setSubmitError(err.message);
        agenda.depositPreview({ serviceId: sel.serviceId, professionalId: sel.professionalId, startsAt: sel.startsAt, mode }).then(setDepositInfo, () => {});
        return;
      }
      if (Object.keys(err.fields).length) { setErrors(Object.fromEntries(Object.entries(err.fields).map(([k, v]) => [k, k === 'acceptPolicies' ? 'Debes aceptar las políticas para agendar.' : k === 'acceptDeposit' ? 'Marca que entiendes las condiciones de la seña.' : fieldMessage(v)]))); return; }
      setSubmitError(err.message);
    } finally {
      setBusy(false);
    }
  }

  // ─── Render
  // SPEC-38 RN-01: puerta de sesión. Sin cuenta (o sin perfil de cliente) no se muestran los pasos.
  if (session.status === 'loading') return <Shell user={null} current="reservar"><h1 className="ag-h1">Reserva tu hora</h1><Spinner label={session.waking ? WAKING_TEXT : 'Cargando…'} /></Shell>;
  if (session.status === 'offline') return <Shell user={null} current="reservar"><h1 className="ag-h1">Reserva tu hora</h1><Unavailable whatsapp={whatsapp} onRetry={() => session.refresh()} /></Shell>;
  if (!user || !user.roles.includes('client')) {
    const gateReturn = espera ? `/wstyle/reservar/?espera=${encodeURIComponent(espera)}` : `/wstyle/reservar/?${selectionToQuery(sel)}`.replace(/\?$/, '');
    return (
      <Shell user={user} current="reservar">
        <h1 className="ag-h1">Reserva tu hora</h1>
        <div className="ag-card ag-narrow" data-gate="">
          {!user ? (
            <>
              <Notice tone={gateNotice ? 'error' : undefined}>{gateNotice ?? 'Para agendar, primero entra a tu cuenta. Es un minuto y tu selección se mantiene.'}</Notice>
              <AuthPanel facebook={session.facebook} google={session.google} returnTo={gateReturn} fbReturn={fbReturn} beforeFacebook={() => saveSelection(sel)} whatsapp={whatsapp}
                title="Entra o crea tu cuenta"
                onAuthed={(u, info) => {
                  authedInFlow.current = true;
                  session.setUser(u);
                  setSubmitError(null);
                  setGateNotice(null);
                  setWelcome({ name: u.name.split(' ')[0], created: info.created, verificationSent: info.verificationSent });
                }} />
            </>
          ) : (
            <div>
              <p>Tu cuenta es de barbero o administración. Para reservar para ti, agrega el perfil de cliente.</p>
              <button type="button" className="btn btn--primary" onClick={async () => session.setUser(await auth.addClientRole())}>Agendar como cliente</button>
            </div>
          )}
        </div>
      </Shell>
    );
  }

  if (load !== 'ready' || !catalog) {
    return (
      <Shell user={user} current="reservar">
        <h1 className="ag-h1">Reserva tu hora</h1>
        {load === 'error' ? <Unavailable whatsapp={whatsapp} onRetry={() => { setToday(localDate(Date.now())); fetchCatalog(); }} />
          : <Spinner label={load === 'waking' ? 'Despertando la agenda…' : 'Cargando la agenda…'} />}
      </Shell>
    );
  }

  if (espera) return <WaitlistTake ctx={ctx} token={espera} catalog={catalog} />;

  if (step === 5 && done) return <Shell user={user} current="reservar"><Success appt={done.appt} mailOk={done.mailOk} /></Shell>;

  const proName = sel.professionalId === 'any' ? 'Sin preferencia' : pro?.name ?? '';
  const policies = catalog.business.policies ?? [];
  const where = mode === 'home' ? quote?.formatted ?? sel.address?.street ?? '' : [catalog.business.address?.street, catalog.business.address?.city].filter(Boolean).join(', ');

  return (
    <Shell user={user} current="reservar">
      <h1 className="ag-h1">Reserva tu hora</h1>
      <ol className="ag-steps" aria-label="Pasos">
        {STEPS.map((label, i) => (
          <li key={label} className={step === i + 1 ? 'is-current' : step > i + 1 ? 'is-done' : ''} aria-current={step === i + 1 ? 'step' : undefined}>
            <span className="ag-steps__n">{i + 1}</span><span className="ag-steps__l">{label}</span>
          </li>
        ))}
      </ol>
      {/* Un solo aviso de bienvenida para todo el asistente (un solo [Reenviar el correo] con su resultado). */}
      {welcome && <BookingWelcome welcome={welcome} email={user.email} whatsapp={whatsapp} />}
      <div className="ag-layout">
        <section className="ag-card ag-stepcard" aria-labelledby="ag-step-title">
          {step === 1 && (
            <>
              <h2 className="ag-h2" id="ag-step-title" tabIndex={-1} ref={heading}>Servicio y barbero</h2>
              <fieldset className="ag-options">
                <legend>¿Qué te hacemos?</legend>
                {/* SPEC-51: agrupados por categoría (mismo orden y nota que la carta de la landing). */}
                {groupByCategory(catalog.services, catalog.categories).map((g) => (
                  <Fragment key={g.id}>
                    <p className="ag-svc-group" data-category={g.id}>
                      <span className="ag-svc-group__title">{g.name}</span>
                      {g.note && <span className="ag-svc-group__note">{g.note}</span>}
                    </p>
                    {g.items.map((s) => (
                      <button key={s.id} type="button" className={`ag-option${sel.serviceId === s.id ? ' is-selected' : ''}`} aria-pressed={sel.serviceId === s.id} onClick={() => pickService(s.id)}>
                        <span>
                          <span className="ag-option__name">{s.name}</span>
                          <span className="ag-option__meta">{clp.format(s.priceCLP)} · dura ~{s.durationMin} min</span>
                        </span>
                      </button>
                    ))}
                  </Fragment>
                ))}
              </fieldset>
              {service && (
                <fieldset className="ag-options ag-options--pros">
                  <legend>¿Con quién?</legend>
                  {pros.length === 0 && <p className="ag-muted">Por ahora nadie atiende este servicio en línea. Escríbenos por WhatsApp.</p>}
                  {pros.map((p) => (
                    <button key={p.id} type="button" className={`ag-option ag-pro${sel.professionalId === p.id ? ' is-selected' : ''}`} aria-pressed={sel.professionalId === p.id} onClick={() => pickPro(p.id)}>
                      <span className="ag-pro__avatar" aria-hidden="true">{p.photo ? <img src={p.photo.startsWith('/api/') ? API_BASE + p.photo : p.photo} alt="" /> : p.name.charAt(0)}</span>
                      <span>
                        <span className="ag-option__name">{p.name} {p.homeService && <span className="ag-tag" title="Hace domicilio"><MotoIcon /><span className="ag-sr">Hace domicilio</span></span>}</span>
                        {p.specialty && <span className="ag-option__meta">{p.specialty}</span>}
                      </span>
                    </button>
                  ))}
                  {pros.length > 1 && (
                    <button type="button" className={`ag-option ag-pro${sel.professionalId === 'any' ? ' is-selected' : ''}`} aria-pressed={sel.professionalId === 'any'} onClick={() => pickPro('any')}>
                      <span className="ag-pro__avatar" aria-hidden="true">✶</span>
                      <span><span className="ag-option__name">Sin preferencia</span><span className="ag-option__meta">Te asignamos al que tenga la hora libre</span></span>
                    </button>
                  )}
                </fieldset>
              )}
              {service && sel.professionalId && (sel.professionalId === 'any' || pro) && (
                <StylePicker serviceId={service.id} serviceName={service.name} value={styleChoice} onChange={setStyleChoice} />
              )}
              <div className="ag-actions">
                <button type="button" className="btn btn--primary" disabled={!service || !sel.professionalId || !(sel.professionalId === 'any' || pro)} onClick={() => { setNotice(null); setStep(2); }}>Continuar</button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="ag-h2" id="ag-step-title" tabIndex={-1} ref={heading}>Día y hora</h2>
              {notice && <Notice tone="error">{notice}</Notice>}
              <Calendar year={month.y} month={month.m} today={today} lastDay={lastDay} slotsByDay={avail} selected={sel.date} fullDays={fullDays}
                onSelect={pickDay} onMonth={(y, m) => setMonth({ y, m })} />
              {sel.date && avail && service && fullDays.has(sel.date) && !avail.get(sel.date)?.length ? (
                <div className="ag-daytimes">
                  <h3 className="ag-h3">Día lleno · {longDay(sel.date)}</h3>
                  <WaitlistCard key={`${sel.date}|${sel.professionalId}`} date={sel.date} service={service}
                    professional={{ id: sel.professionalId ?? 'any', name: sel.professionalId === 'any' ? 'Cualquiera' : pro?.name ?? '' }} canAny={pros.length > 1}
                    onPickSlot={(s, proId) => { if (proId !== sel.professionalId) update({ professionalId: proId }); pickSlot(s); }}
                    onSessionExpired={() => { saveSelection(sel); session.setUser(null); setGateNotice('Tu sesión venció. Entra de nuevo; tu selección sigue aquí.'); }} />
                </div>
              ) : sel.date && avail && (
                <div className="ag-daytimes">
                  <h3 className="ag-h3">Selecciona la hora · {longDay(sel.date)}</h3>
                  <TimeChips slots={avail.get(sel.date) ?? []} selected={sel.startsAt} onSelect={pickSlot} label={`Horas libres del ${longDay(sel.date)}`} />
                </div>
              )}
              <div className="ag-actions">
                <button type="button" className="btn btn--ghost" onClick={() => setStep(1)}>Volver</button>
                <button type="button" className="btn btn--primary" disabled={!sel.startsAt} onClick={() => setStep(3)}>Continuar</button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="ag-h2" id="ag-step-title" tabIndex={-1} ref={heading}>¿Dónde te atendemos?</h2>
              <fieldset className="ag-options">
                <legend className="ag-sr">Lugar</legend>
                <label className={`ag-option ag-radio${mode === 'shop' ? ' is-selected' : ''}`}>
                  <input type="radio" name="mode" checked={mode === 'shop'} onChange={() => { update({ mode: 'shop' }); setQuote(null); setQuoteErr(null); }} />
                  <span><span className="ag-option__name">En el local</span><span className="ag-option__meta">{[catalog.business.address?.street, catalog.business.address?.city].filter(Boolean).join(', ')}</span></span>
                </label>
                {homePros.length > 0 && (
                  <label className={`ag-option ag-radio${mode === 'home' ? ' is-selected' : ''}`}>
                    <input type="radio" name="mode" checked={mode === 'home'} onChange={() => update({ mode: 'home' })} />
                    <span><span className="ag-option__name">A domicilio <MotoIcon /></span><span className="ag-option__meta">Recargo desde {clp.format(Math.min(...homePros.map((p) => p.homeService!.surchargeCLP)))}</span></span>
                  </label>
                )}
              </fieldset>
              {mode === 'home' && (
                <form className="ag-address" onSubmit={calcQuote} noValidate>
                  <Field label="Calle y número" autoComplete="address-line1" value={sel.address?.street ?? ''} error={addrErr.street}
                    onChange={(v) => { update({ address: { street: v, commune: sel.address?.commune ?? '', details: sel.address?.details ?? '' } }); setQuote(null); }} />
                  <Field label="Comuna" autoComplete="address-level2" value={sel.address?.commune ?? ''} error={addrErr.commune}
                    onChange={(v) => { update({ address: { street: sel.address?.street ?? '', commune: v, details: sel.address?.details ?? '' } }); setQuote(null); }} />
                  <Field label="Depto / indicaciones (opcional)" value={sel.address?.details ?? ''} maxLength={120}
                    onChange={(v) => update({ address: { street: sel.address?.street ?? '', commune: sel.address?.commune ?? '', details: v } })} />
                  <button className="btn btn--ghost" disabled={busy}>Calcular domicilio</button>
                </form>
              )}
              {quoteErr && <Notice tone="error">{quoteErr}</Notice>}
              {mode === 'home' && quote && homeQuote && (
                <dl className="ag-breakdown" data-breakdown="">
                  <PriceBreakdown pricing={price} />
                  <div><dt className="ag-muted">A {quote.distanceKm.toLocaleString('es-CL')} km del local</dt><dd /></div>
                </dl>
              )}
              <div className="ag-actions">
                <button type="button" className="btn btn--ghost" onClick={() => setStep(2)}>Volver</button>
                <button type="button" className="btn btn--primary" disabled={busy} onClick={continueFromWhere}>Continuar</button>
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <h2 className="ag-h2" id="ag-step-title" tabIndex={-1} ref={heading}>Confirmar y pagar</h2>
                <form onSubmit={submit} noValidate>
                  <p className="ag-muted">Agendando como <strong>{user.name}</strong> · {user.email} (<button type="button" className="ag-link" onClick={() => session.logout()}>¿no eres tú? Cerrar sesión</button>)</p>
                  <EmailPendingNotice user={user} welcome={welcome} whatsapp={whatsapp} />
                  {user.phone ? <p className="ag-muted">Celular: {prettyPhone(user.phone)}</p>
                    : <Field label="Celular" type="tel" autoComplete="tel" placeholder="+56 9 1234 5678" value={phone} onChange={(v) => { setPhone(v); setErrors((e) => ({ ...e, phone: undefined })); }} error={errors.phone} hint="Para avisarte si cambia algo." />}
                  <div className={`ag-field${errors.note ? ' has-error' : ''}`}>
                    <label htmlFor="ag-note">Nota para el barbero (opcional)</label>
                    <textarea id="ag-note" rows={3} maxLength={MAX_NOTE + 50} value={sel.note ?? ''} onChange={(e) => { update({ note: e.target.value }); if (e.target.value.length <= MAX_NOTE) setErrors((x) => ({ ...x, note: undefined })); }}
                      aria-invalid={errors.note ? true : undefined} aria-describedby={errors.note ? 'ag-note-err' : 'ag-note-count'} />
                    <p className="ag-field__hint" id="ag-note-count">{(sel.note ?? '').length}/{MAX_NOTE}</p>
                    {errors.note && <p className="ag-field__error" id="ag-note-err" role="alert">{errors.note}</p>}
                  </div>
                  <div className={`ag-field ag-gift${giftErr ? ' has-error' : ''}`} data-gift="">
                    {gift ? (
                      <p className="ag-gift__applied" data-gift-applied="" role="status">
                        Gift card <strong>{gift.code}</strong> aplicada{gift.from ? <> · Regalo de {gift.from}</> : null} · −{clp.format(giftCLP)}{' '}
                        <button type="button" className="ag-link" onClick={() => { setGift(null); setGiftErr(null); }}>Quitar</button>
                      </p>
                    ) : (
                      <>
                        <label htmlFor="ag-gift">¿Tienes una gift card?</label>
                        <div className="ag-gift__row">
                          <input id="ag-gift" value={giftCode} placeholder="WS-XXXX-XXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20}
                            onChange={(e) => { setGiftCode(e.target.value); setGiftErr(null); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyGift(); } }}
                            aria-invalid={giftErr ? true : undefined} aria-describedby={giftErr ? 'ag-gift-err' : undefined} />
                          <button type="button" className="btn btn--ghost" onClick={applyGift} disabled={giftBusy || !giftCode.trim()} aria-busy={giftBusy}>{giftBusy ? 'Revisando…' : 'Aplicar'}</button>
                        </div>
                      </>
                    )}
                    {giftErr && <p className="ag-field__error" id="ag-gift-err" role="alert">{giftErr}</p>}
                  </div>
                  {covered ? (
                    <Notice tone="ok">Tu gift card cubre el total: no necesitas pagar nada más.</Notice>
                  ) : (
                  <fieldset className="ag-options ag-pay">
                    <legend>{gift ? `Forma de pago del resto (${clp.format(due)})` : 'Forma de pago'}</legend>
                    {payments.local && (
                      <label className={`ag-option ag-radio${pay === 'local' ? ' is-selected' : ''}`}>
                        <input type="radio" name="pay" value="local" checked={pay === 'local'} onChange={() => setPayPick('local')} />
                        <span><span className="ag-option__name">Pagar en el local</span><span className="ag-option__meta">{policies.find((p) => /pago/i.test(p.title))?.text ?? 'Efectivo, débito o crédito.'}</span></span>
                      </label>
                    )}
                    {payments.online && (
                      <label className={`ag-option ag-radio${pay === 'online' ? ' is-selected' : ''}`}>
                        <input type="radio" name="pay" value="online" checked={pay === 'online'} onChange={() => setPayPick('online')} />
                        <span><span className="ag-option__name">Pagar en línea</span><span className="ag-option__meta">{onlineOptionMeta(payments.provider)}</span></span>
                      </label>
                    )}
                  </fieldset>
                  )}
                  {needsDeposit && depositInfo && (
                    depositInfo.tooSoon
                      ? <Notice tone="error">Esta hora es muy pronto para pagar la seña. Elige otra{payments.online ? ' o paga en línea' : ''}.</Notice>
                      : <DepositNotice amountCLP={depositInfo.amountCLP ?? 0} restCLP={depositInfo.restCLP ?? 0} minutes={depositInfo.minutes ?? 30} accepted={acceptDeposit} error={errors.acceptDeposit}
                          onAccept={(v) => { setAcceptDeposit(v); setErrors((x) => ({ ...x, acceptDeposit: undefined })); }} />
                  )}
                  {waPhone && (
                    <div className="ag-field ag-check" data-wa-optin="">
                      <label>
                        <input type="checkbox" checked={waChecked} onChange={(e) => setWaOptIn(e.target.checked)} />
                        <span>Quiero recibir la confirmación y el recordatorio por WhatsApp al <span className="ag-nowrap">{prettyPhone(waPhone)}</span></span>
                      </label>
                      <p className="ag-field__hint">Solo avisos de tu hora, con un link para verla o cancelarla. Puedes darte de baja cuando quieras.</p>
                    </div>
                  )}
                  <div className={`ag-field ag-check${errors.acceptPolicies ? ' has-error' : ''}`}>
                    <label>
                      <input type="checkbox" checked={accept} onChange={(e) => { setAccept(e.target.checked); setErrors((x) => ({ ...x, acceptPolicies: undefined })); }} aria-invalid={errors.acceptPolicies ? true : undefined} aria-describedby={errors.acceptPolicies ? 'ag-pol-err' : undefined} />
                      <span>Acepto las políticas del local{policies.length ? `: ${policies.map((p) => p.title).join(', ')}` : ''}. <a href="/wstyle/#politicas" target="_blank" rel="noopener">Leer</a></span>
                    </label>
                    {errors.acceptPolicies && <p className="ag-field__error" id="ag-pol-err" role="alert">{errors.acceptPolicies}</p>}
                  </div>
                  {/* Honeypot: invisible para personas (RN-14). */}
                  <div className="ag-hp" aria-hidden="true"><label>Sitio web<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" /></label></div>
                  {submitError && <Notice tone="error">{submitError}</Notice>}
                  <div className="ag-actions">
                    <button type="button" className="btn btn--ghost" onClick={() => setStep(3)}>Volver</button>
                    <button className="btn btn--primary" disabled={busy || redirecting || giftBusy || Boolean(needsDeposit && depositInfo?.tooSoon)} aria-busy={busy || redirecting} data-pay={covered ? 'giftcard' : pay}>
                      {redirecting ? (needsDeposit ? 'Abriendo tu cita…' : openingLabel(payments.provider)) : busy ? 'Agendando…' : covered ? 'Confirmar reserva' : pay === 'online' ? `Ir a pagar ${clp.format(due)}` : 'Agendar cita'}
                    </button>
                  </div>
                </form>
            </>
          )}
        </section>

        <aside className="ag-card ag-summary" aria-label="Resumen de tu reserva">
          <h2 className="ag-h3">Tu reserva</h2>
          <dl>
            {!service && <div><dt>Servicio</dt><dd>—</dd></div>}
            <div><dt>Barbero</dt><dd>{proName || '—'}</dd></div>
            {/* SPEC-51 AC-09: la duración del servicio elegido (bloquea la agenda completa). */}
            {service && <div><dt>Duración</dt><dd data-summary="duration">{service.durationMin} min</dd></div>}
            <div><dt>Fecha y hora</dt><dd>{sel.startsAt ? `${longDay(localDate(sel.startsAt))}, ${dayMonthTime(sel.startsAt).split(', ')[1]}` : '—'}</dd></div>
            <div><dt>Dónde</dt><dd>{step >= 3 ? (mode === 'home' ? `A domicilio${where ? ` · ${where}` : ''}` : `En el local · ${where}`) : '—'}</dd></div>
            {(styleChoice.style || styleChoice.photo) && (
              <div data-summary-style=""><dt>Estilo</dt><dd>{styleChoice.style?.name ?? 'Tu foto'}</dd></div>
            )}
          </dl>
          {(styleChoice.style || styleChoice.photo) && (
            <div className="st-ref__thumbs st-summary-thumbs">
              {styleChoice.style && <Thumb src={styleChoice.style.photoUrl} alt={`Estilo ${styleChoice.style.name}`} size={56} />}
              {styleChoice.photo && (styleChoice.photo.preview ? <Thumb src={styleChoice.photo.preview} alt="Tu foto" size={56} /> : <Thumb privatePath={styleChoice.photo.url} alt="Tu foto" size={56} />)}
            </div>
          )}
          {service && (
            <>
              <dl className="ag-breakdown ag-summary__breakdown" data-breakdown="summary" aria-live="polite">
                <PriceBreakdown pricing={price} serviceName={service.name} />
              </dl>
              {price.serviceFeeCLP > 0 && (
                <p className="ag-fine" data-fee-note="">
                  El total incluye la tarifa de servicio: la administración de la plataforma ({pct(price.platformFeePercent)} %) y el costo de procesar los pagos. Es la misma si pagas en el local o en línea.
                </p>
              )}
              {catalog?.business.giftCards?.online && <p className="ag-fine"><a href="/wstyle/regalar/" data-gift-link="">¿Quieres regalar? Regala WS Style</a></p>}
            </>
          )}
        </aside>
      </div>
    </Shell>
  );
}

function Success({ appt, mailOk }: { appt: Appointment; mailOk?: boolean }) {
  const url = `${location.origin}/wstyle/cita/?id=${appt.id}`;
  const ics = useMemo(() => {
    const body = buildIcs({ id: appt.id, startsAt: appt.startsAt, endsAt: appt.endsAt, title: `${appt.service.name} · WS Style`, location: appt.location.address ?? 'WS Style', url });
    return URL.createObjectURL(new Blob([body], { type: 'text/calendar' }));
  }, [appt, url]);
  useEffect(() => () => URL.revokeObjectURL(ics), [ics]);
  return (
    <section className="ag-card ag-success" aria-labelledby="ag-ok">
      <h1 className="ag-h1" id="ag-ok" data-success="">NUEVA CITA — esperando confirmación de {appt.professional.name} — {dayMonthTime(appt.startsAt)}</h1>
      <p className="ag-muted">{appt.service.name} · {appt.location.kind === 'home' ? `A domicilio · ${appt.location.address}` : 'En el local'} · {appt.pricing.giftCardCLP ? `Total a pagar ${clp.format(appt.pricing.dueCLP ?? 0)} (gift card −${clp.format(appt.pricing.giftCardCLP)})` : `Total ${clp.format(appt.pricing.totalCLP)}`}</p>
      <ReferenceSummary reference={appt.reference} />
      <p>Te avisaremos por correo cuando {appt.professional.name} la confirme.</p>
      {mailOk === false && <Notice>No pudimos enviarte el correo. Guarda este link de tu cita: <a href={url}>{url}</a></Notice>}
      <div className="ag-actions ag-actions--wrap">
        <a className="btn btn--primary" href={`/wstyle/cita/?id=${appt.id}`}>Ver mi cita</a>
        <a className="btn btn--ghost" href="/wstyle/cuenta/mis-citas/">Mis citas</a>
        <a className="btn btn--ghost" href={ics} download="cita-ws-style.ics">Agregar al calendario</a>
        {appt.whatsapp && <a className="btn btn--ghost" href={appt.whatsapp} target="_blank" rel="noopener">Escribir al barbero por WhatsApp</a>}
      </div>
    </section>
  );
}
