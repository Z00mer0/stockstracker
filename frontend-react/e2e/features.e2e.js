import { readFileSync } from 'node:fs';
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

test('okno spółki: konkurenci z bieżącymi wskaźnikami, brak danych jako kreska', async ({ page, context, user }) => {
  await context.route(/\/api\/financials\/peers/, route => {
    expect(new URL(route.request().url()).searchParams.get('symbols')).toBe('PEO.WA,MBK.WA,ING.WA');
    return route.fulfill({ json: { 'PEO.WA': { pe: 8.44, netMargin: 31.26, asOf: '2026-09-30' }, 'MBK.WA': { pe: null, netMargin: -2.5, asOf: '2026-09-30' }, 'ING.WA': { pe: null, netMargin: null, asOf: null } } });
  });
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  await (await rowMenu(page, 'PKO.WA')).getByRole('menuitem', { name: 'Fundamenty' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('tab', { name: 'Wskaźniki' }).click();
  await expect(dlg.getByRole('row', { name: /Bank Pekao/ })).toContainText(/8,4x\s*31,3%/);
  await expect(dlg.getByRole('row', { name: /mBank/ })).toContainText(/—\s*-2,5%/);
  await expect(dlg.getByRole('row', { name: /ING Bank/ })).toContainText(/—\s*—/);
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
  await dlg.locator('input[inputmode=decimal]').first().fill('120');
  await dlg.getByRole('button', { name: 'Dodaj' }).click();
  await expect(dlg).toBeHidden();
  await expect.poll(async () => JSON.stringify(await (await context.request.get('/api/watchlist')).json())).toContain('120');
  await page.goto('/alerts'); await closeOverlays(page);
  await expect(page.locator('main')).toContainText('MRVL');
  await page.goto('/watchlist'); await closeOverlays(page);
  await page.locator('table tbody tr').filter({ hasText: 'MRVL' }).getByRole('button', { name: /Usuń z obserwowanych — MRVL/ }).click();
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
    snapshots: { ...snapshots(), [day(-20)]: 980 },     // jeden spadek, żeby było co opisać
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
  // „i” przy każdym wskaźniku: wyjaśnienie z wynikiem użytkownika, bez pustych miejsc po {…}
  if (process.env.SHOT) await page.setViewportSize({ width: 390, height: 844 });
  const infos = page.getByRole('button', { name: /^Co to znaczy: / });
  await expect(infos).toHaveCount(6);
  await expect(page.getByText('wczytywanie', { exact: false })).toHaveCount(0);
  for (let i = 0; i < 6; i++) {
    await infos.nth(i).click();
    const box = page.getByRole('dialog');
    await expect(box).toContainText('Jak to czytać');
    await expect(box).toContainText('Twój wynik');
    expect(await box.innerText()).not.toMatch(/[{}]|risk_info|NaN|undefined/);
    if (process.env.SHOT) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOT}-${i}.png` }); }
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
  }
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-karty.png` });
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
  await context.route(/\/api\/financials\?/, route => route.fulfill({ json: { period: 'annual', currency: 'USD', source: 'sec', periods, summary: { ttmRevenue: 1.6e9, ttmNetIncome: 4e8 } } }));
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

test('optymalizator podatku: zaznaczenie, wybór zakupów, straty z lat ubiegłych', async ({ page, context, user }) => {
  const today = day();
  const [y, m, d] = today.split('-').map(Number);
  // Sprzedaż sprzed 7 dni musi rozliczyć się w tym roku.
  test.skip((m === 1 && d <= 10) || (m === 12 && d >= 29), 'przełom roku');
  await context.route(/\/api\/fx-rate\?/, route => {
    const dates = decodeURIComponent(new URL(route.request().url()).searchParams.get('dates') || '').split(',');
    return route.fulfill({ json: { rates: Object.fromEntries(dates.map(x => [x, 4.0])) } });
  });
  const p = await seedPortfolio(context.request, {
    holdings: [
      { symbol: 'CDR.WA', qty: 65, avgPrice: 286.15, currency: 'PLN' },
      { symbol: 'AAPL', qty: 10, avgPrice: 250, currency: 'USD' },
    ],
    transactions: [
      // zysk zrealizowany w tym roku: 200 × (55 − 30) = 5000 zł
      { id: 'z1', type: 'BUY', symbol: 'PZU.WA', qty: 200, price: 30, currency: 'PLN', date: day(-500) },
      { id: 'z2', type: 'SELL', symbol: 'PZU.WA', qty: 200, price: 55, currency: 'PLN', date: day(-7) },
      // CDR po 250 zł: zakup 1 → −2400 zł, zakup 2 → +50 zł
      { id: 'c1', type: 'BUY', symbol: 'CDR.WA', qty: 40, price: 310, currency: 'PLN', date: day(-600) },
      { id: 'c2', type: 'BUY', symbol: 'CDR.WA', qty: 25, price: 248, currency: 'PLN', date: day(-300) },
      // AAPL po 200 USD, kurs NBP 4,00: 10 × (200 − 250) × 4 = −2000 zł
      { id: 'a1', type: 'BUY', symbol: 'AAPL', qty: 10, price: 250, currency: 'USD', date: day(-200) },
    ],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/analysis?tab=tax' });
  const tax = page.getByTestId('txo-tax');
  await expect(tax).toHaveText('950 zł');                       // 5000 × 19%
  await expect(page.getByRole('button', { name: 'Straty (2)' })).toBeVisible();
  await expect(page.locator('li').filter({ hasText: 'AAPL' }).first()).toContainText(/−2\s?000,00 zł/);

  // Cała pozycja CDR (FIFO): 5000 − 2350 = 2650 → 504 zł, czyli −446 zł
  await page.getByRole('checkbox', { name: 'Sprzedaż CDR.WA w symulacji' }).check();
  await expect(tax).toHaveText('504 zł');
  await expect(page.getByTestId('txo-delta')).toHaveText('−446 zł');

  // Tylko starszy zakup: 5000 − 2400 = 2600 → 494 zł
  await page.getByRole('button', { name: 'Zakupy i ilość — CDR.WA' }).click();
  await page.getByRole('button', { name: 'Wskaż zakupy' }).click();
  await page.getByRole('checkbox', { name: /^Sprzedaj zakup z/ }).nth(1).uncheck();
  await expect(tax).toHaveText('494 zł');

  // FIFO 40 szt. — to samo co starszy zakup
  await page.getByRole('button', { name: 'Wróć do FIFO' }).click();
  await page.getByRole('textbox', { name: 'Ilość do sprzedaży — CDR.WA' }).fill('40');
  await expect(tax).toHaveText('494 zł');

  // Strata sprzed 5 lat: ostatni rok odliczenia, jednorazowo w całości
  await page.getByRole('button', { name: 'Edytuj' }).click();
  await page.getByRole('button', { name: 'Dodaj stratę' }).click();
  await page.getByLabel('Rok').selectOption(String(y - 5));
  await page.getByLabel('Strata', { exact: true }).fill('1000');
  await page.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText(new RegExp(`1\\s?000 zł straty z ${y - 5} możesz odliczyć już tylko w ${y} roku`))).toBeVisible();
  await expect(tax).toHaveText('304 zł');                       // (2600 − 1000) × 19%

  // Straty zapisane na serwerze — po odświeżeniu bez wyboru: (5000 − 1000) × 19%
  await page.reload();
  await expect(tax).toHaveText('760 zł');
  expect((await (await context.request.get('/api/tax-losses')).json()).losses)
    .toEqual([{ year: y - 5, amount: 1000, deducted: 0, oneTimeUsed: false }]);
});

test('optymalizator podatku: konta IKE pominięte, FIFO osobno dla każdego portfela', async ({ page, context, user }) => {
  const [, m, d] = day().split('-').map(Number);
  test.skip((m === 1 && d <= 10) || (m === 12 && d >= 29), 'przełom roku');
  await context.route(/\/api\/fx-rate\?/, route => {
    const dates = decodeURIComponent(new URL(route.request().url()).searchParams.get('dates') || '').split(',');
    return route.fulfill({ json: { rates: Object.fromEntries(dates.map(x => [x, 4.0])) } });
  });
  // Zwykłe konto A: zysk 5000 zł w tym roku, CDR kupiony po 300 (−50 × 20 = −1000 zł)
  await seedPortfolio(context.request, {
    name: 'Konto A',
    holdings: [{ symbol: 'CDR.WA', qty: 20, avgPrice: 300, currency: 'PLN' }],
    transactions: [
      { id: 'a1', type: 'BUY', symbol: 'PZU.WA', qty: 200, price: 30, currency: 'PLN', date: day(-500) },
      { id: 'a2', type: 'SELL', symbol: 'PZU.WA', qty: 200, price: 55, currency: 'PLN', date: day(-7) },
      { id: 'a3', type: 'BUY', symbol: 'CDR.WA', qty: 20, price: 300, currency: 'PLN', date: day(-300) },
    ],
  });
  // Zwykłe konto B: ten sam CDR, inna cena zakupu (−10 × 10 = −100 zł)
  await seedPortfolio(context.request, {
    name: 'Konto B',
    holdings: [{ symbol: 'CDR.WA', qty: 10, avgPrice: 260, currency: 'PLN' }],
    transactions: [{ id: 'b1', type: 'BUY', symbol: 'CDR.WA', qty: 10, price: 260, currency: 'PLN', date: day(-100) }],
  });
  // IKE: zysk ze sprzedaży i pozycja na minusie — nic z tego nie wchodzi do PIT-38
  const ike = await seedPortfolio(context.request, {
    name: 'Moje IKE', accountType: 'IKE',
    holdings: [{ symbol: 'AAPL', qty: 10, avgPrice: 300, currency: 'USD' }],
    transactions: [
      { id: 'i1', type: 'BUY', symbol: 'PKO.WA', qty: 100, price: 20, currency: 'PLN', date: day(-400) },
      { id: 'i2', type: 'SELL', symbol: 'PKO.WA', qty: 100, price: 60, currency: 'PLN', date: day(-8) },
      { id: 'i3', type: 'BUY', symbol: 'AAPL', qty: 10, price: 300, currency: 'USD', date: day(-200) },
    ],
  });

  await openApp(page, user, { portfolioId: 'all', path: '/analysis?tab=tax' });
  const tax = page.getByTestId('txo-tax');
  await expect(tax).toHaveText('950 zł');                       // tylko zysk z konta A
  await expect(page.getByRole('button', { name: 'Straty (2)' })).toBeVisible();
  const rows = page.locator('li').filter({ has: page.getByRole('checkbox', { name: 'Sprzedaż CDR.WA w symulacji' }) });
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole('checkbox', { name: 'Sprzedaż AAPL w symulacji' })).toHaveCount(0);
  const rowA = rows.filter({ hasText: 'Konto A' });
  await expect(rowA).toContainText(/−1\s?000,00 zł/);
  await expect(rows.filter({ hasText: 'Konto B' })).toContainText('−100,00 zł');
  // Sprzedaż CDR tylko z konta A: (5000 − 1000) × 19% = 760 zł
  await rowA.getByRole('checkbox').check();
  await expect(tax).toHaveText('760 zł');

  // Sam portfel IKE — bez podatku do optymalizacji
  const page2 = await context.newPage();
  await openApp(page2, user, { portfolioId: ike.id, path: '/analysis?tab=tax' });
  await expect(page2.getByText(/To konto IKE — zyski są zwolnione z podatku Belki/)).toBeVisible();
  await expect(page2.getByTestId('txo-tax')).toHaveCount(0);
  await page2.close();
});

test('optymalizator podatku po angielsku, link z karty PIT-38 i przełącznik przypomnienia', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'CDR.WA', qty: 20, avgPrice: 300, currency: 'PLN' }],
    transactions: [
      { id: 'e1', type: 'BUY', symbol: 'CDR.WA', qty: 20, price: 300, currency: 'PLN', date: day(-300) },
      { id: 'e2', type: 'BUY', symbol: 'PZU.WA', qty: 10, price: 30, currency: 'PLN', date: day(-300) },
      { id: 'e3', type: 'SELL', symbol: 'PZU.WA', qty: 10, price: 55, currency: 'PLN', date: day(-30) },
    ],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/analysis?tab=tax', lang: 'en' });
  await expect(page.getByText('Tax optimizer', { exact: true })).toBeVisible();
  await expect(page.locator('.card-title', { hasText: 'Prior-year losses' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/txo_|pa_tax_/);

  // Karta PIT-38: w listopadzie i grudniu baner z linkiem do optymalizatora
  const [, m] = day().split('-').map(Number);
  await page.goto('/closed');
  await expect(page.locator('.card-title', { hasText: 'PIT-38' })).toBeVisible();
  if (m >= 11) {
    await expect(page.getByText(/Sales settling in \d{4}: WSE — .+, US — .+/)).toBeVisible();
    await page.getByRole('link', { name: /Open optimizer/ }).click();
    await expect(page).toHaveURL(/\/analysis\?tab=tax/);
    await expect(page.getByText('Tax optimizer', { exact: true })).toBeVisible();
  } else {
    await expect(page.getByRole('link', { name: /Open optimizer/ })).toHaveCount(0);
  }

  // Przypomnienie w Ustawieniach → Powiadomienia: domyślnie włączone, wyłączenie zapisuje się
  const before = await (await context.request.get('/api/portfolio-alert')).json();
  expect(before.taxReminder).toBe(true);
  const r = await context.request.post('/api/portfolio-alert', { data: { ...before, taxReminder: false } });
  expect(r.ok()).toBeTruthy();
  expect((await (await context.request.get('/api/portfolio-alert')).json()).taxReminder).toBe(false);
});

test('zmiana typu konta w Ustawieniach: zwykłe → IKE → zwykłe', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    name: 'Mój rachunek',
    holdings: [{ symbol: 'CDR.WA', qty: 20, avgPrice: 300, currency: 'PLN' }],
    transactions: [{ id: 't1', type: 'BUY', symbol: 'CDR.WA', qty: 20, price: 300, currency: 'PLN', date: day(-300) }],
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, user, { portfolioId: p.id, path: '/settings' });
  const type = page.getByRole('combobox', { name: 'Typ konta — Mój rachunek' });
  await expect(type).toHaveValue('');
  // wiersz mieści się na telefonie — nic nie wystaje poza kartę
  const card = page.locator('.card', { has: page.locator('.card-title', { hasText: /^Portfele$/ }) });
  expect(await card.evaluate(el => [...el.querySelectorAll('*')].some(c => c.getBoundingClientRect().right > el.getBoundingClientRect().right + 1))).toBe(false);

  await type.selectOption('IKE');
  await expect(page.getByText('Typ konta „Mój rachunek”: IKE')).toBeVisible();
  const list = await (await context.request.get('/api/portfolios')).json();
  expect(list.find(x => x.id === p.id).accountType).toBe('IKE');
  // nazwa i waluta bez zmian, dane portfela nietknięte
  expect(list.find(x => x.id === p.id)).toMatchObject({ name: 'Mój rachunek', currency: 'PLN' });
  expect((await (await context.request.get(`/api/portfolios/${p.id}/data`)).json()).transactions).toHaveLength(1);

  await page.goto('/analysis?tab=tax');
  await expect(page.getByText(/To konto IKE — zyski są zwolnione z podatku Belki/)).toBeVisible();

  await page.goto('/settings');
  await page.getByRole('combobox', { name: 'Typ konta — Mój rachunek' }).selectOption('');
  await expect(page.getByText('Typ konta „Mój rachunek”: Zwykły')).toBeVisible();
  await page.goto('/analysis?tab=tax');
  await expect(page.getByTestId('txo-tax')).toBeVisible();
});

