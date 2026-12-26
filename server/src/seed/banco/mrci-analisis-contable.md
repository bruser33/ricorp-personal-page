Este proyecto nació en 2017. MRCI vendía administración de remuneraciones a empresas medianas y su fuerza de ventas
necesitaba algo concreto para poner sobre la mesa: no un folleto, sino **el número de esa empresa**. Lo construí
entonces como un panel en PHP para la gerencia (salarios mínimos, riesgo de trabajo, vendedores) y una app Android en
Ionic con la que el vendedor, en plena reunión, elegía el contacto desde la agenda del teléfono, ingresaba la nómina y
generaba un "Comparativo exploratorio" en PDF que le llegaba al cliente por correo.

Lleva años en implementación y actualizaciones; así se ve hoy.

## Para quién es

**La vendedora en terreno.** Javiera entra a la app, toca "Seleccionar contacto", busca "andes" y elige a Ana Quispe,
gerenta de finanzas de Transportes Los Andes. Escribe 25 trabajadores y $850.000 de remuneración promedio. Mientras
escribe, una tarjeta oscura le muestra el ahorro estimado: **$594.500 al mes, $7.134.000 al año**. Si deja el
contacto vacío, la app se lo dice igual que en 2017: "Debe seleccionar un contacto". Al generar, aparece su comisión
(12 % del honorario mensual: $37.500) y recién al aceptar el informe queda enviado.

![App del vendedor](/banco/capturas/mrci-analisis-contable/app-02-nuevo.webp)

**La gerencia comercial.** Carolina ve el tablero: ahorro propuesto por mes, ranking de vendedores, embudo de
enviados → en negociación → ganados, y las comisiones por pagar (solo de los ganados). Desde el panel cambia el estado
de cada análisis, mantiene las constantes legales (UF, UTM, ingreso mínimo, tasas), los niveles de riesgo, los tipos
de negocio y el equipo con su % de comisión. Si desactiva a un vendedor, ya no puede entrar.

![Tablero de gerencia](/banco/capturas/mrci-analisis-contable/web-d-dash.webp)

**El prospecto.** Recibe un informe que se entiende en un minuto: cada concepto hoy y con MRCI, el ahorro mensual y
anual, el sueldo líquido de su trabajador (idéntico en ambas columnas, porque el ahorro viene de la gestión y no del
bolsillo de nadie) y, si dio ventas y margen, cuánto sube su EBITDA.

![Informe](/banco/capturas/mrci-analisis-contable/app-06-informe.webp)

## Qué calcula

Adapté las reglas a Chile: AFP, salud, SIS, seguro de cesantía, mutual de la Ley 16.744 (básica + adicional por nivel
de riesgo), cotización del empleador, impuesto único por tramos en UTM y tope imponible en UF. MRCI genera ahorro por
tres vías: elimina la administración interna de remuneraciones, baja un nivel de riesgo con gestión de prevención y
recupera la franquicia SENCE; a cambio cobra un honorario por trabajador. Cada fila se redondea a pesos y los totales
son la suma de las filas redondeadas: lo primero que hace un gerente de finanzas es sumar la columna, y tiene que
cuadrar. Todo es un demo con cifras de ejemplo, no válido como asesoría.

## Arquitectura

Es un monorepo con npm workspaces:

```
packages/domain      reglas puras (cálculo, validaciones, estados), sin I/O
packages/ui-tokens   paleta y colores de estado compartidos
apps/server          Express 5 + Mongoose 9
apps/web             React 19 + Vite
apps/mobile          React Native + Expo
```

La decisión central: **el cálculo existe una sola vez**. En 2017 estaba duplicado en PHP y en JavaScript, y cada cambio
legal había que hacerlo dos veces. Hoy la web y la app importan `@mrci/domain` para la estimación en vivo, y el server
lo importa para recalcular antes de mostrar la comisión y antes de guardar. El cliente nunca manda el resultado, solo
la entrada:

```ts
// apps/server/src/services/AnalysisService.ts
async create(sellerId: string, input: Input, acceptedCommission: boolean) {
  if (!acceptedCommission) throw new DomainError('Debes aceptar la comisión para enviar el informe');
  const result = await this.preview(sellerId, input);
  const { settings, seller } = await this.context(sellerId);
  // ...guarda constants, risks y rate junto al análisis: el informe queda congelado
}
```

