// Navegación con reemplazo del historial, en un objeto para poder espiarla en las pruebas (jsdom no deja
// redefinir location.replace).
export const nav = {
  replace(url: string) {
    location.replace(url);
  },
};
