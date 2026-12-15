import { useCallback, useEffect, useState } from 'react';
import { api } from './useApi';

// Straty z lat ubiegłych do optymalizatora podatku, zapisane na serwerze
// (/api/tax-losses) — te same na każdym urządzeniu. stored === null: użytkownik
// ich nie wpisał, liczymy je z historii aplikacji.
export function usePriorLosses() {
  const [stored, setStored] = useState(undefined);   // undefined = jeszcze wczytywane

  useEffect(() => {
    let cancelled = false;
    api.get('/api/tax-losses')
      .then(r => { if (!cancelled) setStored(Array.isArray(r.data?.losses) ? r.data.losses : null); })
      .catch(() => { if (!cancelled) setStored(null); });
    return () => { cancelled = true; };
  }, []);

  const save = useCallback(async losses => {
    const r = await api.post('/api/tax-losses', { losses });
    setStored(Array.isArray(r.data?.losses) ? r.data.losses : null);
  }, []);

  return { stored, loading: stored === undefined, save };
}
