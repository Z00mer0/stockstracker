import { describe, expect, it } from 'vitest';
import { closes } from '../../../api/bench-pl.js';

describe('notowania polskich indeksów z Bankiera', () => {
  it('bierze zamknięcie sesji, nie otwarcie', () => {
    const rows = [[1797984000000, 4085.0, 4122.48, 4081.7, 4116.81], [1797897600000, 4071.3, 4105.26, 4055.21, 4076.05]];
    expect(closes(rows)).toEqual([{ date: '2026-12-22', price: 4076.05 }, { date: '2026-12-23', price: 4116.81 }]);
  });
  it('pomija puste notowania', () => expect(closes([[1797984000000, 0, 0, 0, 0]])).toEqual([]));
});
