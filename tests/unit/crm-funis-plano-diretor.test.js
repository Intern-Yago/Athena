/**
 * Funis do Plano Diretor (seção 05): Pós-vendas Athena, Reconecta Athena e Qualificação no Comercial.
 * Os cards andam sozinhos a partir de pedidos, tarefas, pendências e oportunidades. Banco em memória (PGlite).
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
let ops;

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  boards = require(path.join(CRM, 'crmPlanoDiretorBoards'));
  ops = require(path.join(CRM, 'crmOperationsService'));
});
test.after(async () => { await db.end(); });

const stageOf = async (leadId) => (await db.query('SELECT stage_id FROM crm_leads WHERE id = $1', [leadId])).rows[0]?.stage_id;

test('regras puras: etapa do pós-vendas, da Reconecta e movimento só para a frente', () => {
  assert.equal(boards.computePostSaleStage({ age_days: 0 }), 'nova');
  assert.equal(boards.computePostSaleStage({ age_days: 1, done_24h: true }), 'entrega');
  assert.equal(boards.computePostSaleStage({ age_days: 120 }), 'entrega', 'sem data de entrega não se presume entrega (Plano 06)');
  assert.equal(boards.computePostSaleStage({ age_days: 120, delivery_confirmed: true }), 'relacionamento', 'entrega confirmada pela tarefa segue o fluxo');
  assert.equal(boards.computePostSaleStage({ age_days: 5, delivery_date: '2026-12-01' }), 'acompanhamento');
  assert.equal(boards.computePostSaleStage({ age_days: 20, delivery_date: 'x', satisfied: true }), 'satisfeito');
  assert.equal(boards.computePostSaleStage({ age_days: 40, delivery_date: 'x', satisfied: true }), 'relacionamento');
  assert.equal(boards.computePostSaleStage({ age_days: 40, delivery_date: 'x', has_open_issue: true }), 'pendencia');
  assert.equal(boards.computeReconectaStage({}), 'selecionado');
  assert.equal(boards.computeReconectaStage({ contacted: true }), 'contato');
  assert.equal(boards.computeReconectaStage({ contacted: true, paused: true }), 'sem_resposta');
  assert.equal(boards.computeReconectaStage({ reconnected: true, need_mapped: true }), 'necessidade');
  assert.equal(boards.computeReconectaStage({ has_opportunity: true, refused: true }), 'recusa');

  assert.equal(boards.nextStageId('stg_pv_acomp', 'stg_pv_entrega'), 'stg_pv_acomp', 'não volta etapa');
  assert.equal(boards.nextStageId('stg_pv_acomp', 'stg_pv_pendencia'), 'stg_pv_pendencia', 'entra na exceção');
  assert.equal(boards.nextStageId('stg_pv_pendencia', 'stg_pv_acomp'), 'stg_pv_acomp', 'sai da exceção');
  assert.equal(boards.nextStageId('stg_rc_sem_interesse', 'stg_rc_contato'), 'stg_rc_sem_interesse', 'encerramento da equipe fica');
  assert.equal(boards.nextStageId('stg_rc_sem_resposta', 'stg_rc_sel'), 'stg_rc_sel', 'novo ciclo reabre');
  assert.equal(boards.nextStageId('stg_rc_reconectado', 'stg_rc_recusa'), 'stg_rc_recusa', 'recusa sempre registra');
});

test('cria os funis do Plano e põe Qualificação no Comercial uma vez só', async () => {
  await ops.ensurePlanoDiretorFunnels();
  await ops.ensurePlanoDiretorFunnels();
  const f = (await db.query(`SELECT id FROM crm_funnels WHERE id IN ('fun_pos_vendas','fun_reconecta') ORDER BY id`)).rows.map((r) => r.id);
  assert.deepEqual(f, ['fun_pos_vendas', 'fun_reconecta']);
  const dist = (await db.query(`SELECT title FROM crm_stages WHERE funnel_id = 'fun_comercial_dist' ORDER BY "order"`)).rows.map((r) => r.title);
  assert.deepEqual(dist, ['Novo Lead / Handoff', 'Qualificação', 'Orçamento Enviado', 'Negociação', 'Venda Fechada', 'Perdido']);
  const rep = (await db.query(`SELECT title FROM crm_stages WHERE funnel_id = 'fun_comercial_rep' ORDER BY "order"`)).rows.map((r) => r.title);
  assert.equal(rep[1], 'Qualificação');
  assert.equal(rep.filter((t) => t === 'Qualificação').length, 1);
});

test('pós-vendas: venda nova anda pela régua, entra e sai da pendência', async () => {
  await db.query(`INSERT INTO crm_customers (id, name, phone) VALUES ('c_pv','Oficina Pós','61988887777')`);
  await db.query(`INSERT INTO crm_orders (id, customer_id, origin, supplier, external_id, dedup_key, order_date, status, gross_amount, net_amount)
                  VALUES ('o_pv','c_pv','distribuicao','Athena','o_pv','o_pv', CURRENT_DATE,'valido',5000,5000),
                         ('o_hist','c_pv','distribuicao','Athena','o_hist','o_hist', CURRENT_DATE - 100,'valido',900,900)`);
  await db.query(`UPDATE crm_orders SET import_batch_id = NULL`);
  await db.query(`INSERT INTO crm_import_batches (id, source_file) VALUES ('lote1','planilha.xlsx')`);
  await db.query(`UPDATE crm_orders SET import_batch_id = 'lote1' WHERE id = 'o_hist'`);

  await boards.syncPlanoDiretorBoards();
  assert.equal(await stageOf('lead_pv_o_pv'), 'stg_pv_nova');
  const card = (await db.query(`SELECT * FROM crm_leads WHERE id = 'lead_pv_o_pv'`)).rows[0];
  assert.equal(card.customer_id, 'c_pv', 'ligado ao cliente, sem cadastro novo');
  assert.equal(card.source_order_id, 'o_pv');
  assert.equal(Number(card.estimated_value), 5000);
  assert.equal(await stageOf('lead_pv_o_hist'), undefined, 'histórico importado não vira card');

  await db.query(`INSERT INTO crm_tasks (id, customer_id, order_id, task_type, task_category, title, due_date, assigned_to, status, outcome, completed_at)
                  VALUES ('t_24','c_pv','o_pv','regua_24h','regua','24h', CURRENT_DATE, 'n@x', 'concluida', 'Cliente respondeu', NOW())`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_pv' });
  assert.equal(await stageOf('lead_pv_o_pv'), 'stg_pv_entrega');

  await db.query(`UPDATE crm_orders SET delivery_date = CURRENT_DATE WHERE id = 'o_pv'`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_pv' });
  assert.equal(await stageOf('lead_pv_o_pv'), 'stg_pv_acomp');

  await db.query(`INSERT INTO crm_interactions (id, customer_id, author_name, channel, summary, is_issue, issue_status, occurred_at)
                  VALUES ('i_pv','c_pv','Nathália','whatsapp','Máquina com defeito', true, 'aberta', NOW())`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_pv' });
  assert.equal(await stageOf('lead_pv_o_pv'), 'stg_pv_pendencia');

  await db.query(`UPDATE crm_interactions SET issue_status = 'resolvida' WHERE id = 'i_pv'`);
  await db.query(`INSERT INTO crm_tasks (id, customer_id, order_id, task_type, task_category, title, due_date, assigned_to, status, outcome, completed_at)
                  VALUES ('t_e7','c_pv','o_pv','regua_entrega7','regua','7d', CURRENT_DATE, 'n@x', 'concluida', 'Cliente satisfeito', NOW())`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_pv' });
  assert.equal(await stageOf('lead_pv_o_pv'), 'stg_pv_satisfeito');
  const moves = (await db.query(`SELECT COUNT(*)::int AS n FROM crm_stage_transitions WHERE lead_id = 'lead_pv_o_pv'`)).rows[0].n;
  assert.equal(moves, 4, 'cada movimento fica no histórico');
});

test('reconecta: selecionado, contato, reconectado; recusa encerra', async () => {
  await db.query(`INSERT INTO crm_customers (id, name, phone, abc_class) VALUES ('c_rc','Oficina Parada','61977776666','A'), ('c_rc2','Oficina Recusa','61966665555','B')`);
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, title, due_date, assigned_to, status, dedup_key)
                  VALUES ('t_rc','c_rc','reconecta_b','reconecta','Reconecta', CURRENT_DATE, 'n@x', 'pendente', 'reconecta:c_rc:2026-12'),
                         ('t_rc2','c_rc2','reconecta_b','reconecta','Reconecta', CURRENT_DATE, 'n@x', 'pendente', 'reconecta:c_rc2:2026-12')`);
  await boards.syncPlanoDiretorBoards();
  assert.equal(await stageOf('lead_rc_c_rc'), 'stg_rc_sel');

  await db.query(`UPDATE crm_tasks SET status = 'aguardando_resposta', sent_at = NOW() WHERE id = 't_rc'`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_rc' });
  assert.equal(await stageOf('lead_rc_c_rc'), 'stg_rc_contato');

  await db.query(`UPDATE crm_tasks SET status = 'concluida', outcome = 'Cliente respondeu: vai pensar', completed_at = NOW() WHERE id = 't_rc'`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_rc' });
  assert.equal(await stageOf('lead_rc_c_rc'), 'stg_rc_reconectado');

  await db.query(`UPDATE crm_tasks SET status = 'concluida', outcome = 'Recusou contato', completed_at = NOW() WHERE id = 't_rc2'`);
  await boards.syncPlanoDiretorBoards({ customerId: 'c_rc2' });
  assert.equal(await stageOf('lead_rc_c_rc2'), 'stg_rc_recusa');
  const closed = (await db.query(`SELECT closed_at FROM crm_leads WHERE id = 'lead_rc_c_rc2'`)).rows[0].closed_at;
  assert.ok(closed, 'encerramento registra a data');
});

test('sincronizar de novo não duplica nem mexe; card levado a outro funil não quebra', async () => {
  const again = await boards.syncPlanoDiretorBoards();
  assert.deepEqual(again, { created: 0, moved: 0 });
  await db.query(`UPDATE crm_leads SET funnel_id = 'fun_comercial_dist', stage_id = 'stg_dist_1' WHERE id = 'lead_rc_c_rc'`);
  const r = await boards.syncPlanoDiretorBoards();
  assert.equal(r.created, 0);
  assert.equal((await db.query(`SELECT funnel_id FROM crm_leads WHERE id = 'lead_rc_c_rc'`)).rows[0].funnel_id, 'fun_comercial_dist', 'a escolha da equipe fica');
  await db.query(`UPDATE crm_leads SET funnel_id = 'fun_reconecta', stage_id = 'stg_rc_reconectado' WHERE id = 'lead_rc_c_rc'`);
});

test('painel: Funil de atendimento conta só os funis comerciais por padrão', async () => {
  const panel = require(path.join(CRM, 'crmCommercialPanelService'));
  const d = await panel.getCommercialPanel({ isAdmin: true, userEmail: 'g@x' });
  assert.equal(d.funnel.cards.inProgress, 0, 'cards do pós-vendas e da Reconecta não contam como leads');
  const all = await panel.getCommercialPanel({ isAdmin: true, userEmail: 'g@x', funnel: 'all' });
  assert.ok(all.funnel.cards.inProgress >= 2);
  const only = await panel.getCommercialPanel({ isAdmin: true, userEmail: 'g@x', funnel: 'fun_reconecta' });
  assert.equal(only.funnel.cards.inProgress, 1, 'só o card aberto da Reconecta');
  assert.ok(d.funnel.funnelOptions.some((f) => f.id === 'fun_pos_vendas'));
});
