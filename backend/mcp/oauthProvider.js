/**
 * oauthProvider.js
 *
 * Servidor de autorização OAuth 2.1 do MCP da Athena.
 * Claude, ChatGPT e outros clientes se registram sozinhos (Dynamic Client Registration),
 * mandam a pessoa para a tela de login do CRM e recebem um token ligado a ESSA pessoa.
 * Cada ferramenta roda com o cargo e as permissões dela no CRM.
 */

const crypto = require('crypto');
const {
  InvalidGrantError,
  InvalidTokenError,
  InvalidRequestError,
} = require('@modelcontextprotocol/sdk/server/auth/errors.js');

const ACCESS_TOKEN_TTL = 60 * 60; // 1 hora
const REFRESH_TOKEN_TTL = 30 * 24 * 60 * 60; // 30 dias
const LOGIN_REQUEST_TTL = 10 * 60; // a tela de login vale 10 minutos

// Mesmos cargos que entram no CRM (crmAuthMiddleware.ALLOWED_CRM_ROLES)
const MCP_ALLOWED_ROLES = new Set([
  'admin', 'staff', 'vendedor', 'comercial', 'administrativo',
  'financeiro', 'tecnico', 'operacoes', 'edicao', 'editor',
]);

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function createSigner(secret) {
  const key = secret || crypto.randomBytes(32).toString('hex');
  return {
    sign(payload) {
      const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const sig = crypto.createHmac('sha256', key).update(body).digest('base64url');
      return `${body}.${sig}`;
    },
    verify(blob) {
      if (typeof blob !== 'string' || !blob.includes('.')) return null;
      const [body, sig] = blob.split('.');
      const expected = crypto.createHmac('sha256', key).update(body).digest('base64url');
      const a = Buffer.from(sig || '');
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      try {
        const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
        return payload;
      } catch (_) {
        return null;
      }
    },
  };
}

