import { useMemo, useState } from 'react';
import { useLang, type Lang } from '../i18n';
import { detectOrigin, formatCLP, getLabPlans, type LabOrigin, type LabPlan } from '../data/labPlans';
import { Footline } from './Footline';
import './Lab.css';

/* Página pública de planes de Ricorp Lab (ricorp.cl/lab), SPEC-71. Dos rieles
   por plan, ambos cobrados por Pedro Rico persona natural:
   - Chile (CLP): Mercado Pago, opción principal (RN-05).
   - Extranjero (USD): Whop.
   Un selector arriba de la grilla elige el riel; cada CTA abre el checkout de
   ese riel en otra pestaña y, si el build no trae su URL, queda en
   «Próximamente». Los textos viven acá (no en i18n.tsx) porque son contenido
   de esta sola página. Nunca nombran a "Ricorp SpA" ni prometen factura (RN-06). */
const COPY: Record<Lang, Record<string, string>> = {
  esp: {
    titleAccent: 'Ricorp Lab',
    title: 'todo mi banco de proyectos, cada semana algo nuevo',
    sub: 'Código real de proyectos reales. Elige cómo quieres entrar.',
    perMonth: '/mes',
    subscribe_cl: 'Suscribirme con Mercado Pago',
    subscribe_intl: 'Suscribirme con Whop',
    soon: 'Próximamente',
    featured: 'Recomendado',
    originLabel: '¿Desde dónde pagas?',
    origin_cl: 'Pago desde Chile (CLP)',
    origin_intl: 'Desde el extranjero (USD)',
    originHint: '¿Tienes tarjeta extranjera? Elige "Desde el extranjero".',
    note_cl:
      'Cobra Pedro Rico (ricorp.cl) mediante Mercado Pago, en pesos chilenos: paga con tarjeta de crédito, Redcompra o saldo de Mercado Pago. Recibes una boleta de honorarios electrónica y el acceso llega a tu correo en hasta 1 día hábil.',
    note_intl:
      'Pagos procesados por Whop (tarjeta internacional). Precios en USD. Whop te envía el recibo y el acceso es inmediato.',
    faqTitle: 'Preguntas frecuentes',
    q1: '¿Puedo cancelar cuando quiera?',
    a1: 'Sí, sin permanencia. Si pagaste con Mercado Pago, cancelas desde «Suscripciones» en tu cuenta o app de Mercado Pago; si pagaste con Whop, desde tu cuenta de Whop. Mantienes el acceso hasta el final del mes ya pagado.',
    q2: '¿Qué recibo al suscribirme?',
    a2: 'Acceso al banco de proyectos con su código y un proyecto nuevo cada semana. En Pro, además, votas ideas y entras a la comunidad privada; en Implementación, horas de ayuda para montarlo en tu negocio.',
    q3: '¿Cómo pago?',
    a3: 'Desde Chile, en pesos con Mercado Pago: tarjeta de crédito, Redcompra o saldo de Mercado Pago. Desde el extranjero, en dólares con tarjeta internacional en el checkout de Whop. Elige tu caso en el selector sobre los planes.',
    q4: '¿Quién cobra y qué comprobante recibo?',
    a4: 'Cobra Pedro Rico (ricorp.cl), como persona natural. Por Mercado Pago recibes una boleta de honorarios electrónica por cada cobro mensual; no se emite factura. Si tu empresa es agente retenedor, ella hace la retención. Por Whop, Whop cobra como vendedor registrado y te envía su recibo. Si necesitas otro documento, escríbeme desde Contacto.',
    q5: '¿Cuándo recibo el acceso?',
    a5: 'Con Whop, al instante. Con Mercado Pago, te lo envío a tu correo en hasta 1 día hábil después del primer cobro.',
    q6: '¿Hay reembolsos?',
    a6: 'Cada plan se renueva solo cada mes. No se reembolsa el mes en curso, salvo un error de cobro: en ese caso escríbeme desde Contacto.',
  },
  eng: {
    titleAccent: 'Ricorp Lab',
    title: 'my whole project bank, something new every week',
    sub: 'Real code from real projects. Pick how you want in.',
    perMonth: '/mo',
    subscribe_cl: 'Subscribe with Mercado Pago',
    subscribe_intl: 'Subscribe with Whop',
    soon: 'Coming soon',
    featured: 'Recommended',
    originLabel: 'Where are you paying from?',
    origin_cl: 'Paying from Chile (CLP)',
    origin_intl: 'Paying from abroad (USD)',
    originHint: 'Have a card issued outside Chile? Choose "Paying from abroad".',
    note_cl:
      'Charged by Pedro Rico (ricorp.cl) through Mercado Pago, in Chilean pesos: pay with a credit card, Redcompra or your Mercado Pago balance. You get an electronic fee receipt (boleta de honorarios) and access arrives by email within 1 business day.',
    note_intl:
      'Payments processed by Whop (international card). Prices in USD. Whop sends you the receipt and access is instant.',
    faqTitle: 'FAQ',
    q1: 'Can I cancel anytime?',
    a1: 'Yes, no lock-in. If you paid with Mercado Pago, cancel from "Subscriptions" in your Mercado Pago account or app; if you paid with Whop, from your Whop account. You keep access until the end of the month you already paid.',
    q2: 'What do I get when I subscribe?',
    a2: 'Access to the project bank with its code and a new project every week. Pro adds voting on ideas and the private community; Implementation adds hours of help to set it up in your business.',
    q3: 'How do I pay?',
    a3: 'From Chile, in pesos with Mercado Pago: credit card, Redcompra or Mercado Pago balance. From abroad, in US dollars with an international card at the Whop checkout. Pick your case in the selector above the plans.',
    q4: 'Who charges me and what receipt do I get?',
    a4: 'Pedro Rico (ricorp.cl) charges you, as an individual. With Mercado Pago you get an electronic fee receipt (boleta de honorarios) for every monthly charge; no invoice is issued. If your company is a withholding agent, it handles the withholding. With Whop, Whop charges as the merchant of record and sends you its receipt. If you need another document, write to me from Contact.',
    q5: 'When do I get access?',
    a5: 'With Whop, instantly. With Mercado Pago, I email it to you within 1 business day after the first charge.',
    q6: 'Are there refunds?',
    a6: 'Every plan renews automatically each month. The current month is not refunded, except for a billing error: in that case write to me from Contact.',
  },
};

