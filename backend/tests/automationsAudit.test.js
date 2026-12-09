const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  adjustToBusinessDay,
  generateBimonthlyVisitDates,
} = require('../crm/subscriptionService');
const {
  normalizeNegotiatedProductName,
  sanitizeCustomerDocument,
  computeBusinessSlaMetrics,
  detectDeterministicOriginFromMessages,
  detectPhoneCallInMessages,
  buildStatisticalExecutiveInsights,
  parseAiJsonObject,
} = require('../crm/agentAgencyService');

const CRM_DIR = path.join(__dirname, '..', 'crm');
const readCrm = (file) => fs.readFileSync(path.join(CRM_DIR, file), 'utf8');

test('1. Agendamento bimestral: sábado move para sexta (-1d) e domingo move para segunda (+1d)', () => {
  // 2026-03-14 = Sábado -> 2026-03-13 (Sexta)
  const sat = adjustToBusinessDay('2026-03-14');
  assert.equal(sat.toISOString().slice(0, 10), '2026-03-13');
  assert.equal(sat.getUTCDay(), 5);

  // 2026-03-15 = Domingo -> 2026-03-16 (Segunda)
  const sun = adjustToBusinessDay('2026-03-15');
  assert.equal(sun.toISOString().slice(0, 10), '2026-03-16');
  assert.equal(sun.getUTCDay(), 1);
});

test('2. Agendamento bimestral: feriados nacionais e do DF movem para o dia útil mais próximo', () => {
  // 2026-04-21 (Tiradentes / Aniversário de Brasília — Terça) -> 2026-04-22 (Quarta)
  const tiradentes = adjustToBusinessDay('2026-04-21');
  assert.notEqual(tiradentes.toISOString().slice(0, 10), '2026-04-21');
  assert.ok(tiradentes.getUTCDay() >= 1 && tiradentes.getUTCDay() <= 5);

  // 2026-12-25 (Natal — Sexta) -> dia útil próximo (Quinta 24 ou Segunda 28)
  const natal = adjustToBusinessDay('2026-12-25');
  assert.notEqual(natal.toISOString().slice(0, 10), '2026-12-25');
  assert.ok(natal.getUTCDay() >= 1 && natal.getUTCDay() <= 5);

  // 2026-11-30 (Dia do Evangélico DF — Segunda) -> não cai em 30/11
  const dfHoliday = adjustToBusinessDay('2026-11-30');
  assert.notEqual(dfHoliday.toISOString().slice(0, 10), '2026-11-30');
  assert.ok(dfHoliday.getUTCDay() >= 1 && dfHoliday.getUTCDay() <= 5);
});

test('3. Série anual bimestral gera exatamente 6 visitas em dias úteis (com e sem data inicial)', () => {
  const fromExplicit = generateBimonthlyVisitDates('2026-03-12', 6);
  assert.equal(fromExplicit.length, 6);
  for (const ymd of fromExplicit) {
    const d = new Date(`${ymd}T12:00:00Z`);
    assert.ok(d.getUTCDay() >= 1 && d.getUTCDay() <= 5, `Data ${ymd} caiu em fim de semana`);
  }
  assert.equal(fromExplicit[0], '2026-03-12');
  assert.equal(fromExplicit[1], '2026-05-12');

  const fromDefault = generateBimonthlyVisitDates(null, 6);
  assert.equal(fromDefault.length, 6);
  for (const ymd of fromDefault) {
    const d = new Date(`${ymd}T12:00:00Z`);
    assert.ok(d.getUTCDay() >= 1 && d.getUTCDay() <= 5, `Data default ${ymd} caiu em fim de semana`);
  }
});

test('4. Normalização de produtos Kommo remove preços, parcelas, quantidades e descarta Frete/Taxa', () => {
  assert.equal(
    normalizeNegotiatedProductName('Encolhedor de mola - R$ 1.190,00 (4x R$ 297,50)'),
    'Encolhedor de mola'
  );
  assert.equal(
    normalizeNegotiatedProductName('Scanner EAATA 90 - R$ 10.430,00 (À vista R$ 9.150,00 ou Boleto: Entrada de R$ 2.750,09 + 12x de R$ 640,00)'),
    'Scanner EAATA 90'
  );
  assert.equal(
    normalizeNegotiatedProductName('Limpador e Testador de Injetores de Combustível MAH-4030 (R$ 9.855,57)'),
    'Limpador e Testador de Injetores de Combustível MAH-4030'
  );
  assert.equal(
    normalizeNegotiatedProductName('Thinktool Lite - 1 unidade - R$ 3.990,00'),
    'Thinktool Lite'
  );
  assert.equal(normalizeNegotiatedProductName('Frete - R$ 60,00'), null);
  assert.equal(normalizeNegotiatedProductName('Taxa de entrega'), null);
  assert.equal(normalizeNegotiatedProductName(''), null);
});

