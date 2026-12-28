// Kursy sprzed sesji w USA: podgląd obok wyceny, bez wpływu na wartość i historię.
import { test, expect, openApp, seedPortfolio, serverData } from './fixtures.js';
import { usExtendedSession } from '../src/utils/marketCalendar.js';

// Najbliższy dzień sesyjny w Nowym Jorku, 12:00 UTC (rano przed otwarciem).
const preMarket = () => { let t = Date.parse(`${new Date().toISOString().slice(0, 10)}T12:00:00Z`); while (usExtendedSession(new Date(t)) !== 'pre') t += 86400e3; return new Date(t); };
const holdings = [{ symbol: 'AAPL', qty: 10, avgPrice: 170, currency: 'USD' }, { symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }];

const mock = async (context, asked) => {
  await context.route(/\/api\/quotes\?format=extended/, r => {
    asked.push(new URL(r.request().url()).searchParams.get('symbols'));
    return r.fulfill({ json: { extended: { AAPL: { session: 'pre', price: 195, changePct: -2.5, time: 1 } } } });
  });
};

for (const [name, viewport] of [['telefon', { width: 390, height: 844 }], ['komputer', { width: 1440, height: 900 }]]) {
  test(`przed sesją w USA (${name}): Start, Portfel i okno spółki`, async ({ page, context, user }) => {
    const asked = [];
    await mock(context, asked);
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(preMarket());
    const p = await seedPortfolio(context.request, { holdings });
    await openApp(page, user, { portfolioId: p.id, path: '/' });
    const main = page.locator('main');
    // 10 × 200 $ × 3,6 + 10 × 62 zł = 7820 zł; AAPL −2,5% = −180 zł
    await expect(main.getByText(/Przed sesją w USA:/)).toContainText(/7\s?640 zł \(-180 zł, -2,30%\)/);
    await expect(main).toContainText(/7\s?820/);
    await page.goto('/portfolio');
    await expect(main.getByText(/Przed sesją w USA:/)).toContainText(/7\s?640 zł/);
    await expect(main.getByText(/^przed sesją/).first()).toContainText('-2,50%');
    await expect(main.getByText(/^przed sesją/)).toHaveCount(1);      // tylko spółka z USA
    await main.locator('[aria-label*="szczegóły AAPL"], [title*="szczegóły AAPL"]').first().click();
    await expect(page.getByRole('dialog').getByText(/^przed sesją 195,00/)).toBeVisible();
    expect(new Set(asked)).toEqual(new Set(['AAPL']));
    const snaps = Object.values((await serverData(context.request, p.id)).snapshots ?? {});
    for (const v of snaps) expect(v).toBeCloseTo(7820, 0);
  });
}

test('w trakcie sesji nie pyta i nic nie pokazuje', async ({ page, context, user }) => {
  const asked = [];
  await mock(context, asked);
  const at = preMarket(); at.setUTCHours(16);      // 11:00 albo 12:00 w Nowym Jorku
  await page.clock.setFixedTime(at);
  const p = await seedPortfolio(context.request, { holdings });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  await expect(page.locator('main')).toContainText(/7\s?820/);
  await expect(page.getByText(/przed sesją/i)).toHaveCount(0);
  expect(asked).toEqual([]);
});
