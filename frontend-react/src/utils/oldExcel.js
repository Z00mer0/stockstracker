// Pliki „.xls” z biur maklerskich to w praktyce trzy różne rzeczy:
//   • prawdziwy stary Excel (97–2003, binarny) — readXls,
//   • tabela HTML zapisana z końcówką .xls — markupSheets,
//   • Excel XML 2003 (SpreadsheetML) — markupSheets.
// Każda funkcja zwraca arkusze [{ name, rows }] jak readSheets z spreadsheet.js.
import { excelSerialToISO } from './spreadsheet.js';

// ── HTML i XML: wystarczy znaleźć wiersze i komórki ──

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', oacute: 'ó', Oacute: 'Ó', euro: '€', pound: '£', minus: '-', ndash: '-' };
const decode = s => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) => {
  const code = hex ? parseInt(hex, 16) : dec ? +dec : null;
  return code == null ? ENTITIES[name] ?? m : code <= 0x10ffff ? String.fromCodePoint(code) : m;
});
const plain = html => decode(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
const attr = (tag, name) => new RegExp(`\\b${name}\\s*=\\s*["']?([^"'\\s>]*)`, 'i').exec(tag)?.[1];

// Kawałki między znacznikami otwierającymi: komórka bez </td> kończy się na następnej (stary HTML tak pisze).
const parts = (text, tag) => text.split(new RegExp(`(?=<(?:ss:)?(?:${tag})[\\s>/])`, 'i')).slice(1);

export const isMarkup = text => /^\s*(<\?xml|<!doctype html|<html|<table|<head|<meta|<style)/i.test(text.slice(0, 500).replace(/^\uFEFF/, '')) && /<(ss:)?(table|worksheet)[\s>]/i.test(text);

export function markupSheets(text) {
  const xml = /<(ss:)?worksheet[\s>]/i.test(text);
  return parts(text, xml ? 'worksheet' : 'table').map((sheet, i) => ({
    name: decode((xml && /<[^>]*\bss:Name\s*=\s*"([^"]*)"/i.exec(sheet)?.[1]) || `${i + 1}`),
    rows: parts(sheet, xml ? 'row' : 'tr').map(row => {
      const cells = [];
      for (const cell of parts(row, xml ? 'cell' : 'td|th')) {
        const tag = /^<[^>]*>/.exec(cell)?.[0] ?? '';
        if (!xml) { cells.push(plain(cell), ...Array(Math.min(+attr(tag, 'colspan') || 1, 100) - 1).fill('')); continue; }
        const index = +attr(tag, 'ss:Index');      // puste komórki są pomijane, a następna mówi, którą jest
        while (index > cells.length + 1 && index < 300) cells.push('');
        const value = plain(cell);
        cells.push(/ss:Type\s*=\s*"DateTime"/i.test(cell) ? value.replace('T', ' ').replace(/\.\d+$/, '') : value);
      }
      return cells;
    }),
  })).filter(s => s.rows.length);
}

// ── Stary Excel: plik złożony (OLE2), a w nim strumień „Workbook” z rekordami BIFF ──

const END = 0xfffffffa;      // znaczniki końca łańcucha i wolnych sektorów

function workbookStream(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), u32 = i => view.getUint32(i, true);
  const size = 1 << view.getUint16(30, true), small = 1 << view.getUint16(32, true), per = size / 4;
  const sector = n => bytes.subarray((n + 1) * size, (n + 2) * size);
  const limit = Math.ceil(bytes.length / size);
  const tables = [];
  for (let i = 0; i < 109; i++) tables.push(u32(76 + i * 4));
  for (let next = u32(68), n = 0; next < END && n < limit; n++) {
    const at = (next + 1) * size;
    for (let i = 0; i < per - 1; i++) tables.push(u32(at + i * 4));
    next = u32(at + (per - 1) * 4);
  }
  const fat = tables.filter(n => n < limit).flatMap(n => Array.from({ length: per }, (_, i) => u32((n + 1) * size + i * 4)));
  const chain = (start, table, max) => { const out = []; for (let n = start; n < END && n < table.length && out.length <= max; n = table[n]) out.push(n); return out; };
  const join = list => { const out = new Uint8Array(list.reduce((s, x) => s + x.length, 0)); let at = 0; for (const x of list) { out.set(x, at); at += x.length; } return out; };
  const read = start => join(chain(start, fat, limit).map(sector));
  const dir = read(u32(48)), d = new DataView(dir.buffer), entries = [];
  for (let at = 0; at + 128 <= dir.length; at += 128) {
    const name = new TextDecoder('utf-16le').decode(dir.subarray(at, at + Math.max(d.getUint16(at + 64, true) - 2, 0)));
    entries.push({ name, type: dir[at + 66], start: d.getUint32(at + 116, true), size: d.getUint32(at + 120, true) });
  }
  const book = entries.find(e => /^(workbook|book)$/i.test(e.name)), root = entries.find(e => e.type === 5);
  if (!book) return null;
  if (book.size >= u32(56)) return read(book.start).subarray(0, book.size);
  const mini = read(root.start), raw = read(u32(60)), m = new DataView(raw.buffer);
  const miniFat = Array.from({ length: raw.length / 4 }, (_, i) => m.getUint32(i * 4, true));
  return join(chain(book.start, miniFat, miniFat.length).map(n => mini.subarray(n * small, (n + 1) * small))).subarray(0, book.size);
}

