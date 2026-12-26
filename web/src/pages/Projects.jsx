import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api.js';
import { useApp, fmtMoney } from '../app-context.jsx';
import { Form } from '../components/Form.jsx';
import { EconomicsPanel } from '../components/EconomicsPanel.jsx';
import { projectFields, productFields, calculatorDefaults } from '../fields.js';

const formErrors = (e, t) => (e instanceof ApiError
  ? { ...e.fields, _form: Object.keys(e.fields).length ? undefined : e.message }
  : { _form: t('errorGeneric') });

const NEW_PROJECT = { status: 'active' };
const NEW_PRODUCT = { ...calculatorDefaults };

export default function Projects({ id }) {
  return id ? <ProjectDetail id={id} /> : <ProjectList />;
}

function ProjectList() {
  const { t } = useApp();
  const [projects, setProjects] = useState(null);
  const [clients, setClients] = useState([]);
  const [filter, setFilter] = useState('');
  const [creating, setCreating] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState(null);

  const load = useCallback(() => {
    const q = filter ? `?client_id=${filter}` : '';
    return api.get(`/projects${q}`).then((d) => setProjects(d.projects)).catch((e) => setPageError(e.message));
  }, [filter]);
  useEffect(() => { api.get('/clients').then((d) => setClients(d.clients)).catch((e) => setPageError(e.message)); }, []);
  useEffect(() => { load(); }, [load]);

  const fields = useMemo(() => [
    { name: 'client_id', label: 'client', type: 'select', numeric: true, required: true,
      options: [{ value: '', label: '—' }, ...clients.map((c) => ({ value: c.id, label: c.name }))] },
    ...projectFields.filter((f) => !f.section || f.section === 'sectionCampaign'),
  ], [clients]);

  const initial = useMemo(() => ({ ...NEW_PROJECT, client_id: filter ? Number(filter) : clients[0]?.id }), [filter, clients]);

  const submit = async (payload) => {
    setBusy(true); setErrors({});
    try {
      const { project } = await api.post('/projects', payload);
      window.location.hash = `#/projects/${project.id}`;
    } catch (e) { setErrors(formErrors(e, t)); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="row between">
        <h1>{t('nav_projects')}</h1>
        <div className="row">
          <select aria-label={t('client')} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">{t('all')}</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {!creating && clients.length > 0 && <button className="btn primary" onClick={() => { setErrors({}); setCreating(true); }}>{t('newProject')}</button>}
        </div>
      </div>
      {pageError && <div className="banner error">{pageError}</div>}
      {clients.length === 0 && <div className="banner info">{t('noClientsYet')} <a href="#/clients">{t('nav_clients')}</a></div>}

      {creating && (
        <div className="card">
          <h3>{t('newProject')}</h3>
          <Form fields={fields} initial={initial} onSubmit={submit} onCancel={() => setCreating(false)}
            errors={errors} busy={busy} submitLabel={t('create')} />
        </div>
      )}

      {projects === null ? <p className="muted">{t('loading')}</p> : projects.length > 0 && (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>{t('f_pname')}</th><th>{t('client')}</th><th>{t('status')}</th><th>{t('f_campaign_platform')}</th><th>{t('products')}</th></tr></thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td><a href={`#/projects/${p.id}`}><b>{p.name}</b></a></td>
                  <td>{p.client_name}</td>
                  <td><span className={`pill ${p.status}`}>{t(`s_${p.status}`)}</span></td>
                  <td>{p.campaign_platform || '—'}</td>
                  <td>{p.product_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function ProjectDetail({ id }) {
  const { t, locale } = useApp();
  const [project, setProject] = useState(null);
  const [client, setClient] = useState(null);
  const [products, setProducts] = useState([]);
  const [editing, setEditing] = useState(null); // null | 'new' | product
  const [live, setLive] = useState({});
  const [errors, setErrors] = useState({});
  const [productErrors, setProductErrors] = useState({});
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState(null);

  const loadProducts = useCallback(
    () => api.get(`/projects/${id}/products`).then((d) => setProducts(d.products)).catch((e) => setPageError(e.message)), [id]);

  useEffect(() => {
    api.get(`/projects/${id}`)
      .then(async ({ project: p }) => {
        setProject(p);
        const { client: c } = await api.get(`/clients/${p.client_id}`);
        setClient(c);
      })
      .catch((e) => setPageError(e.message));
    loadProducts();
  }, [id, loadProducts]);

  const saveProject = async (payload) => {
    setBusy(true); setErrors({}); setSaved(false);
    try {
      const { project: p } = await api.patch(`/projects/${id}`, payload);
      setProject(p); setSaved(true);
    } catch (e) { setErrors(formErrors(e, t)); } finally { setBusy(false); }
  };

  const saveProduct = async (payload) => {
    setBusy(true); setProductErrors({});
    try {
      if (editing === 'new') await api.post(`/projects/${id}/products`, payload);
      else await api.patch(`/products/${editing.id}`, payload);
      setEditing(null);
      await loadProducts();
    } catch (e) { setProductErrors(formErrors(e, t)); } finally { setBusy(false); }
  };

  const removeProduct = async (p) => {
    if (!window.confirm(`${p.name}\n\n${t('confirmDelete')}`)) return;
    try { await api.del(`/products/${p.id}`); if (editing?.id === p.id) setEditing(null); await loadProducts(); }
    catch (e) { setPageError(e.message); }
  };

  const removeProject = async () => {
    if (!window.confirm(`${project.name}\n\n${t('confirmDelete')}`)) return;
    try { await api.del(`/projects/${id}`); window.location.hash = '#/projects'; } catch (e) { setPageError(e.message); }
  };

  if (pageError && !project) return <div className="banner error">{pageError}</div>;
  if (!project || !client) return <p className="muted">{t('loading')}</p>;

  return (
    <>
      <a href="#/projects" className="muted">← {t('back')}</a>
      <div className="row between">
        <h1>{project.name} <small className="muted">· {client.name}</small></h1>
        <button className="btn danger" onClick={removeProject}>{t('delete')}</button>
      </div>
      {pageError && <div className="banner error">{pageError}</div>}

      <div className="card">
        <h3>{t('editProject')}</h3>
        <Form fields={projectFields} initial={project} onSubmit={saveProject} errors={errors} busy={busy} />
        {saved && <div className="banner ok" role="status">{t('saved')}</div>}
      </div>

      <div className="row between">
        <h2>{t('productsTitle')}</h2>
        {!editing && <button className="btn primary" onClick={() => { setProductErrors({}); setLive(NEW_PRODUCT); setEditing('new'); }}>{t('newProduct')}</button>}
      </div>

      {editing && (
        <div className="split">
          <div className="card">
            <h3>{editing === 'new' ? t('newProduct') : t('editProduct')}</h3>
            <Form key={editing === 'new' ? 'new' : editing.id} fields={productFields}
              initial={editing === 'new' ? NEW_PRODUCT : editing}
              onChange={setLive} onSubmit={saveProduct} onCancel={() => setEditing(null)}
              errors={productErrors} busy={busy} submitLabel={editing === 'new' ? t('create') : t('save')} />
          </div>
          <div className="sticky"><EconomicsPanel values={live} currency={client.currency} /></div>
        </div>
      )}

      {products.length === 0 && !editing ? <div className="card"><p>{t('noProducts')}</p></div> : products.length > 0 && !editing && (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>{t('products')}</th><th>{t('f_price')}</th><th>{t('f_confirmation_rate')}</th><th>{t('f_delivery_rate')}</th><th>{t('actions')}</th></tr></thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td><b>{p.name}</b>{p.category && <div className="muted small">{p.category}</div>}</td>
                  <td>{fmtMoney(p.price, client.currency, locale)}</td>
                  <td>{Math.round(p.confirmation_rate * 1000) / 10}%</td>
                  <td>{Math.round(p.delivery_rate * 1000) / 10}%</td>
                  <td className="nowrap">
                    <button className="btn small" onClick={() => { setProductErrors({}); setLive(p); setEditing(p); }}>{t('edit')}</button>{' '}
                    <button className="btn small danger" onClick={() => removeProduct(p)}>{t('delete')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
