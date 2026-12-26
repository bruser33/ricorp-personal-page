Este proyecto nació en **2016**. Se llamaba *Pannel MAPS* y estaba hecho con PHP, MySQL, Bootstrap y la API
de Google Maps. Entrabas con tu usuario, elegías tu tipo de usuario, buscabas entre dos fechas y aparecía una
tabla con cada vehículo: fecha, hora, marca, tipo, color y placa. Al lado, un botón **«Mirar»** que abría el
mapa con la ruta dibujada y la lista de horas y lugares. Tenía mantenedores para tipos de vehículo, vehículos,
usuarios, choferes con foto y puntos de control con latitud y longitud.

Lleva años en implementación y actualizaciones; así se ve hoy.

![En vivo](/banco/capturas/trackeo-vehicular/en-vivo.webp)

## Para quién es

Para una empresa o una persona que tiene vehículos en la calle y necesita responder tres preguntas sin llamar
a nadie: **¿dónde está ahora?**, **¿por dónde anduvo el martes?** y **¿pasó algo raro?**

- **Administrador de flota.** Ve todo y además mantiene el catálogo: tipos de vehículo (con su ícono, color y
  límite de velocidad), vehículos, choferes, usuarios y puntos de control. Los puntos de control se marcan
  tocando el mapa, no escribiendo coordenadas como en 2016. También genera la llave del GPS de cada vehículo.
- **Operario de monitoreo.** Vive en la pantalla «En vivo»: cada vehículo con su estado (*En ruta*,
  *Detenido*, *Sin señal*), el chofer, la calle y la velocidad. Busca actividad por fechas y tipo, abre un
  recorrido, lo reproduce como una película y lo exporta a CSV.
- **Propietario.** Se registra solo y ve **únicamente sus vehículos**. Puede revisar sus recorridos, pero no el
  RUT ni el teléfono de los choferes: el server ni siquiera se los envía.
- **Conductor.** Tiene una app en el teléfono: pega la llave que le dio el administrador, toca «Iniciar viaje»
  y su GPS empieza a llegar al panel. Si se queda sin datos, las posiciones esperan en cola y se envían después.

![Reportes por fechas](/banco/capturas/trackeo-vehicular/reportes.webp)

## Qué hace un recorrido por dentro

Abrir el recorrido de un día parece «dibujar una línea», pero detrás hay cinco reglas:

1. **Limpiar saltos de GPS.** Si entre dos posiciones el vehículo habría ido a más de 200 km/h, es un error del
   GPS: esa posición se descarta y la pantalla avisa cuántas se descartaron.
2. **Distancia real** con Haversine sobre las posiciones válidas.
3. **Paradas:** menos de 3 km/h durante 5 minutos o más.
4. **Pasos por puntos de control:** entrar al radio del punto. Diez posiciones seguidas dentro del radio de
   Lo Valledor cuentan como **un** paso, no diez.
5. **Alertas:** exceso sobre el límite del tipo (un camión a 98 km/h con límite 90), detención de 10 minutos o
   más, y circulación entre las 23:00 y las 05:00.

![Recorrido de un día](/banco/capturas/trackeo-vehicular/recorrido.webp)

## Arquitectura

Es un **monorepo MERN** con npm workspaces:

```
packages/domain   reglas puras en TypeScript + esquemas zod
apps/server       Express 5 + Mongoose
apps/web          React 19 + Vite + Leaflet / OpenStreetMap
apps/mobile       React Native + Expo (app del conductor)
```

### Por qué monorepo

En 2016 la distancia se calculaba en PHP y la ruta la dibujaba Google Maps: dos verdades que a veces no
calzaban. Hoy hay una sola. `summarizeRoute()` vive en `packages/domain` y la usan el server para el reporte,
la web y el teléfono del conductor para mostrarle su viaje mientras maneja. Los esquemas zod que validan el
body en la API son los mismos que validan los formularios de la web y la placa en la app: el mensaje «Placa
inválida» es el mismo texto en los tres lados.

Un solo `package-lock.json` deja a React, TypeScript y zod en la misma versión en todas partes, y un solo CI
corre lint, tipos y pruebas de los cuatro paquetes más el e2e. Un cambio en el dominio que rompa la app móvil
no se puede mergear. El dominio se publica como fuente TypeScript: Vite, Metro y tsx lo compilan directo, sin
un paso de build que se desincronice.

### El server, por capas

```
rutas → controladores → servicios → repositorios (interfaces)
                           ↓
                    @trackeo/domain
```

Los controladores solo traducen HTTP. Los servicios (`AuthService`, `FleetService`, `TrackingService`,
`TelemetryService`) orquestan el dominio y los repositorios, y no saben que existe Express ni Mongoose. Un
archivo, `container.ts`, decide qué implementación recibe cada uno:

```ts
export function createServices(repos: Repositories, opts: { jwtSecret: string; demoPassword: string; clock?: Clock }) {
  ...
  tracking: new TrackingService(repos, opts.clock ?? systemClock),
```

