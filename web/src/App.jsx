import React, { useEffect, useState } from 'react';
import { useApp } from './app-context.jsx';
import Auth from './pages/Auth.jsx';
import Overview from './pages/Overview.jsx';
import Clients from './pages/Clients.jsx';
import Projects from './pages/Projects.jsx';
import Calculator from './pages/Calculator.jsx';
import Settings from './pages/Settings.jsx';
import Testing from './pages/Testing.jsx';
import Performance from './pages/Performance.jsx';
import Scaling from './pages/Scaling.jsx';
import BudgetPlanner from './pages/BudgetPlanner.jsx';
import Assistant from './pages/Assistant.jsx';
import Alerts from './pages/Alerts.jsx';
import Decisions from './pages/Decisions.jsx';
import Reports from './pages/Reports.jsx';
import Creatives from './pages/Creatives.jsx';
import Research from './pages/Research.jsx';

// Built modules are links; the rest are shown disabled with the phase they are scheduled for.
const NAV = [
  { key: 'overview', label: 'nav_overview' },
  { key: 'clients', label: 'nav_clients' },
  { key: 'projects', label: 'nav_projects' },
  { key: 'calculator', label: 'nav_calculator' },
  { key: 'research', label: 'nav_research' },
  { key: 'testing', label: 'nav_testing' },
  { key: 'creatives', label: 'nav_creatives' },
  { key: 'performance', label: 'nav_performance' },
  { key: 'scaling', label: 'nav_scaling' },
  { key: 'budget', label: 'nav_budget' },
  { key: 'alerts', label: 'nav_alerts' },
  { key: 'decisions', label: 'nav_decisions' },
  { key: 'reports', label: 'nav_reports' },
  { key: 'assistant', label: 'nav_assistant' },
  { key: 'settings', label: 'nav_settings' },
];

function useRoute() {
  const parse = () => {
    const [, key = 'overview', id] = window.location.hash.replace(/^#/, '').split('/');
    return { key, id: id ? Number(id) : null };
  };
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export default function App() {
  const { user, t, theme, setTheme, locale, setLocale } = useApp();
  const route = useRoute();

  if (user === undefined) return <p className="muted center">…</p>;
  if (user === null) return <Auth />;

  const pages = {
    overview: <Overview />,
    clients: <Clients />,
    projects: <Projects id={route.id} />,
    calculator: <Calculator />,
    testing: <Testing />,
    performance: <Performance />,
    scaling: <Scaling />,
    budget: <BudgetPlanner />,
    alerts: <Alerts />,
    decisions: <Decisions />,
    reports: <Reports />,
    creatives: <Creatives />,
    research: <Research />,
    assistant: <Assistant />,
    settings: <Settings />,
  };
  const active = pages[route.key] ? route.key : 'overview';

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">{t('appName')}</div>
        <nav>
          {NAV.map((n) => n.phase ? (
            <span key={n.key} className="nav-item disabled" aria-disabled="true" title={`${t('notBuilt')} ${t('phase')} ${n.phase}`}>
              {t(n.label)} <em>{t('phase')} {n.phase}</em>
            </span>
          ) : (
            <a key={n.key} href={`#/${n.key}`} className={`nav-item ${active === n.key ? 'active' : ''}`} aria-current={active === n.key ? 'page' : undefined}>
              {t(n.label)}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button className="btn small" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>{locale === 'en' ? 'العربية' : 'English'}</button>
          <button className="btn small" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? t('dark') : t('light')}</button>
        </div>
      </aside>
      <main className="content">{pages[active]}</main>
    </div>
  );
}
