Este proyecto nació en 2014. Éramos un equipo de la UFPS en Colombia y armamos una app nativa
Android, hecha en Android Studio con un backend PHP, para que las personas de una empresa tuvieran
todo en el celular: noticias, compañeros, cumpleaños, mensajes de su gerente, los restaurantes
cercanos y la identidad de la empresa (misión, visión, eslogan, video). Con ella llegamos a la final
del Torneo TuApp 2014 en Santiago. La pantalla de inicio era una grilla de mosaicos coral y celeste,
y el gerente administraba todo desde un "módulo web".

Desde entonces SmartCorp lleva años en implementación y actualizaciones; así se ve hoy.

## Para quién es

Para la pyme de 10 a 80 personas que no tiene intranet, donde los avisos llegan por un grupo de
WhatsApp que nadie lee y los cumpleaños se descubren tarde.

**La colaboradora (app móvil).** Camila abre la app y ve su inicio en mosaicos: cuántos mensajes de
gerencia tiene sin leer, cuántos compañeros hay, los eventos abiertos y, si es su día, un "¡Feliz
cumpleaños!". Lee las noticias (las fijadas primero), publica en el muro, confirma su lugar en el
desayuno del viernes si aún queda cupo, busca a alguien de Finanzas por nombre o cargo y mira en el
mapa qué café queda a tres minutos caminando.

**El gerente (panel web).** Patricio registra la empresa y recibe un código de invitación (`AND-4821`)
para compartir. Desde el panel publica o programa noticias, crea eventos con cupo, escribe a una
persona, a un área o a todo el equipo y ve quién leyó, agrega lugares tocando el mapa, edita la
misión y los valores, y modera el muro.

| App | Panel |
|---|---|
| ![Inicio](/banco/capturas/smartcorp/app-inicio.webp) | ![Resumen](/banco/capturas/smartcorp/web-resumen.webp) |

La decisión de fondo fue repartir las interfaces como en 2014, pero cada una pensada para su
contexto: el colaborador vive en el celular (mosaicos grandes, pestañas abajo, una mano); el gerente
carga contenido con teclado (formularios, tablas, mapa para hacer clic). Si un colaborador entra a
la web, se le indica que su espacio está en la app.

## La arquitectura

### Un monorepo, porque hay tres clientes de las mismas reglas

```
packages/domain      reglas puras + esquemas zod + DTOs
packages/ui-tokens   colores, radios y espacios de la marca
apps/server          API Express + Mongoose
apps/web             panel React 19 + Vite
apps/mobile          app React Native + Expo
```

La API hace cumplir las reglas, la web y la app las muestran. Si cada una tuviera su copia, tarde o
temprano dirían cosas distintas: la app mostrando "Confirmar" en un evento lleno, o la web
aceptando un RUT que la API rechaza. Por eso las reglas viven en `packages/domain`, TypeScript puro
y sin I/O, y los tres lados lo importan:

```ts
// packages/domain/src/events.ts
export function canRsvp(event: CompanyEvent, memberId: string, today: IsoDay): RsvpCheck {
  if (event.date < today) return { ok: false, reason: 'past', message: 'Evento finalizado' };
  if (event.attendees.includes(memberId)) return { ok: false, reason: 'already', message: 'Ya confirmaste' };
  if (event.attendees.length >= event.capacity) return { ok: false, reason: 'full', message: 'Cupo completo' };
  return { ok: true };
}
```

Lo mismo con el RUT (módulo 11), el código de invitación, la ventana de cumpleaños de 30 días, el
tope de 280 caracteres del muro y la distancia a los lugares (haversine y minutos a pie a 80 m/min).
Los esquemas zod validan el body en el server y los formularios en la web; los DTOs tipan lo que
viaja por HTTP en los tres lados. Un solo `package-lock.json` deja React, TypeScript y zod en la
misma versión en todas partes, y un solo CI prueba los cinco paquetes en cada cambio.

### El server por capas

`routes → controllers → services → repositories → models`. Las rutas solo arman middlewares
(sesión, rol, validación); los controladores traducen HTTP a casos de uso; los servicios son el
negocio y no saben que existen Express ni Mongoose (ESLint lo prohíbe); los repositorios son
interfaces chicas con dos implementaciones, Mongo y memoria. `container.ts` es el único archivo
que decide qué recibe cada servicio.

### SOLID, con archivos concretos

