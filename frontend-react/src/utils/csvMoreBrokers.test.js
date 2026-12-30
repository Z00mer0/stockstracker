import { describe, expect, it } from 'vitest';
import { decodeCsv } from './csvBrokers.js';
import { combineSheets, planImport } from './importApply.js';
import { readSheetSources, readTableSource, readTextSources } from './importFile.js';

// Układy kolumn jak w plikach biur; kwoty, numery i daty są zmyślone.
const rates = { USD: 4, EUR: 4.5, GBP: 5 };
function read(sources, symbols = {}) {
  const read = sources.map(s => ({ ...s, ...readTableSource(s, symbols) })), incoming = combineSheets(read.map(s => s.transactions));
  const plan = planImport({}, { incoming, lots: [], rate: c => rates[c] ?? 1 });
  return {
    read, tx: incoming.map(t => [t.date, t.type, t.symbol, t.qty, +t.price.toFixed(4), t.currency, t.fee ?? t.tax]), skipped: read.flatMap(s => s.skippedTypes.map(x => x.type)),
    pos: Object.fromEntries(plan.holdings.map(h => [h.symbol, h.qty])), cash: Object.fromEntries(Object.entries(plan.cash).map(([c, v]) => [c, +v.toFixed(2)])),
  };
}
const csv = (...lines) => readTextSources('plik.csv', lines.join('\n'), 'PLN');

describe('PKO BP', () => {
  const HEADER = 'Czas zawarcia;Walor;Giełda;Waluta notowania;Oferta;Ilość;Kurs;Waluta Kurs;Wartość;Waluta Wartość;Prowizja;Waluta Prowizja;Numer transakcji;Status zlecenia;Data rozliczenia;Id zlecenia;Kwota nieopłacona;Waluta Kwota nieopłacona;Kurs przewalutowania';
  it('historia transakcji: sprzedaż zmniejsza pozycję, unieważnione i podsumowanie odpadają', () => {
    const p = read(csv(HEADER,
      '19-05-2026 16:07:40;KGHM;WWA;PLN;Sprzedaż;40;160,50;PLN;6420,00;PLN;12,20;PLN;Z2;Zrealizowane;21-05-2026;2;;PLN;',
      '14-01-2026 16:23:06;KGHM;WWA;PLN;Kupno;100;150,00;PLN;15000,00;PLN;28,50;PLN;Z1;Zrealizowane;16-01-2026;1;;PLN;',
      '04-12-2025 14:07:47;PKNORLEN;WWA;PLN;Kupno;22;60,00;PLN;1320,00;PLN;2,51;PLN;Z3;Unieważnione;08-12-2025;3;;PLN;',
      ';;;;;162;123,00;;22740,00;PLN;43,21;PLN;;;;;;;'));
    expect(p.tx).toEqual([['2026-01-14', 'BUY', 'KGH.WA', 100, 150, 'PLN', 28.5], ['2026-05-19', 'SELL', 'KGH.WA', 40, 160.5, 'PLN', 12.2]]);
    expect([p.pos, p.cash]).toEqual([{ 'KGH.WA': 60 }, { PLN: 6407.8 }]);
  });
  it('starszy układ kolumn, spółka z NewConnect; akcje z USA rozliczone w złotych', () => {
    const old = read(csv('Czas zawarcia;Walor(Portfel);Oferta;Ilość;Kurs;Kurs - waluta;Wartość;Wartość - waluta;Prowizja;Prowizja - waluta;Nr.transakcji;Data rozliczenia;Kwota nieopłacona;Status zlecenia;ID zlecenia;Giełda;Kurs przewalutowania;',
      '2021-10-06 16:26:34;PRZYKLAD-NC;K;50;10,00;PLN;500,00;PLN;1,95;PLN;Z4;2021-10-08;Nie dotyczy;Wykonane;4;POL-GPW;;'), { PRZYKLAD: 'PRZ.WA' });
    expect(old.tx).toEqual([['2021-10-06', 'BUY', 'PRZ.WA', 50, 10, 'PLN', 1.95]]);
    const usa = readTableSource(csv(HEADER, '14-01-2026 16:23:06;APPLE;NASDAQ;USD;Kupno;10;200,00;USD;8000,00;PLN;40,00;PLN;Z1;Zrealizowane;16-01-2026;1;;PLN;4,00')[0], { APPLE: 'AAPL' }).transactions[0];
    expect(usa).toMatchObject({ symbol: 'AAPL', price: 200, currency: 'USD', fee: 10, cashAmount: -8040, cashCurrency: 'PLN' });
  });
});

