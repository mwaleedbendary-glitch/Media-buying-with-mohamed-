import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db/index.js';
import { createApp } from '../server/app.js';

let server; let base; let db;

before(async () => {
  db = openDb(':memory:');
  server = createApp(db, 'test-secret').listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

// Minimal cookie-jar client
function client() {
  let cookie = '';
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json, setCookie: set };
  };
  return {
    get: (p) => call('GET', p), post: (p, b) => call('POST', p, b),
    patch: (p, b) => call('PATCH', p, b), put: (p, b) => call('PUT', p, b), del: (p) => call('DELETE', p), cookie: () => cookie,
  };
}

async function signup(email, name = 'Tester') {
  const c = client();
  const r = await c.post('/auth/register', { email, name, password: 'correct-horse-9' });
  assert.equal(r.status, 201);
  return c;
}

const productBody = {
  name: 'Posture Corrector', price: 500, product_cost: 150, shipping_cost: 50, packaging_cost: 10,
  confirmation_rate: 0.7, delivery_rate: 0.8, desired_margin: 0.1,
};

test('auth: register sets an httpOnly cookie, me works, bad creds rejected', async () => {
  const c = client();
  const r = await c.post('/auth/register', { email: 'a@x.com', name: 'A', password: 'password123' });
  assert.equal(r.status, 201);
  assert.match(r.setCookie, /HttpOnly/i);
  assert.equal(r.body.user.password_hash, undefined);
  assert.equal((await c.get('/auth/me')).body.user.email, 'a@x.com');

  assert.equal((await client().post('/auth/register', { email: 'a@x.com', name: 'A', password: 'password123' })).status, 409);
  assert.equal((await client().post('/auth/register', { email: 'bad', name: 'A', password: 'password123' })).status, 400);
  assert.equal((await client().post('/auth/register', { email: 'b@x.com', name: 'B', password: 'short' })).status, 400);
  assert.equal((await client().post('/auth/login', { email: 'a@x.com', password: 'wrong-pass' })).status, 401);
  assert.equal((await client().post('/auth/login', { email: 'nobody@x.com', password: 'wrong-pass' })).status, 401);
  assert.equal((await client().post('/auth/login', { email: 'A@X.COM', password: 'password123' })).status, 200);
});

test('auth: protected routes require a session', async () => {
  const c = client();
  for (const p of ['/clients', '/projects', '/dashboard', '/products/1']) {
    assert.equal((await c.get(p)).status, 401, p);
  }
  assert.equal((await c.post('/economics/calculate', { price: 10 })).status, 401);
});

test('auth: login is rate limited after repeated failures', async () => {
  await signup('limit@x.com');
  const c = client();
  let last;
  for (let i = 0; i < 9; i++) last = await c.post('/auth/login', { email: 'limit@x.com', password: 'nope-nope' });
  assert.equal(last.status, 429);
});

test('preferences persist (locale, theme) and reject invalid values', async () => {
  const c = await signup('prefs@x.com');
  const r = await c.patch('/auth/preferences', { locale: 'ar', theme: 'dark' });
  assert.equal(r.body.user.locale, 'ar');
  assert.equal(r.body.user.theme, 'dark');
  assert.equal((await c.patch('/auth/preferences', { locale: 'fr' })).status, 400);
});

test('clients: full CRUD with JSON fields, defaults and validation', async () => {
  const c = await signup('crud@x.com');
  const bad = await c.post('/clients', { name: '' });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.details.some((d) => d.field === 'name'));
  assert.equal((await c.post('/clients', { name: 'X', currency: 'DOLLARS' })).status, 400);
  assert.equal((await c.post('/clients', { name: 'X', monthly_budget: -5 })).status, 400);
  assert.equal((await c.post('/clients', { name: 'X', platforms: ['myspace'] })).status, 400);

  const created = await c.post('/clients', {
    name: 'Acme', brand_name: 'AcmeCo', currency: 'egp', platforms: ['meta', 'tiktok'],
    monthly_budget: 30000, daily_budget_limit: 1500, objectives: ['sales'],
  });
  assert.equal(created.status, 201);
  const cl = created.body.client;
  assert.equal(cl.currency, 'EGP');
  assert.deepEqual(cl.platforms, ['meta', 'tiktok']);
  assert.equal(cl.is_demo, 0);

  const upd = await c.patch(`/clients/${cl.id}`, { monthly_budget: 45000, platforms: ['meta'] });
  assert.equal(upd.body.client.monthly_budget, 45000);
  assert.deepEqual(upd.body.client.platforms, ['meta']);
  assert.equal(upd.body.client.brand_name, 'AcmeCo'); // untouched fields preserved

  assert.equal((await c.get('/clients')).body.clients.length, 1);
  assert.equal((await c.get('/clients/abc')).status, 400);
  assert.equal((await c.get('/clients/99999')).status, 404);
  assert.equal((await c.del(`/clients/${cl.id}`)).status, 200);
  assert.equal((await c.get(`/clients/${cl.id}`)).status, 404);
});

