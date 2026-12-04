const test = require('node:test');
const assert = require('node:assert/strict');
const {
  computeNextBillingDate,
  computeNextMaintenanceDate,
  computeAlertLevel,
  computeMonthlyRecurringRevenue,
  validateVisitOverlap,
} = require('../crm/subscriptionService');
const { getSubscriptionPermissions } = require('../crm/crmAuthMiddleware');

test('computeNextBillingDate handles monthly and end-of-month clamping', () => {
  assert.equal(computeNextBillingDate('2026-01-15', 5, 'mensal'), '2026-02-05');
  assert.equal(computeNextBillingDate('2026-01-15', 31, 'mensal'), '2026-02-28');
  assert.equal(computeNextBillingDate('2026-12-01', 10, 'anual'), '2027-12-10');
});

test('computeNextMaintenanceDate adds visit frequency days accurately', () => {
  assert.equal(computeNextMaintenanceDate('2026-12-01T12:00:00Z', 30), '2026-12-31');
  assert.equal(computeNextMaintenanceDate('2026-12-01T12:00:00Z', 60), '2027-01-30');
});

test('computeAlertLevel classifies 3d, 1d, today, imminent, overdue and ignores completed', () => {
  const now = new Date('2026-12-04T12:00:00Z');
  assert.equal(computeAlertLevel('2026-12-04T13:00:00Z', 'agendada', now), 'imminent');
  assert.equal(computeAlertLevel('2026-12-04T18:00:00Z', 'agendada', now), 'today');
  assert.equal(computeAlertLevel('2026-12-05T13:00:00Z', 'agendada', now), 'one_day');
  assert.equal(computeAlertLevel('2026-12-07T11:00:00Z', 'agendada', now), 'three_days');
  assert.equal(computeAlertLevel('2026-12-04T10:00:00Z', 'agendada', now), 'overdue');
  assert.equal(computeAlertLevel('2026-12-04T10:00:00Z', 'concluida', now), null);
});

test('computeMonthlyRecurringRevenue sums only active/in_renewal non-deleted contracts', () => {
  const mrr = computeMonthlyRecurringRevenue([
    { status: 'active', billing_cycle: 'mensal', monthly_value: 1800, deleted_at: null },
    { status: 'in_renewal', billing_cycle: 'mensal', monthly_value: 950, deleted_at: null },
    { status: 'active', billing_cycle: 'anual', monthly_value: 12000, deleted_at: null },
    { status: 'cancelled', billing_cycle: 'mensal', monthly_value: 2000, deleted_at: null },
    { status: 'active', billing_cycle: 'mensal', monthly_value: 1000, deleted_at: '2026-12-01' },
  ]);
  assert.equal(mrr, 3750);
});

test('validateVisitOverlap detects overlapping intervals and ignores cancelled/self', () => {
  const existing = [
    { id: 'apt_1', start_time: '2026-12-05T12:00:00Z', end_time: '2026-12-05T13:30:00Z', status: 'agendado' },
    { id: 'apt_2', start_time: '2026-12-05T14:00:00Z', end_time: '2026-12-05T15:00:00Z', status: 'cancelado' },
  ];
  assert.equal(validateVisitOverlap('2026-12-05T12:30:00Z', '2026-12-05T14:00:00Z', existing).length, 1);
  assert.equal(validateVisitOverlap('2026-12-05T12:30:00Z', '2026-12-05T14:00:00Z', existing, 'apt_1').length, 0);
  assert.equal(validateVisitOverlap('2026-12-05T14:00:00Z', '2026-12-05T15:00:00Z', existing).length, 0);
});

test('getSubscriptionPermissions isolates administrativo/financeiro from technical and tecnico from financial', () => {
  const adminFin = getSubscriptionPermissions('administrativo');
  assert.equal(adminFin.canAccessFinancial, true);
  assert.equal(adminFin.canManageFinancial, true);
  assert.equal(adminFin.canManageContracts, true);
  assert.equal(adminFin.canAccessTechnical, false);

  const fin = getSubscriptionPermissions('financeiro');
  assert.equal(fin.canAccessFinancial, true);
  assert.equal(fin.canAccessTechnical, false);

  const tech = getSubscriptionPermissions('tecnico');
  assert.equal(tech.canAccessTechnical, true);
  assert.equal(tech.canScheduleVisits, true);
  assert.equal(tech.canAccessFinancial, false);
  assert.equal(tech.canManageFinancial, false);
  assert.equal(tech.canManageContracts, false);

  const admin = getSubscriptionPermissions('admin');
  assert.equal(admin.canAccessFinancial, true);
  assert.equal(admin.canAccessTechnical, true);
  assert.equal(admin.canManageContracts, true);
  assert.equal(admin.canAccessAI, true);

  const customOverride = getSubscriptionPermissions('administrativo', { canAccessTechnical: true, canAccessAI: true });
  assert.equal(customOverride.canAccessTechnical, true);
  assert.equal(customOverride.canAccessAI, true);
  assert.equal(customOverride.canAccessFinancial, true);
});