test('koniec roku: osobne terminy GPW i USA, dni z dzisiejszym włącznie', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }] });
  const at = async (iso, expected) => {
    await page.clock.setFixedTime(new Date(`${iso}T10:00:00+01:00`));
    await openApp(page, user, { portfolioId: p.id, path: '/analysis?tab=tax' });
    await expect(page.getByText(expected.title, { exact: true })).toBeVisible();
    if (expected.body) await expect(page.getByText(expected.body)).toBeVisible();
  };
  await at('2026-12-16', { title: 'Sprzedaż z rozliczeniem w 2026: GPW — 13 dni, USA — 15 dni', body: /Ostatnia sesja: GPW 28 gru, USA 30 gru/ });
  await at('2026-12-28', { title: 'Sprzedaż z rozliczeniem w 2026: GPW — dziś ostatni dzień, USA — 3 dni' });
  await at('2026-12-29', { title: 'Sprzedaż z rozliczeniem w 2026: GPW — po terminie, USA — 2 dni' });
  await at('2026-12-31', { title: 'Sprzedaż z rozliczeniem w 2026: GPW — po terminie, USA — po terminie', body: /rozliczy się już w przyszłym roku/ });
});

test('widget na iPhone\'a: klucz w Ustawieniach, skrypt, dane, nowy klucz i wyłączenie', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }],
    cash: { PLN: 1000 },
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, user, { portfolioId: p.id, path: '/settings' });
  await page.getByRole('button', { name: 'Utwórz klucz i skrypt' }).click();
  const script = page.getByRole('textbox', { name: 'Skrypt widgetu' });
  await expect(script).toBeVisible();
  const code = await script.inputValue();
  const token = code.match(/const TOKEN = "(mfw_[A-Za-z0-9_-]+)"/)[1];
  expect(code).toContain('/api/widget"');
  await page.getByRole('button', { name: 'Kopiuj skrypt' }).click();
  await expect(page.getByRole('button', { name: 'Skopiowano' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);

  // Dane widgetu: bez sesji, tylko z kluczem
  const anon = await (await import('@playwright/test')).request.newContext({ baseURL: page.url().replace(/\/settings.*/, '') });
  const get = auth => anon.get('/api/widget', { headers: { ...(auth ? { Authorization: auth } : {}), 'X-Forwarded-For': `10.88.${Math.floor(Math.random() * 250)}.1` } });
  const r = await get(`Bearer ${token}`);
  expect(r.status()).toBe(200);
  const d = await r.json();
  // PKO 10 szt. (cena z atrap niedostępna dla serwera → po średniej 50) + 1000 zł gotówki
  expect(d.value).toBeGreaterThan(1000);
  expect(d).toMatchObject({ currency: 'PLN', positions: 1 });
  expect(d.holdings).toBeUndefined();
  const full = await (await anon.get('/api/widget?holdings=1', { headers: { Authorization: `Bearer ${token}` } })).json();
  expect(full.holdings).toMatchObject([{ symbol: 'PKO.WA', qty: 10 }]);
  expect((await get('Bearer mfw_zly_klucz_1234567890abcdef')).status()).toBe(401);
  expect((await get('')).status()).toBe(401);

  // Po ponownym wejściu: klucz włączony, skryptu już nie widać
  await page.reload();
  await expect(page.getByText(/Widget włączony od/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Skrypt widgetu' })).toHaveCount(0);

  // Nowy klucz unieważnia stary
  await page.getByRole('button', { name: 'Nowy klucz i skrypt' }).click();
  const token2 = (await page.getByRole('textbox', { name: 'Skrypt widgetu' }).inputValue()).match(/const TOKEN = "(mfw_[A-Za-z0-9_-]+)"/)[1];
  expect(token2).not.toBe(token);
  expect((await get(`Bearer ${token}`)).status()).toBe(401);
  expect((await get(`Bearer ${token2}`)).status()).toBe(200);

  // Wyłączenie
  await page.getByRole('button', { name: 'Wyłącz widget' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Wyłącz widget' }).click();
  await expect(page.getByRole('button', { name: 'Utwórz klucz i skrypt' })).toBeVisible();
  expect((await get(`Bearer ${token2}`)).status()).toBe(401);
  await anon.dispose();
});

test('widget: wybór portfela, wykres 30 dni i zyski z historii', async ({ page, context, user }) => {
  const xtb = await seedPortfolio(context.request, {
    name: 'XTB',
    holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }],
    cash: { PLN: 500 },
    snapshots: { [day(-40)]: 900, [day(-20)]: 950, [day(-1)]: 1000 },
    extra: {
      snapshotsCapital: { [day(-40)]: 800, [day(-20)]: 800, [day(-1)]: 800 },
      snapshotsCapitalNative: { [day(-40)]: { PLN: 800 }, [day(-20)]: { PLN: 800 }, [day(-1)]: { PLN: 800 } },
    },
  });
  await seedPortfolio(context.request, { name: 'IKE mBank', accountType: 'IKE', cash: { PLN: 7000 } });
  await openApp(page, user, { portfolioId: xtb.id, path: '/settings' });
  await page.getByRole('button', { name: 'Utwórz klucz i skrypt' }).click();
  const script = page.getByRole('textbox', { name: 'Skrypt widgetu' });
  await expect(script).toHaveValue(/const DEFAULT_PORTFOLIO = "";/);
  await page.getByRole('combobox', { name: 'Portfel w widgecie' }).selectOption({ label: 'XTB' });
  await expect(script).toHaveValue(new RegExp(`const DEFAULT_PORTFOLIO = "${xtb.id}";`));
  await expect(page.getByText(/w polu Parameter wpisz nazwę portfela \(„XTB”, „IKE mBank”\)/)).toBeVisible();
  const token = (await script.inputValue()).match(/const TOKEN = "(mfw_[A-Za-z0-9_-]+)"/)[1];

  const anon = await (await import('@playwright/test')).request.newContext({ baseURL: page.url().replace(/\/settings.*/, '') });
  const get = q => anon.get(`/api/widget${q}`, { headers: { Authorization: `Bearer ${token}`, 'X-Forwarded-For': `10.89.${Math.floor(Math.random() * 250)}.2` } });
  const all = await (await get('')).json();
  const one = await (await get('?portfolio=xtb')).json();             // nazwa bez wielkości liter
  const byId = await (await get(`?portfolio=${xtb.id}`)).json();
  expect(all.portfolio).toBeNull();
  expect(one.portfolio).toEqual({ id: xtb.id, name: 'XTB' });
  expect(byId.value).toBe(one.value);
  expect(all.value - one.value).toBeCloseTo(7000, 0);                  // IKE: 7000 zł gotówki
  expect(all.portfolios.map(p => p.name)).toEqual(['XTB', 'IKE mBank']);
  // Historia XTB: wykres z 30 dni (zapis sprzed 20 dni, wczoraj) + dziś; zysk = wartość − kapitał 800
  expect(one.chart.slice(0, 2)).toEqual([950, 1000]);
  expect(one.chart).toHaveLength(3);
  expect(one.totalGain.gain).toBeCloseTo(one.value - 800, 1);
  expect(one.change30.gain).toBeCloseTo(one.value - 800 - 100, 1);    // od 40 dni temu: 900 − 800
  expect(Array.isArray(one.gainers) && Array.isArray(one.losers) && Array.isArray(one.market)).toBe(true);
  const missing = await get('?portfolio=Revolut');
  expect(missing.status()).toBe(404);
  expect((await missing.json()).error).toContain('Revolut');
  await anon.dispose();
});

test('Alokacja: przełącznik Sektor / Branża zmienia grupowanie (profile spółek z serwera)', async ({ page, context, user }) => {
  await context.route(/\/api\/profiles\?/, route => route.fulfill({ json: {
    NVDA: { sector: 'Technology', industry: 'Semiconductors' },
    MRVL: { sector: 'Technology', industry: 'Semiconductors' },
    MSFT: { sector: 'Technology', industry: 'Software - Infrastructure' },
    'CDR.WA': { sector: 'Communication Services', industry: 'Electronic Gaming & Multimedia' },
  } }));
  const p = await seedPortfolio(context.request, {
    holdings: [
      { symbol: 'NVDA', qty: 10, avgPrice: 100, currency: 'USD' },
      { symbol: 'MRVL', qty: 10, avgPrice: 80, currency: 'USD' },
      { symbol: 'MSFT', qty: 2, avgPrice: 400, currency: 'USD' },
      { symbol: 'CDR.WA', qty: 10, avgPrice: 200, currency: 'PLN' },
    ],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/analysis' });
  await page.getByRole('tab', { name: 'Alokacja' }).click();
  const card = page.locator('.card').filter({ has: page.locator('.card-title', { hasText: 'Analiza sektorowa i branżowa' }) });
  const bars = card.locator('.grid > div .text-dim');
  await expect(bars).toHaveText(['Technologia', 'Komunikacja']);
  await card.getByRole('button', { name: 'Branża' }).click();
  // NVDA 1800 + MRVL 900 USD > MSFT 1000 USD > CDR 2500 zł
  await expect(bars).toHaveText(['Półprzewodniki', 'Oprogramowanie — infrastruktura', 'Gry i multimedia']);
  await card.getByRole('button', { name: 'Sektor' }).click();
  await expect(bars).toHaveText(['Technologia', 'Komunikacja']);
});

test('podsumowanie roku: slajdy, przełączenie na jeden portfel, udostępnianie', async ({ page, context, user }) => {
  const y = Number(day().slice(0, 4)) - 1;              // pełny, miniony rok
  const d = md => `${y}-${md}`;
  const xtb = await seedPortfolio(context.request, {
    name: 'XTB',
    holdings: [{ symbol: 'CDR.WA', qty: 10, avgPrice: 250, currency: 'PLN' }, { symbol: 'PKO.WA', qty: 50, avgPrice: 40, currency: 'PLN' }],
    transactions: [
      { id: 'w0', type: 'BUY', symbol: 'PKO.WA', qty: 100, price: 40, currency: 'PLN', date: `${y - 1}-06-01` },
      { id: 'w1', type: 'BUY', symbol: 'CDR.WA', qty: 10, price: 300, currency: 'PLN', date: d('02-10') },
      { id: 'w2', type: 'BUY', symbol: 'CDR.WA', qty: 10, price: 200, currency: 'PLN', date: d('03-10') },
      { id: 'w3', type: 'SELL', symbol: 'CDR.WA', qty: 10, price: 260, currency: 'PLN', date: d('05-05') },
      { id: 'w4', type: 'SELL', symbol: 'PKO.WA', qty: 50, price: 30, currency: 'PLN', date: d('03-20') },
      { id: 'w5', type: 'DIV', symbol: 'PKO.WA', qty: 50, price: 2, currency: 'PLN', date: d('07-01') },
    ],
    snapshots: { [`${y - 1}-12-31`]: 4000, [d('03-01')]: 9800, [d('03-02')]: 10300, [d('12-30')]: 10500 },
    extra: {
      snapshotsCapital: { [`${y - 1}-12-31`]: 4000, [d('03-01')]: 10000, [d('03-02')]: 10000, [d('12-30')]: 10000 },
      snapshotsCapitalNative: { [`${y - 1}-12-31`]: { PLN: 4000 }, [d('03-01')]: { PLN: 10000 }, [d('03-02')]: { PLN: 10000 }, [d('12-30')]: { PLN: 10000 } },
    },
  });
  await seedPortfolio(context.request, {
    name: 'IKE',
    holdings: [{ symbol: 'PZU.WA', qty: 5, avgPrice: 50, currency: 'PLN' }],
    transactions: [{ id: 'i1', type: 'BUY', symbol: 'PZU.WA', qty: 5, price: 50, currency: 'PLN', date: d('04-04') }],
  });
  await openApp(page, user, { portfolioId: xtb.id, path: `/wrapped?y=${y}` });
  const story = page.getByRole('dialog', { name: 'Podsumowanie roku' });
  await expect(story.getByText(`Twój rok ${y} w Zyskomierzu`)).toBeVisible();
  // Cały ekran: na wierzchu nagłówka i nawigacji (wcześniej był zamknięty w <main>)
  const box = await story.boundingBox();
  const vp = page.viewportSize();
  expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, vp.width, vp.height]);
  expect(await page.evaluate(() => document.elementFromPoint(5, 5)?.closest('.wrp') != null)).toBe(true);
  const next = () => story.getByRole('button', { name: 'Następny slajd' }).click();
  // Cały portfel: 4 transakcje w XTB + 1 w IKE
  await next();
  await expect(story.locator('.wrp-huge')).toHaveText('5');
  await expect(story.getByText('transakcji')).toBeVisible();
  await expect(story.getByText('Najczęściej: CDR — 3×')).toBeVisible();
  await next();
  await expect(story.getByText('Sprzedaże zamknięte na plusie')).toBeVisible();
  await expect(story.locator('.wrp-huge')).toContainText('1');
  await next();
  await expect(story.getByText('Najlepsza sprzedaż roku')).toBeVisible();
  // do końca: status i karta podsumowania
  for (let i = 0; i < 10 && !(await story.getByRole('button', { name: 'Udostępnij' }).isVisible()); i++) await next();
  await expect(story.getByText('Wynik roku')).toBeVisible();
  await expect(story.getByRole('button', { name: 'Ukryj kwoty' })).toBeVisible();
  await story.getByRole('button', { name: 'Ukryj kwoty' }).click();
  await expect(story.getByRole('button', { name: 'Pokaż kwoty' })).toBeVisible();
  const dl = page.waitForEvent('download');
  await story.getByRole('button', { name: 'Udostępnij' }).click();
  expect((await dl).suggestedFilename()).toBe(`zyskomierz-${y}.png`);

  // Jeden portfel: IKE — 1 transakcja
  await story.getByRole('button', { name: 'Poprzedni slajd' }).click();
  for (let i = 0; i < 12; i++) {
    const prev = story.getByRole('button', { name: 'Poprzedni slajd' });
    if (await prev.isDisabled()) break;
    await prev.click();
  }
  await story.getByRole('button', { name: 'IKE', exact: true }).click();
  await next();
  await expect(story.locator('.wrp-huge')).toHaveText('1');
  await expect(story.getByText('transakcję')).toBeVisible();

  await story.getByRole('button', { name: 'Zamknij podsumowanie' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('podsumowanie roku: zero zyskownych sprzedaży — „Dawca płynności”', async ({ page, context, user }) => {
  const y = Number(day().slice(0, 4)) - 1;
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'NVDA', qty: 1, avgPrice: 100, currency: 'USD' }],
    transactions: [
      { id: 'l1', type: 'BUY', symbol: 'CDR.WA', qty: 30, price: 300, currency: 'PLN', date: `${y}-01-10` },
      { id: 'l2', type: 'SELL', symbol: 'CDR.WA', qty: 10, price: 250, currency: 'PLN', date: `${y}-02-10` },
      { id: 'l3', type: 'SELL', symbol: 'CDR.WA', qty: 10, price: 240, currency: 'PLN', date: `${y}-03-10` },
      { id: 'l4', type: 'SELL', symbol: 'CDR.WA', qty: 10, price: 200, currency: 'PLN', date: `${y}-04-10` },
      { id: 'l5', type: 'BUY', symbol: 'NVDA', qty: 1, price: 100, currency: 'USD', date: `${y}-05-10` },
    ],
  });
  await openApp(page, user, { portfolioId: p.id, path: `/wrapped?y=${y}` });
  const story = page.getByRole('dialog', { name: 'Podsumowanie roku' });
  const next = () => story.getByRole('button', { name: 'Następny slajd' }).click();
  await next(); await next();
  await expect(story.getByText('ZERO')).toBeVisible();
  await expect(story.getByText('Mówiąc o porażkach…')).toBeVisible();
  for (let i = 0; i < 10 && !(await story.getByText('Twój status inwestorski:').isVisible()); i++) await next();
  await expect(story.getByText('Dawca płynności')).toBeVisible();
});

test('konto OKI: podatek od wartości (zagraniczne od pierwszej złotówki), bez PIT-38', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    name: 'Moje OKI', accountType: 'OKI',
    // 6200 zł (PKO) i 7200 zł (AAPL 10 × 200 × 3,6) → 46% aktywów złotowych
    holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }, { symbol: 'AAPL', qty: 10, avgPrice: 150, currency: 'USD' }],
    snapshots: { '2026-12-31': 200000, '2027-02-01': 200000 },
  });
  await page.clock.setFixedTime(new Date('2027-03-01T12:00:00'));
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const card = page.locator('.card', { hasText: 'OKI — podatek od wartości 2027' });
  await expect(card).toContainText(/200\s000\szł/);
  await expect(card).toContainText('46%');
  // 200 000 × (1 − 6200/13400) × 0,85% ≈ 913 zł; złotowe 92,5 tys. mieszczą się w limicie
  await expect(card).toContainText(/≈\s913\szł/);
  await page.goto('/analysis?tab=tax');
  await expect(page.locator('main')).toContainText('To konto OKI');
});

