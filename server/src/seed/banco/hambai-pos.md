Este proyecto nació en 2016 como una app móvil hecha con Ionic y PHP, pensada para que un minimarket cobrara desde el celular sin comprar una caja registradora. Lleva años en implementación y actualizaciones; así se ve hoy: el mismo flujo de siempre —buscar o escanear, agregar, cobrar—, el azul Hambai y las etiquetas amarillas de precio, ahora sobre un stack MERN con TypeScript, una arquitectura por capas en el servidor y Atomic Design en la interfaz.

En este post te cuento para quién es, cómo está organizado el código por dentro y por qué tomé cada decisión, con fragmentos reales del repositorio.

## Para quién es

Hambai POS es para negocios que venden en mesón: minimarkets, botillerías, cafeterías y emprendimientos de feria. Tiene tres personas, y cada una ve solo lo que necesita (el servidor responde 403 si el rol no corresponde):

- **Cajero o cajera.** Vende desde el celular o una tablet: busca por nombre o escanea el código de barras con la cámara, arma el carrito sin pasarse del stock, agrega un servicio extra (delivery, bolsa) y cobra en efectivo con vuelto, débito, crédito o transferencia. Entrega un comprobante con neto e IVA.
- **Jefe o jefa de tienda.** Revisa las ventas del día, el ticket promedio, el total por medio de pago y los productos con stock bajo. Administra el catálogo: crea productos, cambia precios y descuentos.
- **Dueño o dueña.** Ve el resumen del día y gestiona a su equipo: quién es cajero y quién es jefe.

<figure class="bk-figure bk-figure--row">
  <img src="/banco/capturas/hambai-pos/caja.webp" alt="Caja con buscador, código de barras y productos" loading="lazy">
  <img src="/banco/capturas/hambai-pos/ficha.webp" alt="Ficha del producto con precio tachado y descuento" loading="lazy">
  <img src="/banco/capturas/hambai-pos/cobro.webp" alt="Cobro en efectivo con cálculo del vuelto" loading="lazy">
  <img src="/banco/capturas/hambai-pos/comprobante.webp" alt="Comprobante con neto, IVA 19 % y total" loading="lazy">
  <figcaption>La caja en el celular: buscar o escanear, ver la ficha, cobrar con vuelto y entregar el comprobante.</figcaption>
</figure>

## La arquitectura en una imagen

El repositorio es un monorepo con dos paquetes en TypeScript estricto: `client/` (React 19 + Vite) y `server/` (Node 20 + Express + Mongoose). La regla que lo ordena todo es simple: **cada capa solo conoce a la de abajo**.

