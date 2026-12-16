/**
 * Central de Tarefas (motor em uso) × Plano Diretor: necessidade → oportunidade no funil + tarefa da gestora,
 * conversão comercial, clientes reativados, vendas originadas no pós-vendas, Reconecta Nathalia × gestora
 * (estratégicos) e conciliação quando o cliente volta a comprar.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = ''; // nunca toca banco real: usuários da equipe caem no responsável padrão
process.env.SUPABASE_DB_URL = '';
delete process.env.CRM2_ENABLED;

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CRM = path.join(__dirname, '..', '..', 'backend', 'crm');
const { createTestDb } = require(path.join(CRM, 'v2', 'dev', 'testDb'));
let db;
let ops;
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  ops = require(path.join(CRM, 'crmOperationsService'));
});
test.after(async () => { await db.end(); });

async function customer(id, name, extra = {}) {
  await db.query(`INSERT INTO crm_customers (id, name, phone, abc_class, priority_band, rfv_v_total, rfv_r_days)
                  VALUES ($1,$2,'61999990000',$3,$4,$5,$6)`,
  [id, name, extra.abc || null, extra.band || null, extra.value || 0, extra.rdays || null]);
}
const order = (id, cid, date, value = 1000) => db.query(`
  INSERT INTO crm_orders (id, customer_id, origin, supplier, external_id, dedup_key, order_date, status, gross_amount, net_amount)
  VALUES ($1,$2,'distribuicao','Athena',$1,$1,$3,'valido',$4,$4)`, [id, cid, date, value]);

test('necessidade mapeada vira oportunidade, card no funil e tarefa para a gestora', async () => {
  await customer('cli_h1', 'Oficina Handoff');
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, title, due_date, assigned_to, status)
                  VALUES ('tsk_h1','cli_h1','regua_30d','regua','30 dias', CURRENT_DATE, 'nathalia@x', 'pendente')`);
  const opp = await ops.createHandoffOpportunity({
    customer_id: 'cli_h1', task_id: 'tsk_h1', funnel_slug: 'comercial_rep', desired_product: 'Elevador 4t',
    quantity: 2, expected_date: day(20), estimated_value: 32000, context: 'Quer trocar o elevador antigo', created_by: 'Nathália',
  });
  assert.equal(Number(opp.quantity), 2);
  assert.equal(Number(opp.estimated_value), 32000);
  assert.equal(opp.origin, 'handoff_pos_venda');
  const lead = (await db.query('SELECT * FROM crm_leads WHERE id = $1', [opp.lead_id])).rows[0];
  assert.ok(lead, 'card criado no funil');
  // Comercial Representação foi arquivado (15/12/2026): representação entra em Vendas marcada como tal
  assert.equal(lead.funnel_id, 'fun_comercial_dist');
  assert.equal(lead.sale_mode, 'representacao');
  assert.equal(lead.customer_id, 'cli_h1', 'vinculado ao cliente, sem criar cliente novo');
  assert.match(lead.notes, /quantidade 2/);
  const tg = (await db.query("SELECT * FROM crm_tasks WHERE opportunity_id = $1", [opp.id])).rows[0];
  assert.ok(tg, 'tarefa da gestora criada');
  assert.equal(tg.status, 'pendente');
  assert.equal((await db.query("SELECT status FROM crm_tasks WHERE id = 'tsk_h1'")).rows[0].status, 'concluida');
});

test('venda ganha no funil fecha a oportunidade e entra na conversão e nas vendas originadas no pós-vendas', async () => {
  const { rows: [opp] } = await db.query("SELECT * FROM crm_opportunities WHERE customer_id = 'cli_h1'");
  await order('ord_h1', 'cli_h1', day(0), 30500);
  await db.query("UPDATE crm_leads SET source_order_id = 'ord_h1' WHERE id = $1", [opp.lead_id]);
  await ops.syncOpportunityFromLead(opp.lead_id, { won: true });
  assert.equal((await db.query('SELECT status FROM crm_opportunities WHERE id = $1', [opp.id])).rows[0].status, 'ganha');
  assert.equal((await db.query("SELECT COUNT(*)::int n FROM crm_tasks WHERE opportunity_id = $1 AND status = 'pendente'", [opp.id])).rows[0].n, 0);

  await customer('cli_h2', 'Oficina Perdida');
  const o2 = await ops.createHandoffOpportunity({ customer_id: 'cli_h2', desired_product: 'Scanner', created_by: 'Nathália' });
  await ops.syncOpportunityFromLead(o2.lead_id, { lost: true, reason: 'preço' });

  const ind = await ops.getPlanoDiretorIndicators();
  assert.deepEqual(ind.conversion, { won: 1, lost: 1, closed: 2, pct: 50 });
  assert.equal(ind.postSaleOrigin.orders, 1);
  assert.equal(ind.postSaleOrigin.volume, 30500);
  assert.equal(ind.demand.open, 0);
});

test('demanda futura lista oportunidades abertas com quantidade, prazo, valor e responsável', async () => {
  await customer('cli_h3', 'Oficina Demanda');
  await ops.createHandoffOpportunity({ customer_id: 'cli_h3', desired_product: 'Balanceadora', quantity: 1, expected_date: day(5), estimated_value: 9000, created_by: 'Nathália' });
  const ind = await ops.getPlanoDiretorIndicators();
  assert.equal(ind.demand.open, 1);
  assert.equal(ind.demand.value, 9000);
  assert.equal(ind.demand.items[0].desired_product, 'Balanceadora');
  assert.ok(ind.demand.byOwner[0].owner);
  assert.equal(ind.alerts.find((a) => a.key === 'oportunidades_proximas').count, 1);
});

test('reativado: comprador antigo abordado pela Reconecta que volta a comprar; abordagem em aberto é conciliada', async () => {
  await customer('cli_r1', 'Oficina Sumida', { abc: 'B', band: 'P2' });
  await order('ord_r_old', 'cli_r1', day(-200), 5000);
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, title, due_date, assigned_to, status, dedup_key, created_at)
                  VALUES ('tsk_r1','cli_r1','reconecta_p2','reconecta','Reconecta', CURRENT_DATE - 3, 'nathalia@x', 'aguardando_resposta', 'rc:r1', NOW() - interval '3 days')`);
  await order('ord_r_new', 'cli_r1', day(0), 7000);
  await ops.generateReguaTasks();
  assert.equal((await db.query("SELECT status FROM crm_tasks WHERE id = 'tsk_r1'")).rows[0].status, 'cancelada');
  const ind = await ops.getPlanoDiretorIndicators();
  assert.equal(ind.reactivated.customers, 1);
  assert.equal(ind.reactivated.volume, 7000);
});

test('Reconecta: Curva A (estratégico) vai para a gestora, demais para a Nathalia; P3 entra na fila', async (t) => {
  const dow = new Date().getDay();
  if (dow === 0 || dow === 6) { t.skip('Reconecta só gera em dia útil'); return; }
  await customer('cli_ra', 'Oficina Estratégica', { abc: 'A', band: 'P1', value: 90000, rdays: 200 });
  await customer('cli_rc', 'Oficina Antiga', { abc: 'C', band: 'P3', value: 800, rdays: 400 });
  const r = await ops.generateReconectaTasks({ dailyCap: 5, gestoraCap: 5 });
  const who = async (cid) => (await db.query("SELECT assigned_to FROM crm_tasks WHERE customer_id = $1 AND task_category = 'reconecta' AND status = 'pendente'", [cid])).rows[0]?.assigned_to;
  assert.equal(await who('cli_ra'), 'athena.consultoria.automotiva@gmail.com', 'gestora assume o estratégico');
  assert.equal(await who('cli_rc'), 'admathenas2026@gmail.com', 'Nathalia aborda o P3');
  assert.ok(r.byQueue.gestora >= 1 && r.byQueue.nathalia >= 1);
  const again = await ops.generateReconectaTasks({ dailyCap: 5, gestoraCap: 5 });
  assert.equal((await db.query("SELECT COUNT(*)::int n FROM crm_tasks WHERE customer_id IN ('cli_ra','cli_rc') AND task_category = 'reconecta'")).rows[0].n, 2, 'não duplica');
  assert.equal(again.created, 0);
});

test('Reconecta: quem comprou no último ano está na régua oficial e não é abordado em dobro', async (t) => {
  const dow = new Date().getDay();
  if (dow === 0 || dow === 6) { t.skip('Reconecta só gera em dia útil'); return; }
  await customer('cli_regua', 'Oficina na Régua', { abc: 'C', band: 'P3', value: 900, rdays: 150 });
  await order('ord_regua', 'cli_regua', day(-150), 900); // venda do CRM (não importada), régua vai até 365 dias
  await customer('cli_hist', 'Oficina Só Histórico', { abc: 'C', band: 'P3', value: 700, rdays: 150 });
  await ops.generateReconectaTasks({ dailyCap: 10, gestoraCap: 0 });
  const n = async (cid) => (await db.query("SELECT COUNT(*)::int n FROM crm_tasks WHERE customer_id = $1 AND task_category = 'reconecta'", [cid])).rows[0].n;
  assert.equal(await n('cli_regua'), 0, 'régua oficial ativa: sem Reconecta');
  assert.equal(await n('cli_hist'), 1, 'comprador histórico entra na Reconecta');
});

test('limites da Reconecta e responsável pelos estratégicos vêm do painel de configurações', async (t) => {
  const settings = require(path.join(CRM, 'crmSettingsService'));
  await settings.updateSettings({ reconecta_cap_gestora: 0, reconecta_cap_nathalia: 7 }, 'Teste');
  const s = await settings.getSettings();
  assert.equal(s.reconecta_cap_gestora, 0);
  assert.equal(s.reconecta_cap_nathalia, 7);
  await assert.rejects(() => settings.updateSettings({ reconecta_cap_gestora: 'abc' }), /número/);
  assert.equal((await settings.updateSettings({ reconecta_cap_gestora: 999 })).reconecta_cap_gestora, 50, 'limite máximo');
  const dow = new Date().getDay();
  if (dow === 0 || dow === 6) { t.skip('Reconecta só gera em dia útil'); return; }
  await settings.updateSettings({ reconecta_cap_gestora: 3, reconecta_gestora_email: 'Gestora2@X.com', reconecta_gestora_name: 'Gestora 2' });
  await customer('cli_ra2', 'Oficina Estratégica 2', { abc: 'A', band: 'P1', value: 80000, rdays: 200 });
  await ops.generateReconectaTasks();
  const t2 = (await db.query("SELECT assigned_to, assigned_name FROM crm_tasks WHERE customer_id = 'cli_ra2' AND task_category = 'reconecta'")).rows[0];
  assert.equal(t2.assigned_to, 'gestora2@x.com');
  assert.equal(t2.assigned_name, 'Gestora 2');
  await settings.resetSetting('reconecta_gestora_email');
});

test('venda cruzada: quem tem elevador recebe sugestão de macaco e cavaletes que ainda não comprou', async () => {
  const cs = require(path.join(CRM, 'crmCrossSellService'));
  await customer('cli_x1', 'Oficina Parque');
  await order('ord_x1', 'cli_x1', day(-30), 20000);
  await db.query(`INSERT INTO crm_order_items (id, order_id, product_name, quantity, unit_price, total_price) VALUES
                  ('it_x1','ord_x1','Elevador Automotivo 4t Trifásico',1,18000,18000),
                  ('it_x2','ord_x1','Cavalete de Segurança 3t',1,2000,2000)`);
  const r = await cs.getCrossSellForCustomer('cli_x1');
  assert.equal(r.blocked, null);
  const el = r.suggestions.find((x) => x.base === 'Elevador');
  assert.deepEqual(el.ofertas, ['Macaco de transmissão'], 'cavalete já comprado não é sugerido');
  assert.equal(el.evidence, 'comprou');
  // necessidade em aberto para o macaco tira a sugestão
  await ops.createHandoffOpportunity({ customer_id: 'cli_x1', desired_product: 'Macaco de transmissão 500kg', created_by: 'Nathália' });
  assert.equal((await cs.getCrossSellForCustomer('cli_x1')).suggestions.find((x) => x.base === 'Elevador'), undefined);
  // pendência aberta bloqueia oferta
  await db.query(`INSERT INTO crm_interactions (id, customer_id, author_name, channel, summary, is_issue, issue_status, occurred_at)
                  VALUES ('int_x1','cli_r1','T','whatsapp','problema',true,'aberta',NOW())`);
  assert.match((await cs.getCrossSellForCustomer('cli_r1')).blocked || '', /Pendência/);
  const list = await cs.listCrossSell();
  assert.ok(Array.isArray(list.items));
});

test('avisos: transferência, vencimento hoje e atraso, sem repetir no mesmo dia', async () => {
  const nt = require(path.join(CRM, 'crmNotificationService'));
  await customer('cli_n1', 'Oficina Aviso');
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, title, due_date, assigned_to, status) VALUES
                  ('tsk_n1','cli_n1','manual','manual','Ligar hoje', (NOW() AT TIME ZONE 'America/Sao_Paulo')::date, 'pessoa@x.com', 'pendente'),
                  ('tsk_n2','cli_n1','manual','manual','Atrasada', (NOW() AT TIME ZONE 'America/Sao_Paulo')::date - 2, 'pessoa@x.com', 'pendente')`);
  await nt.notifyTransfer({ id: 'tsk_n1', assigned_to: 'pessoa@x.com', title: 'Ligar hoje' }, 'Gestora', 'gestora@x.com');
  assert.equal(await nt.notifyTransfer({ id: 'tsk_n1', assigned_to: 'pessoa@x.com', title: 'x' }, 'Pessoa', 'pessoa@x.com'), null, 'assumir para si não avisa');
  const l1 = await nt.listNotifications('pessoa@x.com');
  assert.deepEqual(l1.map((n) => n.kind).sort(), ['atraso', 'transferencia', 'vencimento']);
  await nt.listNotifications('pessoa@x.com');
  assert.equal((await nt.listNotifications('PESSOA@x.com')).length, 3, 'não repete no mesmo dia');
  assert.equal(await nt.markRead('pessoa@x.com'), 3);
  assert.equal(await nt.markRead('outra@x.com'), 0);
});

test('indicadores aceitam filtro de período, modalidade e fornecedor', async () => {
  const all = await ops.getDashboardOverview({ isAdmin: true, filters: {} });
  const rep = await ops.getDashboardOverview({ isAdmin: true, filters: { modality: 'representacao' } });
  const future = await ops.getDashboardOverview({ isAdmin: true, filters: { from: day(400), to: day(500) } });
  assert.ok(all.financials.totalOrders > 0);
  assert.equal(rep.financials.totalOrders, 0, 'nenhum pedido de representação nos dados de teste');
  assert.equal(future.financials.totalVolume, 0);
  assert.equal(future.planoDiretor.conversion.pct, null, 'sem dados no período: mostra ausência, sem dividir por zero');
  assert.equal(rep.planoDiretor.demand.items.every((i) => i), true);
  assert.deepEqual(rep.filters, { from: null, to: null, modality: 'representacao', supplier: null, owner: null });
  const member = await ops.getDashboardOverview({ isAdmin: false, userEmail: 'x@x', filters: { modality: 'representacao' } });
  assert.equal(member.planoDiretor, null, 'membro da equipe não vê indicadores gerenciais');
});

test('régua: 30, 60, 90 e 180 dias vão para a gestora; os demais passos, para a Nathalia', async () => {
  await customer('cli_g1', 'Oficina Régua');
  await order('ord_g1', 'cli_g1', day(-30), 3000);
  await db.query("UPDATE crm_orders SET delivery_date = $2 WHERE id = $1", ['ord_g1', day(-25)]);
  // Régua uma etapa por vez (16/12/2026): a de 30 dias só nasce depois da 24h e da de 3 dias fechadas
  const fechar = (code, when) => db.query(
    "UPDATE crm_tasks SET status = 'concluida', completed_at = $2 WHERE order_id = 'ord_g1' AND task_type = $1", [code, when]);
  await ops.generateReguaTasks();
  await fechar('regua_24h', day(-29));
  await ops.generateReguaTasks();
  await fechar('regua_3d', day(-27));
  await ops.generateReguaTasks();
  const { rows } = await db.query("SELECT task_type, assigned_to FROM crm_tasks WHERE order_id = 'ord_g1'");
  const by = Object.fromEntries(rows.map((r) => [r.task_type, r.assigned_to]));
  assert.equal(by.regua_30d, 'athena.consultoria.automotiva@gmail.com', '30 dias é da gestora');
  for (const k of Object.keys(by).filter((k) => !['regua_30d', 'regua_60d', 'regua_90d', 'regua_180d'].includes(k))) {
    assert.equal(by[k], 'admathenas2026@gmail.com', `${k} é da Nathalia`);
  }
});

test('Reconecta: 2ª tentativa e acompanhamentos ficam com quem abordou (estratégico continua com a gestora)', async () => {
  await customer('cli_s1', 'Oficina Estratégica 3', { abc: 'A', band: 'P1' });
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, title, due_date, assigned_to, assigned_name, status)
                  VALUES ('tsk_s1','cli_s1','reconecta_p1','reconecta','Reconecta', CURRENT_DATE, 'gestora@x.com', 'Gestora', 'pendente')`);
  await ops.updateTask('tsk_s1', { status: 'concluida', result_type: 'sem_resposta', outcome: 'Sem resposta' }, 'Gestora');
  const d7 = (await db.query("SELECT assigned_to FROM crm_tasks WHERE customer_id = 'cli_s1' AND task_type = 'reconecta_d7'")).rows[0];
  assert.equal(d7.assigned_to, 'gestora@x.com');
});

test('Central: filtros de vencimento, cliente e campanha; atrasadas e P0 primeiro', async () => {
  await customer('cli_f1', 'Borracharia Filtro');
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, campaign, title, due_date, assigned_to, priority, status) VALUES
    ('tsk_f_late','cli_f1','manual','manual','Operação Reconecta','Atrasada', CURRENT_DATE - 5, 'f@x.com', 'P3', 'pendente'),
    ('tsk_f_p1','cli_f1','manual','manual',NULL,'Hoje P1', CURRENT_DATE, 'f@x.com', 'P1', 'pendente'),
    ('tsk_f_fut','cli_f1','manual','manual',NULL,'Futura', CURRENT_DATE + 10, 'f@x.com', 'P1', 'reagendada')`);
  const all = await ops.listTasks({ assignedTo: 'f@x.com' });
  assert.equal(all[0].id, 'tsk_f_late', 'atrasada vem antes da P1 de hoje');
  assert.ok(all.some((t) => t.id === 'tsk_f_fut'), 'reagendada continua na fila ativa');
  assert.deepEqual((await ops.listTasks({ assignedTo: 'f@x.com', due: 'atrasadas' })).map((t) => t.id), ['tsk_f_late']);
  assert.deepEqual((await ops.listTasks({ assignedTo: 'f@x.com', due: 'futuras' })).map((t) => t.id), ['tsk_f_fut']);
  assert.deepEqual((await ops.listTasks({ assignedTo: 'f@x.com', campaign: 'Operação Reconecta' })).map((t) => t.id), ['tsk_f_late']);
  assert.equal((await ops.listTasks({ search: 'Borracharia' })).length, 3);
  assert.equal((await ops.listTasks({ search: '99990000' })).length > 0, true, 'busca por telefone');
  const sum = await ops.getTaskSummary({ assignedTo: 'f@x.com' });
  assert.equal(sum.atrasadas, 1);
});

test('próxima ação com data vira tarefa do mesmo responsável; sem texto é recusada', async () => {
  await db.query(`INSERT INTO crm_tasks (id, customer_id, task_type, task_category, title, due_date, assigned_to, assigned_name, status)
                  VALUES ('tsk_pa','cli_f1','regua_45d','regua','45 dias', CURRENT_DATE, 'f@x.com', 'F', 'pendente')`);
  await assert.rejects(() => ops.updateTask('tsk_pa', { status: 'concluida', follow_up_date: day(3) }), /próxima ação/);
  await ops.updateTask('tsk_pa', { status: 'concluida', outcome: 'Cliente respondeu', next_action: 'Enviar catálogo', follow_up_date: day(3) });
  const f = (await db.query("SELECT * FROM crm_tasks WHERE dedup_key = 'proxima_acao:tsk_pa'")).rows[0];
  assert.equal(f.title, 'Enviar catálogo');
  assert.equal(f.assigned_to, 'f@x.com');
  assert.equal(String(f.due_date.toISOString ? f.due_date.toISOString() : f.due_date).slice(0, 10), day(3));
});

test('Kanban mostra próxima tarefa; base filtra por necessidade; ficha traz pós-venda e necessidades', async () => {
  const crm = require(path.join(CRM, 'crmService'));
  const { rows: [opp] } = await db.query("SELECT * FROM crm_opportunities WHERE customer_id = 'cli_h3'");
  const leads = await crm.listLeads({ funnelId: 'fun_comercial_dist' });
  const card = leads.find((l) => l.id === opp.lead_id);
  assert.ok(card.next_task, 'card com próxima tarefa');
  assert.match(card.next_task.title, /Balanceadora/);
  const cs = require(path.join(CRM, 'crmCrossSellService'));
  const rel = await cs.getCustomerRelationship('cli_h3');
  assert.equal(rel.opportunities[0].desired_product, 'Balanceadora');
  assert.ok(rel.nextTask);
  // O banco de teste não tem a extensão unaccent da produção: versão simples só para o teste
  await db.query("CREATE OR REPLACE FUNCTION unaccent(text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT $1'");
  const withNeed = await crm.listCustomers({ needType: 'com_necessidade', limit: 200 }).catch((e) => ({ error: e.message }));
  assert.equal(withNeed.error, undefined, `listCustomers: ${withNeed.error}`);
  {
    const ids = (withNeed.data || withNeed.customers || withNeed.rows || []).map((c) => c.id);
    assert.ok(ids.includes('cli_h3'));
    assert.ok(!ids.includes('cli_f1'));
  }
});

test('indicadores: execução operacional e filtro por responsável; alertas levam à lista filtrada', async () => {
  const ind = await ops.getPlanoDiretorIndicators({ filters: {} });
  assert.ok(ind.execution.planned >= 1);
  assert.ok(ind.execution.overdue >= 1);
  assert.equal(typeof ind.execution.responses, 'number');
  const own = await ops.getPlanoDiretorIndicators({ filters: { owner: 'ninguem@x.com' } });
  assert.equal(own.execution.planned, 0);
  assert.equal(own.demand.open, 0);
  assert.deepEqual(ind.alerts.find((a) => a.key === 'tarefas_vencidas').preset, { dueFilter: 'atrasadas' });
});

test('IA sugere regras de venda cruzada; só entram quando aceitas; recusadas não voltam', async () => {
  const ai = require(path.join(CRM, 'crmCrossSellAiService'));
  const st = require(path.join(CRM, 'crmSettingsService'));
  await db.query(`INSERT INTO crm_equipments (id, name) VALUES ('eq_1','Balanceadora Pneus 26'), ('eq_2','Desmontadora Automática'), ('eq_3','Calibrador de Pneus Digital')`);
  let calls = 0;
  ai._setAiCaller(async ({ userPrompt }) => {
    calls += 1;
    assert.doesNotMatch(userPrompt, /R\$|preço/i, 'nada de preço para a IA');
    return JSON.stringify({ sugestoes: [
      { base: 'Desmontadora', palavras: ['desmontadora'], ofertas: [{ nome: 'Calibrador de pneus', palavras: ['calibrador'] }], motivo: 'Quem desmonta pneu calibra depois.' },
      { base: 'Desmontadora', palavras: ['desmontadora'], ofertas: [{ nome: 'Produto inventado', palavras: ['teletransportador'] }], motivo: 'x' },
    ] });
  });
  st._clearCache();
  const r = await ai.generateSuggestions({ actor: 'Gestora' });
  assert.equal(r.created, 1, 'produto que a Athena não vende é descartado');
  let s = await st.getSettings();
  assert.equal(s.cross_sell_suggestions.length, 1);
  assert.ok(!s.cross_sell_rules.some((x) => x.base === 'Desmontadora'), 'sugestão não vira regra sozinha');

  // aceitar com edição
  s = await ai.acceptSuggestion(s.cross_sell_suggestions[0].id, {
    base: 'Desmontadora de pneus', palavras: ['desmontadora'], ofertas: [{ nome: 'Calibrador digital', palavras: ['calibrador'] }],
  }, 'Gestora');
  assert.ok(s.cross_sell_rules.some((x) => x.base === 'Desmontadora de pneus' && x.ofertas[0].nome === 'Calibrador digital'));
  assert.equal(s.cross_sell_suggestions.length, 0);
  assert.ok(s.cross_sell_rules.some((x) => x.base === 'Elevador'), 'regras do Plano continuam');

  // recusar: não volta
  ai._setAiCaller(async () => JSON.stringify({ sugestoes: [
    { base: 'Balanceadora', palavras: ['balanceadora'], ofertas: [{ nome: 'Desmontadora', palavras: ['desmontadora'] }], motivo: 'y' },
  ] }));
  await ai.generateSuggestions({});
  s = await st.getSettings();
  s = await ai.rejectSuggestion(s.cross_sell_suggestions[0].id, 'Gestora');
  assert.equal((await ai.generateSuggestions({})).created, 0, 'recusada não é sugerida de novo');

  // rodada automática respeita o intervalo e o liga/desliga
  assert.equal((await ai.generateSuggestions({ auto: true })).skipped, 'intervalo');
  await st.updateSettings({ cross_sell_ai_auto: false });
  assert.equal((await ai.generateSuggestions({ auto: true })).skipped, 'desligado');
  await st.updateSettings({ cross_sell_suggestions: [{ id: 'x' }] });
  assert.equal((await st.getSettings()).cross_sell_suggestions.length, 0, 'painel não escreve as sugestões direto');
  assert.ok(calls >= 1);
});

test('régua: venda da planilha ganha só o próximo contato de 30 a 90 dias, sem 24h/3 dias atrasados', async () => {
  await db.query(`INSERT INTO crm_import_batches (id, source_file) VALUES ('lote_regua', 'planilha.xlsx') ON CONFLICT DO NOTHING`);
  const imported = (id, cid, date) => db.query(`
    INSERT INTO crm_orders (id, customer_id, origin, supplier, external_id, dedup_key, order_date, status, gross_amount, net_amount, import_batch_id)
    VALUES ($1,$2,'distribuicao','Athena',$1,$1,$3,'valido',1000,1000,'lote_regua')`, [id, cid, date]);
  await customer('cli_pl32', 'Planilha 32 dias');
  await imported('ord_pl32', 'cli_pl32', day(-32));
  await customer('cli_pl62', 'Planilha 62 dias');
  await imported('ord_pl62', 'cli_pl62', day(-62));
  await customer('cli_pl10', 'Planilha 10 dias');
  await imported('ord_pl10', 'cli_pl10', day(-10));
  await customer('cli_pl200', 'Planilha 200 dias');
  await imported('ord_pl200', 'cli_pl200', day(-200));
  await ops.generateReguaTasks();
  const tipos = async (cid) => (await db.query(`SELECT task_type FROM crm_tasks WHERE customer_id = $1 AND task_category = 'regua' ORDER BY task_type`, [cid])).rows.map((r) => r.task_type);
  assert.deepEqual(await tipos('cli_pl32'), ['regua_30d'], 'venceu há 2 dias: entra');
  assert.deepEqual(await tipos('cli_pl62'), ['regua_60d'], 'só o contato de 60 dias, não o de 30 (vencido há 32 dias)');
  assert.deepEqual(await tipos('cli_pl10'), [], 'nada de 24h, 3 dias ou confirmar entrega para venda importada');
  assert.deepEqual(await tipos('cli_pl200'), [], 'depois de 90 dias é a Reconecta');
});
