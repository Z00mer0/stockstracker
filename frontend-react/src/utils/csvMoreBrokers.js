// Kolejne biura: DEGIRO (wyciąg z konta), eToro, Saxo, Exante, raport Flex z Interactive Brokers
// oraz historie operacji pieniężnych z mBanku i ING. Każda funkcja zwraca { headers, rows }
// w układzie HEADERS albo null, gdy to nie ten plik. Resztę robi transactionsCsv.js.
import { cleanNote } from './importNote.js';
import { parseNumber as num } from './transactionsCsv.js';

const HEADERS = ['date', 'type', 'symbol', 'name', 'isin', 'qty', 'price', 'total', 'currency', 'currency (total)', 'fee', 'tax', 'note', 'exchange'];
// „at” to numer wiersza w pliku: transakcje i dywidendy składamy z kilku wierszy, a kolejność zdarzeń ma zostać.
const table = list => ({ headers: HEADERS, rows: [...list].sort((a, b) => (a.at ?? 0) - (b.at ?? 0)).map(o => HEADERS.map(h => String(o[h] ?? ''))) });
const finder = headers => {
  const names = headers.map(h => h.toLowerCase().trim());
  return (...wanted) => wanted.map(w => names.indexOf(w)).find(i => i >= 0) ?? -1;
};
// Kwoty liczymy w binarnych ułamkach — obcinamy ogon typu 0,30000000000000004.
const round = v => +v.toFixed(8);
const ISIN = /\b[A-Z]{2}[A-Z0-9]{9}\d\b/;
// Operacja, której nie importujemy: zostaje z nazwy, okno importu wymieni ją jako pominiętą.
const skipped = (date, text, at) => ({ at, date, type: `? ${cleanNote(text).slice(0, 60)}` });

// Dywidendy i podatek od nich są w osobnych wierszach: łączymy je po spółce, dniu i walucie.
function dividends() {
  const groups = new Map();
  return {
    add(o, gross, tax = 0) {
      const key = `${o.isin || o.symbol || o.name}|${String(o.date).slice(0, 10)}|${o.currency}`, g = groups.get(key) ?? { ...o, gross: 0, tax: 0 };
      groups.set(key, { ...g, gross: g.gross + gross, tax: g.tax + tax });
    },
    // Sam podatek (korekta z innego okresu) albo cofnięta wypłata zmienia tylko gotówkę.
    list: () => [...groups.values()].flatMap(({ gross, tax, ...o }) => {
      if (gross > 0.004) return [{ ...o, type: 'DIV', price: round(gross), tax: tax > 0.004 ? round(tax) : '' }];
      const left = round(gross - tax);
      return Math.abs(left) > 0.004 ? [{ at: o.at, date: o.date, type: 'fee', price: left, currency: o.currency }] : [];
    }),
  };
}

// ── Historia finansowa: mBank eMakler (data, opis, kwota), mBank mInwestor (saldo przed i po), ING ──

const DATE_NAMES = ['data', 'data operacji', 'data księgowania'], TEXT_NAMES = ['opis', 'opis operacji', 'tytuł operacji'];
export function isCashHeader(cells) {
  const at = finder(cells);
  return at(...DATE_NAMES) >= 0 && at(...TEXT_NAMES) >= 0 && (at('kwota') >= 0 || (at('saldo początkowe') >= 0 && at('saldo końcowe') >= 0)) && at('liczba', 'ilość', 'szczegóły', 'isin') < 0;
}
// ING nie ma nagłówka: numer wiersza, data, rodzaj, opis, kwota, saldo, waluta.
const ING_CASH = ['', 'data', '', 'opis', 'kwota', '', 'waluta'];
export const isIngCash = lines => lines.every(c => c.length >= 7 && /^\d+$/.test(c[0]) && /^\d{2}-\d{2}-\d{4}$/.test(c[1]) && /^[A-Z]{3}$/.test(c[6]));
export const ingCashRows = lines => cashRows(ING_CASH, lines);

// Blokady i rozliczenia zleceń to te same transakcje widziane od strony gotówki; kupno i sprzedaż są w drugim pliku.
const INTERNAL = /^(blokada (środków|pod)|odblokowanie|zwolnienie blokady|aktualizacja blokady|(anulata|modyfikacja) zlecenia|anulowanie zapisu|rozliczenie transakcji|(wyc: \d+ )?not:|saldo (początkowe|końcowe)|ikz?e wype[łl]niony limit)/i;
const TRANSFER = /^(wpl\/|blokada;pze\/|wy[cp]\.bk|uzn\. *konta|ikz?e \d{4}$)|przelew|wpłat|wypłat|zasilenie|dopłata do limitu/i;

