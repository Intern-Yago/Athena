const crypto = require('crypto');
const { crmPool } = require('./db');

const NATHALIA_EMAIL = 'admathenas2026@gmail.com';
const NATHALIA_NAME = 'Nathália (Pós-Venda)';

const DEFAULT_TEMPLATES = [
  // 1-7: Régua 24h a 365d
  {
    code: 'regua_24h',
    category: 'regua',
    title: 'Régua 24h — Confirmação de Entrega e Boas-Vindas',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 1,
    body: 'Olá {{nome}}, tudo bem? Aqui é a Nathália do Pós-Venda da Athena Soluções Automotivas! Passando para confirmar se o seu pedido chegou tudo certinho e se precisa de alguma ajuda inicial na instalação ou uso.',
  },
  {
    code: 'regua_7d',
    category: 'regua',
    title: 'Régua 7d — Check-in de Uso e Dúvidas',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 7,
    body: 'Oi {{nome}}, tudo bem? Já faz 1 semana da sua compra com a Athena! Como está sendo o uso na oficina? Se tiver qualquer dúvida técnica ou precisar de dica de operação, pode contar comigo.',
  },
  {
    code: 'regua_30d',
    category: 'regua',
    title: 'Régua 30d — Pesquisa de Satisfação (NPS) + Cross-sell',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 30,
    body: 'Olá {{nome}}! Completou 30 dias da sua compra na Athena. De 0 a 10, como você avalia o equipamento/produto e nosso atendimento? Aproveito para perguntar se há alguma outra demanda na oficina este mês.',
  },
  {
    code: 'regua_60d',
    category: 'regua',
    title: 'Régua 60d — Manutenção Preventiva e Reposição',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 60,
    body: 'Oi {{nome}}, tudo certo por aí? Aqui é a Nathália da Athena. Passando para saber como estão os equipamentos e se precisa repor algum insumo, químico ou acessório para manter a oficina rodando 100%.',
  },
  {
    code: 'regua_90d',
    category: 'regua',
    title: 'Régua 90d — Revisão Trimestral de Carteira',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 90,
    body: 'Olá {{nome}}, tudo bem? Faz 3 meses desde o último pedido aqui na Athena! Chegaram novidades e condições especiais para clientes parceiros. Posso te mandar o que temos de destaque para a sua oficina?',
  },
  {
    code: 'regua_180d',
    category: 'regua',
    title: 'Régua 180d — Check-up Semestral & Expansão',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 180,
    body: 'Oi {{nome}}! Já faz 6 meses desde a sua última compra com a Athena. Como está o movimento na oficina? Se estiver planejando ampliar algum serviço (diagnóstico, ar-condicionado, alinhamento, estética), nosso consultor pode montar uma condição especial.',
  },
  {
    code: 'regua_365d',
    category: 'regua',
    title: 'Régua 365d — Aniversário de Compra & Renovação',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 365,
    body: 'Olá {{nome}}, tudo bem? Hoje completa 1 ano da sua compra com a Athena Soluções Automotivas! Queremos agradecer pela parceria e oferecer uma revisão/condição exclusiva de cliente fiel para o próximo investimento da sua oficina.',
  },

  // 8-12: Operação Reconecta
  {
    code: 'reconecta_p0',
    category: 'reconecta',
    title: 'Reconecta P0 — Cliente Curva A Inativo (>90d)',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 90,
    body: 'Olá {{nome}}, tudo bem? Aqui é a Nathália da Athena. Notei que faz {{dias_sem_compra}} dias desde o seu último pedido conosco e, como você é um dos nossos clientes prioritários (Curva {{curva}}), queria saber como estão as coisas na oficina e em que podemos ajudar hoje!',
  },
  {
    code: 'reconecta_p1',
    category: 'reconecta',
    title: 'Reconecta P1 — Cliente Curva A/B em Atenção',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 60,
    body: 'Oi {{nome}}, tudo bem? Aqui é a Nathália da Athena! Passando para dar um oi, saber se os equipamentos estão 100% e ver se você está precisando de alguma cotação de ferramentas, químicos ou equipamentos para este mês.',
  },
  {
    code: 'reconecta_p2',
    category: 'reconecta',
    title: 'Reconecta P2 — Reativação Curva B/C',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 90,
    body: 'Olá {{nome}}, tudo certo? Aqui é a Nathália da Athena Soluções Automotivas. Faz um tempinho que não nos falamos ({{dias_sem_compra}} dias) e queria compartilhar nossas condições atualizadas para oficinas parceiras. Posso te enviar?',
  },
  {
    code: 'reconecta_sem_resposta',
    category: 'reconecta',
    title: 'Reconecta — 2ª Tentativa Leve (Sem Resposta)',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: null,
    body: 'Oi {{nome}}, sei que a correria na oficina é grande! Só passando para deixar meu contato à disposição caso precise de qualquer cotação ou suporte técnico com a Athena.',
  },
  {
    code: 'reconecta_resgate_diretoria',
    category: 'reconecta',
    title: 'Reconecta — Resgate VIP / Diretoria',
    channel: 'whatsapp',
    default_owner: 'diretoria',
    trigger_days: null,
    body: 'Olá {{nome}}, tudo bem? Estamos revisando nossos clientes parceiros mais importantes aqui na Athena e fiz questão de falar pessoalmente com você para saber se houve alguma pendência ou como podemos apoiar a sua oficina neste momento.',
  },

  // 13-16: Comercial & Indicação
  {
    code: 'comercial_orcamento_enviado',
    category: 'comercial',
    title: 'Comercial — Confirmação de Orçamento Enviado',
    channel: 'whatsapp',
    default_owner: 'comercial',
    trigger_days: null,
    body: 'Olá {{nome}}, acabei de enviar o orçamento completo conforme conversamos! Conseguiu visualizar certinho? Qualquer dúvida sobre prazo, parcelamento ou especificação técnica, estou por aqui.',
  },
  {
    code: 'comercial_followup_48h',
    category: 'comercial',
    title: 'Comercial — Follow-up 48h Pós-Orçamento',
    channel: 'whatsapp',
    default_owner: 'comercial',
    trigger_days: 2,
    body: 'Oi {{nome}}, tudo bem? Passando para saber o que achou da proposta que enviamos! Se quiser ajustar a condição de pagamento ou comparar outro modelo, consigo ver uma alternativa para fecharmos ainda esta semana.',
  },
  {
    code: 'comercial_convite_showroom',
    category: 'comercial',
    title: 'Comercial — Convite para Showroom / Demonstração',
    channel: 'whatsapp',
    default_owner: 'comercial',
    trigger_days: null,
    body: 'Olá {{nome}}! Estamos com demonstração ativa no nosso showroom da Athena em Brasília. Se quiser conhecer o equipamento na prática e tomar um café com a gente, qual melhor dia e horário para você?',
  },
  {
    code: 'comercial_indicacao',
    category: 'comercial',
    title: 'Comercial — Pedido de Indicação para Cliente Satisfeito',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: null,
    body: 'Que ótimo saber que está satisfeito, {{nome}}! Se você conhecer algum amigo dono de oficina que também precise de equipamentos ou ferramentas de qualidade, pode passar meu contato que damos um atendimento VIP pela sua indicação.',
  },

  // 17-19: Handoff (3 Funis)
  {
    code: 'handoff_comercial_dist',
    category: 'handoff',
    title: 'Handoff → Comercial Distribuidora (Sigma / Químicos / Ferramentas)',
    channel: 'whatsapp',
    default_owner: 'comercial',
    trigger_days: null,
    body: 'Olá {{nome}}! Aqui é da equipe Comercial Distribuidora da Athena. A Nathália me passou que você tem interesse em ferramentas/insumos para a oficina — já estou separando as melhores condições para você!',
  },
  {
    code: 'handoff_comercial_rep',
    category: 'handoff',
    title: 'Handoff → Comercial Representação (Equipamentos / Máquinas)',
    channel: 'whatsapp',
    default_owner: 'comercial',
    trigger_days: null,
    body: 'Olá {{nome}}! Aqui é da consultoria de Equipamentos da Athena. A Nathália me sinalizou o seu interesse e já preparei as opções técnicas e comerciais para avaliarmos juntos.',
  },
  {
    code: 'handoff_assistencia',
    category: 'handoff',
    title: 'Handoff → Assistência Técnica / Manutenção',
    channel: 'whatsapp',
    default_owner: 'assistencia',
    trigger_days: null,
    body: 'Olá {{nome}}! Aqui é da Assistência Técnica da Athena. A Nathália abriu seu chamado conosco — pode me enviar um vídeo curto ou foto do equipamento para agilizar o diagnóstico?',
  },
];

