// Wycena obligacji: detaliczne skarbowe (wszystkie rodzaje w sprzedaży, nominał
// 100 zł) i korporacyjne (CORP — dane wpisuje się z arkusza emisji).
//   index 'cpi' — od 2. okresu inflacja r/r (GUS) + marża; wskaźnikiem jest
//                 inflacja ogłaszana w miesiącu poprzedzającym początek okresu,
//                 czyli dotycząca miesiąca o dwa wcześniejszego,
//   index 'nbp' — od 2. miesiąca stopa referencyjna NBP + marża,
//   bez index   — oprocentowanie stałe.
// capitalizes — odsetki dopisywane do kapitału; inaczej wypłacane co okres.
// fees — opłata za przedterminowy wykup (zł/szt.): emisje do sierpnia 2024
// i od września 2024. Przy obligacji można wpisać stawkę z listu emisyjnego.
// Wycena ma charakter szacunkowy.

export const BOND_NOMINAL = 100;
export const BOND_TYPES = {
  OTS: { months: 3,   period: 3,  term: '3M',  capitalizes: true,  loseInterest: true },
  ROR: { months: 12,  period: 1,  term: '1L',  capitalizes: false, index: 'nbp', fees: [0.50, 0.50] },
  DOR: { months: 24,  period: 1,  term: '2L',  capitalizes: false, index: 'nbp', fees: [0.70, 0.70] },
  TOS: { months: 36,  period: 12, term: '3L',  capitalizes: true,  fees: [0.70, 1.00] },
  COI: { months: 48,  period: 12, term: '4L',  capitalizes: false, index: 'cpi', fees: [0.70, 2.00] },
  EDO: { months: 120, period: 12, term: '10L', capitalizes: true,  index: 'cpi', fees: [2.00, 3.00] },
  ROS: { months: 72,  period: 12, term: '6L',  capitalizes: true,  index: 'cpi', fees: [0.70, 2.00] },
  ROD: { months: 144, period: 12, term: '12L', capitalizes: true,  index: 'cpi', fees: [2.00, 3.00] },
};

// Podatek od odsetek (art. 30a ustawy o PIT); na IKE/IKZE nie ma go.
export const BOND_TAX = 0.19;

const FEE_CHANGE = '2024-09-01';

export function defaultEarlyFee(type, purchaseDate) {
  const [before, after] = BOND_TYPES[type]?.fees ?? [0, 0];
  return String(purchaseDate ?? '') >= FEE_CHANGE ? after : before;
}

// Stopa referencyjna NBP — zapas na wypadek braku odpowiedzi /api/nbp-ref.
export const NBP_RATES = [
  ['2022-05-06', 5.25], ['2022-06-09', 6], ['2022-07-08', 6.5], ['2022-09-08', 6.75], ['2023-09-07', 6],
  ['2023-10-05', 5.75], ['2025-05-08', 5.25], ['2025-07-03', 5], ['2025-09-04', 4.75], ['2025-10-09', 4.5],
  ['2025-11-06', 4.25], ['2025-12-04', 4], ['2026-03-05', 3.75],
].map(([date, rate]) => ({ date, rate }));

let _nbpPromise = null;
function fetchNbpRates() {
  _nbpPromise ??= fetch('/api/nbp-ref', { signal: AbortSignal.timeout(12000) })
    .then(r => (r.ok ? r.json() : []))
    .then(rows => (Array.isArray(rows) && rows.length ? rows : NBP_RATES))
    .catch(() => NBP_RATES);
  return _nbpPromise;
}

/** Wskaźniki do wyceny: { cpi: Map, nbp: [{date, rate}] } — pobierane tylko, gdy potrzebne. */
export async function fetchBondIndexes(bonds) {
  const needs = index => bonds.some(b => BOND_TYPES[b.type]?.index === index);
  const [cpi, nbp] = await Promise.all([needs('cpi') ? fetchCpiSeries() : new Map(), needs('nbp') ? fetchNbpRates() : NBP_RATES]);
  return { cpi, nbp };
}

function nbpRateOn(rates, date) {
  const day = iso(date);
  return rates.findLast(r => r.date <= day)?.rate ?? rates[0]?.rate ?? 0;
}

let _cpiPromise = null;

