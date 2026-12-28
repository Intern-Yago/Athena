// Cadastro do Jogo de Ferramentas CR-V 178 Peças Maxx Tools (Sigma 0699940006), a pedido do Yago em 22/12/2026.
// Texto, fotos e informativo da página oficial da Sigma; preço pela tabela DF 09_11 × 1,10 × 1,40 = R$ 831,83
// (o Omie foi corrigido para o mesmo valor no mesmo dia). Liga o item do estoque do CRM ao produto novo.
// Simula por padrão; grava com --apply (faz backup antes). Não escreve no Omie.
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { uploadToR2 } = require('../r2Service');

const APPLY = process.argv.includes('--apply');
const R2 = 'https://pub-fd5d45a1dd144e14aa81b6a686385df9.r2.dev';
const SKU = '0699940006';
const EAN = '7908276691713';
const OMIE_ID = 11946179405;
const PRICE = 831.83; // DF 09_11: valor_venda_40 × 1,10
const CATEGORY = 'cat_ferramentas'; // mesma do jogo irmão 0699940001
const BRAND = 'brand_sigmatools';
const STOCK_ITEM = 'stk_2e082ca1c046';
const PDF_URL = 'https://www.sigmatools.com.br/site/arquivos/informativos/JOGO%20DE%20FERRAMENTAS%20CR-V%20178%20PE%C3%87AS%20MXT%20-%20INFO.pdf';
const DIMS = { weight: 10.75, length: 49, width: 36, height: 9.5 }; // informativo: 10,75 kg; 49 × 9,5 × 36 cm
const SIGMA_PAGE = 'https://www.sigmatools.com.br/produto/jogo-de-ferramentas-cr-v-178-pecas-maxx-tools/';
const IMAGES = ['A-1', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map((n) => `https://www.sigmatools.com.br/site/wp-content/uploads/2026/09/0699940006${n}.jpg`);

const name = 'Jogo de Ferramentas CR-V 178 Peças Maxx Tools – Sigma Tools';
const slug = name.toLowerCase().trim().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 -]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-');

const description = [
  'O **Jogo de Ferramentas CR-V 178 Peças Maxx Tools** reúne, em uma maleta plástica com alojamentos identificados por medida, soquetes nos encaixes 1/4", 3/8" e 1/2", chaves combinadas com catraca, chaves L hexagonais e Torx, soquetes com ponta e bits 5/16".',
  'São três catracas reversíveis, do aperto de precisão às fixações de maior torque, 12 chaves combinadas com catraca de 8 a 19 mm e soquetes de impacto com capa protetora para rodas de liga leve. Os perfis Torx, Torx com furo e XZN atendem às fixações automotivas específicas. Indicado para mecânica automotiva e de motocicletas, borracharia, manutenção industrial e serviços gerais em oficinas.'
].join('\n\n');

const specs = [
  'Quantidade de peças: 178',
  'Encaixes: 1/4", 3/8" e 1/2"',
  'Encaixe dos bits: 5/16"',
  'Soquetes 1/4": 4 a 14 mm',
  'Soquetes 3/8": 10 a 19 mm',
  'Soquetes 1/2": 10 a 32 mm',
  'Chaves combinadas: 8 a 19 mm, com catraca',
  'Catracas: 3, reversíveis',
  'Material: aço cromo-vanádio (CR-V)',
  'Maleta: plástico injetado',
  'Peso aproximado: 10,75 kg',
  'Dimensões (C × L × A): 49 × 9,5 × 36 cm',
  'Marca: Maxx Tools (Sigma Tools)',
  `Código do produto: ${SKU}`,
  `Código de barras (EAN): ${EAN}`
];

