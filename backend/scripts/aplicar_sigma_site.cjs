/**
 * aplicar_sigma_site.cjs — aplica o resultado de vistoria_sigma_site.cjs (página oficial da Sigma como fonte):
 *   • SKU → código do produto na página da Sigma (só casos seguros: sem conflito e preço compatível)
 *   • fotos → galeria da página (copiadas para o R2)
 *   • arquivos → botões Informativo/Manual/Vista Explodida/... (PDFs copiados para o R2; ignora PDF de outro modelo)
 *   • vídeo → 1º vídeo da página, se o produto não tiver
 *   • EAN, se vazio
 *   • preço: quando o SKU muda, sobe para a tabela (lista+IPI+ST)×1,10×1,40 se estiver abaixo (nunca desce)
 *   • Omie: se o vínculo atual aponta para outro produto, aponta para o código certo (ou desfaz)
 * Backup completo antes. Retomável. Uso: node backend/scripts/aplicar_sigma_site.cjs [--apply] [--limit=N] [--only=id,...]
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { query } = require('../services/db');
const { uploadToR2 } = require('../r2Service');
const S = require('./sigma_site.cjs');

const APPLY = process.argv.includes('--apply');
const LIMIT = +((process.argv.find((a) => a.startsWith('--limit=')) || '').slice(8) || 0);
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const DATA = path.resolve(__dirname, '../data');
const DIR = path.join(DATA, 'vistoria', '2026-12-09');
const V = JSON.parse(fs.readFileSync(path.join(DIR, 'sigma_site.json')));
const DONE_F = path.join(DIR, 'aplicado_sigma_site.json');
const done = fs.existsSync(DONE_F) ? JSON.parse(fs.readFileSync(DONE_F)) : {};
const DF = JSON.parse(fs.readFileSync(path.join(DATA, 'produtos_df_09_11_calculados.json')));
const OMIE = JSON.parse(fs.readFileSync(path.join(DATA, 'omie_live_products.json')));
const CANON = 'https://pub-fd5d45a1dd144e14aa81b6a686385df9.r2.dev';
const canon = (u) => u.replace(/^https:\/\/images\.athenaconsultoria\.com\.br/, CANON);
const ns = S.nsku;
const isNum = (s) => /^\d{6,11}$/.test(String(s || '').trim());
const dfBy = new Map(DF.map((d) => [ns(d.codigo), d]));
const tabela = (c) => { const d = dfBy.get(ns(c)); return d ? +(d.valor_venda_40 * 1.1).toFixed(2) : null; };
const omieByCode = new Map(OMIE.filter((o) => o.codigo).map((o) => [ns(o.codigo), o]));
const omieById = new Map(OMIE.map((o) => [String(o.codigo_produto), o]));
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const MAX_IMGS = 15;

// Classificação (mesma regra da revisão): seguro = sem conflito de código e preço compatível
const all = Object.values(V);
const tgtCount = {}; for (const r of all) if (r.skuDiverge && r.sigmaCodigo) tgtCount[ns(r.sigmaCodigo)] = (tgtCount[ns(r.sigmaCodigo)] || 0) + 1;
const usedBy = new Map(all.map((r) => [ns(r.sku), r.id]));
function classify(r) {
  if (!r.sigmaUrl) return 'nao_achado';
  if (/incompat/.test(r.aviso || '')) return 'preco_incompativel';
  if (r.skuDiverge) {
    const t = ns(r.sigmaCodigo);
    if (tgtCount[t] > 1 || (usedBy.has(t) && usedBy.get(t) !== r.id)) return 'conflito_codigo';
    const how = (r.como || '').split(' ')[0];
    if (isNum(r.sku) && how === 'nome') return 'sku_numerico_vs_nome'; // nome pode ser variação (tamanho/cor): não trocar
  }
  return 'seguro';
}

(async () => {
  let todo = all.filter((r) => classify(r) === 'seguro' && !done[r.id]);
  if (ONLY.length) todo = all.filter((r) => ONLY.includes(r.id));
  if (LIMIT) todo = todo.slice(0, LIMIT);
  const cls = {}; for (const r of all) { const k = classify(r); cls[k] = (cls[k] || 0) + 1; }
  console.log('classificação:', cls, '| a aplicar agora:', todo.length);

  // Lista de revisão manual
  const manual = all.filter((r) => classify(r) !== 'seguro');
  const cols = ['motivo', 'status', 'id', 'nome', 'sku', 'sigmaCodigo', 'sigmaNome', 'sigmaUrl', 'como', 'aviso', 'preco', 'precoTabela'];
  fs.writeFileSync(path.join(DIR, 'sigma_site_revisao_manual.csv'), '﻿' + [cols, ...manual.sort((a, b) => classify(a).localeCompare(classify(b))).map((r) => [classify(r), ...cols.slice(1).map((c) => r[c])])]
    .map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n'));

  const { rows } = await query('SELECT * FROM products WHERE id = ANY($1)', [todo.map((r) => r.id)]);
  const byId = new Map(rows.map((p) => [p.id, p]));
  if (APPLY) fs.writeFileSync(path.join(DIR, `backup_aplicar_sigma_site_${Date.now()}.json`), JSON.stringify(rows));

  let i = 0, ok = 0, fail = 0;
  const log = [];
  const worker = async () => {
    while (i < todo.length) {
      const r = todo[i++]; const p = byId.get(r.id); if (!p) continue;
      const ch = { id: p.id, nome: p.name };
      const set = {};
      const code = r.sigmaCodigo;
      // SKU / Omie
      if (r.skuDiverge) {
        set.sku = code; ch.sku = `${p.sku} → ${code}`;
        const curOmie = omieById.get(String(p.omie_codigo_produto || p.omie_product_id || ''));
        // vínculo atual é válido se o item do Omie é o código certo, cita o modelo do produto,
        // ou tem como código o próprio SKU antigo (Omie cadastrou alguns Sigma pelo código do modelo, ex.: SGT-6100-220V)
        const curOk = curOmie && (ns(curOmie.codigo) === ns(code) || ns(curOmie.codigo) === ns(p.sku) || S.ownModels(p.name).some((m) => S.hasModel(curOmie.descricao, m)));
        if (curOmie && ns(curOmie.codigo) === ns(p.sku) && ns(curOmie.codigo) !== ns(code)) ch.verificarOmie = `Omie ${curOmie.codigo} "${curOmie.descricao}" mantido`;
        if (!curOk) {
          const o = omieByCode.get(ns(code));
          set.omie_code = code; set.omie_codigo_produto = o ? o.codigo_produto : null; set.omie_product_id = o ? String(o.codigo_produto) : null;
          ch.omie = `${p.omie_codigo_produto || '-'} (${curOmie ? curOmie.codigo : 'sem'}) → ${o ? o.codigo_produto : 'sem vínculo'}`;
        } else if (!isNum(p.omie_code) || ns(p.omie_code) !== ns(curOmie.codigo)) { set.omie_code = curOmie.codigo; }
        const t = tabela(code);
        if (t && !(+p.price >= t)) { set.price = t; set.preco_venda = t; set.price_source = 'sigma_df_09_11'; ch.preco = `${p.price} → ${t}`; }
      }
      if (r.ean && !p.ean) set.ean = r.ean;
      if (!p.video_url && (r.videosSigma || []).length) { set.video_url = `https://www.youtube.com/watch?v=${r.videosSigma[0]}`; ch.video = set.video_url; }
      const imgs = (r.fotosSigma || []).slice(0, MAX_IMGS);
      const outro = new Set(r.arquivosDeOutroModelo || []);
      const files = (r.arquivosSigma || []).filter((f) => !outro.has(f.url));
      const haveFile = new Set((p.attachments || []).map((a) => (a.title || a.name || '').toLowerCase()));
      const newFiles = files.filter((f) => !haveFile.has(f.title.toLowerCase()));
      ch.fotos = `${(p.images || []).length} → ${imgs.length}`; ch.arquivos = newFiles.map((f) => f.title).join(', ');
      if (!APPLY) { log.push(ch); continue; }
      try {
        if (imgs.length) {
          const urls = [];
          for (const [k, src] of imgs.entries()) {
            const res = await fetch(src, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(60000) }).catch(() => null);
            if (!res || !res.ok) continue;
            const up = await uploadToR2({ file: Buffer.from(await res.arrayBuffer()), folder: 'athena_produtos', filename: `sigma-${slug(code)}-${k ? 'detalhe-' + k : 'principal'}.jpg` });
            urls.push(canon(up.url));
          }
          if (urls.length) { set.image = urls[0]; set.images = JSON.stringify(urls); }
        }
        if (newFiles.length) {
          const att = [...(p.attachments || [])];
          for (const f of newFiles) {
            const res = await fetch(f.url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(90000) }).catch(() => null);
            if (!res || !res.ok) continue;
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.subarray(0, 5).toString('ascii') !== '%PDF-') continue;
            const fname = `sigma-${slug(code)}-${slug(f.title)}.pdf`;
            if (buf.length > 25 * 1024 * 1024) { ch.arquivoGrandeIgnorado = (ch.arquivoGrandeIgnorado ? ch.arquivoGrandeIgnorado + ', ' : '') + `${f.title} (${(buf.length / 1048576).toFixed(0)} MB) ${f.url}`; continue; } // limite do r2Service
            const up = await uploadToR2({ file: buf, folder: 'documentos', filename: fname });
            att.push({ id: `att_${Date.now()}_${att.length}`, title: f.title, name: f.title, url: canon(up.url), fileName: fname, fileSize: 'PDF' });
          }
          set.attachments = JSON.stringify(att);
        }
        const keys = Object.keys(set);
        if (keys.length) {
          const json = new Set(['images', 'attachments']);
          await query(`UPDATE products SET ${keys.map((k, j) => `${k}=$${j + 2}${json.has(k) ? '::jsonb' : ''}`).join(', ')}, updated_at=NOW() WHERE id=$1`, [p.id, ...keys.map((k) => set[k])]);
        }
        done[p.id] = ch; fs.writeFileSync(DONE_F, JSON.stringify(done, null, 1));
        ok++; if (ok % 10 === 0) console.log(`OK ${ok}/${todo.length}`);
      } catch (e) { fail++; console.error('FALHA', p.id, e.message); }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (!APPLY) {
    fs.writeFileSync(path.join(DIR, 'aplicar_sigma_site_simulacao.json'), JSON.stringify(log, null, 1));
    const s = { trocaSku: log.filter((x) => x.sku).length, mudaOmie: log.filter((x) => x.omie).length, sobePreco: log.filter((x) => x.preco).length, ganhaVideo: log.filter((x) => x.video).length, ganhaArquivo: log.filter((x) => x.arquivos).length };
    console.log('simulação:', s);
  } else console.log({ ok, fail });
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
