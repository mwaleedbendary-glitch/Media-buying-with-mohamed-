import { HttpError, notFound } from '../lib/http.js';
import { importRows } from '../lib/importer.js';
import { autoLog } from '../lib/decisionlog.js';
import { z } from 'zod';
import { calculateEconomics, evaluateCampaign } from '../engines/economics.js';
import { buildScalingPlan } from '../engines/scaling.js';
import { simulateBudget, PRESETS } from '../engines/budget.js';
import { parseMetricsCsv, aggregate, summarize, dailySeries, diagnoseFunnel, decidePerformance } from '../engines/performance.js';

const MAX_ROWS = 200000;
const importSchema = z.object({ filename: z.string().trim().max(300).optional(), csv: z.string().min(1) });
const querySchema = z.object({
  level: z.enum(['account', 'campaign', 'adset', 'ad']).default('campaign'),
  product_id: z.coerce.number().int().positive().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const intParam = (v, what) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Invalid ${what} id`);
  return n;
};

const ROW_SQL = `SELECT m.date, m.spend, m.impressions, m.reach, m.clicks, m.lpv, m.vc, m.atc, m.ic, m.purchases, m.revenue,
    a.name AS ad, s.name AS adset, c.name AS campaign
  FROM metrics_daily m JOIN ads a ON a.id = m.ad_id JOIN ad_sets s ON s.id = a.ad_set_id JOIN campaigns c ON c.id = s.campaign_id`;

export function registerPerformanceRoutes(r, { db, getProject, getProduct, getClient, productToEconomicsInput }) {
  const upsertCampaign = db.prepare('INSERT INTO campaigns (project_id, name) VALUES (?, ?) ON CONFLICT(project_id, name) DO UPDATE SET name = name RETURNING id');
  const upsertAdSet = db.prepare('INSERT INTO ad_sets (campaign_id, name) VALUES (?, ?) ON CONFLICT(campaign_id, name) DO UPDATE SET name = name RETURNING id');
  const upsertAd = db.prepare('INSERT INTO ads (ad_set_id, name) VALUES (?, ?) ON CONFLICT(ad_set_id, name) DO UPDATE SET name = name RETURNING id');
  const upsertMetric = db.prepare(`INSERT INTO metrics_daily (ad_id, date, import_id, spend, impressions, reach, clicks, lpv, vc, atc, ic, purchases, revenue)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(ad_id, date) DO UPDATE SET import_id=excluded.import_id, spend=excluded.spend, impressions=excluded.impressions,
      reach=excluded.reach, clicks=excluded.clicks, lpv=excluded.lpv, vc=excluded.vc, atc=excluded.atc, ic=excluded.ic,
      purchases=excluded.purchases, revenue=excluded.revenue`);

  r.post('/projects/:id/imports', (req, res) => {
    const pid = intParam(req.params.id, 'project');
    if (!getProject(req.user.id, pid)) throw notFound('Project');
    const d = importSchema.parse(req.body);
    const parsed = parseMetricsCsv(d.csv);
    if (parsed.rows.length === 0) {
      throw new HttpError(400, 'No valid rows could be imported', parsed.errors.slice(0, 20).map((e) => ({ field: `line ${e.line}`, message: e.message })));
    }
    if (parsed.rows.length > MAX_ROWS) throw new HttpError(400, `Too many rows (max ${MAX_ROWS})`);

    const info = importRows(db, pid, parsed.rows, { source: 'csv', filename: d.filename ?? null, errors: parsed.errors });
    res.status(201).json({ import: info, mapped: parsed.mapped });
  });

  r.get('/projects/:id/imports', (req, res) => {
    const pid = intParam(req.params.id, 'project');
    if (!getProject(req.user.id, pid)) throw notFound('Project');
    const rows = db.prepare(`SELECT i.*, (SELECT COUNT(*) FROM metrics_daily WHERE import_id = i.id) AS rows_live
      FROM imports i WHERE project_id = ? ORDER BY id DESC`).all(pid);
    res.json({ imports: rows.map((x) => ({ ...x, errors: JSON.parse(x.errors) })) });
  });

  r.delete('/projects/:id/imports/:importId', (req, res) => {
    const pid = intParam(req.params.id, 'project');
    if (!getProject(req.user.id, pid)) throw notFound('Project');
    const iid = intParam(req.params.importId, 'import');
    const exists = db.prepare('SELECT 1 FROM imports WHERE id = ? AND project_id = ?').get(iid, pid);
    if (!exists) throw notFound('Import');
    db.prepare('DELETE FROM imports WHERE id = ?').run(iid); // cascades to the metric rows it still owns
    res.json({ ok: true });
  });

  // Shared by the performance and scaling endpoints.
  function analyze(userId, project, { productId, level = 'campaign', from, to }) {
    const where = ['c.project_id = ?']; const args = [project.id];
    if (from) { where.push('m.date >= ?'); args.push(from); }
    if (to) { where.push('m.date <= ?'); args.push(to); }
    const rows = db.prepare(`${ROW_SQL} WHERE ${where.join(' AND ')}`).all(...args);

    let product = null;
    if (productId) {
      product = getProduct(userId, productId);
      if (!product || product.project_id !== project.id) throw notFound('Product');
    } else {
      product = db.prepare('SELECT * FROM products WHERE project_id = ? ORDER BY id LIMIT 1').get(project.id) ?? null;
    }

    let econInput = null; let ctx = null; let econ = null; let unavailable = null;
    if (!product) unavailable = 'Add a product to this project to get profit and decisions.';
    else {
      econInput = productToEconomicsInput(product);
      const e = calculateEconomics(econInput);
      const th = e.thresholds;
      if (!(th.targetCPA > 0) || !(th.breakEvenCPA > 0)) unavailable = 'Target or break-even CPA is 0 for this product; fix its economics first.';
      else {
        ctx = { targetCPA: th.targetCPA, breakEvenCPA: th.breakEvenCPA, trackingVerified: project.tracking_status === 'working' };
        econ = { expectedRevenuePerPurchase: e.perPurchase.expectedRevenue, expectedContributionPerPurchase: e.perPurchase.expectedContributionBeforeAds, breakEvenROAS: th.breakEvenROAS, targetROAS: th.targetROAS };
      }
    }

    const enrich = (m) => {
      const out = { ...m };
      if (econInput && (m.spend > 0 || m.purchases > 0)) {
        const ev = evaluateCampaign(econInput, { spend: m.spend, purchases: m.purchases });
        out.estimatedNetProfit = ev.netProfit;
        out.estimatedRevenue = ev.revenue;
      }
      if (ctx) {
        out.decision = decidePerformance(m, { ...ctx, netProfit: out.estimatedNetProfit });
        out.diagnostics = diagnoseFunnel(m, ctx);
      }
      return out;
    };
    const rowsAt = (lvl) => aggregate(rows, lvl).map(enrich).sort((a, b) => b.spend - a.spend);
    return { rows, product, ctx, econ, unavailable, enrich, rowsAt, level };
  }

  r.get('/projects/:id/performance', (req, res) => {
    const pid = intParam(req.params.id, 'project');
    const project = getProject(req.user.id, pid);
    if (!project) throw notFound('Project');
    const q = querySchema.parse(req.query);
    const a = analyze(req.user.id, project, { productId: q.product_id, level: q.level, from: q.from, to: q.to });
    res.json({
      level: q.level,
      product: a.product ? { id: a.product.id, name: a.product.name } : null,
      trackingVerified: project.tracking_status === 'working',
      thresholds: a.ctx ? { targetCPA: a.ctx.targetCPA, breakEvenCPA: a.ctx.breakEvenCPA } : null,
      unavailableReason: a.unavailable,
      hasData: a.rows.length > 0,
      totals: a.enrich(summarize(a.rows)),
      rows: a.rowsAt(q.level),
      series: dailySeries(a.rows),
      notes: [
        'Creative, audience and placement breakdowns need extra export columns / the Meta API (Phase 6); the ad level is the finest grain available from this CSV.',
        'Estimated profit uses your funnel rates (confirmation/delivery/return), not platform-reported revenue.',
      ],
    });
  });

  // ---------- scaling (Phase 5) ----------
  const scalingSchema = z.object({
    product_id: z.number().int().positive().optional(),
    current_daily: z.number().positive().max(1e12).optional(),
    retargeting: z.boolean().default(true),
    save: z.boolean().default(false),
  });

  r.post('/projects/:id/scaling', (req, res) => {
    const pid = intParam(req.params.id, 'project');
    const project = getProject(req.user.id, pid);
    if (!project) throw notFound('Project');
    const d = scalingSchema.parse(req.body);
    const a = analyze(req.user.id, project, { productId: d.product_id });
    if (a.rows.length === 0) throw new HttpError(400, 'No performance data yet. Import a CSV first.');
    if (!a.ctx) throw new HttpError(400, a.unavailable);
    const client = getClient(req.user.id, project.client_id);
    const month = new Date().toISOString().slice(0, 7);
    const spent = db.prepare(`SELECT COALESCE(SUM(m.spend), 0) AS s FROM metrics_daily m JOIN ads a ON a.id = m.ad_id
      JOIN ad_sets s ON s.id = a.ad_set_id JOIN campaigns c ON c.id = s.campaign_id JOIN projects p ON p.id = c.project_id
      WHERE p.client_id = ? AND m.date LIKE ?`).get(client.id, `${month}%`).s;
    const maxFreq = (() => {
      const days = new Set(a.rows.map((x) => x.date));
      return days.size <= 1 ? summarize(a.rows).frequencyApprox ?? undefined : undefined; // reach is not additive across days
    })();
    const inputs = {
      productName: a.product.name,
      ctx: { targetCPA: a.ctx.targetCPA, breakEvenCPA: a.ctx.breakEvenCPA },
      econ: a.econ,
      currentDaily: d.current_daily,
      dailyLimit: client.daily_budget_limit > 0 ? client.daily_budget_limit : undefined,
      remainingBudget: client.monthly_budget > 0 ? Math.max(0, client.monthly_budget - spent) : undefined,
      maxFrequency: maxFreq,
      retargeting: d.retargeting,
    };
    const plan = buildScalingPlan({
      ...inputs, ctx: a.ctx, adSetRows: a.rowsAt('adset'), adRows: a.rowsAt('ad'), campaignRows: a.rowsAt('campaign'),
    });
    const out = { plan, currency: client.currency, trackingVerified: a.ctx.trackingVerified, product: { id: a.product.id, name: a.product.name } };
    if (d.save) {
      out.id = Number(db.prepare('INSERT INTO scaling_plans (project_id, product_id, inputs, plan, has_winners) VALUES (?,?,?,?,?)')
        .run(pid, a.product.id, JSON.stringify(inputs), JSON.stringify(plan), plan.hasWinners ? 1 : 0).lastInsertRowid);
    }
    if (d.save && plan.hasWinners) {
      const mod = plan.scenarios.find((x) => x.key === 'moderate') ?? plan.scenarios[0];
      autoLog(db, { project_id: pid, product_id: a.product.id, kind: 'scaling_decision', title: `Scaling plan #${out.id}`,
        recommendation: `Raise daily budget from ${plan.current.dailyBudget} to ${mod.recommendedDailyBudget} (${mod.key}). ${plan.disclaimer}`,
        predicted: { metric: 'cpa', value: mod.assumedCpa }, source_ref: `scaling_plan:${out.id}` });
    }
    res.status(d.save ? 201 : 200).json(out);
  });

  r.get('/projects/:id/scaling-plans', (req, res) => {
    const pid = intParam(req.params.id, 'project');
    if (!getProject(req.user.id, pid)) throw notFound('Project');
    const rows = db.prepare('SELECT * FROM scaling_plans WHERE project_id = ? ORDER BY id DESC').all(pid);
    res.json({ plans: rows.map((x) => ({ id: x.id, created_at: x.created_at, has_winners: !!x.has_winners, inputs: JSON.parse(x.inputs), plan: JSON.parse(x.plan) })) });
  });

  // ---------- budget simulator (independent tool) ----------
  const budgetSchema = z.object({
    ad_budget: z.number().positive().max(1e12),
    days: z.number().int().min(1).max(366).optional(),
    allocations: z.record(z.string(), z.number().min(0).max(100)),
    production_costs: z.number().min(0).max(1e12).optional(),
    operational_costs: z.number().min(0).max(1e12).optional(),
    overall_budget: z.number().positive().max(1e12).nullish(),
    product_id: z.number().int().positive().optional(),
    has_winners: z.boolean().optional(),
  });

  r.post('/budget/simulate', (req, res) => {
    const d = budgetSchema.parse(req.body);
    let econIn = {}; let currency = null;
    if (d.product_id) {
      const product = getProduct(req.user.id, d.product_id);
      if (!product) throw notFound('Product');
      const project = getProject(req.user.id, product.project_id);
      currency = getClient(req.user.id, project.client_id).currency;
      const e = calculateEconomics(productToEconomicsInput(product));
      if (e.thresholds.targetCPA > 0 && e.thresholds.breakEvenCPA > 0) {
        econIn = {
          planningCpa: Math.max(e.thresholds.targetCPA, project.previous_cpa ?? 0), targetCpa: e.thresholds.targetCPA,
          breakEvenCpa: e.thresholds.breakEvenCPA, expectedContributionPerPurchase: e.perPurchase.expectedContributionBeforeAds,
        };
      }
    }
    const base = {
      adBudget: d.ad_budget, days: d.days, allocations: d.allocations, productionCosts: d.production_costs,
      operationalCosts: d.operational_costs, overallBudget: d.overall_budget, hasWinners: d.has_winners, ...econIn,
    };
    try {
      const result = simulateBudget(base);
      const presets = Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, simulateBudget({ ...base, allocations: v })]));
      res.json({ result, presets, currency, economicsUsed: !!econIn.planningCpa });
    } catch (e) {
      throw new HttpError(400, e.message, [{ field: 'allocations', message: e.message }]);
    }
  });
  return { analyze };
}

