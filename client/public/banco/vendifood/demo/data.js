// Datos de ejemplo (inventados). Nombres de restaurantes tomados del Vendifood original (2016) como homenaje.
// Coordenadas en km sobre un plano de Santiago con origen en Plaza Italia (x = este, y = norte).
// Precios en CLP con IVA incluido.
window.VF_SEED = {
  addresses: [
    { id: 'casa', label: 'Casa', line: 'Av. Manuel Montt 1235', comuna: 'Providencia', x: 1.2, y: -0.8 },
    { id: 'oficina', label: 'Oficina', line: 'Av. Apoquindo 3000', comuna: 'Las Condes', x: 5.0, y: 1.2 },
    { id: 'nunoa', label: 'Donde la Fran', line: 'Jorge Washington 26', comuna: 'Ñuñoa', x: 3.3, y: -2.6 },
    { id: 'centro', label: 'Centro', line: 'Plaza de Armas s/n', comuna: 'Santiago', x: -1.9, y: 0.0 },
  ],
  restaurants: [
    { id: 'confucio', name: 'Confucio Express', cuisine: 'Wok chino', comuna: 'Providencia', address: 'Av. Providencia 1810', x: 1.8, y: 0.6, open: '11:00', close: '23:30', minOrder: 0, prep: 25, accent: '#C8102E', cover: 'img/r-confucio.webp' },
    { id: 'lamoon', name: 'La Moon', cuisine: 'Sushi nikkei', comuna: 'Bellavista', address: 'Constitución 97', x: 0.2, y: 0.9, open: '12:00', close: '23:00', minOrder: 12000, prep: 30, accent: '#1F6F5C', cover: 'img/r-lamoon.webp' },
    { id: 'burbowl', name: 'Burbowl', cuisine: 'Bowls y hamburguesas', comuna: 'Ñuñoa', address: 'Av. Irarrázaval 3117', x: 2.6, y: -2.4, open: '12:00', close: '22:30', minOrder: 6000, prep: 20, accent: '#2E7D4F', cover: 'img/r-burbowl.webp' },
    { id: 'pizzarium', name: 'Pizzarium', cuisine: 'Pizzas al horno de leña', comuna: 'Las Condes', address: 'Av. Las Condes 9050', x: 8.4, y: 2.6, open: '12:30', close: '23:30', minOrder: 15000, prep: 35, accent: '#B4451F', cover: 'img/r-pizzarium.webp' },
    { id: 'orchid', name: 'Purple Orchid', cuisine: 'Cocina thai', comuna: 'Vitacura', address: 'Av. Vitacura 3520', x: 4.8, y: 3.0, open: '12:00', close: '22:00', minOrder: 10000, prep: 30, accent: '#6B3FA0', cover: 'img/r-orchid.webp' },
    { id: 'marytierra', name: 'Mar y Tierra', cuisine: 'Cocina chilena', comuna: 'Santiago Centro', address: 'San Diego 264', x: -1.6, y: -1.2, open: '10:00', close: '22:00', minOrder: 0, prep: 25, accent: '#1B4F8A', cover: 'img/r-marytierra.webp' },
  ],
  // section: nombre de la sección del menú (acordeón). img: foto del plato.
  dishes: [
    { id: 'd01', r: 'confucio', section: 'Especiales de la casa', name: 'Pollo mongoliano', price: 8900, desc: 'Pollo salteado al wok con cebollín, jengibre y salsa mongoliana dulce.' },
    { id: 'd06', r: 'confucio', section: 'Especiales de la casa', name: 'Pollo miel y ajo', price: 8500, desc: 'Pollo apanado y frito en salsa de ajo y miel, con sésamo tostado.' },
    { id: 'd31', r: 'confucio', section: 'Especiales de la casa', name: 'Cerdo agridulce', price: 8500, desc: 'Cerdo crujiente con piña, pimentón y salsa agridulce de la casa.' },
    { id: 'd03', r: 'confucio', section: 'Arroces y tallarines', name: 'Arroz chaufán especial', price: 7900, desc: 'Arroz salteado con camarón, cerdo, huevo y cebollín.' },
    { id: 'd04', r: 'confucio', section: 'Arroces y tallarines', name: 'Tallarines lo mein', price: 7500, desc: 'Tallarines de huevo salteados con verduras de temporada.' },
    { id: 'd02', r: 'confucio', section: 'Arroces y tallarines', name: 'Chapsui de carne', price: 9500, desc: 'Carne de vacuno con brotes, zanahoria y apio al wok.' },
    { id: 'd05', r: 'confucio', section: 'Sopas', name: 'Sopa wantán', price: 4900, desc: 'Caldo claro con wantanes de cerdo y cebollín.' },

    { id: 'd07', r: 'lamoon', section: 'Rolls', name: 'Acevichado roll', price: 8900, desc: 'Camarón tempura y palta, cubierto de salmón y salsa acevichada. 8 piezas.' },
    { id: 'd34', r: 'lamoon', section: 'Rolls', name: 'Handroll de salmón', price: 4500, desc: 'Salmón, palta y queso crema envuelto en nori crujiente.' },
    { id: 'd10', r: 'lamoon', section: 'Rolls', name: 'Tabla Moon 30 piezas', price: 22900, desc: 'Selección del chef: rolls, nigiris y hosomakis para compartir.' },
    { id: 'd08', r: 'lamoon', section: 'Gohan y bowls', name: 'Gohan de salmón', price: 9900, desc: 'Arroz de sushi, salmón fresco, palta, edamame y sésamo.' },
    { id: 'd09', r: 'lamoon', section: 'Para picar', name: 'Gyozas de cerdo', price: 5500, desc: 'Seis gyozas doradas a la plancha con salsa ponzu.' },
    { id: 'd29', r: 'lamoon', section: 'Para picar', name: 'Edamame', price: 3900, desc: 'Vainas de soya al vapor con sal de mar.' },

    { id: 'd11', r: 'burbowl', section: 'Bowls', name: 'Bowl pollo teriyaki', price: 7900, desc: 'Arroz, pollo teriyaki, edamame, repollo morado y sésamo.' },
    { id: 'd14', r: 'burbowl', section: 'Bowls', name: 'Bowl vegano', price: 7500, desc: 'Garbanzos asados, quinoa, hummus y verduras rostizadas.' },
    { id: 'd12', r: 'burbowl', section: 'Burgers', name: 'Burger doble queso', price: 8500, desc: 'Dos carnes smash, cheddar derretido y pepinillos en pan brioche.' },
    { id: 'd13', r: 'burbowl', section: 'Burgers', name: 'Papas rústicas', price: 3500, desc: 'Papas con piel, romero y sal de mar.' },
    { id: 'd28', r: 'burbowl', section: 'Bebidas y postres', name: 'Limonada menta jengibre', price: 2900, desc: 'Limón exprimido, menta fresca y jengibre. 500 ml.' },
    { id: 'd35', r: 'burbowl', section: 'Bebidas y postres', name: 'Brownie con helado', price: 3900, desc: 'Brownie tibio con helado de vainilla.' },

    { id: 'd15', r: 'pizzarium', section: 'Pizzas', name: 'Margarita', price: 9900, desc: 'Tomate San Marzano, mozzarella fior di latte y albahaca.' },
    { id: 'd16', r: 'pizzarium', section: 'Pizzas', name: 'Pepperoni', price: 11500, desc: 'Salsa de tomate, mozzarella y pepperoni crujiente.' },
    { id: 'd33', r: 'pizzarium', section: 'Pizzas', name: 'Cuatro quesos', price: 11900, desc: 'Mozzarella, gorgonzola, parmesano y queso de cabra.' },
    { id: 'd17', r: 'pizzarium', section: 'Del horno', name: 'Calzone jamón y champiñón', price: 10500, desc: 'Masa cerrada rellena de jamón, champiñones y ricotta.' },
    { id: 'd18', r: 'pizzarium', section: 'Postres', name: 'Tiramisú', price: 4500, desc: 'Mascarpone, café espresso y cacao amargo.' },

    { id: 'd19', r: 'orchid', section: 'Wok y curry', name: 'Pad thai de camarón', price: 10900, desc: 'Tallarines de arroz, camarón, maní, brotes y limón.' },
    { id: 'd20', r: 'orchid', section: 'Wok y curry', name: 'Curry verde de pollo', price: 9900, desc: 'Leche de coco, curry verde, albahaca thai y arroz jazmín.' },
    { id: 'd21', r: 'orchid', section: 'Entradas', name: 'Rollitos primavera', price: 4900, desc: 'Cuatro rollitos de verduras con salsa agridulce.' },
    { id: 'd36', r: 'orchid', section: 'Entradas', name: 'Sopa tom kha', price: 6900, desc: 'Sopa de coco con champiñones, galanga y cilantro.' },
    { id: 'd22', r: 'orchid', section: 'Postres y bebidas', name: 'Arroz con mango', price: 4500, desc: 'Arroz glutinoso, mango fresco y leche de coco.', soldOut: true },
    { id: 'd30', r: 'orchid', section: 'Postres y bebidas', name: 'Té tailandés', price: 3200, desc: 'Té negro especiado con leche, servido con hielo.' },

    { id: 'd23', r: 'marytierra', section: 'Platos de fondo', name: 'Pastel de choclo', price: 8900, desc: 'Pino de carne, pollo, huevo y aceituna bajo pastelera gratinada.' },
    { id: 'd24', r: 'marytierra', section: 'Platos de fondo', name: 'Reineta a la plancha', price: 10500, desc: 'Con ensalada chilena y limón de pica.' },
    { id: 'd32', r: 'marytierra', section: 'Platos de fondo', name: 'Paila marina', price: 11900, desc: 'Caldo de mariscos y pescado servido en greda.' },
    { id: 'd25', r: 'marytierra', section: 'Para compartir', name: 'Chorrillana para dos', price: 13900, desc: 'Papas fritas, carne, cebolla caramelizada y huevos fritos.' },
    { id: 'd26', r: 'marytierra', section: 'Para compartir', name: 'Empanada de pino', price: 2900, desc: 'Horneada, con pino de carne, huevo y aceituna.' },
    { id: 'd27', r: 'marytierra', section: 'Postres', name: 'Mote con huesillo', price: 2500, desc: 'Bien helado, con huesillos y mote de trigo.' },
  ],
  users: [
    { id: 'u-cliente', role: 'cliente', name: 'Camila Rojas', email: 'camila@vendifood.cl' },
    { id: 'u-rest', role: 'restaurante', name: 'Kenji Morales', email: 'lamoon@vendifood.cl', restaurantId: 'lamoon' },
    { id: 'u-rider', role: 'repartidor', name: 'Diego Paredes', email: 'diego@vendifood.cl' },
  ],
  demoPassword: 'demo2026',
};
