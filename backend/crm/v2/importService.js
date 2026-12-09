'use strict';
/**
 * Importação controlada de pedidos (Fase 2 do Plano Diretor CRM 2.0).
 * - Lote registrado com hash do arquivo; cada linha recebe um resultado auditável.
 * - Chave estável por pedido: reimportar o mesmo lote não duplica nada.
 * - CPF/CNPJ inválido ou ausente nunca gera fusão automática: a linha entra como "revisao".
 * - Pedidos históricos são marcados is_historical e não disparam a régua retroativamente.
 */
const { normalizeDocument, normalizeName, generateId, sha } = require('./util');
const { refreshMetrics } = require('./metricsService');

function importKeyFor(row, doc) {
  if (row.external_id) return sha(`${row.source}|${row.supplier}|ext:${row.external_id}`);
  const who = doc.norm || `nome:${normalizeName(row.customer_name)}`;
  return sha(`${row.source}|${row.supplier}|${who}|${row.ordered_at}|${Number(row.value).toFixed(2)}`);
}

async function findCustomerByValidDocument(db, norm) {
  let r = await db.query(
    'SELECT id FROM crm_customers WHERE document_norm = $1 AND document_valid AND merged_into_id IS NULL LIMIT 1', [norm]);
  if (r.rows[0]) return r.rows[0].id;
  // Cadastro legado (cpf/cnpj formatados) ainda sem document_norm.
  r = await db.query(`
    SELECT id FROM crm_customers
     WHERE merged_into_id IS NULL AND document_norm IS NULL
       AND (regexp_replace(COALESCE(cnpj,''), '\\D', '', 'g') = $1 OR regexp_replace(COALESCE(cpf,''), '\\D', '', 'g') = $1)
     ORDER BY created_at LIMIT 2`, [norm]);
  if (r.rows.length === 1) {
    await db.query('UPDATE crm_customers SET document_norm = $1, document_valid = true, updated_at = now() WHERE id = $2', [norm, r.rows[0].id]);
    return r.rows[0].id;
  }
  return null; // nenhum ou ambíguo: o chamador cria/revisa
}

