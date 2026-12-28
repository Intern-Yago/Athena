// Cadastro do Kit 5 Pincéis Macios Uso Interno 10 a 18 (Sigma 2001010002), a pedido do Yago em 22/12/2026.
// Texto e fotos da página oficial da Sigma; preço pela tabela DF 09_11 (× 1,10 × 1,40 = R$ 47,71, igual ao Omie).
// Também liga o item do estoque do CRM "Kit 5 pincéis macios" (código de barras 7908276650499) ao produto novo.
// Simula por padrão; grava com --apply (faz backup antes). Não escreve no Omie.
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { uploadToR2 } = require('../r2Service');

const APPLY = process.argv.includes('--apply');
const R2 = 'https://pub-fd5d45a1dd144e14aa81b6a686385df9.r2.dev';
const SKU = '2001010002';
const EAN = '7908276650499';
const OMIE_ID = 11878410405; // snapshot do Omie de 22/12 (só leitura)
const PRICE = 47.71; // DF 09_11: valor_venda_40 × 1,10
const CATEGORY = 'cat_ferramentas'; // mesma do kit irmão 2001010001
const BRAND = 'brand_sigmatools';
const STOCK_ITEM = 'stk_b9f3bed54cf5';
const SIGMA_PAGE = 'https://www.sigmatools.com.br/produto/kit-5-pinceis-macios-uso-interno-tam-10-12-14-16-18/';
const IMAGES = ['3-8', '4-9', '5-10', '6-8', '7-9'].map((n) => `https://www.sigmatools.com.br/site/wp-content/uploads/2025/01/${n}.jpg`);

const name = 'Kit 5 Pincéis Macios para Uso Interno 10 a 18 – Sigma Tools';
const slug = name.toLowerCase().trim().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 -]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-');

const description = [
  'O **Kit 5 Pincéis Macios para Uso Interno** da Sigma Tools reúne pincéis de cerdas macias nos tamanhos 10, 12, 14, 16 e 18, indicados para a limpeza e o detalhamento do interior do veículo.',
  'As cerdas macias tiram a poeira e a sujeira de saídas de ar, painel, botões, costuras e frestas sem riscar plásticos, telas e acabamentos delicados. Os cinco tamanhos vão dos cantos mais estreitos às superfícies maiores, e o cabo vermelho com furo permite pendurar o pincel na bancada.'
].join('\n\n');

const specs = [
  'Quantidade: 5 pincéis',
  'Tamanhos: 10, 12, 14, 16 e 18',
  'Cerdas: macias',
  'Uso: interno',
  'Marca: Sigma Tools (SGT Tools)',
  `Código do produto: ${SKU}`,
  `Código de barras (EAN): ${EAN}`
];

const ts = Date.now();
const custom_tabs = [
  { id: `tab_dif_${ts}`, title: 'Diferenciais', content: ['• Cinco tamanhos, do 10 ao 18', '• Cerdas macias que não riscam o acabamento interno', '• Alcança frestas, costuras e saídas de ar', '• Cabo com furo para pendurar'].join('\n') },
  { id: `tab_app_${ts}`, title: 'Aplicações', content: ['• Saídas de ar-condicionado', '• Painel, console e botões', '• Telas e acabamentos delicados', '• Costuras de bancos e frestas', '• Higienização e detalhamento interno'].join('\n') },
  { id: `tab_gar_${ts}`, title: 'Garantia & Suporte', content: ['• Garantia oficial de fábrica Sigma Tools', '• Nota fiscal (NF-e) para CPF e CNPJ', '• Suporte técnico e pós-venda pelo WhatsApp da Athena'].join('\n') }
];

const tags = ['kit pincéis', 'kit pincéis macios', 'pincel macio', 'pincel detalhamento', 'pincel automotivo', 'pincel para interior',
  'pincel para saída de ar', 'pincel para painel', 'limpeza interna', 'higienização interna', 'detalhamento automotivo',
  'estética automotiva', 'sigma tools', 'sgt tools', SKU, EAN];

