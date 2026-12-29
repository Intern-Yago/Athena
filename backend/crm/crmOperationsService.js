const crypto = require('crypto');
const { crmPool, recordAuditLog } = require('./db');
const crmSettings = require('./crmSettingsService');
const crmNotifications = require('./crmNotificationService');

const NATHALIA_EMAIL = 'admathenas2026@gmail.com';
const NATHALIA_NAME = 'Nathália (Pós-Venda)';

const DEFAULT_TEMPLATES = [
  // 1-7: Régua 24h a 365d
  {
    code: 'regua_24h',
    category: 'regua',
    title: 'Régua 24h — Agradecimento e Apresentação Pós-Vendas',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 1,
    body: 'Olá {{nome}}, tudo bem? Aqui é {{atendente}}, da Athena Soluções Automotivas! Estou passando para agradecer pela sua compra e apresentar nosso canal administrativo e pós-vendas ({{telefone_posvenda}}). Para novos orçamentos, conte com {{nome_comercial}} neste comercial. Sempre que precisar, conte com nossa equipe!',
  },
  {
    code: 'regua_3d',
    category: 'regua',
    title: 'Régua 3d — Acompanhamento da Entrega',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 3,
    body: 'Olá, {{nome}}! Tudo bem? Aqui é {{atendente}}, da Athena Soluções. Estou passando para confirmar se recebeu seu {{produto}} e se está tudo certinho com a entrega. Precisando de alguma coisa, estou à disposição!',
  },
  {
    code: 'regua_instalacao',
    category: 'regua',
    title: 'Pós-Instalação (+1d) — Funcionamento do Equipamento',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 1,
    body: 'Olá, {{nome}}! Tudo certo? Estou passando para acompanhar a instalação do seu {{produto}}. Já conseguiu colocá-lo em funcionamento? Está tudo conforme esperado? Conte com a Athena Soluções!',
  },
  {
    code: 'regua_entrega7',
    category: 'regua',
    title: '7 dias pós-entrega — Satisfação',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 7,
    body: 'Olá, {{nome}}! Tudo bem por aí? Já conseguiu colocar seu {{produto}} para trabalhar? Queremos saber como está sendo sua experiência e se existe alguma dúvida em que possamos ajudar.',
  },
  {
    code: 'regua_entrega15',
    category: 'regua',
    title: '15 dias pós-entrega — Avaliação (0 a 10) e Indicação',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 15,
    body: 'Olá, {{nome}}! Tudo bem? De 0 a 10, qual nota você daria para sua experiência de compra com a Athena Soluções? Se conhecer algum amigo dono de oficina precisando de ferramentas e equipamentos, ficaremos felizes com sua indicação!',
  },
  {
    code: 'regua_7d',
    category: 'regua',
    title: 'Régua 7d — Check-in de Uso e Dúvidas',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 7,
    body: 'Oi {{nome}}, tudo bem? Já faz 1 semana da sua compra com a Athena! Como está sendo o uso na oficina? Se tiver qualquer dúvida técnica ou precisar de dica de operação, pode contar comigo.',
  },
  {
    code: 'regua_30d',
    category: 'regua',
    title: 'Régua 30d — Pesquisa de Satisfação (NPS) + Cross-sell',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 30,
    body: 'Olá {{nome}}! Completou 30 dias da sua compra na Athena. De 0 a 10, como você avalia o equipamento/produto e nosso atendimento? Aproveito para perguntar se há alguma outra demanda na oficina este mês.',
  },
  {
    code: 'regua_45d',
    category: 'regua',
    title: 'Régua 45d — Mapeamento de Necessidades Futuras',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 45,
    body: 'Olá, {{nome}}! Tudo bem? Estamos levantando as necessidades dos nossos clientes para buscar melhores condições junto aos fornecedores. Existe alguma ferramenta ou equipamento que você planeja adquirir nos próximos meses?',
  },
  {
    code: 'regua_60d',
    category: 'regua',
    title: 'Régua 60d — Manutenção Preventiva e Reposição',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 60,
    body: 'Oi {{nome}}, tudo certo por aí? Aqui é {{atendente}}, da Athena. Passando para saber como estão os equipamentos e se precisa repor algum insumo, químico ou acessório para manter a oficina rodando 100%.',
  },
  {
    code: 'regua_90d',
    category: 'regua',
    title: 'Régua 90d — Revisão Trimestral de Carteira',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 90,
    body: 'Olá {{nome}}, tudo bem? Faz 3 meses desde o último pedido aqui na Athena! Chegaram novidades e condições especiais para clientes parceiros. Posso te mandar o que temos de destaque para a sua oficina?',
  },
  {
    code: 'regua_120d',
    category: 'regua',
    title: 'Régua 120d — Reativação de Cliente Inativo',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 120,
    body: 'Olá, {{nome}}! Tudo bem? Faz um tempinho que não conversamos! Aqui é {{atendente}}, da Athena Soluções. Tem algum produto, ferramenta ou equipamento que esteja procurando atualmente para a oficina?',
  },
  {
    code: 'regua_180d',
    category: 'regua',
    title: 'Régua 180d — Check-up Semestral & Expansão',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 180,
    body: 'Oi {{nome}}! Já faz 6 meses desde a sua última compra com a Athena. Como está o movimento na oficina? Se estiver planejando ampliar algum serviço (diagnóstico, ar-condicionado, alinhamento, estética), nosso consultor pode montar uma condição especial.',
  },
  {
    code: 'regua_365d',
    category: 'regua',
    title: 'Régua 365d — Aniversário de Compra & Renovação',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 365,
    body: 'Olá {{nome}}, tudo bem? Hoje completa 1 ano da sua compra com a Athena Soluções Automotivas! Queremos agradecer pela parceria e oferecer uma revisão/condição exclusiva de cliente fiel para o próximo investimento da sua oficina.',
  },

  // Operação Reconecta (Faixas de Recência A..E + Athena Evoluiu — Plano Diretor Seções 07 e 13)
  {
    code: 'reconecta_a',
    category: 'reconecta',
    title: 'Reconexão A — até 30 dias',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 30,
    body: 'Olá, {{nome}}! Aqui é {{atendente}}, da Athena Soluções. Gostaria de saber como está sendo sua experiência com os equipamentos adquiridos conosco. Está tudo funcionando conforme esperado? Meu contato direto de pós-vendas é {{telefone_posvenda}}. Conte com a gente!',
  },
  {
    code: 'reconecta_b',
    category: 'reconecta',
    title: 'Reconexão B — 31 a 90 dias',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 60,
    body: 'Olá, {{nome}}! Aqui é {{atendente}}, da Athena Soluções. Os equipamentos estão atendendo bem às suas necessidades? Existe alguma ferramenta que esteja fazendo falta no dia a dia? Meu contato de pós-vendas é {{telefone_posvenda}}.',
  },
  {
    code: 'reconecta_c',
    category: 'reconecta',
    title: 'Reconexão C — 91 a 180 dias',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 120,
    body: 'Olá, {{nome}}! Aqui é {{atendente}}, da Athena Soluções. Existe algum equipamento que planeja comprar nos próximos meses? Estamos mapeando necessidades para buscar oportunidades. Meu contato é {{telefone_posvenda}}.',
  },
  {
    code: 'reconecta_d',
    category: 'reconecta',
    title: 'Reconexão D — 181 a 365 dias',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 240,
    body: 'Olá, {{nome}}! Faz um tempinho que não conversamos. Aqui é {{atendente}}, da Athena Soluções. Como estão as coisas por aí? Tem algum equipamento ou ferramenta de que esteja precisando atualmente? Meu contato direto é {{telefone_posvenda}}.',
  },
  {
    code: 'reconecta_e',
    category: 'reconecta',
    title: 'Reconexão E — mais de 365 dias / estratégicos',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 365,
    body: 'Oi, {{nome}}! Quanto tempo! Estava revisando o histórico da Athena e lembrei de você. Como estão os equipamentos que adquiriu conosco? Tem algum projeto ou ferramenta nos seus planos? Aproveito para apresentar a Nathalia, responsável pelo pós-vendas: {{telefone_posvenda}}. Conte comigo!',
  },
  {
    code: 'reconecta_evoluiu',
    category: 'reconecta',
    title: 'Athena Evoluiu — exclusivos da Representação (EAATA/Mahovi)',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 90,
    body: 'Olá, {{nome}}! Aqui é {{atendente}}, da Athena Soluções. Hoje contamos também com distribuição própria de ferramentas e equipamentos automotivos em Brasília. Como está sua experiência com os equipamentos adquiridos conosco? Existe alguma ferramenta de que esteja precisando? Meu contato direto é {{telefone_posvenda}}.',
  },
  {
    code: 'reconecta_p0',
    category: 'reconecta',
    title: 'Reconecta P0 — Cliente Curva A Inativo (>90d)',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 90,
    body: 'Olá {{nome}}, tudo bem? Aqui é {{atendente}}, da Athena. Notei que faz {{dias_sem_compra}} dias desde o seu último pedido conosco e, como você é um dos nossos clientes prioritários (Curva {{curva}}), queria saber como estão as coisas na oficina e em que podemos ajudar hoje!',
  },
  {
    code: 'reconecta_p1',
    category: 'reconecta',
    title: 'Reconecta P1 — Cliente Curva A/B em Atenção',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 60,
    body: 'Oi {{nome}}, tudo bem? Aqui é {{atendente}}, da Athena! Passando para dar um oi, saber se os equipamentos estão 100% e ver se você está precisando de alguma cotação de ferramentas, químicos ou equipamentos para este mês.',
  },
  {
    code: 'reconecta_p2',
    category: 'reconecta',
    title: 'Reconecta P2 — Reativação Curva B/C',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: 90,
    body: 'Olá {{nome}}, tudo certo? Aqui é {{atendente}}, da Athena Soluções Automotivas. Faz um tempinho que não nos falamos ({{dias_sem_compra}} dias) e queria compartilhar nossas condições atualizadas para oficinas parceiras. Posso te enviar?',
  },
  {
    code: 'reconecta_sem_resposta',
    category: 'reconecta',
    title: 'Reconecta — 2ª Tentativa Leve (Sem Resposta)',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: null,
    body: 'Oi {{nome}}, sei que a correria na oficina é grande! Só passando para deixar meu contato à disposição caso precise de qualquer cotação ou suporte técnico com a Athena.',
  },
  {
    code: 'reconecta_resgate_diretoria',
    category: 'reconecta',
    title: 'Reconecta — Resgate VIP / Diretoria',
    channel: 'whatsapp',
    default_owner: 'diretoria',
    trigger_days: null,
    body: 'Olá {{nome}}, tudo bem? Estamos revisando nossos clientes parceiros mais importantes aqui na Athena e fiz questão de falar pessoalmente com você para saber se houve alguma pendência ou como podemos apoiar a sua oficina neste momento.',
  },

  // 13-16: Comercial & Indicação
  {
    code: 'comercial_orcamento_enviado',
    category: 'comercial',
    title: 'Comercial — Confirmação de Orçamento Enviado',
    channel: 'whatsapp',
    default_owner: 'comercial',
    trigger_days: null,
    body: 'Olá {{nome}}, acabei de enviar o orçamento completo conforme conversamos! Conseguiu visualizar certinho? Qualquer dúvida sobre prazo, parcelamento ou especificação técnica, estou por aqui.',
  },
  {
    code: 'comercial_followup_48h',
    category: 'comercial',
    title: 'Comercial — Follow-up 48h Pós-Orçamento',
    channel: 'whatsapp',
    default_owner: 'comercial',
    trigger_days: 2,
    body: 'Oi {{nome}}, tudo bem? Passando para saber o que achou da proposta que enviamos! Se quiser ajustar a condição de pagamento ou comparar outro modelo, consigo ver uma alternativa para fecharmos ainda esta semana.',
  },
  {
    code: 'comercial_convite_showroom',
    category: 'comercial',
    title: 'Comercial — Convite para Showroom / Demonstração',
    channel: 'whatsapp',
    default_owner: 'comercial',
    trigger_days: null,
    body: 'Olá {{nome}}! Estamos com demonstração ativa no nosso showroom da Athena em Brasília. Se quiser conhecer o equipamento na prática e tomar um café com a gente, qual melhor dia e horário para você?',
  },
  {
    code: 'comercial_indicacao',
    category: 'comercial',
    title: 'Comercial — Pedido de Indicação para Cliente Satisfeito',
    channel: 'whatsapp',
    default_owner: 'nathalia',
    trigger_days: null,
    body: 'Que ótimo saber que está satisfeito, {{nome}}! Se você conhecer algum amigo dono de oficina que também precise de equipamentos ou ferramentas de qualidade, pode passar meu contato que damos um atendimento VIP pela sua indicação.',
  },

  // 17-19: Handoff (3 Funis)
  {
    code: 'handoff_comercial_dist',
    category: 'handoff',
    title: 'Handoff → Comercial Distribuidora (Sigma / Químicos / Ferramentas)',
    channel: 'whatsapp',
    default_owner: 'comercial',
    trigger_days: null,
    body: 'Olá {{nome}}! Aqui é da equipe Comercial Distribuidora da Athena. A Nathália me passou que você tem interesse em ferramentas/insumos para a oficina — já estou separando as melhores condições para você!',
  },
  {
    code: 'handoff_comercial_rep',
    category: 'handoff',
    title: 'Handoff → Comercial Representação (Equipamentos / Máquinas)',
    channel: 'whatsapp',
    default_owner: 'comercial',
    trigger_days: null,
    body: 'Olá {{nome}}! Aqui é da consultoria de Equipamentos da Athena. A Nathália me sinalizou o seu interesse e já preparei as opções técnicas e comerciais para avaliarmos juntos.',
  },
  {
    code: 'handoff_assistencia',
    category: 'handoff',
    title: 'Handoff → Assistência Técnica / Manutenção',
    channel: 'whatsapp',
    default_owner: 'assistencia',
    trigger_days: null,
    body: 'Olá {{nome}}! Aqui é da Assistência Técnica da Athena. A Nathália abriu seu chamado conosco — pode me enviar um vídeo curto ou foto do equipamento para agilizar o diagnóstico?',
  },
  // 20-28: Templates Oficiais de Resposta para Avaliações no Google (docs/TEMPLATES_RESPOSTAS_AVALIACOES_GOOGLE.md)
  {
    code: 'gbp_5_atendimento',
    category: 'avaliacao_google',
    title: '5 Estrelas — Modelo 1: Atendimento',
    channel: 'google',
    default_owner: 'nathalia',
    trigger_days: null,
    body: 'Muito obrigado pela avaliação e pela confiança na Athena Consultoria! Ficamos felizes em saber que nosso atendimento fez a diferença. Trabalhamos diariamente para oferecer as melhores soluções em equipamentos automotivos, sempre com atenção e suporte aos nossos clientes. Conte conosco e volte sempre!',
  },
  {
    code: 'gbp_5_equipamentos',
    category: 'avaliacao_google',
    title: '5 Estrelas — Modelo 2: Compra de Equipamentos',
    channel: 'google',
    default_owner: 'nathalia',
    trigger_days: null,
    body: 'Agradecemos por escolher a Athena Consultoria! É uma satisfação fazer parte do crescimento da sua oficina. Nosso compromisso é oferecer equipamentos automotivos de qualidade, assistência técnica e um pós-venda próximo de cada cliente. Estamos à disposição sempre que precisar!',
  },
  {
    code: 'gbp_5_assistencia',
    category: 'avaliacao_google',
    title: '5 Estrelas — Modelo 3: Assistência Técnica',
    channel: 'google',
    default_owner: 'assistencia',
    trigger_days: null,
    body: 'Muito obrigado pelo reconhecimento! Nossa prioridade é garantir que você tenha todo o suporte necessário para aproveitar ao máximo seus equipamentos automotivos. Conte sempre com nossa assistência técnica e equipe. Será um prazer atendê-lo novamente!',
  },
  {
    code: 'gbp_34_parcial',
    category: 'avaliacao_google',
    title: '3 a 4 Estrelas — Modelo 1: Experiência Parcialmente Satisfatória',
    channel: 'google',
    default_owner: 'nathalia',
    trigger_days: null,
    body: 'Obrigado por compartilhar sua experiência com a Athena Consultoria! Estamos sempre buscando melhorar nosso atendimento e nossas soluções em equipamentos automotivos. Gostaríamos de entender melhor como podemos tornar sua próxima experiência ainda melhor. Conte conosco!',
  },
  {
    code: 'gbp_34_suporte',
    category: 'avaliacao_google',
    title: '3 a 4 Estrelas — Modelo 2: Atendimento e Suporte',
    channel: 'google',
    default_owner: 'nathalia',
    trigger_days: null,
    body: 'Agradecemos sua avaliação! Nosso compromisso é oferecer atendimento humanizado, suporte técnico e acompanhamento dos equipamentos comercializados. Sentimos que sua experiência poderia ter sido melhor e estamos abertos a ouvir suas sugestões. Esperamos atendê-lo novamente!',
  },
  {
    code: 'gbp_34_melhoria',
    category: 'avaliacao_google',
    title: '3 a 4 Estrelas — Modelo 3: Oportunidade de Melhoria',
    channel: 'google',
    default_owner: 'nathalia',
    trigger_days: null,
    body: 'Obrigado pela avaliação e pela oportunidade de melhorar! Na Athena Consultoria, valorizamos cada cliente e buscamos oferecer as melhores soluções para oficinas automotivas. Sua opinião é importante para aprimorarmos continuamente nossos serviços. Esperamos ter uma nova oportunidade de atendê-lo!',
  },
  {
    code: 'gbp_12_geral',
    category: 'avaliacao_google',
    title: '1 a 2 Estrelas — Modelo 1: Insatisfação Geral',
    channel: 'google',
    default_owner: 'nathalia',
    trigger_days: null,
    body: 'Olá! Sentimos muito que sua experiência com a Athena Consultoria não tenha correspondido às suas expectativas. Nosso compromisso é oferecer atendimento humanizado, equipamentos automotivos e suporte de qualidade. Gostaríamos de entender melhor o ocorrido para buscar uma solução. Entre em contato conosco para conversarmos.',
  },
  {
    code: 'gbp_12_tecnico',
    category: 'avaliacao_google',
    title: '1 a 2 Estrelas — Modelo 2: Problema Técnico',
    channel: 'google',
    default_owner: 'assistencia',
    trigger_days: null,
    body: 'Lamentamos pelo transtorno. Sabemos como a disponibilidade dos equipamentos automotivos é importante para o funcionamento de uma oficina. Nossa equipe está à disposição para entender o problema e verificar as possibilidades de assistência técnica. Queremos ajudar a encontrar uma solução adequada.',
  },
  {
    code: 'gbp_12_atendimento',
    category: 'avaliacao_google',
    title: '1 a 2 Estrelas — Modelo 3: Insatisfação com Atendimento',
    channel: 'google',
    default_owner: 'nathalia',
    trigger_days: null,
    body: 'Agradecemos por compartilhar sua experiência e pedimos desculpas caso nosso atendimento não tenha sido satisfatório. A Athena Consultoria valoriza o relacionamento com seus clientes e leva cada manifestação a sério. Queremos compreender melhor a situação e trabalhar para resolver o ocorrido. Estamos à disposição para conversar.',
  },
];

