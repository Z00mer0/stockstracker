import { describe, it, expect } from 'vitest';
import { marketChange } from './marketChange.js';

const row = (date, total, capital) => ({ date, total, capital });
const snapshots = [{ date: '2026-01-01', fx: { USD: 4 } }, { date: '2026-01-03', fx: { USD: 3.6 } }];
const raw = {
  WIG20: [{ date: '2025-12-30', price: 100 }, { date: '2026-01-02', price: 120 }, { date: '2026-01-03', price: 120 }],
  '^SP500TR': [{ date: '2026-01-01', price: 100 }, { date: '2026-01-03', price: 110 }],
};

describe('marketChange', () => {
  it('bez wpłat: zmiana indeksu, dolarowy po kursie z dnia', () => {
    const r = marketChange([row('2026-01-01', 1000, 1000), row('2026-01-03', 1050, 1000)], raw, { snapshots });
    expect(r.wig20).toBeCloseTo(20, 6);
    expect(r.sp500).toBeCloseTo((110 * 3.6 / 400 - 1) * 100, 6);
    expect(marketChange([row('2026-01-01', 1, 1), row('2026-01-03', 1, 1)].map(x => ({ ...x, total: x.total * 1000 })), raw, { snapshots, currency: 'USD' }).sp500).toBeCloseTo(10, 6);
  });
  it('wpłata po wzroście indeksu na nim nie zarabia', () => {
    // 1000 zł × 20% = 200 zł zysku, a pracowało 10 000 zł → 2%
    expect(marketChange([row('2026-01-01', 1000, 1000), row('2026-01-02', 1000, 1000), row('2026-01-03', 10000, 10000)], raw).wig20).toBeCloseTo(2, 6);
  });
  it('bez notowań albo bez zapisów brak wyniku', () => {
    expect(marketChange([row('2026-01-01', 1000, 1000), row('2026-01-03', 1050, 1000)], null)).toEqual({ sp500: null, wig20: null });
    expect(marketChange(undefined, raw)).toEqual({ sp500: null, wig20: null });
  });
});
