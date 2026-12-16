/**
 * Régua uma etapa por vez (pedido do Yago, 16/12/2026; caso Gestão em Soluções):
 * a etapa seguinte só nasce depois que a anterior do mesmo pedido foi fechada, vence `gap` dias depois
 * do fechamento e aparece 1 dia antes de vencer.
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
let ops;

const DAY = 86400000;
const ymd = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const daysAgo = (n) => new Date(Date.now() - n * DAY);

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  ops = require(path.join(CRM, 'crmOperationsService'));
  await db.query("INSERT INTO crm_customers (id, name) VALUES ('c_ges', 'Gestao em Solucoes')");
  await db.query(
    `INSERT INTO crm_orders (id, customer_id, origin, net_amount, order_date, status, dedup_key)
     VALUES ('o_ges', 'c_ges', 'distribuicao', 361.24, $1, 'valido', 'o_ges')`,
    [ymd(daysAgo(5))]
  );
});
test.after(async () => { await db.end(); setTimeout(() => process.exit(0), 50).unref(); });

const regua = async () => (await db.query(
  "SELECT task_type, status, due_date FROM crm_tasks WHERE order_id = 'o_ges' AND task_type LIKE 'regua_%' ORDER BY due_date"
)).rows;

test('só a 24h nasce; a de 3 dias espera a 24h ser concluída', async () => {
  await ops.generateReguaTasks();
  const t = await regua();
  assert.deepEqual(t.map((x) => x.task_type), ['regua_24h']);
});

test('24h concluída hoje: 3 dias vence daqui 3 dias e ainda não aparece', async () => {
  await db.query("UPDATE crm_tasks SET status = 'concluida', completed_at = NOW() WHERE order_id = 'o_ges' AND task_type = 'regua_24h'");
  await ops.generateReguaTasks();
  assert.deepEqual((await regua()).map((x) => x.task_type), ['regua_24h']);
});

test('dois dias depois (véspera do vencimento) a de 3 dias aparece, vencendo no 3º dia', async () => {
  await db.query("UPDATE crm_tasks SET completed_at = $1 WHERE order_id = 'o_ges' AND task_type = 'regua_24h'", [daysAgo(2)]);
  await ops.generateReguaTasks();
  const t3 = (await regua()).find((x) => x.task_type === 'regua_3d');
  assert.ok(t3, 'regua_3d criada');
  assert.equal(ymd(new Date(t3.due_date.getTime ? t3.due_date.getTime() + 12 * 3600000 : t3.due_date)), ymd(new Date(Date.now() + DAY)));
});

test('não cria a etapa seguinte enquanto a de 3 dias está aberta', async () => {
  await db.query("UPDATE crm_orders SET order_date = $1 WHERE id = 'o_ges'", [ymd(daysAgo(30))]);
  await ops.generateReguaTasks();
  assert.equal((await regua()).some((x) => x.task_type === 'regua_30d'), false);
});
