/**
 * limpar_sigma_fora_tabela.cjs — ordem do Yago (09/12/2026):
 *   • produto Sigma que NÃO está na tabela oficial (DF 09_11) → apagar (nem rascunho)
 *   • produtos duplicados (mesmo item da tabela) → unificar tudo em um e apagar os outros
 * Identificação: código da página da Sigma (vistoria) → SKU → omie_code → modelo SGT/MXT do nome.
 * Uso: node backend/scripts/limpar_sigma_fora_tabela.cjs            (simulação → limpeza_plano.json)
 *      node backend/scripts/limpar_sigma_fora_tabela.cjs --apply    (backup completo antes)
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { query } = require('../services/db');
const S = require('./sigma_site.cjs');

const APPLY = process.argv.includes('--apply');
const DATA = path.resolve(__dirname, '../data');
const DIR = path.join(DATA, 'vistoria', '2026-12-09');
const V = JSON.parse(fs.readFileSync(path.join(DIR, 'sigma_site.json')));
const DF = JSON.parse(fs.readFileSync(path.join(DATA, 'produtos_df_09_11_calculados.json')));
const ns = S.nsku;
const dfBy = new Map(DF.map((d) => [ns(d.codigo), d]));
// Modelos citados (SGT-9820, MXT-0552, SGT-RESTORE…) — inclui os nomes dos químicos, que não têm número
const MODEL_RE = /\b((?:SGT|MXT|PWR|MOD)-[A-Z0-9]{2,}(?:[- ][A-Z0-9]+)?)\b/gi;
function models(s) {
  let t = S.dec(s); const out = new Set();
  t = t.replace(/\b(para|p\/)\s.*$/i, ''); // tudo depois de "para" é a máquina compatível, não o próprio produto
  for (const m of t.matchAll(MODEL_RE)) {
    const before = t.slice(Math.max(0, m.index - 14), m.index).toLowerCase();
    if (/(para|p\/|linha|serie|série|compat[ií]vel)\s*(a\s+)?$/.test(before)) continue;
    let mm = m[1].toUpperCase().replace(/ (TOOLS|CHEMICALS|SIGMA|\d+ML|\d+L)$/, '').replace(/-(110|127|220|380)V$/, '');
    if (/^(SGT|MXT|PWR|MOD)-(TOOLS?|CHEMICALS?)$/.test(mm)) continue;
    out.add(mm.split(' ')[0]);
  }
  return [...out];
}
const dfByModel = new Map();
for (const d of DF) for (const m of models(d.descricao_pdf || '')) { if (!dfByModel.has(m)) dfByModel.set(m, []); dfByModel.get(m).push(d); }
const tabela = (d) => +(d.valor_venda_40 * 1.1).toFixed(2);
const nameJac = (a, b) => S.jac(String(a).replace(/[–-]\s*(SGT TOOLS|SGT CHEMICALS|Sigma Tools).*$/i, ''), b);

// Escolhe, entre todos os candidatos, a linha da tabela que mais se parece com o produto
function resolve(p) {
  const v = V[p.id] || {};
  const own = [...new Set([...models(p.name), ...models(p.sku || ''), ...models(p.omie_code || '')])];
  const codeInName = (c) => new RegExp(`\\b0*${ns(c)}\\b`).test(p.name);
  // código próprio (9–10 dígitos) escrito no nome é a identidade do item: se não está na tabela, o item está fora dela
  const codesInName = (p.name.match(/\b0?\d{9}\b/g) || []);
  if (codesInName.length && !codesInName.some((c) => dfBy.has(ns(c)))) return null;
  const cand = new Map();
  const add = (d, via) => { if (d && !cand.has(d.codigo)) cand.set(d.codigo, { d, via }); };
  for (const c of codesInName) add(dfBy.get(ns(c)), 'nome');
  add(dfBy.get(ns(p.sku)), 'sku'); add(dfBy.get(ns(v.sigmaCodigo)), 'sigma'); add(dfBy.get(ns(p.omie_code)), 'omie_code');
  for (const m of own) for (const d of dfByModel.get(m) || []) add(d, 'modelo');
  if (!cand.size) return null;
  let best = null;
  for (const { d, via } of cand.values()) {
    const dm = models(d.descricao_pdf);
    const sc = nameJac(p.name, d.descricao_pdf) + (own.some((m) => dm.includes(m)) ? 0.5 : 0) + (ns(d.codigo) === ns(p.sku) ? 0.3 : 0) + (codeInName(d.codigo) ? 2 : 0) + (ns(d.codigo) === ns(v.sigmaCodigo) ? 0.15 : 0)
      - (!codeInName(d.codigo) && own.length && dm.length && !own.some((m) => dm.includes(m)) ? 0.4 : 0);
    if (!best || sc > best.score) best = { code: ns(d.codigo), via, score: +sc.toFixed(2), desc: d.descricao_pdf };
  }
  return best;
}

// números de medida/volume/quantidade (500ml × 1,5L, 6 × 10 peças): precisam bater para ser o mesmo produto
const sizes = (s) => [...new Set(S.toks(String(s).replace(/\b\d{9,10}\b/g, '').replace(/\b(SGT|MXT|PWR)-?[A-Z0-9-]+/gi, '').replace(/\b(110|127|220|380)\s?v\b/gi, '')).filter((t) => /\d/.test(t)))].sort().join(',');
// volume em ml (500ml, 1,5L, 3 Litros): volumes diferentes = produtos diferentes
const vol = (s) => { const m = S.dec(s).toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(ml|l|litros?)\b/); return m ? Math.round(parseFloat(m[1].replace(',', '.')) * (m[2] === 'ml' ? 1 : 1000)) : null; };
const ownM = (n) => models(n);
const score = (p) => (p.status === 'published' ? 1e6 : 0) + (p.omie_codigo_produto ? 1e5 : 0) + ((p.images || []).length * 1000) + Math.min(999, (p.description || '').length / 10);
const empty = (v) => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);

(async () => {
  const { rows } = await query(`SELECT * FROM products WHERE brand_id='brand_sigmatools'`);
  const MIN = 0.3; // abaixo disso o casamento com a tabela é duvidoso: não apaga nem unifica, vai para revisão
  const fora = []; const incertos = []; const naoSigma = []; const groups = new Map();
  // tem cara de Sigma: achado no site da Sigma, cita Sigma/SGT/MXT/PWR ou SKU no padrão de código Sigma
  const pareceSigma = (p) => Boolean((V[p.id] || {}).sigmaUrl) || /sigma|\bsgt|\bmxt|\bpwr/i.test(p.name) || /^0?(6|7)\d{8}$|^1[0-2]\d{7,8}$/.test(String(p.sku || '').trim());
  for (const p of rows) {
    const r = resolve(p);
    if (!r) { (pareceSigma(p) ? fora : naoSigma).push(p); continue; }
    if (r.score < MIN) { incertos.push({ id: p.id, status: p.status, nome: p.name, sku: p.sku, melhorTabela: `${r.code} ${r.desc}`, score: r.score }); continue; }
    if (!groups.has(r.code)) groups.set(r.code, []);
    groups.get(r.code).push({ p, r });
  }
  // duplicado = mesmo item da tabela E nome equivalente ao do que fica; o resto do grupo vai para revisão
  const unificar = []; const conflitos = [];
  for (const [code, g] of groups) {
    if (g.length < 2) continue;
    const ord = [...g].sort((a, b) => score(b.p) - score(a.p));
    const keep = ord[0];
    const same = ord.slice(1).filter(({ p }) => nameJac(p.name.replace(/\b\d{9,10}\b/g, ''), keep.p.name.replace(/\b\d{9,10}\b/g, '')) >= 0.5 && sizes(p.name) === sizes(keep.p.name)
      || (ownM(p.name).some((m) => ownM(keep.p.name).includes(m)) && !(vol(p.name) && vol(keep.p.name) && vol(p.name) !== vol(keep.p.name))));
    const other = ord.slice(1).filter((x) => !same.includes(x));
    if (same.length) unificar.push({ code, fica: { id: keep.p.id, status: keep.p.status, nome: keep.p.name, sku: keep.p.sku, via: keep.r.via }, apaga: same.map(({ p, r }) => ({ id: p.id, status: p.status, nome: p.name, sku: p.sku, via: r.via })) });
    if (other.length) conflitos.push({ code, tabela: keep.r.desc, itens: [keep, ...other].map(({ p }) => ({ id: p.id, status: p.status, nome: p.name, sku: p.sku })) });
  }
  const plano = {
    apagarForaTabela: fora.map((p) => ({ id: p.id, status: p.status, nome: p.name, sku: p.sku, omie: p.omie_codigo_produto || null })),
    unificar,
    naoSigmaMarcaErrada: naoSigma.map((p) => ({ id: p.id, status: p.status, nome: p.name, sku: p.sku })),
    revisarMesmoCodigoNomesDiferentes: conflitos, revisarCasamentoIncerto: incertos,
  };
  plano.resumo = {
    sigma: rows.length,
    foraTabela: fora.length, foraPublicados: fora.filter((p) => p.status === 'published').length, foraComOmie: fora.filter((p) => p.omie_codigo_produto).length,
    incertos: incertos.length, naoSigmaMarcaErrada: naoSigma.length, gruposCodigoIgualNomeDiferente: conflitos.length,
    gruposDuplicados: unificar.length, apagadosNaUnificacao: plano.unificar.reduce((s, u) => s + u.apaga.length, 0),
    publicadosApagadosNaUnificacao: plano.unificar.reduce((s, u) => s + u.apaga.filter((a) => a.status === 'published').length, 0),
  };
  fs.writeFileSync(path.join(DIR, 'limpeza_plano.json'), JSON.stringify(plano, null, 1));
  console.log(plano.resumo);
  if (!APPLY) process.exit(0);

  // ---------- APLICAR ----------
  fs.writeFileSync(path.join(DIR, `backup_limpeza_${Date.now()}.json`), JSON.stringify(rows));
  const byId = new Map(rows.map((p) => [p.id, p]));
  // grupos de uma tentativa anterior em que a cópia foi apagada mas a unificação não gravou: refaz a partir do backup
  const prevF = path.join(DIR, 'limpeza_plano_tentativa1.json');
  const backups = fs.readdirSync(DIR).filter((f) => /^backup_limpeza_\d+\.json$/.test(f)).sort();
  if (fs.existsSync(prevF) && backups.length > 1) {
    const old = new Map(JSON.parse(fs.readFileSync(path.join(DIR, backups[0]))).map((p) => [p.id, p]));
    for (const u of JSON.parse(fs.readFileSync(prevF)).unificar) {
      if (!byId.has(u.fica.id) || u.apaga.some((a) => byId.has(a.id)) || plano.unificar.some((x) => x.fica.id === u.fica.id)) continue;
      if (!u.apaga.every((a) => old.has(a.id))) continue;
      for (const a of u.apaga) byId.set(a.id, old.get(a.id));
      plano.unificar.push({ ...u, jaApagado: true });
    }
  }
  const merged = [];
  for (const u of plano.unificar) {
    const keep = byId.get(u.fica.id); const others = u.apaga.map((a) => byId.get(a.id));
    const set = {};
    for (const f of ['description', 'video_url', 'ean', 'specs', 'custom_tabs', 'weight', 'width', 'height', 'length', 'omie_codigo_produto', 'omie_product_id', 'omie_code', 'category_id']) {
      if (!(f in keep) || !empty(keep[f])) continue;
      const src = others.find((o) => !empty(o[f])); if (src) set[f] = src[f];
    }
    const keepSigmaImgs = (keep.images || []).some((x) => /\/sigma-/.test(x));
    const bestImg = [...others].sort((a, b) => (b.images || []).length - (a.images || []).length)[0];
    if (!keepSigmaImgs && bestImg && ((bestImg.images || []).some((x) => /\/sigma-/.test(x)) || (bestImg.images || []).length > (keep.images || []).length)) { set.images = bestImg.images; set.image = bestImg.image; }
    const att = [...(keep.attachments || [])]; const seen = new Set(att.map((a) => (a.title || a.name || '').toLowerCase()));
    for (const o of others) for (const a of o.attachments || []) { const t = (a.title || a.name || '').toLowerCase(); if (!seen.has(t)) { seen.add(t); att.push(a); } }
    if (att.length !== (keep.attachments || []).length) set.attachments = att;
    if ('tags' in keep) { const tags = [...new Set([...(keep.tags || []), ...others.flatMap((o) => o.tags || [])])]; if (tags.length !== (keep.tags || []).length) set.tags = tags; }
    if (others.some((o) => o.status === 'published') && keep.status !== 'published') set.status = 'published';
    const d = dfBy.get(u.code);
    if (d) {
      set.sku = d.codigo;
      const np = Math.max(+keep.price || 0, ...others.map((o) => +o.price || 0), tabela(d)); // nunca desce
      if (np > (+keep.price || 0)) { set.price = np; if ('preco_venda' in keep) set.preco_venda = np; if ('price_source' in keep) set.price_source = 'sigma_df_09_11'; }
    }
    const ids = u.apaga.map((a) => a.id);
    // SKU da tabela já usado por outro produto fora do grupo: não troca (índice único marca+sku)
    if (set.sku) {
      const c = await query(`SELECT id FROM products WHERE brand_id=$1 AND lower(trim(sku))=lower(trim($2)) AND id <> ALL($3)`, [keep.brand_id, set.sku, [keep.id, ...ids]]);
      if (c.rows.length) delete set.sku;
    }
    const keys = Object.keys(set).filter((k) => k in keep);
    const JSONB = new Set(['images', 'specs', 'attachments', 'custom_tabs', 'tags']);
    try {
      // apaga as cópias antes de mexer no que fica (índices únicos de sku e omie_product_id)
      if (!u.jaApagado) await query('DELETE FROM products WHERE id = ANY($1)', [ids]);
      if (keys.length) {
        await query(`UPDATE products SET ${keys.map((k, j) => `${k}=$${j + 2}${JSONB.has(k) ? '::jsonb' : ''}`).join(', ')}, updated_at=NOW() WHERE id=$1`,
          [keep.id, ...keys.map((k) => (JSONB.has(k) && typeof set[k] !== 'string' ? JSON.stringify(set[k]) : set[k]))]);
      }
      merged.push({ fica: keep.id, apagados: ids, campos: keys });
    } catch (e) { console.error('FALHA unificação', keep.id, e.message); merged.push({ fica: keep.id, apagados: ids, falha: e.message }); }
  }
  const r = await query('DELETE FROM products WHERE id = ANY($1)', [fora.map((p) => p.id)]);
  // espelho local athena-db.json
  const gone = new Set([...fora.map((p) => p.id), ...merged.flatMap((m) => m.apagados)]);
  for (const f of [path.join(DATA, 'athena-db.json'), path.resolve(__dirname, '../athena-db.json')]) {
    if (!fs.existsSync(f)) continue;
    const db = JSON.parse(fs.readFileSync(f)); if (Array.isArray(db.products)) { db.products = db.products.filter((p) => !gone.has(p.id)); fs.writeFileSync(f, JSON.stringify(db, null, 2)); }
  }
  fs.writeFileSync(path.join(DIR, 'limpeza_aplicada.json'), JSON.stringify({ apagadosForaTabela: r.rowCount, unificados: merged }, null, 1));
  console.log({ apagadosForaTabela: r.rowCount, gruposUnificados: merged.length, apagadosNaUnificacao: merged.reduce((s, m) => s + m.apagados.length, 0) });
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