describe('ING', () => {
  it('historia transakcji: spółka z cyfrą w nazwie w pierwszym wierszu, twarda spacja w kwocie', () => {
    expect(read(csv('10-02-2025 11:00:00;123456789;ETFSP500;Kupno;30;200,00;6\u00a0000,00;20.00;6\u00a0020,00')).tx).toEqual([['2025-02-10', 'BUY', 'ETFSP500.WA', 30, 200, 'PLN', 20]]);
  });
  it('historia finansowa: wpłaty, wypłaty, dywidenda z podatkiem, cofnięta dywidenda, blokady', () => {
    const p = read(csv('1;24-08-2026;;Saldo końcowe;;0.00;PLN',
      '2;30-07-2025;Wpłaty/wypłaty;"Blokada;PZE/1/Z 11 NA PL00";-700.00;0.00;PLN',
      '3;29-07-2025;Transakcje;Rozliczenie transakcji sprzedaży nr 1 do zlecenia 2, PLPKN0000018, 10 x 80,00;800.00;800.00;PLN',
      '4;28-05-2025;Dywidendy;Anulata: DVCA Dywidenda pieniężna GB00B1YKG049: 100 x 0,08 GBP - rozliczenie;-8.00;0.00;GBP',
      '5;28-05-2025;Dywidendy;DVCA Dywidenda pieniężna GB00B1YKG049: 100 x 0,08 GBP - rozliczenie;8.00;8.00;GBP',
      '6;20-12-2024;Dywidendy;DVCA Dywidenda pieniężna PLPKN0000018: 100 x 4,00 PLN - rozliczenie;400.00;1324.00;PLN',
      '7;20-12-2024;Dywidendy;DVCA Dywidenda pieniężna PLPKN0000018: 100 x 4,00 PLN - podatek;-76.00;924.00;PLN',
      '8;27-11-2024;Blokady pod zlecenia;Blokada pod zlecenie kupna 3, PLBCT0000020, 1000 x 1.5000;-1505.00;5000.00;PLN',
      '9;27-11-2024;Wpłaty/wypłaty;WPL/1/Zasilenie rachunku;1000.00;1000.00;PLN'), { PLPKN0000018: 'PKN.WA' });
    expect(p.tx).toEqual([['2024-11-27', 'CASH', '', null, 1000, 'PLN', undefined], ['2024-12-20', 'DIV', 'PKN.WA', null, 400, 'PLN', 76], ['2025-07-30', 'CASH', '', null, -700, 'PLN', undefined]]);
    expect([p.cash, p.skipped]).toEqual([{ PLN: 624 }, []]);
  });
});

describe('mBank: operacje pieniężne', () => {
  it('eMakler: dywidenda brutto z opisu, przelewy, blokady; puste pole przed kwotą', () => {
    const p = read(csv('mBank S.A.', 'eMAKLER - Historia finansowa', '#Nr rachunku', '123', '', 'Data;Opis;Kwota',
      '16.04.2026 11:24:34;Dywidenda z 40 PW: US0378331005 DP: 2026-03-30 stawka brutto w wal.: 0.25 stawka pod.: 15% kurs przewalutowania: 4.00 |DVCA1;34,00',
      '03.03.2026 16:06:34;Blokada środków pod zlecenie kupna nr 1;-5 648',
      '02.03.2026 10:00:00;IKZE WYPEŁNIONY LIMIT;10 407,60', '01.03.2026 14:08:00;WYC.BK: 1 POZ: 2 ikze;;6 000', '19.02.2026 12:01:08;WYC: 1 NOT: 2 ZLC: 3 PW: PLKMPTR00012;88', '18.02.2026 12:00:00;Premia lojalnościowa za 2025;50,00'), { US0378331005: 'AAPL' });
    expect(p.tx).toEqual([['2026-03-01', 'CASH', '', null, 6000, 'PLN', undefined], ['2026-04-16', 'DIV', 'AAPL', null, 40, 'PLN', 6]]);
    expect([p.cash, p.skipped]).toEqual([{ PLN: 6034 }, ['? Premia lojalnościowa za 2025']]);
  });
  it('dywidenda w złotych od spółki z USA: ticker szukany na giełdzie w USA', () => {
    const [s] = csv('Data;Opis;Kwota', '16.04.2026;Dywidenda z 4 PW: US0378331005 DP: 2026-03-30 stawka brutto w wal.: 0.25 stawka pod.: 15% kurs przewalutowania: 4.00;3,40');
    expect(readTableSource(s).unresolved).toMatchObject([{ isin: 'US0378331005', currency: 'USD' }]);
  });
  it('mInwestor: kwota z salda, transakcje rozliczone w złotych', () => {
    const p = read([...csv('Data księgowania;Typ operacji;Opis;Saldo początkowe;Saldo końcowe', '01.03.2026 10:00:00;Uznania;WYC.BK: 1 POZ: 2;0,00;10 000,00', '02.03.2026 10:00:00;Obciążenia;NOT: 1 PW: US0378331005;10 000,00;5 995,00', '03.03.2026;Obciążenia;opłata za prowadzenie rachunku;5 995,00;5 990,00'),
      ...csv('Czas transakcji;Walor;Giełda;K/S;Liczba;Kurs;Waluta;Wartość;Prowizja;Waluta rozliczenia', '02.03.2026 15:31:00;APPLE;NASDAQ;K;5;200,00;USD;4 000,00;5,00;PLN')], { APPLE: 'AAPL' });
    expect([p.pos, p.cash]).toEqual([{ AAPL: 5 }, { PLN: 5990 }]);
  });
});

