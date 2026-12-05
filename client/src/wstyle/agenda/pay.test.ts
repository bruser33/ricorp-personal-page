import { describe, expect, it } from 'vitest';
import { boletaLine, giftReturnMode, receiptLabel, giftReturnPolls, paidWith, payView, payTotalLabel } from './pay';

const appt = (status: string, payment: { method: string; status: string }) => ({ status, payment });

describe('agenda/pay (SPEC-35)', () => {
  it('pago en el local: sin panel de pago en línea', () => {
    expect(payView(appt('pendiente', { method: 'local', status: 'pendiente' }), null, false)).toBe('none');
  });

  it('vuelta del checkout: nunca confía en ?pago=, muestra "confirmando" hasta que el server lo diga (AC-08)', () => {
    const waiting = appt('pendiente_pago', { method: 'online', status: 'pendiente' });
    expect(payView(waiting, 'approved', false)).toBe('confirming');
    expect(payView(waiting, 'pending', false)).toBe('confirming');
    expect(payView(waiting, 'failure', false)).toBe('confirming');
    // Pasó el tiempo de espera sin noticias: "approved" no se cree → vuelve a "falta pagar".
    expect(payView(waiting, 'approved', true)).toBe('due');
    expect(payView(waiting, 'failure', true)).toBe('failed');
    expect(payView(waiting, null, false)).toBe('due');
    expect(payView(waiting, 'error', false)).toBe('due');
  });

  it('estados del server: en proceso, rechazado, pagado, reembolsos, vencida', () => {
    expect(payView(appt('pendiente_pago', { method: 'online', status: 'en_proceso' }), null, true)).toBe('confirming');
    expect(payView(appt('pendiente_pago', { method: 'online', status: 'rechazado' }), 'approved', false)).toBe('failed');
    expect(payView(appt('pendiente', { method: 'online', status: 'pagado' }), 'approved', false)).toBe('paid');
    expect(payView(appt('cancelada', { method: 'online', status: 'reembolso_pendiente' }), null, false)).toBe('refund_pending');
    expect(payView(appt('cancelada', { method: 'online', status: 'reembolsado' }), null, false)).toBe('refunded');
    expect(payView(appt('cancelada', { method: 'online', status: 'pendiente' }), null, false)).toBe('expired');
    expect(payView(appt('cancelada', { method: 'online', status: 'rechazado' }), null, false)).toBe('expired');
  });

  it('etiqueta del total según la forma de pago', () => {
    expect(payTotalLabel(appt('pendiente', { method: 'local', status: 'pendiente' }))).toBe('Total · pago en el local');
    expect(payTotalLabel(appt('pendiente', { method: 'online', status: 'pagado' }))).toBe('Total · pagado en línea');
    expect(payTotalLabel(appt('pendiente_pago', { method: 'online', status: 'pendiente' }))).toBe('Total · a pagar en línea');
    expect(payTotalLabel(appt('cancelada', { method: 'online', status: 'reembolsado' }))).toBe('Total · reembolsado');
  });
});

describe('agenda/pay (SPEC-70 Fintoc)', () => {
  it('reembolso en curso: vista propia y etiqueta del total', () => {
    const a = appt('cancelada', { method: 'online', status: 'reembolso_en_curso' });
    expect(payView(a, null, false)).toBe('refund_in_progress');
    expect(payTotalLabel(a)).toBe('Total · reembolso en curso');
  });
  it('comprobante del cliente: "Pagado con Fintoc · N° de operación" y "Boleta N° <folio>"', () => {
    expect(paidWith({ provider: 'fintoc', operationId: 'pi_123' })).toBe('Pagado con Fintoc · N° de operación pi_123');
    expect(paidWith({ provider: 'fintoc' })).toBe('Pagado con Fintoc');
    expect(paidWith({})).toBe('Pagado con Mercado Pago');
    expect(boletaLine({ boletaFolio: '1001' })).toBe('Boleta N° 1001');
    expect(boletaLine({ boletaFolio: null })).toBeNull();
    expect(boletaLine({})).toBeNull();
  });
});

describe('SPEC-70 vuelta desde Fintoc (?pago=success|cancel)', () => {
  const waiting = appt('pendiente_pago', { method: 'online', status: 'pendiente' });
  it('success: "confirmando" mientras se espera y después sigue confirmando (sin "Ir a pagar" ni "pagado")', () => {
    expect(payView(waiting, 'success', false)).toBe('confirming');
    expect(payView(waiting, 'success', true)).toBe('confirming_slow');
    // Lo que diga el server manda: pagado de verdad → paid.
    expect(payView(appt('pendiente', { method: 'online', status: 'pagado' }), 'success', false)).toBe('paid');
  });
  it('cancel: "El pago no se completó" de inmediato (sin esperar)', () => {
    expect(payView(waiting, 'cancel', false)).toBe('failed');
    expect(payView(waiting, 'cancel', true)).toBe('failed');
  });
  it('gift cards: cancel/failure → falló sin consultar; success → esperando; tras 20 intentos → lento', () => {
    expect(giftReturnMode('cancel', 0)).toBe('failed');
    expect(giftReturnMode('failure', 0)).toBe('failed');
    expect(giftReturnMode('success', 0)).toBe('waiting');
    expect(giftReturnMode(null, 0)).toBe('waiting');
    expect(giftReturnMode('success', 20)).toBe('slow');
    expect(giftReturnPolls('cancel')).toBe(false);
    expect(giftReturnPolls('success')).toBe(true);
  });
});

describe('SPEC-70 "Mis citas": respaldo sin folio', () => {
  it('boleta sin número → "Boleta emitida" (nunca "Boleta N° null"); con número → "Boleta N° 901"', () => {
    expect(receiptLabel({ kind: 'boleta_sii', label: 'Boleta SII emitida', number: null })).toBe('Boleta emitida');
    expect(receiptLabel({ kind: 'boleta_sii', label: 'Boleta SII N° 901', number: '901' })).toBe('Boleta N° 901');
    expect(receiptLabel({ kind: 'voucher_mp', label: 'x', number: '123' })).toBe('Voucher MP');
  });
});
