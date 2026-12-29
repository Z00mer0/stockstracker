// Obserwowane na telefonie: wiersz z nazwą, kursem i zakresem roku, alerty i usuwanie w menu ⋯.
import { test, expect, openApp, quote } from './fixtures.js';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const NAMES = { 'PKO.WA': 'PKO Bank Polski S.A.', AAPL: 'Apple Inc.', 'CDR.WA': 'CD Projekt S.A.' };

test('wiersz pokazuje spółkę bez pustych pól, a menu usuwa alert i spółkę', async ({ page, context, user }) => {
  await context.route(/\/api\/quotes\?/, r => {
    const syms = new URL(r.request().url()).searchParams.get('symbols').split(',');
    return r.fulfill({ json: { quotes: Object.fromEntries(syms.map(s => [s, { quote: { ...quote(s), longName: NAMES[s], regularMarketChangePercent: s === 'AAPL' ? -2.38 : 3.46 } }])) } });
  });
  await context.request.post('/api/watchlist', { data: [
    { id: 'w1', symbol: 'PKO.WA', name: 'PKO.WA', alerts: [] },
    { id: 'w2', symbol: 'AAPL', name: 'AAPL', alerts: [
      { id: 'a1', kind: 'price', type: 'above', targetPrice: 150, mode: 'once', triggered: true },
      { id: 'a2', kind: 'price', type: 'above', targetPrice: 230, mode: 'rearm' }] },
    { id: 'w3', symbol: 'CDR.WA', name: 'CDR.WA', alerts: [] },
  ] });
  await openApp(page, user, { path: '/watchlist' });
  const row = name => page.locator('main li').filter({ hasText: name });
  await expect(row('PKO Bank Polski')).toContainText('62,00 zł');
  await expect(row('Apple')).toContainText('200,00 USD');
  await expect(row('Apple')).toContainText('140,00');           // najniżej w roku
  await expect(row('Apple')).toContainText('zadziałało: 1');
  await expect(page.locator('main')).not.toContainText('Cena dodania');
  await expect(page.locator('main')).not.toContainText('Notatka');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-w.png` });

  await row('Apple').getByRole('button', { name: 'Akcje dla AAPL' }).click();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-m.png` });
  await page.getByRole('menuitem', { name: /Usuń alert: ↑ 150/ }).click();
  await expect(row('Apple')).not.toContainText('zadziałało');
  await expect(page.getByRole('dialog')).toHaveCount(0);        // menu nie otwiera karty spółki
  await row('CD Projekt').getByRole('button', { name: 'Akcje dla CDR.WA' }).click();
  await page.getByRole('menuitem', { name: 'Usuń z obserwowanych' }).click();
  await expect(row('CD Projekt')).toHaveCount(0);
  await expect.poll(async () => (await (await context.request.get('/api/watchlist')).json()).map(w => w.alerts.length)).toEqual([0, 1]);
  await row('PKO Bank Polski').click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
