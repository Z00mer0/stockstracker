import { describe, it, expect } from 'vitest';
import { brokerCurrency, normalizeSymbol, suggestYahooSymbol, parseBrokerRows, brokerCsvRows, cashKind } from './brokerImport.js';
import { applyImport } from './importApply.js';
import { dedupeAgainstExisting } from './brokerDedupe.js';

const parseBrokerCsv = (text, currency) => parseBrokerRows(brokerCsvRows(text), currency);
const strip = txs => txs.map(({ id: _id, ...rest }) => rest);

describe('brokerCurrency', () => {
  it('waluta po sufiksie XTB', () => {
    expect(brokerCurrency('PKN.PL')).toBe('PLN');
    expect(brokerCurrency('CDR.WA')).toBe('PLN');
    expect(brokerCurrency('AAPL.US')).toBe('USD');
    expect(brokerCurrency('VOW3.DE')).toBe('EUR');
    expect(brokerCurrency('BP.UK')).toBe('GBP');
  });
});

describe('normalizeSymbol — sufiksy XTB → Yahoo', () => {
  it('kody krajów XTB na sufiksy giełd Yahoo', () => {
    expect(['CSPX.UK', 'MC.FR', 'ASML.NL', 'SAN.ES', 'ENI.IT', 'NOVOB.DK', 'NESN.CH', 'TXT.PL', 'AAPL.US', 'SPYL.DE', 'PKO.WA', 'CSPX.L'].map(normalizeSymbol))
      .toEqual(['CSPX.L', 'MC.PA', 'ASML.AS', 'SAN.MC', 'ENI.MI', 'NOVOB.CO', 'NESN.SW', 'TXT.WA', 'AAPL', 'SPYL.DE', 'PKO.WA', 'CSPX.L']);
  });

  it('CCC na GPW to od 2026 Modivo; amerykańskie CCC zostaje', () => {
    expect(['CCC.PL', 'CCC.WA', 'CCC.US'].map(normalizeSymbol)).toEqual(['MDV.WA', 'MDV.WA', 'CCC']);
    expect(suggestYahooSymbol('CCC.WA')).toBe('MDV.WA');
    expect(['SPL.PL', 'SPL.WA'].map(normalizeSymbol)).toEqual(['EBP.WA', 'EBP.WA']);
  });

  it('Samsung (GDR, Londyn IOB): SMSN.UK i SMSN.L → SMSN.IL w USD', () => {
    expect(normalizeSymbol('SMSN.UK')).toBe('SMSN.IL');
    expect(normalizeSymbol('SMSN.L')).toBe('SMSN.IL');
    expect(brokerCurrency('SMSN.UK')).toBe('USD');
  });

  it('podpowiedź tickera dla pozycji bez notowań', () => {
    expect(suggestYahooSymbol('CSPX.UK')).toBe('CSPX.L');
    expect(suggestYahooSymbol('SMSN.L')).toBe('SMSN.IL');
    expect(suggestYahooSymbol('LKOD.L')).toBe('LKOD.IL');
    expect(suggestYahooSymbol('AAPL')).toBe('AAPL');
  });

  it('waluty giełd spoza strefy euro (wcześniej DKK/SEK/NOK jako EUR)', () => {
    expect(['NOVOB.DK', 'VOLV-B.SE', 'EQNR.NO', 'NESN.CH', 'CEZ.CZ', 'MC.FR'].map(brokerCurrency))
      .toEqual(['DKK', 'SEK', 'NOK', 'CHF', 'CZK', 'EUR']);
  });

  it('ponowny import po zmianie: CSPX.UK z poprzedniego importu = CSPX.L (bez duplikatu)', () => {
    const old = [{ type: 'BUY', symbol: 'CSPX.UK', qty: 1, price: 550.3, date: '2024-05-14' }];
    const fresh = [{ type: 'BUY', symbol: 'CSPX.L', qty: 1, price: 550.3, date: '2024-05-14' }];
    expect(dedupeAgainstExisting(fresh, old)).toEqual([]);
  });
});

