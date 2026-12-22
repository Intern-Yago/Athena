/**
 * Leitor de WhatsApp (somente leitura) via Baileys — conectado como "aparelho conectado" do número comercial.
 *
 * Por que existe: no plano Base do Kommo, o webhook e a leitura de mensagens pela API foram bloqueados
 * (11/12/2026). Este conector recebe as mensagens direto do WhatsApp e as guarda no banco do CRM, para a IA
 * (analisador do Kommo) voltar a ler as conversas.
 *
 * Regras de segurança:
 *  - NUNCA envia mensagem, não marca como lida e não aparece "online" (o celular segue recebendo notificações).
 *  - Ignora grupos, status e canais: só conversas individuais.
 *  - A sessão fica salva no banco (crm_wa_auth), então reinício/deploy do Render reconecta sem novo QR.
 *  - Mensagens com mais de WA_RETENTION_DAYS (padrão 180) são apagadas todo dia (LGPD).
 */
const { crmPool } = require('./db');

const RETENTION_DAYS = Number(process.env.WA_RETENTION_DAYS || 180);
const HISTORY_DAYS = 30;
const SETTINGS_KEY = 'whatsapp_reader';

let baileys = null; // módulo ESM carregado sob demanda
let sock = null;
let starting = false;
let retryTimer = null;
let retries = 0;
let cleanupTimer = null;
let schemaReady = false;

const status = {
  state: 'desligado', // desligado | conectando | aguardando_qr | conectado | erro
  qr: null, // data URL do QR para parear
  me: null,
  lastError: null,
  lastMessageAt: null,
  connectedAt: null,
  messagesStoredSinceStart: 0,
};

const log = (...a) => console.log('[WhatsApp leitor]', ...a);

// ───────────────────────── Telefone ─────────────────────────

/** Só dígitos. */
const digits = (s) => String(s || '').replace(/\D/g, '');

/**
 * Chave para casar telefones de fontes diferentes (Kommo, WhatsApp, Omie): DDD + últimos 8 dígitos.
 * Resolve "+55 61 98348-5671" × "556183485671" (WhatsApp às vezes omite o 9).
 */
function phoneKey(raw) {
  let d = digits(raw);
  if (!d) return '';
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  if (d.length < 10) return d.slice(-8);
  return d.slice(0, 2) + d.slice(-8);
}

/** Telefone real de uma conversa individual (aceita o formato novo de LID com o JID alternativo). */
function phoneFromKey(key = {}) {
  const cands = [key.remoteJid, key.remoteJidAlt, key.senderPn, key.participant, key.participantAlt];
  const pn = cands.find((j) => typeof j === 'string' && j.endsWith('@s.whatsapp.net'));
  return pn ? digits(pn.split('@')[0].split(':')[0]) : '';
}

function isPrivateChat(jid) {
  return typeof jid === 'string' && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'));
}

// ───────────────────────── Conteúdo ─────────────────────────

function unwrap(message) {
  let m = message;
  for (let i = 0; m && i < 5; i += 1) {
    const inner = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message
      || m.viewOnceMessageV2Extension?.message || m.documentWithCaptionMessage?.message || m.editedMessage?.message;
    if (!inner) break;
    m = inner;
  }
  return m;
}

/**
 * Origem de entrada que o próprio WhatsApp anexa à mensagem do cliente:
 * anúncio de clique para WhatsApp (Meta), resposta a um Status, link wa.me, UTM etc.
 */
