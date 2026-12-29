// Podsumowanie roku („Twój rok w Zyskomierzu”): liczby do slajdów, liczone
// z danych jednego użytkownika — całego konta albo jednego portfela.
// Wynik roku bez wpłat jak w raporcie rocznym (utils/monthlyReport.js),
// transakcje zrealizowane jak w Zamkniętych pozycjach (utils/realizedPL.js).
import { monthlyReport } from './monthlyReport.js';
import { computeRealizedTrades } from './realizedPL.js';
import { splitAdjusted } from './splits.js';
import { rateOn, rateOfTx } from './fxHistory.js';
import { buyUnitCost, divNet, isCfd, normalizeType, txAmount, txFee } from './transactions.js';

const inYear = (date, year) => String(date ?? '').slice(0, 4) === String(year);

function topBy(map) {
  let best = null;
  for (const [k, v] of map) if (!best || v > best[1]) best = [k, v];
  return best;
}

// Najlepszy i najgorszy dzień: zmiana zysku (wartość − kapitał) dzień do dnia,
// więc wpłata nie jest „najlepszym dniem”.
function bestWorstDays(snapshots, year) {
  const rows = [...snapshots].filter(s => s.total > 0 && s.capital != null)
    .sort((a, b) => a.date.localeCompare(b.date));
  let best = null, worst = null;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i], p = rows[i - 1];
    // tylko sąsiednie dni (do 4 — weekend, święta), nie dziura w zapisach
    if (!inYear(r.date, year) || (Date.parse(r.date) - Date.parse(p.date)) / 864e5 > 4) continue;
    const change = (r.total - r.capital) - (p.total - p.capital);
    if (!best || change > best.change) best = { date: r.date, change };
    if (!worst || change < worst.change) worst = { date: r.date, change };
  }
  return { bestDay: best?.change > 0 ? best : null, worstDay: worst?.change < 0 ? worst : null };
}

// Spółki w roku: ile sztuk na początku i na końcu (cofając transakcje od dzisiejszego stanu)
// i ile pieniędzy przepłynęło po drodze, w PLN. CFD odpada: to nie akcje, a symbol bywa taki
// sam jak spółki (GOLD). Każdy portfel liczony osobno i dopiero potem dodawany (holdings z _portfolioId):
// nadwyżka akcji w jednym nie może ukryć braku w drugim. incomplete: w historii kupiono więcej, niż sprzedano i zostało.
export function companyYear({ holdings = [], transactions = [], fxRates = {}, hist = null, year }) {
  const parts = new Map(), rate = t => rateOfTx(t, hist, fxRates) ?? 1;
  const at = ({ symbol, currency, _portfolioId }) => {
    const key = `${_portfolioId ?? ''}|${symbol}`;
    if (!parts.has(key)) parts.set(key, { symbol, currency: currency || 'PLN', start: 0, end: 0, flow: 0, active: false });
    return parts.get(key);
  };
  for (const h of holdings) { const c = at(h); c.start += h.qty; c.end += h.qty; }
  for (const t of splitAdjusted(transactions)) {
    const type = normalizeType(t.type), y = Number(String(t.date ?? '').slice(0, 4));
    if (!t.symbol || t.kind === 'cfd' || y < year) continue;
    if (type === 'DIV' && y === year) at(t).flow += divNet({ ...t, qty: t.qty || 1, price: t.price || 0 }) * rate(t);
    if ((type !== 'BUY' && type !== 'SELL') || !(t.qty > 0)) continue;
    const c = at(t), sign = type === 'BUY' ? 1 : -1;
    c.start -= sign * t.qty;
    if (y > year) { c.end -= sign * t.qty; continue; }
    c.active = true;
    c.flow += (type === 'BUY' ? -t.qty * buyUnitCost(t) : t.qty * t.price - txFee(t)) * rate(t);
  }
  const out = new Map(), whole = q => (q > 1e-6 ? q : 0);
  for (const p of parts.values()) {
    const incomplete = p.start < -1e-6 || p.end < -1e-6;
    if (!p.active && !incomplete && !whole(p.start)) continue;
    const c = out.get(p.symbol) ?? { symbol: p.symbol, currency: p.currency, start: 0, end: 0, flow: 0, incomplete: false };
    out.set(p.symbol, { ...c, start: c.start + whole(p.start), end: c.end + whole(p.end), flow: c.flow + p.flow, incomplete: c.incomplete || incomplete });
  }
  return [...out.values()];
}

// Zarobek na każdej spółce w roku (PLN, waluty po kursach z dnia), od najlepszej. Bez ceny albo pełnej
// historii wyniku nie znamy: taka spółka trafia do `skipped`, a nie znika po cichu.
function companyResults(companies, prices, { fxRates, hist, year }) {
  const worth = (qty, p, c, day) => {
    if (!qty) return 0;
    const cur = p?.currency ?? c.currency;
    return p?.price > 0 ? qty * p.price * (rateOn(hist, cur, day) ?? fxRates[cur] ?? 1) : null;
  };
  const ranked = [], skipped = [];
  for (const c of companies) {
    const a = worth(c.start, prices[c.symbol]?.start, c, `${year - 1}-12-31`), b = worth(c.end, prices[c.symbol]?.end, c, `${year}-12-31`);
    if (c.incomplete || a == null || b == null) skipped.push(c.symbol);
    else ranked.push({ symbol: c.symbol, gain: b - a + c.flow });
  }
  return { ranked: ranked.sort((a, b) => b.gain - a.gain), skipped };
}