describe('Cash Operations — XLSX z xStation (ticker w komentarzu, „Stock sell”)', () => {
  const rows = [
    ['Account number', 1234567], ['Cash Operations'], ['Date from (UTC)', '2025-12-31 23:00:00'], ['Date to (UTC)', '2026-11-02 21:49:42'],
    ['Type', 'Instrument', 'Ticker', 'Category', 'Time', 'Amount', 'ID', 'Comment', 'Product', 'Position ID'],
    ['Stock purchase', 'CoreWeave', 'CRWV.US', 'STOCK', '2026-11-02 20:55:31', -24.91, 1503246111, 'OPEN BUY CRWV.US 0.5 @ 49.82', 'My Trades', 2911231541],
    ['Stock sell', 'Power Solutions International', 'PSIX.US', 'STOCK', '2026-11-02 20:54:44', 46.36, 1503245819, 'CLOSE BUY PSIX.US 1 @ 46.36', 'My Trades', 2578973370],
    ['Stock sell', 'Spotify', 'SPOT.US', 'STOCK', '2026-11-02 20:46:17', 59.19, 1503242942, 'CLOSE BUY SPOT.US 0.1/0.4788 @ 591.94', 'My Trades', 2852795068],
    ['SEC fee', 'Grab', 'GRAB.US', 'STOCK', '2026-11-02 14:13:16', -0.01, 1502247974, 'Sec Fee adj GRAB.US 20261030', 'My Trades', 2616576938],
  ];
  const r = parseBrokerRows(rows, 'USD');

  it('ilość i cena z komentarza z tickerem (wcześniej ilość = kwota, pozycje-śmieci)', () => {
    expect(r.type).toBe('cash_operations');
    expect(r.transactions.filter(t => t.type !== 'CASH').map(t => [t.type, t.symbol, t.qty, t.price, t.cashAmount, t.skipCashAdjust]))
      .toEqual([
        ['SELL', 'SPOT', 0.1, 591.94, 59.19, undefined],
        ['SELL', 'PSIX', 1, 46.36, 46.36, undefined],
        ['BUY', 'CRWV', 0.5, 49.82, -24.91, undefined],
      ]);
  });

  it('SEC fee jako opłata, ID operacji jako identyfikator', () => {
    expect(r.transactions.find(t => t.type === 'CASH')).toMatchObject({ kind: 'fee', price: -0.01, currency: 'USD' });
    expect(r.transactions.find(t => t.symbol === 'CRWV').brokerPositionId).toBe('1503246111');
  });

  it('arkusz Open Positions rozpoznany i pominięty (stan, nie historia)', () => {
    const op = parseBrokerRows([['Account number', 1], ['Open Positions'], ['Data as of report generated'], ['Product', 'Metric', 'Amount', 'Currency'], [],
      ['Product', 'Instrument/Position', 'Ticker', 'Category', 'Type', 'Volume', 'Value', 'Current price', 'Open price'],
      ['My Trades', '1', 'ORCL.US', '', 'BUY', 1, 119.3, 119.3, 118.99]]);
    expect(op).toMatchObject({ type: 'open_positions', transactions: [] });
  });
});

describe('Closed Positions — eksport xStation (bez Position ID, nagłówek w 5. wierszu)', () => {
  const rows = [
    ['Account number', 1234567], ['Closed Positions'], ['Date from (UTC)', '2025-12-31 23:00:00'], ['Date to (UTC)', '2026-11-02 21:49:42'],
    ['Instrument', 'Ticker', 'Category', 'Type', 'Volume', 'Open Price', 'Open Time (UTC)', 'Close Price', 'Close Time (UTC)', 'Product', 'Profit/Loss', 'Gross Profit', 'Purchase Value', 'Sale Value'],
    ['Spotify', 'SPOT.US', 'STOCK', 'BUY', 0.1, 473.52, '2026-10-02 16:30:28', 591.94, '2026-11-02 20:46:17', 'My Trades', 11.84, 11.84, 47.35, 59.19],
    ['Grab', 'GRAB.US', 'STOCK', 'BUY', 10, 3.4, '2026-06-05 13:54:03', 2.7, '2026-10-30 14:51:38', 'My Trades', -7, -7, 34, 27],
  ];
  const r = parseBrokerRows(rows, 'USD');

  it('rozpoznaje arkusz i transakcje', () => {
    expect(r.type).toBe('closed_positions');
    expect(r.transactions.map(t => [t.type, t.symbol, t.qty, t.price, t.date]))
      .toEqual([['BUY', 'SPOT', 0.1, 473.52, '2026-10-02'], ['SELL', 'SPOT', 0.1, 591.94, '2026-11-02'],
        ['BUY', 'GRAB', 10, 3.4, '2026-06-05'], ['SELL', 'GRAB', 10, 2.7, '2026-10-30']]);
  });

  it('bez numeru pozycji — bez wspólnego identyfikatora „_close” (inaczej kolejne importy znikały jako duplikaty)', () => {
    expect(r.transactions.every(t => t.brokerPositionId === undefined)).toBe(true);
    const later = parseBrokerRows([...rows.slice(0, 5), ['Grab', 'GRAB.US', 'STOCK', 'BUY', 5, 3, '2026-11-01 10:00:00', 3.5, '2026-11-02 10:00:00', 'My Trades', 2.5]], 'USD');
    expect(dedupeAgainstExisting(later.transactions, r.transactions)).toHaveLength(2);
  });
});

