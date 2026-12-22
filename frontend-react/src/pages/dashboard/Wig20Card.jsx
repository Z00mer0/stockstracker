import { useEffect, useMemo, useState } from 'react';
import { LineChart } from 'lucide-react';
import { useLanguage, useT } from '../../context/LanguageContext';
import ReturnRateChart from '../../components/ReturnRateChart';
import { EmptyState, SegmentedControl } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { periodStart, TWR_PERIODS, useTwrSeries } from '../../hooks/useTwrSeries.js';
import { compareWithBenchmark } from '../../utils/benchmarkCompare.js';
import { formatPercent } from '../../utils/format.js';
import { wig20Series } from '../../utils/wig20.js';

// Portfel na tle WIG20 w tych samych dniach; portfel bez wpłat i wypłat.
// Inne indeksy i zestawienie rok po roku są w Historii.
export default function Wig20Card() {
  const t = useT();
  const { locale } = useLanguage();
  const series = useTwrSeries();
  const [period, setPeriod] = useState('MAX');
  const [bench, setBench] = useState(null);      // null — wczytuje się
  useEffect(() => {
    let cancelled = false;
    wig20Series().then(pts => { if (!cancelled) setBench(pts); });
    return () => { cancelled = true; };
  }, []);

  const from = periodStart(period);
  const rows = useMemo(() => series.filter(p => p.date >= from), [series, from]);
  const data = useMemo(() => rows.map(p => ({ date: p.date, total: p.index })), [rows]);
  const cmp = bench?.length ? compareWithBenchmark(rows, bench) : null;
  const pct = v => formatPercent(v, { locale, decimals: 1 });

  return (
    <div className="card h-full">
      <div className="card-head flex-wrap items-start gap-y-2">
        <div className="min-w-0">
          <div className="card-title">{t('w20_title')}</div>
          {cmp && (
            <div className="mt-0.5 text-small text-dim">
              {t('w20_you')} <b className={cx(cmp.you >= 0 ? 'text-up' : 'text-down')}>{pct(cmp.you)}</b> · WIG20 <b className="text-fg">{pct(cmp.bench)}</b>
              <span className="block text-tiny text-faint">{t('w20_note')}</span>
            </div>
          )}
        </div>
        <SegmentedControl aria-label={t('w20_title')} options={TWR_PERIODS} value={period} onChange={setPeriod} />
      </div>
      <div className="px-4 pb-4 pt-2">
        {rows.length >= 2
          ? <ReturnRateChart data={data} benchData={bench ?? []} benchLabel={bench ? 'WIG20' : undefined} />
          : <EmptyState icon={LineChart} title={t('not_enough_history')} className="py-6" />}
      </div>
    </div>
  );
}
