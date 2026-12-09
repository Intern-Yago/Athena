/**
 * vistoria_sku_sigma.cjs — SOMENTE LEITURA.
 * Para cada produto Sigma do site, confere se o SKU bate com o que o produto diz ser:
 *   1) pelo código de modelo no nome (SGT-xxxx / MXT-xxxx / PWR-xxxx) → catálogo Sigma + tabela DF 09/11 + Omie
 *   2) pelo nome (similaridade) contra o nome que a Sigma/DF dá para o SKU atual
 * Saída: backend/data/vistoria/<data>/sku_sigma.csv e sku_sigma.json
 * Preço de referência = (lista + IPI + ICMS-ST) × 1,10 × 1,40  (= valor_venda_40 × 1,10)
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { query } = require('../services/db');

const DATA = path.resolve(__dirname, '../data');
const OUT = path.join(DATA, 'vistoria', new Date().toISOString().slice(0, 10));
fs.mkdirSync(OUT, { recursive: true });
const catFile = fs.readdirSync(path.join(DATA, 'vistoria')).filter((f) => /^sigma_catalog_.*\.json$/.test(f)).sort().pop();
const CAT = JSON.parse(fs.readFileSync(path.join(DATA, 'vistoria', catFile)));
const DF = JSON.parse(fs.readFileSync(path.join(DATA, 'produtos_df_09_11_calculados.json')));
const OMIE = JSON.parse(fs.readFileSync(path.join(DATA, 'omie_live_products.json')));

const dec = (s) => String(s || '').replace(/&#8211;|&ndash;/g, '–').replace(/&#8243;|&Prime;/g, '"').replace(/&#8242;|&#8217;/g, "'").replace(/&amp;/g, '&').replace(/&#0?39;/g, "'");
const nsku = (s) => String(s || '').trim().toUpperCase().replace(/^0+/, '');
const STOP = new Set(['sigma', 'tools', 'sgt', 'de', 'da', 'do', 'para', 'com', 'e', 'em', 'a', 'o', 'pecas', 'peca', 'chemicals', 'by', 'tipo', 'p', 'c', 'un']);
const toks = (s) => dec(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/(\d),(\d)/g, '$1.$2')
  .replace(/[^a-z0-9./]+/g, ' ').split(' ').filter((t) => t && !STOP.has(t) && !/^\d{8,}$/.test(t));
const sim = (a, b) => { const A = new Set(toks(a)), B = new Set(toks(b)); if (!A.size || !B.size) return 0; const i = [...A].filter((t) => B.has(t)).length; return i / Math.min(A.size, B.size); };
const price = (code) => { const d = DF.find((x) => nsku(x.codigo) === nsku(code)); return d ? +(d.valor_venda_40 * 1.1).toFixed(2) : null; };

// Códigos de modelo do PRÓPRIO produto (ignora "para SGT-5600", "linha SGT-4300", "p/ SGT-..." = acessório de outra máquina)
const MODEL_RE = /\b((?:SGT|MXT|PWR)-?[A-Z0-9]{2,}(?:-[A-Z0-9]+)*)\b/gi;
const normModel = (m) => m.toUpperCase().replace(/^(SGT|MXT|PWR)-?/, '$1-');
function ownModels(name) {
  const out = [];
  const s = dec(name);
  for (const m of s.matchAll(MODEL_RE)) {
    const before = s.slice(Math.max(0, m.index - 12), m.index).toLowerCase();
    if (/(para|p\/|linha|serie|série|compat[ií]vel)\s*(a\s+)?(linha\s+)?$/.test(before)) continue;
    const mm = normModel(m[1]);
    if (/^(SGT-TOOLS|SGT-CHEMICALS)$/.test(mm) || /^SGT-[A-Z]+$/.test(mm) && !/\d/.test(mm)) continue;
    out.push(mm);
  }
  return [...new Set(out)];
}
const hasModel = (text, model) => new RegExp(`(^|[^A-Z0-9])${model.replace(/-/g, '-?')}($|[^A-Z0-9])`, 'i').test(dec(text));

// Índice de nomes por código (Sigma catálogo > Omie > DF)
const nameByCode = new Map();
for (const d of DF) nameByCode.set(nsku(d.codigo), { name: d.descricao_pdf, src: 'DF' });
for (const o of OMIE) if (o.codigo) nameByCode.set(nsku(o.codigo), { name: o.descricao, src: 'Omie' });
for (const c of CAT) if (c.sku) nameByCode.set(nsku(c.sku), { name: dec(c.name), src: 'Sigma', images: c.images, url: c.permalink });

function codesForModel(model) {
  const s = new Map();
  for (const c of CAT) if (c.sku && hasModel(c.name, model)) s.set(nsku(c.sku), { code: c.sku, name: dec(c.name), src: 'Sigma', images: c.images, url: c.permalink });
  for (const d of DF) if (hasModel(d.descricao_pdf, model) && !s.has(nsku(d.codigo))) s.set(nsku(d.codigo), { code: d.codigo, name: d.descricao_pdf, src: 'DF' });
  for (const o of OMIE) if (o.codigo && hasModel(o.descricao, model) && !s.has(nsku(o.codigo))) s.set(nsku(o.codigo), { code: o.codigo, name: o.descricao, src: 'Omie' });
  return [...s.values()];
}

(async () => {
  const { rows } = await query(`SELECT id,name,sku,omie_code,omie_codigo_produto,status,price,image FROM products WHERE brand_id='brand_sigmatools' ORDER BY status DESC, name`);
  const res = [];
  for (const p of rows) {
    const cur = nsku(p.sku);
    const curInfo = nameByCode.get(cur);
    const models = ownModels(p.name);
    const r = { id: p.id, status: p.status, nome: p.name, sku: p.sku, omie_code: p.omie_code, preco: +p.price, modelos: models.join(' '), nomeDoSkuAtual: curInfo ? `${curInfo.name} [${curInfo.src}]` : '(código não existe na Sigma/DF/Omie)' };
    let candidates = [];
    for (const m of models) candidates.push(...codesForModel(m));
    candidates = [...new Map(candidates.map((c) => [nsku(c.code), c])).values()];

    if (models.length && candidates.length) {
      if (candidates.some((c) => nsku(c.code) === cur)) r.resultado = 'ok_modelo_bate';
      else if (candidates.length === 1) { r.resultado = 'sku_errado_pelo_modelo'; r.skuSugerido = candidates[0].code; r.nomeSugerido = `${candidates[0].name} [${candidates[0].src}]`; }
      else { r.resultado = 'modelo_ambiguo'; r.skuSugerido = candidates.map((c) => c.code).join(' | '); r.nomeSugerido = candidates.map((c) => c.name).join(' | '); }
    } else if (curInfo) {
      const sc = sim(p.name, curInfo.name);
      r.similaridadeNome = +sc.toFixed(2);
      r.resultado = sc >= 0.5 ? 'ok_nome_bate' : 'nome_nao_bate_com_sku';
      if (sc < 0.5) {
        const best = [...nameByCode.entries()].map(([k, v]) => ({ k, v, s: sim(p.name, v.name) })).sort((a, b) => b.s - a.s)[0];
        if (best && best.s >= 0.8) { r.skuSugerido = best.k.padStart(10, '0'); r.nomeSugerido = `${best.v.name} [${best.v.src}] (${best.s.toFixed(2)})`; }
      }
    } else r.resultado = isNaN(+p.sku) ? 'sku_inventado_sem_modelo' : 'sku_inexistente';
    if (r.skuSugerido && !r.skuSugerido.includes('|')) r.precoTabelaSugerido = price(r.skuSugerido);
    r.precoTabelaAtual = price(p.sku);
    res.push(r);
  }
  fs.writeFileSync(path.join(OUT, 'sku_sigma.json'), JSON.stringify(res, null, 1));
  const cols = ['resultado', 'status', 'id', 'nome', 'sku', 'nomeDoSkuAtual', 'modelos', 'skuSugerido', 'nomeSugerido', 'similaridadeNome', 'preco', 'precoTabelaAtual', 'precoTabelaSugerido'];
  fs.writeFileSync(path.join(OUT, 'sku_sigma.csv'), '﻿' + [cols, ...res.sort((a, b) => a.resultado.localeCompare(b.resultado)).map((r) => cols.map((c) => r[c]))]
    .map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n'));
  const c = {}; for (const r of res) { const k = `${r.resultado} | ${r.status}`; c[k] = (c[k] || 0) + 1; }
  console.log(c, '\nArquivos em', OUT);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
