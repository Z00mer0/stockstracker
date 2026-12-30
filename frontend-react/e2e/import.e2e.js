// Import z pliku (components/ImportModal.jsx) na prawdziwym serwerze: każdy rodzaj pliku,
// pusty i pełny portfel, cofnięcie. Kursy i wyszukiwarka podstawione.
import { readFileSync } from 'node:fs';
import writeXlsxFile from 'write-excel-file/node';
import { test, expect, openApp, seedPortfolio, serverData, closeOverlays, day, USD_PLN } from './fixtures.js';

const pos = (d, s) => d.portfolio.holdings.find(h => h.symbol === s);
const csv = (name, ...lines) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) });
const xlsx = async (name, sheets) => ({ name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  buffer: await writeXlsxFile(Object.entries(sheets).map(([sheet, rows]) => ({ sheet, data: rows.map(r => r.map(v => (v === '' ? null : { value: v, type: typeof v === 'number' ? Number : String }))) }))).toBuffer() });
const open = async (page, button = 'Import') => {
  await page.locator('main').getByRole('button', { name: button }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Import z pliku' });
  await expect(dlg).toBeVisible();
  return dlg;
};
const upload = (dlg, ...files) => dlg.locator('input[type=file]').setInputFiles(files);
const finish = async (page, dlg, name) => {
  await dlg.getByRole('button', { name }).click();
  const done = page.getByRole('dialog', { name: 'Import gotowy' });
  await expect(done).toBeVisible();
  return done;
};
const HISTORY = ['Data;Typ;Symbol;Ilość;Cena;Waluta', '2026-01-10;Wpłata;;;5000;PLN', '2026-02-01;Kupno;PZU.WA;20;50;PLN', '2026-03-01;Kupno;PZU.WA;10;56;PLN', '2026-04-01;Sprzedaż;PZU.WA;5;60;PLN'];

test('pusty portfel: historia od razu daje pozycje i gotówkę, można cofnąć', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const dlg = await open(page);
  await upload(dlg, csv('historia.csv', ...HISTORY));
  const after = dlg.getByRole('region', { name: 'Po imporcie' });
  await expect(after).toContainText('PZU.WA');
  await expect(after).toContainText('25');
  await expect(after).toContainText('3 740,00 PLN');
  await expect(dlg.getByRole('button', { name: 'Zmień pozycje i gotówkę' })).toHaveAttribute('aria-pressed', 'true');
  const done = await finish(page, dlg, 'Importuj (4)');
  await expect(done).toContainText('Dodane transakcje: 4');
  let d = await serverData(context.request, p.id);
  expect(pos(d, 'PZU.WA')).toMatchObject({ qty: 25, avgPrice: 52, currency: 'PLN' });
  expect(d.cash).toEqual({ PLN: 3740 });
  await done.getByRole('button', { name: 'Cofnij import' }).click();
  await expect(dlg.getByRole('button', { name: 'Wybierz pliki' })).toBeVisible();
  d = await serverData(context.request, p.id);
  expect([d.transactions, d.portfolio.holdings, Object.values(d.cash).filter(Boolean)]).toEqual([[], [], []]);
  // Drugi raz i na stronę portfela
  await upload(dlg, csv('historia.csv', ...HISTORY));
  await (await finish(page, dlg, 'Importuj (4)')).getByRole('button', { name: 'Zobacz portfel' }).click();
  await expect(page.locator('main')).toContainText('PZU.WA');
  await page.reload();
  await expect(page.locator('main')).toContainText('PZU.WA');
});

