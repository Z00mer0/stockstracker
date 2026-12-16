// Przegląd całej aplikacji: każda strona w obu językach (nagłówek, brak
// NaN/undefined, brak błędów JS), wersja na telefon, kreator powitalny.
import { test, expect, seedPortfolio, openApp, closeOverlays, day, wizardHandler } from './fixtures.js';

const ROUTES = ['/', '/portfolio', '/history', '/transactions', '/closed', '/dividends', '/calendar', '/market', '/watchlist',
  '/moves', '/public', '/report', '/alerts', '/scenario', '/oki', '/analysis', '/ai', '/news', '/settings'];
const BAD = /\b(NaN|undefined|Infinity)\b|\[object Object\]|null zł|null%/;

async function seedFull(request) {
  const snapshots = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [day(-120 + i), 9000 + i * 15]));
  return seedPortfolio(request, {
    name: 'Pełny',
    holdings: [
      { symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' },
      { symbol: 'AAPL', qty: 10, avgPrice: 150, currency: 'USD' },
      { symbol: 'MRVL', qty: 20, avgPrice: 70, currency: 'USD' },
    ],
    cash: { PLN: 1500, USD: 200 },
    snapshots,
    transactions: [
      { id: 'p1', type: 'BUY', symbol: 'PKO.WA', qty: 150, price: 50, currency: 'PLN', date: day(-200) },
      { id: 'p2', type: 'SELL', symbol: 'PKO.WA', qty: 50, price: 58, currency: 'PLN', date: day(-100) },
      { id: 'p3', type: 'BUY', symbol: 'AAPL', qty: 10, price: 150, currency: 'USD', date: day(-180) },
      { id: 'p4', type: 'BUY', symbol: 'MRVL', qty: 20, price: 70, currency: 'USD', date: day(-90) },
      { id: 'p5', type: 'DIV', symbol: 'PKO.WA', qty: 100, price: 1.5, currency: 'PLN', date: day(-40), tax: 28.5 },
      { id: 'p6', type: 'CASH', symbol: '', qty: null, price: 20000, currency: 'PLN', date: day(-210) },
    ],
  });
}

for (const lang of ['pl', 'en']) {
  test(`wszystkie strony (${lang}) wczytują się bez błędów`, async ({ page, context, user }) => {
    test.setTimeout(240_000);
    const p = await seedFull(context.request);
    await openApp(page, user, { portfolioId: p.id, lang });
    const problems = [];
    for (const route of ROUTES) {
      await page.goto(route);
      await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
      await closeOverlays(page);
      const heading = page.locator('main h1, main h2').first();
      if (!await heading.isVisible().catch(() => false)) problems.push(`${route}: brak nagłówka`);
      const text = await page.locator('main').innerText();
      const m = text.match(BAD);
      if (m) problems.push(`${route}: „${text.slice(Math.max(0, m.index - 30), m.index + 30).replace(/\n/g, ' ')}”`);
      // Wersja angielska bez polskiego menu
      if (lang === 'en' && /Transakcje|Dywidendy|Ustawienia/.test(await page.locator('aside').innerText())) problems.push(`${route}: polskie menu w wersji angielskiej`);
    }
    expect(problems).toEqual([]);
  });
}

