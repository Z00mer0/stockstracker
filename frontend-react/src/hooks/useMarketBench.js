import { useEffect, useMemo, useState } from 'react';
import { loadMany } from '../services/chartSeries.js';
import { marketChange } from '../utils/marketChange.js';
import { wig20Series } from '../utils/wig20.js';

// S&P 500 i WIG20 w okresie raportu: { sp500, wig20 } w % (utils/marketChange.js). rows — z monthlyReport.
export function useMarketBench(rows, { currency, snapshots, fxRates }) {
  const [raw, setRaw] = useState(null);
  const old = rows?.length && Date.parse(rows[0].date) < Date.now() - 4.9 * 365 * 864e5;
  useEffect(() => {
    let cancelled = false;
    Promise.all([wig20Series(), loadMany(['^SP500TR'], old ? '10y' : '5y')]).then(([WIG20, us]) => { if (!cancelled) setRaw({ WIG20, ...us }); });
    return () => { cancelled = true; };
  }, [old]);
  return useMemo(() => marketChange(rows, raw, { currency, snapshots, fxRates }), [rows, raw, currency, snapshots, fxRates]);
}
