import React, { useEffect, useId, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../app-context.jsx';
import { useProjectPicker, NoProjects } from '../components/ProjectPicker.jsx';

const QUESTIONS = ['q_optimize', 'q_scale', 'q_cpa', 'q_creative', 'q_budget', 'q_stop', 'q_profit', 'q_structure', 'q_distribute', 'q_test'];

export default function Assistant() {
  const { t, locale } = useApp();
  const { project, el, projects, error: loadErr } = useProjectPicker('as');
  const [q, setQ] = useState('');
  const [useAi, setUseAi] = useState(false);
  const [status, setStatus] = useState({ aiConfigured: false });
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const qid = useId();
  useEffect(() => { api.get('/assistant/status').then(setStatus).catch(() => {}); }, []);

  const ask = async (text) => {
    const question = (text ?? q).trim();
    if (question.length < 2 || !project) return;
    setBusy(true); setError(null);
    try { setRes(await api.post(`/projects/${project.id}/assistant`, { question, lang: locale, use_ai: useAi && status.aiConfigured })); }
    catch (e) { setRes(null); setError(e.message); }
    setBusy(false);
  };

  if (projects === null) return <p className="muted">{t('loading')}</p>;
  const a = res?.answer;
  return (
    <>
      <h1>{t('as_title')}</h1>
      <p className="muted">{t('as_intro')}</p>
      {loadErr && <div className="banner error">{loadErr}</div>}
      {projects.length === 0 ? <NoProjects /> : (
        <>
          <div className="card">
            <div className="grid">{el}</div>
            <div className="field"><label htmlFor={qid}>{t('as_question')}</label>
              <input id={qid} value={q} maxLength={1000} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ask()} /></div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              {QUESTIONS.map((k) => <button key={k} className="btn small" onClick={() => { setQ(t(k)); ask(t(k)); }}>{t(k)}</button>)}
            </div>
            <div className="row between" style={{ marginTop: 10 }}>
              <label className="check"><input type="checkbox" checked={useAi} disabled={!status.aiConfigured} onChange={(e) => setUseAi(e.target.checked)} />
                {status.aiConfigured ? t('as_useai') : t('as_noai')}</label>
              <button className="btn primary" disabled={busy} onClick={() => ask()}>{t('as_ask')}</button>
            </div>
          </div>
          {error && <div className="banner error" role="alert">{error}</div>}
          {a && (
            <div className="card" aria-live="polite">
              <h3>{a.title}</h3>
              <ul>{a.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
              {a.evidence.length > 0 && <table className="kv"><tbody>{a.evidence.map((e) => <tr key={e.label}><th>{e.label}</th><td>{String(e.value)}</td></tr>)}</tbody></table>}
              <p className="small muted">{t('as_confidence')}: <b>{a.confidence}</b></p>
              {a.nextAction && <p><b>{t('as_next')}:</b> {a.nextAction}</p>}
              <p className="small muted">{t('as_grounded')}</p>
              {res.ai && (res.ai.text
                ? <div className="subcard"><b>{t('as_ai')}</b><p style={{ whiteSpace: 'pre-wrap' }}>{res.ai.text}</p></div>
                : <div className="banner warn">{res.ai.error}</div>)}
            </div>
          )}
        </>
      )}
    </>
  );
}
