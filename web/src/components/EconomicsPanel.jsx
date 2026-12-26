import React, { useEffect, useId, useState } from 'react';
import { api } from '../api.js';
import { useApp, fmtMoney, fmtNum } from '../app-context.jsx';

// Map product-style (snake_case) values to the engine's camelCase inputs.
export function toEngineInput(p) {
  const nz = (v) => (v === null || v === undefined || Number.isNaN(v) ? undefined : v);
  return {
    price: nz(p.price),
    aov: nz(p.aov),
    productCost: nz(p.product_cost),
    shippingCost: nz(p.shipping_cost),
    returnShippingCost: nz(p.return_shipping_cost),
    packagingCost: nz(p.packaging_cost),
    paymentFeePct: nz(p.payment_fee_pct),
    paymentFeeFixed: nz(p.payment_fee_fixed),
    otherCosts: nz(p.other_costs),
    confirmationRate: nz(p.confirmation_rate),
    deliveryRate: nz(p.delivery_rate),
    returnRate: nz(p.return_rate),
    returnedProductRecoveryRate: nz(p.returned_product_recovery_rate),
    desiredMargin: nz(p.desired_margin),
  };
}

function useDebounced(value, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => { const id = setTimeout(() => setV(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return v;
}

// Label + input programmatically associated (screen readers, tests, click-to-focus).
function NumField({ label, value, onChange, step = 'any' }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="number" min="0" step={step} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

const Metric = ({ label, value, tone }) => (
  <div className={`metric ${tone || ''}`}>
    <div className="metric-label">{label}</div>
    <div className="metric-value">{value}</div>
  </div>
);

export function EconomicsPanel({ values, currency = 'USD' }) {
  const { t, locale } = useApp();
  const money = (n) => fmtMoney(n, currency, locale);
  const input = toEngineInput(values);
  const key = JSON.stringify(input);
  const debounced = useDebounced(key);
  const [state, setState] = useState({ loading: false, error: null, data: null });

  useEffect(() => {
    const inp = JSON.parse(debounced);
    if (!(inp.price > 0)) { setState({ loading: false, error: null, data: null }); return; }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    api.post('/economics/calculate', inp)
      .then(({ economics }) => !cancelled && setState({ loading: false, error: null, data: economics }))
      .catch((e) => !cancelled && setState({ loading: false, error: e.message, data: null }));
    return () => { cancelled = true; };
  }, [debounced]);

  const { data, error, loading } = state;
  return (
    <div className="card">
      <h3>{t('econTitle')} {loading && <small className="muted">{t('calculating')}</small>}</h3>
      {error && <div className="banner error">{error}</div>}
      {!data && !error && <p className="muted">{t('calcIntro')}</p>}
      {data && (
        <>
          <div className="metrics">
            <Metric label={t('breakEvenCPA')} value={money(data.thresholds.breakEvenCPA)} />
            <Metric label={t('targetCPA')} value={money(data.thresholds.targetCPA)} tone="accent" />
            <Metric label={t('breakEvenROAS')} value={data.thresholds.breakEvenROAS === null ? '—' : fmtNum(data.thresholds.breakEvenROAS)} />
            <Metric label={t('targetROAS')} value={data.thresholds.targetROAS === null ? '—' : fmtNum(data.thresholds.targetROAS)} tone="accent" />
          </div>
          <table className="kv">
            <tbody>
              <tr><th>{t('maxAcq')}</th><td>{money(data.thresholds.maxAffordableAcquisitionCost)}</td></tr>
              <tr><th>{t('contribDelivered')}</th><td>{money(data.unit.contributionPerDelivered)} ({fmtNum(data.unit.contributionMarginPct, 1)}%)</td></tr>
              <tr><th>{t('returnedLoss')}</th><td>{money(data.unit.returnedLoss)}</td></tr>
              <tr><th>{t('expRevenue')}</th><td>{money(data.perPurchase.expectedRevenue)}</td></tr>
              <tr><th>{t('expContribution')}</th><td>{money(data.perPurchase.expectedContributionBeforeAds)}</td></tr>
              <tr><th>{t('beConfirmed')}</th><td>{money(data.thresholds.breakEvenCostPerConfirmed)}</td></tr>
              <tr><th>{t('beDelivered')}</th><td>{money(data.thresholds.breakEvenCostPerDelivered)}</td></tr>
              <tr><th>{t('tgtDelivered')}</th><td>{money(data.thresholds.targetCostPerDelivered)}</td></tr>
            </tbody>
          </table>
          <h4>{t('funnel')}</h4>
          <div className="funnel">
            {[['fConfirmed', data.funnel.confirmed], ['fDelivered', data.funnel.delivered], ['fReturned', data.funnel.returned],
              ['fCancelled', data.funnel.cancelled], ['fUnresolved', data.funnel.unresolved]].map(([k, v]) => (
              <div key={k} className="funnel-row">
                <span>{t(k)}</span>
                <div className="bar"><div style={{ width: `${Math.min(100, v * 100)}%` }} /></div>
                <b>{fmtNum(v * 100, 1)}</b>
              </div>
            ))}
          </div>
          {data.warnings.length > 0 && (
            <div className="banner warn">
              <b>{t('warnings')}</b>
              <ul>{data.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
          <Evaluator input={input} currency={currency} />
          <Ledger input={input} currency={currency} />
        </>
      )}
    </div>
  );
}

function Evaluator({ input, currency }) {
  const { t, locale } = useApp();
  const money = (n) => fmtMoney(n, currency, locale);
  const [spend, setSpend] = useState('');
  const [purchases, setPurchases] = useState('');
  const [res, setRes] = useState(null);
  const [err, setErr] = useState(null);

  const run = async () => {
    setErr(null);
    try {
      const { campaign } = await api.post('/economics/evaluate', { inputs: input, spend: Number(spend), purchases: Number(purchases) });
      setRes(campaign);
    } catch (e) { setRes(null); setErr(e.message); }
  };
  return (
    <div className="subcard">
      <h4>{t('evalTitle')}</h4>
      <div className="row">
        <NumField label={t('spend')} value={spend} onChange={setSpend} />
        <NumField label={t('purchases')} value={purchases} onChange={setPurchases} step="1" />
        <button className="btn" disabled={spend === '' || purchases === ''} onClick={run}>{t('evaluate')}</button>
      </div>
      {err && <div className="banner error">{err}</div>}
      {res && (
        <>
          <div className="metrics">
            <Metric label={t('netProfit')} value={money(res.netProfit)} tone={res.profitable ? 'good' : 'bad'} />
            <Metric label={t('estRevenue')} value={money(res.revenue)} />
            <Metric label={t('netMargin')} value={res.netMarginPct === null ? '—' : `${fmtNum(res.netMarginPct, 1)}%`} />
            <Metric label={res.profitable ? t('profitable') : t('notProfitable')} value={res.profitable ? '✓' : '✗'} tone={res.profitable ? 'good' : 'bad'} />
          </div>
          <table className="kv"><tbody>
            <tr><th>{t('cpPurchase')}</th><td>{money(res.costPerPurchase)}</td></tr>
            <tr><th>{t('cpConfirmed')}</th><td>{money(res.costPerConfirmed)}</td></tr>
            <tr><th>{t('cpDelivered')}</th><td>{money(res.costPerDelivered)}</td></tr>
            <tr><th>{t('cpReturned')}</th><td>{money(res.costPerReturned)}</td></tr>
            <tr><th>{t('platformRoas')}</th><td>{fmtNum(res.platformRoas)}</td></tr>
            <tr><th>{t('realRoas')}</th><td>{fmtNum(res.realRoas)}</td></tr>
          </tbody></table>
          <p className="muted small">{t('estimateNote')}</p>
        </>
      )}
    </div>
  );
}

const STATUSES = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled', 'returned', 'refused'];

function Ledger({ input, currency }) {
  const { t, locale } = useApp();
  const money = (n) => fmtMoney(n, currency, locale);
  const [counts, setCounts] = useState(Object.fromEntries(STATUSES.map((s) => [s, ''])));
  const [adSpend, setAdSpend] = useState('');
  const [res, setRes] = useState(null);
  const [err, setErr] = useState(null);

  const run = async () => {
    setErr(null);
    const orders = STATUSES.flatMap((s) => Array.from({ length: Math.max(0, Math.floor(Number(counts[s]) || 0)) }, () => ({ status: s })));
    try {
      const { ledger } = await api.post('/economics/ledger', { inputs: input, orders, adSpend: Number(adSpend) || 0 });
      setRes(ledger);
    } catch (e) { setRes(null); setErr(e.message); }
  };
  return (
    <div className="subcard">
      <h4>{t('ledgerTitle')}</h4>
      <p className="muted small">{t('ledgerIntro')}</p>
      <div className="grid">
        {STATUSES.map((s) => (
          <NumField key={s} label={t(`o_${s}`)} value={counts[s]} step="1" onChange={(v) => setCounts({ ...counts, [s]: v })} />
        ))}
        <NumField label={t('spend')} value={adSpend} onChange={setAdSpend} />
      </div>
      <div className="row end"><button className="btn" onClick={run}>{t('compute')}</button></div>
      {err && <div className="banner error">{err}</div>}
      {res && (
        <>
          <div className="metrics">
            <Metric label={t('realizedProfit')} value={money(res.realizedNetProfit)} tone={res.realizedNetProfit > 0 ? 'good' : 'bad'} />
            <Metric label={t('profitPerDelivered')} value={money(res.profitPerDeliveredOrder)} />
            <Metric label={t('cpDelivered')} value={money(res.costPerDeliveredOrder)} />
            <Metric label={t('cpReturned')} value={money(res.costPerReturnedOrder)} />
          </div>
          {res.note && <p className="muted small">{res.note}</p>}
        </>
      )}
    </div>
  );
}
