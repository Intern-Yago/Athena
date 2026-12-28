#!/usr/bin/env node
/* Gera etiquetas de preço A4 (2 × 9) com preço da tabela Sigma DF 09_11:
   (lista + IPI + ICMS-ST) × 1,10 × 1,40. Só lê arquivos locais; não altera Omie nem site.
   Uso: node backend/scripts/etiquetas_preco_sigma.cjs "<saída.pdf>" [--itens lista.json]
   lista.json = [[nome, código Omie, código na tabela, EAN, preço fixo?, fonte do preço?], ...]
   Preço fixo só para marca fora da tabela Sigma (ex.: Delta PMA, Lapek Omie), com a fonte escrita. */
const fs = require('fs'); const path = require('path');
const { chromium } = require('playwright');
const T = require('../data/produtos_df_09_11_calculados.json');
const norm = (c) => String(c).replace(/^0+/, '');
const tab = new Map(T.map((t) => [norm(t.codigo), t]));

// [nome na etiqueta, código Omie, código na tabela, EAN (vazio = sem código de barras)]
// EAN dos químicos = código lido no frasco pelo bipper (~/Documentos/bipper/contagem.json); o EAN do site está trocado.
const ITENS_PADRAO = [
  ['Lava autos neutro 500ml - SGT-Wash', '0103000201', '103000201', '0810231670084'],
  ['Toalha c/ borda 40x60 amarela', '1801010410', '1801010410', '7908276656231'],
  ['Toalha secagem 50x80 roxa', '1801010402', '1801010402', '7908276656224'],
  ['Toalha microfibra 40x40 cinza', '1801010101', '1801010101', '7908276642708'],
  ['Pneu pretinho 500ml - SGT-Jet Black', '0107000601', '107000601', '0810231670299'],
  ['Selante de pneus 500ml - SGT-Glaze', '0107000201', '107000201', '0810231670251'],
  ['Renovador 500ml - SGT-Back to Black', '0107000401', '107000401', '0810231670244'],
  ['Composto polidor 500g - Único Veneto', '0101000401', '101000401', '0810231670367'],
  ['Limpador de pneu 500ml - SGT-Duon', '0103000701', '103000701', '0810231670350'],
  ['Removedor de cola 500ml - SGT-Flash', '0103000101', '103000101', '0810231670169'],
  ['Selante cerâmico 500ml - SGT-Ceramiq', '0102000201', '102000201', '0810231670145'],
  ['Cera híbrida 500ml - SGT-Hybrid Wax', '0102000101', '102000101', '0810231670152'],
  ['Limpa motor 500ml - SGT-Motor', '0103000801', '103000801', '0810231670329'],
  ['Desengraxante 1,5L - SGT-Mol', '0103000502', '103000502', '0810231670183'],
  ['Snow pump 3 em 1 - SGT-9924', '0701992400', '0701992400', '7908276622045'],
  ['Pulverizador pressurizado - SGT-3901', '0701390100', '0701390100', '7908276683046'],
  ['Sprayer multiuso - SGT-9928', '0701992800', '0701992800', '7908276606755'],
  ['Pulverizador multiuso - SGT-9947', '0701994700', '0701994700', '7908276692185'],
  ['Canhão snow foam - SGT-9999', '0701999900', '701999900', '7908276692383'],
  ['Torquímetro estalo 1/2" - SGT-TP-03', '0612010103', '0612010103', '7908276640155'],
  ['Lanterna LED giratória - SGT-8521', '0703852100', '0703852100', '7908276686092'],
];

const argItens = process.argv.indexOf('--itens');
const ITENS = argItens > 0 ? JSON.parse(fs.readFileSync(process.argv[argItens + 1], 'utf8')) : ITENS_PADRAO;
const temFixo = ITENS.some((x) => x[4] != null);

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111']; // tabela padrão EAN-13 (G = R invertido)
const R = L.map((p) => p.split('').map((b) => (b === '0' ? '1' : '0')).join(''));
const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
function eanOk(e) { if (!/^\d{13}$/.test(e)) return false; const s = e.slice(0, 12).split('').reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0); return (10 - (s % 10)) % 10 === Number(e[12]); }
function eanSvg(e) {
  const p = PAR[e[0]]; let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (p[i - 1] === 'L' ? L : G)[e[i]];
  bits += '01010'; for (let i = 7; i <= 12; i++) bits += R[e[i]]; bits += '101';
  const m = 1.5, x0 = 12, guard = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94]);
  let rects = ''; [...bits].forEach((b, i) => { if (b === '1') rects += `<rect x="${x0 + i * m}" y="0" width="${m}" height="${guard.has(i) ? 50 : 44}"/>`; });
  const t = (s, x) => `<text x="${x}" y="57" font-size="9" text-anchor="middle">${s}</text>`;
  return `<svg width="${x0 + 95 * m + 4}" height="60" viewBox="0 0 ${x0 + 95 * m + 4} 60">${rects}${t(e[0], 5)}${t(e.slice(1, 7), x0 + 24 * m)}${t(e.slice(7), x0 + 70 * m)}</svg>`;
}
const fmt = (v) => { const [i, c] = v.toFixed(2).split('.'); return [i.replace(/\B(?=(\d{3})+(?!\d))/g, '.'), c]; };

