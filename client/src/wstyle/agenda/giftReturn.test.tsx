import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { GiftReturnView } from './pages/GiftPages';

// SPEC-70: vuelta de la compra de gift card desde Fintoc (render estático, sin DOM).
describe('GiftReturnView', () => {
  const base = { status: 'pendiente_pago', tries: 0, discarded: false, provider: 'fintoc', onRetry: () => {} };
  it('cancel → "El pago no se completó" con Reintentar', () => {
    const html = renderToStaticMarkup(<GiftReturnView {...base} result="cancel" />);
    expect(html).toContain('El pago no se completó');
    expect(html).toContain('Reintentar el pago');
    expect(html).not.toContain('Estamos confirmando');
  });
  it('success → "Estamos confirmando tu pago…" (nunca aprobado ni reintentar)', () => {
    const html = renderToStaticMarkup(<GiftReturnView {...base} result="success" />);
    expect(html).toContain('Estamos confirmando tu pago…');
    expect(html).not.toMatch(/aprobado|Reintentar/i);
  });
  it('success tras 20 consultas → sigue en proceso, con Reintentar', () => {
    const html = renderToStaticMarkup(<GiftReturnView {...base} result="success" tries={20} />);
    expect(html).toContain('Tu pago sigue en proceso');
    expect(html).toContain('Fintoc');
  });
});
