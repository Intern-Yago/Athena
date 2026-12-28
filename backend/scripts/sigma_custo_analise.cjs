#!/usr/bin/env node
/* SÓ LEITURA: preço novo Sigma = custo (nCMC do Omie) × 1,08 × 1,40. Compara com o preço atual e com a tabela DF 09_11. */
const fs = require('fs'); const path = require('path');
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-22');
const snap = fs.readdirSync(DIR).filter((f) => f.startsWith('omie_snapshot_custo_')).sort().pop();
const d = require(path.join(DIR, snap));
const tab = new Map(require('../data/produtos_df_09_11_calculados.json').map((t) => [String(t.codigo).replace(/^0+/, ''), t]));
const est = new Map(d.estoque.map((e) => [String(e.nCodProd), e]));
const r2 = (x) => Math.round(x * 100) / 100;
const linhas = [];
for (const p of d.produtos) {
  if (!/sigma/i.test(p.marca || '')) continue;
  const e = est.get(String(p.codigo_produto)) || {};
  const custo = Number(e.nCMC) || 0;
  const atual = Number(p.valor_unitario) || 0;
  const novo = custo > 0 ? r2(custo * 1.08 * 1.40) : null;
  const t = tab.get(String(p.codigo).replace(/^0+/, ''));
  const tabela = t ? r2(t.valor_venda_40 * 1.10) : null;
  let situacao;
  if (p.inativo === 'S') situacao = 'inativo';
  else if (!custo) situacao = 'sem custo no Omie';
  else if (Math.abs(novo - atual) < 0.01) situacao = 'já certo';
  else situacao = novo > atual ? 'sobe' : 'desce';
  const alerta = [];
  if (custo && atual && atual < novo / 1.4) alerta.push('preço atual abaixo do custo+8%');
  if (custo && tabela && (novo > tabela * 1.5 || novo < tabela / 1.5)) alerta.push('novo difere +50% da tabela DF');
  linhas.push({ codigo: p.codigo, codigo_produto: p.codigo_produto, descricao: p.descricao, inativo: p.inativo, saldo: e.nSaldo ?? '', custo, atual, novo, tabela, situacao, alerta: alerta.join(' | ') });
}
const cab = 'codigo;codigo_produto_omie;descricao;estoque;custo_nCMC;preco_atual_omie;preco_novo_custo_x1,08_x1,40;preco_tabela_DF_x1,10;diferenca_%;situacao;alerta';
const br = (x) => (x == null || x === '' ? '' : String(x).replace('.', ','));
const csv = [cab, ...linhas.map((l) => [l.codigo, l.codigo_produto, l.descricao.replace(/;/g, ','), l.saldo, br(l.custo), br(l.atual), br(l.novo), br(l.tabela),
  l.novo && l.atual ? br((((l.novo - l.atual) / l.atual) * 100).toFixed(1)) : '', l.situacao, l.alerta].join(';'))];
fs.writeFileSync(path.join(DIR, 'sigma_custo_x108_x140.csv'), '﻿' + csv.join('\n'));
fs.writeFileSync(path.join(DIR, 'sigma_custo_x108_x140.json'), JSON.stringify({ snapshot: snap, linhas }, null, 1));
const c = {}; for (const l of linhas) c[l.situacao] = (c[l.situacao] || 0) + 1; console.table(c);
const ativos = linhas.filter((l) => l.custo && l.inativo !== 'S');
console.log('abaixo do custo+8% hoje:', ativos.filter((l) => l.alerta.includes('abaixo')).length);
console.log('novo difere +50% da tabela:', ativos.filter((l) => l.alerta.includes('tabela')).length);
console.log('com estoque>0:', ativos.filter((l) => l.saldo > 0).length);
const cmp = ativos.filter((l) => l.tabela); const ac = cmp.filter((l) => Math.abs(l.novo - l.tabela) / l.tabela < 0.05).length;
console.log('com tabela:', cmp.length, 'novo ~ tabela (±5%):', ac, 'novo<tabela:', cmp.filter((l) => l.novo < l.tabela * 0.95).length, 'novo>tabela:', cmp.filter((l) => l.novo > l.tabela * 1.05).length);
for (const l of ativos.sort((a, b) => b.atual / b.novo - a.atual / a.novo).slice(0, 8)) console.log('maior queda', l.codigo, l.descricao.slice(0, 50), l.custo, l.atual, '->', l.novo, 'tab', l.tabela);
for (const l of ativos.sort((a, b) => a.atual / a.novo - b.atual / b.novo).slice(0, 8)) console.log('maior alta', l.codigo, l.descricao.slice(0, 50), l.custo, l.atual, '->', l.novo, 'tab', l.tabela);