const REGUA_MILESTONES = [
  { days: 1, code: 'regua_24h', label: '24h Pós-Compra' },
  { days: 7, code: 'regua_7d', label: '7 dias Pós-Compra' },
  { days: 30, code: 'regua_30d', label: '30 dias (NPS)' },
  { days: 60, code: 'regua_60d', label: '60 dias (Preventiva)' },
  { days: 90, code: 'regua_90d', label: '90 dias (Trimestral)' },
  { days: 180, code: 'regua_180d', label: '180 dias (Semestral)' },
  { days: 365, code: 'regua_365d', label: '365 dias (Aniversário)' },
];

async function seedDefaultTemplates() {
  if (!crmPool) return { seeded: 0 };
  let seeded = 0;
  for (const t of DEFAULT_TEMPLATES) {
    const id = `tpl_${t.code}`;
    const res = await crmPool.query(
      `INSERT INTO crm_message_templates (id, code, category, title, channel, default_owner, trigger_days, body, version, is_active, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, true, NOW())
       ON CONFLICT (code) DO NOTHING`,
      [id, t.code, t.category, t.title, t.channel, t.default_owner, t.trigger_days, t.body]
    );
    if (res.rowCount > 0) seeded++;
  }
  return { seeded, total: DEFAULT_TEMPLATES.length };
}