test('kalkulator OKI: akcje zagraniczne bez zwolnienia', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'AAPL', qty: 10, avgPrice: 150, currency: 'USD' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/oki' });
  const main = page.locator('main');
  await expect(main).toContainText(/Aktywa złotowe w portfelu\s*0%/i);
  // 100 000 zł, 10% rocznie → średnia ok. 104,9 tys. × 0,85% ≈ 892 zł
  await expect(main).toContainText(/Podatek od wartości aktywów\s*-89\d\szł/);
});

test('ryzyko straty, test kryzysowy i własny scenariusz', async ({ page, context, user }) => {
  // PKO 6200 zł, AAPL 10 × 200 × 3,6 = 7200 zł, gotówka 1600 zł → 15 000 zł
  const p = await seedPortfolio(context.request, {
    cash: { PLN: 1600 },
    holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }, { symbol: 'AAPL', qty: 10, avgPrice: 150, currency: 'USD' }],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/analysis?tab=risk' });
  const loss = page.locator('.card', { hasText: 'Ile możesz stracić' });
  await expect(loss).toContainText('VaR 95%');
  await expect(loss).toContainText(/−\d[\d\s]*\szł/);
  await expect(loss).toContainText('Skąd bierze się ryzyko');
  const stress = page.locator('.card', { hasText: 'Test kryzysowy' });
  // −20% akcji: (6200 + 7200) × −20% = −2680 zł, czyli −17,9%
  await expect(stress.getByTestId('shock-result')).toContainText(/−17,9%.*−2\s680\szł/);
  await stress.getByRole('slider').nth(2).fill('10');     // dolar +10%: 7200 × (0,8 × 1,1 − 1) = −864
  await expect(stress.getByTestId('shock-result')).toContainText(/−2\s104\szł/);
  await stress.getByRole('button', { name: 'Sprawdź na dawnych kryzysach' }).click();
  // notowania testowe obejmują tylko ostatni rok — uczciwy komunikat zamiast zmyślonych liczb
  await expect(stress).toContainText('Nie udało się pobrać dawnych notowań');
});

