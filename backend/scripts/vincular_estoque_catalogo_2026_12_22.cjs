#!/usr/bin/env node
/*
 * 22/12/2026, a pedido do Yago:
 *  1) liga itens do estoque do CRM (bipper) ao produto do catálogo (crm_stock_items.product_id),
 *     só onde há prova por código/modelo ou confirmação dele;
 *  2) tira do plugue E-Wolf EW1012 o vínculo com o Omie do "Kit 5 pincéis macios" (2001010002).
 * Sem --apply só simula. Backup em backend/data/vistoria/2026-12-22/.
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { Pool } = require('pg');

const APPLY = process.argv.includes('--apply');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-22');

// [sku do item no estoque, código do produto no catálogo (sku), palavra que tem de estar no nome do produto, motivo]
const LINKS = [
  ['0699930050', '0699930050', 'Extratores', 'código igual'],
  ['SGT-9948', '0701994800', 'SGT-9948', 'código igual'],
  ['DT-SAC01', 'SAC-01', 'Saca Filtro', 'código de barras igual'],
  ['SGT-MOTOR', '103000801', 'SGT-Motor', 'modelo igual'],
  ['SGT-CERAMIQ', '102000201', 'SGT-Ceramiq', 'modelo igual'],
  ['SGT-GLAZE', '107000201', 'SGT-Glaze', 'modelo igual'],
  ['SGT-3051', '0706305100', 'SGT-3051', 'modelo igual'],
  ['SGT-WASH', '0103000201', '500ml', 'modelo igual; 500 ml pelo código do frasco 0810231670084'],
  ['SGT-MOL', '0103000502', '1,5L', 'modelo igual; 1,5 L (tamanho do Omie)'],
  ['SGT-JET BLACK', '0107000601', '500ml', 'modelo igual; 500 ml (tamanho do Omie)'],
  ['SGT-Hybrud Wax', '102000101', 'Hybrid Wax', 'confirmado pelo Yago'],
  ['Composto polidor', '0101000401', 'ÚNICO', 'confirmado pelo Yago'],
  ['SGT-BLACK TO BLACK', '107000401', 'Back To Black', 'confirmado pelo Yago'],
  ['0702512000', '0702512001', 'PWR-5120', 'item 220 V; anúncio único do site; mesmo preço da 127 V (R$ 644,71)'],
  ['0702580300', '0702580301', 'SGT-5803', 'item 220 V; anúncio único do site; mesmo preço da 127 V (R$ 501,82)'],
];

(async () => {
  const plan = [];
  for (const [stockSku, prodSku, must, motivo] of LINKS) {
    const it = (await pool.query('SELECT id, sku, name, product_id FROM crm_stock_items WHERE active AND sku = $1', [stockSku])).rows;
    const pr = (await pool.query("SELECT id, sku, name, status FROM products WHERE status <> 'deleted' AND sku = $1", [prodSku])).rows;
    if (it.length !== 1) throw new Error(`Estoque ${stockSku}: ${it.length} itens`);
    if (pr.length !== 1) throw new Error(`Catálogo ${prodSku}: ${pr.length} produtos`);
    if (!pr[0].name.toLowerCase().includes(must.toLowerCase())) throw new Error(`Nome não confere: ${pr[0].name} (esperado "${must}")`);
    plan.push({ item: it[0], product: pr[0], motivo });
  }
  const ew = (await pool.query("SELECT id, sku, name, omie_code, omie_product_id, omie_codigo_produto, stock_source, price, price_source FROM products WHERE sku = 'EW1012'")).rows[0];
  if (!ew || ew.omie_code !== '2001010002') throw new Error('EW1012 não está como esperado: ' + JSON.stringify(ew));

  for (const p of plan) console.log(`${p.item.name} (${p.item.sku}) -> ${p.product.name} [${p.product.status}] · ${p.motivo}${p.item.product_id ? ` (antes: ${p.item.product_id})` : ''}`);
  console.log(`EW1012: tirar omie_code ${ew.omie_code} / omie ${ew.omie_codigo_produto} (Kit 5 pincéis macios). Preço atual R$ ${ew.price} (${ew.price_source}) fica como está.`);
  if (!APPLY) { console.log('\nSimulação. Nada foi gravado. Rode com --apply.'); await pool.end(); return; }

  const backup = path.join(DIR, `backup_vinculo_estoque_${Date.now()}.json`);
  fs.writeFileSync(backup, JSON.stringify({ items: plan.map((p) => p.item), ew }, null, 1));
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    for (const p of plan) await c.query('UPDATE crm_stock_items SET product_id = $1, updated_at = NOW() WHERE id = $2', [p.product.id, p.item.id]);
    await c.query("UPDATE products SET omie_code = NULL, omie_product_id = NULL, omie_codigo_produto = NULL, stock_source = 'manual', updated_at = NOW() WHERE id = $1 AND omie_code = '2001010002'", [ew.id]);
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  console.log(`\nGravado. Backup: ${backup}`);
  await pool.end();
})().catch((e) => { console.error('Erro:', e.message); process.exit(1); });
