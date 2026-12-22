import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TrendingDown } from 'lucide-react';
import { useLanguage, useT } from '../../context/LanguageContext';
import { EmptyState, SegmentedControl } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { axisProps, gridProps, tooltipProps } from '../../components/charts/theme.js';
import { periodStart, TWR_PERIODS, useTwrSeries } from '../../hooks/useTwrSeries.js';
import { drawdownSeries, maxDrawdown } from '../../utils/historyStats.js';
import { formatDate, formatPercent } from '../../utils/format.js';

// Obsunięcie: o ile portfel jest poniżej swojego szczytu. Akcje i gotówka bez
// wpłat i wypłat — ta sama seria co „Największy spadek” w Analizie → Ryzyko.
// Szczyt liczymy z całej historii, okres tylko przycina wykres.
export default function DrawdownCard({ headClass }) {
  const t = useT();
  const { locale } = useLanguage();
  const [period, setPeriod] = useState('MAX');

  const series = useTwrSeries();
  const dd = useMemo(() => drawdownSeries(series), [series]);
  const from = periodStart(period);
  const rows = dd.filter(p => p.date >= from);
  // Równa podziałka: co 1, 2, 5, 10 albo 20 punktów, do pierwszego kroku poniżej dna.
  const depth = Math.max(1, ...rows.map(r => -r.dd));
  const step = [1, 2, 5, 10].find(s => depth <= s * 5) ?? 20;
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
        <SegmentedControl aria-label={t('dd_title')} options={TWR_PERIODS} value={period} onChange={setPeriod} />
      </div>
      <div className="min-h-0 flex-1 px-2 pb-3 pt-1">
        {rows.length < 2 ? (
          <EmptyState icon={TrendingDown} title={t('not_enough_history')} className="py-6" />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="date" {...axisProps} minTickGap={48} tickFormatter={d => new Date(`${d}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' })} />
              <YAxis {...axisProps} width={52} interval={0} ticks={ticks} domain={[ticks.at(-1), 0]} tickFormatter={v => formatPercent(v, { locale, decimals: 0, showSign: false })} />
              <Tooltip {...tooltipProps} labelFormatter={day} formatter={v => [pct(v), t('dd_below_peak')]} />
              <Area type="linear" dataKey="dd" baseValue={0} stroke="var(--down)" strokeWidth={2} fill="var(--down)" fillOpacity={0.16} isAnimationActive={false} activeDot={{ r: 4 }} />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
