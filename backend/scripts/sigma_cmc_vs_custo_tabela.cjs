#!/usr/bin/env node
/* SÓ LEITURA: CMC do Omie × custo da tabela DF 09_11 (lista + IPI + ICMS-ST), sem margem.
   Casamento: 1) código do Omie; 2) código de 10 dígitos na descrição; 3) código SGT do Omie exatamente igual ao código SGT que abre a descrição da tabela. Sem aproximação. */
const fs = require('fs'); const path = require('path');
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-22');
const snap = fs.readdirSync(DIR).filter((f) => f.startsWith('omie_snapshot_custo_')).sort().pop();
const d = require(path.join(DIR, snap));
const T = require('../data/produtos_df_09_11_calculados.json');
const norm = (c) => String(c || '').replace(/^0+/, '');
const tab = new Map(T.map((t) => [norm(t.codigo), t]));
const modelo = (s) => { const m = String(s).toUpperCase().match(/\b(SGT|MXT|MOD)[-\s]?(TP|TA)?[-\s]?(\d{2,4}[A-Z]{0,2})\b/); return m ? `${m[1]}${m[2] || ''}${m[3]}` : null; };
const porModelo = new Map();
for (const t of T) { const m = String(t.descricao_pdf).toUpperCase().match(/^(SGT|MXT|MOD)[-\s]?(TP|TA)?[-\s]?(\d{2,4}[A-Z]{0,2})\b/); if (m) { const k = `${m[1]}${m[2] || ''}${m[3]}`; (porModelo.get(k) || porModelo.set(k, []).get(k)).push(t); } }
const est = new Map(d.estoque.map((e) => [String(e.nCodProd), e]));
const custo = (t) => t.preco_lista + t.ipi_val + t.st_val;
const decode = (x) => { let s = String(x), a; do { a = s; s = s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'"); } while (s !== a); return s.replace(/Â/g, ''); };
const linhas = [];
for (const p of d.produtos) {
  if (!/sigma/i.test(p.marca || '') || p.inativo === 'S') continue;
  const e = est.get(String(p.codigo_produto)) || {}; const cmc = Number(e.nCMC) || 0; if (!cmc) continue;
  let t = tab.get(norm(p.codigo)), como = t ? 'código' : '', obs = '';
  if (!t) { t = (String(p.descricao).match(/\b\d{9,10}\b/g) || []).map((c) => tab.get(norm(c))).find(Boolean); if (t) como = 'código na descrição'; }
  if (!t) {
    const m = modelo(p.codigo); const c = m && porModelo.get(m);
    if (c && c.length === 1) { t = c[0]; como = `código ${p.codigo} igual ao da tabela`; }
    else if (c && c.length > 1) obs = `código ${p.codigo} aparece em ${c.length} itens da tabela, não escolhi: ` + c.map((x) => `${x.codigo} ${x.descricao_pdf} R$ ${custo(x).toFixed(2)}`).join(' / ');
  }
  linhas.push({ cod: p.codigo, desc: decode(p.descricao).replace(/\s+/g, ' ').replace(/;/g, ','), cmc, t, como, obs });
}
linhas.sort((a, b) => a.desc.localeCompare(b.desc, 'pt'));
const br = (x) => (x == null ? '' : x.toFixed(2).replace('.', ','));
const out = ['Código;Produto;CMC Omie (R$);Valor tabela (R$);Valor do produto (R$);IPI (R$);ICMS-ST (R$);Diferença tabela − Omie (R$);Diferença %;Observação'];
for (const l of linhas) {
  const c = l.t ? custo(l.t) : null; const dif = c != null ? c - l.cmc : null;
  out.push([l.cod, l.desc, br(l.cmc), c != null ? br(c) : 'não está na tabela', l.t && br(l.t.preco_lista), l.t && br(l.t.ipi_val), l.t && br(l.t.st_val), br(dif), dif != null ? br((dif / l.cmc) * 100) : '', l.obs].map((x) => x ?? '').join(';'));
}
fs.writeFileSync(path.join(DIR, 'sigma_cmc_vs_custo_tabela.csv'), '﻿' + out.join('\n'));
const ok = linhas.filter((l) => l.t); const p = ok.map((l) => (l.cmc - custo(l.t)) / custo(l.t) * 100);
console.log('total', linhas.length, 'na tabela', ok.length, 'fora', linhas.filter((l) => !l.t).map((l) => l.cod + ' ' + l.desc.slice(0, 40)));
console.log('abaixo', p.filter((x) => x < -2).length, 'igual', p.filter((x) => Math.abs(x) <= 2).length, 'acima', p.filter((x) => x > 2).length, 'mediana', p.sort((a, b) => a - b)[Math.floor(p.length / 2)].toFixed(1));
console.log('soma cmc', ok.reduce((a, l) => a + l.cmc, 0).toFixed(2), 'soma tabela', ok.reduce((a, l) => a + custo(l.t), 0).toFixed(2));
for (const l of linhas.filter((l) => l.como.startsWith('modelo'))) console.log(l.cod, '→', l.t.codigo, l.t.descricao_pdf, '| cmc', l.cmc.toFixed(2), 'tab', custo(l.t).toFixed(2), l.obs);