export function cashRows(headers, rows) {
  if (!isCashHeader(headers)) return null;
  const at = finder(headers), date = at(...DATE_NAMES), text = at(...TEXT_NAMES), amountAt = at('kwota'), before = at('saldo początkowe'), after = at('saldo końcowe'), cur = at('waluta');
  const out = [], divs = dividends();
  for (const [i, r] of rows.entries()) {
    const desc = (r[text] ?? '').trim(), day = r[date], currency = (cur >= 0 && r[cur]) || 'PLN', base = { at: i, date: day, currency };
    // mBank wstawia czasem puste pole między opis a kwotę.
    const amount = amountAt < 0 ? round(num(r[after]) - num(r[before])) : num(r[amountAt] || (r.length > headers.length ? r.slice(amountAt + 1).find(Boolean) : ''));
    if (!desc || INTERNAL.test(desc) || !amount) continue;
    const isin = ISIN.exec(desc)?.[0];
    if (/dywid/i.test(desc) && isin) {
      const o = { ...base, isin, name: /\(([^)]+)\)/.exec(desc)?.[1] ?? '' };
      if (/- podatek$/i.test(desc)) { divs.add(o, 0, -amount); continue; }
      // Na konto wpłynęła kwota po podatku; brutto wychodzi z liczby akcji, stawki i kursu w opisie.
      const [qty, per, fx] = [/([\d.,]+) (?:PW|szt)\b/, /brutto (?:w wal\.: )?([\d.,]+)/, /(?:przewalutowania: |\/PLN )([\d.,]+)/].map(re => num(re.exec(desc)?.[1]));
      const tax = Math.round((qty * per * (fx || 1) - amount) * 100) / 100;
      const known = tax > 0.01 && tax < amount;
      divs.add(o, known ? amount + tax : amount, known ? tax : 0);
      continue;
    }
    if (/odset/i.test(desc)) out.push({ ...base, type: 'interest', price: amount });
    else if (/(?<!d)opłat|prowizj|podat/i.test(desc)) out.push({ ...base, type: 'fee', price: amount });
    else if (TRANSFER.test(desc)) out.push({ ...base, type: amount < 0 ? 'withdrawal' : 'deposit', price: amount });
    else out.push(skipped(day, desc, i));
  }
  return table([...out, ...divs.list()]);
}

// ── DEGIRO: wyciąg z konta (Account.csv) po polsku, angielsku i holendersku ──

const DEGIRO_TRADE = /^(kupno|sprzedaż|buy|sell|koop|verkoop) ([\d.,]+) (?:.*)@ ?([\d.,]+) ([A-Z]{3})/i;
export function degiroAccountRows(headers, rows) {
  const at = finder(headers), date = at('data', 'date', 'datum'), text = at('opis', 'description', 'omschrijving'), isin = at('isin'), product = at('produkt', 'product');
  if (date < 0 || product < 0 || isin < 0 || text !== isin + 1 || !/^(zmiana|change|mutatie)$/i.test(headers[text + 2]) || headers[text + 3] !== '') return null;
  const out = [], divs = dividends(), orders = new Map();
  const order = id => { if (!orders.has(id)) orders.set(id, { trades: [], fees: [], fx: [] }); return orders.get(id); };
  for (const [i, r] of rows.entries()) {
    const desc = (r[text] ?? '').trim(), currency = r[text + 2], amount = num(r[text + 3]), id = r[text + 6], day = r[date];
    if (!day || !desc || !amount) continue;
    const cash = { at: i, date: day, price: amount, currency }, base = { at: i, date: day, name: r[product], isin: r[isin], currency }, trade = DEGIRO_TRADE.exec(desc);
    if (trade) {
      const pence = /^gbx$/i.test(trade[4]), price = num(trade[3]) / (pence ? 100 : 1), sold = amount > 0;
      let qty = num(trade[2]);
      if (Math.abs(Math.abs(amount) / price / qty - 1000) < 1) qty *= 1000;      // „1.000” to tysiąc sztuk
      order(id || `#${i}`).trades.push({ ...base, type: sold ? 'SELL' : 'BUY', qty, price: round(price), value: Math.abs(amount) });
    } else if (/podatek dywid|dividend ?tax|dividendbelasting/i.test(desc)) divs.add(base, 0, -amount);
    else if (/^(dywidenda|dividend)$/i.test(desc)) divs.add(base, amount);
    else if (id && /opłat|podatek|stamp duty|fee|cost|kosten/i.test(desc)) order(id).fees.push({ ...cash, type: 'fee' });
    else if (id && /^(fx |valuta )/i.test(desc)) order(id).fx.push({ amount: Math.abs(amount), currency });
    else if (/^(fx |valuta |degiro cash sweep|processed flatex|reserv|konwersja funduszu|zmiana ceny funduszu)/i.test(desc)) continue;   // wymiana walut i konto techniczne
    else if (/^(depozyt|(flatex |ideal |sofort )?deposit|wypłata|(flatex )?withdrawal)/i.test(desc)) out.push({ ...cash, type: amount < 0 ? 'withdrawal' : 'deposit' });
    else if (/odset|interest|rente/i.test(desc)) out.push({ ...cash, type: 'interest' });
    else if (/opłat|koszt|\bfee|cost|kosten/i.test(desc)) out.push({ ...cash, type: 'fee' });
    else out.push(skipped(day, desc, i));
  }
  for (const { trades, fees, fx } of orders.values()) {
    const value = trades.reduce((s, t) => s + t.value, 0), cur = trades[0]?.currency;
    // Zakup z przewalutowaniem: z konta zeszły euro (albo złotówki), a nie waluta akcji.
    const paidIn = fx.find(x => x.currency !== cur)?.currency, paid = fx.filter(x => x.currency === paidIn).reduce((s, x) => s + x.amount, 0);
    const own = fees.filter(f => f.currency === (paidIn ?? cur)), cost = -own.reduce((s, f) => s + f.price, 0);
    out.push(...fees.filter(f => !value || !own.includes(f)));
    for (const { value: v, ...t } of trades) {
      const share = v / value, side = t.type === 'BUY' ? 1 : -1;
      out.push({ ...t, fee: cost > 0 ? round(cost * share * (paidIn ? value / paid : 1)) : '', ...(paidIn ? { total: round((paid + side * cost) * share), 'currency (total)': paidIn } : {}) });
    }
  }
  return table([...out, ...divs.list()]);
}