Si gerencia sube el honorario mañana, los informes ya enviados no cambian. El e2e lo comprueba.

### Capas del server

Rutas → controladores → servicios → repositorios → modelos. Las rutas solo declaran middleware (`requireAuth`,
`requireRole('admin')`, `validate(schema)`); los controladores traducen HTTP; los servicios son los casos de uso; los
repositorios esconden Mongo detrás de interfaces. `container.ts` es el único archivo que decide qué implementación
recibe cada servicio.

### Atomic Design en las dos apps

Web y mobile siguen la misma escalera: átomos (`Icon`, `Button`, `Pill`), moléculas (`RiskSelector`, `ContactCard`,
`AnalysisCard`), organismos (`AnalysisForm`, `LiveCard`, `ContactSheet`, `CommissionSheet`, `ReportView`), plantillas
(`AppShell`, `AdminLayout`) y páginas o pantallas. No es una convención de palabra: ESLint prohíbe que un átomo importe
una molécula o que un organismo hable con la API. Los organismos reciben todo por props, y por eso el informe se prueba
sin servidor.

### SOLID, con el código

- **S.** `tax.ts` solo sabe del impuesto único, `payroll.ts` del imponible y el líquido, `commission.ts` de la comisión.
  `AnalysisPresenter` arma la vista de un análisis; `AnalysisService` decide.
- **O.** Cada fila del comparativo es una estrategia. Sumar un concepto es una clase más en el registro; `compare()` no
  se toca:

  ```ts
  export interface CostConcept {
    readonly key: ConceptKey;
    readonly label: string;
    now(ctx: CostContext): number;
    mrci(ctx: CostContext): number;
  }
  ```

- **L.** `compare()` acepta cualquier lista de `CostConcept`; un test le pasa un concepto inventado y el total sigue
  siendo la suma de filas.
- **I.** Los repositorios están partidos en `AnalysisReader` / `AnalysisWriter` y `UserReader` / `UserWriter`.
  `DashboardService` recibe solo lectores: no puede escribir aunque quiera.
- **D.** Los servicios dependen de interfaces. En producción reciben repos de Mongo; en los tests, repos en memoria y
  un reloj fijo. En la app móvil, `App` recibe la API por props y la reparte por contexto, así el test del flujo
  completo usa un doble.

Entre paquetes la dependencia va en un solo sentido: las apps dependen del dominio, nunca al revés, y el dominio tiene
prohibido (por ESLint) importar Express, Mongoose, React o módulos de Node.

### Clean Code

Nombres del negocio en el código (`monthlySaving`, `levelMrci`, `isCommissionDue`), funciones puras y cortas, dinero
siempre en pesos enteros, el reloj inyectado en vez de un `new Date()` escondido y los mismos mensajes de error en las
tres apps porque salen del mismo esquema zod.

### Tests

| Dónde | Cuántos | Qué prueban |
|---|---|---|
| Dominio (Vitest) | 28 · 100 % líneas | Caso de referencia, tramos del impuesto, tope imponible, SENCE, Strategy, validaciones, transiciones |
| Server (Vitest + Supertest + Mongo en memoria) | 13 | Roles, propiedad de informes, comisión aceptada, constantes congeladas, transiciones inválidas, vendedor desactivado |
| Web (Testing Library) | 12 | Átomos, informe, hook del borrador, página de nuevo análisis |
| Mobile (Testing Library RN) | 7 | Componentes y el flujo completo del vendedor |
| e2e (Playwright, stack real) | 4 | Login, flujo con totales que cuadran, ganar suma comisión, desactivar vendedor |

El demo público además tiene su propio e2e de 28 verificaciones en 390 px y 1280 px, y lo sometí a pruebas de
mutación: si la mutual no baja de nivel, si la comisión se vuelve fija, si se quita el tope imponible, si el informe
recalcula con constantes nuevas o si un vendedor desactivado logra entrar, la suite lo detecta.

## Pruébalo

El demo corre en el navegador con datos ficticios: entra como vendedora, arma un análisis y luego entra como gerencia
para marcarlo ganado y ver cómo sube la comisión por pagar.

![Demo en el celular](/banco/capturas/mrci-analisis-contable/demo-m-new.webp)

Desarrollada por ricorp.cl.
