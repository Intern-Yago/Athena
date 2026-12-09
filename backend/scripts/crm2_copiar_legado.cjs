#!/usr/bin/env node
'use strict';
/**
 * Copia (de novo) os dados do CRM antigo (public) para o CRM 2.0 (schema crm2) e confere se nada ficou para trás.
 *   node backend/scripts/crm2_copiar_legado.cjs            → só confere (não grava nada)
 *   node backend/scripts/crm2_copiar_legado.cjs --apply    → copia o que falta e confere
 * Idempotente: usa a mesma SQL da migração 003 (só insere o que ainda não existe; não altera nem apaga o antigo).
 * Banco remoto exige CRM2_ALLOW_REMOTE=1 (faça backup antes), igual ao crm2_migrate.cjs.
 */
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { Pool } = require('pg');

const APPLY = process.argv.includes('--apply');
const url = process.env.CRM2_DATABASE_URL || process.env.DATABASE_URL || process.env.CRM_DATABASE_URL || '';
const isLocal = /@(localhost|127\.0\.0\.1)(:|\/)/.test(url);
const SQL = fs.readFileSync(path.join(__dirname, '..', 'migrations', 'crm2', '003_crm2_copia_legado.up.sql'), 'utf8');

const TABELAS = ['crm_import_batches', 'crm_orders', 'crm_order_items', 'crm_stage_transitions', 'crm_message_templates', 'crm_tasks', 'crm_interactions'];

async function conferir(db) {
  const out = [];
  for (const t of TABELAS) {
    const { rows: [r] } = await db.query(`
      SELECT (SELECT COUNT(*)::int FROM public.${t}) AS antigo,
             (SELECT COUNT(*)::int FROM crm2.${t} WHERE legado IS NOT NULL) AS copiado,
             (SELECT COALESCE(json_agg(a.id), '[]') FROM public.${t} a
               WHERE NOT EXISTS (SELECT 1 FROM crm2.${t} n WHERE n.legado->>'id' = a.id::text)) AS faltando`);
    out.push({ tabela: t, antigo: r.antigo, copiado: r.copiado, faltando: r.faltando });
  }
  return out;
}

(async () => {
  if (!url) throw new Error('Defina CRM2_DATABASE_URL (ou DATABASE_URL).');
  if (!isLocal && process.env.CRM2_ALLOW_REMOTE !== '1') {
    throw new Error('Banco remoto detectado. Faça backup e rode com CRM2_ALLOW_REMOTE=1 para confirmar.');
  }
  const pool = new Pool({ connectionString: url, ssl: isLocal ? false : { rejectUnauthorized: false } });
  try {
    if (APPLY) await pool.query(SQL);
    const r = await conferir(pool);
    console.table(r.map(({ tabela, antigo, copiado, faltando }) => ({ tabela, antigo, copiado, faltando: faltando.length })));
    const falta = r.filter((x) => x.faltando.length);
    if (falta.length) {
      console.log('ATENÇÃO: linhas antigas que não estão no crm2:', JSON.stringify(falta.map((x) => ({ [x.tabela]: x.faltando }))));
      process.exitCode = 2;
    } else console.log('OK: toda linha do CRM antigo existe no crm2.');
  } finally {
    await pool.end();
  }
})().catch((e) => { console.error('Erro:', e.message); process.exit(1); });