async function listTemplates({ category = '' } = {}) {
  if (!crmPool) return [];
  await seedDefaultTemplates();
  const params = [];
  let where = 'WHERE is_active IS TRUE';
  if (category && category !== 'all') {
    params.push(category);
    where += ` AND category = $${params.length}`;
  }
  const res = await crmPool.query(
    `SELECT * FROM crm_message_templates ${where} ORDER BY category ASC, COALESCE(trigger_days, 9999) ASC, title ASC`,
    params
  );
  return res.rows;
}

function renderTemplateBody(body, customer = {}) {
  const firstName = String(customer.name || customer.fantasy_name || 'parceiro').trim().split(/\s+/)[0];
  return String(body || '')
    .replace(/\{\{nome\}\}/gi, firstName)
    .replace(/\{\{dias_sem_compra\}\}/gi, customer.rfv_r_days != null ? String(customer.rfv_r_days) : 'alguns')
    .replace(/\{\{curva\}\}/gi, customer.abc_class || 'A');
}

async function generateReguaTasks() {
  if (!crmPool) return { created: 0 };
  await seedDefaultTemplates();

  const ordersRes = await crmPool.query(`
    SELECT o.id AS order_id, o.customer_id, COALESCE(o.delivery_date, o.order_date) AS base_date,
           o.origin, o.net_amount, c.name AS customer_name, c.priority_band, c.contact_preference, c.is_inactive
    FROM crm_orders o
    JOIN crm_customers c ON c.id = o.customer_id
    WHERE o.status = 'confirmado'
      AND (c.is_inactive IS FALSE OR c.is_inactive IS NULL)
      AND COALESCE(c.contact_preference, 'permitido') <> 'nao_contatar'
  `);

  const now = new Date();
  const minWindow = new Date(now.getTime() - 30 * 86400000);
  const maxWindow = new Date(now.getTime() + 7 * 86400000);

  let created = 0;
  for (const row of ordersRes.rows) {
    const base = new Date(row.base_date);
    if (Number.isNaN(base.getTime())) continue;

    for (const m of REGUA_MILESTONES) {
      const due = new Date(base.getTime() + m.days * 86400000);
      if (due < minWindow || due > maxWindow) continue;

      const dueStr = due.toISOString().slice(0, 10);
      const dedupKey = `regua:${row.order_id}:${m.days}d`;
      const id = `tsk_${crypto.randomBytes(6).toString('hex')}`;
      const res = await crmPool.query(
        `INSERT INTO crm_tasks (
           id, customer_id, order_id, task_type, task_category, campaign, channel,
           template_id, title, due_date, assigned_to, assigned_name, priority, status, dedup_key
         ) VALUES ($1,$2,$3,$4,'regua','Regua 24h-365d','whatsapp',$5,$6,$7,$8,$9,$10,'pendente',$11)
         ON CONFLICT (dedup_key) DO NOTHING`,
        [
          id,
          row.customer_id,
          row.order_id,
          m.code,
          `tpl_${m.code}`,
          `${m.label} — ${row.customer_name}`,
          dueStr,
          NATHALIA_EMAIL,
          NATHALIA_NAME,
          row.priority_band || 'P2',
          dedupKey,
        ]
      );
      if (res.rowCount > 0) created++;
    }
  }
  return { created, scannedOrders: ordersRes.rows.length };
}

