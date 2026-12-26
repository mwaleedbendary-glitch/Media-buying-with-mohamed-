import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, fmtMoney, fmtNum } from '../app-context.jsx';
import { useProjectPicker, NoProjects } from '../components/ProjectPicker.jsx';

const TEXT = [['hook', 'cr_hook'], ['angle', 'cr_angle'], ['first_three_seconds', 'cr_first3'], ['main_message', 'cr_message'], ['visual_style', 'cr_style'], ['offer', 'cr_offer'], ['cta', 'cr_cta'], ['linked_ad_name', 'cr_link'], ['external_url', 'cr_url']];
const EMPTY = { name: '', type: 'static_image', funnel_stage: '', notes: '' };

export default function Creatives() {
  const { t, locale } = useApp();
  const { project, el, projects } = useProjectPicker('cr');
  const [data, setData] = useState(null);
  const [ideas, setIdeas] = useState(null);
  const [f, setF] = useState(EMPTY);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!project) return;
    try { setData(await api.get(`/projects/${project.id}/creatives`)); setError(null); } catch (e) { setError(e.message); }
  }, [project?.id]);
  useEffect(() => { setData(null); setIdeas(null); load(); }, [load]);

  const cur = project?.client_currency || 'USD';
  const money = (n) => fmtMoney(n, cur, locale);
  const add = async () => {
    setError(null);
    const body = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));
    try { await api.post(`/projects/${project.id}/creatives`, body); setF(EMPTY); load(); } catch (e) { setError(e.details?.[0]?.message || e.message); }
  };
  const upload = async (c, file) => {
    if (!file) return;
    const res = await fetch(`/api/creatives/${c.id}/file`, { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': file.type }, body: file });
    if (!res.ok) setError((await res.json().catch(() => ({}))).error || res.statusText); else load();
  };
  const del = async (c) => { if (window.confirm(t('confirmDelete'))) { await api.del(`/creatives/${c.id}`); load(); } };
  const genIdeas = async () => { try { setIdeas(await api.post(`/projects/${project.id}/creative-ideas`, { lang: locale })); } catch (e) { setError(e.message); } };

  if (projects === null) return <p className="muted">{t('loading')}</p>;
  const a = data?.analysis;
  return (
    <>
      <h1>{t('cr_title')}</h1><p className="muted">{t('cr_intro')}</p>
      {projects.length === 0 ? <NoProjects /> : (
        <>
          <div className="card"><div className="grid">{el}</div></div>
          {error && <div className="banner error" role="alert">{error}</div>}
          <div className="card"><h3>{t('cr_add')}</h3>
            <div className="grid">
              <div className="field"><label htmlFor="cr-name">{t('cr_name')}</label><input id="cr-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
              <div className="field"><label htmlFor="cr-type">{t('cr_type')}</label>
                <select id="cr-type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{(data?.types ?? []).map((k) => <option key={k} value={k}>{t(`cr_t_${k}`)}</option>)}</select></div>
              <div className="field"><label htmlFor="cr-stage">{t('cr_stage')}</label>
                <select id="cr-stage" value={f.funnel_stage} onChange={(e) => setF({ ...f, funnel_stage: e.target.value })}><option value="">—</option><option value="tof">TOF</option><option value="mof">MOF</option><option value="bof">BOF</option></select></div>
              {TEXT.map(([k, lab]) => <div className="field" key={k}><label htmlFor={`cr-${k}`}>{t(lab)}</label><input id={`cr-${k}`} value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>)}
            </div>
            <div className="row end"><button className="btn primary" disabled={!f.name.trim()} onClick={add}>{t('add')}</button></div>
          </div>

          {a && a.insights.length > 0 && <div className="card"><h3>{t('cr_patterns')}</h3><ul>{a.insights.map((i, k) => <li key={k}>{i.text}</li>)}</ul></div>}
          {a && a.insights.length === 0 && a.note && <div className="banner info">{a.note}</div>}
          {a?.totals.unmatchedLinks.length > 0 && <div className="banner warn">{t('cr_unmatched')}: {a.totals.unmatchedLinks.join(', ')}</div>}

          {data && data.creatives.length === 0 && <p className="muted">{t('cr_none')}</p>}
          {data?.creatives.map((c) => (
            <div className="card" key={c.id}>
              <div className="row between"><h3>{c.name} <span className="pill paused">{t(`cr_t_${c.type}`)}</span> {a?.winners.includes(c.id) && <span className="pill active">{t('cr_winner')}</span>}</h3>
                <button className="btn small danger" onClick={() => del(c)}>{t('delete')}</button></div>
              {c.file_url && (c.media_kind === 'video' ? <video src={c.file_url} controls style={{ maxWidth: 240 }} /> : <img src={c.file_url} alt={c.name} style={{ maxWidth: 240 }} />)}
              <p className="small muted">{[c.hook && `${t('cr_hook')}: ${c.hook}`, c.angle && `${t('cr_angle')}: ${c.angle}`, c.offer && `${t('cr_offer')}: ${c.offer}`].filter(Boolean).join(' · ')}</p>
              {c.perf ? <p><b>{t('cr_perf')}:</b> {money(c.perf.spend)} · {c.perf.purchases} · CPA {money(c.perf.cpa)} {c.perf.decision && <span className="pill paused">{c.perf.decision}</span>}</p> : <p className="small muted">{t('cr_noperf')}</p>}
              <div className="field"><label htmlFor={`cr-file-${c.id}`}>{t('cr_file')}</label>
                <input id={`cr-file-${c.id}`} type="file" accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime" onChange={(e) => upload(c, e.target.files[0])} /></div>
            </div>
          ))}

          <div className="card">
            <div className="row between"><h3>{t('cr_ideas_h')}</h3><button className="btn" onClick={genIdeas}>{t('cr_ideas')}</button></div>
            {ideas && (
              <>
                <ul>{ideas.ideas.map((i, k) => <li key={k}><b>{t(`cr_t_${i.type}`)}</b> — {i.hook} <span className="muted">({i.angle}) · {i.first3} · {i.why}</span></li>)}</ul>
                <p className="small muted">{ideas.note}</p>
                {ideas.offers.offers.length > 0 && (
                  <div className="subcard"><h4>{t('cr_offers')}</h4>
                    <table><tbody>{ideas.offers.offers.map((o) => <tr key={o.kind}><td>{o.label}</td><td>{o.contributionAfter !== undefined ? money(o.contributionAfter) : '—'}</td>
                      <td>{o.safe === true ? <span className="pill active">{t('cr_safe')}</span> : o.safe === false ? <span className="pill bad">{t('cr_unsafe')}</span> : '—'}</td><td className="small muted">{o.note}</td></tr>)}</tbody></table>
                    <p className="small muted">{ideas.offers.note}</p></div>)}
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
