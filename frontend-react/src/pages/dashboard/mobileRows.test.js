import { describe, it, expect } from 'vitest';
import { topRows, daysUntil } from './mobileRows.js';

const P = [
  { symbol: 'A', dailyChg: 0.5, plPLN: 100, valuePLN: 10 },
  { symbol: 'B', dailyChg: -3, plPLN: null, valuePLN: 20 },
  { symbol: 'C', dailyChg: null, plPLN: -900, valuePLN: 30 },
  { symbol: 'D', dailyChg: null, plPLN: 500, valuePLN: 40 },
];
const names = (v, n = 9) => topRows(P, v, n).map(p => p.symbol).join('');

describe('topRows', () => {
  it('największy ruch bez względu na znak; brak danych na końcu według wartości', () => {
    expect(names('today')).toBe('BADC');
    expect(names('gain')).toBe('CDAB');
    expect(names('gain', 2)).toBe('CD');
  });
});

it('daysUntil przez zmianę czasu', () => {
  expect(daysUntil('2027-03-29', '2027-03-26')).toBe(3);
  expect(daysUntil('2026-12-21', '2026-12-21')).toBe(0);
});
