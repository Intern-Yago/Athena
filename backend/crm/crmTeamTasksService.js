/**
 * Tarefas da equipe — visão da gestora.
 * Mostra, por pessoa, quanto está aberto, atrasado e feito, as tarefas mais atrasadas,
 * e deixa a gestora cobrar (aviso no sino da pessoa) sem sair da tela.
 */
const { crmPool } = require('./db');

const OPEN = `('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')`;
const TODAY = "(NOW() AT TIME ZONE 'America/Sao_Paulo')::date";
const norm = (s) => String(s || '').trim().toLowerCase();

/**
 * @param {Array<{email:string,name:string,role?:string}>} team  pessoas da equipe (para mostrar quem está zerado)
 * @param {{ lateLimit?: number }} opts
 */
async function getTeamTaskOverview(team = [], { lateLimit = 8 } = {}) {
  if (!crmPool) return { people: [], totals: {} };

  const { rows } = await crmPool.query(`
    SELECT LOWER(COALESCE(NULLIF(TRIM(assigned_to), ''), '')) AS email,
      (ARRAY_AGG(assigned_name ORDER BY updated_at DESC NULLS LAST) FILTER (WHERE assigned_name IS NOT NULL))[1] AS name,
      COUNT(*) FILTER (WHERE status IN ${OPEN}) AS abertas,
      COUNT(*) FILTER (WHERE status IN ${OPEN} AND due_date < ${TODAY}) AS atrasadas,
      COUNT(*) FILTER (WHERE status IN ${OPEN} AND due_date = ${TODAY}) AS hoje,
      COUNT(*) FILTER (WHERE status = 'aguardando_resposta') AS aguardando,
      COUNT(*) FILTER (WHERE status IN ${OPEN} AND priority = 'P0') AS p0,
      COUNT(*) FILTER (WHERE status = 'concluida' AND (completed_at AT TIME ZONE 'America/Sao_Paulo')::date = ${TODAY}) AS feitas_hoje,
      COUNT(*) FILTER (WHERE status = 'concluida' AND completed_at >= NOW() - INTERVAL '7 days') AS feitas_7d,
      MAX(${TODAY} - due_date) FILTER (WHERE status IN ${OPEN} AND due_date < ${TODAY}) AS maior_atraso,
      MAX(completed_at) FILTER (WHERE status = 'concluida') AS ultima_conclusao
    FROM crm_tasks
    GROUP BY 1`);

  const byEmail = new Map(rows.map((r) => [r.email, r]));
  const people = [];
  const seen = new Set();
  const toPerson = (email, name, role, r) => ({
    email,
    name: name || (email ? email.split('@')[0] : 'Sem responsável'),
    role: role || null,
    abertas: Number(r?.abertas || 0),
    atrasadas: Number(r?.atrasadas || 0),
    hoje: Number(r?.hoje || 0),
    aguardando: Number(r?.aguardando || 0),
    p0: Number(r?.p0 || 0),
    feitasHoje: Number(r?.feitas_hoje || 0),
    feitas7d: Number(r?.feitas_7d || 0),
    maiorAtraso: r?.maior_atraso == null ? 0 : Number(r.maior_atraso),
    ultimaConclusao: r?.ultima_conclusao || null,
    tarefasAtrasadas: [],
  });

  for (const u of team) {
    const email = norm(u.email);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    const r = byEmail.get(email);
    people.push(toPerson(email, u.name || r?.name, u.role, r));
  }
  // Responsável que não está (mais) na equipe, mas ainda tem tarefas
  for (const r of rows) {
    if (!r.email || seen.has(r.email) || /^teste\./.test(r.email)) continue;
    if (Number(r.abertas) === 0 && Number(r.feitas_7d) === 0) continue;
    seen.add(r.email);
    people.push({ ...toPerson(r.email, r.name, null, r), foraDaEquipe: true });
  }
  const unassigned = byEmail.get('');
  if (unassigned && Number(unassigned.abertas) > 0) people.push(toPerson('', 'Sem responsável', null, unassigned));

  // Tarefas mais atrasadas de cada pessoa (para cobrar ou passar para outra)
  const late = await crmPool.query(`
    SELECT * FROM (
      SELECT t.id, t.title, t.task_category, t.priority, t.status, t.due_date::text AS due_date,
        ${TODAY} - t.due_date AS dias_atraso, c.name AS customer_name,
        LOWER(COALESCE(NULLIF(TRIM(t.assigned_to), ''), '')) AS email,
        ROW_NUMBER() OVER (PARTITION BY LOWER(COALESCE(NULLIF(TRIM(t.assigned_to), ''), '')) ORDER BY t.due_date, t.priority) AS rn
      FROM crm_tasks t LEFT JOIN crm_customers c ON c.id = t.customer_id
      WHERE t.status IN ${OPEN} AND t.due_date < ${TODAY}
    ) x WHERE rn <= $1`, [lateLimit]);
  const lateBy = new Map();
  for (const t of late.rows) {
    if (!lateBy.has(t.email)) lateBy.set(t.email, []);
    lateBy.get(t.email).push({ ...t, dias_atraso: Number(t.dias_atraso), rn: undefined });
  }
  for (const p of people) p.tarefasAtrasadas = lateBy.get(p.email) || [];

  people.sort((a, b) => (b.atrasadas - a.atrasadas) || (b.abertas - a.abertas) || a.name.localeCompare(b.name));
  const sum = (k) => people.reduce((s, p) => s + p[k], 0);
  return {
    people,
    totals: { abertas: sum('abertas'), atrasadas: sum('atrasadas'), hoje: sum('hoje'), p0: sum('p0'), feitasHoje: sum('feitasHoje'), feitas7d: sum('feitas7d') },
  };
}

