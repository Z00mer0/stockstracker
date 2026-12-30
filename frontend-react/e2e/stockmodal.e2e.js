// Okno spółki i wyszukiwarka: waluta z notowania, spóźnione odpowiedzi, waluta bez kursu.
import { test, expect, openApp, closeOverlays, seedPortfolio, chart } from './fixtures.js';

const holdings = [{ symbol: 'PKO.WA', qty: 10, avgPrice: 41, currency: 'PLN' }, { symbol: 'AAPL', qty: 3, avgPrice: 151, currency: 'USD' }];
const wait = ms => new Promise(f => setTimeout(f, ms));
// Własne odpowiedzi wykresu: make({ symbol, interval }) → [kurs, opóźnienie w ms] albo null (zwykła atrapa).
const charts = (context, make) => context.route(/\/api\/(proxy|bench-pl)\?/, async r => {
  const url = decodeURIComponent(decodeURIComponent(r.request().url()));
  const m = url.match(/chart\/([^?&/]+)\?interval=(\w+)/);
  const got = make({ symbol: m?.[1] ?? 'WIG20', interval: m?.[2] });
  if (!got) return r.fallback();
  await wait(got.delay ?? 0);
  const c = chart(m?.[1] ?? 'WIG'), res = c.chart.result[0], q = res.indicators.quote[0];
  if (got.currency) res.meta.currency = got.currency;
  if (got.shape) q.close = q.close.map((_, i) => got.shape(i));
  return r.fulfill({ json: c });
});
const line = d => d.locator('svg[role="img"]').first().evaluate(s => [...s.querySelectorAll('path')].map(p => p.getAttribute('d')).join('|'));
async function openAapl(page) {
  await page.goto('/'); await closeOverlays(page);
  await page.getByRole('button', { name: /^AAPL: dziś/ }).click();
  const d = page.getByRole('dialog');
  await expect(d.locator('svg[role="img"]').first()).toBeVisible();
  return d;
}

test('spółka z Europy z wyszukiwarki ma cenę w swojej walucie', async ({ page, context, user }) => {
  await context.route(/\/api\/search\?/, r => r.fulfill({ json: { results: [{ symbol: 'SAP.DE', name: 'SAP SE', exchange: 'XETRA' }] } }));
  await charts(context, ({ symbol }) => (symbol === 'SAP.DE' ? { currency: 'EUR' } : null));
  await seedPortfolio(context.request, { holdings });
  await openApp(page, user);
  const dialog = page.getByRole('dialog');
  await page.evaluate(() => window.dispatchEvent(new Event('myfund-open-palette')));
  await dialog.getByRole('combobox').fill('SAP');
  await page.getByRole('option', { name: /SAP\.DE/ }).click();
  await expect(dialog).toContainText(/\d EUR/);
  await page.keyboard.press('Escape');
  await page.locator('header input').first().fill('SAP');
  await page.locator('header').getByText('SAP.DE').first().click();
  await expect(dialog).toContainText(/\d EUR/);
});

test('spóźniona odpowiedź nie podmienia wykresu', async ({ page, context, user }) => {
  await charts(context, ({ symbol, interval }) => (symbol === '^GSPC' ? { delay: 1500, shape: i => 6000 - i }
    : interval === '5m' ? { delay: 1500, shape: () => 111 } : interval === '30m' ? { shape: i => 300 + i } : null));
  await seedPortfolio(context.request, { holdings });
  await openApp(page, user);
  const d = await openAapl(page), pick = name => d.getByText(name, { exact: true }).first().click();
  // Indeks: S&P 500 odpowiada później niż wybrany po nim WIG20
  await wait(1000);      // wykres ma się dorysować, zanim go zapamiętamy
  const plain = await line(d);
  await pick('WIG20'); await expect.poll(() => line(d)).not.toBe(plain); await wait(1000);
  const wig = await line(d);
  await pick('Brak'); await pick('S&P 500'); await pick('WIG20');
  await expect.poll(() => line(d)).toBe(wig);
  await wait(2000); expect(await line(d)).toBe(wig);
  // Zakres: 1D odpowiada później niż wybrany po nim tydzień
  await pick('Brak'); await pick('1T'); await pick('Po godzinach'); await wait(500);
  const week = await line(d);
  await pick('1D'); await pick('1T'); await wait(2000);
  expect(await line(d)).toBe(week);
});

