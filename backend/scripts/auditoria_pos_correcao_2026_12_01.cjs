require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

(async () => {
  const { rows: siteProducts } = await pool.query(`
    SELECT p.id, p.sku, p.omie_code, p.omie_product_id, p.name, p.price, p.status,
           p.price_source, p.is_price_visible, b.name AS brand
    FROM products p
    LEFT JOIN brands b ON b.id = p.brand_id
    ORDER BY b.name, p.sku
  `);

  const df = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/produtos_df_09_11_calculados.json'), 'utf8'));
  const omie = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/omie_live_products.json'), 'utf8'));
  const omieUpdPath = path.resolve(__dirname, '../data/correcao_mestra_omie_2026_12_01.jsonl');
  const omieLatestPrice = new Map();
  for (const o of omie) omieLatestPrice.set(String(o.codigo_produto), Number(o.valor_unitario || 0));
  if (fs.existsSync(omieUpdPath)) {
    const lines = fs.readFileSync(omieUpdPath, 'utf8').trim().split('\n').filter(Boolean);
    for (const line of lines) {
      const j = JSON.parse(line);
      if (j.codigo_produto && j.new_price !== undefined) {
        omieLatestPrice.set(String(j.codigo_produto), Number(j.new_price));
      }
    }
  }

  const dfByCode = new Map();
  for (const d of df) dfByCode.set(String(d.codigo || '').replace(/^0+/, ''), d);

  const omieByCode = new Map();
  const omieById = new Map();
  for (const o of omie) {
    if (o.codigo) omieByCode.set(String(o.codigo).replace(/^0+/, ''), o);
    if (o.codigo_produto) omieById.set(String(o.codigo_produto), o);
  }

  const byBrand = {};
  const alerts = {
    sigma_below_table: [],
    site_vs_omie_mismatch: [],
    zero_price_published: [],
    drafts_count: 0
  };

  for (const p of siteProducts) {
    const brand = p.brand || 'Sem Marca';
    if (!byBrand[brand]) {
      byBrand[brand] = {
        total: 0, published: 0, draft: 0, priced: 0, zeroed: 0,
        visible_price: 0, hidden_price: 0,
        exact_table: 0, higher_than_table: 0, below_table: 0, no_table_match: 0
      };
    }
    const st = byBrand[brand];
    st.total++;
    if (p.status === 'published') st.published++;
    else { st.draft++; alerts.drafts_count++; }

    const price = Number(p.price || 0);
    if (price > 0) st.priced++;
    else {
      st.zeroed++;
      if (p.status === 'published') alerts.zero_price_published.push({ brand, sku: p.sku, name: p.name });
    }

    if (p.is_price_visible) st.visible_price++;
    else st.hidden_price++;

    // Match Omie
    const skuClean = String(p.sku || '').replace(/^0+/, '');
    const omieClean = String(p.omie_code || '').replace(/^0+/, '');
    const oObj = (p.omie_product_id && omieById.get(String(p.omie_product_id))) || omieByCode.get(omieClean) || omieByCode.get(skuClean);
    const omiePrice = oObj ? omieLatestPrice.get(String(oObj.codigo_produto)) : null;

    if (omiePrice !== null && omiePrice > 0 && price > 0 && Math.abs(omiePrice - price) > 0.05) {
      alerts.site_vs_omie_mismatch.push({ brand, sku: p.sku, site: price, omie: omiePrice, name: p.name });
    }

    // Match DF 09_11 for Sigma Tools
    if (brand === 'Sigma Tools') {
      const d = dfByCode.get(omieClean) || dfByCode.get(skuClean);
      if (d) {
        const expected = Number(d.valor_venda_40);
        if (Math.abs(price - expected) <= 0.05) st.exact_table++;
        else if (price > expected + 0.05) st.higher_than_table++;
        else {
          st.below_table++;
          alerts.sigma_below_table.push({ sku: p.sku, site: price, expected, name: p.name });
        }
      } else {
        st.no_table_match++;
      }
    }
  }

  const report = {
    generated_at: new Date().toISOString(),
    total_site_products: siteProducts.length,
    total_omie_products: omie.length,
    total_df_09_11_rows: df.length,
    by_brand: byBrand,
    alerts_summary: {
      sigma_below_table_count: alerts.sigma_below_table.length,
      site_vs_omie_mismatch_count: alerts.site_vs_omie_mismatch.length,
      zero_price_published_count: alerts.zero_price_published.length,
      drafts_count: alerts.drafts_count
    },
    sigma_below_table: alerts.sigma_below_table.slice(0, 30),
    site_vs_omie_mismatch: alerts.site_vs_omie_mismatch.slice(0, 30)
  };

  fs.writeFileSync(
    path.resolve(__dirname, '../data/auditoria_pos_correcao_2026_12_01.json'),
    JSON.stringify(report, null, 2)
  );
  console.log('AUDIT SUMMARY:', JSON.stringify({
    total_site_products: report.total_site_products,
    total_omie_products: report.total_omie_products,
    alerts_summary: report.alerts_summary,
    by_brand: report.by_brand
  }, null, 2));

  await pool.end();
})();
