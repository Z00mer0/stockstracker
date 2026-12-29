// Przegląd całej aplikacji: każda strona w obu językach (nagłówek, brak
// NaN/undefined, brak błędów JS), wersja na telefon, kreator powitalny.
import { test, expect, seedPortfolio, openApp, closeOverlays, day, wizardHandler, USD_PLN } from './fixtures.js';

const ROUTES = ['/', '/today', '/portfolio', '/history', '/transactions', '/closed', '/dividends', '/calendar', '/market', '/watchlist',
  '/moves', '/public', '/clients', '/invite', '/report', '/alerts', '/scenario', '/accounts', '/oki', '/analysis', '/ai', '/news', '/espi', '/settings'];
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

// Portfel w dolarach: żadna kwota nie jest w złotych. Wyjątki: podatki (PIT liczy się w złotych) i kalkulator OKI (limity ustawowe).
test('portfel w USD: wszystkie kwoty w dolarach', async ({ page, context, user }) => {
  test.setTimeout(120_000);
  await context.route(/\/api\/fx-rate\?/, r => r.fulfill({ json: { rates: Object.fromEntries((new URL(r.request().url()).searchParams.get('dates') || '').split(',').map(d => [d, USD_PLN])) } }));
  const p = await (await context.request.post('/api/portfolios', { data: { name: 'Dolary', currency: 'USD' } })).json();
  const usd = { currency: 'USD' }, dates = Array.from({ length: 60 }, (_, i) => day(-60 + i));
  await context.request.post(`/api/portfolios/${p.id}/data`, { data: {
    portfolio: { holdings: [{ symbol: 'AAPL', qty: 10, avgPrice: 150, ...usd }, { symbol: 'MRVL', qty: 20, avgPrice: 95, ...usd }] }, cash: { USD: 500 },
    snapshots: Object.fromEntries(dates.map((d, i) => [d, (4000 + i * 10) * USD_PLN])), snapshotsFx: Object.fromEntries(dates.map(d => [d, { PLN: 1, USD: USD_PLN }])),
    transactions: [{ id: 'u0', type: 'CASH', symbol: '', qty: null, price: 8000, ...usd, date: day(-400) }, { id: 'u1', type: 'BUY', symbol: 'AAPL', qty: 15, price: 150, ...usd, date: day(-390), fee: 2 },
      { id: 'u2', type: 'SELL', symbol: 'AAPL', qty: 5, price: 190, ...usd, date: day(-5), fee: 2 }, { id: 'u3', type: 'BUY', symbol: 'MRVL', qty: 20, price: 95, ...usd, date: day(-9) }, { id: 'u4', type: 'DIV', symbol: 'AAPL', qty: 10, price: 0.25, ...usd, date: day(-4), tax: 0.4 }],
  } });
  await openApp(page, user, { portfolioId: p.id });
  const found = [];
  const scan = async (name, selector = 'main') => {
    const hits = await page.locator(selector).last().evaluate(el => {
      const out = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (/zł(?![a-ząćęłńóśźż])|PLN/.test(n.textContent) && n.parentElement.checkVisibility() && !n.parentElement.closest('option')) out.push(n.textContent.trim());
      return out;
    });
    found.push(...hits.map(h => `${name}: ${h}`));
  };
  for (const route of ['/', '/portfolio', '/history', '/transactions', '/dividends', '/report', '/analysis', '/scenario']) {
    await page.goto(route);
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    await closeOverlays(page);
    await scan(route);
  }
  await page.goto('/transactions'); await closeOverlays(page);
  await page.locator('main').getByRole('button', { name: 'Dodaj' }).first().click();
  await expect(page.getByRole('dialog').locator('select').first()).toHaveValue('USD');
  await page.goto(`/wrapped?p=${p.id}`);
  const next = page.locator('.wrp-nav button').last();
  await expect(next).toBeVisible();
  let amounts = '';
  for (let i = 0; i < 12; i++) {
    await scan(`/wrapped ${i + 1}`, '.wrp');
    amounts += await page.locator('.wrp-slide').innerText();
    if (await next.isDisabled()) break;
    await next.click();
  }
  expect(amounts).toContain('+197 USD');       // 5 × (190 − 150,13) − 2
  expect(found).toEqual([]);
});

