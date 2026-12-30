import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import GridLayout, { verticalCompactor } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { LayoutGrid, Check, RotateCcw, LineChart, SlidersHorizontal } from 'lucide-react';
import { useLanguage, useT } from '../../context/LanguageContext';
import { usePrivacy, HIDDEN_AMOUNT } from '../../context/PrivacyContext';
import { lsSet } from '../../utils/safeStorage.js';
import HistoryChart from '../../components/HistoryChart';
import { ExtendedTotal } from '../../components/ExtendedHours';
import PortfolioPieChart from '../../components/PortfolioPieChart';
import StackedAllocation from '../../components/shared/StackedAllocation';
import UnrealizedPnlBar from '../../components/shared/UnrealizedPnlBar';
import { Button, Card, EmptyState, FullscreenButton, SegmentedControl } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { fmt } from './positionCells.jsx';
import { periodOptions } from '../../utils/periodOptions.js';
import { rowsInRange } from '../../utils/valueHistory.js';
import { paidText } from '../../utils/valueChart.js';
import { returnSeries } from '../../utils/historyStats.js';
import { axisProps, tooltipProps } from '../../components/charts/theme.js';
import DrawdownCard from './DrawdownCard.jsx';

// Karty na górze Portfela, które można przeciągać i zmieniać im rozmiar
// („Edytuj układ"). Układ zapamiętywany osobno dla portfela i dla telefonu.

const DASH_LAYOUT_KEY = 'portfolio_dash_layout_v6';
const DASH_ROW_H = 30;
const DASH_MARGIN = [12, 12];
const DASH_DEFAULT_LAYOUT = [
  { i: 'chart',   x: 0, y: 0,  w: 8,  h: 11, minW: 4, minH: 11, maxH: 20 },
  { i: 'stats',   x: 8, y: 0,  w: 4,  h: 11, minW: 2, minH: 9, maxH: 20 },
  // h/minH pierścienia liczone z treści, nie na oko: nagłówek 48 + wykres 220
  // + legenda w dwóch kolumnach 70 + odstępy 32 ≈ 370 px. 9 wierszy (366) to
  // absolutne minimum, więc domyślnie dajemy 10 (408) na zapas na inne
  // renderowanie czcionek. Przy h: 8 (324) karta ucinała czubek wykresu
  // i dwa ostatnie wiersze legendy.
  { i: 'dd',      x: 0, y: 11, w: 12, h: 7,  minW: 4, minH: 6, maxH: 20 },
  { i: 'pie',     x: 0, y: 18, w: 6,  h: 10, minW: 3, minH: 9, maxH: 20 },
  // minH 4 (132 px karty → ~84 px na treść) było gwarantem suwaka — nie zmieści
  // się nawet nagłówek + pasek + jeden wiersz legendy. 7 sektorów potrzebuje
  // ~250 px na treść, czyli 8 wierszy siatki (300 px).
  // Obok pierścienia, więc tej samej wysokości.
  { i: 'alloc',   x: 6, y: 18, w: 6,  h: 10, minW: 3, minH: 8, maxH: 20 },
  { i: 'realytd', x: 0, y: 28, w: 12, h: 8,  minW: 4, minH: 5, maxH: 20 },
];
// Poniżej tej szerokości grid zwija się do jednej kolumny (karty na całą
// szerokość, stos pionowy) — 12-kolumnowy układ desktopowy ściska i ucina
// treść na telefonie. Mobilny układ ma własny zapis, nie miesza się z desktopem.
const DASH_MOBILE_BREAKPOINT = 640;
const DASH_MOBILE_LAYOUT = [
  // h: 10 ucinało legendę pod wykresem — na telefonie przełącznik okresu
  // schodzi do osobnego wiersza i karta jest wyższa. Podział na akcje i gotówkę
  // to jeszcze jeden wiersz.
  { i: 'chart',   x: 0, y: 0,  w: 12, h: 12, minW: 12, minH: 12, maxH: 20 },
  // Do ośmiu wierszy statystyk; przy h: 7 ostatni był ucięty.
  { i: 'stats',   x: 0, y: 12, w: 12, h: 10, minW: 12, minH: 10, maxH: 20 },
  { i: 'dd',      x: 0, y: 22, w: 12, h: 8,  minW: 12, minH: 7, maxH: 20 },
  { i: 'pie',     x: 0, y: 30, w: 12, h: 10, minW: 12, minH: 9, maxH: 20 },
  { i: 'alloc',   x: 0, y: 40, w: 12, h: 8,  minW: 12, minH: 8, maxH: 20 },
  // Dziesięć słupków z podpisami; przy h: 8 kwoty nachodziły na siebie.
  { i: 'realytd', x: 0, y: 48, w: 12, h: 10, minW: 12, minH: 10, maxH: 20 },
];