test('XTB: plik Excela z trzema arkuszami z pustego ekranu, potem kolejny wyciąg bez powtórek', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const CASH = [['Account number', 123], ['Type', 'Instrument', 'Ticker', 'Category', 'Time', 'Amount', 'ID', 'Comment']];
  const rows = [
    ['Stock sell', 'PKO', 'PKO.PL', 'STOCK', '2026-05-04 11:00:00', 248, 4, 'CLOSE BUY PKO.PL 4/10 @ 62.00'],
    ['Stock purchase', 'Apple', 'AAPL.US', 'STOCK', '2026-03-03 16:00:00', -1440, 3, 'OPEN BUY AAPL.US 2 @ 198.50'],
    ['Stock purchase', 'PKO', 'PKO.PL', 'STOCK', '2026-03-02 10:00:00', -500, 2, 'OPEN BUY PKO.PL 10 @ 50.00'],
    ['Deposit', '', '', '', '2026-03-01 10:00:00', 3000, 1, 'Deposit'],
  ];
  const openRows = [['Product', 'Instrument/Position', 'Ticker', 'Type', 'Volume', 'Current price', 'Open price', 'Open time (UTC)'],
    ['My Trades', '1', 'PKO.PL', 'BUY', 6, 62, 50, '2026-03-02 10:00:00'], ['My Trades', '2', 'AAPL.US', 'BUY', 2, 200, 198.5, '2026-03-03 16:00:00'], ['My Trades', '3', 'CDR.PL', 'BUY', 3, 250, 120, '2023-05-05 10:00:00']];
  let dlg = await open(page);
  await upload(dlg, await xlsx('konto.xlsx', { 'Cash Operations': [...CASH, ...rows], 'Open Positions': openRows }));
  await expect(dlg).toContainText('XTB · Cash Operations');
  await expect(dlg).toContainText('Ilości zgodne z XTB (Open Positions). Sprawdzone spółki: 3.');
  await expect(dlg).toContainText('1 308,00 PLN');
  let done = await finish(page, dlg, 'Importuj (5)');
  await done.getByRole('button', { name: 'Zobacz portfel' }).click();
  let d = await serverData(context.request, p.id);
  expect(d.portfolio.holdings.map(h => [h.symbol, h.qty, h.avgPrice, h.currency]).sort()).toEqual([['AAPL', 2, 198.5, 'USD'], ['CDR.WA', 3, 120, 'PLN'], ['PKO.WA', 6, 50, 'PLN']]);
  expect(d.cash).toEqual({ PLN: 1308 });
  expect(d.transactions.find(t => t.symbol === 'CDR.WA')).toMatchObject({ date: '2023-05-05', qty: 3, price: 120 });

  // Miesiąc później: ta sama historia i jeden nowy zakup, ze strony Transakcje
  await page.goto('/transactions'); await closeOverlays(page);
  dlg = await open(page);
  const next = [['Stock purchase', 'PKO', 'PKO.PL', 'STOCK', '2026-06-02 10:00:00', -310, 5, 'OPEN BUY PKO.PL 5 @ 62.00'], ...rows];
  await upload(dlg, await xlsx('konto2.xlsx', { 'Cash Operations': [...CASH, ...next] }));
  await expect(dlg).toContainText('Już w portfelu: 4');
  await expect(dlg.getByRole('button', { name: 'Zmień pozycje i gotówkę' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.getByRole('region', { name: 'Po imporcie' })).toContainText('6 → 11');
  await finish(page, dlg, 'Importuj (1)');
  d = await serverData(context.request, p.id);
  expect([pos(d, 'PKO.WA').qty, d.cash.PLN, d.transactions.length]).toEqual([11, 998, 6]);
});

test('XTB od połowy historii: numery pozycji, split i wynik partii jak w XTB', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const file = await xlsx('xtb.xlsx', {
    'Closed Positions': [['Closed Positions'], ['Instrument', 'Ticker', 'Category', 'Type', 'Volume', 'Open Price', 'Open Time (UTC)', 'Close Price', 'Close Time (UTC)', 'Profit/Loss', 'Position ID'],
      ['A', 'PKO.PL', 'STOCK', 'BUY', 5, 20, '2025-06-01 10:00:00', 60, '2026-02-02 10:00:00', 200, 11], ['Profit/loss', '', '', '', '', '', '', '', '', 200, '']],
    'Cash Operations': [['Type', 'Instrument', 'Ticker', 'Category', 'Time', 'Amount', 'ID', 'Comment', 'Product', 'Position ID'],
      ['Stock purchase', 'C', 'CDR.PL', 'STOCK', '2026-03-10 10:00:00', -400, 904, 'OPEN BUY CDR.PL 2 @ 200.00', 'My Trades', 13], ['Stocks/ETF sale', 'A', 'PKO.PL', 'STOCK', '2026-02-02 10:00:00', 300, 903, 'CLOSE BUY PKO.PL 5/15 @ 60.00', 'My Trades', 11],
      ['Stock purchase', 'A', 'PKO.PL', 'STOCK', '2026-01-12 10:00:00', -500, 902, 'OPEN BUY PKO.PL 10 @ 50.00', 'My Trades', 12], ['Deposit', '', '', '', '2026-01-10 10:00:00', 1000, 901, 'x', '', '']],
    'Open Positions': [['Product', 'Instrument/Position', 'Ticker', 'Category', 'Type', 'Volume', 'Current price', 'Open price', 'Open time (UTC)'],
      ['My Trades', '11', 'PKO.PL', '', 'BUY', 5, 62, 20, '2025-06-01 10:00:00'], ['My Trades', '12', 'PKO.PL', '', 'BUY', 10, 62, 50, '2026-01-12 10:00:00'], ['My Trades', '13', 'CDR.PL', '', 'BUY', 10, 45, 40, '2026-03-10 10:00:00']],
  });
  let dlg = await open(page);
  await upload(dlg, file);
  await expect(dlg).toContainText('Ilości zgodne z XTB (Open Positions). Sprawdzone spółki: 2.');
  await expect(dlg).toContainText('Plik zaczyna się');
  await finish(page, dlg, /^Importuj/);
  const d = await serverData(context.request, p.id);
  expect(d.portfolio.holdings.map(h => [h.symbol, h.qty, h.avgPrice]).sort()).toEqual([['CDR.WA', 10, 40], ['PKO.WA', 15, 40]]);
  expect(d.cash).toEqual({ PLN: 400 });
  expect(d.transactions.find(t => t.type === 'SPLIT')).toMatchObject({ symbol: 'CDR.WA', ratio: 5 });
  await page.goto('/closed'); await closeOverlays(page);
  await expect(page.locator('main')).toContainText('+200,00');
  // Ten sam plik drugi raz: nic nowego
  await page.goto('/transactions'); await closeOverlays(page);
  dlg = await open(page);
  await upload(dlg, file);
  await expect(dlg).toContainText('Wszystkie transakcje z tego pliku już masz w portfelu.');
});

