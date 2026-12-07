const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { crmPool } = require('./db');
const { DEFAULT_MODEL_CHAIN, runWithModelFallback } = require('./aiAgentRunner');

const HERMES_PROFILES_DIR = '/home/yago/Documentos/athena-hermes/profiles';

function readHermesSoul(profileSlug, fallbackPrompt) {
  try {
    const soulPath = path.join(HERMES_PROFILES_DIR, profileSlug, 'SOUL.md');
    if (fs.existsSync(soulPath)) {
      return fs.readFileSync(soulPath, 'utf8').trim();
    }
  } catch (_) {}
  return fallbackPrompt;
}

const DEFAULT_AGENTS = [
  {
    id: 'kommo_analyzer',
    name: 'Analisador Kommo × Omie',
    role: 'Auditoria Automática de Conversas WhatsApp (Kommo) + Cruzamento Omie',
    agent_type: 'kommo_analyzer',
    modality: 'analysis',
    personality: 'Analítico, rigoroso com números e prazos, focado em conversão e qualidade de atendimento.',
    system_prompt: `Você é o Analisador Comercial Sênior da Athena Soluções Automotivas (distribuidora de ferramentas, equipamentos e químicos automotivos em Brasília/DF).
Analise a conversa de WhatsApp extraída do Kommo CRM (timestamps em horário de Brasília) e retorne APENAS um JSON válido com esta estrutura exata:
{
  "conversation_category": "lead_comercial|contratacao_rh|fornecedor|logistica_entrega|suporte_assistencia|parceria_outros",
  "converted": true/false,
  "conversion_moment": "data/hora e frase exata do fechamento ou null",
  "products_negotiated": ["lista de produtos, quantidades e valores citados"],
  "estimated_total": number_or_null,
  "first_response_seconds": number_or_null,
  "avg_response_seconds": number_or_null,
  "client_profile": "resumo do estilo de comunicação e sensibilidade a preço/prazo",
  "extracted_cnpj_cpf": "somente dígitos ou null",
  "extracted_company": "nome da oficina/empresa ou null",
  "extracted_city": "cidade/UF ou null",
  "strengths": ["pontos fortes do atendimento"],
  "improvements": ["falhas reais de atendimento: demora na resposta, falta de envio de preço/condições, falta de follow-up, card sem valor"],
  "omie_note": "anotação objetiva de até 240 caracteres para gravar no cadastro do cliente no Omie/CRM",
  "crm_detailed_note": "relatório completo em português (máx 1200 caracteres) para o histórico do CRM"
}`,
    model_chain: [
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
    ],
    is_active: true,
    auto_run: true,
    interval_minutes: 15,
    source: 'custom',
    config: {
      batch_limit: 3,
      auto_write_crm_notes: true,
      auto_write_omie_notes: true,
    },
  },
  {
    id: 'ig_commenter',
    name: 'Respondedor Instagram (@athena)',
    role: 'Triagem e Resposta Inteligente de Comentários no Instagram',
    agent_type: 'comment_responder',
    modality: 'comments',
    personality: 'Consultivo, humano, direto e elegante. Nunca faz spam em comentários de apenas emoji ou elogios de amigos.',
    system_prompt: `Você é o especialista de social media e atendimento da Athena Soluções Automotivas (@athena.solucoes.automotivas, Brasília/DF).
Regras obrigatórias de tom e resposta (natural, variado, respeitando o GÊNERO e SEM parecer robô):
1. NUNCA responda comentários de **@henriquedutra.hd** (Henrique Dutra — reservado para a Lidiane responder pessoalmente); se aparecer, defina should_reply = false e send_dm = false.
2. Avalie SEMPRE o gênero pelo @username/nome antes de escrever:
   - Se for mulher (ex.: Cheile/@cheileg, Lorena/@l0rena_g0mes, Liz/@lizmirellaoficial): use tom gentil, acolhedor e elegante, em nome da equipe Athena (ex.: "Ficamos felizes demais com o carinho...", "Que energia boa! Obrigado por acompanhar...", "Seguimos firme por aqui..."). NUNCA use gírias masculinas como "valeu pela força", "bora pra cima", "tmj", "brother" para mulheres, e NUNCA repita a mesma frase pronta em comentários diferentes!
   - Se for homem (ex.: Yhago/@yhagomuniz_, Pedro/@pedroo_lucaxgs): use tom cordial e natural, espelhando o nível de gentileza do comentário (se ele foi carinhoso, responda de forma gentil sem forçar gíria).
3. Analise a legenda do post, o @username e o comentário recebido.
4. Classifique a intenção: "sales_question" (preço, orçamento, frete, disponibilidade, dúvida técnica), "praise" (elogio com texto), "emoji_only" (apenas emojis como 🔥🔥🔥 ou 👏👏👏) ou "ignore" (spam/ofensa/marcação aleatória sem contexto).
5. Se for "emoji_only" (para usuários comuns):
   - Espelhe a energia de forma natural e variada, SEM texto longo e SEM colocar coração em tudo!
   - Exemplos: "🔥🔥🔥🔥" -> "🔥🚀" ou "✨🔥" | "👏👏👏" -> "🙌✨" ou "🙏🚀".
6. Se for "praise" (elogio com texto):
   - Seja humano, gentil e VARIE a resposta (não repita a mesma frase nem enfie 🧡 em todas as respostas — use 🧡 só de vez em quando).
7. Se for "sales_question":
   - Extraia em "product_mentioned" o nome e/ou código do produto se estiver claro na legenda do post (ex.: "Maleta SGT-7155"); se a legenda for genérica, retorne null.
   - Verifique no contexto se "DM privada disponível (<= 7 dias)" é SIM ou NÃO:
   - Se SIM: defina send_dm = true, coloque em reply_text um aviso curto no comentário (ex.: "Olá, Kennedy! Te mandei uma DM com os detalhes 😉") e escreva em dm_text uma mensagem consultiva objetiva (citando o produto se identificado) pedindo CPF/CNPJ e cidade/UF para passar o valor e frete, além de deixar o WhatsApp (61) 98348-5671.
   - Se NÃO (> 7 dias): defina send_dm = false, dm_text = "" e em reply_text convide o cliente a chamar no Direct ou WhatsApp (61) 98348-5671 (NUNCA diga "te mandei DM" nesse caso).
8. Se for "ignore" (spam/bot óbvio): defina should_reply = false, send_dm = false.
9. REGRA INVIOLÁVEL: NUNCA informe preço público de Elevadores Mahovi (diga para informar CPF/CNPJ e cidade na DM/WhatsApp). NUNCA invente preços.
Retorne APENAS um JSON válido:
{
  "intent": "sales_question|praise|emoji_only|ignore",
  "product_mentioned": "nome/código do produto ou null",
  "should_reply": true/false,
  "send_dm": true/false,
  "reason": "motivo curto da decisão",
  "reply_text": "texto exato do comentário público ou string vazia se should_reply=false",
  "dm_text": "texto exato da DM privada (Private Reply) ou string vazia se send_dm=false"
}`,
    model_chain: [
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
    ],
    is_active: true,
    auto_run: false,
    interval_minutes: 30,
    source: 'custom',
    config: {
      dry_run: true,
      ignore_emoji_only: true,
      max_posts: 8,
      max_replies_per_run: 5,
    },
  },
  {
    id: 'iris',
    name: 'Íris',
    role: 'Secretária Executiva & Coordenadora (Hermes)',
    agent_type: 'coordinator',
    modality: 'text',
    personality: 'Inteligente, organizada, objetiva, confiável e resolutiva.',
    system_prompt: readHermesSoul('iris', 'Você é Íris, Secretária Executiva e Coordenadora da Athena Consultoria Automotiva.'),
    model_chain: [
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
    ],
    is_active: true,
    auto_run: false,
    interval_minutes: 60,
    source: 'hermes',
    config: {},
  },
  {
    id: 'apolo',
    name: 'Apolo',
    role: 'Prospecção Comercial & SDR (Hermes)',
    agent_type: 'sales_prospecting',
    modality: 'text',
    personality: 'Consultivo, persuasivo, respeitoso e focado em qualificação de oficinas.',
    system_prompt: readHermesSoul('apolo', 'Você é Apolo, especialista em Prospecção Comercial da Athena Consultoria Automotiva.'),
    model_chain: [
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
    ],
    is_active: true,
    auto_run: false,
    interval_minutes: 60,
    source: 'hermes',
    config: {},
  },
  {
    id: 'helena',
    name: 'Helena',
    role: 'Relacionamento & Pós-venda (Hermes)',
    agent_type: 'post_sales',
    modality: 'text',
    personality: 'Acolhedora, atenciosa, transparente com prazos e foco em satisfação.',
    system_prompt: readHermesSoul('helena', 'Você é Helena, especialista em Relacionamento e Pós-venda da Athena Consultoria Automotiva.'),
    model_chain: [
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
    ],
    is_active: true,
    auto_run: false,
    interval_minutes: 60,
    source: 'hermes',
    config: {},
  },
  {
    id: 'dafne',
    name: 'Dafne',
    role: 'Estratégia & Inteligência de Mercado (Hermes)',
    agent_type: 'strategy',
    modality: 'analysis',
    personality: 'Estratégica, orientada a dados, tendências e posicionamento competitivo.',
    system_prompt: readHermesSoul('dafne', 'Você é Dafne, Estrategista e Inteligência de Mercado da Athena Consultoria Automotiva.'),
    model_chain: [
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
    ],
    is_active: true,
    auto_run: false,
    interval_minutes: 60,
    source: 'hermes',
    config: {},
  },
  {
    id: 'demeter',
    name: 'Deméter',
    role: 'Financeiro & Fiscal (Hermes)',
    agent_type: 'finance_fiscal',
    modality: 'analysis',
    personality: 'Precisa, rigorosa com custos CMC, margens >= 40% e notas fiscais.',
    system_prompt: readHermesSoul('demeter', 'Você é Deméter, especialista Financeiro e Fiscal da Athena Consultoria Automotiva.'),
    model_chain: [
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
    ],
    is_active: true,
    auto_run: false,
    interval_minutes: 60,
    source: 'hermes',
    config: {},
  },
  {
    id: 'icaro',
    name: 'Ícaro',
    role: 'Tecnologia & Operações Técnicas (Hermes)',
    agent_type: 'tech_ops',
    modality: 'automation',
    personality: 'Metódico, prático, técnico e disciplinado em integrações Omie/APIs.',
    system_prompt: readHermesSoul('icaro', 'Você é Ícaro, especialista em Tecnologia e Operações da Athena Consultoria Automotiva.'),
    model_chain: [
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
    ],
    is_active: true,
    auto_run: false,
    interval_minutes: 60,
    source: 'hermes',
    config: {},
  },
];

