import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../app-context.jsx';
import { useProjectPicker, NoProjects } from '../components/ProjectPicker.jsx';

const FIELDS = [
  ['cpaAbovePct', 'al_s_cpa'], ['roasBelow', 'al_s_roas'], ['spendSpikePct', 'al_s_spike'], ['budgetUsedPct', 'al_s_budget'],
  ['deteriorationPct', 'al_s_det'], ['frequencyMax', 'al_s_freq'], ['windowDays', 'al_s_window'], ['staleDays', 'al_s_stale'], ['minPurchasesForTrend', 'al_s_minp'],
];
const sev = (s) => (s === 'high' ? 'bad' : s === 'medium' ? 'paused' : '');

export default function Alerts() {
  const { t } = useApp();
  const { project, el, projects } = useProjectPicker('al');
  const [data, setData] = useState(null);
  const [form, setForm] = useState({});
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!project) return;
    try { const d = await api.get(`/projects/${project.id}/alerts`); setData(d); setForm(Object.fromEntries(Object.entries(d.settings).map(([k, v]) => [k, v ?? '']))); setError(null); }
    catch (e) { setError(e.message); }
  }, [project?.id]);
  useEffect(() => { setData(null); setMsg(null); load(); }, [load]);

  const dismiss = async (key) => { await api.post(`/projects/${project.id}/alerts/dismiss`, { key }); load(); };
  const restore = async () => { await api.del(`/projects/${project.id}/alerts/dismissals`); load(); };
  const save = async () => {
    setMsg(null);
    const body = Object.fromEntries(FIELDS.map(([k]) => [k, form[k] === '' ? (k === 'roasBelow' ? null : undefined) : Number(form[k])]).filter(([, v]) => v !== undefined));
    try { await api.put(`/projects/${project.id}/alert-settings`, body); setMsg(t('al_saved')); load(); }
    catch (e) { setError(e.details?.[0]?.message || e.message); }
  };

  if (projects === null) return <p className="muted">{t('loading')}</p>;
  return (
    <>
      <h1>{t('al_title')}</h1>
      <p className="muted">{t('al_intro')}</p>
      {projects.length === 0 ? <NoProjects /> : (
        <>
          <div className="card"><div className="grid">{el}</div></div>
          {error && <div className="banner error" role="alert">{error}</div>}
          {data && (
            <>
              <div className="card">
                <div className="row between"><h3>{t('al_open')} ({data.alerts.length})</h3>
                  {data.dismissedCount > 0 && <button className="btn small" onClick={restore}>{t('al_restore')} ({data.dismissedCount})</button>}</div>
                {data.alerts.length === 0 && <p className="muted">{t('al_none')}</p>}
                {data.alerts.map((a) => (
                  <div key={a.key} className="issue">
                    <div className="row between"><span><span className={`pill ${sev(a.severity)}`}>{a.severity}</span> <b>{a.code}</b></span>
                      <button className="btn small" onClick={() => dismiss(a.key)}>{t('al_dismiss')}</button></div>
                    <p>{a.message}</p>
                                      </div>
                ))}
              </div>
              <div className="card">
                <h3>{t('al_settings')}</h3>
                <div className="grid">{FIELDS.map(([k, label]) => (
                  <div className="field" key={k}><label htmlFor={`as-${k}`}>{t(label)}</label>
                    <input id={`as-${k}`} type="number" step="any" min="0" value={form[k] ?? ''} placeholder={String(data.defaults[k] ?? '')} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></div>
                ))}</div>
                <div className="row end">{msg && <span className="pill active" role="status">{msg}</span>}<button className="btn primary" onClick={save}>{t('save')}</button></div>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
