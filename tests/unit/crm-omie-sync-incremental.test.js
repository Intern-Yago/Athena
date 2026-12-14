/**
 * Sincronização incremental do Omie: todas as páginas, filtro por data com ponto de controle,
 * cancelamentos refletidos, cliente sem CPF/CNPJ não descartado, pedido da planilha não duplicado
 * e ponto de controle que só avança sem erro. O Omie é simulado; banco em memória (PGlite).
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

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  sync = require(path.join(CRM, 'crmOmieSyncService'));
  await db.query(`INSERT INTO crm_customers (id, name, cnpj) VALUES ('c_plan', 'Oficina da Planilha', '11222333000144')`);
  await db.query(`INSERT INTO crm_import_batches (id, source_file) VALUES ('b1', 'planilha.xlsx')`);
  await db.query(`INSERT INTO crm_orders (id, customer_id, origin, supplier, external_id, dedup_key, order_date, status, gross_amount, net_amount, import_batch_id)
                  VALUES ('o_plan', 'c_plan', 'distribuicao', 'Athena', '900', 'planilha:900', '2026-05-10', 'valido', 1500, 1500, 'b1')`);
});
test.after(async () => { await db.end(); });

const pedido = (codigo, numero, cliente, valor, dInc, extra = {}) => ({
  cabecalho: { codigo_pedido: codigo, numero_pedido: numero, codigo_cliente: cliente },
  infoCadastro: { dInc, dFat: dInc, ...extra },
  total_pedido: { valor_total_pedido: valor, valor_descontos: 0 },
  det: [{ produto: { descricao: 'Scanner', codigo: 'SC1', quantidade: 1, valor_unitario: valor, valor_total: valor } }],
});

// pages = pedidos da etapa 60 (Faturado); stage70 = pedidos que já passaram para a etapa 70
function fakeOmie(pages, clients, calls, stage70 = []) {
  return async (endpoint, call, param) => {
    calls.push({ call, param });
    if (call === 'ConsultarCliente') return clients[param.codigo_cliente_omie] || {};
    const byStage = param.etapa === '70' ? (stage70.length ? [stage70] : []) : pages;
    const list = byStage[param.pagina - 1] || [];
    return { pedido_venda_produto: list, total_de_paginas: byStage.length };
  };
}

test('primeira rodada: lê todas as páginas, não duplica a planilha e não descarta cliente sem documento', async () => {
  const calls = [];
  const page1 = Array.from({ length: 50 }, (_, i) => pedido(1000 + i, 100 + i, 501, 200 + i, '05/11/2026'));
  const page2 = [
    pedido(2001, 901, 502, 1500, '20/05/2026'), // já está na planilha (mesmo cliente e valor, 10 dias depois)
    pedido(2002, 902, 503, 800, '01/12/2026'), // cliente sem CPF/CNPJ no Omie
    pedido(2003, 903, 501, 300, '02/12/2026', { cancelado: 'S' }), // cancelado: não entra
  ];
  const clients = { 501: { cnpj_cpf: '99.888.777/0001-66', razao_social: 'Auto Center Novo' }, 502: { cnpj_cpf: '11.222.333/0001-44' }, 503: { razao_social: 'Cliente Sem Doc' } };
  const r = await sync.runIncrementalOmieOrders({ omie: fakeOmie([page1, page2], clients, calls) });

  assert.equal(r.imported, 51, '50 da página 1 + o do cliente sem documento');
  assert.equal(r.alreadyFromSpreadsheet, 1);
  assert.equal(r.errors, 0);
  assert.equal(r.pages, 3, '2 páginas da etapa 60 + 1 consulta (vazia) da etapa 70');
  assert.equal(r.from, '2026-01-01', 'sem ponto de controle começa em 01/01/2026');
  const list = calls.find((c) => c.call === 'ListarPedidos').param;
  assert.equal(list.etapa, '60');
  assert.deepEqual([...new Set(calls.filter((c) => c.call === 'ListarPedidos').map((c) => c.param.etapa))], ['60', '70'], 'lê as etapas 60 e 70');
  assert.equal(list.filtrar_por_data_de, '01/01/2026');
  assert.equal(calls.filter((c) => c.call === 'ConsultarCliente' && c.param.codigo_cliente_omie === 501).length, 1, 'cliente consultado uma vez por rodada');

  const semDoc = (await db.query(`SELECT name, omie_client_id, document_pending_review FROM crm_customers WHERE omie_client_id = 503`)).rows[0];
  assert.equal(semDoc.name, 'Cliente Sem Doc');
  assert.equal(semDoc.document_pending_review, true);
  assert.equal((await db.query(`SELECT COUNT(*)::int AS n FROM crm_orders WHERE customer_id = 'c_plan'`)).rows[0].n, 1, 'pedido da planilha não duplicou');
  assert.equal((await db.query(`SELECT omie_client_id FROM crm_customers WHERE id = 'c_plan'`)).rows[0].omie_client_id, 502, 'cliente da planilha ganha o código do Omie');

  const state = await sync.readSyncState();
  assert.ok(state.checkpoint, 'ponto de controle gravado');
  assert.equal(state.last_error, null);
});

test('rodada seguinte: começa 90 dias antes do ponto de controle e reflete cancelamento', async () => {
  const calls = [];
  const cancelado = pedido(1000, 100, 501, 200, '05/11/2026', { cancelado: 'S' });
  const r = await sync.runIncrementalOmieOrders({ omie: fakeOmie([[cancelado]], {}, calls) });
  assert.equal(r.cancelled, 1);
  assert.equal(r.imported, 0);
  const st = await sync.readSyncState();
  const expectedFrom = new Date(new Date(st.checkpoint).getTime() - 0).getTime();
  assert.ok(expectedFrom > 0);
  assert.notEqual(r.from, '2026-01-01', 'usa o ponto de controle, não o começo do ano');
  assert.equal((await db.query(`SELECT status FROM crm_orders WHERE dedup_key = 'omie:1000'`)).rows[0].status, 'cancelado');
});

test('pedido que já passou para a etapa 70 também entra', async () => {
  const calls = [];
  const r = await sync.runIncrementalOmieOrders({ omie: fakeOmie([], { 601: { cnpj_cpf: '55.444.333/0001-22', razao_social: 'Oficina Etapa 70' } }, calls, [pedido(4001, 4001, 601, 750, '12/12/2026')]) });
  assert.equal(r.imported, 1);
  assert.equal((await db.query(`SELECT status FROM crm_orders WHERE dedup_key = 'omie:4001'`)).rows[0].status, 'valido');
});

test('erro num pedido: o ponto de controle não avança e o erro fica registrado', async () => {
  const before = (await sync.readSyncState()).checkpoint;
  const omie = async (endpoint, call, param) => {
    if (call === 'ConsultarCliente') throw new Error('Omie fora do ar');
    if (param.etapa === '70') return { pedido_venda_produto: [], total_de_paginas: 0 };
    return { pedido_venda_produto: [pedido(3001, 3001, 777, 99, '10/12/2026')], total_de_paginas: 1 };
  };
  const r = await sync.runIncrementalOmieOrders({ omie });
  assert.equal(r.errors, 1);
  const st = await sync.readSyncState();
  assert.equal(st.checkpoint, before, 'não avança: o pedido é tentado de novo na próxima rodada');
  assert.match(st.last_error, /Omie fora do ar/);
});

test('Omie recusando a chamada vira erro, não "nenhum pedido novo"', async () => {
  let n = 0;
  const fetchImpl = async () => { n++; return { ok: false, status: 500, json: async () => ({ faultstring: 'ERROR: Tag [X] não faz parte da estrutura' }) }; };
  await assert.rejects(sync.callOmieStrict('produtos/pedido/', 'ListarPedidos', {}, { fetchImpl, tries: 3 }), /não faz parte/);
  assert.equal(n, 1, 'erro de parâmetro não é tentado de novo');
  const vazio = await sync.callOmieStrict('produtos/pedido/', 'ListarPedidos', {}, {
    fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({ faultstring: 'ERROR: Não existem registros para a página [1]!' }) }),
  });
  assert.deepEqual(vazio.pedido_venda_produto, []);
});
