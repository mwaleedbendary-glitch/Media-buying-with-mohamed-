import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../app-context.jsx';

function MetaPanel() {
  const { t } = useApp();
  const [st, setSt] = useState(null);
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => api.get('/meta/status').then(setSt).catch(() => setSt({ configured: false, connected: false })), []);
  useEffect(() => {
    load();
    const m = /meta=(\w+)/.exec(window.location.hash);
    if (m) setMsg(m[1] === 'connected' ? { ok: true, text: t('mt_ok') } : { ok: false, text: m[1] === 'denied' ? t('mt_denied') : t('mt_err') });
  }, [load]);
  const guard = async (fn) => { setMsg(null); try { await fn(); await load(); } catch (e) { setMsg({ ok: false, text: e.message }); } };
  if (!st) return null;
  return (
    <div className="card">
      <h3>{t('mt_title')}</h3>
      {msg && <div className={`banner ${msg.ok ? 'ok' : 'error'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>}
      <p>{st.connected ? <><span className="pill active">{t('mt_connected')} {st.name}</span> {st.expires_at && <span className="small muted">{t('mt_expires')}: {st.expires_at.slice(0, 10)}</span>}</> : <span className="pill paused">{t('mt_notconn')}</span>}</p>
      {st.expired && <div className="banner warn">{t('mt_expired')}</div>}
      {!st.configured && <p className="small muted">{t('mt_notcfg')}</p>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {st.configured && <button className="btn primary" onClick={() => guard(async () => { window.location.href = (await api.post('/meta/connect')).url; })}>{t('mt_connect')}</button>}
        {st.connected && <button className="btn danger" onClick={() => guard(() => api.del('/meta/connection'))}>{t('mt_disconnect')}</button>}
      </div>
      <div className="field"><label htmlFor="mt-token">{t('mt_token')}</label><input id="mt-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></div>
      <button className="btn" disabled={token.trim().length < 20} onClick={() => guard(async () => { await api.put('/meta/token', { token }); setToken(''); setMsg({ ok: true, text: t('mt_ok') }); })}>{t('mt_savetoken')}</button>
    </div>
  );
}

function DemoPanel() {
  const { t } = useApp();
  const [present, setPresent] = useState(null);
  const [msg, setMsg] = useState(null);
  useEffect(() => { api.get('/demo/status').then((d) => setPresent(d.present)).catch(() => setPresent(false)); }, []);
  const act = async (fn, text, next) => { try { await fn(); setPresent(next); setMsg(text); } catch (e) { setMsg(e.message); } };
  if (present === null) return null;
  return (
    <div className="card">
      <h3>{t('demo_title')}</h3><p className="muted">{t('demo_intro')}</p>
      {msg && <div className="banner info" role="status">{msg}</div>}
      {present ? <button className="btn danger" onClick={() => act(() => api.del('/demo'), t('demo_deleted'), false)}>{t('demo_delete')}</button>
        : <button className="btn" onClick={() => act(() => api.post('/demo/load'), t('demo_loaded'), true)}>{t('demo_load')}</button>}
    </div>
  );
}

export default function Settings() {
  const { t, user, locale, setLocale, theme, setTheme, logout } = useApp();
  return (
    <>
      <h1>{t('settingsTitle')}</h1>
      <div className="card">
        <p><b>{user.name}</b> · {user.email}</p>
        <div className="grid">
          <div className="field"><label htmlFor="lang">{t('language')}</label>
            <select id="lang" value={locale} onChange={(e) => setLocale(e.target.value)}>
              <option value="en">English</option><option value="ar">العربية</option>
            </select></div>
          <div className="field"><label htmlFor="theme">{t('theme')}</label>
            <select id="theme" value={theme} onChange={(e) => setTheme(e.target.value)}>
              <option value="light">{t('light')}</option><option value="dark">{t('dark')}</option>
            </select></div>
        </div>
        <button className="btn" onClick={logout}>{t('logout')}</button>
      </div>
      <MetaPanel />
      <DemoPanel />
    </>
  );
}