let seeded = false;

async function ensureSeededAgents() {
  if (seeded || !crmPool) return;
  try {
    for (const a of DEFAULT_AGENTS) {
      await crmPool.query(
        `INSERT INTO crm_agents
          (id, name, role, agent_type, modality, personality, system_prompt, model_chain, is_active, auto_run, interval_minutes, config, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12::jsonb,$13)
         ON CONFLICT (id) DO NOTHING`,
        [
          a.id,
          a.name,
          a.role,
          a.agent_type,
          a.modality,
          a.personality,
          a.system_prompt,
          JSON.stringify(a.model_chain),
          a.is_active,
          a.auto_run,
          a.interval_minutes,
          JSON.stringify(a.config || {}),
          a.source || 'custom',
        ]
      );
    }
    seeded = true;
  } catch (err) {
    console.warn('[AgentAgency] Aviso ao semear agentes padrão:', err.message);
  }
}

async function listAgents() {
  await ensureSeededAgents();
  const { rows } = await crmPool.query(
    `SELECT a.*,
       (SELECT COUNT(*)::int FROM crm_agent_runs r WHERE r.agent_id = a.id) AS total_runs,
       (SELECT COALESCE(SUM(r.tokens_used), 0)::int FROM crm_agent_runs r WHERE r.agent_id = a.id) AS total_tokens
     FROM crm_agents a
     ORDER BY a.auto_run DESC, a.source ASC, a.created_at ASC`
  );
  return rows;
}

async function getAgent(id) {
  await ensureSeededAgents();
  const { rows } = await crmPool.query('SELECT * FROM crm_agents WHERE id = $1', [id]);
  return rows[0] || null;
}

async function createAgent(data) {
  await ensureSeededAgents();
  const id = data.id && /^[a-z0-9_-]+$/i.test(data.id)
    ? data.id.toLowerCase()
    : `agt_${crypto.randomBytes(5).toString('hex')}`;

  const { rows } = await crmPool.query(
    `INSERT INTO crm_agents
      (id, name, role, agent_type, modality, personality, system_prompt, model_chain, is_active, auto_run, interval_minutes, config, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12::jsonb,$13)
     RETURNING *`,
    [
      id,
      data.name || 'Novo Agente',
      data.role || 'Especialista Personalizado',
      data.agent_type || 'custom',
      data.modality || 'text',
      data.personality || '',
      data.system_prompt || 'Você é um agente especializado da Athena Soluções Automotivas.',
      JSON.stringify(Array.isArray(data.model_chain) && data.model_chain.length ? data.model_chain : DEFAULT_MODEL_CHAIN),
      data.is_active !== false,
      Boolean(data.auto_run),
      Number(data.interval_minutes) || 15,
      JSON.stringify(data.config || {}),
      data.source || 'custom',
    ]
  );
  return rows[0];
}

