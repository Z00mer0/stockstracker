import { formatDate } from '../utils/format.js';
import { dividendTrack } from '../utils/dividendTrack.js';
import { useCallback, useMemo, useState, useEffect } from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { Coins, Percent, CalendarClock, Sigma, Plus, Info, Pencil, Trash2, CalendarX, Sprout, Target, SearchCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePrivacy, HIDDEN_AMOUNT } from '../context/PrivacyContext';
import { useLanguage, useT } from '../context/LanguageContext';
import Chip from '../components/shared/Chip';
import AddDividendModal from '../components/AddDividendModal';
import DividendForecastCard from '../components/DividendForecastCard.jsx';
import { forecastDividends, withRecordedDividends } from '../utils/dividendForecast.js';
import useDividendEvents from '../hooks/useDividendEvents';
import { useFundInfo } from '../hooks/useFundInfo.js';
import { rateOfTx } from '../utils/fxHistory.js';
import { usePortfolioMetrics } from '../hooks/usePortfolioMetrics';
import { lsSet } from '../utils/safeStorage.js';
import { normalizeType } from '../utils/transactions.js';
import { findMissingDividends, sharesHeldBefore } from '../utils/missingDividends.js';
import { splitAdjusted } from '../utils/splits.js';
import { dividendsByYear } from '../utils/dividendYears.js';
import { PageSkeleton } from '../components/RouteFallback';
import {
  Button, Callout, Card, EmptyState, Field, Fold, IconButton, Input, SegmentedControl, Spinner, Stat, Table, Tabs, TabPanel,
} from '../components/ui';
import { cx } from '../components/ui/cx.js';
import { axisProps, tooltipProps } from '../components/charts/theme.js';
import { isCryptoSymbol } from '../utils/crypto.js';
import {
  fetchDividendHistory,
  calcAnnualDivPerShare,
  calcYoC,
  dividendTaxRate,
  dividendAfterTax,
  heldTaxRate,
  US_TAX_KEY,
  DIV_MODE_KEY,
} from '../services/dividendService';
import { accountTypeOf } from '../utils/accounts.js';
import { localDate } from '../utils/localDate.js';
import StartActions from '../components/StartActions';
import { currencyLabel } from '../utils/portfolioView.js';

// Strona dywidend. Układ: przełącznik brutto/netto i „Dodaj" na górze (dotyczą
// całej strony), jeden rząd kafelków, cel dochodu, kula śnieżna (DRIP),
// nadchodzące wypłaty i jedna karta „Wypłaty" z zakładkami. Wcześniej było tu
// 9 sekcji jedna pod drugą, w tym trzy widoki tych samych wypłat i drugi rząd
// kafelków na dole.


