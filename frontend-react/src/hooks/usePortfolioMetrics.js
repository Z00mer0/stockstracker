// frontend-react/src/hooks/usePortfolioMetrics.js
import { formatNumber } from '../utils/format.js';
import { useSymbolProfiles } from './useSymbolProfiles.js';
import { useState, useEffect, useMemo, useRef } from 'react';
import { usePull, useVisibleInterval } from './useRefresh.js';
import { authHeader } from '../utils/auth.js';
import { lsSet } from '../utils/safeStorage.js';
import { anySessionOpen, isTodaysSession, isQuoteStale } from '../utils/marketCalendar.js';
import { fromQuote, currencyMismatch } from '../utils/quoteCurrency.js';
import { useHistoricalFx } from './useHistoricalFx.js';
import { replayFx, cashflowPLN } from '../utils/fxHistory.js';
import { splitAdjusted } from '../utils/splits.js';
import { isCfd, normalizeType } from '../utils/transactions.js';
import { positionStats } from '../utils/positionStats.js';
import { cryptoQuoteCurrency, isCryptoSymbol } from '../utils/crypto.js';
import { comparePrice } from '../utils/priceCheck.js';
import { localDate } from '../utils/localDate.js';
import { fxDecompose } from './useFxBreakdown.js';

const CACHE_KEY = 'portfolio_metrics_cache';
const CACHE_TTL = 5 * 60 * 1000; // 5 min
const MINUTE = 60 * 1000;

// The cache read below is wrapped in try/catch; the writes were not. Safari in
// private mode throws on every setItem, and the quota fills up as the portfolio
// grows. That throw landed inside the fetch chain and took the whole dashboard
// down with it — the cache is an optimisation, never a reason to lose data.
// lsSet połyka wyjątek i zwraca false; tutaj brak cache'u nic nie zmienia,
// bo dane i tak są już w stanie komponentu.
export function writeCache(key, data) {
  lsSet(key, JSON.stringify({ ts: Date.now(), data }));
}

// ── XIRR ────────────────────────────────────────────────────────────────────
// cashFlows: [{ date: 'YYYY-MM-DD', amount: number }]
// Returns annualised rate as percentage (e.g. 12.0 = 12%), or null if can't converge
export function calcXIRR(cashFlows) {
  if (!cashFlows || cashFlows.length < 2) return null;
  const sorted = [...cashFlows].sort((a, b) => a.date.localeCompare(b.date));
  const t0 = new Date(sorted[0].date).getTime();

  function npv(r) {
    return sorted.reduce((sum, cf) => {
      const t = (new Date(cf.date).getTime() - t0) / (365.25 * 86400 * 1000);
      return sum + cf.amount / Math.pow(1 + r, t);
    }, 0);
  }

  let r = 0.1;
  for (let i = 0; i < 300; i++) {
    const f = npv(r);
    const df = (npv(r + 0.0001) - f) / 0.0001;
    if (Math.abs(df) < 1e-10) break;
    const next = r - f / df;
    if (Math.abs(next - r) < 1e-8) { r = next; break; }
    r = Math.max(-0.99, next);
  }
  if (!isFinite(r) || r <= -0.99) return null;
  // Samo zakończenie pętli nic nie znaczy: przy płaskim NPV (np. pozycja
  // wyzerowana, bo ceny się nie załadowały) pochodna jest zerowa, pętla
  // przerywa się w pierwszym kroku i na zewnątrz wyciekało `r` = 0.1, czyli
  // "+10%" na inwestycji wartej zero. Wynik uznajemy tylko wtedy, gdy NPV
  // faktycznie wyszło na zero — w skali samych przepływów, bo bezwzględny
  // próg znaczyłby co innego dla portfela za 1 tys. i za 1 mln.
  const scale = sorted.reduce((s, cf) => s + Math.abs(cf.amount), 0);
  if (scale > 0 && Math.abs(npv(r)) > 1e-4 * scale) return null;
  return r * 100;
}

