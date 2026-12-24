// Import danych brokera (XTB): arkusze Closed Positions i Cash Operations
// (CSV lub XLSX) oraz podgląd zmian w portfelu. Wydzielone z
// BrokerImportModal, żeby dało się je przetestować.
//
// Kwoty w Cash Operations (kolumna Amount) są w walucie RACHUNKU, a cena
// w komentarzu („OPEN BUY 2 @ 180.00") w walucie instrumentu. Na rachunku
// złotówkowym zakup akcji z USA zdejmuje złotówki, dywidenda z USA wpływa
// w złotówkach, a podatek u źródła to osobny wiersz „Withholding tax".
import { readSheets, excelSerialToISO } from './spreadsheet.js';
import { localDate } from './localDate.js';
import { parseNumber } from './transactionsCsv.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

function detectSep(line) {
  let commas = 0, semis = 0, inQ = false;
  for (const ch of line) {
    if (ch === '"') inQ = !inQ;
    if (!inQ) { if (ch === ',') commas++; if (ch === ';') semis++; }
  }
  return semis > commas ? ';' : ',';
}

function splitRow(line, sep) {
  const cells = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { inQ = !inQ; continue; }
    if (ch === sep && !inQ) { cells.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

// Liczba z komórki: XLSX i CSV z kropką wprost, „61,24" z CSV zapisanego w polskim
// Excelu przez parseNumber (parseFloat urywał ją na przecinku: 2,5 szt. → 2).
export function num(cell) {
  const n = Number(cell);
  return cell !== '' && !isNaN(n) ? n : parseNumber(cell);
}

function parseDate(val) {
  if (!val) return null;
  if (typeof val === 'number') {
    const iso = excelSerialToISO(val);
    if (iso) return iso;
  }
  const str = String(val).trim();
  // col() stringifies numeric Excel serial dates — detect and parse them
  const serial = parseFloat(str);
  if (!isNaN(serial) && serial > 40000 && serial < 60000 && str === String(serial)) {
    const iso = excelSerialToISO(serial);
    if (iso) return iso;
  }
  // XTB exports DD/MM/YYYY or DD-MM-YYYY — reorder to ISO YYYY-MM-DD
  // (albo z kropkami, DD.MM.YYYY — wcześniej zapisywane dosłownie, a data
  // spoza ISO psuła sortowanie i filtry po dacie).
  const dmyMatch = str.match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})/);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  return str.slice(0, 10).replace(/\//g, '-');
}

