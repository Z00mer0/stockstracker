// Kursy walut z dni transakcji — żeby wynik w złotych liczył też zmianę
// kursu. Wcześniej koszt zakupu w USD przeliczano dzisiejszym kursem, więc
// akcje kupione po 4,30 zł/$ przy dolarze po 3,60 nie pokazywały straty na
// walucie (Historia ją pokazywała — strony się nie zgadzały).
//   hist: { USD: { '2025-03-05': 4.01, … } } — kursy średnie NBP z tych dni
//   (serwer cofa się przez weekend i święta do ostatniej tabeli).
//   hist.base / hist.baseNow — portfel prowadzony w innej walucie niż złoty.
//   Kursy z dnia są wtedy liczone do niej, a potem razy jej dzisiejszy kurs:
//   kwota „PLN” podzielona na ekranie przez dzisiejszy kurs daje dokładnie tyle
//   dolarów, ile było w dniu transakcji. Bez tego akcje kupione za 1000 $ miały
//   w portfelu dolarowym koszt 905 $, bo dolar w międzyczasie podrożał.
import { normalizeType, txAmount, txFee, buyUnitCost, divNet, isCfd } from './transactions.js';

// Daty do pobrania: { USD: Set(dat) } — kupno, sprzedaż i dywidendy w walucie.
export function fxDatesNeeded(transactions = [], base = 'PLN') {
  const out = {};
  for (const t of transactions) {
    const type = normalizeType(t.type);
    if ((type !== 'BUY' && type !== 'SELL' && type !== 'DIV') || !t.date) continue;
    const ccy = t.currency || 'PLN';
    if (ccy === base) continue;
    for (const c of [ccy, base]) if (c !== 'PLN') (out[c] ??= new Set()).add(t.date.slice(0, 10));
  }
  return out;
}

export function rateOn(hist, ccy, date) {
  const day = String(date ?? '').slice(0, 10);
  const inPln = c => ((c || 'PLN') === 'PLN' ? 1 : hist?.[c]?.[day] ?? null);
  if (!hist?.base || hist.base === 'PLN') return inPln(ccy);
  if ((ccy || 'PLN') === hist.base) return hist.baseNow;
  const own = inPln(ccy), base = inPln(hist.base);
  return own != null && base ? own / base * hist.baseNow : null;
}

// Średni kurs zakupu trzymanych akcji (ważony kosztem, metoda średniej jak
// avgPrice w portfelu: sprzedaż nie zmienia średniej). Na transakcjach już
// po splitAdjusted. Zwraca:
//   bySymbol: Map symbol → kurs (null, gdy brakuje kursu któregoś zakupu albo
//             spółkę kupowano w różnych walutach)
//   byLot:    Map „symbol|waluta” → kurs zakupów w tej walucie
//   atSell:   Map transakcja SELL → kurs kosztu sprzedanych akcji (albo null)
export function replayFx(transactions, hist) {
  const bySym = new Map();
  for (const t of transactions) {
    const type = normalizeType(t.type);
    if ((type !== 'BUY' && type !== 'SELL') || !(t.qty > 0) || t.fromClosedPosition || isCfd(t)) continue;
    // Portfele osobno: sprzedaż w jednym nie zmienia kosztu w drugim.
    const key = `${t._portfolioId ?? ''}|${t.symbol}|${t.currency || 'PLN'}`;
    if (!bySym.has(key)) bySym.set(key, []);
    bySym.get(key).push({ t, type });
  }
  const sums = new Map();   // symbol|waluta → { native, pln, known } ze wszystkich portfeli
  const atSell = new Map();
  for (const list of bySym.values()) {
    list.sort((a, b) => (a.t.date || '').localeCompare(b.t.date || '') || (a.type === 'BUY' ? 0 : 1) - (b.type === 'BUY' ? 0 : 1));
    let qty = 0, native = 0, pln = 0, known = true;
    for (const { t, type } of list) {
      const rate = rateOn(hist, t.currency, t.date);
      if (type === 'BUY') {
        const cost = t.fromSnapshot ? t.qty * (t.price ?? 0) : t.qty * buyUnitCost(t);
        if (t.fromSnapshot) { qty = 0; native = 0; pln = 0; known = true; }
        qty += t.qty;
        native += cost;
        if (rate == null) known = false; else pln += cost * rate;
      } else {
        atSell.set(t, known && native > 0 ? pln / native : null);
        const f = qty > 0 ? Math.min(1, t.qty / qty) : 1;
        qty = Math.max(0, qty - t.qty);
        native *= 1 - f;
        pln *= 1 - f;
        if (qty <= 1e-9) { qty = 0; native = 0; pln = 0; known = true; }
      }
    }
    const lot = `${list[0].t.symbol}|${list[0].t.currency || 'PLN'}`, s = sums.get(lot) ?? { native: 0, pln: 0, known: true };
    sums.set(lot, { native: s.native + native, pln: s.pln + pln, known: s.known && known });
  }
  const byLot = new Map([...sums].map(([lot, s]) => [lot, s.known && s.native > 0 ? s.pln / s.native : null]));
  const bySymbol = new Map();
  for (const [lot, s] of sums) if (s.native > 0) {
    const sym = lot.slice(0, lot.lastIndexOf('|'));
    bySymbol.set(sym, bySymbol.has(sym) ? null : byLot.get(lot));
  }
  return { bySymbol, byLot, atSell };
}

// Kurs z dnia transakcji, a bez niego dzisiejszy — jedna reguła dla dywidend
// i prowizji na wszystkich stronach.
export const rateOfTx = (tx, hist, fxRates = {}) => rateOn(hist, tx.currency, tx.date) ?? fxRates[tx.currency || 'PLN'] ?? 1;

// Przepływ transakcji w PLN po kursie z jej dnia (bez kursu — dzisiejszym):
// zakup ujemny z prowizją, sprzedaż po prowizji, dywidenda po podatku.
export function cashflowPLN(t, hist, fxRates = {}) {
  if (isCfd(t)) return 0;      // nominał kontraktu to nie przepływ
  const type = normalizeType(t.type);
  const rate = rateOn(hist, t.currency, t.date) ?? fxRates[t.currency] ?? 1;
  if (type === 'BUY') return -(txAmount(t) + txFee(t)) * rate;
  if (type === 'SELL') return (txAmount(t) - txFee(t)) * rate;
  if (type === 'DIV') return divNet({ ...t, qty: t.qty || 1, price: t.price || 0 }) * rate;
  return 0;
}