test('XTB na raty: najpierw ostatni okres, potem starszy; cofnięcie oddaje stan po pierwszym pliku', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const HC = [['Closed Positions'], ['Instrument', 'Ticker', 'Category', 'Type', 'Volume', 'Open Price', 'Open Time (UTC)', 'Close Price', 'Close Time (UTC)', 'Profit/Loss', 'Position ID']];
  const HO = [['Type', 'Instrument', 'Ticker', 'Category', 'Time', 'Amount', 'ID', 'Comment', 'Product', 'Position ID']];
  const OPEN = [['Product', 'Instrument/Position', 'Ticker', 'Category', 'Type', 'Volume', 'Current price', 'Open price', 'Open time (UTC)'], ['My Trades', '21', 'PKO.PL', '', 'BUY', 5, 62, 20, '2025-06-01 10:00:00']];
  const newer = [['Stocks/ETF sale', 'A', 'PKO.PL', 'STOCK', '2026-02-02 10:00:00', 120, 703, 'CLOSE BUY PKO.PL 2/10 @ 60.00', 'My Trades', 21]];
  const older = [['Stocks/ETF sale', 'A', 'PKO.PL', 'STOCK', '2025-09-01 10:00:00', 90, 702, 'CLOSE BUY PKO.PL 3/10 @ 30.00', 'My Trades', 21], ['Stock purchase', 'A', 'PKO.PL', 'STOCK', '2025-06-01 10:00:00', -200, 701, 'OPEN BUY PKO.PL 10 @ 20.00', 'My Trades', 21], ['Deposit', '', '', '', '2025-05-01 10:00:00', 500, 700, 'x', '', '']];
  const c2 = ['A', 'PKO.PL', 'STOCK', 'BUY', 2, 20, '2025-06-01 10:00:00', 60, '2026-02-02 10:00:00', 80, 21], c1 = ['A', 'PKO.PL', 'STOCK', 'BUY', 3, 20, '2025-06-01 10:00:00', 30, '2025-09-01 10:00:00', 30, 21];
  const state = async () => { const d = await serverData(context.request, p.id); return [d.portfolio.holdings.map(h => [h.symbol, h.qty, h.avgPrice]), d.cash, d.transactions.map(t => [t.type, t.qty]).sort()]; };

  let dlg = await open(page);
  await upload(dlg, await xlsx('2026.xlsx', { 'Closed Positions': [...HC, c2], 'Cash Operations': [...HO, ...newer], 'Open Positions': OPEN }));
  await finish(page, dlg, /^Importuj/);
  const first = await state();
  expect(first).toEqual([[['PKO.WA', 5, 20]], { PLN: 120 }, [['BUY', 2], ['BUY', 5], ['SELL', 2]]]);

  await page.goto('/transactions'); await closeOverlays(page);
  dlg = await open(page);
  await upload(dlg, await xlsx('calosc.xlsx', { 'Closed Positions': [...HC, c2, c1], 'Cash Operations': [...HO, ...newer, ...older], 'Open Positions': OPEN }));
  const done = await finish(page, dlg, /^Importuj/);
  expect(await state()).toEqual([[['PKO.WA', 5, 20]], { PLN: 510 }, [['BUY', 10], ['CASH', null], ['SELL', 2], ['SELL', 3]]]);
  await done.getByRole('button', { name: /Cofnij/ }).click();
  await expect.poll(state).toEqual(first);
});

