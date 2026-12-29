import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { usePrivacy } from '../../context/PrivacyContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import TickerLogo from '../../components/shared/TickerLogo';
import { Card, Skeleton, Table } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { loadSeries, loadWig } from '../../services/chartSeries.js';
import { picksVsIndex } from '../../utils/picksVsIndex.js';
import { formatNumber, formatPercent } from '../../utils/format.js';

const INDEX_NAME = { WIG: 'WIG', SPX: 'S&P 500' };

// Czy wybór spółek dał więcej niż indeks kupiony w te same dni za te same kwoty.
export default function PicksVsIndexCard({ positions, histFx }) {
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const { transactions, fxRates, displayCurrency } = useApp();
  const [indexes, setIndexes] = useState(null);
  useEffect(() => {
    let cancelled = false;
    // SPY z ceną skorygowaną o dywidendy; WIG jest indeksem dochodowym.
    Promise.allSettled([loadWig(), loadSeries('SPY', '10y')]).then(([wig, spx]) => {
      if (!cancelled) setIndexes({ WIG: wig.value ?? [], SPX: spx.value ?? [] });
    });
    return () => { cancelled = true; };
  }, []);
  const data = useMemo(
    () => indexes && picksVsIndex({ positions, transactions, hist: histFx, fxRates, indexes }),
    [indexes, positions, transactions, histFx, fxRates],
  );
  if (data && !data.rows.length) return null;

  const blur = isPrivate ? 'privacy-blur' : undefined;
  const cur = displayCurrency === 'PLN' ? 'zł' : displayCurrency;
  const money = v => `${v > 0 ? '+' : ''}${formatNumber(v / (fxRates[displayCurrency] ?? 1), 0, locale)} ${cur}`;
  const pct = v => formatPercent(v, { locale, decimals: 1 });
  const tone = v => (v >= 0 ? 'text-up' : 'text-down');
  const total = data?.rows.reduce((s, r) => s + r.diff, 0) ?? 0;
  const better = data?.rows.filter(r => r.diff > 0).length ?? 0;

  const name = r => (
    <span className="flex min-w-0 items-center gap-2">
      <TickerLogo symbol={r.symbol} />
      <span className="min-w-0">
        <span className="block truncate font-semibold text-fg">{r.symbol}</span>
        <span className="block text-tiny font-normal text-faint">{t('pvi_vs').replace('{index}', INDEX_NAME[r.index])}{!r.open && ` · ${t('pvi_closed')}`}</span>
      </span>
    </span>
  );
  const columns = [
    { key: 'symbol', header: t('col_symbol'), mobile: 'title', render: name },
    { key: 'actualPct', header: t('pvi_you'), align: 'right', sortable: true, firstDir: 'desc', render: r => <span className={tone(r.actualPct)}>{pct(r.actualPct)}</span> },
    { key: 'altPct', header: t('pvi_index'), align: 'right', sortable: true, firstDir: 'desc', render: r => <span className="text-dim">{pct(r.altPct)}</span> },
    { key: 'diff', header: t('pvi_diff'), align: 'right', sortable: true, firstDir: 'desc', mobile: 'aside', render: r => <span className={cx('font-semibold', tone(r.diff), blur)}>{money(r.diff)}</span> },
  ];

  return (
    <Card collapsible collapseKey="pvi" title={t('pvi_title')}>
      {!data ? <Skeleton className="m-4 h-24" /> : (
        <>
          <div className="px-4 py-3">
            <p className="text-ui text-fg">
              {t(total >= 0 ? 'pvi_sum_up' : 'pvi_sum_down')}{' '}
              <span className={cx('font-semibold tabular-nums', tone(total), blur)}>{money(Math.abs(total)).replace('+', '')}</span>
              {'. '}{t('pvi_count').replace('{n}', better).replace('{m}', data.rows.length)}
            </p>
            <p className="mt-1 text-small text-faint">{t('pvi_desc')}</p>
          </div>
          <Table
            columns={columns} rows={data.rows} rowKey={r => r.symbol} pageSize={10} defaultSort={{ key: 'diff', dir: 'desc' }}
            mobileRow={r => (
              <div className="flex items-center justify-between gap-3">
                {name(r)}
                <span className="shrink-0 text-right tabular-nums">
                  <span className={cx('block font-semibold', tone(r.diff), blur)}>{money(r.diff)}</span>
                  <span className="block text-small text-dim">{pct(r.actualPct)} · {t('pvi_index').toLowerCase()} {pct(r.altPct)}</span>
                </span>
              </div>
            )}
          />
          {data.skipped.length > 0 && <p className="px-4 pb-4 pt-2 text-small text-faint">{t('pvi_skipped').replace('{list}', data.skipped.join(', '))}</p>}
        </>
      )}
    </Card>
  );
}
