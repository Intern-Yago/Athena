/**
 * Venda cruzada pelo parque de equipamentos (Plano Diretor, seção 03).
 * Lê o que o cliente já tem (itens comprados, parque cadastrado na ficha e equipamentos de assinatura)
 * e sugere os complementos das regras configuradas que ele ainda não comprou.
 * "Ausência de cadastro não comprova ausência de equipamento. Confirmar necessidade antes de ofertar."
 */
const { crmPool } = require('./db');
const { getSettings } = require('./crmSettingsService');

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function hasWord(text, word) {
  const w = norm(word).trim();
  if (!w) return false;
  if (w.length <= 4) return new RegExp(`(^|[^a-z0-9])${escapeRe(w)}([^a-z0-9]|$)`).test(text);
  return text.includes(w);
}
const matchesAny = (text, words) => (words || []).some((w) => hasWord(text, w));

async function loadParque(customerId = null) {
  const params = customerId ? [customerId] : [];
  const where = customerId ? 'AND o.customer_id = $1' : '';
  const [items, fichas, subs, opps] = await Promise.all([
    crmPool.query(`
      SELECT o.customer_id, string_agg(CONCAT_WS(' ', i.product_name, i.brand, i.model), ' | ') AS txt
        FROM crm_order_items i JOIN crm_orders o ON o.id = i.order_id
       WHERE o.status IN ('valido','confirmado','devolvido_parcial') AND o.customer_id IS NOT NULL ${where}
       GROUP BY o.customer_id`, params),
    crmPool.query(`SELECT id AS customer_id, equipments::text AS txt FROM crm_customers
                    WHERE equipments IS NOT NULL AND equipments::text NOT IN ('[]','null','{}') ${customerId ? 'AND id = $1' : ''}`, params),
    crmPool.query(`SELECT customer_id, string_agg(CONCAT_WS(' ', equipment_type, model), ' | ') AS txt
                     FROM subscription_equipment WHERE customer_id IS NOT NULL ${customerId ? 'AND customer_id = $1' : ''}
                    GROUP BY customer_id`, params).catch(() => ({ rows: [] })),
    crmPool.query(`SELECT customer_id, string_agg(desired_product, ' | ') AS txt FROM crm_opportunities
                    WHERE status = 'aberta' ${customerId ? 'AND customer_id = $1' : ''} GROUP BY customer_id`, params),
  ]);
  const map = new Map();
  const get = (id) => {
    if (!map.has(id)) map.set(id, { bought: '', parque: '', openOpp: '' });
    return map.get(id);
  };
  for (const r of items.rows) get(r.customer_id).bought += ` ${norm(r.txt)}`;
  for (const r of fichas.rows) get(r.customer_id).parque += ` ${norm(r.txt)}`;
  for (const r of subs.rows) get(r.customer_id).parque += ` ${norm(r.txt)}`;
  for (const r of opps.rows) get(r.customer_id).openOpp += ` ${norm(r.txt)}`;
  return map;
}

function suggestFor(p, rules) {
  const all = `${p.bought} ${p.parque}`;
  const out = [];
  for (const rule of rules) {
    if (!matchesAny(all, rule.palavras)) continue;
    const evidence = matchesAny(p.bought, rule.palavras) ? 'comprou' : 'parque cadastrado';
    const ofertas = rule.ofertas
      .filter((o) => !matchesAny(all, o.palavras) && !matchesAny(p.openOpp, o.palavras) && !hasWord(p.openOpp, o.nome))
      .map((o) => o.nome);
    if (ofertas.length) out.push({ base: rule.base, evidence, ofertas });
  }
  return out;
}

async function getCrossSellForCustomer(customerId) {
  if (!crmPool || !customerId) return { blocked: null, suggestions: [], evoluiu: null };
  const { cross_sell_rules: rules } = await getSettings();
  const [parque, cust, issue] = await Promise.all([
    loadParque(customerId),
    crmPool.query(`SELECT contact_preference, commercial_origin, rfv_f_count FROM crm_customers WHERE id = $1`, [customerId]),
    crmPool.query(`SELECT 1 FROM crm_interactions WHERE customer_id = $1 AND is_issue IS TRUE
                    AND COALESCE(issue_status, 'aberta') <> 'resolvida' LIMIT 1`, [customerId]),
  ]);
  const suggestions = suggestFor(parque.get(customerId) || { bought: '', parque: '', openOpp: '' }, rules);
  let blocked = null;
  if (issue.rows.length) blocked = 'Pendência de atendimento aberta: resolver antes de ofertar.';
  else if (['nao_contatar', 'restrito'].includes(cust.rows[0]?.contact_preference)) blocked = 'Cliente não aceita ofertas.';
  // Athena Evoluiu (Plano Diretor 03): apresentar a outra modalidade a quem só compra de uma delas
  const origin = String(cust.rows[0]?.commercial_origin || '').toLowerCase();
  let evoluiu = null;
  if (Number(cust.rows[0]?.rfv_f_count || 0) > 0) {
    if (origin === 'representacao') evoluiu = { oferta: 'Distribuição própria (Sigma Tools e Químicos SGT)', motivo: 'Compra só equipamentos da representação.' };
    else if (origin === 'distribuicao') evoluiu = { oferta: 'Equipamentos da representação', motivo: 'Compra só da distribuição própria; oferecer conforme necessidade.' };
  }
  return { blocked, suggestions, evoluiu };
}

