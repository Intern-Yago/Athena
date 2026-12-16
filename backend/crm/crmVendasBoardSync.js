/**
 * Funil "Vendas" (fun_comercial_dist) alimentado pelo Omie e pelo Kommo (pedido do Yago em 14/12/2026).
 *
 * Omie (pedidos de venda ainda não faturados, a cada rodada da sincronização):
 *   - Orçamento (etapa 00)                          → card em "Orçamento Enviado"
 *   - Pedido de venda / separar / faturar (10–50)   → "Venda Fechada" (pedido existe = venda ganha; faturar é
 *     etapa do Omie, não da negociação. Mudança do Yago em 16/12/2026, caso Stone: entregue e ainda sem nota)
 *   - Faturado, entrega, transporte (60–80)         → "Venda Fechada"
 *   - Cancelado                                     → o card que já existe vai para "Perdido"
 *   Pedido já faturado sem card não vira card: o histórico fica no Pós-vendas, não aqui.
 *
 * Kommo (conversas que o agente classificou como lead comercial e em que o cliente quer comprar):
 *   - não convertida, analisada nos últimos 45 dias → card em "Novo Lead / Handoff",
 *     ou em "Orçamento Enviado" quando a conversa já tem orçamento aberto.
 *
 * Cliente que já tem card aberto no Vendas não ganha outro: o card existente recebe o pedido
 * (e só avança de etapa, nunca volta). Cards criados aqui podem ser movidos à mão; a automação
 * só mexe neles para avançar (venda fechada) ou marcar perda (pedido cancelado).
 */
const { crmPool } = require('./db');

const VENDAS_FUNNEL = 'fun_comercial_dist';
const STAGE = { novo: 'stg_dist_1', orcamento: 'stg_dist_2', negociacao: 'stg_dist_3', fechada: 'stg_dist_4', perdido: 'stg_dist_5' };
const OPEN_STAGES = ['00', '10', '20', '50'];
const PENDING_BILL_STAGES = new Set(['10', '20', '50']);
const WON_STAGES = new Set(['60', '70', '80']);
const WINDOW_DAYS = 90;
const KOMMO_WINDOW_DAYS = 45;
// Só entra quem quer comprar de verdade, pela própria análise da IA:
//   - análise nova: o campo "cliente_quer_comprar" (o cliente pediu preço, orçamento, visita...);
//   - análise antiga, sem o campo: precisa de sinal de compra (orçamento em aberto ou negociação quente)
//     e não pode ser contato passivo (disparo de campanha sem resposta, resposta automática, erro do Kommo).
const KOMMO_HOT_NUANCES = ['cotacao_quente_aguardando_cliente', 'demanda_aguardando_estoque_ou_visita', 'adiado_credito_ou_momento_cliente'];
const KOMMO_PASSIVE_RE = '(passivo|n[aã]o demonstrou engajamento|sem intera|n[aã]o houve intera|mensagem de aus|resposta autom|sem resposta do cliente|erros? t[eé]cnicos?|sem contexto comercial|sem (nenhuma )?solicita|sem continuidade|sem hist[oó]rico de di[aá]logo|^indetermin|^indefinid|campanha ativa enviada|recebeu (disparos|campanha|mensagem ativa)|recebe disparos|campanhas? (promocionais|de marketing|automatizad))';
const KOMMO_REAL_INTEREST_SQL = `(
  CASE WHEN t.analysis ? 'cliente_quer_comprar'
       THEN LOWER(COALESCE(t.analysis->>'cliente_quer_comprar', 'false')) IN ('true', 'sim', 'yes', '1')
       ELSE (COALESCE(t.analysis->>'deal_stage_nuance', '') IN (${KOMMO_HOT_NUANCES.map((n) => `'${n}'`).join(', ')})
             OR (CASE WHEN jsonb_typeof(t.analysis->'open_quote_value') = 'number' THEN (t.analysis->>'open_quote_value')::numeric > 0 ELSE false END)
             OR COALESCE(t.analysis->>'open_quote_products', '[]') NOT IN ('', '[]', 'null'))
            AND COALESCE(t.analysis->>'client_profile', '') !~* '${KOMMO_PASSIVE_RE}'
  END)`;

