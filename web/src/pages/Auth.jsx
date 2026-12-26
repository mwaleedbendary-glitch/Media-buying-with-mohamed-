import React, { useState } from 'react';
import { api, ApiError } from '../api.js';
import { useApp } from '../app-context.jsx';

export default function Auth() {
  const { t, setUser, locale, setLocale } = useApp();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ email: '', password: '', name: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const body = mode === 'login' ? { email: form.email, password: form.password } : form;
      const { user } = await api.post(`/auth/${mode}`, body);
      setUser(user);
    } catch (err) {
      const first = err instanceof ApiError && err.details[0]?.message;
      setError(first ? `${err.message}: ${first}` : err.message || t('errorGeneric'));
    } finally { setBusy(false); }
  };

  return (
    <div className="auth">
      <form className="card auth-card" onSubmit={submit} noValidate>
        <div className="brand big">{t('appName')}</div>
        <h2>{mode === 'login' ? t('login') : t('register')}</h2>
        {mode === 'register' && (
          <div className="field"><label htmlFor="name">{t('name')}</label>
            <input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" /></div>
        )}
        <div className="field"><label htmlFor="email">{t('email')}</label>
          <input id="email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" /></div>
        <div className="field"><label htmlFor="password">{t('password')}</label>
          <input id="password" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></div>
        {error && <div className="banner error" role="alert">{error}</div>}
        <button className="btn primary block" disabled={busy}>{mode === 'login' ? t('login') : t('register')}</button>
        <button type="button" className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(null); }}>
          {mode === 'login' ? t('noAccount') : t('haveAccount')}
        </button>
        <button type="button" className="link" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>
          {locale === 'en' ? 'العربية' : 'English'}
        </button>
      </form>
    </div>
  );
}
