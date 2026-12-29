// CFD i opcje z importu: liczy się wynik zamknięcia, a nie kurs razy ilość.
import { describe, expect, it } from 'vitest';
import { attribution, sourceBreakdown } from './attribution.js';
import { cashflowPLN } from './fxHistory.js';
import { holdingsAt } from './investedAtDate.js';
import { sharesHeldBefore } from './missingDividends.js';
import { monthlyReport } from './monthlyReport.js';
import { picksVsIndex } from './picksVsIndex.js';
import { computePit38, pit38CSV, pit38RateDates } from './pit38.js';
import { positionStats } from './positionStats.js';
import { computeRealizedTrades, groupBySymbol } from './realizedPL.js';
import { last30Totals, txShown } from './transactions.js';
import { yearWrapped } from './yearWrapped.js';

const cfd = (id, symbol, open, close, qty, prices, pl, currency = 'PLN') => [
  { id: `${id}o`, type: 'BUY', kind: 'cfd', fromClosedPosition: true, symbol, qty, price: prices[0], date: open, currency },
  { id: `${id}c`, type: 'SELL', kind: 'cfd', fromClosedPosition: true, symbol, qty, price: prices[1], date: close, currency, overridePL: pl },
];
// Akcje ABC.WA: +200 zł. CFD na ABC.WA: −500 zł, kupione taniej i przed akcjami. Indeks: +100 zł.
const txs = [
  ...cfd('a', 'ABC.WA', '2025-01-02', '2025-06-10', 5, [50, 40], -500),
  { id: 'b1', type: 'BUY', symbol: 'ABC.WA', qty: 10, price: 100, date: '2025-02-03', currency: 'PLN' },
  { id: 's1', type: 'SELL', symbol: 'ABC.WA', qty: 10, price: 120, date: '2025-05-05', currency: 'PLN' },
  ...cfd('u', 'US100', '2025-07-01', '2025-07-02', 0.01, [21000, 21500], 100),
];

describe('PIT-38 z CFD', () => {
  it('strata na CFD obniża dochód z akcji, a zakup CFD nie jest kosztem akcji', () => {
    const { totals, rows } = computePit38(txs, { year: 2025 });
    expect(rows.find(r => r.id === 's1').gainPLN).toBe(200);
    expect(totals).toMatchObject({ revenue: 1300, cost: 1500, income: -200, cfd: -400, tax: 0 });
  });
  it('wynik w dolarach po kursie z dnia przed zamknięciem, w roku zamknięcia', () => {
    const list = cfd('x', 'US100', '2025-12-30', '2025-12-31', 0.1, [1, 2], 50, 'USD');
    expect([...pit38RateDates(list).USD]).toEqual(['2025-12-30']);
    expect(computePit38(list, { year: 2025, rates: { USD: { '2025-12-30': 4 } } }).totals.income).toBe(200);
    expect(computePit38(list, { year: 2026, rates: { USD: { '2025-12-30': 4 } } }).totals.income).toBe(0);
    expect(computePit38(list, { year: 2025, rates: {} }).totals.missingRates).toBe(1);
  });
  it('rok bez CFD nie pokazuje wiersza, a CSV je podpisuje', () => {
    expect(computePit38(txs.slice(2, 4), { year: 2025 }).totals.cfd).toBeNull();
    expect(pit38CSV(computePit38(txs, { year: 2025 }))).toContain('US100 (CFD)');
  });
});

describe('zamknięte pozycje z CFD', () => {
  it('CFD na akcje to osobny wiersz bez kosztu i procentu', () => {
    const rows = groupBySymbol(computeRealizedTrades(txs));
    expect(rows.map(g => [g.key, g.plPLN, g.pct])).toEqual([['ABC.WA', 200, 20], ['US100|cfd', 100, null], ['ABC.WA|cfd', -500, null]]);
    expect(rows[2]).toMatchObject({ avgCost: null, avgSell: null });
  });
  it('wynik w walucie po kursie z dnia zamknięcia', () => {
    const list = cfd('x', 'US100', '2025-03-03', '2025-03-04', 0.1, [1, 2], 50, 'USD');
    expect(computeRealizedTrades(list, { USD: 3 }, { USD: { '2025-03-04': 4 } })[0].plPLN).toBe(200);
    expect(computeRealizedTrades(list, { USD: 3 })[0].plPLN).toBe(150);
  });
});

describe('CFD poza spółkami', () => {
  it('nie zmienia posiadanych akcji ani ich historii', () => {
    const open = txs.filter(t => t.id !== 's1');
    expect(holdingsAt(open).get('ABC.WA')).toMatchObject({ qty: 10, avg: 100 });
    expect(holdingsAt(open).has('US100')).toBe(false);
    expect(positionStats(open, 'ABC.WA')).toMatchObject({ since: '2025-02-03', trades: [{ qty: 10 }] });
    expect(sharesHeldBefore(open, 'ABC.WA', '2025-01-20')).toBe(0);
  });
  it('nie wchodzi do przepływów ani sum kupna i sprzedaży', () => {
    expect(cashflowPLN(txs[1])).toBe(0);
    expect(last30Totals(txs, {}, 'PLN', new Date('2025-07-10'))).toEqual({ buy: 0, sell: 0, div: 0, cash: 0 });
    expect(txs.slice(0, 3).map(txShown)).toEqual([null, -500, 1000]);
  });
  it('nie jest spółką w porównaniu z indeksem ani nową spółką roku', () => {
    const index = [{ date: '2025-01-01', price: 100 }, { date: '2025-12-31', price: 100 }];
    const { rows, skipped } = picksVsIndex({ transactions: txs, indexes: { WIG: index, SPX: index } });
    expect(rows.map(r => [r.symbol, r.actual])).toEqual([['ABC.WA', 200]]);
    expect(skipped).toEqual([]);
    expect(yearWrapped({ transactions: txs, year: 2025 }).newCompanies).toEqual(['ABC.WA']);
  });
  it('raport liczy kupna bez CFD, a wynik razem z nim', () => {
    const snapshots = [{ date: '2025-01-01', total: 1000, capital: 1000 }, { date: '2025-12-31', total: 800, capital: 1000 }];
    expect(monthlyReport({ snapshots, transactions: txs, month: '2025' })).toMatchObject({ buys: 1, sells: 1, realized: -200 });
  });
  it('„Skąd wynik": osobny wiersz i źródło, suma bez zmian', () => {
    const a = attribution([], txs), s = sourceBreakdown([], txs);
    expect(a.positions.map(r => [r.key, r.total])).toEqual([['ABC', 200], ['US100|cfd', 100], ['ABC.WA|cfd', -500]]);
    expect(a.sectors.find(x => x.sector === 'cfd').total).toBe(-400);
    expect(s.parts.find(p => p.key === 'cfd').total).toBe(-400);
    expect(s.total).toBeCloseTo(a.total);
    // Odsetki i opłaty rachunku wchodzą do sumy, ale nie do żadnej spółki.
    const more = [...txs, { type: 'CASH', kind: 'interest', price: 30, date: '2025-08-01', currency: 'PLN' }];
    expect(attribution([], more)).toMatchObject({ interest: 30, total: a.total + 30 });
    expect(sourceBreakdown([], more).total).toBeCloseTo(a.total + 30);
  });
});
