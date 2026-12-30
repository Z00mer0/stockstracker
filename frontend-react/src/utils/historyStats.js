import { calcXIRR } from './xirr.js';

// Zysk i stopy zwrotu liczone bez wpłat i wypłat — jedne wzory dla Startu, Portfela,
// Historii, Raportu i porównania z indeksem.
//   zysk dnia   = wartość − kapitał własny
//   zysk okresu = zysk na końcu − zysk na początku
//   procent     = zysk okresu / największa kwota, która w nim pracowała (returnSeries)
//   rocznie     = stopa, przy której te same wpłaty dałyby dzisiejszą wartość (IRR),
//                 od pełnego roku — krótszy okres w skali roku daje fikcję
//   obsunięcie  = ubytek zysku od szczytu, a nie wartości (wypłata to nie strata)
// Stopa ważona czasem (TWR) została tylko do miar ryzyka: po dużej stracie na małym
// koncie zatrzymywała się przy −99%, choć później pracowało wielokrotnie więcej.
//
// rows: rosnąco po dacie, { date, total, capital } w jednej walucie.

const DAY = 86400000;

// Puste konto (parę groszy po wypłacie) nie daje stopy: 0,08 zł → 1,19 zł to nie +1400%.
const EMPTY = 10;

// Indeks TWR: 1 w pierwszym dniu. Wpłata pracuje od początku dnia, wypłata
// wychodzi na koniec: r = (V_t − V_{t−1} − F_t) / (V_{t−1} + wpłata).
// Wcześniej wpłata też liczyła się od końca dnia — 100 tys. dopłacone do
// tysiąca i spadek o 1% tego samego dnia dawały −100% i zerowały wykres.
export function twrSeries(rows) {
  const out = [];
  let index = 1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (i > 0) {
      const prev = rows[i - 1];
      const flow = r.capital != null && prev.capital != null ? r.capital - prev.capital : 0;
      const base = (prev.total ?? 0) + Math.max(flow, 0);
      if (base >= EMPTY && prev.total != null && r.total != null) index *= Math.max(0, 1 + (r.total - prev.total - flow) / base);
    }
    out.push({ date: r.date, index });
  }
  return out;
}

// Obsunięcie: ile zysku ubyło od jego najwyższego poziomu (loss, w kwocie) i jaka to część największej
// kwoty, która od szczytu pracowała na koncie (dd ≤ 0, %). Sama wpłata i wypłata nie zmienia straty; duża
// wpłata zwiększa podstawę, więc dawna strata na małym koncie waży odpowiednio mniej. Liczone na indeksie
// TWR zostawało przy −99% na zawsze, nawet gdy później pracowało wielokrotnie więcej pieniędzy.
export function drawdownSeries(rows) {
  let profit = 0, top = 0, base = 0, peak = null;
  return rows.map((r, i) => {
    const prev = rows[i - 1];
    const flow = prev && r.capital != null && prev.capital != null ? r.capital - prev.capital : 0;
    if (prev) profit += r.total - prev.total - flow;
    // Pół grosza zapasu na zaokrąglenia zapisanych kwot.
    if (!prev || profit >= top - 0.005) { top = profit; base = r.total; peak = r.date; }
    else base = Math.max(base, r.total - profit + top);
    return { date: r.date, dd: base > 0 ? (profit - top) / base * 100 : 0, loss: profit - top, peak };
  });
}

export function maxDrawdown(rows) {
  const worst = drawdownSeries(rows).reduce((m, p) => (p.dd < (m?.dd ?? 0) ? p : m), null);
  return worst && { pct: -worst.dd, loss: worst.loss, from: worst.peak, to: worst.date };
}

// Zysk i procent dzień po dniu. Procent: zysk od początku okresu do największej kwoty, jaka w nim
// pracowała (wartość na początku i wpłaty po odjęciu wypłat). Da się go sprawdzić na kalkulatorze,
// nigdy nie schodzi poniżej −100%, a bez wpłat to zwykła zmiana wartości.
// whole: okres od pierwszego zapisu — liczy się też zysk sprzed niego (wartość − wpłaty).
export function returnSeries(rows, { whole = false } = {}) {
  const list = rows.filter(r => r.total != null), first = list[0];
  if (!first) return [];
  let cap = first.capital ?? null;                     // ostatni znany kapitał
  let funds = whole && cap != null ? cap : first.total, profit = first.total - funds;
  let base = funds > 0 ? funds : first.total;
  return list.map((r, i) => {
    if (i) {
      const flow = r.capital != null && cap != null ? r.capital - cap : 0;
      profit += r.total - list[i - 1].total - flow;
      funds += flow;
      base = Math.max(base, funds);
    }
    cap = r.capital ?? cap;
    return { date: r.date, profit, base, pct: base >= EMPTY ? profit / base * 100 : null };
  });
}

// Procent całego okresu (null: jeden zapis albo brak pieniędzy).
export const periodPct = (rows, opts) => (rows.length > 1 ? returnSeries(rows, opts).at(-1)?.pct ?? null : null);

// Stopa roczna z wpłat i wypłat w ich dniach (IRR, %), od pełnego roku. end — inna wartość na koniec
// niż w portfelu (ten sam plan wpłat w indeksie).
export function annualPct(rows, end = rows.at(-1)?.total) {
  const list = rows.filter(r => r.total != null), first = list[0], last = list.at(-1);
  if (!first || new Date(last.date) - new Date(first.date) < 365 * DAY) return null;
  let cap = first.capital ?? null;
  const flows = [{ date: first.date, amount: -first.total }];
  for (const r of list.slice(1)) {
    if (r.capital != null && cap != null && r.capital !== cap) flows.push({ date: r.date, amount: cap - r.capital });
    cap = r.capital ?? cap;
  }
  return calcXIRR([...flows, { date: last.date, amount: end }]);
}

// Wiersze okresu od `date`, razem z ostatnim zapisem sprzed niego: od niego liczy się zmiana pierwszego dnia.
export function rowsSince(rows, date) {
  const i = rows.findLastIndex(r => r.date <= date);
  return i > 0 ? rows.slice(i) : rows;
}

export function historyStats(rows, { whole = false } = {}) {
  if (!rows.length) return { profit: null, pct: null, base: null, mdd: null, series: [] };
  const series = returnSeries(rows, { whole }), last = series.at(-1);
  const known = rows[0].capital != null && rows.at(-1).capital != null;
  return {
    profit: known ? last.profit : null,
    pct: periodPct(rows, { whole }),
    base: last?.base ?? null,
    mdd: maxDrawdown(rows),
    series,
  };
}
