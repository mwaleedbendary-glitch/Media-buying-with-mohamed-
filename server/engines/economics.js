// Product economics & profitability engine. Pure functions, no I/O.
// All rates are FRACTIONS (0.25 = 25%). Money is in the client's currency.
//
// Funnel model (per platform-reported purchase):
//   purchase --confirmationRate--> confirmed (= shipped)
//   confirmed --deliveryRate-----> delivered
//   confirmed --returnRate-------> returned/refused   (default = 1 - deliveryRate)
// Any remainder (deliveryRate + returnRate < 1) is "unresolved": it earns nothing and
// costs nothing yet; the engine reports it so it is never silently counted as profit.

export class EconomicsError extends Error {
  constructor(message, field) {
    super(message);
    this.name = 'EconomicsError';
    this.field = field;
  }
}

const round = (n, d = 2) => {
  if (!Number.isFinite(n)) return n;
  const f = 10 ** d;
  return Math.round((n + Number.EPSILON) * f) / f;
};

const num = (v, field, { min = 0, max = Infinity, required = false, def = 0 } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw new EconomicsError(`${field} is required`, field);
    return def;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw new EconomicsError(`${field} must be a number`, field);
  if (n < min || n > max) throw new EconomicsError(`${field} must be between ${min} and ${max}`, field);
  return n;
};

export function normalizeInputs(input = {}) {
  const price = num(input.price, 'price', { required: true, min: 0.000001 });
  const rates = {
    confirmationRate: num(input.confirmationRate, 'confirmationRate', { min: 0, max: 1, def: 1 }),
    deliveryRate: num(input.deliveryRate, 'deliveryRate', { min: 0, max: 1, def: 1 }),
  };
  const returnRate = num(input.returnRate, 'returnRate', {
    min: 0, max: 1, def: 1 - rates.deliveryRate,
  });
  if (rates.deliveryRate + returnRate > 1 + 1e-9) {
    throw new EconomicsError('deliveryRate + returnRate cannot exceed 1', 'returnRate');
  }
  return {
    price,
    aov: num(input.aov, 'aov', { min: 0, def: price }) || price, // value the ad platform reports per purchase
    productCost: num(input.productCost, 'productCost'),
    shippingCost: num(input.shippingCost, 'shippingCost'),
    returnShippingCost: num(input.returnShippingCost, 'returnShippingCost', {
      def: num(input.shippingCost, 'shippingCost'),
    }),
    packagingCost: num(input.packagingCost, 'packagingCost'),
    paymentFeePct: num(input.paymentFeePct, 'paymentFeePct', { min: 0, max: 1 }),
    paymentFeeFixed: num(input.paymentFeeFixed, 'paymentFeeFixed'),
    otherCosts: num(input.otherCosts, 'otherCosts'),
    returnedProductRecoveryRate: num(input.returnedProductRecoveryRate, 'returnedProductRecoveryRate', {
      min: 0, max: 1, def: 1,
    }),
    ...rates,
    returnRate,
    desiredMargin: num(input.desiredMargin, 'desiredMargin', { min: 0, max: 0.99, def: 0 }),
  };
}

// Unit economics of a single order, independent of advertising.
export function unitEconomics(p) {
  const paymentFees = p.price * p.paymentFeePct + p.paymentFeeFixed;
  const deliveredCosts =
    p.productCost + p.shippingCost + p.packagingCost + paymentFees + p.otherCosts;
  const contributionPerDelivered = p.price - deliveredCosts; // before ad spend
  const returnedLoss =
    p.shippingCost + p.returnShippingCost + p.packagingCost +
    (1 - p.returnedProductRecoveryRate) * p.productCost;
  return {
    paymentFees,
    deliveredCosts,
    contributionPerDelivered,
    contributionMarginPct: contributionPerDelivered / p.price,
    returnedLoss,
  };
}

// Full profitability model for the funnel.
export function calculateEconomics(input) {
  const p = normalizeInputs(input);
  const u = unitEconomics(p);
  const warnings = [];

  const pConfirmed = p.confirmationRate;
  const pDelivered = p.confirmationRate * p.deliveryRate;
  const pReturned = p.confirmationRate * p.returnRate;
  const pUnresolved = pConfirmed - pDelivered - pReturned;
  const pCancelled = 1 - pConfirmed;

  // Expected result per platform-reported purchase, BEFORE ad spend.
  const expectedRevenuePerPurchase = pDelivered * p.price;
  const expectedContributionPerPurchase =
    pDelivered * u.contributionPerDelivered - pReturned * u.returnedLoss;

  const breakEvenCPA = Math.max(0, expectedContributionPerPurchase);
  const targetCPAraw = expectedContributionPerPurchase - p.desiredMargin * expectedRevenuePerPurchase;
  const targetCPA = Math.max(0, targetCPAraw);

  const breakEvenROAS = breakEvenCPA > 0 ? p.aov / breakEvenCPA : null;
  const targetROAS = targetCPA > 0 ? p.aov / targetCPA : null;

  if (u.contributionPerDelivered <= 0) {
    warnings.push('Contribution per delivered order is zero or negative: the product loses money before any ad spend.');
  }
  if (expectedContributionPerPurchase <= 0 && u.contributionPerDelivered > 0) {
    warnings.push('Cancellations/returns consume the whole margin: break-even CPA is zero.');
  }
  if (targetCPAraw < 0) {
    warnings.push('The desired profit margin is not achievable at this price and funnel; Target CPA was clamped to 0.');
  }
  if (pUnresolved > 1e-9) {
    warnings.push(`${round(pUnresolved * 100, 1)}% of purchases are neither delivered nor returned (unresolved); they are treated as zero revenue and zero cost.`);
  }
  if (p.deliveryRate === 1 && p.confirmationRate === 1) {
    warnings.push('Confirmation and delivery rates are both 100%. Enter real rates; platform purchases overstate real orders.');
  }

  const perDelivered = pDelivered > 0 ? 1 / pDelivered : null; // purchases needed per delivered order
  return {
    inputs: p,
    unit: {
      paymentFees: round(u.paymentFees),
      deliveredCosts: round(u.deliveredCosts),
      contributionPerDelivered: round(u.contributionPerDelivered),
      contributionMarginPct: round(u.contributionMarginPct * 100),
      returnedLoss: round(u.returnedLoss),
    },
    funnel: {
      confirmed: round(pConfirmed, 4),
      delivered: round(pDelivered, 4),
      returned: round(pReturned, 4),
      cancelled: round(pCancelled, 4),
      unresolved: round(pUnresolved, 4),
    },
    perPurchase: {
      expectedRevenue: round(expectedRevenuePerPurchase),
      expectedContributionBeforeAds: round(expectedContributionPerPurchase),
    },
    thresholds: {
      breakEvenCPA: round(breakEvenCPA),
      targetCPA: round(targetCPA),
      maxAffordableAcquisitionCost: round(breakEvenCPA),
      breakEvenROAS: breakEvenROAS === null ? null : round(breakEvenROAS),
      targetROAS: targetROAS === null ? null : round(targetROAS),
      breakEvenCostPerConfirmed: pConfirmed > 0 ? round(breakEvenCPA / pConfirmed) : null,
      breakEvenCostPerDelivered: perDelivered ? round(breakEvenCPA * perDelivered) : null,
      targetCostPerDelivered: perDelivered ? round(targetCPA * perDelivered) : null,
    },
    warnings,
  };
}

