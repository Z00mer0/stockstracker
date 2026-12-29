// Historia zebrana w miesiące: wartość na koniec, wynik bez wpłat, wpłaty
// i procent (jak w raporcie miesięcznym). Wcześniej strona pokazywała tylko listę dni.
import { periodPct } from './historyStats.js';

//   days — malejąco: [{ date, totDisp, capDisp, pl, … }]
//   rows — rosnąco, do procentu: [{ date, total, capital }]
// Miesiąc liczony od ostatniego dnia poprzedniego; pierwszy — od swojego
// pierwszego zapisu.
export function monthRows(days, rows = []) {
  const at = new Map(rows.map((r, i) => [r.date, i]));
  const groups = [];
  for (const d of days) {
    const month = d.date.slice(0, 7);
    if (groups.at(-1)?.month !== month) groups.push({ month, days: [] });
    groups.at(-1).days.push(d);
  }
  // Grosze z sumowania ułamków to nie wpłata („wypłaty 0 zł”).
  const diff = (a, b) => (a == null || b == null ? null : Math.abs(a - b) < 0.005 ? 0 : a - b);
  return groups.map((g, i) => {
    const end = g.days[0];
    const start = groups[i + 1]?.days[0] ?? g.days.at(-1);
    const i0 = at.get(start.date), i1 = at.get(end.date), result = diff(end.pl, start.pl);
    return {
      ...g,
      value: end.totDisp,
      result,
      flows: diff(end.capDisp, start.capDisp),
      pct: result != null && i0 != null && i1 != null && start !== end ? periodPct(rows.slice(i0, i1 + 1)) : null,
      estimated: Boolean(end.estimated || start.estimated),
    };
  });
}