<figure class="bk-figure">
<svg class="bk-diagram" viewBox="0 0 880 430" role="img" aria-label="Capas de Hambai POS: el cliente React (páginas, templates, organismos, moléculas, átomos y hooks) llama por HTTP al servidor Express, que va de routes a controllers, services, repositories y models; los services usan el dominio puro y las estrategias de medio de pago." xmlns="http://www.w3.org/2000/svg">
<defs><marker id="bk-ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#9aa0ff"/></marker></defs>
<g font-family="inherit" font-size="15" fill="#e3e3e3">
<rect x="10" y="10" width="300" height="410" rx="18" fill="#1b1b22" stroke="#3a3a48"/>
<text x="30" y="40" font-weight="700" fill="#9aa0ff">client · React</text>
<g fill="#28282e" stroke="#4b4bff"><rect x="30" y="58" width="260" height="38" rx="10"/><rect x="30" y="106" width="260" height="38" rx="10"/><rect x="30" y="154" width="260" height="38" rx="10"/><rect x="30" y="202" width="260" height="38" rx="10"/><rect x="30" y="250" width="260" height="38" rx="10"/></g>
<text x="46" y="82">pages · CajaPage, VentasPage</text>
<text x="46" y="130">templates · PosLayout</text>
<text x="46" y="178">organisms · CartPanel, ProductGrid</text>
<text x="46" y="226">molecules · ProductCard, QtyStepper</text>
<text x="46" y="274">atoms · PriceTag, Button, Badge</text>
<rect x="30" y="314" width="260" height="88" rx="10" fill="#22223a" stroke="#6e44a4"/>
<text x="46" y="340">hooks por caso de uso</text>
<text x="46" y="362" font-size="13" fill="#b9b9c8">useCart · useCatalog · useCheckout</text>
<text x="46" y="384" font-size="13" fill="#b9b9c8">React Query = estado del servidor</text>
<path d="M312 215 H382" stroke="#9aa0ff" stroke-width="2" marker-end="url(#bk-ar)"/>
<text x="318" y="204" font-size="12" fill="#b9b9c8">HTTP · JSON</text>
<text x="318" y="236" font-size="12" fill="#b9b9c8">cookie httpOnly</text>
<rect x="390" y="10" width="480" height="410" rx="18" fill="#1b1b22" stroke="#3a3a48"/>
<text x="410" y="40" font-weight="700" fill="#9aa0ff">server · Express</text>
<g fill="#28282e" stroke="#4b4bff"><rect x="410" y="58" width="210" height="44" rx="10"/><rect x="410" y="128" width="210" height="44" rx="10"/><rect x="410" y="198" width="210" height="44" rx="10"/><rect x="410" y="268" width="210" height="44" rx="10"/><rect x="410" y="338" width="210" height="44" rx="10"/></g>
<text x="426" y="85">routes · permisos + zod</text>
<text x="426" y="155">controllers · HTTP ⇄ caso</text>
<text x="426" y="225">services · casos de uso</text>
<text x="426" y="295">repositories · interfaces</text>
<text x="426" y="365">models · Mongoose</text>
<g stroke="#9aa0ff" stroke-width="2" marker-end="url(#bk-ar)"><path d="M515 102 V124"/><path d="M515 172 V194"/><path d="M515 242 V264"/><path d="M515 312 V334"/></g>
<rect x="650" y="150" width="200" height="92" rx="10" fill="#1f2a22" stroke="#22d886"/>
<text x="666" y="178" font-weight="700" fill="#22d886">domain/ (puro)</text>
<text x="666" y="200" font-size="13" fill="#b9b9c8">pricing · totals · stock</text>
<text x="666" y="220" font-size="13" fill="#b9b9c8">sin I/O, 100 % cubierto</text>
<rect x="650" y="262" width="200" height="92" rx="10" fill="#2a2418" stroke="#ffcc00"/>
<text x="666" y="290" font-weight="700" fill="#ffcc00">payment/ Strategy</text>
<text x="666" y="312" font-size="13" fill="#b9b9c8">Cash · Debit · Credit</text>
<text x="666" y="332" font-size="13" fill="#b9b9c8">Transfer · (QR mañana)</text>
<path d="M620 215 H646" stroke="#22d886" stroke-width="2" marker-end="url(#bk-ar)"/>
<path d="M620 230 C635 260 630 290 646 300" stroke="#ffcc00" stroke-width="2" fill="none" marker-end="url(#bk-ar)"/>
<text x="650" y="390" font-size="12" fill="#b9b9c8">container.ts inyecta Mongo o memoria</text>
</g>
</svg>
<figcaption>Del botón «Finalizar» a MongoDB: cada flecha es una dependencia, y ninguna apunta hacia arriba.</figcaption>
</figure>

## El servidor: capas que no se pisan