test('projects and products: create, update, cross-field validation, cascade delete', async () => {
  const c = await signup('pp@x.com');
  const cl = (await c.post('/clients', { name: 'Acme', currency: 'EGP' })).body.client;

  assert.equal((await c.post('/projects', { client_id: 9999, name: 'P' })).status, 404);
  assert.equal((await c.post('/projects', { client_id: cl.id, name: 'P', start_date: '2026-02-01', end_date: '2026-01-01' })).status, 400);
  assert.equal((await c.post('/projects', { client_id: cl.id, name: 'P', pixel_status: 'maybe' })).status, 400);

  const proj = (await c.post('/projects', {
    client_id: cl.id, name: 'Launch', campaign_platform: 'meta', pixel_status: 'verified',
    previous_conversion_rate: 0.02, start_date: '2026-03-01',
  })).body.project;
  assert.equal(proj.status, 'active');
  assert.equal((await c.patch(`/projects/${proj.id}`, { end_date: '2026-02-01' })).status, 400); // vs stored start
  assert.equal((await c.patch(`/projects/${proj.id}`, { status: 'paused' })).body.project.status, 'paused');

  assert.equal((await c.post(`/projects/${proj.id}/products`, { name: 'P', price: 0 })).status, 400);
  assert.equal((await c.post(`/projects/${proj.id}/products`, { name: 'P', price: 10, delivery_rate: 0.8, return_rate: 0.5 })).status, 400);
  const prod = (await c.post(`/projects/${proj.id}/products`, { ...productBody, variations: ['Red', 'Blue'] })).body.product;
  assert.deepEqual(prod.variations, ['Red', 'Blue']);
  assert.equal(prod.return_shipping_cost, null);

  // stored delivery_rate 0.8; sending only return_rate 0.5 must still be rejected
  assert.equal((await c.patch(`/products/${prod.id}`, { return_rate: 0.5 })).status, 400);
  assert.equal((await c.patch(`/products/${prod.id}`, { return_rate: 0.15 })).body.product.return_rate, 0.15);

  assert.equal((await c.get(`/projects?client_id=${cl.id}`)).body.projects[0].product_count, 1);

  await c.del(`/clients/${cl.id}`);
  assert.equal((await c.get(`/products/${prod.id}`)).status, 404); // cascaded
  assert.equal((await c.get(`/projects/${proj.id}`)).status, 404);
});

test('data isolation: users cannot read, change, or delete each other\'s data', async () => {
  const alice = await signup('alice@x.com');
  const bob = await signup('bob@x.com');
  const cl = (await alice.post('/clients', { name: 'Alice Client' })).body.client;
  const pr = (await alice.post('/projects', { client_id: cl.id, name: 'AP' })).body.project;
  const pd = (await alice.post(`/projects/${pr.id}/products`, productBody)).body.product;

  assert.equal((await bob.get(`/clients/${cl.id}`)).status, 404);
  assert.equal((await bob.patch(`/clients/${cl.id}`, { name: 'hacked' })).status, 404);
  assert.equal((await bob.del(`/clients/${cl.id}`)).status, 404);
  assert.equal((await bob.get(`/projects/${pr.id}`)).status, 404);
  assert.equal((await bob.post('/projects', { client_id: cl.id, name: 'sneaky' })).status, 404);
  assert.equal((await bob.get(`/projects/${pr.id}/products`)).status, 404);
  assert.equal((await bob.post(`/projects/${pr.id}/products`, productBody)).status, 404);
  assert.equal((await bob.get(`/products/${pd.id}`)).status, 404);
  assert.equal((await bob.get(`/products/${pd.id}/economics`)).status, 404);
  assert.equal((await bob.del(`/products/${pd.id}`)).status, 404);
  assert.deepEqual((await bob.get('/clients')).body.clients, []);
  assert.deepEqual((await bob.get('/projects')).body.projects, []);
  assert.equal((await bob.get('/dashboard')).body.counts.clients, 0);

  // Alice's data is intact
  assert.equal((await alice.get(`/clients/${cl.id}`)).body.client.name, 'Alice Client');
});

test('economics endpoint on a stored product matches hand-calculated values', async () => {
  const c = await signup('econ@x.com');
  const cl = (await c.post('/clients', { name: 'E' })).body.client;
  const pr = (await c.post('/projects', { client_id: cl.id, name: 'E' })).body.project;
  const pd = (await c.post(`/projects/${pr.id}/products`, productBody)).body.product;

  const r = await c.get(`/products/${pd.id}/economics`);
  assert.equal(r.status, 200);
  assert.equal(r.body.economics.thresholds.breakEvenCPA, 147);
  assert.equal(r.body.economics.thresholds.targetCPA, 119);
  assert.equal(r.body.economics.thresholds.breakEvenROAS, 3.4);

  const ev = await c.get(`/products/${pd.id}/economics?spend=5000&purchases=50`);
  assert.equal(ev.body.campaign.netProfit, 2350);
  assert.equal(ev.body.campaign.costPerDelivered, 178.57);
  assert.equal((await c.get(`/products/${pd.id}/economics?spend=abc&purchases=5`)).status, 400);
});

test('stateless calculator, evaluate and ledger endpoints', async () => {
  const c = await signup('calc@x.com');
  const inputs = { price: 500, productCost: 150, shippingCost: 50, packagingCost: 10, confirmationRate: 0.7, deliveryRate: 0.8 };
  assert.equal((await c.post('/economics/calculate', inputs)).body.economics.thresholds.breakEvenCPA, 147);
  assert.equal((await c.post('/economics/calculate', { price: -1 })).status, 400);
  assert.equal((await c.post('/economics/evaluate', { inputs, spend: 5000, purchases: 50 })).body.campaign.netProfit, 2350);
  const led = await c.post('/economics/ledger', {
    inputs, adSpend: 300,
    orders: [{ status: 'delivered' }, { status: 'delivered' }, { status: 'delivered' }, { status: 'returned' }],
  });
  assert.equal(led.body.ledger.realizedNetProfit, 460);
  assert.equal((await c.post('/economics/ledger', { inputs, orders: 'x' })).status, 400);
  assert.equal((await c.post('/economics/ledger', { inputs, orders: [{ status: 'lost' }] })).status, 400);
});

