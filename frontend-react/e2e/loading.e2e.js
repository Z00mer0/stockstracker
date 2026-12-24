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

test('serwer się budzi: od razu dane z ostatniej wizyty, potem świeże', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }], cash: { PLN: 1000 } });
  await openApp(page, user, { portfolioId: p.id });
  const main = page.locator('main');
  await expect(main).toContainText(/7\s200\szł/);            // 100 × 62 + 1000
  // to, co w wydaniu zapisuje service worker (na serwerze testowym go nie ma)
  await page.evaluate(async id => {
    const c = await caches.open('api-last-known');
    for (const u of ['/api/portfolios', `/api/portfolios/${id}/data`]) await c.put(u, await fetch(u));
  }, p.id);
  // w międzyczasie na innym urządzeniu przybyło gotówki
  const data = await (await context.request.get(`/api/portfolios/${p.id}/data`)).json();
  expect((await context.request.post(`/api/portfolios/${p.id}/data`, { data: { ...data, _baseVersion: data._version, cash: { PLN: 3000 } } })).ok()).toBeTruthy();

  let release, posts = 0;
  const gate = new Promise(r => { release = r; });
  await context.route(new RegExp(`/api/(portfolios|portfolios/${p.id}/data)$`), async r => {
    if (r.request().method() === 'POST') { posts++; await r.continue(); return; }
    await gate; await r.continue().catch(() => {});
  });
  await page.reload();
  await expect(main).toContainText(/7\s200\szł/);
  await expect(page.getByRole('status').filter({ hasText: 'dane z ostatniej wizyty' })).toBeVisible();
  expect(posts, 'zapis zbudowany na starych danych').toBe(0);
  release();
  await expect(main).toContainText(/9\s200\szł/);
  await expect(page.getByRole('status').filter({ hasText: 'dane z ostatniej wizyty' })).toHaveCount(0);
});

test('chwilowe 503 przy pierwszym wczytaniu: samoczynne ponowienie', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }] });
  let n = 0;
  await context.route(new RegExp(`/api/portfolios/${p.id}/data$`), r => (r.request().method() === 'GET' && n++ < 2 ? r.fulfill({ status: 503, body: '' }) : r.continue()));
  await openApp(page, user, { portfolioId: p.id });
  await expect(page.locator('main')).toContainText(/6\s200\szł/, { timeout: 15_000 });
});

test('waluta bez kursu: pasek mówi, że sumy są błędne', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings, cash: { CAD: 100, PLN: 50 } });
  await openApp(page, user, { portfolioId: p.id });
  await expect(page.getByText(/^Brak kursu: CAD\./)).toBeVisible();
});

test('porównanie z indeksem: indeks z dywidendami, stary wybór przeniesiony', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings, snapshots: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [day(-i * 10 - 1), 9000 + i])) });
  await page.addInitScript(id => { if (!localStorage.getItem(`myfund_benchmark:${id}`)) localStorage.setItem(`myfund_benchmark:${id}`, '^GSPC'); }, p.id);
  const sp = page.waitForRequest(r => decodeURIComponent(r.url()).includes('symbol=^SP500TR'));
  await openApp(page, user, { portfolioId: p.id, path: '/history' });
  await sp;
  await expect(page.getByText('Ty vs S&P 500')).toBeVisible();
  await expect(page.getByText(/Indeksy giełdowe liczymy z dywidendami/)).toBeVisible();
  const vwce = page.waitForRequest(r => r.url().includes('symbol=VWCE.DE'));
  await page.getByRole('combobox').first().selectOption('VWCE.DE');
  await vwce;
  await expect(page.getByText('Ty vs VWCE (FTSE All-World)')).toBeVisible();
  await page.getByRole('combobox').first().selectOption('PL:MWIG40TR');
  await expect(page.getByText('Ty vs mWIG40')).toBeVisible();
});
