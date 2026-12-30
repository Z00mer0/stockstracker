// Portfele: tworzenie, przełączanie, widok „Wszystkie” tylko do odczytu,
// grupy, usuwanie, link publiczny, konflikt zapisu z dwóch kart.
import { test, expect, seedPortfolio, serverData, openApp, closeOverlays, waitReady, rowMenu, confirm, day } from './fixtures.js';
import { CONTRIBUTION_LIMITS } from '../src/utils/accounts.js';

const switcher = page => page.locator('aside button[aria-expanded]').first();
async function choose(page, name) {
  await switcher(page).click();
  await page.locator('aside').getByRole('button', { name: new RegExp(`^${name}`) }).first().click();
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
}

test('nowy portfel, przełączanie, „Wszystkie” bez zmian w pozycjach, usuwanie', async ({ page, context, user }) => {
  await seedPortfolio(context.request, { name: 'Akcje PL', holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }] });
  await openApp(page, user, { path: '/portfolio' });

  // Nowy portfel z menu bocznego — staje się aktywny
  await switcher(page).click();
  await page.getByRole('button', { name: /Nowy portfel/ }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Nazwa').fill('Akcje USA');
  await dlg.getByRole('button', { name: 'Utwórz portfel' }).click();
  await expect(switcher(page)).toContainText('Akcje USA');
  const list = await (await context.request.get('/api/portfolios')).json();
  const usa = list.find(p => p.name === 'Akcje USA');
  expect(usa).toBeTruthy();
  await context.request.post(`/api/portfolios/${usa.id}/data`, { data: { portfolio: { holdings: [{ symbol: 'AAPL', qty: 5, avgPrice: 150, currency: 'USD' }] }, transactions: [], cash: {} } });
  await page.reload(); await closeOverlays(page);
  await expect(page.locator('table tbody tr').filter({ hasText: 'AAPL' })).toBeVisible();
  await expect(page.locator('table tbody tr').filter({ hasText: 'PKO.WA' })).toHaveCount(0);

  // „Wszystkie”: obie pozycje, bez akcji zmieniających pozycje
  await choose(page, 'Wszystkie');
  await expect(page.locator('table tbody tr').filter({ hasText: 'AAPL' })).toBeVisible();
  await expect(page.locator('table tbody tr').filter({ hasText: 'PKO.WA' })).toBeVisible();
  // Dodać można: okno samo pyta, do którego portfela (portfolio.e2e.js).
  await expect(page.getByRole('button', { name: /^Dodaj$/ })).toBeVisible();
  const items = await (await rowMenu(page, 'AAPL')).getByRole('menuitem').allInnerTexts();
  await page.keyboard.press('Escape');
  expect(items).toEqual(expect.arrayContaining(['Obserwuj', 'Notatka']));
  expect(items).not.toContain('Usuń pozycję');
  expect(items).not.toContain('Sprzedaj');
  await page.goto('/transactions'); await closeOverlays(page);
  await expect(page.getByRole('button', { name: 'Dodaj', exact: true }).first()).toBeDisabled();

  // Usunięcie portfela w Ustawieniach
  await page.goto('/settings'); await closeOverlays(page);
  const row = page.locator('div').filter({ hasText: /^Akcje USA/ }).filter({ has: page.getByRole('button', { name: 'Usuń' }) }).last();
  await row.getByRole('button', { name: 'Usuń' }).click();
  await confirm(page, 'Usuń portfel');
  await expect.poll(async () => (await (await context.request.get('/api/portfolios')).json()).map(p => p.name)).toEqual(['Akcje PL']);
});

