import { useCallback, useMemo, useState, useEffect } from 'react';
import { Wallet, TrendingUp, TrendingDown, Gauge, Trophy, Download, ChartLine, Info } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePrivacy } from '../context/PrivacyContext';
import { useLanguage, useT } from '../context/LanguageContext';
import HistoryChart from '../components/HistoryChart';
import ReturnRateChart from '../components/ReturnRateChart';
import IndexChips from '../components/IndexChips.jsx';
import RollingReturnsChart from '../components/RollingReturnsChart';
import BenchmarkCompareCard from '../components/BenchmarkCompareCard.jsx';
import { benchInBase, compareWithBenchmark, indexProfit } from '../utils/benchmarkCompare.js';
import { parseMix, blendSeries } from '../utils/benchmarkMix.js';
import { depositSeries, monthEndSeries } from '../utils/syntheticBench.js';
import { lsSet } from '../utils/safeStorage.js';
import { loadMany, loadSeries, loadWig } from '../services/chartSeries.js';
import { PageSkeleton } from '../components/RouteFallback';
import { Button, Callout, Card, EmptyState, SegmentedControl, Select, Spinner, Stat, Table } from '../components/ui';
import { cx } from '../components/ui/cx.js';
import { fxForSnapshot } from '../utils/investedAtDate.js';
import WealthScope from '../components/WealthScope.jsx';
import HistoryRebuild from '../components/HistoryRebuild.jsx';
import { useOutside, useWealthScope } from '../hooks/useBonds.js';
import { addOutside, withoutFixed } from '../utils/outsideAssets.js';
import MonthList from './history/MonthList.jsx';
import { monthRows } from '../utils/monthRows.js';
import { snapshotRows } from '../utils/capital.js';
import { useHiddenLines } from '../hooks/useHiddenLines.js';
import { useLiveSnapshots } from '../hooks/useLiveSnapshots.js';
import { usePortfolioMetrics } from '../hooks/usePortfolioMetrics';
import { annualPct, historyStats, returnSeries, rowsSince } from '../utils/historyStats.js';
import { formatDate, formatPercent } from '../utils/format.js';
import { localDate } from '../utils/localDate.js';
import StartActions from '../components/StartActions';

