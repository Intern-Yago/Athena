/**
 * corrigir_slug_mahovi_mah6004.cjs — troca o endereço com texto de instrução de imagem da balanceadora
 * Mahovi MAH-6004 por um endereço correto e guarda o antigo em product_slug_aliases (o site continua
 * abrindo o produto pelo link velho; o 301 no vercel.json vem DEPOIS deste script, ordem do Yago 17/12/2026).
 *
 * Uso:
 *   node backend/scripts/corrigir_slug_mahovi_mah6004.cjs           → só simula (nada é gravado)
 *   node backend/scripts/corrigir_slug_mahovi_mah6004.cjs --apply   → backup + grava, numa transação
 * Fora da pasta do projeto principal: ATHENA_ENV_FILE=/caminho/backend/.env
 */
const path = require('path');
require('dotenv').config({ path: process.env.ATHENA_ENV_FILE || path.resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const { query, withTransaction } = require('../services/db');

const APPLY = process.argv.includes('--apply');
const PRODUCT_ID = 'prod_mahovi_mah-6004';
const OLD_SLUG = 'tire-o-qr-code-o-texto-descricao-e-redimensione-para-1200x1200-mahovi-mah-6004';
const NEW_SLUG = 'balanceadora-de-rodas-computadorizada-linha-leve-mahovi-mah-6004';
const OUT_DIR = path.resolve(__dirname, '../data/vistoria/2026-12-22');

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL vazio: confira o .env');

  const prod = (await query('SELECT id, name, sku, slug, status, updated_at FROM products WHERE id = $1', [PRODUCT_ID])).rows[0];
  const slugTomado = (await query('SELECT id, name FROM products WHERE slug = $1 AND id <> $2', [NEW_SLUG, PRODUCT_ID])).rows;
  const aliasNovo = (await query('SELECT * FROM product_slug_aliases WHERE old_slug = $1', [NEW_SLUG])).rows;
  const aliasVelho = (await query('SELECT * FROM product_slug_aliases WHERE old_slug = $1', [OLD_SLUG])).rows;
  const aliasesDoProduto = (await query('SELECT * FROM product_slug_aliases WHERE target_product_id = $1', [PRODUCT_ID])).rows;

  const problemas = [];
  if (!prod) problemas.push(`produto ${PRODUCT_ID} não existe`);
  else if (prod.slug !== OLD_SLUG && prod.slug !== NEW_SLUG) problemas.push(`slug atual inesperado: ${prod.slug}`);
  if (slugTomado.length) problemas.push(`slug novo já usado por ${slugTomado.map((r) => r.id).join(', ')}`);
  if (aliasNovo.length) problemas.push('slug novo já existe como alias antigo (criaria laço)');
  if (aliasVelho.some((a) => a.target_product_id !== PRODUCT_ID)) problemas.push('slug antigo já é alias de outro produto');

  const plano = {
    modo: APPLY ? 'APLICAR' : 'SIMULAÇÃO (nada gravado)',
    produto: prod && { id: prod.id, nome: prod.name, sku: prod.sku, status: prod.status, slugAtual: prod.slug },
    mudancas: prod && prod.slug === NEW_SLUG ? ['nada: o slug já é o novo'] : [
      `products.slug: ${OLD_SLUG} → ${NEW_SLUG} (e updated_at = agora, para o site recarregar o catálogo)`,
      `product_slug_aliases: ${OLD_SLUG} → ${PRODUCT_ID} (${NEW_SLUG}) ${aliasVelho.length ? '[atualiza o existente]' : '[novo]'}`,
      ...aliasesDoProduto.filter((a) => a.old_slug !== OLD_SLUG).map((a) => `alias antigo ${a.old_slug}: target_slug → ${NEW_SLUG}`)
    ],
    aliasesQueJaApontamParaOProduto: aliasesDoProduto.map((a) => a.old_slug),
    problemas
  };
  console.log(JSON.stringify(plano, null, 2));

  if (problemas.length) { console.error('Parado: resolva os problemas acima.'); process.exit(2); }
  if (!APPLY || prod.slug === NEW_SLUG) process.exit(0);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const backupFile = path.join(OUT_DIR, `backup_slug_mah6004_${Date.now()}.json`);
  fs.writeFileSync(backupFile, JSON.stringify({ produto: prod, aliasVelho, aliasesDoProduto }, null, 1));
  console.log('backup:', backupFile);

  await withTransaction(async (client) => {
    const up = await client.query('UPDATE products SET slug = $1, updated_at = NOW() WHERE id = $2 AND slug = $3', [NEW_SLUG, PRODUCT_ID, OLD_SLUG]);
    if (up.rowCount !== 1) throw new Error(`UPDATE afetou ${up.rowCount} linhas`);
    await client.query(`INSERT INTO product_slug_aliases (old_slug, target_product_id, target_slug, created_at) VALUES ($1, $2, $3, NOW())
      ON CONFLICT (old_slug) DO UPDATE SET target_product_id = EXCLUDED.target_product_id, target_slug = EXCLUDED.target_slug`, [OLD_SLUG, PRODUCT_ID, NEW_SLUG]);
    await client.query('UPDATE product_slug_aliases SET target_slug = $1 WHERE target_product_id = $2', [NEW_SLUG, PRODUCT_ID]);
  });
  console.log('ok: gravado (transação)');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