// Wbudowane formaty dat i własne z literami dnia, miesiąca albo roku.
const isDateFormat = (id, own) => (own != null ? /[dmy]/i.test(own.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')) && !/^general$/i.test(own) : (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 50 && id <= 58));

/** Uint8Array z plikiem .xls → arkusze; null, gdy pliku nie da się przeczytać (np. hasło). */
export function readXls(bytes) {
  const data = workbookStream(bytes);
  if (!data) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength), u16 = i => v.getUint16(i, true);
  if (u16(4) !== 0x0600) return null;                                        // Excel 5.0/95 — nie mamy na czym sprawdzić
  const text = (at, n, two) => (two ? new TextDecoder('utf-16le').decode(data.subarray(at, at + n * 2)) : new TextDecoder('latin1').decode(data.subarray(at, at + n)));
  const string = (at, long = true) => { const n = long ? u16(at) : data[at], p = at + (long ? 2 : 1); return text(p + 1, n, data[p] & 1); };

  const sheets = [], byStart = new Map(), formats = new Map(), xfs = [];
  let strings = [], y1904 = false, sheet = null, waiting = null;
  const put = (row, col, value) => { if (sheet && col < 300) { const r = sheet.rows[row] ??= []; r[col] = value; } };
  const number = (value, xf) => {
    if (!isDateFormat(xfs[xf], formats.get(xfs[xf])) || value < 1) return round(value);
    const days = Math.floor(value + 1e-9) + (y1904 ? 1462 : 0), minutes = Math.round((value - Math.floor(value + 1e-9)) * 1440);
    const time = minutes > 0 && minutes < 1440 ? ` ${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}` : '';
    return excelSerialToISO(days) + time;
  };
  const rk = at => { const raw = v.getInt32(at, true); let n; if (raw & 2) n = raw >> 2; else { const b = new DataView(new ArrayBuffer(8)); b.setInt32(4, raw & ~3, true); n = b.getFloat64(0, true); } return raw & 1 ? n / 100 : n; };

  for (let at = 0; at + 4 <= data.length;) {
    const type = u16(at), len = u16(at + 2), p = at + 4;
    let next = p + len;
    if (next > data.length) break;
    if (type === 0x2f) return null;                                          // plik na hasło
    if (type === 0x809) { sheet = byStart.get(at) ?? null; waiting = null; }
    else if (type === 0x85) { const s = { name: string(p + 6, false), rows: [] }; if (data[p + 5] === 0) { sheets.push(s); byStart.set(v.getUint32(p, true), s); } }
    else if (type === 0x22) y1904 = u16(p) === 1;
    else if (type === 0x41e) formats.set(u16(p), string(p + 2));
    else if (type === 0xe0) xfs.push(u16(p + 2));
    else if (type === 0xfc) {
      const chunks = [[p, next]];
      while (next + 4 <= data.length && u16(next) === 0x3c) { const end = next + 4 + u16(next + 2); chunks.push([next + 4, end]); next = end; }
      strings = sharedStrings(data, chunks);
    } else if (type === 0xfd) put(u16(p), u16(p + 2), strings[v.getUint32(p + 6, true)] ?? '');
    else if (type === 0x204) put(u16(p), u16(p + 2), string(p + 6));
    else if (type === 0x203) put(u16(p), u16(p + 2), number(v.getFloat64(p + 6, true), u16(p + 4)));
    else if (type === 0x27e) put(u16(p), u16(p + 2), number(rk(p + 6), u16(p + 4)));
    else if (type === 0xbd) for (let i = 0; p + 4 + (i + 1) * 6 + 2 <= next; i++) put(u16(p), u16(p + 2) + i, number(rk(p + 6 + i * 6), u16(p + 4 + i * 6)));
    else if (type === 0x06) {
      if (u16(p + 12) !== 0xffff) put(u16(p), u16(p + 2), number(v.getFloat64(p + 6, true), u16(p + 4)));
      else if (data[p + 6] === 0) waiting = [u16(p), u16(p + 2)];             // wynik formuły jest napisem w następnym rekordzie
    } else if (type === 0x207 && waiting) { put(...waiting, string(p)); waiting = null; }
    at = next;
  }
  return sheets.map(s => ({ name: s.name, rows: Array.from(s.rows, r => Array.from(r ?? [], c => c ?? '')) }));
}

const round = n => +n.toPrecision(15);

// Wspólna tabela napisów. Długa jest pocięta na rekordy; napis przerwany w połowie zaczyna
// następny kawałek od bajtu, który mówi, czy dalsze znaki mają jeden, czy dwa bajty.
function sharedStrings(data, chunks) {
  const out = [];
  let c = 0, [at, end] = chunks[0];
  const more = () => { if (at < end) return true; if (++c >= chunks.length) return false; [at, end] = chunks[c]; return true; };
  const u16 = () => { const x = data[at] | (data[at + 1] << 8); at += 2; return x; };
  const total = data[at + 4] | (data[at + 5] << 8) | (data[at + 6] << 16) | (data[at + 7] << 24);
  at += 8;
  while (out.length < total && more()) {
    let left = u16(), flags = data[at++], s = '';
    const runs = flags & 8 ? u16() * 4 : 0;
    let extra = runs;
    if (flags & 4) { extra += u16() | (u16() << 16); }
    while (left > 0) {
      if (at >= end) { if (!more()) return out; flags = data[at++]; }
      const two = flags & 1, n = Math.min(left, two ? (end - at) >> 1 : end - at);
      if (n <= 0) return out;
      for (let i = 0; i < n; i++) { s += String.fromCharCode(two ? data[at] | (data[at + 1] << 8) : data[at]); at += two ? 2 : 1; }
      left -= n;
    }
    while (extra > 0 && more()) { const n = Math.min(extra, end - at); at += n; extra -= n; }      // pogrubienia i wymowa
    out.push(s);
  }
  return out;
}
