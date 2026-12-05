/* API del super admin: /api/admin/... (SPEC-34). Solo HTTP: la lógica y la
   autorización (sesión + rol superadmin, en el server) viven en domain/admin.js. */
import express from 'express';
import { handle, HttpError } from '../lib/errors.js';
import { imageUpload } from '../lib/photos.js';
import { MAX_STYLES_PER_UPLOAD } from '../domain/styles.js';

/* ─── Contrato API de SPEC-70 fase 1 (Fintoc Split + boletas manuales). CONGELADO: el client
   (client/src/wstyle/**) se implementa contra esto. Las rutas nuevas son solo del super admin
   (barbero → 403, sin sesión → 401/403). Montos en CLP enteros; fechas en ISO 8601.

   @typedef {'fintoc'|'mercadopago'|'none'} OnlineProvider
   @typedef {'operational'|'pending'|'rejected'|'missing'|'unknown'} ReceiverStatus
     operational = recibe splits · pending = onboarding en revisión (waiting_initialization,
     in_review…) · rejected = onboarding rechazado o Entity suspendida · missing = sin ID en el
     entorno · unknown = Fintoc no respondió todavía.
   @typedef {{ entityId: string|null, status: ReceiverStatus, holderIdMasked: string|null, accountLast4: string|null }} ReceiverInfo
     entityId enmascarado ("ent_…a1b2"); holderIdMasked = RUT enmascarado ("**.***.523-5").
     Nunca la cuenta completa ni el RUT completo (RN-12).

   GET  /api/admin/online-payments
     → { provider: OnlineProvider, mode: 'test'|'live'|null, available: boolean, reason: string|null,
         splitPercent: number,
         receivers: { root: ReceiverInfo, platform: ReceiverInfo & { receiver: string } },
         splitUnavailableAt: string|null, lastSplitCheckAt: string|null }
     reason (si available=false): 'not_configured' | 'missing_root_entity' | 'missing_platform_entity'
       | 'invalid_split_percent' | 'root_not_operational' | 'platform_not_operational'
       | 'split_not_available' | 'entity_not_operational' | 'missing_charge_processing_fee'
       | 'charge_processing_fee_not_allowed' | 'mercadopago_blocked_in_production' | 'provider_none'
       | 'status_unknown'. Con provider 'mercadopago' (solo desarrollo) available = MP configurado.
   POST /api/admin/online-payments/recheck → mismo objeto (re-consulta Fintoc y limpia el latch
     split_not_available / errores de split si los receptores están operativos).

   @typedef {{ id: string, sourceKind: 'online'|'deposit'|'local'|'giftcard', docType: 39|61,
     kind: 'voucher'|'boleta', status: 'respaldado'|'por_emitir'|'emitida'|'no_corresponde',
     amountCLP: number, netCLP: number, vatCLP: number, method: string, chargedAt: string,
     issuedAt: string|null, folio: string|null, refFolio: string|null,
     customer: { name: string, rutMasked: string|null, email: string|null }, detail: string,
     appointmentId: string|null, giftCardId: string|null }} TaxRecordRow
     netCLP/vatCLP = neto e IVA estimados (neto = round(monto/1,19), IVA = monto − neto).
     method ∈ 'fintoc_transfer' | 'fintoc_card' | 'mercadopago' | 'deposit_transfer' | 'local_cash'
       | 'local_transfer' | 'local_card' | 'giftcard_online' | 'giftcard_local'.
     detail = texto sugerido para el SII ("Corte + barba · WS Style · 12-01-2027").
   GET  /api/admin/boletas?status=por_emitir|emitida|all&month=YYYY-MM
     (status por defecto 'por_emitir'; month opcional, por chargedAt en hora de Chile)
     → { items: TaxRecordRow[], counts: { por_emitir: number, emitida: number, notasCreditoPorEmitir: number } }
     counts.por_emitir = boletas (docType 39) por emitir; notasCreditoPorEmitir = docType 61 por emitir.
   POST /api/admin/boletas/:id/issued  body { folio?: string, issuedAt?: ISO (default ahora) }
     → { item: TaxRecordRow, warning?: 'folio_repetido' }  · 409 'already_issued' si ya estaba emitida.
   POST /api/admin/boletas/:id/undo → { item: TaxRecordRow }  · 409 'undo_expired' si no se marcó hoy
     (hora de Chile) · 409 'not_issued' si no estaba emitida.

   GET  /api/admin/rendicion (existente) agrega, sin tocar lo anterior:
     fase1: { boletas: { voucherCount, voucherCLP, emitidas, emitidasCLP, pendientes, pendientesCLP,
                         ncEmitidas, ncPendientes, cuadreOk: boolean, diferencias: string[] },
              platform: { percent, byReceiver: [{ receiver, approvedCLP, refundedCLP, netCLP }], totalCLP },
              fintocFeesCLP: number,
              offlineSales: { depositsCLP, localCLP, platformFeePorLiquidarCLP: number|null },
              byChannel: [{ channel: 'fintoc'|'mercadopago'|'deposit'|'local'|'giftcard', method: string, count, totalCLP }],
              chargebacks: { count, totalCLP },
              f29Note: string }
     /rendicion.csv suma esas cifras en un bloque al final.
   GET  /api/admin/overview (inicio, existente): cards.boletasPorEmitir: number (docType 39 y 61 por emitir).
   GET  /api/wstyle/appointments/:id (paymentView, existente) agrega
     { provider?: 'fintoc'|'mercadopago', operationId?: string, boletaFolio?: string|null };
     estado de pago nuevo 'reembolso_en_curso' (reembolso pedido a Fintoc, esperando refund.succeeded).
   POST /api/wstyle/appointments/:id/checkout (existente) → { initPoint, preferenceId?, holdUntil, provider }
     con Fintoc initPoint = redirect_url de la Checkout Session; 503 'split_unavailable' si RN-03.
   POST /api/admin/appointments/:id/refund (existente) body opcional { bankAccount?: { holderId,
     institutionId, accountType: 'checking_account'|'sight_account', accountNumber } }: solo pagos con
     Botón BancoEstado (CB-06), no se guarda. Con Fintoc el pago queda 'reembolso_en_curso'. */

