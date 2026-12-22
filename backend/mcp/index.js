/**
 * mcp/index.js
 *
 * Servidor MCP remoto da Athena (site + CRM) para conectar Claude, ChatGPT e outros clientes de IA.
 *
 *   URL do conector:  <MCP_PUBLIC_URL>/mcp          (ex.: https://athena-backend-hu1m.onrender.com/mcp)
 *   Login:            OAuth 2.1 + PKCE com o e-mail e a senha do CRM (tela em /authorize)
 *
 * Rotas criadas na raiz do app:
 *   /.well-known/oauth-authorization-server, /.well-known/oauth-protected-resource/mcp
 *   /authorize, /token, /register, /revoke        (servidor de autorização do SDK)
 *   POST /mcp/oauth/login                          (envio da tela de login)
 *   POST /mcp                                      (Streamable HTTP, sem sessão)
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } = require('@modelcontextprotocol/sdk/server/auth/router.js');
const { requireBearerAuth } = require('@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js');
const { createOAuthStore } = require('./oauthStore');
const { createOAuthProvider } = require('./oauthProvider');
const { registerTools } = require('./tools');

const DEFAULT_PUBLIC_URL = 'https://athena-backend-hu1m.onrender.com';
const INTERNAL_TOKEN_TTL = 5 * 60;

/** Caminhos que o bloqueio de "acesso direto à origem" (ATHENA_ORIGIN_SECRET) precisa deixar passar. */
function isMcpPublicPath(path) {
  return path === '/mcp'
    || path.startsWith('/mcp/')
    || path.startsWith('/.well-known/oauth-authorization-server')
    || path.startsWith('/.well-known/oauth-protected-resource')
    || path === '/authorize'
    || path === '/token'
    || path === '/register'
    || path === '/revoke';
}

function userQueries(pool) {
  const columns = `id, name, email, password_hash AS "passwordHash", role,
    COALESCE(is_locked, false) AS "isLocked", locked_until AS "lockedUntil"`;
  return {
    async findUserByEmail(email) {
      if (!pool) return null;
      const { rows } = await pool.query(`SELECT ${columns} FROM users WHERE LOWER(email) = $1 LIMIT 1`, [email]);
      return rows[0] || null;
    },
    async findUserById(id) {
      if (!pool) return null;
      const { rows } = await pool.query(`SELECT ${columns} FROM users WHERE id::text = $1 LIMIT 1`, [String(id)]);
      return rows[0] || null;
    },
  };
}

/**
 * Cria o cliente HTTP interno: chama a própria API do backend como a pessoa conectada.
 */
function createApiCaller({ baseUrl, user, generateToken, originSecret, clientIp, fetchImpl = fetch }) {
  return async function callApi(method, path, { query, body, auth = true } = {}) {
    const url = new URL(path, baseUrl);
    for (const [key, value] of Object.entries(query || {})) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    }
    const headers = { Accept: 'application/json', 'User-Agent': 'athena-mcp/1.0' };
    if (auth) {
      const { token } = generateToken({ id: user.id, name: user.name, email: user.email, role: user.role, viaMcp: true }, INTERNAL_TOKEN_TTL);
      headers.Authorization = `Bearer ${token}`;
    }
    if (originSecret) headers['x-athena-origin-secret'] = originSecret;
    if (clientIp) headers['X-Forwarded-For'] = clientIp;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await fetchImpl(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { raw: text.slice(0, 2000) }; }
    if (!res.ok || data?.success === false) {
      const message = data?.error || data?.message || `HTTP ${res.status}`;
      throw new Error(`${message} (HTTP ${res.status} em ${method} ${url.pathname})`);
    }
    return data;
  };
}