En producción llegan repositorios de Mongo; en las pruebas, repositorios en memoria y un reloj fijo.

### SOLID, con ejemplos del repo

**Responsabilidad única.** Si mañana cambia el formato que envían los GPS, se toca `TelemetryService` y
`telemetrySchema`. Nada más.

**Abierto/cerrado.** Las alertas son estrategias:

```ts
export interface AlertRule {
  readonly id: string;
  readonly label: string;
  evaluate(ctx: AlertContext): Alert[];
}
export const defaultAlertRules = [new SpeedingRule(), new LongStopRule(), new OffHoursRule()];
```

`summarizeRoute` solo recorre la lista. Una alerta nueva («no pasó por el punto X») es una clase nueva; el
resumen, los servicios y la pantalla no cambian. La visibilidad por rol funciona igual: una política por rol,
y el propietario es `canSee: (user, v) => v.ownerId === user.id`.

**Liskov.** Los repositorios en memoria y los de Mongo cumplen el mismo contrato: las pruebas de servicios
corren contra memoria y las de API contra Mongo, con los mismos servicios.

**Segregación de interfaces.** Leer posiciones y escribirlas son contratos distintos:

```ts
export interface PositionReader { findByPlates(...); latestByPlates(...); }
export interface PositionWriter { insertMany(...); replaceAll(...); }
```

El reporte solo lee; la telemetría solo escribe.

**Inversión de dependencias.** Los servicios dependen de esas interfaces, no de Mongoose. Y entre paquetes,
la dependencia va en una sola dirección: web, mobile y server dependen del dominio; el dominio tiene prohibido
(por ESLint) importar Express, Mongoose, React, React Native o Leaflet.

### Atomic Design en la web y en el teléfono

La patente chilena (`GHTR·45`) aparece en «En vivo», en reportes, en el recorrido, en el mantenedor y en la app
del conductor. Existe una vez, como átomo. Encima vienen moléculas (`VehicleCard`, `Pager`, `ReplayBar`),
organismos (`MapCanvas`, `Timeline`, `EntityFormSheet`), plantillas y páginas. La app móvil sigue la misma
escala (`PlateBadge` → `TripStats` → `TripPanel` → `TripScreen`).

La dirección está mecanizada: ESLint no deja que un átomo importe una molécula ni que un organismo importe una
página. Y el mapa es un organismo: `MapCanvas` es el único archivo que conoce Leaflet. Si mañana hay que
cambiar de proveedor de mapas, se toca ese archivo.

![Mantenimiento](/banco/capturas/trackeo-vehicular/mantenimiento.webp)

### Clean Code

Los nombres son los del negocio: `cleanTrack`, `detectStops`, `checkpointPasses`, `liveStatus`,
`visibleVehicles`. Los umbrales tienen nombre (`MAX_KMH`, `STOP_KMH`, `STALE_MINUTES`). Los errores llevan un
código (`NOT_FOUND`, `IN_USE`, `FORBIDDEN`) y un solo archivo los traduce a HTTP. El reloj se inyecta, así una
prueba de «circulación a las 2 de la mañana» no depende de la hora en que corre.

### Decisiones que vale la pena contar

- **Leaflet + OpenStreetMap** en vez de Google Maps: sin llaves de API pagas ni cobro por carga de mapa.
- **Los días se cortan en hora de Santiago**, no en UTC: si no, «el recorrido del martes» empezaría a las 21:00
  del lunes.
- **Llaves de dispositivo con hash.** El GPS no inicia sesión: envía una llave. Se guarda solo su SHA-256 y la
  placa se deduce de la llave, nunca del cuerpo del mensaje: un teléfono no puede reportar por otro vehículo.
- **Sesión en cookie httpOnly**, que el JavaScript de la página no puede leer.

### Pruebas

| Paquete | Pruebas |
|---|---|
| Dominio | 37, con cobertura de 99 % de líneas |
| Server | 19: servicios con repos en memoria y la API completa con Mongo en memoria |
| Web | 13 de componentes y una página con Testing Library |
| Mobile | 6 con React Native Testing Library |
| e2e | 4 flujos en Chrome contra Express + Mongo + Vite |

El e2e entra con cada rol, comprueba que el propietario ve solo sus tres vehículos, filtra camiones, abre un
recorrido donde un salto de GPS debe quedar fuera, crea un vehículo con una placa mal escrita y luego bien, y
marca un punto de control tocando el mapa para verificar que el recorrido de ayer ahora cuenta un paso más.

![En el teléfono](/banco/capturas/trackeo-vehicular/movil.webp)

## Pruébalo

El demo funciona en el navegador con datos sintéticos de Santiago: entra como administrador, operario o
propietario con un clic. El código completo, con la app del conductor, está en el repositorio.

*Desarrollada por ricorp.cl.*
