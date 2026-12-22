import { useEffect, useMemo, useState } from 'react';
import { fetchBondIndexes, valueBond } from '../services/bondService';

// Obligacje z bieżącą wartością w złotych (z narosłymi odsetkami). Do czasu
// wczytania wskaźników pusto, żeby suma nie skakała między wyceną bez nich a z nimi.
export function useValuedBonds(bonds = []) {
  const [indexes, setIndexes] = useState(null);
  useEffect(() => {
    if (!bonds.length) return;
    let cancelled = false;
    fetchBondIndexes(bonds).then(r => { if (!cancelled) setIndexes(r); });
    return () => { cancelled = true; };
  }, [bonds]);
  return useMemo(() => (indexes ? bonds.map(b => ({ ...b, valuePLN: valueBond(b, indexes).totalValue })) : []), [bonds, indexes]);
}

// Suma do „Majątku łącznego”, tak jak inne aktywa.
export default function useBondsValue(bonds) {
  return useValuedBonds(bonds).reduce((s, b) => s + b.valuePLN, 0);
}
