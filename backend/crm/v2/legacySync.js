'use strict';
/**
 * Ponte CRM antigo (public) → CRM 2.0 (schema crm2) durante a convivência.
 * O Omie (sync incremental, webhook) e o pedido manual do CRM antigo gravam em public.crm_orders; esta ponte
 * traz para o crm2 o que for novo (mesma SQL idempotente da migração 003) e propaga mudanças de status,
 * entrega, instalação e devolução, passando pelo motor do 2.0 (cancelamento cancela tarefas, recálculo etc.).
 * Nunca altera nem apaga nada em public.
 */
const fs = require('fs');
const path = require('path');

const COPY_SQL = fs.readFileSync(path.join(__dirname, '..', '..', 'migrations', 'crm2', '003_crm2_copia_legado.up.sql'), 'utf8');
const STATUS_OK = new Set(['valido', 'cancelado', 'devolvido', 'devolvido_parcial']);
const day = (v) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : null);

async function syncLegacy(db, { userId = 'sync-legado' } = {}) {
  const started = Date.now();
  const { rows: [has] } = await db.query("SELECT to_regclass('public.crm_orders') IS NOT NULL AS ok, to_regclass('crm2.crm_orders') IS NOT NULL AS v2");
  if (!has.ok || !has.v2) return { skipped: true };

  const before = await db.query('SELECT (SELECT COUNT(*) FROM crm2.crm_orders)::int o, (SELECT COUNT(*) FROM crm2.crm_tasks)::int t');
  await db.query(COPY_SQL);
  const after = await db.query('SELECT (SELECT COUNT(*) FROM crm2.crm_orders)::int o, (SELECT COUNT(*) FROM crm2.crm_tasks)::int t');

  // Pedido novo (pós-instalação) vindo do CRM antigo/Omie: gera a régua do 2.0 (idempotente)
  const { generateOrderCadence, updateOrderStatus } = require('./taskEngine');
  const { rows: fresh } = await db.query(`
    SELECT id FROM crm2.crm_orders o WHERE NOT is_historical AND legado IS NOT NULL AND status IN ('valido','devolvido_parcial')
       AND NOT EXISTS (SELECT 1 FROM crm2.crm_tasks t WHERE t.order_id = o.id)`);
  for (const o of fresh) await generateOrderCadence(db, o.id);

  // Pedidos já copiados que mudaram no CRM antigo (ex.: Omie cancelou, entrega registrada)
  const { rows: changed } = await db.query(`
    SELECT n.id, to_jsonb(o) AS atual, o.status, o.delivery_date, o.installation_date, o.return_amount
      FROM crm2.crm_orders n JOIN public.crm_orders o ON o.id = n.id
     WHERE n.legado IS NOT NULL AND n.legado IS DISTINCT FROM to_jsonb(o)`);
  let updated = 0;
  for (const r of changed) {
    const old = (await db.query('SELECT legado FROM crm2.crm_orders WHERE id = $1', [r.id])).rows[0].legado || {};
    const patch = {};
    if (r.status !== old.status && STATUS_OK.has(r.status)) patch.status = r.status;
    if (day(r.delivery_date) !== day(old.delivery_date) && r.delivery_date) patch.delivered_at = day(r.delivery_date);
    if (day(r.installation_date) !== day(old.installation_date) && r.installation_date) patch.installed_at = day(r.installation_date);
    if (Number(r.return_amount || 0) !== Number(old.return_amount || 0)) patch.returned_value = Number(r.return_amount || 0);
    if (Object.keys(patch).length) {
      await updateOrderStatus(db, r.id, patch, userId);
      updated += 1;
    }
    await db.query('UPDATE crm2.crm_orders SET legado = $2 WHERE id = $1', [r.id, JSON.stringify(r.atual)]);
  }
  const end = await db.query('SELECT COUNT(*)::int t FROM crm2.crm_tasks');
  return {
    new_orders: after.rows[0].o - before.rows[0].o,
    new_tasks: end.rows[0].t - before.rows[0].t,
    updated_orders: updated,
    ms: Date.now() - started,
  };
}

/** Roda a ponte em segundo plano depois de uma gravação no CRM antigo (só com o 2.0 ligado). */
let running = null;
function scheduleLegacySync(getDb, reason = '') {
  if (process.env.CRM2_ENABLED !== '1') return;
  if (running) return;
  running = (async () => {
    try {
      const r = await syncLegacy(getDb());
      if (!r.skipped && (r.new_orders || r.updated_orders)) console.log(`[CRM2 ponte] ${reason}: ${JSON.stringify(r)}`);
    } catch (err) {
      console.error(`[CRM2 ponte] Falha (${reason}):`, err.message);
    } finally {
      running = null;
    }
  })();
}

module.exports = { syncLegacy, scheduleLegacySync };
