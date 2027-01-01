// Tryb prywatności: na żadnej stronie, w oknie spółki ani na telefonie nie widać kwot użytkownika, a procenty zostają.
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
  // Safari nie stosuje filter do elementów wewnątrz <svg>, więc rozmycie liczy się dopiero od <svg> w górę.
  const visible = el => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if ((!e.ownerSVGElement && /blur/.test(s.filter)) || s.visibility === 'hidden' || s.display === 'none') return false; } return true; };
  const out = new Set();
  const walk = document.createTreeWalker(document.querySelector(sel), NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    if (!/[1-9]/.test(walk.currentNode.data) || !visible(el)) continue;
    const own = [...el.childNodes].filter(c => c.nodeType === 3).map(c => c.data).join('');
    // Osie i etykiety wykresów: liczba od 1000 bez waluty to też kwota.
    if (el.ownerSVGElement && /^[-+]?[1-9]\d{0,2}([\s\u00a0\u202f]\d{3})+$|^[-+]?\d{4,}$/.test(own.trim())) out.add(own.trim());
    if (/^1[\s\u00a0\u202f]?377$/.test(own.trim())) out.add(`ilość ${own.trim()}`);
    if (/[1-9][\d\s\u00a0\u202f]*(,\d+)?[\s\u00a0\u202f]*(zł|PLN|USD|tys|akcji)/.test(own)) out.add(own.trim().slice(0, 120));
  }
  return [...out];
}, root);
const ALLOWED = /np\. 1 mln|^\/ \d\d\s\d{3},00\szł$|limit|Dywidendy ze spółek z GPW/i;
// Procenty (udziały, zysk w %) mają zostać czytelne: szukamy rozmytych tekstów, które są samym procentem.
const blurredPercents = (page, root) => page.evaluate(sel => {
  const out = new Set();
  const walk = document.createTreeWalker(document.querySelector(sel), NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    const own = [...el.childNodes].filter(c => c.nodeType === 3).map(c => c.data).join('').trim();
    if (!/^[(+\-−≈·\s\u00a0]*\d+([.,]\d+)?[\s\u00a0]?%\)?$/.test(own)) continue;
    for (let e = el; e; e = e.parentElement) if (/blur/.test(getComputedStyle(e).filter)) { out.add(own); break; }
  }
  return [...out];
}, root);
const check = async (page, where, root = 'main') => {
  expect((await visibleAmounts(page, root)).filter(x => !ALLOWED.test(x)), where).toEqual([]);
  expect(await blurredPercents(page, root), `${where}: rozmyte procenty`).toEqual([]);
};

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
      if (path === '/portfolio') {                             // zysk niezrealizowany w procentach zamiast kwot
        await page.getByRole('radio', { name: 'Niezrealizowany' }).or(page.getByRole('button', { name: 'Niezrealizowany', exact: true })).first().click();
        await expect(page.locator('main .recharts-label-list')).toContainText('%');
        await check(page, 'zysk niezrealizowany');
      }
    }
    await openStock(page, !!viewport);
    const modal = page.getByRole('dialog');
    await expect(modal.getByRole('tab', { name: 'Wykres' })).toBeVisible();
    await expect(modal.getByText(/173/)).toBeVisible();        // jest, tylko rozmyte
    expect((await visibleAmounts(page, '[role=dialog]')).filter(x => /zł|akcji|151,7/.test(x)), 'okno spółki').toEqual([]);   // kurs rynkowy zostaje
    expect(await blurredPercents(page, '[role=dialog]'), 'okno spółki: rozmyte procenty').toEqual([]);
  });
}

// Podatki z rozwiniętymi sekcjami: straty z lat ubiegłych, krypto, zakupy pozycji, pola do wpisywania i etykiety.
test('tryb prywatności ukrywa kwoty w rozwiniętych podatkach', async ({ page, context, user }) => {
  const y = Number(day().slice(0, 4));
  const past = d => (d <= day() ? d : `${y}-01-01`);      // w styczniu „4 lutego tego roku” jeszcze nie było
  const T = (id, type, symbol, qty, price, date) => ({ id: `${id}${Date.now()}`, type, symbol, qty, price, currency: 'PLN', date });
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 1377, avgPrice: 71.37, currency: 'PLN' }],
    transactions: [
      T('a', 'BUY', 'CDR.WA', 100, 300, `${y - 2}-02-03`), T('b', 'SELL', 'CDR.WA', 100, 200, `${y - 1}-02-03`),
      T('c', 'BUY', 'PZU.WA', 100, 40, `${y - 2}-02-04`), T('d', 'SELL', 'PZU.WA', 100, 71, past(`${y}-02-04`)),
      T('e', 'BUY', 'BTC-USD', 1, 90000, past(`${y}-01-07`)), T('f', 'SELL', 'BTC-USD', 0.1, 4000, past(`${y}-01-08`)),
      T('g', 'BUY', 'PKO.WA', 1000, 70, `${y - 1}-03-03`), T('h', 'BUY', 'PKO.WA', 377, 75, `${y - 1}-05-05`),
    ],
  });
  await page.addInitScript(() => localStorage.setItem('privacyMode', 'true'));
  await openApp(page, user, { portfolioId: p.id, path: '/closed' });
  const main = page.locator('main');
  await main.getByLabel('Rok podatkowy').selectOption(String(y));   // do kwietnia karta otwiera się na poprzednim roku
  await expect(main).toContainText('Straty do odliczenia w kolejnych latach');
  await expect(main).toContainText('Nadwyżka kosztów przechodząca na następny rok');
  await check(page, 'PIT-38');
  await page.goto('/analysis');
  await page.getByRole('tab', { name: 'Podatki' }).click();
  await main.getByRole('button', { name: /^Zakupy i ilość/ }).first().click();
  await expect(main).toContainText('z 1377 szt.');
  const leaks = () => page.evaluate(() => {
    const hidden = el => { for (let e = el; e; e = e.parentElement) if (/blur/.test(getComputedStyle(e).filter)) return true; return false; };
    const inputs = [...document.querySelectorAll('main input[inputmode=decimal], main input[inputmode=numeric]')].filter(i => Number(i.value) > 0 && !hidden(i)).map(i => `pole ${i.getAttribute('aria-label')}: ${i.value}`);
    const labels = [...document.querySelectorAll('main [title], main [aria-label]')].flatMap(e => [e.getAttribute('title'), e.getAttribute('aria-label')]).filter(v => /\d[\d\s\u00a0\u202f,]*(zł|PLN|szt)/.test(v ?? ''));
    return [...inputs, ...labels];
  });
  await check(page, 'podatki');
  expect((await main.getByText(/z 1377 szt\./).evaluateAll(els => els.map(e => getComputedStyle(e).filter))).every(f => /blur/.test(f))).toBe(true);
  expect(await leaks()).toEqual([]);
  await main.getByRole('button', { name: 'Edytuj', exact: true }).first().click();
  await expect(main.getByLabel(/strat/i).first()).toBeVisible();
  expect(await leaks()).toEqual([]);
});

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
