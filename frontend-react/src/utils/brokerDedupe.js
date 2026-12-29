// Deduplikacja transakcji z importu brokera.
//
// Dwie osobne klasy problemów:
//
// 1. WEWNĄTRZ arkusza: kilka identycznych transakcji jednego dnia po tej
//    samej cenie (np. trzykrotne "CLOSE BUY 1/3 @ 34.91") to NIE duplikaty.
//    Dlatego klucz zawiera ilość, a porównania są multisetowe (liczą
//    wystąpienia zamiast pamiętać "czy klucz już był").
//
// 2. MIĘDZY arkuszami: Closed Positions i Cash Operations opisują te same
//    transakcje, ale inaczej zapisane — arkusz zamkniętych AGREGUJE
//    (jeden wiersz "volume 3"), gotówkowy ma trzy osobne wiersze po 1 szt.
//    Ścisłe porównanie kluczy tego nie scali, więc Cash Operations jest
//    źródłem prawdy: wiersz z Closed Positions odpada, jeśli jego ilość
//    mieści się w puli gotówkowej po (symbol, typ, data, cena). Zostają
//    tylko niepokryte (np. otwarcie pozycji sprzed okna eksportu).

import { normalizeSymbol } from './brokerImport.js';

export function txKey(tx) {
  const qty = tx.qty == null ? '' : Number(tx.qty).toFixed(4);
  return `${coarseKey(tx)}_${qty}`;
}

// Klucz bez ilości — do dopasowywania zagregowanych wierszy między arkuszami.
export function coarseKey(tx) {
  const price = Number(tx.price);
  // Symbol po zamianie XTB → Yahoo: wcześniejszy import zapisał CSPX.UK,
  // nowy daje CSPX.L — to te same transakcje.
  return `${normalizeSymbol(tx.symbol ?? '')}_${tx.date}_${tx.type}_${isNaN(price) ? '' : price.toFixed(4)}`;
}

