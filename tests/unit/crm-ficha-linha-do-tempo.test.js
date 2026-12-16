/** Linha do tempo da ficha: compras, cards (abertos e ganhos), tarefas e anotações juntos, mais novo primeiro. */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = '';
process.env.SUPABASE_DB_URL = '';
const require = createRequire(import.meta.url);
const CRM = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'backend', 'crm');
const { createTestDb } = require(path.join(CRM, 'v2', 'dev', 'testDb'));
let db;

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  await db.query("INSERT INTO crm_customers (id, name) VALUES ('c_t', 'Cliente Linha')");
  await db.query("INSERT INTO crm_funnels (id, name, slug) VALUES ('fun_t', 'Vendas', 'vendas-t')");
  await db.query(`INSERT INTO crm_stages (id, funnel_id, title, "order", is_won, is_lost) VALUES
    ('st_a','fun_t','Negociação',1,false,false), ('st_w','fun_t','Venda Fechada',2,true,false)`);
  await db.query(`INSERT INTO crm_orders (id, customer_id, origin, net_amount, order_date, status, dedup_key, external_id)
                  VALUES ('o_t', 'c_t', 'distribuicao', 500, CURRENT_DATE - 10, 'valido', 'o_t', '77')`);
  await db.query(`INSERT INTO crm_leads (id, funnel_id, stage_id, customer_id, name, created_at, closed_at) VALUES
    ('l_open', 'fun_t', 'st_a', 'c_t', 'Elevador', NOW() - INTERVAL '1 day', NULL),
    ('l_won', 'fun_t', 'st_w', 'c_t', 'Scanner', NOW() - INTERVAL '12 days', NOW() - INTERVAL '10 days')`);
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, title, due_date, status, dedup_key)
                  VALUES ('t_t', 'c_t', 'x', 'x', 'Ligar 24h', CURRENT_DATE - 9, 'pendente', 't_t')`);
});
test.after(async () => { await db.end(); setTimeout(() => process.exit(0), 50).unref(); });

test('junta compra, cards, ganho e tarefa, mais novo primeiro, e lista o card aberto', async () => {
  const { getCustomerTimeline } = require(path.join(CRM, 'crmCustomerTimeline'));
  const r = await getCustomerTimeline('c_t');
  const kinds = r.events.map((e) => e.kind);
  for (const k of ['compra', 'card', 'ganho', 'tarefa']) assert.ok(kinds.includes(k), k);
  assert.equal(r.events[0].ref.lead_id, 'l_open');
  assert.deepEqual(r.open_cards.map((c) => c.lead_id), ['l_open']);
  const ts = r.events.map((e) => new Date(e.at).getTime());
  assert.deepEqual(ts, [...ts].sort((a, b) => b - a));
});