function fmt(n, decimals = 0, locale = 'pl-PL') {
  if (n == null || isNaN(n)) return '—';
  return n.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function fmtMoney(v, currLabel = 'zł', locale = 'pl-PL') {
  if (v == null) return '—';
  return Number(v).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + currLabel;
}

const PERIODS_BASE = [
  { key: '1M',  pl: '1M',  en: '1M',  days: 30  },
  { key: '3M',  pl: '3M',  en: '3M',  days: 90  },
  { key: '6M',  pl: '6M',  en: '6M',  days: 180 },
  { key: 'YTD', pl: 'YTD', en: 'YTD', days: null, ytd: true },
  { key: '1Y',  pl: '1R',  en: '1Y',  days: 365 },
  { key: 'MAX', pl: 'MAX', en: 'MAX', days: null },
];


// Indeksy z dywidendami: portfel też je liczy, więc sam indeks cenowy (WIG20, ^GSPC) zaniżałby rynek.
const USD_BENCHMARKS = new Set(['^SP500TR', '^XCMP', 'URTH']);
// Wybór zapisany, zanim porównanie objęło dywidendy.
const OLD_KEYS = { '^GSPC': '^SP500TR', '^IXIC': '^XCMP', 'PL:WIG20': 'PL:WIG20TR' };
// Waluta notowań; null — inflacja, lokata i mieszanki (składniki przelicza ładowanie).
const benchCurrency = key => (USD_BENCHMARKS.has(key) ? 'USD' : key === 'VWCE.DE' ? 'EUR' : key?.startsWith('PL:') ? 'PLN' : null);

// Zawsze dostępne na wykresie stopy zwrotu; kolory i kreski jak na karcie „Ty na tle indeksów”.
const CHART_INDEXES = [
  { key: 'PL:WIG', label: 'WIG', color: 'var(--warn)', dash: '4,2' },
  { key: '^SP500TR', label: 'S&P 500', color: 'var(--bench-2)', dash: '8,3' },
  { key: '^XCMP', label: 'NASDAQ', color: 'var(--bench-3)', dash: '2,3' },
];

export default function History() {
  const { loading, displayCurrency, fxRates, transactions, cash, portfolio, activePortfolioId } = useApp();
  const { enrichPosition } = usePortfolioMetrics(portfolio, transactions, fxRates);
  const snapshots = useLiveSnapshots(enrichPosition);
  const outside = useOutside();
  const [scope, setScope] = useWealthScope();
  // Snapshoty rosnąco — potrzebne, żeby dla wpisu bez zapisanych kursów sięgnąć
  // po kursy najbliższego wcześniejszego snapshotu zamiast po dzisiejsze.
  const snapshotsAsc = useMemo(
    () => [...snapshots].sort((a, b) => (a.date || '').localeCompare(b.date || '')),
    [snapshots]
  );
  // Per-date fx: własne kursy snapshotu, inaczej kursy z jego epoki. Dzisiejsze
  // dopiero gdy w bazie nie ma ani jednego snapshotu z kursami — wtedy i tak
  // nie ma z czego wybierać.
  const fxFor = (snap) => fxForSnapshot(snap, snapshotsAsc) || fxRates;
  const displayFxFor = (snap) => {
    const dayFx = fxFor(snap)?.[displayCurrency];
    return (dayFx && dayFx > 0) ? dayFx : (fxRates[displayCurrency] ?? 1);
  };
  const toDispAt = (v, snap) => v == null ? null : v / displayFxFor(snap);
  const { isPrivate } = usePrivacy();
  const { locale } = useLanguage();
  const t = useT();
  const currLabel = displayCurrency === 'PLN' ? 'zł' : displayCurrency;
  const PERIODS = PERIODS_BASE.map(p => ({ ...p, label: locale === 'pl-PL' ? p.pl : p.en }));

  const BENCHMARKS = [
    { key: null,            label: t('no_benchmark') },
    { key: '^SP500TR',      label: 'S&P 500' },
    { key: '^XCMP',         label: 'NASDAQ' },
    { key: 'URTH',          label: 'MSCI World' },
    { key: 'VWCE.DE',       label: 'VWCE (FTSE All-World)' },
    { key: 'PL:WIG',        label: 'WIG' },
    { key: 'PL:WIG20TR',    label: 'WIG20' },
    { key: 'PL:MWIG40TR',   label: 'mWIG40' },
    { key: 'PL:SWIG80TR',   label: 'sWIG80' },
    { key: 'SYNTH:CPI_PL',  label: t('bench_cpi_pl') },
    { key: 'SYNTH:LOK5',    label: t('bench_deposit5') },
    { key: 'MIX:URTH*60+SYNTH:LOK5*40',   label: t('bench_mix_world') },
    { key: 'MIX:PL:WIG*60+SYNTH:LOK5*40', label: t('bench_mix_wig') },
  ];

  const [period, setPeriod] = useState('MAX');
  const [listBy, setListBy] = useState('months');
  // Wybór benchmarku zapamiętany osobno dla każdego portfela.
  const benchStoreKey = `myfund_benchmark:${activePortfolioId}`;
  const readBench = k => {
    try { const saved = localStorage.getItem(k), v = OLD_KEYS[saved] ?? saved; return BENCHMARKS.some(b => b.key === v) ? v : null; } catch { return null; }
  };
  const [benchState, setBenchState] = useState(() => ({ key: benchStoreKey, value: readBench(benchStoreKey) }));
  const benchmark = benchState.key === benchStoreKey ? benchState.value : readBench(benchStoreKey);
  const [hiddenLines, toggleLine] = useHiddenLines('myfund_history_lines_hidden');
  const setBenchmark = v => { lsSet(benchStoreKey, v ?? ''); setBenchState({ key: benchStoreKey, value: v }); if (hiddenLines.includes(v)) toggleLine(v); };
  const [indexes, setIndexes] = useState(null);      // null — wczytuje się
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadWig().catch(() => []), loadMany(['^SP500TR', '^XCMP'], '10y')]).then(([wig, us]) => { if (!cancelled) setIndexes({ 'PL:WIG': wig, ...us }); });
    return () => { cancelled = true; };
  }, []);
  const [benchData, setBenchData] = useState([]);
  const [benchLoading, setBenchLoading] = useState(false);
  const [benchInPln, setBenchInPln] = useState(true);

  const sorted = useMemo(
    () => [...snapshots].sort((a, b) => a.date.localeCompare(b.date)),
    [snapshots]
  );

  const cashPLN = Object.entries(cash ?? {}).reduce((sum, [c, a]) => sum + (a || 0) * (fxRates[c] ?? 1), 0);

  // Snapshoty z kursem dnia, kosztem pozycji i kapitałem własnym (wpłaty −
  // wypłaty). Kapitał liczymy na całej historii, zanim wytniemy okres —
  // szacunek dla starszych dni opiera się na pierwszym dniu ze znanym
  // kapitałem, który może leżeć poza okresem.
  // „Cały majątek” dokłada obligacje, lokaty i resztę (utils/outsideAssets.js).
  const allRows = useMemo(() => {
    const listed = snapshotRows(snapshots, { transactions, fxRates, cashPLN, base: displayCurrency });
    const whole = scope === 'all' && outside.rows.length > 0 && (listed.length >= 2 || !portfolio.length);
    return whole ? addOutside(listed, outside.input, { listed: cashPLN, today: localDate() }) : listed;
  }, [snapshots, transactions, fxRates, cashPLN, scope, outside, portfolio.length, displayCurrency]);

  const filtered = useMemo(() => {
    const p = PERIODS_BASE.find(p => p.key === period);
    if (p?.ytd) return rowsSince(allRows, `${new Date().getFullYear() - 1}-12-31`);
    if (!p?.days) return allRows;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - p.days);
    const cutStr = cutoff.toISOString().slice(0, 10);
    return rowsSince(allRows, cutStr);
  }, [allRows, period]);

  const filteredLast  = filtered[filtered.length - 1];

  // Zysk, procent, stopa roczna i obsunięcie bez wpłat i wypłat —
  // patrz utils/historyStats.js. W walucie wyświetlania, po kursie z dnia.
  // Procenty bez aktywów o nieznanej historii — stała kwota by je rozwadniała.
  const inDisplay = rows => rows.map(withoutFixed).map(r => ({ date: r.date, total: toDispAt(r.total, r), capital: toDispAt(r.capital, r) }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const allFlows = useMemo(() => inDisplay(allRows), [allRows, displayCurrency, fxRates]);
  const flows = useMemo(() => allFlows.slice(-filtered.length || allFlows.length), [allFlows, filtered.length]);
  const whole = flows.length === allFlows.length;
  const stats = useMemo(() => historyStats(flows, { whole }), [flows, whole]);
  const { profit: gainDisp, pct: gainPct, base: gainBase, mdd } = stats;
  // Stopa roczna zawsze z całej historii — ta sama co na Starcie; z krótszego okresu wychodzi fikcja.
  const annual = useMemo(() => annualPct(allFlows), [allFlows]);
  const days = allFlows.length ? Math.round((new Date(allFlows.at(-1).date) - new Date(allFlows[0].date)) / 86400000) : 0;
  // Procent od początku na każdy dzień — do listy dni.
  const pctAt = useMemo(() => new Map(returnSeries(allFlows, { whole: true }).map(p => [p.date, p.pct])), [allFlows]);

  // Indeksy domyślnie w walucie portfela — kurs z dnia zapisu (a przed
  // pierwszym — najstarszy znany). Inaczej porównanie pomijałoby ruch kursu.
  const usdIndex = USD_BENCHMARKS.has(benchmark);
  const inBase = useCallback((key, data) => {
    const ccy = benchCurrency(key);
    return !ccy || (ccy === 'USD' && !benchInPln) ? data : benchInBase(data, ccy, displayCurrency, sorted, fxRates);
  }, [benchInPln, displayCurrency, sorted, fxRates]);
  const benchView = useMemo(() => inBase(benchmark, benchData), [inBase, benchmark, benchData]);
  const benchLabel = BENCHMARKS.find(b => b.key === benchmark)?.label;
  // Indeks: te same wpłaty i wypłaty w tych samych dniach, w procentach tej samej kwoty.
  const benchLines = useMemo(() => {
    const extra = benchmark && !CHART_INDEXES.some(i => i.key === benchmark);
    const values = data => indexProfit(flows, data, stats.series)?.map((v, i) => { const b = stats.series[i].base; return b > 0 ? v / b * 100 : 0; }) ?? null;
    return [
      ...CHART_INDEXES.map(i => ({ ...i, loaded: indexes != null, values: values(inBase(i.key, indexes?.[i.key] ?? [])) })),
      ...(extra ? [{ key: benchmark, label: benchLabel, color: 'var(--text-dim)', dash: '10,3,2,3', loaded: !benchLoading, values: values(benchView) }] : []),
    ];
  }, [indexes, inBase, benchmark, benchLabel, benchLoading, benchView, flows, stats.series]);
  const benchCmp = useMemo(
    () => (benchmark && benchView.length ? compareWithBenchmark(flows, benchView, { whole }) : null),
    [benchmark, benchView, flows, whole]
  );
  // Ostatni dzień okresu z kapitałem szacowanym (sprzed jego zapisywania).
  const estimatedUntil = [...filtered].reverse().find(r => r.capitalEstimated)?.date ?? null;
  const gainApprox = Boolean(filtered[0]?.capitalEstimated || filteredLast?.capitalEstimated);

  const annualUnlockStr = annual == null && days < 365 && allRows.length > 0 ? (() => {
    const unlock = new Date(allRows[0].date);
    unlock.setDate(unlock.getDate() + 365);
    return unlock.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
  })() : null;

  // Wykres wartości: linia przerywana to kapitał własny, nie koszt pozycji —
  // wartość obejmuje gotówkę, więc przy koszcie różnica między liniami była
  // „zyskiem + gotówką".
  const chartRows = useMemo(() => filtered.map(r => ({ ...r, invested: r.capital })), [filtered]);

  const ath = useMemo(
    () => allRows.reduce((best, s) => (s.total ?? 0) > (best?.total ?? 0) ? s : best, null),
    [allRows]
  );

  const firstDate = allRows[0]?.date ?? null;
  useEffect(() => {
    if (!benchmark) { setBenchData([]); return; }
    let cancelled = false;
    setBenchLoading(true);
    const startDate = firstDate ?? new Date(Date.now() - 5 * 365 * 86400000).toISOString().slice(0, 10);
    const endDate   = localDate();

    // Notowania jednego benchmarku: [{ date, price }] (pusto przy błędzie).
    function loadBench(key) {
      if (key === 'SYNTH:CPI_PL') {
        // Bez odpowiedzi Eurostatu — brak linii. Wcześniej wchodziła tabela wpisana
        // na stałe, z miesiącami od września 2025 „na oko”.
        return fetch('/api/cpi-pl', { signal: AbortSignal.timeout(12000) })
          .then(r => r.json())
          .then(json => (Array.isArray(json) ? monthEndSeries(json) : []))
          .catch(() => []);
      }
      if (key.startsWith('SYNTH:')) {
        // SYNTH:LOK5 and other synthetic benchmarks — generated locally
        return Promise.resolve(depositSeries(startDate, endDate));
      }
      if (key.startsWith('PL:')) {
        return fetch(`/api/bench-pl?s=${key.slice(3)}`, { signal: AbortSignal.timeout(15000) })
          .then(r => r.json())
          .then(json => (Array.isArray(json) ? json : []))
          .catch(() => []);
      }
      // Cena skorygowana o dywidendy (ETF-y); indeksy TR i VWCE mają je już w kursie.
      return loadSeries(key, '10y').catch(() => []);
    }

    // Mieszanka: składniki w dolarach przeliczone na złote (jak pojedynczy
    // indeks), potem codziennie równoważone wagi (utils/benchmarkMix.js).
    const legs = parseMix(benchmark);
    const load = legs
      ? Promise.all(legs.map(l => loadBench(l.key))).then(series => {
          const ccyOf = l => { const c = benchCurrency(l.key); return c === 'USD' && !benchInPln ? null : c; };
          return blendSeries(legs.map((l, i) => ({
            series: ccyOf(l) ? benchInBase(series[i], ccyOf(l), displayCurrency, sorted, fxRates) : series[i],
            weight: l.weight,
          })));
        })
      : loadBench(benchmark);
    load
      .then(pts => { if (!cancelled) setBenchData(pts); })
      .finally(() => { if (!cancelled) setBenchLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [benchmark, sorted, firstDate, benchInPln, displayCurrency]);

  function handleExportHistory() {
    const at = s => (displayCurrency === 'PLN' ? 1 : s.fx?.[displayCurrency] || fxRates[displayCurrency] || 1), money = (s, v) => (v == null ? '' : Math.round(v / at(s) * 100) / 100);
    const headers = [t('col_date'), ...['value_pln_header', 'invested_pln_header', 'capital_pln_header'].map(k => t(k).replace('PLN', displayCurrency)), t('capital_estimated_header')];
    const rows = allRows.map(s => [
      s.date, money(s, s.total), money(s, s.invested), money(s, s.capital),
      s.capitalEstimated ? t('capital_estimated_yes') : '',
    ]);
    const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `historia_${localDate()}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  if (loading && !snapshots.length) return <PageSkeleton />;

  if (!allRows.length) {
    return <div className="space-y-4"><HistoryRebuild full /><EmptyState icon={ChartLine} title={t('no_history')} description={t(portfolio.length ? 'history_first_refresh' : 'start_hint')} action={!portfolio.length && <StartActions />} className="py-16" /></div>;
  }

  // Wiersze tabeli: najnowsze na górze, Δ względem poprzedniego snapshotu.
  // Zysk = wartość − kapitał własny (wcześniej wartość − koszt pozycji, czyli
  // z gotówką liczoną jak zysk, a zakup akcji z gotówki jak strata).
  const rowsDesc = [...filtered].reverse();
  const tableRows = rowsDesc.map((s, i) => {
    const capDisp = toDispAt(s.capital, s);
    const totDisp = toDispAt(s.total, s);
    const pl      = totDisp != null && capDisp != null ? totDisp - capDisp : null;
    const pct     = pctAt.get(s.date) ?? null;
    const prev    = rowsDesc[i + 1];
    const prevTot = prev != null ? toDispAt(prev.total, prev) : null;
    const delta   = prevTot != null && totDisp != null ? totDisp - prevTot : null;
    return { key: s.date + i, date: s.date, totDisp, capDisp, estimated: s.capitalEstimated, pl, pct, delta };
  });

  const blur = isPrivate ? 'privacy-blur' : undefined;
  const upDown = v => (v == null ? 'text-faint' : v >= 0 ? 'text-up' : 'text-down');
  const signed = v => `${v >= 0.5 ? '+' : ''}${fmt(Math.abs(v) < 0.5 ? 0 : v, 0, locale)} ${currLabel}`;
  const columns = [
    { key: 'date', header: t('col_date'), sortable: true, firstDir: 'desc', mobile: 'title', render: r => <span className="text-dim">{formatDate(r.date, locale)}</span> },
    {
      key: 'totDisp', header: t('col_value'), align: 'right', sortable: true, firstDir: 'desc', mobile: 'aside',
      render: r => <span className={cx('font-semibold', r.delta == null ? 'text-fg' : upDown(r.delta), blur)}>{fmt(r.totDisp, 0, locale)} {currLabel}</span>,
    },
    {
      key: 'capDisp', header: t('history_capital'), align: 'right', sortable: true, firstDir: 'desc',
      render: r => (
        <span className={cx('text-dim', blur)} title={r.estimated ? t('capital_estimated_title') : undefined}>
          {r.estimated && r.capDisp != null && '≈ '}{fmt(r.capDisp, 0, locale)} {currLabel}
        </span>
      ),
    },
    {
      key: 'pl', header: t('col_pl'), align: 'right', sortable: true, firstDir: 'desc',
      render: r => (r.pl == null ? <span className="text-faint">—</span> : (
        <span className={cx('font-medium', upDown(r.pl))}>
          <span className={blur}>{signed(r.pl)}</span>
          {r.pct != null && <span className="ml-1 text-tiny opacity-70">({r.pct >= 0 ? '+' : ''}{fmt(r.pct, 1, locale)}%)</span>}
        </span>
      )),
    },
    {
      key: 'delta', header: 'Δ', align: 'right', sortable: true, firstDir: 'desc',
      render: r => (r.delta == null ? <span className="text-faint">—</span> : <span className={cx('text-small', upDown(r.delta), blur)}>{signed(r.delta)}</span>),
    },
  ];

  const benchOptions = BENCHMARKS.map(b => ({ value: b.key ?? 'none', label: b.label }));

  return (
    <div className="space-y-4">
      {/* Okres i benchmark dotyczą całej strony (kafelki, oba wykresy, tabela) —
          wcześniej siedziały w karcie pierwszego wykresu, a benchmark był
          powtórzony w drugiej karcie. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          options={PERIODS.map(p => ({ value: p.key, label: p.label }))}
          value={period}
          onChange={setPeriod}
        />
        {/* flex-wrap: na telefonie wybór benchmarku wychodził poza ekran (408 px przy 390). */}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label htmlFor="history-bench" className="text-small text-dim">{t('benchmark_label')}</label>
          <Select
            id="history-bench"
            className="w-40 max-w-full"
            value={benchmark ?? 'none'}
            onChange={e => setBenchmark(e.target.value === 'none' ? null : e.target.value)}
          >
            {benchOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
          {benchLoading && <Spinner size="sm" label={t('loading')} />}
        </div>
      </div>
      {outside.rows.length > 0 && <WealthScope scope={scope} onChange={setScope} fixed={filteredLast?.fixed > 0} />}
      <HistoryRebuild full />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat
          blur={isPrivate}
          icon={Wallet}
          label={t('value_filter')}
          value={fmtMoney(toDispAt(filteredLast?.total, filteredLast), currLabel, locale)}
        />
        <Stat
          blur={isPrivate}
          icon={gainDisp >= 0 ? TrendingUp : TrendingDown}
          label={t('gain_loss_short')}
          tone={gainDisp == null ? undefined : gainDisp >= 0 ? 'up' : 'down'}
          // „≈”: początek lub koniec okresu ma kapitał szacowany (sprzed zapisywania wpłat).
          value={gainApprox && gainDisp != null
            ? `≈ ${gainDisp > 0 ? '+' : ''}${fmt(gainDisp, 0, locale)} ${currLabel}`
            : `${gainDisp > 0 ? '+' : ''}${fmtMoney(gainDisp, currLabel, locale)}`}
          delta={gainPct != null ? formatPercent(gainPct, { locale, decimals: 2 }) : null}
          deltaTone={gainPct >= 0 ? 'up' : 'down'}
          blurHint={isPrivate}
          hint={gainBase > 0 ? t('history_pct_base').replace('{v}', `${fmt(gainBase, 0, locale)} ${currLabel}`) : t('history_net_of_deposits')}
        />
        <Stat
          icon={Gauge}
          label={t('cagr_label')}
          value={annual != null ? formatPercent(annual, { locale, decimals: 1 }) : '—'}
          hint={annual != null ? t('history_irr_hint') : days < 365 ? (
            <>
              {t('cagr_min_days')} ({days} {t('days_of_history')})
              {annualUnlockStr && <span className="block text-faint">{t('history_cagr_from').replace('{date}', annualUnlockStr)}</span>}
            </>
          ) : null}
        />
        <Stat
          blur={isPrivate}
          icon={Trophy}
          label={t('ath_label')}
          value={fmtMoney(toDispAt(ath?.total, ath), currLabel, locale)}
          hint={ath?.date ? formatDate(ath.date, locale) : null}
        />
        <Stat
          className="col-span-2 sm:col-span-1"
          icon={TrendingDown}
          label={t('max_drawdown_label')}
          tone={mdd ? (mdd.pct > 25 ? 'down' : mdd.pct > 10 ? 'warn' : undefined) : undefined}
          value={mdd ? formatPercent(-mdd.pct, { locale, decimals: 1, showSign: false }) : '—'}
          blurHint={isPrivate}
          hint={mdd ? `${fmt(mdd.loss, 0, locale)} ${currLabel} · ${formatDate(mdd.from, locale)} → ${formatDate(mdd.to, locale)}` : t('no_data_short')}
        />
      </div>

      {estimatedUntil && (
        <Callout tone="info" icon={Info}>
          {t('history_capital_estimated').replace('{date}', formatDate(estimatedUntil, locale))}
        </Callout>
      )}

      <Card collapsible collapseKey="hist_value" title={t('portfolio_value_tf')} fullTitle={t('portfolio_value_tf')}>
        <div className="flex flex-1 flex-col px-4 pb-4 pt-2">
          <div className="relative min-h-[292px] flex-1">
          <HistoryChart
            fill
            data={chartRows}
            displayCurrency={displayCurrency}
            fxRate={fxRates[displayCurrency] ?? 1}
          />
          </div>
        </div>
      </Card>

      <Card collapsible collapseKey="hist_return" title={t('return_rate')} fullTitle={t('return_rate')}>
        <div className="flex flex-1 flex-col px-4 pb-4 pt-2">
          {gainPct != null && <div className="mb-2 text-small text-dim">{t('idx_you')} <b className={upDown(gainPct)}>{formatPercent(gainPct, { locale, decimals: 2 })}</b></div>}
          <IndexChips hidden={hiddenLines} onToggle={toggleLine}
            items={benchLines.map(l => ({ ...l, value: !l.loaded ? '…' : l.values ? formatPercent(l.values.at(-1), { locale, decimals: 2 }) : '—' }))} />
          {benchLines.filter(l => l.loaded && !l.values).map(l => <p key={l.key} className="mb-2 text-small text-faint">{t('bench_no_data').replace('{name}', l.label)}</p>)}
          <div className="relative min-h-[260px] flex-1">
          <ReturnRateChart
            fill
            data={stats.series.map(p => ({ date: p.date, value: p.pct }))}
            benches={benchLines.filter(l => !hiddenLines.includes(l.key))}
          />
          </div>
          <p className="mt-2 text-small text-faint">{t('history_pct_note')}</p>
        </div>
      </Card>

      {benchCmp && (
        <BenchmarkCompareCard
          cmp={benchCmp}
          label={BENCHMARKS.find(b => b.key === benchmark)?.label}
          // Mieszanka z MSCI World też ma przełącznik — przelicza ją efekt ładowania.
          usdIndex={displayCurrency !== 'USD' && (usdIndex || !!parseMix(benchmark)?.some(l => USD_BENCHMARKS.has(l.key)))}
          currency={displayCurrency}
          inPLN={benchInPln}
          converted={benchmark === 'VWCE.DE' && displayCurrency !== 'EUR'}
          onInPLN={setBenchInPln}
        />
      )}

      <Card title={t('rolling_returns')} collapsible collapseKey="history_rolling">
        <div className="px-4 pb-4 pt-2">
          <RollingReturnsChart data={allFlows} />
        </div>
      </Card>

      <Card collapsible collapseKey="hist_list"
        title={t('hist_list_title')}
        fullTitle={t('hist_list_title')}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              aria-label={t('hist_list_title')}
              options={[{ value: 'months', label: t('hist_by_month') }, { value: 'days', label: t('hist_by_day') }]}
              value={listBy}
              onChange={setListBy}
            />
            <Button size="sm" icon={Download} onClick={handleExportHistory}>CSV</Button>
          </div>
        )}
      >
        {listBy === 'months' ? (
          <MonthList months={monthRows(tableRows, allFlows)} money={v => `${fmt(v, 0, locale)} ${currLabel}`} signed={signed} blur={blur} />
        ) : (
        <Table
          columns={columns}
          rows={tableRows}
          rowKey={r => r.key}
          defaultSort={{ key: 'date', dir: 'desc' }}
          pageSize={50}
          foldPages
        />
        )}
      </Card>
    </div>
  );
}
