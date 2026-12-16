/**
 * Funis do Plano Diretor (seção 05), pedido do Yago em 11/12/2026:
 *   - Pós-vendas Athena: Nova venda → Aguardando entrega → Acompanhamento → Cliente satisfeito → Relacionamento
 *     contínuo, com "Pendência de atendimento" como estado de exceção (volta ao fluxo quando resolvida).
 *   - Reconecta Athena: Selecionado → Contato realizado / aguardando retorno → Reconectado → Necessidade mapeada →
 *     Oportunidade comercial, com encerramento sem resposta, sem interesse ou recusa.
 *   - Comercial (Distribuidora e Representação): ganha a etapa "Qualificação" depois de "Novo Lead / Handoff".
 *
 * "Kanban representa situação, não calendário": os cards são movidos a partir do que já está registrado
 * (pedidos, tarefas da régua e da Reconecta, pendências, oportunidades). A sincronização só avança o card,
 * nunca o devolve a uma etapa anterior (exceto entrar e sair da pendência), e não tira o card de um encerramento
 * definitivo feito pela equipe.
 */
const { crmPool } = require('./db');

const NATHALIA_EMAIL = 'admathenas2026@gmail.com';

const BOARD_FUNNELS = [
  {
    id: 'fun_pos_vendas',
    name: 'Pós-vendas Athena',
    slug: 'pos_vendas',
    description: 'Funil do Plano Diretor: cada venda nova acompanhada até o relacionamento contínuo. Os cards andam sozinhos pela régua.',
    color: '#22c55e',
    stages: [
      { id: 'stg_pv_nova', key: 'nova', title: 'Nova venda', color: '#64748b', order: 0 },
      { id: 'stg_pv_entrega', key: 'entrega', title: 'Aguardando entrega', color: '#0ea5e9', order: 1 },
      { id: 'stg_pv_acomp', key: 'acompanhamento', title: 'Acompanhamento', color: '#8b5cf6', order: 2 },
      { id: 'stg_pv_satisfeito', key: 'satisfeito', title: 'Cliente satisfeito', color: '#10b981', order: 3 },
      { id: 'stg_pv_relac', key: 'relacionamento', title: 'Relacionamento contínuo', color: '#f59e0b', order: 4 },
      { id: 'stg_pv_pendencia', key: 'pendencia', title: 'Pendência de atendimento', color: '#ef4444', order: 5, exception: true },
    ],
  },
  {
    id: 'fun_reconecta',
    name: 'Reconecta Athena',
    slug: 'reconecta',
    description: 'Funil do Plano Diretor: clientes parados selecionados pela Operação Reconecta. Os cards andam sozinhos pelas tarefas.',
    color: '#a855f7',
    stages: [
      { id: 'stg_rc_sel', key: 'selecionado', title: 'Selecionado', color: '#64748b', order: 0 },
      { id: 'stg_rc_contato', key: 'contato', title: 'Contato realizado / aguardando retorno', color: '#0ea5e9', order: 1 },
      { id: 'stg_rc_reconectado', key: 'reconectado', title: 'Reconectado', color: '#8b5cf6', order: 2 },
      { id: 'stg_rc_necessidade', key: 'necessidade', title: 'Necessidade mapeada', color: '#f59e0b', order: 3 },
      { id: 'stg_rc_oportunidade', key: 'oportunidade', title: 'Oportunidade comercial', color: '#10b981', order: 4, is_won: true },
      // Sem resposta: a Reconecta pausa 90 dias e depois pode selecionar o cliente de novo (o card volta ao início)
      { id: 'stg_rc_sem_resposta', key: 'sem_resposta', title: 'Encerrado: sem resposta', color: '#94a3b8', order: 5, is_lost: true, restartable: true },
      { id: 'stg_rc_sem_interesse', key: 'sem_interesse', title: 'Encerrado: sem interesse', color: '#ef4444', order: 6, is_lost: true },
      { id: 'stg_rc_recusa', key: 'recusa', title: 'Encerrado: recusou contato', color: '#b91c1c', order: 7, is_lost: true },
    ],
  },
];

const QUALIFICATION_STAGES = [
  { id: 'stg_dist_qualif', funnel_id: 'fun_comercial_dist', after: 'stg_dist_1' },
  { id: 'stg_rep_qualif', funnel_id: 'fun_comercial_rep', after: 'stg_rep_1' },
];

const stageByKey = (funnelId, key) => BOARD_FUNNELS.find((f) => f.id === funnelId).stages.find((s) => s.key === key);
const stageById = (id) => BOARD_FUNNELS.flatMap((f) => f.stages).find((s) => s.id === id) || null;

