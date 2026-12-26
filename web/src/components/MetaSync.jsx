import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../app-context.jsx';

// Per-project Meta link + sync. Shown on the Performance page. Nothing is simulated: without a connection it only says how to connect.
export default function MetaSync({ projectId, onSynced }) {
  const { t } = useApp();
  const [st, setSt] = useState(null);
  const [link, setLink] = useState(null);
  const [accounts, setAccounts] = useState(null);
  const [acct, setAcct] = useState('');
  const [auto, setAuto] = useState(false);
  const [logs, setLogs] = useState([]);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    try {
      const [s, l, g] = await Promise.all([api.get('/meta/status'), api.get(`/projects/${projectId}/meta-link`), api.get(`/projects/${projectId}/sync-logs`)]);
      setSt(s); setLink(l.link); setLogs(g.logs); setAuto(!!l.link?.auto_sync); setAcct(l.link?.ad_account_id ?? '');
    } catch (e) { setMsg({ error: true, text: e.message }); }
  }, [projectId]);
  useEffect(() => { setAccounts(null); load(); }, [load]);

  const guard = async (fn) => { setBusy(true); setMsg(null); try { await fn(); } catch (e) { setMsg({ error: true, text: e.message }); } setBusy(false); };
  const loadAccounts = () => guard(async () => setAccounts((await api.get('/meta/adaccounts')).accounts));
  const saveLink = () => guard(async () => {
    const a = (accounts ?? []).find((x) => x.id === acct);
    await api.put(`/projects/${projectId}/meta-link`, { ad_account_id: acct, ad_account_name: a?.name ?? link?.ad_account_name ?? null, account_currency: a?.currency ?? link?.account_currency ?? null, campaign_ids: link?.campaign_ids ?? [], auto_sync: auto });
    await load();
  });
  const unlink = () => guard(async () => { await api.del(`/projects/${projectId}/meta-link`); await load(); });
  const sync = () => guard(async () => {
    const r = await api.post(`/projects/${projectId}/meta-sync`, { days: 30 });
    setMsg({ error: false, text: `${t('mt_synced')}: ${r.rows} ${t('mt_rows')}` }); await load(); onSynced?.();
  });

  if (!st) return null;
  return (
    <div className="card">
      <h3>{t('mt_link')}</h3>
      {msg && <div className={`banner ${msg.error ? 'error' : 'ok'}`} role={msg.error ? 'alert' : 'status'}>{msg.text}</div>}
      {!st.connected ? <p className="muted">{t('mt_notconn')} — <a href="#/settings">{t('nav_settings')}</a></p> : (
        <>
          {st.expired && <div className="banner warn">{t('mt_expired')}</div>}
          <div className="grid">
            <div className="field"><label htmlFor="mt-acct">{t('mt_account')}</label>
              <select id="mt-acct" value={acct} onChange={(e) => setAcct(e.target.value)}>
                <option value="">{t('mt_choose')}</option>
                {link && !(accounts ?? []).some((x) => x.id === link.ad_account_id) && <option value={link.ad_account_id}>{link.ad_account_name ?? link.ad_account_id}</option>}
                {(accounts ?? []).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.currency})</option>)}
              </select></div>
            <label className="check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />{t('mt_autosync')}</label>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn" disabled={busy} onClick={loadAccounts}>{t('mt_loadacc')}</button>
            <button className="btn" disabled={busy || !acct} onClick={saveLink}>{t('mt_savelink')}</button>
            <button className="btn primary" disabled={busy || !link} onClick={sync}>{t('mt_sync')}</button>
            {link && <button className="btn danger" disabled={busy} onClick={unlink}>{t('mt_unlink')}</button>}
          </div>
          {logs.length > 0 && (
            <div className="table-wrap"><h4>{t('mt_logs')}</h4><table>
              <thead><tr><th>{t('mt_when')}</th><th>{t('mt_status')}</th><th>{t('mt_rows')}</th><th>{t('mt_message')}</th></tr></thead>
              <tbody>{logs.map((l) => <tr key={l.id}><td>{l.started_at}</td><td><span className={`pill ${l.status === 'success' ? 'active' : 'bad'}`}>{l.status}</span></td><td>{l.rows}</td><td className="small muted">{l.message ?? ''}</td></tr>)}</tbody></table></div>
          )}
        </>
      )}
    </div>
  );
}