// 12 passos oficiais da Régua Pós-Compra (Plano Diretor — Seção 06)
// Uma etapa por vez (pedido do Yago, 16/12/2026): cada passo da mesma cadeia (venda ou entrega) só nasce depois
// que o anterior do mesmo pedido foi fechado. Vence `gap` dias depois do fechamento do anterior, nunca antes da
// data contada da âncora (venda/entrega), e aparece na fila 1 dia antes de vencer.
const REGUA_MILESTONES = [
  { days: 1,   code: 'regua_24h',        anchor: 'venda',      isOffer: false, onlyIfInstallation: false, chain: 'venda', gap: null, label: '24h Pós-Compra (Agradecimento)' },
  { days: 3,   code: 'regua_3d',         anchor: 'venda',      isOffer: false, onlyIfInstallation: false, chain: 'venda', gap: 3, label: '3 dias (Acompanhar Entrega)' },
  { days: 1,   code: 'regua_instalacao', anchor: 'instalacao', isOffer: false, onlyIfInstallation: true,  chain: null, gap: null, label: 'Pós-Instalação (+1d)' },
  { days: 7,   code: 'regua_entrega7',   anchor: 'entrega',    isOffer: false, onlyIfInstallation: false, chain: 'entrega', gap: null, label: '7 dias pós-entrega (Satisfação)' },
  { days: 15,  code: 'regua_entrega15',  anchor: 'entrega',    isOffer: false, onlyIfInstallation: false, chain: 'entrega', gap: 8, label: '15 dias pós-entrega (Avaliação/Indicação)' },
  { days: 30,  code: 'regua_30d',        anchor: 'venda',      isOffer: true,  onlyIfInstallation: false, chain: 'venda', gap: 27, label: '30 dias (Complemento)' },
  { days: 45,  code: 'regua_45d',        anchor: 'venda',      isOffer: false, onlyIfInstallation: false, chain: 'venda', gap: 15, label: '45 dias (Mapear Necessidades)' },
  { days: 60,  code: 'regua_60d',        anchor: 'venda',      isOffer: true,  onlyIfInstallation: false, chain: 'venda', gap: 15, label: '60 dias (Oportunidade / Preventiva)' },
  { days: 90,  code: 'regua_90d',        anchor: 'venda',      isOffer: false, onlyIfInstallation: false, chain: 'venda', gap: 30, label: '90 dias (Relacionamento / Visita)' },
  { days: 120, code: 'regua_120d',       anchor: 'venda',      isOffer: true,  onlyIfInstallation: false, chain: 'venda', gap: 30, label: '120 dias (Reativação)' },
  { days: 180, code: 'regua_180d',       anchor: 'venda',      isOffer: true,  onlyIfInstallation: false, chain: 'venda', gap: 60, label: '180 dias (Planejamento)' },
  { days: 365, code: 'regua_365d',       anchor: 'venda',      isOffer: false, onlyIfInstallation: false, chain: 'venda', gap: 185, label: '365 dias (Aniversário)' },
];

// Vendas importadas da planilha entram na régua só nos contatos comerciais de 30 a 90 dias contados da venda,
// e só os vencidos há no máximo 7 dias: não despeja contatos atrasados (24h, 3 dias...) de vendas antigas.
const IMPORTED_REGUA_MIN_DAYS = 30;
const IMPORTED_REGUA_MAX_DAYS = 90;
const IMPORTED_REGUA_GRACE_DAYS = 7;
function importedReguaAllows(milestone, due, now = new Date()) {
  if (milestone.anchor !== 'venda') return false;
  if (milestone.days < IMPORTED_REGUA_MIN_DAYS || milestone.days > IMPORTED_REGUA_MAX_DAYS) return false;
  return due.getTime() >= now.getTime() - IMPORTED_REGUA_GRACE_DAYS * 86400000;
}

// Plano Diretor, seção 06: 30, 60, 90 e 180 dias são da gestora/comercial; os demais passos, da Nathalia
const GESTORA_REGUA_CODES = new Set(['regua_30d', 'regua_60d', 'regua_90d', 'regua_180d']);

const REGUA_SHOW_DAYS_BEFORE = 1;
function spDate(value) {
  const d = value instanceof Date ? value : new Date(value);
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}
// Última etapa já criada da mesma cadeia antes de `m` (etapa pulada, ex. oferta para cliente restrito, não trava a fila)
function reguaPreviousInChain(m, existing) {
  const idx = REGUA_MILESTONES.findIndex((x) => x.code === m.code);
  for (let i = idx - 1; i >= 0; i--) {
    const p = REGUA_MILESTONES[i];
    if (p.chain === m.chain && existing.has(p.code)) return existing.get(p.code);
  }
  return null;
}

const OPERATIONAL_REGUA_CODES = new Set(['regua_24h', 'regua_3d', 'regua_instalacao', 'regua_entrega7', 'regua_entrega15']);

function findMissingTemplateVars(text) {
  const str = String(text || '');
  const matches = new Set();
  for (const m of str.matchAll(/\{\{([a-z0-9_]+)\}\}|\[([a-z0-9_]+)\]/gi)) {
    matches.add((m[1] || m[2]).toLowerCase());
  }
  return [...matches];
}

async function seedDefaultTemplates() {
  if (!crmPool) return { seeded: 0 };
  await crmPool.query(`DELETE FROM crm_message_templates WHERE code IN ('avaliacao_google', 'avaliacao_google_dist', 'avaliacao_google_assistencia', 'avaliacao_google_lembrete')`).catch(() => {});
  await crmPool.query(`UPDATE crm_message_templates SET is_active = false, updated_at = NOW() WHERE code IN ('regua_7d', 'reconecta_p1', 'reconecta_p2', 'reconecta_resgate_diretoria') AND is_active IS TRUE`).catch(() => {});
  // Nome da Nathalia fixo nos modelos salvos → {{atendente}} (pedido do Yago, 29/12/2026: a mensagem da Lidiane saía como Nathalia)
  await crmPool.query(
    `UPDATE crm_message_templates
        SET body = regexp_replace(regexp_replace(body, 'Aqui é a Nath[aá]lia( do Pós-Venda)?', 'Aqui é {{atendente}}', 'gi'), '\\{\\{atendente\\}\\} da ', '{{atendente}}, da ', 'g'),
            updated_at = NOW()
      WHERE body ~* 'Aqui é a Nath[aá]lia'`
  ).catch(() => {});
  let seeded = 0;
  for (const t of DEFAULT_TEMPLATES) {
    const id = `tpl_${t.code}`;
    const res = await crmPool.query(
      `INSERT INTO crm_message_templates (id, code, category, title, channel, default_owner, trigger_days, body, version, is_active, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, true, NOW())
       ON CONFLICT (code) DO NOTHING`,
      [id, t.code, t.category, t.title, t.channel, t.default_owner, t.trigger_days, t.body]
    );
    if (res.rowCount > 0) seeded++;
  }
  return { seeded, total: DEFAULT_TEMPLATES.length };
}

async function listTemplates({ category = '' } = {}) {
  if (!crmPool) return [];
  await seedDefaultTemplates();
  const params = [];
  let where = 'WHERE is_active IS TRUE';
  if (category && category !== 'all') {
    params.push(category);
    where += ` AND category = $${params.length}`;
  }
  const res = await crmPool.query(
    `SELECT * FROM crm_message_templates ${where} ORDER BY category ASC, COALESCE(trigger_days, 9999) ASC, title ASC`,
    params
  );
  return res.rows;
}

async function updateTemplateVersion(id, { title, body } = {}, actor = {}) {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  if (!String(body || '').trim()) throw new Error('O texto do roteiro não pode ficar vazio.');
  const cur = await crmPool.query('SELECT * FROM crm_message_templates WHERE id = $1', [id]);
  if (cur.rows.length === 0) throw new Error('Roteiro não encontrado.');
  const prev = cur.rows[0];
  const nextVersion = Number(prev.version || 1) + 1;
  const res = await crmPool.query(
    `UPDATE crm_message_templates
     SET title = COALESCE(NULLIF($2, ''), title),
         body = $3,
         version = $4,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, String(title || '').trim(), String(body).trim(), nextVersion]
  );
  recordAuditLog({
    actor,
    action: 'template_version_updated',
    targetId: id,
    targetName: res.rows[0].title,
    details: { code: prev.code, fromVersion: prev.version, toVersion: nextVersion },
  });
  return res.rows[0];
}

// Nome do produto para mensagem ao cliente: sem o código do Omie no fim e sem CAIXA ALTA.
// "JOGO DE FERRAMENTAS CR-V MASTER 178 PECAS - 0699940001" → "Jogo de ferramentas CR-V master 178 pecas"
function friendlyProductName(name) {
  let n = String(name || '').trim()
    .replace(/\s+[-–]\s+[A-Z0-9][A-Z0-9.-]{3,}$/i, (m) => (/\d/.test(m) ? '' : m))
    .replace(/\s{2,}/g, ' ').trim();
  if (n && !/[a-zà-ÿ]/.test(n)) {
    n = n.split(' ').map((w) => (/\d|-/.test(w) || (w.length <= 3 && /^[A-Z]+$/.test(w) && !/^(DE|DA|DO|E|EM|COM|PARA|SEM)$/.test(w)) ? w : w.toLowerCase())).join(' ');
    n = n.charAt(0).toUpperCase() + n.slice(1);
  }
  return n;
}

// {{produto}} da mensagem: o item de maior valor da compra + "e mais N itens"
function productPhrase(items) {
  const list = Array.isArray(items) ? items.filter((i) => i && i.name) : [];
  if (list.length === 0) return '';
  const main = friendlyProductName(list[0].name);
  const rest = list.length - 1;
  return rest > 0 ? `${main} (e mais ${rest} ${rest === 1 ? 'item' : 'itens'})` : main;
}

// Primeiro nome de quem está logado, para assinar a mensagem: "Nathália (Pós-Venda)" → "Nathália"
function senderFirstName(name) {
  const first = String(name || '').replace(/\(.*?\)/g, ' ').trim().split(/[\s@]+/)[0] || '';
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : '';
}

// Modelos antigos tinham o nome da Nathalia fixo: vira {{atendente}} (quem está logado), inclusive os já salvos
const LEGACY_SENDER_RE = /Aqui é a Nath[aá]lia( do Pós-Venda)?/gi;

function renderTemplateBody(body, customer = {}) {
  const firstName = String(customer.name || customer.fantasy_name || 'parceiro').trim().split(/\s+/)[0];
  let out = String(body || '').replace(LEGACY_SENDER_RE, 'Aqui é {{atendente}}').replace(/\{\{atendente\}\} da /gi, '{{atendente}}, da ');
  const sender = senderFirstName(customer.atendente);
  if (sender) out = out.replace(/\{\{atendente\}\}/gi, sender);
  out = out
    .replace(/\{\{nome\}\}/gi, firstName)
    .replace(/\{\{dias_sem_compra\}\}/gi, customer.rfv_r_days != null ? String(customer.rfv_r_days) : 'alguns')
    .replace(/\{\{curva\}\}/gi, customer.abc_class || 'A');
  const cleanProduct = String(customer.product || '').trim();
  if (cleanProduct) {
    out = out.replace(/\{\{produto\}\}/gi, cleanProduct);
  }
  return out;
}

function getTaskOperationalGuidance(taskType = '', taskCategory = '') {
  const t = String(taskType || '').toLowerCase();
  const map = {
    regua_24h: 'Apresente o canal de pós-vendas, valide {{telefone_posvenda}} e {{nome_comercial}} no texto e confirme ao cliente que acompanhará o pedido.',
    regua_3d: 'Confira antes se o pedido já saiu ou foi entregue. Se o cliente confirmar recebimento, salve a Data Real de Entrega abaixo para liberar os passos +7d e +15d.',
    confirmar_entrega: 'Tarefa interna (não envia WhatsApp automático): confirme com expedição/cliente a data real em que o produto chegou e preencha "Data Real de Entrega" abaixo. Se concluir sem preencher, vale a data de hoje.',
    instalacao_montagem: 'Chamado do Setor Assistência & Montagem: defina a data da montagem com o cliente e, ao finalizar na oficina, conclua o chamado para liberar o pós-instalação (+1d).',
    regua_instalacao: 'Disparado 1 dia após o técnico concluir a montagem/instalação. Confirme se o equipamento já está operando normalmente na oficina.',
    regua_entrega7: '7 dias após a entrega confirmada: valide satisfação inicial e tire dúvidas de operação. Se houver qualquer falha, registre como Pendência (P0).',
    regua_entrega15: '15 dias após a entrega: peça nota de 0 a 10 e solicite indicação de amigo dono de oficina.',
    regua_30d: 'Passo comercial (30d): avalie satisfação e sonde reposição de insumos/ferramentas complementares.',
    regua_45d: 'Mapeamento consultivo (45d): descubra próximos investimentos planejados pela oficina e, se houver interesse, use "Enviar p/ Funil".',
    regua_60d: 'Passo comercial (60d): ofereça reposição de químicos/acessórios ou revisão preventiva.',
    regua_90d: 'Relacionamento trimestral (90d): apresente novidades do portfólio para clientes ativos.',
    regua_120d: 'Reativação (120d sem recompra): retome contato leve sondando demandas atuais da oficina.',
    regua_180d: 'Planejamento semestral (180d): sonde expansão de serviços da oficina (diagnóstico, ar-condicionado, elevação, estética).',
    regua_365d: 'Aniversário de 1 ano da compra: agradeça a parceria e ofereça condição de cliente fiel.',
    pendencia_aberta: 'Prioridade Máxima P0: ofertas comerciais deste cliente estão bloqueadas até resolver o problema. Ao solucionar, clique em "Resolver Pendência".',
    retorno_pendencia: 'Retorno obrigatório (+2 dias pós-solução): confirme com o cliente se o problema resolvido permanece 100% sanado.',
    orcamento_peca_visita: 'Oportunidade gerada pelo técnico em visita preventiva: envie orçamento da peça/reparo apontado na descrição.',
  };
  if (map[t]) return map[t];
  if (String(taskCategory || '').toLowerCase() === 'reconecta' || t.startsWith('reconecta')) {
    return 'Operação Reconecta (lote máx. 5/dia útil): ao enviar no WhatsApp a tarefa fica em "Aguardando resposta". Se não responder em 7 dias, avança sozinha para 2ª tentativa ou pausa de 90d.';
  }
  return 'Revise o contexto das últimas compras do cliente antes do contato e registre o desfecho ao concluir.';
}

async function resolveCommercialOwner() {
  try {
    const mainDb = require('../services/db');
    const r = await mainDb.query(
      `SELECT name, email FROM users
       WHERE COALESCE(role, '') <> 'cliente'
         AND COALESCE(is_locked, false) = false
         AND id NOT LIKE 'usr_test_%'
         AND LOWER(COALESCE(email, '')) NOT LIKE 'teste.%'
         AND (LOWER(name) LIKE '%lidiane%' OR role IN ('comercial', 'vendedor'))
       ORDER BY CASE WHEN LOWER(name) LIKE '%lidiane%' THEN 0 ELSE 1 END ASC
       LIMIT 1`
    );
    if (r.rows[0]?.email) {
      return { email: String(r.rows[0].email).trim().toLowerCase(), name: r.rows[0].name || 'Lidiane — Comercial' };
    }
  } catch (_) {}
  return { email: 'athena.consultoria.automotiva@gmail.com', name: 'Lidiane — Comercial' };
}

async function resolveSectorAssignee(sectorSlug = 'assistencia_montagem', { teamMembersOverride = null } = {}) {
  let candidates = [];
  if (Array.isArray(teamMembersOverride)) {
    candidates = teamMembersOverride;
  } else {
    try {
      const mainDb = require('../services/db');
      const r = await mainDb.query(
        `SELECT id, name, email, role
         FROM users
         WHERE COALESCE(role, '') <> 'cliente'
           AND COALESCE(is_locked, false) = false
           AND id NOT LIKE 'usr_test_%'
           AND LOWER(COALESCE(email, '')) NOT LIKE 'teste.%'`
      );
      candidates = r.rows || [];
    } catch (_) {
      candidates = [];
    }
  }

  const sectorMembers = candidates.filter((u) => {
    const role = String(u.role || '').toLowerCase();
    const nm = String(u.name || '').toLowerCase();
    const em = String(u.email || '').toLowerCase();
    if (sectorSlug === 'assistencia_montagem') {
      return role === 'tecnico' || nm.includes('henrique') || em.includes('henrique');
    }
    return false;
  });

  if (sectorMembers.length === 1) {
    return {
      sector: sectorSlug,
      assignment_mode: 'auto_unico_setor',
      assigned_to: String(sectorMembers[0].email || '').trim().toLowerCase(),
      assigned_name: sectorMembers[0].name || 'Henrique — Assistência e Montagem',
      memberCount: 1,
    };
  }

  if (sectorMembers.length === 0 && sectorSlug === 'assistencia_montagem') {
    // Enquanto só existe o Henrique como responsável pelo setor (mesmo antes de criar login individual)
    return {
      sector: sectorSlug,
      assignment_mode: 'auto_unico_setor',
      assigned_to: 'henrique@athenaconsultoria.com.br',
      assigned_name: 'Henrique (Assistência e Montagem)',
      memberCount: 1,
    };
  }

  // Futuro: 2+ técnicos ativos no setor -> cai na fila do setor para escolha ou distribuição pelo Henrique
  return {
    sector: sectorSlug,
    assignment_mode: 'fila_setor',
    assigned_to: null,
    assigned_name: null,
    memberCount: sectorMembers.length,
  };
}

async function ensureOrderInstallationTicket(orderId, { equipmentSummary = '', notes = '', scheduledFor = null, actorName = 'Sistema CRM' } = {}) {
  if (!crmPool || !orderId) return null;
  const ordRes = await crmPool.query(
    `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone, c.city AS customer_city, c.state AS customer_state,
            (SELECT STRING_AGG(product_name, ', ') FROM crm_order_items oi WHERE oi.order_id = o.id) AS items_summary
     FROM crm_orders o
     JOIN crm_customers c ON c.id = o.customer_id
     WHERE o.id = $1`,
    [orderId]
  );
  const ord = ordRes.rows[0];
  if (!ord) throw new Error('Pedido não encontrado para gerar chamado de instalação.');

  const eqText = String(equipmentSummary || ord.items_summary || ord.notes || `${ord.supplier || 'Equipamento'} — Pedido ${ord.external_id || ord.id}`).trim();
  const assignee = await resolveSectorAssignee('assistencia_montagem');
  const dedupTicket = `instalacao_montagem:${orderId}`;
  const dedupTask = `task_instalacao_montagem:${orderId}`;
  const ticketId = `stkt_${crypto.randomBytes(6).toString('hex')}`;
  const taskId = `tsk_inst_${crypto.randomBytes(5).toString('hex')}`;
  // O banco devolve delivery_date como Date: String(Date) dá "Tue Dec 07…" e o INSERT falhava em silêncio
  const toYmd = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
  const dueStr = scheduledFor || ord.delivery_date
    ? toYmd(scheduledFor || ord.delivery_date)
    : new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);

  await crmPool.query(
    `UPDATE crm_orders
     SET needs_installation = true,
         installation_status = CASE WHEN installation_date IS NOT NULL THEN 'concluida' ELSE 'aguardando_instalacao' END,
         updated_at = NOW()
     WHERE id = $1`,
    [orderId]
  );

  const tRes = await crmPool.query(
    `INSERT INTO crm_tasks (
       id, customer_id, order_id, task_type, task_category, campaign, channel,
       title, due_date, assigned_to, assigned_name, assigned_sector, priority, status, next_action, dedup_key
     ) VALUES ($1,$2,$3,'instalacao_montagem','assistencia','Setor Assistência e Montagem','visita',$4,$5,$6,$7,'assistencia_montagem','P1','pendente',$8,$9)
     ON CONFLICT (dedup_key) DO UPDATE SET
       updated_at = NOW()
     RETURNING *`,
    [
      taskId,
      ord.customer_id,
      orderId,
      `Instalação / Montagem — ${ord.customer_name}`,
      dueStr,
      assignee.assigned_to,
      assignee.assigned_name,
      `Equipamento: ${eqText}${notes ? ` | Obs.: ${notes}` : ''}`,
      dedupTask,
    ]
  );
  const persistedTask = tRes.rows[0];

  const stRes = await crmPool.query(
    `INSERT INTO crm_sector_tickets (
       id, sector, ticket_type, customer_id, order_id, task_id, equipment_summary,
       status, assignment_mode, assigned_to, assigned_name, scheduled_for, notes, dedup_key
     ) VALUES ($1,'assistencia_montagem','instalacao_montagem',$2,$3,$4,$5,'aguardando_agendamento',$6,$7,$8,$9,$10,$11)
     ON CONFLICT (dedup_key) DO UPDATE SET
       equipment_summary = COALESCE(NULLIF(EXCLUDED.equipment_summary, ''), crm_sector_tickets.equipment_summary),
       scheduled_for = COALESCE(EXCLUDED.scheduled_for, crm_sector_tickets.scheduled_for),
       updated_at = NOW()
     RETURNING *`,
    [
      ticketId,
      ord.customer_id,
      orderId,
      persistedTask.id,
      eqText,
      assignee.assignment_mode,
      assignee.assigned_to,
      assignee.assigned_name,
      scheduledFor || null,
      notes || null,
      dedupTicket,
    ]
  );
  const persistedTicket = stRes.rows[0];

  if (persistedTask && persistedTicket && persistedTask.sector_ticket_id !== persistedTicket.id) {
    await crmPool.query('UPDATE crm_tasks SET sector_ticket_id = $1 WHERE id = $2', [persistedTicket.id, persistedTask.id]).catch(() => {});
  }

  recordAuditLog({
    actor: { name: actorName },
    action: 'installation_sector_ticket_created',
    targetId: persistedTicket.id,
    targetName: `Instalação — ${ord.customer_name}`,
    details: { orderId, sector: 'assistencia_montagem', assignment_mode: assignee.assignment_mode, assigned_to: assignee.assigned_to },
  });

  return { ticket: persistedTicket, task: persistedTask, assignee };
}

async function listSectorTickets({ sector = 'assistencia_montagem', status = 'open' } = {}) {
  if (!crmPool) return [];
  const params = [sector];
  let statusClause = `AND st.status NOT IN ('concluido', 'cancelado')`;
  if (status && status !== 'open' && status !== 'all') {
    params.push(status);
    statusClause = `AND st.status = $${params.length}`;
  } else if (status === 'all') {
    statusClause = '';
  }
  const res = await crmPool.query(
    `SELECT st.*,
            c.name AS customer_name, c.phone AS customer_phone, c.city AS customer_city, c.state AS customer_state, c.address AS customer_address,
            o.supplier AS order_supplier, o.external_id AS order_external_id, o.order_date, o.delivery_date, o.installation_date
     FROM crm_sector_tickets st
     JOIN crm_customers c ON c.id = st.customer_id
     LEFT JOIN crm_orders o ON o.id = st.order_id
     WHERE st.sector = $1 ${statusClause}
     ORDER BY
       CASE WHEN st.scheduled_for IS NULL THEN 0 ELSE 1 END ASC,
       st.scheduled_for ASC NULLS FIRST,
       st.created_at ASC`,
    params
  );
  return res.rows;
}

async function assignSectorTicket(ticketId, { assigned_to, assigned_name, scheduled_for, notes, claimOnly = false } = {}, actorName = 'Henrique') {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  const fields = [];
  const params = [];
  if (assigned_to !== undefined) {
    params.push(assigned_to ? String(assigned_to).trim().toLowerCase() : null);
    fields.push(`assigned_to = $${params.length}`);
    params.push(actorName);
    fields.push(`distributed_by = $${params.length}`);
  }
  if (assigned_name !== undefined) {
    params.push(assigned_name || null);
    fields.push(`assigned_name = $${params.length}`);
  }
  if (scheduled_for !== undefined) {
    params.push(scheduled_for || null);
    fields.push(`scheduled_for = $${params.length}`);
    if (scheduled_for) {
      fields.push(`status = CASE WHEN status = 'aguardando_agendamento' THEN 'agendado' ELSE status END`);
    }
  }
  if (notes !== undefined) {
    params.push(notes || null);
    fields.push(`notes = $${params.length}`);
  }
  if (fields.length === 0) throw new Error('Nenhum campo informado para atualizar o chamado.');
  params.push(ticketId);
  const whereSql = claimOnly
    ? `WHERE id = $${params.length} AND (assigned_to IS NULL OR TRIM(assigned_to) = '')`
    : `WHERE id = $${params.length}`;
  const res = await crmPool.query(
    `UPDATE crm_sector_tickets SET ${fields.join(', ')}, updated_at = NOW() ${whereSql} RETURNING *`,
    params
  );
  if (res.rows.length === 0) {
    if (claimOnly) {
      const conflictErr = new Error('Este chamado de montagem já foi assumido por outro técnico.');
      conflictErr.status = 409;
      throw conflictErr;
    }
    throw new Error('Chamado do setor não encontrado.');
  }
  const ticket = res.rows[0];
  if (ticket.task_id) {
    await crmPool.query(
      `UPDATE crm_tasks
       SET assigned_to = $2,
           assigned_name = $3,
           due_date = COALESCE($4::date, due_date),
           updated_at = NOW()
       WHERE id = $1`,
      [ticket.task_id, ticket.assigned_to, ticket.assigned_name, ticket.scheduled_for || null]
    ).catch(() => {});
  }
  return ticket;
}

async function completeSectorTicket(ticketId, { installation_date, notes = '' } = {}, actorName = 'Henrique') {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  const instDate = installation_date || new Date().toISOString().slice(0, 10);
  const res = await crmPool.query(
    `UPDATE crm_sector_tickets
     SET status = 'concluido',
         completed_at = NOW(),
         notes = CASE WHEN $2 <> '' THEN COALESCE(notes || ' | ', '') || $2 ELSE notes END,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [ticketId, String(notes || '').trim()]
  );
  if (res.rows.length === 0) throw new Error('Chamado de instalação não encontrado.');
  const ticket = res.rows[0];

  if (ticket.task_id) {
    await crmPool.query(
      `UPDATE crm_tasks
       SET status = 'concluida',
           outcome = $2,
           completed_at = NOW(),
           updated_at = NOW()
       WHERE id = $1 AND status <> 'concluida'`,
      [ticket.task_id, `Montagem/instalação concluída em ${instDate} por ${actorName}${notes ? `: ${notes}` : ''}`]
    ).catch(() => {});
  }

  if (ticket.order_id) {
    await crmPool.query(
      `UPDATE crm_orders
       SET installation_date = COALESCE(installation_date, $2::date),
           delivery_date = COALESCE(delivery_date, $2::date),
           installation_status = 'concluida',
           updated_at = NOW()
       WHERE id = $1`,
      [ticket.order_id, instDate]
    ).catch(() => {});
  }

  await generateReguaTasks().catch(() => {});
  return ticket;
}

