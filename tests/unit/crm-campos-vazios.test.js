/**
 * Formulário com campo em branco não pode quebrar o salvamento.
 * Erro relatado: ao completar o cadastro do cliente, 'invalid input syntax for type date: ""'.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CRM = path.join(__dirname, '..', '..', 'backend', 'crm');

const { createTestDb } = require(path.join(CRM, 'v2', 'dev', 'testDb'));
let db;
let crm;

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db; // antes de carregar o serviço, que lê o pool ao carregar
  crm = require(path.join(CRM, 'crmService'));
});
test.after(async () => { await db.end(); });

test('completar cadastro do cliente com datas em branco salva sem erro', async () => {
  const c = await crm.createCustomer({ name: 'Oficina Teste Campos Vazios', phone: '61999990000' });
  const updated = await crm.updateCustomer(c.id, {
    birthday: '', spouse_birthday: '  ', inactivated_at: '',
    cep: '', email: '', notes: '', football_team: 'Botafogo',
  });
  assert.equal(updated.birthday, null);
  assert.equal(updated.spouse_birthday, null);
  assert.equal(updated.cep, '', 'campo de texto vazio continua vazio');
  assert.equal(updated.football_team, 'Botafogo');

  const withDate = await crm.updateCustomer(c.id, { birthday: '1990-05-17' });
  assert.ok(withDate.birthday, 'data preenchida continua sendo gravada');
});

test('agendamento e histórico com campos em branco salvam sem erro', async () => {
  const apt = await crm.createAppointment({
    title: 'Visita teste', start_time: new Date(Date.now() + 86400000).toISOString(),
    end_time: new Date(Date.now() + 90000000).toISOString(),
  });
  const upd = await crm.updateAppointment(apt.id, { description: '', location: '', google_event_id: '' });
  assert.equal(upd.description, '');
  const c = await crm.createCustomer({ name: 'Oficina Histórico' });
  const h = await crm.addCustomerHistory(c.id, { type: 'nota', title: 'Nota', occurred_at: '' });
  assert.ok(h.occurred_at);
});