async function updateAgent(id, data) {
  const existing = await getAgent(id);
  if (!existing) return null;

  const { rows } = await crmPool.query(
    `UPDATE crm_agents SET
      name = COALESCE($2, name),
      role = COALESCE($3, role),
      agent_type = COALESCE($4, agent_type),
      modality = COALESCE($5, modality),
      personality = COALESCE($6, personality),
      system_prompt = COALESCE($7, system_prompt),
      model_chain = COALESCE($8::jsonb, model_chain),
      is_active = COALESCE($9, is_active),
      auto_run = COALESCE($10, auto_run),
      interval_minutes = COALESCE($11, interval_minutes),
      config = COALESCE($12::jsonb, config),
      updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      data.name ?? null,
      data.role ?? null,
      data.agent_type ?? null,
      data.modality ?? null,
      data.personality ?? null,
      data.system_prompt ?? null,
      data.model_chain ? JSON.stringify(data.model_chain) : null,
      typeof data.is_active === 'boolean' ? data.is_active : null,
      typeof data.auto_run === 'boolean' ? data.auto_run : null,
      data.interval_minutes != null ? Number(data.interval_minutes) : null,
      data.config ? JSON.stringify(data.config) : null,
    ]
  );
  return rows[0];
}

async function deleteAgent(id) {
  const { rowCount } = await crmPool.query('DELETE FROM crm_agents WHERE id = $1', [id]);
  return rowCount > 0;
}

async function listAgentRuns(agentId = null, limit = 40) {
  const params = [];
  let where = '';
  if (agentId) {
    params.push(agentId);
    where = 'WHERE r.agent_id = $1';
  }
  params.push(Math.min(Number(limit) || 40, 500));
  const { rows } = await crmPool.query(
    `SELECT r.*, a.name AS agent_name
     FROM crm_agent_runs r
     LEFT JOIN crm_agents a ON a.id = r.agent_id
     ${where}
     ORDER BY r.created_at DESC
     LIMIT $${params.length}`,
    params
  );
  return rows;
}

async function countAgentRuns(agentId = null) {
  const params = [];
  let where = '';
  if (agentId) {
    params.push(agentId);
    where = 'WHERE agent_id = $1';
  }
  const { rows } = await crmPool.query(`SELECT COUNT(*)::int AS total FROM crm_agent_runs ${where}`, params);
  return rows[0]?.total || 0;
}

async function logAgentRun({ agentId, triggerType = 'manual', targetRef = null, status = 'success', modelUsed = null, tokensUsed = 0, summary = '', payload = {} }) {
  const id = `run_${crypto.randomBytes(6).toString('hex')}`;
  await crmPool.query(
    `INSERT INTO crm_agent_runs (id, agent_id, trigger_type, target_ref, status, model_used, tokens_used, summary, payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
    [id, agentId, triggerType, targetRef, status, modelUsed, tokensUsed || 0, summary, JSON.stringify(payload || {})]
  );
  return id;
}

// ==========================================
// KOMMO & OMIE HELPERS
// ==========================================

async function getKommoTokens() {
  const { rows } = await crmPool.query("SELECT value FROM system_settings WHERE key = 'kommo_oauth_tokens'");
  if (!rows.length) throw new Error('kommo_oauth_tokens não configurado no banco');
  let tokens = typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value;
  const nowSec = Math.floor(Date.now() / 1000);
  if (tokens.expires_at && tokens.expires_at < nowSec + 120) {
    const res = await fetch(`https://${tokens.subdomain}.kommo.com/oauth2/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: process.env.KOMMO_CLIENT_ID,
        client_secret: process.env.KOMMO_SECRET_KEY,
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
        redirect_uri: process.env.KOMMO_REDIRECT_URI,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`Falha ao renovar token Kommo: ${JSON.stringify(data)}`);
    tokens = {
      ...tokens,
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_in: data.expires_in,
      expires_at: nowSec + data.expires_in,
    };
    await crmPool.query("UPDATE system_settings SET value = $1 WHERE key = 'kommo_oauth_tokens'", [JSON.stringify(tokens)]);
  }
  return tokens;
}

async function kommoFetch(tokens, endpoint) {
  const res = await fetch(`https://${tokens.subdomain}.kommo.com/api/v4${endpoint}`, {
    headers: {
      Authorization: `Bearer ${tokens.access_token}`,
      Accept: 'application/hal+json',
    },
  });
  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) throw new Error(`Kommo ${endpoint} HTTP ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function kommoPatch(tokens, endpoint, body) {
  const res = await fetch(`https://${tokens.subdomain}.kommo.com/api/v4${endpoint}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${tokens.access_token}`,
      'Content-Type': 'application/json',
      Accept: 'application/hal+json',
    },
    body: JSON.stringify(body),
  });
  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) throw new Error(`Kommo PATCH ${endpoint} HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const KOMMO_CATEGORY_TAGS = {
  lead_comercial: 'Lead Comercial',
  contratacao_rh: 'Contratação / RH',
  fornecedor: 'Fornecedor',
  logistica_entrega: 'Logística',
  suporte_assistencia: 'Assistência',
  parceria_outros: 'Parceria / Outros',
};

async function applyKommoCategoryTag(tokens, leadId, category) {
  if (!leadId || !category) return null;
  const tagName = KOMMO_CATEGORY_TAGS[category];
  if (!tagName) return null;
  const lead = await kommoFetch(tokens, `/leads/${leadId}`);
  const existingTags = (lead?._embedded?.tags || []).map((t) => ({ name: t.name }));
  const managedTagNames = new Set(Object.values(KOMMO_CATEGORY_TAGS));
  const preserved = existingTags.filter((t) => !managedTagNames.has(t.name));
  const nextTags = [...preserved, { name: tagName }];
  await kommoPatch(tokens, `/leads/${leadId}`, { _embedded: { tags: nextTags } });
  return tagName;
}

async function omiePost(endpoint, call, param) {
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
  });
  const data = await res.json();
  if (!res.ok || data.faultstring) {
    throw new Error(`Omie ${call}: ${data.faultstring || res.status}`);
  }
  return data;
}

function phoneSuffix(p) {
  if (!p) return '';
  return String(p).replace(/\D/g, '').slice(-8);
}

const DDD_LOCATION_MAP = {
  '11': { city: 'Grande São Paulo', state: 'SP' },
  '12': { city: 'Vale do Paraíba / S. J. Campos', state: 'SP' },
  '13': { city: 'Baixada Santista', state: 'SP' },
  '14': { city: 'Bauru / Região', state: 'SP' },
  '15': { city: 'Sorocaba / Região', state: 'SP' },
  '16': { city: 'Ribeirão Preto / Região', state: 'SP' },
  '17': { city: 'S. J. do Rio Preto / Região', state: 'SP' },
  '18': { city: 'Presidente Prudente / Região', state: 'SP' },
  '19': { city: 'Campinas / Região', state: 'SP' },
  '21': { city: 'Grande Rio de Janeiro', state: 'RJ' },
  '22': { city: 'Campos / Região dos Lagos', state: 'RJ' },
  '24': { city: 'Volta Redonda / Petrópolis', state: 'RJ' },
  '27': { city: 'Grande Vitória', state: 'ES' },
  '28': { city: 'Cachoeiro de Itapemirim / Sul ES', state: 'ES' },
  '31': { city: 'Grande Belo Horizonte', state: 'MG' },
  '32': { city: 'Juiz de Fora / Zona da Mata', state: 'MG' },
  '33': { city: 'Governador Valadares / Leste MG', state: 'MG' },
  '34': { city: 'Uberlândia / Triângulo Mineiro', state: 'MG' },
  '35': { city: 'Poços de Caldas / Sul MG', state: 'MG' },
  '37': { city: 'Divinópolis / Centro-Oeste MG', state: 'MG' },
  '38': { city: 'Montes Claros / Norte MG', state: 'MG' },
  '41': { city: 'Grande Curitiba', state: 'PR' },
  '42': { city: 'Ponta Grossa / Centro-Sul PR', state: 'PR' },
  '43': { city: 'Londrina / Norte PR', state: 'PR' },
  '44': { city: 'Maringá / Noroeste PR', state: 'PR' },
  '45': { city: 'Cascavel / Foz do Iguaçu', state: 'PR' },
  '46': { city: 'Francisco Beltrão / Sudoeste PR', state: 'PR' },
  '47': { city: 'Joinville / Blumenau / Itajaí', state: 'SC' },
  '48': { city: 'Grande Florianópolis / Criciúma', state: 'SC' },
  '49': { city: 'Chapecó / Oeste SC', state: 'SC' },
  '51': { city: 'Grande Porto Alegre', state: 'RS' },
  '53': { city: 'Pelotas / Rio Grande', state: 'RS' },
  '54': { city: 'Caxias do Sul / Passo Fundo', state: 'RS' },
  '55': { city: 'Santa Maria / Fronteira RS', state: 'RS' },
  '61': { city: 'Brasília / Entorno', state: 'DF' },
  '62': { city: 'Goiânia / Anápolis / Região', state: 'GO' },
  '63': { city: 'Palmas / Tocantins', state: 'TO' },
  '64': { city: 'Rio Verde / Sul GO', state: 'GO' },
  '65': { city: 'Grande Cuiabá', state: 'MT' },
  '66': { city: 'Rondonópolis / Sinop / Norte MT', state: 'MT' },
  '67': { city: 'Campo Grande / Mato Grosso do Sul', state: 'MS' },
  '68': { city: 'Rio Branco / Acre', state: 'AC' },
  '69': { city: 'Porto Velho / Rondônia', state: 'RO' },
  '71': { city: 'Grande Salvador', state: 'BA' },
  '73': { city: 'Ilhéus / Itabuna / Sul BA', state: 'BA' },
  '74': { city: 'Juazeiro / Irecê / Norte BA', state: 'BA' },
  '75': { city: 'Feira de Santana / Região', state: 'BA' },
  '77': { city: 'Vitória da Conquista / Oeste BA', state: 'BA' },
  '79': { city: 'Aracaju / Sergipe', state: 'SE' },
  '81': { city: 'Grande Recife', state: 'PE' },
  '82': { city: 'Maceió / Alagoas', state: 'AL' },
  '83': { city: 'João Pessoa / Paraíba', state: 'PB' },
  '84': { city: 'Natal / Rio Grande do Norte', state: 'RN' },
  '85': { city: 'Grande Fortaleza', state: 'CE' },
  '86': { city: 'Teresina / Norte PI', state: 'PI' },
  '87': { city: 'Petrolina / Sertão PE', state: 'PE' },
  '88': { city: 'Juazeiro do Norte / Sobral', state: 'CE' },
  '89': { city: 'Picos / Sul PI', state: 'PI' },
  '91': { city: 'Grande Belém', state: 'PA' },
  '92': { city: 'Manaus / Região', state: 'AM' },
  '93': { city: 'Santarém / Oeste PA', state: 'PA' },
  '94': { city: 'Marabá / Carajás', state: 'PA' },
  '95': { city: 'Boa Vista / Roraima', state: 'RR' },
  '96': { city: 'Macapá / Amapá', state: 'AP' },
  '97': { city: 'Interior do Amazonas', state: 'AM' },
  '98': { city: 'Grande São Luís', state: 'MA' },
  '99': { city: 'Imperatriz / Sul MA', state: 'MA' },
};

function inferLocationFromPhone(phone) {
  if (!phone) return null;
  let digits = String(phone).replace(/\D/g, '');
  if (digits.startsWith('55') && digits.length >= 12 && digits.length <= 13) {
    digits = digits.slice(2);
  }
  if (digits.length < 10 || digits.length > 11) return null;
  const ddd = digits.slice(0, 2);
  const entry = DDD_LOCATION_MAP[ddd];
  return entry ? { ddd, ...entry } : null;
}

async function findOmieClientByPhoneOrDoc(phone, cnpjCpf) {
  if (!process.env.OMIE_APP_KEY) return null;
  try {
    if (cnpjCpf) {
      const cleanDoc = String(cnpjCpf).replace(/\D/g, '');
      if (cleanDoc.length === 11 || cleanDoc.length === 14) {
        const res = await omiePost('geral/clientes/', 'ListarClientes', {
          pagina: 1,
          registros_por_pagina: 5,
          clientesFiltro: { cnpj_cpf: cleanDoc },
        });
        if (res?.clientes_cadastro?.[0]) return res.clientes_cadastro[0];
      }
    }
    const suffix = phoneSuffix(phone);
    if (suffix.length >= 8) {
      const res = await omiePost('geral/clientes/', 'ListarClientes', {
        pagina: 1,
        registros_por_pagina: 50,
        apenas_importado_api: 'N',
      });
      const match = (res?.clientes_cadastro || []).find((c) => {
        const p1 = phoneSuffix(c.telefone1_numero);
        const p2 = phoneSuffix(c.telefone2_numero);
        return p1 === suffix || p2 === suffix;
      });
      if (match) return match;
    }
  } catch (_) {}
  return null;
}

async function appendOmieClientNote(codigoClienteOmie, talkId, noteText) {
  if (!codigoClienteOmie || !noteText) return { written: false, reason: 'dados insuficientes' };
  const existing = await omiePost('geral/clientes/', 'ConsultarCliente', {
    codigo_cliente_omie: codigoClienteOmie,
  });
  if (!existing) return { written: false, reason: 'cliente não encontrado no Omie' };

  const marker = `[Kommo Talk #${talkId}]`;
  const currentObs = String(existing.observacao || '');
  if (currentObs.includes(marker)) {
    return { written: false, reason: 'anotação já existente no Omie' };
  }

  const dateBR = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const addition = `${marker} (${dateBR}) ${noteText}`.trim();
  const nextObs = currentObs ? `${currentObs}\n${addition}` : addition;

  await omiePost('geral/clientes/', 'AlterarCliente', {
    codigo_cliente_omie: existing.codigo_cliente_omie,
    razao_social: existing.razao_social,
    cnpj_cpf: existing.cnpj_cpf,
    observacao: nextObs.slice(0, 2000),
  });
  return { written: true, codigoClienteOmie };
}

async function runKommoAnalyzerAgent(agent, { triggerType = 'manual', targetTalkId = null, force = false, operatorNote = '' } = {}) {
  const tokens = await getKommoTokens();
  const cfg = agent.config || {};
  const batchLimit = Math.min(Number(cfg.batch_limit) || 3, 10);

  let talks = [];
  if (targetTalkId) {
    const t = await kommoFetch(tokens, `/talks/${targetTalkId}`);
    if (t) talks = [t];
  } else {
    const tr = await kommoFetch(tokens, '/talks?limit=25');
    talks = tr?._embedded?.talks || [];
  }

  const results = [];
  for (const tk of talks) {
    if (results.length >= batchLimit) break;

    let savedOperatorNote = '';
    const prevTalkRes = await crmPool.query(
      `SELECT last_msg_ts, operator_note, analyzed_at, analysis->>'attendance_status' AS prev_status
       FROM crm_kommo_analyzed_talks WHERE talk_id = $1`,
      [tk.talk_id]
    );
    if (prevTalkRes.rows[0]) {
      const prevRow = prevTalkRes.rows[0];
      savedOperatorNote = prevRow.operator_note || '';
      const isLeadStillOpen = ['em_aberto', 'follow_up'].includes(prevRow.prev_status);
      const hoursSinceLastCheck = prevRow.analyzed_at
        ? (Date.now() - new Date(prevRow.analyzed_at).getTime()) / (1000 * 60 * 60)
        : 999;
      const shouldReopenForTracking = isLeadStillOpen && hoursSinceLastCheck >= 2;
      if (!force && !targetTalkId && !operatorNote && !shouldReopenForTracking && Number(prevRow.last_msg_ts) >= Number(tk.updated_at || 0)) {
        continue;
      }
    }
    const effectiveOperatorNote = String(operatorNote || savedOperatorNote || '').trim();

    const msgRes = await kommoFetch(tokens, `/talks/${tk.talk_id}/messages?limit=250`);
    const msgs = (msgRes?._embedded?.messages || []).sort((a, b) => a.created_at - b.created_at);
    if (msgs.length === 0) continue;

    const lastMsgTs = msgs[msgs.length - 1]?.created_at || tk.updated_at || 0;
    const nowSec = Math.floor(Date.now() / 1000);
    const nowBR = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const lastMsg = msgs[msgs.length - 1];
    const hasAthenaReply = msgs.some((m) => m.type !== 'incoming');
    const waitingSec = lastMsg?.type === 'incoming' ? Math.max(0, nowSec - Number(lastMsg.created_at || nowSec)) : 0;
    const hoursSinceLastMsg = Math.max(0, (nowSec - Number(lastMsgTs || nowSec)) / 3600);

    // Cálculo determinístico de SLA real (evita alucinação de tempo pela IA)
    let computedFirstRespSec = null;
    const respGaps = [];
    let pendingIncomingTs = null;
    for (const m of msgs) {
      if (m.type === 'incoming') {
        if (pendingIncomingTs === null) pendingIncomingTs = Number(m.created_at || 0);
      } else if (pendingIncomingTs !== null) {
        const diff = Math.max(0, Number(m.created_at || 0) - pendingIncomingTs);
        if (computedFirstRespSec === null) computedFirstRespSec = diff;
        respGaps.push(diff);
        pendingIncomingTs = null;
      }
    }
    const computedAvgRespSec = respGaps.length > 0
      ? Math.round(respGaps.reduce((a, b) => a + b, 0) / respGaps.length)
      : null;
    let contactPhone = '';
    let contactName = '';
    if (tk.contact_id) {
      try {
        const c = await kommoFetch(tokens, `/contacts/${tk.contact_id}`);
        contactName = c?.name || '';
        const pf = (c?.custom_fields_values || []).find((f) => f.field_code === 'PHONE');
        contactPhone = pf?.values?.[0]?.value || '';
      } catch (_) {}
    }

    let leadData = null;
    if (tk.entity_id) {
      try {
        leadData = await kommoFetch(tokens, `/leads/${tk.entity_id}`);
      } catch (_) {}
    }
    const leadTags = (leadData?._embedded?.tags || []).map((t) => t.name).filter(Boolean);
    const leadStatusId = leadData?.status_id ? Number(leadData.status_id) : null;
    const leadPrice = Number(leadData?.price || 0);

    // Extrai campos de rastreamento nativos do Kommo (UTMs, gclid, fbclid, Meta Ads IDs)
    const trackingFields = {};
    for (const cf of (leadData?.custom_fields_values || [])) {
      const code = String(cf.field_code || '').toUpperCase();
      const name = String(cf.field_name || '').toLowerCase().trim();
      const val = cf.values?.[0]?.value;
      if (val === undefined || val === null || String(val).trim() === '') continue;
      const cleanVal = String(val).trim();
      if (code === 'UTM_SOURCE' || name === 'utm_source') trackingFields.utm_source = cleanVal;
      else if (code === 'UTM_MEDIUM' || name === 'utm_medium') trackingFields.utm_medium = cleanVal;
      else if (code === 'UTM_CAMPAIGN' || name === 'utm_campaign') trackingFields.utm_campaign = cleanVal;
      else if (code === 'UTM_CONTENT' || name === 'utm_content') trackingFields.utm_content = cleanVal;
      else if (code === 'UTM_TERM' || name === 'utm_term') trackingFields.utm_term = cleanVal;
      else if (code === 'GCLID' || name === 'gclid') trackingFields.gclid = cleanVal;
      else if (code === 'FBCLID' || name === 'fbclid') trackingFields.fbclid = cleanVal;
      else if (name === 'referrer' || name === 'utm_referrer') trackingFields.referrer = cleanVal;
      else if (name.includes('meta ads fonte')) trackingFields.meta_source = cleanVal;
      else if (name.includes('meta ads id da campanha')) trackingFields.meta_campaign_id = cleanVal;
      else if (name.includes('meta ads id do conjunto')) trackingFields.meta_adset_id = cleanVal;
      else if (name.includes('meta ads id do anúncio') || name.includes('meta ads id do anuncio')) trackingFields.meta_ad_id = cleanVal;
      else if (name.includes('meta ads id do criativo')) trackingFields.meta_creative_id = cleanVal;
    }

    let trackedOrigin = null;
    let trackedOriginDetail = null;
    const utmSrc = (trackingFields.utm_source || '').toLowerCase();
    const utmMed = (trackingFields.utm_medium || '').toLowerCase();
    if (trackingFields.meta_campaign_id || trackingFields.meta_ad_id || trackingFields.fbclid || (trackingFields.meta_source || '').toLowerCase() === 'ad' || ((utmSrc.includes('meta') || utmSrc.includes('facebook') || utmSrc.includes('instagram') || utmSrc === 'ig' || utmSrc === 'fb') && (utmMed.includes('cpc') || utmMed.includes('paid') || utmMed.includes('ad')))) {
      trackedOrigin = 'meta_ads';
      const parts = ['Meta Ads'];
      if (trackingFields.utm_campaign) parts.push(`Campanha: ${trackingFields.utm_campaign}`);
      else if (trackingFields.meta_campaign_id) parts.push(`Campanha ID: ${trackingFields.meta_campaign_id}`);
      if (trackingFields.meta_ad_id) parts.push(`Anúncio ID: ${trackingFields.meta_ad_id}`);
      trackedOriginDetail = parts.join(' | ');
    } else if (trackingFields.gclid || (utmSrc.includes('google') && (utmMed.includes('cpc') || utmMed.includes('ads') || utmMed.includes('paid')))) {
      trackedOrigin = 'google_ads';
      const parts = ['Google Ads'];
      if (trackingFields.utm_campaign) parts.push(`Campanha: ${trackingFields.utm_campaign}`);
      if (trackingFields.utm_term) parts.push(`Termo: ${trackingFields.utm_term}`);
      trackedOriginDetail = parts.join(' | ');
    } else if (utmSrc.includes('instagram') || utmSrc === 'ig') {
      trackedOrigin = 'instagram_organico';
      trackedOriginDetail = trackingFields.utm_campaign ? `Instagram | ${trackingFields.utm_campaign}` : 'Instagram Orgânico';
    } else if (utmSrc.includes('google') || utmSrc.includes('site') || (trackingFields.referrer || '').toLowerCase().includes('athenaconsultoria')) {
      trackedOrigin = 'site_organico';
      trackedOriginDetail = trackingFields.utm_campaign || trackingFields.referrer || 'Site / Google Orgânico';
    }

    const kommoTrackingHint = Object.keys(trackingFields).length > 0
      ? `\nRASTREAMENTO OFICIAL DE ORIGEM NO KOMMO (100% CONFIÁVEL): ${JSON.stringify(trackingFields)}${trackedOrigin ? ` -> Origem determinística detectada: "${trackedOrigin}" (${trackedOriginDetail}). USE esta origem em "acquisition_origin" e "traffic_source" e cite a campanha/anúncio no relatório CRM.` : ''}`
      : '';

    const kommoStageHint = leadData
      ? `\nContexto oficial do Lead no Kommo: Status ID ${leadStatusId || 'N/A'}${leadStatusId === 142 ? ' (VENDA GANHA NO KOMMO)' : leadStatusId === 143 ? ' (PERDIDO NO KOMMO)' : ' (EM ANDAMENTO NO FUNIL)'} | Valor no card: R$ ${leadPrice} | Tags atuais: [${leadTags.join(', ') || 'nenhuma'}]. Se o Status ID for 143 (Perdido), NÃO marque converted=true. Se o contato já tiver tag manual de Fornecedor, Contratação / RH, Logística ou Parceria / Outros, mantenha essa classificação a menos que haja compra explícita de cliente final.${kommoTrackingHint}`
      : '';

    const mediaParts = [];
    const transcriptLines = [];
    const mediaMsgs = msgs.filter((m) => m.attachment?.link && ['voice', 'audio', 'picture', 'video'].includes(m.attachment.type || m.message_type));
    const selectedMediaIds = new Set(mediaMsgs.slice(-4).map((m) => m.id));

    const inferMimeType = (m) => {
      const fname = String(m.attachment?.file_name || m.attachment?.link || '').toLowerCase();
      const t = m.attachment?.type || m.message_type;
      if (fname.endsWith('.ogg') || fname.endsWith('.oga')) return 'audio/ogg';
      if (fname.endsWith('.mp3')) return 'audio/mpeg';
      if (fname.endsWith('.m4a') || t === 'voice' || t === 'audio') return 'audio/mp4';
      if (fname.endsWith('.png')) return 'image/png';
      if (fname.endsWith('.webp')) return 'image/webp';
      if (t === 'picture') return 'image/jpeg';
      if (t === 'video') return 'video/mp4';
      return null;
    };

    for (const m of msgs) {
      const dt = new Date(m.created_at * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      const who = m.type === 'incoming' ? `CLIENTE (${m.author?.name || contactName || 'Cliente'})` : `ATHENA (${m.author?.name || 'Atendente'})`;
      let contentText = m.text || `[${m.message_type || 'mídia'}]`;

      if (selectedMediaIds.has(m.id) && m.attachment?.link) {
        const mimeType = inferMimeType(m);
        if (mimeType) {
          try {
            const mediaRes = await fetch(m.attachment.link, { signal: AbortSignal.timeout(10000) });
            if (mediaRes.ok) {
              const buf = Buffer.from(await mediaRes.arrayBuffer());
              if (buf.length > 0 && buf.length <= 8 * 1024 * 1024) {
                mediaParts.push({ inlineData: { mimeType, data: buf.toString('base64') } });
                const label = mimeType.startsWith('audio/') ? 'ÁUDIO' : mimeType.startsWith('video/') ? 'VÍDEO' : 'IMAGEM';
                contentText = `${m.text ? `${m.text} ` : ''}[${label} #${mediaParts.length} anexado para análise — ouça/veja o conteúdo]`;
              }
            }
          } catch (_) {}
        }
      }

      transcriptLines.push(`[${dt}] ${who}: ${contentText}`);
    }
    const transcript = transcriptLines.join('\n');

    const slaExactHint = computedFirstRespSec !== null
      ? `\nSLA REAL CALCULADO PELO SISTEMA (NUNCA invente outros tempos): 1ª resposta = ${computedFirstRespSec}s (${Math.round(computedFirstRespSec / 60)} min) | Média de resposta = ${computedAvgRespSec}s (${Math.round(computedAvgRespSec / 60)} min). REGRA DE SLA ATHENA: o prazo aceitável é de até 15 minutos (900s). NUNCA critique demora nem classifique como atraso se o tempo de resposta ou espera for <= 15 min (900s).`
      : '';

    const waitingHint = waitingSec > 0
      ? waitingSec <= 900
        ? `\nStatus atual: ${hasAthenaReply ? 'Última mensagem é do cliente' : 'Cliente recém enviou mensagem'} há ${waitingSec}s (${Math.round(waitingSec / 60)} min) — DENTRO DO SLA DE 15 MINUTOS. NÃO critique demora ou atraso de resposta por esses ${Math.round(waitingSec / 60)} minutos.${slaExactHint}`
        : `\nStatus atual: ${hasAthenaReply ? 'Última mensagem é do cliente aguardando retorno' : 'NENHUMA resposta da Athena ainda!'} | Tempo aguardando até agora (${nowBR}): ${waitingSec}s (${Math.round(waitingSec / 60)} min — ACIMA DO SLA DE 15 MINUTOS). Se a Athena ainda não respondeu, preencha first_response_seconds e avg_response_seconds com o tempo de espera até agora (${waitingSec}) e registre o atraso em improvements.${slaExactHint}`
      : `\nStatus atual: A ÚLTIMA mensagem da conversa foi DA ATHENA há ${Math.round((nowSec - Number(lastMsgTs || nowSec)) / 60)} min (a bola está com o cliente, NÃO há cliente esperando resposta!). NÃO critique a equipe por falta de resposta. Se a Athena já passou orçamento/valores/atendimento e o cliente ainda não respondeu, classifique "attendance_status" como "follow_up" (não "em_aberto").${slaExactHint}`;

    const commitmentHint = `\nREGRA CRÍTICA DE PROMESSAS E ACOMPANHAMENTO ATÉ O FECHAMENTO: Leia atentamente toda a conversa até o horário atual (${nowBR}). Se a equipe da Athena prometeu retornar, ligar, enviar orçamento ou catálogo em um prazo específico (ex.: "te ligo em 20 minutos", "já te mando", "retorno ainda hoje") e o prazo já estourou sem registro de retorno/ligação concluída, classifique isso como ponto de melhoria CRÍTICO em "improvements" (ex.: "CRÍTICO: Promessa de retorno/ligação não cumprida dentro do prazo combinado") e destaque no "crm_detailed_note".`;

    const mediaHint = mediaParts.length > 0
      ? `\n\nATENÇÃO MULTIMODAL: ${mediaParts.length} mídia(s) (áudio/imagem/vídeo) foram anexadas na mesma ordem dos marcadores [ÁUDIO #N]/[IMAGEM #N]/[VÍDEO #N]. Ouça os áudios e analise as imagens/vídeos para extrair o equipamento discutido, dúvidas e resumo real da conversa.`
      : '';

    const statusReplyHint = `\nREGRA DE STATUS DO WHATSAPP: Se o cliente mandar do nada uma pergunta curta e isolada de preço/disponibilidade (ex.: "tá quanto", "quanto custa", "qual valor", "ainda tem?") após horas/dias sem conversa e sem citar o produto, NÃO assuma que é sobre o equipamento antigo — sinalize no crm_detailed_note (e opcionalmente em improvements) que "a mensagem possivelmente veio de resposta a Status do WhatsApp (requer conferência direta no WhatsApp)".`;

    const operatorContextHint = effectiveOperatorNote
      ? `\n\nCONTEXTO ADICIONAL INFORMADO PELO GESTOR/OPERADOR (VERDADE ABSOLUTA — USE PARA CORRIGIR PONTOS CEGOS DO KOMMO, MENSAGENS QUE NÃO ABRIRAM NO CRM, ATENDIMENTOS NO WHATSAPP WEB OU LIGAÇÃO):\n"""\n${effectiveOperatorNote}\n"""\nReavalie o perfil, categoria, status, pontos de melhoria, origem e relatório CRM incorporando fielmente este contexto.`
      : '';

    const aiRes = await runWithModelFallback({
      systemPrompt: agent.system_prompt,
      userPrompt: `Contato: ${contactName || 'Desconhecido'} | Telefone: ${contactPhone || 'N/A'} | Talk #${tk.talk_id} | Lead #${tk.entity_id || 'N/A'} | Agora (Brasília): ${nowBR}${kommoStageHint}${waitingHint}${commitmentHint}${mediaHint}${statusReplyHint}${operatorContextHint}

IMPORTANTE: Inclua no JSON o campo "conversation_category" com exatamente um destes valores e siga a regra de análise correspondente:
- "lead_comercial": cliente interessado em comprar produtos/equipamentos da Athena (avalie SLA comercial, negociação, valores e follow-up normalmente).
- "contratacao_rh": candidato a vaga, currículo, entrevista, contratação. NÃO trate como venda perdida nem critique a equipe comercial por SLA/demora de resposta ou falta de cotação; apenas resuma a vaga/indicação e deixe "improvements": [] (a menos que haja falha grave de respeito).
- "fornecedor": representante, promotor ou equipe de fábrica/fornecedora parceira da Athena (ex.: Mahovi, Sigma Tools, Delta Pro, EAATA, Topdon, Wolfcar — tanto oferecendo produtos quanto quando a própria Athena está pedindo tabela de preços/comissão, enviando pedido para faturamento da fábrica, cobrando entrega/crédito ou agendando treinamento com promotor da fábrica). NUNCA classifique como "lead_comercial", deixe "converted": false, "products_negotiated": [] e "improvements": [].
- "logistica_entrega": guincho, transportadora, frete, retirada ou entrega em andamento. Avalie APENAS a coordenação logística, SEM cobrar preços/negociação de venda e deixando "improvements": [] se a logística funcionou.
- "suporte_assistencia": assistência técnica, garantia ou manutenção de equipamentos automotivos/produtos vendidos pela Athena. Avalie atendimento técnico/pós-venda, sem cobrar cotação de venda.
- "parceria_outros": outros contatos não comerciais, assuntos pessoais, conversas internas, ou suporte que a própria equipe da Athena (ex.: Lidiane) está recebendo como cliente de terceiros (ex.: Hotmart, Protagon, cursos pessoais, bancos, plataformas externas fora do negócio automotivo da Athena) — NUNCA classifique como "lead_comercial" nem "suporte_assistencia", deixe "products_negotiated": [] e "improvements": [].

Inclua também:
- "attendance_status": exatamente um de "venda" (venda fechada), "follow_up" (atendimento concluído com interesse futuro / retorno pendente — inclusive quem pediu PDF/comparativo de scanners Thinktool Lite x EAATA 90 e já recebeu material/atendimento), "finalizado" (encerrado sem venda pendente) ou "em_aberto" (conversa ativa ou aguardando resposta imediata).
- "traffic_source": origem do lead identificada na conversa/canal (ex.: "Catálogo Comparativo Scanners", "Google Orgânico", "Google Ads", "Meta Ads / Instagram", "Black Friday", "Indicação", "WhatsApp Direto" ou "Não identificado"). Se veio pelo comparativo de scanners, registre claramente nas notas "Interesse no comparativo de scanners (Thinktool Lite x EAATA 90)".
- "acquisition_origin": classifique a origem de aquisição do cliente em EXATAMENTE um destes códigos: "google_ads", "site_organico", "meta_ads", "instagram_organico", "indicacao", "equipe_externa" ou "em_analise". REGRA: Só preencha uma origem específica se houver evidência clara na conversa ou no contexto do gestor; caso contrário, use obrigatoriamente "em_analise".
- "acquisition_origin_detail": detalhe curto da origem quando identificada (ex.: nome de quem indicou, anúncio ou página mencionada), ou null.
- REGRA PARA "improvements": NUNCA sugira "gravação/transcrição de áudio em texto", "resumo textual de áudio pela atendente" ou melhorias de ferramenta interna — foque apenas em gargalos reais de atendimento comercial (demora de resposta, falta de preço/condições, falta de follow-up, condução da venda).

TRANSCRIÇÃO:
${transcript}`,
      modelChain: agent.model_chain,
      jsonMode: true,
      temperature: 0.2,
      mediaParts,
    });

    let parsed;
    try {
      parsed = JSON.parse(aiRes.text);
    } catch (_) {
      parsed = { crm_detailed_note: aiRes.text, omie_note: aiRes.text.slice(0, 220), converted: false };
    }

    // Match CRM customer by phone or extracted CNPJ/CPF
    let matchedCustomer = null;
    let matchedCustomerId = null;
    const suffix = phoneSuffix(contactPhone);
    const cleanDoc = parsed.extracted_cnpj_cpf ? String(parsed.extracted_cnpj_cpf).replace(/\D/g, '') : '';
    if (suffix || cleanDoc) {
      const custRes = await crmPool.query(
        `SELECT id, name, city, state FROM crm_customers
         WHERE ($1 <> '' AND (
                  REGEXP_REPLACE(COALESCE(cnpj,''), '\\D', '', 'g') = $1
                  OR REGEXP_REPLACE(COALESCE(cpf,''), '\\D', '', 'g') = $1
                ))
            OR ($2 <> '' AND (
                  RIGHT(REGEXP_REPLACE(COALESCE(phone,''), '\\D', '', 'g'), 8) = $2
                  OR RIGHT(REGEXP_REPLACE(COALESCE(phone2,''), '\\D', '', 'g'), 8) = $2
                ))
         LIMIT 1`,
        [cleanDoc, suffix]
      );
      matchedCustomer = custRes.rows[0] || null;
      matchedCustomerId = matchedCustomer?.id || null;
    }

    // Tag Lead in Kommo with its classified category (Lead Comercial, Contratação / RH, Fornecedor, Logística, etc.)
    const isExplicitSupplierContact = /\b(promotor|representante|fornecedor)\b/i.test(contactName || '') || /katy\s+mahovi|ana\s+paula\s+arruda|ana\s+mahovi/i.test(contactName || '');
    let category = KOMMO_CATEGORY_TAGS[parsed.conversation_category] ? parsed.conversation_category : 'lead_comercial';
    if (isExplicitSupplierContact) {
      category = 'fornecedor';
    }
    parsed.conversation_category = category;
    if (category !== 'lead_comercial' && category !== 'suporte_assistencia') {
      parsed.converted = false;
      parsed.products_negotiated = [];
      parsed.improvements = [];
    }

    // Sincroniza SLA exato e limpa críticas alucinadas/irrelevantes em improvements
    if (computedFirstRespSec !== null && (waitingSec === 0 || hasAthenaReply)) {
      parsed.first_response_seconds = computedFirstRespSec;
      if (computedAvgRespSec !== null) parsed.avg_response_seconds = computedAvgRespSec;
    }
    if (Array.isArray(parsed.improvements)) {
      parsed.improvements = parsed.improvements.filter((imp) => {
        const s = String(imp || '').toLowerCase();
        if (/transcri|grava[cç][aã]o do [aá]udio|[aá]udio sem transcri|resumo textual/.test(s)) return false;
        if (computedFirstRespSec !== null && computedFirstRespSec <= 600 && /demora.*primeira resposta|mais de \d+ min.*primeira resposta/.test(s)) return false;
        return true;
      });
    }

    // Respeita status oficial do Kommo (142 = Ganho, 143 = Perdido) e trava tags manuais não-comerciais
    if (leadStatusId === 143) {
      parsed.converted = false;
    } else if (leadStatusId === 142 && category === 'lead_comercial') {
      parsed.converted = true;
      parsed.attendance_status = 'venda';
    }
    const hasManualNonCommTag = leadTags.some((t) => /^(parceria|n[aã]o comercial|fornecedor|contrata[cç][aã]o \/ rh|log[ií]stica)$/i.test(t));
    if (hasManualNonCommTag && category === 'lead_comercial' && leadStatusId !== 142) {
      const tagLower = leadTags.find((t) => /^(parceria|n[aã]o comercial|fornecedor|contrata[cç][aã]o \/ rh|log[ií]stica)$/i.test(t)).toLowerCase();
      category = tagLower.includes('fornecedor') ? 'fornecedor'
        : tagLower.includes('rh') ? 'contratacao_rh'
        : tagLower.includes('log') ? 'logistica_entrega'
        : 'parceria_outros';
      parsed.conversation_category = category;
      parsed.converted = false;
      parsed.products_negotiated = [];
      parsed.improvements = [];
    }

    const validOutcomes = new Set(['venda', 'follow_up', 'finalizado', 'em_aberto']);
    parsed.attendance_status = validOutcomes.has(parsed.attendance_status)
      ? parsed.attendance_status
      : (parsed.converted ? 'venda' : 'em_aberto');
    if (category === 'lead_comercial' && !parsed.converted && waitingSec === 0 && hoursSinceLastMsg >= 1 && parsed.attendance_status === 'em_aberto') {
      parsed.attendance_status = 'follow_up';
    }

    // Match Omie client (apenas grava observação automática no Omie para Lead Comercial ou Assistência real)
    const omieClient = await findOmieClientByPhoneOrDoc(contactPhone, cleanDoc);
    let omieNoteStatus = null;
    const allowOmieAutoNote = category === 'lead_comercial' || category === 'suporte_assistencia';
    if (allowOmieAutoNote && cfg.auto_write_omie_notes !== false && omieClient?.codigo_cliente_omie && parsed.omie_note) {
      try {
        omieNoteStatus = await appendOmieClientNote(omieClient.codigo_cliente_omie, tk.talk_id, parsed.omie_note);
      } catch (e) {
        omieNoteStatus = { written: false, error: e.message };
      }
    }

    const dddLoc = inferLocationFromPhone(contactPhone);
    const cityParts = String(parsed.extracted_city || '').split('/');
    const extractedCityClean = cityParts[0]?.trim() || '';
    const extractedStateClean = cityParts[1]?.trim()?.slice(0, 2).toUpperCase() || '';
    const cityVal = extractedCityClean || (dddLoc ? `${dddLoc.city} (est. DDD ${dddLoc.ddd})` : null);
    const stateVal = extractedStateClean || dddLoc?.state || null;
    if (dddLoc && !extractedCityClean) {
      parsed.estimated_location = `${dddLoc.city}/${dddLoc.state} (DDD ${dddLoc.ddd})`;
    }

    // Se o cliente já existe no CRM (criado via Kommo ou com nome genérico/telefone), sincroniza nome alterado no Kommo e localização estimada
    if (matchedCustomer) {
      try {
        const cleanContactName = String(contactName || '').trim();
        const isGenericExistingName = !matchedCustomer.name || /^[\d\s()+-]+$/.test(matchedCustomer.name) || matchedCustomer.name === contactPhone;
        const isValidNewName = cleanContactName && cleanContactName !== 'Desconhecido' && !/^[\d\s()+-]+$/.test(cleanContactName);
        const shouldUpdateName = isValidNewName && cleanContactName !== matchedCustomer.name && (matchedCustomer.id.startsWith('cust_kommo_') || isGenericExistingName);

        const shouldUpdateLoc = matchedCustomer.id.startsWith('cust_kommo_') && cityVal && (
          extractedCityClean
          || !matchedCustomer.city
          || (matchedCustomer.city === 'Brasília' && matchedCustomer.state === 'DF' && dddLoc && dddLoc.ddd !== '61')
        );

        if (shouldUpdateName || shouldUpdateLoc) {
          await crmPool.query(
            `UPDATE crm_customers
             SET name = COALESCE($2, name),
                 city = COALESCE($3, city),
                 state = COALESCE($4, state),
                 updated_at = NOW()
             WHERE id = $1`,
            [
              matchedCustomer.id,
              shouldUpdateName ? cleanContactName : null,
              shouldUpdateLoc ? cityVal : null,
              shouldUpdateLoc ? stateVal : null,
            ]
          );
        }
      } catch (_) {}
    }

    // Se for Lead Comercial e ainda não existir no CRM interno, cria automaticamente salvando telefone e notas
    if (!matchedCustomerId && category === 'lead_comercial' && (contactName || contactPhone)) {
      try {
        const newCustId = `cust_kommo_${crypto.randomBytes(5).toString('hex')}`;
        const cnpjVal = cleanDoc.length === 14 ? cleanDoc : null;
        const cpfVal = cleanDoc.length === 11 ? cleanDoc : null;
        const initNotes = `Origem: Kommo Talk #${tk.talk_id}${parsed.traffic_source ? ` | Tráfego: ${parsed.traffic_source}` : ''}\n${parsed.omie_note || parsed.crm_detailed_note || ''}`.trim();
        await crmPool.query(
          `INSERT INTO crm_customers (id, name, cpf, cnpj, phone, city, state, pipeline_stage, notes, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())`,
          [
            newCustId,
            contactName || contactPhone,
            cpfVal,
            cnpjVal,
            contactPhone || null,
            cityVal,
            stateVal,
            parsed.converted ? 'cliente_ativo' : 'lead',
            initNotes,
          ]
        );
        matchedCustomerId = newCustId;
      } catch (_) {}
    }

    // Write CRM customer history note if matched (or newly created)
    if (cfg.auto_write_crm_notes !== false && matchedCustomerId && parsed.crm_detailed_note) {
      const histId = `hist_kommo_${tk.talk_id}_${lastMsgTs}`;
      await crmPool.query(
        `INSERT INTO crm_customer_history (id, customer_id, type, title, details, occurred_at)
         VALUES ($1, $2, 'ia_kommo', $3, $4::jsonb, NOW())
         ON CONFLICT (id) DO NOTHING`,
        [
          histId,
          matchedCustomerId,
          `Análise IA Kommo Talk #${tk.talk_id}${parsed.converted ? ' (Venda)' : ''}`,
          JSON.stringify({
            agent: agent.name,
            summary: parsed.crm_detailed_note,
            omie_note: parsed.omie_note,
            converted: Boolean(parsed.converted),
            attendance_status: parsed.attendance_status,
            traffic_source: parsed.traffic_source || null,
            estimated_total: parsed.estimated_total ?? null,
          }),
        ]
      );
    }
    let kommoTagApplied = null;
    if (cfg.auto_tag_kommo_leads !== false && tk.entity_id) {
      try {
        kommoTagApplied = await applyKommoCategoryTag(tokens, tk.entity_id, category);
      } catch (_) {}
    }

    const VALID_ORIGINS = new Set(['google_ads', 'site_organico', 'meta_ads', 'instagram_organico', 'indicacao', 'equipe_externa', 'base_historica', 'em_analise']);
    const rawOrigin = String(parsed.acquisition_origin || '').trim().toLowerCase();
    const aiOrigin = VALID_ORIGINS.has(rawOrigin) ? rawOrigin : 'em_analise';
    const detectedOrigin = (trackedOrigin && !effectiveOperatorNote) ? trackedOrigin : (aiOrigin !== 'em_analise' ? aiOrigin : (trackedOrigin || 'em_analise'));
    const detectedOriginDetail = (trackedOriginDetail && !effectiveOperatorNote)
      ? trackedOriginDetail
      : (parsed.acquisition_origin_detail ? String(parsed.acquisition_origin_detail).trim().slice(0, 240) : trackedOriginDetail || null);
    parsed.acquisition_origin = detectedOrigin;
    parsed.acquisition_origin_detail = detectedOriginDetail;
    if (Object.keys(trackingFields).length > 0) {
      parsed.kommo_tracking = trackingFields;
    }
    if (effectiveOperatorNote) {
      parsed.operator_note = effectiveOperatorNote;
    }

    if (matchedCustomerId && detectedOrigin && detectedOrigin !== 'em_analise') {
      await crmPool.query(
        `UPDATE crm_customers
         SET acquisition_origin = $1,
             acquisition_origin_detail = COALESCE($2, acquisition_origin_detail),
             acquisition_origin_source = $3,
             updated_at = NOW()
         WHERE id = $4
           AND (acquisition_origin IS NULL OR acquisition_origin = '' OR acquisition_origin = 'em_analise' OR $5 = true)`,
        [
          detectedOrigin,
          detectedOriginDetail,
          effectiveOperatorNote ? 'manual' : 'ai',
          matchedCustomerId,
          Boolean(effectiveOperatorNote),
        ]
      ).catch(() => {});
    }

    await crmPool.query(
      `INSERT INTO crm_kommo_analyzed_talks (talk_id, lead_id, contact_id, last_msg_ts, customer_id, omie_client_id, analysis, operator_note, detected_origin, detected_origin_detail, analyzed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,NOW())
       ON CONFLICT (talk_id) DO UPDATE SET
         last_msg_ts = EXCLUDED.last_msg_ts,
         customer_id = EXCLUDED.customer_id,
         omie_client_id = EXCLUDED.omie_client_id,
         analysis = EXCLUDED.analysis,
         operator_note = EXCLUDED.operator_note,
         detected_origin = EXCLUDED.detected_origin,
         detected_origin_detail = EXCLUDED.detected_origin_detail,
         analyzed_at = NOW()`,
      [
        tk.talk_id,
        tk.entity_id || null,
        tk.contact_id || null,
        lastMsgTs,
        matchedCustomerId,
        omieClient?.codigo_cliente_omie || null,
        JSON.stringify({ ...parsed, kommoTagApplied, omieNoteStatus, contactName, contactPhone }),
        effectiveOperatorNote || null,
        detectedOrigin,
        detectedOriginDetail,
      ]
    );

    const catLabel = KOMMO_CATEGORY_TAGS[category] || 'Lead Comercial';
    const summary = `Talk #${tk.talk_id} (${contactName || contactPhone || catLabel}): ${catLabel} · ${parsed.converted ? 'Convertido' : 'Em aberto'}`;
    await logAgentRun({
      agentId: agent.id,
      triggerType,
      targetRef: `talk:${tk.talk_id}`,
      status: 'success',
      modelUsed: aiRes.modelUsed,
      tokensUsed: aiRes.tokensUsed,
      summary,
      payload: {
        talk_id: tk.talk_id,
        lead_id: tk.entity_id || null,
        contactName,
        contactPhone,
        parsed,
        omieClient: omieClient ? { id: omieClient.codigo_cliente_omie, name: omieClient.razao_social } : null,
        omieNoteStatus,
      },
    });

    results.push({ talk_id: tk.talk_id, contactName, modelUsed: aiRes.modelUsed, tokensUsed: aiRes.tokensUsed, parsed, omieNoteStatus });
  }

  return { analyzedCount: results.length, results };
}

// ==========================================
// INSTAGRAM COMMENT RESPONDER AGENT
// ==========================================

async function runInstagramCommentAgent(agent, { triggerType = 'manual', dryRunOverride = null } = {}) {
  const token = process.env.META_MARKETING_TOKEN;
  const igId = process.env.IG_BUSINESS_ID || '17841455045059366';
  if (!token) throw new Error('META_MARKETING_TOKEN não configurado no backend/.env');

  const cfg = agent.config || {};
  const isDryRun = dryRunOverride !== null ? Boolean(dryRunOverride) : cfg.dry_run !== false;
  const maxPosts = Math.min(Number(cfg.max_posts) || 5, 15);
  const maxReplies = Math.min(Number(cfg.max_replies_per_run) || 5, 10);
  const maxCommentAgeHours = Math.max(1, Number(cfg.max_comment_age_hours) || 24);
  const minCommentTsMs = cfg.min_comment_timestamp ? new Date(cfg.min_comment_timestamp).getTime() : 0;

  const url = `https://graph.facebook.com/v20.0/${igId}/media?fields=id,caption,timestamp,permalink,comments{id,text,username,timestamp,replies{id,username,text}}&limit=${maxPosts}&access_token=${encodeURIComponent(token)}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok) throw new Error(`Meta Graph API HTTP ${res.status}: ${JSON.stringify(data)}`);

  const posts = data.data || [];
  const decisions = [];

  // Load recent replies so the model never repeats the same opener/template across comments
  const recentReplies = [];
  try {
    const prevRepliesRes = await crmPool.query(
      `SELECT payload->>'reply_text' AS reply_text
       FROM crm_agent_runs
       WHERE agent_id = $1 AND payload->>'reply_text' IS NOT NULL AND payload->>'reply_text' <> ''
       ORDER BY created_at DESC
       LIMIT 10`,
      [agent.id]
    );
    for (const row of prevRepliesRes.rows.reverse()) {
      if (row.reply_text) recentReplies.push(row.reply_text);
    }
  } catch (_) {}

  for (const post of posts) {
    if (decisions.length >= maxReplies) break;
    const comments = post.comments?.data || [];
    for (const c of comments) {
      if (decisions.length >= maxReplies) break;
      if (!c.username || c.username === 'athena.solucoes.automotivas' || c.username.toLowerCase() === 'henriquedutra.hd') continue;

      const replies = c.replies?.data || [];
      const alreadyRepliedByAthena = replies.some((r) => r.username === 'athena.solucoes.automotivas');
      if (alreadyRepliedByAthena) continue;

      const prevRun = await crmPool.query(
        "SELECT id FROM crm_agent_runs WHERE agent_id = $1 AND target_ref = $2 AND status IN ('success','skipped') LIMIT 1",
        [agent.id, `ig_comment:${c.id}`]
      );
      if (prevRun.rows.length) continue;

      const commentTsMs = c.timestamp ? new Date(c.timestamp).getTime() : 0;
      if (minCommentTsMs && commentTsMs < minCommentTsMs) continue;
      const commentAgeMs = commentTsMs ? (Date.now() - commentTsMs) : Infinity;
      if (commentAgeMs > maxCommentAgeHours * 60 * 60 * 1000) continue;
      const canPrivateReply = commentAgeMs <= 7 * 24 * 60 * 60 * 1000;

      const antiRepeatBlock = recentReplies.length
        ? `\n\nRespostas recentes já enviadas/geradas (PROIBIDO repetir a mesma abertura, estrutura ou frases parecidas como "Muito obrigada pelo carinho" / "Que alegria contar com a sua torcida"):\n${recentReplies.slice(-8).map((r) => `- "${r}"`).join('\n')}`
        : '';

      const aiRes = await runWithModelFallback({
        systemPrompt: agent.system_prompt,
        userPrompt: `DM privada disponível (<= 7 dias): ${canPrivateReply ? 'SIM' : 'NÃO'}\nLegenda do post:\n${(post.caption || '(sem legenda)').slice(0, 600)}\n\nComentário de @${c.username}:\n"${c.text}"${antiRepeatBlock}\n\nCrie uma resposta única e específica para o que @${c.username} escreveu.`,
        modelChain: agent.model_chain,
        jsonMode: true,
        temperature: 0.75,
      });

      let parsed;
      try {
        parsed = JSON.parse(aiRes.text);
      } catch (_) {
        parsed = { intent: 'ignore', should_reply: false, send_dm: false, reason: 'JSON inválido', reply_text: '', dm_text: '' };
      }
      if (parsed.reply_text) {
        recentReplies.push(parsed.reply_text);
      }

      let actionStatus = isDryRun ? 'dry_run' : (parsed.should_reply ? 'success' : 'skipped');
      let metaReplyId = null;
      let metaDmId = null;

      if (!isDryRun && parsed.should_reply && parsed.reply_text) {
        const postRes = await fetch(`https://graph.facebook.com/v20.0/${c.id}/replies`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            message: parsed.reply_text,
            access_token: token,
          }),
        });
        const postData = await postRes.json();
        if (!postRes.ok) {
          actionStatus = 'error';
          parsed.metaError = postData;
        } else {
          metaReplyId = postData.id || null;
        }
      }

      if (!isDryRun && canPrivateReply && parsed.send_dm && parsed.dm_text) {
        const dmRes = await fetch(`https://graph.facebook.com/v20.0/${igId}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: { comment_id: c.id },
            message: { text: parsed.dm_text },
            access_token: token,
          }),
        });
        const dmData = await dmRes.json();
        if (!dmRes.ok) {
          parsed.dmError = dmData;
        } else {
          metaDmId = dmData.message_id || dmData.id || null;
        }
      }

      // Save customer + equipment interest ("Outros" + "Pretende adquirir") in internal CRM
      if (!isDryRun && parsed.intent === 'sales_question') {
        try {
          const igHandle = `@${c.username}`;
          const equipModel = parsed.product_mentioned || `Interesse IG (${post.permalink})`;
          const newEquip = {
            id: `eq_ig_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
            type: 'Outros',
            model: equipModel,
            possui: false,
            quantity: 0,
            trocar_atualizar: false,
            pretende_adquirir: true,
          };

          const existingCust = await crmPool.query(
            `SELECT id, equipments, notes FROM crm_customers
             WHERE LOWER(name) = LOWER($1) OR notes ILIKE $2
             LIMIT 1`,
            [igHandle, `%${igHandle}%`]
          );

          let customerId;
          if (existingCust.rows[0]) {
            customerId = existingCust.rows[0].id;
            const curEquip = Array.isArray(existingCust.rows[0].equipments) ? existingCust.rows[0].equipments : [];
            const alreadyMarked = curEquip.some(
              (eq) => eq.pretende_adquirir && String(eq.model || '').toLowerCase() === equipModel.toLowerCase()
            );
            const nextEquip = alreadyMarked ? curEquip : [...curEquip, newEquip];
            await crmPool.query(
              `UPDATE crm_customers SET equipments = $2::jsonb, updated_at = NOW() WHERE id = $1`,
              [customerId, JSON.stringify(nextEquip)]
            );
          } else {
            customerId = `cust_ig_${crypto.randomBytes(5).toString('hex')}`;
            const initNotes = `Origem: Instagram ${igHandle}\nPost: ${post.permalink}\nComentário: "${c.text}"`;
            await crmPool.query(
              `INSERT INTO crm_customers (id, name, pipeline_stage, notes, equipments, created_at, updated_at)
               VALUES ($1, $2, 'lead', $3, $4::jsonb, NOW(), NOW())`,
              [customerId, igHandle, initNotes, JSON.stringify([newEquip])]
            );
          }

          await crmPool.query(
            `INSERT INTO crm_customer_history (id, customer_id, type, title, details, occurred_at)
             VALUES ($1, $2, 'instagram_interest', $3, $4::jsonb, NOW())
             ON CONFLICT (id) DO NOTHING`,
            [
              `hist_ig_${c.id}`,
              customerId,
              `Interesse Instagram: ${equipModel}`,
              JSON.stringify({
                username: igHandle,
                comment: c.text,
                permalink: post.permalink,
                product_mentioned: parsed.product_mentioned || null,
                dm_sent: Boolean(metaDmId),
                dm_text: parsed.dm_text || null,
              }),
            ]
          );
          parsed.crmCustomerId = customerId;
        } catch (crmErr) {
          parsed.crmSyncError = crmErr.message;
        }

        // In Kommo, only attach note if contact/lead already exists (avoid polluting funnel before DM reply)
        try {
          const tokens = await getKommoTokens();
          const cSearch = await kommoFetch(tokens, `/contacts?query=${encodeURIComponent(c.username)}&with=leads`);
          const matchedContact = cSearch?._embedded?.contacts?.[0];
          const matchedLeadId = matchedContact?._embedded?.leads?.[0]?.id;
          const originLine = parsed.product_mentioned
            ? `Produto/Código (legenda): ${parsed.product_mentioned}`
            : `Post/Reel de origem: ${post.permalink}`;
          const noteText = `[Instagram @${c.username}]\n${originLine}\nComentário: "${c.text}"${parsed.dm_text ? `\nDM enviada: "${parsed.dm_text}"` : ''}`;

          if (matchedLeadId) {
            await fetch(`https://${tokens.subdomain}.kommo.com/api/v4/leads/${matchedLeadId}/notes`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${tokens.access_token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify([{ note_type: 'common', params: { text: noteText } }]),
            });
            parsed.kommoLeadId = matchedLeadId;
          }
        } catch (kErr) {
          parsed.kommoSyncError = kErr.message;
        }
      }

      await logAgentRun({
        agentId: agent.id,
        triggerType,
        targetRef: `ig_comment:${c.id}`,
        status: actionStatus,
        modelUsed: aiRes.modelUsed,
        tokensUsed: aiRes.tokensUsed,
        summary: `@${c.username}: "${c.text}" -> ${parsed.should_reply ? (isDryRun ? '[DRY-RUN] ' : '') + parsed.reply_text : `[IGNORADO: ${parsed.intent}]`}`,
        payload: { postId: post.id, permalink: post.permalink, comment: c, decision: parsed, metaReplyId, isDryRun },
      });

      decisions.push({
        commentId: c.id,
        username: c.username,
        commentText: c.text,
        permalink: post.permalink,
        status: actionStatus,
        modelUsed: aiRes.modelUsed,
        decision: parsed,
        metaReplyId,
      });
    }
  }

  return { dryRun: isDryRun, processedCount: decisions.length, decisions };
}

