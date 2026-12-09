'use strict';
/**
 * Executor de migrações versionadas do CRM 2.0 (backend/migrations/crm2/NNN_nome.{up,down}.sql).
 * Cada migração roda dentro de uma transação e fica registrada em crm2.crm2_schema_migrations.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = path.join(__dirname, '..', '..', 'migrations', 'crm2');

function listMigrations() {
  return fs.readdirSync(DIR)
    .filter((f) => /^\d{3}_.+\.up\.sql$/.test(f))
    .sort()
    .map((f) => {
      const version = f.slice(0, 3);
      const name = f.replace(/\.up\.sql$/, '');
      const up = fs.readFileSync(path.join(DIR, f), 'utf8');
      const downFile = path.join(DIR, `${name}.down.sql`);
      return {
        version,
        name,
        up,
        down: fs.existsSync(downFile) ? fs.readFileSync(downFile, 'utf8') : null,
        checksum: crypto.createHash('sha256').update(up).digest('hex'),
      };
    });
}

async function ensureTable(pool) {
  await pool.query('CREATE SCHEMA IF NOT EXISTS crm2');
  await pool.query(`CREATE TABLE IF NOT EXISTS crm2.crm2_schema_migrations (
    version VARCHAR(10) PRIMARY KEY,
    name TEXT NOT NULL,
    checksum VARCHAR(64) NOT NULL,
    applied_at TIMESTAMPTZ DEFAULT now()
  )`);
}

async function applied(pool) {
  await ensureTable(pool);
  const { rows } = await pool.query('SELECT version, name, checksum, applied_at FROM crm2.crm2_schema_migrations ORDER BY version');
  return rows;
}

async function inTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function migrateUp(pool, { log = () => {} } = {}) {
  const done = new Map((await applied(pool)).map((r) => [r.version, r]));
  const ran = [];
  for (const m of listMigrations()) {
    const prev = done.get(m.version);
    if (prev) {
      if (prev.checksum !== m.checksum) {
        throw new Error(`Migração ${m.name} já aplicada foi alterada (checksum diferente). Crie uma nova migração em vez de editar.`);
      }
      continue;
    }
    await inTransaction(pool, async (c) => {
      await c.query(m.up);
      await c.query('INSERT INTO crm2.crm2_schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [m.version, m.name, m.checksum]);
    });
    log(`✔ ${m.name}`);
    ran.push(m.name);
  }
  return ran;
}

async function migrateDown(pool, { to = '000', log = () => {} } = {}) {
  const done = (await applied(pool)).map((r) => r.version);
  const all = new Map(listMigrations().map((m) => [m.version, m]));
  const reverted = [];
  for (const version of done.sort().reverse()) {
    if (version <= to) break;
    const m = all.get(version);
    if (!m || !m.down) throw new Error(`Migração ${version} não tem arquivo .down.sql`);
    await inTransaction(pool, async (c) => {
      await c.query(m.down);
      await c.query('DELETE FROM crm2.crm2_schema_migrations WHERE version = $1', [version]);
    });
    log(`↩ ${m.name}`);
    reverted.push(m.name);
  }
  return reverted;
}

module.exports = { listMigrations, applied, migrateUp, migrateDown };
