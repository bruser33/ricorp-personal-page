import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, MouseEvent as ReactMouseEvent } from 'react';
import { useLang, type Lang } from '../i18n';
import { BANCO, assetBanco, type ProyectoBanco } from '../data/banco';
import { ApiError, bancoApi, clp, type BancoMe, type BancoProjects, type BancoRepo } from '../lib/bancoApi';
import { RUTAS, alNavegar } from '../lib/rutas';
import { BancoLegal } from './BancoLegal';
import { GithubIcon, LockIcon } from './BancoIcons';
import { DetailModal } from './DetailModal';
import { Footline } from './Footline';
import './News.css';
import './Banco.css';

/* Página /banco (SPEC-75).
   - Visitante o sin pago: grilla pública (portada, para quién es, demo abierta, candado en el código) y
     CTA de suscripción. AC-02: los repos NUNCA están en este bundle; vienen de GET /api/banco/projects.
   - Suscripción activa: vista tipo Trayectoria (mismas clases de News.css) solo con los proyectos del
     banco; cada post abre historia, personas, capturas, demo y «Abrir repositorio» (AC-06).
   El estado lo decide el server (RN-02): acá solo se pinta lo que respondió /api/banco/me. */

type Estado =
  | { fase: 'cargando' }
  | { fase: 'visitante'; price: number }
  | { fase: 'cuenta'; me: BancoMe; email: string | null }
  | { fase: 'activo'; me: BancoMe; email: string | null; repos: BancoProjects };

const PRECIO_DEFAULT = 17_990;
const VUELTA_INTENTOS = 10;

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

