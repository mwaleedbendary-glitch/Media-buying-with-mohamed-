import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { openDb } from '../server/db/index.js';
import { createApp } from '../server/app.js';
import { mapInsight, createMetaClient } from '../server/lib/meta.js';
import { encrypt, decrypt, deriveKey } from '../server/lib/crypto.js';

let server; let base; let db; let calls; let handler;
const fakeFetch = async (url, init) => {
  calls.push({ url: String(url), init });
  const r = handler(new URL(url));
  return { ok: r.status === undefined || r.status < 400, status: r.status ?? 200, json: async () => r.body };
};
before(async () => {
  db = openDb(':memory:'); calls = [];
  server = createApp(db, 'secret-x', { env: { META_APP_ID: '123', META_APP_SECRET: 'shh', PORT: 3000 }, fetchImpl: fakeFetch, sleepImpl: async () => {} }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

function client() {
  let cookie = '';
  const call = async (method, p, body) => {
    const res = await fetch(base + p, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => ({})), location: res.headers.get('location') };
  };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b), del: (p) => call('DELETE', p) };
}
async function setup(email, currency = 'EGP') {
  const c = client();
  await c.post('/auth/register', { email, name: 'T', password: 'correct-horse-9' });
  const cl = (await c.post('/clients', { name: 'C', currency })).body.client;
  const pr = (await c.post('/projects', { client_id: cl.id, name: 'P' })).body.project;
  return { c, pr };
}
const day = new Date().toISOString().slice(0, 10);
const insight = { campaign_name: 'C1', adset_name: 'S1', ad_name: 'A1', date_start: day, spend: '120.50', impressions: '5000', reach: '4000', inline_link_clicks: '90',
  actions: [{ action_type: 'landing_page_view', value: '70' }, { action_type: 'add_to_cart', value: '9' }, { action_type: 'initiate_checkout', value: '5' }, { action_type: 'purchase', value: '3' }, { action_type: 'omni_purchase', value: '3' }],
  action_values: [{ action_type: 'purchase', value: '1500' }, { action_type: 'omni_purchase', value: '1500' }] };

test('crypto: round trip, tamper detection, key separation', () => {
  const k = deriveKey('a'); const blob = encrypt('tok_123', k);
  assert.ok(!blob.includes('tok_123'));
  assert.equal(decrypt(blob, k), 'tok_123');
  assert.throws(() => decrypt(blob, deriveKey('b')));
  const parts = blob.split('.'); parts[2] = Buffer.from('tampered!!!').toString('base64');
  assert.throws(() => decrypt(parts.join('.'), k));
});

test('mapInsight: counts purchases once (not purchase + omni_purchase)', () => {
  const m = mapInsight(insight);
  assert.equal(m.purchases, 3); assert.equal(m.revenue, 1500); assert.equal(m.spend, 120.5); assert.equal(m.clicks, 90); assert.equal(m.lpv, 70);
});

test('meta client: retries rate limits with backoff, then reports them; flags expired tokens', async () => {
  let n = 0; const sleeps = [];
  const mc = createMetaClient({ sleepImpl: async (ms) => sleeps.push(ms), fetchImpl: async () => { n++; return { ok: false, status: 400, json: async () => ({ error: { code: 17, message: 'limit' } }) }; } });
  await assert.rejects(() => mc.get('/x', {}, 't'), (e) => e.rateLimited === true);
  assert.equal(n, 4); assert.deepEqual(sleeps, [1000, 2000, 4000]);
  const mc2 = createMetaClient({ fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ error: { code: 190, message: 'expired' } }) }) });
  await assert.rejects(() => mc2.get('/x'), (e) => e.authExpired === true);
});

test('api: connect needs credentials; token is validated, stored encrypted, never returned', async () => {
  const { c } = await setup('m1@x.com');
  assert.equal((await c.get('/meta/status')).body.connected, false);
  const url = (await c.post('/meta/connect')).body.url;
  assert.match(url, /client_id=123/); assert.match(url, /scope=ads_read/);
  handler = () => ({ status: 400, body: { error: { code: 190, message: 'bad token' } } });
  assert.equal((await c.put('/meta/token', { token: 'x'.repeat(30) })).status, 400);
  handler = () => ({ body: { id: '1', name: 'Mo' } });
  const ok = await c.put('/meta/token', { token: 'EAAB-secret-token-value-1234' });
  assert.equal(ok.body.name, 'Mo');
  const raw = db.prepare('SELECT token_enc FROM integrations').get().token_enc;
  assert.ok(!raw.includes('EAAB'));
  assert.ok(!JSON.stringify((await c.get('/meta/status')).body).includes('EAAB'));
  assert.equal((await c.del('/meta/connection')).body.ok, true);
});

