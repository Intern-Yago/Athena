#!/usr/bin/env node
/*
 * Para CADA item ativo do Omie, levanta as linhas das tabelas oficiais que podem ser o mesmo produto (só leitura).
 *   Sigma — DF 09_11 (preço = valor_venda_40 × 1,10): código igual, código citado na descrição, modelo SGT/MXT/RNT, nome parecido.
 *   Delta — PMA 05.10.26: código DT-XXX01 → XXX-01, EAN igual, código XXX-01 citado.
 *   EAATA — OUT-26 FORA SP CNPJ com IE à vista (nome parecido) + catálogo EV (código citado).
 * Saída: data/vistoria/2026-12-10/omie_tabela_candidatos.json (entrada da revisão em dupla).
 */
const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-10');
const snapFile = fs.readdirSync(DIR).filter((f) => f.startsWith('omie_backup_antes_tabela_')).sort().pop();
const omie = JSON.parse(fs.readFileSync(path.join(DIR, snapFile), 'utf8'));

const r2 = (n) => Math.round(Number(n) * 100) / 100;
const norm = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
const key = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, '');
const STOP = new Set(['DE', 'DA', 'DO', 'PARA', 'P', 'COM', 'C', 'E', 'EM', 'A', 'O', 'AS', 'OS', 'UN', 'PC', 'PCS', 'PECAS', 'SIGMA', 'TOOLS', 'SGT']);
const toks = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&[A-Z]+;/g, ' ').replace(/…/g, ' ')
  .split(/[^A-Z0-9,\/]+/).map((t) => t.replace(/^[,\/]+|[,\/]+$/g, '')).filter((t) => t.length > 1 && !STOP.has(t));
function sim(a, b) { // fração dos tokens da tabela (nome curto, às vezes cortado) presentes no Omie
  const A = new Set(toks(a)), B = toks(b);
  if (!B.length) return 0;
  return B.filter((t) => A.has(t)).length / B.length;
}

const df = require('../data/produtos_df_09_11_calculados.json').map((p) => ({ tabela: 'Sigma DF 09_11', ref: p.codigo, nome: p.descricao_pdf, preco: r2(p.valor_venda_40 * 1.1), k: key(p.descricao_pdf) }));
const dfByNorm = new Map(df.map((p) => [norm(p.ref), p]));
const delta = JSON.parse(fs.readFileSync(path.join(DIR, 'tabela_delta_pma_05_10_26.json'), 'utf8'));
const deltaRows = Object.entries(delta).map(([c, v]) => ({ tabela: 'Delta PMA', ref: c, nome: c + (v.nome ? ' ' + v.nome : ''), preco: v.pma, ean: v.ean }));
const eaata = JSON.parse(fs.readFileSync(path.join(DIR, 'tabela_eaata_out26_fora_sp_cnpj.json'), 'utf8')).map((e) => ({ tabela: 'EAATA OUT-26 CNPJ fora SP', ref: e.nome, nome: e.nome, preco: e.avista }));
const ev = require('../../catalogos/eaata_ev_valores.json').map((x) => ({ tabela: 'EAATA catálogo EV', ref: x.code, nome: x.code + ' ' + (x.observacoes || x.fonte || '').slice(0, 80), preco: x.price }));

