// Report builder. Pure: takes already-computed rows/decisions/alerts and assembles the 11 report sections.
import { summarize, aggregate, dailySeries } from './performance.js';

const r2 = (n, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d);
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => iso(new Date(Date.parse(s) + n * 86400000));

// anchor = latest date with data. daily = that day; weekly = 7 days ending there; monthly = 30 days; custom = given range.
export function resolvePeriod(kind, anchor, from, to) {
  if (kind === 'custom') {
    if (!from || !to) throw new Error('A custom report needs both from and to dates.');
    if (to < from) throw new Error('"to" must not be before "from".');
    return { kind, from, to };
  }
  const end = to || anchor;
  if (!end) throw new Error('There is no data to anchor the report period.');
  const len = { daily: 1, weekly: 7, monthly: 30 }[kind];
  if (!len) throw new Error(`Unknown report kind: ${kind}`);
  return { kind, from: addDays(end, -(len - 1)), to: end };
}

const T = {
  en: {
    head: (p, c) => `Between ${p.from} and ${p.to} the account spent ${c.spend} ${c.cur}${c.purchases ? ` for ${c.purchases} purchases (CPA ${c.cpa})` : ' with no purchases recorded'}.`,
    profit: (c) => c.profit === null ? 'Profit could not be estimated (no product economics).' : `Estimated net profit after cancellations and returns: ${c.profit} ${c.cur} (${c.profit >= 0 ? 'profitable' : 'loss-making'}).`,
    best: (n, v) => `Best campaign by ROAS: ${n} (${v}).`, worst: (n, v) => `Weakest campaign by ROAS: ${n} (${v}).`,
    nodata: 'There is no performance data in this period.', problems: (n) => `${n} problem(s) need attention.`, none: 'No problems were flagged.',
    next: { fixTracking: 'Verify tracking before judging any campaign.', alerts: 'Resolve the open alerts first.', scale: (n) => `Plan gradual scaling for: ${n}.`, stop: (n) => `Pause or stop: ${n}.`, keep: 'Keep testing; there is not yet enough data for confident decisions.', refresh: 'Import or sync fresh data.' },
  },
  ar: {
    head: (p, c) => `بين ${p.from} و${p.to} أنفق الحساب ${c.spend} ${c.cur}${c.purchases ? ` مقابل ${c.purchases} عملية شراء (CPA ${c.cpa})` : ' دون تسجيل أي عملية شراء'}.`,
    profit: (c) => c.profit === null ? 'تعذّر تقدير الربح (لا توجد اقتصاديات منتج).' : `صافي الربح المقدّر بعد الإلغاءات والمرتجعات: ${c.profit} ${c.cur} (${c.profit >= 0 ? 'مربح' : 'خاسر'}).`,
    best: (n, v) => `أفضل حملة من حيث ROAS: ${n} (${v}).`, worst: (n, v) => `أضعف حملة من حيث ROAS: ${n} (${v}).`,
    nodata: 'لا توجد بيانات أداء في هذه الفترة.', problems: (n) => `${n} مشكلة تحتاج إلى انتباه.`, none: 'لم تُرصد مشكلات.',
    next: { fixTracking: 'تحقّق من التتبع قبل الحكم على أي حملة.', alerts: 'عالج التنبيهات المفتوحة أولًا.', scale: (n) => `خطّط لتوسّع تدريجي لـ: ${n}.`, stop: (n) => `أوقف أو علّق: ${n}.`, keep: 'واصل الاختبار؛ لا توجد بيانات كافية بعد لقرارات واثقة.', refresh: 'استورد بيانات جديدة أو زامنها.' },
  },
};

