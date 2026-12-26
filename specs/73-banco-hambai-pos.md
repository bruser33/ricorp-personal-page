# SPEC-73 · Banco de proyectos: Hambai POS 2026 (MVP)

## Origen
App móvil de punto de venta que Pedro desarrolló en 2016 (Ionic 1 + PHP nativo).
Video original: https://www.youtube.com/watch?v=pBXnT9JW-Ww (playlist «Proyectos Informáticos», 27-10-2016).
Pantallas que se ven en el video: login con correo y contraseña; buscador por nombre; campo de código de barras con
escáner por cámara; resultado con precio en etiqueta amarilla; ficha «Detalles de producto» (precio normal tachado,
descuento %, precio con descuento, categoría, descripción, código, insignia «Agotado», botón Agregar); sección
«Compras» con papelera; pie con «TOTAL / Impuestos», «Servicio extra», selector de pago («Efectivo») y «Finalizar».

## Historia
Como Pedro quiero una versión 2026 de Hambai POS, con la misma esencia (azul, flujo buscar/escanear → agregar →
cobrar) pero con interfaz moderna, para sumarla a mi banco de proyectos, publicarla en ricorp.cl y ofrecerla a
minimarkets, botillerías, cafeterías y emprendedores que venden en mesón o en ferias.

## Actores
- **Cajero/a**: vende en el mesón desde el celular o una tablet.
- **Dueño/a**: revisa las ventas del día y el stock.
- **Cliente final**: recibe el comprobante (no usa la app).

## Casos de uso
- **CU-01 Iniciar sesión.** El cajero entra con correo y contraseña. En el demo vienen precargados («Entrar al demo»).
  Error si faltan datos.
- **CU-02 Buscar producto por nombre.** Escribe parte del nombre o la categoría; la lista se filtra al escribir.
- **CU-03 Escanear código de barras.** Toca el ícono de cámara: si el navegador tiene `BarcodeDetector`, lee el
  código con la cámara; si no, puede escribirlo o tocar uno de los códigos de ejemplo. Código encontrado → abre la ficha;
  no encontrado → aviso «Producto no registrado».
- **CU-04 Ver ficha del producto.** Precio normal, descuento (si tiene), precio final, categoría, descripción, código
  y stock. Si el stock es 0 muestra «Agotado» y no deja agregar.
- **CU-05 Agregar al carrito y ajustar.** Agrega con cantidad; en «Compras» puede subir/bajar cantidad o quitar.
  No permite superar el stock.
- **CU-06 Servicio extra.** Agrega un cargo extra opcional (p. ej. delivery o bolsa) con nombre y monto.
- **CU-07 Cobrar.** Elige medio de pago (Efectivo, Débito, Crédito, Transferencia). En efectivo ingresa el monto
  recibido y la app calcula el vuelto; no deja finalizar si el monto es menor al total.
- **CU-08 Comprobante.** Al finalizar muestra un comprobante con número correlativo, detalle, neto, IVA 19 % y total,
  con la leyenda «Comprobante de demostración: no válido como documento tributario». Descuenta el stock.
- **CU-09 Ventas del día.** El dueño ve la lista de ventas del día, el total vendido, el total por medio de pago y
  los productos con stock bajo (≤ 3).
- **CU-10 Reiniciar demo.** Botón que vuelve el catálogo y las ventas a los datos de ejemplo.

## Reglas
- RN-01 **Esencia**: azul Hambai como color de marca, el ícono del celular con el signo $, el nombre «Hambai POS»
  y el orden de la pantalla original (buscador arriba, código de barras, compras, pie de cobro).
- RN-02 **Precios en CLP** con IVA incluido; el comprobante desglosa neto = round(total / 1,19) e IVA = total − neto.
- RN-03 Catálogo de ejemplo: 24 productos de un minimarket chileno, con códigos EAN-13 de prueba (prefijo 780),
  algunos con descuento y uno agotado. Datos inventados.
- RN-04 Estático, sin backend: `client/public/banco/hambai-pos/demo/` (en `/demo/`: `/banco/hambai-pos/` es el post del banco) (HTML/CSS/JS), estado en `localStorage`, sin depender
  de la red. `noindex`. Firma «desarrollada por ricorp.cl» + logo.
- RN-05 Mobile first (390 px), también usable en tablet y escritorio (carrito al costado desde 900 px).
- RN-06 Accesible: botones con texto o `aria-label`, foco visible, contraste AA, `prefers-reduced-motion`.
- RN-07 Textos de UI en español de Chile.

## Alcance del MVP
**Incluye:** CU-01 a CU-10, demo navegable y capturas para el post.
**No incluye:** boleta electrónica real del SII, pagos reales, multiusuario, backend, inventario por proveedor.
**Siguiente versión (para ofrecer):** API Node/Express + MongoDB, boleta electrónica, multi-sucursal, lector USB/Bluetooth.

## Criterios de aceptación
- AC-01 Login: con campos vacíos muestra error; con los datos del demo entra a la caja.
- AC-02 Buscar «leche» filtra a los productos que contienen «leche» en nombre o categoría.
- AC-03 Ingresar un código existente abre su ficha; uno inexistente muestra «Producto no registrado».
- AC-04 La ficha de un producto con descuento muestra el precio normal tachado, el % y el precio final; el agotado
  muestra «Agotado» y el botón Agregar deshabilitado.
- AC-05 Agregar 2 unidades y subir/bajar cantidad actualiza el total; no se puede superar el stock.
- AC-06 Servicio extra suma su monto al total.
- AC-07 Efectivo con monto menor al total no deja finalizar; con monto mayor muestra el vuelto correcto.
- AC-08 Finalizar muestra el comprobante con neto + IVA = total, número correlativo, y descuenta el stock.
- AC-09 «Ventas del día» lista la venta, suma el total y lo agrupa por medio de pago.
- AC-10 A 390 px no hay scroll horizontal; a 1280 px el carrito se ve al costado.
- AC-11 Gate e2e con Playwright que cubre AC-01..AC-10.
