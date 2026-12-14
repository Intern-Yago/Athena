/**
 * Painel comercial da página inicial do CRM (pedido do Yago em 10/12/2026, a partir dos prints de referência):
 *   1. Inteligência comercial: volume, ticket médio, compradores, recompra, 90+ dias, Curva A, distribuição × representação.
 *   2. Central de alertas comerciais: estratégicos aguardando contato, tarefas de pós-vendas pendentes,
 *      oportunidades perto da data prevista de compra.
 *   3. Minha rotina: tarefas do dia do usuário logado, com ação, cliente, prazo e telefone de envio.
 *   4. Funil de atendimento do mês: leads, agendamentos, finalizados, faturamento, conversão, novos leads por dia
 *      e lista de contatos com status e atendente.
 *
 * Só usa dados que já existem (pedidos da planilha + Omie em crm_orders, crm_tasks, crm_leads, crm_appointments,
 * crm_opportunities). Quando falta dado, o bloco volta com `empty` explicando o que falta: nada é estimado.
 */
const { crmPool } = require('./db');
const { computeAbcRfvMetrics } = require('./crmIntelligenceService');

const VALID_ORDER = "status IN ('valido', 'confirmado')";
const OPEN_TASK = "('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')";
const TODAY_BR = "(NOW() AT TIME ZONE 'America/Sao_Paulo')::date";
const round1 = (n) => Math.round(n * 10) / 10;

/** Indicadores históricos a partir dos pedidos agregados por cliente (pura, testável). */
function computeIntelligence(buyers = [], { referenceDate = new Date() } = {}) {
  const valid = buyers.filter((b) => Number(b.order_count) > 0);
  const totalVolume = valid.reduce((s, b) => s + Number(b.total_value || 0), 0);
  const totalOrders = valid.reduce((s, b) => s + Number(b.order_count || 0), 0);
  const dist = valid.reduce((s, b) => s + Number(b.dist_value || 0), 0);
  const rep = valid.reduce((s, b) => s + Number(b.rep_value || 0), 0);
  const metrics = computeAbcRfvMetrics(valid, { referenceDate });
  const buyersCount = valid.length;
  const recurrent = valid.filter((b) => Number(b.order_count) >= 2).length;
  const modalTotal = dist + rep;
  return {
    totalVolume: Number(totalVolume.toFixed(2)),
    totalOrders,
    avgTicket: totalOrders > 0 ? Number((totalVolume / totalOrders).toFixed(2)) : null,
    buyers: buyersCount,
    recurrentBuyers: recurrent,
    repurchaseRate: buyersCount > 0 ? round1((100 * recurrent) / buyersCount) : null,
    over90Days: metrics.filter((m) => m.r_days > 90).length,
    curveA: metrics.filter((m) => m.abc_class === 'A').length,
    curveAValue: Number(metrics.filter((m) => m.abc_class === 'A').reduce((s, m) => s + m.total_value, 0).toFixed(2)),
    byModality: {
      distribuicao: { value: Number(dist.toFixed(2)), pct: modalTotal > 0 ? round1((100 * dist) / modalTotal) : null },
      representacao: { value: Number(rep.toFixed(2)), pct: modalTotal > 0 ? round1((100 * rep) / modalTotal) : null },
    },
    firstOrderDate: valid.reduce((min, b) => (b.first_order_date && (!min || b.first_order_date < min) ? b.first_order_date : min), null),
    lastOrderDate: valid.reduce((max, b) => (b.last_order_date && (!max || b.last_order_date > max) ? b.last_order_date : max), null),
  };
}

/** Prazo da régua e telefone de envio de cada tarefa (pura). */
const DEADLINE_BY_CODE = {
  regua_24h: '24h', regua_3d: '3 dias', regua_instalacao: '1 dia após a instalação', regua_entrega7: '7 dias após a entrega',
  regua_entrega15: '15 dias após a entrega', regua_30d: '30 dias', regua_45d: '45 dias', regua_60d: '60 dias', regua_90d: '90 dias',
  regua_120d: '120 dias', regua_180d: '180 dias', regua_365d: '365 dias', confirmar_entrega: '7 dias sem entrega confirmada',
};
const ACTION_BY_CODE = {
  regua_24h: 'Agradecer nova compra', regua_3d: 'Confirmar entrega', confirmar_entrega: 'Confirmar data real de entrega',
  regua_instalacao: 'Conferir a instalação', regua_entrega7: 'Validar satisfação', regua_entrega15: 'Pedir avaliação e indicação',
  regua_30d: 'Oferecer complemento', regua_45d: 'Mapear necessidades', regua_60d: 'Oferecer reposição ou preventiva',
  regua_90d: 'Contato de relacionamento', regua_120d: 'Reativar cliente', regua_180d: 'Planejamento semestral',
  regua_365d: 'Aniversário de compra', pendencia_aberta: 'Resolver pendência', retorno_pendencia: 'Confirmar pendência resolvida',
};

