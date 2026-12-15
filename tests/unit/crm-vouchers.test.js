/**
 * Vouchers do CRM: cupom de uso único na tabela "coupons" do site + histórico no CRM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = '';
process.env.SUPABASE_DB_URL = '';
process.env.CRM_APP_URL = 'https://interno.exemplo.test';
delete process.env.CRM2_ENABLED;

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CRM = path.join(__dirname, '..', '..', 'backend', 'crm');
const { createTestDb } = require(path.join(CRM, 'v2', 'dev', 'testDb'));
const svc = require(path.join(CRM, 'crmVoucherService'));
const { getSubscriptionPermissions } = require(path.join(CRM, 'crmAuthMiddleware'));
let db;

const gestora = { id: 'u1', name: 'Gestora', email: 'gestora@x' };
const tecnico = { id: 'u2', name: 'Técnico', email: 'tec@x' };
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  await db.query(`INSERT INTO crm_customers (id, name, phone) VALUES ('c1','Oficina Um','61999990000')`);
});
test.after(async () => { await db.end(); });

test('código curto e legível, e o código digitado de qualquer jeito é reconhecido', () => {
  for (let i = 0; i < 50; i += 1) assert.match(svc.generateVoucherCode(), /^ATH-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{2}$/);
  assert.equal(svc.normalizeVoucherCode(' ath 7kq2 m9 '), 'ATH-7KQ2-M9');
  assert.equal(svc.normalizeVoucherCode('https://interno.exemplo.test/voucher/ATH-7KQ2-M9?x=1'), 'ATH-7KQ2-M9');
  assert.equal(svc.voucherUrl('ATH-7KQ2-M9'), 'https://interno.exemplo.test/voucher/ATH-7KQ2-M9');
});

test('valida título, desconto, validade e para quem', async () => {
  await assert.rejects(svc.createVoucher({ discountValue: 10, customerName: 'X' }, gestora), /título/);
  await assert.rejects(svc.createVoucher({ title: 'A', discountValue: 0, customerName: 'X' }, gestora), /maior que zero/);
  await assert.rejects(svc.createVoucher({ title: 'A', discountValue: 120, customerName: 'X' }, gestora), /100%/);
  await assert.rejects(svc.createVoucher({ title: 'A', discountValue: 10, expiresOn: inDays(-2), customerName: 'X' }, gestora), /passado/);
  await assert.rejects(svc.createVoucher({ title: 'A', discountValue: 10 }, gestora), /para quem/);
  await assert.rejects(svc.createVoucher({ title: 'A', discountValue: 10, customerId: 'nao-existe' }, gestora), /não encontrado/);
});

test('gera voucher para cliente do CRM e grava o cupom do site com uso único', async () => {
  const v = await svc.createVoucher({
    title: 'Natal Athena', description: 'Vale na próxima compra', discountType: 'percentage', discountValue: '10',
    expiresOn: inDays(30), customerId: 'c1',
  }, gestora);
  assert.equal(v.status, 'ativo');
  assert.equal(v.customer.name, 'Oficina Um');
  assert.equal(v.customer.phone, '61999990000');
  assert.equal(v.createdBy.email, 'gestora@x');
  assert.equal(v.discountLabel, '10% de desconto');
  assert.equal(v.history[0].action, 'gerado');

  const { rows: [c] } = await db.query('SELECT * FROM coupons WHERE code = $1', [v.code]);
  assert.equal(c.discount_type, 'percentage');
  assert.equal(Number(c.discount_value), 10);
  assert.equal(c.max_usage_total, 1);
  assert.equal(c.status, 'active');
  assert.ok(c.expires_at, 'validade vai para o cupom do site');
});

test('link público não mostra dados do cliente nem dá baixa', async () => {
  const v = await svc.createVoucher({ title: 'R$ 50', discountType: 'fixed', discountValue: 50, customerName: 'João', customerPhone: '(61) 98888-0000' }, gestora);
  const pub = await svc.getPublicVoucher(v.code.toLowerCase());
  assert.equal(pub.valid, true);
  assert.match(pub.discountLabel, /R\$\s?50,00 de desconto/);
  const json = JSON.stringify(pub);
  assert.ok(!json.includes('João') && !json.includes('98888') && !json.includes('gestora'), 'nada de cliente ou equipe');
  const { rows: [c] } = await db.query('SELECT used_count FROM coupons WHERE code = $1', [v.code]);
  assert.equal(c.used_count, 0);
});

test('marcar como usado dá baixa no cupom do site, guarda pedido e quem, e não deixa usar de novo', async () => {
  const v = await svc.createVoucher({ title: 'Uso', discountValue: 5, customerName: 'Maria' }, gestora);
  const used = await svc.redeemVoucher(v.code, { orderRef: 'PED-123' }, tecnico);
  assert.equal(used.status, 'usado');
  assert.equal(used.orderRef, 'PED-123');
  assert.equal(used.usedBy.email, 'tec@x');
  assert.ok(used.usedAt);
  assert.deepEqual(used.history.map((h) => h.action), ['gerado', 'usado']);

  const { rows: [c] } = await db.query('SELECT used_count, used_by FROM coupons WHERE code = $1', [v.code]);
  assert.equal(c.used_count, 1);
  assert.equal(c.used_by[0].orderId, 'PED-123');
  await assert.rejects(svc.redeemVoucher(v.code, {}, tecnico), /já foi usado/);
  await assert.rejects(svc.cancelVoucher(v.code, {}, gestora), /não pode ser cancelado/);
});

test('cupom gasto no checkout do site aparece como usado no CRM', async () => {
  const v = await svc.createVoucher({ title: 'Site', discountValue: 5, customerName: 'Ana' }, gestora);
  await db.query(`UPDATE coupons SET used_count = 1, used_by = '[{"orderId":"ord_9","usedAt":"2026-12-10T10:00:00Z"}]'::jsonb WHERE code = $1`, [v.code]);
  const got = await svc.getVoucher(v.code);
  assert.equal(got.status, 'usado');
  assert.equal(got.usedOnSite, true);
  assert.equal(got.orderRef, 'ord_9');
  await assert.rejects(svc.redeemVoucher(v.code, {}, tecnico), /já foi usado/);
});

test('cancelar desativa o cupom do site e registra quem e quando', async () => {
  const v = await svc.createVoucher({ title: 'Cancela', discountValue: 5, customerName: 'Beto' }, gestora);
  const got = await svc.cancelVoucher(v.code, { reason: 'Gerado errado' }, gestora);
  assert.equal(got.status, 'cancelado');
  assert.equal(got.cancelledBy.email, 'gestora@x');
  assert.equal(got.cancelReason, 'Gerado errado');
  const { rows: [c] } = await db.query('SELECT status FROM coupons WHERE code = $1', [v.code]);
  assert.equal(c.status, 'inactive');
  await assert.rejects(svc.redeemVoucher(v.code, {}, tecnico), /cancelado/);
});

test('vencido não pode ser usado; lista filtra por situação e por cliente', async () => {
  const v = await svc.createVoucher({ title: 'Vence', discountValue: 5, customerId: 'c1' }, gestora);
  await db.query(`UPDATE crm_vouchers SET expires_at = NOW() - INTERVAL '1 day' WHERE code = $1`, [v.code]);
  assert.equal((await svc.getVoucher(v.code)).status, 'vencido');
  await assert.rejects(svc.redeemVoucher(v.code, {}, tecnico), /vencido/);

  const vencidos = await svc.listVouchers({ status: 'vencido' });
  assert.deepEqual(vencidos.map((x) => x.code), [v.code]);
  assert.ok((await svc.listVouchers({ status: 'usado' })).length >= 2);
  assert.ok((await svc.listVouchers({ status: 'cancelado' })).every((x) => x.status === 'cancelado'));
  const doCliente = await svc.listVouchers({ customerId: 'c1' });
  assert.equal(doCliente.length, 2);
  assert.ok(doCliente.every((x) => x.customer.id === 'c1'));
  assert.equal((await svc.listVouchers({ search: 'maria' })).length, 1);
});

test('o checkout do site aceita o voucher ativo e recusa depois de usado ou cancelado', async () => {
  const { evaluateCoupon } = require(path.join(__dirname, '..', '..', 'backend', 'utils', 'coupons.js'));
  const items = [{ id: 'p1', productId: 'p1', price: 200, quantity: 1, priceNegotiable: false }];
  const couponOf = async (code) => (await db.query('SELECT * FROM coupons WHERE code = $1', [code])).rows[0];

  const a = await svc.createVoucher({ title: 'Site A', discountType: 'fixed', discountValue: 30, customerName: 'Cliente A', expiresOn: inDays(5) }, gestora);
  const ok = evaluateCoupon(await couponOf(a.code), items);
  assert.equal(ok.valid, true, ok.error);
  assert.equal(ok.discountAmount, 30);
  await svc.redeemVoucher(a.code, { orderRef: 'B1' }, tecnico);
  assert.match(evaluateCoupon(await couponOf(a.code), items).error, /limite máximo/);

  const b = await svc.createVoucher({ title: 'Site B', discountValue: 10, customerName: 'Cliente B' }, gestora);
  await svc.cancelVoucher(b.code, {}, gestora);
  assert.match(evaluateCoupon(await couponOf(b.code), items).error, /inativo/);
});

test('modelos: salvar, listar, renomear, ajustar validade e apagar', async () => {
  await assert.rejects(svc.createTemplate({ title: 'X', discountValue: 10 }, gestora), /nome ao modelo/);
  await assert.rejects(svc.createTemplate({ name: 'X', title: 'X', discountValue: 0 }, gestora), /maior que zero/);
  await assert.rejects(svc.createTemplate({ name: 'X', title: 'X', discountValue: 10, validityDays: -3 }, gestora), /3650 dias/);

  const natal = await svc.createTemplate({
    name: 'Natal 10%', title: 'Desconto de Natal', discountType: 'percentage', discountValue: '10',
    description: 'Vale na próxima compra', validityDays: 30,
  }, gestora);
  assert.equal(natal.validityDays, 30);
  assert.equal(natal.discountLabel, '10% de desconto');
  assert.equal(natal.createdBy.email, 'gestora@x');
  const fixo = await svc.createTemplate({ name: 'Boas-vindas', title: 'Bem-vindo', discountType: 'fixed', discountValue: 50, validityDays: '' }, gestora);
  assert.equal(fixo.validityDays, null, 'vazio = sem validade');

  assert.deepEqual((await svc.listTemplates()).map((t) => t.name), ['Boas-vindas', 'Natal 10%']);

  const renamed = await svc.updateTemplate(natal.id, { name: 'Natal 2026' });
  assert.equal(renamed.name, 'Natal 2026');
  assert.equal(renamed.title, 'Desconto de Natal', 'renomear não mexe no resto');
  assert.equal(renamed.validityDays, 30);
  const semValidade = await svc.updateTemplate(natal.id, { validityDays: null, discountValue: 15 });
  assert.equal(semValidade.validityDays, null);
  assert.equal(semValidade.discountValue, 15);
  assert.equal(semValidade.name, 'Natal 2026');
  await assert.rejects(svc.updateTemplate(natal.id, { name: '  ' }), /nome ao modelo/);

  await svc.deleteTemplate(fixo.id);
  assert.deepEqual((await svc.listTemplates()).map((t) => t.name), ['Natal 2026']);
  await assert.rejects(svc.deleteTemplate(fixo.id), /não encontrado/);
  await assert.rejects(svc.updateTemplate('nao-existe', { name: 'x' }), /não encontrado/);
});

test('QR leva ao link do voucher no CRM', async () => {
  const url = await svc.qrDataUrl('ATH-7KQ2-M9');
  assert.match(url, /^data:image\/png;base64,/);
});

test('permissão padrão: admin, gestor e comercial geram; técnico e financeiro não', () => {
  for (const r of ['admin', 'staff', 'operacoes', 'comercial', 'vendedor', 'gestor']) {
    assert.equal(getSubscriptionPermissions(r).canCreateVouchers, true, r);
  }
  for (const r of ['tecnico', 'financeiro', 'administrativo']) {
    assert.equal(getSubscriptionPermissions(r).canCreateVouchers, false, r);
  }
  assert.equal(getSubscriptionPermissions('tecnico', { canCreateVouchers: true }).canCreateVouchers, true, 'ajustável por pessoa');
});
