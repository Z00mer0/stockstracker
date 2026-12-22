import { describe, expect, it } from 'vitest';
import { picksVsIndex } from './picksVsIndex.js';

const WIG = [{ date: '2025-01-02', price: 100 }, { date: '2025-06-02', price: 110 }, { date: '2025-12-30', price: 130 }];
const SPX = [{ date: '2025-01-02', price: 500 }, { date: '2025-12-30', price: 600 }];
const fxRates = { PLN: 1, USD: 4, EUR: 5 };
const run = (positions, transactions, extra) => picksVsIndex({ positions, transactions, fxRates, indexes: { WIG, SPX }, ...extra });

describe('picksVsIndex', () => {
  it('kupno i trzymanie: spółka +50%, indeks +30%', () => {
    const { rows } = run([{ symbol: 'PKO.WA', qty: 10, valuePLN: 1500 }], [{ type: 'BUY', symbol: 'PKO.WA', qty: 10, price: 100, currency: 'PLN', date: '2025-01-02' }]);
    expect(rows[0]).toMatchObject({ symbol: 'PKO.WA', index: 'WIG', paid: 1000, actual: 500, open: true });
    expect(rows[0].alt).toBeCloseTo(300, 6);
    expect(rows[0].diff).toBeCloseTo(200, 6);
  });

  it('sprzedaż połowy: indeks też sprzedany w połowie tego dnia; dywidenda się liczy', () => {
    const { rows } = run([{ symbol: 'PKO.WA', qty: 5, valuePLN: 500 }], [
      { type: 'BUY', symbol: 'PKO.WA', qty: 10, price: 100, currency: 'PLN', date: '2025-01-02' },
      { type: 'SELL', symbol: 'PKO.WA', qty: 5, price: 120, currency: 'PLN', date: '2025-06-02' },
      { type: 'DIVIDEND', symbol: 'PKO.WA', qty: 5, price: 2, currency: 'PLN', date: '2025-08-01' },
    ]);
    expect(rows[0].actual).toBeCloseTo(600 + 10 + 500 - 1000, 6);
    expect(rows[0].alt).toBeCloseTo(5 * 110 + 5 * 130 - 1000, 6);
  });

  it('spółka z USA: kurs dolara z dnia zakupu po obu stronach', () => {
    const hist = { USD: { '2025-01-02': 5 } };
    const { rows } = run([{ symbol: 'AAPL', qty: 1, valuePLN: 800 }], [{ type: 'BUY', symbol: 'AAPL', qty: 1, price: 200, currency: 'USD', date: '2025-01-02' }], { hist });
    expect(rows[0]).toMatchObject({ index: 'SPX', paid: 1000, actual: -200 });
    expect(rows[0].alt).toBeCloseTo(0.4 * 600 * 4 - 1000, 6);      // 0,4 jednostki × 600 $ × 4 zł
  });

  it('sprzedana w całości spółka też się liczy', () => {
    const { rows } = run([], [
      { type: 'BUY', symbol: 'X.WA', qty: 1, price: 100, currency: 'PLN', date: '2025-01-02' },
      { type: 'SELL', symbol: 'X.WA', qty: 1, price: 90, currency: 'PLN', date: '2025-06-02' },
    ]);
    expect(rows[0]).toMatchObject({ actual: -10, open: false });
    expect(rows[0].diff).toBeCloseTo(-20, 6);
  });

  it('niepełna historia albo zakup sprzed notowań indeksu — pominięte, nie zgadywane', () => {
    const buy = { type: 'BUY', symbol: 'A.WA', qty: 1, price: 100, currency: 'PLN', date: '2025-01-02' };
    expect(run([{ symbol: 'A.WA', qty: 3, valuePLN: 300 }], [buy])).toEqual({ rows: [], skipped: ['A.WA'] });
    expect(run([{ symbol: 'A.WA', qty: 1, valuePLN: 100 }], [{ ...buy, date: '2020-01-02' }]).skipped).toEqual(['A.WA']);
    expect(run([], [{ ...buy, type: 'SELL' }]).rows).toEqual([]);
    expect(run([{ symbol: 'B.WA', qty: 1, valuePLN: 100 }], []).skipped).toEqual(['B.WA']);
  });
});
