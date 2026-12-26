Styluxe nació en 2021 con el nombre de trabajo «BarberApp»: un proyecto propio, con socios, para conectar clientes con barberos, estilistas y manicuristas certificados que atienden a domicilio o en su local. Quedó en bocetos de Balsamiq —la app del cliente y la del profesional— y en una ronda de correcciones de diseño: splash con «Comenzar», «Usando **hello@styluxe…**», botones de Google y Facebook y los rojos de la marca. Nunca tuvo backend. Así se ve hoy: la misma esencia, reconstruida como un monorepo MERN con web, app móvil y API que comparten las mismas reglas de negocio.

En este post te cuento para quién es, cómo está organizado por dentro y por qué tomé cada decisión, con fragmentos reales del repositorio.

## Para quién es

Styluxe es un marketplace: no es la agenda de una barbería, es la vitrina de muchos profesionales independientes. Tiene tres personas:

- **Clienta o cliente.** Busca por categoría (*Cabello & belleza*, *Uñas*, *Barbería & rostro*), por nombre o por ID; mira el mapa y la lista; abre el perfil con estrellas, títulos y comentarios; reserva servicio → lugar → día → hora, cancela hasta 2 horas antes y califica cuando el servicio terminó.
- **Profesional.** Sube sus títulos y espera la aprobación antes de aparecer; define servicios con tarifa fija y ve cuánto recibe (el 90 % de la tarifa más el traslado completo); acepta o rechaza solicitudes y marca lo realizado.
- **Equipo Styluxe.** Aprueba o rechaza certificaciones (rechazar exige motivo) y ve reservas, ventas y la comisión del 10 % por categoría.

<figure class="bk-figure bk-figure--row">
  <img src="/banco/capturas/styluxe/inicio.webp" alt="Inicio de la clienta con su próxima cita y las tres categorías" loading="lazy">
  <img src="/banco/capturas/styluxe/explorar.webp" alt="Búsqueda con mapa y lista de profesionales" loading="lazy">
  <img src="/banco/capturas/styluxe/calendario.webp" alt="Calendario con los días no disponibles en rojo" loading="lazy">
  <img src="/banco/capturas/styluxe/profesional.webp" alt="Inicio del profesional con ganancias y solicitudes" loading="lazy">
  <figcaption>La esencia de 2021 intacta: tres categorías, mapa y lista, «los días en rojo no están disponibles» y la app del profesional.</figcaption>
</figure>

## Un monorepo, una sola verdad

El repositorio tiene cinco paquetes en TypeScript estricto. La regla que lo ordena todo: **las reglas de negocio viven una sola vez**, en `packages/domain`, y las importan la API, la web y la app móvil.

<figure class="bk-figure">
<svg class="bk-diagram" viewBox="0 0 880 330" role="img" aria-label="Monorepo de Styluxe: la web React, la app React Native y la API Express importan el mismo paquete de dominio; la web y el móvil comparten además los tokens de diseño." xmlns="http://www.w3.org/2000/svg">
<defs><marker id="sx-ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#e8636b"/></marker></defs>
<g font-family="inherit" font-size="15" fill="#e3e3e3">
<rect x="20" y="20" width="250" height="80" rx="16" fill="#1b1b22" stroke="#c8102e"/>
<text x="40" y="52" font-weight="700" fill="#e8636b">apps/web</text>
<text x="40" y="76" font-size="13" fill="#b9b9c8">React 19 · Vite · Atomic Design</text>
<rect x="315" y="20" width="250" height="80" rx="16" fill="#1b1b22" stroke="#c8102e"/>
<text x="335" y="52" font-weight="700" fill="#e8636b">apps/mobile</text>
<text x="335" y="76" font-size="13" fill="#b9b9c8">React Native · Expo</text>
<rect x="610" y="20" width="250" height="80" rx="16" fill="#1b1b22" stroke="#c8102e"/>
<text x="630" y="52" font-weight="700" fill="#e8636b">apps/server</text>
<text x="630" y="76" font-size="13" fill="#b9b9c8">Express · Mongoose · capas</text>
<g stroke="#e8636b" stroke-width="2" marker-end="url(#sx-ar)" fill="none"><path d="M145 100 V196"/><path d="M440 100 V196"/><path d="M735 100 V196"/></g>
<rect x="20" y="200" width="840" height="110" rx="16" fill="#1f2a22" stroke="#22d886"/>
<text x="40" y="232" font-weight="700" fill="#22d886">packages/domain · TypeScript puro, sin I/O, 100 % de líneas cubiertas</text>
<text x="40" y="260" font-size="13" fill="#b9b9c8">pricing (comisión 10 %, quote) · modes (HomeVisit, StudioVisit) · availability (bloques, choques, días rojos)</text>
<text x="40" y="284" font-size="13" fill="#b9b9c8">bookingStatus (máquina de estados) · rating · search · schemas zod</text>
</g>
</svg>
<figcaption>El total que ve la clienta en el teléfono es el mismo que cobra el servidor: los tres lados llaman a la misma función.</figcaption>
</figure>

```ts
// packages/domain/src/pricing.ts
/** RN-02: Styluxe se queda con el 10 % de la tarifa (no del traslado). */
export const commission = (price: number): number => Math.round(price * COMMISSION_RATE);

export function quote(price: number, km: number, mode: VisitMode): Quote {
  const travel = mode.travelFee(km);
  const fee = commission(price);
  return { price, travel, total: price + travel, commission: fee, proNet: price - fee + travel };
}
```

## El servidor: capas que no se pisan

`apps/server` va de **routes → controllers → services → repositories → models**, y cada capa solo conoce a la de abajo. Las rutas solo encadenan sesión, rol y validación (`r.post('/bookings', signed, requireRole('client'), validateBody(createBookingSchema), bk.create)`); `BookingService` es el caso de uso y no sabe de Express ni de Mongoose; los repositorios tienen una versión Mongo y otra en memoria para los tests.