async function generateReguaTasks() {
  if (!crmPool) return { created: 0 };
  // CRM 2.0 ligado: régua e Reconecta são geradas só pelo 2.0 (schema crm2), sem contato duplicado
  if (process.env.CRM2_ENABLED === '1') return { created: 0, skipped: 'crm2' };
  await seedDefaultTemplates();

  // 1. Cancela tarefas futuras abertas de pedidos cancelados ou devolvidos (Plano Diretor — Teste 3)
  await crmPool.query(`
    UPDATE crm_tasks t
    SET status = 'cancelada',
        outcome = COALESCE(NULLIF(t.outcome, ''), 'Cancelada automaticamente: pedido cancelado/devolvido'),
        updated_at = NOW()
    FROM crm_orders o
    WHERE t.order_id = o.id
      AND o.status IN ('cancelado', 'devolvido')
      AND t.status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')
  `).catch(() => {});

  // 1b. Compra nova de cliente em Reconecta: a régua oficial assume e a abordagem de resgate é conciliada
  //     (Plano Diretor 07: "Se houver compra nova, iniciar régua oficial e conciliar tarefas").
  await crmPool.query(`
    UPDATE crm_tasks t
    SET status = 'cancelada',
        outcome = 'Conciliada: cliente voltou a comprar (régua oficial assume)',
        updated_at = NOW()
    WHERE t.task_category = 'reconecta'
      AND t.status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')
      AND EXISTS (
        SELECT 1 FROM crm_orders o
        WHERE o.customer_id = t.customer_id AND o.status IN ('valido', 'confirmado')
          AND o.import_batch_id IS NULL AND o.order_date >= t.created_at::date
      )
  `).catch(() => {});

  const ordersRes = await crmPool.query(`
    SELECT o.id AS order_id, o.customer_id, o.order_date, o.delivery_date, o.installation_date,
           o.origin, o.net_amount, c.name AS customer_name, c.priority_band, c.contact_preference, c.is_inactive,
           (o.import_batch_id IS NOT NULL) AS imported
    FROM crm_orders o
    JOIN crm_customers c ON c.id = o.customer_id
    WHERE o.status IN ('valido', 'confirmado', 'devolvido_parcial')
      -- Vendas da planilha (importadas) também entram, mas só as dos últimos 97 dias e só nos contatos
      -- comerciais de 30 a 90 dias (ver IMPORTED_REGUA_*). Depois de 90 dias o cliente é da Reconecta.
      AND (o.import_batch_id IS NULL OR o.order_date >= CURRENT_DATE - ${IMPORTED_REGUA_MAX_DAYS + IMPORTED_REGUA_GRACE_DAYS})
      AND (c.is_inactive IS FALSE OR c.is_inactive IS NULL)
      AND COALESCE(c.contact_preference, 'permitido') <> 'nao_contatar'
      AND NOT EXISTS (
        SELECT 1 FROM crm_interactions i
        WHERE i.customer_id = c.id AND i.is_issue IS TRUE AND COALESCE(i.issue_status, 'aberta') <> 'resolvida'
      )
  `);

  const now = new Date();
  const reguaGestora = await resolveCommercialOwner();
  const minWindow = new Date(now.getTime() - 30 * 86400000);
  // A tarefa aparece 1 dia antes de vencer (antes: até 7 dias antes, e todas as etapas de uma vez)
  const maxWindow = new Date(now.getTime() + REGUA_SHOW_DAYS_BEFORE * 86400000);
  const OPEN = new Set(['pendente', 'em_andamento', 'aguardando_resposta', 'reagendada']);

  let created = 0;
  for (const row of ordersRes.rows) {
    const orderBase = row.order_date ? new Date(row.order_date) : null;
    const deliveryBase = row.delivery_date ? new Date(row.delivery_date) : null;
    const installBase = row.installation_date ? new Date(row.installation_date) : null;
    if (!orderBase || Number.isNaN(orderBase.getTime())) continue;

    // 2. Sem data de entrega não se presume entrega: cria tarefa interna confirmar_entrega (D+7)
    //    (venda da planilha não: ela já é antiga e a entrega não é acompanhada pelo CRM)
    const confirmDedup = `confirmar_entrega:${row.order_id}`;
    if (row.imported) {
      // nada: venda importada só recebe os contatos comerciais de 30 a 90 dias
    } else if (!deliveryBase || Number.isNaN(deliveryBase.getTime())) {
      const confirmDue = new Date(orderBase.getTime() + 7 * 86400000);
      if (confirmDue >= minWindow && confirmDue <= maxWindow) {
        const cId = `tsk_${crypto.randomBytes(6).toString('hex')}`;
        const cRes = await crmPool.query(
          `INSERT INTO crm_tasks (
             id, customer_id, order_id, task_type, task_category, campaign, channel,
             title, due_date, assigned_to, assigned_name, priority, status, dedup_key
           ) VALUES ($1,$2,$3,'confirmar_entrega','regua','Regua 24h-365d','interno',$4,$5,$6,$7,'P2','pendente',$8)
           ON CONFLICT (dedup_key) DO NOTHING`,
          [
            cId,
            row.customer_id,
            row.order_id,
            `Confirmar data real de entrega — ${row.customer_name}`,
            confirmDue.toISOString().slice(0, 10),
            NATHALIA_EMAIL,
            NATHALIA_NAME,
            confirmDedup,
          ]
        );
        if (cRes.rowCount > 0) created++;
      }
    } else {
      // Entrega informada -> conclui tarefa confirmar_entrega automaticamente
      await crmPool.query(
        `UPDATE crm_tasks SET status = 'concluida', outcome = 'Data de entrega informada', completed_at = NOW(), updated_at = NOW()
         WHERE dedup_key = $1 AND status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')`,
        [confirmDedup]
      ).catch(() => {});
    }

    // 3. Gera os 12 passos respeitando cada âncora (venda / entrega / instalacao) e consolidação anti-spam (15 dias)
    const existingRes = await crmPool.query(
      `SELECT task_type, status, completed_at, updated_at, due_date FROM crm_tasks
       WHERE order_id = $1 AND task_category = 'regua' AND task_type LIKE 'regua_%'`,
      [row.order_id]
    );
    const existing = new Map(existingRes.rows.map((t) => [t.task_type, t]));
    const waitingChains = new Set(); // cadeia com etapa ainda por vir: as seguintes esperam
    for (const m of REGUA_MILESTONES) {
      if (existing.has(m.code)) continue;
      if (m.chain && waitingChains.has(m.chain)) continue;
      if (m.isOffer && row.contact_preference === 'restrito') continue;
      let anchor = null;
      if (m.anchor === 'venda') anchor = orderBase;
      else if (m.anchor === 'entrega') anchor = deliveryBase;
      else if (m.anchor === 'instalacao') anchor = installBase;
      if (!anchor || Number.isNaN(anchor.getTime())) continue;

      let due = new Date(anchor.getTime() + m.days * 86400000);
      if (m.chain) {
        const prev = reguaPreviousInChain(m, existing);
        if (prev) {
          if (OPEN.has(prev.status)) { waitingChains.add(m.chain); continue; } // etapa anterior ainda aberta: espera
          const closedAt = prev.completed_at || prev.updated_at || prev.due_date;
          const afterPrev = new Date(`${spDate(closedAt)}T12:00:00Z`);
          afterPrev.setUTCDate(afterPrev.getUTCDate() + (m.gap || 0));
          if (afterPrev > due) due = afterPrev;
        }
      }
      if (due > maxWindow) { if (m.chain) waitingChains.add(m.chain); continue; }
      if (due < minWindow) continue;
      if (row.imported && !importedReguaAllows(m, due, now)) continue;

      const dueStr = due.toISOString().slice(0, 10);

      // Consolidação anti-spam: evita 2 contatos de relacionamento iguais do mesmo cliente em <15 dias
      if (!OPERATIONAL_REGUA_CODES.has(m.code)) {
        const near = await crmPool.query(
          `SELECT 1 FROM crm_tasks
           WHERE customer_id = $1 AND task_type = $2 AND order_id <> $3
             AND status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')
             AND ABS(due_date - $4::date) < 15
           LIMIT 1`,
          [row.customer_id, m.code, row.order_id, dueStr]
        );
        if (near.rows.length > 0) continue;
      }

      const dedupKey = `regua:${row.order_id}:${m.code}`;
      const id = `tsk_${crypto.randomBytes(6).toString('hex')}`;
      const res = await crmPool.query(
        `INSERT INTO crm_tasks (
           id, customer_id, order_id, task_type, task_category, campaign, channel,
           template_id, title, due_date, assigned_to, assigned_name, priority, status, dedup_key
         ) VALUES ($1,$2,$3,$4,'regua','Regua 24h-365d','whatsapp',$5,$6,$7,$8,$9,$10,'pendente',$11)
         ON CONFLICT (dedup_key) DO NOTHING`,
        [
          id,
          row.customer_id,
          row.order_id,
          m.code,
          `tpl_${m.code}`,
          `${m.label} — ${row.customer_name}`,
          dueStr,
          GESTORA_REGUA_CODES.has(m.code) ? reguaGestora.email : NATHALIA_EMAIL,
          GESTORA_REGUA_CODES.has(m.code) ? reguaGestora.name : NATHALIA_NAME,
          row.priority_band || 'P2',
          dedupKey,
        ]
      );
      if (res.rowCount > 0) created++;
      if (m.chain) { existing.set(m.code, { status: 'pendente' }); waitingChains.add(m.chain); }
    }
  }
  return { created, scannedOrders: ordersRes.rows.length };
}

