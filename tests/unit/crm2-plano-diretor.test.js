/**
 * CRM 2.0 — 12 testes obrigatórios antes de produção (seção 11 do Plano Diretor) + regras do Reconecta.
 * Rodam sobre PGlite (Postgres real em WASM) com o schema atual do CRM + migrações do CRM 2.0.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const B = path.join(__dirname, '..', '..', 'backend', 'crm', 'v2');
const { createTestDb } = require(path.join(B, 'dev', 'testDb'));
const { createPglitePool } = require(path.join(B, 'dev', 'pglitePool'));
const { importOrders } = require(path.join(B, 'importService'));
const { loteToRows } = require(path.join(B, 'loteAdapter'));
const metrics = require(path.join(B, 'metricsService'));
const engine = require(path.join(B, 'taskEngine'));
const { migrateDown, migrateUp } = require(path.join(B, 'migrate'));
const { normalizeDocument, addDays, isoDate, dateText } = require(path.join(B, 'util'));

const today = isoDate(new Date());
// CNPJs válidos (dígitos verificadores corretos) usados só nos testes.
const CNPJ_A = '11222333000181';
const CNPJ_B = '11444777000161';
const CNPJ_C = '45723174000110';

const row = (o) => ({
  row_ref: o.ref || 'r', source: 'planilha', modality: 'distribuicao', supplier: 'ATHENA',
  customer_name: o.name || 'Oficina Teste', document: o.doc, value: o.value ?? 1000,
  ordered_at: o.date || '2026-01-10', ...o,
});

async function count(db, sql, params = []) {
  const { rows } = await db.query(sql, params);
  return Number(Object.values(rows[0])[0]);
}

async function newCustomer(db, doc, name = 'Cliente Novo') {
  const r = await importOrders(db, { source: 't', historical: true, rows: [row({ doc, name, value: 500, date: '2025-01-05' })] });
  const { rows } = await db.query('SELECT id FROM crm_customers WHERE document_norm = $1', [doc]);
  return { id: rows[0].id, batch: r };
}

let db;
test.before(async () => { db = await createTestDb(); });
test.after(async () => { await db.end(); });

test('documentos: CPF/CNPJ normalizados e validados', () => {
  assert.equal(normalizeDocument('11.222.333/0001-81').valid, true);
  assert.equal(normalizeDocument('11.222.333/0001-82').valid, false);
  assert.equal(normalizeDocument('529.982.247-25').valid, true);
  assert.equal(normalizeDocument('6468629500001840').valid, false);
});

test('1. mesmo cliente em duas origens e vários funis mantém um único cadastro', async () => {
  await importOrders(db, { source: 't1', historical: true, rows: [
    row({ ref: 'a1', doc: '11.222.333/0001-81', modality: 'distribuicao', value: 1000, date: '2026-02-01' }),
    row({ ref: 'a2', doc: '11222333000181', modality: 'representacao', supplier: 'EAATA', value: 5000, date: '2025-06-01' }),
  ] });
  assert.equal(await count(db, 'SELECT COUNT(*) FROM crm_customers WHERE document_norm = $1', [CNPJ_A]), 1);
  const { rows: [m] } = await db.query(`SELECT s.modality_mix FROM crm2.crm_customer_scores s JOIN crm_customers c ON c.id = s.customer_id WHERE c.document_norm = $1`, [CNPJ_A]);
  assert.equal(m.modality_mix, 'ambos');

  // Handoff para o funil Comercial e seleção no Reconecta não criam outro cliente.
  const { rows: [c] } = await db.query('SELECT id FROM crm_customers WHERE document_norm = $1', [CNPJ_A]);
  const taskId = await engine.createManualTask(db, { customer_id: c.id, title: 'Contato', due_at: new Date().toISOString() }, 'u1');
  await engine.completeTask(db, taskId, { result: 'necessidade', need: { product: 'Elevador 4t', quantity: 1 } }, 'u1');
  const camp = await engine.createReconectaCampaign(db, { name: 'teste-1' }, 'u1');
  await engine.selectReconectaDaily(db, camp.id, { force: true, date: today }, 'u1');
  assert.equal(await count(db, 'SELECT COUNT(*) FROM crm_customers WHERE document_norm = $1', [CNPJ_A]), 1);
  assert.ok(await count(db, "SELECT COUNT(*) FROM crm_leads WHERE customer_id = $1 AND funnel_id = 'crm2-comercial'", [c.id]) >= 1);
  await db.query("UPDATE crm2.crm_campaigns SET status = 'encerrada' WHERE id = $1", [camp.id]);
});

test('2. reimportação não duplica pedidos', async () => {
  const rows = [row({ ref: 'b1', doc: CNPJ_B, value: 777, date: '2026-03-03' }), row({ ref: 'b2', doc: CNPJ_B, value: 888, date: '2026-03-04' })];
  const first = await importOrders(db, { source: 't2', historical: true, rows });
  const second = await importOrders(db, { source: 't2', historical: true, rows });
  assert.equal(first.summary.aceito, 2);
  assert.equal(second.summary.duplicado, 2);
  assert.equal(second.summary.aceito, 0);
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_orders o JOIN crm_customers c ON c.id = o.customer_id WHERE c.document_norm = $1", [CNPJ_B]), 2);
});

test('3. cancelamento e devolução recalculam os indicadores', async () => {
  const { id: cust } = await newCustomer(db, CNPJ_C, 'Cliente Cancelamento');
  const before = Number((await metrics.getCustomerSummary(db, cust)).metrics.total_value);
  const { id: orderId } = await engine.registerOrder(db, { customer_id: cust, gross_value: 2000, ordered_at: today }, 'u1');
  assert.equal(Number((await metrics.getCustomerSummary(db, cust)).metrics.total_value), before + 2000);

  await engine.updateOrderStatus(db, orderId, { status: 'devolvido_parcial', returned_value: 500 }, 'u1');
  assert.equal(Number((await metrics.getCustomerSummary(db, cust)).metrics.total_value), before + 1500);

  const res = await engine.updateOrderStatus(db, orderId, { status: 'cancelado' }, 'u1');
  assert.equal(Number((await metrics.getCustomerSummary(db, cust)).metrics.total_value), before);
  assert.ok(res.cancelled > 0, 'tarefas futuras do pedido cancelado devem ser canceladas');
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = $1 AND status <> 'cancelada'", [orderId]), 0);
  assert.ok(await count(db, 'SELECT COUNT(*) FROM crm2.crm_task_events e JOIN crm2.crm_tasks t ON t.id = e.task_id WHERE t.order_id = $1', [orderId]) > 0,
    'o histórico das tarefas é preservado');
});

test('4. venda nova cria a tarefa de 24h uma única vez', async () => {
  const { id: cust } = await newCustomer(db, '52998224725', 'Cliente 24h');
  const { id: orderId } = await engine.registerOrder(db, { customer_id: cust, gross_value: 900, ordered_at: today }, 'u1');
  await engine.generateOrderCadence(db, orderId);
  await engine.generateOrderCadence(db, orderId);
  await engine.runDailyJob(db, { date: today });
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = $1 AND type = 'posvenda:24h'", [orderId]), 1);
  const { rows: [t] } = await db.query("SELECT due_at FROM crm2.crm_tasks WHERE order_id = $1 AND type = 'posvenda:24h'", [orderId]);
  assert.equal(isoDate(new Date(t.due_at)), addDays(today, 1));
});

test('pedidos históricos importados não disparam régua retroativa', async () => {
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks t JOIN crm2.crm_orders o ON o.id = t.order_id WHERE o.is_historical"), 0);
});

test('5. a entrega real dispara os prazos corretos (sem presumir entrega)', async () => {
  const { id: cust } = await newCustomer(db, '11144477735', 'Cliente Entrega');
  const { id: orderId } = await engine.registerOrder(db, { customer_id: cust, gross_value: 3000, ordered_at: today }, 'u1');
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = $1 AND type IN ('posvenda:entrega7','posvenda:entrega15')", [orderId]), 0);
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = $1 AND type = 'confirmar_entrega' AND status = 'pendente'", [orderId]), 1);

  const delivered = addDays(today, 4);
  await engine.updateOrderStatus(db, orderId, { delivered_at: delivered }, 'u1');
  const { rows } = await db.query("SELECT type, due_at FROM crm2.crm_tasks WHERE order_id = $1 AND type IN ('posvenda:entrega7','posvenda:entrega15') ORDER BY type", [orderId]);
  assert.deepEqual(rows.map((r) => [r.type, isoDate(new Date(r.due_at))]),
    [['posvenda:entrega15', addDays(delivered, 15)], ['posvenda:entrega7', addDays(delivered, 7)]]);
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = $1 AND type = 'confirmar_entrega' AND status = 'concluida'", [orderId]), 1);
  // Instalação só quando aplicável.
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = $1 AND type = 'posvenda:instalacao'", [orderId]), 0);
});

test('6. pendência aberta bloqueia oferta', async () => {
  const { id: cust } = await newCustomer(db, '39053344705', 'Cliente Pendência');
  const { id: orderId } = await engine.registerOrder(db, { customer_id: cust, gross_value: 1200, ordered_at: today }, 'u1');
  const { rows: [t24] } = await db.query("SELECT id FROM crm2.crm_tasks WHERE order_id = $1 AND type = 'posvenda:24h'", [orderId]);
  await engine.completeTask(db, t24.id, { result: 'pendencia', notes: 'produto chegou avariado' }, 'nathalia');

  const { rows: [offer] } = await db.query("SELECT id FROM crm2.crm_tasks WHERE order_id = $1 AND type = 'posvenda:30d'", [orderId]);
  await assert.rejects(engine.markSent(db, offer.id, { message: 'Olá! Posso te apresentar opções?', userId: 'x' }), /pendência/);
  await assert.rejects(engine.completeTask(db, offer.id, { result: 'respondeu' }, 'x'), /pendência/);
  const opened = await engine.openTask(db, offer.id, 'x');
  assert.ok(opened.blocked);
  assert.ok((await engine.listTasks(db, { customer_id: cust })).some((t) => t.id === offer.id && t.blocked_by_issue));

  const { rows: [issue] } = await db.query('SELECT id FROM crm2.crm_interactions WHERE customer_id = $1 AND is_issue', [cust]);
  await engine.resolveIssue(db, issue.id, { resolution: 'troca realizada' }, 'nathalia');
  await engine.markSent(db, offer.id, { message: 'Olá! Posso te apresentar opções?', userId: 'x' });
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE customer_id = $1 AND type = 'retorno_pendencia'", [cust]), 1);
});

test('7. recusa de contato bloqueia campanhas e ofertas', async () => {
  const { id: cust } = await newCustomer(db, '04252011000110', 'Cliente Recusa');
  const taskId = await engine.createManualTask(db, { customer_id: cust, title: 'Contato', due_at: new Date().toISOString() }, 'u1');
  await engine.completeTask(db, taskId, { result: 'recusou_contato' }, 'u1');
  const { rows: [c] } = await db.query('SELECT contact_preference, allow_marketing_campaigns FROM crm_customers WHERE id = $1', [cust]);
  assert.equal(c.contact_preference, 'nao_contatar');
  assert.equal(c.allow_marketing_campaigns, false);

  const camp = await engine.createReconectaCampaign(db, { name: 'teste-7' }, 'u1');
  assert.equal(await count(db, 'SELECT COUNT(*) FROM crm2.crm_campaign_members WHERE campaign_id = $1 AND customer_id = $2', [camp.id, cust]), 0);
  await db.query("UPDATE crm2.crm_campaigns SET status = 'encerrada' WHERE id = $1", [camp.id]);

  const { id: orderId, cadence } = await engine.registerOrder(db, { customer_id: cust, gross_value: 100, ordered_at: today }, 'u1');
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = $1 AND kind = 'contato'", [orderId]), 0);
  assert.ok(cadence.skipped.some((s) => /não aceita contato/.test(s)));
});

test('8. Nathalia e gestora veem as próprias tarefas', async () => {
  await engine.setSetting(db, 'assignees', { posvenda: 'user_nathalia', comercial: 'user_gestora' }, 'admin');
  const { id: cust } = await newCustomer(db, '60701190000104', 'Cliente Papéis');
  await engine.registerOrder(db, { customer_id: cust, gross_value: 5000, ordered_at: today }, 'u1');
  const nat = await engine.listTasks(db, { assignee_user_id: 'user_nathalia', customer_id: cust, view: 'abertas' });
  const ges = await engine.listTasks(db, { assignee_user_id: 'user_gestora', customer_id: cust, view: 'abertas' });
  assert.ok(nat.length > 0 && ges.length > 0);
  assert.ok(nat.every((t) => t.assignee_role === 'posvenda'));
  assert.ok(ges.every((t) => t.assignee_role === 'comercial'));
  assert.ok(ges.some((t) => t.type === 'posvenda:30d'), 'oferta de 30 dias é do comercial');
  await engine.setSetting(db, 'assignees', {}, 'admin');
});

test('9. histórico e campanhas atuais permanecem íntegros (migrações só aditivas)', async () => {
  const before = {
    funnels: await count(db, "SELECT COUNT(*) FROM crm_funnels WHERE id NOT LIKE 'crm2-%'"),
    stages: await count(db, "SELECT COUNT(*) FROM crm_stages WHERE funnel_id NOT LIKE 'crm2-%'"),
    customers: await count(db, 'SELECT COUNT(*) FROM crm_customers'),
  };
  assert.ok(before.funnels > 0, 'os funis legados devem existir');
  const fresh = await createTestDb();
  try {
    const legacyId = 'lead_legado_1';
    const { rows: [st] } = await fresh.query("SELECT id, funnel_id FROM crm_stages WHERE funnel_id NOT LIKE 'crm2-%' LIMIT 1");
    await fresh.query('INSERT INTO crm_leads (id, funnel_id, stage_id, name) VALUES ($1,$2,$3,$4)', [legacyId, st.funnel_id, st.id, 'Lead legado']);
    await migrateDown(fresh);
    assert.equal(await count(fresh, 'SELECT COUNT(*) FROM crm_leads WHERE id = $1', [legacyId]), 1);
    await migrateUp(fresh);
    assert.equal(await count(fresh, 'SELECT COUNT(*) FROM crm_leads WHERE id = $1', [legacyId]), 1);
    assert.equal(await count(fresh, "SELECT COUNT(*) FROM crm_funnels WHERE id NOT LIKE 'crm2-%'"), before.funnels);
  } finally { await fresh.end(); }
});

test('10. backup e restauração', async () => {
  const dump = await db.db.dumpDataDir('none');
  const restored = createPglitePool();
  await restored.end();
  const { PGlite } = require(require.resolve('@electric-sql/pglite', { paths: [B] }));
  const copy = new PGlite({ loadDataDir: dump });
  try {
    const q = async (sql) => Number(Object.values((await copy.query(sql)).rows[0])[0]);
    assert.equal(await q('SELECT COUNT(*) FROM crm2.crm_orders'), await count(db, 'SELECT COUNT(*) FROM crm2.crm_orders'));
    assert.equal(await q('SELECT COUNT(*) FROM crm2.crm_tasks'), await count(db, 'SELECT COUNT(*) FROM crm2.crm_tasks'));
    assert.equal(await q('SELECT COUNT(*) FROM crm_customers'), await count(db, 'SELECT COUNT(*) FROM crm_customers'));
  } finally { await copy.close(); }
});

test('11. totais conciliados com a origem', async () => {
  const lotePath = path.join(__dirname, '..', '..', 'crm-import', 'lote.json');
  const fixture = fs.existsSync(lotePath)
    ? loteToRows(JSON.parse(fs.readFileSync(lotePath, 'utf8')))
    : [row({ ref: 'x1', doc: '19131243000197', value: 100.1 }), row({ ref: 'x2', doc: '19131243000197', value: 200.2, modality: 'representacao', supplier: 'MAHOVI' })];
  const fresh = await createTestDb();
  try {
    const expected = Math.round(fixture.reduce((s, r) => s + Number(r.value), 0) * 100) / 100;
    const { summary } = await importOrders(fresh, { source: 'lote', historical: true, rows: fixture });
    assert.equal(summary.source_total, expected);
    assert.equal(summary.imported_total, expected);
    assert.equal(summary.rejeitado + summary.duplicado, 0);
    const ind = await metrics.getIndicators(fresh);
    assert.equal(Math.round(ind.volume.total.volume * 100) / 100, expected);
    assert.equal(ind.volume.total.orders, fixture.length);
    if (fs.existsSync(lotePath)) {
      // Referência do Plano Diretor + 9 pedidos do Omie aprovados em 04/12/2026.
      assert.equal(ind.volume.representacao.volume, 1007027.39);
      assert.equal(ind.volume.total.buyers, 108);
    }
  } finally { await fresh.end(); }
});

test('12. falha de integração é registrada e recuperável', async () => {
  const bad = row({ ref: 'f1', doc: '27865757000102', value: 'abc' });
  const r1 = await importOrders(db, { source: 't12', historical: true, rows: [bad] });
  assert.equal(r1.summary.rejeitado, 1);
  const logged = await db.query("SELECT outcome, reason FROM crm2.crm_import_rows WHERE batch_id = $1", [r1.batchId]);
  assert.equal(logged.rows[0].outcome, 'rejeitado');
  assert.ok(logged.rows[0].reason);
  const r2 = await importOrders(db, { source: 't12', historical: true, rows: [{ ...bad, value: 450 }] });
  assert.equal(r2.summary.aceito, 1);

  // Erro no meio do lote: transação inteira volta atrás e pode ser reprocessada.
  const before = await count(db, 'SELECT COUNT(*) FROM crm2.crm_orders');
  const fakeDb = { connect: async () => { const c = await db.connect(); let n = 0;
    return { release: c.release, query: (s, p) => { if (/INSERT INTO crm2.crm_orders/.test(s) && ++n === 2) throw new Error('queda simulada'); return c.query(s, p); } }; },
  query: (s, p) => db.query(s, p) };
  const rows = [row({ ref: 'g1', doc: '33000167000101', value: 10, date: '2026-04-01' }), row({ ref: 'g2', doc: '33000167000101', value: 20, date: '2026-04-02' })];
  await assert.rejects(importOrders(fakeDb, { source: 't12b', historical: true, rows }), /queda simulada/);
  assert.equal(await count(db, 'SELECT COUNT(*) FROM crm2.crm_orders'), before);
  const ok = await importOrders(db, { source: 't12b', historical: true, rows });
  assert.equal(ok.summary.aceito, 2);
});

test('linhas com documento inválido ou ausente vão para revisão, sem fusão automática', async () => {
  const r = await importOrders(db, { source: 'rev', historical: true, rows: [
    row({ ref: 'i1', doc: '11222333000199', name: 'Oficina X' }),
    row({ ref: 'i2', doc: '', name: 'Oficina Sem Doc' }),
  ] });
  assert.equal(r.summary.revisao, 2);
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm_customers WHERE document_norm = '11222333000199' AND document_valid = false"), 1);
});

test('Reconecta: 5 abordagens por dia útil, D7 sem resposta, pausa de 90 dias e reconexão', async () => {
  const docs = ['18236120000158', '07526557000100', '33592510000154', '61198164000160', '43776517000180', '02916265000160', '06981180000116'];
  for (const [i, d] of docs.entries()) {
    await importOrders(db, { source: 'rc', historical: true, rows: [row({ ref: `rc${i}`, doc: d, name: `Oficina RC ${i}`, value: 300 + i, date: '2025-03-01' })] });
  }
  await engine.setSetting(db, 'reconecta_daily_capacity', 5, 'admin');
  await engine.setSetting(db, 'reconecta_daily_capacity_comercial', 0, 'admin');
  const camp = await engine.createReconectaCampaign(db, { name: 'Reconecta teste', minDays: 200 }, 'admin');
  assert.equal((await engine.selectReconectaDaily(db, camp.id, { date: '2026-12-05' })).reason, 'fim de semana');
  const sel = await engine.selectReconectaDaily(db, camp.id, { date: '2026-12-07' }, 'admin');
  assert.equal(sel.selected, 5);
  assert.equal((await engine.selectReconectaDaily(db, camp.id, { date: '2026-12-07' }, 'admin')).selected, 0, 'capacidade diária respeitada');

  const tasks = await engine.listTasks(db, { campaign_id: camp.id, type: 'reconecta:d0' });
  assert.equal(tasks.length, 5);
  assert.ok(tasks.every((t) => /^reconecta_/.test(t.template_code)));

  const [t1, t2] = tasks;
  await engine.completeTask(db, t1.id, { result: 'sem_resposta' }, 'nathalia');
  const d7 = (await engine.listTasks(db, { campaign_id: camp.id, type: 'reconecta:d7' }))[0];
  assert.ok(d7);
  assert.equal(isoDate(new Date(d7.due_at)), '2026-12-14');
  await engine.completeTask(db, d7.id, { result: 'sem_resposta' }, 'nathalia');
  const { rows: [m1] } = await db.query('SELECT status, paused_until, attempts FROM crm2.crm_campaign_members WHERE id = $1', [t1.campaign_member_id]);
  assert.equal(m1.status, 'sem_resposta');
  assert.equal(m1.attempts, 2);
  assert.equal(dateText(m1.paused_until), addDays(today, 90));

  await engine.completeTask(db, t2.id, { result: 'respondeu' }, 'nathalia');
  const follow = await db.query('SELECT type FROM crm2.crm_tasks WHERE campaign_member_id = $1 ORDER BY type', [t2.campaign_member_id]);
  assert.deepEqual(follow.rows.map((r) => r.type), ['reconecta:d0', 'reconecta:d180', 'reconecta:d30', 'reconecta:d60', 'reconecta:d90']);
  const { rows: [lead] } = await db.query('SELECT l.stage_id FROM crm_leads l JOIN crm2.crm_campaign_members m ON m.lead_id = l.id WHERE m.id = $1', [t2.campaign_member_id]);
  assert.equal(lead.stage_id, 'crm2-rec-recon');
  assert.ok(await count(db, 'SELECT COUNT(*) FROM crm2.crm_stage_transitions WHERE lead_id = (SELECT lead_id FROM crm2.crm_campaign_members WHERE id = $1)', [t2.campaign_member_id]) >= 2);
});

test('Reconecta não aborda quem já tem contato em aberto (ex.: tarefa copiada do CRM antigo)', async () => {
  const docs = ['48173025000113', '59028416000160'];
  for (const [i, d] of docs.entries()) {
    await importOrders(db, { source: 'rc2', historical: true, rows: [row({ ref: `rc2-${i}`, doc: d, name: `Oficina Aberta ${i}`, value: 50000 + i, date: '2025-01-10' })] });
  }
  const { rows: cs } = await db.query('SELECT id, document_norm FROM crm_customers WHERE document_norm = ANY($1)', [docs]);
  const busy = cs.find((c) => c.document_norm === docs[0]).id;
  const free = cs.find((c) => c.document_norm === docs[1]).id;
  await db.query(`INSERT INTO crm2.crm_tasks (customer_id, type, kind, title, assignee_role, due_at, status)
                  VALUES ($1, 'reconecta_e', 'contato', 'Tarefa antiga em aberto', 'posvenda', '2026-11-20', 'pendente')`, [busy]);
  await engine.setSetting(db, 'reconecta_daily_capacity', 100, 'admin');
  await engine.setSetting(db, 'reconecta_daily_capacity_comercial', 100, 'admin');
  const camp = await engine.createReconectaCampaign(db, { name: 'Reconecta contato aberto', minDays: 200 }, 'admin');
  await engine.selectReconectaDaily(db, camp.id, { date: '2026-12-08' }, 'admin');
  const st = async (cid) => (await db.query('SELECT status FROM crm2.crm_campaign_members WHERE campaign_id = $1 AND customer_id = $2', [camp.id, cid])).rows[0]?.status;
  assert.equal(await st(busy), 'fila', 'cliente com tarefa aberta fica na fila');
  assert.equal(await st(free), 'selecionado');
  await engine.setSetting(db, 'reconecta_daily_capacity', 5, 'admin');
  await engine.setSetting(db, 'reconecta_daily_capacity_comercial', 3, 'admin');
});

test('funis: venda perdida exige motivo e venda ganha exige pedido válido', async () => {
  const { id: cust } = await newCustomer(db, '50746577000115', 'Cliente Funil');
  const taskId = await engine.createManualTask(db, { customer_id: cust, title: 'Contato', due_at: new Date().toISOString() }, 'u1');
  await engine.completeTask(db, taskId, { result: 'oportunidade', need: { product: 'Scanner' } }, 'u1');
  const { rows: [lead] } = await db.query("SELECT id FROM crm_leads WHERE customer_id = $1 AND funnel_id = 'crm2-comercial'", [cust]);
  await assert.rejects(engine.moveOpportunity(db, lead.id, { stage_id: 'crm2-com-perdida' }, 'u1'), /motivo/);
  await assert.rejects(engine.moveOpportunity(db, lead.id, { stage_id: 'crm2-com-ganha' }, 'u1'), /pedido válido/);
  const { id: orderId } = await engine.registerOrder(db, { customer_id: cust, gross_value: 800, ordered_at: today }, 'u1');
  await engine.moveOpportunity(db, lead.id, { stage_id: 'crm2-com-ganha', order_id: orderId }, 'u1');
  const tr = await db.query('SELECT from_stage_id, to_stage_id, user_id FROM crm2.crm_stage_transitions WHERE lead_id = $1 ORDER BY id', [lead.id]);
  assert.deepEqual(tr.rows.at(-1), { from_stage_id: 'crm2-com-novo', to_stage_id: 'crm2-com-ganha', user_id: 'u1' });
});

test('mensagens: variáveis ausentes ficam visíveis e impedem o envio', async () => {
  const { id: cust } = await newCustomer(db, '76535764000143', 'Oficina Mensagem');
  const { id: orderId } = await engine.registerOrder(db, { customer_id: cust, gross_value: 100, ordered_at: today,
    items: [{ description: 'Elevador automotivo 4t', quantity: 1, total_value: 100 }] }, 'u1');
  const { rows: [t] } = await db.query("SELECT id FROM crm2.crm_tasks WHERE order_id = $1 AND type = 'posvenda:24h'", [orderId]);
  const opened = await engine.openTask(db, t.id, 'nathalia');
  assert.match(opened.message, /Olá, Oficina Mensagem!/);
  assert.ok(opened.missing_vars.includes('telefone_posvenda'));
  await assert.rejects(engine.markSent(db, t.id, { message: opened.message, userId: 'n' }), /variáveis/);
  await engine.setSetting(db, 'contacts', { telefone_posvenda: '(61) 90000-0000', nome_comercial: 'Lidiane' }, 'admin');
  const again = await engine.openTask(db, t.id, 'nathalia');
  assert.deepEqual(again.missing_vars, []);
  await engine.markSent(db, t.id, { message: again.message, userId: 'n' });
  const { rows: [after] } = await db.query('SELECT status FROM crm2.crm_tasks WHERE id = $1', [t.id]);
  assert.equal(after.status, 'aguardando_resposta');
});

test('ponte CRM antigo/Omie → 2.0: pedido novo gera régua, antigo fica histórico, cancelamento propaga', async () => {
  const { syncLegacy } = require(path.join(B, 'legacySync'));
  const { id: cid } = await newCustomer(db, '37291584000101', 'Oficina Ponte');
  const ins = (id, date, status = 'valido') => db.query(`
    INSERT INTO public.crm_orders (id, customer_id, origin, supplier, external_id, dedup_key, order_date, status, gross_amount, net_amount)
    VALUES ($1, $2, 'distribuicao', 'Athena', $1, $3, $4, $5, 2500, 2500)`, [id, cid, `ponte:${id}`, date, status]);
  await ins('ord_ponte_novo', today);
  await ins('ord_ponte_antigo', '2025-06-01');

  const r1 = await syncLegacy(db);
  assert.equal(r1.new_orders, 2);
  const { rows: os } = await db.query("SELECT id, is_historical, source FROM crm2.crm_orders WHERE id LIKE 'ord_ponte_%' ORDER BY id");
  assert.deepEqual(os.map((o) => [o.id, o.is_historical]), [['ord_ponte_antigo', true], ['ord_ponte_novo', false]]);
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = 'ord_ponte_novo' AND type LIKE '%24h'"), 1, 'régua do pedido novo');
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = 'ord_ponte_antigo'"), 0, 'sem régua retroativa');

  assert.equal((await syncLegacy(db)).new_orders, 0, 'rodar de novo não duplica');
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = 'ord_ponte_novo' AND type LIKE '%24h'"), 1);

  await db.query("UPDATE public.crm_orders SET status = 'cancelado' WHERE id = 'ord_ponte_novo'");
  const r3 = await syncLegacy(db);
  assert.equal(r3.updated_orders, 1);
  assert.equal(await count(db, "SELECT COUNT(*) FROM crm2.crm_orders WHERE id = 'ord_ponte_novo' AND status = 'cancelado'"), 1);
  assert.equal(await count(db, `SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = 'ord_ponte_novo' AND status = ANY($1)`, [engine.OPEN]), 0,
    'cancelamento no Omie cancela as tarefas do 2.0');
  assert.equal(await count(db, "SELECT COUNT(*) FROM public.crm_orders WHERE id LIKE 'ord_ponte_%'"), 2, 'antigo intacto');
});

test('cliente da Reconecta que volta a comprar: contato da Reconecta é encerrado e fica só a régua do pedido', async () => {
  const { syncLegacy } = require(path.join(B, 'legacySync'));
  const { id: cid } = await newCustomer(db, '26481937000150', 'Oficina Voltou a Comprar');
  await db.query(`INSERT INTO crm2.crm_tasks (customer_id, type, kind, title, assignee_role, due_at, status)
                  VALUES ($1, 'reconecta_e', 'contato', 'Reconecta herdada', 'posvenda', CURRENT_DATE, 'pendente')`, [cid]);
  await db.query(`INSERT INTO public.crm_orders (id, customer_id, origin, supplier, external_id, dedup_key, order_date, status, gross_amount, net_amount)
                  VALUES ('ord_volta', $1, 'distribuicao', 'Athena', 'ord_volta', 'volta:1', CURRENT_DATE, 'valido', 900, 900)`, [cid]);
  await syncLegacy(db);
  const { rows } = await db.query("SELECT status, result FROM crm2.crm_tasks WHERE customer_id = $1 AND type = 'reconecta_e'", [cid]);
  assert.equal(rows[0].status, 'cancelada');
  assert.match(rows[0].result, /voltou a comprar/);
  assert.ok(await count(db, "SELECT COUNT(*) FROM crm2.crm_tasks WHERE order_id = 'ord_volta' AND status = 'pendente'") > 0);
});