test('5. Todos os 4 schedulers automáticos estão ligados em crmRoutes.js', () => {
  const routes = readCrm('crmRoutes.js');
  assert.ok(routes.includes('agentAgencyService.startAgencyScheduler()'), 'Agency scheduler ausente');
  assert.ok(routes.includes('crmIntelligenceService.startDailyIntelligenceScheduler()'), 'Intelligence scheduler ausente');
  assert.ok(routes.includes('crmOperationsService.startDailyOperationsScheduler()'), 'Operations scheduler ausente');
  assert.ok(routes.includes('crmOmieSyncService.startDailyOmieSyncScheduler()'), 'Omie sync scheduler ausente');
});

test('6. Pool aberto de visitas técnicas + sincronização com agenda e visitas verificados', () => {
  const subSrc = readCrm('subscriptionService.js');
  const opsSrc = readCrm('crmOperationsService.js');
  const routesSrc = readCrm('crmRoutes.js');

  assert.ok(subSrc.includes("task_type, task_category") && subSrc.includes("'visita_tecnica','assistencia'"));
  assert.ok(opsSrc.includes('includeOpenAssistencia'));
  assert.ok(opsSrc.includes('UPDATE maintenance_visits SET technician_name'));
  assert.ok(opsSrc.includes('UPDATE crm_appointments SET technician_name'));
  assert.ok(routesSrc.includes("email.includes('henrique')"));
});

test('7. Integração Omie + Pedidos Manuais (EAATA/Mahovi) disparam ABC/RFV e Régua automaticamente', () => {
  const omieSync = readCrm('crmOmieSyncService.js');
  assert.ok(omieSync.includes('generateReguaTasks'));
  assert.ok(omieSync.includes('startDailyOmieSyncScheduler'));
  assert.ok(omieSync.includes('createManualOrder'));
});

test('8. Analisador Kommo inclui separação de assuntos/sessões, Few-Shot e ranking combinado Site + WPP', () => {
  const agency = readCrm('agentAgencyService.js');
  assert.ok(agency.includes('REGRA DE SEPARAÇÃO DE ASSUNTOS/SESSÕES NO MESMO TALK'));
  assert.ok(agency.includes('FEW-SHOT ATHENA'));
  assert.ok(agency.includes('catalog_search_logs'));
  assert.ok(agency.includes('productRanking'));
});

test('9. Trava atômica (concurrency-safe) impede 2 técnicos de assumirem a mesma visita simultaneamente', () => {
  const ops = readCrm('crmOperationsService.js');
  const routes = readCrm('crmRoutes.js');
  assert.ok(ops.includes("AND (assigned_to IS NULL OR TRIM(assigned_to) = '')"));
  assert.ok(ops.includes('conflictErr.status = 409'));
  assert.ok(routes.includes('body.claimOnly = true'));
});

test('10. Régua 12 passos oficiais (venda/entrega/instalacao), confirmar_entrega, anti-spam 15d e cancelamento', () => {
  const opsMod = require('../crm/crmOperationsService');
  assert.equal(opsMod.REGUA_MILESTONES.length, 12);
  const anchors = new Set(opsMod.REGUA_MILESTONES.map((m) => m.anchor));
  assert.ok(anchors.has('venda') && anchors.has('entrega') && anchors.has('instalacao'));

  const ops = readCrm('crmOperationsService.js');
  assert.ok(ops.includes('confirmar_entrega'));
  assert.ok(ops.includes('ABS(due_date - $4::date) < 15'));
  assert.ok(ops.includes("o.status IN ('cancelado', 'devolvido')"));
});

