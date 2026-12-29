// Dawna wartość portfela odtworzona z transakcji: dni sprzed pierwszego zapisu.
//
// Aplikacja zapisuje wartość portfela dopiero od założenia konta, więc po imporcie
// kilku lat transakcji wykres zaczynał się „dzisiaj”. Tu liczymy brakujące dni:
// ilości z historii × kurs zamknięcia z tamtego dnia × kurs NBP + gotówka.
//
// Zasady:
//   • prawdziwych zapisów nie zastępujemy — dokładamy tylko dni, zanim zaczęły powstawać regularnie;
//   • odtworzone dni są w `snapshotsRebuilt`, a `historyMeta` mówi, z czego powstały,
//     więc da się je cofnąć albo przeliczyć po zmianie transakcji;
//   • gdy historii nie starcza na gotówkę do zakupu, brakującą kwotę liczymy jako
//     wpłatę z tego dnia (biura rzadko dają pełną historię wpłat w pliku);
//   • historia niezgodna z portfelem — nic nie rysujemy, zamiast pokazać zmyślony wykres (chyba że to
//     ułamek portfela: wtedy wykres jest, a strona mówi, które spółki są w przybliżeniu).
import { computeRealizedTrades } from './realizedPL.js';
import { splitAdjusted } from './splits.js';
import { baseSymbol, cashAmount, incompleteHistory } from './ledger.js';
import { capitalNative } from './capital.js';
import { coverShortfall } from './importApply.js';
import { avgAfterSell } from './weightedAvg.js';
import { normalizeType, buyUnitCost, divNet, cashResult, tradeOrder } from './transactions.js';

const MAX_YEARS = 10;          // tyle dziennych kursów daje źródło notowań
const MIN_GAP_DAYS = 4;        // dłuższy weekend to jeszcze nie luka
const GIFT = 0.001;             // darmowe akcje od XTB mają taką cenę zakupu: to nie kurs
const MINOR = 0.1;             // spółki z niepełną historią do 10% portfela: wykres jest, w przybliżeniu
const FRESH_DAYS = 7;          // nowe konto: odtwarzamy bez pytania
const DAY = 864e5;
const VERSION = '3\n';          // zmiana sposobu liczenia — odtworzone dni policzą się od nowa
const addDays = (iso, n) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);
const round = v => Math.round(v * 100) / 100;
const affectsCash = t => !t.fromClosedPosition && !t.skipCashAdjust && !t.fromSnapshot;

const dated = txs => txs.filter(t => t.date).map(t => ({ ...t, type: normalizeType(t.type), date: t.date.slice(0, 10) }));

