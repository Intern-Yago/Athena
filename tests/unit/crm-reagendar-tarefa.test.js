/**
 * Reagendar tarefa (29/12/2026): manual, com data escolhida e motivo obrigatório; cada reagendamento fica no
 * histórico ("Reagendada por X de A para B. Motivo: …"). E a assinatura das mensagens: {{atendente}} = quem está
 * logado (antes o nome da Nathalia ia fixo na mensagem da Lidiane). Banco PGlite.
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

const plusDays = (n) => new Date(Date.now() - 3 * 3600000 + n * 86400000).toISOString().slice(0, 10);

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  ops = require(path.join(CRM, 'crmOperationsService'));
  await db.query(`INSERT INTO crm_customers (id, name) VALUES ('c1', 'Oficina Um')`);
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, title, due_date, status, assigned_to, assigned_name)
                  VALUES ('t1', 'c1', 'regua_30d', 'Ligar para o cliente', $1, 'pendente', 'lidiane@x.test', 'Lidiane')`, [plusDays(0)]);
});
test.after(async () => { await db.end(); });

test('reagendar exige motivo (o tipo basta; texto só em "Outro") e data válida', async () => {
  await assert.rejects(() => ops.rescheduleTask('t1', { due_date: plusDays(3), reason: 'sem tipo' }, 'Lidiane'), /Escolha o motivo/);
  await assert.rejects(() => ops.rescheduleTask('t1', { due_date: plusDays(3), reason_type: 'outro', reason: '' }, 'Lidiane'), /Outro motivo/);
  await assert.rejects(() => ops.rescheduleTask('t1', { due_date: plusDays(-2), reason_type: 'nao_atendeu' }, 'Lidiane'), /passado/);
  await assert.rejects(() => ops.rescheduleTask('t1', { due_date: plusDays(200), reason_type: 'nao_atendeu' }, 'Lidiane'), /180 dias/);
  await assert.rejects(() => ops.rescheduleTask('t1', { due_date: 'amanhã', reason_type: 'nao_atendeu' }, 'Lidiane'), /nova data/);
});

test('reagendamento muda a data, conta e grava o motivo no histórico', async () => {
  const t = await ops.rescheduleTask('t1', { due_date: plusDays(5), reason_type: 'nao_atendeu', reason: 'Liguei às 10h e às 15h, caixa postal' }, 'Nathália');
  assert.equal(t.status, 'reagendada');
  assert.equal(t.reschedule_count, 1);
  assert.equal(t.last_rescheduled_by, 'Nathália');
  assert.match(t.last_reschedule_reason, /^Cliente não atendeu: Liguei às 10h/);

  await ops.rescheduleTask('t1', { due_date: plusDays(7), reason_type: 'ausente_visita', reason: 'Fui à oficina e estava fechada' }, 'Lidiane');
  // Só o tipo, sem texto, já vale como justificativa
  const t3 = await ops.rescheduleTask('t1', { due_date: plusDays(10), reason_type: 'pediu_retorno' }, 'Lidiane');
  assert.equal(t3.last_reschedule_reason, 'Cliente pediu para retornar depois');
  const hist = await ops.getTaskHistory('t1');
  assert.equal(hist.length, 3);
  assert.ok(hist.every((h) => h.channel === 'reagendamento'));
  const br = (d) => d.split('-').reverse().join('/');
  assert.ok(hist.some((h) => h.summary === `Reagendada por Lidiane de ${br(plusDays(5))} para ${br(plusDays(7))}. Motivo: Cliente não estava no local da visita: Fui à oficina e estava fechada`));

  const row = (await db.query(`SELECT reschedule_count, due_date::text AS due FROM crm_tasks WHERE id = 't1'`)).rows[0];
  assert.equal(row.reschedule_count, 3);
  assert.equal(row.due, plusDays(10));

  // Continua na fila (status aberto) e chega com os dados do último reagendamento
  const list = await ops.listTasks({ status: 'all', limit: 10 });
  assert.equal(list.find((x) => x.id === 't1').reschedule_count, 3);
});

test('tarefa encerrada não é reagendada', async () => {
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, title, due_date, status) VALUES ('t2', 'c1', 'x', 'Feita', $1, 'concluida')`, [plusDays(0)]);
  await assert.rejects(() => ops.rescheduleTask('t2', { due_date: plusDays(3), reason_type: 'nao_atendeu' }, 'Lidiane'), /encerrada/);
});

test('mensagem assina com quem está logado, inclusive em modelo antigo com o nome da Nathalia fixo', () => {
  const old = 'Olá, {{nome}}! Tudo bem? Aqui é a Nathalia, da Athena Soluções.';
  assert.equal(ops.renderTemplateBody(old, { name: 'JOAO SILVA', atendente: 'Lidiane Souza' }), 'Olá, JOAO! Tudo bem? Aqui é Lidiane, da Athena Soluções.');
  assert.equal(ops.renderTemplateBody('Olá {{nome}}, aqui fala {{atendente}}.', { name: 'Ana', atendente: 'Nathália (Pós-Venda)' }), 'Olá Ana, aqui fala Nathália.');
  assert.equal(ops.renderTemplateBody('Aqui é a Nathália do Pós-Venda da Athena!', { atendente: 'Lidiane' }), 'Aqui é Lidiane, da Athena!');
  // Sem ninguém logado a variável fica e bloqueia o envio (não sai mensagem com nome errado)
  assert.deepEqual(ops.findMissingTemplateVars(ops.renderTemplateBody('Aqui é {{atendente}}.', {})), ['atendente']);
});
