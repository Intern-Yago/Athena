const { crmPool, initCrmSchema } = require('./db');

function scoreRecency(days) {
  if (days === null || days === undefined || !Number.isFinite(days)) return null;
  if (days <= 30) return 5;
  if (days <= 90) return 4;
  if (days <= 180) return 3;
  if (days <= 365) return 2;
  return 1;
}

function scoreFrequency(orderCount) {
  if (!orderCount || orderCount <= 0) return null;
  if (orderCount >= 5) return 5;
  if (orderCount === 4) return 4;
  if (orderCount === 3) return 3;
  if (orderCount === 2) return 2;
  return 1;
}

function scoreValueByAbc(abcClass) {
  if (abcClass === 'A') return 5;
  if (abcClass === 'B') return 3;
  if (abcClass === 'C') return 1;
  return null;
}

/**
 * Classificação pura de ABC, RFV e Prioridade (P0–P4) — fácil de testar unitariamente.
 */
function computeAbcRfvMetrics(buyers = [], { referenceDate = new Date(), p0CustomerIds = new Set() } = {}) {
  const refMs = referenceDate instanceof Date ? referenceDate.getTime() : new Date(referenceDate).getTime();
  const validBuyers = buyers
    .filter((b) => Number(b.order_count) > 0 && Number(b.total_value) > 0)
    .map((b) => ({
      customer_id: String(b.customer_id),
      order_count: Number(b.order_count),
      total_value: Number(Number(b.total_value).toFixed(2)),
      last_order_date: b.last_order_date,
      origin_mode: b.origin_mode || 'distribuicao',
    }))
    .sort((a, b) => (b.total_value - a.total_value) || a.customer_id.localeCompare(b.customer_id));

  const grandTotal = validBuyers.reduce((sum, b) => sum + b.total_value, 0);
  let cumulative = 0;

  return validBuyers.map((b) => {
    const prevCumPct = grandTotal > 0 ? (cumulative / grandTotal) * 100 : 0;
    cumulative += b.total_value;
    const sharePct = grandTotal > 0 ? (b.total_value / grandTotal) * 100 : 0;
    const cumPct = grandTotal > 0 ? (cumulative / grandTotal) * 100 : 0;

    // A inclui clientes até atingir ou ultrapassar 80%; B os seguintes até atingir/ultrapassar 95%; C os restantes.
    let abc_class = 'C';
    if (prevCumPct < 80) abc_class = 'A';
    else if (prevCumPct < 95) abc_class = 'B';

    const lastMs = b.last_order_date ? new Date(b.last_order_date).getTime() : refMs;
    const r_days = Math.max(0, Math.floor((refMs - lastMs) / (1000 * 60 * 60 * 24)));
    const r_score = scoreRecency(r_days);
    const f_score = scoreFrequency(b.order_count);
    const v_score = scoreValueByAbc(abc_class);
    const rfv_code = `${r_score}${f_score}${v_score}`;

    let priority_band = 'P4';
    if (p0CustomerIds.has(b.customer_id)) {
      priority_band = 'P0';
    } else if (abc_class === 'A' && b.order_count >= 2 && r_days > 90) {
      priority_band = 'P1';
    } else if ((abc_class === 'A' && r_days > 90) || (b.order_count === 1 && b.total_value >= 15000 && r_days > 90)) {
      priority_band = 'P2';
    } else if (r_days > 90) {
      priority_band = 'P3';
    } else {
      priority_band = 'P4';
    }

    return {
      ...b,
      share_pct: Number(sharePct.toFixed(2)),
      cum_pct: Number(cumPct.toFixed(2)),
      abc_class,
      r_days,
      r_score,
      f_score,
      v_score,
      rfv_code,
      priority_band,
    };
  });
}