**Responsabilidad única.** Cada servicio es un caso de uso: `WallService` sabe del muro,
`EventService` de cupos, `MessageService` de mensajes. Los mappers son lo único que arma DTOs, y
ahí se decide, por ejemplo, que el código de invitación solo lo ve el gerente.

**Abierto/cerrado.** En 2014 el gerente escribía a una persona a la vez. Hoy puede escribir a una
persona, un área o todo el equipo, y cada audiencia es una estrategia:

```ts
// packages/domain/src/audience.ts
export const ToArea: Audience = {
  kind: 'area',
  label: 'Un área',
  resolve: (members, target) => team(members).filter((m) => m.area === target),
};
```

`MessageService.send` pide la estrategia por nombre y crea un mensaje privado por destinatario.
Agregar "cumpleañeros del día" es registrar una estrategia nueva sin tocar el servicio. De paso,
el porcentaje de lectura del resumen sale solo: cada destinatario tiene su propio `read`.

**Sustitución de Liskov.** Los repositorios en memoria y los de Mongo cumplen la misma interfaz;
los servicios no notan la diferencia, y las pruebas lo demuestran corriendo con los dos.

**Segregación de interfaces.** `UserReader` y `UserWriter` están separadas: el muro y los
mensajes reciben solo `UserReader`, así que nada que solo muestra personas puede, por error,
cambiar una clave.

**Inversión de dependencias.** Los servicios dependen de interfaces (`NewsRepository`, `Clock`,
`AudienceRegistry`), no de Mongoose ni de `Date.now()`. En la app móvil es igual:

```tsx
// apps/mobile/src/hooks/session.tsx
export function SessionProvider({ children, apiFactory = createApi, initial = null }) { … }
```

Las pruebas le pasan una API falsa y prueban pantallas completas sin red.

### Atomic Design en las dos apps, verificado por el lint

Web y móvil ordenan sus componentes igual: átomos (`Button`, `Avatar`, `Tag`), moléculas (`Tile`,
`EventCard`, `KpiCard`), organismos (`TileGrid`, `WallFeed`, `MessagesAdmin`), templates y
páginas/pantallas. La regla "cada nivel conoce solo a los de abajo, y solo las pantallas hablan con
la API" está en `no-restricted-imports` por carpeta: si un átomo importa un organismo, el lint falla.

### Sesión y seguridad

Claves con bcrypt y sesión JWT. La web recibe el token en una cookie `httpOnly` (JavaScript nunca
lo ve); la app nativa, donde no hay cookies de navegador, lo recibe en el body y lo manda como
`Authorization: Bearer`. El mismo middleware acepta las dos. Todo `/api/admin/*` exige rol de
gerente, y cada consulta filtra por la empresa del usuario.

### Mapa propio en vez de Google Maps

La versión 2014 abría Google Maps y Street View. Hoy eso significa llave de API, facturación y un
SDK por plataforma para mostrar ocho lugares en un radio de 800 metros. Elegí un mapa ilustrado
de la cuadra y una proyección lineal en el dominio (`projectToMap` / `unprojectFromMap`): los pines
se ubican igual en web, iOS y Android, y el gerente agrega un lugar haciendo clic en el mapa.

## Cómo está probado

- **Dominio:** Vitest con cobertura sobre 90 % (RUT, códigos, cupos, cumpleaños, muro, distancias, audiencias).
- **API:** servicios con repositorios en memoria y la API completa con Supertest y Mongo en memoria.
- **Panel web:** Vitest y Testing Library sobre átomos, moléculas y organismos.
- **App móvil:** jest-expo y Testing Library de React Native: login, muro, eventos y pantallas con la API inyectada.
- **e2e:** Playwright contra el stack real. El gerente publica una noticia y le escribe a Camila
  desde la web; Camila la ve en la app, abre el mensaje y el panel pasa a mostrar "Leído".

Ese último test valió la pena desde el primer día: encontró que, tras iniciar sesión, el panel no
se actualizaba porque limpiar toda la caché de consultas dejaba colgado al observador de la sesión.
Ninguna prueba unitaria lo habría visto.

## Pruébalo

El demo corre en el navegador con datos de una empresa ficticia, Andesur Logística: entra como
colaboradora o como gerente con un clic. El código completo (monorepo, documentación de
arquitectura y decisiones) está en el repositorio.

![Demo: inicio](/banco/capturas/smartcorp/demo-app-inicio.webp)
![Demo: lugares cercanos](/banco/capturas/smartcorp/demo-app-lugares.webp)
![Demo: panel del gerente](/banco/capturas/smartcorp/demo-panel-resumen.webp)
