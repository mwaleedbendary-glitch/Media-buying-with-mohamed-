import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db/index.js';
import { createApp } from '../server/app.js';
import { summarizeResearch } from '../server/engines/research.js';

let server; let base; let handler;
const fakeFetch = async (url) => { const r = handler(new URL(url)); return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, json: async () => r.body }; };
before(async () => {
  server = createApp(openDb(':memory:'), 's', { env: { BRAVE_API_KEY: 'bk' }, fetchImpl: fakeFetch }).listen(0);
  await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());
function client() {
  let cookie = '';
  const call = async (method, p, body) => { const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0]; return { status: res.status, body: await res.json().catch(() => ({})) }; };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b), del: (p) => call('DELETE', p) };
}
async function setup(email, withProduct = true) {
  const c = client(); await c.post('/auth/register', { email, name: 'T', password: 'correct-horse-9' });
  const cl = (await c.post('/clients', { name: 'C', currency: 'EGP' })).body.client; const pr = (await c.post('/projects', { client_id: cl.id, name: 'P' })).body.project;
  if (withProduct) await c.post(`/projects/${pr.id}/products`, { name: 'Prod', price: 500, product_cost: 150, shipping_cost: 50, packaging_cost: 10, confirmation_rate: 0.7, delivery_rate: 0.8, desired_margin: 0.1 });
  return { c, pr };
}

test('engine: no economics or thin evidence -> insufficient data, never a guess', () => {
  assert.equal(summarizeResearch({}).verdict, 'INSUFFICIENT_DATA');
  const r = summarizeResearch({ economics: { targetCPA: 119, breakEvenCPA: 147 }, productPrice: 500 });
  assert.equal(r.verdict, 'INSUFFICIENT_DATA'); assert.equal(r.score, 0);
});
test('engine: infeasible economics -> RECONSIDER; price far above market -> RECONSIDER; full evidence -> GO_TEST', () => {
  assert.equal(summarizeResearch({ economics: { targetCPA: 0, breakEvenCPA: 10 } }).verdict, 'RECONSIDER');
  const profile = Object.fromEntries(['product_summary', 'target_audience', 'pain_points', 'desires', 'objections', 'benefits', 'demand_notes', 'demand_source'].map((k) => [k, 'x']));
  const competitors = [100, 120, 110].map((price, i) => ({ kind: 'direct', price, name: `c${i}` }));
  const ads = Array.from({ length: 5 }, (_, i) => ({ angle: i < 3 ? 'pain' : 'demo' })); const keywords = Array.from({ length: 5 }, () => ({ source: 'tool' }));
  const base = { profile, competitors, ads, keywords, economics: { targetCPA: 119, breakEvenCPA: 147 } };
  assert.equal(summarizeResearch({ ...base, productPrice: 300 }).verdict, 'RECONSIDER'); // 173% above median 110
  const go = summarizeResearch({ ...base, productPrice: 115 });
  assert.equal(go.verdict, 'GO_TEST'); assert.equal(go.score, 100); assert.equal(go.patterns.angles[0].value, 'pain');
});

