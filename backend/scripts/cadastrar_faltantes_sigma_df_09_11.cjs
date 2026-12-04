require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { uploadToR2 } = require('../r2Service');

const CANONICAL_R2_BASE = 'https://pub-fd5d45a1dd144e14aa81b6a686385df9.r2.dev';
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const TARGET_CODES = [
  '0701031000', '0701031104', '0701031105', '0701040634', '0701052906',
  '0701053203', '0701053204', '0701053205', '0701063401', '0701101000',
  '0701620501', '0701992401', '0701992408', '0701996002', '0701996100',
  '0701999999', '0702511101', '0702513800', '0702513801', '0702560700',
  '0702620001', '0703750701', '0703750704', '0703750800', '0703860200',
  '0703861200', '0703910005', '0703910006', '0703910007', '0705450130',
  '0705450180', '612020101', '612020102', '612020103', '699940047',
  '699940048', '699940049', '702516000', '702516001', '703820000',
  '703852600', '706203500', '702512900', '702512901',
  '0701990900', '0701994600', '0701994900', '1702994400', '701999900'
];

function decodeHtml(str) {
  return String(str || '')
    .replace(/&#8243;|&Prime;/g, '"')
    .replace(/&#8242;|&prime;/g, "'")
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#8212;|&mdash;/g, '—')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

function stripTags(html) {
  return decodeHtml(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, ''))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 95);
}

function pickCategory(name) {
  const n = name.toUpperCase();
  if (/DESMONTADORA/.test(n)) return 'cat_desmontadoras';
  if (/CHAVE DE IMPACTO|CHAVE HIDROPNEUMATICA/.test(n)) return 'cat_1788453768939';
  if (/TORQUIMETRO/.test(n)) return 'cat_1789075823822';
  if (/POLITRIZ|LIXADEIRA|RETIFICA/.test(n)) return 'cat_1792785083640';
  if (/MACACO/.test(n)) return 'cat_1789587656316';
  if (/SNOW FOAM|SNOW PUMP|TORNADOR|PULVERIZADOR|ASPIRADOR|LAVADORA/.test(n)) return 'cat_quimicos_estetica';
  if (/SOQUETE|JOGO DE FERRAMENTAS|APLICADOR DE SELANTES/.test(n)) return 'cat_ferramentas';
  if (/BOMBA HIDR/.test(n)) return 'cat_1790191269984';
  if (/PISTOLA DE AR|PNEUS/.test(n)) return 'cat_1790004280111';
  if (/LANTERNA|CHUPETA|TRANSFERENCIA/.test(n)) return 'cat_1790625264032';
  return 'cat_ferramentas';
}

async function fetchSigmaProduct(codigo) {
  const padCode = codigo.length === 9 ? '0' + codigo : codigo;
  for (const q of [padCode, codigo]) {
    try {
      const url = `https://www.sigmatools.com.br/site/wp-json/wc/store/products?sku=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (res.ok) {
        const arr = await res.json();
        if (Array.isArray(arr) && arr.length > 0) return arr[0];
      }
    } catch (_) {}
  }
  try {
    const url = `https://www.sigmatools.com.br/site/wp-json/wc/store/products?search=${encodeURIComponent(padCode)}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (res.ok) {
      const arr = await res.json();
      if (Array.isArray(arr) && arr.length > 0) {
        const exact = arr.find((x) => String(x.sku || '').replace(/^0+/, '') === String(codigo).replace(/^0+/, ''));
        if (exact) return exact;
      }
    }
  } catch (_) {}
  return null;
}

async function uploadImageToCanonicalR2(imgUrl, filenameBase) {
  const res = await fetch(imgUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const up = await uploadToR2({ file: buf, folder: 'athena_produtos', filename: filenameBase });
  return up.url.replace(/^https:\/\/images\.athenaconsultoria\.com\.br/, CANONICAL_R2_BASE);
}

(async () => {
  const df = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/produtos_df_09_11_calculados.json'), 'utf8'));
  const omie = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/omie_live_products.json'), 'utf8'));

  const dfMap = new Map();
  for (const d of df) dfMap.set(String(d.codigo).replace(/^0+/, ''), d);

  const omieMap = new Map();
  for (const o of omie) omieMap.set(String(o.codigo || '').replace(/^0+/, ''), o);

  const { rows: existing } = await pool.query('SELECT id, sku, omie_code FROM products');
  const existingCodes = new Set();
  for (const r of existing) {
    if (r.sku) existingCodes.add(String(r.sku).replace(/^0+/, '').toUpperCase());
    if (r.omie_code) existingCodes.add(String(r.omie_code).replace(/^0+/, '').toUpperCase());
  }

  let created = 0, skippedExisting = 0, notOnSigmaSite = 0, errors = 0;
  const createdList = [];
  const missingSiteList = [];

  for (const rawCode of TARGET_CODES) {
    const cleanCode = rawCode.replace(/^0+/, '');
    if (existingCodes.has(cleanCode)) {
      skippedExisting++;
      continue;
    }

    const dfRow = dfMap.get(cleanCode);
    if (!dfRow) continue;

    const sigma = await fetchSigmaProduct(rawCode);
    if (!sigma) {
      notOnSigmaSite++;
      missingSiteList.push({ codigo: dfRow.codigo, desc: dfRow.descricao_pdf, price: dfRow.valor_venda_40 });
      console.log('NO_SIGMA_SITE:', dfRow.codigo, dfRow.descricao_pdf);
      continue;
    }

    const titleRaw = decodeHtml(sigma.name).replace(/\s*[–-]\s*SGT TOOLS\s*$/i, '').trim();
    const modelMatch = titleRaw.match(/\b(SGT|MXT|PWR|MOD)-[A-Z0-9-]+\b/i);
    const modelTag = modelMatch ? modelMatch[0].toUpperCase() : null;
    const finalName = titleRaw.includes('Sigma Tools') ? titleRaw : `${titleRaw} - Sigma Tools`;
    const sku = sigma.sku || dfRow.codigo;
    const id = `prod_sigma_${slugify(sku + '-' + (modelTag || ''))}`.slice(0, 64);
    const slug = slugify(finalName + '-' + sku);

    const r2Urls = [];
    const imgs = (sigma.images || []).slice(0, 4);
    for (let i = 0; i < imgs.length; i++) {
      try {
        const u = await uploadImageToCanonicalR2(imgs[i].src, `sigma-${slugify(sku)}-${i + 1}`);
        r2Urls.push(u);
      } catch (e) {
        console.warn('IMG WARN', sku, e.message);
      }
    }

    const shortTxt = stripTags(sigma.short_description);
    const eanMatch = shortTxt.match(/(\d{13})/);
    const ean = eanMatch ? eanMatch[1] : null;

    const fullDesc = stripTags(sigma.description) || dfRow.descricao_pdf;
    const categoryId = pickCategory(finalName + ' ' + dfRow.descricao_pdf);
    const omieRow = omieMap.get(cleanCode);

    const specs = [
      ...(modelTag ? [`Modelo: ${modelTag}`] : []),
      `Marca: Sigma Tools`,
      `Código de Fábrica: ${sku}`,
      ...(ean ? [`Código de Barras (EAN): ${ean}`] : [])
    ];

    const tags = Array.from(new Set([
      finalName.toLowerCase(),
      'sigma tools',
      'sgt tools',
      String(sku).toLowerCase(),
      ...(modelTag ? [modelTag.toLowerCase(), modelTag.replace(/-/g, '').toLowerCase()] : []),
      ...(ean ? [ean] : [])
    ]));

    try {
      await pool.query(`
        INSERT INTO products (
          id, name, slug, category_id, brand_id, price, preco_venda, status, is_featured,
          image, images, alt_text, description, specs, attachments, in_stock,
          product_type, sku, omie_code, omie_product_id, omie_codigo_produto, ean,
          tags, variants, price_source, is_price_visible, commercial_mode, created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, 'brand_sigmatools', $5, $5, 'published', false,
          $6, $7::jsonb, $8, $9, $10::jsonb, '[]'::jsonb, true,
          'physical', $11, $12, $13, $14, $15,
          $16::jsonb, '[]'::jsonb, 'sigma_df_09_11', true, 'variable_tax', NOW(), NOW()
        )
        ON CONFLICT (id) DO NOTHING
      `, [
        id, finalName, slug, categoryId, dfRow.valor_venda_40,
        r2Urls[0] || '', JSON.stringify(r2Urls.slice(1)), `${finalName} Athena Soluções Automotivas`,
        fullDesc, JSON.stringify(specs), sku, sku,
        omieRow ? String(omieRow.codigo_produto) : null,
        omieRow ? Number(omieRow.codigo_produto) : null,
        ean, JSON.stringify(tags)
      ]);
      created++;
      createdList.push({ sku, name: finalName, price: dfRow.valor_venda_40, imgs: r2Urls.length });
      existingCodes.add(cleanCode);
      console.log(`CREATED [${created}]: ${sku} | R$ ${dfRow.valor_venda_40} | imgs=${r2Urls.length} | ${finalName}`);
    } catch (e) {
      errors++;
      console.error('DB ERR', sku, e.message);
    }
  }

  console.log('\n=== SUMMARY ===');
  console.log({ created, skippedExisting, notOnSigmaSite, errors });
  fs.writeFileSync(
    path.resolve(__dirname, '../data/cadastro_sigma_resumo_2026_12_01.json'),
    JSON.stringify({ created, skippedExisting, notOnSigmaSite, errors, createdList, missingSiteList }, null, 2)
  );
  await pool.end();
})();
