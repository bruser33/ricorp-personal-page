Este proyecto nació en **2016**. Era una app para el teléfono hecha con Ionic y un backend en PHP: abrías la app,
elegías tu ciudad y te mostraba qué había **hoy**, qué había **esta semana** y los eventos que habías marcado con un
corazón. Cada evento tenía su foto, la fecha, a quiénes les gustaba, un botón para compartir, el mapa, los videos y
un botón para llamar al organizador. Lo grabé con el celular en la mano para mi playlist de proyectos, y ese video
fue la base para seguirlo.

Eventus 24 lleva años en implementación y actualizaciones. **Así se ve hoy.**

## Para quién es

Para cualquiera que necesite una cartelera propia y ordenada: una municipalidad, un centro cultural, una productora,
un bar con programación o un medio local. La idea es la misma de 2016: que la gente no tenga que perseguir afiches
en cinco redes sociales para saber qué hacer esta noche.

| Usuario | Qué hace |
| --- | --- |
| **Asistente** | Elige su ciudad y ve tres pestañas: **Hoy** (lo más popular primero), **Semana** y **Destacados** (sus corazones). Busca por texto, categoría o `#etiqueta`, da me gusta, marca **Asistiré** si quedan cupos, agrega el evento a su calendario, lo comparte o llama al organizador. |
| **Organizador/a** | Publica sus eventos con fecha, lugar, precio, aforo y etiquetas. Ve cuántos me gusta y asistentes tiene cada uno, y si se lo rechazaron, por qué. |
| **Moderador/a** | Revisa la cola de eventos nuevos y los **aprueba** o **rechaza con un motivo**. Nada llega a la cartelera sin pasar por aquí. |

![Hoy en Santiago, en el teléfono](/banco/capturas/eventus-24/demo-hoy-movil.webp)
![Detalle del evento: me gusta, compartir, videos, calendario y llamar](/banco/capturas/eventus-24/demo-detalle-movil.webp)

El detalle conserva las tres pestañas del original (**Evento**, **Detalle**, **Localización**) y la fila de
acciones grandes. La barra de cupos y el botón **Asistiré** quedan fijos abajo, donde llega el pulgar.

![La semana en escritorio](/banco/capturas/eventus-24/demo-semana-escritorio.webp)
![Localización del evento](/banco/capturas/eventus-24/demo-localizacion.webp)
![Panel de moderación](/banco/capturas/eventus-24/demo-moderacion.webp)

## Cómo está construido

Hoy Eventus 24 es un **monorepo** con cuatro paquetes:

```
apps/web       React 19 + Vite
apps/mobile    React Native + Expo
apps/server    Node + Express + MongoDB
packages/domain  reglas del negocio, en TypeScript puro
```

La decisión más importante es `packages/domain`. «¿Este evento se ve hoy?», «¿quedan cupos?», «¿qué es un evento
válido?» se responden **en un solo lugar** y las tres apps importan esas mismas funciones. El formulario del
organizador valida con el mismo esquema de zod con el que la API valida lo que recibe; la tarjeta de la web y la de
la app móvil muestran el precio con la misma función (`$18.000` en Chile, `COP $85.000` en Colombia, «Gratis» si es
cero). Si mañana cambia una regla, cambia una línea y las tres apps quedan alineadas. Con un solo `package-lock.json`
y un solo CI, las versiones también.

### El server, por capas

```
routes/        URL, permisos y validación
controllers/   traducen HTTP a casos de uso; no tienen reglas
services/      los casos de uso: cartelera, me gusta y asistencia, organizador, moderación
repositories/  interfaces chicas + una implementación en Mongo y otra en memoria
models/        esquemas de Mongoose
```

Un solo archivo, `errorHandler.ts`, convierte los errores del negocio en códigos HTTP (cupos agotados → 409,
rol equivocado → 403). Y la separación no depende de la buena voluntad: ESLint no deja que un servicio importe
`express` o `mongoose`, ni que el dominio importe React.

### El front, con Atomic Design

La web y la app móvil arman sus pantallas con piezas chicas: **átomos** (botón, chip, avatar, ícono), **moléculas**
(la tarjeta del evento, las pestañas, el mini calendario), **organismos** (el detalle, el formulario, la cola de
moderación), **templates** (el layout con barra lateral en escritorio y barra inferior en el teléfono) y
**páginas**. La misma `EventCard` sirve para la cartelera y para la búsqueda, y no sabe de dónde viene el evento:
solo lo pinta y avisa cuando lo tocan. Las páginas y los hooks son los únicos que hablan con la API.

