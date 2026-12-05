import { describe, expect, it } from 'vitest';
import {
  boletaProblem, boletaSiiLabel, BACKING_LABEL, channelMethodLabel, F29_HINT, feeLabels, issueBody, onlineOptionMeta, payCostName, parseBoleta, boletaCopyAll, boletaDate, boletasDue, entityStatusLabel, METHOD_FILTERS, onlineSummary, openingLabel, platformLine, providerName, receiverLine,
  REFUND_IN_PROGRESS_TEXT, STATUS_FILTERS, STATUS_TONE, taxMethodLabel, taxSplit, undoable, type OnlinePaymentsInfo, type TaxRecordRow,
} from './payments';

describe('SPEC-37 N° de boleta (mismo criterio que el server)', () => {
  it('acepta el folio con o sin prefijo y puntos', () => {
    expect(parseBoleta('1001')).toBe('1001');
    expect(parseBoleta(' N° 1.234 ')).toBe('1234');
    expect(parseBoleta('#0042')).toBe('42');
  });
  it('rechaza lo que no es un folio', () => {
    for (const bad of ['', 'abc', '0', '12a', '-5', '12345678901']) expect(parseBoleta(bad)).toBeNull();
  });
  it('vacío es válido al cobrar (la boleta es opcional)', () => {
    expect(boletaProblem('')).toBeNull();
    expect(boletaProblem('12a')).toMatch(/folio/);
  });
});

// ─── SPEC-70: Fintoc, boletas por emitir y rendición fase 1

const row = (over: Partial<TaxRecordRow> = {}): TaxRecordRow => ({
  id: 'tr1', sourceKind: 'online', docType: 39, kind: 'boleta', status: 'por_emitir', amountCLP: 18000, method: 'bank_transfer',
  chargedAt: '2027-01-12T15:30:00.000Z', issuedAt: null, folio: null, refFolio: null,
  customer: { name: 'Juan Pérez', rutMasked: '12.***.***-5', email: 'juan@example.com' },
  detail: 'Corte + barba · WS Style · 12-01-2027', appointmentId: 'a1', giftCardId: null, ...over,
});
const info = (over: Partial<OnlinePaymentsInfo> = {}): OnlinePaymentsInfo => ({
  provider: 'fintoc', mode: 'test', available: true, reason: null, splitPercent: 10,
  receivers: {
    root: { entityId: 'ent_…1234', status: 'operational', holderIdMasked: '78.***.***-5', accountLast4: '4321' },
    platform: { entityId: 'ent_…9876', status: 'operational', holderIdMasked: '15.***.***-K', accountLast4: '1111', receiver: 'pedro_persona_natural' },
  },
  splitUnavailableAt: null, lastSplitCheckAt: '2026-12-05T12:00:00.000Z', ...over,
});