function routineTaskMeta(task = {}) {
  const code = String(task.task_type || '').toLowerCase();
  const channel = String(task.channel || '').toLowerCase();
  const owner = String(task.template_owner || '').toLowerCase();
  let sendFrom;
  if (channel === 'interno') sendFrom = { key: 'interno', label: 'Interno (sem mensagem ao cliente)' };
  else if (owner === 'comercial' || owner === 'diretoria') sendFrom = { key: 'comercial', label: 'Comercial' };
  else if (owner === 'assistencia') sendFrom = { key: 'assistencia', label: 'Assistência Técnica' };
  else if (owner === 'nathalia') sendFrom = { key: 'proprio', label: 'Celular do pós-vendas' };
  else sendFrom = { key: 'proprio', label: 'Seu celular' };
  const title = String(task.title || '');
  const action = ACTION_BY_CODE[code]
    || (task.task_category === 'reconecta' ? 'Reconecta: retomar contato' : (title.split(' — ')[0] || 'Tarefa'));
  return { action, deadline: DEADLINE_BY_CODE[code] || null, sendFrom };
}

/** Status do contato no funil, no estilo dos CRMs de atendimento (pura). */
function deriveLeadStatus(lead = {}) {
  if (lead.is_won) return 'venda_realizada';
  if (lead.is_lost || lead.status === 'lost') return 'venda_nao_realizada';
  if (lead.has_appointment || /agend|visita|demonstra/i.test(String(lead.stage_title || ''))) return 'agendamento';
  return 'pendente';
}