test('dywidendy netto: na pulpicie tyle samo co na stronie Dywidendy, a wypłata z IKE bez 19%', async ({ page, context, user }) => {
  const div = (id, price, tax) => ({ id, type: 'DIV', symbol: 'PKO.WA', qty: 100, price, currency: 'PLN', date: day(-20), ...(tax != null ? { tax } : {}) });
  const holdings = [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }];
  await seedPortfolio(context.request, { name: 'Emerytura', accountType: 'IKE', holdings, transactions: [div('a', 10)] });
  await seedPortfolio(context.request, { name: 'Zwykły', holdings, transactions: [div('b', 10)] });   // podatku nie wpisano: szacunek 19%
  await openApp(page, user, { path: '/' });
  const tile = page.locator('main').getByText(/Dywidendy 12 mies\. · netto/i).locator('xpath=ancestor-or-self::*[contains(., "zł")][1]');
  await expect(tile).toContainText(/1\s?810/);      // 1000 + 810
  await page.goto('/dividends'); await closeOverlays(page);
  await page.locator('main').getByText('netto', { exact: true }).first().click();
  await expect(tile).toContainText(/1\s?810,00/);
});

test('grupa portfeli pokazuje tylko wybrane portfele', async ({ page, context, user }) => {
  await seedPortfolio(context.request, { name: 'IKE', holdings: [{ symbol: 'PZU.WA', qty: 10, avgPrice: 40, currency: 'PLN' }] });
  await seedPortfolio(context.request, { name: 'Zwykły', holdings: [{ symbol: 'MSFT', qty: 1, avgPrice: 400, currency: 'USD' }] });
  await openApp(page, user, { path: '/settings' });
  await page.getByRole('button', { name: 'Nowa grupa' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Nazwa grupy').fill('Emerytura');
  await dlg.getByText('IKE', { exact: true }).click();
  await dlg.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dlg).toBeHidden();
  await page.goto('/portfolio'); await closeOverlays(page);
  await choose(page, 'Emerytura');
  await expect(page.locator('table tbody tr').filter({ hasText: 'PZU.WA' })).toBeVisible();
  await expect(page.locator('table tbody tr').filter({ hasText: 'MSFT' })).toHaveCount(0);
});

test('link publiczny pokazuje portfel bez logowania', async ({ page, context, user, browser }) => {
  const p = await seedPortfolio(context.request, { name: 'Pokazowy', holdings: [{ symbol: 'NVDA', qty: 4, avgPrice: 120, currency: 'USD' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  await page.getByRole('button', { name: /Pokaż znajomym/ }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: 'Wygeneruj link' }).click();
  const url = (await dlg.getByText(/\/s\//).first().innerText()).trim();
  expect(url).toMatch(/\/s\/[\w-]+$/);
  const anon = await browser.newContext();
  const pub = await anon.newPage();
  await pub.goto('/s/' + url.split('/s/')[1]);
  await expect(pub.locator('body')).toContainText('NVDA');
  await expect(pub.locator('body')).not.toContainText('Zaloguj się');
  await anon.close();
});

test('dwie karty: zapis na starszych danych jest zatrzymany, nie nadpisuje zmian', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: ['PKO.WA', 'CDR.WA', 'PZU.WA'].map(s => ({ symbol: s, qty: 1, avgPrice: 50, currency: 'PLN' })) });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const second = await context.newPage();
  await second.goto('/portfolio'); await closeOverlays(second);
  await expect(second.locator('table tbody tr').filter({ hasText: 'CDR.WA' })).toBeVisible();

  await (await rowMenu(page, 'PKO.WA')).getByRole('menuitem', { name: 'Usuń pozycję' }).click();
  await confirm(page);
  await expect.poll(async () => (await serverData(context.request, p.id)).portfolio.holdings.length).toBe(2);

  // Druga karta ma jeszcze PKO.WA — jej zapis nie może go przywrócić
  await (await rowMenu(second, 'CDR.WA')).getByRole('menuitem', { name: 'Usuń pozycję' }).click();
  await confirm(second);
  await expect(second.getByText(/Dane portfela zmieniły się w innym oknie/)).toBeVisible();
  let syms = (await serverData(context.request, p.id)).portfolio.holdings.map(h => h.symbol).sort();
  expect(syms).toEqual(['CDR.WA', 'PZU.WA']);
  // Po wczytaniu świeżych danych ponowienie przechodzi
  await expect(second.locator('table tbody tr').filter({ hasText: 'PKO.WA' })).toHaveCount(0);
  await (await rowMenu(second, 'CDR.WA')).getByRole('menuitem', { name: 'Usuń pozycję' }).click();
  await confirm(second);
  await expect.poll(async () => (await serverData(context.request, p.id)).portfolio.holdings.map(h => h.symbol)).toEqual(['PZU.WA']);
  await second.close();
});

test('„Wszystkie”: gotówka z drugiego konta w sumie i na wykresie, dzień z jednym zapisem to nie spadek', async ({ page, context, user }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  const days = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [day(i - 60), 6000 + i * 3]));
  await seedPortfolio(context.request, { name: 'Main', holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }], cash: { PLN: 23 }, snapshots: days(61) });
  const { [day(0)]: _today, ...untilYesterday } = Object.fromEntries(Object.keys(days(61)).map(d => [d, 5000]));
  await seedPortfolio(context.request, { name: 'Gotówka', cash: { PLN: 5000 }, snapshots: untilYesterday });
  const all = await (await context.request.get('/api/portfolios/all/data')).json();
  expect(all.cash.PLN).toBe(5023);
  expect(all.snapshots[day(0)]).toBe(all.snapshots[day(-1)] + 3);        // wcześniej o 5000 mniej
  await openApp(page, user, { portfolioId: 'all' });
  // 100 × 62 zł + 23 + 5000 (kurs z fixtures) — akcje i gotówka z obu kont
  await expect(page.getByRole('button', { name: /^Gotówka/ })).toContainText(/5\s023 zł/);
  const chart = page.locator('main svg').filter({ has: page.locator('#hc-area') });
  await expect(chart).toBeVisible();
  const labels = await chart.locator('text').allTextContents();
  expect(labels.filter(l => /^\d[\d\s]*$/.test(l)).length).toBeGreaterThanOrEqual(2);        // kwoty
  expect(labels.filter(l => /\p{L}/u.test(l)).length).toBeGreaterThanOrEqual(3);               // daty także pomiędzy
  // 60 dni po kilka złotych w górę: linia kończy się wyżej (mniejsze y), niż się zaczęła
  const d = await chart.locator('path[stroke-width="2"]').getAttribute('d');
  const ys = d.split(/[ML]/).filter(Boolean).map(p => Number(p.split(',')[1]));
  expect(ys.at(-1)).toBeLessThan(ys[0]);
});

