import { describe, expect, it } from 'vitest';
import { isFresh, parseEurostat, parseGusCpi } from '../../../api/cpi-pl.js';

const row = (kind, y, m, v) => `Wskaźnik cen towarów i usług konsumpcyjnych;Polska;${kind} = 100;${y};${m};${v};;;`;
const YOY = 'Analogiczny miesiąc poprzedniego roku', MOM = 'Poprzedni miesiąc';

describe('inflacja', () => {
  it('GUS: iloraz do miesiąca sprzed roku to ogłoszone r/r; puste miesiące kończą serię', () => {
    const lines = ['Nazwa zmiennej;Jednostka terytorialna;Sposób prezentacji;Rok;Miesiąc;Wartość;Flaga;;'];
    for (let m = 1; m <= 12; m++) { lines.push(row(MOM, 1995, m, '101,0')); lines.push(row(YOY, 1996, m, '119,9')); }
    lines.push(row(YOY, 1997, 1, '117,8'), row(YOY, 1997, 2, '117,3'), row(YOY, 1997, 3, ''), row('Grudzień poprzedniego roku', 1997, 1, '102,9'));
    const pts = parseGusCpi(lines.reverse().join('\r\n'));
    const at = d => pts.find(p => p.date === d).price;
    expect(pts[0].date).toBe('1996-01-01');
    expect(pts.at(-1).date).toBe('1997-02-01');
    expect(at('1997-02-01') / at('1996-02-01')).toBeCloseTo(1.173, 6);
    expect(at('1996-02-01') / at('1996-01-01')).toBeCloseTo(1.01, 6);
    expect(parseGusCpi('<html>')).toEqual([]);
  });

  it('Eurostat i świeżość serii', () => {
    const pts = parseEurostat({ dimension: { time: { category: { index: { '2026-10': 1, '2026-09': 0, '2026-11': 2 } } } }, value: { 0: 103.6, 1: 104.3 } });
    expect(pts).toEqual([{ date: '2026-09-01', price: 103.6 }, { date: '2026-10-01', price: 104.3 }]);
    const long = Array.from({ length: 30 }, () => ({ date: '2025-12-01' }));
    expect(isFresh(long, new Date('2026-12-22'))).toBe(false);
    expect(isFresh(long, new Date('2026-02-22'))).toBe(true);
  });
});
