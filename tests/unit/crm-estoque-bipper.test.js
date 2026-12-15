/**
 * Estoque próprio do CRM: itens com código de barras, movimentos (entrada/saída/ajuste/contagem) com desfazer,
 * importação do bipper com simulação, e baixa automática por venda idempotente com estorno no cancelamento.
 * Banco em memória (PGlite); nada de Omie.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = '';
process.env.SUPABASE_DB_URL = '';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CRM = path.join(__dirname, '..', '..', 'backend', 'crm');
const { createTestDb } = require(path.join(CRM, 'v2', 'dev', 'testDb'));
const stock = require(path.join(CRM, 'crmStockService'));

let db;
const actor = { id: 'u1', name: 'Gestora' };
test.before(async () => {
  db = await createTestDb();
  await db.query(`INSERT INTO crm_customers (id, name, cnpj) VALUES ('c1', 'Oficina Teste', '11222333000181')`);
});
test.after(async () => { await db.end(); });

const qty = async (id) => (await stock.getItem(id, {}, db)).quantity;

async function order(id, status, items, createdAt = null) {
  await db.query(
    `INSERT INTO crm_orders (id, customer_id, origin, supplier, external_id, dedup_key, order_date, status, net_amount, created_at)
     VALUES ($1,'c1','distribuicao','Athena',$1,$2,'2026-12-15',$3,100, COALESCE($4::timestamptz, NOW()))`,
    [id, `omie:${id}`, status, createdAt]
  );
  for (const [i, it] of items.entries()) {
    await db.query(
      `INSERT INTO crm_order_items (id, order_id, product_name, sku, quantity, unit_price, total_price) VALUES ($1,$2,$3,$4,$5,10,10)`,
      [`${id}_i${i}`, id, it.name || 'Produto', it.sku, it.qty ?? 1]
    );
  }
}

test('cria item com código de barras e encontra pelo código, SKU ou código Omie', async () => {
  const it = await stock.createItem({ name: 'Bandeja magnética', sku: '0699990201', omie_code: '0699990201', quantity: 13, barcodes: ['7908276622168 '] }, actor, db);
  assert.equal(it.quantity, 13);
  assert.deepEqual(it.barcodes, ['7908276622168']);
  assert.equal((await stock.findByCode(' 7908276622168', db)).id, it.id);
  assert.equal((await stock.findByCode('0699990201', db)).id, it.id);
  assert.equal(await stock.findByCode('000', db), null);
  const hist = (await stock.getItem(it.id, {}, db)).movements;
  assert.equal(hist.length, 1);
  assert.equal(hist[0].kind, 'ajuste');
  assert.equal(hist[0].actor_name, 'Gestora');
  await assert.rejects(stock.createItem({ name: 'Outro', sku: '0699990201' }, actor, db), /já está no estoque/);
  await assert.rejects(stock.createItem({ name: 'Outro', barcodes: ['7908276622168'] }, actor, db), /já está ligado/);
});

test('entrada, saída, contagem e desfazer mantêm saldo e histórico', async () => {
  const it = await stock.createItem({ name: 'Catraca 72 dentes', sku: 'CAT72', quantity: 3 }, actor, db);
  const e = await stock.applyMovement({ itemId: it.id, kind: 'entrada', quantity: 5, barcode: '123' }, actor, db);
  assert.equal(e.balance_after, 8);
  await stock.applyMovement({ itemId: it.id, kind: 'saida', quantity: 2 }, actor, db);
  assert.equal(await qty(it.id), 6);
  const c = await stock.applyMovement({ itemId: it.id, kind: 'contagem', quantity: 4 }, actor, db);
  assert.equal(c.quantity, -2);
  assert.equal(await qty(it.id), 4);
  await stock.undoMovement(e.id, actor, db);
  assert.equal(await qty(it.id), -1);
  await assert.rejects(stock.undoMovement(e.id, actor, db), /já foi desfeito/);
  await assert.rejects(stock.applyMovement({ itemId: it.id, kind: 'saida', quantity: 0 }, actor, db), /maior que zero/);
  await assert.rejects(stock.applyMovement({ itemId: it.id, kind: 'venda', quantity: 1 }, actor, db), /inválido/);
  const kinds = (await stock.getItem(it.id, {}, db)).movements.map((m) => m.kind);
  assert.deepEqual(kinds.sort(), ['ajuste', 'contagem', 'desfazer', 'entrada', 'saida']);
});

test('ligar código desconhecido a um produto e alerta de estoque baixo', async () => {
  const it = await stock.createItem({ name: 'Alicate universal', sku: 'ALI8', quantity: 2, min_quantity: 3 }, actor, db);
  await stock.linkBarcode(it.id, '7908276670244', actor, db);
  assert.equal((await stock.findByCode('7908276670244', db)).id, it.id);
  const other = await stock.createItem({ name: 'Outro', sku: 'OUT1' }, actor, db);
  await assert.rejects(stock.linkBarcode(other.id, '7908276670244', actor, db), /já está ligado/);
  const low = await stock.listItems({ lowOnly: true }, db);
  assert.ok(low.items.some((x) => x.id === it.id && x.low_stock));
  assert.ok(low.totals.low >= 1);
});

test('baixa por venda: uma vez por item de pedido, só pedidos novos, e estorno no cancelamento', async () => {
  const it = await stock.createItem({ name: 'Mini snow duplo', sku: 'SGT-9948', omie_code: '0699994800', quantity: 10 }, actor, db);
  await order('antigo', 'valido', [{ sku: '0699994800', qty: 5 }], '2020-01-01T00:00:00Z'); // antes da contagem: ignora
  await order('p1', 'valido', [{ sku: '0699994800', qty: 2 }, { sku: 'NAO-EXISTE', qty: 1 }]);
  await order('p2', 'valido', [{ sku: 'sgt-9948', qty: 1 }]);
  await order('p3', 'cancelado', [{ sku: '0699994800', qty: 4 }]);

  const r1 = await stock.applySalesToStock(db);
  assert.deepEqual(r1, { deducted: 2, reversed: 0 });
  assert.equal(await qty(it.id), 7);
  const r2 = await stock.applySalesToStock(db);
  assert.deepEqual(r2, { deducted: 0, reversed: 0 });
  assert.equal(await qty(it.id), 7);
  const unmatched = await stock.unmatchedSales({}, db);
  assert.ok(unmatched.some((u) => u.sku === 'NAO-EXISTE'));

  await db.query(`UPDATE crm_orders SET status = 'cancelado' WHERE id = 'p1'`);
  assert.deepEqual(await stock.applySalesToStock(db), { deducted: 0, reversed: 1 });
  assert.equal(await qty(it.id), 9);
  assert.deepEqual(await stock.applySalesToStock(db), { deducted: 0, reversed: 0 });

  const venda = (await stock.getItem(it.id, {}, db)).movements.find((m) => m.kind === 'venda');
  await assert.rejects(stock.undoMovement(venda.id, actor, db), /seguem o pedido/);
});

test('importação do bipper: simula sem gravar, classifica e aplica só os novos', async () => {
  const bipper = {
    a: { id: 'a', sku: 'TKT02', name: 'Thinktool lite', codes: ['860004343141'], count: 2 },
    b: { id: 'b', sku: 'XYZ', name: 'Bandeja repetida', codes: ['7908276622168'], count: 1 }, // código já no estoque
    c: { id: 'c', sku: 'SEMCOD', name: 'Item sem código', codes: [], count: 4 },
    d: { id: 'd', sku: 'D1', name: 'Dup 1', codes: ['555'], count: 1 },
    e: { id: 'e', sku: 'E1', name: 'Dup 2', codes: ['555'], count: 1 },
    f: { id: 'f', sku: 'F1', name: 'Conflito Omie', codes: ['999'], count: 1 },
  };
  const omie = [
    { codigo: 'TKT02', ean: '', descricao: 'Thinktool Lite' },
    { codigo: 'OM-999', ean: '999', descricao: 'Por EAN' },
    { codigo: 'F1', ean: '', descricao: 'Por SKU' },
  ];
  const before = (await stock.listItems({}, db)).totals.items;
  const sim = await stock.importBipper(bipper, { omieProducts: omie }, actor, db);
  assert.equal(sim.applied, false);
  assert.equal((await stock.listItems({}, db)).totals.items, before);
  const by = Object.fromEntries(sim.rows.map((r) => [r.bipper_id, r]));
  assert.equal(by.a.status, 'novo');
  assert.equal(by.a.omie_code, 'TKT02');
  assert.equal(by.b.status, 'ja_no_estoque');
  assert.equal(by.c.status, 'novo');
  assert.ok(by.c.issues.includes('sem código de barras'));
  assert.equal(by.d.status, 'ambiguo');
  assert.equal(by.e.status, 'ambiguo');
  assert.equal(by.f.status, 'ambiguo');
  assert.equal(sim.summary.novo, 2);
  assert.equal(sim.summary.unidades_novas, 6);

  const ap = await stock.importBipper(bipper, { apply: true, omieProducts: omie }, actor, db);
  assert.equal(ap.created, 2);
  const tk = await stock.findByCode('860004343141', db);
  assert.equal(tk.quantity, 2);
  assert.equal(tk.source, 'bipper');
  const again = await stock.importBipper(bipper, { omieProducts: omie }, actor, db);
  assert.equal(again.rows.find((r) => r.bipper_id === 'a').status, 'ja_importado');
  assert.equal(again.summary.novo || 0, 0);
});
