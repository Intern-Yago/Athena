'use strict';
/**
 * Adaptador mínimo que expõe um PGlite (Postgres em WASM) com a interface do `pg.Pool`.
 * Uso exclusivo em testes e no ambiente local do CRM 2.0. Nunca é carregado em produção.
 */
const { PGlite } = require('@electric-sql/pglite');

function normalizeResult(res) {
  if (Array.isArray(res)) {
    const last = res[res.length - 1] || { rows: [] };
    return { rows: last.rows || [], rowCount: last.affectedRows ?? (last.rows || []).length };
  }
  return { rows: res.rows || [], rowCount: res.affectedRows ?? (res.rows || []).length };
}

function createPglitePool(dataDir) {
  const db = new PGlite(dataDir);
  let queue = Promise.resolve();

  // PGlite tem uma única conexão: serializa as chamadas para imitar o pool sem intercalar transações.
  const runExclusive = (fn) => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  async function rawQuery(text, params) {
    const sql = typeof text === 'object' ? text.text : text;
    const values = typeof text === 'object' ? text.values : params;
    if ((!values || values.length === 0) && /;\s*\S/.test(sql.trim().replace(/;\s*$/, '') + ';x')) {
      if (sql.split(';').filter((s) => s.trim()).length > 1) {
        return normalizeResult(await db.exec(sql));
      }
    }
    return normalizeResult(await db.query(sql, values || []));
  }

  const pool = {
    db,
    query: (text, params) => runExclusive(() => rawQuery(text, params)),
    connect: async () => {
      let release;
      const hold = new Promise((r) => { release = r; });
      let ready;
      const acquired = new Promise((r) => { ready = r; });
      runExclusive(() => { ready(); return hold; });
      await acquired;
      return {
        query: (text, params) => rawQuery(text, params),
        release: () => release(),
      };
    },
    on: () => {},
    end: () => db.close(),
  };
  return pool;
}

module.exports = { createPglitePool };
