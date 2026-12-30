// Pozycje: dodanie (podpowiedzi + waluta z notowania), dokupienie, sprzedaż,
// edycja, dywidenda, usunięcie — po każdym kroku stan na serwerze.
import { test, expect, seedPortfolio, serverData, openApp, rowMenu, toasts, day, confirm } from './fixtures.js';

const holding = (d, sym) => d.portfolio.holdings.find(h => h.symbol === sym);

test('cykl życia pozycji: dodaj → dokup → sprzedaj → edytuj → dywidenda → usuń', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { name: 'Główny', cash: { USD: 10000 } });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });

  // Dodanie: podpowiedź symbolu, waluta z notowania (USD)
  // Pusty portfel: „Dodaj spółkę” od razu otwiera formularz.
  await page.getByRole('button', { name: 'Dodaj spółkę' }).click();
  const add = page.getByRole('dialog');
  await expect(add.getByText('Dodaj spółkę do portfela')).toBeVisible();
  await add.getByPlaceholder(/np\. AAPL/).fill('AAP');
  await add.getByRole('option', { name: /AAPL/ }).first().click();
  await add.getByLabel(/Ilość akcji/).fill('10');
  await add.getByLabel(/Cena zakupu/).fill('180');
  await expect(add.getByRole('combobox', { name: /Waluta/ }).or(add.locator('select')).first()).toHaveValue('USD');
  await add.getByRole('button', { name: 'Dodaj do portfela' }).click();
  await expect(add).toBeHidden();
  await expect(page.locator('table tbody tr').filter({ hasText: 'AAPL' })).toBeVisible();
  let d = await serverData(context.request, p.id);
  expect(holding(d, 'AAPL')).toMatchObject({ qty: 10, avgPrice: 180, currency: 'USD' });
  expect(d.transactions.filter(t => t.type === 'BUY')).toHaveLength(1);

  // Dokupienie po 200 → średnia 190
  await (await rowMenu(page, 'AAPL')).getByRole('menuitem', { name: 'Kup więcej' }).click();
  const more = page.getByRole('dialog');
  await more.getByLabel(/Ilość akcji/).fill('10');
  await more.getByLabel(/Cena zakupu/).fill('200');
  await more.getByRole('button', { name: 'Dodaj do portfela' }).click();
  await expect(more).toBeHidden();
  await expect.poll(async () => holding(await serverData(context.request, p.id), 'AAPL')).toMatchObject({ qty: 20, avgPrice: 190 });

  // Sprzedaż 5 po 210
  await (await rowMenu(page, 'AAPL')).getByRole('menuitem', { name: 'Sprzedaj' }).click();
  const sell = page.getByRole('dialog');
  await sell.getByLabel(/Ilość akcji/).fill('5');
  await sell.getByLabel(/Cena sprzedaży/).fill('210');
  await sell.getByRole('button', { name: /^Sprzedaj/ }).last().click();
  await expect(sell).toBeHidden();
  d = await serverData(context.request, p.id);
  expect(holding(d, 'AAPL').qty).toBe(15);
  expect(d.transactions.filter(t => t.type === 'SELL')).toHaveLength(1);

  // Sprzedaż większa niż stan — odrzucona
  await (await rowMenu(page, 'AAPL')).getByRole('menuitem', { name: 'Sprzedaj' }).click();
  const over = page.getByRole('dialog');
  await over.getByLabel(/Ilość akcji/).fill('500');
  await over.getByLabel(/Cena sprzedaży/).fill('210');
  await over.getByRole('button', { name: /^Sprzedaj/ }).last().click();
  await expect(over.locator('[role=alert], .text-down').first()).toBeVisible();
  await page.keyboard.press('Escape');
  expect(holding(await serverData(context.request, p.id), 'AAPL').qty).toBe(15);

  // Edycja średniej
  await (await rowMenu(page, 'AAPL')).getByRole('menuitem', { name: 'Edytuj pozycję' }).click();
  const edit = page.getByRole('dialog');
  await edit.locator('input[inputmode=decimal]').nth(1).fill('185');
  await edit.getByRole('button', { name: /Zapisz/ }).click();
  await expect(edit).toBeHidden();
  await expect.poll(async () => holding(await serverData(context.request, p.id), 'AAPL').avgPrice).toBe(185);

  // Dywidenda 0,25 USD na akcję
  await (await rowMenu(page, 'AAPL')).getByRole('menuitem', { name: 'Dywidenda' }).click();
  const div = page.getByRole('dialog');
  await div.getByLabel(/Ex-date/).fill(day(-10));
  await div.getByLabel(/Kwota \/ akcję/).fill('0.25');
  // Podatek wypełnia się szacunkiem: 15 akcji × 0,25 USD × 15% (podatek u źródła w USA)
  await expect(div.getByLabel('Podatek pobrany')).toHaveValue('0.56');
  await div.getByRole('button', { name: /Zapisz/ }).click();
  await expect(div).toBeHidden();
  await expect.poll(async () => (await serverData(context.request, p.id)).transactions.filter(t => t.type === 'DIV').length).toBe(1);

  // Usunięcie pozycji — historia zostaje
  await (await rowMenu(page, 'AAPL')).getByRole('menuitem', { name: 'Usuń pozycję' }).click();
  await confirm(page);
  await expect(page.locator('table tbody tr').filter({ hasText: 'AAPL' })).toHaveCount(0);
  // Usunięcie jest optymistyczne — ekran zmienia się przed odpowiedzią serwera.
  await expect.poll(async () => holding(await serverData(context.request, p.id), 'AAPL')).toBeUndefined();
  d = await serverData(context.request, p.id);
  expect(d.transactions.length).toBe(4);
  expect(await toasts(page)).not.toMatch(/błąd|error/i);
});

