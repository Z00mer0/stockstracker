import { Fragment, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, CalendarDays, ChevronRight, LineChart, Plus, Share2, SlidersHorizontal } from 'lucide-react';
import { useLanguage, useT } from '../../context/LanguageContext';
import HistoryChart from '../../components/HistoryChart';
import PortfolioHeatmap from '../../components/shared/PortfolioHeatmap';
import StackedAllocation from '../../components/shared/StackedAllocation';
import TickerLogo from '../../components/shared/TickerLogo';
import EtfBadge from '../../components/shared/EtfBadge.jsx';
import { ExtendedPct, ExtendedTotal } from '../../components/ExtendedHours';
import WrappedBanner from '../../components/WrappedBanner';
import HistoryRebuild from '../../components/HistoryRebuild';
import { Button, Card, EmptyState, SegmentedControl } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { formatNumber, formatPercent } from '../../utils/format.js';
import { topRows, daysUntil } from './mobileRows.js';

// Start na telefonie: majątek i wykres na górze, pod nimi skróty, trzy liczby
// i JEDNA lista spółek z przełącznikiem — wcześniej te same spółki były w
// pięciu kartach, a strona miała ponad cztery ekrany. Komputer ma swój układ
// (Dashboard.jsx); wszystkie liczby liczy Dashboard, tu jest tylko widok.
const ROWS = 5;

function Quick({ icon: Icon, label, onClick }) {
  return (
    <button type="button" onClick={onClick} className="flex min-w-0 flex-col items-center gap-1.5 text-ui leading-tight text-dim [@media(max-width:359px)]:text-tiny">
      <span className="grid h-12 w-12 place-items-center rounded-2xl border border-line bg-panel text-accent-text transition active:bg-panel-hover"><Icon size={21} aria-hidden /></span>
      {label}
    </button>
  );
}

function Fact({ label, value, valueClass, children, onClick }) {
  return (
    <button type="button" onClick={onClick} className="grid min-w-0 content-start gap-0.5 border-l border-line py-3 pl-3 text-left text-ui text-dim [@media(max-width:359px)]:pl-2 [@media(max-width:359px)]:text-[11px] first:border-l-0 first:pl-0">
      <span className="truncate">{label}</span>
      <span className={cx('truncate text-[16px] font-bold tabular-nums [@media(max-width:359px)]:text-[14px]', valueClass ?? 'text-fg')}>{value}</span>
      {children}
    </button>
  );
}