// Portfel wczytany dawną wersją: bez numerów pozycji, brakuje 5 akcji sprzed okresu, wykres i notatka zebrane po drodze.
test('stary portfel: ten sam plik zastępuje historię bez usuwania portfela; cofnięcie oddaje poprzedni stan', async ({ page, context, user }) => {
  const old = (id, type, symbol, qty, price, date, x = {}) => ({ id: `s${id}${Date.now()}`, type, symbol, qty, price, currency: 'PLN', date, brokerPositionId: String(id), importId: 'imp_1', ...x });
  const snapshots = Object.fromEntries([9, 8, 7, 6, 5, 4, 3, 2].map(n => [day(-n), 700 + n]));
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 8, avgPrice: 50, currency: 'PLN' }], cash: { PLN: 620 }, snapshots,
    transactions: [old(701, 'CASH', '', null, 1000, '2026-01-10'), old(702, 'BUY', 'PKO.WA', 10, 50, '2026-01-12', { cashAmount: -500, cashCurrency: 'PLN', labels: ['długi termin'] }), old(703, 'SELL', 'PKO.WA', 2, 60, '2026-02-02', { cashAmount: 120, cashCurrency: 'PLN' })],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/transactions' });
  const file = await xlsx('xtb.xlsx', {
    'Closed Positions': [['Closed Positions'], ['Instrument', 'Ticker', 'Category', 'Type', 'Volume', 'Open Price', 'Open Time (UTC)', 'Close Price', 'Close Time (UTC)', 'Profit/Loss', 'Position ID'], ['A', 'PKO.PL', 'STOCK', 'BUY', 2, 20, '2025-06-01 10:00:00', 60, '2026-02-02 10:00:00', 80, 11]],
    'Cash Operations': [['Type', 'Instrument', 'Ticker', 'Category', 'Time', 'Amount', 'ID', 'Comment', 'Product', 'Position ID'],
      ['Stocks/ETF sale', 'A', 'PKO.PL', 'STOCK', '2026-02-02 10:00:00', 120, 703, 'CLOSE BUY PKO.PL 2/7 @ 60.00', 'My Trades', 11], ['Stock purchase', 'A', 'PKO.PL', 'STOCK', '2026-01-12 10:00:00', -500, 702, 'OPEN BUY PKO.PL 10 @ 50.00', 'My Trades', 12], ['Deposit', '', '', '', '2026-01-10 10:00:00', 1000, 701, 'x', '', '']],
    'Open Positions': [['Product', 'Instrument/Position', 'Ticker', 'Category', 'Type', 'Volume', 'Current price', 'Open price', 'Open time (UTC)'], ['My Trades', '11', 'PKO.PL', '', 'BUY', 5, 62, 20, '2025-06-01 10:00:00'], ['My Trades', '12', 'PKO.PL', '', 'BUY', 10, 62, 50, '2026-01-12 10:00:00']],
  });
  await closeOverlays(page);
  let dlg = await open(page);
  await upload(dlg, file);
  await expect(dlg.getByRole('button', { name: 'Zastąp historię' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.getByRole('region', { name: 'Po imporcie' })).toContainText('8 → 15');
  // Inny tryb: podpowiedź, dlaczego lepiej zastąpić
  await dlg.getByRole('button', { name: 'Tylko dopisz do historii' }).click();
  await expect(dlg).toContainText('Najlepiej wybierz „Zastąp historię”');
  await dlg.getByRole('button', { name: 'Zastąp historię' }).click();
  const done = await finish(page, dlg, /^Importuj/);
  let d = await serverData(context.request, p.id);
  expect(d.portfolio.holdings.map(h => [h.symbol, h.qty, h.avgPrice])).toEqual([['PKO.WA', 15, 40]]);
  expect(d.cash).toEqual({ PLN: 620 });
  expect(d.transactions.filter(t => t.type === 'SELL')).toHaveLength(1);
  expect(d.transactions.find(t => t.price === 50).labels).toEqual(['długi termin']);
  for (const [date, v] of Object.entries(snapshots)) expect(d.snapshots[date]).toBe(v);
  await done.getByRole('button', { name: /Cofnij/ }).click();
  await expect.poll(async () => { d = await serverData(context.request, p.id); return [d.portfolio.holdings[0].qty, d.cash.PLN, d.transactions.length, d.transactions.filter(t => t.importId === 'imp_1').length]; }).toEqual([8, 620, 3, 3]);

  // Plik krótszy niż historia w portfelu: zastąpienia nie ma, jest podpowiedź, od kiedy eksportować
  dlg = page.getByRole('dialog', { name: 'Import z pliku' });
  await upload(dlg, await xlsx('krotki.xlsx', { 'Cash Operations': [['Type', 'Instrument', 'Ticker', 'Category', 'Time', 'Amount', 'ID', 'Comment', 'Product', 'Position ID'], ['Stocks/ETF sale', 'A', 'PKO.PL', 'STOCK', '2026-02-02 10:00:00', 120, 703, 'CLOSE BUY PKO.PL 2/7 @ 60.00', 'My Trades', 11], ['Deposit', '', '', '', '2026-02-01 10:00:00', 5, 799, 'x', '', '']],
    'Open Positions': [['Product', 'Instrument/Position', 'Ticker', 'Category', 'Type', 'Volume', 'Current price', 'Open price', 'Open time (UTC)'], ['My Trades', '11', 'PKO.PL', '', 'BUY', 5, 62, 20, '2025-06-01 10:00:00']] }));
  await expect(dlg).toContainText('wyeksportuj z XTB okres od');
  await expect(dlg.getByRole('button', { name: 'Zastąp historię' })).toHaveCount(0);
});

