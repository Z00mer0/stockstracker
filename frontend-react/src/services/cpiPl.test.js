import { describe, expect, it, vi } from 'vitest';
import handler, { isFresh, parseEurostat, parseGusCpi, withFirst } from '../../../api/cpi-pl.js';

const row = (kind, y, m, v) => `Wskaźnik cen towarów i usług konsumpcyjnych;Polska;${kind} = 100;${y};${m};${v};;;`;
const YOY = 'Analogiczny miesiąc poprzedniego roku', MOM = 'Poprzedni miesiąc';

describe('inflacja', () => {
  it('GUS: iloraz do miesiąca sprzed roku to ogłoszone r/r; puste miesiące kończą serię', () => {
    const lines = ['Nazwa zmiennej;Jednostka terytorialna;Sposób prezentacji;Rok;Miesiąc;Wartość;Flaga;;'];
    for (let m = 1; m <= 12; m++) { lines.push(row(MOM, 1996, m, '101,0')); lines.push(row(YOY, 1996, m, '119,9')); }
    lines.push(row(YOY, 1997, 1, '117,8'), row(YOY, 1997, 2, '117,3'), row(YOY, 1997, 3, ''), row('Grudzień poprzedniego roku', 1997, 1, '102,9'));
    const pts = parseGusCpi(lines.reverse().join('\r\n'));
    const at = d => pts.find(p => p.date === d).price;
    expect(pts[0].date).toBe('1996-01-01');
    expect(pts.at(-1).date).toBe('1997-02-01');
    expect(at('1997-02-01') / at('1996-02-01')).toBeCloseTo(1.173, 6);
    expect(at('1996-12-01') / at('1996-11-01')).toBeCloseTo(1.01, 6);
    expect(parseGusCpi('<html>')).toEqual([]);
  });

  it('GUS: r/r z danego miesiąca, a nie średnia od początku roku; ostatnie 12 miesięcy zgodne z m/m', () => {
    // Tabele GUS. Wskaźnik narastający też zaczyna się od „Analogiczny” i nadpisywał miesięczny: 3,7% zamiast 2,5%.
    const yoy = { 2025: [4.9, 4.9, 4.9, 4.3, 4.0, 4.1, 3.1, 2.9, 2.9, 2.8, 2.5, 2.4], 2026: [2.1, 2.1, 3.0, 3.2, 3.1, 2.5, 3.0, 3.4, 4.1, 3.5, 3.1] };
    const mom = [0.7, 0.3, 1.1, 0.6, -0.3, -0.5, 0.8, 0.3, 0.7, -0.4, -0.2], pl = v => (100 + v).toFixed(1).replace('.', ',');
    const lines = [];
    for (let y = 1996; y <= 2026; y++) for (let m = 1; m <= (y === 2026 ? 11 : 12); m++) {
      lines.push(row(YOY, y, m, pl(yoy[y]?.[m - 1] ?? 5)));
      if (y === 2026) lines.push(row(MOM, y, m, pl(mom[m - 1])));
      const sofar = (yoy[y] ?? Array(12).fill(5)).slice(0, m);
      lines.push(row('Analogiczny okres narastający poprzedniego roku', y, m, pl(sofar.reduce((s, v) => s + v, 0) / m)));
    }
    const pts = parseGusCpi(lines.join('\r\n')), change = (a, b) => (pts.find(p => p.date === `${b}-01`).price / pts.find(p => p.date === `${a}-01`).price - 1) * 100;
    expect(change('2024-11', '2025-11')).toBeCloseTo(2.5, 4);
    expect(change('2025-11', '2026-11')).toBeCloseTo(3.1, 4);
    expect(change('2026-10', '2026-11')).toBeCloseTo(-0.2, 4);
    expect(change('2025-12', '2026-11')).toBeCloseTo(3.12, 1);
  });

  it('styczeń ma też pierwszą ogłoszoną liczbę, reszta bez zmian', () => {
    const pts = [{ date: '2025-01-01', price: 1 }, { date: '2025-02-01', price: 2 }, { date: '1999-01-01', price: 3 }];
    expect(withFirst(pts)).toEqual([{ date: '2025-01-01', price: 1, first: 5.3 }, pts[1], pts[2]]);
  });

  it('Eurostat i świeżość serii', () => {
    const pts = parseEurostat({ dimension: { time: { category: { index: { '2026-10': 1, '2026-09': 0, '2026-11': 2 } } } }, value: { 0: 103.6, 1: 104.3 } });
    expect(pts).toEqual([{ date: '2026-09-01', price: 103.6 }, { date: '2026-10-01', price: 104.3 }]);
    const long = Array.from({ length: 30 }, () => ({ date: '2025-12-01' }));
    expect(isFresh(long, new Date('2026-12-22'))).toBe(false);
    expect(isFresh(long, new Date('2026-02-22'))).toBe(true);
  });
});

describe('źródło inflacji', () => {
  const gusCsv = () => {
    const rows = [], now = new Date();
    for (let y = 1996, m = 1; y * 12 + m <= now.getUTCFullYear() * 12 + now.getUTCMonth() - 1; m === 12 ? (y++, m = 1) : m++) {
      rows.push(`1;Polska;Analogiczny miesiąc poprzedniego roku = 100;${y};${m};103,1;;;`, `1;Polska;Poprzedni miesiąc = 100;${y};${m};100,2;;;`);
    }
    return rows.join('\n');
  };
  const run = async gusFailures => {
    let asked = 0;
    vi.stubGlobal('fetch', async url => {
      const u = String(url), ok = body => ({ ok: true, text: async () => body, arrayBuffer: async () => new TextEncoder().encode(body), json: async () => body });
      if (u.includes('eurostat')) {
        const periods = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 30 + i, 1)).toISOString().slice(0, 7));
        return ok({ dimension: { time: { category: { index: Object.fromEntries(periods.map((x, i) => [x, i])) } } }, value: Object.fromEntries(periods.map((_, i) => [i, 100 + i])) });
      }
      if (u.endsWith('.csv')) return ok(gusCsv());
      if (asked++ < gusFailures) throw new Error('przerwa');
      return ok('<a href="/pliki/miesieczne_wskazniki_cen_towarow.csv">CSV</a>');
    });
    const headers = {}, res = { setHeader: (k, v) => { headers[k] = v; }, status: () => res, json: () => res, end: () => res };
    await handler({ method: 'GET', headers: {}, query: {} }, res);
    vi.unstubAllGlobals();
    return headers;
  };
  it('jedna przerwa GUS nie przełącza na Eurostat, a zapasowa liczba nie zostaje na pół doby', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await run(1))['X-Data-Source']).toBe('GUS');
    const spare = await run(2);
    expect([spare['X-Data-Source'], spare['Cache-Control']]).toEqual(['Eurostat', 's-maxage=900']);
  });
});
