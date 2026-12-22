import { describe, it, expect } from 'vitest';
import { ratios, sharesForPrice } from './valuation.js';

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

it('ADR i klasy akcji: liczba akcji z kapitalizacji', () => {
  expect(sharesForPrice({ marketCap: 1000, price: 200, sharesOutstanding: 25 })).toBe(5);
  expect(sharesForPrice({ sharesOutstanding: 25 })).toBe(25);
  expect(sharesForPrice(undefined)).toBeNull();
});
