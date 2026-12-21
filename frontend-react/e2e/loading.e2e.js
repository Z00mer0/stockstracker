import { test, expect, seedPortfolio, openApp, day } from './fixtures.js';

const holdings = [
  { symbol: 'AAPL', qty: 10, avgPrice: 150, currency: 'USD' },
  { symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' },
];

test('wolny serwer: ładowanie zamiast „brak danych”', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings, snapshots: Object.fromEntries([40, 30, 20, 10].map(d => [day(-d), 10000])) });
  await openApp(page, user, { portfolioId: p.id });
  let release;
  const gate = new Promise(r => { release = r; });
  await context.route(/\/api\/(portfolios\/[^/]+\/data|watchlist)(\?|$)/, async r => { await gate; await r.continue().catch(() => {}); });
  for (const [path, empty] of [['/ai', 'Brak spółek w portfelu'], ['/report', 'Brak danych za ten okres'], ['/watchlist', 'Nie obserwujesz jeszcze żadnej spółki']]) {
    await page.goto(path);
    await expect(page.locator('main .animate-pulse').first(), path).toBeVisible();
    await expect(page.getByText(empty), path).toHaveCount(0);
  }
  release();
  await expect(page.getByText('Nie obserwujesz jeszcze żadnej spółki')).toBeVisible();
});

test('sektory: Dashboard i Analiza biorą te same dane (profil spółki i skład ETF)', async ({ page, context, user }) => {
  await context.route(/\/api\/profiles/, r => r.fulfill({ json: { AAPL: { sector: 'Healthcare', industry: 'Biotechnology' }, 'PKO.WA': { sector: 'Financial Services', industry: 'Banks - Regional' } } }));
  await context.route(/\/api\/etf-holdings/, r => r.fulfill({ json: { 'PKO.WA': { name: 'X', holdings: [], sectors: { Energy: 0.5, Utilities: 0.5 } } } }));
  const p = await seedPortfolio(context.request, { holdings });
  await openApp(page, user, { portfolioId: p.id });
  // AAPL 10 × 200 × 3,6 = 7200 zł, PKO 6200 zł po połowie → 53,7% / 23,1% / 23,1%
  const legend = page.locator('.stack-legend').first();
  await expect(legend).toContainText('Ochrona zdrowia');
  await expect(legend).toContainText('53,7%');
  await expect(legend).toContainText('Energia');
  await expect(legend).toContainText('23,1%');
  await page.goto('/analysis?tab=allocation');
  const row = page.locator('tr', { hasText: 'Ochrona zdrowia' }).first();
  await expect(row).toContainText('53,7%');
  await expect(page.locator('tr', { hasText: 'Energia' }).first()).toContainText('23,1%');
});