let schemaReady = false;
async function ensureSchema() {
  if (schemaReady || !crmPool) return;
  await crmPool.query(`
    ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS omie_order_code BIGINT;
    ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS kommo_talk_id BIGINT;
    ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS desired_product TEXT;
    ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS omie_pending_bill BOOLEAN DEFAULT FALSE;
  `);
  schemaReady = true;
}

// "dd/mm/aaaa" do Omie → data ISO (o card nasce na data do orçamento, para o prazo de card parado contar dali)
const omieDate = (v) => { const m = String(v || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}T12:00:00-03:00` : null; };
const brDate = (d) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
const isYes = (v) => String(v || '').toUpperCase() === 'S';
const money = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const stamp = () => new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const appendNote = (notes, txt) => `${notes ? `${notes}\n\n---\n\n` : ''}[${stamp()} - Automação Vendas]\n${txt}`;

/** Etapa do Vendas para um pedido do Omie (pura, testável). */
function vendasStageForOmie({ etapa, cancelado }) {
  if (cancelado) return STAGE.perdido;
  if (String(etapa) === '00') return STAGE.orcamento;
  if (PENDING_BILL_STAGES.has(String(etapa))) return STAGE.fechada;
  if (WON_STAGES.has(String(etapa))) return STAGE.fechada;
  return null;
}

async function stageRank() {
  const { rows } = await crmPool.query(`SELECT id, "order", is_won, is_lost FROM crm_stages WHERE funnel_id = $1`, [VENDAS_FUNNEL]);
  return Object.fromEntries(rows.map((r) => [r.id, r]));
}

/** Marca se o pedido do card ainda falta faturar (o card segue sendo acompanhado até faturar ou cancelar). */
async function setPendingBill(leadId, etapa, cancelado = false) {
  const pending = !cancelado && PENDING_BILL_STAGES.has(String(etapa));
  await crmPool.query('UPDATE crm_leads SET omie_pending_bill = $2 WHERE id = $1', [leadId, pending]).catch(() => {});
}

/** Card aberto (nem ganho nem perdido) do cliente no Vendas. */
async function openCardFor(customerId, ranks) {
  if (!customerId) return null;
  const { rows } = await crmPool.query(
    `SELECT * FROM crm_leads WHERE funnel_id = $1 AND customer_id = $2 AND COALESCE(status, 'active') <> 'archived' ORDER BY updated_at DESC`,
    [VENDAS_FUNNEL, customerId]);
  return rows.find((l) => !ranks[l.stage_id]?.is_won && !ranks[l.stage_id]?.is_lost) || null;
}

/** Avança (nunca recua) o card para a etapa alvo; perda só a partir de etapa aberta. */
async function advanceCard(card, target, ranks, note, extra = {}) {
  const cur = ranks[card.stage_id];
  const tgt = ranks[target];
  if (!tgt || card.stage_id === target) return false;
  if (cur?.is_lost) return false;
  // Venda fechada só muda se o pedido for cancelado no Omie (ganho → perdido)
  if (cur?.is_won && !tgt.is_lost) return false;
  if (!tgt.is_lost && cur && Number(cur.order) >= Number(tgt.order)) return false;
  await crmPool.query(
    `UPDATE crm_leads SET stage_id = $2, notes = $3, updated_at = NOW(),
            closed_at = CASE WHEN $4::boolean THEN NOW() ELSE closed_at END,
            lost_reason = COALESCE($5, lost_reason),
            omie_order_code = COALESCE($6, omie_order_code)
      WHERE id = $1`,
    [card.id, target, appendNote(card.notes, note), Boolean(tgt.is_won || tgt.is_lost), extra.lostReason || null, extra.omieCode || null]);
  await crmPool.query(
    `INSERT INTO crm_stage_transitions (lead_id, funnel_id, from_stage_id, to_stage_id, user_id, reason) VALUES ($1,$2,$3,$4,'automacao_vendas',$5)`,
    [card.id, VENDAS_FUNNEL, card.stage_id, target, note.slice(0, 200)]).catch(() => {});
  // Venda Fechada: abre o acompanhamento no Pós-vendas na hora (sem esperar o job diário)
  if (tgt.is_won && card.customer_id) require('./crmPlanoDiretorBoards').syncCustomerSoon(card.customer_id);
  return true;
}

function orderProducts(p) {
  return (p.det || []).map((d) => String(d.produto?.descricao || '').replace(/^\s*c[óo]pia de\s+/i, '').trim()).filter(Boolean).slice(0, 6).join(', ');
}

/**
 * Lê no Omie os pedidos ainda não faturados (últimos 90 dias) e acompanha os que já viraram card.
 * `omie` é a chamada estrita do Omie; `resolveCustomer(codigoClienteOmie)` devolve o id do cliente no CRM.
 */
async function syncOmieToVendas({ omie, resolveCustomer, now = new Date() } = {}) {
  if (!crmPool) return { skipped: 'sem banco' };
  await ensureSchema();
  const ranks = await stageRank();
  if (!ranks[STAGE.orcamento] || !ranks[STAGE.fechada]) return { skipped: 'funil Vendas sem as etapas padrão' };
  const from = new Date(now.getTime() - WINDOW_DAYS * 86400000);
  const to = new Date(now.getTime() + 86400000);
  const r = { created: 0, linked: 0, advanced: 0, lost: 0, errors: 0 };

  const pedidos = [];
  for (const etapa of OPEN_STAGES) {
    for (let page = 1; page <= 20; page++) {
      const data = await omie('produtos/pedido/', 'ListarPedidos', {
        pagina: page, registros_por_pagina: 50, apenas_importado_api: 'N', etapa,
        filtrar_por_data_de: brDate(from), filtrar_por_data_ate: brDate(to),
      });
      const list = data?.pedido_venda_produto || [];
      pedidos.push(...list);
      const total = Number(data?.total_de_paginas || 0);
      if (!list.length || (total && page >= total) || (!total && list.length < 50)) break;
    }
  }

  const seen = new Set();
  for (const p of pedidos) {
    const code = Number(p.cabecalho?.codigo_pedido || 0);
    if (!code) continue;
    seen.add(code);
    try {
      const target = vendasStageForOmie({ etapa: p.cabecalho?.etapa, cancelado: isYes(p.infoCadastro?.cancelado) });
      const value = Number(p.total_pedido?.valor_total_pedido || 0);
      const existing = (await crmPool.query(`SELECT * FROM crm_leads WHERE omie_order_code = $1 LIMIT 1`, [code])).rows[0];
      const numero = String(p.cabecalho?.numero_pedido || code);
      if (existing) {
        await setPendingBill(existing.id, p.cabecalho?.etapa);
        const label = target === STAGE.perdido ? 'cancelado' : target === STAGE.orcamento ? 'orçamento' : target === STAGE.negociacao ? 'virou pedido de venda' : 'faturado';
        if (target && await advanceCard(existing, target, ranks, `Pedido nº ${numero} no Omie: ${label}.`,
          { lostReason: target === STAGE.perdido ? 'Pedido cancelado no Omie' : null })) {
          if (target === STAGE.perdido) r.lost++; else r.advanced++;
        }
        continue;
      }
      if (!target || target === STAGE.perdido || value <= 0) continue; // cancelado ou rascunho sem valor não vira card
      const customerId = await resolveCustomer(p.cabecalho?.codigo_cliente);
      if (!customerId) continue;
      const products = orderProducts(p);
      const pendingBill = PENDING_BILL_STAGES.has(String(p.cabecalho?.etapa));
      const what = target === STAGE.orcamento ? 'Orçamento' : pendingBill ? 'Pedido de venda (venda fechada, aguardando faturar)' : 'Pedido de venda';
      const open = await openCardFor(customerId, ranks);
      if (open) {
        // cliente já está no funil: o mesmo card recebe o pedido
        await crmPool.query(
          `UPDATE crm_leads SET omie_order_code = $2, estimated_value = CASE WHEN COALESCE(estimated_value, 0) = 0 THEN $3 ELSE estimated_value END,
                  desired_product = COALESCE(NULLIF(desired_product, ''), $4), updated_at = NOW() WHERE id = $1`,
          [open.id, code, value, products || null]);
        await setPendingBill(open.id, p.cabecalho?.etapa);
        await advanceCard({ ...open, omie_order_code: code }, target, ranks, `${what} nº ${numero} no Omie: ${money(value)}${products ? ` (${products})` : ''}.`, { omieCode: code });
        r.linked++;
        continue;
      }
      const cust = (await crmPool.query(`SELECT name, phone, email, cnpj, cpf, address FROM crm_customers WHERE id = $1`, [customerId])).rows[0] || {};
      await crmPool.query(
        `INSERT INTO crm_leads (id, funnel_id, stage_id, customer_id, name, phone, email, document, address, estimated_value, negotiated_price,
                                desired_product, notes, source, omie_order_code, closed_at, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12,'omie',$13, CASE WHEN $14::boolean THEN NOW() END, COALESCE($15::timestamptz, NOW()))
         ON CONFLICT (id) DO NOTHING`,
        [`lead_omie_${code}`, VENDAS_FUNNEL, target, customerId, cust.name || `Cliente Omie ${p.cabecalho?.codigo_cliente}`,
          cust.phone || '', cust.email || '', cust.cnpj || cust.cpf || '', cust.address || '', value, products || null,
          appendNote('', `${what} nº ${numero} criado no Omie: ${money(value)}${products ? ` (${products})` : ''}.`), code, target === STAGE.fechada,
          omieDate(p.infoCadastro?.dInc)]);
      await setPendingBill(`lead_omie_${code}`, p.cabecalho?.etapa);
      if (target === STAGE.fechada) require('./crmPlanoDiretorBoards').syncCustomerSoon(customerId);
      r.created++;
    } catch (e) {
      r.errors++;
    }
  }

  // Cards de pedidos que saíram das etapas abertas: faturados viram venda fechada, cancelados viram perda
  const pending = (await crmPool.query(
    `SELECT l.* FROM crm_leads l JOIN crm_stages s ON s.id = l.stage_id
      WHERE l.funnel_id = $1 AND l.omie_order_code IS NOT NULL AND NOT s.is_lost
        AND (NOT s.is_won OR l.omie_pending_bill IS TRUE)`, [VENDAS_FUNNEL])).rows
    .filter((l) => !seen.has(Number(l.omie_order_code)));
  for (const card of pending.slice(0, 30)) {
    try {
      const data = await omie('produtos/pedido/', 'ConsultarPedido', { codigo_pedido: Number(card.omie_order_code) });
      const p = data?.pedido_venda_produto || data;
      if (!p?.cabecalho) continue;
      const target = vendasStageForOmie({ etapa: p.cabecalho.etapa, cancelado: isYes(p.infoCadastro?.cancelado) });
      const numero = String(p.cabecalho.numero_pedido || card.omie_order_code);
      await setPendingBill(card.id, p.cabecalho.etapa, isYes(p.infoCadastro?.cancelado));
      if (target && target !== STAGE.orcamento && await advanceCard(card, target, ranks,
        `Pedido nº ${numero} no Omie: ${target === STAGE.perdido ? 'cancelado' : target === STAGE.negociacao ? 'virou pedido de venda' : 'faturado'}.`,
        { lostReason: target === STAGE.perdido ? 'Pedido cancelado no Omie' : null })) {
        if (target === STAGE.perdido) r.lost++; else r.advanced++;
      }
    } catch (_) {
      r.errors++;
    }
  }
  return r;
}

function kommoProducts(a = {}) {
  const raw = a.open_quote_products || a.products_negotiated;
  if (!raw) return '';
  if (Array.isArray(raw)) return raw.map((x) => (typeof x === 'string' ? x : x?.name || x?.produto || x?.descricao || '')).filter(Boolean).slice(0, 6).join(', ');
  return String(raw).slice(0, 300);
}

/** Conversas comerciais do Kommo (já analisadas pelo agente) viram cards no Vendas. */
async function syncKommoToVendas({ now = new Date() } = {}) {
  if (!crmPool) return { skipped: 'sem banco' };
  await ensureSchema();
  const ranks = await stageRank();
  if (!ranks[STAGE.novo]) return { skipped: 'funil Vendas sem as etapas padrão' };
  const since = new Date(now.getTime() - KOMMO_WINDOW_DAYS * 86400000);
  const { rows } = await crmPool.query(
    `SELECT t.talk_id, t.lead_id, t.customer_id, t.analysis, c.name AS customer_name, c.phone AS customer_phone, c.email, c.cnpj, c.cpf
       FROM crm_kommo_analyzed_talks t
       LEFT JOIN crm_customers c ON c.id = t.customer_id
      WHERE COALESCE(t.analysis->>'conversation_category', '') = 'lead_comercial'
        AND LOWER(COALESCE(t.analysis->>'converted', 'false')) NOT IN ('true', 'sim', 'yes', '1')
        AND ${KOMMO_REAL_INTEREST_SQL}
        AND t.analyzed_at >= $1
        AND NOT EXISTS (SELECT 1 FROM crm_leads l WHERE l.kommo_talk_id = t.talk_id)`, [since]);
  const r = { created: 0, linked: 0 };
  for (const t of rows) {
    const a = t.analysis || {};
    const quote = Number(a.open_quote_value || 0);
    const value = quote || Number(a.estimated_total || 0);
    const products = kommoProducts(a);
    const target = quote > 0 ? STAGE.orcamento : STAGE.novo;
    const summary = [
      'Lead vindo do Kommo (conversa analisada pelo agente).',
      a.acquisition_origin_detail ? `Origem: ${a.acquisition_origin_detail}.` : null,
      products ? `Interesse: ${products}.` : null,
      quote > 0 ? `Orçamento em aberto: ${money(quote)}.` : null,
      a.crm_detailed_note ? String(a.crm_detailed_note).slice(0, 600) : null,
    ].filter(Boolean).join('\n');
    const open = await openCardFor(t.customer_id, ranks);
    if (open) {
      await crmPool.query(
        `UPDATE crm_leads SET kommo_talk_id = $2, desired_product = COALESCE(NULLIF(desired_product, ''), $3),
                estimated_value = CASE WHEN COALESCE(estimated_value, 0) = 0 THEN $4 ELSE estimated_value END,
                notes = $5, updated_at = NOW() WHERE id = $1`,
        [open.id, t.talk_id, products || null, value, appendNote(open.notes, summary)]);
      await advanceCard({ ...open }, target, ranks, 'Conversa do Kommo com orçamento em aberto.');
      r.linked++;
      continue;
    }
    await crmPool.query(
      `INSERT INTO crm_leads (id, funnel_id, stage_id, customer_id, name, phone, email, document, company, estimated_value, negotiated_price,
                              desired_product, notes, source, kommo_talk_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12,'kommo',$13) ON CONFLICT (id) DO NOTHING`,
      [`lead_kommo_${t.talk_id}`, VENDAS_FUNNEL, target, t.customer_id || null,
        a.contactName || t.customer_name || a.extracted_company || `Contato Kommo ${t.talk_id}`,
        a.contactPhone || t.customer_phone || '', t.email || '', a.extracted_cnpj_cpf || t.cnpj || t.cpf || '', a.extracted_company || '',
        value, products || null, appendNote('', summary), t.talk_id]);
    r.created++;
  }
  return r;
}

/* ------------------------------------------------------------------------------------------------
 * Card parado no Vendas (Plano Diretor, seções 05 e 07, pedido do Yago em 14/12/2026):
 *   "Kanban representa situação, não calendário"; "Cliente sem resposta: registrar tentativa e
 *   próxima data"; "Se não houver resposta após duas tentativas, pausar e reavaliar em 90 dias";
 *   "Venda perdida exige motivo".
 *   - Card aberto há 7 dias sem movimento → tarefa "1ª tentativa" para o comercial (hoje).
 *   - 1ª tentativa concluída "sem resposta" → tarefa "2ª tentativa" em 7 dias (mensagem D7).
 *   - 2ª tentativa "sem resposta" → card vai para "Perdido" com o motivo e nasce a tarefa
 *     "Reavaliar" em 90 dias.
 *   - "Sem interesse" ou "recusou" em qualquer tentativa → "Perdido" com esse motivo.
 *   - Respondeu → o card continua onde está e o relógio recomeça.
 *   - Tarefa "aguardando resposta" há 7 dias conta como "sem resposta".
 * ---------------------------------------------------------------------------------------------- */
const STALL_DAYS = 7;
const SECOND_TRY_DAYS = 7;
const REEVALUATE_DAYS = 90;
const ymd = (d) => new Date(d).toISOString().slice(0, 10);
const addDays = (days, from = new Date()) => ymd(from.getTime() + days * 86400000);
const newId = (p) => `${p}_${require('crypto').randomBytes(6).toString('hex')}`;

async function commercialOwner() {
  try { return await require('./crmOperationsService').resolveCommercialOwner(); } catch (_) { return { email: null, name: 'Comercial' }; }
}

/** Última movimentação real do card (conversa do Kommo, edição, mudança de etapa ou tarefa concluída). */
const LAST_ACTIVITY_SQL = `GREATEST(
    CASE WHEN l.kommo_talk_id IS NOT NULL AND k.last_msg_ts > 0 THEN to_timestamp(k.last_msg_ts) ELSE l.created_at END,
    CASE WHEN l.updated_at > l.created_at + INTERVAL '1 minute' THEN l.updated_at END,
    (SELECT MAX(tr.created_at) FROM crm_stage_transitions tr WHERE tr.lead_id = l.id),
    (SELECT MAX(t.completed_at) FROM crm_tasks t WHERE t.task_category = 'vendas' AND t.dedup_key LIKE 'vendas_%:' || l.id || ':%')
  )`;

async function insertVendasTask({ lead, step, due, title, owner, priority = 'P2', templateId = null, nextAction = null }) {
  const r = await crmPool.query(
    `INSERT INTO crm_tasks (id, customer_id, task_type, task_category, campaign, channel, template_id, title, due_date,
                            assigned_to, assigned_name, priority, status, next_action, dedup_key)
     VALUES ($1,$2,$3,'vendas','Funil Vendas','whatsapp',(SELECT id FROM crm_message_templates WHERE id = $4),$5,$6,$7,$8,$9,'pendente',$10,$11)
     ON CONFLICT (dedup_key) DO NOTHING`,
    [newId('tsk'), lead.customer_id, `vendas_${step}`, templateId, title.slice(0, 200), due, owner.email, owner.name, priority, nextAction,
      `vendas_${step}:${lead.id}:${due}`]);
  return r.rowCount > 0;
}

async function processStalledVendasCards({ now = new Date() } = {}) {
  if (!crmPool) return { skipped: 'sem banco' };
  await ensureSchema();
  const r = { firstTries: 0, timedOut: 0 };

  // "Aguardando resposta" há 7 dias vira "sem resposta" e segue a régua
  const waiting = (await crmPool.query(
    `SELECT * FROM crm_tasks WHERE task_category = 'vendas' AND status = 'aguardando_resposta'
        AND COALESCE(sent_at, updated_at) <= $1`, [new Date(now.getTime() - SECOND_TRY_DAYS * 86400000)])).rows;
  for (const t of waiting) {
    await crmPool.query(`UPDATE crm_tasks SET status = 'concluida', outcome = 'Sem resposta após 7 dias (avanço automático)', completed_at = NOW(), updated_at = NOW() WHERE id = $1`, [t.id]);
    await advanceVendasAfterTask(t, 'sem_resposta', { now });
    r.timedOut++;
  }

  const stalled = (await crmPool.query(
    `SELECT l.*, ${LAST_ACTIVITY_SQL} AS last_activity
       FROM crm_leads l
       JOIN crm_stages s ON s.id = l.stage_id
       LEFT JOIN crm_kommo_analyzed_talks k ON k.talk_id = l.kommo_talk_id
      WHERE l.funnel_id = $1 AND NOT COALESCE(s.is_won, false) AND NOT COALESCE(s.is_lost, false)
        AND COALESCE(l.status, 'active') <> 'archived' AND l.customer_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM crm_tasks t WHERE t.task_category = 'vendas' AND t.dedup_key LIKE 'vendas_%:' || l.id || ':%'
                          AND t.status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada'))`, [VENDAS_FUNNEL])).rows
    .filter((l) => l.last_activity && new Date(l.last_activity).getTime() <= now.getTime() - STALL_DAYS * 86400000);
  if (!stalled.length) return r;
  const owner = await commercialOwner();
  for (const lead of stalled) {
    const days = Math.floor((now.getTime() - new Date(lead.last_activity).getTime()) / 86400000);
    if (await insertVendasTask({
      lead, step: 't1', due: ymd(now), owner,
      title: `Vendas parado há ${days} dias — 1ª tentativa — ${lead.name}`,
      nextAction: `Retomar o contato${lead.desired_product ? ` sobre ${lead.desired_product}` : ''}. Ao concluir, marque "sem resposta", "sem interesse" ou registre o retorno.`,
    })) r.firstTries++;
  }
  return r;
}

