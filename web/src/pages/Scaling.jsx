import React, { useEffect, useId, useState } from 'react';
import { api } from '../api.js';
import { useApp, fmtMoney, fmtNum } from '../app-context.jsx';

const riskPill = (r) => (r === 'low' ? 'active' : r === 'high' ? 'bad' : 'paused');

export default function Scaling() {
  const { t, locale } = useApp();
  const [projects, setProjects] = useState(null);
  const [projectId, setProjectId] = useState('');
  const [products, setProducts] = useState([]);
  const [productId, setProductId] = useState('');
  const [currentDaily, setCurrentDaily] = useState('');
  const [retargeting, setRetargeting] = useState(true);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const dailyId = useId();

  useEffect(() => {
    api.get('/projects').then((d) => { setProjects(d.projects); if (d.projects[0]) setProjectId(String(d.projects[0].id)); }).catch((e) => setError(e.message));
  }, []);
  const loadHistory = (id) => id && api.get(`/projects/${id}/scaling-plans`).then((d) => setHistory(d.plans)).catch(() => {});
  useEffect(() => {
    if (!projectId) return;
    setResult(null); setSaved(false); setError(null); setProductId('');
    api.get(`/projects/${projectId}/products`).then((d) => { setProducts(d.products); if (d.products[0]) setProductId(String(d.products[0].id)); }).catch(() => {});
    loadHistory(projectId);
  }, [projectId]);

  const run = async (save) => {
    setError(null); setSaved(false);
    try {
      const body = { retargeting, save };
      if (productId) body.product_id = Number(productId);
      if (currentDaily !== '') body.current_daily = Number(currentDaily);
      const r = await api.post(`/projects/${projectId}/scaling`, body);
      setResult(r);
      if (save) { setSaved(true); loadHistory(projectId); }
    } catch (e) { setResult(null); setError(e.details?.[0]?.message || e.message); }
  };

  if (projects === null) return error ? <div className="banner error">{error}</div> : <p className="muted">{t('loading')}</p>;
  if (projects.length === 0) return <><h1>{t('sc_title')}</h1><div className="banner info">{t('sc_noprojects')} <a href="#/projects">{t('nav_projects')}</a></div></>;

  const cur = result?.currency || projects.find((p) => String(p.id) === projectId)?.client_currency || 'USD';
  const money = (n) => fmtMoney(n, cur, locale);
  return (
    <>
      <h1>{t('sc_title')}</h1>
      <p className="muted">{t('sc_intro')}</p>
      <div className="card">
        <div className="grid">
          <div className="field"><label htmlFor="sc-project">{t('pf_project')}</label>
            <select id="sc-project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.client_name}</option>)}
            </select></div>
          <div className="field"><label htmlFor="sc-product">{t('pf_product')}</label>
            <select id="sc-product" value={productId} onChange={(e) => setProductId(e.target.value)}>
              {products.length === 0 && <option value="">—</option>}
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></div>
          <div className="field"><label htmlFor={dailyId}>{t('sc_current')}</label>
            <input id={dailyId} type="number" min="0" step="any" value={currentDaily} onChange={(e) => setCurrentDaily(e.target.value)} /></div>
          <label className="check"><input type="checkbox" checked={retargeting} onChange={(e) => setRetargeting(e.target.checked)} />{t('sc_retarget')}</label>
        </div>
        <div className="row end"><button className="btn primary" onClick={() => run(false)}>{t('sc_generate')}</button></div>
        {error && <div className="banner error" role="alert">{error}</div>}
      </div>

      {result && <PlanView result={result} money={money} saved={saved} onSave={() => run(true)} />}

      {history.length > 0 && (
        <div className="card"><h3>{t('sc_history')}</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>#</th><th>{t('pf_file')}</th><th>{t('sc_winners')}</th><th>{t('sc_newdaily')}</th></tr></thead>
            <tbody>{history.map((h) => (
              <tr key={h.id}><td>{h.id}</td><td>{h.created_at}</td><td>{h.has_winners ? '✓' : t('sc_nowinners')}</td>
                <td>{h.has_winners ? money(h.plan.scenarios[0].recommendedDailyBudget) : '—'}</td></tr>
            ))}</tbody>
          </table></div></div>
      )}
    </>
  );
}

function NameList({ title, items }) {
  if (!items.length) return null;
  return <div><b>{title}</b><ul className="small">{items.map((i) => <li key={i.name}>{i.name} · CPA {fmtNum(i.cpa)} · {fmtNum(i.purchases, 0)}</li>)}</ul></div>;
}

