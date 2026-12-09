/**
 * Avisos para a equipe (Plano Diretor, seção 08: "Notificar responsável sobre vencimento, atraso e transferência").
 * Aparecem no sino do CRM de quem é o responsável. Vencimento e atraso geram um resumo por dia;
 * transferência gera um aviso por tarefa. Cada aviso pode ser marcado como lido.
 */
const crypto = require('crypto');
const { crmPool } = require('./db');
const { getSettings } = require('./crmSettingsService');

const OPEN = "('pendente','em_andamento','aguardando_resposta','reagendada')";
const TODAY_BR = "(NOW() AT TIME ZONE 'America/Sao_Paulo')::date";
const newId = () => `ntf_${crypto.randomBytes(6).toString('hex')}`;

async function notify({ user_email, kind, title, message = null, task_id = null, route = null, dedup_key = null }) {
  if (!crmPool || !user_email) return null;
  const r = await crmPool.query(
    `INSERT INTO crm_notifications (id, user_email, kind, title, message, task_id, route, dedup_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (dedup_key) DO NOTHING RETURNING id`,
    [newId(), String(user_email).trim().toLowerCase(), kind, String(title).slice(0, 200), message, task_id, route, dedup_key]
  ).catch(() => ({ rows: [] }));
  return r.rows[0]?.id || null;
}

/** Transferência: tarefa passou para outra pessoa (reatribuição ou handoff). */
async function notifyTransfer(task, actorName = 'Equipe CRM', actorEmail = '') {
  if (!task?.assigned_to) return null;
  if (actorEmail && String(actorEmail).toLowerCase() === String(task.assigned_to).toLowerCase()) return null; // assumiu para si
  const s = await getSettings();
  if (!s.notify_transfer) return null;
  return notify({
    user_email: task.assigned_to,
    kind: 'transferencia',
    title: `${actorName} passou uma tarefa para você`,
    message: task.title,
    task_id: task.id,
    route: '/tarefas',
    dedup_key: `transf:${task.id}:${String(task.assigned_to).toLowerCase()}:${Date.now()}`,
  });
}

/** Resumo diário de vencimento e atraso para um usuário (idempotente no dia). */
async function generateDueNotifications(userEmail) {
  if (!crmPool || !userEmail) return 0;
  const email = String(userEmail).trim().toLowerCase();
  const s = await getSettings();
  const { rows: [c] } = await crmPool.query(
    `SELECT COUNT(*) FILTER (WHERE due_date = ${TODAY_BR})::int AS today,
            COUNT(*) FILTER (WHERE due_date < ${TODAY_BR})::int AS overdue,
            ${TODAY_BR}::text AS day
       FROM crm_tasks WHERE LOWER(COALESCE(assigned_to, '')) = $1 AND status IN ${OPEN}`,
    [email]
  );
  let n = 0;
  if (s.notify_due_today && c.today > 0) {
    if (await notify({ user_email: email, kind: 'vencimento', title: `${c.today} tarefa${c.today > 1 ? 's vencem' : ' vence'} hoje`,
      route: '/tarefas', dedup_key: `venc:${email}:${c.day}` })) n++;
  }
  if (s.notify_overdue && c.overdue > 0) {
    if (await notify({ user_email: email, kind: 'atraso', title: `${c.overdue} tarefa${c.overdue > 1 ? 's atrasadas' : ' atrasada'}`,
      message: 'Priorize as atrasadas e as pendências críticas.', route: '/tarefas', dedup_key: `atraso:${email}:${c.day}` })) n++;
  }
  return n;
}

/** Job diário: resumo para todos que têm tarefas abertas. */
async function generateDueNotificationsForAll() {
  if (!crmPool) return { users: 0, created: 0 };
  const { rows } = await crmPool.query(
    `SELECT DISTINCT LOWER(assigned_to) AS email FROM crm_tasks
      WHERE status IN ${OPEN} AND assigned_to IS NOT NULL AND TRIM(assigned_to) <> '' AND due_date <= ${TODAY_BR}`
  );
  let created = 0;
  for (const r of rows) created += await generateDueNotifications(r.email);
  return { users: rows.length, created };
}

async function listNotifications(userEmail, { limit = 20 } = {}) {
  if (!crmPool || !userEmail) return [];
  const email = String(userEmail).trim().toLowerCase();
  await generateDueNotifications(email).catch(() => {});
  const { rows } = await crmPool.query(
    `SELECT id, kind, title, message, task_id, route, read_at, created_at FROM crm_notifications
      WHERE user_email = $1 AND (read_at IS NULL OR created_at > NOW() - INTERVAL '3 days')
      ORDER BY (read_at IS NULL) DESC, created_at DESC LIMIT $2`,
    [email, limit]
  );
  return rows;
}

async function markRead(userEmail, id = null) {
  if (!crmPool || !userEmail) return 0;
  const email = String(userEmail).trim().toLowerCase();
  const r = id
    ? await crmPool.query('UPDATE crm_notifications SET read_at = NOW() WHERE id = $1 AND user_email = $2 AND read_at IS NULL', [id, email])
    : await crmPool.query('UPDATE crm_notifications SET read_at = NOW() WHERE user_email = $1 AND read_at IS NULL', [email]);
  return r.rowCount || 0;
}

module.exports = { notify, notifyTransfer, generateDueNotifications, generateDueNotificationsForAll, listNotifications, markRead };
