import { useLang } from '../i18n';
import { clp } from '../lib/bancoApi';
import { RUTAS } from '../lib/rutas';

/* Textos legales de la suscripción (SPEC-75 RN-03, Ley 19.496 / D.S. 6): precio final
   por mes, renovación automática, cómo cancelar (tan fácil como suscribirse), aviso de
   derecho a retracto junto al precio y datos del vendedor. Se muestran justo al lado del
   botón de pago. */
export function BancoLegal({ price }: { price: number }) {
  const { lang } = useLang();
  const esp = lang === 'esp';
  return (
    <div className="bk-legal" aria-label={esp ? 'Condiciones de la suscripción' : 'Subscription terms'}>
      <p className="bk-legal__price">
        <strong>{clp(price)}</strong> {esp ? 'al mes, precio final (impuestos incluidos).' : 'per month, final price (taxes included).'}
      </p>
      <ul>
        <li>
          {esp
            ? 'Renovación automática cada mes con Mercado Pago hasta que canceles. Sin permanencia.'
            : 'Renews automatically every month through Mercado Pago until you cancel. No lock-in.'}
        </li>
        <li>
          {esp
            ? 'Cancelar es tan fácil como suscribirse: desde «Suscripciones» en tu cuenta o app de Mercado Pago, o escribiéndome desde Contacto. Mantienes el acceso hasta el fin del mes pagado.'
            : 'Cancelling is as easy as subscribing: from "Subscriptions" in your Mercado Pago account or app, or by writing to me from Contact. You keep access until the end of the paid month.'}
        </li>
        <li>
          {esp
            ? 'Derecho a retracto (art. 3 bis, Ley 19.496): puedes retractarte dentro de 10 días desde la contratación escribiéndome desde Contacto, y te devuelvo el monto pagado.'
            : 'Right of withdrawal (art. 3 bis, Chilean Law 19.496): you may withdraw within 10 days of subscribing by writing to me from Contact, and I refund the amount paid.'}
        </li>
        <li>
          {esp ? 'Vende: Pedro Rico (ricorp.cl), persona natural, Santiago de Chile. ' : 'Seller: Pedro Rico (ricorp.cl), individual, Santiago, Chile. '}
          <a href={RUTAS.contacto}>{esp ? 'Contacto' : 'Contact'}</a>
        </li>
      </ul>
    </div>
  );
}
