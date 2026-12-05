import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError, type User } from './api';
import AuthPanel from './components/AuthPanel';
import { ResendMessage, WelcomeNotice } from './components/AccountMail';
import { AccountPage, StaffChoice } from './pages/AccountPages';
import { accountScreen, createPasswordView, resendOutcome, viewAfterEmailStatus, welcomeText } from './accountFlow';
import type { AgendaCtx } from './ctx';

// SPEC-72 (client). El repo no tiene DOM de pruebas: lo que decide cada pantalla son funciones puras y lo que se ve
// se comprueba con render estático (como gate.test.tsx).
const WA = 'https://wa.me/56955550000';
const base: User = { id: 'u1', name: 'Camila Soto', email: 'camila@correo.cl', emailVerified: false, phone: '+56912345678', roles: ['client'], providers: ['email'] };
const noop = () => {};

describe('AC-07 aviso de bienvenida honesto (verificationSent)', () => {
  it('false → "no pudimos enviarte el correo de confirmación" + [Reenviar el correo]; nunca "Te enviamos un correo"', () => {
    expect(welcomeText('Camila', false)).toBe('¡Listo, Camila! Tu cuenta quedó creada, pero no pudimos enviarte el correo de confirmación. Puedes reservar igual.');
    const html = renderToStaticMarkup(<WelcomeNotice name="Camila" verificationSent={false} email="camila@correo.cl" whatsapp={WA} />);
    expect(html).toContain('no pudimos enviarte el correo de confirmación');
    expect(html).toContain('Reenviar el correo');
    expect(html).not.toContain('Te enviamos un correo');
  });

  it('true → "Te enviamos un correo para confirmar tu email" (sin botón)', () => {
    const html = renderToStaticMarkup(<WelcomeNotice name="Camila" verificationSent email="camila@correo.cl" whatsapp={null} />);
    expect(html).toContain('¡Listo, Camila! Te enviamos un correo para confirmar tu email.');
    expect(html).not.toContain('Reenviar el correo');
  });

  it('desconocido (RN-06, AC-10) → "Tu cuenta quedó creada." + [Reenviar el correo]; no afirma el envío', () => {
    expect(welcomeText('Camila', null)).toBe('¡Listo, Camila! Tu cuenta quedó creada.');
    expect(welcomeText('Camila', undefined)).toBe('¡Listo, Camila! Tu cuenta quedó creada.');
    const html = renderToStaticMarkup(<WelcomeNotice name="Camila" verificationSent={null} email="camila@correo.cl" whatsapp={null} />);
    expect(html).toContain('Reenviar el correo');
    expect(html).not.toContain('Te enviamos');
  });
});

describe('AC-08 [Reenviar el correo] muestra el resultado real', () => {
  it('ok → "Te enviamos un link nuevo a <correo>. Revisa también spam."', () => {
    expect(resendOutcome({ ok: true }, null, 'camila@correo.cl')).toEqual({ tone: 'ok', text: 'Te enviamos un link nuevo a camila@correo.cl. Revisa también spam.' });
  });
  it('ok: false → "No pudimos enviar el correo ahora" con WhatsApp', () => {
    const out = resendOutcome({ ok: false }, null, 'camila@correo.cl');
    expect(out.text).toBe('No pudimos enviar el correo ahora. Inténtalo más tarde o escríbenos por WhatsApp.');
    expect(out.tone).toBe('error');
    const html = renderToStaticMarkup(<ResendMessage outcome={out} whatsapp={WA} />);
    expect(html).toContain(`href="${WA}"`);
    expect(renderToStaticMarkup(<ResendMessage outcome={out} whatsapp={null} />)).not.toContain('href=');
  });
  it('429 → "Espera un minuto"', () => {
    const out = resendOutcome(null, new ApiError(429, 'too_many_requests', 'Ya te enviamos uno hace poco.'), 'camila@correo.cl');
    expect(out.text).toBe('Ya te enviamos uno hace poco. Espera un minuto para pedir otro.');
  });
  it('un error (sin conexión) nunca dice "Te enviamos un link nuevo" (el de Mi cuenta tragaba el error)', () => {
    const out = resendOutcome(null, new ApiError(0, 'network', 'x'), 'camila@correo.cl');
    expect(out.tone).toBe('error');
    expect(out.text).not.toContain('Te enviamos');
  });
  it('ya verificado → lo dice, sin afirmar un envío', () => {
    expect(resendOutcome({ ok: true, alreadyVerified: true }, null, 'camila@correo.cl').text).toBe('Tu correo ya está confirmado.');
  });
});

