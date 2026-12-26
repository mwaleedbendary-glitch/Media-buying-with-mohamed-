// Performance analysis engine: CSV parsing, aggregation, funnel diagnostics, decisions. Pure functions.
import { evaluateTestItem } from './testing.js';

// ---------------------------------------------------------------- CSV parsing
const norm = (h) => String(h).toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]/g, '');

const ALIASES = {
  campaign: ['campaignname', 'campaign'],
  adset: ['adsetname', 'adset'],
  ad: ['adname', 'ad'],
  date: ['day', 'date', 'reportingstarts'],
  spend: ['amountspent', 'spend', 'cost'],
  impressions: ['impressions'],
  reach: ['reach'],
  clicks: ['linkclicks', 'clicks', 'clicksall'],
  lpv: ['landingpageviews', 'websitelandingpageviews'],
  vc: ['contentviews', 'viewcontent', 'websitecontentviews'],
  atc: ['addstocart', 'addtocart', 'websiteaddstocart'],
  ic: ['checkoutsinitiated', 'initiatecheckout', 'websitecheckoutsinitiated'],
  purchases: ['purchases', 'websitepurchases'],
  revenue: ['purchasesconversionvalue', 'purchaseconversionvalue', 'websitepurchasesconversionvalue', 'revenue'],
};
const REQUIRED = ['campaign', 'adset', 'ad', 'date', 'spend'];
const NUMERIC = ['spend', 'impressions', 'reach', 'clicks', 'lpv', 'vc', 'atc', 'ic', 'purchases', 'revenue'];

function splitRecords(text) {
  const rows = []; let row = []; let cur = ''; let inQ = false;
  const delim = detectDelimiter(text);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; } else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return { rows, delim };
}

function detectDelimiter(text) {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  let best = ','; let bestN = -1;
  for (const d of [',', ';', '\t']) {
    let n = 0; let q = false;
    for (const c of first) { if (c === '"') q = !q; else if (!q && c === d) n++; }
    if (n > bestN) { best = d; bestN = n; }
  }
  return best;
}

