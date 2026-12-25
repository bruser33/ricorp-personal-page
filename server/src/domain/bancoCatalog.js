/* Catálogo del Banco de proyectos del lado del SERVER (SPEC-75). Es la única fuente de los repos
   privados: el front (client/src/data/banco.ts) tiene portada, personas y demo, pero NUNCA el repo
   (RN-02, AC-02). Las URLs salen solo por GET /api/banco/projects a un suscriptor activo.
   `repo` es 'owner/nombre' en GitHub; al activarse una suscripción se invita al suscriptor a
   todos los repos de esta lista. Agregar un proyecto = un bloque acá + uno en banco.ts con el
   mismo `slug`. */
export const BANCO_CATALOG = [
  { slug: 'hambai-pos', name: 'Hambai POS', repo: 'bruser33/hambai-pos' },
];

export const bancoRepos = (catalog = BANCO_CATALOG) => [...new Set(catalog.map((p) => p.repo))];
