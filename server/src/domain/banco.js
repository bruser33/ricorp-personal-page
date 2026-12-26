/* Banco de proyectos de ricorp.cl (SPEC-75): suscripción, acceso de solo lectura a los repos en GitHub
   y lo exclusivo de cada post (repo y video completo).

   - RN-02: el acceso se decide SOLO acá, a partir de BancoSubscription.status.
   - RN-04: el webhook lo interpreta el proveedor de pagos (lib/bancoPaymentProvider.js), que verifica la
     firma y vuelve a leer el estado en su API. Acá se aplica de forma idempotente: cada notificación se
     procesa una vez y una transición al mismo estado no repite la llamada a GitHub.
   - RN-01: el proveedor corre con las credenciales que haya (TEST-… = modo prueba).
   - RN-05: el token de GitHub vive en lib/github.js y nunca entra en un log ni en una respuesta. */
import crypto from 'node:crypto';
import { BancoSubscription, User } from '../models/index.js';
import { HttpError } from '../lib/errors.js';
import { createGithubAccess, isGithubUsername } from '../lib/github.js';
import { createMercadoPagoProvider } from '../lib/bancoPaymentProvider.js';
import { createBancoPosts, publicView, subscriberView, summary, renderMarkdown } from './bancoPosts.js';

export const BANCO_WEBHOOK_PATH = '/api/banco/webhook';
export const DEFAULT_PRICE_CLP = 17_990;
const MAX_EVENTS = 50;

