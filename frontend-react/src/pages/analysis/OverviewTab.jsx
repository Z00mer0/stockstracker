import { useMemo, useState } from 'react';
import { Layers, TrendingUp, TrendingDown, Percent, TriangleAlert, Sparkles, Info } from 'lucide-react';
import { currencyLabel } from '../../utils/portfolioView.js';
import { useApp } from '../../context/AppContext';
import { usePrivacy } from '../../context/PrivacyContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import TickerLogo from '../../components/shared/TickerLogo';
import EtfBadge from '../../components/shared/EtfBadge.jsx';
import { Card, Fold, SegmentedControl, Stat, Table } from '../../components/ui';
import { attribution, sourceBreakdown, CFD_SECTOR } from '../../utils/attribution.js';
import { useHistoricalFx } from '../../hooks/useHistoricalFx.js';
import { cx } from '../../components/ui/cx.js';
import { sectorLabel } from '../../utils/sectors.js';
import { useEtfHoldings } from '../../hooks/useSymbolProfiles.js';
import { buildInsights } from './insights.js';
import PicksVsIndexCard from './PicksVsIndexCard.jsx';

const INSIGHT_TONE = {
  warn: { box: 'border-[color-mix(in_oklab,var(--warn),transparent_55%)] bg-warn-soft', icon: TriangleAlert, iconClass: 'text-warn' },
  up:   { box: 'border-[color-mix(in_oklab,var(--up),transparent_55%)] bg-up-soft', icon: TrendingUp, iconClass: 'text-up' },
  down: { box: 'border-[color-mix(in_oklab,var(--down),transparent_55%)] bg-down-soft', icon: TrendingDown, iconClass: 'text-down' },
  info: { box: 'border-line bg-panel-2', icon: Info, iconClass: 'text-dim' },
};

