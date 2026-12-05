import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Lab } from './Lab';
import { LanguageProvider, type Lang } from '../i18n';
import { detectOrigin, formatCLP, getLabPlans } from '../data/labPlans';

/* Página de planes Ricorp Lab (SPEC-71): dos rieles por plan, Mercado Pago
   (Chile, CLP) y Whop (extranjero, USD). El LanguageProvider lee el idioma de
   localStorage y el origen inicial sale de la zona horaria del navegador. */
const WHOP_VARS = ['VITE_WHOP_URL_ACCESO', 'VITE_WHOP_URL_PRO', 'VITE_WHOP_URL_IMPL'] as const;
const MP_VARS = ['VITE_MP_URL_ACCESO', 'VITE_MP_URL_PRO', 'VITE_MP_URL_IMPL'] as const;

const MP_URLS = {
  VITE_MP_URL_ACCESO: 'https://www.mercadopago.cl/subscriptions/checkout?preapproval_plan_id=acc',
  VITE_MP_URL_PRO: 'https://www.mercadopago.cl/subscriptions/checkout?preapproval_plan_id=pro',
  VITE_MP_URL_IMPL: 'https://www.mercadopago.cl/subscriptions/checkout?preapproval_plan_id=impl',
} as const;
const WHOP_URLS = {
  VITE_WHOP_URL_ACCESO: 'https://whop.com/checkout/plan_acc',
  VITE_WHOP_URL_PRO: 'https://whop.com/checkout/plan_pro',
  VITE_WHOP_URL_IMPL: 'https://whop.com/checkout/plan_impl',
} as const;

let lang: Lang = 'esp';

/* Simula la zona horaria del navegador sin romper el resto de Intl. */
function mockTimeZone(timeZone: string) {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (
    this: Intl.DateTimeFormat,
  ) {
    return { ...real.call(this), timeZone };
  });
}

function setEnv(vars: Record<string, string>) {
  for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
}

function render() {
  return renderToStaticMarkup(
    <LanguageProvider>
      <Lab />
    </LanguageProvider>,
  );
}

/* Los <a>/<button> de CTA de cada tarjeta, en orden. */
function ctas(html: string) {
  return html.match(/<(a|button)[^>]*class="lab-plan__cta[^"]*"[^>]*>[^<]*<\/(a|button)>/g) ?? [];
}

/* Texto visible (sin etiquetas) para las reglas de redacción. */
function text(html: string) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');
}

function amounts(html: string) {
  return (html.match(/class="lab-plan__amount">[^<]*</g) ?? []).map((s) => s.slice(s.indexOf('>') + 1, -1));
}

