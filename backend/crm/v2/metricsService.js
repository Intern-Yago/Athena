'use strict';
/**
 * Métricas derivadas (seção 02/03/10 do Plano Diretor): ABC, RFV, recência, prioridade P0–P4 e indicadores.
 * Nada aqui é digitado: tudo vem de crm2.crm_orders através da visão materializada crm2.crm_customer_metrics.
 */

async function refreshMetrics(db) {
  try {
    await db.query('REFRESH MATERIALIZED VIEW CONCURRENTLY crm2.crm_customer_metrics');
  } catch (_) {
    await db.query('REFRESH MATERIALIZED VIEW crm2.crm_customer_metrics');
  }
}

const RECENCY_BANDS = [
  { code: '0-30', min: 0, max: 30 },
  { code: '31-90', min: 31, max: 90 },
  { code: '91-180', min: 91, max: 180 },
  { code: '181-365', min: 181, max: 365 },
  { code: '366+', min: 366, max: 100000 },
];

/** SQL da prioridade (seção 03): P0 pendência/tarefa vencida; P1 A recorrente >90d; P2 demais A >90d ou
 *  compra única de alto valor (>= ticket médio geral); P3 demais compradores >90d; P4 recentes. */
const PRIORITY_SQL = `
  CASE
    WHEN EXISTS (SELECT 1 FROM crm2.crm_interactions i WHERE i.customer_id = s.customer_id AND i.is_issue AND COALESCE(i.issue_status,'aberta') <> 'resolvida')
      OR EXISTS (SELECT 1 FROM crm2.crm_tasks t WHERE t.customer_id = s.customer_id AND t.status IN ('pendente','em_andamento','aguardando_resposta','reagendada') AND t.due_at < (date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'))
      THEN 0
    WHEN s.abc = 'A' AND s.frequency_type = 'recorrente' AND s.days_since_last > 90 THEN 1
    WHEN (s.abc = 'A' AND s.days_since_last > 90)
      OR (s.frequency_type = 'unica' AND s.days_since_last > 90 AND s.total_value >= (SELECT AVG(ticket) FROM crm2.crm_customer_metrics)) THEN 2
    WHEN s.days_since_last > 90 THEN 3
    ELSE 4
  END`;

function buildFilters(f = {}) {
  const where = ['c.merged_into_id IS NULL'];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const has = (v) => v !== undefined && v !== null && v !== '';
  if (has(f.abc)) where.push(`s.abc = ANY(${p([].concat(f.abc))})`);
  if (has(f.rfv)) where.push(`s.rfv_code = ${p(String(f.rfv))}`);
  if (has(f.recency)) {
    const b = RECENCY_BANDS.find((x) => x.code === f.recency);
    if (b) where.push(`s.days_since_last BETWEEN ${p(b.min)} AND ${p(b.max)}`);
  }
  if (has(f.origin)) where.push(`s.modality_mix = ${p(f.origin)}`);
  if (has(f.frequency)) where.push(`s.frequency_type = ${p(f.frequency)}`);
  if (has(f.bond)) where.push(`COALESCE(c.bond,'prospect') = ${p(f.bond)}`);
  if (has(f.equipment)) {
    const x = p(`%${f.equipment}%`);
    where.push(`EXISTS (SELECT 1 FROM crm2.crm_customer_equipments e WHERE e.customer_id = c.id AND (e.type ILIKE ${x} OR e.model ILIKE ${x}))`);
  }
  if (has(f.need)) {
    where.push(`EXISTS (SELECT 1 FROM crm2.crm_customer_needs n WHERE n.customer_id = c.id AND n.status IN ('aberta','encaminhada') AND n.product ILIKE ${p(`%${f.need}%`)})`);
  }
  if (has(f.search)) {
    const x = p(`%${f.search}%`);
    where.push(`(c.name ILIKE ${x} OR COALESCE(c.fantasy_name,'') ILIKE ${x} OR COALESCE(c.document_norm,'') LIKE ${x})`);
  }
  if (has(f.minDays)) where.push(`s.days_since_last >= ${p(Number(f.minDays))}`);
  if (has(f.priority)) where.push(`(${PRIORITY_SQL}) = ${p(Number(f.priority))}`);
  return { sql: where.join(' AND '), params };
}

