# MediaBuyer OS — Architecture

## 1. Technical architecture

```
 React SPA (Vite)  ──HTTPS/JSON──►  Express API  ──►  SQLite (node:sqlite, WAL)
   EN/AR, RTL, theme                 │  auth (scrypt + JWT, httpOnly-ready)
                                     │  validation (zod)
                                     ├─ engines/ (pure, unit-tested)
                                     │    economics · testing-plan · decisions · scaling · budget
                                     ├─ integrations/ (provider interface)
                                     │    meta (OAuth + Marketing API) · csv import · future: tiktok/google/snap
                                     ├─ jobs/ (sync scheduler)   ← Phase 6
                                     └─ reports/ (PDF/XLSX/CSV)  ← Phase 7
```

Principles
- **Engines are pure functions** (input object → output object, no I/O). They hold every financial formula and decision rule, so they can be unit-tested exhaustively and reused by the AI assistant and the reports.
- **Every recommendation is a structured object**: `{decision, reason, metrics, confidence, financialImpact, risk, nextAction, assumptions}`. Insufficient data yields the literal state `INSUFFICIENT_DATA` ("Not enough data to make a reliable decision.").
- **Data isolation**: every table that holds client data carries `user_id` (directly or via `client_id`); every query is scoped by the authenticated user.
- **No mock data as real data**: demo rows are flagged `is_demo = 1` and rendered with a visible DEMO badge. Nothing is seeded automatically.
- **No simulated integrations**: an integration without credentials reports `not_configured` with setup instructions.
- **Secrets** only from environment variables; third-party tokens are encrypted at rest (AES-256-GCM) and never sent to the browser.

## 2. Technology stack

| Layer | Choice | Why |
|---|---|---|
| Runtime | Node 22 | built-in `node:sqlite`, no native builds |
| API | Express 4 + zod | small, well known, explicit validation |
| DB | SQLite (WAL, FKs on) | zero-ops; schema is portable to Postgres |
| Auth | scrypt password hashes + signed JWT | no external dependency |
| Frontend | React 18 + Vite + Recharts | fast build, solid charting |
| i18n | JSON dictionaries, `dir` switching | full EN/AR + RTL |
| Tests | `node:test` | no extra tooling |
| AI | Anthropic API (server-side, key from env) | Phase 7, grounded on project data |
| Research | Meta Ad Library API, web search provider (env-configured) | Phase 2 |

## 3. Database schema (normalized)

users → clients → projects → products
projects → campaigns → ad_sets → ads → creatives
campaigns/ad_sets/ads → metrics_daily (one row per entity per day)
projects → testing_plans, scaling_plans, reports, decisions, alerts
users → integrations (encrypted tokens) → sync_logs

DDL lives in versioned migrations (`server/db/migrations/*.sql`, applied automatically and tracked in `schema_migrations`). Phase 1 ships `001_foundation.sql` (users, clients, projects, products); each later phase adds its tables (campaigns, ad_sets, ads, creatives, metrics_daily, plans, decisions, integrations…) as a new migration.

## 4. Modules

1 Dashboard · 2 Clients · 3 Projects/Products · 4 Market research · 5 Economics · 6 Testing planner · 7 Creative library · 8 Performance analysis · 9 Decision engine · 10 Scaling · 11 Budget simulator · 12 Meta integration · 13 Reports · 14 AI assistant · 15 Decision log · 16 Alerts · 17 Settings.

## 5. External API requirements (supplied by the user)

| Need | Credential |
|---|---|
| Meta Marketing API | Meta App ID + secret, `ads_read` (read) — `ads_management` only if write is enabled and tested |
| Meta Ad Library | Ad Library API access token (identity-verified) |
| Keyword data | e.g. Google Ads API / DataForSEO — otherwise fields show "no data source" |
| Web research | a search API key (e.g. Brave/SerpAPI) |
| AI assistant | `ANTHROPIC_API_KEY` |

## 6. Roadmap

P1 Foundation (auth, clients, projects, products, economics) → P2 Market intelligence → P3 Testing engine → P4 Performance analysis + decision engine → P5 Scaling + budget → P6 Integrations → P7 Reports, assistant, alerts, learning.

## 7. As built (all phases)

- **Engines** (`server/engines/*`, pure and unit-tested): economics, testing, performance (CSV parsing, funnel diagnostics, decisions), scaling, budget, alerts, decisions (forecast accuracy), reports, assistant, creatives, research.
- **Routes** (`server/routes/*`): index (auth, CRUD, testing, dashboard), performance, ops (alerts, decision log, reports), assistant, creatives, meta (OAuth/token, link, sync, XLSX import), research, demo.
- **Shared import path**: CSV, XLSX and Meta sync all go through `server/lib/importer.js` (one transaction, re-import replaces the same ad/day).
- **Meta**: tokens AES-256-GCM encrypted (`server/lib/crypto.js`); OAuth state is a signed 10-minute JWT; Graph client retries rate-limit codes (4, 17, 32, 613, 80000+) with exponential backoff; currencies of ad account and client must match; read-only (`ads_read`), the tool never writes to Meta.
- **Assistant**: deterministic grounded answers (EN/AR) for the ten standard questions; optional LLM rephrasing via `ANTHROPIC_API_KEY`, sent only the project's computed numbers.
- **Research**: user-entered or provider-imported only; keywords require a source; no keyword-volume provider exists, so figures are never generated.
- **Uploads**: raw-body PUT, MIME whitelist (png/jpeg/webp/gif/mp4/webm/mov), generated file names, per-user directory, served only to the owner with a sandbox CSP.
- **Known limits**: Meta sync is tested against a mocked Graph API only; PDF is browser print-to-PDF of the report view; Excel import stores source as `csv` with the `.xlsx` file name.
