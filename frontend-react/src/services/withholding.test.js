import { describe, it, expect, beforeEach } from 'vitest';
import facts from '../data/etfFacts.json';
import { computePit38 } from '../utils/pit38.js';
import { withholdingRate, getTaxRate, US_TAX_KEY } from './dividendService.js';

const store = {};
beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
});

describe('podatek u źródła wg kraju spółki', () => {
  it('USA wg odpowiedzi o W-8BEN', () => {
    expect(withholdingRate('AAPL', 'USD')).toBe(0.15);
    store[US_TAX_KEY] = '30';
    expect(withholdingRate('AAPL', 'USD')).toBe(0.30);
  });

  it('inne rynki mają własne stawki, W-8BEN ich nie dotyczy', () => {
    store[US_TAX_KEY] = '30';
    expect(withholdingRate('ULVR.L', 'GBP')).toBe(0);
    expect(withholdingRate('SAP.DE', 'EUR')).toBeCloseTo(0.26375, 10);
    expect(withholdingRate('NESN.SW', 'CHF')).toBe(0.35);
    expect(withholdingRate('XYZ.QQ', 'EUR')).toBe(0.15);
    expect(withholdingRate('NOSUFFIX', 'EUR')).toBe(0.15);
  });

  it('łącznie z dopłatą w Polsce co najmniej 19%; IKE tylko u źródła', () => {
    expect(getTaxRate('ULVR.L', 'GBP')).toBe(0.19);
    expect(getTaxRate('NESN.SW', 'CHF')).toBe(0.35);
    expect(getTaxRate('ULVR.L', 'GBP', 'IKE')).toBe(0);
    expect(getTaxRate('PKO.WA', 'PLN')).toBe(0.19);
  });
});

describe('ETF: liczy się kraj funduszu, nie giełda', () => {
  it('fundusz irlandzki kupiony w Niemczech: 0% u źródła, 19% w PIT-38', () => {
    for (const s of ['VGWL.DE', 'VUSA.AS', 'eqqq.mi']) expect(withholdingRate(s, 'EUR')).toBe(0);
    expect(getTaxRate('VGWL.DE', 'EUR')).toBe(0.19);
    expect(getTaxRate('VGWL.DE', 'EUR', 'IKE')).toBe(0);
    const pit = computePit38([{ type: 'DIVIDEND', symbol: 'VGWL.DE', currency: 'EUR', price: 1000, qty: 1, date: '2026-06-10' }], {
      year: 2026, rates: { EUR: { '2026-06-09': 4 } }, withholding: t => withholdingRate(t.symbol, t.currency),
    });
    expect(pit.dividends.due).toBe(760);
  });

  it('fundusze z Niemiec, Holandii, USA i spółki bez zmian', () => {
    expect(withholdingRate('EXSA.DE', 'EUR')).toBeCloseTo(0.26375, 10);
    expect(withholdingRate('TDIV.AS', 'EUR')).toBe(0.15);
    expect(withholdingRate('SPY', 'USD')).toBe(0.15);
    expect(withholdingRate('SAP.DE', 'EUR')).toBeCloseTo(0.26375, 10);
  });

  it('zgodnie z numerami ISIN: 0% tylko dla Irlandii, Luksemburga i Jersey', () => {
    for (const [s, f] of Object.entries(facts)) {
      if (!f?.isin || !/\.(DE|AS)$/.test(s)) continue;
      expect([s, withholdingRate(s, 'EUR') === 0]).toEqual([s, ['IE', 'LU', 'JE'].includes(f.isin.slice(0, 2))]);
    }
  });
});