// ── Period formatter ─────────────────────────────────────────────────────────
export function fmtPeriod(days, locale = 'pl-PL') {
  if (days == null) return '—';
  const [d, m, y] = locale.startsWith('en') ? ['d', 'mo', 'yr'] : [' dni', ' mies.', ' roku'];
  if (days < 30) return days === 1 && d === ' dni' ? '1 dzień' : `${days}${d}`;
  if (days < 365) return `${Math.round(days / 30.4)}${m}`;
  return `${formatNumber(days / 365, 1, locale)}${y}`;
}

// ── Yahoo Finance — Vercel serverless function (different IP, no auth needed) ─
// Cała paczka symboli jednym zapytaniem; funkcja po stronie Vercela odpytuje
// Yahoo równolegle. Zwraca mapę symbol → dane, null przy błędzie przejściowym,
// { notFound: true } gdy symbol nigdzie nie istnieje.
const YQ_CHUNK = 60;   // limit przyjmowany przez api/quotes.js

async function fetchYahooBatch(symbols) {
  const out = {};
  const chunks = [];
  for (let i = 0; i < symbols.length; i += YQ_CHUNK) chunks.push(symbols.slice(i, i + YQ_CHUNK));

  await Promise.allSettled(chunks.map(async (chunk) => {
    try {
      const url = `/api/quotes?format=map&symbols=${chunk.map(encodeURIComponent).join(',')}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { quotes } = await res.json();
      for (const sym of chunk) {
        const e = quotes?.[sym];
        if (!e)          { out[sym] = null; continue; }
        if (e.notFound)  { out[sym] = { notFound: true }; continue; }
        if (e.stooq)     { out[sym] = { price: e.price, dailyChg: null, pe: null, peFwd: null, pb: null, source: e.source ?? null }; continue; }
        const q = e.quote;
        const fq = fromQuote(q?.regularMarketPrice ?? null, q?.currency);
        out[sym] = q?.regularMarketPrice
          ? { price: fq.price, dailyChg: q.regularMarketChangePercent ?? null,
              pe: null, peFwd: null, pb: null, sector: null, earningsTs: null,
              marketTime: q.regularMarketTime ?? null, tz: q.exchangeTimezoneName ?? null,
              quoteCcy: fq.currency, source: 'yahoo', priceCheck: q.priceCheck ?? null }
          : null;
      }
    } catch {
      // Cała paczka padła (Vercel niedostępny) — wycena po ostatnim zapisie.
      for (const sym of chunk) out[sym] = null;
    }
  }));
  return out;
}

// ── Finnhub — jedno zapytanie na paczkę zamiast dwóch na spółkę ──────────────
const FH_CHUNK = 60;   // _FH_BATCH_MAX po stronie serwera

async function fetchFinnhubBatch(symbols) {
  const out = {};
  const chunks = [];
  for (let i = 0; i < symbols.length; i += FH_CHUNK) chunks.push(symbols.slice(i, i + FH_CHUNK));

  await Promise.allSettled(chunks.map(async (chunk) => {
    const url = `/api/finnhub-batch?symbols=${chunk.map(encodeURIComponent).join(',')}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(25000), headers: authHeader() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    Object.assign(out, await res.json());
  }));
  return out;   // brak wpisu = Yahoo poniżej i tak dołoży cenę
}

// ── CoinGecko crypto prices ───────────────────────────────────────────────────
// Kurs w dolarach; bez odpowiedzi CoinGecko — para z Yahoo (BTC-USD).
async function fetchCryptoPrice(symbol) {
  const cg = await fetchCoinGecko(symbol);
  if (cg || !isCryptoSymbol(symbol)) return cg; // własny token: pod tym symbolem Yahoo może mieć spółkę
  const q = (await fetchYahooBatch([symbol]))[symbol];
  return q?.price ? { ...q, sector: 'Cryptocurrency' } : null;
}

async function fetchCoinGecko(symbol) {
  try {
    const res = await fetch(`/api/crypto-price?symbols=${encodeURIComponent(symbol)}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const entry = data[symbol.toUpperCase()];
    if (!(entry?.usd > 0)) return null;
    return {
      price:    entry.usd,
      quoteCcy: 'USD',
      dailyChg: entry.change24h ?? null,
      pe: null, peFwd: null, pb: null, sector: 'Cryptocurrency',
    };
  } catch { return null; }
}

// ── Hardcoded sectors for GPW (.WA) — Yahoo Finance v7 returns 401 for PL tickers ──
const WA_SECTOR_MAP = {
  'XTB.WA':  'Financial Services',
  'PKN.WA':  'Energy',
  'ALE.WA':  'Technology',
  'CDR.WA':  'Technology',
  'PKO.WA':  'Financial Services',
  'PEO.WA':  'Financial Services',
  'PZU.WA':  'Financial Services',
  'LPP.WA':  'Consumer Cyclical',
  'DNP.WA':  'Consumer Defensive',
  'KGH.WA':  'Basic Materials',
  'JSW.WA':  'Basic Materials',
  'CPS.WA':  'Technology',
  'MDV.WA':  'Consumer Cyclical',
  'OPL.WA':  'Communication Services',
  'MBK.WA':  'Financial Services',
  'PCO.WA':  'Technology',
  'SPL.WA':  'Financial Services',
  'TEN.WA':  'Consumer Cyclical',
  'MRC.WA':  'Consumer Cyclical',
  'CCC.WA':  'Consumer Cyclical',
  'AMC.WA':  'Consumer Defensive',
  'ING.WA':  'Financial Services',
  'BNP.WA':  'Financial Services',
  'MRB.WA':  'Real Estate',
  'DIA.WA':  'Healthcare',
  'PXM.WA':  'Industrials',
  'S2B.WA':  'Technology',
  'CBF.WA':  'Technology',
  'ELT.WA':  'Technology',
  'EUR.WA':  'Consumer Defensive',
  'BDX.WA':  'Technology',
  '11B.WA':  'Technology',
  'VRG.WA':  'Consumer Cyclical',
  'MOL.WA':  'Energy',
  'GPW.WA':  'Financial Services',
  'ATD.WA':  'Healthcare',
  'SGN.WA':  'Technology',
  'PHN.WA':  'Real Estate',
  'PLW.WA':  'Consumer Cyclical',
  'AMR.WA':  'Healthcare',
};

// ── Hardcoded sectors for popular US stocks — fallback when Yahoo doesn't return sector ──
const US_SECTOR_MAP = {
  // Technology
  'AAPL': 'Technology', 'MSFT': 'Technology', 'NVDA': 'Technology', 'AMD': 'Technology',
  'INTC': 'Technology', 'ADBE': 'Technology', 'ORCL': 'Technology', 'CRM': 'Technology',
  'AVGO': 'Technology', 'SNOW': 'Technology', 'PANW': 'Technology', 'CRWD': 'Technology',
  'NET': 'Technology', 'ZS': 'Technology', 'DDOG': 'Technology', 'OKTA': 'Technology',
  'NOW': 'Technology', 'WDAY': 'Technology', 'TEAM': 'Technology', 'MDB': 'Technology',
  'ARM': 'Technology', 'PLTR': 'Technology', 'PATH': 'Technology', 'DT': 'Technology',
  'GTLB': 'Technology', 'S': 'Technology', 'SPLK': 'Technology', 'VEEV': 'Technology',
  'DOCU': 'Technology', 'TWLO': 'Technology',
  // Communication Services
  'META': 'Communication Services', 'GOOGL': 'Communication Services', 'GOOG': 'Communication Services',
  'NFLX': 'Communication Services', 'SPOT': 'Communication Services', 'SNAP': 'Communication Services',
  'T': 'Communication Services', 'VZ': 'Communication Services', 'DIS': 'Communication Services',
  'CMCSA': 'Communication Services', 'RBLX': 'Communication Services',
  // Consumer Cyclical
  'AMZN': 'Consumer Cyclical', 'TSLA': 'Consumer Cyclical', 'BABA': 'Consumer Cyclical',
  'MELI': 'Consumer Cyclical', 'SHOP': 'Consumer Cyclical', 'ABNB': 'Consumer Cyclical',
  'UBER': 'Consumer Cyclical', 'LYFT': 'Consumer Cyclical', 'NKE': 'Consumer Cyclical',
  'MCD': 'Consumer Cyclical', 'SBUX': 'Consumer Cyclical', 'HD': 'Consumer Cyclical',
  'LOW': 'Consumer Cyclical', 'TGT': 'Consumer Cyclical',
  // Consumer Defensive
  'PG': 'Consumer Defensive', 'KO': 'Consumer Defensive', 'PEP': 'Consumer Defensive',
  'WMT': 'Consumer Defensive', 'COST': 'Consumer Defensive',
  // Financial Services
  'HOOD': 'Financial Services', 'SOFI': 'Financial Services', 'IBKR': 'Financial Services',
  'COIN': 'Financial Services', 'SQ': 'Financial Services', 'PYPL': 'Financial Services',
  'JPM': 'Financial Services', 'GS': 'Financial Services', 'MS': 'Financial Services',
  'BAC': 'Financial Services', 'WFC': 'Financial Services', 'C': 'Financial Services',
  'V': 'Financial Services', 'MA': 'Financial Services',
  // Healthcare
  'HIMS': 'Healthcare', 'OSCR': 'Healthcare', 'UNH': 'Healthcare', 'NVO': 'Healthcare',
  'JNJ': 'Healthcare', 'ABBV': 'Healthcare', 'PFE': 'Healthcare', 'MRK': 'Healthcare',
  'LLY': 'Healthcare', 'AMGN': 'Healthcare', 'GILD': 'Healthcare', 'BIIB': 'Healthcare',
  'REGN': 'Healthcare', 'CVS': 'Healthcare',
  // Real Estate
  'ARE': 'Real Estate',
  // Energy
  'XOM': 'Energy', 'CVX': 'Energy', 'COP': 'Energy',
  // Industrials
  'BA': 'Industrials', 'GE': 'Industrials', 'LMT': 'Industrials', 'RTX': 'Industrials',
  // Auto
  'RIVN': 'Consumer Cyclical', 'LCID': 'Consumer Cyclical', 'NIO': 'Consumer Cyclical',
  'F': 'Consumer Cyclical', 'GM': 'Consumer Cyclical',
};

// ── Finnhub fetch (with Yahoo Finance fallback for missing prices) ────────────
// Returns results map; symbols with notFound:true are definitely unavailable (skip retry)
async function fetchAllMetrics(symbols) {
  const results     = {};
  const usSymbols   = symbols.filter(s => !s.includes('.'));
  const nonUs       = symbols.filter(s =>  s.includes('.'));

  const [fh, yqNonUs] = await Promise.all([
    usSymbols.length ? fetchFinnhubBatch(usSymbols) : Promise.resolve({}),
    nonUs.length     ? fetchYahooBatch(nonUs)       : Promise.resolve({}),
  ]);

  // Non-US exchange (GPW .WA, LSE .L, etc.) — Yahoo Finance for price/fundamentals
  for (const sym of nonUs) {
    const yq = yqNonUs[sym];
    if (yq?.notFound) { results[sym] = { price: null, notFound: true }; continue; }
    let sector = yq?.sector ?? null;
    if (sym.endsWith('.WA')) sector = sector ?? WA_SECTOR_MAP[sym] ?? null;
    results[sym] = {
      price:      yq?.price      ?? null,
      dailyChg:   yq?.dailyChg   ?? null,
      pe:         yq?.pe         ?? null,
      peFwd:      yq?.peFwd      ?? null,
      pb:         yq?.pb         ?? null,
      sector:     sector ?? US_SECTOR_MAP[sym] ?? WA_SECTOR_MAP[sym] ?? null,
      earningsTs: yq?.earningsTs ?? null,
      marketTime: yq?.marketTime ?? null,
      tz:         yq?.tz         ?? null,
      quoteCcy:   yq?.quoteCcy   ?? null,
      source:     yq?.source     ?? null,
      priceCheck: yq?.priceCheck ?? null,
    };
  }

  // US stocks — Finnhub primary, Yahoo fallback for price + fundamentals
  const rows = {};
  const needFallback = [];
  for (const sym of usSymbols) {
    const q = fh[sym]?.quote ?? null;
    const m = fh[sym]?.metric?.metric ?? null;
    const row = {
      price:      (q?.c > 0) ? q.c : null,
      dailyChg:   (q?.dp != null && q.c > 0) ? q.dp : null,
      pe:         m?.peBasicExclExtraTTM ?? null,
      peFwd:      m?.peForwardDiluted    ?? null,
      pb:         m?.pbAnnual            ?? null,
      sector:     null,
      earningsTs: null,
      marketTime: (q?.t > 0) ? q.t : null,
      tz:         null,
      quoteCcy:   'USD',          // Finnhub: tylko giełdy z USA
    };
    rows[sym] = row;
    // Tylko brak ceny. Warunek na pe/sector wygladal sensownie, ale byl nie do
    // spelnienia: fetchYahooBatch zwraca pe/peFwd/pb/sector/earningsTs zawsze
    // jako null (funkcja Vercela oddaje sam kurs), a sector i tak dokladamy
    // nizej z US_SECTOR_MAP. Efekt byl taki, ze KAZDY symbol US szedl jeszcze
    // raz przez /api/quotes, mimo ze Finnhub podal juz komplet.
    if (row.price == null) needFallback.push(sym);
  }
  const yqUs = needFallback.length ? await fetchYahooBatch(needFallback) : {};
  for (const sym of usSymbols) {
    const row = rows[sym];
    const yq  = yqUs[sym];
    if (yq && !yq.notFound) {
      if (row.price == null) row.quoteCcy = yq.quoteCcy ?? row.quoteCcy;
      row.price      = row.price      ?? yq.price      ?? null;
      row.dailyChg   = row.dailyChg   ?? yq.dailyChg   ?? null;
      row.pe         = row.pe         ?? yq.pe         ?? null;
      row.peFwd      = row.peFwd      ?? yq.peFwd      ?? null;
      row.pb         = row.pb         ?? yq.pb         ?? null;
      row.sector     = row.sector     ?? yq.sector     ?? null;
      row.earningsTs = row.earningsTs ?? yq.earningsTs ?? null;
      row.marketTime = row.marketTime ?? yq.marketTime ?? null;
      row.tz         = row.tz         ?? yq.tz         ?? null;
    }
    row.sector = row.sector ?? US_SECTOR_MAP[sym] ?? WA_SECTOR_MAP[sym] ?? null;
    results[sym] = row;
  }
  return results;
}

// ── Hook ─────────────────────────────────────────────────────────────────────
export function usePortfolioMetrics(portfolio, transactions, fxRates) {
  const [marketData, setMarketData] = useState({});
  const [metricsLoading, setMetricsLoading] = useState(false);

  const profiles = useSymbolProfiles(portfolio);

  const symbolsKey = portfolio.map(p => p.symbol).sort().join(',');
  // Kursy z dni transakcji: koszt pozycji w PLN po kursie zakupu, nie dzisiejszym.
  const histFx = useHistoricalFx(transactions);
  const purchaseFx = useMemo(() => replayFx(splitAdjusted(transactions), histFx).byLot, [transactions, histFx]);

  const run = useRef(0), loadedAt = useRef(0);

  // quiet: odświeżenie w tle albo gestem — kursy na ekranie zostają, dopóki nie ma nowych. Wszystkie spółki
  // z /api/quotes (Vercel, wspólna pamięć na minutę): serwer i limit Finnhuba nie biorą w tym udziału.
  async function load({ quiet = false } = {}) {
    if (!portfolio.length) return;
    // Bez numeru przebiegu odpowiedź na poprzedni portfel dopisywała się do
    // bieżącego: przełączenie A → B w trakcie lotu kończyło się tym, że dane A
    // nadpisywały B. Okno jest szerokie — fetchAllMetrics ma timeouty
    // 20-25 s plus 5 s pauzy przed ponowieniem.
    const id = ++run.current;
    const cancelled = () => run.current !== id;
    const cacheKey = `${CACHE_KEY}_${symbolsKey}`;
    if (!quiet) {
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        if (cached?.ts && Date.now() - cached.ts < CACHE_TTL) {
          loadedAt.current = cached.ts;
          setMarketData(cached.data);
          setMetricsLoading(false);
          return;
        }
      } catch {}
      setMetricsLoading(true);
    }

    const allSymbols = [...new Set(portfolio.map(p => p.symbol))];
    const cryptoSet = new Set(portfolio.filter(p => p.assetType === 'crypto' || isCryptoSymbol(p.symbol)).map(p => p.symbol));
    const regularSymbols = allSymbols.filter(s => !cryptoSet.has(s));
    const cryptoSymbols  = allSymbols.filter(s => cryptoSet.has(s));
    const show = data => { loadedAt.current = Date.now(); setMarketData(data); writeCache(cacheKey, data); };
    try {
      const [regularData, ...cryptoResults] = await Promise.all([
        regularSymbols.length > 0 ? (quiet ? fetchYahooBatch : fetchAllMetrics)(regularSymbols) : Promise.resolve({}),
        ...cryptoSymbols.map(s => fetchCryptoPrice(s).then(m => ({ [s]: m ?? { price: null, dailyChg: null, pe: null, peFwd: null, pb: null, sector: 'Cryptocurrency' } }))),
      ]);
      if (cancelled()) return;
      const data = { ...regularData, ...Object.assign({}, ...cryptoResults) };
      if (quiet) {
        // Bez odpowiedzi dla spółki zostaje jej ostatni kurs; wskaźniki i sektor — z pierwszego wczytania.
        setMarketData(prev => {
          const next = { ...prev };
          for (const [s, m] of Object.entries(data)) {
            // Źródło zapasowe zna sam kurs, bez godziny i zmiany dnia — nie zastępuje pełnego notowania.
            if (m?.price != null && (m.marketTime || !prev[s]?.marketTime)) next[s] = { ...prev[s], ...Object.fromEntries(Object.entries(m).filter(([, v]) => v != null)) };
          }
          writeCache(cacheKey, next);
          return next;
        });
        loadedAt.current = Date.now();
        return;
      }
      // Retry only regular symbols with temporary failures (skip notFound — they don't exist)
      const failed = regularSymbols.filter(s => !data[s]?.price && !data[s]?.notFound);
      if (!failed.length) { show(data); return; }
      setMarketData(data);
      await new Promise(r => setTimeout(r, 5000)); // 5s — enough for Render to wake
      const retry = await fetchAllMetrics(failed);
      if (!cancelled()) show({ ...data, ...retry });
    } catch (err) {
      // Without this the chain rejected unhandled: marketData stayed empty and
      // the user got a blank dashboard with no signal that anything had failed.
      if (!cancelled()) console.error('[usePortfolioMetrics]', err);
    } finally {
      // Bez warunku porzucony przebieg gasił spinner należący już do nowego.
      if (!cancelled()) setMetricsLoading(false);
    }
  }

  useEffect(() => {
    load();
    return () => { run.current += 1; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbolsKey]);
  usePull(() => load({ quiet: true }));
  // Otwarta strona i powrót do aplikacji: w czasie sesji co minutę, poza nią co 5 minut.
  useVisibleInterval(() => {
    const ttl = anySessionOpen(portfolio.map(p => p.symbol)) ? MINUTE : CACHE_TTL;
    if (loadedAt.current && Date.now() - loadedAt.current >= ttl - 5000) load({ quiet: true });
  }, MINUTE);

  function enrichPosition(pos) {
    const fx = fxRates[pos.currency] ?? 1;
    const m  = marketData[pos.symbol] ?? {};
    const isCrypto = m.sector === 'Cryptocurrency' || pos.assetType === 'crypto' || isCryptoSymbol(pos.symbol);

    // Krypto notowane jest w dolarach, a pozycja bywa zapisana w złotych albo
    // w euro — bez przeliczenia 1 BTC za 90 000 $ liczył się jak 90 000 zł.
    // Akcja z USA zapisana w złotych (tak rozlicza część biur): kurs przyszedł
    // w dolarach i bez przeliczenia 200 $ liczyło się jak 200 zł.
    const priceCcy = isCrypto ? cryptoQuoteCurrency(pos.symbol) ?? 'USD' : fxRates[m.quoteCcy] ? m.quoteCcy : pos.currency;
    const currentPrice = m.price == null ? null
      : priceCcy === (pos.currency || 'PLN') ? m.price
      : fx > 0 ? m.price * (fxRates[priceCcy] ?? 1) / fx : null;
    const notFound = m.notFound ?? false;
    // Koszt po średnim kursie zakupu (z historii transakcji), więc wynik
    // w PLN zawiera zysk albo stratę na walucie. Pozycja bez historii albo
    // przed pobraniem kursów — po dzisiejszym kursie, jak wcześniej. W portfelu
    // dolarowym „obca” jest każda waluta poza dolarem (hist.base w fxHistory.js).
    // costPLNNow (dzisiejszy kurs) zostaje dla snapshotów — tak liczony jest
    // zapisany w nich „invested”.
    const lotFx    = ccy => ((ccy || 'PLN') !== histFx.base ? purchaseFx.get(`${pos.symbol}|${ccy || 'PLN'}`) ?? null : null);
    // „Wszystkie”: ta sama spółka w portfelach w różnych walutach (server.py,
    // load_aggregate_data) — każda część po swoim kursie.
    const lots     = pos.costLots ?? [{ qty: pos.qty, avgPrice: pos.avgPrice, currency: pos.currency }];
    const pfx      = pos.costLots ? null : lotFx(pos.currency);
    const costPLNNow = lots.reduce((s, l) => s + l.qty * l.avgPrice * (fxRates[l.currency] ?? 1), 0);
    const costPLN  = lots.reduce((s, l) => s + l.qty * l.avgPrice * (lotFx(l.currency) ?? fxRates[l.currency] ?? 1), 0);
    // Waluta bez kursu (fx 0, excludeMissing): cena jest, ale wartości w złotych nie znamy.
    const valuePLN = currentPrice != null && fx > 0 ? pos.qty * currentPrice * fx : null;
    const plPLN    = valuePLN != null ? valuePLN - costPLN : null;
    const moic     = currentPrice != null && pos.avgPrice > 0 ? currentPrice / pos.avgPrice : null;
    // Ile wyniku dała spółka, a ile zmiana kursu waluty — ten sam rozkład co
    // fxDecompose (sumuje się do plPLN); tylko pozycje w walucie obcej z historią zakupów.
    const fxSplit  = pfx != null && valuePLN != null && pos.qty > 0 && pos.avgPrice != null
      ? fxDecompose({ qty: pos.qty, price: currentPrice, avgPrice: pos.avgPrice, purchaseFx: pfx, currentFx: fx })
      : null;

    const txs = transactions.filter(
      t => t.symbol === pos.symbol && !isCfd(t) && (normalizeType(t.type) === 'BUY' || normalizeType(t.type) === 'SELL')
    );
    // „Trzymasz od”: od ostatniego otwarcia pozycji, nie od partii dawno sprzedanej.
    const firstDate = positionStats(transactions, pos.symbol).since ?? pos.date;
    const periodDays = firstDate
      ? Math.max(0, Math.round((Date.now() - new Date(firstDate).getTime()) / 86400000))
      : null;

    // IRR via XIRR — w skali roku dopiero od roku trzymania; wcześniej
    // wynik pozycji pokazuje kolumna zwrotu. Tylko gdy historia zgadza się
    // z pozycją: przy brakujących zakupach (pozycja z importu stanu, ręczna
    // korekta) wartość na dziś dzieliła się przez ułamek kosztu.
    const historyQty = splitAdjusted(transactions.filter(t => t.symbol === pos.symbol && !isCfd(t)))
      .reduce((s, t) => s + ({ BUY: 1, SELL: -1 }[normalizeType(t.type)] ?? 0) * (t.qty || 0), 0);
    let irr = null;
    if (Math.abs(historyQty - pos.qty) <= pos.qty * 0.01 && txs.length > 0 && valuePLN != null && periodDays != null && periodDays >= 365) {
      // Przepływy po kursach z ich dni, z prowizjami i dywidendami (netto) —
      // wcześniej dywidendy i prowizje nie wchodziły, a wszystko szło po
      // dzisiejszym kursie.
      const divs = transactions.filter(t => t.symbol === pos.symbol && normalizeType(t.type) === 'DIV' && t.date);
      const flows = [...txs.filter(t => t.qty > 0 && t.price > 0), ...divs]
        .map(t => ({ date: t.date, amount: cashflowPLN(t, histFx, fxRates) }))
        .filter(f => f.amount);
      if (flows.length > 0) {
        flows.push({
          date:   localDate(),
          amount: +(pos.qty * currentPrice * fx),
        });
        const raw = calcXIRR(flows);
        irr = raw != null && Math.abs(raw) <= 10000 ? raw : null;
      }
    }

    // Zmiana dnia tylko z dzisiejszej sesji giełdy: przed otwarciem, w weekend
    // i w święto notowanie niesie ruch z poprzedniej sesji (w poniedziałek
    // rano piątkowy ruch był pokazywany jako „dziś”). Bez czasu notowania —
    // przynajmniej nie w weekend.
    const dow = new Date().getDay(); // 0=Sun, 6=Sat
    const isWeekend = dow === 0 || dow === 6;
    const tz = m.tz || (pos.symbol.endsWith('.WA') ? 'Europe/Warsaw' : 'America/New_York');
    const staleChg = !isCrypto && (m.marketTime ? !isTodaysSession(m.marketTime, tz) : isWeekend);

    return {
      ...pos,
      price:       currentPrice,
      dailyChg:    staleChg ? null : (m.dailyChg ?? null),
      pe:          m.pe          ?? null,
      peFwd:       m.peFwd       ?? null,
      pb:          m.pb          ?? null,
      // Profil spółki z serwera; wpisana na stałe lista tylko, gdy go nie ma.
      sector:      isCrypto ? 'Cryptocurrency' : (profiles[pos.symbol]?.sector || m.sector || null),
      industry:    profiles[pos.symbol]?.industry || null,
      earningsTs:  m.earningsTs  ?? null,
      notFound,
      // Ostatnie notowanie sprzed ponad 10 dni (zawieszenie, wycofanie, zmiana tickera).
      staleSince: !isCrypto && isQuoteStale(m.marketTime) ? m.marketTime : null,
      // Yahoo notuje w innej walucie niż zapisana pozycja (np. ETF z Londynu w USD).
      ccyMismatch: isCrypto ? null : currencyMismatch(m.quoteCcy, pos.currency),
      // Źródło kursu i kontrola drugim źródłem (GPW: BiznesRadar) — utils/priceCheck.js.
      priceSource: m.source ?? null,
      marketTime:  m.marketTime ?? null,
      priceCheck:  comparePrice(m.price, m.marketTime, m.priceCheck),
      costPLN,
      costPLNNow,
      valuePLN,
      plPLN,
      fxEffectPLN:    fxSplit?.fxPLN ?? null,
      stockEffectPLN: fxSplit?.stockPLN ?? null,
      moic,
      periodDays,
      irr,
    };
  }

  return { enrichPosition, metricsLoading, histFx };
}
