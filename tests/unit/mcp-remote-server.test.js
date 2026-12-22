/**
 * MCP remoto (backend/mcp): fluxo OAuth completo + ferramentas, contra uma API do CRM falsa.
 * Não usa banco: o store OAuth cai na memória quando pool = null.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/server.js', import.meta.url));
const express = require('express');
const { mountMcp } = require('./mcp');
const { normalizeCrmPath } = require('./mcp/tools');

const USERS = [
  { id: 'u_admin', name: 'Admin Teste', email: 'admin@teste.local', passwordHash: 'senha-admin', role: 'admin', isLocked: false },
  { id: 'u_vend', name: 'Vendedor Teste', email: 'vendedor@teste.local', passwordHash: 'senha-vend', role: 'vendedor', isLocked: false },
  { id: 'u_cli', name: 'Cliente Loja', email: 'cliente@teste.local', passwordHash: 'senha-cli', role: 'cliente', isLocked: false },
];

// "JWT" de teste: só base64 do payload, conferido pela API falsa
const fakeGenerateToken = (payload) => ({ token: Buffer.from(JSON.stringify(payload)).toString('base64url') });
const readFakeToken = (req) => {
  const raw = String(req.headers.authorization || '').replace(/^Bearer /, '');
  try { return JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')); } catch (_) { return null; }
};

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // ---- API falsa (imita as rotas reais usadas pelas ferramentas) ----
  app.get('/api/products', (req, res) => {
    assert.equal(req.headers.authorization, undefined, 'catálogo público vai sem token');
    res.json({
      data: [
        { id: 'p1', name: 'Scanner EAATA 90', slug: 'scanner-eaata-90', precoVenda: 3500, isPriceVisible: true, brandName: 'EAATA', inStock: true },
        { id: 'p2', name: 'Elevador Mahovi 4T', slug: 'elevador-mahovi-4t', precoVenda: 9999, isPriceVisible: false, brandName: 'Mahovi', stock: 0 },
      ],
      pagination: { total: 2, page: 1, limit: 20, totalPages: 1 },
    });
  });
  app.use('/api/crm', (req, res, next) => {
    const user = readFakeToken(req);
    if (!user) return res.status(401).json({ success: false, error: 'sem token' });
    req.crmUser = user;
    next();
  });
  app.get('/api/crm/customers', (req, res) => res.json({ success: true, data: [{ id: 'c1', name: 'Oficina X' }], total: 1, search: req.query.search }));
  app.post('/api/crm/leads', (req, res) => res.status(201).json({ success: true, data: { id: 'lead_1', ...req.body, criado_por: req.crmUser.email } }));
  app.get('/api/crm/whatsapp-reader/messages', (req, res) => {
    if (req.crmUser.role !== 'admin') return res.status(403).json({ success: false, error: 'Só o admin lê as conversas do WhatsApp.' });
    res.json({ success: true, data: [
      { type: 'incoming', created_at: 1766400000, text: 'Oi, tem o scanner?', message_type: 'text', author: { name: 'João' } },
      { type: 'outgoing', created_at: 1766400060, text: 'Temos sim!', message_type: 'text', author: { name: 'Athena' } },
    ] });
  });
  app.get('/api/crm/team', (req, res) => res.json({ success: true, data: [{ id: 'u_vend' }], via: req.crmUser.viaMcp === true }));
  return app;
}

async function startServer() {
  delete process.env.MCP_PUBLIC_URL;
  const app = buildApp();
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  mountMcp(app, {
    pool: null,
    publicUrl: base,
    internalBaseUrl: base,
    generateToken: fakeGenerateToken,
    checkPassword: async (input, stored) => input === stored,
    signingSecret: 'segredo-de-teste',
    userQueries: {
      findUserByEmail: async (email) => USERS.find((u) => u.email === email) || null,
      findUserById: async (id) => USERS.find((u) => u.id === id) || null,
    },
  });
  return { server, base };
}

const pkce = () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
};

async function connect(base, email, password) {
  const redirectUri = 'http://localhost:9999/callback';
  const reg = await fetch(`${base}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ redirect_uris: [redirectUri], client_name: 'Cliente de Teste', token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
  });
  assert.equal(reg.status, 201);
  const client = await reg.json();

  const { verifier, challenge } = pkce();
  const auth = new URL(`${base}/authorize`);
  Object.entries({ response_type: 'code', client_id: client.client_id, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: 'S256', state: 'estado-123' })
    .forEach(([k, v]) => auth.searchParams.set(k, v));
  const page = await fetch(auth, { redirect: 'manual' });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Cliente de Teste/);
  const request = html.match(/name="request" value="([^"]+)"/)[1];

  const login = await fetch(`${base}/mcp/oauth/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ request, email, password }),
  });
  return { client, verifier, redirectUri, login };
}

async function exchange(base, { client, verifier, redirectUri, code }) {
  return fetch(`${base}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri, client_id: client.client_id }),
  });
}

let rpcId = 0;
async function rpc(base, token, method, params = {}) {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'MCP-Protocol-Version': '2025-06-18',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  return { status: res.status, body: res.status === 200 ? await res.json() : await res.text(), headers: res.headers };
}
const callTool = async (base, token, name, args = {}) => (await rpc(base, token, 'tools/call', { name, arguments: args })).body.result;
const toolJson = (result) => JSON.parse(result.content[0].text);

test('MCP remoto: OAuth completo, ferramentas e permissões', async (t) => {
  const { server, base } = await startServer();
  t.after(() => server.close());

  await t.test('publica metadata OAuth e exige token no /mcp', async () => {
    const meta = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json();
    assert.equal(meta.resource, `${base}/mcp`);
    assert.ok(meta.authorization_servers.length > 0);
    const as = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json();
    assert.equal(as.registration_endpoint, `${base}/register`);

    const res = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 401);
    assert.match(res.headers.get('www-authenticate') || '', /resource_metadata=/);
  });

  await t.test('recusa senha errada e cargo sem acesso ao CRM', async () => {
    const wrong = await connect(base, 'admin@teste.local', 'errada');
    assert.equal(wrong.login.status, 401);
    assert.match(await wrong.login.text(), /E-mail ou senha incorretos/);

    const cliente = await connect(base, 'cliente@teste.local', 'senha-cli');
    assert.equal(cliente.login.status, 401);
    assert.match(await cliente.login.text(), /não tem acesso ao CRM/);
  });

  // ---- admin conecta ----
  const admin = await connect(base, 'admin@teste.local', 'senha-admin');
  assert.equal(admin.login.status, 302);
  const location = new URL(admin.login.headers.get('location'));
  assert.equal(location.origin + location.pathname, admin.redirectUri);
  assert.equal(location.searchParams.get('state'), 'estado-123');
  const code = location.searchParams.get('code');

  const tokenRes = await exchange(base, { ...admin, code });
  assert.equal(tokenRes.status, 200);
  const tokens = await tokenRes.json();
  assert.ok(tokens.access_token && tokens.refresh_token);

  await t.test('código de autorização só vale uma vez', async () => {
    const again = await exchange(base, { ...admin, code });
    assert.equal(again.status, 400);
  });

  await t.test('initialize e lista de ferramentas', async () => {
    const init = await rpc(base, tokens.access_token, 'initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '1.0.0' },
    });
    assert.equal(init.status, 200);
    assert.equal(init.body.result.serverInfo.name, 'athena');

    const list = await rpc(base, tokens.access_token, 'tools/list');
    const names = list.body.result.tools.map((tool) => tool.name);
    for (const expected of ['site_buscar_produtos', 'crm_buscar_clientes', 'crm_criar_lead', 'crm_api', 'whatsapp_ler_conversa', 'whatsapp_listar_conversas']) {
      assert.ok(names.includes(expected), `falta ${expected}`);
    }
    assert.ok(!names.some((n) => /produto/.test(n) && /(criar|apagar|publicar|editar)/.test(n)), 'nenhuma ferramenta mexe em produto');
  });

  await t.test('site: produto com preço oculto não mostra preço', async () => {
    const data = toolJson(await callTool(base, tokens.access_token, 'site_buscar_produtos', { busca: 'scanner' }));
    const [eaata, mahovi] = data.produtos;
    assert.equal(eaata.preco, 3500);
    assert.equal(eaata.link, 'https://www.athenaconsultoria.com.br/produto/scanner-eaata-90');
    assert.equal(mahovi.preco, null);
    assert.match(mahovi.preco_observacao, /consulta/);
  });

  await t.test('CRM roda como a pessoa conectada', async () => {
    const lead = toolJson(await callTool(base, tokens.access_token, 'crm_criar_lead', { funil_id: 'f1', nome: 'Oficina Nova', telefone: '61999990000' }));
    assert.equal(lead.criado.criado_por, 'admin@teste.local');
    assert.equal(lead.criado.source, 'mcp');
    assert.equal(lead.criado.funnelId, 'f1');

    const busca = toolJson(await callTool(base, tokens.access_token, 'crm_buscar_clientes', { busca: 'Oficina' }));
    assert.equal(busca.search, 'Oficina');
  });

  await t.test('crm_api chama qualquer rota do CRM e barra caminho fora dele', async () => {
    const team = toolJson(await callTool(base, tokens.access_token, 'crm_api', { metodo: 'GET', caminho: '/team' }));
    assert.equal(team.via, true);
    const bad = await callTool(base, tokens.access_token, 'crm_api', { metodo: 'GET', caminho: '/../../api/products' });
    assert.equal(bad.isError, true);
    assert.equal(normalizeCrmPath('api/crm/customers/1'), '/customers/1');
    assert.throws(() => normalizeCrmPath('https://evil.example/x'));
  });

  await t.test('admin lê conversa do WhatsApp', async () => {
    const conv = toolJson(await callTool(base, tokens.access_token, 'whatsapp_ler_conversa', { telefone: '61999990000' }));
    assert.equal(conv.total, 2);
    assert.equal(conv.mensagens[0].de, 'João');
    assert.equal(conv.mensagens[1].de, 'Athena');
  });

  await t.test('vendedor não lê WhatsApp (recusa vem do CRM)', async () => {
    const vend = await connect(base, 'vendedor@teste.local', 'senha-vend');
    const vcode = new URL(vend.login.headers.get('location')).searchParams.get('code');
    const vtokens = await (await exchange(base, { ...vend, code: vcode })).json();
    const res = await callTool(base, vtokens.access_token, 'whatsapp_ler_conversa', { telefone: '61999990000' });
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /Só o admin/);
  });

  await t.test('refresh token gira e não pode ser reutilizado', async () => {
    const body = (rt) => new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt, client_id: admin.client.client_id });
    const first = await fetch(`${base}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body(tokens.refresh_token) });
    assert.equal(first.status, 200);
    const rotated = await first.json();
    assert.notEqual(rotated.refresh_token, tokens.refresh_token);
    const reuse = await fetch(`${base}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body(tokens.refresh_token) });
    assert.equal(reuse.status, 400);
  });

  await t.test('token revogado deixa de funcionar', async () => {
    const rev = await fetch(`${base}/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: tokens.access_token, client_id: admin.client.client_id }),
    });
    assert.equal(rev.status, 200);
    const after = await rpc(base, tokens.access_token, 'tools/list');
    assert.equal(after.status, 401);
  });
});
