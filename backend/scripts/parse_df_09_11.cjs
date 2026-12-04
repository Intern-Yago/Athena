const fs = require('fs');
const path = require('path');

const rawText = fs.readFileSync('/tmp/df_09_11.txt', 'utf8');
const lines = rawText.split('\n');

const items = [];
const lineRe = /^\s*(\d+)\s+([A-Z0-9-]{4,16})\s+(.+?)\s+(\d{8}|N\/A|—)\s+(IMPORT\.|NACIONAL)\s+([A-Z]{1,4})\s+(\d+)\s+R\$\s*([\d.,]+)\s+([\d.,]+%|N\/A|—)\s+([\d.,]+%|N\/A|—)\s+([\d.,]+%|N\/A|—)\s+([\d.,]+%|N\/A|—)\s+([\d.,]+%|N\/A|—)\s*(.*)$/;

function parseMoney(s) {
  if (!s || s === '—' || s === 'N/A') return 0;
  // R$ 1.248,69 ou R$ 1248,69 (vírgula é decimal)
  return parseFloat(String(s).replace(/\./g, '').replace(',', '.')) || 0;
}

function parsePct(s) {
  if (!s || s === '—' || s === 'N/A') return 0;
  // 23.29% ou 5.20% (ponto é decimal!)
  const clean = String(s).replace(/%/g, '').trim();
  return parseFloat(clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean) || 0;
}

for (const line of lines) {
  const m = line.match(lineRe);
  if (!m) continue;
  const itemNum = parseInt(m[1], 10);
  const codigo = m[2].trim();
  const descricao_pdf = m[3].trim();
  const ncm = m[4].trim();
  const origem = m[5].trim();
  const um = m[6].trim();
  const emb = parseInt(m[7], 10);
  const preco_lista = parseMoney(m[8]);
  const icms_pct = parsePct(m[9]);
  const pis_pct = parsePct(m[10]);
  const cofins_pct = parsePct(m[11]);
  const ipi_pct = parsePct(m[12]);
  const st_pct = parsePct(m[13]);
  const quem_recolhe_st = (m[14] || '').trim();

  const ipi_val = Number((preco_lista * (ipi_pct / 100)).toFixed(4));
  const st_val = Number((preco_lista * (st_pct / 100)).toFixed(4));
  const custo_total = Number((preco_lista + ipi_val + st_val).toFixed(4));
  const valor_venda_40 = Number((custo_total * 1.4).toFixed(2));

  items.push({
    item: itemNum,
    codigo,
    codigo_norm: codigo.replace(/^0+/, ''),
    descricao_pdf,
    ncm,
    origem,
    um,
    emb,
    preco_lista,
    ipi_pct,
    st_pct,
    quem_recolhe_st,
    ipi_val,
    st_val,
    custo_total,
    valor_venda_40
  });
}

const outPath = path.join(__dirname, '../data/produtos_df_09_11_calculados.json');
fs.writeFileSync(outPath, JSON.stringify(items, null, 2));
console.log(`Parseados ${items.length} itens de DF 09_11.pdf -> ${outPath}`);

// Checa os químicos (itens 2044 a 2079 ou códigos 101..107)
const quim = items.filter((i) => /^0?10[1-7]/.test(i.codigo));
console.log(`\n=== TODOS OS QUÍMICOS NA DF 09_11.pdf (${quim.length} itens) ===`);

// Cruzamento com auditoria_mestra_2026_12_01.json (Omie + Site)
const audit = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/auditoria_mestra_2026_12_01.json'), 'utf8'));
const siteByNorm = new Map();
for (const a of audit.items) {
  const k = String(a.sku || '').replace(/^0+/, '').toUpperCase();
  if (k) siteByNorm.set(k, a);
}

quim.forEach((q) => {
  const s = siteByNorm.get(q.codigo_norm);
  const omieP = s && s.omie_price != null ? s.omie_price.toFixed(2) : '-';
  const siteP = s ? s.site_price.toFixed(2) : '-';
  const antesP = s && s.price_before_30_11 != null ? s.price_before_30_11.toFixed(2) : '-';
  console.log(
    `${q.codigo.padEnd(10)} | Lista=${q.preco_lista.toFixed(2).padStart(6)} | ST=${String(q.st_pct + '%').padStart(6)} | Custo=${q.custo_total.toFixed(2).padStart(6)} | Venda40=${q.valor_venda_40.toFixed(2).padStart(6)} | Omie=${omieP.padStart(6)} | Site=${siteP.padStart(6)} | Antes30=${antesP.padStart(6)} | ${q.descricao_pdf}`
  );
});

// Compara DF 09_11 vs DF 03_08
const df03 = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/produtos_df_03_08_calculados.json'), 'utf8'));
const df03Map = new Map(df03.map((x) => [String(x.codigo).replace(/^0+/, ''), x]));
let subiram = 0, cairam = 0, iguais = 0, novos = 0;
for (const it of items) {
  const old = df03Map.get(it.codigo_norm);
  if (!old) { novos++; continue; }
  if (it.valor_venda_40 > old.valor_unitario + 0.05) subiram++;
  else if (it.valor_venda_40 < old.valor_unitario - 0.05) cairam++;
  else iguais++;
}
console.log(`\n=== COMPARATIVO DF 09_11 vs DF 03_08 ===`);
console.log({ total_09_11: items.length, novos_na_09_11: novos, subiram, cairam, iguais });
