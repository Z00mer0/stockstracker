// Różnice między plikami biur: kodowanie, sekcje Interactive Brokers i nazwy
// spółek zamiast tickerów (mBank, Bossa, DEGIRO). Resztę robi transactionsCsv.js.

// Polskie biura zapisują CSV w Windows-1250 — czytany jako UTF-8 dawał krzaki
// w nagłówkach („Giełda”, „Wartość”), więc kolumn nie dało się dopasować.
export function decodeCsv(buffer) {
  // UTF-16 (Exante, „Tekst Unicode” z Excela): znacznik na początku albo zera co drugi bajt.
  const bytes = new Uint8Array(buffer), [a, b, , d] = bytes;
  if ((a === 0xff && b === 0xfe) || (b === 0 && d === 0)) return new TextDecoder('utf-16le').decode(buffer);
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(buffer);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  // Polskie znaki spoza UTF-8: ą, ś, ź mają w ISO-8859-2 inne kody niż w Windows-1250.
  catch { return new TextDecoder(bytes.some(x => x === 0xb1 || x === 0xb6 || x === 0xbc || x === 0xa6 || x === 0xac) && !bytes.some(x => x === 0xb9 || x === 0x9c || x === 0x9f || x === 0x8c || x === 0x8f) ? 'iso-8859-2' : 'windows-1250').decode(buffer); }
}

// Giełda notowania w IBKR → sufiks Yahoo; giełdy z USA nie mają sufiksu.
const IBKR_SUFFIX = {
  WSE: 'WA', LSE: 'L', LSEETF: 'L', IBIS: 'DE', IBIS2: 'DE', AEB: 'AS', SBF: 'PA', BVME: 'MI', 'BVME.ETF': 'MI',
  BM: 'MC', EBS: 'SW', SFB: 'ST', CPH: 'CO', OSE: 'OL', VSE: 'VI', PRA: 'PR',
};
// Układ, na który przerabiamy pliki wymagające czegoś więcej niż dopasowania kolumn.
export const COMMON_HEADERS = ['date', 'type', 'symbol', 'name', 'isin', 'qty', 'price', 'currency', 'fee', 'tax', 'note', 'exchange'];

