// Decision log analytics: how accurate were our predictions? Pure functions.
export const DECISION_KINDS = ['testing_plan', 'creative_tested', 'budget_change', 'scaling_decision', 'optimization', 'campaign_result', 'other'];
export const HIT_TOLERANCE_PCT = 20;
export const MIN_SAMPLES = 5;

const r2 = (n, d = 2) => (Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d : null);

// error > 0 means the actual value came out HIGHER than predicted.
export function forecastError(predicted, actual) {
  if (!predicted || !actual || predicted.metric !== actual.metric) return null;
  const p = Number(predicted.value); const a = Number(actual.value);
  if (!Number.isFinite(p) || !Number.isFinite(a) || p === 0) return null;
  const errorPct = ((a - p) / Math.abs(p)) * 100;
  return { metric: predicted.metric, predicted: p, actual: a, errorPct: r2(errorPct), absErrorPct: r2(Math.abs(errorPct)), hit: Math.abs(errorPct) <= HIT_TOLERANCE_PCT };
}

export function forecastAccuracy(decisions) {
  const groups = new Map();
  for (const d of decisions) {
    const e = forecastError(d.predicted, d.actual);
    if (!e) continue;
    const key = `${d.kind}|${e.metric}`;
    if (!groups.has(key)) groups.set(key, { kind: d.kind, metric: e.metric, items: [] });
    groups.get(key).items.push(e);
  }
  const rows = [...groups.values()].map(({ kind, metric, items }) => {
    const n = items.length;
    const mape = items.reduce((a, b) => a + b.absErrorPct, 0) / n;
    const bias = items.reduce((a, b) => a + b.errorPct, 0) / n;
    return {
      kind, metric, samples: n, meanAbsErrorPct: r2(mape), biasPct: r2(bias), hitRatePct: r2((items.filter((i) => i.hit).length / n) * 100, 0),
      reliable: n >= MIN_SAMPLES,
      reading: n < MIN_SAMPLES
        ? `Only ${n} comparable result(s); at least ${MIN_SAMPLES} are needed before treating this as a pattern.`
        : bias > HIT_TOLERANCE_PCT / 2 ? `Actuals tend to come out ${r2(Math.abs(bias), 0)}% higher than predicted (predictions are optimistic for cost metrics).`
          : bias < -HIT_TOLERANCE_PCT / 2 ? `Actuals tend to come out ${r2(Math.abs(bias), 0)}% lower than predicted.` : 'No consistent bias.',
    };
  });
  return { rows, note: 'Past accuracy is a guide to how much to trust the planning assumptions, not a guarantee about future results.', tolerancePct: HIT_TOLERANCE_PCT };
}
