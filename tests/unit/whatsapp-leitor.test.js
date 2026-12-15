/**
 * Leitor de WhatsApp (Baileys, só leitura): conversão das mensagens, telefone e leitura para a IA.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = '';
process.env.SUPABASE_DB_URL = '';
delete process.env.CRM2_ENABLED;

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CRM = path.join(__dirname, '..', '..', 'backend', 'crm');
const { createTestDb } = require(path.join(CRM, 'v2', 'dev', 'testDb'));
let db;
let wa;

const msg = (id, { jid = '5561999990000@s.whatsapp.net', fromMe = false, ts = Math.floor(Date.now() / 1000), message, pushName = 'João', alt } = {}) => ({
  key: { remoteJid: jid, id, fromMe, ...(alt ? { remoteJidAlt: alt } : {}) },
  messageTimestamp: ts,
  pushName,
  message,
});

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db;
  wa = require(path.join(CRM, 'whatsappReaderService'));
});
test.after(async () => { await db.end(); });

test('chave de telefone casa formatos do Kommo e do WhatsApp (com e sem o 9)', () => {
  const { phoneKey } = wa._internal;
  assert.equal(phoneKey('+55 (61) 99999-0000'), phoneKey('5561999990000'));
  assert.equal(phoneKey('556199990000'), phoneKey('61 9 9999-0000'));
  assert.notEqual(phoneKey('5561999990000'), phoneKey('5562999990000'));
  assert.equal(phoneKey(''), '');
});

test('extrai texto, legenda e marca mídia; ignora reação e mensagem apagada', () => {
  const { extractContent } = wa._internal;
  assert.deepEqual(extractContent({ conversation: 'oi' }), { type: 'text', text: 'oi' });
  assert.deepEqual(extractContent({ ephemeralMessage: { message: { extendedTextMessage: { text: 'quanto custa?' } } } }), { type: 'text', text: 'quanto custa?' });
  assert.deepEqual(extractContent({ imageMessage: { caption: 'esse aqui' } }), { type: 'picture', text: 'esse aqui' });
  assert.equal(extractContent({ audioMessage: { ptt: true } }).type, 'voice');
  assert.equal(extractContent({ reactionMessage: { text: '👍' } }).type, null);
  assert.equal(extractContent({ protocolMessage: { type: 0 } }).type, null);
});

test('só guarda conversa individual (grupo e status ficam de fora)', () => {
  const { toRow } = wa._internal;
  assert.equal(toRow(msg('g1', { jid: '1203630@g.us', message: { conversation: 'x' } })), null);
  assert.equal(toRow(msg('s1', { jid: 'status@broadcast', message: { conversation: 'x' } })), null);
  const r = toRow(msg('p1', { message: { conversation: 'oi' } }));
  assert.equal(r.phone, '5561999990000');
  assert.equal(r.from_me, false);
});

test('guarda, não duplica e entrega no formato do analisador (inclusive conversa em LID)', async () => {
  const now = Math.floor(Date.now() / 1000);
  const n = await wa._internal.storeMessages([
    msg('m1', { ts: now - 300, message: { conversation: 'Bom dia, tem o elevador 4t?' } }),
    msg('m2', { ts: now - 200, fromMe: true, message: { conversation: 'Temos sim!' } }),
    msg('m1', { ts: now - 300, message: { conversation: 'Bom dia, tem o elevador 4t?' } }),
    // Conversa em LID: telefone vem no JID alternativo da primeira; a segunda herda
    msg('l1', { jid: '123456@lid', alt: '5561988887777@s.whatsapp.net', ts: now - 100, message: { conversation: 'Olá' } }),
    msg('l2', { jid: '123456@lid', ts: now - 50, message: { conversation: 'preço?' } }),
  ]);
  assert.ok(n >= 4);
  const list = await wa.getMessagesForPhone('+55 61 99999-0000');
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((m) => m.type), ['incoming', 'outgoing']);
  assert.equal(list[0].text, 'Bom dia, tem o elevador 4t?');
  assert.ok(list[0].created_at < list[1].created_at);
  const lid = await wa.getMessagesForPhone('61988887777');
  assert.deepEqual(lid.map((m) => m.text), ['Olá', 'preço?']);
  assert.deepEqual(await wa.getMessagesForPhone('61911112222'), []);
});

test('histórico antigo (mais de 30 dias) não entra', async () => {
  const old = Math.floor(Date.now() / 1000) - 40 * 86400;
  const n = await wa._internal.storeMessages([msg('o1', { jid: '5561977776666@s.whatsapp.net', ts: old, message: { conversation: 'antiga' } })], { maxAgeDays: 30 });
  assert.equal(n, 0);
});

test('origem: anúncio de clique para WhatsApp, resposta a Status e mensagem comum', () => {
  const { extractOrigin, toRow } = wa._internal;
  const ad = extractOrigin({ extendedTextMessage: { text: 'Olá! Posso ter mais informações?', contextInfo: {
    externalAdReply: { sourceType: 'ad', sourceId: '120200', title: 'Scanner G3', sourceUrl: 'https://fb.me/x', ctwaClid: 'abc' },
    entryPointConversionApp: 'instagram' } } });
  assert.equal(ad.kind, 'meta_ads');
  assert.equal(ad.ad_id, '120200');
  assert.match(ad.detail, /Instagram/);
  const st = extractOrigin({ extendedTextMessage: { text: 'quanto?', contextInfo: { remoteJid: 'status@broadcast', stanzaId: 'x' } } });
  assert.equal(st.kind, 'status');
  assert.equal(extractOrigin({ conversation: 'oi' }), null);
  // Mensagem enviada por nós não carrega origem
  assert.equal(toRow(msg('f1', { fromMe: true, message: { extendedTextMessage: { text: 'x', contextInfo: { remoteJid: 'status@broadcast' } } } })).origin, null);
});

test('analisador usa a origem do WhatsApp antes das pistas de texto', () => {
  const { detectDeterministicOriginFromMessages } = require(path.join(CRM, 'agentAgencyService'));
  const r = detectDeterministicOriginFromMessages([{ type: 'incoming', text: 'vim pelo site da athena', wa_origin: { kind: 'status', detail: 'Respondeu a um Status do WhatsApp' } }]);
  assert.equal(r.origin, 'whatsapp_status');
});
