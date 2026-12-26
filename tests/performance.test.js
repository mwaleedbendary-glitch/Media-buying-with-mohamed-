import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMetricsCsv, aggregate, summarize, dailySeries, diagnoseFunnel, decidePerformance,
} from '../server/engines/performance.js';

const HEADER = 'Campaign name,Ad set name,Ad name,Day,Amount spent (EGP),Impressions,Reach,Link clicks,Landing page views,Adds to cart,Checkouts initiated,Purchases,Purchases conversion value';
const GOOD = `${HEADER}
C1,S1,A1,2026-03-01,"1,000.50",10000,8000,200,150,20,10,4,"2,000"
C1,S1,A2,2026-03-02,500,5000,4000,50,30,5,2,0,0`;

test('csv: parses Meta-style export, quoted thousands, header aliases', () => {
  const r = parseMetricsCsv(GOOD);
  assert.equal(r.errors.length, 0);
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].spend, 1000.5);
  assert.equal(r.rows[0].revenue, 2000);
  assert.equal(r.rows[0].ad, 'A1');
  assert.equal(r.rows[1].purchases, 0);
  assert.equal(r.mapped.spend, 'Amount spent (EGP)');
});

test('csv: reports missing required columns clearly', () => {
  const r = parseMetricsCsv('Campaign name,Day,Amount spent\nC,2026-01-01,5');
  assert.equal(r.rows.length, 0);
  assert.deepEqual(r.missing, ['adset', 'ad']);
  assert.match(r.errors[0].message, /Missing required column/);
});

test('csv: per-row errors do not discard valid rows; line numbers are 1-based', () => {
  const r = parseMetricsCsv(`${HEADER}
C1,S1,A1,2026-03-01,100,1000,900,20,15,2,1,1,300
C1,S1,A1,03/04/2026,100,1000,900,20,15,2,1,1,300
C1,S1,A1,2026-03-03,-5,1000,900,20,15,2,1,1,300
C1,S1,,2026-03-04,100,1000,900,20,15,2,1,1,300
C1,S1,A1,2026-02-30,100,1000,900,20,15,2,1,1,300
C1,S1,A1,2026-03-05,abc,1000,900,20,15,2,1,1,300`);
  assert.equal(r.rows.length, 1);
  assert.deepEqual(r.errors.map((e) => e.line), [3, 4, 5, 6, 7]);
  assert.match(r.errors[0].message, /Invalid date/);
  assert.match(r.errors[1].message, /Invalid number in spend/);
  assert.match(r.errors[2].message, /Missing ad name/);
});

test('csv: BOM, CRLF, semicolon delimiter with decimal comma, quoted newline/quote in names, empty file', () => {
  const semi = '﻿Campaign name;Ad set name;Ad name;Day;Amount spent;Purchases\r\nC;S;A;2026-03-01;12,5;3\r\n';
  const r = parseMetricsCsv(semi);
  assert.equal(r.errors.length, 0);
  assert.equal(r.rows[0].spend, 12.5);
  assert.equal(r.rows[0].purchases, 3);
  const q = parseMetricsCsv('Campaign name,Ad set name,Ad name,Day,Spend\n"Camp ""X"",\nline2",S,A,2026-03-01,5');
  assert.equal(q.rows[0].campaign, 'Camp "X",\nline2');
  assert.equal(parseMetricsCsv('').errors[0].message, 'The file is empty.');
});

test('aggregate: hand-calculated derived metrics', () => {
  const rows = parseMetricsCsv(GOOD).rows;
  const [c] = aggregate(rows, 'campaign');
  assert.equal(c.spend, 1500.5);
  assert.equal(c.impressions, 15000);
  assert.equal(c.clicks, 250);
  assert.equal(c.ctr, 0.01667);
  assert.equal(c.cpc, 6);
  assert.equal(c.cpm, 100.03);
  assert.equal(c.purchases, 4);
  assert.equal(c.cpa, 375.13);
  assert.equal(c.roas, 1.333);
  assert.equal(c.lpvRate, 0.72);   // 180/250
  assert.equal(c.atcRate, 0.1389); // 25/180 (no content views -> landing page views)
  assert.equal(c.icRate, 0.48);    // 12/25
  assert.equal(c.checkoutToPurchaseRate, 0.3333);
  assert.equal(c.conversionRate, 0.016);
  assert.equal(c.days, 2);
  assert.equal(c.frequencyApprox, 1.25);
  const ads = aggregate(rows, 'ad');
  assert.deepEqual(ads.map((a) => a.name), ['C1 › S1 › A1', 'C1 › S1 › A2']);
  assert.equal(aggregate(rows, 'adset')[0].name, 'C1 › S1');
  assert.equal(aggregate(rows, 'account')[0].spend, 1500.5);
  assert.throws(() => aggregate(rows, 'galaxy'), /Unknown level/);
});