async function recalculateAllCustomerMetrics({ referenceDate = new Date() } = {}) {
  await initCrmSchema();

  const [ordersRes, p0IssuesRes, p0TasksRes] = await Promise.all([
    crmPool.query(`
      SELECT customer_id,
             COUNT(*)::int AS order_count,
             SUM(GREATEST(0, net_amount - COALESCE(return_amount, 0)))::numeric(14,2) AS total_value,
             MAX(order_date) AS last_order_date,
             CASE
               WHEN COUNT(DISTINCT origin) > 1 THEN 'ambos'
               ELSE MAX(origin)
             END AS origin_mode
      FROM crm_orders
      WHERE status = 'valido'
      GROUP BY customer_id
    `),
    crmPool.query(`
      SELECT DISTINCT customer_id
      FROM crm_interactions
      WHERE is_issue = true AND COALESCE(issue_status, 'aberta') <> 'resolvido'
    `),
    crmPool.query(`
      SELECT DISTINCT customer_id
      FROM crm_tasks
      WHERE status IN ('pendente', 'em_andamento') AND due_date < CURRENT_DATE
    `),
  ]);

  const p0Set = new Set([
    ...p0IssuesRes.rows.map((r) => String(r.customer_id)),
    ...p0TasksRes.rows.map((r) => String(r.customer_id)),
  ]);

  const metrics = computeAbcRfvMetrics(ordersRes.rows, { referenceDate, p0CustomerIds: p0Set });

  const client = await crmPool.connect();
  try {
    await client.query('BEGIN');

    // Limpa métricas de prospects sem compra válida
    await client.query(`
      UPDATE crm_customers
      SET abc_class = NULL,
          rfv_r_days = NULL,
          rfv_f_count = 0,
          rfv_v_total = 0,
          rfv_r_score = NULL,
          rfv_f_score = NULL,
          rfv_v_score = NULL,
          rfv_code = NULL,
          priority_band = CASE WHEN id = ANY($1::varchar[]) THEN 'P0' ELSE NULL END,
          metrics_updated_at = NOW()
      WHERE id NOT IN (SELECT DISTINCT customer_id FROM crm_orders WHERE status = 'valido')
    `, [[...p0Set]]);

    for (const m of metrics) {
      await client.query(
        `UPDATE crm_customers
         SET relationship_type = 'comprador',
             commercial_origin = $2,
             abc_class = $3,
             rfv_r_days = $4,
             rfv_f_count = $5,
             rfv_v_total = $6,
             rfv_r_score = $7,
             rfv_f_score = $8,
             rfv_v_score = $9,
             rfv_code = $10,
             priority_band = $11,
             metrics_updated_at = NOW()
         WHERE id = $1`,
        [
          m.customer_id,
          m.origin_mode,
          m.abc_class,
          m.r_days,
          m.order_count,
          m.total_value,
          m.r_score,
          m.f_score,
          m.v_score,
          m.rfv_code,
          m.priority_band,
        ]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const summary = {
    totalBuyers: metrics.length,
    abc: { A: 0, B: 0, C: 0 },
    abcValue: { A: 0, B: 0, C: 0 },
    priority: { P0: 0, P1: 0, P2: 0, P3: 0, P4: 0 },
  };
  for (const m of metrics) {
    summary.abc[m.abc_class]++;
    summary.abcValue[m.abc_class] = Number((summary.abcValue[m.abc_class] + m.total_value).toFixed(2));
    summary.priority[m.priority_band]++;
  }
  return summary;
}

async function getCustomerOrdersSummary(customerId) {
  const [custRes, ordersRes] = await Promise.all([
    crmPool.query(
      `SELECT id, name, relationship_type, commercial_origin, contact_preference,
              document_pending_review, abc_class, rfv_r_days, rfv_f_count,
              rfv_v_total, rfv_r_score, rfv_f_score, rfv_v_score, rfv_code, priority_band, metrics_updated_at
       FROM crm_customers WHERE id = $1`,
      [customerId]
    ),
    crmPool.query(
      `SELECT o.*,
              COALESCE((SELECT json_agg(json_build_object('id', i.id, 'product_name', i.product_name, 'sku', i.sku,
                                         'quantity', i.quantity, 'unit_price', i.unit_price, 'total_price', i.total_price)
                                        ORDER BY i.total_price DESC NULLS LAST)
                          FROM crm_order_items i WHERE i.order_id = o.id), '[]'::json) AS items
         FROM crm_orders o WHERE o.customer_id = $1 ORDER BY o.order_date DESC, o.created_at DESC`,
      [customerId]
    ),
  ]);

  const valid = ordersRes.rows.filter((o) => o.status === 'valido');
  const distTotal = valid
    .filter((o) => o.origin === 'distribuicao')
    .reduce((s, o) => s + Math.max(0, Number(o.net_amount || 0) - Number(o.return_amount || 0)), 0);
  const repTotal = valid
    .filter((o) => o.origin === 'representacao')
    .reduce((s, o) => s + Math.max(0, Number(o.net_amount || 0) - Number(o.return_amount || 0)), 0);
  const total = distTotal + repTotal;

  return {
    metrics: custRes.rows[0] || null,
    totals: {
      distribuicao: Number(distTotal.toFixed(2)),
      representacao: Number(repTotal.toFixed(2)),
      consolidado: Number(total.toFixed(2)),
      ordersCount: valid.length,
      ticketMedio: valid.length > 0 ? Number((total / valid.length).toFixed(2)) : 0,
      firstOrderDate: valid.length > 0 ? valid[valid.length - 1].order_date : null,
      lastOrderDate: valid.length > 0 ? valid[0].order_date : null,
    },
    orders: ordersRes.rows,
  };
}

async function findPotentialDuplicateCustomers() {
  const { rows } = await crmPool.query(`
    SELECT a.id AS imported_id, a.name AS imported_name, COALESCE(a.cnpj, a.cpf) AS imported_doc,
           b.id AS legacy_id, b.name AS legacy_name, b.phone AS legacy_phone
    FROM crm_customers a
    JOIN crm_customers b ON a.id <> b.id
    WHERE a.id LIKE 'cust_imp_%'
      AND b.id NOT LIKE 'cust_imp_%'
      AND COALESCE(b.cnpj, '') = '' AND COALESCE(b.cpf, '') = ''
      AND (
        LOWER(TRIM(b.name)) LIKE '%' || LOWER(SPLIT_PART(TRIM(a.name), ' ', 1)) || '%'
        AND LENGTH(SPLIT_PART(TRIM(a.name), ' ', 1)) >= 5
      )
    ORDER BY a.name ASC
    LIMIT 60
  `);
  return rows;
}

let dailyIntelTimer = null;
function startDailyIntelligenceScheduler() {
  if (dailyIntelTimer || !crmPool) return;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  dailyIntelTimer = setInterval(() => {
    recalculateAllCustomerMetrics()
      .then((s) => console.log(`[CRM 2.0] Recálculo diário ABC/RFV concluído: ${s.totalBuyers} compradores.`))
      .catch((e) => console.warn('[CRM 2.0] Falha no recálculo diário ABC/RFV:', e.message));
  }, ONE_DAY_MS);
  if (dailyIntelTimer.unref) dailyIntelTimer.unref();
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Ranking de clientes pelo valor comprado (pedidos válidos, líquido de devolução),
 * no mesmo critério da curva ABC, mas com período opcional.
 */
async function getCustomerRanking({ from = null, to = null, limit = 20, order = 'desc', supplier = null } = {}) {
  await initCrmSchema();
  const de = from && DATE_RE.test(String(from)) ? String(from) : null;
  const ate = to && DATE_RE.test(String(to)) ? String(to) : null;
  const l = Math.min(500, Math.max(1, parseInt(limit, 10) || 20));
  const dir = String(order).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const fornecedor = supplier ? String(supplier).trim() : null;

  const params = [de, ate, fornecedor || null];
  const filtro = `o.status = 'valido'
        AND ($1::date IS NULL OR o.order_date >= $1::date)
        AND ($2::date IS NULL OR o.order_date <= $2::date)
        AND ($3::text IS NULL OR o.supplier ILIKE '%' || $3::text || '%')`;

  const [rowsRes, totRes] = await Promise.all([
    crmPool.query(`
      SELECT c.id AS customer_id,
             COALESCE(NULLIF(c.fantasy_name, ''), c.name) AS nome,
             c.name AS razao_social,
             c.city AS cidade, c.state AS uf, c.abc_class AS classe_abc,
             COUNT(*)::int AS pedidos,
             SUM(GREATEST(0, o.net_amount - COALESCE(o.return_amount, 0)))::numeric(14,2) AS valor_total,
             MIN(o.order_date) AS primeira_compra,
             MAX(o.order_date) AS ultima_compra
        FROM crm_orders o
        JOIN crm_customers c ON c.id = o.customer_id
       WHERE ${filtro}
       GROUP BY c.id
      HAVING SUM(GREATEST(0, o.net_amount - COALESCE(o.return_amount, 0))) > 0
       ORDER BY valor_total ${dir}, ultima_compra DESC
       LIMIT ${l}
    `, params),
    crmPool.query(`
      SELECT COUNT(DISTINCT o.customer_id)::int AS clientes,
             COUNT(*)::int AS pedidos,
             COALESCE(SUM(GREATEST(0, o.net_amount - COALESCE(o.return_amount, 0))), 0)::numeric(14,2) AS valor_total
        FROM crm_orders o
       WHERE ${filtro}
    `, params),
  ]);

  const total = Number(totRes.rows[0].valor_total) || 0;
  const ranking = rowsRes.rows.map((r, i) => {
    const valor = Number(r.valor_total);
    return {
      posicao: i + 1,
      ...r,
      valor_total: valor,
      ticket_medio: Number((valor / r.pedidos).toFixed(2)),
      participacao_pct: total > 0 ? Number(((valor / total) * 100).toFixed(1)) : 0,
    };
  });

  return {
    periodo: { de, ate },
    fornecedor: fornecedor || null,
    criterio: 'Soma dos pedidos válidos do CRM (Omie, site e manuais), valor líquido menos devoluções.',
    totais: { clientes: totRes.rows[0].clientes, pedidos: totRes.rows[0].pedidos, valor_total: total },
    ranking,
  };
}

module.exports = {
  getCustomerRanking,
  scoreRecency,
  scoreFrequency,
  scoreValueByAbc,
  computeAbcRfvMetrics,
  recalculateAllCustomerMetrics,
  getCustomerOrdersSummary,
  findPotentialDuplicateCustomers,
  startDailyIntelligenceScheduler,
};
