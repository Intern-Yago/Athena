/**
 * Tarefas da equipe (visão da gestora): contagem por pessoa e cobrança no sino.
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
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  svc = require(path.join(CRM, 'crmTeamTasksService'));
  await db.query(`INSERT INTO crm_customers (id, name, phone) VALUES ('c1','Oficina Um','61999990000')`);
  const t = (id, who, due, status = 'pendente', priority = 'P2', name = null) => db.query(
    `INSERT INTO crm_tasks (id, customer_id, task_type, task_category, title, due_date, assigned_to, assigned_name, status, priority, completed_at)
     VALUES ($1,'c1','contato','contato',$2,$3,$4,$5,$6,$7,$8)`,
    [id, id, due, who, name, status, priority, status === 'concluida' ? new Date().toISOString() : null]);
  await t('a1', 'Nath@X', day(-10), 'pendente', 'P0', 'Nathália');
  await t('a2', 'nath@x', day(-2), 'aguardando_resposta', 'P2', 'Nathália — Pós');
  await t('a3', 'nath@x', day(0));
  await t('a4', 'nath@x', day(3), 'concluida');
  await t('b1', 'lid@x', day(5));
  await t('u1', null, day(-1));
});
test.after(async () => { await db.end(); });

test('agrupa por e-mail (sem diferenciar maiúsculas nem nome) e mostra quem está zerado', async () => {
  const { people, totals } = await svc.getTeamTaskOverview([
    { email: 'nath@x', name: 'Nathália' }, { email: 'lid@x', name: 'Lidiane' }, { email: 'novo@x', name: 'Novo' },
  ]);
  const nath = people.find((p) => p.email === 'nath@x');
  assert.equal(nath.abertas, 3);
  assert.equal(nath.atrasadas, 2);
  assert.equal(nath.hoje, 1);
  assert.equal(nath.p0, 1);
  assert.equal(nath.aguardando, 1);
  assert.equal(nath.feitas7d, 1);
  assert.equal(nath.maiorAtraso, 10);
  assert.deepEqual(nath.tarefasAtrasadas.map((t) => t.id), ['a1', 'a2']);
  assert.equal(people[0].email, 'nath@x', 'quem mais atrasa vem primeiro');
  assert.ok(people.find((p) => p.email === 'novo@x' && p.abertas === 0));
  assert.ok(people.find((p) => p.email === '' && p.name === 'Sem responsável' && p.atrasadas === 1));
  assert.equal(totals.atrasadas, 3);
});

test('cobrar manda um aviso no sino, no máximo um por hora', async () => {
  const r1 = await svc.nudgePerson({ email: 'NATH@x', actorName: 'Lidiane' });
  assert.equal(r1.sent, true);
  assert.equal(r1.atrasadas, 2);
  const n = (await db.query(`SELECT * FROM crm_notifications WHERE user_email = 'nath@x'`)).rows;
  assert.equal(n.length, 1);
  assert.equal(n[0].kind, 'cobranca');
  assert.match(n[0].title, /Lidiane pediu atenção às suas tarefas: 2 atrasadas e 1 para hoje/);
  const r2 = await svc.nudgePerson({ email: 'nath@x' });
  assert.equal(r2.sent, false);
  assert.equal(r2.alreadySentThisHour, true);
});

test('não cobra quem não tem nada atrasado nem para hoje', async () => {
  await assert.rejects(svc.nudgePerson({ email: 'lid@x' }), /não tem tarefa atrasada/);
});
