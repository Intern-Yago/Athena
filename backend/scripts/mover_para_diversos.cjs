/**
 * mover_para_diversos.cjs — cria a marca oculta "Diversos" e move para ela os itens que estavam com a marca
 * Sigma por engano (celular, camiseta, troféu, ferramentas de outras marcas...), listados em
 * limpeza_plano.json → naoSigmaMarcaErrada. Produtos de marca oculta viram rascunho pelo trigger do banco.
 * Backup antes. Uso: node backend/scripts/mover_para_diversos.cjs [--apply]
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { query } = require('../services/db');

const APPLY = process.argv.includes('--apply');
const DIR = path.resolve(__dirname, '../data/vistoria/2026-12-09');
const plano = JSON.parse(fs.readFileSync(path.join(DIR, 'limpeza_plano.json')));
const ids = plano.naoSigmaMarcaErrada.map((x) => x.id);
const BRAND = { id: 'brand_diversos', name: 'Diversos', slug: 'diversos' };

(async () => {
  const { rows } = await query('SELECT * FROM products WHERE id = ANY($1)', [ids]);
  console.log({ naLista: ids.length, encontrados: rows.length, publicados: rows.filter((p) => p.status === 'published').length });
  if (!APPLY) process.exit(0);
  fs.writeFileSync(path.join(DIR, `backup_mover_diversos_${Date.now()}.json`), JSON.stringify(rows));
  await query(`INSERT INTO brands (id, name, slug, description, logo, website_url, "order", is_authorized, show_installment_options, is_hidden)
    VALUES ($1, $2, $3, 'Itens internos e diversos que não são vendidos no site.', '', '', 999, false, false, true)
    ON CONFLICT (id) DO UPDATE SET is_hidden = true`, [BRAND.id, BRAND.name, BRAND.slug]);
  const r = await query(`UPDATE products SET brand_id = $1, updated_at = NOW() WHERE id = ANY($2) AND brand_id = 'brand_sigmatools'`, [BRAND.id, ids]);
  const chk = await query(`SELECT status, COUNT(*)::int n FROM products WHERE brand_id = $1 GROUP BY status`, [BRAND.id]);
  console.log({ movidos: r.rowCount, statusNaDiversos: chk.rows });
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