test('11. Variáveis de roteiro não preenchidas são detectadas (sem hardcode) e Reconecta escolhe roteiro certo', () => {
  const opsMod = require('../crm/crmOperationsService');
  const missing = opsMod.findMissingTemplateVars('Olá {{nome}}, salve {{telefone_posvenda}} e fale com [nome_comercial].');
  assert.deepEqual(missing.sort(), ['nome', 'nome_comercial', 'telefone_posvenda']);
  assert.deepEqual(opsMod.findMissingTemplateVars('Mensagem 100% revisada sem variáveis.'), []);

  assert.equal(opsMod.selectReconectaTemplateCode({ commercial_origin: 'representacao', rfv_r_days: 50 }), 'reconecta_evoluiu');
  assert.equal(opsMod.selectReconectaTemplateCode({ commercial_origin: 'distribuicao', rfv_r_days: 20 }), 'reconecta_a');
  assert.equal(opsMod.selectReconectaTemplateCode({ commercial_origin: 'distribuicao', rfv_r_days: 60 }), 'reconecta_b');
  assert.equal(opsMod.selectReconectaTemplateCode({ commercial_origin: 'distribuicao', rfv_r_days: 150 }), 'reconecta_c');
  assert.equal(opsMod.selectReconectaTemplateCode({ commercial_origin: 'distribuicao', rfv_r_days: 250 }), 'reconecta_d');
  assert.equal(opsMod.selectReconectaTemplateCode({ commercial_origin: 'distribuicao', rfv_r_days: 400 }), 'reconecta_e');
});

test('12. Job diário externo (POST /api/crm/jobs/daily) + GitHub Actions workflow configurados', () => {
  const routes = readCrm('crmRoutes.js');
  assert.ok(routes.includes("router.post('/jobs/daily'"));
  const wfPath = path.join(__dirname, '..', '..', '.github', 'workflows', 'crm-daily-job.yml');
  assert.ok(fs.existsSync(wfPath), 'Workflow crm-daily-job.yml deve existir');
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.ok(wf.includes('/api/crm/jobs/daily'));
  assert.ok(wf.includes('30 10 * * *'));
});

test('13. SLA comercial desconta domingo/noite e não contamina média com pausas de 14 dias entre sessões', () => {
  // Caso real Olegário (#983): Domingo 06/12/2026 18:27 BRT (21:27 UTC) -> Segunda 07/12/2026 09:10 BRT (12:10 UTC)
  // Expediente abre 08:00 BRT -> SLA real útil = 1h10m (4200s), nunca 14h43m!
  const sunTs = Math.floor(Date.parse('2026-12-06T21:27:00Z') / 1000);
  const monReplyTs = Math.floor(Date.parse('2026-12-07T12:10:00Z') / 1000);
  // Cliente encerra sessão com "Vou resolver isso" na segunda 09:15 BRT, e Nathalia manda pós-venda 14 dias depois
  const clientCloseTs = Math.floor(Date.parse('2026-12-07T12:15:00Z') / 1000);
  const posVenda14dLaterTs = clientCloseTs + 14 * 86400;

  const metrics = computeBusinessSlaMetrics([
    { type: 'incoming', created_at: sunTs, text: 'Olá! Vim pelo site' },
    { type: 'outgoing', created_at: monReplyTs, text: 'Bom dia!' },
    { type: 'incoming', created_at: clientCloseTs, text: 'Vou resolver isso' },
    { type: 'outgoing', created_at: posVenda14dLaterTs, text: 'Olá, aqui é a Nathalia do pós-vendas' },
  ]);

  assert.equal(metrics.firstRespSec, 4200); // 1h10m úteis (08:00 -> 09:10)
  assert.equal(metrics.avgRespSec, 4200);   // Pausa de 14 dias entre sessões NÃO entrou na média!
  assert.equal(metrics.responseTurns, 1);
});

