/**
 * redirecionar_duplicados_unificados.cjs — links das cópias apagadas na unificação de duplicados Sigma (09/12/2026)
 * passam a abrir o produto que ficou (tabela product_slug_aliases, já usada pela rota de produto do site).
 * Também repõe aliases antigos que apontavam para uma cópia apagada.
 * Uso: node backend/scripts/redirecionar_duplicados_unificados.cjs [--apply]
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { query } = require('../services/db');

const APPLY = process.argv.includes('--apply');
const DIR = path.resolve(__dirname, '../data/vistoria/2026-12-09');
const aplicada = JSON.parse(fs.readFileSync(path.join(DIR, 'limpeza_aplicada.json')));
// slug das cópias: dos backups feitos antes de apagar (a 1ª tentativa tem a cópia da Cera Híbrida)
const slugOf = new Map();
for (const f of fs.readdirSync(DIR).filter((x) => /^backup_limpeza_\d+\.json$/.test(x)).sort()) {
  for (const p of JSON.parse(fs.readFileSync(path.join(DIR, f)))) if (p.slug && !slugOf.has(p.id)) slugOf.set(p.id, p.slug);
}

(async () => {
  const keepIds = aplicada.unificados.filter((m) => !m.falha).map((m) => m.fica);
  const { rows } = await query('SELECT id, slug, status FROM products WHERE id = ANY($1)', [keepIds]);
  const keep = new Map(rows.map((r) => [r.id, r]));
  const pares = [];
  for (const m of aplicada.unificados) {
    const k = keep.get(m.fica); if (!k || !k.slug) continue;
    for (const id of m.apagados) {
      const old = slugOf.get(id);
      if (old && old !== k.slug) pares.push({ old, id, target: k.id, targetSlug: k.slug });
    }
  }
  const apagados = aplicada.unificados.flatMap((m) => m.apagados);
  const antigos = (await query('SELECT old_slug, target_product_id FROM product_slug_aliases WHERE target_product_id = ANY($1)', [apagados])).rows;
  const destinoDe = new Map(aplicada.unificados.flatMap((m) => m.apagados.map((id) => [id, keep.get(m.fica)])));
  console.log({ novosRedirecionamentos: pares.length, aliasesAntigosParaRepor: antigos.length });
  if (!APPLY) { console.log(pares.slice(0, 10)); process.exit(0); }
  for (const p of pares) {
    await query(`INSERT INTO product_slug_aliases (old_slug, target_product_id, target_slug, created_at) VALUES ($1, $2, $3, NOW())
      ON CONFLICT (old_slug) DO UPDATE SET target_product_id = EXCLUDED.target_product_id, target_slug = EXCLUDED.target_slug`, [p.old, p.target, p.targetSlug]);
  }
  for (const a of antigos) {
    const k = destinoDe.get(a.target_product_id); if (!k) continue;
    await query('UPDATE product_slug_aliases SET target_product_id = $2, target_slug = $3 WHERE old_slug = $1', [a.old_slug, k.id, k.slug]);
  }
  fs.writeFileSync(path.join(DIR, 'redirecionamentos_duplicados.json'), JSON.stringify({ pares, antigosRepostos: antigos }, null, 1));
  console.log('ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
