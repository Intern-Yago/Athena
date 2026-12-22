#!/usr/bin/env node
/*
 * Vistoria de preços do site contra as tabelas oficiais (ordem do Yago, 10/12/2026).
 *
 *  - Sigma Tools: (lista + IPI + ICMS-ST) × 1,40 × 1,10 = valor_venda_40 × 1,10 (DF 09_11), produto e opções, pelo SKU.
 *  - EAATA: tabela OUT-26, coluna FORA SP – CNPJ com IE, à vista (cartão 12x da mesma coluna);
 *           linha EV: catálogo eaata_ev_com_preco.pdf, mesma coluna (catalogos/eaata_ev_valores.json).
 *  - Delta: coluna PMA da lista de preços (sem IPI, sem markup).
 *  - Lapek, Mahovi e as demais marcas: preço oculto no site (is_price_visible = false). O valor guardado não é apagado.
 *  - Produto de marca com tabela que não está na tabela: preço oculto, valor guardado intacto.
 *
 * Preço sobe ou desce para ficar igual à tabela. Simula por padrão; grava com --apply (backup antes).
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { query, getPool } = require('../services/db');

const APPLY = process.argv.includes('--apply');
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-10');
const SIGMA = 'brand_sigmatools', EAATA = 'brand_1790019814846', DELTA = 'brand_delta', DIVERSOS = 'brand_diversos';

const r2 = (n) => Math.round(n * 100) / 100;
const norm = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');

// ---------- tabelas ----------
const df = require('../data/produtos_df_09_11_calculados.json');
const dfArr = Array.isArray(df) ? df : Object.values(df);
const sigma = new Map(dfArr.map((p) => [norm(p.codigo), r2(p.valor_venda_40 * 1.1)]));
// Sem SKU numérico: casa pelo modelo (SGT-0528A, SGT-DUON...) no começo da descrição da tabela.
const modeloKey = (s) => String(s || '').toUpperCase().replace(/^GT-/, 'SGT-').replace(/[\s-]+/g, '');
const porModelo = new Map();
for (const p of dfArr) {
  const m = String(p.descricao_pdf || '').toUpperCase().match(/^((?:SGT|MXT|RNT)[\s-]?[A-Z0-9]+(?:-[A-Z]{1,3}(?=\s))?)(?=\s|$|-\s)/);
  if (!m) continue;
  const k = modeloKey(m[1]);
  if (!porModelo.has(k)) porModelo.set(k, []);
  porModelo.get(k).push({ codigo: p.codigo, desc: p.descricao_pdf, preco: r2(p.valor_venda_40 * 1.1) });
}
function sigmaPorModelo(p) {
  const cands = [];
  const fontes = [p.sku, ...(String(p.name).toUpperCase().match(/\b(?:SGT|MXT|RNT|GT)[\s-]?[A-Z0-9]{3,}\b/g) || [])];
  for (const f of fontes) {
    let k = modeloKey(f);
    for (const tentativa of [k, k.replace(/(110V|127V|220V).*$/, '')]) {
      if (porModelo.has(tentativa)) { cands.push(...porModelo.get(tentativa)); break; }
    }
    if (cands.length) break;
  }
  if (!cands.length) return null;
  const precos = [...new Set(cands.map((c) => c.preco))];
  if (precos.length === 1) return { preco: precos[0], fonte: 'sigma_df_09_11', ref: cands[0].codigo + ' (modelo)' };
  // vários tamanhos/versões com preços diferentes: só aceita se o preço atual já é um deles
  const atual = r2(Number(p.price) || 0);
  if (precos.includes(atual)) return { preco: atual, fonte: p.price_source, ref: 'modelo com versões; preço atual confere' };
  return { ambiguo: cands.map((c) => `${c.codigo} ${c.desc} = ${c.preco}`).join(' / ') };
}

const delta = JSON.parse(fs.readFileSync(path.join(DIR, 'tabela_delta_pma_05_10_26.json'), 'utf8'));
const deltaCode = (sku) => {
  const s = String(sku || '').toUpperCase().replace(/^DT-/, '');
  const m = s.match(/^([A-Z]{2,4})-?(\d{2,3})(?:\.?([A-Z]+))?$/);
  if (!m) return null;
  const c = `${m[1]}-${m[2]}${m[3] ? '.' + m[3] : ''}`;
  return delta[c] ? c : null;
};

const eTab = JSON.parse(fs.readFileSync(path.join(DIR, 'tabela_eaata_out26_fora_sp_cnpj.json'), 'utf8'));
const eByName = new Map(eTab.map((x) => [x.nome, x]));
const ev = new Map(require('../../catalogos/eaata_ev_valores.json').map((x) => [x.code, { avista: x.price, cartao12: x.card_total }]));
const E = (nome) => { const x = eByName.get(nome); if (!x) throw new Error('EAATA sem linha na tabela: ' + nome); return x; };

// produto do site → linha da tabela EAATA (conferido item a item)
const EAATA_MAP = {
  prod_omie_11878089322: '394 e 399 - 1 ano atualização Pacote (Veículos de passeio + EV + HD)',
  prod_omie_11878089316: '394 e 399 - 1 ano atualização Pacote (Veículos de passeio + EV)',
  prod_omie_11878089318: '394 e 399 - 1 ano atualização Pacote (Veículos de passeio + HD)',
  prod_omie_11877750215: '394 + KIT CABOS EV (18 cabos + Jumper Kit)',
  prod_omie_11877758157: '399 + KIT CABOS EV (18 cabos + Jumper Kit)',
  prod_omie_11878089480: 'Adaptador PROG360BOX - 1 ano atualização',
  prod_omie_11878089521: 'ADAS 360 PRO - X431 - Ativação - code:701010027',
  prod_omie_11878089508: 'ADAS THINKCAR - Ativação - Master2, Master X, MAX, 394, 399 e EAATA 90',
  prod_omie_11877771257: 'CABO PROG DQ200',
  prod_omie_11877772096: 'CABO PROG DQ200 + EXTENSOR',
  prod_omie_11877771342: 'CABO PROG DQ250',
  prod_omie_11877772134: 'CABO PROG DQ250 + EXTENSOR',
  prod_omie_11877773586: 'CABO PROG DQ200 + CABO PROG DQ250 + EXTENSOR',
  prod_omie_11877770895: 'CABO TOYOTA BYPASS - RAV4 E LEXUS',
  prod_omie_11877769926: 'CABO TOYOTA CH2 - IMMOBOX TMLF18D E TMLF15 (CAMRY - RAV4)',
  prod_omie_11877770187: 'CABO TOYOTA CH3 - IMMOBOX TMLF12 (HIGHLANDER - ALPHARD - VELLFIRE)',
  prod_omie_11877771017: 'CABO UNITÁRIO - HD',
  prod_omie_11878089434: 'EAATA 360 PRO - 1 ano atualização',
  prod_omie_11878089465: 'EAATA 360 PRO - Combo 1 de atualização (Veículos de passeio + EV)',
  prod_omie_11878089414: 'EAATA 90 - 1 ano atualização',
  prod_omie_11878089296: 'EV Software 1 ano de atualização - THINKCAR',
  prod_omie_11878089443: 'EV Software 360 - Ativação ou 1 ano de atualização',
  prod_omie_11877774433: 'HD FOR MAX / MASTER X / 394 (sem cabos) - 1 ano Ativação',
  prod_omie_11878089270: 'HD Master 2, X, MAX, 394 - Pacote 1 ano de atualização',
  prod_omie_11877774100: 'KIT CABOS EV 360 + 1 ANO SOFTWARE',
  prod_omie_11877769541: 'KIT CABO TOYOTA (KIT NOVO + CH1) - 2014+',
  prod_omie_11877774193: 'KIT CABOS EV 360 - SEM O SOFTWARE',
  prod_omie_11878088887: 'THINKCAR TTE 780 (oil heat) - EAATA RESTANTE BRASIL',
  prod_omie_11878089278: 'Platinum S10 / Master / Thinktool Master2',
  prod_omie_11878089283: 'Platinum S10 PRO e S20 / Thinktool Master X / MAX / 394 / 399',
  prod_omie_11878089272: 'Platinum S8 / Thinktool Master SE / Thinktool lite / Thinktool lite 2',
  prod_omie_11878089268: 'Reader HD - Atualização Pacote Brasil - 1 ano',
  prod_omie_11877757221: '399',
  prod_omie_11878089497: 'SFD VW - 1 ano - 360-EAATA 90-THINKCAR (Master 2 ou X / MAX / 394 / 399)',
  prod_omie_11878089489: 'TOKEN RENAULT - 10 TOKENS - 360 - EAATA 90 - Thinkcar',
  'prod_eaata_adaptador-extensor-t': 'CABO PROG DQ200',
  'prod_eaata_adaptador-tomada-dq2': 'CABO PROG DQ250',
  prod_1790717203446: 'Adaptador PROG360BOX - Compatível com PROG Thinkcar / Launch',
  'prod_eaata_adaptador-ins-db1-pa': 'Adaptador Trava MQB',
  'prod_eaata_adaptador-v4-leitura': 'Adaptador Fujitsu',
  prod_1790717317368: 'AUXILIAR DE PARTIDA EAATA - EJS 120',
  'prod_eaata_ttk-333': 'CARRINHO DE FERRAMENTAS TTK 333',
  'prod_eaata_ttk-88': 'CARRINHO DE FERRAMENTAS HIBRIDO/ELETRICO - TTK 88',
  'prod_eaata_tpc-400': 'CARRINHO THINKCAR TPC 400',
  'prod_eaata_eaata-toyota-4a-bypa': 'CABO TOYOTA BYPASS - RAV4 E LEXUS',
  prod_1790717730558: 'ECT PRO - CANETA TESTE EAATA',
  prod_1790717925829: 'EPD - ESTABILIZADOR EAATA',
  prod_1790717601334: 'EVE PRO - CAMERA EAATA',
  'prod_eaata_venu-i-pro': 'VENU I PRO',
  'prod_eaata_kit-cabos-ev-package': 'KIT CABOS EV (18 cabos + Jumper Kit) - SEM O SOFTWARE - THINKCAR',
  'prod_eaata_ev-detection-tool-up': 'KIT CABOS EV 360 - SEM O SOFTWARE',
  'prod_eaata_kit-de-cabos-familia': 'KIT CABO TOYOTA (KIT NOVO + CH1) - 2014+',
  'prod_eaata_tfj-340': 'MACACO HIDRAULICO TFJ 340',
  'prod_eaata_maleta-com-20-conect': 'MALETA DE CONECTORES MÁQUINA DE ÓLEO DE CÂMBIO',
  'prod_eaata_mcu-3-adaptador-para': 'MCU3 (Adaptador para leitura de Módulos)',
  'prod_eaata_mcu-5-adaptador-prog-5': 'MCU 5 - ADAPTADOR MERCEDES BENZ (PROG 5)',
  'prod_eaata_scope-box': 'SCOPE BOX (Osciloscópio)',
  'prod_eaata_ecm-45': 'ECM 45 - AIRBAG',
  'prod_eaata_prog-5': 'PROG 5 - INCLUSO ADAPTADOR RH850 (LANÇAMENTO)',
  prod_1790020231902: '360 PRO',
  prod_1790020380356: 'EAATA 90',
  'prod_eaata_adas-eaata': 'THINKCAR ADAS',
  prod_eaata_tbt360pro: 'TBT 360 PRO',
  'prod_eaata_m-tester': 'M-TESTER',
};
// opções (variants) EAATA: sku da opção → linha da tabela
const EAATA_VAR = {
  'DIAGNÓSTICO ADPT PROG360BOX- CLIENTE': 'Adaptador PROG360BOX - Cliente que já tem o Adaptador - Frete incluso',
  'DIAGNÓSTICO KIT EV': 'KIT EV (18 cabos + Jumper Kit + 2 anos de software) - THINKCAR',
  'ECM-45-AIRBAG': 'ECM 45 - AIRBAG',
  'ECM-45-HD': 'ECM 45 - HD (PESADO)',
  'ECM-45-AIRBAG-HD': 'ECM 45 - AIRBAG + HD (PESADO)',
  'EAATA 90': 'EAATA 90',
  'EAATA 90+P': 'EAATA 90 + PROG',
  'SCANNER EAATA  90 + P+M': 'EAATA 90 + PROG + MCU3',
  'SCANNER EAATA 90+ S+B': 'EAATA 90 + SCOPE BOX (Osciloscópio)',
  'EAATA 90 + PROG + MCU + SCOPE': 'EAATA 90 + PROG + MCU3 + SCOPE BOX (Osciloscópio)',
};

// Sigma com SKU fora do padrão, ligado à linha da tabela à mão
const SIGMA_MANUAL = { prod_sigma_galao_tanque_para_transporte_e_abastecimento_: '0699990131' };

// ---------- regra por produto ----------
function alvo(p) {
  const b = p.brand_id;
  if (b === SIGMA) {
    const t = sigma.get(norm(SIGMA_MANUAL[p.id] || p.sku));
    if (t) return { preco: t, fonte: 'sigma_df_09_11' };
    // SKU numérico de peça que não está na tabela: não adivinha pelo nome (ex.: kit bico da SGT-3820 ≠ pistola SGT-3820)
    if (/^\d{8,}$/.test(String(p.sku || '').trim())) return null;
    const m = sigmaPorModelo(p);
    if (m && m.ambiguo) { p._ambiguo = m.ambiguo; return null; }
    return m;
  }
  if (b === DELTA) { const c = deltaCode(p.sku); return c ? { preco: delta[c].pma, fonte: 'delta_pma_05_10_26', ref: c } : null; }
  if (b === EAATA) {
    if (EAATA_MAP[p.id]) { const x = E(EAATA_MAP[p.id]); return { preco: x.avista, cartao: x.cartao12, fonte: 'eaata_out26_cnpj', ref: x.nome }; }
    const v = ev.get(String(p.sku || '').toUpperCase());
    return v ? { preco: v.avista, cartao: v.cartao12, fonte: 'eaata_ev_catalogo', ref: p.sku } : null;
  }
  return null;
}
function alvoVar(p, v) {
  if (p.brand_id === SIGMA) {
    const t = sigma.get(norm(v.sku));
    if (t) return { preco: t };
    const m = sigmaPorModelo({ sku: v.sku, name: '', price: v.price });
    return m && !m.ambiguo ? { preco: m.preco } : null;
  }
  if (p.brand_id === EAATA && EAATA_VAR[v.sku]) return { preco: E(EAATA_VAR[v.sku]).avista };
  if (p.brand_id === DELTA) { const c = deltaCode(v.sku); return c ? { preco: delta[c].pma } : null; }
  return null;
}

(async () => {
  const { rows } = await query(`SELECT p.*, b.name AS marca FROM products p LEFT JOIN brands b ON b.id = p.brand_id ORDER BY b.name, p.status, p.name`);
  const plano = [];
  for (const p of rows) {
    if (p.brand_id === DIVERSOS) continue; // marca oculta, não aparece no site
    const preco = Number(p.price) || 0;
    const ch = {};
    const notas = [];
    let comTabela = [SIGMA, EAATA, DELTA].includes(p.brand_id);
    const a = comTabela ? alvo(p) : null;

    if (!comTabela) {
      if (p.is_price_visible) { ch.is_price_visible = false; notas.push('marca sem tabela no site: preço oculto'); }
    } else if (!a) {
      if (p._ambiguo) notas.push('modelo com várias versões na tabela: ' + p._ambiguo);
      if (p.is_price_visible){ ch.is_price_visible = false; notas.push('fora da tabela: preço oculto'); }
      else notas.push('fora da tabela (já oculto)');
    } else {
      if (Math.abs(preco - a.preco) >= 0.01) { ch.price = a.preco; ch.preco_venda = a.preco; ch.price_source = a.fonte; }
      else if (Math.abs((Number(p.preco_venda) || 0) - a.preco) >= 0.01) ch.preco_venda = a.preco;
      if (!p.is_price_visible && p.brand_id !== SIGMA) { ch.is_price_visible = true; notas.push('preço passa a aparecer'); }
      if (a.cartao && Math.abs((Number(p.installment_total_price) || 0) - a.cartao) >= 0.01) { ch.installment_total_price = a.cartao; ch.installment_count = 12; }
    }

    // opções
    const vars = Array.isArray(p.variants) ? p.variants : [];
    let varsMud = false;
    const novas = vars.map((v) => {
      if (v.price === undefined || v.price === null || v.price === '') return v;
      const av = alvoVar(p, v);
      if (!av) { notas.push(`opção "${v.name}" fora da tabela (R$ ${v.price})`); return v; }
      if (Math.abs(Number(v.price) - av.preco) < 0.01) return v;
      varsMud = true;
      notas.push(`opção "${v.name}": ${v.price} → ${av.preco}`);
      return { ...v, price: av.preco, priceSource: 'tabela_10_12' };
    });
    if (varsMud) ch.variants = novas;

    // base com preço de peça (SKU errado) e opções com o preço do equipamento: a base passa a ser a menor opção
    const precosOp = novas.map((v) => Number(v.price) || 0).filter((x) => x > 0);
    const base = ch.price ?? preco;
    const opcaoUsaBase = novas.some((v) => v.price === undefined || v.price === null || v.price === '' || Number(v.price) === 0);
    if (comTabela && !opcaoUsaBase && precosOp.length && base > 0 && base < 0.5 * Math.min(...precosOp)) {
      const menor = Math.min(...precosOp);
      if (Math.abs(menor - preco) < 0.01) { delete ch.price; delete ch.preco_venda; delete ch.price_source; }
      else {
        ch.price = menor; ch.preco_venda = menor; ch.price_source = 'menor_opcao_tabela';
        notas.push(`base R$ ${base} muito abaixo das opções: passa para a menor opção (R$ ${menor})`);
      }
    }

    if (Object.keys(ch).length || notas.length)
      plano.push({ id: p.id, marca: p.marca, status: p.status, nome: p.name, sku: p.sku, antes: preco, depois: ch.price ?? preco, ref: a?.ref || '', ch, notas, visivel: p.is_price_visible });
  }

  const mud = plano.filter((x) => Object.keys(x.ch).length);
  const csv = ['marca;status;id;nome;sku;preco_antes;preco_tabela;variacao_%;mudancas;observacoes'];
  for (const x of plano) {
    const pct = x.antes ? (((x.depois - x.antes) / x.antes) * 100).toFixed(1) : '';
    csv.push([x.marca, x.status, x.id, x.nome, x.sku, x.antes, x.depois, pct, Object.keys(x.ch).join(','), x.notas.join(' | ')]
      .map((v) => String(v ?? '').replace(/;/g, ',').replace(/\n/g, ' ')).map((v) => (/^-?\d+(\.\d+)?$/.test(v) ? v.replace('.', ',') : v)).join(';'));
  }
  fs.writeFileSync(path.join(DIR, 'precos_vistoria_simulacao.csv'), csv.join('\n'));

  const resumo = {};
  for (const x of mud) {
    const k = x.marca; resumo[k] = resumo[k] || { produtos: 0, sobe: 0, desce: 0, ocultar: 0, mostrar: 0, opcoes: 0, parcelamento: 0 };
    const r = resumo[k]; r.produtos++;
    if (x.ch.price !== undefined) (x.ch.price > x.antes ? r.sobe++ : r.desce++);
    if (x.ch.is_price_visible === false) r.ocultar++;
    if (x.ch.is_price_visible === true) r.mostrar++;
    if (x.ch.variants) r.opcoes++;
    if (x.ch.installment_total_price) r.parcelamento++;
  }
  console.table(resumo);
  console.log('Simulação em', path.join(DIR, 'precos_vistoria_simulacao.csv'));
  if (!APPLY) { console.log('Nada gravado (use --apply).'); process.exit(0); }

  // ---------- aplicar ----------
  const ids = mud.map((x) => x.id);
  const bk = await query('SELECT * FROM products WHERE id = ANY($1)', [ids]);
  const bkFile = path.join(DIR, `backup_precos_vistoria_${Date.now()}.json`);
  fs.writeFileSync(bkFile, JSON.stringify(bk.rows));
  console.log('Backup:', bkFile, bk.rows.length, 'produtos');

  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    for (const x of mud) {
      const cols = Object.keys(x.ch);
      const sets = cols.map((c, i) => `${c} = $${i + 2}${c === 'variants' ? '::jsonb' : ''}`);
      const vals = cols.map((c) => (c === 'variants' ? JSON.stringify(x.ch[c]) : x.ch[c]));
      await client.query(`UPDATE products SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, [x.id, ...vals]);
    }
    await client.query('COMMIT');
    console.log('Gravado:', mud.length, 'produtos');
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('Erro, nada gravado:', e.message);
    process.exitCode = 1;
  } finally {
    client.release();
  }
  process.exit();
})();