function extractOrigin(message) {
  const m = unwrap(message);
  if (!m || typeof m !== 'object') return null;
  let ctx = null;
  for (const v of Object.values(m)) { if (v && typeof v === 'object' && v.contextInfo) { ctx = v.contextInfo; break; } }
  if (!ctx) return null;
  const ad = ctx.externalAdReply || null;
  const entry = String(ctx.entryPointConversionSource || '').toLowerCase();
  const app = String(ctx.entryPointConversionApp || ad?.sourceApp || '').toLowerCase();
  const conv = String(ctx.conversionSource || '').toLowerCase();
  const utm = ctx.utm && (ctx.utm.utmSource || ctx.utm.utmCampaign) ? { source: ctx.utm.utmSource || null, campaign: ctx.utm.utmCampaign || null } : null;
  const appLabel = app.includes('instagram') ? 'Instagram' : app.includes('facebook') ? 'Facebook' : app ? app : '';
  if (ad && (String(ad.sourceType || '').toLowerCase() === 'ad' || ad.ctwaClid || ad.showAdAttribution) || /ctwa|ad/.test(entry) || /fb_ads|ad/.test(conv)) {
    return {
      kind: 'meta_ads',
      detail: `Anúncio de clique para WhatsApp${appLabel ? ` (${appLabel})` : ''}${ad?.title ? `: ${String(ad.title).slice(0, 120)}` : ''}`,
      ad_id: ad?.sourceId || null, ad_url: ad?.sourceUrl || null, ctwa_clid: ad?.ctwaClid || null, app: app || null, utm,
    };
  }
  if (ctx.remoteJid === 'status@broadcast' || entry.includes('status') || ctx.statusSourceType != null) {
    return { kind: 'status', detail: 'Respondeu a um Status do WhatsApp', app: app || null, utm };
  }
  if (utm) return { kind: 'utm', detail: `Link com UTM (${[utm.source, utm.campaign].filter(Boolean).join(' / ')})`, utm, app: app || null };
  if (entry) return { kind: entry, detail: `Entrada pelo WhatsApp: ${entry}${appLabel ? ` (${appLabel})` : ''}`, app: app || null };
  return null;
}

/** Extrai tipo e texto de uma mensagem do WhatsApp (texto, legenda, resposta de botão/lista; mídia vira marcador). */
function extractContent(message) {
  if (!message) return { type: null, text: '' };
  let m = unwrap(message); // desembrulha temporárias, visualização única, editadas etc.
  if (m.protocolMessage?.editedMessage) m = m.protocolMessage.editedMessage;
  if (m.conversation) return { type: 'text', text: m.conversation };
  if (m.extendedTextMessage) return { type: 'text', text: m.extendedTextMessage.text || '' };
  if (m.imageMessage) return { type: 'picture', text: m.imageMessage.caption || '' };
  if (m.videoMessage) return { type: 'video', text: m.videoMessage.caption || '' };
  if (m.audioMessage) return { type: m.audioMessage.ptt ? 'voice' : 'audio', text: '' };
  if (m.documentMessage) return { type: 'file', text: m.documentMessage.caption || m.documentMessage.fileName || '' };
  if (m.stickerMessage) return { type: 'sticker', text: '' };
  if (m.locationMessage) return { type: 'location', text: m.locationMessage.address || m.locationMessage.name || '' };
  if (m.contactMessage) return { type: 'contact', text: m.contactMessage.displayName || '' };
  if (m.buttonsResponseMessage) return { type: 'text', text: m.buttonsResponseMessage.selectedDisplayText || '' };
  if (m.listResponseMessage) return { type: 'text', text: m.listResponseMessage.title || '' };
  if (m.templateButtonReplyMessage) return { type: 'text', text: m.templateButtonReplyMessage.selectedDisplayText || '' };
  if (m.interactiveResponseMessage) return { type: 'text', text: m.interactiveResponseMessage.body?.text || '' };
  if (m.templateMessage) {
    const t = m.templateMessage.hydratedTemplate || m.templateMessage.hydratedFourRowTemplate || {};
    return { type: 'text', text: t.hydratedContentText || '' };
  }
  if (m.reactionMessage || m.protocolMessage || m.senderKeyDistributionMessage || m.messageContextInfo && Object.keys(m).length === 1) {
    return { type: null, text: '' }; // reações, apagadas, controle: não guarda
  }
  return { type: 'outro', text: '' };
}