test('raport PDF z logo: pobiera prawdziwy plik i pamięta ustawienia', async ({ page, context, user }) => {
  const snapshots = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [day(-40 + i), 10000 + i * 20]));
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }], snapshots,
    extra: { bonds: [{ id: 'o1', type: 'EDO', name: 'EDO0136', purchaseDate: '2026-01-10', count: 10, firstYearRate: 5.6, margin: 2 }] },
    transactions: [{ id: 'b1', type: 'BUY', symbol: 'PKO.WA', qty: 100, price: 50, currency: 'PLN', date: day(-20) }],
  });
  await openApp(page, user, { portfolioId: p.id, path: `/report?m=${day(-1).slice(0, 4)}` });
  await page.getByRole('button', { name: 'Raport PDF' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Tytuł').fill('Zażółć gęślą jaźń');
  const logo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await modal.locator('input[type=file]').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(modal.getByRole('alert')).toContainText('PNG lub JPG');
  await modal.locator('input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: logo });
  await expect(modal.getByRole('img', { name: 'Logo' })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), modal.getByRole('button', { name: 'Pobierz PDF' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^raport-\d{4}\.pdf$/);
  const file = readFileSync(await download.path());
  expect(file.subarray(0, 5).toString()).toBe('%PDF-');
  expect(file.length).toBeGreaterThan(10_000);
  await expect(modal).toBeHidden();
  await page.getByRole('button', { name: 'Raport PDF' }).click();
  await expect(page.getByRole('dialog').getByLabel('Tytuł')).toHaveValue('Zażółć gęślą jaźń');
});

test('obligacje ROR i korporacyjne oraz PPK: dodanie, wycena, zapis na serwerze', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const bonds = page.locator('.card', { hasText: 'Obligacje' }).last();
  const add = async (type, fill) => {
    await bonds.getByRole('button', { name: 'Dodaj' }).click();
    const m = page.getByRole('dialog');
    await m.getByLabel('Typ').selectOption(type);
    await fill(m);
    await m.getByRole('button', { name: 'Zapisz' }).click();
    await expect(m).toBeHidden();
  };
  await add('ROR', async m => {
    await m.getByLabel('Seria').fill('ROR0427');
    await m.getByLabel('Ilość').fill('50');
    await m.getByLabel('Oproc. 1. miesiąca').fill('4');
  });
  await add('CORP', async m => {
    await m.getByLabel('Seria').fill('KRU0628');
    await m.getByLabel('Ilość').fill('5');
    await m.getByLabel('Data wykupu').fill(`${new Date().getFullYear() + 2}-06-15`);
    await m.getByLabel('Obecne oprocentowanie').fill('8');
    await m.getByLabel('Obecny kurs').fill('102');
  });
  await expect(bonds).toContainText('ROR · 1L');
  await expect(bonds).toContainText('na kursie +100,00');
  await expect(bonds).toContainText(/rentowność [67],\d\d%/);

  const assets = page.locator('.card', { hasText: 'Inne aktywa' }).last();
  await assets.getByRole('button', { name: 'Dodaj' }).click();
  const m = page.getByRole('dialog');
  await m.getByLabel('Nazwa').fill('PPK w pracy');
  await m.getByLabel('Kategoria').selectOption('ppk');
  await m.getByLabel('Wartość rachunku').fill('12000');
  await m.getByLabel('Suma Twoich wpłat').fill('4000');
  await m.getByLabel('Suma wpłat pracodawcy').fill('3000');
  await m.getByLabel('Suma dopłat państwa').fill('1000');
  await m.getByRole('button', { name: 'Zapisz' }).click();
  // (4000 + 70% × 3000) × (1,5 − 19% × 0,5) = 8570,5
  await expect(assets).toContainText(/zwrot dziś ≈ 8\s57[01] PLN/);
  await expect(m).toBeHidden();   // okno zamyka się dopiero po zapisie na serwerze
  await page.reload();
  await expect(page.locator('main')).toContainText(/zwrot dziś ≈ 8\s57[01] PLN/);
  const saved = await serverData(context.request, p.id);
  expect(saved.bonds.map(b => b.type)).toEqual(['ROR', 'CORP']);
  expect(saved.otherAssets[0].pension).toEqual({ own: 4000, employer: 3000, state: 1000 });
});

test('Twoje spółki a indeks: porównanie i pominięte spółki bez historii', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'AAPL', qty: 10, avgPrice: 100, currency: 'USD' }, { symbol: 'MSFT', qty: 5, avgPrice: 300, currency: 'USD' }],
    transactions: [{ id: 'pv1', type: 'BUY', symbol: 'AAPL', qty: 10, price: 100, currency: 'USD', date: day(-100) }],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/analysis?tab=overview' });
  const card = page.locator('.card', { hasText: 'Twoje spółki a indeks' });
  // Kupno po 100 $, dziś 200 $, indeks przez 100 dni urósł o kilkanaście procent.
  await expect(card).toContainText('Wybór spółek dał Ci więcej niż indeks');
  await expect(card).toContainText('1 z 1');
  await expect(card).toContainText('wobec S&P 500');
  await expect(card).toContainText('Bez porównania: MSFT');
});

