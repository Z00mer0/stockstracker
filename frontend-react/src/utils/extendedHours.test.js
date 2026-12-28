import { formatPercent } from './format.js';
import { describe, expect, it } from 'vitest';
import { parseExtended } from '../../../api/_extended.js';
import { usExtendedSession } from './marketCalendar.js';
import { extendedChange, usStockSymbols, withExtended } from './extendedHours.js';

// 28.12.2026 (poniedziałek), czas nowojorski = UTC−5.
const at = hm => Date.parse(`2026-12-28T${hm}:00-05:00`) / 1000;
const period = { pre: { start: at('04:00'), end: at('09:30') }, regular: { start: at('09:30'), end: at('16:00') }, post: { start: at('16:00'), end: at('20:00') } };
const result = (bars, meta = {}) => ({
  meta: { regularMarketPrice: 200, exchangeTimezoneName: 'America/New_York', currentTradingPeriod: period, ...meta },
  timestamp: bars.map(b => at(b[0])), indicators: { quote: [{ close: bars.map(b => b[1]) }] },
});

describe('kurs spoza sesji z odpowiedzi Yahoo', () => {
  it('przed sesją: ostatni kurs względem zamknięcia, puste świece pominięte', () => {
    const q = parseExtended(result([['04:00', 198], ['06:30', 195], ['06:35', null]]), at('06:36'));
    expect(q).toEqual({ session: 'pre', price: 195, changePct: expect.closeTo(-2.5, 9), time: at('06:30') });
  });
  it('po sesji: tylko świece po zamknięciu', () => {
    expect(parseExtended(result([['15:55', 201], ['17:00', 202]]), at('17:05'))).toMatchObject({ session: 'post', price: 202 });
    expect(parseExtended(result([['15:55', 201]]), at('17:05'))).toBeNull();
  });
  it('w trakcie sesji, na wczorajszych świecach i poza Nowym Jorkiem — nic', () => {
    expect(parseExtended(result([['08:00', 195], ['10:00', 199]]), at('10:01'))).toBeNull();
    const old = result([['04:00', 195]]); old.timestamp = [at('19:00') - 3 * 86400];
    expect(parseExtended(old, at('04:05'))).toBeNull();
    expect(parseExtended(result([['06:30', 195]], { exchangeTimezoneName: 'Europe/London' }), at('06:36'))).toBeNull();
    expect(parseExtended(undefined)).toBeNull();
  });
});

it('godziny handlu poza sesją w Nowym Jorku', () => {
  const s = iso => usExtendedSession(new Date(iso));
  expect(s('2026-12-28T08:59:00Z')).toBeNull();        // 3:59
  expect(s('2026-12-28T09:00:00Z')).toBe('pre');       // 10:00 w Polsce
  expect(s('2026-12-28T14:29:00Z')).toBe('pre');
  expect(s('2026-12-28T14:30:00Z')).toBeNull();        // sesja
  expect(s('2026-12-28T21:00:00Z')).toBe('post');      // 22:00 w Polsce
  expect(s('2026-12-29T01:00:00Z')).toBeNull();        // 20:00
  expect(s('2026-12-26T12:00:00Z')).toBeNull();        // sobota
  expect(s('2026-12-25T12:00:00Z')).toBeNull();        // święto
  expect(s('2026-12-24T18:30:00Z')).toBe('post');      // Wigilia: sesja do 13:00
  expect(s('2026-07-06T08:00:00Z')).toBe('pre');       // czas letni: 4:00
});

describe('wycena po kursach spoza sesji', () => {
  const pos = [
    { symbol: 'NVDA', qty: 10, price: 200, valuePLN: 8000 }, { symbol: 'AAPL', qty: 5, price: 250, valuePLN: 5000 },
    { symbol: 'CDR.WA', qty: 1, price: 250, valuePLN: 250 }, { symbol: 'BTC', qty: 1, price: 90000, valuePLN: 1 }, { symbol: 'SOLD', qty: 0 },
  ];
  it('pyta tylko o posiadane spółki z USA', () => {
    expect(usStockSymbols([...pos, { symbol: 'BRK-B', qty: 1 }, { symbol: 'PCS61.TFI', qty: 1 }, { symbol: 'ABC', qty: 1, assetType: 'crypto' }])).toEqual(['AAPL', 'BRK-B', 'NVDA']);
  });
  it('dopisuje kurs, nie ruszając ceny i wartości; sumę liczy od całego portfela', () => {
    const out = withExtended(pos, { NVDA: { session: 'pre', price: 195, changePct: -2.5 }, AAPL: { session: 'pre', price: 255, changePct: 2 } });
    expect(out[0]).toMatchObject({ price: 200, valuePLN: 8000, ext: { session: 'pre', pct: -2.5, price: 195 } });
    expect(out[2]).toBe(pos[2]);
    expect(extendedChange(out, 20000)).toEqual({ session: 'pre', pln: -100, pct: -0.5, total: 19900 });
    expect(extendedChange(pos, 20000)).toBeNull();
    expect(extendedChange(out, null)).toBeNull();
  });
});

it('zmiana zaokrąglona do zera jest bez znaku', () => {
  expect([-0.003, 0, 0.004, -0.006].map(v => formatPercent(v))).toEqual(['0,00%', '0,00%', '0,00%', '-0,01%']);
});
