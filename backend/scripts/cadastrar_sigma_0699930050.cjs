// Cadastro do Kit Extratores de Parafusos e Porcas 8 a 19 mm 5 peças (Sigma 0699930050), padrão modelo.md.
// Simula por padrão; grava com --apply (faz backup antes). Não escreve no Omie.
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { uploadToR2 } = require('../r2Service');

const APPLY = process.argv.includes('--apply');
const R2 = 'https://pub-fd5d45a1dd144e14aa81b6a686385df9.r2.dev';
const SKU = '0699930050';
const EAN = '7908276692338';
const OMIE_ID = 11946179353; // snapshot do Omie de 14/12 (só leitura); o 11944599030 do arquivo de 19/11 não existe mais
const PRICE = 52.0; // valor informado pelo Yago em 16/12/2026 (tabela DF 09_11 × 1,10 × 1,40 = 57,66)
const CATEGORY = 'cat_1789498107322'; // Ferramentas de extração (mesma do kit irmão 0699930043)
const BRAND = 'brand_sigmatools';
const IMAGES = ['A', 'B', 'J', 'I'].map(s => `https://www.sigmatools.com.br/site/wp-content/uploads/2026/10/${SKU}${s}.jpg`);
const PDF_URL = 'https://www.sigmatools.com.br/site/arquivos/informativos/KIT%20EXTRATORES%20DE%20PARAFUSOS%205%20PE%C3%87AS.pdf';

const name = 'Kit Extratores de Parafusos e Porcas Danificadas 8 a 19 mm 5 Peças – Sigma Tools';
const slug = name.toLowerCase().trim().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 -]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-');

const description = [
  'O Kit Extratores de Parafusos e Porcas Danificadas Sigma Tools reúne 5 extratores nas medidas 8, 10, 13, 17 e 19 mm para remover parafusos e porcas com a cabeça sextavada espanada, arredondada ou danificada. É a solução para os casos em que a chave ou o soquete comum já não encaixa e escorrega no fixador.',
  'Fabricados em aço cromo-molibdênio (Cr-Mo), os extratores têm um perfil interno especial que morde o fixador danificado e aumenta a aderência durante a extração. O encaixe quadrado de 3/8" permite usar o kit com catracas e acessórios dessa medida, e as medidas gravadas em cada peça agilizam a escolha certa em oficinas mecânicas, centros automotivos e na manutenção de máquinas e equipamentos.'
].join('\n\n');

const specs = [
  'Modelo: Kit extratores de parafusos e porcas danificadas 5 peças',
  'Tipo: Extratores para parafusos e porcas danificados',
  'Quantidade de peças: 5',
  'Medidas: 8, 10, 13, 17 e 19 mm',
  'Encaixe quadrado: 3/8"',
  'Material: Aço cromo-molibdênio (Cr-Mo)',
  'Uso: Profissional',
  'Marca: Sigma Tools (SGT Tools)',
  `Código do produto: ${SKU}`,
  `Código de barras (EAN): ${EAN}`
];

const ts = Date.now();
const custom_tabs = [
  {
    id: `tab_dif_${ts}`,
    title: 'Diferenciais',
    content: [
      '• Perfil interno especial que proporciona maior aderência aos fixadores danificados',
      '• Fabricado em aço cromo-molibdênio (Cr-Mo), com alta resistência para aplicações de maior torque',
      '• Medidas gravadas em cada extrator para facilitar a identificação',
      '• Encaixe quadrado de 3/8", compatível com catracas e acessórios dessa medida',
      '• 5 medidas de 8 a 19 mm em um único conjunto compacto',
      '• Desenvolvido especificamente para remover parafusos e porcas espanados'
    ].join('\n')
  },
  {
    id: `tab_app_${ts}`,
    title: 'Aplicações',
    content: [
      '• Remoção de parafusos com a cabeça sextavada espanada ou danificada',
      '• Remoção de porcas espanadas ou arredondadas',
      '• Manutenção automotiva em veículos leves',
      '• Oficinas mecânicas e centros automotivos',
      '• Manutenção de máquinas e equipamentos',
      '• Estruturas metálicas e serviços de desmontagem e reparo'
    ].join('\n')
  },
  {
    id: `tab_kit_${ts}`,
    title: 'Composição do Kit',
    content: [
      '• 1 extrator 8 mm',
      '• 1 extrator 10 mm',
      '• 1 extrator 13 mm',
      '• 1 extrator 17 mm',
      '• 1 extrator 19 mm',
      '• Encaixe quadrado de 3/8" em todas as peças'
    ].join('\n')
  }
];

