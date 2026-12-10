/**
 * padronizar_titulos_sigma.cjs — rascunhos Sigma da tabela DF 09_11 (ordem do Yago, 10/12/2026):
 *   • título no padrão "Nome – MODELO – Sigma Tools" (modelo = SGT/MXT/RNT/PWR; sem o código numérico 06.../07...),
 *     sem tudo maiúsculo;
 *   • preço abaixo da tabela sobe para (lista + IPI + ST) × 1,10 × 1,40 (nunca desce);
 *   • NÃO mexe nos que não foram achados na página da Sigma, nas peças ligadas à página de outra máquina
 *     nem nos itens com código Sigma cadastrados em outra marca: vão para itens_nao_encontrados.csv.
 * Não publica nada (continuam rascunho) e não muda slug. Backup completo antes de aplicar.
 * Uso: node backend/scripts/padronizar_titulos_sigma.cjs [--apply]
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { query } = require('../services/db');
const S = require('./sigma_site.cjs');

const APPLY = process.argv.includes('--apply');
const DATA = path.resolve(__dirname, '../data');
const OUT = path.join(DATA, 'vistoria', '2026-12-10');
fs.mkdirSync(OUT, { recursive: true });
const V = JSON.parse(fs.readFileSync(path.join(DATA, 'vistoria', '2026-12-09', 'sigma_site.json')));
const DF = JSON.parse(fs.readFileSync(path.join(DATA, 'produtos_df_09_11_calculados.json')));
const dfBy = new Map(DF.map((d) => [S.nsku(d.codigo), d]));
const tabela = (d) => +(d.valor_venda_40 * 1.1).toFixed(2);

const MODEL_RE = /\b(SGT|MXT|RNT|PWR)-[A-Z]{0,3}\d[A-Z0-9]*\b/i; // exige número: SGT-PRO é linha, não modelo
const LOWER = new Set(['de', 'da', 'do', 'das', 'dos', 'para', 'com', 'e', 'em', 'a', 'o', 'as', 'os', 'sem', 'por', 'à', 'ao', 'aos', 'na', 'no', 'nas', 'nos', 'ou', 'x']);
const UPPER = new Set(['MXT', 'SGT', 'EVA', 'ATF', 'LED', 'USB', 'PU', 'PVC', 'ABS', 'UV', 'SDS', 'HP', 'PSI', 'BPM', 'RPM', 'II', 'III', 'IV', 'NPT', 'BSP', 'CR-V', 'CR-MO', 'DA', 'TPMS', 'GNV', 'GLP', 'ARLA', 'DPF', 'EGR', 'ABNT', 'INMETRO', 'NBR', 'TIG', 'MIG', 'MMA', 'CO2', 'SAE', 'OBD', 'OBD2', 'API', 'AC', 'DC']);
const UNIT = [[/^(\d+(?:[.,]\d+)?)(mm|cm|m|ml|l|g|kg|w|v|nm|ah|bar|psi|hp|rpm|bpm|j|pol)$/i, (m, n, u) => {
  const map = { mm: 'mm', cm: 'cm', m: 'm', ml: 'ml', l: 'L', g: 'g', kg: 'kg', w: 'W', v: 'V', nm: 'Nm', ah: 'Ah', bar: 'bar', psi: 'PSI', hp: 'HP', rpm: 'RPM', bpm: 'BPM', j: 'J', pol: 'pol' };
  return n + map[u.toLowerCase()];
}]];

// Acentos que o Omie perde
const ACENTO = {
  seguranca: 'segurança', japones: 'japonês', rapido: 'rápido', rapida: 'rápida', conversao: 'conversão', aco: 'aço',
  pneumatico: 'pneumático', pneumatica: 'pneumática', eletrico: 'elétrico', eletrica: 'elétrica', hidraulico: 'hidráulico',
  hidraulica: 'hidráulica', automatico: 'automático', automatica: 'automática', metalico: 'metálico', metalica: 'metálica',
  plastico: 'plástico', plastica: 'plástica', agua: 'água', oleo: 'óleo', pressao: 'pressão', camara: 'câmara', femea: 'fêmea',
  tecnico: 'técnico', magnetico: 'magnético', magnetica: 'magnética', diametro: 'diâmetro', ceramica: 'cerâmica', valvula: 'válvula',
  valvulas: 'válvulas', particulas: 'partículas', mecanico: 'mecânico', mecanica: 'mecânica', pistao: 'pistão', calibracao: 'calibração',
  extensao: 'extensão', conexao: 'conexão', borracha: 'borracha', lamina: 'lâmina', laminas: 'lâminas', cambio: 'câmbio', polimeros: 'polímeros',
  nao: 'não', 'cinzél': 'cinzel', reservatorio: 'reservatório', acessorio: 'acessório', acessorios: 'acessórios', protecao: 'proteção', vacuo: 'vácuo', proxima: 'próxima',
};

function caseWord(w, first) {
  if (!w) return w;
  const core = w.replace(/^[("“]+|[)",.;:”]+$/g, '');
  const pre = w.slice(0, w.indexOf(core));
  const post = w.slice(w.indexOf(core) + core.length);
  let c = core;
  const up = core.toUpperCase();
  if (/^sgt-pro$/i.test(core)) c = 'SGT-Pro';
  else if (/^p\/$/i.test(core)) c = 'para';
  else if (/^c\/$/i.test(core)) c = 'com';
  else if (/^s\/$/i.test(core)) c = 'sem';
  else if (UPPER.has(up)) c = up;
  else if (MODEL_RE.test(core) || /^[A-Z]{1,4}-?\d/i.test(core) && /\d/.test(core) && /[A-Z]/i.test(core) && !UNIT[0][0].test(core)) c = up; // códigos tipo FR03, SP-40
  else if (UNIT[0][0].test(core)) c = core.replace(UNIT[0][0], UNIT[0][1]);
  else if (/\d/.test(core)) c = core.toLowerCase().replace(/x/g, 'x'); // 60x90, 1/2", 2,2"
  else if (!first && LOWER.has(core.toLowerCase())) c = core.toLowerCase();
  else {
    const low = ACENTO[core.toLowerCase()] || core.toLowerCase();
    c = low.charAt(0).toUpperCase() + low.slice(1);
  }
  return pre + c + post;
}

function buildTitle(name) {
  let n = String(name)
    .replace(/&#8217;|&rsquo;/g, '’').replace(/&#8221;|&rdquo;/g, '"').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/[″”]/g, '"')
    .replace(/\b([pcs])\/(?=\S)/gi, '$1/ '); // "P/detalhamento" → "P/ detalhamento"
  let model = (n.match(MODEL_RE) || [])[0];
  // "para Tanque SGT-3601": o modelo é do outro produto, fica no nome
  if (model && new RegExp(`\\bpara\\b[^–-]*${model}`, 'i').test(n)) model = '';
  n = n
    .replace(/\b\d{10}\b/g, ' ') // código numérico da Sigma (06..., 07...)
    .replace(/SGT\s+TOOLS|SGT\s+CHEMICALS|Sigma\s+Tools/gi, ' ')
    .replace(model ? MODEL_RE : /$^/, ' ')
    .replace(/\s+[-–—]\s*|\s*[-–—]\s+/g, ' ') // separadores soltos viram espaço
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/[-–—,\s]+$/, '');
  const words = n.split(' ').filter(Boolean);
  const nome = words.map((w, i) => caseWord(w, i === 0)).join(' ');
  return { titulo: model ? `${nome} – ${model.toUpperCase()} – Sigma Tools` : `${nome} – Sigma Tools`, model: model ? model.toUpperCase() : '' };
}

const csv = (rows) => '﻿' + rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');

(async () => {
  const { rows } = await query(`SELECT p.*, b.name AS brand_name FROM products p LEFT JOIN brands b ON b.id = p.brand_id WHERE p.status = 'draft'`);
  const alvo = rows.filter((p) => [p.sku, p.omie_code].some((c) => c && dfBy.has(S.nsku(c))));
  const fazer = [];
  const soPreco = [];
  const naoAchados = [['motivo', 'id', 'marca', 'titulo_atual', 'sku', 'descricao_na_tabela', 'preco_atual', 'preco_tabela', 'pagina_sigma_ligada']];
  for (const p of alvo) {
    const d = dfBy.get(S.nsku(p.sku)) || dfBy.get(S.nsku(p.omie_code));
    const r = V[p.id];
    let motivo = '';
    if (p.brand_id !== 'brand_sigmatools') motivo = `Código da tabela Sigma, mas cadastrado na marca ${p.brand_name || p.brand_id}`;
    else if (!r || !r.como) motivo = 'Não encontrado na página da Sigma';
    else if (/-DUP\b/i.test(`${p.sku} ${p.name} ${p.omie_code}`)) motivo = 'SKU marcado como duplicado (DUP): conferir antes';
    else if (r.sigmaCodigo && S.nsku(r.sigmaCodigo) !== S.nsku(p.sku)) motivo = 'Peça/acessório ligado à página de outro produto da Sigma';
    if (motivo) {
      if (+p.price < tabela(d) - 0.01) soPreco.push({ p, precoNovo: tabela(d) });
      naoAchados.push([motivo, p.id, p.brand_name, p.name, p.sku, d.descricao_pdf, p.price, tabela(d), r?.sigmaUrl || '']);
      continue;
    }
    const { titulo, model } = buildTitle(p.name);
    const precoNovo = +p.price < tabela(d) - 0.01 ? tabela(d) : null;
    fazer.push({ p, titulo, model, precoNovo, tab: tabela(d) });
  }
  fs.writeFileSync(path.join(OUT, 'itens_nao_encontrados.csv'), csv(naoAchados));
  fs.writeFileSync(path.join(OUT, 'titulos_sigma_simulacao.csv'), csv([
    ['id', 'sku', 'titulo_atual', 'titulo_novo', 'modelo', 'preco_atual', 'preco_novo', 'preco_tabela'],
    ...fazer.map((f) => [f.p.id, f.p.sku, f.p.name, f.titulo, f.model, f.p.price, f.precoNovo ?? '', f.tab]),
  ]));
  // título novo não pode repetir o de outro produto
  const nomes = new Map();
  for (const p of rows.concat((await query(`SELECT id, name FROM products WHERE status <> 'draft'`)).rows)) nomes.set(p.name.trim().toLowerCase(), p.id);
  const colisao = fazer.filter((f) => { const o = nomes.get(f.titulo.toLowerCase()); return o && o !== f.p.id; });
  for (const f of colisao) f.titulo = f.p.name; // mantém o atual
  const muda = [...fazer.filter((f) => f.titulo !== f.p.name || f.precoNovo), ...soPreco.map((x) => ({ ...x, titulo: x.p.name }))];
  console.log('títulos que colidiriam com outro produto (mantidos):', colisao.map((f) => f.p.id));
  fs.writeFileSync(path.join(OUT, 'precos_sigma_simulacao.csv'), csv([['id', 'titulo', 'preco_atual', 'preco_novo'],
    ...muda.filter((f) => f.precoNovo).map((f) => [f.p.id, f.p.name, f.p.price, f.precoNovo])]));
  console.log({ rascunhos_da_tabela: alvo.length, nao_encontrados: naoAchados.length - 1, a_padronizar: fazer.length, com_mudanca: muda.length, precos_a_subir: fazer.filter((f) => f.precoNovo).length + soPreco.length });
  if (!APPLY) { console.log('Simulação. Arquivos em', OUT); process.exit(0); }

  const backup = path.join(OUT, `backup_titulos_sigma_${Date.now()}.json`);
  fs.writeFileSync(backup, JSON.stringify(muda.map((f) => f.p), null, 1));
  let ok = 0;
  for (const f of muda) {
    const sets = ['name = $2'];
    const vals = [f.p.id, f.titulo];
    if (f.precoNovo) { sets.push('price = GREATEST(price, $3)'); vals.push(f.precoNovo); }
    const r = await query(`UPDATE products SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1 AND status = 'draft'`, vals);
    ok += r.rowCount;
  }
  console.log('aplicado:', ok, '| backup:', backup);
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