// Zapisany układ z localStorage wygrywa z domyślnym, więc samo podniesienie
// minH w stałych nie naprawiłoby kart u nikogo, kto kiedykolwiek przestawił
// kafelki — zostaliby ze starą, za niską kartą i uciętym wykresem. Przy
// wczytywaniu podciągamy więc każdą kartę do aktualnego minimum; szerokości
// i pozycje zostają nietknięte. Karta węższa niż minimum to zepsuty zapis
// (22.12.2026 włączona ponownie karta wracała jako 1×1) — dostaje rozmiar domyślny.
function clampToMin(saved, defaults) {
  const byId = new Map(defaults.map(d => [d.i, d]));
  return saved.map(item => {
    const d = byId.get(item.i);
    if (!d) return item;
    if (item.w < d.minW) return { ...item, x: Math.min(item.x, 12 - d.w), w: d.w, h: d.h };
    return item.h < d.minH ? { ...item, h: d.minH } : item;
  });
}

// Karty dodane po zapisaniu układu (np. obsunięcie) trafiają na jego koniec.
function withMissing(saved, defaults) {
  let y = Math.max(0, ...saved.map(i => i.y + i.h));
  return [...saved, ...defaults.filter(d => !saved.some(i => i.i === d.i)).map(d => { const item = { ...d, x: 0, y }; y += d.h; return item; })];
}

const TF_OPTIONS = ['1T', '1M', '3M', '6M', '1R', 'MAX'];

