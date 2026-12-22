import { describe, it, expect } from 'vitest';
import { fxDecompose, fxBreakdown } from './useFxBreakdown.js';

describe('fxDecompose', () => {
  it('spółka + waluta = wartość dziś − koszt po kursie z zakupu', () => {
    // 10 akcji kupione po 100 $ przy 4,00 zł; dziś 120 $ przy 3,60 zł.
    const r = fxDecompose({ qty: 10, price: 120, avgPrice: 100, purchaseFx: 4.0, currentFx: 3.6 });
    expect(r.stockPLN).toBeCloseTo(800, 9);   // 10 × 20 $ × 4,00
    expect(r.fxPLN).toBeCloseTo(-480, 9);     // 10 × 120 $ × (−0,40)
    expect(r.totalPLN).toBeCloseTo(10 * 120 * 3.6 - 10 * 100 * 4.0, 9);
  });
});

it('fxBreakdown: te same kwoty co portfel, stopy składają się na wynik', () => {
  const p = { symbol: 'AAPL', currency: 'USD', qty: 10, avgPrice: 100, price: 120, costPLN: 4000, stockEffectPLN: 800, fxEffectPLN: -480 };
  const { AAPL } = fxBreakdown([p, { symbol: 'PKO.WA', currency: 'PLN', fxEffectPLN: null }], { USD: 3.6 });
  expect(AAPL).toMatchObject({ purchaseFx: 4, currentFx: 3.6, stockPLN: 800, fxPLN: -480, totalPLN: 320 });
  expect(AAPL.totalReturn).toBeCloseTo(8, 9);
  expect(((1 + AAPL.assetReturn / 100) * (1 + AAPL.fxReturn / 100) - 1) * 100).toBeCloseTo(8, 9);
});
