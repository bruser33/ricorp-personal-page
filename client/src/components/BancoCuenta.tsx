import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Lang } from '../i18n';
import { ApiError, bancoApi, clp, fechaCorta, type BancoMe } from '../lib/bancoApi';
import type { Cuenta } from '../lib/useBancoCuenta';
import { RUTAS, alNavegar } from '../lib/rutas';
import { BancoLegal } from './BancoLegal';
import { LockIcon } from './BancoIcons';

/* Piezas compartidas del Banco (SPEC-75): estado de la cuenta, panel de suscripción, autor del post,
   bloque «solo suscriptores» y formulario de GitHub. El acceso lo decide el server (RN-02): acá solo se
   pinta lo que respondió /api/banco/me. */

function errorTexto(e: unknown, esp: boolean): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return esp ? 'Sin conexión con el servidor. Revisa tu internet y reintenta.' : 'No connection to the server. Try again.';
    if (e.code === 'invalid_github') return esp ? 'Ese usuario de GitHub no es válido.' : "That GitHub username isn't valid.";
    if (e.code === 'payments_not_configured')
      return esp ? 'Los pagos aún no están disponibles. Mira los planes en Lab o escríbeme desde Contacto.' : "Payments aren't available yet. See the plans in Lab or write to me from Contact.";
    if (e.code === 'already_active') return esp ? 'Tu suscripción ya está activa.' : 'Your subscription is already active.';
    return e.message;
  }
  return esp ? 'Algo salió mal. Reintenta.' : 'Something went wrong. Try again.';
}

/** Autor + fecha + minutos de lectura, como en Medium. */
export function AutorFila({ fecha, minutos, esp }: { fecha: string | null; minutos: number; esp: boolean }) {
  return (
    <p className="bk-author">
      <span className="bk-author__logo" aria-hidden="true">
        <img src="/ricorp-logo.svg" alt="" />
      </span>
      <span className="bk-author__name">Pedro Rico</span>
      <span className="bk-author__meta">
        {fechaCorta(fecha, esp)} · {minutos} {esp ? 'min de lectura' : 'min read'}
      </span>
    </p>
  );
}

/** Panel para quien no tiene acceso: precio + crear cuenta (visitante) o suscribirse (con sesión). */
export function PanelUnirse({ lang, cuenta, vuelta, onSalir }: { lang: Lang; cuenta: Cuenta; vuelta: boolean; onSalir: () => void }) {
  const esp = lang === 'esp';
  if (cuenta.fase === 'cargando') return <p className="bk-muted">{esp ? 'Cargando…' : 'Loading…'}</p>;
  if (cuenta.fase === 'visitante') {
    return (
      <>
        <p className="bk-join__price">
          {clp(cuenta.price)}
          <span>{esp ? '/mes' : '/mo'}</span>
        </p>
        <a className="bk-btn bk-btn--primary bk-btn--block" href={RUTAS.bancoIngresar} onClick={alNavegar('bancoIngresar')}>
          {esp ? 'Crear cuenta o iniciar sesión' : 'Sign up or log in'}
        </a>
        <BancoLegal price={cuenta.price} />
      </>
    );
  }
  return <PanelSuscripcion lang={lang} me={cuenta.me} email={cuenta.email} vuelta={vuelta} onSalir={onSalir} />;
}

