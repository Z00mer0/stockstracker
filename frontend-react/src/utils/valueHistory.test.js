import { it, expect } from 'vitest';
import { valueHistory, rowsInRange } from './valueHistory.js';

const base = { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }], cash: { PLN: 100 }, cashPLN: 100, transactions: [], fxRates: { PLN: 1 }, invested: 500, today: '2026-12-22' };
const snap = (date, total, capital = 600) => ({ date, total, invested: 500, capital, capitalNative: { PLN: capital } });

it('„Wszystkie”: niepełny zapis z dziś zastępuje wartość na żywo', () => {
  const snapshots = [snap('2026-12-20', 19000), snap('2026-12-21', 19900), snap('2026-12-22', 14818)];
  expect(valueHistory({ ...base, snapshots, total: 19500, aggregate: true }).at(-1)).toMatchObject({ date: '2026-12-22', total: 19500 });
  expect(valueHistory({ ...base, snapshots, total: 19500, aggregate: false }).at(-1).total).toBe(14818);
  expect(valueHistory({ ...base, snapshots, total: null, aggregate: true })).toHaveLength(3);
});
it('brak zapisu z dziś — dochodzi punkt na żywo; linia przerywana to wpłaty', () => {
  const rows = rowsInRange(valueHistory({ ...base, snapshots: [snap('2026-12-21', 700)], total: 720 }), 'MAX');
  expect(rows.map(r => [r.total, r.invested])).toEqual([[700, 600], [720, 600]]);
});
it('za krótki okres — ostatni zapis sprzed niego jako początek', () => {
  expect(rowsInRange([snap('2020-01-01', 1), snap('2020-01-02', 2), snap(new Date().toISOString().slice(0, 10), 3)], '1T').map(r => r.total)).toEqual([2, 3]);
});
