import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTestingPlan, evaluateTestItem } from '../server/engines/testing.js';

// target CPA 119, break-even 147 => evaluation spend = 3*119 = 357, min daily/ad set = 119
const base = { testingBudget: 10000, dailyBudgetLimit: 1500, targetCPA: 119, breakEvenCPA: 147, creativeCount: 6 };

test('plan: ample budget -> 3 ad sets x 3 days, hand-calculated budget and forecast', () => {
  const p = buildTestingPlan(base);
  assert.equal(p.feasible, true);
  assert.equal(p.structure.adSets, 3);
  assert.equal(p.structure.adsPerAdSet, 2);
  assert.equal(p.structure.budgetType, 'ABO');
  assert.equal(p.duration.initialDays, 3);
  assert.equal(p.budget.dailyPerAdSet, 119);
  assert.equal(p.budget.dailyTotal, 357);
  assert.equal(p.budget.totalTestingBudget, 1071);
  assert.equal(p.budget.budgetForInitialLearning, 1071);
  assert.deepEqual([p.expectedPurchases.low, p.expectedPurchases.mid, p.expectedPurchases.high], [6, 9, 12]);
  assert.equal(p.risk.maxLoss, 1071);
  assert.equal(p.risk.expectedNetAtPlanningCPA, 252); // 9 * (147-119)
  assert.deepEqual(p.duration.reviewSchedule.map((r) => r.day), [1, 2, 3]); // sorted, de-duplicated
});

test('plan never exceeds approved budget or daily limit; small budget simplifies the structure', () => {
  const p = buildTestingPlan({ ...base, testingBudget: 500 });
  assert.equal(p.structure.adSets, 1);
  assert.ok(p.budget.totalTestingBudget <= 500);
  assert.equal(p.budget.withinApprovedBudget, true);
  assert.equal(p.structure.adsPerAdSet, 5);
  assert.ok(p.notes.some((n) => /Reduced from 3 to 1/.test(n)));
  assert.ok(p.notes.some((n) => /1 creatives do not fit/.test(n)));

  const d = buildTestingPlan({ ...base, dailyBudgetLimit: 200 });
  assert.equal(d.structure.adSets, 1);
  assert.ok(d.budget.dailyTotal <= 200);
});

test('plan is infeasible (not silently spread thin) when budget cannot fund one ad set', () => {
  const p = buildTestingPlan({ ...base, testingBudget: 300 });
  assert.equal(p.feasible, false);
  assert.equal(p.minimumRequired.dailyBudget, 119);
  assert.equal(p.minimumRequired.totalBudget, 357);
});

test('plan uses the worse of previous and target CPA', () => {
  const p = buildTestingPlan({ ...base, previousCPA: 200 });
  assert.equal(p.planningCPA, 200);
  assert.equal(p.budget.dailyPerAdSet, 200);
  assert.equal(p.budget.totalTestingBudget, 1800); // 3 ad sets * 200 * 3 days
  assert.ok(p.notes.some((n) => /Previous CPA/.test(n)));
});

test('plan flags target CPA above break-even and validates input', () => {
  assert.ok(buildTestingPlan({ ...base, targetCPA: 200 }).notes.some((n) => /not profitable/.test(n)));
  assert.throws(() => buildTestingPlan({ ...base, testingBudget: 0 }), /testingBudget/);
  assert.throws(() => buildTestingPlan({ ...base, targetCPA: undefined }), /targetCPA/);
});

test('plan structure adapts: single creative -> 1 ad set', () => {
  const p = buildTestingPlan({ ...base, creativeCount: 1 });
  assert.equal(p.structure.adSets, 1);
  assert.equal(p.structure.adsPerAdSet, 1);
});

const ctx = { targetCPA: 119, breakEvenCPA: 147, trackingVerified: true };
const dec = (spend, purchases, c = ctx) => evaluateTestItem({ spend, purchases }, c);

test('decision: unverified tracking never leads to a stop', () => {
  const r = dec(1000, 0, { ...ctx, trackingVerified: false });
  assert.equal(r.decision, 'INSUFFICIENT_DATA');
  assert.match(r.reason, /Not enough data to make a reliable decision/);
});

test('decision: below evaluation spend -> insufficient data', () => {
  const r = dec(100, 0);
  assert.equal(r.decision, 'INSUFFICIENT_DATA');
  assert.match(r.reason, /Not enough data to make a reliable decision/);
  assert.equal(r.confidence, 'none');
});

test('decision: zero purchases after evaluation spend -> STOP', () => {
  assert.equal(dec(400, 0).decision, 'STOP');
});

test('decision: potential winner needs purchases, CPA <= target and a safe upper bound', () => {
  const r = dec(500, 10); // CPA 50, upper90 = 50*(1+1.28/sqrt10)=70.2
  assert.equal(r.decision, 'POTENTIAL_WINNER');
  assert.equal(r.confidence, 'high');
  assert.equal(r.supportingMetrics.cpaUpper90, 70.24);
  // same CPA but only 4 purchases: not enough to call a winner
  assert.equal(dec(400, 4).decision, 'CONTINUE_TESTING');
});

test('decision: CPA above break-even but uncertain -> PAUSE, confidently above -> STOP', () => {
  assert.equal(dec(1000, 5).decision, 'PAUSE'); // CPA 200, lower90 85.5 <= 147
  const s = dec(8000, 40); // CPA 200, lower90 ~159.5 > 147
  assert.equal(s.decision, 'STOP');
  assert.equal(s.supportingMetrics.cpaLower90, 159.52);
});

test('decision: CPA between target and break-even -> OPTIMIZE', () => {
  assert.equal(dec(1300, 10).decision, 'OPTIMIZE'); // CPA 130
});

test('decision output always carries reason, metrics, confidence, impact, risk, next action', () => {
  for (const [s, p] of [[100, 0], [400, 0], [500, 10], [1000, 5], [1300, 10], [400, 4]]) {
    const r = dec(s, p);
    for (const k of ['decision', 'reason', 'supportingMetrics', 'confidence', 'financialImpact', 'risk', 'nextAction']) {
      assert.ok(r[k] !== undefined && r[k] !== '', `${k} missing for ${s}/${p}`);
    }
  }
});

test('decision rejects missing thresholds', () => {
  assert.throws(() => evaluateTestItem({ spend: 1, purchases: 1 }, { breakEvenCPA: 1 }), /targetCPA/);
});
