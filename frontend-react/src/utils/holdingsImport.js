// Otwarte pozycje z arkusza „Open Position" z XTB: każdy zakup osobno, z datą i ceną.
import { excelSerialToISO } from './spreadsheet.js';
import { brokerCurrency, normalizeSymbol, num } from './brokerImport.js';
import { localDate } from './localDate.js';

function parseDate(val) {
  if (!val) return null;
  if (typeof val === 'number') {
    const iso = excelSerialToISO(val);
    if (iso) return iso;
  }
  const str = String(val);
  // "28/05/2026 11:03:24", "28.05.2026" albo "2026-05-28 11:03:24"
  const m = str.match(/(\d{2})[/.-](\d{2})[/.-](\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return str.slice(0, 10).replace(/\//g, '-');
}

// sheets: [{ name, rows }] z readSheets albo z pliku CSV.
export function xtbOpenPositions(sheets) {
  const results = [];

  for (const { name: sheetName, rows } of sheets) {
    // Only process "OPEN POSITION" sheets
    if (!sheetName.toUpperCase().includes('OPEN POSITION')) continue;

    // Wiersz nagłówka: „Symbol” (starszy eksport) albo „Ticker” (xStation) i „Volume”.
    let headerIdx = -1;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i].map(c => String(c ?? '').toLowerCase().trim());
      if ((row.includes('symbol') || row.includes('ticker')) && row.includes('volume')) { headerIdx = i; break; }
    }
    if (headerIdx < 0) continue;

    const headers = rows[headerIdx].map(c => String(c ?? '').toLowerCase().trim());
    const col = (row, name) => {
      const idx = headers.indexOf(name.toLowerCase());
      return idx >= 0 ? String(row[idx] ?? '').trim() : '';
    };
    const colRaw = (row, name) => {
      const idx = headers.indexOf(name.toLowerCase());
      return idx >= 0 ? row[idx] : undefined;
    };

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || !row.some(c => c != null && c !== '')) continue;

      const symbol    = col(row, 'symbol') || col(row, 'ticker');
      const volume    = num(col(row, 'volume'));
      const openPrice = num(col(row, 'open price'));
      const openTime  = parseDate(colRaw(row, 'open time') ?? colRaw(row, 'open time (utc)'));
      const type      = col(row, 'type').toUpperCase();
      const position  = col(row, 'instrument/position') || col(row, 'position');

      if (!symbol || isNaN(volume) || isNaN(openPrice) || volume <= 0) continue;
      // Tylko zakupy. xStation daje na spółkę wiersz zbiorczy (bez typu: suma
      // i średnia cena), a pod nim każdy zakup osobno — liczymy zakupy, inaczej
      // pozycja wchodziła podwójnie.
      if (headers.includes('type') ? type !== 'BUY' : false) continue;

      const currency = brokerCurrency(symbol);
      const normalizedSymbol = normalizeSymbol(symbol.toUpperCase());

      results.push({
        id: Math.random().toString(36).slice(2, 10),
        symbol: normalizedSymbol,
        qty: volume,
        avgPrice: openPrice,
        currency,
        date: openTime || localDate(),
        name: '',
        ...(/^\d+$/.test(position) ? { position } : {}),
      });
    }
  }

  return results;
}

export function mergeBySymbol(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.symbol)) {
      map.set(r.symbol, { ...r });
    } else {
      const e = map.get(r.symbol);
      const totalQty = e.qty + r.qty;
      const avgPrice = (e.qty * e.avgPrice + r.qty * r.avgPrice) / totalQty;
      const ts1 = new Date(e.date).getTime();
      const ts2 = new Date(r.date).getTime();
      const avgDate = new Date((e.qty * ts1 + r.qty * ts2) / totalQty).toISOString().slice(0, 10);
      map.set(r.symbol, { ...e, qty: totalQty, avgPrice, date: avgDate });
    }
  }
  return Array.from(map.values());
}
