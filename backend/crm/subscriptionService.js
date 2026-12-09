const { cleanValue } = require('./sqlParams');
const crypto = require('crypto');
const { crmPool } = require('./db');
const { getSubscriptionPermissions } = require('./crmAuthMiddleware');

function genId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function genContractCode() {
  const yr = new Date().getFullYear();
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `ASS-${yr}-${rand}`;
}

/**
 * Calcula a próxima data de vencimento considerando o dia de vencimento e periodicidade.
 */
function computeNextBillingDate(startDateStr, dueDay = 5, billingCycle = 'mensal') {
  const base = startDateStr ? new Date(`${String(startDateStr).slice(0, 10)}T12:00:00Z`) : new Date();
  const monthsAdd = billingCycle === 'anual' ? 12 : billingCycle === 'trimestral' ? 3 : billingCycle === 'bimestral' ? 2 : 1;
  const target = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + monthsAdd, 1, 12, 0, 0));
  const lastDayOfMonth = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const clampedDay = Math.max(1, Math.min(Number(dueDay) || 5, lastDayOfMonth));
  target.setUTCDate(clampedDay);
  return target.toISOString().slice(0, 10);
}

/**
 * Feriados fixos nacionais + Distrito Federal (MM-DD).
 */
const BR_DF_HOLIDAYS = new Set([
  '01-01', // Confraternização Universal
  '04-21', // Tiradentes / Aniversário de Brasília
  '05-01', // Dia do Trabalho
  '09-07', // Independência do Brasil
  '10-12', // Nossa Senhora Aparecida
  '11-02', // Finados
  '11-15', // Proclamação da República
  '11-20', // Consciência Negra
  '11-30', // Dia do Evangélico (DF)
  '12-25', // Natal
]);

function formatUtcYmd(dateObj) {
  return dateObj.toISOString().slice(0, 10);
}

function isHolidayUtc(dateObj) {
  return BR_DF_HOLIDAYS.has(formatUtcYmd(dateObj).slice(5));
}

function isBusinessDayUtc(dateObj) {
  const dow = dateObj.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !isHolidayUtc(dateObj);
}

/**
 * Ajusta uma data (UTC noon) para dia útil:
 * - Sábado -> Sexta (-1 dia)
 * - Domingo -> Segunda (+1 dia)
 * - Feriado nacional/DF -> dia útil mais próximo (+1, -1, +2, -2, ...)
 */
function adjustToBusinessDay(dateInput) {
  const base = typeof dateInput === 'string'
    ? new Date(`${String(dateInput).slice(0, 10)}T12:00:00Z`)
    : new Date(Date.UTC(dateInput.getUTCFullYear(), dateInput.getUTCMonth(), dateInput.getUTCDate(), 12, 0, 0));

  const dow = base.getUTCDay();
  let candidate = new Date(base.getTime());
  if (dow === 6) {
    // Sábado -> Sexta
    candidate.setUTCDate(candidate.getUTCDate() - 1);
  } else if (dow === 0) {
    // Domingo -> Segunda
    candidate.setUTCDate(candidate.getUTCDate() + 1);
  }

  if (isBusinessDayUtc(candidate)) return candidate;

  // Feriado (ou caiu em feriado após ajuste de fim de semana): busca o dia útil mais próximo
  for (let offset = 1; offset <= 7; offset++) {
    const plus = new Date(candidate.getTime() + offset * 86400000);
    if (isBusinessDayUtc(plus)) return plus;
    const minus = new Date(candidate.getTime() - offset * 86400000);
    if (isBusinessDayUtc(minus)) return minus;
  }
  return candidate;
}

function addMonthsPreserveDay(dateObj, monthsToAdd) {
  const target = new Date(Date.UTC(dateObj.getUTCFullYear(), dateObj.getUTCMonth() + monthsToAdd, 1, 12, 0, 0));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(dateObj.getUTCDate(), lastDay));
  return target;
}

/**
 * Gera 6 datas bimestrais (1 ano) a partir da data inicial (ou hoje + 2 meses se não informada),
 * ajustando sábados para sexta, domingos para segunda e feriados para o dia útil mais próximo.
 */
function generateBimonthlyVisitDates(firstDateStr = null, count = 6) {
  const anchor = firstDateStr
    ? new Date(`${String(firstDateStr).slice(0, 10)}T12:00:00Z`)
    : addMonthsPreserveDay(new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate(), 12, 0, 0)), 2);

  const dates = [];
  for (let i = 0; i < count; i++) {
    const raw = i === 0 ? anchor : addMonthsPreserveDay(anchor, i * 2);
    const adjusted = adjustToBusinessDay(raw);
    dates.push(formatUtcYmd(adjusted));
  }
  return dates;
}

/**
 * Calcula a próxima manutenção prevista com base na data executada e frequência em dias.
 */
function computeNextMaintenanceDate(performedAt, frequencyDays = 30) {
  const base = performedAt ? new Date(performedAt) : new Date();
  const days = Math.max(1, Number(frequencyDays) || 30);
  const next = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
  return next.toISOString().slice(0, 10);
}

/**
 * Classifica o estado de alerta de uma visita técnica agendada com intervalos configuráveis.
 */
function computeAlertLevel(scheduledStart, status, now = new Date(), thresholds = {}) {
  if (!scheduledStart || status === 'concluida' || status === 'cancelada') return null;
  const startMs = new Date(scheduledStart).getTime();
  if (Number.isNaN(startMs)) return null;

  const diffMin = (startMs - now.getTime()) / (60 * 1000);
  const imminentMin = Number(thresholds.imminentMinutes ?? 120);
  const oneDayMin = Number(thresholds.oneDayMinutes ?? 24 * 60);
  const threeDaysMin = Number(thresholds.threeDaysMinutes ?? 3 * 24 * 60);

  if (diffMin < 0) return 'overdue';
  if (diffMin <= imminentMin) return 'imminent';

  const nowDateBR = now.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const startDateBR = new Date(startMs).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  if (startDateBR === nowDateBR) return 'today';
  if (diffMin <= oneDayMin + 12 * 60) return 'one_day';
  if (diffMin <= threeDaysMin) return 'three_days';
  return null;
}

/**
 * Soma receita mensal recorrente considerando apenas contratos ativos / em renovação não excluídos.
 */
function computeMonthlyRecurringRevenue(subscriptions = []) {
  return subscriptions.reduce((sum, s) => {
    if (s.deleted_at) return sum;
    if (s.status !== 'active' && s.status !== 'in_renewal') return sum;
    const val = Number(s.monthly_value) || 0;
    if (s.billing_cycle === 'anual') return sum + val / 12;
    if (s.billing_cycle === 'trimestral') return sum + val / 3;
    if (s.billing_cycle === 'bimestral') return sum + val / 2;
    return sum + val;
  }, 0);
}

/**
 * Verifica sobreposição de horários entre [startA, endA] e compromissos existentes.
 */
function validateVisitOverlap(startIso, endIso, existingAppointments = [], excludeAppointmentId = null) {
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) {
    throw new Error('Horário final deve ser posterior ao horário inicial.');
  }
  return existingAppointments.filter((apt) => {
    if (excludeAppointmentId && apt.id === excludeAppointmentId) return false;
    if (apt.status === 'cancelado' || apt.status === 'cancelada') return false;
    const as = new Date(apt.start_time).getTime();
    const ae = new Date(apt.end_time).getTime();
    return s < ae && e > as;
  });
}

