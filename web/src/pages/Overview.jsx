import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, fmtMoney, fmtNum } from '../app-context.jsx';
import { LineChart } from '../components/LineChart.jsx';

export default function Overview() {
  const { t, locale } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => { api.get('/dashboard').then(setData).catch((e) => setError(e.message)); }, []);
  if (error) return <div className="banner error">{error}</div>;
  if (!data) return <p className="muted">{t('loading')}</p>;

  const { counts } = data;
  return (
    <>
      <h1>{t('overviewTitle')}</h1>
      {data.demo && <div className="banner warn" role="status"><b>{t('demo_badge')}</b> — {t('demo_present')} <a href="#/settings">{t('nav_settings')}</a></div>}
      {data.alerts?.total > 0 && (
        <div className={`banner ${data.alerts.high > 0 ? 'error' : 'warn'}`} role="status">
          <a href="#/alerts"><b>{t('al_title')}: {data.alerts.total}</b></a>{data.alerts.high > 0 && ` (${data.alerts.high} high)`}
          <ul>{data.alerts.items.slice(0, 3).map((a, i) => <li key={i}>{a.project_name}: {a.message}</li>)}</ul>
        </div>
      )}
      <div className="metrics">
        {[['clients', counts.clients], ['projects', counts.projects], ['activeProjects', counts.activeProjects], ['products', counts.products]].map(([k, v]) => (
          <div key={k} className="metric"><div className="metric-label">{t(k)}</div><div className="metric-value">{v}</div></div>
        ))}
      </div>

      {counts.clients === 0 && (
        <div className="card">
          <h3>{t('getStarted')}</h3>
          <p>{t('noClientsYet')}</p>
          <ol><li>{t('step1')}</li><li>{t('step2')}</li><li>{t('step3')}</li></ol>
          <a className="btn primary" href="#/clients">{t('newClient')}</a>
        </div>
      )}

      {Object.keys(data.monthlyBudgetByCurrency).length > 0 && (
        <div className="card">
          <h3>{t('monthlyBudgets')}</h3>
          <div className="metrics">
            {Object.entries(data.monthlyBudgetByCurrency).map(([cur, amt]) => (
              <div key={cur} className="metric"><div className="metric-label">{cur}</div><div className="metric-value">{fmtMoney(amt, cur, locale)}</div></div>
            ))}
          </div>
        </div>
      )}

      {data.products.length > 0 && (
        <div className="card">
          <h3>{t('productThresholds')}</h3>
          <div className="table-wrap">
            <table>
              <thead><tr>
                <th>{t('products')}</th><th>{t('client')}</th><th>{t('f_price')}</th>
                <th>{t('breakEvenCPA')}</th><th>{t('targetCPA')}</th><th>{t('breakEvenROAS')}</th>
              </tr></thead>
              <tbody>
                {data.products.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}<div className="muted small">{p.project_name}</div></td>
                    <td>{p.client_name}</td>
                    <td>{fmtMoney(p.price, p.currency, locale)}</td>
                    {p.thresholds ? (
                      <>
                        <td>{fmtMoney(p.thresholds.breakEvenCPA, p.currency, locale)}</td>
                        <td>{fmtMoney(p.thresholds.targetCPA, p.currency, locale)}</td>
                        <td>{p.thresholds.breakEvenROAS ?? '—'}</td>
                      </>
                    ) : <td colSpan={3} className="error-text">{p.error}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.products.some((p) => p.warnings.length) && (
            <div className="banner warn"><ul>
              {data.products.flatMap((p) => p.warnings.map((w) => <li key={p.id + w}><b>{p.name}:</b> {w}</li>))}
            </ul></div>
          )}
        </div>
      )}

      {data.performanceData.available
        ? data.performanceData.currencies.map((c) => <PerfBlock key={c.currency} c={c} />)
        : <div className="banner info">{data.performanceData.message || t('noPerfData')}</div>}
    </>
  );
}

function PerfBlock({ c }) {
  const { t, locale } = useApp();
  const money = (n) => fmtMoney(n, c.currency, locale);
  const T = c.totals;
  const tiles = [
    ['db_totalspend', money(T.spend)], ['db_revenue', money(T.revenue)], ['db_purchases', fmtNum(T.purchases, 0)],
    ['db_avgcpa', money(T.cpa)], ['db_avgroas', fmtNum(T.roas)], ['db_active', c.activeCampaigns],
  ];
  if (c.budgetConsumption) tiles.push(['db_budget', `${c.budgetConsumption.pct}%`]);
  return (
    <div className="card">
      <h3>{t('db_perf')} · {c.currency}</h3>
      <div className="metrics">
        {tiles.map(([k, v]) => <div className="metric" key={k}><div className="metric-label">{t(k)}</div><div className="metric-value">{v}</div></div>)}
      </div>
      <table className="kv"><tbody>
        {c.bestCampaign && <tr><th>{t('db_best')}</th><td>{c.bestCampaign.name} · {fmtNum(c.bestCampaign.roas)}</td></tr>}
        {c.worstCampaign && <tr><th>{t('db_worst')}</th><td>{c.worstCampaign.name} · {fmtNum(c.worstCampaign.roas)}</td></tr>}
        {c.bestAd && <tr><th>{t('db_bestad')}</th><td>{c.bestAd.name} · {fmtNum(c.bestAd.roas)}</td></tr>}
      </tbody></table>
      <div className="charts">
        <LineChart title={t('db_spendtrend')} points={c.series.map((s) => ({ x: s.date, y: s.spend }))} format={money} />
        <LineChart title={t('db_purchasetrend')} points={c.series.map((s) => ({ x: s.date, y: s.purchases }))} format={(v) => fmtNum(v, 0)} />
        <LineChart title={t('db_cpatrend')} points={c.series.map((s) => ({ x: s.date, y: s.cpa }))} format={money} />
        <LineChart title={t('db_roastrend')} points={c.series.map((s) => ({ x: s.date, y: s.roas }))} format={(v) => fmtNum(v)} />
      </div>
      <a className="btn" href="#/performance">{t('db_openperf')}</a>
    </div>
  );
}
