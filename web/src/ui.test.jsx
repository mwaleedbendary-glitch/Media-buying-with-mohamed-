import React from 'react';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppProvider } from './app-context.jsx';
import App from './App.jsx';
import { buildPayload, toFormValue } from './components/Form.jsx';
import { clientFields, productFields } from './fields.js';
import { toEngineInput } from './components/EconomicsPanel.jsx';
import { dict } from './i18n.js';

// ---- tiny fetch mock: routes keyed by "METHOD /path" ----
let routes; let calls;
function json(body, status = 200) {
  return Promise.resolve({ ok: status < 400, status, statusText: 'x', json: () => Promise.resolve(body) });
}
beforeEach(() => {
  calls = [];
  routes = {};
  localStorage.clear();
  window.location.hash = '';
  vi.stubGlobal('fetch', vi.fn((url, opts = {}) => {
    const path = String(url).replace(/^\/api/, '');
    const key = `${opts.method || 'GET'} ${path}`;
    calls.push({ key, body: opts.body ? JSON.parse(opts.body) : undefined });
    const h = routes[key] ?? routes[`${opts.method || 'GET'} ${path.split('?')[0]}`];
    return h ? json(...[].concat(h(opts.body ? JSON.parse(opts.body) : undefined))) : json({ error: `no route ${key}` }, 404);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const user = { id: 1, email: 'u@x.com', name: 'U', locale: 'en', theme: 'light' };
const mount = () => render(<AppProvider><App /></AppProvider>);

describe('payload conversion (Form)', () => {
  it('converts percent fields to fractions and clears clearable ones with null', () => {
    const state = {
      name: 'P', category: '', description: '', landing_page_url: '', stock: '', avg_delivered_order_value: '',
      variations: 'Red, Blue ,', image_urls: 'a.png\n\nb.png',
      price: '500', product_cost: '150', shipping_cost: '50', return_shipping_cost: '', packaging_cost: '10',
      payment_fee_pct: '2.5', payment_fee_fixed: '0', other_costs: '0', aov: '',
      confirmation_rate: '70', delivery_rate: '80', return_rate: '', returned_product_recovery_rate: '100', desired_margin: '10',
    };
    const p = buildPayload(productFields, state);
    expect(p.confirmation_rate).toBe(0.7);
    expect(p.delivery_rate).toBe(0.8);
    expect(p.payment_fee_pct).toBe(0.025);
    expect(p.desired_margin).toBe(0.1);
    expect(p.return_rate).toBeNull(); // clearable -> explicit null so PATCH can clear it
    expect(p.aov).toBeNull();
    expect(p.variations).toEqual(['Red', 'Blue']);
    expect(p.image_urls).toEqual(['a.png', 'b.png']);
    expect(p.category).toBeNull();
    expect(p.name).toBe('P');
  });

  it('omits blank non-clearable numbers and keeps required text as empty string for server validation', () => {
    const p = buildPayload(clientFields, { name: '', currency: 'EGP', monthly_budget: '', daily_budget_limit: '10', platforms: ['meta'], objectives: '' });
    expect(p).not.toHaveProperty('monthly_budget');
    expect(p.name).toBe('');
    expect(p.daily_budget_limit).toBe(10);
    expect(p.platforms).toEqual(['meta']);
  });

  it('round-trips stored values to form strings', () => {
    const f = productFields.find((x) => x.name === 'confirmation_rate');
    expect(toFormValue(f, 0.7)).toBe('70');
    expect(toFormValue(f, 0.123456)).toBe('12.3456');
    expect(toFormValue(f, null)).toBe('');
  });

  it('maps form payload to engine input without sending NaN/null', () => {
    const e = toEngineInput({ price: 100, return_rate: null, aov: NaN, product_cost: 10 });
    expect(e.price).toBe(100);
    expect(e.returnRate).toBeUndefined();
    expect(e.aov).toBeUndefined();
    expect(e.productCost).toBe(10);
  });
});

describe('i18n', () => {
  it('Arabic has every English key (no missing translations)', () => {
    const missing = Object.keys(dict.en).filter((k) => !(k in dict.ar));
    expect(missing).toEqual([]);
    const extra = Object.keys(dict.ar).filter((k) => !(k in dict.en));
    expect(extra).toEqual([]);
  });
});

describe('auth flow and shell', () => {
  it('shows the login form when signed out, then signs in', async () => {
    routes['GET /auth/me'] = () => [{ error: 'Authentication required' }, 401];
    routes['POST /auth/login'] = () => [{ user }];
    routes['GET /dashboard'] = () => [{ counts: { clients: 0, projects: 0, activeProjects: 0, products: 0 }, monthlyBudgetByCurrency: {}, products: [], performanceData: { available: false } }];
    const u = userEvent.setup();
    mount();
    await screen.findByRole('heading', { name: 'Sign in' });
    await u.type(screen.getByLabelText('Email'), 'u@x.com');
    await u.type(screen.getByLabelText('Password'), 'secret-pass-1');
    await u.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Overview' });
    expect(calls.find((c) => c.key === 'POST /auth/login').body).toEqual({ email: 'u@x.com', password: 'secret-pass-1' });
  });

  it('shows the server error on bad credentials', async () => {
    routes['GET /auth/me'] = () => [{ error: 'x' }, 401];
    routes['POST /auth/login'] = () => [{ error: 'Invalid email or password' }, 401];
    const u = userEvent.setup();
    mount();
    await u.type(await screen.findByLabelText('Email'), 'u@x.com');
    await u.type(screen.getByLabelText('Password'), 'wrong');
    await u.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });

  it('switches to Arabic with RTL and back, and lists unbuilt modules as disabled', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['PATCH /auth/preferences'] = (b) => [{ user: { ...user, ...b } }];
    routes['GET /dashboard'] = () => [{ counts: { clients: 0, projects: 0, activeProjects: 0, products: 0 }, monthlyBudgetByCurrency: {}, products: [], performanceData: { available: false } }];
    const u = userEvent.setup();
    mount();
    await screen.findByRole('heading', { name: 'Overview' });
    expect(document.documentElement.dir).toBe('ltr');

    // every module is built now: all nav entries are real links, none is a disabled placeholder
    expect(screen.getByText('Market Research').closest('a')).toHaveAttribute('href', '#/research');
    expect(document.querySelectorAll('[aria-disabled="true"]').length).toBe(0);

    await u.click(screen.getByRole('button', { name: 'العربية' }));
    await screen.findByRole('heading', { name: 'نظرة عامة' });
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');
    expect(calls.some((c) => c.key === 'PATCH /auth/preferences' && c.body.locale === 'ar')).toBe(true);

    await u.click(screen.getByRole('button', { name: 'English' }));
    await waitFor(() => expect(document.documentElement.dir).toBe('ltr'));
  });

  it('toggles dark theme', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['PATCH /auth/preferences'] = (b) => [{ user: { ...user, ...b } }];
    routes['GET /dashboard'] = () => [{ counts: { clients: 0, projects: 0, activeProjects: 0, products: 0 }, monthlyBudgetByCurrency: {}, products: [], performanceData: { available: false } }];
    const u = userEvent.setup();
    mount();
    await screen.findByRole('heading', { name: 'Overview' });
    await u.click(screen.getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});

describe('clients page', () => {
  const emptyDash = [{ counts: {}, monthlyBudgetByCurrency: {}, products: [], performanceData: {} }];
  it('creates a client, sending a clean payload, and shows field errors from the API', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    let list = [];
    routes['GET /clients'] = () => [{ clients: list }];
    routes['POST /clients'] = (b) => {
      if (!b.name) return [{ error: 'Validation failed', details: [{ field: 'name', message: 'Client name is required' }] }, 400];
      list = [{ id: 1, ...b, currency: b.currency, platforms: b.platforms, monthly_budget: b.monthly_budget ?? 0, daily_budget_limit: 0 }];
      return [{ client: list[0] }, 201];
    };
    routes['GET /dashboard'] = () => emptyDash;
    window.location.hash = '#/clients';
    const u = userEvent.setup();
    mount();
    await u.click(await screen.findByRole('button', { name: 'New client' }));

    // submit empty -> inline error from server, typed values must survive a failed submit
    await u.type(screen.getByLabelText('Brand name'), 'KeepMe');
    await u.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Client name is required')).toBeInTheDocument();
    expect(screen.getByLabelText('Brand name')).toHaveValue('KeepMe');

    await u.type(screen.getByLabelText(/Client name/), 'Acme');
    await u.type(screen.getByLabelText('Monthly advertising budget'), '30000');
    await u.click(screen.getByLabelText('Meta'));
    await u.click(screen.getByRole('button', { name: 'Create' }));

    await screen.findByText('Acme');
    const sent = calls.filter((c) => c.key === 'POST /clients').at(-1).body;
    expect(sent).toMatchObject({ name: 'Acme', currency: 'USD', monthly_budget: 30000, platforms: ['meta'], brand_name: 'KeepMe' });
  });
});

describe('product economics panel', () => {
  it('recalculates live from form input and renders thresholds, warnings and funnel', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['POST /economics/calculate'] = (b) => [{
      economics: {
        thresholds: { breakEvenCPA: 147, targetCPA: 119, breakEvenROAS: 3.4, targetROAS: 4.2, maxAffordableAcquisitionCost: 147,
          breakEvenCostPerConfirmed: 210, breakEvenCostPerDelivered: 262.5, targetCostPerDelivered: 212.5 },
        unit: { contributionPerDelivered: 290, contributionMarginPct: 58, returnedLoss: 110 },
        perPurchase: { expectedRevenue: 280, expectedContributionBeforeAds: 147 },
        funnel: { confirmed: 0.7, delivered: 0.56, returned: 0.14, cancelled: 0.3, unresolved: 0 },
        warnings: b.desiredMargin > 0.5 ? ['Margin not achievable'] : [],
      },
    }];
    window.location.hash = '#/calculator';
    const u = userEvent.setup();
    mount();

    await screen.findByRole('heading', { name: 'Economics Calculator' });
    // no price -> no API call, hint shown
    expect(calls.some((c) => c.key === 'POST /economics/calculate')).toBe(false);

    await u.type(screen.getByLabelText(/Selling price/), '500');
    await u.clear(screen.getByLabelText('Confirmation rate (%)'));
    await u.type(screen.getByLabelText('Confirmation rate (%)'), '70');
    await screen.findByText('Break-even CPA', {}, { timeout: 2000 });

    await waitFor(() => {
      const last = calls.filter((c) => c.key === 'POST /economics/calculate').at(-1).body;
      expect(last.price).toBe(500);
      expect(last.confirmationRate).toBe(0.7); // % converted to fraction before it hits the engine
    }, { timeout: 2000 });
    const tile = (label) => screen.getByText(label).closest('.metric');
    expect(tile('Break-even CPA')).toHaveTextContent('$147.00');
    expect(tile('Target CPA')).toHaveTextContent('$119.00');
    expect(tile('Break-even ROAS')).toHaveTextContent('3.4');
  });

  it('evaluates a real campaign and the order ledger through the API', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['POST /economics/calculate'] = () => [{
      economics: {
        thresholds: { breakEvenCPA: 147, targetCPA: 119, breakEvenROAS: 3.4, targetROAS: 4.2, maxAffordableAcquisitionCost: 147,
          breakEvenCostPerConfirmed: 210, breakEvenCostPerDelivered: 262.5, targetCostPerDelivered: 212.5 },
        unit: { contributionPerDelivered: 290, contributionMarginPct: 58, returnedLoss: 110 },
        perPurchase: { expectedRevenue: 280, expectedContributionBeforeAds: 147 },
        funnel: { confirmed: 0.7, delivered: 0.56, returned: 0.14, cancelled: 0.3, unresolved: 0 }, warnings: [],
      },
    }];
    routes['POST /economics/evaluate'] = () => [{ campaign: { netProfit: 2350, revenue: 14000, netMarginPct: 16.79, profitable: true,
      costPerPurchase: 100, costPerConfirmed: 142.86, costPerDelivered: 178.57, costPerReturned: 714.29, platformRoas: 5, realRoas: 2.8 } }];
    routes['POST /economics/ledger'] = () => [{ ledger: { realizedNetProfit: 460, profitPerDeliveredOrder: 153.33, costPerDeliveredOrder: 100, costPerReturnedOrder: 300, note: '1 orders are still in the pipeline and are excluded from realized profit.' } }];
    window.location.hash = '#/calculator';
    const u = userEvent.setup();
    mount();
    await u.type(await screen.findByLabelText(/Selling price/), '500');
    await screen.findByText('Evaluate a real campaign', {}, { timeout: 2000 });

    const evalCard = screen.getByText('Evaluate a real campaign').parentElement;
    await u.type(within(evalCard).getByLabelText('Ad spend'), '5000');
    await u.type(within(evalCard).getByLabelText('Purchases reported by the platform'), '50');
    await u.click(within(evalCard).getByRole('button', { name: 'Evaluate' }));
    await screen.findByText('$2,350.00');
    expect(calls.find((c) => c.key === 'POST /economics/evaluate').body).toMatchObject({ spend: 5000, purchases: 50 });

    const ledgerCard = screen.getByText('Realized profit from real order statuses').parentElement;
    await u.type(within(ledgerCard).getByLabelText('Delivered'), '3');
    await u.type(within(ledgerCard).getByLabelText('Returned'), '1');
    await u.click(within(ledgerCard).getByRole('button', { name: 'Compute' }));
    await screen.findByText('$460.00');
    const body = calls.find((c) => c.key === 'POST /economics/ledger').body;
    expect(body.orders.filter((o) => o.status === 'delivered')).toHaveLength(3);
    expect(body.orders.filter((o) => o.status === 'returned')).toHaveLength(1);
  });
});

describe('testing planner page', () => {
  const dash = { counts: {}, monthlyBudgetByCurrency: {}, performanceData: {},
    products: [{ id: 7, name: 'Posture', client_name: 'Acme', project_name: 'P', currency: 'EGP', price: 500, thresholds: {}, warnings: [] }] };
  const plan = {
    inputs: {}, currency: 'EGP',
    plan: {
      feasible: true, assumptions: { evalSpendMultiple: 3 }, planningCPA: 119, notes: ['Reduced from 3 to 1 ad sets so each gets enough daily budget to learn.'],
      structure: { campaigns: 1, adSets: 3, adsPerAdSet: 2, budgetType: 'ABO', budgetTypeReason: 'why abo', targeting: 'broad', targetingReason: 'why broad' },
      budget: { dailyPerAdSet: 119, dailyTotal: 357, totalTestingBudget: 1071, approvedBudget: 10000, unspentReserve: 8929, budgetForInitialLearning: 1071 },
      duration: { initialDays: 3, reasoning: 'r', reviewSchedule: [{ day: 1, check: 'tracking' }], minimumEvaluation: 'm', extension: 'e', stop: 's' },
      expectedPurchases: { low: 6, mid: 9, high: 12, note: 'planning aid' },
      risk: { maxLoss: 1071, expectedNetAtPlanningCPA: 252, note: 'n' },
      decisionRules: { stop: 'stop rule' },
    },
  };

  it('generates a plan from the chosen product and sends optional fields only when filled', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['GET /dashboard'] = () => [dash];
    routes['GET /products/7/testing-plans'] = () => [{ plans: [] }];
    routes['POST /products/7/testing-plan'] = () => [plan];
    window.location.hash = '#/testing';
    const u = userEvent.setup();
    mount();
    await screen.findByRole('heading', { name: 'Testing Planner' });
    await u.click(screen.getByRole('button', { name: 'Generate plan' }));
    await screen.findByText('ABO', { selector: '.metric-value' });
    expect(screen.getByText('Total testing budget').closest('tr')).toHaveTextContent('1,071.00');
    expect(screen.getByText(/Reduced from 3 to 1/)).toBeInTheDocument();
    const sent = calls.find((c) => c.key === 'POST /products/7/testing-plan').body;
    expect(sent).toMatchObject({ creative_count: 3, save: false });
    expect(sent.testing_budget).toBeUndefined();
  });

  it('shows API refusal reason instead of a plan, and evaluates items', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['GET /dashboard'] = () => [dash];
    routes['GET /products/7/testing-plans'] = () => [{ plans: [] }];
    routes['POST /products/7/testing-plan'] = () => [{ error: 'x', details: [{ field: 'testing_budget', message: 'Enter a testing budget (the client has no monthly budget set).' }] }, 400];
    routes['POST /products/7/testing/evaluate'] = () => [{ trackingVerified: false, results: [
      { name: 'Ad A', decision: 'INSUFFICIENT_DATA', confidence: 'none', reason: 'Not enough data to make a reliable decision.', nextAction: 'Verify tracking' }] }];
    window.location.hash = '#/testing';
    const u = userEvent.setup();
    mount();
    await screen.findByRole('heading', { name: 'Testing Planner' });
    await u.click(screen.getByRole('button', { name: 'Generate plan' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a testing budget');

    await u.type(screen.getByLabelText('Name'), 'Ad A');
    await u.type(screen.getByLabelText('Ad spend'), '1000');
    await u.click(screen.getByRole('button', { name: 'Evaluate' }));
    await screen.findByText('INSUFFICIENT_DATA');
    expect(screen.getByText(/Tracking is not marked/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /products/7/testing/evaluate').body.items).toEqual([{ name: 'Ad A', spend: 1000, purchases: 0 }]);
  });
});

describe('performance page', () => {
  const projects = [{ id: 3, name: 'Launch', client_name: 'Acme', client_currency: 'EGP' }];
  const decision = { decision: 'PAUSE', confidence: 'low', reason: 'CPA above break-even.', financialImpact: 'loses 228', nextAction: 'Pause and diagnose', risk: 'r', supportingMetrics: {} };
  const row = { name: 'C1', spend: 1500.5, purchases: 4, cpa: 375.13, roas: 1.333, ctr: 0.01667, impressions: 15000, reach: 12000, frequencyApprox: 1.25, cpm: 100.03,
    clicks: 250, cpc: 6, lpv: 180, atc: 25, ic: 12, revenue: 2000, conversionRate: 0.016, days: 2, estimatedNetProfit: -912.5, decision,
    diagnostics: { issues: [{ code: 'HIGH_CPA', severity: 'high', observed: 'CPA 375 is above break-even 147', possibleCauses: ['Weak creative'], investigation: 'Compare ad sets', suggestedAction: 'Pause worst ads' }],
      skipped: [{ code: 'LOW_CHECKOUT_RATE', reason: 'Needs >= 30 add-to-carts.' }], note: 'Causes listed are hypotheses to investigate, not confirmed causes.' } };
  const perf = { level: 'campaign', hasData: true, trackingVerified: false, unavailableReason: null, product: { id: 9, name: 'Posture' }, thresholds: { targetCPA: 119, breakEvenCPA: 147 },
    totals: { ...row, decision: undefined, diagnostics: undefined }, rows: [row], series: [{ date: '2026-03-01', spend: 1000.5, purchases: 4, cpa: 250, roas: 2 }, { date: '2026-03-02', spend: 500, purchases: 0, cpa: null, roas: 0 }] };

  const setup = () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['GET /projects'] = () => [{ projects }];
    routes['GET /projects/3/products'] = () => [{ products: [{ id: 9, name: 'Posture' }] }];
    routes['GET /projects/3/imports'] = () => [{ imports: [{ id: 1, filename: 'march.csv', created_at: '2026-03-03', rows_ok: 2, rows_failed: 0, rows_live: 2, errors: [] }] }];
    routes['GET /projects/3/performance'] = () => [perf];
    window.location.hash = '#/performance';
  };

  it('shows metrics, decision, diagnostics with honest skipped checks, tracking warning and a gap-safe chart', async () => {
    setup();
    mount();
    await screen.findByRole('heading', { name: 'Performance Analysis' });
    await screen.findByText('C1');
    expect(screen.getByText(/Tracking is not marked/)).toBeInTheDocument();
    expect(screen.getByText('PAUSE')).toBeInTheDocument();
    expect(screen.getByText('march.csv')).toBeInTheDocument();
    // CPA series has a null day: chart renders from valid points only
    expect(screen.getByRole('img', { name: /CPA: 1 points, latest/ })).toBeInTheDocument();

    const u = userEvent.setup();
    await u.click(screen.getByText('C1'));
    expect(await screen.findByText(/HIGH_CPA/)).toBeInTheDocument();
    expect(screen.getByText(/Weak creative/)).toBeInTheDocument();
    expect(screen.getByText(/LOW_CHECKOUT_RATE \(Needs >= 30 add-to-carts\.\)/)).toBeInTheDocument();
    expect(screen.getByText(/hypotheses to investigate/)).toBeInTheDocument();
  });

  it('uploads a CSV file to the import endpoint and reports row counts and errors', async () => {
    setup();
    routes['POST /projects/3/imports'] = (b) => [{ import: { id: 2, rows_ok: 5, rows_failed: 1, errors: [{ line: 4, message: 'Invalid date "x" (use YYYY-MM-DD).' }] }, mapped: {} }, 201];
    const u = userEvent.setup();
    mount();
    await screen.findByText('C1');
    const file = new File(['a,b\n1,2'], 'export.csv', { type: 'text/csv' });
    await u.upload(screen.getByLabelText('Choose a CSV file'), file);
    expect(await screen.findByText(/5 rows imported, 1 rows skipped/)).toBeInTheDocument();
    expect(screen.getByText(/Line 4: Invalid date/)).toBeInTheDocument();
    const sent = calls.find((c) => c.key === 'POST /projects/3/imports').body;
    expect(sent).toEqual({ filename: 'export.csv', csv: 'a,b\n1,2' });
  });

  it('applies level and date filters through the query string', async () => {
    setup();
    const u = userEvent.setup();
    mount();
    await screen.findByText('C1');
    await u.click(screen.getByRole('button', { name: 'Ad set' }));
    await waitFor(() => expect(calls.some((c) => c.key.includes('level=adset'))).toBe(true));
    await u.type(screen.getByLabelText('From'), '2026-03-02');
    await u.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(calls.some((c) => c.key.includes('from=2026-03-02'))).toBe(true));
  });
});

describe('dashboard performance block', () => {
  it('renders per-currency totals and trends from the API', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['GET /dashboard'] = () => [{ counts: { clients: 1, projects: 1, activeProjects: 1, products: 0 }, monthlyBudgetByCurrency: {}, products: [],
      performanceData: { available: true, currencies: [{ currency: 'EGP', totals: { spend: 1500.5, revenue: 2000, purchases: 4, cpa: 375.13, roas: 1.333 },
        series: [{ date: '2026-03-01', spend: 1000, purchases: 4, cpa: 250, roas: 2 }, { date: '2026-03-02', spend: 500, purchases: 0, cpa: null, roas: 0 }],
        bestCampaign: { name: 'C1', roas: 1.333 }, worstCampaign: null, bestAd: null, activeCampaigns: 1, budgetConsumption: { pct: 15 } }] } }];
    mount();
    await screen.findByText(/Advertising performance · EGP/);
    expect(screen.getByText('Total ad spend').closest('.metric')).toHaveTextContent('1,500.50');
    expect(screen.getByText('Budget used this month').closest('.metric')).toHaveTextContent('15%');
    expect(screen.getByText(/Best campaign/).closest('tr')).toHaveTextContent('C1');
    expect(screen.queryByText(/Worst campaign/)).toBeNull();
  });
});

describe('scaling center', () => {
  const projects = [{ id: 3, name: 'Launch', client_name: 'Acme', client_currency: 'EGP' }];
  const win = { name: 'C1 › S1', spend: 450, purchases: 12, cpa: 37.5 };
  const planWithWinner = {
    currency: 'EGP', trackingVerified: true, product: { id: 9, name: 'Posture' },
    plan: {
      hasWinners: true, disclaimer: 'Scenario CPAs are assumptions, not forecasts. Future CPA and ROAS are not guaranteed.',
      winners: { winningCampaigns: [], winningAdSets: [win], winningAds: [], mostProfitableAds: [], watchList: [], underperformers: [{ name: 'C1 › S2', spend: 450, purchases: 0, cpa: null }], notAvailable: ['Profitable audiences need breakdowns.'] },
      methods: [{ method: 'vertical', recommended: true, why: 'A winner exists and there is room.', advantages: ['Simple'], risks: ['CPA rises'] },
        { method: 'horizontal', recommended: false, why: 'Not justified with fewer than two winning ad sets.', advantages: ['New pools'], risks: ['Thinner budget'] }],
      current: { dailyBudget: 150, observedCpa: 37.5, source: 'average daily spend of the winning item(s) over 3 day(s)' },
      scenarios: [
        { key: 'conservative', recommendedDailyBudget: 180, increasePct: 20, weeklyBudget: 1260, expectedSpend: 1260, assumedCpa: 39.38, expectedPurchases: 32, expectedRevenue: 8960, expectedProfit: 3444, riskLevel: 'low', assumption: 'Assumes CPA worsens by 5%.', warnings: [] },
        { key: 'aggressive', recommendedDailyBudget: 300, increasePct: 100, weeklyBudget: 2100, expectedSpend: 2100, assumedCpa: 50.63, expectedPurchases: 41, expectedRevenue: 11600, expectedProfit: 3900, riskLevel: 'medium', assumption: 'x', warnings: ['Large budget jump: more likely to disturb delivery.'] }],
      structure: { campaigns: [{ name: 'Posture | SCALE | Prospecting | CBO', budgetStrategy: 'CBO', dailyBudget: 153, newCreativeVariations: 2, adSets: [{ name: 'Broad', audience: 'Broad targeting', ads: ['A1'] }], exclusions: ['Purchasers (last 180 days)'] }],
        steps: ['Open Ads Manager and create the prospecting campaign.'], note: 'These are instructions to build manually. This platform does not create or modify campaigns.' },
      monitoring: { frequency: 'Check daily.', reviewPeriod: 'Every 3 days.', increaseConditions: 'CPA <= 119 for 3 days.', reduceConditions: 'Reduce 20-30%.', fatigueSignals: ['Frequency above 3'], stopConditions: ['CPA above break-even'], caution: 'Never scale on a single good day.' },
    },
  };

  const setup = () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['GET /projects'] = () => [{ projects }];
    routes['GET /projects/3/products'] = () => [{ products: [{ id: 9, name: 'Posture' }] }];
    routes['GET /projects/3/scaling-plans'] = () => [{ plans: [] }];
    window.location.hash = '#/scaling';
  };

  it('renders winners, methods, scenarios with warnings, structure and the no-API-write note; sends options', async () => {
    setup();
    routes['POST /projects/3/scaling'] = () => [planWithWinner];
    const u = userEvent.setup();
    mount();
    await screen.findByRole('heading', { name: 'Scaling Center' });
    await u.type(screen.getByLabelText(/Current daily budget/), '200');
    await u.click(screen.getByLabelText('Include a retargeting campaign'));
    await u.click(screen.getByRole('button', { name: 'Build scaling plan' }));
    await screen.findByText('Winning ad sets');
    expect(screen.getByText(/C1 › S1 · CPA 37.5/)).toBeInTheDocument();
    expect(screen.getByText('Vertical scaling').closest('tr')).toHaveTextContent('Recommended');
    expect(screen.getByText('Horizontal scaling').closest('tr')).toHaveTextContent('Not now');
    expect(screen.getByText('Conservative').closest('tr')).toHaveTextContent('180.00');
    expect(screen.getByText(/Large budget jump/)).toBeInTheDocument();
    expect(screen.getByText(/does not create or modify campaigns/)).toBeInTheDocument();
    expect(screen.getByText(/not guaranteed/)).toBeInTheDocument();
    const sent = calls.find((c) => c.key === 'POST /projects/3/scaling').body;
    expect(sent).toMatchObject({ product_id: 9, current_daily: 200, retargeting: false, save: false });
  });

  it('shows "no winners" with the reason and no scenarios', async () => {
    setup();
    routes['POST /projects/3/scaling'] = () => [{ currency: 'EGP', trackingVerified: false, plan: { hasWinners: false, reason: 'No item has passed the scaling criteria.', nextAction: 'Keep testing. Do not scale yet.',
      winners: { winningCampaigns: [], winningAdSets: [], winningAds: [], mostProfitableAds: [], watchList: [], underperformers: [], notAvailable: [] },
      methods: [{ method: 'vertical', recommended: false, why: 'No proven winner yet: scaling anything now would be guessing.', advantages: ['a'], risks: ['r'] }] } }];
    const u = userEvent.setup();
    mount();
    await u.click(await screen.findByRole('button', { name: 'Build scaling plan' }));
    expect(await screen.findByText(/Do not scale yet/)).toBeInTheDocument();
    expect(screen.getByText(/Tracking is not marked/)).toBeInTheDocument();
    expect(screen.queryByText('Budget scenarios')).toBeNull();
  });
});

describe('budget planner', () => {
  const sim = { currency: 'EGP', economicsUsed: true,
    result: { adBudget: 10000, days: 30, costs: { advertising: 10000, production: 2000, operational: 1000, totalCommitment: 13000, overallBudget: 12000 },
      buckets: [{ key: 'testing', pct: 30, amount: 3000, dailyAmount: 100 }, { key: 'scaling', pct: 35, amount: 3500, dailyAmount: 116.67 }, { key: 'retargeting', pct: 15, amount: 1500, dailyAmount: 50 },
        { key: 'creative_testing', pct: 10, amount: 1000, dailyAmount: 33.33 }, { key: 'reserve', pct: 10, amount: 1000, dailyAmount: 33.33 }],
      outlook: { spendable: 9000, note: 'Only a rough envelope, not a forecast.', optimistic: { assumedCpa: 95.2, purchases: 94.5, expectedNet: 4897.06 }, planning: { assumedCpa: 119, purchases: 75.6, expectedNet: 2117.65 }, pessimistic: { assumedCpa: 166.6, purchases: 54, expectedNet: -1058.82 } },
      warnings: ['Ad budget + production + operational costs (13000) exceed the overall budget (12000) by 1000.'] },
    presets: { testing_heavy: { buckets: [{ key: 'testing', amount: 5000 }, { key: 'scaling', amount: 1000 }, { key: 'retargeting', amount: 1500 }, { key: 'creative_testing', amount: 1500 }, { key: 'reserve', amount: 1000 }], outlook: null },
      balanced: { buckets: [], outlook: null }, scale_heavy: { buckets: [], outlook: null } } };

  it('only calls the API with a valid 100% allocation; shows warnings and cost separation', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['GET /dashboard'] = () => [{ counts: {}, monthlyBudgetByCurrency: {}, performanceData: {}, products: [{ id: 9, name: 'Posture', client_name: 'Acme', currency: 'EGP' }] }];
    routes['POST /budget/simulate'] = () => [sim];
    window.location.hash = '#/budget';
    const u = userEvent.setup();
    mount();
    await screen.findByRole('heading', { name: 'Budget Planner' });
    await u.type(screen.getByLabelText('Advertising budget'), '10000');
    await u.type(screen.getByLabelText(/Production costs/), '2000');
    expect(await screen.findByText(/exceed the overall budget/, {}, { timeout: 2500 })).toBeInTheDocument();
    expect(screen.getByText('Total commitment').closest('tr')).toHaveTextContent('13,000.00');
    expect(screen.getByText('Pessimistic · CPA 166.6').closest('.metric')).toHaveClass('bad');
    const first = calls.filter((c) => c.key === 'POST /budget/simulate').at(-1).body;
    expect(first.allocations).toEqual({ testing: 30, scaling: 35, retargeting: 15, creative_testing: 10, reserve: 10 });
    expect(first.production_costs).toBe(2000);
    expect(first.overall_budget).toBeUndefined();

    // break the total: message appears and the result is cleared (no API call for invalid allocations)
    const before = calls.filter((c) => c.key === 'POST /budget/simulate').length;
    await u.clear(screen.getByLabelText('Reserve (%)'));
    await u.type(screen.getByLabelText('Reserve (%)'), '5');
    expect(screen.getByRole('status')).toHaveTextContent('Allocations must add up to 100%');
    await new Promise((r) => setTimeout(r, 600));
    expect(calls.filter((c) => c.key === 'POST /budget/simulate').length).toBe(before);
    expect(screen.queryByText(/exceed the overall budget/)).toBeNull();
  });

  it('preset buttons fill the allocations', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['GET /dashboard'] = () => [{ counts: {}, monthlyBudgetByCurrency: {}, performanceData: {}, products: [] }];
    window.location.hash = '#/budget';
    const u = userEvent.setup();
    mount();
    await screen.findByRole('heading', { name: 'Budget Planner' });
    await u.click(screen.getByRole('button', { name: 'Scale-heavy' }));
    expect(screen.getByLabelText('Scaling (%)')).toHaveValue(55);
    expect(screen.getByLabelText('Testing (%)')).toHaveValue(15);
  });
});

