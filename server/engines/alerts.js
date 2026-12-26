// Alert engine. Pure: evaluates ad-level daily rows against configurable thresholds.
import { summarize } from './performance.js';

export const DEFAULT_ALERT_SETTINGS = {
  cpaAbovePct: 0,        // alert when recent CPA exceeds target by more than this %
  roasBelow: null,       // null = use the product's break-even ROAS
  spendSpikePct: 50,     // latest day spend vs average of up to 7 prior days
  budgetUsedPct: 80,     // % of the client's monthly budget
  deteriorationPct: 25,  // recent window CPA vs previous window CPA
  frequencyMax: 3,
  windowDays: 3,
  staleDays: 3,
  minPurchasesForTrend: 3,
};

const SEV = { high: 0, medium: 1, low: 2 };
const r2 = (n, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d);

export function evaluateAlerts({ rows, ctx, breakEvenROAS = null, project = {}, budget = null, today = new Date().toISOString().slice(0, 10), settings = {} }) {
  const S = { ...DEFAULT_ALERT_SETTINGS, ...settings };
  const alerts = [];
  const add = (code, severity, message, details, scope = '') => alerts.push({ key: `${code}${scope}`, code, severity, message, details });
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const totalsAll = summarize(rows);

  // Tracking problems are independent of having data.
  if (project.tracking_status === 'broken') add('TRACKING_PROBLEM', 'high', 'Tracking is marked as broken in the project settings.', { tracking_status: project.tracking_status }, ':status');
  else if (project.tracking_status === 'partial') add('TRACKING_PROBLEM', 'medium', 'Tracking is only partially working.', { tracking_status: project.tracking_status }, ':status');
  if (project.pixel_status === 'not_installed' || project.capi_status === 'not_installed') {
    add('TRACKING_PROBLEM', 'high', 'Pixel or Conversion API is not installed.', { pixel: project.pixel_status, capi: project.capi_status }, ':install');
  }
  if (dates.length === 0) return finish(alerts);
  if (project.tracking_status === 'unknown' && totalsAll.spend > 0) {
    add('TRACKING_PROBLEM', 'low', 'Money is being spent but tracking has not been verified, so decisions stay at "not enough data".', { spend: totalsAll.spend }, ':unverified');
  }

  const last = dates[dates.length - 1];
  const N = S.windowDays;
  const recentDates = dates.slice(-N);
  const priorDates = dates.slice(-2 * N, -N);
  const inSet = (set) => rows.filter((r) => set.includes(r.date));
  const recent = summarize(inSet(recentDates));
  const prior = priorDates.length === N ? summarize(inSet(priorDates)) : null;
  const lastDay = summarize(rows.filter((r) => r.date === last));
  const priorDays = dates.slice(-8, -1);

  if (ctx) {
    if (recent.purchases >= 1 && recent.spend >= ctx.targetCPA && recent.cpa > ctx.targetCPA * (1 + S.cpaAbovePct / 100)) {
      add('CPA_ABOVE_TARGET', recent.cpa > ctx.breakEvenCPA ? 'high' : 'medium',
        `CPA over the last ${recentDates.length} day(s) is ${recent.cpa}, above the target ${ctx.targetCPA}${recent.cpa > ctx.breakEvenCPA ? ` and break-even ${ctx.breakEvenCPA}` : ''}.`,
        { cpa: recent.cpa, targetCPA: ctx.targetCPA, breakEvenCPA: ctx.breakEvenCPA, spend: recent.spend, purchases: recent.purchases });
    }
    if (recent.spend >= 3 * ctx.targetCPA && recent.purchases === 0 && ctx.trackingVerified !== false) {
      add('TRACKING_PROBLEM', 'high', `Spent ${recent.spend} in the last ${recentDates.length} day(s) with zero purchases: check tracking and the offer.`, { spend: recent.spend }, ':nopurchase');
    }
  }
  const roasLine = S.roasBelow ?? breakEvenROAS;
  if (roasLine && recent.roas !== null && recent.spend >= (ctx?.targetCPA ?? 0) && recent.roas < roasLine) {
    add('ROAS_BELOW_TARGET', 'medium', `Platform ROAS over the last ${recentDates.length} day(s) is ${recent.roas}, below ${r2(roasLine)}.`, { roas: recent.roas, threshold: r2(roasLine) });
  }
  if (priorDays.length >= 3) {
    const mean = priorDays.reduce((a, d) => a + summarize(rows.filter((r) => r.date === d)).spend, 0) / priorDays.length;
    if (mean > 0 && lastDay.spend > mean * (1 + S.spendSpikePct / 100)) {
      add('ABNORMAL_SPEND', 'medium', `Spend on ${last} (${lastDay.spend}) is ${r2((lastDay.spend / mean - 1) * 100, 0)}% above the recent daily average (${r2(mean)}).`, { lastDay: lastDay.spend, average: r2(mean) }, `:${last}`);
    }
    if (mean > 0 && lastDay.spend < mean * 0.3) {
      add('DELIVERY_PROBLEM', 'medium', `Spend on ${last} (${lastDay.spend}) fell below 30% of the recent daily average (${r2(mean)}): delivery may have stopped.`, { lastDay: lastDay.spend, average: r2(mean) }, `:${last}`);
    }
  }
  if (prior && prior.purchases >= S.minPurchasesForTrend && recent.purchases >= S.minPurchasesForTrend && prior.cpa && recent.cpa > prior.cpa * (1 + S.deteriorationPct / 100)) {
    add('PERFORMANCE_DETERIORATION', 'medium', `CPA rose ${r2((recent.cpa / prior.cpa - 1) * 100, 0)}% (${prior.cpa} to ${recent.cpa}) versus the previous ${N} days.`, { previousCpa: prior.cpa, recentCpa: recent.cpa });
  }
  if (lastDay.reach > 0 && lastDay.frequencyApprox > S.frequencyMax) {
    add('HIGH_FREQUENCY', 'medium', `Frequency on ${last} is ${lastDay.frequencyApprox} (limit ${S.frequencyMax}).`, { frequency: lastDay.frequencyApprox }, `:${last}`);
  }
  const days = Math.round((Date.parse(today) - Date.parse(last)) / 86400000);
  if (days > S.staleDays) add('DELIVERY_PROBLEM', 'low', `The latest data is from ${last} (${days} days ago): import or sync fresh data before acting.`, { lastDate: last, daysOld: days }, ':stale');

  if (budget && budget.monthBudget > 0) {
    const pct = (budget.monthSpend / budget.monthBudget) * 100;
    if (pct >= S.budgetUsedPct) {
      const daily = budget.daysElapsed > 0 ? budget.monthSpend / budget.daysElapsed : 0;
      const daysLeft = daily > 0 ? Math.max(0, Math.floor((budget.monthBudget - budget.monthSpend) / daily)) : null;
      add('BUDGET_EXHAUSTION', pct >= 100 ? 'high' : 'medium',
        `${r2(pct, 1)}% of the monthly budget is used${daysLeft !== null ? `; at the current pace it lasts about ${daysLeft} more day(s)` : ''}.`,
        { monthSpend: r2(budget.monthSpend), monthBudget: budget.monthBudget, pct: r2(pct, 1), daysLeft }, `:${budget.month}`);
    }
  }
  return finish(alerts);
}
const finish = (alerts) => alerts.sort((a, b) => SEV[a.severity] - SEV[b.severity]);
