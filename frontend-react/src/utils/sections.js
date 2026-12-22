// Karty strony ułożone pod siebie: które widać i w jakiej kolejności.
// Zapis na urządzeniu — telefon i komputer mają osobne układy, jak karty Portfela.
import { lsSet } from './safeStorage.js';

/** Zapisany układ dopasowany do obecnych kart: nieznane znikają, nowe wchodzą na swoje domyślne miejsce. off — domyślnie ukryte. */
export function mergeSections(saved, ids, off = []) {
  const list = (Array.isArray(saved) ? saved : []).filter((s, i, all) => ids.includes(s?.id) && all.findIndex(x => x?.id === s.id) === i).map(s => ({ id: s.id, on: s.on !== false }));
  ids.forEach((id, i) => {
    if (list.some(s => s.id === id)) return;
    const prev = list.findIndex(s => s.id === ids[i - 1]);
    list.splice(prev + 1, 0, { id, on: !off.includes(id) });
  });
  return list;
}

export function moveSection(list, id, step) {
  const from = list.findIndex(s => s.id === id), to = from + step;
  if (from < 0 || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export function loadSections(key, ids, off) {
  try { return mergeSections(JSON.parse(localStorage.getItem(key)), ids, off); } catch { return mergeSections(null, ids, off); }
}

export const saveSections = (key, list) => lsSet(key, JSON.stringify(list));
