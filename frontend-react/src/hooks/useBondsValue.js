import { useEffect, useMemo, useState } from 'react';
import { fetchBondIndexes, valueBond } from '../services/bondService';

// Wartość obligacji (z narosłymi odsetkami) w złotych — do
// „Majątku łącznego”, tak jak inne aktywa. Do czasu wczytania wskaźników 0,
// żeby suma nie skakała między wyceną bez nich a z nimi.
export default function useBondsValue(bonds = []) {
  const [indexes, setIndexes] = useState(null);
  useEffect(() => {
    if (!bonds.length) return;
    let cancelled = false;
    fetchBondIndexes(bonds).then(r => { if (!cancelled) setIndexes(r); });
    return () => { cancelled = true; };
  }, [bonds]);
  return useMemo(
    () => (indexes ? bonds.reduce((s, b) => s + valueBond(b, indexes).totalValue, 0) : 0),
    [bonds, indexes],
  );
}
