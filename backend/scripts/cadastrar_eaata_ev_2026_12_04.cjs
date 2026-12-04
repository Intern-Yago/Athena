/*
 * Cadastro dos 13 produtos da Linha EV EAATA (2026-12-04)
 * Fonte: catalogos/eaata_ev_consolidado.json (copy e preços já validados — não alterar)
 * Modelo de colunas: produto publicado 'prod_eaata_ecm-45'
 *
 * price_source = 'manual': nenhum job/script recalcula preços para 'manual'.
 * ('eaata_tabela' é apenas rótulo aplicado por scripts de correção baseados na
 *  Tabela EAATA OUT-26, na qual estes produtos EV NÃO constam.)
 *
 * - Transação única; pula (não sobrescreve) se id, slug, sku ou omie_code já existir.
 * - Uso: node backend/scripts/cadastrar_eaata_ev_2026_12_04.cjs [--dry-run]
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const env = {};
fs.readFileSync(path.join(ROOT, 'backend', '.env'), 'utf8').split('\n').forEach(line => {
  const [k, ...v] = line.split('=');
  if (k && v.length) env[k.trim()] = v.join('=').trim().replace(/^['"]|['"]$/g, '');
});

const { Pool } = require(path.join(ROOT, 'backend', 'node_modules', 'pg'));
const pool = new Pool({ connectionString: env.DATABASE_URL });
const DRY_RUN = process.argv.includes('--dry-run');

const products = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'catalogos', 'eaata_ev_consolidado.json'), 'utf8')
);

(async () => {
  const client = await pool.connect();
  const inserted = [];
  const skipped = [];
  try {
    await client.query('BEGIN');
    for (const p of products) {
      const dup = await client.query(
        `SELECT id, slug, sku FROM products
          WHERE id = $1 OR slug = $2
             OR (sku IS NOT NULL AND LOWER(sku) = LOWER($3))
             OR (omie_code IS NOT NULL AND LOWER(omie_code) = LOWER($3))`,
        [p.id, p.slug, p.sku]
      );
      if (dup.rows.length) {
        skipped.push({ id: p.id, sku: p.sku, conflicts: dup.rows });
        console.log(`SKIP ${p.id} (${p.sku}) — já existe: ${dup.rows.map(r => r.id).join(', ')}`);
        continue;
      }

      await client.query(
        `INSERT INTO products (
           id, name, slug, category_id, brand_id,
           price, preco_venda, original_price, installment_total_price, installment_count,
           price_negotiable, badge, status, is_featured,
           image, images, alt_text, description, specs, custom_tabs, tags, attachments,
           product_type, sku, omie_code,
           price_source, stock_source, commercial_mode, is_price_visible, show_installment_options,
           in_stock, estoque_quantidade, a_points,
           compatible_product_ids, recommended_product_ids, variants, requires_equipment_serial,
           created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10,
           false, $11, 'published', false,
           $12, $13::jsonb, $14, $15, $16::jsonb, $17::jsonb, $18::jsonb, '[]'::jsonb,
           'physical', $19, $19,
           'manual', 'manual', 'variable_tax', true, false,
           true, 0, 0,
           '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, false,
           NOW(), NOW()
         )`,
        [
          p.id, p.name, p.slug, p.category_id, p.brand_id,
          p.price, p.preco_venda, p.original_price, p.installment_total_price, p.installment_count,
          p.badge,
          p.image, JSON.stringify(p.images), p.alt_text, p.description,
          JSON.stringify(p.specs), JSON.stringify(p.custom_tabs), JSON.stringify(p.tags),
          p.sku
        ]
      );
      inserted.push(p);
      console.log(`INSERT ${p.id} | ${p.sku} | R$ ${p.price} | 12x total R$ ${p.installment_total_price}`);
    }

    if (DRY_RUN) {
      await client.query('ROLLBACK');
      console.log('\n[DRY-RUN] ROLLBACK executado — nada gravado.');
    } else {
      await client.query('COMMIT');
    }
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('ERRO — transação revertida:', e.message);
    process.exitCode = 1;
  } finally {
    client.release();
  }

  console.log('\n=== RESUMO ===');
  console.log({ total: products.length, inserted: inserted.length, skipped: skipped.length, dryRun: DRY_RUN });
  if (skipped.length) console.log('Pulados:', JSON.stringify(skipped, null, 1));
  await pool.end();
})();