test('akcje wpisane ręcznie: plik z ich historią nie dodaje ich drugi raz', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PZU.WA', qty: 25, avgPrice: 52, currency: 'PLN' }], cash: { PLN: 100 } });
  await openApp(page, user, { portfolioId: p.id, path: '/transactions' });
  let dlg = await open(page);
  await upload(dlg, csv('h.csv', ...HISTORY));
  await expect(dlg.getByRole('button', { name: 'Tylko dopisz do historii' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg).toContainText('Pozycje się nie zmienią.');
  const done = await finish(page, dlg, 'Importuj (4)');
  await expect(done).toContainText('Pozycje i gotówka zostały bez zmian');
  let d = await serverData(context.request, p.id);
  expect([d.portfolio.holdings.map(h => h.qty), d.cash.PLN, d.transactions.length]).toEqual([[25], 100, 4]);
  await done.getByRole('button', { name: 'Zobacz transakcje' }).click();
  // Ten sam plik jeszcze raz: nie ma czego importować
  dlg = await open(page);
  await upload(dlg, csv('h.csv', ...HISTORY));
  await expect(dlg).toContainText('Wszystkie transakcje z tego pliku już masz w portfelu.');
  await expect(dlg.getByRole('button', { name: 'Zapisz zmiany' })).toBeDisabled();
});

test('historia wczytana kiedyś bez pozycji: ten sam plik uzupełnia pusty portfel', async ({ page, context, user }) => {
  const u = Math.random().toString(36).slice(2, 8);
  const p = await seedPortfolio(context.request, { transactions: [{ id: `${u}1`, type: 'CASH', symbol: '', qty: null, price: 5000, currency: 'PLN', date: '2026-01-10' }, { id: `${u}2`, type: 'BUY', symbol: 'PZU.WA', qty: 20, price: 50, currency: 'PLN', date: '2026-02-01' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const dlg = await open(page);
  await upload(dlg, csv('h.csv', ...HISTORY.slice(0, 3)));
  await expect(dlg.getByRole('region', { name: 'Po imporcie' })).toContainText('PZU.WA');
  await finish(page, dlg, 'Zapisz zmiany');
  const d = await serverData(context.request, p.id);
  expect([pos(d, 'PZU.WA').qty, d.cash.PLN, d.transactions.length]).toEqual([20, 4000, 2]);
});

test('mBank: Windows-1250, tickery z podpowiedzi, brakujący dopisany później', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await context.route(/\/api\/search\?/, r => r.fulfill({ json: { results: /APPLE/.test(decodeURIComponent(r.request().url())) ? [{ symbol: 'APC.DE', name: 'Apple' }, { symbol: 'AAPL', name: 'Apple' }] : [] } }));
  await openApp(page, user, { portfolioId: p.id, path: '/transactions' });
  // „Giełda” i „Wartość” w Windows-1250
  const file = { name: 'emakler.csv', mimeType: 'text/csv', buffer: Buffer.from(['mBank S.A.;', 'Rachunek;123;', 'Czas transakcji;Papier;Gie\xB3da;K/S;Liczba;Kurs;Waluta;Prowizja;Waluta;Warto\x9C\xE6;Waluta;',
    '05.03.2026 10:12:33;CDPROJEKT;WWA-GPW;K;5;250,40;PLN;4,88;PLN;1 252,00;PLN;', '06.03.2026 16:02:01;APPLE INC;USA-NASDAQ;K;2;210,10;USD;5,00;USD;420,20;USD;',
    '07.03.2026 16:02:01;DZIWNA SPOLKA;USA-NYSE;K;1;10,00;USD;0,00;USD;10,00;USD;'].join('\r\n'), 'latin1') };
  let dlg = await open(page);
  await upload(dlg, file);
  await expect(dlg.getByLabel('Symbol: APPLE INC')).toHaveValue('AAPL');
  await expect(dlg).toContainText('Bez tickera, nie wejdą: 1');
  await expect(dlg).toContainText('gotówka jest szacunkowa');
  await (await finish(page, dlg, 'Importuj (2)')).getByRole('button', { name: 'Zobacz portfel' }).click();
  let d = await serverData(context.request, p.id);
  expect(d.transactions.map(x => [x.date, x.symbol, x.qty, x.price, x.currency, x.fee])).toEqual([['2026-03-05', 'CDR.WA', 5, 250.4, 'PLN', 4.88], ['2026-03-06', 'AAPL', 2, 210.1, 'USD', 5]]);
  expect(d.portfolio.holdings.map(h => h.symbol).sort()).toEqual(['AAPL', 'CDR.WA']);
  // Drugi raz ten sam plik: nic się nie dubluje, dopisany ticker dokłada brakujący wiersz.
  await page.goto('/transactions'); await closeOverlays(page);
  dlg = await open(page);
  await upload(dlg, file);
  await expect(dlg).toContainText('Już w portfelu: 2');
  await dlg.getByLabel('Symbol: DZIWNA SPOLKA').fill('dzw');
  await finish(page, dlg, 'Importuj (1)');
  d = await serverData(context.request, p.id);
  expect(d.portfolio.holdings.map(h => [h.symbol, h.qty]).sort()).toEqual([['AAPL', 2], ['CDR.WA', 5], ['DZW', 1]]);
});

test('mBank: ETF-y z Xetry i Londynu, zapamiętana sama końcówka giełdy już nie przeszkadza', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await page.addInitScript(() => localStorage.setItem('myfund_csv_symbols', JSON.stringify({ 'AAA1 GR ETF': '.DE', 'DZIWNY ETF': '.L' })));
  await context.route(/\/api\/search\?/, r => r.fulfill({ json: { results: /DZIWNY/.test(decodeURIComponent(r.request().url())) ? [{ symbol: 'DZW.DE' }, { symbol: 'DZW.L' }] : [] } }));
  await context.route(/\/api\/quotes\?.*AAA1/, r => r.fulfill({ json: { quotes: Object.fromEntries(new URL(r.request().url()).searchParams.get('symbols').split(',').map(s => [s, s === 'ZLY' ? { notFound: true } : { quote: { regularMarketPrice: 40, currency: s.endsWith('.L') ? 'GBP' : 'EUR' } }])) } }));
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const dlg = await open(page);
  await upload(dlg, csv('emakler.csv', '#Imię i nazwisko', 'Janina Kowalska', 'Czas transakcji;Papier;Giełda;K/S;Liczba;Kurs;Waluta;Prowizja;Waluta;Wartość;Waluta',
    '06.11.2026 13:17:31;AAA1 GR ETF;DEU-XETRA;K;2;40,00;EUR;0,00;PLN;340,00;PLN', '06.11.2026 12:17:31;DZIWNY ETF;GBR-LSE;K;1;30,00;GBP;0,00;PLN;150,00;PLN'));
  await expect(dlg.getByLabel('Symbol: DZIWNY ETF')).toHaveValue('DZW.L');
  await expect(dlg.getByLabel('Symbol: AAA1 GR ETF')).toHaveCount(0);
  await finish(page, dlg, 'Importuj (2)');
  const d = await serverData(context.request, p.id);
  expect(d.portfolio.holdings.map(h => [h.symbol, h.qty, h.currency]).sort()).toEqual([['AAA1.DE', 2, 'EUR'], ['DZW.L', 1, 'GBP']]);
  expect(d.transactions.map(x => [x.symbol, x.cashAmount, x.cashCurrency]).sort()).toEqual([['AAA1.DE', -340, 'PLN'], ['DZW.L', -150, 'PLN']]);
  expect(JSON.stringify(d)).not.toContain('Kowalska');
});

test('zakup w dolarach z konta w złotych, brakujące zakupy, zły ticker i nieczytelny plik', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await context.route(/\/api\/fx-rate\?/, r => r.fulfill({ json: { rates: Object.fromEntries(new URL(r.request().url()).searchParams.get('dates').split(',').map(d => [d, 3.9])) } }));
  await context.route(/\/api\/quotes\?.*XYZQ/, r => r.fulfill({ json: { quotes: Object.fromEntries(new URL(r.request().url()).searchParams.get('symbols').split(',').map(s => [s, s === 'XYZQ' ? { notFound: true } : { quote: { regularMarketPrice: 100, currency: 'USD' } }])) } }));
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const dlg = await open(page);
  await upload(dlg, csv('smiec.csv', 'to nie jest', 'zadna historia'));
  await expect(dlg.getByRole('alert')).toContainText('Nie znaleźliśmy tu transakcji');
  await dlg.getByRole('button', { name: 'Inny plik' }).click();
  await upload(dlg, csv('h.csv', 'Data;Typ;Symbol;Ilość;Cena;Waluta', '2026-01-10;Wpłata;;;5000;PLN', '2026-01-12;Kupno;AAPL;5;200;USD', '2026-01-13;Kupno;XYZQ;1;1;USD', '2026-01-14;Sprzedaż;CDR.WA;3;200;PLN'));
  await expect(dlg).toContainText('CDR.WA (3)');
  await expect(dlg).toContainText('brak notowań, sprawdź ticker');
  await dlg.getByLabel('Symbol: XYZQ').fill('msft');
  await expect(dlg.getByRole('region', { name: 'Po imporcie' })).toContainText('MSFT');
  // 5000 + 600 − (1000 + 1) $ po kursie z dnia (3,90), nie po dzisiejszym
  await expect(dlg).toContainText('1 696,10 PLN');
  await finish(page, dlg, 'Importuj (4)');
  const d = await serverData(context.request, p.id);
  expect(d.cash.PLN).toBeCloseTo(5600 - 1001 * 3.9, 2);
  expect(USD_PLN).not.toBe(3.9);
  expect(d.portfolio.holdings.map(h => h.symbol).sort()).toEqual(['AAPL', 'MSFT']);
});

test('ETF z Londynu: zapis czeka na walutę notowania', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await context.route(/\/api\/quotes\?.*format=map.*CSPX/, async r => { await new Promise(ok => setTimeout(ok, 2500)); await r.fulfill({ json: { quotes: { 'CSPX.L': { quote: { regularMarketPrice: 600, currency: 'USD' } } } } }); });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const dlg = await open(page);
  await upload(dlg, csv('xtb.csv', 'ID;Type;Time;Symbol;Comment;Amount', '1;Deposit;12.01.2026 09:00:00;;Wpłata;9000', '2;Stocks/ETF purchase;12.01.2026 10:00:00;CSPX.UK;OPEN BUY 3 @ 590.50;-6900'));
  await expect(dlg.getByRole('region', { name: 'Po imporcie' })).toContainText('CSPX.L');
  await expect(dlg.getByRole('button', { name: 'Importuj (2)' })).toBeDisabled();
  await finish(page, dlg, 'Importuj (2)');
  const d = await serverData(context.request, p.id);
  expect([pos(d, 'CSPX.L').currency, pos(d, 'CSPX.L').avgPrice, d.cash]).toEqual(['USD', 590.5, { PLN: 2100 }]);
});

test('lista pozycji: wklejona do pustego portfela, potem aktualizacja i zastąpienie', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  let dlg = await open(page);
  await dlg.getByText('Wklej tabelę zamiast pliku').click();
  await dlg.getByRole('textbox', { name: 'Wklej tabelę zamiast pliku' }).fill('PKO.WA;100;31,20;PLN;2024-03-01\nAAPL;10;185,50;USD;2024-05-20');
  await dlg.getByRole('button', { name: 'Odczytaj' }).click();
  await (await finish(page, dlg, 'Importuj (2)')).getByRole('button', { name: 'Zobacz portfel' }).click();
  await page.goto('/transactions'); await closeOverlays(page);
  const list = csv('pozycje.csv', 'Symbol;Ilość;Śr. zakup;Waluta;Cena', 'PKO.WA;120;33;PLN;62', 'PZU.WA;5;48;PLN;55');
  dlg = await open(page);
  await upload(dlg, list);
  await expect(dlg).toContainText('Lista pozycji');
  await expect(dlg.getByRole('region', { name: 'Po imporcie' })).toContainText('100 → 120');
  await dlg.getByRole('button', { name: 'Zastąp portfel' }).click();
  await expect(dlg.getByRole('region', { name: 'Po imporcie' })).toContainText('pozycja zamknięta');
  await dlg.getByRole('button', { name: 'Dodaj / aktualizuj' }).click();
  await finish(page, dlg, /Importuj|Zapisz/);
  const d = await serverData(context.request, p.id);
  expect(d.portfolio.holdings.map(h => [h.symbol, h.qty, h.avgPrice]).sort()).toEqual([['AAPL', 10, 185.5], ['PKO.WA', 120, 33], ['PZU.WA', 5, 48]]);
});

