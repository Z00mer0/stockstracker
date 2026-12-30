import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, CalendarRange, TrendingUp, TrendingDown, Wallet, Coins, ArrowLeftRight, FileText, Lock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePrivacy } from '../context/PrivacyContext';
import { useBilling } from '../context/BillingContext';
import { useLanguage, useT } from '../context/LanguageContext';
import { PageSkeleton } from '../components/RouteFallback';
import { usePortfolioMetrics } from '../hooks/usePortfolioMetrics';
import {
  monthlyReport, periodBounds, periodKind, periodMonths, periodOf, isPeriod, shiftPeriod, shiftMonth, changePct,
} from '../utils/monthlyReport.js';
import WealthScope from '../components/WealthScope.jsx';
import { useOutside, useWealthScope } from '../hooks/useBonds.js';
import { addOutside } from '../utils/outsideAssets.js';
import { useLiveSnapshots } from '../hooks/useLiveSnapshots.js';
import { snapshotRows, rebaseRows } from '../utils/capital.js';
import { fetchPriceOnDate } from '../utils/priceOnDate.js';
import { useMarketBench } from '../hooks/useMarketBench.js';
import { isCfd, normalizeType } from '../utils/transactions.js';
import TickerLogo from '../components/shared/TickerLogo';
import { Button, Card, EmptyState, IconButton, PageHeader, Stat } from '../components/ui';
import { cx } from '../components/ui/cx.js';
import { localDate, localMonth } from '../utils/localDate.js';
import ProGate from '../components/ProGate.jsx';
import StartActions from '../components/StartActions';

const PdfReportModal = lazy(() => import('../components/PdfReportModal'));

// Raport za miesiąc, kwartał albo rok: wynik bez wpłat, aktywność, najlepsze
// i najsłabsze spółki okresu i portfel na tle WIG20 i S&P 500. Otwierany też
// z pusha wysyłanego po zakończeniu okresu (?m=RRRR-MM, RRRR-Qn albo RRRR).
const thisMonth = () => localMonth();

