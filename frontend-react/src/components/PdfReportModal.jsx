import { useState } from 'react';
import { FileText, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePrivacy } from '../context/PrivacyContext';
import { useLanguage, useT } from '../context/LanguageContext';
import { Button, Field, FileDrop, Input, Modal, useToast } from './ui';
import { fetchBondIndexes, valueBond } from '../services/bondService.js';
import { downloadPdf } from '../services/pdf.js';
import { buildReportDoc } from '../utils/reportPdf.js';
import { monthRows } from '../utils/monthRows.js';
import { withoutFixed } from '../utils/outsideAssets.js';
import { snapshotRows } from '../utils/capital.js';
import { maxDrawdown, twrSeries } from '../utils/historyStats.js';
import { dailyReturns, sharpe, volatility } from '../utils/riskMetrics.js';
import { sectorLabel } from '../utils/sectors.js';
import { periodBounds } from '../utils/monthlyReport.js';
import { isCfd, normalizeType, txShown } from '../utils/transactions.js';
import { formatDate, formatNumber } from '../utils/format.js';
import { localDate } from '../utils/localDate.js';
import { lsSet } from '../utils/safeStorage.js';

const KEY = 'myfund_pdf_report';
const MAX_LOGO = 300 * 1024;
const TYPE_KEY = { BUY: 'type_buy', SELL: 'type_sell', DIV: 'type_div', CASH: 'type_cash' };
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