// Per-currency performance summary for the dashboard. Never mixes currencies.
export function dashboardPerformance(db, userId) {
  const rows = db.prepare(`${ROW_SQL.replace('SELECT m.date,', 'SELECT cl.currency, cl.id AS client_id, cl.monthly_budget, m.date,')}
    JOIN projects p ON p.id = c.project_id JOIN clients cl ON cl.id = p.client_id WHERE cl.user_id = ?`).all(userId);
  if (rows.length === 0) return { available: false, message: 'No advertising performance data yet. Import a CSV on a project\'s Performance page (Meta sync arrives in Phase 6).' };
  const month = new Date().toISOString().slice(0, 7);
  const byCur = new Map();
  for (const r of rows) { if (!byCur.has(r.currency)) byCur.set(r.currency, []); byCur.get(r.currency).push(r); }
  const currencies = [...byCur].map(([currency, rs]) => {
    const camps = aggregate(rs, 'campaign').filter((c) => c.spend > 0 && c.roas !== null);
    const sorted = [...camps].sort((a, b) => b.roas - a.roas);
    const ads = aggregate(rs, 'ad').filter((a) => a.spend > 0 && a.roas !== null).sort((a, b) => b.roas - a.roas);
    const budgets = new Map(rs.map((x) => [x.client_id, x.monthly_budget]));
    const monthBudget = [...budgets.values()].reduce((a, b) => a + b, 0);
    const monthSpend = rs.filter((x) => x.date.startsWith(month)).reduce((a, b) => a + b.spend, 0);
    return {
      currency,
      totals: summarize(rs),
      series: dailySeries(rs),
      bestCampaign: sorted[0] ?? null,
      worstCampaign: sorted.length > 1 ? sorted[sorted.length - 1] : null,
      bestAd: ads[0] ?? null,
      activeCampaigns: new Set(rs.filter((x) => x.date >= lastNDays(7) && x.spend > 0).map((x) => x.campaign)).size,
      budgetConsumption: monthBudget > 0 ? { month, spend: Math.round(monthSpend * 100) / 100, budget: monthBudget, pct: Math.round((monthSpend / monthBudget) * 1000) / 10 } : null,
    };
  });
  return { available: true, currencies, note: 'ROAS here is platform-reported. Profit needs a product\'s economics: see each project\'s Performance page.' };
}

function lastNDays(n) {
  return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
}
