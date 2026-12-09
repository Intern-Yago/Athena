'use strict';
/**
 * Cria um banco PGlite com o schema atual do CRM (initCrmSchema) + migrações do CRM 2.0.
 * Usado pelos testes e pelo servidor local de desenvolvimento. Nunca carregado em produção.
 */
const path = require('path');
const { createPglitePool } = require('./pglitePool');

async function createTestDb({ dataDir } = {}) {
  const pool = createPglitePool(dataDir);
  const backendDir = path.join(__dirname, '..', '..', '..');
  const pgPath = require.resolve('pg', { paths: [backendDir] });
  const dbPath = require.resolve(path.join(backendDir, 'crm', 'db.js'));
  const prevPg = require.cache[pgPath];
  const prevDb = require.cache[dbPath];
  const prevUrl = process.env.DATABASE_URL;
  const log = console.log;
  try {
    console.log = () => {};
    process.env.DATABASE_URL = 'postgresql://localhost/pglite';
    require.cache[pgPath] = { id: pgPath, filename: pgPath, loaded: true, exports: { Pool: function Pool() { return pool; } } };
    delete require.cache[dbPath];
    const { initCrmSchema } = require(dbPath);
    const ok = await initCrmSchema();
    if (!ok) throw new Error('initCrmSchema falhou no PGlite');
  } finally {
    console.log = log;
    if (prevPg) require.cache[pgPath] = prevPg; else delete require.cache[pgPath];
    if (prevDb) require.cache[dbPath] = prevDb; else delete require.cache[dbPath];
    if (prevUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = prevUrl;
  }
  const { migrateUp } = require('../migrate');
  await migrateUp(pool);
  return pool;
}

module.exports = { createTestDb };