test.describe('telefon', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('dolny pasek, menu „Więcej” i brak przewijania w bok', async ({ page, context, user }) => {
    test.setTimeout(180_000);
    const p = await seedFull(context.request);
    await openApp(page, user, { portfolioId: p.id });
    for (const [label, path] of [['Portfel', '/portfolio'], ['Dziś', '/today'], ['Obserwowane', '/watchlist'], ['Start', '/']]) {
      await page.locator('nav.fixed').getByRole('link', { name: label }).click();
      await expect(page).toHaveURL(new RegExp(`${path === '/' ? '/$' : path}`));
      await closeOverlays(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), `przewijanie w bok na ${path}`).toBe(false);
    }
    // Transakcje i Dywidendy: zakładki w Portfelu, na pasku świeci wtedy Portfel
    await page.locator('nav.fixed').getByRole('link', { name: 'Portfel' }).click();
    for (const [label, path] of [['Transakcje', '/transactions'], ['Zamknięte', '/closed'], ['Dywidendy', '/dividends']]) {
      await page.locator('main').getByRole('navigation', { name: 'Portfel' }).getByRole('link', { name: label }).click();
      await expect(page).toHaveURL(new RegExp(path));
      await expect(page.locator('nav.fixed [aria-current=page]')).toHaveText('Portfel');
      await expect(page.locator('main').getByRole('navigation', { name: 'Portfel' }).getByRole('link', { name: label })).toBeInViewport({ ratio: 1 });
    }
    for (const label of await page.locator('nav.fixed .truncate').all()) {
      expect(await label.evaluate(e => e.scrollWidth <= e.clientWidth), `ucięty napis: ${await label.innerText()}`).toBe(true);
    }
    await page.locator('nav.fixed').getByRole('button', { name: 'Więcej' }).click();
    // Pokrewne strony to jedna pozycja w menu, przełączane zakładkami nad treścią
    await page.locator('aside').getByRole('link', { name: 'Rynek', exact: true }).click();
    await expect(page).toHaveURL(/\/market/);
    await page.locator('main').getByRole('navigation', { name: 'Rynek' }).getByRole('link', { name: 'Kalendarz', exact: true }).click();
    await expect(page).toHaveURL(/\/calendar/);
  });

  test('Start: majątek na górze, jedna lista spółek, skróty i wybór portfela w nagłówku', async ({ page, context, user }) => {
    const p = await seedPortfolio(context.request, {
      name: 'Główny', cash: { PLN: 1000 },
      holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }, { symbol: 'CDR.WA', qty: 10, avgPrice: 400, currency: 'PLN' }],
    });
    await seedPortfolio(context.request, { name: 'Drugi', holdings: [{ symbol: 'PZU.WA', qty: 10, avgPrice: 50, currency: 'PLN' }] });
    await openApp(page, user, { portfolioId: p.id });
    const main = page.locator('main');
    // 100 × 62 + 10 × 250 + 1000 = 9700 zł
    await expect(main.getByRole('button', { name: /Majątek łącznie/ })).toContainText(/9\s700\szł/);
    const list = main.locator('.card', { hasText: 'Twoje spółki' });
    await list.getByRole('button', { name: 'Zysk' }).click();
    // największy wynik pierwszy, także strata: CDR −1500 zł przed PKO +1200 zł
    await expect(list.locator('li').first()).toContainText(/CDR.*-1\s500\szł/);
    await list.getByRole('button', { name: 'Mapa' }).click();
    await expect(list.getByRole('listitem').first()).toBeVisible();
    // całość w dwóch ekranach
    expect(await main.evaluate(m => m.scrollHeight)).toBeLessThan(844 * 2);
    // skrót „Dodaj” otwiera okno dodawania
    await main.getByRole('button', { name: 'Dodaj', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // zmiana portfela w nagłówku
    await page.locator('header').getByRole('button', { name: /Portfele: Główny/ }).click();
    await page.getByRole('menuitemcheckbox', { name: /Drugi/ }).click();
    await expect(main.getByRole('button', { name: /Majątek łącznie/ })).toContainText(/550\szł/);
  });

  test('transakcje i historia: zwarte listy', async ({ page, context, user }) => {
    const p = await seedFull(context.request);
    await openApp(page, user, { portfolioId: p.id, path: '/transactions' });
    const row = page.locator('main li', { hasText: 'PKO' }).first();
    await expect(row).toBeVisible();
    expect((await row.boundingBox()).height).toBeLessThan(100);
    await row.getByRole('button', { name: /^Działania/ }).click();
    await page.getByRole('menuitem', { name: 'Usuń' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.goto('/history');
    const month = page.locator('main button[aria-expanded]', { hasText: String(new Date().getFullYear()) }).first();
    await month.click();
    await expect(page.locator('main li li').first()).toBeVisible();
    await page.getByRole('button', { name: 'Dni', exact: true }).click();
    await expect(page.locator('main li li')).toHaveCount(0);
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
    await page.locator('header').getByRole('button', { name: 'Szukaj' }).click();
    await page.getByRole('combobox', { name: 'Szukaj i działaj' }).fill('PKO');
    await page.keyboard.press('Escape');
    await check();
  });

  test.describe('iPhone (PWA): okno zgłoszone niższe niż ekran', () => {
    // Błąd iOS: innerHeight mniejsze o pasek stanu (tu 62 pt) niż ekran 440 × 956.
    // iOS nie rysuje elementów position: fixed poniżej innerHeight — pasek
    // musi zostać w całości w oknie (przesunięcie niżej ucinało podpisy).
    test.use({ viewport: { width: 440, height: 894 } });
    const iphone = () => {
      Object.defineProperty(screen, 'width', { get: () => 440 });
      Object.defineProperty(screen, 'height', { get: () => 956 });
      Object.defineProperty(navigator, 'standalone', { value: true });
    };

    test('dolny pasek w całości w oknie; diagnostyka ekranu pokazuje wymiary', async ({ page, context, user }) => {
      await page.addInitScript(iphone);
      const p = await seedFull(context.request);
      await openApp(page, user, { portfolioId: p.id, path: '/settings' });
      const nav = page.locator('nav.fixed');
      const b = await nav.boundingBox();
      expect(Math.round(b.y + b.height)).toBe(894);
      await expect(nav.getByText('Portfel')).toBeVisible();
      // Wskaźnik Home jest już poniżej okna — bez zapasu pod podpisami;
      // tło dokumentu (widoczne pod oknem) w kolorze paska.
      expect(await nav.evaluate(el => getComputedStyle(el).paddingBottom)).toBe('0px');
      expect(await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('nav.fixed')).backgroundColor]))
        .toEqual(await page.evaluate(() => { const c = getComputedStyle(document.querySelector('nav.fixed')).backgroundColor; return [c, c]; }));

      await page.getByRole('button', { name: 'Otwórz', exact: true }).last().click();
      const diag = page.getByRole('dialog', { name: 'Diagnostyka ekranu' });
      await expect(diag).toContainText('inner: 440×894');
      await expect(diag).toContainText('screen: 440×956');
      await expect(diag).toContainText('gap: 62');
      await expect(diag).toContainText('standalone: true');
      for (const id of ['A', 'B', 'C', 'D', 'E', 'F']) await expect(diag.locator(`[data-marker="${id}"]`)).toBeVisible();
      // A — przypięty do dołu okna, B — do wysokości ekranu (poniżej okna)
      const a = await diag.locator('[data-marker="A"]').boundingBox();
      expect(Math.round(a.y + a.height)).toBe(894);
      const bb = await diag.locator('[data-marker="B"]').boundingBox();
      expect(Math.round(bb.y + bb.height)).toBe(956);
      await diag.getByRole('button', { name: 'Zamknij' }).click();
      await expect(diag).toHaveCount(0);
    });
  });

  test('aplikacja z ekranu głównego: dokument na całą wysokość ekranu, bez przewijania', async ({ page, context, user }) => {
    // Bez tego iOS 26 podaje okno niższe o pasek stanu i dolny pasek wisi wyżej.
    const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }] });
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await openApp(page, user, { portfolioId: p.id });
    const info = await page.evaluate(() => {
      window.scrollTo(0, 300);
      return { min: ['documentElement', 'body'].map(k => getComputedStyle(document[k]).minHeight), scroll: window.scrollY, over: document.documentElement.scrollHeight - innerHeight };
    });
    expect(info).toEqual({ min: ['844px', '844px'], scroll: 0, over: 0 });
    const box = await page.locator('nav.fixed').boundingBox();
    expect(Math.round(box.y + box.height)).toBe(844);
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
  const wizard = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Witaj w Zyskomierzu!' }) });
  await expect(wizard).toBeVisible();
  await wizard.getByRole('button', { name: 'Pomiń' }).click();
  await expect(wizard).toBeHidden();
  await page.reload();
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  await expect(wizard).toBeHidden();
});
