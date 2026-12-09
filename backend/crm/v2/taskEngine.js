'use strict';
/**
 * Motor de tarefas do CRM 2.0 (seções 05, 06, 07 e 08 do Plano Diretor).
 *
 * Princípios:
 * - Idempotente: cada tarefa automática tem dedupe_key (pedido|régua|passo|versão). Reprocessar não duplica.
 * - Pedidos históricos (importados) NÃO disparam a régua retroativa; o resgate deles é feito pelo Reconecta.
 * - Sem data de entrega não se presume entrega: os passos ancorados na entrega esperam a data real,
 *   e uma tarefa interna pede a confirmação.
 * - Cancelamento cancela as tarefas futuras do pedido, preservando o histórico.
 * - Ofertas ficam bloqueadas enquanto houver pendência aberta; recusa de contato bloqueia campanhas e ofertas.
 * - Envio é manual: a tarefa só vira "aguardando_resposta" quando o usuário confirma o envio.
 */
const { addDays, isoDate, dateText, renderTemplate, generateId } = require('./util');
const { refreshMetrics } = require('./metricsService');

const OPEN = ['pendente', 'em_andamento', 'aguardando_resposta', 'reagendada'];
const OPERATIONAL_STEPS = new Set(['24h', '3d', 'instalacao', 'entrega7', 'entrega15']);

// 09:00 em Brasília (UTC-3) = 12:00Z
const dueAt = (dateStr) => `${isoDate(dateStr)}T12:00:00.000Z`;

/** Número de uma configuração; 0 é válido (ex.: capacidade zero), só cai no padrão se não for número. */
const numberOr = (v, fallback) => { const n = Number(v); return Number.isFinite(n) ? n : fallback; };

async function getSetting(db, key, fallback) {
  const { rows } = await db.query('SELECT value FROM crm2.crm2_settings WHERE key = $1', [key]);
  return rows[0] ? rows[0].value : fallback;
}

