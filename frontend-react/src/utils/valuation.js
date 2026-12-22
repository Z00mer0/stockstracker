// Wskaźniki wyceny spółki — jedno miejsce dla zakładek Statystyki i Finanse.
// Kwoty (przychody, zysk, dług…) w walucie sprawozdania, `fx` przelicza je na
// walutę kursu akcji. null = nie wiadomo albo wskaźnik nie ma sensu (strata,
// ujemne EBITDA); `loss` mówi, że C/Z nie ma przez stratę.

const pos = v => (Number.isFinite(v) && v > 0 ? v : null);
const div = (a, b) => (a != null && pos(b) != null ? a / b : null);

export function ratios({ price, shares, fx = 1, revenue, netIncome, ebitda, fcf, equity, totalDebt, cash }) {
  const k = v => (v == null || fx == null ? null : v * fx);
  const [rev, ni, ebit, free, eq, debt, money] = [revenue, netIncome, ebitda, fcf, equity, totalDebt, cash].map(k);
  const marketCap = pos(price) && pos(shares) ? price * shares : null;
  const netDebt = debt != null && money != null ? debt - money : null;
  const ev = marketCap != null && netDebt != null ? marketCap + netDebt : null;
  return {
    marketCap, netDebt, ev,
    pe: div(marketCap, ni), loss: ni != null && ni <= 0,
    ps: div(marketCap, rev),
    pb: div(marketCap, eq),
    evEbitda: pos(ev) != null ? div(ev, ebit) : null,
    pfcf: div(marketCap, free),
    fcfYield: free != null && marketCap ? (free / marketCap) * 100 : null,
    eps: ni != null && pos(shares) ? ni / shares : null,
    netMargin: ni != null ? div(ni, rev) : null,
    fcfMargin: free != null ? div(free, rev) : null,
    netDebtEbitda: netDebt != null ? div(netDebt, ebit) : null,
    roe: ni != null && div(ni, eq) != null ? (ni / eq) * 100 : null,
    roic: ni != null && netDebt != null && eq != null && div(ni, eq + netDebt) != null ? (ni / (eq + netDebt)) * 100 : null,
  };
}

const DAY = 86400000;

// Suma czterech KOLEJNYCH kwartałów (periods od najnowszego) albo ostatni rok.
// Wcześniej przy brakach sumowało się tyle, ile było — trzy kwartały zysku
// zawyżały C/Z o jedną trzecią. Ta sama reguła: fundamentals.py (ttm, last12).
export function ttm(periods, field, quarterly, given = null) {
  const rows = periods.slice(0, quarterly ? 4 : 1);
  const whole = rows.length === (quarterly ? 4 : 1) && rows.every(p => p[field] != null)
    && rows.slice(1).every((p, i) => { const d = (Date.parse(rows[i].date) - Date.parse(p.date)) / DAY; return d >= 75 && d <= 110; });
  if (whole) return rows.reduce((s, p) => s + p[field], 0);
  // gotowa suma ze źródła (spółki raportujące co pół roku)
  return given && given.date >= (periods[0]?.date ?? '') ? given[field] ?? null : null;
}

// Liczba akcji zgodna z kursem: kapitalizacja / kurs z chwili pobrania.
export const sharesForPrice = v => (pos(v?.marketCap) && pos(v?.price) ? v.marketCap / v.price : v?.sharesOutstanding ?? null);

// Bank, broker, ubezpieczyciel — FCF, EV i dług do EBITDA nic tu nie znaczą.
export const isFinancial = p => p?.totalAssets > 0 && p.totalLiabilities / p.totalAssets >= 0.75;
