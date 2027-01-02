// Optymalizator podatku: przegląd na portfelu z kilkoma rodzajami pozycji
// (GPW w dwóch zakupach, USA po kursie NBP, pozycja bez historii, krypto,
// IKE), straty z lat ubiegłych, ilości brzegowe, zgodność z kartą PIT-38.
import { test, expect, seedPortfolio, openApp, day } from './fixtures.js';

async function seed(context) {
  await context.route(/\/api\/fx-rate\?/, route => {
    const dates = decodeURIComponent(new URL(route.request().url()).searchParams.get('dates') || '').split(',');
    return route.fulfill({ json: { rates: Object.fromEntries(dates.map(x => [x, 4.0])) } });
  });
  const y = Number(day().slice(0, 4));
  await seedPortfolio(context.request, {
    name: 'IKE mBank', accountType: 'IKE',
    holdings: [{ symbol: 'MSFT', qty: 5, avgPrice: 600, currency: 'USD' }],
    transactions: [{ id: 'i1', type: 'BUY', symbol: 'MSFT', qty: 5, price: 600, currency: 'USD', date: day(-100) },
      { id: 'i2', type: 'BUY', symbol: 'PZU.WA', qty: 100, price: 10, currency: 'PLN', date: day(-300) },
      { id: 'i3', type: 'SELL', symbol: 'PZU.WA', qty: 100, price: 55, currency: 'PLN', date: day(-6) }],
  });
  const p = await seedPortfolio(context.request, {
    name: 'XTB',
    holdings: [
      { symbol: 'CDR.WA', qty: 65, avgPrice: 286.15, currency: 'PLN', name: 'CD Projekt SA' },
      { symbol: 'AAPL', qty: 10, avgPrice: 250, currency: 'USD', name: 'Apple Inc.' },
      { symbol: 'PKO.WA', qty: 30, avgPrice: 70, currency: 'PLN', name: 'PKO BP' },
      { symbol: 'NVDA', qty: 4, avgPrice: 100, currency: 'USD', name: 'NVIDIA' },
      { symbol: 'BTC-USD', qty: 0.1, avgPrice: 120000, currency: 'USD', assetType: 'crypto' },
    ],
    transactions: [
      { id: 'z1', type: 'BUY', symbol: 'PZU.WA', qty: 200, price: 30, currency: 'PLN', date: day(-500), fee: 10 },
      { id: 'z2', type: 'SELL', symbol: 'PZU.WA', qty: 200, price: 55, currency: 'PLN', date: [day(-7), `${y}-01-01`].sort()[1], fee: 10 },
      { id: 'c1', type: 'BUY', symbol: 'CDR.WA', qty: 40, price: 310, currency: 'PLN', date: day(-600) },
      { id: 'c2', type: 'BUY', symbol: 'CDR.WA', qty: 25, price: 248, currency: 'PLN', date: day(-300) },
      { id: 'a1', type: 'BUY', symbol: 'AAPL', qty: 10, price: 250, currency: 'USD', date: day(-200) },
      // PKO bez historii (pozycja dodana ręcznie): wynik przybliżony po średniej
      { id: 'n1', type: 'BUY', symbol: 'NVDA', qty: 4, price: 100, currency: 'USD', date: day(-400) },
      { id: 'b1', type: 'BUY', symbol: 'BTC-USD', qty: 0.1, price: 120000, currency: 'USD', date: day(-50) },
    ],
  });
  await context.request.post('/api/tax-losses', { data: { losses: [{ year: y - 5, amount: 1000, deducted: 0 }, { year: y - 2, amount: 4000, deducted: 1000, oneTimeUsed: true }] } });
  return { p, y };
}

