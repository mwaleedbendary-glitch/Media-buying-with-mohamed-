import React, { useEffect, useId, useState } from 'react';
import { api } from '../api.js';
import { useApp, fmtMoney, fmtNum } from '../app-context.jsx';

const BUCKETS = ['testing', 'scaling', 'retargeting', 'creative_testing', 'reserve'];
const PRESETS = {
  testing_heavy: { testing: 50, scaling: 10, retargeting: 15, creative_testing: 15, reserve: 10 },
  balanced: { testing: 30, scaling: 35, retargeting: 15, creative_testing: 10, reserve: 10 },
  scale_heavy: { testing: 15, scaling: 55, retargeting: 15, creative_testing: 5, reserve: 10 },
};

function Num({ label, value, onChange, step = 'any' }) {
  const id = useId();
  return (
    <div className="field"><label htmlFor={id}>{label}</label>
      <input id={id} type="number" min="0" step={step} value={value} onChange={(e) => onChange(e.target.value)} /></div>
  );
}
const opt = (v) => (v === '' ? undefined : Number(v));

function useDebounced(v, ms = 350) {
  const [d, setD] = useState(v);
  useEffect(() => { const id = setTimeout(() => setD(v), ms); return () => clearTimeout(id); }, [v, ms]);
  return d;
}