// Wyciąg „Activity Statement” z IBKR to wiele tabel w jednym pliku: pierwsza
// kolumna to nazwa sekcji, druga — Header/Data. Zwraca wiersze w układzie
// COMMON_HEADERS albo null, gdy to nie ten format. lines: tablice komórek.
// Opcje, waluty i pozostałe zdarzenia zostają z nazwą operacji — okno importu
// wymienia je jako pominięte.
export function ibkrRows(lines) {
  const sections = new Map();
  for (const [name, kind, ...cells] of lines) {
    if (kind === 'Header') sections.set(name, [...(sections.get(name) ?? []), { headers: cells, rows: [] }]);
    else if (kind === 'Data') sections.get(name)?.at(-1).rows.push(cells);
  }
  if (!sections.has('Trades') && !sections.has('Dividends')) return null;
  const records = name => (sections.get(name) ?? []).flatMap(({ headers, rows }) => rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? '']))));

  const info = new Map();
  for (const r of records('Financial Instrument Information')) {
    for (const s of (r.Symbol ?? '').split(',')) info.set(s.trim(), { suffix: IBKR_SUFFIX[r['Listing Exch']], isin: r['Security ID'] ?? '' });
  }
  const symbolOf = raw => { const s = info.get(raw)?.suffix; return s ? `${raw}.${s}` : raw.replace(' ', '-'); };
  const num = v => parseFloat(String(v).replace(/,/g, ''));

  const out = [];
  for (const r of records('Trades')) {
    if (r.DataDiscriminator !== 'Order') continue;
    if (!/^stocks/i.test(r['Asset Category'])) { out.push([r['Date/Time'], r['Asset Category'] || 'Trades']); continue; }
    const qty = num(r.Quantity);
    out.push([r['Date/Time'], qty < 0 ? 'SELL' : 'BUY', symbolOf(r.Symbol), '', info.get(r.Symbol)?.isin ?? '', Math.abs(qty), num(r['T. Price']), r.Currency, Math.abs(num(r['Comm/Fee'])) || '', '', '']);
  }
  // „AAPL(US0378331005) Cash Dividend USD 0.24 per Share (Ordinary Dividend)” + podatek w osobnej sekcji.
  const parts = r => /^\s*([^(]+)\((\w+)\)/.exec(r.Description ?? '');
  const taxes = new Map();
  const key = r => `${parts(r)?.[1]}|${r.Date}|${r.Currency}`;
  for (const r of records('Withholding Tax')) if (parts(r)) taxes.set(key(r), (taxes.get(key(r)) ?? 0) - num(r.Amount));
  for (const r of records('Dividends')) {
    const m = parts(r);
    if (!m) continue;   // wiersze „Total”
    const tax = taxes.get(key(r)) ?? 0;
    taxes.delete(key(r));
    out.push([r.Date, 'DIV', symbolOf(m[1].trim()), '', m[2], '', num(r.Amount), r.Currency, '', tax > 0 ? tax : '', '']);
  }
  for (const r of records('Deposits & Withdrawals')) {
    if (r['Settle Date']) out.push([r['Settle Date'], num(r.Amount) < 0 ? 'withdrawal' : 'deposit', '', '', '', '', num(r.Amount), r.Currency, '', '', r.Description ?? '']);
  }
  for (const name of ['Interest', 'Fees']) for (const r of records(name)) if (r.Date) out.push([r.Date, name, '', '', '', '', num(r.Amount), r.Currency, '', '', r.Description ?? '']);
  // „NVDA(US67066G1040) Split 10 for 1 (…)” — podział akcji; bywa w pliku dwa razy. Reszta zostaje pominięta z nazwy.
  const splits = new Set();
  for (const r of records('Corporate Actions')) {
    // Podział wchodzi po sesji, więc nowe ilości są od „Report Date”, a nie od godziny operacji.
    const day = r['Report Date'] || r.Date || r['Date/Time'], m = /^\s*([^(\s]+)\((\w+)\) split (\d+) for (\d+)/i.exec(r.Description ?? '');
    if (!m) { if (day) out.push([day, 'Corporate Actions']); continue; }
    if (!splits.has(m[0] + day)) out.push([day, `stock split ${m[3]}:${m[4]}`, symbolOf(m[1]), '', m[2], 1]);
    splits.add(m[0] + day);
  }
  return out;
}

// Transakcje z DEGIRO (po angielsku albo po polsku): waluty są w kolumnach bez
// nazwy, polskie nagłówki bywają ucięte („Kurs wymian”), a opłaty w euro — przeliczamy je na walutę transakcji kursem z wiersza.
// null, gdy to nie ten plik.
export function degiroRows(headers, rows) {
  const at = re => headers.findIndex(h => re.test(h));
  const [date, product, isin, qty, price, rate] = [/^dat[ae]$/i, /^produ[ck]t$/i, /^isin$/i, /^(quantity|liczba|ilość)$/i, /^(price|kurs|cena)$/i, /^(exchange rate|kurs wymian)/i].map(at);
  const venue = at(/^(reference|giełda ref)/i);      // „Reference exchange”: XET, EAM, NDQ…
  const fees = headers.flatMap((h, i) => (/^(transaction (and\/or|costs)|autofx|opłat[ay]|koszty)/i.test(h) ? [i] : []));
  if ([date, product, isin, qty, price, rate].some(i => i < 0) || !fees.length || headers[price + 1] !== '') return null;
  const num = v => { const t = String(v ?? ''); return parseFloat(t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')); };
  return rows.map(r => {
    const fee = fees.reduce((s, i) => s + Math.abs(num(r[i]) || 0), 0) * (num(r[rate]) || 1);
    return [r[date], num(r[qty]) < 0 ? 'SELL' : 'BUY', '', r[product], r[isin], Math.abs(num(r[qty])), r[price], r[price + 1], fee ? fee.toFixed(2) : '', '', '', r[venue] ?? ''];
  });
}

// Giełda z kolumny w pliku (mBank „DEU-XETRA”, DEGIRO „XET”, inne pełną nazwą) → sufiks Yahoo;
// undefined, gdy nie wiadomo.
const VENUES = [
  [/PARIS|PARYŻ|^EPA$|XPAR/, '.PA'], [/XETR|^XET$|FRANKFURT|TRADEGATE|^(FRA|TDG)$/, '.DE'], [/LSE|LONDON|LONDYN|XLON/, '.L'],
  [/AMSTERDAM|^(EAM|AMS)$|XAMS/, '.AS'], [/MILAN|MEDIOLAN|BORSA IT|^MIL$|XMIL/, '.MI'], [/MADR[IY]|^MAD$|XMAD/, '.MC'],
  [/GPW|WARS|^(WSE|WWA)$|XWAR/, '.WA'], [/NASDAQ|NYSE|^(NDQ|NSY|ASE|ARCA|BATS|AMEX)$|XNAS|XNYS|ARCX|XASE/, ''],
  [/XSTO/, '.ST'], [/XCSE/, '.CO'], [/XOSL/, '.OL'], [/XSWX|^SIX$/, '.SW'], [/XHEL/, '.HE'], [/XBRU/, '.BR'], [/XLIS/, '.LS'], [/XWBO/, '.VI'],
];
export const venueSuffix = text => { const v = String(text ?? '').toUpperCase().trim(); return v ? VENUES.find(([re]) => re.test(v))?.[1] : undefined; };

// Kod giełdy w zapisie „IS3N GR ETF” → sufiks Yahoo; USA bez sufiksu.
const VENUE_SUFFIX = { GR: '.DE', GY: '.DE', LN: '.L', FP: '.PA', NA: '.AS', IM: '.MI', SM: '.MC', SW: '.SW', PW: '.WA', US: '', UN: '', UQ: '', UW: '', UP: '' };
const venueTicker = name => {
  const m = /^([A-Z0-9]{1,6}) ([A-Z]{2}) (ETF|ETC|ETN|EQUITY)$/.exec(String(name).toUpperCase().trim());
  return m && m[2] in VENUE_SUFFIX ? m[1] + VENUE_SUFFIX[m[2]] : '';
};

// Londyn podaje ceny w pensach: „GBX” albo „GBp” („GBP” to funty).
export const isPence = currency => currency === 'GBp' || /^gbx$/i.test(currency);

// Historia transakcji z mBanku (eMakler i mInwestor) oraz z PKO BP: kurs jest w walucie giełdy, a wartość
// bez prowizji i prowizja zwykle w złotych — tyle naprawdę zeszło z rachunku. Waluta stoi w następnej
// kolumnie („Waluta”) albo w osobnej („Waluta Prowizja”, „Prowizja - waluta”, „Waluta rozliczenia”).
// Zwraca { headers, rows } albo null, gdy to nie ten plik.
const TRADE_COLUMNS = [['czas transakcji', 'czas zawarcia'], ['papier', 'walor', 'walor(portfel)'], ['k/s', 'oferta'], ['liczba', 'ilość'], ['kurs'], ['prowizja'], ['wartość']];
export function mbankRows(headers, rows) {
  const names = headers.map(h => h.toLowerCase());
  const at = TRADE_COLUMNS.map(list => names.findIndex(n => list.includes(n)));
  const [date, name, side, qty, price, fee, total] = at, venue = names.indexOf('giełda');
  if (at.some(i => i < 0)) return null;
  const currencyAt = (i, other) => (names[i + 1] === 'waluta' ? i + 1 : names.findIndex(n => n === `waluta ${names[i]}` || n === `${names[i]} - waluta` || n === other));
  const priceCur = currencyAt(price, 'waluta'), feeCur = currencyAt(fee, 'waluta rozliczenia'), totalCur = currencyAt(total, 'waluta rozliczenia');
  if ([priceCur, feeCur, totalCur].some(i => i < 0)) return null;
  const num = v => parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.')) || 0;
  return {
    headers: ['date', 'type', 'symbol', 'name', 'qty', 'price', 'currency', 'fee', 'total', 'currency (total)', 'exchange'],
    rows: rows.map(r => {
      const pence = isPence(r[priceCur]), cur = pence ? 'GBP' : r[priceCur], unit = pence ? num(r[price]) / 100 : num(r[price]);
      const paid = num(r[total]), cost = num(r[fee]), sold = /^s/i.test(r[side] ?? ''), value = num(r[qty]) * unit;
      const inTrade = r[feeCur] === cur || !paid ? cost : cost * value / paid;
      const onAccount = r[feeCur] === r[totalCur] ? cost : r[feeCur] === cur && value ? cost * paid / value : 0;
      const settled = paid + (sold ? -onAccount : onAccount);
      return [r[date], r[side], venueTicker(r[name]), String(r[name] ?? '').replace(/-NC$/, ''), r[qty], pence ? String(unit) : r[price], cur, inTrade ? inTrade.toFixed(2) : '', settled ? settled.toFixed(2) : '', r[totalCur], r[venue] ?? ''];
    }),
  };
}

// „Historia finansowa” z BOŚ: cała transakcja siedzi w kolumnie „szczegóły”
// („PKOBP (PLPKO0000016) 10 x 62.10 PLN nr 000000000001”), a kwota ma już w sobie prowizję.
// Zwraca { headers, rows } albo null, gdy to nie ten plik.
const BOSSA_TRADE = /^(.+?) \((\w{12})\) ([\d\s.,]+) x ([\d\s.,]+) ([A-Z]{3})\b/;
export function bossaRows(headers, rows) {
  const names = headers.map(h => h.toLowerCase());
  const at = ['data', 'tytuł operacji', 'szczegóły', 'kwota', 'waluta'].map(n => names.indexOf(n));
  if (at.some(i => i < 0)) return null;
  const num = v => parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  const lines = rows.map(r => { const [date, title, details, amount, currency] = at.map(i => r[i] ?? ''); return { date, title, amount, currency, trade: BOSSA_TRADE.exec(details) }; });
  // Dywidenda ma samą nazwę, czasem dłuższą niż w transakcjach (ELEKTROTIM, a tam ELEKTROTI) — bierzemy tamtą, z ISIN-em.
  const traded = new Map(lines.filter(l => l.trade).map(l => [l.trade[1], l.trade[2]]));
  const known = name => (traded.has(name) ? name : [...traded.keys()].find(n => n.length > 4 && name.startsWith(n)) ?? name);
  const out = (l, type, { name = '', isin = '', qty = '', price = '', currency = l.currency, fee = '', note = '' } = {}) => {
    const symbol = currency === 'PLN' && name ? gpwTicker(name) ?? '' : '';
    return [l.date, type, symbol, name, isin, qty, price, currency, fee, l.amount, l.currency, note, isin && currency === 'PLN' ? 'GPW' : ''];
  };
  return {
    headers: ['date', 'type', 'symbol', 'name', 'isin', 'qty', 'price', 'currency', 'fee', 'total', 'currency (total)', 'note', 'exchange'],
    rows: lines.map(l => {
      const { title, trade } = l, amount = num(l.amount);
      if (trade) {
        const [, name, isin, q, p, currency] = trade, qty = num(q), price = num(p), value = qty * price, sold = /sprzeda/i.test(title);
        const base = { name, isin, qty: String(qty), price: String(price), currency };
        if (currency !== l.currency) return out(l, sold ? 'SELL' : 'BUY', base);      // z konta zeszła kwota po przeliczeniu
        const fee = sold ? value - amount : -amount - value;
        // Obligacje mają kurs w procentach nominału: cenę liczymy wtedy z kwoty.
        if (fee < -0.01 || fee > value * 0.1 + 50) return out(l, sold ? 'SELL' : 'BUY', { ...base, price: String(Math.abs(amount) / qty) });
        return out(l, sold ? 'SELL' : 'BUY', { ...base, fee: fee > 0.004 ? fee.toFixed(2) : '' });
      }
      const dividend = /^wypłata dywidendy (?:(?:brutto|netto) )?(.+)$/i.exec(title);
      if (dividend && amount > 0) { const name = known(dividend[1].trim()); return out(l, 'DIV', { name, isin: traded.get(name) }); }
      if (/podat|dywidend/i.test(title)) return out(l, 'fee', { note: title });
      if (/odset/i.test(title)) return out(l, 'interest', { note: title });
      if (/^(przelew|wpłat|wypłat)/i.test(title)) return out(l, amount < 0 ? 'withdrawal' : 'deposit');
      return out(l, title || '?');
    }),
  };
}

// Eksport z Trade Republic: ISIN jest w kolumnie „symbol”, a konto służy też do płatności,
// więc operacje bez papieru to zwykłe wpłaty i wypłaty. null, gdy to nie ten plik.
export function tradeRepublicRows(headers, rows) {
  const names = headers.map(h => h.toLowerCase());
  if (['date', 'category', 'type', 'asset_class', 'symbol', 'shares', 'price', 'amount', 'fee', 'tax', 'currency'].some(n => !names.includes(n))) return null;
  return rows.map(r => {
    const c = Object.fromEntries(names.map((n, i) => [n, r[i] ?? ''])), num = v => parseFloat(v) || 0;
    const isin = /^[A-Z]{2}\w{9}\d$/.test(c.symbol) ? c.symbol : '', name = c.name || c.symbol;
    if (c.category === 'TRADING' && /^(BUY|SELL)$/.test(c.type)) return [c.date, c.type, '', name, isin, String(Math.abs(num(c.shares))), c.price, c.currency, c.fee, '', '', ''];
    if (/^(DIVIDEND|DISTRIBUTION)$/.test(c.type) && num(c.amount) > 0) return [c.date, 'DIV', '', name, isin, '', c.amount, c.currency, '', c.tax, '', ''];
    // Podział, akcje w prezencie, wykup obligacji: zostaje nazwa operacji, okno importu wymieni ją jako pominiętą.
    if (c.symbol || c.category !== 'CASH') return [c.date, `TR ${c.type}`];
    const net = num(c.amount) + num(c.fee) + num(c.tax);
    return [c.date, c.type === 'INTEREST_PAYMENT' ? 'interest' : net < 0 ? 'withdrawal' : 'deposit', '', '', '', '', net.toFixed(2), c.currency, '', '', '', ''];
  });
}

// „Historia transakcji” z ING nie ma nagłówka: data, numer, papier, rodzaj, liczba, kurs, wartość, prowizja, saldo.
// Rozpoznajemy ją po tym, że w każdym wierszu liczba razy kurs daje wartość.
export const ING_HEADERS = ['date', '', 'name', 'type', 'qty', 'price', 'total', 'fee', ''];
export function isIngHistory(lines) {
  const num = v => parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return lines.every(c => c.length >= 8 && /^\d{1,4}[-./]\d{1,2}[-./]\d{1,4}/.test(c[0]) && /^(k|s|kupno|sprzedaż)$/i.test(c[3])
    && Math.abs(num(c[4]) * num(c[5]) - Math.abs(num(c[6]))) <= 0.02);
}

// Skrócone nazwy z GPW (tak podają je biura) → ticker, gdy różnią się od niego. ETF-y mają nazwę równą tickerowi.
const GPW_NAMES = {
  PKOBP: 'PKO', PKNORLEN: 'PKN', ORLEN: 'PKN', PEKAO: 'PEO', KGHM: 'KGH', CDPROJEKT: 'CDR', DINOPL: 'DNP', ALLEGRO: 'ALE',
  MBANK: 'MBK', ALIOR: 'ALR', KRUK: 'KRU', KETY: 'KTY', TAURONPE: 'TPE', ENEA: 'ENA', CYFRPLSAT: 'CPS', ORANGEPL: 'OPL',
  ASSECOPOL: 'ACP', BUDIMEX: 'BDX', PEPCO: 'PCO', ZABKA: 'ZAB', TEXT: 'TXT', LIVECHAT: 'TXT', '11BIT': '11B', INGBSK: 'ING',
  HANDLOWY: 'BHW', MILLENNIUM: 'MIL', BOGDANKA: 'LWB', GRUPAAZOTY: 'ATT', EUROCASH: 'EUR', TSGAMES: 'TEN', PLAYWAY: 'PLW',
  DOMDEV: 'DOM', DEVELIA: 'DVL', AMREST: 'EAT', WIRTUALNA: 'WPL', KERNEL: 'KER', BENEFIT: 'BFT', RAINBOW: 'RBW', NEUCA: 'NEU',
  AUTOPARTN: 'APR', INTERCARS: 'CAR', COGNOR: 'COG', SYNEKTIK: 'SNT', CREOTECH: 'CRI', LUBAWA: 'LBW', ASBIS: 'ASB', ATAL: '1AT',
  ELEKTROTI: 'ELT', ELEKTROTIM: 'ELT', CYBERFLKS: 'CBF', DIAG: 'DIA',
};
export const gpwTicker = name => { const key = String(name).toUpperCase().replace(/\s/g, ''), t = GPW_NAMES[key] ?? (/^ETF[A-Z0-9]+$/.test(key) ? key : null); return t ? `${t}.WA` : null; };

const EXCHANGE_BY_CCY = { PLN: /\.WA$/, USD: /^[^.]+$/, GBP: /\.L$/, EUR: /\.(DE|AS|PA|MI|MC|BR|LS|HE|VI)$/, CHF: /\.SW$/, SEK: /\.ST$/, DKK: /\.CO$/, NOK: /\.OL$/, CZK: /\.PR$/ };

// Z wyników wyszukiwarki notowanie na giełdzie w walucie transakcji — inaczej
// pusto: zły ticker jest gorszy niż pytanie do użytkownika. Znana giełda (suffix) ma pierwszeństwo.
export const pickSymbol = (results, currency, suffix) => (suffix != null && results.find(r => (suffix ? r.symbol.endsWith(suffix) : !r.symbol.includes('.'))) || results.find(r => EXCHANGE_BY_CCY[currency]?.test(r.symbol)))?.symbol ?? '';
