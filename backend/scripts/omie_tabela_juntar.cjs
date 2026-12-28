#!/usr/bin/env node
/*
 * Junta a revisão em dupla (revisores A e B, independentes) e monta o plano de preços do Omie — SÓ SIMULAÇÃO.
 * Entra no plano só quando: A e B escolheram a MESMA linha (tabela+ref), os dois com confiança ≥ 95,
 * o preço vem do arquivo de tabelas (não do revisor) e é diferente do atual.
 * Mudança muito grande (novo > 3× ou < 1/3 do atual) vai para "conferir_antes", fora do plano automático.
 */
const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-10');
const ler = (f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));

const entrada = ler('omie_tab_revisao_entrada.json');
const A = new Map([1, 2, 3].flatMap((i) => ler(`omie_tab_A_saida${i}.json`)).map((x) => [x.n, x]));
const B = new Map([1, 2, 3].flatMap((i) => ler(`omie_tab_B_saida${i}.json`)).map((x) => [x.n, x]));
const tab = new Map(ler('tabelas_oficiais_compactas.json').map((t) => [t.tabela + '|' + t.ref, t]));
// Sigma: mesmo arredondamento do site (vistoria_precos_tabelas.cjs: r2(valor_venda_40 × 1,1))
const r2 = (n) => Math.round(Number(n) * 100) / 100;
for (const p of require('../data/produtos_df_09_11_calculados.json')) { const t = tab.get('Sigma DF 09_11|' + p.codigo); if (t) t.preco = r2(p.valor_venda_40 * 1.1); }

const plano = [], conferir = [], semAcordo = [], nenhuma = [], jaCerto = [], faltando = [];
for (const it of entrada) {
  const a = A.get(it.n), b = B.get(it.n);
  if (!a || !b) { faltando.push(it.n); continue; }
  const base = { n: it.n, codigo_produto: it.codigo_produto, codigo: it.codigo, descricao: it.descricao, marca: it.marca, antes: it.valor_atual };
  if (a.decisao === 'linha' && b.decisao === 'linha' && a.tabela === b.tabela && String(a.ref) === String(b.ref)) {
    const t = tab.get(a.tabela + '|' + a.ref);
    if (!t) { semAcordo.push({ ...base, motivo: 'linha escolhida não existe na tabela', a, b }); continue; }
    if (Math.min(a.confianca, b.confianca) < 95) { semAcordo.push({ ...base, motivo: 'mesma linha, mas confiança < 95', a, b }); continue; }
    const item = { ...base, tabela: t.tabela, ref: t.ref, nome_tabela: t.nome, depois: t.preco, motivo_A: a.motivo, motivo_B: b.motivo };
    if (Math.abs(item.antes - item.depois) < 0.01) { jaCerto.push(item); continue; }
    const r = item.antes > 0 ? item.depois / item.antes : Infinity;
    if (r > 3 || r < 1 / 3) conferir.push({ ...item, obs: `variação grande (${item.antes} → ${item.depois})` });
    else plano.push(item);
  } else if (a.decisao === 'nenhuma' && b.decisao === 'nenhuma') nenhuma.push({ ...base, motivo_A: a.motivo, motivo_B: b.motivo });
  else semAcordo.push({ ...base, motivo: 'revisores discordam', A: `${a.decisao} ${a.tabela || ''} ${a.ref || ''} (${a.confianca}) ${a.motivo}`, B: `${b.decisao} ${b.tabela || ''} ${b.ref || ''} (${b.confianca}) ${b.motivo}` });
}
const resumo = { revisados: entrada.length, faltando: faltando.length, plano: plano.length, sobe: plano.filter((x) => x.depois > x.antes).length, desce: plano.filter((x) => x.depois < x.antes).length,
  conferir_antes: conferir.length, ja_certo: jaCerto.length, nenhuma_linha: nenhuma.length, sem_acordo: semAcordo.length };
fs.writeFileSync(path.join(DIR, 'omie_tab_plano_final.json'), JSON.stringify({ resumo, plano, conferir_antes: conferir, sem_acordo: semAcordo, nenhuma_linha: nenhuma, ja_certo: jaCerto, faltando }, null, 1));
const csv = ['grupo;codigo_produto;codigo;descricao_omie;tabela;ref;nome_tabela;preco_omie_hoje;preco_tabela'];
for (const [g, l] of [['corrigir', plano], ['conferir_antes', conferir]]) for (const x of l) csv.push([g, x.codigo_produto, x.codigo, x.descricao, x.tabela, x.ref, x.nome_tabela, String(x.antes).replace('.', ','), String(x.depois).replace('.', ',')].map((v) => '"' + String(v).replace(/"/g, "'") + '"').join(';'));
fs.writeFileSync(path.join(DIR, 'omie_tab_plano_final.csv'), csv.join('\n'));
console.log(JSON.stringify(resumo, null, 1));
console.log('Simulação: nada gravado no Omie.');
