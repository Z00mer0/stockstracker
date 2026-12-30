import { formatDate } from '../../utils/format.js';
import { useEffect, useState } from 'react';
import { useLanguage, useT } from '../../context/LanguageContext';
import { Button, Field, Input, Modal, Select } from '../../components/ui';
import { localDate, tradeDateError } from '../../utils/localDate.js';

// Fundusz inwestycyjny (TFI): wybór po nazwie z listy Bankiera, wycena
// jednostki pobierana codziennie przez /api/quotes (kod np. PCS61.TFI).

export default function AddFundModal({ onSave, onClose }) {
  const t = useT();
  const { locale } = useLanguage();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);   // null — jeszcze nie szukano
  const [searching, setSearching] = useState(false);
  const [fund, setFund] = useState(null);         // { symbol, name, price, currency, date }
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState('PLN');
  const [date, setDate] = useState(localDate());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (fund || query.trim().length < 3) { setResults(null); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await fetch(`/api/search?type=fund&q=${encodeURIComponent(query.trim())}`, { signal: AbortSignal.timeout(12000) });
        const found = (await r.json())?.results ?? [];
        if (!cancelled) setResults(found);
      } catch { if (!cancelled) setResults([]); }
      if (!cancelled) setSearching(false);
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); setSearching(false); };
  }, [query, fund]);

  function pick(f) {
    setFund(f); setCurrency(f.currency); setError('');
    if (!price) setPrice(String(f.price));
  }

  async function handleSave() {
    if (!fund) { setError(t('fund_err_pick')); return; }
    const q = parseFloat(qty), p = parseFloat(price);
    if (isNaN(q) || q <= 0) { setError(t('err_enter_qty_short')); return; }
    if (isNaN(p) || p <= 0) { setError(t('err_enter_price_short')); return; }
    const dateErr = tradeDateError(date);
    if (dateErr) { setError(t(dateErr)); return; }
    setSaving(true); setError('');
    try {
      await onSave({ symbol: fund.symbol, qty: q, price: p, currency, date, note: fund.name, assetType: 'fund', name: fund.name });
      onClose();
    } catch (e) {
      setError(e.message || t('save_error'));
    } finally { setSaving(false); }
  }

  return (
    <Modal
      size="sm"
      title={t('fund_title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" loading={saving} onClick={handleSave}>{t('add')}</Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={e => { e.preventDefault(); handleSave(); }}>
        {fund ? (
          <div className="flex items-start justify-between gap-3 rounded-card-sm bg-panel-2 px-3 py-2">
            <span className="min-w-0">
              <span className="block text-ui font-semibold text-fg">{fund.name}</span>
              <span className="block text-small text-faint">
                {fund.symbol} · {t('fund_found').replace('{price}', fund.price.toLocaleString(locale, { maximumFractionDigits: 4 })).replace('{date}', formatDate(fund.date, locale))}
              </span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => { setFund(null); if (price === String(fund.price)) setPrice(''); }}>{t('fund_change')}</Button>
          </div>
        ) : (
          <div>
            <Field label={t('fund_search_label')} hint={t('fund_search_hint')}>
              <Input autoFocus placeholder={t('fund_name_ph')} value={query} onChange={e => setQuery(e.target.value)} />
            </Field>
            {searching && <p className="mt-2 text-small text-faint">{t('loading')}</p>}
            {!searching && results?.length === 0 && <p className="mt-2 text-small text-warn">{t('fund_missing')}</p>}
            {!searching && results?.length > 0 && (
              <ul className="mt-2 max-h-64 overflow-y-auto rounded-card-sm border border-line">
                {results.map(f => (
                  <li key={f.symbol}>
                    <button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-panel-2" onClick={() => pick(f)}>
                      <span className="min-w-0 text-ui text-fg">{f.name}</span>
                      <span className="shrink-0 text-small text-dim">{f.price.toLocaleString(locale, { maximumFractionDigits: 2 })} {f.currency}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('fund_units_label')}>
            <Input type="number" min="0" step="any" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} />
          </Field>
          <Field label={t('fund_price_label')}>
            <Input type="number" min="0" step="any" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} />
          </Field>
          <Field label={t('currency_label')}>
            <Select value={currency} onChange={e => setCurrency(e.target.value)}>
              {['PLN', 'USD', 'EUR'].map(c => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label={t('buy_date_label')}>
            <Input type="date" max={localDate()} value={date} onChange={e => setDate(e.target.value)} />
          </Field>
        </div>
        {error && <p role="alert" className="text-small text-down">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
