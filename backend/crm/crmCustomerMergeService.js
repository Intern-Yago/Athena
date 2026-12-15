/**
 * Unificação de cadastros de clientes (duplicados, triplicados…).
 *
 * - findDuplicates(): sugere grupos de cadastros que parecem o mesmo cliente
 *   (mesmo CNPJ/CPF, mesmo telefone, mesmo nome, ou CNPJ inválido parecido com outro válido).
 * - previewMerge(ids): mostra os cadastros lado a lado e o que está ligado a cada um.
 * - mergeCustomers(): move tudo para o cadastro que fica, numa transação só, guarda uma cópia
 *   em crm_customer_merges (para desfazer) e registra no log de auditoria.
 * - undoMerge(id): recria os cadastros apagados e devolve o que era de cada um.
 */
const crypto = require('crypto');

function getPool(pool) {
  return pool || require('./db').crmPool;
}

// Campos que a pessoa escolhe de qual cadastro vem (o resto fica do cadastro mantido)
const MERGE_FIELDS = [
  'name', 'fantasy_name', 'cnpj', 'cpf', 'phone', 'phone2', 'email', 'address', 'city', 'state', 'cep',
  'birthday', 'category', 'relationship_type', 'commercial_origin', 'acquisition_origin', 'omie_client_id',
];
const FIELD_LABELS = {
  name: 'Nome / Razão social', fantasy_name: 'Nome fantasia', cnpj: 'CNPJ', cpf: 'CPF', phone: 'Telefone',
  phone2: 'Telefone 2', email: 'E-mail', address: 'Endereço', city: 'Cidade', state: 'UF', cep: 'CEP',
  birthday: 'Aniversário', category: 'Categoria', relationship_type: 'Relacionamento',
  commercial_origin: 'Modalidade', acquisition_origin: 'Origem', omie_client_id: 'Código no Omie',
};
const REF_LABELS = {
  crm_orders: 'pedidos', crm_leads: 'cards nos funis', crm_tasks: 'tarefas', crm_customer_history: 'histórico',
  crm_interactions: 'interações', crm_opportunities: 'oportunidades', crm_sector_tickets: 'chamados',
  crm_kommo_analyzed_talks: 'conversas do Kommo', crm_vouchers: 'vouchers', crm_appointments: 'agendamentos',
  subscriptions: 'assinaturas', subscription_equipment: 'equipamentos de assinatura', maintenance_visits: 'visitas',
  subscription_documents: 'documentos', crm_customer_branches: 'filiais', crm_stock_items: 'itens de estoque',
};

class MergeError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

// ───────────────────────── utilidades ─────────────────────────

const digits = (s) => String(s || '').replace(/\D/g, '');

function isValidCnpj(c) {
  const d = digits(c);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (len) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = w.reduce((acc, wi, i) => acc + wi * Number(d[i]), 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

function phoneKey(raw) {
  let d = digits(raw);
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  if (d.length < 10) return '';
  return d.slice(0, 2) + d.slice(-8);
}

const NAME_STOP = new Set(['ltda', 'me', 'epp', 'eireli', 'sa', 's', 'a', 'cliente', 'de', 'da', 'do', 'das', 'dos', 'e', 'mei']);
function nameKey(raw) {
  const words = String(raw || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\bauto\s*mec(anica)?\b/g, 'automecanica')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !NAME_STOP.has(w));
  return words.join(' ');
}

function hamming(a, b) {
  if (a.length !== b.length) return Infinity;
  let n = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) n += 1;
  return n;
}

/**
 * Tabelas que apontam para um cliente do CRM: as com chave estrangeira para crm_customers (qualquer schema,
 * qualquer nome de coluna) e as do schema public com coluna customer_id sem chave estrangeira.
 * Devolve [{ key, sql, col }]: key = nome para exibir/guardar, sql = tabela já entre aspas, col = coluna.
 */
