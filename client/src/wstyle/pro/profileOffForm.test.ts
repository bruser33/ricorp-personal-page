/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Bug prod (Perfil → Ausencias en Android ~800px): el formulario usaba la clase .pro-off, que también es el bloque
// rayado de la grilla de la agenda (position:absolute, borde dorado al hover). El formulario salía de su tarjeta y
// tapaba "¿Haces domicilio?". Se leen del disco porque vitest vacía los .css importados.
const DIR = import.meta.dirname;
const page = readFileSync(join(DIR, 'pages/ProfilePage.tsx'), 'utf8');
const css = readFileSync(join(DIR, 'pro.css'), 'utf8');

describe('formulario de ausencias del perfil', () => {
  it('no reutiliza la clase del bloque de la grilla (.pro-off)', () => {
    expect(page).not.toMatch(/className="pro-off[" ]/);
    expect(page).toContain('className="pro-offform"');
  });
  it('sus reglas no posicionan el formulario fuera del flujo', () => {
    const rules = [...css.matchAll(/\.pro-offform[^{]*\{([^}]*)\}/g)].map((m) => m[1]);
    expect(rules.length).toBeGreaterThan(0);
    for (const body of rules) expect(body).not.toMatch(/position:\s*(absolute|fixed)/);
  });
});