describe('Closed Positions', () => {
  const rows = [
    ['XTB'], ['Closed positions'], [], [],
    ['Position ID', 'Ticker', 'Type', 'Volume', 'Open time (UTC)', 'Open price', 'Close time (UTC)', 'Close price', 'Profit/Loss'],
    ['11', 'AAPL.US', 'BUY', '2', '15/01/2024 10:00', '180', '20/06/2024 15:00', '210', '60'],
    ['12', 'VOW3.DE', 'BUY', '3', '2024-02-01 09:00', '100', '', '', '0'],
    ['13', '', 'BUY', '1', '', '', '', '', ''],
  ];
  const r = parseBrokerRows(rows);

  it('zamknięta pozycja = BUY po cenie otwarcia + SELL po cenie zamknięcia', () => {
    expect(r.type).toBe('closed_positions');
    expect(strip(r.transactions.slice(0, 2))).toEqual([
      { type: 'BUY', symbol: 'AAPL', qty: 2, price: 180, currency: 'USD', date: '2024-01-15', note: 'Import brokera', brokerPositionId: '11', position: '11', unitsDate: '2024-06-20', fromClosedPosition: true },
      { type: 'SELL', symbol: 'AAPL', qty: 2, price: 210, currency: 'USD', date: '2024-06-20', note: 'Import brokera | P&L: +60.00 USD', brokerPositionId: '11_close', position: '11', fromClosedPosition: true },
    ]);
  });

  it('spółka z Niemiec w EUR (wcześniej USD), bez zamknięcia — tylko BUY', () => {
    expect(strip(r.transactions.slice(2))).toEqual([
      { type: 'BUY', symbol: 'VOW3.DE', qty: 3, price: 100, currency: 'EUR', date: '2024-02-01', note: 'Import brokera', brokerPositionId: '12', position: '12', fromClosedPosition: true },
    ]);
  });

  it('wiersz bez danych trafia do błędów z numerem wiersza', () => {
    expect(r.errors).toEqual([8]);
  });
});

describe('Cash Operations (CSV)', () => {
  const csv = [
    'XTB', 'Cash operations', '', '',
    'ID;Type;Time;Comment;Symbol;Amount',
    '1;Deposit;01.03.2024 10:00;Wpłata;;"5000"',
    '2;Stock purchase;05.03.2024 10:00;OPEN BUY 3 @ 102.20;;-306.6',
    '3;Stock sale;06.03.2024 10:00;CLOSE BUY 2/3 @ 110.00;;220',
    '4;Dividend;07.03.2024 10:00;PKN.PL USD 1.20/ SHR;;4.5',
  ].join('\n');
  const r = parseBrokerCsv(csv);

  it('rozpoznaje typy, ilość i cenę z komentarza', () => {
    expect(r.type).toBe('cash_operations');
    expect(r.transactions.map(t => [t.type, t.qty, t.price])).toEqual([
      ['CASH', null, 5000],
      ['BUY', 3, 102.2],
      ['SELL', 2, 110],
      ['DIV', null, 4.5],
    ]);
  });

  it('data DD.MM.YYYY → ISO', () => {
    expect(r.transactions.map(t => t.date)).toEqual(['2024-03-01', '2024-03-05', '2024-03-06', '2024-03-07']);
  });

  it('wpłata w walucie rachunku (wcześniej zawsze USD)', () => {
    const pln = parseBrokerCsv(csv, 'PLN');
    expect(pln.transactions[0]).toMatchObject({ type: 'CASH', price: 5000, currency: 'PLN' });
    // zakup i dywidenda dalej po sufiksie symbolu
    expect(pln.transactions[3].currency).toBe('PLN');
  });

  it('kolumna „Symbol" i komentarz bez symbolu', () => {
    const r2 = parseBrokerCsv([
      'XTB', 'Cash operations', '', '',
      'ID;Type;Time;Comment;Symbol;Amount',
      '2;Stock purchase;05.03.2024 10:00;OPEN BUY 3 @ 102.20;NVDA.US;-306.6',
      '3;Stock purchase;05.03.2024 10:00;OPEN BUY 1 @ 50;;-50',
    ].join('\n'));
    // wcześniej: symbol „OPEN" zgadnięty z komentarza
    expect(r2.transactions.map(t => t.symbol)).toEqual(['NVDA', 'UNKNOWN']);
  });

  it('dywidenda: symbol z komentarza, waluta z sufiksu', () => {
    const div = r.transactions[3];
    expect(div.symbol).toBe('PKN.WA');
    expect(div.currency).toBe('PLN');
  });
});