export function Banco() {
  const { lang } = useLang();
  const esp = lang === 'esp';
  const [estado, setEstado] = useState<Estado>({ fase: 'cargando' });
  const [detalle, setDetalle] = useState<{ p: ProyectoBanco; rect: DOMRect | null } | null>(null);
  const vuelta = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('suscripcion') === 'vuelta';

  const cargar = useCallback(async (): Promise<Estado> => {
    let me: BancoMe;
    try {
      me = await bancoApi.me();
    } catch (e) {
      const price = await bancoApi.config().then((c) => c.price).catch(() => PRECIO_DEFAULT);
      if (e instanceof ApiError && e.status === 401) return { fase: 'visitante', price };
      return { fase: 'visitante', price };
    }
    const email = await bancoApi.user().then((r) => r.user.email).catch(() => null);
    if (me.subscription.status === 'active') {
      try {
        return { fase: 'activo', me, email, repos: await bancoApi.projects() };
      } catch {
        /* El server dijo activo y después 402: manda el server. */
      }
    }
    return { fase: 'cuenta', me, email };
  }, []);

  useEffect(() => {
    let vivo = true;
    let intentos = 0;
    let timer = 0;
    const tick = async () => {
      const e = await cargar();
      if (!vivo) return;
      setEstado(e);
      /* Vuelta desde Mercado Pago: el webhook puede tardar unos segundos (RN-04, nunca se confía en el
         redirect). Se consulta de nuevo hasta que el server confirme o se acaben los intentos. */
      if (vuelta && e.fase === 'cuenta' && ++intentos < VUELTA_INTENTOS) timer = window.setTimeout(tick, 3000);
    };
    void tick();
    return () => {
      vivo = false;
      window.clearTimeout(timer);
    };
  }, [cargar, vuelta]);

  const salir = async () => {
    await bancoApi.logout().catch(() => {});
    setEstado(await cargar());
  };

  const abrir = (p: ProyectoBanco) => (e: ReactMouseEvent<HTMLElement>) => setDetalle({ p, rect: e.currentTarget.getBoundingClientRect() });

  if (estado.fase === 'activo') {
    return (
      <BancoDesbloqueado
        lang={lang}
        estado={estado}
        onSalir={salir}
        detalle={detalle}
        abrir={abrir}
        cerrar={() => setDetalle(null)}
        onGithub={async () => setEstado(await cargar())}
      />
    );
  }

  const price = estado.fase === 'visitante' ? estado.price : estado.fase === 'cuenta' ? estado.me.price : PRECIO_DEFAULT;

  return (
    <section id="banco" className="bk-page">
      <div className="container bk-page__inner">
        <header className="bk-hero">
          <p className="bk-kicker">ricorp.cl</p>
          <h1 className="bk-hero__title">
            <span className="gradient-text">{esp ? 'Banco de proyectos' : 'Project bank'}</span>
          </h1>
          <p className="bk-hero__sub">
            {esp
              ? 'Apps que llevan años en implementación y actualizaciones, listas para adaptar a tu negocio. Mira la demo en vivo; el código y la documentación son para mi comunidad.'
              : 'Apps that have been years in implementation and updates, ready to adapt to your business. Try the live demo; code and docs are for my community.'}
          </p>
        </header>

        <ul className="bk-grid" role="list">
          {BANCO.map((p) => (
            <li key={p.slug} className="bk-card">
              <div className="bk-card__media">
                <img src={assetBanco(p.portada)} alt={`${p.nombre} — ${p.etiqueta[lang]}`} loading="lazy" decoding="async" />
              </div>
              <div className="bk-card__body">
                <p className="bk-slide__tag">
                  {p.etiqueta[lang]} · {esp ? 'desde' : 'since'} {p.origen.anio}
                </p>
                <h2 className="bk-card__name">{p.nombre}</h2>
                <p className="bk-card__sum">{p.resumen[lang]}</p>
                <p className="bk-card__for">
                  <strong>{esp ? 'Para: ' : 'For: '}</strong>
                  {p.personas.map((x) => x.rol[lang]).join(' · ')}
                </p>
                <div className="bk-card__actions">
                  <a className="bk-btn bk-btn--ghost" href={p.demo} target="_blank" rel="noopener noreferrer">
                    {esp ? 'Ver demo en vivo' : 'Live demo'} ↗
                  </a>
                  <button type="button" className="bk-btn bk-btn--locked" disabled aria-label={esp ? 'Código y documentación (bloqueado)' : 'Code and docs (locked)'}>
                    <LockIcon /> {esp ? 'Código y documentación' : 'Code and docs'}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <section className="bk-join" aria-labelledby="bk-join-title">
          <div className="bk-join__copy">
            <h2 id="bk-join-title" className="bk-join__title">
              {esp ? 'Suscríbete y forma parte de mi comunidad' : 'Subscribe and join my community'}
            </h2>
            <p className="bk-join__sub">
              {esp
                ? 'Recibe este y los demás proyectos de mi banco, adaptados para mi comunidad: el post de cada uno, la demo y acceso de lectura a su repositorio en GitHub.'
                : 'Get this and every other project in my bank, adapted for my community: each post, the demo and read access to its GitHub repository.'}
            </p>
            <p className="bk-join__plans">
              {esp ? '¿Pagas desde el extranjero o buscas otro plan? ' : 'Paying from abroad or looking for another plan? '}
              <a href={RUTAS.lab} onClick={alNavegar('lab')}>
                {esp ? 'Mira los planes de Lab' : 'See the Lab plans'}
              </a>
            </p>
          </div>
          <div className="bk-join__panel">
            {estado.fase === 'cargando' && <p className="bk-muted">{esp ? 'Cargando…' : 'Loading…'}</p>}
            {estado.fase === 'visitante' && (
              <>
                <p className="bk-join__price">
                  {clp(price)}
                  <span>{esp ? '/mes' : '/mo'}</span>
                </p>
                <a className="bk-btn bk-btn--primary bk-btn--block" href={RUTAS.bancoIngresar} onClick={alNavegar('bancoIngresar')}>
                  {esp ? 'Crear cuenta o iniciar sesión' : 'Sign up or log in'}
                </a>
                <BancoLegal price={price} />
              </>
            )}
            {estado.fase === 'cuenta' && <PanelSuscripcion lang={lang} me={estado.me} email={estado.email} vuelta={vuelta} onSalir={salir} />}
          </div>
        </section>
      </div>
      <Footline />
    </section>
  );
}

/* Con sesión y sin acceso activo (AC-04): usuario de GitHub + condiciones + pago con Mercado Pago. */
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
      window.location.assign(r.initPoint);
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
          {esp ? 'Estamos confirmando tu pago con Mercado Pago… esta página se actualiza sola.' : 'Confirming your payment with Mercado Pago… this page updates by itself.'}
        </p>
      )}
      {status === 'pending' && !vuelta && (
        <p className="bk-note">{esp ? 'Tu suscripción está pendiente de pago.' : 'Your subscription is waiting for payment.'}</p>
      )}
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
      {me.mpMode === 'sandbox' && <p className="bk-muted">{esp ? 'Mercado Pago en modo prueba.' : 'Mercado Pago in test mode.'}</p>}
      <BancoLegal price={me.price} />
    </form>
  );
}