// Scala wiele arkuszy TEGO SAMEGO rodzaju: dla każdego klucza bierze
// maksymalną liczbę wystąpień z pojedynczego arkusza (nie sumę), więc ten
// sam plik wgrany dwa razy się nie dubluje, a powtórzone legalne
// transakcje w jednym arkuszu zostają.
function multisetMax(sheets) {
  const target = new Map();
  for (const txs of sheets) {
    const counts = new Map();
    for (const tx of txs) {
      const k = txKey(tx);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    for (const [k, c] of counts) {
      target.set(k, Math.max(target.get(k) ?? 0, c));
    }
  }
  const used = new Map();
  const out = [];
  for (const txs of sheets) {
    for (const tx of txs) {
      const k = txKey(tx);
      const u = used.get(k) ?? 0;
      if (u < (target.get(k) ?? 0)) {
        used.set(k, u + 1);
        out.push(tx);
      }
    }
  }
  return out;
}

// Scala transakcje z wielu plików/arkuszy jednej partii.
export function dedupeBatch(perSheetTransactions) {
  const cashSheets = [];
  const closedSheets = [];
  for (const txs of perSheetTransactions) {
    const cash = txs.filter(t => !t.fromClosedPosition);
    const closed = txs.filter(t => t.fromClosedPosition);
    if (cash.length) cashSheets.push(cash);
    if (closed.length) closedSheets.push(closed);
  }

  const cash = multisetMax(cashSheets);
  const closed = multisetMax(closedSheets);
  if (!closed.length) return cash;

  // Pula pokrycia z operacji gotówkowych: (symbol, typ, data, cena) → suma szt.
  const pool = new Map();
  for (const tx of cash) {
    if ((tx.type !== 'BUY' && tx.type !== 'SELL') || !tx.qty) continue;
    const k = coarseKey(tx);
    pool.set(k, (pool.get(k) ?? 0) + Number(tx.qty));
  }

  const out = [...cash];
  // Numer pozycji XTB łączy arkusze bez zgadywania: zakup po 91,08 o tej samej godzinie może
  // dotyczyć pięciu pozycji, a po splicie cena i ilość w arkuszach się różnią.
  const linked = type => new Set(cash.filter(t => t.type === type && t.position).map(t => t.position));
  const opened = linked('BUY'), sold = linked('SELL');
  for (const tx of closed) {
    if (tx.position && (opened.size || sold.size)) {
      if (!(tx.type === 'BUY' ? opened : sold).has(tx.position)) out.push(tx);
      continue;
    }
    const q = Number(tx.qty) || 0;
    const k = coarseKey(tx);
    const avail = pool.get(k) ?? 0;
    if (q > 0 && avail >= q - 1e-9) {
      pool.set(k, avail - q); // pokryte przez operacje gotówkowe → duplikat
    } else {
      out.push(tx); // niepokryte (np. otwarcie sprzed okna eksportu) → zostaje
    }
  }
  return out;
}

// Zakup sprzed okresu z pliku, znany z arkusza pozycji XTB (importApply.js: openingBuys, lotTx).
export const isOpeningBuy = t => t.type === 'BUY' && !!t.skipCashAdjust && !!t.position;
// Pozycje, których prawdziwy zakup (z gotówki) jest na liście.
export const cashBuyPositions = txs => new Set(txs.filter(t => t.type === 'BUY' && t.position && !t.fromClosedPosition && !t.skipCashAdjust).map(t => t.position));
const partKey = t => `${t.position}|${t.closedOn ?? t.unitsDate ?? ''}|${(t.qty * t.price).toFixed(1)}`;

// Odfiltrowuje transakcje już zaimportowane wcześniej.
// Multiset difference: jeśli w historii są 2 wystąpienia klucza, pomijamy
// dokładnie 2 z partii — trzecie identyczne przechodzi jako nowe.
export function dedupeAgainstExisting(txs, existingTransactions) {
  const existingIds = new Set(
    existingTransactions.map(t => t.brokerPositionId).filter(Boolean)
  );
  const existingCounts = new Map();
  // Coverage pool from existing CASH transactions: (symbol, type, date, price) → total qty.
  // Used to reconcile a new AGGREGATED closed-position row against per-fill cash rows
  // already in history (import Cash Ops one session, Closed Positions the next).
  const cashPool = new Map();
  // Partia znana dotąd tylko z arkusza pozycji ustępuje prawdziwemu zakupowi z gotówki (planImport ją zastąpi).
  const cashBuys = cashBuyPositions(txs), bought = cashBuyPositions(existingTransactions), parts = new Map();
  for (const t of existingTransactions) {
    if (isOpeningBuy(t)) {
      parts.set(partKey(t), (parts.get(partKey(t)) ?? 0) + 1);
      if (cashBuys.has(t.position)) continue;
    }
    const k = txKey(t);
    existingCounts.set(k, (existingCounts.get(k) ?? 0) + 1);
    if (!t.fromClosedPosition && (t.type === 'BUY' || t.type === 'SELL') && t.qty > 0) {
      const ck = coarseKey(t);
      cashPool.set(ck, (cashPool.get(ck) ?? 0) + Number(t.qty));
    }
  }
  const usedCount = new Map();
  const usedPool  = new Map();
  // Ticker poprawiony po imporcie (w portfelu jest VUAA.DE, w pliku nadal VUAA): ta sama
  // data, ilość i cena pod symbolem, którego w tym portfelu jeszcze nie ma.
  const known = new Set(existingTransactions.map(t => normalizeSymbol(t.symbol ?? '')));
  const anySymbol = t => (t.symbol && t.qty > 0 ? txKey({ ...t, symbol: '*' }) : null);
  const renamed = new Map();
  const incoming = new Set(txs.map(t => normalizeSymbol(t.symbol ?? '')));
  for (const t of existingTransactions) {
    const k = anySymbol(t);
    if (k && !incoming.has(normalizeSymbol(t.symbol))) renamed.set(k, (renamed.get(k) ?? 0) + 1);
  }
  const splits = existingTransactions.filter(t => t.type === 'SPLIT');
  return txs.filter(tx => {
    // Split wywnioskowany z pliku ma datę pierwszej transakcji po nim — zastosowany wcześniej mógł mieć dokładną.
    if (tx.type === 'SPLIT' && splits.some(s => s.symbol === tx.symbol && Math.abs(s.ratio / tx.ratio - 1) < 0.01 && s.date > tx.after && (s.date <= tx.date || (tx.rebooked && Date.parse(s.date) - Date.parse(tx.date) <= 7 * 864e5)))) return false;
    // Pozycja zamykana w kilku ratach to kilka wierszy z tym samym numerem: poznajemy je po dniu zamknięcia i wartości.
    if (isOpeningBuy(tx)) {
      const left = parts.get(partKey(tx)) ?? 0;
      if (left > 0) parts.set(partKey(tx), left - 1);
      return !left && !bought.has(tx.position);
    }
    if (tx.brokerPositionId && existingIds.has(tx.brokerPositionId)) return false;
    // Cross-session reconciliation for aggregated closed rows.
    if (tx.fromClosedPosition && (tx.type === 'BUY' || tx.type === 'SELL') && Number(tx.qty) > 0) {
      const ck = coarseKey(tx);
      const avail = (cashPool.get(ck) ?? 0) - (usedPool.get(ck) ?? 0);
      if (avail >= Number(tx.qty) - 1e-9) {
        usedPool.set(ck, (usedPool.get(ck) ?? 0) + Number(tx.qty));
        return false;
      }
    }
    // Fallback: strict multiset difference on full key (with qty).
    const k = txKey(tx);
    const u = usedCount.get(k) ?? 0;
    if (u < (existingCounts.get(k) ?? 0)) {
      usedCount.set(k, u + 1);
      return false;
    }
    const any = anySymbol(tx);
    if (any && !known.has(normalizeSymbol(tx.symbol)) && renamed.get(any) > 0) {
      renamed.set(any, renamed.get(any) - 1);
      return false;
    }
    return true;
  });
}
