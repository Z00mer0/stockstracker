import { useEffect, useMemo, useState } from 'react';
import { fetchBondIndexes, valueBond } from '../services/bondService';

// Inflacja i stopa NBP do wyceny; null do czasu wczytania.
export function useBondIndexes(bonds = []) {
  const [indexes, setIndexes] = useState(null);
  useEffect(() => {
    if (!bonds.length) return;
    let cancelled = false;
    fetchBondIndexes(bonds).then(r => { if (!cancelled) setIndexes(r); });
    return () => { cancelled = true; };
  }, [bonds]);
  return indexes;
}

// Obligacje z bieżącą wartością w złotych (z narosłymi odsetkami). Do czasu
// wczytania wskaźników pusto, żeby suma nie skakała między wyceną bez nich a z nimi.
export function useValuedBonds(bonds = []) {
  const indexes = useBondIndexes(bonds);
  return useMemo(() => (indexes ? bonds.map(b => ({ ...b, valuePLN: valueBond(b, indexes).totalValue })) : []), [bonds, indexes]);
}