describe('SPEC-70 neto/IVA y datos para copiar al SII', () => {
  it('neto e IVA estimados con la regla 2 de SPEC-37 (precios con IVA) y diferencia ≤ $1', () => {
    expect(taxSplit(18000)).toEqual({ netCLP: 15126, ivaCLP: 2874 });
    for (const t of [1, 990, 12345, 18000, 99999]) {
      const s = taxSplit(t);
      expect(s.netCLP + s.ivaCLP).toBe(t);
      expect(Math.abs(s.ivaCLP - s.netCLP * 0.19)).toBeLessThanOrEqual(1);
    }
  });
  it('la fecha del cobro va en hora de Chile (CB-13: 31-12 a las 23:50)', () => {
    expect(boletaDate('2027-01-01T02:50:00.000Z')).toBe('31-12-2026');
    expect(boletaDate('2027-01-12T15:30:00.000Z')).toBe('12-01-2027');
  });
  it('usa el neto/IVA que manda el server si viene', () => {
    expect(boletaCopyAll(row({ netCLP: 15000, vatCLP: 3000 }))).toMatch(/Neto estimado: \$\s?15\.000\nIVA estimado: \$\s?3\.000/);
  });
  it('[Copiar todo] arma fecha, monto, neto, IVA, detalle, medio y cliente', () => {
    const t = boletaCopyAll(row());
    expect(t).toMatch(/^Boleta electrónica \(tipo 39\)/);
    expect(t).toMatch(/Fecha: 12-01-2027/);
    expect(t).toMatch(/Monto total: \$\s?18\.000/);
    expect(t).toMatch(/Neto estimado: \$\s?15\.126/);
    expect(t).toMatch(/IVA estimado: \$\s?2\.874/);
    expect(t).toMatch(/Detalle: Corte \+ barba · WS Style · 12-01-2027/);
    expect(t).toMatch(/Medio: Fintoc · transferencia/);
    expect(t).toMatch(/Cliente: Juan Pérez · RUT 12\.\*\*\*\.\*\*\*-5 · juan@example\.com/);
  });
  it('la nota de crédito dice su tipo y el folio de referencia; sin RUT ni correo no deja huecos', () => {
    const t = boletaCopyAll(row({ docType: 61, refFolio: '1001', customer: { name: 'Ana', rutMasked: null, email: null } }));
    expect(t).toMatch(/^Nota de crédito electrónica \(tipo 61\)/);
    expect(t).toMatch(/Referencia: boleta N° 1001/);
    expect(t).toMatch(/Cliente: Ana$/m);
  });
  it('medio legible por origen del cobro', () => {
    // Códigos del contrato del server.
    expect(taxMethodLabel(row({ method: 'fintoc_transfer' }))).toBe('Fintoc · transferencia');
    expect(taxMethodLabel(row({ method: 'fintoc_card' }))).toBe('Fintoc · tarjeta');
    expect(taxMethodLabel(row({ sourceKind: 'deposit', method: 'deposit_transfer' }))).toBe('Seña por transferencia');
    expect(taxMethodLabel(row({ sourceKind: 'local', method: 'local_cash' }))).toBe('En el local · Efectivo');
    expect(taxMethodLabel(row({ sourceKind: 'giftcard', method: 'giftcard_online' }))).toBe('Gift card · en línea');
    expect(taxMethodLabel(row({ method: 'card' }))).toBe('Fintoc · tarjeta');
    expect(taxMethodLabel(row({ method: 'apple_pay' }))).toBe('Fintoc · Apple Pay');
    expect(taxMethodLabel(row({ sourceKind: 'deposit', method: 'transferencia' }))).toBe('Seña por transferencia');
    expect(taxMethodLabel(row({ sourceKind: 'local', method: 'efectivo' }))).toBe('En el local · Efectivo');
    expect(taxMethodLabel(row({ sourceKind: 'giftcard', method: 'tarjeta' }))).toBe('Gift card · Tarjeta');
    expect(taxMethodLabel(row({ sourceKind: 'online', method: 'raro' }))).toBe('En línea · raro');
  });
  it('[Deshacer] solo el mismo día (hora de Chile)', () => {
    const now = Date.parse('2027-01-12T22:00:00.000Z');
    expect(undoable(row({ status: 'emitida', issuedAt: '2027-01-12T13:00:00.000Z' }), now)).toBe(true);
    expect(undoable(row({ status: 'emitida', issuedAt: '2027-01-11T13:00:00.000Z' }), now)).toBe(false);
    expect(undoable(row({ status: 'por_emitir' }), now)).toBe(false);
  });
  it('contador: boletas + notas de crédito por emitir', () => {
    expect(boletasDue({ por_emitir: 3, emitida: 9, notasCreditoPorEmitir: 1 })).toBe(4);
    expect(boletasDue(undefined)).toBe(0);
  });
});

describe('SPEC-70 Cobros en línea (Fintoc)', () => {
  it('estado de cada receptor: operativo, en revisión o rechazado', () => {
    expect(entityStatusLabel('operational')).toBe('operativo');
    expect(entityStatusLabel('waiting_initialization')).toBe('en revisión');
    expect(entityStatusLabel('pending')).toBe('en revisión');
    expect(entityStatusLabel('rejected')).toBe('rechazado');
    expect(entityStatusLabel('suspended')).toBe('rechazado');
    expect(entityStatusLabel(null)).toBe('sin configurar');
    expect(entityStatusLabel('missing')).toBe('sin configurar');
    expect(entityStatusLabel('unknown')).toBe('sin respuesta de Fintoc');
  });
  it('formato del receptor: Barbería 90 % y Plataforma 10 %: <etiqueta>', () => {
    const i = info();
    expect(receiverLine('root', i)).toBe('Barbería 90 % (operativo)');
    expect(receiverLine('platform', i)).toBe('Plataforma 10 %: pedro_persona_natural (operativo)');
    expect(onlineSummary(i)).toBe('Cobros en línea: disponibles · Barbería 90 % (operativo) · Plataforma 10 %: pedro_persona_natural (operativo)');
  });
  it('apagado: dice por qué', () => {
    const i = info({ available: false, reason: 'split_not_available', receivers: { root: info().receivers.root, platform: { ...info().receivers.platform!, status: 'waiting_initialization' } } });
    expect(receiverLine('platform', i)).toBe('Plataforma 10 %: pedro_persona_natural (en revisión)');
    expect(onlineSummary(i)).toMatch(/^Cobros en línea: no disponibles · /);
    expect(onlineSummary(i)).toMatch(/Fintoc todavía no habilita el split/);
    expect(onlineSummary(info({ available: false, reason: 'motivo_nuevo' }))).toMatch(/motivo_nuevo/);
  });
  it('línea de la rendición: 10 % plataforma por receptor', () => {
    expect(platformLine(10, 'pedro_persona_natural')).toBe('10 % plataforma (pedro_persona_natural)');
  });
  it('textos por proveedor: sin proveedor guardado se asume Mercado Pago (pagos anteriores)', () => {
    expect(providerName('fintoc')).toBe('Fintoc');
    expect(providerName('mercadopago')).toBe('Mercado Pago');
    expect(providerName(undefined)).toBe('Mercado Pago');
    expect(openingLabel('fintoc')).toBe('Abriendo Fintoc…');
    expect(openingLabel('mercadopago')).toBe('Abriendo Mercado Pago…');
    expect(openingLabel(null)).toBe('Abriendo el pago…');
  });
  it('filtro "Fintoc" sin borrar el de Mercado Pago; estado reembolso_en_curso', () => {
    expect(METHOD_FILTERS).toContainEqual(['fintoc', 'Fintoc']);
    expect(METHOD_FILTERS).toContainEqual(['online', 'Mercado Pago']);
    expect(STATUS_FILTERS).toContainEqual(['reembolso_en_curso', 'Reembolso en curso']);
    expect(STATUS_TONE.reembolso_en_curso).toBe('wait');
    expect(REFUND_IN_PROGRESS_TEXT).toBe('Reembolso en curso: Fintoc lo reintentará hasta 5 días hábiles');
  });
});

