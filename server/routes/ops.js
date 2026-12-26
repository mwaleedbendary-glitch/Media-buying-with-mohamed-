import { z } from 'zod';
import ExcelJS from 'exceljs';
import { HttpError, notFound } from '../lib/http.js';
import { evaluateAlerts, DEFAULT_ALERT_SETTINGS } from '../engines/alerts.js';
import { DECISION_KINDS, forecastAccuracy, forecastError } from '../engines/decisions.js';
import { resolvePeriod, buildReport, reportToCsv, AD_COLUMNS } from '../engines/reports.js';
import { summarize } from '../engines/performance.js';

const intParam = (v, what) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Invalid ${what} id`);
  return n;
};
const metricSchema = z.object({ metric: z.enum(['cpa', 'roas', 'spend', 'purchases', 'profit']), value: z.number().finite() });
const decisionCreate = z.object({
  kind: z.enum(DECISION_KINDS), title: z.string().trim().min(1).max(300), recommendation: z.string().trim().max(5000).nullish(),
  predicted: metricSchema.nullish(), actual: metricSchema.nullish(), outcome_note: z.string().trim().max(5000).nullish(), product_id: z.number().int().positive().nullish(),
});
const decisionPatch = decisionCreate.omit({ kind: true, product_id: true }).partial();
const settingsSchema = z.object({
  cpaAbovePct: z.number().min(0).max(1000), roasBelow: z.number().min(0).max(1000).nullable(), spendSpikePct: z.number().min(1).max(1000),
  budgetUsedPct: z.number().min(1).max(200), deteriorationPct: z.number().min(1).max(1000), frequencyMax: z.number().min(1).max(50),
  windowDays: z.number().int().min(1).max(14), staleDays: z.number().int().min(1).max(60), minPurchasesForTrend: z.number().int().min(1).max(100),
}).partial().strict();
const reportQuery = z.object({
  kind: z.enum(['daily', 'weekly', 'monthly', 'custom']).default('weekly'),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  lang: z.enum(['en', 'ar']).default('en'), product_id: z.coerce.number().int().positive().optional(),
});

const parseDecision = (x) => ({ ...x, predicted: x.predicted ? JSON.parse(x.predicted) : null, actual: x.actual ? JSON.parse(x.actual) : null });

export function registerOpsRoutes(r, { db, getProject, getProduct, getClient, analyze }) {
  const need = (req) => {
    const id = intParam(req.params.id, 'project');
    const p = getProject(req.user.id, id);
    if (!p) throw notFound('Project');
    return p;
  };

  // ---------- alerts ----------
  const settingsFor = (pid) => {
    const row = db.prepare('SELECT settings FROM alert_settings WHERE project_id = ?').get(pid);
    return { ...DEFAULT_ALERT_SETTINGS, ...(row ? JSON.parse(row.settings) : {}) };
  };
  function alertsFor(userId, project) {
    const a = analyze(userId, project, {});
    const client = getClient(userId, project.client_id);
    const month = new Date().toISOString().slice(0, 7);
    const monthSpend = db.prepare(`SELECT COALESCE(SUM(m.spend),0) AS s FROM metrics_daily m JOIN ads x ON x.id=m.ad_id JOIN ad_sets s ON s.id=x.ad_set_id
      JOIN campaigns c ON c.id=s.campaign_id JOIN projects p ON p.id=c.project_id WHERE p.client_id=? AND m.date LIKE ?`).get(client.id, `${month}%`).s;
    const now = new Date();
    const all = evaluateAlerts({
      rows: a.rows, ctx: a.ctx, breakEvenROAS: a.econ?.breakEvenROAS ?? null, project,
      budget: client.monthly_budget > 0 ? { monthSpend, monthBudget: client.monthly_budget, daysElapsed: now.getUTCDate(), month } : null,
      settings: settingsFor(project.id),
    });
    const dismissed = new Set(db.prepare('SELECT alert_key FROM alert_dismissals WHERE project_id = ?').all(project.id).map((x) => x.alert_key));
    return { alerts: all.filter((x) => !dismissed.has(x.key)), dismissedCount: all.filter((x) => dismissed.has(x.key)).length, all };
  }

  r.get('/projects/:id/alerts', (req, res) => {
    const p = need(req);
    const { alerts, dismissedCount } = alertsFor(req.user.id, p);
    res.json({ alerts, dismissedCount, settings: settingsFor(p.id), defaults: DEFAULT_ALERT_SETTINGS });
  });
  r.put('/projects/:id/alert-settings', (req, res) => {
    const p = need(req);
    const d = settingsSchema.parse(req.body);
    db.prepare('INSERT INTO alert_settings (project_id, settings) VALUES (?, ?) ON CONFLICT(project_id) DO UPDATE SET settings = excluded.settings').run(p.id, JSON.stringify(d));
    res.json({ settings: settingsFor(p.id) });
  });
  r.post('/projects/:id/alerts/dismiss', (req, res) => {
    const p = need(req);
    const { key } = z.object({ key: z.string().min(1).max(200) }).parse(req.body);
    db.prepare('INSERT OR IGNORE INTO alert_dismissals (project_id, alert_key) VALUES (?, ?)').run(p.id, key);
    res.json({ ok: true });
  });
  r.delete('/projects/:id/alerts/dismissals', (req, res) => {
    db.prepare('DELETE FROM alert_dismissals WHERE project_id = ?').run(need(req).id);
    res.json({ ok: true });
  });

  // ---------- decision log ----------
  r.get('/projects/:id/decisions', (req, res) => {
    const p = need(req);
    const rows = db.prepare('SELECT * FROM decisions WHERE project_id = ? ORDER BY id DESC').all(p.id).map(parseDecision);
    res.json({ decisions: rows.map((d) => ({ ...d, error: forecastError(d.predicted, d.actual) })), accuracy: forecastAccuracy(rows) });
  });
  r.post('/projects/:id/decisions', (req, res) => {
    const p = need(req);
    const d = decisionCreate.parse(req.body);
    if (d.product_id) { const pr = getProduct(req.user.id, d.product_id); if (!pr || pr.project_id !== p.id) throw notFound('Product'); }
    const id = Number(db.prepare(`INSERT INTO decisions (project_id, product_id, kind, title, recommendation, predicted, actual, outcome_note, source, actual_recorded_at)
      VALUES (?,?,?,?,?,?,?,?, 'manual', ?)`).run(p.id, d.product_id ?? null, d.kind, d.title, d.recommendation ?? null,
      d.predicted ? JSON.stringify(d.predicted) : null, d.actual ? JSON.stringify(d.actual) : null, d.outcome_note ?? null, d.actual ? new Date().toISOString() : null).lastInsertRowid);
    res.status(201).json({ decision: parseDecision(db.prepare('SELECT * FROM decisions WHERE id = ?').get(id)) });
  });
  const ownedDecision = (req) => {
    const id = intParam(req.params.id, 'decision');
    const d = db.prepare('SELECT * FROM decisions WHERE id = ?').get(id);
    if (!d || !getProject(req.user.id, d.project_id)) throw notFound('Decision');
    return d;
  };
  r.patch('/decisions/:id', (req, res) => {
    const d = ownedDecision(req);
    const b = decisionPatch.parse(req.body);
    const sets = []; const vals = [];
    for (const k of ['title', 'recommendation', 'outcome_note']) if (b[k] !== undefined) { sets.push(`${k} = ?`); vals.push(b[k]); }
    if (b.predicted !== undefined) { sets.push('predicted = ?'); vals.push(b.predicted ? JSON.stringify(b.predicted) : null); }
    if (b.actual !== undefined) { sets.push('actual = ?', 'actual_recorded_at = ?'); vals.push(b.actual ? JSON.stringify(b.actual) : null, b.actual ? new Date().toISOString() : null); }
    if (sets.length) db.prepare(`UPDATE decisions SET ${sets.join(', ')} WHERE id = ?`).run(...vals, d.id);
    res.json({ decision: parseDecision(db.prepare('SELECT * FROM decisions WHERE id = ?').get(d.id)) });
  });
  r.delete('/decisions/:id', (req, res) => {
    db.prepare('DELETE FROM decisions WHERE id = ?').run(ownedDecision(req).id);
    res.json({ ok: true });
  });
  // Fill "actual" from imported data since the decision was logged (or an explicit range).
  r.post('/decisions/:id/fill-actual', (req, res) => {
    const d = ownedDecision(req);
    const project = getProject(req.user.id, d.project_id);
    const b = z.object({ metric: z.enum(['cpa', 'roas', 'spend', 'purchases']).optional(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.body ?? {});
    const metric = b.metric ?? (d.predicted ? JSON.parse(d.predicted).metric : 'cpa');
    const from = b.from ?? d.created_at.slice(0, 10);
    const a = analyze(req.user.id, project, { from, to: b.to });
    if (a.rows.length === 0) throw new HttpError(400, `No imported data on or after ${from}. Import data covering the period first, or enter the actual value manually.`);
    const t = summarize(a.rows);
    const value = { cpa: t.cpa, roas: t.roas, spend: t.spend, purchases: t.purchases }[metric];
    if (value === null || value === undefined) throw new HttpError(400, `${metric.toUpperCase()} cannot be computed from this data (no purchases or no spend).`);
    db.prepare('UPDATE decisions SET actual = ?, actual_recorded_at = ? WHERE id = ?').run(JSON.stringify({ metric, value }), new Date().toISOString(), d.id);
    res.json({ decision: parseDecision(db.prepare('SELECT * FROM decisions WHERE id = ?').get(d.id)), basis: { from, to: b.to ?? null, days: t.days } });
  });

  // ---------- reports ----------
  function makeReport(req) {
    const p = need(req);
    const q = reportQuery.parse(req.query);
    const a = analyze(req.user.id, p, { productId: q.product_id });
    const anchor = a.rows.length ? a.rows.reduce((m, x) => (x.date > m ? x.date : m), '') : new Date().toISOString().slice(0, 10);
    let period;
    try { period = resolvePeriod(q.kind, anchor, q.from, q.to); } catch (e) { throw new HttpError(400, e.message); }
    const client = getClient(req.user.id, p.client_id);
    const decisions = db.prepare('SELECT id, kind, title, created_at FROM decisions WHERE project_id = ?').all(p.id);
    const { alerts } = alertsFor(req.user.id, p);
    const report = buildReport({
      lang: q.lang, period, currency: client.currency, rows: a.rows,
      enrichRows: (list) => list.map(a.enrich), totalsEnriched: a.enrich,
      thresholds: a.ctx ? { targetCPA: a.ctx.targetCPA, breakEvenCPA: a.ctx.breakEvenCPA } : null,
      alerts, decisions, trackingVerified: p.tracking_status === 'working', product: a.product, project: p, client,
    });
    if (a.unavailable) report.notes.unshift(`Profit and decisions unavailable: ${a.unavailable}`);
    return { report, q, p };
  }
  const fname = (p, q, ext) => `report-${p.name.replace(/[^\w-]+/g, '_')}-${q.kind}.${ext}`;

  r.get('/projects/:id/report', (req, res) => res.json({ report: makeReport(req).report }));
  r.get('/projects/:id/report.csv', (req, res) => {
    const { report, p, q } = makeReport(req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fname(p, q, 'csv')}"`);
    res.send(reportToCsv(report));
  });
  r.get('/projects/:id/report.xlsx', async (req, res) => {
    const { report, p, q } = makeReport(req);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'MediaBuyer OS';
    const sum = wb.addWorksheet('Summary');
    sum.addRow(['Report', `${report.meta.client ?? ''} / ${report.meta.project ?? ''}`]);
    sum.addRow(['Period', `${report.meta.period.from} to ${report.meta.period.to} (${report.meta.period.kind})`]);
    sum.addRow(['Currency', report.meta.currency]);
    sum.addRow([]);
    for (const l of report.executiveSummary) sum.addRow([l]);
    sum.addRow([]);
    sum.addRow(['Next actions']);
    for (const l of report.nextActionPlan) sum.addRow([l]);
    sum.getColumn(1).width = 28; sum.getColumn(2).width = 60;
    const table = (name, list) => {
      const ws = wb.addWorksheet(name);
      ws.addRow([...AD_COLUMNS, 'decision']).font = { bold: true };
      for (const x of list) ws.addRow([...AD_COLUMNS.map((c) => x[c] ?? null), x.decision?.decision ?? null]);
      ws.getColumn(1).width = 44;
    };
    table('Campaigns', report.campaignPerformance); table('Ad sets', report.adSets); table('Ads', report.creativePerformance);
    const daily = wb.addWorksheet('Daily');
    daily.addRow(['date', 'spend', 'revenue', 'purchases', 'cpa', 'roas']).font = { bold: true };
    report.spendAndRevenue.series.forEach((s, i) => { const c = report.cpaAndRoas.series[i]; daily.addRow([s.date, s.spend, s.revenue, s.purchases, c?.cpa ?? null, c?.roas ?? null]); });
    const fun = wb.addWorksheet('Funnel');
    for (const [k, v] of Object.entries(report.funnelAnalysis)) fun.addRow([k, v]);
    const pr = wb.addWorksheet('Problems');
    pr.addRow(['scope', 'code', 'severity', 'observed', 'possible causes', 'investigation', 'suggested action']).font = { bold: true };
    for (const x of report.problems) pr.addRow([x.scope, x.code, x.severity, x.observed, x.possibleCauses.join('; '), x.investigation, x.suggestedAction]);
    const rec = wb.addWorksheet('Recommendations');
    rec.addRow(['campaign', 'decision', 'confidence', 'reason', 'financial impact', 'next action']).font = { bold: true };
    for (const x of report.recommendations) rec.addRow([x.campaign, x.decision, x.confidence, x.reason, x.financialImpact, x.nextAction]);
    const buf = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fname(p, q, 'xlsx')}"`);
    res.send(Buffer.from(buf));
  });

  return { alertsFor };
}
