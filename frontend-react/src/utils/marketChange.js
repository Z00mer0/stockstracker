// Rynek obok wyniku portfela (Raport, Twój rok): te same wpłaty i wypłaty w indeksie z dywidendami,
// w procentach tej samej kwoty co wynik portfela — jak „Ty vs indeks” w Historii.
import { benchInBase, indexProfit } from './benchmarkCompare.js';
import { returnSeries } from './historyStats.js';

/** rows: wiersze okresu z raportu, w walucie portfela; raw: { WIG20, '^SP500TR' } — notowania.
 *  → { sp500, wig20 } w %, null gdy brak notowań. */
export function marketChange(rows, raw, { currency = 'PLN', snapshots = [], fxRates = {} } = {}) {
  const pct = (bench, ccy) => {
    if (!(rows?.length > 1) || !bench?.length) return null;
    const series = returnSeries(rows), profit = indexProfit(rows, benchInBase(bench, ccy, currency, snapshots, fxRates), series);
    return profit && series.at(-1).pct != null ? profit.at(-1) / series.at(-1).base * 100 : null;
  };
  return { sp500: pct(raw?.['^SP500TR'], 'USD'), wig20: pct(raw?.WIG20, 'PLN') };
}
