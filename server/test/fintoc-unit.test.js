/* SPEC-70 piezas puras (sin BD): elección del proveedor (RN-04), firma Fintoc-Signature (AC-05,
   formato confirmado en https://docs.fintoc.com/guides/resources/webhooks-walkthrough/webhooks-validating.md:
   `t=<unix>,v1=<hex>` = HMAC-SHA256("<t>.<cuerpo crudo>") con el secreto del endpoint) y la
   clasificación voucher / boleta manual (AC-13, RN-15). */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { resolveProvider } from '../src/domain/onlineProvider.js';
import { fintocMode, verifyFintocSignature, signFintocPayload, maskHolderId, maskEntityId } from '../src/lib/fintoc.js';
import { classify } from '../src/domain/taxRecords.js';

describe('SPEC-70 RN-04 proveedor de cobro en línea', () => {
  const silent = { warn() {}, log() {}, error() {} };
  test('default fintoc si hay FINTOC_SECRET_KEY; mercadopago solo fuera de producción; si no none', () => {
    assert.equal(resolveProvider({ FINTOC_SECRET_KEY: 'sk_test_1' }).provider, 'fintoc');
    assert.equal(resolveProvider({ MP_ACCESS_TOKEN: 'TEST-1' }).provider, 'mercadopago');
    assert.equal(resolveProvider({ MP_ACCESS_TOKEN: 'TEST-1', NODE_ENV: 'production' }).provider, 'none');
    assert.equal(resolveProvider({ MP_ACCESS_TOKEN: 'TEST-1', RENDER: 'true' }).provider, 'none');
    assert.equal(resolveProvider({}).provider, 'none');
    assert.equal(resolveProvider({ FINTOC_SECRET_KEY: 'sk_test_1', MP_ACCESS_TOKEN: 'TEST-1' }).provider, 'fintoc');
  });
  test('la bandera explícita manda, salvo mercadopago en producción → none con log', () => {
    const logs = [];
    const logger = { ...silent, warn: (m) => logs.push(m) };
    assert.equal(resolveProvider({ ONLINE_PAYMENTS_PROVIDER: 'mercadopago', FINTOC_SECRET_KEY: 'sk_test_1', MP_ACCESS_TOKEN: 'TEST-1' }, logger).provider, 'mercadopago');
    const r = resolveProvider({ ONLINE_PAYMENTS_PROVIDER: 'mercadopago', MP_ACCESS_TOKEN: 'APP_USR-1', NODE_ENV: 'production' }, logger);
    assert.equal(r.provider, 'none');
    assert.equal(r.reason, 'mercadopago_blocked_in_production');
    assert.ok(logs.some((m) => /mercadopago/i.test(m)));
    assert.equal(resolveProvider({ ONLINE_PAYMENTS_PROVIDER: 'none', FINTOC_SECRET_KEY: 'sk_test_1' }).provider, 'none');
    assert.equal(resolveProvider({ ONLINE_PAYMENTS_PROVIDER: 'fintoc', NODE_ENV: 'production', FINTOC_SECRET_KEY: 'sk_live_1' }).provider, 'fintoc');
  });
});

describe('SPEC-70 AC-05 firma Fintoc-Signature (unitario)', () => {
  const secret = 'whsec_prueba_unitaria';
  const body = Buffer.from('{"id":"evt_1","type":"payment_intent.succeeded","data":{"id":"pi_1"}}');
  const now = Date.parse('2026-11-01T12:00:00Z');
  const t = Math.floor(now / 1000);
  test('válida → ok; alterada, ausente, sobre otro cuerpo, otro secreto o vieja (>10 min) → rechazo', () => {
    const header = `t=${t},v1=${signFintocPayload(secret, t, body)}`;
    assert.deepEqual(verifyFintocSignature({ secret, header, rawBody: body, now }), { ok: true });
    assert.equal(verifyFintocSignature({ secret, header: header.replace(/v1=./, 'v1=0'), rawBody: body, now }).ok, false);
    assert.equal(verifyFintocSignature({ secret, header: '', rawBody: body, now }).reason, 'missing');
    assert.equal(verifyFintocSignature({ secret, header: undefined, rawBody: body, now }).ok, false);
    assert.equal(verifyFintocSignature({ secret, header, rawBody: Buffer.from(body.toString().replace('pi_1', 'pi_2')), now }).reason, 'mismatch');
    assert.equal(verifyFintocSignature({ secret: 'otro', header, rawBody: body, now }).reason, 'mismatch');
    assert.equal(verifyFintocSignature({ secret, header, rawBody: body, now: now + 11 * 60 * 1000 }).reason, 'stale');
    assert.equal(verifyFintocSignature({ secret, header, rawBody: body, now: now + 9 * 60 * 1000 }).ok, true);
    assert.equal(verifyFintocSignature({ secret: '', header, rawBody: body, now }).reason, 'no_secret');
    /* El cuerpo re-serializado (otro espaciado) NO vale: se firma el crudo. */
    const reparsed = Buffer.from(JSON.stringify(JSON.parse(body.toString()), null, 1));
    assert.equal(verifyFintocSignature({ secret, header, rawBody: reparsed, now }).ok, false);
  });
  test('modo por prefijo de la llave y enmascarado', () => {
    assert.equal(fintocMode('sk_test_abc'), 'test');
    assert.equal(fintocMode('sk_live_abc'), 'live');
    assert.equal(fintocMode(''), null);
    assert.equal(maskHolderId('785645235'), '**.***.523-5');
    assert.equal(maskHolderId('78.564.523-5'), '**.***.523-5');
    assert.equal(maskHolderId(null), null);
    assert.equal(maskEntityId('ent_abcdefghij1234'), 'ent_…1234');
  });
});

