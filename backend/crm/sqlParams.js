/**
 * Formulários mandam "" quando o campo fica em branco. Em coluna de data, número, booleano ou JSON o
 * Postgres recusa ("invalid input syntax for type date: \"\""). Aqui o "" vira NULL nessas colunas;
 * nas colunas de texto o "" continua sendo gravado como está.
 */
const TEXT_TYPES = new Set(['text', 'character varying', 'character', 'citext', 'name']);
const cache = new Map();

async function columnTypes(pool, table) {
  const key = table;
  if (cache.has(key)) return cache.get(key);
  const [schema, name] = table.includes('.') ? table.split('.') : [null, table];
  const { rows } = await pool.query(
    `SELECT column_name, data_type FROM information_schema.columns
      WHERE table_name = $1 AND ($2::text IS NULL OR table_schema = $2)
        AND ($2::text IS NOT NULL OR table_schema = ANY (current_schemas(false)))`,
    [name, schema]
  );
  const map = new Map(rows.map((r) => [r.column_name, r.data_type]));
  if (map.size) cache.set(key, map);
  return map;
}

/** Valor pronto para gravar: "" (ou só espaços) vira null quando a coluna não é de texto. */
async function cleanValue(pool, table, column, value) {
  if (typeof value !== 'string' || value.trim() !== '') return value;
  try {
    const type = (await columnTypes(pool, table)).get(column);
    if (type && !TEXT_TYPES.has(type)) return null;
  } catch (_) { /* sem catálogo: mantém o valor */ }
  return value;
}

/** Aplica cleanValue em todas as chaves de um objeto (cópia rasa). */
async function cleanRow(pool, table, data = {}) {
  const out = { ...data };
  for (const k of Object.keys(out)) out[k] = await cleanValue(pool, table, k, out[k]);
  return out;
}

module.exports = { cleanValue, cleanRow, columnTypes, _cache: cache };