export default function MonthlyReport() {
  const { isPro } = useBilling();
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const navigate = useNavigate();
  const { search } = useLocation();
  const { transactions, fxRates, cash, portfolio, displayCurrency, loading } = useApp();
  const outside = useOutside();
  const [scope, setScope] = useWealthScope();
  const { enrichPosition, histFx } = usePortfolioMetrics(portfolio, transactions, fxRates);
  const snapshots = useLiveSnapshots(enrichPosition);
  const param = new URLSearchParams(search).get('m');
  const month = isPeriod(param) ? param : shiftMonth(thisMonth(), -1);
  const kind = periodKind(month);
  const go = m => navigate(`/report?m=${m}`, { replace: true });

  // Zapisy akcji i gotówki, a przy „Cały majątek” z resztą majątku; null — same zapisy.
  // Portfel w innej walucie: kwoty w niej, po kursach z dni zapisów (rebaseRows).
  const whole = scope === 'all' && outside.rows.length > 0 && !(portfolio.length && snapshots.length < 2);
  const wealth = useMemo(() => {
    if (!whole && displayCurrency === 'PLN') return null;
    const cashPLN = Object.entries(cash ?? {}).reduce((s, [c, a]) => s + (a || 0) * (fxRates[c] ?? 1), 0);
    const rows = snapshotRows(snapshots, { transactions, fxRates, cashPLN, base: displayCurrency });
    return rebaseRows(whole ? addOutside(rows, outside.input, { listed: cashPLN, today: localDate() })
      : rows.map(r => (r.capitalEstimated ? { ...r, capital: null } : r)), displayCurrency, fxRates);
  }, [displayCurrency, whole, outside, snapshots, transactions, fxRates, cash]);
  const report = useMemo(
    () => monthlyReport({ snapshots: wealth ?? snapshots, transactions, fxRates, hist: histFx, month }),
    [wealth, snapshots, transactions, fxRates, histFx, month],
  );

  // Spółki miesiąca: posiadane dziś i sprzedane w tym miesiącu.
  const { prevEnd, start, end } = periodBounds(month);
  const today = localDate();
  const until = end < today ? end : today;
  const symbols = useMemo(() => {
    const sold = transactions.filter(x => normalizeType(x.type) === 'SELL' && !isCfd(x) && x.date >= start && x.date <= end).map(x => x.symbol);
    // Kupionych dopiero po tym okresie nie liczymy — wtedy jeszcze ich nie było.
    const later = s => { const own = transactions.filter(x => x.symbol === s); return own.length > 0 && own.every(x => x.date > end); };
    return [...new Set([...portfolio.filter(p => p.qty > 0).map(p => p.symbol), ...sold])].filter(s => s && !later(s)).slice(0, 30);
  }, [portfolio, transactions, start, end]);
  const [movers, setMovers] = useState(null);
  const bench = useMarketBench(report?.rows, { currency: displayCurrency, snapshots, fxRates });
  const [pdfOpen, setPdfOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setMovers(null);
    Promise.all(symbols.map(async s => {
      const [a, b] = await Promise.all([fetchPriceOnDate(s, prevEnd).catch(() => null), fetchPriceOnDate(s, until).catch(() => null)]);
      return { symbol: s, pct: changePct(a?.price, b?.price) };
    })).then(list => { if (!cancelled) setMovers(list.filter(m => m.pct != null).sort((x, y) => y.pct - x.pct)); });
    return () => { cancelled = true; };
  }, [symbols.join(','), prevEnd, until]); // eslint-disable-line react-hooks/exhaustive-deps

  const dispFx = fxRates[displayCurrency] ?? 1;
  const cur = displayCurrency === 'PLN' ? 'zł' : displayCurrency;
  const money = (v, sign = false) => `${sign && v > 0 ? '+' : ''}${(v / dispFx).toLocaleString(locale, { maximumFractionDigits: 0 })} ${cur}`;
  const pct = v => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
  const tone = v => (v == null ? 'text-faint' : v >= 0 ? 'text-up' : 'text-down');
  const q = Number(month.slice(6));
  const label = kind === 'year' ? month
    : kind === 'quarter' ? t('report_quarter_label').replace('{r}', ['I', 'II', 'III', 'IV'][q - 1]).replace('{n}', q).replace('{y}', month.slice(0, 4))
      : new Date(`${month}-15T12:00:00`).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  // Zmiana rodzaju: okres zawierający ostatni miesiąc obecnego wyboru (nie dalej niż dziś).
  const switchKind = k => {
    const last = periodMonths(month)[1];
    go(periodOf(last > thisMonth() ? thisMonth() : last, k));
  };
  const best = movers?.slice(0, 3) ?? [];
  const worst = movers ? [...movers].reverse().slice(0, 3).filter(m => !best.includes(m)) : [];

  const nav = (
    <div className="flex flex-wrap items-center gap-1">
      <div className="mr-1 flex gap-1" role="group" aria-label={t('report_period')}>
        {['month', 'quarter', 'year'].map(k => (
          <Button key={k} size="sm" variant={kind === k ? 'primary' : 'secondary'} aria-pressed={kind === k} onClick={() => kind !== k && switchKind(k)}>
            {t(`report_kind_${k}`)}
          </Button>
        ))}
      </div>
      <IconButton icon={ChevronLeft} label={t('report_prev')} onClick={() => go(shiftPeriod(month, -1))} />
      <IconButton icon={ChevronRight} label={t('report_next')} disabled={month >= periodOf(thisMonth(), kind)} onClick={() => go(shiftPeriod(month, 1))} />
    </div>
  );

  const range = report ? `${new Date(`${report.startDate}T12:00:00`).toLocaleDateString(locale)} → ${new Date(`${report.endDate}T12:00:00`).toLocaleDateString(locale)}${report.partial ? ` · ${t('report_partial')}` : ''}` : undefined;

  if (loading && !report) return <PageSkeleton />;

  const header = <PageHeader title={`${t(kind === 'month' ? 'report_title' : `report_title_${kind}`)} — ${label}`} subtitle={range} actions={nav} />;
  if (!isPro && kind !== 'month') return <div className="space-y-4">{header}<ProGate name="pro_f_report" /></div>;

  return (
    <div className="space-y-4">
      {header}
      {outside.rows.length > 0 && <WealthScope scope={scope} onChange={setScope} fixed={wealth?.at(-1)?.fixed > 0} />}
      {!report ? (
        <EmptyState icon={CalendarRange} title={t('report_empty')} description={t('report_empty_hint')} action={!portfolio.length && <StartActions />} className="py-16" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat blur={isPrivate} icon={report.result >= 0 ? TrendingUp : TrendingDown} label={t(report.net ? 'report_result' : 'report_value_change')}
              value={<span className={tone(report.result)}>{money(report.result, true)}</span>} hint={pct(report.pct)} />
            <Stat blur={isPrivate} blurHint={isPrivate} icon={Wallet} label={t('report_end_value')} value={money(report.endValue)} hint={`${t('report_start')}: ${money(report.startValue)}`} />
            <Stat blur={isPrivate} icon={ArrowLeftRight} label={t('report_flows')} value={report.net ? money(report.flows, true) : '—'} />
            <Stat blur={isPrivate} blurHint={isPrivate} icon={Coins} label={t('report_dividends')} value={money(report.dividends)} hint={`${t('report_realized')}: ${money(report.realized, true)}`} />
          </div>

          <Card title={t('report_vs_market')}>
            <div className="grid grid-cols-3 gap-3 px-4 py-3 text-center">
              {[[t('report_portfolio'), report.pct], ['WIG20', bench.wig20], ['S&P 500', bench.sp500]].map(([n, v]) => (
                <div key={n} className="grid gap-0.5">
                  <span className="text-small text-dim">{n}</span>
                  <span className={cx('text-lg font-bold tabular-nums', tone(v))}>{pct(v)}</span>
                </div>
              ))}
            </div>
            <p className="px-4 pb-3 text-center text-tiny text-faint">{t('bench_tr_note').replace('{cur}', cur)}</p>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            {[['report_best', best], ['report_worst', worst]].map(([k, list]) => (
              <Card key={k} title={t(k)}>
                <div className="grid">
                  {movers == null && <p className="px-4 py-3 text-small text-faint">{t('loading')}</p>}
                  {movers != null && list.length === 0 && <p className="px-4 py-3 text-small text-faint">—</p>}
                  {list.map(m => (
                    <div key={m.symbol} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
                      <TickerLogo symbol={m.symbol} />
                      <span className="min-w-0 flex-1 truncate font-semibold text-fg">{m.symbol}</span>
                      <span className={cx('font-semibold tabular-nums', tone(m.pct))}>{pct(m.pct)}</span>
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>

          <Card title={t('report_activity')}>
            <p className="px-4 py-3 text-small text-dim">
              {t('report_activity_line').replace('{buys}', report.buys).replace('{sells}', report.sells).replace('{fees}', isPrivate ? '•••' : money(report.fees))}
            </p>
          </Card>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => navigate('/history')}>{t('report_to_history')}</Button>
            <Button icon={isPro ? FileText : Lock} onClick={() => (isPro ? setPdfOpen(true) : navigate('/settings?section=plan'))}>{t(isPro ? 'pdf_title' : 'pdf_pro')}</Button>
          </div>
          {pdfOpen && (
            <Suspense fallback={null}>
              <PdfReportModal
                report={report} bench={bench} period={month} periodLabel={label} range={range} wealth={wealth} whole={whole}
                positions={portfolio.map(p => enrichPosition(p))} onClose={() => setPdfOpen(false)}
              />
            </Suspense>
          )}
        </>
      )}
    </div>
  );
}
