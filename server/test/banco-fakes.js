/* Dobles del BORDE HTTP del Banco de proyectos (SPEC-75): Mercado Pago Suscripciones (preapproval)
   y la API REST de GitHub. Implementan `fetch` y registran cada llamada. La BD sigue siendo real.
   También los usa test/e2e/fake-edges.mjs para el recorrido en el navegador. */
import { signManifest, signatureManifest } from '../src/lib/mercadopago.js';

export const BANCO_MP_TOKEN = 'TEST-banco-token-de-prueba-no-mostrar';
export const BANCO_MP_SECRET = 'whsec-banco-prueba-no-mostrar';
export const GITHUB_TOKEN = 'ghp_token_de_prueba_no_mostrar';
export const BANCO_ENV = {
  BANCO_MP_ACCESS_TOKEN: BANCO_MP_TOKEN,
  BANCO_MP_WEBHOOK_SECRET: BANCO_MP_SECRET,
  GITHUB_BANCO_TOKEN: GITHUB_TOKEN,
  PUBLIC_SITE_URL: 'https://ricorp.test',
};

const json = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function fakeMpSubscriptions() {
  const calls = [];
  const preapprovals = new Map();
  let seq = 0;
  async function fetchImpl(url, init = {}) {
    const u = new URL(url);
    const method = (init.method || 'GET').toUpperCase();
    const headers = Object.fromEntries(new Headers(init.headers || {}).entries());
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path: u.pathname, headers, body });
    if (headers.authorization !== `Bearer ${BANCO_MP_TOKEN}`) return json(401, { message: 'invalid access token', error: 'unauthorized' });
    if (method === 'POST' && u.pathname === '/preapproval') {
      const id = `2c938084${String(++seq).padStart(8, '0')}`;
      const p = { id, status: 'pending', external_reference: body.external_reference, payer_email: body.payer_email, auto_recurring: body.auto_recurring, init_point: `https://www.mercadopago.cl/subscriptions/checkout?preapproval_id=${id}`, last_modified: new Date().toISOString() };
      preapprovals.set(id, p);
      return json(201, p);
    }
    const m = u.pathname.match(/^\/preapproval\/([^/]+)$/);
    if (method === 'GET' && m) {
      const p = preapprovals.get(decodeURIComponent(m[1]));
      return p ? json(200, p) : json(404, { message: 'not found' });
    }
    return json(404, { message: 'not found' });
  }
  /* Cambia el estado de un preapproval en "Mercado Pago" (lo que haría el suscriptor al pagar o cancelar). */
  function setStatus(id, status) {
    const p = preapprovals.get(id);
    if (!p) throw new Error(`preapproval ${id} no existe`);
    p.status = status;
    p.last_modified = new Date().toISOString();
    return p;
  }
  /* Preapproval creado directo (sin pasar por /subscribe), p.ej. con external_reference = userId. */
  function seedPreapproval({ id = `2c9380ff${String(++seq).padStart(8, '0')}`, userId, status = 'authorized' }) {
    preapprovals.set(id, { id, status, external_reference: String(userId), last_modified: new Date().toISOString() });
    return id;
  }
  return { fetchImpl, calls, preapprovals, setStatus, seedPreapproval };
}

export function fakeGithub() {
  const calls = [];
  /* repo → Set(login) de colaboradores; repo → [{id, invitee:{login}}] invitaciones pendientes. */
  const collaborators = new Map();
  const invitations = new Map();
  const state = { fail: null };
  let invSeq = 0;
  async function fetchImpl(url, init = {}) {
    const u = new URL(url);
    const method = (init.method || 'GET').toUpperCase();
    const headers = Object.fromEntries(new Headers(init.headers || {}).entries());
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path: u.pathname, headers, body });
    if (headers.authorization !== `Bearer ${GITHUB_TOKEN}`) return json(401, { message: 'Bad credentials' });
    if (state.fail) return json(state.fail, { message: 'Server Error' });
    let m = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/collaborators\/([^/]+)$/);
    if (m) {
      const [, repo, login] = m;
      const members = collaborators.get(repo) || new Set();
      const invs = invitations.get(repo) || [];
      if (method === 'PUT') {
        if (members.has(login)) return json(204);
        if (!invs.some((i) => i.invitee.login === login)) invs.push({ id: ++invSeq, invitee: { login }, permissions: body?.permission });
        invitations.set(repo, invs);
        return json(201, { id: invSeq, permissions: body?.permission });
      }
      if (method === 'DELETE') {
        members.delete(login);
        collaborators.set(repo, members);
        return json(204);
      }
    }
    m = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/invitations$/);
    if (m && method === 'GET') return json(200, invitations.get(m[1]) || []);
    m = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/invitations\/(\d+)$/);
    if (m && method === 'DELETE') {
      invitations.set(m[1], (invitations.get(m[1]) || []).filter((i) => String(i.id) !== m[2]));
      return json(204);
    }
    return json(404, { message: 'Not Found' });
  }
  const pendingFor = (repo, login) => (invitations.get(repo) || []).some((i) => i.invitee.login === login);
  return { fetchImpl, calls, collaborators, invitations, state, pendingFor };
}

/* Headers y query de una notificación de Mercado Pago firmada como lo hace MP. */
export function signedWebhook({ dataId, requestId = `req-${Math.random().toString(36).slice(2)}`, ts = Date.now(), secret = BANCO_MP_SECRET }) {
  const v1 = signManifest(secret, signatureManifest({ dataId, requestId, ts: String(ts) }));
  return {
    path: `/api/banco/webhook?data.id=${encodeURIComponent(dataId)}&type=subscription_preapproval`,
    headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId },
    body: { type: 'subscription_preapproval', action: 'updated', data: { id: dataId } },
  };
}