// Raport okresu jako PDF: tytuł, dla kogo i logo zapamiętane na tym urządzeniu.
// wealth — wiersze do wykresu (z całym majątkiem, gdy whole) albo null: same zapisy akcji i gotówki;
// positions — dzisiejsze pozycje z wyceną; report i bench — jak na stronie Raporty.
export default function PdfReportModal({ report, bench, period, periodLabel, range, positions, wealth, whole, onClose }) {
  const t = useT();
  const { locale } = useLanguage();
  const { showToast } = useToast();
  const { isPrivate } = usePrivacy();
  const { activePortfolio, snapshots, transactions, fxRates, cash, bonds, otherAssets, displayCurrency } = useApp();
  const [form, setForm] = useState(() => ({ title: '', preparedFor: '', logo: '', hideAmounts: false, withTransactions: true, ...load(), ...(isPrivate && { hideAmounts: true }) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = patch => setForm(f => ({ ...f, ...patch }));

  function pickLogo([file]) {
    setError('');
    if (!/^image\/(png|jpeg)$/.test(file.type) || file.size > MAX_LOGO) { setError(t('pdf_logo_err')); return; }
    const reader = new FileReader();
    reader.onload = () => set({ logo: String(reader.result) });
    reader.readAsDataURL(file);
  }

  async function collect() {
    const dispFx = fxRates[displayCurrency] ?? 1;
    const cashRows = Object.entries(cash ?? {}).filter(([, a]) => a > 0).map(([ccy, a]) => ({ symbol: `${t('type_cash')} ${ccy}`, cash: true, price: null, currency: ccy, value: a * (fxRates[ccy] ?? 1), gainPct: null }));
    const { start, end } = periodBounds(period);
    const indexes = await fetchBondIndexes(bonds);
    const outside = [
      ...bonds.map(b => ({ symbol: b.name, sector: t('bonds_title'), currency: 'PLN', value: valueBond(b, indexes).totalValue })),
      ...otherAssets.map(a => ({ symbol: a.name, sector: t('other_assets'), currency: a.currency, value: (a.value || 0) * (fxRates[a.currency] ?? 1) })),
    ].filter(r => r.value > 0).map(r => ({ ...r, cash: true, price: null, gainPct: null }));
    const rows = [
      ...positions.filter(p => p.qty > 0).map(p => ({ symbol: p.symbol, name: p.name, qty: p.qty, price: p.price, currency: p.currency, sector: p.sector, value: p.valuePLN ?? p.costPLN, gainPct: p.plPLN != null && p.costPLN > 0 ? (p.plPLN / p.costPLN) * 100 : null })),
      ...cashRows, ...outside,
    ].sort((a, b) => b.value - a.value);
    const total = rows.reduce((s, r) => s + r.value, 0) || 1;
    const share = keyOf => {
      const by = {};
      for (const r of rows) { const k = keyOf(r); by[k] = (by[k] ?? 0) + r.value; }
      return Object.entries(by).sort((a, b) => b[1] - a[1]).map(([name, v]) => ({ name, share: v / total * 100 }));
    };
    const cashPLN = cashRows.reduce((s, r) => s + r.value, 0);
    const all = wealth ?? snapshotRows(snapshots, { transactions, fxRates, cashPLN });
    const inPeriod = all.filter(r => r.date >= report.startDate && r.date <= report.endDate);
    const flows = inPeriod.map(withoutFixed), series = twrSeries(flows);
    const returns = dailyReturns(series);
    const days = [...inPeriod].reverse().map(r => ({ date: r.date, totDisp: r.total, capDisp: r.capital, pl: r.capital == null ? null : r.total - r.capital }));
    return {
      title: form.title.trim() || t('pdf_default_title'),
      preparedFor: form.preparedFor.trim(),
      logo: form.logo || null,
      portfolioName: activePortfolio?.name ?? t('nav_all'),
      periodLabel,
      range: range.replace('→', '–'),   // Roboto w pdfmake nie ma strzałki
      generated: formatDate(localDate(), locale),
      report, bench,
      risk: { vol: volatility(returns), mdd: maxDrawdown(flows)?.pct ?? null, sharpe: sharpe(returns) },
      history: inPeriod.map(r => ({ date: r.date, value: r.total, capital: r.capital })),
      months: monthRows(days, series.map(p => ({ date: p.date, total: p.index }))).filter(m => m.pct != null).map(m => ({
        ...m, label: new Date(`${m.month}-15T12:00:00`).toLocaleDateString(locale, { month: 'long', year: 'numeric' }),
      })),
      positions: rows.map(r => ({ ...r, share: r.value / total * 100 })),
      groups: [
        { title: 'sector_label', rows: share(r => (cashRows.includes(r) ? t('type_cash') : sectorLabel(r.sector || 'Inne', t))) },
        { title: 'col_currency', rows: share(r => r.currency) },
      ],
      outsideNote: outside.length > 0 && !whole,
      transactions: form.withTransactions
        ? transactions.filter(x => x.date?.slice(0, 10) >= start && x.date.slice(0, 10) <= end)
          .sort((a, b) => a.date.localeCompare(b.date))
          .map(x => ({ date: x.date, type: t(TYPE_KEY[normalizeType(x.type)] ?? 'type_cash'), trade: ['BUY', 'SELL'].includes(normalizeType(x.type)), symbol: isCfd(x) && x.symbol ? `${x.symbol} (CFD)` : x.symbol, qty: x.qty, price: x.price, currency: x.currency, amount: txShown(x) }))
        : [],
      f: {
        money: (v, sign) => `${sign && v > 0 ? '+' : ''}${formatNumber(v / dispFx, 0, locale)} ${displayCurrency === 'PLN' ? 'zł' : displayCurrency}`,
        pct: (v, sign = true) => (v == null ? '—' : `${sign && v > 0 ? '+' : ''}${formatNumber(v, 1, locale)}%`),
        num: (v, d) => formatNumber(v, d, locale),
        date: d => formatDate(d, locale),
      },
    };
  }

  async function create() {
    setBusy(true); setError('');
    lsSet(KEY, JSON.stringify(form));
    try {
      const { f, ...data } = await collect();
      await downloadPdf(buildReportDoc(data, { t, f, hideAmounts: form.hideAmounts }), `raport-${period}.pdf`);
      showToast(t('pdf_done'));
      onClose();
    } catch (e) {
      console.error('[pdf]', e);
      setError(t('pdf_err'));
    } finally { setBusy(false); }
  }

  const check = (key, label) => (
    <label className="flex cursor-pointer items-center gap-3 text-ui text-fg">
      <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={form[key]} onChange={e => set({ [key]: e.target.checked })} />
      {t(label)}
    </label>
  );
  return (
    <Modal
      size="sm" title={t('pdf_title')} description={t('pdf_desc')} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon={FileText} loading={busy} onClick={create}>{t('pdf_create')}</Button></>}
    >
      <div className="grid gap-4">
        <Field label={t('pdf_field_title')}><Input value={form.title} maxLength={80} placeholder={t('pdf_default_title')} onChange={e => set({ title: e.target.value })} /></Field>
        <Field label={t('pdf_field_for')}><Input value={form.preparedFor} maxLength={80} placeholder={t('pdf_field_for_ph')} onChange={e => set({ preparedFor: e.target.value })} /></Field>
        <Field label={t('pdf_field_logo')}>
          {form.logo ? (
            <div className="flex items-center justify-between gap-3 rounded-card-sm border border-line bg-white p-3">
              <img src={form.logo} alt={t('pdf_field_logo')} className="max-h-10 max-w-[180px] object-contain" />
              <Button size="sm" icon={Trash2} onClick={() => set({ logo: '' })}>{t('delete')}</Button>
            </div>
          ) : <FileDrop compact accept="image/png,image/jpeg" onFiles={pickLogo} buttonLabel={t('pdf_logo_pick')} hint={t('pdf_logo_hint')} />}
        </Field>
        <div className="grid gap-3">
          {check('withTransactions', 'pdf_opt_tx')}
          {check('hideAmounts', 'pdf_opt_hide')}
        </div>
        {error && <p role="alert" className="text-small text-down">{error}</p>}
      </div>
    </Modal>
  );
}
