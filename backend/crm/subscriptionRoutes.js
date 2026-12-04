const express = require('express');
const router = express.Router();
const subscriptionService = require('./subscriptionService');
const { requireSubscriptionRole } = require('./crmAuthMiddleware');

const COMMERCIAL_AND_FIN_ROLES = ['admin', 'staff', 'vendedor', 'comercial', 'administrativo', 'financeiro', 'operacoes'];
const FINANCIAL_ONLY_ROLES = ['admin', 'staff', 'administrativo', 'financeiro', 'operacoes'];
const TECHNICAL_ONLY_ROLES = ['admin', 'staff', 'tecnico', 'operacoes'];
const VISIT_SCHEDULE_ROLES = ['admin', 'staff', 'tecnico', 'vendedor', 'comercial', 'operacoes'];

// Planos
router.get('/plans', async (req, res) => {
  try {
    const includeInactive = req.query.includeInactive === 'true';
    const plans = await subscriptionService.listPlans({ includeInactive });
    res.json({ success: true, data: plans });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/plans', requireSubscriptionRole(COMMERCIAL_AND_FIN_ROLES), async (req, res) => {
  try {
    const plan = await subscriptionService.createPlan(req.body);
    res.status(201).json({ success: true, data: plan });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/plans/:id', requireSubscriptionRole(COMMERCIAL_AND_FIN_ROLES), async (req, res) => {
  try {
    const plan = await subscriptionService.updatePlan(req.params.id, req.body);
    res.json({ success: true, data: plan });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Notificações & Alertas de Visitas
router.get('/notifications', async (req, res) => {
  try {
    const userId = req.crmUser?.id || 'all';
    const notifs = await subscriptionService.syncAndListNotifications(userId, req.query || {});
    res.json({ success: true, data: notifs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/notifications/:id/dismiss', async (req, res) => {
  try {
    const result = await subscriptionService.dismissNotification(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/notifications/:id/read', async (req, res) => {
  try {
    const result = await subscriptionService.markNotificationRead(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Listagem + KPIs (filtrados pelo perfil de acesso)
router.get('/', async (req, res) => {
  try {
    const { search, status, planId, period } = req.query;
    const data = await subscriptionService.listSubscriptions({ search, status, planId, period, actorRole: req.crmUser?.role });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: true ? false : false, error: err.message });
  }
});

// Criar Assinatura (bloqueado para técnicos)
router.post('/', requireSubscriptionRole(COMMERCIAL_AND_FIN_ROLES), async (req, res) => {
  try {
    const created = await subscriptionService.createSubscription(req.body, req.crmUser);
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Detalhes (sanitizado por perfil)
router.get('/:id', async (req, res) => {
  try {
    const detail = await subscriptionService.getSubscriptionDetail(req.params.id, req.crmUser?.role);
    res.json({ success: true, data: detail });
  } catch (err) {
    res.status(404).json({ success: false, error: err.message });
  }
});

// Editar Assinatura (técnicos bloqueados)
router.put('/:id', requireSubscriptionRole(COMMERCIAL_AND_FIN_ROLES), async (req, res) => {
  try {
    const updated = await subscriptionService.updateSubscription(req.params.id, req.body, req.crmUser);
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/:id/status', requireSubscriptionRole(COMMERCIAL_AND_FIN_ROLES), async (req, res) => {
  try {
    const { action, end_date } = req.body;
    const updated = await subscriptionService.transitionSubscriptionStatus(req.params.id, action, req.crmUser, { end_date });
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/:id', requireSubscriptionRole(['admin', 'comercial', 'administrativo', 'staff']), async (req, res) => {
  try {
    const result = await subscriptionService.softDeleteSubscription(req.params.id, req.crmUser);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Equipamentos (desvincular exige comercial/admin; edição técnica exige técnico/admin)
router.post('/:id/equipments', requireSubscriptionRole(COMMERCIAL_AND_FIN_ROLES.concat(['tecnico'])), async (req, res) => {
  try {
    const eq = await subscriptionService.addSubscriptionEquipment(req.params.id, req.body, req.crmUser);
    res.status(201).json({ success: true, data: eq });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/equipments/:eqId', requireSubscriptionRole(TECHNICAL_ONLY_ROLES), async (req, res) => {
  try {
    const eq = await subscriptionService.updateSubscriptionEquipment(req.params.eqId, req.body, req.crmUser);
    res.json({ success: true, data: eq });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/equipments/:eqId', requireSubscriptionRole(COMMERCIAL_AND_FIN_ROLES), async (req, res) => {
  try {
    const result = await subscriptionService.removeSubscriptionEquipment(req.params.eqId, req.crmUser);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Visitas Técnicas (administrativo/financeiro bloqueados de área técnica)
router.post('/:id/visits', requireSubscriptionRole(VISIT_SCHEDULE_ROLES), async (req, res) => {
  try {
    const resVisit = await subscriptionService.scheduleVisit(req.params.id, req.body, req.crmUser);
    if (resVisit.conflictDetected) {
      return res.status(409).json({ success: false, conflictDetected: true, conflicts: resVisit.conflicts });
    }
    res.status(201).json({ success: true, data: resVisit });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/visits/:visitId', requireSubscriptionRole(VISIT_SCHEDULE_ROLES), async (req, res) => {
  try {
    const resVisit = await subscriptionService.updateVisit(req.params.visitId, req.body, req.crmUser);
    if (resVisit.conflictDetected) {
      return res.status(409).json({ success: false, conflictDetected: true, conflicts: resVisit.conflicts });
    }
    res.json({ success: true, data: resVisit });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Registro de Manutenção (exclusivo técnico/admin; administrativo/financeiro bloqueados)
router.post('/:id/maintenance', requireSubscriptionRole(TECHNICAL_ONLY_ROLES), async (req, res) => {
  try {
    const rec = await subscriptionService.recordMaintenance(req.params.id, req.body, req.crmUser);
    res.status(201).json({ success: true, data: rec });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Financeiro (exclusivo administrativo/financeiro/admin; técnicos bloqueados)
router.post('/:id/billing', requireSubscriptionRole(FINANCIAL_ONLY_ROLES), async (req, res) => {
  try {
    const bill = await subscriptionService.createBilling(req.params.id, req.body, req.crmUser);
    res.status(201).json({ success: true, data: bill });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/billing/:billingId', requireSubscriptionRole(FINANCIAL_ONLY_ROLES), async (req, res) => {
  try {
    const bill = await subscriptionService.updateBilling(req.params.billingId, req.body, req.crmUser);
    res.json({ success: true, data: bill });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Anotações e Documentos
router.post('/:id/notes', requireSubscriptionRole(COMMERCIAL_AND_FIN_ROLES.concat(['tecnico'])), async (req, res) => {
  try {
    const note = await subscriptionService.createNote(req.params.id, req.body, req.crmUser);
    res.status(201).json({ success: true, data: note });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/notes/:noteId', requireSubscriptionRole(COMMERCIAL_AND_FIN_ROLES), async (req, res) => {
  try {
    const result = await subscriptionService.deleteNote(req.params.noteId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/:id/documents', requireSubscriptionRole(COMMERCIAL_AND_FIN_ROLES.concat(['tecnico'])), async (req, res) => {
  try {
    const doc = await subscriptionService.addDocument(req.params.id, req.body, req.crmUser);
    res.status(201).json({ success: true, data: doc });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/documents/:docId', requireSubscriptionRole(COMMERCIAL_AND_FIN_ROLES), async (req, res) => {
  try {
    const result = await subscriptionService.deleteDocument(req.params.docId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

module.exports = router;
