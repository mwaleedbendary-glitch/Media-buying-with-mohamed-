import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, fmtMoney, fmtNum } from '../app-context.jsx';
import { useProjectPicker, NoProjects } from '../components/ProjectPicker.jsx';

const COLS = ['spend', 'purchases', 'cpa', 'roas', 'ctr', 'estimatedNetProfit'];

export default function Reports() {
  const { t, locale } = useApp();
  const { project, el, projects } = useProjectPicker('rp');
  const [kind, setKind] = useState('weekly');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [lang, setLang] = useState(locale);
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => setLang(locale), [locale]);

  const qs = () => { const p = new URLSearchParams({ kind, lang }); if (kind === 'custom') { p.set('from', from); p.set('to', to); } return p.toString(); };
  const gen = async () => {
    setError(null);
    try { setReport((await api.get(`/projects/${project.id}/report?${qs()}`)).report); } catch (e) { setReport(null); setError(e.message); }
  };
  useEffect(() => { setReport(null); }, [project?.id]);

  if (projects === null) return <p className="muted">{t('loading')}</p>;
  const money = (n) => fmtMoney(n, report?.meta.currency, locale);
  const pct = (v) => (v === null || v === undefined ? '—' : `${fmtNum(v * 100, 2)}%`);
  const cell = (c, r) => (c === 'ctr' ? pct(r[c]) : c === 'spend' || c === 'estimatedNetProfit' ? (r[c] == null ? '—' : money(r[c])) : fmtNum(r[c]));
  return (
    <>
      <h1 className="no-print">{t('rp_title')}</h1>
      <p className="muted no-print">{t('rp_intro')}</p>
      {projects.length === 0 ? <NoProjects /> : (
        <>
          <div className="card no-print">
            <div className="grid">
              {el}
              <div className="field"><label htmlFor="rp-kind">{t('rp_kind')}</label>
                <select id="rp-kind" value={kind} onChange={(e) => setKind(e.target.value)}>{['daily', 'weekly', 'monthly', 'custom'].map((k) => <option key={k} value={k}>{t(`rp_k_${k}`)}</option>)}</select></div>
              {kind === 'custom' && <>
                <div className="field"><label htmlFor="rp-from">{t('rp_from')}</label><input id="rp-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
                <div className="field"><label htmlFor="rp-to">{t('rp_to')}</label><input id="rp-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div></>}
              <div className="field"><label htmlFor="rp-lang">{t('rp_lang')}</label>
                <select id="rp-lang" value={lang} onChange={(e) => setLang(e.target.value)}><option value="en">English</option><option value="ar">العربية</option></select></div>
            </div>
            <div className="row end" style={{ gap: 6 }}>
              <button className="btn primary" onClick={gen}>{t('rp_generate')}</button>
              {report && <>
                <button className="btn" onClick={() => window.print()}>{t('rp_print')}</button>
                <a className="btn" href={`/api/projects/${project.id}/report.csv?${qs()}`}>CSV</a>
                <a className="btn" href={`/api/projects/${project.id}/report.xlsx?${qs()}`}>Excel</a></>}
            </div>
            {error && <div className="banner error" role="alert">{error}</div>}
          </div>

          {report && (
            <article className="report" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
              <h2>{report.meta.client} / {report.meta.project}</h2>
              <p className="muted">{report.meta.period.from} → {report.meta.period.to} ({report.meta.period.kind}) · {report.meta.currency}</p>
              {!report.meta.trackingVerified && <div className="banner warn">{t('sc_unverified')}</div>}
              <h3>{t('rp_summary')}</h3>
              <ul>{report.executiveSummary.map((l) => <li key={l}>{l}</li>)}</ul>
              {report.hasData && <>
                <h3>{t('rp_campaigns')}</h3>
                <div className="table-wrap"><table>
                  <thead><tr><th>{t('name')}</th>{COLS.map((c) => <th key={c}>{c}</th>)}<th>{t('rp_decision')}</th></tr></thead>
                  <tbody>{report.campaignPerformance.map((r) => <tr key={r.name}><td>{r.name}</td>{COLS.map((c) => <td key={c}>{cell(c, r)}</td>)}<td>{r.decision?.decision ?? '—'}</td></tr>)}</tbody>
                </table></div>
                <h3>{t('rp_funnel')}</h3>
                <table className="kv"><tbody>{Object.entries(report.funnelAnalysis).map(([k, v]) => <tr key={k}><th>{k}</th><td>{fmtNum(v, 4)}</td></tr>)}</tbody></table>
                <p className="small muted">{report.profitability.basis}</p>
                <h3>{t('rp_problems')} ({report.problems.length})</h3>
                {report.problems.map((p, i) => <div className="issue" key={i}><b>{p.scope} · {p.code}</b> <span className="pill">{p.severity}</span><p>{p.observed}</p>
                  {p.possibleCauses.length > 0 && <p className="small muted">{p.possibleCauses.join('; ')}</p>}{p.suggestedAction && <p className="small">{p.suggestedAction}</p>}</div>)}
                <h3>{t('rp_reco')}</h3>
                <ul>{report.recommendations.map((r) => <li key={r.campaign}><b>{r.campaign}: {r.decision}</b> — {r.reason} <i>({r.confidence})</i></li>)}</ul>
              </>}
              <h3>{t('rp_next')}</h3>
              <ol>{report.nextActionPlan.map((l) => <li key={l}>{l}</li>)}</ol>
              {report.notes.map((n) => <p key={n} className="small muted">{n}</p>)}
            </article>
          )}
        </>
      )}
    </>
  );
}
