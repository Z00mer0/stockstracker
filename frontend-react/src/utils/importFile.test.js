import { describe, expect, it } from 'vitest';
import { fileType, readImportFile, readSheetSources, readTableSource, readTextSources } from './importFile.js';
import { maskFileName } from './importNote.js';
import { combineSheets, planImport, rewriteInfo, suggestApply, undoPoint } from './importApply.js';
import { dedupeAgainstExisting } from './brokerDedupe.js';
import { toCsv, transactionHeaders, transactionRows } from './exporters.js';
import { incompleteHistory, positionMismatches } from './ledger.js';
import { computeRealizedTrades } from './realizedPL.js';
import { simulate } from './rebuildHistory.js';
import { detectSplits } from '../hooks/useSplitDetector.js';
import pl from '../translations/pl.js';
import en from '../translations/en.js';

// Cały łańcuch jak w oknie importu: tekst → źródła → transakcje → portfel.
const rates = { USD: 4, EUR: 4.5, GBP: 5 };
function portfolio(sources, symbols = {}) {
  const read = sources.map(s => (s.kind === 'table' ? { ...s, ...readTableSource(s, symbols) } : s));
  const lots = read.flatMap(s => s.lots ?? []), incoming = combineSheets(read.map(s => s.transactions ?? []), lots);
  const plan = planImport({}, { incoming, lots, positionsOnly: lots.length > 0 && !incoming.length, rate: c => rates[c] ?? 1 });
  return { read, plan, pos: Object.fromEntries(plan.holdings.map(h => [h.symbol, [+h.qty.toFixed(6), +h.avgPrice.toFixed(4), h.currency]])), cash: Object.fromEntries(Object.entries(plan.cash).map(([c, v]) => [c, +v.toFixed(2)])) };
}
const text = (...lines) => readTextSources('plik.csv', lines.join('\n'), 'PLN');

describe('rozpoznawanie pliku', () => {
  it('po pierwszych bajtach, nie po nazwie', () => {
    const b = (...x) => new Uint8Array([...x, 0, 0]);
    expect([b(0x50, 0x4b, 3, 4), b(0xd0, 0xcf, 0x11, 0xe0), b(0x25, 0x50, 0x44, 0x46), b(0xff, 0xd8, 0xff), b(0x89, 0x50, 0x4e, 0x47), b(68, 97, 116, 97), new TextEncoder().encode('PKO.WA;10;50')].map(fileType)).toEqual(['xlsx', 'xls', 'pdf', 'image', 'image', 'text', 'text']);
  });
  it('stary .xls, śmieci i pusty plik: komunikat zamiast błędu', async () => {
    const read = async bytes => (await readImportFile(new File([bytes], 'x'), 'PLN'))[0];
    expect(await read(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]))).toMatchObject({ kind: 'error', error: 'bi_xls_unsupported' });
    expect(await read('')).toMatchObject({ kind: 'error', error: 'imp_no_data' });
    expect(await read('ala ma kota')).toMatchObject({ kind: 'error', error: 'imp_no_data' });
    expect(await read(new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]))).toMatchObject({ kind: 'error', error: 'bi_read_failed' });
  });
});

