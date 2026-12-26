// Scaling engine. Pure functions, no I/O. Inputs are already-aggregated performance rows (see performance.js)
// whose `decision` came from decidePerformance, so "winner" always means: enough data, >= 3 days, profitable.

export const SCALING_ASSUMPTIONS = {
  horizonDays: 7,
  // Scenario presets. cpaInflation is an ASSUMED CPA worsening when budget rises; it is not a prediction.
  scenarios: [
    { key: 'conservative', increasePct: 20, cpaInflation: 1.05 },
    { key: 'moderate', increasePct: 50, cpaInflation: 1.15 },
    { key: 'aggressive', increasePct: 100, cpaInflation: 1.35 },
  ],
  largeJumpPct: 50,              // jumps above this are flagged as more likely to disturb delivery
  variationsPerWinner: 2,
  frequencyHigh: 3,
};

const r2 = (n, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d);
const brief = (r) => ({
  name: r.name, spend: r.spend, purchases: r.purchases, cpa: r.cpa, roas: r.roas, days: r.days,
  estimatedNetProfit: r.estimatedNetProfit ?? null, decision: r.decision?.decision ?? null,
});

// ---- A. winners -------------------------------------------------------------------------------
export function identifyWinners({ adSetRows = [], adRows = [], campaignRows = [] }, ctx) {
  const by = (rows, pred) => rows.filter(pred).map(brief);
  const isScale = (r) => r.decision?.decision === 'SCALE';
  const watch = (r) => r.decision?.decision === 'CONTINUE_TESTING' && r.cpa !== null && r.cpa <= ctx.targetCPA;
  const losing = (r) => ['STOP', 'PAUSE'].includes(r.decision?.decision);
  const profitableAds = adRows.filter((r) => (r.estimatedNetProfit ?? 0) > 0)
    .sort((a, b) => b.estimatedNetProfit - a.estimatedNetProfit).slice(0, 3).map(brief);
  return {
    winningCampaigns: by(campaignRows, isScale),
    winningAdSets: by(adSetRows, isScale),
    winningAds: by(adRows, isScale),
    mostProfitableAds: profitableAds,
    watchList: by(adSetRows, watch).concat(by(adRows, watch)),
    underperformers: by(adSetRows, losing),
    notAvailable: ['Profitable audiences and best-performing angles need audience/creative breakdowns (Meta API, Phase 6) or creative tags (creative library).'],
  };
}

// ---- B. methods -------------------------------------------------------------------------------
export function recommendMethods(w, facts = {}, A = SCALING_ASSUMPTIONS) {
  const hasWinner = w.winningAdSets.length + w.winningAds.length + w.winningCampaigns.length > 0;
  const headroom = facts.dailyLimit && facts.currentDaily ? facts.dailyLimit > facts.currentDaily * 1.2 : true;
  const fatigue = facts.maxFrequency !== undefined && facts.maxFrequency > A.frequencyHigh;
  const fragmented = (facts.underfundedAdSets ?? 0) >= 3;
  const m = (method, recommended, why, advantages, risks) => ({ method, recommended, why, advantages, risks });
  const none = 'No proven winner yet: scaling anything now would be guessing.';
  return [
    m('vertical', hasWinner && headroom,
      !hasWinner ? none : headroom ? 'A winner exists and there is room under the daily limit.' : 'Daily budget limit leaves no room to raise budgets.',
      ['Simplest; keeps the learned delivery', 'Fastest way to add profit from a proven ad set'],
      ['CPA usually rises as budget rises', 'Big jumps may disturb delivery; raise in steps']),
    m('horizontal', w.winningAdSets.length >= 2 || (hasWinner && !headroom),
      w.winningAdSets.length >= 2 ? 'Several ad sets win: duplicate the structure into new audiences/markets.' : !headroom ? 'Vertical room is exhausted, so add new audience pools.' : 'Not justified with fewer than two winning ad sets.',
      ['Finds new pools of buyers', 'Spreads risk across audiences'],
      ['Splits budget thinner', 'Overlapping audiences compete with each other']),
    m('creative', w.winningAds.length >= 1,
      w.winningAds.length >= 1 ? 'A winning ad exists: build variations of its hook/angle/format.' : 'Needs at least one winning ad to derive variations from.',
      ['Protects against fatigue', 'Compounds what already works'],
      ['Variations of a winner can also fail', 'Needs production time/cost']),
    m('audience_expansion', hasWinner && (fatigue || !headroom),
      !hasWinner ? none : fatigue ? 'Frequency is high: the current audience is saturating.' : !headroom ? 'Budget is capped, so widen the audience before adding spend.' : 'Current audience is not showing saturation; expand later.',
      ['More reach for the same creative'], ['Broader audiences can lower relevance and raise CPA']),
    m('consolidation', fragmented,
      fragmented ? `${facts.underfundedAdSets} ad sets each get less than a day's worth of learning budget: merge them.` : 'Structure is not fragmented.',
      ['Concentrates budget so each ad set can learn'], ['Loses the ability to isolate audience results']),
  ];
}

