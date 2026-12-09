/**
 * add_brand_hidden.js
 *
 * Marca oculta (ex.: "Diversos" — celular, camiseta, troféu e itens internos que não são produto de venda):
 * - brands.is_hidden BOOLEAN DEFAULT false → a marca não aparece no site (lista pública de marcas/filtros)
 * - trigger em products: produto de marca oculta é SEMPRE gravado como rascunho (painel, sync Omie, scripts)
 * - trigger em brands: ao marcar a marca como oculta, todos os produtos dela viram rascunho na hora
 *
 * Idempotente. Uso: node backend/scripts/migrations/add_brand_hidden.js
 */

const path = require('path');
const { Pool } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '../../.env'), quiet: true });

const SQL = `
ALTER TABLE brands ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION athena_force_draft_hidden_brand() RETURNS trigger AS $$
BEGIN
  IF NEW.brand_id IS NOT NULL AND NEW.status IS DISTINCT FROM 'draft'
     AND EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND is_hidden) THEN
    NEW.status := 'draft';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_products_hidden_brand_draft ON products;
CREATE TRIGGER trg_products_hidden_brand_draft
  BEFORE INSERT OR UPDATE OF status, brand_id ON products
  FOR EACH ROW EXECUTE FUNCTION athena_force_draft_hidden_brand();

CREATE OR REPLACE FUNCTION athena_hide_brand_products() RETURNS trigger AS $$
BEGIN
  IF NEW.is_hidden AND NOT COALESCE(OLD.is_hidden, false) THEN
    UPDATE products SET status = 'draft', updated_at = NOW() WHERE brand_id = NEW.id AND status IS DISTINCT FROM 'draft';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_brands_hidden_products_draft ON brands;
CREATE TRIGGER trg_brands_hidden_products_draft
  AFTER UPDATE OF is_hidden ON brands
  FOR EACH ROW EXECUTE FUNCTION athena_hide_brand_products();
`;

async function migrate(pool) {
  await pool.query(SQL);
  console.log('✓ brands.is_hidden + triggers de rascunho automático instalados');
}

module.exports = { migrate, SQL };

if (require.main === module) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  migrate(pool).then(() => pool.end()).catch((e) => { console.error(e); pool.end(); process.exit(1); });
}
