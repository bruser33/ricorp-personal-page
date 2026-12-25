import { useRef } from 'react';
import { useLang } from '../i18n';
import { BANCO, assetBanco } from '../data/banco';
import { RUTAS, alNavegar } from '../lib/rutas';
import { LockIcon } from './BancoIcons';
import './Banco.css';

/* Slider «Banco de proyectos» del inicio (SPEC-75 AC-01). Va después del
   slider de Proyectos, con la misma paleta y tarjetas a sangre. Hambai POS es la
   primera tarjeta (orden de data/banco.ts). Es un carrusel con scroll-snap
   nativo (funciona con touch, rueda y teclado); las flechas solo desplazan una
   tarjeta. Ningún repo aparece acá: el código se muestra con candado. */
export function BancoSlider() {
  const { lang } = useLang();
  const trackRef = useRef<HTMLOListElement | null>(null);
  const esp = lang === 'esp';

  const mover = (dir: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    const card = track.querySelector<HTMLElement>('.bk-slide');
    const paso = card ? card.offsetWidth + 24 : track.clientWidth * 0.8;
    track.scrollBy({ left: dir * paso, behavior: 'smooth' });
  };

  return (
    <section id="banco-slider" className="bk-slider" aria-labelledby="bk-slider-title">
      <div className="container bk-slider__inner">
        <header className="bk-slider__head reveal">
          <div>
            <p className="bk-kicker">{esp ? 'Banco de proyectos' : 'Project bank'}</p>
            <h2 id="bk-slider-title" className="bk-slider__title">
              {esp ? 'Apps reales, ' : 'Real apps, '}
              <span className="gradient-text">{esp ? 'listas para tu negocio' : 'ready for your business'}</span>
            </h2>
          </div>
          <div className="bk-slider__arrows">
            <button type="button" className="bk-arrow" aria-label={esp ? 'Proyecto anterior' : 'Previous project'} onClick={() => mover(-1)}>
              ‹
            </button>
            <button type="button" className="bk-arrow" aria-label={esp ? 'Proyecto siguiente' : 'Next project'} onClick={() => mover(1)}>
              ›
            </button>
          </div>
        </header>

        <ol className="bk-slider__track" ref={trackRef} aria-label={esp ? 'Proyectos del banco' : 'Bank projects'}>
          {BANCO.map((p) => (
            <li key={p.slug} className="bk-slide">
              <a className="bk-slide__media" href={RUTAS.banco} onClick={alNavegar('banco')} aria-label={p.nombre}>
                <img src={assetBanco(p.portada)} alt="" loading="lazy" decoding="async" />
              </a>
              <div className="bk-slide__body">
                <p className="bk-slide__tag">
                  {p.etiqueta[lang]} · {esp ? 'desde' : 'since'} {p.origen.anio}
                </p>
                <h3 className="bk-slide__name">{p.nombre}</h3>
                <p className="bk-slide__sum">{p.resumen[lang]}</p>
                <div className="bk-slide__actions">
                  <a className="bk-btn bk-btn--ghost" href={p.demo} target="_blank" rel="noopener noreferrer">
                    {esp ? 'Ver demo en vivo' : 'Live demo'} ↗
                  </a>
                  <span className="bk-lock">
                    <LockIcon /> {esp ? 'Código para la comunidad' : 'Code for members'}
                  </span>
                </div>
              </div>
            </li>
          ))}
          <li className="bk-slide bk-slide--more">
            <p className="bk-slide__more">{esp ? 'Más proyectos en camino: uno nuevo cada semana.' : 'More projects coming: a new one every week.'}</p>
          </li>
        </ol>

        <div className="bk-slider__cta reveal">
          <a className="bk-btn bk-btn--primary" href={RUTAS.banco} onClick={alNavegar('banco')}>
            {esp ? 'Suscríbete y forma parte de mi comunidad' : 'Subscribe and join my community'}
          </a>
          <p className="bk-slider__cta-sub">
            {esp
              ? 'Recibe este y los demás proyectos de mi banco, adaptados para mi comunidad.'
              : 'Get this and every other project in my bank, adapted for my community.'}
          </p>
        </div>
      </div>
    </section>
  );
}