test('dashboard: honest about missing performance data; budgets never summed across currencies', async () => {
  const c = await signup('dash@x.com');
  const a = (await c.post('/clients', { name: 'A', currency: 'EGP', monthly_budget: 1000 })).body.client;
  await c.post('/clients', { name: 'B', currency: 'USD', monthly_budget: 200 });
  const pr = (await c.post('/projects', { client_id: a.id, name: 'P' })).body.project;
  await c.post(`/projects/${pr.id}/products`, productBody);
  // a product that loses money before ads
  await c.post(`/projects/${pr.id}/products`, { name: 'Loser', price: 100, product_cost: 95, shipping_cost: 20 });

  const d = (await c.get('/dashboard')).body;
  assert.deepEqual(d.counts, { clients: 2, projects: 1, activeProjects: 1, products: 2 });
  assert.deepEqual(d.monthlyBudgetByCurrency, { EGP: 1000, USD: 200 });
  assert.equal(d.performanceData.available, false);
  const loser = d.products.find((p) => p.name === 'Loser');
  assert.equal(loser.thresholds.breakEvenCPA, 0);
  assert.ok(loser.warnings.length > 0);
});

test('malformed JSON returns 400, unknown api route returns 404', async () => {
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
  assert.equal(res.status, 400);
  // Unauthenticated callers get 401 for any protected path (existence of routes is not revealed)
  assert.equal((await fetch(base + '/nope')).status, 401);
  const c = await signup('nf@x.com');
  assert.equal((await c.get('/nope')).status, 404);
});

async function seedProduct(c, clientBody = {}, projectBody = {}) {
  const cl = (await c.post('/clients', { name: 'T', currency: 'EGP', monthly_budget: 10000, daily_budget_limit: 1500, ...clientBody })).body.client;
  const pr = (await c.post('/projects', { client_id: cl.id, name: 'TP', ...projectBody })).body.project;
  const pd = (await c.post(`/projects/${pr.id}/products`, productBody)).body.product;
  return { cl, pr, pd };
}

test('testing plan: uses stored economics and client budgets, saves history, returns thresholds-driven plan', async () => {
  const c = await signup('plan@x.com');
  const { pd } = await seedProduct(c);
  const r = await c.post(`/products/${pd.id}/testing-plan`, { creative_count: 6, save: true });
  assert.equal(r.status, 201);
  assert.equal(r.body.inputs.targetCPA, 119);
  assert.equal(r.body.inputs.breakEvenCPA, 147);
  assert.equal(r.body.inputs.testingBudget, 10000); // from client monthly budget
  assert.equal(r.body.plan.budget.totalTestingBudget, 1071);
  assert.equal(r.body.currency, 'EGP');
  const list = await c.get(`/products/${pd.id}/testing-plans`);
  assert.equal(list.body.plans.length, 1);
  assert.equal(list.body.plans[0].plan.structure.adSets, 3); // original recommendation preserved
  // not saved unless asked
  assert.equal((await c.post(`/products/${pd.id}/testing-plan`, { creative_count: 2 })).status, 200);
  assert.equal((await c.get(`/products/${pd.id}/testing-plans`)).body.plans.length, 1);
  // overrides + project previous CPA
  const o = await c.post(`/products/${pd.id}/testing-plan`, { creative_count: 6, testing_budget: 500 });
  assert.equal(o.body.plan.structure.adSets, 1);
});

test('testing plan: validation and refusal to plan on broken economics or missing budget', async () => {
  const c = await signup('plan2@x.com');
  const { pd } = await seedProduct(c, { monthly_budget: 0 });
  const noBudget = await c.post(`/products/${pd.id}/testing-plan`, { creative_count: 3 });
  assert.equal(noBudget.status, 400);
  assert.ok(noBudget.body.details.some((d) => d.field === 'testing_budget'));
  assert.equal((await c.post(`/products/${pd.id}/testing-plan`, { creative_count: 0, testing_budget: 5000 })).status, 400);
  assert.equal((await c.post(`/products/${pd.id}/testing-plan`, { testing_budget: 5000 })).status, 400);

  const { pr } = await seedProduct(c);
  const loser = (await c.post(`/projects/${pr.id}/products`, { name: 'Loser', price: 100, product_cost: 95, shipping_cost: 20 })).body.product;
  const r = await c.post(`/products/${loser.id}/testing-plan`, { creative_count: 3, testing_budget: 5000, daily_budget_limit: 500 });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Target CPA is 0/);
});

test('testing evaluate: tracking must be "working" before anything is judged', async () => {
  const c = await signup('eval@x.com');
  const { pr, pd } = await seedProduct(c);
  const items = [{ name: 'Ad A', spend: 1000, purchases: 0 }, { name: 'Ad B', spend: 500, purchases: 10 }];

  const unknown = await c.post(`/products/${pd.id}/testing/evaluate`, { items });
  assert.equal(unknown.body.trackingVerified, false);
  assert.ok(unknown.body.results.every((x) => x.decision === 'INSUFFICIENT_DATA'));

  await c.patch(`/projects/${pr.id}`, { tracking_status: 'working' });
  const ok = await c.post(`/products/${pd.id}/testing/evaluate`, { items });
  assert.equal(ok.body.trackingVerified, true);
  assert.equal(ok.body.results[0].decision, 'STOP');
  assert.equal(ok.body.results[1].decision, 'POTENTIAL_WINNER');
  assert.equal(ok.body.results[1].name, 'Ad B');
  assert.equal((await c.post(`/products/${pd.id}/testing/evaluate`, { items: [] })).status, 400);
  assert.equal((await c.post(`/products/${pd.id}/testing/evaluate`, { items: [{ spend: -1, purchases: 1 }] })).status, 400);
});

