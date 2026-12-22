import { Fragment, useMemo, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, TrendingUp, Coins, Wallet, TriangleAlert, WifiOff, Briefcase, Scale,
  ArrowUp, ArrowDown, MoonStar, RefreshCw, LineChart, CalendarClock, BarChart3, ListChecks, Share2, SlidersHorizontal,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import StockDetailModal from '../components/StockDetailModal';
import { usePrivacy } from '../context/PrivacyContext';
import { useLanguage, useT } from '../context/LanguageContext';
import Sparkline from '../components/shared/Sparkline';
import TickerLogo from '../components/shared/TickerLogo';
import { usePortfolioMetrics } from '../hooks/usePortfolioMetrics';
import useDividendEvents from '../hooks/useDividendEvents';
import { useOutside } from '../hooks/useBonds';
import { addOutside } from '../utils/outsideAssets.js';
import { pendingInterest } from '../utils/bondCash.js';
import { valueBond } from '../services/bondService.js';
import BondTodos from './dashboard/BondTodos.jsx';
import OutsideCard from './dashboard/OutsideCard.jsx';
import IndexCard from './dashboard/IndexCard.jsx';
import DrawdownCard from './portfolio/DrawdownCard.jsx';
import useMissingDividends from '../hooks/useMissingDividends';
import GoalsCard from '../components/GoalsCard';
import ShareModal from '../components/ShareModal';
import CustomizeModal, { useSections } from '../components/CustomizeModal.jsx';
import { useSplitDetector } from '../hooks/useSplitDetector';
import { formatNumber, formatPercent } from '../utils/format.js';
import InsightStrip from '../components/shared/InsightStrip';
import StackedAllocation from '../components/shared/StackedAllocation';
import WinnersLosers from '../components/shared/WinnersLosers';
import PortfolioHeatmap from '../components/shared/PortfolioHeatmap';
import LogoGrid from '../components/shared/LogoGrid';
import WrappedBanner from '../components/WrappedBanner';
import HistoryChart from '../components/HistoryChart';
import UnrealizedPnlBar from '../components/shared/UnrealizedPnlBar';
import { computePortfolioValue, dailyChangePLN } from '../utils/portfolioValue.js';
import { todayCapital, withCapital } from '../utils/capital.js';
import { normalizeType, divNet } from '../utils/transactions.js';
import { computeRealizedTrades } from '../utils/realizedPL.js';
import { cashflowPLN } from '../utils/fxHistory.js';
import { baseSymbol, incompleteHistory } from '../utils/ledger.js';
import { isTradingDay } from '../utils/marketCalendar.js';
import { driftAlerts, loadTargets, loadDriftThreshold } from '../utils/rebalance.js';
import { lsSet } from '../utils/safeStorage.js';
import { PageSkeleton } from '../components/RouteFallback';
import {
  Badge, Button, Callout, Card, EmptyState, Field, Input, Modal, PageHeader, SegmentedControl, Stat,
} from '../components/ui';
import { cx } from '../components/ui/cx.js';
import { isAggregateView } from '../utils/portfolioView.js';
import { localDate } from '../utils/localDate.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import MobileDashboard from './dashboard/MobileDashboard.jsx';

function xirr(cashflows) {
  if (cashflows.length < 2) return null;
  const t0 = new Date(cashflows[0].date).getTime();
  const days = cashflows.map(cf => (new Date(cf.date).getTime() - t0) / 86400000);
  let rate = 0.1;
  for (let iter = 0; iter < 100; iter++) {
    let f = 0, df = 0;
    for (let i = 0; i < cashflows.length; i++) {
      const t = days[i] / 365;
      const denom = Math.pow(1 + rate, t);
      f  += cashflows[i].amount / denom;
      df -= t * cashflows[i].amount / (denom * (1 + rate));
    }
    if (Math.abs(f) < 1e-7) return rate;
    const next = rate - f / df;
    if (!isFinite(next)) return null;
    rate = next;
  }
  return Math.abs(rate) < 50 ? rate : null;
}

function toPlnRate(currency, fx) {
  return fx[currency] ?? 1;
}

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
        <div className="text-ui font-bold text-fg">{pos.symbol.replace('.WA', '')}</div>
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
  const { portfolio, transactions, snapshots, loading, stale, error, fxRates, fxStale, cash, saveCash, invested, saveSnapshot, saveBatchSnapshots, activePortfolioId, portfolios, displayName, displayCurrency, refresh, applySplit, canWrite, shared, viewOnly } = useApp();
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
  const { alerts: splitAlerts } = useSplitDetector(portfolio, transactions);
  const missingDivs = useMissingDividends(portfolio, transactions);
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
  const allPositions = useMemo(
    () => portfolio.map(pos => enrichPosition(pos)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [portfolio, fxRates, enrichPosition]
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
      .reduce((sum, d) => sum + divNet({ ...d, qty: d.qty || 1, price: d.price || 0 }) * toPlnRate(d.currency, fxRates), 0);

    const yearAgo = new Date();
    yearAgo.setFullYear(yearAgo.getFullYear() - 1);
    const yearCutStr = yearAgo.toISOString().slice(0, 10);
    const annualDivPLN = transactions
      .filter(t => normalizeType(t.type) === 'DIV' && t.date >= yearCutStr)
      .reduce((sum, d) => sum + divNet({ ...d, qty: d.qty || 1, price: d.price || 0 }) * toPlnRate(d.currency, fxRates), 0);

    const jan1 = `${new Date().getFullYear()}-01-01`;
    const ytdRealizedPLN = transactions
      .filter(t => t.type === 'SELL' && t.date >= jan1)
      .reduce((sum, tx) => {
        const rate = toPlnRate(tx.currency, fxRates);
        const pl   = tx.overridePL != null
          ? tx.overridePL
          : (tx.price - (tx.costBasis ?? tx.avgPrice ?? tx.price)) * tx.qty;
        return sum + pl * rate;
      }, 0);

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
      realizedPLN, dividendsPLN, annualDivPLN,
      ytdRealizedPLN,
      sparkValues, pricesLoaded, staleTotal, partialPrices,
    };
  }, [allPositions, snapshots, transactions, fxRates, cash, outside.value, histFx]);

  // ── Portfolio IRR — od pełnego roku historii ─────────────────────────────
  const { portfolioIrr } = useMemo(() => {
    const incomplete = incompleteHistory(transactions, portfolio);
    const known = sym => !incomplete.has(baseSymbol(sym));

    // normalizeType: dywidendy z importu brokera mają typ „DIVIDEND".
    const cashflows = transactions
      .map(t => ({ ...t, type: normalizeType(t.type) }))
      .filter(t => (t.type === 'BUY' || t.type === 'SELL' || t.type === 'DIV') && t.symbol && known(t.symbol))
      .map(t => ({
        // Prowizje i podatek od dywidendy — przepływ to to, co faktycznie
        // wyszło z rachunku i na niego wpłynęło; w PLN po kursie z jego dnia.
        amount: cashflowPLN(t, histFx, fxRates),
        date: t.date,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    if (!cashflows.length) return { portfolioIrr: null };

    // Stopa roczna z krótszego okresu to fikcja (demo: +646%/r po kilku
    // miesiącach) — do roku wynik okresu pokazuje karta „Obecny zysk”.
    const daySpan = Math.round((Date.now() - new Date(cashflows[0].date).getTime()) / 86400000);
    if (daySpan < 365) return { portfolioIrr: null };

    // Wszystkie ceny wczytane, a znana historia obejmuje większość portfela.
    const sum = list => list.reduce((s, p) => s + (p.valuePLN ?? 0), 0);
    const documented = allPositions.filter(p => known(p.symbol));
    const terminalValue = sum(documented);
    if (documented.some(p => p.valuePLN == null) || terminalValue <= sum(allPositions) / 2) return { portfolioIrr: null };

    cashflows.push({ amount: terminalValue, date: localDate() });
    return { portfolioIrr: xirr(cashflows) };
  }, [transactions, fxRates, allPositions, histFx, portfolio]);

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
      saveSnapshot(totalValue, investedValue, fxSnapshot, { capital, native }).catch(() => {});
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
    let sorted = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
    // Always inject today's live value so current period has an endpoint
    // (akcje i gotówka, jak w zapisach — reszta majątku dochodzi niżej)
    const listed = kpi.staleTotal ? kpi.totalValue : kpi.totalValue - outside.value;
    // Przy kilku portfelach zapis z dziś bywa niepełny (tylko otwarty portfel) —
    // zastępuje go wartość na żywo.
    if (isAggregateView(activePortfolioId) && !kpi.staleTotal && kpi.totalValue > 0) sorted = sorted.filter(s => s.date !== today);
    if (kpi.totalValue > 0 && (sorted.length === 0 || sorted[sorted.length - 1].date !== today)) {
      // fx dnia dołączony — chart używa per-pkt fx, więc live endpoint
      // musi być rysowany po dzisiejszym kursie (spójnie z resztą punktów).
      const { capital } = todayCapital({ snapshots, holdings: portfolio, cash, transactions, fxRates, today });
      sorted = [...sorted, { date: today, total: listed, invested: invested ?? null, capital, fx: { ...fxRates } }];
    }
    // Linia przerywana to kapitał własny (wpłaty), nie koszt pozycji: wartość
    // obejmuje gotówkę, więc przy koszcie różnica między liniami była
    // „zyskiem + gotówką". Dni bez zapisanego kapitału — szacunek.
    sorted = withCapital(sorted, { transactions, fxRates, cashPLN: kpi.cashValue });
    // Nowy portfel z akcjami: bez zmyślania dni sprzed pierwszego zapisu.
    if (outside.rows.length && (sorted.length >= 2 || !portfolio.length)) sorted = addOutside(sorted, outside.input, { listed, today });
    sorted = sorted.map(s => ({ ...s, invested: s.capital }));
    if (tf === 'MAX') return sorted;
    const days = { '1T': 7, '1M': 30, '3M': 90, '6M': 180, '1R': 365 }[tf] || 30;
    const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const inRange = sorted.filter(s => s.date >= cutoff);
    // If fewer than 2 points in range, prepend the last known snapshot before cutoff as anchor
    if (inRange.length < 2) {
      const before = sorted.filter(s => s.date < cutoff);
      if (before.length > 0) return [before[before.length - 1], ...inRange];
    }
    return inRange;
  }, [snapshots, tf, kpi.totalValue, kpi.staleTotal, kpi.cashValue, outside, invested, fxRates, portfolio, cash, transactions, activePortfolioId]);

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
  const irrChipVal = portfolioIrr != null
    // Z etykietą: bez niej roczna stopa zwrotu całego portfela stała pod
    // „Wolne środki" i czytała się jak oprocentowanie gotówki.
    ? `IRR ${formatPercent(portfolioIrr * 100, { locale, decimals: 1 })}/r`
    : null;

  // Nieaktualny kurs walut idzie przed resztą: fałszuje przeliczenie
  // każdej pozycji w obcej walucie, więc jest gorszy niż brak ceny.
  const valueHint = fxStale ? (fxStale === 'fallback' ? t('fx_fallback') : t('fx_stale'))
    : kpi.staleTotal ? t('last_session')
    : kpi.partialPrices ? t('prices_partial')
    : kpi.pricesLoaded ? t('today') : t('loading_prices');
  const valueHintWarn = Boolean(fxStale || kpi.staleTotal || kpi.partialPrices);

  const currentGainPLN = (kpi.unrealPLN ?? 0) + (kpi.realizedPLN ?? 0);
  const currentGainPct = kpi.costBasis > 0 ? (currentGainPLN / kpi.costBasis) * 100 : null;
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
              <li key={a.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>{t('todo_split').replace('{sym}', a.symbol).replace('{ratio}', a.label).replace('{date}', new Date(`${a.date}T12:00:00`).toLocaleDateString(locale))}</span>
                <Button size="sm" variant="primary" loading={applyingSplit === a.key} disabled={!canWrite} onClick={() => applySplitNow(a)}>{t('split_apply')}</Button>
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
    </>
  );
  const goals = <GoalsCard value={kpi.totalValue} monthlyDividends={kpi.annualDivPLN / 12} dispFx={dispFx} currLabel={currLabel} />;
  const outsideCard = <OutsideCard rows={outside.rows} dispFx={dispFx} currLabel={currLabel} blur={blur} />;
  // Bez zapisów wartości nie ma czego rysować — nowy portfel nie dostaje dwóch pustych kart.
  const wig20Card = snapshots.length >= 2 && <IndexCard />;
  const drawdownCard = snapshots.length >= 2 && <div className="h-[380px] lg:h-full lg:min-h-[380px]"><DrawdownCard headClass="card-head" /></div>;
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
          spark={kpi.sparkValues.length >= 2 ? <Sparkline data={kpi.sparkValues.slice(-24)} width={72} height={26} /> : null}
          onClick={() => navigate('/portfolio')}
        />
        <Stat
          blur={blur}
          icon={TrendingUp}
          label={t('current_gain')}
          tone={gainUp ? 'up' : 'down'}
          value={`${sign(currentGainPLN)}${fmtDisp(currentGainPLN)} ${currLabel}`}
          delta={currentGainPct != null ? `${sign(currentGainPct)}${fmtVal(currentGainPct, 2)}%` : null}
          deltaTone={gainUp ? 'up' : 'down'}
          extra={irrChipVal && <Badge tone={portfolioIrr >= 0 ? 'up' : 'down'} className={blur ? 'privacy-blur' : undefined}>{irrChipVal}</Badge>}
          hint={
            <span className={cx('grid w-full grid-cols-[auto_1fr] gap-x-3', blur && 'privacy-blur')}>
              <span>{t('realized_short')}</span>
              <span className={cx('text-right', kpi.realizedPLN >= 0 ? 'text-up' : 'text-down')}>{sign(kpi.realizedPLN)}{fmtDisp(kpi.realizedPLN)}</span>
              <span>{t('paper_short')}</span>
              <span className={cx('text-right', kpi.unrealPLN >= 0 ? 'text-up' : 'text-down')}>{sign(kpi.unrealPLN)}{fmtDisp(kpi.unrealPLN)}</span>
            </span>
          }
          onClick={() => navigate('/closed')}
        />
        <Stat
          blur={blur}
          icon={Coins}
          label={t('div_12m_label')}
          value={`${fmtDisp(kpi.annualDivPLN)} ${currLabel}`}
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
      <Card>
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-1 pt-4">
            <div className="min-w-0">
              <div className="text-label font-semibold uppercase text-faint">{t('portfolio_value_tf')} · {tf}</div>
              <div className={cx('mt-1 whitespace-nowrap text-[22px] font-semibold tracking-tight text-fg', blur && 'privacy-blur')}>
                {kpi.totalValue == null ? '—' : `${fmtDisp(kpi.totalValue)} ${currLabel}`}
                {kpi.staleTotal && <span className="ml-2 text-tiny font-medium text-faint">~ {t('last_session')}</span>}
              </div>
            </div>
            <SegmentedControl options={TF_OPTIONS} value={tf} onChange={setTf} />
          </div>
          <div className="px-3 pb-4 pt-1">
            {snapshotsFiltered.length >= 2
              ? <HistoryChart data={snapshotsFiltered} displayCurrency={displayCurrency} fxRate={fxRates[displayCurrency] ?? 1} />
              : <EmptyState icon={LineChart} title={t('not_enough_history')} className="py-8" />}
          </div>
        </Card>
    ),
    movers: (
      <Card
          title={t('top_movers_today')}
          actions={
            <span className="flex items-center gap-1.5 text-tiny text-dim">
              <span className={isWeekend ? 'dot-status closed' : 'dot-status'} />
              {isWeekend ? t('market_closed_status') : t('market_live')}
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
              <StackedAllocation positions={allPositions} totalValue={kpi.positionsValue} currency={displayCurrency} fxRate={dispFx} />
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

  return (
    <div>
      {isMobile ? (
        <MobileDashboard
          kpi={kpi} dailyChange={dailyChange} valueHint={valueHint} valueHintWarn={valueHintWarn}
          gainPLN={currentGainPLN} gainPct={currentGainPct} irrLabel={irrChipVal} nextDividend={nextDividend}
          positions={allPositions} history={snapshotsFiltered} tf={tf} setTf={setTf} tfOptions={TF_OPTIONS}
          blur={blur} dispFx={dispFx} currLabel={currLabel} displayCurrency={displayCurrency}
          onOpenStock={setSelectedStock} onEditCash={editCash} onShare={shared ? undefined : () => setShowShare(true)} canAdd={!viewOnly}
          alerts={alerts} goals={goals} outside={outsideCard} wig20={wig20Card} dd={drawdownCard}
          sections={sections.visible} onCustomize={() => setCustomizing(true)}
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

      <WrappedBanner />

      {alerts}

      <HomeBlocks ids={sections.visible} blocks={blocks} />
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

      {!portfolio.length && !outside.rows.length && !loading && (
        <EmptyState
          icon={Briefcase}
          title={t('no_portfolio_data')}
          description={t('add_positions_hint')}
          action={<Button variant="primary" onClick={() => navigate('/portfolio')}>{t('go_to_portfolio')}</Button>}
          className="py-16"
        />
      )}

      {selectedStock && (
        <StockDetailModal
          item={selectedStock}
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
