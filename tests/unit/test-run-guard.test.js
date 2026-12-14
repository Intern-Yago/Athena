/**
 * Proteção dos testes: dentro do `node --test`, nenhum banco fora desta máquina é usado
 * e os agendadores do CRM não ligam. Em 11/12/2026 um teste gravou pedidos do Omie no CRM de produção.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const BACKEND = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'backend');
const guard = require(path.join(BACKEND, 'utils', 'testRunGuard'));
const REMOTO = 'postgresql://user:x@db.exemplo-remoto.com:5432/postgres';
const LOCAL = 'postgresql://user:x@127.0.0.1:5435/athena';

test('o node --test é reconhecido como rodada de teste', () => {
  assert.equal(guard.isTestRun(), true);
});

test('apaga banco remoto e mantém banco local', () => {
  process.env.DATABASE_URL = REMOTO;
  process.env.CRM_DATABASE_URL = LOCAL;
  process.env.SUPABASE_DB_URL = REMOTO;
  const removed = guard.stripRemoteDatabaseUrlsInTests();
  assert.deepEqual(removed.sort(), ['DATABASE_URL', 'SUPABASE_DB_URL']);
  assert.equal(process.env.DATABASE_URL, undefined);
  assert.equal(process.env.SUPABASE_DB_URL, undefined);
  assert.equal(process.env.CRM_DATABASE_URL, LOCAL);
  delete process.env.CRM_DATABASE_URL;
});

test('fora de teste não mexe em nada', () => {
  const saved = process.env.NODE_TEST_CONTEXT;
  const savedEnv = process.env.NODE_ENV;
  delete process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_ENV;
  try {
    process.env.DATABASE_URL = REMOTO;
    assert.deepEqual(guard.stripRemoteDatabaseUrlsInTests(), []);
    assert.equal(process.env.DATABASE_URL, REMOTO);
  } finally {
    process.env.NODE_TEST_CONTEXT = saved;
    if (savedEnv !== undefined) process.env.NODE_ENV = savedEnv;
    delete process.env.DATABASE_URL;
  }
});

test('o pool do CRM não conecta no banco remoto e os agendadores não ligam', () => {
  process.env.DATABASE_URL = REMOTO;
  const db = require(path.join(BACKEND, 'crm', 'db.js'));
  assert.equal(db.crmPool, null, 'sem pool: nada é gravado em produção');
  const sync = require(path.join(BACKEND, 'crm', 'crmOmieSyncService'));
  sync.startDailyOmieSyncScheduler();
  assert.equal(process.env.DATABASE_URL, undefined);
});