export default function OverviewTab({ enriched, positionsCount, realizedYtdPLN, taxable }) {
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const { displayCurrency, fxRates, transactions = [] } = useApp();
  const [attrBy, setAttrBy] = useState('positions');
  const histFx = useHistoricalFx(transactions);
  const attr = useMemo(() => attribution(enriched, transactions, fxRates, histFx), [enriched, transactions, fxRates, histFx]);
  const sources = useMemo(() => sourceBreakdown(enriched, transactions, fxRates, histFx), [enriched, transactions, fxRates, histFx]);
  const dispFx = fxRates[displayCurrency] ?? 1;
  const currLabel = currencyLabel(displayCurrency);
  const fmt = (n, d = 0) => (n == null || isNaN(n) ? '—' : n.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d }));

  const withReturn = useMemo(() => enriched
    .filter(p => p.costPLN > 0 && p.plPLN != null)      // bez ceny wynik jest nieznany, a nie zerowy
    .map(p => ({ ...p, returnPct: p.plPLN / p.costPLN * 100 })), [enriched]);
  const byReturn = [...withReturn].sort((a, b) => b.returnPct - a.returnPct);
  const best5 = byReturn.slice(0, 5);
  const worst5 = [...byReturn].reverse().slice(0, 5);
  // Ważony kosztem: zwykła średnia liczyła pozycję za 500 zł tak samo jak
  // tę za 50 000 zł.
  const costSum = withReturn.reduce((s, p) => s + p.costPLN, 0);
  const avgReturn = costSum > 0 ? withReturn.reduce((s, p) => s + (p.plPLN ?? 0), 0) / costSum * 100 : null;
  const profitable = withReturn.filter(p => (p.plPLN ?? 0) >= 0).length;
  const losing = withReturn.filter(p => (p.plPLN ?? 0) < 0).length;

  const etfs = useEtfHoldings(enriched);
  const insights = useMemo(() => buildInsights(
    enriched.map(p => ({ ...p, pnlPLN: p.plPLN ?? 0, pnlPct: p.costPLN > 0 ? ((p.plPLN ?? 0) / p.costPLN) * 100 : 0 })),
    { t, locale, realizedYtdPLN, taxable, etfs, fx: fxRates[displayCurrency] ?? 1, cur: currencyLabel(displayCurrency), hideAmounts: isPrivate },
  ), [enriched, t, locale, realizedYtdPLN, taxable, etfs, fxRates, displayCurrency, isPrivate]);

  const blur = isPrivate ? 'privacy-blur' : undefined;
  const sign = v => (v >= 0 ? '+' : '');
  const perfColumns = [
    {
      key: 'symbol', header: t('col_symbol'), mobile: 'title',
      render: p => <span className="flex items-center gap-2"><TickerLogo symbol={p.symbol} /><span className="font-semibold text-fg">{p.symbol}</span><EtfBadge symbol={p.symbol} name={p.name} type={p.type} /></span>,
    },
    {
      key: 'plPLN', header: t('col_pl'), align: 'right', sortable: true, firstDir: 'desc',
      render: p => <span className={cx((p.plPLN ?? 0) >= 0 ? 'text-up' : 'text-down', blur)}>{sign(p.plPLN ?? 0)}{fmt((p.plPLN ?? 0) / dispFx)} {currLabel}</span>,
    },
    {
      // Procent bez dzielenia przez kurs waluty wyświetlania — wcześniej przy
      // widoku w USD +10% pokazywało się jako +2,5%.
      key: 'returnPct', header: t('col_return'), align: 'right', sortable: true, firstDir: 'desc', mobile: 'aside',
      render: p => <span className={cx('font-semibold', p.returnPct >= 0 ? 'text-up' : 'text-down')}>{sign(p.returnPct)}{fmt(p.returnPct, 1)}%</span>,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Layers} label={t('num_positions')} value={positionsCount} />
        <Stat icon={TrendingUp} label={t('profitable')} value={withReturn.length ? profitable : '—'} tone={withReturn.length ? 'up' : undefined} />
        <Stat icon={TrendingDown} label={t('losing')} value={withReturn.length ? losing : '—'} tone={withReturn.length ? 'down' : undefined} />
        <Stat
          icon={Percent}
          label={t('avg_return')}
          value={avgReturn != null ? `${sign(avgReturn)}${fmt(avgReturn, 1)}%` : '—'}
          tone={avgReturn == null ? undefined : avgReturn >= 0 ? 'up' : 'down'}
        />
      </div>

      {/* Przy ≤ 10 pozycjach „najlepsze 5" i „najgorsze 5" to te same spółki
          w odwrotnej kolejności — wtedy jedna posortowana lista. */}
      {byReturn.length > 10 ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card collapsible collapseKey="best" title={t('best_positions')}>
            <Table columns={perfColumns} rows={best5} rowKey={p => p.id ?? p.symbol} />
          </Card>
          <Card collapsible collapseKey="worst" title={t('worst_positions')}>
            <Table columns={perfColumns} rows={worst5} rowKey={p => p.id ?? p.symbol} />
          </Card>
        </div>
      ) : (
        <Card collapsible collapseKey="by_return" title={t('positions_by_return')}>
          <Table columns={perfColumns} rows={byReturn} rowKey={p => p.id ?? p.symbol} defaultSort={{ key: 'returnPct', dir: 'desc' }} />
        </Card>
      )}

      {attr.positions.length > 0 && (() => {
        const items = attrBy === 'positions'
          ? attr.positions.map(r => ({ key: r.key, label: r.cfd ? `${r.symbol} · CFD` : r.symbol, total: r.total, parts: r }))
          : attrBy === 'sources'
            ? sources.parts.map(r => ({ key: r.key, label: t(`attr_src_${r.key}`), total: r.total, hint: t(`attr_src_${r.key}_hint`) }))
            : attr.sectors.map(r => ({ key: r.sector || '-', label: r.sector === CFD_SECTOR ? t('attr_src_cfd') : r.sector ? sectorLabel(r.sector, t) : t('attr_no_sector'), total: r.total }));
        if (attr.interest && attrBy !== 'sources') items.push({ key: 'interest', label: t('attr_src_interest'), total: attr.interest, hint: t('attr_src_interest_hint') });
        const maxAbs = Math.max(...items.map(i => Math.abs(i.total)), 1);
        return (
          <Card collapsible collapseKey="attribution"
            title={t('attr_title')}
            fullTitle={t('attr_title')}
            actions={<SegmentedControl aria-label={t('attr_title')} options={[{ value: 'positions', label: t('attr_by_positions') }, { value: 'sectors', label: t('attr_by_sectors') }, { value: 'sources', label: t('attr_by_sources') }]} value={attrBy} onChange={setAttrBy} />}
          >
            <Fold id="attribution" total={items.length}>{folded => (
            <div className="grid gap-2 px-4 py-3">
              <p className="text-tiny text-faint">{t(attrBy === 'sources' ? 'attr_src_desc' : 'attr_desc')}</p>
              {/* W skrócie oba końce: to największe zyski i straty robią wynik. */}
              {(folded ? [...items.slice(0, 5), null, ...items.slice(-5)] : items).map(i => (i === null ? (
                <p key="…" className="text-tiny text-faint">{t('attr_between').replace('{n}', items.length - 10)}</p>
              ) : (
                <div key={i.key} className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-3 text-small">
                  <span className="truncate font-semibold text-fg" title={i.hint}>{i.label}</span>
                  <span className="h-2.5 overflow-hidden rounded-full bg-panel-2" aria-hidden>
                    <span className={cx('block h-full rounded-full', i.total >= 0 ? 'bg-up' : 'bg-down')} style={{ width: `${Math.abs(i.total) / maxAbs * 100}%` }} />
                  </span>
                  <span
                    className={cx('text-right tabular-nums font-semibold', i.total >= 0 ? 'text-up' : 'text-down')}
                    title={i.parts && !isPrivate ? `${t('attr_unrealized')} ${fmt(i.parts.unrealized / dispFx)} · ${t('attr_realized')} ${fmt(i.parts.realized / dispFx)} · ${t('attr_dividends')} ${fmt(i.parts.dividends / dispFx)} ${currLabel}` : undefined}
                  >
                    <span className={blur}>{i.total / dispFx >= 0.5 ? '+' : ''}{fmt(Math.abs(i.total / dispFx) < 0.5 ? 0 : i.total / dispFx)} {currLabel}</span>
                    {attr.total > 0 && <span className="ml-1.5 font-normal text-faint">{Math.abs(i.total / attr.total * 100) < 0.5 ? '<1' : fmt(i.total / attr.total * 100, 0)}%</span>}
                  </span>
                </div>
              )))}
              <div className="mt-1 flex justify-between border-t border-line pt-2 text-small">
                <span className="text-dim">{t('attr_total')}</span>
                <span className={cx('font-semibold tabular-nums', attr.total >= 0 ? 'text-up' : 'text-down', blur)}>{sign(attr.total)}{fmt(attr.total / dispFx)} {currLabel}</span>
              </div>
            </div>
            )}</Fold>
          </Card>
        );
      })()}

      <PicksVsIndexCard positions={enriched} histFx={histFx} />

      {insights.length > 0 && (
        <Card collapsible collapseKey="insights" title={<span className="inline-flex items-center gap-2"><Sparkles size={15} aria-hidden className="text-accent-text" />{t('smart_insights')}</span>}>
          <div className="grid gap-3 p-4">
            <p className="text-small text-faint">{t('smart_insights_sub')}</p>
            {insights.map((ins, i) => {
              const tone = INSIGHT_TONE[ins.kind] ?? INSIGHT_TONE.info;
              const Icon = tone.icon;
              return (
                <div key={i} className={cx('rounded-card-sm border px-4 py-3', tone.box)}>
                  <div className="mb-1.5 flex items-center gap-2 text-[14px] font-semibold text-fg">
                    <Icon size={15} aria-hidden className={tone.iconClass} />
                    {ins.title}
                  </div>
                  <div className="text-small leading-relaxed text-dim">
                    {ins.lines.map((l, j) => (l === '' ? <div key={j} className="h-2" />
                      : l.startsWith('• ') ? <p key={j} className="flex gap-2"><span aria-hidden>•</span><span>{l.slice(2)}</span></p>
                        : <p key={j}>{l}</p>))}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
