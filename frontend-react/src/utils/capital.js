// Kapitał własny portfela — ile pieniędzy użytkownik do niego włożył
// (wpłaty − wypłaty). Bez tego Historia liczyła każdą dokupioną pozycję
// i każdą wpłatę jako zysk (demo: +381% przy faktycznych +12,5%).
//
// Aplikacja nie zapisuje wpłat wprost — gotówkę można poprawić ręcznie,
// pozycję dodać bez ruszania gotówki — więc kapitał bierzemy z tożsamości
// rachunku:
//   wartość = pozycje + gotówka = kapitał + zysk
//   zysk    = (pozycje − koszt) + zrealizowany + dywidendy + odsetki i opłaty
//   ⇒ kapitał = koszt pozycji + gotówka − zrealizowany − dywidendy − odsetki i opłaty
// Wycena pozycji się skraca, więc do kapitału nie potrzeba cen.
import { computeRealizedTrades } from './realizedPL.js';
import { normalizeType, divNet, cashResult } from './transactions.js';
import { investedPlnByDay, fxForSnapshot } from './investedAtDate.js';

// Dywidenda po podatku u źródła — tyle faktycznie wpłynęło.
const divAmount = tx => divNet({ ...tx, qty: tx.qty || 1, price: tx.price || 0 });

// Składniki kapitału per waluta, w jej jednostkach (bez kursów).
export function capitalNative({ holdings = [], cash = {}, transactions = [] }) {
  const out = {};
  const add = (ccy, v) => {
    if (!v) return;
    const c = ccy || 'PLN';
    out[c] = (out[c] ?? 0) + v;
  };
  for (const h of holdings) add(h.currency, (h.qty ?? 0) * (h.avgPrice ?? 0));
  for (const [ccy, amt] of Object.entries(cash)) add(ccy, Number(amt) || 0);
  for (const trade of computeRealizedTrades(transactions, {})) add(trade.currency, -trade.plNative);
  for (const tx of transactions) add(tx.currency, normalizeType(tx.type) === 'DIV' ? -divAmount(tx) : -cashResult(tx));
  return out;
}

// Kapitał w PLN na dziś. Różnica składników względem poprzedniego snapshotu
// to wpłata albo wypłata — wyceniamy ją po DZISIEJSZYM kursie i dopisujemy.
// Sam ruch kursu wpłatą nie jest, więc kapitał od niego się nie zmienia,
// a zysk na walucie trafia do wyniku (tak jak powinien u inwestora
// liczącego w złotych). Bez poprzedniego snapshotu — wycena składników.
//   prev: { capital, native } | null
export function nextCapital(prev, native, fx = {}) {
  const rate = c => fx[c] ?? 1;
  if (!prev || prev.capital == null || !prev.native) {
    return Object.entries(native).reduce((s, [c, v]) => s + v * rate(c), 0);
  }
  let flow = 0;
  for (const c of new Set([...Object.keys(native), ...Object.keys(prev.native)])) {
    flow += ((native[c] ?? 0) - (prev.native[c] ?? 0)) * rate(c);
  }
  return prev.capital + flow;
}

// Ostatni snapshot przed `date` z zapisanym kapitałem — punkt odniesienia
// dla nextCapital. Dzisiejszy pomijamy: ponowny zapis tego samego dnia ma
// liczyć przepływy od wczoraj, a nie od własnego poprzedniego zapisu.
export function lastCapitalBefore(snapshots, date) {
  let best = null;
  for (const s of snapshots) {
    if (s.date < date && s.capital != null && s.capitalNative && (!best || s.date > best.date)) best = s;
  }
  return best ? { capital: best.capital, native: best.capitalNative } : null;
}

// Kapitał na dziś — to samo do zapisu snapshotu i do żywego punktu wykresu.
export function todayCapital({ snapshots = [], holdings, cash, transactions, fxRates, today }) {
  const native = capitalNative({ holdings, cash, transactions });
  return { capital: nextCapital(lastCapitalBefore(snapshots, today), native, fxRates), native };
}

