import React, { useState } from 'react';
import { useApp } from '../app-context.jsx';
import { Form } from '../components/Form.jsx';
import { EconomicsPanel } from '../components/EconomicsPanel.jsx';
import { economicsFields, calculatorDefaults } from '../fields.js';

// Stand-alone what-if calculator. Nothing is saved; use a project's product to persist numbers.
export default function Calculator() {
  const { t } = useApp();
  const [live, setLive] = useState({});
  const [currency, setCurrency] = useState('USD');
  return (
    <>
      <h1>{t('nav_calculator')}</h1>
      <p className="muted">{t('calcIntro')}</p>
      <div className="split">
        <div className="card">
          <div className="field"><label htmlFor="cur">{t('f_currency')}</label>
            <input id="cur" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></div>
          <Form fields={economicsFields} initial={calculatorDefaults} onChange={setLive} />
        </div>
        <div className="sticky"><EconomicsPanel values={live} currency={currency.length === 3 ? currency : 'USD'} /></div>
      </div>
    </>
  );
}