test('aggregate: zero denominators give null, not NaN/Infinity', () => {
  const m = summarize([{ date: '2026-01-01', spend: 10, impressions: 0, clicks: 0, purchases: 0 }]);
  assert.equal(m.ctr, null); assert.equal(m.cpa, null); assert.equal(m.roas, 0);
});

test('dailySeries: sorted by date', () => {
  const s = dailySeries([{ date: '2026-03-02', spend: 5 }, { date: '2026-03-01', spend: 3 }, { date: '2026-03-01', spend: 2 }]);
  assert.deepEqual(s.map((d) => [d.date, d.spend]), [['2026-03-01', 5], ['2026-03-02', 5]]);
});

const ctx = { targetCPA: 119, breakEvenCPA: 147, trackingVerified: true, netProfit: 500 };
const mk = (o) => summarize([{ date: '2026-03-01', spend: 0, impressions: 0, reach: 0, clicks: 0, lpv: 0, vc: 0, atc: 0, ic: 0, purchases: 0, revenue: 0, ...o }]);
const codes = (d) => d.issues.map((i) => i.code);

test('diagnose: low CTR found; dependent checks are reported as skipped, not silently passed', () => {
  const d = diagnoseFunnel(mk({ impressions: 10000, clicks: 50, spend: 100 }), ctx);
  assert.deepEqual(codes(d), ['LOW_CTR']);
  assert.ok(d.skipped.some((s) => s.code === 'HIGH_CPC'));
  assert.match(d.note, /hypotheses/);
  const issue = d.issues[0];
  for (const k of ['observed', 'possibleCauses', 'supportingMetrics', 'investigation', 'suggestedAction']) assert.ok(issue[k]);
});

test('diagnose: healthy funnel has no issues', () => {
  const d = diagnoseFunnel(mk({ impressions: 10000, clicks: 200, lpv: 160, atc: 12, purchases: 5, spend: 500 }), ctx);
  assert.deepEqual(codes(d), []);
});

test('diagnose: multiple funnel problems are all surfaced', () => {
  const d = diagnoseFunnel(mk({ impressions: 20000, clicks: 400, lpv: 380, atc: 10, purchases: 5, spend: 1000 }), ctx);
  assert.deepEqual(codes(d).sort(), ['HIGH_CPA', 'HIGH_CPC', 'LOW_ATC_RATE']);
});

test('diagnose: no purchases after evaluation spend, no delivery, frequency only for single period', () => {
  assert.ok(codes(diagnoseFunnel(mk({ impressions: 5000, clicks: 100, spend: 400 }), ctx)).includes('NO_PURCHASES'));
  assert.deepEqual(codes(diagnoseFunnel(mk({}), ctx)), ['NO_DELIVERY']);
  assert.ok(codes(diagnoseFunnel(mk({ impressions: 9000, reach: 2000, clicks: 200, spend: 50 }), ctx)).includes('HIGH_FREQUENCY'));
  const multi = summarize([
    { date: '2026-03-01', spend: 5, impressions: 5000, reach: 1000, clicks: 100 },
    { date: '2026-03-02', spend: 5, impressions: 5000, reach: 1000, clicks: 100 }]);
  const d = diagnoseFunnel(multi, ctx);
  assert.ok(!codes(d).includes('HIGH_FREQUENCY'));
  assert.ok(d.skipped.some((s) => s.code === 'HIGH_FREQUENCY'));
});

const daysRows = (n, spend, purchases) => Array.from({ length: n }, (_, i) => ({ date: `2026-03-0${i + 1}`, spend: spend / n, purchases: purchases / n, impressions: 1000, clicks: 20 }));

test('decision: SCALE needs a winner over >= 3 days and positive estimated profit', () => {
  const m3 = summarize(daysRows(3, 450, 9)); // CPA 50
  assert.equal(decidePerformance(m3, ctx).decision, 'SCALE');
  const m1 = summarize(daysRows(1, 450, 9));
  const one = decidePerformance(m1, ctx);
  assert.equal(one.decision, 'CONTINUE_TESTING');
  assert.match(one.reason, /one good day is not enough/);
  assert.equal(decidePerformance(m3, { ...ctx, netProfit: -10 }).decision, 'OPTIMIZE');
});

test('decision: passes through insufficient data, stop, and carries every required field', () => {
  assert.equal(decidePerformance(summarize(daysRows(3, 450, 9)), { ...ctx, trackingVerified: false }).decision, 'INSUFFICIENT_DATA');
  assert.equal(decidePerformance(summarize(daysRows(3, 600, 0)), ctx).decision, 'STOP');
  const small = decidePerformance(summarize(daysRows(1, 50, 0)), ctx);
  assert.equal(small.decision, 'INSUFFICIENT_DATA');
  assert.match(small.reason, /Not enough data to make a reliable decision/);
  for (const k of ['decision', 'reason', 'supportingMetrics', 'confidence', 'financialImpact', 'risk', 'nextAction']) assert.ok(small[k]);
});
