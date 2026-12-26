import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { HttpError, notFound } from '../lib/http.js';
import { importRows } from '../lib/importer.js';
import { encrypt, decrypt, deriveKey } from '../lib/crypto.js';
import { createMetaClient } from '../lib/meta.js';
import { mapInsight } from '../lib/meta.js';
import { parseMetricsCsv } from '../engines/performance.js';

const iso = (d) => d.toISOString().slice(0, 10);
const intParam = (v, what) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Invalid ${what} id`); return n; };
const linkSchema = z.object({
  ad_account_id: z.string().regex(/^act_\d+$/, 'Use the form act_123456'), ad_account_name: z.string().max(200).nullish(),
  account_currency: z.string().length(3).nullish(), campaign_ids: z.array(z.string().regex(/^\d+$/)).max(500).default([]), auto_sync: z.boolean().default(false),
});

export function registerMetaRoutes(r, { db, jwtSecret, getProject, getClient, env = process.env, fetchImpl = fetch, sleepImpl }) {
  const key = deriveKey(env.TOKEN_ENC_KEY || jwtSecret);
  const meta = createMetaClient({ fetchImpl, version: env.META_API_VERSION || 'v21.0', sleepImpl });
  const configured = () => !!(env.META_APP_ID && env.META_APP_SECRET);
  const redirectUri = () => env.META_REDIRECT_URI || `http://localhost:${env.PORT || 3000}/api/meta/callback`;
  const integ = (uid) => db.prepare("SELECT * FROM integrations WHERE user_id = ? AND provider = 'meta'").get(uid);
  const tokenOf = (uid) => {
    const i = integ(uid);
    if (!i) throw new HttpError(400, 'Meta is not connected. Connect it in Settings first.');
    if (i.expires_at && i.expires_at < new Date().toISOString()) throw new HttpError(401, 'The Meta token has expired. Reconnect in Settings.');
    return decrypt(i.token_enc, key);
  };
  const save = (uid, { token, id, name, expiresIn, scopes }) => {
    const exp = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;
    db.prepare(`INSERT INTO integrations (user_id, provider, external_user_id, external_name, token_enc, expires_at, scopes) VALUES (?, 'meta', ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, provider) DO UPDATE SET external_user_id=excluded.external_user_id, external_name=excluded.external_name, token_enc=excluded.token_enc, expires_at=excluded.expires_at, scopes=excluded.scopes`)
      .run(uid, id ?? null, name ?? null, encrypt(token, key), exp, scopes ?? null);
  };
  const metaFail = (e) => { throw new HttpError(e.rateLimited ? 429 : e.authExpired ? 401 : 502, e.message); };

  // ---- public: OAuth return (identified by the signed state, not the cookie) ----
  r.get('/meta/callback', async (req, res) => {
    const back = (q) => res.redirect(`/#/settings?meta=${q}`);
    try {
      if (!configured()) return back('not_configured');
      if (req.query.error) return back('denied');
      const st = jwt.verify(String(req.query.state ?? ''), jwtSecret);
      if (st.purpose !== 'meta_oauth') return back('error');
      const { token, expiresIn } = await meta.exchangeCode({ appId: env.META_APP_ID, appSecret: env.META_APP_SECRET, redirectUri: redirectUri(), code: String(req.query.code ?? '') });
      const me = await meta.me(token);
      save(st.sub, { token, id: me.id, name: me.name, expiresIn, scopes: 'ads_read' });
      back('connected');
    } catch { back('error'); }
  });

  return function registerAuthed(rr, { getProject: gp = getProject } = {}) {
    rr.get('/meta/status', (req, res) => {
      const i = integ(req.user.id);
      res.json({ configured: configured(), redirectUri: redirectUri(), connected: !!i, name: i?.external_name ?? null, expires_at: i?.expires_at ?? null, expired: !!(i?.expires_at && i.expires_at < new Date().toISOString()) });
    });
    rr.post('/meta/connect', (req, res) => {
      if (!configured()) throw new HttpError(400, 'Meta app credentials are not configured on the server (META_APP_ID / META_APP_SECRET). You can paste an access token instead.');
      const state = jwt.sign({ sub: req.user.id, purpose: 'meta_oauth' }, jwtSecret, { expiresIn: 600 });
      res.json({ url: meta.oauthUrl({ appId: env.META_APP_ID, redirectUri: redirectUri(), state }) });
    });
    rr.put('/meta/token', async (req, res) => {
      const { token } = z.object({ token: z.string().trim().min(20).max(1000) }).parse(req.body);
      try { const me = await meta.me(token); save(req.user.id, { token, id: me.id, name: me.name, scopes: 'manual' }); res.json({ connected: true, name: me.name }); }
      catch (e) { if (e.status === undefined) throw e; throw new HttpError(400, `Meta rejected this token: ${e.message}`); }
    });
    rr.delete('/meta/connection', (req, res) => { db.prepare("DELETE FROM integrations WHERE user_id = ? AND provider = 'meta'").run(req.user.id); res.json({ ok: true }); });
    rr.get('/meta/adaccounts', async (req, res) => {
      try { res.json({ accounts: (await meta.adAccounts(tokenOf(req.user.id))).map((a) => ({ id: a.id, name: a.name, currency: a.currency, status: a.account_status })) }); } catch (e) { if (e.rateLimited !== undefined) metaFail(e); throw e; }
    });
    rr.get('/meta/adaccounts/:acct/campaigns', async (req, res) => {
      if (!/^act_\d+$/.test(req.params.acct)) throw new HttpError(400, 'Invalid ad account id');
      try { res.json({ campaigns: (await meta.campaigns(req.params.acct, tokenOf(req.user.id))).map((c) => ({ id: c.id, name: c.name, status: c.effective_status })) }); } catch (e) { if (e.rateLimited !== undefined) metaFail(e); throw e; }
    });

    const proj = (req) => { const p = gp(req.user.id, intParam(req.params.id, 'project')); if (!p) throw notFound('Project'); return p; };
    rr.get('/projects/:id/meta-link', (req, res) => {
      const p = proj(req); const l = db.prepare('SELECT * FROM project_meta_links WHERE project_id = ?').get(p.id);
      res.json({ link: l ? { ...l, campaign_ids: JSON.parse(l.campaign_ids), auto_sync: !!l.auto_sync } : null });
    });
    rr.put('/projects/:id/meta-link', (req, res) => {
      const p = proj(req); const d = linkSchema.parse(req.body);
      const cur = getClient(req.user.id, p.client_id).currency;
      if (d.account_currency && d.account_currency.toUpperCase() !== cur.toUpperCase()) {
        throw new HttpError(400, `The ad account currency (${d.account_currency}) differs from the client currency (${cur}). Currencies are never mixed; change the client currency or use another account.`);
      }
      db.prepare(`INSERT INTO project_meta_links (project_id, ad_account_id, ad_account_name, account_currency, campaign_ids, auto_sync) VALUES (?,?,?,?,?,?)
        ON CONFLICT(project_id) DO UPDATE SET ad_account_id=excluded.ad_account_id, ad_account_name=excluded.ad_account_name, account_currency=excluded.account_currency, campaign_ids=excluded.campaign_ids, auto_sync=excluded.auto_sync`)
        .run(p.id, d.ad_account_id, d.ad_account_name ?? null, d.account_currency ?? null, JSON.stringify(d.campaign_ids), d.auto_sync ? 1 : 0);
      res.json({ ok: true });
    });
    rr.delete('/projects/:id/meta-link', (req, res) => { db.prepare('DELETE FROM project_meta_links WHERE project_id = ?').run(proj(req).id); res.json({ ok: true }); });
    rr.get('/projects/:id/sync-logs', (req, res) => res.json({ logs: db.prepare('SELECT * FROM sync_logs WHERE project_id = ? ORDER BY id DESC LIMIT 30').all(proj(req).id) }));

    rr.post('/projects/:id/meta-sync', async (req, res) => {
      const p = proj(req);
      const { days } = z.object({ days: z.number().int().min(1).max(90).default(30) }).parse(req.body ?? {});
      const out = await syncProject(req.user.id, p.id, days);
      res.status(out.status === 'success' ? 200 : out.httpStatus ?? 502).json(out);
    });

    // XLSX import: first worksheet is converted to the same CSV pipeline (same validation and column aliases).
    rr.post('/projects/:id/imports-xlsx', async (req, res) => {
      const p = proj(req);
      const d = z.object({ filename: z.string().max(300).optional(), data: z.string().min(10) }).parse(req.body);
      const wb = new ExcelJS.Workbook();
      try { await wb.xlsx.load(Buffer.from(d.data, 'base64')); } catch { throw new HttpError(400, 'Could not read this file as .xlsx.'); }
      const ws = wb.worksheets[0];
      if (!ws) throw new HttpError(400, 'The workbook has no sheets.');
      const lines = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        const cells = []; for (let c = 1; c <= ws.columnCount; c++) {
          let v = row.getCell(c).value;
          if (v && typeof v === 'object') v = v instanceof Date ? iso(v) : v.result ?? v.text ?? '';
          if (v instanceof Date) v = iso(v);
          cells.push(`"${String(v ?? '').replace(/"/g, '""')}"`);
        }
        lines.push(cells.join(','));
      });
      const parsed = parseMetricsCsv(lines.join('\n'));
      if (parsed.rows.length === 0) throw new HttpError(400, 'No valid rows could be imported', parsed.errors.slice(0, 20).map((e) => ({ field: `row ${e.line}`, message: e.message })));
      res.status(201).json({ import: importRows(db, p.id, parsed.rows, { source: 'csv', filename: d.filename ?? 'import.xlsx', errors: parsed.errors }), mapped: parsed.mapped });
    });

    const running = new Set();
    async function syncProject(userId, projectId, days = 30) {
      const link = db.prepare('SELECT * FROM project_meta_links WHERE project_id = ?').get(projectId);
      if (!link) throw new HttpError(400, 'Link this project to a Meta ad account first.');
      if (running.has(projectId)) throw new HttpError(409, 'A sync is already running for this project.');
      const token = tokenOf(userId);
      const until = iso(new Date()); const since = iso(new Date(Date.now() - (days - 1) * 86400000));
      const logId = Number(db.prepare("INSERT INTO sync_logs (project_id, source, status, date_from, date_to) VALUES (?, 'meta', 'running', ?, ?)").run(projectId, since, until).lastInsertRowid);
      const finish = (status, rows, message) => db.prepare("UPDATE sync_logs SET status=?, rows=?, message=?, finished_at=datetime('now') WHERE id=?").run(status, rows, message, logId);
      running.add(projectId);
      try {
        const raw = await meta.insights(link.ad_account_id, { since, until, campaignIds: JSON.parse(link.campaign_ids) }, token);
        const rows = raw.map(mapInsight).filter((x) => x.date);
        if (rows.length === 0) { finish('success', 0, 'Meta returned no rows for this period.'); return { status: 'success', rows: 0, message: 'Meta returned no rows for this period.', since, until, logId }; }
        importRows(db, projectId, rows, { source: 'meta', filename: `${link.ad_account_id} ${since}..${until}` });
        db.prepare("UPDATE project_meta_links SET last_synced_at = datetime('now') WHERE project_id = ?").run(projectId);
        finish('success', rows.length, null);
        return { status: 'success', rows: rows.length, since, until, logId };
      } catch (e) {
        const status = e.rateLimited ? 'rate_limited' : 'failed';
        finish(status, 0, e.message);
        return { status, rows: 0, message: e.message, since, until, logId, httpStatus: e.rateLimited ? 429 : e.authExpired ? 401 : 502 };
      } finally { running.delete(projectId); }
    }
    // Used by the optional scheduler in server/index.js.
    rr.autoSync = async () => {
      const links = db.prepare(`SELECT l.project_id, c.user_id FROM project_meta_links l JOIN projects p ON p.id = l.project_id JOIN clients c ON c.id = p.client_id WHERE l.auto_sync = 1`).all();
      const results = [];
      for (const l of links) { try { results.push({ project_id: l.project_id, ...(await syncProject(l.user_id, l.project_id, 3)) }); } catch (e) { results.push({ project_id: l.project_id, status: 'failed', message: e.message }); } }
      return results;
    };
  };
}
