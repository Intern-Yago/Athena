const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('../services/db');
const crmService = require('./crmService');
const { loadPriceTables } = require('./catalogPriceTables');
const { lookupCustomerByDoc } = require('./customerLookupService');
const { requireCrmAuth, requireSubscriptionRole, requirePermission, getSubscriptionPermissions, CONFIGURABLE_PERMISSION_KEYS, rateLimitLookup } = require('./crmAuthMiddleware');
const { isCrmDbAvailable, crmPool, recordAuditLog } = require('./db');
const agentAgencyService = require('./agentAgencyService');
const crmIntelligenceService = require('./crmIntelligenceService');
const crmOperationsService = require('./crmOperationsService');
const crmOmieSyncService = require('./crmOmieSyncService');
const googleCalendar = require('./googleCalendarService');
const { DEFAULT_MODEL_CHAIN } = require('./aiAgentRunner');
const subscriptionRoutes = require('./subscriptionRoutes');

agentAgencyService.startAgencyScheduler();
crmIntelligenceService.startDailyIntelligenceScheduler();
crmOperationsService.startDailyOperationsScheduler();
crmOmieSyncService.startDailyOmieSyncScheduler();
googleCalendar.startGoogleSyncScheduler();
const whatsappReader = require('./whatsappReaderService');
if (process.env.NODE_ENV !== 'test') {
  // Religa o leitor de WhatsApp sozinho após reinício/deploy (se já estava pareado)
  setTimeout(() => { whatsappReader.autoStart().catch(() => {}); }, 20_000).unref?.();
}

const DB_JSON_PATH = path.join(__dirname, '../data/athena-db.json');

function syncJsonDbUser(user, action = 'upsert') {
  try {
    if (!fs.existsSync(DB_JSON_PATH)) return;
    const raw = fs.readFileSync(DB_JSON_PATH, 'utf8');
    const dbObj = JSON.parse(raw);
    if (!dbObj.users) dbObj.users = [];
    if (action === 'delete') {
      dbObj.users = dbObj.users.filter(u => u.id !== user.id);
    } else {
      const idx = dbObj.users.findIndex(u => u.id === user.id || (u.email && u.email.toLowerCase() === user.email?.toLowerCase()));
      if (idx !== -1) {
        dbObj.users[idx] = { ...dbObj.users[idx], ...user };
      } else {
        dbObj.users.push(user);
      }
    }
    fs.writeFileSync(DB_JSON_PATH, JSON.stringify(dbObj, null, 2), 'utf8');
  } catch (err) {
    console.warn('[CRM Team] Aviso ao sincronizar JSON local:', err.message);
  }
}

// Previne cache em todas as rotas do CRM para assegurar dados sempre em tempo real
router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// Healthcheck do módulo CRM (público para monitoramento)
router.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    module: 'Athena CRM & Funis',
    dbConnected: isCrmDbAvailable,
    timestamp: new Date().toISOString()
  });
});

// Heartbeat dedicado para manter conexões e banco Supabase sempre ativos (anti-pause)
router.get('/heartbeat', async (req, res) => {
  const { pingSupabaseHeartbeat } = require('./db');
  const hb = await pingSupabaseHeartbeat();
  res.json({ success: true, ...hb });
});

// CRM 2.0: job diário autenticado por token próprio (cron externo), antes do guardião de sessão.
let crm2Mod = null;
try {
  crm2Mod = require('./v2/routes');
} catch (_) {
  crm2Mod = null;
}
const getCrm2Db = () => require('./db').crmPool;
if (crm2Mod?.createCrm2JobHandler) {
  router.post('/v2/jobs/daily', crm2Mod.createCrm2JobHandler(getCrm2Db));
}