function selectReconectaTemplateCode({ commercial_origin = '', rfv_r_days = 0, priority_band = 'P2' } = {}) {
  if (String(commercial_origin || '').toLowerCase() === 'representacao') return 'reconecta_evoluiu';
  const days = Number(rfv_r_days || 0);
  if (priority_band === 'P0' || days > 365) return 'reconecta_e';
  if (days <= 30) return 'reconecta_a';
  if (days <= 90) return 'reconecta_b';
  if (days <= 180) return 'reconecta_c';
  return 'reconecta_d';
}

async function advanceReconectaAfterTask(task, outcomeText = '') {
  if (!crmPool || !task || task.task_category !== 'reconecta') return { scheduled: 0 };
  const normOutcome = String(outcomeText || '').toLowerCase();
  const now = new Date();
  const addDaysYmd = (n) => new Date(now.getTime() + n * 86400000).toISOString().slice(0, 10);

  if (normOutcome.includes('recusou_contato') || normOutcome.includes('não contatar') || normOutcome.includes('nao_contatar')) {
    await crmPool.query(
      `UPDATE crm_customers SET contact_preference = 'nao_contatar', allow_marketing_campaigns = false, updated_at = NOW() WHERE id = $1`,
      [task.customer_id]
    ).catch(() => {});
    await crmPool.query(
      `UPDATE crm_tasks SET status = 'cancelada', outcome = 'Cancelada: cliente recusou contato', updated_at = NOW()
       WHERE customer_id = $1 AND status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada') AND id <> $2`,
      [task.customer_id, task.id]
    ).catch(() => {});
    return { scheduled: 0, blockedContact: true };
  }

  let scheduled = 0;
  const isD7 = String(task.task_type || '').includes('d7');
  const ownerEmail = task.assigned_to || NATHALIA_EMAIL;
  const ownerName = task.assigned_to ? (task.assigned_name || task.assigned_to) : NATHALIA_NAME;
  if (normOutcome.includes('sem_resposta') || normOutcome.includes('sem resposta')) {
    if (!isD7) {
      // D0 sem resposta -> agenda D+7
      const d7Id = `tsk_${crypto.randomBytes(6).toString('hex')}`;
      const d7Due = addDaysYmd(7);
      const r = await crmPool.query(
        `INSERT INTO crm_tasks (id, customer_id, task_type, task_category, campaign, channel, template_id, title, due_date, assigned_to, assigned_name, priority, status, dedup_key)
         VALUES ($1,$2,'reconecta_d7','reconecta','Operação Reconecta','whatsapp','tpl_reconecta_sem_resposta',$3,$4,$5,$6,'P2','pendente',$7)
         ON CONFLICT (dedup_key) DO NOTHING`,
        [d7Id, task.customer_id, `Reconecta D+7 (2ª tentativa) — ${task.title}`, d7Due, ownerEmail, ownerName, `reconecta_d7:${task.customer_id}:${d7Due.slice(0, 7)}`]
      );
      if (r.rowCount > 0) scheduled++;
    } else {
      // D7 sem resposta -> pausa 90 dias (grava bloqueio real no cliente + interação de auditoria)
      const pauseUntil = addDaysYmd(90);
      await crmPool.query(
        `UPDATE crm_customers SET reconecta_paused_until = $2::date, updated_at = NOW() WHERE id = $1`,
        [task.customer_id, pauseUntil]
      ).catch(() => {});
      await crmPool.query(
        `INSERT INTO crm_interactions (id, customer_id, task_id, author_name, channel, summary, occurred_at)
         VALUES ($1,$2,$3,'Sistema CRM','interno',$4,NOW())`,
        [`int_${crypto.randomBytes(6).toString('hex')}`, task.customer_id, task.id, `Reconecta pausado por 90 dias (até ${pauseUntil}) após 2 tentativas sem resposta.`]
      ).catch(() => {});
    }
  } else if (normOutcome.includes('respondeu') || normOutcome.includes('satisfeito') || normOutcome.includes('reconectado')) {
    for (const stepDays of [30, 60, 90, 180]) {
      const sId = `tsk_${crypto.randomBytes(6).toString('hex')}`;
      const due = addDaysYmd(stepDays);
      const r = await crmPool.query(
        `INSERT INTO crm_tasks (id, customer_id, task_type, task_category, campaign, channel, title, due_date, assigned_to, assigned_name, priority, status, dedup_key)
         VALUES ($1,$2,$3,'reconecta','Operação Reconecta','whatsapp',$4,$5,$6,$7,'P2','pendente',$8)
         ON CONFLICT (dedup_key) DO NOTHING`,
        [sId, task.customer_id, `reconecta_d${stepDays}`, `Reconecta D+${stepDays} (Acompanhamento) — ${task.title}`, due, ownerEmail, ownerName, `reconecta_d${stepDays}:${task.customer_id}:${due.slice(0, 7)}`]
      );
      if (r.rowCount > 0) scheduled++;
    }
  }
  return { scheduled };
}

async function schedulePostIssueReturn(customerId, issueSummary = '') {
  if (!crmPool || !customerId) return null;
  const due = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const id = `tsk_${crypto.randomBytes(6).toString('hex')}`;
  const dedup = `retorno_pendencia:${customerId}:${due}`;
  const res = await crmPool.query(
    `INSERT INTO crm_tasks (id, customer_id, task_type, task_category, campaign, channel, title, due_date, assigned_to, assigned_name, priority, status, dedup_key)
     VALUES ($1,$2,'retorno_pendencia','regua','Retorno Pós-Pendência','whatsapp',$3,$4,$5,$6,'P1','pendente',$7)
     ON CONFLICT (dedup_key) DO NOTHING
     RETURNING *`,
    [id, customerId, `Retorno pós-pendência (+2d): ${issueSummary || 'Confirmar resolução'}`, due, NATHALIA_EMAIL, NATHALIA_NAME, dedup]
  );
  return res.rows[0] || null;
}