describe('DEGIRO: wyciąg z konta', () => {
  const HEADER = 'Data,Czas,Data,Produkt,ISIN,Opis,Kurs,Zmiana,,Saldo,,Identyfikator zlecenia';
  const LINES = ['05-03-2024,09:00,05-03-2024,APPLE INC,US0378331005,Dywidenda,,USD,"10,00",USD,"8,50",', '05-03-2024,09:00,05-03-2024,APPLE INC,US0378331005,Podatek Dywidendowy,,USD,"-1,50",USD,"-1,50",',
    '04-03-2024,15:31,04-03-2024,APPLE INC,US0378331005,FX Credit,"1,1000",USD,"400,00",USD,"0,00",a1', '04-03-2024,15:31,04-03-2024,APPLE INC,US0378331005,FX Debit,,EUR,"-363,64",EUR,"634,36",a1',
    '04-03-2024,15:31,04-03-2024,APPLE INC,US0378331005,Opłata transakcyjna DEGIRO i/lub opłata stron,,EUR,"-2,00",EUR,"998,00",a1', '04-03-2024,15:31,04-03-2024,APPLE INC,US0378331005,"Kupno 2 Apple Inc@200 USD (US0378331005)",,USD,"-400,00",USD,"-400,00",a1',
    '02-03-2024,10:00,02-03-2024,FLATEX EURO BANKACCOUNT,NLFLATEXACNT,Degiro Cash Sweep Transfer,,EUR,"-38,15",EUR,"0,00",', '01-03-2024,09:00,01-03-2024,,,Depozyt,,EUR,"1000,00",EUR,"1000,00",'];
  it('zakup z przewalutowaniem i prowizją, dywidenda z podatkiem, wpłata', () => {
    const p = read(csv(HEADER, ...LINES), { US0378331005: 'AAPL' });
    expect(p.tx).toEqual([['2024-03-01', 'CASH', '', null, 1000, 'EUR', undefined], ['2024-03-04', 'BUY', 'AAPL', 2, 200, 'USD', expect.closeTo(2.2, 2)], ['2024-03-05', 'DIV', 'AAPL', null, 10, 'USD', 1.5]]);
    expect([p.pos, p.cash]).toEqual([{ AAPL: 2 }, { EUR: 634.36, USD: 8.5 }]);
  });
  it('razem z plikiem transakcji zakup wchodzi raz', () => {
    const tx = csv('Date,Time,Product,ISIN,Reference exchange,Venue,Quantity,Price,,Local value,,Value EUR,Exchange rate,AutoFX Fee,Transaction and/or third party fees EUR,Total EUR,Order ID', '04-03-2024,15:31,APPLE INC,US0378331005,NDQ,XNAS,2,200.0000,USD,-400.00,USD,-363.64,1.1000,0.00,-2.00,-365.64,a1');
    expect(read([...csv(HEADER, ...LINES), ...tx], { US0378331005: 'AAPL' }).pos).toEqual({ AAPL: 2 });
  });
});