async function setSetting(db, key, value, userId) {
  await db.query(`
    INSERT INTO crm2.crm2_settings (key, value, updated_by) VALUES ($1, $2, $3)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
  [key, JSON.stringify(value), userId || null]);
}

async function loadRules(db, cadence) {
  const { rows } = await db.query(`
    SELECT * FROM crm2.crm_cadence_rules
     WHERE cadence = $1 AND active
       AND version = (SELECT MAX(version) FROM crm2.crm_cadence_rules WHERE cadence = $1 AND active)
     ORDER BY position`, [cadence]);
  return rows;
}

async function assigneeFor(db, role) {
  const map = await getSetting(db, 'assignees', {});
  return (map && map[role]) || null;
}

async function customerContactState(db, customerId) {
  const { rows } = await db.query(`
    SELECT c.contact_preference, c.is_inactive, c.inactivity_reason,
           EXISTS (SELECT 1 FROM crm2.crm_interactions i WHERE i.customer_id = c.id AND i.is_issue
                   AND COALESCE(i.issue_status,'aberta') <> 'resolvida') AS has_open_issue
      FROM crm_customers c WHERE c.id = $1`, [customerId]);
  return rows[0] || {};
}

async function insertTask(db, t) {
  const id = generateId('task');
  const { rows } = await db.query(`
    INSERT INTO crm2.crm_tasks (id, customer_id, order_id, lead_id, campaign_member_id, type, kind, title, channel,
                           assignee_role, assignee_user_id, due_at, priority, is_offer, template_code,
                           cadence_version, dedupe_key, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
    ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
    RETURNING id`,
  [id, t.customer_id, t.order_id || null, t.lead_id || null, t.campaign_member_id || null, t.type, t.kind || 'contato',
    t.title, t.channel || null, t.assignee_role || null, t.assignee_user_id || null, t.due_at, t.priority ?? 4,
    !!t.is_offer, t.template_code || null, t.cadence_version || null, t.dedupe_key || null, t.created_by || 'sistema']);
  if (rows[0]) {
    await db.query('INSERT INTO crm2.crm_task_events (task_id, user_id, action, payload) VALUES ($1, $2, $3, $4)',
      [rows[0].id, t.created_by || 'sistema', 'criada', JSON.stringify({ dedupe_key: t.dedupe_key || null })]);
  }
  return rows[0]?.id || null;
}

/**
 * Gera (ou completa) a régua de pós-vendas de um pedido. Pode ser chamada quantas vezes quiser.
 * @returns {created:number, skipped:string[]}
 */
async function generateOrderCadence(db, orderId) {
  const { rows: [order] } = await db.query('SELECT * FROM crm2.crm_orders WHERE id = $1', [orderId]);
  if (!order) throw new Error('Pedido não encontrado.');
  const out = { created: 0, skipped: [] };
  if (order.is_historical) { out.skipped.push('pedido histórico: régua não é disparada retroativamente'); return out; }
  if (!['valido', 'devolvido_parcial'].includes(order.status)) { out.skipped.push(`pedido ${order.status}`); return out; }

  const state = await customerContactState(db, order.customer_id);
  if (state.contact_preference === 'nao_contatar') { out.skipped.push('cliente não aceita contato'); return out; }

  const rules = await loadRules(db, 'posvenda');
  for (const r of rules) {
    let anchorDate = null;
    if (r.anchor === 'venda') anchorDate = dateText(order.ordered_at);
    else if (r.anchor === 'entrega') anchorDate = order.delivered_at ? dateText(order.delivered_at) : null;
    else if (r.anchor === 'instalacao') anchorDate = order.needs_installation && order.installed_at ? dateText(order.installed_at) : null;
    if (r.only_if_installation && !order.needs_installation) { out.skipped.push(`${r.step_code}: sem instalação`); continue; }
    if (!anchorDate) { out.skipped.push(`${r.step_code}: aguardando data de ${r.anchor}`); continue; }
    if (r.is_offer && state.contact_preference === 'restrito') { out.skipped.push(`${r.step_code}: contato restrito (sem ofertas)`); continue; }

    const due = addDays(anchorDate, r.offset_days + Math.floor((r.offset_hours || 0) / 24));

    // Consolidação: evita dois contatos de relacionamento iguais do mesmo cliente em menos de 15 dias.
    if (!OPERATIONAL_STEPS.has(r.step_code)) {
      const near = await db.query(`
        SELECT 1 FROM crm2.crm_tasks
         WHERE customer_id = $1 AND type = $2 AND status = ANY($3) AND order_id <> $4
           AND ABS(EXTRACT(EPOCH FROM (due_at - $5::timestamptz))) < 15 * 86400 LIMIT 1`,
      [order.customer_id, `posvenda:${r.step_code}`, OPEN, order.id, dueAt(due)]);
      if (near.rows[0]) { out.skipped.push(`${r.step_code}: consolidado com contato próximo de outro pedido`); continue; }
    }

    const id = await insertTask(db, {
      customer_id: order.customer_id,
      order_id: order.id,
      type: `posvenda:${r.step_code}`,
      kind: 'contato',
      title: r.action,
      channel: r.channel,
      assignee_role: r.role,
      assignee_user_id: await assigneeFor(db, r.role),
      due_at: dueAt(due),
      priority: r.is_offer ? 3 : 2,
      is_offer: r.is_offer,
      template_code: r.template_code,
      cadence_version: r.version,
      dedupe_key: `${order.id}|posvenda|${r.step_code}|v${r.version}`,
    });
    if (id) out.created += 1;
  }

  // Sem data de entrega: tarefa interna de confirmação (não presume entrega).
  if (!order.delivered_at) {
    const id = await insertTask(db, {
      customer_id: order.customer_id,
      order_id: order.id,
      type: 'confirmar_entrega',
      kind: 'interno',
      title: 'Confirmar data de entrega do pedido (necessária para a régua)',
      assignee_role: 'posvenda',
      assignee_user_id: await assigneeFor(db, 'posvenda'),
      due_at: dueAt(addDays(dateText(order.ordered_at), 7)),
      priority: 2,
      dedupe_key: `${order.id}|confirmar_entrega`,
    });
    if (id) out.created += 1;
  } else {
    await db.query(`
      UPDATE crm2.crm_tasks SET status = 'concluida', result = 'entrega informada', completed_at = now(), updated_at = now()
       WHERE dedupe_key = $1 AND status = ANY($2)`, [`${order.id}|confirmar_entrega`, OPEN]);
  }

  // Nova compra torna inútil a "reativação" pendente de pedidos anteriores (não apaga: cancela com motivo).
  await db.query(`
    UPDATE crm2.crm_tasks SET status = 'cancelada', result = 'consolidada: cliente fez nova compra', updated_at = now()
     WHERE customer_id = $1 AND order_id <> $2 AND type = 'posvenda:120d' AND status = ANY($3)`,
  [order.customer_id, order.id, OPEN]);
  // O cliente voltou a comprar: a abordagem da Reconecta em aberto (2.0 ou herdada do CRM antigo) perde o sentido
  // e daria dois contatos ao mesmo tempo com a régua do pedido novo.
  if (out.created > 0) {
    await db.query(`
      UPDATE crm2.crm_tasks SET status = 'cancelada', result = 'consolidada: cliente voltou a comprar', updated_at = now()
       WHERE customer_id = $1 AND order_id IS NULL AND type LIKE 'reconecta%' AND status = ANY($2)`,
    [order.customer_id, OPEN]);
  }
  return out;
}

/** Venda nova (manual ou webhook): registra pedido válido não histórico e gera a régua. */
async function registerOrder(db, o, userId) {
  const id = generateId('ord');
  await db.query(`
    INSERT INTO crm2.crm_orders (id, customer_id, modality, supplier, source, external_id, ordered_at, status, gross_value,
                            discount_value, needs_installation, delivered_at, installed_at, is_historical, notes, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,'valido',$8,$9,$10,$11,$12,false,$13,$14)`,
  [id, o.customer_id, o.modality || 'distribuicao', o.supplier || 'ATHENA', o.source || 'manual', o.external_id || null,
    o.ordered_at || isoDate(new Date()), Number(o.gross_value), Number(o.discount_value || 0), !!o.needs_installation,
    o.delivered_at || null, o.installed_at || null, o.notes || null, userId || null]);
  for (const it of o.items || []) {
    await db.query(`INSERT INTO crm2.crm_order_items (order_id, product_ref, description, brand, model, quantity, unit_value, total_value)
                    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, it.product_ref || null, it.description || null, it.brand || null, it.model || null,
      it.quantity ?? 1, it.unit_value ?? null, it.total_value ?? null]);
  }
  await db.query("UPDATE crm_customers SET bond = 'comprador', updated_at = now() WHERE id = $1", [o.customer_id]);
  const cadence = await generateOrderCadence(db, id);
  await refreshMetrics(db);
  return { id, cadence };
}

/** Cancelamento, devolução, entrega e instalação: atualiza o pedido e reconcilia as tarefas. */
async function updateOrderStatus(db, orderId, patch, userId) {
  const fields = [];
  const params = [];
  for (const k of ['status', 'returned_value', 'delivered_at', 'installed_at', 'needs_installation', 'discount_value']) {
    if (patch[k] !== undefined) { params.push(patch[k]); fields.push(`${k} = $${params.length}`); }
  }
  if (!fields.length) throw new Error('Nada para atualizar.');
  params.push(orderId);
  const { rows: [order] } = await db.query(
    `UPDATE crm2.crm_orders SET ${fields.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING *`, params);
  if (!order) throw new Error('Pedido não encontrado.');

  let cancelled = 0;
  if (['cancelado', 'devolvido'].includes(order.status)) {
    const r = await db.query(`
      UPDATE crm2.crm_tasks SET status = 'cancelada', result = $2, updated_at = now()
       WHERE order_id = $1 AND status = ANY($3) RETURNING id`,
    [orderId, `pedido ${order.status}`, OPEN]);
    cancelled = r.rows.length;
    for (const t of r.rows) {
      await db.query('INSERT INTO crm2.crm_task_events (task_id, user_id, action, payload) VALUES ($1,$2,$3,$4)',
        [t.id, userId || 'sistema', 'cancelada', JSON.stringify({ motivo: `pedido ${order.status}` })]);
    }
  }
  const cadence = await generateOrderCadence(db, orderId);
  await refreshMetrics(db);
  return { order, cancelled, cadence };
}

