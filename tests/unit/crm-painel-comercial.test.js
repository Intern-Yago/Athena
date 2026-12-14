/**
 * Painel comercial da página inicial: inteligência histórica, alertas, minha rotina e funil do mês.
 * Banco em memória (PGlite), nada de produção.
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
let panel;
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  panel = require(path.join(CRM, 'crmCommercialPanelService'));
});
test.after(async () => { await db.end(); });

test('computeIntelligence: ticket, recompra com 1 casa, 90+ dias, Curva A e modalidade', () => {
  const ref = new Date('2026-12-10T12:00:00Z');
  const r = panel.computeIntelligence([
    { customer_id: 'a', order_count: 3, total_value: 8000, dist_value: 8000, rep_value: 0, last_order_date: '2026-12-01' },
    { customer_id: 'b', order_count: 1, total_value: 1500, dist_value: 0, rep_value: 1500, last_order_date: '2026-05-01' },
    { customer_id: 'c', order_count: 1, total_value: 500, dist_value: 500, rep_value: 0, last_order_date: '2026-01-01' },
  ], { referenceDate: ref });
  assert.equal(r.totalVolume, 10000);
  assert.equal(r.totalOrders, 5);
  assert.equal(r.avgTicket, 2000);
  assert.equal(r.buyers, 3);
  assert.equal(r.repurchaseRate, 33.3);
  assert.equal(r.over90Days, 2);
  assert.equal(r.curveA, 1, 'só o cliente que leva a soma até 80%');
  assert.equal(r.byModality.distribuicao.pct, 85);
  assert.equal(r.byModality.representacao.pct, 15);
  assert.equal(panel.computeIntelligence([]).avgTicket, null, 'sem pedido não inventa ticket');
});

test('routineTaskMeta: ação, prazo e telefone de envio', () => {
  const a = panel.routineTaskMeta({ task_type: 'regua_24h', channel: 'whatsapp', template_owner: 'nathalia', title: 'x' });
  assert.deepEqual([a.action, a.deadline, a.sendFrom.key], ['Agradecer nova compra', '24h', 'proprio']);
  const b = panel.routineTaskMeta({ task_type: 'regua_30d', channel: 'whatsapp', template_owner: 'comercial' });
  assert.equal(b.sendFrom.label, 'Comercial');
  const c = panel.routineTaskMeta({ task_type: 'confirmar_entrega', channel: 'interno' });
  assert.equal(c.sendFrom.key, 'interno');
  assert.equal(c.deadline, '7 dias sem entrega confirmada');
  const d = panel.routineTaskMeta({ task_type: 'manual', channel: 'interno', title: 'Ligar para fornecedor — Fulano' });
  assert.equal(d.action, 'Ligar para fornecedor');
});

test('deriveLeadStatus e monthRange', () => {
  assert.equal(panel.deriveLeadStatus({ is_won: true }), 'venda_realizada');
  assert.equal(panel.deriveLeadStatus({ is_lost: true }), 'venda_nao_realizada');
  assert.equal(panel.deriveLeadStatus({ stage_title: 'Visita Agendada' }), 'agendamento');
  assert.equal(panel.deriveLeadStatus({ has_appointment: true }), 'agendamento');
  assert.equal(panel.deriveLeadStatus({ stage_title: 'Novo lead' }), 'pendente');
  assert.deepEqual(panel.monthRange('2026-02'), { ym: '2026-02', from: '2026-02-01', to: '2026-02-28', days: 28 });
});

test('painel sem pedidos explica o que falta em vez de mostrar zero', async () => {
  const data = await panel.getCommercialPanel({ isAdmin: true, userEmail: 'gestora@x' });
  assert.match(data.intelligence.empty, /Nenhum pedido/);
  assert.equal(data.routine.pending, 0);
  assert.equal(data.routine.progress, null);
});

test('painel com dados: inteligência, alertas, rotina por usuário e funil do mês', async () => {
  const cust = (id, name, abc) => db.query(`INSERT INTO crm_customers (id, name, phone, abc_class) VALUES ($1,$2,'61999990000',$3)`, [id, name, abc]);
  const order = (id, cid, date, value, origin = 'distribuicao') => db.query(`
    INSERT INTO crm_orders (id, customer_id, origin, supplier, external_id, dedup_key, order_date, status, gross_amount, net_amount)
    VALUES ($1,$2,$3,'Athena',$1,$1,$4,'valido',$5,$5)`, [id, cid, origin, date, value]);
  await cust('c_a', 'Oficina Grande', 'A');
  await cust('c_b', 'Oficina Pequena', 'C');
  await order('o1', 'c_a', day(-200), 9000);
  await order('o2', 'c_a', day(-150), 9000, 'representacao');
  await order('o3', 'c_b', day(-5), 2000);

  await db.query(`INSERT INTO crm_message_templates (id, code, category, title, channel, default_owner, body)
                  VALUES ('tpl_regua_24h','regua_24h','regua','24h','whatsapp','nathalia','Olá {{nome}}')
                  ON CONFLICT (id) DO NOTHING`);
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, channel, template_id, title, due_date, assigned_to, status)
                  VALUES ('t1','c_b','regua_24h','regua','whatsapp','tpl_regua_24h','24h Pós-Compra — Oficina Pequena', CURRENT_DATE, 'nathalia@x', 'pendente'),
                         ('t2','c_b','regua_3d','regua','whatsapp',NULL,'3 dias — Oficina Pequena', CURRENT_DATE, 'nathalia@x', 'concluida'),
                         ('t3','c_b','regua_7d','regua','whatsapp',NULL,'Futura — Oficina Pequena', CURRENT_DATE + 5, 'nathalia@x', 'pendente'),
                         ('t4','c_b','manual','manual','interno',NULL,'De outra pessoa', CURRENT_DATE, 'outra@x', 'pendente')`);
  await db.query(`UPDATE crm_tasks SET completed_at = NOW() WHERE id = 't2'`);
  await db.query(`INSERT INTO crm_opportunities (id, customer_id, desired_product, expected_date, status, assigned_to)
                  VALUES ('op1','c_b','Elevador', CURRENT_DATE + 3, 'aberta', 'nathalia@x'),
                         ('op2','c_b','Scanner', CURRENT_DATE + 60, 'aberta', 'nathalia@x')`);

  const admin = await panel.getCommercialPanel({ isAdmin: true, userEmail: 'gestora@x' });
  const it = admin.intelligence;
  assert.equal(it.totalVolume, 20000);
  assert.equal(it.buyers, 2);
  assert.equal(it.repurchaseRate, 50);
  assert.equal(it.over90Days, 1);
  assert.equal(it.byModality.representacao.pct, 45);

  const al = Object.fromEntries(admin.alerts.map((a) => [a.key, a]));
  assert.equal(al.estrategicos_sem_contato.count, 1, 'Curva A, 150 dias sem comprar, sem tarefa aberta');
  assert.equal(al.estrategicos_sem_contato.items[0].title, 'Oficina Grande');
  assert.equal(al.pos_venda_pendente.count, 1, 'só régua vencendo até hoje');
  assert.equal(al.pos_venda_pendente.target.preset.dueFilter, 'ate_hoje');
  assert.equal(al.oportunidades_previsao.count, 1, 'só a que vence em até 15 dias');

  const nat = await panel.getCommercialPanel({ isAdmin: false, userEmail: 'Nathalia@X', owner: 'outra@x' });
  assert.equal(nat.intelligence, null, 'membro não vê faturamento');
  assert.equal(nat.scope.owner, 'nathalia@x', 'membro não troca o responsável');
  assert.equal(nat.routine.pending, 1);
  assert.equal(nat.routine.done, 1);
  assert.equal(nat.routine.progress, 50);
  const first = nat.routine.tasks.find((t) => t.id === 't1');
  assert.equal(first.action, 'Agradecer nova compra');
  assert.equal(first.customerName, 'Oficina Pequena');
  assert.equal(first.sendFrom.key, 'proprio');
  assert.equal(nat.funnel.tasksToday, 1);
  assert.equal(nat.funnel.newLeads.series.length >= 28, true, 'um ponto por dia do mês');
});

test('inteligência segue o período escolhido; 90+ dias olha a última compra no histórico todo', async () => {
  await db.query(`INSERT INTO crm_customers (id, name) VALUES ('per_a', 'Período A'), ('per_b', 'Período B')`);
  await db.query(`INSERT INTO crm_orders (id, customer_id, origin, supplier, dedup_key, order_date, status, gross_amount, net_amount) VALUES
    ('per_o1', 'per_a', 'distribuicao', 'Athena', 'per:1', '2024-03-10', 'valido', 1000, 1000),
    ('per_o2', 'per_a', 'representacao', 'EAATA', 'per:2', '2024-03-20', 'valido', 3000, 3000),
    ('per_o3', 'per_b', 'distribuicao', 'Athena', 'per:3', '2024-03-15', 'valido', 500, 500),
    ('per_o4', 'per_b', 'distribuicao', 'Athena', $1, $2, 'valido', 700, 700)`, ['per:4', day(-5)]);
  const it = (await panel.getCommercialPanel({ isAdmin: true, userEmail: 'g@x', from: '2024-03-01', to: '2024-03-31' })).intelligence;
  assert.equal(it.totalOrders, 3, 'só os pedidos de março/2024');
  assert.equal(it.totalVolume, 4500);
  assert.equal(it.buyers, 2);
  assert.equal(it.recurrentBuyers, 1, 'A comprou 2 vezes no período');
  assert.equal(it.byModality.representacao.value, 3000);
  assert.equal(it.over90Days, 1, 'B comprou há 5 dias: não está parado, mesmo sem compra recente dentro do período');
  assert.equal(it.firstOrderDate, '2024-03-10');
  assert.equal(it.lastOrderDate, '2024-03-20', 'último pedido do período, não do histórico');
  const vazio = (await panel.getCommercialPanel({ isAdmin: true, userEmail: 'g@x', from: '2023-01-01', to: '2023-01-31' })).intelligence;
  assert.match(vazio.empty, /período/);
  const tudo = (await panel.getCommercialPanel({ isAdmin: true, userEmail: 'g@x' })).intelligence;
  assert.ok(tudo.totalOrders >= 4, 'sem período = histórico completo');
});