beforeEach(() => {
  lang = 'esp';
  vi.stubGlobal('localStorage', { getItem: () => lang, setItem: () => {} });
  vi.stubGlobal('navigator', { language: 'en-US', languages: ['en-US'] });
  for (const v of [...WHOP_VARS, ...MP_VARS]) vi.stubEnv(v, '');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/* AC-09: el comportamiento previo de Whop se conserva con el origen extranjero. */
describe('Lab · riel Whop (origen extranjero)', () => {
  beforeEach(() => mockTimeZone('Europe/Madrid'));

  it('muestra 3 planes con sus precios en USD', () => {
    const html = render();
    expect(html.match(/class="lab-plan[ "]/g) ?? []).toHaveLength(3);
    for (const name of ['Acceso', 'Pro', 'Implementación']) expect(html).toContain(name);
    for (const price of ['US$19', 'US$59', 'US$299']) expect(html).toContain(price);
    expect(html).toContain('Pagos procesados por Whop (tarjeta internacional). Precios en USD.');
  });

  it('sin URL de Whop el botón dice «Próximamente» y está deshabilitado', () => {
    const buttons = ctas(render());
    expect(buttons).toHaveLength(3);
    for (const b of buttons) {
      expect(b).toMatch(/^<button/);
      expect(b).toContain('disabled');
      expect(b).toContain('Próximamente');
      expect(b).not.toContain('href');
    }
  });

  it('con URL de Whop el CTA abre ese checkout en una pestaña nueva', () => {
    vi.stubEnv('VITE_WHOP_URL_PRO', 'https://whop.com/checkout/plan_pro123');
    const [acceso, pro, impl] = ctas(render());
    expect(pro).toMatch(/^<a/);
    expect(pro).toContain('href="https://whop.com/checkout/plan_pro123"');
    expect(pro).toContain('target="_blank"');
    expect(pro).toMatch(/rel="[^"]*noopener[^"]*"/);
    expect(pro).toContain('Suscribirme con Whop');
    // Los otros siguen sin URL: no se inventa ninguna.
    expect(acceso).toMatch(/^<button[^>]*disabled/);
    expect(impl).toMatch(/^<button[^>]*disabled/);
  });

  it('ignora URLs que no son https (no arma un link roto o peligroso)', () => {
    vi.stubEnv('VITE_WHOP_URL_ACCESO', 'javascript:alert(1)');
    vi.stubEnv('VITE_WHOP_URL_IMPL', '   ');
    vi.stubEnv('VITE_MP_URL_PRO', 'http://www.mercadopago.cl/x');
    vi.stubEnv('VITE_MP_URL_IMPL', 'no es url');
    const plans = getLabPlans();
    expect(plans.find((p) => p.id === 'acceso')?.whopCheckoutUrl).toBeNull();
    expect(plans.find((p) => p.id === 'impl')?.whopCheckoutUrl).toBeNull();
    expect(plans.find((p) => p.id === 'pro')?.mpCheckoutUrl).toBeNull();
    expect(plans.find((p) => p.id === 'impl')?.mpCheckoutUrl).toBeNull();
  });
});

/* AC-01: con las 6 variables, cada origen apunta a su propio checkout. */
describe('Lab · AC-01 CTA por riel', () => {
  beforeEach(() => setEnv({ ...MP_URLS, ...WHOP_URLS }));

  it('Chile: los 3 CTA van a Mercado Pago en pestaña nueva', () => {
    mockTimeZone('America/Santiago');
    const list = ctas(render());
    expect(list).toHaveLength(3);
    Object.values(MP_URLS).forEach((url, i) => {
      const a = list[i];
      expect(a).toMatch(/^<a/);
      expect(a).toContain(`href="${url.replace(/&/g, '&amp;')}"`);
      expect(a).toContain('target="_blank"');
      expect(a).toMatch(/rel="[^"]*noopener[^"]*"/);
      expect(a).toContain('Suscribirme con Mercado Pago');
    });
  });

  it('extranjero: los 3 CTA van a Whop', () => {
    mockTimeZone('Europe/Madrid');
    const list = ctas(render());
    expect(list).toHaveLength(3);
    Object.values(WHOP_URLS).forEach((url, i) => {
      expect(list[i]).toContain(`href="${url}"`);
      expect(list[i]).toContain('Suscribirme con Whop');
    });
  });

  it('extranjero en inglés: «Subscribe with Whop»', () => {
    lang = 'eng';
    mockTimeZone('Europe/Madrid');
    for (const a of ctas(render())) expect(a).toContain('Subscribe with Whop');
  });
});

/* AC-02: cada riel es independiente. */
describe('Lab · AC-02 «Próximamente» por riel', () => {
  it('sin URLs de MP, Chile queda en «Próximamente» y Whop sigue activo', () => {
    setEnv(WHOP_URLS);
    vi.stubEnv('VITE_MP_URL_PRO', 'ftp://x');
    mockTimeZone('America/Santiago');
    const cl = ctas(render());
    expect(cl).toHaveLength(3);
    for (const b of cl) {
      expect(b).toMatch(/^<button[^>]*disabled/);
      expect(b).toContain('Próximamente');
      expect(b).not.toContain('href');
    }
    vi.restoreAllMocks();
    mockTimeZone('Europe/Madrid');
    for (const a of ctas(render())) expect(a).toMatch(/^<a[^>]*href="https:\/\/whop\.com/);
  });

  it('sin URLs de Whop, el extranjero queda en «Coming soon» y MP sigue activo', () => {
    setEnv(MP_URLS);
    lang = 'eng';
    mockTimeZone('Europe/Madrid');
    const intl = ctas(render());
    expect(intl).toHaveLength(3);
    for (const b of intl) {
      expect(b).toMatch(/^<button[^>]*disabled/);
      expect(b).toContain('Coming soon');
      expect(b).not.toContain('href');
    }
    vi.restoreAllMocks();
    mockTimeZone('America/Santiago');
    for (const a of ctas(render())) expect(a).toMatch(/^<a[^>]*href="https:\/\/www\.mercadopago\.cl/);
  });
});

/* AC-03: precios por riel. */
describe('Lab · AC-03 precios', () => {
  it('formatea CLP a la chilena', () => {
    expect(formatCLP(17990)).toBe('$17.990');
    expect(formatCLP(284990)).toBe('$284.990');
    expect(formatCLP(990)).toBe('$990');
    expect(formatCLP(1234567)).toBe('$1.234.567');
  });

  it('los precios CLP de labPlans son los de la spec (B-01)', () => {
    expect(getLabPlans().map((p) => p.priceCLP)).toEqual([17990, 55990, 284990]);
  });

  it('Chile: precio CLP con «/mes» y «≈ US$» de referencia', () => {
    mockTimeZone('America/Santiago');
    const html = render();
    expect(amounts(html)).toEqual(['$17.990', '$55.990', '$284.990']);
    expect(html.match(/class="lab-plan__period">\/mes</g) ?? []).toHaveLength(3);
    for (const usd of [19, 59, 299]) expect(html).toContain(`≈ US$${usd}`);
  });

  it('extranjero: precio en USD, sin CLP', () => {
    lang = 'eng';
    mockTimeZone('Europe/Madrid');
    const html = render();
    expect(amounts(html)).toEqual(['US$19', 'US$59', 'US$299']);
    expect(html.match(/class="lab-plan__period">\/mo</g) ?? []).toHaveLength(3);
    expect(html).not.toContain('$17.990');
    expect(html).not.toContain('≈');
  });
});

/* AC-04: selector de origen. */
describe('Lab · AC-04 selector de origen', () => {
  const group = (html: string) =>
    html.match(/<div class="lab-origin" role="group"[^>]*>[\s\S]*?<\/div>/)?.[0] ?? '';

  it('detecta el origen por zona horaria o idioma; ante la duda, Chile', () => {
    expect(detectOrigin({ timeZone: 'America/Santiago', languages: ['en-US'] })).toBe('cl');
    expect(detectOrigin({ timeZone: 'America/Punta_Arenas', languages: [] })).toBe('cl');
    expect(detectOrigin({ timeZone: 'Europe/Madrid', languages: ['es-CL'] })).toBe('cl');
    expect(detectOrigin({ timeZone: 'Europe/Madrid', languages: ['es-ES'] })).toBe('intl');
    expect(detectOrigin({ timeZone: undefined, languages: [] })).toBe('cl');
  });

  it('si leer la zona horaria falla, el valor inicial es Chile', () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(() => {
      throw new Error('sin Intl');
    });
    expect(detectOrigin()).toBe('cl');
  });

  it('valor inicial Chile con America/Santiago: Chile primero y presionado', () => {
    mockTimeZone('America/Santiago');
    const g = group(render());
    expect(g).toContain('aria-label="¿Desde dónde pagas?"');
    const buttons = g.match(/<button[^>]*>[^<]*<\/button>/g) ?? [];
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toContain('Pago desde Chile (CLP)');
    expect(buttons[0]).toContain('aria-pressed="true"');
    expect(buttons[0]).toContain('type="button"');
    expect(buttons[1]).toContain('Desde el extranjero (USD)');
    expect(buttons[1]).toContain('aria-pressed="false"');
  });

  it('valor inicial extranjero con Europe/Madrid, etiquetas en inglés', () => {
    lang = 'eng';
    mockTimeZone('Europe/Madrid');
    const g = group(render());
    expect(g).toContain('aria-label="Where are you paying from?"');
    const buttons = g.match(/<button[^>]*>[^<]*<\/button>/g) ?? [];
    expect(buttons[0]).toContain('Paying from Chile (CLP)');
    expect(buttons[0]).toContain('aria-pressed="false"');
    expect(buttons[1]).toContain('Paying from abroad (USD)');
    expect(buttons[1]).toContain('aria-pressed="true"');
  });

  it('bajo el selector avisa qué hacer con tarjeta extranjera', () => {
    mockTimeZone('America/Santiago');
    expect(text(render())).toContain('¿Tienes tarjeta extranjera? Elige "Desde el extranjero".');
    lang = 'eng';
    expect(text(render())).toContain('Have a card issued outside Chile? Choose "Paying from abroad".');
  });
});

/* AC-05: quién cobra y qué comprobante recibe el cliente. */
describe('Lab · AC-05 textos', () => {
  const note = (html: string) => text(html.match(/<p class="lab-note">[\s\S]*?<\/p>/)?.[0] ?? '');
  const cases: [Lang, string][] = [
    ['esp', 'America/Santiago'],
    ['esp', 'Europe/Madrid'],
    ['eng', 'America/Santiago'],
    ['eng', 'Europe/Madrid'],
  ];

  it.each(cases)('%s / %s: nunca «Ricorp SpA» ni «factura» (salvo para decir que no se emite)', (l, tz) => {
    lang = l;
    mockTimeZone(tz);
    const t = text(render()).replace(/no se emite factura/gi, '');
    expect(t).not.toMatch(/ricorp\s*spa/i);
    expect(t).not.toMatch(/factura/i);
    expect(t).not.toMatch(/\bRUT\b/);
  });

  it('Chile (ES): cobra Pedro Rico vía Mercado Pago, medios, boleta y acceso en 1 día hábil', () => {
    mockTimeZone('America/Santiago');
    const n = note(render());
    expect(n).toMatch(/Pedro Rico \(ricorp\.cl\)/);
    expect(n).toMatch(/Mercado Pago/);
    expect(n).toMatch(/tarjeta de crédito/);
    expect(n).toMatch(/Redcompra/);
    expect(n).toMatch(/saldo de Mercado Pago/);
    expect(n).toMatch(/boleta de honorarios electrónica/);
    expect(n).toMatch(/1 día hábil/);
  });

  it('Chile (EN): mismo contenido en inglés', () => {
    lang = 'eng';
    mockTimeZone('America/Santiago');
    const n = note(render());
    expect(n).toMatch(/Pedro Rico \(ricorp\.cl\)/);
    expect(n).toMatch(/Mercado Pago/);
    expect(n).toMatch(/credit card/);
    expect(n).toMatch(/Redcompra/);
    expect(n).toMatch(/Mercado Pago balance/);
    expect(n).toMatch(/electronic fee receipt/);
    expect(n).toMatch(/1 business day/);
  });

  it.each(['esp', 'eng'] as Lang[])('extranjero (%s): tarjeta internacional en Whop, USD y recibo de Whop', (l) => {
    lang = l;
    mockTimeZone('Europe/Madrid');
    const n = note(render());
    expect(n).toMatch(/Whop/);
    expect(n).toMatch(l === 'esp' ? /tarjeta internacional/ : /international card/);
    expect(n).toMatch(/USD/);
    expect(n).toMatch(l === 'esp' ? /Whop te envía el recibo/ : /Whop sends you the receipt/);
  });

  it.each(['esp', 'eng'] as Lang[])('FAQ (%s) explica cómo cancelar en cada riel', (l) => {
    lang = l;
    mockTimeZone('America/Santiago');
    const faq = text(render().match(/<section class="lab-faq"[\s\S]*?<\/section>/)?.[0] ?? '');
    expect(faq).toMatch(l === 'esp' ? /Mercado Pago.*Suscripciones/ : /Mercado Pago.*Subscriptions/);
    expect(faq).toMatch(l === 'esp' ? /cuenta de Whop/ : /Whop account/);
  });
});

describe('detectOrigin · zonas chilenas extra y zonas genéricas (code review)', () => {
  it('Isla de Pascua y alias Chile/* cuentan como Chile', () => {
    for (const tz of ['Pacific/Easter', 'Chile/Continental', 'Chile/EasterIsland']) {
      expect(detectOrigin({ timeZone: tz, languages: ['es-419'] })).toBe('cl');
    }
  });
  it('UTC/GMT/Etc/* (privacidad) → Chile por defecto (RN-05)', () => {
    for (const tz of ['UTC', 'GMT', 'Etc/UTC', 'Etc/GMT+3']) {
      expect(detectOrigin({ timeZone: tz, languages: ['en-US'] })).toBe('cl');
    }
  });
  it('una zona real extranjera sigue siendo extranjero', () => {
    expect(detectOrigin({ timeZone: 'Europe/Madrid', languages: ['en-US'] })).toBe('intl');
  });
});
