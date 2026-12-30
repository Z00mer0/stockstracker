import { expect, it } from 'vitest';
import { pnlBarRows } from './pnlBarRows.js';

// Kolejność według kwoty (pl) i według procentu (pct) jest tu odwrotna.
const rows = Array.from({ length: 12 }, (_, i) => ({ symbol: `S${i}`, pl: i * 100, pct: -i }));

it('5 najlepszych i 5 najgorszych według wybranej miary', () => {
  expect(pnlBarRows(rows, 'pl').map(r => r.symbol)).toEqual(['S11', 'S10', 'S9', 'S8', 'S7', 'S4', 'S3', 'S2', 'S1', 'S0']);
  expect(pnlBarRows(rows, 'pct').map(r => r.symbol)).toEqual(['S0', 'S1', 'S2', 'S3', 'S4', 'S7', 'S8', 'S9', 'S10', 'S11']);
});

it('pomija pozycje bez procentu (koszt zero)', () => {
  expect(pnlBarRows([{ symbol: 'A', pl: 5, pct: null }, { symbol: 'B', pl: 1, pct: 2 }], 'pct').map(r => r.symbol)).toEqual(['B']);
});