async function processAwaitingResponseTimeouts() {
  if (!crmPool) return { timedOut: 0 };
  const staleRes = await crmPool.query(
    `SELECT * FROM crm_tasks
     WHERE status = 'aguardando_resposta'
       AND task_category = 'reconecta'
       AND COALESCE(sent_at, updated_at) <= NOW() - INTERVAL '7 days'`
  );
  let timedOut = 0;
  for (const t of staleRes.rows) {
    await crmPool.query(
      `UPDATE crm_tasks
       SET status = 'concluida',
           outcome = 'Sem resposta após 7 dias (avanço automático)',
           completed_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [t.id]
    );
    await advanceReconectaAfterTask(t, 'sem_resposta').catch(() => {});
    timedOut++;
  }
  return { timedOut };
}

/**
 * Reconecta (Plano Diretor, seções 03 e 07): Nathalia inicia cinco abordagens por dia útil e a gestora
 * assume os estratégicos (Curva A). Fila por prioridade P0→P3 e valor; respeita recusa, pausa de 90 dias,
 * pendência aberta e quem já tem abordagem em aberto. Limites e responsável pelos estratégicos vêm do painel
 * de configurações do CRM (Central de Tarefas → Configurações).
 */
async function generateReconectaTasks({ dailyCap, gestoraCap } = {}) {
  if (!crmPool) return { created: 0 };
  // CRM 2.0 ligado: régua e Reconecta são geradas só pelo 2.0 (schema crm2), sem contato duplicado
  if (process.env.CRM2_ENABLED === '1') return { created: 0, skipped: 'crm2' };
  await seedDefaultTemplates();
  await processAwaitingResponseTimeouts().catch(() => {});

  const now = new Date();
  const dow = now.getDay();
  if (dow === 0 || dow === 6) {
    return { created: 0, skippedReason: 'weekend' };
  }

  const ym = now.toISOString().slice(0, 7); // YYYY-MM
  const todayStr = now.toISOString().slice(0, 10);
  const cfg = await crmSettings.getSettings();
  const gestora = cfg.reconecta_gestora_email
    ? { email: cfg.reconecta_gestora_email, name: cfg.reconecta_gestora_name || cfg.reconecta_gestora_email }
    : await resolveCommercialOwner();
  const capN = dailyCap ?? cfg.reconecta_cap_nathalia;
  const capG = gestoraCap ?? cfg.reconecta_cap_gestora;
  const queues = [
    { key: 'nathalia', email: NATHALIA_EMAIL, name: NATHALIA_NAME, cap: Math.max(0, Number(capN) || 0), strategic: false },
    { key: 'gestora', email: gestora.email, name: gestora.name, cap: Math.max(0, Number(capG) || 0), strategic: true },
  ];

  let created = 0;
  let eligible = 0;
  const byQueue = {};
  for (const q of queues) {
    const todayCountRes = await crmPool.query(
      `SELECT COUNT(*) AS cnt FROM crm_tasks WHERE task_category = 'reconecta' AND due_date = $1 AND LOWER(COALESCE(assigned_to, '')) = LOWER($2)`,
      [todayStr, q.email]
    );
    const remainingSlots = Math.max(0, q.cap - Number(todayCountRes.rows[0]?.cnt || 0));
    byQueue[q.key] = 0;
    if (remainingSlots === 0) continue;

    const custRes = await crmPool.query(`
      SELECT c.id, c.name, c.abc_class, c.priority_band, c.rfv_r_days, c.commercial_origin
      FROM crm_customers c
      WHERE c.priority_band IN ('P0', 'P1', 'P2', 'P3')
        AND (c.abc_class = 'A') = $3
        AND (c.is_inactive IS FALSE OR c.is_inactive IS NULL)
        AND COALESCE(c.contact_preference, 'permitido') <> 'nao_contatar'
        AND (c.reconecta_paused_until IS NULL OR c.reconecta_paused_until <= CURRENT_DATE)
        AND NOT EXISTS (
          SELECT 1 FROM crm_interactions i
          WHERE i.customer_id = c.id AND i.is_issue IS TRUE AND COALESCE(i.issue_status, 'aberta') <> 'resolvida'
        )
        AND NOT EXISTS (
          SELECT 1 FROM crm_tasks open_t
          WHERE open_t.customer_id = c.id
            AND open_t.task_category IN ('reconecta', 'regua', 'contato')
            AND open_t.status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')
        )
        AND NOT EXISTS (
          SELECT 1 FROM crm_tasks t
          WHERE t.customer_id = c.id AND t.task_category = 'reconecta' AND t.dedup_key = 'reconecta:' || c.id || ':' || $1
        )
        -- Plano Diretor 03/10: sem dupla atribuição. Quem comprou no último ano (fora do histórico importado)
        -- está na régua oficial de pós-vendas, que vai até Venda + 365 dias; a Reconecta é para os demais.
        AND NOT EXISTS (
          SELECT 1 FROM crm_orders ro
          WHERE ro.customer_id = c.id AND ro.status IN ('valido', 'confirmado', 'devolvido_parcial')
            AND ro.import_batch_id IS NULL AND ro.order_date >= CURRENT_DATE - 365
        )
      ORDER BY c.priority_band ASC, c.rfv_v_total DESC NULLS LAST
      LIMIT $2
    `, [ym, remainingSlots, q.strategic]);
    eligible += custRes.rows.length;

    for (const c of custRes.rows) {
      const code = selectReconectaTemplateCode({
        commercial_origin: c.commercial_origin,
        rfv_r_days: c.rfv_r_days,
        priority_band: c.priority_band,
      });
      const dedupKey = `reconecta:${c.id}:${ym}`;
      const id = `tsk_${crypto.randomBytes(6).toString('hex')}`;
      const res = await crmPool.query(
        `INSERT INTO crm_tasks (
           id, customer_id, task_type, task_category, campaign, channel,
           template_id, title, due_date, assigned_to, assigned_name, priority, status, dedup_key
         ) VALUES ($1,$2,$3,'reconecta','Operação Reconecta','whatsapp',$4,$5,$6,$7,$8,$9,'pendente',$10)
         ON CONFLICT (dedup_key) DO NOTHING`,
        [
          id,
          c.id,
          code,
          `tpl_${code}`,
          `Reconecta ${c.priority_band} (Curva ${c.abc_class || '-'})${q.strategic ? ' · estratégico' : ''} — ${c.name}`,
          todayStr,
          q.email,
          q.name,
          c.priority_band,
          dedupKey,
        ]
      );
      if (res.rowCount > 0) { created++; byQueue[q.key]++; }
    }
  }
  return { created, eligibleCustomers: eligible, byQueue };
}

async function createTask({
  customer_id = null,
  title,
  description = '',
  assigned_to,
  assigned_name = '',
  priority = 'P2',
  due_date = null,
  task_category = 'manual',
  created_by = 'Gestor',
} = {}) {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  if (!title || !String(title).trim()) throw new Error('Título da tarefa é obrigatório.');
  if (!assigned_to) throw new Error('Selecione o responsável pela tarefa.');

  const id = `tsk_${crypto.randomBytes(6).toString('hex')}`;
  const dueStr = due_date || new Date().toISOString().slice(0, 10);

  // Permite customer_id opcional (se vier null, usa primeiro cliente apenas se FK exigir, ou null após ALTER)
  await crmPool.query('ALTER TABLE crm_tasks ALTER COLUMN customer_id DROP NOT NULL').catch(() => {});

  const res = await crmPool.query(
    `INSERT INTO crm_tasks (
       id, customer_id, task_type, task_category, campaign, channel,
       title, due_date, assigned_to, assigned_name, priority, status, next_action, outcome
     ) VALUES ($1,$2,'manual',$3,'Delegação Gestor','interno',$4,$5,$6,$7,$8,'pendente',$9,$10)
     RETURNING *`,
    [
      id,
      customer_id || null,
      task_category,
      String(title).trim(),
      dueStr,
      String(assigned_to).trim().toLowerCase(),
      assigned_name || assigned_to,
      String(priority || 'P2').toUpperCase(),
      description ? String(description).trim() : null,
      `Criada por ${created_by}`,
    ]
  );
  const created = res.rows[0];
  await crmPool.query(
    `INSERT INTO crm_interactions (id, customer_id, task_id, author_name, channel, summary, occurred_at)
     VALUES ($1, $2, $3, $4, 'interno', $5, NOW())`,
    [
      `int_${crypto.randomBytes(6).toString('hex')}`,
      created.customer_id || null,
      created.id,
      created_by,
      `Tarefa criada por ${created_by} e atribuída para ${created.assigned_name || created.assigned_to}`,
    ]
  ).catch(() => {});
  recordAuditLog({
    actor: { name: created_by },
    action: 'task_created',
    targetId: created.id,
    targetName: created.title,
    details: { assigned_to: created.assigned_to, assigned_name: created.assigned_name, priority: created.priority, due_date: created.due_date },
  });
  return created;
}

const TODAY_BR_SQL = "(NOW() AT TIME ZONE 'America/Sao_Paulo')::date";

async function listTasks({ status = 'fila_ativa', priority = 'all', category = 'all', assignedTo = '', includeOpenAssistencia = false, limit = 100,
  due = 'all', search = '', campaign = 'all', viewerName = '' } = {}) {
  if (!crmPool) return [];
  const params = [];
  let where = 'WHERE 1=1';

  if (status === 'fila_ativa') {
    where += ` AND t.status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')`;
  } else if (status && status !== 'all') {
    params.push(status);
    where += ` AND t.status = $${params.length}`;
  }
  if (priority && priority !== 'all') {
    params.push(priority.toUpperCase());
    where += ` AND t.priority = $${params.length}`;
  }
  if (category === 'interno') {
    where += ` AND t.channel = 'interno'`;
  } else if (category === 'contato') {
    where += ` AND COALESCE(t.channel, '') <> 'interno'`;
  } else if (category && category !== 'all') {
    params.push(category);
    where += ` AND t.task_category = $${params.length}`;
  }
  // Vencimento (Plano Diretor 08: hoje, atrasadas, futuras)
  if (due === 'hoje') where += ` AND t.due_date = ${TODAY_BR_SQL}`;
  else if (due === 'atrasadas') where += ` AND t.due_date < ${TODAY_BR_SQL}`;
  else if (due === 'ate_hoje') where += ` AND t.due_date <= ${TODAY_BR_SQL}`;
  else if (due === 'futuras') where += ` AND t.due_date > ${TODAY_BR_SQL}`;
  else if (due === 'semana') where += ` AND t.due_date BETWEEN ${TODAY_BR_SQL} AND ${TODAY_BR_SQL} + 7`;
  if (campaign && campaign !== 'all') {
    params.push(campaign);
    where += ` AND t.campaign = $${params.length}`;
  }
  if (search && String(search).trim()) {
    params.push(`%${String(search).trim()}%`);
    const textIdx = params.length;
    const digits = String(search).replace(/[^0-9]/g, '');
    let cond = `c.name ILIKE $${textIdx} OR t.title ILIKE $${textIdx}`;
    if (digits.length >= 4) {
      params.push(`%${digits}%`);
      cond += ` OR regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g') LIKE $${params.length}`;
    }
    where += ` AND (${cond})`;
  }
  if (assignedTo && assignedTo !== 'all') {
    params.push(String(assignedTo).trim().toLowerCase());
    if (includeOpenAssistencia) {
      where += ` AND (LOWER(COALESCE(t.assigned_to, '')) = $${params.length} OR t.assigned_sector = 'assistencia_montagem' OR (t.task_category = 'assistencia' AND (t.assigned_to IS NULL OR TRIM(t.assigned_to) = '')))`;
    } else {
      where += ` AND LOWER(COALESCE(t.assigned_to, '')) = $${params.length}`;
    }
  }
  params.push(Math.min(250, Math.max(1, Number(limit) || 100)));

  const res = await crmPool.query(
    `SELECT t.*,
            c.name AS customer_name, c.phone AS customer_phone, c.city AS customer_city, c.state AS customer_state,
            c.abc_class, c.rfv_code, c.rfv_r_days, c.rfv_v_total, c.acquisition_origin,
            tpl.code AS template_code, tpl.title AS template_title, tpl.body AS template_body, tpl.version AS current_template_version,
            o.needs_installation AS order_needs_installation, o.installation_status AS order_installation_status,
            o.delivery_date AS order_delivery_date, o.installation_date AS order_installation_date,
            po.order_id AS products_order_id, po.from_task_order AS products_from_task_order,
            po.external_id AS products_order_ref, po.order_date AS products_order_date, po.origin AS products_order_origin,
            (SELECT json_agg(json_build_object('name', oi.product_name, 'sku', oi.sku, 'quantity', oi.quantity, 'total', oi.total_price)
                             ORDER BY oi.total_price DESC NULLS LAST)
               FROM crm_order_items oi WHERE oi.order_id = po.order_id) AS order_items,
            (SELECT STRING_AGG(oi.product_name, ', ' ORDER BY oi.total_price DESC NULLS LAST)
               FROM crm_order_items oi WHERE oi.order_id = po.order_id) AS order_product_summary
     FROM crm_tasks t
     LEFT JOIN crm_customers c ON c.id = t.customer_id
     LEFT JOIN crm_message_templates tpl ON tpl.id = t.template_id
     LEFT JOIN crm_orders o ON o.id = t.order_id
     -- Produtos: os da compra ligada à tarefa; sem compra ligada, os da última compra válida do cliente
     LEFT JOIN LATERAL (
       SELECT x.id AS order_id, x.external_id, x.order_date, x.origin, COALESCE(x.id = t.order_id, false) AS from_task_order
         FROM crm_orders x
        WHERE x.id = COALESCE(t.order_id, (
                SELECT o2.id FROM crm_orders o2
                 WHERE o2.customer_id = t.customer_id AND o2.status IN ('valido', 'confirmado', 'devolvido_parcial')
                 ORDER BY o2.order_date DESC, o2.created_at DESC LIMIT 1))
     ) po ON TRUE
     ${where}
     ORDER BY
       CASE WHEN t.status IN ('concluida', 'cancelada') THEN 2 WHEN t.status = 'aguardando_resposta' THEN 1 ELSE 0 END ASC,
       -- Plano Diretor 08: pendências críticas (P0) e atrasos antes das demais
       CASE WHEN t.status NOT IN ('concluida', 'cancelada') AND (t.priority = 'P0' OR t.due_date < ${TODAY_BR_SQL}) THEN 0 ELSE 1 END ASC,
       CASE t.priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 WHEN 'P3' THEN 3 ELSE 4 END ASC,
       t.due_date ASC,
       t.completed_at DESC NULLS LAST,
       t.created_at DESC
     LIMIT $${params.length}`,
    params
  );

  return res.rows.map((r) => ({
    ...r,
    operational_guidance: getTaskOperationalGuidance(r.task_type, r.task_category),
    rendered_script: r.template_body
      ? renderTemplateBody(r.template_body, {
          name: r.customer_name,
          rfv_r_days: r.rfv_r_days,
          abc_class: r.abc_class,
          product: productPhrase(r.order_items),
          atendente: viewerName || r.assigned_name || r.assigned_to || '',
        })
      : null,
  }));
}

async function getTaskSummary({ assignedTo = '', includeOpenAssistencia = false } = {}) {
  if (!crmPool) return { pendentes: 0, aguardandoResposta: 0, filaAtiva: 0, atrasadas: 0, p0Abertas: 0, concluidasHoje: 0, concluidasTotal: 0 };
  const params = [];
  let where = 'WHERE 1=1';
  if (assignedTo && assignedTo !== 'all') {
    params.push(String(assignedTo).trim().toLowerCase());
    if (includeOpenAssistencia) {
      where += ` AND (LOWER(COALESCE(assigned_to, '')) = $${params.length} OR assigned_sector = 'assistencia_montagem' OR (task_category = 'assistencia' AND (assigned_to IS NULL OR TRIM(assigned_to) = '')))`;
    } else {
      where += ` AND LOWER(COALESCE(assigned_to, '')) = $${params.length}`;
    }
  }
  const res = await crmPool.query(
    `SELECT
      COUNT(*) FILTER (WHERE status IN ('pendente', 'em_andamento', 'reagendada')) AS pendentes,
      COUNT(*) FILTER (WHERE status = 'aguardando_resposta') AS aguardando_resposta,
      COUNT(*) FILTER (WHERE status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada') AND due_date < ${TODAY_BR_SQL}) AS atrasadas,
      COUNT(*) FILTER (WHERE status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada') AND priority = 'P0') AS p0_abertas,
      COUNT(*) FILTER (WHERE status = 'concluida' AND (completed_at AT TIME ZONE 'America/Sao_Paulo')::date = ${TODAY_BR_SQL}) AS concluidas_hoje,
      COUNT(*) FILTER (WHERE status = 'concluida') AS concluidas_total
    FROM crm_tasks ${where}`,
    params
  );
  const r = res.rows[0] || {};
  const pendentes = Number(r.pendentes || 0);
  const aguardandoResposta = Number(r.aguardando_resposta || 0);
  return {
    pendentes,
    aguardandoResposta,
    filaAtiva: pendentes + aguardandoResposta,
    atrasadas: Number(r.atrasadas || 0),
    p0Abertas: Number(r.p0_abertas || 0),
    concluidasHoje: Number(r.concluidas_hoje || 0),
    concluidasTotal: Number(r.concluidas_total || 0),
  };
}

const dashboardOverviewCache = new Map();

/** Filtros dos indicadores (Plano Diretor, seção 10): período, modalidade e fornecedor. */
function normalizeOverviewFilters({ from = null, to = null, modality = null, supplier = null, owner = null } = {}) {
  const d = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  const mod = ['distribuicao', 'representacao'].includes(modality) ? modality : null;
  const sup = supplier && String(supplier).trim() ? String(supplier).trim().slice(0, 120) : null;
  const own = owner && String(owner).trim() ? String(owner).trim().toLowerCase().slice(0, 160) : null;
  return { from: d(from), to: d(to), modality: mod, supplier: sup, owner: own };
}

async function getDashboardOverview({ isAdmin = false, userEmail = '', filters: rawFilters = {} } = {}) {
  if (!crmPool) return {};
  const filters = normalizeOverviewFilters(isAdmin ? rawFilters : {});
  // Pedidos válidos dentro dos filtros: $1 de, $2 até, $3 modalidade, $4 fornecedor
  const ORD = `status IN ('valido', 'confirmado')
        AND ($1::date IS NULL OR order_date >= $1::date) AND ($2::date IS NULL OR order_date <= $2::date)
        AND ($3::text IS NULL OR origin = $3::text) AND ($4::text IS NULL OR COALESCE(NULLIF(supplier, ''), 'Athena') = $4::text)`;
  const fp = [filters.from, filters.to, filters.modality, filters.supplier];
  const cacheKey = `${isAdmin ? 'admin' : `member:${String(userEmail || '').toLowerCase()}`}:${fp.join('|')}|${filters.owner || ''}`;
  const cached = dashboardOverviewCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 60000) {
    return cached.data;
  }
  const taskSummary = await getTaskSummary({ assignedTo: isAdmin ? '' : userEmail });

  const [abcRes, originRes, teamTasksRes, handoffRes, finRes, buyersRes, riskRes, kommoRes, subRes, monthlyRes, topCustRes, supplierRes, recencyRes] = await Promise.all([
    crmPool.query(`
      SELECT COALESCE(abc_class, 'Sem Curva') AS label,
             COUNT(*) AS count,
             COALESCE(SUM(rfv_v_total), 0) AS revenue
      FROM crm_customers
      WHERE abc_class IS NOT NULL
      GROUP BY abc_class
      ORDER BY abc_class ASC
    `),
    crmPool.query(`
      SELECT COALESCE(NULLIF(acquisition_origin, ''), 'em_analise') AS origin,
             COUNT(*) AS count,
             COALESCE(SUM(rfv_v_total), 0) AS revenue
      FROM crm_customers
      GROUP BY 1
      ORDER BY revenue DESC, count DESC
      LIMIT 8
    `),
    crmPool.query(`
      SELECT COALESCE(
               (ARRAY_AGG(NULLIF(TRIM(assigned_name), '') ORDER BY LENGTH(TRIM(assigned_name))) FILTER (WHERE NULLIF(TRIM(assigned_name), '') IS NOT NULL))[1],
               MAX(assigned_to), 'Sem responsável') AS owner,
             COUNT(*) FILTER (WHERE status = 'pendente') AS pendentes,
             COUNT(*) FILTER (WHERE status = 'concluida') AS concluidas
      FROM crm_tasks
      -- Agrupa por e-mail: a mesma pessoa pode ter tarefas com nomes diferentes (ex.: "Lidiane" e "Lidiane — Comercial")
      GROUP BY LOWER(COALESCE(NULLIF(TRIM(assigned_to), ''), NULLIF(TRIM(assigned_name), ''), ''))
      ORDER BY pendentes DESC
      LIMIT 8
    `),
    crmPool.query(`
      SELECT funnel_slug, COUNT(*) AS count
      FROM crm_opportunities
      WHERE status = 'aberta'
      GROUP BY funnel_slug
    `),
    crmPool.query(`
      SELECT
        COALESCE(SUM(net_amount), 0) AS total_volume,
        COALESCE(SUM(net_amount) FILTER (WHERE origin = 'distribuicao'), 0) AS dist_revenue,
        COALESCE(SUM(net_amount) FILTER (WHERE origin = 'representacao'), 0) AS rep_volume,
        COALESCE(SUM(commission_amount) FILTER (WHERE origin = 'representacao'), 0) AS rep_commission,
        COUNT(*) AS total_orders
      FROM crm_orders
      WHERE ${ORD}
    `, fp),
    crmPool.query(`
      SELECT COUNT(*) AS buyers_count, COUNT(*) FILTER (WHERE n >= 2) AS recurrent_count
      FROM (SELECT customer_id, COUNT(*) AS n FROM crm_orders WHERE ${ORD} AND customer_id IS NOT NULL GROUP BY customer_id) x
    `, fp),
    crmPool.query(`
      SELECT
        COUNT(*) AS risk_count,
        COALESCE(SUM(rfv_v_total), 0) AS risk_revenue
      FROM crm_customers
      WHERE abc_class IN ('A', 'B') AND rfv_r_days > 90
        AND (is_inactive IS FALSE OR is_inactive IS NULL)
    `),
    crmPool.query(`
      SELECT
        COUNT(*) AS analyzed_count,
        AVG(NULLIF((analysis->>'first_response_seconds')::numeric, 0)) AS avg_first_resp_sec,
        COUNT(*) FILTER (WHERE (analysis->>'converted')::boolean IS TRUE) AS converted_count
      FROM crm_kommo_analyzed_talks
      WHERE COALESCE(analysis->>'conversation_category', 'lead_comercial') = 'lead_comercial'
    `).catch(() => ({ rows: [{}] })),
    crmPool.query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'active') AS active_count,
        COALESCE(SUM(monthly_price) FILTER (WHERE status = 'active'), 0) AS mrr,
        COUNT(*) FILTER (WHERE status = 'active' AND next_visit_date < CURRENT_DATE) AS overdue_visits
      FROM subscriptions
    `).catch(() => ({ rows: [{}] })),
    crmPool.query(`
      SELECT TO_CHAR(order_date, 'YYYY-MM') AS ym,
             COUNT(*) AS orders,
             COALESCE(SUM(net_amount), 0) AS revenue
      FROM crm_orders
      WHERE ${ORD} AND order_date IS NOT NULL
      GROUP BY 1
      ORDER BY 1 DESC
      LIMIT 6
    `, fp),
    crmPool.query(`
      SELECT c.id, c.name, c.abc_class, COUNT(*) AS rfv_f_count, c.rfv_r_days, COALESCE(SUM(o.net_amount), 0) AS total
      FROM crm_orders o JOIN crm_customers c ON c.id = o.customer_id
      WHERE ${ORD.replace(/\b(status|order_date|origin|supplier)\b/g, 'o.$1')}
      GROUP BY c.id, c.name, c.abc_class, c.rfv_r_days
      HAVING SUM(o.net_amount) > 0
      ORDER BY total DESC
      LIMIT 5
    `, fp),
    crmPool.query(`
      SELECT COALESCE(NULLIF(supplier, ''), 'Athena') AS supplier,
             COUNT(*) AS orders,
             COALESCE(SUM(net_amount), 0) AS revenue
      FROM crm_orders
      WHERE ${ORD}
      GROUP BY 1
      ORDER BY revenue DESC
      LIMIT 6
    `, fp),
    crmPool.query(`
      SELECT
        COUNT(*) FILTER (WHERE rfv_r_days <= 30) AS r_0_30,
        COUNT(*) FILTER (WHERE rfv_r_days > 30 AND rfv_r_days <= 90) AS r_31_90,
        COUNT(*) FILTER (WHERE rfv_r_days > 90 AND rfv_r_days <= 180) AS r_91_180,
        COUNT(*) FILTER (WHERE rfv_r_days > 180 AND rfv_r_days <= 365) AS r_181_365,
        COUNT(*) FILTER (WHERE rfv_r_days > 365) AS r_366_plus
      FROM crm_customers
      WHERE rfv_r_days IS NOT NULL
    `),
  ]);

  const f = finRes.rows[0] || {};
  const b = buyersRes.rows[0] || {};
  const rk = riskRes.rows[0] || {};
  const km = kommoRes.rows[0] || {};
  const sb = subRes.rows[0] || {};
  const rc = recencyRes.rows[0] || {};

  const totalVolume = Number(f.total_volume || 0);
  const totalOrders = Number(f.total_orders || 0);
  const buyersCount = Number(b.buyers_count || 0);
  const recurrentCount = Number(b.recurrent_count || 0);
  const analyzedCount = Number(km.analyzed_count || 0);
  const convertedCount = Number(km.converted_count || 0);

  const payload = {
    scope: isAdmin ? 'admin' : 'member',
    taskSummary,
    financials: isAdmin ? {
      totalVolume,
      distRevenue: Number(f.dist_revenue || 0),
      repVolume: Number(f.rep_volume || 0),
      repCommission: Number(f.rep_commission || 0),
      totalOrders,
      avgTicket: totalOrders > 0 ? totalVolume / totalOrders : 0,
      buyersCount,
      recurrentPct: buyersCount > 0 ? Math.round((recurrentCount / buyersCount) * 100) : 0,
    } : null,
    atRisk: isAdmin ? {
      customersCount: Number(rk.risk_count || 0),
      revenueAtRisk: Number(rk.risk_revenue || 0),
    } : null,
    kommoSla: isAdmin ? {
      analyzedCount,
      avgFirstRespMin: km.avg_first_resp_sec ? Math.round(Number(km.avg_first_resp_sec) / 60) : null,
      convertedCount,
      conversionRate: analyzedCount > 0 ? Math.round((convertedCount / analyzedCount) * 100) : 0,
    } : null,
    subscriptions: {
      activeCount: Number(sb.active_count || 0),
      mrr: Number(sb.mrr || 0),
      overdueVisits: Number(sb.overdue_visits || 0),
    },
    monthlyRevenue: isAdmin ? monthlyRes.rows.reverse().map((r) => ({ ym: r.ym, orders: Number(r.orders), revenue: Number(r.revenue) })) : [],
    topCustomers: isAdmin ? topCustRes.rows.map((r) => ({ id: r.id, name: r.name, abc: r.abc_class, orders: Number(r.rfv_f_count || 0), recency: r.rfv_r_days, total: Number(r.total) })) : [],
    supplierBreakdown: isAdmin ? supplierRes.rows.map((r) => ({ supplier: r.supplier, orders: Number(r.orders), revenue: Number(r.revenue) })) : [],
    recencyBands: isAdmin ? [
      { key: '0-30', label: '0–30 dias (Quentes)', count: Number(rc.r_0_30 || 0) },
      { key: '31-90', label: '31–90 dias (Ativos)', count: Number(rc.r_31_90 || 0) },
      { key: '91-180', label: '91–180 dias (Esfriando)', count: Number(rc.r_91_180 || 0) },
      { key: '181-365', label: '181–365 dias (Frios)', count: Number(rc.r_181_365 || 0) },
      { key: '366+', label: '366+ dias (Dormentes)', count: Number(rc.r_366_plus || 0) },
    ] : [],
    abcBreakdown: abcRes.rows.map((r) => ({ label: r.label, count: Number(r.count), revenue: Number(r.revenue) })),
    originBreakdown: originRes.rows.map((r) => ({ origin: r.origin, count: Number(r.count), revenue: Number(r.revenue || 0) })),
    teamTasks: isAdmin ? teamTasksRes.rows.map((r) => ({ owner: r.owner, pendentes: Number(r.pendentes), concluidas: Number(r.concluidas) })) : [],
    handoffsByFunnel: handoffRes.rows.map((r) => ({ funnel: r.funnel_slug, count: Number(r.count) })),
    planoDiretor: isAdmin ? await getPlanoDiretorIndicators({ overdueTasks: Number(taskSummary?.atrasadas || 0), filters }).catch((e) => ({ error: e.message })) : null,
    filters,
    filterOptions: isAdmin ? {
      suppliers: (await crmPool.query(`SELECT DISTINCT COALESCE(NULLIF(supplier, ''), 'Athena') AS s FROM crm_orders WHERE status IN ('valido','confirmado') ORDER BY 1`).catch(() => ({ rows: [] }))).rows.map((r) => r.s),
    } : null,
    updatedAt: new Date().toISOString(),
  };
  dashboardOverviewCache.set(cacheKey, { ts: Date.now(), data: payload });
  return payload;
}

/**
 * Indicadores gerenciais e alertas do Plano Diretor (seção 10) que dependem de oportunidades e da Reconecta.
 * Sem dados, os números ficam 0/null (ausência de dados apresentada como tal, sem divisão por zero).
 */
async function getPlanoDiretorIndicators({ overdueTasks = 0, filters = {} } = {}) {
  if (!crmPool) return null;
  const f = normalizeOverviewFilters(filters);
  const slug = f.modality === 'distribuicao' ? 'comercial_dist' : f.modality === 'representacao' ? 'comercial_rep' : null;
  // $1 de, $2 até, $3 modalidade (pedido), $4 fornecedor, $5 funil da modalidade (oportunidade)
  const P = [f.from, f.to, f.modality, f.supplier, slug];
  const ORDF = (a) => `${a}.status IN ('valido','confirmado','devolvido_parcial')
       AND ($1::date IS NULL OR ${a}.order_date >= $1::date) AND ($2::date IS NULL OR ${a}.order_date <= $2::date)
       AND ($3::text IS NULL OR ${a}.origin = $3::text) AND ($4::text IS NULL OR COALESCE(NULLIF(${a}.supplier, ''), 'Athena') = $4::text)`;
  const OPPF = `($5::text IS NULL OR funnel_slug = $5::text)`;
  const own = f.owner;
  const PERIOD = (col) => `($1::date IS NULL OR ${col} >= $1::date) AND ($2::date IS NULL OR ${col} < $2::date + 1)`;
  const OPEN = "('pendente','em_andamento','aguardando_resposta','reagendada')";
  const [conv, react, origin, demand, demandList, demandByOwner, aNoContact, oppDue, quotesStale, issues, mapped] = await Promise.all([
    crmPool.query(`SELECT COUNT(*) FILTER (WHERE status = 'ganha')::int AS won, COUNT(*) FILTER (WHERE status = 'perdida')::int AS lost
                     FROM crm_opportunities
                    WHERE ${OPPF} AND ${PERIOD('COALESCE(closed_at, updated_at)')} AND ($3::text IS NULL OR TRUE) AND ($4::text IS NULL OR TRUE)
                      AND ($6::text IS NULL OR LOWER(COALESCE(assigned_to, '')) = $6::text)`, [...P, own]),
    // Reativados: compradores antigos (90+ dias sem comprar antes da 1ª abordagem da Reconecta) que voltaram a comprar
    crmPool.query(`
      WITH ap AS (SELECT customer_id, MIN(created_at)::date AS first_at FROM crm_tasks WHERE task_category = 'reconecta' GROUP BY 1),
      x AS (
        SELECT ap.customer_id, ap.first_at,
               (SELECT MAX(o.order_date) FROM crm_orders o WHERE o.customer_id = ap.customer_id
                  AND o.status IN ('valido','confirmado','devolvido_parcial') AND o.order_date < ap.first_at) AS before_at,
               (SELECT SUM(o.net_amount) FROM crm_orders o WHERE o.customer_id = ap.customer_id
                  AND ${ORDF('o')} AND o.order_date >= ap.first_at) AS after_value
          FROM ap)
      SELECT COUNT(*)::int AS customers, COALESCE(SUM(after_value), 0) AS volume,
             (SELECT COUNT(*)::int FROM ap) AS approached
        FROM x WHERE after_value IS NOT NULL AND before_at IS NOT NULL AND before_at < x.first_at - 90 AND ($5::text IS NULL OR TRUE)`, P),
    // Vendas originadas no pós-vendas/Reconecta: pedido vinculado ao card ganho da oportunidade (sem dupla atribuição)
    crmPool.query(`
      SELECT COUNT(*)::int AS orders, COALESCE(SUM(ord.net_amount), 0) AS volume
        FROM crm_orders ord
       WHERE ${ORDF('ord')}
         AND ord.id IN (SELECT l.source_order_id FROM crm_opportunities op JOIN crm_leads l ON l.id = op.lead_id
                         WHERE op.origin IN ('handoff_pos_venda','reconecta') AND l.source_order_id IS NOT NULL)
         AND ($5::text IS NULL OR TRUE)`, P),
    crmPool.query(`SELECT COUNT(*)::int AS open, COALESCE(SUM(quantity), 0) AS quantity, COALESCE(SUM(estimated_value), 0) AS value,
                          COUNT(*) FILTER (WHERE estimated_value IS NULL)::int AS without_value
                     FROM crm_opportunities WHERE status = 'aberta' AND ($1::text IS NULL OR funnel_slug = $1::text)
                      AND ($2::text IS NULL OR LOWER(COALESCE(assigned_to, '')) = $2::text)`, [slug, own]),
    crmPool.query(`SELECT op.id, op.desired_product, op.quantity, op.expected_date, op.estimated_value, op.assigned_name, op.lead_id,
                          c.id AS customer_id, c.name AS customer_name
                     FROM crm_opportunities op JOIN crm_customers c ON c.id = op.customer_id
                    WHERE op.status = 'aberta' AND ($1::text IS NULL OR op.funnel_slug = $1::text)
                      AND ($2::text IS NULL OR LOWER(COALESCE(op.assigned_to, '')) = $2::text)
                    ORDER BY op.expected_date ASC NULLS LAST, op.created_at DESC LIMIT 8`, [slug, own]),
    crmPool.query(`SELECT COALESCE(NULLIF(assigned_name, ''), assigned_to, 'Sem responsável') AS owner, COUNT(*)::int AS open,
                          COALESCE(SUM(estimated_value), 0) AS value
                     FROM crm_opportunities WHERE status = 'aberta' AND ($1::text IS NULL OR funnel_slug = $1::text)
                      AND ($2::text IS NULL OR LOWER(COALESCE(assigned_to, '')) = $2::text) GROUP BY 1 ORDER BY 2 DESC`, [slug, own]),
    crmPool.query(`SELECT COUNT(*)::int AS n FROM crm_customers c
                    WHERE c.abc_class = 'A' AND (c.is_inactive IS FALSE OR c.is_inactive IS NULL)
                      AND COALESCE(c.contact_preference, 'permitido') <> 'nao_contatar'
                      AND NOT EXISTS (SELECT 1 FROM crm_tasks t WHERE t.customer_id = c.id AND t.status IN ${OPEN})`),
    crmPool.query(`SELECT COUNT(*) FILTER (WHERE expected_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 7)::int AS soon,
                          COUNT(*) FILTER (WHERE expected_date < CURRENT_DATE)::int AS past
                     FROM crm_opportunities WHERE status = 'aberta'`),
    crmPool.query(`SELECT COUNT(*)::int AS n FROM crm_leads l JOIN crm_stages st ON st.id = l.stage_id
                    WHERE st.title ~* 'or[cç]amento|proposta' AND NOT st.is_won AND NOT st.is_lost
                      AND l.updated_at < NOW() - INTERVAL '7 days'`),
    crmPool.query(`SELECT COUNT(*)::int AS n FROM crm_interactions WHERE is_issue IS TRUE AND COALESCE(issue_status, 'aberta') <> 'resolvida'`),
    (f.from || f.to)
      ? crmPool.query(`SELECT COUNT(*)::int AS n FROM crm_opportunities WHERE ${PERIOD('created_at')} AND ${OPPF} AND ($3::text IS NULL OR TRUE) AND ($4::text IS NULL OR TRUE)`, P)
      : crmPool.query(`SELECT COUNT(*)::int AS n FROM crm_opportunities WHERE created_at >= date_trunc('month', NOW()) AND ($1::text IS NULL OR funnel_slug = $1::text)`, [slug]),
  ]);
  // Execução operacional (Plano Diretor 10): previstas, concluídas, atrasadas e respostas, no período (padrão: mês atual)
  const hasPeriod = Boolean(f.from || f.to);
  const EXP = (col) => (hasPeriod ? PERIOD(col) : `${col} >= date_trunc('month', (NOW() AT TIME ZONE 'America/Sao_Paulo'))`);
  const { rows: [ex] } = await crmPool.query(`
    SELECT COUNT(*) FILTER (WHERE ${EXP('due_date')} AND status <> 'cancelada')::int AS planned,
           COUNT(*) FILTER (WHERE status = 'concluida' AND ${EXP("(completed_at AT TIME ZONE 'America/Sao_Paulo')::date")})::int AS completed,
           COUNT(*) FILTER (WHERE status IN ${OPEN} AND due_date < (NOW() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS overdue,
           COUNT(*) FILTER (WHERE status = 'concluida' AND COALESCE(channel, '') <> 'interno'
                             AND ${EXP("(completed_at AT TIME ZONE 'America/Sao_Paulo')::date")})::int AS contacts,
           COUNT(*) FILTER (WHERE status = 'concluida' AND COALESCE(channel, '') <> 'interno'
                             AND ${EXP("(completed_at AT TIME ZONE 'America/Sao_Paulo')::date")}
                             AND outcome IS NOT NULL AND outcome !~* '^(sem resposta|adiada|cancelad|conciliad)')::int AS responses
      FROM crm_tasks
     WHERE ($6::text IS NULL OR LOWER(COALESCE(assigned_to, '')) = $6::text)
       AND ($3::text IS NULL OR TRUE) AND ($4::text IS NULL OR TRUE) AND ($5::text IS NULL OR TRUE)
       AND ($1::date IS NULL OR TRUE) AND ($2::date IS NULL OR TRUE)`, [...P, own]);
  const c = conv.rows[0];
  const closed = c.won + c.lost;
  let syncHealth = null;
  try { syncHealth = require('./crmOmieSyncService').getOmieSyncHealth(); } catch (_) { /* sem módulo */ }
  const r = react.rows[0];
  const o = origin.rows[0];
  const d = demand.rows[0];
  return {
    updated_at: new Date().toISOString(),
    conversion: { won: c.won, lost: c.lost, closed, pct: closed ? Math.round((1000 * c.won) / closed) / 10 : null },
    reactivated: { customers: r.customers, approached: r.approached, volume: Number(r.volume) },
    postSaleOrigin: { orders: o.orders, volume: Number(o.volume) },
    demand: {
      open: d.open, quantity: Number(d.quantity), value: Number(d.value), withoutValue: d.without_value,
      items: demandList.rows.map((x) => ({ ...x, quantity: Number(x.quantity), estimated_value: x.estimated_value == null ? null : Number(x.estimated_value) })),
      byOwner: demandByOwner.rows.map((x) => ({ owner: x.owner, open: x.open, value: Number(x.value) })),
    },
    execution: {
      planned: ex.planned, completed: ex.completed, overdue: ex.overdue, contacts: ex.contacts, responses: ex.responses,
      responseRate: ex.contacts ? Math.round((100 * ex.responses) / ex.contacts) : null,
      openIssues: issues.rows[0].n,
      label: hasPeriod ? 'no período' : 'no mês',
    },
    needsMappedThisMonth: mapped.rows[0].n,
    needsMappedLabel: (f.from || f.to) ? 'no período' : 'no mês',
    alerts: [
      { key: 'clientes_a_sem_contato', label: 'Clientes Curva A sem contato previsto', count: aNoContact.rows[0].n, route: '/clientes', preset: { abcFilter: 'A' } },
      { key: 'oportunidades_proximas', label: 'Oportunidades com data desejada nos próximos 7 dias', count: oppDue.rows[0].soon, route: '/funis' },
      { key: 'oportunidades_vencidas', label: 'Oportunidades com data desejada já passada', count: oppDue.rows[0].past, route: '/funis' },
      { key: 'orcamentos_sem_retorno', label: 'Orçamentos/propostas sem retorno há 7+ dias', count: quotesStale.rows[0].n, route: '/funis' },
      { key: 'pendencias_abertas', label: 'Pendências de atendimento abertas', count: issues.rows[0].n, route: '/tarefas', preset: { priorityFilter: 'P0' } },
      { key: 'tarefas_vencidas', label: 'Tarefas vencidas', count: overdueTasks, route: '/tarefas', preset: { dueFilter: 'atrasadas' } },
      { key: 'falha_sincronizacao', label: syncHealth?.last_error ? `Falha na sincronização do Omie: ${syncHealth.last_error}` : 'Falhas de sincronização do Omie',
        count: syncHealth?.last_error ? 1 : 0, route: null },
    ],
  };
}

async function updateTask(id, { status, outcome, result_type, script_sent, next_action, due_date, assigned_to, assigned_name, claimOnly = false, follow_up_date = null } = {}, actorName = 'Equipe CRM') {
  if (follow_up_date && !String(next_action || '').trim()) {
    throw new Error('Informe a próxima ação para agendar o próximo contato.');
  }
  if (!crmPool) throw new Error('Banco CRM indisponível');
  if (script_sent) {
    const missing = findMissingTemplateVars(script_sent);
    if (missing.length > 0) {
      throw new Error(`Preencha todas as variáveis do roteiro antes de enviar/concluir: ${missing.map((v) => `{{${v}}}`).join(', ')}`);
    }
  }
  const fields = [];
  const params = [];
  if (status) {
    params.push(status);
    fields.push(`status = $${params.length}`);
    if (status === 'concluida') fields.push(`completed_at = NOW()`);
    if (status === 'aguardando_resposta') fields.push(`sent_at = COALESCE(sent_at, NOW())`);
  }
  if (script_sent) {
    fields.push(`template_version = COALESCE(template_version, (SELECT version FROM crm_message_templates tpl WHERE tpl.id = crm_tasks.template_id))`);
  }
  if (outcome !== undefined) {
    params.push(outcome);
    fields.push(`outcome = $${params.length}`);
  }
  if (next_action !== undefined) {
    params.push(next_action);
    fields.push(`next_action = $${params.length}`);
  }
  if (due_date) {
    params.push(due_date);
    fields.push(`due_date = $${params.length}`);
  }
  if (assigned_to !== undefined) {
    params.push(assigned_to ? String(assigned_to).trim().toLowerCase() : null);
    fields.push(`assigned_to = $${params.length}`);
  }
  if (assigned_name !== undefined) {
    params.push(assigned_name || null);
    fields.push(`assigned_name = $${params.length}`);
  }
  if (fields.length === 0) throw new Error('Nenhum campo para atualizar');
  params.push(id);
  const atomicWhere = claimOnly
    ? `WHERE id = $${params.length} AND (assigned_to IS NULL OR TRIM(assigned_to) = '')`
    : `WHERE id = $${params.length}`;
  const res = await crmPool.query(
    `UPDATE crm_tasks SET ${fields.join(', ')}, updated_at = NOW() ${atomicWhere} RETURNING *`,
    params
  );
  if (res.rows.length === 0) {
    if (claimOnly) {
      const exists = await crmPool.query('SELECT assigned_name, assigned_to FROM crm_tasks WHERE id = $1', [id]);
      if (exists.rows.length > 0) {
        const owner = exists.rows[0].assigned_name || exists.rows[0].assigned_to || 'outro técnico';
        const conflictErr = new Error(`Esta visita já foi assumida por ${owner}.`);
        conflictErr.status = 409;
        throw conflictErr;
      }
    }
    throw new Error('Tarefa não encontrada');
  }
  const task = res.rows[0];

  // Sincroniza o técnico responsável na visita técnica e na agenda quando uma visita é assumida ou reatribuída
  if (assigned_to !== undefined && task.metadata?.visit_id) {
    const techLabel = task.assigned_name || task.assigned_to || null;
    await crmPool.query(
      `UPDATE maintenance_visits SET technician_name = $1, updated_at = NOW() WHERE id = $2`,
      [techLabel, task.metadata.visit_id]
    ).catch(() => {});
    if (task.metadata?.appointment_id) {
      await crmPool.query(
        `UPDATE crm_appointments SET technician_name = $1, updated_at = NOW() WHERE id = $2`,
        [techLabel, task.metadata.appointment_id]
      ).catch(() => {});
    }
  }

  const normResult = String(result_type || outcome || '').toLowerCase();

  // Efeitos colaterais oficiais do Plano Diretor ao concluir tarefa:
  if (status === 'concluida' && task.customer_id) {
    if (result_type === 'pendencia' || normResult.startsWith('pendencia:')) {
      const issueId = `int_iss_${crypto.randomBytes(5).toString('hex')}`;
      await crmPool.query(
        `INSERT INTO crm_interactions (id, customer_id, task_id, order_id, author_name, channel, summary, is_issue, issue_status, occurred_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,true,'aberta',NOW())`,
        [issueId, task.customer_id, task.id, task.order_id || null, actorName, task.channel || 'whatsapp', `Pendência aberta: ${outcome || task.title}`]
      ).catch(() => {});
      const p0TaskId = `tsk_${crypto.randomBytes(6).toString('hex')}`;
      await crmPool.query(
        `INSERT INTO crm_tasks (id, customer_id, order_id, task_type, task_category, campaign, channel, title, due_date, assigned_to, assigned_name, priority, status, dedup_key)
         VALUES ($1,$2,$3,'pendencia_aberta','regua','Tratativa de Pendência','interno',$4,CURRENT_DATE,$5,$6,'P0','pendente',$7)
         ON CONFLICT (dedup_key) DO NOTHING`,
        [p0TaskId, task.customer_id, task.order_id || null, `Resolver Pendência P0: ${outcome || task.title}`, NATHALIA_EMAIL, NATHALIA_NAME, `pendencia_p0:${issueId}`]
      ).catch(() => {});
      // Suspende ofertas comerciais já abertas na fila enquanto houver pendência
      await crmPool.query(
        `UPDATE crm_tasks
         SET status = 'cancelada',
             outcome = 'Suspensa automaticamente: pendência aberta',
             updated_at = NOW()
         WHERE customer_id = $1
           AND id <> $2
           AND status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')
           AND (task_category = 'reconecta' OR task_type IN ('regua_30d', 'regua_60d', 'regua_120d', 'regua_180d'))`,
        [task.customer_id, task.id]
      ).catch(() => {});
    } else if (result_type === 'recusou_contato' || normResult.includes('recusou_contato')) {
      await crmPool.query(
        `UPDATE crm_customers SET contact_preference = 'nao_contatar', allow_marketing_campaigns = false, updated_at = NOW() WHERE id = $1`,
        [task.customer_id]
      ).catch(() => {});
      await crmPool.query(
        `UPDATE crm_tasks SET status = 'cancelada', outcome = 'Cancelada: cliente recusou contato', updated_at = NOW()
         WHERE customer_id = $1 AND status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada') AND id <> $2`,
        [task.customer_id, task.id]
      ).catch(() => {});
    }
  }

  if (status === 'concluida' && task.task_category === 'reconecta') {
    await advanceReconectaAfterTask(task, result_type || outcome || '').catch(() => {});
  }
  if (status === 'concluida' && task.task_category === 'vendas') {
    await require('./crmVendasBoardSync').advanceVendasAfterTask(task, result_type || outcome || '').catch(() => {});
  }

  // Próxima ação com data (Plano Diretor 08): vira tarefa do mesmo responsável, ligada ao mesmo cliente
  if (status === 'concluida' && follow_up_date && /^\d{4}-\d{2}-\d{2}$/.test(String(follow_up_date)) && task.customer_id) {
    await crmPool.query(
      `INSERT INTO crm_tasks (id, customer_id, order_id, opportunity_id, task_type, task_category, campaign, channel, title, due_date,
                              assigned_to, assigned_name, priority, status, next_action, dedup_key)
       VALUES ($1,$2,$3,$4,'proxima_acao','contato',$5,$6,$7,$8,$9,$10,$11,'pendente',$12,$13)
       ON CONFLICT (dedup_key) DO NOTHING`,
      [`tsk_${crypto.randomBytes(6).toString('hex')}`, task.customer_id, task.order_id || null, task.opportunity_id || null,
        task.campaign || null, task.channel === 'interno' ? 'interno' : 'whatsapp',
        String(next_action).trim().slice(0, 200), String(follow_up_date), task.assigned_to, task.assigned_name,
        task.priority === 'P0' ? 'P1' : (task.priority || 'P2'), String(next_action).trim(), `proxima_acao:${task.id}`]
    ).catch((e) => console.warn('[CRM] próxima ação não agendada:', e.message));
  }

  // Se concluir tarefa de instalação/montagem direto pela Central de Tarefas, sincroniza o chamado do setor e libera pós-instalação (+1d)
  if (status === 'concluida' && (task.task_type === 'instalacao_montagem' || task.sector_ticket_id)) {
    const todayYmd = new Date().toISOString().slice(0, 10);
    if (task.sector_ticket_id) {
      await crmPool.query(
        `UPDATE crm_sector_tickets SET status = 'concluido', completed_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [task.sector_ticket_id]
      ).catch(() => {});
    }
    if (task.order_id) {
      await crmPool.query(
        `UPDATE crm_orders
         SET installation_date = COALESCE(installation_date, $2::date),
             delivery_date = COALESCE(delivery_date, $2::date),
             installation_status = 'concluida',
             updated_at = NOW()
         WHERE id = $1`,
        [task.order_id, todayYmd]
      ).catch(() => {});
      await generateReguaTasks().catch(() => {});
    }
  }

  // Concluir "Confirmar data real de entrega" sem informar a data: vale o dia da conclusão (pedido do Yago, 22/12/2026).
  // Sem isso o pedido ficava sem entrega e os passos de 7 e 15 dias pós-entrega nunca nasciam.
  if (status === 'concluida' && task.task_type === 'confirmar_entrega' && task.order_id) {
    const filled = await crmPool.query(
      `UPDATE crm_orders SET delivery_date = $2::date, updated_at = NOW()
       WHERE id = $1 AND delivery_date IS NULL`,
      [task.order_id, spDate(new Date())]
    ).catch((e) => { console.warn('[CRM] data de entrega não preenchida:', e.message); return { rowCount: 0 }; });
    if (filled.rowCount > 0) await generateReguaTasks().catch(() => {});
  }

  if (status === 'concluida' || outcome || assigned_to) {
    recordAuditLog({
      actor: { name: actorName },
      action: assigned_to ? 'task_reassigned' : status === 'concluida' ? 'task_completed' : 'task_updated',
      targetId: task.id,
      targetName: task.title,
      details: { status: task.status, assigned_to: task.assigned_to, assigned_name: task.assigned_name, outcome },
    });
    const summaryText = assigned_to
      ? `Tarefa atribuída para ${assigned_name || assigned_to} por ${actorName}`
      : `${task.title} — ${status === 'concluida' ? 'Concluída' : 'Atualizada'}${outcome ? `: ${outcome}` : ''}`;
    await crmPool.query(
      `INSERT INTO crm_interactions (id, customer_id, task_id, order_id, author_name, channel, summary, occurred_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [
        `int_${crypto.randomBytes(6).toString('hex')}`,
        task.customer_id || null,
        task.id,
        task.order_id || null,
        actorName,
        task.channel || 'whatsapp',
        summaryText,
      ]
    ).catch(() => {});
  }
  // Funis Pós-vendas e Reconecta acompanham o resultado da tarefa
  require('./crmPlanoDiretorBoards').syncCustomerSoon(task.customer_id);
  return task;
}

async function listCustomerOpenIssues(customerId) {
  if (!crmPool || !customerId) return [];
  const res = await crmPool.query(
    `SELECT id, customer_id, task_id, order_id, author_name, summary, issue_status, resolution, occurred_at
     FROM crm_interactions
     WHERE customer_id = $1 AND is_issue IS TRUE AND COALESCE(issue_status, 'aberta') <> 'resolvida'
     ORDER BY occurred_at DESC`,
    [customerId]
  );
  return res.rows;
}

async function resolveCustomerIssue(issueId, { resolution = '' } = {}, actorName = 'Equipe CRM') {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  if (!String(resolution || '').trim()) throw new Error('Descreva como a pendência foi resolvida.');
  const res = await crmPool.query(
    `UPDATE crm_interactions
     SET issue_status = 'resolvida', resolution = $2
     WHERE id = $1 AND is_issue IS TRUE
     RETURNING *`,
    [issueId, String(resolution).trim()]
  );
  if (res.rows.length === 0) throw new Error('Pendência não encontrada.');
  const issue = res.rows[0];

  await crmPool.query(
    `UPDATE crm_tasks
     SET status = 'concluida', outcome = $2, completed_at = NOW(), updated_at = NOW()
     WHERE dedup_key = $1 AND status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')`,
    [`pendencia_p0:${issueId}`, `Resolvida por ${actorName}: ${resolution}`]
  ).catch(() => {});

  const followTask = await schedulePostIssueReturn(issue.customer_id, issue.summary).catch(() => null);
  require('./crmPlanoDiretorBoards').syncCustomerSoon(issue.customer_id);
  return { issue, followUpTask: followTask };
}

async function updateOrderLifecycle(orderId, { delivery_date, installation_date, needs_installation, status, return_amount } = {}, actorName = 'Equipe CRM') {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  const fields = [];
  const params = [];
  if (delivery_date !== undefined) {
    params.push(delivery_date || null);
    fields.push(`delivery_date = $${params.length}`);
  }
  if (installation_date !== undefined) {
    params.push(installation_date || null);
    fields.push(`installation_date = $${params.length}`);
    if (installation_date) {
      fields.push(`needs_installation = true`);
      fields.push(`installation_status = 'concluida'`);
    }
  }
  if (needs_installation !== undefined && !installation_date) {
    params.push(Boolean(needs_installation));
    fields.push(`needs_installation = $${params.length}`);
    fields.push(`installation_status = CASE WHEN $${params.length}::boolean THEN 'aguardando_instalacao' ELSE 'nao_aplicavel' END`);
  }
  if (status) {
    params.push(status);
    fields.push(`status = $${params.length}`);
  }
  if (return_amount !== undefined) {
    params.push(Number(return_amount || 0));
    fields.push(`return_amount = $${params.length}`);
    fields.push(`net_amount = GREATEST(0, COALESCE(gross_amount, net_amount, 0) - COALESCE(discount_amount, 0) - $${params.length})`);
  }
  if (fields.length === 0) throw new Error('Nenhum campo de ciclo do pedido informado.');
  params.push(orderId);
  const res = await crmPool.query(
    `UPDATE crm_orders SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
    params
  );
  if (res.rows.length === 0) throw new Error('Pedido não encontrado.');
  const order = res.rows[0];

  recordAuditLog({
    actor: { name: actorName },
    action: 'order_lifecycle_updated',
    targetId: order.id,
    targetName: `Pedido ${order.external_id || order.id}`,
    details: { delivery_date: order.delivery_date, installation_date: order.installation_date, needs_installation: order.needs_installation, status: order.status },
  });

  if (order.status === 'cancelado' || order.status === 'devolvido') {
    await crmPool.query(
      `UPDATE crm_sector_tickets SET status = 'cancelado', updated_at = NOW() WHERE order_id = $1 AND status NOT IN ('concluido', 'cancelado')`,
      [order.id]
    ).catch(() => {});
  } else if (order.installation_date) {
    await crmPool.query(
      `UPDATE crm_sector_tickets SET status = 'concluido', completed_at = COALESCE(completed_at, NOW()), updated_at = NOW() WHERE order_id = $1 AND status <> 'concluido'`,
      [order.id]
    ).catch(() => {});
    await crmPool.query(
      `UPDATE crm_tasks SET status = 'concluida', outcome = 'Instalação registrada no pedido', completed_at = COALESCE(completed_at, NOW()), updated_at = NOW()
       WHERE order_id = $1 AND task_type = 'instalacao_montagem' AND status <> 'concluida'`,
      [order.id]
    ).catch(() => {});
  } else if (needs_installation === true) {
    const made = await ensureOrderInstallationTicket(order.id, { actorName })
      .catch((e) => { console.error('[CRM] Falha ao abrir chamado de montagem do pedido', order.id, e.message); return null; });
    if (made?.ticket) {
      // Aguardando montagem: as tarefas da régua desse pedido saem da fila do vendedor e passam para Montagem
      await crmPool.query(
        `UPDATE crm_tasks
         SET status = 'cancelada',
             outcome = 'Aguardando montagem: passou para Assistência e Montagem (pedido marcado por ' || $2 || ')',
             updated_at = NOW()
         WHERE order_id = $1 AND task_category = 'regua' AND status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')`,
        [order.id, String(actorName || 'Equipe CRM')]
      ).catch((e) => console.error('[CRM] Falha ao tirar tarefas da régua do pedido', order.id, e.message));
    }
  }

  await generateReguaTasks().catch(() => {});
  try {
    const crmIntelligenceService = require('./crmIntelligenceService');
    await crmIntelligenceService.recalculateIntelligence();
  } catch (_) {}

  require('./crmPlanoDiretorBoards').syncCustomerSoon(order?.customer_id);
  return order;
}

