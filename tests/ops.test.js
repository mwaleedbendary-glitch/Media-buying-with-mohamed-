import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAlerts, DEFAULT_ALERT_SETTINGS } from '../server/engines/alerts.js';
import { forecastError, forecastAccuracy } from '../server/engines/decisions.js';
import { resolvePeriod, buildReport, reportToCsv } from '../server/engines/reports.js';
import { aggregate, summarize, decidePerformance } from '../server/engines/performance.js';

const ctx = { targetCPA: 119, breakEvenCPA: 147, trackingVerified: true };
const day = (date, o) => ({ date, campaign: 'C', adset: 'S', ad: 'A', spend: 0, impressions: 1000, reach: 900, clicks: 20, lpv: 15, vc: 0, atc: 3, ic: 2, purchases: 0, revenue: 0, ...o });
const codes = (a) => a.map((x) => x.code);

test('alerts: CPA above target is high above break-even, medium between; none when under target', () => {
  const mk = (cpa) => ['2026-03-01', '2026-03-02', '2026-03-03'].map((d) => day(d, { spend: cpa * 2, purchases: 2 }));
  const a = evaluateAlerts({ rows: mk(160), ctx, today: '2026-03-03' }).find((x) => x.code === 'CPA_ABOVE_TARGET');
  assert.equal(a.severity, 'high'); assert.equal(a.details.cpa, 160);
  assert.equal(evaluateAlerts({ rows: mk(130), ctx, today: '2026-03-03' }).find((x) => x.code === 'CPA_ABOVE_TARGET').severity, 'medium');
  assert.ok(!codes(evaluateAlerts({ rows: mk(100), ctx, today: '2026-03-03' })).includes('CPA_ABOVE_TARGET'));
});

test('alerts: thresholds are configurable', () => {
  const rows = ['2026-03-01', '2026-03-02', '2026-03-03'].map((d) => day(d, { spend: 260, purchases: 2 })); // CPA 130
  assert.ok(codes(evaluateAlerts({ rows, ctx, today: '2026-03-03' })).includes('CPA_ABOVE_TARGET'));
  assert.ok(!codes(evaluateAlerts({ rows, ctx, today: '2026-03-03', settings: { cpaAbovePct: 20 } })).includes('CPA_ABOVE_TARGET')); // 119*1.2=142.8
});

test('alerts: ROAS below break-even ROAS', () => {
  const rows = ['2026-03-01', '2026-03-02', '2026-03-03'].map((d) => day(d, { spend: 200, purchases: 2, revenue: 400 })); // ROAS 2
  const a = evaluateAlerts({ rows, ctx, breakEvenROAS: 3.4, today: '2026-03-03' }).find((x) => x.code === 'ROAS_BELOW_TARGET');
  assert.equal(a.details.roas, 2);
  assert.ok(!codes(evaluateAlerts({ rows, ctx, breakEvenROAS: 1.5, today: '2026-03-03' })).includes('ROAS_BELOW_TARGET'));
});

test('alerts: abnormal spend spike and delivery drop need >= 3 prior days', () => {
  const base = ['01', '02', '03', '04'].map((d) => day(`2026-03-${d}`, { spend: 100 }));
  const spike = evaluateAlerts({ rows: [...base, day('2026-03-05', { spend: 200 })], ctx: null, today: '2026-03-05' });
  assert.ok(codes(spike).includes('ABNORMAL_SPEND'));
  const drop = evaluateAlerts({ rows: [...base, day('2026-03-05', { spend: 10 })], ctx: null, today: '2026-03-05' });
  assert.ok(codes(drop).includes('DELIVERY_PROBLEM'));
  const few = evaluateAlerts({ rows: [day('2026-03-01', { spend: 100 }), day('2026-03-02', { spend: 500 })], ctx: null, today: '2026-03-02' });
  assert.ok(!codes(few).includes('ABNORMAL_SPEND'));
});

test('alerts: performance deterioration compares windows and needs enough purchases', () => {
  const prior = ['01', '02', '03'].map((d) => day(`2026-03-${d}`, { spend: 200, purchases: 2 })); // CPA 100
  const recent = ['04', '05', '06'].map((d) => day(`2026-03-${d}`, { spend: 300, purchases: 2 })); // CPA 150 (+50%)
  const a = evaluateAlerts({ rows: [...prior, ...recent], ctx: null, today: '2026-03-06' }).find((x) => x.code === 'PERFORMANCE_DETERIORATION');
  assert.equal(a.details.previousCpa, 100); assert.equal(a.details.recentCpa, 150);
  const thin = [...prior, ...recent.map((r) => ({ ...r, purchases: 0 }))];
  assert.ok(!codes(evaluateAlerts({ rows: thin, ctx: null, today: '2026-03-06' })).includes('PERFORMANCE_DETERIORATION'));
});