test.describe('telefon', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('dolny pasek, menu „Więcej” i brak przewijania w bok', async ({ page, context, user }) => {
    test.setTimeout(180_000);
    const p = await seedFull(context.request);
    await openApp(page, user, { portfolioId: p.id });
    for (const [label, path] of [['Portfel', '/portfolio'], ['Transakcje', '/transactions'], ['Dywidendy', '/dividends'], ['Dashboard', '/']]) {
      await page.locator('nav.fixed').getByRole('link', { name: label }).click();
      await expect(page).toHaveURL(new RegExp(`${path === '/' ? '/$' : path}`));
      await closeOverlays(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), `przewijanie w bok na ${path}`).toBe(false);
    }
    await page.locator('nav.fixed').getByRole('button', { name: 'Więcej' }).click();
    await page.getByRole('link', { name: 'Kalendarz', exact: true }).click();
    await expect(page).toHaveURL(/\/calendar/);
  });

  test('dolny pasek przylega do dołu ekranu, dokument się nie przewija', async ({ page, context, user }) => {
    const p = await seedFull(context.request);
    await openApp(page, user, { portfolioId: p.id });
    const nav = page.locator('nav.fixed');
    const check = async () => {
      const box = await nav.boundingBox();
      expect(Math.round(box.y + box.height)).toBe(844);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    };
    await check();
    // Po przewinięciu treści i próbie przewinięcia dokumentu (jak po klawiaturze na iPhonie)
    await page.locator('main').evaluate(m => m.scrollTo(0, 2000));
    await page.evaluate(() => window.scrollTo(0, 400));
    await check();
    await page.getByPlaceholder(/Szukaj spółki/).first().focus();
    await page.getByPlaceholder(/Szukaj spółki/).first().blur();
    await check();
  });

  test.describe('iPhone (PWA): okno zgłoszone niższe niż ekran', () => {
    // Błąd iOS: po powrocie z tła innerHeight bywa mniejsze o pasek stanu
    // (tu 62 pt), choć aplikacja zajmuje cały ekran 440 × 956.
    test.use({ viewport: { width: 440, height: 894 } });
    // Chromium z isMobile zgłasza ekran równy oknu — wymiary iPhone'a podstawione.
    const iphoneScreen = () => {
      Object.defineProperty(screen, 'width', { get: () => 440 });
      Object.defineProperty(screen, 'height', { get: () => 956 });
    };

    test('dolny pasek sięga prawdziwego dołu ekranu', async ({ page, context, user }) => {
      await page.addInitScript(iphoneScreen);
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
      const p = await seedFull(context.request);
      await openApp(page, user, { portfolioId: p.id });
      const nav = page.locator('nav.fixed');
      const bottom = async () => { const b = await nav.boundingBox(); return Math.round(b.y + b.height); };
      await expect.poll(bottom).toBe(956);
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--vp-gap').trim())).toBe('62px');
      // Treść kończy się nad paskiem, a nie pod nim
      const main = await page.locator('main').evaluate(m => m.getBoundingClientRect().bottom);
      expect(Math.round(main)).toBe(956);
      // iOS wraca do pełnej wysokości → bez poprawki
      await page.setViewportSize({ width: 440, height: 956 });
      await expect.poll(bottom).toBe(956);
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--vp-gap').trim())).toBe('');
    });

    test('w zwykłej przeglądarce (nie PWA) bez zmian', async ({ page, context, user }) => {
      await page.addInitScript(iphoneScreen);
      const p = await seedFull(context.request);
      await openApp(page, user, { portfolioId: p.id });
      const b = await page.locator('nav.fixed').boundingBox();
      expect(Math.round(b.y + b.height)).toBe(894);
    });
  });

  test('bez internetu: komunikat pod nagłówkiem, nie pod paskiem statusu', async ({ page, context, user }) => {
    const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }] });
    await openApp(page, user, { portfolioId: p.id });
    await context.setOffline(true);
    const banner = page.getByRole('status').filter({ hasText: 'Brak połączenia' });
    await expect(banner).toBeVisible();
    const header = await page.locator('header').first().boundingBox();
    const box = await banner.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await context.setOffline(false);
    await expect(banner).toBeHidden();
  });
});

test('zgłoszenia błędów z aplikacji: przyjmowane, z limitem', async ({ request }) => {
  const r = await request.post('/api/client-error', { data: { message: 'test e2e', where: 'e2e', url: '/' } });
  expect(r.status()).toBe(204);
  let last = 204;
  for (let i = 0; i < 25 && last === 204; i++) last = (await request.post('/api/client-error', { data: { message: `x${i}` } })).status();
  expect(last).toBe(429);
});

test('zgłoszenia naruszeń CSP: przyjmowane, z osobnym limitem', async ({ request }) => {
  // własny adres — limit liczony per IP, a fixture `request` nie ma adresu z kontekstu
  const ip = `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const post = (url, data, extra = {}) => request.post(url, { data, headers: { 'X-Forwarded-For': ip, ...extra } });
  const report = { 'csp-report': { 'document-uri': 'http://x/', 'effective-directive': 'connect-src', 'blocked-uri': 'https://evil.example/?token=1' } };
  expect((await post('/api/csp-report', report, { 'Content-Type': 'application/csp-report' })).status()).toBe(204);
  expect((await post('/api/csp-report', { foo: 1 })).status()).toBe(400);
  let last = 204;
  for (let i = 0; i < 25 && last !== 429; i++) last = (await post('/api/csp-report', report)).status();
  expect(last).toBe(429);
  // limit CSP nie blokuje zgłoszeń błędów aplikacji
  expect((await post('/api/client-error', { message: 'po csp' })).status()).toBe(204);
});

test('kreator powitalny nowego konta da się pominąć i nie wraca', async ({ page, context, user }) => {
  await seedPortfolio(context.request, {});   // pusty portfel — wtedy kreator się pokazuje
  await page.removeLocatorHandler(wizardHandler.get(page));
  // Bez openApp — ten zamyka nakładki, a tu kreator ma być widoczny.
  await page.addInitScript(name => { localStorage.setItem('myfund_authed', '1'); localStorage.setItem('myfund_display_name', name); }, user.username);
  await page.goto('/');
  const wizard = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Witaj w MyFund!' }) });
  await expect(wizard).toBeVisible();
  await wizard.getByRole('button', { name: 'Pomiń' }).click();
  await expect(wizard).toBeHidden();
  await page.reload();
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  await expect(wizard).toBeHidden();
});