test('testing endpoints respect data isolation and cascade on delete', async () => {
  const alice = await signup('ta@x.com');
  const bob = await signup('tb@x.com');
  const { cl, pd } = await seedProduct(alice);
  await alice.post(`/products/${pd.id}/testing-plan`, { creative_count: 3, save: true });
  assert.equal((await bob.post(`/products/${pd.id}/testing-plan`, { creative_count: 3, testing_budget: 5000, daily_budget_limit: 500 })).status, 404);
  assert.equal((await bob.get(`/products/${pd.id}/testing-plans`)).status, 404);
  assert.equal((await bob.post(`/products/${pd.id}/testing/evaluate`, { items: [{ spend: 1, purchases: 0 }] })).status, 404);
  await alice.del(`/clients/${cl.id}`);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM testing_plans WHERE product_id = ?').get(pd.id).n, 0);
});

const CSV_HEADER = 'Campaign name,Ad set name,Ad name,Day,Amount spent (EGP),Impressions,Reach,Link clicks,Landing page views,Adds to cart,Checkouts initiated,Purchases,Purchases conversion value';
const CSV_GOOD = `${CSV_HEADER}
C1,S1,A1,2026-03-01,"1,000.50",10000,8000,200,150,20,10,4,"2,000"
C1,S1,A2,2026-03-02,500,5000,4000,50,30,5,2,0,0`;
const metricCount = (pid) => db.prepare(`SELECT COUNT(*) n FROM metrics_daily m JOIN ads a ON a.id=m.ad_id JOIN ad_sets s ON s.id=a.ad_set_id JOIN campaigns c ON c.id=s.campaign_id WHERE c.project_id=?`).get(pid).n;