- **routes/** solo encadena URL, permisos y validación. Nada de negocio: `router.post('/sales', signedIn, validateBody(checkoutSchema), sales.checkout)`.
- **controllers/** traduce HTTP a caso de uso: status, cookies y JSON.
- **services/** son los casos de uso (cobrar, ventas del día). No conocen Express ni Mongoose.
- **repositories/** esconden la base de datos detrás de interfaces; hay una versión Mongo y una en memoria.
- **domain/** son reglas puras: precios, IVA, totales, stock y medios de pago. Sin red, sin base de datos, sin fechas implícitas.

Una regla que me importa mucho: **el servidor es la fuente de verdad**. La caja manda códigos y cantidades, nunca precios. `SaleService` vuelve a leer cada producto, valida el stock y el pago y recalcula neto, IVA y vuelto. El IVA vive en una función corta que hace una sola cosa:

```ts
// server/src/domain/pricing.ts
export function splitVat(total: number): { net: number; vat: number } {
  const net = Math.round(total / (1 + VAT_RATE));
  return { net, vat: total - net };
}
```

Y el stock se descuenta de forma atómica (`updateOne({ code, stock: { $gte: qty } }, { $inc: … })`), así dos cajas no pueden vender el mismo último chocolate.

## El front: Atomic Design

La interfaz está ordenada en cinco niveles: **átomos → moléculas → organismos → templates → páginas**. Lo elegí porque la caja repite las mismas piezas en muchos lugares: la etiqueta amarilla de precio aparece en la grilla y en la ficha, el selector de cantidad va grande en la ficha y chico en cada línea del carrito, y la misma hoja modal sirve para la ficha, el escáner, el servicio extra y el comprobante.

```tsx
// client/src/components/atoms/PriceTag.tsx
/** Etiqueta amarilla de precio: la seña visual de Hambai desde 2016. */
export function PriceTag({ amount }: { amount: number }) {
  return <span className="price-tag">{clp(amount)}</span>;
}
```

La jerarquía no es una promesa: la hace cumplir el lint. Si un átomo importa una molécula, el build falla.

```js
// client/eslint.config.js
{ files: ['src/components/atoms/**'],
  rules: { 'no-restricted-imports': ['error', { patterns: ['../molecules/*', '../organisms/*', '../templates/*', '../../pages/*'] }] } },