// Godzina z „12.04.2024 13:01:45" (albo z daty Excela) — do sortowania.
function timeOf(val) {
  if (typeof val === 'number') return String(Math.round((val % 1) * 86400)).padStart(5, '0');
  const m = String(val ?? '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}:${m[3] ?? '00'}` : '';
}

// XTB oznacza giełdę kodem kraju, Yahoo — własnym sufiksem. Bez zamiany
// CSPX.UK czy MC.FR nie miały notowań i były wyceniane po cenie zakupu.
// .DE (Xetra) jest wspólne.
export const XTB_TO_YAHOO = {
  PL: 'WA', UK: 'L', FR: 'PA', NL: 'AS', ES: 'MC', IT: 'MI', BE: 'BR', PT: 'LS',
  DK: 'CO', SE: 'ST', NO: 'OL', FI: 'HE', CH: 'SW', AT: 'VI', CZ: 'PR',
};

// Wyjątki, gdzie kod kraju nie wystarcza. Samsung (GDR) w Londynie jest
// notowany w segmencie IOB — Yahoo ma go pod .IL (w USD); pod .L zostały
// tylko notowania sprzed 2022 r.
const XTB_OVERRIDES = { 'SMSN.UK': 'SMSN.IL', 'SMSN.L': 'SMSN.IL' };

export function normalizeSymbol(sym) {
  const s = String(sym);
  const override = XTB_OVERRIDES[s.toUpperCase()];
  if (override) return override;
  if (/\.US$/i.test(s)) return s.slice(0, -3);
  const m = s.match(/^(.+)\.([A-Z]{2})$/i);
  const yahoo = m && XTB_TO_YAHOO[m[2].toUpperCase()];
  return yahoo ? `${m[1]}.${yahoo}` : s;
}

// Podpowiedź poprawnego tickera Yahoo dla pozycji bez (aktualnych) notowań:
// sufiks XTB → Yahoo, a dla Londynu bez notowań — segment IOB (.IL), gdzie
// są GDR-y spółek spoza Wielkiej Brytanii.
export function suggestYahooSymbol(sym) {
  const n = normalizeSymbol(sym);
  if (n !== sym) return n;
  return /\.L$/i.test(sym) ? sym.replace(/\.L$/i, '.IL') : sym;
}

// Waluta po sufiksie (po zamianie na Yahoo). Na giełdzie w Londynie część
// instrumentów (np. ETF-y CSPX, VWRA) notowana jest w USD — tego sufiks nie
// mówi; aplikacja porównuje potem z walutą notowania z Yahoo i podpowiada zmianę.
const CURRENCY_BY_SUFFIX = {
  WA: 'PLN', L: 'GBP', IL: 'USD', DE: 'EUR', PA: 'EUR', AS: 'EUR', MC: 'EUR', MI: 'EUR', BR: 'EUR',
  LS: 'EUR', HE: 'EUR', VI: 'EUR', CO: 'DKK', ST: 'SEK', OL: 'NOK', SW: 'CHF', PR: 'CZK',
};
export function brokerCurrency(sym) {
  const m = normalizeSymbol(String(sym).toUpperCase()).match(/\.([A-Z]+)$/);
  return (m && CURRENCY_BY_SUFFIX[m[1]]) || 'USD';
}

function genId() { return Math.random().toString(36).slice(2, 10); }

// Ułamki akcji (0.1 + 0.2 − 0.3) zostawiają po pełnej sprzedaży okruch
// rzędu 1e-16 — pozycja „0.0000 szt.” nie znikała. XTB podaje ilości do
// 4 miejsc po przecinku, więc wszystko poniżej to zero.
export const QTY_EPS = 1e-6;

// Typ wiersza Cash Operations → rodzaj operacji. Nazwy z eksportu xStation:
// starsze „Stock purchase / Stock sale", nowsze „Stocks/ETF purchase / sale",
// „Dividend" (dawniej „DIVIDENT"), „Withholding tax", „Free funds interests"
// (+ „… tax"), „SEC fee", „Swap", „Commission", „Profit/Loss (FX/CFD)",
// „Deposit", „Withdrawal", „Transfer". Null — nierozpoznany, pomijany.
export function cashKind(opType, amount = 0) {
  const t = String(opType).toLowerCase();
  if (t.includes('withholding')) return 'wht';
  if (t.includes('interest')) return t.includes('tax') ? 'tax' : 'interest';
  if (t.includes('dividend') || t.includes('divident') || t.includes('spin off')) return amount < 0 ? 'fee' : 'DIV';
  if (t.includes('purchase') || t.includes('buy')) return 'BUY';
  if (t.includes('sale') || t.includes('sell')) return 'SELL';
  if (t.includes('deposit') || t.includes('withdrawal') || t.includes('transfer')) return 'deposit';
  if (t.includes('fee') || t.includes('commission') || t.includes('swap') || t.includes('stamp') || t.includes('tax')) return 'fee';
  // „Close trade” — rozliczenie zamknięcia pozycji CFD (zysk/strata na gotówce).
  if (t.includes('profit/loss') || t.includes('close trade')) return 'cfd';
  // „Correction” — korekta księgowa XTB (plus albo minus na gotówce).
  if (t.includes('correction') || t.includes('adjustment')) return 'correction';
  return null;
}

// ── Core parser ───────────────────────────────────────────────────────────────

// accountCurrency — waluta rachunku (portfela docelowego) dla wpłat i wypłat,
// które nie mają symbolu. Wcześniej trafiały zawsze do USD, więc 5000 zł
// wpłaty na rachunek złotówkowy liczyło się jak 5000 $.
export function parseBrokerRows(rows, accountCurrency) {
  // Nagłówek szukamy po treści (kolumna „type" i „amount" albo „volume"):
  // eksport XLSX ma nad tabelą dane rachunku, CSV z xStation zaczyna się
  // od razu od nagłówka, a CSV traci puste wiersze przy wczytaniu.
  const lower = row => (row ?? []).map(h => String(h ?? '').toLowerCase().trim());
  const headerIdx = rows.findIndex((row, i) => i < 30 && lower(row).includes('type')
    && (lower(row).includes('amount') || lower(row).includes('volume')));
  if (headerIdx < 0 || rows.length < headerIdx + 2) return { type: 'unknown', transactions: [], errors: [], error: 'bi_too_few_rows' };
  const headers = lower(rows[headerIdx]);

  // Rodzaj arkusza po kolumnach, a napis nad tabelą („Closed positions",
  // „CASH OPERATION HISTORY") tylko pomocniczo — CSV często go nie ma.
  const above = rows.slice(0, headerIdx).flat().map(c => String(c ?? '').toLowerCase()).join(' ');
  const isCashOperations  = headers.includes('amount') && (headers.includes('comment') || above.includes('cash'));
  const isClosedPositions = !isCashOperations && (headers.includes('close price') || above.includes('closed'));
  // Open Positions to stan, nie historia — importuje go „Import z pliku” w Portfelu.
  if (!isCashOperations && !isClosedPositions && (headers.includes('current price') || above.includes('open position'))) {
    return { type: 'open_positions', transactions: [], errors: [] };
  }

  function col(row, name) {
    const idx = headers.indexOf(name.toLowerCase());
    return idx >= 0 ? String(row[idx] ?? '').trim() : '';
  }
  function colRaw(row, name) {
    const idx = headers.indexOf(name.toLowerCase());
    return idx >= 0 ? row[idx] : undefined;
  }

  const transactions = [];
  const errors = [];
  const seen = new Set();
  const wht = [];
  const skipped = new Map();   // nierozpoznane typy operacji → liczba wierszy

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !row.some(c => c != null && c !== '')) continue;

    if (isClosedPositions) {
      const ticker     = col(row, 'ticker') || col(row, 'instrument') || col(row, 'symbol');
      const type       = col(row, 'type').toUpperCase();
      const qty        = num(col(row, 'volume'));
      const openPrice  = num(col(row, 'open price'));
      const closePrice = num(col(row, 'close price'));
      const openDate   = parseDate(colRaw(row, 'open time (utc)') ?? colRaw(row, 'open time'));
      const closeDate  = parseDate(colRaw(row, 'close time (utc)') ?? colRaw(row, 'close time'));
      const pl         = num(col(row, 'profit/loss') || col(row, 'gross p/l')) || 0;
      const positionId = col(row, 'position id') || col(row, 'position');

      if (!ticker || isNaN(qty) || isNaN(openPrice)) { errors.push(i + 1); continue; }

      const currency = brokerCurrency(ticker);

      const normalizedTicker = normalizeSymbol(ticker.toUpperCase());
      transactions.push({ id: genId(), type: type === 'SELL' ? 'SELL' : 'BUY', symbol: normalizedTicker, qty, price: openPrice, currency, date: openDate || closeDate || localDate(), note: 'Import brokera', brokerPositionId: positionId || undefined, fromClosedPosition: true });

      if (!isNaN(closePrice) && closeDate) {
        transactions.push({ id: genId(), type: type === 'SELL' ? 'BUY' : 'SELL', symbol: normalizedTicker, qty, price: closePrice, currency, date: closeDate, note: `Import brokera | P&L: ${pl >= 0 ? '+' : ''}${pl.toFixed(2)} ${currency}`, // Eksport XTB z xStation nie ma kolumny z numerem pozycji — wtedy bez
        // identyfikatora (wcześniej każde zamknięcie dostawało „_close” i po
        // pierwszym imporcie wszystkie następne były uznawane za duplikaty).
        brokerPositionId: positionId ? positionId + '_close' : undefined, fromClosedPosition: true });
      }

    } else if (isCashOperations) {
      // Support both column name variants from different broker exports
      const timeStr    = col(row, 'time') || col(row, 'date');
      const opType     = col(row, 'type').toLowerCase();
      const amount     = num(col(row, 'amount'));
      const comment    = col(row, 'comment') || col(row, 'details');
      // Część eksportów ma kolumnę „Symbol" — wcześniej czytane były tylko
      // „Ticker" i „Instrument", więc symbol zgadywano z komentarza.
      const ticker     = col(row, 'ticker') || col(row, 'symbol');
      const instrument = col(row, 'instrument');
      const positionId = col(row, 'id') || col(row, 'position id');

      if (!timeStr || isNaN(amount)) continue;
      // Ten sam wiersz (ID + typ + kwota) bywa w eksporcie dwa razy.
      const rowKey = `${positionId}|${opType}|${amount}`;
      if (positionId && seen.has(rowKey)) continue;
      seen.add(rowKey);

      const kind = cashKind(opType, amount);
      if (!kind) { skipped.set(opType, (skipped.get(opType) ?? 0) + 1); continue; }
      const date = parseDate(timeStr) || localDate();
      const at = `${date} ${timeOf(timeStr)}`;

      // Podatek u źródła — dopinany do swojej dywidendy po pętli.
      if (kind === 'wht') { wht.push({ id: Number(positionId), symbol: ticker || instrument, time: timeStr, amount, date, comment }); continue; }

      // Odsetki, opłaty, podatek od odsetek, wynik CFD, przelew: tylko gotówka
      // rachunku. `kind` odróżnia je od wpłat (np. limit IKE liczy same wpłaty).
      if (kind !== 'BUY' && kind !== 'SELL' && kind !== 'DIV') {
        transactions.push({
          _at: at, id: genId(), type: 'CASH', symbol: '', qty: null, price: amount,
          currency: accountCurrency || brokerCurrency(ticker || instrument || ''),
          date, note: comment || opType, brokerPositionId: positionId || undefined,
          ...(kind !== 'deposit' ? { kind } : {}),
        });
        continue;
      }
      const txType = kind;

      // Symbol: prefer Ticker column, fall back to Instrument, then parse from comment
      let symbol = ticker || instrument || '';
      if (!symbol) {
        // Słowa z komentarza „OPEN BUY 3 @ …" to nie tickery.
        const m = [...comment.matchAll(/\b([A-Z0-9]{1,6}(\.[A-Z]{2})?)\b/g)]
          .find(x => !/^(OPEN|CLOSE|BUY|SELL|\d+)$/.test(x[1]));
        symbol = m?.[1] || 'UNKNOWN';
      }

      // Extract qty and price from comment: "OPEN BUY 3 @ 102.20" or "OPEN SELL 5 @ 99.50"
      let qty = null;
      let price = Math.abs(amount);
      // "CLOSE BUY 2/6 @ 30.220" — the /6 denominator is optional.
      // Eksport xStation wstawia ticker: "OPEN BUY CRWV.US 0.5 @ 49.82".
      const commentMatch = comment.match(/(?:BUY|SELL)\s+(?:[A-Z0-9][A-Z0-9.-]*[A-Z][A-Z0-9.-]*\s+)?(\d*[.,]?\d+)(?:\/[\d.,]+)?\s*@\s*(\d*[.,]?\d+)/i);
      if (commentMatch) {
        qty   = num(commentMatch[1]);
        price = num(commentMatch[2]);
      }

      const normalizedCashSym = normalizeSymbol(symbol.toUpperCase());
      const isDivType  = txType === 'DIV';
      const hasQtyPrice = qty != null && !isNaN(qty) && qty > 0;
      // Waluta rachunku dla kwot z kolumny Amount; bez niej — po sufiksie.
      const cashCurrency = accountCurrency || brokerCurrency(normalizedCashSym);

      // Semantyka pól per typ:
      // - DIV : qty=null, price = kwota brutto w walucie rachunku, tax = podatek u źródła
      // - BUY/SELL: qty i price z komentarza "BUY x @ y" (waluta instrumentu);
      //   gotówka zmienia się o cashAmount (Amount, waluta rachunku).
      //   Bez rozpoznanego "x @ y" — skipCashAdjust, żeby nie liczyć śmieciowej pary.
      transactions.push({
        _at: at,
        id: genId(),
        type: txType,
        symbol: normalizedCashSym,
        qty: isDivType ? null : (hasQtyPrice ? qty : Math.abs(amount)),
        price: isDivType ? Math.abs(amount) : price,
        currency: isDivType ? cashCurrency : brokerCurrency(normalizedCashSym),
        date,
        note: comment || opType,
        brokerPositionId: positionId || undefined,
        ...(isDivType ? { _time: timeStr, _id: Number(positionId) } : {}),
        ...(!isDivType && hasQtyPrice ? { cashAmount: amount, cashCurrency } : {}),
        ...((!isDivType && !hasQtyPrice) ? { skipCashAdjust: true } : {}),
      });
    }
  }

  // Podatek u źródła do dywidendy: XTB daje mu kolejne ID (dywidenda + 1),
  // awaryjnie — ten sam symbol i ta sama chwila. Bez pary zostaje jako
  // ruch gotówki, żeby saldo się zgadzało.
  for (const w of wht) {
    const divs = transactions.filter(t => t.type === 'DIV');
    const div = divs.find(d => d._id && d._id === w.id - 1 && d.symbol === normalizeSymbol(String(w.symbol).toUpperCase()))
      ?? divs.find(d => d._time === w.time && d.symbol === normalizeSymbol(String(w.symbol).toUpperCase()) && d.tax == null);
    if (div) div.tax = Math.max(0, +((div.tax ?? 0) - w.amount).toFixed(2));
    else transactions.push({ id: genId(), type: 'CASH', symbol: '', qty: null, price: w.amount, currency: accountCurrency || brokerCurrency(w.symbol), date: w.date, note: w.comment, kind: 'tax' });
  }
  // XTB wypisuje operacje od najnowszej, a zapis importu sortuje tylko po
  // dacie (stabilnie) — kupno i sprzedaż z jednego dnia szły w odwrotnej
  // kolejności i sprzedana pozycja zostawała w portfelu. Porządek
  // chronologiczny z godziną.
  if (isCashOperations) transactions.sort((a, b) => (a._at ?? '').localeCompare(b._at ?? ''));
  for (const t of transactions) { delete t._time; delete t._id; delete t._at; }

  return { type: isClosedPositions ? 'closed_positions' : isCashOperations ? 'cash_operations' : 'unknown', transactions, errors, skipped: [...skipped].map(([type, n]) => ({ type, n })) };
}