async function generateReconectaTasks() {
  if (!crmPool) return { created: 0 };
  await seedDefaultTemplates();

  const ym = new Date().toISOString().slice(0, 7); // YYYY-MM
  const todayStr = new Date().toISOString().slice(0, 10);

  const custRes = await crmPool.query(`
    SELECT id, name, abc_class, priority_band, rfv_r_days
    FROM crm_customers
    WHERE priority_band IN ('P0', 'P1', 'P2')
      AND (is_inactive IS FALSE OR is_inactive IS NULL)
      AND COALESCE(contact_preference, 'permitido') <> 'nao_contatar'
    ORDER BY priority_band ASC, rfv_v_total DESC NULLS LAST
  `);

  let created = 0;
  for (const c of custRes.rows) {
    const code = c.priority_band === 'P0' ? 'reconecta_p0' : c.priority_band === 'P1' ? 'reconecta_p1' : 'reconecta_p2';
    const dedupKey = `reconecta:${c.id}:${ym}`;
    const id = `tsk_${crypto.randomBytes(6).toString('hex')}`;
    const res = await crmPool.query(
      `INSERT INTO crm_tasks (
         id, customer_id, task_type, task_category, campaign, channel,
         template_id, title, due_date, assigned_to, assigned_name, priority, status, dedup_key
       ) VALUES ($1,$2,$3,'reconecta','Operação Reconecta','whatsapp',$4,$5,$6,$7,$8,$9,'pendente',$10)
       ON CONFLICT (dedup_key) DO NOTHING`,
      [
        id,
        c.id,
        code,
        `tpl_${code}`,
        `Reconecta ${c.priority_band} (Curva ${c.abc_class || '-'}) — ${c.name}`,
        todayStr,
        NATHALIA_EMAIL,
        NATHALIA_NAME,
        c.priority_band,
        dedupKey,
      ]
    );
    if (res.rowCount > 0) created++;
  }
  return { created, eligibleCustomers: custRes.rows.length };
}

async function listTasks({ status = 'pendente', priority = 'all', category = 'all', assignedTo = '', limit = 100 } = {}) {
  if (!crmPool) return [];
  const params = [];
  let where = 'WHERE 1=1';

  if (status && status !== 'all') {
    params.push(status);
    where += ` AND t.status = $${params.length}`;
  }
  if (priority && priority !== 'all') {
    params.push(priority.toUpperCase());
    where += ` AND t.priority = $${params.length}`;
  }
  if (category && category !== 'all') {
    params.push(category);
    where += ` AND t.task_category = $${params.length}`;
  }
  if (assignedTo) {
    params.push(assignedTo);
    where += ` AND t.assigned_to = $${params.length}`;
  }
  params.push(Math.min(250, Math.max(1, Number(limit) || 100)));

  const res = await crmPool.query(
    `SELECT t.*,
            c.name AS customer_name, c.phone AS customer_phone, c.city AS customer_city, c.state AS customer_state,
            c.abc_class, c.rfv_code, c.rfv_r_days, c.rfv_v_total, c.acquisition_origin,
            tpl.code AS template_code, tpl.title AS template_title, tpl.body AS template_body
     FROM crm_tasks t
     JOIN crm_customers c ON c.id = t.customer_id
     LEFT JOIN crm_message_templates tpl ON tpl.id = t.template_id
     ${where}
     ORDER BY
       CASE t.priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 WHEN 'P3' THEN 3 ELSE 4 END ASC,
       t.due_date ASC,
       t.created_at DESC
     LIMIT $${params.length}`,
    params
  );

  return res.rows.map((r) => ({
    ...r,
    rendered_script: r.template_body
      ? renderTemplateBody(r.template_body, {
          name: r.customer_name,
          rfv_r_days: r.rfv_r_days,
          abc_class: r.abc_class,
        })
      : null,
  }));
}