/* Con sesión y sin acceso activo (AC-04): usuario de GitHub + condiciones + pago. */
function PanelSuscripcion({ lang, me, email, vuelta, onSalir }: { lang: Lang; me: BancoMe; email: string | null; vuelta: boolean; onSalir: () => void }) {
  const esp = lang === 'esp';
  const [github, setGithub] = useState(me.subscription.githubUsername ?? '');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = me.subscription.status;

  const pagar = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const u = github.trim().replace(/^@/, '');
    if (!/^(?!-)(?!.*--)[A-Za-z0-9-]{1,39}(?<!-)$/.test(u)) {
      setError(esp ? 'Escribe tu usuario de GitHub (ej: octocat) para darte acceso a los repositorios.' : 'Enter your GitHub username (e.g. octocat) so I can give you repo access.');
      return;
    }
    setEnviando(true);
    try {
      const r = await bancoApi.subscribe(u);
      window.location.assign(r.checkoutUrl);
    } catch (err) {
      setError(errorTexto(err, esp));
      setEnviando(false);
    }
  };

  return (
    <form className="bk-sub" onSubmit={pagar} noValidate>
      <p className="bk-sub__who">
        {esp ? 'Sesión: ' : 'Signed in: '}
        <strong>{email ?? (esp ? 'tu cuenta' : 'your account')}</strong>
        <button type="button" className="bk-link" onClick={onSalir}>
          {esp ? 'Cerrar sesión' : 'Log out'}
        </button>
      </p>
      {vuelta && (
        <p className="bk-note" role="status">
          {esp ? 'Estamos confirmando tu pago… esta página se actualiza sola.' : 'Confirming your payment… this page updates by itself.'}
        </p>
      )}
      {status === 'pending' && !vuelta && <p className="bk-note">{esp ? 'Tu suscripción está pendiente de pago.' : 'Your subscription is waiting for payment.'}</p>}
      {status === 'inactive' && (
        <p className="bk-note bk-note--warn">
          {esp ? 'Tu suscripción está pausada o cancelada: el acceso al código está suspendido.' : 'Your subscription is paused or cancelled: code access is suspended.'}
        </p>
      )}
      <p className="bk-join__price">
        {clp(me.price)}
        <span>{esp ? '/mes' : '/mo'}</span>
      </p>
      <label className="bk-field">
        <span>{esp ? 'Tu usuario de GitHub' : 'Your GitHub username'}</span>
        <input value={github} onChange={(e) => setGithub(e.target.value)} placeholder="octocat" autoComplete="username" spellCheck={false} aria-describedby="bk-gh-hint" />
        <small id="bk-gh-hint">{esp ? 'Te invito como colaborador de solo lectura a los repos del banco.' : "I'll invite you as a read-only collaborator to the bank repos."}</small>
      </label>
      {error && (
        <p className="bk-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="bk-btn bk-btn--primary bk-btn--block" disabled={enviando}>
        {enviando ? (esp ? 'Abriendo Mercado Pago…' : 'Opening Mercado Pago…') : esp ? 'Suscribirme con Mercado Pago' : 'Subscribe with Mercado Pago'}
      </button>
      {me.payments.mode === 'sandbox' && <p className="bk-muted">{esp ? 'Pagos en modo prueba.' : 'Payments in test mode.'}</p>}
      <BancoLegal price={me.price} />
    </form>
  );
}

/** Bloque «solo suscriptores» del post (repo + video completo). */
export function BloqueBloqueado({ lang, cuenta, vuelta, onSalir }: { lang: Lang; cuenta: Cuenta; vuelta: boolean; onSalir: () => void }) {
  const esp = lang === 'esp';
  return (
    <section className="bk-locked" aria-labelledby="bk-locked-title">
      <div className="bk-locked__media" aria-hidden="true">
        <img src="/banco/img/bloqueado.webp" alt="" loading="lazy" decoding="async" />
      </div>
      <div className="bk-locked__copy">
        <p className="bk-kicker">
          <LockIcon /> {esp ? 'Solo suscriptores' : 'Subscribers only'}
        </p>
        <h2 id="bk-locked-title" className="bk-locked__title">
          {esp
            ? 'Suscríbete y forma parte de mi comunidad para ver el código en GitHub y el video completo explicando cada funcionalidad'
            : 'Subscribe and join my community to see the code on GitHub and the full video explaining every feature'}
        </h2>
        <ul className="bk-locked__list">
          <li>{esp ? 'Acceso de lectura al repositorio en GitHub' : 'Read access to the GitHub repository'}</li>
          <li>{esp ? 'Video completo, funcionalidad por funcionalidad' : 'Full video, feature by feature'}</li>
          <li>{esp ? 'Este y los demás proyectos de mi banco' : 'This and every other project in my bank'}</li>
        </ul>
      </div>
      <div className="bk-locked__panel">
        <PanelUnirse lang={lang} cuenta={cuenta} vuelta={vuelta} onSalir={onSalir} />
      </div>
    </section>
  );
}

export function GithubEstado({ lang, state }: { lang: Lang; state: string }) {
  const esp = lang === 'esp';
  const t: Record<string, [string, string]> = {
    invited: ['invitación enviada: acéptala en GitHub o en tu correo', 'invite sent: accept it on GitHub or in your email'],
    error: ['no pude invitarte aún, lo reviso a mano', "couldn't invite you yet, I'll check it manually"],
    removed: ['acceso quitado', 'access removed'],
    none: ['agrega tu usuario para recibir la invitación', 'add your username to get the invite'],
  };
  const [e, en] = t[state] ?? t.none;
  return <span className={`bk-gh bk-gh--${state}`}>{esp ? e : en}</span>;
}

export function GithubForm({ lang, actual, onSaved }: { lang: Lang; actual: string | null; onSaved: () => void }) {
  const esp = lang === 'esp';
  const [valor, setValor] = useState(actual ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await bancoApi.setGithub(valor.trim());
      setMsg(esp ? 'Guardado.' : 'Saved.');
      onSaved();
    } catch (err) {
      setMsg(errorTexto(err, esp));
    }
  };
  return (
    <form className="bk-ghform" onSubmit={guardar}>
      <label>
        <span className="sr-only">{esp ? 'Usuario de GitHub' : 'GitHub username'}</span>
        <input value={valor} onChange={(e) => setValor(e.target.value)} placeholder="octocat" spellCheck={false} />
      </label>
      <button type="submit" className="bk-btn bk-btn--ghost">
        {esp ? 'Cambiar usuario de GitHub' : 'Change GitHub user'}
      </button>
      {msg && <span className="bk-muted">{msg}</span>}
    </form>
  );
}