// Job diário unificado do CRM (chamado pelo GitHub Actions às 07:30 BRT como reforço ao UptimeRobot)
router.post('/jobs/daily', async (req, res) => {
  try {
    const expectedToken = process.env.CRM_JOB_TOKEN || process.env.CRM2_JOB_TOKEN;
    const provided = req.get('X-CRM-Job-Token') || req.get('X-CRM2-Job-Token');
    if (!expectedToken || provided !== expectedToken) {
      return res.status(401).json({ success: false, error: 'Token de job diário inválido ou não configurado.' });
    }
    const started = Date.now();
    const omie = await crmOmieSyncService.syncIncrementalOmieOrders().catch((e) => ({ error: e.message }));
    const intel = await crmIntelligenceService.recalculateAllCustomerMetrics().catch((e) => ({ error: e.message }));
    // Com o CRM 2.0 ligado, régua e Reconecta passam a ser do 2.0 (evita contato duplicado com o cliente)
    const crm2On = process.env.CRM2_ENABLED === '1';
    const regua = crm2On ? { skipped: 'crm2' } : await crmOperationsService.generateReguaTasks().catch((e) => ({ error: e.message }));
    const reconecta = crm2On ? { skipped: 'crm2' } : await crmOperationsService.generateReconectaTasks().catch((e) => ({ error: e.message }));
    const crm2 = crm2On && crm2Mod?.runDailyJob
      ? await crm2Mod.runDailyJob(getCrm2Db()).catch((e) => ({ error: e.message }))
      : { skipped: 'desligado' };
    // Funis Pós-vendas e Reconecta (Plano Diretor 05): cria os funis e move os cards depois da régua e da Reconecta
    const funis = await crmOperationsService.ensurePlanoDiretorFunnels()
      .then(() => require('./crmPlanoDiretorBoards').syncPlanoDiretorBoards())
      .catch((e) => ({ error: e.message }));
    const google = await googleCalendar.syncAll().catch((e) => ({ error: e.message }));
    const avisos = await require('./crmNotificationService').generateDueNotificationsForAll().catch((e) => ({ error: e.message }));
    const vendaCruzadaIa = await require('./crmCrossSellAiService').generateSuggestions({ auto: true }).catch((e) => ({ error: e.message }));
    res.json({
      success: true,
      elapsedMs: Date.now() - started,
      omie,
      intel,
      regua,
      reconecta,
      crm2,
      funis,
      google,
      avisos,
      vendaCruzadaIa: { created: vendaCruzadaIa.created, skipped: vendaCruzadaIa.skipped, error: vendaCruzadaIa.error },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Volta do login do Google (chamada pelo próprio Google, sem token do CRM: a identidade vem no "state" assinado)
router.get('/google/callback', async (req, res) => {
  const gcal = googleCalendar;
  const back = (process.env.CRM_APP_URL || 'https://interno.athenaconsultoria.com.br').replace(/\/$/, '');
  if (req.query.error) return res.redirect(`${back}/agenda?google=cancelado`);
  try {
    await gcal.handleCallback({ code: String(req.query.code || ''), state: String(req.query.state || '') });
    res.redirect(`${back}/agenda?google=conectado`);
  } catch (err) {
    console.warn('[Google Agenda] callback:', err.message);
    res.redirect(`${back}/agenda?google=erro&motivo=${encodeURIComponent(String(err.message).slice(0, 140))}`);
  }
});

// Voucher (link do QR): público e só leitura. Mostra o voucher e se vale, sem dados do cliente.
// Abrir o link nunca dá baixa: prévia do WhatsApp e o cliente conferindo queimariam o voucher.
const crmVoucherService = require('./crmVoucherService');
const sendVoucherError = (res, err) => {
  const status = err instanceof crmVoucherService.VoucherError ? err.status : 500;
  res.status(status).json({ success: false, error: status === 500 ? 'Erro ao processar o voucher.' : err.message });
  if (status === 500) console.error('[Vouchers]', err);
};
router.get('/vouchers/public/:code', rateLimitLookup, async (req, res) => {
  try {
    const data = await crmVoucherService.getPublicVoucher(req.params.code);
    if (!data) return res.status(404).json({ success: false, error: 'Voucher não encontrado.' });
    data.qrDataUrl = await crmVoucherService.qrDataUrl(data.code);
    res.json({ success: true, data });
  } catch (err) {
    sendVoucherError(res, err);
  }
});

// Guardião de Autenticação e Autorização (apenas membros autorizados da equipe)
router.use(requireCrmAuth);

// Middleware Global de Auditoria (registra todas as alterações: quem, o quê, quando, IP e dispositivo)
router.use((req, res, next) => {
  const method = String(req.method || '').toUpperCase();
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const isLoginOrAccess = req.path === '/my-permissions';
  if (!isMutation && !isLoginOrAccess) return next();

  res.on('finish', () => {
    if (res.statusCode >= 500) return;
    const rawBody = req.body && typeof req.body === 'object' ? { ...req.body } : {};
    for (const k of Object.keys(rawBody)) {
      if (/pass|senha|token|secret/i.test(k)) rawBody[k] = '***';
    }
    const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 180);
    recordAuditLog({
      actor: req.crmUser || {},
      action: isLoginOrAccess ? 'crm_access' : `${method} ${req.path}`,
      targetId: req.params?.id || rawBody.id || rawBody.customer_id || null,
      targetName: rawBody.name || rawBody.title || rawBody.email || req.path,
      details: {
        statusCode: res.statusCode,
        ip,
        userAgent,
        payload: isMutation ? rawBody : undefined,
      },
    });
  });
  next();
});

// CRM 2.0 (Plano Diretor) — só responde com CRM2_ENABLED=1.
if (crm2Mod?.createCrm2Router) {
  router.use('/v2', crm2Mod.createCrm2Router(getCrm2Db));
}

// Vouchers: gerar e cancelar (padrão: admin, gestor, operações/staff e comercial/vendedor — ajustável em Equipe);
// dar baixa ("Marcar como usado"): qualquer pessoa logada da equipe.
router.get('/vouchers', async (req, res) => {
  try {
    const { status, customerId, search, limit } = req.query;
    res.json({ success: true, data: await crmVoucherService.listVouchers({ status, customerId, search, limit }) });
  } catch (err) {
    sendVoucherError(res, err);
  }
});

router.post('/vouchers', requirePermission('canCreateVouchers'), async (req, res) => {
  try {
    const data = await crmVoucherService.createVoucher(req.body || {}, req.crmUser);
    data.qrDataUrl = await crmVoucherService.qrDataUrl(data.code);
    res.status(201).json({ success: true, data });
  } catch (err) {
    sendVoucherError(res, err);
  }
});

// Modelos de voucher (mesma permissão de gerar). Antes de /vouchers/:code para "templates" não virar código.
router.get('/vouchers/templates', requirePermission('canCreateVouchers'), async (req, res) => {
  try {
    res.json({ success: true, data: await crmVoucherService.listTemplates() });
  } catch (err) {
    sendVoucherError(res, err);
  }
});

router.post('/vouchers/templates', requirePermission('canCreateVouchers'), async (req, res) => {
  try {
    res.status(201).json({ success: true, data: await crmVoucherService.createTemplate(req.body || {}, req.crmUser) });
  } catch (err) {
    sendVoucherError(res, err);
  }
});

router.put('/vouchers/templates/:id', requirePermission('canCreateVouchers'), async (req, res) => {
  try {
    res.json({ success: true, data: await crmVoucherService.updateTemplate(req.params.id, req.body || {}) });
  } catch (err) {
    sendVoucherError(res, err);
  }
});

router.delete('/vouchers/templates/:id', requirePermission('canCreateVouchers'), async (req, res) => {
  try {
    res.json({ success: true, data: await crmVoucherService.deleteTemplate(req.params.id) });
  } catch (err) {
    sendVoucherError(res, err);
  }
});

router.get('/vouchers/:code', async (req, res) => {
  try {
    const data = await crmVoucherService.getVoucher(req.params.code);
    if (!data) return res.status(404).json({ success: false, error: 'Voucher não encontrado.' });
    data.qrDataUrl = await crmVoucherService.qrDataUrl(data.code);
    res.json({ success: true, data });
  } catch (err) {
    sendVoucherError(res, err);
  }
});

router.post('/vouchers/:code/redeem', async (req, res) => {
  try {
    const data = await crmVoucherService.redeemVoucher(req.params.code, { orderRef: req.body?.orderRef }, req.crmUser);
    res.json({ success: true, data });
  } catch (err) {
    sendVoucherError(res, err);
  }
});

router.post('/vouchers/:code/cancel', requirePermission('canCreateVouchers'), async (req, res) => {
  try {
    const data = await crmVoucherService.cancelVoucher(req.params.code, { reason: req.body?.reason }, req.crmUser);
    res.json({ success: true, data });
  } catch (err) {
    sendVoucherError(res, err);
  }
});

// Estoque próprio do CRM (bipper/código de barras + baixa por venda). Não usa o estoque do Omie.
router.use('/stock', require('./crmStockRoutes'));

// Permissões efetivas em tempo real do usuário autenticado (cargo + exceções individuais)
router.get('/my-permissions', (req, res) => {
  res.json({ success: true, data: req.crmPermissions || {} });
});

// Padrões de acesso por cargo (Apenas Administrador)
const CONFIGURABLE_ROLES = ['vendedor', 'administrativo', 'financeiro', 'tecnico', 'staff', 'operacoes'];

router.get('/role-permissions', requireSubscriptionRole(['admin']), async (req, res) => {
  try {
    const dbMap = new Map();
    if (crmPool) {
      const r = await crmPool.query('SELECT role, permissions FROM crm_role_permissions');
      for (const row of r.rows) dbMap.set(row.role, row.permissions || {});
    }
    const data = {};
    for (const roleKey of CONFIGURABLE_ROLES) {
      data[roleKey] = getSubscriptionPermissions(roleKey, {}, dbMap.get(roleKey) || null);
    }
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/role-permissions/:role', requireSubscriptionRole(['admin']), async (req, res) => {
  try {
    const roleKey = String(req.params.role || '').toLowerCase();
    if (!CONFIGURABLE_ROLES.includes(roleKey)) {
      return res.status(400).json({ success: false, error: 'Cargo inválido.' });
    }
    const rawPerms = req.body?.permissions || {};
    const cleanPerms = {};
    for (const k of CONFIGURABLE_PERMISSION_KEYS) {
      if (typeof rawPerms[k] === 'boolean') cleanPerms[k] = rawPerms[k];
    }
    if (crmPool) {
      await crmPool.query(
        `INSERT INTO crm_role_permissions (role, permissions, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (role) DO UPDATE SET permissions = EXCLUDED.permissions, updated_at = NOW()`,
        [roleKey, JSON.stringify(cleanPerms)]
      );
    }
    res.json({ success: true, data: getSubscriptionPermissions(roleKey, {}, cleanPerms) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// CONSULTA CADASTRAL UNIFICADA (OMIE -> PLOOMES -> BRASILAPI)
// -------------------------------------------------------------
router.get('/lookup', rateLimitLookup, async (req, res) => {
  try {
    const { doc } = req.query;
    if (!doc) {
      return res.status(400).json({ success: false, error: 'Documento (CPF ou CNPJ) não informado.' });
    }
    const result = await lookupCustomerByDoc(doc);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// FUNIS
// -------------------------------------------------------------

router.get('/funnels', async (req, res) => {
  try {
    const funnels = await crmService.listFunnels();
    res.json({ success: true, data: funnels });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/funnels', async (req, res) => {
  try {
    const { name, description, color, funnel_type, populate_from_base } = req.body;
    const funnel = await crmService.createFunnel({ name, description, color, funnel_type, populate_from_base });
    res.status(201).json({ success: true, data: funnel });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/funnels/:id', async (req, res) => {
  try {
    const { name, description, color } = req.body;
    const updated = await crmService.updateFunnel(req.params.id, { name, description, color });
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/funnels/:id', async (req, res) => {
  try {
    const result = await crmService.deleteFunnel(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// ETAPAS (Colunas do Kanban)
// -------------------------------------------------------------

router.post('/funnels/:id/stages', async (req, res) => {
  try {
    const { title, color, is_won, is_lost } = req.body;
    const stage = await crmService.createStage(req.params.id, { title, color, is_won, is_lost });
    res.status(201).json({ success: true, data: stage });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/stages/:id', async (req, res) => {
  try {
    const { title, color, is_won, is_lost } = req.body;
    const updated = await crmService.updateStage(req.params.id, { title, color, is_won, is_lost });
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/stages/:id', async (req, res) => {
  try {
    const result = await crmService.deleteStage(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/stages/reorder', async (req, res) => {
  try {
    const { funnelId, stageIds } = req.body;
    const result = await crmService.reorderStages(funnelId, stageIds);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// LEADS (Cards do Kanban)
// -------------------------------------------------------------

router.get('/leads', async (req, res) => {
  try {
    const { funnelId, stageId, search, ra } = req.query;
    const leads = await crmService.listLeads({ funnelId, stageId, search, ra });
    res.json({ success: true, data: leads });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/leads', async (req, res) => {
  try {
    const lead = await crmService.createLead(req.body);
    res.status(201).json({ success: true, data: lead });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/leads/:id', async (req, res) => {
  try {
    const updated = await crmService.updateLead(req.params.id, req.body);
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Importar planilha (linhas já lidas no navegador) como cards do funil
router.post('/funnels/:id/import', async (req, res) => {
  try {
    const data = await crmService.importLeadsToFunnel(req.params.id, req.body?.rows, {
      user: req.crmUser?.name || req.crmUser?.email || '',
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Mover ou duplicar o card para outro funil
router.post('/leads/:id/transfer', async (req, res) => {
  try {
    const { targetFunnelId, targetStageId, mode } = req.body || {};
    const data = await crmService.transferLead(req.params.id, {
      targetFunnelId, targetStageId, mode, user: req.crmUser?.name || req.crmUser?.email || '',
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/leads/:id/transitions', async (req, res) => {
  try {
    if (!crmPool) return res.json({ success: true, data: [] });
    const { rows } = await crmPool.query(
      'SELECT * FROM crm_stage_transitions WHERE lead_id = $1 ORDER BY id ASC',
      [req.params.id]
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Mover etapa com 1 clique ou arrastando (Drag and drop)
router.put('/leads/:id/stage', async (req, res) => {
  try {
    const {
      stageId,
      order,
      reason,
      orderId,
      orderMode,
      orderRef,
      orderAmount,
      orderSupplier,
      orderProduct,
      customerId,
      needsInstallation,
    } = req.body;
    if (!stageId) return res.status(400).json({ error: 'stageId é obrigatório.' });
    let prev = null;
    let targetStage = null;
    if (crmPool) {
      try {
        prev = (await crmPool.query('SELECT * FROM crm_leads WHERE id = $1', [req.params.id])).rows[0] || null;
        targetStage = (await crmPool.query('SELECT * FROM crm_stages WHERE id = $1', [stageId])).rows[0] || null;
      } catch (_) {}
    }
    const userId = String(req.crmUser?.id || req.crmUser?.email || '');
    const actorName = req.crmUser?.name || req.crmUser?.email || 'Comercial';

    if (prev && String(prev.funnel_id).startsWith('crm2-') && process.env.CRM2_ENABLED === '1') {
      await require('./v2/taskEngine').moveOpportunity(crmPool, req.params.id, { stage_id: stageId, reason, order_id: orderId }, userId);
      const moved = await crmService.moveLeadStage(req.params.id, stageId, order);
      return res.json({ success: true, data: moved });
    }

    // Regras do Plano Diretor para funis ativos (Perda c/ motivo, Ganha c/ pedido válido, Follow-up 48h pós-orçamento)
    const funnelId = String(prev?.funnel_id || targetStage?.funnel_id || '');
    const isCommercialFunnel = ['fun_comercial_dist', 'fun_comercial_rep', 'crm2-comercial'].includes(funnelId);

    if (targetStage?.is_lost && isCommercialFunnel && !String(reason || prev?.lost_reason || '').trim()) {
      return res.status(400).json({ success: false, error: 'Venda perdida exige motivo obrigatório.' });
    }

    let resolvedCustomerId = customerId || prev?.customer_id || null;
    let linkedOrderId = orderId || prev?.source_order_id || null;

    if (targetStage?.is_won && isCommercialFunnel && crmPool) {
      // Se o card do Kanban ainda não estava vinculado a um cliente da Base Central, tenta localizar por CNPJ/telefone ou cria cadastro único
      if (!resolvedCustomerId && prev) {
        const cleanDoc = String(prev.cnpj || prev.cpf || '').replace(/\D/g, '');
        const cleanPhone = String(prev.phone || prev.customer_phone || '').replace(/\D/g, '').slice(-8);
        if (cleanDoc.length >= 11) {
          const byDoc = await crmPool.query(
            `SELECT id FROM crm_customers
             WHERE REGEXP_REPLACE(COALESCE(cnpj,''), '\\D', '', 'g') = $1
                OR REGEXP_REPLACE(COALESCE(cpf,''), '\\D', '', 'g') = $1
             LIMIT 1`,
            [cleanDoc]
          );
          if (byDoc.rows[0]) resolvedCustomerId = byDoc.rows[0].id;
        }
        if (!resolvedCustomerId && cleanPhone.length === 8) {
          const byPhone = await crmPool.query(
            `SELECT id FROM crm_customers
             WHERE RIGHT(REGEXP_REPLACE(COALESCE(phone,''), '\\D', '', 'g'), 8) = $1
             LIMIT 1`,
            [cleanPhone]
          );
          if (byPhone.rows[0]) resolvedCustomerId = byPhone.rows[0].id;
        }
        if (!resolvedCustomerId && (prev.name || prev.customer_name || prev.company)) {
          const newCust = await crmService.createCustomer({
            name: prev.company || prev.name || prev.customer_name || 'Cliente Funil Comercial',
            fantasy_name: prev.name || prev.customer_name || null,
            cnpj: cleanDoc.length > 11 ? cleanDoc : null,
            cpf: cleanDoc.length === 11 ? cleanDoc : null,
            phone: prev.phone || prev.customer_phone || '',
            city: prev.ra_df || 'Brasília',
            state: 'DF',
            relationship_type: 'comprador',
            commercial_origin: funnelId === 'fun_comercial_rep' ? 'representacao' : 'distribuicao',
          });
          resolvedCustomerId = newCust?.id || null;
        }
        if (resolvedCustomerId) {
          await crmPool.query('UPDATE crm_leads SET customer_id = $2 WHERE id = $1', [req.params.id, resolvedCustomerId]).catch(() => {});
        }
      }

      let hasValidOrder = false;
      if (linkedOrderId) {
        const chk = await crmPool.query("SELECT id FROM crm_orders WHERE id = $1 AND status IN ('valido','confirmado','devolvido_parcial')", [linkedOrderId]);
        if (chk.rows[0]) hasValidOrder = true;
      }

      // Modo 1: Vincular pedido Omie/existente pelo Nº do pedido (nunca confunde Nº 102 com R$ 102,00!)
      if (!hasValidOrder && orderRef && (orderMode === 'existing' || !Number(orderAmount))) {
        const chkRef = await crmPool.query(
          "SELECT id FROM crm_orders WHERE external_id = $1 AND status IN ('valido','confirmado','devolvido_parcial') LIMIT 1",
          [String(orderRef).trim()]
        );
        if (chkRef.rows[0]) {
          linkedOrderId = chkRef.rows[0].id;
          hasValidOrder = true;
        }
      }

      // Modo 2: Registrar novo pedido com valor líquido explícito em R$
      if (!hasValidOrder && Number(orderAmount) > 0 && resolvedCustomerId) {
        const supplierLabel = orderSupplier || prev?.supplier || (prev?.sale_mode === 'representacao' ? 'EAATA' : null) || (funnelId === 'fun_comercial_rep' ? 'EAATA' : 'Athena');
        const createdOrd = await crmOmieSyncService.createManualOrder({
          customer_id: resolvedCustomerId,
          origin: supplierLabel === 'Athena' ? 'distribuicao' : 'representacao',
          supplier: supplierLabel,
          external_id: orderRef ? String(orderRef).trim() : null,
          net_amount: Number(orderAmount),
          product_name: orderProduct || prev?.product_desired || prev?.name || 'Venda Funil Comercial',
          needs_installation: Boolean(needsInstallation),
          notes: orderRef ? `Pedido #${orderRef} fechado via Funil Comercial` : 'Fechado via Funil Comercial',
          actor: req.crmUser || {},
        });
        linkedOrderId = createdOrd?.id || null;
        hasValidOrder = Boolean(linkedOrderId);
      }

      // Fallback: se o cliente já possui pedido válido recente e o usuário não informou novo valor nem nº inexistente
      if (!hasValidOrder && resolvedCustomerId && !orderRef && !orderAmount) {
        const chkCust = await crmPool.query(
          "SELECT id FROM crm_orders WHERE customer_id = $1 AND status IN ('valido','confirmado','devolvido_parcial') ORDER BY order_date DESC LIMIT 1",
          [resolvedCustomerId]
        );
        if (chkCust.rows[0]) {
          linkedOrderId = chkCust.rows[0].id;
          hasValidOrder = true;
        }
      }

      if (!hasValidOrder) {
        const missingRefMsg = orderRef && !Number(orderAmount)
          ? `Pedido nº "${orderRef}" ainda não foi encontrado sincronizado no CRM. Sincronize o Omie ou marque "Registrar Novo Pedido" informando o valor (R$).`
          : 'Venda ganha no Funil Comercial exige pedido válido vinculado (vincule o cliente e informe o nº ou valor do pedido).';
        return res.status(400).json({
          success: false,
          error: missingRefMsg,
        });
      }

      if (Boolean(needsInstallation) && linkedOrderId) {
        await crmOperationsService.ensureOrderInstallationTicket(linkedOrderId, {
          equipmentSummary: orderProduct || prev?.name || '',
          actorName,
        }).catch(() => {});
      }
    }

    const moved = await crmService.moveLeadStage(req.params.id, stageId, order);

    if (crmPool) {
      if (reason || linkedOrderId || targetStage?.is_won || targetStage?.is_lost) {
        await crmPool.query(
          `UPDATE crm_leads
           SET lost_reason = CASE WHEN $2::boolean THEN COALESCE($3, lost_reason) ELSE lost_reason END,
               source_order_id = COALESCE($4, source_order_id),
               closed_at = CASE WHEN $2::boolean OR $5::boolean THEN NOW() ELSE closed_at END
           WHERE id = $1`,
          [req.params.id, Boolean(targetStage?.is_lost), reason || null, linkedOrderId, Boolean(targetStage?.is_won)]
        ).catch(() => {});
      }
      // Card que veio de um handoff/necessidade: a oportunidade acompanha (conversão comercial e demanda futura)
      if (!prev || prev.stage_id !== stageId) {
        await crmOperationsService.syncOpportunityFromLead(req.params.id, {
          won: Boolean(targetStage?.is_won), lost: Boolean(targetStage?.is_lost), reason: reason || null,
        }).catch((e) => console.warn('[CRM] oportunidade não sincronizada:', e.message));
      }

      if (!prev || prev.stage_id !== stageId) {
        await crmPool.query(
          `INSERT INTO crm_stage_transitions (lead_id, funnel_id, from_stage_id, to_stage_id, user_id, reason)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [req.params.id, funnelId || null, prev?.stage_id || null, stageId, userId || actorName, reason || null]
        ).catch(() => {});
      }

      // Venda Fechada no Vendas: abre (ou liga) o acompanhamento no Pós-vendas e marca a volta na Reconecta
      if (isCommercialFunnel && resolvedCustomerId && (!prev || prev.stage_id !== stageId)) {
        await require('./crmPlanoDiretorBoards').syncPlanoDiretorBoards({ customerId: resolvedCustomerId })
          .catch((e) => console.warn('[CRM] pós-venda/Reconecta não sincronizados:', e.message));
      }

      // Follow-up automático 48h ao mover para etapa de Orçamento / Proposta
      if (targetStage && /or[cç]amento|proposta/i.test(targetStage.title || '')) {
        const due48h = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
        const dedup48 = `followup_48h:${req.params.id}:${stageId}`;
        const fTaskId = `tsk_f48_${Date.now().toString(36)}`;
        await crmPool.query(
          `INSERT INTO crm_tasks (
             id, customer_id, task_type, task_category, campaign, channel,
             template_id, title, due_date, assigned_to, assigned_name, priority, status, dedup_key
           ) VALUES ($1,$2,'comercial_followup_48h','comercial','Follow-up 48h Pós-Orçamento','whatsapp','tpl_comercial_followup_48h',$3,$4,$5,$6,'P1','pendente',$7)
           ON CONFLICT (dedup_key) DO NOTHING`,
          [
            fTaskId,
            moved?.customer_id || prev?.customer_id || null,
            `Follow-up 48h pós-orçamento — ${moved?.name || prev?.name || 'Lead'}`,
            due48h,
            String(req.crmUser?.email || 'admathenas2026@gmail.com').toLowerCase(),
            actorName,
            dedup48,
          ]
        ).catch(() => {});
      }
    }

    res.json({ success: true, data: moved });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/leads/:id', async (req, res) => {
  try {
    const result = await crmService.deleteLead(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// RADAR DE OFICINAS DF
// -------------------------------------------------------------

router.get('/workshops', async (req, res) => {
  try {
    const { ra, search, status, page, limit, all } = req.query;
    const result = await crmService.listWorkshops({ ra, search, status, page, limit, all });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/workshops/stats', async (req, res) => {
  try {
    const stats = await crmService.getWorkshopStats();
    res.json({ success: true, ...stats });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/workshops/:id/status', async (req, res) => {
  try {
    const { status, observacoes } = req.body;
    const updated = await crmService.updateWorkshopStatus(req.params.id, { status, observacoes });
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// GESTÃO DE EQUIPE, FUNCIONÁRIOS E CONTAS (SUPABASE + SITE ADMIN)
// -------------------------------------------------------------

// Listar funcionários e membros da equipe comercial
router.get('/team', async (req, res) => {
  try {
    let rows = [];
    try {
      const result = await db.query(`
        SELECT id, name, email, role, phone, 
               COALESCE(is_locked, false) as "isLocked",
               created_at as "createdAt"
        FROM users
        WHERE role IN ('admin', 'vendedor', 'staff', 'operacoes', 'edicao') OR role != 'cliente'
        ORDER BY created_at DESC
      `);
      rows = result.rows || [];
    } catch (dbErr) {
      console.warn('[CRM Team] Falha ao consultar PG, lendo JSON local:', dbErr.message);
      if (fs.existsSync(DB_JSON_PATH)) {
        const raw = fs.readFileSync(DB_JSON_PATH, 'utf8');
        const jsonDb = JSON.parse(raw);
        rows = (jsonDb.users || [])
          .filter(u => u.role !== 'cliente')
          .map(({ passwordHash, password_hash, ...u }) => ({
            id: u.id,
            name: u.name,
            email: u.email,
            role: u.role,
            phone: u.phone || '',
            isLocked: Boolean(u.isLocked || u.is_locked),
            createdAt: u.createdAt || u.created_at || new Date().toISOString()
          }));
      }
    }
    // Anexar overrides individuais de permissão por usuário
    if (crmPool && rows.length > 0) {
      try {
        const permRes = await crmPool.query('SELECT user_id, permissions FROM crm_user_permissions');
        const permMap = new Map(permRes.rows.map((r) => [r.user_id, r.permissions || {}]));
        rows = rows.map((u) => ({ ...u, permissions: permMap.get(u.id) || {} }));
      } catch (_) {}
    }
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Cadastrar novo funcionário (visível imediatamente no CRM e no Painel Admin do Site)
router.post('/team', async (req, res) => {
  try {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Apenas administradores podem cadastrar novos funcionários.' });
    }

    const { name, email, password, role } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ success: false, error: 'Nome, E-mail Corporativo e Senha Inicial são obrigatórios.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Formato de e-mail corporativo inválido.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ success: false, error: 'A senha inicial deve possuir no mínimo 6 caracteres.' });
    }

    const cleanRole = ['admin', 'vendedor', 'comercial', 'administrativo', 'financeiro', 'tecnico', 'staff', 'operacoes'].includes(role) ? role : 'vendedor';
    const cleanName = name.trim();
    const userId = `user_${Date.now()}`;
    const passwordHash = bcrypt.hashSync(password, 10);

    // Salva no banco de dados principal (Supabase / PostgreSQL)
    try {
      const existing = await db.query('SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1', [cleanEmail]);
      if (existing.rows.length > 0) {
        return res.status(400).json({ success: false, error: 'Este e-mail corporativo já está cadastrado no sistema.' });
      }

      await db.query(`
        INSERT INTO users (id, name, email, password_hash, role, is_locked, created_at)
        VALUES ($1, $2, $3, $4, $5, false, NOW())
      `, [userId, cleanName, cleanEmail, passwordHash, cleanRole]);
    } catch (pgErr) {
      console.warn('[CRM Team] Aviso ao gravar usuário no PostgreSQL:', pgErr.message);
      if (pgErr.code === '23505') {
        return res.status(400).json({ success: false, error: 'Este e-mail corporativo já está cadastrado no sistema.' });
      }
    }

    // Sincroniza cópia local de fallback
    syncJsonDbUser({
      id: userId,
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      role: cleanRole,
      isLocked: false,
      createdAt: new Date().toISOString()
    });

    res.status(201).json({
      success: true,
      data: {
        id: userId,
        name: cleanName,
        email: cleanEmail,
        role: cleanRole,
        isLocked: false,
        createdAt: new Date().toISOString()
      },
      message: `Funcionário ${cleanName} cadastrado com sucesso! A conta já está disponível no painel admin e no CRM.`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Editar dados de funcionário existente
router.put('/team/:id', async (req, res) => {
  try {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Apenas administradores podem editar dados de funcionários.' });
    }

    const { name, role, phone, permissions } = req.body;
    const targetId = req.params.id;

    const updates = [];
    const values = [];
    let pIdx = 1;

    if (name) {
      updates.push(`name = $${pIdx++}`);
      values.push(name.trim());
    }
    if (role && ['admin', 'vendedor', 'comercial', 'administrativo', 'financeiro', 'tecnico', 'staff', 'operacoes'].includes(role)) {
      updates.push(`role = $${pIdx++}`);
      values.push(role);
    }
    if (phone !== undefined) {
      updates.push(`phone = $${pIdx++}`);
      values.push(phone ? phone.trim() : null);
    }

    if (updates.length > 0) {
      values.push(targetId);
      try {
        await db.query(`UPDATE users SET ${updates.join(', ')} WHERE id = $${pIdx}`, values);
      } catch (e) {
        console.warn('[CRM Team] Aviso ao atualizar funcionário no PG:', e.message);
      }
      syncJsonDbUser({ id: targetId, name, role, phone });
    }

    if (permissions && typeof permissions === 'object' && crmPool) {
      const cleanPerms = {};
      for (const k of CONFIGURABLE_PERMISSION_KEYS) {
        if (typeof permissions[k] === 'boolean') cleanPerms[k] = permissions[k];
      }
      await crmPool.query(
        `INSERT INTO crm_user_permissions (user_id, permissions, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (user_id) DO UPDATE SET permissions = EXCLUDED.permissions, updated_at = NOW()`,
        [targetId, JSON.stringify(cleanPerms)]
      );
    }

    res.json({ success: true, message: 'Dados do funcionário atualizados com sucesso.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Bloquear ou desbloquear acesso de funcionário
router.post('/team/:id/toggle-lock', async (req, res) => {
  try {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Apenas administradores podem bloquear ou desbloquear acessos.' });
    }

    const targetId = req.params.id;
    if (targetId === req.user.id) {
      return res.status(400).json({ success: false, error: 'Você não pode bloquear sua própria conta de administrador.' });
    }

    let isLocked = false;
    try {
      const cur = await db.query('SELECT is_locked FROM users WHERE id = $1', [targetId]);
      if (cur.rows.length === 0) return res.status(404).json({ success: false, error: 'Funcionário não encontrado.' });
      isLocked = !Boolean(cur.rows[0].is_locked);
      await db.query('UPDATE users SET is_locked = $1, failed_login_attempts = 0 WHERE id = $2', [isLocked, targetId]);
    } catch (e) {
      console.warn('[CRM Team] Erro no PG ao alternar bloqueio:', e.message);
    }

    syncJsonDbUser({ id: targetId, isLocked });

    res.json({ 
      success: true, 
      isLocked, 
      message: isLocked ? 'Acesso do funcionário bloqueado com sucesso.' : 'Acesso do funcionário desbloqueado com sucesso.' 
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Redefinir senha de funcionário (pelo Admin)
router.post('/team/:id/reset-password', async (req, res) => {
  try {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Apenas administradores podem redefinir senhas de funcionários.' });
    }

    const targetId = req.params.id;
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'A nova senha deve possuir no mínimo 6 caracteres.' });
    }

    const newHash = bcrypt.hashSync(newPassword, 10);
    try {
      await db.query('UPDATE users SET password_hash = $1, must_change_password = false WHERE id = $2', [newHash, targetId]);
    } catch (e) {
      console.warn('[CRM Team] Erro ao redefinir senha no PG:', e.message);
    }

    syncJsonDbUser({ id: targetId, passwordHash: newHash });

    res.json({ success: true, message: 'Senha do funcionário redefinida com sucesso!' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Remover funcionário
router.delete('/team/:id', async (req, res) => {
  try {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Apenas administradores podem remover funcionários.' });
    }

    const targetId = req.params.id;
    if (targetId === req.user.id) {
      return res.status(400).json({ success: false, error: 'Você não pode excluir sua própria conta de administrador.' });
    }

    try {
      await db.query('DELETE FROM users WHERE id = $1', [targetId]);
    } catch (e) {
      console.warn('[CRM Team] Erro ao remover do PG:', e.message);
    }

    syncJsonDbUser({ id: targetId }, 'delete');

    res.json({ success: true, message: 'Funcionário removido com sucesso.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// CONFIGURAÇÕES DA CONTA (PERFIL PRÓPRIO E TROCA DE SENHA)
// -------------------------------------------------------------

router.get('/account/me', async (req, res) => {
  try {
    const userId = req.user?.id;
    let user = null;
    try {
      const resDb = await db.query('SELECT id, name, email, role, phone, COALESCE(is_locked, false) as "isLocked", created_at as "createdAt" FROM users WHERE id = $1', [userId]);
      if (resDb.rows.length > 0) user = resDb.rows[0];
    } catch (e) {}

    if (!user) {
      user = {
        id: userId,
        name: req.user?.name || 'Membro da Equipe',
        email: req.user?.email || '',
        role: req.user?.role || 'staff',
        isLocked: false,
        createdAt: new Date().toISOString()
      };
    }

    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/account/me', async (req, res) => {
  try {
    const userId = req.user?.id;
    const { name, currentPassword, newPassword } = req.body;

    let existing = null;
    try {
      const q = await db.query('SELECT id, name, email, password_hash, role FROM users WHERE id = $1', [userId]);
      if (q.rows.length > 0) existing = q.rows[0];
    } catch (e) {}

    let updatedHash = null;
    if (newPassword) {
      if (newPassword.length < 6) {
        return res.status(400).json({ success: false, error: 'A nova senha deve ter no mínimo 6 caracteres.' });
      }
      if (!currentPassword) {
        return res.status(400).json({ success: false, error: 'A senha atual é obrigatória para definir uma nova senha.' });
      }

      const validPass = existing?.password_hash && bcrypt.compareSync(currentPassword, existing.password_hash);
      if (!validPass) {
        return res.status(400).json({ success: false, error: 'Sua senha atual está incorreta.' });
      }

      updatedHash = bcrypt.hashSync(newPassword, 10);
    }

    const updatedName = name ? name.trim() : (existing?.name || req.user?.name);

    try {
      if (updatedHash) {
        await db.query('UPDATE users SET name = $1, password_hash = $2, updated_at = NOW() WHERE id = $3', [updatedName, updatedHash, userId]);
      } else {
        await db.query('UPDATE users SET name = $1, updated_at = NOW() WHERE id = $2', [updatedName, userId]);
      }
    } catch (e) {
      console.warn('[CRM Account] Aviso ao atualizar perfil no PG:', e.message);
    }

    syncJsonDbUser({ id: userId, name: updatedName, ...(updatedHash ? { passwordHash: updatedHash } : {}) });

    res.json({
      success: true,
      message: 'Dados da sua conta atualizados com sucesso!',
      user: {
        id: userId,
        name: updatedName,
        email: existing?.email || req.user?.email,
        role: existing?.role || req.user?.role
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// ROTAS DE EQUIPAMENTOS (OMIE ERP + DIMENSÕES + PREÇOS)
// -------------------------------------------------------------

router.get('/equipments', async (req, res) => {
  try {
    const { search, page, limit } = req.query;
    const result = await crmService.listEquipments({ search, page, limit });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/equipments/sync-status', (req, res) => {
  res.json({ success: true, status: crmService.getEquipmentSyncStatus() });
});

router.post('/equipments/sync', async (req, res) => {
  try {
    const result = await crmService.triggerOmieEquipmentBatchSync();
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/equipments/:id', async (req, res) => {
  try {
    const eq = await crmService.getEquipmentById(req.params.id);
    res.json({ success: true, data: eq });
  } catch (err) {
    res.status(404).json({ success: false, error: err.message });
  }
});

router.put('/equipments/:id', async (req, res) => {
  try {
    const updated = await crmService.updateEquipment(req.params.id, req.body);
    res.json({ success: true, data: updated, message: 'Valores e dimensões salvos com sucesso!' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/equipments/:id/sales', async (req, res) => {
  try {
    const sales = await crmService.getEquipmentSalesHistory(req.params.id);
    res.json({ success: true, data: sales });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// ROTAS DE CLIENTES DO CRM (KANBAN + LISTA + FICHA + HISTÓRICO)
// -------------------------------------------------------------

router.get('/customers', async (req, res) => {
  try {
    const {
      search, category, stage, inactivityStatus, sortBy, page, limit, equipmentFilters,
      abcClass, commercialOrigin, priorityBand, relationshipType, recencyBand, frequencyType, acquisitionOrigin, needType
    } = req.query;
    const result = await crmService.listCustomers({
      search, category, stage, inactivityStatus, sortBy, page, limit, equipmentFilters,
      abcClass, commercialOrigin, priorityBand, relationshipType, recencyBand, frequencyType, acquisitionOrigin, needType
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Ranking de clientes por valor comprado (período opcional). Precisa vir antes de /customers/:id.
router.get('/customers/ranking', async (req, res) => {
  try {
    const { from, to, limit, order, supplier } = req.query;
    const data = await crmIntelligenceService.getCustomerRanking({ from, to, limit, order, supplier });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/customers/:id/orders', async (req, res) => {
  try {
    const summary = await crmIntelligenceService.getCustomerOrdersSummary(req.params.id);
    res.json({ success: true, data: summary });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/customers/:id/preferences', async (req, res) => {
  try {
    const { contact_preference, relationship_type } = req.body || {};
    const validPref = ['permitido', 'restrito', 'nao_contatar'];
    const validRel = ['prospect', 'comprador', 'parceiro'];
    const prefVal = validPref.includes(contact_preference) ? contact_preference : null;
    const relVal = validRel.includes(relationship_type) ? relationship_type : null;
    const { rows } = await crmPool.query(
      `UPDATE crm_customers
       SET contact_preference = COALESCE($2, contact_preference),
           relationship_type = COALESCE($3, relationship_type),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, contact_preference, relationship_type`,
      [req.params.id, prefVal, relVal]
    );
    if (!rows[0]) return res.status(404).json({ success: false, error: 'Cliente não encontrado.' });
    res.json({ success: true, data: rows[0] });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/intelligence/recalculate', async (req, res) => {
  try {
    const summary = await crmIntelligenceService.recalculateAllCustomerMetrics();
    res.json({ success: true, data: summary });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/intelligence/duplicates', async (req, res) => {
  try {
    const rows = await crmIntelligenceService.findPotentialDuplicateCustomers();
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/customers', async (req, res) => {
  try {
    const customer = await crmService.createCustomer(req.body);
    res.status(201).json({ success: true, data: customer, message: 'Cliente cadastrado com sucesso!' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/customers/:id', async (req, res) => {
  try {
    const customer = await crmService.getCustomerById(req.params.id);
    res.json({ success: true, data: customer });
  } catch (err) {
    res.status(404).json({ success: false, error: err.message });
  }
});

router.put('/customers/:id', async (req, res) => {
  try {
    const updated = await crmService.updateCustomer(req.params.id, req.body);
    res.json({ success: true, data: updated, message: 'Ficha do cliente atualizada com sucesso!' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.patch('/customers/:id/inactivity', async (req, res) => {
  try {
    const updated = await crmService.updateCustomerInactivity(req.params.id, req.body);
    const msg = req.body.is_inactive 
      ? 'Cliente marcado como inativo com sucesso!' 
      : 'Cliente reativado com sucesso!';
    res.json({ success: true, data: updated, message: msg });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/customers/:id/branches', async (req, res) => {
  try {
    const branch = await crmService.addCustomerBranch(req.params.id, req.body);
    res.status(201).json({ success: true, data: branch, message: 'Endereço/Filial adicionado com sucesso!' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/customers/branches/:branchId', async (req, res) => {
  try {
    const result = await crmService.deleteCustomerBranch(req.params.branchId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/customers/:id/history', async (req, res) => {
  try {
    const entry = await crmService.addCustomerHistory(req.params.id, req.body);
    res.status(201).json({ success: true, data: entry });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Opções e modelos dinâmicos de equipamentos para a Ficha do Cliente
router.get('/customer-equipment-options', async (req, res) => {
  try {
    const options = await crmService.listCustomerEquipmentOptions();
    res.json({ success: true, data: options });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/customer-equipment-options', async (req, res) => {
  try {
    const { category, model } = req.body;
    const option = await crmService.saveCustomerEquipmentOption({ category, model });
    res.status(201).json({ success: true, data: option });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// ROTAS DE AGENDA (VISITAS + GOOGLE CALENDAR)
// -------------------------------------------------------------

router.get('/appointments', async (req, res) => {
  try {
    const { start, end, type } = req.query;
    const appointments = await crmService.listAppointments({ start, end, type });
    res.json({ success: true, data: appointments });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/appointments', async (req, res) => {
  try {
    const apt = await crmService.createAppointment({ ...req.body, created_by: req.crmUser?.id || req.crmUser?.email || null });
    if (apt?.id) googleCalendar.scheduleAppointmentSync(apt.id);
    res.status(201).json({ success: true, data: apt, message: 'Compromisso agendado com sucesso!' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/appointments/:id', async (req, res) => {
  try {
    const updated = await crmService.updateAppointment(req.params.id, req.body);
    googleCalendar.scheduleAppointmentSync(req.params.id);
    res.json({ success: true, data: updated, message: 'Agendamento atualizado!' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/appointments/:id', async (req, res) => {
  try {
    const result = await crmService.deleteAppointment(req.params.id);
    googleCalendar.scheduleAppointmentSync(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Agenda Google feita pelo servidor (ver googleCalendarService.js)
const gcalUser = (req) => String(req.crmUser?.id || req.crmUser?.email || '');
const gcalErr = (res, err) => res.status(err.status || 500).json({ success: false, error: err.message });

router.get('/google/auth-url', (req, res) => {
  try {
    res.json({ success: true, authUrl: googleCalendar.buildAuthUrl({ id: gcalUser(req), email: req.crmUser?.email }) });
  } catch (err) { gcalErr(res, err); }
});

router.get('/google/status', async (req, res) => {
  try { res.json({ success: true, data: await googleCalendar.status(gcalUser(req)) }); } catch (err) { gcalErr(res, err); }
});

router.put('/google/settings', async (req, res) => {
  try { res.json({ success: true, data: await googleCalendar.setScope(gcalUser(req), req.body?.scope) }); } catch (err) { gcalErr(res, err); }
});

router.delete('/google', async (req, res) => {
  try { res.json({ success: true, data: await googleCalendar.disconnect(gcalUser(req)) }); } catch (err) { gcalErr(res, err); }
});

// Sincronização de verdade (antes era simulada): rodada completa da conta de quem pediu
router.post('/appointments/sync-google', async (req, res) => {
  try {
    const r = await googleCalendar.syncUser(gcalUser(req));
    res.json({ success: true, data: r, message: `Agenda Google atualizada (${r.synced} alterações).` });
  } catch (err) { gcalErr(res, err); }
});

// Visita criada fora da tela da Agenda (assinatura, automação): pede a atualização no Google
router.post('/appointments/:id/google-sync', (req, res) => {
  googleCalendar.scheduleAppointmentSync(req.params.id);
  res.json({ success: true });
});

// ==========================================
// AGÊNCIA DE AGENTES IA (CRM + KOMMO + OMIE + IG)
// ==========================================

// ==========================================
// AGÊNCIA DE AGENTES IA (ADMIN OU LIBERAÇÃO INDIVIDUAL)
// ==========================================
router.use(['/agents', '/agent-runs'], requirePermission('canAccessAI'));

router.get('/agents', async (req, res) => {
  try {
    const agents = await agentAgencyService.listAgents();
    res.json({ success: true, data: agents, defaultModelChain: DEFAULT_MODEL_CHAIN });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/agents', async (req, res) => {
  try {
    const agent = await agentAgencyService.createAgent(req.body || {});
    res.status(201).json({ success: true, data: agent });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/agents/:id', async (req, res) => {
  try {
    const agent = await agentAgencyService.updateAgent(req.params.id, req.body || {});
    if (!agent) return res.status(404).json({ success: false, error: 'Agente não encontrado.' });
    res.json({ success: true, data: agent });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/agents/:id', async (req, res) => {
  try {
    const deleted = await agentAgencyService.deleteAgent(req.params.id);
    res.json({ success: deleted });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/agent-runs', async (req, res) => {
  try {
    const [runs, total] = await Promise.all([
      agentAgencyService.listAgentRuns(req.query.agentId || null, req.query.limit || 40),
      agentAgencyService.countAgentRuns(req.query.agentId || null),
    ]);
    res.json({ success: true, data: runs, total });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/agents/kommo_analyzer/report', async (req, res) => {
  try {
    const report = await agentAgencyService.getKommoConsolidatedReport();
    res.json({ success: true, data: report });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Posts em que o Respondedor de comentários responde ou não (ligar/desligar no painel)
router.get('/agents/:id/posts', async (req, res) => {
  try {
    res.json({ success: true, data: await agentAgencyService.listCommentAgentPosts(req.params.id, { limit: req.query.limit, after: req.query.after }) });
  } catch (err) { res.status(400).json({ success: false, error: err.message }); }
});
router.put('/agents/:id/posts/:postId', async (req, res) => {
  const role = String(req.crmUser?.role || '').toLowerCase();
  if (!['admin', 'gestor'].includes(role)) return res.status(403).json({ success: false, error: 'Só admin ou gestão liga/desliga a IA nos posts.' });
  try {
    const data = await agentAgencyService.setCommentAgentPost(req.params.id, req.params.postId, Boolean(req.body?.enabled));
    recordAuditLog({ actor: { id: req.crmUser?.id, name: req.crmUser?.name, role: req.crmUser?.role }, action: data.enabled ? 'ig_post_ai_on' : 'ig_post_ai_off', targetId: data.post_id });
    res.json({ success: true, data });
  } catch (err) { res.status(400).json({ success: false, error: err.message }); }
});

router.get('/agents/:id/runs', async (req, res) => {
  try {
    const runs = await agentAgencyService.listAgentRuns(req.params.id, req.query.limit || 40);
    res.json({ success: true, data: runs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/agents/:id/run', async (req, res) => {
  try {
    const result = await agentAgencyService.runAgent(req.params.id, {
      ...(req.body || {}),
      triggerType: req.body?.triggerType || 'manual',
    });
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Módulo de Assinaturas e Gestão de Manutenção
router.use('/subscriptions', subscriptionRoutes);

// =========================================================================
// ATHENA CRM 2.0 — FASE 4 (CENTRAL DE TAREFAS, RÉGUA, RECONECTA, 19 ROTEIROS, HANDOFF)
// =========================================================================
router.get('/dashboard/overview', async (req, res) => {
  try {
    const role = String(req.crmUser?.role || '').toLowerCase();
    const isAdmin = role === 'admin' || role === 'gestor';
    const { from, to, modality, supplier, owner } = req.query || {};
    const data = await crmOperationsService.getDashboardOverview({
      isAdmin,
      userEmail: req.crmUser?.email || '',
      filters: { from, to, modality, supplier, owner },
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Painel comercial da página inicial: inteligência, alertas, minha rotina e funil do mês
router.get('/dashboard/commercial', async (req, res) => {
  try {
    const role = String(req.crmUser?.role || '').toLowerCase();
    const isAdmin = role === 'admin' || role === 'gestor';
    const data = await require('./crmCommercialPanelService').getCommercialPanel({
      isAdmin,
      userEmail: req.crmUser?.email || '',
      userId: req.crmUser?.id || '',
      owner: req.query?.owner || '',
      ym: req.query?.month || '',
      funnel: String(req.query?.funnel || 'comercial').slice(0, 64),
      from: String(req.query?.from || '').slice(0, 10),
      to: String(req.query?.to || '').slice(0, 10),
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/tasks/summary', async (req, res) => {
  try {
    const role = String(req.crmUser?.role || '').toLowerCase();
    const email = String(req.crmUser?.email || '').toLowerCase();
    const name = String(req.crmUser?.name || '').toLowerCase();
    const isAdmin = role === 'admin' || role === 'gestor' || email.includes('henrique') || name.includes('henrique');
    const assignedTo = isAdmin ? (req.query.assignedTo || '') : (req.crmUser?.email || '');
    const includeOpenAssistencia = !isAdmin && role === 'tecnico';
    const data = await crmOperationsService.getTaskSummary({ assignedTo, includeOpenAssistencia });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── Tarefas da equipe (visão da gestora) ──
function isTaskManager(req) {
  const role = String(req.crmUser?.role || '').toLowerCase();
  const email = String(req.crmUser?.email || '').toLowerCase();
  const name = String(req.crmUser?.name || '').toLowerCase();
  return role === 'admin' || role === 'gestor' || email.includes('henrique') || name.includes('henrique');
}

router.get('/tasks/team-overview', async (req, res) => {
  try {
    if (!isTaskManager(req)) return res.status(403).json({ success: false, error: 'Só a gestão vê as tarefas da equipe.' });
    let team = [];
    try {
      const r = await db.query(`SELECT name, email, role FROM users WHERE role IS NOT NULL AND role <> 'cliente' AND COALESCE(is_locked, false) = false`);
      team = (r.rows || []).filter((u) => !/^teste\./i.test(String(u.email || '')));
    } catch (_) {}
    const data = await require('./crmTeamTasksService').getTeamTaskOverview(team);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/tasks/team-overview/nudge', async (req, res) => {
  try {
    if (!isTaskManager(req)) return res.status(403).json({ success: false, error: 'Só a gestão pode cobrar a equipe.' });
    const data = await require('./crmTeamTasksService').nudgePerson({
      email: req.body?.email,
      note: req.body?.note,
      actorName: req.crmUser?.name || 'Gestão',
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, error: err.message });
  }
});

router.get('/tasks', async (req, res) => {
  try {
    const role = String(req.crmUser?.role || '').toLowerCase();
    const email = String(req.crmUser?.email || '').toLowerCase();
    const name = String(req.crmUser?.name || '').toLowerCase();
    const isAdmin = role === 'admin' || role === 'gestor' || email.includes('henrique') || name.includes('henrique');
    const { status, priority, category, limit, due, search, campaign } = req.query;
    const assignedTo = isAdmin ? (req.query.assignedTo || '') : (req.crmUser?.email || '');
    const includeOpenAssistencia = !isAdmin && role === 'tecnico';
    const data = await crmOperationsService.listTasks({ status, priority, category, assignedTo, includeOpenAssistencia, limit, due, search, campaign, viewerName: req.crmUser?.name || '' });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/tasks', async (req, res) => {
  try {
    const role = String(req.crmUser?.role || '').toLowerCase();
    const userEmail = String(req.crmUser?.email || '').toLowerCase();
    const userName = String(req.crmUser?.name || '').toLowerCase();
    const isManager = role === 'admin' || role === 'gestor' || userEmail.includes('henrique') || userName.includes('henrique');
    const targetEmail = String(req.body?.assigned_to || '').trim().toLowerCase();
    if (!isManager && targetEmail && targetEmail !== userEmail) {
      return res.status(403).json({ success: false, error: 'Apenas administradores ou gestores podem delegar tarefas para outros colaboradores.' });
    }
    const createdBy = req.crmUser?.name || req.crmUser?.email || 'Gestor';
    const data = await crmOperationsService.createTask({
      ...(req.body || {}),
      assigned_to: isManager ? (req.body?.assigned_to || userEmail) : userEmail,
      created_by: createdBy,
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/funnels/:id/archive', async (req, res) => {
  try {
    await crmPool.query('UPDATE crm_funnels SET is_archived = true, archived_at = NOW() WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/funnels/:id/restore', async (req, res) => {
  try {
    const mode = String(req.body?.mode || 'keep'); // 'keep' | 'reset_stage' | 'clone_clean'
    const funnelId = req.params.id;
    const fRes = await crmPool.query('SELECT * FROM crm_funnels WHERE id = $1', [funnelId]);
    if (fRes.rows.length === 0) return res.status(404).json({ success: false, error: 'Funil não encontrado.' });
    const funnel = fRes.rows[0];
    const stRes = await crmPool.query('SELECT * FROM crm_stages WHERE funnel_id = $1 ORDER BY "order" ASC', [funnelId]);
    const stages = stRes.rows;

    if (mode === 'clone_clean') {
      // Nunca apaga os dados originais: cria uma cópia limpa ativa e mantém o original arquivado!
      const newFunnelId = `fun_${Date.now().toString(36)}`;
      const newSlug = `${funnel.slug || 'funil'}-${Date.now().toString(36).slice(-4)}`;
      await crmPool.query(
        `INSERT INTO crm_funnels (id, name, slug, description, color, funnel_type, is_archived)
         VALUES ($1,$2,$3,$4,$5,$6,false)`,
        [newFunnelId, `${funnel.name} (Novo)`, newSlug, funnel.description, funnel.color, funnel.funnel_type || 'custom']
      );
      for (const st of stages) {
        const newStId = `stg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        await crmPool.query(
          `INSERT INTO crm_stages (id, funnel_id, title, color, "order", is_won, is_lost)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [newStId, newFunnelId, st.title, st.color, st.order, st.is_won, st.is_lost]
        );
      }
      return res.json({ success: true, mode, newFunnelId });
    }

    await crmPool.query('UPDATE crm_funnels SET is_archived = false, archived_at = NULL WHERE id = $1', [funnelId]);
    if (mode === 'reset_stage' && stages.length > 0) {
      await crmPool.query('UPDATE crm_leads SET stage_id = $1, updated_at = NOW() WHERE funnel_id = $2', [stages[0].id, funnelId]);
    }
    res.json({ success: true, mode, funnelId });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/audit-logs', async (req, res) => {
  try {
    const role = String(req.crmUser?.role || '').toLowerCase();
    if (role !== 'admin') return res.status(403).json({ success: false, error: 'Apenas administradores podem consultar o histórico de auditoria.' });
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const result = await crmPool.query('SELECT * FROM crm_audit_logs ORDER BY created_at DESC LIMIT $1', [limit]);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/analytics/product-demand', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const brand = String(req.query.brand || 'all').trim().toLowerCase();
    const sort = String(req.query.sort || 'most').toLowerCase(); // 'most' | 'least'
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));

    // 1. Produtos do catálogo + marca
    const pParams = [];
    let pWhere = "WHERE p.status <> 'deleted'";
    if (brand && brand !== 'all') {
      pParams.push(`%${brand}%`);
      pWhere += ` AND LOWER(COALESCE(b.name, '')) LIKE $${pParams.length}`;
    }
    if (search) {
      pParams.push(`%${search}%`);
      pWhere += ` AND (LOWER(p.name) LIKE $${pParams.length} OR LOWER(COALESCE(p.sku, '')) LIKE $${pParams.length})`;
    }

    const [prodRes, searchLogsRes, kommoRes] = await Promise.all([
      db.query(
        `SELECT p.id, p.sku, p.name, p.price, b.name AS brand_name
         FROM products p
         LEFT JOIN brands b ON b.id = p.brand_id
         ${pWhere}
         LIMIT 500`,
        pParams
      ),
      db.query(
        `SELECT LOWER(TRIM(search_term)) AS term, COUNT(*)::int AS hits
         FROM catalog_search_logs
         WHERE search_term IS NOT NULL AND TRIM(search_term) <> ''
         GROUP BY 1`
      ).catch(() => ({ rows: [] })),
      crmPool
        ? crmPool.query(
            `SELECT analysis->'products_negotiated' AS prods
             FROM crm_kommo_analyzed_talks
             WHERE analysis->'products_negotiated' IS NOT NULL`
          ).catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
    ]);

    const searchTerms = searchLogsRes.rows || [];
    const kommoTexts = [];
    for (const r of (kommoRes.rows || [])) {
      if (Array.isArray(r.prods)) {
        for (const item of r.prods) {
          const txt = typeof item === 'string' ? item : (item?.name || item?.product || '');
          if (txt) kommoTexts.push(String(txt).toLowerCase());
        }
      }
    }

    const scored = (prodRes.rows || []).map((p) => {
      const nameLow = String(p.name || '').toLowerCase();
      const skuLow = String(p.sku || '').toLowerCase();
      let siteHits = 0;
      for (const st of searchTerms) {
        if (st.term.length >= 3 && (nameLow.includes(st.term) || (skuLow && skuLow.includes(st.term)))) {
          siteHits += st.hits;
        }
      }
      let wppHits = 0;
      for (const kt of kommoTexts) {
        if ((skuLow && skuLow.length >= 4 && kt.includes(skuLow)) || (kt.length >= 5 && nameLow.includes(kt))) {
          wppHits++;
        }
      }
      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        brand_name: p.brand_name || '—',
        price: Number(p.price || 0),
        siteHits,
        wppHits,
        totalDemand: siteHits + wppHits,
      };
    });

    scored.sort((a, b) =>
      sort === 'least'
        ? a.totalDemand - b.totalDemand || a.name.localeCompare(b.name)
        : b.totalDemand - a.totalDemand || a.name.localeCompare(b.name)
    );

    res.json({ success: true, data: scored.slice(0, limit), totalEvaluated: scored.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/analytics/top-searches', async (req, res) => {
  try {
    const brand = String(req.query.brand || 'all').toLowerCase();
    const limit = Math.min(30, Math.max(1, Number(req.query.limit) || 10));
    let where = "WHERE search_term IS NOT NULL AND TRIM(search_term) <> ''";
    if (brand === 'sigma') {
      where += " AND (LOWER(search_term) LIKE '%sigma%' OR LOWER(search_term) LIKE '%sgt%' OR LOWER(search_term) LIKE '%politriz%' OR LOWER(search_term) LIKE '%lixadeira%' OR LOWER(search_term) LIKE '%torquimetro%' OR LOWER(search_term) LIKE '%chave%')";
    }
    const result = await db.query(
      `SELECT LOWER(TRIM(search_term)) AS term, COUNT(*)::int AS hits
       FROM catalog_search_logs
       ${where}
       GROUP BY 1
       ORDER BY hits DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/catalog/products', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const limit = Math.min(60, Math.max(1, Number(req.query.limit) || 30));
    const page = Math.max(1, Number(req.query.page) || 1);
    const offset = (page - 1) * limit;
    const brand = String(req.query.brand || '').trim();
    const params = [];
    let where = "WHERE p.status <> 'deleted'";
    if (brand) {
      params.push(brand);
      where += ` AND p.brand_id = $${params.length}`;
    }
    if (search) {
      params.push(`%${search}%`);
      where += ` AND (p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length} OR COALESCE(b.name,'') ILIKE $${params.length} OR COALESCE(p.ean,'') ILIKE $${params.length})`;
    }
    params.push(limit, offset);
    const [rowsRes, cntRes, brandsRes] = await Promise.all([
      db.query(
        `SELECT p.id, p.sku, p.name, p.price, p.estoque_quantidade, p.status, p.is_price_visible, p.image, p.ean,
                p.variants, p.brand_id, b.name AS brand_name
         FROM products p
         LEFT JOIN brands b ON b.id = p.brand_id
         ${where}
         ORDER BY p.name ASC
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
      ),
      db.query(
        `SELECT COUNT(*) AS total FROM products p LEFT JOIN brands b ON b.id = p.brand_id ${where}`,
        params.slice(0, params.length - 2)
      ),
      db.query(
        `SELECT b.id, b.name, COUNT(*)::int AS total
         FROM products p JOIN brands b ON b.id = p.brand_id
         WHERE p.status <> 'deleted'
         GROUP BY b.id, b.name ORDER BY total DESC`
      ).catch(() => ({ rows: [] })),
    ]);

    // Códigos de barras bipados no estoque do CRM (crm_stock_barcodes), além do EAN do catálogo.
    const ids = rowsRes.rows.map((r) => r.id);
    const stockByProduct = new Map();
    if (ids.length) {
      const st = await db.query(
        `SELECT s.product_id, s.quantity,
                COALESCE((SELECT json_agg(bc.code ORDER BY bc.created_at) FROM crm_stock_barcodes bc WHERE bc.item_id = s.id), '[]'::json) AS barcodes
         FROM crm_stock_items s
         WHERE s.active AND s.product_id = ANY($1)`,
        [ids]
      ).catch(() => ({ rows: [] }));
      for (const r of st.rows) {
        const cur = stockByProduct.get(r.product_id) || { quantity: 0, barcodes: [] };
        cur.quantity += Number(r.quantity || 0);
        cur.barcodes.push(...(Array.isArray(r.barcodes) ? r.barcodes : []));
        stockByProduct.set(r.product_id, cur);
      }
    }

    const { priceTablesFor } = await loadPriceTables(db);
    const data = rowsRes.rows.map(({ variants, ...p }) => {
      const st = stockByProduct.get(p.id);
      const barcodes = [...new Set([p.ean, ...(st?.barcodes || [])].map((c) => String(c || '').trim()).filter(Boolean))];
      return {
        ...p,
        barcodes,
        crm_stock: st ? st.quantity : null,
        price_tables: priceTablesFor({ ...p, variants }),
      };
    });
    res.json({ success: true, data, total: Number(cntRes.rows[0]?.total || 0), page, limit, brands: brandsRes.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Descrição curta, fotos e especificações do produto, como estão no site (aberto ao clicar no nome no catálogo).
const stripMarkdown = (t) => String(t || '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/\*\*|__|`/g, '')
  .replace(/^#+\s*/gm, '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/[ \t]+/g, ' ')
  .trim();

// Valores do produto ligado a um item do estoque (leitor do CRM): preço do catálogo e tabelas por marca.
// Liga pelo product_id do item; sem ele, só por código idêntico (sku/omie_code). Nunca por nome.
router.get('/catalog/stock-item/:itemId/prices', async (req, res) => {
  try {
    const { rows: [item] } = await db.query(
      'SELECT id, product_id, sku, omie_code FROM crm_stock_items WHERE id = $1',
      [req.params.itemId]
    );
    if (!item) return res.status(404).json({ success: false, error: 'Item do estoque não encontrado' });
    const cols = `p.id, p.sku, p.name, p.price, p.status, p.is_price_visible, p.variants, p.brand_id, b.name AS brand_name`;
    let product = null;
    let ligacao = null;
    if (item.product_id) {
      const r = await db.query(`SELECT ${cols} FROM products p LEFT JOIN brands b ON b.id = p.brand_id WHERE p.id = $1 AND p.status <> 'deleted'`, [item.product_id]);
      product = r.rows[0] || null;
      if (product) ligacao = 'produto ligado';
    }
    if (!product) {
      const codes = [item.sku, item.omie_code].map((c) => String(c || '').trim()).filter(Boolean);
      if (codes.length) {
        const r = await db.query(
          `SELECT ${cols} FROM products p LEFT JOIN brands b ON b.id = p.brand_id
           WHERE p.status <> 'deleted' AND (p.sku = ANY($1) OR p.omie_code = ANY($1))
           ORDER BY (p.status = 'published') DESC LIMIT 2`,
          [codes]
        );
        // dois produtos diferentes com o mesmo código: não escolhe
        if (r.rows.length === 1) { product = r.rows[0]; ligacao = 'código igual'; }
      }
    }
    if (!product) return res.json({ success: true, data: null });
    const { priceTablesFor } = await loadPriceTables(db);
    const { variants, ...p } = product;
    res.json({ success: true, data: { ...p, ligacao, price_tables: priceTablesFor({ ...p, variants }) } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/catalog/products/:id/details', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, name, slug, status, image, images, description, specs FROM products WHERE id = $1 AND status <> 'deleted'`,
      [req.params.id]
    );
    const p = rows[0];
    if (!p) return res.status(404).json({ success: false, error: 'Produto não encontrado' });
    const paragraphs = stripMarkdown(p.description).split(/\n\s*\n/).map((s) => s.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
    let resumo = paragraphs.slice(0, 2).join('\n\n');
    if (resumo.length > 700) resumo = `${resumo.slice(0, 700).replace(/\s+\S*$/, '')}…`;
    const images = [...new Set([p.image, ...(Array.isArray(p.images) ? p.images : [])].filter((u) => typeof u === 'string' && u))];
    const specs = (Array.isArray(p.specs) ? p.specs : []).map(stripMarkdown).filter(Boolean).slice(0, 12);
    res.json({
      success: true,
      data: {
        id: p.id,
        name: p.name,
        resumo,
        images,
        specs,
        url: p.status === 'published' && p.slug ? `https://www.athenaconsultoria.com.br/produto/${p.slug}` : null,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/orders', async (req, res) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    const page = Math.max(1, Number(req.query.page) || 1);
    const offset = (page - 1) * limit;
    const [rowsRes, cntRes] = await Promise.all([
      crmPool.query(
        `SELECT o.id, o.external_id, o.origin, o.supplier, o.order_date, o.status, o.net_amount, o.commission_amount,
                c.name AS customer_name, c.abc_class
         FROM crm_orders o
         JOIN crm_customers c ON c.id = o.customer_id
         ORDER BY o.order_date DESC, o.created_at DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset]
      ),
      crmPool.query('SELECT COUNT(*) AS total FROM crm_orders'),
    ]);
    res.json({ success: true, data: rowsRes.rows, total: Number(cntRes.rows[0]?.total || 0), page, limit });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Linha do tempo da ficha: compras, cards de todos os funis, tarefas e anotações
router.get('/customers/:id/timeline', async (req, res) => {
  try {
    const data = await require('./crmCustomerTimeline').getCustomerTimeline(req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/customers/:id/talks', async (req, res) => {
  try {
    const result = await crmPool.query(
      `SELECT talk_id, lead_id, analysis, operator_note, detected_origin, detected_origin_detail, analyzed_at
       FROM crm_kommo_analyzed_talks
       WHERE customer_id = $1
       ORDER BY analyzed_at DESC
       LIMIT 20`,
      [req.params.id]
    );
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/orders/sync-omie', async (req, res) => {
  try {
    const data = await crmOmieSyncService.syncIncrementalOmieOrders(req.body?.sinceDate ? { sinceDate: String(req.body.sinceDate).slice(0, 10) } : {});
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/orders/manual', async (req, res) => {
  try {
    const data = await crmOmieSyncService.createManualOrder({
      ...(req.body || {}),
      actor: req.crmUser || {},
    });
    res.status(201).json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Busca no Omie os produtos das compras que estão sem itens (as da planilha de pós-venda). Roda sozinho a cada
// sincronização (40 por vez); este atalho deixa o gestor puxar um lote maior na hora.
router.post('/orders/backfill-items', async (req, res) => {
  try {
    const role = String(req.crmUser?.role || '').toLowerCase();
    if (role !== 'admin' && role !== 'gestor') return res.status(403).json({ success: false, error: 'Apenas gestores podem rodar a busca em lote.' });
    const data = await crmOmieSyncService.backfillOrderItemsFromOmie({ limit: Number(req.body?.limit) || 100 });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/orders/:id/link-omie', async (req, res) => {
  try {
    const data = await crmOperationsService.linkOrderToOmieByNumber(req.params.id, req.body?.omieRef);
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.patch('/orders/:id/lifecycle', async (req, res) => {
  try {
    const actor = req.crmUser?.name || req.crmUser?.email || 'Equipe CRM';
    const data = await crmOperationsService.updateOrderLifecycle(req.params.id, req.body || {}, actor);
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/customers/:id/issues', async (req, res) => {
  try {
    const data = await crmOperationsService.listCustomerOpenIssues(req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/issues/:id/resolve', async (req, res) => {
  try {
    const actor = req.crmUser?.name || req.crmUser?.email || 'Equipe CRM';
    const data = await crmOperationsService.resolveCustomerIssue(req.params.id, req.body || {}, actor);
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/orders/:id/items', async (req, res) => {
  try {
    const data = await crmOperationsService.addManualOrderItem(req.params.id, req.body || {});
    recordAuditLog({ actor: { name: req.crmUser?.name || req.crmUser?.email || 'Equipe CRM' }, action: 'order_item_added',
      targetId: req.params.id, targetName: String(req.body?.product_name || '').slice(0, 120) });
    res.status(201).json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/orders/:id/items/:itemId', async (req, res) => {
  try {
    const data = await crmOperationsService.removeOrderItem(req.params.id, req.params.itemId);
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/orders/:id/items', async (req, res) => {
  try {
    const data = await crmOperationsService.getOrFetchOrderItemsFromOmie(req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/tasks/:id/reschedule', async (req, res) => {
  try {
    const actor = req.crmUser?.name || req.crmUser?.email || 'Equipe CRM';
    const data = await crmOperationsService.rescheduleTask(req.params.id, req.body || {}, actor);
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/tasks/:id/history', async (req, res) => {
  try {
    const data = await crmOperationsService.getTaskHistory(req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.patch('/tasks/:id', async (req, res) => {
  try {
    const role = String(req.crmUser?.role || '').toLowerCase();
    const userEmail = String(req.crmUser?.email || '').toLowerCase();
    const userName = String(req.crmUser?.name || '').toLowerCase();
    const isManager = role === 'admin' || role === 'gestor' || userEmail.includes('henrique') || userName.includes('henrique');
    const actor = req.crmUser?.name || req.crmUser?.email || 'Equipe CRM';
    const body = { ...(req.body || {}) };
    if (!isManager && body.assigned_to !== undefined) {
      // Técnico não-gestor só pode assumir visita livre (lock atômico contra race condition)
      body.assigned_to = userEmail;
      body.assigned_name = req.crmUser?.name || userEmail;
      body.claimOnly = true;
    }
    const data = await crmOperationsService.updateTask(req.params.id, body, actor);
    if (body.assigned_to && !body.claimOnly) {
      await require('./crmNotificationService').notifyTransfer(data, actor, userEmail).catch(() => {});
    }
    res.json({ success: true, data });
  } catch (err) {
    res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

router.post('/tasks/generate-regua', async (req, res) => {
  try {
    const data = await crmOperationsService.generateReguaTasks();
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/tasks/generate-reconecta', async (req, res) => {
  try {
    const data = await crmOperationsService.generateReconectaTasks();
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/scripts', async (req, res) => {
  try {
    const data = await crmOperationsService.listTemplates({ category: req.query.category });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/scripts/:id', async (req, res) => {
  try {
    const role = String(req.crmUser?.role || '').toLowerCase();
    if (role !== 'admin' && role !== 'gestor') {
      return res.status(403).json({ success: false, error: 'Apenas Admin/Gestora pode editar roteiros oficiais.' });
    }
    const updated = await crmOperationsService.updateTemplateVersion(req.params.id, req.body || {}, req.crmUser || {});
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/handoffs', async (req, res) => {
  try {
    const data = await crmOperationsService.listOpportunities({
      funnelSlug: req.query.funnelSlug,
      status: req.query.status,
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Fila de Chamados por Setor (ex.: Assistência e Montagem — Henrique / Pool futuro)
router.get('/sector-tickets', async (req, res) => {
  try {
    const data = await crmOperationsService.listSectorTickets({
      sector: req.query.sector || 'assistencia_montagem',
      status: req.query.status || 'open',
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.patch('/sector-tickets/:id/assign', async (req, res) => {
  try {
    const role = String(req.crmUser?.role || '').toLowerCase();
    const userEmail = String(req.crmUser?.email || '').toLowerCase();
    const userName = String(req.crmUser?.name || '').toLowerCase();
    const isSectorLead = role === 'admin' || role === 'gestor' || userEmail.includes('henrique') || userName.includes('henrique');
    const actor = req.crmUser?.name || req.crmUser?.email || 'Henrique';
    const body = { ...(req.body || {}) };
    if (!isSectorLead && body.assigned_to !== undefined) {
      body.assigned_to = userEmail;
      body.assigned_name = req.crmUser?.name || userEmail;
      body.claimOnly = true;
    }
    const data = await crmOperationsService.assignSectorTicket(req.params.id, body, actor);
    res.json({ success: true, data });
  } catch (err) {
    res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

router.post('/sector-tickets/:id/complete', async (req, res) => {
  try {
    const actor = req.crmUser?.name || req.crmUser?.email || 'Henrique';
    const data = await crmOperationsService.completeSectorTicket(req.params.id, req.body || {}, actor);
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ── Leitor de WhatsApp (Baileys, só leitura) — só admin ──
const isAdminOnly = (req) => String(req.crmUser?.role || '').toLowerCase() === 'admin';
router.get('/whatsapp-reader/status', async (req, res) => {
  if (!isAdminOnly(req)) return res.status(403).json({ success: false, error: 'Só o admin vê a conexão do WhatsApp.' });
  try { res.json({ success: true, data: await whatsappReader.getStatus() }); }
  catch (err) { res.status(500).json({ success: false, error: err.message }); }
});
router.post('/whatsapp-reader/connect', async (req, res) => {
  if (!isAdminOnly(req)) return res.status(403).json({ success: false, error: 'Só o admin conecta o WhatsApp.' });
  try {
    await whatsappReader.start();
    recordAuditLog({ actor: { id: req.crmUser?.id, name: req.crmUser?.name, email: req.crmUser?.email, role: req.crmUser?.role }, action: 'whatsapp_reader_connect' });
    res.json({ success: true, data: await whatsappReader.getStatus() });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});
// Leitura das conversas guardadas pelo leitor (só admin; cada leitura fica no log de auditoria)
const waReadActor = (req) => ({ id: req.crmUser?.id, name: req.crmUser?.name, email: req.crmUser?.email, role: req.crmUser?.role });
router.get('/whatsapp-reader/conversations', async (req, res) => {
  if (!isAdminOnly(req)) return res.status(403).json({ success: false, error: 'Só o admin lê as conversas do WhatsApp.' });
  try {
    const { search, days, limit } = req.query;
    const data = await whatsappReader.listConversations({ search, days, limit });
    recordAuditLog({ actor: waReadActor(req), action: 'whatsapp_reader_list', targetName: String(search || '').slice(0, 80) || 'todas', details: { count: data.length } });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});
router.get('/whatsapp-reader/messages', async (req, res) => {
  if (!isAdminOnly(req)) return res.status(403).json({ success: false, error: 'Só o admin lê as conversas do WhatsApp.' });
  const phone = String(req.query.phone || '').replace(/\D/g, '');
  if (phone.length < 8) return res.status(400).json({ success: false, error: 'Informe o telefone (com DDD).' });
  try {
    const days = Math.min(Math.max(Number(req.query.days) || 60, 1), 365);
    const limit = Math.min(Math.max(Number(req.query.limit) || 250, 1), 1000);
    const data = await whatsappReader.getMessagesForPhone(phone, { days, limit });
    recordAuditLog({ actor: waReadActor(req), action: 'whatsapp_reader_read', targetName: phone, details: { count: data.length, days } });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});
router.post('/whatsapp-reader/disconnect', async (req, res) => {
  if (!isAdminOnly(req)) return res.status(403).json({ success: false, error: 'Só o admin desconecta o WhatsApp.' });
  try {
    const data = await whatsappReader.disconnect();
    recordAuditLog({ actor: { id: req.crmUser?.id, name: req.crmUser?.name, email: req.crmUser?.email, role: req.crmUser?.role }, action: 'whatsapp_reader_disconnect' });
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

// ── Unificar cadastros de clientes repetidos (só admin/gestor) ──
const customerMerge = require('./crmCustomerMergeService');
const canMerge = (req) => ['admin', 'gestor'].includes(String(req.crmUser?.role || '').toLowerCase());
const mergeActor = (req) => ({ id: req.crmUser?.id, name: req.crmUser?.name, email: req.crmUser?.email, role: req.crmUser?.role });
const mergeFail = (res, err) => res.status(err.status || 500).json({ success: false, error: err.message });
router.get('/customer-merge/duplicates', async (req, res) => {
  if (!canMerge(req)) return res.status(403).json({ success: false, error: 'Só admin ou gestão unifica cadastros.' });
  try { res.json({ success: true, data: await customerMerge.findDuplicates({ limit: req.query.limit }) }); }
  catch (err) { mergeFail(res, err); }
});
router.post('/customer-merge/preview', async (req, res) => {
  if (!canMerge(req)) return res.status(403).json({ success: false, error: 'Só admin ou gestão unifica cadastros.' });
  try { res.json({ success: true, data: await customerMerge.previewMerge(req.body?.ids) }); }
  catch (err) { mergeFail(res, err); }
});
router.post('/customer-merge', async (req, res) => {
  if (!canMerge(req)) return res.status(403).json({ success: false, error: 'Só admin ou gestão unifica cadastros.' });
  try {
    const { keepId, mergeIds, fields } = req.body || {};
    const data = await customerMerge.mergeCustomers({ keepId, mergeIds, fields }, mergeActor(req));
    customerMerge.recalcAfterMerge();
    res.json({ success: true, data });
  } catch (err) { mergeFail(res, err); }
});
router.get('/customer-merge/history', async (req, res) => {
  if (!canMerge(req)) return res.status(403).json({ success: false, error: 'Só admin ou gestão vê as unificações.' });
  try { res.json({ success: true, data: await customerMerge.listMerges({ limit: req.query.limit }) }); }
  catch (err) { mergeFail(res, err); }
});
router.post('/customer-merge/:id/undo', async (req, res) => {
  if (!canMerge(req)) return res.status(403).json({ success: false, error: 'Só admin ou gestão desfaz unificações.' });
  try {
    const data = await customerMerge.undoMerge(req.params.id, mergeActor(req));
    customerMerge.recalcAfterMerge();
    recordAuditLog({ actor: mergeActor(req), action: 'customer_merge_undo', targetId: req.params.id });
    res.json({ success: true, data });
  } catch (err) { mergeFail(res, err); }
});

// ── Configurações do CRM (painel; só admin/gestor alteram) ──
const isManagerUser = (u) => {
  const role = String(u?.role || '').toLowerCase();
  return role === 'admin' || role === 'gestor';
};
router.get('/settings', async (req, res) => {
  try {
    res.json({ success: true, data: await require('./crmSettingsService').getSettings() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
router.put('/settings', async (req, res) => {
  try {
    if (!isManagerUser(req.crmUser)) return res.status(403).json({ success: false, error: 'Só admin ou gestor alteram as configurações.' });
    const data = await require('./crmSettingsService').updateSettings(req.body || {}, req.crmUser?.name || req.crmUser?.email);
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});
router.delete('/settings/:key', async (req, res) => {
  try {
    if (!isManagerUser(req.crmUser)) return res.status(403).json({ success: false, error: 'Só admin ou gestor alteram as configurações.' });
    const data = await require('./crmSettingsService').resetSetting(req.params.key, req.crmUser?.name || req.crmUser?.email);
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ── Venda cruzada pelo parque de equipamentos ──
// Sugestões da IA: gerar (botão), aceitar (com edição opcional) e recusar. Só admin/gestor.
router.post('/cross-sell/suggestions/generate', async (req, res) => {
  try {
    if (!isManagerUser(req.crmUser)) return res.status(403).json({ success: false, error: 'Só admin ou gestor pedem sugestões.' });
    const r = await require('./crmCrossSellAiService').generateSuggestions({ actor: req.crmUser?.name || req.crmUser?.email });
    res.json({ success: true, data: { ...r, settings: await require('./crmSettingsService').getSettings() } });
  } catch (err) {
    res.status(500).json({ success: false, error: `Não foi possível gerar sugestões agora: ${err.message}` });
  }
});
router.post('/cross-sell/suggestions/:id/accept', async (req, res) => {
  try {
    if (!isManagerUser(req.crmUser)) return res.status(403).json({ success: false, error: 'Só admin ou gestor decidem sugestões.' });
    const data = await require('./crmCrossSellAiService').acceptSuggestion(req.params.id, req.body?.rule || null, req.crmUser?.name || req.crmUser?.email);
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});
router.delete('/cross-sell/suggestions/:id', async (req, res) => {
  try {
    if (!isManagerUser(req.crmUser)) return res.status(403).json({ success: false, error: 'Só admin ou gestor decidem sugestões.' });
    const data = await require('./crmCrossSellAiService').rejectSuggestion(req.params.id, req.crmUser?.name || req.crmUser?.email);
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});
router.get('/cross-sell', async (req, res) => {
  try {
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 8));
    res.json({ success: true, data: await require('./crmCrossSellService').listCrossSell({ limit }) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
router.get('/customers/:id/relationship', async (req, res) => {
  try {
    res.json({ success: true, data: await require('./crmCrossSellService').getCustomerRelationship(req.params.id) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
router.get('/customers/:id/cross-sell', async (req, res) => {
  try {
    res.json({ success: true, data: await require('./crmCrossSellService').getCrossSellForCustomer(req.params.id) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── Avisos da equipe (sino) ──
router.get('/notifications', async (req, res) => {
  try {
    res.json({ success: true, data: await require('./crmNotificationService').listNotifications(req.crmUser?.email) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
router.post('/notifications/read-all', async (req, res) => {
  try {
    res.json({ success: true, data: { updated: await require('./crmNotificationService').markRead(req.crmUser?.email) } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
router.post('/notifications/:id/read', async (req, res) => {
  try {
    res.json({ success: true, data: { updated: await require('./crmNotificationService').markRead(req.crmUser?.email, req.params.id) } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/handoffs', async (req, res) => {
  try {
    const createdBy = req.crmUser?.name || req.crmUser?.email || 'Nathália';
    const data = await crmOperationsService.createHandoffOpportunity({
      ...(req.body || {}),
      created_by: createdBy,
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

module.exports = router;
