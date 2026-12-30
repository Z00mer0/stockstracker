import { formatNumber } from '../utils/format.js';
import { useState, useEffect, useRef, useMemo } from 'react';
import { ChartCandlestick, ChartLine, Maximize2, Minimize2, StickyNote, X } from 'lucide-react';
import FinancialsTab from './FinancialsTab';
import KeyStatsTab from './KeyStatsTab';
import SummaryTab from './SummaryTab';
import EtfTab from './EtfTab.jsx';
import { AiGate } from './ProGate.jsx';
import ErrorBoundary from './ErrorBoundary';
import { ExtendedPct } from './ExtendedHours';
import TickerLogo from './shared/TickerLogo';
import { useLanguage, useT } from '../context/LanguageContext';
import { useApp } from '../context/AppContext';
import { usePrivacy } from '../context/PrivacyContext';
import { useChart } from '../context/ChartContext';
import { getThesis, setThesis } from '../services/journalService';
import { alignBenchmark } from '../utils/benchmark.js';
import { useHistoricalFx } from '../hooks/useHistoricalFx.js';
import { positionStats } from '../utils/positionStats.js';
import { etfInfo } from '../utils/etf.js';
import { yahooSymbol } from '../utils/crypto.js';
import { calcAnnualDivPerShare, parseDividends } from '../services/dividendService.js';
import { fromQuote } from '../utils/quoteCurrency.js';
import { sessionDate } from '../utils/sessionDate.js';
import { Badge, Button, IconButton, Modal, SegmentedControl, Spinner, Tabs, TabPanel } from './ui';
import { cx } from './ui/cx.js';

const PERIODS_BASE = [
  { key: '1D', pl: '1D', en: '1D', days: 1 },
  { key: '1W', pl: '1T', en: '1W', days: 7 },
  { key: '1M', pl: '1M', en: '1M', days: 30 },
  { key: '3M', pl: '3M', en: '3M', days: 90 },
  { key: '6M', pl: '6M', en: '6M', days: 180 },
  { key: '1Y', pl: '1R', en: '1Y', days: 365 },
];

const BENCH_OPTS = [
  { key: null,       label: 'none' },
  { key: '^GSPC',    label: 'S&P 500' },
  { key: '^IXIC',    label: 'NASDAQ' },
  { key: 'PL:WIG20', label: 'WIG20' },
];
const CM = { top: 8, right: 8, bottom: 22, left: 56 };
const DEFAULT_CHART_H = 200;

