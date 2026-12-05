/* SPEC-70 AC-01: cálculo del split 90/10 (unitario, sin BD). */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildSplit, platformShare, splitConfig } from '../src/domain/split.js';

describe('SPEC-70 AC-01 cálculo del split', () => {
  test('platformShare(base, 10) redondea al peso más cercano y .5 sube', () => {
    const cases = [[0, 0], [4, 0], [5, 1], [14, 1], [990, 99], [12344, 1234], [12345, 1235], [18000, 1800]];
    for (const [base, expected] of cases) assert.equal(platformShare(base, 10), expected, `base ${base}`);
    for (let base = 0; base <= 50000; base += 37) {
      const p = platformShare(base, 10);
      assert.ok(p >= 0 && (base === 0 || p < base), `base ${base}`);
      assert.equal(p + (base - p), base);
    }
  });

  test('buildSplit: montos flat, la raíz paga la comisión si hay descuento automático y la suma cuadra', () => {
    const s = buildSplit({ base: 18000, percent: 10, rootId: 'ent_root', platformId: 'ent_plat', autoFee: true });
    assert.deepEqual(s.entries, [
      { entity_id: 'ent_root', type: 'flat', amount: 16200, charge_processing_fee: true },
      { entity_id: 'ent_plat', type: 'flat', amount: 1800 },
    ]);
    assert.equal(s.platformCLP, 1800);
    assert.equal(s.sellerCLP, 16200);

    const noFee = buildSplit({ base: 18000, percent: 10, rootId: 'ent_root', platformId: 'ent_plat', autoFee: false });
    assert.ok(noFee.entries.every((e) => !('charge_processing_fee' in e)));

    /* CB-07: base < $5 → una sola entrada (Fintoc no acepta montos en 0). */
    const tiny = buildSplit({ base: 4, percent: 10, rootId: 'ent_root', platformId: 'ent_plat', autoFee: true });
    assert.deepEqual(tiny.entries, [{ entity_id: 'ent_root', type: 'flat', amount: 4, charge_processing_fee: true }]);
    assert.equal(tiny.platformCLP, 0);
    for (const base of [5, 990, 12345, 1]) {
      const x = buildSplit({ base, percent: 10, rootId: 'r', platformId: 'p', autoFee: true });
      assert.equal(x.entries.reduce((a, e) => a + e.amount, 0), base);
      assert.ok(x.entries.every((e) => e.amount > 0));
    }
  });

  test('splitConfig: PLATFORM_SPLIT_PERCENT fuera de 1–30 apaga el pago en línea con el motivo', () => {
    const base = { FINTOC_SECRET_KEY: 'sk_test_x', FINTOC_ROOT_ENTITY_ID: 'ent_r', FINTOC_PLATFORM_ENTITY_ID: 'ent_p' };
    assert.deepEqual(splitConfig(base).ok, true);
    assert.equal(splitConfig(base).percent, 10);
    assert.equal(splitConfig(base).receiver, 'pedro_persona_natural');
    for (const bad of ['0', '31', '-1', '10.5', 'diez']) {
      const c = splitConfig({ ...base, PLATFORM_SPLIT_PERCENT: bad });
      assert.equal(c.ok, false, bad);
      assert.equal(c.reason, 'invalid_split_percent');
    }
    assert.equal(splitConfig({ ...base, PLATFORM_SPLIT_PERCENT: '30' }).percent, 30);
    assert.equal(splitConfig({ ...base, PLATFORM_SPLIT_PERCENT: '1' }).ok, true);
    assert.equal(splitConfig({ ...base, FINTOC_PLATFORM_ENTITY_ID: '' }).reason, 'missing_platform_entity');
    assert.equal(splitConfig({ ...base, FINTOC_ROOT_ENTITY_ID: '' }).reason, 'missing_root_entity');
    assert.equal(splitConfig({ ...base, FINTOC_SECRET_KEY: '' }).reason, 'not_configured');
    assert.equal(splitConfig({ ...base, PLATFORM_RECEIVER: 'ricorp_spa' }).receiver, 'ricorp_spa');
    assert.equal(splitConfig({ ...base, FINTOC_AUTO_FEE_DEDUCTION: 'false' }).autoFee, false);
    assert.equal(splitConfig(base).autoFee, true);
  });
});
