import { describe, it, expect } from 'vitest';
import { isQualified, qualifiedShare, okiAssetTax, yearAverage } from './okiAccount.js';
import { CONTRIBUTION_LIMITS, isBelkaFree } from './accounts.js';
import { simulateOki } from './okiCalc.js';

describe('aktywa kwalifikowane OKI', () => {
  it('spółki z GPW i ETF-y na polskie indeksy tak; USA i ETF na S&P 500 nie', () => {
    expect(['PKO.WA', 'CDR.WA', 'ETFBW20TR.WA', 'ETFBTBSP.WA'].map(s => isQualified(s))).toEqual([true, true, true, true]);
    expect(['AAPL', 'VWCE.DE', 'ETFBSPXPL.WA', 'ETFSP500.WA', 'BTC-USD'].map(s => isQualified(s))).toEqual([false, false, false, false, false]);
  });
  it('udział według wartości, z gotówką (złote tak, waluty nie)', () => {
    const pos = [{ symbol: 'PKO.WA', valuePLN: 60 }, { symbol: 'AAPL', valuePLN: 20 }];
    expect(qualifiedShare(pos, { PLN: 10, USD: 2.5 }, { USD: 4 })).toBeCloseTo(0.7);
    expect(qualifiedShare([])).toBeNull();
  });
});

describe('okiAssetTax', () => {
  it('kwalifikowane: tylko nadwyżka ponad 100 tys.', () => {
    expect(okiAssetTax(100_000, 1)).toBe(0);
    expect(okiAssetTax(200_000, 1)).toBeCloseTo(850);
  });
  it('niekwalifikowane: od pierwszej złotówki, bez korzystania z limitu', () => {
    expect(okiAssetTax(50_000, 0)).toBeCloseTo(425);
    // 120 tys. polskich (20 tys. nadwyżki) + 80 tys. z USA → 100 tys. × 0,85%
    expect(okiAssetTax(200_000, 0.6)).toBeCloseTo(850);
  });
});

it('średnia roku: dni bez zapisu jak ostatni znany, sprzed roku też', () => {
  const s = [{ date: '2026-12-30', total: 100 }, { date: '2027-01-03', total: 200 }];
  expect(yearAverage(s, 2027, '2027-01-04')).toEqual({ mean: 150, days: 4 });
  expect(yearAverage([], 2027, '2027-01-04')).toBeNull();
});

it('kalkulator: portfel z USA płaci podatek od wartości mimo wartości poniżej limitu', () => {
  const base = { initialValue: 50_000, annualReturnPct: 0, years: 1 };
  expect(simulateOki(base).okiCumTax).toBe(0);
  expect(simulateOki({ ...base, qualifiedShare: 0 }).okiCumTax).toBeCloseTo(425);
});

it('limity 2027 z prognozy wynagrodzenia 10 033 zł', () => {
  expect(CONTRIBUTION_LIMITS.IKE[2027]).toBeCloseTo(3 * 10033);
  expect(CONTRIBUTION_LIMITS.IKZE[2027]).toBeCloseTo(1.2 * 10033);
  expect(CONTRIBUTION_LIMITS.IKZE_SELF[2027]).toBeCloseTo(1.8 * 10033);
  expect(['', 'IKE', 'IKZE', 'OKI', undefined].map(isBelkaFree)).toEqual([false, true, true, true, false]);
});