test('api: oauth callback rejects forged state, accepts a signed one', async () => {
  const { c } = await setup('m2@x.com');
  const bad = await client().get('/meta/callback?code=abc&state=forged');
  assert.match(bad.location, /meta=error/);
  const state = new URL((await c.post('/meta/connect')).body.url).searchParams.get('state');
  handler = (u) => (u.pathname.endsWith('/oauth/access_token') ? { body: { access_token: 'LONGTOKEN-abcdefghijk', expires_in: 5000 } } : { body: { id: '9', name: 'Oauth User' } });
  const good = await client().get(`/meta/callback?code=abc&state=${encodeURIComponent(state)}`);
  assert.match(good.location, /meta=connected/);
  assert.equal((await c.get('/meta/status')).body.name, 'Oauth User');
});

test('api: link validates currency; sync imports real rows, logs, and re-sync replaces', async () => {
  const { c, pr } = await setup('m3@x.com', 'EGP');
  handler = () => ({ body: { id: '1', name: 'Mo' } });
  await c.put('/meta/token', { token: 'EAAB-secret-token-value-1234' });
  assert.equal((await c.put(`/projects/${pr.id}/meta-link`, { ad_account_id: 'act_1', account_currency: 'USD' })).status, 400);
  assert.equal((await c.put(`/projects/${pr.id}/meta-link`, { ad_account_id: 'bad' })).status, 400);
  assert.equal((await c.put(`/projects/${pr.id}/meta-link`, { ad_account_id: 'act_1', account_currency: 'EGP', campaign_ids: ['55'] })).status, 200);

  handler = (u) => (u.pathname.endsWith('/insights') ? { body: { data: [insight] } } : { body: {} });
  const s = await c.post(`/projects/${pr.id}/meta-sync`, { days: 7 });
  assert.equal(s.status, 200); assert.equal(s.body.rows, 1);
  const ins = calls.filter((x) => x.url.includes('/insights')).at(-1).url;
  assert.match(decodeURIComponent(ins), /campaign\.id/);
  const perf = (await c.get(`/projects/${pr.id}/performance`)).body;
  assert.equal(perf.totals.spend, 120.5); assert.equal(perf.totals.purchases, 3);
  await c.post(`/projects/${pr.id}/meta-sync`, { days: 7 });
  assert.equal((await c.get(`/projects/${pr.id}/performance`)).body.totals.spend, 120.5); // replaced, not doubled
  const logs = (await c.get(`/projects/${pr.id}/sync-logs`)).body.logs;
  assert.equal(logs.length, 2); assert.equal(logs[0].status, 'success');

  handler = () => ({ status: 400, body: { error: { code: 4, message: 'App limit' } } });
  const rl = await c.post(`/projects/${pr.id}/meta-sync`, { days: 7 });
  assert.equal(rl.status, 429); assert.equal(rl.body.status, 'rate_limited');
  assert.equal((await c.get(`/projects/${pr.id}/sync-logs`)).body.logs[0].status, 'rate_limited');
});

test('api: sync without link or connection is a clear 400; other users cannot touch the project', async () => {
  const { c, pr } = await setup('m4@x.com');
  assert.equal((await c.post(`/projects/${pr.id}/meta-sync`, {})).status, 400);
  const o = client(); await o.post('/auth/register', { email: 'm5@x.com', name: 'O', password: 'correct-horse-9' });
  assert.equal((await o.post(`/projects/${pr.id}/meta-sync`, {})).status, 404);
  assert.equal((await o.get(`/projects/${pr.id}/meta-link`)).status, 404);
});

test('api: xlsx import goes through the same validation as CSV', async () => {
  const { c, pr } = await setup('m6@x.com');
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('d');
  ws.addRow(['Campaign name', 'Ad set name', 'Ad name', 'Day', 'Amount spent (EGP)', 'Purchases']);
  ws.addRow(['C', 'S', 'A', new Date('2026-03-01T00:00:00Z'), 100, 2]);
  ws.addRow(['C', 'S', 'A', '2026-03-02', 'abc', 1]);
  const data = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
  const r = await c.post(`/projects/${pr.id}/imports-xlsx`, { filename: 'x.xlsx', data });
  assert.equal(r.status, 201); assert.equal(r.body.import.rows_ok, 1); assert.equal(r.body.import.rows_failed, 1);
  assert.equal((await c.post(`/projects/${pr.id}/imports-xlsx`, { data: Buffer.from('not a workbook').toString('base64') })).status, 400);
});
