#!/usr/bin/env node
/* SÓ LEITURA: baixa do Omie todos os produtos e a posição de estoque (custo nCMC). Nada é alterado. */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const axios = require('axios');
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-22');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (url, c, param) => (await axios.post(url, { call: c, app_key: process.env.OMIE_APP_KEY, app_secret: process.env.OMIE_APP_SECRET, param: [param] }, { timeout: 90000 })).data;
(async () => {
  const prods = [];
  for (let p = 1; ; p++) {
    const d = await call('https://app.omie.com.br/api/v1/geral/produtos/', 'ListarProdutos', { pagina: p, registros_por_pagina: 500, apenas_importado_api: 'N', filtrar_apenas_omiepdv: 'N' });
    prods.push(...(d.produto_servico_cadastro || [])); console.log('produtos pág', p, '/', d.total_de_paginas);
    if (p >= (d.total_de_paginas || 1)) break; await sleep(1500);
  }
  const est = [];
  const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  for (let p = 1; ; p++) {
    const d = await call('https://app.omie.com.br/api/v1/estoque/consulta/', 'ListarPosEstoque', { nPagina: p, nRegPorPagina: 500, dDataPosicao: hoje, cExibeTodos: 'S' });
    est.push(...(d.produtos || [])); console.log('estoque pág', p, '/', d.nTotPaginas);
    if (p >= (d.nTotPaginas || 1)) break; await sleep(1500);
  }
  const f = path.join(DIR, `omie_snapshot_custo_${Date.now()}.json`);
  fs.writeFileSync(f, JSON.stringify({ lido_em: new Date().toISOString(), produtos: prods, estoque: est }));
  console.log('Salvo', f, prods.length, 'produtos', est.length, 'linhas de estoque');
})().catch((e) => { console.error(e.response?.data || e.message); process.exit(1); });
