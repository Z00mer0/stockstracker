import { expect, test, vi } from 'vitest';

const today = new Date().toISOString().slice(0, 10);
const ago = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const days = Array.from({ length: 1000 }, (_, i) => ago(1000 - i));
const usd = date => 3 + days.indexOf(date) / 1000;
const data = {
  portfolio: { holdings: [{ symbol: 'AAPL', qty: 10, currency: 'USD', avgPrice: 100 }] }, cash: {}, snapshots: {},
  transactions: [{ id: '1', type: 'BUY', symbol: 'AAPL', qty: 10, price: 100, currency: 'USD', date: days[0] }],
};

vi.mock('../hooks/useApi.js', () => ({ api: { get: async () => ({ data }) } }));
vi.mock('./chartSeries.js', () => ({ loadCloses: async () => ({ currency: 'USD', points: days.map(date => ({ date, price: 100 })) }) }));
// Późniejsze paczki odpowiadają szybciej, jak to w sieci bywa.
vi.mock('../hooks/useFxBreakdown.js', () => ({
  fetchFxRates: async (c, part) => { await new Promise(r => setTimeout(r, 60 - days.indexOf(part[0]) / 20)); return Object.fromEntries(part.map(d => [d, c === 'USD' ? usd(d) : 4])); },
}));

test('kursy walut z kilku równoległych paczek trafiają na swoje dni', async () => {
  const { rebuildHistory } = await import('./historyRebuild.js');
  let saved;
  await rebuildHistory('p', { fxRates: {}, rewritePortfolio: async (_, change) => { saved = change(data); return true; } });
  expect(saved.snapshotsRebuilt.length).toBeGreaterThan(650);
  expect(saved.snapshotsRebuilt.at(-1) < today).toBe(true);
  for (const d of saved.snapshotsRebuilt) expect(saved.snapshots[d]).toBeCloseTo(1000 * usd(d), 1);
});