test('kalendarz spółek: wyniki, dzień odcięcia i wypłaty, brak daty i awaria źródła', async ({ page, context, user }) => {
  const soon = day(2), later = day(4);
  await context.route(/\/api\/calendar\/earnings/, route => route.fulfill({ json: {
    events: [{ symbol: 'AAPL', date: soon, estimated: true }], noDate: ['PKO.WA'], noSource: ['ASML.AS'], failed: ['CDR.WA'],
  } }));
  await context.route(/\/api\/dividends\/upcoming/, route => route.fulfill({ json: [{ symbol: 'PKO.WA', exDate: soon, payDate: later, amount: 5.48, amountApprox: true, currency: 'PLN' },
    { symbol: 'CDR.WA', exDate: soon, payDate: null, amount: 1, proposed: true, currency: 'PLN' }] }));
  const p = await seedPortfolio(context.request, { holdings: ['PKO.WA', 'CDR.WA', 'AAPL'].map(symbol => ({ symbol, qty: 5, avgPrice: 50, currency: symbol === 'AAPL' ? 'USD' : 'PLN' })) });
  await openApp(page, user, { portfolioId: p.id, path: '/calendar' });
  const main = page.locator('main');
  const go = async iso => { if (iso.slice(0, 7) !== day(0).slice(0, 7)) await page.getByRole('button', { name: 'Następny miesiąc' }).click(); };
  await go(soon);
  await expect(main).toContainText(/AAPL\s*Wyniki finansowe\s*termin orientacyjny/);
  await expect(main).toContainText(/PKO\.WA\s*dzień odcięcia dywidendy\s*≈ 5,48 PLN/);
  await expect(main).toContainText('Źródło nie podało dat wyników dla: CDR.WA.');
  await expect(main).toContainText('Bez podanej daty wyników: PKO.WA.');
  await expect(main).toContainText(/CDR\.WA\s*dzień odcięcia dywidendy\s*1,00 PLN\s*propozycja zarządu/);
  await expect(main).toContainText('Terminy wyników mamy dla spółek z GPW i USA. Bez terminów: ASML.AS.');
  if (later.slice(0, 7) !== soon.slice(0, 7)) await page.getByRole('button', { name: 'Następny miesiąc' }).click();
  await expect(main).toContainText(/PKO\.WA\s*wypłata dywidendy\s*≈ 5,48 PLN/);
});

test('kalendarz pokazuje odsetki i wykup obligacji', async ({ page, context, user }) => {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 1, avgPrice: 50, currency: 'PLN' }],
    extra: { bonds: [{ id: 'k1', type: 'CORP', name: 'KRU0628', purchaseDate: day(-100), maturityDate: today, count: 5, nominal: 1000, firstYearRate: 8, couponsPerYear: 2, buyPrice: 100, price: 101 }] },
  });
  await openApp(page, user, { portfolioId: p.id, path: '/calendar' });
  // 5 × (1000 + 40 × 0,81) = 5162 zł w dniu wykupu
  await expect(page.locator('main')).toContainText(/KRU0628\s*wykup z odsetkami \(po podatku\)\s*≈ 5\s162,00 zł/);
});

test('Alokacja: cały majątek z obligacjami, gotówką i PPK', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 50, avgPrice: 50, currency: 'PLN' }, { symbol: 'ETFBW20TR.WA', qty: 31, avgPrice: 50, currency: 'PLN' }], cash: { PLN: 800 },   // po 3100 zł
    extra: {
      bonds: [{ id: 'w1', type: 'TOS', name: 'TOS1229', purchaseDate: day(0), count: 20, firstYearRate: 4.4 }],   // 2000 zł
      otherAssets: [{ id: 'w2', name: 'PPK', category: 'ppk', value: 1000, currency: 'PLN', note: '', updatedAt: day(0) }],
    },
  });
  await openApp(page, user, { portfolioId: p.id, path: '/analysis?tab=allocation' });
  const card = page.locator('.card', { hasText: 'Cały majątek' });
  await expect(card).toContainText(/Akcje\s*3\s100 zł\s*31,0%/);
  await expect(card).toContainText(/ETF-y\s*3\s100 zł\s*31,0%/);
  await expect(card).toContainText(/Obligacje skarbowe\s*2\s000 zł\s*20,0%/);
  await expect(card).toContainText(/PPK i PPE\s*1\s000 zł\s*10,0%/);
  await expect(card).toContainText(/Gotówka\s*800 zł\s*8,0%/);
});

