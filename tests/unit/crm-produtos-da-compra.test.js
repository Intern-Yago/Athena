/**
 * Produtos da compra (29/12/2026): compras da planilha de pós-venda chegavam sem itens, então tarefas,
 * funis e o {{produto}} das mensagens ficavam vazios. O backfill busca os itens no Omie pelo número do
 * pedido e só grava quando o cliente confere (código do cliente no Omie ou CPF/CNPJ), NUNCA pelo valor.
 * Omie simulado; banco PGlite.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = '';
process.env.SUPABASE_DB_URL = '';
process.env.OMIE_APP_KEY = 'teste';
process.env.OMIE_APP_SECRET = 'teste';
delete process.env.CRM2_ENABLED;

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CRM = path.join(__dirname, '..', '..', 'backend', 'crm');
const { createTestDb } = require(path.join(CRM, 'v2', 'dev', 'testDb'));
let db;
let sync;
let ops;
let svc;

const pedidoOmie = (numero, cliente, valor, det) => ({
  pedido_venda_produto: {
    cabecalho: { codigo_pedido: 9000 + Number(numero), numero_pedido: numero, codigo_cliente: cliente },
    total_pedido: { valor_total_pedido: valor },
    det: det.map(([codigo, descricao, qtd, total]) => ({ produto: { codigo, descricao, quantidade: qtd, valor_unitario: total / qtd, valor_total: total } })),
  },
});

const OMIE = {
  '183': pedidoOmie('183', 777, 2294, [['0699940001', 'JOGO DE FERRAMENTAS CR-V MASTER 178 PECAS - 0699940001', 1, 1034], ['SKX-028', 'Testador de Bateria SKX-028', 1, 1260]]),
  '200': pedidoOmie('200', 555, 1500, [['X1', 'Outro produto', 1, 1500]]), // MESMO valor, outro cliente: não grava
  '210': pedidoOmie('210', 888, 500, [['L1', 'LANTERNA DE INSPECAO 3 ¿¿¿ - 0703852500', 2, 500]]), // valor difere, mesmo cliente
};

function fakeOmie(calls) {
  return async (endpoint, call, param) => {
    calls.push({ call, param });
    if (call === 'ConsultarPedido') return OMIE[param.numero_pedido] || { pedido_venda_produto: [] };
    if (call === 'ConsultarCliente') return { 777: { cnpj_cpf: '11.222.333/0001-44' }, 555: { cnpj_cpf: '99.888.777/0001-66' } }[param.codigo_cliente_omie] || {};
    return { pedido_venda_produto: [], total_de_paginas: 0 };
  };
}

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  sync = require(path.join(CRM, 'crmOmieSyncService'));
  ops = require(path.join(CRM, 'crmOperationsService'));
  svc = require(path.join(CRM, 'crmService'));
  await db.query('ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS omie_client_id BIGINT');
  await db.query(`INSERT INTO crm_customers (id, name, cnpj, omie_client_id) VALUES
    ('c1', 'Oficina Um', '11222333000144', NULL), ('c2', 'Oficina Dois', '22333444000155', 888), ('c3', 'Oficina Três', '33444555000166', NULL)`);
  await db.query(`INSERT INTO crm_import_batches (id, source_file) VALUES ('b1', 'planilha.xlsx')`);
  await db.query(`INSERT INTO crm_orders (id, customer_id, origin, supplier, external_id, dedup_key, order_date, status, gross_amount, net_amount, import_batch_id) VALUES
    ('o183', 'c1', 'distribuicao', 'Athena', '183', 'p:183', '2026-11-26', 'valido', 2294, 2294, 'b1'),
    ('o200', 'c3', 'distribuicao', 'Athena', '200', 'p:200', '2026-11-27', 'valido', 1500, 1500, 'b1'),
    ('o210', 'c2', 'distribuicao', 'Athena', '210', 'p:210', '2026-11-28', 'valido', 450, 450, 'b1'),
    ('orep', 'c1', 'representacao', 'EAATA', NULL, 'p:rep', '2026-11-20', 'valido', 10430, 10430, 'b1')`);
});
test.after(async () => { await db.end(); });

test('backfill grava os itens só quando o cliente confere (código Omie ou CNPJ), nunca pelo valor, e limpa o nome', async () => {
  const calls = [];
  const r = await sync.backfillOrderItemsFromOmie({ limit: 10, omie: fakeOmie(calls) });
  assert.equal(r.checked, 3, 'representação não passa pelo Omie');
  assert.equal(r.filled, 2);
  assert.equal(r.mismatch, 1);

  const items = async (id) => (await db.query('SELECT product_name, sku, quantity FROM crm_order_items WHERE order_id = $1 ORDER BY total_price DESC', [id])).rows;
  assert.deepEqual((await items('o183')).map((i) => i.sku), ['SKX-028', '0699940001']); // mesmo CNPJ no Omie
  assert.equal((await items('o210'))[0].product_name, 'LANTERNA DE INSPECAO 3 - 0703852500'); // mesmo código de cliente no Omie, valor diferente; "¿¿¿" limpo
  assert.equal((await items('o200')).length, 0, 'mesmo valor não basta: pedido de outro cliente não é gravado');

  const st = (await db.query(`SELECT id, items_lookup_status FROM crm_orders WHERE id IN ('o183','o200') ORDER BY id`)).rows;
  assert.deepEqual(st.map((x) => x.items_lookup_status), ['ok', 'nao_confere']);

  // Segunda rodada não consulta de novo o que já foi resolvido ou recusado
  const calls2 = [];
  const r2 = await sync.backfillOrderItemsFromOmie({ limit: 10, omie: fakeOmie(calls2) });
  assert.equal(r2.checked, 0);
  assert.equal(calls2.length, 0);
});

test('tarefa e card do funil trazem os produtos; {{produto}} usa o item principal sem código', async () => {
  await db.query(`INSERT INTO crm_tasks (id, customer_id, order_id, task_type, title, due_date, status)
                  VALUES ('t1', 'c1', 'o183', 'regua_24h', 'Boas-vindas', '2026-12-29', 'pendente')`);
  const tasks = await ops.listTasks({ limit: 10 });
  const t = tasks.find((x) => x.id === 't1');
  assert.equal(t.products_order_id, 'o183');
  assert.equal(t.products_from_task_order, true);
  assert.equal(t.order_items.length, 2);
  assert.equal(t.order_items[0].name, 'Testador de Bateria SKX-028');

  assert.equal(ops.productPhrase(t.order_items), 'Testador de Bateria SKX-028 (e mais 1 item)');
  assert.equal(ops.friendlyProductName('JOGO DE FERRAMENTAS CR-V MASTER 178 PECAS - 0699940001'), 'Jogo de ferramentas CR-V master 178 pecas');

  await db.query("INSERT INTO crm_funnels (id, name) VALUES ('fun_t', 'Teste') ON CONFLICT (id) DO NOTHING");
  await db.query("INSERT INTO crm_stages (id, funnel_id, title) VALUES ('st1', 'fun_t', 'Novo') ON CONFLICT (id) DO NOTHING");
  await db.query(`INSERT INTO crm_leads (id, funnel_id, stage_id, customer_id, name, phone) VALUES ('l1', 'fun_t', 'st1', 'c1', 'Oficina Um', '61999999999')`);
  const leads = await svc.listLeads({ funnelId: 'fun_t' });
  assert.equal(leads[0].purchased_from_card_order, false, 'sem compra ligada: mostra a última compra do cliente');
  assert.equal(leads[0].purchased_items.length, 2);
});

test('representação: produto informado à mão entra na compra', async () => {
  const r = await ops.addManualOrderItem('orep', { product_name: 'Scanner EAATA 90', quantity: 1, total_price: '10430' });
  assert.equal(r.items.length, 1);
  assert.equal(Number(r.items[0].total_price), 10430);
  await assert.rejects(() => ops.addManualOrderItem('orep', { product_name: '  ' }), /nome do produto/);
  const r2 = await ops.removeOrderItem('orep', r.items[0].id);
  assert.equal(r2.items.length, 0);
});
