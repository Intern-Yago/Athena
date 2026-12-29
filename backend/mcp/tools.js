/**
 * tools.js
 *
 * Ferramentas do MCP da Athena. Cada ferramenta chama a própria API do backend (rotas /api/crm e /api públicas)
 * com um token de 5 minutos da pessoa conectada. Assim valem as mesmas regras do CRM:
 * permissões por cargo, filtros por vendedor, trava de conta bloqueada e log de auditoria.
 *
 * Há ferramentas específicas (mais fáceis para a IA) e a crm_api, que chama qualquer rota de /api/crm.
 * O que o cargo não pode fazer no CRM, também não pode fazer pelo MCP: a recusa vem do próprio CRM.
 * Conversas do WhatsApp (leitor Baileys) só para administrador, e cada leitura fica na auditoria.
 */

const { z } = require('zod');

const SITE_URL = 'https://www.athenaconsultoria.com.br';
const MAX_TEXT = 60000;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

function asText(data) {
  let text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  if (text.length > MAX_TEXT) {
    text = `${text.slice(0, MAX_TEXT)}\n… (resposta cortada em ${MAX_TEXT} caracteres; refine a busca ou use paginação)`;
  }
  return { content: [{ type: 'text', text }] };
}

function asError(message) {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

/** Produto do site no formato curto, respeitando "preço oculto" (Mahovi, Lapek, etc.). */
function publicProduct(p) {
  const priceVisible = p.isPriceVisible !== false && p.is_price_visible !== false;
  return {
    id: p.id,
    nome: p.name,
    sku: p.sku || null,
    marca: p.brandName || null,
    categoria: p.categoryName || null,
    preco: priceVisible ? (p.precoVenda || p.price || null) : null,
    preco_observacao: priceVisible ? null : 'Preço sob consulta no WhatsApp (61) 98348-5671',
    parcelamento: priceVisible && p.installmentCount && p.installmentTotalPrice
      ? { parcelas: p.installmentCount, total: p.installmentTotalPrice }
      : null,
    em_estoque: Boolean(p.inStock) || Number(p.stock) > 0,
    destaque: Boolean(p.isFeatured),
    selo: p.badge || null,
    link: p.slug ? `${SITE_URL}/produto/${p.slug}` : null,
    imagem: p.image || null,
  };
}

/** Aceita só caminhos relativos dentro de /api/crm (sem "..", sem esquema, sem query embutida). */
function normalizeCrmPath(raw) {
  let path = String(raw || '').trim();
  path = path.replace(/^\/?api\/crm/, '');
  if (!path.startsWith('/')) path = `/${path}`;
  if (!/^\/[A-Za-z0-9_\-/.]*$/.test(path) || path.includes('//') || path.split('/').some((seg) => seg === '..' || seg === '.')) {
    throw new Error('Caminho inválido: use algo como "/customers/123".');
  }
  return path;
}

/**
 * @param {import('@modelcontextprotocol/sdk/server/mcp.js').McpServer} server
 * @param {{ callApi: (method: string, path: string, opts?: { query?: object, body?: object, auth?: boolean }) => Promise<any> }} ctx
 */
function registerTools(server, ctx) {
  const { callApi } = ctx;

  const run = (fn) => async (args) => {
    try {
      return await fn(args || {});
    } catch (err) {
      return asError(err.message || String(err));
    }
  };

  // ---------------------------------------------------------------
  // SITE (catálogo público: o mesmo que o cliente vê)
  // ---------------------------------------------------------------

  server.registerTool('site_buscar_produtos', {
    title: 'Buscar produtos no site',
    description: 'Busca produtos publicados no site da Athena (www.athenaconsultoria.com.br), como o cliente vê. Produtos com preço oculto voltam sem preço ("sob consulta"); nunca invente um preço para eles. Filtre por marca ou categoria com os ids de site_listar_marcas e site_listar_categorias.',
    inputSchema: {
      busca: z.string().max(100).optional().describe('Texto a buscar no nome, descrição ou selo (ex.: "scanner eaata", "elevador 4t")'),
      marca_id: z.string().max(100).optional().describe('Id da marca'),
      categoria_id: z.string().max(100).optional().describe('Id da categoria'),
      pagina: z.number().int().min(1).max(1000).optional().default(1),
      limite: z.number().int().min(1).max(50).optional().default(20),
    },
    annotations: READ_ONLY,
  }, run(async ({ busca, marca_id, categoria_id, pagina, limite }) => {
    const res = await callApi('GET', '/api/products', {
      auth: false,
      query: { search: busca, brand: marca_id, category: categoria_id, page: pagina, limit: limite, status: 'published' },
    });
    return asText({ produtos: (res.data || []).map(publicProduct), paginacao: res.pagination || null });
  }));

  server.registerTool('site_listar_marcas', {
    title: 'Listar marcas do site',
    description: 'Lista as marcas visíveis no site da Athena, com id e slug.',
    inputSchema: {},
    annotations: READ_ONLY,
  }, run(async () => {
    const res = await callApi('GET', '/api/brands', { auth: false });
    const list = Array.isArray(res) ? res : (res.data || []);
    return asText(list.filter((b) => !b.isHidden && !b.is_hidden).map((b) => ({ id: b.id, nome: b.name, slug: b.slug })));
  }));

  server.registerTool('site_listar_categorias', {
    title: 'Listar categorias do site',
    description: 'Lista as categorias de produto do site da Athena, com id e slug.',
    inputSchema: {},
    annotations: READ_ONLY,
  }, run(async () => {
    const res = await callApi('GET', '/api/categories', { auth: false });
    const list = Array.isArray(res) ? res : (res.data || []);
    return asText(list.map((c) => ({ id: c.id, nome: c.name, slug: c.slug, pai: c.parentId || c.parent_id || null })));
  }));

  // ---------------------------------------------------------------
  // CRM — consulta
  // ---------------------------------------------------------------

  server.registerTool('crm_buscar_clientes', {
    title: 'Buscar clientes no CRM',
    description: 'Busca clientes (oficinas, empresas, pessoas) no CRM da Athena por nome, CNPJ/CPF, telefone ou cidade. Retorna a lista resumida com o id usado em crm_ver_cliente.',
    inputSchema: {
      busca: z.string().max(120).optional().describe('Nome, documento, telefone ou cidade'),
      classe_abc: z.enum(['A', 'B', 'C']).optional().describe('Filtra pela curva ABC'),
      inatividade: z.string().max(40).optional().describe('Filtro de inatividade usado no CRM (ex.: "ativo", "em_risco", "inativo")'),
      ordenar_por: z.enum(['name_asc', 'name_desc', 'date_desc', 'date_asc', 'value_desc', 'value_asc', 'last_purchase']).optional()
        .describe('value_desc = quem mais comprou (valor total, desde sempre); last_purchase = compra mais recente; name_asc = nome; date_desc = cadastro mais novo'),
      pagina: z.number().int().min(1).max(10000).optional().default(1),
      limite: z.number().int().min(1).max(100).optional().default(25),
    },
    annotations: READ_ONLY,
  }, run(async ({ busca, classe_abc, inatividade, ordenar_por, pagina, limite }) => {
    const res = await callApi('GET', '/api/crm/customers', {
      query: { search: busca, abcClass: classe_abc, inactivityStatus: inatividade, sortBy: ordenar_por, page: pagina, limit: limite },
    });
    const { success, ...rest } = res;
    return asText(rest);
  }));

  server.registerTool('crm_ranking_clientes', {
    title: 'Ranking de clientes por valor comprado',
    description: 'Mostra os clientes que mais compraram em valor (R$), somando os pedidos válidos do CRM (Omie, site e manuais), líquidos de devolução. Aceita período (ex.: só este ano) e fornecedor (Athena, EAATA ou MAHOVI). Traz posição, valor total, nº de pedidos, ticket médio, participação no total e datas da primeira e última compra. Use para "quem mais comprou", "maiores clientes", "top 10 do ano".',
    inputSchema: {
      de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Data inicial AAAA-MM-DD (sem = desde o primeiro pedido)'),
      ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Data final AAAA-MM-DD (sem = até hoje)'),
      fornecedor: z.string().max(100).optional().describe('Fornecedor do pedido: "Athena" (venda direta/distribuição, inclui Sigma e demais marcas), "EAATA" ou "MAHOVI" (representação)'),
      ordem: z.enum(['maior', 'menor']).optional().default('maior').describe('maior = quem mais comprou primeiro'),
      limite: z.number().int().min(1).max(200).optional().default(10),
    },
    annotations: READ_ONLY,
  }, run(async ({ de, ate, fornecedor, ordem, limite }) => {
    const res = await callApi('GET', '/api/crm/customers/ranking', {
      query: { from: de, to: ate, supplier: fornecedor, order: ordem === 'menor' ? 'asc' : 'desc', limit: limite },
    });
    return asText(res.data);
  }));

  server.registerTool('crm_ver_cliente', {
    title: 'Ver ficha do cliente',
    description: 'Abre a ficha completa de um cliente do CRM (contatos, equipamentos, preferências, classificação). Opcionalmente traz a linha do tempo (pedidos, conversas, tarefas, histórico), o relacionamento (o que já comprou, recorrência, oportunidades) e os pedidos.',
    inputSchema: {
      cliente_id: z.string().min(1).max(100),
      incluir_linha_do_tempo: z.boolean().optional().default(false),
      incluir_relacionamento: z.boolean().optional().default(false),
      incluir_pedidos: z.boolean().optional().default(false),
    },
    annotations: READ_ONLY,
  }, run(async ({ cliente_id, incluir_linha_do_tempo, incluir_relacionamento, incluir_pedidos }) => {
    const id = encodeURIComponent(cliente_id);
    const [cliente, linha, relacionamento, pedidos] = await Promise.all([
      callApi('GET', `/api/crm/customers/${id}`),
      incluir_linha_do_tempo ? callApi('GET', `/api/crm/customers/${id}/timeline`) : null,
      incluir_relacionamento ? callApi('GET', `/api/crm/customers/${id}/relationship`) : null,
      incluir_pedidos ? callApi('GET', `/api/crm/customers/${id}/orders`) : null,
    ]);
    return asText({
      cliente: cliente.data,
      ...(linha ? { linha_do_tempo: linha.data } : {}),
      ...(relacionamento ? { relacionamento: relacionamento.data } : {}),
      ...(pedidos ? { pedidos: pedidos.data ?? pedidos } : {}),
    });
  }));

  server.registerTool('crm_listar_funis', {
    title: 'Listar funis e etapas',
    description: 'Lista os funis de venda do CRM com suas etapas (ids usados para listar, criar e mover leads).',
    inputSchema: {},
    annotations: READ_ONLY,
  }, run(async () => asText((await callApi('GET', '/api/crm/funnels')).data)));

  server.registerTool('crm_listar_leads', {
    title: 'Listar leads de um funil',
    description: 'Lista os cards (leads/negócios) de um funil do CRM, opcionalmente de uma etapa ou por texto.',
    inputSchema: {
      funil_id: z.string().min(1).max(100),
      etapa_id: z.string().max(100).optional(),
      busca: z.string().max(120).optional(),
    },
    annotations: READ_ONLY,
  }, run(async ({ funil_id, etapa_id, busca }) => {
    const res = await callApi('GET', '/api/crm/leads', { query: { funnelId: funil_id, stageId: etapa_id, search: busca } });
    return asText(res.data);
  }));

  server.registerTool('crm_listar_tarefas', {
    title: 'Listar tarefas',
    description: 'Lista tarefas do CRM. Vendedor vê só as próprias; administrador/gestor pode filtrar por responsável.',
    inputSchema: {
      status: z.string().max(40).optional().describe('Ex.: "pendente", "aguardando_resposta", "concluida"'),
      prioridade: z.enum(['P1', 'P2', 'P3']).optional(),
      vencimento: z.string().max(20).optional().describe('Filtro de vencimento aceito pelo CRM (ex.: "hoje", "atrasadas", "semana")'),
      busca: z.string().max(120).optional(),
      responsavel_email: z.string().max(254).optional().describe('Só para administrador/gestor'),
      limite: z.number().int().min(1).max(200).optional().default(50),
    },
    annotations: READ_ONLY,
  }, run(async ({ status, prioridade, vencimento, busca, responsavel_email, limite }) => {
    const res = await callApi('GET', '/api/crm/tasks', {
      query: { status, priority: prioridade, due: vencimento, search: busca, assignedTo: responsavel_email, limit: limite },
    });
    return asText(res.data);
  }));

  server.registerTool('crm_agenda', {
    title: 'Ver agenda',
    description: 'Lista compromissos e visitas da agenda do CRM entre duas datas.',
    inputSchema: {
      inicio: z.string().max(30).describe('Data inicial, AAAA-MM-DD'),
      fim: z.string().max(30).describe('Data final, AAAA-MM-DD'),
      tipo: z.string().max(40).optional().describe('Tipo de compromisso (ex.: "visita")'),
    },
    annotations: READ_ONLY,
  }, run(async ({ inicio, fim, tipo }) => {
    const res = await callApi('GET', '/api/crm/appointments', { query: { start: inicio, end: fim, type: tipo } });
    return asText(res.data);
  }));

  server.registerTool('crm_listar_pedidos', {
    title: 'Listar pedidos',
    description: 'Lista os pedidos mais recentes registrados no CRM (Omie, site e manuais), com cliente, fornecedor e valores.',
    inputSchema: {
      pagina: z.number().int().min(1).max(10000).optional().default(1),
      limite: z.number().int().min(1).max(100).optional().default(30),
    },
    annotations: READ_ONLY,
  }, run(async ({ pagina, limite }) => {
    const { success, ...rest } = await callApi('GET', '/api/crm/orders', { query: { page: pagina, limit: limite } });
    return asText(rest);
  }));

  server.registerTool('crm_painel', {
    title: 'Painel do CRM',
    description: 'Indicadores do painel do CRM (vendas, comissões, funil) no período. Vendedor vê os próprios números; administrador vê a equipe.',
    inputSchema: {
      de: z.string().max(10).optional().describe('Data inicial AAAA-MM-DD'),
      ate: z.string().max(10).optional().describe('Data final AAAA-MM-DD'),
      modalidade: z.string().max(40).optional().describe('Modalidade de venda (ex.: "revenda", "representacao")'),
      fornecedor: z.string().max(100).optional(),
      responsavel: z.string().max(254).optional().describe('E-mail do vendedor (só administrador)'),
    },
    annotations: READ_ONLY,
  }, run(async ({ de, ate, modalidade, fornecedor, responsavel }) => {
    const res = await callApi('GET', '/api/crm/dashboard/overview', {
      query: { from: de, to: ate, modality: modalidade, supplier: fornecedor, owner: responsavel },
    });
    return asText(res.data);
  }));

  server.registerTool('crm_painel_comercial', {
    title: 'Painel comercial',
    description: 'Painel comercial do CRM (vendas do mês, metas, funil comercial). Vendedor vê os próprios números; administrador vê a equipe.',
    inputSchema: {
      mes: z.string().max(7).optional().describe('Mês no formato AAAA-MM'),
      de: z.string().max(10).optional().describe('Data inicial AAAA-MM-DD'),
      ate: z.string().max(10).optional().describe('Data final AAAA-MM-DD'),
      funil: z.string().max(64).optional().describe('Padrão: "comercial"'),
      responsavel: z.string().max(254).optional().describe('E-mail do vendedor (só administrador)'),
    },
    annotations: READ_ONLY,
  }, run(async ({ mes, de, ate, funil, responsavel }) => {
    const res = await callApi('GET', '/api/crm/dashboard/commercial', {
      query: { month: mes, from: de, to: ate, funnel: funil, owner: responsavel },
    });
    return asText(res.data);
  }));

  // ---------------------------------------------------------------
  // WHATSAPP (leitor Baileys, só leitura, só admin)
  // ---------------------------------------------------------------

  server.registerTool('whatsapp_status', {
    title: 'Status do leitor de WhatsApp',
    description: 'Mostra se o leitor de WhatsApp (Baileys) do número comercial está conectado e quantas mensagens estão guardadas. Só administrador.',
    inputSchema: {},
    annotations: READ_ONLY,
  }, run(async () => {
    const { data } = await callApi('GET', '/api/crm/whatsapp-reader/status');
    const { qr, ...rest } = data || {};
    return asText({ ...rest, qr_pendente: Boolean(qr) });
  }));

  server.registerTool('whatsapp_listar_conversas', {
    title: 'Listar conversas do WhatsApp',
    description: 'Lista as conversas individuais do WhatsApp comercial guardadas pelo leitor, mais recentes primeiro, com a última mensagem. Busca por nome do contato ou telefone. Só administrador. Use apenas quando a pessoa pedir para ver conversas.',
    inputSchema: {
      busca: z.string().max(80).optional().describe('Nome do contato ou telefone'),
      dias: z.number().int().min(1).max(180).optional().default(30),
      limite: z.number().int().min(1).max(200).optional().default(50),
    },
    annotations: READ_ONLY,
  }, run(async ({ busca, dias, limite }) => {
    const { data } = await callApi('GET', '/api/crm/whatsapp-reader/conversations', { query: { search: busca, days: dias, limit: limite } });
    return asText(data);
  }));

  server.registerTool('whatsapp_ler_conversa', {
    title: 'Ler conversa do WhatsApp',
    description: 'Lê as mensagens trocadas com um telefone no WhatsApp comercial (entrada e saída, em ordem). O leitor nunca envia mensagens. Só administrador. Use apenas quando a pessoa pedir.',
    inputSchema: {
      telefone: z.string().min(8).max(30).describe('Telefone com DDD (ex.: 61983485671)'),
      dias: z.number().int().min(1).max(365).optional().default(60),
      limite: z.number().int().min(1).max(1000).optional().default(250),
    },
    annotations: READ_ONLY,
  }, run(async ({ telefone, dias, limite }) => {
    const { data } = await callApi('GET', '/api/crm/whatsapp-reader/messages', { query: { phone: telefone, days: dias, limit: limite } });
    const mensagens = (data || []).map((m) => ({
      quando: new Date(m.created_at * 1000).toISOString(),
      de: m.type === 'outgoing' ? 'Athena' : (m.author?.name || 'Cliente'),
      tipo: m.message_type,
      texto: m.text,
      ...(m.wa_origin ? { origem_anuncio: m.wa_origin } : {}),
    }));
    return asText({ telefone, total: mensagens.length, mensagens });
  }));

  // ---------------------------------------------------------------
  // CRM — acesso completo (qualquer rota, com as permissões de quem conectou)
  // ---------------------------------------------------------------

  server.registerTool('crm_api', {
    title: 'Chamar qualquer rota do CRM',
    description: [
      'Acesso completo à API do CRM (/api/crm/...), com o cargo e as permissões de quem conectou, para o que as outras ferramentas não cobrem.',
      'Prefira as ferramentas específicas quando existirem. Antes de qualquer DELETE ou ação em massa, confirme com a pessoa.',
      'Rotas principais: funnels, stages, leads (/:id, /:id/transfer, /:id/transitions), customers (/:id, /:id/timeline, /:id/talks, /:id/issues, /:id/relationship, /:id/cross-sell, /:id/preferences, /:id/branches),',
      'customers/ranking (from, to, supplier, limit), tasks (/summary, /team-overview, /:id/history, generate-regua, generate-reconecta), appointments, orders (/:id/items, sync-omie, manual), equipments, workshops, team, agents, agent-runs,',
      'dashboard/overview, dashboard/commercial, analytics/product-demand, analytics/top-searches, audit-logs, scripts, handoffs, sector-tickets, vouchers, cross-sell, customer-merge,',
      'notifications, settings, stock (estoque próprio), subscriptions, whatsapp-reader (status, conversations, messages), v2 (CRM 2.0, quando ligado).',
    ].join(' '),
    inputSchema: {
      metodo: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
      caminho: z.string().min(1).max(300).describe('Caminho depois de /api/crm, ex.: "/customers/cus_123/talks"'),
      query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional().describe('Parâmetros de busca da URL'),
      corpo: z.record(z.string(), z.unknown()).optional().describe('Corpo JSON para POST/PUT/PATCH'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  }, run(async ({ metodo, caminho, query, corpo }) => {
    const path = normalizeCrmPath(caminho);
    const res = await callApi(metodo, `/api/crm${path}`, { query, body: metodo === 'GET' || metodo === 'DELETE' ? undefined : (corpo || {}) });
    return asText(res);
  }));

  server.registerTool('crm_buscar_produtos_catalogo', {
    title: 'Buscar produtos (visão interna)',
    description: 'Busca produtos no catálogo interno do CRM por nome, SKU ou marca, incluindo rascunhos. Para preço a passar ao cliente, siga sempre a tabela oficial da marca; não calcule preço por conta própria.',
    inputSchema: {
      busca: z.string().max(120).optional(),
      pagina: z.number().int().min(1).max(1000).optional().default(1),
      limite: z.number().int().min(1).max(60).optional().default(30),
    },
    annotations: READ_ONLY,
  }, run(async ({ busca, pagina, limite }) => {
    const { success, ...rest } = await callApi('GET', '/api/crm/catalog/products', { query: { search: busca, page: pagina, limit: limite } });
    return asText(rest);
  }));

  // ---------------------------------------------------------------
  // CRM — escrita (fica no log de auditoria do CRM com o nome da pessoa)
  // ---------------------------------------------------------------

  server.registerTool('crm_criar_lead', {
    title: 'Criar lead',
    description: 'Cria um card (lead) num funil do CRM. O CRM bloqueia duplicata no mesmo funil (mesmo cliente ou telefone). Use crm_listar_funis para achar funil_id e etapa_id.',
    inputSchema: {
      funil_id: z.string().min(1).max(100),
      etapa_id: z.string().max(100).optional().describe('Se omitido, vai para a primeira etapa'),
      nome: z.string().min(1).max(200).describe('Nome do contato ou da oficina'),
      telefone: z.string().max(40).optional(),
      email: z.string().max(254).optional(),
      empresa: z.string().max(200).optional(),
      documento: z.string().max(20).optional().describe('CPF ou CNPJ'),
      produto_desejado: z.string().max(200).optional(),
      valor_estimado: z.number().min(0).optional(),
      prioridade: z.enum(['low', 'medium', 'high']).optional(),
      observacoes: z.string().max(4000).optional(),
      cliente_id: z.string().max(100).optional().describe('Id do cliente já cadastrado, se houver'),
    },
    annotations: WRITE,
  }, run(async (a) => {
    const res = await callApi('POST', '/api/crm/leads', {
      body: {
        funnelId: a.funil_id,
        stageId: a.etapa_id,
        name: a.nome,
        phone: a.telefone,
        email: a.email,
        company: a.empresa,
        document: a.documento,
        desired_product: a.produto_desejado,
        estimated_value: a.valor_estimado,
        priority: a.prioridade,
        notes: a.observacoes,
        customer_id: a.cliente_id,
        source: 'mcp',
      },
    });
    return asText({ criado: res.data });
  }));

  server.registerTool('crm_mover_lead', {
    title: 'Mover lead de etapa',
    description: 'Move um lead para outra etapa do mesmo funil. Etapas de ganho podem exigir dados do pedido; se o CRM recusar, a mensagem explica o que falta.',
    inputSchema: {
      lead_id: z.string().min(1).max(100),
      etapa_id: z.string().min(1).max(100),
      motivo: z.string().max(500).optional().describe('Motivo da mudança (obrigatório em algumas etapas, ex.: perda)'),
    },
    annotations: WRITE,
  }, run(async ({ lead_id, etapa_id, motivo }) => {
    const res = await callApi('PUT', `/api/crm/leads/${encodeURIComponent(lead_id)}/stage`, { body: { stageId: etapa_id, reason: motivo } });
    return asText({ atualizado: res.data ?? res });
  }));

  server.registerTool('crm_registrar_historico', {
    title: 'Registrar no histórico do cliente',
    description: 'Adiciona uma anotação ao histórico de um cliente do CRM (ligação, visita, conversa, observação).',
    inputSchema: {
      cliente_id: z.string().min(1).max(100),
      tipo: z.string().min(1).max(40).describe('Ex.: "ligacao", "visita", "whatsapp", "email", "nota"'),
      titulo: z.string().min(1).max(200),
      detalhes: z.string().max(4000).optional(),
      data: z.string().max(30).optional().describe('Quando aconteceu (ISO 8601). Padrão: agora'),
    },
    annotations: WRITE,
  }, run(async ({ cliente_id, tipo, titulo, detalhes, data }) => {
    const res = await callApi('POST', `/api/crm/customers/${encodeURIComponent(cliente_id)}/history`, {
      body: { type: tipo, title: titulo, details: { texto: detalhes || '', origem: 'mcp' }, occurred_at: data || null },
    });
    return asText({ registrado: res.data });
  }));

  server.registerTool('crm_criar_tarefa', {
    title: 'Criar tarefa',
    description: 'Cria uma tarefa no CRM. Sem responsável, fica para quem está conectado; só administrador/gestor delega para outra pessoa.',
    inputSchema: {
      titulo: z.string().min(1).max(200),
      descricao: z.string().max(4000).optional(),
      responsavel_email: z.string().max(254).optional(),
      prioridade: z.enum(['P1', 'P2', 'P3']).optional().default('P2'),
      vencimento: z.string().max(10).optional().describe('AAAA-MM-DD. Padrão: hoje'),
      cliente_id: z.string().max(100).optional(),
    },
    annotations: WRITE,
  }, run(async ({ titulo, descricao, responsavel_email, prioridade, vencimento, cliente_id }) => {
    const res = await callApi('POST', '/api/crm/tasks', {
      body: {
        title: titulo,
        description: descricao,
        assigned_to: responsavel_email,
        priority: prioridade,
        due_date: vencimento,
        customer_id: cliente_id,
        task_category: 'manual',
      },
    });
    return asText({ criada: res.data });
  }));

  server.registerTool('crm_atualizar_tarefa', {
    title: 'Atualizar tarefa',
    description: 'Atualiza o status ou o resultado de uma tarefa do CRM (ex.: concluir, marcar aguardando resposta, reagendar).',
    inputSchema: {
      tarefa_id: z.string().min(1).max(100),
      status: z.string().max(40).optional().describe('Ex.: "concluida", "aguardando_resposta", "pendente"'),
      resultado: z.string().max(2000).optional().describe('O que aconteceu'),
      proxima_acao: z.string().max(500).optional(),
      vencimento: z.string().max(10).optional().describe('Nova data AAAA-MM-DD'),
      retorno_em: z.string().max(10).optional().describe('Data de follow-up AAAA-MM-DD'),
    },
    annotations: WRITE,
  }, run(async ({ tarefa_id, status, resultado, proxima_acao, vencimento, retorno_em }) => {
    const res = await callApi('PATCH', `/api/crm/tasks/${encodeURIComponent(tarefa_id)}`, {
      body: { status, outcome: resultado, next_action: proxima_acao, due_date: vencimento, follow_up_date: retorno_em },
    });
    return asText({ atualizada: res.data ?? res });
  }));
}

module.exports = { registerTools, publicProduct, normalizeCrmPath };
