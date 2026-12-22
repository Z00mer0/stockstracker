// Transakcje: dodawanie każdego typu z wpływem na pozycję i gotówkę,
// usuwanie z cofnięciem, ochrona historii, etykiety, filtry, import CSV.
import { test, expect, seedPortfolio, serverData, openApp, confirm, toasts, day } from './fixtures.js';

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

test('import CSV z wpływem na portfel', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { cash: { PLN: 0 } });
  await openApp(page, user, { portfolioId: p.id, path: '/transactions' });
  await page.getByRole('button', { name: 'Import CSV' }).first().click();
  const dlg = page.getByRole('dialog');
  const csv = 'Data;Typ;Symbol;Ilość;Cena;Waluta\n2026-02-01;Kupno;PZU.WA;20;50;PLN\n2026-03-01;Kupno;PZU.WA;10;56;PLN\n2026-04-01;Sprzedaż;PZU.WA;5;60;PLN\n';
  await dlg.locator('input[type=file]').setInputFiles({ name: 'transakcje.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(dlg.getByText(/3/).first()).toBeVisible();
  await dlg.getByText('Zmień też pozycje i gotówkę').click();
  await dlg.getByRole('button', { name: /Importuj 3/ }).click();
  await expect(dlg).toBeHidden();
  await expect.poll(async () => (await serverData(context.request, p.id)).transactions.length).toBe(3);
  const d = await serverData(context.request, p.id);
  expect(pos(d, 'PZU.WA')).toMatchObject({ qty: 25, avgPrice: 52 });
  expect(await toasts(page)).not.toMatch(/błąd/i);
});

test('import z mBanku: Windows-1250, nagłówek pod danymi rachunku, tickery z podpowiedzi, bez powtórek', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { cash: { PLN: 0 } });
  await context.route(/\/api\/search\?/, r => r.fulfill({ json: { results: /APPLE/.test(decodeURIComponent(r.request().url())) ? [{ symbol: 'APC.DE', name: 'Apple' }, { symbol: 'AAPL', name: 'Apple' }] : [] } }));
  await openApp(page, user, { portfolioId: p.id, path: '/transactions' });
  // „Giełda” i „Wartość” w Windows-1250
  const csv = Buffer.from(['mBank S.A.;', 'Rachunek;123;', 'Czas transakcji;Papier;Gie\xB3da;K/S;Liczba;Kurs;Waluta;Prowizja;Waluta;Warto\x9C\xE6;Waluta;',
    '05.03.2026 10:12:33;CDPROJEKT;WWA-GPW;K;5;250,40;PLN;4,88;PLN;1 252,00;PLN;', '06.03.2026 16:02:01;APPLE INC;USA-NASDAQ;K;2;210,10;USD;5,00;USD;420,20;USD;',
    '07.03.2026 16:02:01;DZIWNA SPOLKA;USA-NYSE;K;1;10,00;USD;0,00;USD;10,00;USD;'].join('\r\n'), 'latin1');
  const open = async () => {
    await page.getByRole('button', { name: 'Import CSV' }).first().click();
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'emakler.csv', mimeType: 'text/csv', buffer: csv });
    return page.getByRole('dialog');
  };
  let dlg = await open();
  await expect(dlg.getByLabel('Symbol: APPLE INC')).toHaveValue('AAPL');
  await expect(dlg).toContainText('Bez tickera, nie wejdą: 1');
  await dlg.getByRole('button', { name: /Importuj 2/ }).click();
  await expect(dlg).toBeHidden();
  const { transactions } = await serverData(context.request, p.id);
  expect(transactions.map(x => [x.date, x.symbol, x.qty, x.price, x.currency, x.fee])).toEqual([['2026-03-05', 'CDR.WA', 5, 250.4, 'PLN', 4.88], ['2026-03-06', 'AAPL', 2, 210.1, 'USD', 5]]);
  // Drugi raz ten sam plik: nic się nie dubluje, dopisany ticker dokłada brakujący wiersz.
  dlg = await open();
  await expect(dlg).toContainText('Już w portfelu: 2');
  await dlg.getByLabel('Symbol: DZIWNA SPOLKA').fill('dzw');
  await dlg.getByRole('button', { name: /Importuj 1/ }).click();
  await expect(dlg).toBeHidden();
  expect((await serverData(context.request, p.id)).transactions.map(x => x.symbol)).toEqual(['CDR.WA', 'AAPL', 'DZW']);
});
