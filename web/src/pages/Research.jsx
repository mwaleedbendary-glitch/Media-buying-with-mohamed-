import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, fmtNum } from '../app-context.jsx';
import { useProjectPicker, NoProjects } from '../components/ProjectPicker.jsx';

const PROFILE = ['product_summary', 'target_audience', 'pain_points', 'desires', 'objections', 'buying_triggers', 'usage_scenarios', 'benefits', 'seasonality', 'demand_notes', 'demand_source', 'legal_notes', 'price_range'];
const KW_CATS = ['product', 'commercial', 'buying_intent', 'problem', 'long_tail', 'competitor', 'trending'];

function Section({ title, children }) { return <div className="card"><h3>{title}</h3>{children}</div>; }

export default function Research() {
  const { t } = useApp();
  const { project, el, projects } = useProjectPicker('rs');
  const [sum, setSum] = useState(null);
  const [profile, setProfile] = useState({});
  const [comps, setComps] = useState([]);
  const [ads, setAds] = useState([]);
  const [kws, setKws] = useState([]);
  const [prov, setProv] = useState({ search: false, adLibrary: false });
  const [error, setError] = useState(null);
  const [msg, setMsg] = useState(null);
  const [c, setC] = useState({ name: '', kind: 'direct', price: '', website: '', positioning: '' });
  const [ad, setAd] = useState({ advertiser: '', hook: '', angle: '', offer: '' });
  const [kw, setKw] = useState({ keyword: '', category: 'product', volume: '', cpc: '', source: '' });
  const [q, setQ] = useState(''); const [results, setResults] = useState(null);
  const [lib, setLib] = useState({ terms: '', country: 'US' });

  const load = useCallback(async () => {
    if (!project) return;
    const id = project.id;
    try {
      const [s, p, cc, aa, kk, pv] = await Promise.all([api.get(`/projects/${id}/research/summary`), api.get(`/projects/${id}/research/profile`), api.get(`/projects/${id}/research/competitors`),
        api.get(`/projects/${id}/research/ads`), api.get(`/projects/${id}/research/keywords`), api.get('/research/providers')]);
      setSum(s); setProfile(p.profile); setComps(cc.items); setAds(aa.items); setKws(kk.items); setProv(pv); setError(null);
    } catch (e) { setError(e.message); }
  }, [project?.id]);
  useEffect(() => { setSum(null); load(); }, [load]);

  const run = async (fn) => { setError(null); setMsg(null); try { await fn(); await load(); } catch (e) { setError(e.details?.[0]?.message || e.message); } };
  const num = (v) => (v === '' ? null : Number(v));
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== null));
  const base = `/projects/${project?.id}/research`;

  if (projects === null) return <p className="muted">{t('loading')}</p>;
  return (
    <>
      <h1>{t('rs_title')}</h1><p className="muted">{t('rs_intro')}</p>
      {projects.length === 0 ? <NoProjects /> : (
        <>
          <div className="card"><div className="grid">{el}</div></div>
          {error && <div className="banner error" role="alert">{error}</div>}
          {msg && <div className="banner ok" role="status">{msg}</div>}
          {sum && (
            <Section title={t('rs_summary')}>
              <p><b>{t('rs_verdict')}:</b> <span className={`pill ${sum.verdict === 'GO_TEST' ? 'active' : sum.verdict === 'RECONSIDER' ? 'bad' : 'paused'}`}>{t(`rs_v_${sum.verdict}`)}</span> · {t('rs_score')}: <b>{sum.score}%</b></p>
              <ul>{sum.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
              {sum.gaps.length > 0 && <><b>{t('rs_gaps')}:</b><ul>{sum.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul></>}
              {sum.pricing && <p>{t('rs_pricing')}: {fmtNum(sum.pricing.min)}–{fmtNum(sum.pricing.max)} · {t('rs_median')} {fmtNum(sum.pricing.median)} · {t('rs_yourprice')} {fmtNum(sum.pricing.yourPrice)} {sum.pricing.vsMedianPct !== null && `(${sum.pricing.vsMedianPct}%)`}</p>}
              <p className="small muted">{sum.note}</p>
            </Section>
          )}

          <Section title={t('rs_profile')}>
            <div className="grid">{PROFILE.map((k) => <div className="field" key={k}><label htmlFor={`rs-${k}`}>{t(`rs_f_${k}`)}</label>
              <textarea id={`rs-${k}`} rows={2} value={profile[k] ?? ''} onChange={(e) => setProfile({ ...profile, [k]: e.target.value })} /></div>)}</div>
            <div className="row end"><button className="btn primary" onClick={() => run(async () => { await api.put(`${base}/profile`, Object.fromEntries(Object.entries(profile).filter(([k]) => PROFILE.includes(k)))); setMsg(t('saved')); })}>{t('rs_save')}</button></div>
          </Section>

          <Section title={t('rs_competitors')}>
            <div className="grid">
              <div className="field"><label htmlFor="rc-name">{t('f_name')}</label><input id="rc-name" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></div>
              <div className="field"><label htmlFor="rc-kind">{t('rs_kind')}</label><select id="rc-kind" value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value })}><option value="direct">{t('rs_direct')}</option><option value="indirect">{t('rs_indirect')}</option></select></div>
              <div className="field"><label htmlFor="rc-price">{t('rs_price')}</label><input id="rc-price" type="number" min="0" step="any" value={c.price} onChange={(e) => setC({ ...c, price: e.target.value })} /></div>
              <div className="field"><label htmlFor="rc-web">{t('rs_website')}</label><input id="rc-web" value={c.website} onChange={(e) => setC({ ...c, website: e.target.value })} /></div>
              <div className="field"><label htmlFor="rc-pos">{t('rs_positioning')}</label><input id="rc-pos" value={c.positioning} onChange={(e) => setC({ ...c, positioning: e.target.value })} /></div>
            </div>
            <div className="row end"><button className="btn" disabled={!c.name.trim()} onClick={() => run(async () => { await api.post(`${base}/competitors`, { ...clean(c), price: num(c.price) ?? undefined }); setC({ name: '', kind: 'direct', price: '', website: '', positioning: '' }); })}>{t('add')}</button></div>
            <div className="table-wrap"><table><tbody>{comps.map((x) => <tr key={x.id}><td>{x.name}</td><td>{t(x.kind === 'direct' ? 'rs_direct' : 'rs_indirect')}</td><td>{x.price ?? '—'}</td><td>{x.positioning}</td>
              <td><button className="btn small danger" onClick={() => run(() => api.del(`/research/competitors/${x.id}`))}>{t('delete')}</button></td></tr>)}</tbody></table></div>
          </Section>

          <Section title={t('rs_ads')}>
            <div className="grid">{[['advertiser', 'rs_advertiser'], ['hook', 'cr_hook'], ['angle', 'cr_angle'], ['offer', 'cr_offer']].map(([k, lab]) => <div className="field" key={k}><label htmlFor={`ra-${k}`}>{t(lab)}</label><input id={`ra-${k}`} value={ad[k]} onChange={(e) => setAd({ ...ad, [k]: e.target.value })} /></div>)}</div>
            <div className="row end"><button className="btn" disabled={!ad.advertiser.trim()} onClick={() => run(async () => { await api.post(`${base}/ads`, clean(ad)); setAd({ advertiser: '', hook: '', angle: '', offer: '' }); })}>{t('add')}</button></div>
            <div className="subcard"><b>{t('rs_adlib')}</b>{!prov.adLibrary && <span className="small muted"> — {t('mt_notconn')}</span>}
              <div className="grid"><div className="field"><label htmlFor="rl-terms">{t('rs_terms')}</label><input id="rl-terms" value={lib.terms} onChange={(e) => setLib({ ...lib, terms: e.target.value })} /></div>
                <div className="field"><label htmlFor="rl-country">{t('rs_country')}</label><input id="rl-country" maxLength={2} value={lib.country} onChange={(e) => setLib({ ...lib, country: e.target.value })} /></div></div>
              <button className="btn" disabled={!prov.adLibrary || lib.terms.trim().length < 2} onClick={() => run(async () => { const r = await api.post(`${base}/ad-library`, { search_terms: lib.terms, country: lib.country }); setMsg(`${t('rs_added')}: ${r.added} / ${r.found}`); })}>{t('rs_run')}</button></div>
            <div className="table-wrap"><table><tbody>{ads.map((x) => <tr key={x.id}><td>{x.advertiser}</td><td>{x.hook}</td><td>{x.angle}</td><td><span className="pill paused">{x.source}</span></td>
              <td><button className="btn small danger" onClick={() => run(() => api.del(`/research/ads/${x.id}`))}>{t('delete')}</button></td></tr>)}</tbody></table></div>
          </Section>

          <Section title={t('rs_keywords')}>
            <div className="grid">
              <div className="field"><label htmlFor="rk-kw">{t('rs_keywords')}</label><input id="rk-kw" value={kw.keyword} onChange={(e) => setKw({ ...kw, keyword: e.target.value })} /></div>
              <div className="field"><label htmlFor="rk-cat">{t('rs_category')}</label><select id="rk-cat" value={kw.category} onChange={(e) => setKw({ ...kw, category: e.target.value })}>{KW_CATS.map((k) => <option key={k}>{k}</option>)}</select></div>
              <div className="field"><label htmlFor="rk-vol">{t('rs_volume')}</label><input id="rk-vol" type="number" min="0" value={kw.volume} onChange={(e) => setKw({ ...kw, volume: e.target.value })} /></div>
              <div className="field"><label htmlFor="rk-cpc">{t('rs_cpc')}</label><input id="rk-cpc" type="number" min="0" step="any" value={kw.cpc} onChange={(e) => setKw({ ...kw, cpc: e.target.value })} /></div>
              <div className="field"><label htmlFor="rk-src">{t('rs_source')}</label><input id="rk-src" value={kw.source} onChange={(e) => setKw({ ...kw, source: e.target.value })} /></div>
            </div>
            <div className="row end"><button className="btn" disabled={!kw.keyword.trim()} onClick={() => run(async () => { await api.post(`${base}/keywords`, { ...clean(kw), volume: num(kw.volume) ?? undefined, cpc: num(kw.cpc) ?? undefined, source: kw.source }); setKw({ ...kw, keyword: '', volume: '', cpc: '' }); })}>{t('add')}</button></div>
            <div className="table-wrap"><table><tbody>{kws.map((x) => <tr key={x.id}><td>{x.keyword}</td><td>{x.category}</td><td>{x.volume ?? '—'}</td><td>{x.cpc ?? '—'}</td><td className="small muted">{x.source}</td>
              <td><button className="btn small danger" onClick={() => run(() => api.del(`/research/keywords/${x.id}`))}>{t('delete')}</button></td></tr>)}</tbody></table></div>
          </Section>

          <Section title={t('rs_websearch')}>
            {!prov.search ? <p className="small muted">{t('rs_provider_no')} (BRAVE_API_KEY)</p> : (
              <>
                <div className="field"><label htmlFor="rw-q">{t('rs_terms')}</label><input id="rw-q" value={q} onChange={(e) => setQ(e.target.value)} /></div>
                <button className="btn" disabled={q.trim().length < 2} onClick={() => run(async () => setResults((await api.post('/research/web-search', { q })).results))}>{t('rs_run')}</button>
                {results && <ul>{results.map((r) => <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer noopener">{r.title}</a><div className="small muted">{r.description}</div></li>)}</ul>}
              </>
            )}
          </Section>
        </>
      )}
    </>
  );
}
