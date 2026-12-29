import { afterEach, describe, expect, it, vi } from 'vitest';
import { soldBeforeBought, symbolUnknown } from './tradeCheck.js';

const buy = { id: '1', type: 'BUY', symbol: 'PKO.WA', qty: 10, price: 50, currency: 'PLN', date: '2026-05-10' };
const sell = (qty, date) => ({ symbol: 'PKO.WA', qty, date });
afterEach(() => vi.unstubAllGlobals());

describe('soldBeforeBought', () => {
  it('sprzedaż sprzed zakupu', () => {
    expect(soldBeforeBought([buy], { qty: 10 }, sell(5, '2026-05-09'))).toBe(true);
    expect(soldBeforeBought([buy], { qty: 10 }, sell(5, '2026-05-10'))).toBe(false);
  });
  it('niepełna historia albo pozycja bez historii: bez ostrzeżenia', () => {
    expect(soldBeforeBought([buy], { qty: 30 }, sell(5, '2026-01-01'))).toBe(false);
    expect(soldBeforeBought([], { qty: 10 }, sell(5, '2026-01-01'))).toBe(false);
  });
});

it('symbolUnknown: tylko pewna odpowiedź „nie ma"', async () => {
  for (const [status, out] of [[404, true], [200, false], [502, false]]) {
    vi.stubGlobal('fetch', async () => ({ status }));
    expect(await symbolUnknown('ZZZZ9')).toBe(out);
  }
  vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
  expect(await symbolUnknown('ZZZZ9')).toBe(false);
});