export default function PortfolioOverview({
  activePortfolioId, flows, history, cashPLN, displayCurrency, fxRates, fxStale,
  totalValuePLN, staleTotal, metricsLoading, anyPriceLoaded, partialPrices, dailyChangePLN,
  totalCostPLN, positionsCount, positions, positionsValuePLN, ytdChartData, unrealizedData,
  portToDisp, portCurrLabel, portFx, onOpen, sections, onCustomize,
}) {
  const on = id => sections.visible.includes(id);
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const year = new Date().getFullYear();
  // Tylko pozycje z kursem: koszt spółki bez notowania wyglądał jak strata.
  const unrealized = positionsValuePLN > 0 ? positions.reduce((s, p) => s + (p.plPLN ?? 0), 0) : null;
  // Część niezrealizowanego wyniku z samej zmiany kursów walut (pozycje zagraniczne).
  const fxParts = positions.filter(p => p.fxEffectPLN != null);
  const fxEffect = fxParts.length ? fxParts.reduce((s, p) => s + p.fxEffectPLN, 0) : null;
  // Ta sama kwota co koniec przerywanej linii na wykresie.
  const paidIn = anyPriceLoaded && !staleTotal ? history.at(-1)?.capital ?? null : null;
  const gainPct = returnSeries(flows, { whole: true }).at(-1)?.pct ?? null;
  const largest = positionsValuePLN > 0
    ? positions.reduce((best, p) => ((p.valuePLN ?? 0) > (best?.valuePLN ?? 0) ? p : best), null)
    : null;

  const [dashLayout, setDashLayout] = useState(DASH_DEFAULT_LAYOUT);
  const [editMode, setEditMode] = useState(false);
  const [headerSlot, setHeaderSlot] = useState(null);
  useEffect(() => { setHeaderSlot(document.getElementById('page-header-actions')); }, []);
  const [gridWidth, setGridWidth] = useState(0);
  const [tf, setTf] = useState('MAX');
  const [plView, setPlView] = useState('realized');
  const gridRoRef = useRef(null);

  const gridRef = useCallback(node => {
    if (gridRoRef.current) { gridRoRef.current.disconnect(); gridRoRef.current = null; }
    if (!node) return;
    const ro = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect.width;
      if (w > 0) setGridWidth(Math.floor(w));
    });
    ro.observe(node);
    gridRoRef.current = ro;
  }, []);

  const isMobile = gridWidth > 0 && gridWidth < DASH_MOBILE_BREAKPOINT;
  const defaultLayout = isMobile ? DASH_MOBILE_LAYOUT : DASH_DEFAULT_LAYOUT;
  // Osobny klucz dla mobile — desktopowy układ (12 kolumn) i mobilny (1 kolumna)
  // nie nadpisują się nawzajem.
  const layoutKey = `${DASH_LAYOUT_KEY}_${isMobile ? 'm_' : ''}${activePortfolioId}`;

  useEffect(() => {
    if (!activePortfolioId) return;
    try {
      const saved = localStorage.getItem(layoutKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        const valid = Array.isArray(parsed) && parsed.every(item => item.h <= 20 && item.w <= 12 && item.h >= 1);
        setDashLayout(valid ? withMissing(clampToMin(parsed, defaultLayout), defaultLayout) : defaultLayout);
      } else {
        setDashLayout(defaultLayout);
      }
    } catch {
      setDashLayout(defaultLayout);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePortfolioId, layoutKey]);

  const saveLayout = useCallback(newLayout => {
    if (!activePortfolioId) return;
    lsSet(layoutKey, JSON.stringify(newLayout));
  }, [activePortfolioId, layoutKey]);

  const snapshotsInRange = rowsInRange(history, tf);

  // Miejsce i rozmiar dla karty włączonej ponownie — siatka zapomina ukryte.
  const place = id => dashLayout.find(i => i.i === id) ?? defaultLayout.find(i => i.i === id);
  const head = extra => cx('card-head', editMode && 'cursor-grab', extra);
  const ytdLast = ytdChartData[ytdChartData.length - 1];

  return (
    <>
      {/* Przyciski układu w wierszu nagłówka strony (portal), a nie w osobnym, pustym rzędzie. */}
      {headerSlot && createPortal(<>
        {editMode && (
          <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => { setDashLayout(defaultLayout); saveLayout(defaultLayout); sections.reset(); }}>
            {t('pf_layout_reset')}
          </Button>
        )}
        {editMode && <Button size="sm" icon={SlidersHorizontal} onClick={onCustomize}>{t('cust_cards')}</Button>}
        <Button
          size="sm"
          variant={editMode ? 'primary' : 'secondary'}
          icon={editMode ? Check : LayoutGrid}
          title={editMode ? t('pf_layout_done_hint') : t('pf_layout_edit_hint')}
          aria-pressed={editMode}
          onClick={() => setEditMode(v => !v)}
        >
          {editMode ? t('pf_layout_done') : t('pf_layout_edit')}
        </Button>
      </>, headerSlot)}

      <div ref={gridRef} className={cx('mb-4 overflow-hidden', editMode && 'rgl-edit')}>
        {gridWidth > 0 && (
          <GridLayout
            layout={dashLayout}
            width={gridWidth}
            gridConfig={{ cols: 12, rowHeight: DASH_ROW_H, margin: DASH_MARGIN, containerPadding: [0, 0] }}
            dragConfig={{ enabled: editMode, handle: '.card-head', bounded: false, threshold: 5 }}
            resizeConfig={{ enabled: editMode, handles: isMobile ? ['s'] : ['se', 'sw', 'ne', 'nw', 'e', 's'] }}
            compactor={verticalCompactor}
            onLayoutChange={shown => {
              if (!editMode) return;
              // Ukryte karty zachowują swoje miejsce w zapisie — wrócą po włączeniu.
              const next = [...shown, ...dashLayout.filter(i => !on(i.i))];
              setDashLayout(next); saveLayout(next);
            }}
          >
            {/* Wartość portfela + wykres */}
            {on('chart') && (<div key="chart" data-grid={place('chart')}>
              <Card className="flex h-full flex-col" fullTitle={editMode ? undefined : t('portfolio_value_rail')}>
                <div className={head('items-start !px-5 !pb-1 !pt-3.5')}>
                  <div className="min-w-0">
                    <div data-card-title className="mb-1 text-label font-semibold uppercase text-faint">{t('portfolio_value_rail')}</div>
                    <div className="pv-total whitespace-nowrap text-[22px] font-semibold tracking-tight text-fg">
                      {totalValuePLN == null ? '—' : `${fmt(portToDisp(totalValuePLN), 2, locale)} ${portCurrLabel}`}
                      {staleTotal && <span className="ml-2 text-tiny font-medium text-faint">~ {t('last_session')}</span>}
                    </div>
                    {anyPriceLoaded && Math.abs(cashPLN) >= 0.01 && (
                      <div className="pv-total mt-0.5 text-small text-dim">
                        {t('portfolio_value_parts').replace('{stocks}', `${fmt(portToDisp(totalValuePLN - cashPLN), 0, locale)} ${portCurrLabel}`).replace('{cash}', `${fmt(portToDisp(cashPLN), 0, locale)} ${portCurrLabel}`)}
                      </div>
                    )}
                    {metricsLoading && !anyPriceLoaded && !staleTotal && <div className="mt-1 text-tiny text-faint">{t('loading_prices')}</div>}
                    {partialPrices && <div className="mt-1 text-tiny text-warn">{t('prices_partial')}</div>}
                    {fxStale && <div className="mt-1 text-tiny text-warn">{fxStale === 'fallback' ? t('fx_fallback') : t('fx_stale')}</div>}
                    {dailyChangePLN != null && dailyChangePLN !== 0 && (
                      <div className={cx('pv-daily mt-1 text-small', dailyChangePLN >= 0 ? 'text-up' : 'text-down')}>
                        {dailyChangePLN >= 0 ? '+' : ''}{fmt(portToDisp(dailyChangePLN), 2, locale)} {portCurrLabel} {t('today')}
                      </div>
                    )}
                    {!staleTotal && <ExtendedTotal positions={positions} totalPLN={totalValuePLN} fx={fxRates[displayCurrency] ?? 1} label={portCurrLabel} blur={isPrivate} className="mt-0.5 !text-small" />}
                  </div>
                  <div className="flex items-center gap-2">
                    <SegmentedControl options={periodOptions(TF_OPTIONS, locale)} value={tf} onChange={setTf} />
                    <FullscreenButton />
                  </div>
                </div>
                <div className="flex flex-1 flex-col px-3 pb-3.5 pt-1">
                  {snapshotsInRange.length >= 2
                    ? <div className="relative min-h-[292px] flex-1"><HistoryChart fill data={snapshotsInRange} displayCurrency={displayCurrency} fxRate={fxRates[displayCurrency] ?? 1} /></div>
                    : <EmptyState icon={LineChart} title={t('not_enough_history')} className="py-8" />}
                </div>
              </Card>
            </div>)}

            {/* Statystyki */}
            {on('stats') && (<div key="stats" data-grid={place('stats')}>
              <div className="card flex h-full flex-col">
                <div className={head()}><div className="card-title">{t('stats_section')}</div></div>
                <div className="flex flex-1 flex-col px-5 pb-2 pt-1">
                  <div className="rail-stats rail-stats-fill">
                    <div className="rail-stat">
                      <span className="rs-lbl">{t('stats_cost')}</span>
                      <span className="rs-val">{fmt(portToDisp(totalCostPLN), 2, locale)} {portCurrLabel}</span>
                    </div>
                    <div className="rail-stat">
                      <span className="rs-lbl">{t('stats_daily')}</span>
                      {dailyChangePLN == null
                        ? <span className="rs-val text-faint">—</span>
                        : <span className={cx('rs-val', dailyChangePLN >= 0 ? 'text-up' : 'text-down')}>{dailyChangePLN >= 0 ? '+' : ''}{fmt(portToDisp(dailyChangePLN), 2, locale)} {portCurrLabel}</span>}
                    </div>
                    {/* Zysk na otwartych pozycjach i udział największej —
                        wcześniej karta była w połowie pusta. */}
                    <div className="rail-stat">
                      <span className="rs-lbl">{t('stats_unrealized')}</span>
                      {unrealized == null
                        ? <span className="rs-val text-faint">—</span>
                        : <span className={cx('rs-val !filter-none !whitespace-normal text-right', unrealized >= 0 ? 'text-up' : 'text-down')}>
                            <span className="privacy-blur whitespace-nowrap">{unrealized >= 0 ? '+' : ''}{fmt(portToDisp(unrealized), 2, locale)} {portCurrLabel}</span>
                            {totalCostPLN > 0 && <span className="font-normal opacity-80"> ({unrealized >= 0 ? '+' : ''}{fmt(unrealized / totalCostPLN * 100, 1, locale)}%)</span>}
                          </span>}
                    </div>
                    {fxEffect != null && (
                      <div className="rail-stat" title={t('stats_fx_effect_hint')}>
                        <span className="rs-lbl">{t('stats_fx_effect')}</span>
                        <span className={cx('rs-val', fxEffect >= 0 ? 'text-up' : 'text-down')}>
                          {fxEffect >= 0 ? '+' : ''}{fmt(portToDisp(fxEffect), 2, locale)} {portCurrLabel}
                        </span>
                      </div>
                    )}
                    {paidIn != null && (<>
                      <div className="rail-stat">
                        <span className="rs-lbl">{t(paidText(paidIn).label)}</span>
                        <span className="rs-val">{fmt(portToDisp(paidText(paidIn).amount), 2, locale)} {portCurrLabel}</span>
                      </div>
                      <div className="rail-stat" title={t('stats_total_gain_hint')}>
                        <span className="rs-lbl">{t('stats_total_gain')}</span>
                        <span className={cx('rs-val !filter-none !whitespace-normal text-right', totalValuePLN >= paidIn ? 'text-up' : 'text-down')}>
                          <span className="privacy-blur whitespace-nowrap">{totalValuePLN >= paidIn ? '+' : ''}{fmt(portToDisp(totalValuePLN - paidIn), 2, locale)} {portCurrLabel}</span>
                          {gainPct != null && <span className="font-normal opacity-80"> ({gainPct >= 0 ? '+' : ''}{fmt(gainPct, 1, locale)}%)</span>}
                        </span>
                      </div>
                    </>)}
                    <div className="rail-stat">
                      <span className="rs-lbl">{t('stats_largest')}</span>
                      {largest
                        ? <span className="rs-val !filter-none">{largest.symbol} · {fmt(largest.valuePLN / positionsValuePLN * 100, 1, locale)}%</span>
                        : <span className="rs-val text-faint">—</span>}
                    </div>
                    <div className="rail-stat">
                      <span className="rs-lbl">{t('stats_positions')}</span>
                      <span className="rs-val !filter-none">{positionsCount}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>)}

            {/* Obsunięcie od szczytu */}
            {on('dd') && <div key="dd" data-grid={place('dd')}><DrawdownCard headClass={head()} flows={flows} fullscreen={!editMode} /></div>}

            {/* Skład portfela */}
            {on('pie') && (<div key="pie" data-grid={place('pie')}>
              <div className="card flex h-full flex-col">
                <div className={head()}><div className="card-title">{t('pie_section')}</div></div>
                {/* „safe center", nie samo „center": zwykłe wyśrodkowanie przy
                    za niskiej karcie ucinało tyle samo u góry co u dołu, czyli
                    ścinało czubek pierścienia razem z etykietą największej
                    pozycji. Wariant safe centruje, dopóki treść się mieści, a gdy
                    się nie mieści — wraca do wyrównania od góry, więc znika
                    najwyżej ogon legendy. */}
                <div className="flex flex-1 flex-col items-center overflow-hidden px-5 pb-4 pt-2 [justify-content:safe_center]">
                  {positions.length > 0
                    ? <PortfolioPieChart positions={positions} totalValue={positionsValuePLN} currency={displayCurrency} fxRate={portFx} />
                    : <span className="text-ui text-faint">{t('no_data')}</span>}
                </div>
              </div>
            </div>)}

            {/* Alokacja sektorowa */}
            {on('alloc') && (<div key="alloc" data-grid={place('alloc')}>
              <div className="card flex h-full flex-col">
                <div className={head()}><div className="card-title">{t('alloc_section')}</div></div>
                {/* Ta sama historia co przy „Składzie portfela": overflow: auto
                    wyciągał wąski suwak, kiedy treść przelewała się o kilka
                    pikseli — a bez tego wszystko już się mieści. Idziemy na
                    hidden + safe center, żeby przy zbyt niskiej karcie ucinał się
                    ogon legendy, a nie pasek u góry. */}
                <div className="flex flex-1 flex-col overflow-hidden px-5 pb-4 pt-2 [justify-content:safe_center]">
                  {positions.length > 0
                    ? <StackedAllocation onOpenStock={onOpen} positions={positions} totalValue={positionsValuePLN} currency={displayCurrency} fxRate={portFx} />
                    : <span className="text-ui text-faint">{t('no_data')}</span>}
                </div>
              </div>
            </div>)}

            {/* Zysk zrealizowany YTD / niezrealizowany */}
            {on('realytd') && (<div key="realytd" data-grid={place('realytd')}>
              <Card className="flex h-full flex-col" fullTitle={editMode ? undefined : plView === 'realized' ? t('pf_realized_ytd') : t('unreal_pl_title')}>
                <div className={head('items-start')}>
                  <div>
                    <div data-card-title className="card-title">{plView === 'realized' ? t('pf_realized_ytd') : t('unreal_pl_title')}</div>
                    <div className="mt-0.5 text-tiny text-faint">
                      {plView === 'realized' ? t('pf_realized_sub').replace('{year}', year) : t('unreal_pl_sub')}
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center justify-end gap-3">
                    {plView === 'realized' && ytdLast && (
                      <div className={cx('pv-total whitespace-nowrap text-lg font-bold', ytdLast.pl >= 0 ? 'text-up' : 'text-down')}>
                        {ytdLast.pl >= 0 ? '+' : ''}{fmt(ytdLast.pl, 2, locale)} {portCurrLabel}
                      </div>
                    )}
                    {plView === 'unrealized' && unrealizedData.chartRows.length > 0 && (
                      <div className={cx('whitespace-nowrap text-right', unrealizedData.total >= 0 ? 'text-up' : 'text-down')}>
                        <div className="pv-total text-lg font-bold">{unrealizedData.total >= 0 ? '+' : ''}{fmt(unrealizedData.total, 2, locale)} {portCurrLabel}</div>
                        {unrealizedData.pct != null && <div className="text-tiny">{unrealizedData.pct >= 0 ? '+' : ''}{fmt(unrealizedData.pct, 1, locale)}%</div>}
                      </div>
                    )}
                    <SegmentedControl
                      options={[{ value: 'realized', label: t('pf_realized') }, { value: 'unrealized', label: t('pf_unrealized') }]}
                      value={plView}
                      onChange={setPlView}
                    />
                    <FullscreenButton />
                  </div>
                </div>
                <div className="relative min-h-0 flex-1">
                <div className="absolute inset-0 px-2 pb-3 pt-1">
                  {plView === 'unrealized' ? (
                    unrealizedData.chartRows.length > 0 ? (
                      <UnrealizedPnlBar
                        rows={unrealizedData.chartRows}
                        locale={locale}
                        onSymbolClick={sym => { const pos = positions.find(p => p.symbol === sym); if (pos) onOpen(pos); }}
                      />
                    ) : (
                      <div className="grid h-full place-items-center text-ui text-faint">
                        {metricsLoading ? t('loading_prices') : t('pf_no_priced')}
                      </div>
                    )
                  ) : ytdChartData.length >= 2 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={ytdChartData} margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
                        <defs>
                          <linearGradient id="ytdGradUp" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="var(--up)" stopOpacity={0.25} />
                            <stop offset="95%" stopColor="var(--up)" stopOpacity={0.02} />
                          </linearGradient>
                          <linearGradient id="ytdGradDown" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="var(--down)" stopOpacity={0.25} />
                            <stop offset="95%" stopColor="var(--down)" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <XAxis dataKey="date" {...axisProps} minTickGap={48}
                          tickFormatter={d => { if (!d) return ''; const [, m, day] = d.split('-'); return `${day}.${m}`; }} />
                        <YAxis {...axisProps} width={60}
                          tickFormatter={v => (isPrivate ? HIDDEN_AMOUNT : Number(v).toLocaleString(locale, { maximumFractionDigits: 0 }))} />
                        <Tooltip
                          {...tooltipProps}
                          formatter={v => [isPrivate ? HIDDEN_AMOUNT : `${v >= 0 ? '+' : ''}${fmt(v, 2, locale)} ${portCurrLabel}`, t('pf_pl_cum')]}
                          labelFormatter={d => { if (!d) return ''; const [y, m, day] = d.split('-'); return `${day}.${m}.${y}`; }}
                        />
                        <Area
                          type="monotone" dataKey="pl" strokeWidth={2}
                          stroke={ytdLast?.pl >= 0 ? 'var(--up)' : 'var(--down)'}
                          fill={ytdLast?.pl >= 0 ? 'url(#ytdGradUp)' : 'url(#ytdGradDown)'}
                          dot={ytdChartData.length <= 20 ? { r: 3, fill: 'var(--up)', strokeWidth: 0 } : false}
                          activeDot={{ r: 5 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="grid h-full place-items-center px-3 text-center text-ui text-faint">
                      {ytdChartData.length === 1 ? t('pf_ytd_one').replace('{year}', year) : t('pf_ytd_none').replace('{year}', year)}
                    </div>
                  )}
                </div>
                </div>
              </Card>
            </div>)}
          </GridLayout>
        )}
      </div>
    </>
  );
}