test('api: profile, competitors (max 5 direct), ads, keywords require a source, isolation', async () => {
  const { c, pr } = await setup('r1@x.com');
  assert.equal((await c.put(`/projects/${pr.id}/research/profile`, { pain_points: 'back pain', bogus: 1 })).status, 400);
  assert.equal((await c.put(`/projects/${pr.id}/research/profile`, { pain_points: 'back pain' })).status, 200);
  assert.equal((await c.get(`/projects/${pr.id}/research/profile`)).body.profile.pain_points, 'back pain');
  for (let i = 0; i < 5; i++) assert.equal((await c.post(`/projects/${pr.id}/research/competitors`, { name: `C${i}`, price: 100 + i })).status, 201);
  assert.equal((await c.post(`/projects/${pr.id}/research/competitors`, { name: 'C6' })).status, 400);
  assert.equal((await c.post(`/projects/${pr.id}/research/competitors`, { name: 'Ind', kind: 'indirect' })).status, 201);
  assert.equal((await c.post(`/projects/${pr.id}/research/competitors`, { name: 'x', website: 'javascript:1', kind: 'indirect' })).status, 400);
  assert.equal((await c.post(`/projects/${pr.id}/research/keywords`, { keyword: 'posture', volume: 1000 })).status, 400); // source required
  const kw = await c.post(`/projects/${pr.id}/research/keywords`, { keyword: 'posture', volume: 1000, source: 'Google Keyword Planner 2026-11' });
  assert.equal(kw.status, 201);
  assert.equal((await c.post(`/projects/${pr.id}/research/ads`, { advertiser: 'A', competitor_id: 99999 })).status, 400);
  assert.equal((await c.post(`/projects/${pr.id}/research/ads`, { advertiser: 'A', hook: 'h', angle: 'pain' })).status, 201);
  const sum = (await c.get(`/projects/${pr.id}/research/summary`)).body;
  assert.equal(sum.pricing.count, 5); assert.equal(sum.pricing.median, 102); assert.equal(sum.verdict, 'INSUFFICIENT_DATA');

  const o = client(); await o.post('/auth/register', { email: 'r2@x.com', name: 'O', password: 'correct-horse-9' });
  assert.equal((await o.get(`/projects/${pr.id}/research/summary`)).status, 404);
  assert.equal((await o.del(`/research/keywords/${kw.body.item.id}`)).status, 404);
  assert.equal((await c.del(`/research/keywords/${kw.body.item.id}`)).status, 200);
});

test('api: web search and ad library are provider-gated, never simulated', async () => {
  const { c, pr } = await setup('r3@x.com');
  handler = () => ({ body: { web: { results: [{ title: 'T', url: 'https://e.com', description: 'd' }] } } });
  assert.equal((await c.post('/research/web-search', { q: 'posture corrector' })).body.results[0].url, 'https://e.com');
  assert.equal((await c.post(`/projects/${pr.id}/research/ad-library`, { search_terms: 'posture' })).status, 400); // no Meta connection
  handler = () => ({ body: { id: '1', name: 'Mo' } });
  await c.put('/meta/token', { token: 'EAAB-secret-token-value-1234' });
  handler = () => ({ body: { data: [{ id: '777', page_name: 'Rival', ad_creative_bodies: ['Buy now'], ad_delivery_start_time: '2026-10-01T00:00:00+0000', ad_snapshot_url: 'https://fb.com/ad/777' }] } });
  const a = await c.post(`/projects/${pr.id}/research/ad-library`, { search_terms: 'posture', country: 'EG' });
  assert.equal(a.body.added, 1);
  assert.equal((await c.post(`/projects/${pr.id}/research/ad-library`, { search_terms: 'posture', country: 'EG' })).body.added, 0); // dedup by external id
  const ads = (await c.get(`/projects/${pr.id}/research/ads`)).body.items; assert.equal(ads[0].source, 'ad_library');
});

test('demo data: loads labelled data that the engines can use, and deletes completely', async () => {
  const c = client(); await c.post('/auth/register', { email: 'd1@x.com', name: 'D', password: 'correct-horse-9' });
  assert.equal((await c.get('/demo/status')).body.present, false);
  const r = await c.post('/demo/load'); assert.equal(r.status, 201);
  assert.equal((await c.post('/demo/load')).body.already, true);
  const dash = (await c.get('/dashboard')).body; assert.equal(dash.demo, true);
  const perf = (await c.get(`/projects/${r.body.project_id}/performance?level=campaign`)).body;
  assert.equal(perf.rows.length, 3); assert.ok(perf.totals.purchases > 20);
  const a = await c.post(`/projects/${r.body.project_id}/assistant`, { question: 'Which campaign should I scale?' });
  assert.equal(a.status, 200);
  assert.equal((await c.del('/demo')).body.deleted, true);
  assert.equal((await c.get('/clients')).body.clients.length, 0);
  assert.equal((await c.get('/dashboard')).body.demo, false);
});