/** Converte uma mensagem do Baileys na linha que guardamos (ou null se não interessa). */
function toRow(msg) {
  const key = msg?.key || {};
  const jid = key.remoteJid;
  if (!isPrivateChat(jid) || !key.id) return null;
  const { type, text } = extractContent(msg.message);
  if (!type) return null;
  const tsSec = Number(msg.messageTimestamp?.low ?? msg.messageTimestamp ?? 0);
  if (!tsSec) return null;
  const phone = phoneFromKey(key);
  return {
    id: `${jid}:${key.id}`,
    chat_jid: jid,
    phone,
    phone_key: phoneKey(phone),
    from_me: Boolean(key.fromMe),
    push_name: key.fromMe ? null : (msg.pushName || null),
    msg_type: type,
    body: String(text || '').slice(0, 8000),
    ts: new Date(tsSec * 1000).toISOString(),
    origin: key.fromMe ? null : extractOrigin(msg.message),
  };
}

// ───────────────────────── Banco ─────────────────────────

async function ensureSchema() {
  if (schemaReady || !crmPool) return;
  await crmPool.query(`
    CREATE TABLE IF NOT EXISTS crm_wa_auth (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`);
  await crmPool.query(`
    CREATE TABLE IF NOT EXISTS crm_wa_messages (
      id TEXT PRIMARY KEY,
      chat_jid TEXT NOT NULL,
      phone TEXT,
      phone_key TEXT,
      from_me BOOLEAN NOT NULL DEFAULT FALSE,
      push_name TEXT,
      msg_type TEXT,
      body TEXT,
      ts TIMESTAMPTZ NOT NULL,
      origin JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`);
  await crmPool.query('ALTER TABLE crm_wa_messages ADD COLUMN IF NOT EXISTS origin JSONB');
  await crmPool.query('CREATE INDEX IF NOT EXISTS idx_crm_wa_messages_phone_ts ON crm_wa_messages (phone_key, ts)');
  await crmPool.query('CREATE INDEX IF NOT EXISTS idx_crm_wa_messages_chat_ts ON crm_wa_messages (chat_jid, ts)');
  schemaReady = true;
}

async function storeMessages(msgs, { maxAgeDays = null } = {}) {
  const minTs = maxAgeDays ? Date.now() - maxAgeDays * 86400000 : 0;
  const rows = msgs.map(toRow).filter((r) => r && new Date(r.ts).getTime() >= minTs);
  if (!rows.length) return 0;
  await ensureSchema();
  // Conversa em LID sem o JID alternativo nesta mensagem: herda o telefone já visto na mesma conversa.
  const missing = [...new Set(rows.filter((r) => !r.phone).map((r) => r.chat_jid))];
  if (missing.length) {
    const { rows: known } = await crmPool.query(
      `SELECT DISTINCT ON (chat_jid) chat_jid, phone, phone_key FROM crm_wa_messages
       WHERE chat_jid = ANY($1) AND phone <> '' ORDER BY chat_jid, ts DESC`, [missing]);
    const map = new Map(known.map((k) => [k.chat_jid, k]));
    for (const r of rows) if (!r.phone && map.has(r.chat_jid)) Object.assign(r, { phone: map.get(r.chat_jid).phone, phone_key: map.get(r.chat_jid).phone_key });
  }
  let stored = 0;
  for (const r of rows) {
    const res = await crmPool.query(
      `INSERT INTO crm_wa_messages (id, chat_jid, phone, phone_key, from_me, push_name, msg_type, body, ts, origin)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
       ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body, msg_type = EXCLUDED.msg_type,
         origin = COALESCE(EXCLUDED.origin, crm_wa_messages.origin),
         phone = COALESCE(NULLIF(EXCLUDED.phone, ''), crm_wa_messages.phone),
         phone_key = COALESCE(NULLIF(EXCLUDED.phone_key, ''), crm_wa_messages.phone_key)`,
      [r.id, r.chat_jid, r.phone || '', r.phone_key || '', r.from_me, r.push_name, r.msg_type, r.body, r.ts, r.origin ? JSON.stringify(r.origin) : null]);
    stored += res.rowCount || 0;
  }
  // Preenche telefone de mensagens antigas da mesma conversa que chegaram sem ele
  for (const r of rows.filter((x) => x.phone)) {
    await crmPool.query(`UPDATE crm_wa_messages SET phone = $2, phone_key = $3 WHERE chat_jid = $1 AND (phone IS NULL OR phone = '')`,
      [r.chat_jid, r.phone, r.phone_key]);
  }
  return stored;
}

