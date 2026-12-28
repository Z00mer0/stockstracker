// Statystyki Historii liczone bez wpłat i wypłat.
//
// Wcześniej: zysk okresu = wartość na końcu − wartość na początku, stopa
// zwrotu = wartość / pierwsza wartość − 1, CAGR z (wartość / koszt)
// rozciągniętego na długość okresu. Każda wpłata i każdy zakup liczyły się
// jak zarobek — demo pokazywało +381%, a kolumna P&L tej samej strony +12,5%.
//
// Teraz:
//   zysk dnia   = wartość − kapitał własny
//   zysk okresu = zysk na końcu − zysk na początku
//   stopa zwrotu — ważona czasem (TWR): dzienne stopy z wartości po odjęciu
//                  wpłat tego dnia, przemnożone. Wpłata nie jest zyskiem,
//                  a duża wpłata nie „rozwadnia" wcześniejszych wyników.
//   CAGR        — TWR w skali roku, od pełnego roku (krótszy okres w skali
//                 roku daje fikcję: +25% w 2 miesiące to „+280% rocznie”)
//   obsunięcie  — ubytek zysku od szczytu, a nie wartości (wypłata to nie strata)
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
  return worst && { pct: -worst.dd, from: worst.peak, to: worst.date };
}

// Stopa ważona kapitałem (MWR, zmodyfikowana metoda Dietza): zysk do kapitału
// faktycznie pracującego w okresie — wpłata z końca okresu waży mało.
export function mwrPct(rows) {
  if (rows.length < 2) return null;
  const t0 = new Date(rows[0].date).getTime();
  const span = new Date(rows[rows.length - 1].date).getTime() - t0;
  const v0 = rows[0].total, v1 = rows[rows.length - 1].total;
  if (!(span > 0) || v0 == null || v1 == null) return null;
  let flows = 0, weighted = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i], prev = rows[i - 1];
    const f = r.capital != null && prev.capital != null ? r.capital - prev.capital : 0;
    if (!f) continue;
    flows += f;
    weighted += f * (1 - (new Date(r.date).getTime() - t0) / span);
  }
  const base = v0 + weighted;
  return base > 0 ? (v1 - v0 - flows) / base * 100 : null;
}

export function historyStats(rows) {
  if (!rows.length) return { profit: null, twrPct: null, mwrPct: null, cagr: null, days: 0, mdd: null, series: [] };
  const first = rows[0], last = rows[rows.length - 1];
  const profitAt = r => (r.total != null && r.capital != null ? r.total - r.capital : null);
  const p0 = profitAt(first), p1 = profitAt(last);
  const series = twrSeries(rows);
  const twr = series[series.length - 1].index - 1;
  const days = Math.round((new Date(last.date) - new Date(first.date)) / DAY);
  return {
    profit: p0 != null && p1 != null ? p1 - p0 : null,
    twrPct: rows.length > 1 ? twr * 100 : null,
    mwrPct: mwrPct(rows),
    cagr: days >= 365 && twr > -1 ? (Math.pow(1 + twr, 365 / days) - 1) * 100 : null,
    days,
    mdd: maxDrawdown(rows),
    series,
  };
}
