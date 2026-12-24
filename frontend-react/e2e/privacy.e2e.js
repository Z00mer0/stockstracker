// Tryb prywatności: na żadnej stronie, w oknie spółki ani na telefonie nie widać kwot użytkownika.
import { test, expect, openApp, closeOverlays, seedPortfolio, day } from './fixtures.js';

const holdings = [{ symbol: 'PKO.WA', qty: 1377, avgPrice: 41.37, currency: 'PLN' }, { symbol: 'AAPL', qty: 173, avgPrice: 151.7, currency: 'USD' }];
async function seed(context) {
  const id = `${Date.now()}${Math.floor(Math.random() * 1e4)}`;
  const T = (type, symbol, qty, price, currency, d) => ({ id: `${type}${symbol}${d}${id}`, type, symbol, qty, price, currency, date: day(-d) });
  return seedPortfolio(context.request, {
    holdings, accountType: 'IKE', cash: { PLN: 7391 },
    transactions: [T('BUY', 'PKO.WA', 1377, 41.37, 'PLN', 500), T('BUY', 'AAPL', 200, 151.7, 'USD', 450), T('SELL', 'AAPL', 27, 187.3, 'USD', 60), T('DIV', 'PKO.WA', 1377, 2.59, 'PLN', 100), T('CASH', '', 1, 1234, 'PLN', 20)],
    snapshots: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [day(-i * 12 - 1), 210000 + i * 131])),
    extra: { otherAssets: [{ id: `o${id}`, name: 'Mieszkanie', category: 'real_estate', value: 543210, currency: 'PLN' }] },
  });
}
// Teksty z kwotą, których nic nie rozmywa. Pomijamy zero i kwoty z opisów (limity ustawowe).
const visibleAmounts = (page, root) => page.evaluate(sel => {
  const visible = el => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (/blur/.test(s.filter) || s.visibility === 'hidden' || s.display === 'none') return false; } return true; };
  const out = new Set();
  const walk = document.createTreeWalker(document.querySelector(sel), NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    if (!/[1-9]/.test(walk.currentNode.data) || !visible(el)) continue;
    const own = [...el.childNodes].filter(c => c.nodeType === 3).map(c => c.data).join('');
    if (/[1-9][\d\s\u00a0\u202f]*(,\d+)?[\s\u00a0\u202f]*(zł|PLN|USD|tys|akcji)/.test(own)) out.add(own.trim().slice(0, 120));
  }
  return [...out];
}, root);
const ALLOWED = /np\. 1 mln|^\/ 28\s260,00\szł$|limit|Dywidendy ze spółek z GPW/i;
const check = async (page, where, root = 'main') => expect((await visibleAmounts(page, root)).filter(x => !ALLOWED.test(x)), where).toEqual([]);

// Okno spółki z danymi pozycji: na komputerze z kafelka na Starcie, na telefonie z listy w Portfelu.
async function openStock(page, phone = false) {
  await page.goto(phone ? '/portfolio' : '/'); await closeOverlays(page);
  await (phone ? page.locator('main').locator('button, [role=button]').filter({ has: page.locator('.text-info', { hasText: 'AAPL' }) }).first() : page.getByRole('button', { name: /^AAPL: dziś/ })).click();
}

for (const [name, viewport] of [['komputer', null], ['telefon', { width: 390, height: 844 }]]) {
  test(`tryb prywatności ukrywa kwoty (${name})`, async ({ page, context, user }) => {
    if (viewport) await page.setViewportSize(viewport);
    const p = await seed(context);
    await page.addInitScript(() => localStorage.setItem('privacyMode', 'true'));
    await openApp(page, user, { portfolioId: p.id });
    for (const path of ['/', '/portfolio', '/transactions', '/dividends', '/history', '/closed', '/report', '/analysis']) {
      await page.goto(path); await closeOverlays(page);
      await page.waitForTimeout(1200);                         // notowania i karty liczone po wczytaniu
      await check(page, path);
    }
    await openStock(page, !!viewport);
    const modal = page.getByRole('dialog');
    await expect(modal.getByRole('tab', { name: 'Wykres' })).toBeVisible();
    await expect(modal.getByText(/173/)).toBeVisible();        // jest, tylko rozmyte
    expect((await visibleAmounts(page, '[role=dialog]')).filter(x => /zł|akcji|151,7/.test(x)), 'okno spółki').toEqual([]);   // kurs rynkowy zostaje
  });
}

test('błąd w zakładce spółki zostaje w oknie', async ({ context, user, page: _unused }) => {
  const page = await context.newPage();                        // osobna strona: błąd jest tu celowy
  await context.route(/\/api\/financials\/keystats/, r => r.fulfill({ json: { ttmRevenue: { zly: 'format' }, recommendationKey: 5, targetMeanPrice: 'x', sharesOutstanding: [] } }));
  await seedPortfolio(context.request, { holdings });
  await openApp(page, user, { path: '/portfolio' });
  await openStock(page);
  const modal = page.getByRole('dialog');
  await modal.getByRole('tab', { name: 'Wskaźniki' }).click();
  await expect(modal.getByText('Coś poszło nie tak')).toBeVisible();
  await modal.getByRole('tab', { name: 'Wykres' }).click();
  await expect(modal.getByRole('button', { name: '1M', exact: true }).or(modal.getByRole('radio', { name: '1M' })).first()).toBeVisible();
  await expect(page.locator('main')).toContainText('PKO');
});