async function listCrossSell({ limit = 8 } = {}) {
  if (!crmPool) return { customers: 0, byOffer: [], items: [] };
  const { cross_sell_rules: rules } = await getSettings();
  const parque = await loadParque();
  if (!parque.size) return { customers: 0, byOffer: [], items: [] };
  const ids = [...parque.keys()];
  const { rows: custs } = await crmPool.query(`
    SELECT c.id, c.name, c.abc_class, COALESCE(c.rfv_v_total, 0) AS total
      FROM crm_customers c
     WHERE c.id = ANY($1)
       AND (c.is_inactive IS FALSE OR c.is_inactive IS NULL)
       AND COALESCE(c.contact_preference, 'permitido') NOT IN ('nao_contatar', 'restrito')
       AND NOT EXISTS (SELECT 1 FROM crm_interactions i WHERE i.customer_id = c.id AND i.is_issue IS TRUE
                         AND COALESCE(i.issue_status, 'aberta') <> 'resolvida')`, [ids]);
  const byOffer = new Map();
  const items = [];
  for (const c of custs) {
    const sug = suggestFor(parque.get(c.id), rules);
    if (!sug.length) continue;
    items.push({ customer_id: c.id, name: c.name, abc_class: c.abc_class, total: Number(c.total), suggestions: sug });
    for (const s of sug) for (const o of s.ofertas) {
      const k = `${s.base} → ${o}`;
      byOffer.set(k, (byOffer.get(k) || 0) + 1);
    }
  }
  const abcRank = { A: 0, B: 1, C: 2 };
  items.sort((a, b) => (abcRank[a.abc_class] ?? 3) - (abcRank[b.abc_class] ?? 3) || b.total - a.total);
  return {
    customers: items.length,
    byOffer: [...byOffer.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    items: items.slice(0, limit),
  };
}

module.exports = { getCrossSellForCustomer, listCrossSell, _suggestFor: suggestFor, _norm: norm };

/**
 * Ficha resumida do cliente (Plano Diretor 04): próxima tarefa, tarefas abertas, pendências,
 * última interação e oportunidades/necessidades, para a aba "Pós-venda & Necessidades".
 */
async function getCustomerRelationship(customerId) {
  if (!crmPool || !customerId) return null;
  const OPEN = "('pendente','em_andamento','aguardando_resposta','reagendada')";
  const [tasks, issues, lastInt, opps, crossSell] = await Promise.all([
    crmPool.query(`SELECT id, title, due_date, status, priority, task_category, COALESCE(NULLIF(assigned_name, ''), assigned_to) AS owner
                     FROM crm_tasks WHERE customer_id = $1 AND status IN ${OPEN} ORDER BY due_date ASC LIMIT 10`, [customerId]),
    crmPool.query(`SELECT id, summary, occurred_at, author_name FROM crm_interactions
                    WHERE customer_id = $1 AND is_issue IS TRUE AND COALESCE(issue_status, 'aberta') <> 'resolvida'
                    ORDER BY occurred_at DESC LIMIT 10`, [customerId]),
    crmPool.query(`SELECT summary, occurred_at, author_name, channel FROM crm_interactions
                    WHERE customer_id = $1 ORDER BY occurred_at DESC NULLS LAST LIMIT 1`, [customerId]),
    crmPool.query(`SELECT id, desired_product, quantity, estimated_value, expected_date, status, origin, funnel_slug,
                          COALESCE(NULLIF(assigned_name, ''), assigned_to) AS owner, loss_reason, context, created_at, closed_at
                     FROM crm_opportunities WHERE customer_id = $1
                    ORDER BY (status = 'aberta') DESC, created_at DESC LIMIT 20`, [customerId]),
    getCrossSellForCustomer(customerId).catch(() => null),
  ]);
  return {
    nextTask: tasks.rows[0] || null,
    openTasks: tasks.rows,
    openIssues: issues.rows,
    lastInteraction: lastInt.rows[0] || null,
    opportunities: opps.rows.map((o) => ({ ...o, quantity: Number(o.quantity || 0), estimated_value: o.estimated_value == null ? null : Number(o.estimated_value) })),
    crossSell,
  };
}

module.exports.getCustomerRelationship = getCustomerRelationship;
