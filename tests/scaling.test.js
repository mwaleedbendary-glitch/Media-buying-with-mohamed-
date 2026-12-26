import test from 'node:test';
import assert from 'node:assert/strict';
import {
  identifyWinners, recommendMethods, scalingScenarios, buildScalingPlan, monitoringPlan,
} from '../server/engines/scaling.js';
import { simulateBudget, PRESETS, BUCKETS } from '../server/engines/budget.js';

const ctx = { targetCPA: 119, breakEvenCPA: 147 };
const econ = { expectedRevenuePerPurchase: 280, expectedContributionPerPurchase: 147 };
const row = (name, o) => ({ name, spend: 0, purchases: 0, cpa: null, roas: 0, days: 3, estimatedNetProfit: 0, decision: { decision: 'CONTINUE_TESTING' }, ...o });
const sc = (d) => ({ decision: d });

const adSetRows = [
  row('S1', { spend: 900, purchases: 9, cpa: 100, roas: 3, estimatedNetProfit: 200, decision: sc('SCALE') }),
  row('S2', { spend: 600, purchases: 1, cpa: 600, decision: sc('STOP') }),
  row('S3', { spend: 400, purchases: 4, cpa: 100, days: 2, decision: sc('CONTINUE_TESTING') }),
];
const adRows = [
  row('A1', { spend: 500, purchases: 6, cpa: 83.33, estimatedNetProfit: 150, decision: sc('SCALE') }),
  row('A2', { spend: 400, purchases: 3, cpa: 133, estimatedNetProfit: 20, decision: sc('OPTIMIZE') }),
  row('A3', { spend: 300, purchases: 0, estimatedNetProfit: -300, decision: sc('STOP') }),
];

test('winners: only SCALE decisions are winners; watch list and underperformers are separated', () => {
  const w = identifyWinners({ adSetRows, adRows, campaignRows: [] }, ctx);
  assert.deepEqual(w.winningAdSets.map((x) => x.name), ['S1']);
  assert.deepEqual(w.winningAds.map((x) => x.name), ['A1']);
  assert.deepEqual(w.watchList.map((x) => x.name), ['S3']);
  assert.deepEqual(w.underperformers.map((x) => x.name), ['S2']);
  assert.deepEqual(w.mostProfitableAds.map((x) => x.name), ['A1', 'A2']); // profit > 0 only, sorted
  assert.ok(w.notAvailable.length > 0);
});

test('scenarios: hand-calculated budget, purchases and profit; risk levels', () => {
  const s = scalingScenarios({ currentDaily: 300, observedCpa: 100, ...ctx, ...econ, dailyLimit: 1000 });
  const [c, m, a] = s;
  assert.equal(c.recommendedDailyBudget, 360); assert.equal(c.increasePct, 20); assert.equal(c.weeklyBudget, 2520);
  assert.equal(c.assumedCpa, 105); assert.equal(c.expectedPurchases, 24); assert.equal(c.expectedRevenue, 6720); assert.equal(c.expectedProfit, 1008);
  assert.equal(c.riskLevel, 'low');
  assert.equal(m.recommendedDailyBudget, 450); assert.equal(m.expectedPurchases, 27.4); assert.equal(m.expectedRevenue, 7669.57); assert.equal(m.expectedProfit, 876.52);
  assert.equal(m.riskLevel, 'low');
  assert.equal(a.recommendedDailyBudget, 600); assert.equal(a.expectedProfit, 373.33); assert.equal(a.expectedRevenue, 8711.11);
  assert.equal(a.riskLevel, 'medium');
  assert.ok(a.warnings.some((w) => /Large budget jump/.test(w)));
  assert.match(a.assumption, /Not a prediction or guarantee/);
});

