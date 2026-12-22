import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TrendingDown } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import { EmptyState, SegmentedControl } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { axisProps, gridProps, tooltipProps } from '../../components/charts/theme.js';
import { snapshotRows } from '../../utils/capital.js';
import { drawdownSeries, maxDrawdown, twrSeries } from '../../utils/historyStats.js';
import { formatDate, formatPercent } from '../../utils/format.js';

const DAYS = { '3M': 90, '6M': 180, '1R': 365 };
const OPTIONS = ['3M', '6M', '1R', 'MAX'];

// Obsunięcie: o ile portfel jest poniżej swojego szczytu. Akcje i gotówka bez
// wpłat i wypłat — ta sama seria co „Największy spadek” w Analizie → Ryzyko.
// Szczyt liczymy z całej historii, okres tylko przycina wykres.
export default function DrawdownCard({ headClass }) {
  const t = useT();
  const { locale } = useLanguage();
  const { snapshots, transactions, fxRates, cash } = useApp();
  const [period, setPeriod] = useState('MAX');

  const { series, dd } = useMemo(() => {
    const cashPLN = Object.entries(cash ?? {}).reduce((s, [c, a]) => s + (a || 0) * (fxRates[c] ?? 1), 0);
    const twr = twrSeries(snapshotRows(snapshots, { transactions, fxRates, cashPLN }).filter(r => r.total > 0));
    return { series: twr, dd: drawdownSeries(twr) };
  }, [snapshots, transactions, fxRates, cash]);

  const from = period === 'MAX' ? '' : new Date(Date.now() - DAYS[period] * 86400000).toISOString().slice(0, 10);
  const rows = dd.filter(p => p.date >= from);
  // Równa podziałka: co 1, 5, 10 albo 20 punktów, do pierwszego kroku poniżej dna.
  const depth = Math.max(1, ...rows.map(r => -r.dd));
  const step = depth <= 4 ? 1 : depth <= 20 ? 5 : depth <= 40 ? 10 : 20;
  const ticks = Array.from({ length: Math.ceil(depth / step) + 1 }, (_, i) => (i ? -i * step : 0));
  const now = dd.at(-1);
  const worst = maxDrawdown(series);
  const pct = v => formatPercent(v, { locale, decimals: 1, showSign: false });
  const day = d => formatDate(d, locale);

  return (
    <div className="card flex h-full flex-col">
      <div className={cx(headClass, 'flex-wrap items-start gap-y-2')}>
        <div className="min-w-0">
          <div className="card-title">{t('dd_title')}</div>
          {dd.length >= 2 && (
            <div className="mt-0.5 text-small text-dim">
              {now.dd < -0.05
                ? <>{t('dd_now')} <b className="text-down">{pct(now.dd)}</b> {t('dd_from_peak').replace('{date}', day(now.peak))}</>
                : <b className="text-up">{t('dd_at_peak')}</b>}
              {worst && <span className="block text-tiny text-faint">{t('dd_worst').replace('{pct}', pct(-worst.pct)).replace('{from}', day(worst.from)).replace('{to}', day(worst.to))}</span>}
            </div>
          )}
        </div>
        <SegmentedControl aria-label={t('dd_title')} options={OPTIONS} value={period} onChange={setPeriod} />
      </div>
      <div className="min-h-0 flex-1 px-2 pb-3 pt-1">
        {rows.length < 2 ? (
          <EmptyState icon={TrendingDown} title={t('not_enough_history')} className="py-6" />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="date" {...axisProps} minTickGap={48} tickFormatter={d => new Date(`${d}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' })} />
              <YAxis {...axisProps} width={52} ticks={ticks} domain={[ticks.at(-1), 0]} tickFormatter={v => formatPercent(v, { locale, decimals: 0, showSign: false })} />
              <Tooltip {...tooltipProps} labelFormatter={day} formatter={v => [pct(v), t('dd_below_peak')]} />
              <Area type="linear" dataKey="dd" baseValue={0} stroke="var(--down)" strokeWidth={2} fill="var(--down)" fillOpacity={0.16} isAnimationActive={false} activeDot={{ r: 4 }} />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
