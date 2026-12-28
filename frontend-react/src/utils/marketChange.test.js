import { describe, it, expect, vi } from 'vitest';

const PRICES = { '^SP500TR|a': 100, '^SP500TR|b': 110, 'USDPLN=X|a': 4, 'USDPLN=X|b': 3.6 };
vi.mock('./priceOnDate.js', () => ({ fetchPriceOnDate: async (s, d) => (PRICES[`${s}|${d}`] ? { price: PRICES[`${s}|${d}`] } : null) }));
vi.mock('./wig20.js', () => ({ wig20On: async d => ({ a: 200, b: 250 }[d] ?? null) }));
const { marketChange } = await import('./marketChange.js');

describe('marketChange', () => {
  it('S&P 500 z dywidendami w złotych: +10% w dolarach przy dolarze −10% to −1%', async () => {
    const r = await marketChange('a', 'b');
    expect(r.sp500).toBeCloseTo(-1);
    expect(r.wig20).toBeCloseTo(25);
  });
  it('bez notowań brak wyniku', async () => expect(await marketChange('a', 'x')).toEqual({ sp500: null, wig20: null }));
  it('portfel w dolarach: S&P 500 bez przeliczania, WIG20 na dolary', async () => {
    const r = await marketChange('a', 'b', 'USD');
    expect(r.sp500).toBeCloseTo(10);
    expect(r.wig20).toBeCloseTo((250 / 3.6 / (200 / 4) - 1) * 100);
  });
});