function createMcpServer(callApi) {
  const server = new McpServer(
    { name: 'athena', title: 'Athena Soluções Automotivas — site e CRM', version: '1.0.0' },
    {
      instructions: [
        'Ferramentas do site (catálogo público) e do CRM da Athena Soluções Automotivas (Brasília/DF).',
        'Cada chamada roda com o cargo e as permissões da pessoa que conectou; recusas de permissão vêm do próprio CRM.',
        'Preço: nunca invente nem calcule preço. Produto com preço oculto é "sob consulta no WhatsApp (61) 98348-5671".',
        'Antes de criar lead, procure o cliente com crm_buscar_clientes para não duplicar.',
        'crm_api dá acesso a qualquer rota do CRM; confirme com a pessoa antes de apagar ou fazer ações em massa.',
        'Conversas do WhatsApp (whatsapp_*) só quando a pessoa pedir; só administrador tem acesso.',
      ].join('\n'),
    }
  );
  registerTools(server, { callApi });
  return server;
}

/**
 * Monta o MCP no app Express.
 * @param {import('express').Express} app
 * @param {object} deps
 */
function mountMcp(app, deps) {
  const publicUrl = new URL(process.env.MCP_PUBLIC_URL || deps.publicUrl || DEFAULT_PUBLIC_URL);
  const mcpUrl = new URL('/mcp', publicUrl);
  const internalBaseUrl = deps.internalBaseUrl || `http://127.0.0.1:${deps.port}`;
  const getClientIp = deps.getClientIp || ((req) => req.ip);

  const store = createOAuthStore(deps.pool);
  store.ensureSchema().catch((err) => console.warn('[MCP] não consegui criar as tabelas OAuth agora:', err.message));

  const { provider, loginHandler } = createOAuthProvider({
    store,
    ...userQueries(deps.pool),
    ...(deps.userQueries || {}),
    checkPassword: deps.checkPassword,
    signingSecret: deps.signingSecret,
    logSecurityEvent: deps.logSecurityEvent,
    getClientIp,
  });

  // Servidor de autorização: metadata, registro dinâmico de clientes, /authorize, /token, /revoke
  app.use(mcpAuthRouter({
    provider,
    issuerUrl: publicUrl,
    resourceServerUrl: mcpUrl,
    resourceName: 'Athena — site e CRM',
    scopesSupported: ['athena'],
  }));

  // Envio da tela de login (mesmos limites de força bruta do login do site, quando fornecidos)
  const loginGuards = [deps.loginSlowDown, deps.loginLimiter].filter(Boolean);
  app.post('/mcp/oauth/login', express.urlencoded({ extended: false, limit: '20kb' }), ...loginGuards, (req, res, next) => {
    loginHandler(req, res).catch(next);
  });

  const mcpLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.auth?.extra?.user?.id || getClientIp(req),
    validate: false,
    message: { jsonrpc: '2.0', error: { code: -32000, message: 'Muitas chamadas ao MCP. Aguarde um minuto.' }, id: null },
  });

  const bearer = requireBearerAuth({
    verifier: provider,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl),
  });

  app.post('/mcp', bearer, mcpLimiter, async (req, res) => {
    const user = req.auth?.extra?.user;
    const callApi = createApiCaller({
      baseUrl: internalBaseUrl,
      user,
      generateToken: deps.generateToken,
      originSecret: deps.originSecret,
      clientIp: getClientIp(req),
    });
    const server = createMcpServer(callApi);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('[MCP] erro ao atender requisição:', err);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Erro interno no servidor MCP.' }, id: null });
      }
    }
  });

  // Sem sessão: não há stream GET nem encerramento de sessão
  const methodNotAllowed = (req, res) => {
    res.set('Allow', 'POST').status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Método não permitido.' }, id: null });
  };
  app.get('/mcp', methodNotAllowed);
  app.delete('/mcp', methodNotAllowed);

  console.log(`[MCP] servidor remoto pronto em ${mcpUrl.href}`);
  return { store, provider, mcpUrl };
}

module.exports = { mountMcp, isMcpPublicPath, createApiCaller, createMcpServer };