const tags = [
  // identificação
  'kit extratores de parafusos e porcas', 'kit extrator de parafusos e porcas danificadas', 'extrator de parafusos',
  'extrator de porcas', 'extrator de parafuso espanado', 'extrator de porca espanada', 'extrator de parafuso danificado',
  'extrator de porca danificada', 'extrator de parafuso arredondado', 'extrator de porca arredondada', 'sacador de porca espanada',
  'saca parafuso espanado', 'soquete extrator', 'soquete para porca espanada', 'jogo de extratores',
  // função
  'remover parafuso espanado', 'remover porca espanada', 'tirar parafuso espanado', 'extração de parafusos',
  'extração de porcas', 'desmontagem', 'parafuso sextavado danificado', 'cabeça de parafuso espanada', 'porca enferrujada',
  // especificações
  'extrator 8 mm', 'extrator 10 mm', 'extrator 13 mm', 'extrator 17 mm', 'extrator 19 mm', 'extrator 8 a 19 mm',
  'kit extrator 5 peças', 'encaixe 3/8', 'extrator 3/8', 'cromo molibdenio', 'aço cr-mo', 'extrator cr-mo',
  // segmento
  'ferramentas de extração', 'ferramenta para oficina mecânica', 'mecânica automotiva', 'centro automotivo',
  'manutenção automotiva', 'manutenção industrial', 'catraca 3/8',
  // marca e códigos
  'sigma tools', 'sgt tools', 'sigma', SKU, '699930050', EAN
];

async function download(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  return Buffer.from(await res.arrayBuffer());
}
const toCanon = u => u.replace(/^https:\/\/images\.athenaconsultoria\.com\.br/, R2);

(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const { rows: dup } = await pool.query(
      `SELECT id, name, status FROM products WHERE sku ILIKE $1 OR omie_code ILIKE $1 OR ean = $2 OR slug = $3`,
      [`%${SKU.replace(/^0/, '')}%`, EAN, slug]
    );
    if (dup.length) { console.log('JÁ EXISTE, nada feito:', dup); return; }
    const { rows: [cat] } = await pool.query('SELECT name FROM categories WHERE id=$1', [CATEGORY]);
    const { rows: [brand] } = await pool.query('SELECT name FROM brands WHERE id=$1', [BRAND]);
    const alt_text = `${name} ${cat.name} ${brand.name} Athena Soluções Automotivas`;
    const id = `prod_${ts}`;

    const plan = { id, name, slug, category: cat.name, brand: brand.name, price: PRICE, sku: SKU, ean: EAN, omie_product_id: OMIE_ID,
      alt_text, description, specs, custom_tabs, tags, tagsCount: tags.length, images: IMAGES, pdf: PDF_URL };
    if (!APPLY) { console.log(JSON.stringify(plan, null, 2)); console.log('\nSIMULAÇÃO. Rode com --apply para gravar.'); return; }

    const bdir = path.resolve(__dirname, '../data/vistoria/2026-12-16');
    fs.mkdirSync(bdir, { recursive: true });
    const bfile = path.join(bdir, `backup_cadastro_${SKU}_${ts}.json`);
    fs.writeFileSync(bfile, JSON.stringify({ antes: dup, plano: plan }, null, 2));
    console.log('Backup:', bfile);

    const imgUrls = [];
    for (let i = 0; i < IMAGES.length; i++) {
      const up = await uploadToR2({ file: await download(IMAGES[i]), folder: 'athena_produtos', filename: `sigma-${SKU}-${i === 0 ? 'principal' : 'detalhe-' + i}` });
      imgUrls.push(toCanon(up.url));
    }
    const pdfUp = await uploadToR2({ file: 'data:application/pdf;base64,' + (await download(PDF_URL)).toString('base64'), folder: 'documentos', filename: `sigma-${SKU}-informativo-tecnico.pdf` });
    const attachments = [{ id: `att_${ts}_1`, url: toCanon(pdfUp.url), name: 'Informativo Técnico', title: 'Informativo Técnico', fileName: `sigma-${SKU}-informativo-tecnico.pdf`, fileSize: 'PDF' }];

    await pool.query(`
      INSERT INTO products (
        id, name, slug, category_id, brand_id, price, preco_venda, status, is_featured,
        image, images, alt_text, description, specs, attachments, in_stock, video_url, custom_tabs,
        product_type, sku, omie_code, omie_product_id, omie_codigo_produto, ean, tags, variants,
        price_source, stock_source, is_price_visible, commercial_mode, price_negotiable, created_at, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$6,'published',false,
        $7,$8::jsonb,$9,$10,$11::jsonb,$12::jsonb,true,'',$13::jsonb,
        'physical',$14,$14,$15,$15,$16,$17::jsonb,'[]'::jsonb,
        'manual_yago','omie',true,'variable_tax',true,NOW(),NOW()
      )`, [id, name, slug, CATEGORY, BRAND, PRICE, imgUrls[0], JSON.stringify(imgUrls), alt_text, description,
      JSON.stringify(specs), JSON.stringify(attachments), JSON.stringify(custom_tabs), SKU, OMIE_ID, EAN, JSON.stringify(tags)]);

    const { rows: [saved] } = await pool.query('SELECT id, name, slug, price, status, image, images, attachments, estoque_quantidade, weight, height, width, length FROM products WHERE id=$1', [id]);
    console.log('GRAVADO:', JSON.stringify(saved, null, 2));
  } finally { await pool.end(); }
})().catch(e => { console.error('ERRO:', e.message); process.exit(1); });
