// Corrige o Kit Extratores 8–19 mm (Sigma 0699930050) para o preço da tabela DF 09_11 no site e no Omie
// (ordem do Yago em 16/12/2026). Simula por padrão; grava com --apply, fazendo backup antes.
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const axios = require('axios');
const { query, getPool } = require('../services/db');
const { findMatchingAthenaProduct } = require('../services/omieWebhookService');

const APPLY = process.argv.includes('--apply');
const SITE_ID = 'prod_1797442075477';
const OMIE_ID = 11946179353;
const CODIGO = '0699930050';
const df = require('../data/produtos_df_09_11_calculados.json').find((r) => r.codigo_norm === '699930050');
const PRECO = Math.round(df.valor_venda_40 * 1.10 * 100) / 100; // (lista + IPI + ST) × 1,40 × 1,10
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-16');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function omie(call, param) {
  const { data } = await axios.post('https://app.omie.com.br/api/v1/geral/produtos/',
    { call, app_key: process.env.OMIE_APP_KEY, app_secret: process.env.OMIE_APP_SECRET, param: [param] }, { timeout: 60000 });
  if (data && data.faultstring) throw new Error(data.faultstring);
  return data;
}

(async () => {
  const pool = getPool();
  const o = await omie('ConsultarProduto', { codigo_produto: OMIE_ID });
  const { rows: [site] } = await query('SELECT id, name, sku, omie_code, omie_product_id, price, preco_venda, price_source FROM products WHERE id = $1', [SITE_ID]);
  const m = await findMatchingAthenaProduct(pool, { codigoProduto: o.codigo_produto, codigoSku: o.codigo, descricao: o.descricao });
  const resumo = {
    tabela: { linha: df.item, lista: df.preco_lista, ipi: df.ipi_val, st: df.st_val, preco: PRECO },
    omie: { codigo_produto: o.codigo_produto, codigo: o.codigo, descricao: o.descricao, inativo: o.inativo, valor_unitario: o.valor_unitario },
    site: { id: site.id, price: site.price, price_source: site.price_source },
    webhook_iria_para: m && m.product ? { id: m.product.id, matchType: m.matchType } : null
  };
  console.log(JSON.stringify(resumo, null, 1));

  if (o.codigo !== CODIGO || o.inativo === 'S') throw new Error('Item do Omie não confere com o código ou está inativo.');
  if (!m || !m.product || m.product.id !== SITE_ID || !['omie_id', 'exact_sku', 'normalized_sku'].includes(m.matchType)) {
    throw new Error('O aviso do Omie não cairia com certeza neste produto do site. Nada gravado.');
  }
  if (!APPLY) { console.log('Simulação: nada gravado.'); return; }

  fs.mkdirSync(DIR, { recursive: true });
  const bfile = path.join(DIR, `backup_preco_${CODIGO}_${Date.now()}.json`);
  fs.writeFileSync(bfile, JSON.stringify({ site, omie: o }, null, 1));
  console.log('Backup:', bfile);

  await query(`UPDATE products SET price = $2, preco_venda = $2, price_source = 'sigma_df_09_11', updated_at = NOW() WHERE id = $1`, [SITE_ID, PRECO]);
  const r = await omie('AlterarProduto', { codigo_produto: OMIE_ID, valor_unitario: PRECO });
  if (String(r.codigo_status) !== '0') throw new Error('Omie recusou: ' + r.descricao_status);

  await sleep(5000);
  const depois = await omie('ConsultarProduto', { codigo_produto: OMIE_ID });
  const { rows: [s2] } = await query('SELECT price, preco_venda, price_source FROM products WHERE id = $1', [SITE_ID]);
  console.log('DEPOIS omie:', depois.valor_unitario, '| site:', JSON.stringify(s2));
})().then(() => process.exit(0)).catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