async function runAgent(agentId, options = {}) {
  const agent = await getAgent(agentId);
  if (!agent) throw new Error(`Agente ${agentId} não encontrado`);

  let output;
  if (agent.agent_type === 'kommo_analyzer') {
    output = await runKommoAnalyzerAgent(agent, options);
  } else if (agent.agent_type === 'comment_responder') {
    output = await runInstagramCommentAgent(agent, options);
  } else {
    const userPrompt = options.input || options.prompt;
    if (!userPrompt) throw new Error('Informe o texto de entrada (input) para executar este agente.');
    const aiRes = await runWithModelFallback({
      systemPrompt: agent.system_prompt,
      userPrompt,
      modelChain: agent.model_chain,
      temperature: 0.35,
    });
    await logAgentRun({
      agentId: agent.id,
      triggerType: options.triggerType || 'manual',
      targetRef: 'prompt',
      status: 'success',
      modelUsed: aiRes.modelUsed,
      tokensUsed: aiRes.tokensUsed,
      summary: aiRes.text.slice(0, 240),
      payload: { input: userPrompt, output: aiRes.text },
    });
    output = { text: aiRes.text, modelUsed: aiRes.modelUsed, tokensUsed: aiRes.tokensUsed };
  }

  await crmPool.query('UPDATE crm_agents SET last_run_at = NOW() WHERE id = $1', [agent.id]);
  return output;
}