// ── eToro: arkusz „Account Activity”. Kwoty są w dolarach, cena wychodzi z kwoty i liczby akcji ──

export function etoroRows(headers, rows) {
  const at = finder(headers), [date, type, details, amount, units, asset] = [at('date'), at('type'), at('details'), at('amount'), at('units'), at('asset type')];
  if ([date, type, details, amount, units, at('position id')].some(i => i < 0)) return null;
  return table(rows.map(r => {
    const kind = (r[type] ?? '').trim(), value = num(r[amount]), day = r[date], [ticker, quote] = (r[details] ?? '').trim().split('/');
    const cash = (what, price = value) => ({ date: day, type: what, price, currency: 'USD' });
    if (/^(open position|position closed|dividend)$/i.test(kind)) {
      const cls = asset >= 0 ? r[asset] : '';
      if (/cfd/i.test(cls)) return skipped(day, `eToro CFD: ${kind}`);
      // Sam ticker wystarcza tylko dla USA; o resztę okno importu zapyta.
      const o = { date: day, currency: 'USD', ...(/crypto/i.test(cls) ? { symbol: `${ticker}-USD` } : quote === 'USD' ? { symbol: ticker } : { name: `${ticker}/${quote ?? ''}` }) };
      if (/^dividend$/i.test(kind)) return { ...o, type: 'DIV', price: value };
      const qty = num(r[units]);
      return qty > 0 ? { ...o, type: /^open/i.test(kind) ? 'BUY' : 'SELL', qty, price: round(Math.abs(value) / qty) } : skipped(day, kind);
    }
    if (/interest/i.test(kind)) return cash('interest');
    if (/fee|sdrt|refund/i.test(kind)) return cash('fee');
    if (/^deposit|^withdraw/i.test(kind)) return cash(/^deposit/i.test(kind) ? 'deposit' : 'withdrawal');
    return skipped(day, kind);
  }).filter(o => o.price !== 0));
}

// ── Saxo: eksport „Transactions”. Ilość i cena siedzą w zdarzeniu („Buy 3 @ 134.85 USD”), kwota jest w walucie rachunku ──

