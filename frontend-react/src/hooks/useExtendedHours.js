import { useCallback, useEffect, useRef, useState } from 'react';
import { useRefresh } from './useRefresh.js';
import { usExtendedSession } from '../utils/marketCalendar.js';
import { usStockSymbols } from '../utils/extendedHours.js';

const REFRESH_MS = 3 * 60 * 1000;
const CHUNK = 60;   // limit symboli w api/quotes.js

// Kursy sprzed i po sesji w USA: { AAPL: { session, price, changePct, time } }.
// Tylko podgląd — nie wchodzą do wyceny, zapisu historii ani alertów. Pytamy
// wyłącznie w godzinach handlu poza sesją i gdy aplikacja jest na ekranie.
export function useExtendedHours(positions) {
  const key = usStockSymbols(positions).join(',');
  const [data, setData] = useState({});

  const latest = useRef(key);
  useEffect(() => { latest.current = key; });

  const load = useCallback(async () => {
    const session = key && !document.hidden && usExtendedSession();
    if (!session) { if (!document.hidden) setData({}); return; }
    const symbols = key.split(',');
    const chunks = [];
    for (let i = 0; i < symbols.length; i += CHUNK) chunks.push(symbols.slice(i, i + CHUNK));
    const parts = await Promise.all(chunks.map(c =>
      fetch(`/api/quotes?format=extended&symbols=${c.map(encodeURIComponent).join(',')}`, { signal: AbortSignal.timeout(20000) })
        .then(r => (r.ok ? r.json() : null)).then(j => j?.extended ?? {}).catch(() => ({}))));
    if (latest.current !== key) return;
    setData(Object.fromEntries(Object.entries(Object.assign({}, ...parts)).filter(([, q]) => q?.session === session)));
  }, [key]);
  useEffect(() => { load(); }, [load]);
  useRefresh(load, REFRESH_MS);

  return data;
}