describe('AC-12 cuentas que entran con Google/Facebook', () => {
  it('email-status: existe sin contraseña → paso social; con contraseña → Entrar; no existe → Crear cuenta', () => {
    expect(viewAfterEmailStatus({ exists: true, hasPassword: false })).toEqual({ k: 'social' });
    expect(viewAfterEmailStatus({ exists: true, hasPassword: true })).toEqual({ k: 'login' });
    expect(viewAfterEmailStatus({ exists: false, hasPassword: false })).toEqual({ k: 'register' });
  });

  it('muestra el aviso, solo los proveedores activos y "Crear una contraseña"; nunca el campo contraseña', () => {
    const html = renderToStaticMarkup(<AuthPanel facebook={false} google returnTo="/wstyle/cuenta/" onAuthed={noop} initialView={{ k: 'social' }} initialEmail="diego@gmail.com" />);
    expect(html).toContain('Esta cuenta entra con Google o Facebook.');
    expect(html).toContain('Continuar con Google');
    expect(html).not.toContain('Continuar con Facebook');
    expect(html).toContain('Crear una contraseña');
    expect(html).toContain('Usar otro correo');
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain('Correo o contraseña incorrectos');
    const both = renderToStaticMarkup(<AuthPanel facebook google returnTo="/wstyle/cuenta/" onAuthed={noop} initialView={{ k: 'social' }} initialEmail="diego@gmail.com" />);
    expect(both).toContain('Continuar con Facebook');
  });

  it('sin proveedores activos (CB-08): solo "Crear una contraseña" con "Tu cuenta no tiene contraseña todavía."', () => {
    const html = renderToStaticMarkup(<AuthPanel facebook={false} returnTo="/wstyle/cuenta/" onAuthed={noop} initialView={{ k: 'social' }} initialEmail="diego@gmail.com" />);
    expect(html).toContain('Tu cuenta no tiene contraseña todavía.');
    expect(html).toContain('Crear una contraseña');
    expect(html).not.toContain('Continuar con Google');
    expect(html).not.toContain('Esta cuenta entra con Google o Facebook');
    expect(html).not.toContain('type="password"');
  });

  it('"Crear una contraseña" abre recuperar con el correo ya escrito', () => {
    expect(createPasswordView()).toEqual({ k: 'forgot', create: true });
    const html = renderToStaticMarkup(<AuthPanel facebook={false} returnTo="/wstyle/cuenta/" onAuthed={noop} initialView={createPasswordView()} initialEmail="diego@gmail.com" />);
    expect(html).toContain('Crear una contraseña');
    expect(html).toContain('value="diego@gmail.com"');
    expect(html).not.toContain('type="password"');
  });

  it('"revisa tu correo" de recuperar sugiere spam o WhatsApp (RN-03: misma respuesta)', () => {
    const html = renderToStaticMarkup(<AuthPanel facebook={false} returnTo="/wstyle/cuenta/" onAuthed={noop} initialView={{ k: 'forgot_sent' }} whatsapp={WA} />);
    expect(html).toContain('Si existe una cuenta con ese correo, te enviamos un link.');
    expect(html).toContain('Si no llega en unos minutos, revisa spam o escríbenos por');
    expect(html).toContain(`href="${WA}"`);
  });
});

