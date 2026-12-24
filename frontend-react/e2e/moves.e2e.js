// Duże ruchy z menu (bez linku z powiadomienia) i wiadomości spółek.
import { test, expect, seedPortfolio, openApp } from './fixtures.js';

const holding = symbol => ({ symbol, qty: 1, avgPrice: 100, currency: symbol.endsWith('.WA') ? 'PLN' : 'USD' });
// Notowania z podaną zmianą dnia; bez wpisu — sprzed tygodnia, czyli nie z dzisiejszej sesji.
const quotes = (context, changes) => context.route(/\/api\/quotes(\?|$)/, r => {
  const syms = (new URL(r.request().url()).searchParams.get('symbols') || '').split(',').filter(Boolean);
  const now = Math.floor(Date.now() / 1000);
  const quote = s => ({ symbol: s, regularMarketPrice: 100, currency: s.endsWith('.WA') ? 'PLN' : 'USD', regularMarketChangePercent: changes[s] ?? 9, regularMarketTime: s in changes ? now : now - 7 * 86400, exchangeTimezoneName: 'Europe/Warsaw' });
  return new URL(r.request().url()).searchParams.get('format') === 'map'
    ? r.fulfill({ json: { quotes: Object.fromEntries(syms.map(s => [s, { quote: quote(s) }])) } })
    : r.fulfill({ json: { quoteResponse: { result: syms.map(quote) } } });
});

test('duże ruchy z menu: bieżące zmiany portfela i obserwowanych', async ({ page, context, user }) => {
  await quotes(context, { 'PKO.WA': 6.5, 'CDR.WA': -7.2, 'KGH.WA': 1.1 });
  await seedPortfolio(context.request, { holdings: ['PKO.WA', 'KGH.WA', 'AAPL'].map(holding) });
  await context.request.post('/api/watchlist', { data: [{ id: 'w1', symbol: 'CDR.WA', alerts: [] }] });
  await openApp(page, user, { path: '/moves' });
  await expect(page.getByText('1 rośnie · 1 spada')).toBeVisible();
  const main = page.locator('main');
  await expect(main.getByRole('button', { name: /PKO\.WA/ })).toContainText('6,5');
  await expect(main.getByRole('button', { name: /CDR\.WA/ })).toContainText('7,2');
  await expect(main.getByRole('button', { name: /KGH\.WA|AAPL/ })).toHaveCount(0);
});

test('duże ruchy: bez ruchu od progu największe zmiany dnia, bez sesji — komunikat', async ({ page, context, user }) => {
  const changes = { 'PKO.WA': 1.5, 'CDR.WA': -2.2 };
  await quotes(context, changes);
  await seedPortfolio(context.request, { holdings: ['PKO.WA', 'CDR.WA'].map(holding) });
  await openApp(page, user, { path: '/moves' });
  await expect(page.getByText('Żadna spółka nie zmieniła się dziś o 5% lub więcej')).toBeVisible();
  await expect(page.locator('main').getByRole('button', { name: /PKO\.WA/ })).toBeVisible();
  for (const k of Object.keys(changes)) delete changes[k];
  await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('portfolio_metrics_cache')).forEach(k => localStorage.removeItem(k)));
  await page.reload();
  await expect(page.getByText('Dziś nie ma jeszcze notowań Twoich spółek')).toBeVisible();
});

test('wiadomości: raport ESPI obok newsa, pusta lista mówi, czego szukamy', async ({ page, context, user }) => {
  let items = [{ symbol: 'PKO.WA', title: 'Umowa kredytowa', summary: 'PKO udzielił kredytu 500 mln zł.', sentiment: 'positive', source: 'ESPI', url: 'https://www.gpw.pl/komunikat?geru_id=1', publishedAt: '2026-12-23T09:00:00+00:00' }];
  await context.route(/\/api\/newsfeed/, r => r.fulfill({ json: { items, generatedAt: '2026-12-24T16:00:00+00:00' } }));
  await seedPortfolio(context.request, { holdings: [holding('PKO.WA')] });
  await openApp(page, user, { path: '/news' });
  await expect(page.getByText('PKO udzielił kredytu 500 mln zł.')).toBeVisible();
  items = [];
  await page.getByRole('button', { name: 'Odśwież', exact: true }).click();
  await expect(page.getByText(/raportów ESPI z ostatnich 30 dni/)).toBeVisible();
});
