import { describe, expect, it } from 'vitest';
import { describeEdit, describeItem } from './changeLog.js';

const t = k => k;
const plain = s => s.replace(/\s/g, ' ');

describe('describeItem', () => {
  it('transakcja, wpłata, obligacje', () => {
    expect(plain(describeItem({ kind: 'tx', item: { type: 'DIVIDEND', symbol: 'PKO.WA', price: 5.4, currency: 'PLN', date: '2026-08-01' } }, t, 'pl-PL'))).toBe('type_div PKO.WA · 5,40 PLN · 01.08.2026');
    expect(plain(describeItem({ kind: 'tx', item: { type: 'CASH', price: 1000, currency: 'PLN' } }, t, 'pl-PL'))).toBe('type_cash · 1000 PLN');
    expect(plain(describeItem({ kind: 'bond', item: { name: 'EDO0136', count: 5 } }, t, 'pl-PL'))).toBe('EDO0136 · 5 chg_pcs');
  });

  it('usunięta pozycja bez liczb nie wypisuje NaN', () => {
    expect(describeItem({ kind: 'holding', item: { symbol: 'X' } }, t, 'pl-PL')).toBe('X');
  });
});

it('describeEdit pokazuje przed i po', () => {
  expect(describeEdit({ item: { price: 55, date: '2026-02-03' }, was: { price: 50, date: '2026-02-01', note: 'x' } }, t, 'pl-PL'))
    .toBe('price_label: 50 → 55, col_date: 01.02.2026 → 03.02.2026, col_note: x → —');
});