async function download(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  return Buffer.from(await res.arrayBuffer());
}
const toCanon = (u) => u.replace(/^https:\/\/images\.athenaconsultoria\.com\.br/, R2);

(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  try {
    const { rows: dup } = await pool.query(
      `SELECT id, name, status FROM products WHERE status <> 'deleted' AND (sku = $1 OR omie_code = $1 OR omie_codigo_produto = $2 OR ean = $3 OR slug = $4)`,
      [SKU, String(OMIE_ID), EAN, slug]
    );
    if (dup.length) { console.log('JÁ EXISTE, nada feito:', dup); return; }
    const { rows: [item] } = await pool.query('SELECT id, sku, name, product_id FROM crm_stock_items WHERE id = $1', [STOCK_ITEM]);
    if (!item || item.sku !== SKU) throw new Error('Item do estoque não confere: ' + JSON.stringify(item));
    const { rows: [sib] } = await pool.query("SELECT weight, height, width, length FROM products WHERE sku = '2001010001'");
    const { rows: [brand] } = await pool.query('SELECT name FROM brands WHERE id=$1', [BRAND]);
    const alt_text = `${name} Athena Soluções Automotivas`;
    const id = `prod_omie_${OMIE_ID}`;

    const plan = { id, name, slug, brand: brand.name, price: PRICE, sku: SKU, ean: EAN, omie_product_id: OMIE_ID, dims_do_kit_irmao: sib,
      description, specs, custom_tabs, tags, images: IMAGES, fonte: SIGMA_PAGE, estoque: item };
    if (!APPLY) { console.log(JSON.stringify(plan, null, 2)); console.log('\nSIMULAÇÃO. Rode com --apply para gravar.'); return; }

    const bdir = path.resolve(__dirname, '../data/vistoria/2026-12-22');
    fs.mkdirSync(bdir, { recursive: true });
    const bfile = path.join(bdir, `backup_cadastro_${SKU}_${ts}.json`);
    fs.writeFileSync(bfile, JSON.stringify({ antes: { dup, item }, plano: plan }, null, 2));
    console.log('Backup:', bfile);

    const imgUrls = [];
    for (let i = 0; i < IMAGES.length; i++) {
      const up = await uploadToR2({ file: await download(IMAGES[i]), folder: 'athena_produtos', filename: `sigma-${SKU}-${i === 0 ? 'principal' : 'detalhe-' + i}` });
      imgUrls.push(toCanon(up.url));
    }

    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(`
        INSERT INTO products (
          id, name, slug, category_id, brand_id, price, preco_venda, status, is_featured,
          image, images, alt_text, description, specs, attachments, in_stock, video_url, custom_tabs,
          product_type, sku, omie_code, omie_product_id, omie_codigo_produto, ean, tags, variants,
          price_source, stock_source, is_price_visible, commercial_mode, price_negotiable,
          weight, height, width, length, created_at, updated_at
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$6,'published',false,
          $7,$8::jsonb,$9,$10,$11::jsonb,'[]'::jsonb,true,'',$12::jsonb,
          'physical',$13,$13,$14,$14,$15,$16::jsonb,'[]'::jsonb,
          'sigma_df_09_11','omie',true,'variable_tax',true,
          $17,$18,$19,$20,NOW(),NOW()
        )`, [id, name, slug, CATEGORY, BRAND, PRICE, imgUrls[0], JSON.stringify(imgUrls), alt_text, description,
        JSON.stringify(specs), JSON.stringify(custom_tabs), SKU, String(OMIE_ID), EAN, JSON.stringify(tags),
        sib?.weight || null, sib?.height || null, sib?.width || null, sib?.length || null]);
      await c.query('UPDATE crm_stock_items SET product_id = $1, updated_at = NOW() WHERE id = $2', [id, STOCK_ITEM]);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }

    const { rows: [saved] } = await pool.query('SELECT id, name, slug, price, status, is_price_visible, image, jsonb_array_length(images) fotos FROM products WHERE id=$1', [id]);
    console.log('GRAVADO:', JSON.stringify(saved, null, 2));
  } finally { await pool.end(); }
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