async function refTables(db) {
  const out = new Map();
  const fk = (await db.query(
    `SELECT n.nspname AS sch, c.relname AS tbl, a.attname AS col
     FROM pg_constraint k
     JOIN pg_class c ON c.oid = k.conrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
     WHERE k.confrelid = 'crm_customers'::regclass AND k.contype = 'f' AND array_length(k.conkey, 1) = 1`
  ).catch(() => ({ rows: [] }))).rows;
  const cols = (await db.query(
    `SELECT table_schema AS sch, table_name AS tbl, column_name AS col FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'customer_id' AND table_name <> 'crm_customers'
       AND (table_name LIKE 'crm\\_%' OR table_name LIKE 'subscription%' OR table_name = 'maintenance_visits')`
  )).rows;
  for (const r of [...fk, ...cols]) {
    const key = r.sch === 'public' ? r.tbl : `${r.sch}.${r.tbl}`;
    out.set(`${key}|${r.col}`, { key, sql: `${quoteIdent(r.sch)}.${quoteIdent(r.tbl)}`, col: r.col });
  }
  return [...out.values()].sort((a, b) => a.key.localeCompare(b.key));
}

async function primaryKeyOf(db, table) {
  const { rows } = await db.query(
    `SELECT a.attname AS col FROM pg_index i
     JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
     WHERE i.indrelid = $1::regclass AND i.indisprimary`, [table]
  ).catch(() => ({ rows: [] }));
  return rows.length === 1 ? rows[0].col : null;
}

const quoteIdent = (s) => `"${String(s).replace(/"/g, '""')}"`;

// ───────────────────────── duplicados ─────────────────────────

/**
 * Agrupa cadastros parecidos (função pura, testável). customers: [{ id, name, fantasy_name, cnpj, cpf, phone, phone2, orders }]
 */
