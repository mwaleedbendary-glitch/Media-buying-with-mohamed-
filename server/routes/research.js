import { z } from 'zod';
import { HttpError, notFound } from '../lib/http.js';
import { summarizeResearch, PROFILE_FIELDS } from '../engines/research.js';
import { calculateEconomics } from '../engines/economics.js';
import { decrypt, deriveKey } from '../lib/crypto.js';

const intParam = (v, what) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Invalid ${what} id`); return n; };
const s = (max = 2000) => z.string().trim().max(max).nullish();
const url = z.string().trim().max(500).nullish().refine((v) => !v || /^https?:\/\//i.test(v), 'Must start with http:// or https://');
const price = z.number().min(0).max(1e9).nullish();
const profileSchema = z.object(Object.fromEntries(PROFILE_FIELDS.map((k) => [k, s(3000)]))).strict();
const compBase = z.object({ name: z.string().trim().min(1).max(200), kind: z.enum(['direct', 'indirect']).default('direct'), website: url, facebook: url, instagram: url, tiktok: url, price,
  offers: s(), promotions: s(), positioning: s(), target_audience: s(), strategy: s(), angles: s(), formats: s(), strengths: s(), weaknesses: s(), advantages: s(), source: s(300), notes: s() });
const adBase = z.object({ competitor_id: z.number().int().positive().nullish(), advertiser: z.string().trim().min(1).max(200), platform: z.string().trim().max(50).default('meta'), format: s(100),
  hook: s(), angle: s(500), offer: s(500), cta: s(200), start_date: s(20), landing_page: url, ad_link: url, observations: s() });
const kwBase = z.object({ keyword: z.string().trim().min(1).max(200), category: z.enum(['product', 'commercial', 'buying_intent', 'problem', 'long_tail', 'competitor', 'trending']).default('product'),
  volume: z.number().min(0).max(1e10).nullish(), competition: s(50), cpc: z.number().min(0).max(1e6).nullish(), intent: s(100), source: z.string().trim().min(2, 'Name where these figures come from').max(300) });

function table(r, db, need, { path, tbl, base, cols, own, beforeInsert }) {
  const row = (req) => db.prepare(`SELECT x.* FROM ${tbl} x JOIN projects p ON p.id = x.project_id JOIN clients c ON c.id = p.client_id WHERE x.id = ? AND c.user_id = ?`).get(intParam(req.params.id, path), req.user.id);
  r.get(`/projects/:id/research/${path}s`, (req, res) => res.json({ items: db.prepare(`SELECT * FROM ${tbl} WHERE project_id = ? ORDER BY id DESC`).all(need(req).id) }));
  r.post(`/projects/:id/research/${path}s`, (req, res) => {
    const p = need(req); const d = base.parse(req.body); beforeInsert?.(p, d);
    const c = cols.filter((k) => d[k] !== undefined);
    const id = Number(db.prepare(`INSERT INTO ${tbl} (project_id, ${c.join(',')}) VALUES (?, ${c.map(() => '?').join(',')})`).run(p.id, ...c.map((k) => d[k])).lastInsertRowid);
    res.status(201).json({ item: db.prepare(`SELECT * FROM ${tbl} WHERE id = ?`).get(id) });
  });
  r.patch(`/research/${path}s/:id`, (req, res) => {
    const x = row(req); if (!x) throw notFound(path); const d = base.partial().parse(req.body); const c = cols.filter((k) => d[k] !== undefined);
    if (c.length) db.prepare(`UPDATE ${tbl} SET ${c.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...c.map((k) => d[k]), x.id);
    res.json({ item: db.prepare(`SELECT * FROM ${tbl} WHERE id = ?`).get(x.id) });
  });
  r.delete(`/research/${path}s/:id`, (req, res) => { const x = row(req); if (!x) throw notFound(path); db.prepare(`DELETE FROM ${tbl} WHERE id = ?`).run(x.id); res.json({ ok: true }); });
}