// Wiersze w formacie eksportu xStation (CSV z „CASH OPERATION HISTORY",
// nagłówek w pierwszym wierszu) — rachunek w EUR.
describe('Cash Operations — eksport xStation', () => {
  const csv = [
    'ID;Type;Time;Symbol;Comment;Amount',
    '530692719;Stocks/ETF purchase;12.04.2024 13:01:45;SPYL.DE;OPEN BUY 34/42.5658 @ 11.7480;-399.43',
    '530691593;Deposit;12.04.2024 13:00:22;;JP_MORGAN deposit, JP_MORGAN provider transaction id=TXN-1, id=11083197;500',
    '419846716;Stocks/ETF purchase;25.07.2023 20:56:07;GOOGL.US;OPEN BUY 1 @ 122.34;-111.25',
    '524303821;Stocks/ETF sale;02.04.2024 11:42:37;ZAL.DE;CLOSE BUY 1 @ 26.280;26.28',
    '524222272;Stocks/ETF purchase;02.04.2024 10:21:47;ZAL.DE;OPEN BUY 1 @ 26.400;-26.4',
    '579262975;Dividend;12.07.2024 13:01:17;XRAY.US;XRAY.US USD 0.1600/ SHR;12.8',
    '579262976;Withholding tax;12.07.2024 13:01:17;XRAY.US;XRAY.US USD WHT 30%;-3.84',
    '579262886;Dividend;12.07.2024 13:01:17;XRAY.US;XRAY.US USD 0.1600/ SHR;4.8',
    '579262887;Withholding tax;12.07.2024 13:01:17;XRAY.US;XRAY.US USD WHT 30%;-1.44',
    '543857396;Free funds interests tax;07.05.2024 09:36:50;;Free-funds Interest Tax 2024-04;-2',
    '543604525;Free funds interests;07.05.2024 03:16:39;;Free-funds Interest 2024-04;15.17',
    '210658050;SEC fee;11.01.2024 16:16:01;AAPL.US;SEC fee;-0.01',
    '547615089;Stocks/ETF purchase;14.05.2024 17:21:10;FLOA.UK;OPEN BUY 16/16.7399 @ 5.9140;-94.62',
    '547615089;Stocks/ETF purchase;14.05.2024 17:21:10;FLOA.UK;OPEN BUY 16/16.7399 @ 5.9140;-94.62',
    '419846717;Ações/ETF compra;25.07.2023 20:56:07;GOOGL.US;OPEN BUY 1 @ 122.34;-111.25',
  ].join('\n');
  const r = parseBrokerCsv(csv, 'EUR');
  const byNote = n => r.transactions.filter(t => t.note.startsWith(n));

  it('nagłówek w pierwszym wierszu — arkusz rozpoznany (wcześniej „za mało wierszy")', () => {
    expect(r.type).toBe('cash_operations');
  });

  it('„Stocks/ETF purchase/sale" to kupno i sprzedaż (wcześniej pomijane)', () => {
    expect(r.transactions.filter(t => t.type === 'BUY').map(t => [t.symbol, t.qty, t.price, t.currency]))
      .toEqual([['GOOGL', 1, 122.34, 'USD'], ['ZAL.DE', 1, 26.4, 'EUR'], ['SPYL.DE', 34, 11.748, 'EUR'], ['FLOA.L', 16, 5.914, 'GBP']]);
    expect(r.transactions.filter(t => t.type === 'SELL').map(t => [t.symbol, t.qty, t.price])).toEqual([['ZAL.DE', 1, 26.28]]);
  });

  it('gotówka z kolumny Amount w walucie rachunku, cena w walucie instrumentu', () => {
    const googl = r.transactions.find(t => t.symbol === 'GOOGL');
    expect(googl).toMatchObject({ price: 122.34, currency: 'USD', cashAmount: -111.25, cashCurrency: 'EUR' });
  });

  it('podatek u źródła dopięty do swojej dywidendy, dywidenda w walucie rachunku', () => {
    expect(r.transactions.filter(t => t.type === 'DIV').map(t => [t.symbol, t.price, t.tax, t.currency]))
      .toEqual([['XRAY', 12.8, 3.84, 'EUR'], ['XRAY', 4.8, 1.44, 'EUR']]);
  });

  it('odsetki, podatek od odsetek i opłaty — gotówka z rodzajem, nie wpłata', () => {
    expect(byNote('Free-funds Interest 2024').map(t => [t.type, t.kind, t.price])).toEqual([['CASH', 'interest', 15.17]]);
    expect(byNote('Free-funds Interest Tax').map(t => [t.kind, t.price])).toEqual([['tax', -2]]);
    expect(byNote('SEC fee').map(t => [t.kind, t.price])).toEqual([['fee', -0.01]]);
    expect(byNote('Deposit').map(t => [t.type, t.kind, t.price, t.currency])).toEqual([['CASH', undefined, 500, 'EUR']]);
  });

  it('powtórzony wiersz (to samo ID) liczony raz, nieznany typ zgłoszony', () => {
    expect(r.transactions.filter(t => t.symbol === 'FLOA.L')).toHaveLength(1);
    expect(r.skipped).toEqual([{ type: 'ações/etf compra', n: 1 }]);
  });

  it('pełna sprzedaż w ułamkach (0.1 + 0.2 − 0.3) nie zostawia pozycji „0.0000”', () => {
    const p = applyImport({}, [
      { type: 'BUY', symbol: 'CRWD', qty: 0.1, price: 300, currency: 'USD', date: '2026-01-01' },
      { type: 'BUY', symbol: 'CRWD', qty: 0.2, price: 300, currency: 'USD', date: '2026-01-02' },
      { type: 'SELL', symbol: 'CRWD', qty: 0.3, price: 350, currency: 'USD', date: '2026-01-03' },
    ]);
    expect(p.holdings).toEqual([]);
  });

  it('chronologicznie z godziną: kupno i sprzedaż z jednego dnia nie zostawiają pozycji', () => {
    expect(applyImport({}, r.transactions).holdings.map(x => x.symbol)).not.toContain('ZAL.DE');
  });

  it('zakup zdejmuje euro (Amount), dywidenda wpływa po podatku', () => {
    const p = applyImport({ cash: { EUR: 1000 } }, r.transactions);
    // −399.43 + 500 − 111.25 + 26.28 − 26.4 + (12.8 − 3.84) + (4.8 − 1.44) − 2 + 15.17 − 0.01 − 94.62
    expect(p.cash).toEqual({ EUR: expect.closeTo(1000 - 399.43 + 500 - 111.25 + 26.28 - 26.4 + 8.96 + 3.36 - 2 + 15.17 - 0.01 - 94.62, 6) });
  });
});