test('import: valid CSV creates entities and metrics; partial errors reported; bad file rejected', async () => {
  const c = await signup('imp@x.com');
  const { pr } = await seedProduct(c);
  const r = await c.post(`/projects/${pr.id}/imports`, { filename: 'march.csv', csv: CSV_GOOD });
  assert.equal(r.status, 201);
  assert.equal(r.body.import.rows_ok, 2);
  assert.equal(r.body.import.rows_failed, 0);
  assert.equal(metricCount(pr.id), 2);

  const partial = await c.post(`/projects/${pr.id}/imports`, { csv: `${CSV_GOOD}\nC1,S1,A3,not-a-date,5,1,1,1,1,1,1,1,1` });
  assert.equal(partial.status, 201);
  assert.equal(partial.body.import.rows_failed, 1);
  assert.match(partial.body.import.errors[0].message, /Invalid date/);

  const bad = await c.post(`/projects/${pr.id}/imports`, { csv: 'foo,bar\n1,2' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.details[0].message, /Missing required column/);
  assert.equal((await c.post(`/projects/${pr.id}/imports`, { csv: '' })).status, 400);
  assert.equal((await c.post(`/projects/${pr.id}/imports`, {})).status, 400);
});

test('import: re-importing the same ad/day replaces rather than double counts; deleting an import removes only its rows', async () => {
  const c = await signup('imp2@x.com');
  const { pr } = await seedProduct(c);
  const first = (await c.post(`/projects/${pr.id}/imports`, { csv: CSV_GOOD })).body.import;
  const second = (await c.post(`/projects/${pr.id}/imports`, { csv: CSV_GOOD })).body.import;
  assert.equal(metricCount(pr.id), 2); // not 4
  const list = (await c.get(`/projects/${pr.id}/imports`)).body.imports;
  assert.equal(list.length, 2);
  assert.equal(list.find((i) => i.id === first.id).rows_live, 0);
  assert.equal(list.find((i) => i.id === second.id).rows_live, 2);

  assert.equal((await c.get(`/projects/${pr.id}/performance?level=account`)).body.totals.spend, 1500.5);
  assert.equal((await c.del(`/projects/${pr.id}/imports/${second.id}`)).status, 200);
  assert.equal(metricCount(pr.id), 0);
  assert.equal((await c.del(`/projects/${pr.id}/imports/${second.id}`)).status, 404);
});

test('performance: levels, estimated profit from funnel rates, date filter, validation', async () => {
  const c = await signup('perf@x.com');
  const { pr, pd } = await seedProduct(c);
  const empty = (await c.get(`/projects/${pr.id}/performance`)).body;
  assert.equal(empty.hasData, false);
  assert.equal(empty.rows.length, 0);

  await c.post(`/projects/${pr.id}/imports`, { csv: CSV_GOOD });
  const camp = (await c.get(`/projects/${pr.id}/performance?level=campaign`)).body;
  assert.equal(camp.product.id, pd.id);
  assert.deepEqual(camp.thresholds, { targetCPA: 119, breakEvenCPA: 147 });
  assert.equal(camp.rows.length, 1);
  const row = camp.rows[0];
  assert.equal(row.cpa, 375.13);
  assert.equal(row.estimatedNetProfit, -912.5); // 4 purchases -> 2.24 delivered, 0.56 returned: 588 - 1500.5
  assert.equal(row.estimatedRevenue, 1120);

  assert.equal((await c.get(`/projects/${pr.id}/performance?level=ad`)).body.rows.length, 2);
  assert.equal((await c.get(`/projects/${pr.id}/performance?level=adset`)).body.rows.length, 1);
  const filtered = (await c.get(`/projects/${pr.id}/performance?level=account&from=2026-03-02`)).body;
  assert.equal(filtered.totals.spend, 500);
  assert.equal(filtered.series.length, 1);

  assert.equal((await c.get(`/projects/${pr.id}/performance?level=galaxy`)).status, 400);
  assert.equal((await c.get(`/projects/${pr.id}/performance?from=03/01/2026`)).status, 400);
  assert.equal((await c.get(`/projects/${pr.id}/performance?product_id=999999`)).status, 404);
});

test('performance decisions: never judged on unverified tracking; verified tracking enables PAUSE/STOP logic', async () => {
  const c = await signup('perf2@x.com');
  const { pr } = await seedProduct(c);
  await c.post(`/projects/${pr.id}/imports`, { csv: CSV_GOOD });

  const before = (await c.get(`/projects/${pr.id}/performance?level=campaign`)).body;
  assert.equal(before.trackingVerified, false);
  assert.equal(before.rows[0].decision.decision, 'INSUFFICIENT_DATA');
  assert.match(before.rows[0].decision.reason, /Not enough data to make a reliable decision/);

  await c.patch(`/projects/${pr.id}`, { tracking_status: 'working' });
  const after = (await c.get(`/projects/${pr.id}/performance?level=campaign`)).body;
  assert.equal(after.rows[0].decision.decision, 'PAUSE'); // CPA 375 > break-even 147 but only 4 purchases
  for (const k of ['reason', 'supportingMetrics', 'confidence', 'financialImpact', 'risk', 'nextAction']) assert.ok(after.rows[0].decision[k]);
  assert.ok(after.rows[0].diagnostics.note);
  assert.ok(Array.isArray(after.rows[0].diagnostics.issues));
});

test('performance without a product: metrics still returned, profit/decisions explained as unavailable', async () => {
  const c = await signup('perf3@x.com');
  const cl = (await c.post('/clients', { name: 'NP' })).body.client;
  const pr = (await c.post('/projects', { client_id: cl.id, name: 'NP' })).body.project;
  await c.post(`/projects/${pr.id}/imports`, { csv: CSV_GOOD });
  const r = (await c.get(`/projects/${pr.id}/performance`)).body;
  assert.equal(r.hasData, true);
  assert.match(r.unavailableReason, /Add a product/);
  assert.equal(r.rows[0].decision, undefined);
  assert.equal(r.rows[0].estimatedNetProfit, undefined);
});

test('dashboard performance: per-currency totals, best campaign, budget consumption, never mixed', async () => {
  const c = await signup('dashp@x.com');
  const { pr } = await seedProduct(c); // EGP
  await c.post(`/projects/${pr.id}/imports`, { csv: CSV_GOOD });
  const usd = await seedProduct(c, { currency: 'USD', name: 'U' });
  await c.post(`/projects/${usd.pr.id}/imports`, { csv: CSV_GOOD.replace(/C1/g, 'US1').replace('1,000.50', '300') });

  const d = (await c.get('/dashboard')).body.performanceData;
  assert.equal(d.available, true);
  assert.deepEqual(d.currencies.map((x) => x.currency).sort(), ['EGP', 'USD']);
  const egp = d.currencies.find((x) => x.currency === 'EGP');
  assert.equal(egp.totals.spend, 1500.5);
  assert.equal(egp.bestCampaign.name, 'C1');
  assert.equal(egp.worstCampaign, null); // only one campaign
  assert.equal(egp.series.length, 2);
  const usdRow = d.currencies.find((x) => x.currency === 'USD');
  assert.equal(usdRow.totals.spend, 800);
  assert.equal(usdRow.bestCampaign.name, 'US1');
});

test('performance endpoints respect data isolation', async () => {
  const alice = await signup('pa@x.com');
  const bob = await signup('pb@x.com');
  const { pr } = await seedProduct(alice);
  const imp = (await alice.post(`/projects/${pr.id}/imports`, { csv: CSV_GOOD })).body.import;
  assert.equal((await bob.post(`/projects/${pr.id}/imports`, { csv: CSV_GOOD })).status, 404);
  assert.equal((await bob.get(`/projects/${pr.id}/imports`)).status, 404);
  assert.equal((await bob.get(`/projects/${pr.id}/performance`)).status, 404);
  assert.equal((await bob.del(`/projects/${pr.id}/imports/${imp.id}`)).status, 404);
  assert.equal((await bob.get('/dashboard')).body.performanceData.available, false);
  assert.equal(metricCount(pr.id), 2); // untouched
});

test('deleting a client cascades to campaigns, metrics and imports', async () => {
  const c = await signup('casc@x.com');
  const { cl, pr } = await seedProduct(c);
  await c.post(`/projects/${pr.id}/imports`, { csv: CSV_GOOD });
  await c.del(`/clients/${cl.id}`);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM campaigns WHERE project_id=?').get(pr.id).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM imports WHERE project_id=?').get(pr.id).n, 0);
});

const WIN_CSV = ['Campaign name,Ad set name,Ad name,Day,Amount spent,Impressions,Link clicks,Purchases',
  ...['01', '02', '03'].flatMap((d) => [`C1,S1,A1,2026-03-${d},150,5000,100,4`, `C1,S2,A2,2026-03-${d},150,5000,100,0`])].join('\n');