export default function MobileDashboard({
  kpi, dailyChange, valueHint, valueHintWarn, gainPLN, gainPct, irrLabel, nextDividend,
  positions, history, tf, setTf, tfOptions, blur, dispFx, currLabel, displayCurrency,
  onOpenStock, onEditCash, onShare, canAdd, alerts, start, goals, outside, wig20, dd,
  sections, onCustomize,
}) {
  const t = useT();
  const { locale } = useLanguage();
  const navigate = useNavigate();
  const [view, setView] = useState('today');
  const hide = blur && 'privacy-blur';

  const money = v => (v == null ? '—' : `${formatNumber(v / dispFx, 0, locale)} ${currLabel}`);
  // Trzy liczby w rzędzie: od miliona skrótem („1,59 mln zł”), bo pełna kwota się nie mieści.
  const brief = v => (Math.abs(v ?? 0) / dispFx >= 1e6 ? `${(v / dispFx).toLocaleString(locale, { notation: 'compact', maximumFractionDigits: 2 })} ${currLabel}` : money(v));
  const signed = v => (v == null ? '—' : `${v > 0 ? '+' : ''}${money(v)}`);
  const pct = (v, decimals = 2) => formatPercent(v, { locale, decimals });
  const tone = v => (v == null ? 'text-dim' : v >= 0 ? 'text-up' : 'text-down');

  const held = positions.filter(p => p.qty > 0);
  const rows = topRows(held, view, ROWS);
  const divPos = nextDividend && held.find(p => p.symbol === nextDividend.symbol);

  // Karty w kolejności z „Dostosuj Start”. Alerty stoją pod górą strony
  // (wykres, skróty, liczby), przed pierwszą zwykłą kartą.
  const blocks = {
    // Pusty portfel: bez wykresu, od razu skróty i zachęta poniżej.
    chart: (held.length > 0 || history.length >= 2) && (
        <>
          <div className="-mx-4 mt-2">
            {history.length >= 2
              ? <HistoryChart compact data={history} displayCurrency={displayCurrency} fxRate={dispFx} />
              : <EmptyState icon={LineChart} title={t('not_enough_history')} className="py-8" />}
          </div>
          <div className="seg-lg mt-1">
            <SegmentedControl block aria-label={t('portfolio_value_tf')} options={tfOptions} value={tf} onChange={setTf} />
          </div>
        </>
    ),
    // W cudzym portfelu bez dodawania (podgląd) i bez publicznego linku.
    quick: (
      <div className="mt-4 grid auto-cols-fr grid-flow-col gap-2">
        {canAdd && <Quick icon={Plus} label={t('add')} onClick={() => navigate('/?action=add')} />}
        <Quick icon={BarChart3} label={t('dash_session_gpw')} onClick={() => navigate('/market/gpw')} />
        <Quick icon={BarChart3} label={t('dash_session_us')} onClick={() => navigate('/market/us')} />
        {onShare && <Quick icon={Share2} label={t('dash_share')} onClick={onShare} />}
      </div>
    ),
    kpi: (
      <div className="my-4 grid grid-cols-[1fr_1.1fr_1fr] gap-x-1 border-y border-line">
        <Fact label={t('dash_gain')} value={<span className={hide || undefined}>{gainPLN > 0 && '+'}{brief(gainPLN)}</span>} valueClass={tone(gainPLN)} onClick={() => navigate('/closed')}>
          {gainPct != null && <span className={tone(gainPct)}>{pct(gainPct)}</span>}
          {irrLabel && <span className="truncate">{irrLabel}</span>}
        </Fact>
        <Fact label={t('dash_div_year')} value={<span className={hide || undefined}>{brief(kpi.annualDivPLN)}</span>} onClick={() => navigate('/dividends')}>
          <span className="truncate">{t('dash_net_12m')}</span>
        </Fact>
        <Fact label={t('dash_cash')} value={<span className={hide || undefined}>{brief(kpi.cashValue)}</span>} onClick={onEditCash}>
          {kpi.totalValue > 0 && <span className="truncate">{t('dash_of_total').replace('{n}', formatNumber(kpi.cashValue / kpi.totalValue * 100, 0, locale))}</span>}
        </Fact>
      </div>
    ),
    stocks: held.length > 0 && (
        <Card
          className="mb-4"
          title={t('dash_your_stocks')}
          actions={(
            <button type="button" onClick={() => navigate('/portfolio')} className="-my-2 flex min-h-11 items-center gap-0.5 text-[14px] font-semibold text-accent-text">
              {t('dash_all')} <ChevronRight size={16} aria-hidden />
            </button>
          )}
        >
          <div className="seg-lg px-4 pt-3">
            <SegmentedControl
              block
              aria-label={t('dash_your_stocks')}
              options={[{ value: 'today', label: t('dash_tab_today') }, { value: 'gain', label: t('dash_gain') }, { value: 'map', label: t('dash_tab_map') }]}
              value={view}
              onChange={setView}
            />
          </div>
          {view === 'map' ? (
            <div className="p-4"><PortfolioHeatmap positions={held} onOpen={onOpenStock} height={300} /></div>
          ) : (
            <ul className="divide-y divide-line px-4 py-1">
              {rows.map(p => {
                const change = view === 'today' ? p.dailyChg : p.plPLN;
                const share = p.valuePLN != null && kpi.positionsValue > 0 ? t('heatmap_share').replace('{n}', formatNumber(p.valuePLN / kpi.positionsValue * 100, 1, locale)) : null;
                return (
                  <li key={p.id ?? p.symbol}>
                    <button type="button" onClick={() => onOpenStock(p)} className="flex min-h-[60px] w-full items-center gap-3 text-left">
                      <TickerLogo symbol={p.symbol} size={38} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[15px] font-semibold text-fg"><span className="truncate">{p.symbol.replace('.WA', '')}</span><EtfBadge symbol={p.symbol} name={p.name} type={p.type} /></span>
                        <span className="block truncate text-ui text-dim">{p.name || share}</span>
                      </span>
                      <span className="shrink-0 text-right tabular-nums">
                        <span className={cx('block text-[15px] font-semibold text-fg', hide)}>{money(p.valuePLN)}</span>
                        <span className={cx('block text-[14px] font-semibold', tone(change), view === 'gain' && hide)}>
                          {change == null ? (view === 'today' && p.ext ? <ExtendedPct ext={p.ext} className="!text-ui" /> : '—') : view === 'today' ? pct(change) : signed(change)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
    ),
    wig20: wig20 && <div className="mb-4">{wig20}</div>,
    dd: dd && <div className="mb-4">{dd}</div>,
    outside,
    alloc: held.length > 0 && (
        <Card className="mb-4" title={t('sector_alloc')}>
          <div className="p-4">
            <StackedAllocation compact onOpenStock={onOpenStock} positions={positions} totalValue={kpi.positionsValue} currency={displayCurrency} fxRate={dispFx} />
          </div>
        </Card>
    ),
    nextdiv: nextDividend && (
        <button type="button" onClick={() => navigate('/dividends')} className="card mb-4 flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left">
          <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-card-sm bg-panel-2 text-accent-text"><CalendarDays size={18} aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold text-fg">{t('dash_next_div').replace('{sym}', nextDividend.symbol.replace('.WA', ''))}</span>
            <span className="block text-ui text-dim">
              {t('dash_ex_date').replace('{when}', new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(daysUntil(nextDividend.date), 'day'))}
            </span>
          </span>
          {divPos && nextDividend.amount > 0 && (
            <span className={cx('shrink-0 text-[15px] font-semibold tabular-nums text-fg', hide)}>
              {formatNumber(nextDividend.amount * divPos.qty, 2, locale)} {nextDividend.currency === 'PLN' ? 'zł' : nextDividend.currency}
            </span>
          )}
        </button>
    ),
    goals: (held.length > 0 || kpi.totalValue > 0) && goals,
  };
  const show = id => <Fragment key={id}>{blocks[id]}</Fragment>;
  const first = sections.findIndex(id => !['chart', 'quick', 'kpi'].includes(id));
  const top = first < 0 ? sections.length : first;

  return (
    <>
      <h1 className="sr-only">{t('nav_dashboard')}</h1>

      <button type="button" onClick={() => navigate('/portfolio')} className="block text-left">
        <span className="block text-ui text-dim">{t('portfolio_value')}</span>
        <span className={cx('block text-[38px] font-bold leading-tight tracking-tight tabular-nums text-fg', hide)}>{money(kpi.totalValue)}</span>
        {dailyChange.pln != null && !kpi.staleTotal && (
          <span className="block text-[15px] text-dim">
            <b className={tone(dailyChange.pln)}><span className={hide || undefined}>{signed(dailyChange.pln)}</span>{dailyChange.pct != null && ` (${pct(dailyChange.pct)})`}</b> {t('today')}
          </span>
        )}
        {!kpi.staleTotal && <ExtendedTotal positions={held} totalPLN={kpi.totalValue} fx={dispFx} label={currLabel} blur={blur} className="text-[14px]" />}
        {(valueHintWarn || dailyChange.pln == null) && valueHint !== t('today') && (
          <span className={cx('block text-ui', valueHintWarn ? 'text-warn' : 'text-dim')}>{valueHint}</span>
        )}
      </button>

      {sections.slice(0, top).map(show)}
      {alerts}
      {start}
      {held.length > 0 && <WrappedBanner compact />}
      <div className="mb-4 empty:hidden"><HistoryRebuild /></div>
      {sections.slice(top).map(show)}

      {held.length > 0 && (
        <div className="mb-4 text-center">
          <Button size="sm" variant="ghost" icon={SlidersHorizontal} onClick={onCustomize}>{t('cust_home_title')}</Button>
        </div>
      )}
    </>
  );
}
