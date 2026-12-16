/**
 * Funil Vendas alimentado pelo Omie (orçamentos e pedidos em aberto) e pelo Kommo (leads comerciais).
 * Banco em memória (PGlite) e Omie falso.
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
let vendas;

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  vendas = require(path.join(CRM, 'crmVendasBoardSync'));
  await db.query(`INSERT INTO crm_funnels (id, name) VALUES ('fun_comercial_dist', 'Vendas') ON CONFLICT (id) DO NOTHING`);
  await db.query(`INSERT INTO crm_stages (id, funnel_id, title, "order", is_won, is_lost) VALUES
    ('stg_dist_1','fun_comercial_dist','Novo Lead / Handoff',0,false,false),
    ('stg_dist_2','fun_comercial_dist','Orçamento Enviado',2,false,false),
    ('stg_dist_3','fun_comercial_dist','Negociação',3,false,false),
    ('stg_dist_4','fun_comercial_dist','Venda Fechada',4,true,false),
    ('stg_dist_5','fun_comercial_dist','Perdido',5,false,true)
    ON CONFLICT (id) DO UPDATE SET "order" = EXCLUDED."order", is_won = EXCLUDED.is_won, is_lost = EXCLUDED.is_lost`);
  await db.query(`INSERT INTO crm_customers (id, name, phone) VALUES ('c1','Oficina Um','61900000001'), ('c2','Oficina Dois','61900000002'), ('c3','Oficina Três','61900000003')`);
});
test.after(async () => { await db.end(); });

const pedido = (code, etapa, cliente, valor, extra = {}) => ({
  cabecalho: { codigo_pedido: code, numero_pedido: String(code).slice(-3), etapa, codigo_cliente: cliente },
  infoCadastro: { cancelado: extra.cancelado ? 'S' : 'N', dInc: extra.dInc },
  total_pedido: { valor_total_pedido: valor },
  det: [{ produto: { descricao: extra.produto || 'Elevador 4t' } }],
});

function fakeOmie(byStage, consult = {}) {
  return async (ep, call, param) => {
    if (call === 'ListarPedidos') return { total_de_paginas: 1, pedido_venda_produto: byStage[param.etapa] || [] };
    if (call === 'ConsultarPedido') return { pedido_venda_produto: consult[param.codigo_pedido] };
    throw new Error(`chamada inesperada ${call}`);
  };
}
const resolveCustomer = async (id) => ({ 101: 'c1', 102: 'c2', 103: 'c3' }[id] || null);
const card = async (code) => (await db.query('SELECT * FROM crm_leads WHERE omie_order_code = $1', [code])).rows[0];

test('etapa do Vendas para cada etapa do Omie', () => {
  const f = vendas.vendasStageForOmie;
  assert.equal(f({ etapa: '00' }), 'stg_dist_2');
  assert.equal(f({ etapa: '20' }), 'stg_dist_4', 'pedido sem faturar já é venda fechada');
  assert.equal(f({ etapa: '60' }), 'stg_dist_4');
  assert.equal(f({ etapa: '70' }), 'stg_dist_4');
  assert.equal(f({ etapa: '00', cancelado: true }), 'stg_dist_5');
});

test('Omie: orçamento vira card, pedido ainda sem faturar já é Venda Fechada, orçamento sem valor não entra', async () => {
  const omie = fakeOmie({ '00': [pedido(9001, '00', 101, 5000, { dInc: '15/10/2026' }), pedido(9009, '00', 103, 0)], '20': [pedido(9002, '20', 102, 1200)] });
  const r = await vendas.syncOmieToVendas({ omie, resolveCustomer });
  assert.equal(r.created, 2);
  const a = await card(9001);
  assert.equal(a.stage_id, 'stg_dist_2');
  assert.equal(a.customer_id, 'c1');
  assert.equal(Number(a.estimated_value), 5000);
  assert.equal(a.desired_product, 'Elevador 4t');
  assert.equal(new Date(a.created_at).toISOString().slice(0, 10), '2026-10-15', 'card nasce na data do orçamento');
  const b = await card(9002);
  assert.equal(b.stage_id, 'stg_dist_4', 'pedido existe = venda ganha (caso Stone: entregue e sem nota)');
  assert.equal(b.omie_pending_bill, true, 'segue acompanhado até faturar');
  assert.equal(await card(9009), undefined);
  const again = await vendas.syncOmieToVendas({ omie, resolveCustomer });
  assert.equal(again.created, 0, 'rodar de novo não duplica');
});

test('Omie: pedido que saiu das etapas abertas avança (faturado) ou vira perda (cancelado), e nunca volta', async () => {
  const omie = fakeOmie({}, { 9001: pedido(9001, '60', 101, 5000), 9002: pedido(9002, '20', 102, 1200, { cancelado: true }) });
  const r = await vendas.syncOmieToVendas({ omie, resolveCustomer });
  assert.equal(r.advanced, 1);
  assert.equal(r.lost, 1);
  const a = await card(9001);
  assert.equal(a.stage_id, 'stg_dist_4');
  assert.ok(a.closed_at);
  assert.equal((await card(9002)).lost_reason, 'Pedido cancelado no Omie');
  const back = await vendas.syncOmieToVendas({ omie: fakeOmie({ '00': [pedido(9001, '00', 101, 5000)] }), resolveCustomer });
  assert.equal(back.advanced, 0);
  assert.equal((await card(9001)).stage_id, 'stg_dist_4', 'card fechado não volta para orçamento');
});

test('Omie: cliente que já tem card aberto no Vendas recebe o pedido no mesmo card', async () => {
  await db.query(`INSERT INTO crm_leads (id, funnel_id, stage_id, customer_id, name) VALUES ('manual_c3','fun_comercial_dist','stg_dist_1','c3','Oficina Três')`);
  const r = await vendas.syncOmieToVendas({ omie: fakeOmie({ '00': [pedido(9003, '00', 103, 800, { produto: 'Cópia de Scanner' })] }), resolveCustomer });
  assert.equal(r.linked, 1);
  assert.equal(r.created, 0);
  const l = (await db.query(`SELECT * FROM crm_leads WHERE id = 'manual_c3'`)).rows[0];
  assert.equal(Number(l.omie_order_code), 9003);
  assert.equal(l.stage_id, 'stg_dist_2');
  assert.equal(l.desired_product, 'Scanner');
});

test('Kommo: só vira card quem a IA diz que quer comprar; campanha sem resposta fica de fora', async () => {
  await db.query(`INSERT INTO crm_kommo_analyzed_talks (talk_id, customer_id, analysis) VALUES
    (1, NULL, '{"conversation_category":"lead_comercial","cliente_quer_comprar":true,"contactName":"João Oficina","contactPhone":"61911110000","products_negotiated":["Elevador"]}'),
    (2, NULL, '{"conversation_category":"lead_comercial","contactName":"Maria","open_quote_value":3500,"open_quote_products":"Scanner","client_profile":"Cliente direto, pediu cotação"}'),
    (3, NULL, '{"conversation_category":"fornecedor","cliente_quer_comprar":true,"contactName":"Fornecedor X"}'),
    (4, NULL, '{"conversation_category":"lead_comercial","contactName":"Já comprou","converted":true,"cliente_quer_comprar":true}'),
    (5, NULL, '{"conversation_category":"lead_comercial","cliente_quer_comprar":false,"contactName":"Só recebeu campanha","products_negotiated":["Elevador"]}'),
    (6, NULL, '{"conversation_category":"lead_comercial","contactName":"Passivo antigo","deal_stage_nuance":"cotacao_quente_aguardando_cliente","client_profile":"Cliente passivo, recebeu disparos de marketing (Black Friday) sem interação."}'),
    (7, NULL, '{"conversation_category":"lead_comercial","contactName":"Antigo sem sinal","products_negotiated":["Scanner"]}'),
    (8, NULL, '{"conversation_category":"lead_comercial","contactName":"Valor em texto","open_quote_value":"R$ 3.500"}')`);
  const r = await vendas.syncKommoToVendas();
  assert.equal(r.created, 2);
  const rows = (await db.query(`SELECT * FROM crm_leads WHERE source = 'kommo' ORDER BY kommo_talk_id`)).rows;
  assert.deepEqual(rows.map((l) => Number(l.kommo_talk_id)), [1, 2]);
  assert.equal(rows[0].name, 'João Oficina');
  assert.equal(rows[0].stage_id, 'stg_dist_1');
  assert.equal(rows[0].desired_product, 'Elevador');
  assert.equal(rows[1].stage_id, 'stg_dist_2');
  assert.equal(Number(rows[1].estimated_value), 3500);
  assert.equal((await vendas.syncKommoToVendas()).created, 0, 'não duplica');
});

test('card parado: 7 dias sem movimento gera 1ª tentativa; sem resposta → 2ª em 7 dias; de novo → Perdido e reavaliar em 90', async () => {
  const now = new Date();
  const old = new Date(now.getTime() - 10 * 86400000).toISOString();
  await db.query(`INSERT INTO crm_leads (id, funnel_id, stage_id, customer_id, name, desired_product, created_at, updated_at)
                  VALUES ('parado1','fun_comercial_dist','stg_dist_1','c1','Oficina Parada','Elevador',$1,$1),
                         ('recente1','fun_comercial_dist','stg_dist_1','c2','Oficina Recente',NULL,NOW(),NOW())`, [old]);
  const r = await vendas.processStalledVendasCards({ now });
  const t1 = (await db.query(`SELECT * FROM crm_tasks WHERE dedup_key LIKE 'vendas_t1:parado1:%'`)).rows[0];
  assert.ok(t1, '1ª tentativa criada');
  assert.match(t1.title, /parado há 10 dias/);
  assert.equal((await db.query(`SELECT COUNT(*)::int n FROM crm_tasks WHERE dedup_key LIKE 'vendas_%:recente1:%'`)).rows[0].n, 0, 'card recente não ganha tarefa');
  assert.ok(r.firstTries >= 1);
  assert.equal((await vendas.processStalledVendasCards({ now })).firstTries, 0, 'com tarefa aberta não duplica');

  await db.query(`UPDATE crm_tasks SET status = 'concluida', completed_at = NOW() WHERE id = $1`, [t1.id]);
  assert.equal((await vendas.advanceVendasAfterTask(t1, 'sem_resposta')).action, 'segunda_tentativa');
  const t2 = (await db.query(`SELECT * FROM crm_tasks WHERE dedup_key LIKE 'vendas_t2:parado1:%'`)).rows[0];
  assert.equal(String(t2.due_date instanceof Date ? t2.due_date.toISOString() : t2.due_date).slice(0, 10), new Date(now.getTime() + 7 * 86400000).toISOString().slice(0, 10));

  await db.query(`UPDATE crm_tasks SET status = 'concluida', completed_at = NOW() WHERE id = $1`, [t2.id]);
  assert.equal((await vendas.advanceVendasAfterTask(t2, 'Sem resposta')).action, 'perdido_reavaliar_90d');
  const lead = (await db.query(`SELECT * FROM crm_leads WHERE id = 'parado1'`)).rows[0];
  assert.equal(lead.stage_id, 'stg_dist_5');
  assert.match(lead.lost_reason, /2 tentativas/);
  assert.ok((await db.query(`SELECT 1 FROM crm_tasks WHERE dedup_key LIKE 'vendas_reavaliar:parado1:%'`)).rows[0], 'reavaliar em 90 dias');
});

test('card parado: "sem interesse" encerra como Perdido; "respondeu" mantém o card e recomeça o prazo', async () => {
  const old = new Date(Date.now() - 9 * 86400000).toISOString();
  await db.query(`INSERT INTO crm_leads (id, funnel_id, stage_id, customer_id, name, created_at, updated_at)
                  VALUES ('p_int','fun_comercial_dist','stg_dist_2','c2','Sem Interesse',$1,$1),
                         ('p_resp','fun_comercial_dist','stg_dist_2','c3','Respondeu',$1,$1)`, [old]);
  await vendas.processStalledVendasCards();
  const tInt = (await db.query(`SELECT * FROM crm_tasks WHERE dedup_key LIKE 'vendas_t1:p_int:%'`)).rows[0];
  const tResp = (await db.query(`SELECT * FROM crm_tasks WHERE dedup_key LIKE 'vendas_t1:p_resp:%'`)).rows[0];
  assert.equal((await vendas.advanceVendasAfterTask(tInt, 'sem_interesse')).action, 'perdido');
  assert.equal((await db.query(`SELECT lost_reason FROM crm_leads WHERE id = 'p_int'`)).rows[0].lost_reason, 'Cliente sem interesse');
  await db.query(`UPDATE crm_tasks SET status = 'concluida', completed_at = NOW() WHERE id = $1`, [tResp.id]);
  assert.equal((await vendas.advanceVendasAfterTask(tResp, 'Cliente respondeu: vai decidir semana que vem')).action, 'retomado');
  const l = (await db.query(`SELECT * FROM crm_leads WHERE id = 'p_resp'`)).rows[0];
  assert.equal(l.stage_id, 'stg_dist_2');
  assert.match(l.notes, /vai decidir/);
  assert.equal((await vendas.processStalledVendasCards()).firstTries, 0, 'prazo recomeçou');
});
