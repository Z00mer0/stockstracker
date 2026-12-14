// Pozostałe funkcje: Dashboard (wartości), okno spółki, watchlista i alerty,
// lokata, Analiza, Historia, język, motyw, ukrywanie wartości.
import { test, expect, seedPortfolio, serverData, openApp, closeOverlays, rowMenu, day } from './fixtures.js';

const snapshots = () => Object.fromEntries(Array.from({ length: 90 }, (_, i) => [day(-90 + i), 900 + i * 2]));

test('Dashboard liczy majątek i zysk z cen', async ({ page, context, user }) => {
  // PKO.WA 10 szt. po 50, kurs 62 → 620 zł; gotówka 380 → majątek 1000, zysk 120
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }], cash: { PLN: 380 } });
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  const main = page.locator('main');
  await expect(main).toContainText(/Majątek łącznie\s*1\s000\szł/);
  await expect(main).toContainText(/Obecny zysk\s*\+120\szł/);
  await expect(main).toContainText(/Wolne środki\s*380\szł/);
});

test('okno spółki: wykres, wskaźniki, finanse, AI, notatka', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'AAPL', qty: 5, avgPrice: 180, currency: 'USD' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  await (await rowMenu(page, 'AAPL')).getByRole('menuitem', { name: 'Fundamenty' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('heading', { name: /AAPL/ })).toBeVisible();
  await expect(dlg.locator('svg path').first()).toBeVisible();                 // wykres
  await dlg.getByRole('tab', { name: 'Wskaźniki' }).click();
  await expect(dlg).toContainText('C/Z (TTM)');
  await expect(dlg).toContainText(/\d+,\dx/);                                  // wskaźniki z przecinkiem
  for (const tab of ['Finanse', 'AI']) {
    await dlg.getByRole('tab', { name: tab }).click();
    await expect(dlg.getByRole('tabpanel')).toBeVisible();
  }
  await dlg.getByRole('tab', { name: 'Notatki' }).click();
  await dlg.locator('textarea').first().fill('Teza: usługi rosną szybciej niż sprzęt.');
  await dlg.locator('textarea').first().blur();
  await expect.poll(async () => JSON.stringify(await (await context.request.get('/api/journal')).json())).toContain('usługi rosną');
});

test('watchlista z alertem cenowym; alert widoczny na stronie Alerty', async ({ page, context, user }) => {
  await seedPortfolio(context.request, {});
  await openApp(page, user, { path: '/watchlist' });
  await page.getByLabel('Symbol').fill('MRVL');
  await page.getByRole('button', { name: 'Dodaj', exact: true }).click();
  const row = page.locator('table tbody tr').filter({ hasText: 'MRVL' });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: /Ustaw alert — MRVL/ }).click();
  const dlg = page.getByRole('dialog');
  await dlg.locator('input[type=number]').first().fill('120');
  await dlg.getByRole('button', { name: 'Dodaj' }).click();
  await expect(dlg).toBeHidden();
  await expect.poll(async () => JSON.stringify(await (await context.request.get('/api/watchlist')).json())).toContain('120');
  await page.goto('/alerts'); await closeOverlays(page);
  await expect(page.locator('main')).toContainText('MRVL');
  await page.goto('/watchlist'); await closeOverlays(page);
  await page.locator('table tbody tr').filter({ hasText: 'MRVL' }).getByRole('button', { name: /Usuń z watchlisty — MRVL/ }).click();
  await expect(page.locator('table tbody tr').filter({ hasText: 'MRVL' })).toHaveCount(0);
});

test('lokata terminowa liczy odsetki netto', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 1, avgPrice: 50, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  // Pusta sekcja „Inne aktywa” (tuż przed obligacjami) — jej własny przycisk.
  const section = page.locator('div').filter({ hasText: /^Inne aktywa/ }).filter({ has: page.getByRole('button', { name: 'Dodaj', exact: true }) }).last();
  await section.getByRole('button', { name: 'Dodaj', exact: true }).first().click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Dodaj inne aktywo')).toBeVisible();
  await dlg.getByLabel('Nazwa *').fill('Lokata roczna');
  await dlg.getByLabel('Kategoria').selectOption({ label: 'Oszczędności/Lokata' });
  await dlg.getByLabel('Wycena').selectOption({ label: 'Lokata terminowa' });
  await dlg.getByLabel(/Wpłacona kwota/).fill('10000');
  await dlg.getByLabel(/Oprocentowanie roczne/).fill('6');
  await dlg.getByLabel(/Data otwarcia/).fill(day(-365));
  await dlg.getByLabel(/Data zakończenia/).fill(day(365));
  await dlg.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dlg).toBeHidden();
  // 10 000 × 6% × 365/365 × 0,81 (podatek Belki) = 486 zł odsetek
  await expect(page.locator('main')).toContainText(/10\s486/);
  await expect.poll(async () => (await serverData(context.request, p.id)).otherAssets?.[0]?.deposit?.rate).toBe(6);
});

