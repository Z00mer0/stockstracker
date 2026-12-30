import { useEffect, useMemo, useState } from 'react';
import { LineChart } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import ReturnRateChart from '../../components/ReturnRateChart';
import { EmptyState, SegmentedControl } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { periodOptions } from '../../utils/periodOptions.js';
import { periodStart, CARD_PERIODS } from '../../hooks/useFlowRows.js';
import { loadMany } from '../../services/chartSeries.js';
import { benchInBase, indexProfit } from '../../utils/benchmarkCompare.js';
import { returnSeries, rowsSince } from '../../utils/historyStats.js';
import { formatNumber } from '../../utils/format.js';
import { currencyLabel } from '../../utils/portfolioView.js';
import { lsSet } from '../../utils/safeStorage.js';
import { wig20Series } from '../../utils/wig20.js';

// Kolory sprawdzone razem (także dla daltonistów); każda linia ma też inny wzór kreski.
const INDEXES = [
  { key: 'WIG20', label: 'WIG20', color: 'var(--warn)', dash: '4,2' },
  { key: '^SP500TR', label: 'S&P 500', color: 'var(--bench-2)', dash: '8,3' },
  { key: '^XCMP', label: 'NASDAQ', color: 'var(--bench-3)', dash: '2,3' },
];
const HIDDEN_KEY = 'myfund_index_card_hidden';
const loadHidden = () => { try { const v = JSON.parse(localStorage.getItem(HIDDEN_KEY)); return Array.isArray(v) ? v : []; } catch { return []; } };

// Zarobek portfela obok zarobku, gdyby te same wpłaty i wypłaty szły w tych samych dniach w indeks.
// Kwoty, bo stopa ważona czasem po dużej stracie na małym koncie zostaje przy −99%, choć później
// pracuje wielokrotnie więcej pieniędzy. Wszystko w walucie portfela, indeksy po kursie z dnia.
// snapshots: z dzisiejszym kursem walut (useLiveSnapshots), z których są też flows.
export default function IndexCard({ flows, snapshots }) {
  const t = useT();
  const { locale } = useLanguage();
  const { fxRates, displayCurrency } = useApp();
  const [period, setPeriod] = useState('MAX');
  const [hidden, setHidden] = useState(loadHidden);
  const [raw, setRaw] = useState(null);      // null — wczytuje się
  // Indeks musi mieć kurs z pierwszego dnia portfela.
  const range = flows.length && Date.parse(flows[0].date) < Date.now() - 4.9 * 365 * 864e5 ? '10y' : '5y';
  useEffect(() => {
    let cancelled = false;
    Promise.all([wig20Series(), loadMany(['^SP500TR', '^XCMP'], range)]).then(([wig, us]) => { if (!cancelled) setRaw({ WIG20: wig, ...us }); });
    return () => { cancelled = true; };
  }, [range]);

  const benches = useMemo(() => (raw ? INDEXES.map(i => ({
    ...i, data: benchInBase(raw[i.key] ?? [], i.key === 'WIG20' ? 'PLN' : 'USD', displayCurrency, snapshots, fxRates),
  })) : []), [raw, snapshots, fxRates, displayCurrency]);

  const from = periodStart(period);
  const rows = useMemo(() => {
    const rate = fxRates[displayCurrency] || 1;
    return rowsSince(flows, from).map(p => ({ date: p.date, total: p.total / rate, capital: p.capital == null ? null : p.capital / rate }));
  }, [flows, from, fxRates, displayCurrency]);
  // Cała historia: razem z zyskiem sprzed pierwszego zapisu, jak „Obecny zysk”.
  const series = useMemo(() => returnSeries(rows, { whole: rows.length === flows.length }), [rows, flows]);
  const data = useMemo(() => series.map(p => ({ date: p.date, value: p.profit })), [series]);
  const lines = useMemo(() => benches.map(b => ({ ...b, values: indexProfit(rows, b.data, series) })), [benches, rows, series]);
  const you = rows.length >= 2 ? data.at(-1).value : null;
  const unit = currencyLabel(displayCurrency);
  const money = v => (v == null ? '—' : `${v >= 0.5 ? '+' : ''}${formatNumber(v, 0, locale)} ${unit}`);
  const toggle = key => { const next = hidden.includes(key) ? hidden.filter(k => k !== key) : [...hidden, key]; lsSet(HIDDEN_KEY, JSON.stringify(next)); setHidden(next); };

  return (
    <div className="card h-full">
      <div className="card-head flex-wrap items-start gap-y-2">
        <div className="min-w-0">
          <div className="card-title">{t('idx_title')}</div>
          {you != null && <div className="mt-0.5 text-small text-dim">{t('idx_you')} <b className={cx('privacy-blur', you >= 0 ? 'text-up' : 'text-down')}>{money(you)}</b></div>}
          <div className="text-tiny text-faint">{t('idx_note')}</div>
        </div>
        <SegmentedControl aria-label={t('idx_title')} options={periodOptions(CARD_PERIODS, locale)} value={period} onChange={setPeriod} />
      </div>
      {rows.length < 2 ? (
        <EmptyState icon={LineChart} title={t('not_enough_history')} className="py-6" />
      ) : (
        <div className="px-4 pb-4 pt-2">
          {/* Legenda i wyniki w jednym; stuknięcie ukrywa linię. */}
          <div className="mb-2 flex flex-wrap gap-1.5">
            {INDEXES.map(i => {
              const on = !hidden.includes(i.key), b = lines.find(x => x.key === i.key);
              return (
                <button key={i.key} type="button" aria-pressed={on} onClick={() => toggle(i.key)}
                  className={cx('inline-flex items-center gap-1.5 rounded-card-sm border border-line px-2 py-1 text-small transition touch:min-h-10', on ? 'text-fg' : 'text-faint opacity-60')}>
                  <svg width="18" height="4" aria-hidden><line x1="0" y1="2" x2="18" y2="2" stroke={on ? i.color : 'var(--text-faint)'} strokeWidth="2" strokeDasharray={i.dash} /></svg>
                  {i.label} <b className="privacy-blur tabular-nums">{raw ? money(b?.values?.at(-1)) : '…'}</b>
                </button>
              );
            })}
          </div>
          <div className="privacy-blur"><ReturnRateChart data={data} benches={lines.filter(b => !hidden.includes(b.key))} legend={false} unit={unit} /></div>
        </div>
      )}
    </div>
  );
}
