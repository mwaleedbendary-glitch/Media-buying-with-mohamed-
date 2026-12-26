import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateEconomics, evaluateCampaign, orderLedger, EconomicsError,
} from '../server/engines/economics.js';

// Hand-calculated scenario:
// price 500, product 150, shipping 50, packaging 10  -> delivered costs 210, contribution 290
// confirmation 70%, delivery 80% (return defaults to 20%)
// returned loss = ship 50 + return ship 50 + packaging 10 = 110
// P(delivered)=0.56, P(returned)=0.14
// expected contribution/purchase = 0.56*290 - 0.14*110 = 147
const base = {
  price: 500, productCost: 150, shippingCost: 50, packagingCost: 10,
  confirmationRate: 0.7, deliveryRate: 0.8,
};

test('unit economics and break-even CPA', () => {
  const r = calculateEconomics(base);
  assert.equal(r.unit.deliveredCosts, 210);
  assert.equal(r.unit.contributionPerDelivered, 290);
  assert.equal(r.unit.contributionMarginPct, 58);
  assert.equal(r.unit.returnedLoss, 110);
  assert.equal(r.funnel.delivered, 0.56);
  assert.equal(r.funnel.returned, 0.14);
  assert.equal(r.funnel.cancelled, 0.3);
  assert.equal(r.perPurchase.expectedContributionBeforeAds, 147);
  assert.equal(r.thresholds.breakEvenCPA, 147);
  assert.equal(r.thresholds.maxAffordableAcquisitionCost, 147);
});

test('break-even ROAS uses platform AOV; cost-per-stage thresholds', () => {
  const r = calculateEconomics(base);
  assert.equal(r.thresholds.breakEvenROAS, 3.4); // 500/147 = 3.401
  assert.equal(r.thresholds.breakEvenCostPerConfirmed, 210); // 147/0.7
  assert.equal(r.thresholds.breakEvenCostPerDelivered, 262.5); // 147/0.56
});

test('target CPA from desired margin', () => {
  // expected revenue/purchase = 0.56*500 = 280 ; 10% margin = 28 ; target = 147-28 = 119
  const r = calculateEconomics({ ...base, desiredMargin: 0.1 });
  assert.equal(r.thresholds.targetCPA, 119);
  assert.equal(r.thresholds.targetROAS, 4.2); // 500/119 = 4.2017
});

test('target CPA is clamped to 0 with a warning when margin is unreachable', () => {
  const r = calculateEconomics({ ...base, desiredMargin: 0.9 });
  assert.equal(r.thresholds.targetCPA, 0);
  assert.equal(r.thresholds.targetROAS, null);
  assert.ok(r.warnings.some((w) => /not achievable/.test(w)));
});

test('payment fees: percentage and fixed', () => {
  const r = calculateEconomics({ ...base, paymentFeePct: 0.02, paymentFeeFixed: 5, confirmationRate: 1, deliveryRate: 1 });
  assert.equal(r.unit.paymentFees, 15); // 500*0.02 + 5
  assert.equal(r.unit.contributionPerDelivered, 275);
  assert.equal(r.thresholds.breakEvenCPA, 275);
});

test('product that loses money before ads has zero break-even CPA and a warning', () => {
  const r = calculateEconomics({ price: 100, productCost: 90, shippingCost: 20, confirmationRate: 1, deliveryRate: 1 });
  assert.equal(r.unit.contributionPerDelivered, -10);
  assert.equal(r.thresholds.breakEvenCPA, 0);
  assert.equal(r.thresholds.breakEvenROAS, null);
  assert.ok(r.warnings.some((w) => /loses money/.test(w)));
});

test('partial product recovery increases the return loss', () => {
  const r = calculateEconomics({ ...base, returnedProductRecoveryRate: 0.5 });
  assert.equal(r.unit.returnedLoss, 185); // 110 + 0.5*150
});

test('unresolved share is reported, not counted as profit or loss', () => {
  const r = calculateEconomics({ ...base, returnRate: 0.1 }); // 0.8 + 0.1 < 1
  assert.equal(r.funnel.unresolved, 0.07); // 0.7 * 0.1
  assert.ok(r.warnings.some((w) => /unresolved/.test(w)));
});

test('validation rejects bad input', () => {
  assert.throws(() => calculateEconomics({}), EconomicsError);
  assert.throws(() => calculateEconomics({ price: -5 }), EconomicsError);
  assert.throws(() => calculateEconomics({ price: 100, confirmationRate: 1.5 }), EconomicsError);
  assert.throws(() => calculateEconomics({ price: 100, deliveryRate: 0.8, returnRate: 0.5 }), /cannot exceed 1/);
  assert.throws(() => calculateEconomics({ price: 'abc' }), /must be a number/);
});

test('evaluateCampaign: profit is based on delivered orders, not platform purchases', () => {
  // 50 purchases -> 35 confirmed -> 28 delivered, 7 returned
  // contribution = 28*290 - 7*110 = 7350 ; net = 7350 - 5000 = 2350
  const c = evaluateCampaign(base, { spend: 5000, purchases: 50 });
  assert.deepEqual(c.estimated, { confirmed: 35, delivered: 28, returned: 7 });
  assert.equal(c.revenue, 14000);
  assert.equal(c.contributionBeforeAds, 7350);
  assert.equal(c.netProfit, 2350);
  assert.equal(c.costPerPurchase, 100);
  assert.equal(c.costPerConfirmed, 142.86);
  assert.equal(c.costPerDelivered, 178.57);
  assert.equal(c.costPerReturned, 714.29);
  assert.equal(c.platformRoas, 5); // 50*500/5000
  assert.equal(c.realRoas, 2.8); // 14000/5000
  assert.equal(c.profitable, true);
});

test('evaluateCampaign: CPA above break-even is unprofitable', () => {
  const c = evaluateCampaign(base, { spend: 10000, purchases: 50 }); // CPA 200 > 147
  assert.equal(c.netProfit, -2650);
  assert.equal(c.profitable, false);
  assert.ok(c.cpaVsBreakEven > 1);
});

test('evaluateCampaign: zero purchases', () => {
  const c = evaluateCampaign(base, { spend: 300, purchases: 0 });
  assert.equal(c.costPerPurchase, null);
  assert.equal(c.netProfit, -300);
  assert.equal(c.profitable, false);
});

test('orderLedger: realized profit from real statuses', () => {
  const orders = [
    { status: 'delivered' }, { status: 'delivered' }, { status: 'delivered' },
    { status: 'returned' }, { status: 'cancelled' }, { status: 'new' },
  ];
  const l = orderLedger(base, orders, 300);
  assert.equal(l.counts.delivered, 3);
  assert.equal(l.realizedRevenue, 1500);
  assert.equal(l.realizedContribution, 870);
  assert.equal(l.returnLosses, 110);
  assert.equal(l.realizedNetProfit, 460); // 870 - 110 - 300
  assert.equal(l.profitPerDeliveredOrder, 153.33);
  assert.equal(l.costPerDeliveredOrder, 100);
  assert.equal(l.costPerReturnedOrder, 300);
  assert.equal(l.pipelineOrders, 1);
  assert.match(l.note, /pipeline/);
});

test('orderLedger: custom order price and unknown status', () => {
  const l = orderLedger(base, [{ status: 'delivered', price: 600 }], 0);
  assert.equal(l.realizedContribution, 390); // 600 - 210
  assert.throws(() => orderLedger(base, [{ status: 'lost' }]), /Unknown order status/);
});
