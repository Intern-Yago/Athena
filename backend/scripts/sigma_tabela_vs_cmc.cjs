#!/usr/bin/env node
/* SÓ LEITURA: para cada item Sigma do Omie com CMC, compara
   A) tabela DF 09_11: (lista + IPI + ICMS-ST) × 1,10 × 1,40
   B) Omie: CMC × 1,08 × 1,40
   Casamento com a tabela: pelo código do Omie ou por um código de 10 dígitos na descrição. */
const fs = require('fs'); const path = require('path');
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-22');
const snap = fs.readdirSync(DIR).filter((f) => f.startsWith('omie_snapshot_custo_')).sort().pop();
const d = require(path.join(DIR, snap));
const norm = (c) => String(c || '').replace(/^0+/, '');
const tab = new Map(require('../data/produtos_df_09_11_calculados.json').map((t) => [norm(t.codigo), t]));
const est = new Map(d.estoque.map((e) => [String(e.nCodProd), e]));
const r2 = (x) => Math.round(x * 100) / 100;
const linhas = [];
for (const p of d.produtos) {
  if (!/sigma/i.test(p.marca || '') || p.inativo === 'S') continue;
  const e = est.get(String(p.codigo_produto)) || {};
  const cmc = Number(e.nCMC) || 0;
  if (!cmc) continue;
  let t = tab.get(norm(p.codigo)), como = 'código';
  if (!t) { const m = String(p.descricao).match(/\b\d{10}\b/g) || []; t = m.map((c) => tab.get(norm(c))).find(Boolean); como = t ? 'código na descrição' : ''; }
  const lista = t ? t.preco_lista : null, ipi = t ? t.ipi_val : null, st = t ? t.st_val : null;
  const base = t ? lista + ipi + st : null;
  const precoTab = t ? r2(base * 1.10 * 1.40) : null;
  const precoCmc = r2(cmc * 1.08 * 1.40);
  const atual = Number(p.valor_unitario) || 0;
  linhas.push({ codigo: p.codigo, desc: p.descricao.replace(/&amp;(amp;)?(quot;)?/g, '"').replace(/;/g, ','), saldo: e.nSaldo ?? 0, como,
    lista, ipi_pct: t?.ipi_pct, ipi, st_pct: t?.st_pct, st, base: base && r2(base), mais10: base && r2(base * 1.10), precoTab,
    cmc: r2(cmc), cmc8: r2(cmc * 1.08), precoCmc, atual,
    dif: precoTab ? r2(precoCmc - precoTab) : null, difp: precoTab ? r2(((precoCmc - precoTab) / precoTab) * 100) : null,
    cmc_lista: lista ? r2(cmc / lista) : null });
}
linhas.sort((a, b) => (a.difp ?? 999) - (b.difp ?? 999));
const br = (x) => (x == null || x === '' ? '' : typeof x === 'number' ? x.toFixed(2).replace('.', ',') : x);
const cab = ['Código Omie','Descrição','Estoque','Achado na tabela por','Lista DF','IPI %','IPI R$','ICMS-ST %','ICMS-ST R$','Lista+IPI+ST','+10%','TABELA (+10% +40%)','CMC Omie','CMC +8%','OMIE (CMC +8% +40%)','Diferença R$ (Omie−Tabela)','Diferença %','CMC ÷ lista','Preço atual no Omie'];
const out = [cab.join(';'), ...linhas.map((l) => [l.codigo, l.desc, l.saldo, l.como || 'não está na tabela', l.lista, l.ipi_pct, l.ipi, l.st_pct, l.st, l.base, l.mais10, l.precoTab, l.cmc, l.cmc8, l.precoCmc, l.dif, l.difp, l.cmc_lista, l.atual].map(br).join(';'))];
const f = path.join(DIR, 'sigma_tabela_vs_cmc.csv'); fs.writeFileSync(f, '﻿' + out.join('\n'));
const c = linhas.filter((l) => l.precoTab);
const faixa = (lo, hi) => c.filter((l) => l.difp >= lo && l.difp < hi).length;
console.log('total com CMC', linhas.length, 'na tabela', c.length, 'fora', linhas.length - c.length);
console.log('Omie <-20%', faixa(-1e9, -20), '| -20..-5', faixa(-20, -5), '| ±5', faixa(-5, 5), '| +5..+20', faixa(5, 20), '| >+20', faixa(20, 1e9));
const s = c.map((l) => l.difp).sort((a, b) => a - b); console.log('mediana dif %', s[Math.floor(s.length / 2)]);
const st = c.filter((l) => l.st > 0); console.log('com ST', st.length, 'mediana dif', st.map((l) => l.difp).sort((a, b) => a - b)[Math.floor(st.length / 2)]);
const ns = c.filter((l) => !l.st); console.log('sem ST', ns.length, 'mediana dif', ns.map((l) => l.difp).sort((a, b) => a - b)[Math.floor(ns.length / 2)]);
console.log('soma tabela', r2(c.reduce((a, l) => a + l.precoTab, 0)), 'soma omie', r2(c.reduce((a, l) => a + l.precoCmc, 0)));
for (const l of [...c.slice(0, 6), ...c.slice(-6)]) console.log(l.codigo, l.desc.slice(0, 45), 'tab', l.precoTab, 'cmc', l.precoCmc, l.difp + '%', 'cmc/lista', l.cmc_lista);
console.log(f);