/** Cobra a pessoa: aviso no sino com o que está atrasado. No máximo um aviso por pessoa por hora. */
async function nudgePerson({ email, actorName = 'Gestão', note = '' } = {}) {
  if (!crmPool) throw new Error('Banco do CRM indisponível.');
  const target = norm(email);
  if (!target) throw Object.assign(new Error('Escolha a pessoa a ser cobrada.'), { status: 400 });
  const { rows } = await crmPool.query(`
    SELECT COUNT(*) FILTER (WHERE due_date < ${TODAY}) AS atrasadas,
           COUNT(*) FILTER (WHERE due_date = ${TODAY}) AS hoje,
           COUNT(*) FILTER (WHERE priority = 'P0') AS p0
    FROM crm_tasks WHERE status IN ${OPEN} AND LOWER(TRIM(COALESCE(assigned_to, ''))) = $1`, [target]);
  const atrasadas = Number(rows[0]?.atrasadas || 0);
  const hoje = Number(rows[0]?.hoje || 0);
  const p0 = Number(rows[0]?.p0 || 0);
  if (atrasadas + hoje === 0) throw Object.assign(new Error('Essa pessoa não tem tarefa atrasada nem para hoje.'), { status: 400 });

  const parts = [];
  if (atrasadas) parts.push(`${atrasadas} atrasada${atrasadas > 1 ? 's' : ''}`);
  if (hoje) parts.push(`${hoje} para hoje`);
  const title = `${actorName} pediu atenção às suas tarefas: ${parts.join(' e ')}`;
  const msg = [p0 ? `${p0} delas é P0 (urgente).` : '', String(note || '').trim()].filter(Boolean).join(' ');
  const hourKey = new Date().toISOString().slice(0, 13);
  const id = await require('./crmNotificationService').notify({
    user_email: target, kind: 'cobranca', title, message: msg || null, route: '/tarefas', dedup_key: `cobranca:${target}:${hourKey}`,
  });
  return { sent: Boolean(id), alreadySentThisHour: !id, atrasadas, hoje, p0 };
}

module.exports = { getTeamTaskOverview, nudgePerson };
