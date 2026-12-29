import { formatDate } from '../../utils/format.js';
import { useEffect, useMemo, useState } from 'react';
import { Banknote, Undo2, Plus, Pencil, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import { usePrivacy } from '../../context/PrivacyContext';
import { fetchBondIndexes, valueBond, defaultEarlyFee, BOND_TYPES, NBP_RATES } from '../../services/bondService';
import RedeemBondModal from './RedeemBondModal.jsx';
import ConfirmModal from '../../components/ConfirmModal';
import { Badge, Button, Card, Field, IconButton, Input, Modal, Select, Table, useToast } from '../../components/ui';
import { localDate } from '../../utils/localDate.js';

// Obligacje skarbowe (wycena z odsetek, inflacji i stopy NBP) i korporacyjne
// (kurs i oprocentowanie wpisywane ręcznie).
const COUPONS = [[1, 'bond_coupon_1'], [2, 'bond_coupon_2'], [4, 'bond_coupon_4'], [12, 'bond_coupon_12']];
const num = v => (v === '' || v == null ? null : parseFloat(v));

function BondModal({ initial, onSave, onClose }) {
  const t = useT();
  const eg = v => t('pf_eg').replace('{v}', v);
  const [f, setF] = useState(() => ({
    type: 'EDO', name: '', purchaseDate: localDate(), count: '', firstYearRate: '', margin: '', earlyFee: '', taxFree: false,
    nominal: 1000, maturityDate: '', couponsPerYear: 2, buyPrice: 100, price: 100,
    ...Object.fromEntries(Object.entries(initial ?? {}).filter(([, v]) => v != null)),
  }));
  const set = key => e => setF(prev => ({ ...prev, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const corp = f.type === 'CORP';
  const spec = BOND_TYPES[f.type];

  async function handleSave() {
    const count = parseInt(f.count, 10);
    if (!f.name.trim()) { setError(t('enter_name')); return; }
    if (!(count >= 1)) { setError(t('bond_count_err')); return; }
    if (corp && !(f.maturityDate > f.purchaseDate && num(f.nominal) > 0 && num(f.price) > 0)) { setError(t('bond_corp_err')); return; }
    const base = { type: f.type, name: f.name.trim(), purchaseDate: f.purchaseDate, count, firstYearRate: num(f.firstYearRate) ?? 0, taxFree: !!f.taxFree };
    setSaving(true);
    try {
      await onSave(corp
        ? { ...base, nominal: num(f.nominal), maturityDate: f.maturityDate, couponsPerYear: Number(f.couponsPerYear), buyPrice: num(f.buyPrice) ?? 100, price: num(f.price) }
        : { ...base, margin: spec.index ? num(f.margin) ?? 0 : 0, earlyFee: num(f.earlyFee) });
      onClose();
    } catch (e) {
      setError(e.message || t('save_error'));
    } finally { setSaving(false); }
  }

  const number = (key, label, props) => (
    <Field label={t(label)}>
      <Input type="number" min="0" step="0.01" inputMode="decimal" value={f[key]} onChange={set(key)} {...props} />
    </Field>
  );
  return (
    <Modal
      size="sm"
      title={initial ? t('bond_edit_title') : t('bond_add_title')}
      description={t(corp ? 'bond_corp_hint' : 'bond_modal_hint')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" loading={saving} onClick={handleSave}>{t('save_btn')}</Button>
        </>
      }
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); handleSave(); }}>
        <Field label={t('bond_type')} className="sm:col-span-2">
          <Select value={f.type} onChange={set('type')}>
            {[...Object.keys(BOND_TYPES), 'CORP'].map(k => <option key={k} value={k}>{t(`bond_opt_${k}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('bond_series')}>
          <Input placeholder={corp ? eg('KRU0628') : t('bond_series_ph')} value={f.name} onChange={set('name')} />
        </Field>
        {number('count', 'bond_count', { min: 1, step: 1, inputMode: 'numeric', placeholder: eg('50') })}
        <Field label={t('bond_purchase_date')}>
          <Input type="date" value={f.purchaseDate} onChange={set('purchaseDate')} />
        </Field>
        {corp ? (
          <>
            <Field label={t('bond_maturity')}>
              <Input type="date" min={f.purchaseDate} value={f.maturityDate} onChange={set('maturityDate')} />
            </Field>
            {number('nominal', 'bond_nominal', { suffix: 'zł' })}
            {number('firstYearRate', 'bond_rate_now', { suffix: '%', placeholder: eg('8.50') })}
            <Field label={t('bond_coupons')}>
              <Select value={f.couponsPerYear} onChange={set('couponsPerYear')}>
                {COUPONS.map(([v, label]) => <option key={v} value={v}>{t(label)}</option>)}
              </Select>
            </Field>
            {number('buyPrice', 'bond_buy_price', { suffix: '%' })}
            {number('price', 'bond_price_now', { suffix: '%' })}
          </>
        ) : (
          <>
            {number('firstYearRate', spec.period === 1 ? 'bond_first_rate_month' : spec.index ? 'bond_first_rate' : 'bond_fixed_rate', { suffix: '%', placeholder: eg('5.35') })}
            {spec.index && number('margin', 'bond_margin', { suffix: '%', placeholder: eg('2.00') })}
            {spec.fees && number('earlyFee', 'bond_early_fee', { suffix: 'zł', placeholder: String(defaultEarlyFee(f.type, f.purchaseDate)) })}
          </>
        )}
        <label className="flex cursor-pointer items-start gap-3 self-end pb-2">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={f.taxFree} onChange={set('taxFree')} />
          <span className="text-ui text-fg">{t('bond_tax_free')}</span>
        </label>
        {error && <p role="alert" className="text-small text-down sm:col-span-2">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export default function BondsSection() {
  const { bonds, addBond, editBond, deleteBond, reopenBond, canWrite } = useApp();
  const { showToast } = useToast();
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const [indexes, setIndexes] = useState({ cpi: new Map(), nbp: NBP_RATES });
  const [showModal, setShowModal] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);
  const [redeem, setRedeem] = useState(null);

  useEffect(() => {
    if (bonds.length) fetchBondIndexes(bonds).then(setIndexes);
  }, [bonds]);

  const closed = bonds.filter(b => b.closed).sort((a, b) => b.closed.date.localeCompare(a.closed.date));
  const valued = useMemo(
    () => bonds.filter(b => !b.closed).map(b => ({ ...b, v: valueBond(b, indexes) })),
    [bonds, indexes],
  );
  const totalValue = valued.reduce((s, b) => s + b.v.totalValue, 0);

  const fmt = n => n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtPct = r => (r * 100).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
  const blur = isPrivate ? 'privacy-blur' : undefined;
  const openAdd = () => { setEditTarget(null); setShowModal(true); };

  const modals = (
    <>
      {showModal && (
        <BondModal
          initial={editTarget}
          onSave={async data => {
            if (editTarget) await editBond(editTarget.id, data);
            else await addBond(data);
          }}
          onClose={() => { setShowModal(false); setEditTarget(null); }}
        />
      )}
      {redeem && <RedeemBondModal bond={redeem} indexes={indexes} onClose={() => setRedeem(null)} />}
      {confirmDel && (
        <ConfirmModal
          message={t('pf_delete_confirm').replace('{name}', confirmDel.name)}
          detail={t(confirmDel.closed ? 'bond_delete_closed' : 'bond_delete_detail')}
          onConfirm={() => { const b = confirmDel; setConfirmDel(null); deleteBond(b.id); }}
          onCancel={() => setConfirmDel(null)}
        />
      )}
    </>
  );

  if (!bonds.length) {
    return (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-card-title text-fg">{t('bonds_title')}</p>
            <p className="mt-0.5 text-small text-faint">{t('bonds_hint')}</p>
          </div>
          {canWrite && <Button variant="primary" size="sm" icon={Plus} onClick={openAdd}>{t('add')}</Button>}
        </div>
        {modals}
      </Card>
    );
  }

  const typeLabel = b => (b.type === 'CORP' ? t('bond_corp_short') : `${b.type} · ${BOND_TYPES[b.type]?.term ?? '—'}`);
  const title = b => (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold text-fg">
      {b.name}
      {b.v.matured && <Badge tone="warn">{t('bond_matured')}</Badge>}
      {b.v.estimated && <Badge tone="neutral">{t('bond_estimated')}</Badge>}
    </span>
  );
  const plLine = b => (b.v.plTotal ? (
    <span className={`block text-tiny font-normal ${b.v.plTotal > 0 ? 'text-up' : 'text-down'}`}>{t('bond_price_pl').replace('{amount}', `${b.v.plTotal > 0 ? '+' : ''}${fmt(b.v.plTotal)}`)}</span>
  ) : null);
  const actions = b => (
    <span className="inline-flex gap-1">
      <IconButton icon={Banknote} size="sm" label={`${t('rdm_btn')}: ${b.name}`} onClick={() => setRedeem(b)} />
      <IconButton icon={Pencil} size="sm" label={`${t('edit')}: ${b.name}`} onClick={() => { setEditTarget(b); setShowModal(true); }} />
      <IconButton icon={Trash2} size="sm" label={`${t('delete_btn')}: ${b.name}`} onClick={() => setConfirmDel(b)} />
    </span>
  );
  const redeemTitle = b => t('bond_redeem_breakdown').replace('{fee}', fmt(b.v.feeTotal)).replace('{tax}', fmt(b.v.taxTotal));

  const mobileRow = b => (
    <div className="grid gap-1">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 text-[15px]">{title(b)}</span>
        <span className={`shrink-0 text-right text-[15px] font-semibold tabular-nums text-fg ${blur ?? ''}`}>{fmt(b.v.totalValue)} zł{plLine(b)}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <span className="min-w-0 text-small text-dim">
          <span className="block">{typeLabel(b)} · <span className={blur}>{b.count}</span> × {fmt(b.count ? b.v.totalNominal / b.count : 0)} zł</span>
          <span className="block">{fmtPct(b.v.currentRate)}{b.v.ytm != null && ` · ${t('bond_ytm').replace('{pct}', fmtPct(b.v.ytm))}`} · {t('bond_until').replace('{date}', formatDate(b.v.maturityDate, locale))}</span>
          <span className={`block ${blur ?? ''}`}>{t('col_bond_redeem')}: {fmt(b.v.redeemTodayTotal)} zł</span>
        </span>
        {canWrite && actions(b)}
      </div>
    </div>
  );

  const columns = [
    {
      key: 'name', header: t('bond_series'), mobile: 'title',
      render: b => (
        <span className="block">
          {title(b)}
          <span className="block text-tiny font-normal text-faint">{typeLabel(b)}</span>
        </span>
      ),
    },
    { key: 'purchaseDate', header: t('bond_purchase_date'), render: b => <span className="text-small text-dim">{formatDate(b.purchaseDate, locale)}</span> },
    { key: 'count', header: t('bond_count'), align: 'right', render: b => <span className={blur}>{b.count}<span className="block text-tiny text-faint">{fmt(b.v.totalNominal)} zł</span></span> },
    { key: 'rate', header: t('col_bond_rate'), align: 'right', render: b => <span className="text-up">{fmtPct(b.v.currentRate)}{b.v.ytm != null && <span className="block text-tiny text-faint">{t('bond_ytm').replace('{pct}', fmtPct(b.v.ytm))}</span>}</span> },
    { key: 'maturity', header: t('bond_maturity'), render: b => <span className="text-small text-dim">{formatDate(b.v.maturityDate, locale)}</span> },
    { key: 'value', header: t('col_bond_value'), align: 'right', mobile: 'aside', render: b => <span className={blur}>{fmt(b.v.totalValue)} zł{plLine(b)}</span> },
    {
      key: 'redeem', header: t('col_bond_redeem'), align: 'right',
      render: b => (
        <span className={`text-dim ${blur ?? ''}`} title={redeemTitle(b)}>
          {fmt(b.v.redeemTodayTotal)} zł
        </span>
      ),
    },
  ];
  if (canWrite) columns.push({ key: 'actions', header: '', align: 'right', render: actions });

  return (
    <Card collapsible collapseKey="bonds"
      title={
        <span>
          {t('bonds_title')}
          {totalValue > 0 && <span className={`ml-2.5 text-small font-normal text-faint ${blur ?? ''}`}>{fmt(totalValue)} zł</span>}
        </span>
      }
      actions={canWrite && <Button size="sm" icon={Plus} onClick={openAdd}>{t('add')}</Button>}
    >
      {valued.length > 0 && <Table columns={columns} rows={valued} rowKey={b => b.id} mobileRow={mobileRow} foldId="bonds" />}
      {closed.length > 0 && (
        <details className="border-t border-line px-4 py-3">
          <summary className="cursor-pointer text-ui font-semibold text-fg">{t('bond_closed_title').replace('{n}', closed.length)}</summary>
          <ul className="mt-2 divide-y divide-line">
            {closed.map(b => (
              <li key={b.id} className="flex items-center gap-3 py-2 text-ui">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-fg">{b.name}</span>
                  <span className="block text-small text-dim">{typeLabel(b)} · <span className={blur}>{b.count}</span> {t('chg_pcs')} · {t('bond_closed_on')} {formatDate(b.closed.date, locale)}</span>
                </span>
                <span className={`shrink-0 tabular-nums text-fg ${blur ?? ''}`}>{fmt(b.closed.amount)} zł</span>
                {canWrite && (
                  <span className="inline-flex gap-1">
                    <IconButton icon={Undo2} size="sm" label={`${t('rdm_undo')}: ${b.name}`} onClick={() => reopenBond(b.id).catch(e => showToast(e.message, { type: 'error' }))} />
                    <IconButton icon={Trash2} size="sm" label={`${t('delete_btn')}: ${b.name}`} onClick={() => setConfirmDel(b)} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="px-4 pb-3.5 pt-2.5 text-tiny text-faint">{t('bonds_estimate_note')}</p>
      {modals}
    </Card>
  );
}