function groupDuplicates(customers = []) {
  const parent = new Map(customers.map((c) => [c.id, c.id]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const reasons = new Map(); // "a|b" → Set
  const link = (a, b, why) => {
    if (a === b) return;
    parent.set(find(a), find(b));
    const k = [a, b].sort().join('|');
    if (!reasons.has(k)) reasons.set(k, new Set());
    reasons.get(k).add(why);
  };
  const bucket = (keyFn, why, maxSize = 6) => {
    const m = new Map();
    for (const c of customers) for (const k of keyFn(c)) if (k) m.set(k, [...(m.get(k) || []), c.id]);
    for (const ids of m.values()) {
      if (ids.length < 2 || ids.length > maxSize) continue; // número genérico/compartilhado demais: ignora
      for (let i = 1; i < ids.length; i += 1) link(ids[0], ids[i], why);
    }
  };
  bucket((c) => [digits(c.cnpj).length === 14 ? digits(c.cnpj) : '', digits(c.cpf).length === 11 ? digits(c.cpf) : ''], 'mesmo CNPJ/CPF');
  bucket((c) => [phoneKey(c.phone), phoneKey(c.phone2)], 'mesmo telefone');
  // Mesmo nome: um nome de uma palavra só (ex.: "Alexandre") não junta cadastros com telefones diferentes
  {
    const m = new Map();
    for (const c of customers) {
      const keys = [...new Set([nameKey(c.name), nameKey(c.fantasy_name)].filter((k) => k && k.length >= 6))];
      for (const k of keys) m.set(k, [...(m.get(k) || []), c]);
    }
    for (const [k, list] of m) {
      if (list.length < 2 || list.length > 8) continue;
      const oneWord = !k.includes(' ');
      for (let i = 1; i < list.length; i += 1) {
        const a = phoneKey(list[0].phone);
        const b = phoneKey(list[i].phone);
        if (oneWord && a && b && a !== b) continue;
        link(list[0].id, list[i].id, 'mesmo nome');
      }
    }
  }

  // CNPJ inválido parecido (até 2 dígitos diferentes) com um válido: erro de digitação
  const valid = customers.filter((c) => isValidCnpj(c.cnpj));
  for (const c of customers) {
    const d = digits(c.cnpj);
    if (d.length !== 14 || isValidCnpj(d)) continue;
    for (const v of valid) if (v.id !== c.id && hamming(d, digits(v.cnpj)) <= 2) link(c.id, v.id, 'CNPJ digitado errado');
  }

  const groups = new Map();
  for (const c of customers) {
    const r = find(c.id);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(c);
  }
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => {
      const ids = g.map((c) => c.id);
      const why = new Set();
      for (const [k, set] of reasons) {
        const [a, b] = k.split('|');
        if (ids.includes(a) && ids.includes(b)) set.forEach((x) => why.add(x));
      }
      // Sugere manter: CNPJ válido, mais pedidos, mais antigo
      const ranked = [...g].sort((a, b) => (Number(isValidCnpj(b.cnpj)) - Number(isValidCnpj(a.cnpj)))
        || ((Number(b.orders) || 0) - (Number(a.orders) || 0))
        || String(a.created_at || '').localeCompare(String(b.created_at || '')));
      return { ids, suggested_keep: ranked[0].id, reasons: [...why], customers: g };
    })
    .sort((a, b) => b.ids.length - a.ids.length || a.customers[0].name.localeCompare(b.customers[0].name));
}

async function findDuplicates({ limit = 100 } = {}, pool) {
  const db = getPool(pool);
  const { rows } = await db.query(`
    SELECT c.id, c.name, c.fantasy_name, c.cnpj, c.cpf, c.phone, c.phone2, c.city, c.state, c.created_at,
           (SELECT COUNT(*)::int FROM crm_orders o WHERE o.customer_id = c.id) AS orders
    FROM crm_customers c`);
  return groupDuplicates(rows).slice(0, Math.max(1, Math.min(500, Number(limit) || 100)));
}

// ───────────────────────── prévia ─────────────────────────

async function countRefs(db, ids, tables) {
  const out = Object.fromEntries(ids.map((id) => [id, {}]));
  for (const t of tables) {
    const c = quoteIdent(t.col);
    const { rows } = await db.query(
      `SELECT ${c}::text AS cid, COUNT(*)::int AS n FROM ${t.sql} WHERE ${c}::text = ANY($1) GROUP BY 1`, [ids]
    ).catch(() => ({ rows: [] }));
    for (const r of rows) out[r.cid][t.key] = (out[r.cid][t.key] || 0) + r.n;
  }
  return out;
}

async function previewMerge(ids = [], pool) {
  const db = getPool(pool);
  const uniq = [...new Set((ids || []).map(String).filter(Boolean))];
  if (uniq.length < 2) throw new MergeError('Escolha pelo menos dois cadastros.');
  if (uniq.length > 10) throw new MergeError('Unifique no máximo 10 cadastros por vez.');
  const { rows } = await db.query('SELECT * FROM crm_customers WHERE id = ANY($1)', [uniq]);
  if (rows.length !== uniq.length) throw new MergeError('Algum cadastro não existe mais (pode já ter sido unificado).', 404);
  const tables = await refTables(db);
  const refs = await countRefs(db, uniq, tables);
  const customers = uniq.map((id) => {
    const c = rows.find((r) => r.id === id);
    return { ...c, cnpj_valid: isValidCnpj(c.cnpj), refs: refs[id], refs_total: Object.values(refs[id]).reduce((a, b) => a + b, 0) };
  });
  const suggested = groupDuplicates(customers.map((c) => ({ ...c, orders: c.refs.crm_orders || 0 })))[0]?.suggested_keep || customers[0].id;
  return { customers, fields: MERGE_FIELDS.map((f) => ({ key: f, label: FIELD_LABELS[f] })), ref_labels: REF_LABELS, suggested_keep: suggested };
}

// ───────────────────────── unificar ─────────────────────────

async function ensureMergeSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS crm_customer_merges (
      id VARCHAR(64) PRIMARY KEY,
      kept_id VARCHAR(64) NOT NULL,
      merged_ids JSONB NOT NULL,
      kept_before JSONB NOT NULL,
      merged_rows JSONB NOT NULL,
      moved JSONB NOT NULL,
      actor_name VARCHAR(180),
      actor_email VARCHAR(180),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      undone_at TIMESTAMPTZ,
      undone_by VARCHAR(180)
    )`);
}

/**
 * keepId: cadastro que fica. mergeIds: os que somem. fields: { campo: idDeOndeVemOValor }.
 */
async function mergeCustomers({ keepId, mergeIds = [], fields = {} } = {}, actor = {}, pool) {
  const db = getPool(pool);
  const keep = String(keepId || '');
  const dups = [...new Set((mergeIds || []).map(String))].filter((id) => id && id !== keep);
  if (!keep || !dups.length) throw new MergeError('Escolha o cadastro que fica e pelo menos um para juntar a ele.');
  if (dups.length > 9) throw new MergeError('Unifique no máximo 10 cadastros por vez.');
  await ensureMergeSchema(db);
  const all = [keep, ...dups];
  const tables = await refTables(db);
  const pks = {};
  for (const t of tables) pks[t.key + '|' + t.col] = await primaryKeyOf(db, t.sql);

  const client = db.connect ? await db.connect() : db;
  const release = () => { if (client !== db && client.release) client.release(); };
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM crm_customers WHERE id = ANY($1) FOR UPDATE', [all]);
    if (rows.length !== all.length) throw new MergeError('Algum cadastro não existe mais (pode já ter sido unificado).', 404);
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    const kept = by[keep];

    // Valores escolhidos: o que a pessoa marcou; se não marcou e o mantido está vazio, pega o primeiro preenchido
    const set = {};
    for (const f of MERGE_FIELDS) {
      if (!(f in kept)) continue;
      const src = fields?.[f];
      if (src && by[src] && src !== keep) set[f] = by[src][f];
      else if ((kept[f] == null || kept[f] === '') && !src) {
        const from = dups.find((d) => by[d][f] != null && by[d][f] !== '');
        if (from) set[f] = by[from][f];
      }
    }
    if ('notes' in kept) {
      const notes = [kept.notes, ...dups.map((d) => by[d].notes)].filter((x) => x && String(x).trim());
      const when = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      notes.push(`Cadastro unificado em ${when} por ${actor.name || actor.email || 'equipe'}: juntou ${dups.map((d) => `"${by[d].name}"`).join(', ')}.`);
      set.notes = notes.join('\n');
    }

    // 1) Move o que é de cada cadastro repetido, guardando quais linhas foram (para desfazer)
    const moved = {};
    for (const t of tables) {
      const pk = pks[t.key + '|' + t.col];
      const c = quoteIdent(t.col);
      // De qual cadastro era cada linha (para desfazer)
      const before = (await client.query(
        `SELECT ${pk ? `${quoteIdent(pk)}::text` : 'NULL'} AS pk, ${c}::text AS cid FROM ${t.sql} WHERE ${c}::text = ANY($1)`, [dups]
      )).rows;
      if (!before.length) continue; // nada desse cadastro nesta tabela
      const r = await client.query(
        `UPDATE ${t.sql} SET ${c} = $1 WHERE ${c}::text = ANY($2)`, [keep, dups]
      ).catch((e) => { throw new MergeError(`Não consegui mover ${REF_LABELS[t.key] || t.key}: ${e.message}`, 500); });
      if (r.rowCount) {
        const prev = moved[t.key];
        const origin = pk ? Object.fromEntries(before.map((x) => [x.pk, x.cid])) : {};
        moved[prev ? `${t.key}.${t.col}` : t.key] = { sql: t.sql, col: t.col, pk, count: r.rowCount, origin };
      }
    }

    // 2) Apaga os repetidos (antes de atualizar o mantido, por causa de CNPJ único)
    await client.query('DELETE FROM crm_customers WHERE id = ANY($1)', [dups]);

    // 3) Atualiza o cadastro que fica
    const keys = Object.keys(set);
    if (keys.length) {
      await client.query(
        `UPDATE crm_customers SET ${keys.map((k, i) => `${quoteIdent(k)} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1`,
        [keep, ...keys.map((k) => set[k])]
      );
    }

    const mergeId = `mrg_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    await client.query(
      `INSERT INTO crm_customer_merges (id, kept_id, merged_ids, kept_before, merged_rows, moved, actor_name, actor_email)
       VALUES ($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,$6::jsonb,$7,$8)`,
      [mergeId, keep, JSON.stringify(dups), JSON.stringify(kept), JSON.stringify(dups.map((d) => by[d])), JSON.stringify(moved),
        actor.name || null, actor.email || null]
    );
    await client.query(
      `INSERT INTO crm_audit_logs (id, actor_id, actor_name, actor_email, actor_role, action, target_id, target_name, details, created_at)
       VALUES ($1,$2,$3,$4,$5,'customer_merge',$6,$7,$8::jsonb,NOW())`,
      [`aud_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`, actor.id || null, actor.name || actor.email || 'Sistema',
        actor.email || null, actor.role || null, keep, set.name || kept.name,
        JSON.stringify({ merge_id: mergeId, merged: dups.map((d) => ({ id: d, name: by[d].name })), moved: Object.fromEntries(Object.entries(moved).map(([t, m]) => [t, m.count])) })]
    ).catch(() => {});
    await client.query('COMMIT');
    return {
      merge_id: mergeId, kept_id: keep, merged_ids: dups,
      moved: Object.fromEntries(Object.entries(moved).map(([t, m]) => [t, m.count])),
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    release();
  }
}

/** Recalcula curva ABC/RFV depois de unificar (fora da transação; falha não desfaz nada). */
async function recalcAfterMerge() {
  try { await require('./crmIntelligenceService').recalculateAllCustomerMetrics(); } catch (_) { /* job diário recalcula */ }
}

// ───────────────────────── histórico e desfazer ─────────────────────────

async function listMerges({ limit = 30 } = {}, pool) {
  const db = getPool(pool);
  await ensureMergeSchema(db);
  const { rows } = await db.query(
    `SELECT m.id, m.kept_id, m.merged_ids, m.merged_rows, m.kept_before->>'name' AS kept_before_name, m.moved, m.actor_name, m.actor_email, m.created_at, m.undone_at, m.undone_by,
            c.name AS kept_name
     FROM crm_customer_merges m LEFT JOIN crm_customers c ON c.id = m.kept_id
     ORDER BY m.created_at DESC LIMIT $1`, [Math.max(1, Math.min(200, Number(limit) || 30))]);
  return rows.map((r) => ({
    id: r.id, kept_id: r.kept_id, kept_name: r.kept_name, kept_before_name: r.kept_before_name, created_at: r.created_at, actor_name: r.actor_name || r.actor_email,
    undone_at: r.undone_at, undone_by: r.undone_by,
    merged: (r.merged_rows || []).map((c) => ({ id: c.id, name: c.name })),
    moved: Object.fromEntries(Object.entries(r.moved || {}).map(([t, m]) => [t, m.count])),
  }));
}

/**
 * Desfaz: recria os cadastros apagados, devolve as linhas que eram de cada um e restaura o mantido.
 * Usa a cópia guardada; linhas criadas depois da unificação continuam no cadastro mantido.
 */
async function undoMerge(mergeId, actor = {}, pool) {
  const db = getPool(pool);
  await ensureMergeSchema(db);
  const client = db.connect ? await db.connect() : db;
  const release = () => { if (client !== db && client.release) client.release(); };
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM crm_customer_merges WHERE id = $1 FOR UPDATE', [mergeId]);
    const m = rows[0];
    if (!m) throw new MergeError('Unificação não encontrada.', 404);
    if (m.undone_at) throw new MergeError('Esta unificação já foi desfeita.');
    const merged = m.merged_rows || [];
    const kept = m.kept_before || {};
    const exists = (await client.query('SELECT id FROM crm_customers WHERE id = ANY($1)', [merged.map((c) => c.id)])).rows;
    if (exists.length) throw new MergeError('Um dos cadastros já existe de novo; não dá para desfazer automaticamente.');

    // Restaura o mantido primeiro (devolve CNPJ etc. que tenham vindo dos outros)
    const cols = Object.keys(kept).filter((k) => k !== 'id');
    if (cols.length) {
      await client.query(
        `UPDATE crm_customers SET ${cols.map((k, i) => `${quoteIdent(k)} = $${i + 2}`).join(', ')} WHERE id = $1`,
        [m.kept_id, ...cols.map((k) => (kept[k] !== null && typeof kept[k] === 'object' && !(kept[k] instanceof Date) ? JSON.stringify(kept[k]) : kept[k]))]
      );
    }
    for (const c of merged) {
      const keys = Object.keys(c);
      await client.query(
        `INSERT INTO crm_customers (${keys.map(quoteIdent).join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
        keys.map((k) => (c[k] !== null && typeof c[k] === 'object' && !(c[k] instanceof Date) ? JSON.stringify(c[k]) : c[k]))
      );
    }
    // Devolve as linhas movidas para o dono original
    let returned = 0;
    for (const [t, info] of Object.entries(m.moved || {})) {
      if (!info.pk || !info.origin) continue;
      for (const [rowPk, cid] of Object.entries(info.origin)) {
        const tableSql = info.sql || quoteIdent(t);
        const col = quoteIdent(info.col || 'customer_id');
        const r = await client.query(`UPDATE ${tableSql} SET ${col} = $1 WHERE ${quoteIdent(info.pk)}::text = $2`, [cid, rowPk]);
        returned += r.rowCount;
      }
    }
    await client.query('UPDATE crm_customer_merges SET undone_at = NOW(), undone_by = $2 WHERE id = $1', [mergeId, actor.name || actor.email || null]);
    await client.query('COMMIT');
    return { undone: true, restored: merged.map((c) => c.id), returned };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    release();
  }
}

module.exports = {
  MergeError, findDuplicates, previewMerge, mergeCustomers, recalcAfterMerge, listMerges, undoMerge,
  _internal: { groupDuplicates, isValidCnpj, phoneKey, nameKey },
};