describe('CSV zapisany w polskim Excelu (przecinek dziesiętny)', () => {
  it('Cash Operations: kwoty, ilość i cena w całości', () => {
    const r = parseBrokerCsv(['ID;Type;Time;Comment;Symbol;Amount', '1;Deposit;01.03.2026 10:00;Wpłata;;1 234,56', '2;Stock purchase;05.03.2026 10:00;OPEN BUY 2,5/10 @ 61,24;PKO.PL;-153,10', '3;DIVIDENT;07.03.2026 10:00;x;PKO.PL;1,50'].join('\n'), 'PLN');
    expect(r.transactions.map(t => [t.type, t.qty, t.price, t.cashAmount])).toEqual([['CASH', null, 1234.56, undefined], ['BUY', 2.5, 61.24, -153.1], ['DIV', null, 1.5, undefined]]);
  });
  it('Closed Positions', () => {
    const r = parseBrokerCsv('Position;Symbol;Type;Volume;Open time;Open price;Close time;Close price;Gross P/L\n1;PKO.PL;BUY;2,5;05.01.2026 10:00;61,24;01.06.2026 11:00;70,10;22,15', 'PLN');
    expect(r.transactions.map(t => [t.type, t.qty, t.price])).toEqual([['BUY', 2.5, 61.24], ['SELL', 2.5, 70.1]]);
  });
});

