// Strona „Dziś”: z czego wziął się wynik dnia, możliwe powody ruchów i lista nowości.
import { isTradingDay } from './marketCalendar.js';
import { dailyChangePLN } from './portfolioValue.js';

const DAY = 86400000;
const warsaw = ms => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Warsaw' });

// Wynik dnia każdej spółki w złotych (z kilku portfeli razem), od największego zysku.
export function dayContributions(positions) {
  const bySymbol = new Map();
  for (const p of positions) {
    if (!(p.qty > 0)) continue;
    const pln = dailyChangePLN([p]);
    if (pln == null) continue;
    const row = bySymbol.get(p.symbol);
    if (row) row.pln += pln;
    else bySymbol.set(p.symbol, { symbol: p.symbol, name: p.name, pct: p.dailyChg, pln, pos: p });
  }
  return [...bySymbol.values()].sort((a, b) => b.pln - a.pln);
}

// Raporty, wiadomości, oceny analityków i alerty jako jedna lista, od najnowszych.
export function buildFeed({ reports = [], news = [], analysts = [], alerts = [] }, now = Date.now()) {
  const urls = new Set(reports.map(r => r.url));      // wiadomości z serwera zawierają też raporty ESPI
  return [
    ...reports.map(r => ({ kind: 'report', key: r.url, ...r })),
    ...news.filter(n => !urls.has(n.url)).map(n => ({ ...n, kind: /^(ESPI|EBI)$/.test(n.source) ? 'report' : 'news', key: `${n.symbol}|${n.url}`, at: n.publishedAt, text: n.summary || n.title })),
    ...analysts.map(a => ({ kind: 'analyst', key: `a|${a.symbol}|${a.at}`, ...a })),
    ...alerts.map(a => ({ kind: 'alert', key: `!|${a.id}`, ...a })),
  ].map(i => ({ ...i, time: Date.parse(i.at) }))
    .filter(i => i.text && i.time > now - 7 * DAY)
    .sort((a, b) => b.time - a.time);
}

// Od zamknięcia poprzedniej sesji (17:00) — wcześniejsze wiadomości nie tłumaczą dzisiejszego ruchu.
function previousClose(now) {
  let d = Date.parse(`${warsaw(now).slice(0, 10)}T12:00:00Z`);
  do d -= DAY; while (!isTradingDay(new Date(d).toISOString(), null));
  return `${new Date(d).toISOString().slice(0, 10)} 17:00`;
}

// Możliwy powód ruchu: coś o tej spółce od poprzedniego zamknięcia i nie w przeciwną stronę niż kurs.
// likely: wydźwięk zgodny z ruchem; bez tego to tylko informacja z tego dnia.
export function moveReason({ symbol, pct }, feed, now = Date.now()) {
  const since = previousClose(now), same = pct >= 0 ? 'positive' : 'negative', opposite = pct >= 0 ? 'negative' : 'positive';
  const found = feed.filter(i => i.symbol === symbol && i.kind !== 'alert' && i.sentiment !== opposite && warsaw(i.time) >= since);
  const best = found.find(i => i.sentiment === same) ?? found[0];
  return best ? { ...best, likely: best.sentiment === same } : null;
}

// Kiedy była poprzednia wizyta. Powrót w ciągu pół godziny (np. z raportu) to wciąż ta sama.
export function visit(saved, now = Date.now()) {
  if (!saved?.last) return { last: now, prev: null };
  return now - saved.last > 30 * 60000 ? { last: now, prev: saved.last } : { last: now, prev: saved.prev ?? null };
}
