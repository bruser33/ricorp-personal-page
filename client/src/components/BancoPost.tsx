import { useEffect, useState } from 'react';
import { useLang, type Lang } from '../i18n';
import { ApiError, bancoApi, type PostPrivado, type PostPublico } from '../lib/bancoApi';
import { RUTAS, alNavegar, bancoSlugDeUrl } from '../lib/rutas';
import { AutorFila, BloqueBloqueado, GithubEstado } from './BancoCuenta';
import { esActiva, esAdmin, PRECIO_DEFAULT, useBancoCuenta } from '../lib/useBancoCuenta';
import { GithubIcon } from './BancoIcons';
import { Footline } from './Footline';
import './Banco.css';

/* Post de un proyecto del banco: /banco/<slug> (SPEC-75).
   - Público y COMPLETO para todos: cuerpo (HTML generado por el server desde el markdown del admin,
     contenido de confianza), personas, reel vertical y demo en vivo.
   - Exclusivo (suscripción activa): repositorio en GitHub y video completo, desde
     GET /api/banco/posts/:slug/private. Sin acceso se muestra el bloque bloqueado en su lugar. */

type Estado = { fase: 'cargando' } | { fase: 'ok'; post: PostPublico } | { fase: 'no-existe' } | { fase: 'error' };

export function BancoPost() {
  const { lang } = useLang();
  const esp = lang === 'esp';
  const slug = bancoSlugDeUrl() ?? '';
  const { cuenta, vuelta, recargar, salir } = useBancoCuenta();
  const [estado, setEstado] = useState<Estado>({ fase: 'cargando' });
  const admin = esAdmin(cuenta);
  /* Solo el admin: alterna entre su vista completa y la de un visitante sin suscripción. */
  const [comoVisitante, setComoVisitante] = useState(false);
  const activa = esActiva(cuenta) && !(admin && comoVisitante);
  const cuentaVista = admin && comoVisitante ? ({ fase: 'visitante', price: cuenta.fase === 'cuenta' ? cuenta.me.price : PRECIO_DEFAULT } as const) : cuenta;

  useEffect(() => {
    let vivo = true;
    bancoApi
      .post(slug)
      .then((r) => vivo && setEstado({ fase: 'ok', post: r.post }))
      .catch((e) => vivo && setEstado({ fase: e instanceof ApiError && e.status === 404 ? 'no-existe' : 'error' }));
    return () => {
      vivo = false;
    };
  }, [slug]);

  useEffect(() => {
    if (estado.fase === 'ok') document.title = `${estado.post.title} · Banco de proyectos · ricorp.cl`;
  }, [estado]);

  if (estado.fase !== 'ok') {
    return (
      <section id="banco-post" className="bk-page">
        <div className="container bk-article bk-article--empty">
          {estado.fase === 'cargando' && <p className="bk-muted">{esp ? 'Cargando…' : 'Loading…'}</p>}
          {estado.fase === 'no-existe' && <h1 className="bk-article__title">{esp ? 'Ese proyecto no existe' : "That project doesn't exist"}</h1>}
          {estado.fase === 'error' && <p className="bk-error">{esp ? 'No pude cargar el post. Reintenta.' : "Couldn't load the post. Try again."}</p>}
          <Volver esp={esp} />
        </div>
        <Footline />
      </section>
    );
  }

  const p = estado.post;
  return (
    <section id="banco-post" className="bk-page">
      <article className="container bk-article">
        <Volver esp={esp} />
        {admin && (
          <div className="bk-adminbar" role="region" aria-label={esp ? 'Vista de administrador' : 'Admin view'}>
            <span>
              {comoVisitante
                ? esp ? 'Estás viendo el post como un visitante sin suscripción.' : 'You are viewing the post as a visitor without a subscription.'
                : esp ? 'Eres admin: ves el post completo, con repo y video.' : 'You are admin: you see the full post, with repo and video.'}
            </span>
            <button type="button" className="bk-btn bk-btn--ghost" aria-pressed={comoVisitante} onClick={() => setComoVisitante((v) => !v)}>
              {comoVisitante ? (esp ? 'Volver a vista admin' : 'Back to admin view') : esp ? 'Ver como visitante' : 'View as visitor'}
            </button>
          </div>
        )}
        <header className="bk-article__head">
          <h1 className="bk-article__title">{p.title}</h1>
          <p className="bk-article__subtitle">{p.subtitle}</p>
          <AutorFila fecha={p.publishedAt} minutos={p.readingMinutes} esp={esp} />
        </header>
        {p.cover && (
          <figure className="bk-article__cover">
            <img src={p.cover} alt="" fetchPriority="high" />
          </figure>
        )}

        {(p.reelUrl || p.demoUrl) && (
          <aside className={p.reelUrl ? 'bk-showcase' : 'bk-showcase bk-showcase--solo'} aria-label={esp ? 'Reel y demo' : 'Reel and demo'}>
            {p.reelUrl && (
              <video className="bk-reel" src={p.reelUrl} poster={p.reelPoster ?? undefined} controls playsInline preload="none" aria-label={esp ? `Reel de ${p.title}` : `${p.title} reel`} />
            )}
            <div className="bk-showcase__copy">
              <p className="bk-kicker">{esp ? 'Míralo funcionando' : 'See it working'}</p>
              {/* Texto genérico: sirve para cualquier proyecto del banco, tenga reel o no. */}
              <h2 className="bk-showcase__title">
                {p.reelUrl ? (esp ? 'Reel y demo en vivo' : 'Reel and live demo') : esp ? 'Demo en vivo' : 'Live demo'}
              </h2>
              <p className="bk-muted">
                {p.reelUrl && (esp ? 'El reel muestra el flujo en menos de un minuto. ' : 'The reel shows the flow in under a minute. ')}
                {esp
                  ? 'La demo corre en tu navegador con datos de ejemplo, sin crear cuenta: pruébala con cada rol.'
                  : 'The demo runs in your browser with sample data, no sign-up needed: try it with every role.'}
              </p>
              {p.personas.length > 0 && (
                <ul className="bk-personas">
                  {p.personas.map((x) => (
                    <li key={x.rol}>
                      <strong>{x.rol}</strong> {x.uso}
                    </li>
                  ))}
                </ul>
              )}
              {p.demoUrl && (
                <a className="bk-btn bk-btn--primary" href={p.demoUrl} target="_blank" rel="noopener noreferrer">
                  {esp ? 'Abrir demo en vivo' : 'Open live demo'} ↗
                </a>
              )}
            </div>
          </aside>
        )}

        {/* HTML del server (markdown del superadmin): contenido de confianza, no entrada de usuarios. */}
        <div className="bk-prose" dangerouslySetInnerHTML={{ __html: p.html }} />

        {/* Cada proyecto tiene repo y video completo (o lo tendrá): el bloque va siempre. */}
        {activa ? <Exclusivo lang={lang} slug={p.slug} onGithub={recargar} /> : <BloqueBloqueado lang={lang} cuenta={cuentaVista} vuelta={vuelta} onSalir={salir} />}
      </article>
      <Footline />
    </section>
  );
}

