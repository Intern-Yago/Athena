const express = require('express');
const router = express.Router();
const subscriptionService = require('./subscriptionService');
const { requirePermission } = require('./crmAuthMiddleware');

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

router.post('/plans', requirePermission('canManagePlans'), async (req, res) => {
  try {
    const plan = await subscriptionService.createPlan(req.body);
    res.status(201).json({ success: true, data: plan });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/plans/:id', requirePermission('canManagePlans'), async (req, res) => {
  try {
    const plan = await subscriptionService.updatePlan(req.params.id, req.body);
    res.json({ success: true, data: plan });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Tipos de Equipamento (dinâmicos com persistência automática)
router.get('/equipment-types', async (req, res) => {
  try {
    const types = await subscriptionService.listEquipmentTypes();
    res.json({ success: true, data: types });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/equipment-types', async (req, res) => {
  try {
    const types = await subscriptionService.ensureEquipmentType(req.body?.type);
    res.json({ success: true, data: types });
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

// Listagem + KPIs (filtrados pelo perfil de acesso + exceções individuais)
router.get('/', async (req, res) => {
  try {
    const { search, status, planId, period } = req.query;
    const data = await subscriptionService.listSubscriptions({
      search,
      status,
      planId,
      period,
      actorRole: req.crmUser?.role,
      actorPermissions: req.crmPermissions,
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Criar Assinatura (bloqueado para técnicos, salvo liberação individual)
router.post('/', requirePermission('canManageContracts'), async (req, res) => {
  try {
    const created = await subscriptionService.createSubscription(req.body, req.crmUser);
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Detalhes (sanitizado por perfil + exceções individuais)
router.get('/:id', async (req, res) => {
  try {
    const detail = await subscriptionService.getSubscriptionDetail(req.params.id, req.crmUser?.role, req.crmPermissions);
    res.json({ success: true, data: detail });
  } catch (err) {
    res.status(404).json({ success: false, error: err.message });
  }
});

// Editar Assinatura
router.put('/:id', requirePermission('canManageContracts'), async (req, res) => {
  try {
    const updated = await subscriptionService.updateSubscription(req.params.id, req.body, req.crmUser);
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/:id/status', requirePermission('canManageContracts'), async (req, res) => {
  try {
    const { action, end_date } = req.body;
    const updated = await subscriptionService.transitionSubscriptionStatus(req.params.id, action, req.crmUser, { end_date });
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/:id', requirePermission('canManageContracts'), async (req, res) => {
  try {
    const result = await subscriptionService.softDeleteSubscription(req.params.id, req.crmUser);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/:id/equipments', async (req, res) => {
  try {
    const eq = await subscriptionService.addSubscriptionEquipment(req.params.id, req.body, req.crmUser);
    res.status(201).json({ success: true, data: eq });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/equipments/:eqId', requirePermission('canAccessTechnical'), async (req, res) => {
  try {
    const eq = await subscriptionService.updateSubscriptionEquipment(req.params.eqId, req.body, req.crmUser);
    res.json({ success: true, data: eq });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/equipments/:eqId', requirePermission('canManageContracts'), async (req, res) => {
  try {
    const result = await subscriptionService.removeSubscriptionEquipment(req.params.eqId, req.crmUser);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Visitas Técnicas (administrativo/financeiro bloqueados de área técnica, salvo liberação individual)
router.post('/:id/visits', requirePermission('canScheduleVisits'), async (req, res) => {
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

router.put('/visits/:visitId', requirePermission('canScheduleVisits'), async (req, res) => {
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

// Registro de Manutenção (exclusivo técnico/admin ou liberação individual)
router.post('/:id/maintenance', requirePermission('canAccessTechnical'), async (req, res) => {
  try {
    const rec = await subscriptionService.recordMaintenance(req.params.id, req.body, req.crmUser);
    res.status(201).json({ success: true, data: rec });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Financeiro (exclusivo administrativo/financeiro/admin ou liberação individual)
router.post('/:id/billing', requirePermission('canManageFinancial'), async (req, res) => {
  try {
    const bill = await subscriptionService.createBilling(req.params.id, req.body, req.crmUser);
    res.status(201).json({ success: true, data: bill });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/billing/:billingId', requirePermission('canManageFinancial'), async (req, res) => {
  try {
    const bill = await subscriptionService.updateBilling(req.params.billingId, req.body, req.crmUser);
    res.json({ success: true, data: bill });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Anotações e Documentos
router.post('/:id/notes', async (req, res) => {
  try {
    const note = await subscriptionService.createNote(req.params.id, req.body, req.crmUser);
    res.status(201).json({ success: true, data: note });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/notes/:noteId', requirePermission('canManageContracts'), async (req, res) => {
  try {
    const result = await subscriptionService.deleteNote(req.params.noteId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/:id/documents', async (req, res) => {
  try {
    const doc = await subscriptionService.addDocument(req.params.id, req.body, req.crmUser);
    res.status(201).json({ success: true, data: doc });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/documents/:docId', requirePermission('canManageContracts'), async (req, res) => {
  try {
    const result = await subscriptionService.deleteDocument(req.params.docId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

module.exports = router;