/** Etapa do card de pós-vendas de um pedido (pura). */
function computePostSaleStage(o = {}) {
  if (o.has_open_issue) return 'pendencia';
  const age = Number(o.age_days || 0);
  // Plano Diretor 06: sem data de entrega não se presume entrega. O card espera em "Aguardando entrega"
  // até a data ser registrada ou a tarefa "Confirmar data real de entrega" ser concluída.
  if (!o.delivery_date && !o.delivery_confirmed) return (o.done_24h || age >= 3) ? 'entrega' : 'nova';
  if (o.satisfied) return age >= 30 ? 'relacionamento' : 'satisfeito';
  if (age >= 45) return 'relacionamento';
  return 'acompanhamento';
}

/** Etapa do card da Reconecta de um cliente no ciclo atual (pura). */
function computeReconectaStage(c = {}) {
  if (c.refused) return 'recusa';
  if (c.has_opportunity) return 'oportunidade';
  if (c.need_mapped) return 'necessidade';
  // Voltou a comprar (apareceu no Vendas ou fez pedido depois de selecionado): Reconectado. O card fica,
  // e a equipe decide se apaga ou mantém como histórico (pedido do Yago, 16/12/2026).
  if (c.sales_lead_id || c.bought) return 'reconectado';
  if (c.reconnected) return 'reconectado';
  if (c.paused) return 'sem_resposta';
  if (c.contacted) return 'contato';
  return 'selecionado';
}

/**
 * Para onde o card vai (pura). Só avança; entra e sai da exceção (pendência); não mexe em encerramento definitivo
 * (sem interesse, recusa), salvo para registrar a recusa; um encerramento "sem resposta" pode reabrir num novo ciclo.
 */
function nextStageId(currentId, computedId) {
  if (!currentId) return computedId;
  if (currentId === computedId) return currentId;
  const cur = stageById(currentId);
  const nxt = stageById(computedId);
  if (!cur || !nxt) return computedId; // card numa etapa criada pela equipe: segue o dado
  if (cur.is_lost && !cur.restartable) return currentId;
  if (nxt.exception || cur.exception) return computedId;
  if (nxt.is_lost) return computedId;
  if (cur.restartable) return computedId;
  return nxt.order > cur.order ? computedId : currentId;
}

