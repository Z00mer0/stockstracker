import { describe, it, expect } from 'vitest';
import { etfPayouts, etfPolicy, etfReturns, etfWarnings } from './etfCard.js';

const TODAY = '2026-12-29';

describe('karta ETF-u', () => {
  it('wynik za rok i średnio za 3 lata; bez 5 lat, gdy fundusz jest młodszy', () => {
    const r = etfReturns([
      { date: '2023-12-28', price: 100 }, { date: '2024-06-03', price: 80 }, { date: '2025-12-29', price: 121 }, { date: '2026-12-28', price: 133.1 },
    ], TODAY);
    expect(r.periods.map(p => p.years)).toEqual([1, 3]);
    expect(r.periods[0].pct).toBeCloseTo(10, 5);
    expect(r.periods[1].pct).toBeCloseTo(10, 5);
    expect(r.drawdown).toBeCloseTo(-20, 5);
    expect(etfReturns([], TODAY)).toEqual({ periods: [], drawdown: null });
  });

  it('stopa wypłat tylko z ostatnich 12 miesięcy', () => {
    const h = [{ date: '2025-06-01', amount: 9 }, { date: '2026-03-20', amount: 0.5 }, { date: '2026-09-18', amount: 0.7 }];
    expect(etfPayouts(h, 100, TODAY)).toEqual({ count: 2, yieldPct: 1.2, last: h[2] });
    expect(etfPayouts([], 100, TODAY)).toEqual({ count: 0, yieldPct: null, last: null });
  });

  it('Acc/Dist: rejestr, potem historia; brak wypłat niczego nie dowodzi', () => {
    expect(etfPolicy({ policy: 'A' })).toEqual({ policy: 'A', source: 'registry' });
    expect(etfPolicy({}, [{ amount: 1 }])).toEqual({ policy: 'D', source: 'history' });
    expect(etfPolicy({}, [])).toBeNull();
  });

  it('ostrzeżenia: dźwignia i mały fundusz, ale nie obligacje krótkoterminowe', () => {
    expect(etfWarnings({ name: 'WisdomTree NASDAQ 100 3x Daily Leveraged' })).toEqual(['leveraged']);
    expect(etfWarnings({ name: 'BETA ETF mWIG40TRsh Portfelowy FIZ', aum: 2, aumCurrency: 'PLN' })).toEqual(['leveraged', 'small']);
    expect(etfWarnings({ name: 'BETA ETF Nasdaq 2 x Short PFIZ' })).toEqual(['leveraged']);
    expect(etfWarnings({ name: 'iShares $ Ultrashort Bond UCITS ETF', aum: 900 })).toEqual([]);
    expect(etfWarnings({ name: 'UBS BBG USD Treasury Ultra-Short UCITS ETF' })).toEqual([]);
    expect(etfWarnings({ name: 'PIMCO US Dollar Short Maturity UCITS ETF' })).toEqual([]);
    expect(etfWarnings({ name: 'Vanguard FTSE All-World UCITS ETF', aum: 55790 })).toEqual([]);
  });
});
