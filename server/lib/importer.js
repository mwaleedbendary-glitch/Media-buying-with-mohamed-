// Shared by CSV/XLSX import and the Meta sync: writes ad-level daily rows (campaign > ad set > ad) in one transaction.
// Re-importing the same ad/day replaces it (latest import wins).
export function importRows(db, projectId, rows, { source, filename = null, errors = [] }) {
  const upCampaign = db.prepare('INSERT INTO campaigns (project_id, name) VALUES (?, ?) ON CONFLICT(project_id, name) DO UPDATE SET name = name RETURNING id');
  const upAdSet = db.prepare('INSERT INTO ad_sets (campaign_id, name) VALUES (?, ?) ON CONFLICT(campaign_id, name) DO UPDATE SET name = name RETURNING id');
  const upAd = db.prepare('INSERT INTO ads (ad_set_id, name) VALUES (?, ?) ON CONFLICT(ad_set_id, name) DO UPDATE SET name = name RETURNING id');
  const upMetric = db.prepare(`INSERT INTO metrics_daily (ad_id, date, import_id, spend, impressions, reach, clicks, lpv, vc, atc, ic, purchases, revenue)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(ad_id, date) DO UPDATE SET import_id=excluded.import_id, spend=excluded.spend, impressions=excluded.impressions,
      reach=excluded.reach, clicks=excluded.clicks, lpv=excluded.lpv, vc=excluded.vc, atc=excluded.atc, ic=excluded.ic,
      purchases=excluded.purchases, revenue=excluded.revenue`);
  db.exec('BEGIN');
  try {
    const imp = db.prepare(`INSERT INTO imports (project_id, source, filename, rows_ok, rows_failed, errors) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`)
      .get(projectId, source, filename, rows.length, errors.length, JSON.stringify(errors.slice(0, 50)));
    const cache = new Map();
    const idOf = (key, fn) => { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };
    for (const row of rows) {
      const cid = idOf(`c|${row.campaign}`, () => upCampaign.get(projectId, row.campaign).id);
      const sid = idOf(`s|${cid}|${row.adset}`, () => upAdSet.get(cid, row.adset).id);
      const aid = idOf(`a|${sid}|${row.ad}`, () => upAd.get(sid, row.ad).id);
      upMetric.run(aid, row.date, imp.id, row.spend, row.impressions, row.reach, row.clicks, row.lpv, row.vc, row.atc, row.ic, row.purchases, row.revenue);
    }
    db.exec('COMMIT');
    return { id: imp.id, rows_ok: rows.length, rows_failed: errors.length, errors: errors.slice(0, 20) };
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
