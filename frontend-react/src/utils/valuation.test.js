import { describe, it, expect } from 'vitest';
import { ratios, ttm, sharesForPrice, isFinancial } from './valuation.js';

describe('ratios', () => {
  it('KGHM: C/Z zgodne z zyskiem na akcję', () => {
    const r = ratios({ price: 330, shares: 200e6, netIncome: 10191e6, revenue: 47241e6, equity: 41589e6, ebitda: 16141e6 });
    expect(r.eps).toBeCloseTo(50.955, 3);
    expect(r.pe).toBeCloseTo(330 / 50.955, 6);
    expect(r.pb).toBeCloseTo(66e9 / 41589e6, 6);
    expect(r.ev).toBeNull();          // długu nie znamy — bez zgadywania
    expect(r.evEbitda).toBeNull();
  });
  it('raport w euro, kurs w złotych', () => {
    expect(ratios({ price: 44, shares: 100, fx: 4.4, netIncome: 100 }).pe).toBeCloseTo(10, 9);
    expect(ratios({ price: 44, shares: 100, fx: null, netIncome: 100 }).pe).toBeNull();
  });
  it('strata: bez ujemnego C/Z i P/FCF', () => {
    const r = ratios({ price: 10, shares: 10, netIncome: -5, fcf: -2, ebitda: -1, revenue: 50, totalDebt: 5, cash: 1 });
    expect(r).toMatchObject({ pe: null, loss: true, pfcf: null, evEbitda: null, netDebtEbitda: null, ps: 2, ev: 104 });
    expect(r.fcfYield).toBeCloseTo(-2, 9);
  });
});

describe('ttm', () => {
  const q = [['2026-09-30', 4], ['2026-06-30', 3], ['2026-03-31', 2], ['2025-12-31', 1], ['2025-09-30', 9]].map(([date, revenue]) => ({ date, revenue }));
  it('cztery kolejne kwartały', () => {
    expect(ttm(q, 'revenue', true)).toBe(10);
    expect(ttm(q.slice(0, 3), 'revenue', true)).toBeNull();
    expect(ttm([...q.slice(0, 3), q[4]], 'revenue', true)).toBeNull();
    expect(ttm(q, 'revenue', false)).toBe(4);
  });
  it('bez kompletu — gotowa suma ze źródła, o ile świeża', () => {
    expect(ttm(q.slice(0, 2), 'revenue', true, { date: '2026-09-30', revenue: 11 })).toBe(11);
    expect(ttm(q.slice(0, 2), 'revenue', true, { date: '2026-06-30', revenue: 11 })).toBeNull();
  });
});

it('ADR i klasy akcji: liczba akcji z kapitalizacji', () => {
  expect(sharesForPrice({ marketCap: 1000, price: 200, sharesOutstanding: 25 })).toBe(5);
  expect(sharesForPrice({ sharesOutstanding: 25 })).toBe(25);
  expect(sharesForPrice(undefined)).toBeNull();
  expect(isFinancial({ totalAssets: 100, totalLiabilities: 90 })).toBe(true);
  expect(isFinancial({ totalAssets: 100 })).toBe(false);
});