test('Analiza: wszystkie zakładki, korelacje i bety', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }, { symbol: 'AAPL', qty: 10, avgPrice: 150, currency: 'USD' }, { symbol: 'MSFT', qty: 2, avgPrice: 400, currency: 'USD' }],
    snapshots: snapshots(),
  });
  await openApp(page, user, { portfolioId: p.id, path: '/analysis' });
  for (const tab of ['Przegląd', 'Alokacja', 'Ryzyko', 'Podatki', 'FIRE']) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('tabpanel')).toBeVisible();
    expect(await page.locator('main').innerText()).not.toMatch(/NaN|undefined/);
  }
  await page.getByRole('tab', { name: 'Ryzyko' }).click();
  await expect(page.getByText('Korelacje między pozycjami')).toBeVisible();
  await expect(page.getByText('Beta (WIG)')).toBeVisible();
});

test('Historia: wykres, stopa zwrotu i porównanie z indeksem', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 20, avgPrice: 45, currency: 'PLN' }], snapshots: snapshots() });
  await openApp(page, user, { portfolioId: p.id, path: '/history' });
  await expect(page.locator('main').getByRole('img').first()).toContainText('zł');   // wykres wartości
  const text = await page.locator('main').innerText();
  expect(text).not.toMatch(/NaN|undefined/);
  expect(text).not.toContain('Brak danych dla Brak');
  // Porównanie z WIG
  await page.locator('main select').first().selectOption({ label: 'WIG' });
  await expect(page.locator('main')).toContainText(/WIG/);
});

test('język, motyw i ukrywanie wartości', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  await page.getByRole('button', { name: '🇬🇧' }).click();
  await expect(page.locator('aside').getByRole('link', { name: 'Transactions', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '🇵🇱' }).click();
  await expect(page.locator('aside').getByRole('link', { name: 'Transakcje', exact: true })).toBeVisible();

  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.getByRole('button', { name: /^Motyw/ }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).not.toBe(theme);

  await page.getByRole('button', { name: 'Ukryj wartości' }).click();
  await expect(page.locator('.privacy-blur').first()).toBeVisible();
});

test('dywidenda: akcje z dnia odcięcia, podatek szacowany, do gotówki netto', async ({ page, context, user }) => {
  // 100 akcji przed dniem odcięcia, 50 dokupionych po nim — dywidenda od 100.
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 150, avgPrice: 50, currency: 'PLN' }], cash: { PLN: 1000 },
    transactions: [
      { id: 'd1', type: 'BUY', symbol: 'PKO.WA', qty: 100, price: 50, currency: 'PLN', date: day(-30) },
      { id: 'd2', type: 'BUY', symbol: 'PKO.WA', qty: 50, price: 50, currency: 'PLN', date: day(-5) },
    ],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  await (await rowMenu(page, 'PKO.WA')).getByRole('menuitem', { name: 'Dywidenda' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel(/Ex-date/).fill(day(-10));
  await dlg.getByLabel(/Kwota \/ akcję/).fill('2');
  // 100 akcji × 2 zł × 19% = 38 zł
  await expect(dlg.getByLabel('Podatek pobrany')).toHaveValue('38');
  await dlg.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dlg).toBeHidden();
  await expect.poll(async () => (await serverData(context.request, p.id)).cash.PLN).toBe(1162);
  const div = (await serverData(context.request, p.id)).transactions.find(t => t.type === 'DIV');
  expect(div).toMatchObject({ qty: 100, price: 2, tax: 38 });
});

