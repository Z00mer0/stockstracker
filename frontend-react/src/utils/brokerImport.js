// Import danych brokera (XTB): arkusze Closed Positions i Cash Operations
// (CSV lub XLSX). Co z tego wynika dla portfela, liczy importApply.js.
//
// Kwoty w Cash Operations (kolumna Amount) są w walucie RACHUNKU, a cena
// w komentarzu („OPEN BUY 2 @ 180.00") w walucie instrumentu. Na rachunku
// złotówkowym zakup akcji z USA zdejmuje złotówki, dywidenda z USA wpływa
// w złotówkach, a podatek u źródła to osobny wiersz „Withholding tax".
import { excelSerialToISO } from './spreadsheet.js';
import { localDate } from './localDate.js';
import { parseNumber } from './transactionsCsv.js';
import { cleanNote } from './importNote.js';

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
// tylko notowania sprzed 2022 r. CCC od 19.02.2026 to na GPW Modivo (MDV),
// a XTB zostało przy starym tickerze. Santander Polska od 27.04.2026 to Erste Bank Polska (EBP).
const XTB_OVERRIDES = { 'SMSN.UK': 'SMSN.IL', 'SMSN.L': 'SMSN.IL', 'CCC.PL': 'MDV.WA', 'CCC.WA': 'MDV.WA', 'SPL.PL': 'EBP.WA', 'SPL.WA': 'EBP.WA' };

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
  // „Option bto raw premium”, „Rollover”: gotówka jak przy CFD, a nie zakup akcji.
  if (t.includes('swap') || t.includes('rollover') || t.includes('raw premium')) return 'cfd';
  if (t.includes('fee') || t.includes('commission') || t.includes('stamp') || t.includes('tax')) return 'fee';
  // „Close trade” — rozliczenie zamknięcia pozycji CFD (zysk/strata na gotówce).
  if (t.includes('profit/loss') || t.includes('close trade')) return 'cfd';
  // „Correction” — korekta księgowa XTB (plus albo minus na gotówce).
  if (t.includes('correction') || t.includes('adjustment')) return 'correction';
  // „Fractional shares” — gotówka za ułamki akcji przy splicie (importApply.js: payoutSales).
  if (t.includes('fractional')) return 'correction';
  // Eksport z platformy ustawionej na polski.
  if (/podatek (u źródła|od dywidend)/.test(t)) return 'wht';
  if (t.includes('odset')) return t.includes('podatek') ? 'tax' : 'interest';
  if (t.includes('dywidend')) return amount < 0 ? 'fee' : 'DIV';
  if (/zakup|kupno/.test(t)) return 'BUY';
  if (t.includes('sprzeda')) return 'SELL';
  if (/wpłat|wypłat|przelew|depozyt/.test(t)) return 'deposit';
  if (/opłat|prowizj|podatek/.test(t)) return 'fee';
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
  const wht = [], undo = [];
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

      if (!type && isNaN(qty) && isNaN(openPrice)) continue;      // wiersz „Profit/loss” z sumą
      if (!ticker || isNaN(qty) || isNaN(openPrice)) { errors.push(i + 1); continue; }

      const symbol = normalizeSymbol(ticker.toUpperCase());
      const base = { symbol, qty, fromClosedPosition: true, ...(positionId ? { position: positionId } : {}) };
      // CFD: kurs indeksu razy ułamek kontraktu to nie kwota — wynik bierzemy wprost z XTB (waluta rachunku).
      if (headers.includes('category') ? /^(CFD|OPT)/i.test(col(row, 'category')) : !ticker.includes('.')) {
        if (isNaN(closePrice) || !closeDate) continue;
        const cfd = { ...base, kind: 'cfd', currency: accountCurrency || 'USD', note: 'CFD' };
        transactions.push({ ...cfd, id: genId(), type: 'BUY', price: openPrice, date: openDate || closeDate, brokerPositionId: positionId || undefined },
          { ...cfd, id: genId(), type: 'SELL', price: closePrice, date: closeDate, overridePL: pl, brokerPositionId: positionId ? positionId + '_close' : undefined });
        continue;
      }
      const currency = brokerCurrency(ticker);
      transactions.push({ ...base, id: genId(), type: type === 'SELL' ? 'SELL' : 'BUY', price: openPrice, currency, date: openDate || closeDate || localDate(), note: 'Import brokera', brokerPositionId: positionId || undefined, ...(closeDate ? { unitsDate: closeDate } : {}) });

      if (!isNaN(closePrice) && closeDate) {
        // Eksport XTB z xStation bywa bez kolumny z numerem pozycji — wtedy bez
        // identyfikatora (wcześniej każde zamknięcie dostawało „_close” i po
        // pierwszym imporcie wszystkie następne były uznawane za duplikaty).
        transactions.push({ ...base, id: genId(), type: type === 'SELL' ? 'BUY' : 'SELL', price: closePrice, currency, date: closeDate, note: `Import brokera | P&L: ${pl >= 0 ? '+' : ''}${pl.toFixed(2)} ${currency}`, brokerPositionId: positionId ? positionId + '_close' : undefined,
          // Przeksięgowanie przy podziale akcji, a nie sprzedaż (importApply.js: rebooked).
          ...(positionId && /transfer out/i.test(col(row, 'comment')) ? { transferOut: true } : {}) });
      }

    } else if (isCashOperations) {
      // Support both column name variants from different broker exports
      const timeStr    = col(row, 'time') || col(row, 'date');
      const opType     = col(row, 'type').toLowerCase();
      const amount     = num(col(row, 'amount'));
      const comment    = col(row, 'comment') || col(row, 'details');
      const label      = col(row, 'type');
      // Część eksportów ma kolumnę „Symbol" — wcześniej czytane były tylko
      // „Ticker" i „Instrument", więc symbol zgadywano z komentarza.
      const ticker     = col(row, 'ticker') || col(row, 'symbol');
      const instrument = col(row, 'instrument');
      const positionId = col(row, 'id') || col(row, 'position id');
      const position = headers.includes('id') ? col(row, 'position id') : '';      // wspólny z arkuszami pozycji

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
      // Cofnięta wypłata („corr … from 2026-04-08”): znosi tamtą dywidendę i jej podatek, a nie jest opłatą.
      const undone = comment.match(/^corr\b.*\bfrom (\d{4}-\d{2}-\d{2})/i)?.[1];
      if (undone && (kind === 'wht' ? amount > 0 : amount < 0 && /divid|dywid/.test(opType))) {
        undo.push({ tax: kind === 'wht', symbol: normalizeSymbol((ticker || instrument).toUpperCase()), day: undone, amount: Math.abs(amount), date, note: cleanNote(comment) || label, id: positionId, at });
        continue;
      }
      if (kind === 'wht') { wht.push({ id: Number(positionId), symbol: ticker || instrument, time: timeStr, amount, date, note: cleanNote(comment) || label }); continue; }

      // Odsetki, opłaty, podatek od odsetek, wynik CFD, przelew: tylko gotówka
      // rachunku. `kind` odróżnia je od wpłat (np. limit IKE liczy same wpłaty).
      if (kind !== 'BUY' && kind !== 'SELL' && kind !== 'DIV') {
        transactions.push({
          _at: at, id: genId(), type: 'CASH', symbol: '', qty: null, price: amount,
          currency: accountCurrency || brokerCurrency(ticker || instrument || ''),
          // Komentarz wpłat, wypłat i przelewów to numery kont, a bywa i nazwisko: zostaje sama nazwa operacji.
          date, note: (['interest', 'tax', 'fee'].includes(kind) && cleanNote(comment)) || label, brokerPositionId: positionId || undefined,
          ...(position && opType.includes('fractional') ? { payout: position } : {}),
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
        note: cleanNote(comment) || label,
        brokerPositionId: positionId || undefined,
        ...(!isDivType && position ? { position } : {}),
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
    else transactions.push({ id: genId(), type: 'CASH', symbol: '', qty: null, price: w.amount, currency: accountCurrency || brokerCurrency(w.symbol), date: w.date, note: w.note, kind: 'tax' });
  }
  const near = (a, b) => Math.abs(a - b) < 0.005;
  const cancelled = new Set();
  for (const u of undo.sort((a, b) => a.tax - b.tax)) {
    const div = transactions.find(t => t.type === 'DIV' && t.symbol === u.symbol && t.date === u.day && (u.tax ? near(t.tax ?? 0, u.amount) : near(t.price, u.amount) && !cancelled.has(t)));
    if (div && u.tax) div.tax = 0;
    else if (div) cancelled.add(div);
    else transactions.push({ _at: u.at, id: genId(), type: 'CASH', symbol: '', qty: null, price: u.tax ? u.amount : -u.amount, currency: accountCurrency || brokerCurrency(u.symbol), date: u.date, note: u.note, kind: u.tax ? 'tax' : 'fee', brokerPositionId: u.id || undefined });
  }
  for (const d of cancelled) {
    if (d.tax > 0) Object.assign(d, { type: 'CASH', kind: 'tax', symbol: '', price: -d.tax, tax: undefined });      // samego podatku nie oddano
    else transactions.splice(transactions.indexOf(d), 1);
  }
  // XTB wypisuje operacje od najnowszej, a zapis importu sortuje tylko po
  // dacie (stabilnie) — kupno i sprzedaż z jednego dnia szły w odwrotnej
  // kolejności i sprzedana pozycja zostawała w portfelu. Porządek
  // chronologiczny z godziną.
  if (isCashOperations) transactions.sort((a, b) => (a._at ?? '').localeCompare(b._at ?? ''));
  for (const t of transactions) { delete t._time; delete t._id; delete t._at; }

  return { type: isClosedPositions ? 'closed_positions' : isCashOperations ? 'cash_operations' : 'unknown', transactions, errors, skipped: [...skipped].map(([type, n]) => ({ type, n })) };
}

// Plik CSV z XTB → tablica wierszy albo null, gdy nie ma takiego nagłówka.
export function brokerCsvRows(text) {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
  // Separator z wiersza nagłówka — komentarze wpłat zawierają przecinki.
  const header = lines.slice(0, 30).find(l => /type/i.test(l) && /amount|volume/i.test(l));
  if (!header) return null;
  const sep = detectSep(header);
  return lines.map(l => splitRow(l, sep));
}
