import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const ago = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const days = Array.from({ length: 100 }, (_, i) => ago(100 - i));
const buy = (symbol, x = {}) => ({ id: symbol, type: 'BUY', symbol, qty: 1, price: 100, currency: 'PLN', date: days[0], ...x });
const sell = symbol => ({ ...buy(symbol), id: `${symbol}s`, type: 'SELL', date: days[30] });
const data = {
  portfolio: { holdings: [{ symbol: 'PKO.WA', qty: 1, currency: 'PLN', avgPrice: 100 }] }, cash: {}, snapshots: {},
  transactions: [buy('PKO.WA'), buy('OLD'), sell('OLD'), buy('US100', { kind: 'cfd', fromClosedPosition: true })],
};
const loadCloses = vi.fn();
vi.mock('../hooks/useApi.js', () => ({ api: { get: async () => ({ data }) } }));
vi.mock('./chartSeries.js', () => ({ loadCloses: (...a) => loadCloses(...a) }));
vi.mock('../hooks/useFxBreakdown.js', () => ({ fetchFxRates: async (_, part) => Object.fromEntries(part.map(d => [d, 4])) }));
const { rebuildHistory } = await import('./historyRebuild.js');

const series = { currency: 'PLN', points: days.map(date => ({ date, price: 100 })) };
async function run() {
  let saved = null;
  const done = rebuildHistory('p', { fxRates: {}, rewritePortfolio: async (_, change) => { saved = change(data); return true; } }).then(() => 'ok', e => e.message);
  await vi.runAllTimersAsync();
  return { result: await done, saved };
}
beforeEach(() => { vi.useFakeTimers(); loadCloses.mockReset(); });
afterEach(() => vi.useRealTimers());

test('limit zapytań: czeka i ponawia; CFD nie jest pytane', async () => {
  let refused = 0;
  loadCloses.mockImplementation(async () => { if (refused++ < 2) throw Object.assign(new Error('HTTP 429'), { limited: true }); return series; });
  const { result, saved } = await run();
  expect(result).toBe('ok');
  expect(saved.snapshotsRebuilt.length).toBeGreaterThan(60);
  expect(loadCloses.mock.calls.map(c => c[0])).not.toContain('US100');
});

test('dawno sprzedana spółka bez odpowiedzi: wykres jest, spółka oznaczona jako przybliżona', async () => {
  loadCloses.mockImplementation(async s => { if (s === 'OLD') throw new Error('HTTP 502'); return series; });
  const { result, saved } = await run();
  expect([result, saved.historyMeta.approx]).toEqual(['ok', ['OLD']]);
});

test('brak kursów trzymanej spółki: błąd zamiast zmyślonego wykresu', async () => {
  loadCloses.mockImplementation(async s => { if (s === 'PKO.WA') throw new Error('HTTP 502'); return series; });
  const { result, saved } = await run();
  expect([result, saved]).toEqual(['HTTP 502', null]);
});