const BAL = { testing: 30, scaling: 35, retargeting: 15, creative_testing: 10, reserve: 10 };

test('scaling: refuses without data; unverified tracking means no winners; verified tracking yields a full plan', async () => {
  const c = await signup('scale@x.com');
  const { pr, pd } = await seedProduct(c);
  assert.equal((await c.post(`/projects/${pr.id}/scaling`, {})).status, 400); // no data yet

  await c.post(`/projects/${pr.id}/imports`, { csv: WIN_CSV });
  const unverified = (await c.post(`/projects/${pr.id}/scaling`, {})).body;
  assert.equal(unverified.trackingVerified, false);
  assert.equal(unverified.plan.hasWinners, false);
  assert.match(unverified.plan.nextAction, /Do not scale/);

  await c.patch(`/projects/${pr.id}`, { tracking_status: 'working' });
  const r = await c.post(`/projects/${pr.id}/scaling`, { product_id: pd.id });
  assert.equal(r.status, 200);
  const p = r.body.plan;
  assert.equal(p.hasWinners, true);
  assert.deepEqual(p.winners.winningAdSets.map((x) => x.name), ['C1 › S1']);
  assert.deepEqual(p.winners.winningAds.map((x) => x.name), ['C1 › S1 › A1']);
  assert.deepEqual(p.winners.underperformers.map((x) => x.name), ['C1 › S2']);
  assert.equal(p.current.dailyBudget, 150); // 450 spend / 3 days
  assert.equal(p.current.observedCpa, 37.5);
  const [cons] = p.scenarios;
  assert.equal(cons.recommendedDailyBudget, 180);
  assert.equal(cons.weeklyBudget, 1260);
  assert.equal(p.structure.campaigns[0].dailyBudget, 153); // 180 * 0.85
  assert.equal(p.structure.campaigns[1].dailyBudget, 27);
  assert.ok(p.methods.find((m) => m.method === 'vertical').recommended);
  assert.equal(r.body.currency, 'EGP');
  assert.match(p.disclaimer, /not guaranteed/);

  const override = (await c.post(`/projects/${pr.id}/scaling`, { current_daily: 100, retargeting: false })).body.plan;
  assert.equal(override.current.dailyBudget, 100);
  assert.equal(override.structure.campaigns.length, 1);
});

test('scaling: plans can be saved and listed with original inputs; validation; isolation', async () => {
  const alice = await signup('sa@x.com');
  const bob = await signup('sb@x.com');
  const { pr } = await seedProduct(alice, {}, { tracking_status: 'working' });
  await alice.post(`/projects/${pr.id}/imports`, { csv: WIN_CSV });
  const saved = await alice.post(`/projects/${pr.id}/scaling`, { save: true });
  assert.equal(saved.status, 201);
  const list = (await alice.get(`/projects/${pr.id}/scaling-plans`)).body.plans;
  assert.equal(list.length, 1);
  assert.equal(list[0].has_winners, true);
  assert.equal(list[0].plan.scenarios.length, 3);
  assert.equal(list[0].inputs.ctx.targetCPA, 119);

  assert.equal((await alice.post(`/projects/${pr.id}/scaling`, { current_daily: -5 })).status, 400);
  assert.equal((await alice.post(`/projects/${pr.id}/scaling`, { product_id: 99999 })).status, 404);
  assert.equal((await bob.post(`/projects/${pr.id}/scaling`, {})).status, 404);
  assert.equal((await bob.get(`/projects/${pr.id}/scaling-plans`)).status, 404);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM scaling_plans WHERE project_id=?').get(pr.id).n, 1);
});

