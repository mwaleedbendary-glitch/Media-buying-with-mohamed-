import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../app-context.jsx';

// Loads the user's projects and renders a selector. Returns [project|null, element, projects|null].
export function useProjectPicker(idPrefix = 'pp') {
  const { t } = useApp();
  const [projects, setProjects] = useState(null);
  const [id, setId] = useState('');
  const [error, setError] = useState(null);
  useEffect(() => {
    api.get('/projects').then((d) => { setProjects(d.projects); if (d.projects[0]) setId(String(d.projects[0].id)); }).catch((e) => { setError(e.message); setProjects([]); });
  }, []);
  const project = projects?.find((p) => String(p.id) === id) ?? null;
  const el = projects && projects.length > 0 && (
    <div className="field"><label htmlFor={`${idPrefix}-project`}>{t('pf_project')}</label>
      <select id={`${idPrefix}-project`} value={id} onChange={(e) => setId(e.target.value)}>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.client_name}</option>)}
      </select></div>
  );
  return { project, el, projects, error };
}

export function NoProjects() {
  const { t } = useApp();
  return <div className="banner info">{t('sc_noprojects')} <a href="#/projects">{t('nav_projects')}</a></div>;
}
