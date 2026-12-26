import React, { useCallback, useEffect, useId, useState } from 'react';
import { api } from '../api.js';
import { useApp, fmtMoney, fmtNum } from '../app-context.jsx';
import { LineChart } from '../components/LineChart.jsx';
import MetaSync from '../components/MetaSync.jsx';

const LEVELS = ['account', 'campaign', 'adset', 'ad'];
const pct = (v) => (v === null || v === undefined ? '—' : `${fmtNum(v * 100, 2)}%`);
const tone = (d) => (d === 'SCALE' || d === 'POTENTIAL_WINNER' ? 'active' : d === 'STOP' ? 'bad' : 'paused');

function toBase64(buf) {
  const bytes = new Uint8Array(buf); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export default function Performance() {
  const { t, locale } = useApp();
  const [projects, setProjects] = useState(null);
  const [projectId, setProjectId] = useState('');
  const [products, setProducts] = useState([]);
  const [productId, setProductId] = useState('');
  const [level, setLevel] = useState('campaign');
  const [range, setRange] = useState({ from: '', to: '' });
  const [applied, setApplied] = useState({ from: '', to: '' });
  const [data, setData] = useState(null);
  const [imports, setImports] = useState([]);
  const [importMsg, setImportMsg] = useState(null);
  const [selected, setSelected] = useState(null); // row name or null (= totals)
  const [error, setError] = useState(null);
  const fileId = useId();

  useEffect(() => {
    api.get('/projects').then((d) => { setProjects(d.projects); if (d.projects[0]) setProjectId(String(d.projects[0].id)); })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!projectId) return;
    setProductId(''); setSelected(null); setImportMsg(null);
    api.get(`/projects/${projectId}/products`).then((d) => { setProducts(d.products); if (d.products[0]) setProductId(String(d.products[0].id)); }).catch(() => {});
  }, [projectId]);

  const load = useCallback(async () => {
    if (!projectId) return;
    const q = new URLSearchParams({ level });
    if (productId) q.set('product_id', productId);
    if (applied.from) q.set('from', applied.from);
    if (applied.to) q.set('to', applied.to);
    try {
      const [perf, imps] = await Promise.all([api.get(`/projects/${projectId}/performance?${q}`), api.get(`/projects/${projectId}/imports`)]);
      setData(perf); setImports(imps.imports); setError(null);
    } catch (e) { setError(e.message); }
  }, [projectId, productId, level, applied]);
  useEffect(() => { load(); }, [load]);

  const upload = (file) => {
    if (!file) return;
    const isXlsx = /\.xlsx$/i.test(file.name);
    const reader = new FileReader();
    const fail = (e) => setImportMsg({ ok: false, message: e.message, errors: (e.details || []).map((d) => ({ line: d.field, message: d.message })) });
    reader.onload = async () => {
      try {
        const r = isXlsx
          ? await api.post(`/projects/${projectId}/imports-xlsx`, { filename: file.name, data: toBase64(reader.result) })
          : await api.post(`/projects/${projectId}/imports`, { filename: file.name, csv: String(reader.result) });
        setImportMsg({ ok: true, ...r.import }); await load();
      } catch (e) { fail(e); }
    };
    if (isXlsx) reader.readAsArrayBuffer(file); else reader.readAsText(file);
  };
  const removeImport = async (id) => { await api.del(`/projects/${projectId}/imports/${id}`); await load(); };

  if (projects === null) return error ? <div className="banner error">{error}</div> : <p className="muted">{t('loading')}</p>;
  if (projects.length === 0) return <><h1>{t('pf_title')}</h1><div className="banner info">{t('pf_noprojects')} <a href="#/projects">{t('nav_projects')}</a></div></>;

  const cur = projects.find((p) => String(p.id) === projectId)?.client_currency || 'USD';
  const money = (n) => fmtMoney(n, cur, locale);
  const focus = data && (selected ? data.rows.find((r) => r.name === selected) : data.totals);

  return (
    <>
      <h1>{t('pf_title')}</h1>
      <p className="muted">{t('pf_intro')}</p>
      {error && <div className="banner error" role="alert">{error}</div>}

      <div className="card">
        <div className="grid">
          <div className="field"><label htmlFor="pf-project">{t('pf_project')}</label>
            <select id="pf-project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.client_name}</option>)}
            </select></div>
          <div className="field"><label htmlFor="pf-product">{t('pf_product')}</label>
            <select id="pf-product" value={productId} onChange={(e) => setProductId(e.target.value)}>
              {products.length === 0 && <option value="">—</option>}
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></div>
          <div className="field"><label htmlFor={fileId}>{t('pf_upload')}</label>
            <input id={fileId} type="file" accept=".csv,.xlsx,text/csv" aria-label={t('pf_choose')} onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} /></div>
        </div>
        {importMsg && (
          <div className={`banner ${importMsg.ok ? 'ok' : 'error'}`} role="status">
            {importMsg.ok ? `${t('pf_importok')}: ${importMsg.rows_ok} ${t('pf_rowsok')}, ${importMsg.rows_failed} ${t('pf_rowsfail')}` : importMsg.message}
            {importMsg.errors?.length > 0 && <ul>{importMsg.errors.map((e, i) => <li key={i}>{t('pf_line')} {e.line}: {e.message}</li>)}</ul>}
          </div>
        )}
      </div>

      {projectId && <MetaSync projectId={projectId} onSynced={load} />}

      {data && !data.hasData && <div className="banner info">{t('pf_nodata')}</div>}
      {data?.hasData && (
        <>
          {!data.trackingVerified && <div className="banner warn">{t('pf_trackwarn')}</div>}
          {data.unavailableReason && <div className="banner warn"><b>{t('pf_unavailable')}:</b> {data.unavailableReason}</div>}

          <div className="card">
            <div className="row between">
              <div className="tabs" role="group" aria-label={t('pf_level')}>
                {LEVELS.map((l) => <button key={l} className="btn small" aria-pressed={level === l} onClick={() => { setLevel(l); setSelected(null); }}>{t(`pf_${l}`)}</button>)}
              </div>
              <div className="row">
                <div className="field"><label htmlFor="pf-from">{t('pf_from')}</label><input id="pf-from" type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></div>
                <div className="field"><label htmlFor="pf-to">{t('pf_to')}</label><input id="pf-to" type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></div>
                <button className="btn" onClick={() => { setApplied(range); setSelected(null); }}>{t('pf_apply')}</button>
              </div>
            </div>
            <div className="metrics">
              {[['pf_spend', money(data.totals.spend)], ['pf_purchases', fmtNum(data.totals.purchases, 0)], ['pf_cpa', money(data.totals.cpa)],
                ['pf_roas', fmtNum(data.totals.roas)], ['pf_estprofit', data.totals.estimatedNetProfit === undefined ? '—' : money(data.totals.estimatedNetProfit)]].map(([k, v]) => (
                <div className="metric" key={k}><div className="metric-label">{t(k)}</div><div className="metric-value">{v}</div></div>
              ))}
            </div>
            <h4>{t('pf_trend')}</h4>
            <div className="charts">
              <LineChart title={t('pf_spend')} points={data.series.map((s) => ({ x: s.date, y: s.spend }))} format={money} />
              <LineChart title={t('pf_purchases')} points={data.series.map((s) => ({ x: s.date, y: s.purchases }))} format={(v) => fmtNum(v, 0)} />
              <LineChart title={t('pf_cpa')} points={data.series.map((s) => ({ x: s.date, y: s.cpa }))} format={money} />
              <LineChart title={t('pf_roas')} points={data.series.map((s) => ({ x: s.date, y: s.roas }))} format={(v) => fmtNum(v)} />
            </div>
          </div>

          <div className="card table-wrap">
            <table>
              <thead><tr><th>{t(`pf_${level}`)}</th><th>{t('pf_spend')}</th><th>{t('pf_purchases')}</th><th>{t('pf_cpa')}</th><th>{t('pf_roas')}</th>
                <th>{t('pf_ctr')}</th><th>{t('pf_estprofit')}</th><th>{t('pf_decision')}</th></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.name} className={`clickable ${selected === r.name ? 'selected' : ''}`} onClick={() => setSelected(r.name)}>
                    <td>{r.name}</td><td>{money(r.spend)}</td><td>{fmtNum(r.purchases, 0)}</td><td>{money(r.cpa)}</td><td>{fmtNum(r.roas)}</td>
                    <td>{pct(r.ctr)}</td><td>{r.estimatedNetProfit === undefined ? '—' : money(r.estimatedNetProfit)}</td>
                    <td>{r.decision ? <span className={`pill ${tone(r.decision.decision)}`}>{r.decision.decision}</span> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {focus && <Detail focus={focus} title={selected || t('pf_overall')} money={money} onClear={selected ? () => setSelected(null) : null} />}
        </>
      )}

      {imports.length > 0 && (
        <div className="card">
          <h3>{t('pf_history')}</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>#</th><th>{t('pf_file')}</th><th>{t('pf_rowsok')}</th><th>{t('pf_rowsfail')}</th><th>{t('pf_live')}</th><th /></tr></thead>
            <tbody>{imports.map((i) => (
              <tr key={i.id}><td>{i.id}</td><td>{i.filename || '—'}<div className="muted small">{i.created_at}</div></td><td>{i.rows_ok}</td><td>{i.rows_failed}</td><td>{i.rows_live}</td>
                <td><button className="btn small danger" onClick={() => removeImport(i.id)}>{t('pf_delete')}</button></td></tr>
            ))}</tbody>
          </table></div>
        </div>
      )}
    </>
  );
}

