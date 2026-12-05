import { useState } from 'react';
import { auth } from '../api';
import { resendOutcome, welcomeText, type ResendOutcome } from '../accountFlow';
import { Notice } from './ui';

// SPEC-72: correos de cuenta honestos. RN-02: ningún texto dice "te enviamos" si el server no lo confirmó.

export function ResendMessage({ outcome, whatsapp }: { outcome: ResendOutcome; whatsapp: string | null }) {
  return (
    <span className="ag-resend__msg" data-tone={outcome.tone}>
      {outcome.text}
      {outcome.wa && whatsapp && <> <a href={whatsapp} target="_blank" rel="noopener">Escribir por WhatsApp</a></>}
    </span>
  );
}

/* [Reenviar el correo]: deshabilitado mientras envía (CB-06); tras un envío ok se oculta (el server limita a 1/min). */
export function ResendVerification({ email, whatsapp }: { email: string | null; whatsapp: string | null }) {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ResendOutcome | null>(null);
  async function resend() {
    setBusy(true);
    try {
      setOutcome(resendOutcome(await auth.resendVerification(), null, email));
    } catch (e) {
      setOutcome(resendOutcome(null, e, email));
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="ag-resend">
      {outcome?.tone !== 'ok' && (
        <button type="button" className="ag-link" disabled={busy} onClick={resend}>{busy ? 'Enviando…' : 'Reenviar el correo'}</button>
      )}
      {outcome && <>{' '}<ResendMessage outcome={outcome} whatsapp={whatsapp} /></>}
    </span>
  );
}

export function WelcomeNotice({ name, verificationSent, email, whatsapp }: { name: string; verificationSent?: boolean | null; email: string | null; whatsapp: string | null }) {
  return (
    <Notice tone={verificationSent === false ? undefined : 'ok'}>
      {welcomeText(name, verificationSent)}
      {verificationSent !== true && <>{' '}<ResendVerification email={email} whatsapp={whatsapp} /></>}
    </Notice>
  );
}