test('analiza AI: „Generuj analizę” wysyła zapytanie, tekst się wyświetla, błąd ma powód', async ({ page, context, user }) => {
  const periods = Array.from({ length: 4 }, (_, i) => ({ date: `${2022 + i}-12-31`, revenue: 1e9 * (1 + i / 5), netIncome: 1e8 * (i + 1), grossMargin: 0.5 }));
  await context.route(/\/api\/financials\?/, route => route.fulfill({ json: { period: 'annual', currency: 'USD', source: 'sec', periods } }));
  const sse = lines => ({ status: 200, contentType: 'text/event-stream', body: lines.map(l => `data: ${l}\n\n`).join('') });
  let body = null;
  await context.route(/\/api\/analyze$/, route => {
    body = route.request().postDataJSON();
    return route.fulfill(body.force
      ? sse([JSON.stringify({ error: 'err_groq_failed', debug: 'APIStatusError: limit' }), '[DONE]'])
      : sse([JSON.stringify({ text: '### 1. TEZA INWESTYCYJNA\n' }), JSON.stringify({ text: 'Przychody rosną.' }), '[DONE]']));
  });
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'HOOD', qty: 10, avgPrice: 60, currency: 'USD' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  await (await rowMenu(page, 'HOOD')).getByRole('menuitem', { name: 'Fundamenty' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('tab', { name: 'Finanse' }).click();
  // Przycisk przekazywał zdarzenie kliknięcia jako `force` → JSON.stringify padał, zapytanie nie wychodziło.
  await dlg.getByRole('button', { name: 'Generuj analizę' }).click();
  await expect(dlg.getByText('Przychody rosną.')).toBeVisible();
  expect(body).toMatchObject({ symbol: 'HOOD', force: false });
  await dlg.getByRole('button', { name: /Odśwież/ }).click();
  await expect(dlg.getByText('Błąd generowania analizy')).toBeVisible();
  await expect(dlg.getByText('APIStatusError: limit')).toBeVisible();
});

test('Dashboard: kafelki spółek z logo, kropka zmiany dnia, otwarcie okna spółki', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [
    { symbol: 'AAPL', qty: 5, avgPrice: 150, currency: 'USD' }, { symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' },
  ] });
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  await expect(page.getByText('Twoje spółki dziś', { exact: true })).toBeVisible();
  const tile = page.getByRole('button', { name: /^PKO\.WA: dziś/ });
  await expect(tile).toBeVisible();
  await expect(tile).toContainText('PKO');
  await tile.click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: /PKO/ })).toBeVisible();
});

test('wpływ kursu walut: zysk rozbity na spółkę i walutę (okno spółki, portfel)', async ({ page, context, user }) => {
  // Kurs USD z dnia zakupu 4,00 zł; dziś w atrapach 3,60 zł → waluta na minusie.
  await context.route(/\/api\/fx-rate\?/, route => {
    const dates = decodeURIComponent(new URL(route.request().url()).searchParams.get('dates') || '').split(',');
    return route.fulfill({ json: { rates: Object.fromEntries(dates.map(d => [d, 4.0])) } });
  });
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'AAPL', qty: 10, avgPrice: 150, currency: 'USD' }],
    transactions: [{ id: 'f1', type: 'BUY', symbol: 'AAPL', qty: 10, price: 150, currency: 'USD', date: day(-100) }],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const stat = page.locator('.rail-stat').filter({ hasText: 'w tym kursy walut' });
  await expect(stat).toBeVisible();
  // 10 × cena dziś × (3,60 − 4,00) < 0
  await expect(stat.locator('.rs-val')).toHaveClass(/text-down/);
  await (await rowMenu(page, 'AAPL')).getByRole('menuitem', { name: 'Fundamenty' }).click();
  const dlg = page.getByRole('dialog');
  const line = dlg.getByText(/w tym spółka:/);
  await expect(line).toBeVisible();
  await expect(line).toContainText(/kurs USD:\s*-/);
  // spółka + waluta = zysk w nagłówku okna
  const nums = (await line.innerText()).match(/[-+][\d\s ]+,\d{2}/g).map(s => parseFloat(s.replace(/[\s ]/g, '').replace(',', '.')));
  const pl = parseFloat((await dlg.locator('span.ml-auto').first().innerText()).match(/[-+][\d\s ]+,\d{2}/)[0].replace(/[\s ]/g, '').replace(',', '.'));
  expect(Math.abs(nums[0] + nums[1] - pl)).toBeLessThan(0.02);
});
