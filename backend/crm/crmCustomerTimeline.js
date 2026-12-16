'use strict';
/**
 * Linha do tempo da ficha do cliente (pedido do Yago, 16/12/2026): compras, cards de todos os funis,
 * tarefas e anotações num só lugar, do mais novo para o mais antigo. Só leitura.
 */
const db = require('./db');

const MAX_PER_KIND = 200;

function money(v) {
  const n = Number(v || 0);
  return n ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '';
}

async function q(sql, params) {
  try { return (await db.crmPool.query(sql, params)).rows; } catch (_) { return []; }
}

async function getCustomerTimeline(customerId) {
  const pool = db.crmPool;
  if (!pool || !customerId) return { events: [], open_cards: [] };

  const [orders, leads, tasks, notes] = await Promise.all([
    q(`SELECT *
         FROM crm_orders WHERE customer_id = $1 ORDER BY order_date DESC NULLS LAST LIMIT ${MAX_PER_KIND}`, [customerId]),
    q(`SELECT l.id, l.funnel_id, l.name, l.created_at, l.closed_at, l.lost_reason, l.estimated_value,
              f.name AS funnel_name, s.title AS stage_title, COALESCE(s.is_won, false) AS is_won, COALESCE(s.is_lost, false) AS is_lost
         FROM crm_leads l
         LEFT JOIN crm_funnels f ON f.id = l.funnel_id
         LEFT JOIN crm_stages s ON s.id = l.stage_id
        WHERE l.customer_id = $1 ORDER BY l.created_at DESC NULLS LAST LIMIT ${MAX_PER_KIND}`, [customerId]),
    q(`SELECT id, title, status, due_date, completed_at, assigned_name, assigned_to, created_at
         FROM crm_tasks WHERE customer_id = $1 ORDER BY COALESCE(completed_at, due_date::timestamptz) DESC LIMIT ${MAX_PER_KIND}`, [customerId]),
    q(`SELECT id, type, title, details, occurred_at
         FROM crm_customer_history WHERE customer_id = $1 ORDER BY occurred_at DESC LIMIT ${MAX_PER_KIND}`, [customerId]),
  ]);

  const events = [];
  for (const o of orders) {
    events.push({
      kind: 'compra',
      at: o.order_date,
      title: `Compra${o.external_id ? ` · pedido ${o.external_id}` : ''}${money(o.net_amount) ? ` · ${money(o.net_amount)}` : ''}`,
      detail: [o.product_name, o.origin === 'representacao' ? `representação${o.supplier ? ` (${o.supplier})` : ''}` : 'distribuição',
        o.status && !['valido', 'confirmado'].includes(o.status) ? o.status.replace(/_/g, ' ') : null].filter(Boolean).join(' · '),
      ref: { order_id: o.id },
    });
  }
  const openCards = [];
  for (const l of leads) {
    const open = !l.is_won && !l.is_lost;
    const link = { funnel_id: l.funnel_id, lead_id: l.id };
    events.push({
      kind: 'card',
      at: l.created_at,
      title: `Card aberto em ${l.funnel_name || l.funnel_id}`,
      detail: [l.name, l.stage_title ? `etapa atual: ${l.stage_title}` : null].filter(Boolean).join(' · '),
      ref: link,
    });
    if (l.closed_at && (l.is_won || l.is_lost)) {
      events.push({
        kind: l.is_won ? 'ganho' : 'perdido',
        at: l.closed_at,
        title: `${l.is_won ? 'Ganho' : 'Perdido'} em ${l.funnel_name || l.funnel_id}${l.is_won && money(l.estimated_value) ? ` · ${money(l.estimated_value)}` : ''}`,
        detail: l.is_lost && l.lost_reason ? `Motivo: ${l.lost_reason}` : l.stage_title || '',
        ref: link,
      });
    }
    if (open) openCards.push({ ...link, name: l.name, funnel_name: l.funnel_name || l.funnel_id, stage_title: l.stage_title || '' });
  }
  for (const t of tasks) {
    const done = t.status === 'concluida' && t.completed_at;
    events.push({
      kind: done ? 'tarefa_feita' : 'tarefa',
      at: done ? t.completed_at : t.due_date,
      title: t.title,
      detail: [done ? 'concluída' : `${String(t.status || 'pendente').replace(/_/g, ' ')} · vence ${t.due_date ? new Date(t.due_date).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—'}`,
        t.assigned_name || null].filter(Boolean).join(' · '),
      ref: { task_id: t.id },
    });
  }
  for (const n of notes) {
    const d = n.details || {};
    events.push({
      kind: 'anotacao',
      at: n.occurred_at,
      title: n.title,
      detail: [d.texto || d.text || d.descricao || '', d.autor ? `— ${d.autor}` : ''].filter(Boolean).join(' '),
      ref: { history_id: n.id },
    });
  }

  const ts = (v) => (v ? new Date(v).getTime() : 0);
  events.sort((a, b) => ts(b.at) - ts(a.at));
  return { events, open_cards: openCards };
}

module.exports = { getCustomerTimeline };
