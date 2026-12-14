// Data „dziś” w strefie czasowej użytkownika (RRRR-MM-DD).
// new Date().toISOString() daje datę w UTC — w Polsce między północą a 1:00
// (latem 2:00) to jeszcze „wczoraj”: transakcja dodana o 0:30 dostawała
// wczorajszą datę, a 1. dnia miesiąca raport brał poprzedni miesiąc.
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const localMonth = (d = new Date()) => localDate(d).slice(0, 7);
