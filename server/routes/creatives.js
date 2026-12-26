import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { HttpError, notFound } from '../lib/http.js';
import { analyzeCreatives, generateIdeas, suggestOffers, CREATIVE_TYPES } from '../engines/creatives.js';
import { calculateEconomics } from '../engines/economics.js';

const MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
const MAX_UPLOAD = 50 * 1024 * 1024;
const t = (max = 1000) => z.string().trim().max(max).nullish();
const base = z.object({
  name: z.string().trim().min(1).max(200), type: z.enum(CREATIVE_TYPES).default('static_image'), media_kind: z.enum(['image', 'video', 'link']).default('link'),
  external_url: t(500).refine((v) => !v || /^https?:\/\//i.test(v), 'Must start with http:// or https://'), linked_ad_name: t(300),
  hook: t(), first_three_seconds: t(), angle: t(), main_message: t(), visual_style: t(), product_presentation: t(), offer: t(), cta: t(), audience_relevance: t(),
  funnel_stage: z.enum(['tof', 'mof', 'bof']).nullish(), notes: t(3000),
});
const patch = base.partial();
const COLS = ['name', 'type', 'media_kind', 'external_url', 'linked_ad_name', 'hook', 'first_three_seconds', 'angle', 'main_message', 'visual_style', 'product_presentation', 'offer', 'cta', 'audience_relevance', 'funnel_stage', 'notes'];

export function registerCreativeRoutes(r, { db, getProject, getProduct, getClient, analyze, productToEconomicsInput, dataDir }) {
  const uploads = path.join(dataDir ?? path.resolve('data'), 'uploads');
  const proj = (req) => { const p = getProject(req.user.id, Number(req.params.id)); if (!p) throw notFound('Project'); return p; };
  const mine = (req) => db.prepare(`SELECT cr.* FROM creatives cr JOIN projects p ON p.id = cr.project_id JOIN clients c ON c.id = p.client_id WHERE cr.id = ? AND c.user_id = ?`).get(Number(req.params.id), req.user.id);
  const out = (c) => ({ ...c, file_path: undefined, has_file: !!c.file_path, file_url: c.file_path ? `/api/creatives/${c.id}/file` : null });

  // performance of a creative = the ad in this project with the same name (real data only)
  function withPerf(project, list) {
    const a = analyze(project.userId, project, {});
    const ads = a.rowsAt('ad');
    const byName = new Map();
    for (const ad of ads) { const last = ad.name.split(' › ').pop().toLowerCase(); const arr = byName.get(last) ?? []; arr.push(ad); byName.set(last, arr); }
    return { a, items: list.map((c) => {
      const hit = c.linked_ad_name ? byName.get(c.linked_ad_name.trim().toLowerCase()) : null;
      let perf = null;
      if (hit?.length) perf = hit.length === 1 ? hit[0] : { name: c.linked_ad_name, spend: hit.reduce((s, x) => s + x.spend, 0), purchases: hit.reduce((s, x) => s + x.purchases, 0), revenue: hit.reduce((s, x) => s + (x.revenue ?? 0), 0), get cpa() { return this.purchases > 0 ? this.spend / this.purchases : null; } };
      return { ...out(c), perf: perf && { spend: perf.spend, purchases: perf.purchases, revenue: perf.revenue, cpa: perf.cpa, roas: perf.roas ?? null, ctr: perf.ctr ?? null, decision: perf.decision?.decision ?? null, estimatedNetProfit: perf.estimatedNetProfit ?? null } };
    }) };
  }

  r.get('/projects/:id/creatives', (req, res) => {
    const p = proj(req); p.userId = req.user.id;
    const list = db.prepare('SELECT * FROM creatives WHERE project_id = ? ORDER BY id DESC').all(p.id);
    const { a, items } = withPerf(p, list);
    const th = a.ctx ? { targetCPA: a.ctx.targetCPA, breakEvenCPA: a.ctx.breakEvenCPA } : null;
    res.json({ creatives: items, analysis: analyzeCreatives(items, th), types: CREATIVE_TYPES });
  });

  r.post('/projects/:id/creatives', (req, res) => {
    const p = proj(req); const d = base.parse(req.body);
    const cols = COLS.filter((c) => d[c] !== undefined);
    const id = Number(db.prepare(`INSERT INTO creatives (project_id, ${cols.join(',')}) VALUES (?, ${cols.map(() => '?').join(',')})`).run(p.id, ...cols.map((c) => d[c])).lastInsertRowid);
    res.status(201).json({ creative: out(db.prepare('SELECT * FROM creatives WHERE id = ?').get(id)) });
  });

  r.patch('/creatives/:id', (req, res) => {
    const c = mine(req); if (!c) throw notFound('Creative');
    const d = patch.parse(req.body); const cols = COLS.filter((k) => d[k] !== undefined);
    if (cols.length) db.prepare(`UPDATE creatives SET ${cols.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...cols.map((k) => d[k]), c.id);
    res.json({ creative: out(db.prepare('SELECT * FROM creatives WHERE id = ?').get(c.id)) });
  });

  r.delete('/creatives/:id', (req, res) => {
    const c = mine(req); if (!c) throw notFound('Creative');
    if (c.file_path) fs.rmSync(path.join(uploads, c.file_path), { force: true });
    db.prepare('DELETE FROM creatives WHERE id = ?').run(c.id);
    res.json({ ok: true });
  });

  // raw-body upload: Content-Type must be a whitelisted image/video type. File names are generated, never user-controlled.
  r.put('/creatives/:id/file', express.raw({ type: Object.keys(MIME), limit: MAX_UPLOAD }), (req, res) => {
    const c = mine(req); if (!c) throw notFound('Creative');
    const mime = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const ext = MIME[mime];
    if (!ext) throw new HttpError(415, `Unsupported file type. Allowed: ${Object.keys(MIME).join(', ')}`);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(400, 'Empty file');
    const rel = path.join(String(req.user.id), `${crypto.randomUUID()}.${ext}`);
    fs.mkdirSync(path.join(uploads, String(req.user.id)), { recursive: true });
    fs.writeFileSync(path.join(uploads, rel), req.body);
    if (c.file_path) fs.rmSync(path.join(uploads, c.file_path), { force: true });
    db.prepare("UPDATE creatives SET file_path = ?, file_mime = ?, media_kind = ?, updated_at = datetime('now') WHERE id = ?").run(rel, mime, mime.startsWith('video') ? 'video' : 'image', c.id);
    res.json({ creative: out(db.prepare('SELECT * FROM creatives WHERE id = ?').get(c.id)) });
  });

  r.get('/creatives/:id/file', (req, res) => {
    const c = mine(req); if (!c?.file_path) throw notFound('File');
    const full = path.join(uploads, c.file_path);
    if (!full.startsWith(uploads + path.sep) || !fs.existsSync(full)) throw notFound('File');
    res.setHeader('Content-Type', c.file_mime); res.setHeader('Content-Disposition', 'inline'); res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.sendFile(full);
  });

  r.post('/projects/:id/creative-ideas', (req, res) => {
    const p = proj(req); p.userId = req.user.id;
    const { lang } = z.object({ lang: z.enum(['en', 'ar']).default('en') }).parse(req.body ?? {});
    const product = db.prepare('SELECT * FROM products WHERE project_id = ? ORDER BY id LIMIT 1').get(p.id) ?? null;
    const prof = db.prepare('SELECT data FROM research_profiles WHERE project_id = ?').get(p.id);
    const { a, items } = withPerf(p, db.prepare('SELECT * FROM creatives WHERE project_id = ?').all(p.id));
    const th = a.ctx ? { targetCPA: a.ctx.targetCPA, breakEvenCPA: a.ctx.breakEvenCPA } : null;
    const winners = items.filter((c) => analyzeCreatives(items, th).winners.includes(c.id));
    const ideas = generateIdeas({ product, profile: prof ? JSON.parse(prof.data) : {}, winners, lang });
    let offers = { offers: [], note: 'Add a product first.' };
    if (product) {
      const e = calculateEconomics(productToEconomicsInput(product));
      offers = suggestOffers({ price: product.price, contributionBeforeAds: e.perPurchase.expectedContributionBeforeAds, targetCPA: e.thresholds.targetCPA, breakEvenCPA: e.thresholds.breakEvenCPA, currency: getClient(req.user.id, p.client_id).currency });
    }
    res.json({ ...ideas, offers });
  });
}