// Motivos rápidos do reagendamento (a pessoa escolhe um e explica no texto)
const RESCHEDULE_REASONS = {
  nao_atendeu: 'Cliente não atendeu',
  ausente_visita: 'Cliente não estava no local da visita',
  pediu_retorno: 'Cliente pediu para retornar depois',
  sem_resposta: 'Sem resposta no WhatsApp',
  aguardando_cliente: 'Aguardando informação do cliente',
  imprevisto_equipe: 'Imprevisto da equipe',
  outro: 'Outro motivo',
};

const brDay = (ymd) => String(ymd || '').slice(0, 10).split('-').reverse().join('/');

/**
 * Reagendar tarefa (manual, nunca automático): nova data escolhida pela pessoa (a tela sugere +3, +5, +7, +10 dias)
 * e motivo obrigatório (o tipo basta; texto opcional, exceto em "Outro"). Cada reagendamento fica no histórico da tarefa: "Reagendada por X de A para B. Motivo: …".
 */
async function rescheduleTask(id, { due_date, reason_type = '', reason = '' } = {}, actorName = 'Equipe CRM') {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  // O tipo do motivo já justifica; o texto é complemento opcional, obrigatório só em "Outro motivo"
  const text = String(reason || '').trim();
  const type = RESCHEDULE_REASONS[reason_type] ? reason_type : null;
  if (!type) throw new Error('Escolha o motivo do reagendamento.');
  if (type === 'outro' && text.length < 3) throw new Error('Em "Outro motivo", escreva qual foi o motivo.');
  const ymd = String(due_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || Number.isNaN(new Date(`${ymd}T12:00:00Z`).getTime())) throw new Error('Escolha a nova data.');
  const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // Brasília
  if (ymd < today) throw new Error('A nova data não pode ser no passado.');
  const max = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);
  if (ymd > max) throw new Error('Reagendamento de no máximo 180 dias. Para mais tempo, conclua a tarefa e agende o próximo contato.');

  const cur = await crmPool.query('SELECT id, customer_id, order_id, due_date, status, channel FROM crm_tasks WHERE id = $1', [id]);
  const task = cur.rows[0];
  if (!task) throw new Error('Tarefa não encontrada');
  if (['concluida', 'cancelada'].includes(task.status)) throw new Error('Tarefa já encerrada: não dá para reagendar.');

  const label = RESCHEDULE_REASONS[type];
  const fullReason = (type === 'outro' ? text : text ? `${label}: ${text}` : label).slice(0, 1000);
  const fromYmd = task.due_date instanceof Date ? task.due_date.toISOString().slice(0, 10) : String(task.due_date || '').slice(0, 10);
  const res = await crmPool.query(
    `UPDATE crm_tasks
        SET due_date = $2, status = 'reagendada', reschedule_count = COALESCE(reschedule_count, 0) + 1,
            last_reschedule_reason = $3, last_rescheduled_at = NOW(), last_rescheduled_by = $4, updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
    [id, ymd, fullReason, actorName]
  );
  await crmPool.query(
    `INSERT INTO crm_interactions (id, customer_id, task_id, order_id, author_name, channel, summary, occurred_at)
     VALUES ($1,$2,$3,$4,$5,'reagendamento',$6,NOW())`,
    [`int_rsc_${crypto.randomBytes(5).toString('hex')}`, task.customer_id, id, task.order_id || null, actorName,
      `Reagendada por ${actorName} de ${brDay(fromYmd)} para ${brDay(ymd)}. Motivo: ${fullReason}`]
  );
  return res.rows[0];
}

async function getTaskHistory(taskId) {
  if (!crmPool || !taskId) return [];
  const res = await crmPool.query(
    `SELECT id, author_name, channel, summary, customer_reply, occurred_at AS created_at
     FROM crm_interactions
     WHERE task_id = $1
     ORDER BY occurred_at DESC
     LIMIT 30`,
    [taskId]
  );
  return res.rows;
}

const PLANO_DIRETOR_FUNNELS = [
  {
    id: 'fun_comercial_dist',
    name: 'Comercial Distribuidora',
    slug: 'comercial_dist',
    description: 'Funil fixo do Plano Diretor: Sigma Tools, Químicos SGT e Ferramentas',
    color: '#f59e0b',
    funnel_type: 'fixed_system',
    stages: [
      { id: 'stg_dist_1', title: 'Novo Lead / Handoff', color: '#64748b', order: 0, is_won: false, is_lost: false },
      { id: 'stg_dist_2', title: 'Orçamento Enviado', color: '#0ea5e9', order: 1, is_won: false, is_lost: false },
      { id: 'stg_dist_3', title: 'Negociação', color: '#f59e0b', order: 2, is_won: false, is_lost: false },
      { id: 'stg_dist_4', title: 'Venda Fechada', color: '#10b981', order: 3, is_won: true, is_lost: false },
      { id: 'stg_dist_5', title: 'Perdido', color: '#ef4444', order: 4, is_won: false, is_lost: true },
    ],
  },
  {
    id: 'fun_comercial_rep',
    name: 'Comercial Representação',
    slug: 'comercial_rep',
    description: 'Funil fixo do Plano Diretor: Equipamentos, Scanners, Elevadores e Máquinas',
    color: '#0ea5e9',
    funnel_type: 'fixed_system',
    stages: [
      { id: 'stg_rep_1', title: 'Novo Lead / Handoff', color: '#64748b', order: 0, is_won: false, is_lost: false },
      { id: 'stg_rep_2', title: 'Diagnóstico Técnico', color: '#8b5cf6', order: 1, is_won: false, is_lost: false },
      { id: 'stg_rep_3', title: 'Proposta Enviada', color: '#f59e0b', order: 2, is_won: false, is_lost: false },
      { id: 'stg_rep_4', title: 'Venda Fechada', color: '#10b981', order: 3, is_won: true, is_lost: false },
      { id: 'stg_rep_5', title: 'Perdido', color: '#ef4444', order: 4, is_won: false, is_lost: true },
    ],
  },
  {
    id: 'fun_assistencia',
    name: 'Assistência Técnica',
    slug: 'assistencia',
    description: 'Funil fixo do Plano Diretor: Chamados, Manutenção Preventiva e Garantia',
    color: '#10b981',
    funnel_type: 'fixed_system',
    stages: [
      { id: 'stg_ass_1', title: 'Chamado Aberto', color: '#64748b', order: 0, is_won: false, is_lost: false },
      { id: 'stg_ass_2', title: 'Visita Agendada', color: '#0ea5e9', order: 1, is_won: false, is_lost: false },
      { id: 'stg_ass_3', title: 'Em Execução', color: '#f59e0b', order: 2, is_won: false, is_lost: false },
      { id: 'stg_ass_4', title: 'Concluído', color: '#10b981', order: 3, is_won: true, is_lost: false },
      { id: 'stg_ass_5', title: 'Cancelado', color: '#ef4444', order: 4, is_won: false, is_lost: true },
    ],
  },
];

async function ensurePlanoDiretorFunnels() {
  if (!crmPool) return;
  for (const f of PLANO_DIRETOR_FUNNELS) {
    await crmPool.query(
      `INSERT INTO crm_funnels (id, name, slug, description, color, funnel_type)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO NOTHING`,
      [f.id, f.name, f.slug, f.description, f.color, f.funnel_type]
    ).catch(() => {});
    for (const st of f.stages) {
      await crmPool.query(
        `INSERT INTO crm_stages (id, funnel_id, title, color, "order", is_won, is_lost)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO NOTHING`,
        [st.id, f.id, st.title, st.color, st.order, st.is_won, st.is_lost]
      ).catch(() => {});
    }
  }
  // Pós-vendas e Reconecta (Plano Diretor 05) e a etapa Qualificação nos funis comerciais
  await require('./crmPlanoDiretorBoards').ensureBoardFunnels({ force: true }).catch((e) => console.warn('[Funis Plano Diretor]', e.message));
}

/**
 * Handoff Nathalia → comercial (Plano Diretor, seção 05): registra a necessidade (produto, quantidade,
 * prazo desejado, orçamento informado e contexto), cria a oportunidade, o card no funil de destino e a
 * tarefa para a gestora (ou para o setor de assistência, no funil de assistência).
 */
async function createHandoffOpportunity({
  customer_id, task_id = null, funnel_slug = 'comercial_dist', funnel_id = null, desired_product,
  quantity = null, expected_date = null, estimated_value = null, context = '', next_action = '',
  priority = 'P1', created_by = 'Nathália', origin = null, sale_mode = null, supplier = null,
}) {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  if (!customer_id || !String(desired_product || '').trim()) throw new Error('Cliente e produto/necessidade são obrigatórios.');
  const product = String(desired_product).trim();
  const qty = quantity === '' || quantity == null ? 1 : Math.max(0, Number(quantity) || 1);
  const value = estimated_value === '' || estimated_value == null ? null : Number(estimated_value);
  const desiredDate = expected_date ? String(expected_date).slice(0, 10) : null;
  const ctx = String(context || next_action || '').trim();

  await ensurePlanoDiretorFunnels();
  // O funil "Comercial Representação" foi arquivado (tudo em Vendas): representação vai para Vendas marcada como tal
  let saleMode = sale_mode;
  let saleSupplier = supplier;
  let slugWanted = funnel_slug;
  if (slugWanted === 'comercial_rep' || funnel_id === 'fun_comercial_rep') {
    slugWanted = 'comercial_dist';
    saleMode = saleMode || 'representacao';
  }
  let targetFunnel = null;
  if (funnel_id && funnel_id !== 'fun_comercial_rep') {
    targetFunnel = PLANO_DIRETOR_FUNNELS.find((f) => f.id === funnel_id) || null;
    if (!targetFunnel) {
      const f = (await crmPool.query(
        'SELECT id, slug, name FROM crm_funnels WHERE id = $1 AND COALESCE(is_archived, false) = false', [funnel_id]
      )).rows[0];
      if (!f) throw new Error('Funil de destino não encontrado ou arquivado.');
      const st = (await crmPool.query('SELECT id FROM crm_stages WHERE funnel_id = $1 ORDER BY "order" ASC LIMIT 1', [f.id])).rows[0];
      if (!st) throw new Error(`O funil ${f.name} não tem etapas.`);
      targetFunnel = { id: f.id, slug: f.slug || f.id, name: f.name, stages: [{ id: st.id }] };
    }
  }
  if (!targetFunnel) targetFunnel = PLANO_DIRETOR_FUNNELS.find((f) => f.slug === slugWanted) || PLANO_DIRETOR_FUNNELS[0];
  const isAssist = targetFunnel.slug === 'assistencia';
  const isVendas = targetFunnel.id === 'fun_comercial_dist';
  const norm = isVendas && (saleMode || saleSupplier)
    ? require('./crmService').normalizeSaleMode(saleMode, saleSupplier)
    : { sale_mode: null, supplier: null };

  // Quem assume: gestora/comercial (funis comerciais) ou o setor de assistência
  let owner = null;
  if (isAssist) {
    const sec = await resolveSectorAssignee('assistencia_montagem').catch(() => null);
    if (sec?.assigned_to) owner = { email: sec.assigned_to, name: sec.assigned_name || 'Assistência & Montagem' };
  }
  if (!owner) owner = await resolveCommercialOwner();

  // Origem: pós-venda ou Reconecta (para o indicador "vendas originadas no pós-vendas")
  let originTag = origin;
  if (!originTag && task_id) {
    const t = (await crmPool.query('SELECT task_category FROM crm_tasks WHERE id = $1', [task_id]).catch(() => ({ rows: [] }))).rows[0];
    originTag = t?.task_category === 'reconecta' ? 'reconecta' : 'handoff_pos_venda';
  }
  originTag = originTag || 'handoff_pos_venda';

  const cust = (await crmPool.query('SELECT name, phone FROM crm_customers WHERE id = $1', [customer_id])).rows[0];
  if (!cust) throw new Error('Cliente não encontrado.');

  const oppId = `opp_${crypto.randomBytes(6).toString('hex')}`;
  const leadId = `lead_hnd_${crypto.randomBytes(5).toString('hex')}`;
  const fmtVal = value != null ? ` · orçamento informado R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '';
  const notes = [
    `Handoff de ${created_by} (${originTag === 'reconecta' ? 'Reconecta' : 'pós-venda'}).`,
    `Necessidade: ${product} · quantidade ${qty}${desiredDate ? ` · prazo desejado ${desiredDate.split('-').reverse().join('/')}` : ''}${fmtVal}.`,
    ctx ? `Contexto: ${ctx}` : null,
  ].filter(Boolean).join('\n');

  // Card no funil de destino, vinculado ao cliente (sem criar cliente novo)
  await crmPool.query(
    `INSERT INTO crm_leads (id, funnel_id, stage_id, name, phone, estimated_value, priority, status, notes, assigned_to, source, customer_id, sale_mode, supplier, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,'high','active',$7,$8,$9,$10,$11,$12,NOW(),NOW())`,
    [leadId, targetFunnel.id, targetFunnel.stages[0].id, `${cust.name} — ${product}`.slice(0, 180), cust.phone || '',
      value || 0, notes, owner.email, originTag, customer_id, norm.sale_mode, norm.supplier]
  );

  const { rows: [created] } = await crmPool.query(
    `INSERT INTO crm_opportunities (
       id, customer_id, funnel_slug, stage, desired_product, quantity, estimated_value, expected_date,
       priority, origin, assigned_to, assigned_name, next_action, context, status, created_by, lead_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'aberta',$15,$16)
     RETURNING *`,
    [oppId, customer_id, targetFunnel.slug, targetFunnel.stages[0].id, product, qty, value, desiredDate,
      priority || 'P1', originTag, owner.email, owner.name, ctx || null, ctx || null, created_by, leadId]
  );

  // Tarefa para quem assume a negociação
  const due = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  await crmPool.query(
    `INSERT INTO crm_tasks (id, customer_id, opportunity_id, task_type, task_category, campaign, channel, title, due_date,
                            assigned_to, assigned_name, priority, status, next_action, dedup_key)
     VALUES ($1,$2,$3,'oportunidade_handoff','comercial','Handoff pós-venda','whatsapp',$4,$5,$6,$7,$8,'pendente',$9,$10)
     ON CONFLICT (dedup_key) DO NOTHING`,
    [`tsk_${crypto.randomBytes(6).toString('hex')}`, customer_id, oppId,
      `Oportunidade: ${product} — ${cust.name}`.slice(0, 200), due, owner.email, owner.name, priority || 'P1',
      notes.slice(0, 1000), `handoff:${oppId}`]
  ).then(() => crmNotifications.notifyTransfer({
    id: null, assigned_to: owner.email, title: `Nova oportunidade de ${created_by}: ${product} — ${cust.name}`,
  }, created_by)).catch((e) => console.warn('[Handoff] tarefa da gestora não criada:', e.message));

  if (task_id) {
    await updateTask(task_id, { status: 'concluida', outcome: `Necessidade mapeada e enviada para ${targetFunnel.name}: ${product}` }, created_by).catch(() => {});
  }
  await crmPool.query(
    `INSERT INTO crm_interactions (id, customer_id, author_name, channel, summary, occurred_at)
     VALUES ($1, $2, $3, 'interno', $4, NOW())`,
    [`int_${crypto.randomBytes(6).toString('hex')}`, customer_id, created_by,
      `Necessidade mapeada: ${product} (qtd ${qty}). Oportunidade enviada para ${targetFunnel.name}, responsável ${owner.name}.`]
  ).catch(() => {});
  recordAuditLog({
    actor: { name: created_by },
    action: 'opportunity_created',
    targetId: created.id,
    targetName: product,
    details: { funnel: targetFunnel.slug, assigned_to: owner.email, quantity: qty, expected_date: desiredDate, estimated_value: value, origin: originTag },
  });
  dashboardOverviewCache.clear();
  require('./crmPlanoDiretorBoards').syncCustomerSoon(customer_id);
  return { ...created, lead_id: leadId, funnel_id: targetFunnel.id };
}

