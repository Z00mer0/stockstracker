import { useEffect, useState } from 'react';
import { authHeader } from '../utils/auth.js';

// Dane o spółkach z serwera, wspólne dla wszystkich stron. Pamiętane do
// odświeżenia aplikacji, żeby przejście między stronami nie pytało ponownie.
const profileCache = {};
const etfCache = {};

const keyOf = positions => [...new Set(positions.map(p => p.symbol))].sort().join(',');
const get = (path, symbols) => fetch(`${path}?symbols=${encodeURIComponent(symbols.join(','))}`, { headers: authHeader(), signal: AbortSignal.timeout(30000) })
  .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });

// Sektor i branża (profil Yahoo / Finnhub, zapamiętany w bazie).
export function useSymbolProfiles(positions) {
  const [profiles, setProfiles] = useState(() => ({ ...profileCache }));
  const symbols = keyOf(positions);
  useEffect(() => {
    if (!symbols) return;
    let cancelled = false;
    let round = 0;
    const load = () => {
      if (cancelled) return;
      const missing = symbols.split(',').filter(s => !profileCache[s]);
      if (!missing.length) { setProfiles({ ...profileCache }); return; }
      get('/api/profiles', missing)
        .then(d => {
          Object.assign(profileCache, d);
          if (cancelled) return;
          setProfiles({ ...profileCache });
          // Serwer pobiera najwyżej kilkanaście nowych spółek naraz — dociągnij resztę.
          // (spółki bez profilu w ogóle — najwyżej 3 dodatkowe zapytania)
          if (missing.some(s => !d?.[s]) && ++round < 4) setTimeout(load, 500);
        })
        .catch(() => {});
    };
    load();
    return () => { cancelled = true; };
  }, [symbols]);
  return profiles;
}

// Skład ETF-ów z serwera (Yahoo): największe składniki i rozkład sektorowy.
// null — jeszcze nie wiadomo.
export function useEtfHoldings(positions) {
  const symbols = keyOf(positions);
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!symbols || etfCache[symbols]) return;
    let cancelled = false;
    get('/api/etf-holdings', symbols.split(','))
      .then(d => { etfCache[symbols] = d || {}; if (!cancelled) setState(d || {}); })
      .catch(() => { if (!cancelled) setState({}); });
    return () => { cancelled = true; };
  }, [symbols]);
  return etfCache[symbols] ?? state;
}
