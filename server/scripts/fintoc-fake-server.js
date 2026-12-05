/* Doble LOCAL de Fintoc para probar el panel en el navegador (SPEC-70 AC-16) sin cuenta real.
   Envuelve test/fintoc-fake.js en un server HTTP:  node scripts/fintoc-fake-server.js [puerto=4010]
   y el server de desarrollo con FINTOC_API_BASE=http://127.0.0.1:4010 y FINTOC_SECRET_KEY igual a
   FINTOC_KEY de test/fintoc-fake.js. Endpoints extra para simular el pago:
     POST /__fake/pay        { sessionId, status?, paymentType? } → Payment Intent
     POST /__fake/entity     { id, status }                       → cambia el estado de un receptor
   Nunca apunta a la API real ni usa llaves reales. */
import http from 'node:http';
import { fakeFintoc, FINTOC_KEY, PLATFORM, ROOT } from '../test/fintoc-fake.js';

const port = Number(process.argv[2] || 4010);
const fx = fakeFintoc();

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString();
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method === 'POST' && req.url === '/__fake/pay') {
      const b = JSON.parse(raw || '{}');
      return send(200, fx.pay(b.sessionId || fx.lastSession()?.id, { status: b.status, paymentType: b.paymentType }));
    }
    if (req.method === 'POST' && req.url === '/__fake/entity') {
      const b = JSON.parse(raw || '{}');
      fx.setEntity(b.id, b.status || 'operational', { root: b.id === ROOT });
      return send(200, { ok: true });
    }
    const r = await fx.fetch(`http://fake${req.url}`, { method: req.method, headers: req.headers, body: raw || undefined });
    res.writeHead(r.status, { 'Content-Type': 'application/json' });
    res.end(await r.text());
  } catch (err) {
    send(500, { error: { code: 'fake_error', message: err.message } });
  }
});
server.listen(port, '127.0.0.1', () => {
  console.log(`[fintoc-fake] http://127.0.0.1:${port} · FINTOC_SECRET_KEY=${FINTOC_KEY.slice(0, 8)}… (de prueba)`);
  console.log(`[fintoc-fake] FINTOC_ROOT_ENTITY_ID=${ROOT} FINTOC_PLATFORM_ENTITY_ID=${PLATFORM}`);
});
