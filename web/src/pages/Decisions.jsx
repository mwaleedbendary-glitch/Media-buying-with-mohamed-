import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, fmtNum } from '../app-context.jsx';
import { useProjectPicker, NoProjects } from '../components/ProjectPicker.jsx';

const KINDS = ['testing_plan', 'creative_tested', 'budget_change', 'scaling_decision', 'optimization', 'campaign_result', 'other'];
const METRICS = ['cpa', 'roas', 'spend', 'purchases', 'profit'];

export default function Decisions() {
  const { t } = useApp();
  const { project, el, projects } = useProjectPicker('dc');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [f, setF] = useState({ kind: 'optimization', title: '', recommendation: '', metric: 'cpa', predicted: '' });
  const [actuals, setActuals] = useState({});

  const load = useCallback(async () => {
    if (!project) return;
    try { setData(await api.get(`/projects/${project.id}/decisions`)); setError(null); } catch (e) { setError(e.message); }
  }, [project?.id]);
  useEffect(() => { setData(null); load(); }, [load]);

  const add = async () => {
    setError(null);
    const body = { kind: f.kind, title: f.title, recommendation: f.recommendation || null };
    if (f.predicted !== '') body.predicted = { metric: f.metric, value: Number(f.predicted) };
    try { await api.post(`/projects/${project.id}/decisions`, body); setF({ ...f, title: '', recommendation: '', predicted: '' }); load(); }
    catch (e) { setError(e.details?.[0]?.message || e.message); }
  };
  const fill = async (d) => { try { await api.post(`/decisions/${d.id}/fill-actual`, {}); load(); } catch (e) { setError(e.message); } };
  const manual = async (d) => {
    const v = actuals[d.id]; if (v === undefined || v === '') return;
    const metric = d.predicted?.metric ?? 'cpa';
    try { await api.patch(`/decisions/${d.id}`, { actual: { metric, value: Number(v) } }); load(); } catch (e) { setError(e.message); }
  };
  const del = async (d) => { await api.del(`/decisions/${d.id}`); load(); };

  if (projects === null) return <p className="muted">{t('loading')}</p>;
  return (
    <>
      <h1>{t('dc_title')}</h1>
      <p className="muted">{t('dc_intro')}</p>
      {projects.length === 0 ? <NoProjects /> : (
        <>
          <div className="card"><div className="grid">{el}</div></div>
          {error && <div className="banner error" role="alert">{error}</div>}
          <div className="card">
            <h3>{t('dc_add')}</h3>
            <div className="grid">
              <div className="field"><label htmlFor="dc-kind">{t('dc_kind')}</label>
                <select id="dc-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{KINDS.map((k) => <option key={k} value={k}>{t(`dc_k_${k}`)}</option>)}</select></div>
              <div className="field"><label htmlFor="dc-t">{t('dc_what')}</label><input id="dc-t" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
              <div className="field"><label htmlFor="dc-r">{t('dc_reco')}</label><input id="dc-r" value={f.recommendation} onChange={(e) => setF({ ...f, recommendation: e.target.value })} /></div>
              <div className="field"><label htmlFor="dc-m">{t('dc_metric')}</label>
                <select id="dc-m" value={f.metric} onChange={(e) => setF({ ...f, metric: e.target.value })}>{METRICS.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></div>
              <div className="field"><label htmlFor="dc-p">{t('dc_pred')}</label><input id="dc-p" type="number" step="any" value={f.predicted} onChange={(e) => setF({ ...f, predicted: e.target.value })} /></div>
            </div>
            <div className="row end"><button className="btn primary" disabled={!f.title.trim()} onClick={add}>{t('add')}</button></div>
          </div>

          {data && (
            <>
              <div className="card">
                <h3>{t('dc_accuracy')}</h3>
                {data.accuracy.rows.length === 0 ? <p className="muted">{t('dc_noacc')}</p> : (
                  <div className="table-wrap"><table>
                    <thead><tr><th>{t('dc_kind')}</th><th>{t('dc_metric')}</th><th>n</th><th>{t('dc_mae')}</th><th>{t('dc_bias')}</th><th>{t('dc_hit')}</th><th /></tr></thead>
                    <tbody>{data.accuracy.rows.map((r) => (
                      <tr key={r.kind + r.metric}><td>{t(`dc_k_${r.kind}`)}</td><td>{r.metric.toUpperCase()}</td><td>{r.samples}</td><td>{fmtNum(r.meanAbsErrorPct, 1)}%</td><td>{fmtNum(r.biasPct, 1)}%</td><td>{r.hitRatePct}%</td>
                        <td className="small">{r.reading}</td></tr>
                    ))}</tbody></table></div>
                )}
                <p className="small muted">{data.accuracy.note}</p>
              </div>
              <div className="card">
                <h3>{t('dc_log')} ({data.decisions.length})</h3>
                {data.decisions.length === 0 && <p className="muted">{t('dc_empty')}</p>}
                {data.decisions.map((d) => (
                  <div className="issue" key={d.id}>
                    <div className="row between"><span><span className="pill">{t(`dc_k_${d.kind}`)}</span> <b>{d.title}</b> <span className="small muted">{d.created_at} · {d.source}</span></span>
                      <button className="btn small" onClick={() => del(d)}>{t('delete')}</button></div>
                    {d.recommendation && <p className="small">{d.recommendation}</p>}
                    <p className="small">{t('dc_pred')}: <b>{d.predicted ? `${d.predicted.metric.toUpperCase()} ${fmtNum(d.predicted.value)}` : '—'}</b> · {t('dc_actual')}: <b>{d.actual ? fmtNum(d.actual.value) : '—'}</b>
                      {d.error && <> · {t('dc_err')}: <b>{d.error.errorPct > 0 ? '+' : ''}{d.error.errorPct}%</b> <span className={`pill ${d.error.hit ? 'active' : 'paused'}`}>{d.error.hit ? t('dc_hitlabel') : t('dc_miss')}</span></>}</p>
                    {!d.actual && (
                      <div className="row" style={{ gap: 6 }}>
                        <button className="btn small" onClick={() => fill(d)}>{t('dc_fill')}</button>
                        <input aria-label={`${t('dc_actual')} #${d.id}`} type="number" step="any" style={{ width: 110 }} value={actuals[d.id] ?? ''} onChange={(e) => setActuals({ ...actuals, [d.id]: e.target.value })} />
                        <button className="btn small" onClick={() => manual(d)}>{t('dc_record')}</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