test('Start z samymi obligacjami i PPK: karta, wykres i Analiza zamiast „Brak danych”', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    cash: { PLN: 1000 },
    extra: {
      bonds: [{ id: 's1', type: 'TOS', name: 'TOS0629', purchaseDate: day(-200), count: 100, firstYearRate: 5 }],
      otherAssets: [{ id: 's2', name: 'PPK w pracy', category: 'ppk', value: 12000, currency: 'PLN', note: '', updatedAt: day(0), pension: { own: 5000, employer: 4000, state: 1000 } }],
    },
  });
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  const main = page.locator('main');
  const card = page.locator('.card', { hasText: 'Obligacje i inne aktywa' });
  await expect(card).toContainText(/PPK w pracy\s*PPK\s*12\s000 zł\s*\+2\s000 zł/);
  await expect(card).toContainText(/TOS0629\s*Obligacje skarbowe\s*10\s22\d zł\s*\+22\d zł/);
  await expect(main).not.toContainText('Brak danych portfela');
  await expect(main).not.toContainText('Za mało danych historycznych');
  await page.goto('/analysis');
  await expect(main).toContainText('Cały majątek');
  // FIRE liczy całość: 1000 + 12 000 + ok. 10 27x zł; bez PPK po odznaczeniu.
  await main.getByLabel('Miesięczne wydatki').fill('5000');
  await expect(main).toContainText(/Obecny majątek\s*23\s22\d zł/);
  await main.getByRole('button', { name: /^PPK i PPE/ }).click();
  await expect(main).toContainText(/Obecny majątek\s*11\s22\d zł/);
});

test('widget: do wyboru same akcje i gotówka albo cały majątek, bez nowego skryptu', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    cash: { PLN: 1000 },
    extra: {
      bonds: [{ id: 'wd1', type: 'TOS', name: 'TOS', purchaseDate: day(0), count: 20, firstYearRate: 4.4 }],
      otherAssets: [{ id: 'wd2', name: 'PPK', category: 'ppk', value: 3000, currency: 'PLN', note: '', updatedAt: day(0) }],
    },
  });
  await openApp(page, user, { portfolioId: p.id, path: '/settings' });
  await expect(page.getByText('Kwota w widgecie')).toHaveCount(0);      // dopiero przy włączonym widgecie
  await page.getByRole('button', { name: 'Utwórz klucz i skrypt' }).click();
  const token = (await page.getByRole('textbox', { name: 'Skrypt widgetu' }).inputValue()).match(/const TOKEN = "(mfw_[A-Za-z0-9_-]+)"/)[1];
  const anon = await (await import('@playwright/test')).request.newContext({ baseURL: page.url().replace(/\/settings.*/, '') });
  const value = async () => (await (await anon.get('/api/widget', { headers: { Authorization: `Bearer ${token}`, 'X-Forwarded-For': '10.87.3.2' } })).json()).value;
  expect(await value()).toBe(1000);
  const pick = async (name, n) => {
    await page.getByRole('radio', { name }).or(page.getByRole('button', { name })).first().click();
    await expect.poll(value).toBe(n);                                   // od razu, bez czekania na pamięć podręczną
  };
  await pick('Cały majątek', 6000);
  await page.reload();
  await expect(page.getByText('Kwota w widgecie')).toBeVisible();
  await pick('Akcje i gotówka', 1000);
  await anon.dispose();
});

test('powiadomienia o wyniku: wybór między akcjami a całym majątkiem', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { cash: { PLN: 1000 } });
  const cfg = async () => (await context.request.get('/api/portfolio-alert')).json();
  await openApp(page, user, { portfolioId: p.id, path: '/settings' });
  const pick = page.getByRole('radiogroup', { name: /^Kwoty w podsumowaniu/ }).or(page.getByRole('group', { name: /^Kwoty w podsumowaniu/ }));
  await page.getByRole('main').getByRole('button', { name: 'Powiadomienia' }).click();
  await expect(page.getByText(/^Podsumowanie tygodnia/)).toBeVisible();
  await expect(pick).toHaveCount(0);                                    // dopiero przy włączonym podsumowaniu albo raporcie
  await context.request.post('/api/portfolio-alert', { data: { ...await cfg(), weeklySummary: true } });
  expect((await cfg()).wholeWealth).toBe(false);
  await page.reload();
  await pick.getByText('Cały majątek').click();
  await expect.poll(async () => (await cfg()).wholeWealth).toBe(true);
  // starszy klient nie zna tego pola i nie może go skasować
  const { wholeWealth: _, ...old } = await cfg();
  await context.request.post('/api/portfolio-alert', { data: old });
  expect((await cfg()).wholeWealth).toBe(true);
});

test('Portfel: wykres obsunięcia od szczytu, wpłata nie jest nowym szczytem', async ({ page, context, user }) => {
  const at = i => day(-10 + i);
  // 1000 → 1200 (szczyt) → 900 (300 z 1200 = −25%), potem wpłata 1000: 300 z 2200 = −13,6%.
  const total = [1000, 1200, 1000, 900, 1900, 1900], capital = [1000, 1000, 1000, 1000, 2000, 2000];
  const map = list => Object.fromEntries(list.map((v, i) => [at(i), v]));
  const p = await seedPortfolio(context.request, {
    // Dziś na żywo: 10 × 62 + 1280 = 1900, wpłacone 720 + 1280 = 2000 — jak ostatni zapis.
    holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 72, currency: 'PLN' }], cash: { PLN: 1280 },
    snapshots: map(total), extra: { snapshotsCapital: map(capital), snapshotsInvested: map(capital) },
  });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const card = page.locator('.card', { hasText: 'Obsunięcie od szczytu' });
  await expect(card).toContainText(/Teraz -13,6% od szczytu/);
  await expect(card).toContainText('Największe: -25,0%');
  await expect(card.locator('.recharts-area-curve')).toBeVisible();
  // Kwota: zysk spadł z +200 do −100; wybór zostaje po odświeżeniu.
  await card.getByRole('button', { name: 'zł', exact: true }).click();
  await expect(card).toContainText(/Teraz -300 zł od szczytu/);
  await page.reload();
  await expect(card).toContainText('Największe: -300 zł');
});

test('Start pod siebie: ukrycie, kolejność, zapis i powrót do domyślnych', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    cash: { PLN: 1000 },
    holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }, { symbol: 'AAPL', qty: 2, avgPrice: 150, currency: 'USD' }],
    snapshots: { [day(-40)]: 3000, [day(-20)]: 3300, [day(-1)]: 3150 },
    extra: { snapshotsCapital: { [day(-40)]: 2800, [day(-20)]: 2800, [day(-1)]: 2800 } },
  });
  const main = page.locator('main');
  const title = text => main.locator('.card-title', { hasText: text });
  const above = async (a, b) => (await title(a).boundingBox()).y < (await title(b).boundingBox()).y;
  const dialog = page.getByRole('dialog');
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  await expect(title('Mapa portfela')).toBeVisible();
  expect(await above('Mapa portfela', 'Alokacja sektorowa')).toBe(true);
  const idx = main.locator('.card', { hasText: 'Ty na tle indeksów' });
  await expect(idx).toContainText(/Twój wynik \+\d+ zł/);
  for (const name of [/^WIG20 [+-][\d\s]+ zł/, /^S&P 500 [+-][\d\s]+ zł/, /^NASDAQ [+-][\d\s]+ zł/]) await expect(idx.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
  const lines = idx.locator('svg path[stroke-dasharray]');
  await expect(lines).toHaveCount(3);
  await idx.getByRole('button', { name: /^NASDAQ/ }).click();
  await expect(lines).toHaveCount(2);
  await expect(title('Obsunięcie od szczytu')).toBeVisible();
  await page.getByRole('button', { name: 'Dostosuj', exact: true }).click();
  await dialog.getByRole('checkbox', { name: 'Mapa portfela' }).uncheck();
  for (let i = 0; i < 11; i++) await dialog.getByRole('button', { name: 'W górę: Alokacja sektorowa' }).click();
  await expect(dialog.getByRole('button', { name: 'W górę: Alokacja sektorowa' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Gotowe' }).click();
  await page.reload();
  await expect(title('Alokacja sektorowa')).toBeVisible();
  await expect(title('Mapa portfela')).toHaveCount(0);
  expect(await above('Alokacja sektorowa', 'Top ruchy dzisiaj')).toBe(true);
  await page.getByRole('button', { name: 'Dostosuj', exact: true }).click();
  await dialog.getByRole('button', { name: 'Przywróć domyślne' }).click();
  await dialog.getByRole('button', { name: 'Gotowe' }).click();
  await expect(title('Mapa portfela')).toBeVisible();

  // Telefon ma własny układ.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole('button', { name: 'Dostosuj Start' }).click();
  await expect(title('Ty na tle indeksów')).toHaveCount(0);                       // na telefonie domyślnie ukryte
  await dialog.getByRole('checkbox', { name: 'Alokacja sektorowa' }).uncheck();
  await dialog.getByRole('checkbox', { name: 'Ty na tle indeksów' }).check();
  await dialog.getByRole('button', { name: 'Gotowe' }).click();
  await expect(title('Alokacja sektorowa')).toHaveCount(0);
  await expect(title('Ty na tle indeksów')).toBeVisible();
  await expect(title('Twoje spółki')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload();
  await expect(title('Alokacja sektorowa')).toBeVisible();
});

test('Portfel pod siebie: ukryte karty i sekcje, reset układu', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }] });
  const main = page.locator('main');
  const title = text => main.locator('.card-title', { hasText: text });
  const dialog = page.getByRole('dialog');
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  await expect(main.getByText('Skarbowe (wycena z inflacją')).toBeVisible();
  await page.getByRole('button', { name: 'Edytuj układ' }).click();
  await page.getByRole('button', { name: 'Karty', exact: true }).click();
  await dialog.getByRole('checkbox', { name: 'Skład portfela' }).uncheck();
  await dialog.getByRole('checkbox', { name: 'Obligacje' }).uncheck();
  await dialog.getByRole('button', { name: 'Gotowe' }).click();
  await page.reload();
  await expect(title('Statystyki')).toBeVisible();
  await expect(title('Skład portfela')).toHaveCount(0);
  await expect(main.getByText('Skarbowe (wycena z inflacją')).toHaveCount(0);
  await page.getByRole('button', { name: 'Edytuj układ' }).click();
  await page.getByRole('button', { name: 'Resetuj układ' }).click();
  await expect(title('Skład portfela')).toBeVisible();
});