test('budget simulator: uses product economics, separates costs, returns presets; validates allocations', async () => {
  const c = await signup('bud@x.com');
  const { pd } = await seedProduct(c);
  const r = await c.post('/budget/simulate', {
    ad_budget: 10000, days: 30, allocations: BAL, product_id: pd.id,
    production_costs: 2000, operational_costs: 1000, overall_budget: 12000,
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.currency, 'EGP');
  assert.equal(r.body.economicsUsed, true);
  assert.deepEqual(r.body.result.buckets.map((b) => b.amount), [3000, 3500, 1500, 1000, 1000]);
  assert.equal(r.body.result.outlook.planning.expectedNet, 2117.65);
  assert.equal(r.body.result.costs.totalCommitment, 13000);
  assert.ok(r.body.result.warnings.some((w) => /exceed the overall budget/.test(w)));
  assert.deepEqual(Object.keys(r.body.presets).sort(), ['balanced', 'scale_heavy', 'testing_heavy']);

  const noProduct = await c.post('/budget/simulate', { ad_budget: 5000, allocations: BAL });
  assert.equal(noProduct.body.result.outlook, null);
  assert.equal(noProduct.body.economicsUsed, false);

  const bad = await c.post('/budget/simulate', { ad_budget: 5000, allocations: { testing: 50, scaling: 20 } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /add up to 100%/);
  assert.equal((await c.post('/budget/simulate', { ad_budget: 0, allocations: BAL })).status, 400);
  assert.equal((await c.post('/budget/simulate', { ad_budget: 5000, allocations: BAL, product_id: 99999 })).status, 404);
  assert.equal((await client().post('/budget/simulate', { ad_budget: 5000, allocations: BAL })).status, 401);

  const other = await signup('bud2@x.com');
  assert.equal((await other.post('/budget/simulate', { ad_budget: 5000, allocations: BAL, product_id: pd.id })).status, 404);
});

const OPS_CSV = ['Campaign name,Ad set name,Ad name,Day,Amount spent,Impressions,Reach,Link clicks,Landing page views,Adds to cart,Checkouts initiated,Purchases,Purchases conversion value',
  ...['01', '02', '03'].flatMap((d) => [`Win,S1,A1,2026-03-${d},150,5000,4000,100,80,12,8,4,2000`, `Lose,S2,A2,2026-03-${d},300,5000,4000,100,80,6,3,0,0`])].join('\n');

const recentCsv = (loseSpend) => {
  const days = [2, 1, 0].map((n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10));
  return ['Campaign name,Ad set name,Ad name,Day,Amount spent,Impressions,Reach,Link clicks,Landing page views,Adds to cart,Checkouts initiated,Purchases,Purchases conversion value',
    ...days.flatMap((d) => [`Win,S1,A1,${d},150,5000,4000,100,80,12,8,4,2000`, `Lose,S2,A2,${d},${loseSpend},5000,4000,100,80,6,3,0,0`])].join('\n');
};

test('alerts: computed from data, configurable per project, dismissable, appear on the dashboard', async () => {
  const c = await signup('al@x.com');
  const { pr } = await seedProduct(c, {}, { tracking_status: 'working' });
  assert.deepEqual((await c.get(`/projects/${pr.id}/alerts`)).body.alerts, []); // no data, nothing to alert about
  await c.post(`/projects/${pr.id}/imports`, { csv: recentCsv(600) }); // account CPA = 2250/12 = 187.5 > break-even 147
  const a = (await c.get(`/projects/${pr.id}/alerts`)).body;
  const codesOf = (x) => x.alerts.map((i) => i.code);
  const cpa = a.alerts.find((i) => i.code === 'CPA_ABOVE_TARGET');
  assert.equal(cpa.severity, 'high');
  assert.equal(cpa.details.cpa, 187.5);
  assert.equal(a.defaults.frequencyMax, 3);
  assert.equal(a.alerts[0].severity, 'high');

  // healthy data: no CPA alert (CPA 112.5 < target 119)
  const healthy = await signup('al2@x.com');
  const h = await seedProduct(healthy, {}, { tracking_status: 'working' });
  await healthy.post(`/projects/${h.pr.id}/imports`, { csv: recentCsv(300) });
  assert.ok(!codesOf((await healthy.get(`/projects/${h.pr.id}/alerts`)).body).includes('CPA_ABOVE_TARGET'));

  // threshold override is persisted and applied (119 * 6 = 714 > 187.5)
  const put = await c.put(`/projects/${pr.id}/alert-settings`, { cpaAbovePct: 500 });
  assert.equal(put.body.settings.cpaAbovePct, 500);
  assert.ok(!codesOf((await c.get(`/projects/${pr.id}/alerts`)).body).includes('CPA_ABOVE_TARGET'));
  assert.equal((await c.put(`/projects/${pr.id}/alert-settings`, { bogus: 1 })).status, 400);
  assert.equal((await c.put(`/projects/${pr.id}/alert-settings`, { windowDays: 0 })).status, 400);

  // dismiss and restore
  await c.put(`/projects/${pr.id}/alert-settings`, { cpaAbovePct: 0 });
  const first = (await c.get(`/projects/${pr.id}/alerts`)).body.alerts[0];
  await c.post(`/projects/${pr.id}/alerts/dismiss`, { key: first.key });
  const after = (await c.get(`/projects/${pr.id}/alerts`)).body;
  assert.ok(!after.alerts.some((x) => x.key === first.key));
  assert.equal(after.dismissedCount, 1);
  await c.del(`/projects/${pr.id}/alerts/dismissals`);
  assert.equal((await c.get(`/projects/${pr.id}/alerts`)).body.dismissedCount, 0);

  const dash = (await c.get('/dashboard')).body.alerts;
  assert.ok(dash.total >= 1);
  assert.equal(dash.items[0].project_id, pr.id);
  assert.equal(dash.high >= 1, true);
});

test('alerts: isolation', async () => {
  const a = await signup('ala@x.com'); const b = await signup('alb@x.com');
  const { pr } = await seedProduct(a);
  assert.equal((await b.get(`/projects/${pr.id}/alerts`)).status, 404);
  assert.equal((await b.put(`/projects/${pr.id}/alert-settings`, { cpaAbovePct: 1 })).status, 404);
  assert.equal((await b.post(`/projects/${pr.id}/alerts/dismiss`, { key: 'x' })).status, 404);
});

test('decision log: plans auto-log the original recommendation; outcomes recorded; accuracy computed', async () => {
  const c = await signup('dec@x.com');
  const { pr, pd } = await seedProduct(c, {}, { tracking_status: 'working' });
  await c.post(`/products/${pd.id}/testing-plan`, { creative_count: 6, save: true });
  let list = (await c.get(`/projects/${pr.id}/decisions`)).body;
  assert.equal(list.decisions.length, 1);
  const auto = list.decisions[0];
  assert.equal(auto.kind, 'testing_plan'); assert.equal(auto.source, 'auto');
  assert.match(auto.recommendation, /3 ad set/);
  assert.deepEqual(auto.predicted, { metric: 'cpa', value: 119 });
  assert.equal(auto.actual, null);

  // fill actual from imported data since the plan: no data -> clear error
  assert.equal((await c.post(`/decisions/${auto.id}/fill-actual`, {})).status, 400);
  await c.post(`/projects/${pr.id}/imports`, { csv: OPS_CSV });
  const filled = await c.post(`/decisions/${auto.id}/fill-actual`, { from: '2026-03-01' });
  assert.equal(filled.status, 200);
  assert.equal(filled.body.decision.actual.metric, 'cpa');
  assert.equal(filled.body.decision.actual.value, 112.5); // 1350 spend / 12 purchases
  assert.equal(filled.body.basis.from, '2026-03-01');

  const manual = await c.post(`/projects/${pr.id}/decisions`, { kind: 'creative_tested', title: 'UGC hook v2', predicted: { metric: 'cpa', value: 100 }, actual: { metric: 'cpa', value: 150 } });
  assert.equal(manual.status, 201);
  const l2 = (await c.get(`/projects/${pr.id}/decisions`)).body;
  assert.equal(l2.decisions.find((d) => d.title === 'UGC hook v2').error.errorPct, 50);
  assert.equal(l2.accuracy.rows.find((r) => r.kind === 'creative_tested').reliable, false);

  const patched = await c.patch(`/decisions/${manual.body.decision.id}`, { outcome_note: 'fatigued fast' });
  assert.equal(patched.body.decision.outcome_note, 'fatigued fast');
  assert.equal((await c.post(`/projects/${pr.id}/decisions`, { kind: 'nope', title: 'x' })).status, 400);
  assert.equal((await c.post(`/projects/${pr.id}/decisions`, { kind: 'other', title: '' })).status, 400);
  assert.equal((await c.del(`/decisions/${manual.body.decision.id}`)).status, 200);
});

test('scaling plan save also logs a decision with predicted CPA; decisions are isolated', async () => {
  const a = await signup('dsa@x.com'); const b = await signup('dsb@x.com');
  const { pr } = await seedProduct(a, {}, { tracking_status: 'working' });
  await a.post(`/projects/${pr.id}/imports`, { csv: WIN_CSV });
  await a.post(`/projects/${pr.id}/scaling`, { save: true });
  const d = (await a.get(`/projects/${pr.id}/decisions`)).body.decisions;
  assert.equal(d[0].kind, 'scaling_decision');
  assert.equal(d[0].predicted.metric, 'cpa');
  assert.equal((await b.get(`/projects/${pr.id}/decisions`)).status, 404);
  assert.equal((await b.patch(`/decisions/${d[0].id}`, { title: 'x' })).status, 404);
  assert.equal((await b.del(`/decisions/${d[0].id}`)).status, 404);
  assert.equal((await b.post(`/decisions/${d[0].id}/fill-actual`, {})).status, 404);
});

test('reports: JSON, CSV and XLSX exports built from real data; period handling; Arabic', async () => {
  const c = await signup('rep@x.com');
  const { pr } = await seedProduct(c, {}, { tracking_status: 'working' });
  assert.equal((await c.get(`/projects/${pr.id}/report?kind=weekly`)).body.report.hasData, false);
  await c.post(`/projects/${pr.id}/imports`, { csv: OPS_CSV });

  const w = (await c.get(`/projects/${pr.id}/report?kind=weekly`)).body.report;
  assert.equal(w.hasData, true);
  assert.deepEqual(w.meta.period, { kind: 'weekly', from: '2026-02-25', to: '2026-03-03' });
  assert.equal(w.spendAndRevenue.totals.spend, 1350);
  assert.equal(w.campaignPerformance.length, 2);
  assert.ok(w.recommendations.length === 2);
  assert.equal(w.meta.currency, 'EGP');

  assert.equal((await c.get(`/projects/${pr.id}/report?kind=daily`)).body.report.spendAndRevenue.totals.spend, 450);
  assert.equal((await c.get(`/projects/${pr.id}/report?kind=custom&from=2026-03-02&to=2026-03-02`)).body.report.spendAndRevenue.totals.spend, 450);
  assert.equal((await c.get(`/projects/${pr.id}/report?kind=custom`)).status, 400);
  assert.equal((await c.get(`/projects/${pr.id}/report?kind=yearly`)).status, 400);
  assert.match((await c.get(`/projects/${pr.id}/report?lang=ar`)).body.report.executiveSummary[0], /أنفق الحساب/);

  const csv = await fetch(`${base}/projects/${pr.id}/report.csv?kind=weekly`, { headers: { cookie: c.cookie() } });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-disposition'), /attachment; filename="report-.*\.csv"/);
  const text = await csv.text();
  assert.ok(text.includes('campaign,Win,'));

  const xl = await fetch(`${base}/projects/${pr.id}/report.xlsx?kind=weekly`, { headers: { cookie: c.cookie() } });
  assert.equal(xl.status, 200);
  const buf = Buffer.from(await xl.arrayBuffer());
  assert.equal(buf.slice(0, 2).toString(), 'PK'); // valid zip container
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
  assert.deepEqual(wb.worksheets.map((s) => s.name), ['Summary', 'Campaigns', 'Ad sets', 'Ads', 'Daily', 'Funnel', 'Problems', 'Recommendations']);
  assert.equal(wb.getWorksheet('Campaigns').rowCount, 3);
});

test('reports: isolation and auth', async () => {
  const a = await signup('repa@x.com'); const b = await signup('repb@x.com');
  const { pr } = await seedProduct(a);
  for (const ext of ['', '.csv', '.xlsx']) assert.equal((await b.get(`/projects/${pr.id}/report${ext}`)).status, 404, ext);
  assert.equal((await client().get(`/projects/${pr.id}/report.csv`)).status, 401);
});