// ---- D. budget scenarios ----------------------------------------------------------------------
export function scalingScenarios(input, A = SCALING_ASSUMPTIONS) {
  const { currentDaily, observedCpa, targetCPA, breakEvenCPA, expectedRevenuePerPurchase, expectedContributionPerPurchase } = input;
  if (!(currentDaily > 0) || !(observedCpa > 0)) throw new Error('currentDaily and observedCpa must be greater than 0');
  const out = [];
  for (const s of A.scenarios) {
    let newDaily = currentDaily * (1 + s.increasePct / 100);
    const warnings = [];
    if (input.dailyLimit > 0 && newDaily > input.dailyLimit) {
      newDaily = input.dailyLimit;
      warnings.push(`Capped at the client's daily limit (${r2(input.dailyLimit)}).`);
    }
    let spend = newDaily * A.horizonDays;
    if (input.remainingBudget !== undefined && input.remainingBudget !== null && spend > input.remainingBudget) {
      warnings.push(`Expected ${A.horizonDays}-day spend (${r2(spend)}) exceeds the remaining approved budget (${r2(input.remainingBudget)}).`);
    }
    const increasePct = (newDaily / currentDaily - 1) * 100;
    if (increasePct > A.largeJumpPct) warnings.push('Large budget jump: more likely to disturb delivery. Consider doing it in steps.');
    const expectedCpa = observedCpa * s.cpaInflation;
    const purchases = spend / expectedCpa;
    const profit = purchases * expectedContributionPerPurchase - spend;
    const risk = expectedCpa > breakEvenCPA ? 'high' : (expectedCpa > targetCPA || increasePct > A.largeJumpPct) ? 'medium' : 'low';
    out.push({
      key: s.key,
      currentDailyBudget: r2(currentDaily),
      recommendedDailyBudget: r2(newDaily),
      increasePct: r2(increasePct, 1),
      weeklyBudget: r2(newDaily * 7),
      expectedSpend: r2(spend),
      assumedCpa: r2(expectedCpa),
      targetCPA: r2(targetCPA),
      expectedPurchases: r2(purchases, 1),
      expectedRevenue: r2(purchases * expectedRevenuePerPurchase),
      expectedProfit: r2(profit),
      riskLevel: risk,
      assumption: `Assumes CPA worsens by ${r2((s.cpaInflation - 1) * 100, 0)}% versus today (${r2(observedCpa)}). Not a prediction or guarantee.`,
      warnings,
    });
  }
  return out;
}

// ---- C. structure + how to build it -----------------------------------------------------------
export function buildScalingStructure({ productName, winners, scenario, retargeting = true }, A = SCALING_ASSUMPTIONS) {
  const winnerAds = winners.winningAds.length ? winners.winningAds : winners.mostProfitableAds;
  const dailyScale = scenario.recommendedDailyBudget;
  const prospectDaily = retargeting ? r2(dailyScale * 0.85) : dailyScale;
  const retargetDaily = retargeting ? r2(dailyScale - prospectDaily) : 0;
  const campaigns = [{
    name: `${productName} | SCALE | Prospecting | CBO`,
    objective: 'Sales (purchase conversion event)',
    budgetStrategy: 'CBO',
    dailyBudget: prospectDaily,
    adSets: [
      { name: 'Broad (proven angle)', audience: 'Broad targeting; the winning audience is unknown until breakdowns are available', ads: winnerAds.map((a) => a.name) },
      ...(winners.winningAdSets.length >= 2 ? [{ name: 'Second winning ad set duplicate', audience: 'Duplicate of another winning ad set to compare', ads: winnerAds.map((a) => a.name) }] : []),
    ],
    newCreativeVariations: winnerAds.length * A.variationsPerWinner,
    exclusions: ['Purchasers (last 180 days)', 'Existing customers list if available'],
  }];
  if (retargeting) {
    campaigns.push({
      name: `${productName} | SCALE | Retargeting | ABO`,
      objective: 'Sales (purchase conversion event)',
      budgetStrategy: 'ABO',
      dailyBudget: retargetDaily,
      adSets: [{ name: 'Engaged / cart (last 14-30 days)', audience: 'Product viewers, add-to-cart, checkout initiators', ads: winnerAds.map((a) => a.name) }],
      newCreativeVariations: 0,
      exclusions: ['Purchasers (last 180 days)'],
    });
  }
  return {
    campaigns,
    steps: [
      'Open Ads Manager and create the prospecting campaign: objective Sales, conversion event Purchase.',
      `Turn on Advantage campaign budget (CBO) and set the daily budget to ${prospectDaily}.`,
      'Create the ad set(s) listed, targeting broad, and add the exclusions shown (purchasers in the last 180 days).',
      'Duplicate each winning ad into the ad set (keep the post ID/engagement when the option is offered) and add the planned new variations as new ads.',
      ...(retargeting ? [`Create the retargeting campaign (ABO) with daily budget ${retargetDaily}, and exclude purchasers.`] : []),
      'Leave the original winning campaign running unchanged; scale by adding this structure and/or raising budgets in steps.',
      'Record this plan in the decision log and review on the schedule below.',
    ],
    note: 'These are instructions to build manually. This platform does not create or modify campaigns (write access to the ad account is not implemented).',
  };
}

