/**
 * Agenda Google pelo servidor: sem duplicar evento, edição atualiza o mesmo evento, cancelamento apaga,
 * filtro "só minhas visitas", renovação de acesso e state assinado. A API do Google é simulada.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CRM = path.join(__dirname, '..', '..', 'backend', 'crm');

process.env.GOOGLE_CLIENT_SECRET = 'segredo-teste';
process.env.GOOGLE_OAUTH_REDIRECT_URI = 'http://localhost/api/crm/google/callback';
process.env.GOOGLE_TOKEN_KEY = 'chave-de-teste';

const { createTestDb } = require(path.join(CRM, 'v2', 'dev', 'testDb'));
let db;
let gcal;
const calls = [];
let nextEvent = 1;
const events = new Map();
const realFetch = global.fetch;

test.before(async () => {
  db = await createTestDb();
  require(path.join(CRM, 'db.js')).crmPool = db; // o serviço lê o pool do db.js a cada chamada
  gcal = require(path.join(CRM, 'googleCalendarService'));
  global.fetch = async (url, opts = {}) => {
    const method = opts.method || 'GET';
    calls.push(`${method} ${String(url).replace(/\?.*/, '')}`);
    const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) return json(200, { access_token: `tok${calls.length}`, expires_in: 3600 });
    const m = String(url).match(/calendars\/primary\/events(?:\/([^?]+))?/);
    if (m) {
      if (method === 'GET') return json(200, { items: [...events.values()].filter((e) => String(url).includes(encodeURIComponent(`athenaAppointmentId=${e.extendedProperties.private.athenaAppointmentId}`))) });
      if (method === 'POST') { const id = `ev${nextEvent++}`; const e = { id, ...JSON.parse(opts.body) }; events.set(id, e); return json(200, e); }
      if (method === 'PATCH') { const e = events.get(decodeURIComponent(m[1])); if (!e) return json(404, {}); Object.assign(e, JSON.parse(opts.body)); return json(200, e); }
      if (method === 'DELETE') { events.delete(decodeURIComponent(m[1])); return { ok: true, status: 204, json: async () => ({}) }; }
    }
    return json(404, {});
  };
  await gcal.status('u-nat'); // cria as tabelas
  for (const [id, name, scope] of [['u-nat', 'Nathalia', 'mine'], ['u-gest', 'Gestora', 'all']]) {
    await db.query(`INSERT INTO crm_google_accounts (user_id, user_name, google_email, refresh_token_enc, sync_scope)
                    VALUES ($1,$2,$3,$4,$5)`, [id, name, `${id}@gmail.test`, gcal.encrypt(`refresh-${id}`), scope]);
  }
});
test.after(async () => { global.fetch = realFetch; await db.end(); });

const apt = (id, extra = {}) => db.query(`
  INSERT INTO crm_appointments (id, title, start_time, end_time, status, created_by)
  VALUES ($1, $2, now() + interval '1 day', now() + interval '1 day 1 hour', 'agendado', $3)`, [id, extra.title || 'Visita', extra.created_by || null]);
const links = async (id) => (await db.query('SELECT user_id, google_event_id FROM crm_google_event_links WHERE appointment_id = $1 ORDER BY user_id', [id])).rows;

test('state assinado: aceita o próprio e recusa adulterado', () => {
  const st = gcal.signState('u-nat');
  assert.equal(gcal.verifyState(st), 'u-nat');
  assert.equal(gcal.verifyState(st.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), null);
  assert.equal(gcal.decrypt(gcal.encrypt('abc')), 'abc');
});

test('visita da Nathalia vai para a Nathalia (só minhas) e para a gestora (toda equipe), sem duplicar', async () => {
  await apt('apt_g1', { created_by: 'u-nat', title: 'Visita Oficina X' });
  const r = await gcal.syncAppointment('apt_g1');
  assert.deepEqual(r, { upsert: 2, remove: 0, errors: 0 });
  assert.equal((await links('apt_g1')).length, 2);
  const before = events.size;
  await db.query("UPDATE crm_appointments SET title = 'Visita Oficina X (remarcada)' WHERE id = 'apt_g1'");
  await gcal.syncAppointment('apt_g1');
  await gcal.syncUser('u-nat');
  assert.equal(events.size, before, 'edição e rodada completa não criam evento novo');
  assert.ok([...events.values()].every((e) => e.summary === 'Visita Oficina X (remarcada)'));
});

test('visita de outra pessoa não vai para quem escolheu "só minhas visitas"', async () => {
  await apt('apt_g2', { created_by: 'u-outro' });
  await gcal.syncAppointment('apt_g2');
  assert.deepEqual((await links('apt_g2')).map((l) => l.user_id), ['u-gest']);
});

test('cancelar e apagar a visita remove o evento do Google', async () => {
  await db.query("UPDATE crm_appointments SET status = 'cancelado' WHERE id = 'apt_g1'");
  await gcal.syncAppointment('apt_g1');
  assert.equal((await links('apt_g1')).length, 0);
  await db.query("DELETE FROM crm_appointments WHERE id = 'apt_g2'");
  await gcal.syncAll();
  assert.equal((await links('apt_g2')).length, 0);
  assert.equal(events.size, 0);
});

test('vínculo perdido: acha o evento pelo id da visita gravado nele, em vez de criar outro', async () => {
  await apt('apt_g3', { created_by: 'u-nat' });
  await gcal.syncAppointment('apt_g3');
  await db.query("DELETE FROM crm_google_event_links WHERE appointment_id = 'apt_g3'");
  const before = events.size;
  await gcal.syncAppointment('apt_g3');
  assert.equal(events.size, before);
  assert.equal((await links('apt_g3')).length, 2);
});

test('status mostra conexão, escolha e última atualização; desconectar apaga o acesso', async () => {
  const st = await gcal.status('u-nat');
  assert.equal(st.connected, true);
  assert.equal(st.scope, 'mine');
  assert.ok(st.last_sync_at);
  await gcal.disconnect('u-nat');
  assert.equal((await gcal.status('u-nat')).connected, false);
});