test('zamknięte pozycje i dywidendy pokazują wyniki z historii', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 50, avgPrice: 40, currency: 'PLN' }],
    transactions: [
      { id: 't1', type: 'BUY', symbol: 'PKO.WA', qty: 100, price: 40, currency: 'PLN', date: '2026-01-05' },
      { id: 't2', type: 'SELL', symbol: 'PKO.WA', qty: 50, price: 60, currency: 'PLN', date: '2026-06-05' },
      { id: 't3', type: 'DIV', symbol: 'PKO.WA', qty: 50, price: 2, currency: 'PLN', date: '2026-07-01' },
    ],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/closed' });
  await expect(page.locator('main')).toContainText('PKO.WA');
  await expect(page.locator('main')).toContainText(/1\s?000/);   // zysk 50 × (60 − 40)
  await page.goto('/dividends');
  await expect(page.locator('main')).toContainText('PKO.WA');
  await expect(page.locator('main')).toContainText(/100/);       // 50 × 2 zł brutto
  // Jeden roczny dochód na stronie: prognoza 100 zł, a stopa i kula śnieżna liczą się od niej (100 z 3100 zł).
  await expect(page.locator('main')).toContainText(/Razem brutto\s*100\szł/);
  await expect(page.locator('main')).toContainText('3,23%');
  await expect(page.locator('main')).toContainText(/Dziś: 8 zł\/mies\./);
  await expect(page.getByText('dopisujesz ręcznie')).toHaveCount(0);
});

