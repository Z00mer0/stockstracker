// Daty pod osią X wykresów SVG: równo rozłożone, tyle, ile się mieści
// (najwyżej 7), zawsze z pierwszą i ostatnią. Pierwsza wyrównana do lewej —
// wyśrodkowana na krawędzi była ucinana.
const LABEL_W = 60;

export function dateAxisLabels(data, width) {
  const last = data.length - 1;
  if (last < 0) return [];
  const n = Math.max(2, Math.min(7, Math.floor(width / LABEL_W)));
  const idx = new Set(Array.from({ length: n }, (_, k) => Math.round((k * last) / (n - 1))));
  return [...idx].map(i => ({ i, date: data[i].date, anchor: i === 0 ? 'start' : 'middle' }));
}