/** Sessão do Baileys guardada no banco (mesma ideia do useMultiFileAuthState, mas em crm_wa_auth). */
async function usePostgresAuthState() {
  const { BufferJSON, initAuthCreds, proto } = baileys;
  const read = async (key) => {
    const { rows } = await crmPool.query('SELECT value FROM crm_wa_auth WHERE key = $1', [key]);
    return rows[0] ? JSON.parse(rows[0].value, BufferJSON.reviver) : null;
  };
  const write = (key, value) => crmPool.query(
    `INSERT INTO crm_wa_auth (key, value, updated_at) VALUES ($1,$2,NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, JSON.stringify(value, BufferJSON.replacer)]);
  const remove = (key) => crmPool.query('DELETE FROM crm_wa_auth WHERE key = $1', [key]);

  const creds = (await read('creds')) || initAuthCreds();
  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const out = {};
          await Promise.all(ids.map(async (id) => {
            let v = await read(`${type}-${id}`);
            if (type === 'app-state-sync-key' && v) v = proto.Message.AppStateSyncKeyData.fromObject(v);
            if (v !== null && v !== undefined) out[id] = v;
          }));
          return out;
        },
        set: async (data) => {
          for (const type of Object.keys(data)) {
            for (const id of Object.keys(data[type])) {
              const v = data[type][id];
              if (v) await write(`${type}-${id}`, v); else await remove(`${type}-${id}`);
            }
          }
        },
        clear: async () => { await crmPool.query("DELETE FROM crm_wa_auth WHERE key <> 'creds'"); },
      },
    },
    saveCreds: () => write('creds', creds),
  };
}

async function getSettings() {
  const { rows } = await crmPool.query('SELECT value FROM system_settings WHERE key = $1', [SETTINGS_KEY]).catch(() => ({ rows: [] }));
  const v = rows[0]?.value;
  return (typeof v === 'string' ? JSON.parse(v) : v) || {};
}

async function saveSettings(patch) {
  const cur = await getSettings();
  const next = { ...cur, ...patch, updated_at: new Date().toISOString() };
  await crmPool.query(
    `INSERT INTO system_settings (key, value) VALUES ($1, $2::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [SETTINGS_KEY, JSON.stringify(next)]);
  return next;
}

// ───────────────────────── Conexão ─────────────────────────

function scheduleRetry(ms) {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => { start().catch((e) => log('falha ao reconectar:', e.message)); }, ms);
  retryTimer.unref?.();
}