export function createAdminRouter({ admin, logger, giftCards = null, styles = null }) {
  const r = express.Router();
  const h = (fn) => handle(fn, logger);
  const u = (req) => req.user;

  /* Público (CB-01): ¿hay super admin? Solo un booleano. */
  r.get('/status', h(async (_req, res) => res.json(await admin.status())));

  /* Pagos y rendición (SPEC-37 regla 1): solo el super admin; cualquier otro, también el
     visitante sin sesión, recibe 403. */
  const payGuard = h(async (req, _res, next) => {
    if (!req.user) throw new HttpError(403, 'forbidden', 'Inicia sesión con la cuenta de administrador.');
    admin.requireAdmin(req.user);
    next();
  });
  r.get('/payments', payGuard, h(async (req, res) => res.json(await admin.listPayments(u(req), req.query))));
  r.post('/payments/:id/boleta', payGuard, h(async (req, res) => res.json(await admin.registerBoleta(u(req), req.params.id, req.body || {}))));
  r.get('/rendicion', payGuard, h(async (req, res) => res.json(await admin.rendicion(u(req), req.query))));
  r.get('/rendicion.csv', payGuard, h(async (req, res) => {
    const { month, csv } = await admin.rendicionCsv(u(req), req.query);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="rendicion-wstyle-${month}.csv"`);
    res.send(csv);
  }));

  /* SPEC-70: cobros en línea con Fintoc y boletas por emitir (contrato arriba). Solo el super admin. */
  r.get('/online-payments', payGuard, h(async (req, res) => res.json(await admin.onlinePaymentsInfo(u(req)))));
  r.post('/online-payments/recheck', payGuard, h(async (req, res) => res.json(await admin.onlinePaymentsInfo(u(req), { recheck: true }))));
  r.get('/boletas', payGuard, h(async (req, res) => res.json(await admin.boletas(u(req), req.query))));
  r.post('/boletas/:id/issued', payGuard, h(async (req, res) => res.json(await admin.markBoletaIssued(u(req), req.params.id, req.body || {}))));
  r.post('/boletas/:id/undo', payGuard, h(async (req, res) => res.json(await admin.undoBoleta(u(req), req.params.id))));

  /* Todo lo demás exige superadmin ANTES de leer nada (401 sin sesión, 403 otro rol). */
  r.use(h(async (req, _res, next) => {
    admin.requireAdmin(req.user);
    next();
  }));

  r.get('/overview', h(async (req, res) => res.json(await admin.overview(u(req)))));
  r.get('/notifications', h(async (req, res) => res.json(await admin.notifications(u(req)))));
  r.post('/notifications/read', h(async (req, res) => res.json(await admin.markRead(u(req), req.body?.ids))));
  r.post('/me/password', h(async (req, res) => res.json(await admin.changePassword(u(req), req.body || {}))));

  /* Barberos */
  r.get('/barbers', h(async (req, res) => res.json(await admin.listBarbers(u(req), { status: String(req.query.status || ''), q: String(req.query.q || '') }))));
  r.get('/barbers/:id', h(async (req, res) => res.json(await admin.barberDetail(u(req), req.params.id))));
  for (const action of ['approve', 'reject', 'suspend', 'reactivate', 'reopen']) {
    r.post(`/barbers/:id/${action}`, h(async (req, res) => res.json(await admin.decide(u(req), req.params.id, action, req.body || {}))));
  }
  r.patch('/barbers/:id/profile', h(async (req, res) => res.json({ professional: await admin.editBarber(u(req), req.params.id, 'profile', req.body || {}) })));
  r.put('/barbers/:id/services', h(async (req, res) => res.json(await admin.editBarber(u(req), req.params.id, 'services', req.body || {}))));
  r.put('/barbers/:id/availability', h(async (req, res) => res.json(await admin.editBarber(u(req), req.params.id, 'availability', req.body || {}))));
  /* SPEC-55: agenda del barbero operada por el admin (horas libres y bloqueos). */
  r.get('/barbers/:id/slots', h(async (req, res) => res.json(await admin.barberSlots(u(req), req.params.id, req.query))));
  r.post('/barbers/:id/time-off', h(async (req, res) => res.status(201).json(await admin.addBarberTimeOff(u(req), req.params.id, req.body || {}))));
  r.delete('/barbers/:id/time-off/:offId', h(async (req, res) => res.json(await admin.removeBarberTimeOff(u(req), req.params.id, req.params.offId))));
  r.put('/barbers/:id/home-service', h(async (req, res) => res.json(await admin.editBarber(u(req), req.params.id, 'home-service', req.body || {}))));

  /* Citas */
  r.get('/agenda', h(async (req, res) => res.json(await admin.agendaDay(u(req), req.query))));
  r.get('/customers', h(async (req, res) => res.json(await admin.customers(u(req), req.query.q))));
  r.get('/appointments', h(async (req, res) => res.json(await admin.listAppointments(u(req), req.query))));
  r.get('/appointments.csv', h(async (req, res) => {
    const csv = await admin.exportCsv(u(req), req.query);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="citas-wstyle.csv"`);
    res.send(csv);
  }));
  r.post('/appointments', h(async (req, res) => res.status(201).json(await admin.createAppointment(u(req), req.body || {}))));
  r.get('/appointments/:id', h(async (req, res) => res.json(await admin.viewAppointment(u(req), req.params.id))));
  r.get('/appointments/:id/reassign-options', h(async (req, res) => res.json(await admin.reassignOptions(u(req), req.params.id))));
  r.post('/appointments/:id/reassign', h(async (req, res) => res.json(await admin.reassign(u(req), req.params.id, req.body || {}))));
  r.post('/appointments/:id/collect', h(async (req, res) => res.json(await admin.collect(u(req), req.params.id, req.body || {}))));
  /* SPEC-35 RN-09: reembolso total en Mercado Pago (body.paymentId = un pago duplicado). */
  r.post('/appointments/:id/revert-no-show', h(async (req, res) => res.json(await admin.revertNoShow(u(req), req.params.id, req.body || {}))));
  r.post('/appointments/:id/refund', h(async (req, res) => res.json(await admin.refund(u(req), req.params.id, req.body || {}))));
  for (const [path, action] of [['confirm', 'confirm'], ['reject', 'reject'], ['cancel', 'cancel'], ['propose', 'propose'], ['start', 'start'], ['finish', 'finish'], ['no-show', 'no_show']]) {
    r.post(`/appointments/:id/${path}`, h(async (req, res) => res.json(await admin.actOnAppointment(u(req), req.params.id, action, req.body || {}))));
  }

  /* SPEC-59: catálogo de estilos y moderación de la foto del cliente. */
  if (styles) {
    r.get('/styles', h(async (req, res) => res.json(await styles.panelList(u(req)))));
    r.post('/styles', imageUpload({ field: 'photos', max: MAX_STYLES_PER_UPLOAD }), h(async (req, res) => res.status(201).json(await styles.upload(u(req), req.files || [], req.body || {}))));
    r.post('/styles/reorder', h(async (req, res) => res.json(await styles.reorder(u(req), req.body?.ids))));
    r.patch('/styles/:id', h(async (req, res) => res.json(await styles.update(u(req), req.params.id, req.body || {}))));
    r.delete('/styles/:id', h(async (req, res) => res.json(await styles.remove(u(req), req.params.id))));
    r.post('/appointments/:id/remove-photo', h(async (req, res) => res.json(await styles.moderateRemove(u(req), req.params.id))));
  }

  /* Carta */
  r.get('/services', h(async (req, res) => res.json(await admin.listServices(u(req)))));
  r.post('/services', h(async (req, res) => res.status(201).json(await admin.createService(u(req), req.body || {}))));
  r.patch('/services/:id', h(async (req, res) => res.json(await admin.updateService(u(req), req.params.id, req.body || {}))));
  r.delete('/services/:id', h(async (req, res) => res.json(await admin.removeService(u(req), req.params.id))));
  /* SPEC-51: categorías de la carta */
  r.get('/service-categories', h(async (req, res) => res.json(await admin.listCategories(u(req)))));
  r.post('/service-categories', h(async (req, res) => res.status(201).json(await admin.createCategory(u(req), req.body || {}))));
  r.put('/service-categories/order', h(async (req, res) => res.json(await admin.reorderCategories(u(req), req.body || {}))));
  r.patch('/service-categories/:id', h(async (req, res) => res.json(await admin.updateCategory(u(req), req.params.id, req.body || {}))));
  r.delete('/service-categories/:id', h(async (req, res) => res.json(await admin.removeCategory(u(req), req.params.id))));
  r.get('/export', h(async (req, res) => res.json(await admin.exportContent(u(req)))));

  /* Reseñas (SPEC-52): todas (incluye ocultas), ocultar y volver a mostrar. */
  r.get('/reviews', h(async (req, res) => res.json(await admin.listReviews(u(req), req.query))));
  r.post('/reviews/:id/hide', h(async (req, res) => res.json(await admin.hideReview(u(req), req.params.id, req.body || {}))));
  r.post('/reviews/:id/show', h(async (req, res) => res.json(await admin.showReview(u(req), req.params.id))));

  /* Horario y cierres */
  r.get('/schedule', h(async (req, res) => res.json(await admin.schedule(u(req)))));
  r.put('/schedule/hours', h(async (req, res) => res.json(await admin.setHours(u(req), req.body || {}))));
  r.post('/schedule/closures', h(async (req, res) => res.status(201).json(await admin.addClosure(u(req), req.body || {}))));
  r.delete('/schedule/closures/:id', h(async (req, res) => res.json(await admin.removeClosure(u(req), req.params.id))));

  /* Estadísticas, configuración y auditoría (solo lectura: no hay PUT/DELETE de auditoría) */
  r.get('/stats', h(async (req, res) => res.json(await admin.stats(u(req), req.query))));
  r.get('/settings', h(async (req, res) => res.json(await admin.getSettings(u(req)))));
  r.put('/settings', h(async (req, res) => res.json(await admin.setSettings(u(req), req.body || {}))));
  r.get('/audit', h(async (req, res) => res.json(await admin.auditList(u(req), req.query))));

  /* WhatsApp (SPEC-53): mensajes programados/enviados/fallidos y configuración del canal. */
  r.get('/messages', h(async (req, res) => res.json(await admin.listMessages(u(req), req.query))));
  r.get('/messages/:id', h(async (req, res) => res.json(await admin.messageDetail(u(req), req.params.id))));
  r.post('/messages/:id/stop', h(async (req, res) => res.json(await admin.stopMessage(u(req), req.params.id))));
  r.post('/messages/:id/retry', h(async (req, res) => res.json(await admin.retryMessage(u(req), req.params.id))));
  r.get('/whatsapp', h(async (req, res) => res.json(await admin.getWhatsapp(u(req)))));
  r.put('/whatsapp', h(async (req, res) => res.json(await admin.setWhatsapp(u(req), req.body || {}))));

  /* SPEC-56: seña por transferencia (solo super admin: el guard de arriba ya lo exige). */
  r.get('/deposit-settings', h(async (req, res) => res.json(await admin.depositSettings(u(req)))));
  r.put('/deposit-settings', h(async (req, res) => res.json(await admin.setDepositSettings(u(req), req.body || {}))));
  r.get('/deposits', h(async (req, res) => res.json(await admin.listDeposits(u(req), req.query))));
  for (const action of ['confirm', 'reject', 'refunded']) {
    r.post(`/deposits/:id/${action}`, h(async (req, res) => res.json(await admin.reviewDeposit(u(req), req.params.id, action, req.body || {}))));
  }

  /* Gift cards (SPEC-60): solo el super admin (el guard de arriba ya respondió 401/403). */
  if (giftCards) {
    r.get('/gift-cards', h(async (req, res) => res.json(await giftCards.list(req.query))));
    r.post('/gift-cards', h(async (req, res) => res.status(201).json(await giftCards.issue(u(req), req.body || {}))));
    r.get('/gift-cards/:id', h(async (req, res) => res.json(await giftCards.detail(req.params.id))));
    r.post('/gift-cards/:id/void', h(async (req, res) => res.json(await giftCards.voidCard(u(req), req.params.id, req.body || {}))));
    r.post('/gift-cards/:id/extend', h(async (req, res) => res.json(await giftCards.extend(u(req), req.params.id, req.body || {}))));
    r.post('/gift-cards/:id/resend', h(async (req, res) => res.json(await giftCards.resend(u(req), req.params.id, req.body || {}))));
  }

  return r;
}