describe('biura: od pliku do portfela', () => {
  it('XTB: historia gotówkowa z CSV', () => {
    const p = portfolio(text('ID;Type;Time;Symbol;Comment;Amount',
      '5;Stocks/ETF sale;02.04.2024 11:42:37;PKO.PL;CLOSE BUY 4/10 @ 60.00;240', '4;Withholding tax;01.04.2024 10:00:01;AAPL.US;AAPL.US USD WHT 15%;-1.5', '3;Dividend;01.04.2024 10:00:01;AAPL.US;AAPL.US USD 0.25/ SHR;10',
      '2;Stocks/ETF purchase;02.01.2024 10:21:47;PKO.PL;OPEN BUY 10 @ 50.00;-500', '1;Stocks/ETF purchase;02.01.2024 10:20:00;AAPL.US;OPEN BUY 2 @ 180.00;-1450', '0;Deposit;02.01.2024 09:00:00;;Wpłata;3000'));
    expect(p.pos).toEqual({ AAPL: [2, 180, 'USD'], 'PKO.WA': [6, 50, 'PLN'] });
    expect(p.cash).toEqual({ PLN: 3000 - 1450 - 500 + 8.5 + 240 });
  });

  it('XTB: arkusz z trzema zakładkami, także zakupy sprzed okresu eksportu', () => {
    const p = portfolio(readSheetSources('xtb.xlsx', [
      { name: 'Closed Positions', rows: [['Instrument', 'Ticker', 'Category', 'Type', 'Volume', 'Open time (UTC)', 'Open Price', 'Close time (UTC)', 'Close Price', 'Gross P/L'],
        ['Allegro', 'ALE.PL', 'STOCK', 'BUY', 10, '2023-03-01 10:00:00', 30, '2025-02-01 10:00:00', 35, 50]] },
      { name: 'Cash Operations', rows: [['Type', 'Instrument', 'Ticker', 'Category', 'Time', 'Amount', 'ID', 'Comment'],
        ['Stock sell', 'Allegro', 'ALE.PL', 'STOCK', '2025-02-01 10:00:00', 350, 3, 'CLOSE BUY ALE.PL 10 @ 35.00'],
        ['Stock purchase', 'PKO', 'PKO.PL', 'STOCK', '2025-01-15 10:00:00', -300, 2, 'OPEN BUY PKO.PL 5 @ 60.00'],
        ['Deposit', '', '', '', '2025-01-10 10:00:00', 1000, 1, 'Deposit']] },
      { name: 'Open Positions', rows: [['Product', 'Instrument/Position', 'Ticker', 'Type', 'Volume', 'Current price', 'Open price', 'Open time (UTC)'],
        ['My Trades', 'PKO', 'PKO.PL', '', 5, 70, 60, ''], ['My Trades', '11', 'PKO.PL', 'BUY', 5, 70, 60, '2025-01-15 10:00:00'],
        ['My Trades', '10', 'CDR.PL', 'BUY', 3, 250, 120, '2022-05-05 10:00:00']] },
    ], 'PLN'));
    expect(p.pos).toEqual({ 'CDR.WA': [3, 120, 'PLN'], 'PKO.WA': [5, 60, 'PLN'] });
    expect([p.cash, p.plan.short, p.plan.diffs]).toEqual([{ PLN: 1050 }, [], []]);
  });

  it('XTB: samo Open Positions', () => {
    const p = portfolio(readSheetSources('x.xlsx', [{ name: 'OPEN POSITION 28122026', rows: [['Position', 'Symbol', 'Type', 'Volume', 'Open time', 'Open price', 'Market price'], ['1', 'AAPL.US', 'BUY', 2, '05.01.2026 10:00', 200, 250], ['2', 'AAPL.US', 'BUY', 1, '05.03.2026 10:00', 230, 250]] }], 'PLN'));
    expect(p.pos).toEqual({ AAPL: [3, 210, 'USD'] });
    expect(p.plan.transactions.map(t => t.date)).toEqual(['2026-01-05', '2026-03-05']);
  });

  it('mBank: nazwy spółek, dane rachunku nad tabelą', () => {
    const p = portfolio(text('mBank S.A.;', 'Rachunek;123;', 'Czas transakcji;Papier;Giełda;K/S;Liczba;Kurs;Waluta;Prowizja;Waluta;Wartość;Waluta;',
      '05.03.2026 10:12:33;CDPROJEKT;WWA-GPW;K;5;250,40;PLN;4,88;PLN;1 252,00;PLN;', '06.03.2026 10:12:33;PKOBP;WWA-GPW;K;10;1 060,50;PLN;5,00;PLN;10 605,00;PLN;', '09.03.2026 10:12:33;PKOBP;WWA-GPW;S;4;1 100,00;PLN;5,00;PLN;4 400,00;PLN;'));
    expect(p.pos).toEqual({ 'CDR.WA': [5, 251.376, 'PLN'], 'PKO.WA': [6, 1061, 'PLN'] });
    expect(p.cash).toEqual({ PLN: 4395 });
  });

  it('Bossa: kupno i sprzedaż w kolumnie bez nazwy, najnowsze na górze', () => {
    const p = portfolio(text('data;papier;ISIN;ilość;-;cena;wartość;prowizja;wartość po prowizji;waluta',
      '10.03.2026;PKNORLEN;PLPKN0000018;5;S;70,00;350,00;3,00;347,00;PLN', '10.02.2026;PKNORLEN;PLPKN0000018;12;K;60,00;720,00;3,00;723,00;PLN'));
    expect([p.pos, p.cash, p.plan.short]).toEqual([{ 'PKN.WA': [7, 60.25, 'PLN'] }, { PLN: 347 }, []]);
  });

  it('DEGIRO: ticker z wyszukiwarki, opłata w euro', () => {
    const p = portfolio(text('Date,Time,Product,ISIN,Reference,Venue,Quantity,Price,,Local value,,Value,,Exchange rate,Transaction and/or third,,Total,,Order ID',
      '10-03-2026,15:31,APPLE INC,US0378331005,NDQ,XNAS,4,200.00,USD,-800.00,USD,-740.00,EUR,1.0811,-1.00,EUR,-741.00,EUR,abc'), { US0378331005: 'AAPL' });
    expect(p.pos).toEqual({ AAPL: [4, 200.27, 'USD'] });
  });

  it('Trading 212: dokładna kwota w złotych z kolumny Total', () => {
    const p = portfolio(text('Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total,Currency (Total)',
      'Deposit,2026-01-02 09:00:00,,,,,,,,5000.00,PLN', 'Market buy,2026-01-03 15:31:12,US0378331005,AAPL,Apple,2.5,185.20,USD,4.01,1856.70,PLN', 'Market sell,2026-03-01 16:00:00,US0378331005,AAPL,Apple,1,200.00,USD,4.0,798.50,PLN'));
    expect([p.pos, p.cash]).toEqual([{ AAPL: [1.5, 185.2, 'USD'] }, { PLN: 5000 - 1856.7 + 798.5 }]);
  });

  it('Revolut: wpłata w dolarach', () => {
    const p = portfolio(text('Date,Ticker,Type,Quantity,Price per share,Total Amount,Currency,FX Rate',
      '2026-01-05T14:32:10.123Z,,CASH TOP-UP,,,USD 1000,USD,1.0', '2026-01-05T14:35:00.000Z,MSFT,BUY - MARKET,2,USD 410.50,USD 821,USD,1.0', '2026-02-20T10:00:00.000Z,MSFT,DIVIDEND,,,USD 1.49,USD,1.0'));
    expect([p.pos, p.cash]).toEqual([{ MSFT: [2, 410.5, 'USD'] }, { USD: 180.49 }]);
  });

  it('Interactive Brokers: kupno w dolarach z wpłaty w złotych', () => {
    const p = portfolio(text('Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee', 'Trades,Data,Order,Stocks,USD,AAPL,"2026-03-05, 10:00:00",10,150,151,-1500,-1',
      'Deposits & Withdrawals,Header,Currency,Settle Date,Description,Amount', 'Deposits & Withdrawals,Data,PLN,2026-03-01,Electronic Fund Transfer,10000'));
    expect([p.pos, p.cash]).toEqual([{ AAPL: [10, 150.1, 'USD'] }, { PLN: 10000 - 1501 * 4 }]);
  });
});

