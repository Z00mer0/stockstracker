// Transakcje: dodawanie każdego typu z wpływem na pozycję i gotówkę,
// usuwanie z cofnięciem, ochrona historii, etykiety, filtry, import CSV.
import { test, expect, seedPortfolio, serverData, openApp, confirm, day } from './fixtures.js';

const pos = (d, sym) => d.portfolio.holdings.find(h => h.symbol === sym);

async function addTx(page, { type, symbol, qty, price, withdrawal, date, tax }) {
  await page.getByRole('button', { name: 'Dodaj', exact: true }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: type, exact: true }).first().click();
  if (withdrawal) await dlg.getByRole('button', { name: 'Wypłata', exact: true }).click();
  if (symbol) await dlg.getByPlaceholder(/np\./).first().fill(symbol);
  if (qty != null) await dlg.getByLabel(/^Ilość/).fill(String(qty));
  if (date) await dlg.getByLabel(/^Data/).fill(date);
  await dlg.getByLabel(/^(Cena|Wartość)/).fill(String(price));
  if (tax != null) await dlg.getByLabel(/Podatek pobrany/).fill(String(tax));
  await dlg.getByRole('button', { name: 'Zapisz' }).click();
  return dlg;
}

test('każdy typ transakcji zmienia pozycję i gotówkę', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { cash: { PLN: 10000 } });
  await openApp(page, user, { portfolioId: p.id, path: '/transactions' });

  await expect(await addTx(page, { type: 'Kupno', symbol: 'PKO.WA', qty: 100, price: 50, date: day(-30) })).toBeHidden();
  await expect.poll(async () => pos(await serverData(context.request, p.id), 'PKO.WA')?.qty).toBe(100);

  await expect(await addTx(page, { type: 'Sprzedaż', symbol: 'PKO.WA', qty: 40, price: 60, date: day(-20) })).toBeHidden();
  await expect.poll(async () => pos(await serverData(context.request, p.id), 'PKO.WA')?.qty).toBe(60);

  await expect(await addTx(page, { type: 'Dywidenda', symbol: 'PKO.WA', qty: 60, price: 2, date: day(-10), tax: 22.8 })).toBeHidden();
  await expect(await addTx(page, { type: 'Gotówka', price: 500 })).toBeHidden();

  const d = await serverData(context.request, p.id);
  expect(d.transactions.map(t => t.type).sort()).toEqual(['BUY', 'CASH', 'DIV', 'SELL']);
  // Kupno domyślnie jako dopłata (gotówka bez zmian), sprzedaż +2400, dywidenda
  // 120 zł brutto − 22,80 podatku pobranego = 97,20, wpłata +500.
  expect(d.cash.PLN).toBeCloseTo(10000 + 2400 + 97.2 + 500, 2);

  // Filtry
  await page.getByRole('tab', { name: /Sprzedaż/ }).click();
  await expect(page.locator('table tbody tr')).toHaveCount(1);
  await page.getByRole('tab', { name: /Wszystkie/ }).click();
  await expect(page.locator('table tbody tr')).toHaveCount(4);
});

test('wypłata ponad saldo jest blokowana', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { cash: { PLN: 100 } });
  await openApp(page, user, { portfolioId: p.id, path: '/transactions' });
  const dlg = await addTx(page, { type: 'Gotówka', price: 500, withdrawal: true });
  await expect(dlg.getByText(/Za mało gotówki na rachunku \(jest 100,00 PLN\)/)).toBeVisible();
  await page.keyboard.press('Escape');
  expect((await serverData(context.request, p.id)).cash.PLN).toBe(100);
  await expect(await addTx(page, { type: 'Gotówka', price: 60, withdrawal: true })).toBeHidden();
  await expect.poll(async () => (await serverData(context.request, p.id)).cash.PLN).toBe(40);
});

test('usunięcie transakcji cofa jej wpływ; zakupu potrzebnego sprzedaży nie da się usunąć', async ({ page, context, user }) => {
  const T = (id, type, qty, price, date, effect) => ({ id, type, symbol: 'CDR.WA', qty, price, currency: 'PLN', date, note: '', effect });
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'CDR.WA', qty: 5, avgPrice: 70, currency: 'PLN' }], cash: { PLN: 1000 },
    transactions: [T('b1aaaaaa', 'BUY', 10, 50, '2026-01-02', { qty: 10, cash: -500 }), T('s1aaaaaa', 'SELL', 10, 60, '2026-02-02', { qty: -10, cash: 600 }),
      T('b2aaaaaa', 'BUY', 5, 70, '2026-03-02', { qty: 5, cash: -350 })],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/transactions' });
  const rowOn = date => page.locator('table tbody tr').filter({ hasText: date });

  // pierwsze kupno: sprzedaż bez pokrycia → odmowa, nic się nie zmienia
  await rowOn('02.01.2026').getByRole('button', { name: 'Usuń' }).click();
  await confirm(page);
  await expect(page.getByText(/Najpierw usuń sprzedaż/)).toBeVisible();
  let d = await serverData(context.request, p.id);
  expect(d.transactions).toHaveLength(3);
  expect(pos(d, 'CDR.WA')).toMatchObject({ qty: 5, avgPrice: 70 });

  // ostatnie kupno: pozycja znika, gotówka wraca
  await rowOn('02.03.2026').getByRole('button', { name: 'Usuń' }).click();
  await confirm(page);
  await expect.poll(async () => (await serverData(context.request, p.id)).transactions.length).toBe(2);
  d = await serverData(context.request, p.id);
  expect(pos(d, 'CDR.WA')).toBeUndefined();
  expect(d.cash.PLN).toBe(1350);
});

