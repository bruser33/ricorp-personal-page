import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import AuthPanel from './AuthPanel';

// El panel de entrar es el mismo para cliente (/wstyle/cuenta/), barbero (/wstyle/pro/) y admin (/wstyle/admin/).
// "¿Olvidaste tu contraseña?" tiene que verse desde la primera pantalla, no solo tras escribir un correo que exista.
describe('AuthPanel: recuperar contraseña', () => {
  it('la primera pantalla (correo) ofrece "¿Olvidaste tu contraseña?"', () => {
    const html = renderToStaticMarkup(<AuthPanel facebook returnTo="/wstyle/pro/" title="Entrar" onAuthed={() => {}} />);
    expect(html).toContain('Continuar con email');
    expect(html).toContain('¿Olvidaste tu contraseña?');
  });

  it('también en el panel de admin (sin Facebook)', () => {
    const html = renderToStaticMarkup(<AuthPanel facebook={false} returnTo="/wstyle/admin/" title="Entrar al panel" onAuthed={() => {}} />);
    expect(html).toContain('¿Olvidaste tu contraseña?');
  });
});
