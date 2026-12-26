// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import AdminShell from './AdminShell';
import { SECTIONS } from '../util';

// Menú de secciones del super admin: en escritorio se cortaba desde "Horario" (fila deslizable sin barra dentro de
// 1120 px). Ahora todas las secciones del menú están en el DOM y la lista se envuelve en varias filas.
afterEach(cleanup);

describe('AdminShell · menú de secciones', () => {
  it('muestra un enlace por cada sección visible (no las ocultas) y marca la activa', () => {
    render(<AdminShell section="horario"><p>contenido</p></AdminShell>);
    const nav = screen.getByRole('navigation', { name: 'Secciones del panel' });
    const links = within(nav).getAllByRole('link');
    const visible = SECTIONS.filter((s) => !s.hidden);
    expect(visible).toHaveLength(14);
    expect(links.map((a) => a.getAttribute('href'))).toEqual(visible.map((s) => s.path));
    expect(within(nav).queryByRole('link', { name: 'Avisos' })).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'Estilos' })).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'Configuración' })).toBeNull();
    expect(within(nav).getByRole('link', { name: 'Horario' }).getAttribute('aria-current')).toBe('page');
  });

  it('el CSS envuelve el menú en escritorio y solo lo hace deslizable en el teléfono, con barra visible', () => {
    // vitest vacía el CSS importado: se lee el archivo desde el disco.
    const css = readFileSync(resolve(import.meta.dirname, '../admin.css'), 'utf8');
    const base = css.match(/^\.adm-nav ul \{([^}]*)\}/m)?.[1] ?? '';
    expect(base).toMatch(/flex-wrap:\s*wrap/);
    expect(base).not.toMatch(/overflow-x/);
    expect(css).not.toMatch(/\.adm-nav ul::-webkit-scrollbar \{\s*display:\s*none/);
    const phone = css.match(/@media \(max-width: 600px\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(phone).toMatch(/overflow-x:\s*auto/);
    expect(phone).toMatch(/scrollbar-width:\s*thin/);
  });
});