function parseNumber(raw, delim) {
  let s = String(raw ?? '').trim().replace(/[^\d.,-]/g, '');
  if (s === '' || s === '-') return null;
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else if (s.includes(',')) s = delim === ';' ? s.replace(',', '.') : s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function parseDate(raw) {
  const s = String(raw ?? '').trim();
  const m = /^(\d{4})[-/](\d{2})[-/](\d{2})/.exec(s);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

export function parseMetricsCsv(text) {
  const clean = String(text ?? '').replace(/^﻿/, '');
  if (!clean.trim()) return { rows: [], errors: [{ line: 0, message: 'The file is empty.' }], mapped: {}, missing: REQUIRED };
  const { rows: recs, delim } = splitRecords(clean);
  const header = recs[0].map(norm);
  const mapped = {};
  for (const [key, names] of Object.entries(ALIASES)) {
    const idx = header.findIndex((h) => names.includes(h));
    if (idx >= 0) mapped[key] = idx;
  }
  const missing = REQUIRED.filter((k) => mapped[k] === undefined);
  if (missing.length) {
    return { rows: [], errors: [{ line: 1, message: `Missing required column(s): ${missing.join(', ')}. Export with Campaign name, Ad set name, Ad name, Day, Amount spent.` }], mapped, missing };
  }
  const rows = []; const errors = [];
  for (let i = 1; i < recs.length; i++) {
    const rec = recs[i]; const line = i + 1;
    const date = parseDate(rec[mapped.date]);
    if (!date) { errors.push({ line, message: `Invalid date "${rec[mapped.date]}" (use YYYY-MM-DD).` }); continue; }
    const out = { date };
    let bad = null;
    for (const k of ['campaign', 'adset', 'ad']) {
      out[k] = String(rec[mapped[k]] ?? '').trim();
      if (!out[k]) bad = `Missing ${k} name.`;
    }
    for (const k of NUMERIC) {
      if (mapped[k] === undefined) { out[k] = 0; continue; }
      const v = parseNumber(rec[mapped[k]], delim);
      if (v === null) { if (k === 'spend') bad = 'Missing spend.'; out[k] = 0; }
      else if (Number.isNaN(v) || v < 0) bad = `Invalid number in ${k}: "${rec[mapped[k]]}".`;
      else out[k] = v;
    }
    if (bad) errors.push({ line, message: bad }); else rows.push(out);
  }
  return { rows, errors, mapped: Object.fromEntries(Object.entries(mapped).map(([k, i]) => [k, recs[0][i]])), missing: [] };
}

// ---------------------------------------------------------------- aggregation
const SUM_KEYS = ['spend', 'impressions', 'reach', 'clicks', 'lpv', 'vc', 'atc', 'ic', 'purchases', 'revenue'];
const div = (a, b) => (b > 0 ? a / b : null);
const r2 = (n, d = 2) => (n === null || n === undefined ? null : Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d);

export function summarize(rows) {
  const t = Object.fromEntries(SUM_KEYS.map((k) => [k, 0]));
  const days = new Set();
  for (const r of rows) {
    for (const k of SUM_KEYS) t[k] += Number(r[k]) || 0;
    if (r.spend > 0 || r.impressions > 0) days.add(r.date);
  }
  const upstream = t.vc || t.lpv; // funnel step feeding add-to-cart
  return {
    ...Object.fromEntries(SUM_KEYS.map((k) => [k, r2(t[k], 2)])),
    days: days.size,
    cpm: r2(div(t.spend * 1000, t.impressions)),
    ctr: r2(div(t.clicks, t.impressions), 5),
    cpc: r2(div(t.spend, t.clicks)),
    lpvRate: r2(div(t.lpv, t.clicks), 4),
    atcRate: r2(div(t.atc, upstream), 4),
    icRate: r2(div(t.ic, t.atc), 4),
    checkoutToPurchaseRate: r2(div(t.purchases, t.ic), 4),
    conversionRate: r2(div(t.purchases, t.clicks), 5), // click -> purchase
    cpa: r2(div(t.spend, t.purchases)),
    roas: r2(div(t.revenue, t.spend), 3),
    // Reach summed across days double-counts people, so this under-states true frequency.
    frequencyApprox: r2(div(t.impressions, t.reach), 2),
  };
}

export function aggregate(rows, level) {
  const keyOf = {
    account: () => 'All',
    campaign: (r) => r.campaign,
    adset: (r) => `${r.campaign} › ${r.adset}`,
    ad: (r) => `${r.campaign} › ${r.adset} › ${r.ad}`,
  }[level];
  if (!keyOf) throw new Error(`Unknown level: ${level}`);
  const groups = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return [...groups].map(([name, rs]) => ({ name, ...summarize(rs) }));
}

export function dailySeries(rows) {
  const by = new Map();
  for (const r of rows) { if (!by.has(r.date)) by.set(r.date, []); by.get(r.date).push(r); }
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, rs]) => ({ date, ...summarize(rs) }));
}

// ---------------------------------------------------------------- funnel diagnostics
export const DEFAULT_BENCHMARKS = {
  minImpressions: 1000, minClicks: 100, minSpendMultiple: 3,
  ctrLow: 0.008, lpvRateLow: 0.7, atcRateLow: 0.04, icRateLow: 0.4, checkoutToPurchaseLow: 0.4, frequencyHigh: 3,
};

