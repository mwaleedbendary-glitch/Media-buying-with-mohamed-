import { z } from 'zod';
import { HttpError, notFound } from '../lib/http.js';
import { answerQuestion, askClaude, detectIntent } from '../engines/assistant.js';
import { buildScalingPlan } from '../engines/scaling.js';
import { summarize, dailySeries } from '../engines/performance.js';

const schema = z.object({
  question: z.string().trim().min(2).max(1000),
  lang: z.enum(['en', 'ar']).default('en'),
  use_ai: z.boolean().default(false),
});

export function registerAssistantRoutes(r, { db, getProject, getClient, analyze, alertsFor, env = process.env, fetchImpl = fetch }) {
  r.get('/assistant/status', (_req, res) => {
    res.json({ aiConfigured: !!env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5' });
  });

  r.post('/projects/:id/assistant', async (req, res) => {
    const pid = Number(req.params.id);
    if (!Number.isInteger(pid) || pid <= 0) throw new HttpError(400, 'Invalid project id');
    const project = getProject(req.user.id, pid);
    if (!project) throw notFound('Project');
    const d = schema.parse(req.body);

    const a = analyze(req.user.id, project, {});
    const client = getClient(req.user.id, project.client_id);
    const month = new Date().toISOString().slice(0, 7);
    const monthSpend = db.prepare(`SELECT COALESCE(SUM(m.spend),0) AS s FROM metrics_daily m JOIN ads x ON x.id=m.ad_id JOIN ad_sets s ON s.id=x.ad_set_id
      JOIN campaigns c ON c.id=s.campaign_id JOIN projects p ON p.id=c.project_id WHERE p.client_id=? AND m.date LIKE ?`).get(client.id, `${month}%`).s;
    const now = new Date();
    const dim = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
    const hasData = a.rows.length > 0;
    const totals = a.enrich(summarize(a.rows));
    const campaigns = a.rowsAt('campaign');
    const ads = a.rowsAt('ad');

    let scaling = null;
    if (hasData && a.ctx) {
      const days = new Set(a.rows.map((x) => x.date));
      scaling = buildScalingPlan({
        productName: a.product.name, ctx: a.ctx, econ: a.econ,
        dailyLimit: client.daily_budget_limit > 0 ? client.daily_budget_limit : undefined,
        remainingBudget: client.monthly_budget > 0 ? Math.max(0, client.monthly_budget - monthSpend) : undefined,
        maxFrequency: days.size <= 1 ? summarize(a.rows).frequencyApprox ?? undefined : undefined,
        retargeting: true, adSetRows: a.rowsAt('adset'), adRows: ads, campaignRows: campaigns,
      });
    }
    let testingPlan = null;
    if (a.product) {
      const row = db.prepare('SELECT plan FROM testing_plans WHERE product_id = ? ORDER BY id DESC LIMIT 1').get(a.product.id);
      if (row) testingPlan = JSON.parse(row.plan);
    }

    const ctx = {
      lang: d.lang, currency: client.currency, hasData, totals, campaigns, ads, rawRows: a.rows, series: dailySeries(a.rows),
      thresholds: a.ctx ? { targetCPA: a.ctx.targetCPA, breakEvenCPA: a.ctx.breakEvenCPA, breakEvenROAS: a.econ?.breakEvenROAS ?? null } : null,
      trackingVerified: project.tracking_status === 'working', product: a.product, unavailable: a.unavailable,
      alerts: alertsFor(req.user.id, project).alerts, scaling, testingPlan, client, monthSpend, daysLeftInMonth: dim - now.getUTCDate() + 1,
    };
    const answer = answerQuestion(d.question, ctx);
    let ai = null;
    if (d.use_ai) {
      if (!env.ANTHROPIC_API_KEY) ai = { text: null, error: 'AI is not configured on the server (set ANTHROPIC_API_KEY).' };
      else {
        const summary = {
          currency: client.currency, trackingVerified: ctx.trackingVerified, thresholds: ctx.thresholds, totals: { ...totals, decision: undefined },
          campaigns: campaigns.slice(0, 10).map((c) => ({ name: c.name, spend: c.spend, purchases: c.purchases, cpa: c.cpa, roas: c.roas, days: c.days, decision: c.decision?.decision })),
          alerts: ctx.alerts.slice(0, 8).map((x) => x.message),
        };
        ai = await askClaude({ apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', fetchImpl, question: d.question, ctxSummary: summary, engineAnswer: { title: answer.title, lines: answer.lines }, lang: d.lang });
      }
    }
    res.json({ answer, ai, intent: detectIntent(d.question) });
  });
}
