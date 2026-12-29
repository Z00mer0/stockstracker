// Liczby i ostrzeżenia na karcie ETF-u (components/EtfTab.jsx).
import { localDate } from './localDate.js';

const yearsBack = (today, n) => `${Number(today.slice(0, 4)) - n}${today.slice(4)}`;

// Wynik z dywidendami za 1, 3 i 5 lat (powyżej roku — średnio na rok) i największy
// spadek od szczytu. points: [{ date, price }] rosnąco, cena skorygowana o dywidendy.
// Okres pomijamy, gdy fundusz jest młodszy.
export function etfReturns(points = [], today = localDate()) {
  if (points.length < 2) return { periods: [], drawdown: null };
  const last = points[points.length - 1].price;
  const periods = [];
  for (const years of [1, 3, 5]) {
    const from = yearsBack(today, years);
    // Zapas 10 dni: pierwszy dzień historii bywa świętem albo weekendem.
    if (Date.parse(points[0].date) > Date.parse(from) + 10 * 86400000) continue;
    const start = points.filter(p => p.date <= from).pop() ?? points[0];
    periods.push({ years, pct: (Math.pow(last / start.price, 1 / years) - 1) * 100 });
  }
  let peak = 0, drawdown = 0;
  for (const p of points) {
    peak = Math.max(peak, p.price);
    drawdown = Math.min(drawdown, (p.price / peak - 1) * 100);
  }
  return { periods, drawdown };
}

// Wypłaty z ostatnich 12 miesięcy: ile razy, stopa od dzisiejszego kursu, ostatnia.
export function etfPayouts(history = [], price, today = localDate()) {
  const from = yearsBack(today, 1);
  const year = history.filter(d => d.date > from && d.date <= today && d.amount > 0);
  const sum = year.reduce((s, d) => s + d.amount, 0);
  return { count: year.length, yieldPct: price > 0 && sum > 0 ? (sum / price) * 100 : null, last: year[year.length - 1] ?? null };
}

// Acc/Dist z rejestru; bez niego — z historii: kto wypłacał, ten wypłaca.
// Brak wypłat nie dowodzi, że fundusz reinwestuje, więc wtedy null.
export function etfPolicy(info, history = []) {
  if (info?.policy) return { policy: info.policy, source: 'registry' };
  return history.some(d => d.amount > 0) ? { policy: 'D', source: 'history' } : null;
}

const LEVERAGED = /\b(\d(\.\d)?x|x\d|leveraged?|lev|short|sht|inverse|ultra(pro|short)?|bear)\b|trlv|trsh|trlev|\b[23] x\b/i;
const SHORT_BOND = /short[- ](term|dur|mat)|ultra[- ]?short (bond|income|term|dur|mat|treas|corp)|(ultra[- ]?)?short[- ]?(treasury|duration|maturity)|(treasury|bond) ultra[- ]?short/i;
const SMALL_FUND = 50;   // mln — mniejsze fundusze emitenci częściej łączą i zamykają

export function etfWarnings(info, name = '') {
  const text = `${name} ${info?.name ?? ''}`;
  const out = [];
  if (LEVERAGED.test(text) && !SHORT_BOND.test(text)) out.push('leveraged');
  const small = info?.aumCurrency === 'PLN' ? SMALL_FUND * 4 : SMALL_FUND;
  if (info?.aum != null && info.aum < small) out.push('small');
  return out;
}

export function countryName(code, locale) {
  try { return new Intl.DisplayNames([locale], { type: 'region' }).of(code); } catch { return code; }
}