describe('cashKind', () => {
  it('nazwy po polsku', () => {
    expect(['Zakup akcji/ETF', 'Sprzedaż akcji/ETF', 'Dywidenda', 'Podatek u źródła', 'Odsetki od wolnych środków', 'Podatek od odsetek', 'Wpłata', 'Wypłata', 'Prowizja'].map(x => cashKind(x, 1)))
      .toEqual(['BUY', 'SELL', 'DIV', 'wht', 'interest', 'tax', 'deposit', 'deposit', 'fee']);
  });
  it('starsze i nowsze nazwy typów', () => {
    expect(cashKind('Stock purchase')).toBe('BUY');
    expect(cashKind('DIVIDENT')).toBe('DIV');
    expect(cashKind('Dividend', -0.05)).toBe('fee');
    expect(cashKind('Withholding tax')).toBe('wht');
    expect(cashKind('Transfer')).toBe('deposit');
    expect(cashKind('Profit/Loss (FX/CFD)')).toBe('cfd');
    expect(cashKind('Close trade')).toBe('cfd');
    expect(['Option bto raw premium', 'Option stc raw premium', 'Rollover'].map(x => cashKind(x, -1))).toEqual(['cfd', 'cfd', 'cfd']);
    expect(cashKind('Correction')).toBe('correction');
    expect(cashKind('Coś nowego')).toBeNull();
  });
});

describe('opcje i rolowanie z XTB', () => {
  const cash = [
    ['Type', 'Instrument', 'Ticker', 'Time', 'Amount', 'ID', 'Comment'],
    ['Deposit', '', '', '2026-01-02 10:00:00', 1000, 1, 'x'],
    ['Option bto raw premium', '', '', '2026-01-05 10:00:00', -120, 2, 'x'],
    ['Option stc raw premium', '', '', '2026-01-08 10:00:00', 90, 3, 'x'],
    ['Rollover', '', '', '2026-01-09 10:00:00', -5, 4, 'x'],
  ];
  it('zmieniają gotówkę, bez pozycji; opcja z zamkniętych niesie sam wynik', () => {
    const r = parseBrokerRows(cash, 'PLN');
    expect(r.skipped ?? []).toEqual([]);
    expect(applyImport({}, r.transactions)).toMatchObject({ holdings: [], cash: { PLN: 965 } });
    const closed = parseBrokerRows([
      ['Instrument', 'Category', 'Ticker', 'Type', 'Volume', 'Open Price', 'Open Time (UTC)', 'Close Price', 'Close Time (UTC)', 'Profit/Loss', 'Position ID'],
      ['Opcja', 'OPTION', 'AAA.US', 'BUY', 1, 1.2, '2026-01-05 10:00:00', 0.9, '2026-01-08 10:00:00', -30, 7],
    ], 'PLN');
    expect(closed.transactions.map(t => t.kind)).toEqual(['cfd', 'cfd']);
    expect(closed.transactions[1].overridePL).toBe(-30);
  });
  it('ponowny import po starszej wersji dokłada same brakujące operacje', () => {
    const all = parseBrokerRows(cash, 'PLN').transactions, old = all.filter(t => t.kind !== 'cfd');
    const before = applyImport({}, old), fresh = dedupeAgainstExisting(parseBrokerRows(cash, 'PLN').transactions, old);
    expect(fresh.map(t => t.price)).toEqual([-120, 90, -5]);
    expect(applyImport({ holdings: before.holdings, cash: before.cash, transactions: old }, fresh).cash).toEqual({ PLN: 965 });
  });
});