// Układ prawdziwego eksportu z xStation (numery pozycji, split, cofnięta dywidenda, CFD); liczby zmyślone.
describe('XTB: arkusze połączone numerem pozycji', () => {
  const CLOSED = ['Instrument', 'Ticker', 'Category', 'Type', 'Volume', 'Open Price', 'Open Time (UTC)', 'Close Price', 'Close Time (UTC)', 'Profit/Loss', 'Gross Profit', 'Position ID'];
  const CASH = ['Type', 'Instrument', 'Ticker', 'Category', 'Time', 'Amount', 'ID', 'Comment', 'Product', 'Position ID'];
  const OPEN = ['Product', 'Instrument/Position', 'Ticker', 'Category', 'Type', 'Volume', 'Value', 'Current price', 'Open price', 'Open time (UTC)'];
  const file = (closed, cash, open) => readSheetSources('x.xlsx', [
    { name: 'Closed Positions', rows: [['Account number', 1], ['Closed Positions'], CLOSED, ...closed, ['Profit/loss', '', '', '', '', '', '', '', '', -5, -5, '']] },
    { name: 'Cash Operations', rows: [['Account number', 1], ['Cash Operations'], CASH, ...cash.map((r, i) => [r[0], '', r[1], 'STOCK', r[2], r[3], 9000 - i, r[4], 'My Trades', r[5] ?? '']), ['Total', '', '', '', '', 0]] },
    { name: 'Open Positions', rows: [['Account number', 1], ['Open Positions'], OPEN, ...open] },
  ], 'USD');
  const closed = (t, qty, open, day, close, end, pl, id, cat = 'STOCK') => ['', t, cat, 'BUY', qty, open, `${day} 10:00:00`, close, `${end} 10:00:00`, pl, pl, id];
  const lot = (id, t, qty, price, day) => ['My Trades', id, t, '', 'BUY', qty, 0, 0, price, `${day} 10:00:00`];

  it('dwie partie po tej samej cenie, część sprzedana, zakup sprzed okresu: ilości i średnie jak w Open Positions', () => {
    const p = portfolio(file(
      [closed('AAA.US', 1, 20, '2025-06-01', 30, '2026-02-01', 10, 101), closed('AAA.US', 2, 50, '2026-01-10', 30, '2026-02-01', -40, 103)],
      [['Stocks/ETF sale', 'AAA.US', '2026-02-01 10:00:00', 30, 'CLOSE BUY AAA.US 1/3 @ 30.00', 101], ['Stocks/ETF sale', 'AAA.US', '2026-02-01 10:00:00', 60, 'CLOSE BUY AAA.US 2/3 @ 30.00', 103],
        ['Stock purchase', 'AAA.US', '2026-01-10 10:00:00', -100, 'OPEN BUY AAA.US 2 @ 50.00', 103], ['Stock purchase', 'AAA.US', '2026-01-10 10:00:00', -50, 'OPEN BUY AAA.US 1 @ 50.00', 104], ['Deposit', '', '2026-01-02 10:00:00', 500, 'x']],
      [lot(101, 'AAA.US', 3, 20, '2025-06-01'), lot(104, 'AAA.US', 1, 50, '2026-01-10')]));
    expect([p.plan.diffs, p.plan.short]).toEqual([[], []]);
    expect(p.pos).toEqual({ AAA: [4, 27.5, 'USD'] });            // (3·20 + 1·50) / 4
    expect(positionMismatches(p.plan.transactions, p.plan.holdings)).toEqual([]);
    const trades = computeRealizedTrades(p.plan.transactions, { USD: 1 });
    expect(trades.map(t => t.plNative).sort()).toEqual([-40, 10]);
    expect(p.plan.since).toBe('2026-01-02');
    expect(dedupeAgainstExisting(combineSheets(p.read.map(s => s.transactions ?? []), p.read.flatMap(s => s.lots ?? [])), p.plan.transactions)).toEqual([]);
  });

  it('wypłata za ułamki akcji przy splicie to sprzedaż: gotówka i historia jak w XTB, stary import do zastąpienia', () => {
    const src = file(
      [closed('AAA.US', 0.1, 400, '2025-01-10', 500, '2025-06-18', 0, 301), closed('AAA.US', 0.1, 400, '2025-01-10', 500, '2025-06-18', 0, 302)],
      [['Withdrawal', '', '2025-06-20 10:00:00', -90, 'x'], ['Fractional shares', 'AAA.US', '2025-06-18 13:26:00', 50, 'AAA.US split 4 for 1', 301], ['Fractional shares', 'AAA.US', '2025-06-18 13:26:00', 50, 'AAA.US split 4 for 1', 302],
        ['Stock purchase', 'BBB.US', '2025-01-11 10:00:00', -20, 'OPEN BUY BBB.US 1 @ 20.00', 303], ['Stock purchase', 'AAA.US', '2025-01-10 10:00:00', -40, 'OPEN BUY AAA.US 0.1 @ 400.00', 301], ['Stock purchase', 'AAA.US', '2025-01-10 10:00:00', -40, 'OPEN BUY AAA.US 0.1 @ 400.00', 302], ['Deposit', '', '2025-01-02 10:00:00', 100, 'x']],
      [lot(303, 'BBB.US', 1, 20, '2025-01-11')]);
    const p = portfolio(src), sold = p.plan.transactions.filter(t => t.type === 'SELL');
    expect(src.flatMap(s => s.skipped ?? [])).toEqual([]);
    expect([p.cash, p.plan.deposits, p.plan.diffs, p.pos]).toEqual([{ USD: 10 }, {}, [], { BBB: [1, 20, 'USD'] }]);
    expect(sold.map(t => [t.symbol, t.qty, t.price, t.cashAmount, t.position])).toEqual([['AAA', 0.1, 500, 50, '301'], ['AAA', 0.1, 500, 50, '302']]);
    expect(positionMismatches(p.plan.transactions, p.plan.holdings)).toEqual([]);
    expect(computeRealizedTrades(p.plan.transactions, { USD: 1 }).map(t => +t.plNative.toFixed(6))).toEqual([10, 10]);
    // Bez arkusza zamkniętych nie wiadomo, ile sztuk: zostaje sama gotówka
    expect(combineSheets([src[1].transactions]).filter(t => t.kind === 'correction').map(t => [t.type, t.price, 'payout' in t])).toEqual([['CASH', 50, false], ['CASH', 50, false]]);
    // Starsza wersja pomijała te wiersze: ten sam plik proponuje zastąpienie historii, a po nim już nie
    const lots = src.flatMap(s => s.lots ?? []), batch = combineSheets(src.map(s => s.transactions ?? []), lots);
    const old = planImport({}, { incoming: combineSheets(src.map(s => (s.transactions ?? []).filter(t => !t.payout)), lots), lots });
    expect([old.deposits.USD, rewriteInfo(old, batch, lots)]).toMatchObject([90, { legacy: true, covers: true, gone: [], outside: [] }]);
    const fixed = planImport(old, { incoming: batch, lots, rewrite: true });
    expect([fixed.cash, rewriteInfo(fixed, batch, lots).legacy]).toEqual([{ USD: 10 }, false]);
  });

  it('split 8:1 z samego pliku: gotówka w starych jednostkach, arkusze pozycji w nowych', () => {
    const p = portfolio(file(
      [closed('BBB.US', 0.4, 100, '2026-10-01', 110, '2026-12-01', 4, 201), closed('BBB.US', 0.8, 90, '2025-05-01', 110, '2026-12-01', 16, 200), closed('BBB.US', 0.1, 700, '2026-09-01', 820, '2026-10-10', 12, 199)],
      [['Stocks/ETF sale', 'BBB.US', '2026-12-01 10:00:00', 44, 'CLOSE BUY BBB.US 0.4/1.2 @ 110.00', 201], ['Stocks/ETF sale', 'BBB.US', '2026-12-01 10:00:00', 88, 'CLOSE BUY BBB.US 0.8/1.2 @ 110.00', 200],
        ['Stock purchase', 'BBB.US', '2026-11-20 10:00:00', -105, 'OPEN BUY BBB.US 1 @ 105.00', 203], ['Stocks/ETF sale', 'BBB.US', '2026-10-10 10:00:00', 82, 'CLOSE BUY BBB.US 0.1 @ 820.00', 199],
        ['Stock purchase', 'BBB.US', '2026-10-02 10:00:00', -80.4, 'OPEN BUY BBB.US 0.1 @ 804.00', 202], ['Stock purchase', 'BBB.US', '2026-10-01 10:00:00', -40, 'OPEN BUY BBB.US 0.05 @ 800.00', 201], ['Stock purchase', 'BBB.US', '2026-09-01 10:00:00', -70, 'OPEN BUY BBB.US 0.1 @ 700.00', 199]],
      [lot(202, 'BBB.US', 0.8, 100.5, '2026-10-02'), lot(203, 'BBB.US', 1, 105, '2026-11-20')]));
    const split = p.plan.transactions.filter(t => t.type === 'SPLIT');
    expect(split).toMatchObject([{ symbol: 'BBB', ratio: 8, date: '2026-11-20', after: '2026-10-10' }]);
    expect([p.plan.diffs, p.pos]).toEqual([[], { BBB: [1.8, 103, 'USD'] }]);
    expect(p.plan.transactions.find(t => t.date === '2025-05-01')).toMatchObject({ qty: 0.1, price: 720 });       // zakup sprzed okresu w jednostkach z tamtego dnia
    expect(computeRealizedTrades(p.plan.transactions, { USD: 1 }).map(t => +t.plNative.toFixed(6)).sort((a, b) => a - b)).toEqual([4, 12, 16]);
    // Aplikacja zna dokładną datę z notowań: nie proponuje tego samego splitu drugi raz
    const known = { BBB: [{ date: '2026-11-16', numerator: 8, denominator: 1, ratio: '8:1' }] };
    expect(detectSplits(p.plan.holdings, p.plan.transactions, known)).toEqual([]);
    expect(dedupeAgainstExisting(split, [{ type: 'SPLIT', symbol: 'BBB', ratio: 8, date: '2026-11-16' }])).toEqual([]);
  });

  // Partia 401 przetrwała split, a kupno i sprzedaż 402 (po dniu 401) były jeszcze przed nim: split leży dopiero po 402.
  it('split 10:1, a przed nim krótkie transakcje: data po ostatniej transakcji w starych cenach', () => {
    const p = portfolio(file(
      [closed('DDD.US', 1, 110, '2025-10-01', 112, '2025-12-10', 2, 401), closed('DDD.US', 0.2, 1120, '2025-11-05', 1130, '2025-11-06', 2, 402), closed('DDD.US', 1, 109, '2025-11-20', 111, '2025-12-10', 2, 403)],
      [['Stock purchase', 'DDD.US', '2025-10-01 10:00:00', -110, 'OPEN BUY DDD.US 0.1 @ 1100.00', 401], ['Stock purchase', 'DDD.US', '2025-11-05 10:00:00', -224, 'OPEN BUY DDD.US 0.2 @ 1120.00', 402],
        ['Stocks/ETF sale', 'DDD.US', '2025-11-06 10:00:00', 226, 'CLOSE BUY DDD.US 0.2 @ 1130.00', 402], ['Stock purchase', 'DDD.US', '2025-11-20 10:00:00', -109, 'OPEN BUY DDD.US 1 @ 109.00', 403],
        ['Stocks/ETF sale', 'DDD.US', '2025-12-10 10:00:00', 112, 'CLOSE BUY DDD.US 1/2 @ 112.00', 401], ['Stocks/ETF sale', 'DDD.US', '2025-12-10 10:00:00', 111, 'CLOSE BUY DDD.US 1/2 @ 111.00', 403],
        ['Stock purchase', 'DDD.US', '2026-03-02 10:00:00', -240, 'OPEN BUY DDD.US 4 @ 60.00', 404]],
      [lot(404, 'DDD.US', 4, 60, '2026-03-02')]));
    expect(p.plan.transactions.filter(t => t.type === 'SPLIT')).toMatchObject([{ symbol: 'DDD', ratio: 10, after: '2025-11-06', date: '2025-11-20' }]);
    expect([p.plan.diffs, p.pos]).toEqual([[], { DDD: [4, 60, 'USD'] }]);
    expect(positionMismatches(p.plan.transactions, p.plan.holdings)).toEqual([]);
    expect(computeRealizedTrades(p.plan.transactions, { USD: 1 }).map(t => +t.plNative.toFixed(6))).toEqual([2, 2, 2]);
    expect(detectSplits(p.plan.holdings, p.plan.transactions, { DDD: [{ date: '2025-11-17', numerator: 10, denominator: 1, ratio: '10:1' }] })).toEqual([]);
  });

  // Handel nocny: 17.11 rano jeszcze po ok. 1110 $ (501 sprzedane, 502 zostaje), po południu już po ok. 111 $.
  it('split w dniu z transakcjami w starych i nowych cenach: ilości i wyniki jak w XTB', () => {
    const p = portfolio(file(
      [closed('EEE.US', 0.2, 1110, '2025-11-17', 1112, '2025-11-17', 0.4, 501), closed('EEE.US', 2, 111, '2025-11-17', 113, '2025-11-18', 4, 503), closed('EEE.US', 1, 110, '2025-11-03', 113, '2025-11-18', 3, 500)],
      [['Stock purchase', 'EEE.US', '2025-11-03 15:00:00', -110, 'OPEN BUY EEE.US 0.1 @ 1100.00', 500], ['Stock purchase', 'EEE.US', '2025-11-17 02:00:00', -222, 'OPEN BUY EEE.US 0.2 @ 1110.00', 501],
        ['Stock purchase', 'EEE.US', '2025-11-17 03:00:00', -111, 'OPEN BUY EEE.US 0.1 @ 1110.00', 502], ['Stocks/ETF sale', 'EEE.US', '2025-11-17 05:00:00', 222.4, 'CLOSE BUY EEE.US 0.2 @ 1112.00', 501],
        ['Stock purchase', 'EEE.US', '2025-11-17 16:00:00', -222, 'OPEN BUY EEE.US 2 @ 111.00', 503], ['Stocks/ETF sale', 'EEE.US', '2025-11-18 16:00:00', 226, 'CLOSE BUY EEE.US 2 @ 113.00', 503], ['Stocks/ETF sale', 'EEE.US', '2025-11-18 16:01:00', 113, 'CLOSE BUY EEE.US 1 @ 113.00', 500]],
      [lot(502, 'EEE.US', 1, 111, '2025-11-17')]));
    expect(p.plan.transactions.filter(t => t.type === 'SPLIT')).toMatchObject([{ symbol: 'EEE', ratio: 10, after: '2025-11-03', date: '2025-11-17' }]);
    expect([p.plan.diffs, p.pos]).toEqual([[], { EEE: [1, 111, 'USD'] }]);
    expect([...incompleteHistory(p.plan.transactions, p.plan.holdings)]).toEqual([]);
    expect(computeRealizedTrades(p.plan.transactions, { USD: 1 }).map(t => +t.plNative.toFixed(6)).sort()).toEqual([0.4, 3, 4]);
    expect(detectSplits(p.plan.holdings, p.plan.transactions, { EEE: [{ date: '2025-11-17', numerator: 10, denominator: 1, ratio: '10:1' }] })).toEqual([]);
  });

  // Najpierw wyciąg z ostatniego okresu, potem cała historia: wynik jak z jednego pliku, a cofnięcie oddaje stan po pierwszym.
  it('starszy okres wgrany później: partie z arkusza pozycji zastępują prawdziwe zakupy, także ze splitem', () => {
    const C = [closed('FFF.US', 2, 50, '2025-10-01', 60, '2026-01-20', 20, 601), closed('FFF.US', 3, 50, '2025-10-01', 55, '2025-12-01', 15, 601)];
    const S = [['Stocks/ETF sale', 'FFF.US', '2026-01-20 10:00:00', 120, 'CLOSE BUY FFF.US 2/10 @ 60.00', 601]];
    const old = [['Stocks/ETF sale', 'FFF.US', '2025-12-01 10:00:00', 165, 'CLOSE BUY FFF.US 3/10 @ 55.00', 601], ['Stock purchase', 'FFF.US', '2025-10-01 10:00:00', -500, 'OPEN BUY FFF.US 1 @ 500.00', 601], ['Deposit', '', '2025-09-01 10:00:00', 1000, 'x']];
    const L = [lot(601, 'FFF.US', 5, 50, '2025-10-01')];
    const step = (st, src, importId) => {
      const lots = src.flatMap(s => s.lots ?? []), incoming = dedupeAgainstExisting(combineSheets(src.map(s => s.transactions ?? []), lots), st.transactions);
      return planImport(st, { incoming, lots, importId, apply: suggestApply(st, incoming), rate: () => 1 });
    };
    const first = step({ transactions: [], holdings: [], cash: {} }, file([C[0]], S, L), 'i1');
    expect(first.holdings).toMatchObject([{ symbol: 'FFF', qty: 5, avgPrice: 50 }]);
    const both = step(first, file(C, [...S, ...old], L), 'i2'), one = step({ transactions: [], holdings: [], cash: {} }, file(C, [...S, ...old], L), 'i3');
    for (const p of [both, one]) {
      expect(p.holdings).toMatchObject([{ symbol: 'FFF', qty: 5, avgPrice: 50 }]);
      expect(p.cash).toEqual({ USD: 785 });
      expect([...incompleteHistory(p.transactions, p.holdings)]).toEqual([]);
      expect(p.transactions.map(t => t.type).sort()).toEqual(['BUY', 'CASH', 'SELL', 'SELL', 'SPLIT']);
      expect(computeRealizedTrades(p.transactions, { USD: 1 }).map(t => +t.plNative.toFixed(6)).sort()).toEqual([15, 20]);
    }
    const undo = undoPoint(first, both), back = [...undo.replaced, ...both.transactions].filter(t => t.importId !== 'i2');
    expect(back.map(t => t.id).sort()).toEqual(first.transactions.map(t => t.id).sort());
    expect(undo.effects[first.transactions[0].id]).toEqual(first.transactions[0].effect ?? null);
    // Portfel zmieniany też ręcznie: pozycje i gotówka zostają, uzupełnia się sama historia
    const mixed = { ...first, transactions: [...first.transactions, { id: 'r', type: 'CASH', price: 7, currency: 'USD', date: '2026-02-01' }], cash: { USD: 127 } };
    expect(step(mixed, file(C, [...S, ...old], L), 'i4')).toMatchObject({ holdings: first.holdings, cash: { USD: 127 }, replaced: expect.any(Array) });
  });

  // Netflix 11.2025: XTB zamknęło stare pozycje bez wyniku („STC Transfer Out”) i otworzyło nowe („Corr split”), a w operacjach gotówkowych nie ma śladu.
  describe('split zapisany jako przeksięgowanie pozycji', () => {
    const H = [...CLOSED, 'Comment'], moved = (r, note) => [...r, note];
    const src = (rows, cash, open) => { const s = [{ name: 'Closed Positions', rows: [['Account number', 1], ['Closed Positions'], H, ...rows] }]; return [...readSheetSources('x.xlsx', s, 'USD'), ...file([], cash, open).filter(x => x.kind !== 'xtb' || x.transactions.length)]; };
    const out = [moved(closed('GGG.US', 0.3, 1000, '2025-10-20', 1000, '2025-11-16', 0, 701), 'STC Transfer Out'), moved(closed('GGG.US', 0.1, 1100, '2025-10-22', 1100, '2025-11-16', 0, 702), 'STC Transfer Out')];
    const buys = [['Stock purchase', 'GGG.US', '2025-10-22 10:00:00', -110, 'OPEN BUY GGG.US 0.1 @ 1100.00', 702], ['Stock purchase', 'GGG.US', '2025-10-20 10:00:00', -300, 'OPEN BUY GGG.US 0.3 @ 1000.00', 701], ['Deposit', '', '2025-10-01 10:00:00', 500, 'x']];
    const sale = ['Stocks/ETF sale', 'GGG.US', '2025-11-18 10:00:00', 224, 'CLOSE BUY GGG.US 2 @ 112.00', 711];

    it('stare zakupy i podział 10:1 zamiast sprzedaży i zakupu; reszta nadal w portfelu', () => {
      const p = portfolio(src([...out, moved(closed('GGG.US', 2, 100, '2025-11-16', 112, '2025-11-18', 24, 711), 'Corr split GGG.US')], [sale, ...buys], [lot(711, 'GGG.US', 1, 100, '2025-11-16'), lot(712, 'GGG.US', 1, 110, '2025-11-16')]));
      expect(p.plan.transactions.filter(t => t.symbol).map(t => t.type).sort()).toEqual(['BUY', 'BUY', 'SELL', 'SPLIT']);
      expect(p.plan.transactions.find(t => t.type === 'SPLIT')).toMatchObject({ symbol: 'GGG', ratio: 10, date: '2025-11-16', after: '2025-10-22' });
      expect([p.plan.diffs, p.plan.since, p.pos, p.cash]).toEqual([[], '', { GGG: [2, 105, 'USD'] }, { USD: 314 }]);
      expect(positionMismatches(p.plan.transactions, p.plan.holdings)).toEqual([]);
      expect(computeRealizedTrades(p.plan.transactions, { USD: 1 }).map(t => +t.plNative.toFixed(6))).toEqual([24]);      // koszt nowej pozycji jak w XTB
      expect(detectSplits(p.plan.holdings, p.plan.transactions, { GGG: [{ date: '2025-11-17', numerator: 10, denominator: 1, ratio: '10:1' }] })).toEqual([]);
      const again = combineSheets(p.read.map(s => s.transactions ?? []), p.read.flatMap(s => s.lots ?? []));
      expect(dedupeAgainstExisting(again, p.plan.transactions)).toEqual([]);
      expect(dedupeAgainstExisting(again.filter(t => t.type === 'SPLIT'), [{ type: 'SPLIT', symbol: 'GGG', ratio: 10, date: '2025-11-17' }])).toEqual([]);
    });

    it('historia wczytana starszą wersją: ten sam plik ją poprawia', () => {
      const sources = src([...out, moved(closed('GGG.US', 4, 100, '2025-11-16', 112, '2025-11-18', 48, 711), 'Corr split GGG.US')], [['Stocks/ETF sale', 'GGG.US', '2025-11-18 10:00:00', 448, 'CLOSE BUY GGG.US 4 @ 112.00', 711], ...buys, ['Stock purchase', 'GGG.US', '2025-12-14 10:00:00', -240, 'OPEN BUY GGG.US 4 @ 60.00', 720]], [lot(720, 'GGG.US', 4, 60, '2025-12-14')]);
      const lots = sources.flatMap(s => s.lots ?? []), lists = sources.map(s => s.transactions ?? []);
      const before = planImport({}, { incoming: combineSheets(lists.map(l => l.map(({ transferOut: _t, ...t }) => t)), lots), lots, importId: 'i1' });
      expect(positionMismatches(before.transactions, before.holdings)).toMatchObject([{ symbol: 'GGG', portfolio: 4 }]);
      const incoming = dedupeAgainstExisting(combineSheets(lists, lots), before.transactions);
      expect(incoming.map(t => t.type)).toEqual(['SPLIT']);
      for (const rewrite of [false, true]) {
        const after = planImport(before, { incoming: rewrite ? combineSheets(lists, lots) : incoming, lots, importId: 'i2', rewrite });
        expect(after.holdings).toMatchObject([{ symbol: 'GGG', qty: 4, avgPrice: 60 }]);
        expect(positionMismatches(after.transactions, after.holdings)).toEqual([]);
        expect(after.cash.USD).toBeCloseTo(298, 6);
        expect(computeRealizedTrades(after.transactions, { USD: 1 }).map(t => +t.plNative.toFixed(6))).toEqual([48]);
      }
    });

    it('akcje naprawdę przeniesione gdzie indziej: bez podziału', () => {
      const p = portfolio(src(out, buys, [lot(799, 'HHH.US', 1, 10, '2025-12-01')]));
      expect(p.plan.transactions.filter(t => t.type === 'SPLIT')).toEqual([]);
    });
  });

  it('zakup sprzed okresu jest już w nowych jednostkach: bez propozycji splitu', () => {
    const p = portfolio(file([], [['Deposit', '', '2026-01-02 10:00:00', 500, 'x']], [lot(301, 'CCC.US', 10, 12, '2025-03-01')]));
    expect(p.pos).toEqual({ CCC: [10, 12, 'USD'] });
    expect(detectSplits(p.plan.holdings, p.plan.transactions, { CCC: [{ date: '2025-11-17', numerator: 10, denominator: 1, ratio: '10:1' }] })).toEqual([]);
    const later = `${new Date().getFullYear() + 1}-06-01`;
    expect(detectSplits(p.plan.holdings, p.plan.transactions, { CCC: [{ date: later, numerator: 2, denominator: 1, ratio: '2:1' }] })).toHaveLength(1);
  });

  it('cofnięta dywidenda znika razem z podatkiem, poprawna zostaje; częściowa korekta idzie w opłaty', () => {
    const p = portfolio(file([], [
      ['Dividend', 'DDD.US', '2026-04-14 11:00:02', -0.05, 'corr DDD.US USD 9/ SHR from 2026-04-01'],
      ['Withholding tax', 'DDD.US', '2026-04-14 11:00:01', 2.7, 'corr DDD.US USD WHT 27% from 2026-04-08'], ['Dividend', 'DDD.US', '2026-04-14 11:00:00', -10, 'corr DDD.US USD 1.2/ SHR from 2026-04-08'],
      ['Withholding tax', 'DDD.US', '2026-04-13 11:00:01', -2.43, 'DDD.US USD WHT 27%'], ['Dividend', 'DDD.US', '2026-04-13 11:00:01', 9, 'DDD.US USD 1.1/ SHR'],
      ['Withholding tax', 'DDD.US', '2026-04-08 11:00:01', -2.7, 'DDD.US USD WHT 27%'], ['Dividend', 'DDD.US', '2026-04-08 11:00:01', 10, 'DDD.US USD 1.2/ SHR']], []));
    expect(p.plan.transactions.map(t => [t.type, t.kind, t.price, t.tax]).sort()).toEqual([['CASH', 'fee', -0.05, undefined], ['DIV', undefined, 9, 2.43]].sort());
    expect(p.cash).toEqual({ USD: 6.52 });
  });

  it('CFD: wynik z XTB, bez akcji w portfelu i bez zmyślonej wartości na wykresie', () => {
    const p = portfolio(file([closed('US100', 0.02, 30000, '2026-05-01', 30100, '2026-05-02', 36.5, 401, 'CFD')],
      [['Close trade', '', '2026-05-02 10:00:00', 38, 'Profit of position #401'], ['Swap', '', '2026-05-02 10:00:00', -1.5, 'Swap of position #401'], ['Deposit', '', '2026-01-02 10:00:00', 100, 'x']], []));
    expect([p.pos, p.cash, p.plan.short]).toEqual([{}, { USD: 136.5 }, []]);
    expect(computeRealizedTrades(p.plan.transactions, { USD: 1 }).map(t => +t.plNative.toFixed(6))).toEqual([36.5]);
    const sim = simulate(p.plan.transactions, ['2026-05-01', '2026-05-02'], { price: () => 30000, rate: () => 1 });
    expect([sim['2026-05-01'].total, sim['2026-05-02'].total, +sim['2026-05-02'].capital.toFixed(6)]).toEqual([100, 136.5, 100]);
  });
});

