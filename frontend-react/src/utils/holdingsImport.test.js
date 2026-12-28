import { describe, it, expect } from 'vitest';
import { mergeBySymbol } from './holdingsImport.js';

describe('mergeBySymbol', () => {
  it('średnia ważona ilością', () => {
    const rows = [
      { symbol: 'AAPL', qty: 10, avgPrice: 100, currency: 'USD', date: '2024-01-01' },
      { symbol: 'AAPL', qty: 30, avgPrice: 140, currency: 'USD', date: '2024-01-01' },
    ];
    // (10·100 + 30·140) / 40 = 130
    expect(mergeBySymbol(rows)).toEqual([{ symbol: 'AAPL', qty: 40, avgPrice: 130, currency: 'USD', date: '2024-01-01' }]);
  });
});
