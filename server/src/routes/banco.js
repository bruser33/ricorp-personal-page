/* API del Banco de proyectos de ricorp.cl: /api/banco/... (SPEC-75). Solo HTTP: la lógica y la
   autorización viven en domain/banco.js. El webhook se monta aparte en app.js (público, sin sesión). */
import express from 'express';
import { handle } from '../lib/errors.js';

export function createBancoRouter({ banco, logger }) {
  const r = express.Router();
  const h = (fn) => handle(fn, logger);
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  /* Público: precio y si los pagos están disponibles (para los textos legales y el CTA). */
  r.get('/config', (_req, res) => res.json({ price: banco.price, currency: 'CLP', payments: banco.payments }));
  /* Público: overview y post completo (sin repo ni video completo). */
  r.get('/posts', h(async (_req, res) => res.json(await banco.postList())));
  r.get('/posts/:slug', h(async (req, res) => res.json(await banco.post(req.params.slug))));
  /* Suscriptores: repo + video completo del post. */
  r.get('/posts/:slug/private', h(async (req, res) => {
    noStore(res);
    res.json(await banco.postPrivate(req.user, req.params.slug));
  }));

  r.get('/me', h(async (req, res) => res.json(await banco.me(req.user))));
  r.put('/me/github', h(async (req, res) => res.json(await banco.setGithubUsername(req.user, req.body?.githubUsername))));
  r.post('/subscribe', h(async (req, res) => res.json(await banco.subscribe(req.user, req.body || {}))));
  r.get('/projects', h(async (req, res) => {
    noStore(res);
    res.json(await banco.projects(req.user));
  }));

  /* Admin (superadmin). */
  r.get('/admin/subscribers', h(async (req, res) => res.json(await banco.adminList(req.user))));
  r.post('/admin/subscribers/:id/grant', h(async (req, res) => res.json(await banco.adminSet(req.user, req.params.id, 'active', { repo: req.body?.repo || null }))));
  r.post('/admin/subscribers/:id/revoke', h(async (req, res) => res.json(await banco.adminSet(req.user, req.params.id, 'inactive', { repo: req.body?.repo || null }))));
  r.post('/admin/sync-access', h(async (req, res) => res.json(await banco.adminSyncAccess(req.user))));
  r.get('/admin/posts', h(async (req, res) => {
    noStore(res);
    res.json(await banco.adminPosts(req.user));
  }));
  r.post('/admin/posts', h(async (req, res) => res.status(201).json(await banco.adminCreatePost(req.user, req.body || {}))));
  r.put('/admin/posts/:id', h(async (req, res) => res.json(await banco.adminUpdatePost(req.user, req.params.id, req.body || {}))));
  r.delete('/admin/posts/:id', h(async (req, res) => res.json(await banco.adminDeletePost(req.user, req.params.id))));
  r.post('/admin/preview', h(async (req, res) => res.json(banco.adminPreview(req.user, req.body))));
  return r;
}
