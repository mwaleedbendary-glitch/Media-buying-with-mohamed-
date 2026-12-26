import { Router } from 'express';
import { insertRow, updateRow, parseJsonCols } from '../db/index.js';
import { HttpError, notFound } from '../lib/http.js';
import {
  hashPassword, verifyPassword, signToken, setAuthCookie, requireAuth, createLoginLimiter, COOKIE,
} from '../lib/auth.js';
import {
  registerSchema, loginSchema, prefsSchema,
  clientCreateSchema, clientUpdateSchema,
  projectCreateSchema, projectUpdateSchema,
  productCreateSchema, productUpdateSchema, JSON_COLS, testingPlanSchema, evaluateItemsSchema,
} from '../lib/schemas.js';
import { calculateEconomics, evaluateCampaign, orderLedger } from '../engines/economics.js';
import { buildTestingPlan, evaluateTestItem } from '../engines/testing.js';
import { registerPerformanceRoutes, dashboardPerformance } from './performance.js';
import { registerOpsRoutes } from './ops.js';
import { registerAssistantRoutes } from './assistant.js';
import { registerCreativeRoutes } from './creatives.js';
import { registerMetaRoutes } from './meta.js';
import { registerResearchRoutes } from './research.js';
import { registerDemoRoutes } from './demo.js';
import { autoLog } from '../lib/decisionlog.js';

