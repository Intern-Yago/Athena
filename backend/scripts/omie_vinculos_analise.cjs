#!/usr/bin/env node
/*
 * SÓ LEITURA. Confere o vínculo site → Omie de cada produto/opção Sigma, EAATA e Delta.
 * Usa a foto do Omie em data/vistoria/2026-12-10/omie_snapshot_antes.json.
 *
 * Para cada item (base ou opção) decide:
 *   ok          — já ligado ao item certo do Omie
 *   vincular    — sem vínculo; achado o item certo do Omie com certeza (código idêntico)
 *   trocar      — ligado ao item errado; achado o certo com certeza
 *   desvincular — ligado a um item que é outro produto; o certo não foi achado
 *   revisar     — não dá para ter certeza (não mexe)
 *   sem_omie    — sem vínculo e sem item certo no Omie (não mexe)
 *
 * Certeza (≥ 98%) = o código do Omie é igual ao código da tabela oficial (Sigma: código numérico do DF;
 * Delta: código DT-XXX); ou igual ao SKU do site quando esse SKU é o modelo+voltagem do produto.
 * EAATA: o nome do item no Omie é igual à linha da tabela OUT-26 / catálogo EV usada no site.
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { query } = require('../services/db');

const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-10');
const SIGMA = 'brand_sigmatools', EAATA = 'brand_1790019814846', DELTA = 'brand_delta';
const r2 = (n) => Math.round(n * 100) / 100;
const norm = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
const key = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, '');

const omie = JSON.parse(fs.readFileSync(path.join(DIR, 'omie_snapshot_antes.json'), 'utf8'));
const oById = new Map(omie.map((o) => [String(o.codigo_produto), o]));
const oByKey = new Map(); // código normalizado (letras+números)
for (const o of omie) { const k = key(o.codigo); if (!oByKey.has(k)) oByKey.set(k, []); oByKey.get(k).push(o); }
const oByNum = new Map(); // código só-dígitos (Sigma)
for (const o of omie) { if (/^\d{8,}$/.test(String(o.codigo).trim())) { const k = norm(o.codigo); if (!oByNum.has(k)) oByNum.set(k, []); oByNum.get(k).push(o); } }

// o Omie da Athena tem o cadastro pelo modelo (SGT-0630) com o código Sigma no fim da descrição ("... - 0701063000")
const oByDescCod = new Map();
for (const o of omie) for (const m of String(o.descricao || '').matchAll(/\b0?(\d{9,10})\b/g)) {
  const k = norm(m[1]); if (!oByDescCod.has(k)) oByDescCod.set(k, []); oByDescCod.get(k).push(o);
}
const estoque = new Map(JSON.parse(fs.readFileSync(path.join(DIR, 'omie_estoque_snapshot.json'), 'utf8')).map((e) => [String(e.nCodProd), Number(e.nSaldo) || 0]));
const df = require('../data/produtos_df_09_11_calculados.json');
const T = new Map(df.map((p) => [norm(p.codigo), { codigo: p.codigo, desc: p.descricao_pdf, preco: r2(p.valor_venda_40 * 1.1) }]));
const modeloDe = (s) => {
  const m = String(s || '').toUpperCase().match(/\b(?:SGT|MXT|RNT)[\s-]?([0-9]{3,5}[A-Z]{0,3})\b/);
  return m ? m[1] : null;
};
const voltDe = (s) => { const m = String(s || '').toUpperCase().match(/\b(110|127|220)\s?V\b/); return m ? (m[1] === '127' ? '110' : m[1]) : null; };

const SIGMA_MANUAL = { prod_sigma_galao_tanque_para_transporte_e_abastecimento_: '0699990131' };

function itensDe(p) {
  const out = [{ p, v: null, idx: -1, sku: SIGMA_MANUAL[p.id] || p.sku, nome: p.name, preco: Number(p.price) || 0,
    link: p.omie_codigo_produto || p.omie_product_id || null }];
  (Array.isArray(p.variants) ? p.variants : []).forEach((v, idx) => {
    out.push({ p, v, idx, sku: v.sku, nome: `${p.name} / ${v.name}`, preco: Number(v.price) || Number(p.price) || 0,
      link: v.omieProductId || v.omie_codigo_produto || null });
  });
  return out;
}

// palavras que dizem O QUE é o produto (para pegar SKU do site trocado: "BATERIA" com código do "CARREGADOR")
const TIPOS = ['BATERIA','CARREGADOR','CARCACA','MARTELO','EMBOLO','MOLA','PUNHO','PORCA','TUBO','CANECO','GALAO','ESCOVA','BOINA','SUPORTE','KIT','JOGO','BICO','LAMINA','CANECA','AGULHA','CAPA','PISTOLA','CHAVE','SOQUETE','ADAPTADOR','EXTENSAO','LIXADEIRA','POLITRIZ','MANGUEIRA','ENGATE','PINO','FILTRO','REGULADOR','LUBRIFIL','PAINEL','CARRINHO','ARMARIO','BANDEJA','CINTA','PINCEL','REPARO','PECA','ROTOR','PALHETA','GATILHO','VALVULA','ANEL','ORING','PARAFUSO','CABO','PLUGUE','PLUG'];
const tiposDe = (s) => { const k = ' ' + String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ') + ' '; return TIPOS.filter((t) => k.includes(' ' + t + ' ') || k.includes(' ' + t + 'S ') || k.includes(' ' + t + 'ES ')); };
function nomeConfere(nomeSite, descTabela) {
  const a = tiposDe(nomeSite), b = tiposDe(descTabela);
  const conflito = ['BATERIA','CARREGADOR','CARCACA','MARTELO','EMBOLO','MOLA','PUNHO','PORCA','TUBO','CANECO','GALAO','ESCOVA','BOINA','LAMINA','AGULHA','ROTOR','PALHETA','GATILHO','VALVULA','ANEL','ORING','PARAFUSO'];
  const sóTabela = b.filter((t) => conflito.includes(t) && !a.includes(t));
  const sóSite = a.filter((t) => conflito.includes(t) && !b.includes(t));
  if (sóTabela.length || sóSite.length) return `nome do site (${a.join('/') || '-'}) × tabela (${b.join('/') || '-'})`;
  return '';
}
function certoSigma(it) {
  let t = T.get(norm(it.sku));
  if (!t || !/^\d{8,}$/.test(String(it.sku).trim())) {
    // SKU no formato modelo (SGT-5112-110V): acha a linha da tabela pelo modelo+voltagem
    const mod = modeloDe(it.sku) || modeloDe(it.nome); const vol = voltDe(it.sku) || voltDe(it.v ? it.v.name : '');
    if (mod) {
      const linhas = df.filter((p) => modeloDe(p.descricao_pdf) === mod && /^(SGT|MXT|RNT)/.test(String(p.descricao_pdf).toUpperCase()) && (!vol || !voltDe(p.descricao_pdf) || voltDe(p.descricao_pdf) === vol));
      if (linhas.length === 1) t = T.get(norm(linhas[0].codigo));
    }
  }
  if (!t) {
    const cand = oByKey.get(key(it.sku)) || [];
    return cand.length === 1 ? { revisar: `sem linha da tabela; Omie ${cand[0].codigo} "${cand[0].descricao}" tem o mesmo código` } : { nada: true };
  }
  const aviso = nomeConfere(it.nome, t.desc);
  const set = new Map();
  for (const o of oByNum.get(norm(t.codigo)) || []) set.set(String(o.codigo_produto), { o, como: 'código do Omie = código da tabela' });
  for (const o of oByDescCod.get(norm(t.codigo)) || []) if (!set.has(String(o.codigo_produto))) set.set(String(o.codigo_produto), { o, como: 'descrição do Omie traz o código da tabela' });
  const c = [...set.values()];
  if (!c.length) return { tabela: t, nada: true, aviso };
  if (aviso) return { tabela: t, revisar: 'possível SKU trocado no site: ' + aviso, cands: c };
  if (c.length === 1) return { o: c[0].o, tabela: t, como: c[0].como };
  // duplicado no Omie: fica com o atual se for um deles; senão o único com estoque
  const atual = c.find((x) => String(x.o.codigo_produto) === String(it.link));
  if (atual) return { o: atual.o, tabela: t, como: atual.como + ' (há duplicado no Omie: ' + c.filter((x) => x !== atual).map((x) => x.o.codigo).join(', ') + ')', dup: c.map((x) => x.o) };
  const comEst = c.filter((x) => (estoque.get(String(x.o.codigo_produto)) || 0) > 0);
  if (comEst.length === 1) return { o: comEst[0].o, tabela: t, como: comEst[0].como + ' (duplicado no Omie; este tem estoque)', dup: c.map((x) => x.o) };
  return { tabela: t, revisar: 'duplicado no Omie sem como escolher: ' + c.map((x) => `${x.o.codigo} "${x.o.descricao}" est ${estoque.get(String(x.o.codigo_produto)) || 0}`).join(' | ') };
}

function certoDelta(it) {
  const cand = oByKey.get(key(it.sku)) || [];
  if (cand.length === 1) return { o: cand[0], como: 'código Delta igual' };
  return { nada: true };
}

// EAATA: a linha da tabela usada no site para cada produto (mesmo mapa do vistoria_precos_tabelas.cjs)
function certoEaata(it) {
  // o vínculo da EAATA é pelo código do Omie igual ao SKU do site (o cadastro foi criado a partir do Omie)
  const cand = oByKey.get(key(it.sku)) || [];
  if (cand.length === 1) return { o: cand[0], como: 'código EAATA igual ao SKU do site' };
  return { nada: true };
}

(async () => {
  const { rows } = await query(`SELECT id, brand_id, status, name, sku, price, is_price_visible, omie_code, omie_codigo_produto, omie_product_id, variants
                                  FROM products WHERE brand_id = ANY($1) ORDER BY brand_id, name`, [[SIGMA, EAATA, DELTA]]);
  const res = [];
  for (const p of rows) {
    for (const it of itensDe(p)) {
      if (it.v && (it.v.price === undefined || it.v.price === null || it.v.price === '') && !it.v.sku) continue;
      const atual = it.link ? oById.get(String(it.link)) : null;
      const c = p.brand_id === SIGMA ? certoSigma(it) : p.brand_id === DELTA ? certoDelta(it) : certoEaata(it);
      let acao, motivo = '';
      if (c.revisar) { acao = 'revisar'; motivo = c.revisar; }
      else if (c.o) {
        if (atual && String(atual.codigo_produto) === String(c.o.codigo_produto)) acao = 'ok';
        else if (atual && c.dup && c.dup.some((d) => String(d.codigo_produto) === String(atual.codigo_produto))) acao = 'ok';
        else if (atual) { acao = 'trocar'; motivo = c.como; }
        else { acao = 'vincular'; motivo = c.como; }
      } else if (atual) {
        // ligado a algo, sem item certo achado: é outro produto?
        let tAtual = /^\d{8,}$/.test(String(atual.codigo).trim()) ? T.get(norm(atual.codigo)) : null;
        if (!tAtual) { const m = String(atual.descricao || '').match(/\b0?(\d{9,10})\b/); if (m) tAtual = T.get(norm(m[1])) || null; }
        const tSite = c.tabela;
        if (tAtual && tSite && tAtual.codigo !== tSite.codigo) { acao = 'desvincular'; motivo = `Omie ligado é outro item da tabela (${tAtual.codigo} ${tAtual.desc})`; }
        else if (tAtual && !tSite) { acao = 'desvincular'; motivo = `Omie ligado é o item ${tAtual.codigo} ${tAtual.desc}, que não é o SKU do site`; }
        else { acao = 'revisar'; motivo = 'ligado a item do Omie que não dá para confirmar'; }
      } else acao = 'sem_omie';
      const o = c.o || null;
      res.push({
        marca: p.brand_id === SIGMA ? 'Sigma' : p.brand_id === DELTA ? 'Delta' : 'EAATA', status: p.status, visivel: p.is_price_visible,
        id: p.id, opcao: it.v ? it.v.name : '', idx: it.idx, sku: it.sku, nome: it.nome, preco_site: it.preco,
        atual_id: atual ? atual.codigo_produto : (it.link || ''), atual_cod: atual ? atual.codigo : '', atual_desc: atual ? atual.descricao : '', atual_valor: atual ? Number(atual.valor_unitario) : '',
        certo_id: o ? o.codigo_produto : '', certo_cod: o ? o.codigo : '', certo_desc: o ? o.descricao : '', certo_valor: o ? Number(o.valor_unitario) : '',
        tabela: c.tabela ? `${c.tabela.codigo} ${c.tabela.desc} = ${c.tabela.preco}` : '',
        estoque_atual: atual ? (estoque.get(String(atual.codigo_produto)) || 0) : '', estoque_certo: o ? (estoque.get(String(o.codigo_produto)) || 0) : '',
        acao, motivo: [motivo, c.aviso && !c.revisar ? 'aviso: ' + c.aviso : ''].filter(Boolean).join(' | '),
      });
    }
  }
  // conflito: o mesmo item do Omie como "certo" de dois itens do site
  const uso = {};
  for (const r of res) if (r.certo_id) (uso[r.certo_id] = uso[r.certo_id] || []).push(r);
  for (const [oid, lst] of Object.entries(uso)) if (lst.length > 1)
    for (const r of lst) if (r.acao !== 'ok') { r.acao = 'revisar'; r.motivo = `item do Omie ${oid} serve para ${lst.length} itens do site: ` + lst.map((x) => x.id + (x.opcao ? '/' + x.opcao : '')).join(', '); }

  fs.writeFileSync(path.join(DIR, 'omie_vinculos_analise.json'), JSON.stringify(res, null, 1));
  const cols = Object.keys(res[0]);
  fs.writeFileSync(path.join(DIR, 'omie_vinculos_analise.csv'),
    [cols.join(';'), ...res.map((r) => cols.map((c) => String(r[c] ?? '').replace(/;/g, ',').replace(/\n/g, ' ')).join(';'))].join('\n'));
  const t = {};
  for (const r of res) { t[r.marca] = t[r.marca] || {}; t[r.marca][r.acao] = (t[r.marca][r.acao] || 0) + 1; }
  console.table(t);
  process.exit(0);
})();
