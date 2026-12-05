import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { FintocStatusView } from './components/FintocStatus';
import { BoletasView } from './pages/BoletasPage';
import { Fase1View } from './pages/RendicionPage';
import { needsRefundAccount, PAYMENT_STATUS_LABEL, refundAccountProblem } from './util';
import { RefundAccountFields } from './components/ApptSheet';
import type { OnlinePaymentsInfo, RendicionFase1, TaxRecordRow } from '../payments';

// SPEC-70 (AC-14/15/16, parte client): render estático de "Cobros en línea (Fintoc)", "Boletas por emitir" y la
// rendición fase 1. Los datos vienen del server; acá se prueba qué se muestra.
const g = globalThis as unknown as { location?: unknown };
let prev: unknown;
beforeAll(() => { prev = g.location; g.location = { origin: 'http://127.0.0.1:5173', pathname: '/wstyle/admin/pagos/', search: '?vista=boletas' }; });
afterAll(() => { g.location = prev; });

const info = (over: Partial<OnlinePaymentsInfo> = {}): OnlinePaymentsInfo => ({
  provider: 'fintoc', mode: 'test', available: true, reason: null, splitPercent: 10,
  receivers: {
    root: { entityId: 'ent_…1234', status: 'operational', holderIdMasked: '78.***.***-5', accountLast4: '4321' },
    platform: { entityId: 'ent_…9876', status: 'operational', holderIdMasked: '15.***.***-K', accountLast4: '1111', receiver: 'pedro_persona_natural' },
  },
  splitUnavailableAt: null, lastSplitCheckAt: '2026-12-05T12:00:00.000Z', ...over,
});
const row = (over: Partial<TaxRecordRow> = {}): TaxRecordRow => ({
  id: 'tr1', sourceKind: 'online', docType: 39, kind: 'boleta', status: 'por_emitir', amountCLP: 18000, method: 'bank_transfer',
  chargedAt: '2027-01-12T15:30:00.000Z', issuedAt: null, folio: null, refFolio: null,
  customer: { name: 'Juan Pérez', rutMasked: '12.***.***-5', email: null },
  detail: 'Corte + barba · WS Style · 12-01-2027', appointmentId: 'a1', giftCardId: null, ...over,
});

describe('Cobros en línea (Fintoc)', () => {
  it('muestra modo, receptores con estado, RUT enmascarado, últimos 4 y "Plataforma 10 %: <receptor>"', () => {
    const html = renderToStaticMarkup(<FintocStatusView info={info()} busy={false} onRecheck={() => {}} />);
    expect(html).toContain('Cobros en línea (Fintoc)');
    expect(html).toContain('Modo</dt><dd><strong>prueba</strong>');
    expect(html).toContain('Cobros en línea: disponibles');
    expect(html).toContain('Plataforma 10 %: pedro_persona_natural (operativo)');
    expect(html).toContain('Barbería 90 % (operativo)');
    expect(html).toContain('78.***.***-5');
    expect(html).toContain('···· 4321');
    expect(html).toContain('Volver a comprobar');
    expect(html).not.toMatch(/sk_(test|live)_|whsec/);
  });
  it('apagado: el motivo y el receptor en revisión', () => {
    const i = info({ available: false, reason: 'platform_not_operational', receivers: { root: info().receivers.root, platform: { ...info().receivers.platform!, status: 'waiting_initialization' } } });
    const html = renderToStaticMarkup(<FintocStatusView info={i} busy={false} onRecheck={() => {}} />);
    expect(html).toContain('data-online="off"');
    expect(html).toContain('El receptor del 10 % no está operativo en Fintoc');
    expect(html).toContain('(en revisión)');
  });
  it('Mercado Pago o sin proveedor: lo dice sin inventar receptores', () => {
    const html = renderToStaticMarkup(<FintocStatusView info={info({ provider: 'none', mode: null, available: false, reason: 'provider_none', receivers: { root: null, platform: null } })} busy={false} onRecheck={() => {}} />);
    expect(html).toContain('El pago en línea está apagado en el servidor');
    expect(html).toContain('sin configurar');
  });
});