let ensuredOnce = false;
async function ensureBoardFunnels({ force = false } = {}) {
  if (!crmPool) return;
  if (ensuredOnce && !force) return;
  for (const f of BOARD_FUNNELS) {
    await crmPool.query(
      `INSERT INTO crm_funnels (id, name, slug, description, color, funnel_type)
       VALUES ($1,$2,$3,$4,$5,'fixed_system') ON CONFLICT (id) DO NOTHING`,
      [f.id, f.name, f.slug, f.description, f.color]
    );
    for (const st of f.stages) {
      await crmPool.query(
        `INSERT INTO crm_stages (id, funnel_id, title, color, "order", is_won, is_lost)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [st.id, f.id, st.title, st.color, st.order, Boolean(st.is_won), Boolean(st.is_lost)]
      );
    }
  }
  // Qualificação no Comercial: entra uma vez só, logo depois da 1ª etapa (se a equipe já não tiver criado uma)
  for (const q of QUALIFICATION_STAGES) {
    const { rows: [f] } = await crmPool.query('SELECT id FROM crm_funnels WHERE id = $1', [q.funnel_id]);
    if (!f) continue;
    const { rows: [has] } = await crmPool.query(
      `SELECT 1 AS ok FROM crm_stages WHERE funnel_id = $1 AND (id = $2 OR title ~* 'qualifica') LIMIT 1`, [q.funnel_id, q.id]);
    if (has) continue;
    const { rows: [after] } = await crmPool.query('SELECT "order" AS o FROM crm_stages WHERE id = $1', [q.after]);
    const pos = after ? Number(after.o) + 1 : 1;
    await crmPool.query('UPDATE crm_stages SET "order" = "order" + 1, updated_at = NOW() WHERE funnel_id = $1 AND "order" >= $2', [q.funnel_id, pos]);
    await crmPool.query(
      `INSERT INTO crm_stages (id, funnel_id, title, color, "order", is_won, is_lost) VALUES ($1,$2,'Qualificação','#14b8a6',$3,false,false)`,
      [q.id, q.funnel_id, pos]
    );
  }
  // Card de Vendas ganho aponta para o card de acompanhamento no Pós-vendas
  await crmPool.query('ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS post_sale_lead_id TEXT').catch(() => {});
  // Card da Reconecta aponta para o card do Vendas quando o cliente voltou a comprar
  await crmPool.query('ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS linked_sales_lead_id TEXT').catch(() => {});
  ensuredOnce = true;
}

async function upsertCard({ id, funnelId, computedKey, customerId, name, company, phone, value, orderId, notes }, existing) {
  const computed = stageByKey(funnelId, computedKey).id;
  const cur = existing.has(id) ? { stage_id: existing.get(id) } : null;
  if (!cur) {
    const ins = await crmPool.query(
      `INSERT INTO crm_leads (id, funnel_id, stage_id, name, phone, company, estimated_value, assigned_to, source, notes, customer_id, source_order_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'plano_diretor_auto',$9,$10,$11)
       ON CONFLICT (id) DO NOTHING`,
      [id, funnelId, computed, name, phone || null, company || null, value || 0, NATHALIA_EMAIL, notes || null, customerId, orderId || null]
    );
    return ins.rowCount > 0 ? 'created' : 'kept'; // id já usado em outro funil: a escolha da equipe fica
  }
  const target = nextStageId(cur.stage_id, computed);
  if (target === cur.stage_id) return 'kept';
  const st = stageById(target);
  await crmPool.query(
    `UPDATE crm_leads SET stage_id = $2, closed_at = CASE WHEN $3 THEN COALESCE(closed_at, NOW()) ELSE NULL END, updated_at = NOW() WHERE id = $1`,
    [id, target, Boolean(st?.is_won || st?.is_lost)]
  );
  await crmPool.query(
    `INSERT INTO crm_stage_transitions (lead_id, funnel_id, from_stage_id, to_stage_id, user_id, reason)
     VALUES ($1,$2,$3,$4,'sistema','Movido pela sincronização do Plano Diretor')`,
    [id, funnelId, cur.stage_id, target]
  ).catch(() => {});
  return 'moved';
}

/**
 * Cria e move os cards dos funis Pós-vendas e Reconecta. `customerId` limita a um cliente (chamado depois de
 * concluir tarefa, registrar entrega ou resolver pendência); sem ele, roda a base toda (job diário).
 */
async function syncPlanoDiretorBoards({ customerId = null } = {}) {
  if (!crmPool) return { created: 0, moved: 0 };
  await ensureBoardFunnels();
  const stats = { created: 0, moved: 0 };
  // Etapa atual de todos os cards automáticos numa consulta só (o job diário tem tempo limitado)
  const { rows: cur } = await crmPool.query(
    `SELECT id, stage_id FROM crm_leads WHERE funnel_id IN ('fun_pos_vendas', 'fun_reconecta')
       AND ($1::text IS NULL OR customer_id = $1::text)`, [customerId]);
  const existing = new Map(cur.map((r) => [r.id, r.stage_id]));
  const count = (r) => { if (r === 'created') stats.created++; if (r === 'moved') stats.moved++; };
  const TODAY = "(NOW() AT TIME ZONE 'America/Sao_Paulo')::date";

  // Pós-vendas: vendas novas (fora do histórico importado) do último ano
  const { rows: orders } = await crmPool.query(`
    SELECT o.id, o.customer_id, o.external_id, o.net_amount, o.order_date, o.delivery_date, o.origin,
           c.name, c.phone,
           (${TODAY} - o.order_date::date) AS age_days,
           EXISTS (SELECT 1 FROM crm_interactions i WHERE i.customer_id = o.customer_id AND i.is_issue IS TRUE
                    AND COALESCE(i.issue_status, 'aberta') NOT IN ('resolvida', 'resolvido')) AS has_open_issue,
           EXISTS (SELECT 1 FROM crm_tasks t WHERE t.order_id = o.id AND t.task_type = 'regua_24h' AND t.status = 'concluida') AS done_24h,
           (SELECT v.post_sale_lead_id FROM crm_leads v
             WHERE v.post_sale_lead_id IS NOT NULL AND v.omie_order_code IS NOT NULL
               AND o.dedup_key = 'omie:' || v.omie_order_code::text LIMIT 1) AS linked_pv,
           EXISTS (SELECT 1 FROM crm_tasks t WHERE t.order_id = o.id AND t.task_type IN ('confirmar_entrega', 'regua_entrega7')
                    AND t.status = 'concluida' AND COALESCE(t.outcome, '') !~* 'n[ãa]o (foi )?entregue|sem entrega') AS delivery_confirmed,
           EXISTS (SELECT 1 FROM crm_tasks t WHERE t.order_id = o.id AND t.status = 'concluida'
                    AND (t.outcome ~* 'satisfeito' OR (t.task_type = 'regua_entrega15' AND COALESCE(t.outcome, '') !~* 'sem resposta|pend[eê]ncia'))) AS satisfied
      FROM crm_orders o JOIN crm_customers c ON c.id = o.customer_id
     WHERE o.status IN ('valido', 'confirmado', 'devolvido_parcial') AND o.import_batch_id IS NULL
       AND o.order_date >= ${TODAY} - 365
       AND ($1::text IS NULL OR o.customer_id = $1::text)`, [customerId]);
  for (const o of orders) {
    // Venda fechada no funil antes de faturar já abriu o card de pós-venda: o mesmo card recebe o pedido
    const pvId = o.linked_pv || `lead_pv_${o.id}`;
    if (o.linked_pv) {
      await crmPool.query(
        `UPDATE crm_leads SET source_order_id = $2, company = $3, updated_at = NOW() WHERE id = $1 AND source_order_id IS NULL`,
        [pvId, o.id, `Pedido ${o.external_id || o.id} · ${o.origin === 'representacao' ? 'representação' : 'distribuição'}`]
      ).catch(() => {});
    }
    count(await upsertCard({
      id: pvId,
      funnelId: 'fun_pos_vendas',
      computedKey: computePostSaleStage(o),
      customerId: o.customer_id,
      name: o.name,
      phone: o.phone,
      company: `Pedido ${o.external_id || o.id} · ${o.origin === 'representacao' ? 'representação' : 'distribuição'}`,
      value: Number(o.net_amount || 0),
      orderId: o.id,
      notes: `Venda de ${new Date(o.order_date).toISOString().slice(0, 10).split('-').reverse().join('/')}. Card movido automaticamente pela régua de pós-vendas.`,
    }, existing));
  }

  // Venda Fechada no Vendas → card de acompanhamento no Pós-vendas na hora (pedido do Yago, 16/12/2026).
  // Sem pedido faturado ainda, o card espera em "Nova venda"; quando o pedido entra, o mesmo card segue a régua.
  const { rows: won } = await crmPool.query(`
    SELECT v.id, v.customer_id, v.name, v.phone, v.estimated_value, v.notes, v.omie_order_code,
           -- Card do Omie: só o pedido dele (o vínculo manual pode ter pego o último pedido do cliente, de outra venda)
           CASE WHEN v.omie_order_code IS NOT NULL
                THEN (SELECT o.id FROM crm_orders o WHERE o.dedup_key = 'omie:' || v.omie_order_code::text LIMIT 1)
                ELSE (SELECT o.id FROM crm_orders o WHERE o.id = v.source_order_id AND o.status IN ('valido', 'confirmado', 'devolvido_parcial'))
           END AS order_id
      FROM crm_leads v JOIN crm_stages s ON s.id = v.stage_id
     WHERE v.funnel_id IN ('fun_comercial_dist', 'fun_comercial_rep') AND s.is_won
       AND v.post_sale_lead_id IS NULL AND v.customer_id IS NOT NULL
       AND COALESCE(v.closed_at, v.updated_at) >= NOW() - INTERVAL '365 days'
       AND ($1::text IS NULL OR v.customer_id = $1::text)`, [customerId]);
  for (const v of won) {
    const pvId = v.order_id ? `lead_pv_${v.order_id}` : `lead_pv_lead_${v.id}`;
    if (!existing.has(pvId)) {
      count(await upsertCard({
        id: pvId,
        funnelId: 'fun_pos_vendas',
        computedKey: 'nova',
        customerId: v.customer_id,
        name: v.name,
        phone: v.phone,
        company: v.order_id ? null : 'Venda fechada · aguardando o pedido faturado no Omie',
        value: Number(v.estimated_value || 0),
        orderId: v.order_id || null,
        notes: 'Acompanhamento de pós-venda aberto quando o card foi para Venda Fechada no Vendas.',
      }, existing));
      existing.set(pvId, stageByKey('fun_pos_vendas', 'nova').id);
    }
    await crmPool.query(
      `UPDATE crm_leads SET post_sale_lead_id = $2, notes = $3, updated_at = NOW() WHERE id = $1`,
      [v.id, pvId, `${v.notes ? `${v.notes}\n\n---\n\n` : ''}[${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} - Pós-venda]\nAcompanhamento de pós-venda aberto no funil Pós-vendas Athena.`]
    );
  }

  // Reconecta: clientes com abordagem da Operação Reconecta; vale o ciclo atual (desde a última seleção)
  const { rows: rc } = await crmPool.query(`
    WITH cyc AS (
      SELECT customer_id, MAX(created_at) AS started
        FROM crm_tasks WHERE task_category = 'reconecta' AND dedup_key LIKE 'reconecta:%'
         AND ($1::text IS NULL OR customer_id = $1::text)
       GROUP BY customer_id)
    SELECT c.id, c.name, c.phone, c.rfv_v_total, c.abc_class,
           COALESCE(c.contact_preference, 'permitido') = 'nao_contatar'
             OR EXISTS (SELECT 1 FROM crm_tasks t WHERE t.customer_id = c.id AND t.task_category = 'reconecta' AND t.created_at >= cyc.started
                         AND t.status IN ('concluida', 'cancelada') AND t.outcome ~* 'recusou') AS refused,
           EXISTS (SELECT 1 FROM crm_opportunities op WHERE op.customer_id = c.id AND op.origin = 'reconecta' AND op.created_at >= cyc.started) AS has_opportunity,
           EXISTS (SELECT 1 FROM crm_tasks t WHERE t.customer_id = c.id AND t.task_category = 'reconecta' AND t.created_at >= cyc.started
                    AND t.status = 'concluida' AND t.outcome ~* 'necessidade') AS need_mapped,
           EXISTS (SELECT 1 FROM crm_tasks t WHERE t.customer_id = c.id AND t.task_category = 'reconecta' AND t.created_at >= cyc.started
                    AND t.status = 'concluida' AND t.outcome ~* 'respondeu|satisfeito|reconectad') AS reconnected,
           (c.reconecta_paused_until IS NOT NULL AND c.reconecta_paused_until > ${TODAY}) AS paused,
           (SELECT v.id FROM crm_leads v WHERE v.funnel_id IN ('fun_comercial_dist', 'fun_comercial_rep')
              AND v.customer_id = c.id AND v.created_at >= cyc.started ORDER BY v.created_at DESC LIMIT 1) AS sales_lead_id,
           EXISTS (SELECT 1 FROM crm_orders o WHERE o.customer_id = c.id AND o.import_batch_id IS NULL
                    AND o.status IN ('valido', 'confirmado') AND o.order_date >= cyc.started::date) AS bought,
           EXISTS (SELECT 1 FROM crm_tasks t WHERE t.customer_id = c.id AND t.task_category = 'reconecta' AND t.created_at >= cyc.started
                    AND (t.status = 'aguardando_resposta' OR t.sent_at IS NOT NULL OR t.status = 'concluida')) AS contacted
      FROM cyc JOIN crm_customers c ON c.id = cyc.customer_id`, [customerId]);
  for (const c of rc) {
    count(await upsertCard({
      id: `lead_rc_${c.id}`,
      funnelId: 'fun_reconecta',
      computedKey: computeReconectaStage(c),
      customerId: c.id,
      name: c.name,
      phone: c.phone,
      company: c.abc_class ? `Curva ${c.abc_class}` : null,
      value: Number(c.rfv_v_total || 0),
      notes: 'Cliente da Operação Reconecta. Card movido automaticamente pelas tarefas da Central.',
    }, existing));
    if (c.sales_lead_id || c.bought) {
      // Uma nota só, quando o retorno é visto pela primeira vez (ou o card do Vendas muda)
      await crmPool.query(
        `UPDATE crm_leads
            SET linked_sales_lead_id = $2,
                notes = CONCAT(notes, CASE WHEN COALESCE(notes, '') = '' THEN '' ELSE E'\n\n---\n\n' END,
                               '[', to_char(NOW() AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY, HH24:MI'), ' - Reconecta]', E'\n',
                               'Voltou a comprar', CASE WHEN $2::text IS NULL THEN ' (pedido registrado).' ELSE ': card aberto no funil Vendas.' END),
                updated_at = NOW()
          WHERE id = $1 AND (linked_sales_lead_id IS DISTINCT FROM $2 OR COALESCE(notes, '') NOT LIKE '%Voltou a comprar%')`,
        [`lead_rc_${c.id}`, c.sales_lead_id || null]
      ).catch(() => {});
    }
  }
  return stats;
}

/** Disparo sem esperar (depois de concluir tarefa, registrar entrega ou resolver pendência). */
function syncCustomerSoon(customerId) {
  if (!customerId || !crmPool) return;
  syncPlanoDiretorBoards({ customerId }).catch((e) => console.warn('[Funis Plano Diretor] sincronização falhou:', e.message));
}

module.exports = {
  BOARD_FUNNELS,
  computePostSaleStage,
  computeReconectaStage,
  nextStageId,
  ensureBoardFunnels,
  syncPlanoDiretorBoards,
  syncCustomerSoon,
};
