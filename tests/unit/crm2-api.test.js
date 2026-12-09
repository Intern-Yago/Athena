/**
 * CRM 2.0 — API v2 (/api/crm/v2): liga/desliga, permissões por papel, job diário com token e fluxo da central de tarefas.
 * Roda sobre PGlite com o schema atual do CRM + migrações do CRM 2.0.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = path.join(__dirname, '..', '..', 'backend');
const { createTestDb } = require(path.join(BACKEND, 'crm', 'v2', 'dev', 'testDb'));
const express = require(require.resolve('express', { paths: [BACKEND] }));
const { getSubscriptionPermissions } = require(path.join(BACKEND, 'crm', 'crmAuthMiddleware'));
const { createCrm2Router, createCrm2JobHandler } = require(path.join(BACKEND, 'crm', 'v2', 'routes'));

let db; let server; let base;

test.before(async () => {
  db = await createTestDb();
  const app = express();
  app.use(express.json());
  app.post('/v2/jobs/daily', createCrm2JobHandler(() => db));
  // Autenticação simulada: o papel vem do header (o requireCrmAuth real é coberto pelo resto do CRM).
  app.use((req, res, next) => {
    const role = req.get('X-Role') || 'admin';
    req.crmUser = { id: `u-${role}`, role };
    req.crmPermissions = getSubscriptionPermissions(role);
    next();
  });
  app.use('/v2', createCrm2Router(() => db));
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/v2`;
  process.env.CRM2_ENABLED = '1';
  process.env.CRM2_JOB_TOKEN = 'token-de-teste';
});

test.after(async () => {
  await new Promise((r) => server.close(r));
  await db.end();
});

async function call(method, p, { role = 'admin', body, headers = {} } = {}) {
  const res = await fetch(base + p, {
    method, headers: { 'Content-Type': 'application/json', 'X-Role': role, ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

async function newCustomer(name = 'Oficina API') {
  const id = `cust_api_${Math.random().toString(36).slice(2, 8)}`;
  await db.query(`INSERT INTO crm_customers (id, name, phone) VALUES ($1,$2,'61999990000')`, [id, name]);
  return id;
}

test('menu do 2.0 some para todos quando CRM2_ENABLED está desligado', () => {
  process.env.CRM2_ENABLED = '0';
  try {
    assert.equal(getSubscriptionPermissions('admin').canUseCrm2, false);
    assert.equal(getSubscriptionPermissions('comercial').canUseCrm2, false);
  } finally { process.env.CRM2_ENABLED = '1'; }
  assert.equal(getSubscriptionPermissions('comercial').canUseCrm2, true);
});

test('API: CRM2_ENABLED desligado responde 404 (rollback por variável)', async () => {
  process.env.CRM2_ENABLED = '0';
  try {
    assert.equal((await call('GET', '/tasks')).status, 404);
    assert.equal((await call('POST', '/jobs/daily', { headers: { 'X-CRM2-Job-Token': 'token-de-teste' } })).status, 404);
  } finally { process.env.CRM2_ENABLED = '1'; }
});

test('API: permissões por papel (técnico sem acesso; comercial sem configuração; admin configura)', async () => {
  assert.equal((await call('GET', '/tasks', { role: 'tecnico' })).status, 403);
  assert.equal((await call('GET', '/tasks', { role: 'comercial' })).status, 200);
  assert.equal((await call('GET', '/tasks', { role: 'administrativo' })).status, 200);
  assert.equal((await call('PUT', '/settings/reconecta_daily_capacity', { role: 'comercial', body: { value: 7 } })).status, 403);
  assert.equal((await call('GET', '/imports', { role: 'administrativo' })).status, 403);
  const ok = await call('PUT', '/settings/reconecta_daily_capacity', { body: { value: 6 } });
  assert.equal(ok.status, 200);
  assert.equal((await call('GET', '/settings')).json.data.reconecta_daily_capacity, 6);
  assert.equal((await call('PUT', '/settings/last_daily_job', { body: { value: {} } })).status, 400);
});

test('API: job diário exige token e devolve o resumo', async () => {
  assert.equal((await call('POST', '/jobs/daily', { headers: { 'X-CRM2-Job-Token': 'errado' } })).status, 401);
  const ok = await call('POST', '/jobs/daily', { headers: { 'X-CRM2-Job-Token': 'token-de-teste' } });
  assert.equal(ok.status, 200);
  assert.ok('tasks_created' in ok.json.data);
});

test('API: pedido novo → tarefa 24h → abrir → envio confirmado → concluir com resultado', async () => {
  const customer = await newCustomer();
  const order = await call('POST', '/orders', { body: {
    customer_id: customer, gross_value: 5000, ordered_at: new Date().toISOString().slice(0, 10),
    items: [{ description: 'Elevador 4t', quantity: 1, unit_value: 5000, total_value: 5000 }] } });
  assert.equal(order.status, 200, JSON.stringify(order.json));
  const tasks = (await call('GET', `/tasks?view=abertas&customer_id=${customer}`)).json.data;
  const t24 = tasks.find((t) => t.type.endsWith('24h'));
  assert.ok(t24, `tarefa 24h criada (${tasks.map((t) => t.type).join(', ')})`);

  const opened = await call('GET', `/tasks/${t24.id}/open`, { role: 'administrativo' });
  assert.equal(opened.json.data.task.status, 'em_andamento');
  assert.ok(opened.json.data.message);

  const bad = await call('POST', `/tasks/${t24.id}/sent`, { body: { message: 'Olá [nome], tudo certo?' } });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /variáveis/);
  assert.equal((await call('POST', `/tasks/${t24.id}/sent`, { body: { message: 'Olá, tudo certo com o elevador?' } })).status, 200);

  assert.equal((await call('POST', `/tasks/${t24.id}/complete`, { body: { result: 'qualquer' } })).status, 400);
  const done = await call('POST', `/tasks/${t24.id}/complete`, { body: { result: 'satisfeito', notes: 'ok' } });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const events = (await call('GET', `/tasks/${t24.id}/events`)).json.data.map((e) => e.action);
  for (const a of ['aberta', 'enviada']) assert.ok(events.includes(a), `evento ${a} registrado (${events.join(', ')})`);
  assert.ok(events.indexOf('aberta') < events.indexOf('enviada'));

  const summary = (await call('GET', `/customers/${customer}/summary`)).json.data;
  assert.ok(summary);
  assert.equal((await call('GET', '/customers/nao-existe/summary')).status, 404);
});

test('API: "não contatar" cancela tarefas de contato abertas', async () => {
  const customer = await newCustomer('Oficina Recusa');
  await call('POST', '/orders', { body: { customer_id: customer, gross_value: 900, ordered_at: new Date().toISOString().slice(0, 10) } });
  const before = (await call('GET', `/tasks?view=abertas&customer_id=${customer}`)).json.data.filter((t) => t.kind === 'contato');
  assert.ok(before.length > 0);
  assert.equal((await call('PATCH', `/customers/${customer}/contact`, { body: { contact_preference: 'invalida' } })).status, 400);
  assert.equal((await call('PATCH', `/customers/${customer}/contact`, { body: { contact_preference: 'nao_contatar' } })).status, 200);
  const after = (await call('GET', `/tasks?view=abertas&customer_id=${customer}`)).json.data.filter((t) => t.kind === 'contato');
  assert.equal(after.length, 0);
});

test('API: pendência registrada vira tarefa P0 e a resolução gera retorno', async () => {
  const customer = await newCustomer('Oficina Pendência');
  const r = await call('POST', `/customers/${customer}/interactions`, { body: { summary: 'Equipamento chegou sem manual', is_issue: true } });
  assert.equal(r.status, 200);
  const p0 = (await call('GET', `/tasks?view=abertas&customer_id=${customer}`)).json.data.find((t) => t.type === 'pendencia');
  assert.ok(p0);
  assert.equal(Number(p0.priority), 0);
  const res = await call('POST', `/interactions/${r.json.data.id}/resolve`, { body: { resolution: 'Manual enviado por e-mail' } });
  assert.equal(res.status, 200, JSON.stringify(res.json));
});

test('API: venda perdida sem motivo é recusada no funil Comercial', async () => {
  const customer = await newCustomer('Oficina Funil');
  const leadId = `lead_api_${Date.now()}`;
  await db.query(`INSERT INTO crm_leads (id, funnel_id, stage_id, name, customer_id)
                  VALUES ($1,'crm2-comercial','crm2-com-novo','Oportunidade API',$2)`, [leadId, customer]);
  const lost = await call('POST', `/opportunities/${leadId}/move`, { body: { stage_id: 'crm2-com-perdida' } });
  assert.equal(lost.status, 400);
  assert.match(lost.json.error, /motivo/);
  const won = await call('POST', `/opportunities/${leadId}/move`, { body: { stage_id: 'crm2-com-ganha' } });
  assert.equal(won.status, 400);
  assert.equal((await call('POST', `/opportunities/${leadId}/move`, { body: { stage_id: 'crm2-com-qualif' } })).status, 200);
  const trail = (await call('GET', `/opportunities/${leadId}/transitions`)).json.data;
  assert.equal(trail.length, 1);
  assert.equal(trail[0].to_stage_id, 'crm2-com-qualif');
});

test('API: modelos de mensagem versionam ao editar (só admin)', async () => {
  const list = (await call('GET', '/templates')).json.data;
  const code = list[0].code;
  assert.equal((await call('POST', `/templates/${code}`, { role: 'comercial', body: { title: 'x', body: 'y' } })).status, 403);
  const saved = await call('POST', `/templates/${code}`, { body: { title: list[0].title, body: 'Olá {{nome}}! Texto revisado.' } });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.data.version, Number(list[0].version) + 1);
  const after = (await call('GET', '/templates')).json.data.find((t) => t.code === code);
  assert.equal(after.body, 'Olá {{nome}}! Texto revisado.');
});
