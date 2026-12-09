/**
 * Central de Tarefas (motor em uso) × Plano Diretor: necessidade → oportunidade no funil + tarefa da gestora,
 * conversão comercial, clientes reativados, vendas originadas no pós-vendas, Reconecta Nathalia × gestora
 * (estratégicos) e conciliação quando o cliente volta a comprar.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = ''; // nunca toca banco real: usuários da equipe caem no responsável padrão
process.env.SUPABASE_DB_URL = '';
delete process.env.CRM2_ENABLED;

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CRM = path.join(__dirname, '..', '..', 'backend', 'crm');
const { createTestDb } = require(path.join(CRM, 'v2', 'dev', 'testDb'));
let db;
let ops;
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  ops = require(path.join(CRM, 'crmOperationsService'));
});
test.after(async () => { await db.end(); });

async function customer(id, name, extra = {}) {
  await db.query(`INSERT INTO crm_customers (id, name, phone, abc_class, priority_band, rfv_v_total, rfv_r_days)
                  VALUES ($1,$2,'61999990000',$3,$4,$5,$6)`,
  [id, name, extra.abc || null, extra.band || null, extra.value || 0, extra.rdays || null]);
}
const order = (id, cid, date, value = 1000) => db.query(`
  INSERT INTO crm_orders (id, customer_id, origin, supplier, external_id, dedup_key, order_date, status, gross_amount, net_amount)
  VALUES ($1,$2,'distribuicao','Athena',$1,$1,$3,'valido',$4,$4)`, [id, cid, date, value]);

test('necessidade mapeada vira oportunidade, card no funil e tarefa para a gestora', async () => {
  await customer('cli_h1', 'Oficina Handoff');
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, title, due_date, assigned_to, status)
                  VALUES ('tsk_h1','cli_h1','regua_30d','regua','30 dias', CURRENT_DATE, 'nathalia@x', 'pendente')`);
  const opp = await ops.createHandoffOpportunity({
    customer_id: 'cli_h1', task_id: 'tsk_h1', funnel_slug: 'comercial_rep', desired_product: 'Elevador 4t',
    quantity: 2, expected_date: day(20), estimated_value: 32000, context: 'Quer trocar o elevador antigo', created_by: 'Nathália',
  });
  assert.equal(Number(opp.quantity), 2);
  assert.equal(Number(opp.estimated_value), 32000);
  assert.equal(opp.origin, 'handoff_pos_venda');
  const lead = (await db.query('SELECT * FROM crm_leads WHERE id = $1', [opp.lead_id])).rows[0];
  assert.ok(lead, 'card criado no funil');
  assert.equal(lead.funnel_id, 'fun_comercial_rep');
  assert.equal(lead.customer_id, 'cli_h1', 'vinculado ao cliente, sem criar cliente novo');
  assert.match(lead.notes, /quantidade 2/);
  const tg = (await db.query("SELECT * FROM crm_tasks WHERE opportunity_id = $1", [opp.id])).rows[0];
  assert.ok(tg, 'tarefa da gestora criada');
  assert.equal(tg.status, 'pendente');
  assert.equal((await db.query("SELECT status FROM crm_tasks WHERE id = 'tsk_h1'")).rows[0].status, 'concluida');
});

test('venda ganha no funil fecha a oportunidade e entra na conversão e nas vendas originadas no pós-vendas', async () => {
  const { rows: [opp] } = await db.query("SELECT * FROM crm_opportunities WHERE customer_id = 'cli_h1'");
  await order('ord_h1', 'cli_h1', day(0), 30500);
  await db.query("UPDATE crm_leads SET source_order_id = 'ord_h1' WHERE id = $1", [opp.lead_id]);
  await ops.syncOpportunityFromLead(opp.lead_id, { won: true });
  assert.equal((await db.query('SELECT status FROM crm_opportunities WHERE id = $1', [opp.id])).rows[0].status, 'ganha');
  assert.equal((await db.query("SELECT COUNT(*)::int n FROM crm_tasks WHERE opportunity_id = $1 AND status = 'pendente'", [opp.id])).rows[0].n, 0);

  await customer('cli_h2', 'Oficina Perdida');
  const o2 = await ops.createHandoffOpportunity({ customer_id: 'cli_h2', desired_product: 'Scanner', created_by: 'Nathália' });
  await ops.syncOpportunityFromLead(o2.lead_id, { lost: true, reason: 'preço' });

  const ind = await ops.getPlanoDiretorIndicators();
  assert.deepEqual(ind.conversion, { won: 1, lost: 1, closed: 2, pct: 50 });
  assert.equal(ind.postSaleOrigin.orders, 1);
  assert.equal(ind.postSaleOrigin.volume, 30500);
  assert.equal(ind.demand.open, 0);
});

test('demanda futura lista oportunidades abertas com quantidade, prazo, valor e responsável', async () => {
  await customer('cli_h3', 'Oficina Demanda');
  await ops.createHandoffOpportunity({ customer_id: 'cli_h3', desired_product: 'Balanceadora', quantity: 1, expected_date: day(5), estimated_value: 9000, created_by: 'Nathália' });
  const ind = await ops.getPlanoDiretorIndicators();
  assert.equal(ind.demand.open, 1);
  assert.equal(ind.demand.value, 9000);
  assert.equal(ind.demand.items[0].desired_product, 'Balanceadora');
  assert.ok(ind.demand.byOwner[0].owner);
  assert.equal(ind.alerts.find((a) => a.key === 'oportunidades_proximas').count, 1);
});

test('reativado: comprador antigo abordado pela Reconecta que volta a comprar; abordagem em aberto é conciliada', async () => {
  await customer('cli_r1', 'Oficina Sumida', { abc: 'B', band: 'P2' });
  await order('ord_r_old', 'cli_r1', day(-200), 5000);
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, title, due_date, assigned_to, status, dedup_key, created_at)
                  VALUES ('tsk_r1','cli_r1','reconecta_p2','reconecta','Reconecta', CURRENT_DATE - 3, 'nathalia@x', 'aguardando_resposta', 'rc:r1', NOW() - interval '3 days')`);
  await order('ord_r_new', 'cli_r1', day(0), 7000);
  await ops.generateReguaTasks();
  assert.equal((await db.query("SELECT status FROM crm_tasks WHERE id = 'tsk_r1'")).rows[0].status, 'cancelada');
  const ind = await ops.getPlanoDiretorIndicators();
  assert.equal(ind.reactivated.customers, 1);
  assert.equal(ind.reactivated.volume, 7000);
});

test('Reconecta: Curva A (estratégico) vai para a gestora, demais para a Nathalia; P3 entra na fila', async (t) => {
  const dow = new Date().getDay();
  if (dow === 0 || dow === 6) { t.skip('Reconecta só gera em dia útil'); return; }
  await customer('cli_ra', 'Oficina Estratégica', { abc: 'A', band: 'P1', value: 90000, rdays: 200 });
  await customer('cli_rc', 'Oficina Antiga', { abc: 'C', band: 'P3', value: 800, rdays: 400 });
  const r = await ops.generateReconectaTasks({ dailyCap: 5, gestoraCap: 5 });
  const who = async (cid) => (await db.query("SELECT assigned_to FROM crm_tasks WHERE customer_id = $1 AND task_category = 'reconecta' AND status = 'pendente'", [cid])).rows[0]?.assigned_to;
  assert.equal(await who('cli_ra'), 'athena.consultoria.automotiva@gmail.com', 'gestora assume o estratégico');
  assert.equal(await who('cli_rc'), 'admathenas2026@gmail.com', 'Nathalia aborda o P3');
  assert.ok(r.byQueue.gestora >= 1 && r.byQueue.nathalia >= 1);
  const again = await ops.generateReconectaTasks({ dailyCap: 5, gestoraCap: 5 });
  assert.equal((await db.query("SELECT COUNT(*)::int n FROM crm_tasks WHERE customer_id IN ('cli_ra','cli_rc') AND task_category = 'reconecta'")).rows[0].n, 2, 'não duplica');
  assert.equal(again.created, 0);
});
