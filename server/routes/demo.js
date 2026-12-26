import { insertRow } from '../db/index.js';
import { importRows } from '../lib/importer.js';

// Deterministic, clearly labelled sample data. Everything hangs off one clients row flagged is_demo, so deleting it cascades.
const CAMPAIGNS = [
  { name: 'DEMO | Winner - Problem/Solution', set: 'Broad', ad: 'DEMO Hook A', spend: 300, cpa: 95, ctr: 0.021 },
  { name: 'DEMO | Average - Product Demo', set: 'Interests', ad: 'DEMO Demo B', spend: 220, cpa: 135, ctr: 0.015 },
  { name: 'DEMO | Loser - Offer', set: 'Lookalike', ad: 'DEMO Offer C', spend: 180, cpa: 320, ctr: 0.008 },
];
const wobble = (i, k) => 1 + 0.12 * Math.sin(i * 1.7 + k * 2.3);

export function registerDemoRoutes(r, { db }) {
  const existing = (uid) => db.prepare('SELECT id FROM clients WHERE user_id = ? AND is_demo = 1').get(uid);
  r.get('/demo/status', (req, res) => res.json({ present: !!existing(req.user.id) }));

  r.post('/demo/load', (req, res) => {
    if (existing(req.user.id)) return res.json({ ok: true, already: true });
    let cid;
    try {
      cid = insertRow(db, 'clients', { user_id: req.user.id, name: '[DEMO] Sample Client', currency: 'EGP', monthly_budget: 15000, daily_budget_limit: 1000, is_demo: 1 });
      const pid = insertRow(db, 'projects', { client_id: cid, name: '[DEMO] Posture Corrector launch', tracking_status: 'working', is_demo: 1 });
      const prod = insertRow(db, 'products', { project_id: pid, name: '[DEMO] Posture Corrector', price: 500, product_cost: 150, shipping_cost: 50, packaging_cost: 10, confirmation_rate: 0.7, delivery_rate: 0.8, desired_margin: 0.1, is_demo: 1 });
      const rows = []; const today = Date.now();
      for (let d = 13; d >= 0; d--) {
        const date = new Date(today - d * 86400000).toISOString().slice(0, 10);
        CAMPAIGNS.forEach((c, k) => {
          const spend = Math.round(c.spend * wobble(d, k));
          const purchases = Math.max(0, Math.round(spend / (c.cpa * wobble(d + 3, k + 1))));
          const impressions = Math.round((spend / 40) * 1000); // ~40 EGP CPM
          const clicks = Math.round(impressions * c.ctr);
          rows.push({ date, campaign: c.name, adset: c.set, ad: c.ad, spend, impressions, reach: Math.round(impressions * 0.8), clicks, lpv: Math.round(clicks * 0.85), vc: Math.round(clicks * 0.7),
            atc: Math.round(clicks * 0.12), ic: Math.round(clicks * 0.06), purchases, revenue: purchases * 500 });
        });
      }
      importRows(db, pid, rows, { source: 'csv', filename: 'DEMO DATA (generated sample)' });
      db.prepare("INSERT INTO creatives (project_id, name, type, linked_ad_name, hook, angle, funnel_stage, notes) VALUES (?, '[DEMO] Hook A video', 'problem_solution', 'DEMO Hook A', 'Still dealing with back pain?', 'problem → solution', 'tof', 'Sample creative')").run(pid);
      res.status(201).json({ ok: true, client_id: cid, project_id: pid, product_id: prod });
    } catch (e) { if (cid) db.prepare('DELETE FROM clients WHERE id = ?').run(cid); throw e; }
  });

  r.delete('/demo', (req, res) => {
    const c = existing(req.user.id);
    if (c) db.prepare('DELETE FROM clients WHERE id = ? AND is_demo = 1').run(c.id);
    res.json({ ok: true, deleted: !!c });
  });
}
