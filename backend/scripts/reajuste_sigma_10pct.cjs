const fs = require('fs');
const path = require('path');
const https = require('https');
const { Pool } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const APPLY = process.argv.includes('--apply');
const MULTIPLIER = 1.10;
const BACKUP_PATH = '/home/yago/.gemini/antigravity-cli/brain/959191a9-3b56-41fb-8170-b7a5d6ffe80b/scratch/sigma_backup_20261207.json';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const OMIE_APP_KEY = process.env.OMIE_APP_KEY;
const OMIE_APP_SECRET = process.env.OMIE_APP_SECRET;

function round2(v) {
  return Math.round(Number(v) * 100) / 100;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function callOmie(endpoint, callName, paramObj) {
  return new Promise((resolve) => {
    const payload = JSON.stringify({
      call: callName,
      app_key: OMIE_APP_KEY,
      app_secret: OMIE_APP_SECRET,
      param: [paramObj],
    });
    const req = https.request(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(data) });
          } catch (_) {
            resolve({ status: res.statusCode, error: data });
          }
        });
      }
    );
    req.on('error', (err) => resolve({ status: 500, error: err.message }));
    req.write(payload);
    req.end();
  });
}

async function fetchAllOmieProducts() {
  const all = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages) {
    const res = await callOmie('https://app.omie.com.br/api/v1/geral/produtos/', 'ListarProdutos', {
      pagina: page,
      registros_por_pagina: 500,
      apenas_importado_api: 'N',
      filtrar_apenas_omiepdv: 'N',
    });
    if (!res.data || !Array.isArray(res.data.produto_servico_cadastro)) {
      throw new Error(`Falha ao listar Omie página ${page}: ${JSON.stringify(res)}`);
    }
    totalPages = Number(res.data.total_de_paginas || 1);
    all.push(...res.data.produto_servico_cadastro);
    page++;
    if (page <= totalPages) await sleep(250);
  }
  return all;
}

