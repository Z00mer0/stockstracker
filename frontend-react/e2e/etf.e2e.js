// Okno ETF-u: karta funduszu zamiast wskaźników spółki, Acc/Dist i podatek wg kraju funduszu.
import { test, expect, openApp, seedPortfolio, closeOverlays } from './fixtures.js';

const holdings = [
  { symbol: 'VWCE.DE', name: 'Vanguard FTSE All-World', qty: 10, avgPrice: 100, currency: 'EUR' },
  { symbol: 'VGWL.DE', name: 'Vanguard FTSE All-World Dist', qty: 10, avgPrice: 100, currency: 'EUR' },
  { symbol: 'PKO.WA', qty: 10, avgPrice: 41, currency: 'PLN' },
];
const SKLAD = { name: 'Vanguard FTSE All-World', holdings: [{ symbol: 'NVDA', name: 'NVIDIA Corp', weight: 0.05 }, { symbol: 'AAPL', name: 'Apple Inc', weight: 0.04 }], sectors: { Technology: 0.3, 'Financial Services': 0.16 } };

async function open(page, symbol) {
  await page.goto('/'); await closeOverlays(page);
  await page.getByRole('button', { name: new RegExp(`^${symbol.replace('.', '\\.')}: dziś`) }).click();
  return page.getByRole('dialog');
}

test('ETF ma kartę funduszu, spółka zostaje przy wskaźnikach', async ({ page, context, user }) => {
  await context.route(/\/api\/etf-holdings/, r => r.fulfill({ json: r.request().url().includes('VWCE.DE') ? { 'VWCE.DE': SKLAD } : {} }));
  await seedPortfolio(context.request, { holdings });
  await openApp(page, user);

  let d = await open(page, 'VWCE.DE');
  await expect(d).toContainText('Acc (akumulujący)');
  await expect(d.getByRole('tab', { name: 'Finanse' })).toHaveCount(0);
  await d.getByRole('tab', { name: 'Fundusz' }).click();
  for (const s of ['Koszt roczny (TER)', 'Irlandia', 'IE00BK5BQT80', 'Świat (ETF)', 'NVIDIA Corp', 'Technologia', 'Największe pozycje']) await expect(d).toContainText(s);
  await expect(d).not.toContainText('Podatek pobierany za granicą');
  if (process.env.SHOT) await d.screenshot({ path: `${process.env.SHOT}/etf-acc.png` });

  d = await open(page, 'VGWL.DE');
  await expect(d).toContainText('Dist (wypłacający)');
  await d.getByRole('tab', { name: 'Fundusz' }).click();
  await expect(d).toContainText('Podatek pobierany za granicą od wypłat: 0%');
  await expect(d).toContainText('Źródło nie podaje teraz składu');

  d = await open(page, 'PKO.WA');
  await expect(d.getByRole('tab', { name: 'Finanse' })).toBeVisible();
  await expect(d.getByRole('tab', { name: 'Fundusz' })).toHaveCount(0);
});