// ---------------------------------------------------------------------------------------------
// Fila / central de tarefas
// ---------------------------------------------------------------------------------------------

async function listTasks(db, f = {}) {
  const where = [];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const view = f.view || 'abertas';
  if (view === 'hoje') where.push(`t.status = ANY(${p(OPEN)}) AND (t.due_at AT TIME ZONE 'America/Sao_Paulo')::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date`);
  else if (view === 'atrasadas') where.push(`t.status = ANY(${p(OPEN)}) AND t.due_at < date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'`);
  else if (view === 'futuras') where.push(`t.status = ANY(${p(OPEN)}) AND (t.due_at AT TIME ZONE 'America/Sao_Paulo')::date > (now() AT TIME ZONE 'America/Sao_Paulo')::date`);
  else if (view === 'concluidas') where.push("t.status IN ('concluida','cancelada')");
  else where.push(`t.status = ANY(${p(OPEN)})`);
  if (f.assignee_role) where.push(`t.assignee_role = ${p(f.assignee_role)}`);
  if (f.assignee_user_id) where.push(`t.assignee_user_id = ${p(f.assignee_user_id)}`);
  if (f.type) where.push(`t.type LIKE ${p(`${f.type}%`)}`);
  if (f.kind) where.push(`t.kind = ${p(f.kind)}`);
  if (f.customer_id) where.push(`t.customer_id = ${p(f.customer_id)}`);
  if (f.campaign_id) where.push(`m.campaign_id = ${p(f.campaign_id)}`);
  if (f.priority !== undefined && f.priority !== '') where.push(`t.priority = ${p(Number(f.priority))}`);
  if (f.until) where.push(`t.due_at <= ${p(f.until)}`);
  params.push(Math.min(Number(f.limit) || 200, 1000));
  const { rows } = await db.query(`
    SELECT t.*, c.name AS customer_name, c.fantasy_name, c.phone, c.phone2, c.contact_preference,
           s.abc, s.rfv_code, s.days_since_last,
           (t.due_at < (date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo') AND t.status = ANY('{pendente,em_andamento,aguardando_resposta,reagendada}')) AS is_overdue,
           (t.is_offer AND EXISTS (SELECT 1 FROM crm2.crm_interactions i WHERE i.customer_id = t.customer_id AND i.is_issue
                                   AND COALESCE(i.issue_status,'aberta') <> 'resolvida')) AS blocked_by_issue,
           m.campaign_id
      FROM crm2.crm_tasks t
      JOIN crm_customers c ON c.id = t.customer_id
      LEFT JOIN crm2.crm_customer_scores s ON s.customer_id = t.customer_id
      LEFT JOIN crm2.crm_campaign_members m ON m.id = t.campaign_member_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY (t.kind = 'interno' AND t.type = 'pendencia') DESC,
              (t.due_at < now()) DESC, t.priority ASC, t.due_at ASC
     LIMIT $${params.length}`, params);
  return rows;
}

async function taskCounters(db, f = {}) {
  const params = [OPEN];
  let extra = '';
  if (f.assignee_role) { params.push(f.assignee_role); extra += ` AND assignee_role = $${params.length}`; }
  if (f.assignee_user_id) { params.push(f.assignee_user_id); extra += ` AND assignee_user_id = $${params.length}`; }
  const { rows: [r] } = await db.query(`
    SELECT
      COUNT(*) FILTER (WHERE (due_at AT TIME ZONE 'America/Sao_Paulo')::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS hoje,
      COUNT(*) FILTER (WHERE due_at < date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')::int AS atrasadas,
      COUNT(*) FILTER (WHERE (due_at AT TIME ZONE 'America/Sao_Paulo')::date > (now() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS futuras,
      COUNT(*) FILTER (WHERE type = 'pendencia')::int AS pendencias,
      COUNT(*) FILTER (WHERE type LIKE 'reconecta:%')::int AS resgate,
      COUNT(*) FILTER (WHERE type = 'oportunidade')::int AS oportunidades
      FROM crm2.crm_tasks WHERE status = ANY($1) ${extra}`, params);
  return r;
}

async function messageVarsFor(db, task) {
  const { rows: [c] } = await db.query('SELECT name, fantasy_name FROM crm_customers WHERE id = $1', [task.customer_id]);
  let produto = null;
  if (task.order_id) {
    const it = await db.query(`SELECT description FROM crm2.crm_order_items WHERE order_id = $1 ORDER BY total_value DESC NULLS LAST LIMIT 1`, [task.order_id]);
    produto = it.rows[0]?.description || null;
  }
  if (!produto) {
    const it = await db.query(`
      SELECT i.description FROM crm2.crm_order_items i JOIN crm2.crm_orders o ON o.id = i.order_id
       WHERE o.customer_id = $1 ORDER BY o.ordered_at DESC, i.total_value DESC NULLS LAST LIMIT 1`, [task.customer_id]);
    produto = it.rows[0]?.description || null;
  }
  const contacts = await getSetting(db, 'contacts', {});
  return {
    nome: (c?.fantasy_name || c?.name || '').trim() || null,
    produto,
    telefone_posvenda: contacts.telefone_posvenda || null,
    nome_comercial: contacts.nome_comercial || null,
  };
}

