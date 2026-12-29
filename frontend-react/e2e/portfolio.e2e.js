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
  await edit.locator('input[type=number]').nth(1).fill('185');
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
