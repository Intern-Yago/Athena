#!/usr/bin/env node
/*
 * Aplica a revisão de vínculos site → Omie (10/12/2026, ordem do Yago).
 *
 * Entrada: data/vistoria/2026-12-10/revisao_vinculos_final.json (decisão por item, já conferida)
 *   [{ id, idx (-1 = base, ≥0 = opção), vinculo, omie_id_final, codigo_final, corrigir_preco_omie, confianca, preco_site_tabela }]
 *
 * Etapas (cada uma só roda com sua flag; sem flag = simulação):
 *   --site   desvincula os errados e vincula os certos no site (backup antes, transação)
 *   --omie   corrige valor_unitario no Omie SÓ dos itens ligados com certeza (confiança ≥ 98)
 *   --teste  com --omie, altera só 1 item e confere com ConsultarProduto
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const axios = require('axios');
const { query, getPool } = require('../services/db');

const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-10');
const SITE = process.argv.includes('--site');
const OMIE = process.argv.includes('--omie');
const TESTE = process.argv.includes('--teste');
const URL = 'https://app.omie.com.br/api/v1/geral/produtos/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (n) => Math.round(Number(n) * 100) / 100;

async function omie(call, param) {
  for (let t = 1; t <= 3; t++) {
    try {
      const { data } = await axios.post(URL, { call, app_key: process.env.OMIE_APP_KEY, app_secret: process.env.OMIE_APP_SECRET, param: [param] }, { timeout: 30000 });
      if (data && data.faultstring) throw new Error(data.faultstring);
      return data;
    } catch (e) {
      const msg = e.response?.data?.faultstring || e.message;
      if (t === 3) throw new Error(msg);
      await sleep(1500 * t);
    }
  }
}

(async () => {
  const dec = JSON.parse(fs.readFileSync(path.join(DIR, 'revisao_vinculos_final.json'), 'utf8'));
  const ids = [...new Set(dec.map((d) => d.id))];
  const { rows } = await query('SELECT id, name, omie_code, omie_codigo_produto, omie_product_id, variants FROM products WHERE id = ANY($1)', [ids]);
  const prod = new Map(rows.map((p) => [p.id, p]));

  // ---------- site ----------
  const mudSite = new Map(); // id → { base: {...}, variants: [...] }
  const logSite = [];
  for (const d of dec) {
    if (!['usar_candidato', 'usar_outro', 'desvincular'].includes(d.vinculo)) continue;
    if (d.vinculo !== 'desvincular' && !(d.confianca >= 98 && d.omie_id_final)) continue;
    const p = prod.get(d.id);
    if (!p) continue;
    const m = mudSite.get(d.id) || { base: null, variants: JSON.parse(JSON.stringify(p.variants || [])) };
    if (d.idx < 0) {
      const antes = { omie_codigo_produto: p.omie_codigo_produto, omie_product_id: p.omie_product_id, omie_code: p.omie_code };
      m.base = d.vinculo === 'desvincular'
        ? { omie_codigo_produto: null, omie_product_id: null, omie_code: null }
        : { omie_codigo_produto: Number(d.omie_id_final), omie_product_id: Number(d.omie_id_final), omie_code: d.codigo_final };
      logSite.push({ id: d.id, opcao: '', vinculo: d.vinculo, antes, depois: m.base });
    } else {
      const v = m.variants[d.idx];
      if (!v) continue;
      const antes = { omieProductId: v.omieProductId, omieCode: v.omieCode, omie_codigo_produto: v.omie_codigo_produto };
      if (d.vinculo === 'desvincular') { delete v.omieProductId; delete v.omieCode; delete v.omie_codigo_produto; delete v.omie_code; }
      else { v.omieProductId = Number(d.omie_id_final); v.omieCode = d.codigo_final; v.omie_codigo_produto = Number(d.omie_id_final); }
      logSite.push({ id: d.id, opcao: v.name, vinculo: d.vinculo, antes, depois: { omieProductId: v.omieProductId, omieCode: v.omieCode } });
    }
    mudSite.set(d.id, m);
  }
  console.log('Site:', logSite.filter((l) => l.vinculo === 'desvincular').length, 'desvincular,', logSite.filter((l) => l.vinculo !== 'desvincular').length, 'vincular/trocar, em', mudSite.size, 'produtos');
  fs.writeFileSync(path.join(DIR, 'vinculos_site_plano.json'), JSON.stringify(logSite, null, 1));

  if (SITE) {
    const bk = await query('SELECT * FROM products WHERE id = ANY($1)', [[...mudSite.keys()]]);
    const f = path.join(DIR, `backup_vinculos_site_${Date.now()}.json`);
    fs.writeFileSync(f, JSON.stringify(bk.rows));
    console.log('Backup:', f);
    const c = await getPool().connect();
    try {
      await c.query('BEGIN');
      for (const [id, m] of mudSite) {
        if (m.base) await c.query('UPDATE products SET omie_codigo_produto=$2, omie_product_id=$3, omie_code=$4, updated_at=NOW() WHERE id=$1',
          [id, m.base.omie_codigo_produto, m.base.omie_product_id, m.base.omie_code]);
        await c.query('UPDATE products SET variants=$2::jsonb, updated_at=NOW() WHERE id=$1', [id, JSON.stringify(m.variants)]);
      }
      await c.query('COMMIT');
      console.log('Site gravado.');
    } catch (e) { await c.query('ROLLBACK'); console.error('Erro no site, nada gravado:', e.message); process.exit(1); } finally { c.release(); }
  }

  // ---------- Omie ----------
  const snap = new Map(JSON.parse(fs.readFileSync(path.join(DIR, 'omie_snapshot_antes.json'), 'utf8')).map((o) => [String(o.codigo_produto), o]));
  const porOmie = new Map();
  for (const d of dec) {
    if (!d.corrigir_preco_omie || !(d.confianca >= 98) || !d.omie_id_final) continue;
    if (!['manter_atual', 'usar_candidato', 'usar_outro'].includes(d.vinculo)) continue;
    const k = String(d.omie_id_final);
    (porOmie.get(k) || porOmie.set(k, []).get(k)).push(d);
  }
  const plano = [];
  const conflitos = [];
  for (const [oid, lst] of porOmie) {
    const precos = [...new Set(lst.map((d) => r2(d.preco_site_tabela)))];
    const o = snap.get(oid);
    if (!o) { conflitos.push({ oid, motivo: 'item não está na foto do Omie' }); continue; }
    if (precos.length > 1) { conflitos.push({ oid, codigo: o.codigo, motivo: 'itens do site com preços diferentes: ' + precos.join(' / ') }); continue; }
    if (Math.abs(Number(o.valor_unitario) - precos[0]) < 0.01) continue;
    plano.push({ codigo_produto: Number(oid), codigo: o.codigo, descricao: o.descricao, antes: Number(o.valor_unitario), depois: precos[0], site: lst.map((d) => d.id + (d.opcao ? '/' + d.opcao : '')).join(', ') });
  }
  fs.writeFileSync(path.join(DIR, 'omie_precos_plano.json'), JSON.stringify({ plano, conflitos }, null, 1));
  console.log('Omie: preços a corrigir', plano.length, '| conflitos (não mexe):', conflitos.length);
  if (!OMIE) { if (!SITE) console.log('Simulação: nada gravado.'); process.exit(0); }

  // Omie bloqueia consulta+alteração seguidas do mesmo item (REDUNDANT): confere em lote, lendo o cadastro inteiro
  async function listar() {
    const todos = [];
    for (let pagina = 1; ; pagina++) {
      const d = await omie('ListarProdutos', { pagina, registros_por_pagina: 500, apenas_importado_api: 'N', filtrar_apenas_omiepdv: 'N' });
      todos.push(...(d.produto_servico_cadastro || []));
      if (pagina >= (d.total_de_paginas || 1)) break;
      await sleep(1500);
    }
    return new Map(todos.map((o) => [String(o.codigo_produto), o]));
  }
  const log = path.join(DIR, `omie_precos_aplicado_${Date.now()}.jsonl`);
  const atual = await listar();
  let alvo = (TESTE ? plano.slice(0, 1) : plano).filter((it) => {
    const o = atual.get(String(it.codigo_produto));
    if (o && Math.abs(Number(o.valor_unitario) - it.depois) < 0.01) { fs.appendFileSync(log, JSON.stringify({ ...it, ok: true, obs: 'já estava certo' }) + '\n'); return false; }
    if (!o || Math.abs(Number(o.valor_unitario) - it.antes) >= 0.01) { fs.appendFileSync(log, JSON.stringify({ ...it, ok: false, erro: `preço no Omie mudou desde a foto (${o && o.valor_unitario}); não altero` }) + '\n'); return false; }
    return true;
  });
  let ok = 0, erro = 0;
  for (let rodada = 1; rodada <= 2 && alvo.length; rodada++) {
    for (const [i, it] of alvo.entries()) {
      try {
        const r = await omie('AlterarProduto', { codigo_produto: it.codigo_produto, valor_unitario: it.depois });
        if (String(r.codigo_status) !== '0') throw new Error(r.descricao_status || 'status ' + r.codigo_status);
      } catch (e) { fs.appendFileSync(log, JSON.stringify({ ...it, rodada, erro_envio: e.message }) + '\n'); }
      if ((i + 1) % 25 === 0) console.log(`rodada ${rodada}: enviados ${i + 1}/${alvo.length}`);
      await sleep(450);
    }
    console.log(`rodada ${rodada}: aguardando o Omie para conferir...`);
    await sleep(70000);
    const dep = await listar();
    const falta = [];
    for (const it of alvo) {
      const o = dep.get(String(it.codigo_produto));
      const certo = o && Math.abs(Number(o.valor_unitario) - it.depois) < 0.01 && o.codigo === it.codigo && o.descricao === it.descricao;
      if (certo) { ok++; fs.appendFileSync(log, JSON.stringify({ ...it, ok: true, rodada }) + '\n'); } else falta.push(it);
    }
    alvo = falta;
  }
  erro = alvo.length;
  for (const it of alvo) fs.appendFileSync(log, JSON.stringify({ ...it, ok: false, erro: 'não aplicou após 2 rodadas' }) + '\n');
  console.log(`Omie concluído: ok ${ok}, erro ${erro}. Log: ${log}`);
  process.exit(0);
})();
