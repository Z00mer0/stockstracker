// Optymalizator podatku od zysków kapitałowych (PIT-38, akcje): symulacja
// sprzedaży otwartych pozycji przed końcem roku razem ze stratami z lat
// ubiegłych. Kwoty w PLN.
//
// - Wynik pozycji liczony tak jak w PIT-38 (utils/pit38.js): koszt każdego
//   zakupu po kursie NBP z dnia przed jego datą podatkową, przychód po kursie
//   NBP z dnia przed rozliczeniem sprzedaży zawartej dziś. Prowizje zakupu
//   są kosztem; prowizji sprzedaży nie znamy — nie są liczone.
// - Sprzedaż części pozycji: domyślnie FIFO (najstarsze zakupy najpierw,
//   art. 24 ust. 10), albo wskazane zakupy — tylko gdy broker na to pozwala.
// - Straty z lat ubiegłych (art. 9 ust. 3): przez 5 kolejnych lat, w jednym
//   roku najwyżej 50% straty; stratę od 2019 r. można raz odliczyć
//   jednorazowo do 5 mln zł (reszta znów po 50%). Odliczamy od najstarszych
//   — przepadają najwcześniej — i tylko tyle, ile trzeba.
import { PIT_RATE, lossCarryForward } from './pit38.js';

export const ONE_TIME_LIMIT = 5_000_000;
export const ONE_TIME_FROM = 2019;

const round2 = v => Math.round(v * 100) / 100;

// losses: [{ year, amount, deducted, oneTimeUsed }] — strata roku i ile
// z niej odliczono już w poprzednich zeznaniach.
export function priorLossDeduction(losses = [], year, income) {
  let room = Math.max(0, income);
  let deduction = 0;
  const items = [];
  for (const l of [...losses].sort((a, b) => a.year - b.year)) {
    const age = year - l.year;
    const amount = Math.max(0, Number(l.amount) || 0);
    const remaining = Math.max(0, amount - Math.max(0, Number(l.deducted) || 0));
    if (age < 1 || age > 5 || remaining < 0.005) continue;
    const half = amount * 0.5;
    const oneTime = !l.oneTimeUsed && l.year >= ONE_TIME_FROM;
    const cap = Math.min(remaining, oneTime ? ONE_TIME_LIMIT : half);
    const take = Math.min(cap, room);
    room -= take;
    deduction += take;
    items.push({
      year: l.year, remaining, cap, take,
      lastYear: age === 5,
      usesOneTime: take > half + 0.005,
      // co przepadnie po tym roku (strata z ostatniego roku odliczania)
      expiring: age === 5 ? remaining - take : 0,
    });
  }
  return { deduction, items };
}

export function taxFor(income, losses, year) {
  const { deduction, items } = priorLossDeduction(losses, year, income);
  const base = Math.round(Math.max(0, income - deduction));
  return { income, deduction, base, tax: Math.round(base * PIT_RATE), items };
}

// Straty z historii aplikacji (dochody z computePit38 dla kolejnych lat),
// z założeniem, że w latach z dochodem odliczano po 50% (lossCarryForward).
export function lossesFromHistory(incomes, year) {
  const prev = Object.fromEntries(Object.entries(incomes).filter(([y]) => Number(y) < year));
  return lossCarryForward({ ...prev, [year]: 0 }, year).losses
    .map(l => ({ year: l.year, amount: round2(l.amount), deducted: round2(l.amount - l.remaining), oneTimeUsed: false }));
}

// Rok, za który zeznanie jest jeszcze przed nami: do końca kwietnia poprzedni.
export const filingYear = today => Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) <= 4 ? 1 : 0);

// Straty przed zeznaniem za `year`, gdy znamy stan sprzed zeznania za `asOf`: po drodze każdy
// rok z dochodem odlicza tyle, ile pokazuje jego PIT-38, a rok ze stratą ją dokłada (chyba że wpisano ją ręcznie).
export function lossesAt(losses, asOf, incomes, year) {
  let list = losses;
  for (let y = asOf; y < year; y++) {
    const income = incomes[y] ?? 0;
    if (income < 0) {
      if (!list.some(l => l.year === y)) list = [...list, { year: y, amount: round2(-income), deducted: 0, oneTimeUsed: false }];
      continue;
    }
    const { items } = priorLossDeduction(list, y, income);
    list = list.map(l => {
      const i = items.find(x => x.year === l.year);
      return i?.take > 0 ? { ...l, deducted: round2(l.deducted + i.take), oneTimeUsed: l.oneTimeUsed || i.usesOneTime } : l;
    });
  }
  return list;
}

// Straty do zeznania za `year`: wpisane przez użytkownika (stored: { losses, asOf }) albo z historii aplikacji.
// null — dawniejszy rok, sprzed stanu, który znamy.
export function lossesFor(year, { stored, incomes, today }) {
  const asOf = stored ? stored.asOf : filingYear(today);
  return year < asOf ? null : lossesAt(stored?.losses ?? lossesFromHistory(incomes, asOf), asOf, incomes, year);
}