/** Card do funil ganho/perdido/reaberto: mantém a oportunidade em sincronia (conversão comercial e demanda). */
async function syncOpportunityFromLead(leadId, { won = false, lost = false, reason = null } = {}) {
  if (!crmPool || !leadId) return null;
  const status = won ? 'ganha' : lost ? 'perdida' : 'aberta';
  const { rows: [opp] } = await crmPool.query(
    `UPDATE crm_opportunities
        SET status = $2::text, stage = COALESCE((SELECT stage_id FROM crm_leads WHERE id = $1), stage), loss_reason = CASE WHEN $2::text = 'perdida' THEN COALESCE($3::text, loss_reason) ELSE loss_reason END,
            closed_at = CASE WHEN $2::text = 'aberta' THEN NULL ELSE COALESCE(closed_at, NOW()) END, updated_at = NOW()
      WHERE lead_id = $1 RETURNING id`,
    [leadId, status, reason]
  );
  if (opp && status !== 'aberta') {
    await crmPool.query(
      `UPDATE crm_tasks SET status = 'concluida', outcome = $2, completed_at = NOW(), updated_at = NOW()
        WHERE opportunity_id = $1 AND status IN ('pendente','em_andamento','aguardando_resposta','reagendada')`,
      [opp.id, status === 'ganha' ? 'Oportunidade ganha' : `Oportunidade perdida${reason ? `: ${reason}` : ''}`]
    ).catch(() => {});
  }
  dashboardOverviewCache.clear();
  return opp || null;
}