export function createBanco({ env, clock, logger, frontUrl, mercadoPagoFetch = fetch, githubFetch = fetch, paymentProvider = null }) {
  /* Un solo punto de cambio para Whop: pasar otro proveedor acá (app.js). */
  const payments = paymentProvider || createMercadoPagoProvider({ env, fetchImpl: mercadoPagoFetch, logger });
  const github = createGithubAccess({ token: env.GITHUB_BANCO_TOKEN, fetchImpl: githubFetch, baseUrl: env.GITHUB_API_BASE });
  const posts = createBancoPosts({ clock });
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
  const activeSub = async (user) => (user ? BancoSubscription.findOne({ userId: user._id, status: 'active' }) : null);
  /* El superadmin (Pedro) ve todo lo exclusivo sin suscripción, para revisar los posts. */
  const isAdmin = (user) => Boolean(user?.roles?.includes('superadmin'));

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

  /* ─── GitHub: invitar / quitar. Nunca lanza: el resultado queda en sub.github. `only` = un repo. */
  async function grantGithub(sub, only = null) {
    const username = sub.githubUsername;
    if (!username) return setGithub(sub, { state: 'none', error: 'Falta tu usuario de GitHub', repos: [] });
    if (!github.configured) return setGithub(sub, { state: 'error', error: 'GitHub no está configurado', repos: [] });
    const repos = only ? [only] : await posts.repos();
    const results = [];
    try {
      for (const repo of repos) results.push({ repo, result: await github.invite(repo, username) });
      return setGithub(sub, { state: 'invited', grantedTo: username, error: null, repos: mergeRepos(sub, results) });
    } catch (err) {
      logger.error(`[banco] github invitar: ${err.message}`);
      return setGithub(sub, { state: 'error', grantedTo: username, error: err.message, repos: mergeRepos(sub, results) });
    }
  }

  async function revokeGithub(sub, only = null) {
    const username = sub.github?.grantedTo || sub.githubUsername;
    if (!username) return setGithub(sub, { state: 'none', error: null, repos: [] });
    if (!github.configured) return setGithub(sub, { state: 'error', error: 'GitHub no está configurado', repos: sub.github?.repos || [] });
    const repos = only ? [only] : await posts.repos();
    const results = [];
    try {
      for (const repo of repos) results.push({ repo, result: await github.remove(repo, username) });
      const merged = mergeRepos(sub, results);
      const anyLeft = merged.some((r) => r.result !== 'removed');
      return setGithub(sub, { state: only && anyLeft ? sub.github?.state || 'invited' : 'removed', grantedTo: only && anyLeft ? username : null, error: null, repos: merged });
    } catch (err) {
      logger.error(`[banco] github quitar: ${err.message}`);
      return setGithub(sub, { state: 'error', error: err.message, repos: mergeRepos(sub, results) });
    }
  }

  const mergeRepos = (sub, results) => {
    const map = new Map((sub.github?.repos || []).map((r) => [r.repo, { repo: r.repo, result: r.result }]));
    for (const r of results) map.set(r.repo, r);
    return [...map.values()];
  };

  async function setGithub(sub, patch) {
    const gh = { ...(sub.github?.toObject?.() ?? sub.github ?? {}), ...patch, at: now() };
    await BancoSubscription.updateOne({ _id: sub._id }, { $set: { github: gh } });
    sub.github = gh;
    return sub;
  }

  /* Transición atómica: solo quien cambia el estado dispara GitHub (dos webhooks iguales en
     paralelo no invitan dos veces). Devuelve la suscripción actualizada o null si ya estaba ahí. */
  async function transition(subId, target, source) {
    const set = { status: target, source };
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
    payments: { provider: payments.id, configured: payments.configured, mode: payments.mode },
    githubConfigured: github.configured,

    async me(user) {
      requireUser(user);
      const sub = await BancoSubscription.findOne({ userId: user._id });
      return { subscription: view(sub), price, payments: this.payments, isAdmin: isAdmin(user) };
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

    /* Crea la suscripción en el proveedor y devuelve el link de pago. */
    async subscribe(user, body = {}) {
      requireUser(user);
      if (body.githubUsername !== undefined && body.githubUsername !== '') await this.setGithubUsername(user, body.githubUsername);
      const existing = await BancoSubscription.findOne({ userId: user._id });
      if (existing?.status === 'active') throw new HttpError(409, 'already_active', 'Tu suscripción ya está activa');
      if (!payments.configured) throw new HttpError(503, 'payments_not_configured', 'Los pagos aún no están disponibles. Prueba más tarde.');
      if (!user.email) throw new HttpError(400, 'email_required', 'Tu cuenta necesita un correo para suscribirte');
      const checkout = await payments
        .createCheckout({ userId: String(user._id), email: user.email, priceCLP: price, backUrl: `${siteUrl}/banco/?suscripcion=vuelta`, idempotencyKey: `banco-${user._id}-${crypto.randomUUID()}` })
        .catch((err) => {
          logger.error(`[banco] ${payments.id} checkout: ${err.message}`);
          throw new HttpError(502, 'payments_error', 'El medio de pago no respondió. Prueba de nuevo en un momento.');
        });
      if (!checkout?.checkoutUrl) throw new HttpError(502, 'payments_error', 'El medio de pago no entregó el link de pago');
      await BancoSubscription.updateOne(
        { userId: user._id },
        {
          $set: { billing: { provider: payments.id, externalId: checkout.externalId, status: checkout.status, checkoutUrl: checkout.checkoutUrl, updatedAt: now() } },
          $setOnInsert: { status: 'pending', source: 'mp' },
        },
        { upsert: true }
      );
      return { checkoutUrl: checkout.checkoutUrl, mode: payments.mode };
    },

    /* POST /api/banco/webhook → [status, body]. */
    async webhook(req) {
      const parsed = await payments.parseWebhook(req, clock());
      if (parsed.reply) return parsed.reply;
      const ev = parsed.event;
      /* El dueño lo dice la referencia externa (= userId, leída desde la API del proveedor, no del
         cuerpo). El id externo queda de respaldo. */
      let sub = null;
      if (/^[a-f0-9]{24}$/i.test(String(ev.userRef || ''))) {
        const user = await User.findById(ev.userRef);
        if (user) sub = await BancoSubscription.findOneAndUpdate({ userId: user._id }, { $setOnInsert: { status: 'pending', source: 'mp' } }, { upsert: true, new: true });
      }
      if (!sub) sub = await BancoSubscription.findOne({ 'billing.externalId': ev.externalId });
      if (!sub) return [200, { ok: true, ignored: 'unknown_subscription' }];
      const claimed = await BancoSubscription.findOneAndUpdate(
        { _id: sub._id, processedEvents: { $ne: ev.key } },
        {
          $push: { processedEvents: { $each: [ev.key], $slice: -MAX_EVENTS } },
          $set: { 'billing.provider': payments.id, 'billing.externalId': ev.externalId, 'billing.status': ev.providerStatus, 'billing.updatedAt': now() },
        },
        { new: true }
      );
      if (!claimed) return [200, { ok: true, duplicate: true }];
      if (!ev.access) return [200, { ok: true, status: claimed.status }];
      const changed = await transition(sub._id, ev.access, 'mp');
      return [200, { ok: true, status: ev.access, changed: Boolean(changed) }];
    },

    /* ─── Posts */
    async postList() {
      return { posts: (await posts.listPublished()).map(summary) };
    },
    async post(slug) {
      return { post: publicView(await posts.bySlug(slug)) };
    },
    /* Lo exclusivo (repo + video completo): 401 sin sesión, 402 sin suscripción activa. */
    async postPrivate(user, slug) {
      requireUser(user);
      const post = await posts.bySlug(slug);
      const sub = await activeSub(user);
      if (!sub && !isAdmin(user)) throw new HttpError(402, 'subscription_required', 'Suscríbete para ver el código y el video completo');
      return { ...subscriberView(post), github: view(sub).github, githubUsername: sub?.githubUsername || null };
    },
    /* Compatibilidad: todos los repos del banco para un suscriptor activo. */
    async projects(user) {
      requireUser(user);
      const sub = await activeSub(user);
      if (!sub) throw new HttpError(402, 'subscription_required', 'Suscríbete para ver el código de los proyectos');
      const list = await posts.listPublished();
      return {
        github: view(sub).github,
        githubUsername: sub.githubUsername || null,
        projects: list.filter((p) => p.repo).map((p) => ({ slug: p.slug, name: p.title, repo: p.repo, repoUrl: `https://github.com/${p.repo}` })),
      };
    },

    /* ─── Admin (superadmin): suscriptores y posts. */
    async adminList(user) {
      requireAdmin(user);
      const subs = await BancoSubscription.find({}).sort({ createdAt: -1 }).limit(500).lean();
      const users = await User.find({ _id: { $in: subs.map((s) => s.userId) } }, { email: 1, name: 1 }).lean();
      const byId = new Map(users.map((u) => [String(u._id), u]));
      return {
        subscribers: subs.map((s) => ({ id: String(s._id), email: byId.get(String(s.userId))?.email || null, name: byId.get(String(s.userId))?.name || '', ...view(s), createdAt: s.createdAt })),
      };
    },

    /* Dar / quitar acceso. Con `repo`, solo a ese proyecto (sin tocar el estado de la suscripción). */
    async adminSet(user, id, target, { repo = null } = {}) {
      requireAdmin(user);
      if (!/^[a-f0-9]{24}$/i.test(String(id))) throw new HttpError(404, 'not_found', 'Suscriptor no encontrado');
      const sub = await BancoSubscription.findById(id);
      if (!sub) throw new HttpError(404, 'not_found', 'Suscriptor no encontrado');
      if (repo) {
        if (!(await posts.repos()).includes(repo)) throw new HttpError(400, 'invalid_repo', 'Ese repo no es de un proyecto publicado del banco');
        if (target === 'active') await grantGithub(sub, repo);
        else await revokeGithub(sub, repo);
      } else {
        const changed = await transition(sub._id, target, 'admin');
        /* Ya estaba en ese estado: reintenta GitHub (p.ej. una invitación que falló). */
        if (!changed) {
          if (target === 'active') await grantGithub(sub);
          else await revokeGithub(sub);
        }
      }
      return { subscriber: view(await BancoSubscription.findById(id)) };
    },

    /* Tras publicar un proyecto nuevo con repo: invita a todos los suscriptores activos. */
    async adminSyncAccess(user) {
      requireAdmin(user);
      const subs = await BancoSubscription.find({ status: 'active' });
      for (const s of subs) await grantGithub(s);
      return { synced: subs.length };
    },

    async adminPosts(user) {
      requireAdmin(user);
      return { posts: (await posts.adminList()).map((p) => ({ ...p, id: String(p._id), _id: undefined })) };
    },
    async adminCreatePost(user, body) {
      requireAdmin(user);
      return { post: await posts.create(body) };
    },
    async adminUpdatePost(user, id, body) {
      requireAdmin(user);
      return { post: await posts.update(id, body) };
    },
    async adminDeletePost(user, id) {
      requireAdmin(user);
      return posts.remove(id);
    },
    adminPreview(user, body) {
      requireAdmin(user);
      return { html: renderMarkdown(String(body?.body ?? '').slice(0, 200_000)) };
    },
  };
}