describe('SPEC-70 textos del pago en línea según el proveedor del catálogo', () => {
  it('opción "Pagar en línea"', () => {
    expect(onlineOptionMeta('fintoc')).toMatch(/^Con Fintoc \(transferencia bancaria o tarjeta\)/);
    expect(onlineOptionMeta('mercadopago')).toMatch(/^Con Mercado Pago/);
    expect(onlineOptionMeta(undefined)).not.toMatch(/Mercado Pago|Fintoc/);
    expect(onlineOptionMeta('none')).not.toMatch(/Mercado Pago|Fintoc/);
  });
  it('nombre en el costo de pagos', () => {
    expect(payCostName('fintoc')).toBe('Fintoc ');
    expect(payCostName('mercadopago')).toBe('Mercado Pago ');
    expect(payCostName(null)).toBe('');
  });
});

describe('SPEC-70 respaldo "Boleta SII" sin número', () => {
  it('con folio muestra el N°; sin folio, "Boleta SII emitida" (nunca "N° null")', () => {
    expect(boletaSiiLabel('901')).toBe('Boleta SII N° 901');
    expect(boletaSiiLabel(null)).toBe('Boleta SII emitida');
    expect(boletaSiiLabel('')).toBe('Boleta SII emitida');
  });
});

describe('SPEC-70 [Boleta emitida]: fecha de emisión', () => {
  it('fecha de hoy → no manda issuedAt (el server usa ahora; nunca "futuro" a las 9:00)', () => {
    expect(issueBody({ folio: '12', date: '2027-01-12', today: '2027-01-12' })).toEqual({ folio: '12' });
    expect(issueBody({ folio: '', date: '2027-01-12', today: '2027-01-12' })).toEqual({});
  });
  it('otra fecha → solo el día (YYYY-MM-DD), sin hora ni zona fija', () => {
    expect(issueBody({ folio: '', date: '2027-01-10', today: '2027-01-12' })).toEqual({ issuedAt: '2027-01-10' });
  });
});

describe('SPEC-70 textos del admin según la pasarela', () => {
  it('respaldos Fintoc', () => {
    expect(BACKING_LABEL.por_emitir).toBe('Por emitir');
    expect(BACKING_LABEL.voucher_fintoc).toBe('Voucher Fintoc');
  });
  it('medio "fintoc" de la gift card con etiqueta', () => {
    expect(channelMethodLabel('fintoc')).toBe('Fintoc');
    expect(channelMethodLabel('mercadopago')).toBe('Mercado Pago');
    expect(channelMethodLabel('banco_estado')).toBe('Botón BancoEstado');
  });
  it('Configuración → costo de pagos nombra al proveedor del negocio', () => {
    expect(feeLabels('fintoc').label).toBe('Comisión de Fintoc (costo de pagos)');
    expect(feeLabels('fintoc').vat).toBe('Cobrar también el IVA (19 %) de la comisión de Fintoc');
    expect(feeLabels('fintoc').hint).not.toMatch(/Mercado Pago/);
    expect(feeLabels('mercadopago').label).toBe('Comisión de Mercado Pago (costo de pagos)');
    expect(feeLabels(null).label).toBe('Comisión de la pasarela de pago (costo de pagos)');
  });
  it('nota F29 sin "Mercado Pago"', () => {
    expect(F29_HINT).not.toMatch(/Mercado Pago/);
  });
});
