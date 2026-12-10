#!/usr/bin/env node
/**
 * Junta rascunhos Sigma em produtos com opções, a partir da planilha que o Yago preencheu
 * (backend/data/vistoria/2026-12-10/itens_nao_encontrados.csv, coluna "Links referencia").
 *
 *   • G: grupos com o mesmo link → um produto com opções (o "base" fica, os outros viram opção e são apagados)
 *   • P: peça/versão com o link de um produto já publicado → vira opção dele
 *   • S: item sozinho → fotos/arquivos/vídeo da página da Sigma, texto e publicação
 *
 * Conteúdo (nomes, rótulos, textos) em data/vistoria/2026-12-10/opcoes_conteudo.cjs.
 * Preço de cada opção = maior entre o atual e a tabela DF 09_11 (nunca desce).
 * Cada opção guarda o código Omie do rascunho apagado, para o webhook continuar achando o item.
 *
 * Uso: node scripts/aplicar_opcoes_sigma.cjs            (simula)
 *      node scripts/aplicar_opcoes_sigma.cjs --apply    (grava, com backup)
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { query, getPool } = require('../services/db');
const S = require('./sigma_site.cjs');

const APPLY = process.argv.includes('--apply');
const DIR = path.join(__dirname, '../data/vistoria/2026-12-10');
const BASE_URL = 'https://www.sigmatools.com.br/produto/';
const CANON = 'https://pub-fd5d45a1dd144e14aa81b6a686385df9.r2.dev';
const canon = (u) => u.replace(/^https:\/\/images\.athenaconsultoria\.com\.br/, CANON);
const MAX_IMGS = 15;
const { G, P, S: SOZINHOS, GAR } = require(path.join(DIR, 'opcoes_conteudo.cjs'));

// Itens com link que o Yago mandou deixar como rascunho, ou que dependem de conferência.
const MANTER_RASCUNHO = new Set([
  'prod_omie_11878362711', // Interface 6" 8 furos – Yago: rascunho
  'prod_omie_11878415013', // Carrinho para balde – Yago: rascunho
  'prod_omie_11878427750', // Carregador SGT 7140 – junto com baterias/carregadores (rascunho)
  'prod_omie_11878429337', 'prod_omie_11878429261', 'prod_omie_11878429288', // peças SGT-1615: publicado está com preço/Omie de peça
  'prod_omie_11878362850', // Kit boinas Nano 36 pç: publicado SGT-8101 com preço fora da tabela
  'prod_omie_11878333969', // SGT-4150: publicado SGT-4150-01 com preço da 4150
  'prod_omie_11878247885', // SGT-7504: publicado ligado a outro código Omie
  'prod_omie_11878362661', // Suporte 3" – página é da politriz SGT-5110 (sem produto)
  'prod_omie_11878530069', // Bico rolamentado – página é do tornador Storm (sem produto)
  'prod_omie_11878394168', // Kit 3 escovas MÉDIAS – link é do kit de escovas macias
  'prod_omie_11878393927', // Kit 3 pincéis Red&Shine – link é de outro kit
  'prod_omie_11878427128', // Engate SME-40 – link é de outro código
  'prod_omie_11878362511', // Disco multifuros – medida diverge (5" na tabela, 6" no nome)
  'prod_omie_11878333581', // Kit reparo 9 peças – base da página tem preço de refil, conferir
]);
// Rascunhos duplicados: já são opção de cor de um produto publicado.
const DUPLICADOS = {
  prod_omie_11878337502: 'prod_1790872591688', prod_omie_11878337504: 'prod_1790872591688', prod_omie_11876443917: 'prod_1790872591688',
  prod_omie_11878415009: 'prod_1790796027537', prod_omie_11878415011: 'prod_1790796027537',
};
const COR_LINK = {
  1205100601: 'carrinho-de-ferramentas-6-gavetas/', 1205100602: 'carrinho-de-ferramentas-6-gavetas-azul/', 1205100604: 'carrinho-de-ferramentas-6-gavetas-cinza/',
  1205100621: 'carrinho-de-ferramentas-7-gavetas-vermelho/', 1205100624: 'carrinho-de-ferramentas-7-gavetas-cinza/',
};

const ns = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
const slugify = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const slugFile = (s) => slugify(s).slice(0, 60);
const money = (n) => Math.round(Number(n) * 100) / 100;
function parseCsv(t) { const rows = []; let row = [], f = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; } if (f || row.length) { row.push(f); rows.push(row); } return rows; }

const tabRaw = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/produtos_df_09_11_calculados.json'), 'utf8'));
const TAB = new Map((Array.isArray(tabRaw) ? tabRaw : tabRaw.produtos || Object.values(tabRaw)).map((x) => [ns(x.codigo), x]));
const tabela = (code) => { const x = TAB.get(ns(code)); return x ? money(x.valor_venda_40 * 1.1) : null; };
// "CHAVE FIXA SGT 8X9MM" → "8x9 mm"
const medida = (code) => { const m = String(TAB.get(ns(code))?.descricao_pdf || '').match(/(\d+X\d+|\d+)MM\s*$/i); return m ? `${m[1].toLowerCase()} mm` : null; };
const sortKey = (label) => parseFloat(String(label).replace(',', '.')) || 0;

const pages = new Map();
async function page(link) { if (!link) return null; if (!pages.has(link)) pages.set(link, await S.readPage(BASE_URL + link)); return pages.get(link); }

async function fetchBuf(url, ms) { const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(ms) }).catch(() => null); return r && r.ok ? Buffer.from(await r.arrayBuffer()) : null; }
async function uploadImages(pg, code) {
  const { uploadToR2 } = require('../r2Service');
  const urls = [];
  for (const [k, src] of (pg.images || []).slice(0, MAX_IMGS).entries()) {
    const buf = await fetchBuf(src, 60000); if (!buf) continue;
    const up = await uploadToR2({ file: buf, folder: 'athena_produtos', filename: `sigma-${slugFile(code)}-${k ? 'detalhe-' + k : 'principal'}.jpg` });
    urls.push(canon(up.url));
  }
  return urls;
}
async function uploadFiles(pg, code, current) {
  const { uploadToR2 } = require('../r2Service');
  const att = [...(current || [])].filter((a) => a && (a.url || a.file_url));
  const have = new Set(att.map((a) => (a.title || a.name || '').toLowerCase()));
  const grandes = [];
  for (const f of pg.files || []) {
    if (have.has(f.title.toLowerCase())) continue;
    const buf = await fetchBuf(f.url, 90000); if (!buf || buf.subarray(0, 5).toString('ascii') !== '%PDF-') continue;
    if (buf.length > 25 * 1024 * 1024) { grandes.push(`${f.title} ${f.url}`); continue; }
    const fname = `sigma-${slugFile(code)}-${slugFile(f.title)}.pdf`;
    const up = await uploadToR2({ file: buf, folder: 'documentos', filename: fname });
    att.push({ id: `att_${Date.now()}_${att.length}`, title: f.title, name: f.title, url: canon(up.url), fileName: fname, fileSize: 'PDF' });
    have.add(f.title.toLowerCase());
  }
  return { att, grandes };
}

function variant(p, label, extra = {}) {
  const code = p.sku;
  const t = tabela(code);
  return {
    id: `var_${slugFile(code)}`, name: label, sku: code, omieCode: code, omieProductId: p.omie_product_id ? Number(p.omie_product_id) : null,
    ean: p.ean || null, colorHex: '', price: money(Math.max(Number(p.price) || 0, t || 0)), image: '', stockQty: '',
    statusControl: 'auto', isManualForce: false, isActive: true, showInCatalog: true, ...extra,
  };
}
const tabs = (g) => [
  { id: 'tab_dif', title: 'Diferenciais', content: g.dif },
  { id: 'tab_app', title: 'Aplicações', content: g.app },
  { id: 'tab_gar', title: 'Garantia & Suporte', content: GAR },
];

(async () => {
  const csv = parseCsv(fs.readFileSync(path.join(DIR, 'itens_nao_encontrados.csv'), 'utf8').replace(/^﻿/, '')).slice(1).filter((r) => r[1]);
  const csvIds = new Set(csv.map((r) => r[1]));
  const { rows } = await query(`SELECT * FROM products`);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const slugs = new Map(rows.map((r) => [r.slug, r.id]));
  const linkOf = (r) => r[7].trim().replace(BASE_URL, '');
  // membros da planilha por código
  const csvBySku = new Map(csv.filter((r) => !MANTER_RASCUNHO.has(r[1]) && !DUPLICADOS[r[1]]).map((r) => [ns(byId.get(r[1])?.sku), byId.get(r[1])]));

  const plan = [];
  const problemas = [];
  const tocados = new Set();
  const uniqueSlug = (name, selfId) => { let s = slugify(name), i = 2; while (slugs.has(s) && slugs.get(s) !== selfId) s = `${slugify(name)}-${i++}`; return s; };

  // ── G
  for (const g of G) {
    const base = byId.get(g.base);
    if (!base) { problemas.push(`${g.key}: base ${g.base} não existe`); continue; }
    let membros;
    if (g.cores) membros = Object.keys(g.opts).map((c) => csvBySku.get(ns(c)) || (ns(base.sku) === ns(c) ? base : null));
    else membros = csv.filter((r) => linkOf(r) === g.link && !MANTER_RASCUNHO.has(r[1]) && !DUPLICADOS[r[1]]).map((r) => byId.get(r[1]));
    if (!membros.some((m) => m && m.id === base.id)) membros.unshift(base);
    if (membros.some((m) => !m)) { problemas.push(`${g.key}: membro não achado`); continue; }
    const vars = [];
    for (const m of membros) {
      const label = (g.opts && g.opts[Object.keys(g.opts).find((c) => ns(c) === ns(m.sku))]) || (!g.opts && medida(m.sku));
      if (!label) { problemas.push(`${g.key}: sem rótulo para ${m.sku} (${m.id})`); continue; }
      if (m.brand_id !== 'brand_sigmatools' && !g.cores) problemas.push(`${g.key}: ${m.id} está na marca ${m.brand_id}`);
      vars.push(variant(m, label, g.cores ? { colorLink: COR_LINK[ns(m.sku)] } : {}));
    }
    if (g.opts) vars.sort((a, b) => Object.keys(g.opts).findIndex((c) => ns(c) === ns(a.sku)) - Object.keys(g.opts).findIndex((c) => ns(c) === ns(b.sku)));
    else vars.sort((a, b) => sortKey(a.name) - sortKey(b.name));
    membros.forEach((m) => tocados.add(m.id));
    plan.push({ tipo: 'G', g, base, apagar: membros.filter((m) => m.id !== base.id), vars });
  }
  // ── P
  for (const p of P) {
    const base = byId.get(p.base);
    const membros = Object.keys(p.opts).map((c) => csvBySku.get(ns(c)));
    if (!base || base.status !== 'published' || membros.some((m) => !m)) { problemas.push(`${p.key}: base ou membro faltando`); continue; }
    if ((base.variants || []).length) { problemas.push(`${p.key}: publicado já tem opções, não mexo`); continue; }
    const vars = [variant(base, p.baseLabel, { price: money(base.price) }), ...membros.map((m) => variant(m, p.opts[Object.keys(p.opts).find((c) => ns(c) === ns(m.sku))]))];
    membros.forEach((m) => tocados.add(m.id));
    plan.push({ tipo: 'P', g: p, base, apagar: membros, vars });
  }
  // ── S
  for (const s of SOZINHOS) {
    const p = byId.get(s.id);
    if (!p) { problemas.push(`${s.key}: não existe`); continue; }
    tocados.add(p.id);
    plan.push({ tipo: 'S', g: s, base: p, apagar: [], vars: null });
  }
  // ── Duplicados
  for (const [id, pubId] of Object.entries(DUPLICADOS)) { if (byId.get(id)) { tocados.add(id); plan.push({ tipo: 'D', base: byId.get(pubId), apagar: [byId.get(id)], vars: null, g: { key: 'duplicado' } }); } }

  // Planilha: linhas com link que não entraram em nenhum plano
  const semPlano = csv.filter((r) => /^https?:/.test(r[7].trim()) && !tocados.has(r[1]) && !MANTER_RASCUNHO.has(r[1]));
  for (const r of semPlano) problemas.push(`sem plano: ${r[1]} ${r[3]}`);

  // Referências a produtos que serão apagados
  const apagarIds = plan.flatMap((x) => x.apagar.map((m) => m.id));
  const refs = rows.filter((r) => [...(r.compatible_product_ids || []), ...(r.recommended_product_ids || [])].some((id) => apagarIds.includes(id)));
  for (const r of refs) problemas.push(`referência: ${r.id} aponta para um rascunho que será apagado`);

  // Relatório
  const linhas = [['tipo', 'grupo', 'produto que fica', 'nome final', 'opção', 'sku', 'preço', 'apagado (id)']];
  for (const x of plan) {
    const nome = x.g.name || x.base.name;
    if (x.vars) for (const v of x.vars) linhas.push([x.tipo, x.g.key, x.base.id, nome, v.name, v.sku, v.price, x.apagar.find((m) => m.sku === v.sku)?.id || '']);
    else if (x.tipo === 'S') linhas.push(['S', x.g.key, x.base.id, nome, '', x.base.sku, money(Math.max(+x.base.price, tabela(x.base.sku) || 0)), '']);
    else linhas.push(['D', 'duplicado', x.base.id, x.base.name, '', x.apagar[0].sku, '', x.apagar[0].id]);
  }
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  fs.writeFileSync(path.join(DIR, 'opcoes_simulacao.csv'), '﻿' + linhas.map((l) => l.map(esc).join(',')).join('\n'));
  console.log(JSON.stringify({
    gruposComOpcoes: plan.filter((x) => x.tipo === 'G').length, opcoesEmPublicados: plan.filter((x) => x.tipo === 'P').length,
    sozinhos: plan.filter((x) => x.tipo === 'S').length, duplicados: plan.filter((x) => x.tipo === 'D').length,
    rascunhosApagados: apagarIds.length, problemas,
  }, null, 1));
  if (problemas.length) { console.log('Há problemas: nada foi gravado.'); process.exit(APPLY ? 1 : 0); }
  if (!APPLY) { console.log('Simulação: opcoes_simulacao.csv. Rode com --apply para gravar.'); process.exit(0); }

  // ── Backup
  const backupIds = [...new Set([...plan.map((x) => x.base.id), ...apagarIds])];
  const bk = path.join(DIR, `backup_opcoes_sigma_${Date.now()}.json`);
  fs.writeFileSync(bk, JSON.stringify(rows.filter((r) => backupIds.includes(r.id)), null, 1));
  console.log('backup:', bk);

  const feitos = [];
  const avisos = [];
  for (const x of plan) {
    const { g, base } = x;
    const set = {};
    try {
      if (x.tipo === 'G' || x.tipo === 'S') {
        if (g.name) {
          Object.assign(set, { name: g.name, slug: base.status === 'published' ? base.slug : uniqueSlug(g.name, base.id), description: g.description, specs: JSON.stringify(g.specs), custom_tabs: JSON.stringify(tabs(g)), tags: JSON.stringify(g.tags), alt_text: `${g.name} Athena Soluções Automotivas` });
          slugs.set(set.slug, base.id);
        }
        if (base.status !== 'published' || x.tipo === 'S') {
          const link = g.link || (g.cores ? COR_LINK[ns(base.sku)] : null);
          const pg = await page(link);
          if (!pg || !(pg.images || []).length) throw new Error(`página sem fotos: ${link}`);
          const imgs = await uploadImages(pg, base.sku);
          if (!imgs.length) throw new Error('nenhuma foto baixada');
          set.image = imgs[0]; set.images = JSON.stringify(imgs);
          const { att, grandes } = await uploadFiles(pg, base.sku, base.attachments);
          set.attachments = JSON.stringify(att);
          if (grandes.length) avisos.push(`${g.key}: PDF grande não copiado: ${grandes.join('; ')}`);
          if (!base.video_url && (pg.videos || []).length) set.video_url = `https://www.youtube.com/watch?v=${pg.videos[0]}`;
          if (g.marca || g.cores) set.brand_id = 'brand_sigmatools';
          set.status = 'published';
        }
      }
      if (x.vars) {
        if (g.cores) for (const v of x.vars) { const pg = await page(v.colorLink); const up = pg && pg.images.length ? await uploadImages({ images: pg.images.slice(0, 1) }, v.sku + '-cor') : []; v.image = up[0] || ''; delete v.colorLink; }
        set.variants = JSON.stringify(x.vars);
        if (x.tipo === 'G' && base.status !== 'published') { const min = Math.min(...x.vars.map((v) => v.price)); set.price = min; set.preco_venda = min; set.price_source = 'sigma_df_09_11'; }
      } else if (x.tipo === 'S') {
        const t = tabela(base.sku);
        if (t && !(+base.price >= t)) { set.price = t; set.preco_venda = t; set.price_source = 'sigma_df_09_11'; }
      }
      if (x.tipo === 'D') {
        // garante o código Omie na opção de cor do publicado antes de apagar o rascunho
        const d = x.apagar[0];
        const vs = (base.variants || []).map((v) => (ns(v.sku) === ns(d.sku) && !v.omieProductId && d.omie_product_id ? { ...v, omieProductId: Number(d.omie_product_id) } : v));
        set.variants = JSON.stringify(vs);
        base.variants = vs;
      }
      const json = new Set(['images', 'attachments', 'specs', 'custom_tabs', 'tags', 'variants']);
      const keys = Object.keys(set);
      const client = await getPool().connect();
      try {
        await client.query('BEGIN');
        if (keys.length) await client.query(`UPDATE products SET ${keys.map((k, j) => `${k}=$${j + 2}${json.has(k) ? '::jsonb' : ''}`).join(', ')}, updated_at=NOW() WHERE id=$1`, [base.id, ...keys.map((k) => set[k])]);
        if (x.apagar.length) await client.query(`DELETE FROM products WHERE id = ANY($1) AND status <> 'published'`, [x.apagar.map((m) => m.id)]);
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
      feitos.push({ key: g.key, base: base.id, publicado: x.tipo !== 'D', apagados: x.apagar.map((m) => m.id) });
      process.stdout.write('.');
    } catch (e) { avisos.push(`${g.key} (${base.id}): ${e.message}`); }
  }
  fs.writeFileSync(path.join(DIR, 'opcoes_aplicado.json'), JSON.stringify({ feitos, avisos }, null, 1));
  console.log(`\nfeitos ${feitos.length}/${plan.length}`, avisos.length ? avisos : '');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
