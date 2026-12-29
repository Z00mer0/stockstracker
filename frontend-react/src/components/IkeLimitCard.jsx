import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { useT, useLanguage } from '../context/LanguageContext';
import { CONTRIBUTION_LIMITS } from '../utils/accounts.js';
import { Button, Field, Input, Modal, useToast } from './ui';

// Wpłaty wpisane ręcznie: pliki niektórych biur, np. mBanku, ich nie zawierają.
// Nie ruszają gotówki ani zysku, służą tylko do limitu.
function PaidInModal({ year, limit, manual, onClose }) {
  const { activePortfolio: p, updatePortfolio } = useApp();
  const t = useT();
  const { locale } = useLanguage();
  const { showToast } = useToast();
  const [value, setValue] = useState(manual != null ? String(manual) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const amount = value === '' ? NaN : Number(value);
  const valid = amount >= 0 && amount <= 1e7;

  async function save(next) {
    if (saving) return;
    setSaving(true); setError('');
    try {
      const { [year]: _old, ...others } = p.paidIn ?? {};
      await updatePortfolio(p.id, p.name, p.currency, p.accountType, next == null ? others : { ...others, [year]: next });
      showToast(t('ike_paid_saved'), { type: 'success' });
      onClose();
    } catch (err) {
      setError(err.response?.data?.error ?? err.message);
      setSaving(false);
    }
  }

  return (
    <Modal
      size="sm" title={t('ike_paid_title').replace('{year}', year)} onClose={onClose}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('cancel_btn')}</Button>
        <Button variant="primary" loading={saving} disabled={!valid} onClick={() => save(amount)}>{t('save_btn')}</Button>
      </>}
    >
      <form onSubmit={e => { e.preventDefault(); if (valid) save(amount); }} className="grid gap-3">
        <Field label={t('ike_paid_label')} hint={t('ike_paid_hint')} error={error || undefined}>
          <Input type="number" suffix="zł" value={value} onChange={e => setValue(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-2">
          {limit != null && <Button size="sm" onClick={() => setValue(String(limit))}>{t('ike_paid_full').replace('{limit}', limit.toLocaleString(locale))}</Button>}
          {manual != null && <Button size="sm" variant="ghost" onClick={() => save(null)}>{t('ike_paid_auto')}</Button>}
        </div>
      </form>
    </Modal>
  );
}

export default function IkeLimitCard() {
  const { activePortfolio, portfolios, transactions, fxRates } = useApp();
  const [editing, setEditing] = useState(false);
  const t = useT();
  const { locale } = useLanguage();

  const type = activePortfolio?.accountType;
  if (!CONTRIBUTION_LIMITS[type]) return null;

  const year = new Date().getFullYear();
  const limit = CONTRIBUTION_LIMITS[type]?.[year];
  const selfLimit = type === 'IKZE' ? CONTRIBUTION_LIMITS.IKZE_SELF?.[year] : null;

  const paid = transactions.filter(tx => tx.type === 'CASH' && !tx.kind && (tx.price ?? 0) > 0);
  const none = !paid.length && transactions.some(tx => tx.type === 'BUY');
  const manual = activePortfolio.paidIn?.[year] ?? null;
  const own = portfolios.some(p => p.id === activePortfolio.id);   // cudzy portfel: bez zmiany
  const deposits = manual ?? paid
    .filter(tx => String(tx.date ?? '').startsWith(String(year)))
    .reduce((s, tx) => s + tx.price * (fxRates[tx.currency] ?? 1), 0);

  const fmt = n => n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = limit ? Math.min((deposits / limit) * 100, 100) : 0;
  const over = limit != null && deposits > limit;

  return (
    <div className="card" style={{ padding: '16px 20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{
            fontSize: 12, fontWeight: 700, letterSpacing: '0.08em',
            padding: '3px 10px', borderRadius: 6,
            background: 'var(--up-soft)', color: 'var(--up)', border: '1px solid var(--accent)',
          }}>{type}</span>
          <span style={{ fontWeight: 600, fontSize: 13, color: 'var(--text)' }}>
            {t('ike_limit_title')} {year}
          </span>
        </div>
        <span className="mono" style={{ fontSize: 13, color: over ? 'var(--down)' : 'var(--text)' }}>
          <span className="privacy-blur">{fmt(deposits)} zł</span>{limit != null && <span style={{ color: 'var(--text-faint)' }}> / {fmt(limit)} zł</span>}
        </span>
      </div>
      {limit != null && (
        <div style={{ marginTop: 10, height: 8, borderRadius: 99, background: 'var(--panel-2)', overflow: 'hidden' }}>
          <div style={{
            width: `${pct}%`, height: '100%', borderRadius: 99,
            background: over ? 'var(--down)' : 'var(--accent)',
            transition: 'width 0.6s ease',
          }} />
        </div>
      )}
      <p style={{ fontSize: 12, color: over ? 'var(--down)' : 'var(--text-faint)', marginTop: 8, marginBottom: 0 }}>
        {t(over ? 'ike_limit_over' : manual != null ? 'ike_limit_manual' : none ? 'ike_limit_none' : 'ike_limit_note')}
        {selfLimit != null && ` ${t('ikze_self_note')} ${fmt(selfLimit)} zł.`}
      </p>
      {own && <Button size="sm" className="mt-3" onClick={() => setEditing(true)}>{t(manual != null ? 'ike_paid_edit' : 'ike_paid_add')}</Button>}
      {editing && <PaidInModal year={year} limit={limit} manual={manual} onClose={() => setEditing(false)} />}
    </div>
  );
}
