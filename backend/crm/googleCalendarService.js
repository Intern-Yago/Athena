'use strict';
/**
 * Agenda Google feita pelo servidor (CRM → Google Agenda pessoal de cada pessoa da equipe).
 *
 * - Login uma vez (OAuth "code" com acesso offline): o refresh token fica no banco, criptografado; o acesso é
 *   renovado sozinho. Não depende do navegador aberto nem expira em 1 hora.
 * - Cada pessoa escolhe "só minhas visitas" ou "toda a equipe".
 * - Ao criar/editar/cancelar/apagar uma visita o servidor atualiza o Google na hora; uma rodada a cada 10 min
 *   cobre visitas criadas por assinaturas/automação e recupera falhas.
 * - O id do evento de cada pessoa fica em crm_google_event_links e o evento leva o id da visita
 *   (extendedProperties), então nunca duplica: edita o mesmo evento e apaga quando a visita some.
 *
 * Configuração: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e, opcionalmente, GOOGLE_OAUTH_REDIRECT_URI (no Render o padrão é
 * RENDER_EXTERNAL_URL + /api/crm/google/callback, que precisa estar cadastrada no Google Cloud) e CRM_APP_URL.
 */
const crypto = require('crypto');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CAL_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const SCOPES = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email';
const TZ = 'America/Sao_Paulo';
const DEFAULT_CLIENT_ID = '140959731847-hhe81mqovj34413roo2nbqt394aku5g9.apps.googleusercontent.com';

const pool = () => require('./db').crmPool;

function config() {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID || DEFAULT_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    // Endereço de volta do login: explícito ou o próprio serviço no Render (RENDER_EXTERNAL_URL é preenchida pelo Render)
    redirectUri: process.env.GOOGLE_OAUTH_REDIRECT_URI
      || (process.env.RENDER_EXTERNAL_URL ? `${process.env.RENDER_EXTERNAL_URL.replace(/\/$/, '')}/api/crm/google/callback` : ''),
    appUrl: (process.env.CRM_APP_URL || 'https://interno.athenaconsultoria.com.br').replace(/\/$/, ''),
  };
}
const isConfigured = () => Boolean(config().clientSecret && config().redirectUri);

