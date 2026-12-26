// Research summary: evidence completeness + Go / Test / Reconsider. Only uses what the user entered or imported; never invents market data.
const r2 = (n) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round((n + Number.EPSILON) * 100) / 100);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const PROFILE_FIELDS = ['product_summary', 'target_audience', 'pain_points', 'desires', 'objections', 'buying_triggers', 'usage_scenarios', 'benefits', 'seasonality', 'demand_notes', 'demand_source', 'legal_notes', 'price_range'];

export function summarizeResearch({ profile = {}, competitors = [], ads = [], keywords = [], economics = null, productPrice = null }) {
  const filled = PROFILE_FIELDS.filter((k) => String(profile[k] ?? '').trim()).length;
  const direct = competitors.filter((c) => c.kind === 'direct');
  const checks = [
    { key: 'profile', ok: filled >= 6, detail: `${filled}/${PROFILE_FIELDS.length} profile fields filled (need 6)` },
    { key: 'competitors', ok: direct.length >= 3, detail: `${direct.length} direct competitors (need 3-5)` },
    { key: 'pricing', ok: direct.filter((c) => c.price > 0).length >= 2, detail: `${direct.filter((c) => c.price > 0).length} competitors with a price (need 2)` },
    { key: 'ads', ok: ads.length >= 5, detail: `${ads.length} competitor ads recorded (need 5)` },
    { key: 'keywords', ok: keywords.length >= 5, detail: `${keywords.length} sourced keywords (need 5)` },
    { key: 'demand', ok: !!String(profile.demand_notes ?? '').trim() && !!String(profile.demand_source ?? '').trim(), detail: 'Demand notes with a named source' },
  ];
  const score = Math.round((checks.filter((c) => c.ok).length / checks.length) * 100);
  const prices = direct.map((c) => c.price).filter((p) => p > 0);
  const pricing = prices.length ? { min: Math.min(...prices), median: r2(median(prices)), max: Math.max(...prices), count: prices.length, yourPrice: productPrice, vsMedianPct: productPrice > 0 ? r2((productPrice / median(prices) - 1) * 100) : null } : null;
  const count = (key) => { const m = new Map(); for (const a of ads) { const v = String(a[key] ?? '').trim().toLowerCase(); if (v) m.set(v, (m.get(v) ?? 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([value, n]) => ({ value, count: n })); };
  const patterns = { angles: count('angle'), hooks: count('hook'), formats: count('format'), offers: count('offer') };

  const reasons = []; let verdict; let confidence;
  const viable = economics && economics.targetCPA > 0 && economics.breakEvenCPA > 0;
  if (!economics) { verdict = 'INSUFFICIENT_DATA'; reasons.push('Add a product with costs first: viability is judged against your break-even CPA.'); }
  else if (!viable) { verdict = 'RECONSIDER'; reasons.push('Target or break-even CPA is 0: at this price and cost structure the product cannot reach the margin you asked for.'); }
  else if (score < 50) { verdict = 'INSUFFICIENT_DATA'; reasons.push(`Research completeness is ${score}%: not enough evidence for a reliable decision.`); }
  else {
    const high = pricing && pricing.vsMedianPct !== null && pricing.vsMedianPct > 25;
    if (high) { verdict = 'RECONSIDER'; reasons.push(`Your price is ${pricing.vsMedianPct}% above the competitor median: justify it with a clear differentiator or revisit pricing.`); }
    else if (score >= 80) { verdict = 'GO_TEST'; reasons.push('Evidence is reasonably complete and the unit economics leave room for ads: proceed to a structured test.'); }
    else { verdict = 'TEST_CAUTIOUSLY'; reasons.push(`Research is ${score}% complete: run a small, capped test while you fill the gaps.`); }
  }
  if (viable) reasons.push(`Break-even CPA ${economics.breakEvenCPA}, target CPA ${economics.targetCPA}. Ads must beat the target to protect your margin.`);
  confidence = score >= 80 ? 'medium' : score >= 50 ? 'low' : 'none';
  const gaps = checks.filter((c) => !c.ok).map((c) => c.detail);
  return { score, checks, pricing, patterns, verdict, reasons, confidence, gaps, note: 'Verdict is a decision aid built from your own entries and your economics; it does not predict sales or market size.' };
}
