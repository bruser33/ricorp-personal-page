import type { Lang } from '../i18n';

/* ============================================================================
 * BANCO DE PROYECTOS (SPEC-75) — catálogo público del front.
 * ============================================================================
 * Cada bloque es un proyecto del banco: aparece en el slider del inicio, en la
 * página pública /banco (con candado en el código) y, para suscriptores, en la
 * vista tipo Trayectoria con su post completo.
 *
 * OJO (RN-02 / AC-02): acá NO va el repositorio. La URL del repo privado vive
 * solo en el server (server/src/domain/bancoCatalog.js) y llega por
 * GET /api/banco/projects a quien tiene la suscripción activa. Agregar un
 * proyecto = un bloque acá + uno allá con el mismo `slug`.
 *
 * Rutas de imágenes y demo: relativas a `client/public` sin barra inicial
 * (igual que trayectoria.ts); la demo es una ruta del propio sitio.
 * ========================================================================== */

export type Localized = Record<Lang, string>;

export type PersonaBanco = {
  /** Quién lo usa (cajero, jefe de tienda, dueño…). */
  rol: Localized;
  /** Para qué lo usa, en una línea. */
  uso: Localized;
};

export type ProyectoBanco = {
  slug: string;
  nombre: string;
  /** Rubro / tipo de app, va bajo el título de la tarjeta. */
  etiqueta: Localized;
  /** Año en que nació y con qué stack. */
  origen: { anio: number; stack: string };
  /** Stack con el que se ve hoy. */
  stackHoy: string;
  /** Una línea para la tarjeta y la página pública. */
  resumen: Localized;
  /** Párrafos del post (solo suscriptores). */
  historia: Localized[];
  personas: PersonaBanco[];
  /** Demo en vivo (abierta para todos). */
  demo: string;
  portada: string;
  capturas: { src: string; alt: Localized }[];
};

export const BANCO: ProyectoBanco[] = [
  {
    slug: 'hambai-pos',
    nombre: 'Hambai POS',
    etiqueta: { esp: 'Punto de venta móvil', eng: 'Mobile point of sale' },
    origen: { anio: 2016, stack: 'Ionic + PHP' },
    stackHoy: 'MERN (MongoDB, Express, React, Node) · Atomic Design',
    resumen: {
      esp: 'Caja en el celular para minimarkets, botillerías y cafeterías: busca o escanea, agrega y cobra.',
      eng: 'A checkout on your phone for corner stores, liquor shops and cafés: search or scan, add and charge.',
    },
    historia: [
      {
        esp: 'Hambai POS nació en 2016 como app móvil en Ionic con un backend en PHP. Este proyecto lleva años en implementación y actualizaciones; así se ve hoy.',
        eng: 'Hambai POS was born in 2016 as an Ionic mobile app with a PHP backend. This project has been years in implementation and updates; this is how it looks today.',
      },
      {
        esp: 'Conserva su esencia —el azul Hambai, el buscador arriba, el código de barras, las compras y el pie de cobro— con una interfaz moderna: escaneo por cámara, servicio extra, vuelto automático, comprobante con neto e IVA y ventas del día.',
        eng: 'It keeps its essence —Hambai blue, search on top, barcode, purchases and the checkout footer— with a modern interface: camera scanning, extra service, automatic change, a receipt with net and VAT and daily sales.',
      },
      {
        esp: 'El código está ordenado con Atomic Design en el front y capas en el back, para que puedas adaptarlo a tu negocio sin romper lo que ya funciona.',
        eng: 'The code is organized with Atomic Design on the front and layers on the back, so you can adapt it to your business without breaking what already works.',
      },
    ],
    personas: [
      {
        rol: { esp: 'Cajero/a', eng: 'Cashier' },
        uso: { esp: 'Vende en el mesón desde el celular o una tablet.', eng: 'Sells at the counter from a phone or tablet.' },
      },
      {
        rol: { esp: 'Jefe/a de tienda', eng: 'Store manager' },
        uso: { esp: 'Controla precios, descuentos y el stock bajo.', eng: 'Keeps track of prices, discounts and low stock.' },
      },
      {
        rol: { esp: 'Dueño/a', eng: 'Owner' },
        uso: { esp: 'Revisa las ventas del día y por medio de pago.', eng: 'Reviews daily sales and totals by payment method.' },
      },
    ],
    demo: '/banco/hambai-pos/',
    portada: 'banco/capturas/hambai-pos/portada.webp',
    capturas: [
      { src: 'banco/capturas/hambai-pos/caja.webp', alt: { esp: 'Caja con buscador y código de barras', eng: 'Checkout with search and barcode' } },
      { src: 'banco/capturas/hambai-pos/ficha.webp', alt: { esp: 'Ficha del producto con descuento', eng: 'Product detail with discount' } },
      { src: 'banco/capturas/hambai-pos/cobro.webp', alt: { esp: 'Cobro en efectivo con vuelto', eng: 'Cash payment with change' } },
      { src: 'banco/capturas/hambai-pos/comprobante.webp', alt: { esp: 'Comprobante con neto e IVA', eng: 'Receipt with net and VAT' } },
      { src: 'banco/capturas/hambai-pos/ventas.webp', alt: { esp: 'Ventas del día', eng: 'Daily sales' } },
    ],
  },
];

/** Ruta pública de un asset de `client/public` (respeta el base path del build). */
export function assetBanco(ruta: string): string {
  if (/^(https?:)?\/\//.test(ruta) || ruta.startsWith('/')) return ruta;
  return import.meta.env.BASE_URL + ruta;
}