/** Abre a tarefa: histórico do cliente + roteiro preenchido (variáveis ausentes ficam como [variavel]). */
async function openTask(db, taskId, userId) {
  const { rows: [task] } = await db.query('SELECT * FROM crm2.crm_tasks WHERE id = $1', [taskId]);
  if (!task) throw new Error('Tarefa não encontrada.');
  let template = null;
  if (task.template_code) {
    const t = await db.query(`
      SELECT * FROM crm2.crm_message_templates WHERE code = $1 AND active
       ORDER BY version DESC LIMIT 1`, [task.template_code]);
    template = t.rows[0] || null;
  }
  const vars = await messageVarsFor(db, task);
  const message = task.rendered_message || (template ? renderTemplate(template.body, vars) : null);
  if (task.status === 'pendente') {
    await db.query("UPDATE crm2.crm_tasks SET status = 'em_andamento', updated_at = now() WHERE id = $1", [taskId]);
    await db.query('INSERT INTO crm2.crm_task_events (task_id, user_id, action) VALUES ($1,$2,$3)', [taskId, userId || null, 'aberta']);
  }
  const state = await customerContactState(db, task.customer_id);
  const { rows: [customer] } = await db.query(
    'SELECT id, name, fantasy_name, phone, phone2, contact_preference FROM crm_customers WHERE id = $1', [task.customer_id]);
  return {
    task: { ...task, status: task.status === 'pendente' ? 'em_andamento' : task.status },
    customer: customer || null,
    template, message, vars,
    missing_vars: Object.entries(vars).filter(([, v]) => !v).map(([k]) => k),
    blocked: task.is_offer && state.has_open_issue ? 'Cliente com pendência aberta: oferta bloqueada até a resolução.' : null,
    contact_blocked: state.contact_preference === 'nao_contatar' ? 'Cliente pediu para não ser contatado.' : null,
  };
}

/** Confirma que a mensagem revisada foi enviada (abrir o WhatsApp sozinho não conta). */
async function markSent(db, taskId, { message, userId }) {
  const { rows: [task] } = await db.query('SELECT * FROM crm2.crm_tasks WHERE id = $1', [taskId]);
  if (!task) throw new Error('Tarefa não encontrada.');
  const state = await customerContactState(db, task.customer_id);
  if (task.is_offer && state.has_open_issue) throw new Error('Oferta bloqueada: o cliente tem pendência aberta.');
  if (task.kind === 'contato' && state.contact_preference === 'nao_contatar') throw new Error('Cliente pediu para não ser contatado.');
  if (!String(message || '').trim()) throw new Error('Mensagem revisada é obrigatória para registrar o envio.');
  if (/\[[a-z_]+\]/.test(message)) throw new Error('A mensagem ainda tem variáveis sem preencher (ex.: [produto]). Revise antes de enviar.');
  await db.query(`UPDATE crm2.crm_tasks SET status = 'aguardando_resposta', rendered_message = $2, template_version = (
                    SELECT MAX(version) FROM crm2.crm_message_templates WHERE code = crm2.crm_tasks.template_code), updated_at = now()
                  WHERE id = $1`, [taskId, message]);
  await db.query('INSERT INTO crm2.crm_task_events (task_id, user_id, action, payload) VALUES ($1,$2,$3,$4)',
    [taskId, userId || null, 'enviada', JSON.stringify({ chars: message.length })]);
  return { ok: true };
}

const RESULTS = ['respondeu', 'sem_resposta', 'satisfeito', 'pendencia', 'necessidade', 'oportunidade',
  'sem_interesse', 'recusou_contato', 'concluida_interna'];

/**
 * Conclui a tarefa registrando resultado, data, autor e próxima ação (seção 08). Efeitos:
 * - pendencia → interação "aberta" + tarefa P0 interna; bloqueia ofertas até resolver.
 * - necessidade/oportunidade → necessidade registrada + oportunidade no funil Comercial + tarefa para o comercial (handoff).
 * - recusou_contato → contact_preference = nao_contatar e cancelamento das tarefas de contato abertas.
 * - Tarefas do Reconecta seguem a sequência D0 → D7 → (pausa 90 dias) ou D30/D60/D90/D180.
 */
