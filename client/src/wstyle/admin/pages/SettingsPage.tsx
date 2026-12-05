import { useState, type FormEvent } from 'react';
import { ApiError, type User } from '../../agenda/api';
import { Notice, PasswordField } from '../../agenda/components/ui';
import { weakPassword } from '../../agenda/util';
import { admin, type ReminderOption, type RuleKey, type Settings, type WaConfig } from '../api';
import { Loaded } from '../components/common';
import WaitlistSetting from '../components/WaitlistSetting';
import { useLoad } from '../hooks';
import { WaBubble } from './MessagesPage';
import PointsSettings from '../components/PointsSettings';
import DepositSettingsSection from '../components/DepositSettings';
import { GiftSettings } from './GiftCardsPage';
import FintocStatus from '../components/FintocStatus';
import { feeLabels, onlinePayments } from '../../payments';

const RULES: { key: RuleKey; label: string; unit: string; hint: string }[] = [
  { key: 'minLeadMinutes', label: 'Anticipación mínima para reservar', unit: 'min', hint: 'Ej.: 120 = no se puede reservar con menos de 2 horas.' },
  { key: 'horizonDays', label: 'Horizonte de reserva', unit: 'días', hint: 'Hasta cuántos días adelante se puede reservar.' },
  { key: 'cancelUntilMinutes', label: 'Plazo para que el cliente cancele en línea', unit: 'min antes', hint: 'Después de eso solo por WhatsApp.' },
  { key: 'confirmWithinMinutes', label: 'Expiración de pendientes y propuestas', unit: 'min', hint: 'Si el barbero (o el cliente) no responde, la hora se libera.' },
  { key: 'inviteTtlHours', label: 'Vigencia de una invitación del barbero', unit: 'horas', hint: 'Siempre vence a más tardar 2 h antes de la cita.' },
  { key: 'maxActivePerCustomer', label: 'Máximo de citas activas por cliente', unit: 'citas', hint: 'Por cuenta y por celular.' },
];

// Configuración (RN-08): pagos (las credenciales viven en server/.env y nunca pasan por el panel), comisión de
// plataforma (se congela en cada cita nueva) y reglas de agenda. Más "Mi cuenta" (cambiar contraseña).
export default function SettingsPage({ user }: { user: User }) {
  const st = useLoad(() => admin.settings(), 'settings');
  // SPEC-70: proveedor activo, para que "Pagar en línea" no diga Mercado Pago cuando se cobra con Fintoc.
  const op = useLoad(() => onlinePayments.info(), 'online-provider');
  const provider = op.data?.provider ?? (op.error ? 'mercadopago' : null);
  return (
    <>
      <h1 className="ag-h1">Configuración</h1>
      <Loaded state={st} label="Cargando la configuración…">{(s) => <><SettingsForm settings={s} provider={provider} onSaved={(n) => st.setData(n)} /><WaitlistSetting settings={s} onSaved={(n) => st.setData(n)} /></>}</Loaded>
      {/* SPEC-70: estado de Fintoc (solo lectura) con [Volver a comprobar]. */}
      {provider !== 'mercadopago' && <FintocStatus />}
      <DepositSettingsSection />
      <GiftSettings />
      <WhatsappSettings />
      {/* SPEC-57: Configuración → Puntos */}
      <PointsSettings />
      <Account user={user} />
    </>
  );
}