// snapshots: [{ date, total, capital }] PLN; transactions; holdings (stan dziś);
// prices: { SYMBOL: { start, end } } — ceny z końca poprzedniego i tego roku (pobrane osobno); null: jeszcze nie ma.
// holdingsByPortfolio: pozycje każdego portfela osobno (całe konto).
export function yearWrapped({ snapshots = [], transactions = [], holdings = [], holdingsByPortfolio = null, fxRates = {}, hist = null, year, prices = null }) {
  const txs = transactions.filter(t => inYear(t.date, year));
  const report = monthlyReport({ snapshots, transactions, fxRates, hist, month: String(year) });
  if (!txs.length && !report) return null;

  const trades = computeRealizedTrades(transactions, fxRates, hist).filter(tr => inYear(tr.date, year));
  const wins = trades.filter(tr => tr.plPLN > 0);
  const sortedTrades = [...trades].sort((a, b) => b.plPLN - a.plPLN);

  const perSymbol = new Map(), perMonth = new Map(), divBy = new Map();
  let buys = 0, sells = 0, divCount = 0;
  const firstBuy = new Map();
  for (const t of [...transactions].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
    const type = normalizeType(t.type);
    if (type === 'BUY' && t.symbol && !isCfd(t) && !firstBuy.has(t.symbol)) firstBuy.set(t.symbol, t.date);
  }
  for (const t of txs) {
    const type = normalizeType(t.type);
    if (type === 'BUY' || type === 'SELL') {
      if (type === 'BUY') buys++; else sells++;
      if (t.symbol) perSymbol.set(t.symbol, (perSymbol.get(t.symbol) ?? 0) + 1);
      const m = String(t.date).slice(0, 7);
      perMonth.set(m, (perMonth.get(m) ?? 0) + 1);
    }
    if (type === 'DIV') {
      divCount++;
      const v = txAmount({ ...t, qty: t.qty || 1, price: t.price || 0 }) * (fxRates[t.currency || 'PLN'] ?? 1);
      if (t.symbol) divBy.set(t.symbol, (divBy.get(t.symbol) ?? 0) + v);
    }
  }
  const mostTraded = topBy(perSymbol);
  const busiest = topBy(perMonth);
  const newCompanies = [...firstBuy].filter(([, d]) => inYear(d, year)).map(([s]) => s);
  const { ranked, skipped } = prices ? companyResults(companyYear({ holdings: holdingsByPortfolio ?? holdings, transactions, fxRates, hist, year }), prices, { fxRates, hist, year }) : { ranked: [], skipped: [] };

  return {
    year,
    trades: buys + sells,
    buys,
    sells,
    mostTraded: mostTraded ? { symbol: mostTraded[0], count: mostTraded[1] } : null,
    busiestMonth: busiest ? { month: busiest[0], count: busiest[1] } : null,
    newCompanies,
    positions: holdings.filter(h => h.qty > 0).length,
    closedTrades: trades.length,
    profitable: wins.length,
    winRate: trades.length ? wins.length / trades.length : null,
    realized: trades.reduce((s, tr) => s + tr.plPLN, 0),
    bestTrade: sortedTrades[0]?.plPLN > 0 ? sortedTrades[0] : null,
    worstTrade: sortedTrades.at(-1)?.plPLN < 0 ? sortedTrades.at(-1) : null,
    result: report?.net ? report.result : null,
    resultPct: report?.net ? report.pct : null,
    rows: report?.rows ?? null,
    endValue: report?.endValue ?? null,
    partialYear: report?.partial ?? false,
    dividends: report?.dividends ?? 0,
    divCount,
    topPayer: topBy(divBy)?.[0] ?? null,
    fees: report?.fees ?? 0,
    star: ranked[0]?.gain > 0 ? ranked[0] : null,
    flop: ranked.at(-1)?.gain < 0 ? ranked.at(-1) : null,
    skipped,
    ...bestWorstDays(snapshots, year),
  };
}

// Rok podsumowania: w styczniu jeszcze poprzedni.
export const defaultWrappedYear = today => Number(today.slice(0, 4)) - (today.slice(5, 7) === '01' ? 1 : 0);

// Status roku — pierwsza pasująca reguła. id → teksty w tłumaczeniach
// (wrp_persona_<id>_title / _desc). bench: { sp500, wig20 } w % za rok.
export function wrappedPersona(s, bench = {}) {
  if (!s) return null;
  if (s.closedTrades >= 3 && s.profitable === 0) return 'liquidity';
  if (s.trades >= 100) return 'hyperactive';
  if (s.closedTrades >= 5 && s.winRate >= 0.7) return 'sniper';
  if (s.divCount >= 12 || (s.endValue > 0 && s.dividends / s.endValue >= 0.04)) return 'dividends';
  if (s.trades > 0 && s.sells === 0) return 'diamond';
  if (s.positions >= 25) return 'collector';
  const market = Math.max(bench.sp500 ?? -Infinity, bench.wig20 ?? -Infinity);
  if (s.resultPct != null && Number.isFinite(market) && s.resultPct > market) return 'beatmarket';
  if (s.resultPct != null && s.resultPct < 0) return 'optimist';
  return 'steady';
}
