'use strict';
/**
 * Estoque próprio do CRM (controle manual + bipe de código de barras + baixa automática por venda).
 *
 * Decisão do Yago (dez/2026): o estoque é controlado no CRM, NÃO pelo estoque do Omie.
 * Nada aqui lê ou grava estoque no Omie.
 *
 * Tabelas (schema public, criadas sob demanda por ensureStockSchema):
 *  - crm_stock_items      → um produto em estoque: SKU, código Omie, nome, quantidade, mínimo para alerta
 *  - crm_stock_barcodes   → códigos de barras (EAN etc.) ligados a um item; cada código pertence a um só item
 *  - crm_stock_movements  → histórico: entrada, saida, ajuste, contagem, venda, estorno, desfazer
 *
 * Baixa por venda: item de pedido (crm_order_items.sku = código do produto no Omie) casa com o item de
 * estoque cujo sku ou omie_code é igual (sem diferenciar maiúsculas). Cada item de pedido gera no máximo
 * uma "venda" e, se o pedido for cancelado/devolvido depois, no máximo um "estorno" (índice único).
 * Só pedidos que o CRM conheceu depois de o item começar a ser controlado (tracking_since) dão baixa,
 * para o histórico antigo não derrubar a contagem feita no bipper.
 */
const crypto = require('crypto');

const KINDS = ['entrada', 'saida', 'ajuste', 'contagem', 'venda', 'estorno', 'desfazer'];
const MANUAL_KINDS = ['entrada', 'saida', 'ajuste', 'contagem'];

function getPool(pool) {
  return pool || require('./db').crmPool;
}

const newId = (p) => `${p}_${crypto.randomBytes(6).toString('hex')}`;
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

function normalizeCode(code) {
  return String(code || '').replace(/[\s\u0000-\u001f]+/g, '').trim();
}