test('alerts: frequency, budget exhaustion with pace, stale data, tracking states', () => {
  const f = evaluateAlerts({ rows: [day('2026-03-01', { spend: 10, impressions: 9000, reach: 2000 })], ctx: null, today: '2026-03-01' });
  assert.ok(codes(f).includes('HIGH_FREQUENCY'));
  const b = evaluateAlerts({ rows: [day('2026-03-10', { spend: 10 })], ctx: null, today: '2026-03-10', budget: { monthSpend: 850, monthBudget: 1000, daysElapsed: 10, month: '2026-03' } })
    .find((x) => x.code === 'BUDGET_EXHAUSTION');
  assert.equal(b.severity, 'medium'); assert.equal(b.details.pct, 85); assert.equal(b.details.daysLeft, 1); // 85/day, 150 left
  assert.equal(evaluateAlerts({ rows: [day('2026-03-10', { spend: 10 })], ctx: null, today: '2026-03-10', budget: { monthSpend: 1000, monthBudget: 1000, daysElapsed: 10, month: '2026-03' } }).find((x) => x.code === 'BUDGET_EXHAUSTION').severity, 'high');
  const stale = evaluateAlerts({ rows: [day('2026-03-01', { spend: 10 })], ctx: null, today: '2026-03-20' });
  assert.ok(stale.some((x) => x.code === 'DELIVERY_PROBLEM' && /days ago/.test(x.message)));
  const t = evaluateAlerts({ rows: [], ctx: null, project: { tracking_status: 'broken', pixel_status: 'not_installed' } });
  assert.equal(t.filter((x) => x.code === 'TRACKING_PROBLEM').length, 2);
  assert.equal(t[0].severity, 'high');
  const nopurch = evaluateAlerts({ rows: ['01', '02', '03'].map((d) => day(`2026-03-${d}`, { spend: 150 })), ctx, today: '2026-03-03' });
  assert.ok(nopurch.some((x) => x.key === 'TRACKING_PROBLEM:nopurchase'));
  assert.deepEqual(Object.keys(DEFAULT_ALERT_SETTINGS).includes('frequencyMax'), true);
});

test('alerts: sorted by severity, unique keys', () => {
  const rows = ['01', '02', '03'].map((d) => day(`2026-03-${d}`, { spend: 500, purchases: 2 }));
  const a = evaluateAlerts({ rows, ctx, today: '2026-03-20', project: { tracking_status: 'partial' } });
  const sev = a.map((x) => x.severity);
  assert.deepEqual(sev, [...sev].sort((x, y) => ({ high: 0, medium: 1, low: 2 }[x] - { high: 0, medium: 1, low: 2 }[y])));
  assert.equal(new Set(a.map((x) => x.key)).size, a.length);
});

// ---- decisions
test('forecast error: sign, hit tolerance, mismatched metrics ignored', () => {
  const e = forecastError({ metric: 'cpa', value: 100 }, { metric: 'cpa', value: 130 });
  assert.equal(e.errorPct, 30); assert.equal(e.hit, false);
  assert.equal(forecastError({ metric: 'cpa', value: 100 }, { metric: 'cpa', value: 85 }).hit, true);
  assert.equal(forecastError({ metric: 'cpa', value: 100 }, { metric: 'roas', value: 2 }), null);
  assert.equal(forecastError({ metric: 'cpa', value: 0 }, { metric: 'cpa', value: 5 }), null);
  assert.equal(forecastError(null, { metric: 'cpa', value: 5 }), null);
});

test('forecast accuracy: groups, MAPE, bias, reliability threshold', () => {
  const mk = (p, a, kind = 'testing_plan') => ({ kind, predicted: { metric: 'cpa', value: p }, actual: { metric: 'cpa', value: a } });
  const few = forecastAccuracy([mk(100, 120), mk(100, 140)]);
  assert.equal(few.rows[0].samples, 2); assert.equal(few.rows[0].meanAbsErrorPct, 30); assert.equal(few.rows[0].biasPct, 30);
  assert.equal(few.rows[0].reliable, false); assert.match(few.rows[0].reading, /Only 2 comparable/);
  const many = forecastAccuracy(Array.from({ length: 5 }, () => mk(100, 130)).concat([mk(10, 10, 'scaling_decision'), { kind: 'other', predicted: null, actual: null }]));
  const tp = many.rows.find((r) => r.kind === 'testing_plan');
  assert.equal(tp.reliable, true); assert.equal(tp.hitRatePct, 0); assert.match(tp.reading, /30% higher/);
  assert.equal(many.rows.length, 2);
  assert.match(many.note, /not a guarantee/);
});