// ---------------------------------------------------------------- segredos
function key() {
  const base = process.env.GOOGLE_TOKEN_KEY || process.env.JWT_SECRET || '';
  if (!base) throw new Error('Defina GOOGLE_TOKEN_KEY ou JWT_SECRET para guardar o acesso ao Google.');
  return crypto.createHash('sha256').update(`google-calendar:${base}`).digest();
}
function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
}
function decrypt(blob) {
  const [iv, tag, enc] = String(blob).split('.').map((s) => Buffer.from(s, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
function signState(userId) {
  const payload = Buffer.from(JSON.stringify({ u: String(userId), t: Date.now(), n: crypto.randomBytes(6).toString('hex') })).toString('base64url');
  const sig = crypto.createHmac('sha256', key()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function verifyState(state) {
  const [payload, sig] = String(state || '').split('.');
  if (!payload || !sig) return null;
  const good = crypto.createHmac('sha256', key()).update(payload).digest('base64url');
  if (good.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(sig))) return null;
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (Date.now() - data.t > 15 * 60 * 1000) return null;
  return data.u;
}

// ---------------------------------------------------------------- banco
let schemaReady = null;
function ensureSchema() {
  if (!schemaReady) {
    schemaReady = pool().query(`
      CREATE TABLE IF NOT EXISTS crm_google_accounts (
        user_id VARCHAR(120) PRIMARY KEY,
        user_name VARCHAR(150),
        user_email VARCHAR(180),
        google_email VARCHAR(180),
        refresh_token_enc TEXT NOT NULL,
        sync_scope VARCHAR(10) NOT NULL DEFAULT 'mine' CHECK (sync_scope IN ('mine','all')),
        active BOOLEAN NOT NULL DEFAULT true,
        connected_at TIMESTAMPTZ DEFAULT now(),
        last_sync_at TIMESTAMPTZ,
        last_sync_count INTEGER,
        last_error TEXT
      );
      CREATE TABLE IF NOT EXISTS crm_google_event_links (
        appointment_id VARCHAR(64) NOT NULL,
        user_id VARCHAR(120) NOT NULL,
        google_event_id VARCHAR(200) NOT NULL,
        synced_at TIMESTAMPTZ DEFAULT now(),
        PRIMARY KEY (appointment_id, user_id)
      );
      ALTER TABLE crm_appointments ADD COLUMN IF NOT EXISTS created_by VARCHAR(120);
    `).catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

// ---------------------------------------------------------------- OAuth
function buildAuthUrl(user) {
  const c = config();
  if (!isConfigured()) throw Object.assign(new Error('Agenda Google ainda não configurada no servidor (GOOGLE_CLIENT_SECRET e GOOGLE_OAUTH_REDIRECT_URI).'), { status: 400 });
  const q = new URLSearchParams({
    client_id: c.clientId, redirect_uri: c.redirectUri, response_type: 'code', scope: SCOPES,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: signState(user.id),
  });
  if (user.email) q.set('login_hint', user.email);
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function tokenRequest(params) {
  const c = config();
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...params }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error_description || json.error || `Google respondeu ${res.status}`), { code: json.error });
  return json;
}

async function handleCallback({ code, state }) {
  await ensureSchema();
  const userId = verifyState(state);
  if (!userId) throw new Error('Link de conexão expirado ou inválido. Tente conectar de novo.');
  const tok = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: config().redirectUri });
  if (!tok.refresh_token) throw new Error('O Google não liberou acesso offline. Remova o acesso do app na conta Google e conecte de novo.');
  const info = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: `Bearer ${tok.access_token}` } })
    .then((r) => r.json()).catch(() => ({}));
  const { rows: [u] } = await pool().query('SELECT id, name, email FROM users WHERE id::text = $1', [userId]).catch(() => ({ rows: [] }));
  await pool().query(`
    INSERT INTO crm_google_accounts (user_id, user_name, user_email, google_email, refresh_token_enc, active, connected_at, last_error)
    VALUES ($1,$2,$3,$4,$5,true,now(),NULL)
    ON CONFLICT (user_id) DO UPDATE SET user_name = EXCLUDED.user_name, user_email = EXCLUDED.user_email,
      google_email = EXCLUDED.google_email, refresh_token_enc = EXCLUDED.refresh_token_enc, active = true,
      connected_at = now(), last_error = NULL`,
  [userId, u?.name || null, u?.email || null, info.email || null, encrypt(tok.refresh_token)]);
  accessCache.set(userId, { token: tok.access_token, exp: Date.now() + (Number(tok.expires_in || 3600) - 120) * 1000 });
  syncAccountInBackground(userId);
  return { userId, googleEmail: info.email || null };
}

const accessCache = new Map();
async function accessToken(acc) {
  const hit = accessCache.get(acc.user_id);
  if (hit && hit.exp > Date.now()) return hit.token;
  try {
    const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(acc.refresh_token_enc) });
    accessCache.set(acc.user_id, { token: tok.access_token, exp: Date.now() + (Number(tok.expires_in || 3600) - 120) * 1000 });
    return tok.access_token;
  } catch (err) {
    if (err.code === 'invalid_grant') {
      await pool().query("UPDATE crm_google_accounts SET active = false, last_error = 'Acesso ao Google revogado ou expirado: conecte de novo.' WHERE user_id = $1", [acc.user_id]);
    }
    throw err;
  }
}

async function gcal(acc, method, url, body) {
  const token = await accessToken(acc);
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) accessCache.delete(acc.user_id);
  const json = res.status === 204 ? {} : await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, json };
}

// ---------------------------------------------------------------- regras
function belongsTo(apt, acc) {
  if (acc.sync_scope === 'all') return true;
  const uid = String(acc.user_id);
  const name = String(acc.user_name || '').trim().toLowerCase();
  const techName = String(apt.technician_name || '').trim().toLowerCase();
  if (apt.technician_id) return String(apt.technician_id) === uid;
  if (techName && name) return techName === name || techName.includes(name) || name.includes(techName);
  if (apt.created_by) return String(apt.created_by) === uid || (acc.user_email && String(apt.created_by).toLowerCase() === String(acc.user_email).toLowerCase());
  return false; // visita sem dono definido só vai para quem escolheu "toda a equipe"
}

function eventBody(apt) {
  const cliente = apt.customer_fantasy || apt.customer_name || '';
  const start = new Date(apt.start_time);
  const end = apt.end_time ? new Date(apt.end_time) : new Date(start.getTime() + 3600000);
  return {
    summary: apt.title || 'Visita Athena',
    description: [apt.description, cliente && `Cliente: ${cliente}`, `Agenda Athena CRM · ${config().appUrl}/agenda`].filter(Boolean).join('\n'),
    location: apt.location || undefined,
    start: { dateTime: start.toISOString(), timeZone: TZ },
    end: { dateTime: end.toISOString(), timeZone: TZ },
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 60 }] },
    extendedProperties: { private: { athenaAppointmentId: String(apt.id) } },
  };
}