async function start() {
  if (!crmPool) throw new Error('Banco do CRM indisponível.');
  if (process.env.WA_READER_DISABLED === '1') throw new Error('Leitor de WhatsApp desligado por WA_READER_DISABLED.');
  if (sock || starting) return getStatus();
  starting = true;
  try {
    await ensureSchema();
    if (!baileys) baileys = await import('@whiskeysockets/baileys');
    const makeWASocket = baileys.makeWASocket || baileys.default;
    const { DisconnectReason, Browsers } = baileys;
    const { state, saveCreds } = await usePostgresAuthState();
    const silentLogger = require('pino')({ level: process.env.WA_READER_LOG_LEVEL || 'silent' });

    status.state = 'conectando';
    status.lastError = null;
    const s = makeWASocket({
      auth: state,
      logger: silentLogger,
      browser: Browsers.ubuntu('Athena CRM (leitura)'),
      markOnlineOnConnect: false, // não aparece online: o celular segue notificando
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => true,
      generateHighQualityLinkPreview: false,
      emitOwnEvents: false,
      fireInitQueries: true,
      getMessage: async () => undefined,
    });
    sock = s;

    s.ev.on('creds.update', () => { saveCreds().catch((e) => log('erro ao salvar sessão:', e.message)); });

    s.ev.on('connection.update', async (u) => {
      if (u.qr) {
        try {
          status.qr = await require('qrcode').toDataURL(u.qr, { margin: 1, width: 300 });
          status.state = 'aguardando_qr';
        } catch (e) { status.lastError = `QR: ${e.message}`; }
      }
      if (u.connection === 'open') {
        retries = 0;
        status.state = 'conectado';
        status.qr = null;
        status.connectedAt = new Date().toISOString();
        status.me = s.user ? { id: digits(String(s.user.id).split(':')[0].split('@')[0]), name: s.user.name || s.user.verifiedName || null } : null;
        saveSettings({ enabled: true, me: status.me, connected_at: status.connectedAt }).catch(() => {});
        log('conectado como', status.me?.id);
      }
      if (u.connection === 'close') {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        sock = null;
        status.qr = null;
        if (code === DisconnectReason.loggedOut) {
          // Desconectado pelo celular (ou sessão inválida): limpa a sessão e para.
          status.state = 'desligado';
          status.lastError = 'Sessão encerrada no celular. Gere um novo QR para conectar.';
          await crmPool.query('DELETE FROM crm_wa_auth').catch(() => {});
          await saveSettings({ enabled: false }).catch(() => {});
          log('sessão encerrada no celular');
          return;
        }
        if (status.state === 'desligado') return; // desligado por nós
        retries += 1;
        const wait = code === DisconnectReason.connectionReplaced ? 60_000 : Math.min(60_000, 2_000 * 2 ** Math.min(retries, 5));
        status.state = 'conectando';
        status.lastError = `Conexão caiu (código ${code || '?'}); tentando de novo em ${Math.round(wait / 1000)}s.`;
        log(status.lastError);
        scheduleRetry(wait);
      }
    });

    // Mensagens novas (e as que o WhatsApp reenviar ao reconectar)
    s.ev.on('messages.upsert', async ({ messages }) => {
      try {
        const n = await storeMessages(messages || []);
        if (n) { status.messagesStoredSinceStart += n; status.lastMessageAt = new Date().toISOString(); }
      } catch (e) { log('erro ao guardar mensagens:', e.message); }
    });
    // Histórico que o WhatsApp manda logo após parear: guarda só os últimos 30 dias
    s.ev.on('messaging-history.set', async ({ messages }) => {
      try {
        const n = await storeMessages(messages || [], { maxAgeDays: HISTORY_DAYS });
        if (n) log(`histórico: ${n} mensagens guardadas`);
      } catch (e) { log('erro ao guardar histórico:', e.message); }
    });

    if (!cleanupTimer) {
      cleanupTimer = setInterval(() => {
        crmPool.query(`DELETE FROM crm_wa_messages WHERE ts < NOW() - ($1 || ' days')::interval`, [String(RETENTION_DAYS)]).catch(() => {});
      }, 24 * 3600 * 1000);
      cleanupTimer.unref?.();
    }
    return getStatus();
  } catch (e) {
    sock = null;
    status.state = 'erro';
    status.lastError = e.message;
    throw e;
  } finally {
    starting = false;
  }
}

/** Desliga e apaga a sessão (o aparelho some da lista do celular). */
async function disconnect() {
  clearTimeout(retryTimer);
  status.state = 'desligado';
  status.qr = null;
  status.me = null;
  const s = sock;
  sock = null;
  if (s) {
    try { await s.logout(); } catch (_) { try { s.end(undefined); } catch (__) {} }
  }
  await crmPool.query('DELETE FROM crm_wa_auth').catch(() => {});
  await saveSettings({ enabled: false }).catch(() => {});
  return getStatus();
}

async function getStatus() {
  let stats = { total: 0, hoje: 0, conversas: 0, ultima: null };
  if (crmPool) {
    try {
      await ensureSchema();
      const { rows } = await crmPool.query(`
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE ts >= (NOW() AT TIME ZONE 'America/Sao_Paulo')::date AT TIME ZONE 'America/Sao_Paulo')::int AS hoje,
               COUNT(DISTINCT chat_jid)::int AS conversas, MAX(ts) AS ultima
        FROM crm_wa_messages`);
      stats = rows[0];
    } catch (_) {}
  }
  return { ...status, stats, retentionDays: RETENTION_DAYS };
}