async function completeTask(db, taskId, input, userId) {
  const { result, notes, next_action: nextAction, satisfaction, need } = input;
  if (!RESULTS.includes(result)) throw new Error(`Resultado inválido. Use: ${RESULTS.join(', ')}`);
  const { rows: [task] } = await db.query('SELECT * FROM crm2.crm_tasks WHERE id = $1', [taskId]);
  if (!task) throw new Error('Tarefa não encontrada.');
  if (!OPEN.includes(task.status)) throw new Error('Tarefa já encerrada.');
  const state = await customerContactState(db, task.customer_id);
  if (task.is_offer && state.has_open_issue && !['pendencia', 'recusou_contato'].includes(result)) {
    throw new Error('Oferta bloqueada: o cliente tem pendência aberta. Resolva a pendência ou registre o resultado como pendência.');
  }
  if (['necessidade', 'oportunidade'].includes(result) && !(need && need.product)) {
    throw new Error('Informe a necessidade (produto, quantidade, prazo desejado, orçamento informado e contexto).');
  }

  await db.query(`
    UPDATE crm2.crm_tasks SET status = 'concluida', result = $2, next_action = $3, completed_at = now(), completed_by = $4, updated_at = now()
     WHERE id = $1`, [taskId, result, nextAction || null, userId || null]);
  await db.query('INSERT INTO crm2.crm_task_events (task_id, user_id, action, payload) VALUES ($1,$2,$3,$4)',
    [taskId, userId || null, 'concluida', JSON.stringify({ result, notes: notes || null, next_action: nextAction || null })]);

  const effects = [];
  const interactionId = generateId('int');
  await db.query(`
    INSERT INTO crm2.crm_interactions (id, customer_id, author_id, channel, summary, response, satisfaction, is_issue, issue_status, task_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
  [interactionId, task.customer_id, userId || null, task.channel, `${task.title}: ${result}`, notes || null,
    satisfaction ?? null, result === 'pendencia', result === 'pendencia' ? 'aberta' : null, taskId]);

  if (result === 'pendencia') {
    await insertTask(db, {
      customer_id: task.customer_id, order_id: task.order_id, type: 'pendencia', kind: 'interno',
      title: `Pendência de atendimento: ${notes || 'registrar detalhes'}`, assignee_role: 'posvenda',
      assignee_user_id: await assigneeFor(db, 'posvenda'), due_at: new Date().toISOString(), priority: 0,
      dedupe_key: `pendencia|${interactionId}`, created_by: userId,
    });
    effects.push('pendência aberta: ofertas bloqueadas até a resolução');
  }

  if (['necessidade', 'oportunidade'].includes(result)) {
    const handoff = await createOpportunityFromNeed(db, task, need, userId);
    effects.push(`oportunidade criada no funil Comercial (${handoff.leadId})`);
  }

  if (result === 'recusou_contato') {
    await db.query("UPDATE crm_customers SET contact_preference = 'nao_contatar', allow_marketing_campaigns = false, updated_at = now() WHERE id = $1", [task.customer_id]);
    const r = await db.query(`
      UPDATE crm2.crm_tasks SET status = 'cancelada', result = 'cliente recusou contato', updated_at = now()
       WHERE customer_id = $1 AND kind = 'contato' AND status = ANY($2) RETURNING id`, [task.customer_id, OPEN]);
    await db.query(`UPDATE crm2.crm_campaign_members SET status = 'recusou', updated_at = now()
                     WHERE customer_id = $1 AND status NOT IN ('recusou','encerrado')`, [task.customer_id]);
    effects.push(`contato bloqueado; ${r.rows.length} tarefa(s) de contato cancelada(s)`);
  }

  if (task.type.startsWith('reconecta:')) effects.push(...await advanceReconecta(db, task, result, userId));
  return { ok: true, effects };
}

async function rescheduleTask(db, taskId, { due_at: due, reason }, userId) {
  if (!due) throw new Error('Nova data é obrigatória.');
  const { rows } = await db.query(`
    UPDATE crm2.crm_tasks SET due_at = $2, status = 'reagendada', updated_at = now()
     WHERE id = $1 AND status = ANY($3) RETURNING *`, [taskId, due, OPEN]);
  if (!rows[0]) throw new Error('Tarefa não encontrada ou já encerrada.');
  await db.query('INSERT INTO crm2.crm_task_events (task_id, user_id, action, payload) VALUES ($1,$2,$3,$4)',
    [taskId, userId || null, 'reagendada', JSON.stringify({ due_at: due, reason: reason || null })]);
  return rows[0];
}

async function delegateTask(db, taskId, { assignee_role: role, assignee_user_id: user, reason }, userId) {
  const { rows } = await db.query(`
    UPDATE crm2.crm_tasks SET assignee_role = COALESCE($2, assignee_role), assignee_user_id = $3, updated_at = now()
     WHERE id = $1 AND status = ANY($4) RETURNING *`, [taskId, role || null, user || null, OPEN]);
  if (!rows[0]) throw new Error('Tarefa não encontrada ou já encerrada.');
  await db.query('INSERT INTO crm2.crm_task_events (task_id, user_id, action, payload) VALUES ($1,$2,$3,$4)',
    [taskId, userId || null, 'delegada', JSON.stringify({ assignee_role: role || null, assignee_user_id: user || null, reason: reason || null })]);
  return rows[0];
}

async function cancelTask(db, taskId, { reason }, userId) {
  if (!reason) throw new Error('Motivo é obrigatório para cancelar.');
  const { rows } = await db.query(`
    UPDATE crm2.crm_tasks SET status = 'cancelada', result = $2, updated_at = now()
     WHERE id = $1 AND status = ANY($3) RETURNING *`, [taskId, reason, OPEN]);
  if (!rows[0]) throw new Error('Tarefa não encontrada ou já encerrada.');
  await db.query('INSERT INTO crm2.crm_task_events (task_id, user_id, action, payload) VALUES ($1,$2,$3,$4)',
    [taskId, userId || null, 'cancelada', JSON.stringify({ reason })]);
  return rows[0];
}

async function createManualTask(db, t, userId) {
  if (!t.customer_id || !t.title || !t.due_at) throw new Error('Cliente, título e vencimento são obrigatórios.');
  const id = await insertTask(db, { ...t, type: t.type || 'manual', kind: t.kind || 'contato',
    priority: t.priority ?? 3, created_by: userId });
  return id;
}

async function resolveIssue(db, interactionId, { resolution }, userId) {
  if (!resolution) throw new Error('Descreva a resolução.');
  const { rows: [i] } = await db.query(`
    UPDATE crm2.crm_interactions SET issue_status = 'resolvida', resolution = $2, resolved_at = now()
     WHERE id = $1 AND is_issue RETURNING *`, [interactionId, resolution]);
  if (!i) throw new Error('Pendência não encontrada.');
  await db.query(`
    UPDATE crm2.crm_tasks SET status = 'concluida', result = 'pendência resolvida', completed_at = now(), completed_by = $2, updated_at = now()
     WHERE dedupe_key = $1 AND status = ANY($3)`, [`pendencia|${interactionId}`, userId || null, OPEN]);
  // Retorno após resolução (seção 05: pendência é exceção com retorno).
  await insertTask(db, {
    customer_id: i.customer_id, type: 'retorno_pendencia', kind: 'contato', title: 'Retorno ao cliente após resolução da pendência',
    channel: 'whatsapp_posvenda', assignee_role: 'posvenda', assignee_user_id: await assigneeFor(db, 'posvenda'),
    due_at: dueAt(addDays(isoDate(new Date()), 2)), priority: 1, dedupe_key: `retorno|${interactionId}`, created_by: userId,
  });
  return i;
}

// ---------------------------------------------------------------------------------------------
// Oportunidades e handoff Nathalia → comercial
// ---------------------------------------------------------------------------------------------

async function createOpportunityFromNeed(db, task, need, userId) {
  const { rows: [c] } = await db.query('SELECT name, fantasy_name, phone, document_norm FROM crm_customers WHERE id = $1', [task.customer_id]);
  const needId = generateId('need');
  await db.query(`
    INSERT INTO crm2.crm_customer_needs (id, customer_id, product, quantity, desired_date, estimated_value, status, source, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,'encaminhada',$7,$8)`,
  [needId, task.customer_id, need.product, need.quantity || null, need.desired_date || null, need.estimated_value || null,
    task.type.startsWith('reconecta:') ? 'reconecta' : 'posvenda', userId || null]);
  const leadId = generateId('lead');
  const origin = task.type.startsWith('reconecta:') ? 'reconecta' : 'posvenda';
  await db.query(`
    INSERT INTO crm_leads (id, funnel_id, stage_id, name, company, phone, document, estimated_value, priority, status, notes,
                           assigned_to, source, customer_id, product_desired, quantity, expected_date, next_action,
                           opportunity_origin, source_order_id)
    VALUES ($1,'crm2-comercial','crm2-com-novo',$2,$3,$4,$5,$6,'alta','active',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
  [leadId, `${need.product} — ${c?.fantasy_name || c?.name || 'cliente'}`.slice(0, 180), c?.name || null, c?.phone || null,
    c?.document_norm || null, need.estimated_value || null, need.context || null, null, `crm2_${origin}`,
    task.customer_id, need.product, need.quantity || null, need.desired_date || null, 'Contato comercial para proposta',
    origin, task.order_id || null]);
  await db.query('UPDATE crm2.crm_customer_needs SET lead_id = $2 WHERE id = $1', [needId, leadId]);
  await db.query(`INSERT INTO crm2.crm_stage_transitions (lead_id, funnel_id, from_stage_id, to_stage_id, user_id, reason)
                  VALUES ($1,'crm2-comercial',NULL,'crm2-com-novo',$2,$3)`, [leadId, userId || null, `handoff ${origin}`]);
  await insertTask(db, {
    customer_id: task.customer_id, lead_id: leadId, type: 'oportunidade', kind: 'contato',
    title: `Oportunidade encaminhada: ${need.product}`, channel: 'whatsapp_comercial', assignee_role: 'comercial',
    assignee_user_id: await assigneeFor(db, 'comercial'), due_at: new Date().toISOString(), priority: 1, is_offer: true,
    template_code: 'posvenda_60d', dedupe_key: `oportunidade|${leadId}`, created_by: userId,
  });
  return { needId, leadId };
}

/** Movimentação de card nos funis do CRM 2.0 com as regras da seção 05. */
async function moveOpportunity(db, leadId, { stage_id: stageId, reason, order_id: orderId }, userId) {
  const { rows: [lead] } = await db.query('SELECT * FROM crm_leads WHERE id = $1', [leadId]);
  if (!lead) throw new Error('Card não encontrado.');
  const { rows: [stage] } = await db.query('SELECT * FROM crm_stages WHERE id = $1', [stageId]);
  if (!stage || stage.funnel_id !== lead.funnel_id) throw new Error('Etapa inválida para este funil.');
  if (stage.is_lost && !String(reason || lead.lost_reason || '').trim()) throw new Error('Venda perdida exige motivo.');
  if (stage.is_won && lead.funnel_id === 'crm2-comercial') {
    const oid = orderId || lead.source_order_id;
    const ok = oid ? await db.query("SELECT 1 FROM crm2.crm_orders WHERE id = $1 AND status IN ('valido','devolvido_parcial')", [oid]) : { rows: [] };
    if (!ok.rows[0]) throw new Error('Venda ganha precisa estar vinculada a um pedido válido.');
  }
  await db.query(`
    UPDATE crm_leads SET stage_id = $2, lost_reason = CASE WHEN $3::boolean THEN COALESCE($4, lost_reason) ELSE lost_reason END,
           source_order_id = COALESCE($5, source_order_id),
           closed_at = CASE WHEN $3::boolean OR $6::boolean THEN now() ELSE NULL END, updated_at = now()
     WHERE id = $1`, [leadId, stageId, stage.is_lost, reason || null, orderId || null, stage.is_won]);
  await db.query(`INSERT INTO crm2.crm_stage_transitions (lead_id, funnel_id, from_stage_id, to_stage_id, user_id, reason)
                  VALUES ($1,$2,$3,$4,$5,$6)`, [leadId, lead.funnel_id, lead.stage_id, stageId, userId || null, reason || null]);
  if (stage.is_won && orderId) await generateOrderCadence(db, orderId);
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// Operação Reconecta (seção 07)
// ---------------------------------------------------------------------------------------------

function reconectaTemplate(m) {
  if (m.modality_mix === 'representacao') return 'reconecta_evoluiu';
  if (m.is_strategic || m.days_since_last > 365) return 'reconecta_e';
  if (m.days_since_last <= 30) return 'reconecta_a';
  if (m.days_since_last <= 90) return 'reconecta_b';
  if (m.days_since_last <= 180) return 'reconecta_c';
  return 'reconecta_d';
}

/** Cria a campanha e enfileira os compradores elegíveis por prioridade e valor (sem gerar tarefas vencidas). */
async function createReconectaCampaign(db, { name, code = 'reconecta', minDays = 0 }, userId) {
  const id = generateId('camp');
  await db.query('INSERT INTO crm2.crm_campaigns (id, code, name, created_by) VALUES ($1,$2,$3,$4)',
    [id, code, name || 'Reconecta Athena', userId || null]);
  const { PRIORITY_SQL } = require('./metricsService');
  const { rows } = await db.query(`
    INSERT INTO crm2.crm_campaign_members (campaign_id, customer_id, status, priority, score, assignee_role)
    SELECT $1, s.customer_id, 'fila', (${PRIORITY_SQL}), s.total_value,
           CASE WHEN c.is_strategic OR s.abc = 'A' THEN 'comercial' ELSE 'posvenda' END
      FROM crm2.crm_customer_scores s JOIN crm_customers c ON c.id = s.customer_id
     WHERE c.merged_into_id IS NULL
       AND COALESCE(c.contact_preference,'permitido') <> 'nao_contatar'
       AND NOT (COALESCE(c.is_inactive,false) AND COALESCE(c.inactivity_reason,'') IN ('bloqueado','distribuidor'))
       AND s.days_since_last >= $2
       AND NOT EXISTS (SELECT 1 FROM crm2.crm_campaign_members x JOIN crm2.crm_campaigns k ON k.id = x.campaign_id
                        WHERE x.customer_id = s.customer_id AND k.status = 'ativa' AND k.code = $3
                          AND x.status NOT IN ('encerrado','sem_interesse','recusou'))
    ON CONFLICT (campaign_id, customer_id) DO NOTHING
    RETURNING customer_id`, [id, Number(minDays) || 0, code]);
  return { id, members: rows.length };
}

const isBusinessDay = (dateStr) => { const d = new Date(`${dateStr}T12:00:00Z`).getUTCDay(); return d !== 0 && d !== 6; };

/** Seleção diária: N abordagens para a Nathalia (padrão 5) + estratégicos para a gestora. Só em dia útil. */
async function selectReconectaDaily(db, campaignId, { date = isoDate(new Date()), force = false } = {}, userId) {
  if (!force && !isBusinessDay(date)) return { selected: 0, reason: 'fim de semana' };
  const capacity = numberOr(await getSetting(db, 'reconecta_daily_capacity', 5), 5);
  const capacityCom = numberOr(await getSetting(db, 'reconecta_daily_capacity_comercial', 3), 3);
  const already = await db.query(`
    SELECT assignee_role, COUNT(*)::int n FROM crm2.crm_campaign_members
     WHERE campaign_id = $1 AND selected_at = $2 GROUP BY 1`, [campaignId, date]);
  const used = Object.fromEntries(already.rows.map((r) => [r.assignee_role, r.n]));
  let selected = 0;
  for (const [role, cap] of [['posvenda', capacity], ['comercial', capacityCom]]) {
    const free = Math.max(0, cap - (used[role] || 0));
    if (!free) continue;
    const { rows } = await db.query(`
      SELECT m.*, s.days_since_last, s.modality_mix, c.is_strategic, c.name, c.fantasy_name, c.phone, c.document_norm
        FROM crm2.crm_campaign_members m
        JOIN crm2.crm_customer_scores s ON s.customer_id = m.customer_id
        JOIN crm_customers c ON c.id = m.customer_id
       WHERE m.campaign_id = $1 AND m.assignee_role = $2
         AND (m.status = 'fila' OR (m.status = 'sem_resposta' AND m.paused_until <= $3::date))
         AND COALESCE(c.contact_preference,'permitido') <> 'nao_contatar'
         -- já tem contato em aberto (tarefa antiga, régua de compra nova...): não abordar duas vezes; a vaga vai para o próximo
         AND NOT EXISTS (SELECT 1 FROM crm2.crm_tasks t WHERE t.customer_id = m.customer_id AND t.kind = 'contato'
                          AND t.status IN ('pendente','em_andamento','aguardando_resposta','reagendada'))
       ORDER BY m.priority ASC, m.score DESC NULLS LAST, m.customer_id
       LIMIT $4`, [campaignId, role, date, free]);
    for (const m of rows) {
      const leadId = m.lead_id || generateId('lead');
      if (!m.lead_id) {
        await db.query(`
          INSERT INTO crm_leads (id, funnel_id, stage_id, name, company, phone, document, priority, status, source,
                                 customer_id, opportunity_origin, campaign_id)
          VALUES ($1,'crm2-reconecta','crm2-rec-sel',$2,$3,$4,$5,'media','active','crm2_reconecta',$6,'reconecta',$7)`,
        [leadId, (m.fantasy_name || m.name || 'Cliente').slice(0, 180), m.name, m.phone, m.document_norm, m.customer_id, campaignId]);
        await db.query(`INSERT INTO crm2.crm_stage_transitions (lead_id, funnel_id, to_stage_id, user_id, reason)
                        VALUES ($1,'crm2-reconecta','crm2-rec-sel',$2,'seleção diária')`, [leadId, userId || 'sistema']);
      }
      await db.query(`UPDATE crm2.crm_campaign_members SET status = 'selecionado', selected_at = $2, attempts = 0, lead_id = $3, updated_at = now()
                       WHERE id = $1`, [m.id, date, leadId]);
      const id = await insertTask(db, {
        customer_id: m.customer_id, lead_id: leadId, campaign_member_id: m.id, type: 'reconecta:d0', kind: 'contato',
        title: m.assignee_role === 'comercial' ? 'Reconecta: abordagem de cliente estratégico' : 'Reconecta: primeira abordagem',
        channel: 'whatsapp_comercial', assignee_role: role, assignee_user_id: await assigneeFor(db, role),
        due_at: dueAt(date), priority: m.priority ?? 3, template_code: reconectaTemplate(m), cadence_version: 1,
        dedupe_key: `${m.id}|reconecta|d0|${date}`, created_by: userId || 'sistema',
      });
      if (id) selected += 1;
    }
  }
  return { selected };
}

async function moveReconectaCard(db, member, stageId, userId, reason) {
  if (!member.lead_id) return;
  const { rows: [lead] } = await db.query('SELECT stage_id FROM crm_leads WHERE id = $1', [member.lead_id]);
  if (!lead || lead.stage_id === stageId) return;
  await db.query('UPDATE crm_leads SET stage_id = $2, updated_at = now() WHERE id = $1', [member.lead_id, stageId]);
  await db.query(`INSERT INTO crm2.crm_stage_transitions (lead_id, funnel_id, from_stage_id, to_stage_id, user_id, reason)
                  VALUES ($1,'crm2-reconecta',$2,$3,$4,$5)`, [member.lead_id, lead.stage_id, stageId, userId || 'sistema', reason]);
}

async function advanceReconecta(db, task, result, userId) {
  if (!task.campaign_member_id) return [];
  const { rows: [m] } = await db.query('SELECT * FROM crm2.crm_campaign_members WHERE id = $1', [task.campaign_member_id]);
  if (!m) return [];
  const rules = Object.fromEntries((await loadRules(db, 'reconecta')).map((r) => [r.step_code, r]));
  const anchor = m.selected_at ? dateText(m.selected_at) : isoDate(new Date());
  const step = task.type.split(':')[1];
  const effects = [];
  const schedule = async (code) => {
    const r = rules[code];
    if (!r) return;
    await insertTask(db, {
      customer_id: m.customer_id, lead_id: m.lead_id, campaign_member_id: m.id, type: `reconecta:${code}`, kind: 'contato',
      title: `Reconecta: ${r.action}`, channel: r.channel, assignee_role: code === 'd7' ? m.assignee_role : r.role,
      assignee_user_id: await assigneeFor(db, code === 'd7' ? m.assignee_role : r.role),
      due_at: dueAt(addDays(anchor, r.offset_days)), priority: 3, is_offer: r.is_offer, template_code: r.template_code,
      cadence_version: r.version, dedupe_key: `${m.id}|reconecta|${code}|${anchor}`, created_by: userId,
    });
  };

  if (result === 'sem_resposta') {
    const attempts = m.attempts + 1;
    if (step === 'd0') {
      await db.query("UPDATE crm2.crm_campaign_members SET status = 'aguardando_retorno', attempts = $2, updated_at = now() WHERE id = $1", [m.id, attempts]);
      await moveReconectaCard(db, m, 'crm2-rec-aguard', userId, 'sem resposta no D0');
      await schedule('d7');
      effects.push('D7 agendado');
    } else {
      const pause = numberOr(await getSetting(db, 'reconecta_pause_days', 90), 90);
      await db.query(`UPDATE crm2.crm_campaign_members SET status = 'sem_resposta', attempts = $2, paused_until = $3, updated_at = now() WHERE id = $1`,
        [m.id, attempts, addDays(isoDate(new Date()), pause)]);
      await moveReconectaCard(db, m, 'crm2-rec-enc', userId, 'duas tentativas sem resposta');
      effects.push(`sem resposta após duas tentativas: pausado por ${pause} dias`);
    }
  } else if (['respondeu', 'satisfeito'].includes(result)) {
    await db.query("UPDATE crm2.crm_campaign_members SET status = 'reconectado', updated_at = now() WHERE id = $1", [m.id]);
    await moveReconectaCard(db, m, 'crm2-rec-recon', userId, 'cliente respondeu');
    for (const code of ['d30', 'd60', 'd90', 'd180']) await schedule(code);
    effects.push('reconectado: D30/D60/D90/D180 agendados');
  } else if (result === 'necessidade') {
    await db.query("UPDATE crm2.crm_campaign_members SET status = 'necessidade_mapeada', updated_at = now() WHERE id = $1", [m.id]);
    await moveReconectaCard(db, m, 'crm2-rec-nec', userId, 'necessidade mapeada');
    for (const code of ['d60', 'd90', 'd180']) await schedule(code);
  } else if (result === 'oportunidade') {
    await db.query("UPDATE crm2.crm_campaign_members SET status = 'oportunidade', updated_at = now() WHERE id = $1", [m.id]);
    await moveReconectaCard(db, m, 'crm2-rec-oport', userId, 'oportunidade comercial');
  } else if (result === 'sem_interesse') {
    await db.query("UPDATE crm2.crm_campaign_members SET status = 'sem_interesse', updated_at = now() WHERE id = $1", [m.id]);
    await moveReconectaCard(db, m, 'crm2-rec-enc', userId, 'sem interesse');
  } else if (result === 'recusou_contato') {
    await moveReconectaCard(db, m, 'crm2-rec-enc', userId, 'recusou contato');
  } else if (result === 'pendencia') {
    effects.push('pendência registrada: Reconecta aguarda a resolução');
  }
  return effects;
}

// ---------------------------------------------------------------------------------------------
// Job diário (cron externo → POST /api/crm/v2/jobs/daily)
// ---------------------------------------------------------------------------------------------

async function runDailyJob(db, { date = isoDate(new Date()) } = {}) {
  const started = Date.now();
  // Ponte com o CRM antigo/Omie: traz pedidos e mudanças novas antes de gerar a régua. Falha fica registrada
  // no resumo (e em last_daily_job) e o restante do job segue; a próxima execução recupera.
  let legacy;
  try { legacy = await require('./legacySync').syncLegacy(db); } catch (err) { legacy = { error: err.message }; }
  await refreshMetrics(db);
  const { rows: orders } = await db.query(`
    SELECT id FROM crm2.crm_orders WHERE NOT is_historical AND status IN ('valido','devolvido_parcial')
       AND ordered_at >= CURRENT_DATE - 400`);
  let created = 0;
  for (const o of orders) created += (await generateOrderCadence(db, o.id)).created;
  const { rows: campaigns } = await db.query("SELECT id FROM crm2.crm_campaigns WHERE status = 'ativa' AND code = 'reconecta'");
  let selected = 0;
  for (const c of campaigns) selected += (await selectReconectaDaily(db, c.id, { date })).selected || 0;
  const overdue = await db.query(`
    SELECT COALESCE(assignee_role,'sem_responsavel') AS role, COUNT(*)::int AS n FROM crm2.crm_tasks
     WHERE status = ANY($1) AND due_at < (date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo') GROUP BY 1`, [OPEN]);
  const summary = { date, legacy, orders_checked: orders.length, tasks_created: created, reconecta_selected: selected,
    overdue_by_role: Object.fromEntries(overdue.rows.map((r) => [r.role, r.n])), ms: Date.now() - started };
  await setSetting(db, 'last_daily_job', summary, 'cron');
  return summary;
}

module.exports = {
  OPEN, RESULTS, getSetting, setSetting, loadRules, generateOrderCadence, registerOrder, updateOrderStatus,
  listTasks, taskCounters, openTask, markSent, completeTask, rescheduleTask, delegateTask, cancelTask, createManualTask,
  resolveIssue, createOpportunityFromNeed, moveOpportunity, createReconectaCampaign, selectReconectaDaily,
  reconectaTemplate, runDailyJob, isBusinessDay,
};
