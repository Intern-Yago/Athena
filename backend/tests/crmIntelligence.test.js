const test = require('node:test');
const assert = require('node:assert/strict');
const { computeAbcRfvMetrics, scoreRecency, scoreFrequency } = require('../crm/crmIntelligenceService');

test('scoreRecency and scoreFrequency follow Plano Diretor thresholds', () => {
  assert.equal(scoreRecency(0), 5);
  assert.equal(scoreRecency(30), 5);
  assert.equal(scoreRecency(31), 4);
  assert.equal(scoreRecency(90), 4);
  assert.equal(scoreRecency(91), 3);
  assert.equal(scoreRecency(180), 3);
  assert.equal(scoreRecency(181), 2);
  assert.equal(scoreRecency(365), 2);
  assert.equal(scoreRecency(366), 1);

  assert.equal(scoreFrequency(1), 1);
  assert.equal(scoreFrequency(2), 2);
  assert.equal(scoreFrequency(3), 3);
  assert.equal(scoreFrequency(4), 4);
  assert.equal(scoreFrequency(5), 5);
  assert.equal(scoreFrequency(13), 5);
});

test('computeAbcRfvMetrics classifies ABC (80/95/5), RFV code, and P0–P4 priorities', () => {
  const ref = new Date('2026-12-07T12:00:00Z');
  const buyers = [
    { customer_id: 'c1', order_count: 5, total_value: 80000, last_order_date: '2026-06-01' }, // A, >90d, F>=2 => P1
    { customer_id: 'c2', order_count: 1, total_value: 15000, last_order_date: '2026-06-01' }, // B, single high value >90d => P2
    { customer_id: 'c3', order_count: 2, total_value: 3000, last_order_date: '2026-12-01' },  // C, <=30d => P4
    { customer_id: 'c4', order_count: 1, total_value: 2000, last_order_date: '2026-01-01' },  // C, >90d, p0 override => P0
    { customer_id: 'c5', order_count: 0, total_value: 0, last_order_date: null },             // excluded prospect
  ];

  const out = computeAbcRfvMetrics(buyers, { referenceDate: ref, p0CustomerIds: new Set(['c4']) });
  assert.equal(out.length, 4);
  const byId = Object.fromEntries(out.map((r) => [r.customer_id, r]));

  assert.equal(byId.c1.abc_class, 'A');
  assert.equal(byId.c1.priority_band, 'P1');
  assert.equal(byId.c1.rfv_code, '255');

  assert.equal(byId.c2.abc_class, 'B');
  assert.equal(byId.c2.priority_band, 'P2');

  assert.equal(byId.c3.abc_class, 'C');
  assert.equal(byId.c3.priority_band, 'P4');
  assert.equal(byId.c3.rfv_code, '521');

  assert.equal(byId.c4.abc_class, 'C');
  assert.equal(byId.c4.priority_band, 'P0');
});

test('computeAbcRfvMetrics allows empty class B when class A exceeds 95%', () => {
  const ref = new Date('2026-12-07T12:00:00Z');
  const out = computeAbcRfvMetrics([
    { customer_id: 'big', order_count: 3, total_value: 97000, last_order_date: '2026-11-20' },
    { customer_id: 'small', order_count: 1, total_value: 3000, last_order_date: '2026-11-20' },
  ], { referenceDate: ref });

  assert.equal(out[0].abc_class, 'A');
  assert.equal(out[1].abc_class, 'C');
});
