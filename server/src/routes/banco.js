/* API del Banco de proyectos de ricorp.cl: /api/banco/... (SPEC-75). Solo HTTP: la lógica y la
   autorización viven en domain/banco.js. El webhook se monta aparte en app.js (público, sin sesión). */
import express from 'express';
import { handle } from '../lib/errors.js';

export function createBancoRouter({ banco, logger }) {
  const r = express.Router();
  const h = (fn) => handle(fn, logger);

  /* Público: precio y si los pagos están disponibles (para los textos legales y el CTA). */
  r.get('/config', (_req, res) => res.json({ price: banco.price, currency: 'CLP', mpConfigured: banco.mpConfigured, mpMode: banco.mpMode }));
  r.get('/me', h(async (req, res) => res.json(await banco.me(req.user))));
  r.put('/me/github', h(async (req, res) => res.json(await banco.setGithubUsername(req.user, req.body?.githubUsername))));
  r.post('/subscribe', h(async (req, res) => res.json(await banco.subscribe(req.user, req.body || {}))));
  r.get('/projects', h(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await banco.projects(req.user));
  }));
  r.get('/admin/subscribers', h(async (req, res) => res.json(await banco.adminList(req.user))));
  r.post('/admin/subscribers/:id/grant', h(async (req, res) => res.json(await banco.adminSet(req.user, req.params.id, 'active'))));
  r.post('/admin/subscribers/:id/revoke', h(async (req, res) => res.json(await banco.adminSet(req.user, req.params.id, 'inactive'))));
  return r;
}
