# MediaBuyer OS

AI media-buying decision-support platform. See `ARCHITECTURE.md` for the design.

## Quick start

Requires Node 22+.

```bash
npm install
npm start        # builds the UI on first run, then serves API + UI on http://localhost:3000
```

Open http://localhost:3000, create an account, then either create a client/project/product yourself or go to **Settings -> Load demo data** to explore with clearly labelled sample numbers (deleted in one click).

Optional: `cp .env.example .env` and fill in what you need (everything is optional locally).

Development: `npm run dev` (API) and `npm run web:dev` (UI on 5173, proxies /api). Tests: `npm run test:all`.

## Typical workflow

1. **Clients / Projects / Products**: enter real costs and funnel rates (confirmation, delivery, return). The **Economics Calculator** gives break-even/target CPA and ROAS.
2. **Market Research**: fill the product/audience profile, up to 5 direct competitors, competitor ads and keywords (each figure needs a source). The summary gives *Go to test / Test cautiously / Reconsider / Not enough data*.
3. **Testing Planner**: budget-aware test structure, duration and stop/continue rules; saved plans go to the Decision Log.
4. **Performance**: import a Meta export (CSV or Excel) or sync Meta directly; get funnel diagnostics and decisions (STOP / PAUSE / OPTIMIZE / CONTINUE / SCALE) with reason, confidence and next action.
5. **Creative Library**: store creatives, link them to ad names to see real performance, get pattern analysis and test ideas.
6. **Scaling Center / Budget Planner**: gradual scaling scenarios and budget allocation (instructions only; the tool never edits your campaigns).
7. **Alerts, Decision Log (with forecast accuracy), Reports (on-screen, print/PDF, CSV, Excel), AI Assistant.**

## Configuration (environment variables, see `.env.example`)

| Variable | Needed for | Notes |
|---|---|---|
| `JWT_SECRET` | production | Random one is generated into `data/.jwt_secret` in dev. |
| `NODE_ENV=production`, `COOKIE_SECURE` | HTTPS deployments | Secure cookies. |
| `PORT`, `DATA_DIR` | optional | Default 3000, `./data`. |
| `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI` | "Connect with Meta" button | Without them you can paste an access token (ads_read) in Settings, or import files. |
| `TOKEN_ENC_KEY` | optional | Encrypts stored Meta tokens (AES-256-GCM); defaults to a key derived from `JWT_SECRET`. |
| `AUTO_SYNC_HOURS` | optional | Background sync interval for projects that enabled it (default 6, 0 = off). |
| `BRAVE_API_KEY` | web search in Research | Feature is disabled (not faked) without it. |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | AI explanations in the Assistant | Rules-based grounded answers work without it. |

The Meta Ad Library search in Research uses your connected Meta token (it needs Ad Library API access on your Meta account).

## Status

| Phase | State |
|---|---|
| 1 Foundation: auth, clients, projects, products, economics, dashboard, EN/AR + RTL, dark mode | **Done, tested** |
| 2 Market research: profile, competitors, ads, keywords (sourced), pricing stats, verdict; optional Ad Library + web search | **Done, tested** |
| 3 Testing engine + Creative Library (upload, linking, patterns, ideas, offer arithmetic) | **Done, tested** |
| 4 Performance analysis: CSV/Excel import, funnel diagnostics, decision engine, charts | **Done, tested** |
| 5 Scaling Center + Budget Planner | **Done, tested** (instructions only) |
| 6 Meta integration: OAuth or token, ad account link, 30-day insights sync, rate-limit backoff, sync logs | **Done, tested against a mocked Graph API** (not exercised against live Meta here) |
| 7 Reports (screen/print/CSV/XLSX), AI assistant, alerts, decision log with forecast accuracy | **Done, tested** |

Not included by design: keyword volume/CPC data (no provider; you enter figures with a source), audience/placement breakdowns, and writing to Meta (the tool never creates or edits campaigns).

## Economics model (how profit is computed)

Per purchase reported by the ad platform: `confirmed = purchase × confirmation_rate`, `delivered = confirmed × delivery_rate`, `returned = confirmed × return_rate` (default `1 − delivery_rate`).
`Break-even CPA = P(delivered) × contribution_per_delivered − P(returned) × loss_per_returned`.
`Target CPA = Break-even CPA − desired_margin × expected_revenue_per_purchase`.
Break-even/target ROAS = platform AOV ÷ the corresponding CPA. Cancellation rate is derived as `1 − confirmation_rate`.

---

## Cloud single-file version (Claude Artifact)

`cloud-artifact/index.html` is the single-page version that runs inside Claude (vanilla JS, engines bundled inline, storage through the Artifact `db` capability). It includes multi-product projects, leads/messages mode, rates calculator, period reports, project journal, optional net revenue, project file export/import, the pre-launch planner and a charts dashboard (KPI cards with period comparison, spend vs results, CPA vs break-even, estimated profit, funnel, campaign ranking, spend share, weekday pattern). It is a built file: the full server/React app in this repo does **not** have these later additions.

`docs/MASTER_PROMPT_MediaBuyer_OS.md` is the full prompt for rebuilding the project from scratch.

### Live website (GitHub Pages)

The root `index.html` is the same single-file app. Outside Claude it runs in **standalone mode**: data is stored in the browser (localStorage) on that device only, so use *Download whole project file* in **Progress & reports** as your backup. "Ask Claude" is only available when the page is opened inside Claude.

## Navigation, undo and report export
- Header buttons: back/forward between sections, and undo/redo (last 8 data changes; Ctrl+Z / Ctrl+Y).
- Report export from the Dashboard and "Progress & reports": PDF (image-based pages, includes charts), Word (.docx, tables only) and Excel (.xlsx, one sheet per level). Built in the browser, nothing is sent anywhere.
- Performance tab: "Import from a screenshot" (Claude version only; you review every number before saving) and an Ads scorecard (winners / losers / needs optimizing / not enough data) from the rules engine.