test('przełączenie portfela przy awarii serwera: bez cudzych liczb i bez zapisu do złego portfela', async ({ page, context, user }) => {
  test.setTimeout(90_000);
  await seedPortfolio(context.request, { name: 'Pierwszy', holdings: [{ symbol: 'AAPL', qty: 5, avgPrice: 100, currency: 'USD' }] });
  const b = await seedPortfolio(context.request, { name: 'Drugi', holdings: [{ symbol: 'PKO.WA', qty: 7, avgPrice: 50, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: 'all', path: '/portfolio' });
  await expect(page.locator('main')).toContainText('AAPL');
  const writes = [];
  await context.route(new RegExp(`/api/portfolios/${b.id}/data`), route => {
    if (route.request().method() !== 'GET') writes.push(route.request().postData());
    return route.fulfill({ status: 500, json: { error: 'awaria' } });
  });
  await choose(page, 'Drugi');
  await expect(page.locator('main')).not.toContainText('AAPL', { timeout: 60_000 });
  expect(writes).toEqual([]);
  expect((await serverData(context.request, b.id)).portfolio.holdings.map(h => h.symbol)).toEqual(['PKO.WA']);
});

test('Portfel „Wszystkie”: liczba nad wykresem z gotówką, wykres kończy się na wartości na żywo', async ({ page, context, user }) => {
  const past = v => Object.fromEntries(Array.from({ length: 20 }, (_, i) => [day(i - 20), v]));
  await seedPortfolio(context.request, { name: 'Main', holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }], cash: { PLN: 23 }, snapshots: { ...past(6200), [day(0)]: 6223 } });
  await seedPortfolio(context.request, { name: 'Drugie', holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }], cash: { PLN: 3000 }, snapshots: past(3600) });
  await openApp(page, user, { portfolioId: 'all', path: '/portfolio' });
  const card = page.locator('.card', { hasText: 'Wartość portfela' }).first();
  // 110 × 62 = 6820 zł akcji + 3023 zł gotówki
  await expect(card).toContainText(/9\s?843,00 zł/);
  await expect(card).toContainText(/akcje 6\s?820 zł \+ gotówka 3\s?023 zł/);
  const d = await card.locator('path[stroke-width="2"]').getAttribute('d');
  const ys = d.split(/[ML]/).filter(Boolean).map(p => Number(p.split(',')[1]));
  expect(ys.at(-1)).toBeLessThanOrEqual(ys[0]);            // 9800 → 9843, a nie spadek do 6223
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
});