```

Los componentes no calculan ni llaman a la API: eso vive en hooks por caso de uso. `useCart` tiene un reducer puro que nunca deja superar el stock; `useCheckout` calcula el vuelto y dispara el cobro; React Query maneja el estado del servidor e invalida el catálogo después de cada venta para mostrar el stock nuevo.

## Por qué esto es Clean Code

- **Nombres del negocio.** En el código: `Sale`, `CartLine`, `computeTotals`, `assertStock`. En la pantalla, lo que dice el cajero: «Compras», «Vuelto», «Agotado».
- **Funciones cortas y puras** para todo cálculo, probadas sin base de datos.
- **Una regla, un lugar.** El umbral de stock bajo es `LOW_STOCK_THRESHOLD` en `domain/stock.ts`; la tasa de IVA es `VAT_RATE`.
- **Validación en el borde** con zod (`validation/schemas.ts`): adentro los tipos ya son confiables.
- **Errores que sirven tal cual**: «Solo quedan 2 de Chocolate de leche 100 g», «Faltan $1.260». `middleware/errorHandler.ts` es el único que los traduce a 404, 409 o 422.

## SOLID, letra por letra

### S · Responsabilidad única

`SaleService` cobra y nada más: no sabe de cookies (eso es `saleController`) ni de Mongo (eso es `MongoSaleRepository`). En el front, `PriceTag` solo pinta un precio y `QtyStepper` solo sube y baja una cantidad.

### O · Abierto/cerrado

Los medios de pago son un patrón Strategy. El cobro llama a `validate`, `received` y `change` sin saber qué medio es:

```ts
// server/src/domain/payment/PaymentMethod.ts
export interface PaymentMethod {
  readonly id: PaymentMethodId;
  readonly label: string;
  validate(total: number, received?: number): PaymentResult;
  received(total: number, received?: number): number;
  change(total: number, received?: number): number;
}
```

Agregar pago con QR es una clase nueva y una línea en `registry.ts`; el cobro no se toca y el selector del front se llena solo con `GET /api/payment-methods`. Hay un test que lo demuestra: «se puede extender con un medio nuevo sin tocar los existentes».

### L · Sustitución de Liskov

Toda estrategia cumple el mismo contrato: con total $0 ninguna deja cobrar, lo recibido nunca es menor al total cuando `validate` dio ok y el vuelto nunca es negativo. `Debit`, `Credit` y `Transfer` heredan de `ExactAmountPayment`; `Cash` implementa la interfaz directo:

```ts
// server/src/domain/payment/Cash.ts
validate(total: number, received = 0): PaymentResult {
  if (total <= 0) return { ok: false, reason: 'No hay nada que cobrar' };
  if (received < total) return { ok: false, reason: `Faltan $${(total - received).toLocaleString('es-CL')}` };
  return { ok: true };
}
```

### I · Segregación de interfaces

Los repositorios son contratos pequeños y por uso. Quien solo lee el catálogo no recibe métodos para borrarlo:

```ts
// server/src/repositories/types.ts
export interface ProductReader {
  list(): Promise<Product[]>;
  findByCode(code: string): Promise<Product | null>;
}
export interface StockWriter {
  decrement(code: string, qty: number): Promise<boolean>;
  increment(code: string, qty: number): Promise<void>;
}
```

`CatalogService` recibe solo un `ProductReader`; `SaleService` recibe `ProductReader & StockWriter`: mueve stock, pero no puede editar el catálogo.

### D · Inversión de dependencias

Los servicios dependen de esas interfaces, no de Mongoose. `container.ts` es la raíz de composición: el único archivo que decide qué implementación recibe cada uno.

```ts
// server/src/container.ts
sales: new SaleService({ products: repos.products, sales: repos.sales, payments, clock: opts.clock }),
```

Por eso el cobro completo se prueba con repositorios en memoria, sin MongoDB, e incluso se simula «otra caja vendió el último chocolate» reemplazando `decrement`. El reloj también se inyecta, así el «día de negocio» se prueba sin trucos de fechas.

## Decisiones (ADR)

Cada decisión importante quedó escrita en `docs/decisiones/`, con su contexto, alternativa y costo:

1. **Monorepo MERN con TypeScript**: un lenguaje de punta a punta, un solo `npm install`.
2. **Atomic Design con la jerarquía forzada por ESLint**: más archivos, pero piezas chicas y testeables.
3. **Capas y repositorios detrás de interfaces**: algo más de cableado a cambio de tests rápidos del cobro.
4. **El servidor recalcula todo**: el cliente solo muestra una vista previa; los dos lados prueban el mismo caso ($6.260, neto $5.261, IVA $999).
5. **Sesión JWT en cookie httpOnly**: ningún script puede leer el token en un celular compartido.
6. **Medios de pago como Strategy**: un medio nuevo es una clase y una línea.

## Tests

- **44 tests en el servidor** (Vitest): dominio con cobertura obligatoria ≥ 90 % (hoy 100 %), casos de uso con repositorios en memoria y la API completa con Supertest contra `mongodb-memory-server`, incluidos los 403 por rol.
- **22 tests en el cliente** (Vitest + Testing Library): átomos, moléculas, organismos, el reducer del carrito y la página de caja.
- **e2e con Playwright**: el flujo de venta real contra Express + Mongo + Vite, más el que regenera las capturas del README.

Lo levantas con un comando (`docker compose up --build`) o en local con Node 20 y MongoDB. La CI de GitHub Actions corre lint, tests y e2e en cada push.

## Qué puedes hacer con él

Úsalo para estudiar una arquitectura MERN que se puede mantener, o adáptalo a tu negocio: cambiar el catálogo es un seed, sumar un medio de pago es una clase y cambiar Mongo por otra base es un repositorio nuevo. Lo que viene: boleta electrónica, multi-sucursal y lector de código de barras USB o Bluetooth.