function fmt(n, decimals = 2, locale = 'pl-PL') {
  if (n == null || isNaN(n)) return '—';
  return n.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

const DISMISSED_KEY = 'myfund_div_missing_dismissed';

// Skrót osi czasu: n najnowszych wypłat; suma przy miesiącu zostaje pełna.
function firstPayments(timeline, n) {
  const out = [];
  for (const m of timeline) {
    if (n <= 0) break;
    out.push({ ...m, items: m.items.slice(-n) });   // w miesiącu najnowsze są na końcu
    n -= m.items.length;
  }
  return out;
}

export default function Dividends() {
  const { transactions, loading, fxRates, portfolio, addTransaction, activePortfolio, portfolios, holdingsByPortfolio, displayCurrency, canWrite, viewOnly } = useApp();
  const typeOf = useCallback(row => accountTypeOf(row, portfolios, activePortfolio), [portfolios, activePortfolio]);
  const futureTaxRate = (sym, cur) => heldTaxRate(sym, cur, holdingsByPortfolio ?? [], typeOf);
  // Kwoty liczone są wewnętrznie w PLN — wyświetlamy w walucie portfela
  const dispFx = fxRates[displayCurrency] ?? 1;
  const dCurr = currencyLabel(displayCurrency);
  const { isPrivate } = usePrivacy();
  const { locale } = useLanguage();
  const t = useT();
  const blur = isPrivate ? 'privacy-blur' : undefined;
  const perMonth = (v, d = 0) => t('div_per_month').replace('{v}', fmt(v, d, locale)).replace('{curr}', dCurr);

  function fmtMonthYear(ym) {
    const [y, m] = ym.split('-');
    const months = t('months');
    return `${Array.isArray(months) ? months[parseInt(m) - 1] : ym} ${y}`;
  }

  const symbols = useMemo(() => [...new Set(portfolio.map(p => p.symbol))], [portfolio]);
  // Kraj ETF-u zmienia podatek od dywidendy, więc kwoty netto liczymy od nowa, gdy go poznamy.
  const etfs = useFundInfo([...symbols, ...transactions.map(tx => tx.symbol)]);
  // Odpowiedź na pytanie o W-8BEN (15% podatku w USA zamiast 30%); null —
  // jeszcze nie padła. Zmiana przelicza kwoty netto na stronie.
  const [w8ben, setW8ben] = useState(() => { try { return localStorage.getItem(US_TAX_KEY); } catch { return null; } });
  function answerW8ben(rate) { lsSet(US_TAX_KEY, rate); setW8ben(rate); }

  // Pozycje z ceną rynkową. Surowe pozycje z useApp nie mają pola price, więc
  // `pos.price ?? pos.avgPrice` zawsze brało cenę zakupu — stopa dywidendy
  // i yield w DRIP wychodziły od kosztu, choć opis mówi o wartości portfela.
  const { enrichPosition, histFx } = usePortfolioMetrics(portfolio, transactions, fxRates);
  const positions = useMemo(
    () => portfolio.map(pos => enrichPosition(pos)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [portfolio, fxRates, enrichPosition]
  );
  // Bez notowania — po koszcie, jak w nagłówku portfela (computePortfolioValue).
  const valueOf = p => p.valuePLN ?? p.costPLN ?? 0;

  const {
    manualDividends, allCalendarEvents,
    loading: divLoading, addDividend, editDividend, deleteDividend,
  } = useDividendEvents(symbols);

  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [isNet, setIsNet] = useState(() => localStorage.getItem(DIV_MODE_KEY) === 'net');
  const [yocMap, setYocMap] = useState({});
  const [yocLoading, setYocLoading] = useState(false);
  const [divHistory, setDivHistory] = useState({});
  const [dismissed, setDismissed] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]')); } catch { return new Set(); }
  });
  const [tab, setTab] = useState('timeline');

  const [fireGoal, setFireGoal] = useState(() => {
    const v = localStorage.getItem('myfund_fire_goal_monthly');
    return v ? parseFloat(v) : null;
  });
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalInput, setGoalInput] = useState('');

  const [dripYears, setDripYears] = useState(() => {
    const v = parseInt(localStorage.getItem('myfund_drip_years'), 10);
    return [10, 20, 30].includes(v) ? v : 10;
  });
  const [dripGrowth, setDripGrowth] = useState(() => {
    const v = parseFloat(localStorage.getItem('myfund_drip_growth'));
    return [0, 3, 5, 8].includes(v) ? v : 3;
  });

  function saveGoal() {
    const v = parseFloat(goalInput);
    if (!isNaN(v) && v > 0) {
      const pln = v * dispFx;
      setFireGoal(pln);
      lsSet('myfund_fire_goal_monthly', String(pln));
    }
    setEditingGoal(false);
  }

  useEffect(() => {
    if (!portfolio.length) return;
    let cancelled = false;
    setYocLoading(true);
    Promise.all(
      portfolio.map(async pos => {
        const hist = await fetchDividendHistory(pos.symbol);
        const annual = calcAnnualDivPerShare(hist);
        return { symbol: pos.symbol, annual, yoc: calcYoC(annual, pos.avgPrice), hist };
      })
    ).then(results => {
      if (cancelled) return;
      const map = {};
      results.forEach(r => { map[r.symbol] = r; });
      setYocMap(map);
      setDivHistory(Object.fromEntries(results.map(r => [r.symbol, r.hist])));
      setYocLoading(false);
    });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbols.join(',')]);

  const today = localDate();
  // Wzrost dywidendy i lata wypłat z rzędu — z 10 lat historii spółki.
  const trackMap = useMemo(
    () => Object.fromEntries(Object.entries(divHistory).map(([s, h]) => [s, dividendTrack(h)])),
    [divHistory],
  );

  const yearCutoff = useMemo(() => {
    const d = new Date(); d.setFullYear(d.getFullYear() - 1);
    return d.toISOString().slice(0, 10);
  }, []);

  const in30cutoff = useMemo(() => {
    const d = new Date(); d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  }, []);

  // normalizeType: transakcje „DIVIDEND" (import brokera) też są dywidendami —
  // wcześniej ta strona je pomijała, choć Portfel je liczył.
  const dividends = useMemo(() =>
    transactions.filter(tx => normalizeType(tx.type) === 'DIV').sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')),
    [transactions]
  );


  // Dywidendy z historii spółki bez zapisu w transakcjach (utils/missingDividends.js).
  const missing = useMemo(
    () => findMissingDividends(transactions, divHistory, { dismissed }),
    [transactions, divHistory, dismissed],
  );
  function dismissMissing(m) {
    const next = new Set(dismissed).add(`${m.symbol}|${m.exDate}`);
    setDismissed(next);
    lsSet(DISMISSED_KEY, JSON.stringify([...next]));
  }
  function addMissing(m) {
    setEditTarget({ symbol: m.symbol, exDate: m.exDate, amount: m.perShare, currency: portfolio.find(p => p.symbol === m.symbol)?.currency });
    setModalOpen(true);
  }

  // Po kursie z dnia wypłaty — jak w „Skąd wynik”; dawniej po dzisiejszym, więc
  // stare wypłaty zmieniały się razem z kursem dolara.
  const grossPLN = d => (d.price || 0) * (d.qty || 1) * rateOfTx(d, histFx, fxRates);
  const netPLN = d => dividendAfterTax(d, typeOf(d)) * rateOfTx(d, histFx, fxRates);
  const dispPLN = d => (isNet ? netPLN(d) : grossPLN(d));

  // Dochód z dywidend rok po roku (brutto/netto jak reszta strony).
  const divYears = useMemo(
    () => dividendsByYear(dividends, dispPLN),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dividends, fxRates, histFx, isNet, w8ben, etfs, typeOf],
  );

  const annualDivPLN = useMemo(() =>
    dividends.filter(d => d.date >= yearCutoff).reduce((s, d) => s + dispPLN(d), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dividends, fxRates, histFx, isNet, w8ben, etfs, typeOf, yearCutoff]
  );

  const totalPLN = useMemo(() =>
    dividends.reduce((s, d) => s + dispPLN(d), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dividends, fxRates, histFx, isNet, w8ben, etfs, typeOf]
  );

  const forecast = useMemo(() => forecastDividends({
    positions: portfolio,
    history: withRecordedDividends(divHistory, transactions, portfolio, {
      today,
      isDiv: tx => normalizeType(tx.type) === 'DIV',
      sharesAt: (sym, date) => sharesHeldBefore(splitAdjusted(transactions), sym, date),
    }),
    announced: allCalendarEvents,
    fx: fxRates,
    taxRate: futureTaxRate,
    today,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [portfolio, divHistory, transactions, allCalendarEvents, fxRates, typeOf, holdingsByPortfolio, today, w8ben, etfs]);

  const upcoming = useMemo(() => allCalendarEvents.filter(e => e.date >= today), [allCalendarEvents, today]);
  const upcoming30d = useMemo(() =>
    allCalendarEvents.filter(e => e.date >= today && e.date <= in30cutoff),
    [allCalendarEvents, today, in30cutoff]
  );

  // Jeden roczny dochód na całej stronie: prognoza z dzisiejszych pozycji. Wypłaty z ostatnich 12 miesięcy
  // mówią o dawnej liczbie akcji — po dużych zakupach DRIP zaczynał od 16 zł, a prognoza mówiła o 174 zł.
  const valuePLN = positions.reduce((s, p) => s + valueOf(p), 0);
  const portfolioYield = forecast.gross > 0 && valuePLN > 0 ? forecast.gross / valuePLN * 100 : null;
  const incomePLN = (isNet ? forecast.net : forecast.gross) || annualDivPLN;

  // ── Kula śnieżna (DRIP): dochód roczny rośnie o (1+wzrost)·(1+yield) przy
  //    reinwestycji, o (1+wzrost) bez niej; yield efektywny = roczny dochód / wartość portfela
  const drip = useMemo(() => {
    if (incomePLN <= 0 || valuePLN <= 0) return null;
    const y = incomePLN / valuePLN;
    const g = dripGrowth / 100;
    const startYear = new Date().getFullYear();
    const rows = [];
    let withDrip = incomePLN, without = incomePLN;
    for (let i = 0; i <= dripYears; i++) {
      rows.push({ year: startYear + i, drip: withDrip / 12 / dispFx, noDrip: without / 12 / dispFx });
      withDrip *= (1 + g) * (1 + y);
      without *= (1 + g);
    }
    const goalYear = fireGoal ? rows.find(r => r.drip >= fireGoal / dispFx)?.year ?? null : null;
    return { rows, yieldPct: y * 100, last: rows[rows.length - 1], goalYear };
  }, [valuePLN, incomePLN, dripGrowth, dripYears, dispFx, fireGoal]);

  const bySymbol = useMemo(() => {
    const map = {};
    dividends.forEach(d => {
      const key = d.symbol ?? t('pf_sector_other');
      if (!map[key]) map[key] = { symbol: key, name: d.name, totalPLN: 0, count: 0 };
      map[key].totalPLN += dispPLN(d);
      map[key].count++;
    });
    return Object.values(map).sort((a, b) => b.totalPLN - a.totalPLN);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dividends, fxRates, histFx, isNet, w8ben, etfs, typeOf]);

  const timeline = useMemo(() => {
    const byMonth = {};
    [...dividends].reverse().forEach(d => {
      const ym = (d.date ?? '').slice(0, 7);
      if (!byMonth[ym]) byMonth[ym] = { ym, items: [], totalPLN: 0 };
      const amount = dispPLN(d);
      byMonth[ym].items.push({ ...d, dispPLN: amount });
      byMonth[ym].totalPLN += amount;
    });
    return Object.values(byMonth).sort((a, b) => b.ym.localeCompare(a.ym));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dividends, fxRates, histFx, isNet, w8ben, etfs, typeOf]);

  function openAdd() { setEditTarget(null); setModalOpen(true); }
  function openEdit(div) { setEditTarget(div); setModalOpen(true); }
  async function handleSave({ tax, toCash, qty, ...formData }) {
    if (editTarget?.id) {
      editDividend(editTarget.id, formData);
    } else {
      // Dywidenda należy się od akcji trzymanych w dniu odcięcia, nie od
      // dzisiejszej pozycji — dokupione później nie podwajają wypłaty.
      const heldQty = qty;
      const newTx = {
        id: Date.now().toString(),
        type: 'DIV',
        symbol: formData.symbol,
        date: formData.exDate,
        price: formData.amount,
        qty: heldQty != null && heldQty > 0 ? heldQty : 1,
        currency: formData.currency,
        note: formData.note || '',
        ...(tax != null ? { tax } : {}),
      };
      await addTransaction(newTx, { positions: false, cash: toCash });
      addDividend(formData);
    }
    setEditTarget(null);
  }
  function handleCloseModal() { setModalOpen(false); setEditTarget(null); }

  if (loading && !transactions.length) return <PageSkeleton />;

  const modeLabel = isNet ? t('net') : t('gross');
  // Kto ma już zapisane wypłaty z GPW (np. z importu), tej podpowiedzi nie potrzebuje.
  const hasGpw = symbols.some(s => s.endsWith('.WA')) && !dividends.some(d => /\.WA$/i.test(d.symbol ?? ''));

  // ── Cel miesięcznego dochodu ──
  const monthlyPLN = incomePLN / 12;
  const goalPct = fireGoal ? (monthlyPLN / fireGoal) * 100 : 0;
  const goalCard = (
    <Card collapsible collapseKey="div_goal"
      title={<span className="inline-flex items-center gap-2"><Target size={15} aria-hidden className="text-dim" />{t('div_goal_title')}</span>}
      actions={fireGoal && !editingGoal && (
        <Button size="sm" variant="ghost" onClick={() => { setGoalInput(String(Math.round(fireGoal / dispFx))); setEditingGoal(true); }}>
          {t('change_goal')}
        </Button>
      )}
    >
      <div className="px-5 py-4">
        {editingGoal ? (
          <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); saveGoal(); }}>
            <Field label={t('div_goal_input').replace('{curr}', dCurr)} className="w-44">
              <Input
                type="number"
                min="1"
                inputMode="decimal"
                autoFocus
                suffix={dCurr}
                value={goalInput}
                placeholder={t('pf_eg').replace('{v}', '3000')}
                onChange={e => setGoalInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') setEditingGoal(false); }}
              />
            </Field>
            <Button type="submit" variant="primary">{t('save_btn')}</Button>
            <Button variant="ghost" onClick={() => setEditingGoal(false)}>{t('cancel')}</Button>
          </form>
        ) : !fireGoal ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-ui text-dim">{t('div_goal_hint')}</p>
            <Button variant="primary" icon={Target} onClick={() => { setGoalInput(''); setEditingGoal(true); }}>{t('div_goal_set')}</Button>
          </div>
        ) : (
          <>
            <div className="mb-2.5 flex flex-wrap items-baseline gap-2 text-ui text-dim">
              <span className={cx('text-[15px] font-bold text-warn', blur)}>{perMonth(monthlyPLN / dispFx, 2)}</span>
              <span className="text-faint">→</span>
              <span className={blur}>{t('div_goal_of').replace('{v}', fmt(fireGoal / dispFx, 0, locale)).replace('{curr}', dCurr)}</span>
            </div>
            <div
              className="mb-2.5 h-2.5 overflow-hidden rounded-full bg-panel-2"
              role="progressbar"
              aria-valuenow={Math.round(Math.min(goalPct, 100))}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t('div_goal_title')}
            >
              <div
                className={cx('h-full rounded-full transition-[width] duration-500', goalPct >= 100 ? 'bg-accent' : goalPct >= 50 ? 'bg-up' : 'bg-warn')}
                style={{ width: `${Math.min(goalPct, 100)}%` }}
              />
            </div>
            <p className="text-ui text-dim">
              <span className={cx('text-[17px] font-bold', goalPct >= 100 ? 'text-accent-text' : goalPct >= 50 ? 'text-up' : 'text-warn')}>{fmt(goalPct, 1, locale)}%</span>
              {' '}{t('of_monthly_goal')}
            </p>
            {goalPct >= 100 && <p className="mt-2 text-ui font-semibold text-up">{t('goal_achieved')}</p>}
          </>
        )}
      </div>
    </Card>
  );

  // ── Tabele ──
  const upcomingColumns = [
    { key: 'symbol', header: t('col_company'), mobile: 'title', render: ev => <span className="font-bold text-fg">{ev.symbol}</span> },
    { key: 'date', header: t('ex_date_label'), render: ev => <span className="text-fg">{formatDate(ev.date, locale)}</span> },
    { key: 'payDate', header: t('pay_date_label'), render: ev => <span className="text-dim">{formatDate(ev.payDate, locale)}</span> },
    {
      key: 'amount', header: t('div_per_share').replace('{mode}', modeLabel), align: 'right', mobile: 'aside',
      render: ev => {
        const amount = ev.amount != null ? (isNet ? ev.amount * (1 - futureTaxRate(ev.symbol, ev.currency)) : ev.amount) : null;
        return <span className={cx('font-semibold text-warn', blur)}>{amount != null ? `${fmt(amount, 2, locale)} ${currencyLabel(ev.currency ?? '')}` : '—'}</span>;
      },
    },
    { key: 'source', header: t('col_source'), render: ev => <span className="text-tiny text-faint">{ev.isManual ? t('manual_source') : t('auto_source')}</span> },
    {
      key: 'actions', header: '', align: 'right',
      render: ev => ev.isManual && (
        <span className="inline-flex gap-1">
          <IconButton icon={Pencil} size="sm" label={`${t('edit')}: ${ev.symbol}`} onClick={() => { const src = manualDividends.find(d => d.id === ev.id); if (src) openEdit(src); }} />
          <IconButton icon={Trash2} size="sm" label={`${t('delete_btn')}: ${ev.symbol}`} onClick={() => deleteDividend(ev.id)} />
        </span>
      ),
    },
  ];

  const companyColumns = [
    {
      key: 'symbol', header: t('col_company'), sortable: true, mobile: 'title',
      render: r => <span className="font-bold text-fg">{r.symbol}{r.name && r.name !== r.symbol && <span className="ml-2 text-tiny font-normal text-faint">{r.name}</span>}</span>,
    },
    { key: 'count', header: t('col_payments'), align: 'right', sortable: true, firstDir: 'desc', render: r => <span className="text-dim">{r.count}×</span> },
    {
      key: 'totalPLN', header: t('div_total_col').replace('{curr}', dCurr).replace('{mode}', modeLabel), align: 'right', sortable: true, firstDir: 'desc', mobile: 'aside',
      render: r => <span className={cx('font-semibold text-warn', blur)}>{fmt(r.totalPLN / dispFx, 2, locale)} {dCurr}</span>,
    },
    {
      key: 'yoc', header: 'YoC', align: 'right', sortable: true, firstDir: 'desc', value: r => yocMap[r.symbol]?.yoc,
      render: r => {
        const yoc = yocMap[r.symbol]?.yoc;
        return yoc != null ? <Chip value={yoc} /> : <span className="text-tiny text-faint">{yocLoading ? '…' : '—'}</span>;
      },
    },
    {
      key: 'growth', header: t('div_growth_col'), align: 'right', sortable: true, firstDir: 'desc', value: r => trackMap[r.symbol]?.growth?.pct,
      render: r => {
        const g = trackMap[r.symbol]?.growth;
        return g ? <span title={t('div_growth_title').replace('{n}', g.years)}><Chip value={g.pct} decimals={1} /></span> : <span className="text-tiny text-faint">—</span>;
      },
    },
    {
      key: 'streak', header: t('div_streak_col'), align: 'right', sortable: true, firstDir: 'desc', value: r => trackMap[r.symbol]?.streak,
      render: r => {
        const n = trackMap[r.symbol]?.streak;
        return <span className="text-dim">{n ? (n >= 9 ? '9+' : n) : '—'}</span>;
      },
    },
  ];

  const historyColumns = [
    { key: 'date', header: t('col_date'), sortable: true, firstDir: 'desc', render: d => <span className="text-dim">{formatDate(d.date, locale)}</span> },
    {
      key: 'symbol', header: t('col_company'), sortable: true, mobile: 'title',
      render: d => <span className="font-bold text-fg">{d.symbol}{d.name && d.name !== d.symbol && <span className="ml-2 text-tiny font-normal text-faint">{d.name}</span>}</span>,
    },
    {
      key: 'perShare', header: t('div_per_share').replace('{mode}', modeLabel), align: 'right',
      render: d => <span className={cx('font-semibold text-warn', blur)}>{fmt(isNet ? d.price * (1 - dividendTaxRate(d, typeOf(d))) : d.price, 2, locale)} {currencyLabel(d.currency)}</span>,
    },
    { key: 'qty', header: t('qty_short'), align: 'right', render: d => <span className="text-dim">{d.qty ?? '—'}</span> },
    {
      // Kwota w walucie wyświetlania — nagłówek mówił „PLN" także wtedy,
      // gdy wyświetlana waluta była inna.
      key: 'approx', header: `${t('col_value')} (${dCurr})`, align: 'right', sortable: true, firstDir: 'desc', mobile: 'aside', value: d => dispPLN(d),
      render: d => <span className={cx('font-semibold text-fg', blur)}>{fmt(dispPLN(d) / dispFx, 2, locale)} {dCurr}</span>,
    },
    { key: 'note', header: t('col_note'), render: d => <span className="text-tiny text-faint">{d.note || '—'}</span> },
  ];

  return (
    <div className="space-y-4">
      {/* Przełącznik i akcja dotyczą całej strony — stąd na górze. */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="text-small text-dim">{t('display_mode')}</span>
        <SegmentedControl
          options={[{ value: 'gross', label: t('gross') }, { value: 'net', label: t('net') }]}
          value={isNet ? 'net' : 'gross'}
          onChange={v => { setIsNet(v === 'net'); lsSet(DIV_MODE_KEY, v); }}
        />
        {!viewOnly && <Button variant="primary" icon={Plus} onClick={openAdd}>{t('div_add')}</Button>}
      </div>

      {hasGpw && <Callout tone="info" icon={Info}>{t('div_gpw_note')}</Callout>}

      {/* Spółki z USA, a nikt jeszcze nie odpowiedział o W-8BEN — pytamy
          wprost, zamiast po cichu zakładać 15%. Inne rynki mają własne
          stawki (withholdingRate), formularz W-8BEN ich nie dotyczy. */}
      {!w8ben && (symbols.some(s => !s.includes('.') && !isCryptoSymbol(s)) || dividends.some(d => d.currency === 'USD')) && (
        <Callout
          tone="warn"
          icon={Info}
          title={t('w8ben_q')}
          action={(
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => answerW8ben('15')}>{t('w8ben_yes')}</Button>
              <Button size="sm" onClick={() => answerW8ben('30')}>{t('w8ben_no')}</Button>
            </div>
          )}
        >
          {t('w8ben_desc')}
        </Callout>
      )}

      {missing.length > 0 && (
        <Callout tone="warn" icon={SearchCheck} title={t('div_missing_title').replace('{n}', missing.length)}>
          <p>{t('div_missing_desc')}</p>
          <Fold id="div_missing" total={missing.length} limit={3}>{folded => (
          <ul className="mt-2 divide-y divide-line">
            {(folded ? missing.slice(0, 3) : missing).map(m => {
              const ccy = portfolio.find(p => p.symbol === m.symbol)?.currency ?? '';
              return (
                <li key={`${m.portfolioId ?? ''}|${m.symbol}|${m.exDate}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="font-semibold text-fg">{m.symbol}</span>
                    <span className="text-faint"> · {t('div_missing_ex')} {new Date(`${m.exDate}T12:00:00`).toLocaleDateString(locale)}</span>
                    <span className={cx('block tabular-nums', isPrivate && 'privacy-blur')}>
                      {m.qty.toLocaleString(locale)} × {fmt(m.perShare, m.perShare < 1 ? 4 : 2, locale)} {ccy} = {fmt(m.gross, 2, locale)} {ccy} {t('gross').toLowerCase()}
                    </span>
                  </span>
                  <span className="flex gap-2">
                    {canWrite && <Button size="sm" variant="primary" icon={Plus} onClick={() => addMissing(m)}>{t('add')}</Button>}
                    <Button size="sm" variant="ghost" onClick={() => dismissMissing(m)}>{t('div_missing_dismiss')}</Button>
                  </span>
                </li>
              );
            })}
          </ul>
          )}</Fold>
        </Callout>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          blur={isPrivate}
          icon={Coins}
          label={`${t('div_12m_label')} · ${modeLabel}`}
          value={`${fmt(annualDivPLN / dispFx, 2, locale)} ${dCurr}`}
          hint={t('last_12m_sub')}
        />
        <Stat
          icon={Percent}
          label={t('div_yield_label')}
          value={portfolioYield != null ? `${fmt(portfolioYield, 2, locale)}%` : '—'}
          hint={yocLoading ? <span className="inline-flex items-center gap-1.5"><Spinner size="sm" />{t('loading')}</span> : t('yield_sub')}
        />
        <Stat
          icon={CalendarClock}
          label={t('upcoming_30d')}
          value={upcoming30d.length}
          hint={upcoming30d.length > 0 ? upcoming30d.map(e => e.symbol).join(', ') : t('no_upcoming_div')}
        />
        <Stat
          blur={isPrivate}
          icon={Sigma}
          label={`${t('total_dividends')} · ${modeLabel}`}
          value={`${fmt(totalPLN / dispFx, 2, locale)} ${dCurr}`}
          hint={t('div_total_hint').replace('{n}', dividends.length).replace('{m}', bySymbol.length)}
        />
      </div>

      <DividendForecastCard forecast={forecast} isNet={isNet} dispFx={dispFx} currency={dCurr} loading={yocLoading} />

      {divYears.length > 0 && (
        <Card collapsible collapseKey="div_years" title={`${t('div_by_year')} · ${modeLabel}`}>
          <Table
            columns={[
              { key: 'year', header: t('col_year'), mobile: 'title', render: r => <span className="font-semibold text-fg">{r.year}{r.partial && <span className="ml-1.5 text-tiny font-normal text-faint">{t('div_ytd')}</span>}</span> },
              { key: 'total', header: t('col_value'), align: 'right', mobile: 'aside', render: r => <span className={cx('font-semibold', blur)}>{fmt(r.total / dispFx, 2, locale)} {dCurr}</span> },
              { key: 'growth', header: t('div_yoy'), align: 'right', render: r => <Chip value={r.growthPct} decimals={1} /> },
            ]}
            rows={[...divYears].reverse()}
            rowKey={r => r.year}
          />
          <p className="px-4 pb-3 pt-2 text-tiny text-faint">{t('div_yoy_note')}</p>
        </Card>
      )}

      {goalCard}

      {/* ── Kula śnieżna dywidend (DRIP) ── */}
      {drip && (
        <Card title={t('drip_title')} collapsible collapseKey="div_drip">
          <div className="px-5 pb-4 pt-3">
            <div className="mb-3.5 flex flex-wrap items-center gap-x-5 gap-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-tiny text-dim">{t('drip_horizon_label')}</span>
                <SegmentedControl
                  options={[10, 20, 30].map(v => ({ value: v, label: `${v} ${t('drip_years_unit')}` }))}
                  value={dripYears}
                  onChange={v => { setDripYears(v); lsSet('myfund_drip_years', String(v)); }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-tiny text-dim">{t('drip_growth_label')}</span>
                <SegmentedControl
                  options={[0, 3, 5, 8].map(v => ({ value: v, label: `${v}%` }))}
                  value={dripGrowth}
                  onChange={v => { setDripGrowth(v); lsSet('myfund_drip_growth', String(v)); }}
                />
              </div>
            </div>

            <p className="mb-3 text-ui text-dim">
              {t('drip_now')}: <span className={cx('font-bold text-warn', blur)}>{perMonth(incomePLN / 12 / dispFx)}</span>
              {' '}→ {drip.last.year}: <span className={cx('font-bold text-warn', blur)}>{perMonth(drip.last.drip)}</span>
              {' '}{t('drip_with')} (<span className={blur}>{fmt(drip.last.noDrip, 0, locale)} {dCurr}</span> {t('drip_without')})
            </p>

            <div className={cx('h-[220px] w-full', blur)}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={drip.rows} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
                  <XAxis dataKey="year" {...axisProps} minTickGap={24} />
                  <YAxis {...axisProps} width={60}
                    tickFormatter={v => Number(v).toLocaleString(locale, { maximumFractionDigits: 0 })} />
                  <Tooltip
                    {...tooltipProps}
                    formatter={(v, name) => [perMonth(v), name === 'drip' ? t('drip_with') : t('drip_without')]}
                  />
                  <Legend formatter={name => <span className="text-small text-dim">{name === 'drip' ? t('drip_with') : t('drip_without')}</span>} />
                  <Line type="monotone" dataKey="drip" stroke="var(--warn)" strokeWidth={2} dot={false} activeDot={{ r: 5 }} />
                  <Line type="monotone" dataKey="noDrip" stroke="var(--info)" strokeWidth={2} strokeDasharray="5 4" dot={false} activeDot={{ r: 5 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {fireGoal && (
              <p className={cx('mt-2.5 text-ui', drip.goalYear ? 'font-semibold text-up' : 'text-dim')}>
                {(drip.goalYear ? t('drip_goal_hit') : t('drip_goal_miss'))
                  .replace('{goal}', isPrivate ? HIDDEN_AMOUNT : fmt(fireGoal / dispFx, 0, locale))
                  .replace('{curr}', dCurr)
                  .replace('{year}', String(drip.goalYear ?? ''))}
              </p>
            )}
            <p className="mt-2.5 text-tiny leading-relaxed text-faint">
              {t('drip_assumptions')
                .replace('{yield}', fmt(drip.yieldPct, 1, locale))
                .replace('{growth}', fmt(dripGrowth, 0, locale))
                .replace('{mode}', modeLabel)}
            </p>
          </div>
        </Card>
      )}

      {/* ── Nadchodzące dywidendy ── */}
      <Card collapsible collapseKey="div_upcoming" title={t('upcoming_dividends')} actions={divLoading && <Spinner size="sm" label={t('loading')} />}>
        {divLoading && !upcoming.length ? (
          <div className="flex justify-center py-8"><Spinner label={t('loading')} /></div>
        ) : (
          <Table
            columns={upcomingColumns}
            rows={upcoming}
            foldId="div_upcoming"
            rowKey={ev => ev.id ?? `${ev.symbol}|${ev.date}`}
            empty={
              <EmptyState
                icon={CalendarX}
                title={t('no_upcoming_div')}
                description={symbols.some(s => !s.includes('.')) ? t('us_no_data_note') : undefined}
                className="py-8"
              />
            }
          />
        )}
      </Card>

      {/* ── Wypłaty: oś czasu / według spółek / wszystkie ── */}
      <Card collapsible collapseKey="div_payments" title={t('div_payments_title')} fullTitle={t('div_payments_title')}>
        {dividends.length === 0 ? (
          <EmptyState
            icon={Sprout}
            title={t('div_empty_title')}
            description={t('no_div_hint')}
            action={portfolio.length ? !viewOnly && <Button variant="primary" icon={Plus} onClick={openAdd}>{t('div_add')}</Button> : <StartActions />}
          />
        ) : (
          <>
            <div className="px-4 pt-2">
              <Tabs
                id="div"
                value={tab}
                onChange={setTab}
                tabs={[
                  { value: 'timeline', label: t('div_tab_timeline') },
                  { value: 'companies', label: t('div_tab_companies'), count: bySymbol.length },
                  { value: 'history', label: t('div_tab_history'), count: dividends.length },
                ]}
              />
            </div>
            <TabPanel tabsId="div" value={tab}>
              {tab === 'timeline' && (
                <Fold id="div_timeline" total={dividends.length}>{folded => (
                <div>
                  {(folded ? firstPayments(timeline, 10) : timeline).map(({ ym, items, totalPLN: monthTotal }) => (
                    <section key={ym} className="border-b border-line last:border-b-0">
                      <div className="flex items-center justify-between bg-bg-2 px-5 py-2">
                        <span className="text-tiny font-semibold uppercase tracking-wide text-dim">{fmtMonthYear(ym)}</span>
                        <span className={cx('text-tiny font-semibold text-warn', blur)}>{fmt(monthTotal / dispFx, 2, locale)} {dCurr} {modeLabel}</span>
                      </div>
                      {items.map(d => (
                        <div key={d.id ?? d.date + d.symbol} className="flex items-center justify-between gap-4 px-5 py-2">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="shrink-0 text-ui font-bold text-fg">{d.symbol}</span>
                            {d.name && d.name !== d.symbol && <span className="truncate text-tiny text-faint">{d.name}</span>}
                            <span className="shrink-0 text-tiny text-faint">{formatDate(d.date, locale)}</span>
                          </div>
                          <span className={cx('shrink-0 text-ui font-semibold text-warn', blur)}>{fmt(d.dispPLN / dispFx, 2, locale)} {dCurr}</span>
                        </div>
                      ))}
                    </section>
                  ))}
                </div>
                )}</Fold>
              )}
              {tab === 'companies' && (
                <Table columns={companyColumns} rows={bySymbol} rowKey={r => r.symbol} defaultSort={{ key: 'totalPLN', dir: 'desc' }} foldId="div_companies" />
              )}
              {tab === 'history' && (
                <Table columns={historyColumns} rows={dividends} rowKey={d => d.id ?? d.date + d.symbol} defaultSort={{ key: 'date', dir: 'desc' }} pageSize={50} foldPages />
              )}
            </TabPanel>
          </>
        )}
      </Card>

      <AddDividendModal isOpen={modalOpen} onClose={handleCloseModal} onSave={handleSave} initialData={editTarget} />
    </div>
  );
}
