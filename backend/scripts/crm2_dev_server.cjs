#!/usr/bin/env node
'use strict';
/**
 * Servidor LOCAL do CRM 2.0 (nunca usar em produção).
 *   node scripts/crm2_dev_server.cjs            → http://localhost:3001/api/crm  (CRM em http://localhost:3002)
 *   node scripts/crm2_dev_server.cjs --reset    → apaga o banco local e reimporta o lote
 *
 * - Não lê o backend/.env: nenhuma credencial de produção é carregada.
 * - Banco: PGlite (Postgres em WASM) em backend/.crm2-local/db, com initCrmSchema + migrações do CRM 2.0.
 * - Importa ../crm-import/lote.json (se existir) como histórico e abre a campanha Reconecta.
 * - Usuários de teste e senhas ficam em backend/.crm2-local/usuarios.json (gerados na 1ª execução).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const LOCAL = path.join(ROOT, '.crm2-local');
const DATA = path.join(LOCAL, 'db');
const USERS_FILE = path.join(LOCAL, 'usuarios.json');
const LOTE = path.join(ROOT, '..', 'crm-import', 'lote.json');
const PORT = Number(process.env.PORT || 3001);

if (process.argv.includes('--reset')) fs.rmSync(LOCAL, { recursive: true, force: true });
fs.mkdirSync(LOCAL, { recursive: true });

// Segredos e usuários locais (persistidos só nesta pasta, ignorada pelo git).
let local = fs.existsSync(USERS_FILE) ? JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')) : null;
if (!local) {
  const pw = () => crypto.randomBytes(6).toString('base64url');
  local = {
    jwt_secret: crypto.randomBytes(32).toString('hex'),
    job_token: crypto.randomBytes(16).toString('hex'),
    users: [
      { id: 'dev-admin', name: 'Gestora (local)', email: 'gestora@local.test', role: 'admin', password: pw() },
      { id: 'dev-nathalia', name: 'Nathalia (local)', email: 'nathalia@local.test', role: 'administrativo', password: pw() },
      { id: 'dev-comercial', name: 'Comercial (local)', email: 'comercial@local.test', role: 'comercial', password: pw() },
    ],
  };
  fs.writeFileSync(USERS_FILE, JSON.stringify(local, null, 2), { mode: 0o600 });
}

// Ambiente isolado: nada de .env, só o banco local.
for (const k of ['CRM_DATABASE_URL', 'SUPABASE_DB_URL', 'OMIE_APP_KEY', 'OMIE_APP_SECRET']) delete process.env[k];
// CRM2_LOCAL_PG=postgresql://...@127.0.0.1:porta/banco → usa um Postgres local de verdade (ex.: cópia de ensaio
// da produção num container) em vez do PGlite. Só aceita localhost: nunca aponta para a produção.
const LOCAL_PG = process.env.CRM2_LOCAL_PG || '';
if (LOCAL_PG && !/@(localhost|127\.0\.0\.1)(:|\/)/.test(LOCAL_PG)) {
  console.error('CRM2_LOCAL_PG precisa apontar para localhost/127.0.0.1.');
  process.exit(1);
}
process.env.DATABASE_URL = LOCAL_PG || 'postgresql://localhost/pglite';
process.env.JWT_SECRET = local.jwt_secret;
process.env.CRM2_ENABLED = '1';
process.env.CRM2_JOB_TOKEN = local.job_token;
// Link do QR dos vouchers aponta para o CRM local (em produção é interno.athenaconsultoria.com.br).
process.env.CRM_APP_URL = process.env.CRM_APP_URL || 'http://localhost:3002';

let pool;
if (LOCAL_PG) {
  const { Pool } = require(require.resolve('pg', { paths: [ROOT] }));
  pool = new Pool({ connectionString: LOCAL_PG, ssl: false });
} else {
  const { createPglitePool } = require('../crm/v2/dev/pglitePool');
  pool = createPglitePool(DATA);
  const pgPath = require.resolve('pg', { paths: [ROOT] });
  require.cache[pgPath] = { id: pgPath, filename: pgPath, loaded: true, exports: { Pool: function Pool() { return pool; } } };
}

function signJwt(payload) {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const data = `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc(payload)}`;
  return `${data}.${crypto.createHmac('sha256', local.jwt_secret).update(data).digest('base64url')}`;
}

async function bootstrap() {
  const { initCrmSchema } = require('../crm/db');
  if (!(await initCrmSchema())) throw new Error('initCrmSchema falhou');
  const { migrateUp } = require('../crm/v2/migrate');
  await migrateUp(pool, { log: (m) => console.log(`[migração] ${m}`) });

  const engine = require('../crm/v2/taskEngine');
  await engine.setSetting(pool, 'assignees', { posvenda: 'dev-nathalia', comercial: 'dev-comercial' }, 'dev');
  const contacts = await engine.getSetting(pool, 'contacts', null);
  if (!contacts) await engine.setSetting(pool, 'contacts', { telefone_posvenda: '(61) 98488-4099', nome_comercial: 'Comercial Athena' }, 'dev');

  const { rows: [{ n }] } = await pool.query('SELECT COUNT(*)::int AS n FROM crm2.crm_orders');
  if (n === 0 && !LOCAL_PG && fs.existsSync(LOTE)) {
    const buf = fs.readFileSync(LOTE);
    const { importOrders } = require('../crm/v2/importService');
    const { loteToRows } = require('../crm/v2/loteAdapter');
    const r = await importOrders(pool, {
      source: 'planilha_pos_venda+omie', fileName: 'lote.json',
      fileSha256: crypto.createHash('sha256').update(buf).digest('hex'),
      createdBy: 'dev-admin', historical: true, rows: loteToRows(JSON.parse(buf.toString('utf8'))),
    });
    console.log('[lote] importado:', JSON.stringify(r.summary));
    const camp = await engine.createReconectaCampaign(pool, { name: 'Reconecta Athena (local)', minDays: 60 }, 'dev-admin');
    console.log(`[reconecta] campanha ${camp.id} com ${camp.members} clientes`);
  } else if (n === 0) {
    console.log(`[lote] ${LOTE} não encontrado — banco local vazio.`);
  }
  console.log('[job diário]', JSON.stringify(await engine.runDailyJob(pool)));
}

async function main() {
  await bootstrap();
  const express = require('express');
  const app = express();
  app.use((req, res, next) => {
    const origin = req.get('Origin') || '';
    if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CRM2-Job-Token');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use(express.json({ limit: '2mb' }));
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    const u = local.users.find((x) => x.email === String(email || '').trim().toLowerCase() && x.password === password);
    if (!u) return res.status(401).json({ success: false, error: 'Credenciais inválidas (veja backend/.crm2-local/usuarios.json).' });
    const token = signJwt({ id: u.id, name: u.name, email: u.email, role: u.role, exp: Math.floor(Date.now() / 1000) + 12 * 3600 });
    res.json({ success: true, token, user: { id: u.id, name: u.name, email: u.email, role: u.role } });
  });
  app.use('/api/crm', require('../crm/crmRoutes'));
  app.use((req, res) => res.status(404).json({ success: false, error: `Rota local inexistente: ${req.path}` }));
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`\nCRM 2.0 local em http://localhost:${PORT}/api/crm  (só 127.0.0.1)`);
    console.log(`Usuários de teste: ${USERS_FILE}\n`);
  });
  // navegadores que resolvem "localhost" para IPv6 (::1) recebiam conexão recusada; continua só local
  app.listen(PORT, '::1').on('error', () => {});
}

main().catch((e) => { console.error('Falha ao subir o CRM 2.0 local:', e); process.exit(1); });