test('widok „Wszystkie”: trzeba wskazać portfel; cofnięcie z Ustawień ostrzega o późniejszych zmianach', async ({ page, context, user }) => {
  const a = await seedPortfolio(context.request, { name: 'Zwykły', holdings: [{ symbol: 'CDR.WA', qty: 1, avgPrice: 200, currency: 'PLN' }] });
  const b = await seedPortfolio(context.request, { name: 'IKE' });
  await context.route(/\/api\/fx-rate\?/, r => r.fulfill({ json: { rates: Object.fromEntries(new URL(r.request().url()).searchParams.get('dates').split(',').map(x => [x, USD_PLN])) } }));
  await openApp(page, user, { portfolioId: 'all', path: '/' });
  await page.goto('/?action=import');
  const dlg = page.getByRole('dialog', { name: 'Import z pliku' });
  await upload(dlg, csv('h.csv', ...HISTORY));
  await expect(dlg).toContainText('Wybierz go powyżej');
  await dlg.getByRole('combobox').first().selectOption({ label: 'IKE (PLN)' });
  await (await finish(page, dlg, 'Importuj (4)')).getByRole('button', { name: 'Zobacz portfel' }).click();
  expect((await serverData(context.request, a.id)).transactions).toEqual([]);
  // Wykres z poprzednich miesięcy dochodzi sam, w tle
  await expect.poll(async () => (await serverData(context.request, b.id)).snapshotsRebuilt.length, { timeout: 20_000 }).toBeGreaterThan(100);
  let d = await serverData(context.request, b.id);
  expect(pos(d, 'PZU.WA').qty).toBe(25);
  await context.request.post(`/api/portfolios/${b.id}/data`, { data: { ...d, _version: undefined, cash: { PLN: 1 } } });
  await page.addInitScript(id => { localStorage.setItem('myfund_settings_section', 'data'); localStorage.setItem('myfund_active_portfolio', id); }, b.id);
  await page.goto('/settings'); await closeOverlays(page);
  await page.locator('main').getByRole('button', { name: 'Cofnij' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('skasuje też te późniejsze zmiany');
  await confirm.getByRole('button', { name: 'Usuń' }).click();
  await expect.poll(async () => (await serverData(context.request, b.id)).transactions.length).toBe(0);
  d = await serverData(context.request, b.id);
  expect([d.portfolio.holdings, d.snapshotsRebuilt, d.historyMeta]).toEqual([[], [], null]);
});

test('PKO BP i ING: transakcje razem z historią finansową; historia bez rozpoznanej daty nie wchodzi jako stan portfela', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const dlg = await open(page);
  await upload(dlg, csv('daty.csv', 'Kiedy;Walor;Rodzaj;Ilość;Cena;Waluta', 'I kwartał;PKO;Kupno;10;60;PLN', 'II kwartał;PKO;Sprzedaż;10;61;PLN'));
  await expect(dlg.getByRole('alert')).toContainText('w której kolumnie jest data');
  await expect(dlg.getByRole('button', { name: /^Importuj|^Aktualizuj/ })).toHaveCount(0);
  await dlg.getByRole('button', { name: 'Inny plik' }).click();
  await upload(dlg,
    csv('pko.csv', 'Czas zawarcia;Walor;Giełda;Waluta notowania;Oferta;Ilość;Kurs;Waluta Kurs;Wartość;Waluta Wartość;Prowizja;Waluta Prowizja;Numer transakcji;Status zlecenia', '19-05-2026 16:07:40;KGHM;WWA;PLN;Sprzedaż;40;160,00;PLN;6400,00;PLN;10,00;PLN;Z2;Zrealizowane', '14-01-2026 16:23:06;KGHM;WWA;PLN;Kupno;100;150,00;PLN;15000,00;PLN;30,00;PLN;Z1;Zrealizowane'),
    csv('ing-transakcje.csv', '15-01-2026 14:25:33;123456789;ETFSP500;Kupno;35;200,00;7\u00a0000,00;20.00;7\u00a0020,00'),
    csv('ing-finanse.csv', '1;15-01-2026;Blokady;Blokada pod zlecenie kupna 3, PLETFSP00013, 35 x 200;-7020.00;0.00;PLN', '2;10-01-2026;Wpłaty/wypłaty;WPL/1/Zasilenie rachunku;30000.00;30000.00;PLN'));
  await finish(page, dlg, 'Importuj (4)');
  const d = await serverData(context.request, p.id);
  expect(d.portfolio.holdings.map(h => [h.symbol, h.qty]).sort()).toEqual([['ETFSP500.WA', 35], ['KGH.WA', 60]]);
  expect(d.cash).toEqual({ PLN: 14340 });
});

test('nieznane biuro: stary Excel i tabela HTML z końcówką .xls wchodzą bez wskazywania kolumn', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  const dlg = await open(page);
  const type = 'application/vnd.ms-excel', buffer = readFileSync(new URL('../src/utils/testdata/stary-excel.xls', import.meta.url));
  const html = '<html><meta charset="utf-8"><table><tr><td colspan="6">Historia</td></tr><tr><th>Data transakcji</th><th>Rodzaj</th><th>Walor</th><th>Liczba [szt.]</th><th>Kurs [PLN]</th><th>Prowizja maklerska</th></tr><tr><td>02.02.2026</td><td>Kupno</td><td>PZU</td><td>20</td><td>50,00</td><td>3,00</td></tr></table></html>';
  await upload(dlg, { name: 'historia.xls', mimeType: type, buffer }, { name: 'raport.xls', mimeType: type, buffer: Buffer.from(html) });
  await finish(page, dlg, 'Importuj (46)');
  const d = await serverData(context.request, p.id);
  expect(d.transactions.filter(t => t.symbol === 'KGH.WA')).toHaveLength(45);
  expect(pos(d, 'PZU.WA')).toMatchObject({ qty: 20, avgPrice: 50.15, currency: 'PLN' });
});
