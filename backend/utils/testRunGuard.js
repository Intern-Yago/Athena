/**
 * Proteção dos testes: quando o código roda dentro do `node --test` (ou com NODE_ENV=test),
 * nenhum banco fora desta máquina pode ser usado e nenhum agendador (Omie, rotina diária) liga.
 *
 * Motivo: em 11/12/2026 um teste carregou o backend/.env real e a sincronização do Omie
 * gravou pedidos no CRM de produção. Os testes usam banco em memória (PGlite) ou nenhum.
 * Um banco local (localhost / 127.0.0.1 / ::1) continua permitido para testes de integração.
 */
const DB_ENV_VARS = ['DATABASE_URL', 'CRM_DATABASE_URL', 'SUPABASE_DB_URL'];

function isTestRun() {
  return Boolean(process.env.NODE_TEST_CONTEXT) || process.env.NODE_ENV === 'test';
}

function isLocalDatabaseUrl(url) {
  try {
    const host = new URL(String(url)).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  } catch (_) {
    return false;
  }
}

/** Em teste, apaga do ambiente as URLs de banco que não apontam para esta máquina. Retorna as apagadas. */
function stripRemoteDatabaseUrlsInTests() {
  if (!isTestRun()) return [];
  const removed = [];
  for (const key of DB_ENV_VARS) {
    const value = process.env[key];
    if (value && !isLocalDatabaseUrl(value)) {
      delete process.env[key];
      removed.push(key);
    }
  }
  return removed;
}

module.exports = { isTestRun, isLocalDatabaseUrl, stripRemoteDatabaseUrlsInTests, DB_ENV_VARS };
