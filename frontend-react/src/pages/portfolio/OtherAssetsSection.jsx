import { formatDate } from '../../utils/format.js';
import { useState } from 'react';
import { Home, Gem, Landmark, Car, Package, CandlestickChart, CircleCheck, PiggyBank, Plus, Pencil, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import { usePrivacy } from '../../context/PrivacyContext';
import ConfirmModal from '../../components/ConfirmModal';
import { Button, Card, Field, IconButton, Input, Modal, Select, Table } from '../../components/ui';
import { defaultMultiplier, futureValue } from '../../utils/futures.js';
import { pensionStats } from '../../utils/pension.js';
import { historyOf, recordValue } from '../../utils/assetHistory.js';
import { localDate } from '../../utils/localDate.js';

// Nieruchomości, lokaty, złoto, pojazdy — wyceniane ręcznie.

function getAssetCategories(t) {
  return {
    real_estate: { label: t('asset_cat_real_estate'), icon: Home },
    metals:      { label: t('asset_cat_metals'), icon: Gem },
    savings:     { label: t('asset_cat_savings'), icon: Landmark },
    ppk:         { label: t('asset_cat_ppk'), icon: PiggyBank },
    ppe:         { label: t('asset_cat_ppe'), icon: PiggyBank },
    vehicle:     { label: t('asset_cat_vehicle'), icon: Car },
    futures:     { label: t('asset_cat_futures'), icon: CandlestickChart },
    other:       { label: t('asset_cat_other'), icon: Package },
  };
}
const CURRENCIES = ['PLN', 'USD', 'EUR', 'GBP'];

function OtherAssetModal({ initial, onSave, onClose }) {
  const t = useT();
  const { locale } = useLanguage();
  const categories = getAssetCategories(t);
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState(initial?.category ?? 'other');
  const [value, setValue] = useState(initial?.principal ?? initial?.margin ?? initial?.value ?? '');
  const fut = initial?.future;
  const [code, setCode] = useState(fut?.code ?? '');
  const [side, setSide] = useState(fut?.side ?? 'long');
  const [contracts, setContracts] = useState(fut?.contracts ?? '');
  const [multiplier, setMultiplier] = useState(fut?.multiplier ?? '');
  const [entryPrice, setEntryPrice] = useState(fut?.entryPrice ?? '');
  const isFuture = category === 'futures';
  const [pension, setPension] = useState({ own: '', employer: '', state: '', ...initial?.pension });
  const pensionKeys = category === 'ppk' ? ['own', 'employer', 'state'] : category === 'ppe' ? ['own', 'employer'] : null;
  const dep = initial?.deposit;
  const [mode, setMode] = useState(dep?.kind ?? 'manual');
  const [rate, setRate] = useState(dep?.rate ?? '');
  const [startDate, setStartDate] = useState(dep?.startDate ?? localDate());
  const [endDate, setEndDate] = useState(dep?.endDate ?? '');
  const [belka, setBelka] = useState(dep?.belka !== false);
  const isDeposit = category === 'savings' && mode !== 'manual';
  // Wartości wpisane wcześniej; lokaty i kontrakty wyceniają się same.
  const manual = !isDeposit && !isFuture;
  const [history, setHistory] = useState(() => (initial && !dep && !fut ? historyOf(initial) : []));
  const [valueDate, setValueDate] = useState(localDate());
  const [currency, setCurrency] = useState(initial?.currency ?? 'PLN');
  const [note, setNote] = useState(initial?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSave() {
    if (!name.trim()) { setError(t('enter_name')); return; }
    const v = parseFloat(value);
    if (isNaN(v) || v < 0) { setError(t('enter_value_err')); return; }
    let deposit;
    if (isDeposit) {
      const r = parseFloat(rate);
      if (isNaN(r) || r <= 0) { setError(t('dep_err_rate')); return; }
      if (!startDate || (mode === 'term' && (!endDate || endDate <= startDate))) { setError(t('dep_err_dates')); return; }
      deposit = { kind: mode, rate: r, startDate, ...(mode === 'term' ? { endDate } : {}), belka };
    }
    let future;
    if (isFuture) {
      const c = parseFloat(contracts), e = parseFloat(entryPrice);
      const m = parseFloat(multiplier) || defaultMultiplier(code);
      if (!code.trim() || !(c > 0) || !(e > 0)) { setError(t('fut_err')); return; }
      future = { code: code.trim().toUpperCase(), side, contracts: c, multiplier: m, entryPrice: e };
    }
    if (manual && !(valueDate && valueDate <= localDate())) { setError(t('ah_err_date')); return; }
    const sums = pensionKeys ? Object.fromEntries(pensionKeys.map(k => [k, parseFloat(pension[k]) || 0])) : undefined;
    setSaving(true);
    try {
      await onSave({ name: name.trim(), category, value: v, currency, note: note.trim(), deposit, future,
        pension: sums, history: undefined,
        ...(manual ? recordValue({ ...initial, history }, { value: v, pension: sums, date: valueDate }) : {}) });
      onClose();
    } catch (e) {
      setError(e.message || t('save_error'));
    } finally { setSaving(false); }
  }

  return (
    <Modal
      size="sm"
      title={initial ? t('asset_edit_title') : t('asset_add_title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" loading={saving} onClick={handleSave}>{t('save_btn')}</Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={e => { e.preventDefault(); handleSave(); }}>
        <Field label={t('asset_name_label')}>
          <Input placeholder={t('pf_asset_name_ph')} value={name} onChange={e => setName(e.target.value)} />
        </Field>
        <Field label={t('asset_category_label')}>
          <Select value={category} onChange={e => setCategory(e.target.value)}>
            {Object.entries(categories).map(([k, { label }]) => <option key={k} value={k}>{label}</option>)}
          </Select>
        </Field>
        {category === 'savings' && (
          <Field label={t('dep_mode_label')}>
            <Select value={mode} onChange={e => setMode(e.target.value)}>
              <option value="term">{t('dep_mode_term')}</option>
              <option value="savings">{t('dep_mode_savings')}</option>
              <option value="manual">{t('dep_mode_manual')}</option>
            </Select>
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={isDeposit ? t('dep_amount_label') : isFuture ? t('fut_margin_label') : pensionKeys ? t('ppk_value_label') : t('asset_value_label')}>
            <Input type="number" min="0" step="any" inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} />
          </Field>
          <Field label={t('currency_label')}>
            <Select value={currency} onChange={e => setCurrency(e.target.value)}>
              {CURRENCIES.map(c => <option key={c}>{c}</option>)}
            </Select>
          </Field>
        </div>
        {pensionKeys && (
          <div className="grid gap-4 sm:grid-cols-2">
            {pensionKeys.map(k => (
              <Field key={k} label={t(`ppk_${k}`)}>
                <Input type="number" min="0" step="any" inputMode="decimal" value={pension[k]} onChange={e => setPension(p => ({ ...p, [k]: e.target.value }))} />
              </Field>
            ))}
            <p className="text-small text-faint sm:col-span-2">{t(`${category}_hint`)}</p>
          </div>
        )}
        {manual && (
          <Field label={t('ah_date')} hint={t(initial ? 'ah_hint_edit' : 'ah_hint')}>
            <Input type="date" max={localDate()} value={valueDate} onChange={e => setValueDate(e.target.value)} />
          </Field>
        )}
        {manual && history.length > 1 && (
          <details className="rounded-card-sm border border-line px-3 py-2">
            <summary className="cursor-pointer text-small font-semibold text-fg">{t('ah_list').replace('{n}', history.length)}</summary>
            <ul className="mt-2 max-h-48 divide-y divide-line overflow-y-auto">
              {[...history].reverse().map((h, i) => (
                <li key={h.date} className="flex items-center gap-3 py-1 text-ui">
                  <span className="flex-1 text-dim">{formatDate(h.date, locale)}</span>
                  <span className="tabular-nums text-fg">{h.value.toLocaleString(locale)} {currency}</span>
                  {/* Ostatni wpis to obecna wartość — zmienia się ją polem wyżej. */}
                  {i > 0 ? <IconButton icon={Trash2} size="sm" label={`${t('delete_btn')}: ${formatDate(h.date, locale)}`} onClick={() => setHistory(prev => prev.filter(x => x.date !== h.date))} /> : <span className="w-8" />}
                </li>
              ))}
            </ul>
          </details>
        )}
        {isFuture && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('fut_code_label')} hint={t('fut_code_hint')} className="sm:col-span-2">
              <Input placeholder="FW20H2720" value={code} onChange={e => setCode(e.target.value)} />
            </Field>
            <Field label={t('fut_side_label')}>
              <Select value={side} onChange={e => setSide(e.target.value)}>
                <option value="long">{t('fut_long')}</option>
                <option value="short">{t('fut_short')}</option>
              </Select>
            </Field>
            <Field label={t('fut_contracts_label')}>
              <Input type="number" min="0" step="1" inputMode="numeric" value={contracts} onChange={e => setContracts(e.target.value)} />
            </Field>
            <Field label={t('fut_entry_label')}>
              <Input type="number" min="0" step="any" inputMode="decimal" value={entryPrice} onChange={e => setEntryPrice(e.target.value)} />
            </Field>
            <Field label={t('fut_multiplier_label')}>
              <Input type="number" min="0" step="any" inputMode="decimal" placeholder={String(defaultMultiplier(code))} value={multiplier} onChange={e => setMultiplier(e.target.value)} />
            </Field>
            <p className="text-small text-faint sm:col-span-2">{t('fut_auto_hint')}</p>
          </div>
        )}
        {isDeposit && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('dep_rate_label')}>
              <Input type="number" min="0" step="0.01" inputMode="decimal" suffix="%" value={rate} onChange={e => setRate(e.target.value)} />
            </Field>
            <Field label={t('dep_start_label')}>
              <Input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} />
            </Field>
            {mode === 'term' && (
              <Field label={t('dep_end_label')}>
                <Input type="date" value={endDate} min={startDate} onChange={e => setEndDate(e.target.value)} />
              </Field>
            )}
            <label className="flex cursor-pointer items-start gap-3 self-end pb-2">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={belka} onChange={e => setBelka(e.target.checked)} />
              <span className="text-ui text-fg">{t('dep_belka')}</span>
            </label>
            <p className="text-small text-faint sm:col-span-2">{t('dep_auto_hint')}</p>
          </div>
        )}
        <Field label={t('note_optional')}>
          <Input value={note} onChange={e => setNote(e.target.value)} placeholder={t('asset_note_placeholder')} />
        </Field>
        {error && <p role="alert" className="text-small text-down">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function CloseFutureModal({ asset, onSave, onClose }) {
  const t = useT();
  const { locale } = useLanguage();
  const [price, setPrice] = useState(asset.futurePrice ?? '');
  const [date, setDate] = useState(localDate());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const p = parseFloat(price);
  const res = p > 0 ? futureValue(asset.margin ?? asset.value, asset.future, p) : null;
  const money = n => `${n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${asset.currency}`;

  async function save() {
    if (!(p > 0) || !date) { setError(t('err_enter_price_short')); return; }
    setSaving(true);
    try { await onSave(p, date); onClose(); }
    catch (e) { setError(e.message || t('save_error')); }
    finally { setSaving(false); }
  }

  return (
    <Modal size="sm" title={t('fut_close_title').replace('{name}', asset.name)} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>{t('cancel')}</Button><Button variant="primary" loading={saving} onClick={save}>{t('fut_close_btn')}</Button></>}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); save(); }}>
        <Field label={t('fut_close_price')}>
          <Input type="number" min="0" step="any" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} />
        </Field>
        <Field label={t('col_date')}>
          <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
        </Field>
        {res && (
          <dl className="grid gap-1 text-ui sm:col-span-2">
            <div className="flex justify-between"><dt className="text-dim">{t('fut_close_result')}</dt><dd className={`font-semibold ${res.pl >= 0 ? 'text-up' : 'text-down'}`}>{res.pl >= 0 ? '+' : ''}{money(res.pl)}</dd></div>
            <div className="flex justify-between"><dt className="text-dim">{t('fut_close_to_cash')}</dt><dd className="font-semibold text-fg">{money(res.value)}</dd></div>
          </dl>
        )}
        <p className="text-small text-faint sm:col-span-2">{t('fut_close_hint')}</p>
        {error && <p role="alert" className="text-small text-down sm:col-span-2">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export default function OtherAssetsSection() {
  const { otherAssets, addOtherAsset, editOtherAsset, deleteOtherAsset, closeFuture, fxRates, displayCurrency, canWrite } = useApp();
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const categories = getAssetCategories(t);
  const [showModal, setShowModal] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);
  const [closeTarget, setCloseTarget] = useState(null);

  const fx = fxRates[displayCurrency] ?? 1;
  const currLabel = displayCurrency === 'PLN' ? 'zł' : displayCurrency;
  const totalPLN = otherAssets.reduce((s, a) => s + (a.value || 0) * (fxRates[a.currency] ?? 1), 0);
  const fmtLocal = n => n.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const fmtLocal2 = n => n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const blur = isPrivate ? 'privacy-blur' : undefined;
  const depositInfo = a => {
    if (a.matured) return t('dep_matured');
    const rate = a.deposit.rate.toLocaleString(locale);
    return a.deposit.kind === 'savings'
      ? t('dep_info_savings').replace('{rate}', rate)
      : t('dep_info_term').replace('{rate}', rate).replace('{date}', formatDate(a.deposit.endDate, locale));
  };

  const signed = (n, a) => `${n > 0 ? '+' : ''}${fmtLocal(n)} ${a.currency}`;
  const pensionLines = a => {
    const s = a.pension && pensionStats(a);
    if (!s) return null;
    return (
      <span className="block text-tiny text-faint">
        <span className={`block ${s.gain >= 0 ? 'text-up' : 'text-down'}`}>{t('ppk_gain').replace('{amount}', signed(s.gain, a))}</span>
        {a.pension.own > 0 && <span className="block">{t('ppk_vs_own').replace('{amount}', signed(s.vsOwn, a))}</span>}
        {s.refund != null && <span className="block" title={t('ppk_refund_note')}>{t('ppk_refund').replace('{amount}', `${fmtLocal(s.refund)} ${a.currency}`)}</span>}
      </span>
    );
  };

  const openAdd = () => { setEditTarget(null); setShowModal(true); };

  const modals = (
    <>
      {showModal && (
        <OtherAssetModal
          initial={editTarget}
          onSave={async data => {
            if (editTarget) await editOtherAsset(editTarget.id, data);
            else await addOtherAsset(data);
          }}
          onClose={() => { setShowModal(false); setEditTarget(null); }}
        />
      )}
      {closeTarget && (
        <CloseFutureModal
          asset={closeTarget}
          onSave={(price, date) => closeFuture(closeTarget.id, price, date)}
          onClose={() => setCloseTarget(null)}
        />
      )}
      {confirmDel && (
        <ConfirmModal
          message={t('pf_delete_confirm').replace('{name}', confirmDel.name)}
          onConfirm={() => { const a = confirmDel; setConfirmDel(null); deleteOtherAsset(a.id); }}
          onCancel={() => setConfirmDel(null)}
        />
      )}
    </>
  );

  if (!otherAssets.length) {
    return (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-card-title text-fg">{t('other_assets')}</p>
            <p className="mt-0.5 text-small text-faint">{t('real_estate_hint')}</p>
          </div>
          {canWrite && <Button variant="primary" size="sm" icon={Plus} onClick={openAdd}>{t('add')}</Button>}
        </div>
        {modals}
      </Card>
    );
  }

  const nameCell = a => {
    const Icon = (categories[a.category] ?? categories.other).icon;
    return (
      <span className="inline-flex items-center gap-2">
        <Icon size={15} aria-hidden className="shrink-0 text-dim" />
        <span>
          <span className="block font-semibold text-fg">{a.name}</span>
          {a.deposit && <span className={`block text-tiny ${a.matured ? 'text-warn' : 'text-faint'}`}>{depositInfo(a)}</span>}
          {a.future && (
            <span className="block text-tiny text-faint">
              {t(a.future.side === 'short' ? 'fut_short' : 'fut_long')} {a.future.contracts} × {a.future.code} @ {a.future.entryPrice.toLocaleString(locale)}
              {a.futurePrice != null ? ` · ${t('fut_now')} ${a.futurePrice.toLocaleString(locale)}` : ` · ${t('fut_no_quote')}`}
            </span>
          )}
        </span>
      </span>
    );
  };
  // Pod wartością: odsetki lokaty, wynik kontraktu, zysk i zwrot z PPK.
  const extraLines = a => (
    <>
      {a.deposit && a.interest > 0 && <span className="block text-tiny text-up">{t('dep_interest').replace('{amount}', fmtLocal2(a.interest))}</span>}
      {pensionLines(a)}
      {a.future && a.pl != null && <span className={`block text-tiny ${a.pl >= 0 ? 'text-up' : 'text-down'}`}>{t('fut_pl').replace('{amount}', `${a.pl >= 0 ? '+' : ''}${fmtLocal2(a.pl)}`)}</span>}
    </>
  );
  const inDisplay = a => `${fmtLocal(((a.value || 0) * (fxRates[a.currency] ?? 1)) / fx)} ${currLabel}`;
  const actions = a => (
    <span className="inline-flex gap-1">
      {a.future && <IconButton icon={CircleCheck} size="sm" label={`${t('fut_close_btn')}: ${a.name}`} onClick={() => setCloseTarget(a)} />}
      <IconButton icon={Pencil} size="sm" label={`${t('edit')}: ${a.name}`} onClick={() => { setEditTarget(a); setShowModal(true); }} />
      <IconButton icon={Trash2} size="sm" label={`${t('delete_btn')}: ${a.name}`} onClick={() => setConfirmDel(a)} />
    </span>
  );
  const mobileRow = a => (
    <div className="grid gap-1">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 text-[15px]">{nameCell(a)}</span>
        <span className={`shrink-0 text-right text-[15px] font-semibold tabular-nums text-fg ${blur ?? ''}`}>
          {inDisplay(a)}
          {a.currency !== displayCurrency && <span className="block text-tiny font-normal text-faint">{fmtLocal(a.value)} {a.currency}</span>}
        </span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <span className="min-w-0 text-small text-dim">
          <span className={`block ${blur ?? ''}`}>{extraLines(a)}</span>
          <span className="block text-tiny text-faint">{(categories[a.category] ?? categories.other).label} · {formatDate(a.updatedAt, locale)}</span>
          {a.note && <span className="block text-tiny text-faint">{a.note}</span>}
        </span>
        {canWrite && actions(a)}
      </div>
    </div>
  );

  const columns = [
    { key: 'name', header: t('col_name'), mobile: 'title', render: nameCell },
    { key: 'category', header: t('col_category'), render: a => <span className="text-small text-dim">{(categories[a.category] ?? categories.other).label}</span> },
    { key: 'value', header: t('col_value'), align: 'right', render: a => <span className={blur}>{fmtLocal(a.value)} {a.currency}{extraLines(a)}</span> },
    { key: 'approx', header: `${t('col_value')} (${currLabel})`, align: 'right', mobile: 'aside', render: a => <span className={blur}>{inDisplay(a)}</span> },
    { key: 'note', header: t('col_note'), render: a => <span className="text-tiny text-faint">{a.note || '—'}</span> },
    { key: 'updatedAt', header: t('col_last_updated'), render: a => <span className="text-tiny text-faint">{formatDate(a.updatedAt, locale)}</span> },
  ];
  if (canWrite) columns.push({ key: 'actions', header: '', align: 'right', render: actions });

  return (
    <Card collapsible collapseKey="other_assets"
      title={
        <span>
          {t('other_assets')}
          {totalPLN > 0 && <span className={`ml-2.5 text-small font-normal text-faint ${blur ?? ''}`}>{fmtLocal(totalPLN / fx)} {currLabel} {t('total_approx')}</span>}
        </span>
      }
      actions={canWrite && <Button size="sm" icon={Plus} onClick={openAdd}>{t('add')}</Button>}
    >
      <Table columns={columns} rows={otherAssets} rowKey={a => a.id} mobileRow={mobileRow} foldId="other_assets" />
      {otherAssets.some(a => a.category === 'ppk' && a.pension) && <p className="px-4 pb-3.5 pt-2.5 text-tiny text-faint">{t('ppk_refund_note')}</p>}
      {modals}
    </Card>
  );
}