function Detail({ focus, title, money, onClear }) {
  const { t } = useApp();
  const d = focus.decision; const diag = focus.diagnostics;
  return (
    <div className="card">
      <div className="row between"><h3>{t('pf_selected')}: {title}</h3>{onClear && <button className="btn small" onClick={onClear}>{t('pf_overall')}</button>}</div>
      <table className="kv"><tbody>
        {[['pf_impr', fmtNum(focus.impressions, 0)], ['pf_reach', fmtNum(focus.reach, 0)], ['pf_freq', fmtNum(focus.frequencyApprox)], ['pf_cpm', money(focus.cpm)],
          ['pf_clicks', fmtNum(focus.clicks, 0)], ['pf_cpc', money(focus.cpc)], ['pf_lpv', fmtNum(focus.lpv, 0)], ['pf_atc', fmtNum(focus.atc, 0)], ['pf_ic', fmtNum(focus.ic, 0)],
          ['pf_revenue', money(focus.revenue)], ['pf_conv', pct(focus.conversionRate)], ['pf_days', focus.days]].map(([k, v]) => <tr key={k}><th>{t(k)}</th><td>{v}</td></tr>)}
      </tbody></table>
      {d && (
        <div className="issue">
          <b>{t('pf_decision')}: <span className={`pill ${tone(d.decision)}`}>{d.decision}</span></b> · {t('tp_confidence')}: {d.confidence}
          <p>{d.reason}</p><p className="small muted">{d.financialImpact}</p><p className="small"><b>{t('tp_next')}:</b> {d.nextAction}</p>
        </div>
      )}
      {diag && (
        <>
          <h4>{t('pf_diag')}</h4>
          {diag.issues.length === 0 && <p className="muted">{t('pf_nodiag')}</p>}
          {diag.issues.map((i) => (
            <div key={i.code} className={`issue ${i.severity}`}>
              <b>{i.code}</b> — {i.observed}
              <div className="small"><b>{t('pf_possible')}:</b></div><ul className="small">{i.possibleCauses.map((c) => <li key={c}>{c}</li>)}</ul>
              <div className="small"><b>{t('pf_investigate')}:</b> {i.investigation}</div>
              <div className="small"><b>{t('pf_action')}:</b> {i.suggestedAction}</div>
            </div>
          ))}
          {diag.skipped.length > 0 && <p className="muted small"><b>{t('pf_notassessed')}:</b> {diag.skipped.map((s) => `${s.code} (${s.reason})`).join(' · ')}</p>}
          <p className="muted small">{diag.note}</p>
        </>
      )}
    </div>
  );
}
