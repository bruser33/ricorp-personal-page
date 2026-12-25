import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useLang } from '../i18n';
import { ApiError, API_BASE, bancoApi } from '../lib/bancoApi';
import { RUTAS, alNavegar, navegar } from '../lib/rutas';
import { Footline } from './Footline';
import './Banco.css';

/* Login / registro del Banco de proyectos (SPEC-75 AC-03), con el lenguaje del sitio: fondo oscuro,
   el glow azul→magenta, el logo de ricorp.cl y la entrada animada de Lab. Usa el sistema de cuentas
   existente (/api/auth, SPEC-32/72) con la audiencia 'ricorp'. Google aparece solo si el server lo
   tiene configurado (/api/auth/config); vuelve a /banco/. */
type Modo = 'entrar' | 'crear';

const BASE = import.meta.env.BASE_URL;

function textoError(e: unknown, esp: boolean): { general?: string; campos: Record<string, string> } {
  if (!(e instanceof ApiError)) return { general: esp ? 'Algo salió mal. Reintenta.' : 'Something went wrong. Try again.', campos: {} };
  if (e.status === 0) return { general: esp ? 'Sin conexión con el servidor. Revisa tu internet y reintenta.' : 'No connection to the server. Try again.', campos: {} };
  const campos: Record<string, string> = {};
  const f = e.fields || {};
  if (f.email) campos.email = esp ? 'Ese correo no parece válido.' : "That email doesn't look right.";
  if (f.name) campos.name = esp ? 'Escribe tu nombre.' : 'Enter your name.';
  if (f.password) campos.password = esp ? 'Mínimo 8 caracteres, con letras y números (y distinta de tu correo).' : 'At least 8 characters, with letters and numbers (not your email).';
  const porCodigo: Record<string, [string, string]> = {
    invalid_credentials: ['Correo o contraseña incorrectos.', 'Wrong email or password.'],
    email_taken: ['Ya tienes una cuenta con este correo: inicia sesión.', 'You already have an account with this email: log in.'],
    too_many_attempts: ['Demasiados intentos. Prueba de nuevo en 15 minutos.', 'Too many attempts. Try again in 15 minutes.'],
  };
  const g = porCodigo[e.code];
  return { general: g ? (esp ? g[0] : g[1]) : Object.keys(campos).length ? undefined : e.message, campos };
}

export function BancoIngresar() {
  const { lang } = useLang();
  const esp = lang === 'esp';
  const [modo, setModo] = useState<Modo>('entrar');
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [clave, setClave] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState<{ general?: string; campos: Record<string, string> }>({ campos: {} });
  const [google, setGoogle] = useState(false);
  const ggParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('gg') : null;

  useEffect(() => {
    bancoApi.authConfig().then((c) => setGoogle(Boolean(c.google))).catch(() => setGoogle(false));
  }, []);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const campos: Record<string, string> = {};
    if (modo === 'crear' && !nombre.trim()) campos.name = esp ? 'Escribe tu nombre.' : 'Enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) campos.email = esp ? 'Ese correo no parece válido.' : "That email doesn't look right.";
    if (!clave) campos.password = esp ? 'Escribe tu contraseña.' : 'Enter your password.';
    if (Object.keys(campos).length) return setErr({ campos });
    setErr({ campos: {} });
    setEnviando(true);
    try {
      if (modo === 'crear') await bancoApi.register(nombre.trim(), email.trim(), clave);
      else await bancoApi.login(email.trim(), clave);
      navegar('banco');
    } catch (ex) {
      setErr(textoError(ex, esp));
      setEnviando(false);
    }
  };

  const ggError = ggParam && !['ok', 'nuevo'].includes(ggParam) ? (esp ? 'No se pudo entrar con Google. Prueba con tu correo.' : "Couldn't sign in with Google. Try your email.") : null;

  return (
    <section id="banco-ingresar" className="bk-auth">
      <div className="container bk-auth__inner">
        <div className="bk-auth__card">
          <img src={BASE + 'ricorp-logo.svg'} alt="RICORP" className="bk-auth__logo" />
          <h1 className="bk-auth__title">
            {modo === 'entrar' ? (esp ? 'Entra a tu ' : 'Log in to your ') : esp ? 'Crea tu cuenta del ' : 'Create your '}
            <span className="gradient-text">{esp ? 'banco de proyectos' : 'project bank'}</span>
            {modo === 'crear' && !esp ? ' account' : ''}
          </h1>
          <div className="bk-tabs" role="tablist" aria-label={esp ? 'Entrar o crear cuenta' : 'Log in or sign up'}>
            {(['entrar', 'crear'] as Modo[]).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={modo === m}
                className={`bk-tabs__btn${modo === m ? ' is-active' : ''}`}
                onClick={() => {
                  setModo(m);
                  setErr({ campos: {} });
                }}
              >
                {m === 'entrar' ? (esp ? 'Iniciar sesión' : 'Log in') : esp ? 'Crear cuenta' : 'Sign up'}
              </button>
            ))}
          </div>

          {google && (
            <>
              <a className="bk-btn bk-btn--google bk-btn--block" href={`${API_BASE}/api/auth/google/start?r=${encodeURIComponent('/banco/')}`}>
                <span aria-hidden="true" className="bk-g">G</span> {esp ? 'Continuar con Google' : 'Continue with Google'}
              </a>
              <p className="bk-or">
                <span>{esp ? 'o con tu correo' : 'or with your email'}</span>
              </p>
            </>
          )}
          {ggError && (
            <p className="bk-error" role="alert">
              {ggError}
            </p>
          )}

          <form className="bk-form" onSubmit={enviar} noValidate>
            {modo === 'crear' && (
              <label className="bk-field">
                <span>{esp ? 'Nombre' : 'Name'}</span>
                <input value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" aria-invalid={!!err.campos.name} />
                {err.campos.name && <small className="bk-field__err">{err.campos.name}</small>}
              </label>
            )}
            <label className="bk-field">
              <span>{esp ? 'Correo' : 'Email'}</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="tu@correo.com" aria-invalid={!!err.campos.email} />
              {err.campos.email && <small className="bk-field__err">{err.campos.email}</small>}
            </label>
            <label className="bk-field">
              <span>{esp ? 'Contraseña' : 'Password'}</span>
              <input
                type="password"
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                autoComplete={modo === 'crear' ? 'new-password' : 'current-password'}
                aria-invalid={!!err.campos.password}
              />
              {err.campos.password && <small className="bk-field__err">{err.campos.password}</small>}
              {modo === 'crear' && !err.campos.password && <small>{esp ? 'Mínimo 8 caracteres, con letras y números.' : 'At least 8 characters, letters and numbers.'}</small>}
            </label>
            {err.general && (
              <p className="bk-error" role="alert">
                {err.general}
              </p>
            )}
            <button type="submit" className="bk-btn bk-btn--primary bk-btn--block" disabled={enviando}>
              {enviando ? (esp ? 'Un momento…' : 'One moment…') : modo === 'entrar' ? (esp ? 'Entrar' : 'Log in') : esp ? 'Crear cuenta' : 'Sign up'}
            </button>
          </form>
          <p className="bk-auth__back">
            <a href={RUTAS.banco} onClick={alNavegar('banco')}>
              ← {esp ? 'Volver al banco' : 'Back to the bank'}
            </a>
          </p>
        </div>
      </div>
      <Footline />
    </section>
  );
}
