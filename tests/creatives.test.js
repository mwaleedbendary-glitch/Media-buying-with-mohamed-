import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db/index.js';
import { createApp } from '../server/app.js';
import { analyzeCreatives, suggestOffers, generateIdeas } from '../server/engines/creatives.js';

let server; let base; let dir;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbos-'));
  server = createApp(openDb(':memory:'), 's', { dataDir: dir }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, p, body, headers = {}) => {
    const isBuf = Buffer.isBuffer(body);
    const res = await fetch(base + p, { method, headers: { ...(isBuf || body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : isBuf ? body : JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, body: ct.includes('json') ? await res.json().catch(() => ({})) : Buffer.from(await res.arrayBuffer()), ct };
  };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), patch: (p, b) => call('PATCH', p, b), del: (p) => call('DELETE', p), put: call.bind(null, 'PUT') };
}
const HEADER = 'Campaign name,Ad set name,Ad name,Day,Amount spent (EGP),Impressions,Reach,Link clicks,Landing page views,Adds to cart,Checkouts initiated,Purchases,Purchases conversion value';
async function setup(email) {
  const c = client();
  await c.post('/auth/register', { email, name: 'T', password: 'correct-horse-9' });
  const cl = (await c.post('/clients', { name: 'C', currency: 'EGP', monthly_budget: 10000, daily_budget_limit: 1500 })).body.client;
  const pr = (await c.post('/projects', { client_id: cl.id, name: 'P' })).body.project;
  await c.post(`/projects/${pr.id}/products`, { name: 'Prod', price: 500, product_cost: 150, shipping_cost: 50, packaging_cost: 10, confirmation_rate: 0.7, delivery_rate: 0.8, desired_margin: 0.1 });
  return { c, pr };
}

test('engine: patterns need enough data; no insight on thin data', () => {
  const th = { targetCPA: 100, breakEvenCPA: 150 };
  const mk = (id, type, spend, purchases) => ({ id, name: `c${id}`, type, linked_ad_name: 'x', perf: { spend, purchases, revenue: 0, cpa: purchases ? spend / purchases : null } });
  const thin = analyzeCreatives([mk(1, 'ugc', 100, 1), mk(2, 'static_image', 100, 1)], th);
  assert.equal(thin.insights.length, 0);
  const rich = analyzeCreatives([mk(1, 'ugc', 500, 5), mk(2, 'static_image', 900, 3)], th); // CPA 100 vs 300
  assert.equal(rich.insights[0].best, 'ugc');
  assert.deepEqual(rich.winners, [1]);
});

test('engine: offers only marked safe when contribution stays above target CPA', () => {
  const o = suggestOffers({ price: 500, contributionBeforeAds: 200, targetCPA: 119, breakEvenCPA: 147 });
  assert.equal(o.offers.find((x) => x.kind === 'discount_5').safe, true);   // 200-25=175
  assert.equal(o.offers.find((x) => x.kind === 'discount_20').safe, false); // 200-100=100 < 119
});

test('engine: ideas are bilingual and flagged as hypotheses', () => {
  assert.match(generateIdeas({ product: { name: 'P' }, lang: 'ar' }).note, /فرضيات/);
  assert.equal(generateIdeas({ product: { name: 'P' }, winners: [{ name: 'W', type: 'ugc', hook: 'h' }] }).ideas[0].basedOn, 'W');
});

test('api: CRUD, performance linking by ad name, upload whitelist and isolation', async () => {
  const { c, pr } = await setup('cr1@x.com');
  const rows = [HEADER]; const d0 = Date.now();
  for (let i = 4; i >= 0; i--) rows.push(`Camp,Set,Hook A,${new Date(d0 - i * 86400000).toISOString().slice(0, 10)},300,20000,15000,400,200,40,20,4,2000`);
  await c.post(`/projects/${pr.id}/imports`, { csv: rows.join('\n') });
  const cr = (await c.post(`/projects/${pr.id}/creatives`, { name: 'Video 1', type: 'ugc', linked_ad_name: 'hook a', angle: 'pain' })).body.creative;
  assert.equal((await c.post(`/projects/${pr.id}/creatives`, { name: '' })).status, 400);
  assert.equal((await c.post(`/projects/${pr.id}/creatives`, { name: 'x', external_url: 'javascript:alert(1)' })).status, 400);
  const list = (await c.get(`/projects/${pr.id}/creatives`)).body;
  assert.equal(list.creatives[0].perf.purchases, 20);
  assert.equal(list.creatives[0].perf.spend, 1500);

  assert.equal((await c.put(`/creatives/${cr.id}/file`, Buffer.from('<script>'), { 'content-type': 'text/html' })).status, 415);
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const up = await c.put(`/creatives/${cr.id}/file`, png, { 'content-type': 'image/png' });
  assert.equal(up.status, 200); assert.equal(up.body.creative.file_path, undefined);
  const got = await c.get(`/creatives/${cr.id}/file`);
  assert.equal(got.ct, 'image/png'); assert.deepEqual(got.body, png);

  const other = client(); await other.post('/auth/register', { email: 'cr2@x.com', name: 'O', password: 'correct-horse-9' });
  assert.equal((await other.get(`/creatives/${cr.id}/file`)).status, 404);
  assert.equal((await other.patch(`/creatives/${cr.id}`, { name: 'hack' })).status, 404);
  assert.equal((await other.get(`/projects/${pr.id}/creatives`)).status, 404);

  const ideas = (await c.post(`/projects/${pr.id}/creative-ideas`, { lang: 'en' })).body;
  assert.ok(ideas.ideas.length >= 5 && ideas.offers.offers.length > 0);
  assert.equal((await c.del(`/creatives/${cr.id}`)).status, 200);
  assert.equal((await c.get(`/creatives/${cr.id}/file`)).status, 404);
});
