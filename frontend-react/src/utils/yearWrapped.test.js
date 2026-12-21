import { describe, it, expect } from 'vitest';
import { yearWrapped, wrappedPersona } from './yearWrapped.js';

const tx = (id, type, symbol, date, qty, price, extra = {}) => ({ id, type, symbol, date, qty, price, currency: 'PLN', ...extra });

describe('yearWrapped', () => {
  const transactions = [
    tx('b0', 'BUY', 'PKO.WA', '2025-06-01', 100, 40),
    tx('b1', 'BUY', 'CDR.WA', '2026-02-10', 10, 300),
    tx('b2', 'BUY', 'CDR.WA', '2026-03-10', 10, 200),
    tx('s1', 'SELL', 'CDR.WA', '2026-05-05', 10, 260),       // FIFO? średnia 250 → +100
    tx('s2', 'SELL', 'PKO.WA', '2026-03-20', 50, 30),        // 50 × (30 − 40) = −500
    tx('d1', 'DIV', 'PKO.WA', '2026-07-01', 50, 2),
    tx('d2', 'DIV', 'CDR.WA', '2026-08-01', 10, 1),
    tx('x1', 'BUY', 'ALE.WA', '2026-03-25', 5, 30),
  ];
  const snapshots = [
    { date: '2025-12-31', total: 4000, capital: 4000 },
    { date: '2026-03-01', total: 9800, capital: 10000 },
    { date: '2026-03-02', total: 10300, capital: 10000 },      // +500 — najlepszy dzień
    { date: '2026-03-03', total: 10100, capital: 10000 },      // −200
    { date: '2026-03-04', total: 11100, capital: 11000 },      // wpłata 1000, zysk −100
    { date: '2026-12-20', total: 11500, capital: 11000 },
  ];
  const holdings = [{ symbol: 'PKO.WA', qty: 50 }, { symbol: 'CDR.WA', qty: 10 }, { symbol: 'ALE.WA', qty: 5 }];
  const s = yearWrapped({ snapshots, transactions, holdings, year: 2026, movers: [{ symbol: 'CDR.WA', pct: 12 }, { symbol: 'PKO.WA', pct: -8 }, { symbol: 'ALE.WA', pct: null }] });

  it('aktywność: transakcje, najczęściej, najbardziej pracowity miesiąc, nowe spółki', () => {
    expect(s).toMatchObject({ trades: 5, buys: 3, sells: 2, positions: 3 });
    expect(s.mostTraded).toEqual({ symbol: 'CDR.WA', count: 3 });
    expect(s.busiestMonth).toEqual({ month: '2026-03', count: 3 });
    expect(s.newCompanies.sort()).toEqual(['ALE.WA', 'CDR.WA']);
  });

  it('trafność i najlepsza / najgorsza sprzedaż', () => {
    expect(s).toMatchObject({ closedTrades: 2, profitable: 1, winRate: 0.5 });
    expect(s.bestTrade.symbol).toBe('CDR.WA');
    expect(s.bestTrade.plPLN).toBeCloseTo(100, 6);
    expect(s.worstTrade.plPLN).toBeCloseTo(-500, 6);
    expect(s.realized).toBeCloseTo(-400, 6);
  });

  it('wynik roku bez wpłat, dywidendy, gwiazda i rozczarowanie', () => {
    // (11500 − 4000) − 7000 wpłat = 500
    expect(s.result).toBeCloseTo(500, 6);
    expect(s.dividends).toBeGreaterThan(0);
    expect(s.divCount).toBe(2);
    expect(s.topPayer).toBe('PKO.WA');
    expect(s.star).toEqual({ symbol: 'CDR.WA', pct: 12 });
    expect(s.flop).toEqual({ symbol: 'PKO.WA', pct: -8 });
  });

  it('najlepszy / najgorszy dzień liczony bez wpłat', () => {
    expect(s.bestDay).toEqual({ date: '2026-03-02', change: 500 });
    expect(s.worstDay).toEqual({ date: '2026-03-03', change: -200 });
  });

  it('bez danych w roku — null', () => {
    expect(yearWrapped({ transactions, snapshots, year: 2020 })).toBeNull();
  });
});

describe('wrappedPersona', () => {
  const base = { trades: 10, sells: 2, closedTrades: 2, profitable: 1, winRate: 0.5, divCount: 0, dividends: 0, endValue: 10000, positions: 5, resultPct: 3 };
  it('kolejność reguł', () => {
    expect(wrappedPersona({ ...base, closedTrades: 4, profitable: 0 })).toBe('liquidity');
    expect(wrappedPersona({ ...base, trades: 150 })).toBe('hyperactive');
    expect(wrappedPersona({ ...base, closedTrades: 6, profitable: 5, winRate: 5 / 6 })).toBe('sniper');
    expect(wrappedPersona({ ...base, divCount: 14 })).toBe('dividends');
    expect(wrappedPersona({ ...base, sells: 0, closedTrades: 0, winRate: null })).toBe('diamond');
    expect(wrappedPersona({ ...base, positions: 30 })).toBe('collector');
    expect(wrappedPersona(base, { sp500: 2, wig20: 1 })).toBe('beatmarket');
    expect(wrappedPersona({ ...base, resultPct: -4 }, { sp500: 10 })).toBe('optimist');
    expect(wrappedPersona(base, { sp500: 18 })).toBe('steady');
    expect(wrappedPersona(null)).toBeNull();
  });
});
