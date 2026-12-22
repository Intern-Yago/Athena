/**
 * Lê o texto da "Tabela EAATA OUT-26.pdf" (pdftotext -layout) e grava as 3 colunas
 * (SP / fora SP CNPJ com IE / fora SP MEI sem IE e CPF), cada uma com à vista, cartão 12x e boleto.
 * Uso: pdftotext -layout "Tabela EAATA OUT-26.pdf" /tmp/eaata.txt && node backend/scripts/parse_eaata_out26_completa.cjs /tmp/eaata.txt
 * Grava em backend/data/tabelas-preco/ (fora do git; o repositório é público). Depois: importar_tabelas_preco_crm.cjs.
 * Confere a coluna fora SP contra data/vistoria/2026-12-10/tabela_eaata_out26_fora_sp_cnpj.json.
 */
const fs = require('fs');
const path = require('path');

const txt = fs.readFileSync(process.argv[2], 'utf8');
const num = (t) => (/^x+$/i.test(t) ? null : Number(t.replace(/\./g, '').replace(',', '.')));
const out = [];
for (const line of txt.split('\n')) {
  const m = line.match(/^(\S.*?)\s{2,}((?:(?:[\d.]+|x+)\s+){4,}(?:[\d.]+|x+))\s*$/i);
  if (!m) continue;
  const toks = m[2].trim().split(/\s+/);
  if (toks.some((t) => !/^([\d.]+|x+)$/i.test(t))) continue;
  const col = (i) => {
    const [avista, cartao12, entrada, qtd, parcela] = toks.slice(i, i + 5).map(num);
    if (avista == null) return null;
    return { avista, cartao12, boleto: entrada != null && qtd != null && parcela != null ? { entrada, qtd, parcela } : null };
  };
  if (toks.length < 15) {
    // linhas só com a coluna SP (ex.: TTE 780 LUDUZ SP)
    out.push({ nome: m[1].trim(), sp: col(0), fora_sp_cnpj_ie: null, fora_sp_mei_cpf: null });
    continue;
  }
  out.push({ nome: m[1].trim(), sp: col(0), fora_sp_cnpj_ie: col(5), fora_sp_mei_cpf: col(10) });
}

const ref = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/vistoria/2026-12-10/tabela_eaata_out26_fora_sp_cnpj.json'), 'utf8'));
const byName = new Map(out.map((x) => [x.nome, x]));
const problemas = [];
for (const r of ref) {
  const x = byName.get(r.nome);
  if (!x) { problemas.push('faltou: ' + r.nome); continue; }
  const f = x.fora_sp_cnpj_ie || {};
  if (f.avista !== r.avista || (r.cartao12 != null && f.cartao12 !== r.cartao12)) problemas.push(`diferente: ${r.nome} ${JSON.stringify(f)} x ${JSON.stringify(r)}`);
}
console.log(`linhas lidas: ${out.length}; conferidas com a tabela de 10/12: ${ref.length}; problemas: ${problemas.length}`);
problemas.forEach((p) => console.log(' -', p));
if (!problemas.length) {
  const dest = path.join(__dirname, '../data/tabelas-preco/eaata_out26_completa.json');
  fs.writeFileSync(dest, JSON.stringify({ fonte: 'Tabela EAATA OUT-26.pdf', colunas: { sp: 'SP (CPF ou CNPJ)', fora_sp_cnpj_ie: 'Fora SP - CNPJ com IE', fora_sp_mei_cpf: 'Fora SP - MEI sem IE e CPF' }, itens: out }, null, 1));
  console.log('gravado', dest);
}