test('portfel w dolarach: koszt i wpłaty w dolarach z dnia zakupu, legenda i statystyki nieucięte', async ({ page, context, user }) => {
  // Dolar po 3,20 przy zakupie i w zapisach, dziś drożej (fixtures) — w dolarach nic się przez to nie zmienia.
  await context.route(/\/api\/fx-rate/, route => {
    const dates = (new URL(route.request().url()).searchParams.get('dates') || '').split(',');
    return route.fulfill({ json: { rates: Object.fromEntries(dates.map(d => [d, 3.2])) } });
  });
  const days = Array.from({ length: 30 }, (_, i) => day(i - 30));
  const of = v => Object.fromEntries(days.map(d => [d, v]));
  const p = await (await context.request.post('/api/portfolios', { data: { name: 'Dolary', currency: 'USD', account_type: '' } })).json();
  const r = await context.request.post(`/api/portfolios/${p.id}/data`, { data: {
    portfolio: { holdings: [{ symbol: 'AAPL', qty: 5, avgPrice: 180, currency: 'USD' }] }, cash: { USD: 100 },
    transactions: [
      { id: 'us1', type: 'BUY', symbol: 'AAPL', qty: 10, price: 180, currency: 'USD', date: day(-40) },
      { id: 'us2', type: 'SELL', symbol: 'AAPL', qty: 5, price: 220, costBasis: 180, currency: 'USD', date: day(-35) },
    ],
    snapshots: of(1000 * 3.2), snapshotsInvested: of(900 * 3.2), snapshotsFx: of({ USD: 3.2 }),
    snapshotsCapital: of(800 * 3.2), snapshotsCapitalNative: of({ USD: 800 }),
  } });
  expect(r.ok()).toBeTruthy();
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const stats = page.locator('.card', { hasText: 'Statystyki' }).first();
  const row = name => stats.locator('.rail-stat', { hasText: name });
  await expect(row('Koszt otwartych pozycji')).toContainText('900,00 USD');              // 5 × 180 $, a nie 900 × 3,2 / dzisiejszy kurs
  await expect(row('Zysk niezrealizowany')).toContainText('+100,00 USD');     // 5 × (200 − 180)
  await expect(row('Wpłacono netto')).toContainText('800,00 USD');      // 900 + 100 − 200 zysku ze sprzedaży
  await expect(row('Zysk razem')).toContainText('+300,00 USD');
  await expect(row('w tym kursy walut')).toHaveCount(0);
  for (const size of [{ width: 1366, height: 900 }, { width: 393, height: 852 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(600);
    const cut = await page.locator('.card').evaluateAll(cards => cards.filter(c => c.closest('.react-grid-item') && c.scrollHeight > c.clientHeight + 1).map(c => c.innerText.slice(0, 20)));
    expect(cut, `ucięte karty przy ${size.width}px`).toEqual([]);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}${size.width}.png`, fullPage: true });
  }
});

test('zmiana nazwy portfela: z menu i z ustawień, dane i typ konta bez zmian', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { name: 'Stara', accountType: 'IKE', cash: { PLN: 100 } });
  const now = async () => (await (await context.request.get('/api/portfolios')).json()).find(x => x.id === p.id);
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  const menu = page.locator('aside');
  await menu.getByRole('button', { name: /Stara/ }).click();
  await menu.getByRole('button', { name: 'Zmień nazwę portfela: Stara' }).click();
  const dlg = page.getByRole('dialog', { name: 'Zmień nazwę portfela' });
  await dlg.getByLabel('Nazwa portfela').fill('  ');
  await expect(dlg.getByRole('button', { name: 'Zapisz' })).toBeDisabled();
  await dlg.getByLabel('Nazwa portfela').fill(' Emerytura ');
  await dlg.getByLabel('Nazwa portfela').press('Enter');
  await expect(dlg).toHaveCount(0);
  await expect(menu.getByRole('button', { name: /Emerytura/ })).toBeVisible();
  expect(await now()).toMatchObject({ name: 'Emerytura', currency: 'PLN', accountType: 'IKE' });
  // Telefon: z ustawień.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings?tab=account');
  await page.getByRole('button', { name: 'Zmień nazwę portfela: Emerytura' }).click();
  await dlg.getByLabel('Nazwa portfela').fill('IKE na emeryturę');
  await dlg.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Nowa nazwa portfela: „IKE na emeryturę”')).toBeVisible();
  expect((await now()).name).toBe('IKE na emeryturę');
  expect((await serverData(context.request, p.id)).cash).toEqual({ PLN: 100 });
});

test('split we „Wszystkie”: dotyczy właściwego portfela, przycisk do niego prowadzi, a ostrzeżenie da się zamknąć', async ({ page, context, user }) => {
  await context.route(/\/api\/splits/, r => r.fulfill({ json: { AAPL: [{ date: '2020-08-31', numerator: 4, denominator: 1, ratio: '4:1' }], MSFT: [{ date: '2020-08-31', numerator: 2, denominator: 1, ratio: '2:1' }] } }));
  const buy = (id, symbol, date) => ({ id, type: 'BUY', symbol, qty: 1, price: 400, currency: 'USD', date });
  const held = symbol => ({ symbol, qty: 1, avgPrice: 400, currency: 'USD' });
  await seedPortfolio(context.request, { name: 'Stary', holdings: [held('AAPL'), held('MSFT')], transactions: [buy('a', 'AAPL', '2020-01-02'), buy('m', 'MSFT', '2020-01-02')] });
  await seedPortfolio(context.request, { name: 'Nowy', holdings: [held('AAPL')], transactions: [buy('b', 'AAPL', '2024-01-02')] });
  await openApp(page, user, { portfolioId: 'all' });
  const todo = page.locator('li', { hasText: 'Split 4:1' });
  await expect(todo).toHaveCount(1);
  await expect(todo).toContainText('Masz 1 szt. po średnio 400 USD — po przeliczeniu 4 szt. po 100 USD');
  const msft = page.locator('li', { hasText: 'Split 2:1' });
  await msft.getByRole('button', { name: 'Już uwzględniony' }).click();
  await expect(msft).toHaveCount(0);
  await todo.getByRole('button', { name: 'Otwórz portfel „Stary”' }).click();
  await todo.getByRole('button', { name: 'Przelicz pozycję' }).click();
  await expect(todo).toHaveCount(0);
  await expect(page.locator('main')).toContainText(/4\s680\szł/);      // AAPL 4 × 200 × 3,6 + MSFT 500 × 3,6
});

test('zmiana portfela: od razu ładowanie zamiast liczb poprzedniego', async ({ page, context, user }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  const p = await seedPortfolio(context.request, { name: 'Akcje PL', holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }] });
  await seedPortfolio(context.request, { name: 'Gotówka', holdings: [{ symbol: 'PZU.WA', qty: 100, avgPrice: 50, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const main = page.locator('main'), old = main.getByText(/^6\s200,00\szł$/).first(), status = main.getByText('Ładujemy dane portfela…');
  await expect(old).toBeVisible();
  let release, fail = false;
  const gate = new Promise(r => { release = r; });
  await context.route(/\/api\/portfolios\/[^/]+\/data(\?|$)/, async r => { if (fail) { await r.fulfill({ status: 500, body: '{}' }); return; } await gate; await r.continue().catch(() => {}); });
  const pick = async name => { await page.getByRole('button', { name: /^Portfele:/ }).click(); await page.getByRole('menu').getByRole('menuitemcheckbox', { name }).click(); };
  await pick(/^Wszystkie/);
  await expect(status).toBeVisible();
  await expect(old).toBeHidden();
  release();
  await expect(main.getByText(/^11\s700,00\szł$/).first()).toBeVisible();
  await expect(status).toHaveCount(0);
  // Serwer nie odpowiada: komunikat o błędzie, nie ładowanie bez końca
  fail = true;
  await pick(/^Akcje PL/);
  await expect(main.getByRole('button', { name: 'Odśwież dane' })).toBeVisible();
  await expect(status).toHaveCount(0);
});

test('limit IKE: wpłaty wpisane ręcznie, gdy plik z biura ich nie ma', async ({ page, context, user }) => {
  const year = day(0).slice(0, 4), limit = CONTRIBUTION_LIMITS.IKE[year];
  const p = await seedPortfolio(context.request, {
    name: 'IKE mBank', accountType: 'IKE',
    holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }],
    transactions: [{ id: 't1', type: 'BUY', symbol: 'PKO.WA', date: `${year}-01-05`, qty: 10, price: 50, currency: 'PLN' }],
  });
  const now = async () => (await (await context.request.get('/api/portfolios')).json()).find(x => x.id === p.id);
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const card = page.locator('.card', { hasText: 'Limit wpłat' });
  await expect(card).toContainText('W tym portfelu nie ma zapisanych wpłat');
  await card.getByRole('button', { name: 'Wpisz wpłaty' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel(/Razem wpłacone/).fill('12 500,50');
  if (process.env.SHOT) { await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOT}-okno.png` }); }
  await dlg.getByRole('button', { name: 'Zapisz' }).click();
  await expect(card).toContainText(/12\s500,50 zł/);
  await expect(card).toContainText('Kwota wpisana ręcznie');
  // Cały limit jednym przyciskiem; to nie przekroczenie. Gotówka i transakcje bez zmian.
  await card.getByRole('button', { name: 'Zmień kwotę' }).click();
  await dlg.getByRole('button', { name: /Cały limit/ }).click();
  await dlg.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(card).not.toContainText('Przekroczony');
  if (process.env.SHOT) { await page.waitForTimeout(500); await card.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOT}-karta.png` }); }
  expect((await now()).paidIn).toEqual({ [year]: limit });
  const d = await serverData(context.request, p.id);
  expect([d.cash.PLN ?? 0, d.transactions.length]).toEqual([0, 1]);
  // Zmiana nazwy nie kasuje kwoty, a zła kwota nie przechodzi przez serwer.
  const put = data => context.request.post(`/api/portfolios/${p.id}`, { data: { name: 'IKE', currency: 'PLN', account_type: 'IKE', _method: 'PUT', ...data } });
  expect((await put({})).ok()).toBe(true);
  for (const bad of [{ [year]: -1 }, { [year]: '5' }, { rok: 5 }, [], null]) expect((await put({ paid_in: bad })).status()).toBe(400);
  expect(await now()).toMatchObject({ name: 'IKE', paidIn: { [year]: limit } });
  // Powrót do liczenia z transakcji
  await page.reload(); await waitReady(page);
  await card.getByRole('button', { name: 'Zmień kwotę' }).click();
  await dlg.getByRole('button', { name: 'Licz z transakcji' }).click();
  await expect(card).toContainText('W tym portfelu nie ma zapisanych wpłat');
  expect((await now()).paidIn).toEqual({});
});