const linhas = []; const cards = [];
for (const [nome, omie, cod, ean, fixo, fonte] of ITENS) {
  if (ean && !eanOk(ean)) throw new Error('EAN inválido: ' + ean);
  let preco;
  if (fixo != null) {
    if (!fonte) throw new Error('Preço fixo sem fonte: ' + nome);
    preco = Number(fixo);
    linhas.push({ nome, omie, tabela: fonte, lista: '', ipi: '', st: '', preco });
  } else {
    const t = tab.get(norm(cod)); if (!t) throw new Error('Não está na tabela: ' + cod);
    // mesmo arredondamento do site/Omie: valor_venda_40 (já arredondado no ×1,40) × 1,10
    preco = Math.round(t.valor_venda_40 * 1.10 * 100) / 100;
    linhas.push({ nome, omie, tabela: t.codigo, lista: t.preco_lista, ipi: +t.ipi_val.toFixed(2), st: +t.st_val.toFixed(2), preco });
  }
  const [i, c] = fmt(preco);
  cards.push(`<div class="card"><div class="topo-card"><div class="nome">${nome}</div><div class="codtop">${omie}</div></div><div class="linha"><div class="bar">${ean ? eanSvg(ean) : '<div class="semean">sem código de barras</div>'}</div>
  <div class="preco"><span class="rs">R$</span><span class="int">${i}</span><span class="cent">,${c}</span><div class="avista">à vista</div></div></div></div>`);
}
const fontes = [...new Set(ITENS.map((x) => (x[4] != null ? x[5] : 'Sigma DF 09_11')))].join('; ');
const pages = []; for (let i = 0; i < cards.length; i += 18) pages.push(cards.slice(i, i + 18));
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Etiquetas de preço - teste</title><style>
@page{size:A4;margin:0} *{box-sizing:border-box} body{margin:0;font-family:Helvetica,Arial,sans-serif}
.page{width:210mm;height:297mm;padding:9mm 8mm;page-break-after:always} .page:last-child{page-break-after:auto}
.topo{font-size:8pt;margin-bottom:3mm}
.grid{display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:29.5mm;border:1px dashed #999}
.card{border:1px dashed #999;padding:2.5mm 4mm;overflow:hidden}
.topo-card{display:flex;align-items:baseline;gap:2mm;border-bottom:1px solid #000;padding-bottom:1mm}
.nome{font-weight:bold;font-size:11pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
.codtop{font-size:6.5pt;color:#444;white-space:nowrap}
.linha{display:flex;justify-content:space-between;align-items:flex-end;margin-top:1.5mm}
.semean{font-size:7pt;color:#666;width:40mm}
.preco{text-align:right;line-height:1} .rs{font-weight:bold;font-size:11pt;margin-right:1mm} .int{font-weight:bold;font-size:34pt;letter-spacing:-1px}
.cent{font-weight:bold;font-size:16pt;vertical-align:top} .avista{font-size:9pt;font-weight:bold;margin-top:1mm}
</style></head><body>${pages.map((p, n) => `<div class="page"><div class="topo">${temFixo ? `Fontes dos preços: ${fontes}.` : 'Preços pela tabela Sigma DF 09_11: (lista + IPI + ICMS-ST) × 1,10 × 1,40.'} Imprimir em A4, "Tamanho real" (100%).${pages.length > 1 ? ` Página ${n + 1}/${pages.length}.` : ''}</div><div class="grid">${p.join('')}</div></div>`).join('')}</body></html>`;

(async () => {
  const out = process.argv[2] || path.join(__dirname, '..', 'data', 'etiquetas.pdf');
  const b = await chromium.launch(); const pg = await b.newPage();
  await pg.setContent(html); await pg.pdf({ path: out, format: 'A4', printBackground: true, preferCSSPageSize: true }); await b.close();
  console.table(linhas); console.log('PDF:', out);
})().catch((e) => { console.error(e); process.exit(1); });