/** Chamado quando uma tarefa do funil Vendas é concluída (Central de Tarefas ou timeout). */
async function advanceVendasAfterTask(task, outcomeText = '', { now = new Date() } = {}) {
  if (!crmPool || task?.task_category !== 'vendas') return { action: 'ignorada' };
  const m = String(task.dedup_key || '').match(/^vendas_(t1|t2|reavaliar):(.+):\d{4}-\d{2}-\d{2}$/);
  if (!m) return { action: 'ignorada' };
  const [, step, leadId] = m;
  const lead = (await crmPool.query('SELECT * FROM crm_leads WHERE id = $1', [leadId])).rows[0];
  if (!lead) return { action: 'card não existe' };
  const ranks = await stageRank();
  const norm = String(outcomeText || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const loseCard = async (reason) => {
    await advanceCard(lead, STAGE.perdido, ranks, `Card encerrado: ${reason}.`, { lostReason: reason });
    await crmPool.query(
      `UPDATE crm_tasks SET status = 'cancelada', outcome = 'Cancelada: card do Vendas encerrado', updated_at = NOW()
        WHERE task_category = 'vendas' AND dedup_key LIKE 'vendas_%:' || $1 || ':%' AND id <> $2
          AND status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')`, [lead.id, task.id]);
  };

  if (/sem.?interesse|recusou|nao.?contatar|desist/.test(norm)) {
    await loseCard(/recusou|nao.?contatar/.test(norm) ? 'Cliente recusou contato' : 'Cliente sem interesse');
    return { action: 'perdido' };
  }
  if (!/sem.?resposta/.test(norm)) {
    // respondeu: o card fica na etapa e o relógio de 7 dias recomeça a partir da conclusão da tarefa
    await crmPool.query('UPDATE crm_leads SET notes = $2, updated_at = NOW() WHERE id = $1',
      [lead.id, appendNote(lead.notes, `Contato retomado (${step === 't1' ? '1ª' : step === 't2' ? '2ª' : 'reavaliação'} tentativa): ${String(outcomeText || 'respondeu').slice(0, 300)}`)]);
    return { action: 'retomado' };
  }
  const owner = task.assigned_to ? { email: task.assigned_to, name: task.assigned_name || task.assigned_to } : await commercialOwner();
  if (step === 't1') {
    const ok = await insertVendasTask({
      lead, step: 't2', due: addDays(SECOND_TRY_DAYS, now), owner, templateId: 'tpl_reconecta_sem_resposta',
      title: `Vendas — 2ª tentativa (D+7, sem resposta) — ${lead.name}`,
      nextAction: 'Mensagem "Sem resposta — D7" do Plano Diretor. Sem resposta de novo, o card vai para Perdido e volta em 90 dias.',
    });
    return { action: ok ? 'segunda_tentativa' : 'já existia' };
  }
  if (step === 't2') {
    await loseCard('Sem resposta após 2 tentativas (Plano Diretor: reavaliar em 90 dias)');
    await insertVendasTask({
      lead, step: 'reavaliar', due: addDays(REEVALUATE_DAYS, now), owner, priority: 'P3',
      title: `Vendas — reavaliar lead (90 dias após 2 tentativas sem resposta) — ${lead.name}`,
      nextAction: `Interesse anterior: ${lead.desired_product || 'não informado'}. Se responder com interesse, abra nova oportunidade no Vendas.`,
    });
    return { action: 'perdido_reavaliar_90d' };
  }
  return { action: 'encerrado' };
}

module.exports = { syncOmieToVendas, syncKommoToVendas, processStalledVendasCards, advanceVendasAfterTask, vendasStageForOmie, kommoProducts, VENDAS_FUNNEL, STAGE };