test('scenarios: daily limit caps, remaining budget warns, high risk when assumed CPA passes break-even', () => {
  const capped = scalingScenarios({ currentDaily: 300, observedCpa: 100, ...ctx, ...econ, dailyLimit: 400, remainingBudget: 2000 });
  assert.equal(capped[1].recommendedDailyBudget, 400);
  assert.equal(capped[2].recommendedDailyBudget, 400);
  assert.ok(capped[2].warnings.some((w) => /Capped/.test(w)));
  assert.ok(capped[0].warnings.some((w) => /exceeds the remaining approved budget/.test(w)));
  const hot = scalingScenarios({ currentDaily: 300, observedCpa: 140, ...ctx, ...econ });
  assert.equal(hot[0].riskLevel, 'medium'); // 147 == break-even, above target
  assert.equal(hot[2].riskLevel, 'high');   // 189 > break-even
  assert.throws(() => scalingScenarios({ currentDaily: 0, observedCpa: 100, ...ctx, ...econ }), /greater than 0/);
});

test('methods: recommendations follow the evidence', () => {
  const w = identifyWinners({ adSetRows, adRows }, ctx);
  const get = (m, k) => m.find((x) => x.method === k).recommended;
  const base = recommendMethods(w, { dailyLimit: 1000, currentDaily: 300, underfundedAdSets: 0 });
  assert.equal(get(base, 'vertical'), true);
  assert.equal(get(base, 'creative'), true);
  assert.equal(get(base, 'horizontal'), false);
  assert.equal(get(base, 'audience_expansion'), false);
  assert.equal(get(base, 'consolidation'), false);
  assert.equal(get(recommendMethods(w, { dailyLimit: 1000, currentDaily: 300, maxFrequency: 4 }), 'audience_expansion'), true);
  assert.equal(get(recommendMethods(w, { dailyLimit: 310, currentDaily: 300 }), 'vertical'), false); // no headroom
  assert.equal(get(recommendMethods(w, { dailyLimit: 310, currentDaily: 300 }), 'horizontal'), true);
  assert.equal(get(recommendMethods(w, { underfundedAdSets: 3 }), 'consolidation'), true);
  const none = recommendMethods(identifyWinners({ adSetRows: [adSetRows[1]] }, ctx), {});
  assert.ok(none.every((m) => m.recommended === false));
  for (const m of base) { assert.ok(m.why && m.advantages.length && m.risks.length); }
});

test('plan: derives current budget from winners and builds an executable structure', () => {
  const p = buildScalingPlan({ productName: 'Posture', adSetRows, adRows, ctx, econ, dailyLimit: 1000 });
  assert.equal(p.hasWinners, true);
  assert.equal(p.current.dailyBudget, 300); // 900 / 3 days
  assert.equal(p.current.observedCpa, 100); // 900 / 9
  assert.equal(p.scenarios.length, 3);
  const [prospecting, retargeting] = p.structure.campaigns;
  assert.equal(prospecting.name, 'Posture | SCALE | Prospecting | CBO');
  assert.equal(prospecting.dailyBudget, 306); // 360 * 0.85
  assert.equal(retargeting.dailyBudget, 54);
  assert.equal(prospecting.dailyBudget + retargeting.dailyBudget, 360);
  assert.deepEqual(prospecting.adSets[0].ads, ['A1']);
  assert.equal(prospecting.newCreativeVariations, 2);
  assert.ok(prospecting.exclusions.some((e) => /Purchasers/.test(e)));
  assert.ok(p.structure.steps.length >= 6);
  assert.match(p.structure.note, /does not create or modify campaigns/);
  assert.match(p.disclaimer, /not guaranteed/);
  assert.match(p.monitoring.caution, /single good day/);
});

test('plan: no winners -> refuses to scale and says what to do', () => {
  const p = buildScalingPlan({ productName: 'P', adSetRows: [adSetRows[1], adSetRows[2]], adRows: [adRows[2]], ctx, econ });
  assert.equal(p.hasWinners, false);
  assert.equal(p.scenarios, undefined);
  assert.match(p.nextAction, /Do not scale/);
  assert.ok(p.methods.every((m) => !m.recommended));
});

test('plan: user-provided current budget wins; retargeting can be disabled', () => {
  const p = buildScalingPlan({ productName: 'P', adSetRows, adRows, ctx, econ, currentDaily: 200, retargeting: false });
  assert.equal(p.current.dailyBudget, 200);
  assert.equal(p.structure.campaigns.length, 1);
  assert.equal(p.structure.campaigns[0].dailyBudget, 240);
});

