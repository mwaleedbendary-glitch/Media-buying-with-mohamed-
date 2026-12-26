// Campaign testing engine. Pure functions, no I/O.
// Every threshold is a named, documented ASSUMPTION returned in the output so the user can see and override it.

export const DEFAULT_ASSUMPTIONS = {
  minDailyPurchasesPerAdSet: 1,   // an ad set's daily budget must buy >= this many purchases at the planning CPA
  evalSpendMultiple: 3,           // an item needs spend >= this x target CPA before it can be judged
  minDays: 3,
  maxDays: 14,
  maxAdSets: 8,
  maxAdsPerAdSet: 5,
  confidenceZ: 1.28,              // one-sided 90% bound on CPA (Poisson: relative error ~ 1/sqrt(purchases))
  minPurchasesForWinner: 5,
  cpaRangeLow: 0.75,              // optimistic / pessimistic CPA multipliers for purchase forecast range
  cpaRangeHigh: 1.5,
};

const round = (n, d = 2) => (Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d : n);
const pos = (v, f) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${f} must be a number greater than 0`);
  return n;
};

export function buildTestingPlan(input, overrides = {}) {
  const A = { ...DEFAULT_ASSUMPTIONS, ...overrides };
  const testingBudget = pos(input.testingBudget, 'testingBudget');
  const dailyLimit = pos(input.dailyBudgetLimit, 'dailyBudgetLimit');
  const targetCPA = pos(input.targetCPA, 'targetCPA');
  const breakEvenCPA = pos(input.breakEvenCPA, 'breakEvenCPA');
  const creatives = Math.max(1, Math.floor(Number(input.creativeCount) || 1));
  const previousCPA = input.previousCPA > 0 ? Number(input.previousCPA) : null;
  // Plan on the more pessimistic of target and history so a small budget is not over-spread.
  const planningCPA = previousCPA ? Math.max(targetCPA, previousCPA) : targetCPA;

  const minDailyPerAdSet = planningCPA * A.minDailyPurchasesPerAdSet;
  const evalSpend = A.evalSpendMultiple * targetCPA;
  const notes = [];

  if (breakEvenCPA < targetCPA) notes.push('Target CPA is above break-even CPA; the plan is not profitable even at target.');
  if (previousCPA && previousCPA > targetCPA) notes.push(`Previous CPA (${round(previousCPA)}) is above target; planning uses the higher figure.`);

  // Desired ad sets: one per creative group, capped. Reduce until budget AND daily limit allow it.
  const desired = Math.min(A.maxAdSets, Math.max(1, Math.ceil(creatives / A.maxAdsPerAdSet) + (creatives > 1 ? 1 : 0)));
  let chosen = null;
  for (let n = desired; n >= 1; n--) {
    const daily = minDailyPerAdSet;
    if (n * daily > dailyLimit + 1e-9) continue;
    const days = Math.min(A.maxDays, Math.max(A.minDays, Math.ceil(evalSpend / daily)));
    const total = n * daily * days;
    if (total <= testingBudget + 1e-9) { chosen = { n, daily, days, total }; break; }
  }

  if (!chosen) {
    const minDays = A.minDays;
    return {
      feasible: false,
      assumptions: A,
      planningCPA: round(planningCPA),
      reason: 'The budget cannot fund even one ad set long enough to reach a judgeable spend.',
      minimumRequired: {
        dailyBudget: round(minDailyPerAdSet),
        totalBudget: round(minDailyPerAdSet * Math.min(A.maxDays, Math.max(minDays, Math.ceil(evalSpend / minDailyPerAdSet)))),
      },
      recommendation: 'Increase the testing budget / daily limit, lower the CPA by improving the offer, or test a higher-funnel event first.',
      notes,
    };
  }

  const { n: adSets, daily: dailyPerAdSet, days } = chosen;
  const adsPerAdSet = Math.min(A.maxAdsPerAdSet, Math.ceil(creatives / adSets));
  const adsTested = Math.min(creatives, adSets * adsPerAdSet);
  if (adsTested < creatives) notes.push(`${creatives - adsTested} creatives do not fit this budget; queue them for the next round.`);
  if (adSets < desired) notes.push(`Reduced from ${desired} to ${adSets} ad sets so each gets enough daily budget to learn.`);

  const dailyTotal = adSets * dailyPerAdSet;
  const totalSpend = dailyTotal * days;
  const abo = adSets <= 3 || dailyTotal < 10 * planningCPA;
  const structure = {
    campaigns: 1,
    adSets,
    adsPerAdSet,
    objective: 'sales (purchase conversion event)',
    budgetType: abo ? 'ABO' : 'CBO',
    budgetTypeReason: abo
      ? 'Few ad sets / modest daily spend: ABO gives every ad set guaranteed spend so each gets a fair test.'
      : 'Enough ad sets and daily spend for the platform to allocate toward better performers (CBO).',
    targeting: adSets <= 3 ? 'broad' : 'broad + interest split',
    targetingReason: adSets <= 3
      ? 'With this few ad sets, splitting audiences would starve each one; start broad and let the creative do the targeting.'
      : 'Enough ad sets to dedicate one to broad and the rest to distinct interest groups.',
  };

  const expectedPurchases = {
    low: round(totalSpend / (planningCPA * A.cpaRangeHigh), 1),
    mid: round(totalSpend / planningCPA, 1),
    high: round(totalSpend / (planningCPA * A.cpaRangeLow), 1),
    note: 'Range uses assumed CPA multipliers; it is a planning aid, not a prediction.',
  };

  const review = [
    { day: 1, check: 'Delivery started, tracking events firing (purchases recorded), no disapproved ads. No performance decisions.' },
    { day: Math.min(days, 3), check: 'First read: flag items that have reached the evaluation spend; stop only with verified tracking.' },
    { day: Math.max(1, Math.ceil(days / 2)), check: 'Mid-test review using the decision rules below.' },
    { day: days, check: 'Final review: pick winners / extend / stop. Record decisions in the log.' },
  ].filter((r, i, a) => a.findIndex((x) => x.day === r.day) === i).sort((a, b) => a.day - b.day);

  return {
    feasible: true,
    assumptions: A,
    planningCPA: round(planningCPA),
    structure,
    budget: {
      dailyPerAdSet: round(dailyPerAdSet),
      dailyTotal: round(dailyTotal),
      totalTestingBudget: round(totalSpend),
      approvedBudget: round(testingBudget),
      unspentReserve: round(testingBudget - totalSpend),
      perCampaign: round(totalSpend),
      perAdSet: round(dailyPerAdSet * days),
      budgetForInitialLearning: round(evalSpend * adSets),
      withinApprovedBudget: totalSpend <= testingBudget + 1e-9,
      withinDailyLimit: dailyTotal <= dailyLimit + 1e-9,
    },
    duration: {
      initialDays: days,
      reasoning: `Each ad set spends ${round(dailyPerAdSet)}/day; judging needs ~${round(evalSpend)} spend (${A.evalSpendMultiple} x target CPA), clamped to ${A.minDays}-${A.maxDays} days.`,
      reviewSchedule: review,
      minimumEvaluation: `An ad set/ad needs spend >= ${round(evalSpend)} (or >= 3 purchases) before a stop/scale decision.`,
      extension: `Extend (up to ${A.maxDays} days total) when items are inconclusive: spend >= ${round(evalSpend)} but under ${A.minPurchasesForWinner} purchases with CPA near target.`,
      stop: `Stop an item at spend >= ${round(evalSpend)} with 0 purchases (tracking verified), or when its CPA is confidently above break-even (${round(breakEvenCPA)}).`,
    },
    risk: {
      maxLoss: round(totalSpend),
      expectedNetAtPlanningCPA: round(expectedPurchases.mid * (breakEvenCPA - planningCPA)),
      note: 'Maximum loss is the full testing spend. Expected net assumes CPA equals the planning CPA and the funnel rates you entered.',
    },
    expectedPurchases,
    decisionRules: decisionRuleText({ targetCPA, breakEvenCPA, evalSpend, A }),
    notes,
  };
}

function decisionRuleText({ targetCPA, breakEvenCPA, evalSpend, A }) {
  return {
    potentialWinner: `Spend >= ${round(evalSpend)}, >= ${A.minPurchasesForWinner} purchases, CPA <= ${round(targetCPA)}, and the 90% upper bound of CPA <= break-even ${round(breakEvenCPA)}.`,
    continueTesting: `Below evaluation spend, or CPA at/below target without enough purchases to be confident.`,
    optimize: `Evaluated, CPA between target ${round(targetCPA)} and break-even ${round(breakEvenCPA)}: fix creative/funnel before spending more.`,
    pause: `Evaluated, CPA above break-even ${round(breakEvenCPA)} but not yet confidently so.`,
    stop: `Evaluated with 0 purchases (tracking verified), or the 90% lower bound of CPA is above break-even.`,
    insufficientData: 'Tracking unverified, or spend below evaluation spend: "Not enough data to make a reliable decision."',
  };
}

// Decision for one tested item (ad set / ad). Never judges on a single metric or on unverified tracking.
export function evaluateTestItem(item, ctx, overrides = {}) {
  const A = { ...DEFAULT_ASSUMPTIONS, ...overrides };
  const targetCPA = pos(ctx.targetCPA, 'targetCPA');
  const breakEvenCPA = pos(ctx.breakEvenCPA, 'breakEvenCPA');
  const spend = Number(item.spend) || 0;
  const purchases = Math.max(0, Math.floor(Number(item.purchases) || 0));
  const evalSpend = A.evalSpendMultiple * targetCPA;
  const cpa = purchases > 0 ? spend / purchases : null;
  const metrics = {
    spend: round(spend), purchases, cpa: cpa === null ? null : round(cpa),
    evaluationSpend: round(evalSpend), spendVsEvaluation: round(spend / evalSpend, 2),
    targetCPA: round(targetCPA), breakEvenCPA: round(breakEvenCPA),
  };
  if (purchases > 0) {
    const rel = A.confidenceZ / Math.sqrt(purchases);
    metrics.cpaUpper90 = round(cpa * (1 + rel));
    metrics.cpaLower90 = round(cpa * Math.max(0, 1 - rel));
  }
  const out = (decision, reason, confidence, nextAction, risk) => ({
    decision, reason, supportingMetrics: metrics, confidence, nextAction, risk,
    financialImpact: cpa === null
      ? `Spent ${round(spend)} with no purchases recorded.`
      : `At CPA ${round(cpa)} each purchase ${cpa <= breakEvenCPA ? 'earns' : 'loses'} about ${round(Math.abs(breakEvenCPA - cpa))} before other costs vs break-even.`,
  });

  if (ctx.trackingVerified === false) {
    return out('INSUFFICIENT_DATA', 'Not enough data to make a reliable decision. Conversion tracking is not verified, so zero or low purchases may be a tracking problem.', 'none',
      'Verify pixel/Conversion API events before judging.', 'Stopping on broken tracking could kill a good ad.');
  }
  const enoughSpend = spend >= evalSpend;
  if (!enoughSpend && purchases < 3) {
    return out('INSUFFICIENT_DATA', `Not enough data to make a reliable decision. Spend ${round(spend)} is below the evaluation spend ${round(evalSpend)} and there are only ${purchases} purchases.`, 'none',
      'Keep running until the evaluation spend is reached.', 'Low: nothing decided yet.');
  }
  if (purchases === 0) {
    return out('STOP', `Spent ${round(spend)} (>= ${A.evalSpendMultiple} x target CPA) with zero purchases and verified tracking.`, 'medium',
      'Stop this item; review hook, offer and landing page before reusing the idea.', 'Continuing risks burning budget with no evidence of demand.');
  }
  const lower = metrics.cpaLower90;
  const upper = metrics.cpaUpper90;
  const conf = purchases >= 10 ? 'high' : purchases >= 5 ? 'medium' : 'low';
  if (purchases >= 3 && lower > breakEvenCPA) {
    return out('STOP', `CPA ${round(cpa)} is above break-even ${round(breakEvenCPA)} and even the optimistic 90% bound (${lower}) stays above it.`, conf,
      'Stop and reallocate budget to better performers.', 'Each additional purchase is a confident loss.');
  }
  if (purchases >= A.minPurchasesForWinner && enoughSpend && cpa <= targetCPA && upper <= breakEvenCPA) {
    return out('POTENTIAL_WINNER', `CPA ${round(cpa)} <= target ${round(targetCPA)} with ${purchases} purchases; even the pessimistic 90% bound (${upper}) is within break-even.`, conf,
      'Promote to the scaling plan: confirm over the next review before large budget increases.', 'Early results can regress; do not scale on one day of data.');
  }
  if (enoughSpend && cpa > breakEvenCPA) {
    return out('PAUSE', `CPA ${round(cpa)} is above break-even ${round(breakEvenCPA)}, but ${purchases} purchases is not enough to be confident it will stay there.`, 'low',
      'Pause and diagnose the funnel; resume with a changed creative/offer or stop at the next review.', 'Moderate: spending above break-even.');
  }
  if (enoughSpend && cpa > targetCPA) {
    return out('OPTIMIZE', `CPA ${round(cpa)} is between target ${round(targetCPA)} and break-even ${round(breakEvenCPA)}: profitable but short of the margin goal.`, conf,
      'Improve creative/landing page/offer before adding spend.', 'Low to moderate: thin margin.');
  }
  return out('CONTINUE_TESTING', `CPA ${round(cpa)} looks acceptable but ${purchases} purchases (or spend ${round(spend)}) is not yet enough to call it a winner.`, conf,
    'Keep running; re-evaluate at the next scheduled review.', 'Low.');
}
