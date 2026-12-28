import { useEffect, useState } from 'react';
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

  useEffect(() => {
    if (!key) { setData({}); return undefined; }
    let cancelled = false;
    const load = async () => {
      if (document.visibilityState === 'hidden') return;
      const session = usExtendedSession();
      if (!session) { setData({}); return; }
      const symbols = key.split(',');
      const chunks = [];
      for (let i = 0; i < symbols.length; i += CHUNK) chunks.push(symbols.slice(i, i + CHUNK));
      const parts = await Promise.all(chunks.map(c =>
        fetch(`/api/quotes?format=extended&symbols=${c.map(encodeURIComponent).join(',')}`, { signal: AbortSignal.timeout(20000) })
          .then(r => (r.ok ? r.json() : null)).then(j => j?.extended ?? {}).catch(() => ({}))));
      if (cancelled) return;
      setData(Object.fromEntries(Object.entries(Object.assign({}, ...parts)).filter(([, q]) => q?.session === session)));
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => { cancelled = true; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [key]);

  return data;
}
