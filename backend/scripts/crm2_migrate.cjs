#!/usr/bin/env node
'use strict';
/**
 * Migrações do CRM 2.0.
 *   node scripts/crm2_migrate.cjs status|up|down [--to=001]
 * Por segurança só roda em banco local. Para banco remoto (staging/produção) exige
 * CRM2_ALLOW_REMOTE=1 e faça um backup (pg_dump) antes.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { Pool } = require('pg');
const { migrateUp, migrateDown, applied, listMigrations } = require('../crm/v2/migrate');

const url = process.env.CRM2_DATABASE_URL || process.env.DATABASE_URL || process.env.CRM_DATABASE_URL || '';
const isLocal = /@(localhost|127\.0\.0\.1)(:|\/)/.test(url);
const cmd = process.argv[2] || 'status';
const to = (process.argv.find((a) => a.startsWith('--to=')) || '--to=000').slice(5);

(async () => {
  if (!url) throw new Error('Defina CRM2_DATABASE_URL (ou DATABASE_URL).');
  if (!isLocal && process.env.CRM2_ALLOW_REMOTE !== '1') {
    throw new Error('Banco remoto detectado. Faça backup e rode com CRM2_ALLOW_REMOTE=1 para confirmar.');
  }
  const pool = new Pool({ connectionString: url, ssl: isLocal ? false : { rejectUnauthorized: false } });
  try {
    if (cmd === 'up') await migrateUp(pool, { log: console.log });
    else if (cmd === 'down') await migrateDown(pool, { to, log: console.log });
    const done = new Set((await applied(pool)).map((r) => r.version));
    for (const m of listMigrations()) console.log(`${done.has(m.version) ? '[x]' : '[ ]'} ${m.name}`);
  } finally {
    await pool.end();
  }
})().catch((e) => { console.error('Erro:', e.message); process.exit(1); });