export function diagnoseFunnel(m, ctx, overrides = {}) {
  const B = { ...DEFAULT_BENCHMARKS, ...overrides };
  const issues = []; const skipped = [];
  const pct = (x) => `${r2(x * 100, 2)}%`;
  const add = (code, severity, observed, causes, metrics, investigation, action) =>
    issues.push({ code, severity, observed, possibleCauses: causes, supportingMetrics: metrics, investigation, suggestedAction: action });
  const sample = (code, ok, why) => { if (!ok) skipped.push({ code, reason: why }); return ok; };

  if (m.impressions === 0 && m.spend === 0) {
    add('NO_DELIVERY', 'high', 'No spend or impressions in the selected period.', ['Ads paused/rejected', 'Budget or schedule not set', 'Account or payment issue'],
      { spend: m.spend, impressions: m.impressions }, 'Check ad status, approval and billing in Ads Manager.', 'Fix the blocker before judging performance.');
    return { issues, skipped, benchmarks: B, note: NOTE };
  }

  if (sample('LOW_CTR', m.impressions >= B.minImpressions, `Needs >= ${B.minImpressions} impressions.`) && m.ctr !== null && m.ctr < B.ctrLow) {
    add('LOW_CTR', 'medium', `Link CTR is ${pct(m.ctr)} (benchmark ${pct(B.ctrLow)}).`,
      ['Hook or first seconds not engaging', 'Creative/audience mismatch', 'Weak offer visibility', 'Creative fatigue'],
      { ctr: m.ctr, impressions: m.impressions, cpm: m.cpm }, 'Compare CTR across creatives and audiences; watch early-retention on video.', 'Test new hooks/angles; do not change the landing page for a CTR problem.');
  }

  const convForCpc = m.clicks >= B.minClicks && m.purchases >= 1 ? m.conversionRate : null;
  if (sample('HIGH_CPC', convForCpc !== null, `Needs >= ${B.minClicks} clicks and >= 1 purchase to know what CPC the funnel can afford.`) && ctx.breakEvenCPA > 0) {
    const maxCpc = r2(ctx.breakEvenCPA * convForCpc);
    if (m.cpc > maxCpc) {
      add('HIGH_CPC', 'medium', `CPC ${m.cpc} exceeds the break-even CPC ${maxCpc} implied by break-even CPA x observed click-to-purchase rate.`,
        ['High CPM (competitive audience/season)', 'Low CTR raising cost per click', 'Narrow audience'],
        { cpc: m.cpc, breakEvenCpc: maxCpc, cpm: m.cpm, ctr: m.ctr }, 'Look at CPM vs CTR to see which drives CPC.', 'Broaden audience or improve CTR; revisit after more data.');
    }
  }

  if (sample('LOW_LPV_RATE', m.clicks >= B.minClicks && m.lpv > 0, `Needs >= ${B.minClicks} clicks and landing-page-view tracking.`) && m.lpvRate < B.lpvRateLow) {
    add('LOW_LPV_RATE', 'medium', `Only ${pct(m.lpvRate)} of clicks become landing page views (benchmark ${pct(B.lpvRateLow)}).`,
      ['Slow page load', 'Accidental clicks', 'Pixel/redirect problem', 'Link opens in an in-app browser that fails'],
      { clicks: m.clicks, lpv: m.lpv, lpvRate: m.lpvRate }, 'Test page speed on mobile; check pixel firing on the landing page.', 'Fix load time/tracking before changing creative.');
  }

  const upstreamName = m.vc ? 'content views' : 'landing page views';
  if (sample('LOW_ATC_RATE', (m.vc || m.lpv) >= B.minClicks && m.atc >= 0 && (m.vc || m.lpv) > 0, `Needs >= ${B.minClicks} ${upstreamName}.`) && m.atcRate !== null && m.atcRate < B.atcRateLow) {
    add('LOW_ATC_RATE', 'high', `Add-to-cart rate is ${pct(m.atcRate)} of ${upstreamName} (benchmark ${pct(B.atcRateLow)}).`,
      ['Offer/price not compelling', 'Landing page does not match the ad promise', 'Weak product presentation', 'Low-intent traffic'],
      { atcRate: m.atcRate, atc: m.atc }, 'Compare ad promise vs page; review page on mobile; check if cheaper-traffic ads convert worse.', 'Improve page/offer; test ad-to-page message match.');
  }

  if (sample('LOW_CHECKOUT_RATE', m.atc >= 30, 'Needs >= 30 add-to-carts.') && m.icRate !== null && m.icRate < B.icRateLow) {
    add('LOW_CHECKOUT_RATE', 'medium', `${pct(m.icRate)} of add-to-carts reach checkout (benchmark ${pct(B.icRateLow)}).`,
      ['Unexpected shipping cost shown late', 'Cart friction', 'Trust concerns'],
      { atc: m.atc, ic: m.ic, icRate: m.icRate }, 'Walk the cart flow on mobile; check shipping cost visibility.', 'Simplify the cart; show total cost early.');
  }

  if (sample('LOW_PURCHASE_CONVERSION', m.ic >= 30, 'Needs >= 30 checkouts initiated.') && m.checkoutToPurchaseRate !== null && m.checkoutToPurchaseRate < B.checkoutToPurchaseLow) {
    add('LOW_PURCHASE_CONVERSION', 'high', `${pct(m.checkoutToPurchaseRate)} of checkouts complete (benchmark ${pct(B.checkoutToPurchaseLow)}).`,
      ['Form too long', 'Payment method missing', 'Checkout bug', 'Purchase event not firing for some orders'],
      { ic: m.ic, purchases: m.purchases, rate: m.checkoutToPurchaseRate }, 'Test checkout end-to-end; compare platform purchases to real orders.', 'Fix friction/bugs; verify tracking against actual orders.');
  }

  if (sample('HIGH_FREQUENCY', m.reach > 0 && m.days <= 1, 'Frequency is only meaningful for a single-day or single-period export (reach is not additive across days).') && m.frequencyApprox > B.frequencyHigh) {
    add('HIGH_FREQUENCY', 'medium', `Frequency ${m.frequencyApprox} (benchmark ${B.frequencyHigh}).`,
      ['Small audience', 'Creative fatigue'], { frequency: m.frequencyApprox, reach: m.reach }, 'Check whether CTR is falling as frequency rises.', 'Refresh creative or widen the audience.');
  }

  const evalSpend = B.minSpendMultiple * ctx.targetCPA;
  if (sample('HIGH_CPA', m.spend >= evalSpend, `Needs spend >= ${r2(evalSpend)}.`)) {
    if (m.purchases === 0) {
      add('NO_PURCHASES', 'high', `Spent ${m.spend} with no purchases recorded.`, ['Tracking not recording purchases', 'Offer/page not converting', 'Wrong audience'],
        { spend: m.spend, clicks: m.clicks, ic: m.ic }, 'Verify the purchase event first, then find where the funnel drops.', 'Do not stop until tracking is verified.');
    } else if (m.cpa > ctx.breakEvenCPA) {
      add('HIGH_CPA', 'high', `CPA ${m.cpa} is above break-even ${ctx.breakEvenCPA} (target ${ctx.targetCPA}).`,
        ['Any funnel issue above', 'Weak creative', 'Product-market fit'], { cpa: m.cpa, breakEvenCPA: ctx.breakEvenCPA, purchases: m.purchases },
        'Find the weakest funnel step in this report; compare ad sets/creatives.', 'Fix the weakest step; pause worst ads.');
    }
  }
  return { issues, skipped, benchmarks: B, note: NOTE };
}
const NOTE = 'Causes listed are hypotheses to investigate, not confirmed causes. Benchmarks are adjustable assumptions, not universal truths.';

// ---------------------------------------------------------------- decisions
// ctx: {targetCPA, breakEvenCPA, trackingVerified, netProfit}
export function decidePerformance(m, ctx) {
  const base = evaluateTestItem({ spend: m.spend, purchases: m.purchases }, ctx);
  const withDays = { ...base, supportingMetrics: { ...base.supportingMetrics, days: m.days, estimatedNetProfit: ctx.netProfit ?? null } };
  if (base.decision !== 'POTENTIAL_WINNER') return withDays;
  if (m.days < 3) {
    return { ...withDays, decision: 'CONTINUE_TESTING', reason: `${base.reason} Only ${m.days} day(s) of data: one good day is not enough to scale.`, nextAction: 'Re-check after at least 3 days of consistent results.' };
  }
  if (ctx.netProfit !== undefined && ctx.netProfit !== null && ctx.netProfit <= 0) {
    return { ...withDays, decision: 'OPTIMIZE', reason: `${base.reason} But estimated net profit after cancellations/returns is not positive.`, nextAction: 'Check funnel rates and costs before scaling.' };
  }
  return { ...withDays, decision: 'SCALE', reason: base.reason, nextAction: 'Increase budget gradually (e.g. 20% steps) and monitor CPA for 2-3 days between steps.' };
}
