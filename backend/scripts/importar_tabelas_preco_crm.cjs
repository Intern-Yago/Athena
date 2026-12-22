#!/usr/bin/env node
'use strict';
/**
 * Carrega as tabelas de preço por marca do Catálogo do CRM no banco (crm_price_tables).
 * Os valores ficam fora do git (o repositório é público): os JSON moram em backend/data/tabelas-preco/.
 *
 *   node backend/scripts/importar_tabelas_preco_crm.cjs            → só confere os arquivos (não grava)
 *   node backend/scripts/importar_tabelas_preco_crm.cjs --aplicar  → grava no banco do DATABASE_URL (backend/.env)
 *
 * Arquivo → chave:
 *   eaata_out26_completa.json         → eaata_out26  (gerado por parse_eaata_out26_completa.cjs)
 *   eaata_produto_para_linha.json     → eaata_mapa
 *   eaata_ev_valores.json             → eaata_ev     (cópia de catalogos/eaata_ev_valores.json)
 *   mahovi_revenda_representacao.json → mahovi
 * O CRM relê as tabelas em até 5 minutos.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'node_modules', 'dotenv')).config({ path: path.join(ROOT, '.env'), quiet: true });
const { Pool } = require(path.join(ROOT, 'node_modules', 'pg'));

const DIR = path.join(ROOT, 'data', 'tabelas-preco');
const ARQUIVOS = {
  eaata_out26: 'eaata_out26_completa.json',
  eaata_mapa: 'eaata_produto_para_linha.json',
  eaata_ev: 'eaata_ev_valores.json',
  mahovi: 'mahovi_revenda_representacao.json',
};

const conferir = {
  eaata_out26: (d) => Array.isArray(d?.itens) && d.itens.length > 0 && d.colunas,
  eaata_mapa: (d) => d && typeof d.produtos === 'object',
  eaata_ev: (d) => Array.isArray(d) && d.every((x) => x.code && Number(x.price) > 0),
  mahovi: (d) => d && typeof d.itens === 'object' && d.colunas,
};
const tamanho = (d) => (Array.isArray(d) ? d.length : Array.isArray(d?.itens) ? d.itens.length : Object.keys(d?.itens || d?.produtos || {}).length);

(async () => {
  const aplicar = process.argv.includes('--aplicar');
  const carga = [];
  for (const [chave, arq] of Object.entries(ARQUIVOS)) {
    const file = path.join(DIR, arq);
    if (!fs.existsSync(file)) {
      console.log(`- ${chave}: ${arq} não existe, fica como está no banco`);
      continue;
    }
    const dados = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!conferir[chave](dados)) throw new Error(`${arq} com formato inesperado; nada foi gravado`);
    carga.push({ chave, arq, dados });
    console.log(`- ${chave}: ${arq} ok (${tamanho(dados)} itens)`);
  }
  if (!aplicar) {
    console.log('\nSó conferência. Para gravar no banco: --aplicar');
    return;
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL vazio');
  const pool = new Pool({ connectionString: url, ssl: url.includes('localhost') ? false : { rejectUnauthorized: false } });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`CREATE TABLE IF NOT EXISTS crm_price_tables (
      chave VARCHAR(64) PRIMARY KEY,
      dados JSONB NOT NULL,
      arquivo TEXT,
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    for (const { chave, arq, dados } of carga) {
      await client.query(
        `INSERT INTO crm_price_tables (chave, dados, arquivo, atualizado_em) VALUES ($1, $2::jsonb, $3, NOW())
         ON CONFLICT (chave) DO UPDATE SET dados = EXCLUDED.dados, arquivo = EXCLUDED.arquivo, atualizado_em = NOW()`,
        [chave, JSON.stringify(dados), arq]
      );
    }
    await client.query('COMMIT');
    console.log(`\nGravado: ${carga.map((c) => c.chave).join(', ')}`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
})().catch((e) => {
  console.error('Erro:', e.message);
  process.exit(1);
});
