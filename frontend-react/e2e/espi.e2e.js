// Komunikaty ESPI: spółki z portfela, dociąganie streszczeń, filtry, cały rynek.
import { test, expect, openApp, seedPortfolio } from './fixtures.js';

const row = (id, over) => ({ id, symbol: 'SNT.WA', company: 'SYNEKTIK', at: '2026-12-22T23:10:28+01:00', system: 'ESPI', number: '2025', title: '', period: null, consolidated: null, span: null,
  category: 'other', figures: [], key: [], files: [], summary: null, sentiment: null, loaded: false, url: `https://www.gpw.pl/komunikat?geru_id=${id}`, ...over });
const annual = row(503140, { period: 'annual', consolidated: true, span: ['2025-10-01', '2026-09-30'], category: 'results', loaded: true, sentiment: 'positive', files: ['raport.xhtml'],
  summary: 'Przychody wzrosły o 31,9% do 898,7 mln zł. Zysk netto podbiło jednorazowe wydzielenie.',
  key: [{ key: 'revenue', now: 898713810, prev: 681598580 }, { key: 'net', now: 415055920, prev: 102927870 }, { key: 'netContinuing', now: 166593820, prev: 126019160 }],
  figures: [{ label: 'Przychód razem', now: 898713810, prev: 681598580, perShare: false }, { label: 'Zysk (strata) na jedną akcję', now: 48.66, prev: 12.07, perShare: true }] });
const deal = row(501854, { at: '2026-12-03T10:00:56+01:00', number: '55/2026', title: 'Zawarcie istotnej umowy sprzedaży', category: 'contracts' });

test('Komunikaty ESPI: raport roczny z liczbami, streszczenia dochodzą, filtry i cały rynek', async ({ page, context, user }) => {
  const asked = [];
  let written = false, extra = [];
  await context.route(/\/api\/reports(\/item)?(\?|$)/, route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/item')) return route.fulfill({ json: { ...deal, id: 9, symbol: null, company: 'UNIBEP', loaded: true, summary: 'Umowa na 12 mln zł.', sentiment: 'positive' } });
    const symbols = url.searchParams.get('symbols');
    asked.push(symbols);
    if (!symbols) return route.fulfill({ json: { items: [{ ...deal, id: 9, symbol: null, company: 'UNIBEP' }], missing: [], pending: false } });
    return route.fulfill({ json: { items: [...extra, written ? annual : row(503140), deal], missing: ['XYZ.WA'], pending: !written } });
  });
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'SNT.WA', qty: 10, avgPrice: 200, currency: 'PLN' }, { symbol: 'XYZ.WA', qty: 1, avgPrice: 2, currency: 'PLN' }, { symbol: 'AAPL', qty: 1, avgPrice: 100, currency: 'USD' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/espi' });
  const cards = page.locator('main article');
  await expect(cards).toHaveCount(2);
  expect(asked[0]).toBe('SNT.WA,XYZ.WA');      // tylko spółki z GPW
  await expect(cards.first()).toContainText('Raport okresowy');
  await expect(page.locator('main')).toContainText('nie ma ich na głównym rynku GPW): XYZ');

  written = true;
  await expect(cards.first()).toContainText('Raport roczny', { timeout: 20_000 });
  await expect(cards.first()).toContainText('Cała grupa (skonsolidowany) · 01.10.2025 – 30.09.2026');
  await expect(cards.first()).toContainText(/898,7\smln\szł\+31,9%/);
  await expect(cards.first()).toContainText(/działalności kontynuowanej166,6\smln\szł\+32,2%/);
  await cards.first().getByRole('button', { name: 'Dane z raportu (2)' }).click();
  await expect(cards.first().getByRole('row', { name: /na jedną akcję/ })).toContainText('48,66 zł');
  await expect(cards.first().getByRole('link', { name: 'Oryginał na gpw.pl' })).toHaveAttribute('href', 'https://www.gpw.pl/komunikat?geru_id=503140');

  extra = [row(503200, { number: '57/2026', title: 'Nowy komunikat' })];
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(cards.first()).toContainText('Nowy komunikat');                            // sam, bez „Odśwież”

  await page.getByLabel('Kategoria').selectOption('contracts');
  await expect(cards).toHaveCount(1);
  await page.getByLabel('Kategoria').selectOption('');

  await page.getByRole('button', { name: 'Cały rynek' }).click();
  await expect(cards).toHaveCount(1);
  await cards.first().getByRole('button', { name: 'Streść' }).click();
  await expect(cards.first()).toContainText('Umowa na 12 mln zł.');
});

test('Start: karta z komunikatami z dziś i wczoraj, bez nowych nie ma karty; wyłącznik powiadomień', async ({ page, context, user }) => {
  let items = [];
  await context.route(/\/api\/reports\?/, route => {
    expect(new URL(route.request().url()).searchParams.get('recent')).toBe('1');
    return route.fulfill({ json: { items, missing: [], pending: false } });
  });
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'SNT.WA', qty: 10, avgPrice: 200, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  const card = page.locator('main section, main .card', { hasText: 'Komunikaty ESPI' }).first();
  await expect(page.locator('main')).toContainText('SNT');
  await expect(page.locator('main')).not.toContainText('Komunikaty ESPI');

  items = [{ ...annual, at: new Date().toISOString() }, { ...deal, at: new Date(Date.now() - 864e5).toISOString() }];
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));      // powrót do apki
  await expect(card).toContainText(/Raport roczny.*SNT · dziś/s);
  await expect(card).toContainText(/Zawarcie istotnej umowy sprzedaży.*SNT · wczoraj/s);

  await page.evaluate(() => localStorage.setItem('myfund_settings_section', 'notifications'));
  await page.goto('/settings');
  await page.getByText(/^Nowe komunikaty ESPI Twoich spółek/).locator('xpath=ancestor::*[.//button][1]').getByRole('button').click();
  await expect.poll(async () => (await (await context.request.get('/api/portfolio-alert')).json()).espi).toBe(false);
});
