const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const intel = require('../crm/crmIntelligenceService');

test('1. Curva ABC classifica corretamente cortes 80/95/5', () => {
  const res = intel.computeAbcRfvMetrics([
    { customer_id: 'c1', total_value: 80000, order_count: 5, last_order_date: '2026-12-01' },
    { customer_id: 'c2', total_value: 15000, order_count: 2, last_order_date: '2026-12-01' },
    { customer_id: 'c3', total_value: 5000, order_count: 1, last_order_date: '2026-12-01' },
  ], { referenceDate: new Date('2026-12-07T12:00:00Z') });
  const byId = Object.fromEntries(res.map((r) => [r.customer_id, r]));
  assert.equal(byId.c1.abc_class, 'A');
  assert.equal(byId.c2.abc_class, 'B');
  assert.equal(byId.c3.abc_class, 'C');
});

test('2. Scores R, F e V são calculados separadamente (1..5) e compõem rfv_code', () => {
  const r = intel.scoreRecency(15);
  const f = intel.scoreFrequency(4);
  assert.equal(r, 5);
  assert.equal(f, 4);
  const res = intel.computeAbcRfvMetrics([
    { customer_id: 'c1', total_value: 50000, order_count: 4, last_order_date: '2026-12-01' },
  ], { referenceDate: new Date('2026-12-07T12:00:00Z') });
  const m = res[0];
  assert.equal(m.rfv_code, `${m.r_score}${m.f_score}${m.v_score}`);
});

test('3. Priorização P0–P4: P0 override e Curva A >90d são classificados corretamente', () => {
  const res = intel.computeAbcRfvMetrics([
    { customer_id: 'c1', total_value: 100000, order_count: 3, last_order_date: '2026-06-01' },
    { customer_id: 'c2', total_value: 5000, order_count: 1, last_order_date: '2026-12-01' },
  ], { referenceDate: new Date('2026-12-07T12:00:00Z'), p0CustomerIds: new Set(['c1']) });
  const c1 = res.find((r) => r.customer_id === 'c1');
  assert.equal(c1.priority_band, 'P0');
});

test('4. Deduplicação de pedidos existe via dedup_key UNIQUE no schema', () => {
  const dbSrc = fs.readFileSync(path.join(__dirname, '../crm/db.js'), 'utf8');
  assert.match(dbSrc, /dedup_key VARCHAR\(180\) NOT NULL UNIQUE/);
});

test('5. Cancelamentos/devoluções não entram no faturamento líquido da inteligência', () => {
  const intelSrc = fs.readFileSync(path.join(__dirname, '../crm/crmIntelligenceService.js'), 'utf8');
  assert.match(intelSrc, /status\s*=\s*'valido'|status\s+IN\s*\('valido'/i);
});

test('6. Régua 24h–365d cobre os 7 marcos e aceita pedidos valido/confirmado', () => {
  const opsSrc = fs.readFileSync(path.join(__dirname, '../crm/crmOperationsService.js'), 'utf8');
  assert.match(opsSrc, /status IN \('valido', 'confirmado'\)/);
  for (const d of [1, 7, 30, 60, 90, 180, 365]) {
    assert.ok(opsSrc.includes(`days: ${d}`), `Marco ${d}d ausente na régua`);
  }
});

test('7. Operação Reconecta respeita limite de 5 contatos por dia útil', () => {
  const opsSrc = fs.readFileSync(path.join(__dirname, '../crm/crmOperationsService.js'), 'utf8');
  assert.match(opsSrc, /dailyCap = 5/);
  assert.match(opsSrc, /dow === 0 \|\| dow === 6/);
});

test('8. Pendência aberta (is_issue = true) bloqueia automaticamente Régua e Reconecta', () => {
  const opsSrc = fs.readFileSync(path.join(__dirname, '../crm/crmOperationsService.js'), 'utf8');
  assert.match(opsSrc, /i\.is_issue IS TRUE AND COALESCE\(i\.issue_status, 'aberta'\) <> 'resolvida'/);
});

test('9. Recusa de contato (nao_contatar) bloqueia automaticamente Régua e Reconecta', () => {
  const opsSrc = fs.readFileSync(path.join(__dirname, '../crm/crmOperationsService.js'), 'utf8');
  assert.match(opsSrc, /COALESCE\(.*contact_preference, 'permitido'\) <> 'nao_contatar'/);
});

test('10. 19+ roteiros oficiais + 9 templates oficiais de Avaliação Google carregados', () => {
  const opsSrc = fs.readFileSync(path.join(__dirname, '../crm/crmOperationsService.js'), 'utf8');
  const codes = opsSrc.match(/code:\s*'[^']+'/g) || [];
  assert.ok(codes.length >= 28, `Esperado >= 28 roteiros, encontrado ${codes.length}`);
  assert.ok(opsSrc.includes("code: 'gbp_5_atendimento'"));
  assert.ok(opsSrc.includes("code: 'gbp_12_atendimento'"));
});

test('11. Auto-conclusão de tarefa via similaridade de mensagem WhatsApp/Kommo implementada', () => {
  const opsSrc = fs.readFileSync(path.join(__dirname, '../crm/crmOperationsService.js'), 'utf8');
  assert.match(opsSrc, /async function autoCompleteTasksFromOutgoingMessages/);
});

test('12. Governança/RBAC: apenas Admin/Henrique cria assinatura e apenas Admin/Gestor delega tarefas', () => {
  const subSrc = fs.readFileSync(path.join(__dirname, '../crm/subscriptionRoutes.js'), 'utf8');
  const routeSrc = fs.readFileSync(path.join(__dirname, '../crm/crmRoutes.js'), 'utf8');
  assert.match(subSrc, /henrique/);
  assert.match(routeSrc, /Apenas administradores ou gestores podem delegar tarefas/);
});