test('zamknięte pozycje: spółki, transakcje i PIT-38 zwinięte do 10, z rozwijaniem i zwijaniem', async ({ page, context, user }) => {
  const transactions = Array.from({ length: 70 }, (_, i) => {
    const symbol = `CLS${String(i % 20).padStart(2, '0')}`;
    return [
      { id: `b${i}`, type: 'BUY', symbol, qty: 1, price: 100, currency: 'PLN', date: '2026-01-05' },
      { id: `s${i}`, type: 'SELL', symbol, qty: 1, price: 101 + i, currency: 'PLN', date: '2026-06-05' },
    ];
  }).flat();
  const p = await seedPortfolio(context.request, { transactions });
  await openApp(page, user, { portfolioId: p.id, path: '/closed' });
  const main = page.locator('main');
  const closed = main.locator('.card').filter({ has: page.getByText('Zamknięte pozycje', { exact: true }) });
  const pit = main.locator('.card').filter({ hasNot: page.getByText('Zamknięte pozycje', { exact: true }) }).filter({ hasText: 'PIT-38' });
  const rows = root => root.getByRole('row', { name: /CLS\d\d/ });
  const less = root => root.getByRole('button', { name: 'Zwiń', exact: true });

  await expect(rows(closed)).toHaveCount(10);
  await closed.getByRole('button', { name: 'Pokaż wszystkie (20)' }).click();
  await expect(rows(closed)).toHaveCount(20);
  await page.reload();
  await expect(rows(closed)).toHaveCount(20);
  await less(closed).click();
  await expect(rows(closed)).toHaveCount(10);

  await closed.getByText('Transakcje', { exact: true }).click();
  await expect(rows(closed)).toHaveCount(10);
  await closed.getByRole('button', { name: 'Pokaż kolejne 50 (zostało 60)' }).click();
  await expect(rows(closed)).toHaveCount(60);
  await less(closed).click();
  await expect(rows(closed)).toHaveCount(10);

  await expect(rows(pit)).toHaveCount(10);

  // Cała karta: strzałka w nagłówku, wybór zostaje po odświeżeniu.
  await closed.getByRole('button', { name: 'Zwiń kartę' }).click();
  await expect(rows(closed)).toHaveCount(0);
  await page.reload();
  await expect(rows(pit)).toHaveCount(10);
  await expect(rows(closed)).toHaveCount(0);
  await closed.getByRole('button', { name: 'Rozwiń kartę' }).click();
  await expect(rows(closed)).toHaveCount(10);

  // Telefon: wiersz to wysoka karta, więc w skrócie jest ich 5.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(closed.getByRole('listitem').filter({ hasText: /CLS\d\d/ })).toHaveCount(5);
});

test('dywidendy: oś czasu zaczyna się od 10 najnowszych wypłat', async ({ page, context, user }) => {
  const transactions = [
    { id: 'b', type: 'BUY', symbol: 'PKO.WA', qty: 10, price: 40, currency: 'PLN', date: '2026-01-05' },
    ...Array.from({ length: 20 }, (_, i) => ({ id: `d${i}`, type: 'DIV', symbol: 'PKO.WA', qty: 1, price: 1, currency: 'PLN', date: `2026-06-${String(i + 1).padStart(2, '0')}` })),
  ];
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 40, currency: 'PLN' }], transactions });
  await openApp(page, user, { portfolioId: p.id, path: '/dividends' });
  const card = page.locator('main .card').filter({ has: page.getByText('Wypłaty', { exact: true }) });
  const dates = card.getByText(/^\d\d\.06\.2026$/);
  await expect(dates).toHaveCount(10);
  await expect(dates.filter({ hasText: '20.06.2026' })).toHaveCount(1);
  await expect(card).toContainText(/20,00 zł brutto/);          // suma miesiąca z wszystkich wypłat
  await card.getByRole('button', { name: 'Pokaż wszystkie (20)' }).click();
  await expect(dates).toHaveCount(20);
});

test('ETF i akcja: znacznik, przełącznik listy i osobne okna z danymi', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }, { symbol: 'SXR8.DE', qty: 2, avgPrice: 600, currency: 'EUR' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const row = s => page.locator('table tbody tr').filter({ hasText: s });
  await expect(row('SXR8.DE').getByText('ETF', { exact: true })).toBeVisible();
  await expect(row('PKO.WA').getByText('ETF', { exact: true })).toHaveCount(0);

  const kind = page.getByRole('group', { name: 'Rodzaj' }).or(page.getByRole('radiogroup', { name: 'Rodzaj' })).first();
  await kind.getByText('ETF-y', { exact: true }).click();
  await expect(row('PKO.WA')).toHaveCount(0);
  await kind.getByText('Akcje', { exact: true }).click();
  await expect(row('SXR8.DE')).toHaveCount(0);
  await kind.getByText('Wszystkie', { exact: true }).click();

  // Fundusz: opłata, sektory, kraje i skład zamiast wskaźników i sprawozdań.
  await row('SXR8.DE').getByText('SXR8.DE', { exact: true }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('tab')).toHaveText(['Wykres', 'O funduszu', 'Notatki']);
  await dlg.getByRole('tab', { name: 'O funduszu' }).click();
  await expect(dlg).toContainText(/Opłata roczna \(TER\)\s*0,07%/i);
  await expect(dlg).toContainText('Reinwestuje');
  await expect(dlg).toContainText(/Technologia\s*\d\d,\d%/);
  await expect(dlg).toContainText(/Stany Zjednoczone\s*100,0%/);
  await expect(dlg).toContainText('Źródło: iShares, SEC.');
  await page.keyboard.press('Escape');

  await row('PKO.WA').getByText('PKO.WA', { exact: true }).click();
  await expect(dlg.getByRole('tab')).toHaveText(['Wykres', 'Wskaźniki', 'Finanse', 'AI', 'Notatki']);
});

