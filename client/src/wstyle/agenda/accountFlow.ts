import { ApiError, type User } from './api';
import { staffPanel } from '../links';

// SPEC-72: decisiones del flujo de cuenta (sin React), compartidas por AuthPanel, AccountMail y AccountPages.

export type AuthView =
  | { k: 'email' }
  | { k: 'register' }
  | { k: 'login'; notice?: string }
  | { k: 'social' }                         // SPEC-72: la cuenta existe y no tiene contraseña (entra con Google/Facebook)
  | { k: 'forgot'; create?: boolean; fromEmail?: boolean } // create: "Crear una contraseña" para una cuenta sin contraseña; fromEmail: vino desde la 1.ª pantalla
  | { k: 'forgot_sent'; fromEmail?: boolean }
  | { k: 'fb_link'; token: string; email: string }
  | { k: 'gg_link'; token: string; email: string }
  | { k: 'fb_email'; token: string }
  | { k: 'check_email'; linkSent?: boolean };      // linkSent false: el link para vincular no salió (RN-02)

/* SPEC-72 RN-08: una cuenta sin contraseña nunca ve el campo contraseña ni "Correo o contraseña incorrectos". */
export function viewAfterEmailStatus(st: { exists: boolean; hasPassword: boolean }): AuthView {
  if (!st.exists) return { k: 'register' };
  return st.hasPassword ? { k: 'login' } : { k: 'social' };
}

/* "Crear una contraseña": el paso de recuperar con el correo ya escrito (el link deja crearla, /api/auth/reset). */
export const createPasswordView = (): AuthView => ({ k: 'forgot', create: true });

/* Aviso tras crear la cuenta según verificationSent: true / false / desconocido (null o undefined, RN-06). */
export function welcomeText(firstName: string, verificationSent?: boolean | null) {
  if (verificationSent === true) return `¡Listo, ${firstName}! Te enviamos un correo para confirmar tu email.`;
  if (verificationSent === false) return `¡Listo, ${firstName}! Tu cuenta quedó creada, pero no pudimos enviarte el correo de confirmación. Puedes reservar igual.`;
  return `¡Listo, ${firstName}! Tu cuenta quedó creada.`;
}

export interface ResendOutcome { tone: 'ok' | 'error'; text: string; wa?: boolean }

const MAIL_FAILED = 'No pudimos enviar el correo ahora. Inténtalo más tarde o escríbenos por WhatsApp.';

/* Resultado real de "Reenviar el correo": la respuesta del server o el error. */
export function resendOutcome(result: { ok: boolean; alreadyVerified?: boolean } | null, error: unknown, email: string | null): ResendOutcome {
  if (error) {
    if (error instanceof ApiError && error.status === 429) return { tone: 'error', text: 'Ya te enviamos uno hace poco. Espera un minuto para pedir otro.' };
    return { tone: 'error', text: MAIL_FAILED, wa: true };
  }
  if (result?.alreadyVerified) return { tone: 'ok', text: 'Tu correo ya está confirmado.' };
  if (result?.ok) return { tone: 'ok', text: `Te enviamos un link nuevo a ${email ?? 'tu correo'}. Revisa también spam.` };
  return { tone: 'error', text: MAIL_FAILED, wa: true };
}

/* SPEC-72 RN-09: qué muestra /wstyle/cuenta/. Con ?acceso=1 (botón "Entrar" del header) el staff con sesión PREVIA va
   directo a su panel; si acaba de iniciar sesión aquí, elige entre su panel y seguir como cliente. */
export type AccountScreen = 'auth' | 'redirect' | 'choice' | 'account';
export function accountScreen({ user, fromHeader, authedHere, asClient }: { user: User | null; fromHeader: boolean; authedHere: boolean; asClient: boolean }): AccountScreen {
  if (!user) return 'auth';
  if (!fromHeader || !staffPanel(user.roles)) return 'account';
  if (!authedHere) return 'redirect';
  return asClient ? 'account' : 'choice';
}


/* RN-09: volver de Google/Facebook con la sesión recién creada (?gg=ok|nuevo / ?fb=ok|nuevo) cuenta como "acaba de
   iniciar sesión aquí", aunque la página se haya recargado: se ofrece la elección en vez de redirigir. */
export const justSignedInSocially = (r: { fb: string } | null | undefined) => r?.fb === 'ok' || r?.fb === 'nuevo';