async function listOpportunities({ funnelSlug = 'all', status = 'aberta' } = {}) {
  if (!crmPool) return [];
  const params = [];
  let where = 'WHERE 1=1';
  if (funnelSlug && funnelSlug !== 'all') {
    params.push(funnelSlug);
    where += ` AND o.funnel_slug = $${params.length}`;
  }
  if (status && status !== 'all') {
    params.push(status);
    where += ` AND o.status = $${params.length}`;
  }
  const res = await crmPool.query(
    `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone, c.abc_class, c.priority_band
     FROM crm_opportunities o
     JOIN crm_customers c ON c.id = o.customer_id
     ${where}
     ORDER BY o.created_at DESC
     LIMIT 200`,
    params
  );
  return res.rows;
}

function tokenizeForSimilarity(text) {
  return new Set(
    String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !['aqui', 'tudo', 'como', 'para', 'voce', 'esta', 'mais', 'muito', 'esse', 'essa', 'pela', 'pelo'].includes(w))
  );
}

async function autoCompleteTasksFromOutgoingMessages(customerId, outgoingMessages = [], actorName = 'Kommo Auto-Check') {
  if (!crmPool || !customerId || !Array.isArray(outgoingMessages) || outgoingMessages.length === 0) return 0;

  const pendingRes = await crmPool.query(
    `SELECT t.id, t.title, t.created_at, t.customer_id, t.order_id, t.channel, tpl.body AS template_body
     FROM crm_tasks t
     LEFT JOIN crm_message_templates tpl ON tpl.id = t.template_id
     WHERE t.customer_id = $1 AND t.status = 'pendente'`,
    [customerId]
  );
  if (pendingRes.rows.length === 0) return 0;

  let completedCount = 0;
  for (const task of pendingRes.rows) {
    const taskCreatedSec = Math.floor(new Date(task.created_at).getTime() / 1000);
    const tplTokens = tokenizeForSimilarity(task.template_body || task.title);
    if (tplTokens.size === 0) continue;

    const matchedMsg = outgoingMessages.find((m) => {
      const msgTs = Number(m.created_at || 0);
      if (msgTs > 0 && msgTs < taskCreatedSec - 300) return false; // apenas mensagens após criação da tarefa
      const msgTokens = tokenizeForSimilarity(m.text || '');
      if (msgTokens.size === 0) return false;
      let shared = 0;
      for (const w of tplTokens) {
        if (msgTokens.has(w)) shared++;
      }
      const ratio = shared / Math.min(tplTokens.size, 12);
      return shared >= 4 || ratio >= 0.35;
    });

    if (matchedMsg) {
      await updateTask(
        task.id,
        {
          status: 'concluida',
          outcome: `Concluída automaticamente via Kommo (mensagem compatível enviada em ${new Date((matchedMsg.created_at || Date.now() / 1000) * 1000).toLocaleString('pt-BR')})`,
        },
        actorName
      );
      completedCount++;
    }
  }
  return completedCount;
}

let dailyOpsSchedulerStarted = false;
function startDailyOperationsScheduler() {
  if (dailyOpsSchedulerStarted || !crmPool || require('../utils/testRunGuard').isTestRun()) return;
  dailyOpsSchedulerStarted = true;
  const runCycle = async () => {
    try {
      await ensurePlanoDiretorFunnels();
      await seedDefaultTemplates();
      const [reg, rec] = await Promise.all([generateReguaTasks(), generateReconectaTasks()]);
      const ntf = await crmNotifications.generateDueNotificationsForAll().catch(() => ({ created: 0 }));
      const brd = await require('./crmPlanoDiretorBoards').syncPlanoDiretorBoards().catch((e) => ({ created: 0, moved: 0, error: e.message }));
      console.log(`[CRM Operations] Scheduler diário executado: régua=${reg.created}, reconecta=${rec.created}, avisos=${ntf.created}, funis pós-vendas/reconecta: ${brd.created} novos, ${brd.moved} movidos`);
    } catch (err) {
      console.error('[CRM Operations] Erro no scheduler diário:', err.message);
    }
  };
  setTimeout(runCycle, 15000);
  const timer = setInterval(runCycle, 24 * 60 * 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
}

async function callOmieApi(endpoint, call, param) {
  if (!process.env.OMIE_APP_KEY || !process.env.OMIE_APP_SECRET) return null;
  const res = await fetch(`https://app.omie.com.br/api/v1/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      call,
      app_key: process.env.OMIE_APP_KEY,
      app_secret: process.env.OMIE_APP_SECRET,
      param: [param],
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) return null;
  return res.json();
}

async function getOrFetchOrderItemsFromOmie(orderId) {
  if (!crmPool || !orderId) return { items: [], source: 'none' };

  const existing = await crmPool.query(
    `SELECT id, product_name, sku, quantity, unit_price, total_price
     FROM crm_order_items
     WHERE order_id = $1
     ORDER BY created_at ASC`,
    [orderId]
  );
  if (existing.rows.length > 0) {
    return { items: existing.rows, source: 'db' };
  }

  // 0. Caminho direto: o número do pedido do Omie já está na compra (planilha ou sincronização)
  try {
    const sync = require('./crmOmieSyncService');
    const r = await sync.backfillOrderItemsFromOmie({ orderId, limit: 1 });
    if (r?.filled) {
      const again = await crmPool.query(
        `SELECT id, product_name, sku, quantity, unit_price, total_price FROM crm_order_items WHERE order_id = $1 ORDER BY created_at ASC`,
        [orderId]
      );
      if (again.rows.length > 0) return { items: again.rows, source: 'omie_synced' };
    }
  } catch (_) { /* Omie fora do ar: a tela oferece o vínculo manual */ }

  // Sem o número do pedido do Omie (ou cliente que não confere): NÃO procura pedido parecido por valor ou data
  // (regra do Yago, 29/12/2026). A tela pede o número do pedido para vincular à mão.
  return { items: [], source: 'omie_no_match' };
}

// Produto informado à mão numa compra (representação EAATA/Mahovi não passa pelo Omie)
async function addManualOrderItem(orderId, { product_name, sku = null, quantity = 1, total_price = 0 } = {}) {
  const name = String(product_name || '').trim().slice(0, 255);
  if (!crmPool || !orderId) throw new Error('Compra não informada.');
  if (!name) throw new Error('Informe o nome do produto.');
  const ord = await crmPool.query('SELECT id FROM crm_orders WHERE id = $1', [orderId]);
  if (!ord.rows[0]) throw new Error('Compra não encontrada.');
  const qty = Math.max(0.01, Number(quantity) || 1);
  const total = Math.max(0, Number(String(total_price).replace(',', '.')) || 0);
  const id = `oi_${crypto.randomBytes(6).toString('hex')}`;
  await crmPool.query(
    `INSERT INTO crm_order_items (id, order_id, product_name, sku, quantity, unit_price, total_price)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, orderId, name, String(sku || '').trim() || null, qty, Number((total / qty).toFixed(2)), total]
  );
  const items = await crmPool.query(
    'SELECT id, product_name, sku, quantity, unit_price, total_price FROM crm_order_items WHERE order_id = $1 ORDER BY created_at ASC', [orderId]);
  return { items: items.rows };
}

async function removeOrderItem(orderId, itemId) {
  if (!crmPool) throw new Error('Banco indisponível.');
  await crmPool.query('DELETE FROM crm_order_items WHERE id = $1 AND order_id = $2', [itemId, orderId]);
  const items = await crmPool.query(
    'SELECT id, product_name, sku, quantity, unit_price, total_price FROM crm_order_items WHERE order_id = $1 ORDER BY created_at ASC', [orderId]);
  return { items: items.rows };
}

async function linkOrderToOmieByNumber(orderId, omieRef) {
  if (!crmPool || !orderId || !omieRef) throw new Error('Informe o número ou código do pedido no Omie.');
  const cleanRef = String(omieRef).trim();
  const isLongCode = cleanRef.length >= 8 && /^\d+$/.test(cleanRef);
  const param = isLongCode ? { codigo_pedido: Number(cleanRef) } : { numero_pedido: cleanRef };

  const res = await callOmieApi('produtos/pedido/', 'ConsultarPedido', param);
  const p = res?.pedido_venda_produto;
  if (!p || !Array.isArray(p.det) || p.det.length === 0) {
    throw new Error(`Pedido "${cleanRef}" não encontrado no Omie ou sem itens.`);
  }

  const omieNum = String(p.cabecalho?.numero_pedido || cleanRef);
  await crmPool.query('UPDATE crm_orders SET external_id = $1, updated_at = NOW() WHERE id = $2', [omieNum, orderId]);
  await crmPool.query('DELETE FROM crm_order_items WHERE order_id = $1', [orderId]);

  const savedItems = [];
  for (const d of p.det) {
    const prod = d.produto || {};
    const itemId = `oi_${crypto.randomBytes(6).toString('hex')}`;
    const productName = require('./crmOmieSyncService').cleanOmieProductName(prod.descricao).slice(0, 255);
    const sku = prod.codigo || null;
    const qty = Number(prod.quantidade || 1);
    const unitPrice = Number(prod.valor_unitario || 0);
    const totalPrice = Number(prod.valor_total || qty * unitPrice);
    await crmPool.query(
      `INSERT INTO crm_order_items (id, order_id, product_name, sku, quantity, unit_price, total_price)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [itemId, orderId, productName, sku, qty, unitPrice, totalPrice]
    ).catch(() => {});
    savedItems.push({ id: itemId, product_name: productName, sku, quantity: qty, unit_price: unitPrice, total_price: totalPrice });
  }
  return { items: savedItems, omieOrderNumber: omieNum, source: 'omie_linked' };
}


module.exports = {
  DEFAULT_TEMPLATES,
  REGUA_MILESTONES,
  findMissingTemplateVars,
  renderTemplateBody,
  senderFirstName,
  getTaskOperationalGuidance,
  resolveCommercialOwner,
  syncOpportunityFromLead,
  getPlanoDiretorIndicators,
  resolveSectorAssignee,
  ensureOrderInstallationTicket,
  listSectorTickets,
  assignSectorTicket,
  completeSectorTicket,
  processAwaitingResponseTimeouts,
  selectReconectaTemplateCode,
  advanceReconectaAfterTask,
  schedulePostIssueReturn,
  listCustomerOpenIssues,
  resolveCustomerIssue,
  updateOrderLifecycle,
  seedDefaultTemplates,
  listTemplates,
  updateTemplateVersion,
  generateReguaTasks,
  generateReconectaTasks,
  startDailyOperationsScheduler,
  createTask,
  listTasks,
  getTaskSummary,
  getDashboardOverview,
  updateTask,
  getTaskHistory,
  rescheduleTask,
  RESCHEDULE_REASONS,
  autoCompleteTasksFromOutgoingMessages,
  getOrFetchOrderItemsFromOmie,
  linkOrderToOmieByNumber,
  addManualOrderItem,
  removeOrderItem,
  friendlyProductName,
  productPhrase,
  createHandoffOpportunity,
  ensurePlanoDiretorFunnels,
  listOpportunities,
};