async function listCustomers(db, filters = {}, { limit = 100, offset = 0, sort = 'priority' } = {}) {
  const { sql: whereSql, params } = buildFilters(filters);
  const order = {
    priority: 'priority ASC, s.total_value DESC NULLS LAST, s.days_since_last DESC',
    value: 's.total_value DESC NULLS LAST',
    recency: 's.days_since_last ASC NULLS LAST',
    name: 'c.name ASC',
  }[sort] || 'priority ASC';
  params.push(Math.min(Number(limit) || 100, 500), Number(offset) || 0);
  const { rows } = await db.query(`
    SELECT c.id, c.name, c.fantasy_name, c.document_norm, c.document_valid, c.phone, c.city, c.state,
           c.bond, c.origin, c.contact_preference, c.is_inactive, c.inactivity_reason, c.is_strategic,
           s.orders_count, s.total_value, s.total_distribuicao, s.total_representacao, s.ticket,
           s.first_order_at, s.last_order_at, s.days_since_last, s.modality_mix, s.frequency_type,
           s.abc, s.r_score, s.f_score, s.v_score, s.rfv_code,
           ${PRIORITY_SQL} AS priority,
           COUNT(*) OVER () AS total_count
      FROM crm2.crm_customer_scores s
      JOIN crm_customers c ON c.id = s.customer_id
     WHERE ${whereSql}
     ORDER BY ${order}
     LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return rows;
}

/** Ficha resumida (seção 04): totais por modalidade, primeira/última compra, ticket, ABC/RFV,
 *  equipamentos, necessidades, última interação, próxima tarefa e pendências. */
async function getCustomerSummary(db, customerId) {
  const [cust, score, orders, equipments, needs, lastInteraction, nextTask, openIssues, openTasks] = await Promise.all([
    db.query('SELECT * FROM crm_customers WHERE id = $1', [customerId]),
    db.query(`SELECT s.*, ${PRIORITY_SQL} AS priority FROM crm2.crm_customer_scores s WHERE s.customer_id = $1`, [customerId]),
    db.query(`SELECT o.*, (o.gross_value - o.discount_value - o.returned_value) AS net_value
                FROM crm2.crm_orders o WHERE o.customer_id = $1 ORDER BY o.ordered_at DESC`, [customerId]),
    db.query('SELECT * FROM crm2.crm_customer_equipments WHERE customer_id = $1 ORDER BY created_at DESC', [customerId]),
    db.query("SELECT * FROM crm2.crm_customer_needs WHERE customer_id = $1 AND status IN ('aberta','encaminhada') ORDER BY desired_date NULLS LAST", [customerId]),
    db.query('SELECT * FROM crm2.crm_interactions WHERE customer_id = $1 ORDER BY occurred_at DESC LIMIT 1', [customerId]),
    db.query(`SELECT * FROM crm2.crm_tasks WHERE customer_id = $1 AND status IN ('pendente','em_andamento','aguardando_resposta','reagendada')
               ORDER BY due_at LIMIT 1`, [customerId]),
    db.query("SELECT * FROM crm2.crm_interactions WHERE customer_id = $1 AND is_issue AND COALESCE(issue_status,'aberta') <> 'resolvida' ORDER BY occurred_at DESC", [customerId]),
    db.query(`SELECT COUNT(*)::int AS n FROM crm2.crm_tasks WHERE customer_id = $1 AND status IN ('pendente','em_andamento','aguardando_resposta','reagendada')`, [customerId]),
  ]);
  if (!cust.rows[0]) return null;
  return {
    customer: cust.rows[0],
    metrics: score.rows[0] || null, // null = sem compra: ABC/RFV não aplicáveis
    orders: orders.rows,
    equipments: equipments.rows,
    needs: needs.rows,
    last_interaction: lastInteraction.rows[0] || null,
    next_task: nextTask.rows[0] || null,
    open_issues: openIssues.rows,
    open_tasks: openTasks.rows[0].n,
  };
}

/** Indicadores gerenciais (seção 10). Sem filtros de período aqui: retorna a fotografia atual com data de referência. */
async function getIndicators(db, { from = null, to = null } = {}) {
  const period = [];
  const params = [];
  if (from) { params.push(from); period.push(`o.ordered_at >= $${params.length}`); }
  if (to) { params.push(to); period.push(`o.ordered_at <= $${params.length}`); }
  const periodSql = period.length ? `AND ${period.join(' AND ')}` : '';
  const vol = await db.query(`
    SELECT o.modality,
           COUNT(DISTINCT o.id)::int AS orders,
           COUNT(DISTINCT o.customer_id)::int AS buyers,
           COALESCE(SUM(o.gross_value - o.discount_value - o.returned_value), 0) AS volume
      FROM crm2.crm_orders o
     WHERE o.status IN ('valido','devolvido_parcial') ${periodSql}
     GROUP BY ROLLUP (o.modality)`, params);
  const dist = await db.query(`
    SELECT abc, COUNT(*)::int AS customers, SUM(total_value) AS volume FROM crm2.crm_customer_metrics GROUP BY abc ORDER BY abc`);
  const rec = await db.query(`
    SELECT CASE WHEN days_since_last <= 30 THEN '0-30' WHEN days_since_last <= 90 THEN '31-90'
                WHEN days_since_last <= 180 THEN '91-180' WHEN days_since_last <= 365 THEN '181-365' ELSE '366+' END AS band,
           COUNT(*)::int AS customers
      FROM crm2.crm_customer_metrics GROUP BY 1`);
  const freq = await db.query(`SELECT frequency_type, COUNT(*)::int AS customers FROM crm2.crm_customer_metrics GROUP BY 1`);
  const mix = await db.query(`SELECT modality_mix, COUNT(*)::int AS customers FROM crm2.crm_customer_metrics GROUP BY 1`);
  const conv = await db.query(`
    SELECT COUNT(*) FILTER (WHERE s.is_won)::int AS won, COUNT(*) FILTER (WHERE s.is_won OR s.is_lost)::int AS closed
      FROM crm_leads l JOIN crm_stages s ON s.id = l.stage_id
     WHERE l.funnel_id IN ('crm2-comercial','crm2-reconecta')`);
  const tasks = await db.query(`
    SELECT COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status = 'concluida')::int AS done,
           COUNT(*) FILTER (WHERE status IN ('pendente','em_andamento','aguardando_resposta','reagendada') AND due_at < (date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'))::int AS overdue,
           COUNT(*) FILTER (WHERE result IS NOT NULL AND result <> 'sem_resposta')::int AS answered
      FROM crm2.crm_tasks`);
  const needs = await db.query(`
    SELECT COUNT(*)::int AS open_needs, COALESCE(SUM(estimated_value),0) AS estimated
      FROM crm2.crm_customer_needs WHERE status IN ('aberta','encaminhada')`);
  const issues = await db.query(`SELECT COUNT(*)::int AS n FROM crm2.crm_interactions WHERE is_issue AND COALESCE(issue_status,'aberta') <> 'resolvida'`);
  const reactivated = await db.query(`
    SELECT COUNT(DISTINCT m.customer_id)::int AS n
      FROM crm2.crm_campaign_members m JOIN crm2.crm_campaigns c ON c.id = m.campaign_id
      JOIN crm2.crm_orders o ON o.customer_id = m.customer_id AND o.status IN ('valido','devolvido_parcial')
       AND o.ordered_at >= COALESCE(m.selected_at, c.started_at) AND NOT o.is_historical`);
  const refRow = await db.query('SELECT MAX(computed_at) AS computed_at FROM crm2.crm_customer_metrics');

  const byMod = {};
  let total = null;
  for (const r of vol.rows) {
    const entry = { orders: r.orders, buyers: r.buyers, volume: Number(r.volume),
      ticket: r.orders ? Math.round((Number(r.volume) / r.orders) * 100) / 100 : null };
    if (r.modality) byMod[r.modality] = entry; else total = entry;
  }
  const recompra = await db.query(`
    SELECT COUNT(*) FILTER (WHERE orders_count >= 2)::int AS rebuy, COUNT(*)::int AS buyers FROM crm2.crm_customer_metrics`);
  const rb = recompra.rows[0];
  const c = conv.rows[0];
  return {
    reference_at: refRow.rows[0].computed_at,
    volume: { total, ...byMod },
    rebuy: { buyers: rb.buyers, rebuyers: rb.rebuy, pct: rb.buyers ? Math.round((1000 * rb.rebuy) / rb.buyers) / 10 : null },
    abc: dist.rows.map((r) => ({ ...r, volume: Number(r.volume) })),
    recency: rec.rows,
    frequency: freq.rows,
    modality_mix: mix.rows,
    conversion: { won: c.won, closed: c.closed, pct: c.closed ? Math.round((1000 * c.won) / c.closed) / 10 : null },
    tasks: tasks.rows[0],
    demand: { open_needs: needs.rows[0].open_needs, estimated: Number(needs.rows[0].estimated) },
    open_issues: issues.rows[0].n,
    reactivated_customers: reactivated.rows[0].n,
  };
}

module.exports = { refreshMetrics, listCustomers, getCustomerSummary, getIndicators, PRIORITY_SQL, RECENCY_BANDS, buildFilters };
