const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { crmPool, initCrmSchema } = require('./db');

const PYTHON_XLSX_PARSER = `
import sys, json, zipfile, xml.etree.ElementTree as ET, re, datetime

path = sys.argv[1]
ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}

def excel_date(v):
    try:
        n = float(v)
        if 40000 < n < 55000:
            return (datetime.date(1899, 12, 30) + datetime.timedelta(days=int(n))).isoformat()
    except Exception:
        pass
    s = str(v or '').strip()
    m = re.match(r'^(\\d{2})/(\\d{2})/(\\d{4})$', s)
    if m:
        return f'{m.group(3)}-{m.group(2)}-{m.group(1)}'
    return s

def parse_sheet(z, target, ss):
    ws = ET.fromstring(z.read(target))
    out = []
    for r in ws.findall('.//m:sheetData/m:row', ns):
        row_num = int(r.attrib.get('r', 0))
        vals = {}
        for c in r.findall('m:c', ns):
            ref = re.sub(r'\\d+', '', c.attrib.get('r', ''))
            t = c.attrib.get('t')
            v = c.find('m:v', ns)
            if v is None:
                is_el = c.find('m:is', ns)
                val = ''.join(x.text or '' for x in is_el.iter('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t')) if is_el is not None else ''
            elif t == 's':
                val = ss[int(v.text)]
            else:
                val = v.text
            vals[ref] = val
        if any(str(x).strip() for x in vals.values()):
            out.append({'row': row_num, 'vals': vals})
    return out

with zipfile.ZipFile(path) as z:
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    rmap = {r.attrib['Id']: r.attrib['Target'] for r in rels}
    ss = []
    if 'xl/sharedStrings.xml' in z.namelist():
        sst = ET.fromstring(z.read('xl/sharedStrings.xml'))
        for si in sst.findall('m:si', ns):
            ss.append(''.join(t.text or '' for t in si.iter('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t')))
    result = {}
    for s in wb.findall('.//m:sheet', ns):
        name = s.attrib['name']
        rid = s.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']
        rows = parse_sheet(z, 'xl/' + rmap[rid].lstrip('/'), ss)
        for item in rows:
            if 'E' in item['vals']:
                item['vals']['E_iso'] = excel_date(item['vals']['E'])
        result[name] = rows
print(json.dumps(result, ensure_ascii=False))
`;

function normalizeDoc(rawDoc, clientName = '') {
  let digits = String(rawDoc || '').replace(/\D/g, '');
  // Correção aprovada na Fase 1: HR AUTO CENTRO AUTOMOTIVO veio com 15 dígitos (zero extra em /00001-)
  if (digits === '646862950000184' || (digits.length === 15 && /hr\s*auto/i.test(clientName))) {
    digits = '64686295000184';
  }
  if (digits.length === 11) return { doc: digits, type: 'cpf', pendingReview: false };
  if (digits.length === 14) return { doc: digits, type: 'cnpj', pendingReview: false };
  return { doc: '', type: null, pendingReview: true };
}

function slugifyKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
}

