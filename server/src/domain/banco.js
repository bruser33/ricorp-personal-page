/* Banco de proyectos de ricorp.cl (SPEC-75): suscripción con Mercado Pago (preapproval) y acceso de
   solo lectura a los repos privados en GitHub.

   - RN-02: el acceso se decide SOLO acá, a partir de BancoSubscription.status.
   - RN-04: el webhook verifica la firma y NO confía en el cuerpo: vuelve a leer el preapproval en
     Mercado Pago. Es idempotente: cada notificación (x-request-id) se procesa una vez y una
     transición al mismo estado no repite la llamada a GitHub.
   - RN-01: Mercado Pago corre con las credenciales que haya en BANCO_MP_ACCESS_TOKEN (TEST-… =
     modo prueba). Pasar a producción es solo cambiar variables.
   - RN-05: el token de GitHub vive en lib/github.js y nunca entra en un log ni en una respuesta. */
import crypto from 'node:crypto';
import { BancoSubscription, User } from '../models/index.js';
import { HttpError } from '../lib/errors.js';
import { createMercadoPagoClient, verifySignature } from '../lib/mercadopago.js';
import { createGithubAccess, isGithubUsername } from '../lib/github.js';
import { BANCO_CATALOG, bancoRepos } from './bancoCatalog.js';

export const BANCO_WEBHOOK_PATH = '/api/banco/webhook';
export const DEFAULT_PRICE_CLP = 17_990;
const MAX_EVENTS = 50;

/* Estado del preapproval en Mercado Pago → estado del acceso. `pending` no cambia nada. */
export const MP_TO_STATUS = { authorized: 'active', paused: 'inactive', cancelled: 'inactive' };