const FAQ = ['1', '2', '3', '4', '5', '6'] as const;
const ORIGINS: LabOrigin[] = ['cl', 'intl'];

function checkoutOf(plan: LabPlan, origin: LabOrigin) {
  return origin === 'cl' ? plan.mpCheckoutUrl : plan.whopCheckoutUrl;
}

export function Lab() {
  const { lang } = useLang();
  const c = COPY[lang];
  const plans = useMemo(() => getLabPlans(), []);
  // Valor inicial por zona horaria/idioma; no se guarda entre visitas (asunción 9).
  const [origin, setOrigin] = useState<LabOrigin>(() => detectOrigin());

  return (
    <section id="lab" className="lab">
      <div className="container lab-inner">
        <header className="lab-hero">
          <h1 className="lab-hero__title">
            <span className="gradient-text">{c.titleAccent}</span>
            <span className="lab-hero__dash"> — </span>
            <span>{c.title}</span>
          </h1>
          <p className="lab-hero__sub">{c.sub}</p>
        </header>

        <div className="lab-origin-wrap">
          <div className="lab-origin" role="group" aria-label={c.originLabel}>
            {ORIGINS.map((o) => (
              <button
                key={o}
                type="button"
                className={`lab-origin__btn${origin === o ? ' is-active' : ''}`}
                aria-pressed={origin === o}
                onClick={() => setOrigin(o)}
              >
                {c[`origin_${o}`]}
              </button>
            ))}
          </div>
          <p className="lab-origin__hint">{c.originHint}</p>
        </div>

        <ul className="lab-plans" role="list">
          {plans.map((plan) => {
            const url = checkoutOf(plan, origin);
            return (
              <li key={plan.id} className={`lab-plan${plan.featured ? ' lab-plan--featured' : ''}`}>
                {plan.featured && <span className="lab-plan__badge">{c.featured}</span>}
                <h2 className="lab-plan__name">{plan.name[lang]}</h2>
                <div className="lab-plan__pricing">
                  <p className="lab-plan__price">
                    <span className="lab-plan__amount">
                      {origin === 'cl' ? formatCLP(plan.priceCLP) : `US$${plan.priceUSD}`}
                    </span>
                    <span className="lab-plan__period">{c.perMonth}</span>
                  </p>
                  {origin === 'cl' && <p className="lab-plan__ref">≈ US${plan.priceUSD}</p>}
                </div>
                <ul className="lab-plan__benefits">
                  {plan.benefits.map((b) => (
                    <li key={b.esp}>{b[lang]}</li>
                  ))}
                </ul>
                {url ? (
                  <a className="lab-plan__cta" href={url} target="_blank" rel="noopener noreferrer">
                    {c[`subscribe_${origin}`]}
                  </a>
                ) : (
                  <button className="lab-plan__cta lab-plan__cta--soon" type="button" disabled>
                    {c.soon}
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        <p className="lab-note">{c[`note_${origin}`]}</p>

        <section className="lab-faq" aria-labelledby="lab-faq-title">
          <h2 id="lab-faq-title" className="lab-faq__title">
            {c.faqTitle}
          </h2>
          {FAQ.map((n) => (
            <details key={n} className="lab-faq__item">
              <summary>{c[`q${n}`]}</summary>
              <p>{c[`a${n}`]}</p>
            </details>
          ))}
        </section>
      </div>
      <Footline />
    </section>
  );
}