function renderLoginPage({ clientName, redirectHost, request, error, email }) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Conectar ao Athena CRM</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: #f4f4f5; color: #18181b; }
  main { width: min(400px, calc(100vw - 32px)); background: #fff; border-radius: 12px; padding: 32px 28px; box-shadow: 0 1px 3px rgba(0,0,0,.08), 0 8px 24px rgba(0,0,0,.06); }
  h1 { font-size: 1.25rem; margin: 0 0 8px; }
  p { margin: 0 0 20px; line-height: 1.5; color: #52525b; font-size: .95rem; }
  strong { color: #18181b; }
  label { display: block; font-size: .875rem; font-weight: 600; margin: 0 0 6px; }
  input[type=email], input[type=password] { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid #d4d4d8; border-radius: 8px; font-size: 1rem; margin-bottom: 16px; background: #fff; color: inherit; }
  input:focus { outline: 2px solid #2563eb; outline-offset: 1px; }
  button { width: 100%; padding: 11px; border: 0; border-radius: 8px; background: #18181b; color: #fff; font-size: 1rem; font-weight: 600; cursor: pointer; }
  button:hover { background: #3f3f46; }
  .error { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; padding: 10px 12px; border-radius: 8px; margin-bottom: 16px; font-size: .9rem; }
  .note { font-size: .8rem; margin: 16px 0 0; color: #71717a; }
  @media (prefers-color-scheme: dark) {
    body { background: #09090b; color: #fafafa; }
    main { background: #18181b; box-shadow: none; border: 1px solid #27272a; }
    p, .note { color: #a1a1aa; } strong { color: #fafafa; }
    input[type=email], input[type=password] { background: #09090b; border-color: #3f3f46; }
    button { background: #fafafa; color: #18181b; } button:hover { background: #d4d4d8; }
    .error { background: #450a0a; color: #fecaca; border-color: #7f1d1d; }
  }
</style>
</head>
<body>
<main>
  <h1>Conectar ao Athena CRM</h1>
  <p><strong>${escapeHtml(clientName)}</strong> quer acessar o site e o CRM da Athena em seu nome, com as mesmas permissões do seu cargo. Depois do login você volta para <strong>${escapeHtml(redirectHost)}</strong>.</p>
  ${error ? `<div class="error" role="alert">${escapeHtml(error)}</div>` : ''}
  <form method="post" action="/mcp/oauth/login" autocomplete="on">
    <input type="hidden" name="request" value="${escapeHtml(request)}">
    <label for="email">E-mail do CRM</label>
    <input id="email" name="email" type="email" required maxlength="254" autocomplete="username" value="${escapeHtml(email || '')}" ${email ? '' : 'autofocus'}>
    <label for="password">Senha</label>
    <input id="password" name="password" type="password" required maxlength="256" autocomplete="current-password" ${email ? 'autofocus' : ''}>
    <button type="submit">Entrar e autorizar</button>
  </form>
  <p class="note">Só entre se foi você quem pediu esta conexão. Você pode desconectar a qualquer momento nas configurações do aplicativo.</p>
</main>
</body>
</html>`;
}

/**
 * @param {object} deps
 * @param {ReturnType<import('./oauthStore').createOAuthStore>} deps.store
 * @param {(email: string) => Promise<object|null>} deps.findUserByEmail
 * @param {(id: string) => Promise<object|null>} deps.findUserById
 * @param {(input: string, stored: string) => Promise<boolean>} deps.checkPassword
 * @param {string} [deps.signingSecret]
 * @param {(event: object) => void} [deps.logSecurityEvent]
 * @param {(req: object) => string} [deps.getClientIp]
 */
function createOAuthProvider(deps) {
  const { store, findUserByEmail, findUserById, checkPassword } = deps;
  const logSecurityEvent = deps.logSecurityEvent || (() => {});
  const getClientIp = deps.getClientIp || ((req) => req.ip);
  const signer = createSigner(deps.signingSecret);

  const clientsStore = {
    getClient: (clientId) => store.getClient(clientId),
    registerClient: (client) => store.saveClient(client),
  };

  function sendLoginPage(res, { client, request, error, email, status = 200 }) {
    let redirectHost = '';
    try { redirectHost = new URL(request.redirectUri).host; } catch (_) { redirectHost = request.redirectUri; }
    res.status(status);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    // A tela de login só envia para ela mesma; depois redireciona para o cliente (Claude, ChatGPT...).
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'");
    res.send(renderLoginPage({
      clientName: client.client_name || 'Um aplicativo',
      redirectHost,
      request: signer.sign(request),
      error,
      email,
    }));
  }

  const provider = {
    get clientsStore() {
      return clientsStore;
    },

    async authorize(client, params, res) {
      const request = {
        clientId: client.client_id,
        redirectUri: params.redirectUri,
        codeChallenge: params.codeChallenge,
        state: params.state,
        scopes: params.scopes || [],
        resource: params.resource ? params.resource.href : undefined,
        exp: Math.floor(Date.now() / 1000) + LOGIN_REQUEST_TTL,
      };
      sendLoginPage(res, { client, request });
    },

    async challengeForAuthorizationCode(client, authorizationCode) {
      const row = await store.peekCode(authorizationCode);
      if (!row || row.client_id !== client.client_id) throw new InvalidGrantError('Código de autorização inválido ou vencido.');
      return row.code_challenge;
    },

    async exchangeAuthorizationCode(client, authorizationCode, _codeVerifier, redirectUri) {
      const row = await store.consumeCode(authorizationCode);
      if (!row || row.client_id !== client.client_id) throw new InvalidGrantError('Código de autorização inválido ou vencido.');
      if (redirectUri && redirectUri !== row.redirect_uri) throw new InvalidGrantError('redirect_uri diferente do usado na autorização.');
      return issueTokens(client.client_id, row.user_id, splitScopes(row.scopes), row.resource);
    },

    async exchangeRefreshToken(client, refreshToken, scopes) {
      const row = await store.consumeRefreshToken(refreshToken);
      if (!row || row.client_id !== client.client_id) throw new InvalidGrantError('Refresh token inválido ou vencido.');
      const user = await findUserById(row.user_id);
      if (!isUserAllowed(user)) throw new InvalidGrantError('Conta sem acesso ao CRM.');
      const granted = splitScopes(row.scopes);
      const requested = scopes && scopes.length ? scopes.filter((s) => granted.includes(s)) : granted;
      return issueTokens(client.client_id, row.user_id, requested, row.resource);
    },

    async verifyAccessToken(token) {
      const row = await store.findToken(token, 'access');
      if (!row) throw new InvalidTokenError('Token inválido ou vencido.');
      const user = await findUserById(row.user_id);
      if (!isUserAllowed(user)) throw new InvalidTokenError('Conta bloqueada ou sem acesso ao CRM.');
      return {
        token,
        clientId: row.client_id,
        scopes: splitScopes(row.scopes),
        expiresAt: Math.floor(new Date(row.expires_at).getTime() / 1000),
        resource: row.resource ? new URL(row.resource) : undefined,
        extra: {
          user: { id: String(user.id), name: user.name || '', email: user.email || '', role: String(user.role || '').toLowerCase() },
        },
      };
    },

    async revokeToken(client, request) {
      await store.revokeToken(request.token, client.client_id);
    },
  };

  async function issueTokens(clientId, userId, scopes, resource) {
    const access = await store.issueToken({ kind: 'access', clientId, userId, scopes, resource, ttlSeconds: ACCESS_TOKEN_TTL });
    const refresh = await store.issueToken({ kind: 'refresh', clientId, userId, scopes, resource, ttlSeconds: REFRESH_TOKEN_TTL });
    return {
      access_token: access.token,
      token_type: 'bearer',
      expires_in: ACCESS_TOKEN_TTL,
      refresh_token: refresh.token,
      scope: (scopes || []).join(' ') || undefined,
    };
  }

  /** POST /mcp/oauth/login — confere e-mail e senha do CRM e devolve o código ao cliente. */
  async function loginHandler(req, res) {
    const request = signer.verify(req.body?.request);
    if (!request) {
      res.status(400).type('text/plain; charset=utf-8').send('Pedido de login vencido ou inválido. Volte ao aplicativo e tente conectar de novo.');
      return;
    }
    const client = await store.getClient(request.clientId);
    if (!client || !(client.redirect_uris || []).includes(request.redirectUri)) {
      res.status(400).type('text/plain; charset=utf-8').send('Aplicativo não reconhecido. Volte ao aplicativo e tente conectar de novo.');
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const ip = getClientIp(req);
    const fail = (message, reason) => {
      logSecurityEvent({ event: 'MCP_LOGIN_ATTEMPT', email, ip, userAgent: req.headers['user-agent'], outcome: 'FAILURE', reason });
      res.locals.mcpLoginFailed = true;
      sendLoginPage(res, { client, request: { ...request, exp: Math.floor(Date.now() / 1000) + LOGIN_REQUEST_TTL }, error: message, email, status: 401 });
    };

    if (!email || !password || email.length > 254 || password.length > 256) {
      return fail('Informe e-mail e senha.', 'Campos vazios ou fora do formato');
    }

    let user = null;
    try {
      user = await findUserByEmail(email);
    } catch (err) {
      console.error('[MCP OAuth] erro ao buscar usuário:', err.message);
      res.status(503).type('text/plain; charset=utf-8').send('Banco de dados indisponível. Tente de novo em instantes.');
      return;
    }

    const passwordOk = user ? await checkPassword(password, user.passwordHash) : false;
    if (!user || !passwordOk) return fail('E-mail ou senha incorretos.', 'Credenciais inválidas');
    if (user.isLocked || (user.lockedUntil && new Date(user.lockedUntil) > new Date())) {
      return fail('Conta bloqueada. Fale com o administrador.', 'Conta bloqueada');
    }
    if (!isUserAllowed(user)) {
      return fail('Sua conta não tem acesso ao CRM.', `Cargo sem acesso ao CRM: ${user.role}`);
    }

    const code = await store.createCode({
      clientId: client.client_id,
      userId: user.id,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      scopes: request.scopes,
      resource: request.resource,
    });

    logSecurityEvent({
      event: 'MCP_LOGIN_ATTEMPT',
      userId: user.id,
      email,
      ip,
      userAgent: req.headers['user-agent'],
      outcome: 'SUCCESS',
      reason: `Conexão MCP autorizada para ${client.client_name || client.client_id}`,
    });

    const target = new URL(request.redirectUri);
    target.searchParams.set('code', code);
    if (request.state !== undefined) target.searchParams.set('state', request.state);
    res.redirect(302, target.href);
  }

  return { provider, loginHandler };
}

function splitScopes(value) {
  return String(value || '').split(' ').filter(Boolean);
}

function isUserAllowed(user) {
  if (!user) return false;
  if (user.isLocked || user.is_locked) return false;
  return MCP_ALLOWED_ROLES.has(String(user.role || '').toLowerCase());
}

module.exports = { createOAuthProvider, renderLoginPage, MCP_ALLOWED_ROLES, ACCESS_TOKEN_TTL, REFRESH_TOKEN_TTL };