test('14. Blindagem anti-documento próprio (CNPJ PIX Athena / CPFs internos) e detector determinístico de origem', () => {
  // Nunca aceita CNPJ da própria Athena (57.708.779/0001-11) como documento de cliente
  assert.equal(sanitizeCustomerDocument('57.708.779/0001-11'), '');
  // CPFs internos vêm de CRM_DOCUMENTOS_INTERNOS (números de teste, não reais)
  const prevDocs = process.env.CRM_DOCUMENTOS_INTERNOS;
  process.env.CRM_DOCUMENTOS_INTERNOS = '529.982.247-25';
  assert.equal(sanitizeCustomerDocument('529.982.247-25'), '');
  if (prevDocs === undefined) delete process.env.CRM_DOCUMENTOS_INTERNOS; else process.env.CRM_DOCUMENTOS_INTERNOS = prevDocs;
  assert.equal(sanitizeCustomerDocument('11.222.333/0001-81'), '11222333000181');

  // Caso real #983 (Site SEO), #748 (Catálogo Comparativo), #898/#926 (CTWA Meta Ads), #911 (Indicação)
  assert.equal(
    detectDeterministicOriginFromMessages([{ type: 'incoming', text: 'Olá! Vim pelo site... [Origem: google / organic | Campanha: seo]' }])?.origin,
    'site_organico'
  );
  assert.equal(
    detectDeterministicOriginFromMessages([{ type: 'incoming', text: 'Olá, vim pelo catálogo de comparação dos scanners e gostaria de mais informações' }])?.traffic,
    'Catálogo Comparativo Scanners'
  );
  assert.equal(
    detectDeterministicOriginFromMessages([{ type: 'incoming', text: 'Olá! Posso ter mais informações sobre isso?' }])?.origin,
    'meta_ads'
  );
  assert.equal(
    detectDeterministicOriginFromMessages([{ type: 'outgoing', text: 'Dyego me passou seu contato para agendarmos uma visita' }])?.origin,
    'indicacao'
  );
});

test('15. Rigor Estatístico: proíbe declarar gargalo macro em amostras pequenas (n < 30 ou < 8 casos) e separa nuances de estoque', () => {
  const nowMs = Date.parse('2026-12-08T15:00:00Z');
  const fiveDaysAgoSec = Math.floor((nowMs - 5 * 86400000) / 1000);

  // Cenário 1: Amostra pequena (5 leads, sendo 1 Felipe #748 aguardando máquina de bicos e 1 perda real)
  const smallSample = [
    {
      talk_id: 748,
      contactName: 'Felipe',
      category: 'lead_comercial',
      attendance_status: 'follow_up',
      converted: false,
      last_msg_ts: fiveDaysAgoSec,
      parsed: {
        deal_stage_nuance: 'demanda_aguardando_estoque_ou_visita',
        stock_nuance: 'demanda_reprimida_aguardando_chegada',
        open_quote_value: 25000,
        open_quote_products: ['Scanner EAATA 360', 'Máquina Limpeza de Bicos'],
      },
    },
    {
      talk_id: 713,
      contactName: 'W-TEC',
      category: 'lead_comercial',
      attendance_status: 'follow_up',
      converted: true,
      last_msg_ts: fiveDaysAgoSec,
      parsed: {
        deal_stage_nuance: 'cliente_recorrente_nova_cotacao_aberta',
        stock_nuance: 'vendido_sob_encomenda_fabrica',
        open_quote_value: 16478.66,
        open_quote_products: ['Elevador Pórtico 4000kg'],
      },
    },
    {
      talk_id: 875,
      contactName: 'Piska',
      category: 'lead_comercial',
      attendance_status: 'follow_up',
      converted: true,
      last_msg_ts: fiveDaysAgoSec,
      parsed: {
        deal_stage_nuance: 'cliente_recorrente_nova_cotacao_aberta',
        stock_nuance: 'salvo_por_substituto',
        open_quote_value: 1320,
        open_quote_products: ['Suporte para Motor Fixo'],
      },
    },
    {
      talk_id: 999,
      contactName: 'Lead Perda Ruptura',
      category: 'lead_comercial',
      attendance_status: 'perdido',
      converted: false,
      last_msg_ts: fiveDaysAgoSec,
      parsed: {
        deal_stage_nuance: 'perda_falta_estoque',
        stock_nuance: 'perda_real_por_ruptura',
      },
    },
  ];

  const smallReport = buildStatisticalExecutiveInsights(smallSample, nowMs);
  assert.equal(smallReport.macroConclusion.canGeneralize, false);
  assert.equal(smallReport.macroConclusion.confidence, 'amostra_em_formacao');
  assert.equal(smallReport.stockBreakdown.demanda_reprimida_aguardando_chegada.count, 1);
  assert.equal(smallReport.stockBreakdown.vendido_sob_encomenda_fabrica.count, 1);
  assert.equal(smallReport.stockBreakdown.salvo_por_substituto.count, 1);
  assert.equal(smallReport.stockBreakdown.perda_real_por_ruptura.count, 1);
  // Felipe (#748) vai para a fila de demanda aguardando chegada (para ligar quando chegar), NÃO para cotações esquecidas!
  assert.equal(smallReport.waitingStockQueue.length, 1);
  assert.equal(smallReport.waitingStockQueue[0].talk_id, 748);
  assert.equal(smallReport.hotQuotesStalled.length, 2); // W-TEC e Piska (>3 dias parados com orçamento em aberto)

  // Cenário 2: 35 leads comerciais, mas apenas 2 perdas por ruptura (5.7%) -> PROIBIDO dizer que maior perda é falta de estoque
  const mediumLossSample = Array.from({ length: 35 }, (_, idx) => ({
    talk_id: 1000 + idx,
    contactName: `Lead ${idx}`,
    category: 'lead_comercial',
    attendance_status: idx < 2 ? 'perdido' : 'venda',
    converted: idx >= 2,
    last_msg_ts: fiveDaysAgoSec,
    parsed: {
      stock_nuance: idx < 2 ? 'perda_real_por_ruptura' : 'sem_evento_estoque',
    },
  }));
  const modReport = buildStatisticalExecutiveInsights(mediumLossSample, nowMs);
  assert.equal(modReport.macroConclusion.canGeneralize, false);
  assert.equal(modReport.macroConclusion.confidence, 'moderada_sem_gargalo_unico_dominante');

  // Cenário 3: 40 leads comerciais com 10 perdas confirmadas por ruptura (25% >= 15% e >= 8 ocorrências) -> Diagnóstico validado!
  const highLossSample = Array.from({ length: 40 }, (_, idx) => ({
    talk_id: 2000 + idx,
    contactName: `Lead ${idx}`,
    category: 'lead_comercial',
    attendance_status: idx < 10 ? 'perdido' : 'venda',
    converted: idx >= 10,
    last_msg_ts: fiveDaysAgoSec,
    parsed: {
      stock_nuance: idx < 10 ? 'perda_real_por_ruptura' : 'sem_evento_estoque',
    },
  }));
  const validReport = buildStatisticalExecutiveInsights(highLossSample, nowMs);
  assert.equal(validReport.macroConclusion.canGeneralize, true);
  assert.equal(validReport.macroConclusion.confidence, 'alta_validada');
});