async function findLinked(acc, aptId) {
  const { rows: [l] } = await pool().query('SELECT google_event_id FROM crm_google_event_links WHERE appointment_id = $1 AND user_id = $2', [aptId, acc.user_id]);
  if (l) return l.google_event_id;
  // vínculo perdido (ex.: evento criado antes): procura pelo id da visita gravado no próprio evento
  const r = await gcal(acc, 'GET', `${CAL_URL}?privateExtendedProperty=${encodeURIComponent(`athenaAppointmentId=${aptId}`)}&showDeleted=false&maxResults=1`);
  return r.ok && r.json.items && r.json.items[0] ? r.json.items[0].id : null;
}

async function upsertEvent(acc, apt) {
  const existing = await findLinked(acc, apt.id);
  let r;
  if (existing) {
    r = await gcal(acc, 'PATCH', `${CAL_URL}/${encodeURIComponent(existing)}`, eventBody(apt));
    if (r.status === 404 || r.status === 410) r = null; // apagado no Google: recria
  }
  if (!r) r = await gcal(acc, 'POST', CAL_URL, eventBody(apt));
  if (!r.ok) throw new Error(r.json?.error?.message || `Google respondeu ${r.status}`);
  await pool().query(`
    INSERT INTO crm_google_event_links (appointment_id, user_id, google_event_id, synced_at) VALUES ($1,$2,$3,now())
    ON CONFLICT (appointment_id, user_id) DO UPDATE SET google_event_id = EXCLUDED.google_event_id, synced_at = now()`,
  [apt.id, acc.user_id, r.json.id]);
  return 'upsert';
}

async function removeEvent(acc, aptId) {
  const { rows: [l] } = await pool().query('SELECT google_event_id FROM crm_google_event_links WHERE appointment_id = $1 AND user_id = $2', [aptId, acc.user_id]);
  if (!l) return null;
  const r = await gcal(acc, 'DELETE', `${CAL_URL}/${encodeURIComponent(l.google_event_id)}`);
  if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(r.json?.error?.message || `Google respondeu ${r.status}`);
  await pool().query('DELETE FROM crm_google_event_links WHERE appointment_id = $1 AND user_id = $2', [aptId, acc.user_id]);
  return 'remove';
}

async function loadAppointment(id) {
  const { rows: [a] } = await pool().query(`
    SELECT a.*, c.name AS customer_name, c.fantasy_name AS customer_fantasy
      FROM crm_appointments a LEFT JOIN crm_customers c ON c.id = a.customer_id WHERE a.id = $1`, [id]);
  return a || null;
}

async function applyToAccount(acc, aptId, apt) {
  if (!apt || apt.status === 'cancelado' || !belongsTo(apt, acc)) return removeEvent(acc, aptId);
  return upsertEvent(acc, apt);
}

async function activeAccounts(userId) {
  const { rows } = await pool().query(
    `SELECT * FROM crm_google_accounts WHERE active ${userId ? 'AND user_id = $1' : ''}`, userId ? [String(userId)] : []);
  return rows;
}

/** Uma visita mudou (criada, editada, cancelada ou apagada): reflete no Google de quem estiver conectado. */
async function syncAppointment(aptId) {
  if (!isConfigured() || !pool()) return { skipped: true };
  await ensureSchema();
  const apt = await loadAppointment(aptId);
  const out = { upsert: 0, remove: 0, errors: 0 };
  for (const acc of await activeAccounts()) {
    try {
      const r = await applyToAccount(acc, aptId, apt);
      if (r) out[r] += 1;
    } catch (err) {
      out.errors += 1;
      await pool().query('UPDATE crm_google_accounts SET last_error = $2 WHERE user_id = $1', [acc.user_id, String(err.message).slice(0, 300)]);
    }
  }
  return out;
}

