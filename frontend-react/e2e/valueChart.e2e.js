// Wykres wartości portfela, gdy z konta wyjęto więcej, niż wpłacono.
import { test, expect, seedPortfolio, openApp, day } from './fixtures.js';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test('wpłaty netto poniżej zera: linia na osi albo kwota w legendzie, bez „Wpłacono −…”', async ({ page, context, user }) => {
  const snapshots = {}, snapshotsCapital = {};
  for (let n = 700; n > 0; n -= 5) {
    snapshots[day(-n)] = n > 350 ? 1000 + (700 - n) * 290 : Math.max(18000 + (n % 4) * 90, 102000 - (350 - n) * 420);
    snapshotsCapital[day(-n)] = n > 350 ? 900 + (700 - n) * 245 : Math.max(-27500, 86000 - (350 - n) * 560);
  }
  const p = await seedPortfolio(context.request, {
    name: 'Wypłaty', snapshots, extra: { snapshotsCapital },
    holdings: [{ symbol: 'PKO.WA', qty: 292, avgPrice: 50, currency: 'PLN' }],     // koszt 14 600 zł
    transactions: [                                                                 // zysk 42 100 zł, wypłacony
      { id: 't1', type: 'BUY', symbol: 'CDR.WA', date: day(-600), qty: 100, price: 100, currency: 'PLN' },
      { id: 't2', type: 'SELL', symbol: 'CDR.WA', date: day(-300), qty: 100, price: 521, currency: 'PLN' },
    ],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const main = page.locator('main'), chart = main.locator('.card', { hasText: 'Wartość portfela' }).first();
  await expect(main.locator('.rail-stat', { hasText: 'Wypłacono więcej o' })).toContainText('27 500,00 zł');
  await expect(main.locator('.rail-stat', { hasText: 'Koszt otwartych pozycji' })).toContainText('14 600,00 zł');
  await expect(chart).toContainText('Wpłaty minus wypłaty');
  await expect(chart.locator('svg text').filter({ hasText: /^0 zł$/ })).toHaveCount(1);
  const svg = chart.locator('svg').filter({ has: page.locator('#hc-area') });
  const box = await svg.boundingBox();
  for (const [i, x] of [4, box.width / 2 - 2, box.width / 2 + 2, box.width - 80].entries()) {
    await svg.hover({ position: { x, y: 100 } });
    const tip = await chart.locator('.shadow-xl').boundingBox();
    expect(tip.x, `dymek ${i}`).toBeGreaterThanOrEqual(box.x - 1);
    expect(tip.x + tip.width, `dymek ${i}`).toBeLessThanOrEqual(box.x + box.width + 1);
  }
  await expect(chart.locator('.shadow-xl')).toContainText('Wypłacono więcej o27 500 zł');
  await expect(chart.locator('.shadow-xl')).toContainText('Zysk razem+4');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-max.png` });

  // W krótkim okresie linia spłaszczyłaby wykres: zostaje poza osią, ale z kwotą
  await chart.getByRole('button', { name: '1M', exact: true }).click();
  await expect(chart).toContainText('Wypłacono więcej o 27 500 zł (poza skalą)');
  await svg.hover({ position: { x: 100, y: 100 } });
  await expect(chart.locator('.shadow-xl')).toContainText('Zysk razem');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-1m.png` });
});
