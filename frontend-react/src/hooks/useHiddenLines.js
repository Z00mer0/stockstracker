import { useState } from 'react';
import { lsSet } from '../utils/safeStorage.js';

const load = store => { try { const v = JSON.parse(localStorage.getItem(store)); return Array.isArray(v) ? v : []; } catch { return []; } };

// Ukryte linie indeksów na wykresie, zapamiętane pod podanym kluczem: [ukryte, przełącz].
export function useHiddenLines(store) {
  const [hidden, setHidden] = useState(() => load(store));
  const toggle = key => { const next = hidden.includes(key) ? hidden.filter(k => k !== key) : [...hidden, key]; lsSet(store, JSON.stringify(next)); setHidden(next); };
  return [hidden, toggle];
}