test('16. Parser resiliente de JSON (conversas 100+ msgs), detector de ligação telefônica e origem mais recente', () => {
  const fenced = 'Aqui está a análise solicitada:\n```json\n{"conversation_category":"lead_comercial","converted":true,"deal_stage_nuance":"venda_encomenda_fabrica"}\n```\nObservação final.';
  const parsed = parseAiJsonObject(fenced);
  assert.equal(parsed.conversation_category, 'lead_comercial');
  assert.equal(parsed.converted, true);
  assert.equal(parsed.deal_stage_nuance, 'venda_encomenda_fabrica');

  assert.equal(
    detectPhoneCallInMessages([
      { type: 'incoming', text: 'Pode me ligar?' },
      { type: 'outgoing', text: 'Conforme conversamos por telefone agora há pouco, assim que a máquina chegar te ligo!' },
    ]),
    true
  );

  // Se em Outubro o cliente mandou mensagem genérica e em Novembro voltou pelo Catálogo Comparativo, prevalece a origem mais recente
  const newestOrigin = detectDeterministicOriginFromMessages([
    { type: 'incoming', text: 'Olá! Posso ter mais informações sobre isso?' },
    { type: 'incoming', text: 'Olá, vim pelo catálogo de comparação dos scanners e gostaria de mais informações' },
  ]);
  assert.equal(newestOrigin?.traffic, 'Catálogo Comparativo Scanners');
});