export function saxoRows(headers, rows) {
  const at = finder(headers), [date, type, name, isin, cur, symbol, event, amount, rate] = ['trade date', 'type', 'instrument', 'instrument isin', 'instrument currency', 'instrument symbol', 'event', 'amount', 'conversion rate'].map(n => at(n));
  if ([date, type, name, isin, cur, symbol, event, amount].some(i => i < 0)) return null;
  const account = rows.find(r => !r[symbol] && r[cur])?.[cur];
  return table(rows.map(r => {
    const what = r[event] ?? '', total = num(r[amount]), k = num(r[rate]) || 1, trade = /([\d.,]+) @ ([\d.,]+)(?: ([A-Z]{3}))?/.exec(what);
    const [ticker, mic] = (r[symbol] ?? '').split(':'), base = { date: r[date], symbol: ticker, name: r[name], isin: r[isin], exchange: mic };
    if (trade) {
      const [qty, price] = [num(trade[1]), num(trade[2])], own = trade[3] || r[cur], value = qty * price, paid = Math.abs(total) / k, fee = total < 0 ? paid - value : value - paid;
      const other = account && account !== own && k !== 1;
      return { ...base, type: total < 0 ? 'BUY' : 'SELL', qty, price, currency: own, fee: fee > 0.004 && fee < value * 0.1 + 50 ? round(fee) : '', ...(other ? { total: Math.abs(total), 'currency (total)': account } : {}) };
    }
    if (/divid/i.test(what)) return total > 0 ? { ...base, type: 'DIV', price: total, currency: account || r[cur] } : { date: r[date], type: 'fee', price: total, currency: account || r[cur] };
    const cash = { date: r[date], price: total, currency: r[cur] || account };
    if (/^(deposit|withdrawal)/i.test(what)) return { ...cash, type: total < 0 ? 'withdrawal' : 'deposit' };
    if (/interest/i.test(what)) return { ...cash, type: 'interest' };
    if (/fee|tax|commission/i.test(what)) return { ...cash, type: 'fee' };
    return skipped(r[date], what || r[type]);
  }));
}

// ── Exante: „Trades” i „Financial transactions”. Symbol ma giełdę po kropce: AAPL.NASDAQ, SXR8.XETRA ──

const EURONEXT = { NL: 'XAMS', FR: 'XPAR', BE: 'XBRU', PT: 'XLIS' };
function exanteAsset(id, isin) {
  const cut = id.lastIndexOf('.'), venue = id.slice(cut + 1), code = isin === 'None' ? '' : isin ?? '';
  return { symbol: id.slice(0, cut).replace('.', '-'), isin: code, exchange: venue === 'EURONEXT' ? EURONEXT[code.slice(0, 2)] ?? '' : venue };
}
export function exanteRows(headers, rows) {
  const at = finder(headers), id = at('symbol id'), isin = at('isin');
  if (id < 0) return null;
  const [side, time, price, qty, cur, fee, feeCur, type] = ['side', 'time', 'price', 'quantity', 'currency', 'commission', 'commission currency', 'type'].map(n => at(n));
  if ([side, time, price, qty, cur].every(i => i >= 0)) return table(rows.flatMap(r => {
    if (type >= 0 && !/stock|etf|fund|bond/i.test(r[type])) return [skipped(r[time], `Exante ${r[type]}`)];
    const cost = Math.abs(num(r[fee])) || 0, same = feeCur < 0 || r[feeCur] === r[cur], trade = { date: r[time], type: r[side], ...exanteAsset(r[id], r[isin]), qty: num(r[qty]), price: num(r[price]), currency: r[cur], fee: same && cost ? cost : '' };
    return same || !cost ? [trade] : [trade, { date: r[time], type: 'fee', price: -cost, currency: r[feeCur] }];
  }));
  const [op, when, sum, asset] = ['operation type', 'when', 'sum', 'asset'].map(n => at(n));
  if ([op, when, sum, asset].some(i => i < 0)) return null;
  // Transakcja to dwa wiersze z tą samą godziną: sztuki (asset = symbol) i pieniądze; prowizja jest trzecim.
  const out = [], divs = dividends(), legs = new Map();
  for (const [i, r] of rows.entries()) {
    const kind = (r[op] ?? '').toUpperCase(), amount = num(r[sum]), o = { at: i, date: r[when], currency: r[asset] };
    if (!amount) continue;
    if ((kind === 'TRADE' || kind === 'COMMISSION') && r[id] && !r[id].includes('/')) {
      const key = `${r[id]}|${r[when]}`, g = legs.get(key) ?? { r, units: [], money: [], fees: [] };
      legs.set(key, g);
      (kind === 'COMMISSION' ? g.fees : r[asset] === r[id] ? g.units : g.money).push({ amount, ...o });
    } else if (kind === 'DIVIDEND') divs.add({ ...o, ...exanteAsset(r[id], r[isin]) }, amount);
    else if (/TAX$/.test(kind) && r[id]?.includes('.')) divs.add({ ...o, ...exanteAsset(r[id], r[isin]) }, 0, -amount);
    else if (/^FUNDING|^SUBACCOUNT/.test(kind)) out.push({ ...o, type: amount < 0 ? 'withdrawal' : 'deposit', price: amount });
    else if (/INTEREST/.test(kind)) out.push({ ...o, type: 'interest', price: amount });
    else if (/COMMISSION|FEE|TAX$/.test(kind)) out.push({ ...o, type: 'fee', price: amount });
    else if (!/^AUTOCONVERSION|^TRADE/.test(kind)) out.push(skipped(r[when], `Exante ${kind}`, i));
  }
  for (const { r, units, money, fees } of legs.values()) {
    const whole = units.length > 0 && units.length === money.length;
    if (whole) units.forEach((u, i) => {
      const fee = fees[i]?.currency === money[i].currency ? Math.abs(fees[i].amount) : '';
      out.push({ at: u.at, date: r[when], type: u.amount > 0 ? 'BUY' : 'SELL', ...exanteAsset(r[id], r[isin]), qty: Math.abs(u.amount), price: round(Math.abs(money[i].amount / u.amount)), currency: money[i].currency, fee });
    });
    else out.push(skipped(r[when], 'Exante TRADE', fees[0]?.at ?? (units[0] ?? money[0]).at));
    fees.forEach((f, i) => { if (!whole || f.currency !== money[i]?.currency) out.push({ ...f, type: 'fee', price: f.amount }); });
  }
  return table([...out, ...divs.list()]);
}

