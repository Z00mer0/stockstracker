import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TrendingDown } from 'lucide-react';
import { useLanguage, useT } from '../../context/LanguageContext';
import { Card, EmptyState, FullscreenButton, SegmentedControl } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { axisProps, gridProps, tooltipProps } from '../../components/charts/theme.js';
import { useApp } from '../../context/AppContext';
import { periodOptions } from '../../utils/periodOptions.js';
import { periodStart, CARD_PERIODS } from '../../hooks/useFlowRows.js';
import { drawdownSeries } from '../../utils/historyStats.js';
import { currencyLabel } from '../../utils/portfolioView.js';
import { lsSet } from '../../utils/safeStorage.js';
import { axisDate } from '../../utils/axisLabels.js';
import { formatDate, formatNumber, formatPercent } from '../../utils/format.js';

const UNIT_KEY = 'myfund_drawdown_unit';

// Obsunięcie: o ile zysk jest poniżej swojego szczytu. Akcje i gotówka bez
// wpłat i wypłat — ta sama seria co „Największy spadek” w Analizie → Ryzyko.
// Szczyt liczymy z całej historii, okres tylko przycina wykres.
// Procent i kwota mówią o tej samej stracie (utils/historyStats.js).
// flows: wiersze z useFlowRows, z wartością na żywo.
export default function DrawdownCard({ headClass, flows, fullscreen = true }) {
  const t = useT();
  const { locale } = useLanguage();
  const [period, setPeriod] = useState('MAX');

  const { displayCurrency, fxRates } = useApp();
  const [unit, setUnit] = useState(() => { try { return localStorage.getItem(UNIT_KEY) === 'amount' ? 'amount' : 'pct'; } catch { return 'pct'; } });
  const amount = unit === 'amount';
  const label = currencyLabel(displayCurrency);

  const dd = useMemo(() => {
    const rate = fxRates[displayCurrency] || 1, series = drawdownSeries(flows);
    return amount ? series.map(p => ({ ...p, dd: p.loss / rate })) : series;
  }, [flows, amount, fxRates, displayCurrency]);
  const from = periodStart(period);
  const rows = dd.filter(p => p.date >= from);
  // Równa podziałka: co 1, 2, 5, 10, 20… do pierwszego kroku poniżej dna.
  const depth = Math.max(1, ...rows.map(r => -r.dd));
  const mag = 10 ** Math.floor(Math.log10(depth / 5));
  const step = Math.max(1, [1, 2, 5, 10].map(k => k * mag).find(s => depth <= s * 5));
  const ticks = Array.from({ length: Math.ceil(depth / step) + 1 }, (_, i) => (i ? -i * step : 0));
  const now = dd.at(-1);
  const worst = dd.reduce((m, p) => (p.dd < (m?.dd ?? 0) ? p : m), null);
  const show = v => (amount ? `${formatNumber(v, 0, locale)} ${label}` : formatPercent(v, { locale, decimals: 1, showSign: false }));
  const blur = amount ? 'privacy-blur' : undefined;
  const day = d => formatDate(d, locale);

  return (
    <Card className="flex h-full flex-col" fullTitle={fullscreen ? t('dd_title') : undefined}>
      <div className={cx(headClass, 'flex-wrap items-start gap-y-2')}>
        <div className="min-w-0">
          <div data-card-title className="card-title">{t('dd_title')}</div>
          {dd.length >= 2 && (
            <div className="mt-0.5 text-small text-dim">
              {now.dd < (amount ? -0.5 : -0.05)
                ? <>{t('dd_now')} <b className={cx('text-down', blur)}>{show(now.dd)}</b> {t('dd_from_peak').replace('{date}', day(now.peak))}</>
                : <b className="text-up">{t('dd_at_peak')}</b>}
              {worst && <span className={cx('block text-tiny text-faint', blur)}>{t('dd_worst').replace('{pct}', show(worst.dd)).replace('{from}', day(worst.peak)).replace('{to}', day(worst.date))}</span>}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <SegmentedControl aria-label={t('dd_unit')} options={[{ value: 'pct', label: '%' }, { value: 'amount', label }]} value={unit} onChange={u => { setUnit(u); lsSet(UNIT_KEY, u); }} />
          <SegmentedControl aria-label={t('dd_title')} options={periodOptions(CARD_PERIODS, locale)} value={period} onChange={setPeriod} />
          <FullscreenButton />
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
      <div className={cx('absolute inset-0 px-2 pb-3 pt-1', blur)}>
        {rows.length < 2 ? (
          <EmptyState icon={TrendingDown} title={t('not_enough_history')} className="py-6" />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="date" {...axisProps} minTickGap={48} tickFormatter={d => axisDate(d, rows, locale)} />
              <YAxis {...axisProps} width={amount ? 64 : 52} interval={0} ticks={ticks} domain={[ticks.at(-1), 0]} tickFormatter={v => (amount ? formatNumber(v, 0, locale) : formatPercent(v, { locale, decimals: 0, showSign: false }))} />
              <Tooltip {...tooltipProps} labelFormatter={day} formatter={v => [show(v), t('dd_below_peak')]} />
              <Area type="linear" dataKey="dd" baseValue={0} stroke="var(--down)" strokeWidth={2} fill="var(--down)" fillOpacity={0.16} isAnimationActive={false} activeDot={{ r: 4 }} />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
      </div>
    </Card>
  );
}
