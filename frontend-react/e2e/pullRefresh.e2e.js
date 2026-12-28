// Pociągnięcie ekranu w dół i odświeżanie kursów w tle na otwartej stronie.
import { test, expect, openApp, seedPortfolio, NOW } from './fixtures.js';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const holdings = [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }];
const quotes = (context, box) => context.route(/\/api\/quotes\?format=map/, r => {
  box.asked++;
  return box.down ? r.fulfill({ status: 502, json: {} })
    : r.fulfill({ json: { quotes: { 'PKO.WA': { quote: { regularMarketPrice: box.price, regularMarketChangePercent: 1, currency: 'PLN', regularMarketTime: NOW, exchangeTimezoneName: 'Europe/Warsaw' } } } } });
});
// Prawdziwe zdarzenia dotykowe z przeglądarki (CDP), nie wywołane w kodzie strony.
const drag = async (page, from, to, shot) => {
  const cdp = await page.context().newCDPSession(page), send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
  await send('touchStart', from);
  for (let i = 1; i <= 10; i++) await send('touchMove', [from[0] + (to[0] - from[0]) * i / 10, from[1] + (to[1] - from[1]) * i / 10]);
  await shot?.();
  await send('touchEnd');
};

test('pociągnięcie w dół pobiera nowe kursy; krótki ruch, przewinięta strona i ruch w bok — nie', async ({ page, context, user }) => {
  const box = { price: 60, asked: 0 };
  await quotes(context, box);
  const p = await seedPortfolio(context.request, { holdings });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const main = page.locator('main');
  await expect(main).toContainText('600,00 zł');
  box.price = 65;
  const before = box.asked;
  await drag(page, [195, 200], [195, 260]);                                    // za krótko
  await drag(page, [195, 200], [380, 230]);                                    // w bok
  await main.evaluate(el => { el.scrollTop = 300; });
  await drag(page, [195, 200], [195, 420]);                                    // to zwykłe przewijanie
  await page.waitForTimeout(400);
  expect(box.asked).toBe(before);
  await main.evaluate(el => { el.scrollTop = 0; });

  await drag(page, [195, 200], [195, 420], async () => {
    await expect(page.getByText('Puść, żeby odświeżyć')).toBeVisible();
  });
  await expect(page.getByText('Odświeżamy kursy')).toBeVisible();
  await expect(main).toContainText('650,00 zł');
  await expect(page.getByText('Odświeżamy kursy')).toHaveCount(0);
  await expect.poll(() => main.evaluate(el => el.style.transform)).toBe('');

  // Źródło nie odpowiada: ostatni kurs zostaje
  box.down = true;
  await drag(page, [195, 200], [195, 420]);
  await expect(page.getByText('Odświeżamy kursy')).toBeVisible();
  await expect(page.getByText('Odświeżamy kursy')).toHaveCount(0);
  await expect(main).toContainText('650,00 zł');
});

// Poniedziałek po świętach: w czasie sesji GPW i wieczorem.
for (const [name, time, wait, still] of [['w czasie sesji co minutę', '2026-12-28T10:00:00Z', 90, 0], ['poza sesją co 5 minut', '2026-12-28T19:00:00Z', 400, 150]]) {
  test(`otwarta strona sama pobiera kursy: ${name}`, async ({ page, context, user }) => {
    const box = { price: 60, asked: 0 };
    await quotes(context, box);
    const p = await seedPortfolio(context.request, { holdings });
    await page.clock.install({ time: new Date(time) });
    await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
    const main = page.locator('main');
    await expect(main).toContainText('600,00 zł');
    const asked = box.asked;
    box.price = 70;
    if (still) {
      await page.clock.fastForward(still * 1000);
      await page.waitForTimeout(300);
      expect(box.asked).toBe(asked);
    }
    await page.clock.fastForward((wait - still) * 1000);
    await expect(main).toContainText('700,00 zł');
  });
}