test('Portfel: przeciąganie kart, a karta włączona ponownie wraca w swoim rozmiarze', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }] });
  await page.setViewportSize({ width: 1280, height: 1600 });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const card = name => page.locator('.react-grid-item', { hasText: name });
  const box = async name => { const b = await card(name).boundingBox(); return [b.x, b.width, b.height].map(Math.round); };
  const show = async (name, on) => {
    await page.getByRole('button', { name: 'Karty', exact: true }).click();
    await page.getByRole('dialog').getByRole('checkbox', { name }).setChecked(on);
    await page.getByRole('dialog').getByRole('button', { name: 'Gotowe' }).click();
  };
  const [x, w, h] = await box('Skład portfela');
  await page.getByRole('button', { name: 'Edytuj układ' }).click();
  const head = await card('Skład portfela').locator('.card-head').boundingBox();
  await page.mouse.move(head.x + 40, head.y + 14);
  await page.mouse.down();
  await page.mouse.move(head.x + 540, head.y + 14, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await box('Skład portfela'))[0]).toBeGreaterThan(x + 400);
  // Karta dojeżdża na miejsce animacją — mierzymy, gdy już stoi.
  await card('Skład portfela').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished.catch(() => {}))));
  const moved = await box('Skład portfela');
  await show('Skład portfela', false);
  await expect(card('Skład portfela')).toHaveCount(0);
  await show('Skład portfela', true);
  await expect.poll(() => box('Skład portfela')).toEqual(moved);
  await page.reload();
  await expect.poll(() => box('Skład portfela')).toEqual([moved[0], w, h]);

  // Układ zepsuty wcześniejszym błędem (karta 1×1) naprawia się sam.
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find(key => key.includes('dash_layout'));
    localStorage.setItem(k, JSON.stringify(JSON.parse(localStorage.getItem(k)).map(i => (i.i === 'pie' ? { ...i, w: 1, h: 1 } : i))));
  });
  await page.reload();
  await expect.poll(async () => (await box('Skład portfela')).slice(1)).toEqual([w, h]);
});

test('Historia i Raporty: cały majątek albo same akcje i gotówka', async ({ page, context, user }) => {
  const dates = Array.from({ length: 60 }, (_, i) => day(-60 + i));
  const flat = v => Object.fromEntries(dates.map(d => [d, v]));
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }], cash: { PLN: 380 },
    snapshots: flat(1000),
    extra: {
      snapshotsCapital: flat(900), snapshotsInvested: flat(500),
      bonds: [{ id: 'h1', type: 'TOS', name: 'TOS', purchaseDate: day(-400), count: 100, firstYearRate: 0 }],     // 10 000 zł, bez odsetek
      otherAssets: [{ id: 'h2', name: 'Mieszkanie', category: 'real_estate', value: 500000, currency: 'PLN', note: '', updatedAt: day(0) }],
    },
  });
  await openApp(page, user, { portfolioId: p.id, path: '/history' });
  const main = page.locator('main');
  await expect(main).toContainText(/511\s\d{3},\d\d zł/);                     // 1000 + 10 000 + 500 000
  await expect(main).toContainText('Procenty liczymy bez aktywów');
  await main.getByRole('radio', { name: 'Akcje i gotówka' }).or(main.getByRole('button', { name: 'Akcje i gotówka' })).first().click();
  await expect(main).not.toContainText(/511\s\d{3}/);
  // Wybór działa też w Raportach i zostaje po odświeżeniu.
  await page.goto(`/report?m=${day(-1).slice(0, 7)}`);
  await expect(main).toContainText(/Wartość na koniec\s*1\s\d{3} zł/);
  await main.getByRole('radio', { name: 'Cały majątek' }).or(main.getByRole('button', { name: 'Cały majątek' })).first().click();
  await expect(main).toContainText(/Wartość na koniec\s*511\s\d{3} zł/);
});

test('raport z powiadomienia: wszystkie portfele i ten sam zakres, zapisany wybór bez zmian', async ({ page, context, user }) => {
  const dates = Array.from({ length: 60 }, (_, i) => day(-60 + i));
  const flat = v => Object.fromEntries(dates.map(d => [d, v]));
  const seed = (name, id, v) => seedPortfolio(context.request, {
    name, holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }], snapshots: flat(v),
    extra: { snapshotsCapital: flat(v), snapshotsInvested: flat(500),
      bonds: [{ id, type: 'TOS', name: 'TOS', purchaseDate: day(-400), count: 100, firstYearRate: 0 }] },         // 10 000 zł, bez odsetek
  });
  const p = await seed('Pierwszy', 'n1', 1000);
  await openApp(page, user, { portfolioId: p.id, path: '/history' });
  const main = page.locator('main');
  const month = day(-31).slice(0, 7);
  const chosen = name => main.getByRole('radio', { name, checked: true }).or(main.getByRole('button', { name, pressed: true }));
  // Jeden portfel: zostaje otwarty (widok wszystkich jest tylko do odczytu).
  await page.goto(`/report?m=${month}&scope=listed`);
  await expect(main).toContainText(/Wartość na koniec\s*1\s000 zł/);
  expect(await page.evaluate(() => localStorage.getItem('myfund_active_portfolio'))).toBe(p.id);
  await seed('Drugi', 'n2', 2000);
  await page.goto(`/report?m=${month}&scope=listed`);
  await expect(main).toContainText(/Wartość na koniec\s*3\s000 zł/);
  await expect(page).toHaveURL(new RegExp(`/report\\?m=${month}$`));
  await page.goto('/history');                                          // bez linku: zapisany wybór, czyli cały majątek
  await expect(chosen('Cały majątek')).toBeVisible();
  await page.goto(`/report?m=${month}&scope=all`);
  await expect(main).toContainText(/Wartość na koniec\s*23\s000 zł/);
});

test('obligacje: odsetki do gotówki ze Startu, wykup części i cofnięcie, historia zostaje', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    cash: { PLN: 100 },
    extra: { bonds: [
      { id: 'r1', type: 'CORP', name: 'KRU', purchaseDate: day(-200), maturityDate: day(355), count: 10, nominal: 1000, firstYearRate: 8, couponsPerYear: 1, buyPrice: 100, price: 100 },
      { id: 'r2', type: 'TOS', name: 'TOS', purchaseDate: day(-300), count: 10, firstYearRate: 5 },
    ] },
  });
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  // Kupon KRU sprzed ok. 10 dni: 10 × 80 zł − 19% = 648 zł
  const todo = page.locator('main').getByText('Odsetki z obligacji do dopisania:').locator('..');
  await expect(todo).toContainText('KRU 648,00 zł');
  await page.getByRole('button', { name: 'Dopisz do gotówki' }).click();
  await expect(page.getByText('Odsetki z obligacji do dopisania:')).toHaveCount(0);
  await expect.poll(async () => (await serverData(context.request, p.id)).cash.PLN).toBeCloseTo(748, 2);

  await page.goto('/portfolio');
  await page.getByRole('button', { name: 'Wykup: TOS' }).click();
  const dlg = page.getByRole('dialog');
  const full = Number(await dlg.getByLabel('Kwota na konto').inputValue());
  expect(full).toBeGreaterThan(1000);
  await dlg.getByLabel('Ilość').fill('4');
  expect(Number(await dlg.getByLabel('Kwota na konto').inputValue())).toBeCloseTo(full * 0.4, 1);
  await dlg.getByLabel('Kwota na konto').fill('420');
  await dlg.getByRole('button', { name: 'Wykup', exact: true }).click();
  await expect(dlg).toBeHidden();
  let d = await serverData(context.request, p.id);
  expect(d.cash.PLN).toBeCloseTo(1168, 2);
  expect(d.bonds.filter(b => b.name === 'TOS').map(b => [b.count, b.closed?.amount ?? null])).toEqual([[6, null], [4, 420]]);
  expect(d.transactions.map(x => x.kind)).toEqual(['interest', 'bond_redeem']);
  await page.getByText('Wykupione: 1').click();
  await page.getByRole('button', { name: 'Cofnij wykup: TOS' }).click();
  await expect(page.getByText(/^Wykupione/)).toHaveCount(0);
  await expect.poll(async () => (await serverData(context.request, p.id)).cash.PLN).toBeCloseTo(748, 2);
  d = await serverData(context.request, p.id);
  expect(d.transactions).toHaveLength(1);
  expect(d.bonds.every(b => !b.closed)).toBe(true);
});