async function main() {
  console.log(`=== REAJUSTE SIGMA TOOLS +10% (${APPLY ? 'APPLY' : 'DRY-RUN'}) ===`);

  // 1. Site products (brand_sigmatools)
  const siteRes = await pool.query(
    `SELECT id, sku, name, price, preco_venda, variants, omie_product_id, omie_codigo_produto, omie_code, status
     FROM products
     WHERE brand_id = 'brand_sigmatools'
     ORDER BY name ASC`
  );
  const siteProducts = siteRes.rows;
  const siteWithPrice = siteProducts.filter((p) => Number(p.price) > 0 || Number(p.preco_venda) > 0);

  const siteOmieIds = new Set();
  const siteCodes = new Set();
  for (const p of siteProducts) {
    if (p.omie_product_id) siteOmieIds.add(String(p.omie_product_id).trim());
    if (p.omie_codigo_produto) siteOmieIds.add(String(p.omie_codigo_produto).trim());
    if (p.omie_code) siteCodes.add(String(p.omie_code).trim().toUpperCase());
    if (p.sku) siteCodes.add(String(p.sku).trim().toUpperCase());
  }

  console.log(`Site (brand_sigmatools): ${siteProducts.length} total | ${siteWithPrice.length} com preço > 0`);

  // 2. Omie products
  const allOmie = await fetchAllOmieProducts();
  const omieSigma = allOmie.filter((op) => {
    if (op.inativo === 'S') return false;
    const idStr = String(op.codigo_produto || '').trim();
    const cod = String(op.codigo || '').trim().toUpperCase();
    const marca = String(op.marca || '').toLowerCase();
    const desc = String(op.descricao || '').toLowerCase();
    if (siteOmieIds.has(idStr) || siteCodes.has(cod)) return true;
    if (marca.includes('sigma') || marca.includes('sgt')) return true;
    if (desc.includes('sigma tools') || /\bsgt[-\s]?\d/i.test(desc)) return true;
    return false;
  });
  const omieWithPrice = omieSigma.filter((op) => Number(op.valor_unitario) > 0);
  console.log(`Omie: ${allOmie.length} total | ${omieSigma.length} Sigma ativos | ${omieWithPrice.length} com valor_unitario > 0`);

  // Samples
  console.log('\nAmostra Site (antes -> depois):');
  siteWithPrice.slice(0, 5).forEach((p) => {
    const oldP = Number(p.price || 0);
    const newP = oldP > 0 ? round2(oldP * MULTIPLIER) : 0;
    console.log(`  [${p.sku || p.id}] ${p.name}: R$ ${oldP.toFixed(2)} -> R$ ${newP.toFixed(2)}`);
  });

  console.log('\nAmostra Omie (antes -> depois):');
  omieWithPrice.slice(0, 5).forEach((op) => {
    const oldP = Number(op.valor_unitario || 0);
    const newP = round2(oldP * MULTIPLIER);
    console.log(`  [${op.codigo}] ${op.descricao}: R$ ${oldP.toFixed(2)} -> R$ ${newP.toFixed(2)}`);
  });

  if (!APPLY) {
    console.log('\nDry-run concluído. Rode com --apply para aplicar.');
    await pool.end();
    return;
  }

  // Backup before applying
  fs.mkdirSync(path.dirname(BACKUP_PATH), { recursive: true });
  fs.writeFileSync(
    BACKUP_PATH,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        multiplier: MULTIPLIER,
        site: siteWithPrice.map((p) => ({ id: p.id, sku: p.sku, price: p.price, preco_venda: p.preco_venda })),
        omie: omieWithPrice.map((op) => ({ codigo_produto: op.codigo_produto, codigo: op.codigo, valor_unitario: op.valor_unitario })),
      },
      null,
      2
    )
  );
  console.log(`\nBackup salvo em: ${BACKUP_PATH}`);

  // Apply Site updates inside a single transaction
  let siteUpdated = 0;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const p of siteWithPrice) {
      const newPrice = Number(p.price) > 0 ? round2(Number(p.price) * MULTIPLIER) : p.price;
      const newPrecoVenda = Number(p.preco_venda) > 0 ? round2(Number(p.preco_venda) * MULTIPLIER) : p.preco_venda;
      let newVariants = p.variants;
      if (Array.isArray(p.variants) && p.variants.length > 0) {
        newVariants = p.variants.map((v) =>
          v && Number(v.price) > 0 ? { ...v, price: round2(Number(v.price) * MULTIPLIER) } : v
        );
      }
      await client.query(
        `UPDATE products
         SET price = $1,
             preco_venda = $2,
             variants = $3::jsonb,
             updated_at = NOW()
         WHERE id = $4`,
        [newPrice, newPrecoVenda, newVariants ? JSON.stringify(newVariants) : null, p.id]
      );
      siteUpdated++;
    }
    await client.query('COMMIT');
    console.log(`Site atualizado com sucesso: ${siteUpdated} produtos.`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  // Apply Omie updates with throttling & retry
  let omieUpdated = 0;
  const omieErrors = [];
  for (let i = 0; i < omieWithPrice.length; i++) {
    const op = omieWithPrice[i];
    const newPrice = round2(Number(op.valor_unitario) * MULTIPLIER);
    let ok = false;
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const res = await callOmie('https://app.omie.com.br/api/v1/geral/produtos/', 'AlterarProduto', {
        codigo_produto: op.codigo_produto,
        valor_unitario: newPrice,
      });
      if (res.status === 200 && res.data && !res.data.faultstring) {
        ok = true;
        break;
      }
      lastErr = res.data?.faultstring || res.error || `HTTP ${res.status}`;
      await sleep(800 * attempt);
    }
    if (ok) {
      omieUpdated++;
    } else {
      omieErrors.push({ codigo_produto: op.codigo_produto, codigo: op.codigo, error: lastErr });
    }
    if ((i + 1) % 100 === 0 || i === omieWithPrice.length - 1) {
      console.log(`Omie progresso: ${i + 1}/${omieWithPrice.length} (ok: ${omieUpdated}, erros: ${omieErrors.length})`);
    }
    await sleep(220);
  }

  console.log('\n=== RESUMO FINAL ===');
  console.log(`Site atualizados: ${siteUpdated}/${siteWithPrice.length}`);
  console.log(`Omie atualizados: ${omieUpdated}/${omieWithPrice.length} | Erros: ${omieErrors.length}`);
  if (omieErrors.length > 0) {
    console.log('Primeiros erros Omie:', omieErrors.slice(0, 10));
  }
  await pool.end();
}

main().catch((err) => {
  console.error('ERRO FATAL:', err);
  process.exit(1);
});
