import { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { useT } from '../../context/LanguageContext';
import { redeemAmount } from '../../services/bondService.js';
import { localDate } from '../../utils/localDate.js';
import { Button, Field, Input, Modal } from '../../components/ui';

// Wykup obligacji (albo jej części): kwota na konto podpowiedziana z wyceny,
// do poprawienia według wyciągu. Obligacja zostaje w historii majątku.
export default function RedeemBondModal({ bond, indexes, onClose }) {
  const t = useT();
  const { redeemBond } = useApp();
  const today = localDate();
  const suggest = (count, date) => (redeemAmount(bond, indexes, date) / bond.count * (Number(count) || 0)).toFixed(2);
  const [f, setF] = useState(() => {
    const date = bond.v.maturityDate < today ? bond.v.maturityDate : today;
    return { count: String(bond.count), date, amount: suggest(bond.count, date), touched: false, book: true };
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Kwota liczy się od nowa, dopóki nie wpisano własnej.
  const set = patch => setF(prev => {
    const next = { ...prev, ...patch };
    return next.touched || !next.date ? next : { ...next, amount: suggest(next.count, next.date) };
  });

  async function save() {
    const count = Number(f.count), amount = parseFloat(f.amount);
    if (!Number.isInteger(count) || count < 1 || count > bond.count) { setError(t('rdm_err_count').replace('{n}', bond.count)); return; }
    if (!(f.date >= bond.purchaseDate && f.date <= today)) { setError(t('rdm_err_date')); return; }
    if (!(amount > 0)) { setError(t('rdm_err_amount')); return; }
    setSaving(true); setError('');
    try {
      await redeemBond(bond.id, { count, date: f.date, amount, book: f.book, note: t('rdm_note').replace('{name}', bond.name).replace('{n}', count) });
      onClose();
    } catch (e) { setError(e.message || t('save_error')); setSaving(false); }
  }

  return (
    <Modal
      size="sm" title={t('rdm_title').replace('{name}', bond.name)} description={t('rdm_desc')} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>{t('cancel')}</Button><Button variant="primary" loading={saving} onClick={save}>{t('rdm_btn')}</Button></>}
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); save(); }}>
        <Field label={t('bond_count')}>
          <Input type="number" min="1" max={bond.count} step="1" inputMode="numeric" value={f.count} onChange={e => set({ count: e.target.value })} />
        </Field>
        <Field label={t('rdm_date')}>
          <Input type="date" min={bond.purchaseDate} max={today} value={f.date} onChange={e => set({ date: e.target.value })} />
        </Field>
        <Field label={t('rdm_amount')} hint={t('rdm_amount_hint')} className="sm:col-span-2">
          <Input type="number" min="0" step="0.01" inputMode="decimal" suffix="zł" value={f.amount} onChange={e => set({ amount: e.target.value, touched: true })} />
        </Field>
        <label className="flex cursor-pointer items-start gap-3 sm:col-span-2">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={f.book} onChange={e => set({ book: e.target.checked })} />
          <span className="text-ui text-fg">{t('rdm_book')}</span>
        </label>
        {error && <p role="alert" className="text-small text-down sm:col-span-2">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