test('historia wartości PPK: nowa i dawna kwota, poprawianie, bez zmiany obecnej', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    extra: { otherAssets: [{ id: 'v1', name: 'PPK', category: 'ppk', value: 10000, currency: 'PLN', note: '', updatedAt: day(-60), pension: { own: 5000, employer: 3000, state: 1000 } }] },
  });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const edit = async fields => {
    await page.getByRole('button', { name: 'Edytuj: PPK' }).click();
    const m = page.getByRole('dialog');
    for (const [label, v] of Object.entries(fields)) await m.getByLabel(label).fill(v);
    await m.getByRole('button', { name: 'Zapisz' }).click();
    await expect(m).toBeHidden();
    return (await serverData(context.request, p.id)).otherAssets[0];
  };
  let a = await edit({ 'Wartość rachunku': '11000', 'Suma Twoich wpłat': '5400' });
  expect(a.value).toBe(11000);
  expect(a.history).toEqual([{ date: day(-60), value: 10000, paid: 9000 }, { date: expect.any(String), value: 11000, paid: 9400 }]);
  // Dawna wartość: trafia do historii, obecna i suma wpłat zostają.
  a = await edit({ 'Wartość rachunku': '7000', 'Suma Twoich wpłat': '3000', 'Wartość na dzień': day(-200) });
  expect([a.value, a.pension.own]).toEqual([11000, 5400]);
  expect(a.history.map(h => h.value)).toEqual([7000, 10000, 11000]);
  await page.getByRole('button', { name: 'Edytuj: PPK' }).click();
  await page.getByText('Zapisane wartości: 3').click();
  await page.getByRole('dialog').getByRole('button', { name: /^Usuń: / }).last().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect.poll(async () => (await serverData(context.request, p.id)).otherAssets[0].history.map(h => h.value)).toEqual([10000, 11000]);
});

test('krypto kupione za złotówki wycenione z kursu w dolarach', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'BTC', qty: 0.1, avgPrice: 300000, currency: 'PLN', assetType: 'crypto' }],
    transactions: [{ id: 'k1', type: 'BUY', symbol: 'BTC', qty: 0.1, price: 300000, currency: 'PLN', date: day(-40) }],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  // 0,1 × 90 000 $ × 3,6 = 32 400 zł, koszt 30 000 zł
  await expect(page.getByText(/32\s400/).first()).toBeVisible();
  await expect(page.getByText(/9\s000,00/)).toHaveCount(0);
});

test('sprawozdania wgrane ręcznie widzi tylko ten, kto je wgrał', async ({ context, user, playwright, baseURL, ip }) => {
  expect(user.username).toBeTruthy();
  const sym = `T${Date.now().toString(36).toUpperCase()}`.slice(0, 12) + '.XX';
  const data = { period: 'annual', currency: 'PLN', valuation: { sharesOutstanding: 10e6 },
    periods: [{ label: '2025', date: '2025-12-31', revenue: 500e6, netIncome: 50e6, equity: 200e6 }] };
  expect((await context.request.post('/api/financials/manual', { data: { symbol: sym, period: 'annual', data } })).ok()).toBeTruthy();
  const mine = await (await context.request.get(`/api/financials?symbol=${sym}&period=annual`)).json();
  expect(mine).toMatchObject({ source: 'manual', periods: [{ revenue: 500e6 }] });
  const other = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { 'X-Forwarded-For': `${ip}9`.slice(0, 15) } });
  await other.post('/api/register', { data: { username: `${user.username}b`.slice(0, 40), password: 'Haslo-testowe-123' } });
  expect((await other.get(`/api/financials?symbol=${sym}&period=annual`)).status()).toBe(404);
  await other.dispose();
});

test('fundusz TFI: wybór po nazwie, wycena jednostki', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 1, avgPrice: 50, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  await page.getByRole('main').getByRole('button', { name: 'Dodaj', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Fundusze TFI' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel(/^Fundusz/).fill('pko europ');
  await dlg.getByRole('button', { name: /PKO Akcji Dużych Spółek/ }).click();
  await expect(dlg).toContainText('PCS61.TFI');
  await dlg.getByLabel(/^Liczba jednostek/).fill('10');
  await expect(dlg.getByLabel(/^Cena jednostki/)).toHaveValue('274.94');
  if (process.env.SHOT) await page.screenshot({ path: '/tmp/shot_fund.png' });
  await dlg.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect.poll(async () => (await serverData(context.request, p.id)).portfolio.holdings.find(h => h.symbol === 'PCS61.TFI')).toMatchObject({ qty: 10, assetType: 'fund', currency: 'PLN' });
});

test('porównanie IKE, IKZE, OKI i zwykłego konta', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/accounts' });
  const card = key => page.locator(`[data-account="${key}"]`);
  // 500 zł × 12 × 30 lat = 180 000 zł; od 65. roku życia IKZE i IKE bez kary
  await expect(page.locator('main')).toContainText(/Przez 30 lat wpłacisz 180\s000\szł/);
  await expect(card('ike')).toContainText('Bez podatku od zysku');
  await expect(card('ikze')).toContainText(/720\szł zwrotu z PIT/);
  await expect(page.getByText('Wypłata przed czasem')).toHaveCount(0);
  // wypłata w wieku 50 lat: IKE i IKZE tracą zalety, najlepsze jest OKI
  await page.getByLabel('Wypłacę w wieku').fill('50');
  await expect(page.getByText('Wypłata przed czasem')).toHaveCount(2);
  await expect(page.locator('[data-account]').first()).toHaveAttribute('data-account', 'oki');
  if (process.env.SHOT) { await page.getByLabel('Wypłacę w wieku').fill('65'); await page.waitForTimeout(300); await page.screenshot({ path: process.env.SHOT, fullPage: true }); }
});

test('raport za miniony okres: bez spółek kupionych dopiero po nim', async ({ page, context, user }) => {
  const pf = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'AAPL', qty: 5, avgPrice: 100, currency: 'USD' }, { symbol: 'PKO.WA', qty: 5, avgPrice: 50, currency: 'PLN' }],
    transactions: [{ id: 'p1', type: 'BUY', symbol: 'PKO.WA', qty: 5, price: 50, currency: 'PLN', date: day(0) }],
    snapshots: Object.fromEntries(Array.from({ length: 70 }, (_, i) => [day(-70 + i), 2500 + i])),
  });
  await openApp(page, user, { portfolioId: pf.id, path: '/report' });
  await expect(page.locator('main')).toContainText('AAPL', { timeout: 20_000 });
  await expect(page.locator('main')).not.toContainText('PKO');
});

test('Historia: portfel i kilka indeksów na jednym wykresie, ukrywanie linii, dodatkowy indeks', async ({ page, context, user }) => {
  const dates = Array.from({ length: 200 }, (_, i) => day(i - 200));
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 20, avgPrice: 50, currency: 'PLN' }],
    snapshots: Object.fromEntries(dates.map((d, i) => [d, 1000 + i * 1.2 + 40 * Math.sin(i / 9)])),
    extra: { snapshotsCapital: Object.fromEntries(dates.map(d => [d, 1000])) },
  });
  await openApp(page, user, { portfolioId: p.id, path: '/history' });
  const card = page.locator('.card', { has: page.locator('.card-title', { hasText: 'Stopa zwrotu' }) });
  const lines = card.locator('path[stroke-dasharray]'), chip = name => card.getByRole('button', { name });
  await expect(card).toContainText('Twój wynik +24,00%');                          // 20 × 62 = 1240 z 1000
  for (const name of [/^WIG [+-]?\d+,\d\d%/, /^S&P 500 [+-]?\d+,\d\d%/, /^NASDAQ [+-]?\d+,\d\d%/]) await expect(chip(name)).toHaveAttribute('aria-pressed', 'true');
  await expect(lines).toHaveCount(3);
  await chip(/^NASDAQ/).click();
  await expect(lines).toHaveCount(2);
  await page.getByLabel('Porównaj z').selectOption('PL:MWIG40TR');                 // spoza stałej trójki: dochodzi jako czwarta
  await expect(chip(/^mWIG40 [+-]?\d/)).toBeVisible();
  await expect(lines).toHaveCount(3);
  await page.reload();
  await expect(chip(/^NASDAQ/)).toHaveAttribute('aria-pressed', 'false');          // wybór zostaje
  await page.getByLabel('Porównaj z').selectOption('^XCMP');                       // wybrany z listy wraca na wykres
  await expect(chip(/^NASDAQ/)).toHaveAttribute('aria-pressed', 'true');
  await expect(lines).toHaveCount(3);
});
