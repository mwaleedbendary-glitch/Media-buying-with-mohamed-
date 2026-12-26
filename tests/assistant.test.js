import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db/index.js';
import { createApp } from '../server/app.js';
import { detectIntent } from '../server/engines/assistant.js';

let server; let base; let aiCalls;
const fakeFetch = async (url, init) => {
  aiCalls.push({ url, init });
  return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'AI says hi' }] }) };
};

before(async () => {
  aiCalls = [];
  const db = openDb(':memory:');
  server = createApp(db, 'test-secret', { env: { ANTHROPIC_API_KEY: 'k-test' }, fetchImpl: fakeFetch }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

function client() {
  let cookie = '';
  const call = async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), patch: (p, b) => call('PATCH', p, b) };
}
const HEADER = 'Campaign name,Ad set name,Ad name,Day,Amount spent (EGP),Impressions,Reach,Link clicks,Landing page views,Adds to cart,Checkouts initiated,Purchases,Purchases conversion value';
const iso = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

async function setup(email) {
  const c = client();
  await c.post('/auth/register', { email, name: 'T', password: 'correct-horse-9' });
  const cl = (await c.post('/clients', { name: 'C', currency: 'EGP', monthly_budget: 10000, daily_budget_limit: 1500 })).body.client;
  const pr = (await c.post('/projects', { client_id: cl.id, name: 'P' })).body.project;
  await c.post(`/projects/${pr.id}/products`, { name: 'Prod', price: 500, product_cost: 150, shipping_cost: 50, packaging_cost: 10, confirmation_rate: 0.7, delivery_rate: 0.8, desired_margin: 0.1 });
  return { c, pr };
}

test('intent detection (en + ar)', () => {
  assert.equal(detectIntent('Why is CPA increasing?'), 'cpa_increasing');
  assert.equal(detectIntent('Should I increase the budget?'), 'increase_budget');
  assert.equal(detectIntent('هل أوقف هذا الإعلان؟'), 'stop_ad');
  assert.equal(detectIntent('ماذا أختبر تاليًا؟'), 'next_test');
  assert.equal(detectIntent('Is the product profitable?'), 'profitable');
  assert.equal(detectIntent('blah blah'), 'help');
});

test('assistant: no data -> says so instead of inventing an answer', async () => {
  const { c, pr } = await setup('as1@x.com');
  const r = await c.post(`/projects/${pr.id}/assistant`, { question: 'Which campaign should I scale?' });
  assert.equal(r.status, 200);
  assert.match(r.body.answer.title, /No performance data/);
  assert.equal(r.body.ai, null);
  const ar = await c.post(`/projects/${pr.id}/assistant`, { question: 'أي حملة أوسّع؟', lang: 'ar' });
  assert.match(ar.body.answer.title, /لا توجد بيانات/);
});

test('assistant: profitability answer uses real break-even numbers', async () => {
  const { c, pr } = await setup('as2@x.com');
  const r = await c.post(`/projects/${pr.id}/assistant`, { question: 'Is the product profitable?' });
  assert.ok(r.body.answer.lines[0].includes('147'), r.body.answer.lines[0]); // break-even CPA from the economics tests
  assert.ok(r.body.answer.lines[0].includes('119'));
});

test('assistant: with data, refuses to scale on too little data and explains CPA trend', async () => {
  const { c, pr } = await setup('as3@x.com');
  const lines = [HEADER];
  for (let d = 6; d >= 0; d--) {
    const bad = d < 3; // last 3 days: fewer purchases for the same spend
    lines.push(`Camp,Set,AdA,${iso(d)},300,20000,15000,${bad ? 250 : 400},200,40,20,${bad ? 1 : 4},${bad ? 500 : 2000}`);
  }
  const imp = await c.post(`/projects/${pr.id}/imports`, { filename: 'x.csv', csv: lines.join('\n') });
  assert.equal(imp.status, 201);

  const trend = await c.post(`/projects/${pr.id}/assistant`, { question: 'Why is CPA increasing?' });
  assert.equal(trend.body.answer.intent, 'cpa_increasing');
  assert.ok(trend.body.answer.evidence.some((e) => e.label === 'CPA'));
  assert.ok(trend.body.answer.lines.some((l) => /hypothesis/.test(l)));

  const inc = await c.post(`/projects/${pr.id}/assistant`, { question: 'Should I increase the budget?' });
  assert.match(inc.body.answer.title, /Not yet|No/); // tracking not verified
  assert.equal(inc.body.answer.grounded, true);
});

test('assistant: AI is opt-in, key stays server-side, sends only project data', async () => {
  const { c, pr } = await setup('as4@x.com');
  assert.equal((await c.get('/assistant/status')).body.aiConfigured, true);
  const r = await c.post(`/projects/${pr.id}/assistant`, { question: 'Is the product profitable?', use_ai: true });
  assert.equal(r.body.ai.text, 'AI says hi');
  const call = aiCalls.at(-1);
  assert.equal(call.init.headers['x-api-key'], 'k-test');
  assert.ok(!JSON.stringify(r.body).includes('k-test'));
});

test('assistant: validation and ownership', async () => {
  const { c, pr } = await setup('as5@x.com');
  assert.equal((await c.post(`/projects/${pr.id}/assistant`, { question: '' })).status, 400);
  const other = client();
  await other.post('/auth/register', { email: 'as6@x.com', name: 'O', password: 'correct-horse-9' });
  assert.equal((await other.post(`/projects/${pr.id}/assistant`, { question: 'hello there' })).status, 404);
  assert.equal((await client().post(`/projects/${pr.id}/assistant`, { question: 'hello there' })).status, 401);
});