// Evaluate an actual campaign (spend + platform-reported purchases) against the funnel model.
export function evaluateCampaign(input, { spend, purchases }) {
  const s = num(spend, 'spend', { required: true });
  const n = num(purchases, 'purchases', { required: true });
  const econ = calculateEconomics(input);
  const p = econ.inputs;
  const u = unitEconomics(p);

  const confirmed = n * p.confirmationRate;
  const delivered = confirmed * p.deliveryRate;
  const returned = confirmed * p.returnRate;
  const revenue = delivered * p.price;
  const contribution = delivered * u.contributionPerDelivered - returned * u.returnedLoss;
  const netProfit = contribution - s;

  const cpa = n > 0 ? s / n : null;
  return {
    estimated: { confirmed: round(confirmed, 2), delivered: round(delivered, 2), returned: round(returned, 2) },
    revenue: round(revenue),
    contributionBeforeAds: round(contribution),
    netProfit: round(netProfit),
    netMarginPct: revenue > 0 ? round((netProfit / revenue) * 100) : null,
    costPerPurchase: cpa === null ? null : round(cpa),
    costPerConfirmed: confirmed > 0 ? round(s / confirmed) : null,
    costPerDelivered: delivered > 0 ? round(s / delivered) : null,
    costPerReturned: returned > 0 ? round(s / returned) : null,
    platformRoas: s > 0 ? round((n * p.aov) / s) : null,
    realRoas: s > 0 ? round(revenue / s) : null, // delivered revenue / spend
    cpaVsBreakEven: cpa === null || econ.thresholds.breakEvenCPA === 0 ? null : round(cpa / econ.thresholds.breakEvenCPA, 4),
    profitable: netProfit > 0,
    thresholds: econ.thresholds,
  };
}

// Realized profit from an actual order list (real statuses, not rates).
// orders: [{status, price?}] ; adSpend: total ad spend for the period.
export const ORDER_STATUSES = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled', 'returned', 'refused'];

export function orderLedger(input, orders, adSpend = 0) {
  const p = normalizeInputs(input);
  const u = unitEconomics(p);
  const counts = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]));
  let revenue = 0;
  let deliveredContribution = 0;
  let returnLosses = 0;

  for (const o of orders) {
    if (!ORDER_STATUSES.includes(o.status)) {
      throw new EconomicsError(`Unknown order status: ${o.status}`, 'status');
    }
    counts[o.status] += 1;
    const price = o.price === undefined ? p.price : num(o.price, 'order.price', { min: 0 });
    if (o.status === 'delivered') {
      revenue += price;
      // Re-derive payment fee for this order's price.
      const fees = price * p.paymentFeePct + p.paymentFeeFixed;
      deliveredContribution += price - (p.productCost + p.shippingCost + p.packagingCost + fees + p.otherCosts);
    } else if (o.status === 'returned' || o.status === 'refused') {
      returnLosses += u.returnedLoss;
    }
  }
  const spend = num(adSpend, 'adSpend', { min: 0 });
  const netProfit = deliveredContribution - returnLosses - spend;
  const pipeline = counts.new + counts.confirmed + counts.shipped;
  const resolved = counts.delivered + counts.returned + counts.refused + counts.cancelled;
  return {
    counts,
    pipelineOrders: pipeline,
    resolvedOrders: resolved,
    realizedRevenue: round(revenue),
    realizedContribution: round(deliveredContribution),
    returnLosses: round(returnLosses),
    adSpend: round(spend),
    realizedNetProfit: round(netProfit),
    profitPerDeliveredOrder: counts.delivered > 0 ? round(netProfit / counts.delivered) : null,
    costPerDeliveredOrder: counts.delivered > 0 ? round(spend / counts.delivered) : null,
    costPerReturnedOrder: counts.returned + counts.refused > 0 ? round(spend / (counts.returned + counts.refused)) : null,
    note: pipeline > 0 ? `${pipeline} orders are still in the pipeline and are excluded from realized profit.` : null,
  };
}
