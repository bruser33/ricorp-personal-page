import type { Lang } from '../i18n';

/* Planes de Ricorp Lab (SPEC-67 §5, ajustada por SPEC-71). Cada plan tiene dos
   rieles de cobro, ambos a nombre de Pedro Rico persona natural:
   - Chile (CLP): Planes de suscripción de Mercado Pago. Precio fijo en pesos
     (`priceCLP`), que DEBE coincidir con el monto del plan en MP (RN-03).
   - Extranjero (USD): checkout de Whop (`priceUSD`, igual al plan de Whop).
   Las URLs de checkout NO se escriben acá: llegan por variables de entorno del
   build (VITE_MP_URL_* y VITE_WHOP_URL_*). Sin URL válida, ese botón de ese
   riel se muestra con «Próximamente» deshabilitado (RN-04). */

export type LabPlanId = 'acceso' | 'pro' | 'impl';

export type Localized = Record<Lang, string>;

/** Riel de cobro: Chile (Mercado Pago, CLP) o extranjero (Whop, USD). */
export type LabOrigin = 'cl' | 'intl';

export type LabPlan = {
  id: LabPlanId;
  name: Localized;
  priceUSD: number;
  /** Precio mensual fijo en pesos chilenos (plan de Mercado Pago). */
  priceCLP: number;
  /** Texto de los beneficios, en orden. */
  benefits: Localized[];
  /** Plan resaltado en la grilla. */
  featured?: boolean;
  /** Checkout de Whop, o null si la variable de entorno no está puesta. */
  whopCheckoutUrl: string | null;
  /** Link del plan de suscripción de Mercado Pago, o null si no está puesto. */
  mpCheckoutUrl: string | null;
};

type WhopEnvVar = 'VITE_WHOP_URL_ACCESO' | 'VITE_WHOP_URL_PRO' | 'VITE_WHOP_URL_IMPL';
type MpEnvVar = 'VITE_MP_URL_ACCESO' | 'VITE_MP_URL_PRO' | 'VITE_MP_URL_IMPL';

type PlanDef = Omit<LabPlan, 'whopCheckoutUrl' | 'mpCheckoutUrl'> & {
  envVar: WhopEnvVar;
  mpEnvVar: MpEnvVar;
};

/* Precios CLP propuestos en SPEC-71 §2.4 (≈ $950 por dólar, terminados en
   990). Pendientes de confirmación de Pedro (B-01). */
const PLANS: PlanDef[] = [
  {
    id: 'acceso',
    envVar: 'VITE_WHOP_URL_ACCESO',
    mpEnvVar: 'VITE_MP_URL_ACCESO',
    name: { esp: 'Acceso', eng: 'Access' },
    priceUSD: 19,
    priceCLP: 17_990,
    benefits: [
      { esp: 'Banco completo de proyectos y su código', eng: 'Full bank of projects and their code' },
      { esp: '1 proyecto nuevo cada semana', eng: '1 new project every week' },
    ],
  },
  {
    id: 'pro',
    envVar: 'VITE_WHOP_URL_PRO',
    mpEnvVar: 'VITE_MP_URL_PRO',
    name: { esp: 'Pro', eng: 'Pro' },
    priceUSD: 59,
    priceCLP: 55_990,
    featured: true,
    benefits: [
      { esp: 'Todo lo de Acceso', eng: 'Everything in Access' },
      { esp: 'Vota y propone las próximas ideas', eng: 'Vote on and pitch the next ideas' },
      { esp: 'Comunidad privada', eng: 'Private community' },
    ],
  },
  {
    id: 'impl',
    envVar: 'VITE_WHOP_URL_IMPL',
    mpEnvVar: 'VITE_MP_URL_IMPL',
    name: { esp: 'Implementación', eng: 'Implementation' },
    priceUSD: 299,
    priceCLP: 284_990,
    benefits: [
      { esp: 'Todo lo de Pro', eng: 'Everything in Pro' },
      {
        esp: 'Horas de ayuda al mes para montar el sistema en tu negocio',
        eng: 'Monthly hours of help to set the system up in your business',
      },
    ],
  },
];

/* Solo se acepta https: una variable mal puesta (vacía, con espacios o con otro
   esquema) deja el plan en «Próximamente» en vez de armar un link roto. */
function checkoutUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

/** Planes con sus dos checkouts leídos de las variables de entorno del build. */
/* Solo las 6 variables de checkout, leídas por nombre: así el build no copia
   al bundle otras VITE_* que existan en el entorno. */
function checkoutEnv(): Record<string, unknown> {
  return {
    VITE_WHOP_URL_ACCESO: import.meta.env.VITE_WHOP_URL_ACCESO,
    VITE_WHOP_URL_PRO: import.meta.env.VITE_WHOP_URL_PRO,
    VITE_WHOP_URL_IMPL: import.meta.env.VITE_WHOP_URL_IMPL,
    VITE_MP_URL_ACCESO: import.meta.env.VITE_MP_URL_ACCESO,
    VITE_MP_URL_PRO: import.meta.env.VITE_MP_URL_PRO,
    VITE_MP_URL_IMPL: import.meta.env.VITE_MP_URL_IMPL,
  };
}

export function getLabPlans(env: Record<string, unknown> = checkoutEnv()): LabPlan[] {
  return PLANS.map(({ envVar, mpEnvVar, ...plan }) => ({
    ...plan,
    whopCheckoutUrl: checkoutUrl(env[envVar]),
    mpCheckoutUrl: checkoutUrl(env[mpEnvVar]),
  }));
}

/** Pesos chilenos con punto de miles: 17990 → "$17.990". Sin depender del ICU. */
export function formatCLP(amount: number): string {
  return `$${Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

const CHILE_TIME_ZONES = new Set([
  'America/Santiago',
  'America/Punta_Arenas',
  'Pacific/Easter',
  'Chile/Continental',
  'Chile/EasterIsland',
]);

/* Zonas genéricas que reportan los navegadores con protección de privacidad
   (Tor, Firefox resistFingerprinting): no dicen nada del país → se tratan
   como si no hubiera zona horaria (default Chile, RN-05). */
const GENERIC_TIME_ZONE = /^(UTC|GMT|Etc\/.*)$/i;

type OriginSignals = { timeZone: string | undefined; languages: readonly string[] };

function readSignals(): OriginSignals {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const languages = nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : [];
  return { timeZone, languages };
}

/* Valor inicial del selector (SPEC-71 §2.3): Chile si la zona horaria es
   chilena o el idioma es es-CL; extranjero si se detectó otra cosa; y Chile
   (opción principal, RN-05) si la detección falla o no trae zona horaria. */
export function detectOrigin(signals?: OriginSignals): LabOrigin {
  let s: OriginSignals;
  try {
    s = signals ?? readSignals();
  } catch {
    return 'cl';
  }
  if (s.timeZone && CHILE_TIME_ZONES.has(s.timeZone)) return 'cl';
  if (s.languages.some((l) => l.toLowerCase() === 'es-cl')) return 'cl';
  return s.timeZone && !GENERIC_TIME_ZONE.test(s.timeZone) ? 'intl' : 'cl';
}