// ---- E. monitoring ----------------------------------------------------------------------------
export function monitoringPlan({ targetCPA, breakEvenCPA, evalSpendMultiple = 3 }, A = SCALING_ASSUMPTIONS) {
  const ev = r2(evalSpendMultiple * targetCPA);
  return {
    frequency: 'Check delivery and spend daily; make budget decisions only every 3 days.',
    reviewPeriod: `Review each scaled item after every 3 full days or ${ev} of new spend, whichever comes later.`,
    thresholds: { targetCPA: r2(targetCPA), breakEvenCPA: r2(breakEvenCPA) },
    increaseConditions: `Raise budget (steps of 20%) only if CPA stayed <= ${r2(targetCPA)} for 3 consecutive days with purchases each day.`,
    reduceConditions: `Reduce budget by 20-30% if CPA is above ${r2(targetCPA)} but below ${r2(breakEvenCPA)} for 3 days, or immediately halve it if CPA exceeds ${r2(breakEvenCPA)} for 2 days after ${ev} of spend.`,
    fatigueSignals: [`Frequency above ${A.frequencyHigh} (single-period view)`, 'CTR falling for 3+ days while spend is steady', 'CPA rising for 3+ days with no change in tracking or offer'],
    stopConditions: [`CPA above break-even (${r2(breakEvenCPA)}) for 3 consecutive days after ${ev} of spend`, 'Tracking breaks or purchases stop recording (pause and fix before judging)', 'Stock or delivery rate collapses'],
    caution: 'Never scale on a single good day.',
  };
}

// ---- orchestration ----------------------------------------------------------------------------
export function buildScalingPlan(input, A = SCALING_ASSUMPTIONS) {
  const { productName, ctx, econ } = input;
  const winners = identifyWinners(input, ctx);
  const winnerSets = winners.winningAdSets.length ? winners.winningAdSets : winners.winningCampaigns;
  const hasWinners = winners.winningAdSets.length + winners.winningAds.length + winners.winningCampaigns.length > 0;
  const facts = {
    dailyLimit: input.dailyLimit, currentDaily: input.currentDaily, maxFrequency: input.maxFrequency,
    underfundedAdSets: (input.adSetRows ?? []).filter((r) => r.days > 0 && r.spend / r.days < ctx.targetCPA).length,
  };

  // Current daily spend: user override, else the winners' average daily spend.
  let currentDaily = input.currentDaily;
  let currentDailySource = 'provided';
  if (!(currentDaily > 0) && winnerSets.length) {
    const spend = winnerSets.reduce((a, b) => a + b.spend, 0);
    const days = Math.max(...winnerSets.map((x) => x.days || 1));
    currentDaily = spend / days;
    currentDailySource = `average daily spend of the winning item(s) over ${days} day(s)`;
  }
  facts.currentDaily = currentDaily;
  const methods = recommendMethods(winners, facts, A);

  if (!hasWinners) {
    return {
      hasWinners: false,
      reason: 'No item has passed the scaling criteria (enough data, at least 3 days, CPA within target with confidence, positive estimated profit).',
      nextAction: 'Keep testing. Do not scale yet.',
      winners, methods, assumptions: A,
    };
  }
  const observedCpa = winnerSets.length
    ? winnerSets.reduce((a, b) => a + b.spend, 0) / Math.max(1, winnerSets.reduce((a, b) => a + b.purchases, 0))
    : ctx.targetCPA;
  const scenarios = scalingScenarios({
    currentDaily, observedCpa, targetCPA: ctx.targetCPA, breakEvenCPA: ctx.breakEvenCPA,
    expectedRevenuePerPurchase: econ.expectedRevenuePerPurchase, expectedContributionPerPurchase: econ.expectedContributionPerPurchase,
    dailyLimit: input.dailyLimit, remainingBudget: input.remainingBudget,
  }, A);
  const chosen = scenarios.find((s) => s.key === 'moderate') ?? scenarios[0];
  return {
    hasWinners: true,
    winners, methods,
    current: { dailyBudget: r2(currentDaily), source: currentDailySource, observedCpa: r2(observedCpa) },
    scenarios,
    structure: buildScalingStructure({ productName, winners, scenario: scenarios.find((s) => s.key === 'conservative') ?? chosen, retargeting: input.retargeting !== false }, A),
    structureBasedOn: 'conservative',
    monitoring: monitoringPlan({ targetCPA: ctx.targetCPA, breakEvenCPA: ctx.breakEvenCPA }, A),
    assumptions: A,
    disclaimer: 'Scenario CPAs are assumptions, not forecasts. Future CPA and ROAS are not guaranteed.',
  };
}