test('ETF spoza listy: dane z serwera, a bez nich krótka informacja', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'ZZA.DE', name: 'Alfa World UCITS ETF', qty: 1, avgPrice: 10, currency: 'EUR' }, { symbol: 'ZZB.DE', name: 'Beta World UCITS ETF', qty: 1, avgPrice: 10, currency: 'EUR' }] });
  await context.route(/\/api\/etf-holdings/, r => r.fulfill({ json: { 'ZZA.DE': { name: 'Alfa', ter: 0.0045, assets: { stock: 0.98, cash: 0.02 }, holdings: [{ symbol: 'AAPL', name: 'Apple Inc', weight: 0.08 }], sectors: { Technology: 0.4, Energy: 0.6 } } } }));
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const dlg = page.getByRole('dialog');
  await page.locator('table tbody tr').filter({ hasText: 'ZZA.DE' }).getByText('ZZA.DE', { exact: true }).click();
  await dlg.getByRole('tab', { name: 'O funduszu' }).click();
  await expect(dlg).toContainText(/0,45%/);
  await expect(dlg).toContainText(/Energia\s*60,0%/);
  await page.keyboard.press('Escape');
  await page.locator('table tbody tr').filter({ hasText: 'ZZB.DE' }).getByText('ZZB.DE', { exact: true }).click();
  await dlg.getByRole('tab', { name: 'O funduszu' }).click();
  await expect(dlg).toContainText('Nie mamy jeszcze danych tego funduszu');
});

test('ETF spoza listy wystawców: Acc/Dist i siedziba z rejestru, gdy Yahoo milczy', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'OM3L.DE', name: 'iShares MSCI USA ESG Enhanced CTB UCITS ETF USD (Dist)', qty: 1, avgPrice: 10, currency: 'EUR' }] });
  await context.route(/\/api\/etf-holdings/, r => r.fulfill({ json: {} }));
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const dlg = page.getByRole('dialog');
  await page.locator('table tbody tr').filter({ hasText: 'OM3L.DE' }).getByText('OM3L.DE', { exact: true }).click();
  await dlg.getByRole('tab', { name: 'O funduszu' }).click();
  await expect(dlg).toContainText('Wypłaca');
  await expect(dlg).toContainText(/Opłata roczna \(TER\)\s*0,07%/);
  await expect(dlg).toContainText(/Siedziba funduszu\s*Irlandia/);
  await expect(dlg.getByRole('link', { name: 'zobacz w atlasETF' })).toHaveAttribute('href', 'https://atlasetf.pl/etf-details/IE00BHZPJ890');
});

test('ETF spoza listy: skład, sektory i kraje z karty wystawcy, bez pytania Yahoo', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'NTSG.DE', name: 'WisdomTree Global Efficient Core UCITS ETF - USD Acc', qty: 1, avgPrice: 10, currency: 'EUR' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const dlg = page.getByRole('dialog');
  await page.locator('table tbody tr').filter({ hasText: 'NTSG.DE' }).getByText('NTSG.DE', { exact: true }).click();
  await dlg.getByRole('tab', { name: 'O funduszu' }).click();
  await expect(dlg).toContainText('Apple Inc');
  await expect(dlg).toContainText(/Stany Zjednoczone\s*70,0%/);
  await expect(dlg).toContainText('WisdomTree. Stan na');
});

test('ETF spoza listy: skład funduszu z USA na ten sam indeks, z podpisem', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'SPXS.L', name: 'Invesco S&P 500 UCITS ETF Acc', qty: 1, avgPrice: 10, currency: 'USD' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const dlg = page.getByRole('dialog');
  await page.locator('table tbody tr').filter({ hasText: 'SPXS.L' }).getByText('SPXS.L', { exact: true }).click();
  await dlg.getByRole('tab', { name: 'O funduszu' }).click();
  await expect(dlg).toContainText('NVIDIA');
  await expect(dlg).toContainText('Skład z raportu funduszu IVV z USA');
});

