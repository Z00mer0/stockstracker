import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { fetchFxRates } from './useFxBreakdown.js';
import { computePit38, pit38RateDates } from '../utils/pit38.js';
import { withholdingRate } from '../services/dividendService.js';
import { isBelkaFree } from '../utils/accounts.js';
import { isAggregateView } from '../utils/portfolioView.js';
import { normalizeType } from '../utils/transactions.js';
import { useFundInfo } from './useFundInfo.js';

// Data podatkowa: 'settlement' (dzień rozliczenia, domyślnie) albo 'trade'.
export const PIT38_BASIS_KEY = 'myfund_pit38_basis';
export function loadPit38Basis() {
  try { return localStorage.getItem(PIT38_BASIS_KEY) === 'trade' ? 'trade' : 'settlement'; } catch { return 'settlement'; }
}

// PIT-38 dla bieżącego widoku (jeden portfel albo „Wszystkie" bez IKE/IKZE/OKI).
// Kursy NBP z dnia przed każdą transakcją pobierane raz, paczkami;
// forYear(rok) liczy zestawienie bez ponownego pobierania.
export function usePit38(basis = loadPit38Basis()) {
  const { transactions, portfolios, activePortfolio, activePortfolioId, portfolio } = useApp();
  // Symbole dodane jako krypto (np. własny token spoza listy) — osobna część PIT-38.
  const cryptoKey = portfolio.filter(h => h.assetType === 'crypto').map(h => String(h.symbol).toUpperCase()).sort().join(',');
  const crypto = useMemo(() => new Set(cryptoKey ? cryptoKey.split(',') : []), [cryptoKey]);
  const excluded = useMemo(() => {
    if (!isAggregateView(activePortfolioId)) {
      const acc = activePortfolio?.accountType;
      return new Set(isBelkaFree(acc) ? [''] : []);
    }
    return new Set(portfolios.filter(p => isBelkaFree(p.accountType)).map(p => p.id));
  }, [portfolios, activePortfolio, activePortfolioId]);

  // Kraj funduszu decyduje o podatku od dywidend — także ETF-ów już sprzedanych.
  const divSymbols = useMemo(() => transactions.filter(tx => normalizeType(tx.type) === 'DIV').map(tx => tx.symbol), [transactions]);
  const etfs = useFundInfo(divSymbols);

  const need = useMemo(() => pit38RateDates(transactions, excluded, basis, crypto), [transactions, excluded, basis, crypto]);
  const needKey = JSON.stringify(Object.entries(need).map(([c, s]) => [c, [...s].sort()]));
  const [rates, setRates] = useState({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const jobs = [];
    for (const [ccy, dates] of Object.entries(need)) {
      const list = [...dates].sort();
      for (let i = 0; i < list.length; i += 400) {
        jobs.push(fetchFxRates(ccy, list.slice(i, i + 400)).then(r => [ccy, r]));
      }
    }
    if (!jobs.length) { setRates({}); return; }
    setLoading(true);
    Promise.all(jobs).then(parts => {
      if (cancelled) return;
      const out = {};
      for (const [ccy, r] of parts) out[ccy] = { ...out[ccy], ...r };
      setRates(out);
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needKey]);

  const forYear = useCallback(
    year => computePit38(transactions, { year, rates, excluded, basis, crypto, withholding: t => withholdingRate(t.symbol, t.currency) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [transactions, rates, excluded, basis, crypto, etfs],
  );
  const years = useMemo(() => forYear(0).years, [forYear]);
  return { forYear, years, loading };
}