const out = [];
for (const o of omie) {
  if (o.inativo === 'S') continue;
  const texto = [o.codigo, o.descricao, o.descr_detalhada, o.obs_internas, o.modelo].filter(Boolean).join(' ');
  const cands = new Map();
  const add = (row, motivo, score = 1) => { const k = row.tabela + '|' + row.ref; const c = cands.get(k); if (c) { c.motivos.push(motivo); c.score = Math.max(c.score, score); } else cands.set(k, { tabela: row.tabela, ref: row.ref, nome_tabela: row.nome, preco_tabela: row.preco, motivos: [motivo], score }); };

  // Sigma
  if (dfByNorm.has(norm(o.codigo)) && /^\d{6,}$/.test(String(o.codigo).trim())) add(dfByNorm.get(norm(o.codigo)), 'código do Omie = código da tabela');
  for (const m of texto.matchAll(/\b0?(\d{9,10})\b/g)) if (dfByNorm.has(norm(m[1])) && norm(m[1]) !== norm(o.codigo)) add(dfByNorm.get(norm(m[1])), 'código ' + m[1] + ' citado no Omie');
  const modelos = [...new Set([...texto.toUpperCase().matchAll(/\b(SGT|MXT|RNT)\s?-?\s?([0-9]{3,5}[A-Z]?)\b/g)].map((m) => m[1] + m[2]))];
  for (const mod of modelos) { const hits = df.filter((p) => p.k.includes(mod) && !new RegExp(mod + '[0-9]').test(p.k)); for (const h of hits.slice(0, 10)) add(h, 'modelo ' + mod + ' no nome da tabela', 0.9); }
  const simS = df.map((p) => ({ p, s: sim(o.descricao, p.nome) })).filter((x) => x.s >= 0.75).sort((a, b) => b.s - a.s).slice(0, 4);
  for (const { p, s } of simS) add(p, 'nome parecido (' + Math.round(s * 100) + '%)', s * 0.8);

  // Delta
  const dm = String(o.codigo).toUpperCase().match(/^DT-([A-Z]{2,4})0*(\d{1,3})(?:\.?([A-Z]+))?/);
  for (const r of deltaRows) {
    const [sig, num] = r.ref.split('-');
    if (dm && dm[1] === sig && Number(dm[2]) === Number(String(num).split('.')[0])) add(r, 'código Delta DT-' + sig + num);
    if (o.ean && r.ean && String(o.ean).trim() === String(r.ean).trim()) add(r, 'EAN igual');
    if (new RegExp('\\b' + r.ref.replace('.', '\\.') + '\\b').test(texto.toUpperCase())) add(r, 'código ' + r.ref + ' citado');
  }
  // EAATA
  for (const r of eaata) { const s = Math.min(sim(o.descricao, r.nome), sim(r.nome, o.descricao) + 0.25); if (key(o.descricao) === key(r.nome)) add(r, 'nome idêntico'); else if (s >= 0.75) add(r, 'nome parecido (' + Math.round(s * 100) + '%)', s * 0.8); }
  for (const r of ev) if (new RegExp('\\b' + r.ref + '\\b').test(texto.toUpperCase())) add(r, 'código EV ' + r.ref + ' citado');

  if (!cands.size) continue;
  const lista = [...cands.values()].sort((a, b) => b.motivos.length - a.motivos.length || b.score - a.score).slice(0, 8);
  out.push({ codigo_produto: o.codigo_produto, codigo: o.codigo, descricao: o.descricao, detalhe: String(o.descr_detalhada || '').slice(0, 200), marca: o.marca || '', ean: o.ean || '', valor_atual: Number(o.valor_unitario) || 0, candidatos: lista,
    ja_bate: lista.some((c) => Math.abs(c.preco_tabela - (Number(o.valor_unitario) || 0)) < 0.01) });
}
fs.writeFileSync(path.join(DIR, 'omie_tabela_candidatos.json'), JSON.stringify(out, null, 1));
const st = { ativos: omie.filter((o) => o.inativo !== 'S').length, com_candidato: out.length, ja_bate_com_algum: out.filter((x) => x.ja_bate).length, sem_candidato_por_marca: {} };
const comC = new Set(out.map((x) => x.codigo_produto));
for (const o of omie) if (o.inativo !== 'S' && !comC.has(o.codigo_produto)) st.sem_candidato_por_marca[o.marca || '(sem)'] = (st.sem_candidato_por_marca[o.marca || '(sem)'] || 0) + 1;
console.log(JSON.stringify(st, null, 1));
