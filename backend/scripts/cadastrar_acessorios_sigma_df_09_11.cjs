require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { uploadToR2 } = require('../r2Service');

const CANONICAL_R2_BASE = 'https://pub-fd5d45a1dd144e14aa81b6a686385df9.r2.dev';
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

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
  if (/SOQUETE|ADAPTADOR|EXTENSAO|JUNTA UNIVERSAL/.test(n)) return 'cat_1789405752776';
  if (/REPARO DE PNEU|MACARRAO|AGULHA|ESCAREADOR|VULCANIZ|BROCA FRESA|VALVULA|CALIBRADOR/.test(n)) return 'cat_1790018712284';
  if (/MICROFIBRA|ESCOVA|PINCEL|BOINA|APLICADOR|LUVA|TOALHA|CINTA|BALDE|SNOW|ESPUMA|POLIMENTO|DISCO.*CLAY/.test(n)) return 'cat_quimicos_estetica';
  if (/MANGUEIRA|ENGATE|PINO DE ENGATE|REGISTRO|CONECTOR|BICO.*AR/.test(n)) return 'cat_1792781397802';
  if (/FREIO|SANGRADOR/.test(n)) return 'cat_1789499887542';
  if (/ARREFECIMENTO|RADIADOR/.test(n)) return 'cat_sistema_arrefecimento';
  if (/TORQUIMETRO/.test(n)) return 'cat_1789075823822';
  if (/DESFORCIMETRO/.test(n)) return 'cat_1789073912116';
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
  const omieMap = new Map();
  for (const o of omie) omieMap.set(String(o.codigo || '').replace(/^0+/, ''), o);

  const { rows: existing } = await pool.query('SELECT id, sku, omie_code, name FROM products');
  const existingCodes = new Set();
  const existingModels = new Set();
  const existingNames = [];
  for (const r of existing) {
    if (r.sku) existingCodes.add(String(r.sku).replace(/^0+/, '').toUpperCase());
    if (r.omie_code) existingCodes.add(String(r.omie_code).replace(/^0+/, '').toUpperCase());
    const m = (String(r.sku || '') + ' ' + String(r.name || '')).toUpperCase().match(/\b(SGT|MXT|PWR)-[A-Z0-9-]+\b/g);
    if (m) for (const tag of m) existingModels.add(tag);
    existingNames.push(norm(r.name));
  }

  const targets = [];
  for (const d of df) {
    const c = String(d.codigo || '');
    const codeClean = c.replace(/^0+/, '').toUpperCase();
    const desc = String(d.descricao_pdf || '');
    if (existingCodes.has(codeClean)) continue;
    const m = desc.toUpperCase().match(/\b(SGT|MXT|PWR)-[A-Z0-9-]+\b/);
    if (m && existingModels.has(m[0])) continue;

    // Skip internal spare parts
    if (/^0?75/.test(c) || /^0?301/.test(c) || /^0?4/.test(c) || /ESCOVA DE CARVAO|ROLAMENTO|ANEL|PARAFUSO|JUNTA|EIXO|PINO|MOLA|PALHETA|ROTOR|ESTATOR|SUPORTE VELCRADO|CANECO|TUBO INTERNO|REPARO/i.test(desc)) {
      continue;
    }

    const tokens = norm(desc).split(' ').filter(w => w.length >= 3).slice(0, 4);
    if (tokens.length >= 3 && existingNames.some(sn => tokens.every(t => sn.includes(t)))) continue;

    targets.push(d);
  }

  console.log('TARGETS FOUND:', targets.length);
  let created = 0, notOnSigmaSite = 0, errors = 0;
  const createdList = [];
  const missingSite = [];

  for (let idx = 0; idx < targets.length; idx++) {
    const dfRow = targets[idx];
    const cleanCode = String(dfRow.codigo).replace(/^0+/, '');
    if (existingCodes.has(cleanCode)) continue;

    const sigma = await fetchSigmaProduct(dfRow.codigo);
    if (!sigma) {
      notOnSigmaSite++;
      missingSite.push({ codigo: dfRow.codigo, desc: dfRow.descricao_pdf, price: dfRow.valor_venda_40 });
      continue;
    }

    const titleRaw = decodeHtml(sigma.name).replace(/\s*[–-]\s*SGT TOOLS\s*$/i, '').trim();
    const finalName = titleRaw.includes('Sigma Tools') ? titleRaw : `${titleRaw} - Sigma Tools`;
    const sku = sigma.sku || dfRow.codigo;
    const id = `prod_sigma_${slugify(sku)}`.slice(0, 64);
    const slug = slugify(finalName + '-' + sku);

    const r2Urls = [];
    const imgs = (sigma.images || []).slice(0, 3);
    for (let i = 0; i < imgs.length; i++) {
      try {
        const u = await uploadImageToCanonicalR2(imgs[i].src, `sigma-${slugify(sku)}-${i + 1}`);
        r2Urls.push(u);
      } catch (_) {}
    }

    const shortTxt = stripTags(sigma.short_description);
    const eanMatch = shortTxt.match(/(\d{13})/);
    const ean = eanMatch ? eanMatch[1] : null;
    const fullDesc = stripTags(sigma.description) || dfRow.descricao_pdf;
    const categoryId = pickCategory(finalName + ' ' + dfRow.descricao_pdf);
    const omieRow = omieMap.get(cleanCode);

    const specs = [
      'Marca: Sigma Tools',
      `Código de Fábrica: ${sku}`,
      ...(ean ? [`Código de Barras (EAN): ${ean}`] : [])
    ];
    const tags = Array.from(new Set([
      finalName.toLowerCase(),
      'sigma tools',
      'sgt tools',
      String(sku).toLowerCase(),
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
      existingCodes.add(cleanCode);
      createdList.push({ sku, name: finalName, price: dfRow.valor_venda_40, imgs: r2Urls.length });
      if (created % 10 === 0 || sku === '1801010001') {
        console.log(`PROGRESS created=${created} | latest=${sku} R$${dfRow.valor_venda_40} (${finalName})`);
      }
    } catch (e) {
      errors++;
      console.error('DB ERR', sku, e.message);
    }
  }

  console.log('DONE:', { totalTargets: targets.length, created, notOnSigmaSite, errors });
  fs.writeFileSync(
    path.resolve(__dirname, '../data/cadastro_acessorios_sigma_2026_12_01.json'),
    JSON.stringify({ totalTargets: targets.length, created, notOnSigmaSite, errors, createdList, missingSite }, null, 2)
  );
  await pool.end();
})();
