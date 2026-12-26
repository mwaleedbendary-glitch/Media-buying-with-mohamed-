# Master prompt — "AI Media Buying Operating System"

> Paste everything below the line into a coding assistant (Claude Code or similar) to rebuild the tool.
> Add this line first if you want Arabic replies: "Talk to me in Arabic (Egyptian is fine); keep code, identifiers and file names in English."

---

## 1. Role and goal

You are a senior full-stack engineer and a performance-marketing analyst. Build a working **decision-support tool for media buyers** (Meta Ads first) that turns a client's real economics and real ad data into clear, defensible decisions: what to test, what to scale, what to stop, and how much to spend.

Do not stop after a plan or a UI mockup. Build it, run it, test it, and tell me honestly what works and what does not. Accuracy, practical recommendations, financial profitability and real functionality matter more than appearance.

## 2. Non-negotiable rules

1. **Real features only.** No fake data, no decorative buttons, no simulated integrations. If an integration is not connected, say so and show how to connect it.
2. **Demo data is allowed only if clearly labelled** ("DEMO") and removable in one click.
3. **Never invent numbers**: no made-up search volumes, CPC/CPM benchmarks per market, conversion rates, competitor data or "industry averages". Any number comes from (a) the user's input, (b) imported real data, or (c) arithmetic on those. Assumptions entered by the user are labelled as assumptions.
4. **Every recommendation** carries: reason, the metrics it is based on, confidence (low/medium/high), risk, financial impact, and a concrete next action.
5. **Insufficient data** → output exactly: `Not enough data to make a reliable decision.` and state what is missing. Never guess.
6. **No silent defaults that flatter the result.** If confirmation or delivery rates are not entered, do not quietly treat them as 100%. Warn clearly and downgrade any SCALE / POTENTIAL_WINNER decision to CONTINUE_TESTING until they are entered or computed from real order counts.
7. Build in phases, test each phase, and report test results. Pure calculation logic lives in separate engines with unit tests.
8. Security basics for the server version: hashed passwords (scrypt), JWT cookie auth, per-user data isolation, input validation (zod), encrypted API tokens (AES-256-GCM), CSV/formula-injection protection on exports, upload MIME whitelist.
9. Bilingual UI (English + Arabic with RTL), language toggle remembered.

## 3. Domain model

Client → Projects (one per brand/market/campaign group) → Products/Services (several per project) → Imported ad rows (date, campaign, ad set, ad, spend, impressions, reach, clicks, landing page views, view content, add to cart, initiate checkout, purchases/leads, revenue).

Each project has: name, market label (free text: Egypt, GCC, USA, Europe…), **optional** currency (3 letters, may be empty), business type (**E-commerce** or **Leads/Messages**), tracking status (unknown / not working / working), budget for a period, optional budget start/end dates, daily budget limit, campaign→product mapping, journal, optional net-revenue entries, decision log.

## 4. Economics engine (pure, unit-tested)

Inputs per product (e-commerce): selling price, product cost, shipping cost, packaging cost, payment fee % (+ fixed fee), other costs, **confirmation rate**, **delivery rate**, **return rate**, return shipping cost, returned-product recovery rate, desired margin %, platform AOV (optional).
Outputs: contribution per delivered order, expected contribution per platform purchase (after confirmation/delivery/returns), **break-even CPA**, **target CPA** (after desired margin), break-even ROAS, target ROAS, warnings (e.g. rates assumed 100%).

Optional costs are really optional: blank = not applicable, never an error.

### Leads / messages mode
Map the same engine: customer value → price, cost to serve → product cost, **lead→paying-customer rate** (required, user-entered; the platform cannot see lead quality) → confirmation rate, delivery = 100%, returns = 0, no shipping/packaging. Display **CPL** instead of CPA, hide ROAS/revenue/cart/checkout funnel steps, relabel purchases → leads, show "max cost per customer = break-even CPL ÷ lead→customer rate". CSV import must accept Leads / Results / Messaging conversations started (and similar) columns as the lead count and tell the user which column it read. Show a notice that profit depends on the user's lead→customer rate.

### Rates calculator (no guessing)
If the user does not know the rates, provide a calculator: enter real counts (orders received, confirmed/shipped, delivered, returned — or leads and paying customers). Compute confirmation, delivery and return rates with a **90% Wilson interval**, warn if the sample is under 30, and a button to apply the rates to the product and recompute thresholds.

## 5. Modules