test('długa tabela pozycji: zwijanie z pamięcią i pełny ekran', async ({ page, context, user }) => {
  const holdings = Array.from({ length: 20 }, (_, i) => ({ symbol: `FLD${String(i).padStart(2, '0')}`, qty: 1, avgPrice: 100 + i, currency: 'USD' }));
  const p = await seedPortfolio(context.request, { holdings });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const rows = root => root.getByRole('row', { name: /FLD\d\d/ });
  const main = page.locator('main');
  await expect(rows(main)).toHaveCount(10);
  await main.getByRole('button', { name: 'Pokaż wszystkie (20)' }).click();
  await expect(rows(main)).toHaveCount(20);
  await page.reload();
  await expect(rows(main)).toHaveCount(20);
  await main.getByRole('button', { name: 'Zwiń', exact: true }).click();
  await expect(rows(main)).toHaveCount(10);

  await main.getByRole('button', { name: 'Pełny ekran' }).last().click();
  const full = page.getByRole('dialog', { name: 'Pozycje' });
  await expect(rows(full)).toHaveCount(20);
  await page.keyboard.press('Escape');
  await expect(full).toBeHidden();
  await expect(rows(main)).toHaveCount(10);
});

test('wykresy na pełnym ekranie wypełniają okno', async ({ page, context, user }) => {
  const snapshots = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [day(-60 + i), 5000 + (i % 20) * 40]));
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'AAPL', qty: 7, avgPrice: 100, currency: 'USD' }], snapshots });
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  for (const [path, title] of [['/', 'Majątek łącznie'], ['/', 'Obsunięcie od szczytu'], ['/portfolio', 'Wartość portfela'], ['/history', 'Stopa zwrotu']]) {
    await page.goto(path);
    const card = page.locator('main .card').filter({ hasText: title }).filter({ has: page.getByRole('button', { name: 'Pełny ekran' }) }).first();
    await card.getByRole('button', { name: 'Pełny ekran' }).click();
    await expect.poll(async () => Math.max(...await page.getByRole('dialog', { name: title }).locator('svg').evaluateAll(l => l.map(e => e.getBoundingClientRect().height)))).toBeGreaterThan(500);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

test('dodawanie: waluta spoza czwórki, cena nie zmienia waluty, data musi być prawdziwa', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 3, avgPrice: 50.123456789012, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const d = page.getByRole('dialog'), save = d.getByRole('button', { name: 'Dodaj do portfela' });
  const open = async what => {
    await page.locator('main button[aria-haspopup=menu]').filter({ hasText: /^Dodaj$/ }).click();
    await page.getByRole('menuitem', { name: what }).click();
  };

  // Kopenhaga: korony duńskie z notowania, nie złote
  await open('Akcje / ETF');
  await d.getByPlaceholder(/np\. AAPL/).fill('NOVO-B.CO');
  await d.getByLabel(/Ilość akcji/).fill('2');
  await expect(d.getByLabel(/Cena zakupu/)).not.toHaveValue('');
  await expect(d.locator('select')).toHaveValue('DKK');
  await d.getByLabel(/Data zakupu/).fill('');
  await save.click();
  await expect(d.getByRole('alert')).toHaveText('Podaj poprawną datę.');
  await d.getByLabel(/Data zakupu/).fill(day(-3));
  await expect(d.getByLabel(/Cena zakupu/)).not.toHaveValue('');
  await save.click();
  await expect(d).toBeHidden();
  const novo = holding(await serverData(context.request, p.id), 'NOVO-B.CO');
  expect(novo).toMatchObject({ qty: 2, currency: 'DKK' });
  expect(novo.avgPrice).toBeGreaterThan(200);

  // Kurs w dolarach nie zostaje ceną w złotych
  await open('Akcje / ETF');
  await d.getByPlaceholder(/np\. AAPL/).fill('MSFT');
  await d.getByLabel(/Ilość akcji/).fill('1');
  await expect(d.getByLabel(/Cena zakupu/)).not.toHaveValue('');
  await d.locator('select').selectOption('PLN');
  await expect(d.getByLabel(/Cena zakupu/)).toHaveValue('');
  await save.click();
  await expect(d.getByRole('alert')).toBeVisible();
  await page.keyboard.press('Escape');

  // Kryptowaluta z przyszłą datą
  await open('Kryptowaluty');
  await d.locator('input').nth(0).fill('1');
  await d.locator('input').nth(1).fill('5');
  await d.locator('input[type=date]').fill(day(2));
  await d.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(d.getByRole('alert')).toHaveText('Data nie może być z przyszłości.');
  await page.keyboard.press('Escape');

  // Średnia bez ogona, a zapis samej ilości jej nie zaokrągla
  await (await rowMenu(page, 'PKO.WA')).getByRole('menuitem', { name: 'Edytuj pozycję' }).click();
  await expect(d.locator('input').nth(1)).toHaveValue(/^50[.,]1235$/);
  await d.locator('input').first().fill('4');
  await d.getByRole('button', { name: 'Zapisz' }).click();
  await expect(d).toBeHidden();
  expect(holding(await serverData(context.request, p.id), 'PKO.WA')).toMatchObject({ qty: 4, avgPrice: 50.123456789012 });
});

