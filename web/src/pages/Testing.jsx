import React, { useEffect, useId, useState } from 'react';
import { api } from '../api.js';
import { useApp, fmtMoney, fmtNum } from '../app-context.jsx';

function Num({ label, value, onChange, step = 'any' }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="number" min="0" step={step} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

const optNum = (v) => (v === '' ? undefined : Number(v));

export default function Testing() {
  const { t, locale } = useApp();
  const [products, setProducts] = useState(null);
  const [productId, setProductId] = useState('');
  const [form, setForm] = useState({ creatives: '3', budget: '', daily: '', prevCpa: '' });
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState(null);
  const [savedMsg, setSavedMsg] = useState(false);

  useEffect(() => {
    api.get('/dashboard').then((d) => {
      setProducts(d.products);
      if (d.products[0]) setProductId(String(d.products[0].id));
    }).catch((e) => setError(e.message));
  }, []);

  const loadHistory = (id) => id && api.get(`/products/${id}/testing-plans`).then((d) => setHistory(d.plans)).catch(() => {});
  useEffect(() => { setResult(null); setSavedMsg(false); loadHistory(productId); }, [productId]);

  const body = (save) => ({
    creative_count: Number(form.creatives),
    testing_budget: optNum(form.budget),
    daily_budget_limit: optNum(form.daily),
    previous_cpa: optNum(form.prevCpa),
    save,
  });

  const generate = async (save = false) => {
    setError(null); setSavedMsg(false);
    try {
      const r = await api.post(`/products/${productId}/testing-plan`, body(save));
      setResult(r);
      if (save) { setSavedMsg(true); loadHistory(productId); }
    } catch (e) {
      setResult(null);
      setError(e.details?.[0]?.message || e.message);
    }
  };

  if (products === null) return error ? <div className="banner error">{error}</div> : <p className="muted">{t('loading')}</p>;
  if (products.length === 0) return <><h1>{t('tp_title')}</h1><div className="banner info">{t('tp_noproducts')} <a href="#/projects">{t('nav_projects')}</a></div></>;

  const product = products.find((p) => String(p.id) === productId);
  const cur = product?.currency || 'USD';
  const money = (n) => fmtMoney(n, cur, locale);

  return (
    <>
      <h1>{t('tp_title')}</h1>
      <p className="muted">{t('tp_intro')}</p>
      <div className="card">
        <div className="grid">
          <div className="field"><label htmlFor="tp-product">{t('tp_product')}</label>
            <select id="tp-product" value={productId} onChange={(e) => setProductId(e.target.value)}>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.client_name}</option>)}
            </select></div>
          <Num label={t('tp_creatives')} value={form.creatives} step="1" onChange={(v) => setForm({ ...form, creatives: v })} />
          <Num label={t('tp_budget')} value={form.budget} onChange={(v) => setForm({ ...form, budget: v })} />
          <Num label={t('tp_daily')} value={form.daily} onChange={(v) => setForm({ ...form, daily: v })} />
          <Num label={t('tp_prevcpa')} value={form.prevCpa} onChange={(v) => setForm({ ...form, prevCpa: v })} />
        </div>
        <div className="row end">
          <button className="btn primary" onClick={() => generate(false)}>{t('tp_generate')}</button>
        </div>
        {error && <div className="banner error" role="alert">{error}</div>}
      </div>

      {result && <Plan result={result} money={money} onSave={() => generate(true)} saved={savedMsg} />}
      <Evaluate productId={productId} />
      {history.length > 0 && (
        <div className="card">
          <h3>{t('tp_history')}</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>#</th><th>{t('tp_day')}</th><th>{t('tp_adsets')}</th><th>{t('tp_totaltest')}</th></tr></thead>
            <tbody>{history.map((h) => (
              <tr key={h.id}><td>{h.id}</td><td>{h.created_at}</td>
                <td>{h.plan.feasible ? h.plan.structure.adSets : '—'}</td>
                <td>{h.plan.feasible ? money(h.plan.budget.totalTestingBudget) : t('tp_infeasible')}</td></tr>
            ))}</tbody>
          </table></div>
        </div>
      )}
    </>
  );
}