const ts = Date.now();
const custom_tabs = [
  { id: `tab_dif_${ts}`, title: 'Diferenciais', content: ['• Três encaixes de catraca, do aperto de precisão às fixações de maior torque', '• Chaves combinadas com catraca para apertar sem tirar a chave do parafuso', '• Soquetes de impacto com capa plástica que protegem rodas de liga leve', '• Chaves L hexagonais com ponta abaulada para trabalhar em ângulo', '• Perfis Torx, Torx com furo e XZN para fixações automotivas', '• Maleta com alojamentos marcados para conferir e organizar'].join('\n') },
  { id: `tab_kit_${ts}`, title: 'Composição do Kit', content: [
    '• Encaixe 1/4" (64 peças): 13 soquetes 4 a 14 mm, 7 soquetes longos 4 a 10 mm, 5 Torx externo E4 a E8, soquetes com ponta hexagonal, Phillips, Pozidriv, fenda, Torx, Torx com guia e XZN, e 6 acessórios (extensões 2" e 4", catraca, junta universal, cabo T deslizante e cabo com quadrado)',
    '• Encaixe 3/8" (27 peças): 10 soquetes 10 a 19 mm, 6 soquetes longos 10 a 15 mm, 6 Torx fêmea E10 a E18 e 5 acessórios (extensão 5", catraca, junta universal e redutor 3/8" para 1/4")',
    '• Encaixe 1/2" (33 peças): 17 soquetes 10 a 32 mm, 2 soquetes longos 16 e 18 mm, 3 soquetes de impacto para roda de liga leve (17, 19 e 21 mm), 3 soquetes de vela, 2 Torx fêmea E20 e E24 e 6 acessórios',
    '• Chaves (30 peças): 9 chaves L hexagonais 1,5 a 10 mm, 9 chaves L Torx T10 a T50 e 12 chaves combinadas com catraca 8 a 19 mm',
    '• Bits encaixe 5/16" (24 peças): hexagonais, Phillips/Pozidriv, fenda, Torx e Torx com guia'
  ].join('\n') },
  { id: `tab_app_${ts}`, title: 'Aplicações', content: ['• Mecânica automotiva e de motocicletas', '• Borracharia (soquetes para roda de liga leve)', '• Manutenção industrial', '• Serviços gerais em oficinas'].join('\n') },
  { id: `tab_gar_${ts}`, title: 'Garantia & Suporte', content: ['• Garantia oficial de fábrica Sigma Tools', '• Nota fiscal (NF-e) para CPF e CNPJ', '• Suporte técnico e pós-venda pelo WhatsApp da Athena', '• Use em chaves de impacto só os soquetes de impacto; os demais são de uso manual'].join('\n') }
];

const tags = ['jogo de ferramentas', 'jogo de ferramentas 178 peças', 'maleta de ferramentas', 'kit de ferramentas', 'jogo de soquetes',
  'soquetes 1/4 3/8 1/2', 'chave combinada com catraca', 'chave torx', 'chave allen', 'soquete de impacto', 'soquete roda liga leve',
  'ferramentas cr-v', 'cromo vanádio', 'maxx tools', 'maxxtools', 'sigma tools', 'sgt tools', 'oficina mecânica', 'mecânica automotiva', 'borracharia', SKU, EAN];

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
    const sib = DIMS;
    const { rows: [brand] } = await pool.query('SELECT name FROM brands WHERE id=$1', [BRAND]);
    const alt_text = `${name} Athena Soluções Automotivas`;
    const id = `prod_omie_${OMIE_ID}`;

    const plan = { id, name, slug, brand: brand.name, price: PRICE, sku: SKU, ean: EAN, omie_product_id: OMIE_ID, dims: sib, pdf: PDF_URL,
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
    const pdfUp = await uploadToR2({ file: 'data:application/pdf;base64,' + (await download(PDF_URL)).toString('base64'), folder: 'documentos', filename: `sigma-${SKU}-informativo-tecnico.pdf` });
    const attachments = [{ id: `att_${ts}_1`, url: toCanon(pdfUp.url), name: 'Informativo Técnico', title: 'Informativo Técnico', fileName: `sigma-${SKU}-informativo-tecnico.pdf`, fileSize: 'PDF' }];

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
          $7,$8::jsonb,$9,$10,$11::jsonb,$21::jsonb,true,'',$12::jsonb,
          'physical',$13,$13,$14,$14,$15,$16::jsonb,'[]'::jsonb,
          'sigma_df_09_11','omie',true,'variable_tax',true,
          $17,$18,$19,$20,NOW(),NOW()
        )`, [id, name, slug, CATEGORY, BRAND, PRICE, imgUrls[0], JSON.stringify(imgUrls), alt_text, description,
        JSON.stringify(specs), JSON.stringify(custom_tabs), SKU, String(OMIE_ID), EAN, JSON.stringify(tags),
        sib?.weight || null, sib?.height || null, sib?.width || null, sib?.length || null, JSON.stringify(attachments)]);
      await c.query('UPDATE crm_stock_items SET product_id = $1, updated_at = NOW() WHERE id = $2', [id, STOCK_ITEM]);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }

    const { rows: [saved] } = await pool.query('SELECT id, name, slug, price, status, is_price_visible, image, jsonb_array_length(images) fotos, jsonb_array_length(attachments) anexos, weight FROM products WHERE id=$1', [id]);
    console.log('GRAVADO:', JSON.stringify(saved, null, 2));
  } finally { await pool.end(); }
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
