import { describe, it, expect } from 'vitest';
import { monthRows } from './monthRows.js';

const d = (date, totDisp, capDisp) => ({ date, totDisp, capDisp, pl: totDisp - capDisp });

describe('monthRows', () => {
  // styczeń 1000 → 1100; luty: wpłata 500, wartość 1650 → wynik 50, nie 550
  const days = [d('2026-02-28', 1650, 1500), d('2026-02-01', 1600, 1500), d('2026-01-31', 1100, 1000), d('2026-01-10', 1000, 1000)];
  const series = [{ date: '2026-01-10', total: 1 }, { date: '2026-01-31', total: 1.1 }, { date: '2026-02-28', total: 1.155 }];

  it('wynik miesiąca bez wpłat, liczony od końca poprzedniego', () => {
    const [feb, jan] = monthRows(days, series);
    expect(feb).toMatchObject({ month: '2026-02', value: 1650, result: 50, flows: 500 });
    expect(feb.pct).toBeCloseTo(5);
    expect(jan).toMatchObject({ month: '2026-01', value: 1100, result: 100, flows: 0 });
    expect(jan.pct).toBeCloseTo(10);
    expect(feb.days).toHaveLength(2);
  });
  it('jeden zapis albo brak kapitału — bez zmyślonych liczb', () => {
    expect(monthRows([d('2026-01-10', 5, 5)], series)[0].pct).toBeNull();
    const [m] = monthRows([{ date: '2026-01-31', totDisp: 1, capDisp: null, pl: null }, d('2026-01-01', 1, 1)]);
    expect(m).toMatchObject({ result: null, flows: null, pct: null });
    expect(monthRows([])).toEqual([]);
  });
});