export function registerResearchRoutes(r, { db, jwtSecret, getProject, getClient, productToEconomicsInput, env = process.env, fetchImpl = fetch }) {
  const need = (req) => { const p = getProject(req.user.id, intParam(req.params.id, 'project')); if (!p) throw notFound('Project'); return p; };
  const ver = env.META_API_VERSION || 'v21.0';

  r.get('/projects/:id/research/profile', (req, res) => { const row = db.prepare('SELECT data FROM research_profiles WHERE project_id = ?').get(need(req).id); res.json({ profile: row ? JSON.parse(row.data) : {}, fields: PROFILE_FIELDS }); });
  r.put('/projects/:id/research/profile', (req, res) => {
    const p = need(req); const d = profileSchema.parse(req.body);
    db.prepare("INSERT INTO research_profiles (project_id, data) VALUES (?, ?) ON CONFLICT(project_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')").run(p.id, JSON.stringify(d));
    res.json({ profile: d });
  });

  table(r, db, need, { path: 'competitor', tbl: 'research_competitors', base: compBase,
    cols: ['name', 'kind', 'website', 'facebook', 'instagram', 'tiktok', 'price', 'offers', 'promotions', 'positioning', 'target_audience', 'strategy', 'angles', 'formats', 'strengths', 'weaknesses', 'advantages', 'source', 'notes'],
    beforeInsert: (p, d) => { if (d.kind === 'direct' && db.prepare("SELECT COUNT(*) n FROM research_competitors WHERE project_id = ? AND kind = 'direct'").get(p.id).n >= 5) throw new HttpError(400, 'Track at most 5 direct competitors: depth beats breadth.'); } });
  table(r, db, need, { path: 'ad', tbl: 'research_ads', base: adBase, cols: ['competitor_id', 'advertiser', 'platform', 'format', 'hook', 'angle', 'offer', 'cta', 'start_date', 'landing_page', 'ad_link', 'observations'],
    beforeInsert: (p, d) => { if (d.competitor_id && !db.prepare('SELECT 1 FROM research_competitors WHERE id = ? AND project_id = ?').get(d.competitor_id, p.id)) throw new HttpError(400, 'Competitor does not belong to this project'); } });
  table(r, db, need, { path: 'keyword', tbl: 'research_keywords', base: kwBase, cols: ['keyword', 'category', 'volume', 'competition', 'cpc', 'intent', 'source'] });

  const providers = (req) => ({ search: !!env.BRAVE_API_KEY, adLibrary: !!db.prepare("SELECT 1 FROM integrations WHERE user_id = ? AND provider = 'meta'").get(req.user.id) });
  r.get('/research/providers', (req, res) => res.json(providers(req)));

  // Optional provider 1: Meta Ad Library (needs the connected Meta token with ads_archive access). Rows are tagged source=ad_library.
  r.post('/projects/:id/research/ad-library', async (req, res) => {
    const p = need(req); const d = z.object({ search_terms: z.string().trim().min(2).max(200), country: z.string().length(2).default('US') }).parse(req.body);
    const i = db.prepare("SELECT token_enc FROM integrations WHERE user_id = ? AND provider = 'meta'").get(req.user.id);
    if (!i) throw new HttpError(400, 'Connect Meta in Settings to search the Ad Library.');
    const token = decrypt(i.token_enc, deriveKey(env.TOKEN_ENC_KEY || jwtSecret));
    const u = new URL(`https://graph.facebook.com/${ver}/ads_archive`);
    u.searchParams.set('search_terms', d.search_terms); u.searchParams.set('ad_reached_countries', JSON.stringify([d.country.toUpperCase()])); u.searchParams.set('ad_active_status', 'ACTIVE');
    u.searchParams.set('fields', 'id,page_name,ad_creative_bodies,ad_creative_link_titles,ad_delivery_start_time,ad_snapshot_url'); u.searchParams.set('limit', '25');
    let body;
    try { const resp = await fetchImpl(u.toString(), { headers: { Authorization: `Bearer ${token}` } }); body = await resp.json(); if (body.error) throw new Error(body.error.message); }
    catch (e) { throw new HttpError(502, `Ad Library request failed: ${e.message}`); }
    const ins = db.prepare("INSERT OR IGNORE INTO research_ads (project_id, advertiser, platform, hook, start_date, ad_link, source, external_id) VALUES (?, ?, 'meta', ?, ?, ?, 'ad_library', ?)");
    let added = 0;
    for (const a of body.data ?? []) {
      const hook = (a.ad_creative_link_titles?.[0] || a.ad_creative_bodies?.[0] || '').slice(0, 300) || null;
      added += Number(ins.run(p.id, a.page_name || 'Unknown', hook, (a.ad_delivery_start_time || '').slice(0, 10) || null, a.ad_snapshot_url || null, String(a.id)).changes);
    }
    res.json({ found: (body.data ?? []).length, added, note: 'Only public Ad Library fields are saved. Spend, reach and performance of competitors are not available.' });
  });

  // Optional provider 2: web search (Brave). Results are shown, not auto-saved, so you decide what counts as evidence.
  r.post('/research/web-search', async (req, res) => {
    const { q } = z.object({ q: z.string().trim().min(2).max(300) }).parse(req.body);
    if (!env.BRAVE_API_KEY) throw new HttpError(400, 'Web search is not configured on the server (BRAVE_API_KEY).');
    try {
      const resp = await fetchImpl(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=10`, { headers: { 'X-Subscription-Token': env.BRAVE_API_KEY, Accept: 'application/json' } });
      const body = await resp.json(); if (!resp.ok) throw new Error(body?.error?.detail || `status ${resp.status}`);
      res.json({ results: (body.web?.results ?? []).map((x) => ({ title: x.title, url: x.url, description: x.description })) });
    } catch (e) { throw new HttpError(502, `Search failed: ${e.message}`); }
  });

  r.get('/projects/:id/research/summary', (req, res) => {
    const p = need(req); const rows = (t) => db.prepare(`SELECT * FROM ${t} WHERE project_id = ?`).all(p.id);
    const prof = db.prepare('SELECT data FROM research_profiles WHERE project_id = ?').get(p.id);
    const product = db.prepare('SELECT * FROM products WHERE project_id = ? ORDER BY id LIMIT 1').get(p.id);
    let economics = null;
    if (product) { const e = calculateEconomics(productToEconomicsInput(product)); economics = { targetCPA: e.thresholds.targetCPA, breakEvenCPA: e.thresholds.breakEvenCPA }; }
    res.json({ currency: getClient(req.user.id, p.client_id).currency, product: product ? { id: product.id, name: product.name, price: product.price } : null,
      ...summarizeResearch({ profile: prof ? JSON.parse(prof.data) : {}, competitors: rows('research_competitors'), ads: rows('research_ads'), keywords: rows('research_keywords'), economics, productPrice: product?.price ?? null }) });
  });
}
