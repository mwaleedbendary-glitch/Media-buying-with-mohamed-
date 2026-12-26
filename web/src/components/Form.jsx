import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../app-context.jsx';

// Field spec: { name, label (i18n key), type, options?, clearable?, wide?, required?, step?, hint? }
// types: text | textarea | number | percent | date | select | multi | list | lines
const round = (n, d = 6) => Math.round(n * 10 ** d) / 10 ** d;

export function toFormValue(field, v) {
  if (v === null || v === undefined) return field.type === 'multi' ? [] : '';
  switch (field.type) {
    case 'percent': return String(round(v * 100, 4));
    case 'list': return Array.isArray(v) ? v.join(', ') : '';
    case 'lines': return Array.isArray(v) ? v.join('\n') : '';
    case 'multi': return Array.isArray(v) ? v : [];
    default: return String(v);
  }
}

export function toPayloadValue(field, raw) {
  switch (field.type) {
    case 'number':
    case 'percent': {
      if (raw === '' || raw === undefined) return field.clearable ? null : undefined;
      const n = Number(raw);
      if (!Number.isFinite(n)) return NaN; // server rejects with a clear message
      return field.type === 'percent' ? round(n / 100) : n;
    }
    case 'list': return String(raw).split(',').map((s) => s.trim()).filter(Boolean);
    case 'lines': return String(raw).split('\n').map((s) => s.trim()).filter(Boolean);
    case 'multi': return raw;
    case 'select':
      if (raw === '') return field.clearable ? null : undefined;
      return field.numeric ? Number(raw) : raw;
    default: // text, textarea, date
      if (raw === '') return field.required ? '' : null;
      return raw;
  }
}

export function buildPayload(fields, state) {
  const out = {};
  for (const f of fields) {
    const v = toPayloadValue(f, state[f.name]);
    if (v !== undefined) out[f.name] = v;
  }
  return out;
}

export function Form({ fields, initial = {}, onSubmit, onChange, onCancel, submitLabel, errors = {}, busy = false }) {
  const { t } = useApp();
  const initialState = useMemo(
    () => Object.fromEntries(fields.map((f) => [f.name, toFormValue(f, initial[f.name])])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initial, fields.map((f) => f.name).join('|')],
  );
  const [state, setState] = useState(initialState);
  useEffect(() => setState(initialState), [initialState]);

  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => { cb.current?.(buildPayload(fields, state)); }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (name, value) => setState((s) => ({ ...s, [name]: value }));

  const renderField = (f) => {
    const id = `f_${f.name}`;
    const err = errors[f.name];
    const common = { id, name: f.name, 'aria-invalid': !!err };
    let input;
    switch (f.type) {
      case 'textarea':
        input = <textarea {...common} rows={3} value={state[f.name]} onChange={(e) => set(f.name, e.target.value)} />;
        break;
      case 'lines':
        input = <textarea {...common} rows={3} value={state[f.name]} onChange={(e) => set(f.name, e.target.value)} />;
        break;
      case 'select':
        input = (
          <select {...common} value={state[f.name]} onChange={(e) => set(f.name, e.target.value)}>
            {f.clearable && <option value="">{t('none')}</option>}
            {f.options.map((o) => <option key={o.value} value={o.value}>{o.labelKey ? t(o.labelKey) : o.label}</option>)}
          </select>
        );
        break;
      case 'multi':
        input = (
          <div className="checks">
            {f.options.map((o) => (
              <label key={o.value} className="check">
                <input
                  type="checkbox"
                  checked={state[f.name].includes(o.value)}
                  onChange={(e) => set(f.name, e.target.checked
                    ? [...state[f.name], o.value]
                    : state[f.name].filter((x) => x !== o.value))}
                />
                {o.label}
              </label>
            ))}
          </div>
        );
        break;
      case 'number':
      case 'percent':
        input = <input {...common} type="number" inputMode="decimal" step={f.step ?? 'any'} min="0" value={state[f.name]} onChange={(e) => set(f.name, e.target.value)} />;
        break;
      case 'date':
        input = <input {...common} type="date" value={state[f.name]} onChange={(e) => set(f.name, e.target.value)} />;
        break;
      default:
        input = <input {...common} type="text" value={state[f.name]} onChange={(e) => set(f.name, e.target.value)} />;
    }
    return (
      <div key={f.name} className={`field ${f.wide ? 'wide' : ''}`}>
        <label htmlFor={id}>{t(f.label)}{f.required ? ' *' : ''}</label>
        {input}
        {err && <div className="field-error" role="alert">{err}</div>}
      </div>
    );
  };

  // Group fields by optional `section` key (i18n) to render headings.
  const sections = [];
  for (const f of fields) {
    const last = sections[sections.length - 1];
    if (last && last.section === f.section) last.items.push(f);
    else sections.push({ section: f.section, items: [f] });
  }

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); onSubmit?.(buildPayload(fields, state)); }}
      noValidate
    >
      {sections.map((s, i) => (
        <fieldset key={i} className="section">
          {s.section && <legend>{t(s.section)}</legend>}
          <div className="grid">{s.items.map(renderField)}</div>
        </fieldset>
      ))}
      {errors._form && <div className="banner error" role="alert">{errors._form}</div>}
      {(onSubmit || onCancel) && (
        <div className="row end">
          {onCancel && <button type="button" className="btn" onClick={onCancel}>{t('cancel')}</button>}
          {onSubmit && <button type="submit" className="btn primary" disabled={busy}>{submitLabel || t('save')}</button>}
        </div>
      )}
    </form>
  );
}
