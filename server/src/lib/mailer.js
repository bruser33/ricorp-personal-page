/* Correo de la agenda y de las cuentas (RN-17, RN-21, RN-22). Prioridad:
   Resend → buzón SMTP local (SMTP_HOST/SMTP_PORT, sin auth: Mailpit en desarrollo) →
   SMTP de Gmail (SMTP_USER/SMTP_PASS) → dry-run. MAIL_DRY_RUN=1 fuerza el dry-run
   (desarrollo y tests): nada sale, y lo "enviado" queda en `outbox` para revisarlo. */
import { Resend } from 'resend';
import nodemailer from 'nodemailer';

/* `resendClient`: para pruebas (borde HTTP de Resend, servicio externo); por defecto el SDK real. */
export function createMailer({ env = process.env, logger = console, resendClient = null } = {}) {
  const forceDry = ['1', 'true'].includes(String(env.MAIL_DRY_RUN || '').toLowerCase());
  const from = env.MAIL_FROM || env.CONTACT_FROM || 'WS Style <onboarding@resend.dev>';
  const resend = !forceDry && env.RESEND_API_KEY ? resendClient || new Resend(env.RESEND_API_KEY) : null;
  const smtpPass = (env.SMTP_PASS || '').replace(/\s+/g, '');
  /* Buzón local (SPEC-36): Mailpit/MailHog escuchan SMTP sin TLS ni auth (p.ej. localhost:1025)
     y muestran los correos en su web. Si además vienen SMTP_USER/SMTP_PASS se usan como auth. */
  const smtpHost = String(env.SMTP_HOST || '').trim();
  const local =
    !forceDry && !resend && smtpHost
      ? nodemailer.createTransport({
          host: smtpHost,
          port: Number(env.SMTP_PORT) || 1025,
          secure: false,
          ignoreTLS: !(env.SMTP_USER && smtpPass),
          ...(env.SMTP_USER && smtpPass ? { auth: { user: env.SMTP_USER, pass: smtpPass } } : {}),
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
        })
      : null;
  const smtp =
    !forceDry && !resend && !local && env.SMTP_USER && smtpPass
      ? nodemailer.createTransport({ service: 'gmail', auth: { user: env.SMTP_USER, pass: smtpPass }, connectionTimeout: 10_000 })
      : null;
  const mode = resend ? 'resend' : local ? 'smtp-local' : smtp ? 'smtp' : 'dry-run';
  const outbox = [];
  /* SPEC-72: el remitente de prueba de Resend solo entrega al dueño de la cuenta Resend; a cualquier otro
     destinatario responde error. Se avisa al arrancar y /api/health lo expone como booleano (sin la dirección). */
  const sandbox = mode === 'resend' && /@resend\.dev>?\s*$/i.test(String(from).trim());
  if (sandbox) {
    (logger.warn ?? logger.log).call(
      logger,
      '[mail] MAIL_FROM usa el remitente de prueba de Resend: solo llega al dueño de la cuenta Resend. Configura MAIL_FROM con un dominio verificado.',
    );
  }

  async function send({ to, subject, text, html, template }) {
    if (!to) return { ok: false, status: 'failed', error: 'no recipient' };
    const mail = { from, to: [to], subject, text, html };
    if (mode === 'dry-run') {
      outbox.push({ to, subject, text, html, template, at: new Date() });
      /* Nunca el cuerpo completo en el log: puede llevar links de un solo uso. */
      logger.log(`[mail] dry-run → ${maskEmail(to)} · ${subject}`);
      return { ok: true, status: 'dry-run' };
    }
    try {
      if (mode === 'resend') {
        const { error } = await resend.emails.send(mail);
        if (error) throw new Error(error.message || String(error));
      } else {
        await (local || smtp).sendMail({ ...mail, to });
      }
      return { ok: true, status: 'sent' };
    } catch (err) {
      /* Una sola línea por fallo: plantilla, destinatario enmascarado, modo y motivo. `logged` evita que quien
         llama la repita (SPEC-72). */
      logger.error(`[mail] error ${template || '-'} → ${maskEmail(to)} (${mode}) · ${subject}: ${err.message}`);
      return { ok: false, status: 'failed', error: err.message, logged: true };
    }
  }

  return { send, outbox, mode, sandbox };
}

/* "camila@correo.cl" → "ca***@correo.cl": los logs dicen a quién sin guardar el correo completo. */
export function maskEmail(email) {
  const s = String(email || '');
  const at = s.lastIndexOf('@');
  if (at < 0) return s ? `${s.slice(0, 2)}***` : '(sin correo)';
  return `${s.slice(0, Math.min(2, at))}***${s.slice(at)}`;
}
