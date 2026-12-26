/* API del super admin: /api/admin/... (SPEC-34). Solo HTTP: la lógica y la
   autorización (sesión + rol superadmin, en el server) viven en domain/admin.js. */
import express from 'express';
import { handle, HttpError } from '../lib/errors.js';
import { imageUpload } from '../lib/photos.js';
import { MAX_STYLES_PER_UPLOAD } from '../domain/styles.js';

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

  /* Todo lo demás exige superadmin ANTES de leer nada (401 sin sesión, 403 otro rol). */
  r.use(h(async (req, _res, next) => {
    admin.requireAdmin(req.user);
    next();
  }));

  r.get('/overview', h(async (req, res) => res.json(await admin.overview(u(req)))));
  r.get('/notifications', h(async (req, res) => res.json(await admin.notifications(u(req), { limit: req.query.limit, before: req.query.before }))));
  r.post('/notifications/read', h(async (req, res) => res.json(await admin.markRead(u(req), req.body?.ids))));
  r.post('/me/password', h(async (req, res) => res.json(await admin.changePassword(u(req), req.body || {}))));

  /* Barberos */
  r.get('/barbers', h(async (req, res) => res.json(await admin.listBarbers(u(req), { status: String(req.query.status || ''), q: String(req.query.q || '') }))));
  /* Antes de /barbers/:id para que "schedules" no se lea como id. */
  r.get('/barbers/schedules', h(async (req, res) => res.json(await admin.barberSchedules(u(req)))));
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
