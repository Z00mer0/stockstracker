import { useCallback, useEffect, useState } from 'react';
import { api } from './useApi';

// Straty z lat ubiegłych do optymalizatora podatku, zapisane na serwerze
// (/api/tax-losses) — te same na każdym urządzeniu. stored: { losses, asOf } —
// stan sprzed zeznania za rok asOf; null: użytkownik ich nie wpisał, liczymy je z historii aplikacji.
const parse = data => (Array.isArray(data?.losses) ? { losses: data.losses, asOf: data.asOf } : null);

export function usePriorLosses() {
  const [stored, setStored] = useState(undefined);   // undefined = jeszcze wczytywane

  useEffect(() => {
    let cancelled = false;
    api.get('/api/tax-losses')
      .then(r => { if (!cancelled) setStored(parse(r.data)); })
      .catch(() => { if (!cancelled) setStored(null); });
    return () => { cancelled = true; };
  }, []);

  const save = useCallback(async (losses, asOf) => {
    const r = await api.post('/api/tax-losses', { losses, asOf });
    setStored(parse(r.data));
  }, []);

  return { stored, loading: stored === undefined, save };
}
