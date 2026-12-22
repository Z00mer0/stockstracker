import { useEffect, useMemo, useState } from 'react';
import { LineChart } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import ReturnRateChart from '../../components/ReturnRateChart';
import { EmptyState, SegmentedControl } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { periodStart, TWR_PERIODS, useTwrSeries } from '../../hooks/useTwrSeries.js';
import { loadMany } from '../../services/chartSeries.js';
import { benchInPLN, compareWithBenchmark } from '../../utils/benchmarkCompare.js';
import { formatPercent } from '../../utils/format.js';
import { lsSet } from '../../utils/safeStorage.js';
import { wig20Series } from '../../utils/wig20.js';

// Kolory sprawdzone razem (także dla daltonistów); każda linia ma też inny wzór kreski.
const INDEXES = [
  { key: 'WIG20', label: 'WIG20', color: 'var(--warn)', dash: '4,2' },
  { key: '^GSPC', label: 'S&P 500', color: 'var(--bench-2)', dash: '8,3' },
  { key: '^IXIC', label: 'NASDAQ', color: 'var(--bench-3)', dash: '2,3' },
];
const HIDDEN_KEY = 'myfund_index_card_hidden';
const loadHidden = () => { try { const v = JSON.parse(localStorage.getItem(HIDDEN_KEY)); return Array.isArray(v) ? v : []; } catch { return []; } };

// Portfel na tle indeksów w tych samych dniach: bez wpłat i wypłat, w złotych —
// indeksy z USA po kursie z dnia, jak w Historii i becie w Analizie → Ryzyko.
export default function IndexCard() {
  const t = useT();
  const { locale } = useLanguage();
  const { snapshots, fxRates } = useApp();
  const series = useTwrSeries();
  const [period, setPeriod] = useState('MAX');
  const [hidden, setHidden] = useState(loadHidden);
  const [raw, setRaw] = useState(null);      // null — wczytuje się
  useEffect(() => {
    let cancelled = false;
    Promise.all([wig20Series(), loadMany(['^GSPC', '^IXIC'], '5y')]).then(([wig, us]) => { if (!cancelled) setRaw({ WIG20: wig, ...us }); });
    return () => { cancelled = true; };
  }, []);

  const usd = fxRates.USD;
  const benches = useMemo(() => {
    if (!raw) return [];
    const fx = snapshots.filter(s => s.fx?.USD > 0).map(s => ({ date: s.date, rate: s.fx.USD })).sort((a, b) => a.date.localeCompare(b.date));
    const rates = fx.length ? fx : [{ date: '1970-01-01', rate: usd ?? 1 }];
    return INDEXES.map(i => ({ ...i, data: i.key === 'WIG20' ? raw.WIG20 : benchInPLN(raw[i.key] ?? [], rates) }));
  }, [raw, snapshots, usd]);

  const from = periodStart(period);
  const rows = useMemo(() => series.filter(p => p.date >= from), [series, from]);
  const data = useMemo(() => rows.map(p => ({ date: p.date, total: p.index })), [rows]);
  const you = rows.length >= 2 ? (rows.at(-1).index / rows[0].index - 1) * 100 : null;
  const pct = v => (v == null ? '—' : formatPercent(v, { locale, decimals: 1 }));
  const toggle = key => { const next = hidden.includes(key) ? hidden.filter(k => k !== key) : [...hidden, key]; lsSet(HIDDEN_KEY, JSON.stringify(next)); setHidden(next); };

  return (
    <div className="card h-full">
      <div className="card-head flex-wrap items-start gap-y-2">
        <div className="min-w-0">
          <div className="card-title">{t('idx_title')}</div>
          {you != null && <div className="mt-0.5 text-small text-dim">{t('idx_you')} <b className={you >= 0 ? 'text-up' : 'text-down'}>{pct(you)}</b></div>}
          <div className="text-tiny text-faint">{t('idx_note')}</div>
        </div>
        <SegmentedControl aria-label={t('idx_title')} options={TWR_PERIODS} value={period} onChange={setPeriod} />
      </div>
      {rows.length < 2 ? (
        <EmptyState icon={LineChart} title={t('not_enough_history')} className="py-6" />
      ) : (
        <div className="px-4 pb-4 pt-2">
          {/* Legenda i wyniki w jednym; stuknięcie ukrywa linię. */}
          <div className="mb-2 flex flex-wrap gap-1.5">
            {INDEXES.map(i => {
              const on = !hidden.includes(i.key), b = benches.find(x => x.key === i.key);
              return (
                <button key={i.key} type="button" aria-pressed={on} onClick={() => toggle(i.key)}
                  className={cx('inline-flex items-center gap-1.5 rounded-card-sm border border-line px-2 py-1 text-small transition touch:min-h-10', on ? 'text-fg' : 'text-faint opacity-60')}>
                  <svg width="18" height="4" aria-hidden><line x1="0" y1="2" x2="18" y2="2" stroke={on ? i.color : 'var(--text-faint)'} strokeWidth="2" strokeDasharray={i.dash} /></svg>
                  {i.label} <b className="tabular-nums">{raw ? pct(b?.data.length ? compareWithBenchmark(rows, b.data)?.bench : null) : '…'}</b>
                </button>
              );
            })}
          </div>
          <ReturnRateChart data={data} benches={benches.filter(b => !hidden.includes(b.key))} legend={false} />
        </div>
      )}
    </div>
  );
}
