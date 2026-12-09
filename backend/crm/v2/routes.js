'use strict';
/**
 * API do CRM 2.0 — montada em /api/crm/v2 (após requireCrmAuth).
 * Desligada por padrão: só responde com CRM2_ENABLED=1 (rollback = desligar a variável).
 */
const express = require('express');
const { requirePermission } = require('../crmAuthMiddleware');
const metrics = require('./metricsService');
const engine = require('./taskEngine');
const imports = require('./importService');
const { generateId } = require('./util');

function createCrm2Router(getDb) {
  const router = express.Router();
  const db = () => {
    const pool = getDb();
    if (!pool) { const e = new Error('Banco do CRM indisponível.'); e.status = 503; throw e; }
    return pool;
  };
  const uid = (req) => String(req.crmUser?.id || req.crmUser?.email || req.crmUser?.name || 'desconhecido');
  const h = (fn) => async (req, res) => {
    try {
      const data = await fn(req, res);
      if (!res.headersSent) res.json({ success: true, data });
    } catch (err) {
      res.status(err.status || 400).json({ success: false, error: err.message });
    }
  };

  router.use((req, res, next) => {
    if (process.env.CRM2_ENABLED !== '1') return res.status(404).json({ success: false, error: 'CRM 2.0 desligado (CRM2_ENABLED).' });
    next();
  });
  router.use(requirePermission('canUseCrm2'));
  const admin = requirePermission('canManageCrm2Config');

  // Clientes, ficha e indicadores -------------------------------------------------------------
  router.get('/customers', h((req) => metrics.listCustomers(db(), req.query, {
    limit: req.query.limit, offset: req.query.offset, sort: req.query.sort })));
  router.get('/customers/:id/summary', h(async (req) => {
    const s = await metrics.getCustomerSummary(db(), req.params.id);
    if (!s) { const e = new Error('Cliente não encontrado.'); e.status = 404; throw e; }
    return s;
  }));
  router.get('/indicators', h((req) => metrics.getIndicators(db(), { from: req.query.from, to: req.query.to })));

  router.patch('/customers/:id/contact', h(async (req) => {
    const { contact_preference: pref, is_strategic: strategic, owner_user_id: owner } = req.body || {};
    if (pref && !['permitido', 'restrito', 'nao_contatar'].includes(pref)) throw new Error('Preferência inválida.');
    const { rows } = await db().query(`
      UPDATE crm_customers SET contact_preference = COALESCE($2, contact_preference),
             is_strategic = COALESCE($3, is_strategic), owner_user_id = COALESCE($4, owner_user_id),
             allow_marketing_campaigns = CASE WHEN $2 = 'nao_contatar' THEN false ELSE allow_marketing_campaigns END,
             updated_at = now()
       WHERE id = $1 RETURNING id, contact_preference, is_strategic, owner_user_id`,
    [req.params.id, pref || null, typeof strategic === 'boolean' ? strategic : null, owner || null]);
    if (pref === 'nao_contatar') {
      await db().query(`UPDATE crm2.crm_tasks SET status = 'cancelada', result = 'cliente recusou contato', updated_at = now()
                         WHERE customer_id = $1 AND kind = 'contato' AND status = ANY($2)`, [req.params.id, engine.OPEN]);
    }
    return rows[0];
  }));

  router.post('/customers/:id/interactions', h(async (req) => {
    const b = req.body || {};
    if (!b.summary) throw new Error('Resumo é obrigatório.');
    const id = generateId('int');
    await db().query(`
      INSERT INTO crm2.crm_interactions (id, customer_id, author_id, channel, summary, response, satisfaction, is_issue, issue_status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, req.params.id, uid(req), b.channel || null, b.summary, b.response || null, b.satisfaction ?? null,
      !!b.is_issue, b.is_issue ? 'aberta' : null]);
    if (b.is_issue) {
      await engine.createManualTask(db(), { customer_id: req.params.id, type: 'pendencia', kind: 'interno', priority: 0,
        title: `Pendência de atendimento: ${b.summary}`, assignee_role: 'posvenda', due_at: new Date().toISOString(),
        dedupe_key: `pendencia|${id}` }, uid(req));
    }
    return { id };
  }));
  router.post('/interactions/:id/resolve', h((req) => engine.resolveIssue(db(), req.params.id, req.body || {}, uid(req))));

  router.post('/customers/:id/equipments', h(async (req) => {
    const b = req.body || {};
    if (!b.type) throw new Error('Tipo do equipamento é obrigatório.');
    const id = generateId('ceq');
    await db().query(`
      INSERT INTO crm2.crm_customer_equipments (id, customer_id, branch_id, type, brand, model, quantity, year, origin, condition,
                                           replace_forecast, confirmed, info_date)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,COALESCE($13, CURRENT_DATE))`,
    [id, req.params.id, b.branch_id || null, b.type, b.brand || null, b.model || null, b.quantity || 1, b.year || null,
      b.origin || null, b.condition || null, b.replace_forecast || null, !!b.confirmed, b.info_date || null]);
    return { id };
  }));
  router.post('/customers/:id/needs', h(async (req) => {
    const b = req.body || {};
    if (!b.product) throw new Error('Produto é obrigatório.');
    const id = generateId('need');
    await db().query(`
      INSERT INTO crm2.crm_customer_needs (id, customer_id, product, quantity, desired_date, estimated_value, source, owner_user_id, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, req.params.id, b.product, b.quantity || null, b.desired_date || null, b.estimated_value || null,
      b.source || 'comercial', b.owner_user_id || null, uid(req)]);
    return { id };
  }));

  // Pedidos -----------------------------------------------------------------------------------
  router.post('/orders', h((req) => engine.registerOrder(db(), req.body || {}, uid(req))));
  router.patch('/orders/:id', h((req) => engine.updateOrderStatus(db(), req.params.id, req.body || {}, uid(req))));

  // Tarefas -----------------------------------------------------------------------------------
  router.get('/tasks', h((req) => engine.listTasks(db(), req.query)));
  router.get('/tasks/counters', h((req) => engine.taskCounters(db(), req.query)));
  router.post('/tasks', h((req) => engine.createManualTask(db(), req.body || {}, uid(req))));
  router.get('/tasks/:id/open', h((req) => engine.openTask(db(), req.params.id, uid(req))));
  router.get('/tasks/:id/events', h(async (req) => (await db().query(
    'SELECT * FROM crm2.crm_task_events WHERE task_id = $1 ORDER BY id', [req.params.id])).rows));
  router.post('/tasks/:id/sent', h((req) => engine.markSent(db(), req.params.id, { message: req.body?.message, userId: uid(req) })));
  router.post('/tasks/:id/complete', h((req) => engine.completeTask(db(), req.params.id, req.body || {}, uid(req))));
  router.post('/tasks/:id/reschedule', h((req) => engine.rescheduleTask(db(), req.params.id, req.body || {}, uid(req))));
  router.post('/tasks/:id/delegate', h((req) => engine.delegateTask(db(), req.params.id, req.body || {}, uid(req))));
  router.post('/tasks/:id/cancel', h((req) => engine.cancelTask(db(), req.params.id, req.body || {}, uid(req))));

  // Funis -------------------------------------------------------------------------------------
  router.post('/opportunities/:id/move', h((req) => engine.moveOpportunity(db(), req.params.id, req.body || {}, uid(req))));
  router.get('/opportunities/:id/transitions', h(async (req) => (await db().query(
    'SELECT * FROM crm2.crm_stage_transitions WHERE lead_id = $1 ORDER BY id', [req.params.id])).rows));

  // Reconecta ---------------------------------------------------------------------------------
  router.get('/campaigns', h(async () => (await db().query(`
    SELECT c.*, COUNT(m.id)::int AS members,
           COUNT(m.id) FILTER (WHERE m.status = 'fila')::int AS in_queue,
           COUNT(m.id) FILTER (WHERE m.status IN ('reconectado','necessidade_mapeada','oportunidade'))::int AS reconnected
      FROM crm2.crm_campaigns c LEFT JOIN crm2.crm_campaign_members m ON m.campaign_id = c.id
     GROUP BY c.id ORDER BY c.created_at DESC`)).rows));
  router.post('/campaigns/reconecta', admin, h((req) => engine.createReconectaCampaign(db(), req.body || {}, uid(req))));
  router.post('/campaigns/:id/select', admin, h((req) => engine.selectReconectaDaily(db(), req.params.id,
    { force: !!req.body?.force }, uid(req))));
  router.post('/campaigns/:id/close', admin, h(async (req) => (await db().query(
    "UPDATE crm2.crm_campaigns SET status = 'encerrada', ended_at = CURRENT_DATE WHERE id = $1 RETURNING *", [req.params.id])).rows[0]));

  // Configuração (régua, modelos, contatos) ---------------------------------------------------
  router.get('/cadence', h(async () => (await db().query(
    'SELECT * FROM crm2.crm_cadence_rules WHERE active ORDER BY cadence, version DESC, position')).rows));
  router.get('/templates', h(async () => (await db().query(`
    SELECT DISTINCT ON (code) * FROM crm2.crm_message_templates WHERE active ORDER BY code, version DESC`)).rows));
  router.post('/templates/:code', admin, h(async (req) => {
    const b = req.body || {};
    if (!b.body || !b.title) throw new Error('Título e texto são obrigatórios.');
    const { rows } = await db().query(`
      INSERT INTO crm2.crm_message_templates (code, version, title, channel, body, created_by)
      SELECT $1::varchar, COALESCE(MAX(version), 0) + 1, $2::text, $3::varchar, $4::text, $5::varchar
        FROM crm2.crm_message_templates WHERE code = $1::varchar
      RETURNING *`, [req.params.code, b.title, b.channel || null, b.body, uid(req)]);
    return rows[0];
  }));
  router.get('/settings', h(async () => {
    const { rows } = await db().query('SELECT key, value, updated_at, updated_by FROM crm2.crm2_settings ORDER BY key');
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }));
  router.put('/settings/:key', admin, h(async (req) => {
    const allowed = ['abc_thresholds', 'recency_bands', 'reconecta_daily_capacity', 'reconecta_daily_capacity_comercial',
      'reconecta_pause_days', 'assignees', 'contacts'];
    if (!allowed.includes(req.params.key)) throw new Error('Configuração não editável.');
    await engine.setSetting(db(), req.params.key, req.body?.value, uid(req));
    if (['abc_thresholds', 'recency_bands'].includes(req.params.key)) await metrics.refreshMetrics(db());
    return { ok: true };
  }));

  // Importação --------------------------------------------------------------------------------
  const canImport = requirePermission('canImportCrm2');
  router.get('/imports', canImport, h(() => imports.listBatches(db())));
  router.get('/imports/:id/rows', canImport, h((req) => imports.listBatchRows(db(), req.params.id, { outcome: req.query.outcome })));
  router.post('/imports/rows/:rowId/resolve', canImport, h((req) => imports.resolveRow(db(), req.params.rowId,
    { resolution: req.body?.resolution, userId: uid(req) })));

  return router;
}

/** Job diário: POST /api/crm/v2/jobs/daily com header X-CRM2-Job-Token = CRM2_JOB_TOKEN (cron externo). */
function createCrm2JobHandler(getDb) {
  return async (req, res) => {
    const token = process.env.CRM2_JOB_TOKEN;
    if (process.env.CRM2_ENABLED !== '1') return res.status(404).json({ success: false, error: 'CRM 2.0 desligado.' });
    if (!token || req.get('X-CRM2-Job-Token') !== token) return res.status(401).json({ success: false, error: 'Token inválido.' });
    try {
      res.json({ success: true, data: await engine.runDailyJob(getDb()) });
    } catch (err) {
      console.error('[CRM2 Job] Falha no job diário:', err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  };
}

module.exports = { createCrm2Router, createCrm2JobHandler, runDailyJob: (db) => engine.runDailyJob(db) };
