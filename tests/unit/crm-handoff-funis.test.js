/**
 * "Enviar p/ Funil" da Central: destino é qualquer funil ativo; representação vai para Vendas marcada como tal
 * (o funil Comercial Representação foi arquivado em 15/12/2026).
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
  await db.query("INSERT INTO crm_customers (id, name, phone) VALUES ('c1', 'Oficina Teste', '61999990000')");
  await db.query("INSERT INTO crm_funnels (id, name, slug) VALUES ('fun_cursos_x', 'Cursos & Treinamentos', 'cursos')");
  await db.query("INSERT INTO crm_stages (id, funnel_id, title, \"order\") VALUES ('stg_cx1', 'fun_cursos_x', 'Interesse', 0)");
  await db.query("INSERT INTO crm_funnels (id, name, slug, is_archived) VALUES ('fun_velho', 'Funil Velho', 'velho', true)");
  await db.query("INSERT INTO crm_stages (id, funnel_id, title, \"order\") VALUES ('stg_v1', 'fun_velho', 'Etapa', 0)");
});
test.after(async () => { await db.end(); setTimeout(() => process.exit(0), 50).unref(); });

const lead = async (id) => (await db.query('SELECT funnel_id, stage_id, sale_mode, supplier FROM crm_leads WHERE id = $1', [id])).rows[0];

test('Vendas como representação EAATA grava modalidade no card', async () => {
  const r = await ops.createHandoffOpportunity({
    customer_id: 'c1', funnel_id: 'fun_comercial_dist', desired_product: 'Scanner G3', sale_mode: 'representacao', supplier: 'EAATA', created_by: 'Nathália',
  });
  const l = await lead(r.lead_id);
  assert.equal(l.funnel_id, 'fun_comercial_dist');
  assert.equal(l.sale_mode, 'representacao');
  assert.equal(l.supplier, 'EAATA');
});

test('opção antiga "Comercial Representação" cai em Vendas como representação (não no funil arquivado)', async () => {
  const r = await ops.createHandoffOpportunity({ customer_id: 'c1', funnel_slug: 'comercial_rep', desired_product: 'Elevador', created_by: 'Nathália' });
  const l = await lead(r.lead_id);
  assert.equal(l.funnel_id, 'fun_comercial_dist');
  assert.equal(l.sale_mode, 'representacao');
});

test('funil criado pela equipe (ex.: Cursos) recebe o card na primeira etapa', async () => {
  const r = await ops.createHandoffOpportunity({ customer_id: 'c1', funnel_id: 'fun_cursos_x', desired_product: 'Curso de injeção', created_by: 'Nathália' });
  const l = await lead(r.lead_id);
  assert.equal(l.funnel_id, 'fun_cursos_x');
  assert.equal(l.stage_id, 'stg_cx1');
  assert.equal(l.sale_mode, null);
});

test('funil arquivado é recusado', async () => {
  await assert.rejects(
    () => ops.createHandoffOpportunity({ customer_id: 'c1', funnel_id: 'fun_velho', desired_product: 'x', created_by: 'N' }),
    /arquivado/
  );
});
