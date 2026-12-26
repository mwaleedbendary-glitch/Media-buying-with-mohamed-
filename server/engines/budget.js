// Budget allocation simulator. Pure functions. Advertising spend is kept separate from production/operational costs.

export const BUCKETS = ['testing', 'scaling', 'retargeting', 'creative_testing', 'reserve'];
export const PRESETS = {
  testing_heavy: { testing: 50, scaling: 10, retargeting: 15, creative_testing: 15, reserve: 10 },
  balanced: { testing: 30, scaling: 35, retargeting: 15, creative_testing: 10, reserve: 10 },
  scale_heavy: { testing: 15, scaling: 55, retargeting: 15, creative_testing: 5, reserve: 10 },
};

const r2 = (n) => (Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : null);
const num = (v, f, { min = 0, def } = {}) => {
  if (v === undefined || v === null || v === '') { if (def !== undefined) return def; throw new Error(`${f} is required`); }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min) throw new Error(`${f} must be a number >= ${min}`);
  return n;
};

export function simulateBudget(input) {
  const adBudget = num(input.adBudget, 'adBudget', { min: 0.000001 });
  const days = Math.max(1, Math.floor(num(input.days, 'days', { def: 30, min: 1 })));
  const production = num(input.productionCosts, 'productionCosts', { def: 0 });
  const operational = num(input.operationalCosts, 'operationalCosts', { def: 0 });
  const overall = input.overallBudget === undefined || input.overallBudget === null || input.overallBudget === '' ? null : num(input.overallBudget, 'overallBudget');

  const alloc = {};
  for (const b of BUCKETS) alloc[b] = num(input.allocations?.[b], `allocations.${b}`, { def: 0 });
  const total = BUCKETS.reduce((a, b) => a + alloc[b], 0);
  if (Math.abs(total - 100) > 0.01) throw new Error(`Allocations must add up to 100% (currently ${r2(total)}%).`);

  const warnings = [];
  const hasEcon = input.planningCpa > 0 && input.breakEvenCpa > 0;
  const planning = hasEcon ? Number(input.planningCpa) : null;
  const be = hasEcon ? Number(input.breakEvenCpa) : null;
  const evalSpend = input.targetCpa > 0 ? 3 * Number(input.targetCpa) : null;

  const buckets = BUCKETS.map((key) => {
    const amount = adBudget * alloc[key] / 100;
    return { key, pct: alloc[key], amount: r2(amount), dailyAmount: r2(amount / days) };
  });

  if (alloc.reserve < 5) warnings.push('Reserve is under 5%: there is no cushion for tracking problems, price changes or a failed test.');
  if (input.hasWinners === false && alloc.scaling > 0) warnings.push('There are no proven winners yet; the scaling budget is speculative. Consider moving it to testing.');
  const testing = buckets.find((b) => b.key === 'testing');
  if (evalSpend && alloc.testing > 0 && testing.amount < evalSpend) warnings.push(`The testing budget (${testing.amount}) is below the spend needed to judge even one ad set (${r2(evalSpend)}).`);
  const committed = adBudget + production + operational;
  if (overall !== null && committed > overall + 1e-9) {
    warnings.push(`Ad budget + production + operational costs (${r2(committed)}) exceed the overall budget (${r2(overall)}) by ${r2(committed - overall)}.`);
  }

  let outlook = null;
  if (hasEcon) {
    const spendable = adBudget * (100 - alloc.reserve) / 100;
    const scenario = (mult) => {
      const purchases = spendable / (planning * mult);
      const contribution = purchases * input.expectedContributionPerPurchase;
      return { assumedCpa: r2(planning * mult), purchases: r2(purchases), expectedNet: r2(contribution - spendable) };
    };
    outlook = {
      spendable: r2(spendable),
      note: 'Assumes every non-reserve dollar is spent at the assumed CPA with your funnel rates. Retargeting often converts better and testing worse, so this is only a rough envelope, not a forecast.',
      optimistic: scenario(0.8), planning: scenario(1), pessimistic: scenario(1.4),
      breakEvenCpa: r2(be),
    };
    if (outlook.pessimistic.expectedNet < 0) warnings.push('In the pessimistic case (CPA 40% above planning) this allocation loses money.');
  }

  return {
    adBudget: r2(adBudget), days,
    costs: { advertising: r2(adBudget), production: r2(production), operational: r2(operational), totalCommitment: r2(committed), overallBudget: overall === null ? null : r2(overall) },
    buckets, outlook, warnings,
  };
}
