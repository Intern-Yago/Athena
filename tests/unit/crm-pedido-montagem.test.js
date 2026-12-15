/**
 * Pedido marcado como "precisa de instalação" com data de entrega:
 * abre o chamado de Assistência e Montagem e tira as tarefas da régua da fila do vendedor.
 * (Caso Holandês, 15/12/2026: a data de entrega vinha como Date e o chamado falhava em silêncio.)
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

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  ops = require(path.join(CRM, 'crmOperationsService'));
});
test.after(async () => { await db.end(); setTimeout(() => process.exit(0), 50).unref(); });

test('pedido com data de entrega + instalação vai para Montagem e sai da fila do vendedor', async () => {
  await db.query("INSERT INTO crm_customers (id, name) VALUES ('c_hol', 'Holandes Auto Center')");
  await db.query(
    `INSERT INTO crm_orders (id, customer_id, origin, supplier, net_amount, order_date, status, dedup_key)
     VALUES ('o_hol', 'c_hol', 'representacao', 'MAHOVI', 18582.43, '2026-11-12', 'valido', 'o_hol')`
  );
  await db.query(
    `INSERT INTO crm_tasks (id, customer_id, order_id, task_type, task_category, campaign, channel, title, due_date,
       assigned_to, assigned_name, priority, status, dedup_key)
     VALUES ('t_30d', 'c_hol', 'o_hol', 'regua_30d', 'regua', 'Regua 24h-365d', 'whatsapp', '30 dias (Complemento) — Holandes',
       '2026-12-12', 'lidiane@teste', 'Lidiane', 'P2', 'pendente', 'regua:o_hol:regua_30d')`
  );

  await ops.updateOrderLifecycle('o_hol', { delivery_date: '2026-12-07', needs_installation: true }, 'Lidiane');

  const ticket = (await db.query("SELECT * FROM crm_sector_tickets WHERE order_id = 'o_hol'")).rows[0];
  assert.ok(ticket, 'abriu o chamado de montagem');
  assert.equal(ticket.sector, 'assistencia_montagem');
  const inst = (await db.query("SELECT * FROM crm_tasks WHERE order_id = 'o_hol' AND task_type = 'instalacao_montagem'")).rows[0];
  assert.ok(inst, 'criou a tarefa de instalação');
  assert.equal(inst.assigned_sector, 'assistencia_montagem');
  assert.equal(new Date(inst.due_date).toISOString().slice(0, 10), '2026-12-07');
  const t30 = (await db.query("SELECT status, outcome FROM crm_tasks WHERE id = 't_30d'")).rows[0];
  assert.equal(t30.status, 'cancelada');
  assert.match(t30.outcome, /Montagem/);
});