function PlanView({ result, money, saved, onSave }) {
  const { t } = useApp();
  const p = result.plan;
  const w = p.winners;
  return (
    <>
      {!result.trackingVerified && <div className="banner warn">{t('sc_unverified')}</div>}
      {!p.hasWinners ? (
        <div className="banner info"><b>{t('sc_nowinners')}.</b> {p.reason} <b>{p.nextAction}</b></div>
      ) : (
        <div className="row between">
          <span className="muted">{t('sc_current_label')}: <b>{money(p.current.dailyBudget)}</b> · {t('sc_observed')}: <b>{money(p.current.observedCpa)}</b> · {t('sc_source')}: {p.current.source}</span>
          {saved ? <span className="pill active" role="status">{t('sc_saved')}</span> : !result.id && <button className="btn" onClick={onSave}>{t('sc_save')}</button>}
        </div>
      )}

      <div className="card">
        <h3>{t('sc_winners')}</h3>
        <div className="grid">
          <NameList title={t('sc_campaigns')} items={w.winningCampaigns} />
          <NameList title={t('sc_adsets')} items={w.winningAdSets} />
          <NameList title={t('sc_ads')} items={w.winningAds} />
          <NameList title={t('sc_profitable')} items={w.mostProfitableAds} />
          <NameList title={t('sc_watch')} items={w.watchList} />
          <NameList title={t('sc_under')} items={w.underperformers} />
        </div>
        {w.notAvailable.map((n) => <p key={n} className="muted small">{n}</p>)}
      </div>

      <div className="card">
        <h3>{t('sc_methods')}</h3>
        <div className="table-wrap"><table><tbody>
          {p.methods.map((m) => (
            <tr key={m.method}>
              <td className="nowrap"><b>{t(`sc_m_${m.method}`)}</b><div><span className={`pill ${m.recommended ? 'active' : ''}`}>{m.recommended ? t('sc_recommended') : t('sc_notnow')}</span></div></td>
              <td>{m.why}<div className="small muted"><b>{t('sc_advantages')}:</b> {m.advantages.join('; ')}</div><div className="small muted"><b>{t('sc_risks')}:</b> {m.risks.join('; ')}</div></td>
            </tr>
          ))}
        </tbody></table></div>
      </div>

      {p.hasWinners && (
        <>
          <div className="card">
            <h3>{t('sc_scenarios')}</h3>
            <div className="table-wrap"><table>
              <thead><tr><th>{t('sc_scenario')}</th><th>{t('sc_newdaily')}</th><th>{t('sc_increase')}</th><th>{t('sc_weekly')}</th><th>{t('sc_spend')}</th>
                <th>{t('sc_assumedcpa')}</th><th>{t('sc_purchases')}</th><th>{t('sc_revenue')}</th><th>{t('sc_profit')}</th><th>{t('sc_risk')}</th></tr></thead>
              <tbody>{p.scenarios.map((s) => (
                <tr key={s.key}>
                  <td><b>{t(`sc_${s.key}`)}</b></td><td>{money(s.recommendedDailyBudget)}</td><td>+{fmtNum(s.increasePct, 1)}%</td><td>{money(s.weeklyBudget)}</td>
                  <td>{money(s.expectedSpend)}</td><td>{money(s.assumedCpa)}</td><td>{fmtNum(s.expectedPurchases, 1)}</td><td>{money(s.expectedRevenue)}</td>
                  <td>{money(s.expectedProfit)}</td><td><span className={`pill ${riskPill(s.riskLevel)}`}>{s.riskLevel}</span></td>
                </tr>
              ))}</tbody>
            </table></div>
            {p.scenarios.flatMap((s) => s.warnings.map((x) => <p key={s.key + x} className="small warn-text"><b>{t(`sc_${s.key}`)}:</b> {x}</p>))}
            <p className="muted small">{p.scenarios[0].assumption} {p.disclaimer}</p>
          </div>

          <div className="card">
            <h3>{t('sc_structure')}</h3>
            <div className="grid">
              {p.structure.campaigns.map((c) => (
                <div key={c.name} className="subcard">
                  <b>{c.name}</b>
                  <table className="kv"><tbody>
                    <tr><th>{t('sc_budgetstrategy')}</th><td>{c.budgetStrategy}</td></tr>
                    <tr><th>{t('sc_dailybudget')}</th><td>{money(c.dailyBudget)}</td></tr>
                    <tr><th>{t('sc_variations')}</th><td>{c.newCreativeVariations}</td></tr>
                  </tbody></table>
                  <ul className="small">{c.adSets.map((a) => <li key={a.name}><b>{a.name}</b>: {a.audience}{a.ads.length > 0 && <> — {a.ads.join(', ')}</>}</li>)}</ul>
                  <div className="small"><b>{t('sc_exclusions')}:</b> {c.exclusions.join('; ')}</div>
                </div>
              ))}
            </div>
            <h4>{t('sc_howto')}</h4>
            <ol className="small">{p.structure.steps.map((s) => <li key={s}>{s}</li>)}</ol>
            <p className="muted small">{p.structure.note}</p>
          </div>

          <div className="card">
            <h3>{t('sc_monitoring')}</h3>
            <table className="kv"><tbody>
              <tr><th>{t('sc_frequency')}</th><td>{p.monitoring.frequency}</td></tr>
              <tr><th>{t('sc_review')}</th><td>{p.monitoring.reviewPeriod}</td></tr>
              <tr><th>{t('sc_increasecond')}</th><td>{p.monitoring.increaseConditions}</td></tr>
              <tr><th>{t('sc_reducecond')}</th><td>{p.monitoring.reduceConditions}</td></tr>
              <tr><th>{t('sc_fatigue')}</th><td>{p.monitoring.fatigueSignals.join(' · ')}</td></tr>
              <tr><th>{t('sc_stop')}</th><td>{p.monitoring.stopConditions.join(' · ')}</td></tr>
            </tbody></table>
            <p className="muted small">{p.monitoring.caution}</p>
          </div>
        </>
      )}
    </>
  );
}