function Volver({ esp }: { esp: boolean }) {
  return (
    <a className="bk-back" href={RUTAS.banco} onClick={alNavegar('banco')}>
      ← {esp ? 'Banco de proyectos' : 'Project bank'}
    </a>
  );
}

/* Suscriptor activo: repositorio + video completo (o «próximamente»). */
function Exclusivo({ lang, slug, onGithub }: { lang: Lang; slug: string; onGithub: () => void }) {
  const esp = lang === 'esp';
  const [data, setData] = useState<PostPrivado | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let vivo = true;
    bancoApi
      .postPrivate(slug)
      .then((r) => vivo && setData(r))
      .catch(() => {
        if (!vivo) return;
        setError(true);
        onGithub();
      });
    return () => {
      vivo = false;
    };
  }, [slug, onGithub]);

  if (error) return <p className="bk-error">{esp ? 'No pude cargar tu acceso. Recarga la página.' : "Couldn't load your access. Reload the page."}</p>;
  if (!data) return <p className="bk-muted">{esp ? 'Cargando tu acceso…' : 'Loading your access…'}</p>;
  return (
    <section className="bk-exclusive" aria-labelledby="bk-exclusive-title">
      <p className="bk-kicker">{esp ? 'Para mi comunidad' : 'For my community'}</p>
      <h2 id="bk-exclusive-title" className="bk-exclusive__title">
        {esp ? 'Código y video completo' : 'Code and full video'}
      </h2>
      <div className="bk-exclusive__video">
        {data.fullVideo ? (
          <iframe
            src={data.fullVideo.embedUrl}
            title={esp ? 'Video completo del proyecto' : 'Full project video'}
            allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            loading="lazy"
          />
        ) : (
          <div className="bk-soon" role="status">
            <strong>{esp ? 'Video completo próximamente' : 'Full video coming soon'}</strong>
            <span>{esp ? 'Te aviso por correo cuando esté listo.' : "I'll email you when it's ready."}</span>
          </div>
        )}
      </div>
      {data.repoUrl && (
        <div className="bk-exclusive__repo">
          <a className="bk-btn bk-btn--primary" href={data.repoUrl} target="_blank" rel="noopener noreferrer">
            <GithubIcon /> {esp ? 'Abrir repositorio' : 'Open repository'} ({data.repo})
          </a>
          <p className="bk-muted">
            {data.githubUsername ? `@${data.githubUsername} · ` : ''}
            <GithubEstado lang={lang} state={data.github.state} />
          </p>
        </div>
      )}
    </section>
  );
}