async function getTaskSummary() {
  if (!crmPool) return { pendentes: 0, atrasadas: 0, p0Abertas: 0, concluidasHoje: 0 };
  const res = await crmPool.query(`
    SELECT
      COUNT(*) FILTER (WHERE status = 'pendente') AS pendentes,
      COUNT(*) FILTER (WHERE status = 'pendente' AND due_date < CURRENT_DATE) AS atrasadas,
      COUNT(*) FILTER (WHERE status = 'pendente' AND priority = 'P0') AS p0_abertas,
      COUNT(*) FILTER (WHERE status = 'concluida' AND completed_at::date = CURRENT_DATE) AS concluidas_hoje
    FROM crm_tasks
  `);
  const r = res.rows[0] || {};
  return {
    pendentes: Number(r.pendentes || 0),
    atrasadas: Number(r.atrasadas || 0),
    p0Abertas: Number(r.p0_abertas || 0),
    concluidasHoje: Number(r.concluidas_hoje || 0),
  };
}

async function updateTask(id, { status, outcome, next_action, due_date } = {}, actorName = 'Equipe CRM') {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  const fields = [];
  const params = [];
  if (status) {
    params.push(status);
    fields.push(`status = $${params.length}`);
    if (status === 'concluida') fields.push(`completed_at = NOW()`);
  }
  if (outcome !== undefined) {
    params.push(outcome);
    fields.push(`outcome = $${params.length}`);
  }
  if (next_action !== undefined) {
    params.push(next_action);
    fields.push(`next_action = $${params.length}`);
  }
  if (due_date) {
    params.push(due_date);
    fields.push(`due_date = $${params.length}`);
  }
  if (fields.length === 0) throw new Error('Nenhum campo para atualizar');
  params.push(id);
  const res = await crmPool.query(
    `UPDATE crm_tasks SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
    params
  );
  if (res.rows.length === 0) throw new Error('Tarefa não encontrada');
  const task = res.rows[0];

  if (status === 'concluida' || outcome) {
    await crmPool.query(
      `INSERT INTO crm_interactions (id, customer_id, task_id, order_id, author_name, channel, summary, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [
        `int_${crypto.randomBytes(6).toString('hex')}`,
        task.customer_id,
        task.id,
        task.order_id || null,
        actorName,
        task.channel || 'whatsapp',
        `${task.title} — ${status === 'concluida' ? 'Concluída' : 'Atualizada'}${outcome ? `: ${outcome}` : ''}`,
      ]
    ).catch(() => {});
  }
  return task;
}

async function createHandoffOpportunity({ customer_id, task_id, funnel_slug = 'comercial_dist', desired_product, estimated_value = null, priority = 'P1', next_action = '', created_by = 'Nathália' }) {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  if (!customer_id || !desired_product) throw new Error('customer_id e desired_product são obrigatórios');

  const id = `opp_${crypto.randomBytes(6).toString('hex')}`;
  const res = await crmPool.query(
    `INSERT INTO crm_opportunities (
       id, customer_id, funnel_slug, stage, desired_product, estimated_value,
       priority, origin, next_action, status, created_by
     ) VALUES ($1,$2,$3,'novo_lead',$4,$5,$6,'handoff_pos_venda',$7,'aberta',$8)
     RETURNING *`,
    [id, customer_id, funnel_slug, desired_product, estimated_value, priority, next_action, created_by]
  );

  if (task_id) {
    await updateTask(task_id, { status: 'concluida', outcome: `Handoff criado para ${funnel_slug}: ${desired_product}` }, created_by).catch(() => {});
  }
  return res.rows[0];
}

async function listOpportunities({ funnelSlug = 'all', status = 'aberta' } = {}) {
  if (!crmPool) return [];
  const params = [];
  let where = 'WHERE 1=1';
  if (funnelSlug && funnelSlug !== 'all') {
    params.push(funnelSlug);
    where += ` AND o.funnel_slug = $${params.length}`;
  }
  if (status && status !== 'all') {
    params.push(status);
    where += ` AND o.status = $${params.length}`;
  }
  const res = await crmPool.query(
    `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone, c.abc_class, c.priority_band
     FROM crm_opportunities o
     JOIN crm_customers c ON c.id = o.customer_id
     ${where}
     ORDER BY o.created_at DESC
     LIMIT 200`,
    params
  );
  return res.rows;
}

module.exports = {
  seedDefaultTemplates,
  listTemplates,
  generateReguaTasks,
  generateReconectaTasks,
  listTasks,
  getTaskSummary,
  updateTask,
  createHandoffOpportunity,
  listOpportunities,
};