describe('własne tabele', () => {
  it('ticker z GPW bez „.WA” i zapis XTB; handel w dolarach bez zmian', () => {
    const p = portfolio(text('Data;Typ;Symbol;Ilość;Cena;Waluta', '2026-01-05;Kupno;PKO;10;50;PLN', '2026-01-06;Kupno;CDR.PL;1;200;PLN', '2026-01-06;Kupno;AAPL;1;200;USD', '2026-02-06;Dywidenda;AAPL;;5;PLN'));
    expect(Object.keys(p.pos)).toEqual(['PKO.WA', 'CDR.WA', 'AAPL']);
    expect(p.plan.transactions.at(-1).symbol).toBe('AAPL');       // dywidenda w złotych od spółki z USA
  });

  it('bez nagłówka: symbol, ilość, cena, waluta, data (wklejone z arkusza tabulatorem albo ze średnikiem)', () => {
    for (const sep of ['\t', ';']) {
      const p = portfolio(text(['PKO.WA', '100', '31,20', 'PLN', '01.03.2024'].join(sep), ['AAPL', '10', '185,50', 'USD', '2024-05-20'].join(sep)));
      expect(p.pos).toEqual({ 'PKO.WA': [100, 31.2, 'PLN'], AAPL: [10, 185.5, 'USD'] });
      expect(p.plan.transactions.map(t => t.date)).toEqual(['2024-03-01', '2024-05-20']);
    }
  });

  it('lista pozycji: średnia cena zakupu, a nie bieżący kurs; dzisiejsza data', () => {
    const p = portfolio(text('Symbol;Ilość;Śr. zakup;Waluta;Cena;Wartość PLN', 'PKO.WA;10;50,5;PLN;62;620', 'AAPL;2;150;USD;200;1600'));
    expect(p.pos).toEqual({ 'PKO.WA': [10, 50.5, 'PLN'], AAPL: [2, 150, 'USD'] });
    expect(p.plan.transactions[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('wiersz podsumowania i bez daty pominięty, reszta wchodzi', () => {
    const [s] = text('Data;Typ;Symbol;Ilość;Cena', '2026-01-05;Kupno;PKO.WA;10;50', 'Razem;;;10;500', ';Kupno;PZU.WA;1;50');
    const r = readTableSource(s, {});
    expect([r.transactions.map(t => t.symbol), r.skippedCount]).toEqual([['PKO.WA'], 2]);
  });

  it('Excel: daty jako liczby dni, tabela w drugim arkuszu', () => {
    const p = portfolio(readSheetSources('moje.xlsx', [{ name: 'Opis', rows: [['Mój portfel'], ['od 2024']] }, { name: 'Transakcje', rows: [['Data', 'Typ', 'Symbol', 'Ilość', 'Cena', 'Waluta'], [45352, 'Kupno', 'PKO.WA', 10, 50.5, 'PLN'], ['2024-03-05', 'Kupno', 'PZU.WA', 5, 48, 'PLN']] }], 'PLN'));
    expect(p.plan.transactions.map(t => [t.date, t.symbol, t.qty])).toEqual([['2024-03-01', 'PKO.WA', 10], ['2024-03-05', 'PZU.WA', 5]]);
  });

  for (const [lang, dict] of [['pl', pl], ['en', en]]) {
    it(`eksport z tej aplikacji wraca jako ten sam portfel (${lang})`, () => {
      const txs = [
        { id: '1', type: 'CASH', symbol: '', qty: null, price: 9000, currency: 'PLN', date: '2024-01-02', note: '' }, { id: '2', type: 'BUY', symbol: 'AAPL', qty: 1.5, price: 180.25, currency: 'USD', date: '2024-01-03', note: 'a, "b"', fee: 1 },
        { id: '3', type: 'BUY', symbol: 'BTC-USD', qty: 0.01, price: 60000, currency: 'USD', date: '2024-02-03', note: '' }, { id: '4', type: 'SELL', symbol: 'AAPL', qty: 0.5, price: 200, currency: 'USD', date: '2024-03-03', note: '' },
        { id: '5', type: 'DIV', symbol: 'AAPL', qty: null, price: 12, currency: 'PLN', date: '2024-04-03', note: '', tax: 1.8 },
      ];
      const p = portfolio(readTextSources('t.csv', '\uFEFF' + toCsv(transactionHeaders(k => dict[k]), transactionRows(txs)), 'PLN'));
      const direct = planImport({}, { incoming: txs, rate: c => rates[c] ?? 1 });
      expect(p.plan.holdings.map(h => [h.symbol, h.qty, h.avgPrice])).toEqual(direct.holdings.map(h => [h.symbol, h.qty, h.avgPrice]));
      expect(p.plan.cash).toEqual(direct.cash);
    });
  }

  it('dwa pliki z zachodzącymi okresami: wspólne transakcje raz', () => {
    const h = 'Data;Typ;Symbol;Ilość;Cena;Waluta', a = '2026-01-05;Kupno;PKO.WA;10;50;PLN', b = '2026-02-05;Kupno;PKO.WA;10;55;PLN', c = '2026-03-05;Kupno;PKO.WA;10;60;PLN';
    expect(portfolio([...text(h, a, b), ...text(h, b, c)]).pos).toEqual({ 'PKO.WA': [30, 55, 'PLN'] });
  });
});

describe('dane osobowe z pliku nie wchodzą do portfela', () => {
  // Zmyślone dane; żadna z tych wartości nie może znaleźć się w tym, co zapisujemy.
  const SECRET = ['Kowalska', 'Janina', '7654321', '12345678', '61109010140000071219812874', '6110 9010', 'janina@', 'Kwiatowa', 'GUEST'];
  const check = p => { const saved = JSON.stringify([p.plan, p.pos, p.cash]); for (const s of SECRET) expect(saved).not.toContain(s); };
  it('mBank: nagłówek z nazwiskiem, adresem i numerem rachunku', () => {
    const p = portfolio(text('mBank S.A.', '#Imię i nazwisko', 'Janina Kowalska', '#Nr rachunku', '12345678', 'ul. Kwiatowa 5', 'janina@example.com', 'Czas transakcji;Papier;Giełda;K/S;Liczba;Kurs;Waluta;Prowizja;Waluta;Wartość;Waluta',
      '05.03.2026 10:12:33;CDPROJEKT;WWA-GPW;K;5;250,40;PLN;4,88;PLN;1 252,00;PLN'));
    expect(p.pos).toHaveProperty(['CDR.WA']);
    check(p);
  });
  it('XTB: komentarze przelewów z numerami kont i nazwiskiem', () => {
    const cash = [['Name', 'Janina Kowalska'], ['Account', '7654321'], ['Type', 'Ticker', 'Time', 'Amount', 'ID', 'Comment'],
      ['Deposit', '', '2026-01-02 10:00:00', 900, 1, 'Blik(Payu) deposit, PayU provider transaction id=X1GUESTP2, Janina Kowalska'], ['Transfer', '', '2026-01-03 10:00:00', 100, 2, 'Transfer from 7654321 to 12345678'],
      ['Withdrawal', '', '2026-01-04 10:00:00', -50, 3, 'eWallet OT|BA:61109010140000071219812874|Janina Kowalska'], ['Swap', 'US100', '2026-01-05 10:00:00', -1, 4, 'Swap of position #12345678'],
      ['Stock purchase', 'PKO.PL', '2026-01-06 10:00:00', -100, 5, 'OPEN BUY 2 @ 50.00']];
    const p = portfolio(readSheetSources('PLN_7654321.xlsx', [{ name: 'CASH OPERATION HISTORY', rows: cash }], 'PLN'));
    expect(p.cash).toEqual({ PLN: 849 });
    expect(p.plan.transactions.map(t => t.note).sort()).toEqual(['Deposit', 'OPEN BUY 2 @ 50.00', 'Swap', 'Transfer', 'Withdrawal']);
    check(p);
  });
  it('inny plik: tytuł przelewu, numer konta i e-mail w uwagach', () => {
    const p = portfolio(text('Data;Typ;Symbol;Ilość;Cena;Waluta;Uwaga;Opis', '2026-01-02;Wpłata;;;1000;PLN;Przelew Janina Kowalska;Janina Kowalska',
      '2026-01-03;Kupno;PKO.WA;1;50;PLN;na emeryturę PL 6110 9010 1400 0007 1219 8128 74 janina@example.com;Janina Kowalska'));
    expect(p.plan.transactions.map(t => t.note)).toEqual(['', 'na emeryturę PL']);
    check(p);
  });
  it('nazwa pliku na ekranie bez numeru rachunku', () => {
    expect(maskFileName('PLN_7654321_2006-01-01_2026-12-28.xlsx')).toBe('PLN_•••_2006-01-01_2026-12-28.xlsx');
  });
});