for (const [name, vp] of [['mobile', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 900 }]]) {
  test('optymalizator podatku — przegląd (' + name + ')', async ({ page, context, user }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(vp);
    const { p, y } = await seed(context);
    await openApp(page, user, { portfolioId: p.id, path: '/analysis?tab=tax' });
    const tax = page.getByTestId('txo-tax');
    // zysk 200 × 25 − 20 prowizji = 4980; straty: 2021 jednorazowo 1000, 2024 50% z 4000 = 2000 (zostało 3000) → 4980 − 3000 = 1980 → 376 zł
    await expect(tax).toHaveText('376 zł');
    // Listy: straty — CDR, AAPL, PKO (bez historii); zyski — NVDA. Bez BTC (krypto).
    await expect(page.getByRole('button', { name: 'Straty (3)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zyski (1)' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /BTC/ })).toHaveCount(0);
    // Nagłówek tabeli w jednym wierszu (na telefonie go nie ma)
    const head = await page.getByText('Instrument', { exact: true }).evaluate(e => e.parentElement.offsetHeight);
    expect(head).toBeLessThan(name === 'mobile' ? 1 : 60);
    const pko = page.locator('li').filter({ has: page.getByRole('checkbox', { name: 'Sprzedaż PKO.WA w symulacji' }) });
    await expect(pko).toContainText('≈'); // brak historii → przybliżenie
    // PKO: 30 × (62 − 70) = −240
    await expect(pko).toContainText('−240,00 zł');
    // Zmiany podatku niezaznaczonych: CDR −2350 → podatek z 1980−2350<0 → 0 → −376
    const cdr = page.locator('li').filter({ has: page.getByRole('checkbox', { name: 'Sprzedaż CDR.WA w symulacji' }) });
    await expect(cdr).toContainText('−376 zł');
    // Ilość: 0 → bez zmian; ponad stan → przycięta do 65
    await page.getByRole('button', { name: 'Zakupy i ilość — CDR.WA' }).click();
    const qty = page.getByRole('textbox', { name: 'Ilość do sprzedaży — CDR.WA' });
    await qty.fill('0');
    await expect(tax).toHaveText('376 zł');
    await qty.fill('1000');
    await expect(qty).toHaveValue('65');
    await expect(tax).toHaveText('0 zł');
    // 10 szt. FIFO z zakupu po 310: 10 × −60 = −600 → 1380 → 262 zł
    await qty.fill('10');
    await expect(tax).toHaveText('262 zł');
    await expect(cdr).toContainText('10 z 65 szt.');
    // Ułamek: 10,5 × −60 = −630 → 4350 − 3000 = 1350 → 257 zł
    await qty.fill('10.5');
    await expect(tax).toHaveText('257 zł');
    // Zyski: NVDA 4 × (180 − 100) × 4 = 1280 → +243 zł po zaznaczeniu
    await page.getByRole('button', { name: 'Zyski (1)' }).click();
    const nv = page.locator('li').filter({ has: page.getByRole('checkbox', { name: 'Sprzedaż NVDA w symulacji' }) });
    await expect(nv).toContainText(/1\s?280,00 zł/); await expect(nv).toContainText('+243 zł');
    await page.getByRole('button', { name: 'Straty (3)' }).click();
    await qty.fill('10');
    // Straty z lat ubiegłych: walidacja
    await page.getByRole('button', { name: 'Edytuj' }).click();
    await page.getByLabel('Odliczono już').first().fill('5000');
    await expect(page.getByRole('button', { name: 'Zapisz' })).toBeDisabled();
    await page.getByLabel('Odliczono już').first().fill('0');
    await expect(page.getByRole('button', { name: 'Zapisz' })).toBeEnabled();
    await page.getByRole('button', { name: 'Anuluj' }).click();
    // Ostrzeżenie o stracie w ostatnim roku
    await expect(page.getByText(new RegExp('straty z ' + (y - 5) + ' możesz odliczyć już tylko'))).toBeVisible();
    // Bez przewijania w bok, nic nie wystaje
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const cards = await page.locator('main .card').evaluateAll(els => els.filter(el => [...el.querySelectorAll('*')].some(c => c.getBoundingClientRect().right > el.getBoundingClientRect().right + 1)).map(el => el.querySelector('.card-title')?.textContent));
    expect(cards).toEqual([]);
    // PIT-38: podatek na karcie = podatek optymalizatora bez wyboru (376)
    await page.goto('/closed');
    const card = page.locator('.card').filter({ has: page.locator('.card-title', { hasText: 'PIT-38' }) });
    await expect(card.getByText('376 zł', { exact: true }).first()).toBeVisible();
  });
}

test('optymalizator podatku — przegląd po angielsku', async ({ page, context, user }) => {
  const { p } = await seed(context);
  await openApp(page, user, { portfolioId: p.id, path: '/analysis?tab=tax', lang: 'en' });
  await expect(page.getByTestId('txo-tax')).toHaveText('376 zł');
  const text = await page.locator('main').innerText();
  expect(text).not.toMatch(/txo_|tax_opt_|undefined|NaN/);
  expect(text).not.toMatch(/Straty|Zyski|Podatek|Zakup /);
});

test('straty wpisane w optymalizatorze liczą się w najbliższym zeznaniu, a na kolejny rok zostaje reszta', async ({ page, context, user }) => {
  const y = Number(day().slice(0, 4)), filing = Number(day().slice(5, 7)) <= 4 ? y - 1 : y;
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'CDR.WA', qty: 1, avgPrice: 200, currency: 'PLN' }],
    transactions: [{ id: 'f1', type: 'BUY', symbol: 'PKO.WA', qty: 100, price: 30, currency: 'PLN', date: `${filing - 1}-02-03` },
      { id: 'f2', type: 'SELL', symbol: 'PKO.WA', qty: 100, price: 60, currency: 'PLN', date: `${filing}-01-04` },
      { id: 'f3', type: 'BUY', symbol: 'CDR.WA', qty: 1, price: 200, currency: 'PLN', date: `${filing}-01-04` }],
  });
  await context.request.post('/api/tax-losses', { data: { asOf: filing, losses: [{ year: filing - 3, amount: 4000, deducted: 1000, oneTimeUsed: true }] } });
  await openApp(page, user, { portfolioId: p.id, path: '/closed' });
  const card = page.locator('.card').filter({ has: page.locator('.card-title', { hasText: 'PIT-38' }) });
  await expect(card.getByLabel('Rok podatkowy')).toHaveValue(String(filing));
  await expect(card.getByText('190 zł', { exact: true }).first()).toBeVisible();      // (3000 − połowa z 4000) × 19%
  if (filing === y) return;      // od maja: jeden i ten sam rok

  await page.goto('/analysis?tab=tax');
  await expect(page.getByText(/strata 4\s?000 zł · odliczono już 3\s?000 zł · zostało 1\s?000 zł/)).toBeVisible();
  await expect(page.getByText(`Od strat odjęliśmy już to, co odliczy PIT-38 za ${filing}.`)).toBeVisible();
  await page.getByRole('button', { name: 'Edytuj' }).click();
  await expect(page.getByLabel('Odliczono już')).toHaveValue('1000');                  // stan sprzed tego zeznania
  await page.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Zapisano straty z lat ubiegłych')).toBeVisible();
  expect(await (await context.request.get('/api/tax-losses')).json()).toEqual({ asOf: filing, losses: [{ year: filing - 3, amount: 4000, deducted: 1000, oneTimeUsed: true }] });
});
