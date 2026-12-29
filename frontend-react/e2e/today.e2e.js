// Strona „Dziś”: z czego wziął się wynik dnia, możliwe powody, nowości od ostatniej wizyty i najbliższe dni.
import { test, expect, seedPortfolio, openApp, quote, day } from './fixtures.js';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const CHG = { 'PKO.WA': 5, 'CDR.WA': -4, AAPL: 1, MSFT: -6 };
const ago = min => new Date(Date.now() - min * 60000).toISOString();

async function mockToday(context, chg = CHG) {
  await context.route(/\/api\/quotes\?/, r => {
    const syms = new URL(r.request().url()).searchParams.get('symbols').split(',');
    const list = syms.map(s => ({ symbol: s, ...quote(s), regularMarketChangePercent: chg[s] ?? 0 }));
    return r.fulfill({ json: r.request().url().includes('format=map') ? { quotes: Object.fromEntries(list.map(q => [q.symbol, { quote: q }])) } : { quoteResponse: { result: list } } });
  });
  await context.route(/\/api\/reports\?/, r => r.fulfill({ json: { items: [{ id: 1, symbol: 'PKO.WA', company: 'PKO', at: ago(30), title: 'Wyniki', number: '1/2026', summary: 'Zysk banku wzrósł o 12%', sentiment: 'positive', url: 'https://www.gpw.pl/komunikat?geru_id=1', files: [] }], missing: [], pending: false } }));
  await context.route(/\/api\/newsfeed\?/, r => r.fulfill({ json: { items: [{ symbol: 'CDR.WA', title: 'x', summary: 'Świetna sprzedaż gry', sentiment: 'positive', source: 'Reuters', url: 'https://example.com/cdr', publishedAt: ago(90) }] } }));
  await context.route(/\/api\/analyst-changes\?/, r => r.fulfill({ json: { items: [{ symbol: 'MSFT', at: ago(60), text: 'Bank X obniża: Kupuj → Trzymaj', sentiment: 'negative' }] } }));
  await context.route(/\/api\/calendar\/earnings/, r => r.fulfill({ json: { events: [{ symbol: 'AAPL', date: day(3) }, { symbol: 'MSFT', date: day(20) }], noDate: [], failed: [] } }));
}

test('wynik dnia rozbity na spółki, powody, nowości i najbliższy tydzień', async ({ page, context, user }) => {
  await mockToday(context);
  const p = await seedPortfolio(context.request, { name: 'Główny', holdings: Object.keys(CHG).map(symbol => ({ symbol, qty: 10, avgPrice: 50, currency: symbol.endsWith('.WA') ? 'PLN' : 'USD' })) });
  await openApp(page, user, { portfolioId: p.id });
  await page.locator('nav.fixed').getByRole('link', { name: 'Dziś' }).click();
  const main = page.locator('main'), result = main.locator('.card', { hasText: 'Skąd dzisiejszy wynik' });
  await expect(result).toContainText('2 w górę · 2 w dół');
  await expect(result.locator('li', { hasText: 'PKO' })).toContainText('Możliwy powód: Zysk banku wzrósł o 12%');
  await expect(result.locator('li', { hasText: 'MSFT' })).toContainText('Bank X obniża');
  // Dobra wiadomość nie tłumaczy spadku
  await expect(result.locator('li', { hasText: 'CDR' })).toContainText('Nie znaleźliśmy wiadomości');
  await expect(result.locator('li', { hasText: 'AAPL' })).not.toContainText('Nie znaleźliśmy');
  const feed = main.locator('.card', { hasText: 'Co nowego' });
  await expect(feed.locator('li')).toHaveCount(3);
  await expect(feed.locator('li').first()).toContainText('PKO');
  await expect(feed.getByText('nowe', { exact: true })).toHaveCount(0);
  const ahead = main.locator('.card', { hasText: 'Najbliższe 7 dni' });
  await expect(ahead.locator('li', { hasText: 'AAPL' })).toContainText('Wyniki finansowe');
  await expect(ahead.locator('li', { hasText: 'MSFT' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-1.png` });

  // Następna wizyta: ostatnia była 45 minut temu, więc nowy jest tylko raport sprzed pół godziny
  await page.evaluate(at => localStorage.setItem('myfund_today_seen', JSON.stringify({ last: at, prev: null })), Date.now() - 45 * 60000);
  await page.reload();
  await expect(main).toContainText('Nowe od ostatniej wizyty: 1');
  await expect(main.getByRole('listitem').filter({ has: page.getByText('nowe', { exact: true }) })).toContainText('PKO');
  await main.locator('li', { hasText: 'raport spółki' }).getByRole('button').click();
  await expect(page).toHaveURL(/\/espi/);
});

test('gdy źródła nie odpowiadają, wynik dnia zostaje, a strona mówi, czego brakuje', async ({ page, context, user }) => {
  await mockToday(context);
  await context.route(/\/api\/(newsfeed|analyst-changes|reports)\?/, r => r.fulfill({ status: 500, json: {} }));
  const p = await seedPortfolio(context.request, { name: 'Główny', holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/today' });
  await expect(page.locator('main')).toContainText('1 w górę · 0 w dół');
  await expect(page.locator('main')).toContainText('Nie udało się teraz pobrać wiadomości');
});

test('gdy brakuje tylko ocen analityków, lista jest bez komunikatu o błędzie', async ({ page, context, user }) => {
  await mockToday(context);
  await context.route(/\/api\/analyst-changes\?/, r => r.fulfill({ status: 500, json: {} }));
  const p = await seedPortfolio(context.request, { name: 'Główny', holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }, { symbol: 'AAPL', qty: 1, avgPrice: 100, currency: 'USD' }] });
  const answered = page.waitForResponse(/analyst-changes/);
  await openApp(page, user, { portfolioId: p.id, path: '/today' });
  await answered;
  const main = page.locator('main');
  await expect(main).toContainText('raport spółki');
  await expect(main).not.toContainText('Szukamy najnowszych');
  await expect(main).not.toContainText('Nie udało się');
});

test('„Pozostałe spółki” otwierają dzisiejsze zmiany wszystkich spółek', async ({ page, context, user }) => {
  const chg = { 'PKO.WA': 5, 'CDR.WA': 4, 'KGH.WA': 3, 'XTB.WA': 1, 'PZU.WA': 6, 'ALE.WA': -1, 'DNP.WA': -5, AAPL: 0 };
  await mockToday(context, chg);
  // PZU rośnie najmocniej, ale jest go mało: według kwoty nie jest pierwszy.
  const p = await seedPortfolio(context.request, { name: 'Główny', holdings: Object.keys(chg).map(symbol => ({ symbol, qty: symbol === 'PZU.WA' ? 1 : 100, avgPrice: 50, currency: symbol.endsWith('.WA') ? 'PLN' : 'USD' })) });
  await openApp(page, user, { portfolioId: p.id, path: '/today' });
  await page.locator('main').getByRole('button', { name: /Pozostałe spółki \(\d+\)/ }).click();
  const box = page.getByRole('dialog', { name: 'Dzisiejsze zmiany' });
  await expect(box.locator('li')).toHaveCount(8);
  await expect(box.locator('li').first()).not.toContainText('PZU');
  await box.getByText('Według procentów').click();
  await expect(box.locator('li').first()).toContainText('PZU');
  await expect(box.locator('li').last()).toContainText('DNP');
  await box.locator('li', { hasText: 'AAPL' }).getByRole('button').click();
  await expect(page.getByRole('dialog')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(box).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-2.png` });
});
