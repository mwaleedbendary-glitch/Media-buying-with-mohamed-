import React, { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api.js';
import { useApp, fmtMoney } from '../app-context.jsx';
import { Form } from '../components/Form.jsx';
import { clientFields } from '../fields.js';

const NEW_CLIENT = { currency: 'USD', platforms: [], objectives: [] }; // stable identity: Form resets when `initial` changes

export default function Clients() {
  const { t, locale } = useApp();
  const [clients, setClients] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | client
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState(null);

  const load = useCallback(() => api.get('/clients').then((d) => setClients(d.clients)).catch((e) => setPageError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const submit = async (payload) => {
    setBusy(true); setErrors({});
    try {
      if (editing === 'new') await api.post('/clients', payload);
      else await api.patch(`/clients/${editing.id}`, payload);
      setEditing(null);
      await load();
    } catch (e) {
      setErrors(e instanceof ApiError ? { ...e.fields, _form: e.fields && Object.keys(e.fields).length ? undefined : e.message } : { _form: t('errorGeneric') });
    } finally { setBusy(false); }
  };

  const remove = async (c) => {
    if (!window.confirm(`${c.name}\n\n${t('confirmDelete')}`)) return;
    try { await api.del(`/clients/${c.id}`); await load(); } catch (e) { setPageError(e.message); }
  };

  return (
    <>
      <div className="row between">
        <h1>{t('nav_clients')}</h1>
        {!editing && <button className="btn primary" onClick={() => { setErrors({}); setEditing('new'); }}>{t('newClient')}</button>}
      </div>
      {pageError && <div className="banner error">{pageError}</div>}

      {editing && (
        <div className="card">
          <h3>{editing === 'new' ? t('newClient') : t('editClient')}</h3>
          <Form
            key={editing === 'new' ? 'new' : editing.id}
            fields={clientFields}
            initial={editing === 'new' ? NEW_CLIENT : editing}
            onSubmit={submit} onCancel={() => setEditing(null)} errors={errors} busy={busy}
            submitLabel={editing === 'new' ? t('create') : t('save')}
          />
        </div>
      )}

      {clients === null ? <p className="muted">{t('loading')}</p> : clients.length === 0 && !editing ? (
        <div className="card"><p>{t('noClientsYet')}</p></div>
      ) : clients.length > 0 && (
        <div className="card table-wrap">
          <table>
            <thead><tr>
              <th>{t('f_name')}</th><th>{t('f_target_country')}</th><th>{t('f_platforms')}</th>
              <th>{t('f_monthly_budget')}</th><th>{t('f_daily_budget_limit')}</th><th>{t('actions')}</th>
            </tr></thead>
            <tbody>
              {clients.map((c) => (
                <tr key={c.id}>
                  <td><b>{c.name}</b>{c.brand_name && <div className="muted small">{c.brand_name}</div>}</td>
                  <td>{c.target_country || '—'}</td>
                  <td>{c.platforms.join(', ') || '—'}</td>
                  <td>{fmtMoney(c.monthly_budget, c.currency, locale)}</td>
                  <td>{fmtMoney(c.daily_budget_limit, c.currency, locale)}</td>
                  <td className="nowrap">
                    <button className="btn small" onClick={() => { setErrors({}); setEditing(c); window.scrollTo(0, 0); }}>{t('edit')}</button>{' '}
                    <button className="btn small danger" onClick={() => remove(c)}>{t('delete')}</button>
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