async function logAudit(clientOrPool, subscriptionId, action, actor = {}, details = {}) {
  try {
    await clientOrPool.query(
      `INSERT INTO subscription_audit_logs (id, subscription_id, action, actor_id, actor_name, details)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [genId('aud'), subscriptionId, action, actor.id || null, actor.name || 'Sistema', JSON.stringify(details)]
    );
  } catch (_) {}
}

// ==========================================
// PLANOS DE ASSINATURA
// ==========================================

async function listPlans({ includeInactive = false } = {}) {
  const { rows } = await crmPool.query(
    `SELECT * FROM subscription_plans ${includeInactive ? '' : 'WHERE is_active = true'} ORDER BY suggested_price ASC, name ASC`
  );
  return rows;
}

async function createPlan(data = {}) {
  if (!data.name?.trim()) throw new Error('Nome do plano é obrigatório.');
  const id = genId('plan');
  const { rows } = await crmPool.query(
    `INSERT INTO subscription_plans
       (id, name, description, suggested_price, billing_cycle, visit_frequency_days, max_equipments, included_services, excluded_services, special_conditions, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11)
     RETURNING *`,
    [
      id,
      data.name.trim(),
      data.description || '',
      Number(data.suggested_price) || 0,
      data.billing_cycle || 'mensal',
      Math.max(1, Number(data.visit_frequency_days) || 30),
      data.max_equipments ? Number(data.max_equipments) : null,
      JSON.stringify(Array.isArray(data.included_services) ? data.included_services : []),
      JSON.stringify(Array.isArray(data.excluded_services) ? data.excluded_services : []),
      data.special_conditions || '',
      data.is_active !== false,
    ]
  );
  return rows[0];
}

async function updatePlan(id, data = {}) {
  const fields = [];
  const params = [];
  const map = {
    name: (v) => String(v).trim(),
    description: (v) => v,
    suggested_price: (v) => Number(v) || 0,
    billing_cycle: (v) => v,
    visit_frequency_days: (v) => Math.max(1, Number(v) || 30),
    max_equipments: (v) => (v ? Number(v) : null),
    special_conditions: (v) => v,
    is_active: (v) => Boolean(v),
  };
  for (const [k, fn] of Object.entries(map)) {
    if (data[k] !== undefined) {
      params.push(fn(data[k]));
      fields.push(`${k} = $${params.length}`);
    }
  }
  if (data.included_services !== undefined) {
    params.push(JSON.stringify(Array.isArray(data.included_services) ? data.included_services : []));
    fields.push(`included_services = $${params.length}::jsonb`);
  }
  if (data.excluded_services !== undefined) {
    params.push(JSON.stringify(Array.isArray(data.excluded_services) ? data.excluded_services : []));
    fields.push(`excluded_services = $${params.length}::jsonb`);
  }
  if (!fields.length) throw new Error('Nenhum campo para atualizar.');
  params.push(id);
  const { rows } = await crmPool.query(
    `UPDATE subscription_plans SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
    params
  );
  if (!rows[0]) throw new Error('Plano não encontrado.');
  return rows[0];
}

// ==========================================
// LISTAGEM E INDICADORES DE ASSINATURAS
// ==========================================

async function listSubscriptions({ search = '', status = 'all', planId = 'all', period = 'all', actorRole = 'admin', actorPermissions = null } = {}) {
  const perms = actorPermissions || getSubscriptionPermissions(actorRole);
  const { rows } = await crmPool.query(`
    SELECT s.*,
           c.name AS customer_name,
           c.fantasy_name AS customer_fantasy,
           c.cnpj AS customer_cnpj,
           c.cpf AS customer_cpf,
           c.city AS customer_city,
           c.state AS customer_state,
           c.phone AS customer_phone,
           p.name AS plan_name,
           COALESCE(eq.equipments_summary, '[]'::jsonb) AS equipments_list,
           COALESCE(eq.eq_count, 0) AS equipment_count,
           nv.id AS next_visit_id,
           nv.scheduled_start AS next_visit_date,
           nv.status AS next_visit_status,
           nv.technician_name AS next_visit_technician,
           nv.appointment_id AS next_visit_appointment_id
    FROM subscriptions s
    JOIN crm_customers c ON s.customer_id = c.id
    LEFT JOIN subscription_plans p ON s.plan_id = p.id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('id', se.id, 'model', se.model, 'serial_number', se.serial_number, 'equipment_type', se.equipment_type, 'operational_status', se.operational_status)) AS equipments_summary,
             COUNT(*) AS eq_count
      FROM subscription_equipment se
      WHERE se.subscription_id = s.id AND se.is_active = true
    ) eq ON true
    LEFT JOIN LATERAL (
      SELECT mv.id, mv.scheduled_start, mv.status, mv.technician_name, mv.appointment_id
      FROM maintenance_visits mv
      WHERE mv.subscription_id = s.id AND mv.status IN ('agendada', 'em_andamento', 'atrasada')
      ORDER BY mv.scheduled_start ASC
      LIMIT 1
    ) nv ON true
    WHERE s.deleted_at IS NULL
    ORDER BY s.created_at DESC
  `);

  const now = new Date();
  const enriched = rows.map((r) => {
    const alertLevel = computeAlertLevel(r.next_visit_date, r.next_visit_status, now);
    return { ...r, next_visit_alert: alertLevel };
  });

  // KPIs calculados sobre todas as assinaturas válidas do banco
  const totalCount = enriched.length;
  const activeCount = enriched.filter((r) => r.status === 'active').length;
  const inRenewalCount = enriched.filter((r) => {
    if (r.status === 'in_renewal') return true;
    if (r.status === 'active' && r.end_date) {
      const daysToEnd = (new Date(r.end_date).getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
      return daysToEnd >= 0 && daysToEnd <= 30;
    }
    return false;
  }).length;
  const mrr = computeMonthlyRecurringRevenue(enriched);

  const filtered = enriched.filter((r) => {
    if (status && status !== 'all') {
      if (status === 'near_due') {
        if (!r.next_billing_date) return false;
        const days = (new Date(r.next_billing_date).getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
        if (days < 0 || days > 7) return false;
      } else if (status === 'inactive') {
        if (r.status !== 'suspended' && r.status !== 'draft' && r.status !== 'inactive') return false;
      } else if (r.status !== status) {
        return false;
      }
    }
    if (planId && planId !== 'all' && r.plan_id !== planId) return false;
    if (period && period !== 'all') {
      const days = Number(period);
      if (days > 0 && r.next_billing_date) {
        const diff = (new Date(r.next_billing_date).getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
        if (diff < 0 || diff > days) return false;
      }
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      const eqText = (r.equipments_list || []).map((e) => `${e.model || ''} ${e.serial_number || ''}`).join(' ').toLowerCase();
      const haystack = `${r.contract_code || ''} ${r.customer_name || ''} ${r.customer_fantasy || ''} ${r.customer_cnpj || ''} ${r.customer_cpf || ''} ${r.plan_name || ''} ${eqText}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const sanitizedItems = filtered.map((r) => ({
    ...r,
    monthly_value: perms.canAccessFinancial ? r.monthly_value : null,
    payment_method: perms.canAccessFinancial ? r.payment_method : null,
    due_day: perms.canAccessFinancial ? r.due_day : null,
    next_billing_date: perms.canAccessFinancial ? r.next_billing_date : null,
    next_visit_id: perms.canAccessTechnical ? r.next_visit_id : null,
    next_visit_date: perms.canAccessTechnical ? r.next_visit_date : null,
    next_visit_status: perms.canAccessTechnical ? r.next_visit_status : null,
    next_visit_technician: perms.canAccessTechnical ? r.next_visit_technician : null,
    next_visit_alert: perms.canAccessTechnical ? r.next_visit_alert : null,
  }));

  return {
    permissions: perms,
    items: sanitizedItems,
    stats: {
      totalCount,
      activeCount,
      activePercent: totalCount ? Math.round((activeCount / totalCount) * 100) : 0,
      inRenewalCount,
      monthlyRevenue: perms.canAccessFinancial ? Number(mrr.toFixed(2)) : null,
    },
  };
}

async function getSubscriptionDetail(id, actorRole = 'admin', actorPermissions = null) {
  const perms = actorPermissions || getSubscriptionPermissions(actorRole);
  const { rows } = await crmPool.query(
    `SELECT s.*,
            c.name AS customer_name, c.fantasy_name AS customer_fantasy, c.cnpj AS customer_cnpj,
            c.cpf AS customer_cpf, c.phone AS customer_phone, c.email AS customer_email,
            c.address AS customer_address, c.city AS customer_city, c.state AS customer_state,
            p.name AS plan_name, p.description AS plan_description, p.included_services AS plan_included_services,
            p.excluded_services AS plan_excluded_services
     FROM subscriptions s
     JOIN crm_customers c ON s.customer_id = c.id
     LEFT JOIN subscription_plans p ON s.plan_id = p.id
     WHERE s.id = $1 AND s.deleted_at IS NULL`,
    [id]
  );
  if (!rows[0]) throw new Error('Assinatura não encontrada.');
  const sub = rows[0];

  const [equipRes, billingRes, visitsRes, recordsRes, notesRes, docsRes, auditRes] = await Promise.all([
    crmPool.query(
      `SELECT se.*, ce.name AS catalog_name, ce.sku AS catalog_sku, ce.image_url AS catalog_image
       FROM subscription_equipment se
       LEFT JOIN crm_equipments ce ON se.equipment_id = ce.id
       WHERE se.subscription_id = $1 AND se.is_active = true
       ORDER BY se.created_at ASC`,
      [id]
    ),
    crmPool.query(`SELECT * FROM subscription_billing WHERE subscription_id = $1 ORDER BY due_date DESC`, [id]),
    crmPool.query(
      `SELECT mv.*, a.google_event_id, a.location AS appointment_location, a.title AS appointment_title
       FROM maintenance_visits mv
       LEFT JOIN crm_appointments a ON mv.appointment_id = a.id
       WHERE mv.subscription_id = $1
       ORDER BY mv.scheduled_start DESC`,
      [id]
    ),
    crmPool.query(
      `SELECT mr.*, se.model AS equipment_model, se.serial_number AS equipment_serial
       FROM maintenance_records mr
       LEFT JOIN subscription_equipment se ON mr.subscription_equipment_id = se.id
       WHERE mr.subscription_id = $1
       ORDER BY mr.performed_at DESC`,
      [id]
    ),
    crmPool.query(`SELECT * FROM subscription_notes WHERE subscription_id = $1 ORDER BY created_at DESC`, [id]),
    crmPool.query(`SELECT * FROM subscription_documents WHERE subscription_id = $1 ORDER BY created_at DESC`, [id]),
    crmPool.query(`SELECT * FROM subscription_audit_logs WHERE subscription_id = $1 ORDER BY created_at DESC LIMIT 40`, [id]),
  ]);

  const paidItems = billingRes.rows.filter((b) => b.status === 'pago');
  const openItems = billingRes.rows.filter((b) => b.status === 'pendente' || b.status === 'atrasado');
  const overdueItems = billingRes.rows.filter((b) => b.status === 'atrasado' || (b.status === 'pendente' && new Date(b.due_date) < new Date()));
  const totalPaid = paidItems.reduce((s, b) => s + Number(b.amount || 0), 0);
  const totalOpen = openItems.reduce((s, b) => s + Number(b.amount || 0), 0);

  const filteredDocs = (docsRes.rows || []).filter((d) => {
    if (!perms.canAccessFinancial && ['nf', 'comprovante', 'proposta'].includes(d.doc_type)) return false;
    if (!perms.canAccessTechnical && ['relatorio', 'laudo'].includes(d.doc_type)) return false;
    return true;
  });

  return {
    ...sub,
    permissions: perms,
    monthly_value: perms.canAccessFinancial ? sub.monthly_value : null,
    due_day: perms.canAccessFinancial ? sub.due_day : null,
    payment_method: perms.canAccessFinancial ? sub.payment_method : null,
    payment_status: perms.canAccessFinancial ? sub.payment_status : null,
    next_billing_date: perms.canAccessFinancial ? sub.next_billing_date : null,
    equipments: equipRes.rows,
    billing: perms.canAccessFinancial ? billingRes.rows : [],
    visits: perms.canAccessTechnical
      ? visitsRes.rows.map((v) => ({
          ...v,
          alert_level: computeAlertLevel(v.scheduled_start, v.status),
        }))
      : [],
    maintenance_records: perms.canAccessTechnical ? recordsRes.rows : [],
    notes: notesRes.rows,
    documents: filteredDocs,
    audit_logs: auditRes.rows,
    financial_summary: perms.canAccessFinancial
      ? {
          total_paid: Number(totalPaid.toFixed(2)),
          monthly_average: paidItems.length ? Number((totalPaid / paidItems.length).toFixed(2)) : Number(sub.monthly_value || 0),
          total_open: Number(totalOpen.toFixed(2)),
          overdue_count: overdueItems.length,
        }
      : null,
  };
}

async function createSubscription(data = {}, actor = {}) {
  if (!data.customer_id) throw new Error('Selecione um cliente cadastrado.');
  const client = await crmPool.connect();
  try {
    await client.query('BEGIN');

    const custCheck = await client.query('SELECT id, name, address, city, state FROM crm_customers WHERE id = $1', [data.customer_id]);
    if (!custCheck.rows[0]) throw new Error('Cliente não encontrado na base do CRM.');
    const customer = custCheck.rows[0];

    const subId = genId('sub');
    const contractCode = data.contract_code || genContractCode();
    const startDate = data.start_date || new Date().toISOString().slice(0, 10);
    const dueDay = Math.max(1, Math.min(31, Number(data.due_day) || 5));
    const billingCycle = data.billing_cycle || 'mensal';
    const nextBillingDate = data.next_billing_date || computeNextBillingDate(startDate, dueDay, billingCycle);
    const status = data.status === 'draft' ? 'draft' : 'active';

    const { rows } = await client.query(
      `INSERT INTO subscriptions
         (id, contract_code, customer_id, plan_id, status, monthly_value, billing_cycle, visit_frequency_days, due_day, payment_method, payment_status, auto_renew, start_date, end_date, next_billing_date, special_conditions, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'em_dia',$11,$12,$13,$14,$15,$16,$17)
       RETURNING *`,
      [
        subId,
        contractCode,
        data.customer_id,
        data.plan_id || null,
        status,
        Number(data.monthly_value) || 0,
        billingCycle,
        Math.max(1, Number(data.visit_frequency_days) || 30),
        dueDay,
        data.payment_method || 'boleto',
        data.auto_renew !== false,
        startDate,
        data.end_date || null,
        nextBillingDate,
        data.special_conditions || '',
        data.notes || '',
        actor.name || 'Sistema',
      ]
    );
    const createdSub = rows[0];

    // Vincular equipamentos (reaproveitando crm_equipments quando equipment_id informado)
    const addedEquipments = [];
    if (Array.isArray(data.equipments)) {
      for (const eq of data.equipments) {
        if (!eq?.model?.trim()) continue;
        if (eq.equipment_type) ensureEquipmentType(eq.equipment_type).catch(() => {});
        const seId = genId('subeq');
        const nextMaint = eq.next_maintenance_date || computeNextMaintenanceDate(startDate, createdSub.visit_frequency_days);
        let validEqId = null;
        if (eq.equipment_id) {
          const chk = await client.query('SELECT id FROM crm_equipments WHERE id = $1', [eq.equipment_id]).catch(() => ({ rows: [] }));
          if (chk.rows?.[0]?.id) validEqId = chk.rows[0].id;
        }
        const { rows: eqRows } = await client.query(
          `INSERT INTO subscription_equipment
             (id, subscription_id, equipment_id, customer_id, equipment_type, model, serial_number, location_label, installation_date, warranty_until, conservation_state, operational_status, next_maintenance_date, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           RETURNING *`,
          [
            seId,
            subId,
            validEqId,
            data.customer_id,
            eq.equipment_type || 'Elevador automotivo',
            eq.model.trim(),
            eq.serial_number || null,
            eq.location_label || `${customer.city || 'Brasília'} - ${customer.state || 'DF'}`,
            eq.installation_date || null,
            eq.warranty_until || null,
            eq.conservation_state || 'Bom',
            eq.operational_status || 'Operacional',
            nextMaint,
            eq.notes || '',
          ]
        );
        addedEquipments.push(eqRows[0]);
        if (eq.notes && eq.notes.trim()) {
          await client.query(
            `INSERT INTO subscription_notes (id, subscription_id, subscription_equipment_id, title, content, author_name, author_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [genId('snote'), subId, eqRows[0].id, 'Observação inicial', eq.notes.trim(), actor.name || 'Equipe Athena', actor.id || null]
          );
        }
      }
    }

    // Cobrança inicial como PENDENTE (nunca marcada como paga automaticamente)
    if (status === 'active' && Number(createdSub.monthly_value) > 0 && data.generate_initial_billing !== false) {
      await client.query(
        `INSERT INTO subscription_billing (id, subscription_id, competence, amount, due_date, payment_method, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,'pendente',$7)`,
        [
          genId('bill'),
          subId,
          String(nextBillingDate).slice(0, 7),
          Number(createdSub.monthly_value),
          nextBillingDate,
          createdSub.payment_method,
          actor.name || 'Sistema',
        ]
      );
    }

    await logAudit(client, subId, 'assinatura_criada', actor, { contract_code: contractCode, status });
    await client.query('COMMIT');

    // Agenda automaticamente 6 visitas bimestrais (1 ano completo) em dias úteis:
    // - Se o técnico definiu uma data inicial, começa nela e agenda de 2 em 2 meses (6 visitas).
    // - Se não definiu data, começa automaticamente em hoje + 2 meses e agenda de 2 em 2 meses (6 visitas).
    // - Sábado -> Sexta; Domingo -> Segunda; Feriado -> dia útil mais próximo.
    const createdVisits = [];
    if (data.auto_schedule_visits !== false) {
      const explicitStart = data.initial_visit?.scheduled_start || data.next_visit_date || null;
      const bimonthlyDates = generateBimonthlyVisitDates(explicitStart, 6);
      const eqIds = addedEquipments.map((e) => e.id);
      const techId = data.initial_visit?.technician_id || data.technician_id || null;
      const techName = data.initial_visit?.technician_name || data.technician_name || null;
      const techEmail = data.initial_visit?.technician_email || data.technician_email || null;

      for (let idx = 0; idx < bimonthlyDates.length; idx++) {
        const ymd = bimonthlyDates[idx];
        const useExplicitTime = idx === 0 && data.initial_visit?.scheduled_start && data.initial_visit?.scheduled_end;
        const startIso = useExplicitTime ? data.initial_visit.scheduled_start : `${ymd}T09:00:00-03:00`;
        const endIso = useExplicitTime ? data.initial_visit.scheduled_end : `${ymd}T11:00:00-03:00`;
        try {
          const vis = await scheduleVisit(
            subId,
            {
              ...(idx === 0 ? (data.initial_visit || {}) : {}),
              scheduled_start: startIso,
              scheduled_end: endIso,
              technician_id: techId,
              technician_name: techName,
              technician_email: techEmail,
              maintenance_type: data.initial_visit?.maintenance_type || 'preventiva',
              notes: idx === 0
                ? (data.initial_visit?.notes || `Visita preventiva bimestral 1/6 (contrato ${contractCode})`)
                : `Visita preventiva bimestral ${idx + 1}/6 (agendamento automático anual — contrato ${contractCode})`,
              equipment_ids: eqIds,
              force_conflict: true,
            },
            actor
          );
          if (vis?.visit) createdVisits.push(vis.visit);
        } catch (vErr) {
          console.warn(`[Subscriptions] Falha ao agendar visita bimestral ${idx + 1}/6:`, vErr.message);
        }
      }
    }

    return {
      ...(await getSubscriptionDetail(subId)),
      initial_visit_created: createdVisits[0] || null,
      scheduled_visits_count: createdVisits.length,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function updateSubscription(id, data = {}, actor = {}) {
  const fields = [];
  const params = [];
  const allowed = ['plan_id', 'status', 'monthly_value', 'billing_cycle', 'visit_frequency_days', 'due_day', 'payment_method', 'payment_status', 'auto_renew', 'start_date', 'end_date', 'next_billing_date', 'special_conditions', 'notes'];
  for (const key of allowed) {
    if (data[key] !== undefined) {
      params.push(await cleanValue(crmPool, 'subscriptions', key, data[key]));
      fields.push(`${key} = $${params.length}`);
    }
  }
  if (!fields.length) throw new Error('Nenhum campo informado para atualização.');
  params.push(id);
  const { rows } = await crmPool.query(
    `UPDATE subscriptions SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length} AND deleted_at IS NULL RETURNING *`,
    params
  );
  if (!rows[0]) throw new Error('Assinatura não encontrada.');
  await logAudit(crmPool, id, 'assinatura_atualizada', actor, data);
  return getSubscriptionDetail(id);
}

async function transitionSubscriptionStatus(id, nextStatus, actor = {}, extra = {}) {
  if (nextStatus === 'renew') {
    const cur = (await crmPool.query('SELECT * FROM subscriptions WHERE id = $1 AND deleted_at IS NULL', [id])).rows[0];
    if (!cur) throw new Error('Assinatura não encontrada.');
    const baseEnd = cur.end_date ? new Date(`${String(cur.end_date).slice(0, 10)}T12:00:00Z`) : new Date();
    const nextEnd = new Date(Date.UTC(baseEnd.getUTCFullYear() + 1, baseEnd.getUTCMonth(), baseEnd.getUTCDate()));
    await crmPool.query(
      `UPDATE subscriptions SET status = 'active', end_date = $2, updated_at = NOW() WHERE id = $1`,
      [id, extra.end_date || nextEnd.toISOString().slice(0, 10)]
    );
    await logAudit(crmPool, id, 'assinatura_renovada', actor, { end_date: nextEnd.toISOString().slice(0, 10) });
    return getSubscriptionDetail(id);
  }
  await crmPool.query(`UPDATE subscriptions SET status = $2, updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL`, [id, nextStatus]);
  await logAudit(crmPool, id, `status_${nextStatus}`, actor, extra);
  return getSubscriptionDetail(id);
}

async function softDeleteSubscription(id, actor = {}) {
  await crmPool.query(`UPDATE subscriptions SET deleted_at = NOW(), status = 'cancelled', updated_at = NOW() WHERE id = $1`, [id]);
  await logAudit(crmPool, id, 'assinatura_excluida', actor, {});
  return { success: true };
}

// ==========================================
// EQUIPAMENTOS DA ASSINATURA
// ==========================================

async function addSubscriptionEquipment(subscriptionId, data = {}, actor = {}) {
  if (!data.model?.trim()) throw new Error('Modelo do equipamento é obrigatório.');
  const sub = (await crmPool.query('SELECT customer_id, visit_frequency_days FROM subscriptions WHERE id = $1', [subscriptionId])).rows[0];
  if (!sub) throw new Error('Assinatura não encontrada.');

  let validEqId = null;
  if (data.equipment_id) {
    const chk = await crmPool.query('SELECT id FROM crm_equipments WHERE id = $1', [data.equipment_id]).catch(() => ({ rows: [] }));
    if (chk.rows?.[0]?.id) validEqId = chk.rows[0].id;
  }
  const { rows } = await crmPool.query(
    `INSERT INTO subscription_equipment
       (id, subscription_id, equipment_id, customer_id, equipment_type, model, serial_number, location_label, installation_date, warranty_until, conservation_state, operational_status, next_maintenance_date, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     RETURNING *`,
    [
      genId('subeq'),
      subscriptionId,
      validEqId,
      sub.customer_id,
      data.equipment_type || 'Elevador automotivo',
      data.model.trim(),
      data.serial_number || null,
      data.location_label || '',
      data.installation_date || null,
      data.warranty_until || null,
      data.conservation_state || 'Bom',
      data.operational_status || 'Operacional',
      data.next_maintenance_date || computeNextMaintenanceDate(new Date(), sub.visit_frequency_days),
      data.notes || '',
    ]
  );
  await logAudit(crmPool, subscriptionId, 'equipamento_vinculado', actor, { model: data.model, serial_number: data.serial_number });
  if (data.equipment_type) ensureEquipmentType(data.equipment_type).catch(() => {});
  if (data.notes && data.notes.trim() && rows[0]?.id) {
    await crmPool.query(
      `INSERT INTO subscription_notes (id, subscription_id, subscription_equipment_id, title, content, author_name, author_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [genId('snote'), subscriptionId, rows[0].id, 'Observação inicial', data.notes.trim(), actor.name || 'Equipe Athena', actor.id || null]
    ).catch(() => {});
  }
  return rows[0];
}

async function updateSubscriptionEquipment(eqId, data = {}, actor = {}) {
  const allowed = ['equipment_type', 'model', 'serial_number', 'location_label', 'installation_date', 'warranty_until', 'conservation_state', 'operational_status', 'next_maintenance_date', 'notes'];
  const fields = [];
  const params = [];
  for (const k of allowed) {
    if (data[k] !== undefined) {
      params.push(await cleanValue(crmPool, 'subscription_equipment', k, data[k]));
      fields.push(`${k} = $${params.length}`);
    }
  }
  if (!fields.length) throw new Error('Nenhum campo para atualizar.');
  params.push(eqId);
  const { rows } = await crmPool.query(
    `UPDATE subscription_equipment SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
    params
  );
  if (!rows[0]) throw new Error('Equipamento da assinatura não encontrado.');
  await logAudit(crmPool, rows[0].subscription_id, 'equipamento_atualizado', actor, { eqId });
  if (data.equipment_type) ensureEquipmentType(data.equipment_type).catch(() => {});
  return rows[0];
}

async function removeSubscriptionEquipment(eqId, actor = {}) {
  const { rows } = await crmPool.query(
    `UPDATE subscription_equipment SET is_active = false, updated_at = NOW() WHERE id = $1 RETURNING subscription_id, model`,
    [eqId]
  );
  if (rows[0]) {
    await logAudit(crmPool, rows[0].subscription_id, 'equipamento_desvinculado', actor, { eqId, model: rows[0].model });
  }
  return { success: true };
}

// ==========================================
// VISITAS TÉCNICAS + AGENDA COMERCIAL CENTRAL
// ==========================================

async function checkVisitConflicts({ technician_id, scheduled_start, scheduled_end, excludeAppointmentId = null }) {
  const { rows } = await crmPool.query(
    `SELECT id, title, start_time, end_time, technician_id, technician_name, status, type
     FROM crm_appointments
     WHERE status NOT IN ('cancelado', 'cancelada')
       AND start_time < $2::timestamptz
       AND end_time > $1::timestamptz`,
    [scheduled_start, scheduled_end]
  );
  const filtered = technician_id
    ? rows.filter((r) => !r.technician_id || r.technician_id === technician_id)
    : rows;
  return validateVisitOverlap(scheduled_start, scheduled_end, filtered, excludeAppointmentId);
}

async function scheduleVisit(subscriptionId, data = {}, actor = {}) {
  const sub = (
    await crmPool.query(
      `SELECT s.*, c.name AS customer_name, c.address AS customer_address, c.city AS customer_city, c.state AS customer_state, p.name AS plan_name
       FROM subscriptions s
       JOIN crm_customers c ON s.customer_id = c.id
       LEFT JOIN subscription_plans p ON s.plan_id = p.id
       WHERE s.id = $1 AND s.deleted_at IS NULL`,
      [subscriptionId]
    )
  ).rows[0];
  if (!sub) throw new Error('Assinatura não encontrada.');

  const startIso = data.scheduled_start;
  const endIso = data.scheduled_end || new Date(new Date(startIso).getTime() + 90 * 60 * 1000).toISOString();
  const conflicts = await checkVisitConflicts({
    technician_id: data.technician_id,
    scheduled_start: startIso,
    scheduled_end: endIso,
  });

  if (conflicts.length > 0 && !data.force_conflict) {
    return { conflictDetected: true, conflicts };
  }

  let equipmentSummary = data.equipment_summary || '';
  if (!equipmentSummary && Array.isArray(data.equipment_ids) && data.equipment_ids.length) {
    const eqRes = await crmPool.query(
      `SELECT model, serial_number FROM subscription_equipment WHERE id = ANY($1::text[])`,
      [data.equipment_ids]
    );
    equipmentSummary = eqRes.rows.map((e) => (e.serial_number ? `${e.model} (${e.serial_number})` : e.model)).join(', ');
  }

  const maintType = data.maintenance_type || 'preventiva';
  const typeLabel = maintType === 'corretiva' ? 'Manutenção corretiva' : maintType === 'instalacao' ? 'Instalação' : maintType === 'vistoria' ? 'Vistoria' : 'Manutenção preventiva';
  const title = `Visita Técnica — ${sub.customer_name}`;
  const description = [
    'VISITA TÉCNICA — MANUTENÇÃO DE EQUIPAMENTO',
    `Cliente: ${sub.customer_name}`,
    `Contrato: ${sub.plan_name || 'Personalizado'} (${sub.contract_code || sub.id})`,
    `Tipo: ${typeLabel}`,
    `Responsável: ${data.technician_name || 'A definir'}`,
    equipmentSummary ? `Equipamentos vinculados: ${equipmentSummary}` : null,
    data.notes ? `Observações: ${data.notes}` : null,
  ].filter(Boolean).join('\n');

  const location = data.location || sub.customer_address || `${sub.customer_city || 'Brasília'} - ${sub.customer_state || 'DF'}`;

  const client = await crmPool.connect();
  try {
    await client.query('BEGIN');
    const aptId = genId('apt');
    const visitId = genId('vis');

    const { rows: aptRows } = await client.query(
      `INSERT INTO crm_appointments
         (id, customer_id, title, description, start_time, end_time, type, status, location, source, subscription_id, technician_id, technician_name, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,'visita_tecnica','agendado',$7,'subscription',$8,$9,$10,$11)
       RETURNING *`,
      [
        aptId,
        sub.customer_id,
        title,
        description,
        startIso,
        endIso,
        location,
        subscriptionId,
        data.technician_id || null,
        data.technician_name || null,
        actor.name || 'Sistema',
      ]
    );

    const { rows: visitRows } = await client.query(
      `INSERT INTO maintenance_visits
         (id, subscription_id, appointment_id, customer_id, technician_id, technician_name, maintenance_type, scheduled_start, scheduled_end, equipment_ids, equipment_summary, status, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,'agendada',$12,$13)
       RETURNING *`,
      [
        visitId,
        subscriptionId,
        aptId,
        sub.customer_id,
        data.technician_id || null,
        data.technician_name || null,
        maintType,
        startIso,
        endIso,
        JSON.stringify(Array.isArray(data.equipment_ids) ? data.equipment_ids : []),
        equipmentSummary,
        data.notes || '',
        actor.name || 'Sistema',
      ]
    );

    // Cria automaticamente a tarefa na fila de Assistência & Visitas (se sem técnico, fica no pool livre para qualquer técnico pegar)
    let techEmail = data.technician_email ? String(data.technician_email).trim().toLowerCase() : null;
    if (!techEmail && data.technician_id) {
      const uRes = await client.query('SELECT email FROM users WHERE id = $1 LIMIT 1', [data.technician_id]).catch(() => ({ rows: [] }));
      if (uRes.rows[0]?.email) techEmail = String(uRes.rows[0].email).trim().toLowerCase();
    }
    const taskId = genId('tsk');
    const dueDate = String(startIso).slice(0, 10);
    await client.query(
      `INSERT INTO crm_tasks
         (id, customer_id, task_type, task_category, priority, status, due_date, title, description, assigned_to, assigned_name, metadata, created_at, updated_at)
       VALUES ($1,$2,'visita_tecnica','assistencia',$3,'pendente',$4,$5,$6,$7,$8,$9::jsonb,NOW(),NOW())`,
      [
        taskId,
        sub.customer_id,
        maintType === 'corretiva' ? 'P0' : 'P1',
        dueDate,
        `${title} (${typeLabel})`,
        description,
        techEmail,
        data.technician_name || (techEmail ? techEmail : null),
        JSON.stringify({
          visit_id: visitId,
          appointment_id: aptId,
          subscription_id: subscriptionId,
          maintenance_type: maintType,
        }),
      ]
    );

    await logAudit(client, subscriptionId, 'visita_agendada', actor, { visitId, appointmentId: aptId, taskId, scheduled_start: startIso });
    await client.query('COMMIT');

    return {
      conflictDetected: false,
      visit: visitRows[0],
      appointment: aptRows[0],
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function updateVisit(visitId, data = {}, actor = {}) {
  const existing = (await crmPool.query('SELECT * FROM maintenance_visits WHERE id = $1', [visitId])).rows[0];
  if (!existing) throw new Error('Visita técnica não encontrada.');

  const nextStart = data.scheduled_start || existing.scheduled_start;
  const nextEnd = data.scheduled_end || existing.scheduled_end;

  if (data.scheduled_start || data.scheduled_end || data.technician_id) {
    const conflicts = await checkVisitConflicts({
      technician_id: data.technician_id !== undefined ? data.technician_id : existing.technician_id,
      scheduled_start: nextStart,
      scheduled_end: nextEnd,
      excludeAppointmentId: existing.appointment_id,
    });
    if (conflicts.length > 0 && !data.force_conflict) {
      return { conflictDetected: true, conflicts };
    }
  }

  const client = await crmPool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE maintenance_visits
       SET scheduled_start = COALESCE($2, scheduled_start),
           scheduled_end = COALESCE($3, scheduled_end),
           technician_id = COALESCE($4, technician_id),
           technician_name = COALESCE($5, technician_name),
           maintenance_type = COALESCE($6, maintenance_type),
           status = COALESCE($7, status),
           notes = COALESCE($8, notes),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        visitId,
        data.scheduled_start || null,
        data.scheduled_end || null,
        data.technician_id || null,
        data.technician_name || null,
        data.maintenance_type || null,
        data.status || null,
        data.notes !== undefined ? data.notes : null,
      ]
    );
    const updatedVisit = rows[0];

    // Atualiza o MESMO evento na Agenda Comercial Central (sem duplicar)
    let updatedApt = null;
    if (existing.appointment_id) {
      const aptStatus = updatedVisit.status === 'cancelada' ? 'cancelado' : updatedVisit.status === 'concluida' ? 'concluido' : 'agendado';
      const aptRes = await client.query(
        `UPDATE crm_appointments
         SET start_time = $2,
             end_time = $3,
             technician_id = $4,
             technician_name = $5,
             status = $6,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          existing.appointment_id,
          updatedVisit.scheduled_start,
          updatedVisit.scheduled_end,
          updatedVisit.technician_id,
          updatedVisit.technician_name,
          aptStatus,
        ]
      );
      updatedApt = aptRes.rows[0] || null;
    }

    await logAudit(client, existing.subscription_id, 'visita_atualizada', actor, { visitId, status: updatedVisit.status });
    await client.query('COMMIT');
    return { conflictDetected: false, visit: updatedVisit, appointment: updatedApt };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Sincronização bidirecional quando um evento da AgendaView é editado ou excluído
async function syncFromAppointmentUpdate(appointmentId, apt = {}) {
  if (!crmPool || !appointmentId) return;
  try {
    const nextVisitStatus = apt.status === 'cancelado' ? 'cancelada' : apt.status === 'concluido' ? 'concluida' : undefined;
    await crmPool.query(
      `UPDATE maintenance_visits
       SET scheduled_start = COALESCE($2, scheduled_start),
           scheduled_end = COALESCE($3, scheduled_end),
           technician_id = COALESCE($4, technician_id),
           technician_name = COALESCE($5, technician_name),
           status = COALESCE($6, status),
           updated_at = NOW()
       WHERE appointment_id = $1`,
      [
        appointmentId,
        apt.start_time || null,
        apt.end_time || null,
        apt.technician_id || null,
        apt.technician_name || null,
        nextVisitStatus || null,
      ]
    );
  } catch (_) {}
}

async function syncFromAppointmentDelete(appointmentId) {
  if (!crmPool || !appointmentId) return;
  try {
    await crmPool.query(
      `UPDATE maintenance_visits SET status = 'cancelada', appointment_id = NULL, updated_at = NOW() WHERE appointment_id = $1`,
      [appointmentId]
    );
  } catch (_) {}
}

// ==========================================
// REGISTRO DE MANUTENÇÃO (HISTÓRICO)
// ==========================================

async function recordMaintenance(subscriptionId, data = {}, actor = {}) {
  if (!data.description?.trim()) throw new Error('Descrição do serviço executado é obrigatória.');
  const sub = (await crmPool.query('SELECT * FROM subscriptions WHERE id = $1', [subscriptionId])).rows[0];
  if (!sub) throw new Error('Assinatura não encontrada.');

  const performedAt = data.performed_at || new Date().toISOString();
  const nextMaintDate = computeNextMaintenanceDate(performedAt, sub.visit_frequency_days);

  const client = await crmPool.connect();
  try {
    await client.query('BEGIN');
    const recId = genId('mrec');
    const { rows } = await client.query(
      `INSERT INTO maintenance_records
         (id, subscription_id, visit_id, subscription_equipment_id, technician_id, technician_name, maintenance_type, performed_at, description, diagnosis, parts_used, services_performed, photos_before, photos_after, client_confirmation, report_url, notes, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15,$16,$17,'concluida',$18)
       RETURNING *`,
      [
        recId,
        subscriptionId,
        data.visit_id || null,
        data.subscription_equipment_id || null,
        data.technician_id || null,
        data.technician_name || actor.name || 'Técnico Athena',
        data.maintenance_type || 'preventiva',
        performedAt,
        data.description.trim(),
        data.diagnosis || '',
        data.parts_used || '',
        data.services_performed || '',
        JSON.stringify(Array.isArray(data.photos_before) ? data.photos_before : []),
        JSON.stringify(Array.isArray(data.photos_after) ? data.photos_after : []),
        data.client_confirmation || '',
        data.report_url || '',
        data.notes || '',
        actor.name || 'Sistema',
      ]
    );

    if (data.visit_id) {
      const vis = (await client.query(`UPDATE maintenance_visits SET status = 'concluida', updated_at = NOW() WHERE id = $1 RETURNING appointment_id`, [data.visit_id])).rows[0];
      if (vis?.appointment_id) {
        await client.query(`UPDATE crm_appointments SET status = 'concluido', updated_at = NOW() WHERE id = $1`, [vis.appointment_id]);
      }
    }

    if (data.subscription_equipment_id) {
      await client.query(
        `UPDATE subscription_equipment SET next_maintenance_date = $2, updated_at = NOW() WHERE id = $1`,
        [data.subscription_equipment_id, nextMaintDate]
      );
    }

    await client.query(
      `INSERT INTO crm_customer_history (id, customer_id, type, title, details, occurred_at)
       VALUES ($1,$2,'manutencao_assinatura',$3,$4::jsonb,$5)`,
      [
        genId('hist'),
        sub.customer_id,
        `Manutenção ${data.maintenance_type || 'preventiva'} concluída`,
        JSON.stringify({ subscription_id: subscriptionId, description: data.description, technician: data.technician_name || actor.name }),
        performedAt,
      ]
    );

    await logAudit(client, subscriptionId, 'manutencao_registrada', actor, {
      recId,
      visit_id: data.visit_id || null,
      needs_parts_quote: Boolean(data.needs_parts_quote),
    });
    await client.query('COMMIT');

    let quoteTriggerResult = {};
    if (data.needs_parts_quote) {
      try {
        const crmOperationsService = require('./crmOperationsService');
        const custRow = (await crmPool.query('SELECT name FROM crm_customers WHERE id = $1', [sub.customer_id])).rows[0];
        const eqRow = data.subscription_equipment_id
          ? (await crmPool.query('SELECT model, serial_number FROM subscription_equipment WHERE id = $1', [data.subscription_equipment_id])).rows[0]
          : null;
        const customerLabel = custRow?.name || sub.customer_name || 'Cliente Assinatura';
        const eqLabel = eqRow ? `${eqRow.model}${eqRow.serial_number ? ` (S/N ${eqRow.serial_number})` : ''}` : 'Equipamento da assinatura';
        const partsDetail = String(data.parts_quote_notes || data.parts_used || data.diagnosis || data.description || '').trim();
        const funnelSlug = ['comercial_dist', 'comercial_rep', 'assistencia'].includes(data.parts_quote_funnel)
          ? data.parts_quote_funnel
          : 'comercial_dist';
        const isAssistenciaFunnel = funnelSlug === 'assistencia';
        const actorLabel = actor.name || data.technician_name || 'Técnico Athena';
        const targetAssignee = isAssistenciaFunnel
          ? await crmOperationsService.resolveSectorAssignee('assistencia_montagem')
          : await crmOperationsService.resolveCommercialOwner();

        const createdTask = await crmOperationsService.createTask({
          customer_id: sub.customer_id,
          title: `Orçar peça/reparo identificado em visita — ${customerLabel}`,
          description: `[Gatilho Visita Preventiva] ${eqLabel} | Detalhe técnico: ${partsDetail}`,
          assigned_to: isAssistenciaFunnel
            ? (targetAssignee.assigned_to || 'henrique@athenaconsultoria.com.br')
            : targetAssignee.email,
          assigned_name: isAssistenciaFunnel
            ? (targetAssignee.assigned_name || 'Henrique (Assistência e Montagem)')
            : targetAssignee.name,
          priority: 'P1',
          task_category: isAssistenciaFunnel ? 'assistencia' : 'comercial',
          created_by: actorLabel,
        });

        const createdOpp = await crmOperationsService.createHandoffOpportunity({
          customer_id: sub.customer_id,
          funnel_slug: funnelSlug,
          desired_product: `Peça / Reparo: ${eqLabel} — ${partsDetail.slice(0, 110)}`,
          priority: 'P1',
          next_action: `Enviar orçamento de peça/serviço identificado na visita técnica por ${actorLabel}: ${partsDetail}`,
          created_by: actorLabel,
        });

        quoteTriggerResult = {
          parts_quote_triggered: true,
          quote_task_id: createdTask?.id || null,
          opportunity_id: createdOpp?.id || null,
        };
      } catch (quoteErr) {
        console.error('[Subscription Maintenance -> Parts Quote Trigger Error]:', quoteErr.message);
        quoteTriggerResult = { parts_quote_triggered: false, quote_error: quoteErr.message };
      }
    }

    return { ...rows[0], ...quoteTriggerResult };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ==========================================
// FINANCEIRO (COBRANÇAS & PAGAMENTOS)
// ==========================================

async function createBilling(subscriptionId, data = {}, actor = {}) {
  const { rows } = await crmPool.query(
    `INSERT INTO subscription_billing (id, subscription_id, competence, amount, due_date, payment_method, status, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     RETURNING *`,
    [
      genId('bill'),
      subscriptionId,
      data.competence || String(data.due_date || new Date().toISOString()).slice(0, 7),
      Number(data.amount) || 0,
      data.due_date || new Date().toISOString().slice(0, 10),
      data.payment_method || 'boleto',
      data.status === 'pago' ? 'pendente' : (data.status || 'pendente'),
      data.notes || '',
      actor.name || 'Sistema',
    ]
  );
  await logAudit(crmPool, subscriptionId, 'cobranca_criada', actor, { amount: rows[0].amount, due_date: rows[0].due_date });
  return rows[0];
}

async function updateBilling(billingId, data = {}, actor = {}) {
  const allowed = ['status', 'paid_at', 'payment_method', 'receipt_url', 'notes', 'amount', 'due_date'];
  const fields = [];
  const params = [];
  for (const k of allowed) {
    if (data[k] !== undefined) {
      params.push(await cleanValue(crmPool, 'subscription_billing', k, data[k]));
      fields.push(`${k} = $${params.length}`);
    }
  }
  if (!fields.length) throw new Error('Nenhum dado para atualizar na cobrança.');
  params.push(billingId);
  const { rows } = await crmPool.query(
    `UPDATE subscription_billing SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
    params
  );
  if (!rows[0]) throw new Error('Cobrança não encontrada.');
  const updated = rows[0];

  if (updated.status === 'pago') {
    await crmPool.query(`UPDATE subscriptions SET payment_status = 'em_dia', updated_at = NOW() WHERE id = $1`, [updated.subscription_id]);
  } else if (updated.status === 'atrasado') {
    await crmPool.query(`UPDATE subscriptions SET payment_status = 'inadimplente', status = 'overdue', updated_at = NOW() WHERE id = $1`, [updated.subscription_id]);
  }
  await logAudit(crmPool, updated.subscription_id, 'cobranca_atualizada', actor, { billingId, status: updated.status });
  return updated;
}

// ==========================================
// ANOTAÇÕES E DOCUMENTOS
// ==========================================

async function createNote(subscriptionId, data = {}, actor = {}) {
  const content = String(data.content || '').trim();
  const title = String(data.title || (data.subscription_equipment_id ? 'Observação do Equipamento' : '')).trim();
  if (!title || !content) throw new Error('Título e conteúdo são obrigatórios.');
  const { rows } = await crmPool.query(
    `INSERT INTO subscription_notes (id, subscription_id, subscription_equipment_id, title, content, author_name, author_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [
      genId('snote'),
      subscriptionId,
      data.subscription_equipment_id || null,
      title,
      content,
      actor.name || 'Equipe Athena',
      actor.id || null,
    ]
  );
  return rows[0];
}

async function deleteNote(noteId) {
  await crmPool.query('DELETE FROM subscription_notes WHERE id = $1', [noteId]);
  return { success: true };
}

async function addDocument(subscriptionId, data = {}, actor = {}) {
  if (!data.title?.trim() || !data.file_url?.trim()) throw new Error('Título e URL do arquivo são obrigatórios.');
  const sub = (await crmPool.query('SELECT customer_id FROM subscriptions WHERE id = $1', [subscriptionId])).rows[0];
  if (!sub) throw new Error('Assinatura não encontrada.');
  const { rows } = await crmPool.query(
    `INSERT INTO subscription_documents (id, subscription_id, customer_id, subscription_equipment_id, doc_type, title, file_url, mime_type, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [
      genId('sdoc'),
      subscriptionId,
      sub.customer_id,
      data.subscription_equipment_id || null,
      data.doc_type || 'contrato',
      data.title.trim(),
      data.file_url.trim(),
      data.mime_type || null,
      actor.name || 'Equipe Athena',
    ]
  );
  return rows[0];
}

async function deleteDocument(docId) {
  await crmPool.query('DELETE FROM subscription_documents WHERE id = $1', [docId]);
  return { success: true };
}

// ==========================================
// MOTOR DE ALERTAS E NOTIFICAÇÕES IDEMPOTENTES
// ==========================================

async function syncAndListNotifications(userId = 'all', thresholds = {}) {
  const { rows: visits } = await crmPool.query(`
    SELECT mv.*, s.contract_code, c.name AS customer_name
    FROM maintenance_visits mv
    JOIN subscriptions s ON mv.subscription_id = s.id
    JOIN crm_customers c ON mv.customer_id = c.id
    WHERE mv.status IN ('agendada', 'em_andamento', 'atrasada')
      AND s.deleted_at IS NULL
    ORDER BY mv.scheduled_start ASC
  `);

  const now = new Date();
  const labels = {
    overdue: 'Visita pendente de atualização!',
    imminent: 'Visita prestes a acontecer!',
    today: 'Visita técnica agendada para hoje!',
    one_day: 'Visita técnica amanhã!',
    three_days: 'Agendamento de visita próximo!',
  };

  for (const v of visits) {
    const level = computeAlertLevel(v.scheduled_start, v.status, now, thresholds);
    if (!level) continue;
    if (level === 'overdue' && v.status === 'agendada') {
      await crmPool.query(`UPDATE maintenance_visits SET status = 'atrasada', updated_at = NOW() WHERE id = $1`, [v.id]);
    }
    const dedupeKey = `visit:${v.id}:${level}`;
    const dtStr = new Date(v.scheduled_start).toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const message = `Uma visita técnica está agendada para ${v.customer_name} em ${dtStr}${v.technician_name ? ` (${v.technician_name})` : ''}.`;

    await crmPool.query(
      `INSERT INTO subscription_notifications (id, subscription_id, visit_id, user_id, alert_level, dedupe_key, title, message, scheduled_for)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (dedupe_key, user_id) DO NOTHING`,
      [genId('notif'), v.subscription_id, v.id, userId || 'all', level, dedupeKey, labels[level], message, v.scheduled_start]
    );
  }

  const { rows: activeNotifs } = await crmPool.query(
    `SELECT n.*, mv.appointment_id
     FROM subscription_notifications n
     LEFT JOIN maintenance_visits mv ON n.visit_id = mv.id
     WHERE n.user_id = $1 AND n.is_dismissed = false
     ORDER BY n.scheduled_for ASC NULLS LAST, n.created_at DESC
     LIMIT 30`,
    [userId || 'all']
  );
  return activeNotifs;
}

async function dismissNotification(notifId) {
  await crmPool.query(`UPDATE subscription_notifications SET is_dismissed = true, is_read = true WHERE id = $1`, [notifId]);
  return { success: true };
}

async function markNotificationRead(notifId) {
  await crmPool.query(`UPDATE subscription_notifications SET is_read = true WHERE id = $1`, [notifId]);
  return { success: true };
}

const DEFAULT_EQUIPMENT_TYPES = ['Elevador automotivo', 'Rampa', 'Balanceador'];

async function listEquipmentTypes() {
  const seen = new Map();
  const addType = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  };
  DEFAULT_EQUIPMENT_TYPES.forEach(addType);
  try {
    const { rows } = await crmPool.query("SELECT value FROM system_settings WHERE key = 'crm_equipment_types'");
    if (rows[0]?.value) {
      const parsed = typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value;
      if (Array.isArray(parsed)) parsed.forEach(addType);
    }
  } catch (_) {}
  try {
    const { rows } = await crmPool.query("SELECT DISTINCT equipment_type FROM subscription_equipment WHERE equipment_type IS NOT NULL AND TRIM(equipment_type) <> ''");
    rows.forEach((r) => addType(r.equipment_type));
  } catch (_) {}
  return [...seen.values()];
}

async function ensureEquipmentType(typeName) {
  const clean = String(typeName || '').trim();
  if (!clean) return listEquipmentTypes();
  const current = await listEquipmentTypes();
  if (!current.some((t) => t.toLowerCase() === clean.toLowerCase())) {
    current.push(clean);
    await crmPool.query(
      `INSERT INTO system_settings (key, value) VALUES ('crm_equipment_types', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [JSON.stringify(current)]
    );
  }
  return current;
}

module.exports = {
  computeNextBillingDate,
  computeNextMaintenanceDate,
  adjustToBusinessDay,
  generateBimonthlyVisitDates,
  computeAlertLevel,
  computeMonthlyRecurringRevenue,
  validateVisitOverlap,
  listPlans,
  createPlan,
  updatePlan,
  listSubscriptions,
  getSubscriptionDetail,
  createSubscription,
  updateSubscription,
  transitionSubscriptionStatus,
  softDeleteSubscription,
  addSubscriptionEquipment,
  updateSubscriptionEquipment,
  removeSubscriptionEquipment,
  listEquipmentTypes,
  ensureEquipmentType,
  checkVisitConflicts,
  scheduleVisit,
  updateVisit,
  syncFromAppointmentUpdate,
  syncFromAppointmentDelete,
  recordMaintenance,
  createBilling,
  updateBilling,
  createNote,
  deleteNote,
  addDocument,
  deleteDocument,
  syncAndListNotifications,
  dismissNotification,
  markNotificationRead,
};