describe('zagraniczne biura', () => {
  it('eToro: Excel z kilkoma arkuszami, CFD pominięte, opłata za wypłatę to nie wypłata', () => {
    const p = read(readSheetSources('etoro.xlsx', [
      { name: 'Account Summary', rows: [['Details', 'Totals'], ['Currency', 'USD']] },
      { name: 'Closed Positions', rows: [['Position ID', 'Action', 'Amount', 'Units', 'Open Date', 'Close Date'], ['1', 'Buy Nike', '100', '1', '02/01/2026 10:00:00', '03/01/2026 10:00:00']] },
      { name: 'Account Activity', rows: [['Date', 'Type', 'Details', 'Amount', 'Units', 'Realized Equity Change', 'Realized Equity', 'Balance', 'Position ID', 'Asset type', 'NWA'],
        ['01/02/2026 09:00:00', 'Deposit', 'USD', '1,000.00', '-', '0', '0', '0', '-', '', '0'], ['02/02/2026 15:37:16', 'Open Position', 'AMD/USD', '200.00', '2', '0', '0', '0', '11', 'Stocks', '0'],
        ['03/02/2026 15:37:16', 'Position closed', 'AMD/USD', '110.00', '1', '10', '0', '0', '11', 'Stocks', '0'], ['04/02/2026 15:37:16', 'Open Position', 'NKE/USD', '50', '9', '0', '0', '0', '12', 'CFD', '0'],
        ['05/02/2026 00:10:33', 'Dividend', 'AMD/USD', '0.17', '-', '0', '0', '0', '11', 'Stocks', '0'], ['06/02/2026 13:09:09', 'Withdrawal Conversion Fee', '-', '-1.36', '-', '0', '0', '0', '-', '', '0'], ['06/02/2026 13:09:09', 'Withdraw Request', '-', '(100.00)', '-', '0', '0', '0', '-', '', '0'],
        ['07/02/2026 15:37:16', 'Open Position', 'BTC/USD', '100', '0.001', '0', '0', '0', '13', 'Crypto', '0']] },
    ], 'USD'));
    expect([p.pos, p.cash, p.skipped]).toEqual([{ AMD: 1, 'BTC-USD': 0.001 }, { USD: 708.81 }, ['? eToro CFD: Open Position']]);
    expect(p.read).toHaveLength(1);
  });
  it('Saxo: ilość i cena w zdarzeniu, giełda w symbolu, rachunek w euro', () => {
    const p = read(csv('Client ID,Trade Date,Value Date,Type,Instrument,Instrument ISIN,Instrument currency,Exchange Description,Instrument Symbol,Event,Amount,Order ID,Conversion Rate',
      ',03-Apr-2026,03-Apr-2026,Corporate action,NVIDIA Corp.,US67066G1040,USD,NASDAQ,NVDA:xnas,Dividend,1.80,,0.9', ',02-Apr-2026,02-Apr-2026,Trade,NVIDIA Corp.,US67066G1040,USD,NASDAQ,NVDA:xnas,Buy 2 @ 100.00 USD,"-180,90",,0.9',
      ',02-Apr-2026,02-Apr-2026,Trade,Vanguard,IE00B3RBWM25,EUR,Euronext Amsterdam,VWRL:xams,Buy 1 @ 110.01 EUR,-112.01,,1', ',01-Apr-2026,01-Apr-2026,Cash Transfer,,,EUR,Unknown,,Deposit,500,,1'));
    expect(p.tx.find(t => t[2] === 'NVDA')).toEqual(['2026-04-02', 'BUY', 'NVDA', 2, 100, 'USD', 1]);
    expect([p.pos, p.cash]).toEqual([{ NVDA: 2, 'VWRL.AS': 1 }, { EUR: 208.89 }]);
  });
  it('Exante: raport finansowy w UTF-16 z tabulatorami; razem z „Trades” bez powtórek', () => {
    const utf16 = s => { const b = new Uint8Array(2 + s.length * 2); b.set([0xff, 0xfe]); [...s].forEach((c, i) => { b[2 + i * 2] = c.charCodeAt(0) & 255; b[3 + i * 2] = c.charCodeAt(0) >> 8; }); return decodeCsv(b.buffer); };
    const q = (...cells) => cells.map(c => `"${c}"`).join('\t');
    const money = utf16([q('Transaction ID', 'Account ID', 'Symbol ID', 'ISIN', 'Operation Type', 'When', 'Sum', 'Asset', 'EUR equivalent', 'Comment'),
      q(6, 'X', 'AAPL.NASDAQ', 'US0378331005', 'US TAX', '2026-03-10 05:00:00', '-0.30', 'USD', '0', ''), q(5, 'X', 'AAPL.NASDAQ', 'US0378331005', 'DIVIDEND', '2026-03-10 05:00:00', '2.00', 'USD', '0', '10 shares'),
      q(4, 'X', 'AAPL.NASDAQ', 'US0378331005', 'COMMISSION', '2026-03-05 15:00:00', '-0.20', 'USD', '0', ''), q(3, 'X', 'AAPL.NASDAQ', 'US0378331005', 'TRADE', '2026-03-05 15:00:00', '-1500.0', 'USD', '0', ''), q(2, 'X', 'AAPL.NASDAQ', 'US0378331005', 'TRADE', '2026-03-05 15:00:00', '10', 'AAPL.NASDAQ', '0', ''),
      q(1, 'X', 'None', 'None', 'FUNDING/WITHDRAWAL', '2026-03-01 10:00:00', '2000', 'USD', '0', '')].join('\n'));
    const trades = utf16([q('Time', 'Account ID', 'Side', 'Symbol ID', 'ISIN', 'Type', 'Price', 'Currency', 'Quantity', 'Commission', 'Commission Currency', 'P&L', 'Traded Volume'), q('2026-03-05 15:00:00', 'X', 'buy', 'AAPL.NASDAQ', 'US0378331005', 'STOCK', '150', 'USD', '10', '0.2', 'USD', '0', '1500')].join('\n'));
    for (const files of [[money], [money, trades]]) {
      const p = read(files.flatMap(f => csv(f)));
      expect(p.tx).toEqual([['2026-03-01', 'CASH', '', null, 2000, 'USD', undefined], ['2026-03-05', 'BUY', 'AAPL', 10, 150, 'USD', 0.2], ['2026-03-10', 'DIV', 'AAPL', null, 2, 'USD', 0.3]]);
      expect(p.cash).toEqual({ USD: 501.5 });
    }
    expect(read(csv(trades)).pos).toEqual({ AAPL: 10 });
  });
  it('Interactive Brokers Flex: dwie sekcje, prowizja w innej walucie, wpłata i dywidenda', () => {
    const p = read(csv('"Buy/Sell","TradeDate","Symbol","ISIN","Quantity","TradePrice","CurrencyPrimary","IBCommission","IBCommissionCurrency","ListingExchange","AssetClass"',
      '"BUY","20260305","AAPL","US0378331005","10","150","USD","-1","USD","NASDAQ","STK"', '"SELL","20260306","AAPL","US0378331005","-4","160","USD","-2","EUR","NASDAQ","STK"', '"BUY","20260306","AAPL 260C","","1","5","USD","-1","USD","CBOE","OPT"',
      '"Type","SettleDate","Symbol","ISIN","Description","Amount","CurrencyPrimary"', '"Deposits/Withdrawals","20260301","","","CASH RECEIPTS","2000","USD"',
      '"Withholding Tax","20260310","AAPL","US0378331005","AAPL(US0378331005) CASH DIVIDEND - US TAX","-0.3","USD"', '"Dividends","20260310","AAPL","US0378331005","AAPL(US0378331005) CASH DIVIDEND USD 0.2 PER SHARE","2","USD"'));
    expect(p.pos).toEqual({ AAPL: 6 });
    expect(p.tx.filter(t => t[1] === 'DIV')).toEqual([['2026-03-10', 'DIV', 'AAPL', null, 2, 'USD', 0.3]]);
    expect(p.skipped).toEqual(['? Flex OPT']);
  });
});

it('historia bez rozpoznanej daty nie staje się listą posiadanych akcji', () => {
  const [s] = csv('Kiedy;Walor;Rodzaj;Ilość;Cena;Waluta', '01.03.2026;PKOBP;Kupno;10;60;PLN', '02.03.2026;PKOBP;Sprzedaż;10;61;PLN');
  expect(readTableSource(s)).toMatchObject({ transactions: [], lots: [], noDate: true });
  expect(readTableSource({ ...s, mapping: { ...s.mapping, date: 0 } }).transactions).toHaveLength(2);
});