// ==========================================
// AUTOMATIC BACKGROUND SCHEDULER
// ==========================================

let schedulerHandle = null;
let isTickRunning = false;

async function runScheduledAgentsTick() {
  if (isTickRunning || !crmPool) return;
  isTickRunning = true;
  try {
    await ensureSeededAgents();
    const { rows } = await crmPool.query(
      `SELECT * FROM crm_agents
       WHERE is_active = true AND auto_run = true
         AND (last_run_at IS NULL OR last_run_at < NOW() - (interval_minutes || ' minutes')::interval)`
    );
    for (const agent of rows) {
      try {
        console.log(`[AgentAgency] Executando agente automático: ${agent.name} (${agent.id})`);
        await runAgent(agent.id, { triggerType: 'auto' });
      } catch (err) {
        console.warn(`[AgentAgency] Erro no agente ${agent.id}:`, err.message);
        await logAgentRun({
          agentId: agent.id,
          triggerType: 'auto',
          status: 'error',
          summary: err.message,
        }).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('[AgentAgency] Erro no tick agendado:', err.message);
  } finally {
    isTickRunning = false;
  }
}

function startAgencyScheduler() {
  if (schedulerHandle) return;
  // Seed on startup, run first auto-check after 45s, then every 5 minutes
  setTimeout(() => {
    ensureSeededAgents().catch(() => {});
  }, 5000);
  setTimeout(() => {
    runScheduledAgentsTick().catch(() => {});
  }, 45000);
  schedulerHandle = setInterval(runScheduledAgentsTick, 5 * 60 * 1000);
  if (schedulerHandle.unref) schedulerHandle.unref();
}

async function getKommoConsolidatedReport() {
  const { rows } = await crmPool.query(
    `SELECT talk_id, lead_id, contact_id, customer_id, omie_client_id, analysis, analyzed_at
     FROM crm_kommo_analyzed_talks
     ORDER BY analyzed_at DESC
     LIMIT 100`
  );

  let commercialCount = 0;
  let convertedCount = 0;
  let firstRespSum = 0;
  let firstRespCount = 0;
  let avgRespSum = 0;
  let avgRespCount = 0;
  const improvementCounts = new Map();
  const improvementTalks = new Map();
  const productCounts = new Map();

  const items = rows.map((r) => {
    const a = r.analysis || {};
    const category = a.conversation_category || 'lead_comercial';
    const isCommercial = category === 'lead_comercial';
    if (isCommercial) {
      commercialCount++;
      if (a.converted) convertedCount++;
      if (typeof a.first_response_seconds === 'number' && a.first_response_seconds >= 0) {
        firstRespSum += a.first_response_seconds;
        firstRespCount++;
      }
      if (typeof a.avg_response_seconds === 'number' && a.avg_response_seconds >= 0) {
        avgRespSum += a.avg_response_seconds;
        avgRespCount++;
      }
      if (Array.isArray(a.improvements)) {
        for (const imp of a.improvements) {
          const key = String(imp || '').trim();
          if (key) {
            improvementCounts.set(key, (improvementCounts.get(key) || 0) + 1);
            const list = improvementTalks.get(key) || [];
            if (!list.some((t) => t.talk_id === Number(r.talk_id))) {
              list.push({ talk_id: Number(r.talk_id), contactName: a.contactName || `Talk #${r.talk_id}` });
              improvementTalks.set(key, list);
            }
          }
        }
      }
      if (Array.isArray(a.products_negotiated)) {
        for (const prod of a.products_negotiated) {
          const key = String(prod || '').trim();
          if (key) productCounts.set(key, (productCounts.get(key) || 0) + 1);
        }
      }
    }
    return {
      talk_id: Number(r.talk_id),
      lead_id: r.lead_id ? Number(r.lead_id) : null,
      customer_id: r.customer_id || null,
      contactName: a.contactName || `Talk #${r.talk_id}`,
      contactPhone: a.contactPhone || null,
      category,
      attendance_status: a.attendance_status || (a.converted ? 'venda' : 'em_aberto'),
      traffic_source: a.traffic_source || null,
      kommoTagApplied: a.kommoTagApplied || null,
      converted: Boolean(a.converted),
      first_response_seconds: a.first_response_seconds ?? null,
      avg_response_seconds: a.avg_response_seconds ?? null,
      products_negotiated: a.products_negotiated || [],
      omie_note: a.omie_note || '',
      omieNoteStatus: a.omieNoteStatus || null,
      analyzed_at: r.analyzed_at,
      parsed: a,
    };
  });

  const topImprovements = [...improvementCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([text, count]) => ({
      text,
      count,
      talks: improvementTalks.get(text) || [],
      talkIds: (improvementTalks.get(text) || []).map((t) => t.talk_id),
    }));

  const topProducts = [...productCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([text, count]) => ({ text, count }));

  return {
    totalAnalyzed: rows.length,
    commercialCount,
    convertedCount,
    avgFirstResponseSeconds: firstRespCount ? Math.round(firstRespSum / firstRespCount) : null,
    avgResponseSeconds: avgRespCount ? Math.round(avgRespSum / avgRespCount) : null,
    topImprovements,
    topProducts,
    items,
  };
}

const kommoWebhookTimers = new Map();
const KOMMO_WEBHOOK_DEBOUNCE_MS = Math.max(10_000, Number(process.env.KOMMO_WEBHOOK_DEBOUNCE_MS) || 5 * 60 * 1000);

async function resolveTalkIdsFromLead(leadId) {
  try {
    const tokens = await getKommoTokens();
    const res = await kommoFetch(tokens, `/talks?limit=10`);
    const talks = res?._embedded?.talks || [];
    return talks
      .filter((t) => String(t.entity_id) === String(leadId))
      .map((t) => Number(t.talk_id))
      .filter(Boolean);
  } catch (err) {
    console.warn(`[Kommo Webhook] Falha ao buscar talks do lead #${leadId}:`, err.message);
    return [];
  }
}

function scheduleKommoTalkAnalysis(talkId, delayMs, reason) {
  const key = `talk:${talkId}`;
  if (kommoWebhookTimers.has(key)) {
    clearTimeout(kommoWebhookTimers.get(key));
  }
  const timer = setTimeout(async () => {
    kommoWebhookTimers.delete(key);
    try {
      console.log(`[Kommo Webhook] Executando kommo_analyzer para Talk #${talkId} (${reason})...`);
      await runAgent('kommo_analyzer', { triggerType: 'webhook', targetTalkId: Number(talkId), force: false });
    } catch (err) {
      console.error(`[Kommo Webhook] Erro ao analisar Talk #${talkId}:`, err.message);
    }
  }, delayMs);
  kommoWebhookTimers.set(key, timer);
}

function handleKommoWebhook(payload = {}) {
  const talkTargets = new Map(); // talkId -> { delayMs, reason }
  const leadTargets = new Set();

  const asArr = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);

  for (const ev of [...asArr(payload?.talk?.add), ...asArr(payload?.talk?.update)]) {
    const tid = Number(ev?.talk_id || ev?.id);
    if (!tid) continue;
    const isClosed = String(ev?.status || '').toLowerCase() === 'closed' || Boolean(ev?.is_closed);
    talkTargets.set(tid, {
      delayMs: isClosed ? 10_000 : KOMMO_WEBHOOK_DEBOUNCE_MS,
      reason: isClosed ? 'talk_closed' : 'talk_update',
    });
  }

  for (const ev of asArr(payload?.message?.add)) {
    const tid = Number(ev?.talk_id);
    const lid = Number(ev?.entity_id || ev?.element_id);
    if (tid) {
      if (!talkTargets.has(tid)) {
        talkTargets.set(tid, { delayMs: KOMMO_WEBHOOK_DEBOUNCE_MS, reason: 'message_add' });
      }
    } else if (lid) {
      leadTargets.add(lid);
    }
  }

  for (const ev of [...asArr(payload?.leads?.add), ...asArr(payload?.leads?.status), ...asArr(payload?.leads?.update)]) {
    const lid = Number(ev?.id);
    if (lid) leadTargets.add(lid);
  }

  const queuedTalks = [];
  for (const [tid, info] of talkTargets.entries()) {
    scheduleKommoTalkAnalysis(tid, info.delayMs, info.reason);
    queuedTalks.push({ talkId: tid, delayMs: info.delayMs, reason: info.reason });
  }

  const queuedLeads = [...leadTargets];
  if (queuedLeads.length > 0) {
    for (const lid of queuedLeads) {
      const key = `lead:${lid}`;
      if (kommoWebhookTimers.has(key)) clearTimeout(kommoWebhookTimers.get(key));
      const timer = setTimeout(async () => {
        kommoWebhookTimers.delete(key);
        const tids = await resolveTalkIdsFromLead(lid);
        for (const tid of tids) {
          scheduleKommoTalkAnalysis(tid, 1000, `lead_${lid}`);
        }
      }, KOMMO_WEBHOOK_DEBOUNCE_MS);
      kommoWebhookTimers.set(key, timer);
    }
  }

  return { queuedTalks, queuedLeads, debounceMs: KOMMO_WEBHOOK_DEBOUNCE_MS };
}

module.exports = {
  listAgents,
  getAgent,
  createAgent,
  updateAgent,
  deleteAgent,
  listAgentRuns,
  countAgentRuns,
  runAgent,
  startAgencyScheduler,
  getKommoConsolidatedReport,
  handleKommoWebhook,
};