### SOLID, en el código

**Abierto/cerrado.** Cada pestaña del inicio es una estrategia:

```ts
export interface FeedWindow {
  readonly id: string;
  readonly label: string;
  matches(e: Schedulable & { id: string }, ctx: WindowContext): boolean;
}
export const feedWindows = [new TodayWindow(), new WeekWindow(), new FavoritesWindow()];
```

Sumar «Fin de semana» es escribir una clase y registrarla. El servicio que arma la cartelera no se toca, y hay un
test que lo prueba con una ventana inventada.

**Responsabilidad única e interfaces chicas.** En vez de un repositorio gigante hay `EventReader`, `EventWriter`,
`ReactionStore`, `AttendanceStore` y `CalendarStore`. El servicio de la cartelera recibe solo lo que necesita
leer, así que no puede escribir aunque quiera:

```ts
export class FeedService {
  constructor(
    private readonly events: EventReader,
    private readonly calendar: CalendarStore,
    private readonly clock: Clock,
  ) {}
```

**Inversión de dependencias y Liskov.** Los servicios dependen de esas interfaces y de un reloj, no de Mongo ni de
`new Date()`. En producción reciben Mongo; en los tests, la versión en memoria y un reloj fijo en el 25 de
diciembre. Las dos implementaciones son intercambiables y pasan los mismos casos.

**La moderación es una tabla**, no `if` repartidos por el código:

```ts
const TRANSITIONS = {
  pending:  { approve: 'approved', reject: 'rejected', edit: 'pending' },
  approved: { edit: 'pending' },
  rejected: { edit: 'pending' },
};
```

Si un organizador edita un evento ya publicado, vuelve a revisión. Rechazar exige un motivo de al menos diez
caracteres, que el organizador ve en su panel.

### El último cupo

Un detalle que me importa: dos personas no pueden quedarse con el último cupo al mismo tiempo. La condición de aforo
va **dentro** de la escritura en MongoDB, así solo una de las dos gana:

```ts
await EventModel.updateOne(
  { _id: eventId, going: { $ne: userId }, $or: [{ capacity: 0 }, { $expr: { $lt: ['$attendees', '$capacity'] } }] },
  { $push: { going: userId }, $inc: { attendees: 1 } },
);
```

Lo mismo con los me gusta: tocar el corazón dos veces no suma dos.

### Clean Code y otras decisiones

- Las fechas de los eventos son días `AAAA-MM-DD` y la hora va aparte; así «hoy» y «esta semana» no dependen de
  zonas horarias. Los datos de ejemplo se calculan relativos a hoy, para que el demo siempre tenga algo que mostrar.
- Sesión con JWT en una cookie `httpOnly`, contraseñas con bcrypt y tres roles con permisos por ruta.
- Errores con nombre (`FULL`, `FORBIDDEN`, `INVALID_TRANSITION`) y funciones cortas con nombres que dicen qué hacen:
  `isPubliclyVisible`, `hasRoom`, `filterFeed`.
- Las decisiones quedaron escritas como ADR en `docs/decisiones/`.

## Tests

- **Dominio**: 36 tests con 100 % de cobertura (ventanas, visibilidad, aforo, moneda, moderación, validación, `.ics`).
- **Server**: 17 tests; los casos de uso con repositorios en memoria y la API completa contra MongoDB en memoria,
  incluida la carrera de dos reservas por el último cupo.
- **Web**: 11 tests de componentes. **App móvil**: 4 tests con React Native Testing Library.
- **e2e** con Playwright: el asistente explora y reserva, el organizador publica, el moderador aprueba y el evento
  aparece en la cartelera; también que cada rol vea solo lo suyo.
- El **demo** de esta página tiene su propia batería de 31 pruebas en el navegador, a 390 y 1280 px.

## Pruébalo

El demo corre entero en tu navegador. Entra como **asistente**, **organizador** o **moderador** desde la pantalla de
ingreso: publica un evento como organizador, apruébalo como moderador y búscalo en la cartelera como asistente.

---

Desarrollada por [ricorp.cl](https://ricorp.cl). Los eventos y las personas del demo son de ejemplo.
