import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { useBilling } from '../context/BillingContext';
import { useT } from '../context/LanguageContext';
import { ProLock } from './ProGate.jsx';
import { Button, Field, Input, Modal, SegmentedControl } from './ui';
import { ACCOUNT_TYPES } from '../utils/accounts.js';

const CURRENCIES = ['PLN', 'USD', 'EUR', 'GBP'];

// forImport — portfel powstaje pod plik z biura: liczy się waluta tego rachunku.
export default function NewPortfolioModal({ onClose, onCreated, forImport = false }) {
  const { createPortfolio, portfolios } = useApp();
  const { isPro, free } = useBilling();
  const t = useT();
  const [name, setName]         = useState(portfolios.length ? '' : t('np_first_name'));
  const [currency, setCurrency] = useState('PLN');
  const [accountType, setAccountType] = useState('');
  const [saving, setSaving]     = useState(false);
  const [error, setError]       = useState('');

  async function handleSave(e) {
    e?.preventDefault();
    if (!name.trim()) { setError(t('err_enter_portfolio_name')); return; }
    setSaving(true); setError('');
    try {
      await createPortfolio(name.trim(), currency, accountType);
      onClose();
      onCreated?.();
    } catch (err) {
      setError(err.response?.data?.error || err.message || t('save_error'));
    } finally {
      setSaving(false);
    }
  }

  if (!isPro && portfolios.length >= free.portfolios) {
    return (
      <Modal size="sm" title={t('new_portfolio_title')} onClose={onClose}>
        <ProLock title={t('pro_portfolios').replace('{n}', free.portfolios)} description={t('pro_portfolios_hint')} onLeave={onClose} />
      </Modal>
    );
  }

  return (
    <Modal
      size="sm"
      title={t('new_portfolio_title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" type="submit" form="new-portfolio" loading={saving}>{t('create_portfolio')}</Button>
        </>
      }
    >
      <form id="new-portfolio" onSubmit={handleSave} className="grid gap-4">
        <Field label={t('portfolio_name')} error={error || undefined}>
          <Input placeholder={t('portfolio_name_ph')} value={name} onChange={e => { setName(e.target.value); setError(''); }} />
        </Field>
        <Field label={t('base_currency')} hint={forImport ? t('np_import_currency') : undefined}>
          <SegmentedControl block aria-label={t('base_currency')} options={CURRENCIES} value={currency} onChange={setCurrency} />
        </Field>
        <Field label={t('account_type_label')} hint={t('account_type_hint')}>
          <SegmentedControl
            block
            aria-label={t('account_type_label')}
            options={ACCOUNT_TYPES.map(at => ({ value: at, label: at || t('account_type_standard') }))}
            value={accountType}
            onChange={setAccountType}
          />
        </Field>
      </form>
    </Modal>
  );
}
