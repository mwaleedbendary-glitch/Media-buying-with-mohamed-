import React, { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import { dict } from './i18n.js';
import { api } from './api.js';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = still checking, null = signed out
  const [locale, setLocaleState] = useState(() => localStorage.getItem('mb_locale') || 'en');
  const [theme, setThemeState] = useState(() => localStorage.getItem('mb_theme') || 'light');

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('mb_locale', locale);
    localStorage.setItem('mb_theme', theme);
  }, [locale, theme]);

  useEffect(() => {
    api.get('/auth/me')
      .then(({ user: u }) => { setUser(u); setLocaleState(u.locale); setThemeState(u.theme); })
      .catch(() => setUser(null));
  }, []);

  const t = useCallback((key) => dict[locale]?.[key] ?? dict.en[key] ?? key, [locale]);

  const savePref = useCallback((patch) => {
    if (patch.locale) setLocaleState(patch.locale);
    if (patch.theme) setThemeState(patch.theme);
    if (user) api.patch('/auth/preferences', patch).catch(() => {});
  }, [user]);

  const value = useMemo(() => ({
    user, setUser, locale, theme, t,
    setLocale: (l) => savePref({ locale: l }),
    setTheme: (th) => savePref({ theme: th }),
    logout: async () => { await api.post('/auth/logout'); setUser(null); },
  }), [user, locale, theme, t, savePref]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function fmtMoney(n, currency = 'USD', locale = 'en') {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  try {
    return new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${Number(n).toFixed(2)} ${currency}`;
  }
}
export const fmtNum = (n, d = 2) => (n === null || n === undefined ? '—' : Number(n).toLocaleString(undefined, { maximumFractionDigits: d }));
