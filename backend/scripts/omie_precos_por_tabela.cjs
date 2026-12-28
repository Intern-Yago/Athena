#!/usr/bin/env node
/*
 * Corrige o valor_unitario no Omie de TODOS os itens que dá para identificar com certeza numa tabela oficial
 * (ordem do Yago, 10/12/2026), sem interferir em outro produto do site.
 *
 * Identidade (certeza):
 *   Sigma — código do Omie = código da DF 09_11, ou a descrição do Omie traz UM código da DF e o código do Omie é o modelo
 *           (SGT-xxxx) que aparece no começo da descrição daquela linha. Preço = valor_venda_40 × 1,10.
 *   Delta — código DT-XXX01 = código XXX-01 da lista PMA. Preço = PMA.
 *   EAATA — descrição do Omie igual (normalizada) a uma linha da tabela OUT-26. Preço = FORA SP CNPJ com IE à vista.
 *
 * Segurança no site: para cada item, roda a MESMA busca do webhook do Omie (findMatchingAthenaProduct, só leitura).
 *   - casou com o produto/opção certo do site e o preço do site já é igual ao novo → seguro (o webhook não muda nada)
 *   - qualquer outro resultado (outro produto, casamento incerto, sem produto → criaria rascunho) → NÃO altera.
 *
 * Simula por padrão. --apply grava no Omie e confere em lote (ListarProdutos).
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const axios = require('axios');
const { query, getPool } = require('../services/db');
const { findMatchingAthenaProduct } = require('../services/omieWebhookService');

const APPLY = process.argv.includes('--apply');
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-10');
const URL = 'https://app.omie.com.br/api/v1/geral/produtos/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const norm = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
const key = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&AMP;|&QUOT;|&AMP,QUOT,/g, '').replace(/[^A-Z0-9]/g, '');

async function omie(call, param) {
  for (let t = 1; t <= 3; t++) {
    try {
      const { data } = await axios.post(URL, { call, app_key: process.env.OMIE_APP_KEY, app_secret: process.env.OMIE_APP_SECRET, param: [param] }, { timeout: 60000 });
      if (data && data.faultstring) throw new Error(data.faultstring);
      return data;
    } catch (e) { if (t === 3) throw new Error(e.response?.data?.faultstring || e.message); await sleep(3000 * t); }
  }
}
async function listar() {
  const todos = [];
  for (let pagina = 1; ; pagina++) {
    const d = await omie('ListarProdutos', { pagina, registros_por_pagina: 500, apenas_importado_api: 'N', filtrar_apenas_omiepdv: 'N' });
    todos.push(...(d.produto_servico_cadastro || []));
    if (pagina >= (d.total_de_paginas || 1)) break;
    await sleep(1500);
  }
  return todos;
}

// ---------- tabelas ----------
const df = require('../data/produtos_df_09_11_calculados.json');
const T = new Map(df.map((p) => [norm(p.codigo), { codigo: p.codigo, desc: String(p.descricao_pdf || ''), preco: r2(p.valor_venda_40 * 1.1) }]));
const modeloDaLinha = (desc) => { const m = desc.toUpperCase().match(/^((?:SGT|MXT|RNT)[\s-]?[A-Z0-9]+(?:-[A-Z]{1,3}(?=\s))?)/); return m ? key(m[1]) : null; };
const delta = JSON.parse(fs.readFileSync(path.join(DIR, 'tabela_delta_pma_05_10_26.json'), 'utf8'));
const eaata = JSON.parse(fs.readFileSync(path.join(DIR, 'tabela_eaata_out26_fora_sp_cnpj.json'), 'utf8'));
const eaataPorNome = new Map();
for (const e of eaata) { const k = key(e.nome); eaataPorNome.set(k, eaataPorNome.has(k) ? null : e); } // nome repetido = ambíguo

// Revisados à mão (10/12/2026): nome do Omie não confere com a linha da tabela, ou cita outro código.
const EXCLUIR = new Map([
  ['0613010001', 'descrição do Omie cita outro código (699930023) e o preço cairia de 743,62 para 31,19'],
  ['0699990107', 'Omie diz KIT FUNIL ARREFECIMENTO; a linha da tabela é KIT FUNIL ÓLEO DE MOTOR'],
]);

function identidade(o) {
  const cod = String(o.codigo || '').trim();
  if (EXCLUIR.has(cod)) return null;
  // Sigma por código
  if (/^\d{8,}$/.test(cod) && T.has(norm(cod))) return { marca: 'Sigma', ref: T.get(norm(cod)).codigo, preco: T.get(norm(cod)).preco, como: 'código = DF' };
  // Sigma pelo código citado na descrição + modelo confere
  const citados = [...new Set([...String(o.descricao || '').matchAll(/\b0?(\d{9,10})\b/g)].map((m) => norm(m[1])).filter((c) => T.has(c)))];
  if (citados.length === 1) {
    const t = T.get(citados[0]);
    const mod = modeloDaLinha(t.desc);
    const codKey = key(cod).replace(/(DUP\d*|110V|127V|220V)$/g, '').replace(/(110V|127V|220V)/g, '');
    if (mod && (key(cod) === mod || codKey === mod || key(cod).startsWith(mod))) {
      // voltagem do código do Omie tem que bater com a da linha (quando as duas dizem)
      const vO = (cod.toUpperCase().match(/(110|127|220)V/) || [])[1];
      const vT = (t.desc.toUpperCase().match(/(110|127|220)V/) || [])[1];
      const nv = (v) => (v === '127' ? '110' : v);
      if (!vO || !vT || nv(vO) === nv(vT)) return { marca: 'Sigma', ref: t.codigo, preco: t.preco, como: 'descrição traz o código da DF e o modelo confere' };
    }
  }
  // Delta
  const dm = cod.toUpperCase().match(/^DT-([A-Z]{2,4})(\d{2,3})(?:\.?([A-Z]+))?$/);
  if (dm) { const c = `${dm[1]}-${dm[2]}${dm[3] ? '.' + dm[3] : ''}`; if (delta[c]) return { marca: 'Delta', ref: c, preco: delta[c].pma, como: 'código Delta' }; }
  // EAATA por descrição idêntica
  const e = eaataPorNome.get(key(o.descricao));
  if (e) return { marca: 'EAATA', ref: e.nome, preco: e.avista, como: 'descrição = linha OUT-26' };
  return null;
}

(async () => {
  const omieItens = await listar();
  console.log('Omie lido:', omieItens.length);
  const pool = getPool();
  const plano = [], pulados = {};
  const pula = (k, it) => { (pulados[k] = pulados[k] || []).push(it); };

  for (const o of omieItens) {
    const id = identidade(o);
    if (!id) continue;
    const item = { codigo_produto: o.codigo_produto, codigo: o.codigo, descricao: o.descricao, marca: id.marca, ref: id.ref, como: id.como, antes: Number(o.valor_unitario) || 0, depois: id.preco };
    if (o.inativo === 'S') { pula('inativo no Omie', item); continue; }
    if (Math.abs(item.antes - item.depois) < 0.01) continue; // já certo

    // simula o webhook (mesma busca, só leitura)
    const m = await findMatchingAthenaProduct(pool, { codigoProduto: o.codigo_produto, codigoSku: o.codigo, descricao: o.descricao });
    if (!m || !m.product) { pula('sem produto no site (webhook criaria rascunho)', item); continue; }
    item.site = m.product.id; item.casamento = m.matchType;
    if (!['omie_id', 'exact_sku', 'normalized_sku', 'variant_match'].includes(m.matchType)) { pula('casamento incerto no site (' + m.matchType + ')', item); continue; }

    const { rows } = await query('SELECT id, sku, price, variants FROM products WHERE id = $1', [m.product.id]);
    const p = rows[0];
    let precoSite, skuSite;
    if (m.matchType === 'variant_match') { const v = p.variants[m.matchedVariantIndex]; precoSite = Number(v.price) || Number(p.price); skuSite = v.sku; item.opcao = v.name; }
    else { precoSite = Number(p.price); skuSite = p.sku; }
    item.preco_site = precoSite;
    if (Math.abs(precoSite - item.depois) >= 0.01) { pula('preço do site diferente do novo (o webhook mudaria o site)', item); continue; }
    plano.push(item);
  }

  const resumo = { a_corrigir: plano.length, por_marca: {}, sobe: plano.filter((x) => x.depois > x.antes).length, desce: plano.filter((x) => x.depois < x.antes).length, pulados: Object.fromEntries(Object.entries(pulados).map(([k, v]) => [k, v.length])) };
  for (const x of plano) resumo.por_marca[x.marca] = (resumo.por_marca[x.marca] || 0) + 1;
  fs.writeFileSync(path.join(DIR, 'omie_precos_por_tabela_plano.json'), JSON.stringify({ resumo, plano, pulados }, null, 1));
  console.log(JSON.stringify(resumo, null, 1));
  if (!APPLY) { console.log('Simulação: nada gravado no Omie.'); process.exit(0); }

  // backup = foto completa antes
  fs.writeFileSync(path.join(DIR, `omie_backup_antes_tabela_${Date.now()}.json`), JSON.stringify(omieItens));
  const log = path.join(DIR, `omie_precos_por_tabela_aplicado_${Date.now()}.jsonl`);
  let alvo = plano.slice();
  let ok = 0;
  for (let rodada = 1; rodada <= 2 && alvo.length; rodada++) {
    for (const [i, it] of alvo.entries()) {
      try { const r = await omie('AlterarProduto', { codigo_produto: it.codigo_produto, valor_unitario: it.depois }); if (String(r.codigo_status) !== '0') throw new Error(r.descricao_status); }
      catch (e) { fs.appendFileSync(log, JSON.stringify({ ...it, rodada, erro_envio: e.message }) + '\n'); }
      if ((i + 1) % 50 === 0) console.log(`rodada ${rodada}: ${i + 1}/${alvo.length}`);
      await sleep(450);
    }
    await sleep(70000);
    const dep = new Map((await listar()).map((o) => [String(o.codigo_produto), o]));
    const falta = [];
    for (const it of alvo) {
      const o = dep.get(String(it.codigo_produto));
      if (o && Math.abs(Number(o.valor_unitario) - it.depois) < 0.01 && o.codigo === it.codigo && o.descricao === it.descricao) { ok++; fs.appendFileSync(log, JSON.stringify({ ...it, ok: true, rodada }) + '\n'); }
      else falta.push(it);
    }
    alvo = falta;
  }
  for (const it of alvo) fs.appendFileSync(log, JSON.stringify({ ...it, ok: false, erro: 'não aplicou após 2 rodadas' }) + '\n');
  console.log(`Omie: ok ${ok}, falhou ${alvo.length}. Log: ${log}`);
  process.exit(0);
})();
