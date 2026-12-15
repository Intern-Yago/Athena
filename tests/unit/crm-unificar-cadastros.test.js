/**
 * Unificar cadastros de clientes: achar repetidos, juntar sem perder nada e desfazer.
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
let svc;

const addCustomer = (id, f = {}) => db.query(
  'INSERT INTO crm_customers (id, name, cnpj, phone, city, notes) VALUES ($1,$2,$3,$4,$5,$6)',
  [id, f.name || id, f.cnpj || null, f.phone || null, f.city || null, f.notes || null]
);
const addOrder = (id, cid, amount) => db.query(
  "INSERT INTO crm_orders (id, customer_id, origin, supplier, net_amount, order_date, status, dedup_key) VALUES ($1,$2,'distribuicao','Athena',$3,NOW(),'valido',$1)",
  [id, cid, amount]
);
const addLead = (id, cid) => db.query(
  "INSERT INTO crm_leads (id, customer_id, name, funnel_id, stage_id) VALUES ($1,$2,$3,'fun_comercial_dist','stg_novo')",
  [id, cid, id]
);
const owner = async (table, id) => (await db.query(`SELECT customer_id FROM ${table} WHERE id = $1`, [id])).rows[0]?.customer_id;

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  svc = require(path.join(CRM, 'crmCustomerMergeService'));
  await db.query("INSERT INTO crm_funnels (id, name) VALUES ('fun_comercial_dist', 'Vendas') ON CONFLICT (id) DO NOTHING");
  await db.query("INSERT INTO crm_stages (id, funnel_id, title) VALUES ('stg_novo', 'fun_comercial_dist', 'Novo') ON CONFLICT (id) DO NOTHING");
});
test.after(async () => { await db.end(); });

test('CNPJ: valida dígitos e reconhece o erro de digitação do caso Pimentel', () => {
  const { isValidCnpj } = svc._internal;
  assert.equal(isValidCnpj('09.249.809/0001-26'), true);
  assert.equal(isValidCnpj('09249901000126'), false);
  assert.equal(isValidCnpj('11111111111111'), false);
});

test('acha repetidos por CNPJ digitado errado, telefone e nome; sugere manter o de CNPJ válido', () => {
  const groups = svc._internal.groupDuplicates([
    { id: 'a', name: 'AUTO MECANICA PIMENTEL LTDA', cnpj: '09249809000126', orders: 1 },
    { id: 'b', name: 'Auto Mec Pimentel Ltda ME', cnpj: '09249901000126', orders: 1 },
    { id: 'c', name: 'Cliente Piska 😁', phone: '(62) 99689-7980' },
    { id: 'd', name: 'Piska', phone: '+55 62 9689-7980' },
    { id: 'e', name: 'Oficina Sem Par', phone: '61 98888-0000' },
    { id: 'f', name: 'Alexandre', phone: '+5511981081317' },
    { id: 'g', name: 'Alexandre', phone: '+556193467794' },
  ]);
  assert.equal(groups.some((g) => g.ids.includes('f')), false, 'só o primeiro nome igual, telefones diferentes: não junta');
  const pim = groups.find((g) => g.ids.includes('a'));
  assert.deepEqual(pim.ids.sort(), ['a', 'b']);
  assert.equal(pim.suggested_keep, 'a');
  assert.ok(pim.reasons.includes('CNPJ digitado errado') || pim.reasons.includes('mesmo nome'));
  const tel = groups.find((g) => g.ids.includes('c'));
  assert.deepEqual(tel.ids.sort(), ['c', 'd']);
  assert.ok(tel.reasons.includes('mesmo telefone'));
  assert.equal(groups.some((g) => g.ids.includes('e')), false);
});

test('unifica 3 cadastros: move pedidos e cards, junta dados, apaga os repetidos e permite desfazer', async () => {
  await addCustomer('k', { name: 'AUTO MECANICA PIMENTEL LTDA', cnpj: '09249809000126', city: 'Brasília' });
  await addCustomer('d1', { name: 'Auto Mec Pimentel Ltda ME', cnpj: '09249901000126', notes: 'cliente antigo' });
  await addCustomer('d2', { name: 'Cliente Piska Pimentel', phone: '(62) 99689-7980' });
  await addOrder('o_k', 'k', 2294);
  await addOrder('o_d1', 'd1', 14720);
  await addLead('l_d2a', 'd2');
  await addLead('l_d2b', 'd2');

  const prev = await svc.previewMerge(['k', 'd1', 'd2']);
  assert.equal(prev.suggested_keep, 'k');
  assert.equal(prev.customers.find((c) => c.id === 'd1').refs.crm_orders, 1);
  assert.equal(prev.customers.find((c) => c.id === 'd2').refs.crm_leads, 2);

  const r = await svc.mergeCustomers(
    { keepId: 'k', mergeIds: ['d1', 'd2'], fields: { name: 'd1' } },
    { name: 'Yago', email: 'yago@teste', role: 'admin' }
  );
  assert.equal(r.moved.crm_orders, 1);
  assert.equal(r.moved.crm_leads, 2);
  assert.equal(await owner('crm_orders', 'o_d1'), 'k');
  assert.equal(await owner('crm_leads', 'l_d2b'), 'k');
  const kept = (await db.query("SELECT * FROM crm_customers WHERE id = 'k'")).rows[0];
  assert.equal(kept.name, 'Auto Mec Pimentel Ltda ME'); // escolhido campo a campo
  assert.equal(kept.cnpj, '09249809000126'); // o mantido já tinha CNPJ, continua o dele
  assert.equal(kept.phone, '(62) 99689-7980'); // vazio no mantido, veio do repetido
  assert.match(kept.notes, /cliente antigo/);
  assert.match(kept.notes, /Cadastro unificado/);
  assert.equal((await db.query("SELECT COUNT(*)::int n FROM crm_customers WHERE id IN ('d1','d2')")).rows[0].n, 0);

  const hist = await svc.listMerges();
  assert.equal(hist[0].id, r.merge_id);
  assert.deepEqual(hist[0].merged.map((m) => m.id).sort(), ['d1', 'd2']);
  const audit = (await db.query("SELECT * FROM crm_audit_logs WHERE action = 'customer_merge'")).rows;
  assert.equal(audit.length, 1);

  // Desfazer: cada coisa volta para o dono original e o mantido volta a ser como era
  const u = await svc.undoMerge(r.merge_id, { name: 'Yago' });
  assert.equal(u.returned, 3);
  assert.equal(await owner('crm_orders', 'o_d1'), 'd1');
  assert.equal(await owner('crm_orders', 'o_k'), 'k');
  assert.equal(await owner('crm_leads', 'l_d2a'), 'd2');
  const back = (await db.query("SELECT id, name, phone FROM crm_customers WHERE id IN ('k','d1','d2') ORDER BY id")).rows;
  assert.deepEqual(back.map((c) => c.id), ['d1', 'd2', 'k']);
  assert.equal(back.find((c) => c.id === 'k').name, 'AUTO MECANICA PIMENTEL LTDA');
  assert.equal(back.find((c) => c.id === 'k').phone, null);
  await assert.rejects(() => svc.undoMerge(r.merge_id), /já foi desfeita/);
});

test('recusa unificar sem cadastro para juntar ou com cadastro que não existe', async () => {
  await assert.rejects(() => svc.mergeCustomers({ keepId: 'k', mergeIds: [] }), /pelo menos um/);
  await assert.rejects(() => svc.mergeCustomers({ keepId: 'k', mergeIds: ['nao_existe'] }), /não existe/);
  await assert.rejects(() => svc.previewMerge(['k']), /pelo menos dois/);
});
