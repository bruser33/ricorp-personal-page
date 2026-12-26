Este proyecto nació en **2016**. Era una web en PHP con jQuery y una app híbrida para Android: elegías un
restaurante cerca, abrías el menú por secciones rojas desplegables, armabas el carrito, elegías **Pickup** o
**Delivery**, la hora («Current» u «Other») y apretabas **Let me eat!**. El costo del despacho dependía de la
distancia y algunos locales tenían pedido mínimo. Lo grabé con el celular para mi playlist de proyectos.

Vendifood lleva años en implementación y actualizaciones. **Así se ve hoy.**

## Para quién es

Para restaurantes de barrio, picadas y dark kitchens que quieren su propio canal de pedidos sin pagar comisión a una
app grande. En 2016 los videos solo mostraban al cliente; un pedido «enviado al restaurante» necesita alguien que lo
reciba y un despacho por distancia necesita alguien que lo lleve, así que hoy son tres:

| Usuario | Qué hace |
| --- | --- |
| **Cliente** | Elige su dirección (o una temporal), ve los locales con distancia, costo de despacho y mínimo, arma el pedido, elige retiro o despacho, lo pide ya o lo programa y sigue su estado. |
| **Local** | Recibe los pedidos en un tablero, los acepta o rechaza con motivo, los marca listos, ve las ventas del día y pausa platos agotados. |
| **Repartidor** | Ve los despachos listos, toma uno (uno a la vez), ve el trayecto y lo marca entregado. |

![Panel del local](/banco/capturas/vendifood/web-panel-del-local.webp)

| App: restaurantes | App: carrito | App: repartidor |
|---|---|---|
| ![](/banco/capturas/vendifood/movil-restaurantes.webp) | ![](/banco/capturas/vendifood/movil-carrito.webp) | ![](/banco/capturas/vendifood/movil-repartidor.webp) |

## Cómo está construido

```
packages/domain   reglas del negocio en TypeScript puro
apps/server       Node + Express + MongoDB
apps/web          React 19 + Vite
apps/mobile       React Native + Expo
```

El problema que más recuerdo de 2016: la tarifa de despacho estaba escrita tres veces (PHP, jQuery y la app) y a
veces el total del carrito no coincidía con el del pedido. Hoy existe **una sola** función, `buildQuote`, en
`packages/domain`. La web la usa para mostrar el total al instante, la app móvil usa exactamente la misma y el server
la vuelve a correr con los precios de la base de datos antes de guardar. El cliente nunca decide el total: solo manda
qué platos y cuántos.

### Strategy para el modo de entrega

```ts
export interface FulfillmentStrategy {
  readonly mode: FulfillmentMode;
  fee(distanceKm: number): number | null;
  missingForMinimum(subtotal: number, minOrder: number): number;
}
```

`Pickup` cobra cero y no exige mínimo; `Delivery` cobra $990 + $450 por km iniciado y devuelve `null` sobre 7 km
(«Fuera de cobertura»). El cotizador nunca pregunta «¿es despacho?». Agregar «consumo en el local» es una clase más.

### Una máquina de estados con permisos

```ts
nuevo:      [{ to: 'preparando', by: 'restaurante' }, { to: 'rechazado', by: 'restaurante' }],
preparando: [{ to: 'listo', by: 'restaurante' }],
listo:      [{ to: 'en_camino', by: 'repartidor', onlyFor: 'delivery' }, { to: 'retirado', by: 'restaurante', onlyFor: 'pickup' }],
en_camino:  [{ to: 'entregado', by: 'repartidor' }],
```

La misma tabla decide qué botones ve el local en el tablero y qué acepta el server. Y el cambio de estado se guarda
condicionado al estado anterior, así dos repartidores que tocan «Tomar despacho» al mismo tiempo no se quedan con el
mismo pedido: uno gana y el otro recibe un aviso.

### Capas, Atomic Design y SOLID

El server va por capas (`routes → controllers → services → repositories → models`) y los servicios dependen de
interfaces chicas (`OrderReader`, `OrderWriter`, `RestaurantReader`) y de un reloj inyectado: en producción reciben
MongoDB y la hora real; en las pruebas, repositorios en memoria y un sábado a las 13:00. La web y la app arman sus
pantallas con átomos, moléculas, organismos y plantillas, y ESLint no deja que un átomo importe una molécula ni que un
componente hable con la API. Cada pantalla móvil recibe la API por props, así se prueba sin red.

Sesión con JWT en cookie `httpOnly`, contraseñas con bcrypt, cada body validado con Zod y cada ruta con su rol: un
local solo ve y mueve los pedidos de su propio restaurante.

## Tests

- **Dominio**: 35 pruebas, 100 % de líneas cubiertas (despacho, IVA, mínimo, horarios, transiciones, schemas).
- **Server**: 15 pruebas; servicios con repositorios en memoria y la API completa contra MongoDB en memoria, con 403
  entre roles y entre locales.
- **Web**: 11 con Testing Library. **App móvil**: 9 con Testing Library para React Native.
- **e2e** con Playwright a 390 y 1280 px: el cliente pide con despacho, el local acepta y marca listo, el repartidor
  lo entrega y el cliente lo ve entregado.

## Pruébalo

El demo corre entero en tu navegador. Entra como **cliente** y pide en La Moon, cambia a **restaurante** y acéptalo,
y termina como **repartidor** entregándolo.

---

Desarrollada por [ricorp.cl](https://ricorp.cl). Los locales, platos y personas del demo son de ejemplo.
