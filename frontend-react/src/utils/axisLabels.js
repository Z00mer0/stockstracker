// Daty pod osią X wykresów SVG: równo rozłożone, tyle, ile się mieści
// (najwyżej 7), zawsze z pierwszą i ostatnią. Pierwsza wyrównana do lewej —
// wyśrodkowana na krawędzi była ucinana.
const LABEL_W = 60;

export function dateAxisLabels(data, width, labelW = LABEL_W) {
  const last = data.length - 1;
  if (last < 0) return [];
  const n = Math.max(2, Math.min(7, Math.floor(width / labelW)));
  const idx = new Set(Array.from({ length: n }, (_, k) => Math.round((k * last) / (n - 1))));
  return [...idx].map(i => ({ i, date: data[i].date, anchor: i === 0 ? 'start' : 'middle' }));
}

// Okrągłe kwoty na osi Y między min a max (np. 5000, 10 000, 15 000), najwyżej `count`.
export function roundTicks(min, max, count = 4) {
  if (!(max > min)) return [];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw);
  const out = [];
  for (let k = Math.ceil(min / step); k * step <= max; k++) out.push(k * step);
  return out;
}