const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const intParam = (v, what) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Invalid ${what} id`);
  return n;
};

export function productToEconomicsInput(p) {
  return {
    price: p.price,
    aov: p.aov ?? undefined,
    productCost: p.product_cost,
    shippingCost: p.shipping_cost,
    returnShippingCost: p.return_shipping_cost ?? undefined,
    packagingCost: p.packaging_cost,
    paymentFeePct: p.payment_fee_pct,
    paymentFeeFixed: p.payment_fee_fixed,
    otherCosts: p.other_costs,
    confirmationRate: p.confirmation_rate,
    deliveryRate: p.delivery_rate,
    returnRate: p.return_rate ?? undefined,
    returnedProductRecoveryRate: p.returned_product_recovery_rate,
    desiredMargin: p.desired_margin,
  };
}

export function buildRoutes(db, jwtSecret, opts = {}) {
  const r = Router();
  const auth = requireAuth(db, jwtSecret);
  const limiter = createLoginLimiter();

  // ---------- ownership-scoped lookups (data isolation) ----------
  const getClient = (userId, id) =>
    db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').get(id, userId);
  const getProject = (userId, id) =>
    db.prepare(`SELECT p.* FROM projects p JOIN clients c ON c.id = p.client_id
                WHERE p.id = ? AND c.user_id = ?`).get(id, userId);
  const getProduct = (userId, id) =>
    db.prepare(`SELECT pr.* FROM products pr JOIN projects p ON p.id = pr.project_id
                JOIN clients c ON c.id = p.client_id WHERE pr.id = ? AND c.user_id = ?`).get(id, userId);
  const outClient = (row) => parseJsonCols(row, JSON_COLS.clients);
  const outProduct = (row) => parseJsonCols(row, JSON_COLS.products);

  // ---------- auth ----------
  r.post('/auth/register', (req, res) => {
    const d = registerSchema.parse(req.body);
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(d.email)) {
      throw new HttpError(409, 'An account with this email already exists');
    }
    const id = insertRow(db, 'users', { email: d.email, name: d.name, password_hash: hashPassword(d.password) });
    const user = db.prepare('SELECT id, email, name, locale, theme FROM users WHERE id = ?').get(id);
    setAuthCookie(res, signToken(jwtSecret, user));
    res.status(201).json({ user });
  });

  r.post('/auth/login', (req, res) => {
    const d = loginSchema.parse(req.body);
    limiter.check(req, d.email);
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(d.email);
    // Always run a hash comparison so timing does not reveal whether the account exists.
    const ok = verifyPassword(d.password, row?.password_hash ?? 'scrypt$00$00');
    if (!row || !ok) {
      limiter.fail(req, d.email);
      throw new HttpError(401, 'Invalid email or password');
    }
    limiter.reset(req, d.email);
    const user = { id: row.id, email: row.email, name: row.name, locale: row.locale, theme: row.theme };
    setAuthCookie(res, signToken(jwtSecret, user));
    res.json({ user });
  });

  r.post('/auth/logout', (_req, res) => {
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  r.get('/auth/me', auth, (req, res) => res.json({ user: req.user }));

  r.patch('/auth/preferences', auth, (req, res) => {
    const d = defined(prefsSchema.parse(req.body));
    updateRow(db, 'users', req.user.id, d, [], false);
    res.json({ user: db.prepare('SELECT id, email, name, locale, theme FROM users WHERE id = ?').get(req.user.id) });
  });

  const metaAuthed = registerMetaRoutes(r, { db, jwtSecret, getProject, getClient, env: opts.env ?? process.env, fetchImpl: opts.fetchImpl ?? fetch, sleepImpl: opts.sleepImpl });

  // Everything below requires authentication.
  r.use(auth);
  metaAuthed(r);

  // ---------- clients ----------
  r.get('/clients', (req, res) => {
    const rows = db.prepare('SELECT * FROM clients WHERE user_id = ? ORDER BY name COLLATE NOCASE').all(req.user.id);
    res.json({ clients: rows.map(outClient) });
  });
  r.post('/clients', (req, res) => {
    const d = clientCreateSchema.parse(req.body);
    const id = insertRow(db, 'clients', { user_id: req.user.id, ...defined(d) }, JSON_COLS.clients);
    res.status(201).json({ client: outClient(getClient(req.user.id, id)) });
  });
  r.get('/clients/:id', (req, res) => {
    const c = getClient(req.user.id, intParam(req.params.id, 'client'));
    if (!c) throw notFound('Client');
    res.json({ client: outClient(c) });
  });
  r.patch('/clients/:id', (req, res) => {
    const id = intParam(req.params.id, 'client');
    if (!getClient(req.user.id, id)) throw notFound('Client');
    updateRow(db, 'clients', id, defined(clientUpdateSchema.parse(req.body)), JSON_COLS.clients);
    res.json({ client: outClient(getClient(req.user.id, id)) });
  });
  r.delete('/clients/:id', (req, res) => {
    const id = intParam(req.params.id, 'client');
    if (!getClient(req.user.id, id)) throw notFound('Client');
    db.prepare('DELETE FROM clients WHERE id = ?').run(id); // cascades to projects/products
    res.json({ ok: true });
  });

  // ---------- projects ----------
  r.get('/projects', (req, res) => {
    const clientId = req.query.client_id ? intParam(req.query.client_id, 'client') : null;
    const rows = db.prepare(`
      SELECT p.*, c.name AS client_name, c.currency AS client_currency,
             (SELECT COUNT(*) FROM products WHERE project_id = p.id) AS product_count
      FROM projects p JOIN clients c ON c.id = p.client_id
      WHERE c.user_id = ? ${clientId ? 'AND p.client_id = ?' : ''}
      ORDER BY p.created_at DESC`).all(...(clientId ? [req.user.id, clientId] : [req.user.id]));
    res.json({ projects: rows });
  });
  r.post('/projects', (req, res) => {
    const d = projectCreateSchema.parse(req.body);
    if (!getClient(req.user.id, d.client_id)) throw notFound('Client');
    const id = insertRow(db, 'projects', defined(d));
    res.status(201).json({ project: getProject(req.user.id, id) });
  });
  r.get('/projects/:id', (req, res) => {
    const p = getProject(req.user.id, intParam(req.params.id, 'project'));
    if (!p) throw notFound('Project');
    res.json({ project: p });
  });
  r.patch('/projects/:id', (req, res) => {
    const id = intParam(req.params.id, 'project');
    const existing = getProject(req.user.id, id);
    if (!existing) throw notFound('Project');
    const d = defined(projectUpdateSchema.parse(req.body));
    const start = d.start_date !== undefined ? d.start_date : existing.start_date;
    const end = d.end_date !== undefined ? d.end_date : existing.end_date;
    if (start && end && end < start) throw new HttpError(400, 'End date must be on or after start date');
    updateRow(db, 'projects', id, d);
    res.json({ project: getProject(req.user.id, id) });
  });
  r.delete('/projects/:id', (req, res) => {
    const id = intParam(req.params.id, 'project');
    if (!getProject(req.user.id, id)) throw notFound('Project');
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // ---------- products ----------
  r.get('/projects/:id/products', (req, res) => {
    const pid = intParam(req.params.id, 'project');
    if (!getProject(req.user.id, pid)) throw notFound('Project');
    const rows = db.prepare('SELECT * FROM products WHERE project_id = ? ORDER BY created_at').all(pid);
    res.json({ products: rows.map(outProduct) });
  });
  r.post('/projects/:id/products', (req, res) => {
    const pid = intParam(req.params.id, 'project');
    if (!getProject(req.user.id, pid)) throw notFound('Project');
    const d = productCreateSchema.parse(req.body);
    const id = insertRow(db, 'products', { project_id: pid, ...defined(d) }, JSON_COLS.products);
    res.status(201).json({ product: outProduct(getProduct(req.user.id, id)) });
  });
  r.get('/products/:id', (req, res) => {
    const p = getProduct(req.user.id, intParam(req.params.id, 'product'));
    if (!p) throw notFound('Product');
    res.json({ product: outProduct(p) });
  });
  r.patch('/products/:id', (req, res) => {
    const id = intParam(req.params.id, 'product');
    const existing = getProduct(req.user.id, id);
    if (!existing) throw notFound('Product');
    const d = defined(productUpdateSchema.parse(req.body));
    // Cross-field check against stored values when only one of the pair is sent.
    const del = d.delivery_rate ?? existing.delivery_rate;
    const ret = d.return_rate !== undefined ? d.return_rate : existing.return_rate;
    if (ret != null && del + ret > 1 + 1e-9) throw new HttpError(400, 'Delivery rate + return rate cannot exceed 100%');
    updateRow(db, 'products', id, d, JSON_COLS.products);
    res.json({ product: outProduct(getProduct(req.user.id, id)) });
  });
  r.delete('/products/:id', (req, res) => {
    const id = intParam(req.params.id, 'product');
    if (!getProduct(req.user.id, id)) throw notFound('Product');
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // Economics for a stored product. Optional ?spend=&purchases= evaluates real campaign numbers.
  r.get('/products/:id/economics', (req, res) => {
    const p = getProduct(req.user.id, intParam(req.params.id, 'product'));
    if (!p) throw notFound('Product');
    const input = productToEconomicsInput(p);
    const economics = calculateEconomics(input);
    if (p.avg_delivered_order_value && Math.abs(p.avg_delivered_order_value - p.price) / p.price > 0.1) {
      economics.warnings.push('Average delivered order value differs from the selling price by more than 10%; per-order costs assume a single unit sold at the selling price.');
    }
    const out = { economics };
    if (req.query.spend !== undefined || req.query.purchases !== undefined) {
      out.campaign = evaluateCampaign(input, { spend: req.query.spend, purchases: req.query.purchases });
    }
    res.json(out);
  });


  // ---------- testing planner (Phase 3) ----------
  // Loads product + project + client for a product the user owns, with the economics thresholds.
  const testingContext = (userId, productId) => {
    const product = getProduct(userId, productId);
    if (!product) throw notFound('Product');
    const project = getProject(userId, product.project_id);
    const client = getClient(userId, project.client_id);
    const thresholds = calculateEconomics(productToEconomicsInput(product)).thresholds;
    return { product, project, client, thresholds };
  };
  const requirePositive = (v, field, msg) => {
    if (!(v > 0)) throw new HttpError(400, msg, [{ field, message: msg }]);
    return v;
  };

  r.post('/products/:id/testing-plan', (req, res) => {
    const pid = intParam(req.params.id, 'product');
    const d = testingPlanSchema.parse(req.body);
    const { project, client, thresholds } = testingContext(req.user.id, pid);
    requirePositive(thresholds.targetCPA, 'desired_margin',
      'Target CPA is 0: at this price, cost structure and funnel the product cannot reach the desired margin. Fix the economics first.');
    const inputs = {
      testingBudget: requirePositive(d.testing_budget ?? client.monthly_budget, 'testing_budget',
        'Enter a testing budget (the client has no monthly budget set).'),
      dailyBudgetLimit: requirePositive(d.daily_budget_limit ?? client.daily_budget_limit, 'daily_budget_limit',
        'Enter a daily budget limit (the client has none set).'),
      targetCPA: thresholds.targetCPA,
      breakEvenCPA: requirePositive(thresholds.breakEvenCPA, 'price', 'Break-even CPA is 0: the product is unprofitable before ads.'),
      creativeCount: d.creative_count,
      previousCPA: d.previous_cpa ?? project.previous_cpa ?? null,
    };
    const plan = buildTestingPlan(inputs);
    const out = { inputs, plan, currency: client.currency };
    if (d.save) {
      out.id = insertRow(db, 'testing_plans', {
        product_id: pid, inputs: JSON.stringify(inputs), plan: JSON.stringify(plan), feasible: plan.feasible ? 1 : 0,
      });
      if (plan.feasible) {
        autoLog(db, { project_id: project.id, product_id: pid, kind: 'testing_plan', title: `Testing plan #${out.id}`,
          recommendation: `${plan.structure.adSets} ad set(s) x ${plan.structure.adsPerAdSet} ads, ${plan.structure.budgetType}, ${plan.budget.dailyTotal}/day for ${plan.duration.initialDays} days (total ${plan.budget.totalTestingBudget}).`,
          predicted: { metric: 'cpa', value: plan.planningCPA }, source_ref: `testing_plan:${out.id}` });
      }
    }
    res.status(d.save ? 201 : 200).json(out);
  });

  r.get('/products/:id/testing-plans', (req, res) => {
    const pid = intParam(req.params.id, 'product');
    if (!getProduct(req.user.id, pid)) throw notFound('Product');
    const rows = db.prepare('SELECT * FROM testing_plans WHERE product_id = ? ORDER BY id DESC').all(pid);
    res.json({ plans: rows.map((x) => ({ id: x.id, created_at: x.created_at, feasible: !!x.feasible, inputs: JSON.parse(x.inputs), plan: JSON.parse(x.plan) })) });
  });

  // Judge tested items against this product's thresholds. Tracking counts as verified only if the project says "working".
  r.post('/products/:id/testing/evaluate', (req, res) => {
    const pid = intParam(req.params.id, 'product');
    const d = evaluateItemsSchema.parse(req.body);
    const { project, thresholds } = testingContext(req.user.id, pid);
    requirePositive(thresholds.targetCPA, 'desired_margin', 'Target CPA is 0; fix the product economics first.');
    const ctx = {
      targetCPA: thresholds.targetCPA,
      breakEvenCPA: requirePositive(thresholds.breakEvenCPA, 'price', 'Break-even CPA is 0.'),
      trackingVerified: project.tracking_status === 'working',
    };
    res.json({
      trackingVerified: ctx.trackingVerified,
      results: d.items.map((it) => ({ name: it.name ?? null, ...evaluateTestItem(it, ctx) })),
    });
  });

  const perf = registerPerformanceRoutes(r, { db, getProject, getProduct, getClient, productToEconomicsInput });
  const ops = registerOpsRoutes(r, { db, getProject, getProduct, getClient, analyze: perf.analyze });
  registerCreativeRoutes(r, { db, getProject, getProduct, getClient, analyze: perf.analyze, productToEconomicsInput, dataDir: opts.dataDir });
  registerResearchRoutes(r, { db, jwtSecret, getProject, getClient, productToEconomicsInput, env: opts.env ?? process.env, fetchImpl: opts.fetchImpl ?? fetch });
  registerDemoRoutes(r, { db });
  registerAssistantRoutes(r, { db, getProject, getClient, analyze: perf.analyze, alertsFor: ops.alertsFor, env: opts.env ?? process.env, fetchImpl: opts.fetchImpl ?? fetch });

  // ---------- stateless economics (calculator) ----------
  r.post('/economics/calculate', (req, res) => res.json({ economics: calculateEconomics(req.body) }));
  r.post('/economics/evaluate', (req, res) => {
    const { inputs, spend, purchases } = req.body ?? {};
    res.json({ campaign: evaluateCampaign(inputs, { spend, purchases }) });
  });
  r.post('/economics/ledger', (req, res) => {
    const { inputs, orders, adSpend } = req.body ?? {};
    if (!Array.isArray(orders)) throw new HttpError(400, 'orders must be an array');
    if (orders.length > 100000) throw new HttpError(400, 'Too many orders in one request');
    res.json({ ledger: orderLedger(inputs, orders, adSpend) });
  });

  // ---------- dashboard (Phase 1: setup + economics; no ad performance yet) ----------
  r.get('/dashboard', (req, res) => {
    const uid = req.user.id;
    const clients = db.prepare('SELECT * FROM clients WHERE user_id = ?').all(uid).map(outClient);
    const projects = db.prepare(`SELECT p.* FROM projects p JOIN clients c ON c.id = p.client_id WHERE c.user_id = ?`).all(uid);
    const products = db.prepare(`SELECT pr.*, p.name AS project_name, c.name AS client_name, c.currency
      FROM products pr JOIN projects p ON p.id = pr.project_id JOIN clients c ON c.id = p.client_id
      WHERE c.user_id = ?`).all(uid);

    const productSummaries = products.map((pr) => {
      let thresholds = null; let warnings = []; let error = null;
      try {
        const e = calculateEconomics(productToEconomicsInput(pr));
        thresholds = e.thresholds; warnings = e.warnings;
      } catch (err) { error = err.message; }
      return {
        id: pr.id, name: pr.name, project_name: pr.project_name, client_name: pr.client_name,
        currency: pr.currency, price: pr.price, thresholds, warnings, error,
      };
    });

    const byCurrency = {};
    for (const c of clients) byCurrency[c.currency] = (byCurrency[c.currency] ?? 0) + c.monthly_budget;
    res.json({
      counts: {
        clients: clients.length,
        projects: projects.length,
        activeProjects: projects.filter((p) => p.status === 'active').length,
        products: products.length,
      },
      monthlyBudgetByCurrency: byCurrency, // never summed across currencies
      products: productSummaries,
      performanceData: dashboardPerformance(db, uid),
      demo: clients.some((c) => c.is_demo === 1),
      alerts: (() => {
        const sev = { high: 0, medium: 1, low: 2 };
        const items = projects.flatMap((p) => ops.alertsFor(uid, p).alerts.map((a) => ({ ...a, project_id: p.id, project_name: p.name })));
        items.sort((a, b) => sev[a.severity] - sev[b.severity]);
        return { total: items.length, high: items.filter((x) => x.severity === 'high').length, items: items.slice(0, 8) };
      })(),
    });
  });

  return r;
}
