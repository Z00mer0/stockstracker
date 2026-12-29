import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import useCalendarData from './useCalendarData';
import useDividendEvents from './useDividendEvents';
import { useDividendHistory } from './useMissingDividends';
import { dividendCalendar } from '../utils/dividendCalendar.js';
import { localDate } from '../utils/localDate.js';
import { bondPayments, fetchBondIndexes } from '../services/bondService.js';

// Zdarzenia dla spółek z portfela (wyniki, dywidendy, obligacje) i dane makro, po dacie — Kalendarz i Dziś.
export default function useCalendarEvents() {
  const { portfolio, transactions, bonds } = useApp();
  const symbols = useMemo(() => [...new Set(portfolio.map(p => p.symbol))], [portfolio]);
  const { events: calEvents, loading: calLoading, noDate, noSource, failed } = useCalendarData(symbols);
  const divHistory = useDividendHistory(portfolio);
  const { allCalendarEvents: announced, manualDividends, loading: divLoading, deleteDividend, addDividend } = useDividendEvents(symbols);

  const divEvents = useMemo(
    () => dividendCalendar({ announced, portfolio, transactions, history: divHistory, today: localDate() }),
    [announced, portfolio, transactions, divHistory],
  );

  const [bondEvents, setBondEvents] = useState([]);
  useEffect(() => {
    let cancelled = false;
    fetchBondIndexes(bonds).then(indexes => {
      if (!cancelled) setBondEvents(bonds.flatMap(b => bondPayments(b, indexes).map(p => ({ ...p, type: 'BOND', symbol: b.name }))));
    });
    return () => { cancelled = true; };
  }, [bonds]);

  const events = useMemo(
    () => [...calEvents, ...divEvents, ...bondEvents].sort((a, b) => a.date.localeCompare(b.date)),
    [calEvents, divEvents, bondEvents],
  );
  return { symbols, events, loading: calLoading || divLoading, calLoading, noDate, noSource, failed, manualDividends, deleteDividend, addDividend };
}
