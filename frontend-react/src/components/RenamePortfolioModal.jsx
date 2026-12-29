import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { useT } from '../context/LanguageContext';
import { Button, Field, Input, Modal, useToast } from './ui';

export default function RenamePortfolioModal({ portfolio, onClose }) {
  const t = useT();
  const { updatePortfolio } = useApp();
  const { showToast } = useToast();
  const [name, setName] = useState(portfolio.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const next = name.trim();

  async function save(e) {
    e?.preventDefault();
    if (!next || saving) return;
    if (next === portfolio.name) { onClose(); return; }
    setSaving(true); setError('');
    try {
      await updatePortfolio(portfolio.id, next, portfolio.currency, portfolio.accountType || portfolio.account_type || '');
      showToast(t('pfl_renamed').replace('{name}', next), { type: 'success' });
      onClose();
    } catch (err) {
      setError(err.response?.data?.error ?? err.message);
      setSaving(false);
    }
  }

  return (
    <Modal
      size="sm" title={t('pfl_rename')} onClose={onClose}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('cancel_btn')}</Button>
        <Button variant="primary" loading={saving} disabled={!next} onClick={save}>{t('save_btn')}</Button>
      </>}
    >
      <form onSubmit={save} className="grid gap-2">
        <Field label={t('pfl_name')} error={error || undefined}>
          <Input autoFocus maxLength={64} value={name} onChange={e => setName(e.target.value)} />
        </Field>
        <p className="text-tiny text-faint">{t('pfl_rename_hint')}</p>
      </form>
    </Modal>
  );
}