1. **Setup & economics** — projects, multi-product management, thresholds card, rates calculator, market label, optional currency, budget period, tracking status, kind selector, duplicate-settings-into-new-project.
2. **Performance** — CSV import (Meta Ads Manager export, ad level; header normalisation and aliases; XLSX in the server version), validation with clear errors, KPIs, daily chart, table at campaign / ad set / ad level, funnel diagnosis (LOW_CTR, HIGH_CPC, LOW_LPV_RATE, LOW_ATC_RATE, LOW_CHECKOUT_RATE, LOW_PURCHASE_CONVERSION, HIGH_FREQUENCY, HIGH_CPA, NO_PURCHASES), per-row decision with reason/confidence/risk/next action, campaign→product mapping (manual, by keyword, or the single product), alerts.
3. **Decision engine** — statuses such as SCALE, POTENTIAL_WINNER, CONTINUE_TESTING, OPTIMIZE, PAUSE, INSUFFICIENT_DATA. Uses Poisson-style 90% bounds on CPA. SCALE requires ≥3 days of data, positive estimated net profit, and tracking = working. Rates not entered → downgrade (rule 6).
4. **Testing plan** — from target CPA, budget, daily limit, creative count: structure (ad sets × ads, budget type), duration, decision rules. Show the **rule-of-thumb minimum test budget = 3 × target CPA × number of creatives** and warn when the user's budget is below it. A blank testing budget uses this minimum (and says so). Daily limit is required; ask for it with a clear message. Optional **user-entered** cost-per-click and click→result estimates produce an implied CPA/CPL and a within/above break-even verdict, labelled "not predictions".
5. **Scaling plan** — vertical/horizontal/duplicate methods with reasons, step sizes, limits from remaining budget, retargeting, frequency checks.
6. **Budget simulator** — allocation presets across testing / scaling / retargeting / reserve with outcomes derived only from the user's economics.
7. **Alerts** — tracking not working, budget used ≥ threshold (computed over the project's own budget period, or calendar month if none), CPA above break-even, spend without results, frequency, etc.
8. **Decision log** — record decisions with an optional predicted metric; later enter the actual value; after 5 completed decisions show forecast accuracy, otherwise "not enough data".
9. **Progress & reports** — per-project **period selector** (all data / last 7 / 14 / 30 days / custom dates) that scopes performance, decisions, scaling and exports; period summary; **project journal** (date, stage = setup/testing/scaling/optimizing/creative/other, free text, deletable); **optional net revenue entries** (date, amount, note) producing "net result = net revenue − ad spend" for the period; downloads: performance report CSV, journal + revenue CSV, **whole-project JSON backup**, and **import project file as a new project** (validate every row; reject the whole file if any row is invalid).
10. **Assistant ("Ask Claude")** — answers questions using only the project's computed numbers; in leads mode it is told that "purchases" means leads and not to talk about orders/ROAS.
11. **Creatives library** (server version) — metadata, linking to ad names, performance patterns by angle/hook/type, idea generation from templates + the user's product facts (labelled hypotheses), offer suggestions that keep contribution above target CPA.
12. **Market research** (server version) — user-entered competitors, ads, keywords (source required), optional Ad Library/Brave search with the user's own keys; never invent volumes.
13. **Meta Ads integration** (server version) — OAuth, encrypted token, account/campaign linking, sync with rate-limit backoff, auto-sync timer; if not configured, say so plainly.

## 6. Project-per-file principle

Each project is self-contained: products, costs, rates, journal, revenue, decisions and data together. The user must never re-enter everything: provide duplicate-settings and export/import of a project file. Entering a market and currency is optional and for labelling only (use separate projects for separate markets, because costs and rates differ).

## 7. Deliverables and versions

**A. Full app (local/server)**: Node 22 (`node:sqlite`), Express 5, zod, JWT cookie auth, scrypt; React 18 + Vite frontend with EN/AR i18n and RTL; engines as pure modules (economics, testing, performance, scaling, budget, alerts, decisions, reports, assistant, creatives, research); Meta Graph client with backoff; AES-256-GCM token encryption; signed-JWT OAuth state; README quick start, `.env.example`, ARCHITECTURE.md; ≥120 backend tests and UI tests, all passing; a one-command start script; zip package.

**B. Single-file cloud version (Claude Artifact)**: one HTML page, vanilla JS, the engines bundled with Vite (lib mode, IIFE, global `MBE`) and inlined by a build script. Storage: the Artifact `db` capability, private per user (`data/users/<uid>`): one doc per project (`p_<id>`) and monthly row shards (`m_<id>_<YYYY-MM>`, capped ≈240 KB each); `user` capability for the id; `sample` for "Ask Claude"; `downloads` for exports. Everything above except creatives, research and Meta sync.

## 8. Testing and honesty requirements

- Unit-test every engine (edge cases: zero spend, zero purchases, rates at 0 and 100%, tiny samples).
- Smoke-test the UI in headless Chromium with a fake storage layer: create project, switch to leads mode, import a CSV, change period, add journal/revenue, duplicate project, build a testing plan, ask the assistant.
- Verify arithmetic by running it (e.g. price 2000, cost 300, lead→customer 25%, margin 20% → break-even CPL 425, target CPL 325).
- Final report: what was built, what was tested, what is not done, known limits. Do not claim a feature works unless you ran it.

## 9. UX details that matter

- Validation errors must **not** wipe what the user typed.
- Import results and status messages must stay visible after the re-render.
- Switching business type applies immediately and tells the user to re-enter the service value and rate.
- Hide inapplicable fields instead of asking the user to fill zeros.
- Arabic and English labels for every string; charts and tables work in RTL.
- Mobile-friendly layout; accessible labels on inputs.
