// Historia zebrana w miesiące: wartość na koniec, wynik bez wpłat, wpłaty
// i stopa zwrotu (TWR). Wcześniej strona pokazywała tylko listę dni.
//
//   days   — malejąco: [{ date, totDisp, capDisp, pl, … }]
//   series — indeks TWR: [{ date, total }] (jak w wykresie stopy zwrotu)
// Miesiąc liczony od ostatniego dnia poprzedniego; pierwszy — od swojego
// pierwszego zapisu.
export function monthRows(days, series = []) {
  const index = new Map(series.map(p => [p.date, p.total]));
  const groups = [];
  for (const d of days) {
    const month = d.date.slice(0, 7);
    if (groups.at(-1)?.month !== month) groups.push({ month, days: [] });
    groups.at(-1).days.push(d);
  }
  const diff = (a, b) => (a == null || b == null ? null : a - b);
  return groups.map((g, i) => {
    const end = g.days[0];
    const start = groups[i + 1]?.days[0] ?? g.days.at(-1);
    const i0 = index.get(start.date), i1 = index.get(end.date);
    return {
      ...g,
      value: end.totDisp,
      result: diff(end.pl, start.pl),
      flows: diff(end.capDisp, start.capDisp),
      pct: i0 > 0 && i1 != null && start !== end ? (i1 / i0 - 1) * 100 : null,
      estimated: Boolean(end.estimated || start.estimated),
    };
  });
}
