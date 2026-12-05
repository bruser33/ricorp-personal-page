/* dotenv primero: app.js lee process.env al evaluarse, y los imports ESM se
   evalúan en orden. */
import 'dotenv/config';
import mongoose from 'mongoose';
import { app } from './app.js';
import { ensureSuperAdmin } from './seed-admin.js';
import { ensurePlatformDefaults } from './domain/pricing.js';
import { Business } from './models/index.js';
import { ensureCartaMigration, hoursFromSite, readContent } from './seed.js';

const PORT = process.env.PORT || 4000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/pagina_personal';

mongoose
  .connect(MONGO_URI)
  /* SPEC-38 RN-09: los defaults de la tarifa se aplican ANTES de recibir reservas (sin carrera). */
  .then(() => ensurePlatformDefaults().then(
    (r) => (r.created || r.migrated) && console.log('[pricing] defaults de SPEC-38 aplicados'),
    (err) => console.error('[pricing] defaults:', err.message)
  ))
  /* SPEC-51: carta con categorías y los 9 servicios nuevos, una sola vez (marcada en PlatformSettings). */
  .then(() => ensureCartaMigration().then(
    (r) => r.applied && console.log(`[carta] SPEC-51 aplicada: ${r.categories} categorías, ${r.services} servicios (${r.created} nuevos)`),
    (err) => console.error('[carta] migración SPEC-51:', err.message)
  ))
  .then(async () => {
    const { site } = readContent();
    await Business.updateOne(
      { slug: 'ws-style', publicDetailsVersion: { $ne: 'penalolen-2026' } },
      { $set: { publicDetailsVersion: 'penalolen-2026', address: site.contact.address,
        contact: { phone: site.contact.phone, whatsapp: site.contact.whatsapp }, hours: hoursFromSite(site) } }
    );
  })
  .then(() => {
    app.listen(PORT, () => console.log(`api on :${PORT}`));
    /* SPEC-34 RN-01: primer super admin desde SUPERADMIN_EMAIL/SUPERADMIN_PASSWORD. */
    ensureSuperAdmin().catch((err) => console.error('[admin] seed del super admin falló:', err.message));
    /* RN-11/RN-12: expira citas sin confirmar y propuestas sin respuesta. Una sola
       instancia en Render free: un intervalo en proceso basta. */
    const quiet = (label) => (err) => {
      if (err?.code !== 'agenda_unavailable') console.error(label, err.message);
    };
    setInterval(() => {
      app.locals.agenda.runExpirations().catch(quiet('[agenda] expiraciones:'));
      /* SPEC-35 RN-03: citas que esperaban el pago y se les acabó la retención. */
      app.locals.payments.runHolds().catch(quiet('[mp] retención:'));
      /* SPEC-53: despachador de WhatsApp (confirmaciones y recordatorios vencidos). */
      app.locals.messaging.runDispatch().catch(quiet('[wa] despachador:'));
      /* SPEC-56 §11: señas sin comprobante a tiempo (y retención de 12 meses de comprobantes). */
      app.locals.deposits.runDeposits().catch(quiet('[seña] vencimiento:'));
      /* SPEC-60: gift cards vencidas y compras sin pagar de más de 24 h. */
      app.locals.giftCards.runTasks().catch(quiet('[giftcards] tareas:'));
      /* SPEC-54: entradas de la lista de espera de días que ya terminaron (o sin barbero/servicio). */
      app.locals.waitlist.sweep().catch(quiet('[lista] barrido:'));
      /* SPEC-70 RN-18: aviso diario agrupado de boletas por emitir con más de 3 días (una vez por día). */
      app.locals.taxRecords.runReminders().catch(quiet('[boletas] aviso:'));
    }, 60_000).unref();
    /* SPEC-70 RN-03: estado de los receptores del split en Fintoc al arrancar y cada 6 h (y reintento
       diario de un split_not_available). Sin esto el pago en línea queda apagado ("status_unknown"). */
    if (app.locals.onlineProvider?.provider === 'fintoc') {
      const checkFintoc = () => app.locals.fintocStatus.refresh().catch(quiet('[fintoc] estado de receptores:'));
      checkFintoc();
      setInterval(checkFintoc, 6 * 60 * 60_000).unref();
    }
    /* SPEC-35: conciliación con Mercado Pago al arrancar (Render free "despierta" sin los
       webhooks que llegaron mientras dormía) y cada 5 min mientras esté despierto. */
    const reconcile = () => {
      app.locals.payments.reconcile().catch(quiet('[mp] conciliación:'));
      /* SPEC-59: fotos provisionales de más de 24 h y de citas finalizadas hace más de 90 días. */
      app.locals.styles.runCleanup().catch(quiet('[estilos] limpieza:'));
    };
    setTimeout(reconcile, 5_000).unref();
    setInterval(reconcile, 5 * 60_000).unref();
  })
  .catch((err) => {
    console.error('mongo connect failed, starting api without db:', err.message);
    app.listen(PORT, () => console.log(`api on :${PORT} (no db)`));
  });