export function buildReport({ lang = 'en', period, currency, rows, enrichRows, totalsEnriched, thresholds, alerts = [], decisions = [], trackingVerified, product, project, client }) {
  const L = T[lang] ?? T.en;
  const inRange = rows.filter((r) => r.date >= period.from && r.date <= period.to);
  const hasData = inRange.length > 0;
  const totals = totalsEnriched(summarize(inRange));
  const campaigns = enrichRows(aggregate(inRange, 'campaign'));
  const adsets = enrichRows(aggregate(inRange, 'adset'));
  const ads = enrichRows(aggregate(inRange, 'ad'));
  const series = dailySeries(inRange);

  const problems = [];
  const seen = new Set();
  for (const c of campaigns) {
    for (const i of c.diagnostics?.issues ?? []) {
      const k = `${c.name}|${i.code}`;
      if (!seen.has(k)) { seen.add(k); problems.push({ scope: c.name, code: i.code, severity: i.severity, observed: i.observed, possibleCauses: i.possibleCauses, investigation: i.investigation, suggestedAction: i.suggestedAction }); }
    }
  }
  for (const a of alerts) problems.push({ scope: 'alert', code: a.code, severity: a.severity, observed: a.message, possibleCauses: [], investigation: '', suggestedAction: '' });

  const recommendations = campaigns.filter((c) => c.decision).map((c) => ({ campaign: c.name, decision: c.decision.decision, reason: c.decision.reason, confidence: c.decision.confidence, financialImpact: c.decision.financialImpact, nextAction: c.decision.nextAction }));

  const ranked = campaigns.filter((c) => c.spend > 0 && c.roas !== null).sort((a, b) => b.roas - a.roas);
  const summary = [];
  if (!hasData) summary.push(L.nodata);
  else {
    summary.push(L.head(period, { spend: totals.spend, cur: currency, purchases: totals.purchases, cpa: totals.cpa }));
    summary.push(L.profit({ profit: totals.estimatedNetProfit ?? null, cur: currency }));
    if (ranked[0]) summary.push(L.best(ranked[0].name, ranked[0].roas));
    if (ranked.length > 1) summary.push(L.worst(ranked[ranked.length - 1].name, ranked[ranked.length - 1].roas));
    summary.push(problems.length ? L.problems(problems.length) : L.none);
  }

  const actions = [];
  if (!hasData) actions.push(L.next.refresh);
  else {
    if (trackingVerified === false) actions.push(L.next.fixTracking);
    if (alerts.some((a) => a.severity === 'high')) actions.push(L.next.alerts);
    const scale = recommendations.filter((r) => r.decision === 'SCALE').map((r) => r.campaign);
    const stop = recommendations.filter((r) => ['STOP', 'PAUSE'].includes(r.decision)).map((r) => r.campaign);
    if (scale.length) actions.push(L.next.scale(scale.join(', ')));
    if (stop.length) actions.push(L.next.stop(stop.join(', ')));
    if (!scale.length && !stop.length) actions.push(L.next.keep);
  }

  return {
    meta: { lang, period, currency, client: client?.name ?? null, project: project?.name ?? null, product: product?.name ?? null, trackingVerified: !!trackingVerified, thresholds: thresholds ?? null, generatedAt: new Date().toISOString() },
    hasData,
    executiveSummary: summary,
    campaignPerformance: campaigns,
    adSets: adsets,
    spendAndRevenue: { totals: { spend: totals.spend, revenuePlatform: totals.revenue, estimatedRevenue: totals.estimatedRevenue ?? null, purchases: totals.purchases }, series: series.map((s) => ({ date: s.date, spend: s.spend, revenue: s.revenue, purchases: s.purchases })) },
    cpaAndRoas: { cpa: totals.cpa, roas: totals.roas, targetCPA: thresholds?.targetCPA ?? null, breakEvenCPA: thresholds?.breakEvenCPA ?? null, series: series.map((s) => ({ date: s.date, cpa: s.cpa, roas: s.roas })) },
    profitability: { estimatedNetProfit: totals.estimatedNetProfit ?? null, estimatedRevenue: totals.estimatedRevenue ?? null, basis: 'Estimated from your confirmation/delivery/return rates, not from platform revenue.' },
    creativePerformance: [...ads].sort((a, b) => (b.estimatedNetProfit ?? -Infinity) - (a.estimatedNetProfit ?? -Infinity)),
    audiencePerformance: { available: false, note: 'Audience and placement breakdowns are not part of the imported data; they need the Meta API sync with breakdowns.' },
    funnelAnalysis: { impressions: totals.impressions, clicks: totals.clicks, landingPageViews: totals.lpv, addToCart: totals.atc, checkouts: totals.ic, purchases: totals.purchases, ctr: totals.ctr, lpvRate: totals.lpvRate, atcRate: totals.atcRate, icRate: totals.icRate, checkoutToPurchaseRate: totals.checkoutToPurchaseRate },
    problems,
    recommendations,
    decisionsInPeriod: decisions.filter((d) => d.created_at.slice(0, 10) >= period.from && d.created_at.slice(0, 10) <= period.to).map((d) => ({ id: d.id, kind: d.kind, title: d.title, created_at: d.created_at })),
    nextActionPlan: actions,
    notes: ['Causes are hypotheses to investigate, not confirmed causes.', 'Decision wording comes from the rules engine and is in English.'],
  };
}

// Flat table for CSV (one row per ad) and the XLSX sheets.
export const AD_COLUMNS = ['name', 'spend', 'impressions', 'reach', 'clicks', 'ctr', 'cpc', 'cpm', 'lpv', 'atc', 'ic', 'purchases', 'cpa', 'roas', 'revenue', 'conversionRate', 'estimatedNetProfit'];

const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralize spreadsheet formula injection from imported names
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function reportToCsv(report) {
  const head = ['level', ...AD_COLUMNS, 'decision'];
  const lines = [head.join(',')];
  const push = (level, list) => { for (const r of list) lines.push([level, ...AD_COLUMNS.map((c) => r[c]), r.decision?.decision ?? ''].map(csvCell).join(',')); };
  push('campaign', report.campaignPerformance); push('adset', report.adSets); push('ad', report.creativePerformance);
  return `﻿${lines.join('\n')}\n`;
}