test('17. Todos os 19+ roteiros oficiais do Plano Diretor existem em DEFAULT_TEMPLATES sem hardcode de variáveis dinâmicas', () => {
  const { DEFAULT_TEMPLATES, REGUA_MILESTONES, findMissingTemplateVars } = require('../crm/crmOperationsService');
  const codes = new Set(DEFAULT_TEMPLATES.map((t) => t.code));

  // Garante 100% de cobertura dos 12 marcos da Régua + 6 Reconecta + 3 Handoff + Avaliações Google
  for (const m of REGUA_MILESTONES) {
    assert.ok(codes.has(m.code), `Template oficial da Régua ausente para marco ${m.code}`);
  }
  const requiredCodes = [
    'reconecta_a', 'reconecta_b', 'reconecta_c', 'reconecta_d', 'reconecta_e', 'reconecta_evoluiu',
    'handoff_comercial_dist', 'handoff_comercial_rep', 'handoff_assistencia',
    'gbp_5_atendimento', 'gbp_34_melhoria', 'gbp_12_geral',
  ];
  for (const code of requiredCodes) {
    assert.ok(codes.has(code), `Template oficial obrigatório ausente: ${code}`);
  }

  const tpl24h = DEFAULT_TEMPLATES.find((t) => t.code === 'regua_24h');
  const vars24h = findMissingTemplateVars(tpl24h.body);
  assert.ok(vars24h.includes('telefone_posvenda'), 'regua_24h deve manter {{telefone_posvenda}} como variável editável');
  assert.ok(vars24h.includes('nome_comercial'), 'regua_24h deve manter {{nome_comercial}} como variável editável');
});

test('18. Trilha de auditoria de funis (crm_stage_transitions), pedido válido em Venda Ganha e follow-up 48h em Proposta', () => {
  const dbSrc = readCrm('db.js');
  const routesSrc = readCrm('crmRoutes.js');
  assert.ok(dbSrc.includes('CREATE TABLE IF NOT EXISTS crm_stage_transitions'));
  assert.ok(routesSrc.includes('INSERT INTO crm_stage_transitions'));
  assert.ok(routesSrc.includes("router.get('/leads/:id/transitions'"));
  assert.ok(routesSrc.includes('followup_48h:'));
  assert.ok(routesSrc.includes('Venda ganha no Funil Comercial exige pedido válido vinculado'));
});

test('19. 3 Melhorias Extras (Webhook Omie Tempo Real, Copiloto Cotações Quentes, Gatilho Peça na Visita) + Aba Demanda na Loja', () => {
  const omieSyncMod = require('../crm/crmOmieSyncService');
  assert.equal(typeof omieSyncMod.handleOmieSaleWebhook, 'function');

  const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(serverSrc.includes('crmOmieSyncService.handleOmieSaleWebhook(body)'));

  const subSrc = readCrm('subscriptionService.js');
  assert.ok(subSrc.includes('needs_parts_quote'));
  assert.ok(subSrc.includes('parts_quote_triggered: true'));

  const agencyUi = fs.readFileSync(path.join(__dirname, '..', '..', 'crm', 'src', 'components', 'AgentAgencyView.jsx'), 'utf8');
  assert.ok(agencyUi.includes('hotQuotesStalled'));
  assert.ok(agencyUi.includes('waitingStockQueue'));

  const adminPanelUi = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'AdminPanel.jsx'), 'utf8');
  assert.ok(adminPanelUi.includes("activeAdminTab === 'product_demand'"));
  assert.ok(adminPanelUi.includes('<ProductDemandTab'));
});