// ── Interactive Brokers: raport Flex Query w CSV. Każda sekcja (transakcje, gotówka) ma własny nagłówek ──

export const isFlexHeader = cells => cells.includes('CurrencyPrimary') && (cells.includes('Buy/Sell') || cells.includes('Amount'));
export function flexRows(lines) {
  // Ta sama transakcja bywa w pliku jako wykonanie, zlecenie i partia: liczymy jeden poziom.
  const out = [], divs = dividends(), level = lines.some(l => l.includes('EXECUTION')) ? 'EXECUTION' : 'ORDER';
  let names = null;
  for (const [i, cells] of lines.entries()) {
    if (cells.includes('CurrencyPrimary')) { names = cells; continue; }
    if (!names) continue;
    const c = Object.fromEntries(names.map((n, i) => [n, cells[i] ?? ''])), currency = c.CurrencyPrimary, date = c.TradeDate || c.SettleDate || c['Date/Time'] || c.DateTime || c.ReportDate;
    const o = { at: i, date, symbol: (c.Symbol ?? '').replace(' ', '-'), name: c.Description, isin: c.ISIN, exchange: c.ListingExchange, currency };
    if (names.includes('Buy/Sell')) {
      if ((c.LevelOfDetail && c.LevelOfDetail !== level) || !c['Buy/Sell']) continue;
      if (c.AssetClass && c.AssetClass !== 'STK') { out.push(skipped(date, `Flex ${c.AssetClass}`, i)); continue; }
      const cost = -num(c.IBCommission) || 0, same = !c.IBCommissionCurrency || c.IBCommissionCurrency === currency;
      out.push({ ...o, type: c['Buy/Sell'], qty: Math.abs(num(c.Quantity)), price: num(c.TradePrice), fee: same && cost > 0 ? cost : '' });
      if (!same && cost) out.push({ at: i, date, type: 'fee', price: -cost, currency: c.IBCommissionCurrency });
      continue;
    }
    const amount = num(c.Amount), kind = c.Type ?? '';
    if (!amount) continue;
    const paid = { ...o, name: /^[^(]+/.exec(c.Description ?? '')?.[0].trim() };
    if (/dividend/i.test(kind)) divs.add(paid, amount);
    else if (/withholding/i.test(kind)) divs.add(paid, 0, -amount);
    else if (/deposit|withdraw/i.test(kind)) out.push({ at: i, date, type: amount < 0 ? 'withdrawal' : 'deposit', price: amount, currency });
    else if (/interest/i.test(kind)) out.push({ at: i, date, type: 'interest', price: amount, currency });
    else if (/fee|commission/i.test(kind)) out.push({ at: i, date, type: 'fee', price: amount, currency });
    else out.push(skipped(date, kind, i));
  }
  return table([...out, ...divs.list()]);
}

export const moreBrokerRows = (headers, rows) => degiroAccountRows(headers, rows) ?? etoroRows(headers, rows) ?? saxoRows(headers, rows) ?? exanteRows(headers, rows) ?? cashRows(headers, rows);
