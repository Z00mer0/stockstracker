// Dywidendy w Kalendarzu: ogłoszone i ręczne (dzień odcięcia, a gdy znany — także
// wypłaty) oraz prognoza z historii wypłat na dalsze miesiące (projected).
import { forecastDividends, withRecordedDividends } from './dividendForecast.js';
import { sharesHeldBefore } from './missingDividends.js';
import { splitAdjusted } from './splits.js';
import { normalizeType } from './transactions.js';

export function dividendCalendar({ announced, portfolio, transactions, history, today }) {
  const pays = announced
    .filter(e => e.payDate && e.payDate !== e.date)
    .map(e => ({ ...e, date: e.payDate, kind: 'pay' }));
  // Kwoty na akcję w walucie notowania — kursy walut nie są tu potrzebne.
  const fx = Object.fromEntries(portfolio.map(p => [p.currency || 'PLN', 1]));
  const plan = forecastDividends({
    positions: portfolio,
    history: withRecordedDividends(history, transactions, portfolio, {
      today,
      isDiv: tx => normalizeType(tx.type) === 'DIV',
      sharesAt: (sym, date) => sharesHeldBefore(splitAdjusted(transactions), sym, date),
    }),
    // Bez kwoty też wiemy, że to ta dywidenda — prognoza nie może jej dublować.
    announced: announced.map(e => ({ ...e, amount: Number(e.amount) > 0 ? Number(e.amount) : 1 })),
    fx, today,
  });
  const projected = plan.months.flatMap(m => m.items).filter(i => !i.announced)
    .map(i => ({ type: 'DIV', symbol: i.symbol, date: i.date, amount: i.perShare, currency: i.currency, projected: true }));
  // Ta sama spółka w kilku portfelach to jeden wpis.
  const seen = new Set();
  return [...announced, ...pays, ...projected.filter(p => !seen.has(`${p.symbol}|${p.date}`) && seen.add(`${p.symbol}|${p.date}`))];
}