test('podpowiedzi symbolu: spóźniona odpowiedź na krótszą frazę nie wraca', async ({ page, context, user }) => {
  await context.route(/\/api\/search\?/, async r => {
    const short = new URL(r.request().url()).searchParams.get('q').length === 2;
    if (short) await wait(1500);
    return r.fulfill({ json: { results: [short ? { symbol: 'MSTR', name: 'Strategy' } : { symbol: 'MSFT', name: 'Microsoft' }] } });
  });
  const p = await seedPortfolio(context.request, { holdings });
  await openApp(page, user, { path: '/transactions', portfolioId: p.id });
  // Wyszukiwarka w nagłówku
  const search = page.locator('header input').first();
  await search.fill('MS'); await wait(500); await search.fill('MSFT');
  await expect(page.locator('header').getByText('Microsoft')).toBeVisible();
  await wait(1800);
  await expect(page.locator('header').getByText('Strategy')).toHaveCount(0);
  await search.fill(''); await page.keyboard.press('Escape');
  // Pole symbolu w oknie transakcji
  await page.locator('main').getByRole('button', { name: 'Dodaj', exact: true }).click();
  const input = page.getByRole('dialog').getByRole('combobox').first();
  await input.fill('MS'); await wait(450); await input.fill('MSFT');
  await expect(page.getByRole('option', { name: /MSFT/ })).toBeVisible();
  await wait(1800);
  await expect(page.getByRole('option', { name: /MSFT/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /MSTR/ })).toHaveCount(0);
});

test('waluta bez kursu nie wchodzi do sum', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [holdings[0], { symbol: '2330.TW', qty: 1000, avgPrice: 900, currency: 'TWD' }], cash: { TWD: 50000 } });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  await expect(page.getByText('Brak kursu: TWD. Kwot w tej walucie nie wliczamy do sum.')).toBeVisible();
  await expect(page.locator('main')).toContainText('620,00 zł');            // tylko 10 × 62 zł z PKO
  await expect(page.locator('main')).not.toContainText(/NaN|Infinity|∞/);
  await page.goto('/'); await closeOverlays(page);
  await expect(page.locator('main')).toContainText(/620/);
  await expect(page.locator('main')).not.toContainText(/NaN|Infinity|∞/);
});

test('wskaźniki: wyjaśnienia i założenia wyceny rozwijają się po dotknięciu', async ({ page, context, user }) => {
  await context.route(/\/api\/financials\/keystats/, r => r.fulfill({ json: {
    currency: 'PLN', asOf: '2026-09-30', sharesOutstanding: 1160942049, ttmRevenue: 304.51e9, ttmNetIncome: 16.145e9, equity: 148.09e9, totalAssets: 296e9,
    revenueGrowthYoY: 0.125, financial: false, avgNetIncome: 10.23e9, avgFcf: 12.15e9, bookPerShare: 127.56,
    dcfFairValue: 60, dcfLow: 53, dcfHigh: 70, dcfBasis: 'fcf', dcfGrowth: 0 } }));
  await seedPortfolio(context.request, { holdings });
  await openApp(page, user);
  const d = await openAapl(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await d.getByRole('tab', { name: 'Wskaźniki' }).click();
  const eps = d.getByRole('button', { name: 'EPS (TTM)' });
  await eps.click();
  await expect(d).toContainText('Dla tej spółki: zysk netto 16,15 mld ÷ liczba akcji 1,16 mld.');
  await eps.click();
  await expect(d).not.toContainText('Dla tej spółki:');
  await d.getByRole('button', { name: /Skąd ta wycena/ }).click();
  await expect(d).toContainText('Bierzemy środek: 11,19 mld, czyli 9,64 PLN na akcję');
  await expect(d).toContainText('w pierwszym roku 0,0%');
  await expect(d).not.toContainText(/\{[a-z]+\}|ks_/);
  if (process.env.SHOT) await d.getByRole('button', { name: /Skąd ta wycena/ }).evaluate(e => e.scrollIntoView({ block: 'center' })).then(() => page.screenshot({ path: process.env.SHOT }));
});

test('bank: zamiast wyceny DCF wyjaśnienie, dlaczego jej nie ma', async ({ page, context, user }) => {
  await context.route(/\/api\/financials\/keystats/, r => r.fulfill({ json: {
    currency: 'PLN', asOf: '2026-09-30', sharesOutstanding: 1.25e9, ttmRevenue: 35e9, ttmNetIncome: 10.938e9, equity: 57.149e9, totalAssets: 560e9,
    financial: true, bookPerShare: 45.72, dcfFairValue: null } }));
  await seedPortfolio(context.request, { holdings });
  await openApp(page, user);
  const d = await openAapl(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await d.getByRole('tab', { name: 'Wskaźniki' }).click();
  await expect(d.getByText(/nie pokazujemy wyceny DCF/)).toBeVisible();
  for (const label of ['C/Z (TTM)', 'C/WK (P/B)', 'ROE']) await expect(d.getByText(label, { exact: true }).first()).toBeVisible();
  await expect(d).toContainText('19,14%');
  await expect(d.getByRole('button', { name: /Skąd ta wycena/ })).toHaveCount(0);
  if (process.env.SHOT_BANK) await d.getByText(/nie pokazujemy wyceny DCF/).evaluate(e => e.scrollIntoView({ block: 'center' })).then(() => page.screenshot({ path: process.env.SHOT_BANK }));
  await d.getByRole('tab', { name: 'AI' }).click();
  await expect(d.getByRole('tabpanel', { name: 'AI' })).toContainText('nie pokazujemy wyceny DCF');
});
