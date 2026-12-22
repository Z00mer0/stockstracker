import { describe, it, expect } from 'vitest';
import { monthlyReport, monthBounds, shiftMonth, changePct, isPeriod, periodKind, periodOf, periodBounds, shiftPeriod } from './monthlyReport.js';

describe('monthBounds / shiftMonth', () => {
  it('granice miesiąca i przesunięcie', () => {
    expect(monthBounds('2026-02')).toEqual({ start: '2026-02-01', end: '2026-02-28', prevEnd: '2026-01-31' });
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
});

describe('monthlyReport', () => {
  const snapshots = [
    { date: '2026-09-28', total: 9000, capital: 9000 },
    { date: '2026-09-30', total: 10000, capital: 9000 },
    { date: '2026-10-15', total: 12500, capital: 11000 },
    { date: '2026-10-31', total: 12800, capital: 11000 },
    { date: '2026-11-03', total: 13000, capital: 11000 },
  ];
  const tx = [
    { type: 'CASH', price: 2000, currency: 'PLN', date: '2026-10-10' },
    { type: 'BUY', symbol: 'PKO.WA', qty: 10, price: 50, fee: 5, currency: 'PLN', date: '2026-10-11' },
    { type: 'SELL', symbol: 'PKO.WA', qty: 10, price: 60, fee: 5, currency: 'PLN', date: '2026-10-20', costBasis: 50.5 },
    { type: 'DIV', symbol: 'CDR.WA', qty: 10, price: 2, tax: 3.8, currency: 'PLN', date: '2026-10-25' },
    { type: 'BUY', symbol: 'AAPL', qty: 1, price: 200, currency: 'USD', date: '2026-11-02' },
  ];

  it('wynik bez wpłat, procent Dietza, aktywność miesiąca', () => {
    const r = monthlyReport({ snapshots, transactions: tx, month: '2026-10' });
    expect(r).toMatchObject({ startDate: '2026-09-30', endDate: '2026-10-31', partial: false, startValue: 10000, endValue: 12800, net: true, flows: 2000, result: 800, buys: 1, sells: 1 });
    // wpłata 2000 zł widoczna w zapisie z 15.10 pracowała 16 z 31 dni
    expect(r.pct).toBeCloseTo(800 / (10000 + 2000 * 16 / 31) * 100, 6);
    expect(r.dividends).toBeCloseTo(16.2, 6);
    expect(r.fees).toBeCloseTo(10, 6);
    expect(r.realized).toBeCloseTo(10 * (60 - 50.5) - 5, 6);
  });

  it('nowy portfel — start od pierwszego dnia z danymi; bez kapitału — sama zmiana wartości', () => {
    const r = monthlyReport({ snapshots: [{ date: '2026-10-05', total: 1000 }, { date: '2026-10-30', total: 1100 }], month: '2026-10' });
    expect(r).toMatchObject({ partial: true, net: false, result: 100 });
    expect(monthlyReport({ snapshots, month: '2026-08' })).toBeNull();
  });

  it('duża wpłata na początku roku nie zawyża procentu', () => {
    const r = monthlyReport({ snapshots: [
      { date: '2025-12-31', total: 10000, capital: 10000 },
      { date: '2026-01-02', total: 110000, capital: 110000 },
      { date: '2026-12-31', total: 120000, capital: 110000 },
    ], month: '2026' });
    expect(r.pct).toBeCloseTo(10000 / (10000 + 100000 * 363 / 365) * 100, 6); // ~9,1%, a nie 16,7%
  });

  it('changePct', () => {
    expect(changePct(100, 110)).toBeCloseTo(10, 6);
    expect(changePct(null, 110)).toBeNull();
  });
});

describe('okresy: kwartał i rok', () => {
  it('rozpoznaje i przesuwa okresy', () => {
    expect(['2026-11', '2026-Q4', '2026'].map(isPeriod)).toEqual([true, true, true]);
    expect(['2026-13', '2026-Q5', '26', ''].map(isPeriod)).toEqual([false, false, false, false]);
    expect(['2026-11', '2026-Q4', '2026'].map(periodKind)).toEqual(['month', 'quarter', 'year']);
    expect(periodOf('2026-11', 'quarter')).toBe('2026-Q4');
    expect(periodOf('2026-03', 'year')).toBe('2026');
    expect(shiftPeriod('2026-Q1', -1)).toBe('2025-Q4');
    expect(shiftPeriod('2026-Q4', 1)).toBe('2027-Q1');
    expect(shiftPeriod('2026', -1)).toBe('2025');
    expect(shiftPeriod('2026-01', -1)).toBe('2025-12');
  });
  it('granice kwartału i roku', () => {
    expect(periodBounds('2026-Q1')).toEqual({ start: '2026-01-01', end: '2026-03-31', prevEnd: '2025-12-31' });
    expect(periodBounds('2026-Q3')).toEqual({ start: '2026-07-01', end: '2026-09-30', prevEnd: '2026-06-30' });
    expect(periodBounds('2025')).toEqual({ start: '2025-01-01', end: '2025-12-31', prevEnd: '2024-12-31' });
    expect(periodBounds('2026-02')).toEqual(monthBounds('2026-02'));
  });
  it('raport kwartalny liczy wynik od końca poprzedniego kwartału', () => {
    const snapshots = [
      { date: '2026-06-30', total: 10000, capital: 9000 },
      { date: '2026-08-15', total: 12000, capital: 10000 },
      { date: '2026-09-30', total: 12500, capital: 10000 },
      { date: '2026-10-31', total: 99999, capital: 10000 },
    ];
    const transactions = [
      { type: 'BUY', date: '2026-07-10', qty: 1, price: 10, currency: 'PLN' },
      { type: 'BUY', date: '2026-10-10', qty: 1, price: 10, currency: 'PLN' },
    ];
    const r = monthlyReport({ snapshots, transactions, month: '2026-Q3' });
    expect(r).toMatchObject({ startDate: '2026-06-30', endDate: '2026-09-30', startValue: 10000, endValue: 12500, flows: 1000, result: 1500, buys: 1, partial: false });
    const y = monthlyReport({ snapshots, transactions, month: '2026' });
    expect(y).toMatchObject({ startDate: '2026-06-30', endDate: '2026-10-31', partial: true, buys: 2 });
  });
});