export function parseBrokerCsv(text, accountCurrency) {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
  // Separator z wiersza nagłówka — komentarze wpłat zawierają przecinki.
  const header = lines.slice(0, 30).find(l => /type/i.test(l) && /amount|volume/i.test(l));
  if (!header) return { type: 'unknown', transactions: [], error: 'bi_too_few_rows' };
  const sep = detectSep(header);
  const rows = lines.map(l => splitRow(l, sep));
  return parseBrokerRows(rows, accountCurrency);
}

export async function parseBrokerXlsx(file, accountCurrency) {
  const allResults = [];
  for (const { name: sheetName, rows } of await readSheets(file)) {
    if (rows.length < 2) continue;
    const result = parseBrokerRows(rows, accountCurrency);
    if (result.type !== 'unknown' || result.transactions.length > 0) {
      allResults.push({ sheetName, ...result });
    }
  }
  if (!allResults.length) return [{ type: 'unknown', transactions: [], errors: [], error: 'bi_no_data_sheets' }];
  return allResults;
}

// ── Portfolio preview ─────────────────────────────────────────────────────────

export function computePortfolioPreview(txs, holdings, cash) {
  function baseSymbol(sym) {
    return String(sym).replace(/\.(WA|PL|US|UK|DE|FR|NL|IT|ES|SE|DK|NO|FI|BE|AT|CH)$/i, '').toUpperCase();
  }
  let h = holdings.map(x => ({ ...x }));
  let c = { ...cash };
  const sorted = [...txs].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const affectsCash = tx => !tx.fromClosedPosition && !tx.skipCashAdjust && !tx.fromSnapshot;
  for (const tx of sorted) {
    const cur = tx.currency || 'PLN';

    if (tx.type === 'CASH') {
      c[cur] = (c[cur] ?? 0) + (Number(tx.price) || 0);
      continue;
    }
    if (tx.type === 'DIV') {
      c[cur] = (c[cur] ?? 0) + Math.abs(Number(tx.price) || 0) - (Number(tx.tax) || 0);
      continue;
    }
    if (!tx.qty || tx.qty <= 0) continue;

    const base = baseSymbol(tx.symbol);
    const idx = h.findIndex(x => x.symbol === tx.symbol || normalizeSymbol(x.symbol) === normalizeSymbol(tx.symbol) || baseSymbol(x.symbol) === base);
    if (tx.type === 'BUY') {
      if (idx >= 0 && !tx.fromClosedPosition) {
        const old = h[idx];
        const qty = old.qty + tx.qty;
        h[idx] = { ...old, qty, avgPrice: (old.qty * old.avgPrice + tx.qty * tx.price) / qty };
      } else if (idx < 0) {
        h.push({ symbol: tx.symbol, qty: tx.qty, avgPrice: tx.price, currency: cur });
      }
      if (affectsCash(tx)) {
        if (tx.cashAmount != null) c[tx.cashCurrency] = (c[tx.cashCurrency] ?? 0) + tx.cashAmount;
        else c[cur] = (c[cur] ?? 0) - tx.qty * tx.price;
      }
    } else if (tx.type === 'SELL') {
      if (idx >= 0) {
        const qty = h[idx].qty - tx.qty;
        if (qty <= QTY_EPS) h.splice(idx, 1); else h[idx] = { ...h[idx], qty };
      }
      if (affectsCash(tx)) {
        if (tx.cashAmount != null) c[tx.cashCurrency] = (c[tx.cashCurrency] ?? 0) + tx.cashAmount;
        else c[cur] = (c[cur] ?? 0) + tx.qty * tx.price;
      }
    }
  }
  const oldMap = Object.fromEntries(holdings.map(x => [x.symbol, x]));
  const newMap = Object.fromEntries(h.map(x => [x.symbol, x]));
  const cashAdded = {};
  const cashRemoved = {};
  for (const [cur, val] of Object.entries(c)) {
    const diff = val - (cash[cur] ?? 0);
    if (diff > 0.01) cashAdded[cur] = diff;
    else if (diff < -0.01) cashRemoved[cur] = -diff;
  }
  return {
    added:    h.filter(x => !oldMap[x.symbol]),
    removed:  holdings.filter(x => !newMap[x.symbol]),
    modified: h.filter(x => oldMap[x.symbol] && Math.abs(x.qty - oldMap[x.symbol].qty) > 0.001)
               .map(x => ({ ...x, oldQty: oldMap[x.symbol].qty })),
    cashAdded,
    cashRemoved,
    // Stan po imporcie — do porównania z Open Positions z XTB.
    holdings: h,
  };
}