**El servidor es la fuente de verdad.** La app manda profesional, servicio, día y hora; nunca un precio. `BookingService` vuelve a leer al profesional, rechaza con 409 si no está certificado o si la hora ya se tomó (sin choques), calcula la distancia y el traslado y guarda el desglose.

La sesión es un JWT en cookie httpOnly para la web y en `Authorization: Bearer` para el móvil: el mismo middleware acepta las dos, y `requireRole` responde 403 si una clienta intenta entrar al panel.

## El front: Atomic Design, en web y en móvil

Las dos apps se ordenan en **átomos → moléculas → organismos → templates → páginas**. Un día del calendario es un átomo que sabe verse disponible, elegido o «en rojo y deshabilitado»; el calendario completo es una molécula; el flujo de reserva es un organismo. La jerarquía la hace cumplir el lint: si un átomo importa una molécula, falla.

```js
// apps/web/eslint.config.js
{ files: ['src/components/atoms/**'], rules: above(['molecules', 'organisms', 'templates', 'pages', 'hooks', 'api']) },
```

La app móvil (Expo) usa los mismos tokens de marca (`@styluxe/ui-tokens`: negro cálido, crema y el carmín `#C8102E` de 2021) y valida el login con el mismo esquema zod que el servidor, antes de gastar una llamada a la red.

<figure class="bk-figure bk-figure--row">
  <img src="/banco/capturas/styluxe/movil-reserva.webp" alt="App móvil: reserva con días no disponibles en rojo" loading="lazy">
  <img src="/banco/capturas/styluxe/movil-citas.webp" alt="App móvil: mis citas con estados" loading="lazy">
  <img src="/banco/capturas/styluxe/movil-profesional.webp" alt="App móvil del profesional: ganancias y solicitudes" loading="lazy">
  <figcaption>React Native + Expo: mismas reglas, mismos colores, misma API.</figcaption>
</figure>

## SOLID, con archivos concretos

- **S · Responsabilidad única.** `pricing.ts` solo calcula dinero, `availability.ts` solo disponibilidad y `bookingStatus.ts` solo la máquina de estados.
- **O · Abierto/cerrado.** Las modalidades son estrategias. «A domicilio» sabe su cobertura y su traslado; agregar «en un hotel» es una clase nueva, sin tocar `quote()` ni `BookingService`.

```ts
// packages/domain/src/modes.ts
export class HomeVisit implements VisitMode {
  /** RN-04: solo dentro del radio de cobertura del profesional. */
  isAvailable(pro: ProRules, km: number) { return pro.homeService && km <= pro.radiusKm; }
  /** RN-03: $2.000 hasta 3 km; +$500 por km o fracción; tope $6.000. */
  travelFee(km: number) {
    const extra = Math.max(0, Math.ceil(km - TRAVEL_BASE_KM));
    return Math.min(TRAVEL_CAP, TRAVEL_BASE + extra * TRAVEL_PER_KM);
  }
}
```

- **L · Sustitución.** Cualquier `VisitMode` y cualquier repositorio (Mongo o memoria) sirven donde se espera la interfaz.
- **I · Interfaces pequeñas.** `ProReader` / `ProWriter` y `BookingReader` / `BookingWriter`: la búsqueda solo pide lectura.
- **D · Inversión de dependencias.** Los servicios reciben interfaces; `container.ts` decide la implementación. El reloj también se inyecta, así «solo hasta 2 h antes» se prueba sin depender de la hora real.

La máquina de estados es una tabla: agregar una acción es agregar una fila.

```ts
// packages/domain/src/bookingStatus.ts
export const TRANSITIONS = {
  accept:   { from: ['pending'], to: 'confirmed', by: 'pro' },
  reject:   { from: ['pending'], to: 'rejected', by: 'pro' },
  complete: { from: ['confirmed'], to: 'done', by: 'pro' },
  cancel:   { from: ['pending', 'confirmed'], to: 'cancelled', by: 'client' },
};
```

## Decisiones (ADR)

En `docs/decisiones/` quedó escrito el porqué:

1. **Monorepo con dominio compartido**: una regla se escribe y se prueba una vez; el costo es compilar el paquete y configurar Metro para el monorepo.
2. **Modalidades como Strategy**: una modalidad nueva no toca precios ni reservas.
3. **Cookie httpOnly en web, Bearer en móvil**: un solo login para las dos apps, sin tokens en `localStorage`.

## Tests

- **43 tests de dominio** (Vitest) con 100 % de líneas cubiertas: comisión, traslado por tramos, días rojos, choques, estados y valoración.
- **20 tests de API y casos de uso** con Supertest y `mongodb-memory-server`, incluidos los 403 por rol y los 409 (hora tomada, profesional sin certificar).
- **14 tests de interfaz**: 9 en la web (Testing Library) y 5 en el móvil (`@testing-library/react-native`).
- **e2e con Playwright** contra el stack real: la clienta reserva a domicilio ($15.000 + $2.000 de traslado), el profesional acepta y marca realizado, la clienta califica una sola vez y el admin no puede rechazar sin motivo.

Se levanta con `docker compose up --build` o en local con Node 22 y MongoDB; la CI de GitHub Actions corre lint, tipos, tests, cobertura y el e2e.

## Qué puedes hacer con él

Pruébalo en el demo (entra como clienta, profesional o admin) o úsalo de base para una plataforma de servicios a domicilio: peluquería, manicure, masajes o cualquier oficio con profesionales certificados. Lo que viene: pagos reales con split al profesional, notificaciones push y seguimiento del traslado en el mapa.