export function createBanco({ env, clock, logger, frontUrl, mercadoPagoFetch = fetch, githubFetch = fetch, catalog = BANCO_CATALOG }) {
  const mp = createMercadoPagoClient({ accessToken: env.BANCO_MP_ACCESS_TOKEN, fetchImpl: mercadoPagoFetch, baseUrl: env.MP_API_BASE });
  const github = createGithubAccess({ token: env.GITHUB_BANCO_TOKEN, fetchImpl: githubFetch, baseUrl: env.GITHUB_API_BASE });
  const repos = bancoRepos(catalog);
  const price = Math.round(Number(env.BANCO_PRICE_CLP) || DEFAULT_PRICE_CLP);
  const siteUrl = String(env.PUBLIC_SITE_URL || frontUrl).replace(/\/$/, '');
  const now = () => new Date(clock());

  const requireUser = (user) => {
    if (!user) throw new HttpError(401, 'unauthorized', 'Inicia sesión para continuar');
    return user;
  };
  const requireAdmin = (user) => {
    requireUser(user);
    if (!user.roles?.includes('superadmin')) throw new HttpError(403, 'forbidden', 'Esta cuenta no es de administrador');
  };

  function view(sub) {
    if (!sub) return { status: 'none', githubUsername: null, github: { state: 'none', repos: [] }, activeSince: null };
    return {
      status: sub.status,
      source: sub.source,
      githubUsername: sub.githubUsername || null,
      github: { state: sub.github?.state || 'none', repos: (sub.github?.repos || []).map((r) => ({ repo: r.repo, result: r.result })), error: sub.github?.error || null },
      activeSince: sub.activeSince || null,
      inactiveSince: sub.inactiveSince || null,
    };
  }

  /* ─── GitHub: invitar / quitar. Nunca lanza: el resultado queda en sub.github. */
  async function grantGithub(sub) {
    const username = sub.githubUsername;
    if (!username) return setGithub(sub, { state: 'none', error: 'Falta tu usuario de GitHub', repos: [] });
    if (!github.configured) return setGithub(sub, { state: 'error', error: 'GitHub no está configurado', repos: [] });
    const results = [];
    try {
      for (const repo of repos) results.push({ repo, result: await github.invite(repo, username) });
      return setGithub(sub, { state: 'invited', grantedTo: username, error: null, repos: results });
    } catch (err) {
      logger.error(`[banco] github invitar: ${err.message}`);
      return setGithub(sub, { state: 'error', grantedTo: username, error: err.message, repos: results });
    }
  }

  async function revokeGithub(sub) {
    const username = sub.github?.grantedTo || sub.githubUsername;
    if (!username) return setGithub(sub, { state: 'none', error: null, repos: [] });
    if (!github.configured) return setGithub(sub, { state: 'error', error: 'GitHub no está configurado', repos: sub.github?.repos || [] });
    const results = [];
    try {
      for (const repo of repos) results.push({ repo, result: await github.remove(repo, username) });
      return setGithub(sub, { state: 'removed', grantedTo: null, error: null, repos: results });
    } catch (err) {
      logger.error(`[banco] github quitar: ${err.message}`);
      return setGithub(sub, { state: 'error', error: err.message, repos: results });
    }
  }

  async function setGithub(sub, patch) {
    const github = { ...(sub.github?.toObject?.() ?? sub.github ?? {}), ...patch, at: now() };
    await BancoSubscription.updateOne({ _id: sub._id }, { $set: { github } });
    sub.github = github;
    return sub;
  }

  /* Transición atómica: solo quien cambia el estado dispara GitHub (dos webhooks iguales en
     paralelo no invitan dos veces). Devuelve la suscripción actualizada o null si ya estaba ahí. */
  async function transition(subId, target, source, extra = {}) {
    const set = { status: target, source, ...extra };
    if (target === 'active') set.activeSince = now();
    if (target === 'inactive') set.inactiveSince = now();
    const sub = await BancoSubscription.findOneAndUpdate({ _id: subId, status: { $ne: target } }, { $set: set }, { new: true });
    if (!sub) return null;
    if (target === 'active') await grantGithub(sub);
    if (target === 'inactive') await revokeGithub(sub);
    return sub;
  }

  return {
    price,
    mpConfigured: mp.configured,
    mpMode: mp.mode,
    githubConfigured: github.configured,

    async me(user) {
      requireUser(user);
      const sub = await BancoSubscription.findOne({ userId: user._id });
      return { subscription: view(sub), price, mpConfigured: mp.configured, mpMode: mp.mode };
    },

    async setGithubUsername(user, raw) {
      requireUser(user);
      const username = String(raw ?? '').trim().replace(/^@/, '');
      if (!isGithubUsername(username)) throw new HttpError(400, 'invalid_github', 'Ese usuario de GitHub no es válido', { fields: { githubUsername: 'invalid_github' } });
      let sub = await BancoSubscription.findOne({ userId: user._id });
      if (!sub) sub = await BancoSubscription.create({ userId: user._id, status: 'pending', githubUsername: username });
      const changed = sub.githubUsername?.toLowerCase() !== username.toLowerCase();
      sub.githubUsername = username;
      await BancoSubscription.updateOne({ _id: sub._id }, { $set: { githubUsername: username } });
      /* Con acceso activo, el acceso sigue al usuario nuevo: se quita al anterior y se invita al nuevo. */
      if (sub.status === 'active' && (changed || sub.github?.state !== 'invited')) {
        if (sub.github?.grantedTo && sub.github.grantedTo.toLowerCase() !== username.toLowerCase()) await revokeGithub(sub);
        await grantGithub(sub);
      }
      return { subscription: view(sub) };
    },

    /* Crea el preapproval (status pending) y devuelve el link de pago de Mercado Pago. */
    async subscribe(user, body = {}) {
      requireUser(user);
      if (body.githubUsername !== undefined && body.githubUsername !== '') await this.setGithubUsername(user, body.githubUsername);
      const existing = await BancoSubscription.findOne({ userId: user._id });
      if (existing?.status === 'active') throw new HttpError(409, 'already_active', 'Tu suscripción ya está activa');
      if (!mp.configured) throw new HttpError(503, 'payments_not_configured', 'Los pagos aún no están disponibles. Prueba más tarde.');
      if (!user.email) throw new HttpError(400, 'email_required', 'Tu cuenta necesita un correo para suscribirte');
      const pre = await mp.createPreapproval(
        {
          reason: 'Banco de proyectos ricorp.cl — Acceso mensual',
          external_reference: String(user._id),
          payer_email: user.email,
          back_url: `${siteUrl}/banco/?suscripcion=vuelta`,
          auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: price, currency_id: 'CLP' },
          status: 'pending',
        },
        { idempotencyKey: `banco-${user._id}-${crypto.randomUUID()}` }
      ).catch((err) => {
        logger.error(`[banco] mp preapproval: ${err.message}`);
        throw new HttpError(502, 'mp_error', 'Mercado Pago no respondió. Prueba de nuevo en un momento.');
      });
      if (!pre?.init_point) throw new HttpError(502, 'mp_error', 'Mercado Pago no entregó el link de pago');
      await BancoSubscription.updateOne(
        { userId: user._id },
        {
          $set: { 'mp.preapprovalId': String(pre.id), 'mp.status': pre.status || 'pending', 'mp.initPoint': pre.init_point, 'mp.updatedAt': now() },
          $setOnInsert: { status: 'pending', source: 'mp' },
        },
        { upsert: true }
      );
      return { initPoint: pre.init_point, mode: mp.mode };
    },

    /* POST /api/banco/webhook → [status, body]. */
    async webhook(req) {
      const dataId = req.query?.['data.id'] ?? req.body?.data?.id ?? req.query?.id;
      const requestId = req.get('x-request-id') || '';
      const sig = verifySignature({ secret: env.BANCO_MP_WEBHOOK_SECRET, header: req.get('x-signature'), requestId, dataId: dataId ? String(dataId) : '', now: clock() });
      if (!sig.ok) {
        logger.warn?.(`[banco] webhook con firma inválida (${sig.reason})`);
        return [401, { ok: false, error: 'invalid_signature' }];
      }
      const type = String(req.query?.type || req.body?.type || req.query?.topic || '');
      if (!/preapproval/.test(type) || !dataId) return [200, { ok: true, ignored: 'type' }];
      if (!mp.configured) return [503, { ok: false, error: 'payments_not_configured' }];
      let pre;
      try {
        pre = await mp.getPreapproval(dataId);
      } catch (err) {
        logger.error(`[banco] mp leer preapproval: ${err.message}`);
        /* 5xx: Mercado Pago reintenta la notificación más tarde. */
        return [502, { ok: false, error: 'mp_error' }];
      }
      const preId = String(pre.id ?? dataId);
      /* El dueño lo dice external_reference (= userId, lo pusimos al crear el preapproval y Mercado Pago
         lo devuelve leído desde su API, no desde el cuerpo). El id del preapproval queda de respaldo. */
      let sub = null;
      if (/^[a-f0-9]{24}$/i.test(String(pre.external_reference || ''))) {
        const user = await User.findById(pre.external_reference);
        if (user) sub = await BancoSubscription.findOneAndUpdate({ userId: user._id }, { $setOnInsert: { status: 'pending', source: 'mp' } }, { upsert: true, new: true });
      }
      if (!sub) sub = await BancoSubscription.findOne({ 'mp.preapprovalId': preId });
      if (!sub) return [200, { ok: true, ignored: 'unknown_subscription' }];
      /* Idempotencia por notificación: la misma (x-request-id) dos veces no hace nada. */
      const key = requestId || `${preId}:${pre.status}:${pre.last_modified || ''}`;
      const claimed = await BancoSubscription.findOneAndUpdate(
        { _id: sub._id, processedEvents: { $ne: key } },
        { $push: { processedEvents: { $each: [key], $slice: -MAX_EVENTS } }, $set: { 'mp.preapprovalId': preId, 'mp.status': pre.status, 'mp.updatedAt': now() } },
        { new: true }
      );
      if (!claimed) return [200, { ok: true, duplicate: true }];
      const target = MP_TO_STATUS[pre.status];
      if (!target) return [200, { ok: true, status: claimed.status }];
      const changed = await transition(sub._id, target, 'mp');
      return [200, { ok: true, status: target, changed: Boolean(changed) }];
    },

    /* GET /api/banco/projects: repos solo para un suscriptor activo (RN-02). */
    async projects(user) {
      requireUser(user);
      const sub = await BancoSubscription.findOne({ userId: user._id });
      if (sub?.status !== 'active') throw new HttpError(402, 'subscription_required', 'Suscríbete para ver el código de los proyectos');
      return {
        github: view(sub).github,
        githubUsername: sub.githubUsername || null,
        projects: catalog.map((p) => ({ slug: p.slug, name: p.name, repo: p.repo, repoUrl: `https://github.com/${p.repo}` })),
      };
    },

    /* ─── Admin (superadmin): lista y acceso manual. */
    async adminList(user) {
      requireAdmin(user);
      const subs = await BancoSubscription.find({}).sort({ createdAt: -1 }).limit(500).lean();
      const users = await User.find({ _id: { $in: subs.map((s) => s.userId) } }, { email: 1, name: 1 }).lean();
      const byId = new Map(users.map((u) => [String(u._id), u]));
      return {
        subscribers: subs.map((s) => ({
          id: String(s._id),
          email: byId.get(String(s.userId))?.email || null,
          name: byId.get(String(s.userId))?.name || '',
          ...view(s),
          createdAt: s.createdAt,
        })),
      };
    },

    async adminSet(user, id, target) {
      requireAdmin(user);
      if (!/^[a-f0-9]{24}$/i.test(String(id))) throw new HttpError(404, 'not_found', 'Suscriptor no encontrado');
      const sub = await BancoSubscription.findById(id);
      if (!sub) throw new HttpError(404, 'not_found', 'Suscriptor no encontrado');
      const changed = await transition(sub._id, target, 'admin');
      /* Ya estaba en ese estado: reintenta GitHub (p.ej. una invitación que falló). */
      if (!changed) {
        if (target === 'active') await grantGithub(sub);
        else await revokeGithub(sub);
      }
      return { subscriber: view(await BancoSubscription.findById(id)) };
    },
  };
}
