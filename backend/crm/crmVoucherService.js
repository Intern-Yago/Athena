/**
 * Vouchers do CRM (cupom com QR code para mandar ao cliente).
 *
 * - O desconto vive na tabela "coupons" do site: o mesmo código funciona no checkout do site
 *   (uso único: max_usage_total = 1).
 * - crm_vouchers guarda o que é só do CRM: título, para quem, quem gerou, situação e o histórico.
 * - Abrir o link do voucher NUNCA dá baixa (prévia de link do WhatsApp e cliente conferindo
 *   queimariam o voucher). A baixa é só pela equipe logada, em "Marcar como usado".
 */
const crypto = require('crypto');

const db = () => require('./db').crmPool;

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // sem 0/O, 1/I/L
const MAX_FIXED = 100000;

class VoucherError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function randomChunk(n) {
  let s = '';
  for (let i = 0; i < n; i += 1) s += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return s;
}

/** Código curto e legível, ex.: ATH-7KQ2-M9 */
function generateVoucherCode() {
  return `ATH-${randomChunk(4)}-${randomChunk(2)}`;
}

/** Aceita "ath7kq2m9", "ATH 7KQ2 M9", a URL inteira do QR etc. */
function normalizeVoucherCode(input) {
  let raw = String(input || '').trim();
  const fromUrl = raw.match(/\/voucher\/([^/?#\s]+)/i);
  if (fromUrl) raw = decodeURIComponent(fromUrl[1]);
  const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^ATH[A-Z0-9]{6}$/.test(compact)) return `ATH-${compact.slice(3, 7)}-${compact.slice(7)}`;
  return raw.toUpperCase().replace(/\s+/g, '').slice(0, 100);
}

function voucherUrl(code) {
  const base = (process.env.CRM_APP_URL || 'https://interno.athenaconsultoria.com.br').replace(/\/$/, '');
  return `${base}/voucher/${encodeURIComponent(code)}`;
}

function formatDiscount(type, value) {
  const v = Number(value || 0);
  if (type === 'fixed') {
    return `${v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} de desconto`;
  }
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% de desconto`;
}

/** "AAAA-MM-DD" → fim do dia no horário de Brasília. */
function endOfDayBrasilia(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T23:59:59.000-03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const STATUS_SQL = `CASE
  WHEN v.status = 'cancelado' THEN 'cancelado'
  WHEN v.status = 'usado' THEN 'usado'
  WHEN COALESCE(c.max_usage_total, 0) > 0 AND COALESCE(c.used_count, 0) >= c.max_usage_total THEN 'usado'
  WHEN c.id IS NULL OR c.status <> 'active' THEN 'cancelado'
  WHEN v.expires_at IS NOT NULL AND v.expires_at < NOW() THEN 'vencido'
  ELSE 'ativo' END`;

const STATUS_LABEL = { ativo: 'Válido', usado: 'Já usado', vencido: 'Vencido', cancelado: 'Cancelado' };

const SELECT_SQL = `
  SELECT v.*, ${STATUS_SQL} AS effective_status,
         c.used_count AS coupon_used_count, c.used_by AS coupon_used_by, c.status AS coupon_status
    FROM crm_vouchers v
    LEFT JOIN coupons c ON c.id = v.coupon_id`;

function actorOf(user = {}) {
  return { id: user.id || null, name: user.name || user.email || 'Equipe', email: user.email || null };
}

function historyEntry(action, actor, details = {}) {
  return { at: new Date().toISOString(), action, by: { name: actor.name, email: actor.email }, ...details };
}

/** Uso feito pelo checkout do site (o voucher continua "ativo" no CRM, mas o cupom já foi gasto). */
function siteUsage(row) {
  if (row.status !== 'ativo' || row.effective_status !== 'usado') return null;
  const list = Array.isArray(row.coupon_used_by) ? row.coupon_used_by : [];
  const last = list[list.length - 1] || {};
  return { usedAt: last.usedAt || null, orderRef: last.orderId || null };
}

function toStaffView(row) {
  const site = siteUsage(row);
  return {
    id: row.id,
    code: row.code,
    couponId: row.coupon_id,
    title: row.title,
    description: row.description || '',
    discountType: row.discount_type,
    discountValue: Number(row.discount_value),
    discountLabel: formatDiscount(row.discount_type, row.discount_value),
    expiresAt: row.expires_at,
    status: row.effective_status,
    statusLabel: STATUS_LABEL[row.effective_status] || row.effective_status,
    customer: { id: row.customer_id || null, name: row.customer_name || '', phone: row.customer_phone || '' },
    createdAt: row.created_at,
    createdBy: { name: row.created_by_name, email: row.created_by_email },
    usedAt: row.used_at || site?.usedAt || null,
    usedBy: row.used_by_name ? { name: row.used_by_name, email: row.used_by_email } : (site ? { name: 'Checkout do site', email: null } : null),
    orderRef: row.order_ref || site?.orderRef || null,
    usedOnSite: Boolean(site),
    cancelledAt: row.cancelled_at,
    cancelledBy: row.cancelled_by_name ? { name: row.cancelled_by_name, email: row.cancelled_by_email } : null,
    cancelReason: row.cancel_reason || '',
    history: Array.isArray(row.history) ? row.history : [],
    url: voucherUrl(row.code),
  };
}

/** O que qualquer pessoa com o link vê: nada de cliente, telefone ou quem gerou. */
function toPublicView(row) {
  return {
    code: row.code,
    title: row.title,
    description: row.description || '',
    discountType: row.discount_type,
    discountValue: Number(row.discount_value),
    discountLabel: formatDiscount(row.discount_type, row.discount_value),
    expiresAt: row.expires_at,
    status: row.effective_status,
    statusLabel: STATUS_LABEL[row.effective_status] || row.effective_status,
    valid: row.effective_status === 'ativo',
    url: voucherUrl(row.code),
  };
}

function validateInput(input = {}) {
  const title = String(input.title || '').trim();
  if (!title) throw new VoucherError('Informe o título do voucher.');
  if (title.length > 160) throw new VoucherError('Título muito longo (máx. 160 caracteres).');

  const discountType = input.discountType === 'fixed' ? 'fixed' : 'percentage';
  const discountValue = Math.round(Number(String(input.discountValue ?? '').replace(',', '.')) * 100) / 100;
  if (!Number.isFinite(discountValue) || discountValue <= 0) throw new VoucherError('Informe um desconto maior que zero.');
  if (discountType === 'percentage' && discountValue > 100) throw new VoucherError('O desconto em % não pode passar de 100%.');
  if (discountType === 'fixed' && discountValue > MAX_FIXED) throw new VoucherError('Desconto em R$ alto demais.');

  const description = String(input.description || '').trim().slice(0, 2000);

  let expiresAt = null;
  if (input.expiresOn) {
    expiresAt = endOfDayBrasilia(input.expiresOn);
    if (!expiresAt) throw new VoucherError('Data de validade inválida.');
    if (expiresAt.getTime() < Date.now()) throw new VoucherError('A validade não pode ser no passado.');
  }

  return {
    title,
    description,
    discountType,
    discountValue,
    expiresAt,
    customerId: String(input.customerId || '').trim() || null,
    customerName: String(input.customerName || '').trim().slice(0, 180),
    customerPhone: String(input.customerPhone || '').replace(/[^\d+() -]/g, '').trim().slice(0, 40),
  };
}

async function createVoucher(input, user) {
  const pool = db();
  if (!pool) throw new VoucherError('Banco do CRM indisponível.', 503);
  const data = validateInput(input);
  const actor = actorOf(user);

  if (data.customerId) {
    const { rows } = await pool.query('SELECT id, name, phone FROM crm_customers WHERE id = $1', [data.customerId]);
    if (!rows[0]) throw new VoucherError('Cliente não encontrado no CRM.', 404);
    data.customerName = data.customerName || rows[0].name;
    data.customerPhone = data.customerPhone || rows[0].phone || '';
  }
  if (!data.customerName) throw new VoucherError('Informe para quem é o voucher (cliente do CRM ou nome).');

  const couponDescription = data.description ? `${data.title} — ${data.description}` : data.title;
  // coupons.expires_at é TIMESTAMP sem fuso e o site compara em UTC: grava o instante em UTC.
  const couponExpires = data.expiresAt ? data.expiresAt.toISOString().replace('Z', '') : null;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const code = generateVoucherCode();
    const couponId = `coupon_crm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const voucherId = `vch_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const history = [historyEntry('gerado', actor, {
      customer: { id: data.customerId, name: data.customerName },
      discount: formatDiscount(data.discountType, data.discountValue),
    })];

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const dup = await client.query('SELECT 1 FROM coupons WHERE UPPER(code) = $1', [code]);
      if (dup.rows.length) { await client.query('ROLLBACK'); continue; }
      await client.query(
        `INSERT INTO coupons (id, code, description, discount_type, discount_value, scope_type, customer_type,
            max_usage_total, max_usage_per_customer, used_count, used_by, expires_at, status)
         VALUES ($1, $2, $3, $4, $5, 'all', 'all', 1, 1, 0, '[]'::jsonb, $6, 'active')`,
        [couponId, code, couponDescription, data.discountType, data.discountValue, couponExpires],
      );
      await client.query(
        `INSERT INTO crm_vouchers (id, coupon_id, code, title, description, discount_type, discount_value, expires_at,
            customer_id, customer_name, customer_phone, status, created_by_id, created_by_name, created_by_email, history)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'ativo',$12,$13,$14,$15::jsonb)`,
        [voucherId, couponId, code, data.title, data.description, data.discountType, data.discountValue,
          data.expiresAt ? data.expiresAt.toISOString() : null, data.customerId, data.customerName,
          data.customerPhone || null, actor.id, actor.name, actor.email, JSON.stringify(history)],
      );
      await client.query('COMMIT');
      return getVoucher(code);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      if (err.code === '23505') continue; // código repetido: tenta outro
      throw err;
    } finally {
      client.release();
    }
  }
  throw new VoucherError('Não foi possível gerar um código único. Tente de novo.', 500);
}

async function findRow(code, client = db()) {
  if (!client) throw new VoucherError('Banco do CRM indisponível.', 503);
  const clean = normalizeVoucherCode(code);
  if (!clean) return null;
  const { rows } = await client.query(`${SELECT_SQL} WHERE UPPER(v.code) = $1`, [clean]);
  return rows[0] || null;
}

async function getVoucher(code) {
  const row = await findRow(code);
  return row ? toStaffView(row) : null;
}

async function getPublicVoucher(code) {
  const row = await findRow(code);
  return row ? toPublicView(row) : null;
}

const FILTERS = new Set(['ativo', 'usado', 'vencido', 'cancelado']);

async function listVouchers({ status, customerId, search, limit = 100 } = {}) {
  const pool = db();
  if (!pool) return [];
  const where = [];
  const params = [];
  if (status && FILTERS.has(status)) { params.push(status); where.push(`${STATUS_SQL} = $${params.length}`); }
  if (customerId) { params.push(String(customerId)); where.push(`v.customer_id = $${params.length}`); }
  if (search && String(search).trim()) {
    params.push(`%${String(search).trim().toLowerCase()}%`);
    const p = `$${params.length}`;
    where.push(`(LOWER(v.code) LIKE ${p} OR LOWER(v.title) LIKE ${p} OR LOWER(COALESCE(v.customer_name,'')) LIKE ${p} OR LOWER(COALESCE(v.order_ref,'')) LIKE ${p})`);
  }
  params.push(Math.min(Math.max(Number(limit) || 100, 1), 500));
  const { rows } = await pool.query(
    `${SELECT_SQL} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY v.created_at DESC LIMIT $${params.length}`,
    params,
  );
  return rows.map(toStaffView);
}

async function withLockedVoucher(code, fn) {
  const pool = db();
  if (!pool) throw new VoucherError('Banco do CRM indisponível.', 503);
  const clean = normalizeVoucherCode(code);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: vRows } = await client.query('SELECT * FROM crm_vouchers WHERE UPPER(code) = $1 FOR UPDATE', [clean]);
    if (!vRows[0]) throw new VoucherError('Voucher não encontrado.', 404);
    const { rows: cRows } = await client.query('SELECT * FROM coupons WHERE id = $1 FOR UPDATE', [vRows[0].coupon_id]);
    const { rows: [current] } = await client.query(`${SELECT_SQL} WHERE v.id = $1`, [vRows[0].id]);
    await fn(client, current, cRows[0] || null);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return getVoucher(clean);
}

async function redeemVoucher(code, { orderRef } = {}, user) {
  const actor = actorOf(user);
  const ref = String(orderRef || '').trim().slice(0, 80) || null;
  return withLockedVoucher(code, async (client, v, coupon) => {
    if (v.effective_status === 'usado') throw new VoucherError('Este voucher já foi usado.', 409);
    if (v.effective_status === 'cancelado') throw new VoucherError('Este voucher foi cancelado.', 409);
    if (v.effective_status === 'vencido') throw new VoucherError('Este voucher está vencido.', 409);
    const now = new Date().toISOString();
    if (coupon) {
      const usage = { source: 'crm', orderId: ref, usedAt: now, usedBy: actor.email || actor.name, voucherId: v.id };
      await client.query(
        `UPDATE coupons SET used_count = COALESCE(used_count, 0) + 1,
            used_by = COALESCE(used_by, '[]'::jsonb) || $1::jsonb, updated_at = NOW() WHERE id = $2`,
        [JSON.stringify([usage]), coupon.id],
      );
    }
    await client.query(
      `UPDATE crm_vouchers SET status = 'usado', used_at = $1, used_by_name = $2, used_by_email = $3, order_ref = $4,
          history = history || $5::jsonb, updated_at = NOW() WHERE id = $6`,
      [now, actor.name, actor.email, ref, JSON.stringify([historyEntry('usado', actor, { orderRef: ref })]), v.id],
    );
  });
}

async function cancelVoucher(code, { reason } = {}, user) {
  const actor = actorOf(user);
  const why = String(reason || '').trim().slice(0, 500) || null;
  return withLockedVoucher(code, async (client, v, coupon) => {
    if (v.effective_status === 'usado') throw new VoucherError('Voucher já usado não pode ser cancelado.', 409);
    if (v.status === 'cancelado') throw new VoucherError('Este voucher já está cancelado.', 409);
    if (coupon) {
      await client.query(`UPDATE coupons SET status = 'inactive', updated_at = NOW() WHERE id = $1`, [coupon.id]);
    }
    await client.query(
      `UPDATE crm_vouchers SET status = 'cancelado', cancelled_at = NOW(), cancelled_by_name = $1, cancelled_by_email = $2,
          cancel_reason = $3, history = history || $4::jsonb, updated_at = NOW() WHERE id = $5`,
      [actor.name, actor.email, why, JSON.stringify([historyEntry('cancelado', actor, { reason: why })]), v.id],
    );
  });
}

// ---------- Modelos de voucher ----------

const MAX_VALIDITY_DAYS = 3650;

function validateTemplate(input = {}, { partial = false } = {}) {
  const out = {};
  if (!partial || input.name !== undefined) {
    out.name = String(input.name || '').trim().slice(0, 120);
    if (!out.name) throw new VoucherError('Dê um nome ao modelo.');
  }
  if (!partial || input.title !== undefined || input.discountValue !== undefined || input.discountType !== undefined) {
    const base = validateInput({ ...input, customerName: 'modelo', expiresOn: null });
    out.title = base.title;
    out.discountType = base.discountType;
    out.discountValue = base.discountValue;
  }
  if (!partial || input.description !== undefined) out.description = String(input.description || '').trim().slice(0, 2000);
  if (!partial || input.validityDays !== undefined) {
    const raw = input.validityDays;
    if (raw === null || raw === undefined || raw === '' || Number(raw) === 0) {
      out.validityDays = null; // sem validade
    } else {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1 || n > MAX_VALIDITY_DAYS) throw new VoucherError('Validade do modelo: de 1 a 3650 dias, ou sem validade.');
      out.validityDays = n;
    }
  }
  return out;
}

function toTemplateView(r) {
  return {
    id: r.id,
    name: r.name,
    title: r.title,
    description: r.description || '',
    discountType: r.discount_type,
    discountValue: Number(r.discount_value),
    discountLabel: formatDiscount(r.discount_type, r.discount_value),
    validityDays: r.validity_days == null ? null : Number(r.validity_days),
    createdBy: { name: r.created_by_name, email: r.created_by_email },
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function listTemplates() {
  const pool = db();
  if (!pool) return [];
  const { rows } = await pool.query('SELECT * FROM crm_voucher_templates ORDER BY LOWER(name), created_at');
  return rows.map(toTemplateView);
}

async function createTemplate(input, user) {
  const pool = db();
  if (!pool) throw new VoucherError('Banco do CRM indisponível.', 503);
  const t = validateTemplate(input);
  const actor = actorOf(user);
  const id = `vtpl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const { rows } = await pool.query(
    `INSERT INTO crm_voucher_templates (id, name, title, description, discount_type, discount_value, validity_days, created_by_name, created_by_email)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [id, t.name, t.title, t.description, t.discountType, t.discountValue, t.validityDays, actor.name, actor.email],
  );
  return toTemplateView(rows[0]);
}

async function updateTemplate(id, input) {
  const pool = db();
  if (!pool) throw new VoucherError('Banco do CRM indisponível.', 503);
  const { rows: cur } = await pool.query('SELECT * FROM crm_voucher_templates WHERE id = $1', [String(id || '')]);
  if (!cur[0]) throw new VoucherError('Modelo não encontrado.', 404);
  const c = cur[0];
  const merged = {
    title: input.title ?? c.title,
    discountType: input.discountType ?? c.discount_type,
    discountValue: input.discountValue ?? c.discount_value,
    ...input,
  };
  const t = validateTemplate(merged, { partial: true });
  const { rows } = await pool.query(
    `UPDATE crm_voucher_templates SET name = $2, title = $3, description = $4, discount_type = $5, discount_value = $6,
        validity_days = $7, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [c.id, t.name ?? c.name, t.title ?? c.title, t.description ?? c.description, t.discountType ?? c.discount_type,
      t.discountValue ?? c.discount_value, t.validityDays !== undefined ? t.validityDays : c.validity_days],
  );
  return toTemplateView(rows[0]);
}

async function deleteTemplate(id) {
  const pool = db();
  if (!pool) throw new VoucherError('Banco do CRM indisponível.', 503);
  const { rowCount } = await pool.query('DELETE FROM crm_voucher_templates WHERE id = $1', [String(id || '')]);
  if (!rowCount) throw new VoucherError('Modelo não encontrado.', 404);
  return { id };
}

async function qrDataUrl(code) {
  const QRCode = require('qrcode');
  return QRCode.toDataURL(voucherUrl(code), { errorCorrectionLevel: 'M', margin: 1, width: 360 });
}

module.exports = {
  VoucherError,
  generateVoucherCode,
  normalizeVoucherCode,
  voucherUrl,
  formatDiscount,
  endOfDayBrasilia,
  validateInput,
  createVoucher,
  getVoucher,
  getPublicVoucher,
  listVouchers,
  redeemVoucher,
  cancelVoucher,
  qrDataUrl,
  listTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
};