// ---- reports
test('resolvePeriod: daily/weekly/monthly relative to the data, custom validated', () => {
  assert.deepEqual(resolvePeriod('daily', '2026-03-10'), { kind: 'daily', from: '2026-03-10', to: '2026-03-10' });
  assert.deepEqual(resolvePeriod('weekly', '2026-03-10'), { kind: 'weekly', from: '2026-03-04', to: '2026-03-10' });
  assert.equal(resolvePeriod('monthly', '2026-03-30').from, '2026-03-01');
  assert.equal(resolvePeriod('weekly', '2026-03-10', null, '2026-03-05').from, '2026-02-27');
  assert.deepEqual(resolvePeriod('custom', null, '2026-01-01', '2026-01-31'), { kind: 'custom', from: '2026-01-01', to: '2026-01-31' });
  assert.throws(() => resolvePeriod('custom', null, '2026-02-01', '2026-01-01'), /must not be before/);
  assert.throws(() => resolvePeriod('custom', null, null, null), /both from and to/);
  assert.throws(() => resolvePeriod('yearly', '2026-01-01'), /Unknown report kind/);
  assert.throws(() => resolvePeriod('daily', null), /no data/);
});

const reportRows = [
  ...['01', '02', '03'].map((d) => day(`2026-03-${d}`, { campaign: 'Win', adset: 'S1', ad: 'A1', spend: 150, purchases: 4, revenue: 2000, impressions: 5000, clicks: 100 })),
  ...['01', '02', '03'].map((d) => day(`2026-03-${d}`, { campaign: 'Lose', adset: 'S2', ad: '=cmd|evil', spend: 150, purchases: 0, impressions: 5000, clicks: 100 })),
];
const enrich = (list) => list.map((m) => ({ ...m, estimatedNetProfit: m.purchases ? 500 : -150, decision: decidePerformance(m, { ...ctx, netProfit: m.purchases ? 500 : -150 }) }));
const mkReport = (lang = 'en', rows = reportRows, period = { kind: 'weekly', from: '2026-03-01', to: '2026-03-03' }) => buildReport({
  lang, period, currency: 'EGP', rows, enrichRows: enrich, totalsEnriched: (t) => ({ ...t, estimatedNetProfit: 350, estimatedRevenue: 1000 }),
  thresholds: { targetCPA: 119, breakEvenCPA: 147 }, alerts: [{ code: 'CPA_ABOVE_TARGET', severity: 'high', message: 'x' }], trackingVerified: true,
  client: { name: 'Acme' }, project: { name: 'P' }, product: { name: 'Prod' },
});

test('report: has all required sections with real numbers; ranks best/worst; decisions drive actions', () => {
  const r = mkReport();
  for (const k of ['executiveSummary', 'campaignPerformance', 'spendAndRevenue', 'cpaAndRoas', 'profitability', 'creativePerformance', 'audiencePerformance', 'funnelAnalysis', 'problems', 'recommendations', 'nextActionPlan']) assert.ok(r[k] !== undefined, k);
  assert.equal(r.hasData, true);
  assert.equal(r.spendAndRevenue.totals.spend, 900);
  assert.match(r.executiveSummary[0], /spent 900 EGP for 12 purchases/);
  assert.ok(r.executiveSummary.some((l) => /Best campaign by ROAS: Win/.test(l)));
  assert.ok(r.executiveSummary.some((l) => /Weakest campaign by ROAS: Lose/.test(l)));
  assert.equal(r.audiencePerformance.available, false);
  assert.equal(r.recommendations.length, 2);
  assert.ok(r.problems.some((p) => p.scope === 'alert'));
  assert.ok(r.nextActionPlan.some((a) => /open alerts/.test(a)));
  assert.equal(r.creativePerformance[0].name, 'Win › S1 › A1'); // sorted by estimated profit
});

test('report: Arabic summary, period filtering, and empty period', () => {
  assert.match(mkReport('ar').executiveSummary[0], /أنفق الحساب 900 EGP/);
  assert.equal(mkReport('en', reportRows, { kind: 'daily', from: '2026-03-03', to: '2026-03-03' }).spendAndRevenue.totals.spend, 300);
  const empty = mkReport('en', reportRows, { kind: 'daily', from: '2026-05-01', to: '2026-05-01' });
  assert.equal(empty.hasData, false);
  assert.deepEqual(empty.executiveSummary, ['There is no performance data in this period.']);
  assert.match(empty.nextActionPlan[0], /Import or sync/);
});

test('report CSV: header, escaping and formula-injection neutralised', () => {
  const csv = reportToCsv(mkReport());
  const lines = csv.replace(/^﻿/, '').trim().split('\n');
  assert.equal(lines[0].split(',')[0], 'level');
  assert.ok(lines.some((l) => l.startsWith('campaign,Win,')));
  const evil = reportToCsv({
    campaignPerformance: [{ name: '=HYPERLINK("http://x")', spend: 1 }, { name: '@SUM(A1)', spend: 2 }, { name: 'a,"b"', spend: 3 }],
    adSets: [], creativePerformance: [],
  });
  assert.ok(evil.includes('"\'=HYPERLINK(""http://x"")"'), evil);
  assert.ok(evil.includes("'@SUM(A1)"));
  assert.ok(evil.includes('"a,""b"""'));
});
