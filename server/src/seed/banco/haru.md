Haru fue mi empresa entre 2021 y 2022, junto a mi socia. Nació como una app en **React Native 0.69 + Firebase** con un lema que todavía me gusta: **«Ayuda, Crea, Anuncia, Crece»**. La idea era que quien hace trabajos informales —acompañar a alguien a una cita médica, hacer aseo, dar clases, cortar el pelo a domicilio— publicara sus servicios, negociara el valor, cobrara por hora con un cronómetro y fuera formalizando su actividad, con Haru reteniendo una comisión clara. Tenía pantallas como «Cómo negociar», «Servicio en progreso» con su cronómetro, el resumen con estrellas y el botón «Honrar con insignia».

Haru lleva años en implementación y actualizaciones; así se ve hoy: un monorepo MERN con app móvil, panel web y API que comparten las mismas reglas de negocio.

En este post te cuento para quién es, cómo está organizado por dentro y por qué tomé cada decisión, con fragmentos reales del repositorio.

## Para quién es

Haru es un marketplace de servicios por hora. Una misma cuenta puede contratar y ofrecer; el equipo entra al panel.

- **Quien contrata.** Camila, en el demo. Ve los servicios cercanos ordenados por distancia, filtra por categoría o calificación, abre el perfil de Isabella, contrata al valor publicado o **negocia** otro valor por hora, conversa por chat, sigue el cronómetro, paga en efectivo o por transferencia, califica y otorga una insignia. También puede publicar un pedido de ayuda en «Asistir a».
- **Quien ofrece.** Isabella, Rosa, Sergio… Publica servicios (entran «En revisión»), responde solicitudes —acepta, contraoferta o rechaza—, inicia y termina el servicio y confirma el pago. Con tres insignias distintas paga menos comisión.
- **Equipo Haru.** Modera servicios nuevos (aprobar, o rechazar con motivo), suspende o reactiva, define la comisión base y la reducida, cuántas insignias hacen falta y la tolerancia de tiempo extra, y revisa los reportes.

<figure class="bk-figure bk-figure--row">
  <img src="/banco/capturas/haru/home.webp" alt="Inicio de Camila con los servicios cercanos ordenados por distancia" loading="lazy">
  <img src="/banco/capturas/haru/servicio.webp" alt="Perfil del servicio de acompañamiento a citas médicas de Isabella" loading="lazy">
  <img src="/banco/capturas/haru/cronometro.webp" alt="Servicio en progreso con el cronómetro marcando 15 minutos de tiempo extra" loading="lazy">
  <img src="/banco/capturas/haru/liquidacion.webp" alt="Resumen del servicio: total, comisión de Haru, lo que recibe Isabella, estrellas e insignias" loading="lazy">
  <figcaption>La esencia de 2021 intacta: servicios cerca, negociación, «Servicio en progreso» con cronómetro y el resumen con estrellas e insignias.</figcaption>
</figure>

El flujo completo, con números: Isabella cobra $9.000 la hora. Camila la contrata 2 horas y el servicio dura 2 h 15 min. Pasados 5 minutos de tolerancia se cobra un bloque de 15 minutos extra ($2.250): total **$20.250**. Como Isabella tiene tres insignias distintas, Haru retiene el 15 % en vez del 20 % ($3.038) y ella recibe **$17.212**.

## Un monorepo, una sola verdad

Haru tiene tres clientes de las mismas reglas: la app calcula el total antes de enviar una oferta, la API lo vuelve a calcular (es la que manda) y el panel muestra el efecto de cambiar la comisión. En 2021 esa lógica estaba repartida entre pantallas de React Native y funciones de Firebase, y cada cambio de tarifa se hacía dos veces. Hoy vive una sola vez:

```
haru/
├─ packages/
│  ├─ domain/      reglas de negocio puras (zod), sin Express, Mongoose ni React
│  └─ ui-tokens/   colores, radios y tipografía de la marca
├─ apps/
│  ├─ server/      API Express 5 + Mongoose (TypeScript)
│  ├─ web/         panel de administración (React 19 + Vite)
│  └─ mobile/      app (React Native + Expo)
└─ e2e/            Playwright: panel + flujo completo por API
```

La liquidación al terminar un servicio es una función pura de `@haru/domain`. La usan la app, la API y el panel:

```ts
/** Liquidación al terminar: lo que paga el cliente, la comisión de Haru y lo que recibe quien prestó el servicio. */
export function settle({ hours, ratePerHour, realMinutes, provider, settings, policies = DEFAULT_POLICIES }: SettleInput): Totals {
  const hoursValue = hours * ratePerHour;
  const extra = extraCharge(hours * 60, realMinutes, ratePerHour, settings);
  const total = hoursValue + extra.value;
  const { rate } = commissionFor(provider, settings, policies);
  const commission = Math.round(total * rate);
  return { hoursValue, extraMinutes: extra.extraMinutes, extraBillable: extra.billableMinutes, extraValue: extra.value, total, commissionRate: rate, commission, providerNet: total - commission };
}
```

Lo mismo pasa con la negociación: la oferta mínima es el 50 % del valor publicado, redondeado hacia arriba a la centena, y el mensaje «El valor mínimo que puedes ofrecer es $4.500 por hora» sale del mismo `validateOffer` en el teléfono y en el servidor.

## La API, por capas