function parseSpreadsheetOrders(filePath) {
  const stdout = execFileSync('python3', ['-c', PYTHON_XLSX_PARSER, filePath], {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  const sheets = JSON.parse(stdout);
  const parsedOrders = [];
  const rejected = [];
  const occCounter = new Map();

  const nextDedupKey = (baseKey) => {
    const n = (occCounter.get(baseKey) || 0) + 1;
    occCounter.set(baseKey, n);
    return n === 1 ? baseKey : `${baseKey}#${n}`;
  };

  // Aba 1: PEDIDOS (Distribuição Própria)
  for (const item of (sheets['PEDIDOS'] || []).slice(1)) {
    const v = item.vals || {};
    const externalId = String(v.A || '').trim();
    const clientName = String(v.B || '').trim();
    const rawDoc = String(v.C || '').trim();
    const rawVal = String(v.D || '').trim();
    const orderDate = String(v.E_iso || '').trim();

    if (!clientName && !rawDoc) {
      rejected.push({ sheet: 'PEDIDOS', row: item.row, reason: 'total_or_empty', raw: v });
      continue;
    }
    if (/^total/i.test(clientName) || /^total/i.test(externalId)) {
      rejected.push({ sheet: 'PEDIDOS', row: item.row, reason: 'total_row', raw: v });
      continue;
    }
    const amount = Number(rawVal.replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(orderDate)) {
      rejected.push({ sheet: 'PEDIDOS', row: item.row, reason: 'invalid_amount_or_date', raw: v });
      continue;
    }

    const docInfo = normalizeDoc(rawDoc, clientName);
    const amountCents = Math.round(amount * 100);
    const baseKey = externalId
      ? `dist:athena:ext:${externalId}:${docInfo.doc || slugifyKey(clientName)}:${orderDate}:${amountCents}`
      : `dist:athena:noid:${docInfo.doc || slugifyKey(clientName)}:${orderDate}:${amountCents}`;

    parsedOrders.push({
      sheet: 'PEDIDOS',
      row: item.row,
      origin: 'distribuicao',
      supplier: 'Athena',
      external_id: externalId || null,
      client_name: clientName,
      doc: docInfo.doc,
      doc_type: docInfo.type,
      document_pending_review: docInfo.pendingReview,
      amount: Number(amount.toFixed(2)),
      order_date: orderDate,
      dedup_key: nextDedupKey(baseKey),
    });
  }

  // Aba 3: PEDIDOS EAATA-MAHOVI (Representação)
  for (const item of (sheets['PEDIDOS EAATA-MAHOVI'] || []).slice(1)) {
    const v = item.vals || {};
    const supplier = String(v.A || '').trim().toUpperCase() || 'REPRESENTACAO';
    const clientName = String(v.B || '').trim();
    const rawDoc = String(v.C || '').trim();
    const rawVal = String(v.D || '').trim();
    const orderDate = String(v.E_iso || '').trim();

    if (!clientName && !rawDoc) {
      rejected.push({ sheet: 'PEDIDOS EAATA-MAHOVI', row: item.row, reason: 'total_or_empty', raw: v });
      continue;
    }
    if (/^total/i.test(clientName) || /^total/i.test(supplier)) {
      rejected.push({ sheet: 'PEDIDOS EAATA-MAHOVI', row: item.row, reason: 'total_row', raw: v });
      continue;
    }
    const amount = Number(rawVal.replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(orderDate)) {
      rejected.push({ sheet: 'PEDIDOS EAATA-MAHOVI', row: item.row, reason: 'invalid_amount_or_date', raw: v });
      continue;
    }

    const docInfo = normalizeDoc(rawDoc, clientName);
    const amountCents = Math.round(amount * 100);
    const baseKey = `rep:${supplier.toLowerCase()}:${docInfo.doc || slugifyKey(clientName)}:${orderDate}:${amountCents}`;

    parsedOrders.push({
      sheet: 'PEDIDOS EAATA-MAHOVI',
      row: item.row,
      origin: 'representacao',
      supplier,
      external_id: null,
      client_name: clientName,
      doc: docInfo.doc,
      doc_type: docInfo.type,
      document_pending_review: docInfo.pendingReview,
      amount: Number(amount.toFixed(2)),
      order_date: orderDate,
      dedup_key: nextDedupKey(baseKey),
    });
  }

  return { parsedOrders, rejected };
}

async function importPostSalesSpreadsheet(filePath, { dryRun = true, createdBy = 'system' } = {}) {
  await initCrmSchema();
  const { parsedOrders, rejected } = parseSpreadsheetOrders(filePath);

  const distOrders = parsedOrders.filter((o) => o.origin === 'distribuicao');
  const repOrders = parsedOrders.filter((o) => o.origin === 'representacao');
  const distSum = Number(distOrders.reduce((s, o) => s + o.amount, 0).toFixed(2));
  const repSum = Number(repOrders.reduce((s, o) => s + o.amount, 0).toFixed(2));
  const totalSum = Number((distSum + repSum).toFixed(2));
  const pendingDocs = parsedOrders.filter((o) => o.document_pending_review);

  const uniqueKeys = new Set(parsedOrders.map((o) => o.doc || `nodoc:${slugifyKey(o.client_name)}`));

  if (dryRun) {
    return {
      mode: 'dry_run',
      totalOrders: parsedOrders.length,
      distOrders: distOrders.length,
      distSum,
      repOrders: repOrders.length,
      repSum,
      totalSum,
      distinctBuyers: uniqueKeys.size,
      rejectedCount: rejected.length,
      pendingDocReviews: pendingDocs.map((p) => ({
        sheet: p.sheet,
        row: p.row,
        client_name: p.client_name,
        amount: p.amount,
        order_date: p.order_date,
      })),
    };
  }

  const batchId = `batch_${crypto.randomBytes(6).toString('hex')}`;
  let insertedOrders = 0;
  let skippedOrders = 0;
  let createdCustomers = 0;
  let matchedCustomers = 0;

  const client = await crmPool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO crm_import_batches (id, source_file, mode, created_by)
       VALUES ($1, $2, 'commit', $3)`,
      [batchId, filePath, createdBy]
    );

    const customerCache = new Map();

    for (const ord of parsedOrders) {
      const cacheKey = ord.doc || `nodoc:${slugifyKey(ord.client_name)}`;
      let customerId = customerCache.get(cacheKey) || null;

      if (!customerId) {
        if (ord.doc) {
          const existing = await client.query(
            `SELECT id FROM crm_customers
             WHERE REGEXP_REPLACE(COALESCE(cnpj,''), '\\D', '', 'g') = $1
                OR REGEXP_REPLACE(COALESCE(cpf,''), '\\D', '', 'g') = $1
             LIMIT 1`,
            [ord.doc]
          );
          if (existing.rows[0]?.id) {
            customerId = existing.rows[0].id;
            matchedCustomers++;
          }
        } else {
          const existingByName = await client.query(
            `SELECT id FROM crm_customers WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1`,
            [ord.client_name]
          );
          if (existingByName.rows[0]?.id) {
            customerId = existingByName.rows[0].id;
            matchedCustomers++;
          }
        }

        if (!customerId) {
          customerId = `cust_imp_${crypto.randomBytes(5).toString('hex')}`;
          await client.query(
            `INSERT INTO crm_customers (
               id, name, cpf, cnpj, city, state, pipeline_stage,
               relationship_type, document_pending_review, notes, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, 'Brasília', 'DF', 'cliente_ativo', 'comprador', $5, $6, NOW(), NOW())`,
            [
              customerId,
              ord.client_name,
              ord.doc_type === 'cpf' ? ord.doc : null,
              ord.doc_type === 'cnpj' ? ord.doc : null,
              ord.document_pending_review,
              `Importado do lote ${batchId} (${ord.sheet})${ord.document_pending_review ? ' [CPF/CNPJ pendente de revisão]' : ''}`,
            ]
          );
          createdCustomers++;
        } else {
          await client.query(
            `UPDATE crm_customers
             SET relationship_type = 'comprador',
                 document_pending_review = COALESCE(document_pending_review, false) OR $2,
                 updated_at = NOW()
             WHERE id = $1`,
            [customerId, ord.document_pending_review]
          );
        }
        customerCache.set(cacheKey, customerId);
      }

      const orderId = `ord_${crypto.randomBytes(6).toString('hex')}`;
      const ins = await client.query(
        `INSERT INTO crm_orders (
           id, customer_id, origin, supplier, external_id, dedup_key,
           order_date, status, gross_amount, net_amount, import_batch_id, notes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,'valido',$8,$8,$9,$10)
         ON CONFLICT (dedup_key) DO NOTHING
         RETURNING id`,
        [
          orderId,
          customerId,
          ord.origin,
          ord.supplier,
          ord.external_id,
          ord.dedup_key,
          ord.order_date,
          ord.amount,
          batchId,
          `Importado da planilha (${ord.sheet}, linha ${ord.row})`,
        ]
      );
      if (ins.rows.length > 0) insertedOrders++;
      else skippedOrders++;
    }

    // Atualiza commercial_origin (distribuicao / representacao / ambos) derivado dos pedidos reais
    await client.query(`
      UPDATE crm_customers c
      SET commercial_origin = sub.origin_mode,
          relationship_type = 'comprador',
          updated_at = NOW()
      FROM (
        SELECT customer_id,
               CASE
                 WHEN COUNT(DISTINCT origin) > 1 THEN 'ambos'
                 ELSE MAX(origin)
               END AS origin_mode
        FROM crm_orders
        WHERE status = 'valido'
        GROUP BY customer_id
      ) sub
      WHERE c.id = sub.customer_id
    `);

    const report = {
      distOrders: distOrders.length,
      distSum,
      repOrders: repOrders.length,
      repSum,
      totalSum,
      distinctBuyers: uniqueKeys.size,
      createdCustomers,
      matchedCustomers,
      insertedOrders,
      skippedOrders,
      rejectedCount: rejected.length,
      pendingDocReviews: pendingDocs.length,
    };

    await client.query(
      `UPDATE crm_import_batches
       SET accepted_count = $2, skipped_count = $3, rejected_count = $4, total_amount = $5, report = $6::jsonb
       WHERE id = $1`,
      [batchId, insertedOrders, skippedOrders, rejected.length, totalSum, JSON.stringify(report)]
    );

    await client.query('COMMIT');
    return { mode: 'commit', batchId, ...report };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  parseSpreadsheetOrders,
  importPostSalesSpreadsheet,
};
