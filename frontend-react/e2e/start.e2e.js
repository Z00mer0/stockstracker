// Strona o aplikacji (public/start.html): kto ją widzi i dokąd prowadzi.
import { test, expect, openApp, seedPortfolio } from './fixtures.js';

test('nowa osoba zaczyna od strony o aplikacji i przechodzi z niej do rejestracji, logowania i demo', async ({ page, browser }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/start\.html$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Zobacz, ile naprawdę zarabiasz na giełdzie');
  await page.getByRole('link', { name: 'Załóż darmowe konto' }).first().click();
  await expect(page.getByRole('heading', { name: 'Załóż konto' })).toBeVisible();
  await page.goto('/start.html');
  await page.getByRole('link', { name: 'Zaloguj się' }).first().click();
  await expect(page.getByRole('heading', { name: 'Zaloguj się' })).toBeVisible();
  await page.getByRole('link', { name: 'O aplikacji' }).click();
  await page.getByRole('link', { name: 'Otwórz demo bez rejestracji' }).first().click();
  await expect(page.getByRole('link', { name: 'Start', exact: true }).first()).toBeVisible();

  // Zaproszenia i linki do konkretnych stron nie są przekierowywane
  const other = await browser.newContext({ baseURL: 'http://localhost:5173' });
  const p = await other.newPage();
  await p.goto('/portfolio');
  await expect(p.getByRole('button', { name: 'Zaloguj', exact: true })).toBeVisible();
  await other.close();
});

test('kto już używał aplikacji, trafia prosto do niej, także po wylogowaniu', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  await expect(page).toHaveURL(/5173\/$/);
  await page.goto('/settings');
  await page.locator('main').getByRole('button', { name: 'Wyloguj', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Zaloguj się' })).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Zaloguj', exact: true })).toBeVisible();
});

for (const [name, viewport] of [['telefon', { width: 390, height: 844 }], ['komputer', { width: 1360, height: 850 }]]) {
  test(`strona o aplikacji: zrzuty, kotwice i brak przewijania w bok (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/start.html');
    await page.evaluate(() => document.querySelectorAll('img').forEach(i => { i.loading = 'eager'; }));
    await expect.poll(() => page.evaluate(() => [...document.images].filter(i => !i.complete || !i.naturalWidth).map(i => i.src))).toEqual([]);
    expect(await page.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].map(a => a.getAttribute('href')).filter(h => !document.querySelector(h)))).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    // Nagłówek: małe logo, a nazwa, logowanie i przycisk obok siebie
    expect((await page.locator('.brand img').boundingBox()).width).toBe(32);
    expect((await page.locator('header.top').boundingBox()).height).toBeLessThan(80);
    await expect(page.locator('header').getByRole('link', { name: 'Zaloguj się' })).toBeVisible();
  });
}