export default function BudgetPlanner() {
  const { t, locale } = useApp();
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState({ adBudget: '', days: '30', production: '', operational: '', overall: '', productId: '', noWinners: false });
  const [alloc, setAlloc] = useState({ ...PRESETS.balanced });
  const [out, setOut] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => { api.get('/dashboard').then((d) => setProducts(d.products)).catch(() => {}); }, []);

  const total = BUCKETS.reduce((a, b) => a + (Number(alloc[b]) || 0), 0);
  const body = JSON.stringify({
    ad_budget: opt(form.adBudget), days: opt(form.days), allocations: Object.fromEntries(BUCKETS.map((b) => [b, Number(alloc[b]) || 0])),
    production_costs: opt(form.production), operational_costs: opt(form.operational), overall_budget: opt(form.overall),
    product_id: opt(form.productId), has_winners: form.noWinners ? false : undefined,
  });
  const debounced = useDebounced(body);

  useEffect(() => {
    const b = JSON.parse(debounced);
    if (!(b.ad_budget > 0) || Math.abs(Object.values(b.allocations).reduce((x, y) => x + y, 0) - 100) > 0.01) { setOut(null); return; }
    let cancelled = false;
    api.post('/budget/simulate', b)
      .then((r) => { if (!cancelled) { setOut(r); setError(null); } })
      .catch((e) => { if (!cancelled) { setOut(null); setError(e.message); } });
    return () => { cancelled = true; };
  }, [debounced]);

  const cur = out?.currency || products.find((p) => String(p.id) === form.productId)?.currency || 'USD';
  const money = (n) => fmtMoney(n, cur, locale);
  const set = (k) => (v) => setForm({ ...form, [k]: v });
  const r = out?.result;

  return (
    <>
      <h1>{t('bp_title')}</h1>
      <p className="muted">{t('bp_intro')}</p>
      <div className="split">
        <div className="card">
          <div className="grid">
            <Num label={t('bp_adbudget')} value={form.adBudget} onChange={set('adBudget')} />
            <Num label={t('bp_days')} value={form.days} step="1" onChange={set('days')} />
            <Num label={t('bp_production')} value={form.production} onChange={set('production')} />
            <Num label={t('bp_operational')} value={form.operational} onChange={set('operational')} />
            <Num label={t('bp_overall')} value={form.overall} onChange={set('overall')} />
            <div className="field"><label htmlFor="bp-product">{t('bp_product')}</label>
              <select id="bp-product" value={form.productId} onChange={(e) => set('productId')(e.target.value)}>
                <option value="">{t('none')}</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.client_name}</option>)}
              </select></div>
            <label className="check"><input type="checkbox" checked={form.noWinners} onChange={(e) => set('noWinners')(e.target.checked)} />{t('bp_nowinners')}</label>
          </div>
          <h4>{t('bp_alloc')}</h4>
          <div className="row">
            <span className="muted small">{t('bp_presets')}:</span>
            {Object.keys(PRESETS).map((k) => <button key={k} className="btn small" onClick={() => setAlloc({ ...PRESETS[k] })}>{t(`bp_${k}`)}</button>)}
          </div>
          <div className="grid">
            {BUCKETS.map((b) => <Num key={b} label={`${t(`bp_b_${b}`)} (%)`} value={alloc[b]} onChange={(v) => setAlloc({ ...alloc, [b]: v })} />)}
          </div>
          <p className={Math.abs(total - 100) > 0.01 ? 'error-text' : 'muted'} role="status">{t('bp_total')}: {fmtNum(total, 2)}%{Math.abs(total - 100) > 0.01 ? ` — ${t('bp_mustbe100')}` : ''}</p>
        </div>

        <div>
          {error && <div className="banner error" role="alert">{error}</div>}
          {r && (
            <div className="card">
              {r.warnings.length > 0 && <div className="banner warn"><ul>{r.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
              <table>
                <thead><tr><th /><th>%</th><th>{t('bp_amount')}</th><th>{t('bp_daily')}</th></tr></thead>
                <tbody>{r.buckets.map((b) => <tr key={b.key}><td>{t(`bp_b_${b.key}`)}</td><td>{fmtNum(b.pct, 1)}</td><td>{money(b.amount)}</td><td>{money(b.dailyAmount)}</td></tr>)}</tbody>
              </table>
              <h4>{t('bp_costs')}</h4>
              <table className="kv"><tbody>
                <tr><th>{t('bp_adbudget')}</th><td>{money(r.costs.advertising)}</td></tr>
                <tr><th>{t('bp_production')}</th><td>{money(r.costs.production)}</td></tr>
                <tr><th>{t('bp_operational')}</th><td>{money(r.costs.operational)}</td></tr>
                <tr><th>{t('bp_commitment')}</th><td>{money(r.costs.totalCommitment)}</td></tr>
              </tbody></table>
              {r.outlook && (
                <>
                  <h4>{t('bp_outlook')}</h4>
                  <div className="metrics">
                    {['optimistic', 'planning', 'pessimistic'].map((k) => (
                      <div key={k} className={`metric ${r.outlook[k].expectedNet < 0 ? 'bad' : 'good'}`}>
                        <div className="metric-label">{t(`bp_${k}`)} · CPA {fmtNum(r.outlook[k].assumedCpa)}</div>
                        <div className="metric-value">{money(r.outlook[k].expectedNet)}</div>
                        <div className="small muted">{fmtNum(r.outlook[k].purchases, 1)} {t('pf_purchases')}</div>
                      </div>
                    ))}
                  </div>
                  <p className="muted small">{t('bp_spendable')}: {money(r.outlook.spendable)}. {r.outlook.note}</p>
                </>
              )}
            </div>
          )}
          {out && (
            <div className="card">
              <h4>{t('bp_compare')}</h4>
              <table>
                <thead><tr><th /><th>{t('bp_b_testing')}</th><th>{t('bp_b_scaling')}</th><th>{t('bp_b_retargeting')}</th><th>{t('bp_b_creative_testing')}</th><th>{t('bp_b_reserve')}</th><th>{t('bp_net')}</th></tr></thead>
                <tbody>{Object.entries(out.presets).map(([k, v]) => (
                  <tr key={k}><td>{t(`bp_${k}`)}</td>{v.buckets.map((b) => <td key={b.key}>{money(b.amount)}</td>)}
                    <td>{v.outlook ? money(v.outlook.planning.expectedNet) : '—'}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
