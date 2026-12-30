import { Fragment, useMemo, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, TrendingUp, Coins, Wallet, TriangleAlert, WifiOff, Briefcase, Scale,
  ArrowUp, ArrowDown, MoonStar, RefreshCw, LineChart, CalendarClock, BarChart3, ListChecks, Share2, SlidersHorizontal,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import StockDetailModal from '../components/StockDetailModal';
import EtfBadge from '../components/shared/EtfBadge.jsx';
import { usePrivacy } from '../context/PrivacyContext';
import { useLanguage, useT } from '../context/LanguageContext';
import Sparkline from '../components/shared/Sparkline';
import TickerLogo from '../components/shared/TickerLogo';
import { usePortfolioMetrics } from '../hooks/usePortfolioMetrics';
import { useExtendedHours } from '../hooks/useExtendedHours.js';
import { withExtended } from '../utils/extendedHours.js';
import { ExtendedTotal } from '../components/ExtendedHours';
import useDividendEvents from '../hooks/useDividendEvents';
import { useOutside } from '../hooks/useBonds';
import { addOutside } from '../utils/outsideAssets.js';
import { pendingInterest } from '../utils/bondCash.js';
import { valueBond } from '../services/bondService.js';
import BondTodos from './dashboard/BondTodos.jsx';
import EspiCard from './dashboard/EspiCard.jsx';
import OutsideCard from './dashboard/OutsideCard.jsx';
import IndexCard from './dashboard/IndexCard.jsx';
import DrawdownCard from './portfolio/DrawdownCard.jsx';
import useMissingDividends from '../hooks/useMissingDividends';
import { useFundInfo } from '../hooks/useFundInfo.js';
import { dividendAfterTax } from '../services/dividendService.js';
import { accountTypeOf } from '../utils/accounts.js';
import GoalsCard from '../components/GoalsCard';
import ShareModal from '../components/ShareModal';
import CustomizeModal, { useSections } from '../components/CustomizeModal.jsx';
import { splitMessage, useSplitDetector } from '../hooks/useSplitDetector';
import { formatNumber, formatPercent } from '../utils/format.js';
import InsightStrip from '../components/shared/InsightStrip';
import StackedAllocation from '../components/shared/StackedAllocation';
import WinnersLosers from '../components/shared/WinnersLosers';
import PortfolioHeatmap from '../components/shared/PortfolioHeatmap';
import LogoGrid from '../components/shared/LogoGrid';
import SessionNotice from '../components/SessionNotice';
import WrappedBanner from '../components/WrappedBanner';
import HistoryRebuild from '../components/HistoryRebuild';
import HistoryChart from '../components/HistoryChart';
import UnrealizedPnlBar from '../components/shared/UnrealizedPnlBar';
import { computePortfolioValue, dailyChangePLN } from '../utils/portfolioValue.js';
import { todayCapital } from '../utils/capital.js';
import { valueHistory, rowsInRange } from '../utils/valueHistory.js';
import { cashResult, normalizeType, divNet } from '../utils/transactions.js';
import { computeRealizedTrades } from '../utils/realizedPL.js';
import { rateOfTx } from '../utils/fxHistory.js';
import { annualPct, returnSeries } from '../utils/historyStats.js';
import { useFlowRows } from '../hooks/useFlowRows.js';
import { useLiveSnapshots } from '../hooks/useLiveSnapshots.js';
import { anySessionOpen, isTradingDay } from '../utils/marketCalendar.js';
import { driftAlerts, loadTargets, loadDriftThreshold } from '../utils/rebalance.js';
import { lsSet } from '../utils/safeStorage.js';
import { PageSkeleton } from '../components/RouteFallback';
import {
  Badge, Button, Callout, Card, EmptyState, FullscreenButton, Field, Input, Modal, PageHeader, SegmentedControl, Stat,
} from '../components/ui';
import { cx } from '../components/ui/cx.js';
import { isAggregateView, livePosition } from '../utils/portfolioView.js';
import { localDate } from '../utils/localDate.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import StartActions from '../components/StartActions';
import ExampleBanner from '../components/ExampleBanner';
import MobileDashboard from './dashboard/MobileDashboard.jsx';

function fmt(n, decimals = 2, locale = 'pl-PL') {
  if (n == null || isNaN(n)) return '—';
  return n.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}


// Wiersz „Top ruchy dzisiaj" — cały jest przyciskiem otwierającym spółkę.
function MoverRow({ pos, onOpen, locale, fmtN }) {
  const up = pos.dailyChg >= 0;
  return (
    <button
      type="button"
      onClick={() => onOpen(pos)}
      className="flex w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left transition-colors last:border-b-0 hover:bg-panel-hover"
    >
      <TickerLogo symbol={pos.symbol} size={28} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-ui font-bold text-fg">{pos.symbol.replace('.WA', '')}<EtfBadge symbol={pos.symbol} name={pos.name} type={pos.type} /></div>
        {pos.name && <div className="truncate text-tiny text-faint">{pos.name}</div>}
      </div>
      <div className="min-w-[58px] text-right">
        <div className={cx('text-ui font-semibold', up ? 'text-up' : 'text-down')}>
          {formatPercent(pos.dailyChg, { locale, decimals: 2 })}
        </div>
        {pos.price != null && <div className="text-tiny text-faint">{fmtN(pos.price)}</div>}
      </div>
    </button>
  );
}

function MoverGroup({ tone, label, items, ...rowProps }) {
  const Arrow = tone === 'up' ? ArrowUp : ArrowDown;
  return (
    <>
      <div className={cx('flex items-center gap-1 px-4 pb-1 pt-3 text-tiny font-bold uppercase tracking-wider', tone === 'up' ? 'text-up' : 'text-down')}>
        <Arrow size={11} aria-hidden /> {label}
      </div>
      {items.length === 0
        ? <div className="px-4 pb-2 pt-1 text-small text-faint">—</div>
        : items.map(pos => <MoverRow key={pos.symbol} pos={pos} {...rowProps} />)}
    </>
  );
}

let lastSave = {};        // ostatni zapis wartości dnia: { key, at }
const HOME_KEY = 'myfund_sections_home';
const HOME_IDS = ['kpi', 'day', 'chart', 'movers', 'wig20', 'dd', 'outside', 'goals', 'logos', 'heatmap', 'unreal', 'alloc', 'winners'];
const HOME_IDS_MOBILE = ['chart', 'quick', 'kpi', 'stocks', 'wig20', 'dd', 'outside', 'alloc', 'nextdiv', 'goals'];
// Start na telefonie jest celowo krótki — dodatkowe wykresy włącza się samemu.
const HOME_OFF_MOBILE = ['wig20', 'dd'];
// Karty, które stoją obok siebie, gdy są w układzie jedna po drugiej.
const HOME_PAIRS = {
  chart: ['movers', 'lg:grid-cols-[minmax(0,1fr)_360px]'],
  wig20: ['dd', 'lg:grid-cols-2'],
  alloc: ['winners', 'lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]'],
};

function HomeBlocks({ ids, blocks }) {
  const shown = ids.filter(id => blocks[id]);
  const paired = new Set(Object.entries(HOME_PAIRS).flatMap(([id, [partner]]) => [id, partner]));
  const out = [];
  for (let i = 0; i < shown.length; i++) {
    const id = shown[i], [partner, cols] = HOME_PAIRS[id] ?? [];
    if (partner && shown[i + 1] === partner) {
      out.push(<div key={id} className={cx('mb-4 grid gap-4', cols)}>{blocks[id]}{blocks[partner]}</div>);
      i++;
    } else if (paired.has(id)) {
      out.push(<div key={id} className="mb-4 grid grid-cols-[minmax(0,1fr)]">{blocks[id]}</div>);
    } else out.push(<Fragment key={id}>{blocks[id]}</Fragment>);
  }
  return out;
}

export default function Dashboard() {
  const { portfolio, transactions, snapshots, loading, stale, error, fxRates, fxStale, cash, saveCash, invested, saveSnapshot, saveBatchSnapshots, activePortfolio, activePortfolioId, portfolios, displayName, displayCurrency, refresh, applySplit, canWrite, shared, viewOnly, holdingsByPortfolio, switchPortfolio } = useApp();
  const currLabel = displayCurrency === 'PLN' ? 'zł' : displayCurrency;
  const { isPrivate } = usePrivacy();
  const { locale } = useLanguage();
  const t = useT();
  const navigate = useNavigate();
  const fmtN = (n, decimals = 2) => fmt(n, decimals, locale);
  const isMobile = useIsMobile();
  const sections = useSections(isMobile ? `${HOME_KEY}_m` : HOME_KEY, isMobile ? HOME_IDS_MOBILE : HOME_IDS, isMobile ? HOME_OFF_MOBILE : []);
  const [customizing, setCustomizing] = useState(false);
  const [tf, setTf] = useState('MAX');
  const [selectedStock, setSelectedStock] = useState(null);
  const [showCashModal, setShowCashModal] = useState(false);
  const [cashEdit, setCashEdit] = useState({});
  const [savingCash, setSavingCash] = useState(false);
  const [wlMode, setWlMode] = useState('pct');
  const { enrichPosition, histFx } = usePortfolioMetrics(portfolio, transactions, fxRates);
  // Obligacje, PPK, lokaty… — poza dziennymi zapisami, które obejmują akcje i gotówkę.
  const outside = useOutside();
  // Odsetki do dopisania i obligacje po terminie — w konkretnym portfelu, do którego można zapisać.
  const bondTodos = useMemo(() => {
    const { bonds, indexes } = outside.input;
    if (!canWrite || !indexes) return null;
    const today = localDate();
    const interest = pendingInterest(bonds, indexes, today);
    const matured = bonds.filter(b => !b.closed && valueBond(b, indexes).maturityDate <= today);
    return interest.length || matured.length ? { interest, matured } : null;
  }, [outside.input, canWrite]);
  // Do uzupełnienia: niezastosowane splity i dywidendy bez zapisu — bez tego
  // widać je tylko po wejściu na Portfel albo Dywidendy.
  const { alerts: splitAlerts, dismissAlert } = useSplitDetector(holdingsByPortfolio ?? portfolio, transactions);
  const missingDivs = useMissingDividends(portfolio, transactions);
  const etfs = useFundInfo(transactions.map(tx => tx.symbol));   // kraj funduszu → stawka podatku od dywidend
  const [applyingSplit, setApplyingSplit] = useState(null);
  const [showShare, setShowShare] = useState(false);
  async function applySplitNow(a) {
    setApplyingSplit(a.key);
    try { await applySplit({ symbol: a.symbol, date: a.date, ratio: a.ratio, label: a.label }); }
    catch { /* komunikat pokaże Portfel; tu zostaje propozycja */ }
    finally { setApplyingSplit(null); }
  }

  const symbols = useMemo(() => [...new Set(portfolio.map(p => p.symbol))], [portfolio]);
  const { allCalendarEvents } = useDividendEvents(symbols);
  const todayStr = localDate();
  const nextDividend = allCalendarEvents.find(e => e.date >= todayStr);

  // ── Live positions (market prices + enrichment) ──────────────────────────
  const extQuotes = useExtendedHours(portfolio);
  const allPositions = useMemo(
    () => withExtended(portfolio.map(pos => enrichPosition(pos)), extQuotes),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [portfolio, fxRates, enrichPosition, extQuotes]
  );

  const topMovers = useMemo(() => {
    // Spółka z kilku portfeli (widok „Wszystkie”) raz, a do najgorszych
    // trafiają tylko spadki — przy kilku pozycjach ta sama spółka na +0,3%
    // stała wcześniej w obu listach.
    const bySymbol = new Map();
    for (const p of allPositions) if (p.dailyChg != null && !bySymbol.has(p.symbol)) bySymbol.set(p.symbol, p);
    const sorted = [...bySymbol.values()].sort((a, b) => b.dailyChg - a.dailyChg);
    return {
      gainers: sorted.filter(p => p.dailyChg > 0).slice(0, 3),
      losers: sorted.filter(p => p.dailyChg < 0).slice(-3).reverse(),
    };
  }, [allPositions]);

  // ── KPI — real-time values from live positions, not stale snapshots ────────
  const kpi = useMemo(() => {
    // Transaction-derived (no live price needed)
    // Ta sama sciezka co Portfel, Analiza i Zamkniete pozycje. Wlasne liczenie,
    // ktore tu bylo, brało costBasis wprost z transakcji — a SELL-e z importu
    // brokera go nie maja. Fallback na `tx.price` dawal wtedy
    // (price - price) * qty = 0, wiec kazda taka sprzedaz liczyla sie jako zero
    // zysku. Na koncie uzytkownika 636 z 640 SELL-ow nie ma costBasis, stad
    // kafel pokazywal +114 zamiast pelnej kwoty.
    //
    // computeRealizedTrades odtwarza koszt nabycia z historii BUY (ta sama
    // srednia wazona co avgPrice w portfelu) i pomija tylko te sprzedaze,
    // dla ktorych naprawde nie ma pokrycia w zakupach.
    const realizedPLN = computeRealizedTrades(transactions, fxRates, histFx)
      .reduce((sum, t) => sum + t.plPLN, 0);

    // normalizeType: „DIVIDEND" z importu brokera to też dywidenda — wcześniej
    // kafelek i ROI ją pomijały (Transakcje i Dywidendy już ją liczą).
    // Kwoty po podatku pobranym u źródła — tyle wpłynęło na rachunek.
    const dividendsPLN = transactions
      .filter(t => normalizeType(t.type) === 'DIV')
      .reduce((sum, d) => sum + divNet({ ...d, qty: d.qty || 1, price: d.price || 0 }) * rateOfTx(d, histFx, fxRates), 0);

    const sorted      = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
    const sparkValues = sorted.slice(-60).map(s => s.total ?? 0);

    const cashValue        = Object.entries(cash).reduce((s, [cur, amt]) => s + (amt || 0) * (fxRates[cur] ?? 1), 0);

    // Ta sama funkcja co w Portfolio — patrz utils/portfolioValue.js.
    const { totalValue, positionsValue, pricesLoaded, staleTotal, partialPrices } =
      computePortfolioValue(allPositions, snapshots, cashValue + outside.value);

    // Unrealized P&L / ROI: sumuje po pozycjach z ceną (bez ceny → 0).
    // Koszt jak w pozycjach (po kursie zakupu) — inaczej % zysku dzielił
    // wynik z walutą przez koszt po dzisiejszym kursie.
    const costBasis  = allPositions.reduce((s, p) => s + (p.costPLN ?? 0), 0);
    const unrealPLN  = allPositions.reduce((s, p) => s + (p.plPLN ?? 0), 0);
    const unrealPct  = pricesLoaded && costBasis > 0 ? (unrealPLN / costBasis) * 100 : null;
    const totalROI   = pricesLoaded && costBasis > 0
      ? ((positionsValue + realizedPLN + dividendsPLN - costBasis) / costBasis) * 100
      : null;

    return {
      totalValue, positionsValue, cashValue, costBasis,
      unrealPLN, unrealPct, totalROI,
      realizedPLN, dividendsPLN,
      sparkValues, pricesLoaded, staleTotal, partialPrices,
    };
  }, [allPositions, snapshots, transactions, fxRates, cash, outside.value, histFx]);

  // Netto jak na stronie Dywidendy, do której prowadzi kafelek.
  const annualDivPLN = useMemo(() => {
    const yearAgo = new Date();
    yearAgo.setFullYear(yearAgo.getFullYear() - 1);
    const yearCutStr = yearAgo.toISOString().slice(0, 10);
    return transactions
      .filter(t => normalizeType(t.type) === 'DIV' && t.date >= yearCutStr)
      .reduce((sum, d) => sum + dividendAfterTax(d, accountTypeOf(d, portfolios, activePortfolio)) * rateOfTx(d, histFx, fxRates), 0);
    // etfs: stawki zależą od kraju funduszu, który dochodzi po chwili.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions, fxRates, histFx, portfolios, activePortfolio, etfs]);

  // ── Zysk, procent i stopa roczna — te same liczby co w Portfelu i Historii ──
  const liveSnapshots = useLiveSnapshots(enrichPosition), flows = useFlowRows(liveSnapshots);
  const gain = useMemo(() => {
    const last = returnSeries(flows, { whole: true }).at(-1);
    // Pierwsze chwile nowego konta, przed pierwszym zapisem: suma składników.
    if (!last) {
      // Żadna pozycja nie ma ceny: zysk jest nieznany, a nie zerowy.
      if (allPositions.length && allPositions.every(p => p.valuePLN == null)) return { pln: null, pct: null, irr: null };
      const pln = kpi.unrealPLN + kpi.realizedPLN + kpi.dividendsPLN + transactions.reduce((s, tx) => s + cashResult(tx) * rateOfTx(tx, histFx, fxRates), 0);
      return { pln, pct: kpi.costBasis > 0 ? pln / kpi.costBasis * 100 : null, irr: null };
    }
    return { pln: last.profit, pct: last.pct, irr: annualPct(flows) };
  }, [flows, kpi, allPositions, transactions, histFx, fxRates]);

  // ── Snapshot — only save when ALL positions are priced ──────────────────
  // `.some` zapisywał częściowy total gdy tylko jedna pozycja miała cenę
  // (weekend/rate-limit YF) — 2026-07-19/20 zapisały ~25% prawdziwej wartości.
  const positionsValueKey = `${allPositions.reduce((s, p) => s + (p.valuePLN ?? 0), 0).toFixed(0)}|${kpi.cashValue.toFixed(0)}`;
  useEffect(() => {
    if (loading || stale) return;
    const allPriced = allPositions.every(p => p.valuePLN != null);
    if (!allPriced) return;

    // Zamrażamy fx dnia razem ze snapshotem — historyczne wartości nie
    // będą się już zmieniać z aktualnym kursem NBP (PR #15).
    const fxSnapshot = { ...fxRates };
    const totalValue = allPositions.reduce((s, p) => s + (p.valuePLN ?? 0), 0)
      + Object.entries(cash).reduce((s, [cur, amt]) => s + (amt || 0) * (fxRates[cur] ?? 1), 0);
    const investedValue = allPositions.reduce((s, p) => s + (p.costPLNNow ?? 0), 0);
    // Sama gotówka też się liczy — bez jej zapisu brakowało jej w historii „Wszystkie”.
    if (!(totalValue > 0 && (investedValue > 0 || allPositions.length === 0))) return;
    // Kapitał własny (wpłaty − wypłaty) — Historia odejmuje go od wartości,
    // żeby wpłaty i zakupy nie liczyły się jako zysk. Patrz utils/capital.js.
    const today = localDate();
    const { capital, native } = todayCapital({ snapshots, holdings: portfolio, cash, transactions, fxRates, today });
    // Grupa portfeli: wartości zapisują się per portfel w jego widoku i nocą.
    if (isAggregateView(activePortfolioId) && activePortfolioId !== 'all') return;
    // Kursy odświeżają się co kilka minut, a zapis wysyła cały portfel: sama zmiana kursów — najwyżej co pół godziny.
    const saveKey = [activePortfolioId, today, investedValue.toFixed(0), JSON.stringify(cash), transactions.length].join('|');
    if (lastSave.key === saveKey && Date.now() - lastSave.at < 30 * 60_000) return;
    lastSave = { key: saveKey, at: Date.now() };
    if (activePortfolioId === 'all') {
      // Widok „Wszystkie" łączy ten sam symbol z kilku portfeli pod jednym
      // _portfolioId i nie zna gotówki per portfel — zapis per portfel był
      // więc błędny (bez gotówki, cudze akcje w obcym portfelu). Przy jednym
      // portfelu dane są jego własne; przy kilku zostawiamy to schedulerowi.
      if (portfolios.length !== 1) return;
      saveBatchSnapshots({
        [portfolios[0].id]: { total: totalValue, invested: investedValue, fx: fxSnapshot, capital, capitalNative: native },
      });
    } else {
      // Automatyczny zapis — przy konflikcie wersji AppContext sam wczyta świeże dane.
      saveSnapshot(totalValue, investedValue, fxSnapshot, { capital, native }).catch(() => { lastSave = {}; });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positionsValueKey, loading]);

  const dailyChange = useMemo(() => {
    const pln = dailyChangePLN(allPositions);
    if (pln == null) return { pln: null, pct: null };
    // Procent względem wczorajszej wartości, nie dzisiejszej.
    const prev = kpi.totalValue - pln;
    const pct = prev > 0 ? (pln / prev) * 100 : null;
    return { pln, pct };
  }, [allPositions, kpi.totalValue]);

  const snapshotsFiltered = useMemo(() => {
    const today = localDate();
    // Akcje i gotówka, jak w zapisach — reszta majątku dochodzi niżej.
    const listed = kpi.staleTotal ? kpi.totalValue : kpi.totalValue - outside.value;
    let rows = valueHistory({
      snapshots, total: kpi.totalValue > 0 ? listed : null, invested, holdings: portfolio, cash, cashPLN: kpi.cashValue,
      transactions, fxRates, today, base: displayCurrency,
    });
    // Nowy portfel z akcjami: bez zmyślania dni sprzed pierwszego zapisu.
    if (outside.rows.length && (rows.length >= 2 || !portfolio.length)) rows = addOutside(rows, outside.input, { listed, today });
    return rowsInRange(rows, tf);
  }, [snapshots, tf, kpi.totalValue, kpi.staleTotal, kpi.cashValue, outside, invested, fxRates, portfolio, cash, transactions, displayCurrency]);

  const blur = isPrivate;

  if (loading && !portfolio.length) {
    return <PageSkeleton />;
  }

  // Fetch danych padł (backend nie odpowiada) i nie mamy nic w pamięci — pokaż
  // uczciwy błąd połączenia z retry zamiast mylących „0 zł" jak przy pustym portfelu.
  if (error && !loading && !portfolio.length) {
    return (
      <EmptyState
        icon={WifiOff}
        title={t('connection_error')}
        description={t('connection_error_hint')}
        action={<Button variant="primary" icon={RefreshCw} onClick={() => refresh()}>{t('refresh_data')}</Button>}
        className="py-16"
      />
    );
  }

  const fmtVal = (n, d = 0) => n == null || isNaN(n)
    ? '—'
    : n.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d });
  const dispFx = fxRates[displayCurrency] ?? 1;
  const fmtDisp = (n, d = 0) => fmtVal(n == null ? null : n / dispFx, d);
  const sign = v => (v >= 0 ? '+' : '');

  // „Rynek zamknięty”, gdy dziś nie ma sesji ani na GPW, ani w USA
  // (weekend albo święto na obu giełdach).
  const dayIn = tz => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  const isWeekend = !isTradingDay(dayIn('Europe/Warsaw'), 'GPW') && !isTradingDay(dayIn('America/New_York'), 'NYSE');
  const live = anySessionOpen(portfolio.map(p => p.symbol));

  // Niezrealizowany P&L per pozycja (waluta wyświetlania) — top 5 + worst 5
  const unrealRows = (() => {
    const rows = allPositions
      .filter(p => p.plPLN != null)
      .map(p => ({ symbol: p.symbol, pl: parseFloat((p.plPLN / dispFx).toFixed(2)) }))
      .sort((a, b) => b.pl - a.pl);
    return rows.length > 10 ? [...rows.slice(0, 5), ...rows.slice(-5)] : rows;
  })();

  const dayChipVal = dailyChange.pct != null
    ? (dailyChange.pct >= 0 ? '+' : '') + fmtVal(dailyChange.pct, 2) + '%'
    : null;
  const unrealChipVal = kpi.unrealPct != null
    ? (kpi.unrealPct >= 0 ? '+' : '') + fmtVal(kpi.unrealPct, 2) + '%'
    : null;
  const irrChipVal = gain.irr != null
    // Z etykietą: bez niej roczna stopa zwrotu całego portfela stała pod
    // „Wolne środki" i czytała się jak oprocentowanie gotówki.
    ? `IRR ${formatPercent(gain.irr, { locale, decimals: 1 })}/r`
    : null;

  // Nieaktualny kurs walut idzie przed resztą: fałszuje przeliczenie
  // każdej pozycji w obcej walucie, więc jest gorszy niż brak ceny.
  const valueHint = fxStale ? (fxStale === 'fallback' ? t('fx_fallback') : t('fx_stale'))
    : kpi.staleTotal ? t('last_session')
    : kpi.partialPrices ? t('prices_partial')
    : kpi.pricesLoaded ? t('today') : t('loading_prices');
  const valueHintWarn = Boolean(fxStale || kpi.staleTotal || kpi.partialPrices);

  const currentGainPLN = gain.pln;
  const currentGainPct = gain.pct;
  // Reszta zysku: dywidendy, odsetki, opłaty i waluta na gotówce.
  const otherGainPLN = gain.pln == null ? 0 : gain.pln - kpi.unrealPLN - kpi.realizedPLN;
  const gainUp = currentGainPLN >= 0;

  const notFound = allPositions.filter(p => p.notFound).map(p => p.symbol);
  const staleQuotes = allPositions.filter(p => p.staleSince);
  // Odchylenie od docelowych udziałów (Analiza → Alokacja), gdy wszystkie
  // pozycje mają cenę — przy brakach udziały byłyby fałszywe.
  const priced = allPositions.filter(p => p.valuePLN > 0);
  const drift = kpi.pricesLoaded
    ? driftAlerts(priced, loadTargets(), priced.reduce((s, p) => s + p.valuePLN, 0), loadDriftThreshold())
    : [];
  const TF_OPTIONS = ['1T', '1M', '3M', '6M', '1R', 'MAX'];

  const alerts = (
    <>
      <SessionNotice className="mb-4" />
      {/* Bledne tickery — pokazujemy wprost. Bez tego jeden zly ticker
          (jak SMSN zamiast SMSN.IL) siedzial w portfelu 20 dni bez sygnalu:
          scheduler po cichu pomijal snapshoty calego portfela. */}
      {notFound.length > 0 && (
        <Callout
          tone="warn"
          icon={TriangleAlert}
          title={`${t('ticker_not_found')}: ${notFound.join(', ')}`}
          onClick={() => navigate('/portfolio')}
          className="mb-4"
        >
          {t('ticker_not_found_hint')}
        </Callout>
      )}

      {(splitAlerts.length > 0 || missingDivs.length > 0 || bondTodos) && (
        <Callout tone="info" icon={ListChecks} title={t('todo_title')} className="mb-4">
          <ul className="mt-1 grid gap-1.5">
            {splitAlerts.map(a => (
              <li key={`${a.portfolioId ?? ''}|${a.key}`} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="w-full"><b>{a.symbol}</b>. {splitMessage(a, t, locale)}</span>
                {a.portfolioId
                  ? <Button size="sm" variant="primary" onClick={() => switchPortfolio(a.portfolioId)}>{t('split_open_portfolio').replace('{name}', portfolios.find(p => p.id === a.portfolioId)?.name ?? '')}</Button>
                  : <Button size="sm" variant="primary" loading={applyingSplit === a.key} disabled={!canWrite} onClick={() => applySplitNow(a)}>{t('split_apply')}</Button>}
                <Button size="sm" onClick={() => dismissAlert(a.key)}>{t('split_already')}</Button>
              </li>
            ))}
            {missingDivs.length > 0 && (
              <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  {t('todo_divs').replace('{n}', missingDivs.length)}{' '}
                  <span className="text-faint">{missingDivs.slice(0, 4).map(m => `${m.symbol} (${new Date(`${m.exDate}T12:00:00`).toLocaleDateString(locale)})`).join(', ')}{missingDivs.length > 4 ? '…' : ''}</span>
                </span>
                <Button size="sm" onClick={() => navigate('/dividends')}>{t('todo_divs_btn')}</Button>
              </li>
            )}
            {bondTodos && <BondTodos {...bondTodos} />}
          </ul>
        </Callout>
      )}

      {staleQuotes.length > 0 && (
        <Callout
          tone="warn"
          icon={CalendarClock}
          title={`${t('quote_stale_title')}: ${staleQuotes.map(p => `${p.symbol} (${new Date(p.staleSince * 1000).toLocaleDateString(locale)})`).join(', ')}`}
          onClick={() => navigate('/portfolio')}
          className="mb-4"
        >
          {t('quote_stale_hint')}
        </Callout>
      )}

      {drift.length > 0 && (
        <Callout
          tone="warn"
          icon={Scale}
          title={t('drift_title')}
          onClick={() => { lsSet('myfund_analysis_tab', 'allocation'); navigate('/analysis'); }}
          className="mb-4"
        >
          {drift.map(d => `${d.symbol} ${d.dev > 0 ? '+' : '−'}${formatNumber(Math.abs(d.dev), 1)} ${t('pp_short')}`).join(' · ')} — {t('drift_hint')}
        </Callout>
      )}

      <EspiCard positions={allPositions} />
    </>
  );
  const goals = <GoalsCard value={kpi.totalValue} monthlyDividends={annualDivPLN / 12} dispFx={dispFx} currLabel={currLabel} />;
  const outsideCard = <OutsideCard rows={outside.rows} dispFx={dispFx} currLabel={currLabel} blur={blur} />;
  // Bez zapisów wartości nie ma czego rysować — nowy portfel nie dostaje dwóch pustych kart.
  const wig20Card = snapshots.length >= 2 && <IndexCard flows={flows} snapshots={liveSnapshots} />;
  const drawdownCard = snapshots.length >= 2 && <div className="h-[380px] lg:h-full lg:min-h-[380px]"><DrawdownCard headClass="card-head" flows={flows} /></div>;
  const editCash = viewOnly ? undefined : () => { setCashEdit({ ...cash }); setShowCashModal(true); };

  // Karty Startu na komputerze; kolejność i widoczność ustawia się w „Dostosuj”.
  const blocks = isMobile ? {} : {
    kpi: (
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          hero
          blur={blur}
          icon={Activity}
          label={t('portfolio_value')}
          value={kpi.totalValue == null ? '—' : `${fmtDisp(kpi.totalValue)} ${currLabel}`}
          delta={(kpi.pricesLoaded || kpi.partialPrices) ? dayChipVal : null}
          deltaTone={dailyChange.pln >= 0 ? 'up' : 'down'}
          hint={valueHint}
          hintTone={valueHintWarn ? 'warn' : undefined}
          footer={!kpi.staleTotal && <ExtendedTotal positions={allPositions} totalPLN={kpi.totalValue} fx={dispFx} label={currLabel} blur={blur} className="!text-small" />}
          spark={kpi.sparkValues.length >= 2 ? <Sparkline data={kpi.sparkValues.slice(-24)} width={72} height={26} /> : null}
          onClick={() => navigate('/portfolio')}
        />
        <Stat
          blur={blur}
          icon={TrendingUp}
          label={t('current_gain')}
          tone={currentGainPLN == null ? undefined : gainUp ? 'up' : 'down'}
          value={currentGainPLN == null ? '—' : `${sign(currentGainPLN)}${fmtDisp(currentGainPLN)} ${currLabel}`}
          delta={currentGainPct != null ? `${sign(currentGainPct)}${fmtVal(currentGainPct, 2)}%` : null}
          deltaTone={gainUp ? 'up' : 'down'}
          extra={irrChipVal && <Badge tone={gain.irr >= 0 ? 'up' : 'down'} className={blur ? 'privacy-blur' : undefined}>{irrChipVal}</Badge>}
          hint={
            <span className={cx('grid w-full grid-cols-[auto_1fr] gap-x-3', blur && 'privacy-blur')}>
              <span>{t('realized_short')}</span>
              <span className={cx('text-right', kpi.realizedPLN >= 0 ? 'text-up' : 'text-down')}>{sign(kpi.realizedPLN)}{fmtDisp(kpi.realizedPLN)}</span>
              <span>{t('paper_short')}</span>
              {currentGainPLN == null ? <span className="text-right">—</span>
                : <span className={cx('text-right', kpi.unrealPLN >= 0 ? 'text-up' : 'text-down')}>{sign(kpi.unrealPLN)}{fmtDisp(kpi.unrealPLN)}</span>}
              {Math.abs(otherGainPLN / dispFx) >= 0.5 && (<>
                <span>{t('other_gain_short')}</span>
                <span className={cx('text-right', otherGainPLN >= 0 ? 'text-up' : 'text-down')}>{sign(otherGainPLN)}{fmtDisp(otherGainPLN)}</span>
              </>)}
            </span>
          }
          onClick={() => navigate('/closed')}
        />
        <Stat
          blur={blur}
          icon={Coins}
          label={`${t('div_12m_label')} · ${t('net')}`}
          value={`${fmtDisp(annualDivPLN)} ${currLabel}`}
          hint={nextDividend ? `${t('next_prefix')}: ${nextDividend.symbol}` : t('last_12m')}
          onClick={() => navigate('/dividends')}
        />
        <Stat
          blur={blur}
          icon={Wallet}
          label={t('free_cash')}
          value={`${fmtDisp(kpi.cashValue)} ${currLabel}`}
          hint={`${t('account_label')} · ${displayCurrency}`}
          onClick={editCash}
        />
      </div>
    ),
    // Pasek dnia: co się dziś działo.
    day: allPositions.length > 0 && (
        <InsightStrip
          positions={allPositions}
          dailyChangePLN={dailyChange.pln}
          dailyChangePct={dailyChange.pct}
          onSymbolClick={setSelectedStock}
          displayCurrency={displayCurrency}
          fxRate={dispFx}
        />
    ),
    chart: (
      <Card className="flex flex-col" fullTitle={t('portfolio_value_tf')}>
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-1 pt-4">
            <div className="min-w-0">
              <div className="text-label font-semibold uppercase text-faint">{t('portfolio_value_tf')} · {tf}</div>
              <div className={cx('mt-1 whitespace-nowrap text-[22px] font-semibold tracking-tight text-fg', blur && 'privacy-blur')}>
                {kpi.totalValue == null ? '—' : `${fmtDisp(kpi.totalValue)} ${currLabel}`}
                {kpi.staleTotal && <span className="ml-2 text-tiny font-medium text-faint">~ {t('last_session')}</span>}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <SegmentedControl options={TF_OPTIONS} value={tf} onChange={setTf} />
              <FullscreenButton />
            </div>
          </div>
          <div className="flex flex-1 flex-col px-3 pb-4 pt-1">
            {snapshotsFiltered.length >= 2
              ? <div className="relative min-h-[292px] flex-1"><HistoryChart fill data={snapshotsFiltered} displayCurrency={displayCurrency} fxRate={fxRates[displayCurrency] ?? 1} /></div>
              : <EmptyState icon={LineChart} title={t('not_enough_history')} className="py-8" />}
          </div>
        </Card>
    ),
    movers: (
      <Card
          title={t('top_movers_today')}
          actions={
            <span className="flex items-center gap-1.5 text-tiny text-dim">
              <span className={live ? 'dot-status' : 'dot-status closed'} />
              {t(live ? 'market_live' : 'market_closed_status')}
            </span>
          }
        >
          {topMovers.gainers.length === 0 && topMovers.losers.length === 0
            ? <EmptyState icon={isWeekend ? MoonStar : Activity} title={isWeekend ? t('market_closed') : t('no_data')} className="py-8" />
            : (
              <div className="pb-1">
                <MoverGroup tone="up" label={t('movers_best')} items={topMovers.gainers} onOpen={setSelectedStock} locale={locale} fmtN={fmtN} />
                <MoverGroup tone="down" label={t('movers_worst')} items={topMovers.losers} onOpen={setSelectedStock} locale={locale} fmtN={fmtN} />
              </div>
            )}
        </Card>
    ),
    wig20: wig20Card,
    dd: drawdownCard,
    outside: outsideCard,
    goals,
    // Spółki jako kafelki z logo; kropka = kierunek zmiany dnia.
    logos: allPositions.some(p => p.qty > 0) && (
        <Card
          className="mb-4"
          title={t('logo_grid_title')}
          actions={(() => {
            const up = allPositions.filter(p => p.qty > 0 && p.dailyChg > 0).length;
            const down = allPositions.filter(p => p.qty > 0 && p.dailyChg < 0).length;
            return <span className="text-small tabular-nums"><span className="text-up">▲ {up}</span> <span className="text-faint">·</span> <span className="text-down">▼ {down}</span></span>;
          })()}
        >
          <div className="px-4 pb-4 pt-3">
            <LogoGrid positions={allPositions} onOpen={setSelectedStock} />
          </div>
        </Card>
    ),
    // Mapa portfela: wielkość = wartość, kolor = zmiana dnia.
    heatmap: allPositions.some(p => p.valuePLN > 0) && (
        <Card className="mb-4" title={t('heatmap_title')}>
          <div className="px-4 pb-4 pt-3">
            <PortfolioHeatmap positions={allPositions} onOpen={setSelectedStock} height={320} />
          </div>
        </Card>
    ),
    unreal: unrealRows.length > 0 && (
        <Card className="mb-4">
          <div className="card-head items-start">
            <div>
              <div className="card-title">{t('unreal_pl_title')}</div>
              <div className="mt-0.5 text-tiny text-faint">{t('unreal_pl_sub')}</div>
            </div>
            <div className={cx('whitespace-nowrap text-right', blur && 'privacy-blur', kpi.unrealPLN >= 0 ? 'text-up' : 'text-down')}>
              <div className="text-base font-bold">{sign(kpi.unrealPLN)}{fmtDisp(kpi.unrealPLN, 2)} {currLabel}</div>
              {unrealChipVal && <div className="text-tiny">{unrealChipVal}</div>}
            </div>
          </div>
          <div className="px-2 pb-3 pt-1" style={{ height: unrealRows.length * 30 + 40 }}>
            <UnrealizedPnlBar
              rows={unrealRows}
              locale={locale}
              onSymbolClick={(sym) => {
                const pos = allPositions.find(p => p.symbol === sym);
                if (pos) setSelectedStock(pos);
              }}
            />
          </div>
        </Card>
    ),
    alloc: allPositions.length > 0 && (
      <Card title={t('sector_alloc')}>
            <div className="px-5 py-4">
              <StackedAllocation onOpenStock={setSelectedStock} positions={allPositions} totalValue={kpi.positionsValue} currency={displayCurrency} fxRate={dispFx} />
            </div>
          </Card>
    ),
    winners: allPositions.length > 0 && (
      <Card
            title={t('winners_losers')}
            actions={
              <SegmentedControl
                options={[{ value: 'pct', label: t('wl_mode_pct') }, { value: 'abs', label: currLabel }]}
                value={wlMode}
                onChange={setWlMode}
              />
            }
          >
            <div className="px-5 py-4">
              <WinnersLosers positions={allPositions} onSymbolClick={setSelectedStock} mode={wlMode} fxRate={dispFx} currLabel={currLabel} locale={locale} />
            </div>
          </Card>
    ),
  };

  // Bez spółek i innego majątku: od czego zacząć. Zupełnie pusty portfel nie potrzebuje wykresów z zerami.
  const start = !portfolio.length && !outside.rows.length && !loading && (
    <EmptyState icon={Briefcase} title={t('no_portfolio_data')} description={t('start_hint')} action={<StartActions />} className="py-16" />
  );
  const blank = start && !transactions.length && !(kpi.totalValue > 0);

  return (
    <div>
      <ExampleBanner />
      {isMobile ? (
        <MobileDashboard
          kpi={{ ...kpi, annualDivPLN }} dailyChange={dailyChange} valueHint={valueHint} valueHintWarn={valueHintWarn}
          gainPLN={currentGainPLN} gainPct={currentGainPct} irrLabel={irrChipVal} nextDividend={nextDividend}
          positions={allPositions} history={snapshotsFiltered} tf={tf} setTf={setTf} tfOptions={TF_OPTIONS}
          blur={blur} dispFx={dispFx} currLabel={currLabel} displayCurrency={displayCurrency}
          onOpenStock={setSelectedStock} onEditCash={editCash} onShare={shared ? undefined : () => setShowShare(true)} canAdd={!viewOnly}
          alerts={alerts} goals={goals} outside={outsideCard} wig20={wig20Card} dd={drawdownCard}
          sections={sections.visible} onCustomize={() => setCustomizing(true)}
          start={start}
        />
      ) : (
      <>
      <PageHeader
        title={`${t('greeting')}, ${displayName ?? t('investor_fallback')}`}
        subtitle={new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
        actions={(
          <>
            <Button size="sm" icon={BarChart3} onClick={() => navigate('/market/gpw')}>{t('dash_session_gpw')}</Button>
            <Button size="sm" icon={BarChart3} onClick={() => navigate('/market/us')}>{t('dash_session_us')}</Button>
            {!shared && <Button size="sm" icon={Share2} onClick={() => setShowShare(true)}>{t('share_show_friends')}</Button>}
            <Button size="sm" icon={SlidersHorizontal} onClick={() => setCustomizing(true)}>{t('cust_btn')}</Button>
          </>
        )}
      />

      {blank ? <Card>{start}</Card> : (
        <>
          <WrappedBanner />
          <div className="mb-4 empty:hidden"><HistoryRebuild /></div>

          {alerts}

          <HomeBlocks ids={sections.visible} blocks={blocks} />
          {start}
        </>
      )}
      </>
      )}

      {showShare && <ShareModal onClose={() => setShowShare(false)} />}
      {customizing && (
        <CustomizeModal
          title={t('cust_home_title')}
          hint={t('cust_hint')}
          sections={sections}
          labels={{
            kpi: t('cust_kpi'), day: t('cust_day'), chart: t('cust_chart'), movers: t('top_movers_today'), wig20: t('idx_title'), dd: t('dd_title'), outside: t('dash_outside'),
            goals: t('goals_title'), logos: t('logo_grid_title'), heatmap: t('heatmap_title'), unreal: t('unreal_pl_title'),
            alloc: t('sector_alloc'), winners: t('winners_losers'), quick: t('cust_quick'), stocks: t('dash_your_stocks'), nextdiv: t('cust_next_div'),
          }}
          onClose={() => setCustomizing(false)}
        />
      )}

      {selectedStock && (
        <StockDetailModal
          item={livePosition(selectedStock, allPositions)}
          totalPortfolioValue={kpi.positionsValue ?? 0}
          onClose={() => setSelectedStock(null)}
        />
      )}

      {showCashModal && (
        <Modal
          size="sm"
          title={t('free_cash')}
          description={Object.keys(cashEdit).length === 0 ? t('cash_empty_hint') : undefined}
          onClose={() => setShowCashModal(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setShowCashModal(false)}>{t('cancel')}</Button>
              <Button
                variant="primary"
                loading={savingCash}
                onClick={async () => {
                  setSavingCash(true);
                  try { await saveCash(cashEdit); setShowCashModal(false); }
                  finally { setSavingCash(false); }
                }}
              >
                {t('save_btn')}
              </Button>
            </>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            {['PLN', 'USD', 'EUR', 'GBP'].map(cur => (
              <Field key={cur} label={cur}>
                <Input
                  type="number"
                  inputMode="decimal"
                  value={cashEdit[cur] ?? ''}
                  placeholder="0"
                  onChange={e => setCashEdit(prev => ({ ...prev, [cur]: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0 }))}
                />
              </Field>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