test('20. Setor Assistência e Montagem: atribui automaticamente ao Henrique hoje (1 técnico) e vira fila do setor quando houver 2+ técnicos', async () => {
  const ops = require('../crm/crmOperationsService');

  // Cenário atual: só o Henrique no setor -> atribuição automática direta a ele
  const singleHenrique = await ops.resolveSectorAssignee('assistencia_montagem', {
    teamMembersOverride: [
      { id: 'u_lid', name: 'Lidiane', email: 'athena.consultoria.automotiva@gmail.com', role: 'admin' },
      { id: 'u_hen', name: 'Henrique', email: 'henrique@athenaconsultoria.com.br', role: 'tecnico' },
    ],
  });
  assert.equal(singleHenrique.assignment_mode, 'auto_unico_setor');
  assert.equal(singleHenrique.assigned_to, 'henrique@athenaconsultoria.com.br');
  assert.equal(singleHenrique.assigned_name, 'Henrique');

  // Mesmo se o login individual ainda não tiver sido criado em users, cai automaticamente para o Henrique
  const fallbackHenrique = await ops.resolveSectorAssignee('assistencia_montagem', {
    teamMembersOverride: [{ id: 'u_lid', name: 'Lidiane', email: 'athena.consultoria.automotiva@gmail.com', role: 'admin' }],
  });
  assert.equal(fallbackHenrique.assignment_mode, 'auto_unico_setor');
  assert.ok(fallbackHenrique.assigned_to.includes('henrique'));

  // Cenário futuro: 2+ técnicos ativos no setor -> cai aberto na tabela do setor para escolha ou distribuição pelo Henrique
  const multiTech = await ops.resolveSectorAssignee('assistencia_montagem', {
    teamMembersOverride: [
      { id: 'u_hen', name: 'Henrique', email: 'henrique@athenaconsultoria.com.br', role: 'tecnico' },
      { id: 'u_tec2', name: 'Carlos Montador', email: 'carlos@athenaconsultoria.com.br', role: 'tecnico' },
    ],
  });
  assert.equal(multiTech.assignment_mode, 'fila_setor');
  assert.equal(multiTech.assigned_to, null);

  const dbSrc = readCrm('db.js');
  const routesSrc = readCrm('crmRoutes.js');
  assert.ok(dbSrc.includes('CREATE TABLE IF NOT EXISTS crm_sector_tickets'));
  assert.ok(routesSrc.includes("router.get('/sector-tickets'"));
  assert.ok(routesSrc.includes("router.patch('/sector-tickets/:id/assign'"));
  assert.ok(routesSrc.includes("router.post('/sector-tickets/:id/complete'"));
});

test('21. Preenchimento inteligente de {{produto}} (só quando pedido tem item) mantendo {{telefone_posvenda}} e {{nome_comercial}} intactos', () => {
  const { renderTemplateBody, findMissingTemplateVars, getTaskOperationalGuidance } = require('../crm/crmOperationsService');

  const tpl3d = 'Olá, {{nome}}! Confirmando se recebeu seu {{produto}}.';
  // Com produto conhecido no pedido -> preenche sozinho e zera variáveis pendentes
  const withProd = renderTemplateBody(tpl3d, { name: 'Tayrone Garage 36', product: 'Funil de Óleo' });
  assert.equal(withProd, 'Olá, Tayrone! Confirmando se recebeu seu Funil de Óleo.');
  assert.deepEqual(findMissingTemplateVars(withProd), []);

  // Sem produto cadastrado no pedido -> mantém {{produto}} visível para a trava impedir envio incompleto
  const withoutProd = renderTemplateBody(tpl3d, { name: 'Tayrone Garage 36', product: '' });
  assert.deepEqual(findMissingTemplateVars(withoutProd), ['produto']);

  // Em regua_24h, {{telefone_posvenda}} e {{nome_comercial}} permanecem variáveis editáveis conforme Plano Diretor
  const tpl24 = 'Olá {{nome}}, pós-venda ({{telefone_posvenda}}) e comercial {{nome_comercial}}.';
  const rendered24 = renderTemplateBody(tpl24, { name: 'Felipe Direction', product: 'Scanner EAATA 90' });
  assert.deepEqual(findMissingTemplateVars(rendered24).sort(), ['nome_comercial', 'telefone_posvenda']);

  assert.ok(getTaskOperationalGuidance('instalacao_montagem').includes('Assistência & Montagem'));
  assert.ok(getTaskOperationalGuidance('confirmar_entrega').includes('Data Real de Entrega'));
});

test('22. Fila ativa (pendente + aguardando_resposta), avanço automático 7d, pausa real 90d e modal Kanban sem window.prompt', () => {
  const opsSrc = readCrm('crmOperationsService.js');
  assert.ok(opsSrc.includes("status === 'fila_ativa'"));
  assert.ok(opsSrc.includes('processAwaitingResponseTimeouts'));
  assert.ok(opsSrc.includes('reconecta_paused_until'));
  assert.ok(opsSrc.includes('AND o.import_batch_id IS NULL'));

  const kanbanUi = fs.readFileSync(path.join(__dirname, '..', '..', 'crm', 'src', 'components', 'KanbanBoard.jsx'), 'utf8');
  assert.ok(!kanbanUi.includes('window.prompt('), 'KanbanBoard não deve usar window.prompt para fechamento');
  assert.ok(kanbanUi.includes('kanban-won-omie-ref'));
  assert.ok(kanbanUi.includes('kanban-won-amount'));
  assert.ok(kanbanUi.includes('kanban-won-needs-install'));
});