/** Na subida do servidor: reconecta sozinho se já estava ligado e há sessão salva. */
async function autoStart() {
  if (!crmPool || process.env.WA_READER_DISABLED === '1') return;
  try {
    await ensureSchema();
    const cfg = await getSettings();
    const { rows } = await crmPool.query("SELECT 1 FROM crm_wa_auth WHERE key = 'creds'");
    if (cfg.enabled && rows.length) await start();
  } catch (e) { log('não reconectou na subida:', e.message); }
}

// ───────────────────────── Leitura para a IA ─────────────────────────

/**
 * Mensagens de um telefone no formato que o analisador do Kommo já entende
 * ({ type: 'incoming'|'outgoing', created_at (s), text, author, message_type }).
 */
async function getMessagesForPhone(rawPhone, { days = 60, limit = 250 } = {}) {
  const key = phoneKey(rawPhone);
  if (!crmPool || !key) return [];
  await ensureSchema();
  const { rows } = await crmPool.query(
    `SELECT * FROM (
       SELECT from_me, push_name, msg_type, body, ts, origin FROM crm_wa_messages
       WHERE phone_key = $1 AND ts >= NOW() - ($2 || ' days')::interval
       ORDER BY ts DESC LIMIT $3
     ) x ORDER BY ts ASC`, [key, String(days), limit]);
  return rows.map((r) => ({
    type: r.from_me ? 'outgoing' : 'incoming',
    created_at: Math.floor(new Date(r.ts).getTime() / 1000),
    text: r.body || '',
    message_type: r.msg_type === 'text' ? 'text' : r.msg_type,
    author: { name: r.from_me ? 'Athena' : (r.push_name || '') },
    source: 'whatsapp_leitor',
    wa_origin: r.origin || null,
  }));
}

/**
 * Conversas guardadas (uma linha por chat), mais recentes primeiro. Busca por telefone ou nome do contato.
 */
async function listConversations({ search = '', days = 30, limit = 50 } = {}) {
  if (!crmPool) return [];
  await ensureSchema();
  const safeDays = Math.min(Math.max(Number(days) || 30, 1), RETENTION_DAYS);
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const term = String(search || '').trim().slice(0, 80);
  const params = [String(safeDays), safeLimit];
  let filter = '';
  if (term) {
    const key = phoneKey(term);
    params.push(`%${term.replace(/[%_\\]/g, '\\$&')}%`);
    filter = `AND (push_name ILIKE $3 OR phone ILIKE $3${key ? ` OR phone_key = $${params.push(key)}` : ''})`;
  }
  const { rows } = await crmPool.query(
    `SELECT chat_jid, MAX(phone) AS phone,
            (ARRAY_AGG(push_name ORDER BY ts DESC) FILTER (WHERE push_name IS NOT NULL))[1] AS contact_name,
            COUNT(*)::int AS messages,
            COUNT(*) FILTER (WHERE NOT from_me)::int AS incoming,
            MAX(ts) AS last_at,
            (ARRAY_AGG(body ORDER BY ts DESC))[1] AS last_text,
            (ARRAY_AGG(from_me ORDER BY ts DESC))[1] AS last_from_me
     FROM crm_wa_messages
     WHERE ts >= NOW() - ($1 || ' days')::interval ${filter}
     GROUP BY chat_jid
     ORDER BY last_at DESC
     LIMIT $2`, params);
  return rows.map((r) => ({
    phone: r.phone,
    contact_name: r.contact_name || null,
    messages: r.messages,
    incoming: r.incoming,
    last_at: r.last_at,
    last_from_me: r.last_from_me,
    last_text: String(r.last_text || '').slice(0, 200),
  }));
}

module.exports = {
  start, disconnect, getStatus, autoStart, getMessagesForPhone, listConversations,
  // para testes
  _internal: { phoneKey, phoneFromKey, extractContent, extractOrigin, toRow, storeMessages, ensureSchema },
};
