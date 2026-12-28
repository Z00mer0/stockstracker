// Kursy NBP z wielu dni naraz: { USD: { '2024-03-05': 3.98 } }.
import { fetchFxRates } from '../hooks/useFxBreakdown.js';

// Po kilka naraz: źródła ograniczają liczbę zapytań na minutę.
export async function pool(items, size, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (queue.length) await work(queue.shift()); }));
}

export const pause = ms => new Promise(r => setTimeout(r, ms));

// must: waluty, bez których wyniku nie da się policzyć — brak paczki kursów rzuca, zamiast po cichu wziąć stary kurs.
export async function loadDayRates(currencies, days, must = new Set()) {
  const fx = {}, jobs = [];
  for (const c of currencies) for (let i = 0; i < days.length; i += 400) jobs.push([c, days.slice(i, i + 400)]);
  await pool(jobs, 3, async ([c, part]) => {
    let got = await fetchFxRates(c, part);
    if (must.has(c) && !Object.values(got).some(r => r > 0)) { await pause(3000); got = await fetchFxRates(c, part); }
    if (must.has(c) && !Object.values(got).some(r => r > 0)) throw new Error(`brak kursów ${c}`);
    fx[c] = { ...fx[c], ...got };
  });
  return fx;
}