describe('SPEC-70 AC-13 clasificación voucher / boleta manual (unitario)', () => {
  const env = { SII_VOUCHER_MODEL_FROM: '2027-01-01' };
  const after = Date.parse('2027-01-12T15:00:00Z');
  const before = Date.parse('2026-12-20T15:00:00Z');
  test('reglas RN-15', () => {
    const manual = { kind: 'boleta', status: 'por_emitir' };
    const voucher = { kind: 'voucher', status: 'respaldado' };
    assert.deepEqual(classify({ at: after, paymentType: 'bank_transfer', env: { ...env, FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } }), manual);
    assert.deepEqual(classify({ at: before, paymentType: 'card', env: { ...env, FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } }), manual);
    assert.deepEqual(classify({ at: after, paymentType: 'card', env: { ...env, FINTOC_CARD_VOUCHER_IS_BOLETA: 'false' } }), manual);
    assert.deepEqual(classify({ at: after, paymentType: 'card', env }), manual);
    assert.deepEqual(classify({ at: after, paymentType: 'card', env: { ...env, FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } }), voucher);
    assert.deepEqual(classify({ at: after, paymentType: 'apple_pay', env: { ...env, FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } }), voucher);
    assert.deepEqual(classify({ at: after, paymentType: null, env: { ...env, FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } }), manual);
    /* Default de SII_VOUCHER_MODEL_FROM = 2027-01-01. */
    assert.deepEqual(classify({ at: after, paymentType: 'card', env: { FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } }), voucher);
  });
  test('CB-13: 31-12-2026 23:50 hora de Chile con tarjeta es anterior al corte (aunque en UTC ya sea 2027)', () => {
    const cl2350 = Date.parse('2027-01-01T02:50:00Z'); // 23:50 del 31-12 en Santiago (UTC−3 en verano)
    assert.deepEqual(classify({ at: cl2350, paymentType: 'card', env: { ...env, FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } }), { kind: 'boleta', status: 'por_emitir' });
    const cl0010 = Date.parse('2027-01-01T03:10:00Z');
    assert.deepEqual(classify({ at: cl0010, paymentType: 'card', env: { ...env, FINTOC_CARD_VOUCHER_IS_BOLETA: 'true' } }), { kind: 'voucher', status: 'respaldado' });
  });
});

describe('SPEC-70 firma: vector de respuesta conocida, replay y t futuro (mutaciones V02/V03)', () => {
  /* Calculado aparte con crypto.createHmac('sha256', secreto).update('<t>.<cuerpo>'). */
  const SECRET = 'whsec_vector_fijo';
  const T = 1767225600;
  const BODY = '{"type":"payment_intent.succeeded","data":{"id":"pi_vec"}}';
  const HEX = 'd908dccb4d82098a284da66e7eae075ee563103ad462482b3b3f751f3125aeae';

  test('el HMAC es sobre "<t>.<cuerpo>" (vector fijo)', () => {
    assert.equal(signFintocPayload(SECRET, T, BODY), HEX);
    assert.deepEqual(verifyFintocSignature({ secret: SECRET, header: `t=${T},v1=${HEX}`, rawBody: BODY, now: T * 1000 }), { ok: true });
  });

  test('replay: misma firma con solo `t=` reescrito → rechazo', () => {
    const now = (T + 9 * 60) * 1000;
    const r = verifyFintocSignature({ secret: SECRET, header: `t=${T + 9 * 60},v1=${HEX}`, rawBody: BODY, now });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'mismatch');
  });

  test('t en el futuro a más de 10 min → stale; a 9 min → ok', () => {
    const future = T + 11 * 60;
    const sig = signFintocPayload(SECRET, future, BODY);
    assert.equal(verifyFintocSignature({ secret: SECRET, header: `t=${future},v1=${sig}`, rawBody: BODY, now: T * 1000 }).reason, 'stale');
    const near = T + 9 * 60;
    assert.equal(verifyFintocSignature({ secret: SECRET, header: `t=${near},v1=${signFintocPayload(SECRET, near, BODY)}`, rawBody: BODY, now: T * 1000 }).ok, true);
  });
});