/** Monthly CPI index level series: [{date:'YYYY-MM-01', price, first?}] → Map('YYYY-MM' → level); pierwsze ogłoszone r/r (%) pod 'YYYY-MM r/r' */
function fetchCpiSeries() {
  if (!_cpiPromise) {
    const base = import.meta.env.VITE_API_URL ?? '';
    _cpiPromise = fetch(`${base}/api/cpi-pl`, { signal: AbortSignal.timeout(12000) })
      .then(r => (r.ok ? r.json() : []))
      .then(rows => {
        const map = new Map();
        (Array.isArray(rows) ? rows : []).forEach(r => {
          const ym = String(r.date).slice(0, 7);
          map.set(ym, r.price);
          if (r.first != null) map.set(`${ym} r/r`, r.first);
        });
        return map;
      })
      .catch(() => new Map());
  }
  return _cpiPromise;
}

/** Year-over-year inflation for a reference month 'YYYY-MM' (fraction, e.g. 0.043). Null if unknown. */
export function yoyInflation(cpiMap, ym) {
  const [y, m] = ym.split('-').map(Number);
  const prev = `${String(y - 1).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
  const a = cpiMap.get(ym);
  const b = cpiMap.get(prev);
  if (a == null || b == null || !b) return null;
  return a / b - 1;
}

// Inflacja r/r z najnowszego miesiąca w serii — zastępstwo, gdy miesiąca
// odniesienia jeszcze nie opublikowano.
function latestInflation(cpiMap) {
  const months = [...cpiMap.keys()].filter(k => k.length === 7).sort().reverse();
  for (const ym of months) {
    const v = yoyInflation(cpiMap, ym);
    if (v != null) return v;
  }
  return null;
}

const parse = s => new Date(`${s}T00:00:00`);
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// n miesięcy później, najdalej ostatni dzień miesiąca (31.01 + 1 → 28.02).
function addMonths(date, n) {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d;
}

function refMonthFor(periodStart) {
  // Miesiąc odniesienia inflacji: dwa miesiące przed początkiem okresu.
  const d = new Date(periodStart);
  d.setDate(1);
  d.setMonth(d.getMonth() - 2);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Oprocentowanie okresu k (w skali roku) — estimated, gdy brak inflacji z miesiąca odniesienia.
function periodRate(bond, spec, k, start, { cpi, nbp }) {
  const margin = (Number(bond.margin) || 0) / 100;
  if (k === 0 || !spec.index) return { rate: (Number(bond.firstYearRate) || 0) / 100, estimated: false };
  if (spec.index === 'nbp') return { rate: margin + Math.max(nbpRateOn(nbp, start), 0) / 100, estimated: false };
  // Liczy się inflacja ogłoszona przed okresem, nawet jeśli GUS ją potem poprawił (styczeń).
  const month = refMonthFor(start), first = cpi.get(`${month} r/r`);
  const infl = first != null ? first / 100 : yoyInflation(cpi, month);
  return { rate: margin + Math.max(infl ?? latestInflation(cpi) ?? 0, 0), estimated: infl == null };
}

// Okresy odsetkowe z oprocentowaniem — raz na obligację i zestaw wskaźników:
// wykres majątku wycenia te same obligacje na setki dni.
const scheduleCache = new WeakMap();
function schedule(bond, spec, indexes) {
  const hit = scheduleCache.get(bond);
  if (hit?.indexes === indexes) return hit.periods;
  const buy = parse(bond.purchaseDate);
  const periods = Array.from({ length: spec.months / spec.period }, (_, k) => {
    const start = addMonths(buy, k * spec.period);
    return { start, end: addMonths(buy, (k + 1) * spec.period), ...periodRate(bond, spec, k, start, indexes) };
  });
  scheduleCache.set(bond, { indexes, periods });
  return periods;
}

/**
 * Wycena jednej pozycji.
 * Skarbowa: { type, name, purchaseDate:'RRRR-MM-DD', count, firstYearRate(% w skali roku,
 *   1. okres), margin(%), earlyFee? (zł/szt., domyślnie wg daty), taxFree? (IKE/IKZE) }
 * Korporacyjna: zob. valueCorpBond.
 * Zwraca { valuePerBond (z odsetkami brutto), totalValue (cała pozycja, odsetki po
 *   podatku jak przy lokatach — inaczej ich wypłata wyglądałaby na stratę),
 *   totalNominal, currentRate, periodIndex,
 *   paidInterestTotal (wypłacone, brutto), redeemTodayTotal (po opłacie i podatku),
 *   feeTotal, taxTotal, estimated (brak inflacji z miesiąca odniesienia),
 *   matured, maturityDate }
 */
export function valueBond(bond, indexes, today = new Date()) {
  if (!isClosed(bond, today)) return valueOpen(bond, indexes, today);
  // Po wykupie: zero, ale z odsetkami wypłaconymi po drodze (historia majątku).
  // Ostatnie odsetki przy wykupie w terminie są w kwocie wykupu, nie osobno.
  const maturity = maturityOf(bond), at = parse(bond.closed.date);
  const v = valueOpen(bond, indexes, at >= maturity ? new Date(maturity - 1) : at);
  return { ...v, valuePerBond: 0, totalValue: 0, redeemTodayTotal: 0, feeTotal: 0, taxTotal: 0, plTotal: 0, ytm: null, estimated: false };
}

// bond.closed: { date, amount, txId? } — wykupiona albo sprzedana; zostaje dla historii.
export const isClosed = (bond, today = new Date()) => !!bond.closed && iso(today) >= bond.closed.date;
const maturityOf = bond => (bond.type === 'CORP' ? parse(bond.maturityDate) : addMonths(parse(bond.purchaseDate), (BOND_TYPES[bond.type] ?? BOND_TYPES.EDO).months));

/** Ile trafi na konto przy wykupie w dniu `date` (RRRR-MM-DD), po opłacie i podatku, za całą pozycję. */
export function redeemAmount(bond, indexes, date) {
  if (parse(date) >= maturityOf(bond)) return bondPayments(bond, indexes, parse(bond.purchaseDate)).at(-1).amount;
  return valueOpen(bond, indexes, parse(date)).redeemTodayTotal;
}

function valueOpen(bond, indexes, today) {
  if (bond.type === 'CORP') return valueCorpBond(bond, today);
  const spec = BOND_TYPES[bond.type] ?? BOND_TYPES.EDO;
  const count = Number(bond.count) || 0;
  const periods = schedule(bond, spec, indexes);
  const maturity = periods.at(-1).end;
  const clampedToday = today > maturity ? maturity : today;

  let capital = BOND_NOMINAL;      // rośnie przy kapitalizacji, inaczej stały nominał
  let paidPerBond = 0;             // odsetki już wypłacone (brutto)
  let currentRate = (Number(bond.firstYearRate) || 0) / 100;
  let periodIndex = 0;
  let accruedPerBond = 0;
  let estimated = false;

  for (const [k, { start, end, rate, estimated: guessed }] of periods.entries()) {
    if (clampedToday <= start) break;
    if (guessed) estimated = true;
    currentRate = rate;
    periodIndex = k;

    const interest = capital * rate * spec.period / 12;
    if (clampedToday < end) {
      // okres bieżący — odsetki narosłe proporcjonalnie do dni
      accruedPerBond = interest * (clampedToday - start) / (end - start);
      break;
    }
    if (spec.capitalizes) capital += interest;
    else paidPerBond += interest;
  }

  const valuePerBond = capital + accruedPerBond;
  const interestPerBond = valuePerBond - BOND_NOMINAL;   // jeszcze niewypłacone odsetki
  const matured = today >= maturity;
  const feeRate = bond.earlyFee != null && bond.earlyFee !== '' ? Number(bond.earlyFee) : defaultEarlyFee(bond.type, bond.purchaseDate);
  // Z kapitalizacją opłata nigdy nie przekracza narosłych odsetek. Przy wypłacie
  // odsetek ten limit działa tylko w 1. okresie, później opłata jest w całości.
  // OTS przed terminem: przepadają całe odsetki.
  const capped = spec.capitalizes || periodIndex === 0;
  const fee = matured ? 0
    : spec.loseInterest ? interestPerBond
      : capped ? Math.min(feeRate, Math.max(interestPerBond, 0)) : feeRate;
  const tax = bond.taxFree ? 0 : BOND_TAX * Math.max(interestPerBond - fee, 0);

  return {
    valuePerBond,
    totalValue: (valuePerBond - (bond.taxFree ? 0 : BOND_TAX * Math.max(interestPerBond, 0))) * count,
    totalNominal: BOND_NOMINAL * count,
    currentRate,
    periodIndex,
    paidInterestTotal: paidPerBond * count,
    redeemTodayTotal: (valuePerBond - fee - tax) * count,
    feeTotal: fee * count,
    taxTotal: tax * count,
    estimated,
    matured,
    maturityDate: iso(maturity),
  };
}

/**
 * Obligacja korporacyjna: { purchaseDate, maturityDate, count, nominal (zł),
 *   firstYearRate (bieżące oprocentowanie, % rocznie), couponsPerYear,
 *   buyPrice, price (kurs zakupu i obecny, % nominału), taxFree? }
 * Wartość = kurs × nominał + odsetki narosłe od ostatniej wypłaty (terminy
 * liczone wstecz od wykupu). ytm — rentowność do wykupu przy obecnym kursie
 * i oprocentowaniu.
 */
function valueCorpBond(bond, today) {
  const count = Number(bond.count) || 0;
  const nominal = Number(bond.nominal) || 0;
  const maturity = parse(bond.maturityDate);
  const matured = today >= maturity;
  const rate = (Number(bond.firstYearRate) || 0) / 100;
  const step = 12 / (Number(bond.couponsPerYear) || 2);
  const coupon = nominal * rate * step / 12;

  let left = 1;                    // wypłaty odsetek do wykupu
  while (!matured && addMonths(maturity, -left * step) > today) left++;
  const prev = addMonths(maturity, -left * step), next = addMonths(maturity, -(left - 1) * step);
  const frac = matured ? 0 : (today - prev) / (next - prev);
  // Wypłaty odsetek od zakupu do dziś (terminy liczone wstecz od wykupu).
  const buy = parse(bond.purchaseDate);
  let paid = 0;
  for (let k = matured ? 0 : left; addMonths(maturity, -k * step) > buy; k++) paid++;
  const accrued = coupon * frac;
  const clean = nominal * (matured ? 1 : (Number(bond.price) || 100) / 100);
  const valuePerBond = clean + accrued;
  // Podatek przy sprzedaży dziś: od zysku na kursie i narosłych odsetek.
  const cost = nominal * (Number(bond.buyPrice) || 100) / 100;
  const tax = bond.taxFree ? 0 : BOND_TAX * Math.max(valuePerBond - cost, 0);

  return {
    valuePerBond,
    totalValue: (valuePerBond - (bond.taxFree ? 0 : BOND_TAX * accrued)) * count,
    totalNominal: nominal * count,
    currentRate: rate,
    paidInterestTotal: coupon * paid * count,
    redeemTodayTotal: (valuePerBond - tax) * count,
    feeTotal: 0,
    taxTotal: tax * count,
    plTotal: (clean - cost) * count,
    ytm: matured || !nominal ? null : yieldToMaturity(valuePerBond, nominal, coupon, left, frac, 12 / step),
    estimated: false,
    matured,
    maturityDate: iso(maturity),
  };
}

/**
 * Wypłaty jeszcze przed nami: [{ date, kind: 'interest'|'maturity', amount }] rosnąco.
 * Kwoty po podatku od odsetek; przyszłe okresy według ostatniej znanej inflacji
 * i stopy NBP. Przy wykupie: kapitał z ostatnimi odsetkami.
 */
export function bondPayments(bond, indexes, today = new Date()) {
  const count = Number(bond.count) || 0;
  const net = bond.taxFree ? 1 : 1 - BOND_TAX;
  const from = iso(today);
  const out = [];
  // Po wykupie zostają tylko odsetki, które zdążyły wpłynąć.
  const add = (date, kind, amount) => { if (iso(date) >= from && (!bond.closed || (kind === 'interest' && iso(date) <= bond.closed.date))) out.push({ date: iso(date), kind, amount: amount * count }); };

  if (bond.type === 'CORP') {
    const maturity = parse(bond.maturityDate), buy = parse(bond.purchaseDate);
    const nominal = Number(bond.nominal) || 0;
    const step = 12 / (Number(bond.couponsPerYear) || 2);
    const coupon = nominal * (Number(bond.firstYearRate) || 0) / 100 * step / 12 * net;
    add(maturity, 'maturity', nominal + coupon);
    for (let k = 1, d; (d = addMonths(maturity, -k * step)) > buy && iso(d) >= from; k++) add(d, 'interest', coupon);
    return out.reverse();
  }

  const spec = BOND_TYPES[bond.type] ?? BOND_TYPES.EDO;
  const periods = schedule(bond, spec, indexes);
  let capital = BOND_NOMINAL;
  for (const [k, { end, rate }] of periods.entries()) {
    const interest = capital * rate * spec.period / 12;
    if (spec.capitalizes) capital += interest;
    if (k === periods.length - 1) add(end, 'maturity', spec.capitalizes ? BOND_NOMINAL + (capital - BOND_NOMINAL) * net : BOND_NOMINAL + interest * net);
    else if (!spec.capitalizes) add(end, 'interest', interest * net);
  }
  return out;
}

// Rentowność do wykupu w skali roku (składana), metodą połowienia.
function yieldToMaturity(price, nominal, coupon, left, frac, perYear) {
  const pv = y => {
    let sum = 0;
    for (let i = 1; i <= left; i++) sum += (coupon + (i === left ? nominal : 0)) / (1 + y) ** ((i - frac) / perYear);
    return sum;
  };
  let lo = -0.9, hi = 5;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (pv(mid) > price) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