test('okno spółki otwarte przed kursami dostaje zysk, gdy kursy przyjdą', async ({ page, context, user }) => {
  let release;
  const gate = new Promise(f => { release = f; });
  await context.route(/\/api\/quotes\?/, async r => { await gate; await r.fallback(); });
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 41, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  await page.locator('table tbody tr').filter({ hasText: 'PKO.WA' }).locator('td').first().click();
  const d = page.getByRole('dialog');
  await expect(d).toContainText('10 szt.');
  await expect(d).not.toContainText('+210,00');
  release();
  await expect(d).toContainText('+210,00');
});

test('Wiadomości i Raporty: w trakcie wczytywania bez „Brak pozycji”', async ({ page, context, user }) => {
  let release;
  const gate = new Promise(f => { release = f; });
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 41, currency: 'PLN' }] });
  await context.route(/\/api\/portfolios\/[^/]+\/data/, async r => { await gate; await r.fallback(); });
  for (const path of ['/news', '/espi']) {
    await openApp(page, user, { portfolioId: p.id, path });
    await page.waitForTimeout(1500);
    await expect(page.locator('main')).not.toContainText(/Brak pozycji w portfelu|Nie masz spółek z GPW/);
  }
  release();
  await expect(page.locator('main')).not.toContainText('Nie masz spółek z GPW');
});

test('dodawanie w „Wszystkie”: okno pyta o portfel, a jedyny portfel otwiera się sam', async ({ page, context, user }) => {
  const a = await seedPortfolio(context.request, { name: 'Pierwszy' });
  await openApp(page, user, { path: '/portfolio' });      // nowe urządzenie: nic nie zapamiętane
  await expect.poll(() => page.evaluate(() => localStorage.getItem('myfund_active_portfolio'))).toBe(a.id);

  const b = await seedPortfolio(context.request, { name: 'Drugi', holdings: [{ symbol: 'PKO.WA', qty: 7, avgPrice: 50, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: 'all', path: '/portfolio' });
  await page.locator('main button[aria-haspopup=menu]').filter({ hasText: /^Dodaj$/ }).click();
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await page.getByRole('menuitem', { name: 'Akcje / ETF' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder(/np\. AAPL/).fill('AAPL');
  await page.keyboard.press('Tab');
  await dialog.getByLabel(/Ilość akcji/).fill('3');
  await dialog.getByLabel(/Cena zakupu/).fill('100');
  await dialog.getByRole('button', { name: 'Dodaj do portfela' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Wybierz go powyżej');
  await dialog.getByLabel('Portfel docelowy').selectOption(b.id);
  await dialog.getByRole('button', { name: 'Dodaj do portfela' }).click();
  await expect(dialog).toBeHidden();
  expect((await serverData(context.request, b.id)).portfolio.holdings.map(h => h.symbol).sort()).toEqual(['AAPL', 'PKO.WA']);
  expect((await serverData(context.request, a.id)).portfolio.holdings).toEqual([]);
});