// Dni sprzed zapisywania kapitału (i dni, w których nikt go nie zapisał)
// dostają szacunek: koszt pozycji z tego dnia − zrealizowany zysk i
// dywidendy do tego dnia + stała K. K to gotówka z pierwszego dnia ze
// znanym kapitałem (albo bieżąca, gdy takiego dnia jeszcze nie ma) —
// czyli zakładamy, że gotówka się nie zmieniała. Wpłaty, za które od razu
// kupiono akcje, szacunek łapie (rośnie koszt pozycji); wpłat leżących na
// koncie — nie.
//   rows: rosnąco po dacie, { date, total, invested (PLN, koszt pozycji), capital? }
//   transactions: do zrealizowanego zysku i dywidend
//   fxRates: bieżące kursy (jak na Dashboardzie)
//   cashPLN: bieżąca gotówka w PLN (K, gdy brak dnia ze znanym kapitałem)
// Zwraca kopie wierszy z `capital` i `capitalEstimated`.
// base: waluta portfela. Zapisany kapitał jest w złotych po kursach z dni wpłat,
// więc w portfelu dolarowym „wpłacone” malało, gdy dolar drożał. Dla innej waluty
// liczymy go w niej, a wynik oddajemy razy kurs z dnia wiersza — wykres i tabela
// dzielą przez ten sam kurs i pokazują stałą kwotę.
export function withCapital(rows, { transactions = [], fxRates = {}, cashPLN = 0, base = 'PLN' } = {}) {
  if (base !== 'PLN' && fxRates[base] > 0) {
    const rate = (r, c) => (c === 'PLN' ? 1 : r.fx?.[c] || fxRates[c] || 1);
    const now = fxRates[base];
    let prev = null;      // { capital, native } w walucie portfela, dzień po dniu
    const own = rows.map(r => {
      const at = rate(r, base);
      let capital = null;
      if (r.capital != null && r.capitalNative) {
        const flow = nextCapital(prev, r.capitalNative, Object.fromEntries(
          [...new Set([...Object.keys(r.capitalNative), ...Object.keys(prev?.native ?? {})])].map(c => [c, rate(r, c) / at])));
        prev = { capital: flow, native: r.capitalNative };
        capital = flow;
      }
      return { ...r, capital, invested: r.invested == null ? null : r.invested / at };
    });
    const inBase = Object.fromEntries(['PLN', ...Object.keys(fxRates)].map(c => [c, (c === 'PLN' ? 1 : fxRates[c]) / now]));
    return withCapital(own, { transactions, fxRates: inBase, cashPLN: cashPLN / now })
      .map((r, i) => ({ ...r, capital: r.capital == null ? null : r.capital * rate(rows[i], base), invested: rows[i].invested }));
  }
  const trades = computeRealizedTrades(transactions, fxRates)
    .map(t => ({ date: t.date, pln: t.plPLN }));
  const divs = transactions
    .filter(tx => normalizeType(tx.type) === 'DIV' || cashResult(tx))
    .map(tx => ({ date: tx.date || '', pln: (cashResult(tx) || divAmount(tx)) * (fxRates[tx.currency] ?? 1) }));
  const earnedTo = date =>
    trades.reduce((s, t) => (t.date <= date ? s + t.pln : s), 0)
    + divs.reduce((s, d) => (d.date <= date ? s + d.pln : s), 0);

  // Najbliższy późniejszy dzień ze znanym kapitałem: po odtworzeniu dawnej historii
  // (utils/rebuildHistory.js) znany bywa też kapitał sprzed luki.
  const known = r => r.capital != null && r.invested != null;
  const cashAt = r => r.capital - r.invested + earnedTo(r.date);
  const last = [...rows].reverse().find(known);
  let K = last ? cashAt(last) : cashPLN;
  const out = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.capital != null) {
      if (known(r) && i > 0 && rows[i - 1].capital == null) K = cashAt(r);
      out.push({ ...r, capitalEstimated: false });
    } else out.push({ ...r, capital: r.invested == null ? null : r.invested - earnedTo(r.date) + K, capitalEstimated: true });
  }
  return out.reverse();
}

// Snapshoty rosnąco z kursem dnia, kosztem pozycji i kapitałem własnym —
// wspólne dla Historii i miar ryzyka w Analizie.
// Kurs: własny snapshotu, inaczej z jego epoki (fxForSnapshot), dopiero na
// końcu dzisiejszy. Koszt: zapisany, a dla starych wpisów z replay
// transakcji do TEJ daty — nie dzisiejszy koszt, który zmieniałby stary
// wiersz codziennie.
export function snapshotRows(snapshots, { transactions = [], fxRates = {}, cashPLN = 0, base = 'PLN' } = {}) {
  const asc = [...snapshots].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const investedOn = investedPlnByDay(transactions);
  return withCapital(asc.map(s => {
    const fx = fxForSnapshot(s, asc) || fxRates;
    return { ...s, fx, invested: s.invested ?? investedOn(s.date, fx) };
  }), { transactions, fxRates, cashPLN, base });
}

// Wiersze dla stron, które dzielą wszystko przez DZISIEJSZY kurs (raport): kwota
// z dnia przeliczona tak, żeby wyszło tyle dolarów, ile było tamtego dnia.
export function rebaseRows(rows, base, fxRates = {}) {
  const now = fxRates[base];
  if (base === 'PLN' || !(now > 0)) return rows;
  return rows.map(r => {
    const k = now / (r.fx?.[base] || now);
    const x = v => (v == null ? v : v * k);
    return { ...r, total: x(r.total), capital: x(r.capital), fixed: x(r.fixed) };
  });
}