test('monitoring plan states measurable thresholds', () => {
  const m = monitoringPlan(ctx);
  assert.match(m.increaseConditions, /<= 119/);
  assert.match(m.reduceConditions, /147/);
  assert.match(m.reviewPeriod, /357/);
  assert.ok(m.fatigueSignals.length >= 3 && m.stopConditions.length >= 3);
});

// ---- budget simulator
const bal = PRESETS.balanced;
const econIn = { planningCpa: 119, breakEvenCpa: 147, targetCpa: 119, expectedContributionPerPurchase: 147 };

test('presets add up to 100% and cover every bucket', () => {
  for (const p of Object.values(PRESETS)) {
    assert.deepEqual(Object.keys(p).sort(), [...BUCKETS].sort());
    assert.equal(Object.values(p).reduce((a, b) => a + b, 0), 100);
  }
});

test('budget: allocation amounts and daily rates (hand-calculated)', () => {
  const r = simulateBudget({ adBudget: 10000, days: 30, allocations: bal });
  assert.deepEqual(r.buckets.map((b) => b.amount), [3000, 3500, 1500, 1000, 1000]);
  assert.deepEqual(r.buckets.map((b) => b.dailyAmount), [100, 116.67, 50, 33.33, 33.33]);
  assert.equal(r.outlook, null); // no economics -> no financial claims
});

test('budget: outlook envelope with economics, and a loss warning in the pessimistic case', () => {
  const r = simulateBudget({ adBudget: 10000, days: 30, allocations: bal, ...econIn });
  assert.equal(r.outlook.spendable, 9000);
  assert.equal(r.outlook.planning.purchases, 75.63);
  assert.equal(r.outlook.planning.expectedNet, 2117.65);
  assert.equal(r.outlook.optimistic.assumedCpa, 95.2);
  assert.equal(r.outlook.optimistic.expectedNet, 4897.06);
  assert.equal(r.outlook.pessimistic.assumedCpa, 166.6);
  assert.equal(r.outlook.pessimistic.expectedNet, -1058.82);
  assert.ok(r.warnings.some((w) => /pessimistic case/.test(w)));
  assert.match(r.outlook.note, /not a forecast/);
});

test('budget: warnings for reserve, speculative scaling, tiny testing bucket, overspend vs overall budget', () => {
  const noReserve = simulateBudget({ adBudget: 10000, allocations: { testing: 40, scaling: 30, retargeting: 20, creative_testing: 10, reserve: 0 } });
  assert.ok(noReserve.warnings.some((w) => /Reserve is under 5%/.test(w)));
  const spec = simulateBudget({ adBudget: 10000, allocations: bal, hasWinners: false });
  assert.ok(spec.warnings.some((w) => /speculative/.test(w)));
  const tiny = simulateBudget({ adBudget: 500, allocations: bal, ...econIn });
  assert.ok(tiny.warnings.some((w) => /below the spend needed to judge/.test(w))); // 30% of 500 = 150 < 357
  const over = simulateBudget({ adBudget: 10000, productionCosts: 2000, operationalCosts: 1000, overallBudget: 12000, allocations: bal });
  assert.equal(over.costs.totalCommitment, 13000);
  assert.ok(over.warnings.some((w) => /exceed the overall budget \(12000\) by 1000/.test(w)));
  const ok = simulateBudget({ adBudget: 10000, productionCosts: 1000, overallBudget: 12000, allocations: bal });
  assert.ok(!ok.warnings.some((w) => /overall budget/.test(w)));
});

test('budget: validation', () => {
  assert.throws(() => simulateBudget({ adBudget: 10000, allocations: { testing: 50, scaling: 40 } }), /add up to 100% \(currently 90%\)/);
  assert.throws(() => simulateBudget({ adBudget: 10000, allocations: { testing: 70, scaling: 40 } }), /currently 110%/);
  assert.throws(() => simulateBudget({ adBudget: 0, allocations: bal }), /adBudget/);
  assert.throws(() => simulateBudget({ adBudget: 100, allocations: { ...bal, testing: -5 } }), /allocations.testing/);
});
