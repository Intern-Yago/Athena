/**
 * Venda Fechada no Vendas abre o acompanhamento no Pós-vendas na hora (mesmo antes de faturar) e liga os cards;
 * quando o pedido faturado entra, o mesmo card de pós-venda recebe o pedido (sem duplicar).
 * Cliente da Reconecta que volta a comprar vai para "Reconectado" com a nota e o link do card do Vendas.
 * (Pedidos do Yago em 16/12/2026.)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = '';
process.env.SUPABASE_DB_URL = '';
delete process.env.CRM2_ENABLED;

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CRM = path.join(__dirname, '..', '..', 'backend', 'crm');
const { createTestDb } = require(path.join(CRM, 'v2', 'dev', 'testDb'));
let db;
let boards;

const lead = async (id) => (await db.query('SELECT * FROM crm_leads WHERE id = $1', [id])).rows[0];

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  boards = require(path.join(CRM, 'crmPlanoDiretorBoards'));
  await boards.ensureBoardFunnels({ force: true });
  await db.query(`INSERT INTO crm_funnels (id, name, slug) VALUES ('fun_comercial_dist', 'Vendas', 'vendas') ON CONFLICT (id) DO NOTHING`);
  await db.query(`INSERT INTO crm_stages (id, funnel_id, title, "order", is_won, is_lost) VALUES
    ('stg_dist_3','fun_comercial_dist','Negociação',3,false,false),
    ('stg_dist_4','fun_comercial_dist','Venda Fechada',4,true,false)
    ON CONFLICT (id) DO UPDATE SET is_won = EXCLUDED.is_won`);
  await db.query(`ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS omie_order_code BIGINT`);
  await db.query("INSERT INTO crm_customers (id, name, phone) VALUES ('c_st', 'Stone e Mota', '61999990001'), ('c_rc', 'Oficina Parada', '61999990002')");
});
test.after(async () => { await db.end(); setTimeout(() => process.exit(0), 50).unref(); });

test('Venda Fechada sem pedido faturado: abre o card no Pós-vendas e liga os dois', async () => {
  await db.query(`INSERT INTO crm_leads (id, funnel_id, stage_id, customer_id, name, omie_order_code, estimated_value, closed_at)
                  VALUES ('lead_omie_198', 'fun_comercial_dist', 'stg_dist_4', 'c_st', 'Stone e Mota', 198, 361.24, NOW())`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_st' });
  const v = await lead('lead_omie_198');
  assert.equal(v.post_sale_lead_id, 'lead_pv_lead_lead_omie_198');
  assert.match(v.notes, /Acompanhamento de pós-venda/);
  const pv = await lead(v.post_sale_lead_id);
  assert.equal(pv.funnel_id, 'fun_pos_vendas');
  assert.equal(pv.stage_id, 'stg_pv_nova');
});

test('pedido faturado entra: o mesmo card de pós-venda recebe o pedido, sem card duplicado', async () => {
  await db.query(`INSERT INTO crm_orders (id, customer_id, origin, net_amount, order_date, status, dedup_key, external_id)
                  VALUES ('ord_st', 'c_st', 'distribuicao', 361.24, CURRENT_DATE, 'valido', 'omie:198', '198')`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_st' });
  const cards = (await db.query("SELECT id, source_order_id FROM crm_leads WHERE funnel_id = 'fun_pos_vendas' AND customer_id = 'c_st'")).rows;
  assert.equal(cards.length, 1);
  assert.equal(cards[0].id, 'lead_pv_lead_lead_omie_198');
  assert.equal(cards[0].source_order_id, 'ord_st');
});

test('Reconecta: cliente que aparece no Vendas vai para Reconectado com a nota e o link', async () => {
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, title, due_date, status, dedup_key, created_at)
                  VALUES ('t_rc', 'c_rc', 'reconecta_e', 'reconecta', 'Reconecta', CURRENT_DATE - 5, 'pendente', 'reconecta:c_rc:2026-12', NOW() - INTERVAL '5 days')`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_rc' });
  assert.equal((await lead('lead_rc_c_rc')).stage_id, 'stg_rc_sel');
  await db.query(`INSERT INTO crm_leads (id, funnel_id, stage_id, customer_id, name) VALUES ('v_rc', 'fun_comercial_dist', 'stg_dist_3', 'c_rc', 'Oficina Parada')`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_rc' });
  const rc = await lead('lead_rc_c_rc');
  assert.equal(rc.stage_id, 'stg_rc_reconectado');
  assert.equal(rc.linked_sales_lead_id, 'v_rc');
  assert.match(rc.notes, /Voltou a comprar/);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_rc' });
  assert.equal(((await lead('lead_rc_c_rc')).notes.match(/Voltou a comprar/g) || []).length, 1, 'nota uma vez só');
});

test('card do Omie com o último pedido do cliente vinculado por engano: abre o próprio pós-venda (caso Stone)', async () => {
  await db.query(`INSERT INTO crm_orders (id, customer_id, origin, net_amount, order_date, status, dedup_key, external_id)
                  VALUES ('ord_207', 'c_st', 'distribuicao', 397.36, CURRENT_DATE, 'valido', 'omie:207207', '207')`);
  await db.query(`INSERT INTO crm_leads (id, funnel_id, stage_id, customer_id, name, omie_order_code, source_order_id, closed_at)
                  VALUES ('lead_omie_199', 'fun_comercial_dist', 'stg_dist_4', 'c_st', 'Stone e Mota', 199, 'ord_207', NOW())`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_st' });
  assert.equal((await lead('lead_omie_199')).post_sale_lead_id, 'lead_pv_lead_lead_omie_199');
});

