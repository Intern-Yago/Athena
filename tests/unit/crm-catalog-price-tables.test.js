/**
 * Tabelas de preço por marca do Catálogo do CRM (backend/crm/catalogPriceTables.js).
 * Valores FICTÍCIOS: as tabelas reais ficam só no banco (o repositório é público).
 * Não usa banco de verdade.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/server.js', import.meta.url));
const { buildPriceTables, loadPriceTables, clearPriceTablesCache } = require('./crm/catalogPriceTables');

const EAATA = 'brand_1790019814846';
const col = (avista, cartao12, boleto) => ({ avista, cartao12, boleto });
const RAW = {
  eaata_out26: {
    colunas: { sp: 'SP (CPF ou CNPJ)', fora_sp_cnpj_ie: 'Fora SP - CNPJ com IE', fora_sp_mei_cpf: 'Fora SP - MEI sem IE e CPF' },
    itens: [
      { nome: 'SCANNER X', sp: col(110, 120, null), fora_sp_cnpj_ie: col(100, 115, { entrada: 30, qtd: 2, parcela: 40 }), fora_sp_mei_cpf: col(130, 140, null) },
      { nome: 'SCANNER X - HD', sp: col(210, 220, null), fora_sp_cnpj_ie: col(200, 215, { entrada: 60, qtd: 4, parcela: 40 }), fora_sp_mei_cpf: col(230, 240, null) },
    ],
  },
  eaata_mapa: { produtos: { prod_a: 'SCANNER X' }, opcoes: { 'SCN-HD': 'SCANNER X - HD' } },
  eaata_ev: [{ code: 'EV01', price: 50, card_total: 60, original_price: 70 }],
  mahovi: {
    colunas: { revenda: ['Revenda até 3x', 'Revenda até 6x', 'PMA até 5x', 'PMA até 12x'], representacao: ['Representação à vista ou até 5x', 'Representação até 10x'] },
    itens: { 'MAH-0001': { revenda: [10, 11, 12, 13], representacao: [14, 15] }, 'MAH-3D9': { revenda: [1, 2, 3, 4] } },
  },
};
const { priceTablesFor } = buildPriceTables(RAW);
const val = (tab, rotulo) => tab.valores.find((v) => v.rotulo === rotulo);

test('Mahovi: revenda (4 colunas) e representação (2 colunas) pelo código do SKU', () => {
  const r = priceTablesFor({ id: 'x', brand_name: 'Mahovi', sku: 'MAH-0001' });
  const [rev, rep] = r.tabelas;
  assert.deepEqual(rev.valores.map((v) => [v.rotulo, v.valor]), [['até 3x', 10], ['até 6x', 11], ['PMA até 5x', 12], ['PMA até 12x', 13]]);
  assert.deepEqual(rep.valores.map((v) => [v.rotulo, v.valor]), [['à vista ou até 5x', 14], ['até 10x', 15]]);
});

test('Mahovi: SKU composto e SKU sem hífen; código diferente não é adivinhado', () => {
  assert.equal(priceTablesFor({ id: 'x', brand_name: 'Mahovi', sku: 'MAH-0001 + KIT' }).ref, 'MAH-0001');
  assert.equal(priceTablesFor({ id: 'x', brand_name: 'Mahovi', sku: 'MAH3D9' }).ref, 'MAH-3D9');
  const r = priceTablesFor({ id: 'x', brand_name: 'Mahovi', sku: 'WAL-0001' });
  assert.equal(r.fonte, 'catalogo');
  assert.match(r.aviso, /não encontrado/);
});

test('EAATA: produto ligado à linha mostra SP, fora SP com IE e MEI/CPF, com boleto', () => {
  const r = priceTablesFor({ id: 'prod_a', brand_id: EAATA, sku: 'qualquer' });
  assert.deepEqual(r.tabelas.map((t) => t.curto), ['SP', 'Fora SP c/ IE', 'Fora SP MEI/CPF']);
  assert.deepEqual(val(r.tabelas[1], 'Boleto').boleto, { entrada: 30, parcelas: 2, parcela: 40 });
});

test('EAATA: opções do produto usam a linha de cada opção; opção sem linha some', () => {
  const r = priceTablesFor({ id: 'sem-mapa', brand_id: EAATA, sku: 'SCN', variants: JSON.stringify([{ sku: 'SCN-HD', name: 'HD' }, { sku: 'NADA', name: 'x' }]) });
  assert.equal(r.opcoes.length, 1);
  assert.equal(val(r.opcoes[0].tabelas[1], 'À vista').valor, 200);
});

test('EAATA linha EV pelo SKU', () => {
  const r = priceTablesFor({ id: 'sem-mapa', brand_id: EAATA, sku: 'ev01' });
  assert.equal(val(r.tabelas[0], 'Cartão 12x').valor, 60);
  assert.equal(val(r.tabelas[1], 'À vista').valor, 70);
});

test('Outras marcas, e marcas sem tabela carregada, ficam com o preço do catálogo', () => {
  assert.deepEqual(priceTablesFor({ id: 'y', brand_name: 'Sigma Tools', sku: '1' }), { fonte: 'catalogo' });
  const vazio = buildPriceTables({});
  assert.deepEqual(vazio.priceTablesFor({ id: 'x', brand_name: 'Mahovi', sku: 'MAH-0001' }), { fonte: 'catalogo' });
  assert.deepEqual(vazio.priceTablesFor({ id: 'prod_a', brand_id: EAATA }), { fonte: 'catalogo' });
});

test('loadPriceTables lê do banco, guarda em cache e aguenta a tabela não existir', async () => {
  clearPriceTablesCache();
  let calls = 0;
  const db = { query: async () => { calls++; return { rows: [{ chave: 'mahovi', dados: JSON.stringify(RAW.mahovi) }] }; } };
  const t = await loadPriceTables(db);
  assert.equal(t.priceTablesFor({ id: 'x', brand_name: 'Mahovi', sku: 'MAH-0001' }).ref, 'MAH-0001');
  await loadPriceTables(db);
  assert.equal(calls, 1);

  clearPriceTablesCache();
  const quebrado = { query: async () => { throw new Error('relation "crm_price_tables" does not exist'); } };
  const t2 = await loadPriceTables(quebrado);
  assert.deepEqual(t2.priceTablesFor({ id: 'x', brand_name: 'Mahovi', sku: 'MAH-0001' }), { fonte: 'catalogo' });
  clearPriceTablesCache();
});
