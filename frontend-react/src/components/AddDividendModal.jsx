import { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { useT } from '../context/LanguageContext';
import { getTaxRate, withholdingRate } from '../services/dividendService.js';
import { sharesHeldBefore } from '../utils/missingDividends.js';
import { useFundInfo } from '../hooks/useFundInfo.js';
import { tradeDateError } from '../utils/localDate.js';
import { TRADE_CURRENCIES } from '../utils/priceOnDate.js';
import { splitAdjusted } from '../utils/splits.js';
import { Button, Field, Input, Modal, SegmentedControl, Select } from './ui';

const EMPTY = { symbol: '', exDate: '', payDate: '', amount: '', currency: 'PLN', note: '', tax: '', toCash: true };

export default function AddDividendModal({ isOpen, onClose, onSave, initialData = null }) {
  const { portfolio, transactions = [], activePortfolio, displayCurrency = 'PLN' } = useApp();
  const t = useT();
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  // Podatek: dopóki użytkownik go nie wpisze, pole pokazuje szacunek.
  const [taxTouched, setTaxTouched] = useState(false);
  const [error, setError] = useState('');
  // Waluta pozycji — dywidenda z AAPL jest w $, nie w zł. Wcześniej okno
  // otwarte z Portfela zawsze proponowało PLN, więc 0,25 $ zapisywało się
  // jako 0,25 zł (czterokrotnie za mało po przeliczeniu).
  const currencyOf = sym => portfolio.find(p => p.symbol === sym)?.currency;

  useEffect(() => {
    if (isOpen) {
      setError('');
      setTaxTouched(false);
      setForm(initialData
        ? { symbol: initialData.symbol ?? '', exDate: initialData.exDate ?? '', payDate: initialData.payDate ?? '',
            amount: String(initialData.amount ?? ''),
            currency: initialData.currency ?? currencyOf(initialData.symbol) ?? displayCurrency, note: initialData.note ?? '',
            tax: '', toCash: true }
        : { ...EMPTY, currency: displayCurrency }
      );
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialData]);

  useFundInfo([form.symbol]);   // kraj funduszu → stawka podatku (withholdingRate)

  if (!isOpen) return null;

  // Edytowana dywidenda może dotyczyć spółki już sprzedanej — bez tego lista
  // jej nie zawierała i pole spółki wyglądało na puste.
  const symbols = [...new Set([...portfolio.map(p => p.symbol), form.symbol].filter(Boolean))].sort();
  const amount = parseFloat(form.amount);
  // Podatek i gotówka dotyczą nowej wypłaty — edycja zmienia tylko wpis w kalendarzu.
  const isNew = !initialData?.id;
  // Dywidenda należy się od akcji trzymanych w dniu odcięcia (dokupione później
  // nie dają wypłaty); bez historii — dzisiejsza pozycja.
  const exQty = form.symbol && form.exDate ? sharesHeldBefore(splitAdjusted(transactions), form.symbol, form.exDate) : 0;
  const shares = exQty > 0 ? exQty : (portfolio.find(p => p.symbol === form.symbol)?.qty ?? 0);
  // Szacunek podatku pobranego przez biuro: GPW 19% (IKE/IKZE 0), zagranica —
  // podatek u źródła kraju spółki. Bez tego dywidenda trafiała do gotówki brutto.
  const domestic = form.symbol?.includes('.WA') || form.currency === 'PLN';
  const rate = domestic
    ? getTaxRate(form.symbol, form.currency, activePortfolio?.accountType)
    : withholdingRate(form.symbol, form.currency);
  const taxEstimate = isNew && amount > 0 && shares > 0 ? Math.round(amount * shares * rate * 100) / 100 : null;
  const taxValue = taxTouched ? form.tax : (taxEstimate != null ? String(taxEstimate) : form.tax);
  const tax = parseFloat(taxValue);
  const valid = form.symbol && form.exDate && amount > 0 && !(tax < 0);

  function set(field, value) { setForm(prev => ({ ...prev, [field]: value })); }

  function pickSymbol(sym) {
    setForm(prev => ({ ...prev, symbol: sym, currency: currencyOf(sym) ?? prev.currency }));
  }

  // Czekamy na zapis: wcześniej okno zamykało się od razu, a odrzucony zapis
  // (np. w widoku „Wszystkie") kończył się niezłapanym błędem bez śladu.
  async function handleSave(e) {
    e?.preventDefault();
    if (!valid) return;
    // Nowa wypłata od razu zmienia gotówkę i historię — nie z przyszłą datą.
    const dateErr = isNew && tradeDateError(form.exDate);
    if (dateErr) { setError(t(dateErr)); return; }
    setSaving(true); setError('');
    try {
      await onSave({
        symbol: form.symbol, exDate: form.exDate,
        payDate: form.payDate || null,
        amount,
        currency: form.currency, note: form.note.trim(),
        ...(isNew && tax >= 0 ? { tax } : {}),
        ...(isNew && shares > 0 ? { qty: shares } : {}),
        ...(isNew ? { toCash: form.toCash } : {}),
      });
      onClose();
    } catch (err) {
      setError(err?.message || t('save_error'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      size="sm"
      title={initialData?.id ? t('edit_dividend_title') : t('add_dividend_title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" type="submit" form="add-dividend" disabled={!valid} loading={saving}>{t('save_btn')}</Button>
        </>
      }
    >
      <form id="add-dividend" onSubmit={handleSave} className="grid gap-3">
        <Field label={t('col_company')}>
          <Select value={form.symbol} onChange={e => pickSymbol(e.target.value)}>
            <option value="">—</option>
            {symbols.map(s => <option key={s} value={s}>{s}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('ex_date_label')}>
            <Input type="date" value={form.exDate} onChange={e => set('exDate', e.target.value)} />
          </Field>
          <Field label={t('pay_date_label')}>
            <Input type="date" value={form.payDate} onChange={e => set('payDate', e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-3">
          <Field label={t('amount_per_share')}>
            <Input type="number" min="0" step="0.0001" inputMode="decimal" placeholder="0.00" value={form.amount} onChange={e => set('amount', e.target.value)} />
          </Field>
          <Field label={t('currency_label')}>
            <Select value={form.currency} onChange={e => set('currency', e.target.value)}>
              {TRADE_CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
        </div>
        {isNew && (
          <>
            <Field label={t('div_tax_label')} hint={t('div_tax_hint')}>
              <Input type="number" min="0" step="any" inputMode="decimal" placeholder="0.00" suffix={form.currency} value={taxValue} onChange={e => { setTaxTouched(true); set('tax', e.target.value); }} />
            </Field>
            <Field label={t('div_payout')}>
              <SegmentedControl block aria-label={t('div_payout')} options={[{ value: 'cash', label: t('proceeds_to_cash') }, { value: 'out', label: t('proceeds_out') }]} value={form.toCash ? 'cash' : 'out'} onChange={v => set('toCash', v === 'cash')} />
            </Field>
          </>
        )}
        <Field label={t('note_label')}>
          <Input type="text" maxLength={120} placeholder={t('dividend_note_ph')} value={form.note} onChange={e => set('note', e.target.value)} />
        </Field>
        {error && <p role="alert" className="text-small text-down">{error}</p>}
      </form>
    </Modal>
  );
}
