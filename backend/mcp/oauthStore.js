/**
 * oauthStore.js
 *
 * Guarda os clientes OAuth (Claude, ChatGPT, etc.), os códigos de autorização e os tokens do MCP.
 * Tokens e códigos nunca ficam em texto puro: só o hash SHA-256 vai para o banco.
 * Sem banco (ambiente local/testes), usa memória do processo.
 */

const crypto = require('crypto');

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS mcp_oauth_clients (
  client_id TEXT PRIMARY KEY,
  info JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS mcp_oauth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '',
  resource TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS mcp_oauth_tokens (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '',
  resource TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mcp_oauth_tokens_user_idx ON mcp_oauth_tokens (user_id);
`;

function createOAuthStore(pool) {
  const mem = { clients: new Map(), codes: new Map(), tokens: new Map() };
  let ready = null;

  async function ensureSchema() {
    if (!pool) return;
    if (!ready) {
      ready = pool.query(SCHEMA_SQL).catch((err) => {
        ready = null;
        throw err;
      });
    }
    await ready;
  }

  async function getClient(clientId) {
    if (!pool) return mem.clients.get(clientId);
    await ensureSchema();
    const { rows } = await pool.query('SELECT info FROM mcp_oauth_clients WHERE client_id = $1', [clientId]);
    return rows[0]?.info;
  }

  async function saveClient(info) {
    if (!pool) {
      mem.clients.set(info.client_id, info);
      return info;
    }
    await ensureSchema();
    await pool.query(
      'INSERT INTO mcp_oauth_clients (client_id, info) VALUES ($1, $2) ON CONFLICT (client_id) DO UPDATE SET info = EXCLUDED.info',
      [info.client_id, JSON.stringify(info)]
    );
    return info;
  }

  async function createCode({ clientId, userId, redirectUri, codeChallenge, scopes, resource, ttlSeconds = 300 }) {
    const code = randomToken();
    const row = {
      code_hash: sha256(code),
      client_id: clientId,
      user_id: String(userId),
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      scopes: (scopes || []).join(' '),
      resource: resource || null,
      expires_at: new Date(Date.now() + ttlSeconds * 1000),
      used: false,
    };
    if (!pool) {
      mem.codes.set(row.code_hash, row);
    } else {
      await ensureSchema();
      await pool.query(
        `INSERT INTO mcp_oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, scopes, resource, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [row.code_hash, row.client_id, row.user_id, row.redirect_uri, row.code_challenge, row.scopes, row.resource, row.expires_at]
      );
    }
    return code;
  }

  /** Lê um código válido (não usado, não vencido) sem consumi-lo. */
  async function peekCode(code) {
    const hash = sha256(code);
    let row;
    if (!pool) {
      row = mem.codes.get(hash);
    } else {
      await ensureSchema();
      ({ rows: [row] } = await pool.query('SELECT * FROM mcp_oauth_codes WHERE code_hash = $1', [hash]));
    }
    if (!row || row.used || new Date(row.expires_at) < new Date()) return null;
    return row;
  }

  /** Consome o código de forma atômica: o segundo uso do mesmo código falha. */
  async function consumeCode(code) {
    const hash = sha256(code);
    if (!pool) {
      const row = mem.codes.get(hash);
      if (!row || row.used || new Date(row.expires_at) < new Date()) return null;
      row.used = true;
      return row;
    }
    await ensureSchema();
    const { rows } = await pool.query(
      'UPDATE mcp_oauth_codes SET used = true WHERE code_hash = $1 AND used = false AND expires_at > NOW() RETURNING *',
      [hash]
    );
    return rows[0] || null;
  }

  async function issueToken({ kind, clientId, userId, scopes, resource, ttlSeconds }) {
    const token = randomToken();
    const row = {
      token_hash: sha256(token),
      kind,
      client_id: clientId,
      user_id: String(userId),
      scopes: (scopes || []).join(' '),
      resource: resource || null,
      expires_at: new Date(Date.now() + ttlSeconds * 1000),
      revoked: false,
    };
    if (!pool) {
      mem.tokens.set(row.token_hash, row);
    } else {
      await ensureSchema();
      await pool.query(
        `INSERT INTO mcp_oauth_tokens (token_hash, kind, client_id, user_id, scopes, resource, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [row.token_hash, row.kind, row.client_id, row.user_id, row.scopes, row.resource, row.expires_at]
      );
    }
    return { token, expiresAt: row.expires_at };
  }

  async function findToken(token, kind) {
    const hash = sha256(token);
    let row;
    if (!pool) {
      row = mem.tokens.get(hash);
    } else {
      await ensureSchema();
      ({ rows: [row] } = await pool.query('SELECT * FROM mcp_oauth_tokens WHERE token_hash = $1', [hash]));
    }
    if (!row || row.revoked || row.kind !== kind || new Date(row.expires_at) < new Date()) return null;
    return row;
  }

  /** Marca o refresh token como revogado de forma atômica (rotação: cada refresh token vale uma vez). */
  async function consumeRefreshToken(token) {
    const hash = sha256(token);
    if (!pool) {
      const row = mem.tokens.get(hash);
      if (!row || row.revoked || row.kind !== 'refresh' || new Date(row.expires_at) < new Date()) return null;
      row.revoked = true;
      return row;
    }
    await ensureSchema();
    const { rows } = await pool.query(
      `UPDATE mcp_oauth_tokens SET revoked = true
       WHERE token_hash = $1 AND kind = 'refresh' AND revoked = false AND expires_at > NOW() RETURNING *`,
      [hash]
    );
    return rows[0] || null;
  }

  async function revokeToken(token, clientId) {
    const hash = sha256(token);
    if (!pool) {
      const row = mem.tokens.get(hash);
      if (row && row.client_id === clientId) row.revoked = true;
      return;
    }
    await ensureSchema();
    await pool.query('UPDATE mcp_oauth_tokens SET revoked = true WHERE token_hash = $1 AND client_id = $2', [hash, clientId]);
  }

  return {
    ensureSchema,
    getClient,
    saveClient,
    createCode,
    peekCode,
    consumeCode,
    issueToken,
    findToken,
    consumeRefreshToken,
    revokeToken,
  };
}

module.exports = { createOAuthStore, sha256, randomToken };