// positions: [{ key, portfolioId, symbol, qty, price, avgPrice, rate, … }] —
// rate = kurs NBP dla sprzedaży dziś (PLN: 1, brak: null).
// openLots: z computePit38. Zakupy dopasowane do stanu pozycji: nadmiar
// (sprzedaże spoza historii) zdejmowany od najstarszych, brak uzupełniany
// zakupem po średniej cenie z kursem dzisiejszym (wynik przybliżony).
export function withLots(positions, openLots = []) {
  const byKey = new Map(openLots.map(g => [`${g.portfolioId}|${g.symbol}`, g.lots]));
  return positions.map(p => {
    const lots = (byKey.get(`${p.portfolioId ?? ''}|${p.symbol}`) ?? []).map(l => ({ ...l }));
    let extra = lots.reduce((s, l) => s + l.qty, 0) - p.qty;
    while (extra > 1e-9 && lots.length) {
      const take = Math.min(lots[0].qty, extra);
      lots[0].qty -= take;
      extra -= take;
      if (lots[0].qty <= 1e-9) lots.shift();
    }
    if (extra < -1e-9) {
      lots.push({ id: '__avg', date: null, qty: -extra, price: p.avgPrice ?? 0, feePerShare: 0, rate: p.rate, approx: true });
    }
    return { ...p, lots: lots.map(l => ({ ...l, result: lotResult(p, l, l.qty) })) };
  });
}

function lotResult(p, l, qty) {
  if (p.rate == null || l.rate == null || p.price == null) return null;
  return qty * p.price * p.rate - qty * (l.price + (l.feePerShare || 0)) * l.rate;
}

// sel: { qty } — FIFO, albo { lots: { [id]: qty } } — wskazane zakupy.
export function saleResult(p, sel) {
  const picks = [];
  if (sel?.lots) {
    for (const l of p.lots) {
      const q = Math.min(l.qty, Math.max(0, Number(sel.lots[l.id]) || 0));
      if (q > 1e-9) picks.push([l, q]);
    }
  } else {
    let left = Math.min(p.qty, Math.max(0, Number(sel?.qty ?? p.qty) || 0));
    for (const l of p.lots) {
      if (left <= 1e-9) break;
      const q = Math.min(l.qty, left);
      picks.push([l, q]);
      left -= q;
    }
  }
  const qty = picks.reduce((s, [, q]) => s + q, 0);
  const parts = picks.map(([l, q]) => lotResult(p, l, q));
  const missing = parts.some(v => v == null);
  return {
    qty,
    value: p.rate != null && p.price != null ? qty * p.price * p.rate : null,
    result: missing ? null : parts.reduce((s, v) => s + v, 0),
    approx: picks.some(([l]) => l.approx),
  };
}

// realized: dochód roku ze sprzedaży akcji (PIT-38); selection: { [key]: sel }.
// Zwraca podatek teraz i po symulowanej sprzedaży, a dla każdej pozycji
// zmianę podatku: dla zaznaczonej — ile dokłada w obecnym wyborze, dla
// niezaznaczonej — ile zmieniłoby jej dodanie (cała pozycja).
export function optimizerPlan({ realized, year, losses, positions, selection = {} }) {
  const sales = {};
  for (const p of positions) if (selection[p.key]) sales[p.key] = saleResult(p, selection[p.key]);
  const selected = Object.values(sales).reduce((s, r) => s + (r.result ?? 0), 0);
  const now = taxFor(realized, losses, year);
  const after = taxFor(realized + selected, losses, year);
  const rows = positions.map(p => {
    const full = saleResult(p, { qty: p.qty });
    const own = sales[p.key];
    const others = selected - (own?.result ?? 0);
    const mine = own ? own.result : full.result;
    const taxDelta = mine == null ? null
      : taxFor(realized + others + mine, losses, year).tax - taxFor(realized + others, losses, year).tax;
    return { ...p, full, sale: own ?? null, taxDelta };
  });
  const total = realized + selected;
  return {
    now,
    after,
    selected,
    taxDelta: after.tax - now.tax,
    count: Object.keys(sales).length,
    // strata roku nie przepada — można ją odliczać przez kolejne 5 lat
    newLoss: Math.max(0, -total),
    rows,
  };
}

// O ile spadłby podatek roku po sprzedaży wszystkich pozycji na minusie, które rozliczą się jeszcze w tym roku.
export function lossSaving({ realized, year, losses, positions, today }) {
  const selection = {};
  for (const p of positions) {
    if (saleResult(p, { qty: p.qty }).result < 0 && !(p.sellBy && p.sellBy < today)) selection[p.key] = { qty: p.qty };
  }
  return Math.max(0, -optimizerPlan({ realized, year, losses, positions, selection }).taxDelta);
}

// Ile dni zostało na sprzedaż do dnia `last` włącznie (dziś = 1); 0 — po terminie.
export function daysLeft(today, last) {
  if (!last) return 0;
  return Math.max(0, Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5) + 1);
}

// Odliczanie do końca roku podatkowego (od listopada).
export function yearEnd(today) {
  const [y, m] = today.split('-').map(Number);
  if (m < 11) return null;
  const days = Math.round((Date.UTC(y, 11, 31) - Date.parse(`${today}T00:00:00Z`)) / 864e5);
  return { year: y, days };
}