function monthRange(ym) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
  const now = new Date();
  const y = m ? Number(m[1]) : now.getFullYear();
  const mo = m ? Number(m[2]) : now.getMonth() + 1;
  const from = `${y}-${String(mo).padStart(2, '0')}-01`;
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const to = `${y}-${String(mo).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
  return { ym: from.slice(0, 7), from, to, days: last };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Indicadores da inteligência comercial no período escolhido (sem período = histórico completo).
 * Volume, pedidos, ticket, compradores, recompra, Curva A e modalidade contam só os pedidos do período.
 * "Sem comprar há mais de 90 dias" olha a última compra do cliente em todo o histórico: quem comprou
 * no período mas voltou a comprar depois não está parado.
 */
async function getIntelligence({ from = '', to = '' } = {}) {
  const f = ISO_DATE.test(String(from)) ? from : null;
  const t = ISO_DATE.test(String(to)) ? to : null;
  const { rows } = await crmPool.query(`
    WITH last_any AS (
      SELECT customer_id, MAX(order_date) AS last_at FROM crm_orders
       WHERE ${VALID_ORDER} AND customer_id IS NOT NULL GROUP BY customer_id)
    SELECT o.customer_id,
           COUNT(*)::int AS order_count,
           SUM(o.net_amount)::numeric(14,2) AS total_value,
           SUM(o.net_amount) FILTER (WHERE o.origin = 'distribuicao')::numeric(14,2) AS dist_value,
           SUM(o.net_amount) FILTER (WHERE o.origin = 'representacao')::numeric(14,2) AS rep_value,
           MIN(o.order_date) AS first_order_date, MAX(o.order_date) AS period_last_date,
           MAX(l.last_at) AS last_order_date
      FROM crm_orders o JOIN last_any l ON l.customer_id = o.customer_id
     WHERE o.${VALID_ORDER} AND o.customer_id IS NOT NULL
       AND ($1::date IS NULL OR o.order_date >= $1::date) AND ($2::date IS NULL OR o.order_date <= $2::date)
     GROUP BY o.customer_id`, [f, t]);
  if (rows.length === 0) {
    if (f || t) return { empty: 'Nenhum pedido válido neste período.', periodFrom: f, periodTo: t };
    return { empty: 'Nenhum pedido válido no CRM. Os indicadores aparecem depois da importação da planilha de pós-venda ou da sincronização do Omie.' };
  }
  const data = computeIntelligence(rows.map((r) => ({
    ...r,
    total_value: Number(r.total_value || 0),
    dist_value: Number(r.dist_value || 0),
    rep_value: Number(r.rep_value || 0),
    first_order_date: r.first_order_date ? new Date(r.first_order_date).toISOString().slice(0, 10) : null,
    last_order_date: r.last_order_date ? new Date(r.last_order_date).toISOString().slice(0, 10) : null,
  })));
  // A data do último pedido exibida é a do período, não a do histórico
  const lastInPeriod = rows.reduce((max, r) => {
    const d = r.period_last_date ? new Date(r.period_last_date).toISOString().slice(0, 10) : null;
    return d && (!max || d > max) ? d : max;
  }, null);
  return { ...data, lastOrderDate: lastInPeriod, periodFrom: f, periodTo: t };
}

async function getAlerts({ owner }) {
  const ownTask = owner ? 'AND LOWER(COALESCE(t.assigned_to, \'\')) = $1' : 'AND ($1::text IS NULL OR TRUE)';
  const ownOpp = owner ? 'AND LOWER(COALESCE(op.assigned_to, \'\')) = $1' : 'AND ($1::text IS NULL OR TRUE)';
  const p = [owner || null];
  const [strategic, postSale, opps] = await Promise.all([
    // Estratégicos: Curva A, 90+ dias sem comprar, contato permitido e sem nenhuma tarefa aberta na fila
    crmPool.query(`
      WITH b AS (
        SELECT customer_id, SUM(net_amount) AS v, MAX(order_date) AS last_at
          FROM crm_orders WHERE ${VALID_ORDER} AND customer_id IS NOT NULL GROUP BY 1)
      SELECT c.id, c.name, b.v AS value, (${TODAY_BR} - b.last_at::date) AS days
        FROM crm_customers c JOIN b ON b.customer_id = c.id
       WHERE c.abc_class = 'A' AND (c.is_inactive IS FALSE OR c.is_inactive IS NULL)
         AND COALESCE(c.contact_preference, 'permitido') <> 'nao_contatar'
         AND b.last_at < ${TODAY_BR} - 90
         AND NOT EXISTS (SELECT 1 FROM crm_tasks t WHERE t.customer_id = c.id AND t.status IN ${OPEN_TASK})
         AND ($1::text IS NULL OR TRUE)
       ORDER BY b.v DESC`, p),
    crmPool.query(`
      SELECT t.id, t.title, t.due_date, c.name AS customer_name, COALESCE(NULLIF(t.assigned_name, ''), t.assigned_to) AS owner
        FROM crm_tasks t LEFT JOIN crm_customers c ON c.id = t.customer_id
       WHERE t.task_category = 'regua' AND t.status IN ${OPEN_TASK} AND t.due_date <= ${TODAY_BR} ${ownTask}
       ORDER BY t.due_date ASC`, p),
    crmPool.query(`
      SELECT op.id, op.desired_product, op.expected_date, op.estimated_value, op.lead_id, c.name AS customer_name,
             COALESCE(NULLIF(op.assigned_name, ''), op.assigned_to) AS owner
        FROM crm_opportunities op JOIN crm_customers c ON c.id = op.customer_id
       WHERE op.status = 'aberta' AND op.expected_date IS NOT NULL AND op.expected_date <= ${TODAY_BR} + 15 ${ownOpp}
       ORDER BY op.expected_date ASC`, p),
  ]);
  const fmt = (d) => (d ? new Date(d).toISOString().slice(0, 10).split('-').reverse().join('/') : null);
  return [
    {
      key: 'estrategicos_sem_contato',
      label: 'Clientes estratégicos aguardando contato',
      hint: 'Curva A, mais de 90 dias sem comprar e nenhuma tarefa aberta na fila.',
      count: strategic.rows.length,
      items: strategic.rows.slice(0, 6).map((r) => ({ id: r.id, title: r.name, detail: `${r.days} dias sem comprar`, value: Number(r.value) })),
      target: { route: '/clientes', preset: { abcFilter: 'A', recencyFilter: '90+', sortBy: 'rfv_v_desc' } },
    },
    {
      key: 'pos_venda_pendente',
      label: 'Tarefas de pós-vendas pendentes',
      hint: 'Passos da régua 24h–365d vencendo hoje ou já atrasados.',
      count: postSale.rows.length,
      items: postSale.rows.slice(0, 6).map((r) => ({ id: r.id, title: r.customer_name || r.title, detail: `${r.title.split(' — ')[0]} · vence ${fmt(r.due_date)}`, owner: r.owner })),
      target: { route: '/tarefas', preset: { statusFilter: 'pendente', categoryFilter: 'regua', dueFilter: 'ate_hoje' } },
    },
    {
      key: 'oportunidades_previsao',
      label: 'Oportunidades próximas da previsão de compra',
      hint: 'Necessidades em aberto com data prevista nos próximos 15 dias ou já vencida.',
      count: opps.rows.length,
      items: opps.rows.slice(0, 6).map((r) => ({
        id: r.id, title: r.customer_name, detail: `${r.desired_product} · previsão ${fmt(r.expected_date)}`,
        value: r.estimated_value == null ? null : Number(r.estimated_value), owner: r.owner, leadId: r.lead_id,
      })),
      target: { route: '/funil' },
    },
  ];
}

async function getRoutine({ email }) {
  if (!email) return { empty: 'Usuário sem e-mail: não dá para saber quais tarefas são suas.' };
  const DUE_OPEN = `t.status IN ${OPEN_TASK} AND t.due_date <= ${TODAY_BR}`;
  const DONE_TODAY = `t.status = 'concluida' AND (t.completed_at AT TIME ZONE 'America/Sao_Paulo')::date = ${TODAY_BR}`;
  const SELECT = `SELECT t.id, t.title, t.task_type, t.task_category, t.channel, t.priority, t.status, t.due_date, t.completed_at,
           c.id AS customer_id, c.name AS customer_name, tpl.default_owner AS template_owner
      FROM crm_tasks t
      LEFT JOIN crm_customers c ON c.id = t.customer_id
      LEFT JOIN crm_message_templates tpl ON tpl.id = t.template_id
     WHERE LOWER(COALESCE(t.assigned_to, '')) = $1`;
  // Contadores sem limite; a lista mostra as 40 abertas mais urgentes e as concluídas de hoje
  const [counts, open, done] = await Promise.all([
    crmPool.query(`SELECT COUNT(*) FILTER (WHERE ${DUE_OPEN})::int AS pending, COUNT(*) FILTER (WHERE ${DONE_TODAY})::int AS done
                     FROM crm_tasks t WHERE LOWER(COALESCE(t.assigned_to, '')) = $1`, [email]),
    crmPool.query(`${SELECT} AND ${DUE_OPEN}
     ORDER BY CASE t.priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 ELSE 3 END, t.due_date ASC LIMIT 40`, [email]),
    crmPool.query(`${SELECT} AND ${DONE_TODAY} ORDER BY t.completed_at DESC LIMIT 20`, [email]),
  ]);
  const tasks = [...open.rows, ...done.rows].map((r) => ({
    id: r.id,
    title: r.title,
    customerId: r.customer_id,
    customerName: r.customer_name,
    priority: r.priority,
    status: r.status,
    dueDate: r.due_date ? new Date(r.due_date).toISOString().slice(0, 10) : null,
    done: r.status === 'concluida',
    ...routineTaskMeta(r),
  }));
  const { pending, done: doneCount } = counts.rows[0];
  const total = pending + doneCount;
  return {
    pending,
    done: doneCount,
    progress: total ? Math.round((100 * doneCount) / total) : null,
    shownOpen: open.rows.length,
    tasks,
  };
}

const COMMERCIAL_FUNNELS = ['fun_comercial_dist', 'fun_comercial_rep'];

async function getFunnel({ owner, ownerId, ym, funnel = 'comercial' }) {
  const r = monthRange(ym);
  // Padrão: só os funis comerciais (Pós-vendas, Reconecta, Radar, Rifa e Cursos não são atendimento de venda)
  const funnelIds = funnel === 'all' ? null : (funnel && funnel !== 'comercial' ? [String(funnel)] : COMMERCIAL_FUNNELS);
  const pBase = [r.from, r.to, owner || null];
  const p = [...pBase, funnelIds];
  // Responsável do lead: texto livre (e-mail ou nome); casa com o e-mail ou com o nome do usuário filtrado
  const OWN = `($4::text[] IS NULL OR l.funnel_id = ANY($4::text[]))
               AND ($3::text IS NULL OR LOWER(COALESCE(l.assigned_to, '')) = $3::text
               OR EXISTS (SELECT 1 FROM crm_tasks tk WHERE tk.customer_id = l.customer_id AND LOWER(COALESCE(tk.assigned_to, '')) = $3::text
                          AND tk.opportunity_id IN (SELECT id FROM crm_opportunities WHERE lead_id = l.id)))`;
  const IN_MONTH = (col) => `${col} >= $1::date AND ${col} < $2::date + 1`;
  const [counts, perDay, contacts, appts, billed, funnelsRes] = await Promise.all([
    crmPool.query(`
      WITH first_stage AS (SELECT DISTINCT ON (funnel_id) funnel_id, id FROM crm_stages WHERE NOT is_won AND NOT is_lost ORDER BY funnel_id, "order" ASC)
      SELECT COUNT(*) FILTER (WHERE NOT s.is_won AND NOT s.is_lost AND COALESCE(l.status, 'active') <> 'lost')::int AS in_progress,
             COUNT(*) FILTER (WHERE NOT s.is_won AND NOT s.is_lost AND COALESCE(l.status, 'active') <> 'lost'
                              AND l.stage_id IN (SELECT id FROM first_stage))::int AS pending,
             COUNT(*) FILTER (WHERE (s.is_won OR s.is_lost) AND ${IN_MONTH('COALESCE(l.closed_at, l.updated_at)')})::int AS finished,
             COUNT(*) FILTER (WHERE s.is_won AND ${IN_MONTH('COALESCE(l.closed_at, l.updated_at)')})::int AS won,
             COUNT(*) FILTER (WHERE s.is_lost AND ${IN_MONTH('COALESCE(l.closed_at, l.updated_at)')})::int AS lost,
             COUNT(*) FILTER (WHERE s.is_won AND l.source_order_id IS NULL)::int AS awaiting_invoice,
             COUNT(*) FILTER (WHERE ${IN_MONTH('l.created_at')})::int AS new_leads,
             COUNT(*)::int AS total_leads
        FROM crm_leads l JOIN crm_stages s ON s.id = l.stage_id
       WHERE ${OWN}`, p),
    crmPool.query(`
      SELECT (l.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS d, COUNT(*)::int AS n
        FROM crm_leads l WHERE ${IN_MONTH('l.created_at')} AND ${OWN}
       GROUP BY 1 ORDER BY 1`, p),
    crmPool.query(`
      SELECT l.id, l.name, l.company, l.funnel_id, l.status, l.assigned_to, l.updated_at, l.created_at,
             s.title AS stage_title, s.is_won, s.is_lost, f.name AS funnel_name,
             EXISTS (SELECT 1 FROM crm_appointments a
                      WHERE (a.lead_id = l.id OR (l.customer_id IS NOT NULL AND a.customer_id = l.customer_id))
                        AND a.status = 'agendado' AND a.start_time >= NOW() - INTERVAL '1 day') AS has_appointment,
             (SELECT COALESCE(NULLIF(t.assigned_name, ''), t.assigned_to) FROM crm_tasks t
               WHERE t.opportunity_id IN (SELECT id FROM crm_opportunities WHERE lead_id = l.id)
               ORDER BY t.created_at DESC LIMIT 1) AS task_owner
        FROM crm_leads l JOIN crm_stages s ON s.id = l.stage_id LEFT JOIN crm_funnels f ON f.id = l.funnel_id
       WHERE (${IN_MONTH('l.created_at')} OR ${IN_MONTH('l.updated_at')}) AND ${OWN}
       ORDER BY l.updated_at DESC LIMIT 12`, p),
    crmPool.query(`
      SELECT COUNT(*) FILTER (WHERE ${IN_MONTH('a.start_time')})::int AS in_month,
             COUNT(*) FILTER (WHERE a.status = 'agendado' AND ${IN_MONTH('a.start_time')})::int AS pending
        FROM crm_appointments a
       WHERE a.status <> 'cancelado'
         AND ($4::text[] IS NULL OR a.lead_id IN (SELECT l.id FROM crm_leads l WHERE l.funnel_id = ANY($4::text[]))
              OR (a.lead_id IS NULL AND a.type <> 'visita_tecnica'))
         AND ($3::text IS NULL OR LOWER(COALESCE(a.created_by, '')) IN ($3::text, $5::text)
              OR a.lead_id IN (SELECT l.id FROM crm_leads l WHERE ${OWN}))`, [...p, ownerId || '']),
    crmPool.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(net_amount), 0) AS v FROM crm_orders
                    WHERE ${VALID_ORDER} AND order_date >= $1::date AND order_date <= $2::date AND ($3::text IS NULL OR TRUE)`, pBase),
    crmPool.query(`SELECT id, name FROM crm_funnels ORDER BY CASE WHEN id = ANY($1::text[]) THEN 0 ELSE 1 END, name`, [COMMERCIAL_FUNNELS]),
  ]);
  const c = counts.rows[0] || {};
  const closed = (c.won || 0) + (c.lost || 0);
  const byDay = new Map(perDay.rows.map((x) => [new Date(x.d).toISOString().slice(0, 10), x.n]));
  const series = Array.from({ length: r.days }, (_, i) => {
    const d = `${r.ym}-${String(i + 1).padStart(2, '0')}`;
    return { date: d, count: byDay.get(d) || 0 };
  });
  return {
    month: r.ym,
    funnel: funnel || 'comercial',
    funnelOptions: funnelsRes.rows.map((f) => ({ id: f.id, name: f.name })),
    totalLeads: c.total_leads || 0,
    cards: {
      inProgress: c.in_progress || 0,
      pending: c.pending || 0,
      appointments: appts.rows[0]?.in_month || 0,
      pendingAppointments: appts.rows[0]?.pending || 0,
      finished: c.finished || 0,
      awaitingInvoice: c.awaiting_invoice || 0,
      invoicedOrders: billed.rows[0]?.n || 0,
      invoicedValue: Number(billed.rows[0]?.v || 0),
      conversion: closed > 0 ? round1((100 * (c.won || 0)) / closed) : null,
      won: c.won || 0,
      lost: c.lost || 0,
    },
    newLeads: { total: c.new_leads || 0, series },
    contacts: contacts.rows.map((l) => ({
      id: l.id,
      name: l.name,
      company: l.company,
      funnelId: l.funnel_id,
      funnelName: l.funnel_name,
      stage: l.stage_title,
      status: deriveLeadStatus(l),
      attendant: l.assigned_to || l.task_owner || null,
      updatedAt: l.updated_at,
    })),
  };
}

