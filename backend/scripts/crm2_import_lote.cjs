#!/usr/bin/env node
'use strict';
/**
 * Importa o lote consolidado do CRM 2.0.
 *   node scripts/crm2_import_lote.cjs ../crm-import/lote.json
 * Mesma trava do crm2_migrate: banco remoto exige CRM2_ALLOW_REMOTE=1 (e backup antes).
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const crypto = require('crypto');
const { Pool } = require('pg');
const { importOrders } = require('../crm/v2/importService');
const { loteToRows } = require('../crm/v2/loteAdapter');

const file = process.argv[2];
const url = process.env.CRM2_DATABASE_URL || process.env.DATABASE_URL || process.env.CRM_DATABASE_URL || '';
const isLocal = /@(localhost|127\.0\.0\.1)(:|\/)/.test(url);

(async () => {
  if (!file) throw new Error('Informe o caminho do lote.json');
  if (!url) throw new Error('Defina CRM2_DATABASE_URL (ou DATABASE_URL).');
  if (!isLocal && process.env.CRM2_ALLOW_REMOTE !== '1') {
    throw new Error('Banco remoto detectado. Faça backup e rode com CRM2_ALLOW_REMOTE=1 para confirmar.');
  }
  const buf = fs.readFileSync(file);
  const pool = new Pool({ connectionString: url, ssl: isLocal ? false : { rejectUnauthorized: false } });
  try {
    const { batchId, summary } = await importOrders(pool, {
      source: 'planilha_pos_venda+omie',
      fileName: require('path').basename(file),
      fileSha256: crypto.createHash('sha256').update(buf).digest('hex'),
      createdBy: 'crm2_import_lote',
      historical: true,
      rows: loteToRows(JSON.parse(buf.toString('utf8'))),
    });
    console.log(JSON.stringify({ batchId, summary }, null, 2));
  } finally {
    await pool.end();
  }
})().catch((e) => { console.error('Erro:', e.message); process.exit(1); });