describe('Boletas por emitir', () => {
  it('fila con fecha, monto, neto e IVA, detalle, medio y cliente; [Copiar] por campo, [Copiar todo] y [Boleta emitida]', () => {
    const html = renderToStaticMarkup(<BoletasView items={[row()]} now={Date.parse('2027-01-13T12:00:00Z')} onIssued={() => {}} onUndo={() => {}} />);
    expect(html).toContain('data-boleta="tr1"');
    expect(html).toContain('12-01-2027');
    expect(html).toMatch(/\$\s?18\.000/);
    expect(html).toMatch(/\$\s?15\.126/);
    expect(html).toMatch(/\$\s?2\.874/);
    expect(html).toContain('Corte + barba · WS Style · 12-01-2027');
    expect(html).toContain('Fintoc · transferencia');
    expect(html).toContain('Juan Pérez · RUT 12.***.***-5');
    expect((html.match(/data-copy="/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect(html).toContain('Copiar todo');
    expect(html).toContain('Boleta emitida');
  });
  it('nota de crédito: tipo 61, referencia y su botón; emitida hoy: [Deshacer]', () => {
    const now = Date.parse('2027-01-13T20:00:00Z');
    const html = renderToStaticMarkup(<BoletasView items={[row({ id: 'nc', docType: 61, refFolio: '1001' }), row({ id: 'ok', status: 'emitida', folio: '1002', issuedAt: '2027-01-13T15:00:00Z' }), row({ id: 'old', status: 'emitida', folio: '1003', issuedAt: '2027-01-10T15:00:00Z' })]} now={now} onIssued={() => {}} onUndo={() => {}} />);
    expect(html).toContain('Nota de crédito por emitir');
    expect(html).toContain('boleta N° 1001');
    expect(html).toContain('Nota de crédito emitida');
    expect(html).toMatch(/data-boleta="ok"[\s\S]*Folio 1002[\s\S]*Deshacer/);
    expect(html).not.toMatch(/data-boleta="old"[\s\S]*Deshacer/);
  });
  it('lista vacía', () => {
    expect(renderToStaticMarkup(<BoletasView items={[]} now={Date.now()} onIssued={() => {}} onUndo={() => {}} />)).toContain('No hay boletas por emitir');
  });
});

describe('Rendición fase 1', () => {
  const f: RendicionFase1 = {
    boletas: { voucherCount: 1, voucherCLP: 18000, emitidas: 2, emitidasCLP: 30000, pendientes: 1, pendientesCLP: 12000, ncEmitidas: 1, ncPendientes: 1, cuadreOk: false, diferencias: ['Cobro sin respaldo: $5.000'] },
    platform: { percent: 10, byReceiver: [{ receiver: 'pedro_persona_natural', approvedCLP: 4800, refundedCLP: 1800, netCLP: 3000 }, { receiver: 'otro_receptor', approvedCLP: 500, refundedCLP: 0, netCLP: 500 }], totalCLP: 3500 },
    fintocFeesCLP: 540,
    chargebacks: { count: 1, totalCLP: 12000 },
    offlineSales: { depositsCLP: 5000, localCLP: 13000, platformFeePorLiquidarCLP: null },
    byChannel: [{ channel: 'fintoc', method: 'fintoc_transfer', count: 2, totalCLP: 36000 }, { channel: 'local', method: 'local_cash', count: 1, totalCLP: 13000 }],
    f29Note: 'El SII consolida tus boletas y vouchers y te propone el F29. Presentarlo y pagarlo lo haces tú o tu contador en sii.cl',
  };
  it('10 % plataforma por receptor, boletas y notas de crédito, cuadre y texto F29', () => {
    const html = renderToStaticMarkup(<Fase1View f={f} />);
    expect(html).toContain('10 % plataforma (pedro_persona_natural)');
    expect(html).toContain('10 % plataforma (otro_receptor)');
    expect(html).toMatch(/\$\s?3\.000/);
    expect(html).toContain('Voucher');
    expect(html).toContain('Boletas emitidas');
    expect(html).toContain('Boletas por emitir');
    expect(html).toContain('Notas de crédito');
    expect(html).toContain('Cobro sin respaldo: $5.000');
    expect(html).toContain('Ventas fuera de Fintoc');
    expect(html).toContain('Comisiones de Fintoc');
    expect(html).toMatch(/\$\s?540/);
    expect(html).toContain('Contracargos perdidos (1)');
    expect(html).toContain('<th scope="row">Fintoc</th><td>Fintoc · transferencia</td>');
    expect(html).toContain('En el local · Efectivo');
    expect(html).toContain('Presentarlo y pagarlo lo haces tú o tu contador en sii.cl');
  });
});

describe('Reembolso con Fintoc', () => {
  it('etiqueta del estado en curso', () => {
    expect(PAYMENT_STATUS_LABEL.reembolso_en_curso).toBe('Reembolso en curso');
  });
  it('Botón BancoEstado: pide la cuenta del cliente y la valida', () => {
    expect(needsRefundAccount({ provider: 'fintoc', refundNeedsAccount: true })).toBe(true);
    expect(needsRefundAccount({ provider: 'fintoc' })).toBe(false);
    expect(needsRefundAccount({ refundNeedsAccount: true })).toBe(false);
    expect(needsRefundAccount({ provider: 'fintoc' }, 'bank_account_required')).toBe(true);
    expect(refundAccountProblem({ holderId: '', institutionId: '', accountType: '', accountNumber: '' })).toMatch(/RUT/);
    expect(refundAccountProblem({ holderId: '12.345.678-5', institutionId: 'cl_banco_estado', accountType: 'sight_account', accountNumber: '12345678' })).toBeNull();
    expect(refundAccountProblem({ holderId: '12.345.678-5', institutionId: 'cl_banco_estado', accountType: 'sight_account', accountNumber: 'abc' })).toMatch(/cuenta/);
    expect(refundAccountProblem({ holderId: '12.345.678-5', institutionId: '', accountType: 'sight_account', accountNumber: '123456' })).toMatch(/banco/);
  });
});

describe('SPEC-70 reembolso con Botón BancoEstado (revisión final)', () => {
  it('la bandera viene en appointment.payment (server) y aplica al duplicado por su propia bandera', () => {
    const pay = { provider: 'fintoc' as const, refundNeedsAccount: false, duplicates: [{ mpPaymentId: 'pi_dup', amountCLP: 1, status: 'reembolso_pendiente', refundError: null, provider: 'fintoc' as const, refundNeedsAccount: true }] };
    expect(needsRefundAccount(pay)).toBe(false);
    expect(needsRefundAccount(pay, null, 'pi_dup')).toBe(true);
    expect(needsRefundAccount({ ...pay, refundNeedsAccount: true }, null, null)).toBe(true);
  });
  it('el desplegable de bancos sale de bankInstitutions del server (ids de Fintoc)', () => {
    const html = renderToStaticMarkup(<RefundAccountFields value={{ holderId: '', institutionId: '', accountType: '', accountNumber: '' }} error={null} onChange={() => {}}
      institutions={[{ id: 'cl_banco_estado', name: 'BancoEstado' }, { id: 'cl_banco_coopeuch', name: 'Coopeuch' }]} />);
    expect(html).toContain('value="cl_banco_coopeuch"');
    expect(html).not.toContain('value="cl_coopeuch"');
  });
});