async function getCommercialPanel({ isAdmin = false, userEmail = '', userId = '', owner = '', ym = '', funnel = 'comercial', from = '', to = '' } = {}) {
  if (!crmPool) return null;
  const me = String(userEmail || '').trim().toLowerCase();
  // Membro da equipe só vê o próprio recorte; admin e gestor podem filtrar por responsável
  const scopeOwner = isAdmin ? (String(owner || '').trim().toLowerCase() || null) : me || null;
  const routineEmail = isAdmin && scopeOwner ? scopeOwner : me;
  const [intelligence, alerts, routine, funnelData, todayTasks] = await Promise.all([
    isAdmin ? getIntelligence({ from, to }) : Promise.resolve(null),
    getAlerts({ owner: scopeOwner }),
    getRoutine({ email: routineEmail }),
    getFunnel({ owner: scopeOwner, ownerId: scopeOwner === me ? String(userId || '').toLowerCase() : '', ym, funnel }),
    crmPool.query(`
      SELECT COUNT(*) FILTER (WHERE due_date = ${TODAY_BR})::int AS today,
             COUNT(*) FILTER (WHERE due_date < ${TODAY_BR})::int AS overdue
        FROM crm_tasks WHERE status IN ${OPEN_TASK} AND ($1::text IS NULL OR LOWER(COALESCE(assigned_to, '')) = $1::text)`, [scopeOwner]),
  ]);
  return {
    scope: { isAdmin, owner: scopeOwner, routineEmail },
    intelligence,
    alerts,
    routine,
    funnel: { ...funnelData, tasksToday: todayTasks.rows[0].today, tasksOverdue: todayTasks.rows[0].overdue },
    updatedAt: new Date().toISOString(),
  };
}

module.exports = {
  computeIntelligence,
  routineTaskMeta,
  deriveLeadStatus,
  monthRange,
  getCommercialPanel,
};