function normalizeName(name) {
  return String(name || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const schemaReady = new WeakMap();
async function ensureStockSchema(pool) {
  const db = getPool(pool);
  if (!db) throw new Error('Banco do CRM indisponível.');
  if (schemaReady.get(db)) return schemaReady.get(db);
  const p = (async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS crm_stock_items (
        id VARCHAR(64) PRIMARY KEY,
        sku VARCHAR(100),
        omie_code VARCHAR(100),
        name VARCHAR(255) NOT NULL,
        brand VARCHAR(100),
        product_id VARCHAR(100),
        quantity NUMERIC(12,2) NOT NULL DEFAULT 0,
        min_quantity NUMERIC(12,2),
        tracking_since TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
        last_counted_at TIMESTAMP WITH TIME ZONE,
        active BOOLEAN NOT NULL DEFAULT true,
        source VARCHAR(30) NOT NULL DEFAULT 'manual',
        external_ref VARCHAR(100),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_stock_items_sku ON crm_stock_items (LOWER(sku)) WHERE sku IS NOT NULL AND active;
      CREATE INDEX IF NOT EXISTS idx_crm_stock_items_omie ON crm_stock_items (LOWER(omie_code));
      CREATE TABLE IF NOT EXISTS crm_stock_barcodes (
        code VARCHAR(64) PRIMARY KEY,
        item_id VARCHAR(64) NOT NULL REFERENCES crm_stock_items(id) ON DELETE CASCADE,
        created_by VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_crm_stock_barcodes_item ON crm_stock_barcodes (item_id);
      CREATE TABLE IF NOT EXISTS crm_stock_movements (
        id VARCHAR(64) PRIMARY KEY,
        item_id VARCHAR(64) NOT NULL REFERENCES crm_stock_items(id) ON DELETE CASCADE,
        kind VARCHAR(20) NOT NULL,
        quantity NUMERIC(12,2) NOT NULL,
        balance_after NUMERIC(12,2),
        note TEXT,
        barcode VARCHAR(64),
        actor_id VARCHAR(120),
        actor_name VARCHAR(160),
        order_id VARCHAR(64),
        order_item_id VARCHAR(64),
        undo_of VARCHAR(64),
        undone_by VARCHAR(64),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_crm_stock_mov_item ON crm_stock_movements (item_id, created_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_stock_mov_order_item ON crm_stock_movements (order_item_id, kind) WHERE order_item_id IS NOT NULL;
    `);
    return true;
  })();
  schemaReady.set(db, p);
  try { return await p; } catch (e) { schemaReady.delete(db); throw e; }
}

async function withTx(pool, fn) {
  const db = getPool(pool);
  await ensureStockSchema(db);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const r = await fn(client);
    await client.query('COMMIT');
    return r;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

function actorOf(actor = {}) {
  return {
    id: actor.id ? String(actor.id) : (actor.email ? String(actor.email) : null),
    name: actor.name || actor.email || null,
  };
}

async function insertMovement(client, { itemId, kind, delta, note = null, barcode = null, actor = {}, orderId = null, orderItemId = null, undoOf = null }) {
  const upd = await client.query(
    `UPDATE crm_stock_items SET quantity = quantity + $2::numeric, updated_at = NOW()
       ${kind === 'contagem' ? ', last_counted_at = NOW()' : ''}
     WHERE id = $1 RETURNING quantity`,
    [itemId, delta]
  );
  if (!upd.rows[0]) throw Object.assign(new Error('Produto de estoque não encontrado.'), { status: 404 });
  const a = actorOf(actor);
  const id = newId('mov');
  const ins = await client.query(
    `INSERT INTO crm_stock_movements (id, item_id, kind, quantity, balance_after, note, barcode, actor_id, actor_name, order_id, order_item_id, undo_of)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [id, itemId, kind, delta, upd.rows[0].quantity, note, barcode, a.id, a.name, orderId, orderItemId, undoOf]
  );
  return ins.rows[0];
}

const ITEM_SELECT = `
  SELECT s.*, COALESCE((SELECT json_agg(b.code ORDER BY b.created_at) FROM crm_stock_barcodes b WHERE b.item_id = s.id), '[]'::json) AS barcodes,
         (s.min_quantity IS NOT NULL AND s.quantity <= s.min_quantity) AS low_stock
  FROM crm_stock_items s`;

function shapeItem(r) {
  if (!r) return null;
  return {
    ...r,
    quantity: Number(r.quantity),
    min_quantity: num(r.min_quantity),
    barcodes: Array.isArray(r.barcodes) ? r.barcodes : (typeof r.barcodes === 'string' ? JSON.parse(r.barcodes) : []),
    low_stock: Boolean(r.low_stock),
  };
}

function shapeMovement(r) {
  return { ...r, quantity: Number(r.quantity), balance_after: num(r.balance_after) };
}

async function listItems({ search = '', lowOnly = false, limit = 200, offset = 0 } = {}, pool) {
  const db = getPool(pool);
  await ensureStockSchema(db);
  const params = [];
  let where = 'WHERE s.active';
  if (search) {
    params.push(`%${search}%`);
    where += ` AND (s.name ILIKE $1 OR s.sku ILIKE $1 OR s.omie_code ILIKE $1 OR COALESCE(s.brand,'') ILIKE $1
               OR EXISTS (SELECT 1 FROM crm_stock_barcodes b WHERE b.item_id = s.id AND b.code ILIKE $1))`;
  }
  if (lowOnly) where += ' AND s.min_quantity IS NOT NULL AND s.quantity <= s.min_quantity';
  params.push(Math.min(500, Math.max(1, Number(limit) || 200)), Math.max(0, Number(offset) || 0));
  const [rows, totals] = await Promise.all([
    db.query(`${ITEM_SELECT} ${where} ORDER BY s.name ASC LIMIT $${params.length - 1} OFFSET $${params.length}`, params),
    db.query(
      `SELECT COUNT(*)::int AS items, COALESCE(SUM(quantity),0)::numeric AS units,
              COUNT(*) FILTER (WHERE min_quantity IS NOT NULL AND quantity <= min_quantity)::int AS low
       FROM crm_stock_items WHERE active`
    ),
  ]);
  const t = totals.rows[0] || {};
  return {
    items: rows.rows.map(shapeItem),
    totals: { items: Number(t.items || 0), units: Number(t.units || 0), low: Number(t.low || 0) },
  };
}

async function getItem(id, { movementsLimit = 100 } = {}, pool) {
  const db = getPool(pool);
  await ensureStockSchema(db);
  const r = await db.query(`${ITEM_SELECT} WHERE s.id = $1`, [id]);
  if (!r.rows[0]) return null;
  const m = await db.query(
    'SELECT * FROM crm_stock_movements WHERE item_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2',
    [id, Math.min(500, Number(movementsLimit) || 100)]
  );
  return { ...shapeItem(r.rows[0]), movements: m.rows.map(shapeMovement) };
}

async function findByCode(code, pool) {
  const db = getPool(pool);
  await ensureStockSchema(db);
  const c = normalizeCode(code);
  if (!c) return null;
  let r = await db.query(`${ITEM_SELECT} JOIN crm_stock_barcodes bc ON bc.item_id = s.id WHERE bc.code = $1 AND s.active`, [c]);
  if (!r.rows[0]) {
    // sem código de barras: aceita o SKU ou o código Omie digitado no leitor
    r = await db.query(`${ITEM_SELECT} WHERE s.active AND (LOWER(s.sku) = LOWER($1) OR LOWER(s.omie_code) = LOWER($1)) LIMIT 2`, [c]);
    if (r.rows.length !== 1) return null;
  }
  return shapeItem(r.rows[0]);
}

async function createItem({ name, sku = null, omie_code = null, brand = null, product_id = null, min_quantity = null, quantity = 0, barcodes = [], source = 'manual', external_ref = null, note = null }, actor = {}, pool) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw Object.assign(new Error('Informe o nome do produto.'), { status: 400 });
  return withTx(pool, async (client) => {
    const id = newId('stk');
    const s = sku ? String(sku).trim() : null;
    if (s) {
      const dup = await client.query('SELECT id, name FROM crm_stock_items WHERE active AND LOWER(sku) = LOWER($1)', [s]);
      if (dup.rows[0]) throw Object.assign(new Error(`O SKU ${s} já está no estoque (${dup.rows[0].name}).`), { status: 409, itemId: dup.rows[0].id });
    }
    await client.query(
      `INSERT INTO crm_stock_items (id, sku, omie_code, name, brand, product_id, quantity, min_quantity, source, external_ref)
       VALUES ($1,$2,$3,$4,$5,$6,0,$7,$8,$9)`,
      [id, s, omie_code ? String(omie_code).trim() : null, cleanName, brand || null, product_id || null, num(min_quantity), source, external_ref]
    );
    for (const raw of barcodes || []) {
      const code = normalizeCode(raw);
      if (!code) continue;
      const owner = await client.query('SELECT item_id FROM crm_stock_barcodes WHERE code = $1', [code]);
      if (owner.rows[0]) throw Object.assign(new Error(`O código ${code} já está ligado a outro produto.`), { status: 409 });
      await client.query('INSERT INTO crm_stock_barcodes (code, item_id, created_by) VALUES ($1,$2,$3)', [code, id, actorOf(actor).name]);
    }
    const q = Number(quantity) || 0;
    if (q !== 0) await insertMovement(client, { itemId: id, kind: 'ajuste', delta: q, note: note || 'Saldo inicial', actor });
    const r = await client.query(`${ITEM_SELECT} WHERE s.id = $1`, [id]);
    return shapeItem(r.rows[0]);
  });
}

async function updateItem(id, patch = {}, pool) {
  const db = getPool(pool);
  await ensureStockSchema(db);
  const fields = [];
  const params = [id];
  const allowed = { name: (v) => String(v || '').trim() || null, sku: (v) => (v ? String(v).trim() : null), omie_code: (v) => (v ? String(v).trim() : null), brand: (v) => v || null, product_id: (v) => v || null, min_quantity: num, active: (v) => Boolean(v) };
  for (const [k, fn] of Object.entries(allowed)) {
    if (Object.prototype.hasOwnProperty.call(patch, k)) {
      const v = fn(patch[k]);
      if (k === 'name' && !v) throw Object.assign(new Error('Informe o nome do produto.'), { status: 400 });
      params.push(v);
      fields.push(`${k} = $${params.length}`);
    }
  }
  if (!fields.length) return getItem(id, {}, db);
  try {
    const r = await db.query(`UPDATE crm_stock_items SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $1 RETURNING id`, params);
    if (!r.rows[0]) return null;
  } catch (e) {
    if (/uq_crm_stock_items_sku|duplicate key/i.test(e.message)) throw Object.assign(new Error('Esse SKU já está em outro produto do estoque.'), { status: 409 });
    throw e;
  }
  return getItem(id, {}, db);
}

async function linkBarcode(itemId, code, actor = {}, pool) {
  const c = normalizeCode(code);
  if (!c) throw Object.assign(new Error('Código vazio.'), { status: 400 });
  return withTx(pool, async (client) => {
    const item = await client.query('SELECT id FROM crm_stock_items WHERE id = $1 AND active', [itemId]);
    if (!item.rows[0]) throw Object.assign(new Error('Produto de estoque não encontrado.'), { status: 404 });
    const owner = await client.query(
      'SELECT b.item_id, s.name FROM crm_stock_barcodes b JOIN crm_stock_items s ON s.id = b.item_id WHERE b.code = $1', [c]
    );
    if (owner.rows[0] && owner.rows[0].item_id !== itemId) {
      throw Object.assign(new Error(`O código ${c} já está ligado a "${owner.rows[0].name}".`), { status: 409 });
    }
    if (!owner.rows[0]) await client.query('INSERT INTO crm_stock_barcodes (code, item_id, created_by) VALUES ($1,$2,$3)', [c, itemId, actorOf(actor).name]);
    const r = await client.query(`${ITEM_SELECT} WHERE s.id = $1`, [itemId]);
    return shapeItem(r.rows[0]);
  });
}

async function unlinkBarcode(itemId, code, pool) {
  const db = getPool(pool);
  await ensureStockSchema(db);
  await db.query('DELETE FROM crm_stock_barcodes WHERE item_id = $1 AND code = $2', [itemId, normalizeCode(code)]);
  return getItem(itemId, {}, db);
}

/**
 * Movimento manual. quantity é sempre positiva para entrada/saida; em "ajuste" é o delta com sinal;
 * em "contagem" é a quantidade contada (o delta é calculado contra o saldo atual).
 */
async function applyMovement({ itemId, kind, quantity, note = null, barcode = null }, actor = {}, pool) {
  if (!MANUAL_KINDS.includes(kind)) throw Object.assign(new Error('Tipo de movimento inválido.'), { status: 400 });
  const q = Number(quantity);
  if (!Number.isFinite(q)) throw Object.assign(new Error('Quantidade inválida.'), { status: 400 });
  if ((kind === 'entrada' || kind === 'saida') && q <= 0) throw Object.assign(new Error('A quantidade precisa ser maior que zero.'), { status: 400 });
  if (kind === 'contagem' && q < 0) throw Object.assign(new Error('A contagem não pode ser negativa.'), { status: 400 });
  if (kind === 'ajuste' && q === 0) throw Object.assign(new Error('O ajuste precisa mudar o saldo.'), { status: 400 });
  return withTx(pool, async (client) => {
    const cur = await client.query('SELECT quantity FROM crm_stock_items WHERE id = $1 AND active FOR UPDATE', [itemId]);
    if (!cur.rows[0]) throw Object.assign(new Error('Produto de estoque não encontrado.'), { status: 404 });
    const delta = kind === 'entrada' ? q : kind === 'saida' ? -q : kind === 'ajuste' ? q : q - Number(cur.rows[0].quantity);
    const mov = await insertMovement(client, {
      itemId, kind, delta, barcode: barcode ? normalizeCode(barcode) : null, actor,
      note: note || (kind === 'contagem' ? `Contado: ${q}` : null),
    });
    return shapeMovement(mov);
  });
}

/** Aplica uma contagem de inventário inteira: [{ item_id, counted }] → saldo = contado. */
async function applyCount(entries = [], { note = null } = {}, actor = {}, pool) {
  const out = [];
  for (const e of entries || []) {
    const counted = Number(e.counted);
    if (!e.item_id || !Number.isFinite(counted) || counted < 0) continue;
    out.push(await applyMovement({ itemId: e.item_id, kind: 'contagem', quantity: counted, note: note || `Inventário: contado ${counted}` }, actor, pool));
  }
  return out;
}

async function undoMovement(movementId, actor = {}, pool) {
  return withTx(pool, async (client) => {
    const r = await client.query('SELECT * FROM crm_stock_movements WHERE id = $1 FOR UPDATE', [movementId]);
    const m = r.rows[0];
    if (!m) throw Object.assign(new Error('Movimento não encontrado.'), { status: 404 });
    if (!MANUAL_KINDS.includes(m.kind)) throw Object.assign(new Error('Baixas de venda e estornos não se desfazem à mão: eles seguem o pedido.'), { status: 400 });
    if (m.undone_by) throw Object.assign(new Error('Esse movimento já foi desfeito.'), { status: 409 });
    const rev = await insertMovement(client, {
      itemId: m.item_id, kind: 'desfazer', delta: -Number(m.quantity), barcode: m.barcode, actor, undoOf: m.id,
      note: `Desfeito: ${m.kind} ${Number(m.quantity) > 0 ? '+' : ''}${Number(m.quantity)}`,
    });
    await client.query('UPDATE crm_stock_movements SET undone_by = $2 WHERE id = $1', [m.id, rev.id]);
    return shapeMovement(rev);
  });
}

/**
 * Baixa automática por venda (idempotente). Também estorna as baixas de pedidos que viraram
 * cancelado/devolvido. Seguro para chamar quantas vezes quiser.
 */
async function applySalesToStock(pool) {
  const db = getPool(pool);
  if (!db) return { deducted: 0, reversed: 0 };
  await ensureStockSchema(db);
  const pend = await db.query(`
    SELECT oi.id AS order_item_id, oi.order_id, oi.quantity, oi.product_name, oi.sku, o.external_id, s.id AS item_id
    FROM crm_order_items oi
    JOIN crm_orders o ON o.id = oi.order_id
    JOIN crm_stock_items s ON s.active AND oi.sku IS NOT NULL AND oi.sku <> ''
         AND (LOWER(s.sku) = LOWER(oi.sku) OR LOWER(s.omie_code) = LOWER(oi.sku))
    WHERE o.status = 'valido'
      AND COALESCE(o.created_at, NOW()) >= s.tracking_since
      AND NOT EXISTS (SELECT 1 FROM crm_stock_movements m WHERE m.order_item_id = oi.id AND m.kind = 'venda')
    ORDER BY o.created_at ASC, oi.id ASC`);
  let deducted = 0;
  const seen = new Set();
  for (const r of pend.rows) {
    if (seen.has(r.order_item_id)) continue; // mesmo item casando com dois produtos: só o primeiro
    seen.add(r.order_item_id);
    try {
      await withTx(db, (c) => insertMovement(c, {
        itemId: r.item_id, kind: 'venda', delta: -Math.abs(Number(r.quantity) || 1),
        note: `Pedido ${r.external_id || r.order_id}: ${r.product_name}`, actor: { name: 'Venda (automático)' },
        orderId: r.order_id, orderItemId: r.order_item_id,
      }));
      deducted++;
    } catch (e) {
      if (!/duplicate key|uq_crm_stock_mov_order_item/i.test(e.message)) throw e; // outra rodada já deu baixa
    }
  }
  const rev = await db.query(`
    SELECT m.item_id, m.order_id, m.order_item_id, m.quantity, o.status, o.external_id
    FROM crm_stock_movements m
    JOIN crm_orders o ON o.id = m.order_id
    WHERE m.kind = 'venda' AND o.status IN ('cancelado','devolvido')
      AND NOT EXISTS (SELECT 1 FROM crm_stock_movements e WHERE e.order_item_id = m.order_item_id AND e.kind = 'estorno')`);
  let reversed = 0;
  for (const r of rev.rows) {
    try {
      await withTx(db, (c) => insertMovement(c, {
        itemId: r.item_id, kind: 'estorno', delta: -Number(r.quantity),
        note: `Pedido ${r.external_id || r.order_id} ${r.status}: volta ao estoque`, actor: { name: 'Venda (automático)' },
        orderId: r.order_id, orderItemId: r.order_item_id,
      }));
      reversed++;
    } catch (e) {
      if (!/duplicate key|uq_crm_stock_mov_order_item/i.test(e.message)) throw e;
    }
  }
  return { deducted, reversed };
}

/** Itens vendidos (pedidos válidos) cujo código não casa com nenhum produto do estoque. */
async function unmatchedSales({ limit = 50 } = {}, pool) {
  const db = getPool(pool);
  await ensureStockSchema(db);
  const r = await db.query(`
    SELECT oi.sku, MAX(oi.product_name) AS product_name, COUNT(*)::int AS items, SUM(oi.quantity)::numeric AS units, MAX(o.order_date) AS last_sale
    FROM crm_order_items oi JOIN crm_orders o ON o.id = oi.order_id
    WHERE o.status = 'valido' AND oi.sku IS NOT NULL AND oi.sku <> ''
      AND NOT EXISTS (SELECT 1 FROM crm_stock_items s WHERE s.active AND (LOWER(s.sku) = LOWER(oi.sku) OR LOWER(s.omie_code) = LOWER(oi.sku)))
    GROUP BY oi.sku ORDER BY MAX(o.order_date) DESC NULLS LAST LIMIT $1`, [Math.min(200, Number(limit) || 50)]);
  return r.rows.map((x) => ({ ...x, units: Number(x.units) }));
}

/** Dispara a baixa por venda sem nunca derrubar quem chamou (sincronização do Omie, webhook, pedido manual). */
function scheduleSalesDeduction(reason = '') {
  Promise.resolve()
    .then(() => applySalesToStock())
    .then((r) => { if (r && (r.deducted || r.reversed)) console.log(`[Estoque] baixa por venda (${reason}): ${r.deducted} baixas, ${r.reversed} estornos`); })
    .catch((e) => console.warn('[Estoque] baixa por venda falhou:', e.message));
}

// ---------------------------------------------------------------------------------------------
// Importação do bipper (~/Documentos/bipper/contagem.json): { id: { id, sku, name, codes[], count, upd } }
// ---------------------------------------------------------------------------------------------

/**
 * Plano de importação (função pura). Para cada produto do bipper diz o que aconteceria:
 *  - novo          → cria o item com a quantidade contada
 *  - ja_importado  → já veio deste mesmo bipper (external_ref): nada a fazer
 *  - ja_no_estoque → já existe item de estoque com o mesmo código de barras ou SKU: não mexe
 *  - ambiguo       → os sinais apontam para produtos diferentes: precisa de decisão
 * Também informa o código Omie encontrado (por EAN ou SKU) e o produto do site, quando houver.
 */
function planBipperImport(bipper, { stockItems = [], omieProducts = [], siteProducts = [], soldSkus = [] } = {}) {
  const list = Array.isArray(bipper) ? bipper : Object.values(bipper || {});
  const stockByCode = new Map();
  const stockBySku = new Map();
  const stockByRef = new Map();
  for (const s of stockItems) {
    for (const c of s.barcodes || []) stockByCode.set(normalizeCode(c), s);
    if (s.sku) stockBySku.set(String(s.sku).toLowerCase(), s);
    if (s.omie_code) stockBySku.set(String(s.omie_code).toLowerCase(), s);
    if (s.external_ref) stockByRef.set(String(s.external_ref), s);
  }
  const omieByEan = new Map();
  const omieByCode = new Map();
  const omieByName = new Map();
  for (const o of omieProducts) {
    if (o.inativo === 'S') continue;
    const ean = normalizeCode(o.ean);
    if (ean) omieByEan.set(ean, [...(omieByEan.get(ean) || []), o]);
    if (o.codigo) omieByCode.set(String(o.codigo).toLowerCase(), o);
    const n = normalizeName(o.descricao);
    if (n) omieByName.set(n, [...(omieByName.get(n) || []), o]);
  }
  const siteBySku = new Map();
  for (const p of siteProducts) if (p.sku) siteBySku.set(String(p.sku).toLowerCase(), p);
  const sold = new Map(soldSkus.map((x) => [String(x.sku).toLowerCase(), x]));
  const seenCodes = new Map();

  const rows = list.map((b) => {
    const sku = b.sku ? String(b.sku).trim() : null;
    const codes = [...new Set((b.codes || []).map(normalizeCode).filter(Boolean))];
    const count = Number(b.count) || 0;
    const issues = [];
    const row = { bipper_id: b.id, sku, name: String(b.name || '').trim(), codes, count, omie_code: null, omie_name: null, match_by: null, product_id: null, sold: null, status: 'novo', issues, existing_item_id: null };
    if (!row.name) issues.push('sem nome');
    if (!codes.length) issues.push('sem código de barras');

    for (const c of codes) {
      if (seenCodes.has(c)) issues.push(`código ${c} repetido no bipper (${seenCodes.get(c)})`);
      else seenCodes.set(c, row.name);
    }

    // Omie: EAN primeiro, depois SKU = código Omie, por fim nome idêntico
    const byEan = [...new Set(codes.flatMap((c) => omieByEan.get(c) || []))];
    const bySku = sku ? omieByCode.get(sku.toLowerCase()) : null;
    const omieSet = new Map();
    for (const o of byEan) omieSet.set(o.codigo, 'ean');
    if (bySku && !omieSet.has(bySku.codigo)) omieSet.set(bySku.codigo, 'sku');
    if (omieSet.size === 0) {
      const byName = omieByName.get(normalizeName(row.name)) || [];
      if (byName.length === 1) omieSet.set(byName[0].codigo, 'nome');
    }
    if (omieSet.size === 1) {
      const [code, how] = [...omieSet.entries()][0];
      row.omie_code = code;
      row.match_by = how;
      row.omie_name = (omieByCode.get(String(code).toLowerCase()) || {}).descricao || null;
    } else if (omieSet.size > 1) {
      row.status = 'ambiguo';
      issues.push(`aponta para ${omieSet.size} produtos do Omie: ${[...omieSet.keys()].join(', ')}`);
    }

    const site = siteBySku.get(String(row.omie_code || '').toLowerCase()) || (sku ? siteBySku.get(sku.toLowerCase()) : null);
    if (site) row.product_id = site.id;
    const s = sold.get(String(row.omie_code || '').toLowerCase()) || (sku ? sold.get(sku.toLowerCase()) : null);
    if (s) row.sold = { items: Number(s.items) || 0, units: Number(s.units) || 0 };

    // Já existe no estoque do CRM?
    const ref = b.id ? stockByRef.get(String(b.id)) : null;
    if (ref) { row.status = 'ja_importado'; row.existing_item_id = ref.id; return row; }
    const hits = new Set();
    for (const c of codes) if (stockByCode.get(c)) hits.add(stockByCode.get(c).id);
    for (const k of [sku, row.omie_code]) if (k && stockBySku.get(k.toLowerCase())) hits.add(stockBySku.get(k.toLowerCase()).id);
    if (hits.size === 1) { if (row.status !== 'ambiguo') row.status = 'ja_no_estoque'; row.existing_item_id = [...hits][0]; }
    else if (hits.size > 1) { row.status = 'ambiguo'; issues.push('código e SKU já estão em produtos diferentes do estoque'); }
    return row;
  });

  // código de barras repetido entre dois produtos do bipper: os dois ficam ambíguos
  for (const r of rows) if (r.issues.some((i) => /repetido no bipper/.test(i)) && r.status === 'novo') r.status = 'ambiguo';
  for (const r of rows) {
    if (r.status !== 'novo') continue;
    const twin = rows.find((x) => x !== r && r.codes.some((c) => x.codes.includes(c)));
    if (twin) { r.status = 'ambiguo'; r.issues.push(`mesmo código que "${twin.name}"`); continue; }
    const skuTwin = r.sku && rows.find((x) => x !== r && x.sku && x.sku.toLowerCase() === r.sku.toLowerCase());
    if (skuTwin) { r.status = 'ambiguo'; r.issues.push(`mesmo SKU que "${skuTwin.name}"`); }
  }

  const summary = rows.reduce((acc, r) => { acc[r.status] = (acc[r.status] || 0) + 1; return acc; }, {});
  summary.total = rows.length;
  summary.unidades_novas = rows.filter((r) => r.status === 'novo').reduce((a, r) => a + r.count, 0);
  summary.com_codigo_omie = rows.filter((r) => r.omie_code).length;
  summary.sem_codigo_barras = rows.filter((r) => !r.codes.length).length;
  return { summary, rows };
}

function loadOmieSnapshot() {
  try {
    const fs = require('fs');
    const path = require('path');
    const f = path.join(__dirname, '..', 'data', 'omie_live_products.json');
    if (!fs.existsSync(f)) return [];
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    return Array.isArray(d) ? d : [];
  } catch (_) { return []; }
}

async function importBipper(bipper, { apply = false, omieProducts = null } = {}, actor = {}, pool) {
  const db = getPool(pool);
  await ensureStockSchema(db);
  const stockItems = (await db.query(`${ITEM_SELECT} WHERE s.active`)).rows.map(shapeItem);
  const siteProducts = await db.query("SELECT id, sku, name FROM products WHERE status <> 'deleted' AND sku IS NOT NULL")
    .then((r) => r.rows).catch(() => []);
  const soldSkus = await db.query(`
    SELECT oi.sku, COUNT(*)::int AS items, SUM(oi.quantity)::numeric AS units
    FROM crm_order_items oi JOIN crm_orders o ON o.id = oi.order_id
    WHERE o.status = 'valido' AND oi.sku IS NOT NULL AND oi.sku <> '' GROUP BY oi.sku`).then((r) => r.rows).catch(() => []);
  const plan = planBipperImport(bipper, { stockItems, omieProducts: omieProducts || loadOmieSnapshot(), siteProducts, soldSkus });
  if (!apply) return { applied: false, ...plan };

  let created = 0;
  for (const r of plan.rows) {
    if (r.status !== 'novo') continue;
    await createItem({
      name: r.name || r.sku || 'Produto do bipper', sku: r.sku, omie_code: r.omie_code, product_id: r.product_id,
      quantity: r.count, barcodes: r.codes, source: 'bipper', external_ref: r.bipper_id,
      note: 'Importado da contagem do bipper',
    }, actor, db);
    created++;
  }
  return { applied: true, created, ...plan };
}

module.exports = {
  KINDS,
  MANUAL_KINDS,
  normalizeCode,
  ensureStockSchema,
  listItems,
  getItem,
  findByCode,
  createItem,
  updateItem,
  linkBarcode,
  unlinkBarcode,
  applyMovement,
  applyCount,
  undoMovement,
  applySalesToStock,
  unmatchedSales,
  scheduleSalesDeduction,
  planBipperImport,
  importBipper,
};
