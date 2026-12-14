/**
 * Lê planilhas no navegador sem biblioteca externa: CSV (vírgula ou ponto e vírgula) e Excel .xlsx
 * (primeira aba). O .xlsx é um zip; o zip é aberto com DecompressionStream e o XML com DOMParser.
 * Devolve { headers: string[], rows: string[][] } com os valores como texto.
 */

function parseCsv(text) {
  const clean = text.replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const out = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell); out.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((c) => String(c).trim() !== ''));
}

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Lê os arquivos de um zip (diretório central), devolvendo { nome: Uint8Array } só dos pedidos. */
async function readZipEntries(buffer, wanted) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Arquivo Excel inválido ou corrompido.');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const found = {};
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!wanted(name)) continue;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    const data = bytes.subarray(start, start + compSize);
    if (method === 0) found[name] = data;
    else if (method === 8) found[name] = await inflateRaw(data);
  }
  return found;
}

const colIndex = (ref) => {
  const letters = String(ref || '').replace(/\d+/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

async function parseXlsx(buffer) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Este navegador não abre .xlsx. Salve a planilha como CSV e tente de novo.');
  }
  const files = await readZipEntries(buffer, (n) => n === 'xl/sharedStrings.xml' || n === 'xl/workbook.xml'
    || n === 'xl/_rels/workbook.xml.rels' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const dec = new TextDecoder();
  const xml = (name) => (files[name] ? new DOMParser().parseFromString(dec.decode(files[name]), 'application/xml') : null);

  const shared = [];
  const ss = xml('xl/sharedStrings.xml');
  if (ss) for (const si of ss.getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));

  // Primeira aba na ordem do workbook (cai para sheet1.xml se não der para resolver)
  let sheetPath = Object.keys(files).filter((n) => n.startsWith('xl/worksheets/')).sort()[0];
  const wb = xml('xl/workbook.xml');
  const rels = xml('xl/_rels/workbook.xml.rels');
  const firstSheet = wb?.getElementsByTagName('sheet')[0];
  const rid = firstSheet?.getAttribute('r:id') || firstSheet?.getAttributeNS?.('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  if (rid && rels) {
    const rel = [...rels.getElementsByTagName('Relationship')].find((r) => r.getAttribute('Id') === rid);
    const target = rel?.getAttribute('Target')?.replace(/^\/?(xl\/)?/, '');
    if (target && files[`xl/${target}`]) sheetPath = `xl/${target}`;
  }
  const sheet = sheetPath ? xml(sheetPath) : null;
  if (!sheet) throw new Error('Não achei nenhuma aba com dados na planilha.');

  const out = [];
  for (const r of sheet.getElementsByTagName('row')) {
    const cells = [];
    for (const c of r.getElementsByTagName('c')) {
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      let val;
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
      else val = v;
      cells[colIndex(c.getAttribute('r'))] = val;
    }
    out.push(Array.from(cells, (x) => (x == null ? '' : String(x))));
  }
  return out.filter((row) => row.some((c) => c.trim() !== ''));
}

export async function readSpreadsheet(file) {
  const name = String(file?.name || '').toLowerCase();
  let table;
  if (name.endsWith('.csv') || name.endsWith('.txt')) table = parseCsv(await file.text());
  else if (name.endsWith('.xlsx')) table = await parseXlsx(await file.arrayBuffer());
  else if (name.endsWith('.xls')) throw new Error('Formato .xls antigo: salve como .xlsx ou CSV e tente de novo.');
  else throw new Error('Envie um arquivo .xlsx ou .csv.');
  if (table.length < 2) throw new Error('A planilha precisa de uma linha de cabeçalho e pelo menos uma linha de dados.');
  const [headers, ...rows] = table;
  return { headers: headers.map((h) => String(h || '').trim()), rows };
}

const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();

/** Campos do card e os nomes de coluna que cada um aceita. */
export const IMPORT_FIELDS = [
  { key: 'name', label: 'Nome', names: ['nome', 'cliente', 'contato', 'nome fantasia', 'fantasia', 'oficina', 'distribuidora', 'loja', 'nome do cliente'] },
  { key: 'company', label: 'Empresa / razão social', names: ['empresa', 'razao social', 'razao'] },
  { key: 'document', label: 'CNPJ / CPF', names: ['cnpj', 'cpf', 'documento', 'cnpj cpf', 'cpf cnpj', 'doc'] },
  { key: 'phone', label: 'Telefone', names: ['telefone', 'celular', 'whatsapp', 'fone', 'tel', 'telefone 1', 'celular 1', 'contato telefone'] },
  { key: 'phone2', label: 'Telefone 2', names: ['telefone 2', 'celular 2', 'fone 2', 'tel 2', 'telefone secundario'] },
  { key: 'email', label: 'E-mail', names: ['email', 'e mail'] },
  { key: 'address', label: 'Endereço', names: ['endereco', 'logradouro', 'endereco completo'] },
  { key: 'ra_df', label: 'Região / cidade', names: ['ra', 'regiao', 'cidade', 'bairro', 'regiao administrativa'] },
  { key: 'estimated_value', label: 'Valor previsto', names: ['valor', 'valor previsto', 'valor estimado', 'potencial', 'valor r'] },
  { key: 'desired_product', label: 'O que quer comprar', names: ['produto', 'interesse', 'quer comprar', 'produto de interesse', 'produtos'] },
  { key: 'stage', label: 'Etapa', names: ['etapa', 'fase', 'status'] },
  { key: 'notes', label: 'Observações', names: ['observacao', 'observacoes', 'obs', 'notas', 'anotacoes'] },
];

/** Para cada campo, o índice da coluna correspondente (ou -1). */
export function guessColumns(headers = []) {
  const h = headers.map(norm);
  const used = new Set();
  const map = {};
  for (const f of IMPORT_FIELDS) {
    const idx = h.findIndex((x, i) => !used.has(i) && f.names.includes(x));
    map[f.key] = idx;
    if (idx >= 0) used.add(idx);
  }
  return map;
}

export function rowsToLeads(rows, map) {
  return rows.map((r, i) => {
    const o = { _line: i + 2 };
    for (const f of IMPORT_FIELDS) {
      const idx = map[f.key];
      if (idx >= 0) o[f.key] = String(r[idx] ?? '').trim();
    }
    return o;
  });
}