test('etykiety transakcji', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }],
    transactions: [{ id: 'lab00001', type: 'BUY', symbol: 'PKO.WA', qty: 10, price: 50, currency: 'PLN', date: '2026-05-05' }],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/transactions' });
  await page.locator('table tbody tr').first().getByRole('button', { name: 'Etykiety transakcji' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.locator('input').first().fill('emerytura');
  await dlg.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.locator('table tbody tr').first()).toContainText('emerytura');
  await expect.poll(async () => (await serverData(context.request, p.id)).transactions[0].labels).toEqual(['emerytura']);
});

test('dywidendy zebrane według spółek: suma, rozwinięcie i lista wszystkich wypłat', async ({ page, context, user }) => {
  const D = (id, symbol, price, date, tax) => ({ id, type: 'DIV', symbol, qty: null, price, currency: 'USD', date, note: `${symbol}.US USD`, ...(tax ? { tax } : {}) });
  const p = await seedPortfolio(context.request, { transactions: [D('d1', 'NVDA', 1.5, day(-90), 0.23), D('d2', 'NVDA', 1.65, day(-5)), D('d3', 'ORCL', 8.05, day(-40)), D('d4', 'NVDA', 1.4, day(-180))] });
  await openApp(page, user, { portfolioId: p.id, path: '/transactions' });
  await page.getByRole('tab', { name: /Dywidendy/ }).click();
  const panel = page.getByRole('tabpanel'), nvda = panel.getByRole('button', { name: /^NVDA/ });
  await expect(panel).toContainText(/Razem, spółki: 2\s*12,60 USD/);
  await expect(panel.getByRole('button', { name: /wypłaty:/ }).first()).toContainText('ORCL');
  await expect(nvda).toContainText('wypłaty: 3');
  await expect(nvda).toContainText('4,55 USD');
  await expect(nvda).toContainText('wpłynęło 4,32 USD');
  await nvda.click();
  await expect(panel.getByText('1,65 USD', { exact: true })).toBeVisible();
  await expect(panel.getByText('1,40 USD', { exact: true })).toBeVisible();

  await panel.getByRole('button', { name: /Akcje transakcji|NVDA .*\d{4}$/ }).last().click();
  await page.getByRole('menuitem', { name: 'Usuń' }).click();
  await page.getByRole('button', { name: 'Usuń', exact: true }).last().click();
  await expect(nvda).toContainText('wypłaty: 2');

  await panel.getByRole('button', { name: 'Wszystkie wypłaty' }).click();
  await expect(page.locator('table tbody tr')).toHaveCount(3);
});

test('formularz: przecinek w cenie, ostrzeżenia przed złymi danymi, brak sieci po polsku', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { cash: { PLN: 1000 } });
  await context.route(/\/api\/quotes\?symbols=ZZZZ9$/, route => route.fulfill({ status: 404, json: { error: 'not found' } }));
  await openApp(page, user, { portfolioId: p.id, path: '/transactions' });
  const count = async () => (await serverData(context.request, p.id)).transactions.length;
  const save = page.getByRole('dialog').getByRole('button', { name: 'Zapisz' });

  // Pisane z klawiatury: pole type=number w angielskim Chrome gubiło przecinek (12,50 → 1250)
  await page.getByRole('button', { name: 'Dodaj', exact: true }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByPlaceholder(/np\./).first().fill('PKO.WA');
  await dlg.getByLabel(/^Ilość/).pressSequentially('10');
  await dlg.getByLabel(/^Data/).fill(day(-10));
  await dlg.getByLabel(/^Cena/).fill('');
  await dlg.getByLabel(/^Cena/).pressSequentially('12,50');
  await expect(dlg.getByLabel(/^Cena/)).toHaveValue('12,50');
  await context.setOffline(true);
  await save.click();
  await expect(dlg.getByText(/Brak połączenia z serwerem/)).toBeVisible();
  await context.setOffline(false);
  await save.click();
  await expect(dlg).toBeHidden();
  expect(pos(await serverData(context.request, p.id), 'PKO.WA')).toMatchObject({ qty: 10, avgPrice: 12.5 });

  await addTx(page, { type: 'Kupno', symbol: 'PKO.WA', qty: 1, price: 50, date: day(3) });
  await expect(dlg.getByText('Data nie może być z przyszłości.')).toBeVisible();
  await page.keyboard.press('Escape');

  // Ostrzeżenie zatrzymuje pierwszy zapis, drugi przechodzi
  for (const [tx, text] of [[{ type: 'Sprzedaż', symbol: 'PKO.WA', qty: 5, price: 60, date: day(-40) }, /nie było jeszcze tylu akcji/],
    [{ type: 'Kupno', symbol: 'ZZZZ9', qty: 1, price: 50, date: day(-5) }, /Nie znamy takiego symbolu/]]) {
    const before = await count();
    await addTx(page, tx);
    await expect(dlg.getByText(text)).toBeVisible();
    expect(await count()).toBe(before);
    await save.click();
    await expect(dlg).toBeHidden();
    await expect.poll(count).toBe(before + 1);
  }
});