/** Odcisk transakcji do dnia `until` — po ich zmianie odtworzone dni trzeba policzyć od nowa. */
export function historyKey(transactions, until) {
  const rows = VERSION + dated(transactions).filter(t => t.date <= until)
    .map(t => [t.date, t.type, t.symbol, t.qty, t.price, t.currency, t.fee, t.tax, t.ratio, t.cashAmount].join('|')).sort().join('\n');
  let h = 2166136261;
  for (let i = 0; i < rows.length; i++) h = Math.imul(h ^ rows.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

const realDates = data => {
  const rebuilt = new Set(data.snapshotsRebuilt ?? []);
  return Object.keys(data.snapshots ?? {}).filter(d => !rebuilt.has(d)).sort();
};

// Jaką najwyżej część portfela stanowiły te spółki (koszt w szczycie; w każdej walucie osobno, bo bez kursów).
// Sprzedaż na minusie liczy się w całości: tylu akcji nie ma w historii.
function shareOf(names, txs, holdings) {
  const list = new Set(names), pos = new Map(), cost = {}, peak = {}, own = {};
  const put = (symbol, currency, v) => { cost[currency] = (cost[currency] ?? 0) + v; peak[currency] = Math.max(peak[currency] ?? 0, cost[currency]); if (list.has(baseSymbol(symbol))) { const o = (own[symbol] ??= { currency, now: 0, peak: 0 }); o.now += v; o.peak = Math.max(o.peak, o.now); } };
  for (const t of tradeOrder(splitAdjusted(txs).filter(x => ['BUY', 'SELL'].includes(x.type) && x.qty > 0 && !x.fromClosedPosition))) {
    const c = t.currency || 'PLN', p = pos.get(t.symbol) ?? { qty: 0, cost: 0 };
    if (t.type === 'BUY') { p.qty += t.qty; p.cost += t.qty * t.price; put(t.symbol, c, t.qty * t.price); }
    else {
      const sold = Math.min(t.qty, p.qty), v = p.qty > 0 ? p.cost * sold / p.qty : 0;
      if (t.qty > sold + 1e-6 && list.has(baseSymbol(t.symbol))) { const o = (own[t.symbol] ??= { currency: c, now: 0, peak: 0 }); o.peak = Math.max(o.peak, (t.qty - sold) * t.price); }
      p.qty -= sold; p.cost -= v; put(t.symbol, c, -v);
    }
    pos.set(t.symbol, p);
  }
  for (const h of holdings) if (list.has(baseSymbol(h.symbol))) { const o = (own[h.symbol] ??= { currency: h.currency || 'PLN', now: 0, peak: 0 }); o.peak = Math.max(o.peak, h.qty * h.avgPrice); }
  return Object.values(own).reduce((s, o) => s + (peak[o.currency] > 0 ? o.peak / peak[o.currency] : 1), 0);
}

// Od tego dnia zapisy są regularne. Pojedyncze wartości wpisane ręcznie z dawnych lat to jeszcze nie to.
const regularFrom = real => real.find((d, i) => i === real.length - 1 || real[i + 1] <= addDays(d, 31));

/** Czy jest co odtworzyć. null — nie; inaczej { from, until, done, stale, fresh, blocked: [spółki], rough: [drobne spółki z niepełną historią] }. */
export function rebuildStatus(data, today) {
  const txs = dated(data?.transactions ?? []);
  // Zakup sprzed okresu z pliku (arkusz pozycji XTB) nie otwiera wykresu: znamy tylko akcje, które
  // dotrwały do początku pliku, więc wcześniejsza wartość byłaby zaniżona.
  const opening = t => t.type === 'BUY' && t.skipCashAdjust && t.position;
  const starts = txs.filter(t => (t.type === 'BUY' && !t.fromClosedPosition) || (t.type === 'CASH' && t.price > 0));
  const first = (starts.some(t => !opening(t)) ? starts.filter(t => !opening(t)) : starts).reduce((m, t) => (!m || t.date < m ? t.date : m), null);
  if (!first) return null;
  const oldest = addDays(today, -365 * MAX_YEARS);
  const from = first < oldest ? oldest : first;
  const real = regularFrom(realDates(data)) ?? today;
  const until = addDays(real, -1);
  const meta = data.historyMeta;
  const off = [...incompleteHistory(data.transactions, data.portfolio?.holdings ?? [])];
  const minor = off.length > 0 && shareOf(off, txs, data.portfolio?.holdings ?? []) <= MINOR;
  if (addDays(from, MIN_GAP_DAYS) > until && !meta) return null;
  return {
    from, until, done: !!meta, fresh: real >= addDays(today, -FRESH_DAYS),
    stale: !!meta && (meta.until !== until || meta.key !== historyKey(data.transactions, until)),
    blocked: minor ? [] : off, rough: minor ? off : [],
  };
}

const lastAt = (points, date) => {
  let lo = 0, hi = points.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (points[m].date <= date) lo = m + 1; else hi = m; }
  return points[lo - 1] ?? null;
};

/** Cena jednej akcji w złotych w danym dniu.
 *  series: { SYMBOL: { currency, points: [{ date, price }] } } — kursy po splitach, bez korekty o dywidendy.
 *  Bez kursu (wycofane spółki, fundusze) albo gdy kurs nie pasuje do cen z transakcji
 *  (nieodnotowany split, inny instrument) — cena między transakcjami; symbol trafia do `approx`. */
export function pricer(transactions, series, rate) {
  const approx = new Set(), own = {};
  for (const t of splitAdjusted(dated(transactions))) {
    if ((t.type === 'BUY' || t.type === 'SELL') && t.qty > 0 && t.price > GIFT) (own[t.symbol] ??= []).push({ date: t.date, price: t.price * rate(t.currency || 'PLN', t.date) });
  }
  for (const list of Object.values(own)) list.sort((a, b) => a.date.localeCompare(b.date));
  const market = (symbol, date) => {
    const s = series[symbol], p = s && lastAt(s.points, date);
    return p && Date.parse(date) - Date.parse(p.date) <= 30 * DAY ? p.price * rate(s.currency, date) : null;
  };
  const wrong = new Set(Object.keys(own).filter(sym => own[sym].some(t => {
    const m = market(sym, t.date);
    return m != null && (t.price / m > 2 || t.price / m < 0.5);
  })));
  const between = (symbol, date) => {
    const list = own[symbol] ?? [], i = list.findIndex(p => p.date > date);
    if (i <= 0) return (i === 0 ? list[0] : list.at(-1))?.price ?? 0;
    const a = list[i - 1], b = list[i];
    return a.price + (b.price - a.price) * (Date.parse(date) - Date.parse(a.date)) / (Date.parse(b.date) - Date.parse(a.date));
  };
  const price = (symbol, date) => {
    const m = wrong.has(symbol) ? null : market(symbol, date);
    if (m != null) return m;
    approx.add(symbol);
    return between(symbol, date);
  };
  return { price, approx };
}

/** Stan portfela w podanych dniach (rosnąco): { [dzień]: { total, invested, capital, native } }, kwoty w złotych. */
export function simulate(transactions, dates, { price, rate }) {
  const ORDER = { CASH: 0, DIV: 1, BUY: 2, SELL: 2 };      // kupna i sprzedaże w kolejności portfela (tradeOrder)
  const all = splitAdjusted(dated(transactions)).filter(t => t.type in ORDER && !(t.kind === 'cfd' && t.type !== 'CASH'));
  const events = [...all.filter(t => ORDER[t.type] < 2), ...tradeOrder(all.filter(t => ORDER[t.type] === 2))]
    .sort((a, b) => a.date.localeCompare(b.date) || ORDER[a.type] - ORDER[b.type]);
  const gains = computeRealizedTrades(dated(transactions), {}).sort((a, b) => a.date.localeCompare(b.date));
  const pos = new Map(), cash = {}, earned = {}, out = {};
  const add = (box, c, v) => { box[c || 'PLN'] = (box[c || 'PLN'] ?? 0) + v; };
  let native = {}, capital = 0, e = 0, g = 0;

  function apply(t) {
    if (t.type === 'CASH') { if (!t.fromSnapshot) { add(cash, t.currency, Number(t.price) || 0); add(earned, t.currency, cashResult(t)); } return; }
    if (t.type === 'DIV') { if (!t.fromSnapshot) { add(cash, t.currency, divNet(t)); add(earned, t.currency, divNet(t)); } return; }
    if (!(t.qty > 0)) return;
    const p = pos.get(t.symbol) ?? { qty: 0, cost: 0, currency: t.currency || 'PLN' };
    if (t.type === 'BUY') {
      if (t.fromSnapshot) { p.qty = 0; p.cost = 0; }
      p.cost += t.qty * (t.fromSnapshot ? t.price : buyUnitCost(t));
      p.qty += t.qty;
    } else {
      const avg = p.qty > 0 ? avgAfterSell(p.qty, p.cost / p.qty, t) : 0;
      p.qty = Math.max(0, p.qty - t.qty);
      p.cost = p.qty * avg;
    }
    if (p.qty > 1e-9) pos.set(t.symbol, p); else pos.delete(t.symbol);
    if (!affectsCash(t)) return;
    if (t.cashAmount != null) add(cash, t.cashCurrency, t.cashAmount); else add(cash, t.currency, cashAmount(t));
  }

  // Koniec dnia na minusie: najpierw wymiana z innej waluty na koncie, reszta to wpłata.
  function cover(day) {
    for (const c of Object.keys(cash)) {
      if (cash[c] >= 0) continue;
      const missing = -cash[c];
      cash[c] = 0;
      coverShortfall(cash, c, missing, x => rate(x, day));
    }
  }

  for (const date of dates) {
    while (e < events.length && events[e].date <= date) {
      const day = events[e].date;
      while (e < events.length && events[e].date === day) apply(events[e++]);
      while (g < gains.length && gains[g].date <= day) { add(earned, gains[g].currency, gains[g].plNative); g++; }
      cover(day);
      // Kapitał jak w utils/capital.js: koszt pozycji + gotówka − to, co zarobione.
      const now = {};
      for (const p of pos.values()) add(now, p.currency, p.cost);
      for (const [c, v] of Object.entries(cash)) add(now, c, v);
      for (const [c, v] of Object.entries(earned)) add(now, c, -v);
      for (const c of new Set([...Object.keys(now), ...Object.keys(native)])) capital += ((now[c] ?? 0) - (native[c] ?? 0)) * rate(c, day);
      native = now;
    }
    if (!e) continue;
    let invested = 0, total = Object.entries(cash).reduce((s, [c, v]) => s + v * rate(c, date), 0);
    for (const [symbol, p] of pos) { total += p.qty * price(symbol, date); invested += p.cost * rate(p.currency, date); }
    out[date] = { total, invested, capital, native };
  }
  return out;
}

const omit = (box, dates) => Object.fromEntries(Object.entries(box ?? {}).filter(([d]) => !dates.has(d)));

/** Dane portfela bez odtworzonych dni, dokładnie jak przed ich dołożeniem. */
export function withoutRebuilt(data) {
  const meta = data.historyMeta;
  if (!meta) return data;
  const gone = new Set(data.snapshotsRebuilt ?? []), noCapital = new Set([...gone, ...(meta.filled ?? [])]);
  return {
    ...data,
    snapshots: omit(data.snapshots, gone), snapshotsInvested: omit(data.snapshotsInvested, gone), snapshotsFx: omit(data.snapshotsFx, gone),
    snapshotsCapital: Object.fromEntries(Object.entries(omit(data.snapshotsCapital, noCapital)).map(([d, v]) => [d, round(v - (meta.shift ?? 0))])),
    snapshotsCapitalNative: omit(data.snapshotsCapitalNative, gone),
    snapshotsRebuilt: [], historyMeta: null,
  };
}

/** Po usunięciu ostatnich transakcji (np. cofnięty import) odtworzone dni nie mają już z czego wynikać. */
export const withoutOrphanedHistory = (data, today) => (data.historyMeta && !rebuildStatus(data, today) ? withoutRebuilt(data) : data);

/** Dni potrzebne do odtworzenia: { sessions, all } — sessions: nowe wiersze, all: razem z dniami łączenia. */
function neededDates(data, { from, until }, series, today) {
  const seen = new Set();
  for (const s of Object.values(series)) for (const p of s.points) if (p.date >= from && p.date <= until) seen.add(p.date);
  if (!seen.size) for (let d = from; d <= until; d = addDays(d, 1)) seen.add(d);
  const real = realDates(data);
  const sessions = [...seen].filter(d => { const w = new Date(d).getUTCDay(); return w !== 0 && w !== 6 && !real.includes(d); }).sort();
  const anchor = real.find(d => data.snapshotsCapital?.[d] != null && data.snapshotsCapitalNative?.[d]) ?? null;
  const empty = real.filter(d => (!anchor || d < anchor) && data.snapshotsCapital?.[d] == null);
  return { sessions, anchor, empty, all: [...new Set([...sessions, ...empty, anchor ?? today])].sort() };
}

/** Waluty, których kursy z przeszłości są potrzebne (bez złotego). */
export function currenciesNeeded(transactions, series) {
  return [...new Set(['USD', 'EUR', 'GBP', ...dated(transactions).flatMap(t => [t.currency, t.cashCurrency]), ...Object.values(series).map(s => s.currency)])].filter(c => c && c !== 'PLN');
}

/** Wszystkie dni, z których trzeba znać kurs walut. */
export function fxDates(data, status, series, today) {
  const clean = withoutRebuilt(data);
  return [...new Set([...neededDates(clean, status, series, today).all, ...dated(data.transactions).map(t => t.date)])].filter(d => d <= today).sort();
}

/** Dane portfela z odtworzonymi dniami. fx: { USD: { dzień: kurs } } — brakujący dzień bierze wcześniejszy. */
export function withRebuilt(data, status, { series, fx, fxRates = {}, today }) {
  const clean = withoutRebuilt(data);
  const rates = Object.fromEntries(Object.entries(fx).map(([c, days]) => [c, Object.entries(days).filter(([, r]) => r > 0).map(([date, price]) => ({ date, price })).sort((a, b) => a.date.localeCompare(b.date))]));
  const rate = (c, date) => (c === 'PLN' ? 1 : (lastAt(rates[c] ?? [], date) ?? rates[c]?.[0])?.price ?? fxRates[c] ?? 1);
  const { price, approx } = pricer(clean.transactions, series, rate);
  const { sessions, anchor, empty, all } = neededDates(clean, status, series, today);
  const sim = simulate(clean.transactions, all, { price, rate });
  const rows = sessions.filter(d => sim[d]?.total > 0);
  if (!rows.length) return null;

  // Złączenie z prawdziwymi zapisami: różnica składników kapitału (gotówka, o której nie było
  // w historii) to wpłata albo wypłata z dnia łączenia, a nie zysk. Kapitał późniejszych dni
  // przesuwamy o stałą — dotąd był wyceniony po kursach z pierwszego zapisu, nie z dni wpłat.
  const join = anchor ?? today;
  const real = anchor ? clean.snapshotsCapitalNative[anchor] : capitalNative({ holdings: clean.portfolio?.holdings ?? [], cash: clean.cash ?? {}, transactions: clean.transactions });
  const at = sim[join];
  const extra = [...new Set([...Object.keys(real), ...Object.keys(at.native)])].reduce((s, c) => s + ((real[c] ?? 0) - (at.native[c] ?? 0)) * rate(c, join), 0);
  const shift = anchor ? round(at.capital + extra - clean.snapshotsCapital[anchor]) : null;
  const codes = ['PLN', ...Object.keys(fx)];
  const pick = f => Object.fromEntries(rows.map(d => [d, f(sim[d], d)]));
  return {
    ...clean,
    snapshots: { ...pick(r => round(r.total)), ...clean.snapshots },
    snapshotsInvested: { ...pick(r => round(r.invested)), ...clean.snapshotsInvested },
    snapshotsFx: { ...pick((_, d) => Object.fromEntries(codes.map(c => [c, rate(c, d)]))), ...clean.snapshotsFx },
    snapshotsCapital: {
      ...pick(r => round(r.capital)),
      ...Object.fromEntries(empty.filter(d => sim[d]).map(d => [d, round(sim[d].capital + extra)])),
      ...Object.fromEntries(Object.entries(clean.snapshotsCapital ?? {}).map(([d, v]) => [d, round(v + (shift ?? 0))])),
    },
    snapshotsCapitalNative: { ...pick(r => Object.fromEntries(Object.entries(r.native).filter(([, v]) => Math.abs(v) >= .005).map(([c, v]) => [c, round(v)]))), ...clean.snapshotsCapitalNative },
    snapshotsRebuilt: rows,
    historyMeta: { from: rows[0], until: status.until, key: historyKey(clean.transactions, status.until), shift, filled: empty.filter(d => sim[d]), approx: [...approx].sort() },
  };
}