async function createCustomer(db, { name, doc, bond = 'comprador' }) {
  const id = generateId('cust');
  await db.query(`
    INSERT INTO crm_customers (id, name, cpf, cnpj, document_norm, document_valid, bond, notes)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [id, String(name || 'Cliente sem nome').trim().slice(0, 180),
    doc.kind === 'cpf' ? doc.norm : '', doc.kind === 'cnpj' ? doc.norm : '',
    doc.norm, doc.valid, bond, 'Cadastro criado pela importação do CRM 2.0.']);
  return id;
}

/**
 * @param db     pg Pool (ou compatível)
 * @param input  { source, fileName, fileSha256, createdBy, historical, rows: [...] }
 *   row: { row_ref, source, modality, supplier, external_id?, customer_name, document, value, ordered_at,
 *          status?, notes?, review_reasons?: string[], items?: [{description, quantity, unit_value, total_value, brand, model, product_ref}] }
 */
async function importOrders(db, input) {
  const client = db.connect ? await db.connect() : db;
  const release = () => (client.release ? client.release() : null);
  const batchId = generateId('imp');
  const summary = { rows: 0, aceito: 0, revisao: 0, duplicado: 0, rejeitado: 0, source_total: 0, imported_total: 0,
    by_modality: {}, customers_created: 0 };
  const docLessCustomers = new Map(); // só dentro do mesmo lote

  try {
    await client.query('BEGIN');
    await client.query(
      'INSERT INTO crm2.crm_import_batches (id, source, file_name, file_sha256, created_by) VALUES ($1, $2, $3, $4, $5)',
      [batchId, input.source, input.fileName || null, input.fileSha256 || null, input.createdBy || null]);

    for (const row of input.rows) {
      summary.rows += 1;
      const value = Number(row.value);
      summary.source_total += Number.isFinite(value) ? value : 0;
      const reasons = [...(row.review_reasons || [])];
      const logRow = (outcome, extra = {}) => client.query(
        `INSERT INTO crm2.crm_import_rows (batch_id, row_ref, import_key, raw, outcome, reason, order_id, customer_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [batchId, row.row_ref || null, extra.key || null, JSON.stringify(row), outcome,
          (extra.reasons || reasons).join('; ') || null, extra.orderId || null, extra.customerId || null]);

      if (!Number.isFinite(value) || value < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(String(row.ordered_at || ''))
          || !['distribuicao', 'representacao'].includes(row.modality) || !row.customer_name) {
        summary.rejeitado += 1;
        await logRow('rejeitado', { reasons: ['linha incompleta ou inválida (valor, data, modalidade ou cliente)'] });
        continue;
      }

      const doc = normalizeDocument(row.document);
      const key = importKeyFor(row, doc);
      const dup = await client.query(
        `SELECT id FROM crm2.crm_orders WHERE import_key = $1
            OR (external_id IS NOT NULL AND source = $2 AND supplier = $3 AND external_id = $4) LIMIT 1`,
        [key, row.source, row.supplier, row.external_id || '']);
      if (dup.rows[0]) {
        summary.duplicado += 1;
        await logRow('duplicado', { key, orderId: dup.rows[0].id, reasons: ['pedido já importado (mesma chave)'] });
        continue;
      }

      let customerId = null;
      if (doc.norm && doc.valid) {
        customerId = await findCustomerByValidDocument(client, doc.norm);
      } else if (doc.norm) {
        reasons.push('CPF/CNPJ inválido: revisar cadastro (sem fusão automática)');
        const r = await client.query(
          'SELECT id FROM crm_customers WHERE document_norm = $1 AND NOT COALESCE(document_valid, false) LIMIT 1', [doc.norm]);
        customerId = r.rows[0]?.id || null;
      } else {
        reasons.push('sem CPF/CNPJ: revisar cadastro (sem fusão automática)');
        customerId = docLessCustomers.get(normalizeName(row.customer_name)) || null;
      }
      if (!customerId) {
        customerId = await createCustomer(client, { name: row.customer_name, doc });
        summary.customers_created += 1;
        if (!doc.norm) docLessCustomers.set(normalizeName(row.customer_name), customerId);
      } else {
        await client.query(
          "UPDATE crm_customers SET bond = 'comprador', updated_at = now() WHERE id = $1 AND COALESCE(bond, 'prospect') = 'prospect'",
          [customerId]);
      }

      const orderId = generateId('ord');
      await client.query(`
        INSERT INTO crm2.crm_orders (id, customer_id, modality, supplier, source, external_id, import_key, ordered_at, status,
                                gross_value, is_historical, import_batch_id, notes, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [orderId, customerId, row.modality, row.supplier || 'ATHENA', row.source, row.external_id || null, key,
        row.ordered_at, row.status || 'valido', value, input.historical !== false, batchId, row.notes || null,
        input.createdBy || null]);
      for (const it of row.items || []) {
        await client.query(`
          INSERT INTO crm2.crm_order_items (order_id, product_ref, description, brand, model, quantity, unit_value, total_value)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [orderId, it.product_ref || null, it.description || null, it.brand || null, it.model || null,
          it.quantity ?? 1, it.unit_value ?? null, it.total_value ?? null]);
      }

      const outcome = reasons.length ? 'revisao' : 'aceito';
      summary[outcome] += 1;
      summary.imported_total += value;
      summary.by_modality[row.modality] = (summary.by_modality[row.modality] || 0) + value;
      await logRow(outcome, { key, orderId, customerId, reasons });
    }

    summary.source_total = Math.round(summary.source_total * 100) / 100;
    summary.imported_total = Math.round(summary.imported_total * 100) / 100;
    for (const k of Object.keys(summary.by_modality)) summary.by_modality[k] = Math.round(summary.by_modality[k] * 100) / 100;
    await client.query('UPDATE crm2.crm_import_batches SET summary = $1 WHERE id = $2', [JSON.stringify(summary), batchId]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    release();
  }

  await refreshMetrics(db);
  await db.query(`
    UPDATE crm_customers c SET origin = m.modality_mix, updated_at = now()
      FROM crm2.crm_customer_metrics m WHERE m.customer_id = c.id AND c.origin IS DISTINCT FROM m.modality_mix`);
  return { batchId, summary };
}

async function listBatches(db) {
  const { rows } = await db.query('SELECT * FROM crm2.crm_import_batches ORDER BY created_at DESC LIMIT 50');
  return rows;
}

async function listBatchRows(db, batchId, { outcome } = {}) {
  const params = [batchId];
  let where = 'batch_id = $1';
  if (outcome) { params.push(outcome); where += ' AND outcome = $2'; }
  const { rows } = await db.query(`SELECT * FROM crm2.crm_import_rows WHERE ${where} ORDER BY id`, params);
  return rows;
}

async function resolveRow(db, rowId, { resolution, userId }) {
  const { rows } = await db.query(`
    UPDATE crm2.crm_import_rows SET resolved_at = now(), resolved_by = $2, resolution = $3
     WHERE id = $1 RETURNING *`, [rowId, userId || null, resolution || 'revisado']);
  return rows[0] || null;
}

module.exports = { importOrders, listBatches, listBatchRows, resolveRow, importKeyFor };
