/**
 * Funis: mover e duplicar card para outro funil, importar planilha como cards e
 * card ligado ao que o cliente quer comprar e à venda dele. Banco em memória (PGlite).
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

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  svc = require(path.join(CRM, 'crmService'));
  await db.query(`INSERT INTO crm_funnels (id, name) VALUES ('f_a', 'Funil A'), ('f_vendas', 'Vendas Teste'), ('f_vazio', 'Sem etapas')
                  ON CONFLICT (id) DO NOTHING`);
  await db.query(`INSERT INTO crm_stages (id, funnel_id, title, "order") VALUES
    ('s_a1', 'f_a', 'Entrada', 0), ('s_v1', 'f_vendas', 'Novo Lead', 0), ('s_v2', 'f_vendas', 'Negociação', 1)
    ON CONFLICT (id) DO NOTHING`);
  await db.query(`INSERT INTO crm_customers (id, name, cnpj, phone) VALUES ('c_dist', 'Distribuidora Teste', '12345678000199', '61988887777')`);
});
test.after(async () => { await db.end(); });

test('mover: o card muda de funil, vai para a etapa escolhida e a passagem fica registrada', async () => {
  const lead = await svc.createLead({ funnel_id: 'f_a', name: 'Oficina Móvel', phone: '61911112222', desired_product: 'Elevador 4t' });
  assert.equal(lead.desired_product, 'Elevador 4t', 'guarda o que o cliente quer comprar');
  const r = await svc.transferLead(lead.id, { targetFunnelId: 'f_vendas', targetStageId: 's_v2', mode: 'move', user: 'Yago' });
  assert.equal(r.lead.funnel_id, 'f_vendas');
  assert.equal(r.lead.stage_id, 's_v2');
  assert.match(r.lead.notes, /movido do funil "Funil A" para "Vendas Teste"/);
  const tr = (await db.query('SELECT * FROM crm_stage_transitions WHERE lead_id = $1', [lead.id])).rows;
  assert.equal(tr.length, 1);
  assert.equal(tr[0].from_stage_id, 's_a1');
  await assert.rejects(svc.transferLead(lead.id, { targetFunnelId: 'f_vendas', mode: 'move' }), /já está neste funil/);
});

test('duplicar: cria um card novo no destino e o original fica; não duplica no mesmo funil duas vezes', async () => {
  const lead = await svc.createLead({ funnel_id: 'f_a', name: 'Oficina Dupla', phone: '61933334444' });
  const r = await svc.transferLead(lead.id, { targetFunnelId: 'f_vendas', mode: 'copy' });
  assert.notEqual(r.lead.id, lead.id);
  assert.equal(r.lead.stage_id, 's_v1', 'sem etapa escolhida vai para a primeira');
  assert.equal(r.lead.source, 'duplicado');
  assert.equal(r.lead.customer_id, lead.customer_id, 'mesmo cliente');
  assert.equal((await db.query('SELECT funnel_id FROM crm_leads WHERE id = $1', [lead.id])).rows[0].funnel_id, 'f_a', 'original continua');
  await assert.rejects(svc.transferLead(lead.id, { targetFunnelId: 'f_vendas', mode: 'copy' }), /já está no funil "Vendas Teste"/);
});

test('card da automação do Plano Diretor só pode ser duplicado', async () => {
  const lead = await svc.createLead({ funnel_id: 'f_a', name: 'Card Automático', phone: '61955556666', source: 'plano_diretor_auto' });
  await assert.rejects(svc.transferLead(lead.id, { targetFunnelId: 'f_vendas', mode: 'move' }), /Use "Duplicar"/);
  const r = await svc.transferLead(lead.id, { targetFunnelId: 'f_vendas', mode: 'copy' });
  assert.equal(r.lead.funnel_id, 'f_vendas');
});

test('funil de destino sem etapas ou arquivado é recusado', async () => {
  const lead = await svc.createLead({ funnel_id: 'f_a', name: 'Sem Destino', phone: '61977778888' });
  await assert.rejects(svc.transferLead(lead.id, { targetFunnelId: 'f_vazio', mode: 'move' }), /não tem etapas/);
  await db.query(`INSERT INTO crm_funnels (id, name, is_archived) VALUES ('f_arq', 'Arquivado', true)`);
  await db.query(`INSERT INTO crm_stages (id, funnel_id, title, "order") VALUES ('s_arq', 'f_arq', 'Entrada', 0)`);
  await assert.rejects(svc.transferLead(lead.id, { targetFunnelId: 'f_arq', mode: 'copy' }), /está arquivado/);
});

test('importar planilha: cria os cards, liga ao cliente da base, respeita a etapa e explica o que pulou', async () => {
  const r = await svc.importLeadsToFunnel('f_vendas', [
    { _line: 2, name: 'Distribuidora Teste', document: '12.345.678/0001-99', estimated_value: 'R$ 12.500,50', stage: 'negociacao', desired_product: 'Scanner' },
    { _line: 3, name: 'Auto Peças Nova', phone: '61922223333', email: 'contato@autopecas.test' },
    { _line: 4, name: '' },
    { _line: 5, name: 'Auto Peças Nova de novo', phone: '61922223333' },
  ], { user: 'Yago' });
  assert.equal(r.created, 2);
  assert.equal(r.total, 4);
  assert.deepEqual(r.skipped.map((s) => s.line), [4, 5]);
  assert.match(r.skipped[1].reason, /já existe/);
  const dist = (await db.query(`SELECT * FROM crm_leads WHERE funnel_id = 'f_vendas' AND name = 'Distribuidora Teste'`)).rows[0];
  assert.equal(dist.customer_id, 'c_dist', 'achou o cliente pelo CNPJ');
  assert.equal(dist.stage_id, 's_v2', 'etapa pelo nome, sem acento nem maiúscula');
  assert.equal(Number(dist.estimated_value), 12500.5);
  assert.equal(dist.desired_product, 'Scanner');
  assert.equal(dist.source, 'planilha_import');
  await assert.rejects(svc.importLeadsToFunnel('f_vendas', []), /não tem linhas/);
});

test('parseBrMoney entende os formatos de planilha', () => {
  assert.equal(svc.parseBrMoney('R$ 1.234,56'), 1234.56);
  assert.equal(svc.parseBrMoney('1234.56'), 1234.56);
  assert.equal(svc.parseBrMoney(99), 99);
  assert.equal(svc.parseBrMoney(''), 0);
  assert.equal(svc.parseBrMoney('abc'), 0);
});