describe('AC-13 staff que entra desde "Entrar" (?acceso=1)', () => {
  const admin: User = { ...base, roles: ['superadmin'] };
  const barber: User = { ...base, roles: ['barber', 'client'] };

  it('con sesión previa de superadmin → redirige al panel (como hoy)', () => {
    expect(accountScreen({ user: admin, fromHeader: true, authedHere: false, asClient: false })).toBe('redirect');
  });
  it('recién entró como superadmin → elección, sin redirigir', () => {
    expect(accountScreen({ user: admin, fromHeader: true, authedHere: true, asClient: false })).toBe('choice');
    expect(accountScreen({ user: admin, fromHeader: true, authedHere: true, asClient: true })).toBe('account');
  });
  it('recién entró como barbero (CB-09) → elección; cliente → Mi cuenta sin elección; sin ?acceso=1 → Mi cuenta', () => {
    expect(accountScreen({ user: barber, fromHeader: true, authedHere: true, asClient: false })).toBe('choice');
    expect(accountScreen({ user: base, fromHeader: true, authedHere: true, asClient: false })).toBe('account');
    expect(accountScreen({ user: admin, fromHeader: false, authedHere: true, asClient: false })).toBe('account');
    expect(accountScreen({ user: null, fromHeader: true, authedHere: false, asClient: false })).toBe('auth');
  });

  it('la elección de administración tiene [Ir al panel de administración] y [Seguir como cliente]', () => {
    const html = renderToStaticMarkup(<StaffChoice roles={['superadmin']} busy={false} onClient={noop} />);
    expect(html).toContain('Entraste con una cuenta de administración');
    expect(html).toContain('href="/wstyle/admin/"');
    expect(html).toContain('Ir al panel de administración');
    expect(html).toContain('Seguir como cliente');
  });
  it('la de barbero dice "Ir a mi panel de barbero"', () => {
    const html = renderToStaticMarkup(<StaffChoice roles={['barber']} busy={false} onClient={noop} />);
    expect(html).toContain('Entraste con una cuenta de barbero');
    expect(html).toContain('href="/wstyle/pro/"');
    expect(html).toContain('Ir a mi panel de barbero');
  });

  describe('AccountPage', () => {
    const g = globalThis as unknown as { location?: unknown };
    let prev: unknown;
    beforeAll(() => { prev = g.location; g.location = { search: '?acceso=1', pathname: '/wstyle/cuenta/', href: 'http://localhost/wstyle/cuenta/?acceso=1', replace: noop }; });
    afterAll(() => { g.location = prev; });
    const session = (user: User | null, over: Partial<AgendaCtx['session']> = {}): AgendaCtx['session'] => ({
      user, setUser: noop, status: 'ready', waking: false, facebook: false, google: false, refresh: async () => user, logout: async () => {}, ...over,
    } as AgendaCtx['session']);
    const ctx = (s: AgendaCtx['session']): AgendaCtx => ({ session: s, whatsapp: null, fbReturn: null });

    it('sesión previa de superadmin → "Abriendo tu panel…"', () => {
      expect(renderToStaticMarkup(<AccountPage ctx={ctx(session(admin))} />)).toContain('Abriendo tu panel…');
    });
    it('cargando y despertando → "Despertando la agenda…"', () => {
      expect(renderToStaticMarkup(<AccountPage ctx={ctx(session(null, { status: 'loading' }))} />)).toContain('Cargando tu cuenta…');
      expect(renderToStaticMarkup(<AccountPage ctx={ctx(session(null, { status: 'loading', waking: true }))} />)).toContain('Despertando la agenda… puede tardar hasta un minuto.');
    });
    it('Mi cuenta sin confirmar: [Reenviar el correo] (no "Reenviar el link")', () => {
      g.location = { search: '', pathname: '/wstyle/cuenta/', href: 'http://localhost/wstyle/cuenta/', replace: noop };
      const html = renderToStaticMarkup(<AccountPage ctx={ctx(session(base))} />);
      expect(html).toContain('Aún no confirmas tu correo.');
      expect(html).toContain('Reenviar el correo');
      expect(html).not.toContain('Te enviamos un link nuevo');
    });
  });
});