`apps/server` va de **routes → controllers → services → repositories → models**, y cada capa solo conoce a la de abajo. Las rutas declaran URL, permisos y validación con los esquemas del dominio; los controladores traducen `req` a un caso de uso y devuelven JSON; los servicios (`BookingService`, `ModerationService`, `SettingsService`) no saben de HTTP ni de Mongoose —ESLint lo prohíbe—, y los repositorios tienen una versión Mongo y otra en memoria. `container.ts` es el único archivo que decide qué implementación se usa.

La sesión es un JWT de 7 días: el panel lo recibe en una cookie httpOnly (el JavaScript nunca ve el token) y la app móvil lo manda como `Authorization: Bearer`. Contraseñas con bcrypt, roles `member` y `admin`, CORS por lista y límite de tamaño del body.

<figure class="bk-figure bk-figure--row">
  <img src="/banco/capturas/haru/panel-resumen.webp" alt="Panel del equipo Haru: lo movido, la comisión, el ticket promedio y las ventas por categoría" loading="lazy">
  <img src="/banco/capturas/haru/panel-moderacion.webp" alt="Moderación de servicios nuevos con aprobar y rechazar con motivo" loading="lazy">
  <img src="/banco/capturas/haru/panel-comisiones.webp" alt="Configuración de comisión base, reducida, insignias y tolerancia" loading="lazy">
  <figcaption>El panel del equipo: reportes (solo cuentan contrataciones pagadas), moderación y comisiones.</figcaption>
</figure>

## Atomic Design en el panel y en la app

El panel y la app comparten vocabulario visual: botones, estados en negrita, selectores con flecha. Los componentes van en `atoms → molecules → organisms → templates`, y las páginas (web) o pantallas (móvil) son las únicas que piden datos. Una regla `no-restricted-imports` de ESLint impide que un nivel importe de uno superior o que un componente llame a la API: los datos entran por props. Así cada corrección de diseño de la época —tipografía consistente, la flecha en los selectores, el estado en negrita— vive en un solo átomo (`Text`, `SelectField`, `StatusPill`) y los componentes se prueban sin red.

## SOLID, con archivos concretos

- **S · Responsabilidad única.** `Notifier` solo deja avisos; `BookingService` orquesta la contratación pero no calcula montos (eso es `settlement.ts`); `controllers/http.ts` solo adapta HTTP.
- **O · Abierto/cerrado.** Las comisiones son una lista de políticas (patrón Strategy). Una promoción nueva, como «primer mes sin comisión», es una política más, sin tocar `settle`:

```ts
export const badgeReducedCommission: CommissionPolicy = {
  id: 'insignias',
  applies: (provider, settings) => provider.badges.length >= settings.badgesForReduced,
  rate: (settings) => settings.reducedCommissionRate,
};

/** Las políticas se evalúan en orden; la última siempre aplica. */
export const DEFAULT_POLICIES: readonly CommissionPolicy[] = [badgeReducedCommission, standardCommission];
```

- **L · Sustitución.** Los repositorios en memoria y los de Mongo cumplen las mismas interfaces: los tests de servicios usan unos y la API los otros sin cambiar nada.
- **I · Segregación de interfaces.** `Reader<T>`, `Writer<T>`, `NotificationRepository` y `SettingsRepository` están separados: `CatalogService` recibe solo un `Reader`.
- **D · Inversión de dependencias.** Los servicios reciben sus repositorios y el reloj (`Clock`) por constructor. En la app, `ApiProvider` recibe un `Api`, y los tests le pasan uno falso.

Entre paquetes vale lo mismo: `@haru/domain` no depende de nadie, las apps dependen del dominio y nunca al revés, y `@haru/ui-tokens` es la única fuente de color (el panel lo convierte en variables CSS y la app en `StyleSheet`).

## Decisiones y lo que cuestan

1. **Monorepo con dominio compartido**: la app, el panel y la API calculan el mismo total y muestran el mismo error; el costo es recompilar el dominio al cambiarlo.
2. **Repositorios intercambiables**: los casos de uso se prueban en milisegundos con repositorios en memoria y un reloj inyectado; la API se prueba contra un Mongo real en memoria para validar el mapeo.
3. **Navegador propio en la app**: siete pantallas y una barra inferior no justifican React Navigation. Es una pila tipada con `push`, `back` y `reset`, y el `switch` es exhaustivo: TypeScript avisa si falta una pantalla. El costo: sin gestos nativos de «volver» ni deep links, por ahora.
4. **Fotos como claves y modo demo**: la API guarda `p01` o `r3` y cada cliente resuelve la imagen. Con `DEMO_MODE=true` existe una ruta para adelantar el cronómetro; en producción no existe.

## Cómo se prueba

- **Dominio**: Vitest con umbral de cobertura del 95 % de líneas.
- **API**: casos de uso con repositorios en memoria y reloj controlado; HTTP con Supertest contra mongodb-memory-server.
- **Panel y app**: Testing Library y jest-expo con un `Api` falso.
- **E2E**: Playwright levanta API y panel y recorre moderación, comisiones y el flujo de pago completo.
- El **demo** de esta página tiene su propia batería de 51 verificaciones en el navegador, a 390 y 1280 px.

## Pruébalo

El demo corre entero en tu navegador con datos inventados: entra como Camila, contrata o negocia con Isabella, adelanta el cronómetro con «+15 min», paga y califica. Después cambia a **Panel admin**, publica un servicio y apruébalo. Sirve de base para cualquier plataforma de trabajos por hora con comisión: cuidados, aseo, clases o belleza. Lo que viene: pagos reales con split al prestador y ubicación en vivo.