// avgPrice i trades (utils/positionStats.js) — średnia cena pozycji jako
// linia przerywana i Twoje kupna/sprzedaże jako znaczniki na wykresie dziennym.
function MiniChart({ data, symbol, period, benchData = [], benchLabel = '', currency = '', isIntraday = false, height: CHART_H = DEFAULT_CHART_H, avgPrice = null, trades = [], prevClose = null }) {
  const { locale } = useLanguage();
  const t = useT();
  const containerRef = useRef(null);
  const [width, setWidth] = useState(440);
  const [hoverIdx, setHoverIdx] = useState(null);

  useEffect(() => {
    const obs = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    if (containerRef.current) obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, []);

  const periodData = useMemo(() => {
    if (isIntraday) return data;
    const p = PERIODS_BASE.find(x => x.key === period);
    if (!p) return data;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - p.days);
    const cutStr = cutoff.toISOString().slice(0, 10);
    return data.filter(d => d.date >= cutStr);
  }, [data, period, isIntraday]);

  // Indeks dopasowany po dacie (utils/benchmark.js); wykres zaczyna się od
  // pierwszego dnia, dla którego są oba notowania.
  const aligned = useMemo(
    () => (benchData.length ? alignBenchmark(periodData, benchData) : null),
    [periodData, benchData],
  );
  const start = aligned ? Math.max(0, aligned.stockPct.findIndex(v => v != null)) : 0;
  const showBench = !!aligned && aligned.stockPct.length - start >= 2;
  const filtered = showBench ? periodData.slice(start) : periodData;

  if (filtered.length < 2) return <div ref={containerRef} style={{ height: CHART_H + CM.top + CM.bottom }} />;

  const chartW = width - CM.left - CM.right;
  const VOL_H = 22;
  const volData = filtered.map(d => d.volume ?? 0);
  const hasVol = !showBench && volData.some(v => v > 0);
  const totalH = CHART_H + CM.top + (hasVol ? VOL_H + 4 : 0) + CM.bottom;

  const stockValues = showBench ? aligned.stockPct.slice(start) : filtered.map(d => d.price);
  const benchValues = showBench ? aligned.benchPct.slice(start) : [];

  const showAvg = !showBench && !isIntraday && avgPrice > 0;
  // Transakcje z okresu wykresu, przypięte do pierwszej sesji w dniu
  // transakcji lub po nim (weekendowy wpis trafia na poniedziałek).
  const marks = [];
  if (!showBench && !isIntraday) {
    const first = filtered[0].date, last = filtered[filtered.length - 1].date;
    for (const tr of trades) {
      if (tr.date < first || tr.date > last) continue;
      const i = filtered.findIndex(d => d.date >= tr.date);
      if (i >= 0) marks.push({ ...tr, i });
    }
  }
  const allValues = showBench ? [...stockValues, ...benchValues]
    : [...stockValues, ...(showAvg ? [avgPrice] : []), ...marks.map(m => m.price)];
  const minP = Math.min(...allValues);
  const maxP = Math.max(...allValues);
  const range = maxP - minP || 1;
  const pad = range * 0.1;
  const yMin = minP - pad;
  const yMax = maxP + pad;
  const rawStep = (yMax - yMin) / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const niceNorm = rawStep / magnitude;
  const niceStep = niceNorm <= 1 ? 1 : niceNorm <= 2 ? 2 : niceNorm <= 5 ? 5 : 10;
  const step = niceStep * magnitude;
  const niceMin = Math.floor(yMin / step) * step;
  const yTicks = Array.from({ length: 10 }, (_, i) => niceMin + i * step)
    .filter(v => v >= yMin && v <= yMax);
  const yDecimals = showBench ? 1 : (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);

  const xScale = i => CM.left + (i / (filtered.length - 1)) * chartW;
  const yScale = v => CM.top + CHART_H - ((v - yMin) / (yMax - yMin)) * CHART_H;

  const pathOf = values => values.map((v, i) =>
    `${i === 0 ? 'M' : 'L'}${xScale(i).toFixed(1)},${yScale(v).toFixed(1)}`
  ).join(' ');
  const linePath = pathOf(stockValues);
  const areaPath = showBench ? null : `${linePath} L${xScale(filtered.length - 1).toFixed(1)},${(CM.top + CHART_H).toFixed(1)} L${CM.left.toFixed(1)},${(CM.top + CHART_H).toFixed(1)} Z`;
  const benchPath = showBench ? pathOf(benchValues) : null;

  // Kolory z tokenów motywu (wcześniej na sztywno — siatka ginęła w jasnym).
  // Jeden dzień liczymy od wczorajszego zamknięcia, tak jak zmianę w nagłówku.
  const oneDay = period === '1D';
  const isUp = stockValues[stockValues.length - 1] >= (oneDay && prevClose ? prevClose : stockValues[0]);
  const lineColor = isUp ? 'var(--up)' : 'var(--down)';
  const muted = 'var(--text-faint)';

  const labelStep = Math.max(1, Math.floor(filtered.length / 5));
  const MIN_LABEL_GAP = 52;
  const dateLabels = filtered
    .map((d, i) => ({ i, date: d.date, time: d.time }))
    .filter((_, i) => i % labelStep === 0 || i === filtered.length - 1)
    .filter((dl, li, arr) => {
      if (li === arr.length - 1) return true;
      return xScale(arr[li + 1].i) - xScale(dl.i) >= MIN_LABEL_GAP;
    });

  const handleMouseMove = (e) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = (e.clientX - rect.left) * (width / rect.width);
    const relX = mx - CM.left;
    if (relX < 0 || relX > chartW) { setHoverIdx(null); return; }
    setHoverIdx(Math.max(0, Math.min(filtered.length - 1, Math.round((relX / chartW) * (filtered.length - 1)))));
  };
  const fmtDay = d => d.slice(5).split('-').reverse().join('.');
  const signedPct = v => `${v >= 0 ? '+' : ''}${formatNumber(v, 2, locale)}%`;

  return (
    <div ref={containerRef} className="relative w-full min-w-0 overflow-hidden" onMouseMove={handleMouseMove} onMouseLeave={() => setHoverIdx(null)}>
      {showBench && (
        <div className="mb-1 flex gap-3 text-tiny" style={{ paddingLeft: CM.left }}>
          <span className="flex items-center gap-1">
            <svg width={16} height={2} aria-hidden><line x1={0} y1={1} x2={16} y2={1} style={{ stroke: lineColor }} strokeWidth={2} /></svg>
            <span className="text-dim">{symbol}</span>
          </span>
          <span className="flex items-center gap-1">
            <svg width={16} height={2} aria-hidden><line x1={0} y1={1} x2={16} y2={1} style={{ stroke: muted }} strokeWidth={1.5} strokeDasharray="3,2" /></svg>
            <span className="text-faint">{benchLabel}</span>
          </span>
        </div>
      )}
      <svg width={width} height={totalH} role="img" aria-label={`${symbol} ${showBench ? `vs ${benchLabel}` : ''}`}>
        <defs>
          <linearGradient id="sdm-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: lineColor, stopOpacity: 0.2 }} />
            <stop offset="100%" style={{ stopColor: lineColor, stopOpacity: 0.02 }} />
          </linearGradient>
        </defs>
        {yTicks.map((v, i) => {
          const y = yScale(v);
          return (
            <g key={i}>
              <line x1={CM.left} y1={y} x2={CM.left + chartW} y2={y} style={{ stroke: 'var(--border)' }} strokeWidth={1} />
              <text x={CM.left - 6} y={y + 3} style={{ fill: muted, fontFamily: 'var(--font-mono)' }} fontSize={11} textAnchor="end">
                {showBench
                  ? `${v >= 0 ? '+' : ''}${formatNumber(v, yDecimals)}%`
                  : v.toLocaleString(locale, { minimumFractionDigits: yDecimals, maximumFractionDigits: yDecimals })}
              </text>
            </g>
          );
        })}
        {areaPath && <path d={areaPath} fill="url(#sdm-area)" />}
        {benchPath && <path d={benchPath} fill="none" style={{ stroke: muted }} strokeWidth={1.5} strokeDasharray="4,3" strokeLinejoin="round" />}
        <path d={linePath} fill="none" style={{ stroke: lineColor }} strokeWidth={1.5} strokeLinejoin="round" />
        <circle cx={xScale(filtered.length - 1)} cy={yScale(stockValues[stockValues.length - 1])} r={3} style={{ fill: lineColor }} />
        {showAvg && (
          <g>
            <line x1={CM.left} x2={CM.left + chartW} y1={yScale(avgPrice)} y2={yScale(avgPrice)} style={{ stroke: 'var(--accent)' }} strokeWidth={1} strokeDasharray="5,4" />
            <text x={CM.left + 4} y={yScale(avgPrice) - 4} style={{ fill: 'var(--accent-text, var(--accent))' }} fontSize={11}>
              {t('avg_abbr')} {avgPrice.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </text>
          </g>
        )}
        {marks.map((m, k) => {
          const x = xScale(m.i), y = yScale(m.price);
          // Kupno: trójkąt w górę, sprzedaż: w dół — rozróżnialne bez koloru.
          const d = m.type === 'BUY' ? `M${x},${y - 6} L${x + 5},${y + 3} L${x - 5},${y + 3} Z` : `M${x},${y + 6} L${x + 5},${y - 3} L${x - 5},${y - 3} Z`;
          return <path key={k} d={d} style={{ fill: m.type === 'BUY' ? 'var(--up)' : 'var(--down)', stroke: 'var(--panel)' }} strokeWidth={1.5} />;
        })}
        {hasVol && (() => {
          const maxVol = Math.max(...volData, 1);
          const barW = Math.max(1, chartW / filtered.length * 0.7);
          const volY0 = CM.top + CHART_H + 4;
          return volData.map((v, i) => {
            const bh = Math.max(1, (v / maxVol) * (VOL_H - 2));
            return <rect key={i} x={xScale(i) - barW / 2} y={volY0 + (VOL_H - 2) - bh} width={barW} height={bh} style={{ fill: lineColor }} fillOpacity={0.25} />;
          });
        })()}
        {dateLabels.map(({ i, date, time }, li) => {
          const anchor = li === 0 ? 'start' : li === dateLabels.length - 1 ? 'end' : 'middle';
          return <text key={i} x={xScale(i)} y={totalH - 4} style={{ fill: muted }} fontSize={11} textAnchor={anchor}>{oneDay && time ? time : fmtDay(date)}</text>;
        })}
        {hoverIdx !== null && (
          <>
            <line x1={xScale(hoverIdx)} y1={CM.top} x2={xScale(hoverIdx)} y2={CM.top + CHART_H} style={{ stroke: 'var(--border-strong, var(--border))' }} strokeWidth={1} strokeDasharray="3,2" />
            <circle cx={xScale(hoverIdx)} cy={yScale(stockValues[hoverIdx])} r={4} style={{ fill: lineColor, stroke: 'var(--panel)' }} strokeWidth={2} />
          </>
        )}
      </svg>
      {hoverIdx !== null && (() => {
        const d = filtered[hoverIdx];
        const x = xScale(hoverIdx);
        const tooltipLeft = x + 10 + 120 < width ? x + 10 : x - 130;
        return (
          <div className="pointer-events-none absolute z-10 min-w-[100px] rounded-card-sm border border-line bg-panel px-2.5 py-1.5 text-tiny shadow-pop" style={{ top: CM.top + 4, left: tooltipLeft }}>
            <div className="mb-0.5 text-faint">{fmtDay(d.date)}{d.time ? ` ${d.time}` : ''}</div>
            <div className="font-mono font-semibold text-fg">
              {showBench
                ? signedPct(stockValues[hoverIdx])
                : d.price.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (currency ? ` ${currency}` : '')}
            </div>
            {showBench && <div className="font-mono text-faint">{benchLabel} {signedPct(benchValues[hoverIdx])}</div>}
            {/* Przy roku na wąskim ekranie dzień ma ułamek piksela — łapiemy
                znaczniki w promieniu ok. 4 px od kursora. */}
            {marks.filter(m => Math.abs(xScale(m.i) - xScale(hoverIdx)) <= 4).map((m, k) => (
              <div key={k} className={cx('mt-0.5 font-semibold', m.type === 'BUY' ? 'text-up' : 'text-down')}>
                {t(m.type === 'BUY' ? 'type_buy' : 'type_sell')} {m.qty.toLocaleString(locale, { maximumFractionDigits: 4 })} × {m.price.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            ))}
            {hasVol && d.volume > 0 && (
              <div className="mt-0.5 text-faint">
                {d.volume >= 1_000_000 ? formatNumber(d.volume / 1_000_000, 1) + 'M' : d.volume >= 1000 ? Math.round(d.volume / 1000) + 'K' : String(d.volume)}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}

// item.index: indeks giełdowy — sam wykres, bez wskaźników, sprawozdań i notatek.
// Błąd przy jednej spółce zostaje w oknie: każda zakładka ma własną granicę, a całość jeszcze jedną
// (okno otwiera się też z wyszukiwarki i powiadomień, poza granicą błędów strony).
export default function StockDetailModal(props) {
  const t = useT();
  return (
    <ErrorBoundary
      name="stock-modal"
      resetKey={props.item?.symbol}
      fallback={<Modal size="sm" title={props.item?.symbol ?? ''} description={`${t('err_boundary_title')}. ${t('err_boundary_hint')}`} onClose={props.onClose} />}
    >
      <StockDetail {...props} />
    </ErrorBoundary>
  );
}

function StockDetail({ item, totalPortfolioValue = 0, initialPeriod = '3M', onClose }) {
  const { locale } = useLanguage();
  const t = useT();
  const { isPrivate } = usePrivacy();
  const { displayCurrency, fxRates, transactions = [] } = useApp();
  const { openChart } = useChart();
  const histFx = useHistoricalFx(transactions);
  const stats = useMemo(() => positionStats(transactions, item.symbol, fxRates, histFx), [transactions, item.symbol, fxRates, histFx]);
  const dispFx = fxRates?.[displayCurrency] ?? 1;
  const dispCurrLabel = displayCurrency === 'PLN' ? 'zł' : displayCurrency;
  const PERIODS = PERIODS_BASE.map(p => ({ ...p, label: locale === 'pl-PL' ? p.pl : p.en }));
  const [chartData, setChartData] = useState([]);
  const [chartLoading, setChartLoading] = useState(true);
  const [chartPeriod, setChartPeriod] = useState(initialPeriod);
  const [benchSymbol, setBenchSymbol] = useState(null);
  const [benchData, setBenchData] = useState([]);
  const [benchLoading, setBenchLoading] = useState(false);
  // Waluta z pozycji; spółka otwarta z wyszukiwarki — z notowań (ETF z Frankfurtu to euro).
  const [quoteCcy, setQuoteCcy] = useState(null);
  // Nazwa i rodzaj z notowań: fundusz otwarty z wyszukiwarki też ma być oknem ETF-u.
  const [quoteMeta, setQuoteMeta] = useState({});
  // Nieznana zostaje pusta: lepiej bez waluty niż z fałszywym „USD”.
  const currency = item.currency || quoteCcy || (item.symbol?.endsWith('.WA') ? 'PLN' : '');
  const [prePost, setPrePost] = useState(false);
  const [intradayData, setIntradayData] = useState([]);
  const [intradayLoading, setIntradayLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('wykres');
  const [financialsMounted, setFinancialsMounted] = useState(false);
  const [wskaznikMounted, setWskaznikMounted] = useState(false);
  const [summaryMounted, setSummaryMounted] = useState(false);
  const [note, setNote] = useState('');
  const noteTimer = useRef(null);
  const pendingNote = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Zapis tezy na serwer z opóźnieniem, żeby nie POST-ować przy każdej literze
  function updateNote(text) {
    setNote(text);
    clearTimeout(noteTimer.current);
    pendingNote.current = { symbol: item.symbol, text };
    noteTimer.current = setTimeout(() => {
      pendingNote.current = null;
      setThesis(item.symbol, text).catch(() => {});
    }, 800);
  }
  // Zamknięcie okna w trakcie odliczania zapisuje od razu — wcześniej timer
  // był tylko kasowany i ostatnie słowa notatki przepadały.
  useEffect(() => () => {
    clearTimeout(noteTimer.current);
    const p = pendingNote.current;
    if (p) setThesis(p.symbol, p.text).catch(() => {});
  }, []);

  function switchTab(tab) {
    setActiveTab(tab);
    if (tab === 'finanse') setFinancialsMounted(true);
    if (tab === 'wskazniki') setWskaznikMounted(true);
    if (tab === 'ai') setSummaryMounted(true);
  }

  useEffect(() => {
    setActiveTab('wykres');
    setFinancialsMounted(false);
    setWskaznikMounted(false);
    setSummaryMounted(false);
    setBenchSymbol(null);
    setBenchData([]);
    let cancelled = false;
    if (!item.index) getThesis(item.symbol).then(text => { if (!cancelled) setNote(text); }).catch(() => {});
    return () => { cancelled = true; };
  }, [item.symbol, item.index]);

  // Polskie indeksy: Yahoo ma tylko bieżącą sesję, historia z Bankiera (api/bench-pl).
  const plIndex = item.index && item.symbol.endsWith('.WA') ? item.symbol.slice(0, -3) : null;

  // Każde pobieranie ma flagę `cancelled`: odpowiedź, która przyszła po zmianie spółki, zakresu
  // albo indeksu, rysowała poprzednie dane pod nowym podpisem.
  useEffect(() => {
    let cancelled = false;
    const cancel = () => { cancelled = true; };
    setChartLoading(true);
    setChartData([]);                                        // kurs i waluta poprzedniej spółki
    setQuoteCcy(null);
    setQuoteMeta({});
    if (plIndex) {
      fetch(`/api/bench-pl?s=${plIndex}`, { signal: AbortSignal.timeout(15000) })
        .then(r => r.json())
        .then(pts => { if (!cancelled && Array.isArray(pts)) setChartData(pts.slice(-260)); })
        .catch(() => {})
        .finally(() => { if (!cancelled) setChartLoading(false); });
      return cancel;
    }
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(item.symbol))}?interval=1d&range=1y&events=div`;
    fetch(`/api/proxy?url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(10000),
      })
      .then(r => r.json())
      .then(json => {
        const result = json?.chart?.result?.[0];
        if (!result) return;
        const timestamps = result.timestamp ?? [];
        const closes  = result.indicators?.quote?.[0]?.close  ?? [];
        const volumes = result.indicators?.quote?.[0]?.volume ?? [];
        const pts = timestamps
          .map((ts, i) => ({ date: sessionDate(ts, result.meta), price: fromQuote(closes[i], result.meta?.currency).price, volume: volumes[i] ?? null }))
          .filter(p => p.price != null);
        if (cancelled) return;
        setQuoteCcy(fromQuote(1, result.meta?.currency).currency);
        const inQuote = v => fromQuote(v, result.meta?.currency).price;
        setQuoteMeta({
          name: result.meta?.longName, type: result.meta?.instrumentType,
          low52: inQuote(result.meta?.fiftyTwoWeekLow), high52: inQuote(result.meta?.fiftyTwoWeekHigh),
          dividend: calcAnnualDivPerShare(parseDividends(result)),
        });
        setChartData(pts);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setChartLoading(false); });
    return cancel;
  }, [item.symbol, plIndex]);

  // Wykres dnia (co 5 minut) oraz handel przed i po sesji (1W co 30 minut, 1M co godzinę)
  useEffect(() => {
    const shortPeriod = chartPeriod === '1W' || chartPeriod === '1M';
    const oneDay = chartPeriod === '1D';
    if (!oneDay && (!prePost || !shortPeriod)) { setIntradayData([]); return; }
    let cancelled = false;
    setIntradayLoading(true);
    const range    = oneDay ? '1d' : chartPeriod === '1W' ? '5d' : '1mo';
    const interval = oneDay ? '5m' : chartPeriod === '1W' ? '30m' : '1h';
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(item.symbol))}?interval=${interval}&range=${range}&includePrePost=${prePost}`;
    fetch(`/api/proxy?url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(12000),
      })
      .then(r => r.json())
      .then(json => {
        const result = json?.chart?.result?.[0];
        if (!result) return;
        const timestamps = result.timestamp ?? [];
        const closes  = result.indicators?.quote?.[0]?.close  ?? [];
        const volumes = result.indicators?.quote?.[0]?.volume ?? [];
        const tz = result.meta?.exchangeTimezoneName || 'Europe/Warsaw';
        const pts = timestamps.map((ts, i) => {
          const dt = new Date(ts * 1000);
          const date = sessionDate(ts, result.meta);
          const time = dt.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone: tz });
          return { date, time, price: fromQuote(closes[i], result.meta?.currency).price, volume: volumes[i] ?? null };
        }).filter(p => p.price != null);
        if (!cancelled) setIntradayData(pts);
      })
      .catch(() => { if (!cancelled) setIntradayData([]); })
      .finally(() => { if (!cancelled) setIntradayLoading(false); });
    return () => { cancelled = true; };
  }, [prePost, chartPeriod, item.symbol, locale]);

  useEffect(() => {
    if (!benchSymbol) { setBenchData([]); setBenchLoading(false); return; }
    let cancelled = false;
    const apply = pts => { if (!cancelled) setBenchData(pts); };
    const done = () => { if (!cancelled) setBenchLoading(false); };
    setBenchLoading(true);
    const authHeader = { };
    if (benchSymbol.startsWith('PL:')) {
      const sym = benchSymbol.slice(3);
      fetch(`/api/bench-pl?s=${sym}`, { signal: AbortSignal.timeout(15000), headers: authHeader })
        .then(r => r.json())
        .then(json => apply(Array.isArray(json) ? json : []))
        .catch(() => apply([]))
        .finally(done);
    } else {
      const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(benchSymbol)}?interval=1d&range=1y`;
      fetch(`/api/proxy?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(10000), headers: authHeader })
        .then(r => r.json())
        .then(json => {
          const result = json?.chart?.result?.[0];
          if (!result) return;
          const timestamps = result.timestamp ?? [];
          const closes = result.indicators?.quote?.[0]?.close ?? [];
          const pts = timestamps
            .map((ts, i) => ({ date: sessionDate(ts, result.meta), price: closes[i] }))
            .filter(p => p.price != null);
          apply(pts);
        })
        .catch(() => apply([]))
        .finally(done);
    }
    return () => { cancelled = true; };
  }, [benchSymbol]);

  const currentPrice = chartData.length > 0 ? chartData[chartData.length - 1].price : null;
  const prevClose = chartData.length > 1 ? chartData[chartData.length - 2].price : null;
  const dayChangePct = currentPrice != null && prevClose > 0 ? ((currentPrice - prevClose) / prevClose) * 100 : null;
  // Ostatnia sesja nie dzisiaj (weekend, święto, przed otwarciem) — zmiana
  // jest z tamtego dnia. Bez daty wyglądała na dzisiejszą, a Portfel w tym
  // samym czasie pokazuje „—" (dziś zmiany nie ma).
  const lastSession = chartData.length > 0 ? chartData[chartData.length - 1].date : null;
  const pastSession = lastSession && lastSession !== new Date().toLocaleDateString('sv-SE')
    ? new Date(`${lastSession}T12:00:00`).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })
    : null;
  const firstPrice = chartData.length > 0 ? chartData[0].price : null;
  const yearChangePct = currentPrice != null && firstPrice != null && firstPrice > 0
    ? ((currentPrice - firstPrice) / firstPrice) * 100 : null;

  const shortPeriod = !item.index && ['1D', '1W', '1M'].includes(chartPeriod);
  const isIntraday = chartPeriod === '1D' || (prePost && shortPeriod);
  const activeData = isIntraday ? intradayData : chartData;
  const fmt2 = n => n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const plPct = item.costPLN > 0 && item.plPLN != null ? (item.plPLN / item.costPLN) * 100 : null;

  const type = item.type ?? quoteMeta.type;
  const etf = item.index ? null : etfInfo(item.symbol, item.name || quoteMeta.name, type);
  const name = item.name || etf?.name;

  const header = (
    <span className="flex items-center gap-3">
      {item.index
        ? <span className="grid size-10 shrink-0 place-items-center rounded-card-sm bg-panel-2 text-dim"><ChartLine size={20} aria-hidden /></span>
        : <TickerLogo symbol={item.symbol} size={40} />}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-1.5 text-[16px] [overflow-wrap:anywhere] font-bold text-fg">
          {item.index ? item.name : item.symbol}
          {etf && <Badge tone="info">ETF</Badge>}
          {type === 'EQUITY' && !etf && <Badge>{t('sd_stock')}</Badge>}
        </span>
        {name && !item.index && <span className="block truncate text-small font-normal text-faint">{name}</span>}
      </span>
      {currentPrice != null && (
        <span className="shrink-0 text-right">
          <span className="block font-mono text-[18px] font-bold tracking-tight text-fg">{fmt2(currentPrice)}{item.index ? '' : ` ${currency}`}</span>
          {dayChangePct != null && (
            <span className={cx('block text-ui font-semibold', pastSession ? 'text-faint' : dayChangePct >= 0 ? 'text-up' : 'text-down')}>
              {dayChangePct >= 0 ? '▲' : '▼'} {formatNumber(Math.abs(dayChangePct), 2, locale)}%
              {pastSession && <span className="font-normal"> · {pastSession}</span>}
            </span>
          )}
          {!prePost && <ExtendedPct ext={item.ext} price className="block" />}
        </span>
      )}
      <IconButton
        icon={isFullscreen ? Minimize2 : Maximize2}
        label={isFullscreen ? t('sd_exit_fullscreen') : t('sd_fullscreen')}
        size="sm"
        className="max-md:hidden"
        onClick={() => setIsFullscreen(f => !f)}
      />
    </span>
  );

  const chartLoadingBox = (
    <div className="grid place-items-center" style={{ height: DEFAULT_CHART_H + CM.top + CM.bottom }}>
      <Spinner size="sm" label={t('loading')} />
    </div>
  );

  return (
    <Modal size={isFullscreen ? 'full' : 'lg'} title={header} onClose={onClose}>
      {/* minmax(0,1fr): bez tego szeroki wykres (svg) i paski wyboru
          rozpychały kolumnę poza arkusz na telefonie. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
        {item.qty !== 0 && item.qty != null && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-card-sm bg-panel-2 px-3 py-2 text-small text-dim">
            <span>
              <span className="privacy-blur">
                {item.qty.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: 4 })} {t('sd_units')}
                {item.avgPrice != null && <> · {t('avg_abbr')} {fmt2(item.avgPrice)} {currency}</>}
              </span>
              {item.valuePLN != null && totalPortfolioValue > 0 && (
                <> · {formatNumber(((item.valuePLN / totalPortfolioValue) * 100), 1, locale)}% {t('of_portfolio')}</>
              )}
              {item.qty > 0 && stats.since && (
                <> · {t('held_since')
                  .replace('{date}', new Date(`${stats.since}T12:00:00`).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' }))
                  .replace('{days}', Math.max(0, Math.round((Date.now() - Date.parse(`${stats.since}T12:00:00`)) / 86400000)))}</>
              )}
            </span>
            {item.plPLN != null && (
              <span className={cx('ml-auto font-semibold tabular-nums', item.plPLN >= 0 ? 'text-up' : 'text-down')}>
                <span className="privacy-blur">{item.plPLN >= 0 ? '+' : ''}{fmt2(item.plPLN / dispFx)} {dispCurrLabel}</span>
                {plPct != null && <span className="font-normal opacity-80"> ({plPct >= 0 ? '+' : ''}{formatNumber(plPct, 1, locale)}%)</span>}
              </span>
            )}
            {/* Ile z wyniku to spółka, a ile kurs waluty (fxDecompose). */}
            {item.fxEffectPLN != null && item.stockEffectPLN != null && (
              <span className="privacy-blur basis-full text-right text-tiny">
                {t(etf ? 'fx_split_fund' : 'fx_split_stock')}{' '}
                <span className={cx('whitespace-nowrap font-semibold tabular-nums', item.stockEffectPLN >= 0 ? 'text-up' : 'text-down')}>
                  {item.stockEffectPLN >= 0 ? '+' : ''}{fmt2(item.stockEffectPLN / dispFx)} {dispCurrLabel}
                </span>
                {' · '}{t('fx_split_fx').replace('{ccy}', currency)}{' '}
                <span className={cx('whitespace-nowrap font-semibold tabular-nums', item.fxEffectPLN >= 0 ? 'text-up' : 'text-down')}>
                  {item.fxEffectPLN >= 0 ? '+' : ''}{fmt2(item.fxEffectPLN / dispFx)} {dispCurrLabel}
                </span>
              </span>
            )}
            {/* Wynik z dywidendami — sam kurs nie mówi, ile pozycja zarobiła. */}
            {item.plPLN != null && stats.dividendsPLN > 0 && (() => {
              const total = item.plPLN + stats.dividendsPLN;
              const pct = item.costPLN > 0 ? (total / item.costPLN) * 100 : null;
              return (
                <span className="basis-full text-right text-tiny">
                  {t('with_dividends')} (<span className="privacy-blur">{fmt2(stats.dividendsPLN / dispFx)} {dispCurrLabel}</span>):{' '}
                  <span className={cx('font-semibold tabular-nums', total >= 0 ? 'text-up' : 'text-down')}>
                    <span className="privacy-blur">{total >= 0 ? '+' : ''}{fmt2(total / dispFx)} {dispCurrLabel}</span>
                    {pct != null && <span className="font-normal opacity-80"> ({pct >= 0 ? '+' : ''}{formatNumber(pct, 1, locale)}%)</span>}
                  </span>
                </span>
              );
            })()}
          </div>
        )}

        {!item.index && <Tabs
          id="sd"
          value={activeTab}
          onChange={switchTab}
          tabs={[
            { value: 'wykres', label: t('tab_chart') },
            // Fundusz nie ma zysku na akcję ani sprawozdań — ma opłatę i skład.
            ...(etf ? [{ value: 'fundusz', label: t('tab_fund') }] : [
              { value: 'wskazniki', label: t('tab_indicators') },
              { value: 'finanse', label: t('tab_financials') },
              { value: 'ai', label: 'AI' },
            ]),
            { value: 'notatki', label: t('tab_notes'), icon: note ? StickyNote : undefined },
          ]}
        />}

        <TabPanel tabsId="sd" value={activeTab}>
          {activeTab === 'wykres' && (
            <ErrorBoundary name="stock-chart" resetKey={`${chartPeriod}${benchSymbol ?? ''}`}>{chartLoading ? chartLoadingBox : chartData.length >= 2 || isIntraday ? (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
                {isIntraday && intradayLoading
                  ? chartLoadingBox
                  : isIntraday && intradayData.length < 2 ? <p className="py-3 text-small text-faint">{t('no_chart_data')}</p> : (
                    <MiniChart
                      data={activeData}
                      symbol={item.symbol}
                      period={chartPeriod}
                      benchData={isIntraday ? [] : benchData}
                      benchLabel={BENCH_OPTS.find(b => b.key === benchSymbol)?.label ?? ''}
                      currency={item.index ? '' : currency}
                      prevClose={prevClose}
                      isIntraday={isIntraday}
                      height={isFullscreen ? 440 : DEFAULT_CHART_H}
                      avgPrice={item.qty > 0 && !isPrivate ? item.avgPrice : null}
                      trades={isPrivate ? [] : stats.trades}
                    />
                  )}
                <div className="flex flex-wrap items-center gap-2">
                  <SegmentedControl
                    aria-label={t('sd_period')}
                    options={PERIODS.map(p => ({ value: p.key, label: p.label }))}
                    value={chartPeriod}
                    onChange={setChartPeriod}
                  />
                  {shortPeriod && (
                    <Button size="sm" variant={prePost ? 'primary' : 'ghost'} aria-pressed={prePost} title={t('sd_prepost_hint')} onClick={() => setPrePost(v => !v)}>
                      {t('sd_prepost')}
                    </Button>
                  )}
                  {!plIndex && <Button size="sm" variant="ghost" icon={ChartCandlestick} onClick={() => openChart(item.symbol)}>{t('ac_open_btn')}</Button>}
                  {!isIntraday && <span className="ml-auto flex items-center gap-2">
                    {benchLoading && <Spinner size="sm" />}
                    <SegmentedControl
                      aria-label={t('sd_benchmark')}
                      options={BENCH_OPTS.map(b => ({ value: b.key ?? 'none', label: b.key === null ? t('none_label') : b.label }))}
                      value={benchSymbol ?? 'none'}
                      onChange={v => setBenchSymbol(v === 'none' ? null : v)}
                    />
                  </span>}
                </div>
              </div>
            ) : <p className="py-3 text-small text-faint">{t('no_chart_data')}</p>}</ErrorBoundary>
          )}

          {activeTab === 'fundusz' && (
            <ErrorBoundary name="stock-etf"><EtfTab symbol={item.symbol} name={name} type={type} valueDisp={item.valuePLN != null ? item.valuePLN / dispFx : null} currency={displayCurrency} /></ErrorBoundary>
          )}

          {/* Zakładki z danymi montowane przy pierwszym otwarciu i trzymane */}
          {wskaznikMounted && (
            <div hidden={activeTab !== 'wskazniki'}>
              <ErrorBoundary name="stock-keystats"><KeyStatsTab symbol={item.symbol} livePrice={currentPrice} currency={currency} yearChangePct={yearChangePct} market={quoteMeta} /></ErrorBoundary>
            </div>
          )}
          {financialsMounted && (
            <div hidden={activeTab !== 'finanse'}>
              <ErrorBoundary name="stock-financials"><FinancialsTab symbol={item.symbol} livePrice={currentPrice} companyName={item.name} /></ErrorBoundary>
            </div>
          )}
          {summaryMounted && (
            <div hidden={activeTab !== 'ai'}>
              <ErrorBoundary name="stock-summary"><AiGate item={`summary:${item.symbol}`}><SummaryTab symbol={item.symbol} livePrice={currentPrice} name={item.name} /></AiGate></ErrorBoundary>
            </div>
          )}

          {activeTab === 'notatki' && (
            <div className="grid gap-2">
              <p className="text-tiny leading-relaxed text-faint">{t('sd_notes_hint')}</p>
              <textarea
                value={note}
                onChange={e => updateNote(e.target.value)}
                aria-label={t('tab_notes')}
                placeholder={t('sd_notes_ph').replace('{symbol}', item.symbol)}
                className="min-h-[160px] w-full resize-y rounded-card-sm border border-line bg-panel-2 px-3 py-2.5 text-small leading-relaxed text-fg placeholder:text-faint hover:border-line-strong focus:border-accent focus:outline-none"
              />
              {note && (
                <Button size="sm" variant="ghost" icon={X} className="justify-self-end" onClick={() => updateNote('')}>{t('sd_notes_clear')}</Button>
              )}
            </div>
          )}
        </TabPanel>
      </div>
    </Modal>
  );
}
