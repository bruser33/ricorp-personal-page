/* Dobles HTTP de Mercado Pago (preapproval) y GitHub para el recorrido e2e del Banco (SPEC-75).
   Uso: node e2e/fake-edges.mjs [puerto=4010]
   Server con MP_API_BASE=http://127.0.0.1:4010/mp, GITHUB_API_BASE=http://127.0.0.1:4010/gh y las
   credenciales de prueba de test/banco-fakes.js (BANCO_ENV). Extra para el e2e:
     POST /control/status {id, status}  → cambia el estado del preapproval ("el suscriptor pagó")
     GET  /control/state                → preapprovals, invitaciones y llamadas a GitHub */
import http from 'node:http';
import { fakeGithub, fakeMpSubscriptions } from '../test/banco-fakes.js';

const port = Number(process.argv[2] || 4010);
const mp = fakeMpSubscriptions();
const gh = fakeGithub();

const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b)); });

http.createServer(async (req, res) => {
  const body = await readBody(req);
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
  if (url.pathname === '/control/status' && req.method === 'POST') {
    const { id, status } = JSON.parse(body || '{}');
    return send(200, mp.setStatus(id, status));
  }
  if (url.pathname === '/control/state') {
    return send(200, { preapprovals: [...mp.preapprovals.values()], invitations: Object.fromEntries(gh.invitations), githubCalls: gh.calls.map((c) => `${c.method} ${c.path}`) });
  }
  const edge = url.pathname.startsWith('/mp/') ? mp : url.pathname.startsWith('/gh/') ? gh : null;
  if (!edge) return send(404, { message: 'not found' });
  const target = `http://edge${url.pathname.slice(3)}${url.search}`;
  const r = await edge.fetchImpl(target, { method: req.method, headers: req.headers, body: body || undefined });
  res.writeHead(r.status, { 'Content-Type': 'application/json' });
  res.end(r.status === 204 ? '' : await r.text());
}).listen(port, '127.0.0.1', () => console.log(`[fake-edges] escuchando en :${port}`));
