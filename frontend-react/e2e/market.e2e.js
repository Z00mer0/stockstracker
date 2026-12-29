import { test, expect, openApp, seedPortfolio } from './fixtures.js';

// Podsumowanie sesji: dotknięcie indeksu albo spółki otwiera wykres dnia.
const row = (symbol, name, changePct) => ({ symbol, name, price: 100, changePct, turnover: 1e9 });
const summary = market => ({
  market, name: market === 'us' ? 'USA' : 'GPW', date: '2026-12-23', closed: true, currency: market === 'us' ? 'USD' : 'PLN',
  headline: market === 'us' ? 'S&P 500' : 'WIG20',
  indices: market === 'us' ? [{ name: 'S&P 500', symbol: '^GSPC', value: 7374, changePct: 0.4, spark: [1, 2, 3] }]
    : [{ name: 'WIG20', symbol: 'WIG20.WA', value: 4116, changePct: 1, spark: [1, 2, 3] }],
  breadth: { up: 3, down: 1, flat: 0, total: 4 }, turnover: 1e9, volume: 1e7,
  gainers: [market === 'us' ? row('NVDA', 'NVIDIA', 3) : row('PKO', 'PKO BP', 2)], losers: [], active: [],
  universe: { label: 'S&P 500', size: 4, priced: 4 }, asOf: 1797984000,
});

test('podsumowanie sesji: wykres po dotknięciu', async ({ page, context, user }) => {
  await context.route(/\/api\/market-summary/, route => route.fulfill({ json: summary(new URL(route.request().url()).searchParams.get('market')) }));
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'AAPL', qty: 1, avgPrice: 100, currency: 'USD' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/market/us' });
  const dialog = page.getByRole('dialog');
  const chart = dialog.locator('svg[role="img"]');

  await page.getByRole('button', { name: /NVDA/ }).click();
  await expect(dialog).toContainText('NVIDIA');
  await expect(chart).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-stock.png` });
  await expect(dialog.getByRole('tab').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Indeks: sam wykres, bez zakładek ze sprawozdaniami
  await page.getByRole('button', { name: /S&P 500/ }).last().click();
  await expect(dialog).toContainText('S&P 500');
  await expect(chart).toBeVisible();
  await expect(dialog.getByRole('tab')).toHaveCount(0);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-index.png` });
  await page.keyboard.press('Escape');

  // Polski indeks: historia idzie z Bankiera
  await page.getByRole('radio', { name: /GPW/ }).or(page.getByRole('button', { name: /🇵🇱 GPW/ })).first().click();
  const history = page.waitForRequest(/bench-pl\?s=WIG20/);
  await page.getByRole('button', { name: /WIG20/ }).last().click();
  await history;
  await dialog.getByRole('radio', { name: '3M' }).or(dialog.getByRole('button', { name: '3M' })).first().click();
  await expect(chart).toBeVisible();
});

test('podsumowanie sesji: indeks bez kursu to kreska, nie błąd strony', async ({ page, context, user }) => {
  const s = summary('gpw');
  s.indices[0] = { ...s.indices[0], value: null, changePct: null, spark: [] };
  await context.route(/\/api\/market-summary/, route => route.fulfill({ json: s }));
  await openApp(page, user, { path: '/market' });
  await expect(page.getByRole('button', { name: /WIG20/ }).first()).toContainText('—');
  await expect(page.getByRole('button', { name: /PKO/ })).toBeVisible();
});