function Plan({ result, money, onSave, saved }) {
  const { t } = useApp();
  const p = result.plan;
  if (!p.feasible) {
    return (
      <div className="card">
        <div className="banner error"><b>{t('tp_infeasible')}</b><div>{p.reason}</div></div>
        <table className="kv"><tbody>
          <tr><th>{t('tp_minreq')} — {t('tp_dailybudget')}</th><td>{money(p.minimumRequired.dailyBudget)}</td></tr>
          <tr><th>{t('tp_minreq')} — {t('tp_totalbudget')}</th><td>{money(p.minimumRequired.totalBudget)}</td></tr>
        </tbody></table>
        <p>{p.recommendation}</p>
      </div>
    );
  }
  const s = p.structure; const b = p.budget; const d = p.duration;
  return (
    <>
      <div className="card">
        <div className="row between"><h3>{t('tp_structure')}</h3>
          <div className="row">
            {saved && <span className="pill active" role="status">{t('tp_saved')}</span>}
            {!saved && !result.id && <button className="btn" onClick={onSave}>{t('tp_save')}</button>}
          </div></div>
        <div className="metrics">
          {[['tp_campaigns', s.campaigns], ['tp_adsets', s.adSets], ['tp_adsperset', s.adsPerAdSet], ['tp_budgettype', s.budgetType], ['tp_targeting', s.targeting]].map(([k, v]) => (
            <div className="metric" key={k}><div className="metric-label">{t(k)}</div><div className="metric-value">{v}</div></div>
          ))}
        </div>
        <p className="muted small"><b>{s.budgetType}:</b> {s.budgetTypeReason}</p>
        <p className="muted small"><b>{s.targeting}:</b> {s.targetingReason}</p>
      </div>

      <div className="split">
        <div className="card">
          <h3>{t('tp_budgetcalc')}</h3>
          <table className="kv"><tbody>
            <tr><th>{t('tp_dailyperset')}</th><td>{money(b.dailyPerAdSet)}</td></tr>
            <tr><th>{t('tp_dailytotal')}</th><td>{money(b.dailyTotal)}</td></tr>
            <tr><th>{t('tp_totaltest')}</th><td>{money(b.totalTestingBudget)}</td></tr>
            <tr><th>{t('tp_approved')}</th><td>{money(b.approvedBudget)}</td></tr>
            <tr><th>{t('tp_reserve')}</th><td>{money(b.unspentReserve)}</td></tr>
            <tr><th>{t('tp_learning')}</th><td>{money(b.budgetForInitialLearning)}</td></tr>
          </tbody></table>
          <h4>{t('tp_forecast')}</h4>
          <div className="metrics">
            {[['tp_low', p.expectedPurchases.low], ['tp_mid', p.expectedPurchases.mid], ['tp_high', p.expectedPurchases.high]].map(([k, v]) => (
              <div className="metric" key={k}><div className="metric-label">{t(k)}</div><div className="metric-value">{fmtNum(v, 1)}</div></div>
            ))}
          </div>
          <p className="muted small">{p.expectedPurchases.note}</p>
          <h4>{t('tp_risk')}</h4>
          <table className="kv"><tbody>
            <tr><th>{t('tp_maxloss')}</th><td>{money(p.risk.maxLoss)}</td></tr>
            <tr><th>{t('tp_expnet')}</th><td>{money(p.risk.expectedNetAtPlanningCPA)}</td></tr>
          </tbody></table>
          <p className="muted small">{p.risk.note}</p>
        </div>

        <div className="card">
          <h3>{t('tp_duration')}</h3>
          <p><b>{t('tp_days')}:</b> {d.initialDays}</p>
          <p className="muted small">{d.reasoning}</p>
          <ul>{d.reviewSchedule.map((r) => <li key={r.day}><b>{t('tp_day')} {r.day}:</b> {r.check}</li>)}</ul>
          <p className="small">{d.minimumEvaluation}</p>
          <p className="small">{d.extension}</p>
          <p className="small">{d.stop}</p>
          <h4>{t('tp_rules')}</h4>
          <ul className="small">{Object.entries(p.decisionRules).map(([k, v]) => <li key={k}>{v}</li>)}</ul>
        </div>
      </div>

      {p.notes.length > 0 && <div className="banner warn"><b>{t('tp_notes')}</b><ul>{p.notes.map((n) => <li key={n}>{n}</li>)}</ul></div>}
      <details className="card"><summary>{t('tp_assump')}</summary>
        <table className="kv"><tbody>{Object.entries(p.assumptions).map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>
      </details>
    </>
  );
}

function Evaluate({ productId }) {
  const { t } = useApp();
  const [rows, setRows] = useState([{ name: '', spend: '', purchases: '' }]);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => { setRes(null); setErr(null); }, [productId]);

  const setRow = (i, k, v) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const run = async () => {
    setErr(null);
    try {
      const items = rows.filter((r) => r.spend !== '').map((r) => ({ name: r.name || undefined, spend: Number(r.spend), purchases: Number(r.purchases || 0) }));
      setRes(await api.post(`/products/${productId}/testing/evaluate`, { items }));
    } catch (e) { setRes(null); setErr(e.details?.[0]?.message || e.message); }
  };
  return (
    <div className="card">
      <h3>{t('tp_eval')}</h3>
      <p className="muted small">{t('tp_evalintro')}</p>
      {rows.map((r, i) => (
        <div className="row" key={i}>
          <div className="field"><label htmlFor={`en${i}`}>{t('tp_name')}</label>
            <input id={`en${i}`} value={r.name} onChange={(e) => setRow(i, 'name', e.target.value)} /></div>
          <Num label={t('spend')} value={r.spend} onChange={(v) => setRow(i, 'spend', v)} />
          <Num label={t('purchases')} value={r.purchases} step="1" onChange={(v) => setRow(i, 'purchases', v)} />
        </div>
      ))}
      <div className="row end">
        <button className="btn" onClick={() => setRows([...rows, { name: '', spend: '', purchases: '' }])}>{t('tp_addrow')}</button>
        <button className="btn primary" onClick={run}>{t('tp_run')}</button>
      </div>
      {err && <div className="banner error" role="alert">{err}</div>}
      {res && !res.trackingVerified && <div className="banner warn">{t('tp_trackingwarn')}</div>}
      {res && (
        <div className="table-wrap"><table>
          <thead><tr><th>{t('tp_name')}</th><th>{t('tp_decision')}</th><th>{t('tp_confidence')}</th><th>{t('tp_reason')}</th><th>{t('tp_next')}</th></tr></thead>
          <tbody>{res.results.map((x, i) => (
            <tr key={i}><td>{x.name || `#${i + 1}`}</td><td><span className={`pill ${x.decision === 'POTENTIAL_WINNER' ? 'active' : x.decision === 'STOP' ? '' : 'paused'}`}>{x.decision}</span></td>
              <td>{x.confidence}</td><td>{x.reason}</td><td>{x.nextAction}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}
