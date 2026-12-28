#!/usr/bin/env node
/*
 * DRY RUN — só lê o Omie, não altera nada.
 * Compara o valor_unitario do Omie com o preço do site (que já está igual à tabela oficial)
 * para os produtos Sigma, EAATA e Delta, incluindo opções (variants) com omieProductId.
 * Saída: backend/data/vistoria/2026-12-10/omie_precos_dry_run.csv
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const axios = require('axios');
const { query } = require('../services/db');

const URL = 'https://app.omie.com.br/api/v1/geral/produtos/';
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-10');
const MARCAS = { brand_sigmatools: 'Sigma', brand_1790019814846: 'EAATA', brand_delta: 'Delta' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function listarOmie() {
  const todos = [];
  for (let pagina = 1; ; pagina++) {
    const { data } = await axios.post(URL, {
      call: 'ListarProdutos', app_key: process.env.OMIE_APP_KEY, app_secret: process.env.OMIE_APP_SECRET,
      param: [{ pagina, registros_por_pagina: 500, apenas_importado_api: 'N', filtrar_apenas_omiepdv: 'N' }],
    }, { timeout: 60000 });
    todos.push(...(data.produto_servico_cadastro || []));
    if (pagina >= (data.total_de_paginas || 1)) break;
    await sleep(1200);
  }
  return todos;
}

(async () => {
  const omie = await listarOmie();
  const porId = new Map(omie.map((o) => [String(o.codigo_produto), o]));
  const porCodigo = new Map(omie.map((o) => [String(o.codigo).toUpperCase(), o]));
  console.log('Omie: produtos lidos', omie.length);

  const { rows } = await query(
    `SELECT id, brand_id, status, name, sku, omie_code, omie_codigo_produto, omie_product_id, price, is_price_visible, variants
       FROM products WHERE brand_id = ANY($1)`, [Object.keys(MARCAS)]);

  const linhas = [];
  const add = (p, opcao, ident, site) => {
    const o = (ident.id && porId.get(String(ident.id))) || (ident.cod && porCodigo.get(String(ident.cod).toUpperCase()));
    if (!o) { linhas.push({ p, opcao, site, omie: null, situacao: 'sem ligação no Omie' }); return; }
    const vu = Number(o.valor_unitario) || 0;
    const dif = Math.abs(vu - site) < 0.01;
    linhas.push({ p, opcao, site, omie: o, vu, situacao: dif ? 'igual' : 'diferente' });
  };

  for (const p of rows) {
    if (!p.is_price_visible) continue; // preço oculto no site: não compara
    const site = Number(p.price) || 0;
    const vars = Array.isArray(p.variants) ? p.variants : [];
    // base
    add(p, '', { id: p.omie_codigo_produto || p.omie_product_id, cod: p.omie_code || p.sku }, site);
    for (const v of vars) {
      const vp = Number(v.price) || site;
      const id = v.omieProductId || v.omie_codigo_produto;
      if (!id && !v.omieCode && !v.sku) continue;
      if (String(id || '') === String(p.omie_codigo_produto || '')) continue; // mesma ligação da base
      add(p, v.name, { id, cod: v.omieCode || v.sku }, vp);
    }
  }

  const csv = ['marca;status;id;produto;opcao;sku_site;codigo_omie;descricao_omie;preco_site_tabela;valor_omie;diferenca_%;situacao'];
  for (const l of linhas) {
    const pct = l.omie && l.vu ? (((l.site - l.vu) / l.vu) * 100).toFixed(1) : '';
    csv.push([MARCAS[l.p.brand_id], l.p.status, l.p.id, l.p.name, l.opcao, l.p.sku, l.omie?.codigo || '', l.omie?.descricao || '',
      l.site, l.omie ? l.vu : '', pct, l.situacao].map((x) => String(x ?? '').replace(/;/g, ',')).join(';'));
  }
  fs.writeFileSync(path.join(DIR, 'omie_precos_dry_run.csv'), csv.join('\n'));
  const res = {};
  for (const l of linhas) { const k = MARCAS[l.p.brand_id]; res[k] = res[k] || { igual: 0, diferente: 0, 'sem ligação no Omie': 0 }; res[k][l.situacao]++; }
  console.table(res);
  console.log('Nada foi alterado no Omie. Relatório:', path.join(DIR, 'omie_precos_dry_run.csv'));
  process.exit(0);
})().catch((e) => { console.error('Erro:', e.response?.data || e.message); process.exit(1); });