/* Vista desbloqueada (AC-06): misma distribución que Trayectoria, solo con proyectos del banco. */
function BancoDesbloqueado({
  lang,
  estado,
  onSalir,
  detalle,
  abrir,
  cerrar,
  onGithub,
}: {
  lang: Lang;
  estado: Extract<Estado, { fase: 'activo' }>;
  onSalir: () => void;
  detalle: { p: ProyectoBanco; rect: DOMRect | null } | null;
  abrir: (p: ProyectoBanco) => (e: ReactMouseEvent<HTMLElement>) => void;
  cerrar: () => void;
  onGithub: () => void;
}) {
  const esp = lang === 'esp';
  const repoDe = (slug: string): BancoRepo | undefined => estado.repos.projects.find((r) => r.slug === slug);
  const [portada, ...resto] = BANCO;
  const gh = estado.repos.github;

  return (
    <>
      <div className="news-view bk-unlocked" id="banco">
        <section className="news" aria-labelledby="bk-unlocked-title">
          {portada && (
            <article className="news-featured" role="button" tabIndex={0} aria-haspopup="dialog" aria-label={portada.nombre} onClick={abrir(portada)}>
              <div className="news-featured__media">
                <img src={assetBanco(portada.portada)} alt={portada.nombre} fetchPriority="high" />
              </div>
              <div className="news-featured__text">
                <p className="news-featured__kicker">
                  {portada.etiqueta[lang]} · {esp ? 'desde' : 'since'} {portada.origen.anio}
                </p>
                <h2 className="news-featured__title">{portada.nombre}</h2>
              </div>
            </article>
          )}

          <header className="news-intro container">
            <h1 id="bk-unlocked-title" className="news-intro__titulo">
              {esp ? 'Tu banco de proyectos' : 'Your project bank'}
            </h1>
            <p className="news-intro__sub">
              {esp ? 'Suscripción activa. Abre cada proyecto para ver su post, la demo y el repositorio.' : 'Active subscription. Open each project for its post, demo and repository.'}
            </p>
          </header>

          <div className="container bk-account">
            <p>
              <strong>{estado.email}</strong> · <GithubIcon /> {estado.repos.githubUsername ? `@${estado.repos.githubUsername}` : esp ? 'sin usuario de GitHub' : 'no GitHub user'}
              {' · '}
              <GithubEstado lang={lang} state={gh.state} />
            </p>
            <GithubForm lang={lang} actual={estado.repos.githubUsername} onSaved={onGithub} />
            <button type="button" className="bk-link" onClick={onSalir}>
              {esp ? 'Cerrar sesión' : 'Log out'}
            </button>
          </div>

          <ol className="news-grid container">
            {[portada, ...resto].filter(Boolean).map((p) => {
              const repo = repoDe(p.slug);
              return (
                <li key={p.slug} className="news-card-item bk-unlocked__item">
                  <article className="news-card" role="button" tabIndex={0} aria-haspopup="dialog" aria-label={p.nombre} onClick={abrir(p)}>
                    <div className="news-card__media">
                      <img src={assetBanco(p.portada)} alt={p.nombre} loading="lazy" decoding="async" />
                    </div>
                    <time className="news-card__date">{p.origen.anio}</time>
                    <h3 className="news-card__title">{p.nombre}</h3>
                  </article>
                  <div className="bk-card__actions">
                    <a className="bk-btn bk-btn--ghost" href={p.demo} target="_blank" rel="noopener noreferrer">
                      {esp ? 'Demo en vivo' : 'Live demo'} ↗
                    </a>
                    {repo && (
                      <a className="bk-btn bk-btn--primary" href={repo.repoUrl} target="_blank" rel="noopener noreferrer">
                        <GithubIcon /> {esp ? 'Abrir repositorio' : 'Open repository'}
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
        <Footline />
      </div>

      {detalle && (
        <DetailModal
          originRect={detalle.rect}
          title={detalle.p.nombre}
          image={assetBanco(detalle.p.portada)}
          tag={`${detalle.p.etiqueta[lang]} · ${detalle.p.origen.stack} (${detalle.p.origen.anio}) → ${detalle.p.stackHoy}`}
          closeLabel={esp ? 'Cerrar proyecto' : 'Close project'}
          onClose={cerrar}
          footer={
            <div className="bk-card__actions bk-post__actions">
              <a className="bk-btn bk-btn--ghost" href={detalle.p.demo} target="_blank" rel="noopener noreferrer">
                {esp ? 'Ver demo en vivo' : 'Live demo'} ↗
              </a>
              {repoDe(detalle.p.slug) && (
                <a className="bk-btn bk-btn--primary" href={repoDe(detalle.p.slug)!.repoUrl} target="_blank" rel="noopener noreferrer">
                  <GithubIcon /> {esp ? 'Abrir repositorio' : 'Open repository'}
                </a>
              )}
            </div>
          }
        >
          {detalle.p.historia.map((h) => (
            <p key={h.esp} className="project-modal-text">
              {h[lang]}
            </p>
          ))}
          <h3 className="bk-post__h">{esp ? '¿Para quién es?' : 'Who is it for?'}</h3>
          <ul className="bk-personas">
            {detalle.p.personas.map((x) => (
              <li key={x.rol.esp}>
                <strong>{x.rol[lang]}</strong> {x.uso[lang]}
              </li>
            ))}
          </ul>
          <div className="bk-shots">
            {detalle.p.capturas.map((c) => (
              <img key={c.src} src={assetBanco(c.src)} alt={c.alt[lang]} loading="lazy" decoding="async" />
            ))}
          </div>
        </DetailModal>
      )}
    </>
  );
}

function GithubEstado({ lang, state }: { lang: Lang; state: string }) {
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

function GithubForm({ lang, actual, onSaved }: { lang: Lang; actual: string | null; onSaved: () => void }) {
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