describe('research, creatives, settings (Meta + demo)', () => {
  const project = { id: 5, name: 'P', client_name: 'C', client_currency: 'EGP' };
  const nav = (hash) => { window.location.hash = hash; };

  it('research page shows the verdict with reasons and gaps, and requires a source for keywords', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['GET /projects'] = () => [{ projects: [project] }];
    routes['GET /projects/5/research/summary'] = () => [{ verdict: 'INSUFFICIENT_DATA', score: 17, reasons: ['Research completeness is 17%: not enough evidence for a reliable decision.'], gaps: ['0 direct competitors (need 3-5)'], pricing: null, note: 'n' }];
    routes['GET /projects/5/research/profile'] = () => [{ profile: {}, fields: [] }];
    for (const k of ['competitors', 'ads', 'keywords']) routes[`GET /projects/5/research/${k}`] = () => [{ items: [] }];
    routes['GET /research/providers'] = () => [{ search: false, adLibrary: false }];
    routes['POST /projects/5/research/keywords'] = () => [{ item: {} }, 201];
    nav('#/research');
    const u = userEvent.setup();
    mount();
    expect(await screen.findByText('Not enough data to make a reliable decision.')).toBeInTheDocument();
    expect(screen.getByText(/0 direct competitors/)).toBeInTheDocument();
    expect(screen.getByText(/Not configured on the server/)).toBeInTheDocument(); // search provider not faked
    await u.type(screen.getByLabelText('Keywords'), 'posture');
    await u.type(screen.getByLabelText('Source of these figures (required)'), 'Keyword Planner');
    await u.click(screen.getAllByRole('button', { name: 'Add' }).at(-1));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /projects/5/research/keywords' && c.body.source === 'Keyword Planner')).toBe(true));
  });

  it('creatives page lists a creative with its real linked performance and a winner badge', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['GET /projects'] = () => [{ projects: [project] }];
    routes['GET /projects/5/creatives'] = () => [{ types: ['ugc', 'static_image'], creatives: [{ id: 1, name: 'Video 1', type: 'ugc', media_kind: 'link', hook: 'Hook!', perf: { spend: 1500, purchases: 20, cpa: 75, decision: 'SCALE' } }],
      analysis: { insights: [], winners: [1], totals: { unmatchedLinks: [] }, note: 'Not enough linked creatives to detect patterns.' } }];
    nav('#/creatives');
    mount();
    expect(await screen.findByText('Video 1')).toBeInTheDocument();
    expect(screen.getByText('Winner')).toBeInTheDocument();
    expect(screen.getByText('SCALE')).toBeInTheDocument();
    expect(screen.getByText('Not enough linked creatives to detect patterns.')).toBeInTheDocument();
  });

  it('settings: Meta not configured explains the token option; demo data can be loaded', async () => {
    routes['GET /auth/me'] = () => [{ user }];
    routes['GET /meta/status'] = () => [{ configured: false, connected: false }];
    routes['GET /demo/status'] = () => [{ present: false }];
    routes['POST /demo/load'] = () => [{ ok: true }, 201];
    nav('#/settings');
    const u = userEvent.setup();
    mount();
    expect(await screen.findByText(/App credentials not configured/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect with Meta' })).toBeNull();
    await u.click(await screen.findByRole('button', { name: 'Load demo data' }));
    expect(await screen.findByText('Demo data loaded.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Delete demo data' })).toBeInTheDocument();
  });
});