/** Rodada completa de uma conta: visitas de ontem a +90 dias e limpeza de eventos de visitas que sumiram. */
async function syncAccount(acc) {
  const { rows: apts } = await pool().query(`
    SELECT a.*, c.name AS customer_name, c.fantasy_name AS customer_fantasy
      FROM crm_appointments a LEFT JOIN crm_customers c ON c.id = a.customer_id
     WHERE a.end_time >= now() - interval '1 day' AND a.start_time <= now() + interval '90 days'`);
  const seen = new Set();
  let n = 0;
  let lastErr = null;
  for (const apt of apts) {
    seen.add(apt.id);
    try { if (await applyToAccount(acc, apt.id, apt)) n += 1; } catch (err) { lastErr = err.message; }
  }
  const { rows: links } = await pool().query(`
    SELECT l.appointment_id FROM crm_google_event_links l LEFT JOIN crm_appointments a ON a.id = l.appointment_id
     WHERE l.user_id = $1 AND a.id IS NULL`, [acc.user_id]);
  for (const l of links) {
    if (seen.has(l.appointment_id)) continue;
    try { if (await removeEvent(acc, l.appointment_id)) n += 1; } catch (err) { lastErr = err.message; }
  }
  await pool().query('UPDATE crm_google_accounts SET last_sync_at = now(), last_sync_count = $2, last_error = $3 WHERE user_id = $1',
    [acc.user_id, n, lastErr ? String(lastErr).slice(0, 300) : null]);
  return { synced: n, error: lastErr };
}

async function syncUser(userId) {
  await ensureSchema();
  const [acc] = await activeAccounts(userId);
  if (!acc) throw Object.assign(new Error('Conta Google não conectada.'), { status: 400 });
  return syncAccount(acc);
}

async function syncAll() {
  if (!isConfigured() || !pool()) return { skipped: true };
  await ensureSchema();
  const out = [];
  for (const acc of await activeAccounts()) {
    try { out.push({ user: acc.user_id, ...(await syncAccount(acc)) }); } catch (err) { out.push({ user: acc.user_id, error: err.message }); }
  }
  return { accounts: out.length, results: out };
}

function syncAccountInBackground(userId) {
  syncUser(userId).catch((e) => console.warn('[Google Agenda] sincronização inicial:', e.message));
}
function scheduleAppointmentSync(aptId) {
  if (!aptId || !isConfigured()) return;
  setTimeout(() => syncAppointment(aptId).catch((e) => console.warn('[Google Agenda] visita', aptId, e.message)), 0);
}

async function status(userId) {
  if (!pool()) return { configured: false, connected: false };
  await ensureSchema();
  const { rows: [a] } = await pool().query(
    'SELECT google_email, sync_scope, active, connected_at, last_sync_at, last_sync_count, last_error FROM crm_google_accounts WHERE user_id = $1', [String(userId)]);
  return {
    configured: isConfigured(),
    connected: Boolean(a && a.active),
    needs_reconnect: Boolean(a && !a.active),
    google_email: a?.google_email || null,
    scope: a?.sync_scope || 'mine',
    connected_at: a?.connected_at || null,
    last_sync_at: a?.last_sync_at || null,
    last_sync_count: a?.last_sync_count ?? null,
    last_error: a?.last_error || null,
  };
}

async function setScope(userId, scope) {
  if (!['mine', 'all'].includes(scope)) throw Object.assign(new Error('Escolha "mine" ou "all".'), { status: 400 });
  await ensureSchema();
  const r = await pool().query('UPDATE crm_google_accounts SET sync_scope = $2 WHERE user_id = $1 RETURNING user_id', [String(userId), scope]);
  if (!r.rows.length) throw Object.assign(new Error('Conta Google não conectada.'), { status: 400 });
  syncAccountInBackground(userId); // aplica a escolha: inclui as da equipe ou tira as que não são suas
  return status(userId);
}

async function disconnect(userId) {
  await ensureSchema();
  const { rows: [a] } = await pool().query('SELECT refresh_token_enc FROM crm_google_accounts WHERE user_id = $1', [String(userId)]);
  if (a) {
    try { await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(decrypt(a.refresh_token_enc))}`, { method: 'POST' }); } catch (_) { /* segue */ }
  }
  await pool().query('DELETE FROM crm_google_accounts WHERE user_id = $1', [String(userId)]);
  await pool().query('DELETE FROM crm_google_event_links WHERE user_id = $1', [String(userId)]);
  accessCache.delete(String(userId));
  return { disconnected: true };
}

let schedulerStarted = false;
function startGoogleSyncScheduler() {
  if (schedulerStarted || !isConfigured()) return;
  schedulerStarted = true;
  const timer = setInterval(() => syncAll().catch((e) => console.warn('[Google Agenda] rodada:', e.message)), 10 * 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
}

module.exports = {
  isConfigured, buildAuthUrl, handleCallback, status, setScope, disconnect, syncUser, syncAll, syncAppointment,
  scheduleAppointmentSync, startGoogleSyncScheduler, belongsTo, eventBody, encrypt, decrypt, signState, verifyState,
};