function SettingsForm({ settings, provider, onSaved }: { settings: Settings; provider: string | null; onSaved: (s: Settings) => void }) {
  const fintoc = provider === 'fintoc' || provider === 'none';
  const [online, setOnline] = useState(settings.payments.online);
  const [local, setLocal] = useState(settings.payments.local);
  const [fee, setFee] = useState(String(settings.platformFeePercent));
  const [payFee, setPayFee] = useState(String(settings.paymentFeePercent));
  const [payVat, setPayVat] = useState(settings.paymentFeeVat);
  const [rules, setRules] = useState<Record<RuleKey, string>>(() => Object.fromEntries(RULES.map((r) => [r.key, String(settings.rules[r.key])])) as Record<RuleKey, string>);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const mp = settings.mercadoPago;
  // SPEC-70: la comisión que se traspasa es la del proveedor activo del negocio.
  const fees = feeLabels(provider === 'none' ? null : provider);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string | undefined> = {};
    const feeN = Number(fee.replace(',', '.'));
    const [lo, hi] = settings.limits.platformFeePercent;
    if (!/^\d+([.,]\d{1,2})?$/.test(fee.trim()) || feeN < lo || feeN > hi) errs.fee = `Entre ${lo} y ${hi} %.`;
    const payFeeN = Number(payFee.replace(',', '.'));
    const [plo, phi] = settings.limits.paymentFeePercent;
    if (!/^\d+([.,]\d{1,2})?$/.test(payFee.trim()) || payFeeN < plo || payFeeN > phi) errs.payFee = `Entre ${plo} y ${phi} %, con hasta 2 decimales.`;
    const ruleVals: Partial<Record<RuleKey, number>> = {};
    for (const r of RULES) {
      const [a, b] = settings.limits.rules[r.key];
      const n = Number(rules[r.key]);
      if (!/^\d+$/.test(rules[r.key].trim()) || n < a || n > b) errs[r.key] = `Entre ${a} y ${b}.`;
      else ruleVals[r.key] = n;
    }
    if (!online && !local) errs.payments = 'Deja al menos una forma de pago habilitada.';
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) return;
    setBusy(true);
    setMsg(null);
    try {
      const s = await admin.saveSettings({ payments: { online, local }, platformFeePercent: feeN, paymentFeePercent: payFeeN, paymentFeeVat: payVat, rules: ruleVals });
      onSaved(s);
      setMsg({ tone: 'ok', text: 'Configuración guardada. La tarifa nueva aplica solo a las citas que se tomen desde ahora.' });
    } catch (e2) {
      setMsg({ tone: 'error', text: e2 instanceof ApiError ? e2.message : 'No se pudo guardar' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="adm-form adm-settings" onSubmit={submit} noValidate>
      <section className="adm-section" aria-labelledby="cfg-pay">
        <h2 className="ag-h3" id="cfg-pay">Pagos</h2>
        <label className="pro-check"><input type="checkbox" checked={local} onChange={(e) => { setLocal(e.target.checked); setErrors((x) => ({ ...x, payments: undefined })); }} /> <span>Pagar en el local (efectivo, débito o crédito)</span></label>
        <label className="pro-check"><input type="checkbox" checked={online} onChange={(e) => { setOnline(e.target.checked); setErrors((x) => ({ ...x, payments: undefined })); }} /> <span>{fintoc ? 'Pagar en línea (Fintoc: transferencia o tarjeta, con reparto 90/10)' : 'Pagar en línea (Mercado Pago Checkout Pro)'}</span></label>
        {errors.payments && <p className="ag-field__error" role="alert">{errors.payments}</p>}
        {!fintoc && <p className="adm-mp" data-mp={mp.configured ? mp.mode ?? 'on' : 'off'}>
          {mp.configured
            ? <>Mercado Pago · Configurado: sí · Modo: <strong>{mp.mode === 'sandbox' ? 'prueba' : 'producción'}</strong>.</>
            : <><strong>Mercado Pago no configurado.</strong> Las credenciales se cargan en <code>server/.env</code> (nunca desde el panel); mientras falten, "Pagar en línea" no aparece en la reserva aunque lo habilites.</>}
        </p>}
        {fintoc && <p className="ag-muted" data-online-provider="fintoc">El estado de Fintoc y de los receptores está más abajo, en "Cobros en línea (Fintoc)".</p>}
      </section>
      <section className="adm-section" aria-labelledby="cfg-fee">
        <h2 className="ag-h3" id="cfg-fee">Tarifa de servicio</h2>
        <p className="ag-muted">La paga el cliente sobre el servicio (y el domicilio), igual si paga en el local o en línea. Él la ve como una sola línea, "Tarifa de servicio"; aquí y en la rendición van sus dos partes. El barbero gana el servicio más el domicilio.</p>
        <div className={`ag-field adm-num${errors.fee ? ' has-error' : ''}`}>
          <label htmlFor="cfg-fee-in">Administración de la plataforma</label>
          <span className="adm-num__in"><input id="cfg-fee-in" inputMode="decimal" value={fee} onChange={(e) => { setFee(e.target.value); setErrors((x) => ({ ...x, fee: undefined })); }} aria-invalid={errors.fee ? true : undefined} aria-describedby="cfg-fee-hint" /><span>%</span></span>
          <p className="ag-field__hint" id="cfg-fee-hint">0 a {settings.limits.platformFeePercent[1]} % del servicio + domicilio. Se congela en cada cita nueva; cambiarla no toca las citas existentes.</p>
          {errors.fee && <p className="ag-field__error" role="alert">{errors.fee}</p>}
        </div>
        <div className={`ag-field adm-num${errors.payFee ? ' has-error' : ''}`}>
          <label htmlFor="cfg-payfee-in">{fees.label}</label>
          <span className="adm-num__in"><input id="cfg-payfee-in" inputMode="decimal" value={payFee} onChange={(e) => { setPayFee(e.target.value); setErrors((x) => ({ ...x, payFee: undefined })); }} aria-invalid={errors.payFee ? true : undefined} aria-describedby="cfg-payfee-hint" /><span>%</span></span>
          <p className="ag-field__hint" id="cfg-payfee-hint">0 a {settings.limits.paymentFeePercent[1]} %. {fees.hint} Se calcula para que después de la comisión te quede el servicio + la administración. 0 = no se cobra.</p>
          {errors.payFee && <p className="ag-field__error" role="alert">{errors.payFee}</p>}
        </div>
        <label className="pro-check"><input type="checkbox" checked={payVat} onChange={(e) => setPayVat(e.target.checked)} /> <span>{fees.vat}</span></label>
      </section>
      <section className="adm-section" aria-labelledby="cfg-rules">
        <h2 className="ag-h3" id="cfg-rules">Reglas de agenda</h2>
        <div className="adm-form__grid">
          {RULES.map((r) => (
            <div key={r.key} className={`ag-field adm-num${errors[r.key] ? ' has-error' : ''}`}>
              <label htmlFor={`cfg-${r.key}`}>{r.label}</label>
              <span className="adm-num__in"><input id={`cfg-${r.key}`} inputMode="numeric" value={rules[r.key]} onChange={(e) => { const v = e.target.value; setRules((x) => ({ ...x, [r.key]: v })); setErrors((x) => ({ ...x, [r.key]: undefined })); }} aria-invalid={errors[r.key] ? true : undefined} /><span>{r.unit}</span></span>
              <p className="ag-field__hint">{r.hint}</p>
              {errors[r.key] && <p className="ag-field__error" role="alert">{errors[r.key]}</p>}
            </div>
          ))}
        </div>
      </section>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar configuración'}</button>
    </form>
  );
}

// SPEC-53: avisos por WhatsApp. Las credenciales de Meta viven solo en el servidor; acá se ve si están y se elige
// cuándo sale el recordatorio. Cambiar la anticipación re-programa los recordatorios que están por salir.
function WhatsappSettings() {
  const st = useLoad(() => admin.whatsapp(), 'whatsapp');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(body: { confirmEnabled?: boolean; reminder?: ReminderOption }) {
    setBusy(true);
    setMsg(null);
    try {
      const c: WaConfig = await admin.saveWhatsapp(body);
      st.setData(c);
      const n = c.rescheduled ?? 0;
      setMsg({ tone: 'ok', text: body.reminder ? `Guardado.${n ? ` ${n} recordatorio${n === 1 ? '' : 's'} re-programado${n === 1 ? '' : 's'}.` : ''}` : 'Guardado.' });
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof ApiError ? e.message : 'No se pudo guardar' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="adm-section" aria-labelledby="cfg-wa-title" id="cfg-wa">
      <h2 className="ag-h3" id="cfg-wa-title">WhatsApp</h2>
      <Loaded state={st} label="Cargando WhatsApp…">
        {(c) => (
          <div className="adm-form adm-wa-cfg">
            <p className="adm-mp" data-wa-channel={c.channel.mode}>
              <strong>{c.channel.label}.</strong>
              {c.channel.mode !== 'live' && <> Las credenciales de Meta se cargan en el servidor (nunca desde el panel). Mientras tanto todo funciona igual, pero los mensajes quedan "Simulados".</>}
              {c.channel.mode === 'live' && c.channel.webhookMissing.length > 0 && <> Falta {c.channel.webhookMissing.join(' y ')}: no se sabrá si los mensajes se entregaron ni se podrán recibir las bajas.</>}
            </p>
            <label className="pro-check"><input type="checkbox" checked={c.confirmEnabled} disabled={busy} onChange={(e) => save({ confirmEnabled: e.target.checked })} /> <span>Confirmar cuando la cita queda confirmada</span></label>
            <fieldset className="adm-wa-chips">
              <legend>Recordarle antes de su hora</legend>
              <div className="adm-tabs" role="radiogroup" aria-label="Recordarle antes de su hora">
                {c.options.map((o) => (
                  <button key={o.id} type="button" role="radio" aria-checked={c.reminder === o.id} className={`ag-chip${c.reminder === o.id ? ' is-selected' : ''}`} disabled={busy} onClick={() => c.reminder !== o.id && save({ reminder: o.id })}>{o.label}</button>
                ))}
              </div>
              <p className="ag-field__hint">"El día anterior" y "Dos días antes" salen a las 18:00. Entre las 22:00 y las 08:00 no sale ningún recordatorio: se adelanta o se atrasa a la hora más cercana.</p>
            </fieldset>
            {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
            <div className="adm-wa-preview" aria-label="Vista previa">
              <div><p className="adm-card__l">Confirmación</p><WaBubble text={c.preview.confirmation} /></div>
              <div><p className="adm-card__l">Recordatorio</p><WaBubble text={c.preview.reminder} /></div>
            </div>
            <p className="ag-muted">Este mes salieron {c.monthSent} mensaje{c.monthSent === 1 ? '' : 's'}. <a href="/wstyle/admin/mensajes/">Ver los mensajes</a></p>
          </div>
        )}
      </Loaded>
    </section>
  );
}

function Account({ user }: { user: User }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs = { current: current ? undefined : 'Escribe tu contraseña actual.', next: weakPassword(next, user.email ?? '') ? 'Mínimo 8 caracteres, con letras y números.' : undefined };
    setErrors(errs);
    if (errs.current || errs.next) return;
    setBusy(true);
    setMsg(null);
    try {
      await admin.changePassword(current, next);
      setCurrent('');
      setNext('');
      setMsg({ tone: 'ok', text: 'Contraseña cambiada.' });
    } catch (e2) {
      setMsg({ tone: 'error', text: e2 instanceof ApiError ? e2.message : 'No se pudo' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="adm-section" aria-labelledby="cfg-me">
      <h2 className="ag-h3" id="cfg-me">Mi cuenta</h2>
      <p className="ag-muted">{user.email}. Si entraste con la contraseña de <code>server/.env</code>, cámbiala aquí.</p>
      <form className="adm-form adm-narrow" onSubmit={submit} noValidate>
        <PasswordField label="Contraseña actual" value={current} onChange={(v) => { setCurrent(v); setErrors((x) => ({ ...x, current: undefined })); }} error={errors.current} autoComplete="current-password" />
        <PasswordField label="Contraseña nueva" value={next} onChange={(v) => { setNext(v); setErrors((x) => ({ ...x, next: undefined })); }} error={errors.next} autoComplete="new-password" />
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        <button type="submit" className="btn btn--ghost" disabled={busy}>{busy ? 'Guardando…' : 'Cambiar contraseña'}</button>
      </form>
    </section>
  );
}
