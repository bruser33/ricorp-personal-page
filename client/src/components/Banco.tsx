import { useEffect, useState } from 'react';
import { useLang } from '../i18n';
import { bancoApi, type PostResumen } from '../lib/bancoApi';
import { RUTAS, alNavegar, alNavegarA, rutaPost } from '../lib/rutas';
import { AutorFila, GithubEstado, GithubForm, PanelUnirse } from './BancoCuenta';
import { esActiva, useBancoCuenta } from '../lib/useBancoCuenta';
import { GithubIcon } from './BancoIcons';
import { Footline } from './Footline';
import './Banco.css';

/* Página /banco (SPEC-75): overview estilo Medium de los posts del banco (Mongo, GET /api/banco/posts).
   Cada ítem: autor + logo, fecha, minutos de lectura, título, subtítulo, extracto con fade y portada.
   El post se abre entero para todos (/banco/<slug>); lo exclusivo (repo + video completo) vive dentro
   del post. Debajo: la cuenta (con sesión) o el CTA para unirse. */

type Lista = { fase: 'cargando' } | { fase: 'ok'; posts: PostResumen[] } | { fase: 'error' };

export function Banco() {
  const { lang } = useLang();
  const esp = lang === 'esp';
  const { cuenta, vuelta, recargar, salir } = useBancoCuenta();
  const [lista, setLista] = useState<Lista>({ fase: 'cargando' });

  useEffect(() => {
    let vivo = true;
    bancoApi
      .posts()
      .then((r) => vivo && setLista({ fase: 'ok', posts: r.posts }))
      .catch(() => vivo && setLista({ fase: 'error' }));
    return () => {
      vivo = false;
    };
  }, []);

  const activa = esActiva(cuenta);

  return (
    <section id="banco" className="bk-page">
      <header className="bk-hero bk-hero--img">
        <img className="bk-hero__bg" src="/banco/img/hero-banco.webp" alt="" aria-hidden="true" fetchPriority="high" />
        <div className="container bk-hero__inner">
          <p className="bk-kicker">ricorp.cl</p>
          <h1 className="bk-hero__title">
            <span className="gradient-text">{esp ? 'Banco de proyectos' : 'Project bank'}</span>
          </h1>
          <p className="bk-hero__sub">
            {esp
              ? 'Apps que llevan años en implementación y actualizaciones. Lee cómo están construidas, mira el reel y prueba la demo en vivo; el código y el video completo son para mi comunidad.'
              : 'Apps that have been years in implementation and updates. Read how they are built, watch the reel and try the live demo; the code and the full video are for my community.'}
          </p>
        </div>
      </header>

      <div className="container bk-page__inner">
        {cuenta.fase === 'cuenta' && (
          <div className="bk-account">
            <p>
              <strong>{cuenta.email}</strong>
              {' · '}
              {activa ? (
                <span className="bk-pill bk-pill--ok">{esp ? 'Suscripción activa' : 'Active subscription'}</span>
              ) : (
                <span className="bk-pill">{esp ? 'Sin suscripción activa' : 'No active subscription'}</span>
              )}
              {activa && (
                <>
                  {' · '}
                  <GithubIcon /> {cuenta.me.subscription.githubUsername ? `@${cuenta.me.subscription.githubUsername}` : ''}{' '}
                  <GithubEstado lang={lang} state={cuenta.me.subscription.github.state} />
                </>
              )}
            </p>
            {activa && <GithubForm lang={lang} actual={cuenta.me.subscription.githubUsername} onSaved={recargar} />}
            <button type="button" className="bk-link" onClick={salir}>
              {esp ? 'Cerrar sesión' : 'Log out'}
            </button>
          </div>
        )}

        {lista.fase === 'cargando' && <p className="bk-muted">{esp ? 'Cargando proyectos…' : 'Loading projects…'}</p>}
        {lista.fase === 'error' && <p className="bk-error">{esp ? 'No pude cargar los proyectos. Reintenta en un momento.' : "Couldn't load the projects. Try again shortly."}</p>}
        {lista.fase === 'ok' && (
          <ol className="bk-feed" aria-label={esp ? 'Proyectos del banco' : 'Bank projects'}>
            {lista.posts.map((p) => (
              <li key={p.slug} className="bk-feed__item">
                <a className="bk-feed__link" href={rutaPost(p.slug)} onClick={alNavegarA(rutaPost(p.slug))}>
                  <div className="bk-feed__text">
                    <AutorFila fecha={p.publishedAt} minutos={p.readingMinutes} esp={esp} />
                    <h2 className="bk-feed__title">{p.title}</h2>
                    <p className="bk-feed__subtitle">{p.subtitle}</p>
                    <p className="bk-feed__excerpt">{p.excerpt}</p>
                    <span className="bk-feed__more">{esp ? 'Leer el post' : 'Read the post'} →</span>
                  </div>
                  {p.cover && (
                    <div className="bk-feed__cover">
                      <img src={p.cover} alt="" loading="lazy" decoding="async" />
                    </div>
                  )}
                </a>
              </li>
            ))}
          </ol>
        )}

        {!activa && (
          <section className="bk-join" aria-labelledby="bk-join-title">
            <div className="bk-join__copy">
              <h2 id="bk-join-title" className="bk-join__title">
                {esp ? 'Suscríbete y forma parte de mi comunidad' : 'Subscribe and join my community'}
              </h2>
              <p className="bk-join__sub">
                {esp
                  ? 'Recibe este y los demás proyectos de mi banco, adaptados para mi comunidad: acceso de lectura a cada repositorio en GitHub y el video completo explicando cada funcionalidad.'
                  : 'Get this and every other project in my bank, adapted for my community: read access to each GitHub repository and the full video explaining every feature.'}
              </p>
              <p className="bk-join__plans">
                {esp ? '¿Pagas desde el extranjero o buscas otro plan? ' : 'Paying from abroad or looking for another plan? '}
                <a href={RUTAS.lab} onClick={alNavegar('lab')}>
                  {esp ? 'Mira los planes de Lab' : 'See the Lab plans'}
                </a>
              </p>
            </div>
            <div className="bk-join__panel">
              <PanelUnirse lang={lang} cuenta={cuenta} vuelta={vuelta} onSalir={salir} />
            </div>
          </section>
        )}
      </div>
      <Footline />
    </section>
  );
}
